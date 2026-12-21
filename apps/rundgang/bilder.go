package main

// The house's pictures, kept by the Rundgang (owner 2026-12-21: „Führst du die zusammen?“ — all setup of the house
// in the Rundgang's one top view, „Einrichten“, Homes ADR 0008): per floor a plan picture and where it lies in the
// plan's metres (laid by hand over the drawn plan and Robert's map, the tab „Grundriss“), per room its photos and
// panoramas (the tab „Räume“, the photos „Möbel erkennen“ looks at), per room of the plan the HA area it is and the
// name it is shown by. Beside the plan in the service's own folder (/data):
//
//   - grundrisse/<floor>.jpg and grundrisse.json {"<floor>": grundriss};
//   - raumfotos/<area>/<id>.jpg, each with <id>.klein.jpg beside it (HA's area, as Homes kept them);
//   - raeume.json {"<floor>/<room of the plan>": {anzeige, bereich}}.
//
// Every picture is kept as a new JPEG made from its pixels alone (the page turns a phone's HEIC into a JPEG first):
// nothing of the file (EXIF, where it was taken) stays. An admin changes them (Remote-Groups `admins`); everyone
// signed in sees them. Homes kept the plans and photos before; they come over once (uebernahme.go), and until then
// a photo Homes still has is served from there.

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	_ "image/png" // a PNG plan or photo is taken too
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mdopp/laib-apps/apps/rundgang/ablage"
)

const (
	bildBytes      = 20 << 20 // the most one uploaded picture may have
	bildPixel      = 60_000_000
	grundrissKante = 3072 // a plan's longer side as kept: its lines stay readable
	fotoKante      = 2048 // a photo's
	panoramaKante  = 4096 // a panorama's (twice as wide as high and more)
	kleinKante     = 320  // a thumbnail's
	maxFotos       = 30   // the most photos of one room
)

// errBild is a file that is no picture the Rundgang takes
var errBild = errors.New("kein JPEG- oder PNG-Bild")

// grundriss is a floor's plan picture: its size as kept, when it came, and where it lies (three of its pixels and
// their metres; none: not laid yet); Quelle says how it was laid (hand, homes: Homes' plan with the house's trace)
type grundriss struct {
	Breite     int         `json:"breite"`
	Hoehe      int         `json:"hoehe"`
	Stand      time.Time   `json:"stand"`
	Passpunkte []passpunkt `json:"passpunkte,omitempty"`
	Quelle     string      `json:"quelle,omitempty"`
}

// raumEigen is an admin's word on a room of the plan: the name it is shown by, the HA area it is
type raumEigen struct {
	Anzeige string `json:"anzeige,omitempty"`
	Bereich string `json:"bereich,omitempty"`
}

// bilder is the store; dir is the plan's folder ("": none, nothing kept)
type bilder struct {
	dir string
	mu  sync.Mutex
}

func (b *bilder) pfad(teile ...string) string {
	return filepath.Join(append([]string{b.dir}, teile...)...)
}

// bildNeu is in, a JPEG or PNG, as a new JPEG of at most kante pixels (0: the size by its shape, a photo's or a
// panorama's), and its size
func bildNeu(in []byte, kante int) ([]byte, int, int, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(in))
	if err != nil || len(in) > bildBytes || (format != "jpeg" && format != "png") || cfg.Width < 1 || cfg.Height < 1 || cfg.Width*cfg.Height > bildPixel {
		return nil, 0, 0, errBild
	}
	src, _, err := image.Decode(bytes.NewReader(in))
	if err != nil {
		return nil, 0, 0, errBild
	}
	if kante == 0 {
		kante = fotoKante
		if cfg.Width >= 2*cfg.Height {
			kante = panoramaKante
		}
	}
	return verkleinern(src, kante)
}

