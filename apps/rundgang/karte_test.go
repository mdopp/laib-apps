package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"slices"
	"strings"
	"testing"
)

// A made-up Robert for the demo house's Erdgeschoss, drawn as deebot-client draws its SVG: a palette PNG, one pixel
// 5 cm, laid on the plan mirrored and turned a quarter (demo/haus.json's roboterkarte, demoPasspunkte). What stands
// where he never gets, in metres:
//   - Wohnzimmer: an L sofa along the left wall, a cupboard along the right one, a low coffee table, a block of
//     0.55 m² by the front door nobody named, a small one of 0.2 m², a seam 15 cm deep along the front wall (the
//     wall, drawn a little off), three single specks of noise;
//   - Küche: the legs of a table and four chairs (single wall pixels).

const kartenB, kartenH = 160, 150

type kasten struct{ x0, y0, x1, y1 float64 }

func (k kasten) hat(p pt) bool { return p[0] >= k.x0 && p[0] < k.x1 && p[1] >= k.y0 && p[1] < k.y1 }

var (
	demoSofaL      = []kasten{{0.25, 1.2, 1.15, 3.4}, {1.15, 2.5, 2.1, 3.4}}
	demoHinderniss = []kasten{{5.55, 1.6, 5.95, 2.8}, {2.5, 2.6, 3.5, 3.2}, {5.35, 0.35, 5.95, 1.35}, {3.0, 0.5, 3.45, 0.95}, {0.5, 0.2, 4.0, 0.45}}
	demoRauschen   = []pt{{3.8, 1.5}, {4.6, 2.3}, {1.0, 0.7}}
)

// demoBeine: four table legs and four chairs' legs around a table at (1.4, 5.6), its long side along x
func demoBeine() []pt {
	var out []pt
	for _, s := range [][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
		out = append(out, pt{1.4 + 0.6*s[0], 5.6 + 0.3*s[1]})
		c := pt{1.4 + 0.35*s[0], 5.6 + 0.65*s[1]}
		for _, d := range [][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
			out = append(out, pt{c[0] + 0.18*d[0], c[1] + 0.18*d[1]})
		}
	}
	return out
}

