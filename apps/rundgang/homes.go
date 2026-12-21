package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
)

// homes is the way to Homes (HOMES_URL, its own port on the box, never through Caddy; HOMES_TOKEN, the
// bearer the box generated for the Rundgang alone): the house's floors, rooms and devices, live, and a tap's
// switch (and, kartenablage.go, what HA says of the robots). The page never reaches Homes: each path is built here, and the
// person a switch is for is the one the box's login named (Remote-User, trusted with the proxy secret).
type homes struct {
	url, token string
	c          *http.Client
	platz      *platzer   // places the furniture on the plan (platz.go); nil: Homes' answer as it came
	erk        *erkennung // the furniture recognition (erkennung.go); nil: Homes' furniture as it came
	bild       *bilder    // the house's plans and photos kept here (bilder.go); nil: none
}

// nichtErreichbar: Homes did not answer, or not as it should; the walk goes on without devices.
const nichtErreichbar = `{"satz":"Geräte gerade nicht erreichbar"}`

var geraetRE, nameRE = regexp.MustCompile(`^[a-z_]+\.[a-z0-9_]+$`), regexp.MustCompile(`^[a-z0-9_-]{1,64}$`)

// holen asks Homes; an error when it did not answer, refused the key or broke
func (h homes) holen(method, pfad string, body []byte) (*http.Response, error) {
	if h.url == "" {
		return nil, errors.New("HOMES_URL unset")
	}
	req, err := http.NewRequest(method, h.url+pfad, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+h.token)
	req.Header.Set("Content-Type", "application/json")
	res, err := h.c.Do(req)
	if err == nil && (res.StatusCode == http.StatusUnauthorized || res.StatusCode >= 500 && res.StatusCode != http.StatusBadGateway) {
		res.Body.Close()
		err = errors.New(res.Status) // Homes refused the key or broke
	}
	return res, err
}

// frage asks Homes and hands its answer on as it came: its status, its JSON or its photo.
func (h homes) frage(w http.ResponseWriter, method, pfad string, body []byte) {
	res, err := h.holen(method, pfad, body)
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		nichtDa(w, method, pfad, err)
		return
	}
	defer res.Body.Close()
	w.Header().Set("Content-Type", res.Header.Get("Content-Type"))
	w.WriteHeader(res.StatusCode)
	io.Copy(w, res.Body)
}

func nichtDa(w http.ResponseWriter, method, pfad string, err error) {
	log.Printf("rundgang: Homes %s %s: %v", method, pfad, err)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusServiceUnavailable)
	io.WriteString(w, nichtErreichbar)
}

// geraete: the devices and the furniture, each thing placed on the plan
func (h homes) geraete(w http.ResponseWriter, r *http.Request) {
	if h.platz == nil && h.erk == nil && h.bild == nil {
		h.frage(w, "GET", "/intern/rundgang.json", nil)
		return
	}
	res, err := h.holen("GET", "/intern/rundgang.json", nil)
	var b []byte
	if err == nil {
		defer res.Body.Close()
		b, err = io.ReadAll(io.LimitReader(res.Body, 8<<20))
	}
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		nichtDa(w, "GET", "/intern/rundgang.json", err)
		return
	}
	if res.StatusCode == http.StatusOK {
		if b = h.erk.einsetzen(b); h.platz != nil {
			extra := map[string]any{"darf_stellen": istAdmin(r)}
			if istAdmin(r) { // which floors' lists the server keeps (zeichnung.go): an admin's page sends the changed ones
				extra["zeichnungen"] = h.bild.zeichnungsHashes()
			}
			b = h.platz.setzen(b, extra)
		}
		b = h.bild.einsetzen(b)
	}
	w.Header().Set("Content-Type", res.Header.Get("Content-Type"))
	w.WriteHeader(res.StatusCode)
	w.Write(b)
}

// schalten: one device, for the person signed in.
func (h homes) schalten(w http.ResponseWriter, r *http.Request) {
	var q struct{ Geraet string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&q) != nil || !geraetRE.MatchString(q.Geraet) {
		http.Error(w, `{"satz":"Das lässt sich im Rundgang nicht schalten."}`, http.StatusBadRequest)
		return
	}
	b, _ := json.Marshal(map[string]string{"geraet": q.Geraet, "person": r.Header.Get("Remote-User")})
	h.frage(w, "POST", "/intern/rundgang/schalten", b)
}

// foto: a room's photo the Rundgang keeps, ?klein=1 its thumbnail
func (h homes) foto(w http.ResponseWriter, r *http.Request) {
	raum, id := r.PathValue("raum"), r.PathValue("id")
	if !nameRE.MatchString(raum) || !nameRE.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	if b, err := h.bild.fotoLesen(raum, id, r.URL.Query().Get("klein") != "", 0); err == nil {
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Cache-Control", "private, max-age=86400")
		w.Write(b)
		return
	}
	http.NotFound(w, r)
}
