# modelltest

What it does, in one sentence for the household: zeigt, welche Modelltests gerade laufen und warten, und wie gut die
Modelle der Box in vollständigen Tests abschneiden.

- The Werkstatt's `werkstatt modelltest` (laib `werkstatt/modelltest/`) runs the tests and sends each run, whole,
  after every task and at its end (`POST /api/lauf`), and what runs now (`POST /api/fortschritt`), with
  `MODELLTEST_KEY` as a bearer, to this app's own port (`http://host.containers.internal:18741`, never through Caddy).
- The pages (`/`, `/stand.json`, `/planen`, `/aufgaben`) answer only with the route's proxy secret: Authelia, group
  admins. The overview (owner 2026-12-10: „die Zahlen sind wertlos … Weniger ist mehr. Die Unterseite kann weg“)
  is short (owner 2026-12-11: „Die war kurz und elegant und nun ist sie lang(weilig)!!!“): one line of what runs
  (a tap opens its card) and what waits, at most one line with the last 24 hours' failures, nothing when there is
  none (`stand.json` carries these lines, the page polls it); then per suite only complete runs at today's version
  (`auswertung.ehrlich`), n at the suite, the best box models and Claude shown, the rest folded; then the two
  pictures over those runs, folded. `/details` and `/lauf/<id>` are gone; an old link
  lands on the overview.
- „Tests planen“: „Planen“ queues for the night (laib's routine `modelltest-plan`, 1–5 h); „Jetzt starten“ queues
  the same items marked `sofort`, in the order the models were ticked, and the Werkstatt's `werkstatt modelltest
  sofort` (a loop its entrypoint keeps, every minute) starts them as soon as no other test holds the one lock and
  nobody holds the GPU, saying why it waits meanwhile (`POST /api/plan/<nr>` with status `geplant` and the
  sentence). „Alle Gruppen“ is one item per suite. „Entfernen“ queues a removal (`art: entfernen`); the same loop
  files one Laib card (llama's `ENTFERNT_<ALIAS>`), says its number (status `karte`), and ends the item once llama
  no longer has the model. Past results of a model the box no longer has stay, marked „nicht mehr auf der Box“.
- Code: `server.py` (the doors), `speicher.py` (SQLite in WAL, `/data/modelltest.db`), `auswertung.py` (which runs
  count, and their points), `jetzt.py` (what runs, waits, failed), `seite.py` (the overview, one inline script),
  `kombination.py` and `kombiseite.py` (laib#1509: each model's self-assessment at its cards' end, and the pairs
  A>B computed from single runs where both ran the same task — computed, not measured, and only shown: nothing here
  decides), `bilder.py` (the two pictures, inline SVG with every percent axis 0–100), `planen.py`, `aufgaben.py`;
  `gestaltung.css` is mdopp/gestaltung v0.1.0 (`scripts/sync.sh`).
- Tests: `pytest` (or `python3 -m unittest discover -s tests`).
- Image: `ghcr.io/mdopp/modelltest`, built by CI on every push to main.
- Laib template: `../../templates/modelltest/` (route `<sites.host>.<domain>/modelltest/`).
