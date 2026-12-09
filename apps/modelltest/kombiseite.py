"""The overview's three parts of laib#1509, drawn from kombination.auswerten: does a model know when it needs
help (a 2×2 per model and one chart of them all), which combination A>B reaches almost everything with few
switches (computed from single runs, beside the real routes), and per kind of task who starts and who helps.
Inline SVG, gestaltung's tokens, phone first. The page only shows: it decides nothing."""
import math

import kombination as kb
import landkarte
from seite import FEHLT, e, zahl, zeit

STIL = """<style>
.sv{width:100%;height:auto;display:block;margin:var(--space-2) 0}.sv .ax{stroke:var(--line)}.sv text{fill:var(--muted);font-size:9px}
.sv .nr{font-weight:600}.paare{padding-left:1.4em;margin:0}.paare li{margin-bottom:var(--space-2)}.namen{margin:var(--space-1) 0 0;padding-left:1.6em;font-size:var(--text-s)}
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
    return f"<circle class='{klasse}' cx='{cx:.1f}' cy='{cy:.1f}' r='{r:.1f}'><title>{e(p['titel'])}</title></circle>"


def _nummer(p: dict, nr: str, x_max: float, y_min: float, belegt: list[tuple]) -> str:
    """a named point's number beside it: right, left, below or above, the first place no other number or the
    ideal corner's word takes (the names themselves stand in a list under the chart, so they never overlap)"""
    cx, cy, r = _px(p["x"], x_max), _py(p["y"], y_min), p.get("r", 5)
    w, h = 6 + 5 * len(nr), 11
    orte = [(cx + r + 1, cy - h / 2), (cx - r - 1 - w, cy - h / 2), (cx - w / 2, cy + r), (cx - w / 2, cy - r - h)]
    frei = [o for o in orte if L <= o[0] and o[0] + w <= B - R and OBEN - 6 <= o[1] and o[1] + h <= H - U
            and all(o[0] + w <= bx or bx + bw <= o[0] or o[1] + h <= by or by + bh <= o[1] for bx, by, bw, bh in belegt)]
    x, y = (frei or orte)[0]
    belegt.append((x, y, w, h))
    return f"<text class='pl nr' x='{x + w / 2:.1f}' y='{y + h - 2:.1f}' text-anchor=middle>{nr}</text>"


def ebene(punkte: list[dict], titel: str, x_titel: str, y_titel: str, x_max: float, x_fmt, ideal: str = "") -> str:
    """points {x, y (0–1), r, name, titel, hohl, leise} in one plane; ideal: a corner marked as the goal (oben-links).
    A named point carries a number, its name stands in the list below"""
    y_min = 0.0   # every percent axis 0 to 100, never cropped (owner 2026-12-09)
    teile, belegt = _achsen(x_max, y_min, x_fmt, y_titel, x_titel), []
    if ideal:
        hoch = (H - OBEN - U) * .2
        teile.append(f"<rect class=ideal x='{L}' y='{OBEN}' width='{(B - L - R) * .22:.1f}' height='{hoch:.1f}' rx='3'/>"
                     f"<text class=idealt x='{L + 4}' y='{OBEN + hoch - 4:.1f}'>{e(ideal)}</text>")
        belegt.append((L, OBEN + hoch - 14, 34, 12))
    teile += [_punkt(p, x_max, y_min) for p in sorted(punkte, key=lambda p: -p.get("r", 5))]
    benannt = sorted((p for p in punkte if p.get("name")), key=lambda p: (-p["y"], p["x"]))
    orte: dict = {}   # points on the same spot share one label: „1, 2“
    for i, p in enumerate(benannt, 1):
        orte.setdefault((round(p["x"], 3), round(p["y"], 3)), (p, []))[1].append(str(i))
    teile += [_nummer(p, ", ".join(nr), x_max, y_min, belegt) for p, nr in orte.values()]
    liste = "".join(f"<li>{e(p['name'])}</li>" for p in benannt)
    return (f"<figure class=chart><figcaption>{e(titel)}</figcaption><svg class=sv viewBox='0 0 {B} {H}' role=img "
            f"aria-label='{e(titel)}'>{''.join(teile)}</svg>{f'<ol class=namen>{liste}</ol>' if liste else ''}</figure>")


# --- 1. does it know? ---------------------------------------------------------------

