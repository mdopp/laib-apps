package main

import (
	"cmp"
	"math"
	"slices"
	"strings"
)

// moebel is a thing of a room as Homes sends it (homes internal/erkennen.Moebel), and where it stands once placed
type moebel struct {
	Name     string   `json:"name"`
	Art      string   `json:"art"`
	Breite   float64  `json:"breite_m"`
	Tiefe    float64  `json:"tiefe_m"`
	Hoehe    float64  `json:"hoehe_m"`
	Vermutet bool     `json:"vermutet,omitempty"`
	Wo       string   `json:"wo,omitempty"`
	Geraet   string   `json:"geraet,omitempty"`
	X        float64  `json:"x"`
	Y        float64  `json:"y"`
	W        float64  `json:"w"`
	Ab       float64  `json:"ab_m"` // its lower edge above the floor: a picture on the wall, a lamp under the ceiling
	Regel    string   `json:"regel"`
	AusKarte bool     `json:"aus_karte,omitempty"` // its footprint is Robert's (flecken.go)
	VonHand  bool     `json:"von_hand,omitempty"`  // an admin put it there (eigen.go)
	Umriss   []pt     `json:"umriss,omitempty"`    // an L's outline from the map, metres
	Form     string   `json:"form,omitempty"`      // the shape the page builds (auswahl.go)
	Anzahl   int      `json:"anzahl,omitempty"`    // how many its name says, 0 for none
	Farbe    string   `json:"farbe,omitempty"`     // its own colour (haus.json einrichtung), over its kind's
	Einricht bool     `json:"einrichtung,omitempty"`
	Anzeige  []string `json:"anzeige,omitempty"` // a sensor's readings (HA entity ids) said on a tap (einrichtung)
	// Schluessel is the name an admin's place is kept under (eigen.go): its name, and where the plan names a thing
	// several times (six „Deckenspot“) its name and its count in the plan's order, „Deckenspot#3“
	Schluessel string `json:"schluessel,omitempty"`
}

// fest is a place decided before the rules: an admin's, or a footprint on Robert's map
type fest struct {
	r                 rechteck
	regel             string
	umriss            []pt
	ausKarte, vonHand bool
}

// woSatz: the models' words for where, read as a relation and what it is to (fenster, tuer, kamin, steinwand,
// wand, treppe, decke, or a word naming another thing); rel "" when the words name none
type woSatz struct {
	rel   string
	ziele []string
}

var (
	woRel = map[string]string{"unter": "unter", "ueber": "ueber", "oberhalb": "ueber", "vor": "vor", "neben": "neben", "hinter": "hinter",
		"um": "um", "auf": "auf", "in": "auf", "an": "an", "am": "an", "bei": "neben", "beim": "neben", "von": "neben", "vom": "neben"}
	woLeer = strings.Fields("der die das dem den des ein eine einem einer und im sowie mit herum linken rechten hinteren vorderen " +
		"dunklen hellen grossen kleinen bzw bild 1 2 3 hand haengend eingebaut seite raum raumes bereich")
	// photo words: where the camera stood, not where the thing is (read past)
	woFoto = strings.Fields("links rechts vorne hinten vordergrund hintergrund oben unten mitte mittig zentral")
)

func woLesen(wo string) woSatz {
	ws := strings.Fields(norm(wo))
	var w woSatz
	for i, x := range ws {
		if r, ok := woRel[x]; ok && (w.rel == "" || w.rel == "an" && r != "an") {
			if r == "auf" && i+2 < len(ws) && ws[i+2] == "boden" {
				continue
			}
			w = woSatz{rel: r, ziele: woZiele(ws[i+1:])}
		}
	}
	return woSonder(ws, w)
}

// woZiele: the words after a relation, up to the next one, without the filler and the photo words
func woZiele(ws []string) []string {
	var z []string
	for _, y := range ws {
		if _, rel := woRel[y]; rel {
			break
		}
		if !slices.Contains(woLeer, y) && !slices.Contains(woFoto, y) {
			z = append(z, zielVon(y))
		}
	}
	return z
}

