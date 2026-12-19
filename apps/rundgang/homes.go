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
// bearer the box generated for the Rundgang alone): the house's devices, live, its furniture and its
// rooms' photos, and a tap's switch. The page never reaches Homes: each path is built here, and the
// person a switch is for is the one the box's login named (Remote-User, trusted with the proxy secret).
type homes struct {
	url, token string
	c          *http.Client
}

// nichtErreichbar: Homes did not answer, or not as it should; the walk goes on without devices.
const nichtErreichbar = `{"satz":"Geräte gerade nicht erreichbar"}`

var geraetRE, nameRE = regexp.MustCompile(`^[a-z_]+\.[a-z0-9_]+$`), regexp.MustCompile(`^[a-z0-9_-]{1,64}$`)

// frage asks Homes and hands its answer on as it came: its status, its JSON or its photo.
func (h homes) frage(w http.ResponseWriter, method, pfad string, body []byte) {
	req, err := http.NewRequest(method, h.url+pfad, bytes.NewReader(body))
	var res *http.Response
	if h.url == "" {
		err = errors.New("HOMES_URL unset")
	} else if err == nil {
		req.Header.Set("Authorization", "Bearer "+h.token)
		req.Header.Set("Content-Type", "application/json")
		res, err = h.c.Do(req)
	}
	if err == nil && (res.StatusCode == http.StatusUnauthorized || res.StatusCode >= 500 && res.StatusCode != http.StatusBadGateway) {
		res.Body.Close()
		err = errors.New(res.Status) // Homes refused the key or broke
	}
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		log.Printf("rundgang: Homes %s %s: %v", method, pfad, err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		io.WriteString(w, nichtErreichbar)
		return
	}
	defer res.Body.Close()
	w.Header().Set("Content-Type", res.Header.Get("Content-Type"))
	w.WriteHeader(res.StatusCode)
	io.Copy(w, res.Body)
}

func (h homes) geraete(w http.ResponseWriter, r *http.Request) {
	h.frage(w, "GET", "/intern/rundgang.json", nil)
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

// foto: a room's photo, ?klein=1 its thumbnail.
func (h homes) foto(w http.ResponseWriter, r *http.Request) {
	raum, id := r.PathValue("raum"), r.PathValue("id")
	if !nameRE.MatchString(raum) || !nameRE.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	h.frage(w, "GET", "/intern/rundgang/foto/"+raum+"/"+id+".jpg"+map[bool]string{true: "?klein=1"}[r.URL.Query().Get("klein") != ""], nil)
}
