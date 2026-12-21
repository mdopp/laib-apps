package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const geheim = "s3cret"

func get(t *testing.T, h http.Handler, path string, headers map[string]string) (int, string, http.Header) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.URL.Path, req.URL.RawQuery, _ = strings.Cut(path, "?") // as sent, also with ../ in it
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	body, _ := io.ReadAll(rec.Body)
	return rec.Code, string(body), rec.Header()
}

var viaCaddy = map[string]string{proxyHeader: geheim, "Remote-User": "anna"}

func TestHealth(t *testing.T) {
	if code, body, _ := get(t, handler(geheim, "", homes{}), "/healthz", nil); code != 200 || strings.TrimSpace(body) != "ok" {
		t.Fatalf("healthz: %d %q", code, body)
	}
}

// Ablauf A-25: with the plan there, the page and the plan
func TestPageAndPlan(t *testing.T) {
	h := handler(geheim, "demo/haus.json", homes{})
	code, body, _ := get(t, h, "/", viaCaddy)
	if code != 200 || !strings.Contains(body, `<script type="module" src="rundgang.js">`) {
		t.Fatalf("page: %d %q", code, body)
	}
	code, body, hdr := get(t, h, "/haus.json", viaCaddy)
	want, _ := os.ReadFile("demo/haus.json")
	if code != 200 || body != string(want) || hdr.Get("Content-Type") != "application/json" {
		t.Fatalf("haus.json: %d %s %q", code, hdr.Get("Content-Type"), body[:min(80, len(body))])
	}
	for _, f := range []string{"/rundgang.js", "/three.min.js", "/gestaltung.css"} {
		if code, body, _ := get(t, h, f, viaCaddy); code != 200 || len(body) < 100 {
			t.Errorf("%s: %d, %d bytes", f, code, len(body))
		}
	}
}

// Ablauf A-28: no plan yet, a plain German page; a broken one says so too
func TestNoPlanYet(t *testing.T) {
	for _, pfad := range []string{"", filepath.Join(t.TempDir(), "fehlt.json")} {
		h := handler(geheim, pfad, homes{})
		for _, p := range []string{"/", "/haus.json"} {
			code, body, _ := get(t, h, p, viaCaddy)
			if code != 404 || !strings.Contains(body, "Noch kein Haus hinterlegt") {
				t.Errorf("%q %s: %d %q", pfad, p, code, body)
			}
		}
	}
	kaputt := filepath.Join(t.TempDir(), "haus.json")
	for _, inhalt := range []string{"{nicht json", `{"geschosse": []}`, `[1,2]`} {
		os.WriteFile(kaputt, []byte(inhalt), 0o600)
		code, body, _ := get(t, handler(geheim, kaputt, homes{}), "/", viaCaddy)
		if code != 500 || !strings.Contains(body, "Der Hausplan ist nicht lesbar") || strings.Contains(body, "nicht json") {
			t.Errorf("%q: %d %q", inhalt, code, body)
		}
	}
}

// Ablauf A-29: only through the box's login
func TestOnlyThroughTheLogin(t *testing.T) {
	for _, sec := range []string{geheim, ""} {
		h := handler(sec, "demo/haus.json", homes{})
		for _, p := range []string{"/", "/haus.json", "/rundgang.js", "/three.min.js", "/gestaltung.css", "/geraete.json", "/foto/wohnzimmer/x"} {
			for _, hdr := range []map[string]string{nil, {"Remote-User": "mallory"}, {proxyHeader: "falsch"}, {proxyHeader: ""}} {
				if code, body, _ := get(t, h, p, hdr); code != 403 || strings.Contains(body, "geschosse") {
					t.Errorf("secret %q %s %v: %d", sec, p, hdr, code)
				}
			}
		}
	}
}

// The plan's path comes from the box, never from the request: nothing else is served
func TestNoPathEscape(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "haus.json"), []byte(`{"geschosse":[{"id":"eg"}]}`), 0o600)
	os.WriteFile(filepath.Join(dir, "geheim.txt"), []byte("GEHEIM"), 0o600)
	h := handler(geheim, filepath.Join(dir, "haus.json"), homes{})
	for _, p := range []string{"/geheim.txt", "/../geheim.txt", "/haus.json/../geheim.txt", "/%2e%2e/geheim.txt", "/web/index.html",
		"/main.go", "/demo/haus.json", "/../../etc/passwd", "/rundgang.js/..%2fmain.go", "/three.min.js/"} {
		code, body, _ := get(t, h, p, viaCaddy)
		if strings.Contains(body, "GEHEIM") || strings.Contains(body, "package main") || strings.Contains(body, "root:") {
			t.Errorf("%s: %d leaked %q", p, code, body[:min(60, len(body))])
		}
		if code == 200 && !strings.HasPrefix(p, "/haus.json") {
			t.Errorf("%s: 200, want no file", p)
		}
	}
}
