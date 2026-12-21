package main

// Where each piece of furniture stands (owner 2026-12-19: „Die Platzierung im Raum ist noch sehr schlecht. Es
// scheint nicht viel aus den Fotos zu machen.“). Homes sends each room's things with the models' words for where
// they are (`wo`: „unter dem Fenster“, „vor dem Sofa“, „um den Tisch herum“); this places them in the plan's
// metres, once per change of the plan or the things (platzCache), and logs one '[rundgang] platz' line per thing:
// the rule that placed it, or why it fell back or was left out.
//
// The order: what the plan anchors (window, door, Kamin, stone wall), then the big things on their own (a table in
// the middle, a sofa in a corner), then what stands relative to a placed thing (chairs around the table, a coffee
// table before the sofa, a lamp over the table, a carpet under it), then the rest along the free walls. A place is
// valid only inside the room, clear of every door's swing and passage, the stair, the Kamin, the walk between the
// doors and every placed thing (footprint and height). Photo words (links, rechts, hinten, im Hintergrund) say
// where the camera stood, not where the thing is: they are read past.

import (
	"math"
	"slices"
	"strings"
)

type pt = [2]float64

type planGeschoss struct {
	ID      string        `json:"id"`
	Name    string        `json:"name"`
	Roboter *roboterkarte `json:"roboterkarte"` // Robert's map laid on the floor (roboterkarte.go)
	Boden   float64       `json:"boden_m"`
	Hoehe   float64       `json:"hoehe_m"`
	Waende  []struct {
		ID    string  `json:"id"`
		A     pt      `json:"a"`
		B     pt      `json:"b"`
		Dicke float64 `json:"dicke_m"`
	} `json:"waende"`
	Tueren  []oeffnung `json:"tueren"`
	Fenster []oeffnung `json:"fenster"`
	Treppen []struct {
		Umriss []pt `json:"umriss"`
	} `json:"treppen"`
	Raeume []planRaum `json:"raeume"`
}

type oeffnung struct {
	Pos       pt      `json:"pos"`
	Breite    float64 `json:"breite_m"`
	Bruestung float64 `json:"bruestung_m"`
	Hoehe     float64 `json:"hoehe_m"`
	Nach      *pt     `json:"oeffnet_nach"`
	Art       string  `json:"art"`         // schiebetuer: slides, no swing
	Fluegel   *pt     `json:"fluegel_pos"` // a sliding door's open leaf: where one walks through
}

type planRaum struct {
	Name     string `json:"name"`
	Umriss   []pt   `json:"umriss"`
	Bereich  string `json:"bereich"`
	Begehbar *bool  `json:"begehbar"`
	Aussen   bool   `json:"aussen"`
	// the room's things as written into the plan (einrichtung.go): drawn exactly so, the rules and the map aside
	Einrichtung []moebel `json:"einrichtung"`
	Quelle      string   `json:"einrichtung_quelle"`
}

// rechteck: centre, angle (of its width's axis), width along, depth across
type rechteck struct {
	c       pt
	w, b, t float64
}

func (r rechteck) achsen() (u, n pt) {
	return pt{math.Cos(r.w), math.Sin(r.w)}, pt{-math.Sin(r.w), math.Cos(r.w)}
}

func (r rechteck) ecken() []pt {
	u, n := r.achsen()
	var out []pt
	for _, k := range [][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
		out = append(out, pt{r.c[0] + k[0]*u[0]*r.b/2 + k[1]*n[0]*r.t/2, r.c[1] + k[0]*u[1]*r.b/2 + k[1]*n[1]*r.t/2})
	}
	return out
}

// ueberlappt: the two rectangles share more than a centimetre (separating axes)
func ueberlappt(a, b rechteck) bool {
	ea, eb := a.ecken(), b.ecken()
	ua, na := a.achsen()
	ub, nb := b.achsen()
	for _, ax := range []pt{ua, na, ub, nb} {
		lo1, hi1 := spanne(ea, ax)
		lo2, hi2 := spanne(eb, ax)
		if hi1-lo2 < 0.01 || hi2-lo1 < 0.01 {
			return false
		}
	}
	return true
}

