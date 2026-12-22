package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// a Homes with the demo's Wohnzimmer on the Erdgeschoss (and its old fields, never read: a plan picture's size, an
// alignment, a lamp's place on its plan, its own photo)
func homesMitKarte(t *testing.T) *httptest.Server {
	t.Helper()
	ms, _ := json.Marshal(demoWohnzimmer)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, `{"etagen":[{"id":"erdgeschoss","grundriss_px":[800,800],"karte":{"typ":"image/svg+xml","s":1,"w":1.57,"seite":0.94},`+
				`"geraete":[{"id":"light.stehlampe","name":"Stehlampe","art":"licht","raum":"wohnzimmer","plan_px":[400,400],"geschaetzt":false}],`+
				`"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","fotos":["20261218-213951-91af10"],"moebel":`+string(ms)+`}]}]}`)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

type geraeteAntwort struct {
	DarfStellen bool `json:"darf_stellen"`
	Etagen      []struct {
		KarteGrund string `json:"karte_grund"`
		Raeume     []struct{ Moebel []moebel }
	}
}

// Ablauf A-39: nur ein Admin (Remote-Groups mit admins) darf stellen; gespeichert in platz.json, angewandt vor
// Karte und Regeln, zurückgesetzt wieder weg; ein Ordner, in den der Rundgang nicht schreiben darf, sagt es in
// einem Satz; Unsinn wird nicht gespeichert
func TestPlatzNurAdmin(t *testing.T) {
	dir := t.TempDir()
	hs := homes{url: homesMitKarte(t).URL, token: "k", c: http.DefaultClient}
	hs.platz = &platzer{haus: "demo/haus.json", eigen: &eigene{pfad: filepath.Join(dir, "platz.json")}, ablage: demoAblage(t, t.TempDir(), "EG")}
	h := handler(geheim, "demo/haus.json", hs)
	admin := map[string]string{proxyHeader: geheim, "Remote-User": "michael", "Remote-Groups": "family, admins"}
	sofa := func(hdr map[string]string) (moebel, bool) {
		var a geraeteAntwort
		var code int
		var body string
		mitschrift(t, func() { code, body, _ = get(t, h, "/geraete.json", hdr) })
		if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
			t.Fatalf("%d %s", code, body)
		}
		if a.Etagen[0].KarteGrund != "" {
			t.Errorf("the map was not used: %s", a.Etagen[0].KarteGrund)
		}
		return finde1(t, a.Etagen[0].Raeume[0].Moebel, "Ecksofa"), a.DarfStellen
	}
	if s, darf := sofa(viaCaddy); darf || !s.AusKarte {
		t.Errorf("a family member: may place %v, sofa %+v", darf, s)
	}
	if _, darf := sofa(admin); !darf {
		t.Errorf("an admin may not place")
	}
	stellen := `{"etage":"erdgeschoss","raum":"wohnzimmer","ding":"Ecksofa","x":1.3,"y":2.2,"w":0.5}`
	for _, hdr := range []map[string]string{viaCaddy, {proxyHeader: geheim, "Remote-Groups": "family,admins-not"}, {"Remote-Groups": "admins"}} {
		if code, body := post(t, h, "/platz", stellen, hdr); code != 403 || hdr[proxyHeader] != "" && !strings.Contains(body, "nur Admins") {
			t.Errorf("%v: %d %s", hdr, code, body)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "platz.json")); err == nil {
		t.Fatalf("a refused place was kept")
	}
	if code, body := post(t, h, "/platz", stellen, admin); code != 200 || !strings.Contains(body, "Gespeichert") {
		t.Fatalf("an admin's place: %d %s", code, body)
	}
	if s, _ := sofa(viaCaddy); !s.VonHand || s.X != 1.3 || s.Y != 2.2 || s.W != 0.5 {
		t.Errorf("the admin's place for everyone: %+v", s)
	}
	for _, b := range []string{`{"etage":"erdgeschoss","raum":"wohnzimmer","ding":"","x":1,"y":1}`, `{"etage":"a/b","raum":"x","ding":"y"}`,
		`{"etage":"e","raum":"r","ding":"d","x":1e9,"y":0}`, `{"etage":"e","raum":"r","ding":"d","x":1,"y":1,"h":7}`, `nicht json`} {
		if code, body := post(t, h, "/platz", b, admin); code != 400 || !strings.Contains(body, "satz") {
			t.Errorf("%s: %d %s", b, code, body)
		}
	}
	// a thing's size and height, and one of several of a name by its count (owner 2026-12-21)
	if code, body := post(t, h, "/platz", `{"etage":"1_og","raum":"bad","ding":"Deckenspot#3","x":2,"y":5,"b":0.6,"t":0.4,"h":2.05}`, admin); code != 200 {
		t.Errorf("sized: %d %s", code, body)
	}
	if alle, _ := hs.platz.eigen.lesen(); !reflect.DeepEqual(alle["1_og/bad"]["Deckenspot#3"], eigenPlatz{X: 2, Y: 5, B: 0.6, T: 0.4, H: 2.05}) {
		t.Errorf("kept with its size: %+v", alle["1_og/bad"])
	}
	post(t, h, "/platz", `{"etage":"1_og","raum":"bad","ding":"Deckenspot#3","zuruecksetzen":true}`, admin)
	// a room named „heizung/pv“ (the cellar's, owner 2026-12-19) keeps its places like any other
	if code, body := post(t, h, "/platz", `{"etage":"keller","raum":"heizung/pv","ding":"Regal/Schrank","x":1,"y":1}`, admin); code != 200 {
		t.Errorf("a room with a slash: %d %s", code, body)
	}
	if alle, err := hs.platz.eigen.lesen(); err != nil || alle["keller/heizung/pv"]["Regal/Schrank"].X != 1 {
		t.Errorf("a room with a slash kept: %v %v", alle, err)
	}
	post(t, h, "/platz", `{"etage":"keller","raum":"heizung/pv","ding":"Regal/Schrank","zuruecksetzen":true}`, admin)
	// an L moved keeps its outline and size where it is put
	l := `{"etage":"erdgeschoss","raum":"wohnzimmer","ding":"Ecksofa","x":2.2,"y":2.3,"w":1.571,"b":2.2,"t":1.8,"umriss":[[3.1,2.5],[3.1,3.4],[1.3,3.4],[1.3,1.2],[2.15,1.2],[2.15,2.5]]}`
	if code, body := post(t, h, "/platz", l, admin); code != 200 {
		t.Fatalf("an L: %d %s", code, body)
	}
	if s, _ := sofa(viaCaddy); !s.VonHand || len(s.Umriss) != 6 || s.Breite != 2.2 || s.Tiefe != 1.8 || s.Umriss[0] != (pt{3.1, 2.5}) {
		t.Errorf("the L moved: %+v", s)
	}
	if code, _ := post(t, h, "/platz", strings.Replace(l, "[3.1,2.5]", "[30,2.5]", 1), admin); code != 400 {
		t.Errorf("an outline far from its thing: %d", code)
	}
	if code, body := post(t, h, "/platz", `{"etage":"erdgeschoss","raum":"wohnzimmer","ding":"Ecksofa","zuruecksetzen":true}`, admin); code != 200 || !strings.Contains(body, "Zurückgesetzt") {
		t.Fatalf("reset: %d %s", code, body)
	}
	if s, _ := sofa(viaCaddy); s.VonHand || !s.AusKarte {
		t.Errorf("after the reset: %+v", s)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "platz.json")); strings.TrimSpace(string(b)) != "{}" {
		t.Errorf("the file after the reset: %s", b)
	}
	if os.Getuid() != 0 {
		os.Chmod(dir, 0o500)
		defer os.Chmod(dir, 0o700)
		code, body := 0, ""
		mitschrift(t, func() { code, body = post(t, h, "/platz", stellen, admin) })
		if code != 503 || !strings.Contains(body, "darf auf der Box noch nichts ablegen") {
			t.Errorf("a folder read only: %d %s", code, body)
		}
	}
}

