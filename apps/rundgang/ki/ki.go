// Package ki is the box's model proxy as the furniture recognition asks it (laib ADR 0011; Homes ADR 0008
// step 3): llama's catalogue, the lease (taken as holder „rundgang“ for a model outside the household, waited
// for and given back), a chat with the room's photos, and the household model asked for JSON while it is the
// one in place (no lease, no swap). MODEL_URL, MODEL_LEASE and MODEL_KEY are laib's builtins.
package ki

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/mdopp/laib-apps/apps/rundgang/protokoll"
)

// Leaser is the lease's holder for the recognition.
const Leaser = "rundgang"

// Client is the box's model proxy.
type Client struct {
	URL   string // the proxy's OpenAI base, http://…/v1 (MODEL_URL)
	Lease string // the lease, http://…/api/model-lease (MODEL_LEASE); "": beside URL
	Key   string // the model key, as a bearer (MODEL_KEY)
	Model string // the household model's id; "": the catalogue's household preset (Haushalt)
	HTTP  *http.Client
}

// Neu is the proxy at base, or nil when base, lease or key do not make one (a box without a model role).
func Neu(base, lease, key string) *Client {
	base, lease, key = strings.TrimRight(strings.TrimSpace(base), "/"), strings.TrimSpace(lease), strings.TrimSpace(key)
	u, err := url.Parse(base)
	if base == "" || key == "" || err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil
	}
	return &Client{URL: base, Lease: lease, Key: key}
}

const maxAnswer = 1 << 20

var noRedirects = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (c *Client) do(ctx context.Context, method, u, key string, body []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, u, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	hc := c.HTTP
	if hc == nil {
		hc = noRedirects
	}
	resp, err := hc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	out, err := io.ReadAll(io.LimitReader(resp.Body, maxAnswer+1))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, &HTTPFehler{Method: method, URL: u, Status: resp.StatusCode, Text: string(out[:min(len(out), 2000)])}
	}
	if len(out) > maxAnswer {
		return nil, protokoll.Errorf("ki: %s: the answer is over %d bytes", u, maxAnswer)
	}
	return out, nil
}

func (c *Client) lease() string {
	if c.Lease != "" {
		return c.Lease
	}
	return strings.TrimSuffix(c.URL, "/v1") + "/api/model-lease"
}

// Nimm asks the lease for model (ttl s); held by someone else is NotLoaded with the holder.
func (c *Client) Nimm(ctx context.Context, model string, ttl int) error {
	body, _ := json.Marshal(map[string]any{"model": model, "ttl_s": ttl, "holder": Leaser})
	_, err := c.do(ctx, http.MethodPost, c.lease(), c.Key, body)
	var h *HTTPFehler
	switch {
	case errors.As(err, &h) && h.Status == http.StatusConflict:
		if lerr := c.Bereit(ctx, model); lerr != nil {
			return lerr // who holds it, as the lease says
		}
	case errors.As(err, &h) && h.Status == http.StatusAccepted: // preparing: Bereit says when
		return nil
	}
	return err
}

// Gib gives the recognition's lease back.
func (c *Client) Gib(ctx context.Context) error {
	body, _ := json.Marshal(map[string]string{"holder": Leaser})
	_, err := c.do(ctx, http.MethodDelete, c.lease(), c.Key, body)
	return err
}

// Bereit is nil once model is the one in place: ready in a window, or the default with none held (the lease
// is public, read without the key).
func (c *Client) Bereit(ctx context.Context, model string) error {
	raw, err := c.do(ctx, http.MethodGet, c.lease(), "", nil)
	if err != nil {
		return err
	}
	var l struct{ State, Alias, Holder, Until string }
	if err := json.Unmarshal(raw, &l); err != nil {
		return protokoll.Errorf("ki: the lease: %w", err)
	}
	if (l.State != "ready" && l.State != "none") || l.Alias != model {
		return &NotLoaded{State: l.State, Alias: l.Alias, Holder: l.Holder, Until: l.Until}
	}
	return nil
}

// Sehen asks model about the JPEGs bilder and returns its words, verbatim; abgeschnitten: it stopped at max_tokens.
func (c *Client) Sehen(ctx context.Context, model, frage string, bilder [][]byte) (text string, abgeschnitten bool, err error) {
	inhalt := []map[string]any{{"type": "text", "text": frage}}
	for _, b := range bilder {
		inhalt = append(inhalt, map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b)}})
	}
	return c.chat(ctx, map[string]any{"model": model, "temperature": 0, "max_tokens": 2000, "messages": []map[string]any{{"role": "user", "content": inhalt}},
		"response_format": map[string]string{"type": "json_object"}, "chat_template_kwargs": map[string]any{"enable_thinking": false}})
}

