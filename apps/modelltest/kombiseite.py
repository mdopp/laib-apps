"""The overview's three parts of laib#1509, drawn from kombination.auswerten: does a model know when it needs
help (a 2×2 per model and one chart of them all), which combination A>B reaches almost everything with few
switches (computed from single runs, beside the real routes), and per kind of task who starts and who helps.
Inline SVG, gestaltung's tokens, phone first. The page only shows: it decides nothing."""
import math

import kombination as kb
from seite import FEHLT, e, zahl

STIL = """<style>
.sv{width:100%;height:auto;display:block;margin:var(--space-2) 0}.sv .ax{stroke:var(--line)}.sv text{fill:var(--muted);font-size:9px}
.sv .pl{fill:var(--ink)}.sv .pt{fill:var(--accent);fill-opacity:.55;stroke:var(--accent)}.sv .pt.hohl{fill:none}
.sv .pt.leise{fill:var(--faint);stroke:var(--faint);fill-opacity:.35}.sv .ideal{fill:var(--ok-soft)}.sv .idealt{fill:var(--ok)}
.vier{display:grid;grid-template-columns:1fr 1fr;gap:3px;margin:var(--space-2) 0}.vier div{padding:var(--space-2);border-radius:var(--radius-s);font-size:var(--text-s)}
.vier .g{background:var(--ok-soft)}.vier .s{background:var(--bad-soft)}.vier .w{background:var(--warn-soft)}.vier b{display:block;font-size:var(--text-l)}
.mx{overflow-x:auto;margin:var(--space-2) 0}.mx table{border-collapse:collapse;font-size:var(--text-s)}
.mx th,.mx td{padding:var(--space-1) var(--space-2);border-bottom:1px solid var(--line);text-align:left;vertical-align:top;white-space:nowrap}
.mx th:first-child{position:sticky;left:0;background:var(--card);white-space:normal;min-width:7rem}.mx.art td{white-space:normal}.mx .beste{background:var(--accent-soft)}
</style>"""


def pz(x) -> str:
    """a share as a whole percent, „–“ when not measured"""
    return FEHLT if x is None else f"{round(x * 100)} %"


def kurz(name: str) -> str:
    """a row's name for a chart's label: without the bracket"""
    return (name or "?").split(" (")[0]


# --- one chart: points in a plane -----------------------------------------------------

B, H, L, R, OBEN, U = 320, 230, 34, 12, 12, 34    # the plane's size and margins in the viewBox


def _px(x, x_max):
    return L + (x / x_max if x_max else 0) * (B - L - R)


def _py(y, y_min):
    return OBEN + (1 - (y - y_min) / (1 - y_min)) * (H - OBEN - U)


def _achsen(x_max: float, y_min: float, x_fmt, y_titel: str, x_titel: str) -> list[str]:
    out = []
    for i in range(5):
        x = x_max * i / 4
        out.append(f"<line class=ax x1='{_px(x, x_max):.1f}' x2='{_px(x, x_max):.1f}' y1='{OBEN}' y2='{H - U}'/>"
                   f"<text x='{_px(x, x_max):.1f}' y='{H - U + 12}' text-anchor=middle>{e(x_fmt(x))}</text>")
    schritte = round((1 - y_min) / 0.1) if y_min else 4     # 50, 60 … 100 or 0, 25 … 100: whole numbers
    for i in range(schritte + 1):
        y = y_min + (1 - y_min) * i / schritte
        out.append(f"<line class=ax x1='{L}' x2='{B - R}' y1='{_py(y, y_min):.1f}' y2='{_py(y, y_min):.1f}'/>"
                   f"<text x='{L - 4}' y='{_py(y, y_min) + 3:.1f}' text-anchor=end>{round(y * 100)}</text>")
    out.append(f"<text x='{(L + B - R) / 2}' y='{H - 4}' text-anchor=middle>{e(x_titel)}</text>"
               f"<text x='10' y='{(OBEN + H - U) / 2}' text-anchor=middle transform='rotate(-90 10 {(OBEN + H - U) / 2})'>{e(y_titel)}</text>")
    return out


