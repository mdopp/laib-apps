package main

// Robert's maps, kept by the Rundgang (owner 2026-12-21: „is as much as possible moved out of Homes, not just the
// UI?“ — the house model moves from Homes to the Rundgang, Homes ADR 0008). Homes keeps the Home Assistant
// connection and relays what HA says now (GET /intern/rundgang/sauger.json: each robot, its floor, its active map
// and every map it reports, when HA drew its picture, its Wi-Fi measured per map; /sauger/<id>/bild the picture);
// the Rundgang keeps the rest, in its own folder beside the plan (RUNDGANG_BILDER):
//
//   - karten/<vacuum>/<hex of the map's name>.svg|png and karten.json {vacuum: {map: {typ, stand, w, h}}}: every
//     takt it asks Homes, and keeps the active map's picture when HA drew it anew (at most maxKarten a robot; a map
//     the robot no longer reports is kept vergessen long, then dropped; one an admin deleted stays away until Robert
//     draws it anew);
//   - kartenetagen.json {vacuum: {map: floor}}: an admin's word („Einrichten › Ebenen“), "" for „keine Etage“;
//   - kartenstand.json {vacuum: {map: {etage, am, fehlt}}}: what it decided itself, Homes' rule ported (a map whose
//     name says a floor goes there, „EG“ ≈ Erdgeschoss; a robot's one map, none put, the floor of its own area); a
//     map it judged is not decided again; fehlt: since the robot stopped reporting it;
//   - kartenplaetze.json {entity: {x, y, etage, karte}}: a device's place as fractions of a map picture (what Homes
//     kept before the move), served to Homes' Hauskarte as it is until that map is laid on its floor
//     (roboterkarte.json), then in metres in platz.json (hausmodell.go plaetzeLegen, every takt).
//
// A floor's maps (etagenKarte) and their pictures come from here alone. One '[rundgang]' line for each thing it keeps,
// decides, forgets or an admin does.

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/ablage"
)

const (
	saugerPfad = "/intern/rundgang/sauger.json"
	maxKarten  = 20                  // the most maps one robot keeps here
	vergessen  = 14 * 24 * time.Hour // how long a map stays once its robot no longer reports it
)

// kartenTypen are the pictures kept: their types and their files' endings
var kartenTypen = map[string]string{"image/svg+xml": ".svg", "image/png": ".png"}

// saugerHA is one robot as Homes relays it from HA
type saugerHA struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Etage  string   `json:"etage"`
	Karte  string   `json:"karte"`
	Karten []string `json:"karten"`
	Bild   *struct {
		Typ   string    `json:"typ"`
		Stand time.Time `json:"stand"`
	} `json:"bild"`
	WLAN       map[string]any   `json:"wlan"`        // the newest measurement
	WLANKarten []map[string]any `json:"wlan_karten"` // every map's (homes#538); nil from a Homes of before: wlan alone
}

// messungen are s's Wi-Fi measurements, one per map
func (s saugerHA) messungen() []map[string]any {
	if s.WLANKarten == nil && s.WLAN != nil {
		return []map[string]any{s.WLAN}
	}
	return s.WLANKarten
}

// wlanVon says measurement w is of map k: by the map's id as HA names it (karte) or the robot's name of it
func wlanVon(w map[string]any, k string) bool {
	return k != "" && (w["karte"] == k || w["name"] == k)
}

// gemeldet are the maps the robot reports: its list, else its active one
func (s saugerHA) gemeldet() []string {
	if len(s.Karten) > 0 {
		return s.Karten
	}
	if s.Karte != "" {
		return []string{s.Karte}
	}
	return nil
}

type kartenBild struct { // one kept picture of a map
	Typ   string    `json:"typ"`
	Stand time.Time `json:"stand"`
	W     int       `json:"w"`
	H     int       `json:"h"`
	Weg   bool      `json:"weg,omitempty"` // an admin deleted it: away until Robert draws it anew
}

type kartenUrteil struct {
	Etage string    `json:"etage,omitempty"`
	Am    time.Time `json:"am,omitzero"`
	Fehlt time.Time `json:"fehlt,omitzero"`
}

