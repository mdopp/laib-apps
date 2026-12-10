"""The block at the top of the overview (owner 2026-12-10: „welche Tests gerade laufen / ausstehen muss klarer
dargestellt werden“): what runs now (model, suite, task k of n with its name, since when, its card on the
Auftragsbrett), what is queued in order, and what finished or failed in the last 24 hours with its reason. Runs from
the plan and from the command line alike: both send /api/fortschritt (laib werkstatt/modelltest stand()). Rendered
here once, for the page and for stand.json, which the page polls; the script only counts the seconds on."""
from datetime import datetime

import auswertung as aw
import planen
from seite import e, link

TAG_S = 24 * 3600


def _uhr(t: float | None, jetzt: float) -> str:
    """„14:05“, „gestern 22:43“ (the list spans 24 hours)"""
    if not t:
        return "–"
    d = datetime.fromtimestamp(t).astimezone()
    return ("" if d.date() == datetime.fromtimestamp(jetzt).astimezone().date() else "gestern ") + d.strftime("%H:%M")


def _dauer(s: float) -> str:
    s = max(0, int(s))
    return f"{s // 3600} h {s % 3600 // 60} min" if s >= 3600 else f"{s // 60} min" if s >= 60 else f"{s} s"


def _seit(t: float | None, jetzt: float) -> str:
    """an elapsed time the script counts on from its start (data-seit, epoch seconds)"""
    return f"<span data-seit='{t:.0f}'>{_dauer(jetzt - t)}</span>" if t else "–"


def _suiten(xs) -> str:
    return ", ".join(aw.SUITE_NAME.get(s, s) for s in xs or []) or "?"


def _titel(katalog: dict | None, a: dict) -> str:
    """the task's name: the runner's, else the catalogue's, else its id"""
    if a.get("titel"):
        return str(a["titel"])
    for x in ((katalog or {}).get(a.get("suite")) or {}).get("aufgaben") or []:
        if isinstance(x, dict) and x.get("id") == a.get("id"):
            return str(x.get("titel") or a.get("id"))
    return str(a.get("id") or "?")


def laeuft(stand: dict | None) -> bool:
    return bool(stand and stand.get("laeuft"))


def _karte(a: dict, stand: dict, homes: str) -> str:
    if a.get("karte"):
        ziel = f"{homes.rstrip('/')}/auftraege/{a['karte']}" if homes else ""
        return (f"<a href='{e(ziel)}'>Karte auf dem Auftragsbrett</a>" if ziel else f"Karte {e(a['karte'])} auf dem Auftragsbrett")
    if str(stand.get("bedingungen") or "").startswith("agent"):
        return "<span class=muted>Die Karte wird gerade angelegt …</span>"
    return "<span class=muted>ohne Karte: eine Frage je Aufgabe direkt an das Modell</span>"


def _wer(m: str | None, namen: dict) -> str:
    """a model's name as the rest of the page says it: the preset's, else the one its runs carry"""
    return namen.get(m) or aw.modell_name(m)


def _jetzt(stand: dict | None, katalog: dict | None, namen: dict, homes: str, jetzt: float) -> str:
    if not laeuft(stand):
        return "<p class=muted>Gerade läuft kein Test.</p>"
    a = stand.get("aufgabe") or {}
    n, von, w = int(stand.get("n") or 0), int(stand.get("von") or 0), int(stand.get("wiederholungen") or 1)
    seit = aw._zeit(a.get("seit"))
    wo = (f"Aufgabe {n} von {von}" + (f": „{e(_titel(katalog, a))}“" if a else "")
          + (f" <span class=muted>(Durchgang {int(a.get('probe') or 0) + 1} von {w})</span>" if a and w > 1 else ""))
    herkunft = f"aus dem Plan (Nr. {e(stand['plan'])})" if stand.get("plan") is not None else "von Hand gestartet"
    haengt = seit and jetzt - seit > aw.STILL_S
    return (f"<p><b>{e(_wer(stand.get('modell'), namen))}</b> · {e(_suiten(stand.get('suiten')))}</p>"
            f"<p>{wo}</p><progress max='{max(von, 1)}' value='{max(0, n - 1)}'></progress>"
            f"<p class=klein>Diese Aufgabe seit {_seit(seit, jetzt)} · der ganze Test seit "
            f"{_seit(aw._zeit(stand.get('start')), jetzt)} · {herkunft}</p>"
            + (f"<p class=klein>{_karte(a, stand, homes)}</p>" if a else "")
            + ("<p class=schlecht>Diese Aufgabe läuft schon über eine Stunde, und es kommt keine Nachricht mehr. "
               "Vermutlich ist der Test unterbrochen.</p>" if haengt else ""))


