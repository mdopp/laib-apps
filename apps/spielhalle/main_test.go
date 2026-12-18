package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const testKey = "spiel-geheim"

func neueApp(t *testing.T, base string) *app {
	t.Helper()
	st, err := neuerStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return &app{secret: "s3cret", key: testKey, base: base, store: st, agent: neuerAgent("", "", "")}
}

func anfragen(t *testing.T, h http.Handler, method, path, body string, headers map[string]string) (int, string, http.Header) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	b, _ := io.ReadAll(rec.Body)
	return rec.Code, string(b), rec.Header()
}

var angemeldet = map[string]string{proxyHeader: "s3cret", "Remote-User": "anna"}

func spielJSON(id, aufgabe string, punkte float64, html string) string {
	b, _ := json.Marshal(map[string]any{"id": id, "lauf": strings.Split(id, "/")[0], "modell": "gemma-4-12b", "label": "Gemma 4 12B",
		"suite": "spiele", "aufgabe": aufgabe, "probe": 0, "punkte": punkte, "datum": "2026-12-10T10:00:00+01:00", "html": html})
	return string(b)
}

func senden(t *testing.T, h http.Handler, body string) int {
	t.Helper()
	code, _, _ := anfragen(t, h, "POST", "/api/spiel", body, map[string]string{"Authorization": "Bearer " + testKey})
	return code
}

func TestHealth(t *testing.T) {
	if code, body, _ := anfragen(t, handler(neueApp(t, "")), "GET", "/healthz", "", nil); code != 200 || strings.TrimSpace(body) != "ok" {
		t.Fatalf("healthz: %d %q", code, body)
	}
}

// Ablauf A-8
func TestTheWerkstattSendsAGameAndTheGalleryShowsIt(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	if code := senden(t, h, spielJSON("lauf1/spiele-flipper-1", "flipper", 0.5, "<p>alt</p>")); code != http.StatusNoContent {
		t.Fatalf("send: %d", code)
	}
	if code := senden(t, h, spielJSON("lauf1/spiele-flipper-1", "flipper", 0.875, "<p>neu</p>")); code != http.StatusNoContent {
		t.Fatalf("send again: %d", code)
	}
	senden(t, h, spielJSON("lauf2/spiele-flipper-1", "flipper", 0.25, "<p>x</p>"))
	senden(t, h, spielJSON("lauf2/real-asteroid-1", "asteroid", 1, "<p>x</p>"))
	_, body, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	for _, want := range []string{"Asteroiden", "Flipper", "Gemma 4 12B", "88 von 100 Punkten", "10.12.2026",
		`href="/spielhalle/spiel/` + schluessel("lauf1/spiele-flipper-1") + `/"`, `href="/spielhalle/gestaltung.css"`} {
		if !strings.Contains(body, want) {
			t.Errorf("gallery lacks %q", want)
		}
	}
	if strings.Count(body, "class=karte") != 2 {
		t.Errorf("the same game sent twice is one card, and one model one card per game: %d", strings.Count(body, "class=karte"))
	}
	if strings.Contains(body, "25 von 100") || !strings.Contains(body, "25 Punkte") || strings.Index(body, "88 von 100") > strings.Index(body, "25 Punkte") {
		t.Error("the best run of a model is its card, the weaker one waits in the list")
	}
	if strings.Contains(body, "http://") || strings.Contains(body, "https://") {
		t.Error("the page loads something from elsewhere")
	}
}

// Ablauf A-9
func TestWithoutTheKeyOrAGameNothingIsKept(t *testing.T) {
	a := neueApp(t, "")
	h := handler(a)
	for _, c := range []struct {
		auth, body string
		want       int
	}{
		{"", spielJSON("l/spiele-voxel-1", "voxel", 1, "<p>x</p>"), 401},
		{"Bearer falsch", spielJSON("l/spiele-voxel-1", "voxel", 1, "<p>x</p>"), 401},
		{"Bearer " + testKey, `{"id": "../../etc/x", "aufgabe": "voxel", "suite": "spiele", "html": "x"}`, 400},
		{"Bearer " + testKey, spielJSON("l/spiele-voxel-1", "voxel", 1, ""), 400},
		{"Bearer " + testKey, spielJSON("l/spiele-voxel-1", "voxel", 7, "<p>x</p>"), 400},
		{"Bearer " + testKey, "kein json", 400},
	} {
		if code, _, _ := anfragen(t, h, "POST", "/api/spiel", c.body, map[string]string{"Authorization": c.auth}); code != c.want {
			t.Errorf("%s %s: %d, want %d", c.auth, c.body[:20], code, c.want)
		}
	}
	if n := len(a.store.alle()); n != 0 {
		t.Fatalf("%d games kept", n)
	}
	_, body, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	if !strings.Contains(body, "Noch keine Spiele.") {
		t.Errorf("empty gallery: %q", body)
	}
}

