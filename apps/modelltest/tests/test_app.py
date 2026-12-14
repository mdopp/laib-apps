import json
import re
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import auswertung as aw  # noqa: E402
import server  # noqa: E402
from speicher import Speicher  # noqa: E402

KEY, GEHEIM = "k" * 32, "p" * 32
JETZT = 1796762900.0


def aufgabe(suite, i, punkte, probe=0, **extra):
    t = {"suite": suite, "id": i, "art": extra.pop("art", "code"), "probe": probe, "zeit_s": 120, "von": 1796762709,
         "bis": 1796762829, "zuege": 9, "tokens": {"prompt": 19000, "antwort": 1000}, "bewertung": None}
    if punkte is not None:
        t["bewertung"] = {"punkte": punkte, "wie": "maschine", "details": {}}
    t.update(extra)
    return t


def lauf(lid, modell, aufgaben, datum="2026-12-08T20:45:08+00:00", **extra):
    e = {"format": 1, "id": lid, "datum": datum, "ende": None, "modell": modell, "think": None, "denken": None,
         "skill": None, "web": "an", "modus": "agent", "suiten": {"schwer": {"version": "v2"}},
         "preset": {"id": modell, "short": modell.upper(), "hash": "h-" + modell}, "vollstaendig": True, "aufgaben": aufgaben}
    e.update(extra)
    return e


class Kopf(dict):
    def get(self, k, d=None):
        for kk, v in self.items():
            if kk.lower() == k.lower():
                return v
        return d


class Basis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.speicher = Speicher(str(Path(self.tmp.name) / "m.db"))
        self.app = server.App(self.speicher, KEY, GEHEIM, "/modelltest", uhr=lambda: JETZT)
        self.app.homes = "https://www.example.org"

    def tearDown(self):
        self.tmp.cleanup()

    def post(self, pfad, d, key=KEY):
        k = Kopf({"Authorization": "Bearer " + key}) if key is not None else Kopf()
        return self.app.antwort("POST", pfad, k, json.dumps(d).encode())

    def get(self, pfad, geheim=GEHEIM):
        st, typ, body = self.app.antwort("GET", pfad, Kopf({server.PROXY_HEADER: geheim}) if geheim else Kopf(), b"")
        return st, body.decode()


class Annehmen(Basis):
    def test_a_run_sent_by_the_werkstatt_is_on_the_page(self):   # Ablauf A-1
        st, _, _ = self.post("/api/lauf", lauf("20261208-204508-qwen4-q4-agent", "qwen4-q4", [aufgabe("schwer", "csv", 1.0)]))
        self.assertEqual(st, 200)
        st, html = self.get("/")
        self.assertEqual(st, 200)
        self.assertIn("Qwen 4 Q4", html, "one name per preset, whatever its short name says")
        self.assertIn("<span class=bv>100 %</span>", html)

    def test_the_same_run_again_replaces_it(self):   # Ablauf A-1
        lid = "20261208-204508-qwen4-q4-agent"
        self.post("/api/lauf", lauf(lid, "qwen4-q4", [aufgabe("schwer", "csv", None)], vollstaendig=False))
        self.post("/api/lauf", lauf(lid, "qwen4-q4", [aufgabe("schwer", "csv", 0.5), aufgabe("schwer", "sql", 1.0)]))
        self.assertEqual(len(self.speicher.laeufe()), 1)
        self.assertEqual(len(self.speicher.lauf(lid)["aufgaben"]), 2)

    def test_without_the_key_nothing_is_written(self):   # Ablauf A-2
        d = lauf("20261208-204508-x-agent", "x", [])
        self.assertEqual(self.post("/api/lauf", d, key="falsch")[0], 401)
        self.assertEqual(self.post("/api/lauf", d, key=None)[0], 401)
        self.assertEqual(self.post("/api/fortschritt", {"laeuft": True}, key="falsch")[0], 401)
        self.assertEqual(self.speicher.laeufe(), [])
        ohne = server.App(self.speicher, "", GEHEIM, "")
        self.assertEqual(ohne.antwort("POST", "/api/lauf", Kopf({"Authorization": "Bearer "}), b"{}")[0], 503)

    def test_what_is_not_a_run_is_refused(self):   # Ablauf A-2
        self.assertEqual(self.post("/api/lauf", {"id": "../../x", "format": 1, "aufgaben": []})[0], 422)
        self.assertEqual(self.post("/api/lauf", {"id": "20261208-204508-x", "format": 2, "aufgaben": []})[0], 422)
        self.assertEqual(self.app.antwort("POST", "/api/lauf", Kopf({"Authorization": "Bearer " + KEY}), b"nein")[0], 400)
        self.assertEqual(self.post("/api/fortschritt", [1])[0], 400)


