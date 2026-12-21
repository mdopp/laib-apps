package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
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
	ueber     string // roboterkarte.json: an admin's „Übernehmen“ over the plan's roboterkarte (ausrichten.go)
	eigen     *eigene
	karteHole func(etage, sauger, karte string) ([]byte, string, error) // a floor's map picture, kept here or Homes'; nil: none
	ablage    *kartenAblage                                             // Robert's maps kept here (kartenablage.go); nil: Homes' only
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

// setzen puts the places into Homes' answer (and each floor's `karte_grund`, for an admin its layer
// `roberts_karte`, and extra on top); anything it cannot read stays as it came
func (p *platzer) setzen(antwort []byte, extra map[string]any) []byte {
	geschosse, hb, err := p.plan()
	var a map[string]any
	if err != nil || json.Unmarshal(antwort, &a) != nil {
		return antwort
	}
	eigen, err := p.eigen.lesen()
	if err != nil {
		log.Printf("rundgang: %s: %v (no admin's place applied)", p.eigen.pfad, err)
	}
	karten := map[string]*kartenStand{}
	for _, eg := range paare(geschosse, a) {
		karten[eg.g.ID] = p.karteVon(eg.em, eg.g)
	}
	einrichtungErgaenzen(geschosse, a, func(id string) bool { return karten[id] != nil && karten[id].k != nil })
	var alle []stelle
	h := sha256.New()
	h.Write(hb)
	fmt.Fprintf(h, "%v\n", eigen)
	for _, eg := range paare(geschosse, a) {
		ks := karten[eg.g.ID]
		if ks == nil {
			ks = &kartenStand{} // a floor einrichtungErgaenzen added: Homes has no map for it
			karten[eg.g.ID] = ks
		}
		fmt.Fprintf(h, "%s karte %s %v\n", eg.g.ID, ks.stand, ks.err)
		rs, _ := eg.em["raeume"].([]any)
		for _, x := range rs {
			rm, _ := x.(map[string]any)
			var hr homesRaum
			if b, _ := json.Marshal(rm); json.Unmarshal(b, &hr) == nil {
				alle = append(alle, stelle{eg.g, rm, hr, eg.g.ID + "/" + hr.ID})
				fmt.Fprintf(h, "%s %v\n", eg.g.ID, hr)
			}
		}
		geraeteStellen(eg.em, eg.g.ID, eigen)
		eg.em["karte_grund"] = ks.grund()
		eg.em["roberts_karte"] = ks.ebene(eg.g.ID) // for everyone since 2026-12-21; an admin's only to lay it
		p.ablage.wlanAuf(eg.em, p.ablage.kartenDerEtage(eg.em))
		wlanSetzen(eg.em, ks)
	}
	p.stellenAlle(fmt.Sprintf("%x", h.Sum(nil)), alle, karten, eigen)
	for k, v := range extra {
		a[k] = v
	}
	b, err := json.Marshal(a)
	if err != nil {
		return antwort
	}
	return b
}

// geraeteStellen: a device an admin placed in the top view (platz.json under its room and its entity id, as a thing's
// name) stands there, before Homes' own place on its Hauskarte (Homes ADR 0008: the house model places)
func geraeteStellen(em map[string]any, etage string, eigen map[string]map[string]eigenPlatz) {
	ds, _ := em["geraete"].([]any)
	for _, x := range ds {
		d, _ := x.(map[string]any)
		raum, _ := d["raum"].(string)
		id, _ := d["id"].(string)
		if e, da := eigen[etage+"/"+raum][id]; da && id != "" {
			d["platz"] = map[string]float64{"x": e.X, "y": e.Y}
		}
	}
}

// plan: the plan's floors, each with roboterkarte.json's map over its own; the bytes both are made of
func (p *platzer) plan() ([]planGeschoss, []byte, error) {
	hb, err := hausLesen(p.haus)
	var plan struct {
		Geschosse []planGeschoss `json:"geschosse"`
	}
	if err == nil {
		err = json.Unmarshal(hb, &plan)
	}
	if err != nil {
		return nil, nil, err
	}
	ueber, ub, uerr := roboterkartenLesen(p.ueber)
	if uerr != nil {
		log.Printf("rundgang: %s: %v (the plan's own roboterkarte applies)", p.ueber, uerr)
	}
	for i, g := range plan.Geschosse {
		if rk := ueber[g.ID]; rk != nil {
			plan.Geschosse[i].Roboter = rk
		}
	}
	return plan.Geschosse, append(hb, ub...), nil
}

// etagenPaar: one of Homes' floors and the plan's floor it is
type etagenPaar struct {
	em map[string]any
	g  planGeschoss
}

