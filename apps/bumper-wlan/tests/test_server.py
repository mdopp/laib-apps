"""server.py: the steps against the robot as messages in and out, on a clock of the test's own; the door with
and without Homes' key. The robot's side is made here from ecovacs-deebot.js and ecovacs-stack; the real T9's
answers are the first thing the log shows on the box."""
import json
import tempfile
import threading
import unittest
import unittest.mock
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import server
from test_karte import ecovacs

ROBOTER = ["E0001", "659yh8", "Ab1c"]
ATR = "iot/atr/{}/E0001/659yh8/Ab1c/j"


class Uhr:
    def __init__(self):
        self.t = 1_800_000_000.0

    def __call__(self):
        return self.t


def antwort(cmd, rid, data, code=0):
    thema = f"iot/p2p/{cmd}/E0001/659yh8/Ab1c/bumperwlan/ecouser/wlan/p/{rid}/j"
    return thema, json.dumps({"header": {}, "body": {"code": code, "msg": "ok", "data": data}}).encode()


class Ablauf(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.ordner, self.uhr = Path(d.name), Uhr()
        self.m = server.Messer(self.ordner, self.uhr)

    def frage(self):
        """what the Messer sends now: one request, its command, request id and data"""
        raus = self.m.takt()
        self.assertEqual(len(raus), 1, raus)
        thema, last = raus[0]
        t = thema.split("/")
        self.assertEqual(t[3:9], ["bumperwlan", "ecouser", "wlan"] + ROBOTER)
        return t[2], t[10], json.loads(last)["body"]["data"]

    def test_after_a_clean_it_asks_and_keeps_the_layer(self):  # Ablauf A-23
        self.assertEqual(self.m.nachricht(ATR.format("onBattery"), b'{"body":{"data":{"value":90}}}'), [])
        self.assertEqual(json.loads((self.ordner / "roboter.json").read_text()), ROBOTER)
        self.uhr.t += 31
        cmd, rid, data = self.frage()                      # nothing stored yet: it asks once soon
        self.assertEqual((cmd, data), ("getCachedMapInfo", {}))
        raus = self.m.nachricht(*antwort(cmd, rid, {"info": [{"mid": "0"}, {"mid": "3", "using": 0}, {"mid": "8", "using": 1}]}))
        self.assertEqual(len(raus), 1)
        t = raus[0][0].split("/")
        self.assertEqual((t[2], json.loads(raus[0][1])["body"]["data"]), ("getMapInfo", {"mid": "8", "type": "st"}))
        self.assertEqual(self.m.nachricht(*antwort("getMapInfo", t[10], {})), [])   # the get answers only „ok“
        stueck = {"mid": "8", "type": "st", "totalWidth": 800, "totalHeight": 800, "pixel": 50, "startX": 400, "startY": 400,
                  "width": 2, "height": 2, "crc": "5", "totalCount": 1, "index": 0, "value": ecovacs(bytes([15, 15, 45, 1]))}
        self.m.nachricht(ATR.format("onMapInfo"), json.dumps({"body": {"data": stueck | {"type": "ol"}}}).encode())
        self.assertEqual(server.messungen(self.ordner), [], "the outline is not the Wi-Fi")
        self.m.nachricht(ATR.format("onMapInfo"), json.dumps({"body": {"data": stueck}}).encode())
        e = json.loads((self.ordner / "wlan" / "8.json").read_text())
        self.assertEqual((e["mid"], e["gemessen"], e["pixel"]), ("8", "2027-01-15T08:00:31Z", {"gut": 2, "mittel": 0, "schwach": 1}))
        self.assertEqual(e["stufen"]["gut"], [[0, -2, 1, 2]])
        self.assertEqual(self.m.takt(), [], "once stored, nothing until the next clean")
        self.m.nachricht(ATR.format("reportStats"), b"{}")
        self.uhr.t += server.NACH_REINIGUNG - 1
        self.assertEqual(self.m.takt(), [])
        self.uhr.t += 1
        self.assertEqual(self.frage()[0], "getCachedMapInfo")

    def test_it_learns_the_robot_from_home_assistants_question(self):
        self.m.nachricht("iot/p2p/getCleanInfo/HAdid/ecouser/HA-home/E0001/659yh8/Ab1c/q/x1/j", b"{}")
        self.assertEqual(self.m.roboter, ROBOTER)
        self.m.nachricht("iot/p2p/getCleanInfo/E0001/659yh8/Ab1c/HAdid/ecouser/HA-home/p/x1/j", b"{}")
        self.assertEqual(self.m.roboter, ROBOTER, "an answer to Home Assistant is no robot to learn")

    def test_no_answer_and_a_refusal_end_the_attempt(self):
        self.m.nachricht(ATR.format("reportStats"), b"{}")
        self.uhr.t += server.NACH_REINIGUNG
        _, rid, _ = self.frage()
        self.uhr.t += server.WARTEN + 1
        self.assertEqual(self.m.takt(), [])
        self.assertIsNone(self.m.warte)
        self.m.nachricht(ATR.format("reportStats"), b"{}")
        self.uhr.t += server.NACH_REINIGUNG
        _, rid, _ = self.frage()
        self.assertEqual(self.m.nachricht(*antwort("getCachedMapInfo", rid, {}, code=20011)), [])
        self.assertIsNone(self.m.warte)
        self.assertEqual(server.messungen(self.ordner), [])

    def test_an_answer_to_another_question_is_not_taken(self):
        self.m.nachricht(ATR.format("reportStats"), b"{}")
        self.uhr.t += server.NACH_REINIGUNG
        self.frage()
        self.assertEqual(self.m.nachricht(*antwort("getCachedMapInfo", "fremd", {"info": [{"mid": "8", "using": 1}]})), [])

    def test_a_restart_keeps_the_robot(self):
        self.m.nachricht(ATR.format("onPos"), b"{}")
        neu = server.Messer(self.ordner, self.uhr)
        self.assertEqual(neu.roboter, ROBOTER)
        self.uhr.t += 30
        self.assertEqual(len(neu.takt()), 1, "still nothing stored: it asks after the restart")


class Tuer(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.ordner = Path(d.name)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), server.tuer(self.ordner, "geheim"))
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.shutdown)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}"

    def holen(self, pfad, key=None):
        req = urllib.request.Request(self.url + pfad, headers={"Authorization": f"Bearer {key}"} if key else {})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_the_layer_only_with_the_key(self):  # Ablauf A-23
        self.assertEqual(self.holen("/healthz")[0], 200)
        self.assertEqual(self.holen("/wlan")[0], 401)
        self.assertEqual(self.holen("/wlan", "falsch")[0], 401)
        self.assertEqual(self.holen("/wlan", "geheim"), (404, b'{"grund":"noch nicht gemessen"}'))
        (self.ordner / "wlan").mkdir()
        (self.ordner / "wlan" / "8.json").write_text('{"mid":"8"}')
        self.assertEqual(self.holen("/wlan", "geheim"), (200, b'{"mid":"8","karten":[{"mid":"8"}]}'))

    def test_every_maps_measurement_beside_the_newest(self):  # Ablauf A-81
        server.behalten(self.ordner, {"mid": "31415926", "gemessen": "2027-01-15T08:00:00Z", "stufen": {"gut": [[1, 2, 3, 4]]}})
        server.behalten(self.ordner, {"mid": "27182818", "gemessen": "2027-01-15T09:00:00Z", "stufen": {"schwach": [[5, 6, 7, 8]]}})
        (self.ordner / "wlan" / "kaputt.json").write_text("{")      # not a measurement: left out
        status, body = self.holen("/wlan", "geheim")
        e = json.loads(body)
        self.assertEqual((status, e["mid"], e["gemessen"], e["stufen"]), (200, "27182818", "2027-01-15T09:00:00Z", {"schwach": [[5, 6, 7, 8]]}),
                         "today's fields: the newest, so a Homes of before reads what it read")
        self.assertEqual([(k["mid"], k["gemessen"]) for k in e["karten"]], [("27182818", "2027-01-15T09:00:00Z"), ("31415926", "2027-01-15T08:00:00Z")])
        self.assertEqual(e["karten"][1]["stufen"], {"gut": [[1, 2, 3, 4]]})