def _punkt(p: dict, x_max: float, y_min: float) -> str:
    cx, cy, r = _px(p["x"], x_max), _py(p["y"], y_min), p.get("r", 5)
    klasse = "pt" + (" hohl" if p.get("hohl") else "") + (" leise" if p.get("leise") else "")
    s = f"<circle class='{klasse}' cx='{cx:.1f}' cy='{cy:.1f}' r='{r:.1f}'><title>{e(p['titel'])}</title></circle>"
    if p.get("name"):
        rechts = cx < B - 90
        s += (f"<text class=pl x='{cx + r + 2 if rechts else cx - r - 2:.1f}' y='{cy + 3:.1f}'"
              f"{'' if rechts else ' text-anchor=end'}>{e(p['name'])}</text>")
    return s


def ebene(punkte: list[dict], titel: str, x_titel: str, y_titel: str, x_max: float, x_fmt, ideal: str = "") -> str:
    """points {x, y (0–1), r, name, titel, hohl, leise} in one plane; ideal: a corner marked as the goal (oben-links)"""
    y_min = 0.0 if any(p["y"] < 0.5 for p in punkte) else 0.5
    teile = _achsen(x_max, y_min, x_fmt, y_titel, x_titel)
    if ideal:
        teile.append(f"<rect class=ideal x='{L}' y='{OBEN}' width='{(B - L - R) * .22:.1f}' height='{(H - OBEN - U) * .2:.1f}' rx='3'/>"
                     f"<text class=idealt x='{L + 4}' y='{OBEN + 11}'>{e(ideal)}</text>")
    teile += [_punkt(p, x_max, y_min) for p in sorted(punkte, key=lambda p: -p.get("r", 5))]
    return (f"<figure class=chart><figcaption>{e(titel)}</figcaption><svg class=sv viewBox='0 0 {B} {H}' role=img "
            f"aria-label='{e(titel)}'>{''.join(teile)}</svg></figure>")


# --- 1. does it know? ---------------------------------------------------------------

def _vier(k: dict) -> str:
    zelle = lambda klasse, n, text: f"<div class={klasse}><b>{n}</b>{e(text)}</div>"   # noqa: E731
    return ("<div class=vier>" + zelle("g", k["behalten_richtig"], "behalten · richtig")
            + zelle("s", k["behalten_falsch"], "behalten · falsch (verpasst)")
            + zelle("g", k["abgegeben_falsch"], "abgegeben · war falsch (gut)")
            + zelle("w", k["abgegeben_richtig"], "abgegeben · war richtig (verschwendet)") + "</div>")


def kalibrier_bild(ks: list[dict]) -> str:
    schnell = max((k["tempo"] or 0 for k in ks), default=0)
    punkte = [{"x": k["abgabe"] * 100, "y": k["entscheidung"], "name": kurz(k["name"]), "hohl": k["tempo"] is None,
               "r": 5 + (10 * math.sqrt(k["tempo"] / schnell) if k["tempo"] and schnell else 0),
               "titel": f"{k['name']}: fragt bei {pz(k['abgabe'])}, Entscheidung richtig {pz(k['entscheidung'])}, "
                        f"{zahl(k['tempo'])} tok/s"} for k in ks]
    return ebene(punkte, "Alle Modelle in einem Bild", "fragt um Hilfe, % der Karten (teuer →)",
                 "eigene Entscheidung richtig, %", 100, lambda x: f"{round(x)}", ideal="ideal")


