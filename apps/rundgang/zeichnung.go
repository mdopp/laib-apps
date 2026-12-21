package main

// One picture of the house (owner 2026-12-21: Homes' Hauskarte and the Rundgang's top view were „two pictures of one
// house“): a floor from above is one list, the „Zeichnung“, built by the page (web/zeichnung.js) exactly as the family's
// top view draws it at whole-floor zoom on a phone. An admin's page sends each floor's list when it changed (POST
// zeichnung/<floor>, Remote-Groups `admins`); it is checked strictly and kept as zeichnungen/<floor>.json beside the
// house's pictures, replaced whole. geraete.json tells an admin's page the kept lists' hashes; Homes gets the lists
// with its Hauskarte (hausmodell.go). Lines `zeichnung` {etage, hash, raeume, waende, moebel, geraete}.

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/mdopp/laib-apps/apps/rundgang/ablage"
)

type zPunkt [2]float64

type zRaum struct {
	Umriss  []zPunkt `json:"umriss"`
	Art     string   `json:"art"`
	Name    string   `json:"name"`
	Area    string   `json:"area"`
	Etikett *zPunkt  `json:"etikett"`
}

type zTreppe struct {
	Umriss  []zPunkt `json:"umriss"`
	Etikett *zPunkt  `json:"etikett"` // where „Treppe“ is written (the biggest stairwell), null for the others
}

type zWand struct {
	A zPunkt  `json:"a"`
	B zPunkt  `json:"b"`
	D float64 `json:"d"`
}

type zMoebel struct {
	Umriss []zPunkt `json:"umriss"`
}

