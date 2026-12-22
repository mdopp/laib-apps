# rundgang

For the family: the house as one map on the phone (owner 2026-12-22: „Ich möchte an einem Ort alles machen können.
Die Karte im Zentrum.“): each floor from above, its devices live on it, a tap switches or opens one sheet with all
that fits the thing; and from a room's sheet „Hineingehen“, a walk through your own house in first person — with the joystick that is always at the
bottom left (its knob's push is the way and the speed; owner 2026-12-20: „lass uns einen Joystick bitte permanent
einblenden“), a drag anywhere else to look around; on a computer W A S D too, and the joystick works with the mouse.
A small help line says so on the way into the walk once a device, at the bottom above the joystick, and fades after 4 s; once one walked or
looked it never comes back (localStorage `rundgang.hilfe`; logs `hilfe` {zustand: gezeigt|weg, grund}; Ablauf A-88).

- `main.go`: one page and `GET haus.json`, the house's plan, read from one file (`RUNDGANG_HAUS`,
  `/data/haus.json` on the box). Later the plan comes from Homes' Hauskarte (laib-apps#37): that is
  one change, in `hausLesen`. Without the file the page says „Noch kein Haus hinterlegt“.
  Everything but `/healthz` answers only through the box's login (the proxy secret). Every route has a class (person,
  admin, intern, offen) in one table (`routen`, main.go) behind one guard (wache.go): a change only from the Rundgang's own
  page, an admin's only by an admin; `testdata/routen.golden` is the list, and the handlers check none of it.