// woSonder: the ceiling, a corner and the middle say it without a relation of their own
func woSonder(ws []string, w woSatz) woSatz {
	ecke := slices.ContainsFunc(ws, func(x string) bool { return strings.Contains(x, "ecke") && !strings.HasSuffix(x, "decke") })
	switch {
	case slices.Contains(ws, "decke") && (w.rel == "" || w.rel == "an"):
		w = woSatz{rel: "decke"}
	case ecke && (w.rel == "" || w.rel == "an" || w.rel == "auf"):
		w = woSatz{rel: "ecke"}
	case (w.rel == "" || w.rel == "an" && len(w.ziele) == 0) && slices.ContainsFunc(ws, func(x string) bool { return x == "mitte" || x == "mittig" || x == "zentral" }):
		w = woSatz{rel: "mitte"}
	}
	return w
}

// zielVon: a word as what the plan knows, else the word itself (another thing)
func zielVon(y string) string {
	switch {
	case strings.Contains(y, "fenster") || strings.Contains(y, "glasfront"):
		return "fenster"
	case strings.HasSuffix(y, "tuer"):
		return "tuer"
	case strings.Contains(y, "kamin") || y == "ofen":
		return "kamin"
	case strings.Contains(y, "steinwand"):
		return "steinwand"
	case strings.HasSuffix(y, "wand"):
		return "wand"
	case strings.HasPrefix(y, "treppe"):
		return "treppe"
	case y == "decke":
		return "decke"
	}
	return y
}

var planZiele = []string{"fenster", "tuer", "kamin", "steinwand", "wand", "treppe", "decke"}

// stamm: a word without its ending, to find a thing by it (Tisch, Tische; Arbeitsfläche, Arbeitsflaeche)
func stamm(w string) string {
	for _, e := range []string{"en", "e", "n", "s"} {
		if len(w)-len(e) >= 4 && strings.HasSuffix(w, e) {
			return w[:len(w)-len(e)]
		}
	}
	return w
}

// sorte: how a thing is placed, from its name and kind
func sorte(m moebel) string {
	n := norm(m.Name)
	kopf := "" // the head of its first name: the last word before a preposition (Homes' erkennen.formen)
	for _, w := range strings.Fields(norm(strings.Split(m.Name, "/")[0])) {
		if _, rel := woRel[w]; rel && kopf != "" {
			break
		}
		kopf = w
	}
	has := func(ws ...string) bool {
		return slices.ContainsFunc(ws, func(w string) bool { return strings.Contains(n, w) })
	}
	switch {
	case slices.Contains([]string{"fenster", "tuer", "schiebetuer", "glasfront", "steinwand", "wand", "treppe", "kamin", "decke", "boden"}, kopf):
		return "plan"
	case m.Art == "teppich" || has("laeufer"):
		return "teppich"
	case m.Art == "lampe" && !has("steh", "tischl"):
		return "lampe"
	case has("bild", "gemaelde", "spiegel", "pinnwand", "fotowand", "poster", "dekoration", "messer", "uhr"):
		return "flach"
	case has("heizkoerper", "radiator", "heizung"):
		return "heizung"
	case has("oberschr", "haengeschr", "wandregal", "oben)", "schraenke oben") || strings.Contains(norm(m.Wo), "ueber der arbeits"):
		return "oben"
	}
	return "boden"
}

// masse: the thing's size clamped to its kind's sane range; width along its back, never shallower than deep
func masse(m moebel, art string) (b, t, h float64) {
	b, t, h = m.Breite, m.Tiefe, m.Hoehe
	if art == "flach" { // a picture: flat on the wall, its two larger sizes are width and height
		d := []float64{b, t, h}
		slices.Sort(d)
		return math.Max(0.2, math.Min(d[1], 2.5)), 0.04, math.Max(0.2, math.Min(d[2], 2.0))
	}
	if t > b {
		b, t = t, b
	}
	r, ok := grenzen[m.Art]
	if !ok {
		r = [6]float64{0.1, 3.5, 0.05, 1.5, 0.02, 2.6}
	}
	return clamp(b, r[0], r[1]), clamp(t, r[2], r[3]), clamp(h, r[4], r[5])
}

