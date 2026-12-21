// The top view (2D), for everyone (owner 2026-12-21: „Man sollte zwischen 3D und Draufsicht (2D) mit den Geräten drauf
// einfach hin und her schalten können.“): the button „2D“ at the bottom shows the floor from above with its furniture
// and its devices live (a lamp glows in its colour, a blind says open or shut, a player that plays is ringed); a tap on
// a device switches it with the same rules as in 3D (dinge.schalten: „schaltet …“ at once, then its state or Homes'
// sentence). The floors' buttons show another floor without moving you; your place and heading are the arrow, and
// „3D“ puts you back where you were. Pinch and two fingers pan (a mouse: its wheel, and dragging on empty space), „Ganzes
// Geschoss“ shows all of it again (owner 2026-12-21: „Möbel stellen: hier muss man zoomen können, sonst ist das zu
// klein.“); symbols and labels keep their size on the screen, so zooming in names more. Layers, each remembered on the
// device: „Roberts Karte“ under the plan (owner 2026-12-21: „wenn wir Karten übereinander legen, sieht man das nur beim
// Editieren statt immer“) and „WLAN“, the robot's Wi-Fi measurement (gut, mittel, schwach; nothing where it did not
// measure) with its date, laid with the same map (dinge.js draws it on the floors in 3D too).
//
// „Einrichten“ is an admin's mode of the same view (owner 2026-12-21: „Man hat mit Editieren und so weiter viele
// gleiche Darstellungen und Wege. Führst du die zusammen?“: all setup of the house here, Homes ADR 0008), with four
// tabs: „Grundriss“ (the floor's plan picture uploaded and laid by hand over the drawn plan and Robert's map, below),
// „Räume“ (a tapped room's name, HA area, photos and „Möbel erkennen“, raeume.js), „Möbel & Geräte“ (the placing
// below) and „Ebenen“ (Robert's maps the Rundgang keeps, each put on a floor or none, or deleted, ebenen.js; the
// floor's map laid, by a proposal or by hand). The layer „Grundriss“ shows a laid plan picture
// under the plan to everyone.
//
// „Möbel & Geräte“ (owner 2026-12-19: „Admins verschieben Möbel“): tap a thing to choose it,
// drag it to move it (also zoomed in), turn it at its round handle or with a second finger; its two square handles
// size it (owner 2026-12-21: „Der Schrank, genau wie andere Schränke, sollte von mir in der Größe veränderbar sein“):
// the one at its side its width, the one at its front its depth, about its middle; „− 5 cm“, „+ 5 cm“ its height. Every
// thing of the plan moves, one named several times by its count („Deckenspot#3“; owner 2026-12-21: „Die Deckenspots
// kann ich nicht verschieben“); several things may be one device (a stereo pair), each moved on its own. Letting go saves at once
// („Speichert …“, then „Gespeichert“ or the server's sentence why not); „Zurücksetzen“ gives the thing back to Robert's
// map and the rules; „Fertig“ ends the mode, back where it was started (the 3D view from its button at the top, else
// the 2D view). Only an admin sees the button (the server says `darf_stellen`, from the box's login) and only an admin's
// save is kept (eigen.go). A thing that stands several times (chairs around a table) or that nobody named
// (`Unbekanntes Möbelstück`) is not dragged: its tap says why.
//
// In „Ebenen“, with the layer „Roberts Karte“ on, an admin's „Vorschlag suchen“ asks the server to lay the map by itself (GET
// ausrichten/<floor>, a few seconds: „Sucht …“ on the button), draws the proposal instead and says how much of Robert's
// floor lies in the rooms, now and then; „Übernehmen“ keeps it (POST ausrichten/<floor>), „Verwerfen“ goes back.
//
// „Karte ausrichten“ lays it by hand (owner 2026-12-21: „Die Karte von Robert kann ich nicht manuell ausrichten … das
// würde ich hier aber erwarten.“; as Homes' Hauskarte does, homes#532): Robert's map half through over the plan, where it
// lies now (else in the floor's middle); one finger drags it, two turn it and, with „Maßstab frei“, pinch its size
// (fixed, Robert's 5 cm a pixel); „↺ 1°“, „↻ 1°“, „Spiegeln“, „− 1 %“, „+ 1 %“ about its middle; a mouse drags, shift and
// its wheel turn, the keys: arrows move 5 cm (shift 50 cm), Q and E turn, + and − size. Live under it: how much of
// Robert's floor lies in the rooms (a sample of his pixels from the server, counted as the server counts), and before.
// „Vorschlag suchen“ then searches only near the hand's pose (GET ausrichten/<floor>?von=…) and lays the map there, to
// go on by hand; „Übernehmen“ keeps the pose as three tie points, like a proposal; „Verwerfen“ goes back.
// „Grundriss ausrichten“ is the same hand for the floor's plan picture (its scale always free, 0.5 mm … 20 cm a
// pixel, Robert's map under it when there is one): „Übernehmen“ keeps it (POST grundriss/<floor>/lage). „Grundriss
// hochladen“ takes a photo or a file (made a JPEG of at most 3072 pixels in the browser, as a phone's HEIC too), then
// starts laying it.
//
// „Geräte“ (owner 2026-12-20: „man findet nicht immer die Geräte, die man sucht. TV? Lampen überlagern sich“): every
// device of the floor is a round symbol by its kind (lamp, TV/speaker, blind, switch, sensor …), never on top of
// another (a symbol pushed aside keeps a thin line to its place); the button opens a list by room with a search
// (name, room, or a kind word: „TV“ finds the players and soundbars, „Lampe“ the lights, „Ofen“ the stove); a tap
// chooses it on the plan, to drag like a thing (kept in platz.json under its room and its id, eigen.go). „noch ohne
// Platz“: it stands fanned out round its room's middle (dinge.js auffaechern) until someone puts it. Labels: the
// chosen thing's always, the others' only where they fit, cut with „…“ inside their piece, never over another.
//
// It tells what it does: '[rundgang]' lines `draufsicht` {offen, bearbeiten, einrichten, tab, etage}, `reiter` {tab},
// `grundriss` {satz, gut} (an upload), `grundriss_gelegt` {gut, satz}, `zoom` {z}, `ebene` {name, an},
// `tippen` {geraet}, `stellen` {ding, name, x, y, w, b, t, h}, `gespeichert`, `speicherfehler` {satz}, `zurueckgesetzt`, `geraete`
// {offen}, `suche` {wort, treffer}, `gefunden` {ding, geraet}, `vorschlag` {treffer, abdeckung, jetzt} or {satz},
// `uebernommen` {satz, gut, von_hand}, `hand` {an, treffer, vorher} or {satz}, `hand_gelegt` {grad, m_pro_px, x, y,
// gespiegelt, treffer, wie}; window.rundgangDraufsicht for tests.


import { grundMalen, pfeilMalen } from './plan.js';
import { raeumeStarten } from './raeume.js';
import { ebenenStarten } from './ebenen.js';
const ZEIT = 10000; // ms a save waits for its answer
const SUCHZEIT = 45000; // ms the search for a proposal may take
const GRIFF = 0.45; // m beyond a thing's end: its turning handle
const MIN_MASS = 0.03, MAX_MASS = 7.5, MAX_HOEHE = 5.5; // m a thing may be sized to (the server keeps under 8 m and 6 m)
const SYMBOL = 13; // css px: a device symbol's radius
const ROBERT = 0.05; // m a pixel of Robert's map
const MIN_S = 0.045, MAX_S = 0.055; // m a pixel a hand may give it (the server keeps no other, ausrichten.go)
const PLAN_S = [0.0005, 0.2]; // m a pixel a plan picture may have (bilder.go lageGueltig)
const PLAN_KANTE = 3072; // px a plan picture is made in the browser before it is sent

// a pose of Robert's map {w, s, tx, ty, spiegel}: a pixel (u, v) lies at s·R(w)·(u, ±v) + t, as the server's lage
export function poseAffin({ w, s, tx, ty, spiegel }) {
  const c = Math.cos(w) * s, sn = Math.sin(w) * s, f = spiegel ? -1 : 1;
  return [c, -sn * f, tx, sn, c * f, ty];
}
export function poseVon(a) {
  const det = a[0] * a[4] - a[1] * a[3];
  return { w: Math.atan2(a[3], a[0]), s: Math.sqrt(Math.abs(det)), tx: a[2], ty: a[5], spiegel: det < 0 };
}
const an = (a, [u, v]) => [a[0] * u + a[1] * v + a[2], a[3] * u + a[4] * v + a[5]];
// the pose turned by dw and sized by k about the metre point p0, then p0 moved to p1 (two fingers, a button)
export function poseUm(pose, p0, p1, dw, k, [lo, hi] = [MIN_S, MAX_S]) {
  const s = Math.max(lo, Math.min(hi, pose.s * k)), kk = s / pose.s, c = Math.cos(dw), sn = Math.sin(dw);
  const dx = pose.tx - p0[0], dy = pose.ty - p0[1];
  return { ...pose, w: pose.w + dw, s, tx: p1[0] + kk * (c * dx - sn * dy), ty: p1[1] + kk * (sn * dx + c * dy) };
}
// how much of Robert's floor (a sample of his pixels, flat [u, v, …]) the pose lays in the rooms (outlines)
export function trefferVon(pose, boden, raeume, innen) {
  const a = poseAffin(pose), kaesten = raeume.map((u) => [Math.min(...u.map((p) => p[0])), Math.min(...u.map((p) => p[1])), Math.max(...u.map((p) => p[0])), Math.max(...u.map((p) => p[1]))]);
  let drin = 0;
  for (let i = 0; i < boden.length; i += 2) {
    const p = an(a, [boden[i] + 0.5, boden[i + 1] + 0.5]);
    if (raeume.some((u, j) => p[0] >= kaesten[j][0] && p[0] <= kaesten[j][2] && p[1] >= kaesten[j][1] && p[1] <= kaesten[j][3] && innen(p, u))) drin++;
  }
  return boden.length ? drin / (boden.length / 2) : 0;
}

const HINWEIS = {
  ausrichten: 'Leg Roberts Karte unter „Ebenen“ auf das Geschoss, dann stehen die Möbel genauer.',
  neu: 'Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet werden. Tippe „Roberts Karte“ und „Vorschlag suchen“.',
  fehlt: 'Homes hat Roberts Karte dieses Geschosses gerade nicht; die Möbel stehen nach den Regeln.',
  plan: 'Roberts Karte ist da, aber der Hausplan weiß nicht, wo der Grundriss liegt. Sag es dem, der die Box betreut.',
  lesen: 'Roberts Karte ließ sich nicht lesen; die Möbel stehen nach den Regeln.',
};

// the words that find a thing by its kind (the search's „TV“, „Lampe“, „Ofen“); a player is the TV, there is no other
const WOERTER = {
  licht: ['lampe', 'licht', 'leuchte'], lautsprecher: ['tv', 'fernseher', 'fernsehen', 'soundbar', 'lautsprecher', 'musik', 'radio', 'box'],
  rollo: ['rollo', 'rollladen', 'rolladen', 'jalousie'], schalter: ['schalter', 'steckdose'], fenster: ['fenster', 'sensor', 'kontakt'],
  heizung: ['heizung', 'thermostat'], sauger: ['sauger', 'staubsauger', 'roboter'],
  kamin: ['ofen', 'kamin', 'kaminofen', 'feuer'], tv: ['tv', 'fernseher', 'fernsehen', 'bildschirm'], haenge: ['lampe', 'leuchte', 'licht'],
  stehlampe: ['lampe', 'leuchte', 'licht'], sofa: ['sofa', 'couch'], bett: ['bett'], schrank: ['schrank'], regal: ['regal'], tisch: ['tisch'],
};
const ART_WORT = { licht: 'Lampe', lautsprecher: 'Lautsprecher', rollo: 'Rollo', schalter: 'Schalter', fenster: 'Sensor', heizung: 'Heizung', sauger: 'Sauger' };

