package main

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Which of Homes' things the Rundgang draws, and as what (owner 2026-12-19, looking at the real house: two TVs in
// the dining part where the photos show none, a picture under the bar cabinet, every chair a pink pillar). Before
// the rules place them, per room:
//   - a thing only one model guessed (`vermutet`) of a kind a model easily sees where there is none (a TV, a
//     monitor, a picture, decoration) is left out; the owner's „stimmt“ in Homes or a second model brings it back;
//   - two things of one kind are one thing seen twice: the sure one stays, a guessed one more goes; two sure ones
//     both stay (two chairs the owner confirmed), and so does one whose name says how many;
// each thing left out is one '[rundgang] platz' line with `weg` and its reason. Each thing kept gets its `form`,
// the shape the page builds (web/formen.js), and `anzahl` when its name says how many („(4 Stück)“, „6 Stühle“).

// formen: a thing's shape by a word of its name (a German compound's last part names it: Esszimmerstühle,
// Barschrank); the first that fits, so the longer words before the shorter ones
var formen = []struct{ form, worte string }{
	{"couchtisch", "couchtisch sofatisch beistelltisch wohnzimmertisch"},
	{"schreibtisch", "schreibtisch arbeitstisch"},
	{"stuhl", "stuhl stuehle hocker"},
	{"sessel", "sessel"},
	{"sofa", "sofa couch wohnlandschaft"},
	{"bett", "bett"},
	{"tisch", "tisch tische tresen"},
	{"tv", "tv fernseher monitor bildschirm"},
	{"regal", "regal regale"},
	{"kamin", "kamin kaminofen"},
	{"geraet", "backofen ofen mikrowelle kochfeld herd spuele kuehlschrank geschirrspueler waschmaschine trockner"},
	{"schrank", "schrank schraenke sideboard kommode anrichte vitrine kuechenzeile arbeitsflaeche arbeitsplatte"},
	{"heizung", "heizkoerper heizung radiator"},
	{"spiegel", "spiegel"},
	{"bild", "bild bilder gemaelde fotowand poster wanddekoration dekoration deko pinnwand kunstwerk"},
	{"teppich", "teppich laeufer"},
	{"stehlampe", "stehlampe stehleuchte tischlampe tischleuchte"},
	{"haenge", "haengeleuchte pendelleuchte pendellampe kronleuchter leuchte leuchten lampe lampen spot spots strahler"},
	{"pflanze", "pflanze pflanzen bambus bambusstaengel palme ficus monstera"},
}

// erfunden: the forms a model easily sees where there is none
var erfunden = []string{"tv", "bild"}

// formVon is the shape of a thing by its name: each of its names („A/B“) and in each the words up to a preposition;
// "ding" for none
func formVon(name string) string {
	for _, alt := range strings.Split(name, "/") {
		for _, w := range strings.Fields(norm(strings.Split(alt, "(")[0])) {
			if _, rel := woRel[w]; rel {
				break
			}
			for _, f := range formen {
				if slices.ContainsFunc(strings.Fields(f.worte), func(x string) bool { return w == x || len(x) >= 4 && strings.HasSuffix(w, x) }) {
					return f.form
				}
			}
		}
	}
	return "ding"
}

var (
	anzahlZiffer = regexp.MustCompile(`(?:^|\(|\s)(\d{1,2})\s*(?:x\b|×|stück|stk|\)|\s+\pL)`)
	zahlWorte    = map[string]int{"zwei": 2, "drei": 3, "vier": 4, "fuenf": 5, "sechs": 6, "sieben": 7, "acht": 8, "zehn": 10, "zwoelf": 12}
)

// anzahlVon is how many a thing's name says („Stühle (4 Stück)“, „6 Stühle“, „2x Hocker“, „zwei Sessel“), 0 for none
func anzahlVon(name string) int {
	if m := anzahlZiffer.FindStringSubmatch(strings.ToLower(name)); m != nil {
		if n, _ := strconv.Atoi(m[1]); n >= 1 && n <= 12 {
			return n
		}
	}
	for _, w := range strings.Fields(norm(name)) {
		if n := zahlWorte[w]; n > 0 {
			return n
		}
	}
	return 0
}

// auslesen is what of a room's things is drawn, each with its form and count, and a log line per thing left out
func auslesen(raum string, ms []moebel) ([]moebel, []eintrag) {
	var log []eintrag
	weg := func(m moebel, grund string) {
		log = append(log, eintrag{Raum: raum, Ding: m.Name, Weg: "nicht gezeichnet", Grund: grund})
	}
	for i := range ms {
		ms[i].Form, ms[i].Anzahl = formVon(ms[i].Name), anzahlVon(ms[i].Name)
	}
	gibt := map[string]bool{} // the forms of the sure things
	for _, m := range ms {
		if !m.Vermutet {
			gibt[m.Form] = true
		}
	}
	var out []moebel
	for _, m := range ms {
		switch {
		case m.Vermutet && slices.Contains(erfunden, m.Form):
			weg(m, "nur vermutet, und so etwas sieht ein Modell leicht, wo keins ist")
		case m.Vermutet && m.Anzahl == 0 && m.Form != "ding" && gibt[m.Form]:
			weg(m, "nur vermutet, und ein "+m.Form+" ist schon im Raum")
		default:
			gibt[m.Form] = true
			out = append(out, m)
		}
	}
	return out, log
}