class Zugang(Basis):
    def test_pages_answer_only_through_the_login(self):   # Ablauf A-7
        for p in ("/", "/stand.json", "/lauf/20261208-204508-x", "/details", "/gestaltung.css"):
            self.assertEqual(self.get(p, geheim=None)[0], 403, p)
            self.assertEqual(self.get(p, geheim="falsch")[0], 403, p)
        self.assertEqual(self.app.antwort("GET", "/healthz", Kopf(), b"")[0], 200)
        ohne = server.App(self.speicher, KEY, "", "")
        self.assertEqual(ohne.antwort("GET", "/", Kopf({server.PROXY_HEADER: ""}), b"")[0], 403)

    def test_links_stay_on_the_path(self):   # Ablauf A-7
        self.post("/api/lauf", lauf("20261208-204508-q-agent", "q", [aufgabe("schwer", "csv", 1.0)]))
        _, html = self.get("/")
        self.assertIn("href='/modelltest/gestaltung.css'", html)
        self.assertIn("href='/modelltest/planen'", html)
        self.assertIn("data-stand='/modelltest/stand.json'", html)
        self.assertNotIn("http://", html.split("<script>")[0])
        self.assertNotIn("https://", html)

    def test_a_models_words_are_escaped(self):   # Ablauf A-7
        self.post("/api/lauf", lauf("20261208-204508-q-agent", "<script>x</script>",
                                    [aufgabe("schwer", "<img>", 0.0, fehler="<b>kaputt</b>")], preset={}))
        self.post("/api/fortschritt", {"laeuft": True, "modell": "<i>m</i>", "suiten": ["schwer"], "n": 1, "von": 2,
                                       "aufgabe": {"suite": "schwer", "id": "a", "titel": "<b>t</b>", "karte": "t_1'><x"}})
        _, html = self.get("/")
        self.assertNotIn("<script>x</script>", html)
        self.assertNotIn("<i>m</i>", html)
        self.assertIn("<b>&lt;i&gt;m&lt;/i&gt;</b>", html)
        self.assertNotIn("t_1'><x", html)

    def test_only_colours_of_gestaltung(self):   # Ablauf A-7
        import re
        import seite
        self.assertIsNone(re.search(r"#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(", seite.STIL + seite.SKRIPT))


class Fortschritt(Basis):
    """owner 2026-12-10: „welche Tests gerade laufen / ausstehen muss klarer dargestellt werden“"""

    def laeuft(self, **extra):
        d = {"laeuft": True, "lauf": "20261208-204508-bonsai-agent", "modell": "bonsai-27b", "suiten": ["schwer"],
             "bedingungen": "agent · Denken wie die Arbeiter · mit Websuche", "n": 2, "von": 13, "wiederholungen": 1,
             "aufgabe": {"suite": "schwer", "id": "sql", "titel": "Schreibe eine SQL-Abfrage.", "probe": 0,
                         "seit": JETZT - 300, "karte": "t_9"},
             "start": JETZT - 3600, "plan": None, "danach": []}
        d.update(extra)
        self.assertEqual(self.post("/api/fortschritt", d)[0], 200)

    def block(self):
        st, body = self.get("/stand.json")
        self.assertEqual(st, 200)
        j = json.loads(body)
        self.assertEqual(set(j), {"laeuft", "wartet", "html"}, "the poll carries the block and when to look again, nothing more")
        return j

    def test_what_runs_now_in_one_line_a_tap_opens_its_card(self):   # Ablauf A-3
        self.laeuft()
        j = self.block()
        self.assertTrue(j["laeuft"])
        self.assertIn("<a class=jetzt href='https://www.example.org/auftraege/t_9'>Läuft: <b>Bonsai 27B</b> · Knifflig 2/13 · "
                      f"<span data-seit='{JETZT - 3600:.0f}'>1 h 0 min</span></a>", j["html"])
        for weg in ("SQL-Abfrage", "Diese Aufgabe seit", "von Hand gestartet", "Karte wird gerade angelegt", "<progress",
                    "<h3>", "Letzte 24 Stunden"):
            self.assertNotIn(weg, j["html"], "the owner 2026-12-11: one short line, no task text, no second time")
        _, html = self.get("/", )
        self.assertLess(html.index("id=tests"), html.index("id=ergebnisse"), "first, before any result")
        self.assertIn("data-laeuft='1'", html)
        self.laeuft(plan=3, wiederholungen=3, aufgabe={"suite": "schwer", "id": "sql", "probe": 1, "seit": JETZT})
        h = self.block()["html"]
        self.assertIn("<span class=jetzt>Läuft: <b>Bonsai 27B</b>", h, "no card yet: no link")

    def test_a_model_without_a_preset_is_named_as_its_runs_are(self):   # Ablauf A-3
        d = lauf("20261210-100000-inkling-agent", "inkling-2-mini", [aufgabe("schwer", "csv", 1.0)],
                 preset={"short": "Inkling 2 Mini"})
        self.assertEqual(self.post("/api/lauf", d)[0], 200)
        self.laeuft(modell="inkling-2-mini", suiten=["spiele"], n=1, von=2)
        self.assertIn("Läuft: <b>Inkling 2 Mini</b> · Spiele 1/2", self.block()["html"])

    def test_a_task_past_an_hour_is_said(self):   # Ablauf A-3
        self.laeuft(aufgabe={"suite": "schwer", "id": "a", "probe": 0, "seit": JETZT - 2 * 3600})
        self.assertIn("<span class=schlecht>hängt wohl</span>", self.block()["html"])

    def test_nothing_running_nothing_waiting_nothing_failed_shows_nothing(self):   # Ablauf A-3, A-5, A-6
        j = self.block()
        self.assertEqual((j["laeuft"], j["html"]), (False, ""))
        self.post("/api/lauf", lauf("20261208-100000-gut-agent", "qwen4-q4", [aufgabe("schwer", "a", 1.0)],
                                    ende=datetime.fromtimestamp(JETZT - 60).astimezone().isoformat()))
        self.assertEqual(self.block()["html"], "", "a run that ended well is not said")
        self.assertIn("<div id=tests-innen></div>", self.get("/")[1])

    def test_what_waits_in_order_names_only(self):   # Ablauf A-5
        self.speicher.planen([{"modell": "qwen4-q4", "art": "einfach", "suite": "schwer", "wiederholungen": 1},
                              {"modell": "bonsai-27b", "art": "leiter", "suite": "alle", "wiederholungen": 3}])
        self.assertIn("<span class=danach>Geplant: Qwen 4 Q4, Bonsai 27B</span>", self.block()["html"])
        self.post("/api/modelle", {"modelle": [{"id": "bonsai-27b"}, {"id": "neu-1", "short": "Neu"}]})
        self.laeuft(danach=["neu-1"])
        self.assertIn("<span class=danach>danach: Neu, Qwen 4 Q4, Bonsai 27B</span>", self.block()["html"])
        self.speicher.planen([{"modell": "gemma-4-12b", "art": "einfach", "suite": "schwer", "wiederholungen": 1}])
        self.assertIn("danach: Neu, Qwen 4 Q4, Bonsai 27B +1</span>", self.block()["html"])

    def test_the_last_days_failures_in_one_line_the_newest_with_its_reason(self):   # Ablauf A-6
        iso = lambda s: datetime.fromtimestamp(JETZT - s).astimezone().isoformat()   # noqa: E731
        self.post("/api/lauf", lauf("20261208-100000-gut-agent", "qwen4-q4", [aufgabe("schwer", "a", 1.0)],
                                    datum=iso(7200), ende=iso(3600)))
        self.post("/api/lauf", lauf("20261208-110000-halb-agent", "bonsai-27b", [aufgabe("schwer", "a", 1.0)],
                                    datum=iso(7200), ende=iso(1800), vollstaendig=False, abbruch="abgebrochen nach 1 von 14 Aufgaben"))
        self.post("/api/lauf", lauf("20261207-110000-alt-agent", "gemma-4-12b", [aufgabe("schwer", "a", None, fehler="kaputt")],
                                    datum=iso(30 * 3600), ende=iso(25 * 3600)))
        h = self.block()["html"]
        uhr = datetime.fromtimestamp(JETZT - 1800).astimezone().strftime("%H:%M")
        self.assertIn(f"<span class=schlecht>Fehler: Bonsai 27B, Knifflig, {uhr}, abgebrochen nach 1 von 14 Aufgaben</span>", h)
        for weg in ("Qwen 4 Q4", "Gemma", "weitere"):
            self.assertNotIn(weg, h, "a run that ended well, one older than 24 hours: not said")
        self.post("/api/modelle", {"modelle": [{"id": "inkling-2-mini", "short": "Inkling 2 Mini"}]})
        self.post("/api/fortschritt", {"laeuft": False, "modell": "inkling-2-mini", "suiten": ["spiele"],
                                       "abgelehnt": "Die Grafikkarte kennt das Modell inkling auf dieser Box nicht.", "ende": iso(60)})
        h = self.block()["html"]
        self.assertIn("Fehler: Inkling 2 Mini, Spiele, ", h, "the newest")
        self.assertIn("Die Grafikkarte kennt das Modell inkling …</span> <span class=muted>(+1 weitere)</span>", h,
                      "six words of its reason, how many more")
        self.speicher.planen([{"modell": "qwen3.6-35b-a3b", "art": "leiter", "suite": "schwer", "wiederholungen": 1}])
        self.post("/api/plan/1", {"status": "fehler", "satz": "Die Grafikkarte ist belegt: bote"})
        h = self.block()["html"]
        self.assertIn("(+2 weitere)", h, "a planned item that ended without a run counts too")
        self.assertEqual(h.count("<p>"), 1, "one line")

    def test_an_old_link_lands_on_the_overview(self):   # Ablauf A-6
        for p in ("/details", "/details?suite=schwer", "/lauf/20261208-204508-q-agent"):
            st, typ, body = self.app.antwort("GET", p, Kopf({server.PROXY_HEADER: GEHEIM}), b"")
            self.assertEqual((st, body), (303, b"/modelltest/"), p)


