package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"slices"
	"strings"
	"testing"
)

// the demo house's floor by id
func demoGeschoss(t *testing.T, id string) planGeschoss {
	t.Helper()
	b, err := os.ReadFile("demo/haus.json")
	if err != nil {
		t.Fatal(err)
	}
	var plan struct{ Geschosse []planGeschoss }
	if err := json.Unmarshal(b, &plan); err != nil {
		t.Fatal(err)
	}
	for _, g := range plan.Geschosse {
		if g.ID == id {
			return g
		}
	}
	t.Fatalf("no floor %s", id)
	return planGeschoss{}
}

func demoRaum(t *testing.T, id string) *raum {
	g := demoGeschoss(t, "erdgeschoss")
	if id == "schlafen" {
		g = demoGeschoss(t, "1_og")
	}
	teile := raeumeVon(g, id, id)
	if len(teile) == 0 {
		t.Fatalf("no plan room for %s", id)
	}
	return neuerRaum(g, teile, g.Raeume)
}

func stellen1(t *testing.T, raumID string, ms []moebel) ([]moebel, []eintrag, *raum) {
	t.Helper()
	r := demoRaum(t, raumID)
	out, log := r.stellen(raumID, ms, nil)
	pruefeFrei(t, r, out)
	return out, log, r
}

// pruefeFrei: no two things of the same heights overlap, none stands in a door's swing or outside the room
func pruefeFrei(t *testing.T, r *raum, ms []moebel) {
	t.Helper()
	box := func(m moebel) rechteck { return rechteck{c: pt{m.X, m.Y}, w: m.W, b: m.Breite, t: m.Tiefe} }
	for i, a := range ms {
		for _, s := range r.sperren {
			if s.was == "Tür" && a.Ab < s.z1 && sorte(a) != "teppich" && sorte(a) != "lampe" && ueberlappt(box(a), s.r) {
				t.Errorf("%s stands in a door's swing", a.Name)
			}
		}
		for _, p := range box(a).ecken() {
			if r.drin(add(p, pt{a.X - p[0], a.Y - p[1]}, 0.02)) < 0 {
				t.Errorf("%s reaches out of the room", a.Name)
			}
		}
		for _, b := range ms[i+1:] {
			gleich := sorte(a) == sorte(b)
			if (sorte(a) == "teppich") != (sorte(b) == "teppich") || gleich && sorte(a) == "lampe" || sorte(a) == "heizung" || sorte(b) == "heizung" {
				continue
			}
			if a.Ab < b.Ab+b.Hoehe && b.Ab < a.Ab+a.Hoehe && ueberlappt(box(a), box(b)) {
				t.Errorf("%s and %s overlap", a.Name, b.Name)
			}
		}
	}
}

func finde(ms []moebel, name string) []moebel {
	var out []moebel
	for _, m := range ms {
		if m.Name == name {
			out = append(out, m)
		}
	}
	return out
}

// Ablauf A-34: the models' words, read as a relation and what it is to; photo words read past
func TestWoLesen(t *testing.T) {
	for wo, want := range map[string]string{
		"unter dem Fenster":                         "unter fenster",
		"unter dem Fenster an der Rückwand":         "unter fenster",
		"an der Steinwand":                          "an steinwand",
		"neben dem Kaminofen":                       "neben kamin",
		"vor dem Sofa":                              "vor sofa",
		"über dem Esstisch":                         "ueber esstisch",
		"hängend über dem Tisch":                    "ueber tisch",
		"um den Tisch herum":                        "um tisch",
		"unter dem Tisch und Sofa":                  "unter tisch sofa",
		"an der linken Wand neben der Tür":          "neben tuer",
		"auf der Arbeitsfläche rechts vom Kochfeld": "auf arbeitsflaeche",
		"in der rechten küchenecke, eingebaut":      "ecke",
		"Mitte des Raumes":                          "mitte",
		"an der Decke":                              "decke",
		"rechts im Hintergrund":                     "",
		"links im Vordergrund":                      "",
		"neben der Treppe":                          "neben treppe",
	} {
		w := woLesen(wo)
		if got := strings.TrimSpace(w.rel + " " + strings.Join(w.ziele, " ")); got != want {
			t.Errorf("%q: %q, want %q", wo, got, want)
		}
	}
}