// Ablauf A-10
func TestOnlyThroughTheLogin(t *testing.T) {
	a := neueApp(t, "")
	h := handler(a)
	senden(t, h, spielJSON("l/spiele-voxel-1", "voxel", 1, "<p>x</p>"))
	id := schluessel("l/spiele-voxel-1")
	for _, p := range []string{"/", "/gestaltung.css", "/spiel/" + id + "/", "/spiel/" + id + "/spiel.html"} {
		for _, hd := range []map[string]string{{"Remote-User": "mallory"}, {proxyHeader: "falsch", "Remote-User": "mallory"}} {
			if code, _, _ := anfragen(t, h, "GET", p, "", hd); code != http.StatusForbidden {
				t.Errorf("%s %v: %d", p, hd, code)
			}
		}
	}
	if code, _, _ := anfragen(t, h, "POST", "/spiel/"+id+"/agent", `{}`, nil); code != http.StatusForbidden {
		t.Errorf("agent without login: %d", code)
	}
	a.secret = ""
	if code, _, _ := anfragen(t, h, "GET", "/", "", map[string]string{proxyHeader: "", "Remote-User": "x"}); code != http.StatusForbidden {
		t.Errorf("no secret configured: %d", code)
	}
}

// Ablauf A-11
func TestAGameRunsSandboxedWithoutNetworkAndOnlyItsAgentGetsOut(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	senden(t, h, spielJSON("l/spiele-voxel-1", "voxel", 1, "<!DOCTYPE html><html><header>x</header><head><title>t</title></head><body><script>go()</script></body></html>"))
	id := schluessel("l/spiele-voxel-1")
	_, spieler, _ := anfragen(t, h, "GET", "/spiel/"+id+"/", "", angemeldet)
	if !strings.Contains(spieler, `sandbox="allow-scripts allow-pointer-lock"`) || strings.Contains(spieler, "allow-same-origin") {
		t.Errorf("the frame's sandbox: %s", spieler)
	}
	if !strings.Contains(spieler, `href="/spielhalle/"`) || !strings.Contains(spieler, "fetch('./agent'") || !strings.Contains(spieler, "'KI-Züge: '") || !strings.Contains(spieler, "‹ Alle Spiele") {
		t.Errorf("the player: back link and relay: %s", spieler)
	}
	code, seite, kopf := anfragen(t, h, "GET", "/spiel/"+id+"/spiel.html", "", angemeldet)
	csp := kopf.Get("Content-Security-Policy")
	if code != 200 || !strings.HasPrefix(csp, "sandbox allow-scripts") || !strings.Contains(csp, "connect-src 'none'") || strings.Contains(csp, "allow-same-origin") {
		t.Errorf("CSP %q", csp)
	}
	if !strings.Contains(seite, "<head><script>(function(){var of=window.fetch") || strings.Index(seite, shim) > strings.Index(seite, "go()") {
		t.Errorf("the shim comes first in <head>: %s", seite)
	}
	if strings.Contains(seite, "<header><script>") {
		t.Error("the shim went into <header>")
	}
	if got := mitShim("<canvas></canvas>"); !strings.HasPrefix(got, "<script>") {
		t.Errorf("no head: %s", got[:20])
	}
	if code, _, _ := anfragen(t, h, "GET", "/spiel/0000000000000000/", "", angemeldet); code != 404 {
		t.Errorf("unknown game: %d", code)
	}
	if code, _, _ := anfragen(t, h, "GET", "/spiel/..%2f..%2fx/", "", angemeldet); code != 404 {
		t.Errorf("a path as id: %d", code)
	}
}

