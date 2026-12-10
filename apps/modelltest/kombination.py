"""Does a model know when it needs help, and which pair of models reaches almost everything (laib#1509; owner
2026-12-09: a small fast model that hands off to a bigger one only when needed)? Computed from the honest runs only
(auswertung.ehrlich). Every agentic card ends with the model's self-assessment (`kalibrierung`), asked after its work,
so it never changes the score. A pair A>B is simulated where both ran the same task: A's score where A kept it, B's
where A would have handed it on, B's time added; computed, not measured. Right means full points.
"""
import auswertung as aw

MIN_AUFGABEN = aw.MIN_AUFGABEN   # the pairs picture needs this many common tasks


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


RECHNEN = ("code", "json", "sql", "units", "zahl")
GRUPPEN = ("Rechnen, Code, Daten", "Im Netz nachschlagen", "Urteilen, Fälle aus dem Haushalt")


def gruppe(t: dict) -> str:
    """a task's broad kind for the self-assessment per kind (owner 2026-12-09)"""
    return GRUPPEN[1] if t.get("suite") == "offen" else GRUPPEN[0] if t.get("art") in RECHNEN else GRUPPEN[2]


# --- the rows: a model with its settings ----------------------------------------------

def _ablegen(out: dict, key: str, kopf: dict, e: dict):
    """the run that stands for this row per suite version: the newest"""
    z = out.setdefault(key, dict(kopf, laeufe={}))
    for s, info in (e.get("suiten") or {}).items():
        v = info.get("version") if isinstance(info, dict) else None
        alt = z["laeufe"].get((s, v))
        if alt is None or (e.get("datum") or "") > (alt.get("datum") or ""):
            z["laeufe"][(s, v)] = e


def _proben(z: dict) -> dict:
    """(suite, version, task id) → its samples"""
    out: dict = {}
    for (s, v), e in z["laeufe"].items():
        for t in e.get("aufgaben") or []:
            if t.get("suite") == s and (p := _probe(t, t.get("bewertung"), t.get("zeit_s"))) is not None:
                p["gruppe"] = gruppe(t)
                out.setdefault((s, v, t.get("id")), []).append(p)
    return out


def _eindeutig(zs: dict):
    """two rows of one name are two conditions the name does not say (another preset of the model): the preset's
    hash tells them apart"""
    namen: dict = {}
    for z in zs.values():
        namen.setdefault(z["name"], []).append(z)
    for gleich in (g for g in namen.values() if len(g) > 1):
        for z in gleich:
            z["name"] += f" · Einstellung {str(z.get('hash') or '?')[:6]}"


def zeilen(laeufe: list[dict]) -> dict:
    """every agentic single model with its settings (a route's run is no model of its own: left out)"""
    out: dict = {}
    for e in laeufe:
        if e.get("modus") == "agent" and not e.get("route"):
            _ablegen(out, aw.schluessel(e), {"art": "einzeln", "name": aw.etikett(e), "modell": e.get("modell"),
                                             "denken": aw.stufe_von(e), "hash": (e.get("preset") or {}).get("hash")}, e)
    for key, z in out.items():
        z["key"], z["proben"] = key, _proben(z)
    zs = {k: z for k, z in out.items() if z["proben"]}
    _eindeutig(zs)
    for z in zs.values():
        z["start"] = z["name"]
    return zs


def _alle(z: dict) -> list[dict]:
    return [x for ps in z["proben"].values() for x in ps]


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


def auswerten(laeufe: list[dict]) -> dict:
    """the two pictures' data, from the honest runs"""
    alle = zeilen(laeufe)
    zs = {k: z for k, z in alle.items() if not leiter(z)}
    return {"paarbild": paarbild(zs, alle), "je_gruppe": je_gruppe(zs)}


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
