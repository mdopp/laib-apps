package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/erkennen"
)

// erkennung is „Möbel erkennen“ in the Rundgang (Homes ADR 0008 step 3, owner 2026-12-19: „Auslagern“): the
// room's photos, fetched from Homes with the Rundgang's key, to the box's vision models (package erkennen: Inkling
// 2 Mini, then Qwen 3.6, the lease, the retries, the merge), the device links, and the results kept here
// (erkennen.json beside the plan). Homes asks for what its room sheet shows and sends the owner's word, on
// /intern/erkennen with the same key (HOMES_TOKEN: the two share it), never through Caddy. Pulling the photos
// rather than having Homes push them: the Rundgang reads them that way already, Homes' button answers at once
// with a small request, and Homes keeps no address of the Rundgang for the photos.
type erkennung struct {
	p        *erkennen.Probe
	hs       homes
	takt     time.Duration // how often Homes' old erkennen.json is asked for until it came over
	frisch   time.Duration // how old Homes' devices may be for the room sheet
	mu       sync.Mutex
	alt      bool // Homes' erkennen.json came over (or Homes has none): the furniture is the Rundgang's
	versucht time.Time
	haus     []byte
	vom      time.Time
}

// altPfad is Homes' one-time door to its old erkennen.json (GET; DELETE once taken; 410 when it has none).
const altPfad = "/intern/rundgang/erkennen-alt.json"

// uebernehmen asks Homes for its old erkennen.json (jetzt: now, else at most every takt) and takes the rooms the
// Rundgang does not have; Homes deletes its copy once the Rundgang said it has them. An older Homes answers
// 404: asked again later.
func (e *erkennung) uebernehmen(jetzt bool) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.alt || !jetzt && time.Since(e.versucht) < e.takt {
		return e.alt
	}
	e.versucht = time.Now()
	res, err := e.hs.holen("GET", altPfad, nil)
	if err != nil {
		log.Printf("rundgang: erkennen: Homes' old results: %v", err)
		return false
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusGone:
		log.Printf("rundgang: erkennen: Homes keeps no old results; the furniture is the Rundgang's")
		e.alt = true
		return true
	case http.StatusOK:
	default:
		return false // a Homes from before ADR 0008 step 3: its furniture is passed on as it comes
	}
	var alt map[string][]erkennen.Antwort
	if err := json.NewDecoder(io.LimitReader(res.Body, 16<<20)).Decode(&alt); err != nil {
		log.Printf("rundgang: erkennen: Homes' old results do not read: %v", err)
		return false
	}
	n, err := e.p.Uebernehmen(alt)
	if err != nil {
		log.Printf("rundgang: erkennen: Homes' old results not kept: %v", err)
		return false
	}
	log.Printf("rundgang: erkennen: took %d of Homes' %d rooms (the others were here already)", n, len(alt))
	weg, err := e.hs.holen("DELETE", altPfad, nil)
	if err == nil {
		weg.Body.Close()
		log.Printf("rundgang: erkennen: Homes deletes its copy: %s", weg.Status)
	}
	e.alt = true
	return true
}

// schleife asks for Homes' old results at start and then every takt until they came over.
func (e *erkennung) schleife() {
	for !e.uebernehmen(true) {
		time.Sleep(e.takt)
	}
}

// hausVonHomes is Homes' /intern/rundgang.json, at most frisch old (the devices a thing may be).
func (e *erkennung) hausVonHomes() ([]byte, error) {
	e.mu.Lock()
	b, vom := e.haus, e.vom
	e.mu.Unlock()
	if b != nil && time.Since(vom) < e.frisch {
		return b, nil
	}
	res, err := e.hs.holen("GET", "/intern/rundgang.json", nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if b, err = io.ReadAll(io.LimitReader(res.Body, 8<<20)); err == nil && res.StatusCode != http.StatusOK {
		err = errors.New(res.Status)
	}
	if err == nil {
		e.merken(b)
	}
	return b, err
}

func (e *erkennung) merken(b []byte) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.haus, e.vom = b, time.Now()
}

