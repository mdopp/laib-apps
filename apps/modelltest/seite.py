"""The overview (owner 2026-12-10: „die Zahlen sind wertlos … Weniger ist mehr. Die Unterseite kann weg“): first the
tests, what runs now, what waits, what ended in the last 24 hours (jetzt.py); then per suite only the honest
results (auswertung.ehrlich), each with its basis, and the two pictures when their data holds. Phone first, only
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
.bz{margin:var(--space-2) 0}.bn{display:block;font-size:var(--text-s);overflow-wrap:anywhere}
.bw{display:flex;align-items:center;gap:var(--space-2);min-width:0}.bb{display:block;height:14px;flex:1 1 0;min-width:2rem}
.bb rect{fill:var(--accent)}.bb .grund{fill:var(--line)}.bz.ref .bb rect:last-child{fill:var(--faint)}
.bv{font-size:var(--text-s);font-variant-numeric:tabular-nums;white-space:nowrap;min-width:3.2em;text-align:right}
progress{width:100%;height:10px;accent-color:var(--accent)}.gut{color:var(--ok)}.schlecht{color:var(--bad)}.klein{font-size:var(--text-s)}
details>summary{cursor:pointer;min-height:var(--touch);display:flex;align-items:center;color:var(--accent)}
.button[aria-busy=true]{opacity:.7}#tests h3{font-size:var(--text-s);color:var(--muted);margin:var(--space-3) 0 var(--space-1)}
#tests h3:first-of-type{margin-top:var(--space-1)}#tests p{margin:var(--space-1) 0}
.reihe{list-style:none;padding:0;margin:0}.reihe li{padding:var(--space-1) 0;border-bottom:1px solid var(--line)}
ol.reihe{counter-reset:n}ol.reihe li{counter-increment:n}ol.reihe li::before{content:counter(n) ". ";color:var(--muted)}
</style>"""


def rahmen(titel: str, innen: str, base: str) -> str:
    return ("<!DOCTYPE html><html lang=de><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{e(titel)}</title><link rel=stylesheet href='{e(link(base, 'gestaltung.css'))}'>{STIL}</head>"
            f"<body><main class=page>{innen}</main>{SKRIPT}</body></html>\n")


ZWECK_SATZ = {"haushalt": "Als Sprachassistent im Haus: Licht, Termine, Einkauf.",
              "schwer": "Aufträge an die Box mit Werkzeugen: Code schreiben und testen, Einstellungen, Texte, Rechnen.",
              "real": "Aufgaben, wie sie im Haushalt wirklich vorkamen.",
              "offen": "Fragen, deren Antwort im Netz nachgeschlagen werden muss, weil sie sich ändert.",
              "basis": "Einfache Aufgaben, die jedes Modell schaffen sollte.",
              "spiele": "Die schwersten: eine 3D-Voxel-Welt und ein Flipper. Läuft der Kern des Spiels nicht, zählt es höchstens 10 %."}


def zeile(r: dict) -> str:
    """one model in one setting: its share of the points as a bar from 0 to 100 %, and its basis beside the name"""
    basis = f"{r['n']} {'Aufgabe' if r['n'] == 1 else 'Aufgaben'}" + (f", je {r['proben']}×" if r["proben"] > 1 else "") + f" · {tag(r['datum'])}"
    breite = max(1.0, 100 * r["anteil"])
    return (f"<div class='bz{' ref' if r['claude'] else ''}' title='{e(r['name'])}: {zahl(r['punkte'], 1)} von {r['n']} Punkten'>"
            f"<span class=bn>{e(r['name'])}{' <span class=muted>(im Netz)</span>' if r['claude'] else ''} "
            f"<span class='klein muted'>· {e(basis)}</span></span><span class=bw>"
            "<svg class=bb viewBox='0 0 100 10' preserveAspectRatio=none aria-hidden=true>"
            f"<rect class=grund width=100 height=10 rx=2 /><rect width='{breite:.1f}' height=10 rx=2 /></svg>"
            f"<span class=bv>{round(r['anteil'] * 100)} %</span></span></div>")


WIE = ("Je Aufgabe 0 bis 1 Punkt, lief sie mehrmals, zählt der Durchschnitt; die Prozent sind die Punkte geteilt durch "
       "die Aufgaben. Gezählt wird ein Test nur, wenn er alle Aufgaben einer Sammlung in ihrer heutigen Fassung gelöst "
       "hat und jede bewertet ist; ein Spiel nur, wenn es mit seinem Kern als Tor bewertet wurde. Je Modell und "
       "Einstellung zählt davon der neueste. Verglichen wird nur innerhalb einer Sammlung.")