// verkleinern is src at most kante pixels on its longer side, each new pixel the mean of the ones it covers (a
// transparent one over white), as a JPEG
func verkleinern(src image.Image, kante int) ([]byte, int, int, error) {
	sb := src.Bounds()
	w, h := sb.Dx(), sb.Dy()
	if w > kante || h > kante {
		w, h = max(1, w*kante/max(w, h)), max(1, h*kante/max(w, h))
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		y0, y1 := sb.Min.Y+y*sb.Dy()/h, sb.Min.Y+max((y+1)*sb.Dy()/h, y*sb.Dy()/h+1)
		for x := range w {
			x0, x1 := sb.Min.X+x*sb.Dx()/w, sb.Min.X+max((x+1)*sb.Dx()/w, x*sb.Dx()/w+1)
			var r, g, bl, n uint64
			for yy := y0; yy < y1; yy++ {
				for xx := x0; xx < x1; xx++ {
					cr, cg, cb, ca := src.At(xx, yy).RGBA()
					weiss := uint64(0xffff - ca)
					r, g, bl, n = r+uint64(cr)+weiss, g+uint64(cg)+weiss, bl+uint64(cb)+weiss, n+1
				}
			}
			dst.Set(x, y, color.RGBA64{uint16(r / n), uint16(g / n), uint16(bl / n), 0xffff})
		}
	}
	var out bytes.Buffer
	err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: 85})
	return out.Bytes(), w, h, err
}

// ---- the plans ----

func (b *bilder) grundrisse() (map[string]grundriss, error) {
	alle := map[string]grundriss{}
	if b == nil || b.dir == "" {
		return alle, nil
	}
	raw, err := os.ReadFile(b.pfad("grundrisse.json"))
	if errors.Is(err, os.ErrNotExist) {
		return alle, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &alle)
	}
	return alle, err
}

// grundrissAendern changes floor etage's entry by f (nil: it goes) and writes the file whole
func (b *bilder) grundrissAendern(etage string, f func(g *grundriss) *grundriss) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	alle, err := b.grundrisse()
	if err != nil {
		return err
	}
	g, da := alle[etage]
	var neu *grundriss
	if da {
		neu = f(&g)
	} else {
		neu = f(nil)
	}
	if neu == nil {
		delete(alle, etage)
	} else {
		alle[etage] = *neu
	}
	raw, _ := json.MarshalIndent(alle, "", " ")
	return ablage.Ersetzen(b.pfad("grundrisse.json"), raw)
}

// grundrissSetzen keeps jpg (w×h, already made new) as floor etage's plan; laid: where it lies (nil: not yet)
func (b *bilder) grundrissSetzen(etage string, jpg []byte, w, h int, pp []passpunkt, quelle string) error {
	if err := os.MkdirAll(b.pfad("grundrisse"), 0o755); err != nil {
		return err
	}
	if err := bildSchreiben(b.pfad("grundrisse", etage+".jpg"), jpg); err != nil {
		return err
	}
	return b.grundrissAendern(etage, func(*grundriss) *grundriss {
		return &grundriss{Breite: w, Hoehe: h, Stand: time.Now().UTC(), Passpunkte: pp, Quelle: quelle}
	})
}

// bildSchreiben writes b beside pfad and renames it over
func bildSchreiben(pfad string, b []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(pfad), ".neu-*.jpg")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(b); err == nil {
		err = tmp.Close()
	} else {
		tmp.Close()
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), pfad)
}

// lageGueltig: three tie points that span the picture, at a scale a plan can have (0.5 mm … 20 cm a pixel)
func lageGueltig(pp []passpunkt) (affin, bool) {
	if len(pp) != 3 {
		return affin{}, false
	}
	for _, p := range pp {
		for _, v := range []float64{p.Px[0], p.Px[1], p.M[0], p.M[1]} {
			if math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > 1e6 {
				return affin{}, false
			}
		}
	}
	a, ok := affinVon([3]pt{pp[0].Px, pp[1].Px, pp[2].Px}, [3]pt{pp[0].M, pp[1].M, pp[2].M})
	s := math.Sqrt(math.Abs(a.det()))
	return a, ok && s >= 0.0005 && s <= 0.2
}