// paare: Homes' floors, each with the plan's floor of its id or name
func paare(geschosse []planGeschoss, a map[string]any) []etagenPaar {
	etagen, _ := a["etagen"].([]any)
	var out []etagenPaar
	for _, e := range etagen {
		em, _ := e.(map[string]any)
		id, _ := em["id"].(string)
		name, _ := em["name"].(string)
		for _, g := range geschosse {
			if g.ID == id || strings.ReplaceAll(norm(g.ID), " ", "") == strings.ReplaceAll(norm(name), " ", "") {
				out = append(out, etagenPaar{em, g})
			}
		}
	}
	return out
}

// stellenAlle places every room's things once per change (schluessel) and puts them into the answer
func (p *platzer) stellenAlle(schluessel string, alle []stelle, karten map[string]*kartenStand, eigen map[string]map[string]eigenPlatz) {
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
}

func (ks *kartenStand) grund() string {
	switch {
	case ks.k != nil:
		return ""
	case errors.Is(ks.err, errNeuGezeichnet):
		return grundNeu
	case errors.Is(ks.err, errKarteFehlt):
		return grundFehlt
	case ks.err == nil:
		return grundAusrichten
	case ks.err == errKeinGrundriss:
		return grundPlan
	}
	return grundLesen
}

// karteVon is floor g's map: laid by its roboterkarte where it has one, else through Homes' alignment of the plan
// photo; read once per its time; none where Homes has none
func (p *platzer) karteVon(em map[string]any, g planGeschoss) *kartenStand {
	if p.karteHole == nil {
		return &kartenStand{}
	}
	if g.Roboter != nil {
		return p.karteNachPlan(em, g)
	}
	var hk homesKarte
	if b, _ := json.Marshal(em["karte"]); em["karte"] == nil || json.Unmarshal(b, &hk) != nil {
		return &kartenStand{}
	}
	breite := 0.0
	if gp, _ := em["grundriss_px"].([]any); len(gp) == 2 {
		breite, _ = gp[0].(float64)
	}
	return p.gelesen(g.ID, "ausrichtung "+hk.Stand, func() (*karte, error) {
		if g.Grundriss == nil {
			return nil, errKeinGrundriss
		}
		bild, typ, err := p.karteHole(g.ID, "", "")
		if err != nil {
			return nil, fmt.Errorf("Homes gab die Karte nicht: %w", err)
		}
		k, err := karteLesen(bild, typ, hk, g.Grundriss, breite)
		if k != nil {
			k.stand = hk.Stand
			if hk.Karte != "" { // Homes' own alignment names its map: the Wi-Fi of that map lies on it
				k.namen = []string{hk.Karte, hex.EncodeToString([]byte(hk.Karte))}
			}
		}
		return k, err
	})
}

// karteNachPlan: the floor's map as its roboterkarte names it, when Homes serves that one (another id of the same
// robot on the floor: drawn anew)
func (p *platzer) karteNachPlan(em map[string]any, g planGeschoss) *kartenStand {
	rk, hbs := g.Roboter, p.ablage.kartenDerEtage(em)
	var hb *homesBild
	andere := false
	for i := range hbs {
		if rk.ist(hbs[i]) {
			hb = &hbs[i]
		}
		andere = andere || hbs[i].Sauger == rk.Sauger
	}
	switch {
	case hb == nil && andere:
		return &kartenStand{err: fmt.Errorf("%w (%s nennt die Karte %s nicht mehr)", errNeuGezeichnet, rk.Sauger, rk.Karte)}
	case hb == nil:
		return &kartenStand{err: errKarteFehlt}
	}
	fit, _ := json.Marshal(rk)
	return p.gelesen(g.ID, "passpunkte "+hb.Karte+" "+hb.Stand+" "+string(fit), func() (*karte, error) {
		bild, typ, err := p.karteHole(g.ID, hb.Sauger, hb.Karte)
		if err != nil {
			return nil, fmt.Errorf("Homes gab die Karte nicht: %w", err)
		}
		k, err := karteNachPasspunkten(bild, typ, rk)
		if k != nil {
			k.stand, k.namen = hb.Stand, []string{hb.Karte, hb.Name, hex.EncodeToString([]byte(hb.Name))}
			t, d := bewerten(k, g)
			zeile(map[string]any{"ereignis": "karte", "etage": g.ID, "quelle": k.quelle, "karte": hb.Karte, "stand": hb.Stand,
				"treffer": rund(t), "abdeckung": rund(d), "m_pro_px": rund(k.pixelM)})
		}
		return k, err
	})
}

// gelesen: floor id's map read by lesen, once per schluessel (the picture's time and how it is laid); a picture
// Homes did not give is asked for again next time
func (p *platzer) gelesen(id, schluessel string, lesen func() (*karte, error)) *kartenStand {
	p.mu.Lock()
	ks, da := p.karten[id]
	p.mu.Unlock()
	if da && ks.stand == schluessel {
		return &ks
	}
	ks = kartenStand{stand: schluessel}
	ks.k, ks.err = lesen()
	if ks.err != nil && strings.HasPrefix(ks.err.Error(), "Homes gab") {
		return &ks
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
			b, t, _ = e.masse(b, t, 0)
			if e.H > 0 {
				ms[i].Hoehe = e.H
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
