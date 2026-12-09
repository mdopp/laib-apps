"""The pages: the overview (what runs now, „welches Modell für mich“, the comparison with its charts, the
history, filters) and one run in full. Phone first, only mdopp/gestaltung's tokens, one inline script, nothing
loaded from elsewhere. Every link starts with BASE_PATH (the app lives under apps.<domain>/modelltest/)."""
import html
from datetime import datetime
from urllib.parse import quote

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


def punkte(s: dict) -> str:
    return f"{zahl(s['punkte'], 2)} von {s['von']}" + (f" ± {zahl(s['streuung'], 2)}" if s["proben"] > 1 else "")


def uhr(x) -> str:
    t = aw._zeit(x)
    return datetime.fromtimestamp(t).astimezone().strftime("%d.%m. %H:%M") if t else FEHLT


def dauer(s) -> str:
    if s is None:
        return FEHLT
    s = int(s)
    return f"{s // 3600} h {s % 3600 // 60} min" if s >= 3600 else f"{s // 60} min {s % 60} s" if s >= 60 else f"{s} s"


def link(base: str, p: str) -> str:
    return base.rstrip("/") + "/" + p.lstrip("/")


STIL = """<style>
.kopf{display:flex;justify-content:space-between;align-items:baseline;gap:var(--space-2);flex-wrap:wrap}
.filter{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-2);align-items:end}
.filter label{display:flex;flex-direction:column;gap:var(--space-1);font-size:var(--text-s);color:var(--muted)}
.filter select{min-height:var(--touch);border-radius:var(--radius-s);border:1px solid var(--edge);background:var(--card);
 color:var(--ink);font:inherit;padding:0 var(--space-2)}
.filter .button{grid-column:1/-1}
@media(min-width:40rem){.filter{grid-template-columns:repeat(4,minmax(0,1fr)) auto}.filter .button{grid-column:auto}}
.zahlen{display:grid;grid-template-columns:repeat(auto-fill,minmax(9rem,1fr));gap:var(--space-1) var(--space-3);margin:var(--space-2) 0 0}
.zahlen div{min-width:0}.zahlen dt{font-size:var(--text-s);color:var(--muted)}.zahlen dd{margin:0;font-variant-numeric:tabular-nums}
.chart{margin:var(--space-2) 0}.chart figcaption{font-size:var(--text-s);color:var(--muted);margin-bottom:var(--space-1)}
.bz{margin:var(--space-2) 0}
.bn{display:block;font-size:var(--text-s);overflow-wrap:anywhere}.bw{display:flex;align-items:center;gap:var(--space-2);min-width:0}
.bb{display:block;height:14px;flex:1 1 0;min-width:2rem}.bb rect{fill:var(--accent)}.bb .grund{fill:var(--line)}
.bv{font-size:var(--text-s);font-variant-numeric:tabular-nums;white-space:nowrap}
progress{width:100%;height:10px;accent-color:var(--accent)}
.gut{color:var(--ok)}.schlecht{color:var(--bad)}.klein{font-size:var(--text-s)}
details>summary{cursor:pointer;min-height:var(--touch);display:flex;align-items:center;color:var(--accent)}
.probe{border-top:1px solid var(--line);padding-top:var(--space-2);margin-top:var(--space-2)}
.button[aria-busy=true]{opacity:.7}.page a.row{color:var(--ink)}
</style>"""


def rahmen(titel: str, innen: str, base: str) -> str:
    return ("<!DOCTYPE html><html lang=de><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{e(titel)}</title><link rel=stylesheet href='{e(link(base, 'gestaltung.css'))}'>{STIL}</head>"
            f"<body><main class=page>{innen}</main>{SKRIPT}</body></html>\n")


