package main

// Homes' plans and room photos come over once (owner 2026-12-21: all setup of the house in the Rundgang, Homes ADR
// 0008), as its erkennen.json did (erkennung.go): the Rundgang asks Homes for the list
// (GET /intern/rundgang/bilder-alt.json), fetches each plan and each photo with its key, keeps them as its own
// (bilder.go, a picture it has already left as it is), then says DELETE and Homes deletes its copies. 410: Homes
// keeps none (done); 404: a Homes from before (asked again later). Asked at start and every takt until done; one
// '[rundgang] {"ereignis":"uebernahme"}' line each time something came.
//
// What hung on Homes' plan comes along in the same step, before Homes forgets it:
//   - the plan lies where the house's trace says Homes' plan picture lies (haus.json `grundriss`);
//   - a device Homes placed on its plan (plan_px) keeps that place as an admin's (platz.json), unless one is set;
//   - a floor whose Robert's map lay by Homes' alignment of its plan keeps that map, as tie points
//     (roboterkarte.json), unless one is laid there.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"math/cmplx"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/ablage"
)

// bilderAltPfad is Homes' one-time door to its plans and photos (GET the list; DELETE once taken; 410 when none)
const bilderAltPfad = "/intern/rundgang/bilder-alt.json"

type uebernahme struct {
	hs       homes
	b        *bilder
	takt     time.Duration
	mu       sync.Mutex
	tueren   []*tuer
	versucht time.Time
}

// tuer is one of Homes' one-time doors: GET what it still keeps (410: nothing, done; 404: a Homes from before,
// asked again later), nehmen keeps what the Rundgang lacks and says how much of each (one '[rundgang]' line
// ereignis), then DELETE and Homes deletes its copies; an error of nehmen keeps Homes' copies until next time
type tuer struct {
	pfad, ereignis string
	nehmen         func(roh []byte) (map[string]any, error)
	fertig         bool
}

// neueUebernahme brings Homes' plans and photos over (bilder-alt), and with ab Robert's maps, their floors and the
// devices' places (hausmodell-alt, hausmodell.go)
func neueUebernahme(hs homes, b *bilder, takt time.Duration, ab *kartenAblage) *uebernahme {
	u := &uebernahme{hs: hs, b: b, takt: takt}
	u.tueren = []*tuer{{pfad: bilderAltPfad, ereignis: "uebernahme", nehmen: u.bilderNehmen}}
	if ab != nil {
		u.tueren = append(u.tueren, &tuer{pfad: hausmodellAltPfad, ereignis: "hausmodell", nehmen: ab.altNehmen})
	}
	return u
}

// bilderAlt is Homes' list: per floor its plan's size, per area its photos' ids
type bilderAlt struct {
	Grundrisse map[string]struct {
		Breite int `json:"breite"`
		Hoehe  int `json:"hoehe"`
	} `json:"grundrisse"`
	Fotos map[string][]string `json:"fotos"`
}

// schleife asks at start and then every takt until done
func (u *uebernahme) schleife() {
	for !u.holen(true) {
		time.Sleep(u.takt)
	}
}

// holen takes what Homes' doors still hold (jetzt: now, else at most every takt); true when nothing is left to take
func (u *uebernahme) holen(jetzt bool) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	fertig := !slices.ContainsFunc(u.tueren, func(t *tuer) bool { return !t.fertig })
	if fertig || !jetzt && time.Since(u.versucht) < u.takt {
		return fertig
	}
	u.versucht = time.Now()
	fertig = true
	for _, t := range u.tueren {
		if !t.fertig {
			t.fertig = u.tuerHolen(t)
		}
		fertig = fertig && t.fertig
	}
	return fertig
}

// tuerHolen is one door once; true when it is done
func (u *uebernahme) tuerHolen(t *tuer) bool {
	res, err := u.hs.holen("GET", t.pfad, nil)
	if err != nil {
		log.Printf("rundgang: %s: %v", t.ereignis, err)
		return false
	}
	var roh []byte
	switch res.StatusCode {
	case http.StatusGone:
		res.Body.Close()
		return true
	case http.StatusOK:
		roh, err = io.ReadAll(io.LimitReader(res.Body, 1<<20))
		res.Body.Close()
	default:
		res.Body.Close()
		return false // a Homes from before: asked again later
	}
	var n map[string]any
	if err == nil {
		n, err = t.nehmen(roh)
	}
	if n == nil {
		log.Printf("rundgang: %s: Homes' list does not read: %v", t.ereignis, err)
		return false
	}
	n["ereignis"], n["fehler"] = t.ereignis, fehlerText(err)
	zeile(n)
	if err != nil {
		return false // what came is kept; the rest next time, Homes keeps its copies until then
	}
	weg, err := u.hs.holen("DELETE", t.pfad, nil)
	if err != nil {
		log.Printf("rundgang: %s: Homes did not delete: %v", t.ereignis, err)
		return false
	}
	weg.Body.Close()
	if weg.StatusCode != http.StatusOK && weg.StatusCode != http.StatusGone {
		log.Printf("rundgang: %s: Homes did not delete: %s", t.ereignis, weg.Status)
		return false
	}
	log.Printf("rundgang: %s: Homes deleted its copies: %s", t.ereignis, weg.Status)
	return true
}

