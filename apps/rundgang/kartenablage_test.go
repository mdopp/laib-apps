package main

import (
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// saugerHomes is a Homes that relays HA's robots (sauger.json, the active map's picture) and, while it still has
// them, its old maps, their floors and the devices' places (hausmodell-alt). Its /intern/rundgang.json names no map
// and serves none (karte/<floor>: 404), so a map the Rundgang uses is its own.
type saugerHomes struct {
	mu        sync.Mutex
	sauger    string // sauger.json; "": 404, a Homes from before
	aktiv     string // the map HA has loaded (X-Karte)
	alt       int    // hausmodell-alt's status
	altKaputt bool   // one of its pictures does not come
	geloescht int
	gefragt   []string
}

const robertHA = `{"sauger":[{"id":"vacuum.robert","name":"Robert","etage":"erdgeschoss","karte":"EG","karten":["EG","Büro alt"],` +
	`"bild":{"typ":"image/svg+xml","stand":"STAND"},"wlan":{"karte":"EG","gemessen":"2026-12-21T07:00:00Z","stufen":{"gut":[[0,0,80,150]],"mittel":[],"schwach":[]}}},` +
	`{"id":"vacuum.oben","name":"Oben","etage":"1_og","karte":"Wohnung","karten":["Wohnung"],"bild":null,"wlan":null}]}`

const hausAlt = `{"etagen":{"vacuum.robert":{"EG":"erdgeschoss","Büro alt":"1_og"}},"kartenstand":{"vacuum.robert":{"EG":{"etage":"erdgeschoss","am":"2026-12-19T10:00:00Z"}}},` +
	`"plaetze":{"light.stehlampe":{"x":0.5,"y":0.4,"karte":"image.robert_map","etage":"erdgeschoss"},"light.bad":{"x":0.2,"y":0.3,"karte":"image.robert_map","etage":"1_og"},"light.weg":{"x":2,"y":0.3}},` +
	`"karten":[{"sauger":"vacuum.robert","karte":"EG","typ":"image/svg+xml","stand":"2026-12-20T09:00:00Z"},{"sauger":"vacuum.robert","karte":"Büro alt","typ":"image/svg+xml","stand":"2026-12-01T09:00:00Z"}]}`

func (f *saugerHomes) server(t *testing.T) *httptest.Server {
	t.Helper()
	svg := demoKarteMalen(t, false)
	ms, _ := json.Marshal(demoWohnzimmer)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.gefragt = append(f.gefragt, r.Method+" "+r.URL.Path)
		alt := "/intern/rundgang/hausmodell-alt/karte/vacuum.robert/"
		switch {
		case r.Header.Get("Authorization") != "Bearer k":
			w.WriteHeader(401)
		case r.URL.Path == "/intern/rundgang.json":
			io.WriteString(w, `{"etagen":[{"id":"erdgeschoss","name":"Erdgeschoss","geraete":[{"id":"light.stehlampe","name":"Stehlampe","art":"licht","raum":"wohnzimmer"},`+
				`{"id":"light.geschaetzt","name":"Geschätzt","art":"licht","raum":"wohnzimmer","geschaetzt":true}],"raeume":[{"id":"wohnzimmer","name":"Wohnzimmer","moebel":`+string(ms)+`}]},`+
				`{"id":"1_og","name":"1 OG","geraete":[{"id":"light.bad","name":"Bad","art":"licht","raum":"bad"}],"raeume":[]},{"id":"keller","name":"Keller","geraete":[],"raeume":[]}]}`)
		case r.URL.Path == saugerPfad && f.sauger != "":
			io.WriteString(w, f.sauger)
		case r.URL.Path == "/intern/rundgang/sauger/vacuum.robert/bild":
			w.Header().Set("Content-Type", "image/svg+xml")
			w.Header().Set("X-Karte", url.PathEscape(f.aktiv))
			w.Write(svg)
		case r.URL.Path == hausmodellAltPfad && r.Method == http.MethodGet:
			w.WriteHeader(f.alt)
			if f.alt == 200 {
				io.WriteString(w, hausAlt)
			}
		case r.URL.Path == hausmodellAltPfad && r.Method == http.MethodDelete:
			f.geloescht++
			f.alt = http.StatusGone
		case r.URL.Path == alt+hex.EncodeToString([]byte("Büro alt")) && f.altKaputt:
			w.WriteHeader(404)
		case strings.HasPrefix(r.URL.Path, alt):
			w.Write(svg)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

func (f *saugerHomes) wieOft(pfad string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, g := range f.gefragt {
		if strings.HasSuffix(g, pfad) {
			n++
		}
	}
	return n
}

// mitAblage is the Rundgang on the plan haus with Homes f, its maps kept beside the plan; jetzt is its clock
func mitAblage(t *testing.T, f *saugerHomes, haus string, jetzt *time.Time) (http.Handler, *kartenAblage) {
	t.Helper()
	s := f.server(t)
	dir := filepath.Dir(haus)
	hs := homes{url: s.URL, token: "k", c: s.Client(), bild: &bilder{dir: dir}}
	hs.platz = &platzer{haus: haus, ueber: filepath.Join(dir, "roboterkarte.json"), eigen: &eigene{pfad: filepath.Join(dir, "platz.json")}}
	ab := &kartenAblage{b: hs.bild, hs: hs, p: hs.platz, takt: time.Hour, jetzt: func() time.Time { return *jetzt }, haus: func() ([]byte, error) {
		res, err := hs.holen("GET", "/intern/rundgang.json", nil)
		if err != nil {
			return nil, err
		}
		defer res.Body.Close()
		return io.ReadAll(res.Body)
	}}
	hs.platz.ablage, hs.platz.karteHole = ab, ab.karteHole(hs.karte)
	return handler(geheim, haus, hs), ab
}

func ereignisse(zeilen []map[string]any, name string) []map[string]any {
	var out []map[string]any
	for _, z := range zeilen {
		if z["ereignis"] == name {
			out = append(out, z)
		}
	}
	return out
}

// Ablauf A-72: der Rundgang behält Roberts Karten selbst: jede Minute fragt er Homes, was HA gerade sagt, und behält
// die aktive Karte, wenn HA sie neu gezeichnet hat (dieselbe nicht noch einmal); eine Karte, deren Name ein Geschoss
// sagt („EG“), legt er dorthin, die einzige Karte eines Saugers auf das Geschoss seines Bereichs, eine Karte ohne
// solchen Hinweis nirgends; was er einmal entschieden hat, entscheidet er nicht neu; meldet der Sauger eine Karte 14
// Tage nicht mehr, vergisst er sie samt Bild; mehr als 20 Karten eines Saugers behält er nicht; ein älteres Homes (404)
// ist kein Fehler.
func TestKartenVonHomes(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	f := &saugerHomes{alt: 404, aktiv: "EG"}
	_, ab := mitAblage(t, f, haus, &jetzt)
	if err := ab.abgleichen(); err != nil || f.wieOft("/bild") != 0 {
		t.Fatalf("an older Homes: %v %v", err, f.gefragt)
	}
	f.sauger = strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)
	var err error
	zeilen := protokoll(t, func() { err = ab.abgleichen() })
	m, _ := ab.lesen()
	if err != nil || f.wieOft("/bild") != 1 || m.Karten["vacuum.robert"]["EG"].W != kartenB || m.Karten["vacuum.robert"]["EG"].H != kartenH {
		t.Fatalf("the active map kept: %v %+v", err, m.Karten)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(haus), "karten", "vacuum.robert", "4547.svg")); err != nil {
		t.Errorf("its picture: %v", err)
	}
	if e, _ := m.etage("vacuum.robert", "EG"); e != "erdgeschoss" {
		t.Errorf("EG by its name: %q", e)
	}
	if e, _ := m.etage("vacuum.oben", "Wohnung"); e != "1_og" {
		t.Errorf("the one map on its robot's floor: %q", e)
	}
	if e, _ := m.etage("vacuum.robert", "Büro alt"); e != "" {
		t.Errorf("a map no name tells: %q", e)
	}
	entschieden := ereignisse(zeilen, "karte_entschieden")
	if len(entschieden) != 2 || len(ereignisse(zeilen, "karte_bewahrt")) != 1 {
		t.Errorf("the log: %v", zeilen)
	}
	zeilen = protokoll(t, func() { err = ab.abgleichen() })
	if f.wieOft("/bild") != 1 || len(ereignisse(zeilen, "karte_entschieden")) != 0 {
		t.Errorf("the same picture and the judged maps again: %v %v", f.gefragt, zeilen)
	}
	f.sauger = strings.Replace(robertHA, "STAND", "2026-12-21T08:30:00Z", 1)
	ab.abgleichen()
	if f.wieOft("/bild") != 2 {
		t.Errorf("a picture drawn anew is kept: %d", f.wieOft("/bild"))
	}
	// EG is no longer reported: noted, then forgotten after 14 days
	f.sauger = strings.Replace(strings.Replace(robertHA, `["EG","Büro alt"]`, `["Büro alt"]`, 1), `"bild":{"typ":"image/svg+xml","stand":"STAND"}`, `"bild":null`, 1)
	ab.abgleichen()
	if m, _ = ab.lesen(); m.Stand["vacuum.robert"]["EG"].Fehlt.IsZero() || m.Karten["vacuum.robert"]["EG"].W == 0 {
		t.Fatalf("missing since: %+v", m.Stand)
	}
	jetzt = jetzt.Add(15 * 24 * time.Hour)
	zeilen = protokoll(t, func() { ab.abgleichen() })
	m, _ = ab.lesen()
	if _, da := m.Karten["vacuum.robert"]["EG"]; da || len(ereignisse(zeilen, "karte_vergessen")) != 1 {
		t.Errorf("forgotten: %+v %v", m.Karten, zeilen)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(haus), "karten", "vacuum.robert", "4547.svg")); !os.IsNotExist(err) {
		t.Errorf("its picture stays: %v", err)
	}
	// at most 20 maps of one robot
	for i := range maxKarten {
		if err := ab.bewahren("vacuum.robert", "Karte "+string(rune('a'+i)), demoKarteMalen(t, false), "image/svg+xml", jetzt); err != nil && i < maxKarten-1 {
			t.Fatal(err)
		}
	}
	if err := ab.bewahren("vacuum.robert", "eine zu viel", demoKarteMalen(t, false), "image/svg+xml", jetzt); err == nil || ab.bewahren("vacuum.robert", "x", []byte("kein Bild"), "image/svg+xml", jetzt) == nil {
		t.Errorf("past 20, or no picture: %v", err)
	}
}

