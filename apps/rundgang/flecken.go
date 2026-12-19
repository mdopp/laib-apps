package main

// Where Robert never gets (karte.go), per room: what stands there. The room on a 5 cm grid (the robot's own
// pixel), each cell inside the room either cleaned or not; what lies within 10 cm of a traced wall (or a stair) is
// the wall, not furniture. What is left, opened once (a cell stays with all four neighbours; noise and thin seams go),
// falls into blobs: one big enough (0.15 m²) and not thin along a wall is a footprint — an L (an empty corner of
// its rectangle), a long one along a wall (a cupboard), a rectangle. The tiny ones are legs: four and more close
// together are a table with its chairs. Then each blob takes the thing of the room it fits best (zuordnen): its kind,
// its size, how near the rules would have put it; a big blob nothing fits is „Unbekanntes Möbelstück“. Every
// decision is a '[rundgang] {"ereignis":"karte" | "zuordnung", …}' line.

import (
	"math"
	"slices"
	"strconv"
	"strings"
)

const (
	zelle      = 0.05 // m: a cell, the robot's pixel
	wandRand   = 0.10 // m from a traced wall's face: the wall
	kleinM2    = 0.15 // a blob smaller than this is noise or a leg
	beinM2     = 0.02 // a leg: at most this
	unbekannt  = 0.5  // m²: an unmatched blob bigger than this is drawn as a thing nobody named
	maxKosten  = 1.6  // a match costlier than this is none
	nichtDaAnt = 0.4  // a room the robot cleaned less of than this is not judged
)

// fleck is one footprint on the robot's map: its kind (L, lang, rechteck, beine), its rectangle (w along its long
// side b), its area, an L's outline
type fleck struct {
	nr      int
	art     string
	r       rechteck
	flaeche float64
	umriss  []pt
}

// kartenEintrag is one '[rundgang] karte' or 'zuordnung' line
type kartenEintrag struct {
	Ereignis  string  `json:"ereignis"`
	Raum      string  `json:"raum"`
	Fleck     int     `json:"fleck,omitempty"`
	Art       string  `json:"art,omitempty"`
	Ding      string  `json:"ding,omitempty"`
	X         float64 `json:"x,omitempty"`
	Y         float64 `json:"y,omitempty"`
	B         float64 `json:"b,omitempty"`
	T         float64 `json:"t,omitempty"`
	Grad      float64 `json:"grad,omitempty"`
	Flaeche   float64 `json:"flaeche,omitempty"`
	Kosten    float64 `json:"kosten,omitempty"`
	Befahren  float64 `json:"befahren,omitempty"`
	Verworfen string  `json:"verworfen,omitempty"`
	Grund     string  `json:"grund,omitempty"`
}

// raster is the room on the grid: inside, the wall's band, not cleaned
type raster struct {
	x0, y0       float64
	nx, ny       int
	innen, rand_ []bool
	belegt       []bool
}

func (g *raster) p(i int) pt {
	return pt{g.x0 + (float64(i%g.nx)+0.5)*zelle, g.y0 + (float64(i/g.nx)+0.5)*zelle}
}

// nachbarn: the four (or eight) cells around i on the grid
func (g *raster) nachbarn(i int, acht bool) []int {
	x, y := i%g.nx, i/g.nx
	var out []int
	for dy := -1; dy <= 1; dy++ {
		for dx := -1; dx <= 1; dx++ {
			if (dx == 0 && dy == 0) || (!acht && dx != 0 && dy != 0) || x+dx < 0 || x+dx >= g.nx || y+dy < 0 || y+dy >= g.ny {
				continue
			}
			out = append(out, (y+dy)*g.nx+x+dx)
		}
	}
	return out
}

