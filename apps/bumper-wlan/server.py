"""bumper-wlan: the robot vacuum's Wi-Fi map, asked of the robot over Bumper's MQTT after each clean, served to Homes.

The robot measures the Wi-Fi while it cleans and keeps it as the map type "st" (ecovacs-deebot.js
library/commands/map.js GetMapInfo: wifiHeatMap → "st"). Home Assistant does not ask for it (deebot-client asks
only for the outline, commands/json/map/__init__.py GetMinorMap type "ol"), and HA's vacuum.send_command gives no
answer back, so this asks the robot itself, as a client of Bumper's MQTT inside Bumper's pod:

1. it learns the robot from what it says (iot/atr/…) or from what Home Assistant asks it (iot/p2p/…/q/…);
2. after a clean (the end as Messer._atr reads it), and once at the start while nothing is stored, it asks
   getCachedMapInfo for the map in use, then getMapInfo {mid, type: "st"}; the robot sends the pieces as
   onMapInfo (ecovacs-deebot.js ecovacsMessageDispatcher.js _msgMapInfo: the get answers only „ok“);
3. it decodes them (karte.py) and keeps the levels per map: /data/wlan/<mid>.json, one measurement a map, the
   newest of it (a robot of several floors has a map per floor: the upstairs one stays when it cleans downstairs).
   A /data/wlan.json of before (the last one only) moves there once at start (umziehen).

GET /wlan, with WLAN_KEY as a bearer (Homes'), answers the newest measurement's fields as before and, beside them,
`karten`: every map's measurement, newest first; 404 while there is none. GET /healthz.
It logs each step as one line `bumper-wlan: ereignis=… key=value`, never the map itself."""
import hmac
import json
import os
import re
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import karte
import mqtt

ICH = ("bumperwlan", "ecouser", "wlan")          # did, class, resource: a client of Bumper, as Home Assistant is
NACH_REINIGUNG = 90                               # s after the end of a clean: the robot is back on its dock
WARTEN = 120                                      # s for an answer, then the attempt counts as failed
SAUGT = ("clean", "pause")                        # onCleanInfo_V2's states of a clean, paused or not
MID = re.compile(r"[0-9A-Za-z_-]{1,64}")          # a map's id as the robot says it, also the name of its file
MAX_KARTEN = 20                                   # the most maps kept; the longest unmeasured goes first


def log(ereignis: str, **kv) -> None:
    print("bumper-wlan: ereignis=" + ereignis + "".join(f" {k}={v}" for k, v in kv.items()), flush=True)


def anfrage(cmd: str, roboter: list[str], daten: dict, rid: str) -> tuple[str, bytes]:
    thema = f"iot/p2p/{cmd}/{ICH[0]}/{ICH[1]}/{ICH[2]}/{roboter[0]}/{roboter[1]}/{roboter[2]}/q/{rid}/j"
    kopf = {"pri": "1", "ts": str(int(time.time() * 1000)), "tzm": 60, "ver": "0.0.50"}
    return thema, json.dumps({"header": kopf, "body": {"data": daten}}).encode()


