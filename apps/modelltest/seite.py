"""The overview, short again (owner 2026-12-11: „Die war kurz und elegant und nun ist sie lang(weilig)!!!“): one line
of what runs and waits and at most one of the last day's failures (jetzt.py); then per suite only the honest results
(auswertung.ehrlich, owner 2026-12-10: „die Zahlen sind wertlos … Weniger ist mehr“), its n in the heading, the best
box models and Claude shown, the rest folded; the two pictures folded under their headings. Phone first, only
mdopp/gestaltung's tokens, one inline script, nothing loaded from elsewhere. Every link starts with BASE_PATH (the app
lives under apps.<domain>/modelltest/)."""
import html
from datetime import datetime

import auswertung as aw

FEHLT = "–"


def e(x) -> str:
    return html.escape("" if x is None else str(x), quote=True)


def zahl(x, stellen: int = 0) -> str:
    """a number as a German reader writes it, „–“ when not measured"""
    if x is None:
        return FEHLT
    s = f"{x:,.{stellen}f}" if isinstance(x, float) or stellen else f"{x:,}"
    return s.replace(",", " ").replace(".", ",")


def uhr(x) -> str:
    t = aw._zeit(x)
    return datetime.fromtimestamp(t).astimezone().strftime("%d.%m. %H:%M") if t else FEHLT


def tag(x) -> str:
    t = aw._zeit(x)
    return datetime.fromtimestamp(t).astimezone().strftime("%d.%m.") if t else FEHLT


def link(base: str, p: str) -> str:
    return base.rstrip("/") + "/" + p.lstrip("/")


STIL = """<style>
.bz{display:grid;grid-template-columns:minmax(0,1fr) minmax(3rem,30%) 2.6em;gap:var(--space-2);align-items:center;margin:var(--space-1) 0}
.bn{font-size:var(--text-s);overflow-wrap:anywhere;line-height:1.25}.bb{display:block;height:12px;width:100%}
.bb rect{fill:var(--accent)}.bb .grund{fill:var(--line)}.bz.ref .bb rect:last-child{fill:var(--faint)}.bz.ref .bn{color:var(--muted)}
.bv{font-size:var(--text-s);font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}
.gut{color:var(--ok)}.schlecht{color:var(--bad)}.klein{font-size:var(--text-s)}
details>summary{cursor:pointer;min-height:var(--touch);display:flex;align-items:center;color:var(--accent)}
.button[aria-busy=true]{opacity:.7}
#tests p{margin:var(--space-1) 0;font-size:var(--text-s)}#tests p:empty{display:none}
#tests .jetzt{display:inline-block;padding:var(--space-1) var(--space-3);border-radius:var(--radius-pill);background:var(--accent-soft);color:var(--ink);text-decoration:none}
#tests .danach{color:var(--muted)}
.suite{padding:var(--space-2) 0;border-bottom:1px solid var(--line)}.suite:last-child{border-bottom:0}
.suite h3{font-size:var(--text-m);line-height:1.3;margin:0 0 var(--space-1)}.suite h3 span{font-weight:normal}
.suite details>summary{min-height:2rem;font-size:var(--text-s)}
details.bild>summary h2{margin:0;font-size:inherit;font-weight:inherit;color:inherit;text-transform:none;letter-spacing:0}
</style>"""


def rahmen(titel: str, innen: str, base: str) -> str:
    return ("<!DOCTYPE html><html lang=de><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{e(titel)}</title><link rel=stylesheet href='{e(link(base, 'gestaltung.css'))}'>{STIL}</head>"
            f"<body><main class=page>{innen}</main>{SKRIPT}</body></html>\n")


def auf_der_box(modell, box: set | None) -> bool:
    """the model a row ran on is still one of the box's (a ladder's first model; Claude and a route are not presets);
    True while the Werkstatt never said which it has"""
    m = str(modell or "")
    if box is None or m.startswith(("claude", "route:")):
        return True
    return m.removeprefix("leiter:").split(">")[0] in box


