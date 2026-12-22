package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeHomes is Homes' /intern/rundgang as the Rundgang asks it: it wants the bearer, and says what it was asked.
func fakeHomes(t *testing.T, token string) (*httptest.Server, *[]string) {
	t.Helper()
	var gefragt []string
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gefragt = append(gefragt, r.Method+" "+r.URL.String()+" "+string(b))
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Header.Get("Authorization") != "Bearer "+token:
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, `{"etagen":[{"id":"erdgeschoss","geraete":[{"id":"light.stehlampe","an":true}]}]}`)
		case strings.Contains(string(b), "cover.garage"):
			w.WriteHeader(403)
			io.WriteString(w, `{"satz":"Tore und Türen schaltest du in Homes, dort fragt es vorher nach."}`)
		case r.URL.Path == "/intern/rundgang/schalten":
			io.WriteString(w, `{"satz":"Stehlampe: aus","geraet":{"id":"light.stehlampe","an":false}}`)
		case strings.HasPrefix(r.URL.Path, "/intern/rundgang/foto/"): // an old Homes' photo door: never asked
			w.Header().Set("Content-Type", "image/jpeg")
			io.WriteString(w, "JPEG")
		}
	}))
	t.Cleanup(s.Close)
	return s, &gefragt
}

func post(t *testing.T, h http.Handler, path, body string, headers map[string]string) (int, string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Sec-Fetch-Site", "same-origin") // the Rundgang's own page
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code, rec.Body.String()
}

// Ablauf A-30, A-31: the devices come from Homes with the Rundgang's key, a room's photos are the Rundgang's own
// (Homes is never asked for one); a tap is switched for the person the login named, never for one the page names;
// Homes' sentence comes back.
func TestHomesDevicesAndSwitch(t *testing.T) {
	s, gefragt := fakeHomes(t, "k")
	bild := &bilder{dir: t.TempDir()}
	if _, err := bild.fotoNeu("wohnzimmer", "20261219-120000-abcdef", einBild(t, 600, 400, false)); err != nil {
		t.Fatal(err)
	}
	h := handler(geheim, "demo/haus.json", homes{url: s.URL, token: "k", c: s.Client(), bild: bild})
	if code, body, _ := get(t, h, "/geraete.json", viaCaddy); code != 200 || !strings.Contains(body, `"light.stehlampe"`) {
		t.Fatalf("geraete.json: %d %s", code, body)
	}
	code, body := post(t, h, "/schalten", `{"geraet":"light.stehlampe","person":"mallory"}`, viaCaddy)
	if code != 200 || !strings.Contains(body, `"an":false`) {
		t.Fatalf("schalten: %d %s", code, body)
	}
	var q map[string]string
	json.Unmarshal([]byte((*gefragt)[1][strings.Index((*gefragt)[1], "{"):]), &q)
	if q["person"] != "anna" || q["geraet"] != "light.stehlampe" || len(q) != 2 {
		t.Errorf("what Homes was asked: %v", *gefragt)
	}
	if code, body := post(t, h, "/schalten", `{"geraet":"cover.garage"}`, viaCaddy); code != 403 || !strings.Contains(body, "Tore und Türen") {
		t.Errorf("refusal: %d %s", code, body)
	}
	for _, b := range []string{`{"geraet":"../../intern/x"}`, `kaputt`, `{"geraet":"light.a?x=1"}`} {
		if code, _ := post(t, h, "/schalten", b, viaCaddy); code != 400 {
			t.Errorf("%s: %d", b, code)
		}
	}
	vorher := len(*gefragt)
	if code, body, hdr := get(t, h, "/foto/wohnzimmer/20261219-120000-abcdef", viaCaddy); code != 200 || !strings.HasPrefix(body, "\xff\xd8") || hdr.Get("Content-Type") != "image/jpeg" {
		t.Errorf("foto: %d %.10q", code, body)
	}
	if code, body, _ := get(t, h, "/foto/wohnzimmer/20261219-120000-abcdef?klein=1", viaCaddy); code != 200 || !strings.HasPrefix(body, "\xff\xd8") {
		t.Errorf("thumbnail: %d", code)
	}
	for _, p := range []string{"/foto/..%2f..%2fintern/x", "/foto/wohnzimmer/a.b", "/foto/Wohnzimmer/x", "/foto/wohnzimmer/nur-bei-homes"} {
		if code, _, _ := get(t, h, p, viaCaddy); code == 200 {
			t.Errorf("%s: 200", p)
		}
	}
	if len(*gefragt) != vorher {
		t.Errorf("Homes asked for a photo: %v", (*gefragt)[vorher:])
	}
}

