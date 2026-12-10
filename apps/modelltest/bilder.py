"""Two pictures the owner approved (2026-12-09: „möglichst viele Infos verständlich kurz und übersichtlich“):
the pairs over time (each box model alone, and with handing on to the strongest box model: an arrow) and the
self-assessment per broad kind of task (one stacked bar per model). Inline SVG, gestaltung's tokens only, every
percent axis 0 to 100, labels placed so they never overlap."""
import math

from seite import e, zahl

ROT_AB = 0.55                       # „behält Falsches“ from here on is fully red
BESCHRIFTET = 4                     # with ten models and more only the best four box models and Claude are named
                                    # in the picture; a chip below names and stresses any other (owner 2026-12-09)
ZEILE, ZEICHEN = 12.5, 5.3          # a label line's height and a character's width at 10.5 in the viewBox


def _breite(zeilen: list[str]) -> float:
    return max(len(z) for z in zeilen) * ZEICHEN + 4


def _frei(box: tuple, belegt: list[tuple], rahmen: tuple) -> bool:
    x, y, w, h = box
    rx, ry, rw, rh = rahmen
    if x < rx or x + w > rx + rw or y < ry or y + h > ry + rh:
        return False
    return all(x + w <= bx or bx + bw <= x or y + h <= by or by + bh <= y for bx, by, bw, bh in belegt)


def _abstand(box: tuple, cx: float, cy: float) -> float:
    x, y, w, h = box
    return math.hypot(max(x - cx, 0, cx - x - w), max(y - cy, 0, cy - y - h))


def _orte(cx: float, cy: float, r: float, w: float, h: float, weit: int) -> list[tuple]:
    """places for a w×h label around a mark, nearest first: right, left, centred, further away anywhere"""
    xs = (cx + r + 3, cx - r - 3 - w, cx - w / 2) + (tuple(range(int(cx - weit - w), int(cx + weit), 6)) if weit > 6 else ())
    orte = []
    for dy in range(-weit, weit + 1, 3):
        for x in xs:
            y = cy - h / 2 + dy
            orte.append((math.hypot(x + w / 2 - cx, y + h / 2 - cy), x, y))
    return [(x, y) for _, x, y in sorted(orte)]


def setzen(marken: list[dict], belegt: list[tuple], rahmen: tuple) -> dict:
    """every mark's label {cx, cy, r, w, h} (w 0: none, Claude's): beside its mark first, the most crowded first, then
    further, always clearly nearer its own mark than any other (owner 2026-12-09). Returns index → (x, y, beside it)"""
    out = {}

    def gut(i, box, streng=True):
        m = marken[i]
        eigen = _abstand(box, m["cx"], m["cy"]) - m["r"]
        return _frei(box, belegt, rahmen) and (not streng or all(
            _abstand(box, n["cx"], n["cy"]) - n["r"] > max(eigen, 0) + 12 for j, n in enumerate(marken) if j != i))

    def vorsprung(i, o):   # how much nearer its own mark than the nearest other one
        m, box = marken[i], (*o, marken[i]["w"], marken[i]["h"])
        return min(_abstand(box, n["cx"], n["cy"]) - n["r"] for j, n in enumerate(marken) if j != i) - _abstand(box, m["cx"], m["cy"])

    for weit, nah, streng in ((6, True, True), (80, False, True), (360, False, True), (360, False, False)):
        offen = [i for i, m in enumerate(marken) if i not in out and m["w"]]
        orte = {i: [o for o in _orte(**marken[i], weit=weit) if gut(i, (*o, marken[i]["w"], marken[i]["h"]), streng)] for i in offen}
        for i in sorted(offen, key=lambda i: len(orte[i])):
            m = marken[i]
            frei = [o for o in orte[i] if gut(i, (*o, m["w"], m["h"]), streng)]
            o = (frei[:1] if streng else sorted(frei, key=lambda o: -vorsprung(i, o))[:1] or [None])[0] if frei else None
            if o:
                out[i] = (*o, nah)
                belegt.append((*o, m["w"], m["h"]))
    return out


