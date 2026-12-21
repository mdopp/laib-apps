package main

// An admin's own places (owner 2026-12-19: „Admins verschieben Möbel“): in the Rundgang's top view an admin drags
// a thing and turns it; its place is kept in the service's own folder (RUNDGANG_PLATZ, /data/platz.json beside the
// plan) by floor, room and the thing's name, so it survives a new recognition that names it the same. It stands
// before everything else: an admin's place, then Robert's map, then the rules. „Zurücksetzen“ takes it out again.
// Who is an admin is the box's login: Authelia's Remote-Groups (comma separated) naming `admins`, trusted only with
// the proxy secret (as Homes reads it, laib DATA.md).

import (
	"github.com/mdopp/laib-apps/apps/rundgang/ablage"

	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// eigenPlatz is one thing's place by an admin: its middle in the plan's metres, its turn; the size and outline it
// had when he moved it (an L from Robert's map stays an L), none: its own size
type eigenPlatz struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	W      float64 `json:"w"`
	B      float64 `json:"b,omitempty"`
	T      float64 `json:"t,omitempty"`
	H      float64 `json:"h,omitempty"` // its height, when he changed it (owner 2026-12-21: „Der Schrank … sollte von mir in der Größe veränderbar sein“)
	Umriss []pt    `json:"umriss,omitempty"`
}

// masse: a thing's width, depth and height with an admin's over them (each only where he gave one)
func (e eigenPlatz) masse(b, t, h float64) (float64, float64, float64) {
	if e.B > 0 && e.T > 0 {
		b, t = e.B, e.T
	}
	if e.H > 0 {
		h = e.H
	}
	return b, t, h
}

// eigene is platz.json: {"<floor>/<room>": {"<thing's name>": eigenPlatz}}
type eigene struct {
	pfad string
	mu   sync.Mutex
}

const maxEigene = 500 // things an admin placed, in the whole house

// lesen is the whole file; none is none; one that does not read is an error and nothing applied
func (e *eigene) lesen() (map[string]map[string]eigenPlatz, error) {
	alle := map[string]map[string]eigenPlatz{}
	if e == nil || e.pfad == "" {
		return alle, nil
	}
	b, err := os.ReadFile(e.pfad)
	if errors.Is(err, os.ErrNotExist) {
		return alle, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &alle)
	}
	return alle, err
}

// setzen keeps p as the place of ding in ort (floor/room); nil takes it out. Written beside and renamed over the
// file, so a reader never sees half of it.
func (e *eigene) setzen(ort, ding string, p *eigenPlatz) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	alle, err := e.lesen()
	if err != nil {
		return err
	}
	n := 0
	for _, r := range alle {
		n += len(r)
	}
	if p == nil {
		delete(alle[ort], ding)
		if len(alle[ort]) == 0 {
			delete(alle, ort)
		}
	} else {
		if _, da := alle[ort][ding]; !da && n >= maxEigene {
			return errVoll
		}
		if alle[ort] == nil {
			alle[ort] = map[string]eigenPlatz{}
		}
		q := eigenPlatz{X: rund(p.X), Y: rund(p.Y), W: rund(p.W), B: rund(p.B), T: rund(p.T), H: rund(p.H)}
		for _, u := range p.Umriss {
			q.Umriss = append(q.Umriss, pt{rund(u[0]), rund(u[1])})
		}
		alle[ort][ding] = q
	}
	b, _ := json.MarshalIndent(alle, "", " ")
	return ablage.Ersetzen(e.pfad, b)
}

var errVoll = errors.New("zu viele eigene Plätze")

// istAdmin: the box's login says the person is in `admins`
func istAdmin(r *http.Request) bool {
	for _, g := range strings.Split(r.Header.Get("Remote-Groups"), ",") {
		if strings.TrimSpace(g) == "admins" {
			return true
		}
	}
	return false
}

func satzAntwort(w http.ResponseWriter, code int, satz string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	b, _ := json.Marshal(map[string]string{"satz": satz})
	w.Write(b)
}

// platzSetzen: POST platz {etage, raum, ding, x, y, w} or {etage, raum, ding, zuruecksetzen: true}, an admin only
func (e *eigene) platzSetzen(w http.ResponseWriter, r *http.Request) {
	if !istAdmin(r) {
		satzAntwort(w, http.StatusForbidden, "Möbel verschieben dürfen nur Admins.")
		return
	}
	var q struct {
		Etage, Raum, Ding string
		X, Y, W, B, T, H  float64
		Umriss            []pt
		Zuruecksetzen     bool
	}
	ok := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<10)).Decode(&q) == nil
	gut := func(s string) bool { return s != "" && len(s) <= 120 && !strings.Contains(s, "\n") } // a room may be „heizung/pv“
	form := q.B >= 0 && q.B < 8 && q.T >= 0 && q.T < 8 && q.H >= 0 && q.H < 6 && (len(q.Umriss) == 0 || len(q.Umriss) >= 3 && len(q.Umriss) <= 16)
	for _, u := range q.Umriss {
		form = form && math.Abs(u[0]-q.X) < 8 && math.Abs(u[1]-q.Y) < 8
	}
	if !ok || !form || !gut(q.Etage) || strings.Contains(q.Etage, "/") || !gut(q.Raum) || !gut(q.Ding) || !(math.Abs(q.X) < 500 && math.Abs(q.Y) < 500 && math.Abs(q.W) < 100) {
		satzAntwort(w, http.StatusBadRequest, "Das lässt sich so nicht speichern.")
		return
	}
	var p *eigenPlatz
	satz := "Zurückgesetzt"
	if !q.Zuruecksetzen {
		p, satz = &eigenPlatz{X: q.X, Y: q.Y, W: q.W, B: q.B, T: q.T, H: q.H, Umriss: q.Umriss}, "Gespeichert"
	}
	err := e.setzen(q.Etage+"/"+q.Raum, q.Ding, p)
	switch {
	case err == nil:
		b, _ := json.Marshal(struct {
			T        int64  `json:"t"`
			Ereignis string `json:"ereignis"`
			Wer      string `json:"wer"`
			Ort      string `json:"ort"`
			Ding     string `json:"ding"`
			Platz    any    `json:"platz"`
		}{time.Now().UnixMilli(), "eigen", r.Header.Get("Remote-User"), q.Etage + "/" + q.Raum, q.Ding, p})
		log.Printf("[rundgang] %s", b)
		satzAntwort(w, http.StatusOK, satz)
	case errors.Is(err, errVoll):
		satzAntwort(w, http.StatusInsufficientStorage, "Es sind schon 500 Möbel von Hand gestellt; setz erst eines zurück.")
	default:
		log.Printf("rundgang: %s: %v", e.pfad, err)
		satzAntwort(w, http.StatusServiceUnavailable, "Der Platz ließ sich nicht speichern: der Rundgang darf auf der Box noch nichts ablegen. Sag es dem, der die Box betreut.")
	}
}
