package main

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

// Ablauf A-62: die Rechtecke der Messung liegen in der viewBox der Karte; das Bild darin beginnt bei platz. Sie kommen
// in die Pixel des Bildes, nur auf der Karte, die auf dem Geschoss liegt; sonst sagt das Geschoss warum.
func TestWLANInDenPixelnDerKarte(t *testing.T) {
	ks := &kartenStand{stand: "s", k: &karte{w: 152, h: 224, vb: [4]float64{-69, -102, 152, 224}, platz: [4]float64{-69, -102, 152, 224},
		namen: []string{"31313131", "1111"}, zuPx: affin{20, 0, 10, 0, -20, 200}}}
	messung := map[string]any{"karte": "1111", "gemessen": "2026-12-19T11:23:02Z",
		"stufen": map[string]any{"gut": [][4]float64{{-69, -102, 2, 2}}, "mittel": [][4]float64{{0, 0, 1, 1}}}}
	em := map[string]any{}
	wlanSetzen(em, []map[string]any{messung}, ks)
	w, _ := em["wlan"].(map[string]any)
	if w == nil || em["wlan_grund"] != nil {
		t.Fatalf("not shown: %v", em)
	}
	st := w["stufen"].(map[string][][4]float64)
	if st["gut"][0] != [4]float64{0, 0, 2, 2} || st["mittel"][0] != [4]float64{69, 102, 1, 1} || len(st["schwach"]) != 0 {
		t.Errorf("in the picture's pixels: %v", st)
	}
	if w["w"] != 152 || w["h"] != 224 || w["gemessen"] != "2026-12-19T11:23:02Z" || w["px_zu_m"] == nil {
		t.Errorf("its frame: %v", w)
	}

	// a picture whose PNG lies at half the viewBox's size: twice the pixels
	halb := *ks.k
	halb.platz = [4]float64{-69, -102, 76, 112}
	em = map[string]any{}
	wlanSetzen(em, []map[string]any{messung}, &kartenStand{k: &halb})
	if g := em["wlan"].(map[string]any)["stufen"].(map[string][][4]float64)["gut"][0]; g != [4]float64{0, 0, 4, 4} {
		t.Errorf("scaled: %v", g)
	}

	for name, fall := range map[string]struct {
		ks    *kartenStand
		karte string
		grund any
	}{
		"another map":     {ks, "2222", wlanAndereKarte},
		"no map laid":     {&kartenStand{}, "1111", wlanKeineKarte},
		"no floor's map":  {nil, "1111", wlanKeineKarte},
		"nothing from it": {ks, "", nil},
	} {
		m := map[string]any{"karte": fall.karte, "stufen": map[string]any{"gut": [][4]float64{{0, 0, 1, 1}}}}
		em := map[string]any{}
		wlanSetzen(em, []map[string]any{m}, fall.ks)
		if em["wlan"] != nil || em["wlan_grund"] != fall.grund {
			t.Errorf("%s: %v", name, em)
		}
	}
	em = map[string]any{"wlan": messung} // what Homes' answer names itself is dropped
	if wlanSetzen(em, nil, ks); len(em) != 0 {
		t.Errorf("no measurement: %v", em)
	}
}

// Ablauf A-62: Homes gibt in sauger.json Roberts letzte WLAN-Messung weiter; liegt ihre Karte auf dem Geschoss und ist
// es die gelegte, bekommt jeder in der Familie sie mit der Ebene „Roberts Karte“, in deren Pixeln (auch nach dem Namen
// der Karte); ist die Messung von einer anderen Karte des Geschosses, kommt nur der Grund; was Homes' Haus selbst als
// WLAN nennt, zählt nie.
func TestWLANImRundgang(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	frage := func(wlan map[string]any) ebenenAntwort {
		hs := homes{url: homesNurHaus(t, nil).URL, token: "k", c: http.DefaultClient}
		ab := demoAblage(t, t.TempDir(), "EG", "Neu")
		ab.letzte = []saugerHA{{ID: "vacuum.robert", WLAN: wlan}} // a Homes of before: the newest alone
		hs.platz = &platzer{haus: haus, eigen: &eigene{}, ablage: ab}
		code, body, _ := get(t, handler(geheim, haus, hs), "/geraete.json", viaCaddy)
		var a ebenenAntwort
		if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
			t.Fatalf("%d %s", code, body)
		}
		return a
	}
	messung := func(karte string) map[string]any {
		var m map[string]any
		json.Unmarshal([]byte(`{"karte":"`+karte+`","gemessen":"2026-12-19T11:23:02Z","stufen":{"gut":[[10,20,5,5]],"schwach":[[40,30,2,2]]}}`), &m)
		return m
	}
	eg := frage(messung("EG")).Etagen[0]
	if eg.WLAN == nil || eg.WLANGrund != "" || eg.RobertsKarte == nil {
		t.Fatalf("shown to a family member: %+v", eg)
	}
	st, _ := json.Marshal(eg.WLAN["stufen"])
	if string(st) != `{"gut":[[10,20,5,5]],"mittel":[],"schwach":[[40,30,2,2]]}` || !slices.Equal(toF(eg.WLAN["px_zu_m"]), toF(eg.RobertsKarte["px_zu_m"])) {
		t.Errorf("in the map's pixels, laid as the layer: %s %v %v", st, eg.WLAN["px_zu_m"], eg.RobertsKarte["px_zu_m"])
	}
	if eg := frage(messung("Neu")).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != wlanAndereKarte {
		t.Errorf("another map of the floor: %+v", eg)
	}
	if eg := frage(messung("Büro")).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != "" {
		t.Errorf("a map on no floor here: %+v", eg)
	}
	if eg := frage(nil).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != "" {
		t.Errorf("none (Homes' own wlan is not read): %+v", eg)
	}
}