// Ablauf A-89: the sheet's brightness, colour, blind and robot buttons reach Homes as its `tun` with `wert`, for the
// person the login named; an unknown tun or a wert that does not fit it never leaves the Rundgang (400); Homes'
// refusal comes back as it said it
func TestHomesTun(t *testing.T) {
	s, gefragt := fakeHomes(t, "k")
	h := handler(geheim, "demo/haus.json", homes{url: s.URL, token: "k", c: s.Client()})
	gut := map[string]string{
		`{"geraet":"light.stehlampe","tun":"hell","wert":40}`:            `{"geraet":"light.stehlampe","person":"anna","tun":"hell","wert":40}`,
		`{"geraet":"light.stehlampe","tun":"hell","wert":0}`:             `{"geraet":"light.stehlampe","person":"anna","tun":"hell","wert":0}`,
		`{"geraet":"light.stehlampe","tun":"farbe","wert":"warm"}`:       `{"geraet":"light.stehlampe","person":"anna","tun":"farbe","wert":"warm"}`,
		`{"geraet":"cover.wohnzimmer","tun":"position","wert":100}`:      `{"geraet":"cover.wohnzimmer","person":"anna","tun":"position","wert":100}`,
		`{"geraet":"cover.wohnzimmer","tun":"stopp"}`:                    `{"geraet":"cover.wohnzimmer","person":"anna","tun":"stopp"}`,
		`{"geraet":"vacuum.robert","tun":"saugen","wert":null}`:          `{"geraet":"vacuum.robert","person":"anna","tun":"saugen"}`,
		`{"geraet":"vacuum.robert","tun":"hier_saugen","wert":"kueche"}`: `{"geraet":"vacuum.robert","person":"anna","tun":"hier_saugen","wert":"kueche"}`,
		`{"geraet":"vacuum.robert","tun":"station","person":"mallory"}`:  `{"geraet":"vacuum.robert","person":"anna","tun":"station"}`,
	}
	for rein, raus := range gut {
		vorher := len(*gefragt)
		if code, body := post(t, h, "/schalten", rein, viaCaddy); code != 200 {
			t.Errorf("%s: %d %s", rein, code, body)
			continue
		}
		var a, b map[string]any
		json.Unmarshal([]byte((*gefragt)[vorher][strings.Index((*gefragt)[vorher], "{"):]), &a)
		json.Unmarshal([]byte(raus), &b)
		if ja, _ := json.Marshal(a); string(ja) != func() string { x, _ := json.Marshal(b); return string(x) }() {
			t.Errorf("%s: Homes got %s, want %s", rein, ja, raus)
		}
	}
	for _, rein := range []string{`{"geraet":"light.stehlampe","tun":"explodieren"}`, `{"geraet":"light.stehlampe","tun":"hell","wert":101}`,
		`{"geraet":"light.stehlampe","tun":"hell","wert":-1}`, `{"geraet":"light.stehlampe","tun":"hell","wert":"50"}`, `{"geraet":"light.stehlampe","tun":"hell"}`,
		`{"geraet":"light.stehlampe","tun":"farbe","wert":"../x"}`, `{"geraet":"cover.wohnzimmer","tun":"auf","wert":5}`, `{"geraet":"vacuum.robert","tun":"hier_saugen","wert":12}`} {
		vorher := len(*gefragt)
		if code, body := post(t, h, "/schalten", rein, viaCaddy); code != 400 || !strings.Contains(body, "satz") {
			t.Errorf("%s: %d %s", rein, code, body)
		}
		if len(*gefragt) != vorher {
			t.Errorf("%s reached Homes", rein)
		}
	}
	if code, body := post(t, h, "/schalten", `{"geraet":"cover.garage","tun":"auf"}`, viaCaddy); code != 403 || !strings.Contains(body, "Tore und Türen") {
		t.Errorf("refusal: %d %s", code, body)
	}
}

// Ablauf A-32: Homes away, its key wrong, or none set: the walk goes on, the devices say why not
func TestHomesAway(t *testing.T) {
	s, _ := fakeHomes(t, "k")
	weg := httptest.NewServer(http.NotFoundHandler())
	weg.Close()
	for name, hs := range map[string]homes{"down": {url: weg.URL, token: "k", c: http.DefaultClient}, "wrong key": {url: s.URL, token: "falsch", c: s.Client()}, "none": {}} {
		h := handler(geheim, "demo/haus.json", hs)
		if code, body, _ := get(t, h, "/haus.json", viaCaddy); code != 200 || !strings.Contains(body, "geschosse") {
			t.Errorf("%s: the plan %d", name, code)
		}
		if code, body, _ := get(t, h, "/geraete.json", viaCaddy); code != 503 || !strings.Contains(body, "Geräte gerade nicht erreichbar") {
			t.Errorf("%s: geraete %d %s", name, code, body)
		}
		if code, body := post(t, h, "/schalten", `{"geraet":"light.stehlampe"}`, viaCaddy); code != 503 || !strings.Contains(body, "Geräte gerade nicht erreichbar") {
			t.Errorf("%s: schalten %d %s", name, code, body)
		}
	}
}
