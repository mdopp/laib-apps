# modelltest

What it does, in one sentence for the household: zeigt, wie gut die Modelle der Box arbeiten – was gerade getestet
wird, jede fertige Aufgabe, den Vergleich und welches Modell wofür passt.

- The Werkstatt's `werkstatt modelltest` (laib `werkstatt/modelltest/`) runs the tests and sends each run, whole,
  after every task and at its end (`POST /api/lauf`), and what runs now (`POST /api/fortschritt`), with
  `MODELLTEST_KEY` as a bearer, to this app's own port (`http://host.containers.internal:18741`, never through Caddy).
- The page (`/`, `/lauf/<id>`, `/stand.json`) answers only with the route's proxy secret: Authelia, group admins.
- Code: `server.py` (the doors), `speicher.py` (SQLite in WAL, `/data/modelltest.db`), `auswertung.py` (the
  numbers, the model test's own rules), `seite.py` (the pages, inline SVG, one inline script), `kombination.py`
  and `kombiseite.py` (laib#1509: each model's self-assessment at its cards' end as a 2×2, and `landkarte.py`, the router map, and `bilder.py`, the pairs over time and the self-assessment per kind of task: points alone against cards handed on although right, coloured by wrong answers kept without a word, Claude as a dashed ceiling, every percent axis 0–100; every
  pair A>B computed from single runs where both ran the same task in the same suite version — A's score where it
  kept the task, B's where it would have handed it on, the measured switch cost — with its Pareto charts, a
  recommendation with its sample size, the real routes beside it, and per router kind who starts and who helps;
  computed, not measured, and only shown: nothing here decides);
  `gestaltung.css` is mdopp/gestaltung v0.1.0 (`scripts/sync.sh`).
- Tests: `pytest` (or `python3 -m unittest discover -s tests`).
- Image: `ghcr.io/mdopp/modelltest`, built by CI on every push to main.
- Laib template: `../../templates/modelltest/` (route `<sites.host>.<domain>/modelltest/`).
