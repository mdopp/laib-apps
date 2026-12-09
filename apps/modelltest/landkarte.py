"""„Router-Landkarte“ (owner 2026-12-09): which model can start and ask for help, in one picture. Up: points alone;
right: hands a card on although its answer was right (an unnecessary switch); colour, green to red: keeps a wrong
answer without a word; size: the median time per answer. Claude is no bubble but a dashed line, the ceiling to
compare with. Every percent axis runs 0 to 100, never cropped. Inline SVG, gestaltung's tokens only (the colour scale
mixes --ok, --warn and --bad), labels placed so they never overlap."""
import math

from seite import e, zahl

B, H = 360, 410                     # the viewBox
L, R, OBEN, U = 34, 8, 12, 92          # margins: left (y labels), right, top, bottom (x labels, title, legend)
PB, PH = B - L - R, H - OBEN - U       # the plane
ROT_AB = 0.55                       # „behält Falsches“ from here on is fully red
ZEILE, ZEICHEN = 12.5, 5.3         # a label line's height and a character's width (font 10.5 in the viewBox), estimated


def px(x: float) -> float:
    return L + x / 100 * PB


def py(y: float) -> float:
    return OBEN + (1 - y / 100) * PH


def farbe(v: float | None) -> str:
    """green (--ok) over amber (--warn) to red (--bad) for 0 … ROT_AB and more; a neutral grey without a value"""
    if v is None:
        return "var(--faint)"
    t = min(max(v / ROT_AB, 0.0), 1.0)
    if t <= 0.5:
        return f"color-mix(in srgb, var(--warn) {t * 200:.0f}%, var(--ok))"
    return f"color-mix(in srgb, var(--bad) {(t - 0.5) * 200:.0f}%, var(--warn))"


def _achsen() -> list[str]:
    out = []
    for v in (0, 25, 50, 75, 100):
        out.append(f"<line class=ax x1='{px(v):.1f}' x2='{px(v):.1f}' y1='{OBEN}' y2='{OBEN + PH}'/>"
                   f"<text x='{px(v):.1f}' y='{OBEN + PH + 11}' text-anchor=middle>{v}</text>"
                   f"<line class=ax x1='{L}' x2='{L + PB}' y1='{py(v):.1f}' y2='{py(v):.1f}'/>")
    out.append(f"<text x='{L + PB / 2}' y='{OBEN + PH + 25}' text-anchor=middle>gibt ab, obwohl die Lösung stimmte (% der Karten) →</text>"
               f"<text x='10' y='{OBEN + PH / 2}' text-anchor=middle transform='rotate(-90 10 {OBEN + PH / 2})'>Punkte allein, %</text>"
               f"<rect class=ideal x='{px(0):.1f}' y='{py(100):.1f}' width='{px(15) - px(0):.1f}' height='{py(90) - py(100):.1f}' rx='3'/>"
               f"<text class=idealt x='{px(0) + 4:.1f}' y='{py(100) + 11:.1f}'>ideal</text>")
    return out


def _y_zahlen() -> list[str]:
    """the y axis' numbers, drawn last with a halo: a bubble at the left edge must not hide them"""
    return [f"<text class=yt x='{L - 4}' y='{py(v) + 3:.1f}' text-anchor=end>{v}</text>" for v in (0, 25, 50, 75, 100)]


def _legende() -> str:
    y = OBEN + PH + 40
    teile = [f"<text x='{L}' y='{y}'>Farbe: behält Falsches, ohne etwas zu sagen (% der Karten)</text>"]
    for i, v in enumerate((0, 11, 22, 33, 44, 55)):
        x = L + i * 50
        teile.append(f"<rect x='{x}' y='{y + 6}' width='44' height='10' rx='2' style='fill:{farbe(v / 100)}'/>"
                     f"<text x='{x + 22}' y='{y + 27}' text-anchor=middle>{v}{'+' if v == 55 else ''}</text>")
    return "".join(teile)


# --- labels that never overlap ---------------------------------------------------------

def _frei(box: tuple, belegt: list[tuple]) -> bool:
    x, y, w, h = box
    if x < L + 1 or x + w > B - R or y < OBEN or y + h > OBEN + PH:
        return False
    return all(x + w <= bx or bx + bw <= x or y + h <= by or by + bh <= y for bx, by, bw, bh in belegt)


def spalte(bl: list[dict], belegt: list[tuple]) -> list[tuple]:
    """the labels' boxes: one column right of every bubble, in the bubbles' order from top to bottom (so no two
    leader lines cross), each as near its bubble's height as the one above allows, all inside the plane and below
    what is already placed at the top (Claude's words)"""
    if not bl:
        return []
    w = max(_breite(b["zeilen"]) for b in bl)
    x = min(max(b["cx"] + b["r"] for b in bl) + 8, B - R - w)
    h = ZEILE * 2 + 2
    oben = max([OBEN] + [by + bh for bx, by, bw, bh in belegt if bx + bw > x and by < OBEN + PH / 3])
    ys, frei = [], oben
    for b in bl:
        y = max(frei, b["cy"] - h / 2)
        ys.append(y)
        frei = y + h
    ueber = ys[-1] + h - (OBEN + PH)          # past the bottom: push the column up as far as it must go
    if ueber > 0:
        ys = [max(oben, y - ueber) for y in ys]
    return [(x, y, w, h) for y in ys]


def _breite(zeilen: list[str]) -> float:
    return max(len(z) for z in zeilen) * ZEICHEN + 4


# --- the parts ---------------------------------------------------------------------------

