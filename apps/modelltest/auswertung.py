"""The numbers of the page, computed from the runs as the Werkstatt keeps them (laib werkstatt/modelltest: the run
files' format 1). The rules are the model test's own (its `vergleich`): a task scores 0 to 1, averaged over its
samples and summed per suite; only the same version of a suite is ranked together; per model and setting the
newest complete run stands. Anything not measured is None here and „–“ on the page, never 0."""
from datetime import datetime

DENKSTUFEN = ("aus", "niedrig", "mittel", "hoch", "maximal")
SUITE_NAME = {"basis": "leicht", "real": "echt", "schwer": "schwer", "offen": "offen (Netz)", "haushalt": "Haushalt (Bote)"}
SUITE_REIHE = ("haushalt", "schwer", "real", "offen", "basis")
ZWECK = {"haushalt": "Im Haus sprechen: Licht, Termine, Einkauf",
         "schwer": "Knifflige Aufgaben und Code",
         "real": "Echte Fälle aus dem Haushalt",
         "offen": "Aktuelles im Netz nachschlagen",
         "basis": "Einfache Aufgaben"}
ART_NAME = {"code": "Code mit Tests", "zahl": "Rechnen", "rubrik": "Erklären (Richter)", "scan": "Scan lesen",
            "spiel": "Spiel bauen", "sql": "SQL", "units": "Systemd-Units", "json": "Daten als JSON", "termine": "Termine",
            "fakten": "Fakten aus Text", "menschen": "für Menschen schreiben", "haushalt": "Haushalt"}
STARK, SCHWACH = 0.75, 0.5        # a kind's mean score per task from which it is a strength, below which a weakness


# --- one task ---------------------------------------------------------------

