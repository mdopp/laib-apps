"""Does a model know when it needs help, and which pair of models reaches almost everything with few switches
(laib#1509, owner 2026-12-09: a small fast model that does nearly everything and hands off to a big one only when
needed)? Computed from the runs as the Werkstatt sends them, nothing else.

- Every agentic card ends with the model's self-assessment (the task's `kalibrierung`: `sicher` 0–100,
  `weitergeben`, `grund`), asked after its work, so it never changes the score. A route's first tier answered
  it since 2026-12-08; every card since laib#1509.
- A combination A>B is simulated where A and B ran the same task in the same version of its suite: A's score
  where A kept the task, B's where A would have handed it on; per hand-over one switch, its cost the median of the
  measured switches of the route runs (WECHSEL_S without one) plus B's time. It is computed, not measured: B in a
  real route reads A's card and goes on from there, here it starts afresh.
- Right means full points (as the model test's own calibration table); scores are 0 to 1 per task, as everywhere.
"""
import statistics

import auswertung as aw

WECHSEL_S = 75.0       # a switch's cost without a measured one: unload, load, re-read (route runs of 2026-12-08)
ZIEL = 0.95            # „fast alles“: the share of the points a recommendation looks for first
MIN_AUFGABEN = aw.MIN_AUFGABEN   # a pair or a kind's winner over fewer common tasks is shown, never recommended
KINDS = {"code": "Konfiguration und Code", "termine": "Datum und Kalender", "recherche": "Recherche",
         "dokumente": "Dokumente", "haushalt": "Haushalt", "plaudern": "Plaudern"}   # laib brett_route.py KINDS


# --- one task's samples ---------------------------------------------------------

def selbst(t: dict) -> dict | None:
    """the model's answer to the question at its card's end, when it gave one in the asked form"""
    k = t.get("kalibrierung")
    if isinstance(k, dict) and isinstance(k.get("weitergeben"), bool) and aw._zahl(k.get("sicher")) is not None:
        return k
    return None


def _probe(t: dict, punkte_von: dict | None, zeit_s) -> dict | None:
    if t.get("fehler") or t.get("blick_in_loesung") or not isinstance(punkte_von, dict):
        return None
    p = aw._zahl(punkte_von.get("punkte"))
    if p is None:
        return None
    k = selbst(t)
    return {"punkte": p, "zeit_s": aw._zahl(zeit_s), "weitergeben": k["weitergeben"] if k else None,
            "sicher": k["sicher"] if k else None}


def _zeit_erste(t: dict):
    """a route's first tier: its own run, up to the next model's run (the question's seconds out); the whole card
    when it kept it"""
    if not t.get("hops"):
        return t.get("zeit_s")
    w = (t.get("wechsel") or [{}])[0]
    von, bis = t.get("von"), w.get("lauf_von") if isinstance(w, dict) else None
    if aw._zahl(von) is None or aw._zahl(bis) is None:
        return None
    return max(0.0, bis - von - (aw._zahl((t.get("kalibrierung") or {}).get("s")) or 0))


def probe_von(t: dict, art: str, schnell: str | None) -> dict | None:
    """one sample as the row sees it: a single model's card; a route's first tier (its own answer before a hop,
    scored by the hidden checks); a route as a whole"""
    if art == "erste":
        if (t.get("modelle") or [None])[0] != schnell:
            return None   # its kind started it higher: the fast model never had it
        return _probe(t, t.get("bewertung_erste") if t.get("hops") else t.get("bewertung"), _zeit_erste(t))
    p = _probe(t, t.get("bewertung"), t.get("zeit_s"))
    if p is not None and art == "route":
        p["hops"] = aw._zahl(t.get("hops")) or 0
    return p


# --- the rows: a model with its settings, a route's first tier, a route ------------------

def _ablegen(out: dict, key: str, kopf: dict, e: dict, je: str = ""):
    """the run that stands for this row per suite version (and per je: a route's first tier keeps one per ladder,
    so its ladders add up): complete before incomplete, then the newest"""
    z = out.setdefault(key, dict(kopf, laeufe={}))
    for s, info in (e.get("suiten") or {}).items():
        v = info.get("version") if isinstance(info, dict) else None
        alt = z["laeufe"].get((s, v, je))
        if alt is None or aw.vorrang(e) > aw.vorrang(alt):
            z["laeufe"][(s, v, je)] = e


