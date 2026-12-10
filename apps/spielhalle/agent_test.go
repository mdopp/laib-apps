package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeBox is llama's list and chat behind laib-lease, with the lease's GET, POST and DELETE
type fakeBox struct {
	mu       sync.Mutex
	lease    leaseStand
	posts    []string // models a lease was asked for
	deletes  int
	modelle  string // the /models answer
	antwort  string // the chat's content
	langsam  time.Duration
	gefragt  []string // models the chat was asked
	laden    bool     // the next lease POST answers 202
	schluess string
}

func (f *fakeBox) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Method != http.MethodGet && r.Header.Get("Authorization") != "Bearer "+f.schluess {
		w.WriteHeader(401)
		return
	}
	switch {
	case r.URL.Path == "/api/model-lease" && r.Method == http.MethodGet:
		json.NewEncoder(w).Encode(f.lease)
	case r.URL.Path == "/api/model-lease" && r.Method == http.MethodPost:
		var b struct{ Model, Holder string }
		json.NewDecoder(r.Body).Decode(&b)
		if f.lease.Holder != "" && f.lease.Holder != b.Holder {
			w.WriteHeader(409)
			return
		}
		f.posts = append(f.posts, b.Model)
		f.lease = leaseStand{State: "ready", Holder: b.Holder, Alias: b.Model, RenewAfter: 100}
		if f.laden {
			f.laden, f.lease.State = false, "preparing"
			w.WriteHeader(202)
		}
		json.NewEncoder(w).Encode(f.lease)
	case r.URL.Path == "/api/model-lease" && r.Method == http.MethodDelete:
		f.deletes++
		f.lease = leaseStand{State: "none"}
	case r.URL.Path == "/v1/models":
		w.Write([]byte(f.modelle))
	case r.URL.Path == "/v1/chat/completions":
		var b struct{ Model string }
		json.NewDecoder(r.Body).Decode(&b)
		f.gefragt = append(f.gefragt, b.Model)
		if r.Header.Get("X-Laib-Background") != holder {
			w.WriteHeader(400)
			return
		}
		f.mu.Unlock()
		time.Sleep(f.langsam)
		f.mu.Lock()
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": f.antwort}}}})
	default:
		w.WriteHeader(404)
	}
}

// the household model (no window), two in the shared window (the small one listed second, its size known only
// once loaded), one in full
const liste = `{"data": [
 {"id": "haus", "household": true, "window": null, "meta": {"size": 13000000000}},
 {"id": "gemma-12b", "window": {"name": "shared"}},
 {"id": "gemma-e4b", "window": {"name": "shared"}},
 {"id": "qwen-gross", "window": {"name": "full"}, "meta": {"size": 100}}]}`

func neueBox(t *testing.T) (*fakeBox, *agent, *time.Time) {
	t.Helper()
	f := &fakeBox{lease: leaseStand{State: "none"}, modelle: liste, schluess: "mk",
		antwort: `{"zug": "angreifen", "begruendung": "Die Grenze ist schwach."}`}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	a := neuerAgent(srv.URL+"/v1", "", "mk", t.TempDir())
	jetzt := time.Unix(1_800_000_000, 0)
	a.now = func() time.Time { return jetzt }
	return f, a, &jetzt
}

var frage = anfrage{Seite: "Rot", Prompt: "Wachse schnell.", Lage: json.RawMessage(`{"tick": 3}`)}

// Ablauf A-12
func TestTheSmallestModelOfTheSharedWindowAnswersByItsSize(t *testing.T) {
	f, a, jetzt := neueBox(t)
	z, err := a.zug(context.Background(), "anna", frage)
	if err != nil || z.Standard || z.Zug != "angreifen" || z.Modell != "gemma-12b" {
		t.Fatalf("first: the first model of unknown size is measured: %+v %v", z, err)
	}
	// loaded, llama reports its size; the other one still unknown: measured next time
	f.modelle = strings.Replace(liste, `"id": "gemma-12b", "window": {"name": "shared"}`, `"id": "gemma-12b", "window": {"name": "shared"}, "meta": {"size": 7000000000}`, 1)
	a.listeT = time.Time{}
	a.modelle(context.Background())
	*jetzt = jetzt.Add(3 * time.Minute)
	a.pflegen()
	if f.deletes != 1 {
		t.Fatalf("idle: the window goes back (%d)", f.deletes)
	}
	if z, _ := a.zug(context.Background(), "anna", frage); z.Modell != "gemma-e4b" {
		t.Fatalf("second: the unknown one: %+v", z)
	}
	f.modelle = strings.Replace(liste, `"id": "gemma-e4b", "window": {"name": "shared"}`, `"id": "gemma-e4b", "window": {"name": "shared"}, "meta": {"size": 3000000000}`, 1)
	a.listeT = time.Time{}
	a.modelle(context.Background())
	*jetzt = jetzt.Add(3 * time.Minute)
	a.pflegen()
	for i := 0; i < 3; i++ {
		if z, _ := a.zug(context.Background(), "anna", frage); z.Modell != "gemma-e4b" {
			t.Fatalf("then always the smallest: %+v", z)
		}
	}
	for _, m := range append(f.posts, f.gefragt...) {
		if m == "haus" || m == "qwen-gross" {
			t.Fatalf("asked %s: only the shared window's models", m)
		}
	}
	if got := strings.Join(f.posts, ","); got != "gemma-12b,gemma-e4b,gemma-e4b" {
		t.Errorf("leases: %s", got)
	}
	// the sizes are remembered across a restart
	b := neuerAgent(a.modelURL, "", "mk", strings.TrimSuffix(a.groessenDatei, "/groessen.json"))
	if b.groessen["gemma-e4b"] != 3000000000 {
		t.Errorf("sizes after a restart: %v", b.groessen)
	}
}