// demoKarteMalen draws the map; leer: the Küche never cleaned (a door that was shut)
func demoKarteMalen(t testing.TB, leer bool) []byte {
	t.Helper()
	b, err := os.ReadFile("demo/haus.json")
	if err != nil {
		t.Fatal(err)
	}
	var plan struct{ Geschosse []planGeschoss }
	if err := json.Unmarshal(b, &plan); err != nil {
		t.Fatal(err)
	}
	var g planGeschoss
	for _, x := range plan.Geschosse {
		if x.ID == "erdgeschoss" {
			g = x
		}
	}
	pal := color.Palette{color.NRGBA{0, 0, 0, 0}, color.NRGBA{0xba, 0xda, 0xff, 0xff}, color.NRGBA{0x4e, 0x96, 0xe2, 0xff}, color.NRGBA{0x1a, 0x81, 0xed, 0xff},
		color.NRGBA{0xde, 0xe9, 0xfb, 0xff}, color.NRGBA{0xed, 0xf3, 0xfb, 0xff}}
	img := image.NewPaletted(image.Rect(0, 0, kartenB, kartenH), pal)
	// a pixel's middle → metres as demoPasspunkte lay it (x = v/20 − 1, y = u/20 − 0.5), written as two steps through a
	// picture of 100 px a metre so the file stays the same to the bit
	a := complex(0, 0.2)
	tt := complex(150, 0)
	beine := demoBeine()
	for v := range kartenH {
		for u := range kartenB {
			q := (complex(float64(u)+0.5, float64(v)+0.5) - tt) / a
			p := pt{(real(q) - 100) / 100, (700 - imag(q)) / 100}
			c := uint8(0)
			inRaum := false
			for _, r := range g.Raeume {
				inRaum = inRaum || innen(p, r.Umriss)
			}
			if inRaum {
				c = 1
				if p[0] > 3.2 && p[1] < 3.9 && p[1] > 1.5 {
					c = 3 // a carpet
				}
			}
			for _, w := range g.Waende {
				if abstandStrecke(p, w.A, w.B) < w.Dicke/2 {
					c = 2
				}
			}
			for _, k := range append(append([]kasten{}, demoSofaL...), demoHinderniss...) {
				if k.hat(p) {
					c = 0
				}
			}
			for _, s := range demoRauschen {
				if math.Abs(p[0]-s[0]) < 0.025 && math.Abs(p[1]-s[1]) < 0.025 {
					c = 4
				}
			}
			for _, s := range beine {
				if math.Abs(p[0]-s[0]) < 0.025 && math.Abs(p[1]-s[1]) < 0.025 {
					c = 2
				}
			}
			if leer && p[0] > 0.2 && p[0] < 2.95 && p[1] > 4.05 && p[1] < 7.0 {
				c = 0
			}
			for _, tr := range g.Treppen {
				if innen(p, tr.Umriss) {
					c = 0
				}
			}
			img.SetColorIndex(u, v, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return []byte(fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d"><defs><g id="c"><circle r="5"/></g></defs>`+
		`<image style="image-rendering: pixelated" href="data:image/png;base64,%s"/><use href="#c" x="40" y="30"/></svg>`, kartenB, kartenH, base64.StdEncoding.EncodeToString(buf.Bytes())))
}

func demoKarte(t testing.TB, leer bool) *karte {
	t.Helper()
	k, err := karteNachPasspunkten(demoKarteMalen(t, leer), "image/svg+xml", demoRoboterkarte())
	if err != nil {
		t.Fatal(err)
	}
	return k
}

// The picture the browser test's Homes relays (e2e/homes-fake.js) is this map; UPDATE=1 writes it anew.
func TestDemoKarteDatei(t *testing.T) {
	want := demoKarteMalen(t, false)
	if os.Getenv("UPDATE") != "" {
		if err := os.WriteFile("e2e/karte-erdgeschoss.svg", want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile("e2e/karte-erdgeschoss.svg")
	if err != nil {
		t.Fatal(err)
	}
	// the same pixels: Go's PNG encoder compresses differently from one version to the next
	a, errA := karteNachPasspunkten(got, "image/svg+xml", demoRoboterkarte())
	b, errB := karteNachPasspunkten(want, "image/svg+xml", demoRoboterkarte())
	if errA != nil || errB != nil || a.w != b.w || a.h != b.h || !slices.Equal(a.frei, b.frei) {
		t.Errorf("e2e/karte-erdgeschoss.svg is not the demo's map (UPDATE=1 go test -run TestDemoKarteDatei): %v %v", errA, errB)
	}
}

// Ablauf A-36: der Weg von den Metern des Plans zu Roberts Pixeln: eine Wand des Plans liegt auf seiner Wand, der
// Boden auf seinem Boden; 5 cm ein Pixel. Ein Bild ohne seine Farben, ohne eingebettetes Bild oder von fremdem Typ:
// nicht gelesen, und der Grund ist ein Satz; das PNG allein geht auch.
func TestKarteLesen(t *testing.T) {
	k := demoKarte(t, false)
	if math.Abs(k.pixelM-0.05) > 1e-6 {
		t.Errorf("a pixel is %.4f m", k.pixelM)
	}
	for _, c := range []struct {
		p    pt
		frei bool
	}{{pt{3.0, 2.0}, true}, {pt{0.1, 2.0}, false}, {pt{0.6, 2.0}, false}, {pt{2.0, 1.6}, true}, {pt{1.6, 5.0}, true}, {pt{5.0, 5.0}, false}, {pt{-1, -1}, false}} {
		if got := k.bei(c.p); got != c.frei {
			t.Errorf("cleaned at %v: %v, want %v", c.p, got, c.frei)
		}
	}
	svg := demoKarteMalen(t, false)
	for name, c := range map[string]struct {
		bild []byte
		typ  string
		satz string
	}{
		"kein Bild darin": {[]byte(`<svg viewBox="0 0 160 150"></svg>`), "image/svg+xml", "eingebettetes Bild"},
		"jpeg":            {svg, "image/jpeg", "liest der Rundgang nicht"},
		"fremde Farben":   {fremdeFarben(t), "image/png", "kein Boden"},
		"png geht":        {pngAus(t, svg), "image/png", ""},
	} {
		k, err := karteNachPasspunkten(c.bild, c.typ, demoRoboterkarte())
		if c.satz == "" {
			if err != nil || !k.bei(pt{3.0, 2.0}) || k.bei(pt{0.6, 2.0}) {
				t.Errorf("%s: %v", name, err)
			}
			continue
		}
		if err == nil || !strings.Contains(err.Error(), c.satz) {
			t.Errorf("%s: %v, want …%s…", name, err, c.satz)
		}
	}
}

func pngAus(t *testing.T, svg []byte) []byte {
	t.Helper()
	m := imageRE.FindSubmatch(svg)
	b, err := base64.StdEncoding.DecodeString(string(m[1]))
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func fremdeFarben(t *testing.T) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, kartenB, kartenH))
	for i := range img.Pix {
		img.Pix[i] = 0x80
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}