// Ablauf A-34: what the plan anchors: a radiator under the window, a basket at the Kamin, a picture beside the door
func TestPlanAnker(t *testing.T) {
	out, log, r := stellen1(t, "wohnzimmer", []moebel{
		{Name: "Heizkörper", Art: "ding", Breite: 1.2, Tiefe: 0.1, Hoehe: 0.5, Wo: "unter dem Fenster"},
		{Name: "Bild", Art: "ding", Breite: 0.8, Tiefe: 0.03, Hoehe: 0.6, Wo: "neben der Tür"},
		{Name: "Fenster", Art: "ding", Breite: 1.6, Tiefe: 0.1, Hoehe: 1.6, Wo: "vorne"},
	})
	h := finde(out, "Heizkörper")
	if len(h) != 1 || math.Abs(h[0].X-2.0) > 0.3 || h[0].Y > 0.35 {
		t.Fatalf("radiator not under the window (x 2.0 at the front wall): %+v", h)
	}
	if b := finde(out, "Bild"); len(b) != 1 || b[0].Ab < 0.5 {
		t.Errorf("the picture is not on the wall: %+v", b)
	}
	if len(finde(out, "Fenster")) != 0 || !strings.Contains(log[0].Weg+log[1].Weg+log[2].Weg, "im Plan") {
		t.Errorf("a window as furniture must be left to the plan: %+v", log)
	}
	_ = r
	k, _, rk := stellen1(t, "küche", []moebel{{Name: "Holzkorb", Art: "ding", Breite: 0.4, Tiefe: 0.4, Hoehe: 0.4, Wo: "neben dem Kamin"}})
	if len(k) != 1 || rk.kamin == nil || dist(pt{k[0].X, k[0].Y}, rk.kamin.c) > 1.0 {
		t.Errorf("the basket is not at the Kamin: %+v", k)
	}
}

// Ablauf A-34: chairs around the table, a coffee table before the sofa, a lamp over the table, a rug under it
func TestRelativ(t *testing.T) {
	out, log, _ := stellen1(t, "schlafen", []moebel{
		{Name: "Tisch", Art: "tisch", Breite: 1.6, Tiefe: 0.9, Hoehe: 0.75, Wo: "mittig"},
		{Name: "Stühle", Art: "stuhl", Breite: 0.45, Tiefe: 0.45, Hoehe: 0.9, Wo: "um den Tisch herum"},
		{Name: "Sofa", Art: "sofa", Breite: 2.0, Tiefe: 0.9, Hoehe: 0.8, Wo: "links an der Wand"},
		{Name: "Couchtisch", Art: "tisch", Breite: 0.9, Tiefe: 0.5, Hoehe: 0.4, Wo: "vor dem Sofa"},
		{Name: "Hängeleuchte", Art: "lampe", Breite: 0.4, Tiefe: 0.4, Hoehe: 0.4, Wo: "über dem Tisch"},
		{Name: "Teppich", Art: "teppich", Breite: 2.4, Tiefe: 1.7, Hoehe: 0.01, Wo: "unter dem Tisch"},
	})
	tisch, sofa := finde(out, "Tisch")[0], finde(out, "Sofa")[0]
	if st := finde(out, "Stühle"); len(st) < 4 {
		t.Errorf("chairs around the table: %d, want 4 or more (%+v)", len(st), log)
	} else {
		for _, s := range st {
			if d := dist(pt{s.X, s.Y}, pt{tisch.X, tisch.Y}); d > 1.3 {
				t.Errorf("a chair %.2f m from the table", d)
			}
		}
	}
	if c := finde(out, "Couchtisch")[0]; dist(pt{c.X, c.Y}, pt{sofa.X, sofa.Y}) > 1.3 {
		t.Errorf("coffee table not before the sofa: %+v %+v", c, sofa)
	}
	l := finde(out, "Hängeleuchte")[0]
	if dist(pt{l.X, l.Y}, pt{tisch.X, tisch.Y}) > 0.05 || l.Ab < 1.3 {
		t.Errorf("lamp not over the table: %+v", l)
	}
	if tp := finde(out, "Teppich")[0]; dist(pt{tp.X, tp.Y}, pt{tisch.X, tisch.Y}) > 0.5 {
		t.Errorf("rug not under the table: %+v", tp)
	}
	for _, e := range log {
		if e.Regel == "" {
			t.Errorf("%s has no rule: %+v", e.Ding, e)
		}
	}
}

// Ablauf A-34: many things along the walls of a small room: never in a door's swing, never on each other
func TestTuerBleibtFrei(t *testing.T) {
	// small boxes: many find a wall; big ones: few, because the walk between the three doors stays
	for _, f := range []struct {
		b, t float64
		mind int
	}{{0.6, 0.4, 5}, {1.0, 0.9, 1}} {
		var ms []moebel
		for i := range 12 {
			ms = append(ms, moebel{Name: "Kiste " + string(rune('A'+i)), Art: "ding", Breite: f.b, Tiefe: f.t, Hoehe: 0.8})
		}
		out, log, r := stellen1(t, "küche", ms)
		if len(out) < f.mind {
			t.Errorf("%.1f×%.1f: only %d of 12 boxes placed", f.b, f.t, len(out))
		}
		weg := 0
		for _, e := range log {
			if e.Weg != "" {
				weg++
			}
		}
		if weg+len(out) != 12 {
			t.Errorf("each thing a line: %d placed, %d left out", len(out), weg)
		}
		if n := len(slices.DeleteFunc(slices.Clone(r.sperren), func(s sperre) bool { return s.was != "Tür" })); n < 3 {
			t.Errorf("the kitchen's three doors (one sliding) keep their space: %d", n)
		}
		// and one still walks from every door to every other between the boxes, 40 cm wide at least
		n := r.netzBauen()
		feld := slices.Clone(n.frei)
		for _, g := range r.gestellt {
			n.sperrt(feld, g.r, 0.2)
		}
		if z := n.erreicht(feld); z != len(r.tueren) {
			t.Errorf("%.1f×%.1f: from the first door one reaches %d of %d doors", f.b, f.t, z, len(r.tueren))
		}
	}
}