// grundrissEbene is floor etage's plan picture for the page's layer „Grundriss“: its address (new with each
// picture), its size and, when laid, its pixels → metres; nil: none
func (b *bilder) grundrissEbene(etage string, alle map[string]grundriss) map[string]any {
	g, da := alle[etage]
	if !da {
		return nil
	}
	out := map[string]any{"bild": "grundriss/" + etage + ".jpg?v=" + strconv.FormatInt(g.Stand.UnixMilli(), 36), "px": [2]int{g.Breite, g.Hoehe}, "stand": g.Stand}
	if a, ok := lageGueltig(g.Passpunkte); ok {
		out["px_zu_m"], out["quelle"] = a, g.Quelle
	}
	return out
}

// ---- the photos ----

// fotos are room raum's photos' ids, oldest first (their files' names are their times)
func (b *bilder) fotos(raum string) []string {
	if b == nil || b.dir == "" || !nameRE.MatchString(raum) {
		return nil
	}
	es, _ := os.ReadDir(b.pfad("raumfotos", raum))
	var out []string
	for _, e := range es {
		if id, ok := strings.CutSuffix(e.Name(), ".jpg"); ok && !strings.HasSuffix(id, ".klein") && nameRE.MatchString(id) {
			out = append(out, id)
		}
	}
	slices.Sort(out)
	return out
}

// fotoNeu keeps a photo of room raum (as Homes' id, or a new one by the time) with its thumbnail
func (b *bilder) fotoNeu(raum, id string, jpg []byte) (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.fotos(raum)) >= maxFotos {
		return "", errVoll
	}
	src, _, err := image.Decode(bytes.NewReader(jpg))
	if err != nil {
		return "", errBild
	}
	klein, _, _, err := verkleinern(src, kleinKante)
	if err != nil {
		return "", err
	}
	if id == "" {
		var zufall [3]byte
		rand.Read(zufall[:])
		id = "r" + strconv.FormatInt(time.Now().UnixMilli(), 36) + hex.EncodeToString(zufall[:]) // by time, never twice
	}
	dir := b.pfad("raumfotos", raum)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	if err := bildSchreiben(filepath.Join(dir, id+".klein.jpg"), klein); err != nil {
		return "", err
	}
	return id, bildSchreiben(filepath.Join(dir, id+".jpg"), jpg)
}

// fotoLesen is a kept photo (klein: its thumbnail; px > 0: made at most that many pixels)
func (b *bilder) fotoLesen(raum, id string, klein bool, px int) ([]byte, error) {
	if b == nil || b.dir == "" || !nameRE.MatchString(raum) || !nameRE.MatchString(id) {
		return nil, os.ErrNotExist
	}
	name := id + map[bool]string{true: ".klein.jpg", false: ".jpg"}[klein]
	raw, err := os.ReadFile(b.pfad("raumfotos", raum, name))
	if err != nil || px <= 0 {
		return raw, err
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	out, _, _, err := verkleinern(src, px)
	return out, err
}

// ---- the rooms ----

func (b *bilder) raeume() (map[string]raumEigen, error) {
	alle := map[string]raumEigen{}
	if b == nil || b.dir == "" {
		return alle, nil
	}
	raw, err := os.ReadFile(b.pfad("raeume.json"))
	if errors.Is(err, os.ErrNotExist) {
		return alle, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &alle)
	}
	return alle, err
}

// raeumeAnwenden puts the admins' names and areas into the plan's rooms (each room then keeps its plan name as
// `schluessel`, the key it is changed by; the page takes its name where there is none); a plan or a file that
// does not read stays as it came
func (b *bilder) raeumeAnwenden(plan []byte) []byte {
	eigen, err := b.raeume()
	if err != nil {
		log.Printf("rundgang: raeume.json: %v (the plan's rooms as they are)", err)
		return plan
	}
	var a map[string]any
	if len(eigen) == 0 || json.Unmarshal(plan, &a) != nil {
		return plan // none: the plan as the file has it, byte for byte
	}
	gs, _ := a["geschosse"].([]any)
	for _, x := range gs {
		g, _ := x.(map[string]any)
		id, _ := g["id"].(string)
		rs, _ := g["raeume"].([]any)
		for _, y := range rs {
			r, _ := y.(map[string]any)
			name, _ := r["name"].(string)
			r["schluessel"] = name
			e, da := eigen[id+"/"+name]
			if !da {
				continue
			}
			if e.Anzeige != "" {
				r["anzeige"] = e.Anzeige
			}
			if e.Bereich == keinBereich {
				delete(r, "bereich")
			} else if e.Bereich != "" {
				r["bereich"] = e.Bereich
			}
		}
	}
	out, err := json.Marshal(a)
	if err != nil {
		return plan
	}
	return out
}

