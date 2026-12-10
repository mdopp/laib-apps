"""The pages: the overview (what runs now, „welches Modell wofür“, three pictures), the details (filters, the
comparison with its charts, the history) and one run in full. Phone first, only mdopp/gestaltung's tokens, one inline script, nothing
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
    """„13,9 von 14“: points of the possible ones (the spread between runs stands in the details)"""
    return f"{zahl(s['punkte'], 1)} von {s['von']}"


def zeit(minuten) -> str:
    """a time per task as one reads it: seconds below a minute and a half, else minutes"""
    if minuten is None:
        return FEHLT
    return f"{round(minuten * 60)} s" if minuten < 1.5 else f"{zahl(minuten, 1)} min"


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
 color:var(--ink);font:inherit;padding:0 var(--space-2)}.filter .button{grid-column:1/-1}
@media(min-width:40rem){.filter{grid-template-columns:repeat(4,minmax(0,1fr)) auto}.filter .button{grid-column:auto}}
.zahlen{display:grid;grid-template-columns:repeat(auto-fill,minmax(9rem,1fr));gap:var(--space-1) var(--space-3);margin:var(--space-2) 0 0}
.zahlen div{min-width:0}.zahlen dt{font-size:var(--text-s);color:var(--muted)}.zahlen dd{margin:0;font-variant-numeric:tabular-nums}
.chart{margin:var(--space-2) 0}.chart figcaption{font-size:var(--text-s);color:var(--muted);margin-bottom:var(--space-1)}.bz{margin:var(--space-2) 0}
.bn{display:block;font-size:var(--text-s);overflow-wrap:anywhere}.bw{display:flex;align-items:center;gap:var(--space-2);min-width:0}
.bb{display:block;height:14px;flex:1 1 0;min-width:2rem}.bb rect{fill:var(--accent)}.bb .grund{fill:var(--line)}
.bv{font-size:var(--text-s);font-variant-numeric:tabular-nums;white-space:nowrap}progress{width:100%;height:10px;accent-color:var(--accent)}
.gut{color:var(--ok)}.schlecht{color:var(--bad)}.klein{font-size:var(--text-s)}
details>summary{cursor:pointer;min-height:var(--touch);display:flex;align-items:center;color:var(--accent)}
.probe{border-top:1px solid var(--line);padding-top:var(--space-2);margin-top:var(--space-2)}
.button[aria-busy=true]{opacity:.7}.page a.row{color:var(--ink)}
.wofuer{list-style:none;padding:0;margin:0 0 var(--space-3)}.wofuer li{padding:var(--space-1) 0;border-bottom:1px solid var(--line)}
</style>"""


def rahmen(titel: str, innen: str, base: str, details: str = "") -> str:
    """details: where an anchor that is not on this page has moved to (the script sends such a link there)"""
    return ("<!DOCTYPE html><html lang=de><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{e(titel)}</title><link rel=stylesheet href='{e(link(base, 'gestaltung.css'))}'>{STIL}</head>"
            f"<body data-details='{e(details)}'><main class=page>{innen}</main>{SKRIPT}</body></html>\n")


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
                       f"laden {zahl(w.get('laden_s'), 1)} s, einlesen {zahl(w.get('einlesen_tokens'))} Textbausteine in "
                       f"{zahl(w.get('einlesen_s'), 1)} s" for w in ws) or "nein"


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
    return f" <span class='klein muted'>· sicher {zahl(x['sicher'])} · {'wollte abgeben' if x['weitergeben'] else 'wollte behalten'}</span>"