def _zahl(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 else None


def _llama(t: dict) -> dict:
    return t["llama"] if isinstance(t.get("llama"), dict) else {}


def _rate(paare: list) -> float | None:
    """n per second over (n, ms) pairs"""
    ms = sum(m for _, m in paare)
    return round(sum(n for n, _ in paare) / ms * 1000, 1) if paare and ms else None


def _gen(t: dict, antwort) -> tuple | None:
    """(tokens written, ms): llama's log over the card (agentic), else the one request's timings"""
    ll = _llama(t)
    if _zahl(ll.get("gen_n")) is not None and _zahl(ll.get("gen_ms")):
        return ll["gen_n"], ll["gen_ms"]
    return (antwort, t["gen_ms"]) if antwort is not None and _zahl(t.get("gen_ms")) else None


def _pre(t: dict, prompt) -> tuple | None:
    ll = _llama(t)
    if _zahl(ll.get("prompt_n")) and _zahl(ll.get("prompt_ms")):
        return ll["prompt_n"], ll["prompt_ms"]
    return (prompt, t["prompt_ms"]) if prompt and _zahl(t.get("prompt_ms")) else None


def verbrauch(t: dict, modus: str) -> dict:
    """one task record's cost: tokens read and written, speed, model calls, time; None where not measured"""
    tok = t.get("tokens") if isinstance(t.get("tokens"), dict) else {}
    p, a = _zahl(tok.get("prompt")), _zahl(tok.get("antwort"))
    lesen = _zahl(t.get("prefill_tok_s")) if not _llama(t) else None
    if lesen is None and (pr := _pre(t, p)):
        lesen = _rate([pr])
    schreiben = _zahl(t.get("tok_s")) if not _llama(t) else None
    if schreiben is None and (g := _gen(t, a)):
        schreiben = _rate([g])
    zuege = _zahl(t.get("zuege"))
    if zuege is None and modus == "einmal" and a is not None:
        zuege = 1
    return {"prompt": p, "antwort": a, "denken": _zahl(tok.get("denken")),
            "gesamt": p + a if p is not None and a is not None else None,
            "lesen": lesen, "schreiben": schreiben, "zuege": zuege, "zeit_s": _zahl(t.get("zeit_s"))}


def was_fehlte(b) -> list[str]:
    """what a score lacked, in the check's own words; [] for a full score or none"""
    if not isinstance(b, dict) or b.get("punkte") == 1.0:
        return []
    d = b.get("details") if isinstance(b.get("details"), dict) else {}
    out = [k for k, v in (d.get("pruefungen") or {}).items() if v is False] if isinstance(d.get("pruefungen"), dict) else []
    if isinstance(d.get("faelle"), list):
        out.append(f"Tests {d.get('bestanden') or ''} bestanden".replace("  ", " "))
    if "soll" in d and "antwort" in d:
        out.append(f"Antwort {d['antwort']}, richtig {d['soll']}")
    out += [f"falsch: {x}" for x in d.get("falsch") or []] + [f"fehlt: {x}" for x in d.get("fehlt") or []]
    for k, v in (d.get("muss") or {}).items():
        if isinstance(v, dict) and v.get("erfuellt") is False:
            out.append(f"{k}: {v.get('grund', '')}")
    for k, v in (d.get("nicht") or {}).items():
        if isinstance(v, dict) and v.get("verletzt") is True:
            out.append(f"{k}: {v.get('grund', '')}")
    if d.get("grund") or b.get("grund"):
        out.append(str(d.get("grund") or b.get("grund")))
    return [str(x)[:200] for x in out][:8]


def probe(t: dict, modus: str) -> dict:
    """one sample of a task as the page shows it: when, how long, tokens and their speed, steps, searches,
    self-repair, the hand-overs with their cost, the score and what it lacked, and the model's own confidence"""
    v = verbrauch(t, modus)
    b = t.get("bewertung") if isinstance(t.get("bewertung"), dict) else None
    return {"suite": t.get("suite"), "id": t.get("id"), "probe": t.get("probe", 0), "art": t.get("art"),
            "beginn": t.get("beginn") or t.get("von"), "ende": t.get("ende") or t.get("bis"), "zeit_s": v["zeit_s"],
            "tokens_lesen": v["prompt"], "tokens_schreiben": v["antwort"], "lesen_tok_s": v["lesen"],
            "schreiben_tok_s": v["schreiben"], "zuege": v["zuege"], "websuchen": _zahl(t.get("websuchen")),
            "selbst_repariert": t.get("selbst_repariert"), "modelle": t.get("modelle") or [],
            "wechsel": [{k: w.get(k) for k in ("von", "nach", "signal", "warten_s", "laden_s", "einlesen_tokens", "einlesen_s")}
                        for w in t.get("wechsel") or [] if isinstance(w, dict)],
            "fehler": t.get("fehler"), "punkte": None if t.get("fehler") or not b else _zahl(b.get("punkte")),
            "wie": b.get("wie") if b else None, "was_fehlte": was_fehlte(b), **selbst(t)}


def selbst(t: dict) -> dict:
    """the model's own look at its card's end (laib#1509): how sure (0–100), whether it wanted someone else to do it,
    why; None each where it gave no answer in the asked form (on a route: its fast model's)"""
    k = t.get("kalibrierung") if isinstance(t.get("kalibrierung"), dict) else {}
    ok = isinstance(k.get("weitergeben"), bool) and _zahl(k.get("sicher")) is not None
    return {"sicher": k["sicher"] if ok else None, "weitergeben": k["weitergeben"] if ok else None,
            "grund": str(k["grund"])[:300] if ok and k.get("grund") else None}


# --- a run's settings ---------------------------------------------------------

def stufe_von(e: dict) -> str | None:
    """a run's thinking level (None: the lane's own); runs before the levels said only an or aus"""
    if e.get("denken") in DENKSTUFEN:
        return e["denken"]
    return None if e.get("think") is None else "an" if e["think"] else "aus"


def denken_name(stufe: str | None) -> str:
    return "wie die Arbeiter" if stufe is None else stufe


def skill_name(skill) -> str:
    if not isinstance(skill, dict):
        return "–"
    return f"{'mit' if skill.get('wie') == 'geladen' else 'ohne'} {skill.get('name')}"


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


def name(e: dict) -> str:
    """a model as a person reads it: its preset's short name; a route its models, each with its own thinking level,
    and „vor dem Router-Fix“ when its router did not yet place the cards"""
    if e.get("route"):
        stufen = e.get("route_denken") or {}
        return " → ".join(m + (f" · {stufen[m]}" if stufen.get(m) else "") for m in e["route"]) \
            + (" (vor dem Router-Fix)" if vor_router_fix(e) else "")
    p = e.get("preset") or {}
    return p.get("short") or (p.get("label") or "").split(" (")[0] or modell_name(e.get("modell")) or "?"


def modell_name(m: str | None) -> str:
    """a model without a preset (Claude's lane) by its product name: claude-opus → Claude Opus"""
    m = m or ""
    return " ".join(w.capitalize() for w in m.split("-")) if m.startswith("claude-") else m


def bedingungen(e: dict) -> str:
    teile = [e.get("modus", "einmal"), f"Denken {denken_name(stufe_von(e))}", "mit Websuche" if web_von(e) == "an" else "ohne Websuche"]
    if e.get("skill"):
        teile.append(skill_name(e["skill"]))
    return " · ".join(teile)


def kind(t: dict) -> str:
    if t.get("suite") == "offen":
        return "aktuelle Fakten (Netz)"
    return ART_NAME.get(t.get("art"), t.get("art") or "?")


# --- sums ---------------------------------------------------------------------

def mittel(xs: list) -> float | None:
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def streuung(xs: list) -> float:
    xs = [x for x in xs if x is not None]
    if len(xs) < 2:
        return 0.0
    m = sum(xs) / len(xs)
    return (sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) ** 0.5


def je_aufgabe(e: dict, suite: str) -> dict:
    """task id → the scores of its samples (None: an error or not scored), how it is scored, its kind"""
    out: dict = {}
    for t in e.get("aufgaben") or []:
        if t.get("suite") != suite:
            continue
        b = t.get("bewertung") if isinstance(t.get("bewertung"), dict) else {}
        d = out.setdefault(t["id"], {"punkte": [], "wie": b.get("wie"), "fehler": 0, "kind": kind(t)})
        d["punkte"].append(None if t.get("fehler") else _zahl(b.get("punkte")))
        d["fehler"] += bool(t.get("fehler"))
        d["wie"] = d["wie"] or b.get("wie")
    return out


def summe(e: dict, suite: str) -> dict:
    """per suite: the sum of each task's mean, its spread over the samples (sample k of every task as one
    pass), the cost (tokens, speed, calls, minutes) of the samples without an error"""
    modus = e.get("modus", "einmal")
    ts = [t for t in e.get("aufgaben") or [] if t.get("suite") == suite]
    gut = [t for t in ts if not t.get("fehler")]
    aufgaben = je_aufgabe(e, suite)
    proben = sorted({t.get("probe", 0) for t in ts})
    durchgaenge = [sum(_zahl((t.get("bewertung") or {}).get("punkte")) or 0 for t in gut if t.get("probe", 0) == k) for k in proben]
    v = [verbrauch(t, modus) for t in gut]
    paare = [(x["gesamt"], _zahl((t.get("bewertung") or {}).get("punkte"))) for x, t in zip(v, gut, strict=True)]
    paare = [(g, pk) for g, pk in paare if g is not None and pk is not None]
    punkte_gemessen = sum(pk for _, pk in paare)
    zeit = [x["zeit_s"] for x in v if x["zeit_s"] is not None]
    m = [mittel(d["punkte"]) for d in aufgaben.values()]
    return {"punkte": round(sum(x for x in m if x is not None), 2), "streuung": round(streuung(durchgaenge), 2),
            "von": len(aufgaben), "proben": len(proben), "n": len(ts),
            "fehler": sum(1 for t in ts if t.get("fehler")),
            "offen": sum(1 for t in gut if _zahl((t.get("bewertung") or {}).get("punkte")) is None),
            "tokens": _rund(mittel([x["gesamt"] for x in v])),
            "je_punkt": round(sum(g for g, _ in paare) / punkte_gemessen) if punkte_gemessen > 0 else None,
            "schreiben": _rate([g for g in (_gen(t, x["antwort"]) for x, t in zip(v, gut, strict=True)) if g]),
            "lesen": _rund(_rate([p for p in (_pre(t, x["prompt"]) for x, t in zip(v, gut, strict=True)) if p])),
            "zuege": _rund(mittel([x["zuege"] for x in v]), 1),
            "minuten": round(sum(zeit) / 60, 1) if zeit else None,
            "min_je_aufgabe": round(sum(zeit) / 60 / len(zeit), 1) if zeit else None,
            "repariert": sum(1 for t in ts if t.get("selbst_repariert")),
            "aufgaben": {i: {"mittel": None if mittel(d["punkte"]) is None else round(mittel(d["punkte"]), 3),
                             "proben": len(d["punkte"]), "fehler": d["fehler"], "kind": d["kind"]} for i, d in aufgaben.items()}}


def _rund(x, stellen=0):
    if x is None:
        return None
    return round(x) if stellen == 0 else round(x, stellen)


# --- the comparison -----------------------------------------------------------

def passt(e: dict, denken: str = "", web: str = "", modus: str = "") -> bool:
    """the page's filters: a thinking level, the web, the mode; empty is any"""
    return ((not denken or denken_name(stufe_von(e)) == denken) and (not web or web_von(e) == web)
            and (not modus or e.get("modus", "einmal") == modus))


def versionen(laeufe: list[dict]) -> dict:
    """per suite today's version: the one of the newest run that has the suite"""
    out: dict = {}
    for e in sorted(laeufe, key=lambda e: e.get("datum") or ""):
        for s, info in (e.get("suiten") or {}).items():
            if isinstance(info, dict) and info.get("version"):
                out[s] = info["version"]
    return out


def vorrang(e: dict) -> tuple:
    """which of two runs of the same row stands: a complete one over an incomplete one, then the later"""
    return bool(e.get("vollstaendig")), e.get("datum") or ""


def vergleich(laeufe: list[dict], suite: str = "") -> dict:
    """per suite at today's version the run that stands for each model and setting, ranked best first; and the
    rows of older versions, listed apart"""
    heute = versionen(laeufe)
    out: dict = {}
    for s in [x for x in SUITE_REIHE if x in heute and (not suite or x == suite)]:
        neu, alt = {}, {}
        for e in laeufe:
            if s not in (e.get("suiten") or {}) or not any(t.get("suite") == s for t in e.get("aufgaben") or []):
                continue
            ziel = neu if e["suiten"][s].get("version") == heute[s] else alt
            k = schluessel(e)
            if k not in ziel or vorrang(e) > vorrang(ziel[k]):
                ziel[k] = e
        out[s] = {"name": SUITE_NAME.get(s, s), "version": heute[s], "rang": reihe(neu.values(), s), "aelter": reihe(alt.values(), s)}
    return out


def anteil(z: dict) -> float:
    return z["summe"]["punkte"] / z["summe"]["von"] if z["summe"]["von"] else 0.0


def reihe(laeufe, s: str) -> list[dict]:
    """the rows of one suite: runs over the whole suite first, by points; a run over a part of it (fewer tasks,
    `teil`) after them, by its share"""
    zeilen = [{"lauf": e, "summe": summe(e, s)} for e in laeufe]
    ganz = max((z["summe"]["von"] for z in zeilen), default=0)
    for z in zeilen:
        z["teil"] = z["summe"]["von"] < ganz
    return sorted(zeilen, key=lambda z: (z["teil"], -anteil(z), -z["summe"]["punkte"]))


def staerken(rang: dict) -> dict:
    """per model and setting (schluessel): the kinds of task over today's results, mean score per task; strong
    from STARK, weak below SCHWACH"""
    art: dict = {}
    for v in rang.values():
        for z in v["rang"]:
            for d in z["summe"]["aufgaben"].values():
                if d["mittel"] is not None:
                    art.setdefault(schluessel(z["lauf"]), {}).setdefault(d["kind"], []).append(d["mittel"])
    out = {}
    for k, kinds in art.items():
        werte = sorted(((kd, sum(xs) / len(xs)) for kd, xs in kinds.items()), key=lambda x: -x[1])
        out[k] = {"stark": [w for w in werte if w[1] >= STARK], "schwach": [w for w in reversed(werte) if w[1] < SCHWACH]}
    return out


def empfehlung(rang: dict) -> list[dict]:
    """„Welches Modell für mich“, per purpose (suite): the best at today's version, a near tie said as one, and a
    faster one that is almost as good. Complete runs first; an incomplete best is said so."""
    out = []
    for s, v in rang.items():
        zeilen = sorted((z for z in v["rang"] if not z["teil"]), key=lambda z: (not z["lauf"].get("vollstaendig"), -z["summe"]["punkte"]))
        if not zeilen:
            continue
        best = zeilen[0]
        b = best["summe"]
        gleich = [z for z in zeilen[1:] if z["lauf"].get("vollstaendig") == best["lauf"].get("vollstaendig")
                  and b["punkte"] - z["summe"]["punkte"] <= max(b["streuung"], z["summe"]["streuung"], 0.01)]
        schneller = None
        for z in zeilen[1:]:
            m, mb = z["summe"]["min_je_aufgabe"], b["min_je_aufgabe"]
            if m is not None and mb and m <= 0.6 * mb and z["summe"]["punkte"] >= 0.9 * b["punkte"] and z not in gleich:
                schneller = z
                break
        out.append({"suite": s, "zweck": ZWECK.get(s, s), "best": best, "gleich": gleich[:2], "schneller": schneller,
                    "proben": b["proben"]})
    return out


def verlauf(laeufe: list[dict]) -> list[dict]:
    """every run, newest first, with its points per suite"""
    out = []
    for e in sorted(laeufe, key=lambda e: e.get("datum") or "", reverse=True):
        suiten = [s for s in SUITE_REIHE if any(t.get("suite") == s for t in e.get("aufgaben") or [])]
        out.append({"lauf": e, "suiten": {s: summe(e, s) for s in suiten}})
    return out


# --- what runs now ----------------------------------------------------------------

STILL_S = 60 * 60     # a card may work 20 minutes plus 15 for the GPU: past an hour on one task it is said


def live(stand: dict | None, empfangen: float | None, lauf: dict | None, jetzt: float) -> dict:
    """the progress as the page's script draws it: the run, task n of m, since when, the finished tasks of this
    run newest first (from the run as the Werkstatt sent it after each task)"""
    if not stand:
        return {"laeuft": False}
    out = {k: stand.get(k) for k in ("lauf", "modell", "bedingungen", "suiten", "n", "von", "aufgabe", "start", "ende")}
    out["laeuft"] = bool(stand.get("laeuft"))
    out["empfangen"] = empfangen
    seit = _zeit((stand.get("aufgabe") or {}).get("seit"))
    out["haengt"] = bool(out["laeuft"] and seit and jetzt - seit > STILL_S)
    modus = (lauf or {}).get("modus", "einmal")
    out["fertig"] = [probe(t, modus) for t in reversed((lauf or {}).get("aufgaben") or [])]
    return out


def _zeit(x) -> float | None:
    if isinstance(x, (int, float)):
        return float(x)
    try:
        return datetime.fromisoformat(x).timestamp()
    except (TypeError, ValueError):
        return None