// Ablauf A-73: liegt die Karte eines Geschosses beim Rundgang, nimmt er Bild und Liste von dort (Homes muss sie nicht
// mehr haben): die Möbel stehen auf Roberts Flecken, die Ebene „Roberts Karte“ ist da, „Vorschlag suchen“ findet sie;
// Roberts WLAN kommt aus Homes' sauger.json und liegt nur auf dem Geschoss seiner Karte.
func TestKarteAusDerAblage(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	f := &saugerHomes{alt: 404, aktiv: "EG", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	h, ab := mitAblage(t, f, haus, &jetzt)
	if err := ab.abgleichen(); err != nil {
		t.Fatal(err)
	}
	var a ebenenAntwort
	code, body, _ := get(t, h, "/geraete.json", alsAdmin)
	if code != 200 || json.Unmarshal([]byte(body), &a) != nil {
		t.Fatalf("%d %s", code, body)
	}
	eg := a.Etagen[0]
	if eg.ID != "erdgeschoss" || eg.KarteGrund != "" || eg.RobertsKarte == nil || eg.RobertsKarte["quelle"] != "passpunkte" || !finde1(t, eg.Raeume[0].Moebel, "Ecksofa").AusKarte {
		t.Fatalf("the floor from the kept map: %+v", eg)
	}
	if eg.WLAN == nil || eg.WLAN["karte"] != "EG" || a.Etagen[1].WLAN != nil {
		t.Errorf("Robert's Wi-Fi from sauger.json on its map's floor only: %+v %+v", eg.WLAN, a.Etagen[1].WLAN)
	}
	if f.wieOft("/intern/rundgang/karte/erdgeschoss") != 0 {
		t.Errorf("Homes was asked for the map: %v", f.gefragt)
	}
	if code, body, _ := get(t, h, "/ausrichten/erdgeschoss?nur=jetzt", alsAdmin); code != 200 || !strings.Contains(body, `"karte":{"sauger":"vacuum.robert","karte":"4547"`) {
		t.Errorf("the hand's map: %d %.200s", code, body)
	}
}

func kartenListe(t *testing.T, h http.Handler) []map[string]any {
	t.Helper()
	code, body, _ := get(t, h, "/karten", alsAdmin)
	var j struct{ Karten []map[string]any }
	if code != 200 || json.Unmarshal([]byte(body), &j) != nil {
		t.Fatalf("%d %s", code, body)
	}
	return j.Karten
}

// Ablauf A-74: unter „Einrichten › Ebenen“ sieht ein Admin jede behaltene Karte mit ihrem Bild und ihrem Geschoss (und
// ob er oder der Rundgang es so gelegt hat), legt eine Karte auf ein Geschoss oder auf „keine Etage“ und löscht eine;
// jedes Mal ein deutscher Satz und eine Zeile im Protokoll; eine gelöschte kommt erst wieder, wenn Robert sie neu
// zeichnet; ein Familienmitglied darf nichts davon, eine falsche Etage oder eine Karte, die es nicht mehr gibt, sagt warum.
func TestKartenEinrichten(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Date(2026, 12, 21, 8, 10, 0, 0, time.UTC)
	f := &saugerHomes{alt: 404, aktiv: "Büro alt", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	h, ab := mitAblage(t, f, haus, &jetzt)
	ab.abgleichen()
	ab.bewahren("vacuum.robert", "EG", demoKarteMalen(t, false), "image/svg+xml", jetzt)
	l := kartenListe(t, h) // by name: „Büro alt“, then EG
	if len(l) != 2 || l[1]["karte"] != "EG" || l[1]["etage"] != "erdgeschoss" || l[1]["von"] != "selbst" || l[0]["karte"] != "Büro alt" || l[0]["etage"] != "" || l[0]["sauger_name"] != "Robert" {
		t.Fatalf("the list: %v", l)
	}
	if code, _, hdr := get(t, h, "/"+l[0]["bild"].(string), viaCaddy); code != 200 || hdr.Get("Content-Type") != "image/svg+xml" {
		t.Errorf("its picture: %d", code)
	}
	id := l[0]["id"].(string)
	for _, c := range []struct {
		hdr  map[string]string
		body string
		code int
	}{{viaCaddy, `{"etage":"1_og"}`, 403}, {alsAdmin, `{"etage":"../x"}`, 400}} {
		if code, _ := senden(t, h, "POST", "/karten/vacuum.robert/"+id, []byte(c.body), c.hdr); code != c.code {
			t.Errorf("%s: %d, want %d", c.body, code, c.code)
		}
	}
	var code int
	var j map[string]any
	zeilen := protokoll(t, func() {
		code, j = senden(t, h, "POST", "/karten/vacuum.robert/"+id, []byte(`{"etage":"1_og"}`), alsAdmin)
	})
	if l = kartenListe(t, h); code != 200 || !strings.Contains(j["satz"].(string), "Gespeichert") || l[0]["etage"] != "1_og" || l[0]["von"] != "admin" || len(ereignisse(zeilen, "karte_etage")) != 1 {
		t.Fatalf("put on a floor: %d %v %v %v", code, j, l, zeilen)
	}
	if hbs := ab.auf("1_og"); len(hbs) != 1 || hbs[0].Name != "Büro alt" {
		t.Errorf("the floor's maps: %+v", hbs)
	}
	code, j = senden(t, h, "POST", "/karten/vacuum.robert/4547", []byte(`{"etage":""}`), alsAdmin)
	if l = kartenListe(t, h); code != 200 || !strings.Contains(j["satz"].(string), "keiner Etage") || l[1]["etage"] != "" || l[1]["von"] != "admin" || len(ab.auf("erdgeschoss")) != 0 {
		t.Errorf("on no floor: %d %v %v", code, j, l)
	}
	if code, _ := senden(t, h, "DELETE", "/karten/vacuum.robert/"+id, nil, viaCaddy); code != 403 {
		t.Errorf("a family member deletes: %d", code)
	}
	zeilen = protokoll(t, func() { code, j = senden(t, h, "DELETE", "/karten/vacuum.robert/"+id, nil, alsAdmin) })
	if l = kartenListe(t, h); code != 200 || len(l) != 1 || len(ereignisse(zeilen, "karte_weg")) != 1 {
		t.Fatalf("deleted: %d %v %v", code, j, l)
	}
	if code, _, _ := get(t, h, "/karten/vacuum.robert/"+id, alsAdmin); code != 404 {
		t.Errorf("its picture after: %d", code)
	}
	if code, j := senden(t, h, "DELETE", "/karten/vacuum.robert/"+id, nil, alsAdmin); code != 404 || !strings.Contains(j["satz"].(string), "nicht mehr") {
		t.Errorf("again: %d %v", code, j)
	}
	ab.abgleichen()
	if len(kartenListe(t, h)) != 1 {
		t.Errorf("the same picture brought back")
	}
	f.sauger = strings.Replace(robertHA, "STAND", "2026-12-21T09:00:00Z", 1)
	ab.abgleichen()
	if len(kartenListe(t, h)) != 2 {
		t.Errorf("drawn anew, not back")
	}
}

// Ablauf A-75: Homes' Hauskarte fragt den Rundgang (nur mit seinem Schlüssel, nie über die Anmeldung): je Geschoss
// jede Karte darauf mit ihrem Bild und jedes Gerät, das ein Admin gestellt hat, als Anteil des Kartenbilds; ein Gerät,
// das der Rundgang nur schätzt, ist nicht dabei; Plätze, die noch auf eine Karte warten, kommen wie Homes sie hatte.
func TestHauskarteFuerHomes(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	f := &saugerHomes{alt: 404, aktiv: "EG", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	h, ab := mitAblage(t, f, haus, &jetzt)
	ab.abgleichen()
	l := ab.lage(modellVon(t, ab), etagenPaar{em: map[string]any{"id": "erdgeschoss"}, g: demoMitKarte(t, ab.p)})
	if l == nil {
		t.Fatal("the Erdgeschoss' map is not laid")
	}
	x, y := l.inM(0.25, 0.6)
	ab.p.eigen.setzen("erdgeschoss/wohnzimmer", "light.stehlampe", &eigenPlatz{X: x, Y: y})
	ab.p.eigen.setzen("erdgeschoss/wohnzimmer", "Ecksofa", &eigenPlatz{X: x, Y: y})
	ab.aendern(func(m *modell) error {
		m.Plaetze["light.wartet"] = kartenPlatz{X: 0.1, Y: 0.2, Etage: "erdgeschoss"}
		return nil
	})
	vonHomes := map[string]string{"Authorization": "Bearer k"}
	for _, c := range []struct {
		hdr  map[string]string
		code int
	}{{viaCaddy, 403}, {map[string]string{"Authorization": "Bearer k", "X-Forwarded-For": "1.2.3.4"}, 403}, {map[string]string{"Authorization": "Bearer x"}, 401}} {
		if code, _, _ := get(t, h, "/intern/hauskarte.json", c.hdr); code != c.code {
			t.Errorf("%v: %d, want %d", c.hdr, code, c.code)
		}
	}
	code, body, _ := get(t, h, "/intern/hauskarte.json", vonHomes)
	var j struct {
		Etagen []hkEtage
	}
	if code != 200 || json.Unmarshal([]byte(body), &j) != nil || len(j.Etagen) != 1 {
		t.Fatalf("%d %s", code, body)
	}
	eg := j.Etagen[0]
	p := eg.Plaetze["light.stehlampe"]
	if eg.ID != "erdgeschoss" || len(eg.Karten) != 1 || eg.Karten[0].Bild != "/intern/hauskarte/karte/vacuum.robert/4547" || eg.Karten[0].Px != [2]int{kartenB, kartenH} || !nahe(p.X, 0.25, 1e-3) || !nahe(p.Y, 0.6, 1e-3) || p.Karte != "EG" {
		t.Errorf("the Erdgeschoss: %+v", eg)
	}
	if _, da := eg.Plaetze["Ecksofa"]; da || len(eg.Plaetze) != 2 || eg.Plaetze["light.wartet"].X != 0.1 {
		t.Errorf("only devices, and the one waiting: %+v", eg.Plaetze)
	}
	if code, body, hdr := get(t, h, eg.Karten[0].Bild, vonHomes); code != 200 || hdr.Get("Content-Type") != "image/svg+xml" || !strings.HasPrefix(body, "<svg") {
		t.Errorf("the picture: %d %.40s", code, body)
	}
	if code, _, _ := get(t, h, eg.Karten[0].Bild, viaCaddy); code != 403 {
		t.Errorf("the picture through Caddy: %d", code)
	}
}

func modellVon(t *testing.T, ab *kartenAblage) modell {
	t.Helper()
	m, err := ab.lesen()
	if err != nil {
		t.Fatal(err)
	}
	return m
}

// demoMitKarte is the Erdgeschoss as p reads it (haus.json, roboterkarte.json over it)
func demoMitKarte(t *testing.T, p *platzer) planGeschoss {
	t.Helper()
	gs, _, err := p.plan()
	i := slices.IndexFunc(gs, func(g planGeschoss) bool { return g.ID == "erdgeschoss" })
	if err != nil || i < 0 {
		t.Fatal(err)
	}
	return gs[i]
}

// Ablauf A-76: Roberts Karten, ihre Geschosse und die Plätze der Geräte kommen einmal von Homes herüber
// (hausmodell-alt): jedes Bild, das der Rundgang nicht hat; Homes' eigene Entscheidung als seine, das Wort eines Admins
// als Admin-Wort, nie über eines, das hier schon gilt; ein Platz auf einer gelegten Karte wird zu Metern in platz.json,
// einer auf einem Geschoss ohne gelegte Karte wartet; fehlt ein Bild, bleibt alles in Homes und der nächste Versuch holt
// nur das; dann löscht Homes; 410 ist fertig, ein älteres Homes (404) wird später wieder gefragt; eine Zeile `hausmodell`.
func TestHausmodellVonHomes(t *testing.T) {
	haus := hausMitRoboterkarte(t, demoRoboterkarte())
	jetzt := time.Now()
	f := &saugerHomes{alt: 404, aktiv: "EG", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	_, ab := mitAblage(t, f, haus, &jetzt)
	u := neueUebernahme(ab.hs, ab.b, time.Hour, ab)
	u.tueren = u.tueren[1:] // the plans' door is TestBilderVonHomes'
	if u.holen(true) || f.geloescht != 0 {
		t.Fatal("an older Homes is done")
	}
	f.alt, f.altKaputt = 200, true
	ab.aendern(func(m *modell) error {
		m.Etagen["vacuum.robert"] = map[string]string{"Büro alt": "keller"}
		return nil
	}) // an admin's word here
	var fertig bool
	zeilen := protokoll(t, func() { fertig = u.holen(true) })
	z := ereignisse(zeilen, "hausmodell")
	if fertig || f.geloescht != 0 || len(z) != 1 || z[0]["karten"] != 1.0 || z[0]["etagen"] != 1.0 || z[0]["plaetze"] != 2.0 || !strings.Contains(z[0]["fehler"].(string), "Büro alt") {
		t.Fatalf("a picture missing: %v %v", fertig, zeilen)
	}
	m := modellVon(t, ab)
	if f, von := m.etage("vacuum.robert", "EG"); f != "erdgeschoss" || von != "selbst" || !m.Stand["vacuum.robert"]["EG"].Am.Equal(time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)) {
		t.Errorf("Homes' own decision: %q %q %+v", f, von, m.Stand)
	}
	if f, von := m.etage("vacuum.robert", "Büro alt"); f != "keller" || von != "admin" {
		t.Errorf("the admin's word here stays: %q %q", f, von)
	}
	eigen, _ := ab.p.eigen.lesen()
	if _, da := eigen["erdgeschoss/wohnzimmer"]["light.stehlampe"]; !da || len(m.Plaetze) != 1 || m.Plaetze["light.bad"].Etage != "1_og" {
		t.Errorf("the lamp in metres, the bath's lamp waits: %+v %+v", eigen, m.Plaetze)
	}
	f.altKaputt = false
	zeilen = protokoll(t, func() { fertig = u.holen(true) })
	z = ereignisse(zeilen, "hausmodell")
	if !fertig || f.geloescht != 1 || z[0]["karten"] != 1.0 || z[0]["fehler"] != "" || f.wieOft(hex.EncodeToString([]byte("EG"))) != 1 {
		t.Errorf("the rest, then Homes deletes: %v %v %v", fertig, zeilen, f.gefragt)
	}
	vorher := len(f.gefragt)
	if !u.holen(true) || len(f.gefragt) != vorher {
		t.Errorf("asked again after")
	}
}

// Ablauf A-76: a place Homes kept on a floor whose map is not laid yet waits in kartenplaetze.json; once an admin
// lays that map (roboterkarte.json), the next minute puts it into platz.json in metres
func TestPlatzWartetAufKarte(t *testing.T) {
	haus := hausImOrdner(t) // the demo's Erdgeschoss lies by Homes' plan photo, not by tie points
	jetzt := time.Now()
	f := &saugerHomes{alt: 404, aktiv: "EG", sauger: strings.Replace(robertHA, "STAND", "2026-12-21T08:00:00Z", 1)}
	_, ab := mitAblage(t, f, haus, &jetzt)
	ab.aendern(func(m *modell) error {
		m.Plaetze["light.stehlampe"] = kartenPlatz{X: 0.5, Y: 0.4, Etage: "erdgeschoss"}
		return nil
	})
	ab.abgleichen()
	if m := modellVon(t, ab); len(m.Plaetze) != 1 {
		t.Fatalf("laid without a laid map: %+v", m.Plaetze)
	}
	if err := ab.p.roboterkarteSetzen("erdgeschoss", demoRoboterkarte()); err != nil {
		t.Fatal(err)
	}
	zeilen := protokoll(t, func() { ab.abgleichen() })
	eigen, _ := ab.p.eigen.lesen()
	p, da := eigen["erdgeschoss/wohnzimmer"]["light.stehlampe"]
	l := ab.lage(modellVon(t, ab), etagenPaar{em: map[string]any{"id": "erdgeschoss"}, g: demoMitKarte(t, ab.p)})
	x, y := l.inM(0.5, 0.4)
	if !da || !nahe(p.X, x, 1e-3) || !nahe(p.Y, y, 1e-3) || len(modellVon(t, ab).Plaetze) != 0 || len(ereignisse(zeilen, "plaetze_gelegt")) != 1 {
		t.Errorf("in metres once laid: %+v %v %v %v", p, x, y, zeilen)
	}
}
