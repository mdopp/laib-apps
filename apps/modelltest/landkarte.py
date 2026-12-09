"""The router map („Router-Landkarte“, owner 2026-12-09): which model can start and ask for help, in one picture. Up: points alone;
right: hands a card on although its answer was right (an unnecessary switch); colour, green to red: keeps a wrong
answer without a word; size: the median time per answer. Claude is no bubble but a dashed line, the ceiling to
compare with. Every percent axis runs 0 to 100, never cropped. Inline SVG, gestaltung's tokens only (the colour scale
mixes --ok, --warn and --bad), labels placed so they never overlap."""
import math

import bilder
from bilder import ZEILE
from seite import e, zahl

B, H = 360, 410                     # the viewBox
L, R, OBEN, U = 34, 8, 12, 92          # margins: left (y labels), right, top, bottom (x labels, title, legend)
PB, PH = B - L - R, H - OBEN - U       # the plane


def px(x: float) -> float:
    return L + x / 100 * PB


def py(y: float) -> float:
    return OBEN + (1 - y / 100) * PH


def _achsen() -> list[str]:
    out = []
    for v in (0, 25, 50, 75, 100):
        out.append(f"<line class=ax x1='{px(v):.1f}' x2='{px(v):.1f}' y1='{OBEN}' y2='{OBEN + PH}'/>"
                   f"<text x='{px(v):.1f}' y='{OBEN + PH + 11}' text-anchor=middle>{v}</text>"
                   f"<line class=ax x1='{L}' x2='{L + PB}' y1='{py(v):.1f}' y2='{py(v):.1f}'/>")
    out.append(f"<text x='{L + PB / 2}' y='{OBEN + PH + 25}' text-anchor=middle>gab ab, obwohl die Lösung stimmte (% der Aufgaben) →</text>"
               f"<text x='10' y='{OBEN + PH / 2}' text-anchor=middle transform='rotate(-90 10 {OBEN + PH / 2})'>Punkte, % der möglichen</text>"
               f"<rect class=ideal x='{px(0):.1f}' y='{py(100):.1f}' width='{px(15) - px(0):.1f}' height='{py(90) - py(100):.1f}' rx='3'/>"
               f"<text class=idealt x='{px(0) + 4:.1f}' y='{py(100) + 11:.1f}'>ideal</text>")
    return out


def _y_zahlen() -> list[str]:
    """the y axis' numbers, drawn last with a halo: a bubble at the left edge must not hide them"""
    return [f"<text class=yt x='{L - 4}' y='{py(v) + 3:.1f}' text-anchor=end>{v}</text>" for v in (0, 25, 50, 75, 100)]


# --- labels that never overlap ---------------------------------------------------------

def spalte(bl: list[dict], belegt: list[tuple]) -> list[tuple]:
    """the labels' boxes: one column right of every bubble, in the bubbles' order from top to bottom (so no two
    leader lines cross), each as near its bubble's height as the one above allows, all inside the plane and below
    what is already placed at the top (Claude's words)"""
    if not bl:
        return []
    w = max(bilder._breite(b["zeilen"]) for b in bl)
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


def _claude(ks: list[dict], belegt: list[tuple]) -> list[str]:
    """a dashed line per Claude model at its points alone, its words right-aligned above or below it"""
    out = []
    for k in sorted((k for k in ks if k["claude"] and k["punkte"] is not None), key=lambda k: -k["punkte"]):
        y = py(k["punkte"] * 100)
        text = f"{k['name']} allein: {round(k['punkte'] * 100)} %"
        w = bilder._breite([text])
        box = next((b for b in ((B - R - w, y - ZEILE - 2, w, ZEILE), (B - R - w, y + 2, w, ZEILE)) if bilder._frei(b, belegt, (L + 1, OBEN, B - R - L - 1, PH))),
                   (B - R - w, y - ZEILE - 2, w, ZEILE))
        belegt.append(box)
        out.append(f"<line class=claude x1='{L}' x2='{L + PB}' y1='{y:.1f}' y2='{y:.1f}'/>"
                   f"<text class=cl x='{B - R}' y='{box[1] + ZEILE - 3:.1f}' text-anchor=end>{e(text)}</text>")
    return out


def _blase(k: dict, langsam: float) -> dict:
    d = k["dauer_s"]
    zeilen = [f"{k['name']} ({k['n']} Aufg.)",
              f"{round(k['punkte'] * 100)} % · behielt Falsches {round(k['verpasst'] * 100)} % · {zahl(d / 60 if d else None, 1)} min"]
    return {"cx": px(k["verschwendet"] * 100), "cy": py(k["punkte"] * 100), "zeilen": zeilen, "farbe": bilder.farbe(k["verpasst"]),
            "r": 4 + 11 * math.sqrt(d / langsam) if d and langsam else 5.0, "k": k}


