// The one sheet at the bottom of the map (owner 2026-12-22: „Ich möchte an einem Ort alles machen können.“; the
// approved draft fixes the interaction): only what fits the thing tapped, every action in it saying at once that it
// runs („schaltet …“, „Speichert …“, „Sucht …“) and how it ended — done, or Homes' or the server's sentence why not,
// or „Keine Antwort“ after its time.
//
// - A device: its state, the switch (a lamp, a switch, a player; an oven or a lock only here, never on the plain tap),
//   brightness and colour as Homes allows (`dimmbar`, `farbwahl`), a blind's height and „Auf“ „Stopp“ „Zu“
//   (`positionierbar`), a sensor's value; each through POST schalten with Homes' `tun` and `wert`. A Homes that sends
//   none of these: the switch alone, as before.
// - Robert (the vacuum): his state and battery, „Alles saugen“, „Zur Station“, „Seine Karte“ (the layer; an admin
//   lays it).
// - A room: its devices as rows (a tap switches the ones a tap switches, the others open their sheet), „Hier saugen“
//   when Homes says a robot can clean the room alone (the room's `hier_saugen`), „Hineingehen“ (the 3D walk), its photos; an admin also adds and deletes photos, has
//   „Möbel erkennen“ and the room's name and area (raeume.js).
// - A thing: its name and size; an admin: „Verschieben“, width, depth, height, turn, „Zurücksetzen“.
// - The search (the magnifier): devices, furniture and rooms of every floor; a hit shows its floor and its sheet.
// - The layers (the stack): „Wo Robert war“, „WLAN“ (its legend while on), „Grundriss“; an admin: laying Robert's map
//   and the plan picture, uploading and deleting it, Robert's maps → floors (ebenen.js), the 3D file last.
// - Moving and laying: „Fertig“, „Abbrechen“ (and „Spiegeln“), nothing else.
// - Robert's new map: one card at the bottom („Auflegen“, „Später“; an unknown floor asked first).
//
// Edit actions are shown to admins only (geraete.json `darf_stellen`); the server refuses them to others all the
// same (403 with a sentence). It tells what it does: '[rundgang]' lines `blatt` {art, id}, `schalten` (dinge.js),
// `suche` {wort, treffer}, `gefunden` {art, id, etage}, `ebene` {name, an}, `frage` {art, karte, etage}, `hineingehen`.

import { h, fragen, raeumeStarten } from './raeume.js';
import { ebenenStarten, neueKarten, kartenName } from './ebenen.js';
import { artWort, kurzName } from './geraete.js';
import { planName } from './plan.js';
import { wertung } from './karte.js';

const PLAN_KANTE = 3072; // px a plan picture is made in the browser before it is sent
const SCHRITT = 0.05; // m a size button changes
const DREH = Math.PI / 12; // a turn button: 15°
const MIN_MASS = 0.03, MAX_MASS = 7.5, MAX_HOEHE = 5.5; // m a thing may be sized to (the server keeps under 8 m and 6 m)
const SPAETER = 'rundgang.spaeter'; // the new maps put off on this device

// a picture made a JPEG of at most kante pixels in the browser (a phone's HEIC too, turned upright); the file as it
// is when the browser cannot
export async function alsJpeg(datei, kante) {
  if (!window.createImageBitmap) return datei;
  try {
    const bm = await createImageBitmap(datei, { imageOrientation: 'from-image' });
    const k = Math.min(1, kante / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bm.width * k)); c.height = Math.max(1, Math.round(bm.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bm, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || datei), 'image/jpeg', 0.88));
  } catch { return datei; }
}

const komma = (x, n = 2) => x.toFixed(n).replace('.', ',');