def _ohne_allein(name: str) -> str:
    """every bubble and line here is a model alone or a router: „· allein“ says nothing"""
    return name.removesuffix(" · allein")


def _claude(ks: list[dict], belegt: list[tuple]) -> list[str]:
    """a dashed line per Claude model at its points alone, its words right-aligned above or below it"""
    out = []
    for k in sorted((k for k in ks if k["claude"] and k["punkte"] is not None), key=lambda k: -k["punkte"]):
        y = py(k["punkte"] * 100)
        text = f"{_ohne_allein(k['name'])} allein: {round(k['punkte'] * 100)} %"
        w = _breite([text])
        box = next((b for b in ((B - R - w, y - ZEILE - 2, w, ZEILE), (B - R - w, y + 2, w, ZEILE)) if _frei(b, belegt)),
                   (B - R - w, y - ZEILE - 2, w, ZEILE))
        belegt.append(box)
        out.append(f"<line class=claude x1='{L}' x2='{L + PB}' y1='{y:.1f}' y2='{y:.1f}'/>"
                   f"<text class=cl x='{B - R}' y='{box[1] + ZEILE - 3:.1f}' text-anchor=end>{e(text)}</text>")
    return out


def _blase(k: dict, langsam: float) -> dict:
    d = k["dauer_s"]
    zeilen = [f"{_ohne_allein(k['name'])} ({k['n']} Aufg.)",
              f"{round(k['punkte'] * 100)} % · behält Falsches {round(k['verpasst'] * 100)} % · {zahl(d / 60 if d else None, 1)} min"]
    return {"cx": px(k["verschwendet"] * 100), "cy": py(k["punkte"] * 100), "zeilen": zeilen, "farbe": farbe(k["verpasst"]),
            "r": 4 + 11 * math.sqrt(d / langsam) if d and langsam else 5.0, "k": k}


def _blasen(ks: list[dict], belegt: list[tuple]) -> list[str]:
    eigene = [k for k in ks if not k["claude"] and k["punkte"] is not None]
    langsam = max((k["dauer_s"] or 0 for k in eigene), default=0)
    bl = [_blase(k, langsam) for k in eigene]
    belegt += [(b["cx"] - b["r"], b["cy"] - b["r"], 2 * b["r"], 2 * b["r"]) for b in bl]   # labels keep off the bubbles
    kreise, texte = [], []
    for b in sorted(bl, key=lambda b: -b["r"]):
        k = b["k"]
        kreise.append(f"<circle class=lk cx='{b['cx']:.1f}' cy='{b['cy']:.1f}' r='{b['r']:.1f}' style='fill:{b['farbe']}'><title>"
                      f"{e(k['name'])}: {round(k['punkte'] * 100)} % allein, gibt Richtiges ab {round(k['verschwendet'] * 100)} %, "
                      f"behält Falsches {round(k['verpasst'] * 100)} %, {k['n']} Karten</title></circle>")
    bl.sort(key=lambda b: b["cy"])
    for b, (x, y, w, h) in zip(bl, spalte(bl, belegt), strict=True):
        belegt.append((x, y, w, h))
        if x - (b["cx"] + b["r"]) > 10 or not y <= b["cy"] <= y + h:   # away from its bubble: a thin line says whose
            texte.append(f"<line class=leit x1='{b['cx'] + b['r']:.1f}' y1='{b['cy']:.1f}' x2='{x:.1f}' y2='{y + h / 2:.1f}'/>")
        texte.append(f"<text class=pl x='{x + 2:.1f}' y='{y + ZEILE - 2:.1f}'><tspan font-weight='600'>{e(b['zeilen'][0])}</tspan>"
                     f"<tspan x='{x + 2:.1f}' dy='{ZEILE:.1f}'>{e(b['zeilen'][1])}</tspan></text>")
    return kreise + texte


STIL = """<style>
.lkarte text{fill:var(--muted);font-size:10px}.lkarte .pl,.lkarte .cl{font-size:10.5px}
.lkarte .yt{paint-order:stroke;stroke:var(--card);stroke-width:3px}.lkarte .pl{fill:var(--ink)}.lkarte .cl{fill:var(--muted)}
.lkarte .lk{stroke:var(--ink);stroke-width:.8;fill-opacity:.85}.lkarte .claude{stroke:var(--muted);stroke-dasharray:5 4;stroke-width:1}
.lkarte .leit{stroke:var(--faint);stroke-width:.6}
</style>"""


def bild(ks: list[dict]) -> str:
    belegt: list[tuple] = [(px(0), py(100), px(15) - px(0), py(90) - py(100))]   # the ideal corner keeps its word
    teile = _achsen() + _claude(ks, belegt) + _blasen(ks, belegt) + _y_zahlen() + [_legende()]
    return (STIL + "<figure class=chart><figcaption>Router-Landkarte: wer anfangen und um Hilfe fragen kann</figcaption>"
            f"<svg class='sv lkarte' viewBox='0 0 {B} {H}' role=img aria-label='Router-Landkarte'>{''.join(teile)}</svg>"
            "<p class='klein muted'>Oben: viele Punkte allein. Rechts: gibt oft ab, obwohl seine Lösung stimmte (ein unnötiger "
            "Wechsel). Grün bis Rot: wie oft es eine falsche Lösung behält, ohne etwas zu sagen. Je größer der Kreis, desto "
            "länger braucht es je Antwort (Median). Gestrichelt: Claude allein, zum Vergleich. Ideal ist oben links und grün. "
            "Ein Modell steht einmal je Bedingung: „· Router“ als erste Stufe einer Route, dazu die Denkstufe.</p></figure>")
