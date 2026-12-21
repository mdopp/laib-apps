package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/erkennen"
	"github.com/mdopp/laib-apps/apps/rundgang/ki"
	"github.com/mdopp/laib-apps/apps/rundgang/ki/kifake"
)

// homesHaus is Homes' /intern/rundgang.json for the recognition: a kitchen with a pendant, a garage door and a
// switch that is a lamp; its furniture as an older Homes still sends it.
const homesHaus = `{"etagen":[{"id":"erdgeschoss","geraete":[{"id":"light.esstisch","name":"Esstisch","art":"licht","raum":"kueche"},` +
	`{"id":"cover.garage","name":"Garage","art":"rollo","raum":"kueche","tor":true},{"id":"switch.stehlampe","name":"Stehlampe Licht","art":"schalter","raum":"kueche"}],` +
	`"raeume":[{"id":"kueche","name":"Küche","fotos":["f1","f2"],"moebel":[{"name":"Alter Tisch","art":"tisch","breite_m":1,"tiefe_m":1,"hoehe_m":0.7}]}]}]}`

// erkHomes is Homes as the recognition asks it; alt is what its one-time door answers (a status, then its body).
type erkHomes struct {
	mu      sync.Mutex
	gefragt []string
	alt     int
	altBody string
}

func (f *erkHomes) server(t *testing.T) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.gefragt = append(f.gefragt, r.Method+" "+r.URL.String())
		alt, altBody := f.alt, f.altBody
		if r.Method == http.MethodDelete && r.URL.Path == altPfad {
			f.alt, f.altBody = http.StatusGone, ""
		}
		f.mu.Unlock()
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, homesHaus)
		case strings.HasPrefix(r.URL.Path, "/intern/rundgang/foto/kueche/"):
			io.WriteString(w, "\xff\xd8"+r.URL.Path)
		case r.URL.Path == altPfad && r.Method == http.MethodGet:
			w.WriteHeader(alt)
			io.WriteString(w, altBody)
		case r.URL.Path == altPfad:
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

func (f *erkHomes) asked(prefix string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, g := range f.gefragt {
		if strings.HasPrefix(g, prefix) {
			out = append(out, g)
		}
	}
	return out
}

// mitErkennung is the Rundgang with its recognition against Homes f and the model proxy p (nil: none).
func mitErkennung(t *testing.T, f *erkHomes, p *kifake.Server) (http.Handler, *erkennung) {
	t.Helper()
	s := f.server(t)
	hs := homes{url: s.URL, token: "k", c: s.Client()}
	var c *ki.Client
	if p != nil {
		c = &ki.Client{URL: p.Base(), Key: "model-key"}
	}
	hs.erk = &erkennung{p: erkennen.Open(t.TempDir(), c), hs: hs, takt: time.Hour, frisch: time.Minute}
	hs.erk.p.Laden, hs.erk.p.Zeit, hs.erk.p.Takt, hs.erk.p.Ruhe = 2*time.Second, 2*time.Second, 10*time.Millisecond, 50*time.Millisecond
	return handler(geheim, "", hs), hs.erk
}

var vonHomes = map[string]string{"Authorization": "Bearer k"}

func sichtLesen(t *testing.T, h http.Handler) map[string]any {
	t.Helper()
	code, body, _ := get(t, h, "/intern/erkennen", vonHomes)
	var s map[string]any
	if code != 200 || json.Unmarshal([]byte(body), &s) != nil {
		t.Fatalf("sicht: %d %s", code, body)
	}
	return s
}

