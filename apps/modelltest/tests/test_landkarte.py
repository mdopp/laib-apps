"""the router map (owner 2026-12-09): axes 0–100, Claude a dashed line, labels that never overlap"""
import re
import unittest

import landkarte as lk


def k(name, punkte, verschwendet, verpasst, dauer_s=60, n=20, claude=False):
    return {"name": name, "n": n, "punkte": punkte, "verschwendet": verschwendet, "verpasst": verpasst,
            "dauer_s": dauer_s, "claude": claude, "key": name, "modell": name}


DICHT = [k("Qwen 3.6", .84, 0, .28, 57), k("Qwen 4 Q3", .88, 0, .23, 109, n=13),
         k("Qwen 4 Q4", .84, .12, .32, 91), k("Bonsai 27B", .68, .23, .27, 62),
         k("Gemma 4 12B", .63, .04, .54, 36), k("Bonsai 27B · mit Helfer", .70, .25, .25, 70),
         k("Claude Opus", .95, .24, .08, 17, claude=True), k("Claude Sonnet", .94, .5, .04, 12, claude=True)]


class Landkarte(unittest.TestCase):
    def test_both_axes_run_from_0_to_100(self):
        svg = lk.bild(DICHT)
        for v in ("0", "25", "50", "75", "100"):
            self.assertIn(f"text-anchor=middle>{v}</text>", svg)
            self.assertIn(f"text-anchor=end>{v}</text>", svg)
        self.assertEqual(lk.py(0), lk.OBEN + lk.PH)
        self.assertEqual(lk.py(100), lk.OBEN)

    def test_claude_is_a_dashed_line_not_a_bubble(self):
        svg = lk.bild(DICHT)
        self.assertIn("Claude Opus allein: 95 %", svg)
        self.assertIn("Claude Sonnet allein: 94 %", svg)
        self.assertEqual(svg.count("class=claude"), 2)
        self.assertEqual(svg.count("<circle"), 6)
        self.assertNotIn("Claude Opus (", svg)

    def test_each_bubble_says_name_tasks_points_kept_wrong_and_minutes(self):
        svg = lk.bild(DICHT)
        self.assertIn("Qwen 4 Q3 (13 Aufg.)", svg)
        self.assertIn("88 % · behielt Falsches 23 % · 1,8 min", svg)

    def test_labels_never_overlap_each_other_or_leave_the_plane(self):
        belegt = []
        lk._claude(DICHT, belegt)
        lk._blasen(DICHT, belegt)
        boxen = belegt[len(belegt) - 6:]
        for i, (x, y, w, h) in enumerate(boxen):
            self.assertGreaterEqual(x, lk.L)
            self.assertLessEqual(x + w, lk.B - lk.R + .01)
            self.assertGreaterEqual(y, lk.OBEN)
            self.assertLessEqual(y + h, lk.OBEN + lk.PH + .01)
            for bx, by, bw, bh in belegt[:len(belegt) - 6 + i] + boxen[i + 1:]:
                if (bx, by, bw, bh) in boxen[:i + 1]:
                    continue
                self.assertTrue(x + w <= bx or bx + bw <= x or y + h <= by or by + bh <= y, (x, y, bx, by))

    def test_colour_runs_green_to_red_from_tokens_only(self):
        self.assertIn("var(--ok)", lk.farbe(0))
        self.assertIn("var(--bad) 100%", lk.farbe(.7))
        self.assertNotRegex(lk.bild(DICHT), r"#[0-9a-fA-F]{3,6}\b")
        self.assertEqual(lk.farbe(None), "var(--faint)")

    def test_a_single_model_without_time_still_draws(self):
        svg = lk.bild([k("Neu", .5, 0, 0, None)])
        self.assertEqual(len(re.findall("<circle", svg)), 1)
        self.assertIn("50 % · behielt Falsches 0 %", svg)

    def test_labels_follow_their_bubbles_top_to_bottom_so_no_lines_cross(self):
        belegt = []
        lk._claude(DICHT, belegt)
        svg = "".join(lk._blasen(DICHT, belegt))
        namen = re.findall(r"<tspan font-weight='600'>([^<]+)</tspan>", svg)
        self.assertEqual(namen[0], "Qwen 4 Q3 (13 Aufg.)")
        self.assertEqual(namen[-1], "Gemma 4 12B (20 Aufg.)")

    def test_many_models_stay_inside_the_plane(self):
        viele = [k(f"M{i}", .1 + i * .06, 0, .1) for i in range(14)]
        belegt = []
        lk._blasen(viele, belegt)
        self.assertLessEqual(max(y + h for x, y, w, h in belegt[-14:]), lk.OBEN + lk.PH + .01)


class ModellName(unittest.TestCase):
    def test_claude_without_a_preset_is_named_like_the_product(self):
        import auswertung as aw
        self.assertEqual(aw.name({"modell": "claude-opus"}), "Claude Opus")
        self.assertEqual(aw.name({"modell": "qwen4-q4"}), "Qwen 4 Q4")
        self.assertEqual(aw.name({"modell": "qwen4-35b-a3b", "preset": {"short": "Qwen 4"}}), "Qwen 4 Q2", "one name per preset")
        self.assertEqual(aw.name({"modell": "neu-1", "preset": {"short": "Neu"}}), "Neu")
        


class Ebene(unittest.TestCase):
    def test_percent_axis_from_0_and_named_points_numbered_with_a_list(self):
        import kombiseite as ks
        punkte = [{"x": 0, "y": 1.0, "name": "Claude Opus · allein → Qwen 4 Q3", "titel": "a"},
                  {"x": 50, "y": 1.0, "name": "Bonsai 27B · hoch", "titel": "b"},
                  {"x": 1, "y": .99, "name": "Qwen 4 Q4 → Qwen 4", "titel": "c"},
                  {"x": 30, "y": .9, "titel": "d", "leise": True}]
        svg = ks.ebene(punkte, "Punkte gegen Wechsel", "Wechsel", "Punkte, %", 100, lambda v: f"{round(v)}", ideal="ideal")
        self.assertIn("text-anchor=end>0</text>", svg)
        self.assertEqual(re.findall(r"<li>([^<]+)</li>", svg),
                         ["Claude Opus · allein → Qwen 4 Q3", "Bonsai 27B · hoch", "Qwen 4 Q4 → Qwen 4"])
        nummern = re.findall(r"<text class='pl nr' x='([\d.]+)' y='([\d.]+)'", svg)
        self.assertEqual(len(nummern), 3)
        self.assertEqual(len(set(nummern)), 3, "no two numbers in the same place")
        gleich = ks.ebene([dict(punkte[0]), dict(punkte[0], name="Zwei")], "t", "x", "y", 100, str)
        self.assertIn(">1, 2</text>", gleich, "points on the same spot share one label")
