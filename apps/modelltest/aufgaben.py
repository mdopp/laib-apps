"""„Aufgaben“ (owner 2026-12-09: „zeige mir … die Tests“; 2026-12-10: „fehlen da Anhänge und Antworten?“): per suite
every task as the model reads it, what its folder holds beside the brief (a task has no attachment of its own: its
input is in the brief), what the scoring expects (the hidden cases, the truth, the owner's reference: he is the
admin), and each model's answer with its points (green full, amber some, red none); „Darüber reden“ opens a new card
in Homes with the task named. The catalogue comes with every run the Werkstatt sends (laib werkstatt/modelltest/plan.py
katalog), the answers with their run (laib modelltest.py mit_antworten)."""
import json
from urllib.parse import quote

import auswertung as aw
from seite import e, link, rahmen, uhr

SUITE_DATEI = "https://github.com/mdopp/laib/blob/main/werkstatt/modelltest/suiten/{}.py"
FELD = {"tests": "Verdeckte Testfälle", "soll": "Richtige Antwort", "wahr": "Wahrheit", "pruefungen": "Prüfungen",
        "fakten": "Pflichtangaben (Name, Muster)", "max_woerter": "Höchstens Wörter", "referenz": "Referenzlösung des Besitzers",
        "schema": "Daten der Bewertung (SQL)", "beispiel": "Beispieldaten im Ordner", "antwort": "Form der Antwort",
        "quelle": "Quelle", "erfasst": "Erfasst am", "ablauf": "Gilt bis", "erfassen": "Wie erfasst", "reihenfolge": "Reihenfolge zählt",
        "frage": "Muss eine Frage stellen", "kategorie": "Art", "pruefung": "Prüfung", "zeit_s": "Zeitgrenze (s)"}
PRUEFE = {"faelle": "Der eine sichtbare Fall", "schluessel": "Die Felder, die sie verlangt", "beispiel": "Beispieldaten"}


def ergebnisse(laeufe: list[dict], suite: str, version: str) -> dict:
    """task id → [(model's name, mean points, the newest run's samples of it)] over the runs at this version, one per
    model (the newest)"""
    out: dict = {}
    for x in sorted(laeufe, key=lambda x: x.get("datum") or ""):
        if ((x.get("suiten") or {}).get(suite) or {}).get("version") != version or x.get("route"):
            continue
        je: dict = {}
        for t in x.get("aufgaben") or []:
            if t.get("suite") == suite and (p := aw._zahl((t.get("bewertung") or {}).get("punkte"))) is not None:
                je.setdefault(t.get("id"), []).append((p, t, x))
        for tid, ps in je.items():
            out.setdefault(tid, {})[aw.etikett(x)] = (sum(p for p, _, _ in ps) / len(ps), ps)
    return {tid: sorted(((n, p, ps) for n, (p, ps) in m.items()), key=lambda r: -r[1]) for tid, m in out.items()}


def _farbe(p: float) -> str:
    return "g" if p >= 1 else "r" if p <= 0 else "w"


def _wert(v) -> str:
    """a value of the suite as it reads best: a list of lines, a block of text, or its JSON"""
    if isinstance(v, bool):
        return "ja" if v else "nein"
    if isinstance(v, list) and v and all(isinstance(x, str) for x in v):
        return "<ul>" + "".join(f"<li><pre>{e(x)}</pre></li>" for x in v) + "</ul>"
    if isinstance(v, (int, float)) or isinstance(v, str) and "\n" not in v and len(v) < 120:
        return e(v)
    return f"<pre>{e(v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, indent=1))}</pre>"


def _felder(d: dict, namen: dict) -> str:
    return "".join(f"<dt>{e(namen.get(k, k))}</dt><dd>{_wert(v)}</dd>" for k, v in d.items() if v not in (None, "", [], {}))