export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}

// wertung: how well a thing answers the search, lower is better, Infinity none: every word of it names the thing's
// kind („Lampen“ → lampe, „TV“ → a player; 0), starts a word of its name or its room (1) or is inside them (2, the
// „Backofen“ of a cupboard's name comes after the stove)
export function wertung(suche, { name, raumName, art, form }) {
  const ws = norm(suche).split(/[^a-z0-9]+/).filter(Boolean), worte = [...(WOERTER[art] || []), ...(WOERTER[form] || [])];
  const teile = `${norm(name)} ${norm(raumName)}`.split(/[^a-z0-9]+/).filter(Boolean), text = teile.join(' ');
  return ws.reduce((schlecht, w) => Math.max(schlecht, worte.some((k) => k.startsWith(w) || (w.length > 3 && w.startsWith(k))) ? 0
    : teile.some((t) => t.startsWith(w)) ? 1 : text.includes(w) ? 2 : Infinity), 0);
}

// kurzName: a label's words, short: no brackets, no „über dem Esstisch“ after the thing („Hängeleuchte“)
export function kurzName(name, raum = '') {
  const n = String(name || '').replace(/\s*\([^)]*\)?/g, '').trim();
  let k = n.replace(/\s+(links|rechts|vorn|vorne|hinten|über|unter|vor|hinter|neben|an|am|im|in|auf|mit|beim|zum|zur)\s.*$/i, '') || n;
  // in its own room the room's name before it says nothing: „Wohnzimmerwandlicht“ in the Wohnzimmer is the „Wandlicht“,
  // „Küchenlicht“ in the Küche the „Licht“; only before a word that names a thing („Badewannenlicht“ stays)
  const r = String(raum || '').trim().toLowerCase(), rest = k.toLowerCase().startsWith(r) && r ? k.slice(r.length).replace(/^(en|es|n|s)(?=[a-zäöü])/i, '').trim() : '';
  if (rest && KOPF.some((w) => norm(rest).startsWith(w))) k = rest.replace(/^./, (c) => c.toUpperCase());
  return k;
}
const KOPF = ['licht', 'lampe', 'leuchte', 'wand', 'decke', 'tisch', 'steh', 'lese', 'spot', 'strahler', 'lautsprecher', 'radio', 'box', 'rollo',
  'schalter', 'steckdose', 'fernseh', 'tv', 'soundbar', 'heizung', 'thermostat', 'fenster', 'sensor', 'tuer', 'pendel', 'haenge', 'regal']

// passend: text cut with „…“ to fit breite pixels (messen: a text's width); '' when not even three letters fit
export function passend(text, breite, messen) {
  if (messen(text) <= breite) return text;
  for (let n = text.length - 1; n >= 3; n--) { const t = text.slice(0, n).trimEnd() + '…'; if (messen(t) <= breite) return t; }
  return '';
}

// legen: the symbols' places on the screen, none on another (centres at least 2r + luft apart): each where its thing
// is, else the nearest free spot on rings round it, in the order given (the chosen first)
export function legen(punkte, r, luft = 3) {
  const out = [], frei = (p) => out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= 2 * r + luft);
  for (const p of punkte) {
    let gut = frei(p) ? p : null;
    for (let ring = 1; !gut && ring < 30; ring++) {
      const n = 8 * ring;
      for (let i = 0; i < n && !gut; i++) {
        const a = (2 * Math.PI * i) / n, q = [p[0] + Math.cos(a) * ring * (2 * r + luft), p[1] + Math.sin(a) * ring * (2 * r + luft)];
        if (frei(q)) gut = q;
      }
    }
    out.push(gut || p);
  }
  return out;
}

// symbolArt: which symbol a device wears
export function symbolArt(d) {
  if (d.art === 'lautsprecher') return d.form === 'tv' || /tv|fernseh|soundbar|beam/i.test(`${d.name} ${d.moebel || ''}`) ? 'tv' : 'lautsprecher';
  return { licht: 'licht', rollo: 'rollo', schalter: 'schalter', heizung: 'heizung', sauger: 'sauger' }[d.art] || 'sensor';
}