def zeile(r: dict, box: set | None = None) -> str:
    """one model in one setting on one line: its name, its share of the points as a bar from 0 to 100 %; when and how
    often each task ran in its title (the suite's heading says over how many tasks)"""
    basis = f"{r['n']} {'Aufgabe' if r['n'] == 1 else 'Aufgaben'}" + (f", je {r['proben']}×" if r["proben"] > 1 else "") + f", {tag(r['datum'])}"
    breite = max(1.0, 100 * r["anteil"])
    return (f"<div class='bz{' ref' if r['claude'] else ''}' title='{e(r['name'])}: {zahl(r['punkte'], 1)} von {r['n']} Punkten, {e(basis)}'>"
            f"<span class=bn>{e(r['name'])}{' (im Netz)' if r['claude'] else ''}"
            + ("" if auf_der_box(r.get("modell"), box) else " <span class=muted>· nicht mehr auf der Box</span>")
            + (f" <span class=muted>· {r['proben']}×</span>" if r["proben"] > 1 else "") + "</span>"
            "<svg class=bb viewBox='0 0 100 10' preserveAspectRatio=none aria-hidden=true>"
            f"<rect class=grund width=100 height=10 rx=2 /><rect width='{breite:.1f}' height=10 rx=2 /></svg>"
            f"<span class=bv>{round(r['anteil'] * 100)} %</span></div>")


WIE = ("Je Aufgabe 0 bis 1 Punkt, lief sie mehrmals, zählt der Durchschnitt; die Prozent sind die Punkte geteilt durch "
       "die Aufgaben. Gezählt wird ein Test nur, wenn er alle Aufgaben einer Sammlung in ihrer heutigen Fassung gelöst "
       "hat und jede bewertet ist; ein Spiel nur, wenn es mit seinem Kern als Tor bewertet wurde. Je Modell und "
       "Einstellung zählt davon der neueste. Verglichen wird nur innerhalb einer Sammlung.")
OBEN = 3        # rows per suite shown at once: the best box models and the best Claude in grey; the rest one tap away


def suite_html(s: str, rows: list[dict], box: set | None = None) -> str:
    """a suite: its name and n, the best box models and Claude, the others folded"""
    n = rows[0]["n"]
    claude = [r for r in rows if r["claude"]][:1]
    oben = [r for r in rows if not r["claude"]][:OBEN - len(claude)] + claude
    rest = [r for r in rows if r not in oben]
    wenig = f" (eine = {round(100 / n)} Pkt.)" if n < aw.MIN_AUFGABEN else ""
    return (f"<div class=suite id=suite-{e(s)}><h3>{e(aw.SUITE_NAME.get(s, s))} <span class='klein muted'>· {n} "
            f"{'Aufgabe' if n == 1 else 'Aufgaben'}{wenig}</span></h3>" + "".join(zeile(r, box) for r in rows if r in oben)
            + (f"<details><summary>+ {len(rest)} weitere</summary>{''.join(zeile(r, box) for r in rest)}</details>" if rest else "")
            + "</div>")


def ergebnisse_html(teile: list[dict], alle: int, box: set | None = None) -> str:
    rs = aw.ergebnisse(teile)
    if not rs:
        return ("<div class=empty><b>Noch kein vollständiger Test</b>Sobald ein Modell alle Aufgaben einer Sammlung "
                "gelöst hat, steht es hier.</div>")
    weg = alle - len({x["id"] for x in teile})
    return ("<div class=card>" + "".join(suite_html(s, rows, box) for s, rows in rs.items()) + "</div>"
            + f"<details><summary>Wie gezählt wird</summary><p class=klein>{e(WIE)}"
            + (f" {weg} ältere oder unvollständige Tests zählen deshalb nicht." if weg > 0 else "") + "</p></details>")