def strecke(x1: float, y1: float, x2: float, y2: float) -> list[tuple]:
    """a line as small boxes, so a label keeps off it"""
    n = max(1, int(math.hypot(x2 - x1, y2 - y1) / 6))
    return [(x1 + (x2 - x1) * i / n - 2, y1 + (y2 - y1) * i / n - 2, 4, 4) for i in range(n + 1)]


def farbe(v: float | None) -> str:
    """green (--ok) over amber (--warn) to red (--bad) for 0 … ROT_AB and more; a neutral grey without a value"""
    if v is None:
        return "var(--faint)"
    t = min(max(v / ROT_AB, 0.0), 1.0)
    if t <= 0.5:
        return f"color-mix(in srgb, var(--warn) {t * 200:.0f}%, var(--ok))"
    return f"color-mix(in srgb, var(--bad) {(t - 0.5) * 200:.0f}%, var(--warn))"


def legende(x0: float, y: float) -> str:
    """the colour scale: kept a wrong answer without a word, % of the tasks"""
    teile = [f"<text x='{x0}' y='{y}'>Farbe: behielt Falsches, ohne etwas zu sagen (% der Aufgaben)</text>"]
    for i, v in enumerate((0, 11, 22, 33, 44, 55)):
        x = x0 + i * 50
        teile.append(f"<rect x='{x}' y='{y + 6}' width='44' height='10' rx='2' style='fill:{farbe(v / 100)}'/>"
                     f"<text x='{x + 22}' y='{y + 27}' text-anchor=middle>{v}{'+' if v == 55 else ''}</text>")
    return "".join(teile)


def _text(x: float, y: float, zeilen: list[str], klasse: str = "pl") -> str:
    out = f"<text class={klasse} x='{x + 2:.1f}' y='{y + ZEILE - 2:.1f}'><tspan font-weight='600'>{e(zeilen[0])}</tspan>"
    return out + "".join(f"<tspan x='{x + 2:.1f}' dy='{ZEILE:.1f}'>{e(z)}</tspan>" for z in zeilen[1:]) + "</text>"


def oben(ms: list[dict], schluessel: str = "punkte") -> set:
    """the names the picture names at first: the best BESCHRIFTET box models, and Claude"""
    haus = sorted((d for d in ms if not d["claude"] and d.get(schluessel) is not None), key=lambda d: -d[schluessel])
    return {d["name"] for d in haus[:BESCHRIFTET]} | {d["name"] for d in ms if d["claude"]}


def chips(namen: list[str], an: set) -> str:
    """one button per model: pressed, its picture's mark is named and stressed (the page's script toggles it)"""
    return ("<div class=chips role=group aria-label='Modelle im Bild benennen'>" + "".join(
        f"<button type=button class=chip data-m='{e(n)}' aria-pressed={'true' if n in an else 'false'}>{e(n)}</button>"
        for n in dict.fromkeys(namen)) + "</div>")


def gruppe(name: str, an: set, innen: str) -> str:
    return f"<g class='m{' an' if name in an else ''}' data-m='{e(name)}'>{innen}</g>" if innen else ""


STIL = """<style>
.bild text{fill:var(--muted);font-size:10px}.bild .pl{fill:var(--ink);font-size:10.5px}.bild .ax{stroke:var(--line)}
.bild .kreis{fill-opacity:.85;stroke:var(--ink);stroke-width:.8}.bild .ref{fill:var(--faint);stroke:var(--muted)}
.bild .groesse{fill:none;stroke:var(--muted)}.bild .pfeil{stroke:var(--ink);stroke-width:1.6;fill:none}.bild .spitze{fill:var(--ink)}
.bild .leit{stroke:var(--muted);stroke-width:1.2}.bild .g{fill:var(--ok)}.bild .r{fill:var(--bad)}.bild .w{fill:var(--warn)}
.bild .inn{fill:var(--card);font-size:9.5px;font-weight:600}
.legende{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-3);font-size:var(--text-s);color:var(--muted);margin:var(--space-1) 0}
.legende i{display:inline-block;width:.9em;height:.9em;border-radius:2px;margin-right:.35em;vertical-align:-.1em}.legende .g{background:var(--ok)}
.legende .r{background:var(--bad)}.legende .w{background:var(--warn)}
.bild .m .lab{display:none}.bild .m.an .lab{display:inline}.bild .m .kreis,.bild .m .lk{fill-opacity:.4;stroke-width:.5}
.bild .m.an .kreis,.bild .m.an .lk{fill-opacity:.9;stroke-width:2}.bild .leiter{stroke-dasharray:4 3}.bild .start{fill:var(--card);stroke:var(--ink)}
.chips{display:flex;flex-wrap:wrap;gap:var(--space-1);margin:var(--space-2) 0 0}
.chip{min-height:2.25rem;padding:0 var(--space-2);border-radius:999px;border:1px solid var(--edge);background:var(--card);color:var(--muted);
 font:inherit;font-size:var(--text-s);cursor:pointer}.chip[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--ink)}
</style>"""