def _vier(k: dict) -> str:
    zelle = lambda klasse, n, text: f"<div class={klasse}><b>{n}</b>{e(text)}</div>"   # noqa: E731
    return ("<div class=vier>" + zelle("g", k["behalten_richtig"], "behielt – richtig")
            + zelle("s", k["behalten_falsch"], "behielt Falsches, ohne etwas zu sagen")
            + zelle("g", k["abgegeben_falsch"], "gab ab – zu Recht")
            + zelle("w", k["abgegeben_richtig"], "gab ab – unnötig") + "</div>")


def _sicher(k: dict) -> str:
    if k["sicher_richtig"] is None and k["sicher_falsch"] is None:
        return FEHLT
    return f"{zahl(k['sicher_richtig'])} bei richtigen, {zahl(k['sicher_falsch'])} bei falschen Antworten"


def kalibrierung_html(ks: list[dict]) -> str:
    if not ks:
        return ("<div class=empty><b>Noch keine Antworten auf die Frage</b>Ab dem nächsten Test fragt die Box jedes Modell nach "
                "jeder Aufgabe, wie sicher es ist und ob es die Aufgabe lieber abgeben würde.</div>")
    karten = []
    for k in ks:
        ganz = k["behalten_richtig"] + k["abgegeben_richtig"]
        karten.append(f"<div class=card><p><b>{e(k['name'])}</b> <span class='klein muted'>{k['n']} Aufgaben</span></p>"
                      + _vier(k) + "<dl class=zahlen>"
                      + "".join(f"<div><dt>{e(a)}</dt><dd>{b}</dd></div>" for a, b in (
                          ("Punkte", f"{pz(k['punkte'])} der möglichen"), ("ganz gelöst", f"{ganz} von {k['n']} Aufgaben"),
                          ("gab ab", f"{pz(k['abgabe'])} der Aufgaben"),
                          ("richtig entschieden", f"{pz(k['entscheidung'])}: behielt, was stimmte, oder gab ab, was falsch war"),
                          ("Zeit je Antwort", f"{zahl(k['dauer_s'] / 60, 1)} min" if k["dauer_s"] is not None else FEHLT),
                          ("so sicher war es sich (0–100)", _sicher(k))))
                      + "</dl></div>")
    return f"<div class=card>{landkarte.bild(ks)}</div>" + "".join(karten)


# --- 2. combinations ---------------------------------------------------------------

def satz(p: dict) -> str:
    """one pair in two short German sentences"""
    a, b = e(kurz(p["a"])), e(kurz(p["b"]))
    netz = " (im Netz)" if str(p.get("b_modell") or "").startswith("claude") else ""
    return (f"<b>{a}</b> fängt an und gibt {pz(p['wechsel'])} der Aufgaben an <b>{b}</b>{netz} ab: zusammen <b>{pz(p['punkte'])} "
            f"der Punkte</b>, {zeit(p['minuten'])} je Aufgabe. Allein schafft {a} {pz(p['a_allein'])}. "
            f"<span class='klein muted'>({p['n']} gemeinsame Aufgaben)</span>")


def beste_html(beste: list[dict]) -> str:
    if not beste:
        return (f"<div class=card><p><b>Noch zu wenige Aufgaben.</b> Für eine Empfehlung müssen zwei Modelle mindestens "
                f"{kb.MIN_AUFGABEN} gleiche Aufgaben gelöst haben; das hat noch kein Paar.</p></div>")
    erst = ("" if beste[0]["punkte"] >= kb.ZIEL else
            f"<p>Kein Paar mit einem Modell der Box vorn kommt auf {pz(kb.ZIEL)} der Punkte. Am nächsten kommen:</p>")
    return (f"<div class=card>{erst}<ol class=paare>" + "".join(f"<li>{satz(p)}</li>" for p in beste) + "</ol>"
            "<p class='klein muted'>Jede Aufgabe lief bisher meist nur einmal: ein paar Prozent Unterschied können Zufall sein.</p></div>")


def _zelle(p: dict | None, beste: bool) -> str:
    if not p:
        return f"<td class=muted>{FEHLT}</td>"
    klasse = " class=beste" if beste else " class=muted" if p["n"] < kb.MIN_AUFGABEN else ""
    return (f"<td{klasse} title='{e(p['a'])}, bei Bedarf {e(p['b'] or 'keiner')}'><b>{pz(p['punkte'])}</b><br>"
            f"{pz(p['wechsel'])} abgegeben<br>{zeit(p['minuten'])} · {p['n']} Aufg.</td>")