- `homes.go`: what is in the house comes from Homes, service to service (`HOMES_URL`, Homes' own port on the
  box, never through Caddy; `HOMES_TOKEN`, the bearer the box generates for the Rundgang alone): `GET
  geraete.json` (Homes' `/intern/rundgang.json`: per floor the devices, live, and HA's rooms; the furniture, the
  photos and the maps are the Rundgang's own: `erkennung.go`, `bilder.go`, `kartenablage.go`) and `POST schalten
  {geraet, tun?, wert?}` (switched by Homes for the person the box's login named, `Remote-User`; never a person the
  page names). A sheet's action is Homes' `tun` (`hell` and `position` with a number 0–100, `farbe` and `hier_saugen`
  with a name, `auf`, `zu`, `stopp`, `saugen`, `station`, `pause` with none), checked before it goes out (else 400 „Das
  kann der Rundgang so nicht schalten.“); none is the plain toggle, as a Homes of before knows it. Of a device the page
  takes only what HA says now (`an`, `zustand`, `farbe`, `schaltbar`, and as far as Homes sends them `tippen`, `hell`,
  `dimmbar`, `farben`, `farbwahl`, `position`, `positionierbar`, `wert`, `akku`; a room's `hier_saugen`). Homes
  away, its key wrong or no `HOMES_URL`: 503 „Geräte gerade nicht erreichbar“, and the walk goes on.
- `erkennung.go`, `erkennen/`, `ki/`: „Möbel erkennen“ (Homes ADR 0008 step 3, moved here from Homes on 2026-12-20;
  owner 2026-12-19: Inkling 2 Mini + Qwen 3.6). Homes asks on `/intern/erkennen` with the same key (`HOMES_TOKEN`, the
  two share it; refused with the proxy header or `X-Forwarded-For`, so never through Caddy): `POST start {raum,
  fotos}` (ids of the room's photos the Rundgang keeps, at most six; 404 for one it does not have, 409 while one runs,
  503 without a model proxy) reads each at 1024 pixels from its own `raumfotos/` and runs in the background; `GET` is what Homes'
  room sheet shows: the run's step (`stand`: the model, i of n, loading, „noch einmal“, „startet noch“, merging), the
  minutes a model has (`zeit_min`), and per room each model's line, the one list (sure, vermutet, the other names, the
  owner's word) and the device links (`verbindungen`: linked, asked with its choices, not switchable, the German article
  for the sentence); `POST wort {raum, name, tun, …}` keeps the owner's word: `urteil` (ja, nein), `dazu`, `umbenennen`
  (`neu`; owner 2026-12-20: the kitchen's „Schreibtisch“ is the „Esstisch“; "" gives the models' name back),
  `verbinden` (`geraet`: an entity id, `keine`, "" matched again), `ausblenden`. Pulled rather than pushed: Homes' button answers at once.
  `erkennen/` is the run as it was in Homes: each model in turn through laib-lease's proxy (`ki/`: `MODEL_URL`,
  `MODEL_LEASE`, `MODEL_KEY`, laib's builtins), the lease taken as holder `rundgang` for Inkling and given back on every
  path, the household model (the catalogue's `household`) asked without it; a broken answer asked once more, stricter;
  a model that did not load asked again after 20 s and 40 s; the two lists merged by like names, then by the household
  model's groups (held strictly); the owner's word on a thing's name kept over every run; the device links per room and
  kind (the owner's word, then names that agree, then one to one, else a question). Kept in `erkennen.json` beside the
  plan. The devices a thing may be come from Homes' answer (cached 10 s): a lamp, a switch whose name says Licht, Lampe
  or Leuchte, a blind (`tor` never), a player. `geraete.json` carries per
  room the Rundgang's things (`erkennen.MoebelVon`: sure, vermutet, „stimmt nicht“ left out; kind and size by the name
  or the model's „B×T×H“), each with the device it is, and on that device the thing's name. Log lines `rundgang:
  erkennen …`: each model's things, error, reason, tries and seconds, each merged thing with its stage, the lease.
- `platz.go`, `regeln.go`, `platzer.go`: where each thing of the photos stands, computed on the server when Homes' answer
  or the plan changes (cached by both; not per frame). The model's words (`wo`: „unter dem Fenster“, „neben dem
  Kamin“, „vor dem Sofa“, „um den Tisch herum“) are read as a relation (unter, über, vor, hinter, neben, an,
  auf, um … herum, Ecke, Mitte, Decke) and what it is to: the plan's window, door, Kamin, stair, stone wall,
  or another thing; where the camera stood (links, rechts, im Hintergrund) is read past. Then, per room: what
  the plan anchors first (under the window, beside the Kamin or the door), then the rest alone (a sofa in a
  corner far from the door, a dining table near the door to the garden with room for chairs, a lamp over the
  biggest table, else along a free wall), then what stands by another thing (chairs around the table, the
  coffee table before the sofa, a pendant over the table, a rug under it, a cooktop on the counter). Never in
  a door's swing (or its passage), the foot of a stair, the Kamin, before a window above its sill or on
  another thing, and one still walks from every door to every other (on a 10 cm grid, 60 cm wide; 40 where
  nothing else fits, and the log says so). Sizes are clamped per kind (a pass with the household model was tried on a real house and placed
  no better; it is not here). Each thing is one line `[rundgang] {"t","ereignis":"platz","raum",
  "ding","regel"|"weg","grund","x","y"}` in the service's log: which rule placed it, or why not. Each placed thing's
  `w` turns its front, `(-sin w, cos w)`, to where it faces (a sofa into the room, a chair to its table).
- `karte.go`, `flecken.go`: Robert's map (owner 2026-12-19: where the robot never gets stands something big), the
  picture the Rundgang keeps of a floor's map (`kartenablage.go`; deebot-client's SVG with its palette PNG, or a PNG),
  laid on the floor by its three tie points (`roboterkarte.go`): one affine map from metres to the robot's pixels. Per room, on a 5 cm grid: what the robot did not clean
  (anything but floor #badaff and carpet #1a81ed), minus the band within 10 cm of a traced wall or a stair, opened once
  (noise goes), falls into blobs; one under 0.15 m² is noise or a leg, one thin along a wall is the wall, one over half
  the room means a closed door (and a room cleaned less than 40 % is not judged). A blob is an `L` (an empty corner of a
  fifth of its rectangle), `lang` (40–75 cm deep, along a wall) or `rechteck`; four and more legs together are a table
  with its chairs. Each blob takes the thing of the room it fits best: its kind (sofa ↔ L or rectangle, cupboard ↔ long,
  table ↔ legs or a low rectangle, bed ↔ 1.8–2.4 m by 0.8–2.1 m), its size (each side within 0.55–1.8 times), a little how
  far the rules alone would have put it; the thing stands there, turned and sized as the blob (a table keeps its size,
  across its legs' patch), an L as an L (`umriss`), `aus_karte: true`. A blob over 0.5 m² nothing fits is „Unbekanntes
  Möbelstück“, drawn neutral. A floor without that (no map laid on it, none kept, a map drawn anew since it was laid, one that
  does not read): exactly the rules' places, and the floor's `karte_grund` (`ausrichten`, `neu`, `fehlt`, `lesen`) says
  why. Lines `[rundgang] {"ereignis":"karte"}` (each blob, kept or why not; each room's share
  cleaned) and `{"ereignis":"zuordnung"}` (each match with its cost, each blob left and why).
- `roboterkarte.go`, `ausrichten.go`: Robert's map laid on the house directly (owner 2026-12-19: the plan photo of a
  double house, turned, is hard to align). A floor of the plan may carry `roboterkarte {sauger, karte, bild_px,
  m_pro_px, gespiegelt, passpunkte: [{px, m}] ×3, treffer, hinweis}`: the map's id as HA names it (its name, or
  that in hex), the picture's pixel (y down, of the PNG; an SVG's
  embedded one) and its metres, one affine map, mirrored or not. `roboterkarte.json` beside the plan
  (`RUNDGANG_ROBOTERKARTE`) stands over it, floor by floor. Where the Rundgang keeps that map on the floor
  (`kartenablage.go`), every plan room of the floor one walks in gets the blobs (rooms
  with `einrichtung` keep theirs), also those Homes does not know. Another id of the same robot on the floor or another
  size: drawn anew, not used, `karte_grund: neu` („Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet
  werden.“); none kept: `fehlt`. A line `{"ereignis":"karte","quelle":"passpunkte","treffer","abdeckung"}`: the share
  of Robert's floor inside the rooms, of the rooms under his floor. For everyone in the family (owner 2026-12-21: „wenn
  wir Karten übereinander legen, sieht man das nur beim Editieren statt immer“) `geraete.json` carries per floor
  `roberts_karte {bild, w, h, px_zu_m, quelle}` and `GET karte/<floor>.png` the picture: the map's layer „Wo Robert
  war“ draws it under the plan, on or off as this device last had it (`localStorage`). Robert's Wi-Fi measurement
  (owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim Haus begehen sieht“; `wlan.go`): Homes relays
  each robot's measurement of every map, `wlan_karten: [{karte, name?, gemessen, stufen: {gut, mittel, schwach: [[x, y, w,
  h] in the map's viewBox]}}]` (bumper-wlan keeps one per map; `wlan`, the newest alone, from a Homes of before) in
  `sauger.json` (Bumper's measurement; the Rundgang holds no key of its own); a floor takes those of its maps, by the
  map's id (`karte`) or the robot's name of it (`name`), never another floor's (2026-12-21: Robert measured the 1 OG,
  then the EG, Ablauf A-82). Only the one of the map that floor is laid on (`roboterkarte.karte`, or its name, or that
  in hex) goes into `roberts_karte.wlan` in the picture's pixels (`px`,
  `w`, `h`, `gemessen`); else `wlan_grund` says why (`andere_karte`, `keine_karte`) and the layers' sheet says it in a
  sentence. The layer „WLAN“ draws the three levels over the plan with the day measured; in the walk the same layer
  tints the floor of each room softly. `GET ausrichten/<floor>` (admins) searches the turn (3° steps, both mirrors), the scale
  (4.5–5.5 cm a pixel) and the shift that maximise treffer + abdeckung, coarse then refined (a few seconds), and answers
  `{vorschlag (a roboterkarte), px_zu_m, jetzt?, anders_gespiegelt, karte_bild (Robert's picture; the map draws it over the plan itself),
  ms}`; it writes nothing, and keeps the mirror of the map as it lies (a house built twice side by side fits both ways).
  `POST ausrichten/<floor> {vorschlag}` keeps it in `roboterkarte.json`. By hand (owner 2026-12-21: „Die Karte von
  Robert kann ich nicht manuell ausrichten“; Ablauf A-67): an admin's „Roberts Karte ausrichten“ (the layers' sheet),
  „Seine Karte“ (Robert's sheet) or „Auflegen“ (the new-map card) lays the map half through over the plan where it lies
  (a map never laid: where the whole search puts it first); one finger drags it, two turn it; the sheet has only
  „Fertig“, „Abbrechen“, „Spiegeln“. The fit is counted live in the page on a sample of Robert's floor pixels (`GET
  ausrichten/<floor>?nur=jetzt` adds `boden` [u, v, …] (at most 4000), `boden_alle`, `bild_px`), as the server counts
  it. On release the page asks `GET ausrichten/<floor>?von=<turn>,<m a px>,<x>,<y>,<0|1>`: a search only near the hand's
  pose (every turn within 20°, shift within 1 m, then step by step), so a house built twice keeps the half the hand
  chose; its `einrasten {ja, grund: nicht_besser|zu_weit|nicht_eindeutig, vorher, nachher, gewinn, weg_m, grad,
  abdeckung}` says whether the map snaps to it: only when treffer + abdeckung gain at least 0.04, the map moves at most
  2 m (root mean square) and turns at most 22°, and it covers at least half of the floor's rooms there (less has too
  little to hold on to: it may fit half a metre beside as well), so a good pose laid by hand is never left and an
  unsure one is not taken (measured on three real kept maps: on the two that cover 0.59 and 0.66 every rough start
  10–20° and 0.5–1 m off snapped to within 9 cm; the one that covers 0.43, whose best score lies half a metre beside
  the owner's pose, keeps every hand's; no good start snapped). „Eingerastet: Sie liegt auf den Wänden.“, else „Liegt,
  wie du sie hingelegt hast.“; touched again it is back
  where the hand put it and that release does not snap. „Fertig“ sends the pose as three tie points (`hinweis` „von
  Hand ausgerichtet …“, „… und eingerastet …“).
- `web/karte.js`, `web/blatt.js`: the one map (owner 2026-12-22: „Ich möchte nicht hin und her springen müssen. Ich
  möchte an einem Ort alles machen können. Die Karte im Zentrum.“; the approved draft fixed the interaction; Ablauf
  A-80). The page opens on the floor's plan from above, filling the screen; on top only the floors' chips (bottom up,
  the shown one pressed; tapped again it shows the whole floor), the magnifier and the layers' stack. No tabs, no
  „2D | 3D“, no „Einrichten“, no row of buttons. A finger pans, two pinch, the mouse wheel zooms where it points. A tap
  on a device's symbol switches it at once when Homes says so (`tippen: schalten`, or a switchable device of a Homes that
  does not say) and opens its sheet; a blind, a lock, an oven, a sensor and Robert only open theirs; a thing of the plan
  that is a device is that device, another thing or a room opens its own sheet; empty ground, Escape or the chosen
  room again close it. ONE sheet at the bottom (`blatt.js`), the map shrinking above it: a device's state, switch,
  brightness, colour, a blind's height with „Auf“ „Stopp“ „Zu“, a sensor's values (Ablauf A-89); Robert's state,
  battery, „Alles saugen“, „Zur Station“, „Seine Karte“ (A-92); a room's devices as rows, „Hier saugen“ where Homes
  names the room in `hier_saugen`, „Hineingehen“ (the walk, from a free spot of the room; „Zur Karte“ comes back to the
  same floor, zoom and sheet), its photos; a thing's name and size. Every action says at once that it runs and how it
  ended (done, Homes' or the server's sentence, „Keine Antwort“ after its time). The search (A-90) finds devices,
  things and rooms of every floor by name, room and kind words and opens the hit's floor and sheet. The layers' sheet:
  „Wo Robert war“, „WLAN“ (its legend only while on), „Grundriss“ once one is laid, each kept on the device and off on
  a new one. What an admin may change stands only in his sheets (`darf_stellen`), never in the family's; the server
  refuses it to others all the same. A floor's plan, here and on the small map, is that floor alone (owner 2026-12-21:
  „Die Linien aus der anderen Etage“; Ablauf A-79): its rooms, walls, stairs, things, devices, its laid map and its
  Wi-Fi (`plan.js` keeps what it drew in the canvas' `gezeichnet`, `window.rundgangKarte.gezeichnet` and
  `window.rundgang.karte.gezeichnet` for tests). A room two floors write (a half floor's garage) is drawn only on the
  floor whose height band holds its floor (`fremd`); a room one cannot walk into outside the house (a shed) is ground
  with its name, no wall frame (`draussen`, `rundgang.js` `planTeilen`). Radically simple: no hint sentence, no heading
  repeats the floor; each room's name once, faint in its middle (never on a symbol, not at all where it does not fit;
  the stairwell „Treppe“), a device's name only on its tap, furniture never; a ceiling spot or sensor of the plan is no
  empty ring for the family (a spot glows while its lamp is on; an admin sees them all, to move them); a label is never
  cut (`geraete.js` `kurzFormen`); the Wi-Fi is laid lightly (30 %). Logs `karte`, `tippen`, `blatt`, `zu`, `suche`,
  `gefunden`, `ebene`, `frage`, `hineingehen`, `stellen`; `window.rundgangKarte` for tests. The rooms, stairs, walls,
  the arrow and the layers are drawn by `web/plan.js` for the map and for the walk's small map alike, the devices on
  both by `web/geraete.js`.
- `web/zeichnung.js`, `zeichnung.go`: one picture of the house (owner 2026-12-21: Homes' Hauskarte drew Robert's pixel
  map while the Rundgang drew the plan, „two pictures of one house“). A floor from above is one list, the „Zeichnung“,
  built by one function (`zeichnungBauen`) as the family's map draws it, in plan metres: `{etage, ha_etage, name,
  rahmen [x0, y0, x1, y1], raeume [{umriss, art: raum|zu|draussen, name, area, etikett [x, y]|null}], treppen [{umriss,
  etikett}] (the biggest stairwell's „Treppe“), waende [{a, b, d}] (the solid, non-glass pieces), moebel [{umriss}],
  geraete [{entity, art (geraete.js symbolArt), x, y (the symbol, pushed aside), ax, ay (its place)}], hash}`, numbers
  to the centimetre. The family's map paints from it (and `plan.js` `grundMalen` paints every plan, also the
  small map's, from `grundListe`); `window.rundgangKarte.zeichnung` is the list as painted (Ablauf A-87). An
  admin's page builds every floor's list offscreen for a phone's whole-floor view (390 css px wide) and sends each that
  differs from the hash the server keeps (`geraete.json` `zeichnungen`, for admins): `POST zeichnung/<floor>` (admins
  only, else 403; checked strictly: a floor of the plan, numbers within ±1000 m, at most 400 rooms, 2000 wall pieces,
  2000 things, 500 devices, 200 points an outline, names of at most 80 letters, entity and area ids, the fixed kinds,
  a sha256 hash) keeps it as sent in `zeichnungen/<floor>.json` beside the pictures, replaced whole (Ablauf A-85). Logs
  `zeichnung` {etage, ergebnis: neu|gleich|fehler} on the page, `zeichnung` {etage, hash, raeume, waende, moebel,
  geraete} or {etage, fehler} on the server. Homes gets the lists with its Hauskarte (below, Ablauf A-86).
- `bilder.go`, `web/blatt.js`, `web/raeume.js`, `web/ebenen.js`: the house's setup, in an admin's sheets (owner
  2026-12-21, „Ja, dann mach weiter.“; Homes ADR 0008: the house's setup lives here, Homes keeps switching on its
  Hauskarte and links „Im Haus einrichten“ to `?raum=<area>`, its old `?einrichten=raeume&raum=<area>` too: that
  room's sheet on its floor, for everyone). Kept beside the plan, or in `RUNDGANG_BILDER`:
  - The plan picture (the layers' sheet: „Grundriss hochladen“, „Grundriss ausrichten“, „Grundriss löschen“): `POST grundriss/<floor>` a floor's plan picture (JPEG or PNG, at most 20 MB and 60 MP; made anew,
    3072 px at most, nothing of the file kept; the page makes a JPEG first, a phone's HEIC too) →
    `grundrisse/<floor>.jpg` and `grundrisse.json {floor: {breite, hoehe, stand, passpunkte?, quelle}}`; „Grundriss
    ausrichten“ lays it by hand like Robert's map (its scale free, 0.5 mm–20 cm a pixel, Robert's map under it) and
    `POST grundriss/<floor>/lage {passpunkte}` keeps three tie points; `DELETE grundriss/<floor>`. `geraete.json` gives
    each floor's `grundriss_bild {bild, px, stand, px_zu_m?, quelle}`, the map's layer „Grundriss“ for everyone.
  - A room's sheet: behind „Raum ändern“ (seldom), `POST raum {etage, raum, anzeige, bereich}` its name and its Home
    Assistant area („-“ none) over the plan; that name (else the plan's) is the room's one name in the whole Rundgang
    (Ablauf A-93), Home Assistant's only in the choice of area (`raeume.json`; `haus.json` then gives the room `anzeige`, `bereich`, `schluessel`);
    `POST foto/<area>` a photo (2048 px, a panorama at least twice as wide 4096, a 320 px thumbnail; at most 30) →
    `raumfotos/<area>/<id>.jpg`, `DELETE foto/<area>/<id>`; `GET foto/…` serves only these; a
    room's `fotos` in `geraete.json` are these alone, each may be deleted. „Möbel erkennen“: `POST erkennen/start`,
    `GET erkennen`, `POST erkennen/wort`, the same as Homes' `/intern/erkennen` door, for the box's login (admins).
  - A thing's sheet: the placing below. The layers' sheet (`web/ebenen.js`), behind „Roberts Karten verwalten“ with
    the 3D file (seldom; the sheet's first view has the layers, aligning and the plan picture): Robert's maps the Rundgang keeps
    (`kartenablage.go`, below), those on the floor shown first, each with its picture, robot, floor and who put it
    there; a choice of floor or „keine Etage“ is saved at once, „Löschen“ asks first. A map the robot reports that lies
    on no floor (no name told one, no admin chose one or „keine Etage“), or a floor's map not laid on the plan, is one
    card at the bottom of an admin's map (never the family's, never while a sheet is open): „Robert hat eine neue Karte
    gezeichnet.“ with „Auflegen“ and „Später“ (put off on this device, the next one shows). „Auflegen“ asks a new one's
    floor first, a chip per HA floor (the same `POST karten/<vacuum>/<id>`; „Speichert …“ on the chip, the others
    disabled; a failure in its colour, the chips again), then shows that floor and lays the map by hand (above) (Ablauf
    A-84; 2026-12-21: Robert's new upstairs map, a number without a name, lay on no floor and nobody saw it).
  Every write is an admin's (403 „Das Haus einrichten dürfen nur Admins.“), logs `grundriss`, `grundriss_gelegt`,
  `grundriss_weg`, `foto`, `foto_weg`, `raum`; the page logs `verlinkt`, `raum`, `foto_hoch`, `erkennen`.
- `kartenablage.go`, `hausmodell.go`: the house model moves out of Homes (owner 2026-12-21: „is as much as possible
  moved out of Homes, not just the UI?“; Homes ADR 0008). Homes keeps the Home Assistant connection and relays what HA
  says now: `GET /intern/rundgang/sauger.json` `{sauger: [{id, name, etage (HA's floor of its area), karte (the active
  map), karten, bild {typ, stand} | null, wlan | null, wlan_karten}]}` and `GET /intern/rundgang/sauger/<vacuum>/bild` (the picture,
  `X-Karte`: the map's name, URL-escaped). Every minute the Rundgang asks and keeps, beside the plan or in
  `RUNDGANG_BILDER` (Ablauf A-72):
  - `karten/<vacuum>/<hex of the map's name>.svg|png` and `karten.json {vacuum: {map: {typ, stand, w, h, weg?}}}`: the
    active map's picture when HA drew it after the one kept; at most 20 a robot; a map the robot no longer reports is
    dropped after 14 days; one an admin deleted (`weg`) stays away until Robert draws it anew;
  - `kartenetagen.json {vacuum: {map: floor}}`: an admin's word („Ebenen“; `""` none); `kartenstand.json {vacuum: {map:
    {etage, am, fehlt}}}`: what it decided itself, Homes' rule (a name that says a floor, „EG“ ≈ Erdgeschoss, „1.OG“ ≈
    „OG“ ≈ „1. Stock“ ≈ „Obergeschoss“ ≈ `1_og`, Ablauf A-83; HA's floors from `/intern/rundgang.json` at most once an
    hour; a robot's one map, none put: its area's floor), once a map. A map Bumper's robot made new has no name, only
    its number (`496172622`): no name tells its floor, the new-map card asks for it;
  - `kartenplaetze.json {entity: {x, y, etage, karte}}`: a device's place as fractions of a map picture (what Homes
    kept before the move; live data on the box), served to Homes' Hauskarte as it is until that floor's map is laid
    (`roboterkarte.json`), then put into `platz.json` in metres by the minute's loop (`plaetzeLegen`).

  A floor's maps, the Wi-Fi from `sauger.json` on its map's floor, and their pictures come only from here (Ablauf A-73).
  `GET karten` (admins) lists them `{karten: [{sauger, sauger_name, karte, id, etage, von: admin|selbst|"", stand, px,
  fehlt, bild}]}`, `GET karten/<vacuum>/<id>` serves a picture, `POST karten/<vacuum>/<id> {etage}` puts it on a floor,
  `DELETE karten/<vacuum>/<id>` deletes it (Ablauf A-74). Homes' Hauskarte asks with its key (`HOMES_TOKEN`; 403 with
  the proxy header or `X-Forwarded-For`): `GET /intern/hauskarte.json` `{etagen: [{id, name, karten: [{sauger, karte,
  typ, stand, px, bild, lage}], plaetze: {entity: {x, y, karte}}, zeichnung}]}`, each device an admin placed as a
  fraction of the floor's laid map's picture (a place still waiting in `kartenplaetze.json` as it is there; an estimated
  one left out), and `GET /intern/hauskarte/karte/<vacuum>/<hex>` (Ablauf A-75). First come the plan's floors that are HA
  floors (by Homes' floors' id or name; when Homes does not answer, by the `ha_etage` of a floor's kept list), bottom up
  as the Rundgang's chips, also without a map, each with the chip's `name` and its kept `zeichnung` (absent while none is
  kept); then the HA floors that only have a map. The floor's laid map carries `lage` [a0 … a5]: metres = (a0·fx + a1·fy
  + a2, a3·fx + a4·fy + a5) for fx, fy the fractions of its picture as served (an SVG's viewBox), `kartenLage.bruch`, the
  same way as the places' fractions (Ablauf A-86).
  Lines `karte_bewahrt`, `karte_entschieden {warum: name|einzige}`, `karte_vergessen`, `karte_etage`, `karte_weg`,
  `plaetze_gelegt`; the page logs `karten`, `karte_etage`, `karte_weg`.
- `eigen.go`, `web/karte.js`, `web/blatt.js`: an admin places by hand (owner 2026-12-19), in the thing's or the
  device's sheet. Admin is the box's login: `Remote-Groups` naming `admins` (Authelia's header, copied by Caddy to every
  route, trusted only with the proxy secret, as Homes reads it); `geraete.json` says `darf_stellen`. „Verschieben“: one
  finger drags it, two turn it, „Fertig“ saves, „Abbrechen“ puts it back; in a thing's sheet „↺ Drehen“ „↻ Drehen“
  (15°) and „−“ „+“ for its width, depth and height (5 cm; owner 2026-12-21: „Der Schrank … sollte von mir in der Größe
  veränderbar sein“), each saved at once (`POST platz {etage, raum, ding, x, y, w, b, t, h?, umriss?}`, an admin only,
  else 403 „Möbel verschieben dürfen nur Admins.“), „Zurücksetzen“ (`{…, zuruecksetzen: true}`) gives it back.
  Kept in `RUNDGANG_PLATZ` (`/data/platz.json` beside the plan) by floor, room and the thing's name, so a new recognition
  that names it the same keeps it; applied first: an admin's place, then Robert's map, then the rules. A blob under an
  admin's thing is his, with his width, depth and height. Every thing of a furnished room moves (owner 2026-12-21: „Die
  Deckenspots kann ich nicht verschieben“): one the plan names several times by its count, `schluessel` „Deckenspot#3“
  (in the plan's order); of the recognised things, one placed several times (chairs) or nobody named is not dragged.
  Several things may be one device (`geraet`, a stereo pair: `form` `lautsprecher`, a small speaker box), each moved on
  its own, each a tap. The entities of one physical device are one symbol (owner 2026-12-21: HA lists the TV as
  media_player.tv, tv_2, wohnzimmer_tv …): the same `ha_geraet` (Homes: HA's device, its twins across integrations one),
  else, for players, the same name in a room, the room's own name left out („TV“, „TV“, „Wohnzimmer Tv“; lights and
  switches only by HA's device, two „Spot“ are two spots); the one a thing of the plan is leads and pulls the
  others with it; the list says „mit 2 weiteren Einträgen in HA“; one line `geraete_gruppen`.
  The devices too (owner 2026-12-20: „man findet nicht immer die Geräte, die man sucht. TV? Lampen überlagern sich“):
  each device of the floor is a round symbol by its kind (lamp, TV, speaker, blind, switch, sensor), laid so none covers
  another (one pushed aside keeps a thin line to its place); the search finds them by name, room and kind words
  („TV“/„Fernseher“ the players and soundbars, „Lampe“ the lights, „Ofen“ the stove, the furniture too); „Verschieben“
  in its sheet keeps its place in `platz.json` under its room and its entity
  id (`geraeteStellen` puts it into `geraete.json` as the device's `platz {x, y}`): the house model places (Homes ADR
  0008), Homes is not asked, and what it still sends as a place (`plan_px`, `geschaetzt`) is not read. A device without any place stands with the others of its
  room on rings 60 cm apart round the room's middle (`dinge.js` `auffaechern`), never on one spot; the symbols are laid
  apart on the screen by `web/geraete.js` `legen`. Labels: the chosen
  thing's always, the others' only where they fit (cut with „…“ inside the piece, a small piece's under or over it where
  nothing else is), never one over another or over a symbol.
- `einrichtung.go`: a room the plan furnishes (owner 2026-12-19: the recognised furniture was „massiv falsch und falsch
  positioniert“; with his yes the rooms were furnished by hand from his photos). A plan room with `einrichtung` draws
  exactly that: each thing where it is written, in its `form` and `farbe`, named as written; no rules, no Robert, no
  `auswahl`, none of Homes' recognised things. A recognised thing Homes linked to a device (`geraet`) gives its device to
  the einrichtung's thing of the same form (a lamp to any lamp), the one its words name („über der Badewanne“) or else
  the first; one with none is said in the log. An admin's own place still beats it for a name written once. A furnished
  room Homes does not know (the cellar, where Homes has no devices) is added to its answer, its floor too. One line
  `[rundgang] {"ereignis":"einrichtung","raum","dinge","quelle","von_hand","verbunden","nicht_verbunden","ausserhalb",
  "homes_dinge_nicht_gezeichnet"}` per room. Rooms without `einrichtung` are placed as before.
- `web/treppen.js`: the stairs as flights and landings: what one stands on at a point (`stehen`), the railings (what is
  drawn is what stops you), the treads, risers, stringers, handrails, newels and landings drawn, the flights derived
  from an outline (see „The plan's shape“). Page script, like the shapes.
- `web/export.js`: „Als 3D-Datei speichern“, behind „Roberts Karten verwalten“ in an admin's layers' sheet: the house as glTF 2.0 binary, `haus-<datum>.glb`
  (see „The 3D file“ below). Built in the page from the very scene it shows (three.js' GLTFExporter, in
  `web/three.min.js`): the shapes exist only as page script (`web/formen.js`), so a file built on the server would be a
  second copy of them that drifts; and it costs the server nothing. One line `[rundgang] {"ereignis":"export","datei",
  "bytes","etagen","raeume","dinge","geraete","waende","netze"}`.
- `auswahl.go`: before placing, what is drawn and as what. A thing only one model guessed (`vermutet`) of a kind
  a model easily sees where there is none (a TV, a monitor, a picture, decoration) is left out, and so is a
  guessed second thing of a kind the room already has (a second cupboard); what the owner confirmed in Homes or
  two models named, or an admin placed, always stays. Each kept thing gets its `form` (stuhl, tisch, sofa, schrank, regal, pflanze, …)
  and `anzahl` when its name says how many („Stühle (4 Stück)“): that many chairs stand round the table. Each
  thing left out is a `platz` line with `weg` and its reason. The owner's yes and no and his own name for a thing
  come with it (`erkennung.go`).
- `web/formen.js`: each `form` as a few primitives a person recognises at a glance (a `kamin` smaller than a chimney,
  or named „…ofen“, is a wood stove: a slim dark column, a glass window with the fire's glow, its flue up and back into
  the wall; a `tv` on a box stands on its foot), proportions from the norms
  (a seat at 46 cm under a table top at 75 cm, a backrest under a metre; a sofa's cushions, back and arms, an L
  when it is deeper than 1.3 m; a cupboard's doors and handles, a shelf's boards and books, a plant's pot and
  leaves, a radiator's ribs), calm colours by material from the household's tokens (wood, fabric, white lacquer,
  a room's `farben.moebel` for its cupboards), a soft shadow under what stands on the floor. A group (one thing
  Homes knows, placed several times) is labelled once per piece, and every piece singular („Esszimmerstuhl“).
- `web/geraete.js`: one device, one way in every view (owner 2026-12-21: „Führst du die zusammen?“): its kind and
  height (`hoeheVon`), the shape it takes from the thing of the plan it is (`formVon`, `formAusDing`), the entities
  that are one device (`geraeteGruppen`, by `ha_geraet`), its symbol (`symbolArt`), its list and search words
  (`artWort`, `suchWorte`), its labels (`kurz`, `kurzName`), its live state (`liveVon`: only what Homes relays of HA,
  above; `farbeCss`, `spielt`) and the symbol drawn from above (`symbolMalen`, `symboleLegen`, `symboleMalen`,
  `glimmen`; a lock its own). `web/dinge.js` builds the 3D meshes from it, `web/karte.js` the map's symbols, and the
  walk's small map (`web/rundgang.js` `karte`) the same symbols, small (9 canvas px) and live: a lamp that is on is
  filled with its colour, over the layers switched on (Roberts Karte, Grundriss, WLAN, drawn by
  `web/plan.js`), the arrow on top (Ablauf A-78; `window.rundgang.karte`, `kartePixel`, `karteBei` for tests).
- `web/dinge.js`: the furniture where `platz.go` put them, in their shapes (`formen.js`), the devices
  as things (a lamp glows in its colour when on, a blind open or shut, a speaker that plays), a small frame
  with the room's photo on its longest wall; what Homes only guesses (`vermutet`) or where the place is only
  estimated (`geschaetzt`) is lighter and its label says so. A device Homes linked to a thing of the photos
  (the thing's `geraet`) takes that thing's shape and place: a pendant hangs from the ceiling over the table its
  name names, a strip lamp runs under the ceiling, a TV hangs on its wall and lights up while it plays. Look at a device and tap „<Name> schalten“, or
  tap the device itself: „schaltet …“ at once, then its new state or Homes' sentence; one Homes says only opens a sheet
  (`tippen: blatt`, a blind, a lock, an oven) says its state „– auf der Karte lässt es sich bedienen.“. It asks Homes
  every 4 s.
  A thing behind a solid wall is not named (glass is seen through). The thing you look at is named in one small line on the page beside it (`#schild`, at most 70 % of the screen,
  „vermutet“ small and muted after the name), not in the picture. Hints stand at the top under the room's name
  and close with their ×; „N Geräte haben im Plan keinen Raum“ only for an admin (`darf_stellen` in the answer).
- `web/rundgang.js`: the walk (three.js, embedded: `web/three.min.js`, made by `web/three-holen.sh`;
  nothing is loaded from elsewhere). Eye height 1.65 m; walls stop you, doors let you through,
  `hohlraum` rooms are not walkable; a room's own floor (`boden_m`, a half floor) is at its height;
  `decke_abs_m` and `dachschraege` make the ceiling and its slopes; a wall named `kamin` is a block.
  A room `aussen` (a terrace, a balcony) has no ceiling and a railing a metre high where no closed room is
  beside it, glass with posts and a handrail; beyond the house's outer openings is a lawn to a hedge under a sky
  that is deeper blue above than at the horizon. A sliding door is glass, its open
  leaf the way through; a `glas` wall is glass up to the ceiling beside it. Walls, floor and ceiling wear the
  room's `farben`, with a hint of stone, brick, wood or tiles; a door with a `farbe` has its leaf, standing open
  from its `angel` towards `oeffnet_nach`; where a wall meets the floor, the ceiling or
  another wall it is a little darker, fading into the room.
  The stairs are walked (`web/treppen.js`, owner 2026-12-20: „Können wir die Treppen begehbar machen?“): tread by tread
  the eye rises (smoothly, at most 1.5 m/s, settling within 2 cm of the tread plus 1.65 m), one walks slower on the steps
  (0.84 m/s), a push roughly up or down a flight goes along it and round a winder the view turns with it, so the thumb
  only pushes forward. What stands on the stair stops you: an open side has its handrail and balusters, a landing's open
  edge and the hole in the floor above their railing a metre high, and a step down of more than 30 cm with no railing is
  an edge you do not walk off. Under a stair lower than 2 m one does not walk. Halfway up (or on a landing that says
  `zu`) you are on the other floor: the chip („1 OG · Treppe“, „1 OG · Podest“), the small map and the floor's button
  follow; a landing's door leads into a half floor's room. All floors are drawn at once, each in its band of heights (from
  its floor to the next one's, the floors' own floors just under it, walls and ceilings just over it; a half floor's own
  floor, and a wall of it no other floor has, whole), the floors cut where a stair comes up and the ceilings where one
  goes up, so from the stair one sees the floor above and below; the topmost stairwell is closed above. A door of one
  floor in a wall another floor writes beside it opens that wall too. The floor buttons switch at once.
  A door's opening is cut from its sill (the higher of what one stands on either side: a room's own floor or a stair's
  landing) to its lintel; where openings overlap along a wall (a half floor's door over a cellar door, the same wall
  written in two floors) the wall is solid only where none of them is (owner 2026-12-20: „Hier ist eine Tür halb zur Wand
  geworden“). At start the page walks every door itself, rays across its opening against everything built, every floor
  as cut to its band: one `tuer` line each (`etage`, `wand`, `s`, `unten`, `oben`, `frei`, `im_weg`).
- It tells what it does: `console.debug('[rundgang]', {t, ereignis, …})` for `start`, `raum`,
  `etage` (`grund`: `treppe` when walked, `knopf`, `start`, `setze`), `stufe` (`treppe`, `lauf`, `stufe`, `hoehe`, `etage`: each
  tread stepped on), `treppe` (onto a landing, or off the stair: `teil`, `podest`, `hoehe`, `zu`), `wand` (also `geländer` and
  `kante`), `fehler`, `geraete`, `homes`, `schalten`, `geschaltet`, `schaltfehler`, `foto`, and a `stand` line every second;
  `window.rundgang` (`position` with `flaeche`, what you stand on, and `teil`, the stair's part; `etage`, `raum`, `lauf` in
  metres, `treppen`, each stair's flights and landings as the walk has them, `sichtbar`, `setze({x, y, etage, blick,
  boden})`, `boden` choosing the tread or landing nearest that height) for tests; `start` names each stair (`von`, `nach`,
  `quelle`: `plan` or `umriss`, flights, landings, steps, railing pieces) and counts what was drawn of them
  (`treppenteile`); `start` counts
  the railings' handrails (`handlauf`) and the dark corners (`schatten`); `window.rundgangDinge.moebelListe` is
  each thing drawn (`name`, `wort` its label, `form`, `raum`, `sitz` and `oben` in metres above its floor).
- Gone with the cleanup after the move (2026-12-21; the box had moved, Homes deleted its copies): the one-time
  takeovers from Homes (`uebernahme.go`, its `bilder-alt`, `hausmodell-alt` and `erkennen-alt` doors and their
  markers; the places they brought into `kartenplaetze.json` stay, see above) and every fallback to Homes' old data: its room photos
  (`/intern/rundgang/foto/…`, `eigene_fotos`), its plan alignment (`grundriss_px`, the floor's `karte`, the plan's
  `grundriss` trace, `plan_px`), its maps (`roboterkarten`, `/intern/rundgang/karte/<floor>`) and its per-floor `wlan`.
  If Homes still sends one of these fields, it is ignored.
- `demo/haus.json`: a made-up small house in the plan's shape, for the tests; `e2e/homes-fake.js` a made-up
  Homes beside it. The real plan of a
  house never goes into this repo.
- `e2e/karte-erdgeschoss.svg`: a made-up Robert under the demo's Erdgeschoss (an L sofa, a cupboard, a coffee table, a
  block, a table's legs), written by `UPDATE=1 go test -run TestDemoKarteDatei`; the made-up Homes serves it.
- Tests: `go test ./...`; in a browser on a phone viewport: `cd e2e && npm ci && npx playwright
  install chromium && npx playwright test`. The tests wait for what the page says, never for a time:
  under `window.RUNDGANG_E2E` (set only by the e2e's init script) the page walks on the test's clock
  (`rundgang.gehen(key, seconds, until)`, steps of 1/60 s, each step's eye and tread back) and says when
  more frames are drawn (`rundgang.bilder(n)`), so a slow machine walks as far and shows the same
  picture, only later. The phone is drawn at 1 pixel per CSS pixel (SwiftShader draws on the CPU).
- Image: `ghcr.io/mdopp/rundgang`, built by CI on every push to main. Template:
  `../../templates/rundgang/` (route `<sites.host>.<domain>/rundgang/`, the family's login).

## The plan's shape (`haus.json`)

```
{"geschosse": [{"id": "erdgeschoss", "name"?: "…", "boden_m": 0, "hoehe_m": 2.6,
  "waende":  [{"id": "vorn", "a": [x, y], "b": [x, y], "dicke_m": 0.2, "glas"?: true, "farbe"?: "#…", "art"?: "stein"}],
  "tueren":  [{"an_wand": "vorn", "pos": [x, y], "breite_m": 0.9, "hoehe_m": 2.0, "oeffnet_nach"?: [dx, dy],
               "art"?: "schiebetuer", "fluegel_pos"?: [x, y], "angel"?: [x, y], "farbe"?: "#…", "glas"?: true,
               "jalousie"?: "cover.…"}],
  "fenster": [{"an_wand": "vorn", "pos": [x, y], "breite_m": 1.2, "bruestung_m": 0.9, "hoehe_m": 1.2, "jalousie"?: "cover.…"}],
  "treppen": [{"umriss": [[x, y], …], "von": "erdgeschoss", "nach": "1_og", "stufen"?: 15, "farbe"?: "#…",
               "laeufe"?: [{"linie": [[x, y], [x, y], …], "stufen": 9, "breite_m": 0.9, "von_m"?: 0, "bis_m"?: 1.65}],
               "podeste"?: [{"umriss": [[x, y], …], "hoehe_m": 1.65, "zu"?: "1_og/kind"}],
               "ausstattung"?: {"handlauf"?: "wand_links", "stufen"?: "offen, Holz auf schwarzen Wangen",
                                "stufenlicht"?: {"anzahl": 4, "wand": "rechts", "geraet"?: "light.…"}, "podest"?: "gelaender"}}],
  "dach"?:   {"neigung_grad": 38, "flaechen": [{"seite"?: "vorn", "x_von": 0, "x_bis": 8.3, "bezug_y": 1.24,
               "bezug_z_abs_m": 3.85, "steigt_nach": "+y"}, …], "first_y_m"?: 6.1, "traufe_y_m"?: -0.4},
  "raeume":  [{"name": "wohnzimmer", "umriss": [[x, y], …], "boden_m"?: 2.8, "decke_abs_m"?: 4.9,
               "begehbar"?: false, "aussen"?: true, "farben"?: {…}, "dachschraege"?: [{"von_y", "hoehe_bei_von_y_m", "bis_y",
               "hoehe_bei_bis_y_m", "gilt_fuer_x_bis"?}]}]}]}
