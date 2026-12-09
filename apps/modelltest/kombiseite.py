"""The overview's three parts of laib#1509, drawn from kombination.auswerten: does a model know when it needs
help (a 2×2 per model and one chart of them all), which combination A>B reaches almost everything with few
switches (computed from single runs, beside the real routes), and per kind of task who starts and who helps.
Inline SVG, gestaltung's tokens, phone first. The page only shows: it decides nothing."""
import bilder
import kombination as kb
import landkarte
from seite import FEHLT, e, zahl, zeit

STIL = """<style>
.sv{width:100%;height:auto;display:block;margin:var(--space-2) 0}.sv .ax{stroke:var(--line)}.sv text{fill:var(--muted);font-size:9px}
details.mehr{margin:var(--space-1) 0 var(--space-3)}.namen{margin:var(--space-1) 0 0;padding-left:1.6em;font-size:var(--text-s)}
.sv .ideal{fill:var(--ok-soft)}.sv .idealt{fill:var(--ok)}.vier{display:grid;grid-template-columns:1fr 1fr;gap:3px;margin:var(--space-2) 0}
.vier div{padding:var(--space-2);border-radius:var(--radius-s);font-size:var(--text-s)}.vier .g{background:var(--ok-soft)}
.vier .s{background:var(--bad-soft)}.vier .w{background:var(--warn-soft)}.vier b{display:block;font-size:var(--text-l)}
.mx{overflow-x:auto;margin:var(--space-2) 0}.mx table{border-collapse:collapse;font-size:var(--text-s)}
.mx th,.mx td{padding:var(--space-1) var(--space-2);border-bottom:1px solid var(--line);text-align:left;vertical-align:top;white-space:nowrap}
.mx th:first-child{position:sticky;left:0;background:var(--card);white-space:normal;min-width:7rem}.mx.art td{white-space:normal}
.mx .beste{background:var(--accent-soft)}
</style>"""


def pz(x) -> str:
    """a share as a whole percent, „–“ when not measured"""
    return FEHLT if x is None else f"{round(x * 100)} %"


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
    return (f"<p>Gut ist oben links und grün: viele Punkte, gibt selten unnötig ab, behält Falsches selten.</p>"
            f"<div class=card>{landkarte.bild(ks)}</div>"
            + mehr("Wie man das Bild liest, und jedes Modell im Einzelnen", f"<p class=klein>{e(landkarte.LESEN)}</p>" + "".join(karten)))


def mehr(titel: str, innen: str) -> str:
    """the details under a picture: text for those who want it"""
    return f"<details class=mehr><summary>{e(titel)}</summary>{innen}</details>"


def art_html(rows: list[dict]) -> str:
    if not rows:
        return ""
    return ("<h3 id=art>Wie gut schätzt sich ein Modell ein – je nach Art der Aufgabe</h3><p>Je mehr Grün, desto öfter weiß das Modell, "
            "ob es abgeben sollte. Rot ist gefährlich.</p><div class=card>" + bilder.je_art(rows, kb.GRUPPEN) + "</div>"
            + mehr("Was die Farben genau heißen", "<p class=klein>Grün: es behielt eine richtige Lösung oder gab eine falsche ab. "
                   "Rot: es behielt eine falsche Lösung und sagte nichts; das merkt niemand. Gelb: es gab eine richtige Lösung "
                   "ab; das kostet nur Zeit. Rechnen, Code, Daten: Aufgaben mit einer prüfbaren Lösung. Im Netz nachschlagen: "
                   "Fragen nach Aktuellem. Urteilen: Texte, Erklärungen und echte Fälle aus dem Haushalt. Nur die Modelle der "
                   "Box, je einmal so, wie die Box sie im Alltag nutzt.</p>"))


# --- 2. combinations ---------------------------------------------------------------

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
    return (f"<p class='klein muted'>Je Feld: Punkte zusammen · wie oft abgegeben wird · Zeit je Aufgabe · gemeinsame Aufgaben. "
            f"Blass: weniger als {kb.MIN_AUFGABEN} gemeinsame Aufgaben.</p><div class='mx card'><table>{kopf}{''.join(rows)}</table></div>")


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


def paare_html(bild: dict) -> str:
    if not bild["modelle"]:
        return (f"<div class=card><p><b>Noch zu wenige Aufgaben.</b> Für das Bild müssen alle Modelle mindestens "
                f"{kb.MIN_AUFGABEN} gleiche Aufgaben gelöst haben; bisher sind es {bild['n']}.</p></div>")
    return (f"<p>Kreis: das Modell allein. Pfeil: wenn es abgibt, an {e(bild['helfer'])}. Grau: Claude, nur zum Vergleich. "
            "„30 % ab → 80 %“: gibt 30 % der Aufgaben ab und kommt dann auf 80 % der Punkte. Gut ist oben links.</p>"
            f"<div class=card>{bilder.paare(bild)}<p class='klein muted'>{bild['n']} Aufgaben, die alle Modelle gelöst "
            "haben</p></div>")