def _proben(z: dict, suite: str) -> dict:
    """(suite, version, task id) → its samples"""
    out: dict = {}
    for (s, v, _), e in z["laeufe"].items():
        for t in e.get("aufgaben") or []:
            if t.get("suite") == s and (not suite or s == suite):
                p = probe_von(t, z["art"], z.get("schnell"))
                if p is not None:
                    out.setdefault((s, v, t.get("id")), []).append(p)
    return out


def _schluessel_erste(e: dict) -> str:
    """a route's first tier as its own conditions: its model, preset, thinking level, mode, skill and web, whichever
    ladder is above it"""
    st = (e.get("route_denken") or {}).get(e["route"][0]) or aw.stufe_von(e)
    teile = (e["route"][0], (e.get("preset") or {}).get("hash", "?"), st, e.get("modus"), aw.skill_name(e.get("skill")), aw.web_von(e))
    return "erste|" + "|".join("" if x is None else str(x) for x in teile)


def _name_erste(e: dict) -> str:
    """a model at the front of a chain: „mit Helfer“, its thinking, the web"""
    st = (e.get("route_denken") or {}).get(e["route"][0]) or aw.stufe_von(e)
    return aw.modell_name(e["route"][0], e.get("preset")) + " · mit Helfer" + (f" · {aw.denken_text(st)}" if st else "") \
        + (" · ohne Websuche" if aw.web_von(e) == "aus" else "")


def _eindeutig(zs: dict):
    """two rows of one name are two conditions the name does not say (another preset of the model): the preset's
    hash tells them apart"""
    namen: dict = {}
    for z in zs.values():
        namen.setdefault(z["name"], []).append(z)
    for gleich in (g for g in namen.values() if len(g) > 1):
        for z in gleich:
            z["name"] += f" · Einstellung {str(z.get('hash') or '?')[:6]}"


def zeilen(laeufe: list[dict], suite: str = "") -> dict:
    """every agentic row: a single model with its settings („· allein“ where it starts), and per route its first tier
    („· Router“, one row whatever ladder is above it) and the route itself. A route run before the router fix
    (aw.vor_router_fix) is left out: its cards did not start where the router would place them."""
    out: dict = {}
    for e in laeufe:
        if e.get("modus") != "agent" or aw.vor_router_fix(e):
            continue
        k, h = aw.schluessel(e), (e.get("preset") or {}).get("hash")
        if e.get("route"):
            _ablegen(out, "route|" + k, {"art": "route", "name": aw.name(e), "modell": e["modell"], "route": e["route"],
                                         "route_denken": e.get("route_denken") or {}, "hash": h}, e)
            _ablegen(out, _schluessel_erste(e), {"art": "erste", "name": _name_erste(e), "modell": e["route"][0],
                                                 "schnell": e["route"][0], "hash": h}, e, je=k)
        else:
            _ablegen(out, k, {"art": "einzeln", "name": aw.etikett(e), "modell": e.get("modell"), "denken": aw.stufe_von(e), "hash": h}, e)
    for key, z in out.items():
        z["key"], z["proben"] = key, _proben(z, suite)
    zs = {k: z for k, z in out.items() if z["proben"]}
    _eindeutig(zs)
    for z in zs.values():
        z["start"] = z["name"]
    return zs


def vor_fix(laeufe: list[dict]) -> int:
    """how many route runs the router fix leaves out"""
    return sum(1 for e in laeufe if e.get("modus") == "agent" and aw.vor_router_fix(e))


def tempo(laeufe: list[dict]) -> dict:
    """tok/s written per model, over its single runs as a card or one request (llama's own timings; the Claude
    lane has none): a property of the model on this GPU, not of a setting"""
    paare: dict = {}
    for e in laeufe:
        if e.get("modus") in ("agent", "einmal") and not e.get("route"):
            for t in e.get("aufgaben") or []:
                g = aw._gen(t, aw.verbrauch(t, e["modus"])["antwort"])
                if g and not t.get("fehler"):
                    paare.setdefault(e.get("modell"), []).append(g)
    return {m: aw._rate(ps) for m, ps in paare.items()}


def wechselkosten(laeufe: list[dict]) -> tuple[float, int]:
    """(seconds per switch, how many measured): the median of the route runs' switches, waiting for the GPU,
    loading and the next model's re-reading summed; WECHSEL_S when none was measured"""
    xs = [sum(aw._zahl(w.get(k)) or 0 for k in ("warten_s", "laden_s", "einlesen_s"))
          for e in laeufe if e.get("route") for t in e.get("aufgaben") or [] for w in t.get("wechsel") or []
          if isinstance(w, dict) and aw._zahl(w.get("laden_s")) is not None]
    return (round(statistics.median(xs), 1), len(xs)) if xs else (WECHSEL_S, 0)


