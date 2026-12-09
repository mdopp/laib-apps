"""Does a model know when it needs help, and which pair of models reaches almost everything (laib#1509; owner
2026-12-09: a small fast model that hands off to a bigger one only when needed)? Computed from the runs only. Every
agentic card ends with the model's self-assessment (`kalibrierung`), asked after its work, so it never changes the
score. A pair A>B is simulated where both ran the same task in the same suite version: A's score where A kept it,
B's where A would have handed it on, plus the switch and B's time; computed, not measured. Right means full points.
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
    out = {"punkte": p, "zeit_s": aw._zahl(zeit_s), "weitergeben": k["weitergeben"] if k else None, "sicher": k["sicher"] if k else None}
    if isinstance(t.get("leiter"), dict):   # a ladder's task: its first step, thinking off, on its own
        s1 = (t["leiter"].get("schritte") or [{}])[0]
        out["erst"] = {"punkte": aw._zahl(s1.get("punkte")), "zeit_s": aw._zahl(s1.get("zeit_s"))}
    return out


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
            if t.get("suite") == s and (not suite or s in ((suite,) if isinstance(suite, str) else suite)):
                p = probe_von(t, z["art"], z.get("schnell"))
                if p is not None:
                    p["gruppe"] = gruppe(t)
                    out.setdefault((s, v, t.get("id")), []).append(p)
    return out


RECHNEN = ("code", "json", "sql", "units", "zahl")
GRUPPEN = ("Rechnen, Code, Daten", "Im Netz nachschlagen", "Urteilen, Fälle aus dem Haushalt")


def gruppe(t: dict) -> str:
    """a task's broad kind for the self-assessment per kind (owner 2026-12-09)"""
    return GRUPPEN[1] if t.get("suite") == "offen" else GRUPPEN[0] if t.get("art") in RECHNEN else GRUPPEN[2]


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


def zeilen(laeufe: list[dict], suite: str | tuple = "") -> dict:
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


