package erkennen

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mdopp/laib-apps/apps/rundgang/ki"
)

// kueche is a store whose kitchen two models looked at, one calling the table a Schreibtisch.
func kueche(t *testing.T) *Probe {
	t.Helper()
	dir := t.TempDir()
	modelle := []Antwort{{Modell: "inkling-2-mini", Name: "Inkling 2 Mini", Dinge: []Ding{{Name: "Schreibtisch", Groesse: "1,4×0,7×0,75"}, {Name: "Stuhl"}}},
		{Modell: "qwen3.6-35b-a3b", Name: "Qwen 3.6", Dinge: []Ding{{Name: "Schreibtisch"}, {Name: "Hängeleuchte"}}}}
	b, _ := json.Marshal(map[string][]Antwort{"kueche": modelle})
	if err := os.WriteFile(filepath.Join(dir, "erkennen.json"), b, 0o600); err != nil {
		t.Fatal(err)
	}
	return Open(dir, &ki.Client{})
}

func namen(l []Eintrag) string {
	var out []string
	for _, e := range l {
		out = append(out, e.Name+map[bool]string{true: " (" + strings.Join(e.Auch, ", ") + ")"}[len(e.Auch) > 0])
	}
	return strings.Join(out, "; ")
}

// Ablauf A-49: the owner renames the kitchen's „Schreibtisch“ to „Esstisch“: the list says Esstisch with the
// models' name beside it, its kind is a table, his „stimmt“ and a device by the new name land on the same thing,
// a new run of the models keeps the name, and an empty name gives the models' back.
func TestUmbenennen(t *testing.T) {
	p := kueche(t)
	if err := p.Umbenennen("kueche", "Schreibtisch", "Esstisch"); err != nil {
		t.Fatal(err)
	}
	all, _ := p.Alle()
	l := Liste(all["kueche"])
	if got := namen(l); got != "Esstisch (Schreibtisch); Stuhl; Hängeleuchte" {
		t.Fatalf("renamed: %s", got)
	}
	if !l[0].Sicher() {
		t.Errorf("two models named it: sure, also renamed: %+v", l[0])
	}
	if ms := MoebelVon(all["kueche"]); ms[0].Name != "Esstisch" || ms[0].Art != "tisch" || ms[0].Breite != 1.4 {
		t.Errorf("the Rundgang's thing: %+v", ms[0])
	}
	if err := p.Urteilen("kueche", "Esstisch", "ja"); err != nil {
		t.Fatal(err)
	}
	if err := p.Verbinden("kueche", "Esstisch", Keine, false); err != nil {
		t.Fatal(err)
	}
	if err := p.aendern(func(all map[string][]Antwort) error { // a new run: the models' answers anew, the owner's word kept
		all["kueche"] = append([]Antwort{{Modell: "inkling-2-mini", Dinge: []Ding{{Name: "Schreibtisch"}}}}, all["kueche"][2:]...)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	all, _ = p.Alle()
	if hand := all["kueche"][len(all["kueche"])-1]; hand.Modell != Hand || len(hand.Dinge) != 1 || hand.Dinge[0].Name != "Schreibtisch" {
		t.Errorf("one word of the owner on the models' name: %+v", hand)
	}
	l = Liste(all["kueche"])
	if len(l) != 1 || l[0].Name != "Esstisch" || l[0].Urteil != "ja" || l[0].Geraet != Keine {
		t.Errorf("after a new run: %+v", l)
	}
	if err := p.Umbenennen("kueche", "Esstisch", ""); err != nil {
		t.Fatal(err)
	}
	all, _ = p.Alle()
	if got := namen(Liste(all["kueche"])); got != "Schreibtisch" {
		t.Errorf("name given back: %s", got)
	}
	for _, schlecht := range []string{"!!!", "zwei\nZeilen", strings.Repeat("x", 81)} {
		if err := p.Umbenennen("kueche", "Schreibtisch", schlecht); !errors.Is(err, ErrName) {
			t.Errorf("%q: %v", schlecht, err)
		}
	}
	if err := p.Umbenennen("flur", "Lampe", "Deckenlampe"); !os.IsNotExist(err) {
		t.Errorf("a room never looked at: %v", err)
	}
}

// Ablauf A-50: Homes' erkennen.json comes over once: a room the Rundgang does not have is taken whole (the
// owner's word with it), one it has is kept, and taking the same again changes nothing.
func TestUebernehmen(t *testing.T) {
	p := kueche(t)
	if err := p.Urteilen("kueche", "Stuhl", "nein"); err != nil {
		t.Fatal(err)
	}
	alt := map[string][]Antwort{"kueche": {{Modell: "inkling-2-mini", Dinge: []Ding{{Name: "Kühlschrank"}}}},
		"bad": {{Modell: "inkling-2-mini", Dinge: []Ding{{Name: "Badewanne"}}}, {Modell: Hand, Dinge: []Ding{{Name: "Badewanne", Urteil: "ja"}}}}, "leer": {}}
	for i, want := range []int{1, 0} {
		n, err := p.Uebernehmen(alt)
		if err != nil || n != want {
			t.Fatalf("take %d: %d rooms, %v", i+1, n, err)
		}
	}
	all, _ := p.Alle()
	if got := namen(Liste(all["bad"])); got != "Badewanne" || Liste(all["bad"])[0].Urteil != "ja" {
		t.Errorf("the bathroom with the owner's word: %+v", Liste(all["bad"]))
	}
	if got := namen(Liste(all["kueche"])); got != "Schreibtisch; Stuhl; Hängeleuchte" {
		t.Errorf("the kitchen kept: %s", got)
	}
	if _, da := all["leer"]; da {
		t.Error("a room with no answer is not taken")
	}
}