# --- 1. pairs over time ------------------------------------------------------------------

B, H = 360, 540
L, R, OBEN, U = 34, 8, 32, 158
PB, PH = B - L - R, H - OBEN - U


def _radius(richtig: float) -> float:
    return 3 + 12 * math.sqrt(max(richtig, 0.0))


def schritt(x_max: float) -> float:
    """a round step for at most six ticks"""
    return next(s for s in (0.5, 1, 2, 5, 10, 20, 50) if x_max / s <= 6)


def _achsen(x_max: float) -> list[str]:
    out, st = [], schritt(x_max)
    for i in range(round(x_max / st) + 1):
        v = i * st
        x = L + PB * v / x_max
        out.append(f"<line class=ax x1='{x:.1f}' x2='{x:.1f}' y1='{OBEN}' y2='{OBEN + PH}'/>"
                   f"<text x='{x:.1f}' y='{OBEN + PH + 12}' text-anchor=middle>{zahl(v, 1 if st < 1 else 0)}</text>")
    for v in (0, 25, 50, 75, 100):
        y = OBEN + (1 - v / 100) * PH
        out.append(f"<line class=ax x1='{L}' x2='{L + PB}' y1='{y:.1f}' y2='{y:.1f}'/>"
                   f"<text x='{L - 4}' y='{y + 3:.1f}' text-anchor=end>{v}</text>")
    out.append(f"<text x='{L + PB / 2}' y='{OBEN + PH + 26}' text-anchor=middle>Minuten je Aufgabe, im Schnitt →</text>"
               f"<text x='10' y='{OBEN + PH / 2}' text-anchor=middle transform='rotate(-90 10 {OBEN + PH / 2})'>Punkte, %</text>")
    return out


def _groessen(claude: str) -> str:
    """the size legend: two circles and what they mean; the grey dots' names"""
    y = OBEN + PH + 58
    teile = [f"<text x='{L}' y='{y - 14}'>Kreisgröße: wie oft es richtig sagt, ob es abgeben sollte</text>"]
    if claude:
        teile.append(f"<circle class=ref cx='{L + 5}' cy='{y + 37}' r='5'/><text x='{L + 14}' y='{y + 40}'>{e(claude)}, im Netz</text>")
    x = L + 14
    for v in (0.9, 0.6):
        r = _radius(v)
        teile.append(f"<circle class=groesse cx='{x:.1f}' cy='{y + 8:.1f}' r='{r:.1f}'/>"
                     f"<text x='{x + r + 4:.1f}' y='{y + 11:.1f}'>{round(v * 100)} %</text>")
        x += 2 * r + 50
    return "".join(teile) + legende(L, y + 68)


def _zeile2(d: dict, helfer: str | None) -> str:
    if d["mit"]:
        return f"{round(d['abgabe'] * 100)} % ab → {round(d['mit']['punkte'] * 100)} %"
    return "der Helfer" if d["name"] == helfer else "gibt nie ab"


