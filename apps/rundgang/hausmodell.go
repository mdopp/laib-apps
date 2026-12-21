package main

// Homes' Hauskarte draws from the Rundgang's house model (owner 2026-12-21, Homes ADR 0008; kartenablage.go keeps it):
// GET /intern/hauskarte.json, first every floor of the plan that is an HA floor, bottom up as the Rundgang's floor
// buttons, with the Rundgang's name for it and its kept list (zeichnung.go: the family's top view, which Homes draws),
// then the HA floors that only have a map; per floor every map put on it (its picture at
// /intern/hauskarte/karte/<vacuum>/<hex>, and for the floor's laid map how its picture lies on the plan: `lage`, its
// fractions → metres) and each device an admin placed (platz.json, in metres) as a fraction of the floor's laid map's
// picture, through that map's tie points, and each place still waiting in kartenplaetze.json for its floor's map to be
// laid, as it is (once the map is laid, plaetzeLegen puts it into platz.json in metres). A device the Rundgang only
// estimated is not there: the Hauskarte lists it, as a device without a place.

import (
	"cmp"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"maps"
	"math"
	"net/http"
	"os"
	"slices"
	"sort"
	"strings"
	"time"
)

// eigenLesen is an admin's places; none without them
func (p *platzer) eigenLesen() (map[string]map[string]eigenPlatz, error) {
	if p == nil {
		return nil, nil
	}
	return p.eigen.lesen()
}

// kartenLage is how a floor's laid map lies: fractions of its picture (its viewBox) ↔ the plan's metres
type kartenLage struct {
	etage, karte, sauger string // HA's floor, the map's name, its robot
	zuM                  affin  // the PNG's pixels → metres
	vb, platz            [4]float64
	w, h                 int
}

// bruch is the laid map as one affine map, fractions (fx, fy) of its picture (its viewBox) → the plan's metres: the
// fraction is a pixel of the PNG it was laid by (u = (vb0 + fx·vb2 − platz0)·w/platz2, v likewise), then its tie points
func (l kartenLage) bruch() affin {
	cu, du := l.vb[2]*float64(l.w)/l.platz[2], (l.vb[0]-l.platz[0])*float64(l.w)/l.platz[2]
	cv, dv := l.vb[3]*float64(l.h)/l.platz[3], (l.vb[1]-l.platz[1])*float64(l.h)/l.platz[3]
	z := l.zuM
	return affin{z[0] * cu, z[1] * cv, z[0]*du + z[1]*dv + z[2], z[3] * cu, z[4] * cv, z[3]*du + z[4]*dv + z[5]}
}

func (l kartenLage) inM(x, y float64) (float64, float64) { return l.bruch().an(pt{x, y}) }

// anteil is the metre point (x, y) as fractions of the picture; false off it
func (l kartenLage) anteil(x, y float64) (float64, float64, bool) {
	zu, ok := l.bruch().umgekehrt()
	fx, fy := zu.an(pt{x, y})
	return math.Round(fx*1e4) / 1e4, math.Round(fy*1e4) / 1e4, ok && fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1
}

