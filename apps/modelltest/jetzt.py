"""The line at the top of the overview (owner 2026-12-11: „Die war kurz und elegant und nun ist sie lang(weilig)!!!“):
what runs („Läuft: Inkling 2 Mini · Spiele 1/2 · 6 min“, a tap opens its card), what waits after it, and at most one
line with the failures of the last 24 hours. Nothing when nothing runs, waits or failed. Runs from the plan and from
the command line alike: both send /api/fortschritt (laib werkstatt/modelltest stand()). Rendered here once, for the
page and for stand.json, which the page polls; the script only counts the minutes on."""
from datetime import datetime

import auswertung as aw
from seite import e, link

TAG_S = 24 * 3600
FRISCH_S = 180  # the Werkstatt asks for the plan every minute (werkstatt modelltest sofort): three minutes without is said
KURZ = {"haushalt": "Im Haus", "schwer": "Knifflig", "real": "Echte Fälle", "offen": "Im Netz", "basis": "Einfach",
        "spiele": "Spiele", "alle": "alle", "entfernen": "Entfernen"}
WORTE = 6       # a failure's reason, at most this many words


def _uhr(t: float, jetzt: float) -> str:
    """„14:05“, „gestern 22:43“ (the line spans 24 hours)"""
    d = datetime.fromtimestamp(t).astimezone()
    return ("" if d.date() == datetime.fromtimestamp(jetzt).astimezone().date() else "gestern ") + d.strftime("%H:%M")


def _dauer(s: float) -> str:
    s = max(0, int(s))
    return f"{s // 3600} h {s % 3600 // 60} min" if s >= 3600 else f"{max(1, s // 60)} min"


def _kurz(xs) -> str:
    return ", ".join(KURZ.get(s, aw.SUITE_NAME.get(s, s)) for s in sorted(xs or [], key=str)) or "?"


def laeuft(stand: dict | None) -> bool:
    return bool(stand and stand.get("laeuft"))


def _wer(m: str | None, namen: dict) -> str:
    """a model's name as the rest of the page says it: the preset's, else the one its runs carry"""
    return namen.get(m) or aw.modell_name(m)


def _laeuft(stand: dict | None, namen: dict, homes: str, jetzt: float) -> str:
    """„Läuft: <model> · <suite> k/n · 6 min“; a link to its card when it has one"""
    if not laeuft(stand):
        return ""
    a = stand.get("aufgabe") or {}
    seit = aw._zeit(stand.get("start")) or aw._zeit(a.get("seit"))
    zeit = f" · <span data-seit='{seit:.0f}'>{_dauer(jetzt - seit)}</span>" if seit else ""
    haengt = (t := aw._zeit(a.get("seit"))) and jetzt - t > aw.STILL_S
    text = (f"Läuft: <b>{e(_wer(stand.get('modell'), namen))}</b> · {e(_kurz(stand.get('suiten')))} "
            f"{int(stand.get('n') or 0)}/{int(stand.get('von') or 0)}{zeit}"
            + (" · <span class=schlecht>hängt wohl</span>" if haengt else ""))
    ziel = f"{homes.rstrip('/')}/auftraege/{a['karte']}" if homes and a.get("karte") else ""
    return f"<a class=jetzt href='{e(ziel)}'>{text}</a>" if ziel else f"<span class=jetzt>{text}</span>"


def _wartend(plan: list[dict]) -> list[dict]:
    """the plan's tests that wait, as they will run: „Jetzt starten“ first (laib werkstatt/modelltest plan.naechster)"""
    tests = [x for x in plan if x["status"] == "geplant" and x.get("art") != "entfernen"]
    return [x for x in tests if x.get("sofort")] + [x for x in tests if not x.get("sofort")]


def startet(plan: list[dict]) -> bool:
    """a test of „Jetzt starten“ waits to begin: the page looks more often"""
    return any(x.get("sofort") for x in _wartend(plan))


def _startet(stand: dict | None, plan: list[dict], namen: dict, abgeholt: float | None, jetzt: float) -> str:
    """„Startet gleich: <model> · <suite>“ while nothing runs yet, with why it waits, or that the Werkstatt is silent"""
    sofort = [x for x in _wartend(plan) if x.get("sofort")]
    if laeuft(stand) or not sofort:
        return ""
    x = sofort[0]
    mehr = f" +{len(sofort) - 1}" if len(sofort) > 1 else ""
    if abgeholt is None or jetzt - abgeholt > FRISCH_S:
        grund = ("<br><span class=schlecht>Die Werkstatt hat " + (f"seit {_uhr(abgeholt, jetzt)} " if abgeholt else "noch ")
                 + "nicht nachgesehen. Der Test bleibt vorgemerkt und startet, sobald sie wieder da ist.</span>")
    else:
        grund = f"<br><span class=muted>{e(x['satz'])}</span>" if x.get("satz") else ""
    return (f"<span class=jetzt>Startet gleich: <b>{e(_wer(x['modell'], namen))}</b> · {e(_kurz([x.get('suite')]))}{mehr} …"
            f"</span>{grund}")


