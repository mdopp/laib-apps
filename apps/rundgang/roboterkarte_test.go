package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// The demo's Robert laid by three tie points (demo/haus.json's roboterkarte): the picture's pixel (y down) and its
// metres, as the made-up map is drawn (karte_test.go: a pixel 5 cm, the plan's x along the map's y). Mirrored: the
// map's x, y and the plan's x, y turn the other way round.
var demoPasspunkte = []passpunkt{{Px: pt{10, 20}, M: pt{0, 0}}, {Px: pt{30, 20}, M: pt{0, 1}}, {Px: pt{10, 40}, M: pt{1, 0}}}

func demoRoboterkarte() *roboterkarte {
	return &roboterkarte{Sauger: "vacuum.robert", Karte: "4547", BildPx: [2]int{kartenB, kartenH}, Gespiegelt: true, Passpunkte: slices.Clone(demoPasspunkte)}
}

// Ablauf A-44: drei Passpunkte legen Roberts Karte aufs Haus: 5 cm ein Pixel, die Flecken im Wohnzimmer, Roberts
// Boden in den Räumen; ein Bild anderer Größe ist neu gezeichnet, drei Punkte auf einer Linie sind keine Lage.
func TestKarteNachPasspunkten(t *testing.T) {
	svg := demoKarteMalen(t, false)
	k, err := karteNachPasspunkten(svg, "image/svg+xml", demoRoboterkarte())
	if err != nil {
		t.Fatal(err)
	}
	if !nahe(k.pixelM, 0.05, 1e-9) || k.quelle != "passpunkte" || len(k.png) == 0 || k.zuPx.det() >= 0 {
		t.Errorf("a pixel %.4f m, %s, %d bytes, det %v", k.pixelM, k.quelle, len(k.png), k.zuPx.det())
	}
	if _, err := png.Decode(bytes.NewReader(k.png)); err != nil {
		t.Errorf("the layer's picture: %v", err)
	}
	if u, v := k.zuPx.an(pt{0, 0}); !nahe(u, 10, 1e-9) || !nahe(v, 20, 1e-9) {
		t.Errorf("the first tie point lies at %v, %v", u, v)
	}
	g := demoGeschoss(t, "erdgeschoss")
	if a, _ := neuerRaum(g, raeumeVon(g, "wohnzimmer", "wohnzimmer"), g.Raeume).flecken("wohnzimmer", k, g); len(a) != 5 {
		t.Errorf("the footprints: %v", a)
	}
	if t2, d := bewerten(k, g); t2 < 0.95 || d < 0.6 {
		t.Errorf("treffer %.3f abdeckung %.3f", t2, d)
	}
	anders := demoRoboterkarte()
	anders.BildPx = [2]int{152, 224}
	if _, err := karteNachPasspunkten(svg, "image/svg+xml", anders); err == nil || !strings.Contains(err.Error(), "neu gezeichnet") {
		t.Errorf("another size: %v", err)
	}
	linie := demoRoboterkarte()
	linie.Passpunkte[2] = passpunkt{Px: pt{50, 20}, M: pt{0, 2}}
	if _, err := karteNachPasspunkten(svg, "image/svg+xml", linie); err == nil || !strings.Contains(err.Error(), "Linie") {
		t.Errorf("on a line: %v", err)
	}
}

// hausMitRoboterkarte: the demo's plan with rk on the Erdgeschoss (nil: none), in a folder
func hausMitRoboterkarte(t *testing.T, rk *roboterkarte) string {
	t.Helper()
	var plan map[string]any
	b, _ := os.ReadFile("demo/haus.json")
	if err := json.Unmarshal(b, &plan); err != nil {
		t.Fatal(err)
	}
	for _, g := range plan["geschosse"].([]any) {
		if gm := g.(map[string]any); gm["id"] == "erdgeschoss" {
			gm["roboterkarte"] = rk
			if rk == nil {
				delete(gm, "roboterkarte")
			}
		}
	}
	pfad := filepath.Join(t.TempDir(), "haus.json")
	b, _ = json.Marshal(plan)
	if err := os.WriteFile(pfad, b, 0o644); err != nil {
		t.Fatal(err)
	}
	return pfad
}