func spanne(ps []pt, ax pt) (lo, hi float64) {
	lo, hi = math.Inf(1), math.Inf(-1)
	for _, p := range ps {
		v := p[0]*ax[0] + p[1]*ax[1]
		lo, hi = math.Min(lo, v), math.Max(hi, v)
	}
	return lo, hi
}

func innen(p pt, poly []pt) bool {
	drin := false
	for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
		a, b := poly[i], poly[j]
		if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0] {
			drin = !drin
		}
	}
	return drin
}

func dist(a, b pt) float64 { return math.Hypot(a[0]-b[0], a[1]-b[1]) }

func add(a, b pt, k float64) pt { return pt{a[0] + b[0]*k, a[1] + b[1]*k} }

// randAbstand: how far p is from the polygon's edges
func randAbstand(p pt, poly []pt) float64 {
	d := math.Inf(1)
	for i := range poly {
		a, b := poly[i], poly[(i+1)%len(poly)]
		l := dist(a, b)
		s := math.Max(0, math.Min(l, ((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/math.Max(l, 1e-9)))
		d = math.Min(d, dist(p, add(a, pt{(b[0] - a[0]) / math.Max(l, 1e-9), (b[1] - a[1]) / math.Max(l, 1e-9)}, s)))
	}
	return d
}

// mittelpunkt: the point inside farthest from the edges
func mittelpunkt(poly []pt) pt {
	x0, y0, x1, y1 := rahmenVon(poly)
	best, weit := pt{(x0 + x1) / 2, (y0 + y1) / 2}, -1.0
	for x := x0 + 0.05; x < x1; x += 0.1 {
		for y := y0 + 0.05; y < y1; y += 0.1 {
			if d := randAbstand(pt{x, y}, poly) - 0.01*dist(pt{x, y}, pt{(x0 + x1) / 2, (y0 + y1) / 2}); innen(pt{x, y}, poly) && d > weit {
				best, weit = pt{x, y}, d
			}
		}
	}
	return best
}

func rahmenVon(ps []pt) (x0, y0, x1, y1 float64) {
	x0, y0, x1, y1 = math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, p := range ps {
		x0, y0, x1, y1 = math.Min(x0, p[0]), math.Min(y0, p[1]), math.Max(x1, p[0]), math.Max(y1, p[1])
	}
	return
}

// norm: small letters, umlauts written out, only letters and digits (as the page's norm)
func norm(s string) string {
	s = strings.NewReplacer("ä", "ae", "ö", "oe", "ü", "ue", "ß", "ss", "Ä", "ae", "Ö", "oe", "Ü", "ue").Replace(strings.ToLower(s))
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == ' ' {
			return r
		}
		return ' '
	}, s)
}

// raeumeVon: the plan's rooms of one of Homes' rooms: those whose `bereich` is its id (an open plan's parts are
// one room for Homes), else the one of its name, else the only one sharing its first four letters
func raeumeVon(g planGeschoss, id, name string) []planRaum {
	var out []planRaum
	for _, r := range g.Raeume {
		if r.Bereich == id && (r.Begehbar == nil || *r.Begehbar) {
			out = append(out, r)
		}
	}
	if len(out) > 0 {
		return out
	}
	var anfang []planRaum
	for _, r := range g.Raeume {
		n := strings.ReplaceAll(norm(r.Name), " ", "")
		switch {
		case r.Bereich != "":
		case n == strings.ReplaceAll(norm(name), " ", "") || n == strings.ReplaceAll(norm(id), " ", ""):
			return []planRaum{r}
		case len(n) >= 4 && (strings.HasPrefix(strings.ReplaceAll(norm(name), " ", ""), n[:4])):
			anfang = append(anfang, r)
		}
	}
	if len(anfang) == 1 {
		return anfang
	}
	return nil
}

// kante: one side of a room's outline, seen from inside: start, direction, inward normal, length
type kante struct {
	a, u, n pt
	l       float64
	raum    int
	offen   []bool // per 10 cm: no wall behind (the open side to another part of the same room)
}