// Ablauf A-51: ein Gerät, das ein Admin in der Draufsicht gestellt hat (platz.json unter seinem Raum und seiner
// Kennung), steht dort, vor Homes' eigenem Platz; die anderen behalten ihren
func TestGeraeteStellen(t *testing.T) {
	var em map[string]any
	json.Unmarshal([]byte(`{"geraete":[{"id":"light.a","raum":"wohnzimmer","plan_px":[1,2]},{"id":"light.b","raum":"wohnzimmer"},{"id":"light.c","raum":"kueche"}]}`), &em)
	geraeteStellen(em, "erdgeschoss", map[string]map[string]eigenPlatz{
		"erdgeschoss/wohnzimmer": {"light.a": {X: 1.5, Y: 2.5}, "Ecksofa": {X: 9}},
		"erdgeschoss/kueche":     {"light.b": {X: 7}}, // another room's: not this device
		"keller/kueche":          {"light.c": {X: 7}}, // another floor's
	})
	b, _ := json.Marshal(em["geraete"])
	if want := `[{"id":"light.a","plan_px":[1,2],"platz":{"x":1.5,"y":2.5},"raum":"wohnzimmer"},{"id":"light.b","raum":"wohnzimmer"},{"id":"light.c","raum":"kueche"}]`; string(b) != want {
		t.Errorf("got %s\nwant %s", b, want)
	}
}
