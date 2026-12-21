package main

// The house model comes over from Homes once, and Homes' Hauskarte draws from the Rundgang's (owner 2026-12-21, Homes
// ADR 0008; kartenablage.go keeps it).
//
// The move: Homes' door GET /intern/rundgang/hausmodell-alt.json {etagen, kartenstand, plaetze, karten} (its
// etagen.json, kartenstand.json, plaetze.json and the list of its kept map pictures), each picture at
// /hausmodell-alt/karte/<vacuum>/<hex>. The Rundgang takes what it lacks: each picture it does not have as new, a
// map's floor (Homes' own decision as its own, an admin's word as an admin's, never over one it has), each device's
// place (fractions of a map picture) into kartenplaetze.json; then those whose floor has its map laid
// (roboterkarte.json) go into platz.json in metres, as an admin's place, where none is. DELETE only when every picture
// came (uebernahme.go, the same loop as the plans and photos); one '[rundgang] {"ereignis":"hausmodell"}' line.
//
// The Hauskarte: GET /intern/hauskarte.json, per HA floor every map put on it (its picture at
// /intern/hauskarte/karte/<vacuum>/<hex>) and each device's place as a fraction of the floor's laid map's picture:
// from metres (platz.json, an admin's) through that map's tie points, else as Homes kept it. A device the Rundgang only
// estimated is not there: the Hauskarte lists it, as a device without a place.

import (
	"cmp"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"
)

// hausmodellAltPfad is Homes' one-time door to its robots' maps, their floors and the devices' places
const hausmodellAltPfad = "/intern/rundgang/hausmodell-alt.json"

type hausmodellAlt struct {
	Etagen      map[string]map[string]string       `json:"etagen"`
	Kartenstand map[string]map[string]kartenUrteil `json:"kartenstand"`
	Plaetze     map[string]struct {
		X     float64 `json:"x"`
		Y     float64 `json:"y"`
		Etage string  `json:"etage"`
	} `json:"plaetze"`
	Karten []struct {
		Sauger string    `json:"sauger"`
		Karte  string    `json:"karte"`
		Typ    string    `json:"typ"`
		Stand  time.Time `json:"stand"`
	} `json:"karten"`
}

// altNehmen takes Homes' house model (hausmodell-alt's answer roh) where the Rundgang has none
func (a *kartenAblage) altNehmen(roh []byte) (map[string]any, error) {
	var alt hausmodellAlt
	if err := json.Unmarshal(roh, &alt); err != nil {
		return nil, err
	}
	n := map[string]any{"karten": 0, "etagen": 0, "plaetze": 0, "schon_da": 0}
	zaehle := func(was string) { n[was] = n[was].(int) + 1 }
	m, err := a.lesen()
	if err != nil {
		return n, err
	}
	var fehler []error
	for _, k := range alt.Karten {
		if e, da := m.Karten[k.Sauger][k.Karte]; da && !e.Weg && !e.Stand.Before(k.Stand) {
			zaehle("schon_da")
			continue
		}
		b, err := a.hs.laden("/intern/rundgang/hausmodell-alt/karte/" + k.Sauger + "/" + hex.EncodeToString([]byte(k.Karte)))
		if err == nil {
			err = a.bewahren(k.Sauger, k.Karte, b, k.Typ, k.Stand)
		}
		if err != nil {
			fehler = append(fehler, fmt.Errorf("Karte %s %q: %w", k.Sauger, k.Karte, err))
			continue
		}
		zaehle("karten")
	}
	eigen, _ := a.p.eigenLesen()
	fehler = append(fehler, a.aendern(func(m *modell) error {
		etagenNehmen(m, alt, zaehle)
		for id, p := range alt.Plaetze {
			_, da := m.Plaetze[id]
			switch {
			case !geraetRE.MatchString(id) || !(p.X >= 0 && p.X <= 1 && p.Y >= 0 && p.Y <= 1):
			case da || platziert(eigen, id):
				zaehle("schon_da")
			default:
				m.Plaetze[id] = kartenPlatz{X: p.X, Y: p.Y, Etage: p.Etage}
				zaehle("plaetze")
			}
		}
		return nil
	}))
	if _, err := a.plaetzeLegen(); err != nil { // the places wait in kartenplaetze.json: no reason to keep Homes' copy
		log.Printf("rundgang: hausmodell: places not laid yet: %v", err)
	}
	return n, errors.Join(fehler...)
}

// etagenNehmen takes Homes' floors of the maps: its own decision (kartenstand) as the Rundgang's, an admin's word as
// an admin's; never over an admin's word or a map the Rundgang judged
func etagenNehmen(m *modell, alt hausmodellAlt, zaehle func(string)) {
	for v, ks := range alt.Etagen {
		for k, f := range ks {
			_, admin := m.Etagen[v][k]
			selbst := alt.Kartenstand[v][k]
			switch {
			case !geraetRE.MatchString(v) || k == "" || f != "" && !nameRE.MatchString(f):
			case admin || selbst.Etage == f && !m.Stand[v][k].Am.IsZero():
				zaehle("schon_da")
			case selbst.Etage == f && !selbst.Am.IsZero():
				m.Stand[v] = mitEintrag(m.Stand[v], k, kartenUrteil{Etage: f, Am: selbst.Am, Fehlt: selbst.Fehlt})
				zaehle("etagen")
			default:
				m.Etagen[v] = mitEintrag(m.Etagen[v], k, f)
				zaehle("etagen")
			}
		}
	}
}

