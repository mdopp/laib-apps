// A made-up Homes for the browser tests: /intern/rundgang as the Rundgang's server asks it (homes
// internal/pages/rundgang.go), for the demo house: devices, live, the furniture of the probe, one photo.
// POST /fake/weg {"weg": true} makes it answer nothing but 503 (Homes away); /fake/stand resets it. It relays the
// robots (sauger.json, the active map's picture); its old house model's door (hausmodell-alt) has nothing (410).
// The Erdgeschoss' plan lies on a made-up Robert's map (karte-erdgeschoss.svg, written by the Go test
// TestDemoKarteDatei): an L sofa, a cupboard, a coffee table, a block nobody named, a table's legs.
const http = require('http');
const fs = require('fs');
const path = require('path');
const KARTE = fs.readFileSync(path.join(__dirname, 'karte-erdgeschoss.svg'));
// Homes' alignment of the Erdgeschoss' plan (800 × 800 px) on that map (160 × 150 px, turned a quarter)
const AUSRICHTUNG = { typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z', s: 1.0, w: Math.PI / 2, x: 150 / 160, y: 0, seite: 150 / 160, karte: 'EG' };
// Robert's Wi-Fi measured on that map (bumper-wlan, through Homes): rectangles in its viewBox, good on the left, weak on the right
const WLAN = { karte: 'EG', gemessen: '2026-12-19T11:23:02Z', stufen: { gut: [[0, 0, 80, 150]], mittel: [[80, 0, 50, 150]], schwach: [[130, 0, 30, 150]] } };
// the same map as one of the floor's maps Homes keeps (for the top view's „Vorschlag suchen“)
const ROBOTERKARTE = { sauger: 'vacuum.robert', karte: '4547', name: 'EG', typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z', bild_px: [160, 150] };

// the robots as Homes relays them from HA (sauger.json): Robert on that map, its Wi-Fi; a second robot upstairs whose
// one map no name or area puts on a floor (for „Einrichten › Ebenen“); each serves the same picture as its active map
const SAUGER = { sauger: [
  { id: 'vacuum.robert', name: 'Robert', etage: 'erdgeschoss', karte: 'EG', karten: ['EG'], bild: { typ: 'image/svg+xml', stand: '2026-12-19T09:00:00Z' }, wlan: WLAN },
  { id: 'vacuum.oben', name: 'Flitzer', etage: '', karte: 'Wohnung', karten: ['Wohnung'], bild: { typ: 'image/svg+xml', stand: '2026-12-20T09:00:00Z' }, wlan: null },
] };

const port = Number(process.env.PORT || 18642), token = process.env.TOKEN || 'e2e-homes';
const JPEG = Buffer.from('/9j/2wCEAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk8BDg4OExETJhUVJk81LTVPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT//AABEIABgAIAMBIgACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/ALipUipUipUqpWjmY05kSpUqpUipUipWbmd1OZGqVIqULUi1m2ePTbFVKkVKFqRazbO6m2f/2Q==', 'base64');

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
  };
}
let geraete = anfang(), weg = false;
const zustand = (d) => ({ ...d, zustand: d.zustand ? d.zustand : d.art === 'rollo' ? (d.an ? 'offen' : 'zu') : d.art === 'lautsprecher' ? (d.an ? 'spielt' : 'Pause') : d.an ? 'an' : 'aus', geschaetzt: !d.plan_px });

function haus() {
  const alle = Object.values(geraete).map(zustand);
  const raum = (id, name, fotos, moebel) => ({ id, name, fotos, moebel });
  return { stand: new Date().toISOString(), etagen: [
    { id: 'keller', name: 'Keller', geraete: alle.filter((d) => d.raum === 'kellerflur'), raeume: [raum('kellerflur', 'Kellerflur', [], [])] },
    { id: 'erdgeschoss', name: 'Erdgeschoss', grundriss_px: [800, 800], karte: AUSRICHTUNG, roboterkarten: [ROBOTERKARTE], wlan: WLAN, geraete: alle.filter((d) => ['wohnzimmer', 'kueche'].includes(d.raum)), raeume: [
      raum('wohnzimmer', 'Wohnzimmer', ['20261219-120000-abcdef'], [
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
    if (p === '/fake/stand') { geraete = anfang(); weg = false; return antwort(res, 200, {}); }
    if (p === '/intern/rundgang/bilder-alt.json') return antwort(res, 410, { satz: 'Homes hat keine Grundrisse und Fotos mehr.' }); // nothing to bring over (uebernahme.go)
    if (p === '/intern/rundgang/hausmodell-alt.json') return antwort(res, 410, { satz: 'Homes hat keine Karten und Plätze mehr.' }); // hausmodell.go
    if (weg) return antwort(res, 503, { satz: 'weg' });
    if (req.headers.authorization !== 'Bearer ' + token) return antwort(res, 401, { satz: 'Nur der Rundgang fragt hier, mit seinem Schlüssel.' });
    if (req.method === 'GET' && p === '/intern/rundgang.json') return antwort(res, 200, haus());
    if (req.method === 'GET' && p === '/intern/rundgang/sauger.json') return antwort(res, 200, SAUGER);
    const bild = p.match(/^\/intern\/rundgang\/sauger\/([a-z_.]+)\/bild$/), s = bild && SAUGER.sauger.find((x) => x.id === bild[1]);
    if (req.method === 'GET' && s) { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'X-Karte': encodeURIComponent(s.karte) }); return res.end(KARTE); }
    if (req.method === 'GET' && p === '/intern/rundgang/karte/erdgeschoss') return antwort(res, 200, KARTE, 'image/svg+xml');
    if (req.method === 'GET' && p.startsWith('/intern/rundgang/foto/wohnzimmer/20261219-120000-abcdef.jpg')) return antwort(res, 200, JPEG, 'image/jpeg');
    if (req.method === 'POST' && p === '/intern/rundgang/schalten') {
      const q = JSON.parse(body || '{}'), d = geraete[q.geraet];
      if (!q.person) return antwort(res, 403, { satz: 'Der Rundgang hat nicht gesagt, wer schaltet.' });
      if (q.geraet === 'cover.tor') return antwort(res, 403, { satz: 'Tore und Türen schaltest du in Homes, dort fragt es vorher nach.' });
      if (!d) return antwort(res, 403, { satz: 'Das lässt sich im Rundgang nicht schalten.' });
      d.an = !d.an;
      console.log(JSON.stringify({ geschaltet: d.id, an: d.an, person: q.person }));
      return setTimeout(() => antwort(res, 200, { satz: `${d.name}: ${zustand(d).zustand}`, geraet: zustand(d) }), 300);
    }
    antwort(res, 404, { satz: 'gibt es nicht' });
  });
}).listen(port, '127.0.0.1');
