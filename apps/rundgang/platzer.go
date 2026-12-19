package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"slices"
	"strings"
	"sync"
	"time"
)

// platzer places the things of Homes' answer on the plan, once per change (the plan's file, a room's things, a
// robot's map, an admin's places), and keeps the result (the newest change only). A pass with the household model
// was measured on a real house and placed no better than the rules (2026-12-19); it is not here.
//
// Per room, in this order: what an admin placed (eigen.go), then what Robert's map shows where the floor's plan is
// aligned on it (karte.go, flecken.go: a footprint takes the thing it fits, the rules' guess saying which is
// nearer; a big one nobody named is „Unbekanntes Möbelstück“), then the rules for the rest (platz.go, regeln.go).
type platzer struct {
	haus      string
	eigen     *eigene
	karteHole func(etage string) ([]byte, string, error) // the floor's map picture from Homes; nil: none
	mu        sync.Mutex
	fertig    map[string]platzErgebnis // change → result
	karten    map[string]kartenStand   // floor → its map, read, by its time
}

type platzErgebnis struct {
	raeume map[string][]moebel // floor/room → placed things
}

type kartenStand struct {
	stand string
	k     *karte
	err   error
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

// what a floor says when its furniture is not from Robert's map (the page shows it to admins)
const (
	grundAusrichten = "ausrichten" // Homes has no map under the floor's plan
	grundPlan       = "plan"       // haus.json does not say where Homes' plan lies
	grundLesen      = "lesen"      // the map did not read
)

// setzen puts the places into Homes' answer (and each floor's `karte_grund`, and extra on top); anything it cannot
// read stays as it came
func (p *platzer) setzen(antwort []byte, extra map[string]any) []byte {
	hb, err := hausLesen(p.haus)
	var plan struct {
		Geschosse []planGeschoss `json:"geschosse"`
	}
	var a map[string]any
	if err != nil || json.Unmarshal(hb, &plan) != nil || json.Unmarshal(antwort, &a) != nil {
		return antwort
	}
	eigen, err := p.eigen.lesen()
	if err != nil {
		log.Printf("rundgang: %s: %v (no admin's place applied)", p.eigen.pfad, err)
	}
	einrichtungErgaenzen(plan.Geschosse, a)
	etagen, _ := a["etagen"].([]any)
	var alle []stelle
	karten := map[string]*kartenStand{}
	h := sha256.New()
	h.Write(hb)
	fmt.Fprintf(h, "%v\n", eigen)
	for _, e := range etagen {
		em, _ := e.(map[string]any)
		id, _ := em["id"].(string)
		name, _ := em["name"].(string)
		for _, g := range plan.Geschosse {
			if g.ID != id && strings.ReplaceAll(norm(g.ID), " ", "") != strings.ReplaceAll(norm(name), " ", "") {
				continue
			}
			karten[g.ID] = p.karteVon(id, em, g)
			fmt.Fprintf(h, "%s karte %s %v\n", g.ID, karten[g.ID].stand, karten[g.ID].err)
			rs, _ := em["raeume"].([]any)
			for _, x := range rs {
				rm, _ := x.(map[string]any)
				var hr homesRaum
				if b, _ := json.Marshal(rm); json.Unmarshal(b, &hr) == nil {
					alle = append(alle, stelle{g, rm, hr, g.ID + "/" + hr.ID})
					fmt.Fprintf(h, "%s %v\n", g.ID, hr)
				}
			}
			em["karte_grund"] = karten[g.ID].grund()
		}
	}
	schluessel := fmt.Sprintf("%x", h.Sum(nil))
	p.mu.Lock()
	fertig, ok := p.fertig[schluessel]
	p.mu.Unlock()
	if !ok {
		fertig = platzErgebnis{raeume: map[string][]moebel{}}
		for g, ks := range karten {
			if ks.err != nil {
				zeile(map[string]any{"ereignis": "karte", "etage": g, "grund": ks.err.Error()})
			}
		}
		for _, s := range alle {
			fertig.raeume[s.name] = raumStellen(s.g, s.hr, karten[s.g.ID].k, eigen[s.name])
		}
		p.mu.Lock()
		p.fertig = map[string]platzErgebnis{schluessel: fertig}
		p.mu.Unlock()
	}
	for _, s := range alle {
		if ms, da := fertig.raeume[s.name]; da {
			s.roh["moebel"] = ms
		}
	}
	for k, v := range extra {
		a[k] = v
	}
	b, err := json.Marshal(a)
	if err != nil {
		return antwort
	}
	return b
}

func (ks *kartenStand) grund() string {
	switch {
	case ks.k != nil:
		return ""
	case ks.err == nil:
		return grundAusrichten
	case ks.err == errKeinGrundriss:
		return grundPlan
	}
	return grundLesen
}

// karteVon is floor id's map, read once per its time (Homes' `karte.stand`); none where Homes has none
func (p *platzer) karteVon(id string, em map[string]any, g planGeschoss) *kartenStand {
	var hk homesKarte
	if b, _ := json.Marshal(em["karte"]); em["karte"] == nil || json.Unmarshal(b, &hk) != nil || p.karteHole == nil {
		return &kartenStand{}
	}
	p.mu.Lock()
	ks, da := p.karten[id]
	p.mu.Unlock()
	if da && ks.stand == hk.Stand {
		return &ks
	}
	ks = kartenStand{stand: hk.Stand}
	breite := 0.0
	if gp, _ := em["grundriss_px"].([]any); len(gp) == 2 {
		breite, _ = gp[0].(float64)
	}
	if g.Grundriss == nil {
		ks.err = errKeinGrundriss
	} else if bild, typ, err := p.karteHole(id); err != nil {
		ks.err = fmt.Errorf("Homes gab die Karte nicht: %w", err)
		return &ks // asked again next time
	} else {
		ks.k, ks.err = karteLesen(bild, typ, hk, g.Grundriss, breite)
	}
	p.mu.Lock()
	if p.karten == nil {
		p.karten = map[string]kartenStand{}
	}
	p.karten[id] = ks
	p.mu.Unlock()
	return &ks
}

func zeile(v any) {
	b, _ := json.Marshal(v)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	m["t"] = time.Now().UnixMilli()
	b, _ = json.Marshal(m)
	log.Printf("[rundgang] %s", b)
}

func raumStellen(g planGeschoss, hr homesRaum, k *karte, eigen map[string]eigenPlatz) []moebel {
	teile := raeumeVon(g, hr.ID, hr.Name)
	if mitEinrichtung(teile) {
		return einrichten(g.ID+"/"+hr.ID, hr, teile, eigen)
	}
	if len(teile) == 0 || len(hr.Moebel) == 0 && k == nil {
		return []moebel{}
	}
	ms := slices.Clone(hr.Moebel)
	for i := range ms {
		_, da := eigen[ms[i].Name]
		ms[i].Vermutet = ms[i].Vermutet && !da // an admin who placed it says it is there
	}
	ms, weg := auslesen(hr.ID, ms)
	fs := map[int]fest{}
	for i, m := range ms {
		if e, da := eigen[m.Name]; da {
			b, t, _ := masse(m, sorte(m))
			if e.B > 0 && e.T > 0 {
				b, t = e.B, e.T
			}
			fs[i] = fest{r: rechteck{c: pt{e.X, e.Y}, w: e.W, b: b, t: t}, regel: "vom Admin gestellt", vonHand: true, umriss: e.Umriss}
		}
	}
	var kartenLog []kartenEintrag
	if k != nil {
		ms, kartenLog = ausKarte(g, teile, hr.ID, ms, k, fs)
	}
	for _, e := range kartenLog {
		zeile(e)
	}
	r := neuerRaum(g, teile, g.Raeume)
	out, eintraege := r.stellen(hr.ID, ms, fs)
	eintraege = append(weg, eintraege...)
	for _, e := range eintraege {
		zeile(struct {
			Ereignis string `json:"ereignis"`
			eintrag
		}{"platz", e})
	}
	if out == nil {
		out = []moebel{}
	}
	return out
}

// ausKarte: Robert's footprints in the room, each given the thing it fits (into fs), a big one nobody named added as
// „Unbekanntes Möbelstück“; what an admin placed takes the footprint under it
func ausKarte(g planGeschoss, teile []planRaum, name string, ms []moebel, k *karte, fs map[int]fest) ([]moebel, []kartenEintrag) {
	r := neuerRaum(g, teile, g.Raeume)
	flecken, log := r.flecken(name, k, g)
	if len(flecken) == 0 {
		return ms, log
	}
	var frei []fleck
	for _, f := range flecken {
		unter := false
		for _, e := range fs {
			unter = unter || ueberlappt(e.r, f.r) && innerhalb(f.r.c, e.r, 0.3)
		}
		if unter {
			log = append(log, kartenEintrag{Ereignis: "zuordnung", Raum: name, Fleck: f.nr, Art: f.art, Grund: "unter einem vom Admin gestellten Ding"})
			continue
		}
		frei = append(frei, f)
	}
	rat := map[int]pt{} // where the rules alone (after the admin's places) put each thing
	probe := neuerRaum(g, teile, g.Raeume)
	probe.stellen(name, ms, fs)
	for _, gs := range probe.gestellt {
		if _, da := rat[gs.i]; !da {
			rat[gs.i] = gs.r.c
		}
	}
	zu, zlog := zuordnen(name, ms, frei, func(i int) bool { _, da := fs[i]; return !da }, rat)
	log = append(log, zlog...)
	for i, f := range zu {
		x := fest{r: f.r, regel: "aus Roberts Karte (" + map[string]string{"L": "L-Form", "lang": "lang an der Wand", "rechteck": "Rechteck", "beine": "Beine um den Tisch"}[f.art] + ")", ausKarte: true, umriss: f.umriss}
		if f.art == "beine" { // the legs say where; the table keeps its size. Chairs along its long sides make the
			// legs' patch longer across the table than along it (as umHerum puts them): then it lies across the patch.
			b, t, _ := masse(ms[i], sorte(ms[i]))
			x.r.b, x.r.t = b, t
			if f.r.b > 1.15*f.r.t {
				x.r.w += math.Pi / 2
			}
		}
		fs[i] = x
	}
	out := ms
	for _, f := range frei {
		if f.art == "beine" || f.flaeche <= unbekannt || slicesContainsFleck(zu, f.nr) {
			continue
		}
		if len(out) == len(ms) {
			out = append([]moebel{}, ms...)
		}
		fs[len(out)] = fest{r: f.r, regel: "aus Roberts Karte: dort kommt der Sauger nicht hin", ausKarte: true, umriss: f.umriss}
		out = append(out, moebel{Name: "Unbekanntes Möbelstück", Art: "unbekannt", Breite: f.r.b, Tiefe: f.r.t, Hoehe: 0.8})
	}
	return out, log
}

func slicesContainsFleck(zu map[int]fleck, nr int) bool {
	for _, f := range zu {
		if f.nr == nr {
			return true
		}
	}
	return false
}
