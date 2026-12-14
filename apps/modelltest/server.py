"""modelltest: the page of the box's model tests (laib-apps, apps.<domain>/modelltest/).

Two doors, one port:
- The family's: Caddy, after Authelia let an admin in, sends X-Modelltest-Proxy with the route's secret. The
  pages (the overview, its stand.json, the plan, the tasks) answer only with it (ADR 0012 §3): the port is published beyond loopback for the Werkstatt, so a
  container on the box could otherwise read them without a login.
- The Werkstatt's: POST /api/lauf (a run, whole, as `werkstatt modelltest` keeps it), POST /api/fortschritt
  (what runs now), POST /api/modelle (llama's presets), GET /api/plan and POST /api/plan/<nr> (the owner's queue
  and how each item ended), each with MODELLTEST_KEY as a bearer.
- The one form: POST /planen, the owner's queue, with the proxy's secret and from this page only (same origin).

On the sites host Caddy strips /modelltest before the request arrives; BASE_PATH says what it was."""
import hmac
import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import aufgaben
import jetzt
import planen
import seite
from speicher import Speicher

PROXY_HEADER = "X-Modelltest-Proxy"
MAX_KOERPER = 16 << 20                       # one run is a few hundred KB; the largest so far 120 KB
LAUF_ID = re.compile(r"^[0-9]{8}-[0-9]{6}-[A-Za-z0-9._-]{1,160}$")
CSS = (Path(__file__).with_name("gestaltung.css")).read_bytes()


def gleich(a: str, b: str) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(a.encode(), b.encode())


def gleiche_herkunft(kopf) -> bool:
    """a form sent from this page, not from another site in the admin's browser: the browser's Sec-Fetch-Site, else
    its Origin against the host Caddy forwarded"""
    if site := kopf.get("Sec-Fetch-Site", ""):
        return site == "same-origin"
    herkunft = kopf.get("Origin", "")
    return bool(herkunft) and urlsplit(herkunft).netloc == (kopf.get("X-Forwarded-Host") or kopf.get("Host", ""))


