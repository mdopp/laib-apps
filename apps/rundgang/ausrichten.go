package main

// Robert's map laid on a floor by itself (owner 2026-12-19, „Automatische Ausrichtung, optional“): GET
// /ausrichten/<floor> (admins) searches the turn (mirrored too), the scale (4.5 to 5.5 cm a pixel) and the shift that
// put most of Robert's floor inside the floor's rooms and cover most of them (treffer + abdeckung): first on a coarse
// grid every 3°, then each of the best few refined step by step. It answers with the proposal as a roboterkarte (three
// tie points), how good it and the map laid now are; it writes nothing (the top view draws the map over the plan itself).
// POST /ausrichten/<floor> with a proposal (the top view's „Übernehmen“) keeps it in roboterkarte.json beside the
// plan, over haus.json's own. One '[rundgang] {"ereignis":"ausrichten"}' line per search.
//
// By hand (owner 2026-12-21: „Die Karte von Robert kann ich nicht manuell ausrichten … das würde ich hier aber
// erwarten.“): ?nur=jetzt also gives Robert's floor as a sample of its pixels (`boden`, at most bodenProbe of them, every
// n-th), so the top view says live how much of it lies in the rooms while an admin drags and turns the map;
// ?von=<turn rad>,<m a pixel>,<x>,<y>,<1 mirrored|0> searches only near that pose (step by step from it) each time the
// hand lets go of the map (owner 2026-12-22: „schieb sie grob hin, den Rest macht sie selbst“), and says whether the
// map should snap there (`einrasten`): only when the found pose is clearly better than the hand's, near it AND sure
// (enough of the rooms covered), so a pose the hand laid well is never left and a map that fits two places about as
// well snaps to neither (measured on Robert's three real maps, round 8: see einrasten). „Fertig“ of
// a hand pose is the same POST.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"slices"
	"time"
)

const (
	maskeZelle  = 0.05              // m: the rooms' grid the coverage is counted on
	grobZelle   = 0.35              // m: the coarse search's grid
	minMProPx   = 0.045             // m a pixel at least
	maxMProPx   = 0.055             // and at most
	grobSchritt = 3 * math.Pi / 180 // the coarse search's turn
	bodenProbe  = 4000              // Robert's floor pixels sent for the live readout, at most
	// the near search after the hand: every turn within nahGrad by 1° and every shift within nahMeter by 10 cm. Round
	// 8 on the three real maps: hands 10–20° and 0.5–1 m off were found again within 0.06–0.6 m only with ±20° (±6°
	// left a quarter of them 1–1.6 m off); ±20° takes about 2–3 s on a floor of 15,000–23,000 of Robert's pixels
	nahGrad  = 20
	nahMeter = 1.0
)

// bodenProbe: every n-th of Robert's floor pixels (their corner, whole pixels), at most bodenProbe of them, flat
// [u0, v0, u1, v1, …], and how many there are in all
func bodenStichprobe(ps []pt) ([]int, int) {
	n := max(1, (len(ps)+bodenProbe-1)/bodenProbe)
	out := make([]int, 0, 2*(len(ps)/n+1))
	for i := 0; i < len(ps); i += n {
		out = append(out, int(ps[i][0]), int(ps[i][1]))
	}
	return out, len(ps)
}

// vonLesen: ?von=w,s,x,y,spiegel, a hand's pose; false for none or one that is not five numbers
func vonLesen(q string) (lage, bool) {
	var l lage
	var sp int
	if q == "" {
		return l, false
	}
	if n, err := fmt.Sscanf(q, "%g,%g,%g,%g,%d", &l.w, &l.s, &l.tx, &l.ty, &sp); err != nil || n != 5 || math.IsNaN(l.w+l.s+l.tx+l.ty) || math.IsInf(l.w+l.s+l.tx+l.ty, 0) {
		return l, false
	}
	l.s, l.spiegel = clamp(l.s, minMProPx, maxMProPx), sp == 1
	return l, true
}