// hausGeraete is what of Homes' answer a thing may be: per room its name and the devices of a kind a recognised
// thing can be (licht: a lamp, a switch whose name says Licht, Lampe or Leuchte; rollo: a blind, never a garage,
// a door or a gate; medien: a player).
func hausGeraete(b []byte) (namen map[string]string, ks map[string][]erkennen.Kandidat) {
	var a struct {
		Etagen []struct {
			Raeume  []struct{ ID, Name string }
			Geraete []struct {
				ID, Name, Art, Raum string
				Tor                 bool
			}
		}
	}
	namen, ks = map[string]string{}, map[string][]erkennen.Kandidat{}
	if json.Unmarshal(b, &a) != nil {
		return namen, ks
	}
	for _, et := range a.Etagen {
		for _, r := range et.Raeume {
			namen[r.ID] = r.Name
		}
		for _, g := range et.Geraete {
			klein := strings.ToLower(g.Name)
			art := map[string]string{"licht": "licht", "rollo": "rollo", "lautsprecher": "medien"}[g.Art]
			switch {
			case g.Art == "schalter" && (strings.Contains(klein, "licht") || strings.Contains(klein, "lampe") || strings.Contains(klein, "leuchte")):
				art = "licht"
			case g.Tor:
				art = ""
			}
			if art != "" {
				ks[g.Raum] = append(ks[g.Raum], erkennen.Kandidat{ID: g.ID, Name: g.Name, Art: art})
			}
		}
	}
	return namen, ks
}

// einsetzen puts the Rundgang's own furniture into Homes' answer, once Homes' old results came over: per room
// its things (erkennen.MoebelVon), each with the device it is, and on each such device the thing's name. Before,
// Homes' answer goes on as it came.
func (e *erkennung) einsetzen(b []byte) []byte {
	if e == nil || !e.uebernehmen(false) {
		return b
	}
	all, err := e.p.Alle()
	var a map[string]any
	if err != nil || json.Unmarshal(b, &a) != nil {
		log.Printf("rundgang: erkennen: the furniture not put in: %v", err)
		return b
	}
	e.merken(b)
	namen, ks := hausGeraete(b)
	etagen, _ := a["etagen"].([]any)
	for _, x := range etagen {
		et, _ := x.(map[string]any)
		ist := map[string]string{}
		rs, _ := et["raeume"].([]any)
		for _, y := range rs {
			r, _ := y.(map[string]any)
			id, _ := r["id"].(string)
			r["moebel"] = moebelVon(all[id], ks[id], namen[id], ist)
		}
		gs, _ := et["geraete"].([]any)
		for _, y := range gs {
			g, _ := y.(map[string]any)
			id, _ := g["id"].(string)
			if ist[id] != "" {
				g["moebel"] = ist[id]
			}
		}
	}
	if out, err := json.Marshal(a); err == nil {
		return out
	}
	return b
}

// moebelVon is a room's things for the Rundgang, each linked one with its device (ist: the device and the thing it is).
func moebelVon(as []erkennen.Antwort, ks []erkennen.Kandidat, name string, ist map[string]string) []moebel {
	out := []moebel{}
	ms := erkennen.MoebelVon(as)
	vs := erkennen.Verbinden(erkennen.Liste(as), ks, name)
	for _, m := range ms {
		d := moebel{Name: m.Name, Art: m.Art, Breite: m.Breite, Tiefe: m.Tiefe, Hoehe: m.Hoehe, Vermutet: m.Vermutet, Wo: m.Wo}
		for _, v := range vs {
			if v.Geraet != "" && v.Ding == m.Name {
				d.Geraet, ist[v.Geraet] = v.Geraet, m.Name
			}
		}
		out = append(out, d)
	}
	return out
}

// intern lets only Homes in: its key, and never through Caddy (which adds the proxy header to every request).
func (e *erkennung) intern(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		switch {
		case r.Header.Get(proxyHeader) != "" || r.Header.Get("X-Forwarded-For") != "":
			satzAntwort(w, http.StatusForbidden, "Nur von der Box, nicht über die Anmeldung.")
		case e.hs.token == "" || subtle.ConstantTimeCompare([]byte(tok), []byte(e.hs.token)) != 1:
			satzAntwort(w, http.StatusUnauthorized, "Nur Homes fragt hier, mit seinem Schlüssel.")
		default:
			e.uebernehmen(true) // Homes asks: the old results first
			h(w, r)
		}
	}
}

// vonSeite lets an admin of the page in (the tab „Räume“ of „Einrichten“): the same answers as Homes gets
func (e *erkennung) vonSeite(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !nurAdmin(w, r, "Möbel erkennen dürfen nur Admins.") {
			return
		}
		e.uebernehmen(false)
		h(w, r)
	}
}

type sichtModell struct {
	Modell     string  `json:"modell"`
	Name       string  `json:"name"`
	Sekunden   float64 `json:"sekunden"`
	HoeheM     float64 `json:"hoehe_m,omitempty"`
	Sicherheit string  `json:"sicherheit,omitempty"`
	Fehler     string  `json:"fehler,omitempty"` // fehlt, besetzt, zeit, kaputt
	Wer        string  `json:"wer,omitempty"`
	Grund      string  `json:"grund,omitempty"` // liste, schleife, abgeschnitten, fehler, laden
	Roh        string  `json:"roh,omitempty"`
	Dinge      int     `json:"dinge"`
	Tuer       bool    `json:"tuer,omitempty"`
	Fenster    bool    `json:"fenster,omitempty"`
	Treppe     bool    `json:"treppe,omitempty"`
}

