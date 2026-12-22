package main

import (
	"bytes"
	"encoding/json"
	"log"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/mdopp/laib-apps/apps/rundgang/protokoll"
)

// the demo's things as e2e/homes-fake.js sends them
var demoWohnzimmer = []moebel{
	{Name: "Ecksofa", Art: "sofa", Breite: 2.4, Tiefe: 1.8, Hoehe: 0.85, Wo: "hinten an der Wand"},
	{Name: "Couchtisch", Art: "tisch", Breite: 1.0, Tiefe: 0.6, Hoehe: 0.45, Wo: "vor dem Sofa"},
	{Name: "Heizkörper", Art: "ding", Breite: 1.2, Tiefe: 0.1, Hoehe: 0.5, Wo: "unter dem Fenster"},
	{Name: "Regal", Art: "regal", Breite: 0.9, Tiefe: 0.35, Hoehe: 1.8, Vermutet: true, Wo: "rechts im Hintergrund"},
	{Name: "Bild", Art: "ding", Breite: 0.8, Tiefe: 0.03, Hoehe: 0.6, Wo: "über dem Sofa"},
}

var demoKueche = []moebel{
	{Name: "Esstisch", Art: "tisch", Breite: 1.4, Tiefe: 0.8, Hoehe: 0.75},
	{Name: "Stühle", Art: "stuhl", Breite: 0.45, Tiefe: 0.45, Hoehe: 0.9, Wo: "um den Tisch herum"},
	{Name: "Hängeleuchte über dem Esstisch", Art: "lampe", Breite: 0.4, Tiefe: 0.4, Hoehe: 1.6},
}

// mitschrift: the '[rundgang]' lines f writes, as maps
func mitschrift(t *testing.T, f func()) []map[string]any {
	t.Helper()
	var buf bytes.Buffer
	log.SetOutput(&buf)
	log.SetFlags(0)
	defer log.SetOutput(os.Stderr)
	f()
	var out []map[string]any
	for _, l := range strings.Split(buf.String(), "\n") {
		if j, ok := strings.CutPrefix(l, "[rundgang] "); ok {
			var m map[string]any
			if err := json.Unmarshal([]byte(j), &m); err != nil {
				t.Fatalf("not JSON: %s", l)
			}
			out = append(out, m)
		}
	}
	return out
}

// merk is what stands in the log for a string people named
func merk(s string) string { return protokoll.Text(protokoll.Errorf("%s", s)) }

func nahe(a, b, tol float64) bool { return math.Abs(a-b) <= tol }

// winkelGleich: two turns of a box the same (a box turned half round is the same box)
func winkelGleich(a, b, tol float64) bool {
	d := math.Mod(math.Abs(a-b), math.Pi)
	return d <= tol || math.Pi-d <= tol
}

