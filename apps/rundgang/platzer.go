package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"
)

// platzer places the things of Homes' answer on the plan, once per change (the plan's file or a room's things),
// and keeps the result (the newest change only). A pass with the household model was measured on a real house
// and placed no better than the rules (2026-12-19); it is not here.
type platzer struct {
	haus   string
	mu     sync.Mutex
	fertig map[string]map[string][]moebel // change → floor/room → placed things
}

// stelle: one of Homes' rooms on its floor of the plan; name is floor/room
type stelle struct {
	g    planGeschoss
	roh  map[string]any
	hr   homesRaum
	name string
}

type homesRaum struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Moebel []moebel `json:"moebel"`
}

// setzen puts the places into Homes' answer; anything it cannot read stays as it came
func (p *platzer) setzen(antwort []byte) []byte {
	hb, err := hausLesen(p.haus)
	var plan struct {
		Geschosse []planGeschoss `json:"geschosse"`
	}
	var a map[string]any
	if err != nil || json.Unmarshal(hb, &plan) != nil || json.Unmarshal(antwort, &a) != nil {
		return antwort
	}
	etagen, _ := a["etagen"].([]any)
	var alle []stelle
	h := sha256.New()
	h.Write(hb)
	for _, e := range etagen {
		em, _ := e.(map[string]any)
		id, _ := em["id"].(string)
		name, _ := em["name"].(string)
		for _, g := range plan.Geschosse {
			if g.ID != id && strings.ReplaceAll(norm(g.ID), " ", "") != strings.ReplaceAll(norm(name), " ", "") {
				continue
			}
			rs, _ := em["raeume"].([]any)
			for _, x := range rs {
				rm, _ := x.(map[string]any)
				var hr homesRaum
				if b, _ := json.Marshal(rm); json.Unmarshal(b, &hr) == nil {
					alle = append(alle, stelle{g, rm, hr, g.ID + "/" + hr.ID})
					fmt.Fprintf(h, "%s %v\n", g.ID, hr)
				}
			}
		}
	}
	schluessel := fmt.Sprintf("%x", h.Sum(nil))
	p.mu.Lock()
	fertig, ok := p.fertig[schluessel]
	p.mu.Unlock()
	if !ok {
		fertig = map[string][]moebel{}
		for _, s := range alle {
			fertig[s.name] = raumStellen(s.g, s.hr)
		}
		p.mu.Lock()
		p.fertig = map[string]map[string][]moebel{schluessel: fertig}
		p.mu.Unlock()
	}
	for _, s := range alle {
		if ms, da := fertig[s.name]; da {
			s.roh["moebel"] = ms
		}
	}
	b, err := json.Marshal(a)
	if err != nil {
		return antwort
	}
	return b
}

func raumStellen(g planGeschoss, hr homesRaum) []moebel {
	teile := raeumeVon(g, hr.ID, hr.Name)
	if len(teile) == 0 || len(hr.Moebel) == 0 {
		return []moebel{}
	}
	r := neuerRaum(g, teile, g.Raeume)
	ms, eintraege := r.stellen(hr.ID, hr.Moebel)
	for _, e := range eintraege {
		b, _ := json.Marshal(struct {
			T        int64  `json:"t"`
			Ereignis string `json:"ereignis"`
			eintrag
		}{time.Now().UnixMilli(), "platz", e})
		log.Printf("[rundgang] %s", b)
	}
	if ms == nil {
		ms = []moebel{}
	}
	return ms
}