def uebersicht(laeufe: list[dict], katalog: dict | None, tests: str, base: str, box: set | None = None) -> str:
    import kombiseite   # it borrows this module's words: imported here, not at the top
    teile = aw.ehrlich(laeufe, katalog)
    innen = ("<h1>Modelltest</h1><p class=muted>Welches Sprachmodell auf der Box wofür taugt: jedes bekommt dieselben "
             f"Aufgaben, die Box prüft die Antworten. <a href='{e(link(base, 'planen'))}'>Tests planen</a> · "
             f"<a href='{e(link(base, 'aufgaben'))}'>Die Aufgaben</a></p>" + tests
             + "<h2 id=ergebnisse>Ergebnisse</h2>" + ergebnisse_html(teile, len(laeufe), box) + kombiseite.bilder_html(teile))
    return rahmen("Modelltest", innen, base)


SKRIPT = r"""<script>
(function(){
document.querySelectorAll('form.planen').forEach(function(f){f.addEventListener('submit',function(ev){
 var b=ev.submitter||f.querySelector('button');
 if(b.dataset.frage&&!window.confirm(b.dataset.frage)){ev.preventDefault();return}
 if(f.dataset.gesendet){ev.preventDefault();return}f.dataset.gesendet='1';
 if(b.dataset.laeuft)b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true')});
 var reihe=f.querySelector('input[name=reihe]'),folge=[];if(!reihe)return;
 function zeigen(){reihe.value=folge.join(',');f.querySelectorAll('input[name=modell]').forEach(function(c){
  var n=c.closest('label').querySelector('.nr'),i=folge.indexOf(c.value);if(n)n.textContent=i<0?'':String(i+1)})}
 f.querySelectorAll('input[name=modell]').forEach(function(c){c.addEventListener('change',function(){
  folge=folge.filter(function(v){return v!==c.value});if(c.checked)folge.push(c.value);zeigen()})});
 window.addEventListener('pageshow',function(){delete f.dataset.gesendet;folge=[];
  f.querySelectorAll('input[name=modell]:checked').forEach(function(c){folge.push(c.value)});zeigen()})});
document.querySelectorAll('.figur .chip').forEach(function(c){c.addEventListener('click',function(){
 var an=c.getAttribute('aria-pressed')!=='true';c.setAttribute('aria-pressed',an);
 c.closest('.figur').querySelectorAll('g[data-m]').forEach(function(g){if(g.dataset.m===c.dataset.m)g.classList.toggle('an',an)})})});
var pl=document.getElementById('planart');if(pl){var pr=function(){document.getElementById('pruefer').hidden=pl.querySelector(':checked').value!=='leiter_pruefer'};
 pl.addEventListener('change',pr);pr()}
var box=document.getElementById('tests');if(!box)return;
var innen=document.getElementById('tests-innen'),fuss=document.getElementById('tests-stand'),war=box.dataset.laeuft==='1',gleich=box.dataset.wartet==='1';
function dauer(s){s=Math.max(0,Math.round(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return h?h+' h '+m+' min':Math.max(1,m)+' min'}
function ticken(){var j=Date.now()/1000;innen.querySelectorAll('[data-seit]').forEach(function(x){x.textContent=dauer(j-x.dataset.seit)})}
setInterval(ticken,15000);
function sagen(txt){fuss.replaceChildren(document.createTextNode(txt))}
function neu(){var b=document.createElement('button');b.className='button';b.textContent='Neue Ergebnisse anzeigen';
 b.addEventListener('click',function(){b.textContent='Lädt …';b.setAttribute('aria-busy','true');b.disabled=true;location.reload()});fuss.appendChild(b)}
function holen(){
 var ab=new AbortController(),zeit=setTimeout(function(){ab.abort()},8000);
 fetch(box.dataset.stand,{cache:'no-store',signal:ab.signal}).then(function(r){
  if(!r.ok)throw new Error('Antwort '+r.status);return r.json()}).then(function(j){
  innen.innerHTML=j.html;ticken();sagen('');
  if(war&&!j.laeuft)neu();war=j.laeuft;gleich=!!j.wartet})
 .catch(function(err){sagen('Keine Verbindung zur Box ('+(err.name==='AbortError'?'keine Antwort in 8 s':err.message)+'). Nächster Versuch gleich.')})
 .finally(function(){clearTimeout(zeit);setTimeout(holen,war||gleich?10000:30000)})}
setTimeout(holen,war||gleich?10000:30000);
})();
</script>"""
