package main

// Robert's map laid on a floor by itself (owner 2026-12-19, „Automatische Ausrichtung, optional“): GET
// /ausrichten/<floor> (admins) searches the turn (mirrored too), the scale (4.5 to 5.5 cm a pixel) and the shift that
// put most of Robert's floor inside the floor's rooms and cover most of them (treffer + abdeckung): first on a coarse
// grid every 3°, then each of the best few refined step by step. It answers with the proposal as a roboterkarte (three
// tie points), how good it and the map laid now are, and a picture of the proposal over the plan; it writes nothing.
// POST /ausrichten/<floor> with a proposal (the top view's „Übernehmen“) keeps it in roboterkarte.json beside the
// plan, over haus.json's own. One '[rundgang] {"ereignis":"ausrichten"}' line per search.

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"time"
)

const (
	maskeZelle  = 0.05              // m: the rooms' grid the coverage is counted on
	grobZelle   = 0.35              // m: the coarse search's grid
	minMProPx   = 0.045             // m a pixel at least
	maxMProPx   = 0.055             // and at most
	grobSchritt = 3 * math.Pi / 180 // the coarse search's turn
)

// maske: the floor's rooms one walks in, on a grid
type maske struct {
	x0, y0, z float64
	nx, ny, n int
	in        []bool
}

func maskeVon(g planGeschoss, z float64) *maske {
	var rs [][]pt
	var alle []pt
	for _, r := range g.Raeume {
		if (r.Begehbar == nil || *r.Begehbar) && !r.Aussen && len(r.Umriss) > 2 {
			rs = append(rs, r.Umriss)
			alle = append(alle, r.Umriss...)
		}
	}
	if len(alle) == 0 {
		return nil
	}
	x0, y0, x1, y1 := rahmenVon(alle)
	m := &maske{x0: x0, y0: y0, z: z, nx: int(math.Ceil((x1-x0)/z)) + 1, ny: int(math.Ceil((y1-y0)/z)) + 1}
	m.in = make([]bool, m.nx*m.ny)
	for i := range m.in {
		p := pt{x0 + (float64(i%m.nx)+0.5)*z, y0 + (float64(i/m.nx)+0.5)*z}
		if m.in[i] = slices.ContainsFunc(rs, func(u []pt) bool { return innen(p, u) }); m.in[i] {
			m.n++
		}
	}
	return m
}

// zelle: the cell p lies in, -1 off the grid
func (m *maske) zelle(x, y float64) int {
	i, j := int(math.Floor((x-m.x0)/m.z)), int(math.Floor((y-m.y0)/m.z))
	if i < 0 || j < 0 || i >= m.nx || j >= m.ny {
		return -1
	}
	return j*m.nx + i
}

// bodenPunkte: the middle of each pixel Robert cleaned
func bodenPunkte(k *karte) []pt {
	var out []pt
	for i, f := range k.frei {
		if f {
			out = append(out, pt{float64(i%k.w) + 0.5, float64(i/k.w) + 0.5})
		}
	}
	return out
}

// guete: the share of Robert's floor inside the rooms (treffer) and of the rooms under his floor (abdeckung), the
// pixels laid by zuM; besucht is the grid's scratch
func guete(ps []pt, zuM affin, m *maske, besucht []int, runde int) (float64, float64) {
	drin, bedeckt := 0, 0
	for _, p := range ps {
		x, y := zuM.an(p)
		if c := m.zelle(x, y); c >= 0 && m.in[c] {
			drin++
			if besucht[c] != runde {
				besucht[c] = runde
				bedeckt++
			}
		}
	}
	return float64(drin) / float64(len(ps)), float64(bedeckt) / float64(m.n)
}

// bewerten: how the map k lies on floor g now
func bewerten(k *karte, g planGeschoss) (float64, float64) {
	m := maskeVon(g, maskeZelle)
	zuM, ok := k.zuPx.umgekehrt()
	ps := bodenPunkte(k)
	if m == nil || !ok || len(ps) == 0 {
		return 0, 0
	}
	return guete(ps, zuM, m, make([]int, len(m.in)), 1)
}

