"""„Tests planen“ (owner 2026-12-09: „gib mir die Möglichkeit die Modelle die ich testen möchte auszuwählen. Und
zeige mir im Frontend die Tests die ausgeführt werden sollen“): the models to choose from, the kind of run (plain,
the ladder in one model, the ladder with another checker), the suite; „Planen“ queues one item per model. The
Werkstatt's `werkstatt modelltest plan` takes them at night, one after the other, and says how each ended.

„Jetzt starten“ (owner 2026-12-11: „Ich kann im Interface leider nicht sagen, dass ein Modell alle Tests JETZT
durchführen soll.“) queues the same items marked sofort, in the order the models were ticked; the Werkstatt's
`werkstatt modelltest sofort` looks every minute and starts them as soon as no other test runs. „Alle Gruppen“ is one
item per suite. „Entfernen“ (owner, the same day: „Und Modell löschen sollte auch noch möglich sein.“) queues a
removal: the Werkstatt files one Laib card for it, and the model goes once the owner says yes there."""
import re

import auswertung as aw
from seite import e, link, rahmen, uhr

ID = re.compile(r"^[A-Za-z0-9._-]{1,80}$")       # laib werkstatt/modelltest/plan.py modell_von: the same
ARTEN = {"einfach": ("Einfacher Lauf", "wie jeden Tag: das Modell löst jede Aufgabe einmal"),
         "leiter": ("Durchgang 1: Leiter im selben Modell",
                    "erst ohne Nachdenken; ist es sich nicht ganz sicher, prüft es mit vollem Nachdenken und rechnet bei Bedarf neu"),
         "leiter_pruefer": ("Durchgang 2: Leiter mit Prüfer", "wie Durchgang 1, aber Prüfen und Neurechnen macht das Modell, das du hier wählst")}
SUITEN = ("schwer", "real", "offen", "haushalt", "basis", "spiele", "alle", "gruppen")   # spiele: voxel, flipper (owner 2026-12-10)
GRUPPEN = ("basis", "real", "schwer", "offen", "haushalt", "spiele")   # „Alle Gruppen“: one item per suite, in this order
ENTFERNEN = "entfernen"     # laib werkstatt/modelltest/plan.py ENTFERNEN: a removal, never a run
FRISCH_S = 180              # the Werkstatt looks every minute: three without a look and „Jetzt starten“ says so
MAX_WDH = 3
STATUS = {"geplant": "wartet", "laeuft": "läuft", "fertig": "fertig", "fehler": "Fehler", "karte": "wartet auf dich"}


def modelle(gesendet: list | None) -> list[dict]:
    """what can be chosen: llama's presets as the Werkstatt last sent them, nothing else (2026-12-10: an old run's
    qwen4-q3-d4 was offered, planned and refused at night); never Claude, a route or a ladder"""
    out = {}
    for m in gesendet or []:
        if isinstance(m, dict) and ID.match(str(m.get("id", ""))):
            out[m["id"]] = {"id": m["id"], "name": aw.modell_name(m["id"], m), "haus": bool(m.get("household"))}
    return sorted(out.values(), key=lambda m: (not m["haus"], m["name"].lower()))


def lesen(form: dict, erlaubt: set) -> tuple[list[dict], str | None]:
    """the form's items, or the sentence why not"""
    gewaehlt = list(dict.fromkeys(form.get("modell", [])))
    reihe = [m for m in (form.get("reihe") or [""])[0].split(",") if m in gewaehlt]   # the order they were ticked in
    gewaehlt = list(dict.fromkeys(reihe + gewaehlt))
    if weg := [m for m in gewaehlt if m not in erlaubt]:
        return [], (f"Die Grafikkarte hat {', '.join(weg)} nicht mehr. Lade die Seite neu und wähle aus der Liste.")
    art, suite = (form.get("art") or [""])[0], (form.get("suite") or [""])[0]
    pruefer = (form.get("pruefer") or [""])[0]
    try:
        n = int((form.get("wiederholungen") or ["1"])[0])
    except ValueError:
        n = 0
    if not gewaehlt:
        return [], "Wähle mindestens ein Modell."
    if art not in ARTEN or suite not in SUITEN or not 1 <= n <= MAX_WDH:
        return [], "Diese Auswahl kennt die Seite nicht. Lade sie neu und versuch es noch einmal."
    if art == "leiter_pruefer" and pruefer not in erlaubt:
        return [], "Wähle für Durchgang 2 das Modell, das prüft."
    sofort = bool((form.get("sofort") or [""])[0])
    return [{"modell": m, "art": art, "pruefer": pruefer if art == "leiter_pruefer" else None, "suite": s,
             "wiederholungen": n, **({"sofort": True} if sofort else {})}
            for m in gewaehlt for s in (GRUPPEN if suite == "gruppen" else (suite,))], None


