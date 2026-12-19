package main

// Robert's map (owner 2026-12-19: „Wo der Roboter nie hinkommt, steht etwas Großes“). Homes keeps the picture of
// the robot's map a floor's plan is aligned on and serves it with the alignment (homes internal/pages/rundgang.go:
// the floor's `karte` and GET /intern/rundgang/karte/<floor>); what its pixels mean is the Rundgang's (homes ADR 0008).
// A point of the house in metres goes to the picture by three steps: the plan's `grundriss` (haus.json: metres ↔
// Homes' plan picture's pixels), the plan's width (Homes' unit), Homes' alignment (plan → map, in the map's widths).
//
// The picture is deebot-client's SVG (an embedded palette PNG, one pixel 5 cm, `viewBox` its size) or a PNG. Its
// colours: floor #badaff and carpet #1a81ed the robot cleaned; everything else (wall #4e96e2, never scanned,
// possible obstacle, transparent) is where it did not get.

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	"image/png"
	"math"
	"math/cmplx"
	"regexp"
	"strconv"
	"strings"
)

// homesKarte is a floor's `karte` in Homes' answer: the picture's type and time, the alignment
type homesKarte struct {
	Typ   string  `json:"typ"`
	Stand string  `json:"stand"`
	S     float64 `json:"s"`
	W     float64 `json:"w"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Seite float64 `json:"seite"`
}

// grundrissPunkte is haus.json's `grundriss`: two points of Homes' plan picture (px, y down) and their metres
type grundrissPunkte struct {
	Px [][2]float64 `json:"px"`
	M  [][2]float64 `json:"m"`
}

// errKeinGrundriss: the plan does not say where Homes' plan picture of the floor lies
var errKeinGrundriss = errors.New("haus.json sagt für diese Etage nicht, wo Homes' Grundriss liegt (grundriss)")

// karte is a robot's map, read: per pixel whether the robot cleaned it, and the way from metres to its pixels
type karte struct {
	w, h   int
	frei   []bool // the robot cleaned it (floor, carpet)
	zuPx   func(pt) (float64, float64)
	stand  string
	pixelM float64 // metres per pixel, as the alignments say (deebot: 0.05)
}

var (
	viewBoxRE = regexp.MustCompile(`viewBox="\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)\s*"`)
	imageRE   = regexp.MustCompile(`<image\b[^>]*?href="data:image/png;base64,([A-Za-z0-9+/=\s]+)"[^>]*>`)
	attrRE    = func(n string) *regexp.Regexp { return regexp.MustCompile(`\s` + n + `="([-\d.eE]+)"`) }
	bildAttr  = map[string]*regexp.Regexp{"x": attrRE("x"), "y": attrRE("y"), "width": attrRE("width"), "height": attrRE("height")}
)

// karteLesen reads the picture (typ: image/svg+xml or image/png) and the way from the plan's metres to it; an error
// says why it cannot be used
func karteLesen(bild []byte, typ string, hk homesKarte, gr *grundrissPunkte, planBreite float64) (*karte, error) {
	if gr == nil || len(gr.Px) != 2 || len(gr.M) != 2 {
		return nil, errKeinGrundriss
	}
	if planBreite <= 0 || hk.S <= 0 || hk.Seite <= 0 {
		return nil, errors.New("Homes nennt keine Ausrichtung")
	}
	var img image.Image
	var err error
	vb := [4]float64{0, 0, 0, 0}    // the picture's own frame: SVG viewBox, PNG its pixels
	platz := [4]float64{0, 0, 0, 0} // where the PNG lies in that frame
	switch typ {
	case "image/png":
		img, err = png.Decode(bytes.NewReader(bild))
		if err == nil {
			b := img.Bounds()
			vb = [4]float64{0, 0, float64(b.Dx()), float64(b.Dy())}
			platz = vb
		}
	case "image/svg+xml":
		img, vb, platz, err = svgLesen(bild)
	default:
		return nil, fmt.Errorf("ein Bild vom Typ %q liest der Rundgang nicht", typ)
	}
	if err != nil {
		return nil, err
	}
	if math.Abs(vb[3]/vb[2]-hk.Seite) > 0.02*hk.Seite {
		return nil, fmt.Errorf("das Bild ist %.3f Breiten hoch, ausgerichtet war es auf %.3f: der Sauger hat die Karte neu gezeichnet", vb[3]/vb[2], hk.Seite)
	}
	b := img.Bounds()
	k := &karte{w: b.Dx(), h: b.Dy(), frei: make([]bool, b.Dx()*b.Dy()), stand: hk.Stand}
	n := 0
	for y := range k.h {
		for x := range k.w {
			if k.frei[y*k.w+x] = befahren(img.At(b.Min.X+x, b.Min.Y+y)); k.frei[y*k.w+x] {
				n++
			}
		}
	}
	if n == 0 {
		return nil, errors.New("auf dem Bild ist kein Boden in den Farben des Saugers")
	}
	zuPlan := metreZuPlanPx(gr)
	if zuPlan == nil {
		return nil, errors.New("die zwei Punkte des grundriss liegen aufeinander")
	}
	a := cmplx.Rect(hk.S, hk.W)
	t := complex(hk.X, hk.Y)
	k.zuPx = func(p pt) (float64, float64) {
		u, v := zuPlan(p)
		q := a*complex(u/planBreite, v/planBreite) + t // in the map's widths, y down
		fx, fy := real(q), imag(q)/hk.Seite
		vx, vy := vb[0]+fx*vb[2], vb[1]+fy*vb[3]
		return (vx - platz[0]) * float64(k.w) / platz[2], (vy - platz[1]) * float64(k.h) / platz[3]
	}
	x0, y0 := k.zuPx(pt{0, 0})
	x1, y1 := k.zuPx(pt{1, 0})
	k.pixelM = 1 / math.Hypot(x1-x0, y1-y0)
	return k, nil
}

// svgLesen: the embedded PNG of a deebot-client SVG, the viewBox and where the PNG lies in it
func svgLesen(bild []byte) (image.Image, [4]float64, [4]float64, error) {
	var vb, platz [4]float64
	m := viewBoxRE.FindSubmatch(bild)
	im := imageRE.FindSubmatch(bild)
	if m == nil || im == nil {
		return nil, vb, platz, errors.New("die Karte hat kein eingebettetes Bild mit viewBox")
	}
	for i := range 4 {
		vb[i], _ = strconv.ParseFloat(string(m[i+1]), 64)
	}
	if vb[2] <= 0 || vb[3] <= 0 {
		return nil, vb, platz, errors.New("die viewBox der Karte ist leer")
	}
	roh, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(string(im[1])), ""))
	if err != nil {
		return nil, vb, platz, fmt.Errorf("das Bild in der Karte: %w", err)
	}
	img, err := png.Decode(bytes.NewReader(roh))
	if err != nil {
		return nil, vb, platz, fmt.Errorf("das Bild in der Karte: %w", err)
	}
	b := img.Bounds()
	platz = [4]float64{0, 0, float64(b.Dx()), float64(b.Dy())} // an <image> without a size has its own
	for i, n := range []string{"x", "y", "width", "height"} {
		if a := bildAttr[n].FindSubmatch(im[0]); a != nil {
			platz[i], _ = strconv.ParseFloat(string(a[1]), 64)
		}
	}
	if platz[2] <= 0 || platz[3] <= 0 {
		return nil, vb, platz, errors.New("das Bild in der Karte hat keine Größe")
	}
	return img, vb, platz, nil
}

// befahren: a pixel the robot cleaned, by deebot-client's colours (floor, carpet)
func befahren(c interface{ RGBA() (r, g, b, a uint32) }) bool {
	r, g, b, a := c.RGBA()
	if a < 0x8000 {
		return false
	}
	nah := func(hex uint32) bool {
		d := func(x, y uint32) bool { return math.Abs(float64(x>>8)-float64(y)) <= 8 }
		return d(r, hex>>16&0xff) && d(g, hex>>8&0xff) && d(b, hex&0xff)
	}
	return nah(0xbadaff) || nah(0x1a81ed)
}

// bei: whether the robot cleaned where p (metres) lies; false off the picture
func (k *karte) bei(p pt) bool {
	x, y := k.zuPx(p)
	xi, yi := int(math.Floor(x)), int(math.Floor(y))
	if xi < 0 || yi < 0 || xi >= k.w || yi >= k.h {
		return false
	}
	return k.frei[yi*k.w+xi]
}

// metreZuPlanPx is the inverse of the page's rahmenVon (web/dinge.js): metres → Homes' plan picture's pixels
func metreZuPlanPx(g *grundrissPunkte) func(pt) (float64, float64) {
	a1, a2 := complex(g.Px[0][0], -g.Px[0][1]), complex(g.Px[1][0], -g.Px[1][1])
	b1, b2 := complex(g.M[0][0], g.M[0][1]), complex(g.M[1][0], g.M[1][1])
	if cmplx.Abs(a2-a1) < 1 || cmplx.Abs(b2-b1) < 1e-6 {
		return nil
	}
	k := (b2 - b1) / (a2 - a1)
	return func(p pt) (float64, float64) {
		z := a1 + (complex(p[0], p[1])-b1)/k
		return real(z), -imag(z)
	}
}