// teile: the connected parts of the cells set in m
func (g *raster) teile(m []bool, acht bool) [][]int {
	seen := make([]bool, len(m))
	var out [][]int
	for i := range m {
		if !m[i] || seen[i] {
			continue
		}
		q, teil := []int{i}, []int{}
		seen[i] = true
		for len(q) > 0 {
			j := q[0]
			q = q[1:]
			teil = append(teil, j)
			for _, k := range g.nachbarn(j, acht) {
				if m[k] && !seen[k] {
					seen[k] = true
					q = append(q, k)
				}
			}
		}
		out = append(out, teil)
	}
	return out
}

// rasterBauen: the room's cells, which are the wall's band (a traced wall's face or a stair within wandRand), which
// the robot did not clean
func (r *raum) rasterBauen(k *karte, g planGeschoss) *raster {
	var alle []pt
	for _, t := range r.teile {
		alle = append(alle, t.Umriss...)
	}
	x0, y0, x1, y1 := rahmenVon(alle)
	ra := &raster{x0: x0, y0: y0, nx: int(math.Ceil((x1 - x0) / zelle)), ny: int(math.Ceil((y1 - y0) / zelle))}
	n := ra.nx * ra.ny
	ra.innen, ra.rand_, ra.belegt = make([]bool, n), make([]bool, n), make([]bool, n)
	for i := range n {
		p := ra.p(i)
		if ra.innen[i] = r.drin(p) >= 0; !ra.innen[i] {
			continue
		}
		ra.belegt[i] = !k.bei(p)
		for _, w := range g.Waende {
			if abstandStrecke(p, w.A, w.B)-w.Dicke/2 < wandRand {
				ra.rand_[i] = true
				break
			}
		}
		for _, t := range g.Treppen {
			if innen(p, t.Umriss) || randAbstand(p, t.Umriss) < wandRand {
				ra.rand_[i] = true
			}
		}
	}
	return ra
}

func abstandStrecke(p, a, b pt) float64 {
	l := dist(a, b)
	if l < 1e-9 {
		return dist(p, a)
	}
	u := pt{(b[0] - a[0]) / l, (b[1] - a[1]) / l}
	s := clamp((p[0]-a[0])*u[0]+(p[1]-a[1])*u[1], 0, l)
	return dist(p, add(a, u, s))
}

// flecken: the room's footprints on the robot's map, and a line for each blob (kept or why not)
func (r *raum) flecken(name string, k *karte, g planGeschoss) ([]fleck, []kartenEintrag) {
	ra := r.rasterBauen(k, g)
	innenN, frei, frei2 := 0, 0, 0
	maske := make([]bool, len(ra.innen))
	for i, in := range ra.innen {
		if in {
			innenN++
			if !ra.belegt[i] {
				frei++
			}
			if !ra.rand_[i] {
				frei2++
			}
		}
		maske[i] = in && ra.belegt[i] && !ra.rand_[i]
	}
	if innenN == 0 {
		return nil, nil
	}
	anteil := float64(frei) / float64(innenN)
	kopf := kartenEintrag{Ereignis: "karte", Raum: name, Befahren: rund(anteil)}
	if anteil < nichtDaAnt {
		kopf.Grund = "der Sauger war kaum in diesem Raum: die Möbel stehen nach den Regeln"
		return nil, []kartenEintrag{kopf}
	}
	log := []kartenEintrag{kopf}
	var fs []fleck
	var beine []pt
	for _, teil := range ra.teile(maske, true) {
		if float64(len(teil))*zelle*zelle <= beinM2 {
			beine = append(beine, schwerpunkt(ra, teil))
		}
	}
	for _, teil := range ra.teile(oeffnen(ra, maske), false) {
		f, e := ra.beurteilen(name, teil, frei2)
		if e.Verworfen != "" {
			if f.flaeche >= 0.05 {
				log = append(log, e)
			}
			continue
		}
		f.nr = len(fs) + 1
		e.Fleck = f.nr
		fs = append(fs, f)
		log = append(log, e)
	}
	for _, c := range haufen(beine, 0.8) {
		if len(c) < 4 {
			continue
		}
		rr := kleinstesRechteck(c, 0.1)
		if rr.b < 0.6 {
			continue
		}
		f := fleck{nr: len(fs) + 1, art: "beine", r: rr, flaeche: rr.b * rr.t}
		fs = append(fs, f)
		log = append(log, kartenEintrag{Ereignis: "karte", Raum: name, Fleck: f.nr, Art: "beine", X: rund(rr.c[0]), Y: rund(rr.c[1]), B: rund(rr.b), T: rund(rr.t),
			Grad: math.Round(rr.w * 180 / math.Pi), Grund: strconv.Itoa(len(c)) + " Beine"})
	}
	return fs, log
}