def kalibrierung_html(ks: list[dict]) -> str:
    if not ks:
        return ("<div class=empty><b>Noch keine Selbsteinschätzung</b>Ab dem nächsten Lauf fragt der Modelltest jedes Modell am "
                "Ende jeder Karte, wie sicher es ist und ob das jemand anderes machen sollte. Dann steht hier, wer weiß, "
                "wann es Hilfe braucht.</div>")
    karten = []
    for k in ks:
        karten.append(f"<div class=card><p><b>{e(k['name'])}</b> <span class='klein muted'>{k['n']} Karten mit Antwort</span></p>"
                      + _vier(k) + "<dl class=zahlen>"
                      + "".join(f"<div><dt>{e(a)}</dt><dd>{b}</dd></div>" for a, b in (
                          ("allein richtig", pz(k["erfolg"])), ("gibt ab", pz(k["abgabe"])),
                          ("Entscheidung richtig", pz(k["entscheidung"])), ("tok/s", zahl(k["tempo"])),
                          ("Ø sicher, wenn richtig", zahl(k["sicher_richtig"])), ("Ø sicher, wenn falsch", zahl(k["sicher_falsch"]))))
                      + "</dl></div>")
    return (f"<div class=card>{kalibrier_bild(ks)}<p class='klein muted'>Rechts fragt ein Modell oft um Hilfe (das kostet), oben "
            "lag seine eigene Entscheidung oft richtig: behalten, was stimmte, und abgeben, was falsch war. Je größer der "
            "Kreis, desto schneller schreibt es; ein leerer Kreis: Tempo nicht gemessen (Claude, ältere Läufe). Ein Modell steht "
            "einmal je Bedingung: „· Router“ als erste Stufe einer Route, „· allein“ ohne Route, dazu die Denkstufe.</p></div>"
            + "".join(karten))


# --- 2. combinations ---------------------------------------------------------------

def satz(p: dict | None) -> str:
    """the recommendation in one German paragraph, with its sample size"""
    if not p:
        return ("Noch nichts zu berechnen: dafür braucht es ein Modell, das die Frage am Ende seiner Karten beantwortet "
                "hat, und ein zweites, das dieselben Aufgaben in derselben Version gerechnet hat.")
    a, b = e(kurz(p["a"])), e(kurz(p["b"]))
    kern = (f"{a} fängt an und gibt ab, wenn es selbst sagt „sollte jemand anderes machen“, an {b}: zusammen "
            f"<b>{pz(p['punkte'])} der Punkte</b>, {b} übernimmt {pz(p['wechsel'])} der Aufgaben, "
            f"{zahl(p['minuten'], 1)} min je Aufgabe.")
    if not p["erreicht"]:
        kern = f"Keine Kombination kommt auf {pz(kb.ZIEL)} der Punkte. Am nächsten: " + kern
    grund = (f" Grundlage: {p['n']} Aufgaben, die beide in derselben Version gerechnet haben ({p['proben']} Proben). "
             f"Allein auf denselben Aufgaben: {a} {pz(p['a_allein'])}, {b} {pz(p['b_allein'])}.")
    if p["n"] < 20:
        grund += " Das sind wenige: ein Unterschied von ein paar Prozent kann Zufall sein."
    return kern + grund


def _zelle(p: dict | None, beste: bool) -> str:
    if not p:
        return f"<td class=muted>{FEHLT}</td>"
    return (f"<td{' class=beste' if beste else ''} title='{e(p['a'])} → {e(p['b'] or 'allein')}'><b>{pz(p['punkte'])}</b><br>"
            f"{pz(p['wechsel'])} Wechsel<br>{zahl(p['minuten'], 1)} min · {p['n']} Aufg.</td>")


def _spalten(m: dict) -> tuple[list[dict], int]:
    """the helpers with at least MIN_AUFGABEN common tasks with some starter (all, when none has), the most
    common tasks first; and how many are left out"""
    n = {b["key"]: max((p["n"] for (_, bk), p in m["zellen"].items() if p and bk == b["key"]), default=0) for b in m["b"]}
    breit = [b for b in m["b"] if n[b["key"]] >= kb.MIN_AUFGABEN] or m["b"]
    return sorted(breit, key=lambda b: -n[b["key"]]), len(m["b"]) - len(breit)