// lage: a turn w, mirrored or not, metres a pixel s, the shift t: a pixel (u, v) lies at s·R(w)·(u, ±v) + t
type lage struct {
	w, s, tx, ty float64
	spiegel      bool
}

func (l lage) zuM() affin {
	c, sn, f := math.Cos(l.w)*l.s, math.Sin(l.w)*l.s, 1.0
	if l.spiegel {
		f = -1
	}
	return affin{c, -sn * f, l.tx, sn, c * f, l.ty}
}

type lageWert struct {
	l    lage
	wert float64
}

// suchen: the lage, mirrored (sp) or not, that lays ps best on m, by the coarse grid and then step by step
func suchen(ps []pt, m *maske, sp bool) (lage, float64, float64) {
	grob := maskeGrob(m)
	var beste []lageWert
	{
		for w := 0.0; w < 2*math.Pi-1e-9; w += grobSchritt {
			for _, s := range []float64{0.046, 0.05, 0.054} {
				l, wert := verschieben(ps, lage{w: w, s: s, spiegel: sp}, grob)
				beste = append(beste, lageWert{l, wert})
			}
		}
	}
	slices.SortFunc(beste, func(a, b lageWert) int { return cmpF(b.wert, a.wert) })
	besucht, runde := make([]int, len(m.in)), 0
	wert := func(l lage) float64 {
		runde++
		t, d := guete(ps, l.zuM(), m, besucht, runde)
		return t + d
	}
	var best lageWert
	for _, c := range beste[:min(8, len(beste))] {
		l, v := verfeinern(c.l, wert)
		if v > best.wert {
			best = lageWert{l, v}
		}
	}
	runde++
	t, d := guete(ps, best.l.zuM(), m, besucht, runde)
	return best.l, t, d
}

// maskeGrob: the rooms on the coarse grid (a coarse cell is in when its middle is)
func maskeGrob(m *maske) *maske {
	g := &maske{x0: m.x0, y0: m.y0, z: grobZelle, nx: int(math.Ceil(float64(m.nx)*m.z/grobZelle)) + 1, ny: int(math.Ceil(float64(m.ny)*m.z/grobZelle)) + 1}
	g.in = make([]bool, g.nx*g.ny)
	for i := range g.in {
		if c := m.zelle(g.x0+(float64(i%g.nx)+0.5)*g.z, g.y0+(float64(i/g.nx)+0.5)*g.z); c >= 0 && m.in[c] {
			g.in[i] = true
			g.n++
		}
	}
	return g
}

// verschieben: the shift (on g's grid) that lays most of ps, turned and scaled by l, on g's rooms
func verschieben(ps []pt, l lage, g *maske) (lage, float64) {
	zuM := l.zuM()
	zellen := map[[2]int]bool{}
	lo, hi := [2]int{math.MaxInt32, math.MaxInt32}, [2]int{math.MinInt32, math.MinInt32}
	for _, p := range ps {
		x, y := zuM.an(p)
		c := [2]int{int(math.Floor(x / g.z)), int(math.Floor(y / g.z))}
		zellen[c] = true
		lo, hi = [2]int{min(lo[0], c[0]), min(lo[1], c[1])}, [2]int{max(hi[0], c[0]), max(hi[1], c[1])}
	}
	liste := make([][2]int, 0, len(zellen))
	for c := range zellen {
		liste = append(liste, c)
	}
	b0, b1 := int(math.Floor(g.x0/g.z)), int(math.Floor(g.y0/g.z))
	best, bi, bj := -1, 0, 0
	for di := b0 - hi[0]; di <= b0+g.nx-lo[0]; di++ {
		for dj := b1 - hi[1]; dj <= b1+g.ny-lo[1]; dj++ {
			n := 0
			for _, c := range liste {
				i, j := c[0]+di-b0, c[1]+dj-b1
				if i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.in[j*g.nx+i] {
					n++
				}
			}
			if n > best {
				best, bi, bj = n, di, dj
			}
		}
	}
	l.tx, l.ty = float64(bi)*g.z, float64(bj)*g.z
	return l, float64(best)/float64(len(liste)) + float64(best)/float64(g.n)
}