// beurteilen: one blob's rectangle and kind, or why it is none (Verworfen): too small, the wall, the room's half
func (ra *raster) beurteilen(name string, teil []int, frei int) (fleck, kartenEintrag) {
	f := fleck{flaeche: float64(len(teil)) * zelle * zelle}
	ps := make([]pt, len(teil))
	amRand := false
	for j, i := range teil {
		ps[j] = ra.p(i)
		amRand = amRand || slices.ContainsFunc(ra.nachbarn(i, true), func(n int) bool { return ra.rand_[n] })
	}
	f.r = kleinstesRechteck(ps, zelle)
	e := kartenEintrag{Ereignis: "karte", Raum: name, X: rund(f.r.c[0]), Y: rund(f.r.c[1]), B: rund(f.r.b), T: rund(f.r.t), Grad: math.Round(f.r.w * 180 / math.Pi), Flaeche: rund(f.flaeche)}
	switch {
	case f.flaeche < kleinM2:
		e.Verworfen = "klein"
	case f.r.t < 0.12 || amRand && f.r.t < 0.2:
		e.Verworfen = "wand"
	case f.flaeche > 0.5*float64(frei)*zelle*zelle:
		e.Verworfen = "unbefahren"
		e.Grund = "mehr als die Hälfte des Raums: dort war der Sauger nicht, eine Tür war zu"
	default:
		f.art, f.umriss = formVonFleck(ps, f.r, f.flaeche)
		e.Art = f.art
	}
	return f, e
}

func schwerpunkt(ra *raster, teil []int) pt {
	var c pt
	for _, i := range teil {
		p := ra.p(i)
		c[0] += p[0] / float64(len(teil))
		c[1] += p[1] / float64(len(teil))
	}
	return c
}

// oeffnen: erode once (a cell stays with its four neighbours), then grow back inside the mask
func oeffnen(ra *raster, m []bool) []bool {
	er := make([]bool, len(m))
	for i := range m {
		er[i] = m[i] && len(ra.nachbarn(i, false)) == 4 && !slices.ContainsFunc(ra.nachbarn(i, false), func(n int) bool { return !m[n] })
	}
	out := make([]bool, len(m))
	for i := range m {
		out[i] = m[i] && (er[i] || slices.ContainsFunc(ra.nachbarn(i, true), func(n int) bool { return er[n] }))
	}
	return out
}

// haufen: points within d of each other, chained
func haufen(ps []pt, d float64) [][]pt {
	seen := make([]bool, len(ps))
	var out [][]pt
	for i := range ps {
		if seen[i] {
			continue
		}
		seen[i] = true
		c, q := []pt{}, []int{i}
		for len(q) > 0 {
			j := q[0]
			q = q[1:]
			c = append(c, ps[j])
			for k := range ps {
				if !seen[k] && dist(ps[j], ps[k]) <= d {
					seen[k] = true
					q = append(q, k)
				}
			}
		}
		out = append(out, c)
	}
	return out
}

// kleinstesRechteck: the smallest rectangle around the points (each a cell of side s), w along its longer side
func kleinstesRechteck(ps []pt, s float64) rechteck {
	best, fl := rechteck{}, math.Inf(1)
	for g := 0; g < 90; g++ {
		w := float64(g) * math.Pi / 180
		u, n := pt{math.Cos(w), math.Sin(w)}, pt{-math.Sin(w), math.Cos(w)}
		lo1, hi1 := spanne(ps, u)
		lo2, hi2 := spanne(ps, n)
		b, t := hi1-lo1+s, hi2-lo2+s
		if b*t < fl-1e-9 {
			fl = b * t
			m1, m2 := (lo1+hi1)/2, (lo2+hi2)/2
			best = rechteck{c: pt{u[0]*m1 + n[0]*m2, u[1]*m1 + n[1]*m2}, w: w, b: b, t: t}
		}
	}
	if best.t > best.b {
		best.b, best.t, best.w = best.t, best.b, best.w+math.Pi/2
	}
	if best.w > math.Pi/2 {
		best.w -= math.Pi
	}
	return best
}