def probe_karte(x: dict) -> str:
    """one finished sample: start, end, duration, tokens in and out, tok/s, steps, hand-overs, score"""
    fehlte = e(x["fehler"]) if x["fehler"] else "<br>".join(e(f) for f in x["was_fehlte"])
    return (f"<div class=probe><div class=kopf><b>Aufgabe {e(x['id'])} <span class=muted>Durchgang {x['probe'] + 1}</span></b>"
            f"<span>{punkte_text(x)}{selbst_kurz(x)}</span></div>"
            + zahlen([("Start", e(uhr(x["beginn"]))), ("Ende", e(uhr(x["ende"]))), ("Dauer", e(dauer(x["zeit_s"]))),
                      ("Textbausteine gelesen / geschrieben", f"{zahl(x['tokens_lesen'])} / {zahl(x['tokens_schreiben'])}"),
                      ("je Sekunde gelesen / geschrieben", f"{zahl(x['lesen_tok_s'])} / {zahl(x['schreiben_tok_s'])}"),
                      ("Schritte", zahl(x["zuege"])), ("Websuchen", zahl(x["websuchen"])),
                      ("selbst repariert", {True: "ja", False: "nein"}.get(x["selbst_repariert"], FEHLT)),
                      ("an ein anderes Modell gegeben", wechsel_text(x["wechsel"])),
                      ("so sicher war es sich", f"{zahl(x['sicher'])} von 100" if x["sicher"] is not None else FEHLT),
                      ("wollte es abgeben?", selbst_text(x))])
            + (f"<p class='klein muted'>{fehlte}</p>" if fehlte else "") + "</div>")


def jetzt_html(j: dict) -> str:
    """the progress, server-side for the first paint; the script redraws it from stand.json"""
    if not j.get("laeuft"):
        return "<p class=muted>Gerade läuft kein Modelltest.</p>"
    a = j.get("aufgabe") or {}
    wo = f"{e(a.get('id'))} (Durchgang {int(a.get('probe') or 0) + 1})" if a else ""
    return (f"<p><b>{e(j.get('modell'))}</b><br><span class='klein muted'>{e(j.get('bedingungen'))}</span></p>"
            f"<p>Aufgabe {e(j.get('n'))} von {e(j.get('von'))}{': ' + wo if wo else ''}</p>"
            f"<progress max='{e(j.get('von') or 1)}' value='{e(max(0, int(j.get('n') or 1) - 1))}'></progress>")


def filter_html(f: dict, base: str) -> str:
    def wahl(n, titel, werte):
        opts = "".join(f"<option value='{e(v)}'{' selected' if f.get(n) == v else ''}>{e(t)}</option>" for v, t in werte)
        return f"<label>{e(titel)}<select name={n} data-auto>{opts}</select></label>"
    return (f"<form class='filter card' method=get action='{e(link(base, 'details'))}'>"
            + wahl("suite", "Aufgaben", [("", "alle")] + [(s, aw.SUITE_NAME[s]) for s in aw.SUITE_REIHE])
            + wahl("denken", "Nachdenken", [("", "alle"), ("wie die Arbeiter", "wie im Alltag")] + [(s, aw.DENKEN[s]) for s in aw.DENKSTUFEN])
            + wahl("web", "Websuche", [("", "alle"), ("an", "mit"), ("aus", "ohne")])
            + wahl("modus", "Gestellt", [("", "alle")] + [(m, t) for m, t in aw.MODUS.items()])
            + "<button class='button quiet' data-laeuft='Zeigt …'>Anzeigen</button></form>")


def wofuer_html(rows: list[dict]) -> str:
    """one line per use: the box's best model as every day, points, time, on how many tasks; Claude in grey"""
    if not rows:
        return "<div class=empty><b>Noch keine Ergebnisse</b>Sobald der erste Test fertig ist, steht hier, welches Modell wofür passt.</div>"
    out = []
    for r in rows:
        b, c, a = r["best"], r["claude"], r["anders"]
        z = (f"noch zu wenige Aufgaben ({r['n']} von {aw.MIN_AUFGABEN})" if not b else
             f"<b>{e(b['name'])}</b> {round(b['punkte'] * 100)} % · {e(zeit(b['zeit']))} · {r['n']} Aufgaben: {e(r['basis'])}")
        z += f" <span class=muted>· {e(c['name'])} {round(c['punkte'] * 100)} %</span>" if c else ""
        z += (f"<br><span class='klein muted'>{e(a['name'])}: {round(a['punkte'] * 100)} % auf {a['n']} Aufgaben, "
              f"{e(zeit(a['zeit']))}</span>") if a else ""
        z += ("<br><span class='klein muted'>noch nicht vollständig: " + e(", ".join(f"{n} ({k} von {v})" for n, k, v in r["fehlt"]))
              + "</span>") if r["fehlt"] else ""
        out.append(f"<li><span class='klein muted'>{e(r['zweck'])}</span><br>{z}</li>")
    return ("<p>Je Zweck das beste Modell der Box, so eingestellt wie im Alltag: Punkte, Zeit je Aufgabe, auf wie vielen "
            f"Aufgaben; grau Claude zum Vergleich.</p><ul class=wofuer>{''.join(out)}</ul>")