func toF(v any) []float64 {
	xs, _ := v.([]any)
	f := []float64{}
	for _, x := range xs {
		n, _ := x.(float64)
		f = append(f, n)
	}
	return f
}

// Ablauf A-82: jede Karte hat ihre eigene Messung (bumper-wlan, homes#538: wlan_karten); ein Geschoss zeigt die
// Messung der Karte, die auf ihm liegt, gefunden nach ihrer Nummer oder ihrem Namen, nie die eines anderen
// Geschosses: hat Robert erst oben (1 OG) und dann unten (EG) gemessen, zeigt jedes Geschoss seine.
func TestWLANJeGeschoss(t *testing.T) {
	k := func(namen ...string) *kartenStand {
		return &kartenStand{stand: "s", k: &karte{w: 160, h: 150, vb: [4]float64{0, 0, 160, 150}, platz: [4]float64{0, 0, 160, 150}, namen: namen, zuPx: affin{20, 0, 10, 0, -20, 200}}}
	}
	messung := func(karte, name, gemessen string, gut float64) map[string]any {
		return map[string]any{"karte": karte, "name": name, "gemessen": gemessen, "stufen": map[string]any{"gut": [][4]float64{{gut, 0, 1, 1}}}}
	}
	unten := messung("27182818", "", "2026-12-21T15:44:00Z", 10)
	oben := messung("31415926", "1.OG", "2026-12-21T14:50:00Z", 20)
	alle := []map[string]any{unten, oben}
	for name, fall := range map[string]struct {
		ks       *kartenStand
		gemessen any
	}{
		"the EG, by the map's id":       {k("27182818"), "2026-12-21T15:44:00Z"},
		"the 1 OG, by the map's id":     {k("31415926"), "2026-12-21T14:50:00Z"},
		"the 1 OG, by the robot's name": {k("1.OG"), "2026-12-21T14:50:00Z"},
	} {
		em := map[string]any{}
		wlanSetzen(em, alle, fall.ks)
		w, _ := em["wlan"].(map[string]any)
		if w == nil || w["gemessen"] != fall.gemessen || em["wlan_grund"] != nil {
			t.Errorf("%s: %v", name, em)
		}
	}
	em := map[string]any{}
	if wlanSetzen(em, []map[string]any{unten}, k("31415926")); em["wlan"] != nil || em["wlan_grund"] != wlanAndereKarte {
		t.Errorf("the 1 OG never shows the EG's: %v", em)
	}

	// from sauger.json: each floor's maps get their own measurements, a Homes of before its newest alone
	ab := &kartenAblage{letzte: []saugerHA{{ID: "vacuum.robert", WLAN: unten, WLANKarten: alle}, {ID: "vacuum.fremd", WLANKarten: []map[string]any{messung("27182818", "", "x", 1)}}}}
	eg := []etagenKarte{{Sauger: "vacuum.robert", Name: "27182818"}}
	og := []etagenKarte{{Sauger: "vacuum.robert", Name: "1.OG"}, {Sauger: "vacuum.robert", Name: "Büro"}}
	if got := ab.wlanAuf(eg); len(got) != 1 || got[0]["gemessen"] != "2026-12-21T15:44:00Z" {
		t.Errorf("the EG's: %v", got)
	}
	if got := ab.wlanAuf(og); len(got) != 1 || got[0]["karte"] != "31415926" {
		t.Errorf("the 1 OG's, by its name: %v", got)
	}
	ab.letzte = []saugerHA{{ID: "vacuum.robert", WLAN: unten}}
	if got := ab.wlanAuf(og); len(got) != 0 {
		t.Errorf("a Homes of before: the newest is the EG's, nothing upstairs: %v", got)
	}
	if got := ab.wlanAuf(eg); len(got) != 1 {
		t.Errorf("a Homes of before: the newest on its floor: %v", got)
	}
}