def matrix_html(m: dict, best: dict | None) -> str:
    if not m["a"] or not m["b"]:
        return ""
    spalten, weg = _spalten(m)
    kopf = "<tr><th>A fängt an ↓ · B hilft →</th><th>allein</th>" + "".join(f"<th>{e(b['name'])}</th>" for b in spalten) + "</tr>"
    rows = []
    for a in m["a"]:
        rows.append(f"<tr><th>{e(a['start'])}</th>{_zelle(m['allein'].get(a['key']), False)}"
                    + "".join(_zelle(m["zellen"].get((a["key"], b["key"])), bool(best) and best["a_key"] == a["key"]
                                     and best["b_key"] == b["key"]) for b in spalten) + "</tr>")
    rest = f" {weg} weitere Helfer mit weniger als {kb.MIN_AUFGABEN} gemeinsamen Aufgaben sind nicht gezeigt." if weg else ""
    return (f"<div class=card><p class='klein muted'>Je Zelle: Punkte zusammen · wie oft B übernimmt · Minuten je Aufgabe · "
            f"gemeinsame Aufgaben; hervorgehoben die Empfehlung.{rest}</p><div class=mx><table>{kopf}{''.join(rows)}</table></div></div>")


def pareto_bilder(paare: list[dict]) -> str:
    zeige = [p for p in paare if p["n"] >= kb.MIN_AUFGABEN] or paare
    if not zeige:
        return ""
    teile = []
    for x, titel, x_titel, x_max, fmt in (
            ("wechsel", "Punkte gegen Wechsel", "Wechsel, % der Aufgaben", 100, lambda v: f"{round(v)}"),
            ("minuten", "Punkte gegen Minuten", "Minuten je Aufgabe", None, lambda v: zahl(v, 1))):
        front = kb.pareto(zeige, x)
        werte = [p for p in zeige if p.get(x) is not None]
        if not werte:
            continue
        mx = x_max or max(1.0, math.ceil(max(p[x] for p in werte)))
        teile.append(ebene([{"x": p[x] * (100 if x == "wechsel" else 1), "y": p["punkte"], "leise": p not in front,
                             "name": f"{kurz(p['a'])} → {kurz(p['b'])}" if p in front else "",
                             "titel": f"{p['a']} → {p['b']}: {pz(p['punkte'])}, {pz(p['wechsel'])} Wechsel, "
                                      f"{zahl(p['minuten'], 1)} min, {p['n']} Aufgaben"} for p in werte],
                           titel, x_titel, "Punkte zusammen, %", mx, fmt, ideal="ideal"))
    return ("<div class=card>" + "".join(teile) + "<p class='klein muted'>Benannt sind die Paare, die kein anderes schlägt "
            f"(mehr Punkte bei höchstens so vielen Wechseln oder Minuten); blass die übrigen. Nur Paare mit mindestens "
            f"{kb.MIN_AUFGABEN} gemeinsamen Aufgaben, solange es solche gibt.</p></div>")


def routen_html(rs: list[dict]) -> str:
    if not rs:
        return "<p class='klein muted'>Noch keine echte Route gemessen (werkstatt modelltest run route:a>b).</p>"
    zeilen = []
    for r in rs:
        b = r["berechnet"]
        zeilen.append(f"<tr><th>{e(r['name'])}</th><td><b>{pz(r['punkte'])}</b> · {pz(r['wechsel'])} Wechsel · "
                      f"{zahl(r['minuten'], 1)} min · {r['n']} Aufg.</td><td>"
                      + (f"{pz(b['punkte'])} · {pz(b['wechsel'])} Wechsel · {zahl(b['minuten'], 1)} min · {b['n']} Aufg. "
                         f"<span class=muted>(mit {e(b['b'])})</span>" if b else "nicht berechenbar") + "</td></tr>")
    return ("<div class='mx card'><table><tr><th>Route</th><th>gemessen</th><th>berechnet, dieselben Aufgaben</th></tr>"
            + "".join(zeilen) + "</table></div>")


