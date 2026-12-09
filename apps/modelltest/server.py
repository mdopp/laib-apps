"""modelltest: the page of the box's model tests (laib-apps, apps.<domain>/modelltest/).

Two doors, one port:
- The family's: Caddy, after Authelia let an admin in, sends X-Modelltest-Proxy with the route's secret. The
  pages answer only with it (ADR 0012 §3): the port is published beyond loopback for the Werkstatt, so a
  container on the box could otherwise read them without a login.
- The Werkstatt's: POST /api/lauf (a run, whole, as `werkstatt modelltest` keeps it) and POST /api/fortschritt
  (what runs now), each with MODELLTEST_KEY as a bearer. Nothing else is written.

On the sites host Caddy strips /modelltest before the request arrives; BASE_PATH says what it was."""
import hmac
import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import auswertung as aw
import seite
from speicher import Speicher

PROXY_HEADER = "X-Modelltest-Proxy"
MAX_KOERPER = 16 << 20                       # one run is a few hundred KB; the largest so far 120 KB
LAUF_ID = re.compile(r"^[0-9]{8}-[0-9]{6}-[A-Za-z0-9._-]{1,160}$")
CSS = (Path(__file__).with_name("gestaltung.css")).read_bytes()


def gleich(a: str, b: str) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(a.encode(), b.encode())


class App:
    def __init__(self, speicher: Speicher, key: str, proxy_secret: str, base: str, uhr=time.time):
        self.speicher, self.key, self.proxy_secret, self.base, self.uhr = speicher, key, proxy_secret, base, uhr

    def antwort(self, methode: str, pfad: str, kopf, koerper: bytes) -> tuple[int, str, bytes]:
        """(status, content type, body) for one request; kopf is case-insensitive (http.client's headers)"""
        teile = urlsplit(pfad)
        p = teile.path
        if methode == "GET" and p == "/healthz":
            return 200, "text/plain", b"ok\n"
        if (api := self.api(methode, p, kopf, koerper)) is not None:
            return api
        if methode != "GET":
            return 405, "text/plain; charset=utf-8", "Nur Lesen.\n".encode()
        if not gleich(kopf.get(PROXY_HEADER, ""), self.proxy_secret):
            return 403, "text/plain; charset=utf-8", "Bitte über die Seiten der Box öffnen und anmelden.\n".encode()
        if p == "/gestaltung.css":
            return 200, "text/css; charset=utf-8", CSS
        if p == "/stand.json":
            stand, empfangen = self.speicher.stand()
            lauf = self.speicher.lauf(stand["lauf"]) if stand and isinstance(stand.get("lauf"), str) else None
            return 200, "application/json", json.dumps(aw.live(stand, empfangen, lauf, self.uhr()), ensure_ascii=False).encode()
        if p in ("/", "/details"):
            return self.html(self.seite(p, teile.query))
        if p.startswith("/lauf/"):
            lid = unquote(p[len("/lauf/"):])
            x = self.speicher.lauf(lid) if LAUF_ID.match(lid) else None
            if x is None:
                return 404, "text/html; charset=utf-8", seite.rahmen("Nicht gefunden", "<h1>Diesen Lauf gibt es hier nicht</h1>"
                                                                     f"<p><a href='{seite.e(seite.link(self.base, '/'))}'>Zur Übersicht</a></p>",
                                                                     self.base).encode()
            return self.html(seite.lauf_seite(x, self.base))
        return 404, "text/plain; charset=utf-8", "Nicht gefunden.\n".encode()

    def seite(self, p: str, query: str) -> str:
        """the overview, or the details page (also for an old overview link with filters: they are there now)"""
        stand, empfangen = self.speicher.stand()
        j = aw.live(stand, empfangen, None, self.uhr())
        if p == "/" and not query:
            return seite.uebersicht(self.speicher.laeufe(), j, self.base)
        f = seite.filter_von({k: v[0] for k, v in parse_qs(query).items()})
        return seite.details(self.speicher.laeufe(), j, f, self.base)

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
        return None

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
