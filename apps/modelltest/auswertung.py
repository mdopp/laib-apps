"""The numbers of the page, computed from the runs as the Werkstatt keeps them (laib werkstatt/modelltest: the run
files' format 1). Only what is honest and comparable is counted (owner 2026-12-10: „die Zahlen sind wertlos …
Weniger ist mehr“): per suite and setting the newest run over the whole suite at today's version, every sample
scored, a game with its core as a gate (`ehrlich`). A task scores 0 to 1, averaged over its samples and summed per
suite. Anything not measured is None here, never 0."""
from datetime import datetime

DENKSTUFEN = ("aus", "niedrig", "mittel", "hoch", "maximal")
SUITE_NAME = {"basis": "Einfache Aufgaben", "real": "Echte Fälle aus dem Haushalt", "schwer": "Knifflige Aufträge",
              "offen": "Im Netz nachschlagen", "haushalt": "Im Haus sprechen",
              "spiele": "Spiele bauen: Voxel-Welt und Flipper"}
SUITE_REIHE = ("haushalt", "schwer", "real", "offen", "basis", "spiele")
MIN_AUFGABEN = 10       # below this many tasks no winner is named: „noch zu wenige Aufgaben“ (owner 2026-12-09)
# one name per preset, the same everywhere (owner 2026-12-09)
MODELLE = {"gemma-4-12b": "Gemma 4 12B", "qwen3.6-35b-a3b": "Qwen 3.6", "qwen3.8-27b": "Qwen 3.8 27B",
           "bonsai-27b": "Bonsai 27B", "qwen4-35b-a3b": "Qwen 4 Q2", "qwen4-q3": "Qwen 4 Q3",
           "qwen4-q4": "Qwen 4 Q4", "qwen4-q3-d3": "Qwen 4 Q3 · rät 3 voraus",
           "qwen4-q3-d4": "Qwen 4 Q3 · rät 4 voraus", "claude-opus": "Claude Opus", "claude-sonnet": "Claude Sonnet",
           "claude": "Claude"}
DENKEN = {"aus": "denkt nicht nach", "niedrig": "denkt kurz nach", "mittel": "denkt mittel lang nach",
          "hoch": "denkt gründlich nach", "maximal": "denkt am längsten nach", "an": "denkt nach"}