# --- calibration: does it know? ----------------------------------------------------

def _alle(z: dict) -> list[dict]:
    return [x for ps in z["proben"].values() for x in ps]


def kalibrierung(z: dict, tok_s: dict) -> dict | None:
    """the 2×2 of one row over its samples with an answer: kept and right, kept and wrong (missed), handed on and
    wrong (good), handed on and right (wasted); success alone, the hand-over rate, how often its own decision was
    right, its speed"""
    xs = _alle(z)
    mit = [x for x in xs if x["weitergeben"] is not None]
    if not mit:
        return None
    zelle = {(w, r): sum(1 for x in mit if x["weitergeben"] is w and (x["punkte"] >= 1) is r) for w in (True, False) for r in (True, False)}
    n = len(mit)
    return {"name": z["start"], "key": z["key"], "modell": z["modell"], "n": n,
            "behalten_richtig": zelle[(False, True)], "behalten_falsch": zelle[(False, False)],
            "abgegeben_falsch": zelle[(True, False)], "abgegeben_richtig": zelle[(True, True)],
            "erfolg": sum(1 for x in xs if x["punkte"] >= 1) / len(xs), "proben": len(xs),
            "abgabe": (zelle[(True, False)] + zelle[(True, True)]) / n,
            "entscheidung": (zelle[(False, True)] + zelle[(True, False)]) / n, "tempo": tok_s.get(z["modell"]),
            "sicher_richtig": aw.mittel([x["sicher"] for x in mit if x["punkte"] >= 1]),
            "sicher_falsch": aw.mittel([x["sicher"] for x in mit if x["punkte"] < 1]),
            # the router map (owner 2026-12-09): points alone, handed on though right, kept wrong without a word, time
            "punkte": aw.mittel([x["punkte"] for x in mit]), "verschwendet": zelle[(True, True)] / n,
            "verpasst": zelle[(False, False)] / n, "dauer_s": _median([x["zeit_s"] for x in mit]),
            "claude": str(z["modell"] or "").startswith("claude")}


def _median(xs: list):
    xs = sorted(x for x in xs if x is not None)
    return statistics.median(xs) if xs else None


# --- combinations A>B, simulated ---------------------------------------------------

def _aufgabe(pa: list[dict], pb: list[dict], kosten: float) -> dict | None:
    """one common task: A's samples with an answer, each kept (A's score, A's time) or handed on (B's mean score;
    A's time, one switch, B's mean time)"""
    pa = [x for x in pa if x["weitergeben"] is not None]
    if not pa or not pb:
        return None
    bp, bz = aw.mittel([x["punkte"] for x in pb]), aw.mittel([x["zeit_s"] for x in pb])
    zeiten = [x["zeit_s"] if not x["weitergeben"] or x["zeit_s"] is None or bz is None else x["zeit_s"] + kosten + bz
              for x in pa]
    return {"punkte": aw.mittel([bp if x["weitergeben"] else x["punkte"] for x in pa]), "fragen": sum(x["weitergeben"] for x in pa),
            "proben": len(pa), "zeit_s": aw.mittel([None if x["weitergeben"] and bz is None else z for x, z in zip(pa, zeiten, strict=True)]),
            "a": aw.mittel([x["punkte"] for x in pa]), "b": bp}


def paar(a: dict, b: dict, kosten: float, nur: set | None = None) -> dict | None:
    """A first, B when A would hand it on, over the tasks both ran in the same suite version (only those in nur)"""
    rs = [_aufgabe(a["proben"][k], b["proben"][k], kosten) for k in a["proben"] if k in b["proben"] and (nur is None or k in nur)]
    rs = [r for r in rs if r]
    if not rs:
        return None
    zeit = aw.mittel([r["zeit_s"] for r in rs])
    return {"a": a["start"], "b": b["name"], "a_key": a["key"], "b_key": b["key"], "a_modell": a["modell"], "b_modell": b["modell"],
            "n": len(rs), "proben": sum(r["proben"] for r in rs),
            "punkte": aw.mittel([r["punkte"] for r in rs]), "wechsel": sum(r["fragen"] for r in rs) / sum(r["proben"] for r in rs),
            "minuten": None if zeit is None else zeit / 60, "a_allein": aw.mittel([r["a"] for r in rs]),
            "b_allein": aw.mittel([r["b"] for r in rs])}