// Ablauf A-13
func TestNoModelReadyMeansTheDefaultMoveAtOnce(t *testing.T) {
	f, a, jetzt := neueBox(t)
	f.lease = leaseStand{State: "ready", Holder: "modelltest", Alias: "qwen-gross"}
	z, _ := a.zug(context.Background(), "anna", frage)
	if !z.Standard || z.Zug != "halten" || !strings.Contains(z.Begruendung, "belegt (modelltest)") || len(f.posts) != 0 {
		t.Fatalf("GPU held by someone else: %+v posts %v", z, f.posts)
	}
	mensch := jetzt.Add(-2 * time.Minute).Unix()
	f.lease = leaseStand{State: "none", LastHumanAt: &mensch}
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "in Gebrauch") || len(f.posts) != 0 {
		t.Fatalf("a person used the household model: %+v", z)
	}
	f.lease, f.laden = leaseStand{State: "none"}, true
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "lädt") {
		t.Fatalf("loading: %+v", z)
	}
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || len(f.posts) != 1 {
		t.Fatalf("still loading: no second POST (%v) %+v", f.posts, z)
	}
	f.lease.State = "ready"
	if z, _ := a.zug(context.Background(), "anna", frage); z.Standard {
		t.Fatalf("ready: %+v", z)
	}
	f.antwort = `Ich würde angreifen.`
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "Vertrag") {
		t.Fatalf("an answer out of the contract: %+v", z)
	}
	f.antwort, f.langsam, a.modellZeit = `{"zug": "wachsen", "begruendung": "x"}`, 300*time.Millisecond, 50*time.Millisecond
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "zu langsam") {
		t.Fatalf("slow: %+v", z)
	}
	if _, err := a.zug(context.Background(), "anna", anfrage{Seite: "Rot", Prompt: strings.Repeat("x", 301), Lage: json.RawMessage(`{}`)}); err == nil {
		t.Error("a prompt over 300 characters is out of the contract")
	}
	if _, err := a.zug(context.Background(), "anna", anfrage{Seite: "Rot", Prompt: "x"}); err == nil {
		t.Error("no lage is out of the contract")
	}
}

// Ablauf A-14
func TestTheWindowGoesBackAndTheCallsAreLimited(t *testing.T) {
	f, a, jetzt := neueBox(t)
	for i := 0; i < jeZuschauer; i++ {
		if z, _ := a.zug(context.Background(), "anna", frage); z.Standard {
			t.Fatalf("call %d: %+v", i, z)
		}
	}
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "zu viele") {
		t.Fatalf("over a viewer's limit: %+v", z)
	}
	for i := 0; i < insgesamt-jeZuschauer; i++ {
		a.zug(context.Background(), "gast-"+string(rune('a'+i%26))+string(rune('a'+i/26)), frage)
	}
	if z, _ := a.zug(context.Background(), "ben", frage); !z.Standard {
		t.Fatalf("over the limit of all: %+v", z)
	}
	*jetzt = jetzt.Add(61 * time.Second)
	if z, _ := a.zug(context.Background(), "anna", frage); z.Standard {
		t.Fatalf("a minute later: %+v", z)
	}
	// ten minutes at a stretch: given back, then five minutes for the household model
	for i := 0; i < 10; i++ {
		*jetzt = jetzt.Add(time.Minute)
		a.zug(context.Background(), "anna", frage)
		a.pflegen()
	}
	if f.deletes != 1 {
		t.Fatalf("given back after ten minutes: %d", f.deletes)
	}
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "Vorrang") {
		t.Fatalf("the pause: %+v", z)
	}
	*jetzt = jetzt.Add(pause)
	if z, _ := a.zug(context.Background(), "anna", frage); z.Standard {
		t.Fatalf("after the pause: %+v", z)
	}
	// our own window left over at a start is given back
	b := neuerAgent(a.modelURL, "", "mk", t.TempDir())
	b.aufraeumen()
	if f.deletes != 2 {
		t.Fatalf("left over at start: %d", f.deletes)
	}
}

func TestTheAgentRouteAnswersJSONAlways(t *testing.T) {
	_, ag, _ := neueBox(t)
	a := neueApp(t, "")
	a.agent = ag
	h := handler(a)
	senden(t, h, spielJSON("l/spiele-voxel-1", "voxel", 1, "<p>x</p>"))
	id := schluessel("l/spiele-voxel-1")
	code, body, kopf := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": "Rot", "prompt": "Wachse.", "lage": {"tick": 1}}`, angemeldet)
	if code != 200 || kopf.Get("Content-Type") != "application/json" || !strings.Contains(body, `"zug":"angreifen"`) {
		t.Fatalf("%d %s", code, body)
	}
	if code, body, _ := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": ""}`, angemeldet); code != 400 || !strings.Contains(body, "nicht im Vertrag") {
		t.Fatalf("out of the contract: %d %s", code, body)
	}
	if code, _, _ := anfragen(t, h, "POST", "/spiel/0000000000000000/agent", `{}`, angemeldet); code != 404 {
		t.Fatalf("unknown game: %d", code)
	}
	// without a model on the box: the default move
	a.agent = neuerAgent("", "", "", t.TempDir())
	if _, body, _ := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": "Rot", "prompt": "x", "lage": {}}`, angemeldet); !strings.Contains(body, `"standard":true`) {
		t.Fatalf("no model: %s", body)
	}
}