def _zahl(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 else None


# --- a run's settings ---------------------------------------------------------

def stufe_von(e: dict) -> str | None:
    """a run's thinking level (None: the lane's own); runs before the levels said only an or aus"""
    if e.get("denken") in DENKSTUFEN:
        return e["denken"]
    return None if e.get("think") is None else "an" if e["think"] else "aus"


def denken_text(stufe: str | None) -> str:
    """how long it thinks, in words; „“ for the box's everyday level"""
    return DENKEN.get(stufe, stufe or "")


SKILLS = {"am-i-right-and-am-i-done": "Selbstprüfung"}   # an instruction loaded for the test, by what it does


def skill_name(skill) -> str:
    """the key's part (unchanged, it tells rows apart)"""
    if not isinstance(skill, dict):
        return "–"
    return f"{'mit' if skill.get('wie') == 'geladen' else 'ohne'} {skill.get('name')}"


def skill_text(skill) -> str:
    """„mit Anleitung Selbstprüfung“: an instruction the model got for the test, or was tested without"""
    if not isinstance(skill, dict):
        return ""
    return f"{'mit' if skill.get('wie') == 'geladen' else 'ohne'} Anleitung „{SKILLS.get(skill.get('name'), skill.get('name'))}“"


def web_von(e: dict) -> str:
    return e.get("web") if e.get("web") in ("an", "aus") else "aus"


def schluessel(e: dict) -> str:
    """what makes a run its own row: model, preset, thinking level, mode, skill, web"""
    teile = (e.get("modell"), (e.get("preset") or {}).get("hash", "?"), stufe_von(e), e.get("modus", "einmal"),
             skill_name(e.get("skill")), web_von(e))
    return "|".join("" if x is None else str(x) for x in teile)


def vor_router_fix(e: dict) -> bool:
    """a route run before laib#1510 (2026-12-08): the router did not place its cards by their kind, every card
    started on the first model, and none of its tasks carries the placement (`einteilung`)"""
    return bool(e.get("route")) and not any(t.get("einteilung") for t in e.get("aufgaben") or [])


def modell_name(m: str | None, preset: dict | None = None) -> str:
    """one model's one name (MODELLE), else its preset's short name, else its id; a ladder „Leiter: A“ or „Leiter: A,
    prüft B“ (laib modelltest --leiter)"""
    if str(m).startswith("leiter:"):
        a, _, b = m[len("leiter:"):].partition(">")
        return "Leiter: " + modell_name(a, preset) + (f", prüft {modell_name(b)}" if b and b != a else "")
    if m in MODELLE:
        return MODELLE[m]
    p = preset or {}
    return p.get("short") or (p.get("label") or "").split(" (")[0] or m or "?"


def name(e: dict) -> str:
    """a model as a person reads it; a chain of models „A, bei Bedarf B“ with each one's thinking, and „alter
    Verteiler“ for a chain before the fix of 2026-12-08"""
    if e.get("route"):
        stufen = e.get("route_denken") or {}
        teile = [modell_name(m) + (f" ({denken_text(stufen[m])})" if stufen.get(m) else "") for m in e["route"]]
        return ", bei Bedarf ".join(teile) + (" (alter Verteiler)" if vor_router_fix(e) else "")
    return modell_name(e.get("modell"), e.get("preset"))


def etikett(e: dict, modus: bool = False) -> str:
    """one model in one condition, the same everywhere: its name, how long it thinks if not the everyday level,
    „ohne Websuche“; with modus a single question said too"""
    st = stufe_von(e)
    return (name(e) + (f" · {denken_text(st)}" if st else "") + (" · ohne Websuche" if web_von(e) == "aus" else "")
            + (f" · {skill_text(e.get('skill'))}" if e.get("skill") else "")
            + (" · eine einzelne Frage" if modus and e.get("modus", "einmal") == "einmal" else ""))


# --- sums ---------------------------------------------------------------------

def mittel(xs: list) -> float | None:
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def summe(e: dict, suite: str) -> dict:
    """per suite: the sum of each task's mean score over its samples, of how many tasks, how many samples each"""
    je: dict = {}
    for t in e.get("aufgaben") or []:
        if t.get("suite") == suite:
            b = t.get("bewertung") if isinstance(t.get("bewertung"), dict) else {}
            je.setdefault(t.get("id"), []).append(None if t.get("fehler") else _zahl(b.get("punkte")))
    m = [mittel(xs) for xs in je.values()]
    return {"punkte": round(sum(x for x in m if x is not None), 2), "von": len(je),
            "proben": len({t.get("probe", 0) for t in e.get("aufgaben") or [] if t.get("suite") == suite})}


# --- the results the overview shows (owner 2026-12-10) ------------------------------------------------------------

# Suites whose task is set and scored by more than their file: a game's prompt (its self-test, its thesis and log) and
# its gate live in the Werkstatt's agent and checker (laib#1542, #1546), and the suite's hash did not move with them,
# so the run's checker hash is part of the version (2026-12-11: a game run under an older prompt or gate drops out).
MIT_PRUEFER = {"spiele"}


def _version(e: dict, s: str):
    """a run's version of a suite: the suite file's hash, for MIT_PRUEFER with the run's checker hash"""
    info = (e.get("suiten") or {}).get(s)
    v = info.get("version") if isinstance(info, dict) else None
    return (v, e.get("pruefer")) if v and s in MIT_PRUEFER else v


def _datei(v):
    """the suite file's hash of a version (what the catalogue carries)"""
    return v[0] if isinstance(v, tuple) else v


def versionen(laeufe: list[dict]) -> dict:
    """per suite today's version: the one of the newest run that has the suite"""
    out: dict = {}
    for e in sorted(laeufe, key=lambda e: e.get("datum") or ""):
        for s in e.get("suiten") or {}:
            if v := _version(e, s):
                out[s] = v
    return out


def aufgaben_heute(laeufe: list[dict], katalog: dict | None) -> dict:
    """per suite the task ids of today's version: the catalogue's when it is at that version, else every task a run
    at that version did"""
    heute, out = versionen(laeufe), {}
    for s, v in heute.items():
        k = (katalog or {}).get(s)
        if isinstance(k, dict) and k.get("version") == _datei(v) and isinstance(k.get("aufgaben"), list):
            out[s] = {a.get("id") for a in k["aufgaben"] if isinstance(a, dict)}
        else:
            out[s] = {t.get("id") for e in laeufe if _version(e, s) == v for t in e.get("aufgaben") or [] if t.get("suite") == s}
    return out


def gewertet(t: dict) -> bool:
    """a sample that counts: no error, scored, and a game scored with its core as a gate (laib#1542: before it a black
    screen scored 40 %)"""
    b = t.get("bewertung") if isinstance(t.get("bewertung"), dict) else {}
    if t.get("fehler") or _zahl(b.get("punkte")) is None:
        return False
    return t.get("suite") != "spiele" or isinstance((b.get("details") or {}).get("kern"), dict)


def ganz(e: dict, s: str, ids: set) -> bool:
    """the run did every task of the suite's version and every sample of it counts"""
    ts = [t for t in e.get("aufgaben") or [] if t.get("suite") == s]
    return bool(ids) and {t.get("id") for t in ts} >= ids and all(gewertet(t) for t in ts if t.get("id") in ids)


def ehrlich(laeufe: list[dict], katalog: dict | None = None) -> list[dict]:
    """the only runs the overview counts: per suite and setting the newest run over the whole suite at today's
    version, each sample scored (gewertet); a run with several suites is cut into one part per suite. Left out: older
    versions, partial runs, a task with an error or unscored, a game before the gate, a route before the router fix"""
    heute, ids, beste = versionen(laeufe), aufgaben_heute(laeufe, katalog), {}
    for e in laeufe:
        if vor_router_fix(e):
            continue
        for s in SUITE_REIHE:
            if s not in heute or _version(e, s) != heute[s] or not ganz(e, s, ids[s]):
                continue
            teil = dict(e, suiten={s: e["suiten"][s]}, aufgaben=[t for t in e["aufgaben"] if t.get("suite") == s and t.get("id") in ids[s]])
            k = (s, schluessel(e))
            if k not in beste or (e.get("datum") or "") > (beste[k].get("datum") or ""):
                beste[k] = teil
    return list(beste.values())


def ergebnisse(teile: list[dict]) -> dict:
    """per suite (in SUITE_REIHE) its rows, best first: the model in its setting, its share of the points, over how
    many tasks and samples, when"""
    out: dict = {}
    for e in teile:
        s = next(iter(e["suiten"]))
        sm = summe(e, s)
        out.setdefault(s, []).append({"name": name(e) if e.get("modus") == "bote" else etikett(e, modus=True),
                                      "anteil": sm["punkte"] / sm["von"], "punkte": sm["punkte"], "n": sm["von"],
                                      "proben": sm["proben"], "datum": e.get("datum"),
                                      "claude": str(e.get("modell") or "").startswith("claude"), "modell": e.get("modell")})
    return {s: sorted(out[s], key=lambda r: -r["anteil"]) for s in SUITE_REIHE if s in out}


# --- what runs now ----------------------------------------------------------------

STILL_S = 60 * 60     # a card may work 20 minutes plus 15 for the GPU: past an hour on one task it is said


def _zeit(x) -> float | None:
    if isinstance(x, (int, float)):
        return float(x)
    try:
        return datetime.fromisoformat(x).timestamp()
    except (TypeError, ValueError):
        return None
