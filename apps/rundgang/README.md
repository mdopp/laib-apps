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
- `platz.go`, `regeln.go`: where each thing of the photos stands, computed on the server when Homes' answer
  or the plan changes (cached by both; not per frame). The model's words (`wo`: „unter dem Fenster“, „neben dem
  Kamin“, „vor dem Sofa“, „um den Tisch herum“) are read as a relation (unter, über, vor, hinter, neben, an,
  auf, um … herum, Ecke, Mitte, Decke) and what it is to: the plan's window, door, Kamin, stair, stone wall,
  or another thing; where the camera stood (links, rechts, im Hintergrund) is read past. Then, per room: what
  the plan anchors first (under the window, beside the Kamin or the door), then the rest alone (a sofa in a
  corner far from the door, a dining table near the door to the garden with room for chairs, a lamp over the
  biggest table, else along a free wall), then what stands by another thing (chairs around the table, the
  coffee table before the sofa, a pendant over the table, a rug under it, a cooktop on the counter). Never in
  a door's swing (or its passage), the foot of a stair, the Kamin, before a window above its sill or on
  another thing; the walk between two doors (70 cm) is given up only where nothing else fits, and the log
  says so. Sizes are clamped per kind. Each thing is one line `[rundgang] {"t","ereignis":"platz","raum",
  "ding","regel"|"weg","grund","x","y","modell"}` in the service's log: which rule placed it, or why not.
- `modell.go`: with `MODEL_URL` (the box's model proxy, OpenAI-shaped; `MODEL_KEY` if it wants one) the
  household model (the one `GET /models` marks `household` and loaded; no other, no GPU switch) gets each room
  as text (its walls with their windows, doors and the Kamin, the things with their words) once per change,
  in the background, and proposes a wall and a place along it, a thing to stand by, or the middle, for the
  things whose words name no window, door, Kamin or thing. Each proposal passes the same rules or the rule's
  place stays (`grund`: „Modell (…) passt nicht“); one line `ereignis:"modell"` per room. Without
  `MODEL_URL`: the rules alone.
- `web/dinge.js`: the furniture as calm blocks where `platz.go` put them (the room's `farben.moebel`), the devices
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
  A room `aussen` (a terrace, a balcony) has no ceiling and a railing a metre high where no closed room is
  beside it; beyond the house's outer openings is a garden under the sky. A sliding door is glass, its open
  leaf the way through; a `glas` wall is glass up to the ceiling beside it. Walls, floor and ceiling wear the
  room's `farben`, with a hint of stone, brick, wood or tiles.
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
  "waende":  [{"id": "vorn", "a": [x, y], "b": [x, y], "dicke_m": 0.2, "glas"?: true, "farbe"?: "#…", "art"?: "stein"}],
  "tueren":  [{"an_wand": "vorn", "pos": [x, y], "breite_m": 0.9, "hoehe_m": 2.0, "oeffnet_nach"?: [dx, dy],
               "art"?: "schiebetuer", "fluegel_pos"?: [x, y]}],
  "fenster": [{"an_wand": "vorn", "pos": [x, y], "breite_m": 1.2, "bruestung_m": 0.9, "hoehe_m": 1.2}],
  "treppen": [{"umriss": [[x, y], …], "von": "erdgeschoss", "nach": "1_og"}],
  "raeume":  [{"name": "wohnzimmer", "umriss": [[x, y], …], "boden_m"?: 2.8, "decke_abs_m"?: 4.9,
               "begehbar"?: false, "aussen"?: true, "farben"?: {…}, "dachschraege"?: [{"von_y", "hoehe_bei_von_y_m", "bis_y",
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

Optional, for the look:

- `tueren[].art: "schiebetuer"`: no swing; `fluegel_pos` is the middle of the leaf that slides open (the
  other half is fixed glass). `oeffnet_nach`: the side a door swings to (its swing is kept free there).
- `waende[].glas`: a glass front; `farbe`, `art` (`stein`, `ziegel`, `holz`, `fliese`, `mosaik`, `platten`):
  the wall's own look, on both sides (a stone-clad Kamin).
- `raeume[].aussen`: a terrace or balcony: no ceiling, railings.
- `raeume[].farben: {"wand", "wand_art", "boden", "boden_art", "decke", "decke_art", "moebel", "angenommen"?,
  "akzente": [{"wand": <id>, "farbe", "art"?, "von_m"?, "bis_m"?, "unten_m"?, "oben_m"?}]}`: hex colours;
  an accent covers a wall from `von_m` to `bis_m` along it (from its `a`) and `unten_m` to `oben_m` above the
  room's floor. `angenommen` marks colours nobody has seen yet.

Metres; x along the front, y from the front to the back; heights absolute (`boden_m`,
`decke_abs_m`), a slope's heights above its room's floor. Other fields are read past.