class App:
    def __init__(self, speicher: Speicher, key: str, proxy_secret: str, base: str, uhr=time.time):
        self.speicher, self.key, self.proxy_secret, self.base, self.uhr = speicher, key, proxy_secret, base, uhr
        self.homes = os.environ.get("HOMES_URL", "").strip()

    def antwort(self, methode: str, pfad: str, kopf, koerper: bytes) -> tuple[int, str, bytes]:
        """(status, content type, body) for one request; kopf is case-insensitive (http.client's headers)"""
        teile = urlsplit(pfad)
        p = teile.path
        if methode == "GET" and p == "/healthz":
            return 200, "text/plain", b"ok\n"
        if (api := self.api(methode, p, kopf, koerper)) is not None:
            return api
        if methode != "GET" and (methode, p) != ("POST", "/planen"):
            return 405, "text/plain; charset=utf-8", "Nur Lesen.\n".encode()
        if not gleich(kopf.get(PROXY_HEADER, ""), self.proxy_secret):
            return 403, "text/plain; charset=utf-8", "Bitte über die Seiten der Box öffnen und anmelden.\n".encode()
        if p == "/planen":
            return self.planen(methode, kopf, koerper, teile.query)
        if p == "/aufgaben":
            return self.html(aufgaben.seite(self.speicher.gemerkt("katalog")[0], self.speicher.laeufe(), self.base,
                                            aufgaben.homes_von(kopf, self.homes)))
        return self.lesen(p, kopf)

    def lesen(self, p: str, kopf) -> tuple[int, str, bytes]:
        """the pages, for an admin; the details page and a run's page are gone (owner 2026-12-10: „Die Unterseite kann
        weg“): an old link lands on the overview"""
        if p == "/gestaltung.css":
            return 200, "text/css; charset=utf-8", CSS
        if p == "/stand.json":
            stand, html = self.tests(kopf)
            return 200, "application/json", json.dumps({"laeuft": jetzt.laeuft(stand), "wartet": jetzt.startet(self.speicher.plan()),
                                                        "html": html}, ensure_ascii=False).encode()
        if p == "/":
            stand, html = self.tests(kopf)
            return self.html(seite.uebersicht(self.speicher.laeufe(), self.speicher.gemerkt("katalog")[0],
                                              jetzt.abschnitt(html, jetzt.laeuft(stand), self.base, jetzt.startet(self.speicher.plan())),
                                              self.base, self.box_modelle()))
        if p == "/details" or p.startswith("/lauf/"):
            return self.weiter("/")
        return 404, "text/plain; charset=utf-8", "Nicht gefunden.\n".encode()

    def box_modelle(self) -> set | None:
        """the models the box has, as the Werkstatt last said; None before it said any"""
        gesendet = self.speicher.gemerkt("modelle")[0]
        return None if gesendet is None else {m["id"] for m in planen.modelle(gesendet)}

    def tests(self, kopf) -> tuple[dict | None, str]:
        """what runs, waits and failed: the stand and the line's html"""
        stand, _ = self.speicher.stand()
        namen = {m["id"]: m["name"] for m in planen.modelle(self.speicher.gemerkt("modelle")[0])}
        return stand, jetzt.block(stand, self.speicher.plan(), self.speicher.laeufe(), namen,
                                  aufgaben.homes_von(kopf, self.homes), self.uhr(), self.speicher.gemerkt("abgeholt")[1])

    def planen(self, methode: str, kopf, koerper: bytes, query: str) -> tuple[int, str, bytes]:
        """the owner's queue: the page, a new item per chosen model, an item taken out before it started"""
        ms = planen.modelle(self.speicher.gemerkt("modelle")[0])
        satz, status = "", 200
        if methode == "POST":
            if not gleiche_herkunft(kopf):
                return 403, "text/plain; charset=utf-8", "Nur von dieser Seite aus.\n".encode()
            form = parse_qs(koerper.decode("utf-8", "replace"))
            if (weg := (form.get("weg") or [""])[0]).isdigit():
                self.speicher.plan_entfernen(int(weg))
                return self.weiter("planen")
            if form.get("entfernen"):
                eintraege, satz = planen.entfernen(form, ms, self.speicher.plan())
                if not satz:
                    self.speicher.planen(eintraege)
                    return self.weiter("planen?entfernt=1")
            else:
                eintraege, satz = planen.lesen(form, {m["id"] for m in ms})
                if not satz:
                    self.speicher.planen(eintraege)
                    # „Jetzt starten“: to the overview, whose top line says „Startet gleich …“, then „Läuft: …“
                    return self.weiter("/" if eintraege[0].get("sofort") else f"planen?neu={len(eintraege)}")
            status = 400
        stand, _ = self.speicher.stand()
        q = parse_qs(query)
        neu = q.get("neu", [""])[0]
        ok = f"{neu} {'Test' if neu == '1' else 'Tests'} geplant." if neu.isdigit() else \
            "Die Werkstatt legt dir gleich eine Karte zum Freigeben an; erst danach wird das Modell gelöscht." if q.get("entfernt") else ""
        html = planen.seite(ms, self.speicher.plan(), stand or {}, self.speicher.gemerkt("abgeholt")[1], self.base, satz, ok)
        return status, "text/html; charset=utf-8", html.encode()

    def weiter(self, p: str) -> tuple[int, str, bytes]:
        """303 after a form: the location in the third field, the handler sends it as Location"""
        return 303, "text/plain; charset=utf-8", seite.link(self.base, p).encode()

    @staticmethod
    def html(text: str) -> tuple[int, str, bytes]:
        return 200, "text/html; charset=utf-8", text.encode()

    def api(self, methode: str, p: str, kopf, koerper: bytes) -> tuple[int, str, bytes] | None:
        """the Werkstatt's door: a run, the progress, a run sent by mistake; None for every other request"""
        if methode == "POST" and p in ("/api/lauf", "/api/fortschritt"):
            return self.annehmen(p, kopf, koerper)
        if methode == "DELETE" and p.startswith("/api/lauf/"):
            return self.loeschen(unquote(p[len("/api/lauf/"):]), kopf)
        if methode == "GET" and p == "/api/laeufe":
            return self.schluessel_falsch(kopf) or (200, "application/json", json.dumps(self.speicher.liste()).encode())
        if p == "/api/modelle" and methode == "POST" or p == "/api/plan" and methode == "GET" \
                or p.startswith("/api/plan/") and methode == "POST":
            return self.schluessel_falsch(kopf) or self.werkstatt_plan(p, koerper)
        return None

    def werkstatt_plan(self, p: str, koerper: bytes) -> tuple[int, str, bytes]:
        """the Werkstatt's side of the plan: the presets it sends, the open items it takes, how one ended"""
        if p == "/api/plan":
            self.speicher.merken("abgeholt", True)
            offen = [{k: x.get(k) for k in ("nr", "modell", "art", "pruefer", "suite", "wiederholungen", "status", "sofort", "karte")}
                     for x in self.speicher.plan() if x["status"] in ("geplant", "laeuft", "karte")]
            return 200, "application/json", json.dumps({"plan": offen}).encode()
        try:
            d = json.loads(koerper)
        except ValueError:
            return 400, "application/json", b'{"fehler": "kein JSON"}'
        if p == "/api/modelle":
            if not isinstance(d, dict) or not isinstance(d.get("modelle"), list):
                return 422, "application/json", b'{"fehler": "keine Liste modelle"}'
            self.speicher.merken("modelle", [{k: m.get(k) for k in ("id", "label", "short", "household", "ctx")}
                                             for m in d["modelle"][:200] if isinstance(m, dict)])
            return 200, "application/json", b'{"ok": true}'
        nr, lauf = p[len("/api/plan/"):], d.get("lauf") if isinstance(d, dict) else None
        karte = d.get("karte") if isinstance(d, dict) else None
        # geplant: still waiting, with why (only while it waits); karte: a removal's Laib card, its number
        if not nr.isdigit() or not isinstance(d, dict) or d.get("status") not in ("laeuft", "fertig", "fehler", "geplant", "karte") \
                or not (lauf is None or isinstance(lauf, str) and LAUF_ID.match(lauf)) \
                or (d["status"] == "karte") != (type(karte) is int and karte > 0):
            return 422, "application/json", b'{"fehler": "kein Stand eines Eintrags"}'
        satz = str(d["satz"])[:400] if d.get("satz") else None
        return (200, "application/json", b'{"ok": true}') if self.speicher.plan_melden(int(nr), d["status"], lauf, satz, karte) else \
            (404, "application/json", b'{"fehler": "kein solcher Eintrag"}')

    def schluessel_falsch(self, kopf) -> tuple[int, str, bytes] | None:
        if not self.key:
            return 503, "application/json", b'{"fehler": "MODELLTEST_KEY fehlt"}'
        auth = kopf.get("Authorization", "")
        if not auth.startswith("Bearer ") or not gleich(auth[7:].strip(), self.key):
            return 401, "application/json", b'{"fehler": "falscher Schluessel"}'
        return None

    def loeschen(self, lid: str, kopf) -> tuple[int, str, bytes]:
        """DELETE /api/lauf/<id>, the Werkstatt's key only: a run it sent by mistake goes again"""
        if (nein := self.schluessel_falsch(kopf)) is not None:
            return nein
        if not LAUF_ID.match(lid):
            return 400, "application/json", b'{"fehler": "keine Lauf-ID"}'
        return (200, "application/json", b'{"ok": true}') if self.speicher.lauf_loeschen(lid) else \
            (404, "application/json", b'{"fehler": "kein solcher Lauf"}')

    def annehmen(self, p: str, kopf, koerper: bytes) -> tuple[int, str, bytes]:
        if (nein := self.schluessel_falsch(kopf)) is not None:
            return nein
        try:
            d = json.loads(koerper)
        except ValueError:
            return 400, "application/json", b'{"fehler": "kein JSON"}'
        if p == "/api/fortschritt":
            if not isinstance(d, dict):
                return 400, "application/json", b'{"fehler": "kein Objekt"}'
            self.speicher.stand_setzen(d)
            return 200, "application/json", b'{"ok": true}'
        if not isinstance(d, dict) or not LAUF_ID.match(str(d.get("id", ""))) or not isinstance(d.get("aufgaben"), list) \
                or d.get("format") != 1:
            return 422, "application/json", b'{"fehler": "kein Lauf im Format 1"}'
        self.speicher.lauf_ablegen(d)
        return 200, "application/json", b'{"ok": true}'


