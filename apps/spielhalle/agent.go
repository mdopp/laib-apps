package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// The voxel games' agents (the task's contract, laib werkstatt/modelltest/suiten/spiele.py): POST spiel/<id>/agent
// with {seite, prompt, lage} → {zug, begruendung}. The owner (2026-12-10): „Dafür bekommen sie das kleinste
// verfügbare Modell der Karte.“ That is the smallest model llama's list puts in the lease's `shared` window, by
// its size in bytes (llama's own meta.size, which it reports for a loaded model; remembered in groessen.json).
// A model whose size is not known yet is taken once to learn it; after that the smallest.
//
// The window is laib-lease's (laib ADR 0011), held as holder spielhalle only while games ask: while it stands the
// household model is not served (the Bote, the voice). So the app takes it only on demand, never while another
// holder has the GPU or a person asked the household model a moment ago, gives it back after two idle minutes
// and after ten at a stretch (then five minutes off), and answers the default move at once whenever it has no
// model ready. Nothing of a call is kept.

const (
	holder       = "spielhalle"
	fenster      = "shared"
	leaseTTL     = 300 // s, the contract's least
	leerlauf     = 2 * time.Minute
	amStueck     = 10 * time.Minute
	pause        = 5 * time.Minute
	menschVorhin = 5 * time.Minute
	modellZeit   = 6 * time.Second // the game's own limit is 8 s
	jeZuschauer  = 20              // calls a minute
	insgesamt    = 60
)

var zuege = map[string]bool{"wachsen": true, "angreifen": true, "verteidigen": true, "halten": true}

type anfrage struct {
	Seite  string          `json:"seite"`
	Prompt string          `json:"prompt"`
	Lage   json.RawMessage `json:"lage"`
}

type antwort struct {
	Zug         string `json:"zug"`
	Begruendung string `json:"begruendung"`
	Standard    bool   `json:"standard,omitempty"`
	Modell      string `json:"modell,omitempty"`
}

func standardZug(grund string) antwort {
	return antwort{Zug: "halten", Begruendung: "Standardzug: " + grund, Standard: true}
}

type agent struct {
	modelURL, leaseURL, key, groessenDatei string
	http                                   *http.Client
	now                                    func() time.Time
	modellZeit                             time.Duration

	mu                                           sync.Mutex
	gehalten, bereit                             bool
	modell                                       string
	seit, letzterZug, pauseBis, erneuern, listeT time.Time
	groessen                                     map[string]int64
	liste                                        []modellEintrag
	zuschauer                                    map[string][]time.Time
	alle                                         []time.Time
}

type modellEintrag struct {
	ID     string `json:"id"`
	Window *struct {
		Name string `json:"name"`
	} `json:"window"`
	Meta *struct {
		Size int64 `json:"size"`
	} `json:"meta"`
}

func neuerAgent(modelURL, leaseURL, key, data string) *agent {
	modelURL = strings.TrimSuffix(modelURL, "/")
	if leaseURL == "" && modelURL != "" {
		leaseURL = strings.TrimSuffix(modelURL, "/v1") + "/api/model-lease"
	}
	a := &agent{modelURL: modelURL, leaseURL: leaseURL, key: key, groessenDatei: filepath.Join(data, "groessen.json"),
		http: &http.Client{Timeout: 15 * time.Second}, now: time.Now, modellZeit: modellZeit, groessen: map[string]int64{}, zuschauer: map[string][]time.Time{}}
	if b, err := os.ReadFile(a.groessenDatei); err == nil {
		json.Unmarshal(b, &a.groessen)
	}
	return a
}

func (a *agent) rufen(ctx context.Context, method, url string, body any, out any) (int, error) {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, url, rd)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Laib-Background", holder) // a game's agent, not a person asking (laib ADR 0011 #550)
	if a.key != "" {
		req.Header.Set("Authorization", "Bearer "+a.key)
	}
	resp, err := a.http.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if out != nil {
		json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(out)
	}
	return resp.StatusCode, nil
}

type leaseStand struct {
	State       string `json:"state"`
	Holder      string `json:"holder"`
	Alias       string `json:"alias"`
	RenewAfter  int64  `json:"renew_after"`
	LastHumanAt *int64 `json:"last_human_at"`
}

// zug answers one agent's call; the error is a request out of the contract (400), never the model's absence
func (a *agent) zug(ctx context.Context, wer string, q anfrage) (antwort, error) {
	if err := q.pruefen(); err != nil {
		return antwort{}, err
	}
	if !a.darf(wer) {
		return standardZug("zu viele Züge in der letzten Minute."), nil
	}
	modell, grund := a.bereitMachen(ctx)
	if modell == "" {
		return standardZug(grund), nil
	}
	return a.fragen(ctx, modell, q), nil
}

