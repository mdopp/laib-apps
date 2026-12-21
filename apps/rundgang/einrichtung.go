package main

// A room's things written into the plan by hand (owner 2026-12-19: the recognised furniture was „massiv falsch und
// falsch positioniert“; with his yes the rooms were furnished from his photos). A plan room may carry
// `einrichtung: [{name, form, x, y, w, breite_m, tiefe_m, hoehe_m, ab_m?, farbe?}]` and `einrichtung_quelle`. Such a
// room draws exactly that: each thing where it says, in its form and colour, its name as written; no rules, no
// Robert, no auswahl, and none of Homes' recognised things. Two things still apply: an admin's own place (eigen.go)
// for a thing of that name, and Homes' device links: a recognised thing Homes linked to a device (`geraet`) gives
// that device to the einrichtung's thing of the same form, the one its words name („über dem Esstisch“) or else the
// first; a thing the plan itself gives a `geraet` (an HA entity id: the pendant is light.dimmer_2_3, several spots one
// dimmer, owner 2026-12-20) is that device, and Homes' link of the same device is not attached again. A room of the plan with einrichtung that Homes does not know (a cellar Homes has no devices in) is added to
// Homes' answer, so it is drawn too. One '[rundgang] {"ereignis":"einrichtung"}' line per room.

import (
	"cmp"
	"fmt"
	"math"
	"slices"
	"strings"
)

// mitEinrichtung: one of the room's parts names its things
func mitEinrichtung(teile []planRaum) bool {
	return slices.ContainsFunc(teile, func(t planRaum) bool { return len(t.Einrichtung) > 0 })
}

// einrichtungErgaenzen: Homes' floors and rooms the plan furnishes and Homes does not know, added to its answer as
// rooms (and floors) without devices; on a floor Robert's map lies on (mitKarte), every room one walks in, so that
// what stands where he never gets is drawn there too
func einrichtungErgaenzen(geschosse []planGeschoss, a map[string]any, mitKarte func(string) bool) {
	etagen, _ := a["etagen"].([]any)
	for _, g := range geschosse {
		var em map[string]any
		for _, e := range etagen {
			m, _ := e.(map[string]any)
			id, _ := m["id"].(string)
			name, _ := m["name"].(string)
			if g.ID == id || strings.ReplaceAll(norm(g.ID), " ", "") == strings.ReplaceAll(norm(name), " ", "") {
				em = m
			}
		}
		rs := []any{}
		if em != nil {
			rs, _ = em["raeume"].([]any)
		}
		bekannt := map[string]bool{}
		for _, x := range rs {
			rm, _ := x.(map[string]any)
			id, _ := rm["id"].(string)
			name, _ := rm["name"].(string)
			for _, t := range raeumeVon(g, id, name) {
				bekannt[t.Name] = true
			}
		}
		neu := false
		for _, r := range g.Raeume {
			id := cmp.Or(r.Bereich, r.Name)
			if len(r.Einrichtung) == 0 && (!mitKarte(g.ID) || r.Aussen) || bekannt[r.Name] || r.Begehbar != nil && !*r.Begehbar {
				continue
			}
			for _, t := range raeumeVon(g, id, r.Name) {
				bekannt[t.Name] = true
			}
			rs = append(rs, map[string]any{"id": id, "name": r.Name, "moebel": []any{}, "fotos": []any{}})
			neu = true
		}
		switch {
		case !neu:
		case em == nil:
			etagen = append(etagen, map[string]any{"id": g.ID, "name": g.ID, "geraete": []any{}, "raeume": rs})
		default:
			em["raeume"] = rs
		}
	}
	a["etagen"] = etagen
}

