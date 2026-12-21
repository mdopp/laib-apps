package main

import (
	"encoding/json"
	"slices"
)

// Robert's Wi-Fi on a floor (owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim Haus begehen
// sieht.“). Homes hands each floor the newest measurement of the map that lies on it (its /intern/rundgang.json, from
// bumper-wlan: the map's id and three lists of rectangles in the map's viewBox); the Rundgang has no key of its own to
// the robot. It is shown only where the floor's map, as haus.json lays it, is that very map: the rectangles go into
// the picture's pixels, and the page lays them with the same pixels → metres as the layer „Roberts Karte“. Anything
// else says why on the floor (`wlan_grund`), and nothing is drawn; the page logs what it got (`geraete` {wlan, wlanGrund}).

// homesWLAN is one floor's measurement as Homes sends it
type homesWLAN struct {
	Karte    string                  `json:"karte"`
	Gemessen string                  `json:"gemessen"`
	Stufen   map[string][][4]float64 `json:"stufen"`
}

const (
	wlanAndereKarte = "andere_karte" // the measurement is of a map that does not lie on this floor
	wlanKeineKarte  = "keine_karte"  // the floor has no laid map to put it on
)

var wlanStufen = []string{"gut", "mittel", "schwach"}

// wlanSetzen replaces the floor's `wlan` from Homes by the one the page draws ({gemessen, stufen in the picture's
// pixels, px_zu_m, w, h}), or drops it and says why in `wlan_grund`
func wlanSetzen(em map[string]any, ks *kartenStand) {
	roh, da := em["wlan"]
	delete(em, "wlan")
	if !da || roh == nil {
		return
	}
	var hw homesWLAN
	if b, _ := json.Marshal(roh); json.Unmarshal(b, &hw) != nil || hw.Karte == "" {
		return
	}
	lage := ks.ebene("")
	switch {
	case ks == nil || ks.k == nil || lage == nil:
		em["wlan_grund"] = wlanKeineKarte
		return
	case !slices.Contains(ks.k.namen, hw.Karte):
		em["wlan_grund"] = wlanAndereKarte
		return
	}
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
