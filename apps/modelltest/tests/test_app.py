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
        st, html = self.get("/details")
        self.assertEqual(st, 200)
        self.assertIn("Qwen 4 Q4", html, "one name per preset, whatever its short name says")
        self.assertIn("1,0 von 1", html)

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
        for p in ("/", "/stand.json", "/lauf/20261208-204508-x", "/gestaltung.css"):
            self.assertEqual(self.get(p, geheim=None)[0], 403, p)
            self.assertEqual(self.get(p, geheim="falsch")[0], 403, p)
        self.assertEqual(self.app.antwort("GET", "/healthz", Kopf(), b"")[0], 200)
        ohne = server.App(self.speicher, KEY, "", "")
        self.assertEqual(ohne.antwort("GET", "/", Kopf({server.PROXY_HEADER: ""}), b"")[0], 403)

    def test_links_stay_on_the_path(self):   # Ablauf A-7
        self.post("/api/lauf", lauf("20261208-204508-q-agent", "q", [aufgabe("schwer", "csv", 1.0)]))
        _, html = self.get("/details")
        self.assertIn("href='/modelltest/gestaltung.css'", html)
        self.assertIn("href='/modelltest/lauf/20261208-204508-q-agent'", html)
        self.assertIn("data-stand='/modelltest/stand.json'", html)
        self.assertNotIn("http://", html.split("<script>")[0])
        self.assertNotIn("https://", html)

    def test_a_models_words_are_escaped(self):   # Ablauf A-7
        self.post("/api/lauf", lauf("20261208-204508-q-agent", "<script>x</script>",
                                    [aufgabe("schwer", "<img>", 0.0, fehler="<b>kaputt</b>")], preset={}))
        _, html = self.get("/")
        self.assertNotIn("<script>x</script>", html)
        _, html = self.get("/lauf/20261208-204508-q-agent")
        self.assertIn("&lt;b&gt;kaputt&lt;/b&gt;", html)

    def test_only_colours_of_gestaltung(self):   # Ablauf A-7
        import re
        import seite
        self.assertIsNone(re.search(r"#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(", seite.STIL + seite.SKRIPT))


class Fortschritt(Basis):
    def test_the_running_task_and_the_finished_ones(self):   # Ablauf A-3
        lid = "20261208-204508-bonsai-agent"
        self.post("/api/lauf", lauf(lid, "bonsai", [aufgabe("schwer", "csv", None, wechsel=[
            {"von": "bonsai", "nach": "qwen4-q4", "signal": "pruefe_rot", "warten_s": 3.5, "laden_s": 40.0}])]))
        self.post("/api/fortschritt", {"laeuft": True, "lauf": lid, "modell": "bonsai", "bedingungen": "agent · Denken hoch",
                                       "n": 2, "von": 13, "aufgabe": {"suite": "schwer", "id": "sql", "probe": 0,
                                                                      "seit": "2026-12-08T20:50:00+00:00"},
                                       "start": "2026-12-08T20:45:08+00:00"})
        st, body = self.get("/stand.json")
        j = json.loads(body)
        self.assertEqual((j["laeuft"], j["n"], j["von"], j["aufgabe"]["id"]), (True, 2, 13, "sql"))
        x = j["fertig"][0]
        self.assertEqual((x["zeit_s"], x["tokens_lesen"], x["tokens_schreiben"], x["zuege"]), (120, 19000, 1000, 9))
        self.assertEqual(x["wechsel"][0]["nach"], "qwen4-q4")
        self.assertIsNone(x["punkte"])        # an agentic run scores at its end
        self.assertFalse(j["haengt"])
        _, html = self.get("/")
        self.assertIn("Aufgabe 2 von 13", html)

    def test_a_task_past_an_hour_is_said(self):   # Ablauf A-3
        self.post("/api/fortschritt", {"laeuft": True, "lauf": "x", "n": 1, "von": 2,
                                       "aufgabe": {"suite": "schwer", "id": "a", "probe": 0, "seit": JETZT - 2 * 3600}})
        self.assertTrue(json.loads(self.get("/stand.json")[1])["haengt"])

    def test_nothing_running(self):   # Ablauf A-3
        self.assertEqual(json.loads(self.get("/stand.json")[1]), {"laeuft": False})
        self.assertIn("Gerade läuft kein Modelltest", self.get("/")[1])
        self.post("/api/fortschritt", {"laeuft": False, "lauf": "x", "modell": "q", "ende": "2026-12-08T21:00:00+00:00"})
        self.assertFalse(json.loads(self.get("/stand.json")[1])["laeuft"])