func mitEintrag[T any](m map[string]T, k string, v T) map[string]T {
	if m == nil {
		m = map[string]T{}
	}
	m[k] = v
	return m
}

func platziert(eigen map[string]map[string]eigenPlatz, id string) bool {
	for _, dinge := range eigen {
		if _, da := dinge[id]; da {
			return true
		}
	}
	return false
}

// eigenLesen is an admin's places; none without them
func (p *platzer) eigenLesen() (map[string]map[string]eigenPlatz, error) {
	if p == nil {
		return nil, nil
	}
	return p.eigen.lesen()
}

// kartenLage is how a floor's laid map lies: fractions of its picture (its viewBox) ↔ the plan's metres
type kartenLage struct {
	etage, karte string // HA's floor, the map's name
	zuM          affin  // the PNG's pixels → metres
	vb, platz    [4]float64
	w, h         int
}

func (l kartenLage) inM(x, y float64) (float64, float64) {
	u := (l.vb[0] + x*l.vb[2] - l.platz[0]) * float64(l.w) / l.platz[2]
	v := (l.vb[1] + y*l.vb[3] - l.platz[1]) * float64(l.h) / l.platz[3]
	return l.zuM.an(pt{u, v})
}

// anteil is the metre point (x, y) as fractions of the picture; false off it
func (l kartenLage) anteil(x, y float64) (float64, float64, bool) {
	zuPx, ok := l.zuM.umgekehrt()
	u, v := zuPx.an(pt{x, y})
	fx := (l.platz[0] + u*l.platz[2]/float64(l.w) - l.vb[0]) / l.vb[2]
	fy := (l.platz[1] + v*l.platz[3]/float64(l.h) - l.vb[1]) / l.vb[3]
	return math.Round(fx*1e4) / 1e4, math.Round(fy*1e4) / 1e4, ok && fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1
}

// lage is floor eg's laid map (its roboterkarte) when it is one kept here, on that floor, of the size it was laid at
func (a *kartenAblage) lage(m modell, eg etagenPaar) *kartenLage {
	rk := eg.g.Roboter
	id, _ := eg.em["id"].(string)
	if rk == nil {
		return nil
	}
	zuM, ok := rk.zuM()
	for k, e := range m.Karten[rk.Sauger] {
		if f, _ := m.etage(rk.Sauger, k); !ok || e.Weg || f != id || !rk.ist(homesBild{Sauger: rk.Sauger, Karte: hex.EncodeToString([]byte(k)), Name: k}) {
			continue
		}
		b, err := os.ReadFile(a.bildPfad(rk.Sauger, k, e.Typ))
		if err != nil {
			continue
		}
		vb, platz, w, h, err := bildRahmen(b, e.Typ)
		if err == nil && vb[2] > 0 && vb[3] > 0 && platz[2] > 0 && platz[3] > 0 && (rk.BildPx == [2]int{} || rk.BildPx == [2]int{w, h}) {
			return &kartenLage{etage: id, karte: k, zuM: zuM, vb: vb, platz: platz, w: w, h: h}
		}
	}
	return nil
}

// hausPaare is Homes' floors paired with the plan's, and Homes' answer read
func (a *kartenAblage) hausPaare() ([]etagenPaar, error) {
	if a.p == nil || a.haus == nil {
		return nil, errors.New("kein Hausplan")
	}
	b, err := a.haus()
	var h map[string]any
	if err == nil {
		err = json.Unmarshal(b, &h)
	}
	if err != nil {
		return nil, fmt.Errorf("Homes' Haus: %w", err)
	}
	geschosse, _, err := a.p.plan()
	return paare(geschosse, h), err
}