ZWECK_SATZ = {"haushalt": "Wie gut die Modelle als Sprachassistent im Haus antworten: Licht, Termine, Einkauf.",
              "schwer": "Aufträge an die Box mit Werkzeugen: Code schreiben und testen, Einstellungen, Texte, Rechnen.",
              "real": "Aufgaben, wie sie im Haushalt wirklich vorkamen.",
              "offen": "Fragen, deren Antwort im Netz nachgeschlagen werden muss, weil sie sich ändert.",
              "basis": "Einfache Aufgaben, die jedes Modell schaffen sollte.",
              "spiele": "Die schwersten: eine 3D-Voxel-Welt mit KI-Seiten und ein Flipper, jedes Spiel landet in der Spielhalle."}


def suite_html(s: str, v: dict, stark: dict, base: str) -> str:
    rang = v["rang"]
    if not rang:
        return ""
    lab = lambda z: (aw.name(z["lauf"]) if z["lauf"].get("modus") == "bote" else aw.etikett(z["lauf"], modus=True)) \
        + (f" (nur {z['summe']['von']} Aufgaben)" if z["teil"] else "")   # noqa: E731
    teile = [balken([(lab(z), aw.anteil(z), punkte(z["summe"])) for z in rang], "Punkte, in % der möglichen", voll=1.0),
             balken([(lab(z), z["summe"]["min_je_aufgabe"], zeit(z["summe"]["min_je_aufgabe"])) for z in rang],
                    "Zeit je Aufgabe (kürzer ist schneller)"),
             balken([(lab(z), z["summe"]["je_punkt"], f"{zahl(z['summe']['je_punkt'])}") for z in rang],
                    "Rechenaufwand je Punkt, in Textbausteinen (weniger ist sparsamer)")]
    zeilen = []
    for i, z in enumerate(rang, 1):
        s_ = z["summe"]
        st = stark.get(aw.schluessel(z["lauf"]), {"stark": [], "schwach": []})
        fmt = lambda ws: ", ".join(f"{k} ({zahl(m, 2)})" for k, m in ws) or FEHLT   # noqa: E731
        zeilen.append(
            f"<details class=card><summary>{i}. {e(lab(z))}: {e(punkte(s_))}"
            + ("" if z["lauf"].get("vollstaendig") else "&nbsp;<span class='pill warn'>Test nicht fertig</span>")
            + (f"&nbsp;<span class=pill>{s_['von']} der Aufgaben</span>" if z["teil"] else "") + "</summary>"
            f"<p class='klein muted'>{e(aw.bedingungen(z['lauf']))} · {e(uhr(z['lauf'].get('datum')))}</p>"
            + zahlen([("Durchgänge je Aufgabe", zahl(s_["proben"])),
                      ("Schwankung zwischen Durchgängen", f"± {zahl(s_['streuung'], 1)} Punkte" if s_["proben"] > 1 else FEHLT),
                      ("Minuten insgesamt", zahl(s_["minuten"], 1)), ("Textbausteine je Aufgabe", zahl(s_["tokens"])),
                      ("Textbausteine je Punkt", zahl(s_["je_punkt"])), ("schreibt je Sekunde", zahl(s_["schreiben"])),
                      ("liest je Sekunde", zahl(s_["lesen"])), ("Schritte im Schnitt", zahl(s_["zuege"], 1)),
                      ("eigene Fehler selbst behoben", zahl(s_["repariert"])), ("abgebrochen", zahl(s_["fehler"]))])
            + f"<p class=klein><b class=gut>Stark:</b> {e(fmt(st['stark']))}<br><b class=schlecht>Schwach:</b> {e(fmt(st['schwach']))}</p>"
            f"<p><a href='{e(link(base, 'lauf/' + quote(z['lauf']['id'])))}'>Alle Antworten ansehen</a></p></details>")
    alt = (f"<p class='klein muted'>Dazu {len(v['aelter'])} Ergebnisse mit einer älteren Fassung dieser Aufgaben: nicht "
           "direkt vergleichbar, sie stehen unten bei allen Tests.</p>") if v["aelter"] else ""
    return (f"<h2 id=suite-{e(s)}>{e(v['name'])}</h2><p class=muted>{e(ZWECK_SATZ.get(s, ''))}</p>"
            f"<div class=card>{''.join(teile)}</div>{''.join(zeilen)}{alt}")