// Ablauf A-16
func TestAGameKeepsItsOwnStorageOnThisDeviceOnly(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	senden(t, h, spielJSON("l/spiele-voxel-1", "voxel", 1, "<html><head></head><body></body></html>"))
	id := schluessel("l/spiele-voxel-1")
	_, spieler, _ := anfragen(t, h, "GET", "/spiel/"+id+"/", "", angemeldet)
	for _, soll := range []string{"'spielhalle-speicher:' + location.pathname", "localStorage.getItem(sk)",
		"f.src = 'spiel.html' + (speicher ? '#' + encodeURIComponent(speicher) : '')",
		"e.source === f.contentWindow && d && d.spielhalle === 1 && typeof d.speicher === 'string' && d.speicher.length <= 16384"} {
		if !strings.Contains(spieler, soll) {
			t.Errorf("the player keeps the game's storage under its own key, from its own frame only: %q", soll)
		}
	}
	if strings.Contains(spieler, `src="spiel.html"`) {
		t.Error("the frame's address carries the storage, set by the script")
	}
	_, seite, _ := anfragen(t, h, "GET", "/spiel/"+id+"/spiel.html", "", angemeldet)
	for _, soll := range []string{"JSON.parse(decodeURIComponent(location.hash.slice(1))", "Object.defineProperty(window,'localStorage'",
		"parent.postMessage({spielhalle:1,speicher:JSON.stringify(sp)},'*')"} {
		if !strings.Contains(seite, soll) {
			t.Errorf("the shim's localStorage: %q", soll)
		}
	}
}

func TestLinkStartsWithTheBasePath(t *testing.T) {
	for base, want := range map[string]string{"": "/x/", "/spielhalle": "/spielhalle/x/", "/spielhalle/": "/spielhalle/x/"} {
		if got := link(base, "x/"); got != want {
			t.Errorf("link(%q): %s", base, got)
		}
	}
}

func wunschJSON(aufgabe, titel, wunsch, datum string) string {
	b, _ := json.Marshal(map[string]any{"id": "wunsch/wunsch-" + aufgabe + "-1", "lauf": "wunsch", "modell": "claude", "label": "Claude",
		"suite": "wunsch", "aufgabe": aufgabe, "probe": 0, "punkte": nil, "datum": datum, "titel": titel, "wunsch": wunsch,
		"html": "<title>" + titel + "</title><p>" + aufgabe + "</p>"})
	return string(b)
}

// Ablauf A-20
func TestAWishedGameStandsFirstUnderGewuenscht(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	_, leer, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	if strings.Contains(leer, "Gewünscht") || !strings.Contains(leer, "Noch keine Spiele") {
		t.Fatalf("no games: today's sentence, no section: %q", leer)
	}
	if code := senden(t, h, wunschJSON("snake", "Snake", "Bau mir ein Spiel mit einer Schlange", "2026-12-14T09:00:00+01:00")); code != http.StatusNoContent {
		t.Fatalf("send a wished game: %d", code)
	}
	_, nurWunsch, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	if !strings.Contains(nurWunsch, "<h2>Gewünscht</h2>") || strings.Contains(nurWunsch, "Noch keine Spiele") || strings.Contains(nurWunsch, "Aus dem Modelltest") {
		t.Fatalf("only a wished game: its section alone: %q", nurWunsch)
	}
	senden(t, h, spielJSON("lauf1/spiele-flipper-1", "flipper", 0.5, "<p>x</p>"))
	senden(t, h, wunschJSON("memory", "Memory", "", "2026-12-14T11:00:00+01:00"))
	senden(t, h, wunschJSON("snake", "Snake 2", "Bau mir ein Spiel mit einer Schlange", "2026-12-14T10:00:00+01:00")) // a new version
	_, body, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	gew, test := strings.Index(body, "<h2>Gewünscht</h2>"), strings.Index(body, "<h2>Aus dem Modelltest</h2>")
	if gew < 0 || test < gew || strings.Index(body, "Flipper") < test {
		t.Fatalf("Gewünscht first, then the model test's games: %q", body)
	}
	for _, want := range []string{"Snake 2", "gebaut von Claude · 14.12.2026", "„Bau mir ein Spiel mit einer Schlange“",
		"Spiele, die du dir gewünscht hast; die Werkstatt hat sie gebaut und angespielt.",
		`href="/spielhalle/spiel/` + schluessel("wunsch/wunsch-snake-1") + `/"`} {
		if !strings.Contains(body, want) {
			t.Errorf("gallery lacks %q", want)
		}
	}
	if strings.Contains(body, ">Snake<") || strings.Count(body, "class=karte") != 3 {
		t.Errorf("a wished game sent again is one card, its new version: %d", strings.Count(body, "class=karte"))
	}
	if strings.Index(body, "Memory") > strings.Index(body, "Snake 2") {
		t.Error("the newest wish comes first")
	}
	if strings.Contains(body[gew:test], "data-aufgabe") {
		t.Error("the chips filter only the model test's games")
	}
	_, spieler, _ := anfragen(t, h, "GET", "/spiel/"+schluessel("wunsch/wunsch-snake-1")+"/", "", angemeldet)
	if !strings.Contains(spieler, "<title>Snake 2 · Spielhalle</title>") || !strings.Contains(spieler, "Claude · gewünscht") {
		t.Errorf("the player names the wished game by its title: %q", spieler)
	}
}