// homesNurHaus is a Homes that answers /intern/rundgang.json alone, the demo's Wohnzimmer on the Erdgeschoss and the
// floor's old fields (a Homes from before its cleanup) the Rundgang never reads; every other path it is asked for is
// noted in gefragt
func homesNurHaus(t *testing.T, gefragt *[]string) *httptest.Server {
	t.Helper()
	ms, _ := json.Marshal(demoWohnzimmer)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, `{"etagen":[{"id":"erdgeschoss","name":"Erdgeschoss","grundriss_px":[800,800],"karte":{"typ":"image/svg+xml","s":1,"seite":1},`+
				`"roboterkarten":[{"sauger":"vacuum.robert","karte":"4e6575","name":"Neu"}],"wlan":{"karte":"EG","stufen":{"gut":[[0,0,10,10]]}},`+
				`"geraete":[],"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","moebel":`+string(ms)+`}]}]}`)
		default:
			if gefragt != nil {
				*gefragt = append(*gefragt, r.URL.Path)
			}
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

// demoAblage keeps the demo's map in dir under each of Robert's names (its id: the name in hex; "EG" is "4547") on
// HA's Erdgeschoss, as kartenablage.go keeps what Homes relays
func demoAblage(t *testing.T, dir string, namen ...string) *kartenAblage {
	t.Helper()
	ab := &kartenAblage{b: &bilder{dir: dir}}
	for _, n := range namen {
		if err := ab.bewahren("vacuum.robert", n, demoKarteMalen(t, false), "image/svg+xml", time.Date(2026, 12, 19, 9, 0, 0, 0, time.UTC)); err != nil {
			t.Fatal(err)
		}
	}
	if err := ab.aendern(func(m *modell) error {
		m.Etagen["vacuum.robert"] = map[string]string{}
		for _, n := range namen {
			m.Etagen["vacuum.robert"][n] = "erdgeschoss"
		}
		return nil
	}); err != nil && len(namen) > 0 {
		t.Fatal(err)
	}
	return ab
}

type ebenenAntwort struct {
	Etagen []struct {
		ID           string         `json:"id"`
		KarteGrund   string         `json:"karte_grund"`
		RobertsKarte map[string]any `json:"roberts_karte"`
		WLAN         map[string]any `json:"wlan"`
		WLANGrund    string         `json:"wlan_grund"`
		Raeume       []struct {
			ID     string
			Moebel []moebel
		}
	}
}