class Ergebnisse(Basis):
    """owner 2026-12-10: „die Zahlen sind wertlos … Weniger ist mehr“: only whole suites at today's version"""

    def laeufe(self):
        ids = ("a", "b", "c")
        return [lauf("20261208-100000-gross-agent", "gross", [aufgabe("schwer", i, 1.0) for i in ids]),
                lauf("20261208-110000-klein-agent", "klein", [aufgabe("schwer", i, p) for i, p in zip(ids, (1.0, 1.0, 0.4), strict=True)]),
                lauf("20261208-120000-teil-agent", "teil", [aufgabe("schwer", "a", 1.0)]),
                lauf("20261208-130000-fehler-agent", "fehler", [aufgabe("schwer", i, 1.0) for i in ids[:2]]
                     + [aufgabe("schwer", "c", None, fehler="Die Spur konnte das Modell nicht laufen lassen")]),
                lauf("20261208-140000-offen-agent", "offen", [aufgabe("schwer", i, None if i == "c" else 1.0) for i in ids]),
                lauf("20261201-120000-alt-agent", "alt", [aufgabe("schwer", i, 1.0) for i in ids], datum="2026-12-01T12:00:00+00:00",
                     suiten={"schwer": {"version": "v1"}}),
                lauf("20261208-150000-claude-opus-agent", "claude-opus", [aufgabe("schwer", i, 1.0) for i in ids], preset={}),
                lauf("20261207-100000-klein-agent", "klein", [aufgabe("schwer", i, 0.0) for i in ids], datum="2026-12-07T10:00:00+00:00")]

    def test_only_whole_suites_at_todays_version_each_with_its_basis(self):   # Ablauf A-4
        teile = aw.ehrlich(self.laeufe())
        self.assertEqual(sorted(x["modell"] for x in teile), ["claude-opus", "gross", "klein"])
        self.assertEqual([x["id"] for x in teile if x["modell"] == "klein"], ["20261208-110000-klein-agent"], "the newest of a setting")
        rows = aw.ergebnisse(teile)["schwer"]
        self.assertEqual([(r["name"], round(r["anteil"], 2), r["n"], r["proben"]) for r in rows],
                         [("GROSS", 1.0, 3, 1), ("Claude Opus", 1.0, 3, 1), ("KLEIN", 0.8, 3, 1)])
        for x in self.laeufe():
            self.post("/api/lauf", x)
        _, html = self.get("/")
        teil = html.split("id=ergebnisse", 1)[1].split("Wie gezählt wird", 1)[0]
        for s in ("Knifflige Aufträge <span class='klein muted'>· 3 Aufgaben (eine = 33 Pkt.)</span>", "<span class=bn>KLEIN</span>",
                  "<span class=bv>80 %</span>", "KLEIN: 2,4 von 3 Punkten, 3 Aufgaben, 08.12.", "Claude Opus (im Netz)"):
            self.assertIn(s, teil)
        for s in ("TEIL", "FEHLER", "OFFEN", "ALT"):
            self.assertNotIn(s, teil, "a partial run, an error, an unscored task, an older version: not counted")
        self.assertIn("5 ältere oder unvollständige Tests zählen deshalb nicht.", html)

    def test_a_suite_shows_its_best_box_models_and_claude_the_rest_folded(self):   # Ablauf A-4
        import seite
        r = lambda n, a, c=False: {"name": n, "anteil": a, "punkte": a * 20, "n": 20, "proben": 1, "datum": None, "claude": c}   # noqa: E731
        h = seite.suite_html("schwer", [r("Claude", 0.99, True), r("A", 0.9), r("B", 0.8), r("C", 0.7), r("Claude 2", 0.6, True)])
        oben, rest = h.split("<details>", 1)
        self.assertEqual(re.findall(r"<span class=bn>([^<(]+)", oben), ["Claude ", "A", "B"])
        self.assertIn("<summary>+ 2 weitere</summary>", rest)
        self.assertIn("· 20 Aufgaben</span></h3>", oben, "n once, no points per task above 10 tasks")
        self.assertNotIn("<details>", seite.suite_html("schwer", [r("A", 0.9), r("B", 0.8), r("C", 0.7)]), "three: all shown")

    def test_a_game_counts_only_scored_with_its_core_as_a_gate(self):   # Ablauf A-4; laib#1542
        kern = {"punkte": 0.6, "wie": "beide", "details": {"kern": {"welt_sichtbar": True}}}
        vorher = {"punkte": 0.4, "wie": "maschine", "details": {}}
        spiel = lambda lid, m, b: lauf(lid, m, [aufgabe("spiele", "voxel", None, art="spiel", bewertung=b)],   # noqa: E731
                                       suiten={"spiele": {"version": "s1"}})
        teile = aw.ehrlich([spiel("20261210-100000-a-agent", "neu", kern), spiel("20261210-090000-b-agent", "vorher", vorher)])
        self.assertEqual([x["modell"] for x in teile], ["neu"])

    def test_a_game_counts_only_under_todays_prompt_and_gate(self):   # Ablauf A-4; laib#1542, #1546
        kern = lambda p: {"punkte": p, "wie": "beide", "details": {"kern": {"welt_sichtbar": True}}}   # noqa: E731
        spiel = lambda lid, m, p, pruefer, datum: lauf(lid, m, [aufgabe("spiele", i, None, art="spiel", bewertung=kern(p))   # noqa: E731
                                                                for i in ("voxel", "flipper")],
                                                       suiten={"spiele": {"version": "s1"}}, pruefer=pruefer, datum=datum)
        laeufe = [spiel("20261210-121246-a-agent", "inkling", 0.1, "f12b", "2026-12-10T12:12:46+00:00"),
                  spiel("20261210-180153-a-agent", "inkling", 0.9, "a69a", "2026-12-10T18:01:53+00:00"),
                  spiel("20261210-153446-b-agent", "qwen", 0.6, "a69a", "2026-12-10T15:34:46+00:00"),
                  spiel("20261210-221859-a-agent", "inkling", 0.5, "3881", "2026-12-10T22:18:59+00:00"),
                  lauf("20261210-230000-c-agent", "gross", [aufgabe("schwer", "a", 1.0)], pruefer="alt", datum="2026-12-10T23:00:00+00:00")]
        teile = aw.ehrlich(laeufe, {"spiele": {"version": "s1", "aufgaben": [{"id": "voxel"}, {"id": "flipper"}]}})
        self.assertEqual(sorted((x["modell"], x["id"][:15]) for x in teile), [("gross", "20261210-230000"), ("inkling", "20261210-221859")],
                         "a game under an older prompt or gate drops out; another suite does not follow the checker")
        self.assertEqual(aw.ergebnisse(teile)["spiele"][0]["anteil"], 0.5)

    def test_a_run_over_several_suites_counts_per_suite(self):   # Ablauf A-4
        x = lauf("20261208-100000-q-agent", "q", [aufgabe("schwer", "a", 1.0), aufgabe("real", "r", 0.5),
                                                   aufgabe("real", "s", None, fehler="kaputt")],
                 suiten={"schwer": {"version": "v2"}, "real": {"version": "r1"}})
        self.assertEqual([list(t["suiten"]) for t in aw.ehrlich([x])], [["schwer"]])

    def test_without_a_whole_suite_the_page_says_what_comes(self):   # Ablauf A-4
        katalog = {"schwer": {"version": "v2", "aufgaben": [{"id": "a"}, {"id": "b"}]}}
        self.post("/api/lauf", lauf("20261208-120000-teil-agent", "teil", [aufgabe("schwer", "a", 1.0)], vollstaendig=False,
                                    katalog=katalog))
        self.post("/api/lauf", lauf("20261208-130000-voll-agent", "voll", [aufgabe("schwer", i, 1.0) for i in "ab"]))
        self.assertNotIn("TEIL", self.get("/")[1].split("id=ergebnisse", 1)[1])
        self.speicher.lauf_loeschen("20261208-130000-voll-agent")
        self.assertIn("Noch kein vollständiger Test", self.get("/")[1])