def verlauf_html(ver: list[dict], base: str, mehr: bool) -> str:
    if not ver:
        return "<p class=muted>Kein Test passt zu dieser Auswahl.</p>"
    rows = []
    for v in ver:
        x = v["lauf"]
        ps = " · ".join(f"{aw.SUITE_NAME.get(s, s)} {punkte(sm)}" for s, sm in v["suiten"].items()) or "ohne Aufgaben"
        pill = "<span class='pill ok'>fertig</span>" if x.get("vollstaendig") else "<span class='pill warn'>nicht fertig</span>"
        rows.append(f"<li><a class=row href='{e(link(base, 'lauf/' + quote(x['id'])))}'><span class=what><span class=name>"
                    f"{e(aw.name(x))}</span><span class=note>{e(uhr(x.get('datum')))} · {e(aw.bedingungen(x))}<br>{e(ps)}</span>"
                    f"</span><span class=end>{pill}</span></a></li>")
    return f"<ul class=rows>{''.join(rows)}</ul>" + ("<p class='klein muted'>Die neuesten 40; die Auswahl oben zeigt ältere.</p>" if mehr else "")


ERKLAERUNG = ("Jede Aufgabe gibt 0 bis 1 Punkt; lief sie mehrmals, zählt der Durchschnitt. Die Punkte einer "
              "Aufgabensammlung werden zusammengezählt. Verglichen wird nur, was mit derselben Fassung der Aufgaben lief. Je "
              "Modell und Einstellung zählt der neueste fertige Test. Stark heißt: im Schnitt mindestens "
              f"{zahl(aw.STARK * 100)} % der Punkte bei dieser Art Aufgabe, schwach: unter {zahl(aw.SCHWACH * 100)} %. "
              "„–“ heißt: nicht gemessen, nie 0. Textbausteine (Tokens) sind die Stücke, in denen ein Modell liest und "
              "schreibt, etwa ein Wort oder eine Silbe.")


def namen_html(laeufe: list[dict]) -> str:
    """what each model name on the page means, only those that ran"""
    da = {m for x in laeufe for m in (x.get("route") or [x.get("modell")])}
    zeilen = "".join(f"<div><dt>{e(n)}</dt><dd>{e(t)}</dd></div>" for m, (n, t) in aw.MODELLE.items() if m in da)
    return ("<details class=card><summary>Was die Modellnamen bedeuten</summary><dl class=namen>" + zeilen
            + "<div><dt>„denkt gründlich nach“ …</dt><dd>Wie lange das Modell überlegt, bevor es antwortet. Ohne Zusatz: so "
            "lange wie im Alltag der Box.</dd></div><div><dt>„· mit Helfer“</dt><dd>Das Modell fängt an und darf eine "
            "Aufgabe an ein stärkeres weitergeben.</dd></div><div><dt>„A, bei Bedarf B“</dt><dd>Zwei Modelle als Team: A "
            "fängt an, B übernimmt, wenn A abgibt.</dd></div></dl></details>")


def gerade_html(j: dict, base: str, knapp: bool) -> str:
    """the live progress; on the overview only while a test runs (the script shows and hides it)"""
    return (f"<section id=gerade{' hidden' if knapp and not j.get('laeuft') else ''}><h2>Gerade</h2><div class=card id=jetzt "
            f"data-stand='{e(link(base, 'stand.json'))}'{' data-knapp' if knapp else ''}>{jetzt_html(j)}</div></section>")


def uebersicht(laeufe: list[dict], j: dict, base: str) -> str:
    import kombiseite   # it borrows this module's words and numbers: imported here, not at the top
    innen = ("<h1>Modelltest</h1><p class=muted>Welches Sprachmodell auf der Box wofür taugt: jedes bekommt dieselben "
             f"Aufgaben, die Box prüft die Antworten. <a href='{e(link(base, 'planen'))}'>Tests planen</a> · "
             f"<a href='{e(link(base, 'aufgaben'))}'>Die Aufgaben</a></p>" + gerade_html(j, base, True)
             + f"<h2 id=empfehlung>Welches Modell wofür</h2>{wofuer_html(kombiseite.kb.wofuer(laeufe))}"
             + kombiseite.bilder_html(laeufe)
             + f"<p class=weiter><a class=button href='{e(link(base, 'details'))}'>Alle Zahlen und Läufe</a> "
             f"<a class=button href='{e(link(base, 'planen'))}'>Tests planen</a></p>")
    return rahmen("Modelltest", innen, base, link(base, "details"))


