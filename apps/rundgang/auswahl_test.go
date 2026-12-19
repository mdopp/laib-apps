package main

import (
	"math"
	"strings"
	"testing"
)

// Ablauf A-40: each thing's shape from its name, and how many its name says
func TestFormUndAnzahl(t *testing.T) {
	for name, want := range map[string]string{
		"Esszimmerstühle": "stuhl", "grüner Stuhl": "stuhl", "Stuhl mit blauer Jacke": "stuhl", "Esstisch": "tisch",
		"Couchtisch": "couchtisch", "Schreibtisch/Arbeitstisch": "schreibtisch", "Ecksofa": "sofa", "Küchen-/Barschrank": "schrank",
		"Unterschränke/Schubladen": "schrank", "Sideboard": "schrank", "Garderobe/Regal": "regal", "TV/Media-Unit": "tv",
		"Fernseher/Monitor": "tv", "Wanddekoration (Gemälde)": "bild", "Große Pflanze": "pflanze", "Bambusstängel": "pflanze",
		"Kaminofen": "kamin", "Backofen": "geraet", "Heizkörper": "heizung", "Spiegel": "spiegel", "Läufer/Teppich": "teppich",
		"Hängeleuchten (2 stück)": "haenge", "Stehlampe": "stehlampe", "Bank": "ding", "Spiegelschrank": "schrank",
	} {
		if got := formVon(name); got != want {
			t.Errorf("formVon(%q) = %q, want %q", name, got, want)
		}
	}
	for name, want := range map[string]int{
		"Stühle (4 Stück)": 4, "6 Stühle": 6, "2x Hocker": 2, "zwei Sessel": 2, "Esszimmerstühle (6)": 6, "Hängeleuchten (2 stück)": 2,
		"Esszimmerstühle": 0, "Regal 80 cm": 0, "Sofa": 0,
	} {
		if got := anzahlVon(name); got != want {
			t.Errorf("anzahlVon(%q) = %d, want %d", name, got, want)
		}
	}
}

// Ablauf A-41: a guessed TV, picture or decoration is not drawn, nor a guessed second thing of a kind; the sure stay
func TestAuslesen(t *testing.T) {
	ms := []moebel{
		{Name: "Esstisch", Art: "tisch"}, {Name: "Esszimmerstühle", Art: "ding"}, {Name: "Schrank", Art: "schrank"},
		{Name: "Große Pflanze", Art: "pflanze"}, {Name: "Sofa", Art: "sofa"},
		{Name: "TV/Media-Unit", Art: "ding", Vermutet: true}, {Name: "Fernseher/Monitor", Art: "ding", Vermutet: true},
		{Name: "Bild", Art: "ding", Vermutet: true}, {Name: "Wanddekoration (Gemälde)", Art: "ding", Vermutet: true},
		{Name: "Küchen-/Barschrank", Art: "schrank", Vermutet: true}, {Name: "Bambusstängel", Art: "ding", Vermutet: true},
		{Name: "Schuhbank", Art: "ding", Vermutet: true}, {Name: "Läufer", Art: "teppich", Vermutet: true},
		{Name: "Stuhl mit blauer Jacke", Art: "stuhl"}, {Name: "grüner Stuhl", Art: "stuhl"}, // two the owner confirmed
		{Name: "Fernseher", Art: "fernseher"}, // sure: the owner said „stimmt“ (or two models)
		{Name: "Hocker (2 Stück)", Art: "stuhl", Vermutet: true},
	}
	out, log := auslesen("wohnzimmer", ms)
	var namen []string
	for _, m := range out {
		namen = append(namen, m.Name)
	}
	want := "Esstisch|Esszimmerstühle|Schrank|Große Pflanze|Sofa|Schuhbank|Läufer|Stuhl mit blauer Jacke|grüner Stuhl|Fernseher|Hocker (2 Stück)"
	if got := strings.Join(namen, "|"); got != want {
		t.Errorf("drawn:\n %s\nwant\n %s", got, want)
	}
	if len(log) != 6 {
		t.Fatalf("one line per thing left out, got %d: %+v", len(log), log)
	}
	for _, e := range log {
		if e.Weg == "" || !strings.Contains(e.Grund, "vermutet") {
			t.Errorf("a line without its reason: %+v", e)
		}
	}
	if out[1].Form != "stuhl" || out[10].Anzahl != 2 {
		t.Errorf("form and count: %+v %+v", out[1], out[10])
	}
}

// Ablauf A-40: as many chairs as the name says, each facing the table; a thing at a wall faces into the room
func TestAnzahlUndVorn(t *testing.T) {
	ms, _ := auslesen("schlafen", []moebel{
		{Name: "Tisch", Art: "tisch", Breite: 1.6, Tiefe: 0.9, Hoehe: 0.75, Wo: "mittig"},
		{Name: "Stühle (3 Stück)", Art: "stuhl", Breite: 0.45, Tiefe: 0.45, Hoehe: 0.9, Wo: "um den Tisch herum"},
		{Name: "Sofa", Art: "sofa", Breite: 2.0, Tiefe: 0.9, Hoehe: 0.8, Wo: "links an der Wand"},
	})
	out, _, r := stellen1(t, "schlafen", ms)
	tisch, sofa := finde(out, "Tisch")[0], finde(out, "Sofa")[0]
	vorn := func(m moebel) pt { return pt{-math.Sin(m.W), math.Cos(m.W)} }
	st := finde(out, "Stühle (3 Stück)")
	if len(st) != 3 {
		t.Fatalf("chairs: %d, want 3", len(st))
	}
	for _, s := range st {
		if f := vorn(s); dist(add(pt{s.X, s.Y}, f, 0.3), pt{tisch.X, tisch.Y}) > dist(pt{s.X, s.Y}, pt{tisch.X, tisch.Y}) {
			t.Errorf("a chair faces away from the table: %+v", s)
		}
	}
	if dist(add(pt{sofa.X, sofa.Y}, vorn(sofa), 0.5), r.mitte()) > dist(pt{sofa.X, sofa.Y}, r.mitte()) {
		t.Errorf("the sofa faces the wall: %+v", sofa)
	}
}