if __name__ == "__main__":
    unittest.main()


class Planen(Basis):
    """the owner's queue (2026-12-09): choose models and the kind of run, „Planen“; the Werkstatt takes it at night"""

    def form(self, text, geheim=GEHEIM, herkunft="same-origin"):
        k = Kopf({server.PROXY_HEADER: geheim, "Content-Type": "application/x-www-form-urlencoded"})
        if herkunft:
            k["Sec-Fetch-Site"] = herkunft
        return self.app.antwort("POST", "/planen", k, text.encode())

    def setUp(self):
        super().setUp()
        self.post("/api/lauf", lauf("20261208-204508-qwen4-q4-agent", "qwen4-q4", [aufgabe("schwer", "csv", 1.0)]))
        self.post("/api/lauf", lauf("20261208-214508-claude-opus-agent", "claude-opus", [aufgabe("schwer", "csv", 1.0)]))
        self.post("/api/lauf", lauf("20261208-224508-qwen4-q3-d4-agent", "qwen4-q3-d4", [aufgabe("schwer", "csv", 1.0)]))
        self.post("/api/modelle", {"modelle": [{"id": "qwen4-q4", "short": "Qwen 4 Q4"}]})

    def test_the_page_offers_the_models_llama_has_and_says_when_the_werkstatt_takes_the_list(self):
        self.assertEqual(self.post("/api/modelle", {"modelle": [{"id": "bonsai-27b", "label": "Bonsai 27B (Test)"},
                                                                {"id": "haus-m", "short": "Haus", "household": True}]})[0], 200)
        st, html = self.get("/planen")
        self.assertEqual(st, 200)
        for m in ("value='bonsai-27b'", "Bonsai 27B", "das Modell des Haushalts"):
            self.assertIn(m, html)
        self.assertNotIn("value='claude-opus'", html, "a ladder runs on the box only")
        # 2026-12-10: a preset llama no longer has, offered because an old run used it, was planned and refused at night
        self.assertNotIn("value='qwen4-q3-d4'", html)
        self.assertNotIn("value='qwen4-q4'", html, "only what the Werkstatt sent last")
        self.assertIn("ab dem nächsten Werkstatt-Update abgearbeitet", html)
        self.assertIn("Durchgang 1: Leiter im selben Modell", html)
        self.assertEqual(self.get("/planen", geheim=None)[0], 403)
        st, html = self.get("/")
        self.assertIn("/modelltest/planen", html)

    def test_planen_queues_one_item_per_model_and_the_werkstatt_takes_them(self):
        st, typ, body = self.form("modell=qwen4-q4&modell=qwen4-q4&art=leiter&suite=schwer&wiederholungen=1&planen=1")
        self.assertEqual((st, body), (303, b"/modelltest/planen?neu=1"))
        self.post("/api/modelle", {"modelle": [{"id": "bonsai-27b"}, {"id": "qwen4-q4", "short": "Qwen 4 Q4"}]})
        st, _, _ = self.form("modell=bonsai-27b&art=leiter_pruefer&pruefer=qwen4-q4&suite=real&wiederholungen=2")
        self.assertEqual(st, 303)
        self.assertIn("1 Test geplant.", self.get("/planen?neu=1")[1])
        st, _, body = self.app.antwort("GET", "/api/plan", Kopf({"Authorization": "Bearer " + KEY}), b"")
        plan = json.loads(body)["plan"]
        self.assertEqual([(x["nr"], x["modell"], x["art"], x["pruefer"], x["suite"], x["wiederholungen"], x["status"]) for x in plan],
                         [(1, "qwen4-q4", "leiter", None, "schwer", 1, "geplant"), (2, "bonsai-27b", "leiter_pruefer", "qwen4-q4", "real", 2, "geplant")])
        html = self.get("/planen")[1]
        self.assertIn("Zuletzt nachgesehen", html)
        self.assertNotIn("ab dem nächsten Werkstatt-Update", html)
        self.assertIn("Durchgang 2: Leiter mit Prüfer, prüft Qwen 4 Q4", html)
        self.assertEqual(self.app.antwort("GET", "/api/plan", Kopf(), b"")[0], 401)

    def test_each_item_shows_waiting_running_with_its_task_done_or_failed(self):
        self.form("modell=qwen4-q4&art=einfach&suite=schwer&wiederholungen=1")
        self.form("modell=qwen4-q4&art=leiter&suite=offen&wiederholungen=1")
        self.form("modell=qwen4-q4&art=leiter&suite=real&wiederholungen=1")
        self.assertEqual(self.post("/api/plan/1", {"status": "laeuft"})[0], 200)
        self.post("/api/fortschritt", {"laeuft": True, "plan": 1, "n": 3, "von": 13, "modell": "Qwen 4 Q4"})
        html = self.get("/planen")[1]
        self.assertIn("läuft: Aufgabe 3 von 13", html)
        self.assertIn("Herausnehmen", html)
        self.post("/api/plan/1", {"status": "fertig", "lauf": "20261208-204508-qwen4-q4-agent", "satz": None})
        self.post("/api/plan/2", {"status": "fehler", "satz": "Die Grafikkarte ist belegt: bote"})
        html = self.get("/planen")[1]
        self.assertNotIn("/modelltest/lauf/", html, "a run's page is gone (owner 2026-12-10)")
        self.assertIn("Die Grafikkarte ist belegt: bote", html)
        self.assertEqual(self.post("/api/plan/9", {"status": "fertig"})[0], 404)
        self.assertEqual(self.post("/api/plan/1", {"status": "gelöscht"})[0], 422)
        self.assertEqual(self.post("/api/plan/1", {"status": "fertig", "lauf": "../x"})[0], 422)
        self.post("/api/modelle", {"modelle": [{"id": "bonsai-27b"}]})   # llama no longer has qwen4-q4: the waiting item says so
        self.assertIn("Die Grafikkarte hat dieses Modell nicht mehr: nimm es heraus.", self.get("/planen")[1])
        self.assertEqual(self.form("weg=1")[0], 303)   # done: stays
        self.assertEqual(self.form("weg=3")[0], 303)   # waiting: out
        self.assertEqual([x["nr"] for x in self.speicher.plan()], [1, 2])

    def test_a_wrong_form_says_why_and_another_site_cannot_plan(self):
        st, _, body = self.form("art=leiter&suite=schwer&wiederholungen=1")
        self.assertEqual(st, 400)
        self.assertIn("Wähle mindestens ein Modell.", body.decode())
        self.assertIn("Wähle für Durchgang 2", self.form("modell=qwen4-q4&art=leiter_pruefer&suite=schwer&wiederholungen=1")[2].decode())
        self.assertEqual(self.form("modell=claude-opus&art=leiter&suite=schwer&wiederholungen=1")[0], 400, "not offered, not taken")
        st, _, body = self.form("modell=qwen4-q4&modell=qwen4-q3-d4&art=leiter&suite=schwer&wiederholungen=1")
        self.assertEqual(st, 400)
        self.assertIn("Die Grafikkarte hat qwen4-q3-d4 nicht mehr.", body.decode(), "said, not silently dropped")
        self.assertEqual(self.form("modell=qwen4-q4&art=x&suite=schwer&wiederholungen=1")[0], 400)
        self.assertEqual(self.form("modell=qwen4-q4&art=leiter&suite=schwer&wiederholungen=9")[0], 400)
        self.assertEqual(self.form("modell=qwen4-q4&art=leiter&suite=schwer", herkunft="cross-site")[0], 403)
        self.assertEqual(self.form("modell=qwen4-q4&art=leiter&suite=schwer", geheim="falsch")[0], 403)
        k = Kopf({server.PROXY_HEADER: GEHEIM, "Origin": "https://evil.example", "Host": "apps.example"})
        self.assertEqual(self.app.antwort("POST", "/planen", k, b"modell=qwen4-q4")[0], 403)
        self.assertEqual(self.speicher.plan(), [])
        self.assertEqual(self.app.antwort("POST", "/details", Kopf({server.PROXY_HEADER: GEHEIM}), b"")[0], 405)