def details(laeufe: list[dict], j: dict, f: dict, base: str) -> str:
    import kombiseite
    alle = [x for x in laeufe if aw.passt(x, f.get("denken", ""), f.get("web", ""), f.get("modus", ""))]
    rang = aw.vergleich(alle, f.get("suite", ""))
    stark = aw.staerken(rang)
    ver = [v for v in aw.verlauf(alle) if not f.get("suite") or f["suite"] in v["suiten"]]
    innen = (f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>Alle Zahlen und Läufe</h1>" + gerade_html(j, base, False)
             + filter_html(f, base) + namen_html(laeufe) + kombiseite.zahlen_html(alle, f.get("suite", ""))
             + "".join(suite_html(s, v, stark, base) for s, v in rang.items())
             + f"<h2 id=verlauf>Alle Tests</h2>{verlauf_html(ver[:40], base, len(ver) > 40)}"
             f"<details><summary>Wie gezählt wird</summary><p class=klein>{e(ERKLAERUNG)}</p></details>")
    return rahmen("Modelltest: alle Zahlen", innen, base)


def lauf_seite(x: dict, base: str) -> str:
    modus = x.get("modus", "einmal")
    teile = [f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>{e(aw.etikett(x))}</h1>"
             f"<p class=muted>{e(aw.bedingungen(x))}<br>{e(uhr(x.get('datum')))} bis {e(uhr(x.get('ende')))}"
             + (f"<br>{e(x['abbruch'])}" if x.get("abbruch") else "") + "</p>"]
    for s in aw.SUITE_REIHE:
        ts = [t for t in x.get("aufgaben") or [] if t.get("suite") == s]
        if not ts:
            continue
        sm = aw.summe(x, s)
        teile.append(f"<h2>{e(aw.SUITE_NAME[s])}</h2><div class=card><p><b>{e(punkte(sm))} Punkten</b></p>"
                     + zahlen([("Minuten insgesamt", zahl(sm["minuten"], 1)), ("Textbausteine je Aufgabe", zahl(sm["tokens"])),
                               ("schreibt je Sekunde", zahl(sm["schreiben"])), ("abgebrochen", zahl(sm["fehler"]))])
                     + "".join(probe_karte(aw.probe(t, modus)) for t in ts) + "</div>")
    return rahmen(f"Modelltest: {aw.name(x)}", "".join(teile), base)


def filter_von(q: dict) -> dict:
    erlaubt = {"suite": set(aw.SUITE_REIHE), "denken": set(aw.DENKSTUFEN) | {"wie die Arbeiter", "an"},
               "web": {"an", "aus"}, "modus": {"agent", "einmal", "bote"}}
    return {k: q[k] for k in erlaubt if q.get(k) in erlaubt[k]}


