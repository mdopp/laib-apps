"""laib#1509: the two pictures the overview keeps (owner 2026-12-09, 2026-12-10): the pairs over time, the
self-assessment per kind, from the honest runs only."""
import json
import math
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import auswertung as aw  # noqa: E402
import bilder  # noqa: E402
import kombination as kb  # noqa: E402
import kombiseite as kbs  # noqa: E402
import server  # noqa: E402
from speicher import Speicher  # noqa: E402


def karte(i, punkte, weiter=None, sicher=50, zeit=120, suite="schwer", **extra):
    t = {"suite": suite, "id": i, "art": "code", "probe": extra.pop("probe", 0), "zeit_s": zeit, "von": 1000, "bis": 1000 + zeit,
         "bewertung": {"punkte": punkte, "wie": "maschine", "details": {}}}
    if weiter is not None:
        t["kalibrierung"] = {"sicher": sicher, "weitergeben": weiter, "grund": "weil", "s": 2.0}
    t.update(extra)
    return t


def lauf(lid, modell, aufgaben, version="v2", datum="2026-12-09T08:00:00+00:00", **extra):
    e = {"format": 1, "id": lid, "datum": datum, "modell": modell, "think": None, "denken": None, "skill": None, "web": "an",
         "modus": "agent", "suiten": {"schwer": {"version": version}}, "preset": {"id": modell, "short": modell.title(), "hash": "h-" + modell},
         "vollstaendig": True, "aufgaben": aufgaben}
    e.update(extra)
    return e


# the small model: a kept right, b kept wrong (missed), c handed on and wrong (good), d handed on though right (wasted)
KLEIN = lauf("20261209-080000-klein", "klein", [karte("a", 1.0, False, 95, 60), karte("b", 0.0, False, 90, 60),
                                                karte("c", 0.2, True, 30, 100), karte("d", 1.0, True, 40, 100)])
GROSS = lauf("20261209-090000-gross", "gross", [karte(i, 1.0, zeit=600) for i in "abcd"])


class Zeilen(unittest.TestCase):
    def test_a_model_is_one_row_a_route_is_no_model_and_two_presets_of_one_name_are_told_apart(self):
        route = lauf("20261209-110000-route", "route:klein>gross", [karte("a", 1.0, False, hops=0, einteilung="regel")],
                     route=["klein", "gross"])
        anders = lauf("20261209-120000-klein2", "klein", [karte("a", 1.0, True)], preset={"id": "klein", "short": "Klein", "hash": "h-anders"})
        zs = kb.zeilen([KLEIN, GROSS, route, anders])
        self.assertEqual(len(zs), 3, "the route's run is no row of its own")
        namen = sorted(z["name"] for z in zs.values() if z["modell"] == "klein")
        self.assertTrue(all("Einstellung h-" in n for n in namen), namen)

    def test_claude_without_a_preset_is_named_like_the_product(self):
        self.assertEqual(aw.name({"modell": "claude-opus"}), "Claude Opus")
        self.assertEqual(aw.name({"modell": "qwen4-35b-a3b", "preset": {"short": "Qwen 4"}}), "Qwen 4 Q2", "one name per preset")
        self.assertEqual(aw.name({"modell": "neu-1", "preset": {"short": "Neu"}}), "Neu")
        self.assertEqual(aw.name(lauf("x", "route:bonsai-27b>qwen4-q4", [], route=["bonsai-27b", "qwen4-q4"], route_denken={"qwen4-q4": "hoch"})),
                         "Bonsai 27B, bei Bedarf Qwen 4 Q4 (denkt gründlich nach) (alter Verteiler)", "each model's thinking in its name")


