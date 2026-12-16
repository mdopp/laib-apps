"""The Containerfile's ENTRYPOINT, run as the container runs it: from another directory, the app's files where
/app is, every file it imports copied (modelltest's install of 2026-12-08 was red on an import the unit tests
never saw). Without Bumper it says it is cut off and still answers /healthz."""
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent


def freier_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Entrypoint(unittest.TestCase):
    def test_it_starts_from_its_copied_files(self):
        datei = (APP / "Containerfile").read_text()
        befehl = json.loads(re.search(r"^ENTRYPOINT (.*)$", datei, re.M).group(1))
        kopiert = re.search(r"^COPY (.*) \./$", datei, re.M).group(1).split()
        with tempfile.TemporaryDirectory() as d:
            app = Path(d) / "app"
            app.mkdir()
            for f in kopiert:
                shutil.copy(APP / f, app / f)
            port = freier_port()
            env = dict(os.environ, WLAN_DATA=str(Path(d) / "data"), WLAN_PORT=str(port), WLAN_KEY="k",
                       BUMPER_MQTT_HOST="127.0.0.1", BUMPER_MQTT_PORT=str(freier_port()))
            p = subprocess.Popen([sys.executable] + befehl[1:-1] + [str(app / Path(befehl[-1]).name)], cwd=d, env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            self.addCleanup(p.kill)
            for _ in range(50):
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=1) as r:
                        self.assertEqual(r.status, 200)
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                p.kill()
                self.fail(p.stdout.read())
            p.kill()
            self.assertIn("ereignis=getrennt", p.stdout.read())
