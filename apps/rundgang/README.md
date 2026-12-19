# rundgang

For the family: walk through your own house in first person, in the browser — on the phone with
the left thumb to walk and the right one to look around, on a computer with W A S D and the mouse.

- `main.go`: one page and `GET haus.json`, the house's plan, read from one file (`RUNDGANG_HAUS`,
  `/data/haus.json` on the box). Later the plan comes from Homes' Hauskarte (laib-apps#37): that is
  one change, in `hausLesen`. Without the file the page says „Noch kein Haus hinterlegt“.
  Everything but `/healthz` answers only through the box's login (the proxy secret).
- `web/rundgang.js`: the walk (three.js, embedded: `web/three.min.js`, made by `web/three-holen.sh`;
  nothing is loaded from elsewhere). Eye height 1.65 m; walls stop you, doors let you through,
  `hohlraum` rooms are not walkable; a room's own floor (`boden_m`, a half floor) is at its height;
  `decke_abs_m` and `dachschraege` make the ceiling and its slopes; a wall named `kamin` is a block.
  Stepping onto a stair (`treppen[].umriss`) takes you to its other floor; where two stairs overlap
  it asks „Hoch“ or „Runter“. The floor buttons switch at once.
- It tells what it does: `console.debug('[rundgang]', {t, ereignis, …})` for `start`, `raum`,
  `etage`, `treppe`, `wand`, `fehler`, and a `stand` line every second; `window.rundgang`
  (`position`, `etage`, `raum`, `lauf` in metres, `setze({x, y, etage, blick, boden})`) for tests.
- `demo/haus.json`: a made-up small house in the plan's shape, for the tests. The real plan of a
  house never goes into this repo.
- Tests: `go test ./...`; in a browser on a phone viewport: `cd e2e && npm ci && npx playwright
  install chromium && npx playwright test`.
- Image: `ghcr.io/mdopp/rundgang`, built by CI on every push to main. Template:
  `../../templates/rundgang/` (route `<sites.host>.<domain>/rundgang/`, the family's login).

## The plan's shape (`haus.json`)

```
{"geschosse": [{"id": "erdgeschoss", "name"?: "…", "boden_m": 0, "hoehe_m": 2.6,
  "waende":  [{"id": "vorn", "a": [x, y], "b": [x, y], "dicke_m": 0.2}],
  "tueren":  [{"an_wand": "vorn", "pos": [x, y], "breite_m": 0.9, "hoehe_m": 2.0}],
  "fenster": [{"an_wand": "vorn", "pos": [x, y], "breite_m": 1.2, "bruestung_m": 0.9, "hoehe_m": 1.2}],
  "treppen": [{"umriss": [[x, y], …], "von": "erdgeschoss", "nach": "1_og"}],
  "raeume":  [{"name": "wohnzimmer", "umriss": [[x, y], …], "boden_m"?: 2.8, "decke_abs_m"?: 4.9,
               "begehbar"?: false, "dachschraege"?: [{"von_y", "hoehe_bei_von_y_m", "bis_y",
               "hoehe_bei_bis_y_m", "gilt_fuer_x_bis"?}]}]}]}
```

Metres; x along the front, y from the front to the back; heights absolute (`boden_m`,
`decke_abs_m`), a slope's heights above its room's floor. Other fields are read past.