// grenzen per kind: width, depth and height, each from and to
var grenzen = map[string][6]float64{
	"sofa": {1.2, 3.2, 0.7, 2.2, 0.6, 1.0}, "sessel": {0.6, 1.1, 0.6, 1.1, 0.7, 1.1}, "tisch": {0.4, 3.0, 0.4, 1.4, 0.35, 0.8},
	"schreibtisch": {0.8, 2.0, 0.4, 0.9, 0.7, 0.8}, "stuhl": {0.35, 0.6, 0.35, 0.6, 0.7, 1.1}, "schrank": {0.3, 3.5, 0.3, 0.7, 0.4, 2.4},
	"regal": {0.2, 3.0, 0.15, 0.6, 0.3, 2.4}, "kommode": {0.5, 2.5, 0.3, 0.6, 0.5, 1.2}, "pflanze": {0.2, 1.0, 0.2, 1.0, 0.2, 2.5},
	"teppich": {0.5, 4.0, 0.4, 3.5, 0.01, 0.03}, "lampe": {0.1, 0.8, 0.1, 0.8, 0.1, 0.8}, "fernseher": {0.5, 2.2, 0.05, 0.5, 0.3, 1.3},
	"herd": {0.4, 0.9, 0.3, 0.7, 0.05, 2.0}, "bett": {0.9, 2.2, 1.9, 2.2, 0.3, 1.0},
}

