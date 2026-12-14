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
        self.db.execute("CREATE TABLE IF NOT EXISTS plan (nr INTEGER PRIMARY KEY AUTOINCREMENT, inhalt TEXT NOT NULL, "
                        "status TEXT NOT NULL, lauf TEXT, satz TEXT, angelegt REAL NOT NULL, geaendert REAL NOT NULL)")
        self.db.execute("CREATE TABLE IF NOT EXISTS merk (k TEXT PRIMARY KEY, inhalt TEXT NOT NULL, empfangen REAL NOT NULL)")
        self.lock = threading.Lock()
        self.version = 0          # rises with every write: the page's numbers are computed again only then
        self._cache: tuple[int, list[dict]] | None = None

    def lauf_ablegen(self, lauf: dict):
        """the run without its task catalogue; the catalogue kept per suite, its newest version"""
        lauf = dict(lauf)
        katalog = lauf.pop("katalog", None)
        if isinstance(katalog, dict):
            alt = self.gemerkt("katalog")[0] or {}
            alt.update({k: v for k, v in katalog.items() if isinstance(v, dict) and isinstance(v.get("aufgaben"), list)})
            self.merken("katalog", alt)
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

    # --- the owner's plan (2026-12-09): the tests he queued, and how each ended ---------------------

    def planen(self, eintraege: list[dict]):
        jetzt = time.time()
        with self.lock:
            for x in eintraege:
                self.db.execute("INSERT INTO plan (inhalt, status, angelegt, geaendert) VALUES (?, 'geplant', ?, ?)",
                                (json.dumps(x, ensure_ascii=False), jetzt, jetzt))

    def plan(self) -> list[dict]:
        """every item, oldest first: its content, nr, status, run, sentence and times"""
        with self.lock:
            rows = self.db.execute("SELECT nr, inhalt, status, lauf, satz, angelegt, geaendert FROM plan ORDER BY nr").fetchall()
        return [dict(json.loads(i), nr=n, status=st, lauf=lf, satz=sz, angelegt=a, geaendert=g) for n, i, st, lf, sz, a, g in rows]

    def plan_melden(self, nr: int, status: str, lauf: str | None, satz: str | None, karte: int | None = None) -> bool:
        """an item's state as the Werkstatt says it; „geplant“ (why it still waits) only while it waits, a removal's card
        number kept with the item"""
        with self.lock:
            if status == "geplant":
                return self.db.execute("UPDATE plan SET satz=? WHERE nr=? AND status='geplant'", (satz, nr)).rowcount > 0 or \
                    self.db.execute("SELECT 1 FROM plan WHERE nr=?", (nr,)).fetchone() is not None
            if karte is not None:
                self.db.execute("UPDATE plan SET inhalt=json_set(inhalt, '$.karte', ?) WHERE nr=?", (karte, nr))
            return self.db.execute("UPDATE plan SET status=?, lauf=COALESCE(?, lauf), satz=?, geaendert=? WHERE nr=?",
                                   (status, lauf, satz, time.time(), nr)).rowcount > 0

    def plan_entfernen(self, nr: int) -> bool:
        """only what has not started"""
        with self.lock:
            return self.db.execute("DELETE FROM plan WHERE nr=? AND status='geplant'", (nr,)).rowcount > 0

    def merken(self, k: str, wert):
        with self.lock:
            self.db.execute("INSERT INTO merk (k, inhalt, empfangen) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET "
                            "inhalt=excluded.inhalt, empfangen=excluded.empfangen", (k, json.dumps(wert, ensure_ascii=False), time.time()))

    def gemerkt(self, k: str) -> tuple:
        """(the value, when) or (None, None)"""
        with self.lock:
            r = self.db.execute("SELECT inhalt, empfangen FROM merk WHERE k=?", (k,)).fetchone()
        return (json.loads(r[0]), r[1]) if r else (None, None)
