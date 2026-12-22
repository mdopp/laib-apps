// rundgang: walk through the house in first person, in the browser (laib-apps#37).
// One page (three.js, embedded: nothing is loaded from elsewhere) and the house's
// plan as GET haus.json, read from one file (RUNDGANG_HAUS). The source becomes
// Homes' Hauskarte later: that is one change, in hausLesen. What is in it comes from Homes (homes.go).
//
// Everything but /healthz answers only with the proxy secret, which Caddy adds
// after Authelia's check (ADR 0012 §3): the plan of the house is the family's.
//
// On a path of the box's sites host (apps.<domain>/rundgang/, laib#1330) Caddy
// strips the path before the request arrives; the page asks for its files with
// relative links, so it never leaves the app's path.
package main

import (
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/erkennen"
	"github.com/mdopp/laib-apps/apps/rundgang/ki"
)

const proxyHeader = "X-Rundgang-Proxy" // the header laib renders for the route's proxySecret

//go:embed web/index.html web/rundgang.js web/dinge.js web/karte.js web/blatt.js web/formen.js web/export.js web/treppen.js web/dach.js web/plan.js web/geraete.js web/raeume.js web/ebenen.js web/zeichnung.js web/three.min.js web/gestaltung.css
var web embed.FS

// errKeinHaus: the plan is not there yet (the page says so in German)
var errKeinHaus = errors.New("kein Haus hinterlegt")

// hausLesen is the house's plan, as JSON with its floors ("geschosse"). Today
// one file; later Homes' Hauskarte, service to service.
// bilderOrdner is where the house's pictures and the rooms' words are kept: RUNDGANG_BILDER, else beside the plan
func bilderOrdner(pfad string) string {
	if d := os.Getenv("RUNDGANG_BILDER"); d != "" {
		return d
	}
	return filepath.Dir(pfad)
}

func hausLesen(pfad string) ([]byte, error) {
	b, err := os.ReadFile(pfad)
	if errors.Is(err, os.ErrNotExist) || pfad == "" {
		return nil, errKeinHaus
	}
	if err != nil {
		return nil, err
	}
	var plan struct {
		Geschosse []json.RawMessage `json:"geschosse"`
	}
	if err := json.Unmarshal(b, &plan); err != nil || len(plan.Geschosse) == 0 {
		return nil, fmt.Errorf("%s ist kein Hausplan mit Geschossen", pfad)
	}
	return (&bilder{dir: bilderOrdner(pfad)}).raeumeAnwenden(b), nil // an admin's names and areas of its rooms (bilder.go)
}

