package main

import (
	"encoding/json"
	"strings"
	"testing"
)

// Homes' answer for the demo: the Bad with what the models saw (a lamp linked to a device, a radio, a TV), the
// Schlafen with a table and chairs, the cellar with its Flur only
const einrichtungAntwort = `{"etagen":[
 {"id":"keller","name":"Keller","geraete":[],"raeume":[{"id":"kellerflur","name":"Kellerflur","moebel":[]}]},
 {"id":"1_og","name":"1 OG","geraete":[{"id":"light.bad","raum":"bad"},{"id":"media_player.bad","raum":"bad"}],"raeume":[
  {"id":"bad","name":"Bad","moebel":[
   {"name":"Deckenleuchte über der Badewanne","art":"lampe","breite_m":0.3,"tiefe_m":0.3,"hoehe_m":0.3,"geraet":"light.bad"},
   {"name":"Radio","art":"ding","breite_m":0.2,"tiefe_m":0.1,"hoehe_m":0.15,"geraet":"media_player.bad"},
   {"name":"Fernseher","art":"fernseher","breite_m":1,"tiefe_m":0.1,"hoehe_m":0.6,"vermutet":true}]},
  {"id":"schlafen","name":"Schlafen","moebel":[{"name":"Esszimmertisch","art":"tisch","breite_m":1.4,"tiefe_m":0.8,"hoehe_m":0.75,"wo":"Mitte"}]}]}]}`

type einrichtungsEtage struct {
	ID     string
	Raeume []struct {
		ID     string
		Moebel []moebel
	}
}

func einrichtungSetzen(t *testing.T, antwort string, eigen map[string]map[string]eigenPlatz) (map[string][]moebel, []map[string]any) {
	t.Helper()
	dir := t.TempDir()
	e := &eigene{pfad: dir + "/platz.json"}
	for ort, ds := range eigen {
		for d, p := range ds {
			if err := e.setzen(ort, d, &p); err != nil {
				t.Fatal(err)
			}
		}
	}
	p := &platzer{haus: "demo/haus.json", eigen: e}
	var b []byte
	log := mitschrift(t, func() { b = p.setzen([]byte(antwort), nil) })
	var a struct{ Etagen []einrichtungsEtage }
	if err := json.Unmarshal(b, &a); err != nil {
		t.Fatalf("%v: %s", err, b)
	}
	out := map[string][]moebel{}
	for _, et := range a.Etagen {
		for _, r := range et.Raeume {
			out[et.ID+"/"+r.ID] = r.Moebel
		}
	}
	return out, log
}

// Ablauf A-42: a room the plan furnishes draws exactly that: each thing where it is written, in its form and colour,
// none left out, none of Homes' recognised things; a lamp Homes linked to a device takes the einrichtung's lamp its
// words name, a link with no thing of its form is said; a room Homes does not know is added; the other rooms as before
func TestEinrichtungGenau(t *testing.T) {
	raeume, log := einrichtungSetzen(t, einrichtungAntwort, nil)
	g := demoGeschoss(t, "1_og")
	var soll []moebel
	for _, r := range g.Raeume {
		if r.Name == "bad" {
			soll = r.Einrichtung
		}
	}
	bad := raeume["1_og/bad"]
	if len(soll) != 20 || len(bad) != len(soll) {
		t.Fatalf("the Bad: %d things drawn, %d written", len(bad), len(soll))
	}
	for i, m := range bad {
		s := soll[i]
		if m.Name != s.Name || m.X != s.X || m.Y != s.Y || m.W != s.W || m.Breite != s.Breite || m.Tiefe != s.Tiefe || m.Hoehe != s.Hoehe || m.Ab != s.Ab ||
			m.Form != s.Form || m.Farbe != s.Farbe || !m.Einricht || m.Vermutet || m.Regel != "aus der Einrichtung" || s.Geraet != "" && m.Geraet != s.Geraet {
			t.Errorf("not as written: %+v, written %+v", m, s)
		}
	}
	if w := finde(bad, "Waschtisch"); len(w) != 1 || w[0].Farbe != "#3a5a8a" {
		t.Errorf("the Waschtisch's own colour: %+v", w)
	}
	if len(finde(bad, "Bild Strand")) != 1 || len(finde(bad, "Bild Leuchtturm")) != 1 || len(finde(bad, "Fernseher")) != 0 || len(finde(bad, "Radio")) != 0 {
		t.Errorf("two pictures stay (no auswahl), Homes' TV and radio are not drawn: %+v", bad)
	}
	// the plan's own device of a thing stays (owner 2026-12-20: the pendant is light.dimmer_2_3, three spots one dimmer);
	// Homes' link takes a lamp the plan left free
	for _, l := range finde(bad, "Hängeleuchte") {
		if want := map[bool]string{true: "light.bad", false: "light.bad_haenge"}[l.X == 1.0 && l.Y == 4.5]; l.Geraet != want {
			t.Errorf("the lamp over the Badewanne takes light.bad, the other keeps its own: %+v", l)
		}
	}
	if spots := finde(bad, "Deckenspot"); len(spots) != 4 || spots[0].Geraet != "light.badspots" || spots[2].Geraet != "light.badspots" || spots[3].Geraet != "" {
		t.Errorf("three spots on one device, one on none: %+v", spots)
	}
	vorrat := raeume["keller/vorrat"]
	if len(vorrat) != 3 || vorrat[2].Geraet != "switch.waschmaschine" || vorrat[0].Name != "Vorratsregal" || vorrat[0].Farbe != "#9aa0a6" {
		t.Errorf("a room Homes does not know is added with its einrichtung: %+v", raeume)
	}
	if s := raeume["1_og/schlafen"]; len(s) != 1 || s[0].Einricht || s[0].Regel != "Mitte" {
		t.Errorf("a room without einrichtung as before: %+v", s)
	}
	zeilen := map[string]map[string]any{}
	for _, l := range log {
		switch r, _ := l["raum"].(string); {
		case l["ereignis"] == "einrichtung":
			zeilen[r] = l
		case l["ereignis"] == "platz" && r == merk("bad"):
			t.Errorf("a rule placed in the Bad: %v", l)
		}
	}
	b := zeilen[merk("1_og/bad")]
	if b == nil || b["dinge"] != 20.0 || len(b["verbunden"].([]any)) != 1 || len(b["nicht_verbunden"].([]any)) != 1 || strings.Contains(sprint(b), "light.bad") ||
		b["homes_dinge_nicht_gezeichnet"] != 2.0 || b["quelle"] != merk("ausgedacht, für die Tests") || zeilen[merk("keller/vorrat")] == nil || zeilen[merk("1_og/atelier")] == nil || len(zeilen) != 3 {
		t.Errorf("one einrichtung line per room: %v", zeilen)
	}
}

