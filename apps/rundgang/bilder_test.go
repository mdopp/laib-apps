package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// einBild is a w×h picture (png: as a PNG), a gradient so it is no blank
func einBild(t testing.TB, w, h int, alsPNG bool) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 128, 255})
		}
	}
	var b bytes.Buffer
	if alsPNG {
		png.Encode(&b, img)
	} else {
		jpeg.Encode(&b, img, nil)
	}
	return b.Bytes()
}

// senden is one request with a body to h
func senden(t *testing.T, h http.Handler, method, pfad string, body []byte, hdr map[string]string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(method, pfad, bytes.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var j map[string]any
	json.Unmarshal(rec.Body.Bytes(), &j)
	return rec.Code, j
}

var alsAdmin = map[string]string{proxyHeader: geheim, "Remote-User": "michael", "Remote-Groups": "family,admins"}

// a plan in its own folder (the pictures go beside it)
func hausImOrdner(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	b, _ := os.ReadFile("demo/haus.json")
	pfad := filepath.Join(dir, "haus.json")
	os.WriteFile(pfad, b, 0o644)
	return pfad
}

// Ablauf A-69: an admin uploads a floor's plan (a photo or a PNG, made new: nothing of the file stays), lays it by
// hand (three tie points at a scale a plan can have), deletes it; the page gets it as the layer „Grundriss“; the
// family sees it and may change nothing; what is no picture or too big is said in a sentence
func TestGrundrissEinrichten(t *testing.T) {
	pfad := hausImOrdner(t)
	hs := homes{url: homesMitKarte(t).URL, token: "k", c: http.DefaultClient, bild: &bilder{dir: filepath.Dir(pfad)}}
	hs.platz = &platzer{haus: pfad, eigen: &eigene{pfad: filepath.Join(filepath.Dir(pfad), "platz.json")}, karteHole: hs.karte}
	h := handler(geheim, pfad, hs)
	plan := einBild(t, 4000, 3000, true)
	if code, j := senden(t, h, "POST", "/grundriss/erdgeschoss", plan, viaCaddy); code != 403 || j["satz"] != saysNurAdmin {
		t.Errorf("family: %d %v", code, j)
	}
	if code, j := senden(t, h, "POST", "/grundriss/erdgeschoss/lage", []byte(`{"passpunkte":[]}`), viaCaddy); code != 403 {
		t.Errorf("family lays: %d %v", code, j)
	}
	if code, j := senden(t, h, "POST", "/grundriss/erdgeschoss", []byte("ftypheic kein bild"), alsAdmin); code != 415 || !strings.Contains(j["satz"].(string), "kein Bild") {
		t.Errorf("no picture: %d %v", code, j)
	}
	lage := func(pp string) (int, map[string]any) {
		return senden(t, h, "POST", "/grundriss/erdgeschoss/lage", []byte(`{"passpunkte":`+pp+`}`), alsAdmin)
	}
	gut := `[{"px":[0,0],"m":[-1,7]},{"px":[3072,0],"m":[14.36,7]},{"px":[0,2304],"m":[-1,-4.52]}]`
	if code, j := lage(gut); code != 404 {
		t.Errorf("laid before there is one: %d %v", code, j)
	}
	var code int
	var j map[string]any
	zeilen := protokoll(t, func() { code, j = senden(t, h, "POST", "/grundriss/erdgeschoss", plan, alsAdmin) })
	if code != 200 || j["breite"] != 3072.0 || j["hoehe"] != 2304.0 || zeilen[len(zeilen)-1]["ereignis"] != "grundriss" {
		t.Fatalf("upload: %d %v %v", code, j, zeilen)
	}
	jpg, err := os.ReadFile(filepath.Join(filepath.Dir(pfad), "grundrisse", "erdgeschoss.jpg"))
	if err != nil || !bytes.HasPrefix(jpg, []byte{0xff, 0xd8}) {
		t.Fatalf("kept as a JPEG: %v", err)
	}
	for _, pp := range []string{`[{"px":[0,0],"m":[0,0]},{"px":[1,0],"m":[1,0]}]`, // two points
		`[{"px":[0,0],"m":[0,0]},{"px":[10,0],"m":[1,0]},{"px":[20,0],"m":[2,0]}]`,       // on a line
		`[{"px":[0,0],"m":[0,0]},{"px":[10,0],"m":[100,0]},{"px":[0,10],"m":[0,100]}]`} { // 10 m a pixel
		if code, j := lage(pp); code != 400 {
			t.Errorf("%s: %d %v", pp, code, j)
		}
	}
	if code, j := lage(gut); code != 200 || j["satz"] != "Der Grundriss liegt jetzt so." {
		t.Fatalf("laid: %d %v", code, j)
	}
	var a struct {
		Etagen []struct {
			ID            string         `json:"id"`
			GrundrissBild map[string]any `json:"grundriss_bild"`
		}
	}
	_, body, _ := get(t, h, "/geraete.json", viaCaddy)
	json.Unmarshal([]byte(body), &a)
	eg := a.Etagen[0].GrundrissBild
	if eg == nil || !strings.HasPrefix(eg["bild"].(string), "grundriss/erdgeschoss.jpg?v=") || eg["quelle"] != "hand" || len(toF(eg["px_zu_m"])) != 6 {
		t.Fatalf("the layer: %v", eg)
	}
	if m := toF(eg["px_zu_m"]); m[2] != -1 || m[5] != 7 || m[0] < 0.00499 || m[0] > 0.00501 {
		t.Errorf("pixels → metres: %v", m)
	}
	if code, body, hdr := get(t, h, "/grundriss/erdgeschoss.jpg", viaCaddy); code != 200 || hdr.Get("Content-Type") != "image/jpeg" || body != string(jpg) {
		t.Errorf("the picture for everyone signed in: %d", code)
	}
	if code, _, _ := get(t, h, "/grundriss/erdgeschoss.jpg", nil); code != 403 {
		t.Errorf("not without the login: %d", code)
	}
	if code, _, _ := get(t, h, "/grundriss/keller.jpg", viaCaddy); code != 404 {
		t.Errorf("a floor without: %d", code)
	}
	if code, j := senden(t, h, "DELETE", "/grundriss/erdgeschoss", nil, viaCaddy); code != 403 {
		t.Errorf("family deletes: %d %v", code, j)
	}
	if code, j := senden(t, h, "DELETE", "/grundriss/erdgeschoss", nil, alsAdmin); code != 200 || j["satz"] != "Grundriss gelöscht." {
		t.Errorf("deleted: %d %v", code, j)
	}
	if code, _, _ := get(t, h, "/grundriss/erdgeschoss.jpg", viaCaddy); code != 404 {
		t.Errorf("gone: %d", code)
	}
}

// Ablauf A-70: an admin adds a room's photos (a panorama kept wider), sees them with Homes' in the room, deletes
// one of his; at most 30 a room; the family may not; the name and the HA area of a room of the plan are his word
// over the plan's, „-“ none
func TestRaeumeEinrichten(t *testing.T) {
	pfad := hausImOrdner(t)
	dir := filepath.Dir(pfad)
	hs := homes{url: homesMitKarte(t).URL, token: "k", c: http.DefaultClient, bild: &bilder{dir: dir}}
	h := handler(geheim, pfad, hs)
	if code, _ := senden(t, h, "POST", "/foto/wohnzimmer", einBild(t, 300, 200, false), viaCaddy); code != 403 {
		t.Errorf("family: %d", code)
	}
	code, j := senden(t, h, "POST", "/foto/wohnzimmer", einBild(t, 3000, 2000, false), alsAdmin)
	if code != 200 || j["panorama"] != false {
		t.Fatalf("photo: %d %v", code, j)
	}
	foto := j["id"].(string)
	code, j = senden(t, h, "POST", "/foto/wohnzimmer", einBild(t, 6000, 1500, false), alsAdmin)
	if code != 200 || j["panorama"] != true {
		t.Fatalf("panorama: %d %v", code, j)
	}
	pano := j["id"].(string)
	groesse := func(id, endung string) (int, int) {
		f, err := os.Open(filepath.Join(dir, "raumfotos", "wohnzimmer", id+endung))
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		c, _ := jpeg.DecodeConfig(f)
		return c.Width, c.Height
	}
	if w, h := groesse(foto, ".jpg"); w != 2048 || h != 1365 {
		t.Errorf("a photo at 2048: %d×%d", w, h)
	}
	if w, _ := groesse(pano, ".jpg"); w != 4096 {
		t.Errorf("a panorama at 4096: %d", w)
	}
	if w, _ := groesse(foto, ".klein.jpg"); w != 320 {
		t.Errorf("thumbnail: %d", w)
	}
	if code, body, _ := get(t, h, "/foto/wohnzimmer/"+foto+"?klein=1", viaCaddy); code != 200 || !strings.HasPrefix(body, "\xff\xd8") {
		t.Errorf("served from here: %d", code)
	}
	var a struct {
		Etagen []struct {
			Raeume []struct {
				ID          string   `json:"id"`
				Fotos       []string `json:"fotos"`
				EigeneFotos []string `json:"eigene_fotos"`
			}
		}
	}
	_, body, _ := get(t, h, "/geraete.json", viaCaddy)
	json.Unmarshal([]byte(body), &a)
	if r := a.Etagen[0].Raeume[0]; r.ID != "wohnzimmer" || len(r.Fotos) != 2 || len(r.EigeneFotos) != 2 {
		t.Errorf("the room's photos: %+v", r)
	}
	if code, _ := senden(t, h, "DELETE", "/foto/wohnzimmer/"+foto, nil, viaCaddy); code != 403 {
		t.Errorf("family deletes: %d", code)
	}
	if code, j := senden(t, h, "DELETE", "/foto/wohnzimmer/"+foto, nil, alsAdmin); code != 200 || j["satz"] != "Foto gelöscht." {
		t.Errorf("deleted: %d %v", code, j)
	}
	if code, _ := senden(t, h, "DELETE", "/foto/wohnzimmer/"+foto, nil, alsAdmin); code != 404 {
		t.Errorf("twice: %d", code)
	}
	klein := einBild(t, 40, 30, false)
	for range maxFotos - 1 {
		if code, j := senden(t, h, "POST", "/foto/wohnzimmer", klein, alsAdmin); code != 200 {
			t.Fatalf("%d %v", code, j)
		}
	}
	if code, j := senden(t, h, "POST", "/foto/wohnzimmer", klein, alsAdmin); code != 409 || !strings.Contains(j["satz"].(string), "höchstens 30") {
		t.Errorf("the 31st: %d %v", code, j)
	}
	// the rooms: a name and an area over the plan's
	raum := func(q string, hdr map[string]string) (int, map[string]any) {
		return senden(t, h, "POST", "/raum", []byte(q), hdr)
	}
	if code, _ := raum(`{"etage":"erdgeschoss","raum":"wohnen","anzeige":"Wohnzimmer"}`, viaCaddy); code != 403 {
		t.Errorf("family: %d", code)
	}
	for _, q := range []string{`{"etage":"erdgeschoss","raum":""}`, `{"etage":"erdgeschoss","raum":"wohnen","anzeige":"<b>"}`, `{"etage":"erdgeschoss","raum":"wohnen","bereich":"Wohn Zimmer"}`} {
		if code, _ := raum(q, alsAdmin); code != 400 {
			t.Errorf("%s: %d", q, code)
		}
	}
	var plan struct {
		Geschosse []struct{ Raeume []map[string]any }
	}
	json.Unmarshal(mustRead(t, "demo/haus.json"), &plan)
	erster := plan.Geschosse[1].Raeume[0]["name"].(string)
	if code, j := raum(`{"etage":"erdgeschoss","raum":"`+erster+`","anzeige":" Gute Stube ","bereich":"stube"}`, alsAdmin); code != 200 {
		t.Fatalf("%d %v", code, j)
	}
	_, body, _ = get(t, h, "/haus.json", viaCaddy)
	json.Unmarshal([]byte(body), &plan)
	if r := plan.Geschosse[1].Raeume[0]; r["anzeige"] != "Gute Stube" || r["bereich"] != "stube" || r["schluessel"] != erster || r["name"] != erster {
		t.Errorf("the room: %v", r)
	}
	raum(`{"etage":"erdgeschoss","raum":"`+erster+`","bereich":"-"}`, alsAdmin)
	_, body, _ = get(t, h, "/haus.json", viaCaddy)
	plan.Geschosse = nil // read afresh, not over the last
	json.Unmarshal([]byte(body), &plan)
	if r := plan.Geschosse[1].Raeume[0]; r["bereich"] != nil || r["anzeige"] != nil {
		t.Errorf("no area: %v", r)
	}
	raum(`{"etage":"erdgeschoss","raum":"`+erster+`"}`, alsAdmin) // back: the plan as it was
	if _, body, _ = get(t, h, "/haus.json", viaCaddy); body != string(mustRead(t, "demo/haus.json")) {
		t.Errorf("all taken back: the plan's own bytes")
	}
}

func mustRead(t *testing.T, p string) []byte {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// altHomes is a Homes that still keeps its plans and photos (its door bilder-alt), the Erdgeschoss laid by its
// alignment, a lamp placed on its plan; kaputt: a photo that does not come
type altHomes struct {
	mu      sync.Mutex
	status  int
	kaputt  bool
	geloest int
	gefragt []string
}

func (f *altHomes) server(t *testing.T) *httptest.Server {
	t.Helper()
	svg := demoKarteMalen(t, false)
	plan := einBild(t, 800, 800, false)
	lage := `,"grundriss_px":[800,800],"karte":{"typ":"image/svg+xml","stand":"2026-12-19T09:00:00Z","s":1,"w":1.5707963,"x":0.9375,"y":0,"seite":0.9375,"karte":"EG"}`
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.gefragt = append(f.gefragt, r.Method+" "+r.URL.Path)
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, `{"etagen":[{"id":"erdgeschoss","name":"Erdgeschoss","roboterkarten":`+demoHomesKarte+lage+
				`,"geraete":[{"id":"light.stehlampe","name":"Stehlampe","art":"licht","raum":"wohnzimmer","plan_px":[400,400]}],"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","fotos":["20261218-213951-91af10","20261218-214000-955193"]}]}]}`)
		case strings.HasPrefix(r.URL.Path, "/intern/rundgang/karte/"):
			w.Header().Set("Content-Type", "image/svg+xml")
			w.Write(svg)
		case r.URL.Path == bilderAltPfad && r.Method == http.MethodGet:
			w.WriteHeader(f.status)
			if f.status == 200 {
				io.WriteString(w, `{"grundrisse":{"erdgeschoss":{"breite":800,"hoehe":800}},"fotos":{"wohnzimmer":["20261218-213951-91af10","20261218-214000-955193"]}}`)
			}
		case r.URL.Path == bilderAltPfad && r.Method == http.MethodDelete:
			f.geloest++
			f.status = http.StatusGone
			io.WriteString(w, `{"satz":"gelöscht"}`)
		case r.URL.Path == "/intern/rundgang/bilder-alt/grundriss/erdgeschoss.jpg":
			w.Write(plan)
		case r.URL.Path == "/intern/rundgang/foto/wohnzimmer/20261218-214000-955193.jpg" && f.kaputt:
			w.WriteHeader(404)
		case strings.HasPrefix(r.URL.Path, "/intern/rundgang/foto/wohnzimmer/"):
			w.Write(einBild(t, 600, 400, false))
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

// Ablauf A-71: Homes' plans and photos come over once: the plan where the house's trace says Homes' plan lies, a
// lamp Homes placed on its plan keeps that place, Robert's map laid by Homes' alignment stays laid; a photo that
// does not come leaves Homes its copies (no DELETE) and is fetched next time; then Homes deletes, and nothing is
// asked again; a Homes with none (410) is done at once, an older one (404) asked again later
func TestBilderVonHomes(t *testing.T) {
	pfad := hausImOrdner(t)
	dir := filepath.Dir(pfad)
	f := &altHomes{status: 200, kaputt: true}
	s := f.server(t)
	hs := homes{url: s.URL, token: "k", c: s.Client(), bild: &bilder{dir: dir}}
	hs.platz = &platzer{haus: pfad, ueber: filepath.Join(dir, "roboterkarte.json"), eigen: &eigene{pfad: filepath.Join(dir, "platz.json")}, karteHole: hs.karte}
	u := &uebernahme{hs: hs, b: hs.bild, takt: time.Hour}
	var fertig bool
	zeilen := protokoll(t, func() { fertig = u.holen(true) })
	if fertig || f.geloest != 0 {
		t.Fatalf("a photo missing: not done, nothing deleted (%v, %d)", fertig, f.geloest)
	}
	z := zeilen[len(zeilen)-1]
	if z["ereignis"] != "uebernahme" || z["grundrisse"] != 1.0 || z["fotos"] != 1.0 || z["geraete"] != 1.0 || z["karten"] != 1.0 || !strings.Contains(z["fehler"].(string), "20261218-214000-955193") {
		t.Fatalf("the line: %v", z)
	}
	gs, _ := hs.bild.grundrisse()
	if g := gs["erdgeschoss"]; g.Breite != 800 || g.Quelle != "homes" || len(g.Passpunkte) != 3 || g.Passpunkte[0].M != (pt{-1, 7}) || g.Passpunkte[1].M != (pt{7, 7}) {
		t.Errorf("the plan where the trace lays it: %+v", g)
	}
	eigen, _ := hs.platz.eigen.lesen()
	if p := eigen["erdgeschoss/wohnzimmer"]["light.stehlampe"]; p.X != 3 || p.Y != 3 {
		t.Errorf("the lamp keeps Homes' place: %+v", eigen)
	}
	rks, _, _ := roboterkartenLesen(hs.platz.ueber)
	if rk := rks["erdgeschoss"]; rk == nil || rk.Sauger != "vacuum.robert" || rk.Karte != "4547" || !rk.gueltig() || !strings.Contains(rk.Hinweis, "Homes") {
		t.Errorf("Robert's map stays laid: %+v", rk)
	}
	if ids := hs.bild.fotos("wohnzimmer"); len(ids) != 1 || ids[0] != "20261218-213951-91af10" {
		t.Errorf("the photo that came: %v", ids)
	}
	// next time: the missing one comes, what is here is left, Homes deletes
	f.kaputt = false
	zeilen = protokoll(t, func() { fertig = u.holen(true) })
	if z := zeilen[len(zeilen)-1]; !fertig || f.geloest != 1 || z["fotos"] != 1.0 || z["grundrisse"] != 0.0 || z["schon_da"] != 2.0 {
		t.Fatalf("second time: %v %d %v", fertig, f.geloest, z)
	}
	if ids := hs.bild.fotos("wohnzimmer"); len(ids) != 2 {
		t.Errorf("both photos: %v", ids)
	}
	vorher := len(f.gefragt)
	if !u.holen(true) || len(f.gefragt) != vorher {
		t.Errorf("done: nothing asked again")
	}
	// a Homes with none, an older one
	for _, c := range []struct {
		status int
		fertig bool
	}{{http.StatusGone, true}, {http.StatusNotFound, false}} {
		g := &altHomes{status: c.status}
		s := g.server(t)
		u := &uebernahme{hs: homes{url: s.URL, token: "k", c: s.Client(), bild: &bilder{dir: t.TempDir()}}, takt: time.Hour}
		u.b = u.hs.bild
		if got := u.holen(true); got != c.fertig || g.geloest != 0 {
			t.Errorf("%d: %v", c.status, got)
		}
		if !c.fertig && u.holen(false) {
			t.Errorf("asked again before takt")
		}
	}
}