// raum is one of Homes' rooms on the plan: its parts, their sides, and what must stay free
type raum struct {
	teile       []planRaum
	kanten      []kante
	sperren     []sperre
	fenster     []merkmal
	tueren      []merkmal
	kamin       *rechteck
	decke       float64
	gestellt    []gestellt
	alle        []moebel
	mitteP      *pt
	eng         bool // the walk between the doors may be narrower (a small room)
	engGestellt int
	netz        *netz
}

type merkmal struct {
	k      int // its side
	s      float64
	durch  float64 // where along it one walks through
	o      oeffnung
	aussen bool
}

// sperre: a place nothing may take, between two heights; teppich: a carpet neither
type sperre struct {
	r       rechteck
	z0, z1  float64
	teppich bool
	was     string
}

func (r *raum) drin(p pt) int {
	for i, t := range r.teile {
		if innen(p, t.Umriss) {
			return i
		}
	}
	return -1
}

func neuerRaum(g planGeschoss, teile []planRaum, alle []planRaum) *raum {
	r := &raum{teile: teile, decke: g.Hoehe}
	if r.decke <= 0 {
		r.decke = 2.5
	}
	r.kantenBauen()
	r.oeffnungen(g, alle)
	r.festes(g)
	return r
}

// kantenBauen: every side of the room's outline, with its inward normal and where it is open to another part
func (r *raum) kantenBauen() {
	for i, t := range r.teile {
		for j := range t.Umriss {
			a, b := t.Umriss[j], t.Umriss[(j+1)%len(t.Umriss)]
			l := dist(a, b)
			if l < 0.2 {
				continue
			}
			u := pt{(b[0] - a[0]) / l, (b[1] - a[1]) / l}
			n := pt{-u[1], u[0]}
			if m := add(add(a, u, l/2), n, 0.05); !innen(m, t.Umriss) {
				n = pt{u[1], -u[0]}
			}
			k := kante{a: a, u: u, n: n, l: l, raum: i}
			for s := 0.05; s < l; s += 0.1 {
				k.offen = append(k.offen, r.drin(add(add(a, u, s), n, -0.15)) >= 0)
			}
			r.kanten = append(r.kanten, k)
		}
	}
}

// oeffnungen: windows keep their strip free above a low thing, doors their swing, and the walk between doors
func (r *raum) oeffnungen(g planGeschoss, alle []planRaum) {
	draussen := func(p pt) bool { // beyond an opening: no room of the plan, or one in the open
		for _, t := range alle {
			if innen(p, t.Umriss) {
				return t.Aussen
			}
		}
		return true
	}
	for _, f := range g.Fenster {
		if k, s, ok := r.anKante(f.Pos); ok {
			r.fenster = append(r.fenster, merkmal{k: k, s: s, o: f})
			kk := r.kanten[k]
			z0 := math.Max(f.Bruestung, 0.9) // low furniture may stand before a glass front, nothing tall
			r.sperren = append(r.sperren, sperre{r: rechteck{c: add(add(kk.a, kk.u, s), kk.n, 0.04), w: math.Atan2(kk.u[1], kk.u[0]), b: f.Breite, t: 0.08}, z0: z0, z1: f.Bruestung + f.Hoehe, was: "Fenster"})
		}
	}
	for _, d := range g.Tueren {
		k, s, ok := r.anKante(d.Pos)
		if !ok {
			continue
		}
		kk := r.kanten[k]
		durch := s
		if d.Fluegel != nil {
			durch = (d.Fluegel[0]-kk.a[0])*kk.u[0] + (d.Fluegel[1]-kk.a[1])*kk.u[1]
		}
		r.tueren = append(r.tueren, merkmal{k: k, s: s, durch: durch, o: d, aussen: draussen(add(d.Pos, kk.n, -0.4))})
		tief := math.Max(0.9, d.Breite) // its swing, or the passage on the side it does not swing to
		if d.Nach != nil && d.Nach[0]*kk.n[0]+d.Nach[1]*kk.n[1] < 0 || d.Art == "schiebetuer" {
			tief = 0.8
		}
		r.sperren = append(r.sperren, sperre{r: rechteck{c: add(add(kk.a, kk.u, s), kk.n, tief/2), w: math.Atan2(kk.u[1], kk.u[0]), b: d.Breite + 0.1, t: tief}, z1: 2.2, was: "Tür"})
	}
}