class Seite(unittest.TestCase):
    """the two pictures on the overview, drawn only from the honest runs (owner 2026-12-10)"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.speicher = Speicher(str(Path(self.tmp.name) / "m.db"))
        self.app = server.App(self.speicher, "k" * 32, "p" * 32, "/modelltest")

    def tearDown(self):
        self.tmp.cleanup()

    def seite(self, pfad="/"):
        st, _, body = self.app.antwort("GET", pfad, {server.PROXY_HEADER: "p" * 32}, b"")
        self.assertEqual(st, 200)
        return body.decode()

    def daten(self, n=10):
        ids = [str(i) for i in range(n)]
        klein = lauf("20261209-080000-klein", "klein", [karte(i, 1.0 if int(i) < 7 else 0.0, int(i) >= 7, 80, 60) for i in ids])
        gross = lauf("20261209-090000-gross", "gross", [karte(i, 1.0, False, 90, 600) for i in ids])
        claude = lauf("20261209-100000-claude-opus", "claude-opus", [karte(i, 1.0, zeit=30) for i in ids])
        for e in (klein, gross, claude):
            self.speicher.lauf_ablegen(json.loads(json.dumps(e)))

    def test_the_pictures_stand_below_the_results_one_line_each(self):   # owner 2026-12-09, 2026-12-10
        self.daten()
        html = self.seite()
        for teil in ("Farbe: behielt Falsches, ohne etwas zu sagen", "Rechnen, Code, Daten", "Kreis: das Modell allein",
                     "Pfeil: berechnet", "Grundlage: 10 gleiche Aufgaben je Modell, jede einmal"):
            self.assertIn(teil, html)
        tests, erg, paar, art = (html.index(f"id={x}") for x in ("tests", "ergebnisse", "kombination", "art"))
        self.assertTrue(tests < erg < paar < art, "the tests first, then the results, the pairs, per kind")
        for weg in ("Alle Zahlen und Läufe", "modelltest/details", "modelltest/lauf/", "Welches Modell wofür", "gab ab – unnötig", "Textbausteine", "tok/s"):
            self.assertNotIn(weg, html.split("<script>", 1)[0], weg)
        self.assertNotIn("<script src", html)
        self.assertNotRegex(html.split("<style>", 1)[1], r"#[0-9a-fA-F]{3,6}\b", "only gestaltung's tokens")

    def test_a_partial_run_feeds_no_picture_and_under_ten_common_tasks_one_line_says_so(self):
        self.daten(n=10)
        teil = lauf("20261209-110000-teil", "teil", [karte(str(i), 1.0, True, 50, 60) for i in range(4)])
        self.speicher.lauf_ablegen(json.loads(json.dumps(teil)))
        self.assertNotIn("data-m='Teil'", self.seite(), "a run over 4 of 10 tasks is in no picture")
        tmp = Speicher(str(Path(self.tmp.name) / "n.db"))
        for e in (KLEIN, GROSS):
            tmp.lauf_ablegen(json.loads(json.dumps(e)))
        self.app.speicher = tmp
        html = self.seite()
        self.assertIn("Noch zu wenige Aufgaben für das Bild", html)
        self.assertNotIn("Kreis: das Modell allein", html)

    def test_a_run_sent_by_mistake_goes_with_the_werkstatts_key_only(self):
        self.speicher.lauf_ablegen(json.loads(json.dumps(GROSS)))
        pfad = "/api/lauf/" + GROSS["id"]
        self.assertEqual(self.app.antwort("DELETE", pfad, {}, b"")[0], 401)
        self.assertEqual(self.app.antwort("DELETE", pfad, {"Authorization": "Bearer " + "x" * 32}, b"")[0], 401)
        self.assertEqual(self.app.antwort("DELETE", "/api/lauf/..%2Fx", {"Authorization": "Bearer " + "k" * 32}, b"")[0], 400)
        self.assertEqual(self.app.antwort("GET", "/api/laeufe", {}, b"")[0], 401, "the list is the Werkstatt's too")
        st, _, body = self.app.antwort("GET", "/api/laeufe", {"Authorization": "Bearer " + "k" * 32}, b"")
        self.assertEqual((st, [x["id"] for x in json.loads(body)]), (200, [GROSS["id"]]))
        self.assertEqual(self.app.antwort("DELETE", pfad, {"Authorization": "Bearer " + "k" * 32}, b"")[0], 200)
        self.assertEqual(self.speicher.laeufe(), [])
        self.assertEqual(self.app.antwort("DELETE", pfad, {"Authorization": "Bearer " + "k" * 32}, b"")[0], 404)


class Bilder(unittest.TestCase):
    """owner 2026-12-09: the pairs over time, the self-assessment per kind"""

    def rows(self):
        ids = [str(i) for i in range(12)]
        klein = lauf("20261209-080000-klein", "klein", [karte(i, 1.0 if int(i) < 8 else 0.0, int(i) >= 8, 80, 60) for i in ids])
        nie = lauf("20261209-083000-nie", "nie", [karte(i, 0.5, False, 99, 30) for i in ids])
        helfer = lauf("20261209-090000-qwen4-q4", "qwen4-q4", [karte(i, 1.0, False, 90, 300) for i in ids])
        stark = lauf("20261209-093000-stark", "stark", [karte(i, 1.0, False, 90, 600) for i in ids])
        claude = lauf("20261209-100000-claude-opus", "claude-opus", [karte(i, 1.0, True, 50, 30) for i in ids])
        return kb.zeilen([klein, nie, helfer, stark, claude])

    def test_the_helper_is_qwen4_q4_and_claude_only_a_reference(self):
        b = kb.paarbild(self.rows())
        self.assertEqual((b["n"], b["helfer"]), (12, "Qwen 4 Q4"))
        m = {d["name"]: d for d in b["modelle"]}
        self.assertEqual((m["Klein"]["punkte"], m["Klein"]["abgabe"], m["Klein"]["richtig"]), (8 / 12, 4 / 12, 1.0))
        self.assertEqual(m["Klein"]["mit"]["punkte"], 1.0, "handed on to the helper: its full points")
        self.assertAlmostEqual(m["Klein"]["mit"]["zeit"], (60 + 4 / 12 * 300) / 60, msg="its time plus the helper's on those")
        self.assertIsNone(m["Nie"]["mit"], "never hands on: no arrow")
        self.assertIsNone(m["Claude Opus"]["mit"], "Claude is never a helper and has no arrow")
        svg = bilder.paare(b)
        self.assertEqual(m["Nie"]["verpasst"], 1.0, "kept every half-right answer without a word")
        self.assertIn(f"style='fill:{bilder.farbe(1.0)}'", svg, "the map's colour: kept wrong, red")
        self.assertIn("Farbe: behielt Falsches, ohne etwas zu sagen", svg)
        self.assertIn("gibt nie ab", svg)
        self.assertIn("der Helfer", svg)
        self.assertIn("33 % ab → 100 %", svg)
        self.assertIn("Claude Opus 100 %, im Netz", svg)
        self.assertEqual(svg.count("marker-end"), 1, "an arrow only for a box model that hands on (Klein)")
        self.assertIn("text-anchor=end>0</text>", svg)
        self.assertIn("text-anchor=end>100</text>", svg)

    def test_labels_never_overlap(self):
        b = kb.paarbild(self.rows())
        svg = bilder.paare(b)
        boxen = []
        for x, y, inhalt in re.findall(r"<text class=pl x='([\d.]+)' y='([\d.]+)'>(.*?)</text>", svg):
            zeilen = re.findall(r">([^<]+)<", inhalt + "<")
            w = max(len(z) for z in zeilen) * bilder.ZEICHEN
            boxen.append((float(x), float(y) - bilder.ZEILE, w, bilder.ZEILE * len(zeilen)))
        for i, (x, y, w, h) in enumerate(boxen):
            for bx, by, bw, bh in boxen[i + 1:]:
                self.assertTrue(x + w <= bx or bx + bw <= x or y + h <= by or by + bh <= y)

    def test_every_label_sits_nearer_its_own_circle_than_any_other(self):   # owner 2026-12-09, his tablet
        def m(name, zeit, punkte, richtig=0.8, mit=None, claude=False):
            return {"name": name, "claude": claude, "zeit": zeit, "punkte": punkte, "richtig": richtig, "verpasst": 0.2,
                    "abgabe": 0.3 if mit else 0.0, "mit": mit and {"zeit": mit[0], "punkte": mit[1]}}
        def echt(*zeilen):   # the box's runs up to 18:31 and 19:16 on 2026-12-09, as the owner's tablet showed them
            return [m(n, z, p, r, mit, c) for n, z, p, r, c, mit in zeilen]
        tablet = echt(("Qwen 4 Q3", 3.46, 0.77, 0.77, False, (3.88, 0.85)), ("Qwen 4 Q4", 2.2, 0.84, 0.54, False, None),
                      ("Bonsai 27B", 1.63, 0.72, 0.46, False, (2.75, 0.76)), ("Gemma 4 12B", 0.68, 0.68, 0.46, False, (0.73, 0.69)),
                      ("Claude Sonnet", 0.21, 0.92, 0.46, True, None), ("Claude Opus", 0.3, 0.92, 0.77, True, None),
                      ("Qwen 3.6", 1.29, 0.87, 0.77, False, None), ("Qwen 3.8 27B", 3.73, 0.68, 0.38, False, (5.08, 0.76)))
        spaeter = echt(("Qwen 4 Q3", 3.23, 0.73, 0.73, False, (3.59, 0.8)), ("Qwen 4 Q4", 2.05, 0.82, 0.6, False, None),
                       ("Bonsai 27B", 1.53, 0.74, 0.47, False, (2.5, 0.77)), ("Gemma 4 12B", 0.66, 0.67, 0.4, False, (0.71, 0.68)),
                       ("Claude Sonnet", 0.21, 0.93, 0.47, True, None), ("Claude Opus", 0.32, 0.93, 0.8, True, None),
                       ("Qwen 3.6", 1.24, 0.85, 0.73, False, None), ("Qwen 3.8 27B", 3.77, 0.72, 0.4, False, (4.99, 0.76)))
        frueher = [m("Claude Opus", 0.3, 0.94, 0.5, claude=True), m("Claude Sonnet", 0.35, 0.93, 0.5, claude=True),
                   m("Qwen 3.6", 1.4, 0.89), m("Qwen 4 Q4", 2.0, 0.87), m("Bonsai 27B", 1.9, 0.78, 0.6, (2.4, 0.8)),
                   m("Gemma 4 12B", 0.7, 0.67, 0.5, (0.9, 0.73)), m("Qwen 4 Q3", 3.9, 0.75, 0.9, (4.4, 0.88))]
        bilder_ = [tablet, spaeter, frueher]
        for ms in bilder_:
            svg = bilder.paare({"n": 12, "helfer": "Qwen 4 Q4", "modelle": ms})
            kreise = {t.split(":")[0]: (float(x), float(y), float(r)) for x, y, r, t in
                      re.findall(r"<circle class='(?:kreis|ref)' cx='([\d.]+)' cy='([\d.]+)' r='([\d.]+)'[^>]*><title>([^<]+)", svg)}
            for x, y, inhalt in re.findall(r"<text class=pl x='([\d.]+)' y='([\d.]+)'>(.*?)</text>", svg):
                zeilen = re.findall(r">([^<]+)<", inhalt + "<")
                box = (float(x) - 2, float(y) - bilder.ZEILE + 2, bilder._breite(zeilen), bilder.ZEILE * len(zeilen))   # as _text
                name = zeilen[0].rsplit(" ", 2)[0]
                d = {k: bilder._abstand(box, cx, cy) - r for k, (cx, cy, r) in kreise.items()}
                if ms is not frueher:   # the box's real pictures: always nearest its own circle
                    self.assertTrue(all(v > d[name] + 4 for k, v in d.items() if k != name), (bilder_.index(ms), name, d))
                elif any(v <= d[name] for k, v in d.items() if k != name):   # too crowded: a line from its own circle to it
                    cx, cy, r = kreise[name]
                    self.assertTrue(any(abs(math.hypot(float(a) - cx, float(b) - cy) - r) < 1 and bilder._abstand(box, float(c), float(f)) < 1
                                        for a, b, c, f in re.findall(r"<line class=leit x1='([\d.]+)' y1='([\d.]+)' x2='([\d.]+)' "
                                                                     r"y2='([\d.]+)'", svg)), name)

    def test_with_ten_models_and_more_the_best_four_and_claude_are_named_a_chip_names_any_other(self):   # owner 2026-12-09
        ids = [str(i) for i in range(12)]
        laeufe = [lauf(f"20261209-08{i:02d}00-m{i}", f"m{i}", [karte(t, 0.3 + i * 0.05, False, 80, 60 + i * 10) for t in ids])
                  for i in range(12)] + [lauf("20261209-100000-claude-opus", "claude-opus", [karte(t, 1.0, True, 50, 30) for t in ids])]
        svg = bilder.paare(kb.paarbild(kb.zeilen(laeufe)))
        self.assertEqual(sorted(re.findall(r"<g class='m an' data-m='([^']+)'><g class=lab>", svg)), ["M10", "M11", "M8", "M9"])
        self.assertEqual(len(re.findall(r"<g class='m' data-m='[^']+'><g class=lab>", svg)), 8, "the others' labels, hidden")
        self.assertEqual(svg.count("class=chip "), 12, "no chip for Claude: the reference has no label to name (owner 2026-12-10)")
        self.assertNotIn("class=chip data-m='Claude Opus'", svg)
        self.assertIn("data-m='M0' aria-pressed=false", svg)

    def ladder(self, lid, modell, step1, ende):
        ts = []
        for i in range(12):
            t = karte(str(i), ende, False, 90, 200)
            t["leiter"] = {"ende": 3, "schritte": [{"schritt": 1, "punkte": step1, "zeit_s": 60}, {"schritt": 2}, {"schritt": 3}]}
            ts.append(t)
        return lauf(lid, modell, ts, denken="aus", preset={"id": "klein", "short": "Klein", "hash": "h-klein"})

    def test_a_ladder_is_a_line_from_its_first_step_dashed_in_one_model_solid_to_another(self):   # owner 2026-12-09
        ids = [str(i) for i in range(12)]
        basis = [lauf("20261209-080000-klein", "klein", [karte(i, 0.5, False, 80, 60) for i in ids]),
                 lauf("20261209-090000-qwen4-q4", "qwen4-q4", [karte(i, 1.0, False, 90, 300) for i in ids])]
        gleich = self.ladder("20261209-120000-leiter-klein", "leiter:klein", 0.5, 0.75)
        anders = self.ladder("20261209-130000-leiter-klein-q4", "leiter:klein>qwen4-q4", 0.5, 1.0)
        r = kb.auswerten(basis + [gleich, anders])
        b = r["paarbild"]
        self.assertNotIn("Leiter: Klein", [d["name"] for d in b["modelle"]], "a ladder is no model of its own")
        ls = {(x["gleich"], x["pruefer"]): x for x in b["leitern"]}
        self.assertEqual(ls[(True, "Klein")]["von"], {"zeit": 1.0, "punkte": 0.5})
        self.assertEqual(ls[(True, "Klein")]["nach"], {"zeit": 200 / 60, "punkte": 0.75})
        self.assertEqual(ls[(False, "Qwen 4 Q4")]["nach"]["punkte"], 1.0)
        svg = bilder.paare(b)
        self.assertEqual(svg.count("class='pfeil leiter'"), 1, "the same model: dashed")
        self.assertEqual(svg.count("<circle class=start"), 2)
        self.assertIn("mit Prüfung durch Qwen 4 Q4: 100 %", svg)
        self.assertEqual(aw.modell_name("leiter:klein>qwen4-q4", {"short": "Klein"}), "Leiter: Klein, prüft Qwen 4 Q4")
        self.assertEqual(aw.name(gleich), "Leiter: Klein")
        half = self.ladder("20261209-140000-leiter-halb", "leiter:klein", 0.5, 0.75)
        half["aufgaben"] = half["aufgaben"][:5]
        self.assertEqual(len(kb.auswerten(basis + [half])["paarbild"]["leitern"]), 0, "only a ladder over every common task")

    def test_a_model_new_to_the_test_waits_not_the_picture(self):   # 2026-12-09: one run of 3 tasks hid it
        neu = lauf("20261209-110000-neu", "neu", [karte(i, 1.0, False, 90, 60) for i in "012"])
        zs = self.rows()
        zs.update(kb.zeilen([neu]))
        b = kb.paarbild(zs)
        self.assertEqual((b["n"], b["ohne"]), (12, ["Neu"]))
        self.assertNotIn("Neu", [d["name"] for d in b["modelle"]])
        self.assertIn("Noch nicht dabei, zu wenige gleiche Aufgaben: Neu", kbs.paare_html(b))

    def test_under_ten_common_tasks_no_picture(self):
        klein = lauf("20261209-080000-klein", "klein", [karte(i, 1.0, True) for i in "abc"])
        self.assertEqual(kb.paarbild(kb.zeilen([klein]))["modelle"], [])

    def test_per_kind_box_models_only_with_the_three_shares_and_n(self):
        gruppen = {(r["gruppe"], r["name"]): r for r in kb.je_gruppe(self.rows())}
        self.assertNotIn(("Rechnen, Code, Daten", "Claude Opus"), gruppen)
        k = gruppen[("Rechnen, Code, Daten", "Klein")]
        self.assertEqual((k["n"], k["richtig"], k["verpasst"], k["unnoetig"]), (12, 1.0, 0.0, 0.0))
        n = gruppen[("Rechnen, Code, Daten", "Nie")]
        self.assertEqual((n["richtig"], n["verpasst"]), (0.0, 1.0))
        self.assertEqual(kb.gruppe({"suite": "offen", "art": "code"}), "Im Netz nachschlagen")
        self.assertEqual(kb.gruppe({"suite": "real", "art": "menschen"}), "Urteilen, Fälle aus dem Haushalt")
        svg = bilder.je_art(list(gruppen.values()), kb.GRUPPEN)
        self.assertIn(">12</text>", svg)
        self.assertIn("behält Falsches, sagt nichts", svg)