func (q anfrage) pruefen() error {
	switch {
	case q.Seite == "" || utf8.RuneCountInString(q.Seite) > 40:
		return errors.New("seite fehlt oder ist länger als 40 Zeichen")
	case strings.TrimSpace(q.Prompt) == "" || utf8.RuneCountInString(q.Prompt) > 300:
		return errors.New("prompt fehlt oder ist länger als 300 Zeichen")
	case len(q.Lage) == 0 || len(q.Lage) > 2000 || !json.Valid(q.Lage):
		return errors.New("lage fehlt oder ist als JSON länger als 2000 Zeichen")
	}
	return nil
}

// darf: at most jeZuschauer calls a minute per viewer and insgesamt in all
func (a *agent) darf(wer string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	jetzt := a.now()
	frisch := func(ts []time.Time) []time.Time {
		out := ts[:0]
		for _, t := range ts {
			if jetzt.Sub(t) < time.Minute {
				out = append(out, t)
			}
		}
		return out
	}
	a.alle, a.zuschauer[wer] = frisch(a.alle), frisch(a.zuschauer[wer])
	if len(a.alle) >= insgesamt || len(a.zuschauer[wer]) >= jeZuschauer {
		return false
	}
	a.alle, a.zuschauer[wer] = append(a.alle, jetzt), append(a.zuschauer[wer], jetzt)
	return true
}

// bereitMachen: the model to ask now, or "" and why not (a German sentence for the game's log)
func (a *agent) bereitMachen(ctx context.Context) (string, string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.modelURL == "" {
		return "", "kein Sprachmodell auf dieser Box."
	}
	jetzt := a.now()
	if jetzt.Before(a.pauseBis) {
		return "", "das Haushaltsmodell hat gerade Vorrang."
	}
	var st leaseStand
	if code, err := a.rufen(ctx, http.MethodGet, a.leaseURL, nil, &st); err != nil || code != http.StatusOK {
		return "", "die Grafikkarte antwortet nicht."
	}
	if st.State != "none" && st.Holder != "" && st.Holder != holder {
		a.gehalten, a.bereit = false, false
		return "", "die Grafikkarte ist gerade belegt (" + st.Holder + ")."
	}
	if a.gehalten && st.Holder != holder {
		a.gehalten, a.bereit = false, false // lost or expired: take it again below
	}
	a.letzterZug = jetzt
	if !a.gehalten {
		if st.LastHumanAt != nil && jetzt.Sub(time.Unix(*st.LastHumanAt, 0)) < menschVorhin {
			return "", "das Haushaltsmodell war gerade in Gebrauch."
		}
		m := a.waehlen(ctx)
		if m == "" {
			return "", "kein kleines Modell auf der Box."
		}
		a.modell, a.seit = m, jetzt
		return a.nehmen(ctx)
	}
	if !a.bereit { // loading: the contract says poll GET, never post again
		if st.State != "ready" || st.Alias != a.modell {
			return "", "das kleine Modell lädt noch."
		}
		a.bereit, a.erneuern = true, jetzt.Add(time.Duration(max(st.RenewAfter, 30))*time.Second*8/10)
	}
	if jetzt.After(a.erneuern) {
		return a.nehmen(ctx)
	}
	return a.modell, ""
}

// nehmen: POST the lease for a.modell (take or renew); ready, still loading, or refused
func (a *agent) nehmen(ctx context.Context) (string, string) {
	var st leaseStand
	code, err := a.rufen(ctx, http.MethodPost, a.leaseURL, map[string]any{"model": a.modell, "ttl_s": leaseTTL, "holder": holder}, &st)
	switch {
	case err != nil:
		return "", "die Grafikkarte antwortet nicht."
	case code == http.StatusConflict:
		a.gehalten, a.bereit = false, false
		return "", "die Grafikkarte ist gerade belegt."
	case code == http.StatusAccepted || (code == http.StatusOK && st.State != "ready"):
		a.gehalten, a.bereit = true, false
		return "", "das kleine Modell lädt noch."
	case code != http.StatusOK:
		return "", "die Grafikkarte nimmt den Auftrag nicht an."
	}
	nach := time.Duration(max(st.RenewAfter, 30)) * time.Second * 8 / 10
	a.gehalten, a.bereit, a.erneuern = true, true, a.now().Add(nach)
	return a.modell, ""
}

// waehlen: the smallest model of the shared window by llama's size; one not measured yet first, once
func (a *agent) waehlen(ctx context.Context) string {
	liste := a.modelle(ctx)
	bester, kleinste := "", int64(-1)
	for _, m := range liste {
		if m.Window == nil || m.Window.Name != fenster {
			continue
		}
		g, ok := a.groessen[m.ID]
		if !ok {
			return m.ID
		}
		if kleinste < 0 || g < kleinste {
			bester, kleinste = m.ID, g
		}
	}
	return bester
}