// keinBereich: an admin said the room is no HA area
const keinBereich = "-"

// ---- the page's requests (an admin's changes; the pictures for everyone signed in) ----

// grundrissBild: GET grundriss/<floor>.jpg
func (b *bilder) grundrissBild(w http.ResponseWriter, r *http.Request) {
	etage, ok := strings.CutSuffix(r.PathValue("datei"), ".jpg")
	if !ok || !nameRE.MatchString(etage) {
		http.NotFound(w, r)
		return
	}
	raw, err := os.ReadFile(b.pfad("grundrisse", etage+".jpg"))
	if err != nil {
		satzAntwort(w, http.StatusNotFound, "Für dieses Geschoss liegt kein Grundriss vor.")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Write(raw)
}

// lesenBild reads an upload's body: the picture's bytes, at most bildBytes
func lesenBild(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, bildBytes+1))
	if err != nil || len(raw) == 0 {
		satzAntwort(w, http.StatusRequestEntityTooLarge, "Das Bild ist zu groß – höchstens 20 MB.")
		return nil, false
	}
	return raw, true
}

// nurAdmin answers 403 with satz for anyone else; true: go on
func nurAdmin(w http.ResponseWriter, r *http.Request, satz string) bool {
	if !istAdmin(r) {
		satzAntwort(w, http.StatusForbidden, satz)
		return false
	}
	return true
}

const saysNurAdmin = "Das Haus einrichten dürfen nur Admins."

// grundrissHochladen: POST grundriss/<floor>, the picture as the body; it is not laid until an admin lays it
func (b *bilder) grundrissHochladen(w http.ResponseWriter, r *http.Request) {
	etage := r.PathValue("etage")
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	if !nameRE.MatchString(etage) {
		satzAntwort(w, http.StatusNotFound, "Dieses Geschoss gibt es nicht.")
		return
	}
	raw, ok := lesenBild(w, r)
	if !ok {
		return
	}
	jpg, bw, bh, err := bildNeu(raw, grundrissKante)
	if err != nil {
		satzAntwort(w, http.StatusUnsupportedMediaType, "Das ist kein Bild, das der Rundgang lesen kann – nimm ein Foto oder ein PNG.")
		return
	}
	if err := b.grundrissSetzen(etage, jpg, bw, bh, nil, ""); err != nil {
		log.Printf("rundgang: grundriss %s: %v", etage, err)
		satzAntwort(w, http.StatusInternalServerError, "Der Grundriss ließ sich nicht speichern.")
		return
	}
	zeile(map[string]any{"ereignis": "grundriss", "etage": etage, "breite": bw, "hoehe": bh, "bytes": len(jpg)})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"satz": "Grundriss gespeichert. Leg ihn jetzt auf den Plan.", "breite": bw, "hoehe": bh})
}