class Aufgaben(Basis):
    """the tasks as the model reads them, how they are scored, how each model did; a card to talk one over"""

    def test_the_catalogue_comes_with_a_run_and_the_page_shows_each_task_with_its_results(self):
        kat = {"schwer": {"version": "v2", "aufgaben": [
            {"id": "csv", "titel": "Eine CSV zusammenfassen.", "art": "code", "wie": "Maschine: verdeckte Fälle", "auftrag": "Was: <CSV>"},
            {"id": "dns", "titel": "DNS erklären.", "art": "rubrik", "wie": "Richter", "rubrik": {"muss": ["nennt TTL"], "nicht": ["erfindet"]},
             "auftrag": "Was: DNS"}]}}
        self.post("/api/lauf", lauf("20261208-204508-qwen4-q4-agent", "qwen4-q4",
                                    [aufgabe("schwer", "csv", 1.0), aufgabe("schwer", "dns", 0.5)], katalog=kat))
        self.post("/api/lauf", lauf("20261208-214508-bonsai-agent", "bonsai", [aufgabe("schwer", "csv", 0.0)]))
        self.assertNotIn("katalog", self.speicher.lauf("20261208-204508-qwen4-q4-agent"), "the run is stored without it")
        k = Kopf({server.PROXY_HEADER: GEHEIM, "X-Forwarded-Host": "apps.example.org"})
        st, _, body = self.app.antwort("GET", "/aufgaben", k, b"")
        html = body.decode()
        self.assertEqual(st, 200)
        self.assertIn("Eine CSV zusammenfassen.", html)
        self.assertIn("Was: &lt;CSV&gt;", html)
        self.assertIn("muss: nennt TTL", html)
        self.assertIn("darf nicht: erfindet", html)
        self.assertIn("class='ae g' title='100 %'>Qwen 4 Q4", html)
        self.assertIn("class='ae r' title='0 %'>BONSAI", html)
        self.assertIn("class='ae w' title='50 %'>Qwen 4 Q4", html)
        self.assertIn("https://www.example.org/neuer-auftrag?text=Modelltest-Aufgabe%20schwer/csv", html)
        self.assertIn("suiten/schwer.py", html)
        self.assertEqual(self.get("/aufgaben", geheim=None)[0], 403)

    def test_each_task_shows_its_folder_what_is_expected_and_every_models_answer(self):
        """owner 2026-12-10: „fehlen da Anhänge und Antworten?“"""
        kat = {"schwer": {"version": "v2", "aufgaben": [
            {"id": "muell", "titel": "Abholtage.", "art": "code", "wie": "Maschine", "auftrag": "Was: Termine",
             "ordner": {"ergebnis": "loesung.py", "pruefe": {"pruefung": "code", "datei": "loesung.py", "faelle": ["assert abholtage(1) == [1]"]}},
             "erwartet": {"tests": ["assert abholtage(1) == [1]", "assert abholtage(2) == []"], "referenz": "Die Lösung <des Besitzers>"}},
            {"id": "dns", "titel": "DNS.", "art": "rubrik", "wie": "Richter", "auftrag": "Was: DNS", "erwartet": {"soll": 354}}]}}
        richter = {"muss": {"M1": {"erfuellt": True, "grund": "nennt die Ursache"}}, "nicht": {"N1": {"verletzt": True, "grund": "rät"}},
                   "gesamt": "halb richtig"}
        self.post("/api/lauf", lauf("20261208-204508-qwen4-q4-agent", "qwen4-q4", [
            aufgabe("schwer", "muell", 0.5, antwort_text="def abholtage(n): return [n]", antwort_bild="iVBORw==",
                    antwort_erste_text="def abholtage(n): pass", bewertung={"punkte": 0.5, "details": {"faelle": {"Fall 1": True, "Fall 2": False}}}),
            aufgabe("schwer", "dns", 0.5, art="rubrik", bewertung={"punkte": 0.5, "details": richter})], katalog=kat))
        self.post("/api/lauf", lauf("20261208-214508-bonsai-agent", "bonsai", [aufgabe("schwer", "muell", 0.0)]))
        html = self.get("/aufgaben")[1]
        for teil in ("Im Ordner: pruefe.py, Ergebnis in loesung.py", "Keine Anhänge", "Der eine sichtbare Fall",
                     "Was erwartet wird", "Verdeckte Testfälle", "assert abholtage(2) == []", "Referenzlösung des Besitzers",
                     "Die Lösung &lt;des Besitzers&gt;", "Richtige Antwort</dt><dd>354",
                     "Antworten (2)", "Qwen 4 Q4 · 50 %", "def abholtage(n): return [n]", "src='data:image/png;base64,iVBORw=='",
                     "Erste Antwort, vor der Leiter", "✓ Fall 1", "✗ Fall 2", "✓ muss M1", "✗ nicht N1", "halb richtig",
                     "BONSAI · 0 %", "Antwort nicht übertragen"):
            self.assertIn(teil, html)
        self.assertEqual(html.count("<details class=ant>"), 3)

    def test_without_a_catalogue_the_page_says_when_it_comes(self):
        self.assertIn("mit ihrem nächsten Test", self.get("/aufgaben")[1])