// bilderNehmen is bilder-alt's list taken
func (u *uebernahme) bilderNehmen(roh []byte) (map[string]any, error) {
	var alt bilderAlt
	if err := json.Unmarshal(roh, &alt); err != nil {
		return nil, err
	}
	n, err := u.nehmen(alt)
	return map[string]any{"grundrisse": n.grundrisse, "fotos": n.fotos, "schon_da": n.schonDa, "geraete": n.geraete, "karten": n.karten}, err
}

func fehlerText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

type gezaehlt struct{ grundrisse, fotos, schonDa, geraete, karten int }

// nehmen keeps every plan and photo of alt the Rundgang does not have, and what hung on Homes' plans
func (u *uebernahme) nehmen(alt bilderAlt) (gezaehlt, error) {
	var n gezaehlt
	var fehler []error
	// first what Homes' plans still say (its answer has plan_px and the alignment only while it keeps them)
	if res, err := u.hs.holen("GET", "/intern/rundgang.json", nil); err == nil {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
		res.Body.Close()
		if res.StatusCode == http.StatusOK && u.hs.platz != nil {
			var e error
			n.geraete, n.karten, e = u.hs.platz.planSichern(b)
			fehler = append(fehler, e)
		}
	} else {
		return n, fmt.Errorf("Homes' Haus: %w", err)
	}
	geschosse, _, _ := u.hs.platz.planOderNichts()
	vorhanden, err := u.b.grundrisse()
	if err != nil {
		return n, err
	}
	for etage, g := range alt.Grundrisse {
		if _, da := vorhanden[etage]; da || !nameRE.MatchString(etage) {
			n.schonDa++
			continue
		}
		raw, err := u.hs.laden("/intern/rundgang/bilder-alt/grundriss/" + etage + ".jpg")
		if err != nil {
			fehler = append(fehler, fmt.Errorf("Grundriss %s: %w", etage, err))
			continue
		}
		jpg, w, h, err := bildNeu(raw, grundrissKante)
		if err != nil {
			fehler = append(fehler, fmt.Errorf("Grundriss %s: %w", etage, err))
			continue
		}
		pp, quelle := lageAusSpur(geschosse, etage, g.Breite, w, h)
		if err := u.b.grundrissSetzen(etage, jpg, w, h, pp, quelle); err != nil {
			fehler = append(fehler, err)
			continue
		}
		n.grundrisse++
	}
	for raum, ids := range alt.Fotos {
		schon := u.b.fotos(raum)
		for _, id := range ids {
			if !nameRE.MatchString(raum) || !nameRE.MatchString(id) || containsStr(schon, id) {
				n.schonDa++
				continue
			}
			raw, err := u.hs.laden("/intern/rundgang/foto/" + raum + "/" + id + ".jpg")
			if err == nil {
				_, err = u.b.fotoNeu(raum, id, raw)
			}
			if err != nil {
				fehler = append(fehler, fmt.Errorf("Foto %s/%s: %w", raum, id, err))
				continue
			}
			n.fotos++
		}
	}
	return n, errors.Join(fehler...)
}

func containsStr(xs []string, x string) bool {
	for _, y := range xs {
		if y == x {
			return true
		}
	}
	return false
}

// laden is one picture from Homes
func (h homes) laden(pfad string) ([]byte, error) {
	res, err := h.holen("GET", pfad, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errors.New(res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, bildBytes))
}

// lageAusSpur is where Homes' plan picture of floor etage lies by the house's trace (its `grundriss`, in the pixels
// of a picture homesBreite wide, now w×h): three corners and their metres; none without a trace
func lageAusSpur(geschosse []planGeschoss, etage string, homesBreite, w, h int) ([]passpunkt, string) {
	for _, g := range geschosse {
		if g.ID != etage || g.Grundriss == nil {
			continue
		}
		zuM := planPxZuM(g.Grundriss)
		if zuM == nil {
			return nil, ""
		}
		k := 1.0
		if homesBreite > 0 {
			k = float64(homesBreite) / float64(w) // the trace's pixels are Homes' picture's
		}
		var pp []passpunkt
		for _, p := range []pt{{0, 0}, {float64(w), 0}, {0, float64(h)}} {
			m := zuM(pt{p[0] * k, p[1] * k})
			pp = append(pp, passpunkt{Px: p, M: pt{rund(m[0]), rund(m[1])}})
		}
		return pp, "homes"
	}
	return nil, ""
}

