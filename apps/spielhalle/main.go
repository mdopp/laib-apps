// spielhalle: every game a model wrote in the Werkstatt's model test, for the
// family to play (owner 2026-12-10: „Jedes Spiel soll seine Variante als App
// veröffentlichen.“). The Werkstatt sends each game once it is scored (POST
// /api/spiel with its key, to this app's own port); the family opens the
// gallery under apps.<domain>/spielhalle/ and plays one. A voxel world's
// agents ask the box's smallest model through POST spiel/<id>/agent
// (agent.go).
//
// The pages answer only with the proxy secret, which Caddy adds after
// Authelia's check (ADR 0012 §3): the port published beyond loopback for the
// Werkstatt shows nothing without the login. Remote-User counts the same way.
//
// On a path of the box's sites host (apps.<domain>/spielhalle/, laib#1330)
// Caddy strips the path before the request arrives, and BASE_PATH says
// what it was: every link the app writes starts with it (link).
package main

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

const proxyHeader = "X-Spielhalle-Proxy" // the header laib renders for the route's proxySecret

// link is a path of the app as the browser must ask for it: below
// BASE_PATH (/spielhalle on the sites host, "" on a name of its own).
func link(base, p string) string {
	return strings.TrimSuffix(base, "/") + "/" + strings.TrimPrefix(p, "/")
}

type app struct {
	secret, key, base string
	store             *store
	agent             *agent
}

func handler(a *app) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})
	mux.HandleFunc("POST /api/spiel", a.empfangen)
	mux.HandleFunc("GET /{$}", a.nurAngemeldet(a.galerie))
	mux.HandleFunc("GET /gestaltung.css", a.nurAngemeldet(stil))
	mux.HandleFunc("GET /spiel/{id}/{$}", a.nurAngemeldet(a.spieler))
	mux.HandleFunc("GET /spiel/{id}/spiel.html", a.nurAngemeldet(a.spielSeite))
	mux.HandleFunc("POST /spiel/{id}/agent", a.nurAngemeldet(a.zug))
	return mux
}

// nurAngemeldet: a page only through Caddy after the login (the proxy secret)
func (a *app) nurAngemeldet(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !viaCaddy(r, a.secret) {
			http.Error(w, "Nur über die Anmeldung der Box.", http.StatusForbidden)
			return
		}
		h(w, r)
	}
}

func viaCaddy(r *http.Request, secret string) bool {
	got := r.Header.Get(proxyHeader)
	return secret != "" && subtle.ConstantTimeCompare([]byte(got), []byte(secret)) == 1
}

// forwardedUser is the logged-in user, or "" when the request did not come
// through Caddy with the secret.
func forwardedUser(r *http.Request, secret string) string {
	if !viaCaddy(r, secret) {
		return ""
	}
	return r.Header.Get("Remote-User")
}

// empfangen takes one game from the Werkstatt: its key, then the game (spielhalle.py in laib's model test)
func (a *app) empfangen(w http.ResponseWriter, r *http.Request) {
	got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if a.key == "" || subtle.ConstantTimeCompare([]byte(got), []byte(a.key)) != 1 {
		http.Error(w, "Falscher Schlüssel.", http.StatusUnauthorized)
		return
	}
	var s spiel
	body, err := io.ReadAll(io.LimitReader(r.Body, maxHTML+64<<10))
	if err == nil {
		err = json.Unmarshal(body, &s)
	}
	if err == nil {
		err = s.pruefen()
	}
	if err != nil {
		http.Error(w, "Kein Spiel: "+err.Error(), http.StatusBadRequest)
		return
	}
	if err := a.store.speichern(s); err != nil {
		log.Printf("spielhalle: speichern %s: %v", s.ID, err)
		http.Error(w, "Nicht gespeichert.", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func env(k, standard string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return standard
}

func main() {
	addr := env("LISTEN", ":8080")
	st, err := neuerStore(env("DATA_DIR", "/data"))
	if err != nil {
		log.Fatalf("spielhalle: %v", err)
	}
	ag := neuerAgent(env("MODEL_URL", ""), env("MODEL_LEASE", ""), os.Getenv("MODEL_KEY"), env("DATA_DIR", "/data"))
	ag.aufraeumen()
	go func() {
		for range time.Tick(15 * time.Second) {
			ag.pflegen()
		}
	}()
	a := &app{secret: os.Getenv("PROXY_SECRET"), key: os.Getenv("SPIELHALLE_KEY"), base: os.Getenv("BASE_PATH"), store: st, agent: ag}
	log.Printf("spielhalle listens on %s", addr)
	log.Fatal(http.ListenAndServe(addr, handler(a)))
}