func handler(secret, hausPfad string, hs homes) http.Handler {
	var eigen *eigene
	if hs.platz != nil {
		eigen = hs.platz.eigen
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})
	nur := func(h http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			got := r.Header.Get(proxyHeader)
			if secret == "" || subtle.ConstantTimeCompare([]byte(got), []byte(secret)) != 1 {
				http.Error(w, "Nur über die Anmeldung der Box.", http.StatusForbidden)
				return
			}
			h(w, r)
		}
	}
	mux.HandleFunc("GET /{$}", nur(func(w http.ResponseWriter, r *http.Request) {
		if _, err := hausLesen(hausPfad); err != nil {
			hinweis(w, err)
			return
		}
		datei(w, "index.html", "text/html; charset=utf-8")
	}))
	mux.HandleFunc("GET /haus.json", nur(func(w http.ResponseWriter, r *http.Request) {
		b, err := hausLesen(hausPfad)
		if err != nil {
			hinweis(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(b)
	}))
	mux.HandleFunc("GET /geraete.json", nur(hs.geraete))
	mux.HandleFunc("POST /schalten", nur(hs.schalten))
	mux.HandleFunc("GET /foto/{raum}/{id}", nur(hs.foto))
	if b := hs.bild; b != nil { // the tabs „Grundriss“ and „Räume“ of „Einrichten“ (bilder.go)
		mux.HandleFunc("GET /grundriss/{datei}", nur(b.grundrissBild))
		mux.HandleFunc("POST /grundriss/{etage}", nur(b.grundrissHochladen))
		mux.HandleFunc("POST /grundriss/{etage}/lage", nur(b.grundrissLegen))
		mux.HandleFunc("DELETE /grundriss/{etage}", nur(b.grundrissLoeschen))
		mux.HandleFunc("POST /foto/{raum}", nur(b.fotoHochladen))
		mux.HandleFunc("DELETE /foto/{raum}/{id}", nur(b.fotoLoeschen))
		mux.HandleFunc("POST /raum", nur(b.raumSetzen))
		mux.HandleFunc("POST /zeichnung/{etage}", nur(b.zeichnungSetzen(hausPfad))) // a floor's list for Homes (zeichnung.go)
	}
	if hs.platz != nil {
		a := ausrichter{hs}
		mux.HandleFunc("GET /karte/{datei}", nur(hs.platz.karteBild))
		mux.HandleFunc("GET /ausrichten/{etage}", nur(a.vorschlagen))
		mux.HandleFunc("POST /ausrichten/{etage}", nur(a.uebernehmen))
	}
	if ab := hs.platz.kartenAblage(); ab != nil { // „Einrichten › Ebenen“, and Homes' Hauskarte (hausmodell.go)
		mux.HandleFunc("GET /karten", nur(ab.liste))
		mux.HandleFunc("GET /karten/{sauger}/{id}", nur(ab.bildSenden))
		mux.HandleFunc("POST /karten/{sauger}/{id}", nur(ab.etageSetzen))
		mux.HandleFunc("DELETE /karten/{sauger}/{id}", nur(ab.loeschen))
		mux.HandleFunc("GET /intern/hauskarte.json", nurHomes(hs.token, ab.hauskarte))
		mux.HandleFunc("GET /intern/hauskarte/karte/{sauger}/{id}", nurHomes(hs.token, ab.bildSenden))
	}
	if e := hs.erk; e != nil {
		mux.HandleFunc("GET /intern/erkennen", e.intern(e.sicht))
		mux.HandleFunc("POST /intern/erkennen/start", e.intern(e.starten))
		mux.HandleFunc("POST /intern/erkennen/wort", e.intern(e.wort))
		mux.HandleFunc("GET /erkennen", nur(e.vonSeite(e.sicht))) // the same for an admin's tab „Räume“
		mux.HandleFunc("POST /erkennen/start", nur(e.vonSeite(e.starten)))
		mux.HandleFunc("POST /erkennen/wort", nur(e.vonSeite(e.wort)))
	}
	mux.HandleFunc("POST /platz", nur(func(w http.ResponseWriter, r *http.Request) {
		if eigen == nil || eigen.pfad == "" {
			satzAntwort(w, http.StatusServiceUnavailable, "Hier lässt sich nichts verschieben.")
			return
		}
		eigen.platzSetzen(w, r)
	}))
	for name, typ := range map[string]string{"rundgang.js": "text/javascript", "dinge.js": "text/javascript", "karte.js": "text/javascript", "blatt.js": "text/javascript", "formen.js": "text/javascript", "export.js": "text/javascript", "treppen.js": "text/javascript", "dach.js": "text/javascript", "plan.js": "text/javascript", "geraete.js": "text/javascript", "raeume.js": "text/javascript", "ebenen.js": "text/javascript", "zeichnung.js": "text/javascript", "three.min.js": "text/javascript", "gestaltung.css": "text/css"} {
		mux.HandleFunc("GET /"+name, nur(func(w http.ResponseWriter, r *http.Request) { datei(w, name, typ) }))
	}
	return mux
}

func datei(w http.ResponseWriter, name, typ string) {
	b, _ := web.ReadFile("web/" + name) // embedded: present by construction
	w.Header().Set("Content-Type", typ)
	w.Write(b)
}

// hinweis: a plain German page instead of the walk, with the reason
func hinweis(w http.ResponseWriter, err error) {
	titel, satz := "Noch kein Haus hinterlegt", "Sobald der Plan des Hauses auf der Box liegt, kannst du hier durchs Haus gehen."
	code := http.StatusNotFound
	if !errors.Is(err, errKeinHaus) {
		log.Printf("rundgang: %v", err)
		titel, satz, code = "Der Hausplan ist nicht lesbar", "Die Datei mit dem Plan ist da, aber kaputt. Sag es dem, der die Box betreut.", http.StatusInternalServerError
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(code)
	fmt.Fprintf(w, `<!doctype html><html lang=de><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">`+
		`<title>Rundgang</title><link rel=stylesheet href="gestaltung.css"><body style="font-family:var(--font);background:var(--bg);color:var(--ink);padding:var(--space-5)">`+
		`<h1>%s</h1><p>%s</p></body></html>`+"\n", titel, satz)
}

func main() {
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = ":8080"
	}
	pfad := os.Getenv("RUNDGANG_HAUS")
	if _, err := hausLesen(pfad); err != nil {
		log.Printf("rundgang: %s: %v", pfad, err)
	} else {
		log.Printf("rundgang: Hausplan %s gelesen", pfad)
	}
	log.Printf("rundgang listens on %s", addr)
	platzPfad := os.Getenv("RUNDGANG_PLATZ") // an admin's places; beside the plan unless named
	if platzPfad == "" && pfad != "" {
		platzPfad = filepath.Join(filepath.Dir(pfad), "platz.json")
	}
	hs := homes{url: os.Getenv("HOMES_URL"), token: os.Getenv("HOMES_TOKEN"), c: &http.Client{Timeout: 8 * time.Second}}
	ueber := os.Getenv("RUNDGANG_ROBOTERKARTE") // an admin's „Übernehmen“; beside the plan unless named
	if ueber == "" && pfad != "" {
		ueber = filepath.Join(filepath.Dir(pfad), "roboterkarte.json")
	}
	hs.platz = &platzer{haus: pfad, ueber: ueber, eigen: &eigene{pfad: platzPfad}}
	if pfad != "" { // the house's pictures beside the plan, the recognition's results, Robert's maps
		hs.bild = &bilder{dir: bilderOrdner(pfad)}
		hs.erk = &erkennung{p: erkennen.Open(filepath.Dir(pfad), ki.Neu(os.Getenv("MODEL_URL"), os.Getenv("MODEL_LEASE"), os.Getenv("MODEL_KEY"))),
			hs: hs, frisch: 10 * time.Second}
		if hs.erk.p.KI == nil {
			log.Printf("rundgang: no model proxy (MODEL_URL, MODEL_KEY): furniture is not recognised, what is kept is shown")
		}
		ab := &kartenAblage{b: hs.bild, hs: hs, p: hs.platz, haus: hs.erk.hausVonHomes, takt: time.Minute}
		hs.platz.ablage = ab
		go ab.schleife()
	}
	log.Fatal(http.ListenAndServe(addr, handler(os.Getenv("PROXY_SECRET"), pfad, hs)))
}