def entfernen(form: dict, ms: list[dict], plan: list[dict]) -> tuple[list[dict], str | None]:
    """„Entfernen“: one removal item for a model the box has, never the household's, not twice"""
    m = (form.get("entfernen") or [""])[0]
    wer = next((x for x in ms if x["id"] == m), None)
    if wer is None:
        return [], "Dieses Modell hat die Box nicht mehr. Lade die Seite neu."
    if wer["haus"]:
        return [], "Das Modell des Haushalts bleibt immer auf der Box."
    if any(x.get("art") == ENTFERNEN and x["modell"] == m and x["status"] in ("geplant", "karte") for x in plan):
        return [], f"{wer['name']} wird schon entfernt."
    return [{"modell": m, "art": ENTFERNEN, "suite": None, "wiederholungen": None}], None


def wird_entfernt(plan: list[dict]) -> dict:
    """model → its open removal item"""
    return {x["modell"]: x for x in plan if x.get("art") == ENTFERNEN and x["status"] in ("geplant", "karte")}


def warte_satz(x: dict) -> str:
    """what a removal waits for, in words"""
    return f"Wartet auf deine Freigabe (Karte #{x['karte']})" if x["status"] == "karte" and x.get("karte") else "Die Werkstatt legt gleich die Karte an …"


def suite_name(s) -> str:
    return "alle Aufgaben" if s == "alle" else aw.SUITE_NAME.get(s, s)


def _was(x: dict, namen: dict) -> str:
    if x.get("art") == ENTFERNEN:
        return "von der Box entfernen"
    art = ARTEN.get(x.get("art"), (str(x.get("art")),))[0]
    pr = f", prüft {namen.get(x.get('pruefer'), x.get('pruefer'))}" if x.get("art") == "leiter_pruefer" else ""
    suite = suite_name(x.get("suite"))
    return f"{art}{pr} · {suite}" + (f" · {x.get('wiederholungen')}×" if (x.get("wiederholungen") or 1) > 1 else "")


def _eintrag(x: dict, namen: dict, j: dict) -> str:
    st = x["status"]
    if st == "laeuft":
        jetzt = f"läuft: Aufgabe {j.get('n')} von {j.get('von')}" if j.get("laeuft") and j.get("plan") == x["nr"] else "läuft"
        rechts = f"<b>{e(jetzt)}</b>"
    elif st == "karte" or x.get("art") == ENTFERNEN and st == "geplant":
        rechts = f"<b>{e(warte_satz(x))}</b>"
    elif st == "fertig":
        rechts = "<span class=gut>" + ("entfernt" if x.get("art") == ENTFERNEN else "fertig") + "</span>"
    elif st == "fehler":
        rechts = "<b class=schlecht>Fehler</b>"
    else:
        rechts = (("<b>startet gleich</b>" if x.get("sofort") else "<span class=muted>wartet</span>")
                  + " <button class='button klein' name=weg value='" + str(x["nr"]) + "' data-laeuft='Nimmt raus …'>Herausnehmen</button>")
    satz = f"<br><span class='klein muted'>{e(x['satz'])}</span>" if x.get("satz") else ""
    if st == "geplant" and x.get("art") != ENTFERNEN and namen and not {x["modell"], x.get("pruefer") or x["modell"]} <= set(namen):   # planned before it went
        satz += "<br><span class='klein schlecht'>Die Grafikkarte hat dieses Modell nicht mehr: nimm es heraus.</span>"
    wann = "gewünscht" if x.get("art") == ENTFERNEN else "jetzt gestartet" if x.get("sofort") else "geplant"
    return (f"<li><span><b>{e(namen.get(x['modell'], x['modell']))}</b><br><span class='klein muted'>{e(_was(x, namen))} · "
            f"{wann} {e(uhr(x['angelegt']))}</span>{satz}</span><span class=st>{rechts}</span></li>")


STIL = """<style>
.wahl{border:0;padding:0;margin:0 0 var(--space-3)}.wahl legend{font-weight:600;margin-bottom:var(--space-1)}
.wahl label{display:flex;gap:var(--space-2);align-items:flex-start;min-height:var(--touch);padding:var(--space-1) 0;border-bottom:1px solid var(--line)}
.wahl input{width:1.2rem;height:1.2rem;margin-top:.15rem;flex:none;accent-color:var(--accent)}.wahl small{display:block;color:var(--muted)}
.planen select{min-height:var(--touch);width:100%;border-radius:var(--radius-s);border:1px solid var(--edge);background:var(--card);color:var(--ink);font:inherit}
.liste{list-style:none;padding:0;margin:0}.liste li{display:flex;justify-content:space-between;gap:var(--space-2);padding:var(--space-2) 0;border-bottom:1px solid var(--line)}
.liste li{flex-wrap:wrap}.liste li>span:first-child{flex:1 1 14rem}.liste .st{text-align:right;margin-left:auto}.hinweis{background:var(--warn-soft);padding:var(--space-2);border-radius:var(--radius-s)}
.wahl .modell{align-items:center}.wahl .modell>span{flex:1}.wahl .nr{min-width:1.6rem;text-align:center;font-weight:600;color:var(--accent)}
.wahl .weg{background:none;border:0;color:var(--muted);font:inherit;font-size:var(--text-s);min-height:var(--touch);padding:0 var(--space-1);text-decoration:underline;cursor:pointer}
.wahl .entfernt{font-size:var(--text-s);color:var(--muted);text-align:right}
.knoepfe{display:flex;gap:var(--space-2);flex-wrap:wrap}.knoepfe .button{flex:1}
</style>"""