def sauber(zustand, ausloeser="none"):
    """onCleanInfo_V2 as the T9 sends it, the state fields only (no map, no coordinates)"""
    inhalt = {"cid": "111", "motionState": "working", "content": {"type": "auto"}} if zustand == "clean" else {}
    return "onCleanInfo_V2", {"state": zustand, "trigger": ausloeser, "cleanState": inhalt}


def stats(flaeche, dauer):
    return "onStats", {"type": "auto", "area": flaeche, "time": dauer, "cid": "111", "start": "1800000000"}


def saugen(von, minuten, abstand=(41, 58, 33, 61)):
    """onStats while it cleans, as the T9 sends them: every 30 to 61 s, the area and time growing (made-up numbers)"""
    t, n, folge = von, 0, []
    while t < von + minuten * 60:
        folge.append((t, *stats(n // 2, t - von)))
        t, n = t + abstand[n % len(abstand)], n + 1
    return folge


class Reinigungsende(unittest.TestCase):
    """Recorded topic sequences of the T9 (firmware 1.4.9, Bumper), their values made up: when the clean ends."""

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.ordner, self.uhr = Path(d.name), Uhr()
        server.behalten(self.ordner, {"mid": "1"})                  # a map is stored: only a clean makes it ask
        self.m = server.Messer(self.ordner, self.uhr)
        self.m.nachricht(ATR.format("onBattery"), b"{}")
        self.start, self.ende, self.fragen = self.uhr.t, [], []
        echt = server.log
        def log(ereignis, **kv):
            if ereignis == "reinigung-zu-ende":
                self.ende.append((self.uhr.t - self.start, kv))
            echt(ereignis, **kv)
        patch = unittest.mock.patch.object(server, "log", log)
        patch.start()
        self.addCleanup(patch.stop)

    def spiel(self, folge, danach=600):
        """each message at its second, takt() every second, as schleife() runs; what it asked, with the second"""
        folge = sorted(folge, key=lambda x: x[0])
        for s in range(0, folge[-1][0] + danach):
            self.uhr.t = self.start + s
            for _, cmd, daten in (x for x in folge if x[0] == s):
                self.m.nachricht(ATR.format(cmd), json.dumps({"body": {"data": daten}}).encode())
            for thema, _ in self.m.takt():
                self.fragen.append((s, thema.split("/")[2], thema.split("/")[10]))

    def test_a_whole_clean_ends_once_when_the_robot_heads_home(self):  # Ablauf A-77
        folge = [(0, *sauber("idle", "button")), (5, *sauber("clean", "button")),
                 (39, *sauber("idle")), (39, *sauber("clean")),          # the T9 says idle once right after the start
                 *saugen(45, 35),
                 (2200, *sauber("goCharging", "workComplete")), (2320, *sauber("idle", "workComplete"))]
        self.assertGreater(sum(1 for x in folge if x[1] == "onStats"), 40)
        self.spiel(folge, danach=60)                                     # within WARTEN of the question
        self.assertEqual([s for s, _ in self.ende], [2290], "once, 90 s after it heads home, not at an onStats")
        self.assertEqual(self.ende[0][1]["nachricht"], "onCleanInfo_V2 zustand=goCharging")
        self.assertEqual(self.ende[0][1]["dauer"], max(x[2]["time"] for x in folge if x[1] == "onStats"))
        self.assertEqual([(s, cmd) for s, cmd, _ in self.fragen], [(2290, "getCachedMapInfo")])
        raus = self.m.nachricht(*antwort("getCachedMapInfo", self.fragen[0][2], {"info": [{"mid": "8", "using": 1}]}))
        self.assertEqual(json.loads(raus[0][1])["body"]["data"], {"mid": "8", "type": "st"}, "the map in use is asked")

    def test_the_robots_final_report_ends_the_clean(self):  # Ablauf A-77
        self.spiel([(0, *sauber("clean")), *saugen(10, 10), (700, "reportStats", {"type": "auto", "area": 9}),
                    (730, *sauber("goCharging", "workComplete")), (850, *sauber("idle", "workComplete")),
                    (900, *stats(9, 600))])                              # a late onStats starts no second end
        self.assertEqual([(s, kv["nachricht"]) for s, kv in self.ende], [(790, "reportStats")])
        self.assertEqual(len(self.fragen), 1)

    def test_a_pause_is_no_end(self):  # Ablauf A-77
        self.spiel([(0, *sauber("clean")), *saugen(10, 10), (620, *sauber("pause", "app")),
                    (1500, *sauber("clean", "app")), *saugen(1510, 10),
                    (2200, *sauber("goCharging", "workComplete"))])
        self.assertEqual([s for s, _ in self.ende], [2290], "the quarter hour paused ends nothing")
        self.assertEqual(len(self.fragen), 1)

    def test_sent_home_halfway_ends_the_clean(self):  # Ablauf A-77
        self.spiel([(0, *sauber("clean")), *saugen(10, 8), (500, *sauber("goCharging", "app")),
                    (600, "onChargeState", {"isCharging": 1, "mode": "slot"}), (601, *sauber("idle", "app"))])
        self.assertEqual([(s, kv["nachricht"]) for s, kv in self.ende], [(590, "onCleanInfo_V2 zustand=goCharging")])
        self.assertEqual(len(self.fragen), 1)

    def test_a_robot_that_never_says_its_state_ends_after_its_last_stats(self):  # Ablauf A-77
        folge = saugen(0, 20)
        self.spiel(folge)
        self.assertEqual([(s, kv["nachricht"]) for s, kv in self.ende], [(folge[-1][0] + 90, "onStats")])
        self.assertEqual(len(self.fragen), 1)
        self.uhr.t += 3600
        self.assertEqual(self.m.takt(), [], "nothing more after the one end")


def gemessen(m, uhr, mid, werte, name=None):
    """a clean's end on map mid, the robot's answers to both questions, the one piece of its Wi-Fi (made-up values)"""
    m.nachricht(ATR.format("reportStats"), b"{}")
    uhr.t += server.NACH_REINIGUNG
    (thema, _), = m.takt()
    info = [{"mid": "999", "using": 0}, {"mid": mid, "using": 1} | ({"name": name} if name else {})]
    (thema, _), = m.nachricht(*antwort("getCachedMapInfo", thema.split("/")[10], {"info": info}))
    stueck = {"mid": mid, "type": "st", "totalWidth": 800, "totalHeight": 800, "pixel": 50, "startX": 400, "startY": 400,
              "width": 2, "height": 2, "crc": mid, "totalCount": 1, "index": 0, "value": ecovacs(bytes(werte))}
    m.nachricht(ATR.format("onMapInfo"), json.dumps({"body": {"data": stueck}}).encode())
    uhr.t += 3600


class ProKarte(unittest.TestCase):
    """One measurement per map (the coordinator, 2026-12-21: the robot cleaned upstairs, map 1, then downstairs, map
    2, and the upstairs measurement was gone). Recorded sequences, the mids and values made up."""

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.ordner, self.uhr = Path(d.name), Uhr()
        self.m = server.Messer(self.ordner, self.uhr)
        self.m.nachricht(ATR.format("onBattery"), b"{}")
        self.uhr.t += 31
        self.m.takt()                                    # its first question, unanswered
        self.uhr.t += server.WARTEN + 1
        self.m.takt()

    def test_two_maps_measured_one_after_the_other_are_both_kept(self):  # Ablauf A-81
        gemessen(self.m, self.uhr, "31415926", [15, 15, 15, 15], name="1.OG")
        gemessen(self.m, self.uhr, "27182818", [45, 45, 45, 45])
        alle = server.messungen(self.ordner)
        self.assertEqual([(e["mid"], e["pixel"]["gut"], e["pixel"]["schwach"]) for e in alle], [("27182818", 0, 4), ("31415926", 4, 0)])
        self.assertEqual([e.get("name") for e in alle], [None, "1.OG"], "the map's name, where the robot says one")
        self.assertLess(alle[1]["gemessen"], alle[0]["gemessen"])

    def test_the_same_map_measured_again_replaces_its_own(self):  # Ablauf A-81
        gemessen(self.m, self.uhr, "31415926", [15, 15, 15, 15])
        gemessen(self.m, self.uhr, "27182818", [45, 45, 45, 45])
        vorher = server.messungen(self.ordner)[1]["gemessen"]
        gemessen(self.m, self.uhr, "31415926", [35, 35, 35, 35])
        alle = server.messungen(self.ordner)
        self.assertEqual([(e["mid"], e["pixel"]["mittel"]) for e in alle], [("31415926", 4), ("27182818", 0)])
        self.assertGreater(alle[0]["gemessen"], vorher)
        self.assertEqual(sorted(f.name for f in (self.ordner / "wlan").iterdir()), ["27182818.json", "31415926.json"])

    def test_past_the_most_maps_the_longest_unmeasured_goes(self):
        for i in range(server.MAX_KARTEN + 1):
            server.behalten(self.ordner, {"mid": f"{i:03d}", "gemessen": f"2027-01-15T08:{i:02d}:00Z"})
        alle = server.messungen(self.ordner)
        self.assertEqual((len(alle), alle[-1]["mid"]), (server.MAX_KARTEN, "001"))

    def test_a_map_id_that_is_no_file_name_is_not_kept(self):
        self.m.nachricht(ATR.format("reportStats"), b"{}")
        self.uhr.t += server.NACH_REINIGUNG
        (thema, _), = self.m.takt()
        self.assertEqual(self.m.nachricht(*antwort("getCachedMapInfo", thema.split("/")[10], {"info": [{"mid": "../x", "using": 1}]})), [])
        self.assertFalse((self.ordner / "wlan").exists())


class Umzug(unittest.TestCase):
    """the one wlan.json of before becomes its map's measurement once, at start"""

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.ordner = Path(d.name)
        self.alt = {"mid": "31415926", "gemessen": "2027-01-15T08:00:00Z", "stufen": {"gut": [[1, 2, 3, 4]]}}
        self.zeilen = []
        patch = unittest.mock.patch.object(server, "log", lambda e, **kv: self.zeilen.append((e, kv.get("mid"))))
        patch.start()
        self.addCleanup(patch.stop)

    def test_it_moves_once_and_logs_it(self):  # Ablauf A-81
        (self.ordner / "wlan.json").write_text(json.dumps(self.alt))
        server.umziehen(self.ordner)
        self.assertEqual(server.messungen(self.ordner), [self.alt])
        self.assertFalse((self.ordner / "wlan.json").exists())
        server.umziehen(self.ordner)
        self.assertEqual(server.messungen(self.ordner), [self.alt], "a second start changes nothing")
        self.assertEqual(self.zeilen, [("umgezogen", "31415926")])
        self.assertEqual(server.Messer(self.ordner).faellig, None, "moved, it is stored: no question at start")

    def test_a_newer_measurement_of_that_map_stays(self):  # Ablauf A-81
        neu = self.alt | {"gemessen": "2027-01-16T08:00:00Z"}
        server.behalten(self.ordner, neu)
        (self.ordner / "wlan.json").write_text(json.dumps(self.alt))
        server.umziehen(self.ordner)
        self.assertEqual(server.messungen(self.ordner), [neu])
        self.assertFalse((self.ordner / "wlan.json").exists())
        self.assertEqual(self.zeilen, [("umzug-schon-da", "31415926")])

    def test_an_unreadable_or_mapless_file(self):
        (self.ordner / "wlan.json").write_text("{")
        server.umziehen(self.ordner)
        self.assertTrue((self.ordner / "wlan.json").exists(), "unreadable: left for a person to look at")
        (self.ordner / "wlan.json").write_text('{"stufen":{}}')
        server.umziehen(self.ordner)
        self.assertFalse((self.ordner / "wlan.json").exists())
        self.assertEqual(server.messungen(self.ordner), [])
        self.assertEqual([e for e, _ in self.zeilen], ["umzug-unlesbar", "umzug-ohne-karte"])
