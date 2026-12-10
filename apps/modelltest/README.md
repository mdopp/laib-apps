# modelltest

What it does, in one sentence for the household: zeigt, welche Modelltests gerade laufen und warten, und wie gut die
Modelle der Box in vollständigen Tests abschneiden.

- The Werkstatt's `werkstatt modelltest` (laib `werkstatt/modelltest/`) runs the tests and sends each run, whole,
  after every task and at its end (`POST /api/lauf`), and what runs now (`POST /api/fortschritt`), with
  `MODELLTEST_KEY` as a bearer, to this app's own port (`http://host.containers.internal:18741`, never through Caddy).
- The pages (`/`, `/stand.json`, `/planen`, `/aufgaben`) answer only with the route's proxy secret: Authelia, group
  admins. The overview (owner 2026-12-10: „die Zahlen sind wertlos … Weniger ist mehr. Die Unterseite kann weg“)
  holds first the tests (what runs now with its card on the Auftragsbrett, what waits, what ended in 24 hours;
  `stand.json` carries the same block, the page polls it), then per suite only complete runs at today's version
  (`auswertung.ehrlich`), then the two pictures over those runs. `/details` and `/lauf/<id>` are gone; an old link
  lands on the overview.
- Code: `server.py` (the doors), `speicher.py` (SQLite in WAL, `/data/modelltest.db`), `auswertung.py` (which runs
  count, and their points), `jetzt.py` (what runs, waits, ended), `seite.py` (the overview, one inline script),
  `kombination.py` and `kombiseite.py` (laib#1509: each model's self-assessment at its cards' end, and the pairs
  A>B computed from single runs where both ran the same task — computed, not measured, and only shown: nothing here
  decides), `bilder.py` (the two pictures, inline SVG with every percent axis 0–100), `planen.py`, `aufgaben.py`;
  `gestaltung.css` is mdopp/gestaltung v0.1.0 (`scripts/sync.sh`).
- Tests: `pytest` (or `python3 -m unittest discover -s tests`).
- Image: `ghcr.io/mdopp/modelltest`, built by CI on every push to main.
- Laib template: `../../templates/modelltest/` (route `<sites.host>.<domain>/modelltest/`).
