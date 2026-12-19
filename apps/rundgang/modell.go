package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"
)

// platzer places the things of Homes' answer on the plan, once per change (the plan's file or a room's things),
// and keeps the result. With the household model configured (MODEL_URL, MODEL_KEY: the model proxy, as the
// Spielhalle asks it; never the lease, never a switch of the GPU) it asks it once per change, in the background,
// for each thing's wall or neighbour; every answer passes the same rules (free, clear of doors), else that thing
// keeps the rules' place. Until the model answers, the rules' places are served.
type platzer struct {
	haus     string
	modelURL string
	key      string
	c        *http.Client
	mu       sync.Mutex
	fertig   map[string]map[string][]moebel // change → floor/room → placed things
	fragt    map[string]bool
}

// stelle: one of Homes' rooms on its floor of the plan; name is floor/room
type stelle struct {
	g    planGeschoss
	roh  map[string]any
	hr   homesRaum
	name string
}

type homesRaum struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Moebel []moebel `json:"moebel"`
}

// setzen puts the places into Homes' answer; anything it cannot read stays as it came
func (p *platzer) setzen(antwort []byte) []byte {
	hb, err := hausLesen(p.haus)
	var plan struct {
		Geschosse []planGeschoss `json:"geschosse"`
	}
	var a map[string]any
	if err != nil || json.Unmarshal(hb, &plan) != nil || json.Unmarshal(antwort, &a) != nil {
		return antwort
	}
	etagen, _ := a["etagen"].([]any)
	var alle []stelle
	h := sha256.New()
	h.Write(hb)
	for _, e := range etagen {
		em, _ := e.(map[string]any)
		id, _ := em["id"].(string)
		name, _ := em["name"].(string)
		for _, g := range plan.Geschosse {
			if g.ID != id && strings.ReplaceAll(norm(g.ID), " ", "") != strings.ReplaceAll(norm(name), " ", "") {
				continue
			}
			rs, _ := em["raeume"].([]any)
			for _, x := range rs {
				rm, _ := x.(map[string]any)
				var hr homesRaum
				if b, _ := json.Marshal(rm); json.Unmarshal(b, &hr) == nil {
					alle = append(alle, stelle{g, rm, hr, g.ID + "/" + hr.ID})
					fmt.Fprintf(h, "%s %v\n", g.ID, hr)
				}
			}
		}
	}
	schluessel := fmt.Sprintf("%x", h.Sum(nil))
	p.mu.Lock()
	fertig, ok := p.fertig[schluessel]
	p.mu.Unlock()
	if !ok {
		fertig = map[string][]moebel{}
		for _, s := range alle {
			fertig[s.name] = p.raumStellen(s.g, s.hr, nil)
		}
		p.mu.Lock()
		p.fertig = map[string]map[string][]moebel{schluessel: fertig} // the newest change only
		if p.modelURL != "" && !p.fragt[schluessel] {
			p.fragt = map[string]bool{schluessel: true}
			go p.modellPass(schluessel, alle)
		}
		p.mu.Unlock()
	}
	for _, s := range alle {
		if ms, da := fertig[s.name]; da {
			s.roh["moebel"] = ms
		}
	}
	b, err := json.Marshal(a)
	if err != nil {
		return antwort
	}
	return b
}

func (p *platzer) raumStellen(g planGeschoss, hr homesRaum, raete map[int]rat) []moebel {
	teile := raeumeVon(g, hr.ID, hr.Name)
	if len(teile) == 0 || len(hr.Moebel) == 0 {
		return []moebel{}
	}
	r := neuerRaum(g, teile, g.Raeume)
	ms, eintraege := r.stellen(hr.ID, hr.Moebel, raete)
	for _, e := range eintraege {
		b, _ := json.Marshal(struct {
			T        int64  `json:"t"`
			Ereignis string `json:"ereignis"`
			eintrag
			Modell bool `json:"modell"`
		}{time.Now().UnixMilli(), "platz", e, raete != nil})
		log.Printf("[rundgang] %s", b)
	}
	if ms == nil {
		ms = []moebel{}
	}
	return ms
}

