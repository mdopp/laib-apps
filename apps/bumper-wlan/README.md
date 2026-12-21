# bumper-wlan

The robot vacuum's Wi-Fi map for Homes' Hauskarte. It runs in the `bumper` template's pod, as a client of
Bumper's MQTT (no TLS, inside the pod), and asks the robot after each clean:

1. it learns the robot from its own messages (`iot/atr/…`) or from Home Assistant's questions to it;
2. at the end of a clean (`onCleanInfo_V2` leaving `clean`/`pause`, as the T9 sends `goCharging`, or
   `reportStats`; a robot that says no state: 90 s after its last `onStats`, which the T9 sends every minute while it
   cleans), and once while nothing is stored, it sends `getCachedMapInfo`
   for the map in use, then `getMapInfo {mid, type: "st"}`; the robot answers with `onMapInfo` pieces;
3. it decodes them (`karte.py`: base64, LZMA with Ecovacs' 9-byte header) and keeps the levels gut / mittel /
   schwach as rectangles in Home Assistant's map frame (deebot-client's viewBox), one measurement per map:
   `/data/wlan/<mid>.json`, the newest of that map (a robot of several floors keeps the upstairs map's when it
   cleans downstairs; at most 20 maps, the longest unmeasured goes). The map's name rides along as `name` where the
   robot's `getCachedMapInfo` says one. A `/data/wlan.json` of before (the last measurement only) becomes its map's
   once at start (`ereignis=umgezogen`).

`GET /wlan` (bearer `WLAN_KEY`) answers the newest measurement's fields (`mid`, `gemessen`, `stufen`, `pixel`,
`werte`, as before) and beside them `karten`: every map's measurement, newest first, each with its `mid` and
`gemessen`; 404 `noch nicht gemessen` before the first map; `GET /healthz`.
Every step is one log line `bumper-wlan: ereignis=… key=value`; the values the robot sent are logged as `werte=`.

Sources: ecovacs-deebot.js `library/commands/map.js` (GetMapInfo, `wifiHeatMap` → `st`), `library/mapTemplate.js`
(the pixel values and the LZMA header), `library/ecovacsMessageDispatcher.js` (`_msgMapInfo`: the get answers only
„ok“, the pieces come as onMapInfo); deebot-client `src/map/mod.rs` and `background_image.rs` (the frame).
Not yet seen from the real T9 AIVI: whether it answers `st`, and which values it sends.

Tests: `pytest` (standard library only).