def messungen(ordner: Path) -> list[dict]:
    """every map's measurement kept, newest first"""
    out = []
    for f in (ordner / "wlan").glob("*.json"):
        try:
            e = json.loads(f.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(e, dict) and e.get("mid") == f.stem:
            out.append(e)
    return sorted(out, key=lambda e: (str(e.get("gemessen", "")), e["mid"]), reverse=True)


def behalten(ordner: Path, ebene: dict) -> None:
    """keeps ebene as its map's measurement, in place of that map's last one; past MAX_KARTEN the oldest goes"""
    (ordner / "wlan").mkdir(exist_ok=True)
    tmp = ordner / "wlan" / (ebene["mid"] + ".neu")
    tmp.write_text(json.dumps(ebene, separators=(",", ":")))
    tmp.replace(ordner / "wlan" / (ebene["mid"] + ".json"))
    for alt in messungen(ordner)[MAX_KARTEN:]:
        (ordner / "wlan" / (alt["mid"] + ".json")).unlink(missing_ok=True)
        log("vergessen", mid=alt["mid"], gemessen=alt.get("gemessen"))


def umziehen(ordner: Path) -> None:
    """once at start: the one /data/wlan.json of before becomes its map's measurement (unless that map has a newer
    one), then goes; without one, nothing. Each step is logged."""
    alt = ordner / "wlan.json"
    try:
        e = json.loads(alt.read_text())
    except FileNotFoundError:
        return
    except (OSError, ValueError) as err:
        log("umzug-unlesbar", grund=type(err).__name__)
        return
    mid = str(e.get("mid", "")) if isinstance(e, dict) else ""
    if not MID.fullmatch(mid):
        log("umzug-ohne-karte", mid=mid or "-")
        alt.unlink()
        return
    da = next((m for m in messungen(ordner) if m["mid"] == mid), None)
    if da and str(da.get("gemessen", "")) >= str(e.get("gemessen", "")):
        log("umzug-schon-da", mid=mid, gemessen=da.get("gemessen"))
    else:
        behalten(ordner, e | {"mid": mid})
        log("umgezogen", mid=mid, gemessen=e.get("gemessen"))
    alt.unlink()


def daten_von(last: bytes) -> tuple[dict, int | None]:
    """a message's body.data and body.code"""
    try:
        body = json.loads(last).get("body") or {}
    except (ValueError, AttributeError):
        return {}, None
    d = body.get("data")
    return (d if isinstance(d, dict) else {}), body.get("code")


class Messer:
    """what to send and keep, from the messages and the clock; no socket, so the tests drive it"""

    def __init__(self, ordner: Path, uhr=time.time):
        self.ordner, self.uhr = ordner, uhr
        self.roboter: list[str] | None = self._lies("roboter.json")
        self.faellig: float | None = None
        self.warte: tuple[str, str, float] | None = None   # (what, request id, until)
        self.mid, self.name = "", ""                      # the map asked for, its name if the robot has one
        self.saugt, self.ende, self.lauf = None, None, {}      # cleaning (None: never said); (what ended it, when); stats
        self.stuecke: karte.Stuecke | None = None
        if self.roboter and not messungen(ordner):
            self.faellig = uhr() + 30

    def _lies(self, name: str):
        try:
            return json.loads((self.ordner / name).read_text())
        except (OSError, ValueError):
            return None

    def _schreib(self, name: str, wert) -> None:
        tmp = self.ordner / (name + ".neu")
        tmp.write_text(json.dumps(wert, separators=(",", ":")))
        tmp.replace(self.ordner / name)

    def nachricht(self, thema: str, last: bytes) -> list[tuple[str, bytes]]:
        t = thema.split("/")
        if len(t) >= 7 and t[:2] == ["iot", "atr"]:
            self._kennen(t[3:6])
            return self._atr(t[2], *daten_von(last))
        if len(t) >= 12 and t[:2] == ["iot", "p2p"]:
            if t[9] == "q" and t[4] == "ecouser" and t[7] != "ecouser" and t[3] != ICH[0]:
                self._kennen(t[6:9])                      # Home Assistant asks the robot
            elif t[9] == "p" and t[6:9] == list(ICH):
                return self._antwort(t[2], t[10], last)
        return []

    def _atr(self, cmd: str, daten: dict, code) -> list[tuple[str, bytes]]:
        """The end of a clean, as the T9 (firmware 1.4.9) says it: onCleanInfo_V2 leaves SAUGT (goCharging, trigger
        workComplete); its onStats come every minute WHILE it cleans. reportStats, where a robot sends it, ends one too;
        a robot that never says a state ends one with its last onStats. takt() waits NACH_REINIGUNG; SAUGT undoes it."""
        if cmd == "onMapInfo":
            return self._stueck(daten, code)
        if cmd == "onCleanInfo_V2":
            saugt, self.saugt = self.saugt, daten.get("state") in SAUGT
            if self.saugt or saugt:
                self.ende = None if self.saugt else (f"onCleanInfo_V2 zustand={daten.get('state')}", self.uhr())
        elif cmd == "onStats":
            self.lauf = {"flaeche": daten.get("area"), "dauer": daten.get("time")}
            if self.saugt is None:
                self.ende = (cmd, self.uhr())
        elif cmd == "reportStats":
            self.saugt, self.ende = False, (cmd, self.uhr())
        return []

    def _kennen(self, wer: list[str]) -> None:
        if wer == self.roboter or wer[1] == "ecouser":
            return
        self.roboter = wer
        self._schreib("roboter.json", wer)
        log("roboter", did=wer[0], klasse=wer[1])
        if not messungen(self.ordner):
            self.faellig = self.uhr() + 30

    def _antwort(self, cmd: str, rid: str, last: bytes) -> list[tuple[str, bytes]]:
        if not self.warte or self.warte[1] != rid:
            return []
        daten, code = daten_von(last)
        if code not in (None, 0, "0"):
            log("abgelehnt", befehl=cmd, code=code)
            self.warte = None
            return []
        if cmd == "getCachedMapInfo":
            karten = [k for k in daten.get("info") or [] if isinstance(k, dict) and str(k.get("mid", "0")) != "0"]
            k = next((k for k in karten if k.get("using") == 1), karten[0] if karten else {})
            mid = str(k.get("mid", ""))
            if not MID.fullmatch(mid):
                log("keine-karte", mid=mid or "-")
                self.warte = None
                return []
            self.mid, self.name = mid, k.get("name") if isinstance(k.get("name"), str) else ""
            log("frage", befehl="getMapInfo", mid=mid, name=self.name or "-")
            return [self._frage("getMapInfo", {"mid": mid, "type": "st"}, "stuecke")]
        if cmd == "getMapInfo":
            return self._stueck(daten, code)      # a robot that answers with the pieces themselves
        return []

    def _stueck(self, daten: dict, code) -> list[tuple[str, bytes]]:
        if daten.get("type") != "st" or not (daten.get("value") or daten.get("pieceValue")):
            return []
        if self.stuecke is None or self.stuecke.kopf.get("crc") != daten.get("crc") or self.stuecke.kopf.get("mid") != daten.get("mid"):
            self.stuecke = karte.Stuecke(daten)
        if not self.stuecke.dazu(daten):
            return []
        st, self.stuecke, self.warte = self.stuecke, None, None
        try:
            ebene = st.ebene()
        except karte.Unlesbar as e:
            log("unlesbar", grund=str(e).replace(" ", "_"))
            return []
        mid = str(daten.get("mid", self.mid))
        if not MID.fullmatch(mid):
            log("keine-karte", mid=mid or "-")
            return []
        ebene |= {"gemessen": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(self.uhr())), "mid": mid}
        if self.name and mid == self.mid:
            ebene["name"] = self.name
        behalten(self.ordner, ebene)
        log("gespeichert", mid=mid, karten=len(messungen(self.ordner)), **{k: v for k, v in ebene["pixel"].items()},
            werte=",".join(map(str, ebene["werte"][:12])))
        return []

    def _frage(self, cmd: str, daten: dict, was: str) -> tuple[str, bytes]:
        rid = secrets.token_hex(4)
        self.warte = (was, rid, self.uhr() + WARTEN)
        return anfrage(cmd, self.roboter, daten, rid)

    def takt(self) -> list[tuple[str, bytes]]:
        jetzt = self.uhr()
        if self.warte and jetzt > self.warte[2]:
            log("keine-antwort", schritt=self.warte[0])
            self.warte, self.stuecke = None, None
        if self.ende and jetzt >= self.ende[1] + NACH_REINIGUNG:
            log("reinigung-zu-ende", nachricht=self.ende[0], **self.lauf)
            self.ende, self.lauf, self.faellig = None, {}, jetzt
        if self.roboter and self.faellig and jetzt >= self.faellig and not self.warte:
            self.faellig = None
            log("frage", befehl="getCachedMapInfo")
            return [self._frage("getCachedMapInfo", {}, "karten")]
        return []