def _haken(details) -> str:
    """the scoring's reasons: each check ✓/✗, a judged rule with its reason and the judge's whole; else the details"""
    if not isinstance(details, dict) or not details:
        return ""
    zeilen, kurz = [], [f"{k}: {v}" for k, v in details.items() if isinstance(v, (str, int, float)) and k not in ("gesamt", "richter")]
    for k, v in details.items():
        paare = v.items() if isinstance(v, dict) else enumerate(v, 1) if isinstance(v, list) and all(isinstance(x, bool) for x in v) else ()
        for n, x in paare:
            if isinstance(x, bool):
                zeilen.append((n, x, ""))
            elif isinstance(x, dict) and ("erfuellt" in x or "verletzt" in x):
                zeilen.append((f"{k} {n}", bool(x.get("erfuellt", not x.get("verletzt"))), x.get("grund") or ""))
    zeilen = [(f"Fall {n}" if isinstance(n, int) else n, ok, g) for n, ok, g in zeilen]
    if not zeilen:
        return f"<pre>{e(json.dumps(details, ensure_ascii=False, indent=1))}</pre>"
    return ("<ul class=haken>" + "".join(f"<li class={'ja' if ok else 'nein'}>{'✓' if ok else '✗'} {e(n)}"
                                         + (f"<br><span class='klein muted'>{e(g)}</span>" if g else "") + "</li>" for n, ok, g in zeilen)
            + "</ul>" + "".join(f"<p class=klein>{e(t)}</p>" for t in kurz + ([details["gesamt"]] if isinstance(details.get("gesamt"), str) else [])))


def _antwort(name: str, p: float, proben: list) -> str:
    innen = ""
    for _, t, x in proben:
        b = t.get("bewertung") or {}
        text = t.get("antwort_text")
        innen += (f"<p class='klein muted'>{e(uhr(x.get('datum')))} · Probe {int(t.get('probe') or 0) + 1} · {round((b.get('punkte') or 0) * 100)} %"
                  + (f" · {e(t['fehler'])}" if t.get("fehler") else "") + "</p>"
                  + (f"<img alt='Bildschirm des Spiels' src='data:image/png;base64,{e(t['antwort_bild'])}'>" if t.get("antwort_bild") else "")
                  + (f"<pre>{e(text)}</pre>" if text else "<p class='klein muted'>Antwort nicht übertragen (ein Lauf von vor dem "
                     "Werkstatt-Update; „werkstatt modelltest senden“ schickt sie nach).</p>")
                  + (f"<details><summary class=klein>Erste Antwort, vor der Leiter</summary><pre>{e(t['antwort_erste_text'])}</pre></details>"
                     if t.get("antwort_erste_text") else "") + _haken(b.get("details")))
    return f"<details class=ant><summary><span class='ae {_farbe(p)}'>{e(name)} · {round(p * 100)} %</span></summary>{innen}</details>"


def _reden(homes: str, suite: str, a: dict) -> str:
    text = (f"Modelltest-Aufgabe {suite}/{a['id']} besprechen und verbessern: {a.get('titel') or ''}\n\n"
            f"Die Aufgabe steht in {SUITE_DATEI.format(suite)} (mdopp/laib), id {a['id']}. "
            "Ist sie klar, fair und richtig bewertet? Was sollten wir ändern?")
    return f"<a class=button href='{e(homes.rstrip('/') + '/neuer-auftrag?text=' + quote(text))}'>Darüber reden</a>" if homes else ""


