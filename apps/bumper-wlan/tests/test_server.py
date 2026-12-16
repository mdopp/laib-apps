"""server.py: the steps against the robot as messages in and out, on a clock of the test's own; the door with
and without Homes' key. The robot's side is made here from ecovacs-deebot.js and ecovacs-stack; the real T9's
answers are the first thing the log shows on the box."""
import json
import tempfile
import threading
import unittest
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
        self.assertFalse((self.ordner / "wlan.json").exists(), "the outline is not the Wi-Fi")
        self.m.nachricht(ATR.format("onMapInfo"), json.dumps({"body": {"data": stueck}}).encode())
        e = json.loads((self.ordner / "wlan.json").read_text())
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
        self.assertFalse((self.ordner / "wlan.json").exists())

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
        (self.ordner / "wlan.json").write_text('{"mid":"8"}')
        self.assertEqual(self.holen("/wlan", "geheim"), (200, b'{"mid":"8"}'))
