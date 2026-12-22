package main

// Robert's map (owner 2026-12-19: „Wo der Roboter nie hinkommt, steht etwas Großes“). The Rundgang keeps the robot's
// maps (kartenablage.go) and lays a floor's by its tie points (roboterkarte.go); what its pixels mean is the
// Rundgang's (homes ADR 0008).
//
// The picture is deebot-client's SVG (an embedded palette PNG, one pixel 5 cm, `viewBox` its size) or a PNG. Its
// colours: floor #badaff and carpet #1a81ed the robot cleaned; everything else (wall #4e96e2, never scanned,
// possible obstacle, transparent) is where it did not get.

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/mdopp/laib-apps/apps/rundgang/protokoll"
)

// karte is a robot's map, read: per pixel whether the robot cleaned it, and the way from metres to its pixels
type karte struct {
	w, h   int
	frei   []bool // the robot cleaned it (floor, carpet)
	zuPx   affin  // metres → the picture's pixels (y down)
	stand  string
	pixelM float64    // metres per pixel, as the alignments say (deebot: 0.05)
	png    []byte     // the picture itself (an SVG's embedded PNG): the top view's layer „Roberts Karte“
	quelle string     // passpunkte: haus.json's or roboterkarte.json's roboterkarte
	vb     [4]float64 // the map's viewBox, and where its PNG lies in it: Robert's Wi-Fi is measured in the viewBox
	platz  [4]float64
	namen  []string // the map's ids as Homes names it (its id, its name): the Wi-Fi of the same map lies on it
}

var (
	viewBoxRE = regexp.MustCompile(`viewBox="\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)\s*"`)
	imageRE   = regexp.MustCompile(`<image\b[^>]*?href="data:image/png;base64,([A-Za-z0-9+/=\s]+)"[^>]*>`)
	attrRE    = func(n string) *regexp.Regexp { return regexp.MustCompile(`\s` + n + `="([-\d.eE]+)"`) }
	bildAttr  = map[string]*regexp.Regexp{"x": attrRE("x"), "y": attrRE("y"), "width": attrRE("width"), "height": attrRE("height")}
)

// affin: x' = a0·x + a1·y + a2, y' = a3·x + a4·y + a5
type affin [6]float64

func (a affin) an(p pt) (float64, float64) {
	return a[0]*p[0] + a[1]*p[1] + a[2], a[3]*p[0] + a[4]*p[1] + a[5]
}

func (a affin) det() float64 { return a[0]*a[4] - a[1]*a[3] }

// umgekehrt is the way back; ok false when it squashes the plane flat
func (a affin) umgekehrt() (affin, bool) {
	d := a.det()
	if math.Abs(d) < 1e-12 {
		return affin{}, false
	}
	return affin{a[4] / d, -a[1] / d, (a[1]*a[5] - a[4]*a[2]) / d, -a[3] / d, a[0] / d, (a[3]*a[2] - a[0]*a[5]) / d}, true
}

// affinVon: the affine map through three points (von[i] → nach[i])
func affinVon(von, nach [3]pt) (affin, bool) {
	ux, uy := von[1][0]-von[0][0], von[1][1]-von[0][1]
	vx, vy := von[2][0]-von[0][0], von[2][1]-von[0][1]
	d := ux*vy - uy*vx
	if math.Abs(d) < 1e-9 {
		return affin{}, false
	}
	var a affin
	for k := range 2 {
		du, dv := nach[1][k]-nach[0][k], nach[2][k]-nach[0][k]
		a[3*k], a[3*k+1] = (du*vy-dv*uy)/d, (dv*ux-du*vx)/d
		a[3*k+2] = nach[0][k] - a[3*k]*von[0][0] - a[3*k+1]*von[0][1]
	}
	return a, true
}