class JetztStarten(Planen):
    """„Jetzt starten“ (owner 2026-12-11: „Ich kann im Interface leider nicht sagen, dass ein Modell alle Tests JETZT
    durchführen soll.“), „Alle Gruppen“ and „Entfernen“ (the same day: „Und Modell löschen sollte auch noch möglich
    sein.“)"""

    def setUp(self):
        super().setUp()
        self.post("/api/modelle", {"modelle": [{"id": "qwen4-q4", "short": "Qwen 4 Q4"}, {"id": "bonsai-27b", "short": "Bonsai 27B"},
                                               {"id": "haus-m", "short": "Haus", "household": True}]})

    def werkstatt_plan(self):
        return json.loads(self.app.antwort("GET", "/api/plan", Kopf({"Authorization": "Bearer " + KEY}), b"")[2])["plan"]

    def zeile(self):
        st, body = self.get("/stand.json")
        self.assertEqual(st, 200)
        return json.loads(body)

    def test_jetzt_starten_queues_in_the_tick_order_and_the_overview_says_it_starts(self):   # Ablauf A-17
        self.form("modell=nacht-x&art=einfach&suite=schwer&wiederholungen=1&planen=1")   # not offered: refused, nothing queued
        self.form("modell=qwen4-q4&art=einfach&suite=schwer&wiederholungen=1&planen=1")   # the night's
        st, _, body = self.form("modell=bonsai-27b&modell=qwen4-q4&reihe=qwen4-q4,bonsai-27b&art=einfach&suite=real&wiederholungen=1&sofort=1")
        self.assertEqual((st, body), (303, b"/modelltest/"), "to the overview, where the top line is")
        plan = self.werkstatt_plan()
        self.assertEqual([(x["nr"], x["modell"], x["sofort"]) for x in plan], [(1, "qwen4-q4", None), (2, "qwen4-q4", True), (3, "bonsai-27b", True)])
        j = self.zeile()
        self.assertTrue(j["wartet"], "the page looks every 10 s until it runs")
        self.assertIn("Startet gleich: <b>Qwen 4 Q4</b> · Echte Fälle +1 …", j["html"])
        self.assertIn("Geplant: Qwen 4 Q4</span>", j["html"], "the night's item stays the night's")
        st, html = self.get("/planen")
        self.assertIn("<b>startet gleich</b>", html)
        self.assertIn("jetzt gestartet", html)

    def test_the_line_says_why_it_waits_and_when_the_werkstatt_is_silent(self):   # Ablauf A-17
        self.form("modell=qwen4-q4&art=einfach&suite=real&wiederholungen=1&sofort=1")
        self.assertIn("Die Werkstatt hat noch nicht nachgesehen. Der Test bleibt vorgemerkt", self.zeile()["html"])
        self.werkstatt_plan()   # the poller looked
        self.assertEqual(self.post("/api/plan/1", {"status": "geplant", "satz": "Startet, sobald der laufende Test fertig ist (von Hand: inkling-2-mini, basis)."})[0], 200)
        html = self.zeile()["html"]
        self.assertNotIn("nicht nachgesehen", html)
        self.assertIn("Startet, sobald der laufende Test fertig ist (von Hand: inkling-2-mini, basis).", html)
        self.app.uhr = lambda: __import__("time").time() + 600   # ten minutes without a look
        self.assertIn("Die Werkstatt hat seit ", self.zeile()["html"])

    def test_once_it_runs_the_line_is_the_running_one_then_done_or_failed(self):   # Ablauf A-17
        self.form("modell=qwen4-q4&modell=bonsai-27b&art=einfach&suite=real&wiederholungen=1&sofort=1")
        self.post("/api/plan/1", {"status": "laeuft"})
        self.post("/api/fortschritt", {"laeuft": True, "plan": 1, "n": 1, "von": 8, "modell": "qwen4-q4", "suiten": ["real"]})
        j = self.zeile()
        self.assertTrue(j["laeuft"])
        self.assertIn("Läuft: <b>Qwen 4 Q4</b>", j["html"])
        self.assertIn("danach: Bonsai 27B", j["html"])
        self.assertNotIn("Startet gleich", j["html"])
        self.assertEqual(self.post("/api/plan/1", {"status": "geplant", "satz": "zu spät"})[0], 200)
        self.assertEqual(self.speicher.plan()[0]["status"], "laeuft", "a waiting sentence never turns a running item back")
        self.post("/api/plan/1", {"status": "fertig", "lauf": "20261208-204508-qwen4-q4-agent"})
        self.post("/api/plan/2", {"status": "fehler", "satz": "Die Grafikkarte kennt bonsai-27b nicht."})
        self.post("/api/fortschritt", {"laeuft": False})
        self.app.uhr = lambda: __import__("time").time()
        j = self.zeile()
        self.assertFalse(j["wartet"])
        self.assertIn("Fehler: Bonsai 27B, Echte Fälle", j["html"])
        self.assertIn("<span class=gut>fertig</span>", self.get("/planen")[1])

    def test_alle_gruppen_is_one_test_per_suite_for_each_model(self):   # Ablauf A-18
        self.assertIn("Alle Gruppen (jede Sammlung ein Test)", self.get("/planen")[1])
        st, _, _ = self.form("modell=qwen4-q4&modell=bonsai-27b&reihe=bonsai-27b,qwen4-q4&art=einfach&suite=gruppen&wiederholungen=1&sofort=1")
        self.assertEqual(st, 303)
        self.assertEqual([(x["modell"], x["suite"]) for x in self.werkstatt_plan()],
                         [(m, s) for m in ("bonsai-27b", "qwen4-q4") for s in ("basis", "real", "schwer", "offen", "haushalt", "spiele")])

    def test_entfernen_asks_once_queues_one_removal_and_shows_its_card(self):   # Ablauf A-19
        html = self.get("/planen")[1]
        self.assertIn("data-frage='Modell Bonsai 27B entfernen? Es wird von der Box gelöscht, die Testergebnisse bleiben.'", html)
        self.assertEqual(html.count(">Entfernen</button>"), 2, "every model but the household's")
        self.assertEqual(self.form("entfernen=haus-m")[0], 400)
        self.assertIn("Das Modell des Haushalts bleibt immer auf der Box.", self.form("entfernen=haus-m")[2].decode())
        st, _, body = self.form("entfernen=bonsai-27b&art=leiter&suite=schwer")
        self.assertEqual((st, body), (303, b"/modelltest/planen?entfernt=1"))
        self.assertIn("Die Werkstatt legt dir gleich eine Karte zum Freigeben an", self.get("/planen?entfernt=1")[1])
        self.assertIn("wird schon entfernt", self.form("entfernen=bonsai-27b")[2].decode())
        plan = self.werkstatt_plan()
        self.assertEqual([(x["modell"], x["art"], x["status"]) for x in plan], [("bonsai-27b", "entfernen", "geplant")])
        self.assertEqual(self.post("/api/plan/1", {"status": "karte"})[0], 422, "a card has its number")
        self.assertEqual(self.post("/api/plan/1", {"status": "karte", "karte": 871})[0], 200)
        self.assertEqual(self.werkstatt_plan()[0]["karte"], 871, "the Werkstatt asks Laib about its card")
        html = self.get("/planen")[1]
        self.assertIn("Wartet auf deine Freigabe (Karte #871)", html)
        self.assertNotIn("value='bonsai-27b'><span>", html, "not offered for a test while it goes")
        j = self.zeile()
        self.assertNotIn("Bonsai", j["html"], "a removal is no test that waits")
        self.assertFalse(j["wartet"])

    def test_after_the_yes_the_model_is_gone_and_its_results_stay_marked(self):   # Ablauf A-19
        self.post("/api/lauf", lauf("20261208-234508-bonsai-27b-agent", "bonsai-27b", [aufgabe("schwer", "csv", 1.0)]))
        self.assertIn("<span class=bn>Bonsai 27B</span>", self.get("/")[1])
        self.form("entfernen=bonsai-27b")
        self.post("/api/plan/1", {"status": "karte", "karte": 871})
        self.post("/api/modelle", {"modelle": [{"id": "qwen4-q4", "short": "Qwen 4 Q4"}, {"id": "haus-m", "household": True}]})
        self.post("/api/plan/1", {"status": "fertig", "satz": "Das Modell ist nicht mehr auf der Box."})
        html = self.get("/planen")[1]
        self.assertNotIn("value='bonsai-27b'", html)
        self.assertIn("<span class=gut>entfernt</span>", html)
        st, html = self.get("/")
        self.assertIn("<span class=bn>Bonsai 27B <span class=muted>· nicht mehr auf der Box</span>", html, "its results stay, as history")
        self.assertIn("<span class=bn>Claude Opus (im Netz)</span>", html, "Claude is no preset of the box")
        self.assertIn("<span class=bn>Qwen 4 Q4</span>", html)

    def test_a_card_turned_down_is_said(self):   # Ablauf A-19
        self.form("entfernen=bonsai-27b")
        self.post("/api/plan/1", {"status": "karte", "karte": 871})
        self.post("/api/plan/1", {"status": "fehler", "satz": "Du hast die Karte #871 abgelehnt; das Modell bleibt."})
        self.app.uhr = lambda: __import__("time").time()
        self.assertIn("Fehler: Bonsai 27B, Entfernen", self.zeile()["html"])
        self.assertIn("value='bonsai-27b'", self.get("/planen")[1], "offered again")