type zGeraet struct {
	Entity string  `json:"entity"`
	Art    string  `json:"art"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	AX     float64 `json:"ax"`
	AY     float64 `json:"ay"`
}

// zeichnung is one floor's list as the page builds it (web/zeichnung.js zeichnungJson), in plan metres
type zeichnung struct {
	Etage   string     `json:"etage"`
	HaEtage string     `json:"ha_etage"`
	Name    string     `json:"name"`
	Rahmen  [4]float64 `json:"rahmen"`
	Raeume  []zRaum    `json:"raeume"`
	Treppen []zTreppe  `json:"treppen"`
	Waende  []zWand    `json:"waende"`
	Moebel  []zMoebel  `json:"moebel"`
	Geraete []zGeraet  `json:"geraete"`
	Hash    string     `json:"hash"`
}

var (
	areaRE = regexp.MustCompile(`^[a-z0-9_]{0,100}$`)
	hashRE = regexp.MustCompile(`^[0-9a-f]{64}$`)
	// the kinds a room and a device symbol are drawn as (web/plan.js grundListe, web/geraete.js symbolArt)
	raumArten   = map[string]bool{"raum": true, "zu": true, "draussen": true}
	geraetArten = map[string]bool{"licht": true, "tv": true, "lautsprecher": true, "rollo": true, "schalter": true, "heizung": true, "sauger": true, "sensor": true}
)

const (
	maxRaeume, maxWaende, maxMoebel, maxGeraete, maxPunkte = 400, 2000, 2000, 500, 200
	maxMeter, maxName                                      = 1000.0, 80
)

// pruefen: what is wrong with z for floor etage, "" when nothing
func (z *zeichnung) pruefen(etage string) string {
	switch {
	case z.Etage != etage:
		return "die Zeichnung ist für ein anderes Geschoss"
	case !areaRE.MatchString(z.HaEtage) || !hashRE.MatchString(z.Hash):
		return "Geschoss oder Prüfsumme sind ungültig"
	case utf8.RuneCountInString(z.Name) > maxName:
		return "der Name ist zu lang"
	case len(z.Raeume) > maxRaeume || len(z.Waende) > maxWaende || len(z.Moebel) > maxMoebel || len(z.Geraete) > maxGeraete:
		return "zu viele Teile"
	case !zahlen(z.Rahmen[:]...):
		return "der Rahmen ist ungültig"
	}
	var umrisse [][]zPunkt
	for _, r := range z.Raeume {
		if !raumArten[r.Art] || utf8.RuneCountInString(r.Name) > maxName || !areaRE.MatchString(r.Area) || !punkt(r.Etikett) {
			return "ein Raum ist ungültig"
		}
		umrisse = append(umrisse, r.Umriss)
	}
	for _, t := range z.Treppen {
		if !punkt(t.Etikett) {
			return "eine Treppe ist ungültig"
		}
		umrisse = append(umrisse, t.Umriss)
	}
	for _, m := range z.Moebel {
		umrisse = append(umrisse, m.Umriss)
	}
	for _, u := range umrisse {
		if len(u) < 3 || len(u) > maxPunkte || !punkte(u) {
			return "ein Umriss ist ungültig"
		}
	}
	for _, w := range z.Waende {
		if !punkte([]zPunkt{w.A, w.B}) || !zahlen(w.D) || w.D < 0 {
			return "eine Wand ist ungültig"
		}
	}
	for _, g := range z.Geraete {
		if !geraetRE.MatchString(g.Entity) || !geraetArten[g.Art] || !zahlen(g.X, g.Y, g.AX, g.AY) {
			return "ein Gerät ist ungültig"
		}
	}
	return ""
}

// zahlen: finite and within ±1000 m
func zahlen(v ...float64) bool {
	for _, x := range v {
		if math.IsNaN(x) || math.Abs(x) > maxMeter {
			return false
		}
	}
	return true
}

func punkte(u []zPunkt) bool {
	for _, p := range u {
		if !zahlen(p[0], p[1]) {
			return false
		}
	}
	return true
}

func punkt(p *zPunkt) bool { return p == nil || zahlen(p[0], p[1]) }

// geschossIDs: the plan's floors
func geschossIDs(hausPfad string) map[string]bool {
	b, err := hausLesen(hausPfad)
	var plan struct {
		Geschosse []struct {
			ID string `json:"id"`
		} `json:"geschosse"`
	}
	ids := map[string]bool{}
	if err == nil && json.Unmarshal(b, &plan) == nil {
		for _, g := range plan.Geschosse {
			ids[g.ID] = true
		}
	}
	return ids
}

func (b *bilder) zeichnungPfad(etage string) string { return b.pfad("zeichnungen", etage+".json") }

// zeichnungSetzen: POST zeichnung/<floor> {the list}, an admin only
func (b *bilder) zeichnungSetzen(hausPfad string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		etage := r.PathValue("etage")
		if !istAdmin(r) {
			satzAntwort(w, http.StatusForbidden, "Den Plan für Homes speichern nur Admins.")
			return
		}
		if !nameRE.MatchString(etage) || !geschossIDs(hausPfad)[etage] {
			satzAntwort(w, http.StatusNotFound, "Dieses Geschoss hat der Plan nicht.")
			return
		}
		var z zeichnung
		roh, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
		if err == nil {
			dec := json.NewDecoder(bytes.NewReader(roh))
			dec.DisallowUnknownFields()
			if err = dec.Decode(&z); err == nil && dec.More() {
				err = errors.New("mehr als eine Zeichnung")
			}
		}
		grund := ""
		if err != nil {
			grund = "kein lesbares JSON"
		} else {
			grund = z.pruefen(etage)
		}
		if grund != "" {
			zeile(map[string]any{"ereignis": "zeichnung", "etage": etage, "fehler": grund})
			satzAntwort(w, http.StatusBadRequest, "Die Zeichnung wurde nicht gespeichert: "+grund+".")
			return
		}
		// kept as sent: its hash is the page's of exactly this list
		err = os.MkdirAll(filepath.Dir(b.zeichnungPfad(etage)), 0o755)
		if err == nil {
			err = ablage.Ersetzen(b.zeichnungPfad(etage), bytes.TrimSpace(roh))
		}
		if err != nil {
			log.Printf("rundgang: zeichnung %s: %v", etage, err)
			satzAntwort(w, http.StatusInternalServerError, "Die Zeichnung ließ sich gerade nicht speichern.")
			return
		}
		zeile(map[string]any{"ereignis": "zeichnung", "etage": etage, "hash": z.Hash, "raeume": len(z.Raeume), "waende": len(z.Waende),
			"moebel": len(z.Moebel), "geraete": len(z.Geraete)})
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"etage": etage, "hash": z.Hash})
	}
}

// zeichnungLesen: the kept list of a floor, nil when none is kept (or it does not read)
func (b *bilder) zeichnungLesen(etage string) (json.RawMessage, *zeichnung) {
	if b == nil || b.dir == "" || !nameRE.MatchString(etage) {
		return nil, nil
	}
	raw, err := os.ReadFile(b.zeichnungPfad(etage))
	var z zeichnung
	if err == nil {
		err = json.Unmarshal(raw, &z)
	}
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("rundgang: zeichnung %s: %v", etage, err)
		}
		return nil, nil
	}
	return raw, &z
}

// zeichnungsHashes: each kept list's hash by its floor (for an admin's page: which floors to send again)
func (b *bilder) zeichnungsHashes() map[string]string {
	out := map[string]string{}
	if b == nil || b.dir == "" {
		return out
	}
	es, _ := os.ReadDir(b.pfad("zeichnungen"))
	for _, e := range es {
		if etage, ok := strings.CutSuffix(e.Name(), ".json"); ok {
			if _, z := b.zeichnungLesen(etage); z != nil {
				out[etage] = z.Hash
			}
		}
	}
	return out
}
