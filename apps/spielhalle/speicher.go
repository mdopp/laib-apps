package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const maxHTML = 2 << 20 // a game's page; the Werkstatt sends no more (spielhalle.py MAX_HTML)

// spiel is one game as the Werkstatt sends it: which run, model and task it came from, its points and its page
type spiel struct {
	ID      string   `json:"id"`      // <run>/<suite>-<task>-<sample>
	Lauf    string   `json:"lauf"`    // the run's id
	Modell  string   `json:"modell"`  // llama's alias, or claude…
	Label   string   `json:"label"`   // the preset's label
	Suite   string   `json:"suite"`   // real, spiele
	Aufgabe string   `json:"aufgabe"` // asteroid, voxel, flipper
	Probe   int      `json:"probe"`   // the sample, from 0
	Punkte  *float64 `json:"punkte"`  // 0..1; nil: not scored
	Datum   string   `json:"datum"`   // the run's start, ISO
	Modus   string   `json:"modus"`
	Denken  *string  `json:"denken"`
	HTML    string   `json:"html,omitempty"`
	// a game the owner wished for (suite wunsch, laib Q4 2026-12-14): its name and his sentence, plain text
	Titel  string `json:"titel,omitempty"`
	Wunsch string `json:"wunsch,omitempty"`
}

const wunschSuite = "wunsch" // the owner's wished games, their own section „Gewünscht“

func (s spiel) gewuenscht() bool { return s.Suite == wunschSuite }

var (
	idMuster   = regexp.MustCompile(`^[A-Za-z0-9._:+-]{1,160}/[a-z0-9]{1,20}-[a-z0-9_]{1,40}-[0-9]{1,3}$`)
	wortMuster = regexp.MustCompile(`^[a-z0-9_]{1,40}$`)
)

func (s *spiel) pruefen() error {
	switch {
	case !idMuster.MatchString(s.ID):
		return errors.New("die id passt nicht")
	case !wortMuster.MatchString(s.Aufgabe) || !wortMuster.MatchString(s.Suite):
		return errors.New("Aufgabe oder Suite fehlt")
	case strings.TrimSpace(s.HTML) == "" || len(s.HTML) > maxHTML:
		return errors.New("die Seite fehlt oder ist zu groß")
	case s.Punkte != nil && (*s.Punkte < 0 || *s.Punkte > 1):
		return errors.New("Punkte außerhalb 0 bis 1")
	case len(s.Modell) > 80 || len(s.Label) > 120:
		return errors.New("der Name des Modells ist zu lang")
	case s.gewuenscht() && (strings.TrimSpace(s.Titel) == "" || utf8.RuneCountInString(s.Titel) > 80 || !schlicht(s.Titel)):
		return errors.New("ein gewünschtes Spiel braucht einen Namen, schlichter Text, höchstens 80 Zeichen")
	case utf8.RuneCountInString(s.Wunsch) > 300 || !schlicht(s.Wunsch):
		return errors.New("der Wunsch ist zu lang oder kein schlichter Text")
	}
	if s.Label == "" {
		s.Label = s.Modell
	}
	return nil
}

// schluessel: the game's name in the URL and on disk, from its id
func schluessel(id string) string {
	h := sha256.Sum256([]byte(id))
	return hex.EncodeToString(h[:8])
}

func (s spiel) zeit() time.Time {
	t, _ := time.Parse(time.RFC3339, s.Datum)
	return t
}

// store keeps each game as one JSON file in DATA_DIR/spiele (written whole, then renamed): the run files in the
// Werkstatt are the source, `werkstatt modelltest spielhalle` sends them all again
type store struct {
	dir string
	mu  sync.Mutex
}

func neuerStore(data string) (*store, error) {
	dir := filepath.Join(data, "spiele")
	return &store{dir: dir}, os.MkdirAll(dir, 0o750)
}

func (st *store) speichern(s spiel) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	ziel := filepath.Join(st.dir, schluessel(s.ID)+".json")
	tmp := ziel + ".tmp"
	if err := os.WriteFile(tmp, b, 0o640); err != nil {
		return err
	}
	return os.Rename(tmp, ziel)
}

// eins: the game with its page; false when there is none of that name
func (st *store) eins(key string) (spiel, bool) {
	var s spiel
	if !regexp.MustCompile(`^[0-9a-f]{16}$`).MatchString(key) {
		return s, false
	}
	b, err := os.ReadFile(filepath.Join(st.dir, key+".json"))
	if err != nil || json.Unmarshal(b, &s) != nil {
		return s, false
	}
	return s, true
}

// alle: every game without its page, the best first within a task, then the newest
func (st *store) alle() []spiel {
	st.mu.Lock()
	defer st.mu.Unlock()
	dateien, _ := filepath.Glob(filepath.Join(st.dir, "*.json"))
	out := make([]spiel, 0, len(dateien))
	for _, f := range dateien {
		var s spiel
		if b, err := os.ReadFile(f); err == nil && json.Unmarshal(b, &s) == nil {
			s.HTML = ""
			out = append(out, s)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.Aufgabe != b.Aufgabe {
			return a.Aufgabe < b.Aufgabe
		}
		if pa, pb := punkte(a), punkte(b); pa != pb {
			return pa > pb
		}
		return a.zeit().After(b.zeit())
	})
	return out
}

func punkte(s spiel) float64 {
	if s.Punkte == nil {
		return -1
	}
	return *s.Punkte
}