// Ablauf A-44: hat das Geschoss eine roboterkarte und behält der Rundgang genau diese Karte auf dem Geschoss, stehen
// die Möbel auf Roberts Flecken; das Protokoll sagt treffer und abdeckung; die Räume des Plans, die Homes nicht kennt,
// sind dabei. Eine andere Kennung desselben Saugers: neu gezeichnet, nicht benutzt, eine Zeile, der Admin liest es;
// keine Karte: „fehlt“. roboterkarte.json steht über haus.json. Jeder bekommt die Ebene und ihr Bild (seit 2026-12-21:
// die Draufsicht zeigt sie allen). Was Homes noch an Karten, Ausrichtung und WLAN schickt, liest der Rundgang nicht, und
// nach einem Kartenbild fragt er Homes nie.
func TestRoboterkarteImRundgang(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	admin := map[string]string{proxyHeader: geheim, "Remote-User": "michael", "Remote-Groups": "admins"}
	frage := func(karten []string, hdr map[string]string, ueber string) (ebenenAntwort, []map[string]any, http.Handler, []string) {
		var gefragt []string
		hs := homes{url: homesNurHaus(t, &gefragt).URL, token: "k", c: http.DefaultClient}
		hs.platz = &platzer{haus: haus, ueber: ueber, eigen: &eigene{}, ablage: demoAblage(t, t.TempDir(), karten...)}
		h := handler(geheim, haus, hs)
		var a ebenenAntwort
		zeilen := mitschrift(t, func() {
			code, body, _ := get(t, h, "/geraete.json", hdr)
			if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
				t.Fatalf("%d %s", code, body)
			}
		})
		return a, zeilen, h, gefragt
	}
	a, zeilen, h, gefragt := frage([]string{"EG"}, admin, "")
	eg := a.Etagen[0]
	if eg.KarteGrund != "" || !finde1(t, eg.Raeume[0].Moebel, "Ecksofa").AusKarte || len(gefragt) != 0 {
		t.Fatalf("laid by the tie points: %+v %v", eg, gefragt)
	}
	if eg.WLAN != nil || eg.WLANGrund != "" {
		t.Errorf("Homes' own wlan is read: %+v %q", eg.WLAN, eg.WLANGrund)
	}
	ids := []string{}
	for _, r := range eg.Raeume {
		ids = append(ids, r.ID)
	}
	if !slices.Equal(ids, []string{"wohnzimmer", "küche", "flur"}) {
		t.Errorf("the plan's rooms Homes does not know: %v", ids)
	}
	gelegt := false
	for _, z := range zeilen {
		gelegt = gelegt || z["ereignis"] == "karte" && z["quelle"] == "passpunkte" && z["treffer"].(float64) > 0.95 && z["karte"] == merk("4547")
	}
	if !gelegt || eg.RobertsKarte == nil || eg.RobertsKarte["quelle"] != "passpunkte" || !strings.HasPrefix(eg.RobertsKarte["bild"].(string), "karte/erdgeschoss.png") {
		t.Errorf("the log line and the admin's layer: %v %+v", zeilen, eg.RobertsKarte)
	}
	if code, body, hdr := get(t, h, "/karte/erdgeschoss.png", admin); code != 200 || hdr.Get("Content-Type") != "image/png" || !bytes.HasPrefix([]byte(body), []byte("\x89PNG")) {
		t.Errorf("the layer's picture: %d", code)
	}
	for p, want := range map[string]int{"/karte/erdgeschoss.png": 200, "/karte/keller.png": 404} {
		if code, _, _ := get(t, h, p, viaCaddy); code != want {
			t.Errorf("%s for a family member: %d, want %d", p, code, want)
		}
	}
	if a, _, _, _ := frage([]string{"EG"}, viaCaddy, ""); a.Etagen[0].RobertsKarte == nil {
		t.Errorf("a family member has no layer")
	}

	neu := []string{"Neu"}
	a, zeilen, _, _ = frage(neu, admin, "")
	if a.Etagen[0].KarteGrund != grundNeu || finde1(t, a.Etagen[0].Raeume[0].Moebel, "Ecksofa").AusKarte {
		t.Errorf("drawn anew: %+v", a.Etagen[0])
	}
	if !slices.ContainsFunc(zeilen, func(z map[string]any) bool {
		return z["ereignis"] == "karte" && strings.Contains(fmt.Sprint(z["grund"]), "Robert hat die Karte neu gezeichnet")
	}) {
		t.Errorf("no line: %v", zeilen)
	}
	if a, _, _, _ := frage(nil, admin, ""); a.Etagen[0].KarteGrund != grundFehlt || a.Etagen[0].RobertsKarte != nil {
		t.Errorf("none kept, whatever Homes names: %+v", a.Etagen[0])
	}

	ueber := filepath.Join(t.TempDir(), "roboterkarte.json")
	b, _ := json.Marshal(map[string]any{"erdgeschoss": map[string]any{"sauger": "vacuum.robert", "karte": "4e6575", "bild_px": []int{160, 150}, "passpunkte": demoPasspunkte}})
	os.WriteFile(ueber, b, 0o644)
	if a, _, _, _ := frage(neu, admin, ueber); a.Etagen[0].KarteGrund != "" || !finde1(t, a.Etagen[0].Raeume[0].Moebel, "Ecksofa").AusKarte {
		t.Errorf("roboterkarte.json over haus.json: %+v", a.Etagen[0])
	}
}