// grundrissLegen: POST grundriss/<floor>/lage {passpunkte}, where the picture lies in the plan's metres
func (b *bilder) grundrissLegen(w http.ResponseWriter, r *http.Request) {
	etage := r.PathValue("etage")
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	var q struct{ Passpunkte []passpunkt }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&q) != nil {
		satzAntwort(w, http.StatusBadRequest, "Diese Lage des Grundrisses lässt sich nicht lesen.")
		return
	}
	if _, ok := lageGueltig(q.Passpunkte); !ok {
		satzAntwort(w, http.StatusBadRequest, "So kann der Grundriss nicht liegen – leg ihn noch einmal hin.")
		return
	}
	err := b.grundrissAendern(etage, func(g *grundriss) *grundriss {
		if g == nil {
			return nil
		}
		g.Passpunkte, g.Quelle = q.Passpunkte, "hand"
		return g
	})
	if alle, _ := b.grundrisse(); err == nil && alle[etage].Breite == 0 {
		satzAntwort(w, http.StatusNotFound, "Für dieses Geschoss liegt kein Grundriss vor – lade erst einen hoch.")
		return
	}
	if err != nil {
		log.Printf("rundgang: grundriss %s: %v", etage, err)
		satzAntwort(w, http.StatusInternalServerError, "Die Lage ließ sich nicht speichern.")
		return
	}
	a, _ := lageGueltig(q.Passpunkte)
	zeile(map[string]any{"ereignis": "grundriss_gelegt", "etage": etage, "m_pro_px": rund(math.Sqrt(math.Abs(a.det()))), "gespiegelt": a.det() < 0})
	satzAntwort(w, http.StatusOK, "Der Grundriss liegt jetzt so.")
}

// grundrissLoeschen: DELETE grundriss/<floor>
func (b *bilder) grundrissLoeschen(w http.ResponseWriter, r *http.Request) {
	etage := r.PathValue("etage")
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	if !nameRE.MatchString(etage) {
		satzAntwort(w, http.StatusNotFound, "Dieses Geschoss gibt es nicht.")
		return
	}
	err := b.grundrissAendern(etage, func(*grundriss) *grundriss { return nil })
	if err == nil {
		err = os.Remove(b.pfad("grundrisse", etage+".jpg"))
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Printf("rundgang: grundriss %s: %v", etage, err)
		satzAntwort(w, http.StatusInternalServerError, "Der Grundriss ließ sich nicht löschen.")
		return
	}
	zeile(map[string]any{"ereignis": "grundriss_weg", "etage": etage})
	satzAntwort(w, http.StatusOK, "Grundriss gelöscht.")
}

// fotoHochladen: POST foto/<area>, the picture as the body; answers its id
func (b *bilder) fotoHochladen(w http.ResponseWriter, r *http.Request) {
	raum := r.PathValue("raum")
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	if !nameRE.MatchString(raum) {
		satzAntwort(w, http.StatusNotFound, "Diesen Raum gibt es nicht.")
		return
	}
	raw, ok := lesenBild(w, r)
	if !ok {
		return
	}
	jpg, bw, bh, err := bildNeu(raw, 0)
	if err != nil {
		satzAntwort(w, http.StatusUnsupportedMediaType, "Das ist kein Foto, das der Rundgang lesen kann.")
		return
	}
	id, err := b.fotoNeu(raum, "", jpg)
	switch {
	case errors.Is(err, errVoll):
		satzAntwort(w, http.StatusConflict, fmt.Sprintf("Ein Raum hat höchstens %d Fotos – lösch erst eines.", maxFotos))
		return
	case err != nil:
		log.Printf("rundgang: foto %s: %v", raum, err)
		satzAntwort(w, http.StatusInternalServerError, "Das Foto ließ sich nicht speichern.")
		return
	}
	zeile(map[string]any{"ereignis": "foto", "raum": raum, "id": id, "breite": bw, "hoehe": bh, "panorama": bw >= 2*bh})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"satz": "Foto gespeichert.", "id": id, "panorama": bw >= 2*bh})
}

// fotoLoeschen: DELETE foto/<area>/<id>, one the Rundgang keeps
func (b *bilder) fotoLoeschen(w http.ResponseWriter, r *http.Request) {
	raum, id := r.PathValue("raum"), r.PathValue("id")
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	if !nameRE.MatchString(raum) || !nameRE.MatchString(id) || !slices.Contains(b.fotos(raum), id) {
		satzAntwort(w, http.StatusNotFound, "Dieses Foto gibt es hier nicht (mehr).")
		return
	}
	b.mu.Lock()
	err := os.Remove(b.pfad("raumfotos", raum, id+".jpg"))
	os.Remove(b.pfad("raumfotos", raum, id+".klein.jpg"))
	b.mu.Unlock()
	if err != nil {
		log.Printf("rundgang: foto %s/%s: %v", raum, id, err)
		satzAntwort(w, http.StatusInternalServerError, "Das Foto ließ sich nicht löschen.")
		return
	}
	zeile(map[string]any{"ereignis": "foto_weg", "raum": raum, "id": id})
	satzAntwort(w, http.StatusOK, "Foto gelöscht.")
}