// bildLesen: the picture (typ: image/svg+xml or image/png) as Robert's floor per pixel; its SVG frame (viewBox and
// where the PNG lies in it; a PNG: its pixels), in which Robert's Wi-Fi is measured
func bildLesen(bild []byte, typ string) (*karte, [4]float64, [4]float64, error) {
	var img image.Image
	var err error
	var vb, platz [4]float64
	roh := bild
	switch typ {
	case "image/png":
		img, err = pngLesen(bild)
		if err == nil {
			b := img.Bounds()
			vb = [4]float64{0, 0, float64(b.Dx()), float64(b.Dy())}
			platz = vb
		}
	case "image/svg+xml":
		img, roh, vb, platz, err = svgLesen(bild)
	default:
		return nil, vb, platz, protokoll.Errorf("ein Bild vom Typ %q liest der Rundgang nicht", typ)
	}
	if err != nil {
		return nil, vb, platz, err
	}
	b := img.Bounds()
	k := &karte{w: b.Dx(), h: b.Dy(), frei: make([]bool, b.Dx()*b.Dy()), png: roh, vb: vb, platz: platz}
	n := 0
	for y := range k.h {
		for x := range k.w {
			if k.frei[y*k.w+x] = befahren(img.At(b.Min.X+x, b.Min.Y+y)); k.frei[y*k.w+x] {
				n++
			}
		}
	}
	if n == 0 {
		return nil, vb, platz, protokoll.Errorf("auf dem Bild ist kein Boden in den Farben des Saugers")
	}
	return k, vb, platz, nil
}

// pngLesen decodes a map's PNG, of a map's size: a small file can unpack to more than the box's memory
func pngLesen(b []byte) (image.Image, error) {
	c, err := png.DecodeConfig(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	if c.Width > karteKante || c.Height > karteKante {
		return nil, protokoll.Errorf("%d×%d Pixel sind keine Karte eines Saugroboters", c.Width, c.Height)
	}
	return png.Decode(bytes.NewReader(b))
}

const karteKante = 5000 // pixels; Robert's are a few hundred

// svgLesen: the embedded PNG of a deebot-client SVG (decoded, and as it was), the viewBox and where the PNG lies in it
func svgLesen(bild []byte) (image.Image, []byte, [4]float64, [4]float64, error) {
	var vb, platz [4]float64
	m := viewBoxRE.FindSubmatch(bild)
	im := imageRE.FindSubmatch(bild)
	if m == nil || im == nil {
		return nil, nil, vb, platz, protokoll.Errorf("die Karte hat kein eingebettetes Bild mit viewBox")
	}
	for i := range 4 {
		vb[i], _ = strconv.ParseFloat(string(m[i+1]), 64)
	}
	if vb[2] <= 0 || vb[3] <= 0 {
		return nil, nil, vb, platz, protokoll.Errorf("die viewBox der Karte ist leer")
	}
	roh, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(string(im[1])), ""))
	if err == nil {
		var img image.Image
		if img, err = pngLesen(roh); err == nil {
			return svgPlatz(img, roh, im[0], vb)
		}
	}
	return nil, nil, vb, platz, protokoll.Errorf("das Bild in der Karte: %w", err)
}

// svgPlatz: where the <image> tag tag puts the PNG img in the viewBox vb (one without a size has its own)
func svgPlatz(img image.Image, roh, tag []byte, vb [4]float64) (image.Image, []byte, [4]float64, [4]float64, error) {
	b := img.Bounds()
	platz := [4]float64{0, 0, float64(b.Dx()), float64(b.Dy())}
	for i, n := range []string{"x", "y", "width", "height"} {
		if a := bildAttr[n].FindSubmatch(tag); a != nil {
			platz[i], _ = strconv.ParseFloat(string(a[1]), 64)
		}
	}
	if platz[2] <= 0 || platz[3] <= 0 {
		return nil, nil, vb, platz, protokoll.Errorf("das Bild in der Karte hat keine Größe")
	}
	return img, roh, vb, platz, nil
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
	x, y := k.zuPx.an(p)
	xi, yi := int(math.Floor(x)), int(math.Floor(y))
	if xi < 0 || yi < 0 || xi >= k.w || yi >= k.h {
		return false
	}
	return k.frei[yi*k.w+xi]
}