```

A stair (`treppen`), written in each floor it joins (once is enough; the one with `laeufe` counts):

- `laeufe`, in walking order upwards: each flight's `linie`, its walking line through its middle from its first riser to
  its last (`von`, `nach` for a straight one); a bend in the line is a quarter turn of winders, their treads fanning from
  the turn's inner corner (`breite_m` the flight's width, the turn's square). `stufen` risers share the rise evenly
  between where the flight starts and where it arrives: the first from the lower floor's `boden_m`, the last to the upper
  floor's, the others from and to the landings between them (or `von_m`, `bis_m`).
- `podeste[i]` lies between `laeufe[i]` and `laeufe[i + 1]`: its outline and absolute height; `zu`: `"<floor>/<room>"`,
  the floor whose rooms its doors open to (a half floor's room off the landing); without it, the floor nearer in height.
- Without `laeufe` (the fields before them: `umriss`, `stufen`, …) the Rundgang derives them from the outline: one straight
  flight along its long side if the treads come to 20 cm or more, else two side by side with a landing across the far
  end at half height; the foot where the lower floor is walkable just outside, the top where the upper floor is. `start`
  says `quelle: umriss`.
- `farbe`: the treads' colour (wood by default); risers and stringers white, handrails wood. `steigung_m`, `auftritt_m`,
  `hinweis`: read past.
- `ausstattung` (owner's photo 2026-12-21), each field optional: `handlauf` `wand_links`/`wand_rechts` (seen walking up):
  a round oak rail on that wall, no railing there; `stufen` in words: `offen` leaves the risers out, `schwarz` makes the
  stringers black steel, `Holz` the treads dark wood; `stufenlicht {anzahl, wand, geraet}`: small lights evenly along that
  side of the first flight, 25 cm over the treads, glowing with the device and switching it on a tap; that side's open
  parts are a half-height wall with an oak cap, and so are a landing's open edges (`podest: "gelaender"` keeps a railing).

One field only for Homes' things (`web/dinge.js`), optional (a floor's `grundriss` trace of Homes' plan picture is
not read any more; a device stands where an admin or the plan's thing puts it, else in its room, `geschaetzt`):

- `raeume[].bereich`: Home Assistant's area id of that room, where its name here is not HA's (a room is
  matched by `bereich`, else by the same name, umlauts and case aside, else by a shared start of four
  letters only one of HA's rooms has). A device or furniture of a room not matched is not drawn; the page
  says how many devices have no room.

A room's own furniture, optional (`einrichtung.go`):

```
"raeume": [{"name": "essen", …,
  "einrichtung": [{"name": "Esstisch", "form": "tisch", "x": 1.75, "y": 6.75, "w": 1.5708,
                   "breite_m": 1.8, "tiefe_m": 0.9, "hoehe_m": 0.76, "ab_m"?: 0, "farbe"?: "#a0673a"}],
  "einrichtung_quelle"?: "aus den Raumfotos eingerichtet (…)"}]
