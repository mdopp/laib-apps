"""„Aufgaben“ (owner 2026-12-09: „zeige mir … die Tests“): per suite every task as the model reads it, how it is
scored, and how each model did on it (green full points, amber some, red none); „Darüber reden“ opens a new card
in Homes with the task named, to talk it over with a model and improve it. The catalogue comes with every run the
Werkstatt sends (laib werkstatt/modelltest/plan.py katalog): no hidden case, no truth."""
from urllib.parse import quote

import auswertung as aw
from seite import e, link, rahmen

SUITE_DATEI = "https://github.com/mdopp/laib/blob/main/werkstatt/modelltest/suiten/{}.py"


def ergebnisse(laeufe: list[dict], suite: str, version: str) -> dict:
    """task id → [(model's name, mean points)] over the runs at this version, one per model (the newest)"""
    out: dict = {}
    for x in sorted(laeufe, key=lambda x: x.get("datum") or ""):
        if ((x.get("suiten") or {}).get(suite) or {}).get("version") != version or x.get("route"):
            continue
        je: dict = {}
        for t in x.get("aufgaben") or []:
            p = aw._zahl((t.get("bewertung") or {}).get("punkte")) if t.get("suite") == suite else None
            if p is not None:
                je.setdefault(t.get("id"), []).append(p)
        for tid, ps in je.items():
            out.setdefault(tid, {})[aw.etikett(x)] = sum(ps) / len(ps)
    return {tid: sorted(m.items(), key=lambda kv: -kv[1]) for tid, m in out.items()}


def _farbe(p: float) -> str:
    return "g" if p >= 1 else "r" if p <= 0 else "w"


def _reden(homes: str, suite: str, a: dict) -> str:
    text = (f"Modelltest-Aufgabe {suite}/{a['id']} besprechen und verbessern: {a.get('titel') or ''}\n\n"
            f"Die Aufgabe steht in {SUITE_DATEI.format(suite)} (mdopp/laib), id {a['id']}. "
            "Ist sie klar, fair und richtig bewertet? Was sollten wir ändern?")
    return f"<a class=button href='{e(homes.rstrip('/') + '/neuer-auftrag?text=' + quote(text))}'>Darüber reden</a>" if homes else ""


def _aufgabe(suite: str, a: dict, erg: list, homes: str) -> str:
    rubrik = a.get("rubrik") or {}
    wie = e(a.get("wie") or "") + "".join(f"<br><span class=klein>{e(t)}: {e('; '.join(rubrik[k]))}</span>"
                                          for k, t in (("muss", "muss"), ("nicht", "darf nicht")) if rubrik.get(k))
    chips = "".join(f"<span class='ae {_farbe(p)}' title='{round(p * 100)} %'>{e(n)}</span>" for n, p in erg) \
        or "<span class='klein muted'>noch von keinem Modell gelöst</span>"
    return (f"<div class='card aufg' id='{e(suite + '-' + a['id'])}'><p><b>{e(a.get('titel') or a['id'])}</b><br>"
            f"<span class='klein muted'>{e(a['id'])} · {e(a.get('art') or '')}</span></p>"
            f"<p class=klein>Bewertet: {wie}</p><div class=aes>{chips}</div>"
            f"<details><summary>Was das Modell liest</summary><pre>{e(a.get('auftrag') or '')}</pre></details>"
            f"{_reden(homes, suite, a)}</div>")


STIL = """<style>
.aes{display:flex;flex-wrap:wrap;gap:var(--space-1);margin:var(--space-1) 0}.ae{font-size:var(--text-s);padding:2px var(--space-2);border-radius:999px}
.ae.g{background:var(--ok-soft)}.ae.w{background:var(--warn-soft)}.ae.r{background:var(--bad-soft)}
.aufg pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:var(--text-s);background:var(--line);padding:var(--space-2);border-radius:var(--radius-s)}
</style>"""


def seite(katalog: dict | None, laeufe: list[dict], base: str, homes: str) -> str:
    teile = [f"<p><a href='{e(link(base, '/'))}'>← Übersicht</a></p><h1>Aufgaben</h1><p class=muted>Jede Aufgabe so, wie das "
             "Modell sie liest, wie sie bewertet wird und wie jedes Modell sie geschafft hat: grün ganz, gelb teilweise, rot gar "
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