class Vergleich(Basis):
    def laeufe(self):
        gut = [aufgabe("schwer", i, 1.0, zeit_s=600) for i in ("a", "b", "c")]
        schnell = [aufgabe("schwer", i, p, zeit_s=60) for i, p in (("a", 1.0), ("b", 1.0), ("c", 0.8))]
        schwach = [aufgabe("schwer", i, 0.0, zeit_s=60, art="sql") for i in ("a", "b", "c")]
        return [lauf("20261208-100000-gross-agent", "gross", gut), lauf("20261208-110000-klein-agent", "klein", schnell),
                lauf("20261208-120000-mini-agent", "mini", schwach),
                lauf("20261201-120000-alt-agent", "alt", gut, datum="2026-12-01T12:00:00+00:00", suiten={"schwer": {"version": "v1"}})]

    def test_ranked_by_points_at_todays_version(self):   # Ablauf A-4
        rang = aw.vergleich(self.laeufe())["schwer"]
        self.assertEqual([z["lauf"]["modell"] for z in rang["rang"]], ["gross", "klein", "mini"])
        self.assertEqual([z["lauf"]["modell"] for z in rang["aelter"]], ["alt"])

    def test_which_model_for_me(self):   # Ablauf A-4
        for x in self.laeufe():
            self.post("/api/lauf", x)
        _, html = self.get("/")
        self.assertIn("Welches Modell wofür", html)
        self.assertIn("noch zu wenige Aufgaben (0 von 10)", html, "no winner without self-assessed tasks")
        self.assertIn("<svg class=bb", self.get("/details")[1])

    def test_the_headline_is_the_everyday_setting_on_the_pictures_numbers(self):   # owner 2026-12-09
        ids, k = [str(i) for i in range(10)], {"kalibrierung": {"sicher": 80, "weitergeben": False}}
        laeufe = [lauf("20261208-100000-gross-agent", "gross", [aufgabe("schwer", i, 0.9, zeit_s=600, **k) for i in ids]),
                  lauf("20261208-110000-klein-agent", "klein", [aufgabe("schwer", i, 0.8, zeit_s=60, **k) for i in ids]),
                  lauf("20261208-113000-klein-hoch-agent", "klein", [aufgabe("schwer", i, 1.0, zeit_s=300, **k) for i in ids],
                       denken="hoch"),
                  lauf("20261208-120000-claude-opus-agent", "claude-opus", [aufgabe("schwer", i, 1.0, zeit_s=30, **k) for i in ids])]
        for x in laeufe:
            self.post("/api/lauf", x)
        _, html = self.get("/")
        teil = html.split("id=empfehlung", 1)[1].split("</ul>", 1)[0]
        self.assertIn("<b>GROSS</b> 90 % · 10,0 min · 10 Aufgaben: schwer + echt", teil, "the thinking-high run is never the headline")
        self.assertIn("<span class=muted>· Claude Opus 100 %</span>", teil, "Claude grey beside it")
        self.assertIn("KLEIN · denkt gründlich nach: 100 % auf 10 Aufgaben, 5,0 min", teil, "a second line only")
        self.assertIn(">GROSS 90 %</tspan>", html, "the same number as in the pairs picture")
        bild = {d["name"]: d for d in kb.paarbild(kb.zeilen(laeufe, ("schwer", "real")))["modelle"]}
        self.assertEqual(bild["GROSS"]["punkte"], kb.wofuer(laeufe)[0]["best"]["punkte"])

    def test_a_run_over_part_of_a_suite_is_ranked_apart(self):   # Ablauf A-4
        teil = lauf("20261208-130000-teil-agent", "teil", [aufgabe("schwer", "a", 1.0, zeit_s=10)])
        rang = aw.vergleich(self.laeufe() + [teil])
        self.assertEqual([z["lauf"]["modell"] for z in rang["schwer"]["rang"]], ["gross", "klein", "mini", "teil"])
        self.assertTrue(rang["schwer"]["rang"][-1]["teil"])

    def test_only_a_model_with_all_tasks_is_ranked_the_others_are_named(self):   # owner 2026-12-09
        ids, k = [str(i) for i in range(10)], {"kalibrierung": {"sicher": 80, "weitergeben": False}}
        laeufe = [lauf("20261208-100000-gross-agent", "gross", [aufgabe("schwer", i, 0.9, **k) for i in ids]),
                  lauf("20261208-110000-klein-agent", "klein", [aufgabe("schwer", i, 1.0, **k) for i in ids[:9]]),
                  lauf("20261208-120000-claude-opus-agent", "claude-opus", [aufgabe("schwer", i, 1.0, **k) for i in ids])]
        r = kb.wofuer(laeufe)[0]
        self.assertEqual((r["best"]["name"], r["n"], r["claude"]["name"]), ("GROSS", 10, "Claude Opus"))
        self.assertEqual(r["fehlt"], [("KLEIN", 9, 10)], "9 of 10: not ranked, however good")
        teil = seite.wofuer_html([r])
        self.assertIn("<b>GROSS</b> 90 % · 2,0 min · 10 Aufgaben: schwer + echt", teil)
        self.assertIn("noch nicht vollständig: KLEIN (9 von 10)", teil)

    def test_strengths_and_weaknesses_by_kind(self):   # Ablauf A-4
        st = aw.staerken(aw.vergleich(self.laeufe()))
        self.assertEqual(st[aw.schluessel(self.laeufe()[2])]["schwach"][0][0], "SQL")
        self.assertEqual(st[aw.schluessel(self.laeufe()[0])]["stark"][0][0], "Code mit Tests")

    def test_not_measured_is_a_dash_never_zero(self):   # Ablauf A-4
        x = aufgabe("schwer", "a", 1.0)
        del x["tokens"], x["zuege"]
        s = aw.summe(lauf("20261208-100000-q-agent", "q", [x]), "schwer")
        self.assertIsNone(s["tokens"])
        self.assertIsNone(s["zuege"])
        self.assertIsNone(s["schreiben"])

    def test_filters(self):   # Ablauf A-5
        for x in self.laeufe():
            self.post("/api/lauf", x)
        self.post("/api/lauf", lauf("20261208-130000-ohne-agent", "ohne", [aufgabe("schwer", "a", 1.0)], web="aus", denken="hoch"))
        _, html = self.get("/?web=aus")
        self.assertIn("OHNE", html)
        self.assertNotIn("KLEIN", html)
        _, html = self.get("/?denken=hoch")
        self.assertIn("OHNE", html)
        self.assertNotIn("GROSS", html)
        _, html = self.get("/?suite=haushalt")
        self.assertIn("Kein Test passt zu dieser Auswahl", html)
        self.assertEqual(self.get("/?suite=<x>")[0], 200)   # an unknown value is no filter


class Verlauf(Basis):
    def test_history_and_one_run_in_full(self):   # Ablauf A-6
        x = lauf("20261208-204508-route_a_b-agent", "route:a>b", [aufgabe("schwer", "csv", 0.5, websuchen=2, bewertung={
            "punkte": 0.5, "wie": "maschine", "details": {"falsch": ["Zeile 3"]}})], route=["a", "b"], vollstaendig=False,
            abbruch="abgebrochen nach 1 von 4 Aufgaben")
        self.post("/api/lauf", x)
        _, html = self.get("/details")
        self.assertIn("a, bei Bedarf b", html)
        self.assertIn("nicht fertig", html)
        st, html = self.get("/lauf/20261208-204508-route_a_b-agent")
        self.assertEqual(st, 200)
        for s in ("abgebrochen nach 1 von 4 Aufgaben", "falsch: Zeile 3", "19 000 / 1 000", "2 min 0 s", "Websuchen", "Durchgang 1"):
            self.assertIn(s, html)
        self.assertEqual(self.get("/lauf/gibt-es-nicht")[0], 404)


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
        self.assertIn("/modelltest/lauf/20261208-204508-qwen4-q4-agent'>Ergebnis", html)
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
