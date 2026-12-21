package main

import (
	"encoding/json"
	"slices"
)

// Robert's Wi-Fi on a floor (owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim Haus begehen
// sieht.“). Homes relays each robot's measurement of every map in sauger.json (from bumper-wlan, one per map: the map's
// id and name and three lists of rectangles in the map's viewBox; kartenablage.go wlanAuf picks those of the floor's
// maps); the Rundgang has no key of its own to the robot. A floor shows only the measurement of the map haus.json lays
// on it, never another floor's (2026-12-21: Robert measured the 1 OG, then the EG):
// the rectangles go into the picture's pixels, and the page lays them with the same pixels → metres as the layer
// „Roberts Karte“. Anything else says why on the floor (`wlan_grund`), and nothing is drawn; the page logs what it got
// (`geraete` {wlan, wlanGrund}). A floor's `wlan` in Homes' answer is never read.

// saugerWLAN is one measurement as sauger.json relays it
type saugerWLAN struct {
	Karte    string                  `json:"karte"`
	Name     string                  `json:"name"`
	Gemessen string                  `json:"gemessen"`
	Stufen   map[string][][4]float64 `json:"stufen"`
}

const (
	wlanAndereKarte = "andere_karte" // the measurement is of a map that does not lie on this floor
	wlanKeineKarte  = "keine_karte"  // the floor has no laid map to put it on
)

var wlanStufen = []string{"gut", "mittel", "schwach"}

// wlanSetzen puts the measurement of the floor's laid map among alle (sauger.json's of the floor's maps) on floor em as
// the page draws it ({gemessen, stufen in the picture's pixels, px_zu_m, w, h}), or none and says why in `wlan_grund`;
// what Homes sent there is dropped
func wlanSetzen(em map[string]any, alle []map[string]any, ks *kartenStand) {
	delete(em, "wlan")
	var hws []saugerWLAN
	for _, roh := range alle {
		var hw saugerWLAN
		if b, _ := json.Marshal(roh); json.Unmarshal(b, &hw) == nil && hw.Karte != "" {
			hws = append(hws, hw)
		}
	}
	if len(hws) == 0 {
		return
	}
	lage := ks.ebene("")
	if ks == nil || ks.k == nil || lage == nil {
		em["wlan_grund"] = wlanKeineKarte
		return
	}
	i := slices.IndexFunc(hws, func(hw saugerWLAN) bool {
		return slices.Contains(ks.k.namen, hw.Karte) || hw.Name != "" && slices.Contains(ks.k.namen, hw.Name)
	})
	if i < 0 {
		em["wlan_grund"] = wlanAndereKarte
		return
	}
	hw := hws[i]
	k := ks.k
	sx, sy := float64(k.w)/k.platz[2], float64(k.h)/k.platz[3]
	stufen := map[string][][4]float64{}
	for _, s := range wlanStufen {
		px := [][4]float64{}
		for _, r := range hw.Stufen[s] {
			px = append(px, [4]float64{rund((r[0] - k.platz[0]) * sx), rund((r[1] - k.platz[1]) * sy), rund(r[2] * sx), rund(r[3] * sy)})
		}
		stufen[s] = px
	}
	em["wlan"] = map[string]any{"gemessen": hw.Gemessen, "stufen": stufen, "px_zu_m": lage["px_zu_m"], "w": k.w, "h": k.h, "karte": hw.Karte}
}
