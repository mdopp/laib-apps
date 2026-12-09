# modelltest

What it does, in one sentence for the household: zeigt, wie gut die Modelle der Box arbeiten – was gerade getestet
wird, jede fertige Aufgabe, den Vergleich und welches Modell wofür passt.

- The Werkstatt's `werkstatt modelltest` (laib `werkstatt/modelltest/`) runs the tests and sends each run, whole,
  after every task and at its end (`POST /api/lauf`), and what runs now (`POST /api/fortschritt`), with
  `MODELLTEST_KEY` as a bearer, to this app's own port (`http://host.containers.internal:18741`, never through Caddy).
- The pages (`/`, `/details`, `/lauf/<id>`, `/stand.json`) answer only with the route's proxy secret: Authelia,
  group admins. The overview (`/`, owner 2026-12-09) holds only the live line while a test runs, one line per use,
  and two pictures (the pairs, the self-assessment per kind); everything else is on `/details` (the router map, filters, per-suite charts, each model's 2×2, every pair, all
  runs). An old link to an anchor or with filters lands there.
- Code: `server.py` (the doors), `speicher.py` (SQLite in WAL, `/data/modelltest.db`), `auswertung.py` (the
  numbers, the model test's own rules), `seite.py` (the pages, one inline script), `kombination.py` and
  `kombiseite.py` (laib#1509: each model's self-assessment at its cards' end, and pairs A>B computed from single
  runs where both ran the same task — computed, not measured, and only shown: nothing here decides),
  `landkarte.py` (the router map) and `bilder.py` (the pairs over time, the self-assessment per kind of task), all
  inline SVG with every percent axis 0–100;
  `gestaltung.css` is mdopp/gestaltung v0.1.0 (`scripts/sync.sh`).
- Tests: `pytest` (or `python3 -m unittest discover -s tests`).
- Image: `ghcr.io/mdopp/modelltest`, built by CI on every push to main.
- Laib template: `../../templates/modelltest/` (route `<sites.host>.<domain>/modelltest/`).
