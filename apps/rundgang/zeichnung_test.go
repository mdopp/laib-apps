package main

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// eineZeichnung is a small, valid list of the Erdgeschoss as the page sends it (web/zeichnung.js zeichnungJson)
func eineZeichnung() map[string]any {
	q := []any{[]any{0, 0}, []any{4, 0}, []any{4, 3}, []any{0, 3}}
	return map[string]any{
		"etage": "erdgeschoss", "ha_etage": "erdgeschoss", "name": "Erdgeschoss", "rahmen": []any{-0.5, -0.5, 8.5, 9.5},
		"raeume":  []any{map[string]any{"umriss": q, "art": "raum", "name": "Wohnzimmer", "area": "wohnzimmer", "etikett": []any{2, 1.5}}},
		"treppen": []any{map[string]any{"umriss": q, "etikett": nil}},
		"waende":  []any{map[string]any{"a": []any{0, 0}, "b": []any{4, 0}, "d": 0.24}},
		"moebel":  []any{map[string]any{"umriss": q}},
		"geraete": []any{map[string]any{"entity": "light.stehlampe", "art": "licht", "x": 4.6, "y": 2, "ax": 4.5, "ay": 2}},
		"hash":    strings.Repeat("ab", 32),
	}
}

func jsonVon(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// Ablauf A-85: ein Admin schickt die Zeichnung eines Geschosses, der Rundgang prüft sie streng und behält sie (ganz
// oder gar nicht) unter zeichnungen/<geschoss>.json; ein Familienmitglied darf es nicht, ein falsches Teil wird
// abgelehnt und lässt die behaltene stehen; geraete.json sagt einer Admin-Seite die Prüfsummen.
func TestZeichnungSpeichern(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	h, ab := mitAblage(t, &saugerHomes{aktiv: "EG"}, haus, &jetzt)
	pfad := filepath.Join(filepath.Dir(haus), "zeichnungen", "erdgeschoss.json")
	gut := jsonVon(t, eineZeichnung())

	if code, j := senden(t, h, "POST", "/zeichnung/erdgeschoss", gut, viaCaddy); code != 403 || !strings.Contains(j["satz"].(string), "Admins") {
		t.Errorf("a family member: %d %v", code, j)
	}
	if code, _ := senden(t, h, "POST", "/zeichnung/erdgeschoss", gut, map[string]string{"Remote-Groups": "admins"}); code != 403 {
		t.Errorf("without the login: %d", code)
	}
	if code, _ := senden(t, h, "POST", "/zeichnung/dachboden", gut, alsAdmin); code != 404 {
		t.Errorf("a floor the plan has not: %d", code)
	}
	if _, err := os.Stat(pfad); !os.IsNotExist(err) {
		t.Fatalf("kept before an admin sent it: %v", err)
	}
	zeilen := protokoll(t, func() {
		if code, j := senden(t, h, "POST", "/zeichnung/erdgeschoss", gut, alsAdmin); code != 200 || j["hash"] != strings.Repeat("ab", 32) {
			t.Errorf("an admin: %d %v", code, j)
		}
	})
	if z := ereignisse(zeilen, "zeichnung"); len(z) != 1 || z[0]["etage"] != "erdgeschoss" || z[0]["geraete"] != 1.0 {
		t.Errorf("logged: %v", zeilen)
	}
	kept, err := os.ReadFile(pfad)
	if err != nil || string(kept) != string(gut) {
		t.Fatalf("kept as sent: %v\n%s\n%s", err, kept, gut)
	}

	// strict: each wrong part refuses the whole list, and the one kept stays
	viele := func(n int, v any) []any {
		s := make([]any, n)
		for i := range s {
			s[i] = v
		}
		return s
	}
	q := []any{[]any{0, 0}, []any{1, 0}, []any{1, 1}}
	for name, aendern := range map[string]func(z map[string]any){
		"another floor":    func(z map[string]any) { z["etage"] = "keller" },
		"an unknown field": func(z map[string]any) { z["farbe"] = "rot" },
		"far away":         func(z map[string]any) { z["rahmen"] = []any{0, 0, 1001, 1} },
		"a long name":      func(z map[string]any) { z["name"] = strings.Repeat("ä", 81) },
		"a room's kind":    func(z map[string]any) { z["raeume"].([]any)[0].(map[string]any)["art"] = "garten" },
		"a room's area":    func(z map[string]any) { z["raeume"].([]any)[0].(map[string]any)["area"] = "Wohn Zimmer" },
		"two points":       func(z map[string]any) { z["moebel"] = []any{map[string]any{"umriss": q[:2]}} },
		"201 points":       func(z map[string]any) { z["moebel"] = []any{map[string]any{"umriss": viele(201, []any{1, 1})}} },
		"401 rooms": func(z map[string]any) {
			z["raeume"] = viele(401, map[string]any{"umriss": q, "art": "zu", "name": "", "area": "", "etikett": nil})
		},
		"2001 wall pieces": func(z map[string]any) {
			z["waende"] = viele(2001, map[string]any{"a": []any{0, 0}, "b": []any{1, 0}, "d": 0.1})
		},
		"2001 things": func(z map[string]any) { z["moebel"] = viele(2001, map[string]any{"umriss": q}) },
		"501 devices": func(z map[string]any) {
			z["geraete"] = viele(501, map[string]any{"entity": "light.a", "art": "licht", "x": 0, "y": 0, "ax": 0, "ay": 0})
		},
		"an entity":          func(z map[string]any) { z["geraete"].([]any)[0].(map[string]any)["entity"] = "Licht" },
		"a device's kind":    func(z map[string]any) { z["geraete"].([]any)[0].(map[string]any)["art"] = "kaffee" },
		"a wall's thickness": func(z map[string]any) { z["waende"].([]any)[0].(map[string]any)["d"] = -1 },
		"a label off":        func(z map[string]any) { z["treppen"].([]any)[0].(map[string]any)["etikett"] = []any{0, -1e6} },
		"no hash":            func(z map[string]any) { z["hash"] = "x" },
		"no number":          func(z map[string]any) { z["rahmen"] = []any{0, 0, "a", 1} },
	} {
		z := eineZeichnung()
		aendern(z)
		if code, j := senden(t, h, "POST", "/zeichnung/erdgeschoss", jsonVon(t, z), alsAdmin); code != 400 || !strings.HasPrefix(j["satz"].(string), "Die Zeichnung wurde nicht gespeichert") {
			t.Errorf("%s: %d %v", name, code, j)
		}
	}
	if code, _ := senden(t, h, "POST", "/zeichnung/erdgeschoss", append(gut, gut...), alsAdmin); code != 400 {
		t.Errorf("two lists: %d", code)
	}
	if b, _ := os.ReadFile(pfad); string(b) != string(gut) {
		t.Errorf("a refused list changed the kept one: %s", b)
	}
	if es, _ := os.ReadDir(filepath.Dir(pfad)); len(es) != 1 {
		t.Errorf("left beside it: %v", es)
	}

	// an admin's geraete.json says the kept lists' hashes; a family member's says nothing of them
	_, body, _ := get(t, h, "/geraete.json", alsAdmin)
	var a struct {
		Zeichnungen map[string]string `json:"zeichnungen"`
	}
	if json.Unmarshal([]byte(body), &a) != nil || a.Zeichnungen["erdgeschoss"] != strings.Repeat("ab", 32) || len(a.Zeichnungen) != 1 {
		t.Errorf("an admin's geraete.json: %.300s", body)
	}
	if _, body, _ := get(t, h, "/geraete.json", viaCaddy); strings.Contains(body, "zeichnungen") {
		t.Errorf("a family member's geraete.json: %.300s", body)
	}

	// Ablauf A-86: Homes' Hauskarte carries the kept list on its floor, as kept
	_, body, _ = get(t, h, "/intern/hauskarte.json", map[string]string{"Authorization": "Bearer k"})
	var hk struct {
		Etagen []hkEtage
	}
	if json.Unmarshal([]byte(body), &hk) != nil || len(hk.Etagen) != 3 || string(hk.Etagen[1].Zeichnung) != string(gut) || hk.Etagen[0].Zeichnung != nil {
		t.Errorf("the Hauskarte: %.400s", body)
	}
	_ = ab
}

// Ablauf A-86: when Homes does not answer, the Hauskarte still has the plan's floors whose kept list names its HA
// floor, bottom up
func TestHauskarteOhneHomesNachZeichnung(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	h, ab := mitAblage(t, &saugerHomes{aktiv: "EG"}, haus, &jetzt)
	for _, g := range []string{"1_og", "keller"} {
		z := eineZeichnung()
		z["etage"], z["ha_etage"] = g, "ha_"+g
		if code, j := senden(t, h, "POST", "/zeichnung/"+g, jsonVon(t, z), alsAdmin); code != 200 {
			t.Fatalf("%s: %d %v", g, code, j)
		}
	}
	ab.haus = func() ([]byte, error) { return nil, os.ErrDeadlineExceeded }
	_, body, _ := get(t, h, "/intern/hauskarte.json", map[string]string{"Authorization": "Bearer k"})
	var hk struct {
		Etagen []hkEtage
	}
	if json.Unmarshal([]byte(body), &hk) != nil || len(hk.Etagen) != 2 || hk.Etagen[0].ID != "ha_keller" || hk.Etagen[0].Name != "Keller" ||
		hk.Etagen[1].ID != "ha_1_og" || hk.Etagen[1].Name != "1 OG" || hk.Etagen[1].Zeichnung == nil {
		t.Errorf("without Homes: %.400s", body)
	}
}

// Ablauf A-86: a laid map's lage is its fractions → metres, the same as the places' way there and back (anteil)
func TestKartenLageHinUndZurueck(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	f := &saugerHomes{aktiv: "EG", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	_, ab := mitAblage(t, f, haus, &jetzt)
	ab.abgleichen()
	l := ab.lage(modellVon(t, ab), etagenPaar{em: map[string]any{"id": "erdgeschoss"}, g: demoMitKarte(t, ab.p)})
	if l == nil {
		t.Fatal("the Erdgeschoss' map is not laid")
	}
	b := l.bruch()
	for _, p := range [][2]float64{{0, 0}, {1, 1}, {0.4375, 0.4}, {0.1, 0.9}, {0.73, 0.21}} {
		x, y := b.an(p)
		if ix, iy := l.inM(p[0], p[1]); !nahe(ix, x, 1e-9) || !nahe(iy, y, 1e-9) {
			t.Errorf("%v: lage (%v, %v), inM (%v, %v)", p, x, y, ix, iy)
		}
		if fx, fy, ok := l.anteil(x, y); !ok || !nahe(fx, p[0], 1e-4) || !nahe(fy, p[1], 1e-4) {
			t.Errorf("%v: back %v %v %v", p, fx, fy, ok)
		}
	}
	if _, _, ok := l.anteil(b.an([2]float64{1.5, 0.5})); ok || math.IsNaN(b[0]) {
		t.Error("off the picture is not on it")
	}
}