def handler(app: App):
    class H(BaseHTTPRequestHandler):
        def _los(self, methode: str):
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_KOERPER:
                self._senden(413, "application/json", b'{"fehler": "zu gross"}')
                return
            koerper = self.rfile.read(n) if n else b""
            self._senden(*app.antwort(methode, self.path, self.headers, koerper))

        def _senden(self, status: int, typ: str, body: bytes):
            self.send_response(status)
            if status == 303:
                self.send_header("Location", body.decode())
                body = b""
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802 — http.server's names
            self._los("GET")

        def do_POST(self):  # noqa: N802
            self._los("POST")

        def do_DELETE(self):  # noqa: N802
            self._los("DELETE")

        def log_message(self, fmt, *args):   # no query strings or bodies in the log
            pass
    return H


def main():
    daten = Path(os.environ.get("DATA_DIR") or "/data")
    app = App(Speicher(str(daten / "modelltest.db")), os.environ.get("MODELLTEST_KEY", "").strip(),
              os.environ.get("PROXY_SECRET", "").strip(), os.environ.get("BASE_PATH", ""))
    adresse = os.environ.get("LISTEN") or ":8080"
    host, _, port = adresse.rpartition(":")
    print(f"modelltest listens on {adresse}", flush=True)
    ThreadingHTTPServer((host or "0.0.0.0", int(port)), handler(app)).serve_forever()


if __name__ == "__main__":
    main()