// Ablauf A-45: die automatische Ausrichtung findet die Lage der Demo-Karte (gespiegelt, eine Vierteldrehung) auf
// wenige Zentimeter, sagt treffer und abdeckung, zeigt ein Bild; nur ein Admin darf suchen und übernehmen; übernommen
// steht sie in roboterkarte.json und die Möbel stehen danach so; ein unvollständiger Vorschlag wird nicht gespeichert.
func TestAusrichten(t *testing.T) {
	ohne := hausMitRoboterkarte(t, nil)
	ueber := filepath.Join(t.TempDir(), "roboterkarte.json")
	hs := homes{url: homesNurHaus(t, nil).URL, token: "k", c: http.DefaultClient}
	hs.platz = &platzer{haus: ohne, ueber: ueber, eigen: &eigene{}, ablage: demoAblage(t, t.TempDir(), "EG")}
	h := handler(geheim, ohne, hs)
	admin := map[string]string{proxyHeader: geheim, "Remote-User": "michael", "Remote-Groups": "admins"}
	if code, _, _ := get(t, h, "/ausrichten/erdgeschoss", viaCaddy); code != 403 {
		t.Errorf("a family member searches: %d", code)
	}
	var a struct {
		Vorschlag roboterkarte
		KarteBild string `json:"karte_bild"`
		PxZuM     affin  `json:"px_zu_m"`
	}
	var code int
	var body string
	zeilen := mitschrift(t, func() { code, body, _ = get(t, h, "/ausrichten/erdgeschoss", admin) })
	if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
		t.Fatalf("%d %s", code, body)
	}
	v := a.Vorschlag
	if v.Treffer < 0.95 || v.Sauger != "vacuum.robert" || v.Karte != "4547" || v.BildPx != [2]int{160, 150} || !v.Gespiegelt || !strings.HasPrefix(a.KarteBild, "data:image/png;base64,") {
		t.Fatalf("the proposal: %+v", v)
	}
	soll, _ := demoRoboterkarte().zuM()
	for _, p := range []pt{{0, 0}, {160, 0}, {0, 150}, {80, 75}} {
		x, y := a.PxZuM.an(p)
		sx, sy := soll.an(p)
		if math.Hypot(x-sx, y-sy) > 0.1 {
			t.Errorf("pixel %v lies at (%.2f, %.2f), the demo's at (%.2f, %.2f)", p, x, y, sx, sy)
		}
	}
	if !slices.ContainsFunc(zeilen, func(z map[string]any) bool { return z["ereignis"] == "ausrichten" && z["treffer"] == v.Treffer }) {
		t.Errorf("no line: %v", zeilen)
	}
	if _, err := os.Stat(ueber); err == nil {
		t.Fatal("a search wrote the plan")
	}
	vb, _ := json.Marshal(map[string]any{"vorschlag": v})
	for _, c := range []struct {
		body string
		hdr  map[string]string
		code int
	}{{string(vb), viaCaddy, 403}, {`{"vorschlag":{"sauger":"vacuum.robert","karte":"4547"}}`, admin, 400}, {`kaputt`, admin, 400}} {
		if code, body := post(t, h, "/ausrichten/erdgeschoss", c.body, c.hdr); code != c.code {
			t.Errorf("%s: %d %s", c.body, code, body)
		}
	}
	if _, err := os.Stat(ueber); err == nil {
		t.Fatal("a refused proposal was kept")
	}
	if code, body := post(t, h, "/ausrichten/erdgeschoss", string(vb), admin); code != 200 || !strings.Contains(body, "Übernommen") {
		t.Fatalf("%d %s", code, body)
	}
	var e ebenenAntwort
	mitschrift(t, func() { _, body, _ = get(t, h, "/geraete.json", admin) })
	if json.Unmarshal([]byte(body), &e) != nil || e.Etagen[0].KarteGrund != "" || !finde1(t, e.Etagen[0].Raeume[0].Moebel, "Ecksofa").AusKarte {
		t.Errorf("after „Übernehmen“: %s", body)
	}
}

