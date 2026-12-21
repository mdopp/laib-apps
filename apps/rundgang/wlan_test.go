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
	em := map[string]any{"wlan": messung}
	wlanSetzen(em, ks)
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
	em = map[string]any{"wlan": messung}
	wlanSetzen(em, &kartenStand{k: &halb})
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
		em := map[string]any{"wlan": m}
		wlanSetzen(em, fall.ks)
		if em["wlan"] != nil || em["wlan_grund"] != fall.grund {
			t.Errorf("%s: %v", name, em)
		}
	}
	em = map[string]any{}
	if wlanSetzen(em, ks); len(em) != 0 {
		t.Errorf("Homes sent none: %v", em)
	}
}

// Ablauf A-62: Homes gibt dem Geschoss die WLAN-Messung seiner Karte; jeder in der Familie bekommt sie mit der Ebene
// „Roberts Karte“, in deren Pixeln; ist die Messung von einer anderen Karte, kommt nur der Grund.
func TestWLANImRundgang(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	frage := func(wlan string) ebenenAntwort {
		hs := homes{url: homesMitKarten(t, demoHomesKarte+`,"wlan":`+wlan, nil).URL, token: "k", c: http.DefaultClient}
		hs.platz = &platzer{haus: haus, eigen: &eigene{}, karteHole: hs.karte}
		code, body, _ := get(t, handler(geheim, haus, hs), "/geraete.json", viaCaddy)
		var a ebenenAntwort
		if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
			t.Fatalf("%d %s", code, body)
		}
		return a
	}
	eg := frage(`{"karte":"4547","gemessen":"2026-12-19T11:23:02Z","stufen":{"gut":[[10,20,5,5]],"schwach":[[40,30,2,2]]}}`).Etagen[0]
	if eg.WLAN == nil || eg.WLANGrund != "" || eg.RobertsKarte == nil {
		t.Fatalf("shown to a family member: %+v", eg)
	}
	st, _ := json.Marshal(eg.WLAN["stufen"])
	if string(st) != `{"gut":[[10,20,5,5]],"mittel":[],"schwach":[[40,30,2,2]]}` || !slices.Equal(toF(eg.WLAN["px_zu_m"]), toF(eg.RobertsKarte["px_zu_m"])) {
		t.Errorf("in the map's pixels, laid as the layer: %s %v %v", st, eg.WLAN["px_zu_m"], eg.RobertsKarte["px_zu_m"])
	}
	// by the map's name too (Homes' bumper names a map by its mid)
	if eg := frage(`{"karte":"EG","gemessen":"x","stufen":{"gut":[[1,1,1,1]]}}`).Etagen[0]; eg.WLAN == nil {
		t.Errorf("by its name: %+v", eg)
	}
	if eg := frage(`{"karte":"2222","gemessen":"x","stufen":{"gut":[[1,1,1,1]]}}`).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != wlanAndereKarte {
		t.Errorf("another map: %+v", eg)
	}
	if eg := frage(`null`).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != "" {
		t.Errorf("none: %+v", eg)
	}
}

// Ablauf A-62: a floor Homes laid itself (its Hauskarte's alignment of the plan photo) names its map; the Wi-Fi of that
// map lies on it, an older Homes that names none gets the reason, never a guess
func TestWLANAufHomesLage(t *testing.T) {
	frage := func(karte string) ebenenAntwort {
		lage := `,"grundriss_px":[800,800],"karte":{"typ":"image/svg+xml","stand":"2026-12-19T09:00:00Z","s":1,"w":1.5707963,"x":0.9375,"y":0,"seite":0.9375` + karte + `}`
		hs := homes{url: homesMitKarten(t, demoHomesKarte+lage+`,"wlan":{"karte":"EG","gemessen":"x","stufen":{"gut":[[1,1,1,1]]}}`, nil).URL, token: "k", c: http.DefaultClient}
		hs.platz = &platzer{haus: "demo/haus.json", eigen: &eigene{}, karteHole: hs.karte}
		code, body, _ := get(t, handler(geheim, "demo/haus.json", hs), "/geraete.json", viaCaddy)
		var a ebenenAntwort
		if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
			t.Fatalf("%d %s", code, body)
		}
		return a
	}
	if eg := frage(`,"karte":"EG"`).Etagen[0]; eg.WLAN == nil || eg.RobertsKarte == nil {
		t.Errorf("Homes' alignment names the map: %+v", eg)
	}
	if eg := frage(``).Etagen[0]; eg.WLAN != nil || eg.WLANGrund != wlanAndereKarte {
		t.Errorf("an older Homes names none: %+v", eg)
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