def wenige(n: int) -> str:
    """under MIN_AUFGABEN tasks, what one task more or less moves"""
    return f" Nur {n} Aufgaben: eine mehr oder weniger gelöst sind {round(100 / n)} Prozentpunkte." if n < aw.MIN_AUFGABEN else ""


def ergebnisse_html(teile: list[dict], alle: int) -> str:
    rs = aw.ergebnisse(teile)
    if not rs:
        return ("<div class=empty><b>Noch kein vollständiger Test</b>Sobald ein Modell alle Aufgaben einer Sammlung "
                "gelöst hat, steht es hier.</div>")
    weg = alle - len({x["id"] for x in teile})
    return ("".join(f"<h3 id=suite-{e(s)}>{e(aw.SUITE_NAME.get(s, s))}</h3><p class='klein muted'>{e(ZWECK_SATZ.get(s, ''))}"
                    f"{wenige(rows[0]['n'])}</p><div class=card>{''.join(zeile(r) for r in rows)}</div>" for s, rows in rs.items())
            + f"<details><summary>Wie gezählt wird</summary><p class=klein>{e(WIE)}"
            + (f" {weg} ältere oder unvollständige Tests zählen deshalb nicht." if weg > 0 else "") + "</p></details>")


def uebersicht(laeufe: list[dict], katalog: dict | None, tests: str, base: str) -> str:
    import kombiseite   # it borrows this module's words: imported here, not at the top
    teile = aw.ehrlich(laeufe, katalog)
    innen = ("<h1>Modelltest</h1><p class=muted>Welches Sprachmodell auf der Box wofür taugt: jedes bekommt dieselben "
             f"Aufgaben, die Box prüft die Antworten. <a href='{e(link(base, 'planen'))}'>Tests planen</a> · "
             f"<a href='{e(link(base, 'aufgaben'))}'>Die Aufgaben</a></p>" + tests
             + "<h2 id=ergebnisse>Ergebnisse</h2>" + ergebnisse_html(teile, len(laeufe)) + kombiseite.bilder_html(teile))
    return rahmen("Modelltest", innen, base)


SKRIPT = r"""<script>
(function(){
document.querySelectorAll('form.planen').forEach(function(f){f.addEventListener('submit',function(ev){
 var b=ev.submitter||f.querySelector('button');if(b.dataset.laeuft)b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true')})});
document.querySelectorAll('.figur .chip').forEach(function(c){c.addEventListener('click',function(){
 var an=c.getAttribute('aria-pressed')!=='true';c.setAttribute('aria-pressed',an);
 c.closest('.figur').querySelectorAll('g[data-m]').forEach(function(g){if(g.dataset.m===c.dataset.m)g.classList.toggle('an',an)})})});
var pl=document.getElementById('planart');if(pl){var pr=function(){document.getElementById('pruefer').hidden=pl.querySelector(':checked').value!=='leiter_pruefer'};
 pl.addEventListener('change',pr);pr()}
var box=document.getElementById('tests');if(!box)return;
var innen=document.getElementById('tests-innen'),fuss=document.getElementById('tests-stand'),war=box.dataset.laeuft==='1';
function dauer(s){s=Math.max(0,Math.round(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return h?h+' h '+m+' min':m?m+' min':s+' s'}
function ticken(){var j=Date.now()/1000;innen.querySelectorAll('[data-seit]').forEach(function(x){x.textContent=dauer(j-x.dataset.seit)})}
setInterval(ticken,1000);
function sagen(txt,schlecht){fuss.replaceChildren(document.createTextNode(txt));fuss.className='klein '+(schlecht?'schlecht':'muted')}
function neu(){var b=document.createElement('button');b.className='button';b.textContent='Neue Ergebnisse anzeigen';
 b.addEventListener('click',function(){b.textContent='Lädt …';b.setAttribute('aria-busy','true');b.disabled=true;location.reload()});fuss.appendChild(b)}
function holen(){
 var ab=new AbortController(),zeit=setTimeout(function(){ab.abort()},8000);
 fetch(box.dataset.stand,{cache:'no-store',signal:ab.signal}).then(function(r){
  if(!r.ok)throw new Error('Antwort '+r.status);return r.json()}).then(function(j){
  innen.innerHTML=j.html;ticken();sagen('Stand '+new Date().toLocaleTimeString('de-DE')+(j.laeuft?', wird alle 10 s erneuert.':''));
  if(war&&!j.laeuft)neu();war=j.laeuft})
 .catch(function(err){sagen('Keine Verbindung zur Box ('+(err.name==='AbortError'?'keine Antwort in 8 s':err.message)+'). Nächster Versuch gleich.',true)})
 .finally(function(){clearTimeout(zeit);setTimeout(holen,war?10000:30000)})}
setTimeout(holen,war?10000:30000);
})();
</script>"""
