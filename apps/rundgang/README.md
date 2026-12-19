# rundgang

For the family: walk through your own house in first person, in the browser — on the phone with
the left thumb to walk and the right one to look around, on a computer with W A S D and the mouse.

- `main.go`: one page and `GET haus.json`, the house's plan, read from one file (`RUNDGANG_HAUS`,
  `/data/haus.json` on the box). Later the plan comes from Homes' Hauskarte (laib-apps#37): that is
  one change, in `hausLesen`. Without the file the page says „Noch kein Haus hinterlegt“.
  Everything but `/healthz` answers only through the box's login (the proxy secret).
- `homes.go`: what is in the house comes from Homes, service to service (`HOMES_URL`, Homes' own port on the
  box, never through Caddy; `HOMES_TOKEN`, the bearer the box generates for the Rundgang alone): `GET
  geraete.json` (Homes' `/intern/rundgang.json`: per floor the devices, live, the rooms' furniture from Homes'
  furniture probe and their photos' ids), `POST schalten {geraet}` (switched by Homes for the person the box's
  login named, `Remote-User`; never a person the page names) and `GET foto/<room>/<id>` (`?klein=1`). Homes
  away, its key wrong or no `HOMES_URL`: 503 „Geräte gerade nicht erreichbar“, and the walk goes on.
- `web/dinge.js`: the furniture as calm blocks along the walls (a table, a carpet in the middle), the devices
  as things (a lamp glows in its colour when on, a blind open or shut, a speaker that plays), a small frame
  with the room's photo on its longest wall; what Homes only guesses (`vermutet`) or where the place is only
  estimated (`geschaetzt`) is lighter and its label says so. A device Homes linked to a thing of the photos
  (the thing's `geraet`) takes that thing's shape and place: a pendant hangs from the ceiling over the table its
  name names, a strip lamp runs under the ceiling, a TV hangs on its wall and lights up while it plays. Look at a device and tap „<Name> schalten“, or
  tap the device itself: „schaltet …“ at once, then its new state or Homes' sentence. It asks Homes every 4 s.
- `web/rundgang.js`: the walk (three.js, embedded: `web/three.min.js`, made by `web/three-holen.sh`;
  nothing is loaded from elsewhere). Eye height 1.65 m; walls stop you, doors let you through,
  `hohlraum` rooms are not walkable; a room's own floor (`boden_m`, a half floor) is at its height;
  `decke_abs_m` and `dachschraege` make the ceiling and its slopes; a wall named `kamin` is a block.
  Stepping onto a stair (`treppen[].umriss`) takes you to its other floor; where two stairs overlap
  it asks „Hoch“ or „Runter“. The floor buttons switch at once.
- It tells what it does: `console.debug('[rundgang]', {t, ereignis, …})` for `start`, `raum`,
  `etage`, `treppe`, `wand`, `fehler`, `geraete`, `homes`, `schalten`, `geschaltet`, `schaltfehler`, `foto`, and a `stand` line every second; `window.rundgang`
  (`position`, `etage`, `raum`, `lauf` in metres, `setze({x, y, etage, blick, boden})`) for tests.
- `demo/haus.json`: a made-up small house in the plan's shape, for the tests; `e2e/homes-fake.js` a made-up
  Homes beside it. The real plan of a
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

Two fields only for Homes' things (`web/dinge.js`), both optional:

- `geschosse[].grundriss: {"px": [[u, v], [u, v]], "m": [[x, y], [x, y]]}`: two points of Homes' plan
  picture of that floor (its pixels, y down, as Homes' Hauskarte keeps it) and the same two points in this
  plan's metres. With it a device Homes placed on its Hauskarte (aligned on the robot's map) stands where it
  is; without it, in its room, `geschaetzt`.
- `raeume[].bereich`: Home Assistant's area id of that room, where its name here is not HA's (a room is
  matched by `bereich`, else by the same name, umlauts and case aside, else by a shared start of four
  letters only one of HA's rooms has). A device or furniture of a room not matched is not drawn; the page
  says how many devices have no room.

Metres; x along the front, y from the front to the back; heights absolute (`boden_m`,
`decke_abs_m`), a slope's heights above its room's floor. Other fields are read past.