// lage is floor eg's laid map (its roboterkarte) when it is one kept here, on that floor, of the size it was laid at
func (a *kartenAblage) lage(m modell, eg etagenPaar) *kartenLage {
	rk, id := eg.g.Roboter, eg.haID()
	if rk == nil {
		return nil
	}
	zuM, ok := rk.zuM()
	for k, e := range m.Karten[rk.Sauger] {
		if f, _ := m.etage(rk.Sauger, k); !ok || e.Weg || f != id || !rk.ist(etagenKarte{Sauger: rk.Sauger, Karte: hex.EncodeToString([]byte(k)), Name: k}) {
			continue
		}
		b, err := os.ReadFile(a.bildPfad(rk.Sauger, k, e.Typ))
		if err != nil {
			continue
		}
		vb, platz, w, h, err := bildRahmen(b, e.Typ)
		if err == nil && vb[2] > 0 && vb[3] > 0 && platz[2] > 0 && platz[3] > 0 && (rk.BildPx == [2]int{} || rk.BildPx == [2]int{w, h}) {
			return &kartenLage{etage: id, karte: k, sauger: rk.Sauger, zuM: zuM, vb: vb, platz: platz, w: w, h: h}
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

type hkKarte struct {
	Sauger string    `json:"sauger"`
	Karte  string    `json:"karte"`
	Typ    string    `json:"typ"`
	Stand  time.Time `json:"stand"`
	Px     [2]int    `json:"px"`
	Bild   string    `json:"bild"`
	Lage   *affin    `json:"lage,omitempty"` // laid on the plan: fractions of the picture → metres (kartenLage.bruch)
}

type hkPlatz struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Karte string  `json:"karte"`
}

type hkEtage struct {
	ID        string             `json:"id"`
	Name      string             `json:"name,omitempty"` // the Rundgang's name of the floor (a plan floor's)
	Karten    []hkKarte          `json:"karten"`
	Plaetze   map[string]hkPlatz `json:"plaetze"`
	Zeichnung json.RawMessage    `json:"zeichnung,omitempty"` // the floor's kept list (zeichnung.go), when there is one
}

// the floors' names as the Rundgang's buttons say them (web/rundgang.js NAMEN, etagenName)
var geschossNamen = map[string]string{"keller": "Keller", "kg": "Keller", "erdgeschoss": "Erdgeschoss", "eg": "Erdgeschoss",
	"1_og": "1 OG", "og": "1 OG", "2_og": "2 OG", "dg": "Dachgeschoss"}

func geschossName(g planGeschoss) string { return cmp.Or(g.Name, geschossNamen[g.ID], g.ID) }

// planEtagen: the plan's floors that are HA floors, bottom up, each once: by Homes' floors (their id or name); when
// Homes does not answer, by the HA floor a floor's kept list names
func (a *kartenAblage) planEtagen() ([]etagenPaar, error) {
	ps, err := a.hausPaare()
	if err != nil && a.p != nil {
		geschosse, _, _ := a.p.plan()
		for _, g := range geschosse {
			if _, z := a.b.zeichnungLesen(g.ID); z != nil && z.HaEtage != "" {
				ps = append(ps, etagenPaar{em: map[string]any{"id": z.HaEtage}, g: g})
			}
		}
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].g.Boden < ps[j].g.Boden })
	gesehen := map[string]bool{}
	return slices.DeleteFunc(ps, func(eg etagenPaar) bool {
		dabei := gesehen[eg.haID()] || gesehen["plan "+eg.g.ID]
		gesehen[eg.haID()], gesehen["plan "+eg.g.ID] = true, true
		return dabei || eg.haID() == ""
	}), err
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
	for _, e := range etagen {
		sort.Slice(e.Karten, func(i, j int) bool {
			return e.Karten[i].Sauger+"\x00"+e.Karten[i].Karte < e.Karten[j].Sauger+"\x00"+e.Karten[j].Karte
		})
	}
	eigene := a.eigeneEtage()
	for id, kp := range m.Plaetze {
		if e := etagen[cmp.Or(kp.Etage, eigene)]; e != nil {
			e.Plaetze[id] = hkPlatz{X: kp.X, Y: kp.Y, Karte: cmp.Or(kp.Karte, e.Karten[0].Karte)}
		}
	}
	ps, err := a.planEtagen()
	if err != nil {
		log.Printf("rundgang: hauskarte: the plan's floors by the kept lists only: %v", err)
	}
	if err := a.metrePlaetze(m, etagen, ps); err != nil {
		log.Printf("rundgang: hauskarte: the places in metres left out: %v", err)
	}
	out := []*hkEtage{}
	for _, eg := range ps { // the plan's floors first, bottom up, also without a map
		e := etagen[eg.haID()]
		if e == nil {
			e = &hkEtage{ID: eg.haID(), Karten: []hkKarte{}, Plaetze: map[string]hkPlatz{}}
		}
		e.Name = geschossName(eg.g)
		e.Zeichnung, _ = a.b.zeichnungLesen(eg.g.ID)
		out = append(out, e)
		delete(etagen, eg.haID())
	}
	rest := slices.SortedFunc(maps.Values(etagen), func(x, y *hkEtage) int { return strings.Compare(x.ID, y.ID) })
	out = append(out, rest...)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]any{"etagen": out})
}

// metrePlaetze puts each device an admin placed (platz.json) on its floor's laid map, as fractions of its picture,
// and says with that map how its picture lies on the plan
func (a *kartenAblage) metrePlaetze(m modell, etagen map[string]*hkEtage, ps []etagenPaar) error {
	if a.p == nil {
		return nil
	}
	eigen, err := a.p.eigenLesen()
	for _, eg := range ps {
		l := a.lage(m, eg)
		if l == nil || etagen[l.etage] == nil {
			continue
		}
		for i, k := range etagen[l.etage].Karten {
			if k.Sauger == l.sauger && k.Karte == l.karte {
				b := l.bruch()
				etagen[l.etage].Karten[i].Lage = &b
			}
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

// platziert: whether an admin placed id anywhere
func platziert(eigen map[string]map[string]eigenPlatz, id string) bool {
	for _, dinge := range eigen {
		if _, da := dinge[id]; da {
			return true
		}
	}
	return false
}