def tuer(ordner: Path, key: str):
    class Tuer(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/healthz":
                return self._antwort(200, b"ok\n", "text/plain")
            if self.path != "/wlan":
                return self._antwort(404, b'{"grund":"nicht gefunden"}')
            given = self.headers.get("Authorization", "").removeprefix("Bearer ")
            if not key or not hmac.compare_digest(given.encode(), key.encode()):
                return self._antwort(401, b'{"grund":"ohne Schluessel"}')
            alle = messungen(ordner)
            if not alle:
                return self._antwort(404, b'{"grund":"noch nicht gemessen"}')
            return self._antwort(200, json.dumps(alle[0] | {"karten": alle}, separators=(",", ":")).encode())

        def _antwort(self, status: int, body: bytes, typ: str = "application/json"):
            self.send_response(status)
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    return Tuer


def schleife(messer: Messer, host: str, port: int) -> None:
    while True:
        try:
            v = mqtt.Verbindung(host, port, "@".join([ICH[0], ICH[1] + "/" + ICH[2]]), ICH[0])
            v.senden(mqtt.subscribe(1, ["iot/atr/+/+/+/+/+", "iot/p2p/+/+/+/+/+/+/+/q/+/+",
                                        f"iot/p2p/+/+/+/+/{ICH[0]}/{ICH[1]}/{ICH[2]}/p/+/+"]))
            log("verbunden", mqtt=f"{host}:{port}")
            ping = time.time()
            while True:
                try:
                    art, body = v.lesen()
                    if art == 0x30:
                        for thema, last in messer.nachricht(*mqtt.thema_und_last(body)):
                            v.senden(mqtt.publish(thema, last))
                except socket.timeout:
                    pass
                for thema, last in messer.takt():
                    v.senden(mqtt.publish(thema, last))
                if time.time() - ping > 30:
                    v.senden(mqtt.PING)
                    ping = time.time()
        except (OSError, ConnectionError) as e:
            log("getrennt", grund=type(e).__name__)
            time.sleep(10)


def main() -> None:
    ordner = Path(os.environ.get("WLAN_DATA", "/data"))
    ordner.mkdir(parents=True, exist_ok=True)
    umziehen(ordner)
    key = os.environ.get("WLAN_KEY", "")
    if not key:
        log("ohne-schluessel")                  # GET /wlan then answers nobody
    http = ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("WLAN_PORT", "8080"))), tuer(ordner, key))
    threading.Thread(target=http.serve_forever, daemon=True).start()
    schleife(Messer(ordner), os.environ.get("BUMPER_MQTT_HOST", "127.0.0.1"), int(os.environ.get("BUMPER_MQTT_PORT", "1883")))


if __name__ == "__main__":
    main()
