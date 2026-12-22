package main

// The house model's laid maps (kartenablage.go keeps them): how a floor's laid map of Robert lies on the plan, and the
// places still waiting in kartenplaetze.json (fractions of their floor's map, from before the Rundgang held the map)
// for that map to be laid; once it is, plaetzeLegen puts each into platz.json in metres. Homes reads none of it (the
// one map is the Rundgang's, Homes ADR 0008); `/intern` is only the recognition's (erkennung.go), with Homes' key.

import (
	"cmp"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"

	"github.com/mdopp/laib-apps/apps/rundgang/protokoll"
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
		return nil, protokoll.Errorf("kein Hausplan")
	}
	b, err := a.haus()
	var h map[string]any
	if err == nil {
		err = json.Unmarshal(b, &h)
	}
	if err != nil {
		return nil, protokoll.Errorf("Homes' Haus: %w", err)
	}
	geschosse, _, err := a.p.plan()
	return paare(geschosse, h), err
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
