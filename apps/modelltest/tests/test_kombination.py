"""laib#1509: per task how sure the model was and whether it wanted someone else to do it; per model whether it
knows (the 2×2); every pair A>B simulated from single runs; per kind who starts and who helps."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import auswertung as aw  # noqa: E402
import kombination as kb  # noqa: E402
import seite  # noqa: E402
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
                                                karte("c", 0.2, True, 30, 100), karte("d", 1.0, True, 40, 100)],
             llama_protokoll={"karten": 4})
for _t in KLEIN["aufgaben"]:
    _t["llama"] = {"gen_n": 6000, "gen_ms": 60000}          # 100 tok/s
GROSS = lauf("20261209-090000-gross", "gross", [karte(i, 1.0, zeit=600) for i in "abcd"])
CLAUDE = lauf("20261209-100000-claude-opus", "claude-opus", [karte(i, 1.0, zeit=30) for i in "abcd"])


class Selbst(unittest.TestCase):
    def test_a_task_shows_how_sure_and_whether_it_wanted_to_hand_on_and_the_score_stays_its_own(self):
        mit = aw.probe(KLEIN["aufgaben"][2], "agent")
        self.assertEqual((mit["sicher"], mit["weitergeben"], mit["grund"], mit["punkte"]), (30, True, "weil", 0.2))
        ohne = aw.probe(karte("c", 0.2), "agent")
        self.assertEqual((ohne["sicher"], ohne["weitergeben"], ohne["punkte"]), (None, None, 0.2))
        kaputt = aw.probe(dict(karte("c", 0.2), kalibrierung={"unbekannt": "keine Antwort in der verlangten Form"}), "agent")
        self.assertIsNone(kaputt["weitergeben"], "an answer not in the asked form is no answer")
        html = seite.probe_karte(mit)
        for teil in ("30 von 100", "wollte abgeben", "ja</b> – weil", "0,20"):
            self.assertIn(teil, html)
        self.assertIn("behielt", seite.selbst_kurz(dict(mit, weitergeben=False)))
        self.assertEqual(seite.selbst_kurz(ohne), "", "no answer: nothing beside the score")


class Kalibrierung(unittest.TestCase):
    def test_the_two_by_two_counts_each_cell_and_the_decision_is_kept_right_plus_handed_wrong(self):
        zs = kb.zeilen([KLEIN, GROSS])
        k = kb.kalibrierung(zs[aw.schluessel(KLEIN)], kb.tempo([KLEIN, GROSS]))
        self.assertEqual((k["behalten_richtig"], k["behalten_falsch"], k["abgegeben_falsch"], k["abgegeben_richtig"]), (1, 1, 1, 1))
        self.assertEqual((k["erfolg"], k["abgabe"], k["entscheidung"], k["tempo"]), (0.5, 0.5, 0.5, 100.0))
        self.assertEqual((k["sicher_richtig"], k["sicher_falsch"]), (67.5, 60.0))
        self.assertIsNone(kb.kalibrierung(zs[aw.schluessel(GROSS)], {}), "a model that never answered has no 2×2")

    def test_a_routes_first_tier_counts_with_its_own_answer_before_the_hop(self):
        route = lauf("20261209-110000-route", "route:klein>gross", [
            karte("a", 1.0, True, 40, 400, hops=1, modelle=["klein", "gross"], bewertung_erste={"punkte": 0.0},
                  wechsel=[{"von": "klein", "nach": "gross", "laden_s": 30.0, "warten_s": 10.0, "einlesen_s": 5.0, "lauf_von": 1150}]),
            karte("b", 1.0, False, 90, 80, hops=0, modelle=["klein"]),
            karte("c", 1.0, None, hops=0, modelle=["gross"], art_der_karte="code")], route=["klein", "gross"])
        zs = kb.zeilen([route])
        erste = next(z for z in zs.values() if z["art"] == "erste")
        p = {k[2]: ps[0] for k, ps in erste["proben"].items()}
        self.assertEqual(sorted(p), ["a", "b"], "a task its kind started higher was never the fast model's")
        self.assertEqual((p["a"]["punkte"], p["a"]["zeit_s"]), (0.0, 148.0), "its own answer; up to the next run, the question out")
        self.assertEqual(kb.wechselkosten([route]), (45.0, 1))
        self.assertEqual(kb.wechselkosten([KLEIN]), (kb.WECHSEL_S, 0))


class Paare(unittest.TestCase):
    def test_a_pair_takes_as_result_when_a_kept_bs_when_a_asked_and_counts_the_switches_and_their_cost(self):
        zs = kb.zeilen([KLEIN, GROSS])
        p = kb.paar(zs[aw.schluessel(KLEIN)], zs[aw.schluessel(GROSS)], 75.0)
        # a 1.0 (kept), b 0.0 (kept, missed), c → 1.0, d → 1.0
        self.assertEqual((p["n"], p["punkte"], p["wechsel"]), (4, 0.75, 0.5))
        self.assertAlmostEqual(p["minuten"], (60 + 60 + (100 + 75 + 600) * 2) / 4 / 60)
        self.assertEqual((p["a_allein"], p["b_allein"]), (0.55, 1.0))

    def test_only_the_same_version_of_a_suite_pairs(self):
        alt = lauf("20261201-090000-gross", "gross", [karte(i, 1.0) for i in "abcd"], version="v1")
        zs = kb.zeilen([KLEIN, alt])
        self.assertIsNone(kb.paar(zs[aw.schluessel(KLEIN)], zs[aw.schluessel(alt)], 75.0))

    def test_the_recommendation_takes_the_fewest_switches_at_95_percent_the_box_before_claude(self):
        gut = dict(kb.paar(*[kb.zeilen([KLEIN, GROSS])[aw.schluessel(x)] for x in (KLEIN, GROSS)], 75.0), n=10)
        kandidaten = [dict(gut, punkte=0.96, wechsel=0.4, b_modell="gross"), dict(gut, punkte=0.99, wechsel=0.5, b_modell="gross"),
                      dict(gut, punkte=1.0, wechsel=0.1, b_modell="claude-opus"), dict(gut, punkte=1.0, wechsel=0.05, n=2)]
        best = kb.empfehlung(kandidaten)
        self.assertEqual((best["punkte"], best["wechsel"], best["erreicht"]), (0.96, 0.4, True))
        nah = kb.empfehlung([dict(gut, punkte=0.8, wechsel=0.3), dict(gut, punkte=0.9, wechsel=0.6)])
        self.assertEqual((nah["punkte"], nah["erreicht"]), (0.9, False))
        self.assertIsNone(kb.empfehlung([]))

    def test_pareto_names_the_pairs_no_other_beats(self):
        a, b, c = {"punkte": 0.9, "wechsel": 0.2}, {"punkte": 0.8, "wechsel": 0.3}, {"punkte": 1.0, "wechsel": 0.5}
        self.assertEqual(kb.pareto([a, b, c], "wechsel"), [a, c])


class Seite(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.speicher = Speicher(str(Path(self.tmp.name) / "m.db"))
        self.app = server.App(self.speicher, "k" * 32, "p" * 32, "/modelltest")

    def tearDown(self):
        self.tmp.cleanup()

    def seite(self):
        st, _, body = self.app.antwort("GET", "/", {server.PROXY_HEADER: "p" * 32}, b"")
        self.assertEqual(st, 200)
        return body.decode()

    def test_the_overview_says_who_knows_which_pair_and_per_kind_marked_as_computed(self):
        route = lauf("20261209-110000-route", "route:klein>gross", [
            karte(i, 1.0, False, 90, 100, hops=0, modelle=["klein"], art_der_karte="code") for i in "ab"], route=["klein", "gross"],
            preset={"id": "klein", "short": "Klein", "hash": "h-klein"})
        for e in (KLEIN, GROSS, CLAUDE, route):
            self.speicher.lauf_ablegen(json.loads(json.dumps(e)))
        html = self.seite()
        for teil in ("Weiß das Modell, wann es Hilfe braucht?", "behalten · falsch (verpasst)", "abgegeben · war richtig (verschwendet)",
                     "Alle Modelle in einem Bild", "berechnet aus Einzelläufen, nicht gemessen", "Punkte gegen Wechsel",
                     "Punkte gegen Minuten", "Zum Vergleich: echte Routen, gemessen", "Je Art: wer fängt an, wer hilft?",
                     "Konfiguration und Code", "Grundlage: 2 Aufgaben", "Das sind wenige", "Nur angezeigt"):
            self.assertIn(teil, html)
        self.assertIn("Klein fängt an", html)
        self.assertIn("an Gross", html, "the box's own model before Claude at the same points")
        self.assertNotIn("<script src", html)
        self.assertNotRegex(html.split("<style>", 1)[1], r"#[0-9a-fA-F]{3,6}\b", "only gestaltung's tokens")

    def test_without_any_answer_the_page_says_what_comes(self):
        self.speicher.lauf_ablegen(json.loads(json.dumps(GROSS)))
        html = self.seite()
        self.assertIn("Noch keine Selbsteinschätzung", html)
        self.assertIn("Noch nichts zu berechnen", html)


if __name__ == "__main__":
    unittest.main()