// modellPass asks the household model room by room and keeps its places where they pass the rules
func (p *platzer) modellPass(schluessel string, alle []stelle) {
	neu := map[string][]moebel{}
	for _, s := range alle {
		teile := raeumeVon(s.g, s.hr.ID, s.hr.Name)
		if len(teile) == 0 || len(s.hr.Moebel) == 0 {
			continue
		}
		r := neuerRaum(s.g, teile, s.g.Raeume)
		start := time.Now()
		raete, err := p.fragen(r.beschreibung(s.hr))
		b, _ := json.Marshal(struct {
			T        int64   `json:"t"`
			Ereignis string  `json:"ereignis"`
			Raum     string  `json:"raum"`
			Raete    int     `json:"raete"`
			Sekunden float64 `json:"sekunden"`
			Fehler   string  `json:"fehler,omitempty"`
		}{time.Now().UnixMilli(), "modell", s.hr.ID, len(raete), math.Round(time.Since(start).Seconds()), fehlerText(err)})
		log.Printf("[rundgang] %s", b)
		if err != nil {
			return // the rules' places stay
		}
		neu[s.name] = p.raumStellen(s.g, s.hr, raete)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if alt, ok := p.fertig[schluessel]; ok {
		for k, v := range neu {
			alt[k] = v
		}
	}
}

func fehlerText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// wandName: A, B, … for the room's sides that are walls
func (r *raum) wandName(i int) string { return string(rune('A' + i)) }

// beschreibung: the room as text for the model: each wall with its length and what is in it, then the things
func (r *raum) beschreibung(hr homesRaum) string {
	var b strings.Builder
	komma := func(v float64) string { return strings.Replace(fmt.Sprintf("%.1f", v), ".", ",", 1) }
	fmt.Fprintf(&b, "Raum %s, Decke %s m. Wände (Maße in Metern, „bei“ gemessen vom Anfang der Wand):\n", hr.Name, komma(r.decke))
	for i, k := range r.kanten {
		offen := 0
		for _, o := range k.offen {
			if o {
				offen++
			}
		}
		if offen == len(k.offen) || k.l < 0.5 {
			continue
		}
		fmt.Fprintf(&b, "- Wand %s: %s m lang", r.wandName(i), komma(k.l))
		if offen > 0 {
			fmt.Fprintf(&b, ", davon %s m offen zum anderen Teil des Raums", komma(float64(offen)/10))
		}
		for _, f := range r.fenster {
			if f.k == i {
				fmt.Fprintf(&b, "; Fenster %s m breit bei %s m, Brüstung %s m", komma(f.o.Breite), komma(f.s), komma(f.o.Bruestung))
			}
		}
		for _, d := range r.tueren {
			if d.k == i {
				fmt.Fprintf(&b, "; Tür %s m breit bei %s m%s", komma(d.o.Breite), komma(d.s), map[bool]string{true: " (nach draußen)"}[d.aussen])
			}
		}
		if c := r.kamin; c != nil {
			if s := (c.c[0]-k.a[0])*k.u[0] + (c.c[1]-k.a[1])*k.u[1]; s > -0.3 && s < k.l+0.3 && math.Abs((c.c[0]-k.a[0])*k.n[0]+(c.c[1]-k.a[1])*k.n[1]) < 0.6 {
				fmt.Fprintf(&b, "; Kamin bei %s m", komma(s))
			}
		}
		b.WriteString("\n")
	}
	b.WriteString("Dinge (Name, Breite×Tiefe×Höhe, wo die Fotos sie zeigen):\n")
	for i, m := range hr.Moebel {
		fmt.Fprintf(&b, "%d. %s, %s×%s×%s m: „%s“\n", i+1, m.Name, komma(m.Breite), komma(m.Tiefe), komma(m.Hoehe), m.Wo)
	}
	return b.String()
}

const platzSystem = "Du stellst Möbel in einen Grundriss. Die Ortsangaben stammen aus Fotos: links, rechts, vorne, hinten " +
	"sagen, wo die Kamera stand, nicht wo im Raum. Türen und ihr Schwenkbereich bleiben frei. Antworte nur mit JSON: " +
	"{\"dinge\": [{\"nr\": 1, \"wand\": \"A\", \"bei_m\": 1.2} oder {\"nr\": 2, \"zu\": 1, \"wie\": \"vor\"|\"neben\"|\"um\"|" +
	"\"ueber\"|\"unter\"|\"auf\"} oder {\"nr\": 3, \"wie\": \"mitte\"}]}: für jedes Ding eine Wand und wo entlang (die Mitte " +
	"des Dings), oder das Ding, bei dem es steht, und wie. Fenster, Türen, Wände und Kamin in der Liste lässt du weg."

// fragen asks the household model the box has loaded for the room's places, one answer per thing
func (p *platzer) fragen(text string) (map[int]rat, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	var l struct {
		Data []struct {
			ID        string `json:"id"`
			Household bool   `json:"household"`
			Status    *struct {
				Value string `json:"value"`
			} `json:"status"`
		} `json:"data"`
	}
	if err := p.rufen(ctx, "GET", "/models", nil, &l); err != nil {
		return nil, err
	}
	modell := ""
	for _, m := range l.Data {
		if m.Household && m.Status != nil && m.Status.Value == "loaded" {
			modell = m.ID
		}
	}
	if modell == "" {
		return nil, fmt.Errorf("kein Haushaltsmodell geladen")
	}
	var r struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	body := map[string]any{"model": modell, "max_tokens": 2000, "temperature": 0.2, "response_format": map[string]string{"type": "json_object"},
		"chat_template_kwargs": map[string]bool{"enable_thinking": false},
		"messages":             []map[string]string{{"role": "system", "content": platzSystem}, {"role": "user", "content": text}}}
	if err := p.rufen(ctx, "POST", "/chat/completions", body, &r); err != nil || len(r.Choices) == 0 {
		return nil, fmt.Errorf("keine Antwort: %v", err)
	}
	t := r.Choices[0].Message.Content
	if i, j := strings.Index(t, "{"), strings.LastIndex(t, "}"); i >= 0 && j > i {
		t = t[i : j+1]
	}
	var a struct {
		Dinge []rat `json:"dinge"`
	}
	if err := json.Unmarshal([]byte(t), &a); err != nil {
		return nil, fmt.Errorf("kein JSON: %v", err)
	}
	out := map[int]rat{}
	for _, q := range a.Dinge {
		out[q.Nr-1] = q
	}
	return out, nil
}

func (p *platzer) rufen(ctx context.Context, method, pfad string, body, out any) error {
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimSuffix(p.modelURL, "/")+pfad, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if p.key != "" {
		req.Header.Set("Authorization", "Bearer "+p.key)
	}
	res, err := p.c.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s", res.Status)
	}
	return json.NewDecoder(res.Body).Decode(out)
}

// nachRat: the model's place for one thing, if it passes the rules; nil otherwise
func (r *raum) nachRat(a *auftrag, q rat, ms []moebel) []gestellt {
	switch {
	case q.Wand != "":
		k := int(q.Wand[0]) - 'A'
		if len(q.Wand) != 1 || k < 0 || k >= len(r.kanten) {
			return nil
		}
		bei := clamp(q.Bei, a.b/2, r.kanten[k].l-a.b/2) // „bei 0“: at the wall's start
		gs := r.einer(a, r.anWand(a.b, a.t, func(i int) bool { return i == k }), 0, func(c kandidat) float64 { return math.Abs(c.s - bei) })
		if gs == nil || math.Abs(gs[0].s-bei) > 0.8 {
			return nil
		}
		return gs
	case q.Zu > 0 && q.Zu <= len(ms) && q.Zu-1 != a.i:
		if !r.hat(q.Zu - 1) {
			return nil
		}
		return r.relativ(a, q.Wie, []int{q.Zu - 1})
	case q.Wie == "mitte":
		return r.einer(a, r.imRaum(a.b, a.t, r.achsenWinkel()...), 0, func(k kandidat) float64 { return dist(k.r.c, r.mitte()) })
	}
	return nil
}