// inDerNaehe: the best pose near l (the hand placed it about right): every turn within nahGrad by 1° and every shift
// within nahMeter by 10 cm of it, then step by step from the best; never further, so a house built twice side by
// side keeps the half the hand chose
func inDerNaehe(ps []pt, m *maske, l lage) fund {
	besucht, runde := make([]int, len(m.in)), 0
	wert := func(q lage) float64 {
		runde++
		t, d := guete(ps, q.zuM(), m, besucht, runde)
		return t + d
	}
	// a turn is about the map's floor's middle, as the hand turns it (else a turn swings it away)
	var mx, my float64
	for _, p := range ps {
		mx, my = mx+p[0], my+p[1]
	}
	mitte := pt{mx / float64(len(ps)), my / float64(len(ps))}
	cx, cy := l.zuM().an(mitte)
	best, bv := l, wert(l)
	n := int(math.Round(nahMeter / 0.1))
	for dw := -nahGrad; dw <= nahGrad; dw++ {
		q := l
		q.w += float64(dw) * math.Pi / 180
		qx, qy := q.zuM().an(mitte)
		q.tx, q.ty = q.tx+cx-qx, q.ty+cy-qy
		for i := -n; i <= n; i++ {
			for j := -n; j <= n; j++ {
				r := q
				r.tx, r.ty = q.tx+float64(i)*0.1, q.ty+float64(j)*0.1
				if v := wert(r); v > bv+1e-9 {
					best, bv = r, v
				}
			}
		}
	}
	l, _ = verfeinern(best, wert)
	t, d := guete(ps, l.zuM(), m, besucht, runde+1)
	return fund{l, t, d}
}

// abstand: how far Robert's floor lies between two poses: the root mean square of its pixels' distances (m) and the
// turn (°)
func abstand(ps []pt, a, b lage) (float64, float64) {
	za, zb := a.zuM(), b.zuM()
	var s float64
	for _, p := range ps {
		x1, y1 := za.an(p)
		x2, y2 := zb.an(p)
		s += (x1-x2)*(x1-x2) + (y1-y2)*(y1-y2)
	}
	return math.Sqrt(s / float64(max(1, len(ps)))), math.Abs(math.Remainder(a.w-b.w, 2*math.Pi)) * 180 / math.Pi
}

// einrasten: whether the map snaps from the hand's pose to the near search's (f), and why not. The search must be
// clearly better than the hand (by einrastenGewinn), near it (Robert's floor moved by at most einrastenWeg, root mean
// square, turned by at most einrastenGrad), and sure: Robert's map covers at least einrastenAbdeckung of the floor's
// rooms there, else it has too little to hold on to and may fit half a metre beside as well. Measured on Robert's three
// real maps (round 8b; 40 hands 10–20° and 0.5–1 m off, 12 within 2° and 10 cm, per floor): the two maps that cover
// 0.59 and 0.66 of their rooms snap every rough hand to within 0.09 m of the reference; the one that covers 0.43 found
// its best score 0.5 m beside the owner's own pose and now keeps every hand's; no good hand snaps on any floor. Its
// lead over the best pose half a metre or 5° away did not tell them apart (0.005–0.041 there, 0.007–0.065 on the others)
func einrasten(ps []pt, hand lage, vorher float64, f fund) map[string]any {
	weg, grad := abstand(ps, hand, f.l)
	nachher := f.t + f.d
	grund := ""
	switch {
	case nachher-vorher < einrastenGewinn:
		grund = "nicht_besser"
	case weg > einrastenWeg || grad > einrastenGrad:
		grund = "zu_weit"
	case f.d < einrastenAbdeckung:
		grund = "nicht_eindeutig"
	}
	return map[string]any{"ja": grund == "", "grund": grund, "vorher": rund(vorher), "nachher": rund(nachher), "gewinn": rund(nachher - vorher),
		"weg_m": rund(weg), "grad": rund(grad), "abdeckung": rund(f.d)}
}

// fund: the near search's best pose, its treffer and abdeckung
type fund struct {
	l    lage
	t, d float64
}

