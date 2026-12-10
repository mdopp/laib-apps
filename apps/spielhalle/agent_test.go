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

// fakeBox is the model proxy: the lease's GET (never anything else of it) and llama's list and chat
type fakeBox struct {
	mu       sync.Mutex
	lease    leaseStand
	modelle  string
	antwort  string
	langsam  time.Duration
	gefragt  []string
	gelesen  []string // the system and the user message of each chat
	leaseAuf []string // lease calls other than GET: must stay empty
}

func (f *fakeBox) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") != "Bearer mk" {
		w.WriteHeader(401)
		return
	}
	switch {
	case r.URL.Path == "/api/model-lease" && r.Method == http.MethodGet:
		json.NewEncoder(w).Encode(f.lease)
	case r.URL.Path == "/api/model-lease":
		f.leaseAuf = append(f.leaseAuf, r.Method)
		w.WriteHeader(409)
	case r.URL.Path == "/v1/models":
		w.Write([]byte(f.modelle))
	case r.URL.Path == "/v1/chat/completions":
		var b struct {
			Model    string
			Messages []struct{ Content string }
		}
		json.NewDecoder(r.Body).Decode(&b)
		f.gefragt = append(f.gefragt, b.Model)
		for _, m := range b.Messages {
			f.gelesen = append(f.gelesen, m.Content)
		}
		if r.Header.Get("X-Laib-Background") != "spielhalle" {
			w.WriteHeader(400)
			return
		}
		langsam, antwort := f.langsam, f.antwort
		f.mu.Unlock()
		time.Sleep(langsam)
		f.mu.Lock()
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": antwort}}}})
	default:
		w.WriteHeader(404)
	}
}

// the catalogue as laib-lease serves it: the household's preset first, marked, whatever its name; others with a window
const liste = `{"data": [
 {"id": "hausmodell-xy", "household": true, "window": null, "status": {"value": "loaded"}},
 {"id": "gemma-e4b", "household": false, "window": {"name": "shared"}, "status": {"value": "unloaded"}},
 {"id": "qwen-gross", "household": false, "window": {"name": "full"}, "status": {"value": "unloaded"}}]}`

func neueBox(t *testing.T) (*fakeBox, *agent, *time.Time) {
	t.Helper()
	f := &fakeBox{lease: leaseStand{State: "none"}, modelle: liste,
		antwort: `{"zug": "angreifen", "begruendung": "Die Grenze ist schwach."}`}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	a := neuerAgent(srv.URL+"/v1", "", "mk")
	jetzt := time.Unix(1_800_000_000, 0)
	a.now = func() time.Time { return jetzt }
	t.Cleanup(func() {
		if len(f.leaseAuf) > 0 {
			t.Errorf("the app touched the lease: %v", f.leaseAuf)
		}
	})
	return f, a, &jetzt
}

var frage = anfrage{Seite: "Rot", Prompt: "Wachse schnell.", Lage: json.RawMessage(`{"tick": 3}`)}

// Ablauf A-12
func TestTheAgentsAskTheHouseholdModelAlongsideAndNeverTakeTheGPU(t *testing.T) {
	f, a, _ := neueBox(t)
	z, err := a.zug(context.Background(), "anna", frage)
	if err != nil || z.Standard || z.Zug != "angreifen" || z.Modell != "hausmodell-xy" {
		t.Fatalf("the household model, by its flag: %+v %v", z, err)
	}
	for _, m := range f.gefragt {
		if m != "hausmodell-xy" {
			t.Fatalf("asked %s", m)
		}
	}
}