// Ablauf A-67: von Hand ausrichten. ?nur=jetzt gibt Roberts Boden als Stichprobe seiner Pixel (für die Anzeige, wie viel
// davon in den Räumen liegt); ?von= sucht nur in der Nähe einer von Hand gelegten Lage und findet von 40 cm und 4°,
// auch von 70 cm und 15° daneben die Lage der Demo-Karte und rastet dort ein; die richtige Lage selbst rastet nicht weg;
// eine unlesbare Lage ist ein deutscher Satz; eine von Hand gelegte Lage wird übernommen wie ein Vorschlag.
func TestAusrichtenVonHand(t *testing.T) {
	ohne := hausMitRoboterkarte(t, nil)
	ueber := filepath.Join(t.TempDir(), "roboterkarte.json")
	hs := homes{url: homesNurHaus(t, nil).URL, token: "k", c: http.DefaultClient}
	hs.platz = &platzer{haus: ohne, ueber: ueber, eigen: &eigene{}, ablage: demoAblage(t, t.TempDir(), "EG")}
	h := handler(geheim, ohne, hs)
	admin := map[string]string{proxyHeader: geheim, "Remote-User": "michael", "Remote-Groups": "admins"}
	var j struct {
		Boden     []int
		BodenAlle int    `json:"boden_alle"`
		BildPx    [2]int `json:"bild_px"`
		Vorschlag roboterkarte
		PxZuM     affin `json:"px_zu_m"`
	}
	code, body, _ := get(t, h, "/ausrichten/erdgeschoss?nur=jetzt", admin)
	if code != 200 || json.Unmarshal([]byte(body), &j) != nil || len(j.Boden) < 200 || len(j.Boden)%2 != 0 || len(j.Boden)/2 > bodenProbe || j.BodenAlle < len(j.Boden)/2 || j.BildPx != [2]int{160, 150} {
		t.Fatalf("the floor's sample: %d %d of %d, %v", code, len(j.Boden)/2, j.BodenAlle, j.BildPx)
	}
	for i := 0; i < len(j.Boden); i += 2 {
		if j.Boden[i] < 0 || j.Boden[i] >= 160 || j.Boden[i+1] < 0 || j.Boden[i+1] >= 150 {
			t.Fatalf("a pixel off the picture: %v", j.Boden[i:i+2])
		}
	}
	if code, _, _ := get(t, h, "/ausrichten/erdgeschoss?nur=jetzt", viaCaddy); code != 403 {
		t.Errorf("a family member: %d", code)
	}
	// the demo's true pose, a little off: 40 cm and 4°
	soll, _ := demoRoboterkarte().zuM()
	w, s := math.Atan2(soll[3], soll[0]), math.Sqrt(math.Abs(soll.det()))
	sp := map[bool]int{true: 1, false: 0}[soll.det() < 0]
	von := fmt.Sprintf("%g,%g,%g,%g,%d", w+4*math.Pi/180, s, soll[2]+0.3, soll[5]-0.25, sp)
	var code2 int
	zeilen := mitschrift(t, func() { code2, body, _ = get(t, h, "/ausrichten/erdgeschoss?von="+von, admin) })
	if code2 != 200 || json.Unmarshal([]byte(body), &j) != nil || j.Vorschlag.Treffer < 0.95 || !strings.HasPrefix(j.Vorschlag.Hinweis, "von Hand") {
		t.Fatalf("near the hand's pose: %d %+v", code2, j.Vorschlag)
	}
	for _, p := range []pt{{0, 0}, {160, 0}, {0, 150}, {80, 75}} {
		x, y := j.PxZuM.an(p)
		sx, sy := soll.an(p)
		if math.Hypot(x-sx, y-sy) > 0.1 {
			t.Errorf("pixel %v lies at (%.2f, %.2f), the demo's at (%.2f, %.2f)", p, x, y, sx, sy)
		}
	}
	if !slices.ContainsFunc(zeilen, func(z map[string]any) bool { return z["ereignis"] == "ausrichten" && z["von_hand"] == true }) {
		t.Errorf("no line: %v", zeilen)
	}
	// the snap: from 15° and 70 cm off it snaps onto the demo's pose; from the demo's pose itself it stays
	var e struct {
		Einrasten struct {
			Ja     bool
			Grund  string
			Gewinn float64
		}
		PxZuM affin `json:"px_zu_m"`
	}
	for _, f := range []struct {
		grad, dx, dy float64
		ja           bool
	}{{15, 0.5, -0.5, true}, {-12, -0.6, 0.3, true}, {0, 0, 0, false}} {
		q := fmt.Sprintf("%g,%g,%g,%g,%d", w+f.grad*math.Pi/180, s, soll[2]+f.dx, soll[5]+f.dy, sp)
		if code, body, _ := get(t, h, "/ausrichten/erdgeschoss?von="+q, admin); code != 200 || json.Unmarshal([]byte(body), &e) != nil || e.Einrasten.Ja != f.ja {
			t.Errorf("%v: %d %+v", f, code, e.Einrasten)
		} else if x, y := e.PxZuM.an(pt{80, 75}); f.ja && math.Hypot(x-soll[2]-soll[0]*80-soll[1]*75, y-soll[5]-soll[3]*80-soll[4]*75) > 0.15 {
			t.Errorf("%v snapped to (%.2f, %.2f)", f, x, y)
		} else if !f.ja && e.Einrasten.Grund != "nicht_besser" {
			t.Errorf("%v: %+v", f, e.Einrasten)
		}
	}
	for _, q := range []string{"1,2,3", "a,b,c,d,e", "NaN,0.05,1,1,0"} {
		if code, body, _ := get(t, h, "/ausrichten/erdgeschoss?von="+q, admin); code != 400 || !strings.Contains(body, "leg sie noch einmal hin") {
			t.Errorf("%s: %d %s", q, code, body)
		}
	}
	// a hand's pose as the top view sends it: the picture's corners at their metres
	hand := map[string]any{"sauger": "vacuum.robert", "karte": "4547", "bild_px": []int{160, 150}, "m_pro_px": s, "gespiegelt": sp == 1, "treffer": 0.9,
		"hinweis": "von Hand ausgerichtet", "passpunkte": []map[string]any{}}
	for _, p := range []pt{{0, 0}, {160, 0}, {0, 150}} {
		x, y := soll.an(p)
		hand["passpunkte"] = append(hand["passpunkte"].([]map[string]any), map[string]any{"px": p, "m": pt{x, y}})
	}
	vb, _ := json.Marshal(map[string]any{"vorschlag": hand})
	if code, body := post(t, h, "/ausrichten/erdgeschoss", string(vb), admin); code != 200 || !strings.Contains(body, "Übernommen") {
		t.Fatalf("%d %s", code, body)
	}
	alle, _, err := roboterkartenLesen(ueber)
	if err != nil || alle["erdgeschoss"] == nil || alle["erdgeschoss"].Hinweis != "von Hand ausgerichtet" {
		t.Errorf("kept: %v %v", alle, err)
	}
}