def balken(reihen: list[tuple[str, float | None, str]], titel: str, voll: float | None = None) -> str:
    """one bar per row, one hue, the value as text beside it and as the row's hover; a row without the number
    says „nicht gemessen“, never a bar of length 0. voll: the value of a full bar (a share: 1, so 0–100 %, never
    cropped to the best row; owner 2026-12-09), else the largest row"""
    groesste = voll or max((w for _, w, _ in reihen if w), default=0)
    zeilen = []
    for n, w, text in reihen:
        if w is None:
            zeilen.append(f"<div class=bz><span class=bn>{e(n)}</span><span class='bw muted klein'>nicht gemessen</span></div>")
            continue
        breite = max(1.0, 100 * w / groesste) if groesste else 1.0
        zeilen.append(f"<div class=bz title='{e(n)}: {e(text)}'><span class=bn>{e(n)}</span><span class=bw>"
                      "<svg class=bb viewBox='0 0 100 10' preserveAspectRatio=none aria-hidden=true>"
                      f"<rect class=grund width=100 height=10 rx=2 /><rect width='{breite:.1f}' height=10 rx=2 /></svg>"
                      f"<span class=bv>{e(text)}</span></span></div>")
    return f"<figure class=chart role=img aria-label='{e(titel)}'><figcaption>{e(titel)}</figcaption>{''.join(zeilen)}</figure>"


def zahlen(paare: list[tuple[str, str]]) -> str:
    return "<dl class=zahlen>" + "".join(f"<div><dt>{e(k)}</dt><dd>{v}</dd></div>" for k, v in paare) + "</dl>"


def wechsel_text(ws: list[dict]) -> str:
    return "<br>".join(f"{e(w['von'])} → {e(w['nach'])} ({e(w.get('signal') or '?')}): warten {zahl(w.get('warten_s'), 1)} s, "
                       f"laden {zahl(w.get('laden_s'), 1)} s, einlesen {zahl(w.get('einlesen_tokens'))} Tokens in "
                       f"{zahl(w.get('einlesen_s'), 1)} s" for w in ws) or "keiner"


def punkte_text(x: dict) -> str:
    if x["fehler"]:
        return "<b class=schlecht>Fehler</b>"
    if x["punkte"] is None:
        return "<span class=muted>wird am Ende bewertet</span>"
    k = "gut" if x["punkte"] >= 1 else "schlecht" if x["punkte"] == 0 else ""
    return f"<b class='{k}'>{zahl(x['punkte'], 2)}</b>"


def selbst_text(x: dict) -> str:
    """„ja“ or „nein“ with the model's reason, „–“ without an answer"""
    if x["weitergeben"] is None:
        return FEHLT
    return ("<b class=schlecht>ja</b>" if x["weitergeben"] else "nein") + (f" – {e(x['grund'])}" if x["grund"] else "")


def selbst_kurz(x: dict) -> str:
    """beside the score: how sure the model was and whether it wanted to hand the task on"""
    if x["weitergeben"] is None:
        return ""
    return f" <span class='klein muted'>· sicher {zahl(x['sicher'])} · {'wollte abgeben' if x['weitergeben'] else 'behielt'}</span>"


def probe_karte(x: dict) -> str:
    """one finished sample: start, end, duration, tokens in and out, tok/s, steps, hand-overs, score"""
    fehlte = e(x["fehler"]) if x["fehler"] else "<br>".join(e(f) for f in x["was_fehlte"])
    return (f"<div class=probe><div class=kopf><b>{e(x['suite'])}/{e(x['id'])} <span class=muted>Probe {x['probe'] + 1}</span></b>"
            f"<span>{punkte_text(x)}{selbst_kurz(x)}</span></div>"
            + zahlen([("Start", e(uhr(x["beginn"]))), ("Ende", e(uhr(x["ende"]))), ("Dauer", e(dauer(x["zeit_s"]))),
                      ("Tokens lesen / schreiben", f"{zahl(x['tokens_lesen'])} / {zahl(x['tokens_schreiben'])}"),
                      ("tok/s lesen / schreiben", f"{zahl(x['lesen_tok_s'])} / {zahl(x['schreiben_tok_s'])}"),
                      ("Schritte", zahl(x["zuege"])), ("Websuchen", zahl(x["websuchen"])),
                      ("selbst repariert", {True: "ja", False: "nein"}.get(x["selbst_repariert"], FEHLT)),
                      ("Weitergereicht", wechsel_text(x["wechsel"])),
                      ("Selbstvertrauen", f"{zahl(x['sicher'])} von 100" if x["sicher"] is not None else FEHLT),
                      ("wollte abgeben", selbst_text(x))])
            + (f"<p class='klein muted'>{fehlte}</p>" if fehlte else "") + "</div>")