SKRIPT = r"""<script>
(function(){
var dz=document.body.dataset.details,h=decodeURIComponent(location.hash.slice(1));
if(dz&&h&&!document.getElementById(h)){location.replace(dz+location.search+location.hash);return}
document.querySelectorAll('[data-auto]').forEach(function(s){s.addEventListener('change',function(){
 var b=s.form.querySelector('button');b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true');b.disabled=true;s.form.submit()})});
document.querySelectorAll('form.filter,form.planen').forEach(function(f){f.addEventListener('submit',function(ev){
 var b=ev.submitter||f.querySelector('button');if(b.dataset.laeuft)b.textContent=b.dataset.laeuft;b.setAttribute('aria-busy','true')})});
document.querySelectorAll('.figur .chip').forEach(function(c){c.addEventListener('click',function(){
 var an=c.getAttribute('aria-pressed')!=='true';c.setAttribute('aria-pressed',an);
 c.closest('.figur').querySelectorAll('g[data-m]').forEach(function(g){if(g.dataset.m===c.dataset.m)g.classList.toggle('an',an)})})});
var pl=document.getElementById('planart');if(pl){var pr=function(){document.getElementById('pruefer').hidden=pl.querySelector(':checked').value!=='leiter_pruefer'};
 pl.addEventListener('change',pr);pr()}
var box=document.getElementById('jetzt');if(!box)return;var knapp='knapp' in box.dataset,teil=document.getElementById('gerade');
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
 k.appendChild(el('b','Aufgabe '+x.id+' · Durchgang '+(x.probe+1)));
 var r=el('span');r.appendChild(x.fehler?el('b','Fehler','schlecht'):x.punkte==null?el('span','wird am Ende bewertet','muted'):
  el('b',zahl(x.punkte,2),x.punkte>=1?'gut':x.punkte==0?'schlecht':''));
 if(x.weitergeben!=null)r.appendChild(el('span',' · sicher '+zahl(x.sicher)+' · '+(x.weitergeben?'wollte abgeben':'wollte behalten'),'klein muted'));
 k.appendChild(r);
 p.appendChild(k);var dl=el('dl',null,'zahlen');
 zeile(dl,'Start',uhr(x.beginn));zeile(dl,'Ende',uhr(x.ende));zeile(dl,'Dauer',x.zeit_s==null?'–':dauer(x.zeit_s*1000));
 zeile(dl,'Textbausteine gelesen / geschrieben',zahl(x.tokens_lesen)+' / '+zahl(x.tokens_schreiben));
 zeile(dl,'je Sekunde gelesen / geschrieben',zahl(x.lesen_tok_s)+' / '+zahl(x.schreiben_tok_s));
 zeile(dl,'Schritte',zahl(x.zuege));
 zeile(dl,'so sicher war es sich',x.sicher==null?'–':zahl(x.sicher)+' von 100');
 zeile(dl,'wollte es abgeben?',x.weitergeben==null?'–':(x.weitergeben?'ja':'nein')+(x.grund?' – '+x.grund:''));
 zeile(dl,'an ein anderes Modell gegeben',x.wechsel.length?x.wechsel.map(function(w){return w.von+' → '+w.nach+' ('+(w.signal||'?')+'): warten '+
  zahl(w.warten_s,1)+' s, laden '+zahl(w.laden_s,1)+' s'}).join('; '):'nein');
 p.appendChild(dl);if(x.fehler||x.was_fehlte.length)p.appendChild(el('p',x.fehler||x.was_fehlte.join(' · '),'klein muted'));
 return p}
function zeichnen(j,fehler){
 box.replaceChildren();teil.hidden=knapp&&!(j&&j.laeuft)&&!warLaufend;
 if(j&&j.laeuft){
  warLaufend=true;
  var t=el('p');t.appendChild(el('b',j.modell));t.appendChild(el('br'));t.appendChild(el('span',j.bedingungen||'','klein muted'));box.appendChild(t);
  var a=j.aufgabe;box.appendChild(el('p','Aufgabe '+j.n+' von '+j.von+(a?': '+a.id+' (Durchgang '+(a.probe+1)+'), seit '+dauer(Date.now()-ms(a.seit)):'')));
  var bar=el('progress');bar.max=j.von||1;bar.value=Math.max(0,(j.n||1)-1);box.appendChild(bar);
  if(j.start)box.appendChild(el('p','Läuft seit '+dauer(Date.now()-ms(j.start)),'klein muted'));
  if(j.haengt)box.appendChild(el('p','Diese Aufgabe läuft schon über eine Stunde, und es kommt keine Nachricht mehr. Vermutlich ist der Test unterbrochen.','schlecht'));
 }else{
  box.appendChild(el('p','Gerade läuft kein Modelltest.'+(j&&j.ende?' Zuletzt: '+j.modell+', fertig '+uhr(j.ende)+'.':''),'muted'));
  if(j&&j.ende&&ms(j.ende)>geladen-60000&&warLaufend){
   var b=el('button','Neue Ergebnisse anzeigen','button');b.addEventListener('click',function(){b.textContent='Lädt …';b.setAttribute('aria-busy','true');b.disabled=true;location.reload()});box.appendChild(b)}
 }
 if(!knapp&&j&&j.fertig&&j.fertig.length){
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