// Ablauf A-36: aus der Karte die Flecken, die dort stehen: das L-Sofa, der Schrank an der Wand, der Couchtisch, der
// Block an der Haustür, der kleine; die Naht an der Vorderwand ist Wand; das Rauschen fällt weg; in der Küche die
// Beine; im Flur (Treppe, Wände) nichts.
func TestFleckenDemo(t *testing.T) {
	k := demoKarte(t, false)
	g := demoGeschoss(t, "erdgeschoss")
	flecken := func(id string) ([]fleck, []kartenEintrag) {
		return neuerRaum(g, raeumeVon(g, id, id), g.Raeume).flecken(id, k, g)
	}
	fs, log := flecken("wohnzimmer")
	want := []struct {
		art        string
		x, y, b, t float64
	}{{"L", 1.2, 2.3, 2.2, 1.8}, {"lang", 5.72, 2.2, 1.2, 0.35}, {"lang", 3.0, 2.9, 1.0, 0.6}, {"lang", 5.62, 0.85, 1.0, 0.55}, {"rechteck", 3.22, 0.72, 0.45, 0.45}}
	if len(fs) != len(want) {
		t.Fatalf("%d footprints, want %d: %+v", len(fs), len(want), fs)
	}
	for _, w := range want {
		ok := false
		for _, f := range fs {
			ok = ok || f.art == w.art && nahe(f.r.c[0], w.x, 0.06) && nahe(f.r.c[1], w.y, 0.06) && nahe(f.r.b, w.b, 0.06) && nahe(f.r.t, w.t, 0.06)
		}
		if !ok {
			t.Errorf("no %s at (%.2f, %.2f) %.2f×%.2f: %+v", w.art, w.x, w.y, w.b, w.t, fs)
		}
	}
	for _, f := range fs {
		if f.art == "L" && len(f.umriss) != 6 {
			t.Errorf("the L's outline: %v", f.umriss)
		}
		if f.art == "L" && !innen(pt{0.7, 1.5}, f.umriss) || f.art == "L" && innen(pt{1.6, 1.6}, f.umriss) {
			t.Errorf("the L's empty corner is not where the sofa has none: %v", f.umriss)
		}
	}
	wand := 0
	for _, e := range log {
		if e.Verworfen == "wand" && nahe(e.Y, 0.375, 0.05) {
			wand++
		}
		if e.Verworfen != "" && e.Verworfen != "wand" {
			t.Errorf("thrown away: %+v", e)
		}
	}
	if wand != 1 || log[0].Befahren < 0.6 {
		t.Errorf("the seam along the front wall is the wall: %+v", log)
	}
	fs, _ = flecken("küche")
	if len(fs) != 1 || fs[0].art != "beine" || !nahe(fs[0].r.c[0], 1.4, 0.06) || !nahe(fs[0].r.c[1], 5.6, 0.06) {
		t.Errorf("the kitchen's legs: %+v", fs)
	}
	if fs, log := flecken("flur"); len(fs) != 0 || len(log) != 1 {
		t.Errorf("the hall (its stair, its walls): %+v %+v", fs, log)
	}
	fs, log = neuerRaum(g, raeumeVon(g, "küche", "küche"), g.Raeume).flecken("küche", demoKarte(t, true), g)
	if len(fs) != 0 || len(log) != 1 || log[0].Befahren >= nichtDaAnt || !strings.Contains(log[0].Grund, "kaum") {
		t.Errorf("a kitchen never cleaned: %+v %+v", fs, log)
	}
}

func finde1(t *testing.T, ms []moebel, name string) moebel {
	t.Helper()
	for _, m := range ms {
		if m.Name == name {
			return m
		}
	}
	t.Fatalf("no %s in %+v", name, ms)
	return moebel{}
}