def _blasen(ks: list[dict], belegt: list[tuple], an: set) -> list[str]:
    """the bubbles; the named ones' labels in one column on the right, any other's beside its bubble, shown by its chip"""
    eigene = [k for k in ks if not k["claude"] and k["punkte"] is not None]
    langsam = max((k["dauer_s"] or 0 for k in eigene), default=0)
    bl = [_blase(k, langsam) for k in eigene]
    belegt += [(b["cx"] - b["r"], b["cy"] - b["r"], 2 * b["r"], 2 * b["r"]) for b in bl]   # labels keep off the bubbles
    kreise, texte = [], []
    for b in sorted(bl, key=lambda b: -b["r"]):
        k = b["k"]
        kreise.append(f"<g class='m{' an' if k['name'] in an else ''}' data-m='{e(k['name'])}'><circle class=lk cx='{b['cx']:.1f}' cy='{b['cy']:.1f}' r='{b['r']:.1f}' style='fill:{b['farbe']}'><title>"
                      f"{e(k['name'])}: {round(k['punkte'] * 100)} % der Punkte, gab Richtiges ab {round(k['verschwendet'] * 100)} %, "
                      f"behielt Falsches {round(k['verpasst'] * 100)} %, {k['n']} Aufgaben</title></circle></g>")
    benannt = sorted((b for b in bl if b["k"]["name"] in an), key=lambda b: b["cy"])
    for b, (x, y, w, h) in zip(benannt, spalte(benannt, belegt), strict=True):
        belegt.append((x, y, w, h))
        leit = ""
        if x - (b["cx"] + b["r"]) > 10 or not y <= b["cy"] <= y + h:   # away from its bubble: a thin line says whose
            leit = f"<line class=leit x1='{b['cx'] + b['r']:.1f}' y1='{b['cy']:.1f}' x2='{x:.1f}' y2='{y + h / 2:.1f}'/>"
        texte.append(bilder.gruppe(b["k"]["name"], an, f"<g class=lab>{leit}{bilder._text(x, y, b['zeilen'])}</g>"))
    andere = [b for b in bl if b["k"]["name"] not in an]
    marken = [{"cx": b["cx"], "cy": b["cy"], "r": b["r"], "w": bilder._breite(b["zeilen"]), "h": ZEILE * 2} for b in andere]
    plaetze = bilder.setzen(marken, belegt, (L + 1, OBEN, PB - 1, PH))
    for i, b in enumerate(andere):   # no room left: on its bubble's right, over whatever is there, while its chip is on
        x, y, _ = plaetze.get(i, (min(b["cx"] + b["r"] + 3, B - R - marken[i]["w"]), b["cy"] - ZEILE, True))
        texte.append(bilder.gruppe(b["k"]["name"], an, f"<g class=lab>{bilder._text(x, y, b['zeilen'])}</g>"))
    return kreise + texte


STIL = """<style>
.lkarte text{fill:var(--muted);font-size:10px}.lkarte .pl,.lkarte .cl{font-size:10.5px}
.lkarte .yt{paint-order:stroke;stroke:var(--card);stroke-width:3px}.lkarte .pl{fill:var(--ink)}.lkarte .cl{fill:var(--muted)}
.lkarte .lk{stroke:var(--ink);stroke-width:.8;fill-opacity:.85}.lkarte .claude{stroke:var(--muted);stroke-dasharray:5 4;stroke-width:1}
.lkarte .leit{stroke:var(--faint);stroke-width:.6}
</style>"""


def bild(ks: list[dict]) -> str:
    belegt: list[tuple] = [(px(0), py(100), px(15) - px(0), py(90) - py(100))]   # the ideal corner keeps its word
    an = bilder.oben(ks)
    teile = _achsen() + _claude(ks, belegt) + _blasen(ks, belegt, an) + _y_zahlen() + [bilder.legende(L, OBEN + PH + 40)]
    namen = [k["name"] for k in sorted(ks, key=lambda k: -(k["punkte"] or 0)) if not k["claude"] and k["punkte"] is not None]
    return (STIL + f"<div class=figur><svg class='sv lkarte bild' viewBox='0 0 {B} {H}' role=img aria-label='Landkarte der Modelle'>"
            f"{''.join(teile)}</svg>{bilder.chips(namen, an)}</div>")


LESEN = ("Jeder Kreis ist ein Modell. Je höher, desto mehr Punkte. Je weiter rechts, desto öfter gab es eine Aufgabe ab, die "
         "es schon richtig gelöst hatte: ein unnötiger Wechsel. Grün bis Rot: wie oft es eine falsche Lösung behielt, ohne etwas "
         "zu sagen. Je größer der Kreis, desto länger braucht es für eine typische Antwort. Gestrichelt: Claude zum Vergleich, "
         "es läuft im Netz.")