export function draufsichtStarten({ haus, ich, dinge, erzaehle, innen, knoepfeZeigen = () => {} }) {
  const knopf = document.getElementById('stellen'), feld = document.getElementById('draufsicht'), ansicht = document.getElementById('ansicht');
  const leinwand = feld.querySelector('canvas'), cx = leinwand.getContext('2d');
  const status = feld.querySelector('[role=status]'), titel = feld.querySelector('h2'), hinweis = feld.querySelector('[data-hinweis]');
  const zurueck = feld.querySelector('[data-zurueck]'), fertig = feld.querySelector('[data-fertig]');
  const ebeneKnopf = feld.querySelector('[data-ebene]'), wlanKnopf = feld.querySelector('[data-wlan]'), legende = feld.querySelector('[data-legende]');
  const ganzKnopf = feld.querySelector('[data-ganz]'), bearbeitenKnopf = feld.querySelector('[data-bearbeiten]');
  const suchen = feld.querySelector('[data-suchen]'), uebernehmen = feld.querySelector('[data-uebernehmen]'), verwerfen = feld.querySelector('[data-verwerfen]');
  const handKnopf = feld.querySelector('[data-hand]'), handFeld = feld.querySelector('[data-hand-feld]'), festKnopf = feld.querySelector('[data-fest]');
  const spiegelnKnopf = feld.querySelector('[data-spiegeln]'), drehKnoepfe = feld.querySelectorAll('[data-drehen]'), groessenKnoepfe = feld.querySelectorAll('[data-groesser]');
  // laying a picture by hand: {art ('karte': Robert's map, 'grundriss': the floor's plan picture), pose, vorher (the
  // pose it started from), b (the picture), px [w, h], boden, mitte (its floor's middle, pixels), karte (Homes' map),
  // jetzt (the share in the rooms it started with), fest (the scale fixed), grenzen (its scale's bounds)}
  let hand = null;
  const reiter = feld.querySelectorAll('[data-tab]'), grundrissEbene = feld.querySelector('[data-grundriss-ebene]');
  const grundrissDatei = feld.querySelector('[data-grundriss-datei]'), grundrissHoch = feld.querySelector('[data-grundriss-hoch]');
  const grundrissLegenKnopf = feld.querySelector('[data-grundriss-legen]'), grundrissWeg = feld.querySelector('[data-grundriss-weg]');
  let einrichten = false, tab = 'moebel', raumGewaehlt = -1; // the mode, its tab, the room chosen in „Räume“ (its index)
  const raeume = raeumeStarten({ feld, dinge, erzaehle, alsJpeg });
  const karten = ebenenStarten({ feld, dinge, erzaehle }); // „Ebenen“: Robert's maps and their floors
  const geraeteKnopf = feld.querySelector('[data-geraete]'), geraeteFeld = feld.querySelector('[data-geraete-feld]');
  const sucheEl = feld.querySelector('[data-suche]'), listeEl = feld.querySelector('[data-geraete-liste]');
  const masseFeld = feld.querySelector('[data-masse]'), hoeheWert = feld.querySelector('[data-hoehe-wert]'), hoeheKnoepfe = feld.querySelectorAll('[data-hoehe]');
  let geraeteAn = false, symbole = [], etiketten = []; // the list open; the symbols and labels as last drawn (screen px)
  let vorschlag = null; // the server's proposal {px_zu_m, vorschlag, karte_bild, …}
  const bilder = new Map(); // address → a loaded picture
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  let gewaehlt = null, lokal = new Map(), speichert = false, offen = false, bearbeiten = false, vonDrei = false;
  let E = ich.e; // the floor shown: the floor's buttons change it, never where you stand
  const sicht = { z: 1, tx: 0, ty: 0 }; // zoom and pan over the whole floor (canvas px)
  const zeiger = new Map(); // pointerId → {x, y}
  let zug = null; // {art: 'ziehen'|'drehen'|'zwei'|'schieben'|'kneifen', …}

  const schluessel = (m) => m.k || `${m.etage}/${m.raum}/${m.name}`;
  const liste = () => dinge.liste.filter((m) => m.etage === E.id).map((m) => ({ ...m, ...(lokal.get(schluessel(m)) || {}) }));
  // the floor's devices, each as a thing of the top view (key g:<id>, dragged like one, saved under its id)
  const geraete = () => (dinge.geraeteListe || []).filter((d) => d.etage === E.id)
    .map((d) => ({ ...d, geraet: true, ding: d.id, ziehbar: !d.amDing, k: 'g:' + d.id, w: 0, ...(lokal.get('g:' + d.id) || {}) }));
  const sage = (text, art = '') => { status.textContent = text; status.dataset.art = art; };

  // ---- the picture: metres ↔ the canvas, the floor fitted, then zoomed and panned ----
  let mass = null;
  function rahmen() {
    const r = leinwand.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    leinwand.width = Math.round(r.width * dpr); leinwand.height = Math.round(r.height * dpr);
    const pts = [...E.raeume.flatMap((x) => x.umriss), ...E.waende.flatMap((w) => [w.a, w.b])];
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
    const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
    const rand = 16 * dpr, s0 = Math.min((leinwand.width - 2 * rand) / (x1 - x0), (leinwand.height - 2 * rand) / (y1 - y0));
    const ox = (leinwand.width - (x1 - x0) * s0) / 2, oy = (leinwand.height - (y1 - y0) * s0) / 2;
    // X = s x + bx, Y = -s y + by (canvas px): fitted (s0, ox, oy), then sicht's zoom z and pan (tx, ty)
    const s = s0 * sicht.z, bx = (ox - x0 * s0) * sicht.z + sicht.tx, by = (leinwand.height - oy + y0 * s0) * sicht.z + sicht.ty;
    mass = { s, s0, dpr, rect: r, bx, by,
      px: ([x, y]) => [s * x + bx, -s * y + by],
      m: (sx, sy) => [((sx - r.left) * dpr - bx) / s, (by - (sy - r.top) * dpr) / s] };
  }
  // zoom by f round the canvas point q (px), within 1 … 10 times the whole floor
  function zoomen(f, q) {
    const z = Math.max(1, Math.min(10, sicht.z * f)), k = z / sicht.z;
    // a canvas point P = z·B + t stays under q: t' = q − (q − t)·k
    sicht.tx = q[0] - (q[0] - sicht.tx) * k;
    sicht.ty = q[1] - (q[1] - sicht.ty) * k;
    sicht.z = z;
    if (z === 1) { sicht.tx = sicht.ty = 0; }
    ganzKnopf.hidden = z === 1;
  }
  function ganz() {
    Object.assign(sicht, { z: 1, tx: 0, ty: 0 });
    ganzKnopf.hidden = true;
    erzaehle('zoom', { z: 1, etage: E.id });
    zeichnen();
  }
  const ecken = (m) => {
    if (m.umriss && !lokal.has(schluessel(m))) return m.umriss;
    const u = [Math.cos(m.w), Math.sin(m.w)], n = [-u[1], u[0]];
    if (m.umriss) { // an L moved: its outline turned and moved with it
      const o = dinge.liste.find((x) => schluessel(x) === schluessel(m)), dw = m.w - o.w, c = Math.cos(dw), sn = Math.sin(dw);
      return o.umriss.map(([x, y]) => { const dx = x - o.x, dy = y - o.y; return [m.x + c * dx - sn * dy, m.y + sn * dx + c * dy]; });
    }
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [m.x + (a * u[0] * m.b) / 2 + (b * n[0] * m.t) / 2, m.y + (a * u[1] * m.b) / 2 + (b * n[1] * m.t) / 2]);
  };
  const griff = (m) => [m.x + Math.cos(m.w) * (m.b / 2 + GRIFF), m.y + Math.sin(m.w) * (m.b / 2 + GRIFF)];
  // its size handles: its width at its far side (opposite the turning handle), its depth at its front (−sin w, cos w)
  // (a small thing's a thumb away from its middle, so a finger on it still drags it)
  const massGriffe = (m) => {
    const min = mass ? (30 * mass.dpr) / mass.s : 0, b = Math.max(m.b / 2, min), t = Math.max(m.t / 2, min);
    return { b: [m.x - Math.cos(m.w) * b, m.y - Math.sin(m.w) * b], t: [m.x - Math.sin(m.w) * t, m.y + Math.cos(m.w) * t] };
  };
  const sizebar = (m) => bearbeiten && m && m.ziehbar && !m.geraet && !m.umriss;
  // a device's live state (dinge.js): on, its colour, its words; a lamp's colour as css
  const live = (id) => (dinge.zustand && dinge.zustand(id)) || {};
  const farbeCss = (z) => (z.farbe ? `rgb(${z.farbe.join(',')})` : tok('--warn'));

  function zeichnen() {
    if (!offen) return;
    rahmen();
    const { px, s, dpr } = mass;
    cx.clearRect(0, 0, leinwand.width, leinwand.height);
    // the layers: Robert's map under the plan (laid by hand: over it, half through), the Wi-Fi over the rooms
    const unter = hand ? hand.art === 'grundriss' && roberts() : dinge.ebenen.karte && roberts();
    if (unter) karteMalen(unter);
    const gb = !hand && (dinge.ebenen.grundriss || (einrichten && tab === 'grundriss')) && grundrissBild();
    if (gb) karteMalen(gb, 0.6);
    const pfad = grundMalen(cx, E, { px, s, d: dpr, tok, alpha: unter || gb ? 0.45 : 1, wand: hand ? '--ink' : '--muted' }); // the plan over the layers, so both are seen
    if (hand) return handMalen();
    if (einrichten && tab === 'raeume' && E.raeume[raumGewaehlt]) { // the room chosen in „Räume“
      pfad(E.raeume[raumGewaehlt].umriss);
      cx.fillStyle = tok('--accent-soft'); cx.fill();
      cx.lineWidth = 3 * dpr; cx.strokeStyle = tok('--accent'); cx.stroke();
    }
    if (dinge.ebenen.wlan) wlanMalen();
    const ms = liste().sort((a, b) => b.b * b.t - a.b * a.t); // the small ones on top
    for (const m of ms) {
      const sel = gewaehlt && schluessel(m) === gewaehlt, z = m.mitGeraet ? live(m.mitGeraet) : {};
      if (m.form === 'sensor') { // a sensor: a dot
        const [x, y] = px([m.x, m.y]);
        cx.beginPath(); cx.arc(x, y, 4 * dpr, 0, 2 * Math.PI); cx.fillStyle = sel ? tok('--accent') : z.an ? tok('--warn') : tok('--muted'); cx.fill();
        continue;
      }
      if (m.form === 'spot' && m.b <= 3 * m.t) { // a spot in the ceiling: a small ring, glowing when its lamp is on
        const [x, y] = px([m.x, m.y]), r = Math.max(4 * dpr, (m.b / 2) * s);
        if (z.an) glimmen(x, y, r * 2.4, farbeCss(z));
        cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI);
        if (z.an) { cx.fillStyle = farbeCss(z); cx.fill(); }
        cx.lineWidth = (sel ? 3 : 1.5) * dpr; cx.strokeStyle = sel ? tok('--accent') : tok('--muted'); cx.stroke();
        continue;
      }
      if (z.an && m.mitGeraet) { const [x, y] = px([m.x, m.y]); glimmen(x, y, Math.max(18 * dpr, (Math.max(m.b, m.t) / 2) * s * 1.6), farbeCss(z)); }
      pfad(ecken(m));
      cx.fillStyle = sel ? tok('--accent-soft') : m.ziehbar && bearbeiten ? tok('--panel') : tok('--line');
      cx.fill();
      cx.lineWidth = (sel ? 3 : 1) * dpr;
      cx.setLineDash(m.ziehbar || !bearbeiten ? [] : [4 * dpr, 3 * dpr]);
      cx.strokeStyle = sel ? tok('--accent') : m.vonHand && bearbeiten ? tok('--warn') : tok('--muted');
      cx.stroke();
      cx.setLineDash([]);
      if (sel && m.ziehbar && bearbeiten) {
        const [gx, gy] = px(griff(m)), [x, y] = px([m.x, m.y]);
        cx.strokeStyle = tok('--accent'); cx.lineWidth = 2 * dpr;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(gx, gy); cx.stroke();
        cx.beginPath(); cx.arc(gx, gy, 11 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent'); cx.fill();
        if (sizebar(m)) for (const p of Object.values(massGriffe(m))) {
          const [qx, qy] = px(p), a = 9 * dpr;
          cx.fillStyle = tok('--panel'); cx.strokeStyle = tok('--accent'); cx.lineWidth = 2.5 * dpr;
          cx.fillRect(qx - a, qy - a, 2 * a, 2 * a); cx.strokeRect(qx - a, qy - a, 2 * a, 2 * a);
        }
      }
    }
    // the devices: one symbol each, the chosen one first so it stays where it is; none on another
    const R = SYMBOL * dpr, gs = geraete().sort((a, b) => (b.k === gewaehlt) - (a.k === gewaehlt));
    const lagen = legen(gs.map((d) => px([d.x, d.y])), R);
    symbole = gs.map((d, i) => ({ d, x: lagen[i][0], y: lagen[i][1], echt: px([d.x, d.y]) }));
    for (const { d, x, y, echt } of symbole) {
      if (Math.hypot(x - echt[0], y - echt[1]) > 1) { // pushed aside: a thin line to where it stands
        cx.strokeStyle = tok('--muted'); cx.lineWidth = dpr;
        cx.beginPath(); cx.moveTo(...echt); cx.lineTo(x, y); cx.stroke();
        cx.beginPath(); cx.arc(echt[0], echt[1], 2 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--muted'); cx.fill();
      }
      symbolMalen(d, x, y, R, d.k === gewaehlt, live(d.id));
    }
    etikettenMalen(ms);
    ichMalen();
  }

  // laying the map by hand: over the plan (grundMalen), Robert's map half through, his floor's middle marked
  function handMalen() {
    const { px, dpr } = mass;
    if (hand.b && hand.b.complete && hand.b.naturalWidth) {
      cx.save();
      cx.globalAlpha = 0.55;
      cx.imageSmoothingEnabled = hand.art === 'grundriss';
      aufBild(poseAffin(hand.pose));
      cx.drawImage(hand.b, 0, 0);
      cx.restore();
    }
    const [x, y] = px(an(poseAffin(hand.pose), hand.mitte));
    cx.strokeStyle = tok('--accent'); cx.lineWidth = 2 * dpr;
    cx.beginPath(); cx.moveTo(x - 8 * dpr, y); cx.lineTo(x + 8 * dpr, y); cx.moveTo(x, y - 8 * dpr); cx.lineTo(x, y + 8 * dpr); cx.stroke();
  }

  // a lamp's light round it in its colour, fading out
  function glimmen(x, y, r, farbe) {
    const g = cx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, farbe);
    g.addColorStop(1, 'transparent');
    cx.globalAlpha = 0.55;
    cx.fillStyle = g;
    cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI); cx.fill();
    cx.globalAlpha = 1;
  }

  // where you stand and look: the arrow, on your floor only
  function ichMalen() {
    if (ich.e === E) pfeilMalen(cx, mass.px([ich.x, ich.y]), ich.blick, 16 * mass.dpr, tok, '--panel');
  }

  // a device's symbol: a round badge, the kind drawn inside (a bulb, a screen, a speaker, a blind's slats …); live: a
  // lamp that is on glows and is filled in its colour, a blind shut has its slats down, a player that plays is ringed
  function symbolMalen(d, x, y, R, sel, z = {}) {
    const { dpr } = mass, art = symbolArt(d), licht = art === 'licht' && z.an;
    if (licht) glimmen(x, y, R * 2.6, farbeCss(z));
    if (sel) { cx.beginPath(); cx.arc(x, y, R + 5 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent-soft'); cx.fill(); }
    cx.beginPath(); cx.arc(x, y, R, 0, 2 * Math.PI);
    cx.fillStyle = sel ? tok('--accent') : licht ? farbeCss(z) : tok('--panel'); cx.fill();
    cx.setLineDash(d.ohnePlatz && !sel ? [3 * dpr, 2 * dpr] : []);
    const spielt = (art === 'tv' || art === 'lautsprecher') && z.an;
    cx.lineWidth = (spielt ? 3 : 1.5) * dpr; cx.strokeStyle = sel ? tok('--accent') : spielt ? tok('--ok') : d.vonHand && bearbeiten ? tok('--warn') : tok('--muted'); cx.stroke();
    cx.setLineDash([]);
    const ink = sel ? tok('--accent-ink') : tok('--ink'), u = R / 13;
    cx.strokeStyle = cx.fillStyle = ink; cx.lineWidth = 1.6 * u;
    const linie = (...p) => { cx.beginPath(); cx.moveTo(x + p[0] * u, y + p[1] * u); for (let i = 2; i < p.length; i += 2) cx.lineTo(x + p[i] * u, y + p[i + 1] * u); cx.stroke(); };
    const kreis = (a, b, r, voll) => { cx.beginPath(); cx.arc(x + a * u, y + b * u, r * u, 0, 2 * Math.PI); voll ? cx.fill() : cx.stroke(); };
    if (art === 'licht') { kreis(0, -2, 5, false); linie(-2.5, 4, 2.5, 4); linie(-2, 6.5, 2, 6.5); }
    else if (art === 'tv') { cx.strokeRect(x - 7 * u, y - 5 * u, 14 * u, 9 * u); linie(-3, 7, 3, 7); }
    else if (art === 'lautsprecher') { cx.strokeRect(x - 5 * u, y - 7 * u, 10 * u, 14 * u); kreis(0, 2, 2.5, false); kreis(0, -4, 1, true); }
    else if (art === 'rollo') { // open: its slats up in the box; shut: down over the window
      cx.strokeRect(x - 6 * u, y - 6 * u, 12 * u, 12 * u);
      for (const yy of z.an === false ? [-2, 1, 4] : [-4]) linie(-6, yy, 6, yy);
    }
    else if (art === 'schalter') { cx.strokeRect(x - 4 * u, y - 7 * u, 8 * u, 14 * u); kreis(0, z.an ? -3 : 3, 2, true); }
    else if (art === 'heizung') { for (const a of [-5, -1.7, 1.7, 5]) linie(a, -6, a, 6); }
    else if (art === 'sauger') { kreis(0, 0, 6, false); kreis(0, -2, 1.5, true); }
    else { kreis(0, 0, 2, true); cx.beginPath(); cx.arc(x, y, 6 * u, -0.8, 0.8); cx.stroke(); }
  }

  // the labels: the chosen thing's always (on a pill), then the furniture's inside its piece and the devices' under
  // their symbol, each only where it overlaps neither another label nor a symbol; cut with „…“ to fit. Their size is
  // the screen's, whatever the zoom: zoomed in, more of them fit
  function etikettenMalen(ms) {
    const { px, dpr } = mass, h = 13 * dpr, frei = [];
    cx.font = `${12 * dpr}px ${tok('--font') || 'sans-serif'}`;
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const messen = (t) => cx.measureText(t).width;
    const kollidiert = (b, eigen) => frei.some((q) => b.x0 < q.x1 && q.x0 < b.x1 && b.y0 < q.y1 && q.y0 < b.y1)
      || symbole.some((s) => s !== eigen && b.x0 < s.x + mass.dpr * SYMBOL && s.x - mass.dpr * SYMBOL < b.x1 && b.y0 < s.y + mass.dpr * SYMBOL && s.y - mass.dpr * SYMBOL < b.y1);
    const box = (x, y, w) => ({ x0: x - w / 2 - 2 * dpr, x1: x + w / 2 + 2 * dpr, y0: y - h / 2, y1: y + h / 2 });
    const kandidaten = [];
    const sym = symbole.find((q) => q.d.k === gewaehlt), mg = !sym && gewaehlt && ms.find((m) => schluessel(m) === gewaehlt);
    if (sym) kandidaten.push({ text: kurzName(sym.d.name), x: sym.x, y: sym.y + mass.dpr * SYMBOL + h / 2 + 3 * dpr, breite: 220 * dpr, sel: true, eigen: sym });
    if (mg) { const [x, y] = px([mg.x, mg.y]); kandidaten.push({ text: kurzName(mg.name), x, y, breite: 220 * dpr, sel: true }); }
    // a piece too small for its word: under it, last, only where no other piece, label or symbol is, inside the picture
    const draussen = [], stuecke = ms.map((m) => { const xs = ecken(m).map((p) => px(p)); return { m, x0: Math.min(...xs.map((p) => p[0])),
      x1: Math.max(...xs.map((p) => p[0])), y0: Math.min(...xs.map((p) => p[1])), y1: Math.max(...xs.map((p) => p[1])) }; });
    for (const m of ms) { // the big ones first (ms is by size, biggest first)
      if (m === mg || !m.name) continue;
      const xs = ecken(m).map((p) => px(p)), w = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0]));
      const hh = Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1]));
      const [x, y] = px([m.x, m.y]), rand = Math.max(0, (hh - h) / 2 - 2 * dpr);
      if (hh < h || !passend(kurzName(m.name), w - 4 * dpr, messen)) {
        draussen.push({ text: kurzName(m.name), x, y: Math.max(...xs.map((p) => p[1])) + h / 2 + 2 * dpr, breite: 110 * dpr, meiden: m,
          orte: [0, -(hh + h + 4 * dpr)] }); // under it, else over it
        continue;
      }
      // its middle, else its upper or lower part (a lamp's symbol may sit on a table's middle)
      kandidaten.push({ text: kurzName(m.name), x, y, breite: w - 4 * dpr, orte: [0, -rand, rand] });
    }
    for (const s of symbole) if (s !== sym) kandidaten.push({ text: kurzName(s.d.name, s.d.raumName), x: s.x, y: s.y + mass.dpr * SYMBOL + h / 2 + 2 * dpr, breite: 90 * dpr, eigen: s });
    kandidaten.push(...draussen);
    etiketten = [];
    for (const k of kandidaten) {
      const t = passend(k.text, k.breite, messen);
      if (!t) continue;
      const ok = (b) => !kollidiert(b, k.eigen) && b.x0 >= 0 && b.x1 <= leinwand.width && b.y0 >= 0 && b.y1 <= leinwand.height
        && (!k.meiden || !stuecke.some((q) => q.m !== k.meiden && b.x0 < q.x1 && q.x0 < b.x1 && b.y0 < q.y1 && q.y0 < b.y1));
      const y = (k.orte || [0]).map((d) => k.y + d).find((yy) => k.sel || ok(box(k.x, yy, messen(t))));
      if (y == null) continue;
      k.y = y;
      const b = box(k.x, k.y, messen(t));
      frei.push(b);
      if (k.sel) { cx.fillStyle = tok('--panel'); cx.fillRect(b.x0 - 3 * dpr, b.y0 - 2 * dpr, b.x1 - b.x0 + 6 * dpr, b.y1 - b.y0 + 4 * dpr); }
      cx.fillStyle = tok('--ink');
      cx.fillText(t, k.x, k.y);
      etiketten.push({ text: t, x0: b.x0 / dpr, x1: b.x1 / dpr, y0: b.y0 / dpr, y1: b.y1 / dpr, gewaehlt: !!k.sel });
    }
    cx.textBaseline = 'alphabetic';
  }

  // ---- the layers: Robert's map under the plan, his Wi-Fi over it ----
  // the layer's picture and pixels → metres: the proposal's while there is one, else the map as the server lays it
  function roberts() {
    const k = vorschlag ? { bild: vorschlag.karte_bild, px_zu_m: vorschlag.px_zu_m } : (dinge.robertsKarte || {})[E.id];
    if (!k || !k.bild) return null;
    let b = bilder.get(k.bild);
    if (!b) { b = new Image(); b.onload = zeichnen; b.src = k.bild; bilder.set(k.bild, b); }
    return b.complete && b.naturalWidth ? { b, a: k.px_zu_m } : null;
  }
  // the canvas transform for a picture's pixels (u, v) → metres by a: X = s(a0 u + a1 v + a2) + bx, Y = -s(a3 u + a4 v + a5) + by
  const aufBild = (a) => { const { s, bx, by } = mass; cx.setTransform(s * a[0], -s * a[3], s * a[1], -s * a[4], s * a[2] + bx, -s * a[5] + by); };
  // the floor's plan picture as the layer „Grundriss“, when it is laid
  function grundrissBild() {
    const g = (dinge.grundrissBild || {})[E.id];
    if (!g || !g.px_zu_m) return null;
    let b = bilder.get(g.bild);
    if (!b) { b = new Image(); b.onload = zeichnen; b.src = g.bild; bilder.set(g.bild, b); }
    return b.complete && b.naturalWidth ? { b, a: g.px_zu_m, weich: true } : null;
  }
  function karteMalen({ b, a, weich }, alpha = 1) {
    cx.save();
    cx.globalAlpha = alpha;
    cx.imageSmoothingEnabled = !!weich;
    aufBild(a);
    cx.drawImage(b, 0, 0);
    cx.restore();
  }

  function wlanMalen() {
    const w = (dinge.wlan || {})[E.id];
    if (!w) return;
    cx.save();
    aufBild(w.px_zu_m);
    cx.globalAlpha = 0.5;
    for (const stufe of ['gut', 'mittel', 'schwach']) {
      cx.fillStyle = tok('--wlan-' + stufe) || tok('--muted');
      for (const [x, y, b, h] of w.stufen[stufe] || []) cx.fillRect(x, y, b, h);
    }
    cx.restore();
  }
  function ebenenZeigen() {
    const k = (dinge.robertsKarte || {})[E.id], w = (dinge.wlan || {})[E.id];
    ebeneKnopf.hidden = !k && !(einrichten && dinge.darfStellen); // an admin may lay a map that is not there yet
    ebeneKnopf.setAttribute('aria-pressed', String(dinge.ebenen.karte));
    wlanKnopf.hidden = !dinge.wlanIrgendwo;
    wlanKnopf.setAttribute('aria-pressed', String(dinge.ebenen.wlan));
    legende.hidden = !dinge.ebenen.wlan || !dinge.wlanIrgendwo;
    legende.querySelector('span').textContent = w ? `WLAN, von Robert gemessen am ${datum(w.gemessen)}:` : wlanFehlt(E.id);
    legende.querySelector('ul').hidden = !w;
    const ebenenTab = einrichten && tab === 'ebenen', gTab = einrichten && tab === 'grundriss', g = (dinge.grundrissBild || {})[E.id];
    suchen.hidden = !(ebenenTab && dinge.ebenen.karte && (!hand || hand.art === 'karte'));
    uebernehmen.hidden = verwerfen.hidden = !((ebenenTab && dinge.ebenen.karte && (vorschlag || hand)) || (gTab && hand));
    handKnopf.hidden = !(ebenenTab && dinge.ebenen.karte);
    handKnopf.setAttribute('aria-pressed', String(!!hand && hand.art === 'karte'));
    grundrissLegenKnopf.hidden = !(gTab && g);
    grundrissLegenKnopf.setAttribute('aria-pressed', String(!!hand && hand.art === 'grundriss'));
    grundrissWeg.hidden = !(gTab && g) || !!hand;
    grundrissHoch.firstChild.textContent = g ? 'Neuen Grundriss hochladen' : 'Grundriss hochladen';
    grundrissEbene.hidden = !(g && g.px_zu_m) || einrichten;
    grundrissEbene.setAttribute('aria-pressed', String(dinge.ebenen.grundriss));
    handFeld.hidden = !hand;
    feld.dataset.hand = hand ? hand.art : 'false';
    if (hand) {
      festKnopf.hidden = hand.art === 'grundriss';
      festKnopf.setAttribute('aria-pressed', String(hand.fest));
      festKnopf.textContent = hand.fest ? 'Maßstab fest: 5 cm' : 'Maßstab frei';
      for (const b of groessenKnoepfe) b.hidden = hand.fest;
    }
    zeichnen();
  }
  const datum = (t) => { const d = new Date(t); return isNaN(d) ? 'unbekannt' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  function wlanFehlt(id) {
    const g = (dinge.wlanGrund || {})[id];
    return g === 'andere_karte' ? 'Roberts letzte WLAN-Messung ist von einer anderen Karte – auf diesem Geschoss gibt es keine.'
      : 'Auf diesem Geschoss hat Robert kein WLAN gemessen.';
  }
  ebeneKnopf.addEventListener('click', () => {
    dinge.ebene('karte', !dinge.ebenen.karte);
    if (!dinge.ebenen.karte) { vorschlag = null; hand = null; }
    const da = !!(dinge.robertsKarte || {})[E.id];
    erzaehle('ebene', { name: 'karte', an: dinge.ebenen.karte, karte: da, etage: E.id });
    if (dinge.ebenen.karte && !da) sage('Auf diesem Geschoss liegt Roberts Karte noch nicht – „Vorschlag suchen“ legt sie hin.');
    ebenenZeigen();
  });
  wlanKnopf.addEventListener('click', () => {
    dinge.ebene('wlan', !dinge.ebenen.wlan);
    erzaehle('ebene', { name: 'wlan', an: dinge.ebenen.wlan, da: !!(dinge.wlan || {})[E.id], etage: E.id });
    ebenenZeigen();
  });
  ganzKnopf.addEventListener('click', ganz);
  const prozent = (x) => `${Math.round(x * 100)} %`;
  async function fragen(knopf, laeuft, zeit, url, init) { // a button's request: „… läuft“ on it, an honest end
    knopf.disabled = true; knopf.setAttribute('aria-busy', 'true');
    const alt = knopf.textContent;
    knopf.textContent = laeuft;
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), zeit);
    let j = {}, ok = false;
    try {
      const r = await fetch(url, { ...init, signal: ab.signal });
      j = await r.json().catch(() => ({}));
      ok = r.ok;
      if (!ok) j.satz = j.satz || 'Das hat nicht geklappt.';
    } catch (err) {
      j = { satz: ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.' };
    }
    clearTimeout(uhr);
    knopf.disabled = false; knopf.removeAttribute('aria-busy'); knopf.textContent = alt;
    return { ok, j };
  }
  suchen.addEventListener('click', async () => {
    if (hand) return handSuchen();
    sage('Sucht, wie Roberts Karte am besten auf das Geschoss passt …', 'laeuft');
    const { ok, j } = await fragen(suchen, 'Sucht …', SUCHZEIT, `ausrichten/${encodeURIComponent(E.id)}`, {});
    if (!ok) { sage(j.satz, 'fehler'); erzaehle('vorschlag', { satz: j.satz }); return; }
    vorschlag = j;
    const v = j.vorschlag, jetzt = j.jetzt ? ` (so wie sie jetzt liegt: ${prozent(j.jetzt.treffer)})` : '';
    sage(`Vorschlag: ${prozent(v.treffer)} von Roberts Boden liegen in den Räumen${jetzt}, ${prozent(v.abdeckung)} der Räume hat er befahren. Passt es, tippe „Übernehmen“.`, 'fertig');
    erzaehle('vorschlag', { treffer: v.treffer, abdeckung: v.abdeckung, jetzt: j.jetzt ? j.jetzt.treffer : null, ms: j.ms });
    ebenenZeigen();
  });
  verwerfen.addEventListener('click', () => {
    const was = hand && hand.art === 'grundriss' ? 'der Grundriss' : 'Roberts Karte';
    if (hand) erzaehle('hand', { an: false, verworfen: true, art: hand.art, etage: E.id });
    vorschlag = null; hand = null; sage(`Verworfen: ${was} liegt wie vorher.`); ebenenZeigen();
  });
  uebernehmen.addEventListener('click', async () => {
    if (hand) return handUebernehmen();
    if (!vorschlag) return;
    sage('Übernimmt …', 'laeuft');
    const { ok, j } = await fragen(uebernehmen, 'Übernimmt …', ZEIT, `ausrichten/${encodeURIComponent(E.id)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vorschlag: vorschlag.vorschlag }) });
    erzaehle('uebernommen', { gut: ok, satz: j.satz });
    if (ok) { vorschlag = null; await dinge.holen(); } // the server lays the map anew: the furniture follows
    sage(j.satz || 'Übernommen.', ok ? 'fertig' : 'fehler');
    ebenenZeigen();
  });

  // ---- laying Robert's map by hand ----
  const raeumeFuerKarte = () => E.raeume.filter((r) => r.fuerKarte !== false && r.umriss && r.umriss.length > 2).map((r) => r.umriss);
  const handTreffer = () => (hand.art === 'karte' ? trefferVon(hand.pose, hand.boden, raeumeFuerKarte(), innen) : null);
  const mitteM = () => an(poseAffin(hand.pose), hand.mitte);
  function handSagen() {
    if (hand.art === 'grundriss') {
      sage(`Grundriss: ${(hand.pose.s * 100).toFixed(2).replace('.', ',')} cm je Pixel. Schieb, dreh und skalier ihn, bis seine Wände auf den Wänden liegen, dann „Übernehmen“.`, hand.zieht ? 'laeuft' : '');
      return null;
    }
    const t = handTreffer(), vorher = hand.jetzt != null ? ` (vorher ${prozent(hand.jetzt)})` : '';
    sage(`Von Hand: ${prozent(t)} von Roberts Boden liegen in den Räumen${vorher}. Passt es, tippe „Übernehmen“.`, hand.zieht ? 'laeuft' : '');
    return t;
  }
  function handGelegt(wie) { // after a gesture or a button: the readout, one line
    const t = handSagen(), p = hand.pose;
    erzaehle('hand_gelegt', { wie, art: hand.art, grad: +((p.w * 180) / Math.PI).toFixed(1), m_pro_px: +p.s.toFixed(5), x: +p.tx.toFixed(2), y: +p.ty.toFixed(2), gespiegelt: p.spiegel, treffer: t == null ? null : +t.toFixed(3), etage: E.id });
    zeichnen();
  }
  handKnopf.addEventListener('click', async () => {
    if (hand) { hand = null; sage('Roberts Karte liegt wie vorher.'); erzaehle('hand', { an: false, etage: E.id }); ebenenZeigen(); return; }
    vorschlag = null;
    sage('Lädt Roberts Karte …', 'laeuft');
    const { ok, j } = await fragen(handKnopf, 'Lädt …', ZEIT, `ausrichten/${encodeURIComponent(E.id)}?nur=jetzt`, {});
    if (!ok || !Array.isArray(j.boden) || !j.karte_bild) { const satz = j.satz || 'Roberts Karte ließ sich nicht laden.'; sage(satz, 'fehler'); erzaehle('hand', { satz, etage: E.id }); return; }
    const [w, h] = j.bild_px;
    let sx = 0, sy = 0;
    for (let i = 0; i < j.boden.length; i += 2) { sx += j.boden[i] + 0.5; sy += j.boden[i + 1] + 0.5; }
    const mitte = j.boden.length ? [sx / (j.boden.length / 2), sy / (j.boden.length / 2)] : [w / 2, h / 2];
    const da = j.jetzt ? j.jetzt.px_zu_m : ((dinge.robertsKarte || {})[E.id] || {}).px_zu_m;
    let pose;
    if (da) pose = poseVon(da);
    else { // not laid yet: Robert's size, in the floor's middle
      const pts = E.raeume.flatMap((r) => r.umriss), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const z = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      pose = { w: 0, s: ROBERT, tx: 0, ty: 0, spiegel: false };
      const m = an(poseAffin(pose), mitte);
      pose.tx = z[0] - m[0]; pose.ty = z[1] - m[1];
    }
    pose.s = Math.max(MIN_S, Math.min(MAX_S, pose.s));
    const b = new Image();
    b.onload = zeichnen;
    b.src = j.karte_bild;
    hand = { art: 'karte', pose, vorher: { ...pose }, b, px: [w, h], boden: j.boden, mitte, karte: j.karte, jetzt: null, fest: Math.abs(pose.s - ROBERT) < 0.0005, grenzen: [MIN_S, MAX_S] };
    if (da) hand.jetzt = handTreffer();
    const t = handSagen();
    erzaehle('hand', { an: true, treffer: +t.toFixed(3), vorher: hand.jetzt == null ? null : +hand.jetzt.toFixed(3), proben: j.boden.length / 2, alle: j.boden_alle, etage: E.id });
    ebenenZeigen();
  });
  for (const b of drehKnoepfe) b.addEventListener('click', () => { if (!hand) return; const c = mitteM(); hand.pose = poseUm(hand.pose, c, c, (+b.dataset.drehen * Math.PI) / 180, 1, hand.grenzen); handGelegt('knopf'); });
  for (const b of groessenKnoepfe) b.addEventListener('click', () => { if (!hand || hand.fest) return; const c = mitteM(); hand.pose = poseUm(hand.pose, c, c, 0, 1 + +b.dataset.groesser / 100, hand.grenzen); handGelegt('knopf'); });
  spiegelnKnopf.addEventListener('click', () => {
    if (!hand) return;
    const c = mitteM();
    hand.pose = { ...hand.pose, spiegel: !hand.pose.spiegel };
    const n = mitteM();
    hand.pose.tx += c[0] - n[0]; hand.pose.ty += c[1] - n[1];
    handGelegt('spiegeln');
  });
  festKnopf.addEventListener('click', () => {
    if (!hand) return;
    hand.fest = !hand.fest;
    if (hand.fest) { const c = mitteM(); hand.pose = poseUm(hand.pose, c, c, 0, ROBERT / hand.pose.s, hand.grenzen); }
    ebenenZeigen();
    handGelegt('massstab');
  });
  async function handSuchen() {
    const p = hand.pose;
    sage('Sucht in der Nähe, wie Roberts Karte am besten passt …', 'laeuft');
    const von = [p.w, p.s, p.tx, p.ty].map((x) => x.toFixed(6)).join(',') + ',' + (p.spiegel ? 1 : 0);
    const { ok, j } = await fragen(suchen, 'Sucht …', SUCHZEIT, `ausrichten/${encodeURIComponent(E.id)}?von=${von}`, {});
    if (!hand) return;
    if (!ok) { sage(j.satz, 'fehler'); erzaehle('vorschlag', { satz: j.satz, von_hand: true }); return; }
    hand.pose = poseVon(j.px_zu_m);
    hand.fest = Math.abs(hand.pose.s - ROBERT) < 0.0005;
    erzaehle('vorschlag', { von_hand: true, treffer: j.vorschlag.treffer, abdeckung: j.vorschlag.abdeckung, ms: j.ms });
    ebenenZeigen();
    handGelegt('vorschlag');
  }
  async function handUebernehmen() {
    if (hand.art === 'grundriss') return grundrissUebernehmen();
    const a = poseAffin(hand.pose), t = handTreffer(), [w, h] = hand.px;
    const rk = { sauger: hand.karte.sauger, karte: hand.karte.karte, bild_px: [w, h], m_pro_px: +hand.pose.s.toFixed(5), gespiegelt: hand.pose.spiegel,
      treffer: +t.toFixed(3), hinweis: `von Hand ausgerichtet ${new Date().toISOString().slice(0, 10)}`,
      passpunkte: [[0, 0], [w, 0], [0, h]].map((p) => ({ px: p, m: an(a, p).map((x) => +x.toFixed(4)) })) };
    sage('Übernimmt …', 'laeuft');
    const { ok, j } = await fragen(uebernehmen, 'Übernimmt …', ZEIT, `ausrichten/${encodeURIComponent(E.id)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vorschlag: rk }) });
    erzaehle('uebernommen', { gut: ok, satz: j.satz, von_hand: true, treffer: rk.treffer });
    if (ok) { hand = null; await dinge.holen(); } // the server lays the map anew: the furniture follows
    sage(j.satz || 'Übernommen.', ok ? 'fertig' : 'fehler');
    ebenenZeigen();
  }
  // ---- the tab „Grundriss“: the floor's plan picture, uploaded and laid by hand ----
  function grundrissLegen() {
    const g = (dinge.grundrissBild || {})[E.id];
    if (!g) return;
    vorschlag = null;
    const [w, h] = g.px;
    let pose;
    if (g.px_zu_m) pose = poseVon(g.px_zu_m);
    else { // not laid yet: over the whole floor, in its middle
      const pts = E.raeume.flatMap((r) => r.umriss), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const sz = Math.max((Math.max(...xs) - Math.min(...xs)) / w, (Math.max(...ys) - Math.min(...ys)) / h);
      pose = { w: 0, s: Math.max(PLAN_S[0], Math.min(PLAN_S[1], sz)), tx: 0, ty: 0, spiegel: false };
      const m = an(poseAffin(pose), [w / 2, h / 2]);
      pose.tx = (Math.min(...xs) + Math.max(...xs)) / 2 - m[0]; pose.ty = (Math.min(...ys) + Math.max(...ys)) / 2 - m[1];
    }
    const b = new Image();
    b.onload = zeichnen;
    b.src = g.bild;
    hand = { art: 'grundriss', pose, vorher: { ...pose }, b, px: [w, h], boden: [], mitte: [w / 2, h / 2], fest: false, grenzen: PLAN_S };
    handSagen();
    erzaehle('hand', { an: true, art: 'grundriss', gelegt: !!g.px_zu_m, etage: E.id });
    ebenenZeigen();
  }
  grundrissLegenKnopf.addEventListener('click', () => {
    if (hand) { hand = null; sage('Der Grundriss liegt wie vorher.'); erzaehle('hand', { an: false, art: 'grundriss', etage: E.id }); ebenenZeigen(); return; }
    grundrissLegen();
  });
  async function grundrissUebernehmen() {
    const a = poseAffin(hand.pose), [w, h] = hand.px;
    const passpunkte = [[0, 0], [w, 0], [0, h]].map((p) => ({ px: p, m: an(a, p).map((x) => +x.toFixed(4)) }));
    sage('Übernimmt …', 'laeuft');
    const { ok, j } = await fragen(uebernehmen, 'Übernimmt …', ZEIT, `grundriss/${encodeURIComponent(E.id)}/lage`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passpunkte }) });
    erzaehle('grundriss_gelegt', { gut: ok, satz: j.satz, m_pro_px: +hand.pose.s.toFixed(5), etage: E.id });
    if (ok) { hand = null; await dinge.holen(); }
    sage(j.satz || 'Übernommen.', ok ? 'fertig' : 'fehler');
    ebenenZeigen();
  }
  // a picture made a JPEG of at most kante pixels in the browser (a phone's HEIC too, turned upright); the file as it
  // is when the browser cannot
  async function alsJpeg(datei, kante) {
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
  grundrissDatei.addEventListener('change', async () => {
    const datei = grundrissDatei.files[0];
    grundrissDatei.value = '';
    if (!datei) return;
    grundrissHoch.setAttribute('aria-busy', 'true');
    sage('Lädt den Grundriss hoch …', 'laeuft');
    const body = await alsJpeg(datei, PLAN_KANTE);
    const knopf = { disabled: false, setAttribute() {}, removeAttribute() {}, textContent: '' }; // the label shows the step
    const { ok, j } = await fragen(knopf, '', 60000, `grundriss/${encodeURIComponent(E.id)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
    grundrissHoch.removeAttribute('aria-busy');
    erzaehle('grundriss', { gut: ok, satz: j.satz, bytes: body.size, etage: E.id });
    sage(j.satz, ok ? 'fertig' : 'fehler');
    if (!ok) return;
    await dinge.holen();
    grundrissLegen(); // laid at once: it is not used before
  });
  grundrissWeg.addEventListener('click', async () => {
    if (!confirm('Den Grundriss dieses Geschosses löschen?')) return;
    const { ok, j } = await fragen(grundrissWeg, 'Löscht …', ZEIT, `grundriss/${encodeURIComponent(E.id)}`, { method: 'DELETE' });
    erzaehle('grundriss', { gut: ok, satz: j.satz, weg: true, etage: E.id });
    sage(j.satz, ok ? 'fertig' : 'fehler');
    if (ok) await dinge.holen();
    ebenenZeigen();
  });
  grundrissEbene.addEventListener('click', () => {
    dinge.ebene('grundriss', !dinge.ebenen.grundriss);
    erzaehle('ebene', { name: 'grundriss', an: dinge.ebenen.grundriss, etage: E.id });
    ebenenZeigen();
  });

  // the keys while laying by hand: arrows move, Q and E turn, + and − size; nothing else hears them then
  window.addEventListener('keydown', (e) => {
    if (!hand || !offen || e.target.matches('input, textarea')) return;
    const c = mitteM(), weg = e.shiftKey ? 0.5 : 0.05, schritt = { ArrowLeft: [-weg, 0], ArrowRight: [weg, 0], ArrowUp: [0, weg], ArrowDown: [0, -weg] }[e.key];
    if (schritt) { hand.pose = { ...hand.pose, tx: hand.pose.tx + schritt[0], ty: hand.pose.ty + schritt[1] }; }
    else if (e.key === 'q' || e.key === 'e') hand.pose = poseUm(hand.pose, c, c, ((e.key === 'q' ? 1 : -1) * (e.shiftKey ? 5 : 0.5) * Math.PI) / 180, 1, hand.grenzen);
    else if ((e.key === '+' || e.key === '-') && !hand.fest) hand.pose = poseUm(hand.pose, c, c, 0, e.key === '+' ? 1.005 : 0.995, hand.grenzen);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
    handGelegt('taste');
  }, true);

  // ---- choosing, dragging, turning; panning and zooming; a tap switches ----
  const alles = () => [...liste(), ...geraete()];
  const symbolBei = (sx, sy) => { // a device's symbol under the finger (a little bigger than drawn: a thumb)
    const x = (sx - mass.rect.left) * mass.dpr, y = (sy - mass.rect.top) * mass.dpr;
    const s = symbole.filter((q) => Math.hypot(q.x - x, q.y - y) < (SYMBOL + 4) * mass.dpr).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    const d = s && geraete().find((x) => x.k === s.d.k);
    const ding = bearbeiten && d && d.amDing && liste().find((m) => m.name === d.moebel && m.mitGeraet === d.id && m.ziehbar);
    return ding || d || null;
  };
  // the thing under a point: the smallest; a small one (a spot, a sensor) also a little beside it, for a thumb
  const getroffen = (p) => liste().filter((m) => innen(p, ecken(m)) || Math.hypot(p[0] - m.x, p[1] - m.y) < Math.max(m.b, m.t) / 2 + (14 * mass.dpr) / mass.s && Math.max(m.b, m.t) < 0.3)
    .sort((a, b) => a.b * a.t - b.b * b.t)[0] || null;
  const amGriff = (sx, sy) => {
    const m = bearbeiten && gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (!m || !m.ziehbar) return null;
    const [gx, gy] = mass.px(griff(m)), r = mass.rect;
    return Math.hypot((sx - r.left) * mass.dpr - gx, (sy - r.top) * mass.dpr - gy) < 24 * mass.dpr ? m : null;
  };
  // the height row of the chosen thing
  function masseZeigen(m) {
    masseFeld.toggleAttribute('data-leer', !sizebar(m));
    if (sizebar(m)) hoeheWert.textContent = `Höhe ${(m.h || 0).toFixed(2).replace('.', ',')} m`;
  }
  for (const b of hoeheKnoepfe) b.addEventListener('click', () => {
    const m = gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (!sizebar(m) || speichert) return;
    const h = Math.max(MIN_MASS, Math.min(MAX_HOEHE, (m.h || 0) + 0.05 * +b.dataset.hoehe));
    lokal.set(schluessel(m), { x: m.x, y: m.y, w: m.w, b: m.b, t: m.t, h });
    masseZeigen({ ...m, h });
    speichern(m, lokal.get(schluessel(m)));
  });
  const amMassGriff = (sx, sy) => {
    const m = gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (!sizebar(m)) return null;
    const r = mass.rect, x = (sx - r.left) * mass.dpr, y = (sy - r.top) * mass.dpr;
    for (const [achse, p] of Object.entries(massGriffe(m))) { const [qx, qy] = mass.px(p); if (Math.hypot(x - qx, y - qy) < 14 * mass.dpr) return { m, achse }; }
    return null;
  };
  function waehle(m) {
    gewaehlt = m ? schluessel(m) : null;
    masseZeigen(m);
    zurueck.hidden = !(bearbeiten && m && m.vonHand);
    if (!m) sage(bearbeiten ? 'Tippe ein Möbel oder Gerät an – „Geräte“ sucht eines.' : 'Tippe ein Gerät an, um es zu schalten. Zwei Finger zoomen.');
    else if (m.geraet && m.amDing) sage(`${m.name} (${m.raumName}) ist im Plan „${m.moebel}“ – es steht, wo das steht.`);
    else if (m.geraet) sage(`${m.name} (${m.raumName})${m.ohnePlatz ? ', noch ohne Platz' : m.fenster ? ', am Fenster' : ''}: ziehen zum Verschieben.`);
    else if (!m.ziehbar) sage(m.art === 'unbekannt' ? 'Das ist, wo Robert nicht hinkommt – niemand hat es benannt; es lässt sich nicht verschieben.' : `${m.name} steht mehrmals da und lässt sich hier nicht einzeln verschieben.`);
    else sage(`${m.name}: ziehen zum Verschieben, am runden Griff drehen${sizebar(m) ? ', an den eckigen Griffen Breite und Tiefe ändern' : ''}.`);
    zeichnen();
  }
  // a tap outside the mode: a device switches (or says what it sees), a thing says its name
  async function tippen(sx, sy) {
    if (einrichten && tab === 'raeume') return raumTippen(mass.m(sx, sy));
    const d = symbolBei(sx, sy), m = !d && getroffen(mass.m(sx, sy)), id = d ? d.id : m && m.mitGeraet;
    if (!id) { gewaehlt = m ? schluessel(m) : null; sage(m ? `${m.name} (${m.raumName})` : 'Tippe ein Gerät an, um es zu schalten. Zwei Finger zoomen.'); zeichnen(); return; }
    gewaehlt = d ? d.k : schluessel(m);
    erzaehle('tippen', { geraet: id, etage: E.id });
    const name = (d || m).name;
    if (!live(id).schaltbar) { sage(await dinge.schalten(id).then((a) => (a && a.satz) || name)); zeichnen(); return; }
    sage(`${name}: schaltet …`, 'laeuft');
    zeichnen();
    const a = await dinge.schalten(id);
    sage(a ? a.satz : `${name}: ${live(id).zustand || ''}`, a && !a.ok ? 'fehler' : 'fertig');
    zeichnen();
  }
  const winkel = () => { const [a, b] = [...zeiger.values()]; return Math.atan2(-(b.y - a.y), b.x - a.x); };
  const abstandZwei = () => { const [a, b] = [...zeiger.values()]; return Math.hypot(b.x - a.x, b.y - a.y); };
  const mitteSchirm = () => { const [a, b] = [...zeiger.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
  const mitteZwei = () => { const [a, b] = [...zeiger.values()]; return [((a.x + b.x) / 2 - mass.rect.left) * mass.dpr, ((a.y + b.y) / 2 - mass.rect.top) * mass.dpr]; };
  leinwand.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    leinwand.setPointerCapture(e.pointerId);
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (speichert) return;
    if (hand) { // laying the map: one finger drags it, two turn (and size) it
      if (zeiger.size === 2) { const m = mitteZwei(); zug = { art: 'karteZwei', a0: winkel(), d0: abstandZwei(), p0: mass.m(...mitteSchirm()), m }; }
      else if (zeiger.size === 1) zug = { art: 'karte', p0: mass.m(e.clientX, e.clientY), dreht: e.shiftKey };
      hand.zieht = true; feld.dataset.zieht = 'karte';
      return;
    }
    if (zeiger.size === 2) { // a second finger: turns the thing being dragged, else pinches the picture
      if (zug && zug.art === 'ziehen' && zug.m.ziehbar && bearbeiten) { zug = { art: 'zwei', m: zug.m, w0: zug.m.w, a0: winkel(), weg: zug.weg }; return; }
      zug = { art: 'kneifen', d0: abstandZwei(), m0: mitteZwei() };
      return;
    }
    if (zeiger.size > 2) return;
    const start = { x: e.clientX, y: e.clientY };
    if (!bearbeiten) { zug = { art: 'schieben', start, x: e.clientX, y: e.clientY, weg: 0 }; return; }
    const mg = amMassGriff(e.clientX, e.clientY);
    if (mg) { zug = { art: 'mass', m: mg.m, achse: mg.achse }; return; }
    const g = amGriff(e.clientX, e.clientY);
    if (g) { zug = { art: 'drehen', m: g }; return; }
    const t = symbolBei(e.clientX, e.clientY) || getroffen(mass.m(e.clientX, e.clientY));
    if (!t || (gewaehlt && schluessel(t) !== gewaehlt) || !gewaehlt) waehle(t);
    if (t && t.ziehbar) { const [x, y] = mass.m(e.clientX, e.clientY); zug = { art: 'ziehen', m: t, dx: t.x - x, dy: t.y - y, weg: 0 }; }
    else zug = { art: 'schieben', start, x: e.clientX, y: e.clientY, weg: 0, still: true }; // empty space: pans
  });
  leinwand.addEventListener('pointermove', (e) => {
    if (!zeiger.has(e.pointerId)) return;
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!zug) return;
    if (hand && zug.art === 'karte') {
      const p = mass.m(e.clientX, e.clientY);
      hand.pose = { ...hand.pose, tx: hand.pose.tx + p[0] - zug.p0[0], ty: hand.pose.ty + p[1] - zug.p0[1] };
      zug.p0 = p; zug.weg = 1;
      handSagen(); zeichnen();
      return;
    }
    if (hand && zug.art === 'karteZwei') {
      if (zeiger.size < 2) return;
      const p1 = mass.m(...mitteSchirm()), a = winkel(), d = abstandZwei();
      hand.pose = poseUm(hand.pose, zug.p0, p1, a - zug.a0, hand.fest ? 1 : d / Math.max(1, zug.d0), hand.grenzen);
      Object.assign(zug, { p0: p1, a0: a, d0: d, weg: 1 });
      handSagen(); zeichnen();
      return;
    }
    if (zug.art === 'schieben') {
      sicht.tx += (e.clientX - zug.x) * mass.dpr; sicht.ty += (e.clientY - zug.y) * mass.dpr;
      zug.weg += Math.hypot(e.clientX - zug.x, e.clientY - zug.y);
      zug.x = e.clientX; zug.y = e.clientY;
      if (sicht.z === 1 && zug.weg > 0) ganzKnopf.hidden = false; // panned: „Ganzes Geschoss“ brings it back
      zeichnen();
      return;
    }
    if (zug.art === 'kneifen') {
      if (zeiger.size < 2) return;
      const d = abstandZwei(), m = mitteZwei();
      zoomen(d / Math.max(1, zug.d0), m);
      sicht.tx += m[0] - zug.m0[0]; sicht.ty += m[1] - zug.m0[1];
      zug.d0 = d; zug.m0 = m;
      if (sicht.z > 1 || sicht.tx || sicht.ty) ganzKnopf.hidden = false;
      zeichnen();
      return;
    }
    const k = schluessel(zug.m), alt = lokal.get(k) || { x: zug.m.x, y: zug.m.y, w: zug.m.w };
    if (zug.art === 'ziehen') {
      const [x, y] = mass.m(e.clientX, e.clientY);
      zug.weg += Math.hypot(x + zug.dx - alt.x, y + zug.dy - alt.y);
      lokal.set(k, { ...alt, x: x + zug.dx, y: y + zug.dy });
    } else if (zug.art === 'mass') { // about its middle: twice the finger's distance along its axis
      const [x, y] = mass.m(e.clientX, e.clientY), w = alt.w, dx = x - alt.x, dy = y - alt.y;
      const d = zug.achse === 'b' ? Math.abs(dx * Math.cos(w) + dy * Math.sin(w)) : Math.abs(-dx * Math.sin(w) + dy * Math.cos(w));
      lokal.set(k, { b: zug.m.b, t: zug.m.t, h: zug.m.h, ...alt, [zug.achse]: Math.max(MIN_MASS, Math.min(MAX_MASS, 2 * d)) });
      zug.weg = 1;
    } else if (zug.art === 'drehen') {
      const [x, y] = mass.m(e.clientX, e.clientY);
      lokal.set(k, { ...alt, w: Math.atan2(y - alt.y, x - alt.x) });
      zug.weg = 1;
    } else if (zug.art === 'zwei' && zeiger.size === 2) {
      lokal.set(k, { ...alt, w: zug.w0 + winkel() - zug.a0 });
      zug.weg = 1;
    }
    zeichnen();
  });
  const los = (e) => {
    zeiger.delete(e.pointerId);
    if (hand && zug && zug.art === 'karteZwei' && zeiger.size === 1) { // one finger left: it drags on
      const [q] = [...zeiger.values()];
      zug = { art: 'karte', p0: mass.m(q.x, q.y), weg: 1 };
      return;
    }
    if (zeiger.size || !zug) return;
    const z = zug;
    zug = null;
    if (z.art === 'karte' || z.art === 'karteZwei') {
      if (hand) { hand.zieht = false; delete feld.dataset.zieht; if (z.weg) handGelegt(z.art === 'karte' ? 'ziehen' : 'zwei'); else handSagen(); }
      return;
    }
    if (z.art === 'kneifen') { erzaehle('zoom', { z: +sicht.z.toFixed(2), etage: E.id }); return; }
    if (z.art === 'schieben') {
      if (z.weg < 8 && !z.still) tippen(z.start.x, z.start.y);
      else if (z.weg >= 8) erzaehle('zoom', { z: +sicht.z.toFixed(2), verschoben: true, etage: E.id });
      return;
    }
    if (z.weg > 0.01 && lokal.has(schluessel(z.m))) speichern(z.m, lokal.get(schluessel(z.m)));
  };
  leinwand.addEventListener('pointerup', los);
  leinwand.addEventListener('pointercancel', los);
  leinwand.addEventListener('wheel', (e) => { // a mouse's wheel zooms round the pointer
    e.preventDefault();
    if (!mass) return;
    if (hand && (e.shiftKey || e.altKey)) { // shift and the wheel turn the map, alt and the wheel size it (when free)
      const c = mitteM(), d = e.deltaY || e.deltaX;
      if (e.shiftKey) hand.pose = poseUm(hand.pose, c, c, (-Math.sign(d) * 0.5 * Math.PI) / 180, 1, hand.grenzen);
      else if (!hand.fest) hand.pose = poseUm(hand.pose, c, c, 0, d < 0 ? 1.005 : 0.995, hand.grenzen);
      clearTimeout(leinwand.handUhr);
      handSagen(); zeichnen();
      leinwand.handUhr = setTimeout(() => hand && handGelegt('rad'), 300);
      return;
    }
    zoomen(Math.pow(1.0015, -e.deltaY), [(e.clientX - mass.rect.left) * mass.dpr, (e.clientY - mass.rect.top) * mass.dpr]);
    zeichnen();
    clearTimeout(leinwand.zoomUhr);
    leinwand.zoomUhr = setTimeout(() => erzaehle('zoom', { z: +sicht.z.toFixed(2), etage: E.id }), 300);
  }, { passive: false });

  // ---- saving ----
  async function senden(m, koerper, laeuft, ok) {
    speichert = true;
    fertig.disabled = zurueck.disabled = true;
    feld.setAttribute('aria-busy', 'true');
    sage(laeuft, 'laeuft');
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), ZEIT);
    let satz, gut = false;
    try {
      const r = await fetch('platz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ab.signal,
        body: JSON.stringify({ etage: m.etage, raum: m.raum, ding: m.ding || m.name, ...koerper }) });
      const j = await r.json().catch(() => ({}));
      gut = r.ok;
      satz = j.satz || (r.ok ? ok : 'Das hat nicht geklappt.');
    } catch (err) {
      satz = ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.';
    }
    clearTimeout(uhr);
    if (gut) await dinge.holen(); // the server places it now: the walk shows it there too
    lokal.delete(schluessel(m));
    speichert = false;
    fertig.disabled = zurueck.disabled = false;
    feld.removeAttribute('aria-busy');
    sage(satz, gut ? 'fertig' : 'fehler');
    erzaehle(gut ? (koerper.zuruecksetzen ? 'zurueckgesetzt' : 'gespeichert') : 'speicherfehler', { ding: m.name, satz });
    const neu = alles().find((x) => schluessel(x) === schluessel(m));
    zurueck.hidden = !(neu && neu.vonHand);
    zeichnen();
  }
  function speichern(m, p) {
    erzaehle('stellen', { ding: m.ding || m.name, name: m.name, x: +p.x.toFixed(2), y: +p.y.toFixed(2), w: +p.w.toFixed(3), b: +(p.b ?? m.b ?? 0).toFixed(2), t: +(p.t ?? m.t ?? 0).toFixed(2), h: +(p.h ?? m.h ?? 0).toFixed(2) });
    // its size and outline as it is now: an L from Robert's map stays an L where it is put
    const u = m.umriss ? ecken({ ...m, ...p }).map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]) : undefined;
    return senden(m, { x: p.x, y: p.y, w: p.w, b: p.b ?? m.b, t: p.t ?? m.t, h: p.h ?? m.h ?? 0, umriss: u }, 'Speichert …', 'Gespeichert');
  }
  zurueck.addEventListener('click', () => {
    const m = gewaehlt && alles().find((x) => schluessel(x) === gewaehlt);
    if (m && !speichert) senden(m, { zuruecksetzen: true }, 'Setzt zurück …', 'Zurückgesetzt');
  });

  // ---- the devices' list: by room, searched by name, room or kind ----
  function listeZeigen() {
    const wort = sucheEl.value.trim(), gs = geraete();
    // without a search the devices; with one also the furniture it finds (the stove, the TV on its box)
    const ids = new Set(gs.map((d) => d.id)); // a thing that is a device is found as the device
    const treffer = [...gs, ...(wort ? liste().filter((m) => m.name && !ids.has(m.mitGeraet)) : [])]
      .map((x) => ({ x, w: wort ? wertung(wort, x) : 0 })).filter((t) => t.w < Infinity)
      .sort((a, b) => a.w - b.w || a.x.name.localeCompare(b.x.name, 'de')).map((t) => t.x);
    // without a search by room; with one the best first, each saying its room
    const raeume = new Map(wort ? [['', treffer]] : []);
    if (!wort) for (const x of treffer) { const r = x.raumName || x.raum; if (!raeume.has(r)) raeume.set(r, []); raeume.get(r).push(x); }
    listeEl.replaceChildren();
    const ohne = gs.filter((d) => d.ohnePlatz).length, kopf = document.createElement('p');
    kopf.textContent = wort ? (treffer.length ? `${treffer.length} gefunden` : `Nichts gefunden für „${wort}“.`)
      : `${gs.length} Geräte${ohne ? `, ${ohne} noch ohne Platz` : ''}`;
    listeEl.append(kopf);
    for (const [r, xs] of [...raeume].sort((a, b) => a[0].localeCompare(b[0], 'de'))) {
      if (r) { const h = document.createElement('h3'); h.textContent = r; listeEl.append(h); }
      for (const x of wort ? xs : xs.sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
        const b = document.createElement('button'), klein = document.createElement('small');
        b.type = 'button';
        b.dataset.ding = schluessel(x);
        b.textContent = x.name;
        klein.textContent = [wort ? x.raumName || x.raum : '', x.geraet ? (symbolArt(x) === 'tv' ? 'TV' : ART_WORT[x.art] || 'Gerät') : 'Möbel', x.ohnePlatz ? 'noch ohne Platz' : '',
          x.mit && x.mit.length ? `mit ${x.mit.length} weiteren ${x.mit.length === 1 ? 'Eintrag' : 'Einträgen'} in HA` : ''].filter(Boolean).join(' · ');
        b.append(klein);
        if (schluessel(x) === gewaehlt) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', () => {
          erzaehle('gefunden', { ding: x.name, geraet: x.geraet ? x.id : null, suche: wort });
          geraeteOeffnen(false);
          waehle(x);
        });
        listeEl.append(b);
      }
    }
    return treffer.length;
  }
  function geraeteOeffnen(auf) {
    geraeteAn = auf;
    geraeteFeld.hidden = !auf;
    geraeteKnopf.setAttribute('aria-pressed', String(auf));
    if (auf) listeZeigen();
    erzaehle('geraete', { offen: auf, etage: E.id });
    zeichnen();
  }
  geraeteKnopf.addEventListener('click', () => geraeteOeffnen(!geraeteAn));
  let suchUhr = null;
  sucheEl.addEventListener('input', () => {
    const n = listeZeigen();
    clearTimeout(suchUhr);
    suchUhr = setTimeout(() => erzaehle('suche', { wort: sucheEl.value.trim(), treffer: n }), 400);
  });

  // ---- open and close, the mode, the floor ----
  function kopfZeigen() {
    titel.textContent = `${einrichten ? 'Einrichten' : 'Draufsicht'} · ${E.name}`;
    const hier = dinge.liste.filter((m) => m.etage === E.id); // a floor the plan furnishes needs no map
    const g = !einrichten || tab === 'grundriss' || tab === 'raeume' || (hier.length && hier.every((m) => m.einrichtung)) ? '' : dinge.kartenGrund[E.id];
    hinweis.textContent = HINWEIS[g] || '';
    hinweis.hidden = !HINWEIS[g];
    feld.dataset.bearbeiten = String(bearbeiten);
    feld.dataset.einrichten = String(einrichten);
    feld.dataset.tab = tab;
    for (const b of reiter) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    bearbeitenKnopf.hidden = einrichten || !dinge.darfStellen;
    ansicht.textContent = offen ? '3D' : '2D';
    ansicht.setAttribute('aria-label', offen ? 'Zurück in die 3D-Ansicht' : 'Draufsicht (2D) mit den Geräten');
  }
  function modus(an, neuerTab = tab) {
    einrichten = an && dinge.darfStellen;
    tab = neuerTab;
    bearbeiten = einrichten && tab === 'moebel';
    vorschlag = null; hand = null; raumGewaehlt = -1;
    if (tab === 'ebenen' && einrichten && !dinge.ebenen.karte && (dinge.robertsKarte || {})[E.id]) dinge.ebene('karte', true); // the tab is about the map
    if (geraeteAn) geraeteOeffnen(false);
    knopf.setAttribute('aria-pressed', String(einrichten));
    erzaehle('draufsicht', { offen, bearbeiten, einrichten, tab, etage: E.id });
    kopfZeigen();
    raeume.zeigen(einrichten && tab === 'raeume' ? E : null, -1);
    karten.zeigen(einrichten && tab === 'ebenen' ? E : null);
    waehle(null);
    if (einrichten && tab === 'raeume') sage('Tippe einen Raum an: Name, Bereich in Home Assistant, Fotos, Möbel erkennen.');
    if (einrichten && tab === 'grundriss') sage((dinge.grundrissBild || {})[E.id] ? 'Der Grundriss dieses Geschosses: „Grundriss ausrichten“ legt ihn auf den Plan.' : 'Noch kein Grundriss für dieses Geschoss – lade ein Foto oder Bild davon hoch.');
    ebenenZeigen();
  }
  for (const b of reiter) b.addEventListener('click', () => { if (!speichert && b.dataset.tab !== tab) { erzaehle('reiter', { tab: b.dataset.tab, etage: E.id }); modus(true, b.dataset.tab); } });
  // a tap in „Räume“: the room under it
  function raumTippen(p) {
    const i = E.raeume.findIndex((r) => r.umriss && r.umriss.length > 2 && innen(p, r.umriss));
    raumGewaehlt = i;
    raeume.zeigen(E, i);
    if (i < 0) sage('Da ist kein Raum – tippe in einen.');
    else sage('');
    zeichnen();
  }
  function oeffnen(auf, mitBearbeiten = false) {
    if (auf && !offen) { E = ich.e; Object.assign(sicht, { z: 1, tx: 0, ty: 0 }); ganzKnopf.hidden = true; }
    offen = auf;
    feld.hidden = !auf;
    document.body.dataset.ansicht = auf ? '2d' : '3d';
    if (!auf) { bearbeiten = einrichten = false; raumGewaehlt = -1; raeume.zeigen(null, -1); karten.zeigen(null); knopf.setAttribute('aria-pressed', 'false'); }
    knoepfeZeigen(auf ? E.id : ich.e.id); // the floors' buttons: the floor shown; back in 3D, yours
    if (!auf) { erzaehle('draufsicht', { offen: false, bearbeiten: false, etage: ich.e.id }); kopfZeigen(); vorschlag = null; hand = null; if (geraeteAn) geraeteOeffnen(false); return; }
    modus(mitBearbeiten);
  }
  // a floor's button while the top view is open: that floor, you stay where you are
  function etage(id) {
    const e = haus.etage(id);
    if (!e || !offen) return;
    E = e;
    hand = null; vorschlag = null; raumGewaehlt = -1;
    raeume.zeigen(einrichten && tab === 'raeume' ? E : null, -1);
    karten.zeigen(einrichten && tab === 'ebenen' ? E : null);
    Object.assign(sicht, { z: 1, tx: 0, ty: 0 });
    ganzKnopf.hidden = true;
    lokal = new Map();
    knoepfeZeigen(E.id);
    erzaehle('draufsicht', { offen, bearbeiten, etage: E.id });
    kopfZeigen();
    waehle(null);
    ebenenZeigen();
  }
  ansicht.addEventListener('click', () => { if (!speichert) { vonDrei = false; oeffnen(!offen); } });
  // „Möbel stellen“ at the top of the 3D view: the top view in the mode; „Fertig“ goes back there
  knopf.addEventListener('click', () => {
    if (speichert) return;
    if (!offen) { vonDrei = true; oeffnen(true, true); } else modus(!einrichten);
  });
  bearbeitenKnopf.addEventListener('click', () => { vonDrei = false; modus(true); });
  fertig.addEventListener('click', () => {
    if (speichert) return;
    if (vonDrei) { vonDrei = false; oeffnen(false); } else modus(false);
  });
  window.addEventListener('resize', zeichnen);
  // a link from Homes („Im Haus einrichten“): ?einrichten=<tab>[&raum=<Homes' area>] opens that tab, on the room's
  // floor with the room chosen; once, when the server said the person may (a family member gets the walk)
  const link = new URLSearchParams(location.search), linkTab = link.get('einrichten');
  let verlinkt = !['grundriss', 'raeume', 'moebel', 'ebenen'].includes(linkTab);
  function tiefLink() {
    if (verlinkt || !dinge.darfStellen || dinge.erreichbar !== true) return;
    verlinkt = true;
    const raum = link.get('raum');
    let wo = null;
    for (const e of haus.etagen) e.raeume.forEach((r, i) => { const hr = dinge.raumVonPlan(e.id, i); if (!wo && raum && hr && hr.id === raum) wo = [e, i]; });
    vonDrei = false;
    if (!offen) oeffnen(true, true);
    if (wo && E !== wo[0]) etage(wo[0].id);
    modus(true, linkTab);
    if (wo && linkTab === 'raeume') { raumGewaehlt = wo[1]; raeume.zeigen(E, wo[1]); zeichnen(); }
    erzaehle('verlinkt', { tab: linkTab, raum, gefunden: !!wo });
  }
  setInterval(() => { // the button follows what the server says; an open view follows the newest places and states
    tiefLink();
    knopf.hidden = !dinge.darfStellen;
    if (offen && einrichten && !dinge.darfStellen) modus(false);
    if (offen) { bearbeitenKnopf.hidden = einrichten || !dinge.darfStellen; ebeneKnopf.hidden = !(dinge.robertsKarte || {})[E.id] && !(einrichten && dinge.darfStellen); wlanKnopf.hidden = !dinge.wlanIrgendwo; }
    if (offen && !zug && !speichert && !hand) zeichnen();
  }, 500);
  kopfZeigen();

  window.rundgangDraufsicht = {
    get offen() { return offen; },
    get bearbeiten() { return bearbeiten; },
    get einrichten() { return einrichten; },
    get tab() { return tab; },
    get raum() { return raumGewaehlt; },
    // where the middle of a room of the plan (by its name) is on the screen, for a test's tap
    raumAufSchirm(name) {
      const r = E.raeume.find((x) => x.name === name);
      if (!r) return null;
      const xs = r.umriss.map((p) => p[0]), ys = r.umriss.map((p) => p[1]);
      return this.aufSchirm([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]);
    },
    get etage() { return E.id; },
    get zoom() { return { ...sicht }; },
    get liste() { return liste(); },
    get geraete() { return geraete(); },
    // the devices' symbols and the labels as drawn, in css px of the canvas (a test: none overlaps another)
    get symbole() { return symbole.map((q) => ({ id: q.d.id, name: q.d.name, x: q.x / mass.dpr, y: q.y / mass.dpr, r: SYMBOL })); },
    get etiketten() { return etiketten; },
    // where a device's symbol is on the screen
    symbol(id) {
      const q = symbole.find((x) => x.d.id === id);
      return q && { x: mass.rect.left + q.x / mass.dpr, y: mass.rect.top + q.y / mass.dpr };
    },
    get gewaehlt() { return gewaehlt; },
    // what a finger at the screen point (css px) takes: a size handle, the turning handle, a device, a thing
    treffer(sx, sy) {
      const mg = amMassGriff(sx, sy), g = amGriff(sx, sy), t = symbolBei(sx, sy) || getroffen(mass.m(sx, sy));
      return mg ? `mass:${mg.achse}` : g ? 'drehen' : t ? schluessel(t) : null;
    },
    get status() { return status.textContent; },
    get ebene() { return dinge.ebenen.karte; },
    get vorschlag() { return vorschlag; },
    // laying by hand: the pose, the share in the rooms now and before, where the map's floor's middle is on the screen
    get hand() {
      if (!hand) return null;
      const [x, y] = mass.px(mitteM());
      return { art: hand.art, pose: { ...hand.pose }, fest: hand.fest, treffer: handTreffer(), vorher: hand.jetzt, zieht: !!hand.zieht,
        mitte: { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr }, affin: poseAffin(hand.pose) };
    },
    // the canvas' colour where the floor's metre point p is drawn (for a test: Robert's map under the plan or not)
    farbeBei(p) {
      const [x, y] = mass.px(p), d = cx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return [d[0], d[1], d[2]];
    },
    // where a metre point is on the screen (css px), and how many screen px a metre is now
    aufSchirm(p) { const [x, y] = mass.px(p); return { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr, mPx: mass.s / mass.dpr }; },
    // where a thing (a point on it, by its middle) and its handle are on the screen (for a test's finger)
    bildschirm(name) {
      const m = liste().find((x) => x.ding === name) || liste().find((x) => x.name === name); // its key („Deckenspot#3“) or name
      if (!m || !mass) return null;
      const an = (p) => { const [x, y] = mass.px(p); return { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr }; };
      // a point on the thing nearest its middle that a finger takes (an L's middle is in its empty corner; a device's
      // symbol may lie over a part of it)
      const poly = ecken(m), xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
      const nimmt = (p) => { const q = an(p), t = symbolBei(q.x, q.y) || getroffen(p); return t && schluessel(t) === schluessel(m); };
      let fassen = [m.x, m.y], d = Infinity;
      for (let i = 0; i <= 12; i++) {
        for (let j = 0; j <= 12; j++) {
          const p = [Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 12, Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 12];
          const dd = Math.hypot(p[0] - m.x, p[1] - m.y);
          if (innen(p, poly) && nimmt(p) && dd < d) { d = dd; fassen = p; }
        }
      }
      const mg = massGriffe(m);
      return { mitte: an(fassen), griff: an(griff(m)), breite: an(mg.b), tiefe: an(mg.t), mPx: mass.s / mass.dpr, m: { ding: m.ding, x: m.x, y: m.y, w: m.w, b: m.b, t: m.t, h: m.h, ziehbar: m.ziehbar } };
    },
  };
  return { zeichnen, etage, get offen() { return offen; } };
}