// Ablauf A-37: jedes passende Ding nimmt seinen Fleck (Sofa das L, Regal das lange Stück, Couchtisch das Rechteck,
// Esstisch die Beine in eigener Größe, quer zu ihrer Wolke), der große Fleck ohne Ding ist „Unbekanntes
// Möbelstück“, der kleine nichts; die Lampe und das Bild richten sich nach Tisch und Sofa; jede Entscheidung eine Zeile.
func TestZuordnungDemo(t *testing.T) {
	k := demoKarte(t, false)
	g := demoGeschoss(t, "erdgeschoss")
	var wz, kue []moebel
	zeilen := mitschrift(t, func() {
		wz = raumStellen(g, homesRaum{ID: "wohnzimmer", Name: "Wohnzimmer", Moebel: demoWohnzimmer}, k, nil)
		kue = raumStellen(g, homesRaum{ID: "kueche", Name: "Küche", Moebel: demoKueche}, k, nil)
	})
	sofa := finde1(t, wz, "Ecksofa")
	if !sofa.AusKarte || !nahe(sofa.X, 1.2, 0.06) || !nahe(sofa.Y, 2.3, 0.06) || !nahe(sofa.Breite, 2.2, 0.06) || len(sofa.Umriss) != 6 || !strings.Contains(sofa.Regel, "L-Form") {
		t.Errorf("the sofa: %+v", sofa)
	}
	regal := finde1(t, wz, "Regal")
	if !regal.AusKarte || !nahe(regal.X, 5.72, 0.06) || !winkelGleich(regal.W, math.Pi/2, 0.05) {
		t.Errorf("the shelf: %+v", regal)
	}
	if c := finde1(t, wz, "Couchtisch"); !c.AusKarte || !nahe(c.X, 3.0, 0.06) || !nahe(c.Y, 2.9, 0.06) {
		t.Errorf("the coffee table: %+v", c)
	}
	u := finde1(t, wz, "Unbekanntes Möbelstück")
	if !u.AusKarte || !nahe(u.X, 5.62, 0.06) || !nahe(u.Y, 0.85, 0.06) || u.Art != "unbekannt" {
		t.Errorf("the block nobody named: %+v", u)
	}
	for _, m := range wz {
		if nahe(m.X, 3.22, 0.1) && nahe(m.Y, 0.72, 0.1) {
			t.Errorf("the small footprint became %+v", m)
		}
		if m.Name == "Bild" && !strings.Contains(m.Regel, "Ecksofa") {
			t.Errorf("the picture over the sofa: %+v", m)
		}
	}
	tisch := finde1(t, kue, "Esstisch")
	if !tisch.AusKarte || !nahe(tisch.X, 1.4, 0.06) || !nahe(tisch.Y, 5.6, 0.06) || tisch.Breite != 1.4 || !winkelGleich(tisch.W, 0, 0.05) {
		t.Errorf("the dining table: %+v", tisch)
	}
	// the chairs still keep clear of the doors' swings (the demo kitchen has three doors: none fit around the table)
	if lampe := finde1(t, kue, "Hängeleuchte über dem Esstisch"); dist(pt{lampe.X, lampe.Y}, pt{1.4, 5.6}) > 0.3 || lampe.Regel != "ueber Esstisch" {
		t.Errorf("the lamp over the table: %+v", lampe)
	}
	zu := map[string]bool{}
	for _, z := range zeilen {
		if z["ereignis"] == "zuordnung" {
			d, _ := z["ding"].(string)
			g, _ := z["grund"].(string)
			zu[d+g] = true
		}
	}
	for _, w := range []string{"Ecksofa", "Regal", "Couchtisch", "Esstisch", "Unbekanntes Möbelstück", "zu klein für ein unbekanntes Möbelstück"} {
		if !zu[w] && !zu[merk(w)] {
			t.Errorf("no line for %s: %v", w, zu)
		}
	}
}