type sichtDing struct {
	Name     string   `json:"name"`
	Auch     []string `json:"auch,omitempty"`
	Groesse  string   `json:"groesse,omitempty"`
	Wo       string   `json:"wo,omitempty"`
	Von      []string `json:"von"`
	Urteil   string   `json:"urteil,omitempty"`
	Ergaenzt bool     `json:"ergaenzt,omitempty"`
	Sicher   bool     `json:"sicher"`
	Neu      bool     `json:"umbenannt,omitempty"`
}

type sichtVerbindung struct {
	Ding       string              `json:"ding"`
	Art        string              `json:"art"`
	Artikel    string              `json:"artikel"`
	Mehrzahl   bool                `json:"mehrzahl,omitempty"`
	Geraet     string              `json:"geraet,omitempty"`
	GeraetName string              `json:"geraet_name,omitempty"`
	Hand       bool                `json:"hand,omitempty"`
	Frage      bool                `json:"frage,omitempty"`
	Still      bool                `json:"still,omitempty"`
	Nicht      bool                `json:"nicht,omitempty"` // not switchable: no device is it, none left to ask about
	Wahl       []erkennen.Kandidat `json:"wahl"`
	Verloren   string              `json:"verloren,omitempty"`
}

type sichtRaum struct {
	Modelle      []sichtModell     `json:"modelle"`
	Dinge        []sichtDing       `json:"dinge"`
	Verbindungen []sichtVerbindung `json:"verbindungen"`
}

// sicht is GET /intern/erkennen: the run going now (its step), the minutes a model has to answer, and per
// room what each model said, the one list and what of it is which device.
func (e *erkennung) sicht(w http.ResponseWriter, _ *http.Request) {
	all, err := e.p.Alle()
	if err != nil {
		log.Printf("rundgang: erkennen: %v", err)
		satzAntwort(w, http.StatusInternalServerError, "Die Ergebnisse lassen sich gerade nicht lesen.")
		return
	}
	var namen map[string]string
	var ks map[string][]erkennen.Kandidat
	if b, err := e.hausVonHomes(); err != nil {
		log.Printf("rundgang: erkennen: Homes' devices: %v (no device to link)", err)
	} else {
		namen, ks = hausGeraete(b)
	}
	raeume := map[string]sichtRaum{}
	for raum, as := range all {
		raeume[raum] = sichtVon(as, ks[raum], namen[raum])
	}
	s := e.p.Jetzt()
	out := map[string]any{"zeit_min": int(math.Ceil(e.p.Zeit.Minutes())), "raeume": raeume, "kann": e.p.KI != nil}
	if s.Laeuft {
		out["stand"] = map[string]any{"raum": s.Raum, "name": s.Name, "i": s.I, "n": s.N, "fotos": s.Fotos, "laedt": s.Laedt, "nochmal": s.Nochmal, "startet": s.Startet, "ordnet": s.Ordnet}
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(out)
}

// sichtVon is one room as Homes shows it.
func sichtVon(as []erkennen.Antwort, ks []erkennen.Kandidat, name string) sichtRaum {
	r := sichtRaum{Modelle: []sichtModell{}, Dinge: []sichtDing{}, Verbindungen: []sichtVerbindung{}}
	for _, a := range as {
		if a.VomModell() {
			r.Modelle = append(r.Modelle, sichtModell{Modell: a.Modell, Name: a.Name, Sekunden: a.Sekunden, HoeheM: a.HoeheM, Sicherheit: a.Sicherheit, Fehler: a.Fehler,
				Wer: a.Wer, Grund: a.Grund, Roh: a.Roh, Dinge: len(a.Dinge), Tuer: a.Tuer, Fenster: a.Fenster, Treppe: a.Treppe})
		}
	}
	l := erkennen.Liste(as)
	for _, d := range l {
		r.Dinge = append(r.Dinge, sichtDing{Name: d.Name, Auch: d.Auch, Groesse: d.Groesse, Wo: d.Wo, Von: append([]string{}, d.Von...), Urteil: d.Urteil, Ergaenzt: d.Ergaenzt, Sicher: d.Sicher(), Neu: d.Neu != ""})
	}
	geraete := map[string]string{}
	for _, k := range ks {
		geraete[k.ID] = k.Name
	}
	for _, v := range erkennen.Verbinden(l, ks, name) {
		artikel, mehr := erkennen.Artikel(v.Ding)
		r.Verbindungen = append(r.Verbindungen, sichtVerbindung{Ding: v.Ding, Art: v.Art, Artikel: artikel, Mehrzahl: mehr, Geraet: v.Geraet, GeraetName: geraete[v.Geraet],
			Hand: v.Hand, Frage: v.Frage, Still: v.Still, Nicht: v.Nicht(), Wahl: append([]erkennen.Kandidat{}, v.Wahl...), Verloren: v.Verloren})
	}
	return r
}

// starten is POST /intern/erkennen/start {raum, fotos}: the room's photos (at most six, Homes' ids, newest last)
// fetched from Homes at 1024 pixels, then the run in the background; 409 while one runs, 503 without a model.
func (e *erkennung) starten(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Raum  string
		Fotos []string
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&q) != nil || !nameRE.MatchString(q.Raum) || len(q.Fotos) == 0 || len(q.Fotos) > 6 {
		satzAntwort(w, http.StatusBadRequest, "Raum und bis zu sechs Fotos, bitte.")
		return
	}
	if s := e.p.Jetzt(); s.Laeuft {
		satzAntwort(w, http.StatusConflict, "Es läuft schon eine Erkennung.")
		return
	}
	var fotos [][]byte
	for _, id := range q.Fotos {
		b, err := e.foto(q.Raum, id)
		if err != nil {
			log.Printf("rundgang: erkennen room %s photo %s: %v", q.Raum, id, err)
			satzAntwort(w, http.StatusBadGateway, "Die Fotos kamen nicht aus Homes.")
			return
		}
		fotos = append(fotos, b)
	}
	switch err := e.p.Starten(q.Raum, fotos); {
	case errors.Is(err, erkennen.ErrLaeuft):
		satzAntwort(w, http.StatusConflict, "Es läuft schon eine Erkennung.")
	case errors.Is(err, erkennen.ErrKeinModell):
		satzAntwort(w, http.StatusServiceUnavailable, "Auf der Box läuft kein Sprachmodell.")
	default:
		log.Printf("rundgang: erkennen room %s: started with %d photos", q.Raum, len(fotos))
		satzAntwort(w, http.StatusAccepted, "Läuft.")
	}
}