def matrix_html(m: dict, best: dict | None) -> str:
    if not m["a"] or not m["b"]:
        return ""
    kopf = "<tr><th>fängt an ↓ · übernimmt →</th><th>allein</th>" + "".join(f"<th>{e(b['name'])}</th>" for b in m["b"]) + "</tr>"
    rows = []
    for a in m["a"]:
        rows.append(f"<tr><th>{e(a['start'])}</th>{_zelle(m['allein'].get(a['key']), False)}"
                    + "".join(_zelle(m["zellen"].get((a["key"], b["key"])), bool(best) and best["a_key"] == a["key"]
                                     and best["b_key"] == b["key"]) for b in m["b"]) + "</tr>")
    return (f"<details class=card><summary>Alle Kombinationen ({len(m['a'])} × {len(m['b'])})</summary><p class='klein muted'>Je "
            f"Feld: Punkte zusammen · wie oft abgegeben wird · Zeit je Aufgabe · gemeinsame Aufgaben. Blass: weniger als "
            f"{kb.MIN_AUFGABEN} gemeinsame Aufgaben.</p><div class=mx><table>{kopf}{''.join(rows)}</table></div></details>")


def pareto_bilder(paare: list[dict]) -> str:
    zeige = [p for p in paare if p["n"] >= kb.MIN_AUFGABEN]
    if not zeige:
        return ""
    teile = []
    for x, titel, x_titel, x_max, fmt in (
            ("wechsel", "Punkte gegen Abgaben", "abgegeben, % der Aufgaben", 100, lambda v: f"{round(v)}"),
            ("minuten", "Punkte gegen Zeit", "Minuten je Aufgabe", None, lambda v: zahl(v, 1))):
        front = kb.pareto(zeige, x)
        werte = [p for p in zeige if p.get(x) is not None]
        if not werte:
            continue
        mx = x_max or max(1.0, math.ceil(max(p[x] for p in werte)))
        teile.append(ebene([{"x": p[x] * (100 if x == "wechsel" else 1), "y": p["punkte"], "leise": p not in front,
                             "name": f"{kurz(p['a'])}, bei Bedarf {kurz(p['b'])}" if p in front else "",
                             "titel": f"{p['a']}, bei Bedarf {p['b']}: {pz(p['punkte'])}, {pz(p['wechsel'])} abgegeben, "
                                      f"{zahl(p['minuten'], 1)} min, {p['n']} Aufgaben"} for p in werte],
                           titel, x_titel, "Punkte zusammen, %", mx, fmt, ideal="ideal"))
    return ("<div class=card><p>Jeder Punkt ist ein Paar. Oben links ist gut: viele Punkte, selten abgegeben, wenig Zeit. "
            "Nummeriert sind die Paare, die kein anderes in beidem schlägt.</p>" + "".join(teile) + "</div>")


def routen_html(rs: list[dict]) -> str:
    if not rs:
        return "<p class='klein muted'>Noch kein Team aus zwei Modellen wirklich getestet.</p>"
    zeilen = []
    for r in rs:
        b = r["berechnet"]
        zeilen.append(f"<tr><th>{e(r['name'])}</th><td><b>{pz(r['punkte'])}</b> · {pz(r['wechsel'])} abgegeben · "
                      f"{zeit(r['minuten'])} · {r['n']} Aufg.</td><td>"
                      + (f"{pz(b['punkte'])} · {pz(b['wechsel'])} abgegeben · {zeit(b['minuten'])} · {b['n']} Aufg. "
                         f"<span class=muted>(mit {e(b['b'])})</span>" if b else "nicht berechenbar") + "</td></tr>")
    return ("<div class='mx card'><table><tr><th>Team</th><th>wirklich getestet</th><th>berechnet, dieselben Aufgaben</th></tr>"
            + "".join(zeilen) + "</table></div>")


