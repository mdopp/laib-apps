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
// switch that is a lamp; its own photos' ids and furniture as an older Homes sent them (never read).
const homesHaus = `{"etagen":[{"id":"erdgeschoss","geraete":[{"id":"light.esstisch","name":"Esstisch","art":"licht","raum":"kueche"},` +
	`{"id":"cover.garage","name":"Garage","art":"rollo","raum":"kueche","tor":true},{"id":"switch.stehlampe","name":"Stehlampe Licht","art":"schalter","raum":"kueche"}],` +
	`"raeume":[{"id":"kueche","name":"Küche","fotos":["f1","f2"],"moebel":[{"name":"Alter Tisch","art":"tisch","breite_m":1,"tiefe_m":1,"hoehe_m":0.7}]}]}]}`

// erkHomes is Homes as the recognition asks it: its house, and nothing else (a photo it is asked for: 404)
type erkHomes struct {
	mu      sync.Mutex
	gefragt []string
}

func (f *erkHomes) server(t *testing.T) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.gefragt = append(f.gefragt, r.Method+" "+r.URL.String())
		f.mu.Unlock()
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, homesHaus)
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

// mitErkennung is the Rundgang with its recognition against Homes f and the model proxy p (nil: none); erkannt is
// its erkennen.json to start with ("": none), the kitchen's photos f1 and f2 are its own.
func mitErkennung(t *testing.T, f *erkHomes, p *kifake.Server, erkannt string) (http.Handler, *erkennung) {
	t.Helper()
	s := f.server(t)
	dir := t.TempDir()
	if erkannt != "" {
		os.WriteFile(filepath.Join(dir, "erkennen.json"), []byte(erkannt), 0o644)
	}
	hs := homes{url: s.URL, token: "k", c: s.Client(), bild: &bilder{dir: dir}}
	for _, id := range []string{"f1", "f2"} {
		if _, err := hs.bild.fotoNeu("kueche", id, einBild(t, 2000, 1500, false)); err != nil {
			t.Fatal(err)
		}
	}
	var c *ki.Client
	if p != nil {
		c = &ki.Client{URL: p.Base(), Key: "model-key"}
	}
	hs.erk = &erkennung{p: erkennen.Open(dir, c), hs: hs, frisch: time.Minute}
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

// Ablauf A-48: Homes starts a room's recognition in the Rundgang: the room's photos the Rundgang keeps, at 1024
// pixels (Homes is never asked for one; an id the room does not have is said), Inkling and Qwen look at them (the lease as „rundgang“), and Homes reads the step while it
// runs, then per room each model's line, the one list (sure and vermutet) and the pendant linked to its lamp.
// Only Homes asks there: not through the box's login, not without the key.
func TestErkennenFuerHomes(t *testing.T) {
	p := kifake.New("qwen3.6-35b-a3b")
	t.Cleanup(p.Close)
	p.Modelle = kifake.KatalogMit("inkling-2-mini", "Inkling 2 Mini")
	p.Lease, p.Leihen = kifake.Lease{State: "none", Alias: "qwen3.6-35b-a3b"}, true
	p.ProModell = map[string]kifake.Antwort{"inkling-2-mini": {Hang: 300 * time.Millisecond, Content: `{"dinge":[{"name":"Esstisch","groesse":"1,8×0,9×0,75"},{"name":"Hängeleuchte über dem Esstisch"},{"name":"Stuhl"}]}`},
		"qwen3.6-35b-a3b": {Content: `{"dinge":[{"name":"Esstisch"},{"name":"Pendelleuchte"},{"name":"Garagentor"}]}`}}
	f := &erkHomes{}
	h, e := mitErkennung(t, f, p, "")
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
	if code, body := post(t, h, "/intern/erkennen/start", `{"raum":"kueche","fotos":["f1","weg"]}`, vonHomes); code != 404 || !strings.Contains(body, "Diese Fotos hat der Raum nicht mehr") {
		t.Errorf("a photo the room does not have: %d %s", code, body)
	}
	if code, body := post(t, h, "/intern/erkennen/start", `{"raum":"kueche","fotos":["f1","f2"]}`, vonHomes); code != 202 {
		t.Fatalf("start: %d %s", code, body)
	}
	if fotos := f.asked("GET /intern/rundgang/foto/"); len(fotos) != 0 {
		t.Errorf("Homes asked for photos: %v", fotos)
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
	h, _ := mitErkennung(t, &erkHomes{}, nil, `{"kueche":[{"Modell":"inkling-2-mini","Name":"Inkling 2 Mini","Dinge":[{"name":"Schreibtisch"},{"name":"Fernseher"}]}]}`)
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

// Ablauf A-48: the walk's furniture and the device each thing is are the Rundgang's (its erkennen.json), never what
// Homes still sends in a room's `moebel`; Homes is asked for nothing but its house.
func TestMoebelVomRundgang(t *testing.T) {
	f := &erkHomes{}
	h, _ := mitErkennung(t, f, nil, `{"kueche":[{"Modell":"inkling-2-mini","Name":"Inkling 2 Mini","Dinge":[{"name":"Esstisch","groesse":"1,8×0,9×0,75"},{"name":"Hängeleuchte über dem Esstisch"}]},`+
		`{"Modell":"hand","Dinge":[{"name":"Hängeleuchte über dem Esstisch","urteil":"ja"}]}]}`)
	code, body, _ := get(t, h, "/geraete.json", viaCaddy)
	var a struct {
		Etagen []struct {
			Geraete []map[string]any
			Raeume  []homesRaum
		}
	}
	if code != 200 || json.Unmarshal([]byte(body), &a) != nil || strings.Contains(body, "Alter Tisch") {
		t.Fatalf("geraete.json: %d %s", code, body)
	}
	ms := a.Etagen[0].Raeume[0].Moebel
	if len(ms) != 2 || ms[0].Name != "Esstisch" || ms[0].Breite != 1.8 || !ms[0].Vermutet || ms[1].Name != "Hängeleuchte über dem Esstisch" || ms[1].Vermutet || ms[1].Geraet != "light.esstisch" {
		t.Errorf("the Rundgang's furniture: %+v", ms)
	}
	if a.Etagen[0].Geraete[0]["moebel"] != "Hängeleuchte über dem Esstisch" {
		t.Errorf("the lamp is the pendant: %v", a.Etagen[0].Geraete[0])
	}
	if n := len(f.gefragt); n != 1 || f.gefragt[0] != "GET /intern/rundgang.json" {
		t.Errorf("Homes asked: %v", f.gefragt)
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
	f := &erkHomes{}
	_, e := mitErkennung(t, f, p, "")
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