// verfeinern: each of turn, scale and shift a step either way while it gets better, the steps halved until small
func verfeinern(l lage, wert func(lage) float64) (lage, float64) {
	v := wert(l)
	dw, ds, dt := 1.5*math.Pi/180, 0.002, 0.15
	for dt > 0.01 {
		besser := false
		for _, n := range []lage{{w: dw}, {w: -dw}, {s: ds}, {s: -ds}, {tx: dt}, {tx: -dt}, {ty: dt}, {ty: -dt}} {
			q := lage{w: l.w + n.w, s: clamp(l.s+n.s, minMProPx, maxMProPx), tx: l.tx + n.tx, ty: l.ty + n.ty, spiegel: l.spiegel}
			if x := wert(q); x > v+1e-9 {
				l, v, besser = q, x, true
			}
		}
		if !besser {
			dw, ds, dt = dw/2, ds/2, dt/2
		}
	}
	return l, v
}

// vorschlag: the lage as a roboterkarte of Homes' map hb (its corners as the tie points)
func vorschlag(l lage, hb homesBild, w, h int, t, d float64) roboterkarte {
	zuM := l.zuM()
	rk := roboterkarte{Sauger: hb.Sauger, Karte: hb.Karte, BildPx: [2]int{w, h}, MProPx: rund(l.s), Gespiegelt: zuM.det() < 0, Treffer: rund(t), Abdeckung: rund(d),
		Hinweis: "automatisch ausgerichtet " + time.Now().Format("2006-01-02")}
	for _, p := range []pt{{0, 0}, {float64(w), 0}, {0, float64(h)}} {
		x, y := zuM.an(p)
		rk.Passpunkte = append(rk.Passpunkte, passpunkt{Px: p, M: pt{rund(x), rund(y)}})
	}
	return rk
}