const (
	einrastenGewinn    = 0.04 // treffer + abdeckung a snap must gain
	einrastenWeg       = 2.0  // m Robert's floor may move (root mean square)
	einrastenGrad      = 22.0 // ° it may turn
	einrastenAbdeckung = 0.5  // share of the floor's rooms Robert's map must cover where it would snap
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

// vorschlag: the lage as a roboterkarte of the kept map hb (its corners as the tie points)
func vorschlag(l lage, hb etagenKarte, w, h int, t, d float64) roboterkarte {
	zuM := l.zuM()
	rk := roboterkarte{Sauger: hb.Sauger, Karte: hb.Karte, BildPx: [2]int{w, h}, MProPx: rund(l.s), Gespiegelt: zuM.det() < 0, Treffer: rund(t), Abdeckung: rund(d),
		Hinweis: "automatisch ausgerichtet " + time.Now().Format("2006-01-02")}
	for _, p := range []pt{{0, 0}, {float64(w), 0}, {0, float64(h)}} {
		x, y := zuM.an(p)
		rk.Passpunkte = append(rk.Passpunkte, passpunkt{Px: p, M: pt{rund(x), rund(y)}})
	}
	return rk
}

// ausrichter answers /ausrichten/<floor>
type ausrichter struct {
	h homes
}

// karteHolen: the floor's plan, its kept map (the one its roboterkarte names, else the first), its picture read; Homes'
// answer only says which of HA's floors the plan's floor is
func (a ausrichter) karteHolen(etage string) (planGeschoss, etagenKarte, *karte, error) {
	geschosse, _, err := a.h.platz.plan()
	if err != nil {
		return planGeschoss{}, etagenKarte{}, nil, err
	}
	i := slices.IndexFunc(geschosse, func(g planGeschoss) bool { return g.ID == etage })
	if i < 0 {
		return planGeschoss{}, etagenKarte{}, nil, fmt.Errorf("der Hausplan kennt kein Geschoss %q", etage)
	}
	g := geschosse[i]
	res, err := a.h.holen("GET", "/intern/rundgang.json", nil)
	if err != nil {
		return g, etagenKarte{}, nil, err
	}
	defer res.Body.Close()
	var antwort map[string]any
	b, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err := json.Unmarshal(b, &antwort); err != nil {
		return g, etagenKarte{}, nil, err
	}
	var hbs []etagenKarte
	for _, eg := range paare(geschosse, antwort) {
		if eg.g.ID == etage {
			hbs = a.h.platz.ablage.auf(eg.haID())
		}
	}
	if len(hbs) == 0 {
		return g, etagenKarte{}, nil, errKarteFehlt
	}
	hb := hbs[0]
	for _, x := range hbs {
		if g.Roboter != nil && g.Roboter.ist(x) {
			hb = x
		}
	}
	bild, typ, err := a.h.platz.ablage.bild(hb.Sauger, hb.Karte)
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
	out := map[string]any{"etage": etage, "karte": hb, "karte_bild": "data:image/png;base64," + base64.StdEncoding.EncodeToString(k.png), "bild_px": [2]int{k.w, k.h}}
	von, vonDa := vonLesen(r.URL.Query().Get("von"))
	if r.URL.Query().Get("von") != "" && !vonDa {
		satzAntwort(w, http.StatusBadRequest, "Diese Lage der Karte lässt sich nicht lesen; leg sie noch einmal hin.")
		return
	}
	if g.Roboter != nil && g.Roboter.ist(hb) {
		if zuM, ok := g.Roboter.zuM(); ok {
			t, d := guete(ps, zuM, m, make([]int, len(m.in)), 1)
			out["jetzt"] = map[string]any{"treffer": rund(t), "abdeckung": rund(d), "px_zu_m": zuM}
		}
	}
	switch {
	case r.URL.Query().Get("nur") == "jetzt":
		out["boden"], out["boden_alle"] = bodenStichprobe(ps)
	case vonDa:
		ab := time.Now()
		th, dh := guete(ps, von.zuM(), m, make([]int, len(m.in)), 1)
		f := inDerNaehe(ps, m, von)
		l := f.l
		rk := vorschlag(l, hb, k.w, k.h, f.t, f.d)
		rk.Hinweis = "von Hand gelegt und eingerastet " + time.Now().Format("2006-01-02")
		e := einrasten(ps, von, th+dh, f)
		out["vorschlag"], out["px_zu_m"], out["ms"], out["einrasten"] = rk, l.zuM(), time.Since(ab).Milliseconds(), e
		zeile(map[string]any{"ereignis": "ausrichten", "etage": etage, "karte": hb.Karte, "von_hand": true, "treffer": rk.Treffer, "abdeckung": rk.Abdeckung,
			"grad": rund(l.w * 180 / math.Pi), "m_pro_px": rk.MProPx, "gespiegelt": rk.Gespiegelt, "ms": out["ms"], "einrasten": e})
	default:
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
	if err := a.h.platz.roboterkarteSetzen(etage, &q.Vorschlag); err != nil {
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
