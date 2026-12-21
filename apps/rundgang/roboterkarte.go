package main

// Robert's map laid on the house directly (owner 2026-12-19: the plan photo shows a double house, turned, hard to use;
// „leg die Karte selbst aufs Haus“). A floor of haus.json may carry `roboterkarte`: the robot, the map's id as Homes
// names it (homes internal/pages/rundgang.go, the floor's `roboterkarten`: its name in hex), the picture's size and
// three tie points, the picture's pixel (y down, of the PNG; an SVG's embedded one) and the plan's metres. They make
// one affine map, mirrored or not. roboterkarte.json beside haus.json (an admin's „Übernehmen“, ausrichten.go) stands
// over the plan's own field, floor by floor. Where Homes serves that very map, it replaces the plan-photo chain for
// flecken.go; a map of another id on the floor means the robot drew it anew: not used, and an admin reads so.

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"
	"strings"
)

// roboterkarte is a floor's map laid on the house: haus.json's `roboterkarte`, or roboterkarte.json's
type roboterkarte struct {
	Sauger     string      `json:"sauger"`
	Karte      string      `json:"karte"`
	BildPx     [2]int      `json:"bild_px"`
	MProPx     float64     `json:"m_pro_px,omitempty"`
	Gespiegelt bool        `json:"gespiegelt"`
	Passpunkte []passpunkt `json:"passpunkte"`
	Treffer    float64     `json:"treffer,omitempty"`
	Abdeckung  float64     `json:"abdeckung,omitempty"`
	Hinweis    string      `json:"hinweis,omitempty"`
}

type passpunkt struct {
	Px pt `json:"px"`
	M  pt `json:"m"`
}

// homesBild is one of a floor's `roboterkarten` in Homes' answer: a map put on the floor whose picture Homes keeps
type homesBild struct {
	Sauger string `json:"sauger"`
	Karte  string `json:"karte"`
	Name   string `json:"name"`
	Typ    string `json:"typ"`
	Stand  string `json:"stand"`
	BildPx [2]int `json:"bild_px"`
}

var (
	errNeuGezeichnet = errors.New("Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet werden.")
	errKarteFehlt    = errors.New("Homes hat die Karte dieses Geschosses gerade nicht")
)

const grundNeu, grundFehlt = "neu", "fehlt"

// zuM: the tie points' map, the picture's pixels → metres; false for fewer than three or three on a line
func (rk *roboterkarte) zuM() (affin, bool) {
	if len(rk.Passpunkte) != 3 {
		return affin{}, false
	}
	var von, nach [3]pt
	for i, p := range rk.Passpunkte {
		von[i], nach[i] = p.Px, p.M
	}
	return affinVon(von, nach)
}

// ist: Homes' map hb is the one rk was laid with (its id, or its name as the robot calls it)
func (rk *roboterkarte) ist(hb homesBild) bool {
	return hb.Sauger == rk.Sauger && (hb.Karte == rk.Karte || hex.EncodeToString([]byte(hb.Name)) == rk.Karte || hb.Name == rk.Karte)
}

// karteNachPasspunkten reads the picture and lays it with rk; a picture of another size is a map drawn anew
func karteNachPasspunkten(bild []byte, typ string, rk *roboterkarte) (*karte, error) {
	k, _, _, err := bildLesen(bild, typ)
	if err != nil {
		return nil, err
	}
	if rk.BildPx != [2]int{0, 0} && rk.BildPx != [2]int{k.w, k.h} {
		return nil, fmt.Errorf("%w (das Bild ist %d×%d Pixel, ausgerichtet war es auf %d×%d)", errNeuGezeichnet, k.w, k.h, rk.BildPx[0], rk.BildPx[1])
	}
	zuM, ok := rk.zuM()
	if ok {
		k.zuPx, ok = zuM.umgekehrt()
	}
	if !ok {
		return nil, errors.New("die drei Passpunkte der roboterkarte liegen auf einer Linie oder fehlen")
	}
	k.pixelM = 1 / math.Sqrt(math.Abs(k.zuPx.det()))
	k.quelle = "passpunkte"
	return k, nil
}

// roboterkarten: what roboterkarte.json lays over the plan, floor → its map; none for no file
func roboterkartenLesen(pfad string) (map[string]*roboterkarte, []byte, error) {
	alle := map[string]*roboterkarte{}
	if pfad == "" {
		return alle, nil, nil
	}
	b, err := os.ReadFile(pfad)
	if errors.Is(err, os.ErrNotExist) {
		return alle, nil, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &alle)
	}
	return alle, b, err
}

// ebene is the top view's layer „Roberts Karte“ of floor id: the picture's address, its size and pixels → metres
func (ks *kartenStand) ebene(id string) map[string]any {
	if ks == nil || ks.k == nil {
		return nil
	}
	zuM, ok := ks.k.zuPx.umgekehrt()
	if !ok {
		return nil
	}
	return map[string]any{"bild": "karte/" + id + ".png?s=" + strings.NewReplacer(":", "", "-", "").Replace(ks.stand), "w": ks.k.w, "h": ks.k.h, "px_zu_m": zuM, "quelle": ks.k.quelle}
}

// karteBild: GET /karte/<floor>.png, the picture under the floor's plan, the top view's layer „Roberts Karte“ (for
// everyone since 2026-12-21, owner: „wenn wir Karten übereinander legen, sieht man das nur beim Editieren statt immer“;
// the household sees the same map in Homes' Hauskarte)
func (p *platzer) karteBild(w http.ResponseWriter, r *http.Request) {
	id, ok := strings.CutSuffix(r.PathValue("datei"), ".png")
	p.mu.Lock()
	ks, da := p.karten[id]
	p.mu.Unlock()
	if !ok || !da || ks.k == nil {
		satzAntwort(w, http.StatusNotFound, "Für dieses Geschoss liegt keine Karte von Robert vor.")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(ks.k.png)
}