// Ablauf A-48: Homes starts a room's recognition in the Rundgang: the photos come from Homes at 1024 pixels with
// the Rundgang's key, Inkling and Qwen look at them (the lease as „rundgang“), and Homes reads the step while it
// runs, then per room each model's line, the one list (sure and vermutet) and the pendant linked to its lamp.
// Only Homes asks there: not through the box's login, not without the key.
func TestErkennenFuerHomes(t *testing.T) {
	p := kifake.New("qwen3.6-35b-a3b")
	t.Cleanup(p.Close)
	p.Modelle = kifake.KatalogMit("inkling-2-mini", "Inkling 2 Mini")
	p.Lease, p.Leihen = kifake.Lease{State: "none", Alias: "qwen3.6-35b-a3b"}, true
	p.ProModell = map[string]kifake.Antwort{"inkling-2-mini": {Hang: 300 * time.Millisecond, Content: `{"dinge":[{"name":"Esstisch","groesse":"1,8×0,9×0,75"},{"name":"Hängeleuchte über dem Esstisch"},{"name":"Stuhl"}]}`},
		"qwen3.6-35b-a3b": {Content: `{"dinge":[{"name":"Esstisch"},{"name":"Pendelleuchte"},{"name":"Garagentor"}]}`}}
	f := &erkHomes{alt: http.StatusGone}
	h, e := mitErkennung(t, f, p)
	for name, hdr := range map[string]map[string]string{"through the login": {"Authorization": "Bearer k", proxyHeader: geheim}, "no key": {}, "wrong key": {"Authorization": "Bearer x"}} {
		if code, _, _ := get(t, h, "/intern/erkennen", hdr); code != 403 && code != 401 {
			t.Errorf("%s: %d", name, code)
		}
	}
	for _, b := range []string{`kaputt`, `{"raum":"../x","fotos":["f1"]}`, `{"raum":"kueche","fotos":[]}`, `{"raum":"kueche","fotos":["1","2","3","4","5","6","7"]}`} {
		if code, _ := post(t, h, "/intern/erkennen/start", b, vonHomes); code != 400 {
			t.Errorf("%s: %d", b, code)
		}
	}
	if code, body := post(t, h, "/intern/erkennen/start", `{"raum":"kueche","fotos":["f1","f2"]}`, vonHomes); code != 202 {
		t.Fatalf("start: %d %s", code, body)
	}
	if fotos := f.asked("GET /intern/rundgang/foto/"); len(fotos) != 2 || fotos[0] != "GET /intern/rundgang/foto/kueche/f1.jpg?px=1024" {
		t.Errorf("photos asked: %v", fotos)
	}
	s := sichtLesen(t, h)
	if st, _ := s["stand"].(map[string]any); st["raum"] != "kueche" || st["n"] != 2.0 || st["fotos"] != 2.0 {
		t.Errorf("the step while it runs: %v", s["stand"])
	}
	if code, _ := post(t, h, "/intern/erkennen/start", `{"raum":"kueche","fotos":["f1"]}`, vonHomes); code != 409 {
		t.Errorf("a second start: %d", code)
	}
	for bis := time.Now().Add(10 * time.Second); e.p.Jetzt().Laeuft; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(bis) {
			t.Fatal("the run never ended")
		}
	}
	s = sichtLesen(t, h)
	b := raumLesen(t, h, "kueche")
	for _, want := range []string{`"modell":"inkling-2-mini","name":"Inkling 2 Mini"`, `{"name":"Esstisch","groesse":"1,8×0,9×0,75","von":["Inkling 2 Mini","Qwen 3.6"],"sicher":true}`,
		`{"name":"Stuhl","von":["Inkling 2 Mini"],"sicher":false}`, `"ding":"Hängeleuchte über dem Esstisch","art":"licht","artikel":"die","geraet":"light.esstisch","geraet_name":"Esstisch"`} {
		if !strings.Contains(string(b), want) {
			t.Errorf("room sheet lacks %s: %s", want, b)
		}
	}
	if s["stand"] != nil || s["zeit_min"] != 1.0 || s["kann"] != true {
		t.Errorf("done: %v", s)
	}
	if got := leasesVon(p); len(got) != 2 || got[0] != "POST inkling-2-mini rundgang" {
		t.Errorf("lease: %v", got)
	}
}

// raumLesen is one room of the sheet as the Rundgang wrote it.
func raumLesen(t *testing.T, h http.Handler, raum string) []byte {
	t.Helper()
	_, body, _ := get(t, h, "/intern/erkennen", vonHomes)
	var s struct{ Raeume map[string]json.RawMessage }
	json.Unmarshal([]byte(body), &s)
	return s.Raeume[raum]
}

func leasesVon(f *kifake.Server) []string {
	var out []string
	for _, r := range f.Seen() {
		if r.Path == "/api/model-lease" && r.Method != http.MethodGet {
			var b struct{ Model, Holder string }
			_ = json.Unmarshal(r.Body, &b)
			out = append(out, r.Method+" "+b.Model+" "+b.Holder)
		}
	}
	return out
}