// einrichten: the room's things as the plan names them, an admin's place over one, Homes' device links attached
func einrichten(ort string, hr homesRaum, teile []planRaum, eigen map[string]eigenPlatz) []moebel {
	out := []moebel{}
	namen := map[string]int{}
	var quellen, draussen []string
	for _, t := range teile {
		for _, m := range t.Einrichtung {
			namen[m.Name]++
		}
		if t.Quelle != "" && !slices.Contains(quellen, t.Quelle) {
			quellen = append(quellen, t.Quelle)
		}
	}
	vonHand, schon := 0, map[string]int{}
	for _, t := range teile {
		for _, m := range t.Einrichtung {
			if strings.TrimSpace(m.Name) == "" {
				continue
			}
			// every thing of the plan may be moved (owner 2026-12-21: „Die Deckenspots kann ich nicht verschieben“):
			// one named several times by its count
			schon[m.Name]++
			m.Schluessel = m.Name
			if namen[m.Name] > 1 {
				m.Schluessel = fmt.Sprintf("%s#%d", m.Name, schon[m.Name])
			}
			m.Einricht, m.Regel, m.Vermutet, m.AusKarte, m.Umriss = true, "aus der Einrichtung", false, false, nil // its own geraet stays
			m.Form = cmp.Or(m.Form, formVon(m.Name))
			m.Breite, m.Tiefe, m.Hoehe = math.Max(m.Breite, 0.02), math.Max(m.Tiefe, 0.01), math.Max(m.Hoehe, 0.01)
			if e, da := eigen[m.Schluessel]; da {
				m.X, m.Y, m.W, m.VonHand, m.Regel, m.Umriss = e.X, e.Y, e.W, true, "vom Admin gestellt", e.Umriss
				m.Breite, m.Tiefe, m.Hoehe = e.masse(m.Breite, m.Tiefe, m.Hoehe)
				vonHand++
			}
			if !innen(pt{m.X, m.Y}, t.Umriss) {
				draussen = append(draussen, m.Name)
			}
			out = append(out, m)
		}
	}
	verbunden, ohne := anhaengen(out, hr.Moebel)
	zeile(map[string]any{"ereignis": "einrichtung", "raum": ort, "dinge": len(out), "quelle": strings.Join(quellen, " / "),
		"von_hand": vonHand, "verbunden": verbunden, "nicht_verbunden": ohne, "ausserhalb": draussen,
		"homes_dinge_nicht_gezeichnet": len(hr.Moebel) - len(verbunden)})
	return out
}

// lichtFormen: a lamp Homes recognised may be any of the einrichtung's lamps
var lichtFormen = []string{"haenge", "stehlampe"}

// anhaengen gives each device Homes linked to one of its things to the einrichtung's thing of the same form: the one
// its words name, else the first free one; it says which went where and which found none
func anhaengen(ms []moebel, homesDinge []moebel) (verbunden, ohne []string) {
	for _, h := range homesDinge {
		if h.Geraet == "" || slices.ContainsFunc(ms, func(m moebel) bool { return m.Geraet == h.Geraet }) {
			continue // the plan names that device's piece itself
		}
		f := formVon(h.Name)
		passt := func(m moebel) bool {
			return f != "ding" && m.Geraet == "" && (m.Form == f || slices.Contains(lichtFormen, f) && slices.Contains(lichtFormen, m.Form))
		}
		var ziel *pt // where its words point: the thing they name
		for _, z := range woLesen(cmp.Or(h.Wo, h.Name)).ziele {
			for _, m := range ms {
				if st := stamm(z); ziel == nil && len(st) >= 3 && !passt(m) && strings.Contains(strings.ReplaceAll(norm(m.Name), " ", ""), st) {
					ziel = &pt{m.X, m.Y}
				}
			}
		}
		best := -1
		for i, m := range ms {
			if passt(m) && (best < 0 || ziel != nil && dist(pt{m.X, m.Y}, *ziel) < dist(pt{ms[best].X, ms[best].Y}, *ziel)) {
				best = i
			}
		}
		if best < 0 {
			ohne = append(ohne, h.Name+" ("+h.Geraet+"): keine "+f+" in der Einrichtung")
			continue
		}
		ms[best].Geraet = h.Geraet
		verbunden = append(verbunden, h.Name+" ("+h.Geraet+") → "+ms[best].Name)
	}
	return verbunden, ohne
}
