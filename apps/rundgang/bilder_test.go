package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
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
	req.Header.Set("Sec-Fetch-Site", "same-origin") // the Rundgang's own page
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
	hs.platz = &platzer{haus: pfad, eigen: &eigene{pfad: filepath.Join(filepath.Dir(pfad), "platz.json")}, ablage: demoAblage(t, t.TempDir(), "EG")}
	h := handler(geheim, pfad, hs)
	plan := einBild(t, 4000, 3000, true)
	if code, j := senden(t, h, "POST", "/grundriss/erdgeschoss", plan, viaCaddy); code != 403 || j["satz"] != "Das Haus einrichten dürfen nur Admins." {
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
	zeilen := mitschrift(t, func() { code, j = senden(t, h, "POST", "/grundriss/erdgeschoss", plan, alsAdmin) })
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

// Ablauf A-70: an admin adds a room's photos (a panorama kept wider), sees them in the room (only these: Homes' own
// photo ids are not read, and Homes is never asked for a photo), deletes one; at most 30 a room; the family may not;
// the name and the HA area of a room of the plan are his word over the plan's, „-“ none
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
			Raeume []map[string]any
		}
	}
	_, body, _ := get(t, h, "/geraete.json", viaCaddy)
	json.Unmarshal([]byte(body), &a)
	if r := a.Etagen[0].Raeume[0]; r["id"] != "wohnzimmer" || len(r["fotos"].([]any)) != 2 || r["eigene_fotos"] != nil || slicesHas(r["fotos"].([]any), "20261218-213951-91af10") {
		t.Errorf("the room's photos, its own only: %+v", r)
	}
	if code, _, _ := get(t, h, "/foto/wohnzimmer/20261218-213951-91af10", viaCaddy); code != 404 {
		t.Errorf("a photo only Homes named: %d", code)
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

func slicesHas(xs []any, x string) bool {
	for _, y := range xs {
		if y == x {
			return true
		}
	}
	return false
}

// Ablauf A-85: the floors' lists kept for Homes' Hauskarte until 2026-12-22 are deleted once at start, said in one
// line; the pictures beside them stay; a second start finds nothing and says nothing
func TestZeichnungenWeg(t *testing.T) {
	b := &bilder{dir: t.TempDir()}
	for _, d := range []string{"zeichnungen/erdgeschoss.json", "zeichnungen/1_og.json", "grundriss/erdgeschoss.jpg"} {
		if err := os.MkdirAll(filepath.Dir(b.pfad(d)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(b.pfad(d), []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	zeilen := mitschrift(t, b.zeichnungenWeg)
	if _, err := os.Stat(b.pfad("zeichnungen")); !os.IsNotExist(err) {
		t.Errorf("zeichnungen/ still there: %v", err)
	}
	if _, err := os.Stat(b.pfad("grundriss/erdgeschoss.jpg")); err != nil {
		t.Errorf("a picture went too: %v", err)
	}
	if e := ereignisse(zeilen, "aufgeraeumt"); len(e) != 1 || e[0]["ordner"] != "zeichnungen" || e[0]["dateien"] != 2.0 {
		t.Errorf("the line: %v", zeilen)
	}
	if zeilen := mitschrift(t, b.zeichnungenWeg); len(zeilen) != 0 {
		t.Errorf("the second start: %v", zeilen)
	}
}