def jetzt_html(j: dict) -> str:
    """the progress, server-side for the first paint; the script redraws it from stand.json"""
    if not j.get("laeuft"):
        return "<p class=muted>Gerade läuft kein Modelltest.</p>"
    a = j.get("aufgabe") or {}
    wo = f"{e(a.get('suite'))}/{e(a.get('id'))} (Probe {int(a.get('probe') or 0) + 1})" if a else ""
    return (f"<p><b>{e(j.get('modell'))}</b><br><span class='klein muted'>{e(j.get('bedingungen'))}</span></p>"
            f"<p>Aufgabe {e(j.get('n'))} von {e(j.get('von'))}{': ' + wo if wo else ''}</p>"
            f"<progress max='{e(j.get('von') or 1)}' value='{e(max(0, int(j.get('n') or 1) - 1))}'></progress>")


def filter_html(f: dict, base: str) -> str:
    def wahl(n, titel, werte):
        opts = "".join(f"<option value='{e(v)}'{' selected' if f.get(n) == v else ''}>{e(t)}</option>" for v, t in werte)
        return f"<label>{e(titel)}<select name={n} data-auto>{opts}</select></label>"
    return (f"<form class='filter card' method=get action='{e(link(base, '/'))}'>"
            + wahl("suite", "Suite", [("", "alle")] + [(s, aw.SUITE_NAME[s]) for s in aw.SUITE_REIHE])
            + wahl("denken", "Denken", [("", "alle"), ("wie die Arbeiter", "wie die Arbeiter")] + [(s, s) for s in aw.DENKSTUFEN])
            + wahl("web", "Websuche", [("", "alle"), ("an", "mit"), ("aus", "ohne")])
            + wahl("modus", "Art", [("", "alle"), ("agent", "als Karte"), ("einmal", "eine Anfrage"), ("bote", "als Bote")])
            + "<button class='button quiet' data-laeuft='Zeigt …'>Anzeigen</button></form>")


def empfehlung_html(emp: list[dict], base: str) -> str:
    if not emp:
        return "<div class=empty><b>Noch keine Ergebnisse</b>Sobald die Werkstatt einen Lauf schickt, steht hier die Empfehlung.</div>"
    out = []
    for r in emp:
        b = r["best"]
        z = [f"<b>{e(aw.name(b['lauf']))}</b> – {e(punkte(b['summe']))} Punkte, "
             f"{e(zahl(b['summe']['min_je_aufgabe'], 1))} min je Aufgabe"
             + ("" if b["lauf"].get("vollstaendig") else " <span class='pill warn'>unvollständig</span>")]
        if r["gleich"]:
            z.append("Gleichauf (innerhalb der Streuung): " + ", ".join(e(aw.name(g["lauf"])) for g in r["gleich"]) + ".")
        if s := r["schneller"]:
            z.append(f"Schneller und fast so gut: <b>{e(aw.name(s['lauf']))}</b> – {e(punkte(s['summe']))}, "
                     f"{e(zahl(s['summe']['min_je_aufgabe'], 1))} min je Aufgabe.")
        if r["proben"] < 3:
            z.append("<span class='klein muted'>Nur " + str(r["proben"]) + " Probe je Aufgabe: ein kleiner Unterschied kann Zufall sein.</span>")
        out.append(f"<div class=card><p class=klein><b>{e(r['zweck'])}</b> <span class=muted>(Suite {e(aw.SUITE_NAME[r['suite']])})</span></p>"
                   f"<p>{'<br>'.join(z)}</p><p class='klein muted'>{e(aw.bedingungen(b['lauf']))} · "
                   f"<a href='{e(link(base, 'lauf/' + quote(b['lauf']['id'])))}'>der Lauf</a></p></div>")
    return "".join(out)