// Ablauf A-49: the owner's word from Homes' room sheet: „stimmt“, a thing added, a new name, a device, „Ausblenden“;
// an old page's thing is 404, a name that is none 400; without a model proxy nothing starts, the lists still read.
func TestWortVonHomes(t *testing.T) {
	f := &erkHomes{alt: http.StatusOK, altBody: `{"kueche":[{"Modell":"inkling-2-mini","Name":"Inkling 2 Mini","Dinge":[{"name":"Schreibtisch"},{"name":"Fernseher"}]}]}`}
	h, _ := mitErkennung(t, f, nil)
	for _, w := range []struct {
		body string
		code int
	}{{`{"raum":"kueche","name":"Schreibtisch","tun":"umbenennen","neu":"Esstisch"}`, 200}, {`{"raum":"kueche","name":"Esstisch","tun":"urteil","urteil":"ja"}`, 200},
		{`{"raum":"kueche","name":"Kühlschrank","tun":"dazu"}`, 200}, {`{"raum":"kueche","name":"Fernseher","tun":"ausblenden"}`, 200},
		{`{"raum":"kueche","name":"Fernseher","tun":"verbinden","geraet":"keine"}`, 200}, {`{"raum":"kueche","name":"Fernseher","tun":"verbinden","geraet":"x; rm"}`, 404},
		{`{"raum":"flur","name":"Lampe","tun":"urteil","urteil":"ja"}`, 404}, {`{"raum":"kueche","name":"Esstisch","tun":"umbenennen","neu":"a\nb"}`, 400},
		{`{"raum":"kueche","name":"Esstisch","tun":"weg"}`, 404}} {
		if code, body := post(t, h, "/intern/erkennen/wort", w.body, vonHomes); code != w.code {
			t.Errorf("%s: %d %s", w.body, code, body)
		}
	}
	var raum sichtRaum
	json.Unmarshal(raumLesen(t, h, "kueche"), &raum)
	b, _ := json.Marshal(raum.Dinge)
	if want := `[{"name":"Esstisch","auch":["Schreibtisch"],"von":["Inkling 2 Mini"],"urteil":"ja","sicher":true,"umbenannt":true},{"name":"Fernseher","von":["Inkling 2 Mini"],"sicher":false},{"name":"Kühlschrank","von":[],"ergaenzt":true,"sicher":true}]`; string(b) != want {
		t.Errorf("list:\n%s\nwant\n%s", b, want)
	}
	if v, _ := json.Marshal(raum.Verbindungen); !strings.Contains(string(v), `"ding":"Fernseher","art":"medien","artikel":"der","hand":true,"still":true`) {
		t.Errorf("links: %s", v)
	}
	if code, body := post(t, h, "/intern/erkennen/start", `{"raum":"kueche","fotos":["f1"]}`, vonHomes); code != 503 || !strings.Contains(body, "kein Sprachmodell") {
		t.Errorf("no model: %d %s", code, body)
	}
}