// JSON asks the household model once, at temperature 0 and without thinking, with system and frage, the answer
// held to schema (named name) in at most n tokens, and returns its words verbatim. Only while it is the one in
// place (NotLoaded otherwise): it never takes the lease or makes the card swap.
func (c *Client) JSON(ctx context.Context, name, system, frage string, schema map[string]any, n int) (string, error) {
	if err := c.Bereit(ctx, c.Model); err != nil {
		return "", err
	}
	text, _, err := c.chat(ctx, map[string]any{"model": c.Model, "temperature": 0, "max_tokens": n,
		"messages":             []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": frage}},
		"response_format":      map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": name, "schema": schema}},
		"chat_template_kwargs": map[string]any{"enable_thinking": false}})
	return text, err
}

func (c *Client) chat(ctx context.Context, anfrage map[string]any) (string, bool, error) {
	body, err := json.Marshal(anfrage)
	if err != nil {
		return "", false, err
	}
	raw, err := c.do(ctx, http.MethodPost, c.URL+"/chat/completions", c.Key, body)
	if err != nil {
		return "", false, err
	}
	var ans struct {
		Choices []struct {
			Message      struct{ Content string }
			FinishReason string `json:"finish_reason"`
		}
	}
	if json.Unmarshal(raw, &ans) != nil || len(ans.Choices) == 0 {
		return "", false, protokoll.Errorf("ki: %v answered no chat completion", anfrage["model"])
	}
	return ans.Choices[0].Message.Content, ans.Choices[0].FinishReason == "length", nil
}

// Modell is one preset of the box's llama as its proxy lists it (GET /v1/models, no key).
type Modell struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Short     string `json:"short"`
	Household bool   `json:"household"`
	// Status is llama's router's word on it, passed through the catalogue: loaded, loading, unloaded; "" unknown
	Status struct {
		Value string `json:"value"`
	} `json:"status"`
}

// Name is the preset as a sentence names it: its short name, its label, else its id.
func (m Modell) Name() string {
	switch {
	case m.Short != "":
		return m.Short
	case m.Label != "":
		return m.Label
	}
	return m.ID
}

// Modelle is the catalogue now, in its order: the household's first.
func (c *Client) Modelle(ctx context.Context) ([]Modell, error) {
	raw, err := c.do(ctx, http.MethodGet, c.URL+"/models", "", nil)
	if err != nil {
		return nil, err
	}
	var out struct{ Data []Modell }
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, protokoll.Errorf("ki: llama's models: %w", err)
	}
	ms := out.Data[:0]
	for _, m := range out.Data {
		if m.ID != "" {
			ms = append(ms, m)
		}
	}
	return ms, nil
}

// Haushalt is the household model's id (Model, else the catalogue's household preset); "" when it says none.
func (c *Client) Haushalt(ms []Modell) string {
	if c.Model != "" {
		return c.Model
	}
	for _, m := range ms {
		if m.Household {
			return m.ID
		}
	}
	return ""
}

// HTTPFehler is an answer that is not 200: its status and the start of its words.
type HTTPFehler struct {
	Method, URL, Text string
	Status            int
}

func (e *HTTPFehler) Error() string {
	return fmt.Sprintf("ki: %s %s: HTTP %d", e.Method, e.URL, e.Status)
}

// LadeFehler: err is llama not getting the model loaded (2026-12-19, the GPU still held by the model before:
// HTTP 500 „failed to load“) or still loading it (503); asked again later, it may answer.
func LadeFehler(err error) bool {
	var h *HTTPFehler
	return errors.As(err, &h) && (h.Status == http.StatusServiceUnavailable || h.Status == http.StatusInternalServerError && strings.Contains(h.Text, "failed to load"))
}

// NotLoaded is the lease saying another model, or another holder, has the card: who and until when.
type NotLoaded struct{ State, Alias, Holder, Until string }

func (e *NotLoaded) Error() string {
	return fmt.Sprintf("ki: the model is not the one loaded (lease %q, %q, holder %q until %q)", e.State, e.Alias, e.Holder, e.Until)
}
