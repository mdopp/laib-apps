"""bumper-start.sh: Bumper makes its CA and server certificate at its first start and keeps any it finds, so a
changed KEY_TYPE (ec or rsa; some MQTT robots only take RSA, Bumper's docs/reference/models.md) did nothing.
The start script moves the old ones aside when the key type changed, then starts Bumper, which makes new ones;
it never prints a key. Bumper is a stand-in here that says it ran; the real one made RSA and EC certificates
from this script in the Werkstatt on 2026-12-15 (v0.4.1 from source, openssl s_client on its 8444 and 8883)."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "bumper-start.sh"
FILES = ("ca.key", "ca.crt", "ca.pem", "bumper.key", "bumper.crt")


class Start(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.certs = Path(self.dir.name) / "certs"
        self.bin = Path(self.dir.name) / "bumper"
        self.bin.write_text("#!/bin/sh\necho bumper-ran\n")
        self.bin.chmod(0o755)

    def start(self, key_type, code=0):
        env = dict(os.environ, BUMPER_CERTS=str(self.certs), BUMPER_BIN=str(self.bin), CERT_KEY_TYPE=key_type)
        p = subprocess.run(["sh", str(SCRIPT)], env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(p.returncode, code, p.stdout + p.stderr)
        self.assertNotIn("PRIVATE KEY", p.stdout + p.stderr, "a key reached the log")
        return p

    def certificates(self, kind):
        self.certs.mkdir(exist_ok=True)
        for f in FILES:
            (self.certs / f).write_text(f"-----BEGIN PRIVATE KEY----- {kind} {f}\n")

    def test_the_first_start_leaves_the_certificates_to_bumper(self):
        p = self.start("ec")
        self.assertIn("bumper-ran", p.stdout)
        self.assertEqual((self.certs / ".laib-keytype").read_text().strip(), "ec")
        self.assertEqual([x.name for x in self.certs.iterdir()], [".laib-keytype"])

    def test_a_changed_key_type_moves_the_old_certificates_aside(self):  # Ablauf A-22
        self.start("ec")
        self.certificates("ec")
        p = self.start("rsa")
        self.assertIn("bumper-ran", p.stdout)
        self.assertIn("key type ec -> rsa", p.stdout)
        self.assertFalse(any((self.certs / f).exists() for f in FILES), "Bumper would keep the EC certificates")
        old = [d for d in self.certs.iterdir() if d.is_dir() and d.name.startswith("alt-")]
        self.assertEqual(len(old), 1)
        self.assertEqual(sorted(x.name for x in old[0].iterdir()), sorted(FILES), "an old certificate was lost, not kept")
        self.assertEqual((self.certs / ".laib-keytype").read_text().strip(), "rsa")

    def test_the_same_key_type_keeps_the_certificates(self):  # Ablauf A-22
        self.start("rsa")
        self.certificates("rsa")
        self.start("rsa")
        self.assertTrue(all((self.certs / f).exists() for f in FILES), "certificates of the same key type were moved")
        self.assertFalse(any(d.is_dir() for d in self.certs.iterdir()))

    def test_another_key_type_starts_nothing(self):  # Ablauf A-22
        self.certificates("ec")
        p = self.start("dsa", code=2)
        self.assertNotIn("bumper-ran", p.stdout)
        self.assertIn("KEY_TYPE=dsa", p.stderr)
        self.assertTrue(all((self.certs / f).exists() for f in FILES), "a refused start touched the certificates")


if __name__ == "__main__":
    unittest.main()