// Ablauf A-38: ohne Karte genau die Plätze von vorher; ein Geschoss ohne gelegte Karte (keine roboterkarte, keine
// behaltenen Karten) sagt „ausrichten“, was immer Homes noch an Ausrichtung schickt, eine kaputte Karte „lesen“
func TestOhneKarteWieVorher(t *testing.T) {
	g := demoGeschoss(t, "erdgeschoss")
	gezeichnet, _ := auslesen("wohnzimmer", slices.Clone(demoWohnzimmer)) // what is drawn, as the service does it
	vorher, _ := demoRaum(t, "wohnzimmer").stellen("wohnzimmer", gezeichnet, nil)
	var jetzt []moebel
	mitschrift(t, func() { jetzt = raumStellen(g, homesRaum{ID: "wohnzimmer", Moebel: demoWohnzimmer}, nil, nil) })
	a, _ := json.Marshal(vorher)
	b, _ := json.Marshal(jetzt)
	if !bytes.Equal(a, b) {
		t.Errorf("without a map the places changed:\n%s\n%s", a, b)
	}
	// Homes' old fields (an alignment of its plan photo) are there and never read
	antwort := []byte(`{"etagen":[{"id":"erdgeschoss","grundriss_px":[800,800],"karte":{"typ":"image/svg+xml","s":1,"w":1.57,"x":0.94,"seite":0.94},"geraete":[],` +
		`"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","moebel":[{"name":"Ecksofa","art":"sofa","breite_m":2.4,"tiefe_m":1.8,"hoehe_m":0.85}]}]}]}`)
	kaputt := t.TempDir()
	demoAblage(t, kaputt, "EG")
	os.WriteFile(filepath.Join(kaputt, "karten", "vacuum.robert", "4547.svg"), []byte("<svg/>"), 0o644)
	for _, c := range []struct {
		name, haus string
		ablage     *kartenAblage
		grund      string
		ausKarte   bool
	}{
		{"keine roboterkarte", hausMitRoboterkarte(t, nil), demoAblage(t, t.TempDir(), "EG"), "ausrichten", false},
		{"keine Karten", "demo/haus.json", nil, "ausrichten", false},
		{"kaputt", "demo/haus.json", &kartenAblage{b: &bilder{dir: kaputt}}, "lesen", false},
		{"Karte", "demo/haus.json", demoAblage(t, t.TempDir(), "EG"), "", true},
	} {
		p := &platzer{haus: c.haus, ablage: c.ablage}
		var out struct {
			Etagen []struct {
				KarteGrund string `json:"karte_grund"`
				Raeume     []struct{ Moebel []moebel }
			}
		}
		mitschrift(t, func() { json.Unmarshal(p.setzen(antwort, nil), &out) }) // the plan furnishes the cellar and the Bad: two floors added
		if len(out.Etagen) != 3 || out.Etagen[0].KarteGrund != c.grund || out.Etagen[0].Raeume[0].Moebel[0].AusKarte != c.ausKarte {
			t.Errorf("%s: %+v", c.name, out)
		}
	}
}

// Ablauf A-39: ein Admin stellt das Sofa um: es steht dort, vor Karte und Regeln, und nimmt den Fleck unter sich;
// stellt er es weg vom Fleck, ist der Fleck ein unbekanntes Möbelstück; zurückgesetzt nimmt es wieder seinen Fleck
func TestEigenerPlatzVorKarte(t *testing.T) {
	k := demoKarte(t, false)
	g := demoGeschoss(t, "erdgeschoss")
	stelle := func(e map[string]eigenPlatz) (out []moebel) {
		mitschrift(t, func() { out = raumStellen(g, homesRaum{ID: "wohnzimmer", Moebel: demoWohnzimmer}, k, e) })
		return out
	}
	ms := stelle(map[string]eigenPlatz{"Ecksofa": {X: 1.3, Y: 2.2, W: 0.2}})
	s := finde1(t, ms, "Ecksofa")
	if !s.VonHand || s.AusKarte || s.X != 1.3 || s.Y != 2.2 || s.W != 0.2 || s.Regel != "vom Admin gestellt" {
		t.Errorf("the admin's sofa: %+v", s)
	}
	for _, m := range ms {
		if m.Name == "Unbekanntes Möbelstück" && nahe(m.X, 1.2, 0.3) {
			t.Errorf("the footprint under the admin's sofa became %+v", m)
		}
	}
	ms = stelle(map[string]eigenPlatz{"Ecksofa": {X: 3.5, Y: 1.6, W: 0}})
	if s := finde1(t, ms, "Ecksofa"); s.X != 3.5 || !s.VonHand {
		t.Errorf("moved away: %+v", s)
	}
	n := 0
	for _, m := range ms {
		if m.Name == "Unbekanntes Möbelstück" {
			n++
		}
	}
	if n != 2 {
		t.Errorf("the L left behind is a thing nobody named: %d unknown", n)
	}
	if s := finde1(t, stelle(nil), "Ecksofa"); s.VonHand || !s.AusKarte {
		t.Errorf("reset: %+v", s)
	}
}