func clamp(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

// gestellt: a placed thing (several for chairs around a table, two pendants)
type gestellt struct {
	m     moebel
	i     int // its index in the room's list
	r     rechteck
	n     pt // the side it faces (into the room)
	k     int
	s     float64
	ab, h float64
	art   string // sorte's: teppich, heizung, …
}

// eintrag is one '[rundgang] platz' line
type eintrag struct {
	Raum  string  `json:"raum"`
	Ding  string  `json:"ding"`
	Regel string  `json:"regel,omitempty"`
	Weg   string  `json:"weg,omitempty"`
	Grund string  `json:"grund,omitempty"`
	X     float64 `json:"x,omitempty"`
	Y     float64 `json:"y,omitempty"`
}

type auftrag struct {
	m       moebel
	i       int
	art     string
	wo      woSatz
	ref     []int // the things its words name, by index
	b, t, h float64
	ab      float64
}

// stellen places one room's things; what fest names stands where it says, before the rules place the rest
func (r *raum) stellen(name string, ms []moebel, fs map[int]fest) ([]moebel, []eintrag) {
	r.alle = ms
	as, log := r.auftraege(name, ms)
	as = slices.DeleteFunc(as, func(a *auftrag) bool {
		f, da := fs[a.i]
		if da {
			log = append(log, r.festStellen(name, a, f))
		}
		return da
	})
	slices.SortStableFunc(as, func(a, b *auftrag) int {
		if s := a.stufe() - b.stufe(); s != 0 {
			return s
		}
		if v := cmpF(rang(a), rang(b)); v != 0 {
			return v
		}
		return cmpF(b.b*b.t, a.b*a.t)
	})
	offen := as
	for runde := 0; len(offen) > 0 && runde < 4; runde++ { // a thing waits for the thing it is placed by
		var spaeter []*auftrag
		for _, a := range offen {
			if a.stufe() == 2 && runde < 3 && slices.ContainsFunc(a.ref, func(j int) bool {
				return !r.hat(j) && slices.ContainsFunc(offen, func(o *auftrag) bool { return o.i == j })
			}) {
				spaeter = append(spaeter, a)
				continue
			}
			log = append(log, r.eins(name, a))
		}
		offen = spaeter
	}
	var out []moebel
	for _, g := range r.gestellt {
		m := g.m
		if !g.m.VonHand && !g.m.AusKarte && g.n[1]*math.Cos(g.r.w)-g.n[0]*math.Sin(g.r.w) < 0 { // its front, (-sin w, cos w), where it faces; an admin's or the map's w as it is
			g.r.w += math.Pi
		}
		m.X, m.Y, m.W, m.Breite, m.Tiefe, m.Hoehe, m.Ab = rund(g.r.c[0]), rund(g.r.c[1]), rund(g.r.w), rund(g.r.b), rund(g.r.t), rund(g.h), rund(g.ab)
		out = append(out, m)
	}
	return out, log
}

// festStellen: a thing where an admin or Robert's map put it, its back to the wall it stands at (so a picture can
// hang over it)
func (r *raum) festStellen(name string, a *auftrag, f fest) eintrag {
	g := gestellt{m: a.m, i: a.i, r: f.r, k: -1, ab: r.hoehe(a), h: a.h, art: a.art}
	g.m.Regel, g.m.AusKarte, g.m.VonHand, g.m.Umriss = f.regel, f.ausKarte, f.vonHand, f.umriss
	u, n := f.r.achsen()
	for i, k := range r.kanten {
		d := (f.r.c[0]-k.a[0])*k.n[0] + (f.r.c[1]-k.a[1])*k.n[1]
		if math.Abs(u[0]*k.u[0]+u[1]*k.u[1]) > 0.996 && math.Abs(d-f.r.t/2) < 0.2 {
			g.k, g.s, g.n = i, (f.r.c[0]-k.a[0])*k.u[0]+(f.r.c[1]-k.a[1])*k.u[1], k.n
		}
	}
	if g.k < 0 {
		g.n = n
		if dist(add(f.r.c, n, 0.5), r.mitte()) > dist(add(f.r.c, n, -0.5), r.mitte()) {
			g.n = pt{-n[0], -n[1]}
		}
	}
	r.gestellt = append(r.gestellt, g)
	return eintrag{Raum: name, Ding: a.m.Name, Regel: f.regel, X: math.Round(f.r.c[0]*100) / 100, Y: math.Round(f.r.c[1]*100) / 100}
}

// auftraege: what is to be placed, with its words read and the things it names; what the plan draws is left out
func (r *raum) auftraege(name string, ms []moebel) ([]*auftrag, []eintrag) {
	var as []*auftrag
	var log []eintrag
	for i, m := range ms {
		a := &auftrag{m: m, i: i, art: sorte(m), wo: woLesen(cmp.Or(m.Wo, m.Name))} // „Hängeleuchte über dem Esstisch“ says it in its name
		a.b, a.t, a.h = masse(m, a.art)
		if a.art == "plan" && (r.kamin != nil || !strings.HasPrefix(norm(m.Name), "kamin")) {
			log = append(log, eintrag{Raum: name, Ding: m.Name, Weg: "im Plan", Grund: "Fenster, Türen, Wände und der Kamin kommen aus dem Hausplan"})
			continue
		}
		for _, z := range a.wo.ziele {
			if j := r.dingZu(ms, i, z, false); !slices.Contains(planZiele, z) && j >= 0 && !slices.Contains(a.ref, j) {
				a.ref = append(a.ref, j)
			}
		}
		as = append(as, a)
	}
	return as, log
}

// stufe: 0 what the plan anchors (a window, a door, the Kamin, the stair), 1 the rest alone, 2 what stands by another thing
func (a *auftrag) stufe() int {
	switch {
	case len(a.ref) > 0 && a.wo.rel != "an":
		return 2
	case slices.ContainsFunc(a.wo.ziele, func(z string) bool { return z != "wand" && z != "decke" && slices.Contains(planZiele, z) }):
		return 0
	}
	return 1
}

// eins places one thing by the rules and says which rule, or why it found no place
func (r *raum) eins(name string, a *auftrag) eintrag {
	e := eintrag{Raum: name, Ding: a.m.Name}
	gs, regel := r.regel(a)
	e.Regel = regel
	switch {
	case gs == nil:
		e.Regel, e.Weg = "", "kein freier Platz"
	case r.engGestellt > 0:
		e.Regel += " (der Weg zwischen den Türen ist dort enger)"
	}
	r.engGestellt = 0
	if gs != nil {
		e.X, e.Y = math.Round(gs[0].r.c[0]*100)/100, math.Round(gs[0].r.c[1]*100)/100
	}
	for i := range gs {
		gs[i].m.Regel = e.Regel
	}
	r.gestellt = append(r.gestellt, gs...)
	return e
}

// rang: within a step, a thing linked to a device first (it is the real one), a radiator before what stands before it,
// chairs around a table before the rest by it
func rang(a *auftrag) float64 {
	switch {
	case a.m.Geraet != "":
		return 0
	case a.art == "heizung" || a.wo.rel == "um": // chairs before what else stands by their table
		return 1
	case a.m.Art == "tisch" && strings.Contains(norm(a.m.Name), "ess"): // the dining table before the sofa takes its corner
		return 1.5
	}
	return 2
}

func rund(v float64) float64 { return math.Round(v*1000) / 1000 }

func (r *raum) hat(i int) bool {
	return slices.ContainsFunc(r.gestellt, func(g gestellt) bool { return g.i == i })
}

func (r *raum) von(i int) *gestellt {
	for k := range r.gestellt {
		if r.gestellt[k].i == i {
			return &r.gestellt[k]
		}
	}
	return nil
}

// dingZu: the other thing a word names (its name contains the word's stem); the largest when several do
func (r *raum) dingZu(ms []moebel, selbst int, wort string, nurGestellt bool) int {
	best, f := -1, 0.0
	st := stamm(wort)
	if len(st) < 3 {
		return -1
	}
	for j, m := range ms {
		if j != selbst && (!nurGestellt || r.hat(j)) && strings.Contains(strings.ReplaceAll(norm(m.Name), " ", ""), st) && m.Breite*m.Tiefe > f {
			best, f = j, m.Breite*m.Tiefe
		}
	}
	return best
}

// regel: the rules' place for one thing, and the rule's name; when its own rule finds no free place, along a wall
func (r *raum) regel(a *auftrag) ([]gestellt, string) {
	if gs, name := r.eigeneRegel(a); gs != nil {
		return gs, name
	}
	if a.art == "lampe" {
		return nil, ""
	}
	return r.anDerWand(a, r.ecke), "an der Wand (die eigene Regel fand keinen freien Platz)"
}

func (r *raum) eigeneRegel(a *auftrag) ([]gestellt, string) {
	w := a.wo
	r.neuBezug(a)
	if len(a.ref) > 0 && w.rel != "an" {
		if gs := r.relativ(a, w.rel, a.ref); gs != nil {
			return gs, w.rel + " " + a.refNamen(r)
		}
	}
	for _, z := range w.ziele {
		if gs, regel := r.amPlan(a, w.rel, z); gs != nil {
			return gs, regel
		}
	}
	return r.ohneAnker(a)
}

// neuBezug: a thing of the same word that stands already, when the one named does not
func (r *raum) neuBezug(a *auftrag) {
	for i, j := range a.ref {
		if r.hat(j) {
			continue
		}
		for _, z := range a.wo.ziele {
			if k := r.dingZu(r.alle, a.i, z, true); k >= 0 && !slices.Contains(a.ref, k) {
				a.ref[i] = k
				break
			}
		}
	}
}

// ohneAnker: what names neither a thing nor the plan, by its kind
func (r *raum) ohneAnker(a *auftrag) ([]gestellt, string) {
	w := a.wo
	switch {
	case w.rel == "decke" || a.art == "lampe":
		if t := r.groessterTisch(); t != nil && a.art == "lampe" {
			if gs := r.relativ(a, "ueber", []int{t.i}); gs != nil {
				return gs, "Lampe über " + t.m.Name
			}
		}
		return r.einer(a, r.imRaum(a.b, a.t, 0), r.decke-a.h-0.05, func(k kandidat) float64 { return dist(k.r.c, r.mitte()) }), "an der Decke, Raummitte"
	case a.art == "teppich":
		if t := r.groessterTisch(); t != nil {
			if gs := r.relativ(a, "unter", []int{t.i}); gs != nil {
				return gs, "Teppich unter " + t.m.Name
			}
		}
		return r.einer(a, r.imRaum(a.b, a.t, r.achsenWinkel()...), 0, func(k kandidat) float64 { return dist(k.r.c, r.mitte()) }), "Mitte"
	case w.rel == "ecke" || a.m.Art == "pflanze" || strings.Contains(norm(a.m.Name), "eck"):
		return r.anDerWand(a, r.ecke), "in einer Ecke"
	case a.m.Art == "sofa":
		return r.anDerWand(a, func(k kandidat) float64 {
			v := r.ecke(k) - 0.5*r.weitVonTuer(k.r.c)
			if r.vorFenster(k) {
				v -= 3
			}
			return v
		}), "Sofa in die Ecke weit von der Tür, gern vor der Glasfront"
	case a.m.Art == "tisch" && strings.Contains(norm(a.m.Name), "ess"):
		if d := r.aussenTuer(); d != nil {
			ziel := add(add(r.kanten[d.k].a, r.kanten[d.k].u, d.s), r.kanten[d.k].n, 1.5)
			return r.einer(a, r.imRaum(a.b, a.t, r.achsenWinkel()...), 0, r.mitStuehlen(func(k kandidat) float64 { return dist(k.r.c, ziel) })), "Esstisch nahe der Tür nach draußen"
		}
		fallthrough
	case a.m.Art == "tisch" || w.rel == "mitte":
		return r.einer(a, r.imRaum(a.b, a.t, r.achsenWinkel()...), 0, r.mitStuehlen(func(k kandidat) float64 { return dist(k.r.c, r.mitte()) })), "Mitte"
	}
	return r.anDerWand(a, r.ecke), "an der Wand"
}

// mitStuehlen: a table where chairs fit on both long sides scores better
func (r *raum) mitStuehlen(score func(kandidat) float64) func(kandidat) float64 {
	return func(k kandidat) float64 {
		mit := k.r
		mit.t += 1.1
		if r.frei(mit, 0, 0.8, "boden") {
			return score(k)
		}
		return score(k) + 2
	}
}

func (a *auftrag) refNamen(r *raum) string {
	var ns []string
	for _, j := range a.ref {
		if g := r.von(j); g != nil {
			ns = append(ns, g.m.Name)
		}
	}
	return strings.Join(ns, " und ")
}

func (r *raum) mitte() pt {
	if r.mitteP != nil {
		return *r.mitteP
	}
	best, f := r.teile[0], 0.0
	for _, t := range r.teile {
		x0, y0, x1, y1 := rahmenVon(t.Umriss)
		if (x1-x0)*(y1-y0) > f {
			best, f = t, (x1-x0)*(y1-y0)
		}
	}
	m := mittelpunkt(best.Umriss)
	r.mitteP = &m
	return m
}

func (r *raum) groessterTisch() *gestellt {
	var best *gestellt
	for i, g := range r.gestellt {
		if g.m.Art == "tisch" && (best == nil || g.r.b*g.r.t > best.r.b*best.r.t) {
			best = &r.gestellt[i]
		}
	}
	return best
}

func (r *raum) aussenTuer() *merkmal {
	var best *merkmal
	for i, d := range r.tueren {
		if d.aussen && (best == nil || d.o.Breite > best.o.Breite) {
			best = &r.tueren[i]
		}
	}
	return best
}

// ecke: how far a place along a wall is from the wall's end
func (r *raum) ecke(k kandidat) float64 {
	if k.k < 0 {
		return 9
	}
	return math.Min(k.s-k.r.b/2, r.kanten[k.k].l-k.s-k.r.b/2)
}

func (r *raum) weitVonTuer(p pt) float64 {
	d := 8.0
	for _, t := range r.tueren {
		if !t.aussen {
			d = math.Min(d, dist(p, add(r.kanten[t.k].a, r.kanten[t.k].u, t.s)))
		}
	}
	return d
}

// hoehe: a thing's lower edge: a picture at eye height, a wall cupboard over the worktop, a lamp under the ceiling
func (r *raum) hoehe(a *auftrag) float64 {
	switch a.art {
	case "flach":
		return clamp(1.5-a.h/2, 0.1, r.decke-a.h-0.1)
	case "oben":
		return clamp(1.45, 0, r.decke-a.h-0.05)
	case "lampe":
		return r.decke - a.h - 0.05
	}
	return 0
}

func (r *raum) einer(a *auftrag, ks []kandidat, ab float64, score func(kandidat) float64) []gestellt {
	if ab == 0 {
		ab = r.hoehe(a)
	}
	k, ok := r.bester(ks, ab, ab+a.h, a.art, score)
	if !ok { // a small room: the walk between its doors may be narrower, never a door's swing
		r.eng = true
		k, ok = r.bester(ks, ab, ab+a.h, a.art, score)
		r.eng = false
		if !ok {
			return nil
		}
		r.engGestellt++
	}
	n := pt{-math.Sin(k.r.w), math.Cos(k.r.w)}
	if k.k >= 0 {
		n = r.kanten[k.k].n
	} else if dist(add(k.r.c, n, 0.5), r.mitte()) > dist(add(k.r.c, n, -0.5), r.mitte()) {
		n = pt{-n[0], -n[1]}
	}
	return []gestellt{{m: a.m, i: a.i, r: k.r, n: n, k: k.k, s: k.s, ab: ab, h: a.h, art: a.art}}
}

// anDerWand: along the walls; a window stays free for what its words put there
func (r *raum) anDerWand(a *auftrag, score func(kandidat) float64) []gestellt {
	return r.einer(a, r.anWand(a.b, a.t, nil), 0, func(k kandidat) float64 {
		v := score(k)
		if r.vorFenster(k) && a.m.Art != "sofa" { // a sofa may stand with its back to a glass front
			v += 3
		}
		return v
	})
}

// vorFenster: a place along a wall in front of one of its windows
func (r *raum) vorFenster(k kandidat) bool {
	return slices.ContainsFunc(r.fenster, func(f merkmal) bool { return f.k == k.k && math.Abs(k.s-f.s) < (f.o.Breite+k.r.b)/2 })
}

// amPlan: a thing at what the plan knows: under or before a window, beside a door, at the Kamin or the stone wall
func (r *raum) amPlan(a *auftrag, rel, z string) ([]gestellt, string) {
	switch z {
	case "fenster":
		var best []gestellt
		for _, f := range r.fenster {
			if rel == "unter" && a.ab == 0 && a.h > f.o.Bruestung+0.05 {
				continue
			}
			f := f
			if gs := r.einer(a, r.anWand(a.b, a.t, func(k int) bool { return k == f.k }), 0, func(k kandidat) float64 { return math.Abs(k.s - f.s) }); gs != nil && math.Abs(gs[0].s-f.s) < f.o.Breite/2+0.3 {
				best = gs
				break
			}
		}
		return best, "unter dem Fenster"
	case "tuer":
		for _, d := range r.tueren {
			d := d
			want := d.o.Breite/2 + a.b/2 + 0.15
			if gs := r.einer(a, r.anWand(a.b, a.t, func(k int) bool { return k == d.k }), 0, func(k kandidat) float64 { return math.Abs(math.Abs(k.s-d.s) - want) }); gs != nil && math.Abs(math.Abs(gs[0].s-d.s)-want) < 1.0 {
				return gs, "neben der Tür"
			}
		}
	case "kamin", "steinwand":
		if r.kamin == nil {
			return nil, ""
		}
		kc := r.kamin.c
		if z == "steinwand" { // the wall the Kamin stands at: the side nearest to it
			return r.anDerWand(a, func(k kandidat) float64 {
				kk := r.kanten[k.k]
				return math.Abs((kc[0]-kk.a[0])*kk.n[0]+(kc[1]-kk.a[1])*kk.n[1]) + 0.1*r.ecke(k)
			}), "an der Wand mit dem Kamin"
		}
		ks := append(r.anWand(a.b, a.t, nil), r.imRaum(a.b, a.t, r.achsenWinkel()...)...)
		return r.einer(a, ks, 0, func(k kandidat) float64 { return dist(k.r.c, kc) }), "am Kamin"
	case "treppe":
		for _, s := range r.sperren {
			if s.was == "Treppe" {
				c := s.r.c
				return r.anDerWand(a, func(k kandidat) float64 { return dist(k.r.c, c) }), "bei der Treppe"
			}
		}
	case "wand":
		return r.anDerWand(a, r.ecke), "an der Wand"
	}
	return nil, ""
}

// relativ: a thing placed by others already there: around, before, beside, behind, over, under, on
// nah: the free place nearest to one of the targets, if within max
func (r *raum) nah(a *auftrag, ziele []pt, max float64, ks []kandidat, ab float64) []gestellt {
	score := func(k kandidat) float64 {
		d := math.Inf(1)
		for _, z := range ziele {
			d = math.Min(d, dist(k.r.c, z))
		}
		return d
	}
	gs := r.einer(a, ks, ab, score)
	if gs == nil || score(kandidat{r: gs[0].r}) > max {
		return nil
	}
	return gs
}

// darueber: a lamp hangs over a thing (two over a long one when its name says more than one); a thing on the wall above it
func (r *raum) darueber(a *auftrag, g *gestellt, u pt) []gestellt {
	if a.art == "lampe" {
		n := 1
		if strings.HasSuffix(strings.Fields(norm(a.m.Name) + " x")[0], "en") || strings.Contains(norm(a.m.Name), "2 st") {
			n = 2
		}
		var gs []gestellt
		for i := range n {
			c := add(g.r.c, u, (float64(i)-float64(n-1)/2)*g.r.b/2)
			x := rechteck{c: c, w: g.r.w, b: a.b, t: a.t}
			ab := math.Max(g.ab+g.h+0.6, r.decke-0.9-a.h)
			if r.frei(x, ab, ab+a.h, a.art) {
				gs = append(gs, gestellt{m: a.m, i: a.i, r: x, n: g.n, k: -1, ab: ab, h: a.h, art: a.art})
			}
		}
		if len(gs) == 0 {
			return nil
		}
		return gs
	}
	if g.k < 0 {
		return nil
	}
	ab := clamp(g.ab+g.h+0.3, 0, r.decke-a.h-0.05)
	if a.art == "oben" {
		ab = math.Max(ab, 1.45)
	}
	return r.nah(a, []pt{add(g.r.c, g.n, -(g.r.t-a.t)/2)}, 1.0, r.anWand(a.b, a.t, func(k int) bool { return k == g.k }), ab)
}

// darauf: on a thing's top (a cooktop on the counter), no wider than it
func (r *raum) darauf(a *auftrag, g *gestellt, u pt) []gestellt {
	var ks []kandidat
	b, t := math.Min(a.b, g.r.b), math.Min(a.t, g.r.t)
	for o := -(g.r.b - b) / 2; o <= (g.r.b-b)/2+1e-9; o += 0.1 {
		ks = append(ks, kandidat{r: rechteck{c: add(g.r.c, u, o), w: g.r.w, b: b, t: t}, k: g.k, s: g.s})
	}
	a.b, a.t = b, t
	return r.nah(a, []pt{g.r.c}, 3, ks, g.ab+g.h)
}

func (r *raum) relativ(a *auftrag, rel string, refs []int) []gestellt {
	g := r.von(refs[0])
	if g == nil {
		return nil
	}
	u := pt{math.Cos(g.r.w), math.Sin(g.r.w)}
	nah := func(ziele []pt, max float64, ks []kandidat, ab float64) []gestellt {
		return r.nah(a, ziele, max, ks, ab)
	}
	switch rel {
	case "um":
		return r.umHerum(a, g)
	case "vor", "hinter":
		gap := 0.35
		if a.m.Art == "stuhl" {
			gap = 0.02
		}
		d := g.r.t/2 + gap + a.t/2
		ziele := []pt{add(g.r.c, g.n, d)}
		if rel == "hinter" {
			ziele = []pt{add(g.r.c, g.n, -d)}
		} else if g.k < 0 {
			ziele = append(ziele, add(g.r.c, g.n, -d))
		}
		return nah(ziele, 1.2, r.imRaum(a.b, a.t, g.r.w), 0)
	case "neben", "an":
		d := g.r.b/2 + 0.1 + a.b/2
		ks := r.imRaum(a.b, a.t, g.r.w)
		if g.k >= 0 {
			ks = append(r.anWand(a.b, a.t, func(k int) bool { return k == g.k }), ks...)
		}
		return nah([]pt{add(g.r.c, u, d), add(g.r.c, u, -d)}, 1.5, ks, 0)
	case "ueber":
		return r.darueber(a, g, u)
	case "unter":
		c := g.r.c
		if len(refs) > 1 {
			if h := r.von(refs[1]); h != nil {
				c = pt{(c[0] + h.r.c[0]) / 2, (c[1] + h.r.c[1]) / 2}
			}
		}
		return nah([]pt{c}, 1.5, r.imRaum(a.b, a.t, g.r.w, g.r.w+math.Pi/2), 0)
	case "auf":
		return r.darauf(a, g, u)
	}
	return nil
}

// umHerum: chairs on both long sides of a table, as many as fit at 65 cm each (at most four a side)
func (r *raum) umHerum(a *auftrag, g *gestellt) []gestellt {
	u := pt{math.Cos(g.r.w), math.Sin(g.r.w)}
	n := pt{-u[1], u[0]}
	k, soll := int(clamp(math.Floor(g.r.b/0.65), 1, 4)), a.m.Anzahl
	if soll > 0 {
		k = min(k, (soll+1)/2)
	}
	var gs []gestellt
	for _, seite := range []float64{1, -1} {
		for i := range k {
			if soll > 0 && len(gs) == soll {
				break
			}
			c := add(add(g.r.c, u, (float64(i)+0.5)*g.r.b/float64(k)-g.r.b/2), n, seite*(g.r.t/2+a.t/2+0.02))
			x := rechteck{c: c, w: g.r.w, b: a.b, t: a.t}
			if r.frei(x, 0, a.h, a.art) {
				gs = append(gs, gestellt{m: a.m, i: a.i, r: x, n: pt{-n[0] * seite, -n[1] * seite}, k: -1, h: a.h, art: a.art})
				r.gestellt = append(r.gestellt, gs[len(gs)-1]) // the next chair sees this one
			}
		}
	}
	r.gestellt = r.gestellt[:len(r.gestellt)-len(gs)]
	if len(gs) == 0 && !r.eng { // a small room: around the table, the walk may be narrower
		r.eng = true
		gs = r.umHerum(a, g)
		r.eng = false
		r.engGestellt += len(gs)
	}
	if len(gs) == 0 {
		return nil
	}
	return gs
}
