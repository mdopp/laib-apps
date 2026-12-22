package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// Every route with who may ask it, each asked wrongly: it refuses before its handler. A new route, or one whose
// class changed, differs from testdata/routen.golden until it is written again (UPDATE_GOLDEN=1), where the pull
// request shows who may ask it.
func TestJedeRouteHatIhreWache(t *testing.T) {
	hs := homes{url: "http://127.0.0.1:1", token: "k", c: http.DefaultClient, bild: &bilder{dir: t.TempDir()}}
	hs.platz = &platzer{haus: "demo/haus.json", eigen: &eigene{pfad: filepath.Join(t.TempDir(), "platz.json")}, ablage: demoAblage(t, t.TempDir(), "EG")}
	hs.erk = &erkennung{}
	h := handler(geheim, "demo/haus.json", hs)
	wort := regexp.MustCompile(`\{[^}]*\}`)
	frag := func(muster string, kopf ...string) (int, http.Header) {
		method, pfad, _ := strings.Cut(strings.Replace(muster, "{$}", "", 1), " ")
		req := httptest.NewRequest(method, wort.ReplaceAllString(pfad, "x1"), strings.NewReader("{}"))
		for i := 0; i < len(kopf); i += 2 {
			req.Header.Set(kopf[i], kopf[i+1])
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code, rec.Header()
	}
	var liste []string
	for _, r := range routen("demo/haus.json", hs) {
		liste = append(liste, string(r.zugang)+" "+r.muster)
		nein := func(was string, code int, kopf ...string) {
			if got, _ := frag(r.muster, kopf...); got != code {
				t.Errorf("%s %s: %s → %d, want %d", r.zugang, r.muster, was, got, code)
			}
		}
		aendert := !strings.HasPrefix(r.muster, "GET ")
		switch r.zugang {
		case person, admin:
			nein("without the login", 403, "Remote-User", "anna", "Remote-Groups", "admins", "Sec-Fetch-Site", "same-origin")
			nein("with a wrong secret", 403, proxyHeader, "x", "Remote-Groups", "admins", "Sec-Fetch-Site", "same-origin")
			for _, k := range [][]string{{"Sec-Fetch-Site", "cross-site"}, {"Sec-Fetch-Site", "same-site"}, {"Origin", "https://boese.example"}, {}} {
				if aendert {
					nein("a change from elsewhere", 403, append(k, proxyHeader, geheim, "Remote-Groups", "admins")...)
				}
			}
			if r.zugang == admin {
				nein("by a family member", 403, proxyHeader, geheim, "Remote-Groups", "family", "Sec-Fetch-Site", "same-origin")
			}
			if _, k := frag(r.muster); k.Get("Content-Security-Policy") == "" || k.Get("X-Content-Type-Options") != "nosniff" {
				t.Errorf("%s: headers %v", r.muster, k)
			}
		case intern:
			nein("without the key", 401)
			nein("through the login", 403, "Authorization", "Bearer k", proxyHeader, geheim)
			nein("through Caddy", 403, "Authorization", "Bearer k", "X-Forwarded-For", "192.168.1.5")
		case offen:
		default:
			t.Errorf("%s has no class", r.muster)
		}
	}
	slices.Sort(liste)
	got, datei := strings.Join(liste, "\n")+"\n", "testdata/routen.golden"
	if os.Getenv("UPDATE_GOLDEN") != "" {
		os.MkdirAll("testdata", 0o755)
		os.WriteFile(datei, []byte(got), 0o644)
	}
	if want, _ := os.ReadFile(datei); got != string(want) {
		t.Errorf("%s differs, UPDATE_GOLDEN=1 writes it:\n%s", datei, got)
	}
}

// A route mounted anywhere but in handler would have no guard and no line in the list.
func TestRoutenNurAnEinerStelle(t *testing.T) {
	dateien, _ := filepath.Glob("*.go")
	n := 0
	for _, f := range dateien {
		if b, _ := os.ReadFile(f); !strings.HasSuffix(f, "_test.go") {
			n += len(regexp.MustCompile(`\.Handle(Func)?\(`).FindAll(b, -1))
		}
	}
	if n != 1 {
		t.Errorf("%d places mount routes, want 1 (handler)", n)
	}
}

// A small file that unpacks to a huge picture is refused by its size, before it is unpacked: a map's and an upload's.
func TestRiesigesBildWirdNichtAusgepackt(t *testing.T) {
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewPaletted(image.Rect(0, 0, 12000, 6000), color.Palette{color.Black, color.White})); err != nil {
		t.Fatal(err)
	}
	svg := `<svg viewBox="0 0 10 10"><image x="0" y="0" width="10" height="10" href="data:image/png;base64,` + base64.StdEncoding.EncodeToString(b.Bytes()) + `"/></svg>`
	for typ, bild := range map[string][]byte{"image/png": b.Bytes(), "image/svg+xml": []byte(svg)} {
		if _, _, _, err := bildLesen(bild, typ); err == nil || !strings.Contains(err.Error(), "12000×6000") {
			t.Errorf("a map as %s: %v", typ, err)
		}
	}
	if _, _, _, err := bildNeu(b.Bytes(), 0); err == nil {
		t.Error("an upload of 72 million pixels was taken")
	}
}