export function blattStarten({ haus, dinge, erzaehle, innen, karte, exportieren }) {
  const el = document.getElementById('blatt'), frageEl = document.getElementById('frage');
  const sucheKnopf = document.getElementById('suche'), ebenenKnopf = document.getElementById('ebenen');
  const raeume = raeumeStarten({ dinge, erzaehle, alsJpeg, foto: (hr, k, titel) => dinge.foto(hr, k, titel),
    benannt: (E, i) => { const t = el.querySelector('h2'); if (t && jetzt && jetzt.art === 'raum') t.textContent = raumTitel(E, i); } });
  const raumTitel = (E, i) => planName({ ...E.raeume[i], anzeige: (E.roh.raeume[i] || {}).anzeige || E.raeume[i].anzeige });
  const karten = ebenenStarten({ dinge, erzaehle, geaendert: () => frageNeu() });
  let jetzt = null; // what the sheet shows: {art, id, …, zeichen (its live state as drawn)}
  let laeuft = false; // a switch under way from the sheet

  const admin = () => dinge.darfStellen;
  const satzEl = () => h('p', { class: 'satz', role: 'status', 'aria-live': 'polite', 'data-satz': true });
  const sagen = (text, art = '') => { const z = el.querySelector('[data-satz]'); if (z) { z.textContent = text || ''; z.dataset.art = art; } };
  const kopf = (titel, unter, rechts = null) => h('div', { class: 'zeile' }, h('div', {}, h('h2', { text: titel }), h('p', { class: 'unter', 'data-unter': true, text: unter })), rechts);
  const knopf = (text, an, attrs = {}) => h('button', { type: 'button', text, onclick: an, ...attrs });
  function oeffnen(art, id, kinder) {
    const war = jetzt && jetzt.art === art && jetzt.id === id;
    const oben = war ? el.scrollTop : 0;
    el.replaceChildren(...kinder.filter(Boolean));
    el.hidden = false;
    el.dataset.art = art;
    el.scrollTop = oben;
    if (!war) erzaehle('blatt', { art, id });
    if (art === 'suche' || art === 'ebenen') karte.ohneWahl(); // nothing on the map is chosen meanwhile
    jetzt = { art, id };
    sucheKnopf.setAttribute('aria-expanded', String(art === 'suche'));
    ebenenKnopf.setAttribute('aria-expanded', String(art === 'ebenen'));
    frage.zeigen();
  }
  function zu() {
    el.hidden = true;
    el.replaceChildren();
    jetzt = null;
    raeume.zeigen(null, -1, null);
    sucheKnopf.setAttribute('aria-expanded', 'false');
    ebenenKnopf.setAttribute('aria-expanded', 'false');
  }

  // ---- a device ----
  const zustandVon = (d, z) => [z.wert || z.zustand || '', z.akku != null ? `Akku ${z.akku} %` : ''].filter(Boolean).join(' · ');
  const zeichenVon = (id) => JSON.stringify(karte.live(id));
  // a tap's `tun` through Homes, from the sheet: the control busy, „schaltet …“, then Homes' sentence
  async function tun(id, was, wert, ausloeser) {
    if (laeuft) return null;
    laeuft = true;
    if (ausloeser) { ausloeser.setAttribute('aria-busy', 'true'); ausloeser.disabled = true; }
    const d = karte.geraete().find((x) => x.id === id) || (dinge.geraeteListe || []).find((x) => x.id === id) || { name: id };
    sagen(`${d.name}: ${was === 'saugen' || was === 'hier_saugen' ? 'Robert fährt los …' : 'schaltet …'}`, 'laeuft');
    karte.zeichnen();
    const a = await dinge.schalten(id, was, wert);
    laeuft = false;
    if (ausloeser) { ausloeser.removeAttribute('aria-busy'); ausloeser.disabled = false; }
    neuZeigen();
    if (a) sagen(a.satz, a.ok ? 'fertig' : 'fehler');
    karte.zeichnen();
    return a;
  }
  // the sheet shows again what it shows (its thing's state moved on), keeping its last sentence
  function neuZeigen() {
    if (!jetzt) return;
    const s = el.querySelector('[data-satz]'), text = s && s.textContent, art = s && s.dataset.art;
    if (jetzt.art === 'geraet') { const d = karte.geraete().find((x) => x.id === jetzt.id); if (d) geraet(d); }
    else if (jetzt.art === 'raum') raum(karte.E, jetzt.i, true);
    if (text) sagen(text, art);
  }
  function geraet(d) {
    const z = karte.live(d.id), neu = !!z.tippen; // a Homes that says how a tap acts also understands `tun`
    if (d.art === 'sauger') return robert(d, z, neu);
    const rollo = d.art === 'rollo';
    const schalter = z.schaltbar && !(rollo && neu) ? h('button', { class: 'schalt', role: 'switch', 'aria-checked': String(!!z.an), 'aria-label': `${d.name} schalten`, 'data-schalten': true,
      onclick: (e) => tun(d.id, undefined, undefined, e.currentTarget) }, h('i')) : null;
    const teile = [kopf(d.name, [zustandVon(d, z) || (z.an ? 'an' : 'aus'), d.raumName].filter(Boolean).join(' · '), schalter)];
    if (!z.schaltbar) { // a sensor: what it sees and measures (its readings, as far as Homes sends them)
      const werte = dinge.werte(d.id);
      if (werte.length) teile.push(h('p', { 'data-werte': true, text: werte.join(' · ') }));
    }
    if (z.dimmbar) {
      const r = h('input', { type: 'range', min: 0, max: 100, step: 1, value: z.an ? (z.hell ?? 100) : 0, 'aria-label': 'Helligkeit', 'data-hell': true });
      r.addEventListener('change', () => tun(d.id, 'hell', +r.value, r));
      teile.push(h('label', { class: 'regler' }, `Helligkeit ${z.an ? `${z.hell ?? 100} %` : 'aus'}`, r));
    }
    if (Array.isArray(z.farbwahl) && z.farbwahl.length) {
      teile.push(h('div', { class: 'chips', role: 'group', 'aria-label': 'Farbe' }, ...z.farbwahl.map((f) => knopf(f.name, (e) => tun(d.id, 'farbe', f.id, e.currentTarget), { 'data-farbe': f.id }))));
    }
    if (rollo && neu) {
      if (z.positionierbar) {
        const r = h('input', { type: 'range', min: 0, max: 100, step: 1, value: z.position ?? (z.an ? 100 : 0), 'aria-label': 'Höhe', 'data-position': true });
        r.addEventListener('change', () => tun(d.id, 'position', +r.value, r));
        teile.push(h('label', { class: 'regler' }, `Offen ${z.position ?? (z.an ? 100 : 0)} %`, r));
      }
      teile.push(h('div', { class: 'tun' }, knopf('Auf', (e) => tun(d.id, 'auf', undefined, e.currentTarget), { 'data-tun': 'auf', class: 'haupt' }),
        knopf('Stopp', (e) => tun(d.id, 'stopp', undefined, e.currentTarget), { 'data-tun': 'stopp' }), knopf('Zu', (e) => tun(d.id, 'zu', undefined, e.currentTarget), { 'data-tun': 'zu' })));
    }
    const ziel = admin() && karte.zielVon({ art: 'geraet', id: d.id, m: karte.wahl && karte.wahl.id === d.id ? karte.wahl.m : null });
    if (ziel && ziel.ziehbar) teile.push(h('div', { class: 'tun' }, knopf('Verschieben', () => verschieben(), { 'data-verschieben': true }),
      ziel.vonHand ? knopf('Zurücksetzen', (e) => zuruecksetzen(ziel, e.currentTarget, () => geraet(d)), { 'data-zuruecksetzen': true }) : null));
    teile.push(satzEl());
    oeffnen('geraet', d.id, teile);
    jetzt.zeichen = zeichenVon(d.id);
  }
  function robert(d, z, neu) {
    const robertKarte = (dinge.robertsKarte || {})[karte.E.id];
    const teile = [kopf(d.name, zustandVon(d, z) || (z.an ? 'unterwegs' : 'wartet'))];
    const tunReihe = h('div', { class: 'tun' });
    if (neu) {
      tunReihe.append(knopf('Alles saugen', (e) => tun(d.id, 'saugen', undefined, e.currentTarget), { class: 'haupt', 'data-tun': 'saugen' }),
        knopf('Zur Station', (e) => tun(d.id, 'station', undefined, e.currentTarget), { 'data-tun': 'station' }));
    } else if (z.schaltbar) tunReihe.append(knopf(z.an ? 'Anhalten' : 'Saugen', (e) => tun(d.id, undefined, undefined, e.currentTarget), { class: 'haupt', 'data-schalten': true }));
    if (robertKarte || admin()) tunReihe.append(knopf('Seine Karte', () => seineKarte(), { 'data-seine-karte': true }));
    teile.push(tunReihe);
    if (neu) teile.push(h('p', { class: 'unter', text: 'Nur ein Raum? Tippe den Raum an: „Hier saugen“.' }));
    teile.push(satzEl());
    oeffnen('geraet', d.id, teile);
    jetzt.zeichen = zeichenVon(d.id);
  }
  // „Seine Karte“: the layer for everyone; an admin lays it (here, or where it is not laid yet)
  async function seineKarte() {
    if (admin()) return ausrichten();
    if (!dinge.ebenen.karte) dinge.ebene('karte', true);
    erzaehle('ebene', { name: 'karte', an: true, wie: 'robert', etage: karte.E.id });
    karte.zeichnen();
    sagen('Wo Robert war, liegt jetzt unter dem Plan. Ausschalten unter dem Stapel oben rechts.', 'fertig');
  }

  // ---- a room ----
  function raum(E, i, still = false) {
    const r = E.raeume[i], hr = dinge.raumVonPlan(E.id, i), name = raumTitel(E, i);
    const drin = karte.geraete().filter((d) => d.art !== 'sauger' && innen([d.x, d.y], r.umriss));
    const zaehlt = drin.filter((d) => ['licht', 'schalter', 'lautsprecher'].includes(d.art));
    const unter = drin.length ? (zaehlt.length ? `${zaehlt.filter((d) => karte.live(d.id).an).length} von ${zaehlt.length} an` : `${drin.length} Geräte`) : 'nichts zu schalten';
    const zeilen = drin.map((d) => {
      const z = karte.live(d.id);
      return h('button', { class: 'eintrag', type: 'button', 'data-geraet': d.id, onclick: async (e) => {
        const b = e.currentTarget, schaltet = z.tippen ? z.tippen === 'schalten' : !!z.schaltbar;
        if (!schaltet) return karte.geraetWaehlen(d, { wie: 'raum' });
        b.lastChild.textContent = 'schaltet …';
        await tun(d.id, undefined, undefined, b);
      } }, h('span', { text: kurzName(d.name, name) }), h('span', { text: z.wert || z.zustand || (z.an ? 'an' : 'aus') }));
    });
    // the robots Homes says can clean this room alone (its `hier_saugen`; a Homes of before says none)
    // a room that shares its Home Assistant area with another (Essen and Wohnen) is cleaned as that area
    const bereich = hr || dinge.homesRaeume(E.id).find((x) => x.id === (E.roh.raeume[i] || {}).bereich);
    const sauger = bereich && Array.isArray(bereich.hier_saugen) && (dinge.geraeteListe || []).find((d) => bereich.hier_saugen.includes(d.id));
    const kennt = !!sauger;
    const tunReihe = h('div', { class: 'tun' },
      kennt ? knopf('Hier saugen', (e) => tun(sauger.id, 'hier_saugen', bereich.id, e.currentTarget), { class: 'haupt', 'data-hier-saugen': true }) : null,
      knopf('Hineingehen', () => { erzaehle('hineingehen', { etage: E.id, raum: r.name }); karte.hinein(i); }, { 'data-hineingehen': true }));
    const mehr = h('div', { 'data-raum-mehr': true });
    oeffnen('raum', `${E.id}/${i}`, [kopf(name, unter), ...zeilen, tunReihe, satzEl(), mehr]);
    jetzt.i = i;
    jetzt.zeichen = drin.map((d) => zeichenVon(d.id)).join();
    if (!still) raeume.zeigen(E, i, mehr, admin());
    else { const alt = el.querySelector('[data-raum-mehr]'); if (alt && raeumeTeil) alt.replaceWith(raeumeTeil); }
    raeumeTeil = el.querySelector('[data-raum-mehr]');
  }
  let raeumeTeil = null; // the room's photos and an admin's parts, kept when only its devices' states change

  // ---- a thing ----
  function ding(m) {
    const masse = `${komma(m.b, 1)} × ${komma(m.t, 1)} m${m.h ? `, ${komma(m.h)} m hoch` : ''}`;
    const teile = [kopf(m.name, [m.raumName, masse].filter(Boolean).join(' · '))];
    if (admin()) {
      if (!m.ziehbar) teile.push(h('p', { class: 'unter', text: m.art === 'unbekannt' ? 'Hier kommt Robert nicht hin – niemand hat es benannt, es lässt sich nicht verschieben.' : `${m.name} steht mehrmals da und lässt sich nicht einzeln verschieben.` }));
      else {
        teile.push(h('div', { class: 'tun' }, knopf('Verschieben', () => verschieben(), { class: 'haupt', 'data-verschieben': true }),
          knopf('↺ Drehen', (e) => aendern(m, { w: m.w + DREH }, e.currentTarget), { 'data-drehen': '1', 'aria-label': 'Um 15 Grad nach links drehen' }),
          knopf('↻ Drehen', (e) => aendern(m, { w: m.w - DREH }, e.currentTarget), { 'data-drehen': '-1', 'aria-label': 'Um 15 Grad nach rechts drehen' })));
        if (!m.umriss) {
          const reihe = (wort, feld, max) => [h('span', { text: `${wort} ${komma(m[feld] || 0)} m` }),
            knopf('−', (e) => aendern(m, { [feld]: Math.max(MIN_MASS, (m[feld] || 0) - SCHRITT) }, e.currentTarget), { 'data-mass': `${feld}-`, 'aria-label': `${wort} 5 Zentimeter weniger` }),
            knopf('+', (e) => aendern(m, { [feld]: Math.min(max, (m[feld] || 0) + SCHRITT) }, e.currentTarget), { 'data-mass': `${feld}+`, 'aria-label': `${wort} 5 Zentimeter mehr` })];
          teile.push(h('div', { class: 'masse' }, ...reihe('Breite', 'b', MAX_MASS), ...reihe('Tiefe', 't', MAX_MASS), ...reihe('Höhe', 'h', MAX_HOEHE)));
        }
        if (m.vonHand) teile.push(h('div', { class: 'tun' }, knopf('Zurücksetzen', (e) => zuruecksetzen(m, e.currentTarget, (a) => nachDing(m, a)), { 'data-zuruecksetzen': true })));
      }
    }
    teile.push(satzEl());
    oeffnen('ding', karte.schluessel(m), teile);
  }
  // „Zurücksetzen“: the place an admin gave back to the plan, Robert's map and the rules; dann shows the sheet again
  async function zuruecksetzen(m, b, dann) {
    b.textContent = 'Setzt zurück …'; b.setAttribute('aria-busy', 'true'); b.disabled = true;
    sagen('Setzt zurück …', 'laeuft');
    const a = await karte.zuruecksetzen(m);
    dann(a);
    sagen(a.satz, a.ok ? 'fertig' : 'fehler');
  }
  async function aendern(m, p, b) {
    if (karte.modus) return;
    el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    b.setAttribute('aria-busy', 'true');
    sagen('Speichert …', 'laeuft');
    nachDing(m, await karte.aendern(m, p));
  }
  function nachDing(m, a) { // the thing as it is now, its sentence under it
    const neu = karte.liste().find((x) => karte.schluessel(x) === karte.schluessel(m));
    if (neu && karte.wahl && karte.wahl.art === 'ding') ding(neu);
    sagen(a.satz, a.ok ? 'fertig' : 'fehler');
  }

  // ---- moving: „Fertig“ / „Abbrechen“ ----
  function verschieben() {
    const m = karte.verschieben(true);
    if (!m) return;
    const fertig = knopf('Fertig', async () => {
      fertig.textContent = 'Speichert …'; fertig.setAttribute('aria-busy', 'true'); fertig.disabled = abbrechen.disabled = true;
      sagen('Speichert …', 'laeuft');
      const a = await karte.verschiebenFertig();
      if (!a.ok) { fertig.textContent = 'Fertig'; fertig.removeAttribute('aria-busy'); fertig.disabled = abbrechen.disabled = false; sagen(a.satz, 'fehler'); return; }
      zurueckZurWahl(a.satz || 'Gespeichert.', 'fertig');
    }, { class: 'haupt', 'data-fertig': true });
    const abbrechen = knopf('Abbrechen', () => { karte.verschieben(false); zurueckZurWahl('Es steht, wo es stand.'); }, { 'data-abbrechen': true });
    oeffnen('verschieben', karte.schluessel(m), [kopf(m.name, m.geraet ? 'Zieh es an seinen Platz.' : 'Zieh es an seinen Platz, mit zwei Fingern drehen.'), h('div', { class: 'tun' }, fertig, abbrechen), satzEl()]);
    karte.zeichnen();
  }
  function zurueckZurWahl(satz, art = '') { // the chosen thing's own sheet again, the sentence how it ended
    const w = karte.wahl;
    if (w && w.art === 'ding') { const m = karte.liste().find((x) => karte.schluessel(x) === w.k); if (m) ding(m); }
    else if (w && w.art === 'geraet') { const d = karte.geraete().find((x) => x.id === w.id); if (d) geraet(d); }
    sagen(satz, art);
    karte.zeichnen();
  }

  // ---- laying a picture: „Fertig“ / „Abbrechen“ / „Spiegeln“ ----
  function hand(m, satz, art = '') {
    const titel = m.art === 'karte' ? 'Roberts Karte' : 'Grundriss';
    if (jetzt && jetzt.art === 'hand' && jetzt.id === m.art && el.querySelector('[data-fertig]')) { sagen(satz, art); return; }
    const fertig = knopf('Fertig', async () => {
      fertig.textContent = 'Speichert …'; fertig.setAttribute('aria-busy', 'true'); fertig.disabled = abbrechen.disabled = spiegeln.disabled = true;
      sagen('Speichert …', 'laeuft');
      const a = await karte.handFertig();
      if (!a.ok) { fertig.textContent = 'Fertig'; fertig.removeAttribute('aria-busy'); fertig.disabled = abbrechen.disabled = spiegeln.disabled = false; sagen(a.satz, 'fehler'); return; }
      oeffnen('gelegt', m.art, [kopf(titel, a.satz), satzEl()]);
      frageNeu();
    }, { class: 'haupt', 'data-fertig': true });
    const abbrechen = knopf('Abbrechen', () => { karte.handAbbrechen(); oeffnen('gelegt', m.art, [kopf(titel, m.art === 'karte' ? 'Roberts Karte liegt wie vorher.' : 'Der Grundriss liegt wie vorher.'), satzEl()]); }, { 'data-abbrechen': true });
    const spiegeln = knopf('Spiegeln', () => karte.spiegeln(), { 'data-spiegeln': true });
    oeffnen('hand', m.art, [kopf(titel, m.art === 'karte' ? 'Schieb sie grob hin, den Rest macht sie selbst.' : 'Leg ihn so, dass seine Wände auf den Wänden liegen.'),
      h('div', { class: 'tun' }, fertig, abbrechen, spiegeln), satzEl()]);
    sagen(satz, art);
  }
  async function ausrichten() {
    sagen('Lädt Roberts Karte …', 'laeuft');
    const a = await karte.karteLegen((t) => sagen(t, 'laeuft'));
    if (!a.ok) { sagen(a.satz, 'fehler'); return; }
    hand(karte.modus, startSatz(a));
  }

  const startSatz = (a) => (a.gelegt ? 'So liegt sie jetzt. Zieh sie mit einem Finger, mit zweien drehen.'
    : a.gesucht ? 'So passt sie am besten.' : 'Sie liegt erst einmal in der Mitte des Geschosses.');

  // ---- the search: devices, furniture and rooms of every floor ----
  function alles() {
    const geraeteIds = new Set((dinge.geraeteListe || []).map((d) => d.id));
    const aus = (dinge.geraeteListe || []).map((d) => ({ art: 'geraet', name: d.name, raumName: d.raumName, typ: d.art, form: d.form, etage: d.etage, x: d }));
    for (const m of dinge.liste) if (m.name && !(m.mitGeraet && geraeteIds.has(m.mitGeraet))) aus.push({ art: 'ding', name: m.name, raumName: m.raumName, typ: m.art, form: m.form, etage: m.etage, x: m });
    for (const e of haus.etagen) e.raeume.forEach((r, i) => {
      if (r.fremd || !r.begehbar || !r.name || /^hohlraum/i.test(r.name)) return;
      const name = planName({ ...r, anzeige: (e.roh.raeume[i] || {}).anzeige || r.anzeige });
      aus.push({ art: 'raum', name, raumName: '', typ: 'raum', form: 'raum', etage: e.id, x: i });
    });
    return aus;
  }
  let suchUhr = null;
  function suche() {
    if (jetzt && jetzt.art === 'suche') return zu();
    const feld = h('input', { type: 'search', placeholder: 'Lampe, Möbel, Raum …', 'aria-label': 'Gerät, Möbel oder Raum suchen', autocomplete: 'off', 'data-suche': true });
    const treffer = h('div', { 'data-treffer': true });
    const zeigen = () => {
      const wort = feld.value.trim(), etagen = new Map(haus.etagen.map((e) => [e.id, e.name]));
      const alle = alles().map((t) => ({ t, w: wort ? wertung(wort, { name: t.name, raumName: t.raumName, art: t.typ, form: t.form }) : 0 }))
        .filter((x) => wort && x.w < Infinity).sort((a, b) => a.w - b.w || (a.t.etage === karte.E.id ? -1 : 0) - (b.t.etage === karte.E.id ? -1 : 0) || a.t.name.localeCompare(b.t.name, 'de'));
      treffer.replaceChildren(...alle.slice(0, 8).map(({ t }) => h('button', { class: 'eintrag', type: 'button', 'data-treffer-art': t.art, 'data-treffer-name': t.name, onclick: () => gefunden(t, wort) },
        h('span', { text: t.name }), h('span', { text: [t.art === 'raum' ? 'Raum' : t.art === 'geraet' ? artWort(t.x) : 'Möbel', t.raumName, etagen.get(t.etage)].filter(Boolean).join(' · ') }))));
      if (wort && !alle.length) treffer.append(h('p', { class: 'unter', text: `Nichts gefunden für „${wort}“.` }));
      clearTimeout(suchUhr);
      suchUhr = setTimeout(() => erzaehle('suche', { wort, treffer: alle.length }), 400);
    };
    feld.addEventListener('input', zeigen);
    oeffnen('suche', 'suche', [feld, treffer]);
    feld.focus();
  }
  function gefunden(t, wort) {
    erzaehle('gefunden', { art: t.art, id: t.art === 'raum' ? t.name : t.x.id || t.x.ding || t.x.name, etage: t.etage, suche: wort });
    karte.etageZeigen(t.etage);
    if (t.art === 'raum') return karte.raumWaehlen(t.x);
    if (t.art === 'geraet') { const d = karte.geraete().find((x) => x.id === t.x.id); if (d) karte.geraetWaehlen(d, { wie: 'suche' }); return; }
    const m = karte.liste().find((x) => karte.schluessel(x) === karte.schluessel(t.x));
    if (m) karte.dingWaehlen(m);
  }
  sucheKnopf.addEventListener('click', () => { if (!karte.modus) suche(); });

  // ---- the layers ----
  const datum = (t) => { const d = new Date(t); return isNaN(d) ? 'unbekannt' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  let verwaltenOffen = false;
  function ebenen() {
    const E = karte.E, k = (dinge.robertsKarte || {})[E.id], w = (dinge.wlan || {})[E.id], g = (dinge.grundrissBild || {})[E.id];
    const schalter = (name, wort, da, hinweis) => h('button', { class: 'eintrag', type: 'button', role: 'switch', 'aria-checked': String(!!dinge.ebenen[name]), 'data-ebene': name,
      onclick: () => { dinge.ebene(name, !dinge.ebenen[name]); erzaehle('ebene', { name, an: dinge.ebenen[name], da, etage: E.id }); karte.zeichnen(); ebenen(); } },
    h('span', {}, wort, da ? null : h('small', { class: 'unter', text: ` – ${hinweis}` })), h('span', { class: 'schalt', 'aria-hidden': 'true', 'aria-checked': String(!!dinge.ebenen[name]) }, h('i')));
    const teile = [h('h2', { text: 'Karte zeigt' })];
    if (k || admin() || Object.values(dinge.robertsKarte || {}).some(Boolean)) teile.push(schalter('karte', 'Wo Robert war', !!k, 'auf diesem Geschoss nicht'));
    if (dinge.wlanIrgendwo) {
      teile.push(schalter('wlan', 'WLAN', !!w, 'auf diesem Geschoss nicht gemessen'));
      if (dinge.ebenen.wlan) teile.push(h('div', { class: 'legende', 'data-legende': true }, h('span', { text: w ? `WLAN, von Robert gemessen am ${datum(w.gemessen)}:` : wlanFehlt(E.id) }),
        w ? h('ul', {}, h('li', { class: 'gut', text: 'gut' }), h('li', { class: 'mittel', text: 'mittel' }), h('li', { class: 'schwach', text: 'schwach' })) : null));
    }
    if (g && g.px_zu_m) teile.push(schalter('grundriss', 'Grundriss', true, ''));
    if (admin()) {
      const datei = h('input', { type: 'file', accept: 'image/*', hidden: true, 'data-grundriss-datei': true });
      const hoch = h('label', { class: 'knopf', 'data-grundriss-hoch': true }, g ? 'Neuen Grundriss hochladen' : 'Grundriss hochladen', datei);
      datei.addEventListener('change', () => grundrissHoch(datei, hoch));
      teile.push(h('h3', { text: 'Einrichten' }), h('div', { class: 'tun' },
        k || ((dinge.kartenGrund || {})[E.id] === 'ausrichten' || (dinge.kartenGrund || {})[E.id] === 'neu') ? knopf('Roberts Karte ausrichten', () => ausrichten(), { 'data-ausrichten': true }) : null,
        hoch, g ? knopf('Grundriss ausrichten', () => { if (karte.grundrissLegen()) hand(karte.modus, 'Zieh ihn mit einem Finger, mit zweien drehen und vergrößern.'); }, { 'data-grundriss-legen': true }) : null,
        g ? knopf('Grundriss löschen', (e) => grundrissWeg(e.currentTarget), { 'data-grundriss-weg': true }) : null), satzEl());
      // seldom: Robert's kept maps and the 3D file wait behind one button (open again while the sheet is redrawn)
      const kartenEl = h('div', { 'data-karten': true });
      const verwalten = h('div', { 'data-verwalten': true, hidden: !verwaltenOffen }, kartenEl,
        h('div', { class: 'tun' }, knopf('Als 3D-Datei speichern', (e) => exportieren(e.currentTarget, el.querySelector('[data-satz]')), { 'data-glb': true })));
      const auf = knopf('Roberts Karten verwalten', () => {
        verwaltenOffen = verwalten.hidden;
        verwalten.hidden = !verwaltenOffen;
        auf.setAttribute('aria-expanded', String(verwaltenOffen));
        erzaehle('verwalten', { auf: verwaltenOffen, etage: E.id });
        if (verwaltenOffen) karten.zeigen(E, null, kartenEl);
      }, { 'data-verwalten-auf': true, 'aria-expanded': String(verwaltenOffen) });
      teile.push(h('div', { class: 'tun' }, auf), verwalten);
      oeffnen('ebenen', 'ebenen', teile);
      if (verwaltenOffen) karten.zeigen(E, null, kartenEl);
      return;
    }
    oeffnen('ebenen', 'ebenen', teile);
  }
  function wlanFehlt(id) {
    return (dinge.wlanGrund || {})[id] === 'andere_karte' ? 'Roberts letzte WLAN-Messung ist von einer anderen Karte – auf diesem Geschoss gibt es keine.'
      : 'Auf diesem Geschoss hat Robert kein WLAN gemessen.';
  }
  async function grundrissHoch(datei, label) {
    const f = datei.files[0];
    datei.value = '';
    if (!f) return;
    label.setAttribute('aria-busy', 'true');
    sagen('Lädt den Grundriss hoch …', 'laeuft');
    const body = await alsJpeg(f, PLAN_KANTE), E = karte.E;
    const leer = { disabled: false, setAttribute() {}, removeAttribute() {}, textContent: '', tagName: 'BUTTON' };
    const zeile = document.createElement('p');
    const { ok, j } = await fragen(leer, '', zeile, `grundriss/${encodeURIComponent(E.id)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
    label.removeAttribute('aria-busy');
    erzaehle('grundriss', { gut: ok, satz: j.satz, bytes: body.size, etage: E.id });
    if (!ok) { sagen(j.satz, 'fehler'); return; }
    await dinge.holen();
    if (karte.grundrissLegen()) hand(karte.modus, `${j.satz} Leg ihn jetzt auf den Plan.`, 'fertig'); // laid at once: it is not used before
  }
  async function grundrissWeg(b) {
    if (!confirm('Den Grundriss dieses Geschosses löschen?')) return;
    const E = karte.E, zeile = document.createElement('p');
    sagen('Löscht …', 'laeuft');
    const { ok, j } = await fragen(b, 'Löscht …', zeile, `grundriss/${encodeURIComponent(E.id)}`, { method: 'DELETE' });
    erzaehle('grundriss', { gut: ok, satz: j.satz, weg: true, etage: E.id });
    if (ok) { await dinge.holen(); ebenen(); }
    sagen(j.satz, ok ? 'fertig' : 'fehler');
  }
  ebenenKnopf.addEventListener('click', () => { if (karte.modus) return; if (jetzt && jetzt.art === 'ebenen') zu(); else { verwaltenOffen = false; ebenen(); } });

  // ---- Robert's new map: one card at the bottom ----
  let kartenListe = [], geholt = 0;
  const spaeter = () => { try { return JSON.parse(localStorage.getItem(SPAETER) || '[]'); } catch { return []; } };
  async function frageNeu() { // the maps again (an admin's; at most once a minute by itself)
    if (!admin()) { kartenListe = []; frage.zeigen(); return; }
    geholt = Date.now();
    try { const r = await fetch('karten', { cache: 'no-store' }); const j = await r.json(); if (r.ok) kartenListe = j.karten || []; } catch { /* the card waits */ }
    frage.zeigen();
    frageEl.dataset.geholt = String(geholt); // the card as it is after this ask (tests wait for it)
  }
  // the one card: a map on no floor (its floor asked first), else a floor's map not laid on the plan
  function anliegen() {
    const weg = new Set(spaeter());
    // the newest first (Homes' order is no order)
    const neu = neueKarten(kartenListe).sort((a, b) => String(b.stand).localeCompare(String(a.stand)) || String(a.id).localeCompare(String(b.id)))
      .find((k) => !weg.has(`${k.sauger}/${k.id}`));
    if (neu) return { art: 'neu', k: neu, schluessel: `${neu.sauger}/${neu.id}` };
    for (const e of haus.etagen) {
      const he = dinge.homesEtage(e.id), grund = (dinge.kartenGrund || {})[e.id];
      const k = he && (grund === 'ausrichten' || grund === 'neu') && kartenListe.find((x) => x.etage === he.id);
      if (k && !weg.has(`${k.sauger}/${k.id}/${e.id}`)) return { art: 'legen', k, e, schluessel: `${k.sauger}/${k.id}/${e.id}` };
    }
    return null;
  }
  let frageGezeigt = '';
  const frage = {
    zeigen() {
      if (admin() && Date.now() - geholt > 60000) frageNeu();
      const a = !karte.modus && el.hidden && document.body.dataset.ansicht === 'karte' && anliegen();
      if (!a) { if (!frageEl.hidden) { frageEl.hidden = true; karte.zeichnen(); } frageGezeigt = ''; return; }
      if (frageGezeigt === a.schluessel && !frageEl.hidden) return;
      frageGezeigt = a.schluessel;
      erzaehle('frage', { art: a.art, karte: a.k.karte, etage: a.e ? a.e.id : null });
      const unter = a.art === 'neu' ? `${kartenName(a.k.karte)} – auf welchem Geschoss, fragt der Rundgang gleich.` : `Sie gehört zum ${a.e.name}. Leg sie auf den Plan.`;
      const auflegen = knopf('Auflegen', () => (a.art === 'neu' ? geschossFragen(a) : legen(a.e)), { class: 'haupt', 'data-auflegen': true });
      const spaet = knopf('Später', () => { try { localStorage.setItem(SPAETER, JSON.stringify([...spaeter(), a.schluessel])); } catch { /* not kept */ } erzaehle('frage', { art: 'spaeter', karte: a.k.karte }); frageGezeigt = ''; frage.zeigen(); }, { 'data-spaeter': true });
      frageEl.replaceChildren(h('b', { text: `${a.k.sauger_name || 'Robert'} hat eine neue Karte gezeichnet.` }), h('p', { class: 'unter', text: unter }), h('div', { class: 'tun' }, auflegen, spaet));
      frageEl.hidden = false;
      karte.zeichnen(); // the map makes room above it
    },
  };
  function geschossFragen(a) {
    const satz = satzEl();
    const chips = dinge.homesEtagen.map((x) => knopf(x.name || x.id, async (e) => {
      const b = e.currentTarget;
      chips.forEach((c) => { c.disabled = true; });
      b.setAttribute('aria-pressed', 'true');
      const { ok, j } = await fragen(b, 'Speichert …', satz, `karten/${encodeURIComponent(a.k.sauger)}/${encodeURIComponent(a.k.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etage: x.id }) });
      erzaehle('karte_etage', { sauger: a.k.sauger, karte: a.k.karte, etage: x.id, gut: ok, satz: j.satz, wo: 'frage' });
      chips.forEach((c) => { c.disabled = false; });
      if (!ok) { b.setAttribute('aria-pressed', 'false'); return; }
      await dinge.neu();
      await frageNeu();
      const e2 = haus.etagen.find((q) => (dinge.homesEtage(q.id) || {}).id === x.id);
      if (e2) legen(e2); else { frageEl.hidden = true; karte.zeichnen(); }
    }, { 'data-neue-etage': x.id, 'aria-pressed': 'false' }));
    frageEl.replaceChildren(h('b', { text: `Auf welchem Geschoss hat ${a.k.sauger_name || 'Robert'} sie gezeichnet?` }), h('p', { class: 'unter', text: kartenName(a.k.karte) }), h('div', { class: 'chips' }, ...chips), satz);
    erzaehle('frage', { art: 'geschoss', karte: a.k.karte });
    karte.zeichnen();
  }
  async function legen(e) {
    frageEl.hidden = true;
    karte.etageZeigen(e.id);
    oeffnen('hand', 'karte', [kopf('Roberts Karte', 'Lädt Roberts Karte …'), satzEl()]);
    sagen('Lädt Roberts Karte …', 'laeuft');
    jetzt.id = 'laden';
    const a = await karte.karteLegen((t) => sagen(t, 'laeuft'));
    if (!a.ok) { sagen(a.satz, 'fehler'); return; }
    hand(karte.modus, startSatz(a));
  }

  return {
    geraet, raum, ding, hand, zu, frage,
    schalten: (id) => tun(id, undefined, undefined, el.querySelector('[data-schalten]')),
    // every half second: the sheet follows its thing's live state (never while a control is busy or a range is held)
    takt() {
      frage.zeigen();
      if (!jetzt || laeuft || el.querySelector('[aria-busy="true"]') || (document.activeElement && document.activeElement.type === 'range')) return;
      if (jetzt.art === 'geraet' && jetzt.zeichen !== zeichenVon(jetzt.id)) neuZeigen();
      if (jetzt.art === 'raum' && karte.wahl && karte.wahl.art === 'raum') {
        const r = karte.E.raeume[jetzt.i], drin = r ? karte.geraete().filter((d) => d.art !== 'sauger' && innen([d.x, d.y], r.umriss)) : [];
        if (jetzt.zeichen !== drin.map((d) => zeichenVon(d.id)).join()) neuZeigen();
      }
    },
    get offen() { return jetzt && jetzt.art; },
  };
}