// Ablauf A-21
func TestAWishedGameWithoutAPlainTitleIsRefused(t *testing.T) {
	a := neueApp(t, "")
	h := handler(a)
	lang := strings.Repeat("x", 301)
	for name, body := range map[string]string{
		"no title":       wunschJSON("snake", "", "", "2026-12-14T09:00:00Z"),
		"blank title":    wunschJSON("snake", "   ", "", "2026-12-14T09:00:00Z"),
		"markup":         wunschJSON("snake", "<b>Snake</b>", "", "2026-12-14T09:00:00Z"),
		"braces":         wunschJSON("snake", "Snake {x}", "", "2026-12-14T09:00:00Z"),
		"control":        wunschJSON("snake", "Sna\nke", "", "2026-12-14T09:00:00Z"),
		"long title":     wunschJSON("snake", strings.Repeat("S", 81), "", "2026-12-14T09:00:00Z"),
		"long wish":      wunschJSON("snake", "Snake", lang, "2026-12-14T09:00:00Z"),
		"markup in wish": wunschJSON("snake", "Snake", "<script>", "2026-12-14T09:00:00Z"),
	} {
		if code := senden(t, h, body); code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", name, code)
		}
	}
	if len(a.store.alle()) != 0 {
		t.Fatal("a refused wish is not stored")
	}
	if code := senden(t, h, wunschJSON("snake", strings.Repeat("S", 80), strings.Repeat("w", 300), "2026-12-14T09:00:00Z")); code != http.StatusNoContent {
		t.Fatalf("80 and 300 characters are allowed: %d", code)
	}
}

func laufJSON(id, aufgabe, modell, label string, punkte float64, datum string) string {
	b, _ := json.Marshal(map[string]any{"id": id, "lauf": strings.Split(id, "/")[0], "modell": modell, "label": label,
		"suite": "spiele", "aufgabe": aufgabe, "probe": 0, "punkte": punkte, "datum": datum, "html": "<p>" + id + "</p>"})
	return string(b)
}

// karten: the gallery's cards of one game's section, by their link, in order
func karten(t *testing.T, body, aufgabe string) (karten []string, liste string) {
	t.Helper()
	i := strings.Index(body, `<section data-aufgabe="`+aufgabe+`">`)
	if i < 0 {
		t.Fatalf("no section %s: %s", aufgabe, body)
	}
	sec := body[i:]
	sec = sec[:strings.Index(sec, "</section>")]
	if d := strings.Index(sec, "<details"); d >= 0 {
		sec, liste = sec[:d], sec[d:]
	}
	for _, teil := range strings.Split(sec, `<a class=karte href="`)[1:] {
		karten = append(karten, teil[:strings.Index(teil, `"`)])
	}
	return karten, liste
}

func spielLink(id string) string { return "/spielhalle/spiel/" + schluessel(id) + "/" }