// planPxZuM is the way from Homes' plan picture's pixels (y down) to the plan's metres, by the trace's two points
// (metreZuPlanPx the other way); nil when they do not span
func planPxZuM(g *grundrissPunkte) func(pt) pt {
	if g == nil || len(g.Px) != 2 || len(g.M) != 2 {
		return nil
	}
	a1, a2 := complex(g.Px[0][0], -g.Px[0][1]), complex(g.Px[1][0], -g.Px[1][1])
	b1, b2 := complex(g.M[0][0], g.M[0][1]), complex(g.M[1][0], g.M[1][1])
	if cmplx.Abs(a2-a1) < 1 || cmplx.Abs(b2-b1) < 1e-6 {
		return nil
	}
	k := (b2 - b1) / (a2 - a1)
	return func(p pt) pt {
		m := b1 + k*(complex(p[0], -p[1])-a1)
		return pt{real(m), imag(m)}
	}
}

// planOderNichts is the plan's floors, none when it does not read
func (p *platzer) planOderNichts() ([]planGeschoss, []byte, error) {
	if p == nil {
		return nil, nil, errKeinHaus
	}
	return p.plan()
}

// planSichern keeps what hung on Homes' plans in its answer b: a device Homes placed on a plan (plan_px) as an
// admin's place where none is (the plan's trace says where that plan lies), and a floor's Robert's map laid by
// Homes' alignment as tie points where none is laid; how many of each
func (p *platzer) planSichern(b []byte) (geraete, karten int, err error) {
	geschosse, _, err := p.plan()
	var a map[string]any
	if err != nil || json.Unmarshal(b, &a) != nil {
		return 0, 0, err
	}
	eigen, err := p.eigen.lesen()
	if err != nil {
		return 0, 0, err
	}
	var fehler []error
	for _, eg := range paare(geschosse, a) {
		zuM := planPxZuM(eg.g.Grundriss)
		ds, _ := eg.em["geraete"].([]any)
		for _, x := range ds {
			d, _ := x.(map[string]any)
			id, _ := d["id"].(string)
			raum, _ := d["raum"].(string)
			pp, _ := d["plan_px"].([]any)
			if zuM == nil || len(pp) != 2 || id == "" || raum == "" {
				continue
			}
			if _, da := eigen[eg.g.ID+"/"+raum][id]; da {
				continue
			}
			u, _ := pp[0].(float64)
			v, _ := pp[1].(float64)
			m := zuM(pt{u, v})
			if e := p.eigen.setzen(eg.g.ID+"/"+raum, id, &eigenPlatz{X: m[0], Y: m[1]}); e != nil {
				fehler = append(fehler, e)
				continue
			}
			geraete++
		}
		if eg.g.Roboter == nil {
			if rk := p.ausAusrichtung(eg); rk != nil {
				if e := p.roboterkarteSetzen(eg.g.ID, rk); e != nil {
					fehler = append(fehler, e)
				} else {
					karten++
				}
			}
		}
	}
	return geraete, karten, errors.Join(fehler...)
}

// ausAusrichtung is the floor's Robert's map as Homes' alignment of its plan lays it, as tie points; nil when it is
// not laid that way or would not be a valid laying
func (p *platzer) ausAusrichtung(eg etagenPaar) *roboterkarte {
	ks := p.karteVon(eg.em, eg.g)
	if ks == nil || ks.k == nil || ks.k.quelle != "ausrichtung" {
		return nil
	}
	var hk homesKarte
	var hbs []homesBild
	kb, _ := json.Marshal(eg.em["karte"])
	bb, _ := json.Marshal(eg.em["roboterkarten"])
	if json.Unmarshal(kb, &hk) != nil || json.Unmarshal(bb, &hbs) != nil {
		return nil
	}
	zuM, ok := ks.k.zuPx.umgekehrt()
	if !ok {
		return nil
	}
	for _, hb := range hbs {
		if hb.Name != hk.Karte || hb.BildPx != [2]int{ks.k.w, ks.k.h} {
			continue
		}
		rk := &roboterkarte{Sauger: hb.Sauger, Karte: hb.Karte, BildPx: hb.BildPx, Gespiegelt: zuM.det() < 0, Hinweis: "aus Homes' Ausrichtung des Grundrisses übernommen " + time.Now().Format("2006-01-02")}
		for _, q := range []pt{{0, 0}, {float64(hb.BildPx[0]), 0}, {0, float64(hb.BildPx[1])}} {
			x, y := zuM.an(q)
			rk.Passpunkte = append(rk.Passpunkte, passpunkt{Px: q, M: pt{rund(x), rund(y)}})
		}
		if z, ok := rk.zuM(); ok {
			rk.MProPx = rund(math.Sqrt(math.Abs(z.det())))
		}
		if rk.gueltig() {
			return rk
		}
		log.Printf("rundgang: uebernahme: %s: Homes' alignment lays the map at %.3f m a pixel, not Robert's: not kept", eg.g.ID, rk.MProPx)
	}
	return nil
}

// roboterkarteSetzen keeps rk as floor etage's Robert's map in roboterkarte.json
func (p *platzer) roboterkarteSetzen(etage string, rk *roboterkarte) error {
	if p.ueber == "" {
		return errors.New("kein roboterkarte.json")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	alle, _, err := roboterkartenLesen(p.ueber)
	if err != nil {
		return err
	}
	alle[etage] = rk
	b, _ := json.MarshalIndent(alle, "", " ")
	return ablage.Ersetzen(p.ueber, b)
}