```

- `x`, `y`: the middle of its footprint in the plan's metres; `w` (radians): its width runs along `(cos w, sin w)`, its
  front faces `(-sin w, cos w)` (a chair to its table, a picture into the room); `ab_m`: its lower edge above the room's
  floor (a picture, a wall cupboard, a pendant); `farbe`: its body's colour, over its kind's.
- `form`: `tisch`, `stuhl`, `sofa`, `sessel`, `couchtisch`, `schreibtisch`, `bett`, `schrank`, `regal`, `geraet`, `heizung`,
  `bild`, `spiegel`, `teppich`, `haenge`, `stehlampe`, `pflanze`, `tv`, `kamin`, `spot`, `sensor`, `waschbecken`,
  `toilette`, `dusche`, `ding`; none: by its name. A `geraet` named Backofen/Ofen or Mikrowelle is a built-in front (a
  dark glass door with its handle, a strip of controls with a display over it); thin (≤ 8 cm) and lying inside another
  thing (its tall cabinet), it is drawn on that thing's front face. `kamin`: a black box stove, a large glass door and a
  glass side window with the fire behind, a log compartment under it, its flue up and bent back into the wall (at most
  1.9 m). `spiegel` with „schrank“ in its name or deeper than 8 cm is a mirror cabinet with its light. `spot`: flush in the room's ceiling, whatever `ab_m` says; one much longer than deep (`breite_m` > 3 × `tiefe_m`)
  is a strip at `ab_m` (under a cupboard), lighting down. A `stehlampe` under 0.6 m is a floor uplighter washing the
  wall over it. `sensor`: a small box at `ab_m`.
- `geraet`?: the HA entity this thing is (owner 2026-12-20): it glows in the device's live colour, a tap switches it, it
  is the device in „Geräte“, and the device is drawn nowhere else. Several things may name one (spots on one dimmer):
  all glow, a tap on any switches the group. A lamp (`light.*`) lights like one (a spot's soft cone, an uplighter's wall);
  a `switch.*` or `media_player.*` on another thing (a washing machine on a plug) is drawn as the thing with a small
  light that says on or off. A `binary_sensor.*` on a `sensor` pulses while on; a tap says what it sees and the readings
  its `anzeige`?: `["sensor.…"]` names (as far as Homes sends them; such a reading is not drawn as a device of its own).
  A thing without `geraet` is furniture. On an admin's map a spot is a ring, a sensor a dot (the family's: a spot
  glows while its lamp is on); a device on a thing moves with it.
- A blind (`cover.*`, art `rollo`) a window's or a door's `jalousie` names hangs over each opening that names it (one
  blind may cover the glazing and the terrace door), before any other place. A blind with no place hangs over a window
  or glass door (a sliding door, `glas`, „Glas“ in its `hinweis`) of its room no blind names: the one in the plan room
  its name starts like (≥ 3 letters, „Esszimmerjalousien“ → `esszimmer…`), else the biggest, one not yet taken first;
  it is drawn down over the window when shut, up in its box when open. It is only drawn: a shut blind over a door does
  not stop the walk.
- An open plan's parts (`bereich` shared) are one room: the einrichtung of all its parts is drawn.

The roof over the top floor, optional (`web/dach.js`; owner 2026-12-21: „Oben sollte man eine Dachschräge haben, bzw.
draußen darüber ein Dach und keine Wand.“): each of `flaechen` rises at `neigung_grad` from the line y = `bezug_y` at the
absolute height `bezug_z_abs_m` towards `steigt_nach` (`+y` or `-y`), over x from `x_von` to `x_bis`, from its eave to
the ridge (`first_y_m`, else where two opposite planes meet). `traufe_y_m` is the front eave; the other planes overhang
as far (assumed). Every wall of the floor under a plane ends at the roof's underside (a gable wall is cut to the slopes,
no wall stands above the eaves); outside each plane is a slab of tiles. Over x where only one side has a plane (a dormer,
a roof terrace), that plane ends at the ridge with a vertical wall down to the floor's top and a flat roof over the
rooms behind it (assumed: plans rarely say how high). A window whose middle is above the roof there is a roof window in
the slope. The rooms' sloped ceilings inside stay their `dachschraege`. Other fields (`kniestock_m`, `decke_abs_m`, …)
are read past.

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

`haus.json` is the source of truth, and the exchange format of the future Hausmodell service (Homes ADR 0008): what is
changed is changed there. The 3D file below is made from it, for other tools, never read back.

## The 3D file (`haus-<datum>.glb`)

glTF 2.0, binary (one file: JSON chunk and buffer). Opens in Blender (File → Import → glTF 2.0), online viewers, Windows'
3D Viewer, and imports into most 3D and CAD tools.

- Metres, Y up: the plan's `x` is x, its `y` is −z, heights are y (absolute, as `boden_m`).
- Nodes, named in German: `Haus` → one per floor (`Keller`, `Erdgeschoss`, …; extras `etage`, `boden_m`) → `Raum <name>`
  (its `Boden`, `Decke` and its things; extras `etage`, `raum`, `bereich` (Home Assistant's area), `begehbar`), `Wände`
  (each `Wand <id>` or `Glas <id>` piece, the openings left out, the doors' leaves), `Treppen`, and `Geräte ohne Raum`.
- A thing is one node at its place, turned as it stands, its shape's pieces inside; extras `etage`, `raum`, `bereich`
  (Homes' room, HA's area id), `form`, `geraet` (HA's entity id, where Homes linked it), `einrichtung` (from the plan).
  A device is a node named after its thing, else itself, with `geraet` and `art`.
- Materials: flat colours (`baseColorFactor`, linear), glass transparent; no textures (the walls' stone or brick
  patterns are the page's look, not data). Not in it: the garden, the sky, shadows, labels, the photo frames.