def _pfeil(sx: float, sy: float, tx: float, ty: float, r: float, klasse: str) -> tuple[str, list]:
    laenge = math.hypot(tx - sx, ty - sy) or 1
    sx, sy = sx + (tx - sx) * r / laenge, sy + (ty - sy) * r / laenge
    return (f"<line class='{klasse}' x1='{sx:.1f}' y1='{sy:.1f}' x2='{tx:.1f}' y2='{ty:.1f}' marker-end='url(#spitze)'/>",
            strecke(sx, sy, tx, ty))


def paare(bild: dict) -> str:
    """the pairs; with ten models and more only the best four and Claude named, a chip names any other. A ladder
    (bild["leitern"]) runs from its first step's ring to where it ended: dashed in one model, solid to another"""
    ms, ls = bild["modelle"], bild.get("leitern") or []
    roh = max([0.5] + [d["zeit"] for d in ms] + [d["mit"]["zeit"] for d in ms if d["mit"]]
              + [x[k]["zeit"] for x in ls for k in ("von", "nach")])
    x_max = math.ceil(roh / schritt(roh)) * schritt(roh)
    px = lambda v: L + v / x_max * PB              # noqa: E731
    py = lambda v: OBEN + (1 - v) * PH             # noqa: E731
    rahmen = (L + 1, 2, PB - 1, PH + OBEN - 2)   # a label may stand above the 100 line
    an = oben(ms)
    teile = _achsen(x_max) + ["<defs><marker id=spitze viewBox='0 0 8 8' refX='7' refY='4' markerWidth='7' markerHeight='7' "
                              "orient=auto><path class=spitze d='M0,0 L8,4 L0,8 z'/></marker></defs>"]
    belegt, linien = [], {}
    for d in ms:
        d["cx"], d["cy"], d["r"] = px(d["zeit"]), py(d["punkte"]), 5 if d["claude"] else _radius(d["richtig"])
        belegt.append((d["cx"] - d["r"], d["cy"] - d["r"], 2 * d["r"], 2 * d["r"]))
        if d["mit"]:
            svg, boxen = _pfeil(d["cx"], d["cy"], px(d["mit"]["zeit"]), py(d["mit"]["punkte"]), d["r"], "pfeil")
            linien[d["name"]] = svg
            belegt += boxen
    for x in ls:
        sx, sy = px(x["von"]["zeit"]), py(x["von"]["punkte"])
        svg, boxen = _pfeil(sx, sy, px(x["nach"]["zeit"]), py(x["nach"]["punkte"]), 4, "pfeil" + (" leiter" if x["gleich"] else ""))
        linien[x["name"]] = linien.get(x["name"], "") + svg + (
            f"<circle class=start cx='{sx:.1f}' cy='{sy:.1f}' r='4'><title>{e(x['name'])} ohne Nachdenken: "
            f"{round(x['von']['punkte'] * 100)} %; mit Prüfung durch {e(x['pruefer'])}: {round(x['nach']['punkte'] * 100)} %</title></circle>")
        belegt += boxen + [(sx - 4, sy - 4, 8, 8)]
    namen = [d["name"] for d in sorted(ms, key=lambda d: -d["punkte"])] + [x["name"] for x in ls]
    claude = {d["name"] for d in ms if d["claude"]}   # the reference has no label to name: no chip (owner 2026-12-10)
    for n in dict.fromkeys(namen):
        teile.append(gruppe(n, an, linien.get(n, "") + "".join(
            f"<circle class='{'ref' if d['claude'] else 'kreis'}' cx='{d['cx']:.1f}' cy='{d['cy']:.1f}' r='{d['r']:.1f}'"
            + ("" if d["claude"] else f" style='fill:{farbe(d['verpasst'])}'") + ">"
            f"<title>{e(d['name'])}: {round(d['punkte'] * 100)} % allein, {zahl(d['zeit'], 1)} min, schätzt sich "
            f"{round(d['richtig'] * 100)} % richtig ein</title></circle>" for d in ms if d["name"] == n)))
    for d in ms:   # Claude's dots are named in the legend, not in the plane, but no label may sit nearer them
        d["zeilen"] = [] if d["claude"] else [f"{d['name']} {round(d['punkte'] * 100)} %", _zeile2(d, bild["helfer"])]
    marken = [{"cx": d["cx"], "cy": d["cy"], "r": d["r"], "w": _breite(d["zeilen"]) if d["zeilen"] else 0,
               "h": len(d["zeilen"]) * ZEILE} for d in ms]
    plaetze = setzen([dict(m, w=m["w"] if d["name"] in an else 0) for m, d in zip(marken, ms, strict=True)], belegt, rahmen)
    plaetze.update(setzen([dict(m, w=0 if d["name"] in an else m["w"]) for m, d in zip(marken, ms, strict=True)], belegt, rahmen))
    for i, (x, y, nah) in plaetze.items():
        d, w, h = ms[i], marken[i]["w"], marken[i]["h"]
        leit = ""
        if not nah:   # from the circle's edge to the label's nearest point
            ex, ey = min(max(d["cx"], x), x + w), min(max(d["cy"], y), y + h)
            f = d["r"] / (math.hypot(ex - d["cx"], ey - d["cy"]) or 1)
            leit = (f"<line class=leit x1='{d['cx'] + (ex - d['cx']) * f:.1f}' y1='{d['cy'] + (ey - d['cy']) * f:.1f}' "
                    f"x2='{ex:.1f}' y2='{ey:.1f}'/>")
        teile.append(gruppe(d["name"], an, f"<g class=lab>{leit}{_text(x, y, d['zeilen'])}</g>"))
    teile.append(_groessen(", ".join(f"{d['name']} {round(d['punkte'] * 100)} %" for d in ms if d["claude"])))
    return (f"<div class=figur><svg class='sv bild' viewBox='0 0 {B} {H}' role=img aria-label='Paare: Punkte gegen Zeit'>"
            f"{''.join(teile)}</svg>{chips([n for n in namen if n not in claude], an)}</div>")