// Ablauf A-67: the snap rule itself: clearly better, near and sure snaps; a small gain, a far pose or a map that
// covers too little of the floor's rooms keeps the hand's
func TestEinrasten(t *testing.T) {
	ps := []pt{{0, 0}, {100, 0}, {0, 100}, {100, 100}}
	hand := lage{s: 0.05}
	nah, weit := hand, hand
	nah.tx, weit.tx = 0.5, 3
	sicher := 0.6
	for _, f := range []struct {
		f      fund
		vorher float64
		ja     bool
		grund  string
	}{
		{fund{nah, 0.9, sicher}, 1.4, true, ""},
		{fund{nah, 0.9, sicher}, 1.48, false, "nicht_besser"},
		{fund{weit, 0.9, sicher}, 1.2, false, "zu_weit"},
		{fund{hand, 0.9, sicher}, 1.5, false, "nicht_besser"},
		{fund{nah, 0.9, einrastenAbdeckung - 0.01}, 1.2, false, "nicht_eindeutig"},
		{fund{nah, 0.9, einrastenAbdeckung}, 1.2, true, ""},
	} {
		if e := einrasten(ps, hand, f.vorher, f.f); e["ja"] != f.ja || e["grund"] != f.grund {
			t.Errorf("%+v: %v", f, e)
		}
	}
}