// Ablauf A-24
func TestOneCardPerModelItsBestRunTheRestBehindAllRuns(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	laeufe := []string{
		laufJSON("l1/spiele-flipper-1", "flipper", "bonsai", "Ternary Bonsai 2.5 27B (Test)", 1, "2026-12-08T10:00:00+01:00"),
		laufJSON("l2/spiele-flipper-1", "flipper", "bonsai", "Ternary Bonsai 2.5 27B", 1, "2026-12-15T10:00:00+01:00"), // a tie: the newest
		laufJSON("l3/spiele-flipper-1", "flipper", "bonsai", "Ternary Bonsai 2.5 27B (Test)", 1, "2026-12-09T10:00:00+01:00"),
		laufJSON("l4/spiele-flipper-1", "flipper", "bonsai", "Ternary Bonsai 2.5 27B (Test)", 0.4, "2026-12-16T10:00:00+01:00"),
		laufJSON("l1/spiele-flipper-2", "flipper", "gemma", "Gemma 4 12B", 0.5, "2026-12-08T10:00:00+01:00"),
		laufJSON("l2/spiele-flipper-2", "flipper", "gemma", "Gemma 4 12B", 0.75, "2026-12-08T09:00:00+01:00"), // better, older
		laufJSON("l1/spiele-asteroid-1", "asteroid", "bonsai", "Ternary Bonsai 2.5 27B (Test)", 0.3, "2026-12-08T10:00:00+01:00"),
	}
	for i, m := range []string{"m1", "m2", "m3", "m4", "m5"} { // five more models, one run each: 7 models in all
		laeufe = append(laeufe, laufJSON("l9/spiele-flipper-"+fmt.Sprint(10+i), "flipper", m, "Modell "+m, 0.1*float64(i+1), "2026-12-10T10:00:00+01:00"))
	}
	for _, l := range laeufe {
		if code := senden(t, h, l); code != http.StatusNoContent {
			t.Fatalf("send: %d", code)
		}
	}
	_, body, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	flipper, liste := karten(t, body, "flipper")
	want := []string{spielLink("l2/spiele-flipper-1"), spielLink("l2/spiele-flipper-2"), spielLink("l9/spiele-flipper-14"),
		spielLink("l9/spiele-flipper-13"), spielLink("l9/spiele-flipper-12")}
	if strings.Join(flipper, " ") != strings.Join(want, " ") {
		t.Errorf("flipper: one card per model, its best (a tie: the newest), by points, at most five:\n got %v\nwant %v", flipper, want)
	}
	if !strings.Contains(liste, "<summary>Alle 11 Läufe zeigen</summary>") {
		t.Errorf("the list names every run: %q", liste)
	}
	for _, id := range []string{"l1/spiele-flipper-1", "l3/spiele-flipper-1", "l4/spiele-flipper-1", "l1/spiele-flipper-2",
		"l9/spiele-flipper-10", "l9/spiele-flipper-11"} {
		if !strings.Contains(liste, `href="`+spielLink(id)+`"`) {
			t.Errorf("the list holds the run without a card %s", id)
		}
	}
	for _, zeile := range []string{"<span>Ternary Bonsai 2.5 27B (Test)</span><span>40 Punkte · 16.12.2026</span>",
		"<span>Modell m1</span><span>10 Punkte · 10.12.2026</span>"} {
		if !strings.Contains(liste, zeile) {
			t.Errorf("a run in the list: model · points · date: %q", zeile)
		}
	}
	asteroid, keineListe := karten(t, body, "asteroid")
	if len(asteroid) != 1 || keineListe != "" {
		t.Errorf("a game with one run: its card, no list: %v %q", asteroid, keineListe)
	}
	for _, l := range []string{"l1/spiele-flipper-1", "l3/spiele-flipper-1", "l4/spiele-flipper-1"} { // the old links still open their game
		if code, seite, _ := anfragen(t, h, "GET", "/spiel/"+schluessel(l)+"/spiel.html", "", angemeldet); code != 200 || !strings.Contains(seite, "<p>"+l+"</p>") {
			t.Errorf("an older run without a card still plays %s: %d", l, code)
		}
	}
	if n := len(a.store.alle()); n != len(laeufe) {
		t.Errorf("every run stays stored: %d of %d", n, len(laeufe))
	}
}

// Ablauf A-24
func TestAWishBuiltTwiceIsOneCardItsNewest(t *testing.T) {
	a := neueApp(t, "/spielhalle")
	h := handler(a)
	alt := strings.Replace(wunschJSON("snake", "Snake", "Bau mir ein Spiel mit einer Schlange", "2026-12-14T09:00:00+01:00"), "wunsch-snake-1", "wunsch-snake-2", 1)
	neu := wunschJSON("schlange", "Snake", "Bau mir ein Spiel mit einer Schlange", "2026-12-16T09:00:00+01:00")
	for _, s := range []string{alt, neu, wunschJSON("memory", "Memory", "", "2026-12-15T09:00:00+01:00")} {
		if code := senden(t, h, s); code != http.StatusNoContent {
			t.Fatalf("send: %d", code)
		}
	}
	_, body, _ := anfragen(t, h, "GET", "/", "", angemeldet)
	if n := strings.Count(body, "<b>Snake</b>"); n != 1 || strings.Count(body, "class=karte") != 2 {
		t.Errorf("a wish built twice is one card: %d Snake, %d cards", n, strings.Count(body, "class=karte"))
	}
	if !strings.Contains(body, `href="`+spielLink("wunsch/wunsch-schlange-1")+`"`) || strings.Contains(body, spielLink("wunsch/wunsch-snake-2")) {
		t.Error("the wish's card is its newest build")
	}
	if code, seite, _ := anfragen(t, h, "GET", "/spiel/"+schluessel("wunsch/wunsch-snake-2")+"/spiel.html", "", angemeldet); code != 200 || !strings.Contains(seite, "<p>snake</p>") {
		t.Errorf("the older build still opens by its link: %d", code)
	}
}