def suite_html(s: str, v: dict, stark: dict, base: str) -> str:
    rang = v["rang"]
    if not rang:
        return ""
    lab = lambda z: f"{aw.name(z['lauf'])} · {z['lauf'].get('modus', 'einmal')}, {aw.denken_name(aw.stufe_von(z['lauf']))}" \
        + (", Web" if aw.web_von(z["lauf"]) == "an" else "") + (f" (nur {z['summe']['von']} Aufgaben)" if z["teil"] else "")   # noqa: E731
    teile = [balken([(lab(z), aw.anteil(z), punkte(z["summe"])) for z in rang], "Punkte, als Anteil der möglichen", voll=1.0),
             balken([(lab(z), z["summe"]["min_je_aufgabe"], f"{zahl(z['summe']['min_je_aufgabe'], 1)} min") for z in rang],
                    "Minuten je Aufgabe (kürzer ist schneller)"),
             balken([(lab(z), z["summe"]["je_punkt"], f"{zahl(z['summe']['je_punkt'])} Tokens") for z in rang],
                    "Tokens je Punkt (weniger ist sparsamer)")]
    zeilen = []
    for i, z in enumerate(rang, 1):
        s_ = z["summe"]
        st = stark.get(aw.schluessel(z["lauf"]), {"stark": [], "schwach": []})
        fmt = lambda ws: ", ".join(f"{k} ({zahl(m, 2)})" for k, m in ws) or FEHLT   # noqa: E731
        zeilen.append(
            f"<details class=card><summary>{i}. {e(aw.name(z['lauf']))} – {e(punkte(s_))}"
            + ("" if z["lauf"].get("vollstaendig") else "&nbsp;<span class='pill warn'>unvollständig</span>")
            + (f"&nbsp;<span class=pill>{s_['von']} der Aufgaben</span>" if z["teil"] else "") + "</summary>"
            f"<p class='klein muted'>{e(aw.bedingungen(z['lauf']))} · {e(uhr(z['lauf'].get('datum')))}</p>"
            + zahlen([("Proben", zahl(s_["proben"])), ("Minuten", zahl(s_["minuten"], 1)), ("Tokens je Aufgabe", zahl(s_["tokens"])),
                      ("Tokens je Punkt", zahl(s_["je_punkt"])), ("tok/s schreiben", zahl(s_["schreiben"])),
                      ("tok/s lesen", zahl(s_["lesen"])), ("Schritte Ø", zahl(s_["zuege"], 1)),
                      ("selbst repariert", zahl(s_["repariert"])), ("Fehler", zahl(s_["fehler"]))])
            + f"<p class=klein><b class=gut>Stark:</b> {e(fmt(st['stark']))}<br><b class=schlecht>Schwach:</b> {e(fmt(st['schwach']))}</p>"
            f"<p><a href='{e(link(base, 'lauf/' + quote(z['lauf']['id'])))}'>Jede Aufgabe dieses Laufs</a></p></details>")
    alt = (f"<p class='klein muted'>Dazu {len(v['aelter'])} Ergebnis(se) älterer Versionen dieser Suite: nicht direkt "
           "vergleichbar, im Verlauf unten.</p>") if v["aelter"] else ""
    return (f"<h2 id=suite-{e(s)}>Suite {e(v['name'])}</h2><div class=card>{''.join(teile)}</div>{''.join(zeilen)}{alt}")