// Ablauf A-50: Homes' old erkennen.json comes over once and Homes deletes its copy; from then on the walk's
// furniture and the device each thing is are the Rundgang's. A Homes from before (404) keeps sending its own, and
// that goes on as it came; a Homes without old results (410) is asked no more.
func TestUebernahmeVonHomes(t *testing.T) {
	alt := `{"kueche":[{"Modell":"inkling-2-mini","Name":"Inkling 2 Mini","Dinge":[{"name":"Esstisch","groesse":"1,8×0,9×0,75"},{"name":"Hängeleuchte über dem Esstisch"}]},` +
		`{"Modell":"hand","Dinge":[{"name":"Hängeleuchte über dem Esstisch","urteil":"ja"}]}]}`
	f := &erkHomes{alt: http.StatusNotFound}
	s := f.server(t)
	dir := t.TempDir()
	hs := homes{url: s.URL, token: "k", c: s.Client()}
	hs.erk = &erkennung{p: erkennen.Open(dir, nil), hs: hs, takt: time.Hour, frisch: time.Minute}
	h := handler(geheim, "", hs)
	if code, body, _ := get(t, h, "/geraete.json", viaCaddy); code != 200 || !strings.Contains(body, "Alter Tisch") {
		t.Fatalf("an older Homes: its furniture as it came: %d %s", code, body)
	}
	get(t, h, "/geraete.json", viaCaddy)
	if n := len(f.asked("GET " + altPfad)); n != 1 {
		t.Errorf("asked an older Homes %d times within takt", n)
	}
	f.mu.Lock()
	f.alt, f.altBody = http.StatusOK, alt
	f.mu.Unlock()
	if !hs.erk.uebernehmen(true) || len(f.asked("DELETE "+altPfad)) != 1 {
		t.Fatalf("taken over: %v", f.gefragt)
	}
	if _, err := os.Stat(filepath.Join(dir, "erkennen.json")); err != nil {
		t.Fatal(err)
	}
	code, body, _ := get(t, h, "/geraete.json", viaCaddy)
	var a struct {
		Etagen []struct {
			Geraete []map[string]any
			Raeume  []homesRaum
		}
	}
	if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
		t.Fatalf("geraete.json: %d %s", code, body)
	}
	ms := a.Etagen[0].Raeume[0].Moebel
	if len(ms) != 2 || ms[0].Name != "Esstisch" || ms[0].Breite != 1.8 || !ms[0].Vermutet || ms[1].Name != "Hängeleuchte über dem Esstisch" || ms[1].Vermutet || ms[1].Geraet != "light.esstisch" {
		t.Errorf("the Rundgang's furniture: %+v", ms)
	}
	if a.Etagen[0].Geraete[0]["moebel"] != "Hängeleuchte über dem Esstisch" {
		t.Errorf("the lamp is the pendant: %v", a.Etagen[0].Geraete[0])
	}
	hs.erk.alt = false // a restart: Homes has none any more
	if !hs.erk.uebernehmen(true) || len(f.asked("DELETE "+altPfad)) != 1 {
		t.Errorf("410: done without taking again: %v", f.gefragt)
	}
}

// Ablauf A-70: in „Einrichten › Räume“ an admin starts „Möbel erkennen“ himself, on the photos the Rundgang keeps
// (made 1024 pixels here, Homes not asked for them), reads the step and the list and gives his word; the family
// may not
func TestErkennenAufDerSeite(t *testing.T) {
	p := kifake.New("qwen3.6-35b-a3b")
	t.Cleanup(p.Close)
	p.Modelle = kifake.KatalogMit("inkling-2-mini", "Inkling 2 Mini")
	p.Lease, p.Leihen = kifake.Lease{State: "none", Alias: "qwen3.6-35b-a3b"}, true
	p.ProModell = map[string]kifake.Antwort{"inkling-2-mini": {Content: `{"dinge":[{"name":"Esstisch"}]}`}, "qwen3.6-35b-a3b": {Content: `{"dinge":[{"name":"Esstisch"}]}`}}
	f := &erkHomes{alt: http.StatusGone}
	_, e := mitErkennung(t, f, p)
	e.hs.bild = &bilder{dir: t.TempDir()}
	id, err := e.hs.bild.fotoNeu("kueche", "", einBild(t, 2000, 1500, false))
	if err != nil {
		t.Fatal(err)
	}
	hs := e.hs
	hs.erk = e
	h := handler(geheim, "", hs)
	if code, _ := post(t, h, "/erkennen/start", `{"raum":"kueche","fotos":["`+id+`"]}`, viaCaddy); code != 403 {
		t.Errorf("family: %d", code)
	}
	if code, _, _ := get(t, h, "/erkennen", viaCaddy); code != 403 {
		t.Errorf("family reads: %d", code)
	}
	if code, body := post(t, h, "/erkennen/start", `{"raum":"kueche","fotos":["`+id+`"]}`, alsAdmin); code != 202 {
		t.Fatalf("start: %d %s", code, body)
	}
	if fotos := f.asked("GET /intern/rundgang/foto/"); len(fotos) != 0 {
		t.Errorf("Homes asked for a photo kept here: %v", fotos)
	}
	for bis := time.Now().Add(10 * time.Second); e.p.Jetzt().Laeuft; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(bis) {
			t.Fatal("the run never ended")
		}
	}
	code, body, _ := get(t, h, "/erkennen", alsAdmin)
	if code != 200 || !strings.Contains(body, `"Esstisch"`) {
		t.Fatalf("the list: %d %s", code, body)
	}
	if code, body := post(t, h, "/erkennen/wort", `{"raum":"kueche","name":"Esstisch","tun":"urteil","urteil":"ja"}`, alsAdmin); code != 200 {
		t.Errorf("his word: %d %s", code, body)
	}
}