// Ablauf A-13
func TestNoFreeHouseholdModelMeansTheDefaultMoveAtOnce(t *testing.T) {
	f, a, _ := neueBox(t)
	for _, c := range []struct {
		lease leaseStand
		liste string
		grund string
	}{
		{leaseStand{State: "ready", Holder: "modelltest"}, liste, "belegt"},
		{leaseStand{State: "preparing", Holder: "brett"}, liste, "belegt"},
		{leaseStand{State: "none", Loading: true}, liste, "lädt"},
		{leaseStand{State: "none"}, strings.Replace(liste, `"status": {"value": "loaded"}`, `"status": {"value": "unloaded"}`, 1), "nicht geladen"},
		{leaseStand{State: "none"}, `{"data": []}`, "kein Haushaltsmodell"},
	} {
		f.lease, f.modelle = c.lease, c.liste
		n := len(f.gefragt)
		if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || z.Zug != "halten" || !strings.Contains(z.Begruendung, c.grund) || len(f.gefragt) != n {
			t.Errorf("%+v: %+v", c.lease, z)
		}
	}
	f.lease, f.modelle = leaseStand{State: "none"}, liste
	f.antwort = `Ich würde angreifen.`
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "Vertrag") {
		t.Fatalf("an answer out of the contract: %+v", z)
	}
	f.antwort, f.langsam, a.modellZeit = `{"zug": "wachsen", "begruendung": "x"}`, 300*time.Millisecond, 50*time.Millisecond
	if z, _ := a.zug(context.Background(), "anna", frage); !z.Standard || !strings.Contains(z.Begruendung, "zu langsam") {
		t.Fatalf("slow: %+v", z)
	}
	// one call at a time: a second waits briefly for it, then gets the default move, never a second request
	f.mu.Lock()
	a.modellZeit, a.anstehen, f.langsam = 2*time.Second, 300*time.Millisecond, 200*time.Millisecond
	f.mu.Unlock()
	warten := make(chan antwort)
	go func() { z, _ := a.zug(context.Background(), "anna", frage); warten <- z }()
	time.Sleep(50 * time.Millisecond)
	if z, _ := a.zug(context.Background(), "ben", frage); z.Standard {
		t.Fatalf("a short wait for the open call: %+v", z)
	}
	<-warten
	f.mu.Lock()
	a.anstehen, f.langsam = 50*time.Millisecond, 400*time.Millisecond
	f.mu.Unlock()
	fertig := make(chan antwort)
	go func() { z, _ := a.zug(context.Background(), "anna", frage); fertig <- z }()
	time.Sleep(50 * time.Millisecond)
	if z, _ := a.zug(context.Background(), "ben", frage); !z.Standard || !strings.Contains(z.Begruendung, "anderen Zug") {
		t.Fatalf("a second open call: %+v", z)
	}
	if z := <-fertig; z.Standard {
		t.Fatalf("the first: %+v", z)
	}
	if _, err := a.zug(context.Background(), "anna", anfrage{Seite: "Rot", Prompt: strings.Repeat("x", 301), Lage: json.RawMessage(`{}`)}); err == nil {
		t.Error("a prompt over 300 characters is out of the contract")
	}
	if _, err := a.zug(context.Background(), "anna", anfrage{Seite: "Rot", Prompt: "x"}); err == nil {
		t.Error("no lage is out of the contract")
	}
}

// Ablauf A-14
func TestTheCallsAreLimited(t *testing.T) {
	_, a, jetzt := neueBox(t)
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
}