// ueberlagerung: the floor's rooms (grey) and walls, Robert's floor laid by zuM over them: inside a room blue,
// outside red; 40 pixels a metre, north up
func ueberlagerung(k *karte, zuM affin, g planGeschoss) []byte {
	const proM = 40.0
	var alle []pt
	for _, r := range g.Raeume {
		alle = append(alle, r.Umriss...)
	}
	zuPx, _ := zuM.umgekehrt()
	for _, p := range []pt{{0, 0}, {float64(k.w), 0}, {0, float64(k.h)}, {float64(k.w), float64(k.h)}} {
		x, y := zuM.an(p)
		alle = append(alle, pt{x, y})
	}
	x0, y0, x1, y1 := rahmenVon(alle)
	w, h := int((x1-x0)*proM)+1, int((y1-y0)*proM)+1
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	m := maskeVon(g, 1/proM)
	for j := range h {
		for i := range w {
			p := pt{x0 + (float64(i)+0.5)/proM, y1 - (float64(j)+0.5)/proM}
			c := color.NRGBA{0xff, 0xff, 0xff, 0xff}
			drin := m != nil && func() bool { z := m.zelle(p[0], p[1]); return z >= 0 && m.in[z] }()
			if drin {
				c = color.NRGBA{0xd8, 0xd8, 0xd8, 0xff}
			}
			if u, v := zuPx.an(p); u >= 0 && v >= 0 && int(u) < k.w && int(v) < k.h && k.frei[int(v)*k.w+int(u)] {
				c = map[bool]color.NRGBA{true: {0x2f, 0x6f, 0xd6, 0xff}, false: {0xe0, 0x45, 0x2b, 0xff}}[drin]
			}
			for _, wd := range g.Waende {
				if abstandStrecke(p, wd.A, wd.B) < math.Max(wd.Dicke/2, 0.03) {
					c = color.NRGBA{0x30, 0x30, 0x30, 0xff}
				}
			}
			img.SetNRGBA(i, j, c)
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// ausrichter answers /ausrichten/<floor>
type ausrichter struct {
	h homes
}

// karteHolen: the floor's plan, Homes' map for it (the one its roboterkarte names, else the first), its picture read
func (a ausrichter) karteHolen(etage string) (planGeschoss, homesBild, *karte, error) {
	geschosse, _, err := a.h.platz.plan()
	if err != nil {
		return planGeschoss{}, homesBild{}, nil, err
	}
	i := slices.IndexFunc(geschosse, func(g planGeschoss) bool { return g.ID == etage })
	if i < 0 {
		return planGeschoss{}, homesBild{}, nil, fmt.Errorf("der Hausplan kennt kein Geschoss %q", etage)
	}
	g := geschosse[i]
	res, err := a.h.holen("GET", "/intern/rundgang.json", nil)
	if err != nil {
		return g, homesBild{}, nil, err
	}
	defer res.Body.Close()
	var antwort map[string]any
	b, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err := json.Unmarshal(b, &antwort); err != nil {
		return g, homesBild{}, nil, err
	}
	var hbs []homesBild
	for _, eg := range paare(geschosse, antwort) {
		if eg.g.ID == etage {
			bb, _ := json.Marshal(eg.em["roboterkarten"])
			_ = json.Unmarshal(bb, &hbs)
		}
	}
	if len(hbs) == 0 {
		return g, homesBild{}, nil, errKarteFehlt
	}
	hb := hbs[0]
	for _, x := range hbs {
		if g.Roboter != nil && g.Roboter.ist(x) {
			hb = x
		}
	}
	bild, typ, err := a.h.karte(etage, hb.Sauger, hb.Karte)
	if err != nil {
		return g, hb, nil, err
	}
	k, _, _, err := bildLesen(bild, typ)
	return g, hb, k, err
}

// vorschlagen: GET /ausrichten/<floor>; ?nur=jetzt only how the map lies now, with its picture
func (a ausrichter) vorschlagen(w http.ResponseWriter, r *http.Request) {
	etage := r.PathValue("etage")
	if !istAdmin(r) {
		satzAntwort(w, http.StatusForbidden, "Ausrichten dürfen nur Admins.")
		return
	}
	g, hb, k, err := a.karteHolen(etage)
	if err != nil {
		zeile(map[string]any{"ereignis": "ausrichten", "etage": etage, "grund": err.Error()})
		satzAntwort(w, http.StatusServiceUnavailable, "Roberts Karte dieses Geschosses ist gerade nicht da.")
		return
	}
	m, ps := maskeVon(g, maskeZelle), bodenPunkte(k)
	if m == nil {
		satzAntwort(w, http.StatusUnprocessableEntity, "Der Hausplan hat auf diesem Geschoss keine Räume.")
		return
	}
	out := map[string]any{"etage": etage, "karte": hb, "karte_bild": "data:image/png;base64," + base64.StdEncoding.EncodeToString(k.png)}
	if g.Roboter != nil && g.Roboter.ist(hb) {
		if zuM, ok := g.Roboter.zuM(); ok {
			t, d := guete(ps, zuM, m, make([]int, len(m.in)), 1)
			out["jetzt"] = map[string]any{"treffer": rund(t), "abdeckung": rund(d), "px_zu_m": zuM}
			if r.URL.Query().Get("nur") == "jetzt" {
				out["bild"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(ueberlagerung(k, zuM, g))
			}
		}
	}
	if r.URL.Query().Get("nur") != "jetzt" {
		// a turned and a mirrored map can both fit a house built twice side by side: the proposal keeps how the map lies
		// now (the owner judged it), the other way is said beside it
		ab, sp := time.Now(), false
		if j, da := out["jetzt"].(map[string]any); da {
			sp = j["px_zu_m"].(affin).det() < 0
		}
		l, t, d := suchen(ps, m, sp)
		l2, t2, d2 := suchen(ps, m, !sp)
		if _, da := out["jetzt"]; !da && t2+d2 > t+d {
			l, t, d, l2, t2, d2 = l2, t2, d2, l, t, d
		}
		rk := vorschlag(l, hb, k.w, k.h, t, d)
		out["anders_gespiegelt"] = map[string]any{"treffer": rund(t2), "abdeckung": rund(d2), "grad": rund(l2.w * 180 / math.Pi)}
		out["vorschlag"], out["px_zu_m"], out["ms"] = rk, l.zuM(), time.Since(ab).Milliseconds()
		out["bild"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(ueberlagerung(k, l.zuM(), g))
		zeile(map[string]any{"ereignis": "ausrichten", "etage": etage, "karte": hb.Karte, "treffer": rk.Treffer, "abdeckung": rk.Abdeckung,
			"grad": rund(l.w * 180 / math.Pi), "m_pro_px": rk.MProPx, "gespiegelt": rk.Gespiegelt, "ms": out["ms"], "jetzt": out["jetzt"], "anders_gespiegelt": out["anders_gespiegelt"]})
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(out)
}

// uebernehmen: POST /ausrichten/<floor> {vorschlag}: kept in roboterkarte.json over the plan's own
func (a ausrichter) uebernehmen(w http.ResponseWriter, r *http.Request) {
	etage := r.PathValue("etage")
	var q struct{ Vorschlag roboterkarte }
	switch {
	case !istAdmin(r):
		satzAntwort(w, http.StatusForbidden, "Ausrichten dürfen nur Admins.")
		return
	case !nameRE.MatchString(etage) || a.h.platz.ueber == "":
		satzAntwort(w, http.StatusNotFound, "Dieses Geschoss lässt sich hier nicht ausrichten.")
		return
	case json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&q) != nil || !q.Vorschlag.gueltig():
		satzAntwort(w, http.StatusBadRequest, "Dieser Vorschlag ist unvollständig; such ihn noch einmal.")
		return
	}
	a.h.platz.mu.Lock()
	alle, _, err := roboterkartenLesen(a.h.platz.ueber)
	if err == nil {
		alle[etage] = &q.Vorschlag
		b, _ := json.MarshalIndent(alle, "", " ")
		err = dateiErsetzen(a.h.platz.ueber, b)
	}
	a.h.platz.mu.Unlock()
	if err != nil {
		zeile(map[string]any{"ereignis": "uebernommen", "etage": etage, "grund": err.Error()})
		satzAntwort(w, http.StatusInternalServerError, "Das ließ sich nicht speichern. Versuch es gleich noch einmal.")
		return
	}
	zeile(map[string]any{"ereignis": "uebernommen", "etage": etage, "karte": q.Vorschlag.Karte, "treffer": q.Vorschlag.Treffer})
	satzAntwort(w, http.StatusOK, "Übernommen: Roberts Karte liegt jetzt so auf dem Geschoss.")
}

// gueltig: a robot, a map, its size, three tie points not on a line, 4.5 to 5.5 cm a pixel
func (rk roboterkarte) gueltig() bool {
	zuM, ok := rk.zuM()
	s := math.Sqrt(math.Abs(zuM.det()))
	return ok && geraetRE.MatchString(rk.Sauger) && rk.Karte != "" && len(rk.Karte) <= 200 && rk.BildPx[0] > 0 && rk.BildPx[1] > 0 && s >= minMProPx-1e-3 && s <= maxMProPx+1e-3
}

// dateiErsetzen writes b beside pfad and renames it over, so a reader never sees half of it
func dateiErsetzen(pfad string, b []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(pfad), ".neu-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(b); err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), pfad)
}