// raumSetzen: POST raum {etage, raum (its plan name), anzeige, bereich ("-": none, "": as the plan says)}
func (b *bilder) raumSetzen(w http.ResponseWriter, r *http.Request) {
	if !nurAdmin(w, r, saysNurAdmin) {
		return
	}
	var q struct{ Etage, Raum, Anzeige, Bereich string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&q) != nil || !nameRE.MatchString(q.Etage) || q.Raum == "" || len(q.Raum) > 80 {
		satzAntwort(w, http.StatusBadRequest, "Geschoss und Raum, bitte.")
		return
	}
	q.Anzeige = strings.TrimSpace(q.Anzeige)
	if len([]rune(q.Anzeige)) > 60 || strings.ContainsAny(q.Anzeige, "\n\r\t<>") || q.Bereich != "" && q.Bereich != keinBereich && !nameRE.MatchString(q.Bereich) {
		satzAntwort(w, http.StatusBadRequest, "Ein Name in einer Zeile, höchstens 60 Zeichen.")
		return
	}
	b.mu.Lock()
	alle, err := b.raeume()
	if err == nil {
		k := q.Etage + "/" + q.Raum
		if q.Anzeige == "" && q.Bereich == "" {
			delete(alle, k)
		} else {
			alle[k] = raumEigen{Anzeige: q.Anzeige, Bereich: q.Bereich}
		}
		raw, _ := json.MarshalIndent(alle, "", " ")
		if err = os.MkdirAll(b.dir, 0o755); err == nil {
			err = ablage.Ersetzen(b.pfad("raeume.json"), raw)
		}
	}
	b.mu.Unlock()
	if err != nil {
		log.Printf("rundgang: raeume.json: %v", err)
		satzAntwort(w, http.StatusInternalServerError, "Der Raum ließ sich nicht speichern.")
		return
	}
	zeile(map[string]any{"ereignis": "raum", "etage": q.Etage, "raum": q.Raum, "anzeige": q.Anzeige, "bereich": q.Bereich})
	satzAntwort(w, http.StatusOK, "Gespeichert.")
}

// einsetzen puts the Rundgang's own into its answer to the page: each room's photos after Homes' (`eigene_fotos`:
// the ones kept here, an admin may delete them), each floor's plan picture (`grundriss_bild`)
func (b *bilder) einsetzen(antwort []byte) []byte {
	if b == nil || b.dir == "" {
		return antwort
	}
	var a map[string]any
	if json.Unmarshal(antwort, &a) != nil {
		return antwort
	}
	gs, err := b.grundrisse()
	if err != nil {
		log.Printf("rundgang: grundrisse.json: %v", err)
	}
	etagen, _ := a["etagen"].([]any)
	for _, x := range etagen {
		em, _ := x.(map[string]any)
		id, _ := em["id"].(string)
		if g := b.grundrissEbene(id, gs); g != nil {
			em["grundriss_bild"] = g
		}
		rs, _ := em["raeume"].([]any)
		for _, y := range rs {
			r, _ := y.(map[string]any)
			raum, _ := r["id"].(string)
			eigene := b.fotos(raum)
			if len(eigene) == 0 {
				continue
			}
			alt, _ := r["fotos"].([]any)
			for _, f := range eigene {
				if !slices.Contains(alt, any(f)) {
					alt = append(alt, f)
				}
			}
			r["fotos"], r["eigene_fotos"] = alt, eigene
		}
	}
	out, err := json.Marshal(a)
	if err != nil {
		return antwort
	}
	return out
}