func TestTheAgentRouteAnswersJSONAlways(t *testing.T) {
	_, ag, _ := neueBox(t)
	a := neueApp(t, "")
	a.agent = ag
	h := handler(a)
	senden(t, h, spielJSON("l/spiele-voxel-1", "voxel", 1, "<p>x</p>"))
	id := schluessel("l/spiele-voxel-1")
	code, body, kopf := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": "Rot", "prompt": "Wachse.", "lage": {"tick": 1},
		"regeln": "Angreifen kostet Zellen.", "merksaetze": ["Wachsen lohnt, solange niemand angrenzt."], "neu": 1}`, angemeldet)
	if code != 200 || kopf.Get("Content-Type") != "application/json" || !strings.Contains(body, `"zug":"angreifen"`) {
		t.Fatalf("%d %s", code, body)
	}
	if code, body, _ := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": ""}`, angemeldet); code != 400 || !strings.Contains(body, "nicht im Vertrag") {
		t.Fatalf("out of the contract: %d %s", code, body)
	}
	if code, _, _ := anfragen(t, h, "POST", "/spiel/0000000000000000/agent", `{}`, angemeldet); code != 404 {
		t.Fatalf("unknown game: %d", code)
	}
	a.agent = neuerAgent("", "", "")
	if _, body, _ := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{"seite": "Rot", "prompt": "x", "lage": {}}`, angemeldet); !strings.Contains(body, `"standard":true`) {
		t.Fatalf("no model: %s", body)
	}
}

// Ablauf A-15
func TestAnAgentLearnsFromItsLessonsWithinTheGame(t *testing.T) {
	f, a, _ := neueBox(t)
	q := frage
	q.Lage = json.RawMessage(`{"tick": 41, "eigene": {"zellen": 812, "seitLetztemZug": -40}, "letzteZuege": [{"zug": "wachsen", "brachte": -40}]}`)
	q.Regeln = "Wachsen bringt viele Zellen, macht aber verwundbar; angreifen kostet eigene Zellen."
	q.Merk = []string{"Wachsen an der Grenze zu Smaragd kostet Zellen.", "Gegen Angreifer hilft verteidigen."}
	f.antwort = `{"zug": "verteidigen", "begruendung": "Smaragd greift an.", "merksatz": " Verteidigen, sobald ein Nachbar angreift. "}`
	z, err := a.zug(context.Background(), "anna", q)
	if err != nil || z.Zug != "verteidigen" || z.Merksatz != "Verteidigen, sobald ein Nachbar angreift." {
		t.Fatalf("the lesson comes back, trimmed: %+v %v", z, err)
	}
	gelesen := strings.Join(f.gelesen, "\n")
	for _, soll := range []string{"merksatz", "höchstens 120 Zeichen", `"seitLetztemZug": -40`, "Regeln: " + q.Regeln,
		"- Wachsen an der Grenze zu Smaragd kostet Zellen.\n- Gegen Angreifer hilft verteidigen."} {
		if !strings.Contains(gelesen, soll) {
			t.Errorf("the model reads %q:\n%s", soll, gelesen)
		}
	}
	// a lesson too long or not plain text is left out; the move still counts
	for _, merk := range []string{strings.Repeat("x", 121), "Lies <b>das</b>", "Zeile\\nzwei", "   "} {
		f.antwort = `{"zug": "halten", "begruendung": "ok", "merksatz": "` + merk + `"}`
		if z, _ := a.zug(context.Background(), "anna", frage); z.Standard || z.Zug != "halten" || z.Merksatz != "" {
			t.Errorf("%q: %+v", merk, z)
		}
	}
	// what the game sends is checked the same way
	for _, falsch := range []anfrage{
		{Seite: "Rot", Prompt: "x", Lage: json.RawMessage(`{}`), Merk: []string{"a", "b", "c", "d"}},
		{Seite: "Rot", Prompt: "x", Lage: json.RawMessage(`{}`), Merk: []string{strings.Repeat("ä", 121)}},
		{Seite: "Rot", Prompt: "x", Lage: json.RawMessage(`{}`), Merk: []string{"<script>"}},
		{Seite: "Rot", Prompt: "x", Lage: json.RawMessage(`{}`), Regeln: strings.Repeat("r", 501)},
	} {
		if _, err := a.zug(context.Background(), "anna", falsch); err == nil {
			t.Errorf("out of the contract: %+v", falsch)
		}
	}
	if _, err := a.zug(context.Background(), "anna", anfrage{Seite: "Rot", Prompt: "x", Lage: json.RawMessage(`{}`),
		Merk: []string{strings.Repeat("ä", 120)}}); err != nil {
		t.Errorf("120 characters are a lesson: %v", err)
	}
}
