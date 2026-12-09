"""The results, in one SQLite file in the app's data folder (WAL): every run the Werkstatt sent, whole, as it
keeps it in /workspace/modelltest/laeufe, and what a run does right now (its progress). The Werkstatt sends a run
again after every task and at its end; the newest copy replaces the one before."""
import json
import sqlite3
import threading
import time


class Speicher:
    def __init__(self, pfad: str):
        self.db = sqlite3.connect(pfad, check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA busy_timeout=5000")
        self.db.execute("CREATE TABLE IF NOT EXISTS laeufe (id TEXT PRIMARY KEY, modell TEXT, datum TEXT, "
                        "inhalt TEXT NOT NULL, empfangen REAL NOT NULL)")
        self.db.execute("CREATE TABLE IF NOT EXISTS stand (nr INTEGER PRIMARY KEY CHECK (nr = 1), inhalt TEXT NOT NULL, "
                        "empfangen REAL NOT NULL)")
        self.lock = threading.Lock()
        self.version = 0          # rises with every write: the page's numbers are computed again only then
        self._cache: tuple[int, list[dict]] | None = None

    def lauf_ablegen(self, lauf: dict):
        with self.lock:
            self.db.execute("INSERT INTO laeufe (id, modell, datum, inhalt, empfangen) VALUES (?, ?, ?, ?, ?) "
                            "ON CONFLICT(id) DO UPDATE SET modell=excluded.modell, datum=excluded.datum, "
                            "inhalt=excluded.inhalt, empfangen=excluded.empfangen",
                            (lauf["id"], lauf.get("modell"), lauf.get("datum"), json.dumps(lauf, ensure_ascii=False), time.time()))
            self.version += 1

    def lauf_loeschen(self, lid: str) -> bool:
        """a run the Werkstatt sent by mistake (a test's, 2026-12-09); True when there was one"""
        with self.lock:
            n = self.db.execute("DELETE FROM laeufe WHERE id = ?", (lid,)).rowcount
            self.version += 1
        return n > 0

    def liste(self) -> list[dict]:
        """id, model and date of every stored run, for the Werkstatt to compare with its own (no content)"""
        with self.lock:
            return [{"id": i, "modell": m, "datum": d} for i, m, d in self.db.execute("SELECT id, modell, datum FROM laeufe ORDER BY datum, id")]

    def laeufe(self) -> list[dict]:
        """every run, oldest first; parsed once per version"""
        with self.lock:
            if self._cache and self._cache[0] == self.version:
                return self._cache[1]
            rows = self.db.execute("SELECT inhalt FROM laeufe ORDER BY datum, id").fetchall()
            out = [json.loads(r[0]) for r in rows]
            self._cache = (self.version, out)
            return out

    def lauf(self, lid: str) -> dict | None:
        with self.lock:
            r = self.db.execute("SELECT inhalt FROM laeufe WHERE id = ?", (lid,)).fetchone()
        return json.loads(r[0]) if r else None

    def stand_setzen(self, stand: dict):
        with self.lock:
            self.db.execute("INSERT INTO stand (nr, inhalt, empfangen) VALUES (1, ?, ?) ON CONFLICT(nr) DO UPDATE SET "
                            "inhalt=excluded.inhalt, empfangen=excluded.empfangen", (json.dumps(stand, ensure_ascii=False), time.time()))

    def stand(self) -> tuple[dict | None, float | None]:
        """what runs now, and when the Werkstatt said so"""
        with self.lock:
            r = self.db.execute("SELECT inhalt, empfangen FROM stand WHERE nr = 1").fetchone()
        return (json.loads(r[0]), r[1]) if r else (None, None)