def verlauf_html(ver: list[dict], base: str, mehr: bool) -> str:
    if not ver:
        return "<p class=muted>Kein Lauf passt zu diesem Filter.</p>"
    rows = []
    for v in ver:
        x = v["lauf"]
        ps = " · ".join(f"{aw.SUITE_NAME.get(s, s)} {punkte(sm)}" for s, sm in v["suiten"].items()) or "ohne Aufgaben"
        pill = "<span class='pill ok'>fertig</span>" if x.get("vollstaendig") else "<span class='pill warn'>unvollständig</span>"
        rows.append(f"<li><a class=row href='{e(link(base, 'lauf/' + quote(x['id'])))}'><span class=what><span class=name>"
                    f"{e(aw.name(x))}</span><span class=note>{e(uhr(x.get('datum')))} · {e(aw.bedingungen(x))}<br>{e(ps)}</span>"
                    f"</span><span class=end>{pill}</span></a></li>")
    return f"<ul class=rows>{''.join(rows)}</ul>" + ("<p class='klein muted'>Die neuesten 40; ein Filter zeigt ältere.</p>" if mehr else "")


ERKLAERUNG = ("Punkte: je Aufgabe 0 bis 1, über die Proben gemittelt und je Suite zusammengezählt; ± ist die Streuung "
              "zwischen den Proben. Verglichen wird nur dieselbe Version einer Suite. Je Modell und Einstellung steht der "
              f"neueste vollständige Lauf. Stark heißt im Mittel ab {aw.STARK:g} je Aufgabe, schwach unter {aw.SCHWACH:g}. "
              "„–“ heißt nicht gemessen, nie 0. Die Empfehlung nimmt je Zweck den besten vollständigen Lauf; „schneller "
              "und fast so gut“ heißt mindestens 90 % seiner Punkte in höchstens 60 % seiner Zeit.")


def uebersicht(laeufe: list[dict], j: dict, f: dict, base: str) -> str:
    import kombiseite   # it borrows this module's words and numbers: imported here, not at the top
    alle = [x for x in laeufe if aw.passt(x, f.get("denken", ""), f.get("web", ""), f.get("modus", ""))]
    rang = aw.vergleich(alle, f.get("suite", ""))
    stark = aw.staerken(rang)
    ver = [v for v in aw.verlauf(alle) if not f.get("suite") or f["suite"] in v["suiten"]]
    innen = (f"<h1>Modelltest</h1><p class=muted>Wie gut die Modelle der Box arbeiten, gemessen mit denselben Aufgaben.</p>"
             f"<h2>Gerade</h2><div class=card id=jetzt data-stand='{e(link(base, 'stand.json'))}' "
             f"data-base='{e(base.rstrip('/'))}'>{jetzt_html(j)}</div>"
             f"{filter_html(f, base)}"
             f"<h2 id=empfehlung>Welches Modell für mich?</h2>{empfehlung_html(aw.empfehlung(rang), base)}"
             + kombiseite.teile(alle, f.get("suite", ""))
             + "".join(suite_html(s, v, stark, base) for s, v in rang.items())
             + f"<h2 id=verlauf>Verlauf</h2>{verlauf_html(ver[:40], base, len(ver) > 40)}"
             f"<details><summary>Wie gezählt wird</summary><p class=klein>{e(ERKLAERUNG)}</p></details>")
    return rahmen("Modelltest", innen, base)