// foto is one room photo at most 1024 pixels: the Rundgang's own, else as Homes serves it.
func (e *erkennung) foto(raum, id string) ([]byte, error) {
	if !nameRE.MatchString(id) {
		return nil, errors.New("kein Foto")
	}
	if b, err := e.hs.bild.fotoLesen(raum, id, false, 1024); err == nil {
		return b, nil
	}
	res, err := e.hs.holen("GET", "/intern/rundgang/foto/"+raum+"/"+id+".jpg?px=1024", nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errors.New(res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, 8<<20))
}

// wort is POST /intern/erkennen/wort {raum, name, tun, urteil, neu, geraet}: the owner's word on a thing —
// tun urteil (ja, nein), dazu (a thing the models missed), umbenennen (neu: his name, "" the models' back),
// verbinden (geraet: an entity id, „keine“, "" matched again), ausblenden (its „nicht schaltbar“ line). 404: the
// room or thing is not there (the page was old).
func (e *erkennung) wort(w http.ResponseWriter, r *http.Request) {
	var q struct{ Raum, Name, Tun, Urteil, Neu, Geraet string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&q) != nil || !nameRE.MatchString(q.Raum) {
		satzAntwort(w, http.StatusBadRequest, "Raum und Ding, bitte.")
		return
	}
	err := os.ErrNotExist
	switch q.Tun {
	case "urteil":
		if q.Urteil != "" {
			err = e.p.Urteilen(q.Raum, q.Name, q.Urteil)
		}
	case "dazu":
		err = e.p.Urteilen(q.Raum, q.Name, "")
	case "umbenennen":
		err = e.p.Umbenennen(q.Raum, q.Name, q.Neu)
	case "verbinden":
		if q.Geraet == "" || q.Geraet == erkennen.Keine || geraetRE.MatchString(q.Geraet) {
			err = e.p.Verbinden(q.Raum, q.Name, q.Geraet, false)
		}
	case "ausblenden":
		err = e.p.Verbinden(q.Raum, q.Name, "", true)
	}
	switch {
	case err == nil:
		satzAntwort(w, http.StatusOK, "Gespeichert.")
	case errors.Is(err, erkennen.ErrName):
		satzAntwort(w, http.StatusBadRequest, "Ein Name aus Buchstaben, eine Zeile, höchstens 80 Zeichen.")
	case errors.Is(err, os.ErrNotExist):
		satzAntwort(w, http.StatusNotFound, "Diesen Raum oder dieses Ding gibt es so nicht mehr.")
	default:
		log.Printf("rundgang: erkennen room %s: %v", q.Raum, err)
		satzAntwort(w, http.StatusInternalServerError, "Nicht gespeichert.")
	}
}