// festes: the stair's foot and the Kamin
func (r *raum) festes(g planGeschoss) {
	for _, t := range g.Treppen { // a stair of this room (beside it, within 10 cm), its foot kept free
		x0, y0, x1, y1 := rahmenVon(t.Umriss)
		if !slices.ContainsFunc([]pt{{x0 - 0.1, y0 - 0.1}, {x1 + 0.1, y0 - 0.1}, {x1 + 0.1, y1 + 0.1}, {x0 - 0.1, y1 + 0.1}, {(x0 + x1) / 2, (y0 + y1) / 2}}, func(p pt) bool { return r.drin(p) >= 0 }) {
			continue
		}
		r.sperren = append(r.sperren, sperre{r: rechteck{c: pt{(x0 + x1) / 2, (y0 + y1) / 2}, b: x1 - x0 + 1.0, t: y1 - y0 + 1.0}, z1: 9, teppich: true, was: "Treppe"})
	}
	for _, w := range g.Waende {
		if !strings.Contains(w.ID, "kamin") && !strings.Contains(w.ID, "schornstein") {
			continue
		}
		l := dist(w.A, w.B)
		k := rechteck{c: pt{(w.A[0] + w.B[0]) / 2, (w.A[1] + w.B[1]) / 2}, w: math.Atan2(w.B[1]-w.A[1], w.B[0]-w.A[0]), b: l, t: w.Dicke}
		if r.naheKante(k.c) < 1.0 {
			r.kamin = &k
			r.sperren = append(r.sperren, sperre{r: rechteck{c: k.c, w: k.w, b: l + 0.2, t: w.Dicke + 0.2}, z1: 9, teppich: true, was: "Kamin"})
		}
	}
}

// anKante: the side an opening sits in (within its wall's half thickness), and where along it
func (r *raum) anKante(p pt) (int, float64, bool) {
	best, bs, bd := -1, 0.0, 0.3
	for i, k := range r.kanten {
		s := (p[0]-k.a[0])*k.u[0] + (p[1]-k.a[1])*k.u[1]
		if s < -0.1 || s > k.l+0.1 {
			continue
		}
		if d := math.Abs((p[0]-k.a[0])*k.n[0] + (p[1]-k.a[1])*k.n[1]); d < bd {
			best, bs, bd = i, s, d
		}
	}
	return best, bs, best >= 0
}

func (r *raum) naheKante(p pt) float64 {
	d := math.Inf(1)
	for _, t := range r.teile {
		d = math.Min(d, randAbstand(p, t.Umriss))
	}
	return d
}

// wandAn: the side is a wall (not open) from s0 to s1
func (k kante) wandAn(s0, s1 float64) bool {
	for i, o := range k.offen {
		if s := 0.05 + float64(i)*0.1; o && s > s0-0.05 && s < s1+0.05 {
			return false
		}
	}
	return s0 >= -0.01 && s1 <= k.l+0.01
}

// frei: the box may stand there (inside, clear of every sperre and every placed thing of the same heights)
func (r *raum) frei(x rechteck, z0, z1 float64, art string) bool {
	teppich := art == "teppich"
	klein := x
	klein.b, klein.t = math.Max(0.01, x.b-0.02), math.Max(0.01, x.t-0.02)
	ps := append(klein.ecken(), x.c)
	e := klein.ecken()
	for i := range e {
		ps = append(ps, pt{(e[i][0] + e[(i+1)%4][0]) / 2, (e[i][1] + e[(i+1)%4][1]) / 2})
	}
	for _, p := range ps {
		if r.drin(p) < 0 {
			return false
		}
	}
	for _, s := range r.sperren {
		if art == "lampe" && s.was == "Tür" {
			continue // a lamp hangs over the door's swing
		}
		if (!teppich || s.teppich) && z0 < s.z1 && s.z0 < z1 && ueberlappt(x, s.r) {
			return false
		}
	}
	for _, g := range r.gestellt {
		if art == "heizung" && g.art != art && g.h <= 0.9 || g.art == "heizung" && art != g.art && z1 <= 0.9 || art == "lampe" && g.art == art {
			continue // a low thing may stand before a radiator; two lamps may hang together
		}
		if (teppich == (g.art == "teppich")) && z0 < g.ab+g.h && g.ab < z1 && ueberlappt(x, g.r) {
			return false
		}
	}
	return z1 <= r.decke+0.01
}