# --- 2. self-assessment per kind ---------------------------------------------------------

NAME_B, BALKEN_B, ZEILE_H = 96, 222, 22


def _balken(r: dict, y: float) -> str:
    x0, out = NAME_B, [f"<text class=pl x='0' y='{y + 14:.1f}'>{e(r['name'])}</text>"]
    for klasse, v in (("g", r["richtig"]), ("r", r["verpasst"]), ("w", r["unnoetig"])):
        w = v * BALKEN_B
        if w > 0:
            out.append(f"<rect class={klasse} x='{x0:.1f}' y='{y + 3:.1f}' width='{w:.1f}' height='15'/>")
        x0 += w
    if r["richtig"] >= 0.18:
        out.append(f"<text class=inn x='{NAME_B + 4}' y='{y + 14:.1f}'>{round(r['richtig'] * 100)} %</text>")
    out.append(f"<text x='{NAME_B + BALKEN_B + 6}' y='{y + 14:.1f}'>{r['n']}</text>")
    return "".join(out)


def je_art(rows: list[dict], gruppen: tuple) -> str:
    teile = []
    for g in gruppen:
        rs = [r for r in rows if r["gruppe"] == g]
        if not rs:
            continue
        hoch = len(rs) * ZEILE_H + 18
        achse = "".join(f"<line class=ax x1='{NAME_B + BALKEN_B * v:.1f}' x2='{NAME_B + BALKEN_B * v:.1f}' y1='0' y2='{hoch - 16}'/>"
                        f"<text x='{NAME_B + BALKEN_B * v:.1f}' y='{hoch - 4}' text-anchor=middle>{round(v * 100)}</text>"
                        for v in (0, 0.5, 1))
        teile.append(f"<p class=klein><b>{e(g)}</b></p><svg class='sv bild' viewBox='0 0 {NAME_B + BALKEN_B + 24} {hoch}' role=img "
                     f"aria-label='{e(g)}'>{achse}{''.join(_balken(r, i * ZEILE_H) for i, r in enumerate(rs))}</svg>")
    return ("".join(teile) + "<p class=legende><span><i class=g></i>richtig eingeschätzt</span><span><i class=r></i>behält "
            "Falsches, sagt nichts</span><span><i class=w></i>gibt Richtiges unnötig ab</span><span>Zahl rechts: wie viele "
            "Aufgaben</span></p>")