// formVonFleck: an L (an empty corner of a fifth of its rectangle or more, each side 30 cm), a long one (40 to 75
// cm deep, 80 cm and longer), else a rectangle
func formVonFleck(ps []pt, r rechteck, flaeche float64) (string, []pt) {
	if flaeche/(r.b*r.t) < 0.8 {
		if u := lUmriss(ps, r); u != nil {
			return "L", u
		}
	}
	if r.t <= 0.75 && r.b >= 0.8 {
		return "lang", nil
	}
	return "rechteck", nil
}

// lUmriss: the rectangle without its largest empty corner, as six points; nil when no corner is empty enough
func lUmriss(ps []pt, r rechteck) []pt {
	nb, nt := int(math.Round(r.b/zelle)), int(math.Round(r.t/zelle))
	if nb < 2 || nt < 2 {
		return nil
	}
	voll := make([]bool, nb*nt)
	u, n := r.achsen()
	for _, p := range ps {
		d := pt{p[0] - r.c[0], p[1] - r.c[1]}
		i := clampI(int((d[0]*u[0]+d[1]*u[1]+r.b/2)/zelle), 0, nb-1)
		j := clampI(int((d[0]*n[0]+d[1]*n[1]+r.t/2)/zelle), 0, nt-1)
		voll[j*nb+i] = true
	}
	bestA, bw, bh, bsx, bsy := 0, 0, 0, 1.0, 1.0
	for _, sx := range []float64{-1, 1} {
		for _, sy := range []float64{-1, 1} {
			h := nt
			for wi := 1; wi <= nb; wi++ {
				i := map[bool]int{true: wi - 1, false: nb - wi}[sx < 0]
				run := 0
				for run < h {
					j := map[bool]int{true: run, false: nt - 1 - run}[sy < 0]
					if voll[j*nb+i] {
						break
					}
					run++
				}
				h = min(h, run)
				if wi*h > bestA {
					bestA, bw, bh, bsx, bsy = wi*h, wi, h, sx, sy
				}
			}
		}
	}
	cw, ch := float64(bw)*zelle, float64(bh)*zelle
	if float64(bestA) < 0.2*float64(nb*nt) || cw < 0.3 || ch < 0.3 {
		return nil
	}
	b2, t2 := r.b/2, r.t/2
	lokal := []pt{{-b2 + cw, -t2}, {b2, -t2}, {b2, t2}, {-b2, t2}, {-b2, -t2 + ch}, {-b2 + cw, -t2 + ch}}
	var out []pt
	for _, q := range lokal {
		x, y := q[0]*-bsx, q[1]*-bsy // the corner at (sx, sy) is the empty one
		out = append(out, pt{rund(r.c[0] + u[0]*x + n[0]*y), rund(r.c[1] + u[1]*x + n[1]*y)})
	}
	return out
}

// klasse: which footprint a thing of the photos can have: sofa, bett, sessel, tisch, schrank; "" none (a lamp, a
// picture, a carpet, a chair, a plant: the robot's map does not tell them)
func klasse(m moebel) string {
	if sorte(m) != "boden" {
		return ""
	}
	n := norm(m.Name)
	has := func(ws ...string) bool {
		return slices.ContainsFunc(ws, func(w string) bool { return strings.Contains(n, w) })
	}
	switch {
	case m.Art == "sofa" || has("sofa", "couch"):
		return "sofa"
	case m.Art == "bett" || has("bett"):
		return "bett"
	case m.Art == "sessel" || has("sessel"):
		return "sessel"
	case m.Art == "tisch" || m.Art == "schreibtisch" || has("tisch") && !has("tischl"):
		return "tisch"
	case m.Art == "schrank" || m.Art == "regal" || m.Art == "kommode" || has("schrank", "schraenke", "regal", "kommode", "sideboard", "zeile", "unit", "anrichte", "bank", "vitrine"):
		return "schrank"
	}
	return ""
}