// kandidat is one place a thing may take: its box, the side it stands at (-1: free in the room)
type kandidat struct {
	r rechteck
	k int
	s float64
}

// anWand: every place along the room's walls, 10 cm apart, the thing's back to the wall
func (r *raum) anWand(b, t float64, nur func(int) bool) []kandidat {
	var out []kandidat
	for i, k := range r.kanten {
		if nur != nil && !nur(i) {
			continue
		}
		for s := b / 2; s <= k.l-b/2+1e-9; s += 0.1 {
			if k.wandAn(s-b/2, s+b/2) {
				out = append(out, kandidat{r: rechteck{c: add(add(k.a, k.u, s), k.n, t/2+0.02), w: math.Atan2(k.u[1], k.u[0]), b: b, t: t}, k: i, s: s})
			}
		}
	}
	return out
}

// imRaum: every place in the room on a 10 cm grid, in the given angles
func (r *raum) imRaum(b, t float64, winkel ...float64) []kandidat {
	var alle []pt
	for _, tl := range r.teile {
		alle = append(alle, tl.Umriss...)
	}
	x0, y0, x1, y1 := rahmenVon(alle)
	var out []kandidat
	for x := x0 + 0.05; x < x1; x += 0.1 {
		for y := y0 + 0.05; y < y1; y += 0.1 {
			if r.drin(pt{x, y}) >= 0 {
				for _, w := range winkel {
					out = append(out, kandidat{r: rechteck{c: pt{x, y}, w: w, b: b, t: t}, k: -1})
				}
			}
		}
	}
	return out
}

// achsenWinkel: the angles of the room's long and short side
func (r *raum) achsenWinkel() []float64 {
	best, l := 0.0, 0.0
	for _, k := range r.kanten {
		if k.l > l {
			best, l = math.Atan2(k.u[1], k.u[0]), k.l
		}
	}
	return []float64{best, best + math.Pi/2}
}

// bester: the free place of the lowest score; ok false if none is free
func (r *raum) bester(ks []kandidat, z0, z1 float64, art string, score func(kandidat) float64) (kandidat, bool) {
	slices.SortStableFunc(ks, func(a, b kandidat) int { return cmpF(score(a), score(b)) })
	for _, k := range ks {
		if r.frei(k.r, z0, z1, art) && (z0 >= 1.0 || art == "teppich" || art == "lampe" || r.wegFrei(k.r)) {
			return k, true
		}
	}
	return kandidat{}, false
}

func cmpF(a, b float64) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// netz: the room's floor in 10 cm cells, to find whether one still walks from every door to every other
type netz struct {
	x0, y0 float64
	nx, ny int
	frei   []bool // inside the room, a body's half width from its walls
	belegt []bool // and not under what stands (as far as r.gestellt went)
	stand  int
	von    []int // the cell in front of each door
}

const netzSchritt, schulter = 0.1, 0.3 // m: a cell; half a walking body's width (the walk is 60 cm, narrower 40)

func (r *raum) netzBauen() *netz {
	x0, y0, x1, y1 := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, t := range r.teile {
		a, b, c, d := rahmenVon(t.Umriss)
		x0, y0, x1, y1 = math.Min(x0, a), math.Min(y0, b), math.Max(x1, c), math.Max(y1, d)
	}
	n := &netz{x0: x0, y0: y0, nx: int((x1-x0)/netzSchritt) + 1, ny: int((y1-y0)/netzSchritt) + 1}
	n.frei = make([]bool, n.nx*n.ny)
	for i := range n.frei {
		p := n.punkt(i)
		n.frei[i] = !slices.ContainsFunc([]pt{{0, 0}, {0.2, 0}, {-0.2, 0}, {0, 0.2}, {0, -0.2}}, func(d pt) bool { return r.drin(add(p, d, 1)) < 0 }) && !slices.ContainsFunc(r.sperren, func(s sperre) bool {
			return (s.was == "Treppe" || s.was == "Kamin") && innerhalb(p, s.r, 0)
		})
	}
	for _, d := range r.tueren {
		k := r.kanten[d.k]
		n.von = append(n.von, n.zelle(add(add(k.a, k.u, d.durch), k.n, schulter+0.05)))
	}
	n.stand = -1
	return n
}