def kalibrierung(z: dict) -> dict | None:
    """the 2×2 of one row over its samples with an answer: kept and right, kept and wrong (missed), handed on and
    wrong (good), handed on and right (wasted); success alone, the hand-over rate, how often its own decision was
    right"""
    xs = _alle(z)
    mit = [x for x in xs if x["weitergeben"] is not None]
    if not mit:
        return None
    zelle = {(w, r): sum(1 for x in mit if x["weitergeben"] is w and (x["punkte"] >= 1) is r) for w in (True, False) for r in (True, False)}
    n = len(mit)
    return {"name": z["start"], "key": z["key"], "modell": z["modell"], "n": n,
            "behalten_richtig": zelle[(False, True)], "behalten_falsch": zelle[(False, False)],
            "abgegeben_falsch": zelle[(True, False)], "abgegeben_richtig": zelle[(True, True)],
            "proben": len(xs),
            "abgabe": (zelle[(True, False)] + zelle[(True, True)]) / n,
            "entscheidung": (zelle[(False, True)] + zelle[(True, False)]) / n,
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


def leiter(z: dict) -> bool:
    """a ladder run's row (laib modelltest --leiter): drawn as a line from its first step, never as a model of its own"""
    return str(z.get("modell") or "").startswith("leiter:")


def leitern(zs: dict, ks: list) -> list[dict]:
    """every ladder that answered all of ks: from its first step (thinking off) to where it ended (checked, perhaps
    reworked; the checker's load counted); the same model twice dashed, another checker solid"""
    out = []
    for z in zs.values():
        xs = [(z["proben"].get(k) or [None])[0] for k in ks] if leiter(z) and ks else [None]
        if any(x is None or x["zeit_s"] is None or None in (x.get("erst") or {None: None}).values() for x in xs):
            continue
        a, _, b = z["modell"][len("leiter:"):].partition(">")
        m = lambda f: sum(map(f, xs)) / len(xs)   # noqa: E731,B023
        start = z["name"].removeprefix("Leiter: ").split(", prüft ")[0].split(" · ")[0]   # its preset's name for the start
        out.append({"name": start, "pruefer": aw.modell_name(b) if b not in ("", a) else start, "gleich": b in ("", a),
                    "von": {"zeit": m(lambda x: x["erst"]["zeit_s"]) / 60, "punkte": m(lambda x: x["erst"]["punkte"])},
                    "nach": {"zeit": m(lambda x: x["zeit_s"]) / 60, "punkte": m(lambda x: x["punkte"])}})
    return out


def auswerten(laeufe: list[dict], suite: str = "") -> dict:
    """everything the page's three parts show, from the runs that pass its filters"""
    alle = zeilen(laeufe, suite)
    zs = {k: z for k, z in alle.items() if not leiter(z)}
    kosten, gemessen = wechselkosten(laeufe)
    m = matrix(zs, kosten)
    paare = [p for p in m["zellen"].values() if p]
    return {"kalibrierung": sorted((k for z in starter(zs) if (k := kalibrierung(z))), key=lambda k: -k["entscheidung"]),
            "matrix": m, "paare": paare, "kosten": kosten, "kosten_gemessen": gemessen, "empfehlung": empfehlung(paare),
            "routen": routen(zs, kosten), "je_art": je_art(zs, kosten, arten([e for e in laeufe if not aw.vor_router_fix(e)])),
            "vor_fix": vor_fix(laeufe), "paarbild": paarbild(zs, alle), "je_gruppe": je_gruppe(zs)}


# --- the two pictures (owner 2026-12-09): pairs over time, self-assessment per kind ---------

def _richtig(x: dict) -> bool:
    """its own assessment was right: kept a right answer, or handed on a wrong one"""
    return x["weitergeben"] is not (x["punkte"] >= 1)


def _alltag(zs: dict) -> list[dict]:
    """each model once, as the box uses it every day: alone, the workers' thinking, the web, no extra instruction"""
    return [z for z in zs.values() if z["art"] == "einzeln" and z["key"].split("|")[2:] == ["", "agent", "–", "an"]]


def _claude(z: dict) -> bool:
    return str(z["modell"] or "").startswith("claude")


def _stand(z: dict, k) -> dict:
    """one task of a row: its first answered sample"""
    return next(x for x in z["proben"][k] if x["weitergeben"] is not None)


def _gemeinsam(zs: list[dict]) -> list:
    """the tasks every row answered (the same set for everyone)"""
    sets = [{k for k, ps in z["proben"].items() if any(x["weitergeben"] is not None and x["zeit_s"] is not None for x in ps)} for z in zs]
    return sorted(set.intersection(*sets)) if sets else []


HELFER = "qwen4-q4"     # the helper for now (owner 2026-12-09); without its data the strongest box model


def _eins(z: dict, a: dict, h: dict, ks: list) -> dict:
    """one model on the common tasks ks: alone, and with handing on to the helper h"""
    def m(f):
        return sum(f(k) for k in ks) / len(ks)
    return {"name": z["name"], "claude": _claude(z), "zeit": m(lambda k: a[k]["zeit_s"]) / 60, "punkte": m(lambda k: a[k]["punkte"]),
            "richtig": m(lambda k: _richtig(a[k])), "abgabe": m(lambda k: a[k]["weitergeben"]),
            "verpasst": m(lambda k: not a[k]["weitergeben"] and a[k]["punkte"] < 1),
            "mit": h and {"zeit": m(lambda k: a[k]["zeit_s"] + (h[k]["zeit_s"] if a[k]["weitergeben"] else 0)) / 60,
                          "punkte": m(lambda k: (h[k] if a[k]["weitergeben"] else a[k])["punkte"])}}


def paarbild(zs: dict, mit_leitern: dict | None = None) -> dict:
    """the pairs picture: per box model alone (time, points, how often its assessment was right) and with handing on
    to the helper (HELFER) (its time added on the handed-on tasks); Claude a reference dot, never a helper"""
    alle, ohne = [z for z in _alltag(zs) if any(x["weitergeben"] is not None for x in _alle(z))], []
    while len(_gemeinsam(alle)) < MIN_AUFGABEN and len(alle) > 2:   # a model new to the test waits, not the picture
        ohne.append(max(alle, key=lambda z: (len(_gemeinsam([y for y in alle if y is not z])), -len(_gemeinsam([z])))))
        alle = [z for z in alle if z is not ohne[-1]]
    ks = _gemeinsam(alle)
    if len(ks) < MIN_AUFGABEN:
        return {"n": len(ks), "modelle": [], "helfer": None, "ohne": [], "leitern": []}
    m = lambda f: sum(f(k) for k in ks) / len(ks)   # noqa: E731
    haus = [z for z in alle if not _claude(z)]
    helfer_z = next((z for z in haus if z["modell"] == HELFER), None) \
        or max(haus, key=lambda z: m(lambda k: _stand(z, k)["punkte"]), default=None)
    h = {k: _stand(helfer_z, k) for k in ks} if helfer_z else {}
    out = []
    for z in alle:
        d = _eins(z, {k: _stand(z, k) for k in ks}, h, ks)
        if d["claude"] or z is helfer_z or not d["abgabe"]:
            d["mit"] = None
        out.append(d)
    return {"n": len(ks), "modelle": out, "helfer": helfer_z["name"] if helfer_z else None, "ohne": [z["name"] for z in ohne],
            "leitern": leitern(mit_leitern or {}, ks)}


def je_gruppe(zs: dict) -> list[dict]:
    """per broad kind and box model: right assessments, wrong kept without a word, right handed on for nothing"""
    out = []
    for g in GRUPPEN:
        for z in (z for z in _alltag(zs) if not _claude(z)):
            xs = [x for x in _alle(z) if x["weitergeben"] is not None and x.get("gruppe") == g]
            if xs:
                out.append({"gruppe": g, "name": z["name"], "n": len(xs), "richtig": sum(map(_richtig, xs)) / len(xs),
                            "verpasst": sum(1 for x in xs if not x["weitergeben"] and x["punkte"] < 1) / len(xs),
                            "unnoetig": sum(1 for x in xs if x["weitergeben"] and x["punkte"] >= 1) / len(xs)})
    return out


ZWECKE = (("haushalt",), ("schwer", "real"), ("offen",))   # „Welches Modell wofür“: each use and its suites


def _anders(zs: dict) -> dict | None:
    """the best box model at another thinking level (otherwise as every day), over its own tasks, MIN_AUFGABEN at least"""
    rows = [z for z in zs.values() if z["art"] == "einzeln" and not _claude(z) and not leiter(z) and z["key"].split("|")[2] != ""
            and z["key"].split("|")[3:] == ["agent", "–", "an"]]
    out = [{"name": z["name"], "n": len(z["proben"]), "punkte": aw.mittel([aw.mittel([x["punkte"] for x in ps]) for ps in z["proben"].values()]),
            "zeit": (aw.mittel([x["zeit_s"] for x in _alle(z)]) or 0) / 60} for z in rows]
    return max((d for d in out if d["n"] >= MIN_AUFGABEN), key=lambda d: d["punkte"], default=None)   # never a small run


KURZ = {"haushalt": "Haus", "schwer": "schwer", "real": "echt", "offen": "Netz"}


def wofuer(laeufe: list[dict]) -> list[dict]:
    """per use the box's best model as the box uses it every day, ranked only when it answered all the use's tasks at
    today's versions (owner 2026-12-09); computed like the pairs picture; Claude beside it; a better run at another
    thinking level only as a second line; the incomplete ones named with how far they are"""
    out, heute = [], aw.versionen(laeufe)
    for suiten in ZWECKE:
        basis = " + ".join(KURZ[s] for s in suiten)
        if suiten == ("haushalt",):   # the voice assistant: one setting, no self-assessment; the suite's own ranking
            rang = aw.vergleich(laeufe).get("haushalt", {}).get("rang") or []
            eins = lambda z: {"name": aw.name(z["lauf"]), "punkte": aw.anteil(z), "zeit": z["summe"]["min_je_aufgabe"]}   # noqa: E731
            voll = [z for z in rang if not z["teil"]]
            if rang:
                out.append({"zweck": aw.ZWECK["haushalt"], "basis": basis, "n": voll[0]["summe"]["von"] if voll else 0,
                            "best": next((eins(z) for z in voll if not _claude(z["lauf"])), None),
                            "claude": next((eins(z) for z in voll if _claude(z["lauf"])), None), "anders": None,
                            "fehlt": [(aw.name(z["lauf"]), z["summe"]["von"], rang[0]["summe"]["von"]) for z in rang if z["teil"]]})
            continue
        zs = {k: dict(z, proben={t: ps for t, ps in z["proben"].items() if heute.get(t[0]) == t[1]})
              for k, z in zeilen(laeufe, suiten).items()}
        alltag = [z for z in _alltag(zs) if any(x["weitergeben"] is not None for x in _alle(z))]
        alle = set().union(*[_gemeinsam([z]) for z in alltag]) if alltag else set()
        voll = {z["key"]: z for z in alltag if len(_gemeinsam([z])) == len(alle)}
        b = paarbild(voll) if voll else {"modelle": [], "n": 0}
        haus, cl = [d for d in b["modelle"] if not d["claude"]], [d for d in b["modelle"] if d["claude"]]
        best = max(haus, key=lambda d: (round(d["punkte"], 3), -d["zeit"]), default=None)
        anders = _anders(zs)
        out.append({"zweck": aw.ZWECK[suiten[0]], "basis": basis, "n": len(alle), "best": best if len(alle) >= MIN_AUFGABEN else None,
                    "claude": max(cl, key=lambda d: d["punkte"], default=None),
                    "anders": anders if best and anders and anders["punkte"] > best["punkte"] else None,
                    "fehlt": [(z["name"], len(_gemeinsam([z])), len(alle)) for z in alltag if z["key"] not in voll and not _claude(z)]})
    return out
