package main

import (
	_ "embed"
	"fmt"
	"html/template"
	"net/http"
	"regexp"
	"sort"
	"strings"
)

//go:embed gestaltung.css
var gestaltung []byte

func stil(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/css; charset=utf-8")
	w.Write(gestaltung)
}

var namen = map[string]string{"asteroid": "Asteroiden", "voxel": "Voxel-Welt", "flipper": "Flipper"}

func spielName(aufgabe string) string {
	if n, ok := namen[aufgabe]; ok {
		return n
	}
	return strings.ToUpper(aufgabe[:1]) + aufgabe[1:]
}

func punkteText(s spiel) string {
	if s.gewuenscht() {
		return "gewünscht"
	}
	if s.Punkte == nil {
		return "nicht bewertet"
	}
	return fmt.Sprintf("%.0f von 100 Punkten", *s.Punkte*100)
}

func datumText(s spiel) string {
	if t := s.zeit(); !t.IsZero() {
		return t.Format("2.1.2006")
	}
	return ""
}

type karte struct {
	Spiel, Modell, Punkte, Datum, Link, Aufgabe, Wunsch string
}

// name: a wished game's own title, else its task's name
func name(s spiel) string {
	if s.gewuenscht() {
		return s.Titel
	}
	return spielName(s.Aufgabe)
}

// zeigeKarten: the cards a game shows at most; its other runs wait behind „Alle N Läufe zeigen“
const zeigeKarten = 5

// zeile: one run in a game's list of all runs, compact
type zeile struct{ Modell, Punkte, Datum, Link string }

type gruppe struct {
	Aufgabe, Name string
	Karten        []karte // one per model, its best run, the best first, at most zeigeKarten
	Laeufe        []zeile // every run of the game, the best first; empty when the cards show them all
}

// modellSchluessel: the model a run came from, by its stored id (a label may change between runs), else its label
func modellSchluessel(s spiel) string {
	if s.Modell != "" {
		return s.Modell
	}
	return s.Label
}

func punkteKurz(s spiel) string {
	if s.Punkte == nil {
		return "nicht bewertet"
	}
	return fmt.Sprintf("%.0f Punkte", *s.Punkte*100)
}

// gruppieren: the model test's games by task, in alle's order (the best first, then the newest): a model's first
// run in a task is its best, its card; every run goes into the list
func (a *app) gruppieren(spiele []spiel) []gruppe {
	var gruppen []gruppe
	belegt := map[string]bool{}
	for _, s := range spiele {
		if len(gruppen) == 0 || gruppen[len(gruppen)-1].Aufgabe != s.Aufgabe {
			gruppen = append(gruppen, gruppe{Aufgabe: s.Aufgabe, Name: spielName(s.Aufgabe)})
		}
		g, lk := &gruppen[len(gruppen)-1], a.spielLink(s)
		g.Laeufe = append(g.Laeufe, zeile{Modell: s.Label, Punkte: punkteKurz(s), Datum: datumText(s), Link: lk})
		if k := s.Aufgabe + "\x00" + modellSchluessel(s); !belegt[k] && len(g.Karten) < zeigeKarten {
			belegt[k] = true
			g.Karten = append(g.Karten, karte{Spiel: g.Name, Modell: s.Label, Punkte: punkteText(s), Datum: datumText(s), Link: lk})
		}
	}
	for i := range gruppen {
		if len(gruppen[i].Laeufe) == len(gruppen[i].Karten) {
			gruppen[i].Laeufe = nil
		}
	}
	return gruppen
}

// wunschKarten: one card per wished title, its newest build first; an older build stays reachable by its link
func (a *app) wunschKarten(wuensche []spiel) []karte {
	sort.SliceStable(wuensche, func(i, j int) bool { return wuensche[i].zeit().After(wuensche[j].zeit()) })
	var out []karte
	gesehen := map[string]bool{}
	for _, s := range wuensche {
		if t := strings.ToLower(strings.TrimSpace(s.Titel)); !gesehen[t] {
			gesehen[t] = true
			out = append(out, karte{Spiel: s.Titel, Modell: s.Label, Datum: datumText(s), Link: a.spielLink(s), Wunsch: s.Wunsch})
		}
	}
	return out
}

