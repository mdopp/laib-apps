// A made-up Homes for the browser tests: /intern/rundgang as the Rundgang's server asks it (homes
// internal/pages/rundgang.go), for the demo house: devices, live, the furniture of the probe.
// POST /fake/weg {"weg": true} makes it answer nothing but 503 (Homes away); /fake/stand resets it. It relays the
// robots (sauger.json, the active map's picture, its Wi-Fi), which the Rundgang keeps (kartenablage.go): the
// Erdgeschoss' plan lies on that made-up Robert's map (karte-erdgeschoss.svg, written by the Go test
// TestDemoKarteDatei; demo/haus.json's tie points): an L sofa, a cupboard, a coffee table, a block nobody named, a
// table's legs. Its answer still carries what an older Homes sent (a plan alignment, its own maps and Wi-Fi of a
// floor, a device's plan_px and geschaetzt, a room's photo ids and furniture): the Rundgang reads none of it (its things
// are its own erkennen.json, e2e/erkennen.json), and asks for no photo or map of Homes' (such a door here is 404).
const http = require('http');
const fs = require('fs');
const path = require('path');
const KARTE = fs.readFileSync(path.join(__dirname, 'karte-erdgeschoss.svg'));
// what an older Homes sent of the Erdgeschoss: its alignment of its plan photo, its maps, never read
const ALT = { grundriss_px: [800, 800], karte: { typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z', s: 1.0, w: 0, x: 0, y: 0, seite: 1, karte: 'EG' },
  roboterkarten: [{ sauger: 'vacuum.robert', karte: '4547', name: 'EG', typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z', bild_px: [160, 150] }],
  wlan: { karte: 'EG', gemessen: '2026-01-01T00:00:00Z', stufen: { schwach: [[0, 0, 160, 150]] } } };
// Robert's Wi-Fi measured on that map (bumper-wlan, relayed by Homes in sauger.json): rectangles in its viewBox, good on
// the left, weak on the right
const WLAN = { karte: 'EG', gemessen: '2026-12-19T11:23:02Z', stufen: { gut: [[0, 0, 80, 150]], mittel: [[80, 0, 50, 150]], schwach: [[130, 0, 30, 150]] } };
// and the day before on his upstairs map, 31415926, a number without a name (bumper-wlan keeps one per map, Homes relays
// every map's as wlan_karten): weak on the left, good on the right; the Rundgang kept its picture then (playwright.config.js)
const WLAN_OBEN = { karte: '31415926', gemessen: '2026-12-18T10:00:00Z', stufen: { gut: [[100, 0, 60, 150]], mittel: [], schwach: [[0, 0, 100, 150]] } };

// the robots as Homes relays them from HA (sauger.json): Robert on that map, its Wi-Fi, and his upstairs map, which no
// name puts on a floor (for the new-map card, „Auf welchem Geschoss …?“); a second robot upstairs whose one map no
// name or area puts on a floor (the card's first, and the layers' list of maps); each serves the same picture as its
// active map
const SAUGER = { sauger: [
  { id: 'vacuum.robert', name: 'Robert', etage: 'erdgeschoss', karte: 'EG', karten: ['EG', '31415926'], bild: { typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z' }, wlan: WLAN, wlan_karten: [WLAN, WLAN_OBEN] },
  { id: 'vacuum.oben', name: 'Flitzer', etage: '', karte: 'Wohnung', karten: ['Wohnung'], bild: { typ: 'image/svg+xml', stand: '2026-12-20T09:00:00Z' }, wlan: null, wlan_karten: [] },
] };

const port = Number(process.env.PORT || 18642), token = process.env.TOKEN || 'e2e-homes';

function anfang() {
  return {
    'light.stehlampe': { id: 'light.stehlampe', name: 'Stehlampe', art: 'licht', raum: 'wohnzimmer', an: false, farbe: [255, 120, 40], schaltbar: true, plan_px: [550, 500] },
    'light.kueche': { id: 'light.kueche', name: 'Küchenlicht', art: 'licht', raum: 'kueche', an: true, schaltbar: true, geschaetzt: true, moebel: 'Hängeleuchte über dem Esstisch' },
    'media_player.radio': { id: 'media_player.radio', name: 'Radio', art: 'lautsprecher', raum: 'kueche', an: false, schaltbar: true, geschaetzt: true },
    'media_player.tv': { id: 'media_player.tv', name: 'Fernseher', art: 'lautsprecher', raum: 'wohnzimmer', an: true, schaltbar: true, geschaetzt: true, moebel: 'Fernseher', ha_geraet: 'dev-tv' },
    // the same TV again, as other integrations list it (one HA device), and a soundbar listed twice by name only
    'media_player.tv_2': { id: 'media_player.tv_2', name: 'Fernseher', art: 'lautsprecher', raum: 'wohnzimmer', an: true, schaltbar: true, geschaetzt: true, ha_geraet: 'dev-tv' },
    'media_player.wohnzimmer_tv': { id: 'media_player.wohnzimmer_tv', name: 'Wohnzimmer TV', art: 'lautsprecher', raum: 'wohnzimmer', an: true, schaltbar: true, geschaetzt: true, ha_geraet: 'dev-tv' },
    'media_player.soundbar_2': { id: 'media_player.soundbar_2', name: 'Soundbar', art: 'lautsprecher', raum: 'wohnzimmer', an: false, schaltbar: true },
    'light.wandlicht': { id: 'light.wandlicht', name: 'Wohnzimmerlicht', art: 'licht', raum: 'wohnzimmer', an: false, schaltbar: true },
    'light.leselampe': { id: 'light.leselampe', name: 'Leselampe', art: 'licht', raum: 'wohnzimmer', an: false, schaltbar: true },
    'light.regal': { id: 'light.regal', name: 'Regalleuchte', art: 'licht', raum: 'wohnzimmer', an: false, schaltbar: true },
    'media_player.soundbar': { id: 'media_player.soundbar', name: 'Soundbar', art: 'lautsprecher', raum: 'wohnzimmer', an: false, schaltbar: true },
    'cover.wohnzimmer': { id: 'cover.wohnzimmer', name: 'Rollo', art: 'rollo', raum: 'wohnzimmer', an: true, schaltbar: true, plan_px: [150, 690] },
    'light.bad': { id: 'light.bad', name: 'Badlicht', art: 'licht', raum: 'bad', an: false, schaltbar: true, geschaetzt: true, moebel: 'Deckenleuchte über der Badewanne' },
    'media_player.bad': { id: 'media_player.bad', name: 'Badradio', art: 'lautsprecher', raum: 'bad', an: false, schaltbar: true, geschaetzt: true },
    // things of the plan that are devices (demo/haus.json einrichtung `geraet`): a pendant, three spots on one dimmer, a
    // colour uplighter, a mirror strip on a plug, a washing machine on a plug; a blind with no place of its own
    'media_player.bad_paar': { id: 'media_player.bad_paar', name: 'Badlautsprecher', art: 'lautsprecher', raum: 'bad', an: false, schaltbar: true },
    'light.bad_haenge': { id: 'light.bad_haenge', name: 'Hängeleuchte am Fenster', art: 'licht', raum: 'bad', an: false, schaltbar: true },
    'light.badspots': { id: 'light.badspots', name: 'Badspots', art: 'licht', raum: 'bad', an: true, farbe: [255, 214, 170], schaltbar: true },
    'light.fluter': { id: 'light.fluter', name: 'Fluter', art: 'licht', raum: 'bad', an: true, farbe: [120, 60, 255], schaltbar: true },
    'switch.spiegelleuchte': { id: 'switch.spiegelleuchte', name: 'Spiegelleuchte', art: 'schalter', raum: 'bad', an: false, schaltbar: true },
    'switch.waschmaschine': { id: 'switch.waschmaschine', name: 'Waschmaschine', art: 'schalter', raum: 'kellerflur', an: true, schaltbar: true },
    'cover.kuechenjalousie': { id: 'cover.kuechenjalousie', name: 'Küchenjalousie', art: 'rollo', raum: 'kueche', an: false, schaltbar: true },
    // a motion sensor the plan names; its temperature, as a Homes that sends readings would (a sensor's `anzeige`)
    'binary_sensor.bad_bewegung': { id: 'binary_sensor.bad_bewegung', name: 'Bewegungsmelder Bad', art: 'fenster', raum: 'bad', an: true, schaltbar: false, zustand: 'Bewegung' },
    'sensor.bad_temperatur': { id: 'sensor.bad_temperatur', name: 'Temperatur Bad', art: 'sensor', raum: 'bad', an: false, schaltbar: false, zustand: '18,5 °C' },
    // the stair's step lights (demo/haus.json treppen ausstattung) and one blind over the two glass doors upstairs (`jalousie`)
    'light.treppe': { id: 'light.treppe', name: 'Treppenlicht', art: 'licht', raum: 'wohnzimmer', an: false, farbe: [255, 200, 140], schaltbar: true },
    'cover.balkon': { id: 'cover.balkon', name: 'Balkonjalousie', art: 'rollo', raum: 'bad', an: false, schaltbar: true },
    'cover.tor': { id: 'cover.tor', name: 'Kellertor', art: 'rollo', raum: 'kellerflur', an: false, schaltbar: true, geschaetzt: true },
    // a plug Homes counts as risky to switch by accident (an oven by its name): the tap opens its sheet only
    'switch.backofen': { id: 'switch.backofen', name: 'Backofen', art: 'schalter', raum: 'kueche', an: false, schaltbar: true },
    // Robert himself, the robot that cleans the Erdgeschoss (vacuum.*, Homes' relay A1: akku)
    'lock.haustuer': { id: 'lock.haustuer', name: 'Haustür', art: 'schloss', raum: 'wohnzimmer', an: false, schaltbar: false, zustand: 'abgeschlossen' },
    'vacuum.robert': { id: 'vacuum.robert', name: 'Robert', art: 'sauger', raum: 'wohnzimmer', an: false, schaltbar: true, zustand: 'wartet an der Station', akku: 86 },
  };
}
// what a Homes with the grown relay says of a device (homes internal/pages/rundgang.go, section A1): how a tap acts
// (`tippen`), a dimmable light's brightness, the colours Homes offers, a blind's height, a sensor's value. ALT=1 in the
// environment (or POST /fake/alt {"alt": true}, until /fake/stand) answers as a Homes of before (none of these): the
// Rundgang must work with both
let ALT_HOMES = process.env.ALT === '1';
const FARBEN = [{ id: 'warm', name: 'Warmweiß', rgb: [255, 190, 120] }, { id: 'kalt', name: 'Kaltweiß', rgb: [230, 240, 255] }, { id: 'rot', name: 'Rot', rgb: [255, 40, 30] }];
const DIMMBAR = new Set(['light.stehlampe', 'light.kueche', 'light.badspots', 'light.fluter', 'light.leselampe']);
const BUNT = new Set(['light.stehlampe', 'light.fluter']);
function relay(d) {
  if (ALT_HOMES) return {};
  const x = {};
  if (d.art === 'sauger' || d.art === 'fenster' || d.art === 'sensor' || !d.schaltbar || d.art === 'rollo' || d.id === 'switch.backofen') x.tippen = 'blatt';
  else x.tippen = 'schalten';
  if (d.art === 'licht' && DIMMBAR.has(d.id)) { x.dimmbar = true; x.hell = d.an ? d._hell ?? 70 : 0; } // 0 while off
  if (BUNT.has(d.id)) { x.farben = true; x.farbwahl = FARBEN.map(({ id, name }) => ({ id, name })); }
  if (d.art === 'rollo' && d.id !== 'cover.tor') { x.positionierbar = true; x.position = d._pos ?? (d.an ? 100 : 0); }
  if (!d.schaltbar && d.zustand) x.wert = d.zustand;
  if (d.art === 'sauger') x.akku = d.akku;
  return x;
}
// a tap's `tun` (A2): each as Homes' own page does it, refused (403) or out of range (400) in a German sentence
const SAUGBAR = ['wohnzimmer', 'kueche']; // the rooms Robert can clean alone (each room's `hier_saugen`)
const TUN = new Set(['hell', 'farbe', 'auf', 'zu', 'stopp', 'position', 'saugen', 'station', 'pause', 'hier_saugen']);
function tun(d, q) {
  const w = q.wert, zahl = typeof w === 'number' && w >= 0 && w <= 100;
  if (!TUN.has(q.tun)) return [400, 'Das kann der Rundgang nicht.'];
  switch (q.tun) {
    case 'hell': if (!zahl || d.art !== 'licht') return [400, 'Dieser Wert passt hier nicht.']; d.an = w > 0; d._hell = w > 0 ? Math.round(w) : undefined; return [200];
    case 'farbe': { const f = FARBEN.find((x) => x.id === w); if (!f || !BUNT.has(d.id)) return [400, 'Dieser Wert passt hier nicht.']; d.farbe = f.rgb; d.an = true; return [200]; }
    case 'auf': case 'zu': d._pos = q.tun === 'auf' ? 100 : 0; d.an = q.tun === 'auf'; return [200];
    case 'stopp': return [200];
    case 'position': if (!zahl || d.art !== 'rollo') return [400, 'Dieser Wert passt hier nicht.']; d._pos = Math.round(w); d.an = w > 0; return [200];
    case 'saugen': d.zustand = 'saugt'; d.an = true; return [200];
    case 'station': d.zustand = 'fährt zur Station'; d.an = false; return [200];
    case 'pause': d.zustand = 'Pause'; return [200];
    case 'hier_saugen': if (typeof w !== 'string' || !SAUGBAR.includes(w)) return [400, 'Dieser Wert passt hier nicht.']; d.zustand = `saugt: ${w}`; d.an = true; return [200];
  }
  return [400, 'Das kann der Rundgang nicht.'];
}
let geraete = anfang(), weg = false;
// a device as Homes sends it; geschaetzt as an older Homes said it (without its plan_px), never read
const zustand = ({ _pos, _hell, ...d }) => ({ ...d, zustand: d.zustand ? d.zustand : d.art === 'rollo' ? (_pos > 0 && _pos < 100 ? `${_pos} % offen` : d.an ? 'offen' : 'zu') : d.art === 'lautsprecher' ? (d.an ? 'spielt' : 'Pause') : d.an ? 'an' : 'aus', geschaetzt: !d.plan_px, ...relay({ ...d, _pos, _hell }) });

function haus() {
  const alle = Object.values(geraete).map(zustand);
  const raum = (id, name, fotos, moebel) => ({ id, name, fotos, moebel, ...(ALT_HOMES ? {} : { hier_saugen: SAUGBAR.includes(id) ? ['vacuum.robert'] : [] }) });
  return { stand: new Date().toISOString(), etagen: [
    { id: 'keller', name: 'Keller', geraete: alle.filter((d) => d.raum === 'kellerflur'), raeume: [raum('kellerflur', 'Kellerflur', [], [])] },
    { id: 'erdgeschoss', name: 'Erdgeschoss', ...ALT, geraete: alle.filter((d) => ['wohnzimmer', 'kueche'].includes(d.raum)), raeume: [
      raum('wohnzimmer', 'Wohnzimmer', ['20261218-213951-91af10'], [ // a photo only Homes had: not the Rundgang's
        { name: 'Ecksofa', art: 'sofa', breite_m: 2.4, tiefe_m: 1.8, hoehe_m: 0.85, wo: 'hinten an der Wand' },
        { name: 'Couchtisch', art: 'tisch', breite_m: 1.0, tiefe_m: 0.6, hoehe_m: 0.45, wo: 'vor dem Sofa' },
        { name: 'Heizkörper', art: 'ding', breite_m: 1.2, tiefe_m: 0.1, hoehe_m: 0.5, wo: 'unter dem Fenster' },
        { name: 'Regal', art: 'regal', breite_m: 0.9, tiefe_m: 0.35, hoehe_m: 1.8, vermutet: true, wo: 'rechts im Hintergrund' },
        { name: 'Bild', art: 'ding', breite_m: 0.8, tiefe_m: 0.03, hoehe_m: 0.6, wo: 'über dem Sofa' },
        { name: 'Fernseher', art: 'fernseher', breite_m: 1.2, tiefe_m: 0.1, hoehe_m: 0.7, geraet: 'media_player.tv' },
        { name: 'TV/Media-Unit', art: 'ding', breite_m: 1.2, tiefe_m: 0.5, hoehe_m: 1.5, vermutet: true, wo: 'rechts an der Wand' }, // one model's guess
        { name: 'Wanddekoration', art: 'ding', breite_m: 0.5, tiefe_m: 0.5, hoehe_m: 0.5, vermutet: true, wo: 'über dem Sofa' },
      ]),
      raum('kueche', 'Küche', [], [{ name: 'Esstisch', art: 'tisch', breite_m: 1.4, tiefe_m: 0.8, hoehe_m: 0.75 },
        { name: 'Stühle', art: 'stuhl', breite_m: 0.45, tiefe_m: 0.45, hoehe_m: 0.9, wo: 'um den Tisch herum' },
        { name: 'Hängeleuchte über dem Esstisch', art: 'lampe', breite_m: 0.4, tiefe_m: 0.4, hoehe_m: 1.6, geraet: 'light.kueche' }, // Homes linked it (erkennen.Verbinden)
        { name: 'Kaminofen', art: 'kamin', breite_m: 0.5, tiefe_m: 0.42, hoehe_m: 1.55, wo: 'vor dem Kamin' }]), // a slim column stove
    ] },
    { id: '1_og', name: '1 OG', geraete: alle.filter((d) => d.raum === 'bad'), raeume: [ // no map here: the rules place, a group stands as often as its name says
      raum('schlafen', 'Schlafen', [], [{ name: 'Esszimmertisch', art: 'tisch', breite_m: 1.4, tiefe_m: 0.8, hoehe_m: 0.75, wo: 'Mitte' },
        { name: 'Esszimmerstühle (4 Stück)', art: 'ding', breite_m: 0.45, tiefe_m: 0.45, hoehe_m: 0.9, wo: 'um den Esszimmertisch herum' }]),
      // the plan furnishes the Bad (demo/haus.json einrichtung): what the models saw is not drawn, its links are attached
      raum('bad', 'Bad', [], [{ name: 'Deckenleuchte über der Badewanne', art: 'lampe', breite_m: 0.3, tiefe_m: 0.3, hoehe_m: 0.3, geraet: 'light.bad' },
        { name: 'Radio', art: 'ding', breite_m: 0.2, tiefe_m: 0.1, hoehe_m: 0.15, geraet: 'media_player.bad' },
        { name: 'Fernseher', art: 'fernseher', breite_m: 1.0, tiefe_m: 0.1, hoehe_m: 0.6, wo: 'an der Wand' }]),
    ] },
  ] };
}

function antwort(res, code, v, typ = 'application/json') {
  res.writeHead(code, { 'Content-Type': typ });
  res.end(typ === 'application/json' ? JSON.stringify(v) : v);
}

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const p = req.url.split('?')[0];
    if (p === '/fake/weg') { weg = JSON.parse(body || '{}').weg; return antwort(res, 200, { weg }); }
    if (p === '/fake/stand') { geraete = anfang(); weg = false; ALT_HOMES = process.env.ALT === '1'; return antwort(res, 200, {}); }
    if (p === '/fake/alt') { ALT_HOMES = !!JSON.parse(body || '{}').alt; return antwort(res, 200, { alt: ALT_HOMES }); }
    if (weg) return antwort(res, 503, { satz: 'weg' });
    if (req.headers.authorization !== 'Bearer ' + token) return antwort(res, 401, { satz: 'Nur der Rundgang fragt hier, mit seinem Schlüssel.' });
    if (req.method === 'GET' && p === '/intern/rundgang.json') return antwort(res, 200, haus());
    if (req.method === 'GET' && p === '/intern/rundgang/sauger.json') return antwort(res, 200, SAUGER);
    const bild = p.match(/^\/intern\/rundgang\/sauger\/([a-z_.]+)\/bild$/), s = bild && SAUGER.sauger.find((x) => x.id === bild[1]);
    if (req.method === 'GET' && s) { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'X-Karte': encodeURIComponent(s.karte) }); return res.end(KARTE); }
    if (req.method === 'POST' && p === '/intern/rundgang/schalten') {
      const q = JSON.parse(body || '{}'), d = geraete[q.geraet];
      if (!q.person) return antwort(res, 403, { satz: 'Der Rundgang hat nicht gesagt, wer schaltet.' });
      if (q.geraet === 'cover.tor') return antwort(res, 403, { satz: 'Tore und Türen schaltest du in Homes, dort fragt es vorher nach.' });
      if (!d) return antwort(res, 403, { satz: 'Das lässt sich im Rundgang nicht schalten.' });
      if (q.tun != null && !ALT_HOMES) {
        const [code, satz] = tun(d, q);
        console.log(JSON.stringify({ tun: q.tun, wert: q.wert, geraet: d.id, code, person: q.person }));
        if (code !== 200) return antwort(res, code, { satz });
      } else { d.an = !d.an; if (d.art === 'rollo') d._pos = d.an ? 100 : 0; }
      console.log(JSON.stringify({ geschaltet: d.id, an: d.an, person: q.person }));
      return setTimeout(() => antwort(res, 200, { satz: `${d.name}: ${zustand(d).zustand}`, geraet: zustand(d) }), 300);
    }
    if (p !== '/favicon.ico') console.log(JSON.stringify({ unbekannt: req.method + ' ' + p })); // a door the Rundgang should not ask
    antwort(res, 404, { satz: 'gibt es nicht' });
  });
}).listen(port, '127.0.0.1');