def _aufgabe(suite: str, a: dict, erg: list, homes: str) -> str:
    rubrik = a.get("rubrik") or {}
    wie = e(a.get("wie") or "") + "".join(f"<br><span class=klein>{e(t)}: {e('; '.join(rubrik[k]))}</span>"
                                          for k, t in (("muss", "muss"), ("nicht", "darf nicht")) if rubrik.get(k))
    chips = "".join(f"<span class='ae {_farbe(p)}' title='{round(p * 100)} %'>{e(n)}</span>" for n, p, _ in erg) \
        or "<span class='klein muted'>noch von keinem Modell gelöst</span>"
    o = a.get("ordner")
    ordner = (f"<details><summary>Im Ordner: pruefe.py, Ergebnis in {e(o.get('ergebnis') or 'Unit-Dateien')}</summary>"
              "<p class=klein>Keine Anhänge: alles, was das Modell braucht, steht im Auftrag. Beim Auftrag liegt nur die sichtbare "
              f"Prüfung <code>pruefe.py</code>; sie kennt:</p><dl>{_felder({k: v for k, v in (o.get('pruefe') or {}).items() if k in PRUEFE}, PRUEFE) or '<dd>nur die Form</dd>'}</dl>"
              "</details>") if isinstance(o, dict) else ""
    erwartet = _felder(a.get("erwartet") or {}, FELD)
    return (f"<div class='card aufg' id='{e(suite + '-' + a['id'])}'><p><b>{e(a.get('titel') or a['id'])}</b><br>"
            f"<span class='klein muted'>{e(a['id'])} · {e(a.get('art') or '')}</span></p>"
            f"<p class=klein>Bewertet: {wie}</p><div class=aes>{chips}</div>"
            f"<details><summary>Was das Modell liest</summary><pre>{e(a.get('auftrag') or '')}</pre></details>{ordner}"
            + (f"<details><summary>Was erwartet wird</summary><dl>{erwartet}</dl></details>" if erwartet else "")
            + (f"<details><summary>Antworten ({len(erg)})</summary>{''.join(_antwort(n, p, ps) for n, p, ps in erg)}</details>" if erg else "")
            + f"{_reden(homes, suite, a)}</div>")


STIL = """<style>
.aes{display:flex;flex-wrap:wrap;gap:var(--space-1);margin:var(--space-1) 0}.ae{font-size:var(--text-s);padding:2px var(--space-2);border-radius:var(--radius-pill)}
.ae.g{background:var(--ok-soft)}.ae.w{background:var(--warn-soft)}.ae.r{background:var(--bad-soft)}
.aufg pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:var(--text-s);background:var(--line);padding:var(--space-2);border-radius:var(--radius-s);max-height:24rem;overflow:auto;margin:var(--space-1) 0}
.aufg details{border-top:1px solid var(--line);padding:var(--space-1) 0}.aufg summary{min-height:var(--touch);display:flex;align-items:center;cursor:pointer}
.aufg dt{font-weight:600;font-size:var(--text-s);margin-top:var(--space-2)}.aufg dd{margin:0}.aufg ul{padding-left:var(--space-3);margin:var(--space-1) 0}
.aufg img{max-width:100%;border-radius:var(--radius-s)}.ant{margin-left:var(--space-2)}.haken{list-style:none;padding:0}
.haken .ja{color:var(--ok)}.haken .nein{color:var(--bad)}
</style>"""


def seite(katalog: dict | None, laeufe: list[dict], base: str, homes: str) -> str:
    teile = [f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>Aufgaben</h1><p class=muted>Jede Aufgabe so, wie das "
             "Modell sie liest, was erwartet wird und was jedes Modell geantwortet hat: grün ganz, gelb teilweise, rot gar "
             "nicht. „Darüber reden“ legt in Homes einen Auftrag an, in dem du die Aufgabe mit einem Modell besprechen kannst.</p>"]
    if not katalog:
        teile.append("<p class=muted>Noch keine Aufgaben hier: die Werkstatt schickt sie mit ihrem nächsten Test.</p>")
    for s in [s for s in aw.SUITE_REIHE if s in (katalog or {})]:
        k = katalog[s]
        erg = ergebnisse(laeufe, s, k.get("version"))
        teile.append(f"<h2 id='{e(s)}'>{e(aw.SUITE_NAME.get(s, s))} <span class='klein muted'>({len(k['aufgaben'])})</span></h2>"
                     + "".join(_aufgabe(s, a, erg.get(a.get("id"), []), homes) for a in k["aufgaben"] if isinstance(a, dict) and a.get("id")))
    return rahmen("Modelltest: Aufgaben", STIL + "".join(teile), base)


def homes_von(kopf, env: str) -> str:
    """Homes' address: HOMES_URL, else www. beside the apps host Caddy forwarded"""
    if env:
        return env
    host = kopf.get("X-Forwarded-Host") or kopf.get("Host") or ""
    return "https://www." + host.split(".", 1)[1] if host.startswith("apps.") and "." in host else ""
