// Package protokollfake keeps what a package's tests log and looks in it for
// what those tests' people keep in the Rundgang (package protokoll): every flow
// they run is one more check that the log names nothing of it.
package protokollfake

import (
	"fmt"
	"io"
	"log"
	"os"
	"regexp"
	"strings"
	"testing"
)

// Inhalte are rooms, things, devices and people the tests know, whole words.
var Inhalte = []string{"anna", "ben", "wohnzimmer", "küche", "kueche", "schlafen", "atelier", "vorrat", "ecksofa", "sofa", "couchtisch", "esstisch", "vorratsregal", "backofen",
	"waschmaschine", "light.bad", "media_player.bad", "switch.waschmaschine", "vacuum.robert"}

// Main is a package's TestMain: m's tests, then their log read. More are
// words of that package alone.
func Main(m *testing.M, mehr ...string) {
	f, err := os.CreateTemp("", "protokoll")
	if err != nil {
		log.Fatal(err)
	}
	defer os.Remove(f.Name())
	stderr := os.Stderr
	os.Stderr = f // where a test puts the log back to
	log.SetOutput(f)
	code := m.Run()
	f.Seek(0, io.SeekStart)
	b, _ := io.ReadAll(f)
	os.Remove(f.Name())
	worte := append(append([]string{}, Inhalte...), mehr...)
	for i, w := range worte {
		worte[i] = regexp.QuoteMeta(w)
	}
	re := regexp.MustCompile(`(?i)(?:^|[^\pL\pN])(` + strings.Join(worte, "|") + `)(?:$|[^\pL\pN])`)
	n := 0
	for _, l := range strings.Split(string(b), "\n") {
		if !strings.Contains(l, "rundgang") {
			continue
		}
		n++
		if m := re.FindStringSubmatch(l); m != nil {
			fmt.Printf("the log names „%s“, which people keep in the Rundgang: %s\n", m[1], l)
			code = 1
		}
	}
	if code != 0 {
		stderr.Write(b)
	} else {
		fmt.Printf("%d lines of the log read\n", n)
	}
	os.Exit(code)
}