func (a *app) spielLink(s spiel) string { return link(a.base, "spiel/"+schluessel(s.ID)+"/") }

var galerieSeite = template.Must(template.New("g").Parse(`<!doctype html><html lang=de><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Spielhalle</title>
<link rel=stylesheet href="{{.Stil}}">
<style>
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.4 system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:16px}
h1{margin:.2em 0}h2{margin:1.4em 0 .4em;font-size:1.15em}
p.leise{color:var(--muted);margin:.2em 0 1em}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chips button{background:var(--card);color:var(--ink);border:1px solid var(--edge);border-radius:999px;padding:8px 14px;font:inherit}
.chips button[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent)}
.liste{display:grid;gap:10px}
a.karte{display:block;background:var(--card);border:1px solid var(--edge);border-radius:14px;padding:12px 14px;color:var(--ink);text-decoration:none}
a.karte:active{background:var(--accent-soft);border-color:var(--accent)}
a.karte b{display:block;font-size:1.05em}a.karte span{color:var(--muted);font-size:.92em}
a.karte .los{float:right;color:var(--accent)}
a.karte i{display:block;color:var(--muted);font-size:.9em;margin-top:4px}
details.alle{margin-top:8px}
details.alle summary{color:var(--accent);padding:10px 2px;cursor:pointer}
details.alle ol{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--edge);border-radius:14px}
details.alle li+li{border-top:1px solid var(--edge)}
details.alle a{display:flex;justify-content:space-between;gap:12px;padding:10px 14px;color:var(--ink);text-decoration:none;font-size:.92em}
details.alle a:active{background:var(--accent-soft)}
details.alle a span:last-child{color:var(--muted);white-space:nowrap}
</style>
<main>
<h1>Spielhalle</h1>
{{if .Gewuenscht}}<section class=gewuenscht><h2>Gewünscht</h2>
<p class=leise>Spiele, die du dir gewünscht hast; die Werkstatt hat sie gebaut und angespielt.</p><div class=liste>
{{range .Gewuenscht}}<a class=karte href="{{.Link}}"><span class=los>Spielen ›</span><b>{{.Spiel}}</b><span>gebaut von {{.Modell}}{{if .Datum}} · {{.Datum}}{{end}}</span>{{if .Wunsch}}<i>„{{.Wunsch}}“</i>{{end}}</a>
{{end}}</div></section>
{{end}}{{if .Gruppen}}{{if .Gewuenscht}}<h2>Aus dem Modelltest</h2>{{end}}
<p class=leise>Jedes Spiel hier hat ein Sprachmodell der Box im Modelltest selbst gebaut. Tipp eins an und spiel.</p>
<div class=chips role=group aria-label="Spiel wählen"><button type=button aria-pressed=true data-zeige="">Alle</button>{{range .Gruppen}}<button type=button aria-pressed=false data-zeige="{{.Aufgabe}}">{{.Name}}</button>{{end}}</div>
{{range .Gruppen}}<section data-aufgabe="{{.Aufgabe}}"><h2>{{.Name}}</h2><div class=liste>
{{range .Karten}}<a class=karte href="{{.Link}}"><span class=los>Spielen ›</span><b>{{.Modell}}</b><span>{{.Punkte}} · {{.Datum}}</span></a>
{{end}}</div>{{if .Laeufe}}
<details class=alle><summary>Alle {{len .Laeufe}} Läufe zeigen</summary><ol>
{{range .Laeufe}}<li><a href="{{.Link}}"><span>{{.Modell}}</span><span>{{.Punkte}} · {{.Datum}}</span></a></li>
{{end}}</ol></details>{{end}}</section>
{{end}}{{else if not .Gewuenscht}}<p>Noch keine Spiele. Sobald die Werkstatt im Modelltest ein Spiel bewertet hat, steht es hier.</p>{{end}}
</main>
<script>
for (const b of document.querySelectorAll('.chips button')) b.addEventListener('click', () => {
  for (const x of document.querySelectorAll('.chips button')) x.setAttribute('aria-pressed', x === b);
  for (const s of document.querySelectorAll('section[data-aufgabe]')) s.hidden = !!b.dataset.zeige && s.dataset.aufgabe !== b.dataset.zeige;
});
</script></html>
`))