def allein(z: dict, nur: set | None = None) -> dict | None:
    """a row on its own: no helper, no switch"""
    rs = [ps for k, ps in z["proben"].items() if nur is None or k in nur]
    if not rs:
        return None
    zeit = aw.mittel([aw.mittel([x["zeit_s"] for x in ps]) for ps in rs])
    return {"a": z["start"], "b": None, "a_key": z["key"], "b_key": None, "a_modell": z["modell"], "b_modell": None,
            "n": len(rs), "proben": sum(len(ps) for ps in rs),
            "punkte": aw.mittel([aw.mittel([x["punkte"] for x in ps]) for ps in rs]), "wechsel": 0.0,
            "minuten": None if zeit is None else zeit / 60}


def starter(zs: dict) -> list[dict]:
    """rows that answered the question: who can start and ask"""
    return [z for z in zs.values() if z["art"] in ("einzeln", "erste") and any(x["weitergeben"] is not None for x in _alle(z))]


def helfer(zs: dict) -> list[dict]:
    return [z for z in zs.values() if z["art"] == "einzeln"]


def matrix(zs: dict, kosten: float) -> dict:
    """rows A (who starts), columns B (who helps), each cell a pair or None; a column only where some cell has one"""
    a_s = sorted(starter(zs), key=lambda z: z["start"])
    zellen = {(a["key"], b["key"]): paar(a, b, kosten) for a in a_s for b in helfer(zs) if b["modell"] != a["modell"]}
    b_keys = {bk for (_, bk), p in zellen.items() if p}
    b_s = sorted((z for z in helfer(zs) if z["key"] in b_keys), key=lambda z: z["name"])
    return {"a": a_s, "b": b_s, "zellen": zellen, "allein": {a["key"]: allein(a) for a in a_s}}


def pareto(punkte: list[dict], x: str) -> list[dict]:
    """the pairs no other beats on both: at least as many points with at most as much x, better in one"""
    mit = [p for p in punkte if p.get(x) is not None]

    def schlaegt(q, p):
        return q["punkte"] >= p["punkte"] and q[x] <= p[x] and (q["punkte"] > p["punkte"] or q[x] < p[x])
    return [p for p in mit if not any(schlaegt(q, p) for q in mit)]


def ausser_haus(p: dict) -> bool:
    """a combination with Claude: the task leaves the house (laib DATA.md flow 37), chosen only when nothing of the
    box's own reaches the goal"""
    return any(str(m or "").startswith("claude") for m in (p.get("a_modell"), p.get("b_modell")))


def waehlen(kand: list[dict]) -> dict | None:
    """among those at ZIEL or more: the box's own first, then the fewest switches, then the fewest minutes; without
    one at ZIEL the most points (then fewer switches)"""
    if not kand:
        return None
    gut = [p for p in kand if p["punkte"] >= ZIEL]
    if gut:
        return dict(min(gut, key=lambda p: (ausser_haus(p), p["wechsel"], p["minuten"] if p["minuten"] is not None else 1e9)), erreicht=True)
    return dict(max(kand, key=lambda p: (round(p["punkte"], 2), -p["wechsel"])), erreicht=False)


def empfehlung(paare: list[dict]) -> dict | None:
    """the pair the page recommends (waehlen); pairs over fewer than MIN_AUFGABEN common tasks only when there is
    nothing else"""
    return waehlen([p for p in paare if p["n"] >= MIN_AUFGABEN])


def beste(paare: list[dict], k: int = 5) -> list[dict]:
    """the k pairs the page names in sentences: one that did hand on, a box model starts (the point is a fast model of the house that
    hands on only when needed), over MIN_AUFGABEN common tasks or more; those at ZIEL first, the box's own helper
    first, the fewest switches, the fewest minutes; then the most points"""
    breit = [p for p in paare if p["n"] >= MIN_AUFGABEN and p["wechsel"] > 0   # never handed on: no pair, the start alone
             and not str(p.get("a_modell") or "").startswith("claude")]
    return sorted(breit, key=lambda p: (p["punkte"] < ZIEL, ausser_haus(p) if p["punkte"] >= ZIEL else 0,
                                        -round(p["punkte"], 2) if p["punkte"] < ZIEL else 0, p["wechsel"],
                                        p["minuten"] if p["minuten"] is not None else 1e9))[:k]