def _danach(stand: dict | None, plan: list[dict], namen: dict) -> str:
    """the models a command line still has after the running one, then the plan's waiting items, in order („Jetzt
    starten“ first; without a running test those are in the line above)"""
    warten = [x for x in _wartend(plan) if laeuft(stand) or not x.get("sofort")]
    ms = (stand.get("danach") or [] if laeuft(stand) else []) + [x["modell"] for x in warten]
    if not ms:
        return ""
    gezeigt = ", ".join(_wer(m, namen) for m in ms[:3]) + (f" +{len(ms) - 3}" if len(ms) > 3 else "")
    return f"<span class=danach>{'danach' if laeuft(stand) else 'Geplant'}: {e(gezeigt)}</span>"


def _fehler_von(stand: dict | None, plan: list[dict], laeufe: list[dict], namen: dict, jetzt: float) -> list[tuple]:
    """(when, model, suites, reason) of each failure in the last 24 hours: a run that broke off or had a task fail, a
    planned item that ended without a run, a test the Werkstatt refused before it began"""
    out = []
    for x in laeufe:
        ende = aw._zeit(x.get("ende"))
        if not ende or jetzt - ende > TAG_S:
            continue
        ts = x.get("aufgaben") or []
        n, fehler = len({(t.get("suite"), t.get("id"), t.get("probe")) for t in ts}), sum(1 for t in ts if t.get("fehler"))
        grund = x.get("abbruch") or (f"{fehler} von {n} Aufgaben mit Fehler" if fehler else
                                     "" if x.get("vollstaendig") else "nicht vollständig")
        if grund:
            out.append((ende, aw.name(x), {t.get("suite") for t in ts} or x.get("suiten"), grund))
    for x in plan:
        if x["status"] == "fehler" and not x.get("lauf") and jetzt - (x.get("geaendert") or 0) <= TAG_S:
            out.append((x["geaendert"], _wer(x["modell"], namen), [x.get("suite") or x.get("art")], x.get("satz") or "ohne Grund gemeldet"))
    if stand and stand.get("abgelehnt") and (t := aw._zeit(stand.get("ende"))) and jetzt - t <= TAG_S:
        out.append((t, _wer(stand.get("modell"), namen), stand.get("suiten"), stand["abgelehnt"]))
    return sorted(out, key=lambda x: -x[0])


def _fehler(stand: dict | None, plan: list[dict], laeufe: list[dict], namen: dict, jetzt: float) -> str:
    """„Fehler: Bonsai 27B, Spiele, 22:10, <its reason in six words>“, the newest; how many more"""
    alle = _fehler_von(stand, plan, laeufe, namen, jetzt)
    if not alle:
        return ""
    t, wer, suiten, grund = alle[0]
    worte = str(grund).split()
    grund = " ".join(worte[:WORTE]) + (" …" if len(worte) > WORTE else "")
    mehr = f" <span class=muted>(+{len(alle) - 1} weitere)</span>" if len(alle) > 1 else ""
    return f"<span class=schlecht>Fehler: {e(wer)}, {e(_kurz(suiten))}, {_uhr(t, jetzt)}, {e(grund)}</span>{mehr}"


def block(stand: dict | None, plan: list[dict], laeufe: list[dict], namen: dict, homes: str, jetzt: float,
          abgeholt: float | None = None) -> str:
    """the line, server-side for the first paint and for every poll; „“ when nothing runs, waits or failed"""
    namen = {**{x.get("modell"): aw.name(x) for x in sorted(laeufe, key=lambda x: str(x.get("datum")))
                if not x.get("route")}, **namen}
    teile = [_laeuft(stand, namen, homes, jetzt), _startet(stand, plan, namen, abgeholt, jetzt), _danach(stand, plan, namen),
             _fehler(stand, plan, laeufe, namen, jetzt)]
    return "".join(f"<p>{t}</p>" for t in teile if t)


def abschnitt(inhalt: str, laeuft_jetzt: bool, base: str, wartet: bool = False) -> str:
    """the line the script refreshes from stand.json (every 10 s while a test runs or is about to start)"""
    return (f"<section id=tests data-stand='{e(link(base, 'stand.json'))}' data-laeuft='{int(laeuft_jetzt)}' data-wartet='{int(wartet)}'>"
            f"<div id=tests-innen>{inhalt}</div><p class='klein schlecht' id=tests-stand></p></section>")