def kombination_html(r: dict) -> str:
    kosten = (f"{zahl(r['kosten'], 0)} s, so lange dauerte ein Wechsel in den echten Tests typischerweise"
              if r["kosten_gemessen"] else f"{zahl(r['kosten'], 0)} s, geschätzt, noch kein Wechsel gemessen")
    return ("<p class=muted>Die Idee: ein schnelles Modell fängt jede Aufgabe an und gibt nur ab, wenn es selbst unsicher ist. "
            "Welche Paare schaffen so fast alles? <span class='pill warn'>berechnet aus einzelnen Tests, nicht gemessen</span></p>"
            + beste_html(r["beste"]) + pareto_bilder(r["paare"]) + matrix_html(r["matrix"], r["empfehlung"])
            + "<h3>Zum Vergleich: Teams, die wirklich zusammen getestet wurden</h3>" + routen_html(r["routen"])
            + (f"<p class='klein muted'>{r['vor_fix']} Tests vor dem 8.12. zählen hier nicht: damals bekam das erste Modell "
               "jede Aufgabe, egal welcher Art. Unten bei allen Tests stehen sie als „alter Verteiler“.</p>"
               if r["vor_fix"] else "")
            + "<details><summary>So wird gerechnet</summary><p class=klein>Wo beide Modelle dieselbe Aufgabe gelöst haben: will "
            "das erste sie behalten, zählt sein Ergebnis; will es abgeben, zählt das Ergebnis des zweiten. Die Zeit ist die des "
            f"ersten, bei einer Abgabe dazu der Wechsel ({e(kosten)}) und die Zeit des zweiten. Was die Rechnung nicht weiß: "
            "im echten Team liest das zweite Modell, was das erste schon getan hat; hier fängt es neu an. Ein Paar mit Claude "
            f"gibt Aufgaben aus dem Haus ins Netz und steht nur vorn, wenn kein Paar der Box {pz(kb.ZIEL)} schafft. Die Reihenfolge: "
            f"mindestens {pz(kb.ZIEL)} der Punkte, dann am seltensten abgegeben, dann am schnellsten.</p></details>")


# --- 3. per kind --------------------------------------------------------------------

def je_art_html(arten: list[dict]) -> str:
    if not arten:
        return "<p class='klein muted'>Noch keine Aufgabenart bekannt: die vergibt der Verteiler erst in den Tests mit zwei Modellen.</p>"
    def zelle(x):
        b = x["best"]
        if not b:
            return f"<td class=muted>noch zu wenige Aufgaben ({x['aufgaben']})</td>"
        return (f"<td><b>{e(kurz(b['a']))}</b>{', bei Bedarf ' + e(kurz(b['b'])) if b['b'] else ' allein'}<br><span class=muted>"
                f"{pz(b['punkte'])} der Punkte · {pz(b['wechsel'])} abgegeben · {zeit(b['minuten'])} · {b['n']} von {x['aufgaben']} Aufg.</span></td>")
    zeilen = "".join(f"<tr><th>{e(x['name'])}</th>{zelle(x)}</tr>" for x in arten)
    return ("<p class=muted>Der Verteiler der Box sortiert jede Aufgabe in eine Art. Hier steht, welches Modell bei welcher Art "
            "am besten anfängt und wer ihm hilft. Diese Seite entscheidet nichts, sie zeigt nur, was die Tests sagen.</p>"
            "<div class='mx art card'><table><tr><th>Art</th><th>fängt an, bei Bedarf hilft (berechnet)</th></tr>" + zeilen
            + f"</table></div><p class='klein muted'>Ein Gewinner erst ab {kb.MIN_AUFGABEN} Aufgaben einer Art. Sonst gilt "
            "dieselbe Reihenfolge wie oben.</p>")


def teile(laeufe: list[dict], suite: str = "") -> str:
    """the three parts for the overview"""
    r = kb.auswerten(laeufe, suite)
    return (STIL + "<h2 id=kalibrierung>Merkt ein Modell, wann es Hilfe braucht?</h2><p class=muted>Die Box soll eine Aufgabe "
            "zuerst einem schnellen Modell geben, das sie nur abgibt, wenn es unsicher ist. Darum fragen wir jedes Modell nach "
            "jeder Aufgabe, wie sicher es ist und ob es sie lieber abgeben würde; seine Punkte ändert das nicht.</p>"
            + kalibrierung_html(r["kalibrierung"])
            + "<h2 id=kombination>Welches Paar schafft fast alles?</h2>" + kombination_html(r)
            + "<h2 id=je-art>Welches Modell für welche Art Aufgabe?</h2>" + je_art_html(r["je_art"]))