def kombination_html(r: dict) -> str:
    kosten = (f"{zahl(r['kosten'], 0)} s, so lange dauerte ein Wechsel in den echten Tests typischerweise"
              if r["kosten_gemessen"] else f"{zahl(r['kosten'], 0)} s, geschätzt, noch kein Wechsel gemessen")
    b = r["paarbild"]
    return (paare_html(b)
            + mehr("Wie man das Bild liest", "<p class=klein>Jedes Modell der Box fängt jede Aufgabe allein an (Kreis). Will es "
                   f"abgeben, übernimmt {e(b['helfer'] or 'das stärkste Modell der Box')}; der Pfeil zeigt, wo das Paar dann "
                   "landet: mehr Punkte, aber auch die Zeit des Helfers dazu. Ein Modell ohne Pfeil gibt nie ab. Je größer "
                   "der Kreis, desto öfter sagt das Modell richtig, ob es abgeben sollte. Claude (grau) läuft im Netz und "
                   "steht nur zum Vergleich da, nie als Helfer. Berechnet aus einzelnen Tests, nicht gemessen: im echten Team "
                   "liest der Helfer, was das erste Modell schon getan hat.</p>")
            + mehr("Alle Kombinationen", matrix_html(r["matrix"], r["empfehlung"])
                   + "<h3>Teams, die wirklich zusammen getestet wurden</h3>" + routen_html(r["routen"])
                   + (f"<p class='klein muted'>{r['vor_fix']} Tests vor dem 8.12. zählen hier nicht: damals bekam das erste "
                      "Modell jede Aufgabe, egal welcher Art. Unten bei allen Tests stehen sie als „alter Verteiler“.</p>"
                      if r["vor_fix"] else "")
                   + "<p class=klein>So wird gerechnet: wo beide Modelle dieselbe Aufgabe gelöst haben, zählt das Ergebnis "
                   "des ersten, wenn es behalten will, sonst das des zweiten. Die Zeit ist die des ersten, bei einer Abgabe "
                   f"dazu der Wechsel ({e(kosten)}) und die Zeit des zweiten.</p>")
            + mehr("Je Art des Verteilers: wer fängt an, wer hilft", je_art_html(r["je_art"])))


# --- 3. per kind --------------------------------------------------------------------

def je_art_html(arten: list[dict]) -> str:
    if not arten:
        return "<p class='klein muted'>Noch keine Aufgabenart bekannt: die vergibt der Verteiler erst in den Tests mit zwei Modellen.</p>"
    def zelle(x):
        b = x["best"]
        if not b:
            return f"<td class=muted>noch zu wenige Aufgaben ({x['aufgaben']})</td>"
        return (f"<td><b>{e(b['a'].split(' (')[0])}</b>{', bei Bedarf ' + e(b['b'].split(' (')[0]) if b['b'] else ' allein'}<br><span class=muted>"
                f"{pz(b['punkte'])} der Punkte · {pz(b['wechsel'])} abgegeben · {zeit(b['minuten'])} · {b['n']} von {x['aufgaben']} Aufg.</span></td>")
    zeilen = "".join(f"<tr><th>{e(x['name'])}</th>{zelle(x)}</tr>" for x in arten)
    return ("<p class=muted>Der Verteiler der Box sortiert jede Aufgabe in eine Art. Hier steht, welches Modell bei welcher Art "
            "am besten anfängt und wer ihm hilft. Diese Seite entscheidet nichts, sie zeigt nur, was die Tests sagen.</p>"
            "<div class='mx art card'><table><tr><th>Art</th><th>fängt an, bei Bedarf hilft (berechnet)</th></tr>" + zeilen
            + f"</table></div><p class='klein muted'>Ein Gewinner erst ab {kb.MIN_AUFGABEN} Aufgaben einer Art. Sonst gilt "
            "dieselbe Reihenfolge wie oben.</p>")


def teile(laeufe: list[dict], suite: str = "") -> str:
    """the three parts for the overview: the map, the self-assessment per kind, the pairs"""
    r = kb.auswerten(laeufe, suite)
    return (STIL + bilder.STIL + "<h2 id=kalibrierung>Merkt ein Modell, wann es Hilfe braucht?</h2><p class=muted>Ein schnelles "
            "Modell soll anfangen und nur abgeben, wenn es unsicher ist. Darum fragen wir es nach jeder Aufgabe, ob es abgeben "
            "würde; seine Punkte ändert das nicht.</p>" + kalibrierung_html(r["kalibrierung"]) + art_html(r["je_gruppe"])
            + "<h2 id=kombination>Welches Paar schafft fast alles?</h2>" + kombination_html(r))