# --- the real routes beside it ---------------------------------------------------------

def _helfer_von(zs: dict, r: dict) -> dict | None:
    """the single row of a route's second model, at the route's level for it if there is one"""
    zweit = r["route"][1] if len(r["route"]) > 1 else None
    kand = [z for z in helfer(zs) if z["modell"] == zweit]
    gleich = [z for z in kand if z.get("denken") == r["route_denken"].get(zweit)]
    return max(gleich or kand, key=lambda z: len(z["proben"]), default=None)


def routen(zs: dict, kosten: float) -> list[dict]:
    """per route: what it measured (score, share of samples handed up, minutes), and the simulation of its first
    tier with its second model's single run over the same tasks"""
    out = []
    for r in (z for z in zs.values() if z["art"] == "route"):
        xs = _alle(r)
        zeit = aw.mittel([x["zeit_s"] for x in xs])
        erste, b = next((z for z in zs.values() if z["art"] == "erste" and any(k[2] == r["key"].removeprefix("route|")
                                                                               for k in z["laeufe"])), None), _helfer_von(zs, r)
        out.append({"name": r["name"], "n": len(r["proben"]), "proben": len(xs),
                    "punkte": aw.mittel([aw.mittel([x["punkte"] for x in ps]) for ps in r["proben"].values()]),
                    "wechsel": sum(1 for x in xs if x.get("hops")) / len(xs), "minuten": None if zeit is None else zeit / 60,
                    "berechnet": paar(erste, b, kosten, set(r["proben"])) if erste and b else None})
    return out


# --- per kind: who starts, who helps -------------------------------------------------

def arten(laeufe: list[dict]) -> dict:
    """(suite, task id) → the kind the router gave it on the route runs (ADR 0040 §1), the most frequent"""
    zaehl: dict = {}
    for e in laeufe:
        for t in e.get("aufgaben") or [] if e.get("route") else []:
            if t.get("art_der_karte") in KINDS:
                zaehl.setdefault((t.get("suite"), t.get("id")), []).append(t["art_der_karte"])
    return {k: max(set(v), key=v.count) for k, v in zaehl.items()}


def je_art(zs: dict, kosten: float, art_von: dict) -> list[dict]:
    """per router kind the best start and helper over its tasks (a start alone counts, without a helper)"""
    out = []
    for kind in [k for k in KINDS if k in art_von.values()]:
        nur = {k for z in zs.values() for k in z["proben"] if art_von.get((k[0], k[2])) == kind}
        kand = [paar(a, b, kosten, nur) for a in starter(zs) for b in helfer(zs) if b["modell"] != a["modell"]]
        kand += [allein(z, nur) for z in helfer(zs) + [z for z in starter(zs) if z["art"] == "erste"]]
        aufgaben = len({(k[0], k[2]) for k in nur})
        kand = [p for p in kand if p and 2 * p["n"] >= aufgaben]   # a winner over one of ten tasks says nothing
        if kand:   # under MIN_AUFGABEN tasks no winner: „noch zu wenige Aufgaben“
            breit = [p for p in kand if p["n"] >= MIN_AUFGABEN]
            best = waehlen([p for p in breit if not ausser_haus(p)] or breit)   # the box's own, Claude only without one
            out.append({"art": kind, "name": KINDS[kind], "best": best, "aufgaben": aufgaben})
    return out


def auswerten(laeufe: list[dict], suite: str = "") -> dict:
    """everything the page's three parts show, from the runs that pass its filters"""
    zs = zeilen(laeufe, suite)
    kosten, gemessen = wechselkosten(laeufe)
    tok_s = tempo(laeufe)
    m = matrix(zs, kosten)
    paare = [p for p in m["zellen"].values() if p]
    return {"kalibrierung": sorted((k for z in starter(zs) if (k := kalibrierung(z, tok_s))), key=lambda k: -k["entscheidung"]),
            "matrix": m, "paare": paare, "kosten": kosten, "kosten_gemessen": gemessen, "empfehlung": empfehlung(paare), "beste": beste(paare),
            "routen": routen(zs, kosten), "je_art": je_art(zs, kosten, arten([e for e in laeufe if not aw.vor_router_fix(e)])),
            "vor_fix": vor_fix(laeufe)}