// modelle: llama's list (cached a few minutes); every size it reports is remembered
func (a *agent) modelle(ctx context.Context) []modellEintrag {
	if a.liste != nil && a.now().Sub(a.listeT) < 3*time.Minute {
		return a.liste
	}
	var l struct {
		Data []modellEintrag `json:"data"`
	}
	if code, err := a.rufen(ctx, http.MethodGet, a.modelURL+"/models", nil, &l); err != nil || code != http.StatusOK {
		return a.liste
	}
	neu := false
	for _, m := range l.Data {
		if m.Meta != nil && m.Meta.Size > 0 && a.groessen[m.ID] != m.Meta.Size {
			a.groessen[m.ID], neu = m.Meta.Size, true
		}
	}
	if neu {
		if b, err := json.Marshal(a.groessen); err == nil {
			os.WriteFile(a.groessenDatei, b, 0o640)
		}
	}
	a.liste, a.listeT = l.Data, a.now()
	return a.liste
}

const systemText = "Du steuerst eine Seite in einer 3D-Lebenssimulation. Folge der Strategie deiner Seite und entscheide den " +
	"nächsten Zug aus der Lage. Antworte nur mit JSON: {\"zug\": \"wachsen\" | \"angreifen\" | \"verteidigen\" | \"halten\", " +
	"\"begruendung\": \"ein kurzer Satz auf Deutsch\"}."

func (a *agent) fragen(ctx context.Context, modell string, q anfrage) antwort {
	ctx, cancel := context.WithTimeout(ctx, a.modellZeit)
	defer cancel()
	body := map[string]any{"model": modell, "max_tokens": 120, "temperature": 0.7,
		"response_format":      map[string]string{"type": "json_object"},
		"chat_template_kwargs": map[string]bool{"enable_thinking": false},
		"messages": []map[string]string{{"role": "system", "content": systemText},
			{"role": "user", "content": "Seite: " + q.Seite + "\nStrategie: " + q.Prompt + "\nLage: " + string(q.Lage)}}}
	var r struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	code, err := a.rufen(ctx, http.MethodPost, a.modelURL+"/chat/completions", body, &r)
	if err != nil || code != http.StatusOK || len(r.Choices) == 0 {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return standardZug("das Modell war zu langsam.")
		}
		return standardZug("das Modell antwortete nicht.")
	}
	var z antwort
	text := strings.TrimSpace(r.Choices[0].Message.Content)
	if i, j := strings.Index(text, "{"), strings.LastIndex(text, "}"); i >= 0 && j > i {
		text = text[i : j+1]
	}
	if json.Unmarshal([]byte(text), &z) != nil || !zuege[z.Zug] {
		return standardZug("die Antwort des Modells passte nicht zum Vertrag.")
	}
	if utf8.RuneCountInString(z.Begruendung) > 200 {
		z.Begruendung = string([]rune(z.Begruendung)[:200])
	}
	z.Standard, z.Modell = false, modell
	return z
}

// pflegen: every few seconds; gives the window back after leerlauf idle or amStueck at a stretch (then a pause)
func (a *agent) pflegen() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !a.gehalten {
		return
	}
	jetzt := a.now()
	switch {
	case jetzt.Sub(a.seit) >= amStueck:
		a.pauseBis = jetzt.Add(pause)
	case jetzt.Sub(a.letzterZug) >= leerlauf:
	default:
		return
	}
	a.zurueckgeben()
}

func (a *agent) zurueckgeben() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if code, err := a.rufen(ctx, http.MethodDelete, a.leaseURL, map[string]string{"holder": holder}, nil); err != nil {
		log.Printf("spielhalle: lease zurückgeben: %v (%d)", err, code)
	}
	a.gehalten, a.bereit = false, false
}

// aufraeumen: at start, our own window left over from before is given back (the lease's consumer rule)
func (a *agent) aufraeumen() {
	if a.leaseURL == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var st leaseStand
	if code, err := a.rufen(ctx, http.MethodGet, a.leaseURL, nil, &st); err == nil && code == http.StatusOK && st.Holder == holder && st.State != "none" {
		a.mu.Lock()
		a.zurueckgeben()
		a.mu.Unlock()
	}
}

// zug as the app's route: the viewer's call, its answer always JSON
func (a *app) zug(w http.ResponseWriter, r *http.Request) {
	if _, ok := a.store.eins(r.PathValue("id")); !ok {
		http.Error(w, "Dieses Spiel gibt es hier nicht (mehr).", http.StatusNotFound)
		return
	}
	var q anfrage
	err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&q)
	var z antwort
	if err == nil {
		z, err = a.agent.zug(r.Context(), forwardedUser(r, a.secret), q)
	}
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"fehler": "Anfrage nicht im Vertrag: " + err.Error()})
		return
	}
	json.NewEncoder(w).Encode(z)
}