func (n *netz) punkt(i int) pt {
	return pt{n.x0 + (float64(i%n.nx)+0.5)*netzSchritt, n.y0 + (float64(i/n.nx)+0.5)*netzSchritt}
}

func (n *netz) zelle(p pt) int {
	x, y := int((p[0]-n.x0)/netzSchritt), int((p[1]-n.y0)/netzSchritt)
	return clampI(y, 0, n.ny-1)*n.nx + clampI(x, 0, n.nx-1)
}

func clampI(v, lo, hi int) int { return max(lo, min(hi, v)) }

// innerhalb: p within rect x grown by rand on every side
func innerhalb(p pt, x rechteck, rand float64) bool {
	u, d := pt{math.Cos(x.w), math.Sin(x.w)}, pt{p[0] - x.c[0], p[1] - x.c[1]}
	return math.Abs(d[0]*u[0]+d[1]*u[1]) <= x.b/2+rand && math.Abs(-d[0]*u[1]+d[1]*u[0]) <= x.t/2+rand
}

// sperrt marks the cells a box on the floor takes from the walk
func (n *netz) sperrt(feld []bool, x rechteck, rand float64) {
	h := (x.b+x.t)/2 + rand
	for y := max(0, int((x.c[1]-h-n.y0)/netzSchritt)); y < n.ny && n.y0+float64(y)*netzSchritt < x.c[1]+h; y++ {
		for xi := max(0, int((x.c[0]-h-n.x0)/netzSchritt)); xi < n.nx && n.x0+float64(xi)*netzSchritt < x.c[0]+h; xi++ {
			if i := y*n.nx + xi; feld[i] && innerhalb(n.punkt(i), x, rand) {
				feld[i] = false
			}
		}
	}
}

// wegFrei: with x standing there, one still walks from every door of the room to every other (60 cm wide, in a
// small room 40); what stands already and blocks it anyway does not count against x
func (r *raum) wegFrei(x rechteck) bool {
	if len(r.tueren) < 2 {
		return true
	}
	if r.netz == nil {
		r.netz = r.netzBauen()
	}
	n := r.netz
	rand := schulter
	if r.eng {
		rand = 0.2
	}
	if n.stand != len(r.gestellt) || r.eng {
		n.belegt = slices.Clone(n.frei)
		for _, g := range r.gestellt {
			if g.ab < 1.0 && g.art != "teppich" && g.art != "lampe" {
				n.sperrt(n.belegt, g.r, rand)
			}
		}
		n.stand = len(r.gestellt)
		if r.eng {
			n.stand = -1
		}
	}
	vorher := n.erreicht(n.belegt)
	feld := slices.Clone(n.belegt)
	n.sperrt(feld, x, rand)
	return n.erreicht(feld) >= vorher
}

// erreicht: how many doors one reaches from the first one
func (n *netz) erreicht(feld []bool) int {
	seen := make([]bool, len(feld))
	start := n.von[0]
	q := []int{start}
	seen[start] = true
	for len(q) > 0 {
		i := q[0]
		q = q[1:]
		x := i % n.nx
		for _, j := range []int{i - 1, i + 1, i - n.nx, i + n.nx} {
			if j < 0 || j >= len(feld) || (j == i-1 && x == 0) || (j == i+1 && x == n.nx-1) || seen[j] || !feld[j] && !slices.Contains(n.von, j) {
				continue
			}
			seen[j] = true
			q = append(q, j)
		}
	}
	z := 0
	for _, v := range n.von {
		if seen[v] {
			z++
		}
	}
	return z
}
