"""The Containerfile's ENTRYPOINT, run as the container runs it: from another
directory, the app's files where /app is. The install of 2026-12-08 was red
because `python3 -I` dropped /app from sys.path and server.py could not import
its neighbours; the unit tests import server themselves and never saw it."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent


def entrypoint():
    for zeile in (APP / "Containerfile").read_text().splitlines():
        if zeile.startswith("ENTRYPOINT "):
            return json.loads(zeile[len("ENTRYPOINT "):])
    raise AssertionError("Containerfile has no ENTRYPOINT")


def freier_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class EntrypointTest(unittest.TestCase):
    def test_entrypoint_starts_and_answers_healthz(self):
        befehl = [sys.executable if a == "python3" else a.replace("/app/", f"{APP}/") for a in entrypoint()]
        port = freier_port()
        with tempfile.TemporaryDirectory() as daten:
            env = dict(os.environ, DATA_DIR=daten, LISTEN=f"127.0.0.1:{port}", BASE_PATH="/modelltest",
                       PROXY_SECRET="p" * 32, MODELLTEST_KEY="k" * 32, PYTHONDONTWRITEBYTECODE="1")
            env.pop("PYTHONPATH", None)
            proc = subprocess.Popen(befehl, cwd="/", env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            try:
                antwort = None
                for _ in range(50):
                    if proc.poll() is not None:
                        self.fail("the entrypoint exited: " + proc.stdout.read())
                    try:
                        with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=1) as r:
                            antwort = r.status
                            break
                    except OSError:
                        time.sleep(0.1)
                self.assertEqual(antwort, 200)
            finally:
                proc.kill()
                proc.wait()


if __name__ == "__main__":
    unittest.main()