def lauf_seite(x: dict, base: str) -> str:
    modus = x.get("modus", "einmal")
    teile = [f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>{e(aw.name(x))}</h1>"
             f"<p class=muted>{e(aw.bedingungen(x))}<br>{e(uhr(x.get('datum')))} bis {e(uhr(x.get('ende')))}"
             + (f"<br>{e(x['abbruch'])}" if x.get("abbruch") else "") + "</p>"]
    for s in aw.SUITE_REIHE:
        ts = [t for t in x.get("aufgaben") or [] if t.get("suite") == s]
        if not ts:
            continue
        sm = aw.summe(x, s)
        teile.append(f"<h2>Suite {e(aw.SUITE_NAME[s])}</h2><div class=card><p><b>{e(punkte(sm))} Punkte</b></p>"
                     + zahlen([("Minuten", zahl(sm["minuten"], 1)), ("Tokens je Aufgabe", zahl(sm["tokens"])),
                               ("tok/s schreiben", zahl(sm["schreiben"])), ("Fehler", zahl(sm["fehler"]))])
                     + "".join(probe_karte(aw.probe(t, modus)) for t in ts) + "</div>")
    return rahmen(f"Modelltest: {aw.name(x)}", "".join(teile), base)


def filter_von(q: dict) -> dict:
    erlaubt = {"suite": set(aw.SUITE_REIHE), "denken": set(aw.DENKSTUFEN) | {"wie die Arbeiter", "an"},
               "web": {"an", "aus"}, "modus": {"agent", "einmal", "bote"}}
    return {k: q[k] for k in erlaubt if q.get(k) in erlaubt[k]}