def seite(ms: list[dict], plan: list[dict], j: dict, abgeholt: float | None, base: str, satz: str = "", ok: str = "") -> str:
    namen = {m["id"]: m["name"] for m in ms}
    ziel = e(link(base, "planen"))
    wann = (f"<p class='klein muted'>Die Werkstatt arbeitet die Liste nachts ab, zwischen 1 und 5 Uhr, einen Test nach dem "
            f"anderen, solange niemand sonst die Grafikkarte braucht. Zuletzt nachgesehen: {e(uhr(abgeholt))}.</p>" if abgeholt else
            "<p class=hinweis>Die Liste wird ab dem nächsten Werkstatt-Update abgearbeitet, nachts zwischen 1 und 5 Uhr. "
            "Bis dahin bleibt alles hier geplant.</p>")
    weg = wird_entfernt(plan)
    frage = "Modell {} entfernen? Es wird von der Box gelöscht, die Testergebnisse bleiben."

    def zeile(m):
        if m["id"] in weg:
            return (f"<label class=modell><input type=checkbox disabled><span>{e(m['name'])}</span>"
                    f"<span class=entfernt>wird entfernt<br>{e(warte_satz(weg[m['id']]))}</span></label>")
        knopf = "" if m["haus"] else (f"<button class=weg name=entfernen value='{e(m['id'])}' formnovalidate "
                                      f"data-frage='{e(frage.format(m['name']))}' data-laeuft='Entfernt …'>Entfernen</button>")
        return (f"<label class=modell><input type=checkbox name=modell value='{e(m['id'])}'><span>{e(m['name'])}"
                + ("<small>das Modell des Haushalts</small>" if m["haus"] else "") + f"</span><span class=nr aria-hidden=true></span>{knopf}</label>")
    kasten = "".join(zeile(m) for m in ms)
    arten = "".join(f"<label><input type=radio name=art value={k}{' checked' if k == 'leiter' else ''}><span>{e(t)}<small>{e(s)}</small></span></label>"
                    for k, (t, s) in ARTEN.items())
    wahl = lambda name, werte: (f"<select name={name}>" + "".join(f"<option value='{e(v)}'>{e(t)}</option>" for v, t in werte) + "</select>")   # noqa: E731
    suiten = [(s, "Alle Aufgaben (Einfach, Echte Fälle, Knifflig)" if s == "alle" else
               "Alle Gruppen (jede Sammlung ein Test)" if s == "gruppen" else aw.SUITE_NAME.get(s, s)) for s in SUITEN]
    offen = [x for x in plan if x["status"] in ("geplant", "laeuft", "karte")]
    fertig = [x for x in reversed(plan) if x["status"] not in ("geplant", "laeuft", "karte")][:20]
    innen = (f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>Tests planen</h1>{wann}"
             + (f"<p class=gut role=status>{e(ok)}</p>" if ok else "") + (f"<p class=schlecht role=alert>{e(satz)}</p>" if satz else "")
             + f"<form class='card planen' method=post action='{ziel}'>"
             + (f"<fieldset class=wahl><legend>Welche Modelle?</legend>{kasten}</fieldset>" if ms else
                "<p class=muted>Noch kein Modell bekannt: die Werkstatt nennt sie mit dem nächsten Test.</p>")
             + f"<fieldset class=wahl id=planart><legend>Wie?</legend>{arten}</fieldset>"
             + f"<div id=pruefer class=wahl><label class=klein>Wer prüft und rechnet neu?</label>{wahl('pruefer', [(m['id'], m['name']) for m in ms])}</div>"
             + f"<fieldset class=wahl><legend>Welche Aufgaben?</legend>{wahl('suite', suiten)}</fieldset>"
             + f"<fieldset class=wahl><legend>Wie oft jede Aufgabe?</legend>{wahl('wiederholungen', [(str(i), f'{i}×') for i in range(1, MAX_WDH + 1)])}</fieldset>"
             + "<input type=hidden name=reihe value=''>"
             + "<div class=knoepfe><button class=button name=sofort value=1 data-laeuft='Startet …'>Jetzt starten</button>"
             + "<button class='button quiet' name=planen value=1 data-laeuft='Plant …'>Planen</button></div>"
             + "<p class='klein muted'>„Jetzt starten“ beginnt in der nächsten Minute, sobald kein anderer Test läuft, "
               "mehrere Modelle in der Reihenfolge, in der du sie angetippt hast; „Planen“ wartet auf die Nacht.</p></form>"
             + f"<h2>Geplant und laufend ({len(offen)})</h2>"
             + (f"<form class=planen method=post action='{ziel}'><ul class='liste card'>{''.join(_eintrag(x, namen, j) for x in offen)}</ul></form>"
                if offen else "<p class=muted>Nichts geplant.</p>")
             + (f"<h2>Zuletzt</h2><ul class='liste card'>{''.join(_eintrag(x, namen, j) for x in fertig)}</ul>" if fertig else ""))
    return rahmen("Modelltest: Tests planen", STIL + innen, base)