func (a *app) galerie(w http.ResponseWriter, _ *http.Request) {
	var test, wuensche []spiel
	for _, s := range a.store.alle() {
		if s.gewuenscht() {
			wuensche = append(wuensche, s)
		} else {
			test = append(test, s)
		}
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	galerieSeite.Execute(w, map[string]any{"Stil": link(a.base, "gestaltung.css"), "Gruppen": a.gruppieren(test),
		"Gewuenscht": a.wunschKarten(wuensche)})
}

// The player: the game in a frame with a sandbox of its own (no allow-same-origin: an opaque origin, it reaches
// neither this page nor another of apps.<domain>), and the one way out a game has: its fetch of ./agent, which
// the frame's shim (below) hands to this page as a message, and this page to the app. Its localStorage, which an
// opaque origin lacks, this page keeps for it on this device, under the game's own key (at most 16 KB): it hands
// it in with the frame's address (after #) and keeps what the shim sends back; the game reaches no other key.
var spielerSeite = template.Must(template.New("s").Parse(`<!doctype html><html lang=de><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1,user-scalable=no"><title>{{.Name}} · Spielhalle</title>
<link rel=stylesheet href="{{.Stil}}">
<style>
html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font:15px/1.3 system-ui,sans-serif;overflow:hidden}
header{height:44px;display:flex;align-items:center;gap:10px;padding:0 10px;background:var(--panel);border-bottom:1px solid var(--edge)}
header a{color:var(--accent);text-decoration:none;padding:8px 4px;white-space:nowrap}header a:active{opacity:.6}
header span{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
#info{flex:1}#ki{flex:none}
iframe{display:block;border:0;width:100%;height:calc(100% - 45px);background:var(--bg)}
</style>
<header><a href="{{.Zurueck}}">‹ Alle Spiele</a><span id=info>{{.Modell}} · {{.Punkte}}</span><span id=ki></span></header>
<iframe id=spiel sandbox="allow-scripts allow-pointer-lock" allow="fullscreen" title="{{.Name}}"></iframe>
<script>
const f = document.getElementById('spiel'), ki = document.getElementById('ki');
let zuege = 0, standard = 0, speicher = '';
const sk = 'spielhalle-speicher:' + location.pathname;
try { speicher = localStorage.getItem(sk) || ''; } catch (_) {}
f.src = 'spiel.html' + (speicher ? '#' + encodeURIComponent(speicher) : '');
f.addEventListener('load', () => f.focus());
addEventListener('message', async (e) => {
  const d = e.data;
  if (e.source === f.contentWindow && d && d.spielhalle === 1 && typeof d.speicher === 'string' && d.speicher.length <= 16384) {
    try { localStorage.setItem(sk, d.speicher); } catch (_) {}
    return;
  }
  if (e.source !== f.contentWindow || !d || d.spielhalle !== 1 || typeof d.body !== 'string' || d.body.length > 8192) return;
  let antwort;
  try {
    const r = await fetch('./agent', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: d.body, credentials: 'same-origin'});
    const text = await r.text();
    antwort = {spielhalle: 1, nr: d.nr, status: r.status, body: text};
    zuege++;
    try { if (JSON.parse(text).standard) standard++; } catch (_) { standard++; }
  } catch (_) {
    antwort = {spielhalle: 1, nr: d.nr, fehler: 'keine Verbindung zur Spielhalle'};
    standard++;
  }
  ki.textContent = 'KI-Züge: ' + zuege + (standard ? ', ' + standard + ' Standard' : '');
  f.contentWindow.postMessage(antwort, '*');
});
</script></html>
`))

func (a *app) spieler(w http.ResponseWriter, r *http.Request) {
	s, ok := a.store.eins(r.PathValue("id"))
	if !ok {
		http.Error(w, "Dieses Spiel gibt es hier nicht (mehr).", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	spielerSeite.Execute(w, map[string]string{"Stil": link(a.base, "gestaltung.css"), "Zurueck": link(a.base, "/"),
		"Name": name(s), "Modell": s.Label, "Punkte": punkteText(s)})
}

// shim: the first script of a game's page. Its fetch of ./agent becomes a message to the player (its parent),
// the answer a Response; every other fetch is the browser's, which the page's CSP refuses (connect-src 'none').
// Its localStorage is the player's copy (from the address after #), each change sent back to the player.
const shim = `<script>(function(){var of=window.fetch,n=0,w={},sp={},K=function(){return Object.keys(sp)};
try{sp=JSON.parse(decodeURIComponent(location.hash.slice(1))||'{}')||{}}catch(e){}
function sv(){parent.postMessage({spielhalle:1,speicher:JSON.stringify(sp)},'*')}
var ls={getItem:function(k){return K().indexOf(String(k))<0?null:sp[k]},setItem:function(k,v){sp[String(k)]=String(v);sv()},
removeItem:function(k){delete sp[k];sv()},clear:function(){sp={};sv()},key:function(i){return K()[i]||null}};
Object.defineProperty(ls,'length',{get:function(){return K().length}});
try{Object.defineProperty(window,'localStorage',{value:ls,configurable:true})}catch(e){}
addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.spielhalle!==1||!w[d.nr])return;var p=w[d.nr];delete w[d.nr];p(d);});
window.fetch=function(u,o){var s=String(u&&u.url||u).split(/[?#]/)[0];if(!/(^|\/)agent$/.test(s))return of.apply(this,arguments);o=o||{};
return new Promise(function(res,rej){var nr=++n,sig=o.signal;if(sig&&sig.aborted)return rej(new DOMException('Abgebrochen','AbortError'));
if(sig)sig.addEventListener('abort',function(){if(w[nr]){delete w[nr];rej(new DOMException('Abgebrochen','AbortError'));}});
w[nr]=function(d){if(d.fehler)rej(new TypeError(d.fehler));else res(new Response(d.body,{status:d.status,headers:{'Content-Type':'application/json'}}));};
parent.postMessage({spielhalle:1,nr:nr,body:typeof o.body==='string'?o.body:''},'*');});};})();</script>`

// the game's own page, as strict as a page that still runs: a sandbox without the origin, nothing from the network
const spielCSP = "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; " +
	"style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:; connect-src 'none'; " +
	"frame-ancestors 'self'; base-uri 'none'; form-action 'none'"

var kopfMuster = []*regexp.Regexp{regexp.MustCompile(`(?i)<head(\s[^>]*)?>`), regexp.MustCompile(`(?i)<html(\s[^>]*)?>`),
	regexp.MustCompile(`(?i)<!doctype[^>]*>`)}

// mitShim: the shim before the game's first script: after <head>, else after <html>, else after the doctype
func mitShim(html string) string {
	for _, m := range kopfMuster {
		if i := m.FindStringIndex(html); i != nil {
			return html[:i[1]] + shim + html[i[1]:]
		}
	}
	return shim + html
}

func (a *app) spielSeite(w http.ResponseWriter, r *http.Request) {
	s, ok := a.store.eins(r.PathValue("id"))
	if !ok {
		http.Error(w, "Dieses Spiel gibt es hier nicht (mehr).", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Security-Policy", spielCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write([]byte(mitShim(s.HTML)))
}