// kartenPlatz is a device's place waiting for its floor's map to be laid: fractions of the picture of the map on its
// floor ("" etage: the robot's own); karte, when known, the map's name
type kartenPlatz struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Etage string  `json:"etage,omitempty"`
	Karte string  `json:"karte,omitempty"`
}

// modell is the three files, read and written together
type modell struct {
	Karten  map[string]map[string]kartenBild
	Etagen  map[string]map[string]string
	Stand   map[string]map[string]kartenUrteil
	Plaetze map[string]kartenPlatz
}

var modellDateien = []string{"karten.json", "kartenetagen.json", "kartenstand.json", "kartenplaetze.json"}

func (m *modell) teile() []any { return []any{&m.Karten, &m.Etagen, &m.Stand, &m.Plaetze} }

// etage is the floor map k of robot v is on and who said so (admin, selbst); "" none
func (m modell) etage(v, k string) (string, string) {
	if f, da := m.Etagen[v][k]; da {
		return f, "admin"
	}
	if u := m.Stand[v][k]; u.Etage != "" {
		return u.Etage, "selbst"
	}
	return "", ""
}

// kartenAblage is the store; b names its folder ("": none, nothing kept)
type kartenAblage struct {
	b      *bilder
	hs     homes
	p      *platzer
	haus   func() ([]byte, error) // Homes' /intern/rundgang.json, a few seconds old at most
	takt   time.Duration
	jetzt  func() time.Time
	mu     sync.Mutex // one change of the files at a time
	ml     sync.Mutex // letzte
	letzte []saugerHA // sauger.json as it came last
	etagen []haEtage  // HA's floors, for a map's name
	vom    time.Time
}

type haEtage struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (a *kartenAblage) zeit() time.Time {
	if a.jetzt != nil {
		return a.jetzt()
	}
	return time.Now()
}

func (a *kartenAblage) lesen() (modell, error) {
	m := modell{map[string]map[string]kartenBild{}, map[string]map[string]string{}, map[string]map[string]kartenUrteil{}, map[string]kartenPlatz{}}
	if a == nil || a.b == nil || a.b.dir == "" {
		return m, nil
	}
	for i, t := range m.teile() {
		raw, err := os.ReadFile(a.b.pfad(modellDateien[i]))
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err == nil {
			err = json.Unmarshal(raw, t)
		}
		if err != nil {
			return m, fmt.Errorf("%s: %w", modellDateien[i], err)
		}
	}
	return m, nil
}