SKRIPT = r"""<script>
(function(){
document.querySelectorAll('[data-auto]').forEach(function(s){s.addEventListener('change',function(){
 var b=s.form.querySelector('button');b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true');b.disabled=true;s.form.submit()})});
document.querySelectorAll('form.filter').forEach(function(f){f.addEventListener('submit',function(){
 var b=f.querySelector('button');b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true')})});
var box=document.getElementById('jetzt');if(!box)return;
var geladen=Date.now(),letzte=null,warLaufend=false;
function el(t,txt,cls){var x=document.createElement(t);if(txt!=null)x.textContent=txt;if(cls)x.className=cls;return x}
function dauer(ms){var s=Math.max(0,Math.round(ms/1000)),h=Math.floor(s/3600),m=Math.floor(s%3600/60);
 return h?h+' h '+m+' min':m?m+' min '+(s%60)+' s':s+' s'}
function ms(x){return typeof x==='number'?x*1000:Date.parse(x)}
function zahl(x,n){return x==null?'–':Number(x).toLocaleString('de-DE',{maximumFractionDigits:n||0})}
function uhr(x){if(x==null)return '–';var d=typeof x==='number'?new Date(x*1000):new Date(x);
 return isNaN(d)?'–':d.toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
function zeile(dl,k,v){var d=el('div');d.appendChild(el('dt',k));d.appendChild(el('dd',v));dl.appendChild(d)}
function probe(x){
 var p=el('div',null,'probe'),k=el('div',null,'kopf');
 k.appendChild(el('b',x.suite+'/'+x.id+' · Probe '+(x.probe+1)));
 var r=el('span');r.appendChild(x.fehler?el('b','Fehler','schlecht'):x.punkte==null?el('span','wird am Ende bewertet','muted'):
  el('b',zahl(x.punkte,2),x.punkte>=1?'gut':x.punkte==0?'schlecht':''));
 if(x.weitergeben!=null)r.appendChild(el('span',' · sicher '+zahl(x.sicher)+' · '+(x.weitergeben?'wollte abgeben':'behielt'),'klein muted'));
 k.appendChild(r);
 p.appendChild(k);var dl=el('dl',null,'zahlen');
 zeile(dl,'Start',uhr(x.beginn));zeile(dl,'Ende',uhr(x.ende));zeile(dl,'Dauer',x.zeit_s==null?'–':dauer(x.zeit_s*1000));
 zeile(dl,'Tokens lesen / schreiben',zahl(x.tokens_lesen)+' / '+zahl(x.tokens_schreiben));
 zeile(dl,'tok/s lesen / schreiben',zahl(x.lesen_tok_s)+' / '+zahl(x.schreiben_tok_s));
 zeile(dl,'Schritte',zahl(x.zuege));
 zeile(dl,'Selbstvertrauen',x.sicher==null?'–':zahl(x.sicher)+' von 100');
 zeile(dl,'wollte abgeben',x.weitergeben==null?'–':(x.weitergeben?'ja':'nein')+(x.grund?' – '+x.grund:''));
 zeile(dl,'Weitergereicht',x.wechsel.length?x.wechsel.map(function(w){return w.von+' → '+w.nach+' ('+(w.signal||'?')+'): warten '+
  zahl(w.warten_s,1)+' s, laden '+zahl(w.laden_s,1)+' s'}).join('; '):'keiner');
 p.appendChild(dl);if(x.fehler||x.was_fehlte.length)p.appendChild(el('p',x.fehler||x.was_fehlte.join(' · '),'klein muted'));
 return p}
function zeichnen(j,fehler){
 box.replaceChildren();
 if(j&&j.laeuft){
  warLaufend=true;
  var t=el('p');t.appendChild(el('b',j.modell));t.appendChild(el('br'));t.appendChild(el('span',j.bedingungen||'','klein muted'));box.appendChild(t);
  var a=j.aufgabe;box.appendChild(el('p','Aufgabe '+j.n+' von '+j.von+(a?': '+a.suite+'/'+a.id+' (Probe '+(a.probe+1)+'), seit '+dauer(Date.now()-ms(a.seit)):'')));
  var bar=el('progress');bar.max=j.von||1;bar.value=Math.max(0,(j.n||1)-1);box.appendChild(bar);
  if(j.start)box.appendChild(el('p','Läuft seit '+dauer(Date.now()-ms(j.start)),'klein muted'));
  if(j.haengt)box.appendChild(el('p','Diese Aufgabe läuft schon über eine Stunde: die Werkstatt sagt nichts mehr. Ist der Lauf unterbrochen?','schlecht'));
 }else{
  box.appendChild(el('p','Gerade läuft kein Modelltest.'+(j&&j.ende?' Zuletzt: '+j.modell+', fertig '+uhr(j.ende)+'.':''),'muted'));
  if(j&&j.ende&&ms(j.ende)>geladen-60000&&warLaufend){
   var b=el('button','Neue Ergebnisse anzeigen','button');b.addEventListener('click',function(){b.textContent='Lädt …';b.setAttribute('aria-busy','true');b.disabled=true;location.reload()});box.appendChild(b)}
 }
 if(j&&j.fertig&&j.fertig.length){
  box.appendChild(el('p','Fertig: '+j.fertig.length+' Aufgaben, die neueste oben.','klein muted'));
  j.fertig.slice(0,j.laeuft?2:0).forEach(function(x){box.appendChild(probe(x))});
  var rest=j.fertig.slice(j.laeuft?2:0,60);
  if(rest.length){var d=el('details');d.appendChild(el('summary',(j.laeuft?'Die übrigen ':'Die fertigen Aufgaben ')+'('+rest.length+')'));
   rest.forEach(function(x){d.appendChild(probe(x))});box.appendChild(d)}}
 box.appendChild(el('p',fehler?'Keine Verbindung zur Box ('+fehler+'). Nächster Versuch in 15 s.':
  'Stand '+new Date().toLocaleTimeString('de-DE')+(j&&j.laeuft?', wird alle 10 s erneuert.':''),fehler?'klein schlecht':'klein muted'));
}
function holen(){
 var ab=new AbortController(),zeit=setTimeout(function(){ab.abort()},8000);
 fetch(box.dataset.stand,{cache:'no-store',signal:ab.signal}).then(function(r){
  if(!r.ok)throw new Error('Antwort '+r.status);return r.json()}).then(function(j){letzte=j;zeichnen(j)})
 .catch(function(err){zeichnen(letzte,err.name==='AbortError'?'keine Antwort in 8 s':err.message)})
 .finally(function(){clearTimeout(zeit);setTimeout(holen,letzte&&letzte.laeuft?10000:15000)})}
holen();
})();
</script>"""