func sprint(v any) string { b, _ := json.Marshal(v); return string(b) }

// Ablauf A-42: an admin's own place beats the einrichtung for that name, with his size and height; a name written
// twice is moved by its count („Hängeleuchte#2“, the second), never by the bare name (owner 2026-12-21: „Die
// Deckenspots kann ich nicht verschieben“)
func TestEinrichtungAdmin(t *testing.T) {
	raeume, log := einrichtungSetzen(t, einrichtungAntwort, map[string]map[string]eigenPlatz{
		"1_og/bad": {"Waschtisch": {X: 1.5, Y: 6.5, W: 0, B: 1.2, T: 0.5, H: 0.95}, "Hängeleuchte": {X: 2, Y: 5}, "Hängeleuchte#2": {X: 2.5, Y: 6}}})
	bad := raeume["1_og/bad"]
	if w := finde(bad, "Waschtisch"); len(w) != 1 || !w[0].VonHand || w[0].X != 1.5 || w[0].Y != 6.5 || w[0].Breite != 1.2 || w[0].Tiefe != 0.5 || w[0].Hoehe != 0.95 ||
		w[0].Farbe != "#3a5a8a" || w[0].Regel != "vom Admin gestellt" || w[0].Schluessel != "Waschtisch" {
		t.Errorf("the admin's place and size: %+v", w)
	}
	ls := finde(bad, "Hängeleuchte")
	if len(ls) != 2 || ls[0].Schluessel != "Hängeleuchte#1" || ls[1].Schluessel != "Hängeleuchte#2" || ls[0].VonHand || !ls[1].VonHand || ls[1].X != 2.5 || ls[1].Y != 6 {
		t.Errorf("the second of two by its count, the bare name none: %+v", ls)
	}
	if ss := finde(bad, "Lautsprecher links"); len(ss) != 1 || ss[0].Geraet != "media_player.bad_paar" || ss[0].Form != "lautsprecher" {
		t.Errorf("a stereo pair's piece: %+v", ss)
	}
	for _, l := range log {
		if l["ereignis"] == "einrichtung" && l["raum"] == "1_og/bad" && l["von_hand"] != 2.0 {
			t.Errorf("the line counts the admin's places: %v", l)
		}
	}
}

// a floor Homes does not send at all, furnished by the plan, is added with its rooms
func TestEinrichtungNeueEtage(t *testing.T) {
	ohneKeller := strings.Replace(einrichtungAntwort, `{"id":"keller","name":"Keller","geraete":[],"raeume":[{"id":"kellerflur","name":"Kellerflur","moebel":[]}]},`, "", 1)
	raeume, _ := einrichtungSetzen(t, ohneKeller, nil)
	if len(raeume["keller/vorrat"]) != 3 || len(raeume["1_og/bad"]) != 20 {
		t.Errorf("the cellar added: %v", raeume)
	}
}