// aendern reads the model, changes it by f and writes each file f changed
func (a *kartenAblage) aendern(f func(m *modell) error) error {
	if a == nil || a.b == nil || a.b.dir == "" {
		return errors.New("kein Ordner für Roberts Karten")
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	m, err := a.lesen()
	if err != nil {
		return err
	}
	vorher := [4][]byte{}
	for i, t := range m.teile() {
		vorher[i], _ = json.Marshal(t)
	}
	if err := f(&m); err != nil {
		return err
	}
	for i, t := range m.teile() {
		if nach, _ := json.Marshal(t); !bytes.Equal(nach, vorher[i]) {
			raw, _ := json.MarshalIndent(t, "", " ")
			if err := ablage.Ersetzen(a.b.pfad(modellDateien[i]), raw); err != nil {
				return err
			}
		}
	}
	return nil
}

// bildPfad is where robot v's map k is kept as typ; "" for a name kept under no file
func (a *kartenAblage) bildPfad(v, k, typ string) string {
	ext, ok := kartenTypen[typ]
	if !ok || !geraetRE.MatchString(v) || k == "" || len(k) > 100 {
		return ""
	}
	return a.b.pfad("karten", v, hex.EncodeToString([]byte(k))+ext)
}

// bewahren keeps bild (typ, drawn at stand) as robot v's map k; false with the reason when it is not a map
// picture or the robot has maxKarten already
func (a *kartenAblage) bewahren(v, k string, bild []byte, typ string, stand time.Time) error {
	pfad := a.bildPfad(v, k, typ)
	_, _, w, h, err := bildRahmen(bild, typ)
	if pfad == "" || err != nil {
		return fmt.Errorf("keine Karte, die der Rundgang behält: %v", err)
	}
	return a.aendern(func(m *modell) error {
		if _, da := m.Karten[v][k]; !da && len(m.Karten[v]) >= maxKarten {
			return fmt.Errorf("%s hat schon %d Karten", v, maxKarten)
		}
		if err := os.MkdirAll(filepath.Dir(pfad), 0o755); err != nil {
			return err
		}
		if err := bildSchreiben(pfad, bild); err != nil {
			return err
		}
		for t := range kartenTypen {
			if t != typ {
				_ = os.Remove(a.bildPfad(v, k, t))
			}
		}
		if m.Karten[v] == nil {
			m.Karten[v] = map[string]kartenBild{}
		}
		m.Karten[v][k] = kartenBild{Typ: typ, Stand: stand.UTC(), W: w, H: h}
		zeile(map[string]any{"ereignis": "karte_bewahrt", "sauger": v, "karte": k, "stand": stand.UTC()})
		return nil
	})
}

// bildRahmen is a map picture's frame: its viewBox, where its PNG lies in it, the PNG's size (a PNG: its own)
func bildRahmen(bild []byte, typ string) (vb, platz [4]float64, w, h int, err error) {
	switch typ {
	case "image/png":
		c, err := png.DecodeConfig(bytes.NewReader(bild))
		vb = [4]float64{0, 0, float64(c.Width), float64(c.Height)}
		return vb, vb, c.Width, c.Height, err
	case "image/svg+xml":
		img, _, vb, platz, err := svgLesen(bild)
		if err != nil {
			return vb, platz, 0, 0, err
		}
		return vb, platz, img.Bounds().Dx(), img.Bounds().Dy(), nil
	}
	return vb, platz, 0, 0, fmt.Errorf("ein Bild vom Typ %q liest der Rundgang nicht", typ)
}

// bild is the picture kept of robot v's map by its id (its name in hex, or its name) and its type
func (a *kartenAblage) bild(v, id string) ([]byte, string, error) {
	m, err := a.lesen()
	if err != nil {
		return nil, "", err
	}
	for k, e := range m.Karten[v] {
		if !e.Weg && (hex.EncodeToString([]byte(k)) == id || k == id) {
			b, err := os.ReadFile(a.bildPfad(v, k, e.Typ))
			return b, e.Typ, err
		}
	}
	return nil, "", os.ErrNotExist
}

// kartenAblage is p's store of Robert's maps; nil for none
func (p *platzer) kartenAblage() *kartenAblage {
	if p == nil {
		return nil
	}
	return p.ablage
}

// ---- every takt: what HA says now ----

func (a *kartenAblage) schleife() {
	for {
		if err := a.abgleichen(); err != nil {
			log.Printf("rundgang: Roberts Karten: %v", err)
		}
		time.Sleep(a.takt)
	}
}

// abgleichen asks Homes for the robots, keeps each active map drawn anew, decides the floors it can and forgets
// what is gone; a Homes without the relay (404) is no error
func (a *kartenAblage) abgleichen() error {
	res, err := a.hs.holen("GET", saugerPfad, nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil // a Homes without the relay: nothing new to keep
	}
	var q struct {
		Sauger []saugerHA `json:"sauger"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&q); err != nil {
		return fmt.Errorf("sauger.json: %w", err)
	}
	a.ml.Lock()
	a.letzte = q.Sauger
	a.ml.Unlock()
	var fehler []error
	for _, s := range q.Sauger {
		if geraetRE.MatchString(s.ID) {
			fehler = append(fehler, a.neuesBild(s))
		}
	}
	fehler = append(fehler, a.aendern(func(m *modell) error {
		for _, s := range q.Sauger {
			a.urteilen(m, s)
			a.vergessen(m, s)
		}
		return nil
	}))
	_, err = a.plaetzeLegen()
	return errors.Join(append(fehler, err)...)
}

// neuesBild keeps s's active map's picture when HA drew it after the one kept
func (a *kartenAblage) neuesBild(s saugerHA) error {
	m, err := a.lesen()
	if err != nil || s.Bild == nil || s.Karte == "" {
		return err
	}
	if e, da := m.Karten[s.ID][s.Karte]; da && !s.Bild.Stand.After(e.Stand) {
		return nil
	}
	res, err := a.hs.holen("GET", "/intern/rundgang/sauger/"+s.ID+"/bild", nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if err == nil && res.StatusCode != http.StatusOK {
		err = errors.New(res.Status)
	}
	if err != nil {
		return fmt.Errorf("Bild von %s: %w", s.ID, err)
	}
	k, _ := url.PathUnescape(res.Header.Get("X-Karte"))
	if k == "" {
		k = s.Karte
	}
	return a.bewahren(s.ID, k, b, strings.TrimSpace(strings.Split(res.Header.Get("Content-Type"), ";")[0]), s.Bild.Stand)
}

// urteilen decides the floor of each map of s it has not judged and no admin put: its name's floor, else, for the
// robot's one map while none of its maps is on a floor, the floor of the robot's own area
func (a *kartenAblage) urteilen(m *modell, s saugerHA) {
	karten := s.gemeldet()
	gesetzt := false
	for _, k := range karten {
		f, _ := m.etage(s.ID, k)
		gesetzt = gesetzt || f != ""
	}
	for _, k := range karten {
		if _, admin := m.Etagen[s.ID][k]; admin || !m.Stand[s.ID][k].Am.IsZero() {
			continue
		}
		f, warum := a.namensEtage(k), "name"
		if f == "" && len(karten) == 1 && !gesetzt {
			f, warum = s.Etage, "einzige"
		}
		if f == "" {
			continue
		}
		if m.Stand[s.ID] == nil {
			m.Stand[s.ID] = map[string]kartenUrteil{}
		}
		m.Stand[s.ID][k] = kartenUrteil{Etage: f, Am: a.zeit().UTC()}
		zeile(map[string]any{"ereignis": "karte_entschieden", "sauger": s.ID, "karte": k, "etage": f, "warum": warum})
	}
}

// vergessen notes since when s no longer reports a map kept or on a floor, and drops it after vergessen
func (a *kartenAblage) vergessen(m *modell, s saugerHA) {
	karten := s.gemeldet()
	alle := map[string]bool{}
	for k := range m.Karten[s.ID] {
		alle[k] = true
	}
	for k := range m.Etagen[s.ID] {
		alle[k] = true
	}
	for k := range m.Stand[s.ID] {
		alle[k] = true
	}
	for k := range alle {
		u := m.Stand[s.ID][k]
		switch {
		case slices.Contains(karten, k):
			u.Fehlt = time.Time{}
		case u.Fehlt.IsZero():
			u.Fehlt = a.zeit().UTC()
		case a.zeit().Sub(u.Fehlt) >= vergessen:
			a.wegnehmen(m, s.ID, k)
			zeile(map[string]any{"ereignis": "karte_vergessen", "sauger": s.ID, "karte": k, "fehlt": u.Fehlt})
			continue
		}
		if u == (kartenUrteil{}) {
			delete(m.Stand[s.ID], k)
			continue
		}
		if m.Stand[s.ID] == nil {
			m.Stand[s.ID] = map[string]kartenUrteil{}
		}
		m.Stand[s.ID][k] = u
	}
}

// wegnehmen drops robot v's map k everywhere, its picture too
func (a *kartenAblage) wegnehmen(m *modell, v, k string) {
	for t := range kartenTypen {
		_ = os.Remove(a.bildPfad(v, k, t))
	}
	delete(m.Karten[v], k)
	delete(m.Etagen[v], k)
	delete(m.Stand[v], k)
}

// namensEtage is the floor map k's name says (homes' etagenWort: „1.OG“ ≈ „1 OG“ ≈ 1_og, „EG“ ≈ Erdgeschoss); HA's
// floors read from Homes at most once an hour
func (a *kartenAblage) namensEtage(k string) string {
	if a.haus != nil && (a.etagen == nil || a.zeit().Sub(a.vom) > time.Hour) {
		var h struct {
			Etagen []haEtage `json:"etagen"`
		}
		if b, err := a.haus(); err == nil && json.Unmarshal(b, &h) == nil {
			a.etagen, a.vom = h.Etagen, a.zeit()
		}
	}
	n := etagenWort(k)
	for _, f := range a.etagen {
		if n != "" && (n == etagenWort(f.ID) || n == etagenWort(f.Name)) {
			return f.ID
		}
	}
	return ""
}

// etagenWort is a floor's name in one spelling: „1.OG“, „1. OG“, „1_og“, „OG“, „Obergeschoss“, „1. Obergeschoss“,
// „Erstes OG“, „1. Stock“ all „1og“ (the first upper floor; 2026-12-21: a robot's „1.OG“ and HA's floor „Obergeschoss“
// did not meet); „EG“ ≈ Erdgeschoss
func etagenWort(s string) string {
	s = strings.NewReplacer(".", "", " ", "", "_", "", "-", "").Replace(strings.ToLower(s))
	s = strings.NewReplacer("erdgeschoss", "eg", "obergeschoss", "og", "untergeschoss", "ug", "dachgeschoss", "dg", "kellergeschoss", "kg", "keller", "kg",
		"erstes", "1", "erster", "1", "zweites", "2", "zweiter", "2", "stockwerk", "og", "stock", "og", "etage", "og").Replace(s)
	if s == "og" {
		return "1og"
	}
	return s
}

// ---- what the plan uses ----

// auf are the maps on HA's floor etage whose picture is kept, each by its id (its name in hex)
func (a *kartenAblage) auf(etage string) []etagenKarte {
	m, err := a.lesen()
	if err != nil || etage == "" {
		return nil
	}
	var out []etagenKarte
	for v, ks := range m.Karten {
		for k, e := range ks {
			if f, _ := m.etage(v, k); f == etage && !e.Weg {
				out = append(out, etagenKarte{Sauger: v, Karte: hex.EncodeToString([]byte(k)), Name: k, Typ: e.Typ, Stand: e.Stand.Format(time.RFC3339), BildPx: [2]int{e.W, e.H}})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Sauger+"\x00"+out[i].Name < out[j].Sauger+"\x00"+out[j].Name })
	return out
}

// wlanAuf are Robert's Wi-Fi measurements from sauger.json whose map is one of the floor's maps hbs, one per map
// (never another floor's: the 1 OG's stays its own when he measures the EG, 2026-12-21)
func (a *kartenAblage) wlanAuf(hbs []etagenKarte) []map[string]any {
	if a == nil {
		return nil
	}
	a.ml.Lock()
	ss := a.letzte
	a.ml.Unlock()
	var out []map[string]any
	for _, s := range ss {
		for _, w := range s.messungen() {
			if slices.ContainsFunc(hbs, func(hb etagenKarte) bool { return hb.Sauger == s.ID && wlanVon(w, hb.Name) }) {
				out = append(out, w)
			}
		}
	}
	return out
}

// eigeneEtage is the floor of the robots' own area a place without a floor is on (the first robot's)
func (a *kartenAblage) eigeneEtage() string {
	a.ml.Lock()
	defer a.ml.Unlock()
	if len(a.letzte) == 0 {
		return ""
	}
	return a.letzte[0].Etage
}

// ---- „Einrichten › Ebenen“ ----

// liste: GET karten, every map kept, its floor and who put it there, its picture's address (admins)
func (a *kartenAblage) liste(w http.ResponseWriter, r *http.Request) {
	if !nurAdmin(w, r, "Roberts Karten ordnen nur Admins.") {
		return
	}
	m, err := a.lesen()
	if err != nil {
		log.Printf("rundgang: Roberts Karten: %v", err)
		satzAntwort(w, http.StatusInternalServerError, "Roberts Karten lassen sich gerade nicht lesen.")
		return
	}
	a.ml.Lock()
	namen := map[string]string{}
	for _, s := range a.letzte {
		namen[s.ID] = s.Name
	}
	a.ml.Unlock()
	out := []map[string]any{}
	for v, ks := range m.Karten {
		for k, e := range ks {
			if e.Weg {
				continue
			}
			f, von := m.etage(v, k)
			id := hex.EncodeToString([]byte(k))
			out = append(out, map[string]any{"sauger": v, "sauger_name": namen[v], "karte": k, "id": id, "etage": f, "von": von, "stand": e.Stand, "px": [2]int{e.W, e.H},
				"fehlt": m.Stand[v][k].Fehlt, "bild": "karten/" + v + "/" + id + "?s=" + e.Stand.Format("20060102150405")})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return fmt.Sprint(out[i]["sauger"], out[i]["karte"]) < fmt.Sprint(out[j]["sauger"], out[j]["karte"])
	})
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]any{"karten": out})
}

// bildSenden: GET karten/<vacuum>/<id> (and Homes' /intern/hauskarte/karte/…), the kept picture
func (a *kartenAblage) bildSenden(w http.ResponseWriter, r *http.Request) {
	b, typ, err := a.bild(r.PathValue("sauger"), r.PathValue("id"))
	if err != nil {
		satzAntwort(w, http.StatusNotFound, "Diese Karte von Robert hat der Rundgang nicht.")
		return
	}
	w.Header().Set("Content-Type", typ)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(b)
}

// kartenName is the map of robot v by its id that is kept; false for none
func kartenName(m modell, v, id string) (string, bool) {
	for k, e := range m.Karten[v] {
		if !e.Weg && hex.EncodeToString([]byte(k)) == id {
			return k, true
		}
	}
	return "", false
}

// etageSetzen: POST karten/<vacuum>/<id> {etage} puts the map on that floor ("": on none), an admin's word
func (a *kartenAblage) etageSetzen(w http.ResponseWriter, r *http.Request) {
	v, id := r.PathValue("sauger"), r.PathValue("id")
	var q struct {
		Etage string `json:"etage"`
	}
	if !nurAdmin(w, r, "Roberts Karten ordnen nur Admins.") {
		return
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&q) != nil || q.Etage != "" && !nameRE.MatchString(q.Etage) {
		satzAntwort(w, http.StatusBadRequest, "Diese Etage gibt es nicht; lade die Seite neu und wähl noch einmal.")
		return
	}
	k := ""
	err := a.aendern(func(m *modell) error {
		var da bool
		if k, da = kartenName(*m, v, id); !da {
			return os.ErrNotExist
		}
		if m.Etagen[v] == nil {
			m.Etagen[v] = map[string]string{}
		}
		m.Etagen[v][k] = q.Etage
		return nil
	})
	a.antworten(w, "karte_etage", v, k, q.Etage, err, map[bool]string{true: "Gespeichert: diese Karte liegt auf keiner Etage.", false: "Gespeichert: diese Karte liegt jetzt auf dieser Etage."}[q.Etage == ""])
}

// loeschen: DELETE karten/<vacuum>/<id>, the kept picture and its floor gone (until Robert draws it anew)
func (a *kartenAblage) loeschen(w http.ResponseWriter, r *http.Request) {
	v, id := r.PathValue("sauger"), r.PathValue("id")
	if !nurAdmin(w, r, "Roberts Karten löschen nur Admins.") {
		return
	}
	k := ""
	err := a.aendern(func(m *modell) error {
		var da bool
		if k, da = kartenName(*m, v, id); !da {
			return os.ErrNotExist
		}
		e := m.Karten[v][k]
		a.wegnehmen(m, v, k)
		m.Karten[v][k] = kartenBild{Typ: e.Typ, Stand: e.Stand, Weg: true}
		return nil
	})
	a.antworten(w, "karte_weg", v, k, "", err, "Gelöscht. Zeichnet Robert die Karte neu, ist sie wieder da.")
}

func (a *kartenAblage) antworten(w http.ResponseWriter, ereignis, v, k, etage string, err error, satz string) {
	zeile(map[string]any{"ereignis": ereignis, "sauger": v, "karte": k, "etage": etage, "fehler": fehlerText(err)})
	switch {
	case errors.Is(err, os.ErrNotExist):
		satzAntwort(w, http.StatusNotFound, "Diese Karte hat der Rundgang nicht mehr; lade die Seite neu.")
	case err != nil:
		satzAntwort(w, http.StatusInternalServerError, "Das ließ sich nicht speichern. Versuch es gleich noch einmal.")
	default:
		satzAntwort(w, http.StatusOK, satz)
	}
}

func fehlerText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}