// kosten: how badly a thing fits a footprint (its kind, its size, how far the rules would have put it); false: not
func kosten(m moebel, f fleck, rat pt, hatRat bool) (float64, bool) {
	kl := klasse(m)
	b, t, _ := masse(m, sorte(m))
	bonus := 0.0
	switch {
	case kl == "":
		return 0, false
	case f.art == "beine":
		if kl != "tisch" {
			return 0, false
		}
		b, t = f.r.b, f.r.t // the legs say where, not how big
	case f.art == "L":
		n := norm(m.Name)
		if !(kl == "sofa" || kl == "schrank" && (strings.Contains(n, "zeile") || strings.Contains(n, "eck")) || kl == "tisch" && strings.Contains(n, "schreib")) {
			return 0, false
		}
		bonus = map[bool]float64{true: -0.4, false: 0}[kl == "sofa"]
	case kl == "bett" && (f.r.b < 1.8 || f.r.b > 2.4 || f.r.t < 0.8 || f.r.t > 2.1):
		return 0, false
	case f.art == "lang" && kl == "schrank":
		bonus = -0.2
	}
	qb, qt := f.r.b/b, f.r.t/t
	if f.art != "beine" && (qb < 0.55 || qb > 1.8 || qt < 0.55 || qt > 1.8) {
		return 0, false
	}
	weg := 0.2
	if hatRat {
		weg = 0.1 * dist(rat, f.r.c)
	}
	return math.Abs(math.Log(qb)) + math.Abs(math.Log(qt)) + weg + bonus, true
}

// zuordnen: each footprint the thing of the room it fits best, cheapest first; frei says which things may take one
// (not one an admin placed); rat is where the rules alone put each thing
func zuordnen(name string, ms []moebel, fs []fleck, frei func(int) bool, rat map[int]pt) (map[int]fleck, []kartenEintrag) {
	type paar struct {
		i, f int
		k    float64
	}
	var ps []paar
	for i, m := range ms {
		if !frei(i) {
			continue
		}
		for j, f := range fs {
			p, da := rat[i]
			if k, ok := kosten(m, f, p, da); ok && k <= maxKosten {
				ps = append(ps, paar{i, j, k})
			}
		}
	}
	slices.SortStableFunc(ps, func(a, b paar) int { return cmpF(a.k, b.k) })
	out, vergeben := map[int]fleck{}, map[int]bool{}
	var log []kartenEintrag
	for _, p := range ps {
		if _, da := out[p.i]; da || vergeben[p.f] {
			continue
		}
		out[p.i], vergeben[p.f] = fs[p.f], true
		f := fs[p.f]
		log = append(log, kartenEintrag{Ereignis: "zuordnung", Raum: name, Fleck: f.nr, Art: f.art, Ding: ms[p.i].Name, Kosten: rund(p.k), X: rund(f.r.c[0]), Y: rund(f.r.c[1])})
	}
	for j, f := range fs {
		if vergeben[j] {
			continue
		}
		e := kartenEintrag{Ereignis: "zuordnung", Raum: name, Fleck: f.nr, Art: f.art, Flaeche: rund(f.flaeche), X: rund(f.r.c[0]), Y: rund(f.r.c[1])}
		switch {
		case f.art == "beine":
			e.Grund = "Beine ohne Tisch unter den erkannten Dingen"
		case f.flaeche > unbekannt:
			e.Grund = "Unbekanntes Möbelstück"
		default:
			e.Grund = "zu klein für ein unbekanntes Möbelstück"
		}
		log = append(log, e)
	}
	return out, log
}