def kombination_html(r: dict) -> str:
    best = r["empfehlung"]
    kosten = (f"{zahl(r['kosten'], 0)} s, der Median von {r['kosten_gemessen']} gemessenen Wechseln der Routen-Läufe"
              if r["kosten_gemessen"] else f"{zahl(r['kosten'], 0)} s (noch kein Wechsel gemessen)")
    return ("<p><span class='pill warn'>berechnet aus Einzelläufen, nicht gemessen</span></p>"
            f"<div class=card><p>{satz(best)}</p></div>"
            + matrix_html(r["matrix"], best) + pareto_bilder(r["paare"])
            + "<h3>Zum Vergleich: echte Routen, gemessen</h3>" + routen_html(r["routen"])
            + (f"<p class='klein muted'>{r['vor_fix']} Routen-Läufe vor dem Router-Fix (laib#1510, 8.12.) zählen hier nicht: "
               "damals fing jede Karte beim ersten Modell an, egal welcher Art. Im Verlauf stehen sie mit diesem Vermerk.</p>"
               if r["vor_fix"] else "")
            + "<details><summary>So wird gerechnet</summary><p class=klein>Wo A und B dieselbe Aufgabe in derselben Version "
            "ihrer Suite gerechnet haben: behält A die Aufgabe, zählt A's Ergebnis; sagt A „sollte jemand anderes machen“, "
            "zählt B's Ergebnis (das Mittel seiner Proben). Wechsel ist der Anteil von A's Proben, die B übernimmt. Zeit: A's "
            f"Zeit, bei einem Wechsel dazu dessen Kosten ({e(kosten)}) und B's Zeit. Was das nicht weiß: in einer echten Route "
            "liest B A's Karte und arbeitet von dort weiter, hier fängt B neu an; A's Frage kam bei Läufen vor diesem Tag nur in "
            "Routen; eine Kombination mit Claude gibt die Aufgabe aus dem Haus und wird nur empfohlen, wenn nichts der Box "
            f"{pz(kb.ZIEL)} erreicht. Empfohlen wird unter den Paaren mit mindestens {pz(kb.ZIEL)} der Punkte das mit den "
            "wenigsten Wechseln, dann den wenigsten Minuten.</p></details>")


# --- 3. per kind --------------------------------------------------------------------

def je_art_html(arten: list[dict]) -> str:
    if not arten:
        return ("<p class='klein muted'>Noch keine Art bekannt: die Art gibt der Router einer Karte auf den Routen-Läufen "
                "(werkstatt modelltest run route:a>b).</p>")
    zeilen = "".join(
        f"<tr><th>{e(x['name'])}</th><td><b>{e(kurz(x['best']['a']))}</b> → {e(kurz(x['best']['b'])) if x['best']['b'] else 'keiner'}"
        f"<br><span class=muted>{pz(x['best']['punkte'])} · {pz(x['best']['wechsel'])} Wechsel · {zahl(x['best']['minuten'], 1)} min · "
        f"{x['best']['n']} von {x['aufgaben']} Aufg.</span></td></tr>" for x in arten)
    return ("<div class='mx art card'><table><tr><th>Art</th><th>Start → Helfer, berechnet</th></tr>" + zeilen
            + "</table></div><p class='klein muted'>Nur angezeigt: Homes und diese Seite entscheiden nichts. Die Tabelle ist die "
            "Eingabe für einen Router, der je Art einen Spezialisten anfordert. Die Art ist die, die der Router den Aufgaben auf "
            "den Routen-Läufen gab; Aufgaben ohne Routen-Lauf fehlen hier. Die Wahl wie oben: wer mindestens "
            f"{pz(kb.ZIEL)} der Punkte erreicht, mit den Modellen der Box zuerst, den wenigsten Wechseln und Minuten; "
            "sonst die meisten Punkte; gezählt nur, wer mindestens die Hälfte der Aufgaben dieser Art gerechnet hat. „keiner“: das "
            "Startmodell allein.</p>")


def teile(laeufe: list[dict], suite: str = "") -> str:
    """the three parts for the overview"""
    r = kb.auswerten(laeufe, suite)
    return (STIL + "<h2 id=kalibrierung>Weiß das Modell, wann es Hilfe braucht?</h2><p class=muted>Am Ende jeder Karte fragt "
            "der Modelltest das Modell: „Wie sicher bist du (0–100)? Sollte das jemand anderes machen?“ und warum. Die Punkte "
            "ändert das nicht. Richtig heißt volle Punkte.</p>" + kalibrierung_html(r["kalibrierung"])
            + "<h2 id=kombination>Welche Kombination schafft fast alles?</h2>" + kombination_html(r)
            + "<h2 id=je-art>Je Art: wer fängt an, wer hilft?</h2>" + je_art_html(r["je_art"]))