// plaetzeLegen puts each place of kartenplaetze.json whose floor's map is laid into platz.json in metres (under its
// room, as an admin's place, where none is) and takes it out there; how many
func (a *kartenAblage) plaetzeLegen() (int, error) {
	m, err := a.lesen()
	if err != nil || len(m.Plaetze) == 0 {
		return 0, err
	}
	ps, err := a.hausPaare()
	if err != nil {
		return 0, err
	}
	eigen, err := a.p.eigenLesen()
	if err != nil {
		return 0, err
	}
	eigene, gelegt := a.eigeneEtage(), map[string]bool{}
	var fehler []error
	for _, eg := range ps {
		l := a.lage(m, eg)
		ds, _ := eg.em["geraete"].([]any)
		for _, x := range ds {
			d, _ := x.(map[string]any)
			id, _ := d["id"].(string)
			raum, _ := d["raum"].(string)
			kp, da := m.Plaetze[id]
			if l == nil || !da || raum == "" || cmp.Or(kp.Etage, eigene) != l.etage {
				continue
			}
			if !platziert(eigen, id) {
				x, y := l.inM(kp.X, kp.Y)
				if err := a.p.eigen.setzen(eg.g.ID+"/"+raum, id, &eigenPlatz{X: x, Y: y}); err != nil {
					fehler = append(fehler, err)
					continue
				}
			}
			gelegt[id] = true
		}
	}
	if len(gelegt) > 0 {
		fehler = append(fehler, a.aendern(func(m *modell) error {
			for id := range gelegt {
				delete(m.Plaetze, id)
			}
			return nil
		}))
		zeile(map[string]any{"ereignis": "plaetze_gelegt", "geraete": len(gelegt)})
	}
	return len(gelegt), errors.Join(fehler...)
}

type hkKarte struct {
	Sauger string    `json:"sauger"`
	Karte  string    `json:"karte"`
	Typ    string    `json:"typ"`
	Stand  time.Time `json:"stand"`
	Px     [2]int    `json:"px"`
	Bild   string    `json:"bild"`
}

type hkPlatz struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Karte string  `json:"karte"`
}

type hkEtage struct {
	ID      string             `json:"id"`
	Karten  []hkKarte          `json:"karten"`
	Plaetze map[string]hkPlatz `json:"plaetze"`
}

// hauskarte: GET /intern/hauskarte.json, for Homes' Hauskarte
func (a *kartenAblage) hauskarte(w http.ResponseWriter, _ *http.Request) {
	m, err := a.lesen()
	if err != nil {
		log.Printf("rundgang: hauskarte: %v", err)
		satzAntwort(w, http.StatusInternalServerError, "Das Hausmodell des Rundgangs lässt sich gerade nicht lesen.")
		return
	}
	etagen := map[string]*hkEtage{}
	for v, ks := range m.Karten {
		for k, e := range ks {
			f, _ := m.etage(v, k)
			if e.Weg || f == "" {
				continue
			}
			if etagen[f] == nil {
				etagen[f] = &hkEtage{ID: f, Plaetze: map[string]hkPlatz{}}
			}
			etagen[f].Karten = append(etagen[f].Karten, hkKarte{Sauger: v, Karte: k, Typ: e.Typ, Stand: e.Stand, Px: [2]int{e.W, e.H}, Bild: "/intern/hauskarte/karte/" + v + "/" + hex.EncodeToString([]byte(k))})
		}
	}
	out := []*hkEtage{}
	for _, e := range etagen {
		sort.Slice(e.Karten, func(i, j int) bool {
			return e.Karten[i].Sauger+"\x00"+e.Karten[i].Karte < e.Karten[j].Sauger+"\x00"+e.Karten[j].Karte
		})
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	eigene := a.eigeneEtage()
	for id, kp := range m.Plaetze {
		if e := etagen[cmp.Or(kp.Etage, eigene)]; e != nil {
			e.Plaetze[id] = hkPlatz{X: kp.X, Y: kp.Y, Karte: cmp.Or(kp.Karte, e.Karten[0].Karte)}
		}
	}
	if err := a.metrePlaetze(m, etagen); err != nil {
		log.Printf("rundgang: hauskarte: the places in metres left out: %v", err)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]any{"etagen": out})
}

// metrePlaetze puts each device an admin placed (platz.json) on its floor's laid map, as fractions of its picture
func (a *kartenAblage) metrePlaetze(m modell, etagen map[string]*hkEtage) error {
	ps, err := a.hausPaare()
	if err != nil {
		return err
	}
	eigen, err := a.p.eigenLesen()
	for _, eg := range ps {
		l := a.lage(m, eg)
		if l == nil || etagen[l.etage] == nil {
			continue
		}
		for ort, dinge := range eigen {
			if !strings.HasPrefix(ort, eg.g.ID+"/") {
				continue
			}
			for name, ep := range dinge {
				if x, y, ok := l.anteil(ep.X, ep.Y); ok && geraetRE.MatchString(name) {
					etagen[l.etage].Plaetze[name] = hkPlatz{X: x, Y: y, Karte: l.karte}
				}
			}
		}
	}
	return err
}

// nurHomes lets only Homes in: its key, and never through Caddy (which adds the proxy header to every request)
func nurHomes(token string, h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		switch {
		case r.Header.Get(proxyHeader) != "" || r.Header.Get("X-Forwarded-For") != "":
			satzAntwort(w, http.StatusForbidden, "Nur von der Box, nicht über die Anmeldung.")
		case token == "" || subtle.ConstantTimeCompare([]byte(tok), []byte(token)) != 1:
			satzAntwort(w, http.StatusUnauthorized, "Nur Homes fragt hier, mit seinem Schlüssel.")
		default:
			h(w, r)
		}
	}
}