// the places go into Homes' answer, computed once per change of the things or the plan
func TestPlatzerSetzen(t *testing.T) {
	antwort := []byte(`{"etagen":[{"id":"erdgeschoss","geraete":[],"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","moebel":[
		{"name":"Pflanze","art":"pflanze","breite_m":0.5,"tiefe_m":0.5,"hoehe_m":1.2,"wo":"links im Bild"}]},
		{"id":"garage","name":"Garage","moebel":[{"name":"Regal","art":"regal","breite_m":1,"tiefe_m":0.4,"hoehe_m":2}]}]}]}`)
	p := &platzer{haus: "demo/haus.json"}
	b := p.setzen(antwort, nil)
	if !strings.Contains(string(b), `"regel":"in einer Ecke"`) || !strings.Contains(string(b), `"id":"garage","moebel":[]`) {
		t.Fatalf("placed in its room, nothing in a room not on the plan: %s", b)
	}
	vorher := p.fertig
	p.setzen(antwort, nil)
	if fmt.Sprint(p.fertig) != fmt.Sprint(vorher) || len(p.fertig) != 1 {
		t.Errorf("computed again without a change")
	}
	anders := []byte(strings.Replace(string(antwort), `"name":"Pflanze","art":"pflanze"`, `"name":"Tisch","art":"tisch"`, 1))
	if b := p.setzen(anders, nil); !strings.Contains(string(b), `"regel":"Mitte"`) {
		t.Errorf("a change is placed anew: %s", b)
	}
	if b := (&platzer{haus: "fehlt.json"}).setzen(antwort, nil); string(b) != string(antwort) {
		t.Errorf("without a plan Homes' answer passes as it came")
	}
}

// a plan room shared by Homes' room through `bereich` (an open plan) is one room; a room not on the plan keeps nothing placed
func TestRaeumeVon(t *testing.T) {
	g := planGeschoss{Raeume: []planRaum{{Name: "essen", Bereich: "wohnzimmer"}, {Name: "wohnen", Bereich: "wohnzimmer"}, {Name: "küche"}, {Name: "kinderzimmer"}}}
	if n := len(raeumeVon(g, "wohnzimmer", "Wohnzimmer")); n != 2 {
		t.Errorf("open plan: %d parts", n)
	}
	if r := raeumeVon(g, "kueche", "Küche"); len(r) != 1 || r[0].Name != "küche" {
		t.Errorf("by name: %+v", r)
	}
	if r := raeumeVon(g, "kind", "Kinderzimmer 2"); len(r) != 1 {
		t.Errorf("by a shared start: %+v", r)
	}
	if r := raeumeVon(g, "garage", "Garage"); r != nil {
		t.Errorf("not on the plan: %+v", r)
	}
}

// Ablauf A-34: a thing that would cut the way from one door to another does not stand there; one beside it does
func TestWegZwischenTueren(t *testing.T) {
	r := demoRaum(t, "wohnzimmer")
	if len(r.tueren) < 2 {
		t.Fatalf("the demo living room has %d doors", len(r.tueren))
	}
	quer := rechteck{c: pt{3.1, 2.0}, b: 5.6, t: 0.6} // wall to wall across the room, between its front and back doors
	if r.wegFrei(quer) {
		t.Errorf("a bar across the room leaves the way")
	}
	if !r.wegFrei(rechteck{c: pt{0.8, 2.0}, b: 0.8, t: 0.8}) {
		t.Errorf("a box at the side wall cuts the way")
	}
	if !r.frei(quer, 0, 0.9, "boden") {
		t.Skip("the bar is not free anyway")
	}
	ms := []moebel{{Name: "Tresen", Art: "tisch", Breite: 3.0, Tiefe: 0.6, Hoehe: 1.0, Wo: "Mitte des Raumes"},
		{Name: "Tresen 2", Art: "tisch", Breite: 3.0, Tiefe: 0.6, Hoehe: 1.0, Wo: "Mitte des Raumes"}}
	_, _, r = stellen1(t, "wohnzimmer", ms)
	n := r.netzBauen()
	feld := slices.Clone(n.frei)
	for _, g := range r.gestellt {
		n.sperrt(feld, g.r, 0.2)
	}
	if z := n.erreicht(feld); z != len(r.tueren) {
		t.Errorf("two counters in the middle: from the first door one reaches %d of %d doors", z, len(r.tueren))
	}
}