def _warteschlange(stand: dict | None, plan: list[dict], namen: dict, jetzt: float) -> str:
    """the plan's waiting items in order, and the models a command line still has after the running one"""
    zeilen = [f"<li><b>{e(_wer(x['modell'], namen))}</b> · "
              f"{e('alle Aufgaben' if x.get('suite') == 'alle' else aw.SUITE_NAME.get(x.get('suite'), x.get('suite')))}"
              f"<br><span class='klein muted'>{e(planen.ARTEN.get(x.get('art'), (x.get('art'),))[0])} · "
              f"{int(x.get('wiederholungen') or 1)}× jede Aufgabe</span></li>" for x in plan if x["status"] == "geplant"]
    if laeuft(stand):
        zeilen = [f"<li><b>{e(_wer(m, namen))}</b> · {e(_suiten(stand.get('suiten')))}<br><span class='klein muted'>"
                  "von Hand gestartet, nach dem laufenden</span></li>" for m in stand.get("danach") or []] + zeilen
    if not zeilen:
        return "<p class=muted>Nichts geplant.</p>"
    return ("<ol class=reihe>" + "".join(zeilen) + "</ol><p class='klein muted'>Den Plan nimmt die Werkstatt nachts "
            "zwischen 1 und 5 Uhr, einen Test nach dem anderen.</p>")


def _zuletzt(stand: dict | None, plan: list[dict], laeufe: list[dict], jetzt: float) -> list[tuple]:
    """(when, html) of what ended in the last 24 hours, newest first: every run, a planned item that ended without
    one, a test the Werkstatt refused before it began"""
    out = []
    for x in laeufe:
        ende = aw._zeit(x.get("ende"))
        if not ende or jetzt - ende > TAG_S:
            continue
        n = len({(t.get("suite"), t.get("id"), t.get("probe")) for t in x.get("aufgaben") or []})
        fehler = sum(1 for t in x.get("aufgaben") or [] if t.get("fehler"))
        satz = x.get("abbruch") or (f"{fehler} von {n} Aufgaben endeten mit einem Fehler" if fehler else
                                    "nicht vollständig" if not x.get("vollstaendig") else "")
        ok = x.get("vollstaendig") and not satz
        offen = sum(1 for t in x.get("aufgaben") or [] if not t.get("fehler") and not aw.gewertet(dict(t, suite=None)))
        satz = satz or (f"{offen} nicht bewertet" if offen else "")
        out.append((ende, f"<li><span class='pill {'ok' if ok else 'warn'}'>{'fertig' if ok else 'Fehler'}</span> "
                          f"<b>{e(aw.name(x))}</b> · {e(_suiten({t.get('suite') for t in x.get('aufgaben') or []} or x.get('suiten')))}"
                          f"<br><span class='klein muted'>{_uhr(aw._zeit(x.get('datum')), jetzt)}–{_uhr(ende, jetzt)}, {n} {'Aufgabe' if n == 1 else 'Aufgaben'}"
                          f"{': ' + e(satz) if satz else ''}</span></li>"))
    for x in plan:
        if x["status"] == "fehler" and not x.get("lauf") and jetzt - (x.get("geaendert") or 0) <= TAG_S:
            out.append((x["geaendert"], f"<li><span class='pill warn'>Fehler</span> <b>{e(aw.modell_name(x['modell']))}</b> · "
                                        f"aus dem Plan<br><span class='klein muted'>{_uhr(x['geaendert'], jetzt)}: "
                                        f"{e(x.get('satz') or 'ohne Grund gemeldet')}</span></li>"))
    if stand and stand.get("abgelehnt") and (t := aw._zeit(stand.get("ende"))) and jetzt - t <= TAG_S:
        out.append((t, f"<li><span class='pill warn'>Fehler</span> <b>{e(aw.modell_name(stand.get('modell')))}</b> · von Hand"
                       f"<br><span class='klein muted'>{_uhr(t, jetzt)}: {e(stand['abgelehnt'])}</span></li>"))
    return sorted(out, key=lambda x: -x[0])


def block(stand: dict | None, plan: list[dict], laeufe: list[dict], katalog: dict | None, namen: dict, homes: str,
          jetzt: float) -> str:
    """the three parts, server-side for the first paint and for every poll"""
    zuletzt = _zuletzt(stand, plan, laeufe, jetzt)
    namen = {**{x.get("modell"): aw.name(x) for x in sorted(laeufe, key=lambda x: str(x.get("datum")))
                if not x.get("route")}, **namen}
    return (f"<h3>Läuft jetzt</h3>{_jetzt(stand, katalog, namen, homes, jetzt)}"
            f"<h3>Wartet</h3>{_warteschlange(stand, plan, namen, jetzt)}"
            "<h3>Letzte 24 Stunden</h3>"
            + (f"<ul class=reihe>{''.join(h for _, h in zuletzt)}</ul>" if zuletzt else "<p class=muted>Nichts beendet.</p>"))


def abschnitt(inhalt: str, laeuft_jetzt: bool, base: str) -> str:
    """the section the script refreshes from stand.json"""
    return (f"<section class=card id=tests data-stand='{e(link(base, 'stand.json'))}' data-laeuft='{int(laeuft_jetzt)}'>"
            f"<h2>Tests</h2><div id=tests-innen>{inhalt}</div><p class='klein muted' id=tests-stand></p></section>")
