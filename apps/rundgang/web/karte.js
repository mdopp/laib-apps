// The one map (owner 2026-12-22: „Ich möchte nicht hin und her springen müssen. Ich möchte an einem Ort alles machen
// können. Die Karte im Zentrum.“): the page opens on the floor's plan from above, filling the screen; pan with a finger,
// pinch to zoom (a mouse: drag and its wheel). On top the floors (bottom up), the search and the layers. A tap on a
// thing opens ONE sheet at the bottom with only what fits it (blatt.js); the map shrinks above it and keeps the chosen
// thing in sight; a tap on empty ground (or on the chosen room again) closes it. A plain drag pans, never moves a thing.
//
// A lamp, a switch, a player (Homes' `tippen: schalten`, or a switchable device of a Homes that does not say) switches
// on the tap at once and shows its sheet; a blind, a lock, an oven, a sensor, Robert (`tippen: blatt`) only open their
// sheet. „Verschieben“ (an admin's) makes a one-finger drag move the thing (two fingers turn it) until „Fertig“
// (saved, POST platz) or „Abbrechen“. Laying a picture (Robert's map, the floor's plan picture) works the same way:
// one finger drags it, two turn it (the plan picture also sizes); on release Robert's map asks the server's near search
// (GET ausrichten/<floor>?von=…) and snaps to its answer only when the server says it is clearly better and near
// (`einrasten`); dragging again undoes a snap; „Fertig“ keeps the pose (POST ausrichten/<floor>, or the plan picture's
// POST grundriss/<floor>/lage), „Abbrechen“ puts it back, „Spiegeln“ mirrors it.
//
// It tells what it does: '[rundgang]' lines `karte` {etage, z} (a floor shown, a zoom), `tippen` {was, id, etage},
// `blatt` {art, id}, `zu`, `stellen` {ding, x, y, w, b, t, h}, `gespeichert` / `speicherfehler` {ding, satz},
// `zurueckgesetzt`, `hand` {an, art, treffer, satz}, `hand_gelegt` {wie, grad, x, y, gespiegelt, treffer},
// `einrasten` {ja, grund, treffer, vorher, weg_m, grad, abdeckung, abstand}, `uebernommen` {gut, satz}, `grundriss_gelegt` {gut, satz};
// window.rundgangKarte for tests.

import { SYMBOL, massVon, eckenVon, etikettenLegen, etikettenMalen, zeichnungBauen, zeichnungJson, ablageStarten, passend } from './zeichnung.js';
import { grundMalen, pfeilMalen, bilderLader, karteVon, grundrissVon, bildMalen, aufBild, wlanMalen } from './plan.js';
import { suchWorte, kurzFormen, symboleMalen, glimmen, farbeCss } from './geraete.js';
import { blattStarten } from './blatt.js';

const ZEIT = 10000; // ms a save waits for its answer
const SUCHZEIT = 20000; // ms the near search may take before the map stays where the hand put it
const ROBERT = 0.05; // m a pixel of Robert's map
const MIN_S = 0.045, MAX_S = 0.055; // m a pixel a hand may give it (the server keeps no other, ausrichten.go)
const PLAN_S = [0.0005, 0.2]; // m a pixel a plan picture may have (bilder.go lageGueltig)
const KOPF = 70; // css px the head (floors, search, layers) takes above the map
const TIPP = 8; // css px a finger may move and still tap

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
// the pose turned by dw and sized by k about the metre point p0, then p0 moved to p1 (two fingers)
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

// the words that find a thing by its kind (the search's „TV“, „Lampe“, „Ofen“): a device's are geraete.js', these are
// the furniture's and the shapes'
const WOERTER = {
  kamin: ['ofen', 'kamin', 'kaminofen', 'feuer'], tv: ['tv', 'fernseher', 'fernsehen', 'bildschirm'], haenge: ['lampe', 'leuchte', 'licht'],
  stehlampe: ['lampe', 'leuchte', 'licht'], sofa: ['sofa', 'couch'], bett: ['bett'], schrank: ['schrank'], regal: ['regal'], tisch: ['tisch'],
  raum: ['raum', 'zimmer'],
};
export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}
// wertung: how well a thing answers the search, lower is better, Infinity none: every word of it names the thing's
// kind („Lampen“ → lampe, „TV“ → a player; 0), starts a word of its name or its room (1) or is inside them (2)
export function wertung(suche, { name, raumName, art, form }) {
  const ws = norm(suche).split(/[^a-z0-9]+/).filter(Boolean), worte = [...(suchWorte(art) || WOERTER[art] || []), ...(WOERTER[form] || [])];
  const teile = `${norm(name)} ${norm(raumName)}`.split(/[^a-z0-9]+/).filter(Boolean), text = teile.join(' ');
  return ws.reduce((schlecht, w) => Math.max(schlecht, worte.some((k) => k.startsWith(w) || (w.length > 3 && w.startsWith(k))) ? 0
    : teile.some((t) => t.startsWith(w)) ? 1 : text.includes(w) ? 2 : Infinity), 0);
}
export { passend }; // zeichnung.js'

export function karteStarten({ haus, ich, dinge, erzaehle, innen, mitte, hinein, exportieren }) {
  const leinwand = document.getElementById('plan'), cx = leinwand.getContext('2d');
  const etagenEl = document.getElementById('etagen'), blattEl = document.getElementById('blatt'), frageEl = document.getElementById('frage');
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  const laden = bilderLader(() => zeichnen());
  let E = ich.e; // the floor shown
  const sicht = { z: 1, tx: 0, ty: 0 }; // zoom and pan over the whole floor (canvas px)
  let mass = null, symbole = [], etiketten = [], gemalt = [], zeichnung = null;
  // what is chosen: {art: 'geraet', id, k, m (the plan's thing that is it, tapped)} | {art: 'ding', k} | {art: 'raum', i}
  let wahl = null;
  // a mode: {art: 'ziehen', k, vorher} (moving a thing) | {art: 'karte'|'grundriss', …} (laying a picture by hand)
  let modus = null;
  let lokal = new Map(); // a thing's place while it is moved, by its key
  const zeiger = new Map(); // pointerId → {x, y}
  let zug = null;

  const schluessel = (m) => m.k || `${m.etage}/${m.raum}/${m.name}`;
  const liste = () => dinge.liste.filter((m) => m.etage === E.id).map((m) => ({ ...m, ...(lokal.get(schluessel(m)) || {}) }));
  const geraete = () => (dinge.geraeteListe || []).filter((d) => d.etage === E.id)
    .map((d) => ({ ...d, geraet: true, ding: d.id, ziehbar: !d.amDing, k: 'g:' + d.id, w: 0, ...(lokal.get('g:' + d.id) || {}) }));
  // a ceiling spot or a sensor of the plan is no thing to tap: a spot shows only while its lamp is on, a sensor never;
  // the device's own symbol is the control (while it is moved, it is drawn)
  // (an admin, who may move them, sees and takes them all)
  const ruhig = (m) => !dinge.darfStellen && (m.form === 'sensor' || (m.form === 'spot' && !(m.mitGeraet && live(m.mitGeraet).an)));
  const live = (id) => (dinge.zustand && dinge.zustand(id)) || {};
  const farbe = (z) => farbeCss(z, tok('--warn'));
  const ecken = (m) => {
    if (m.umriss && lokal.has(schluessel(m))) { // an L moved: its outline turned and moved with it
      const o = dinge.liste.find((x) => schluessel(x) === schluessel(m)), dw = m.w - o.w, c = Math.cos(dw), sn = Math.sin(dw);
      return o.umriss.map(([x, y]) => { const dx = x - o.x, dy = y - o.y; return [m.x + c * dx - sn * dy, m.y + sn * dx + c * dy]; });
    }
    return eckenVon(m);
  };

  // ---- the floors' chips, bottom up ----
  const chips = new Map();
  for (const e of [...haus.etagen].sort((a, b) => a.boden - b.boden)) {
    const k = document.createElement('button');
    k.textContent = e.name;
    k.dataset.etage = e.id;
    // the floor shown tapped again: the whole floor again (zoom and pan back)
    k.addEventListener('click', () => { if (modus) return; if (e === E && (sicht.z !== 1 || sicht.tx || sicht.ty)) { Object.assign(sicht, { z: 1, tx: 0, ty: 0 }); erzaehle('karte', { etage: E.id, z: 1, ganz: true }); zeichnen(); } else etageZeigen(e.id, { behalten: e === E }); });
    chips.set(e.id, k);
    etagenEl.appendChild(k);
  }
  function chipsZeigen() { for (const [id, k] of chips) k.setAttribute('aria-pressed', String(id === E.id)); }

  // ---- the picture: metres ↔ the canvas, the floor fitted into the room above the sheet, then zoomed and panned ----
  function rahmen() {
    // the map ends above the sheet, or above the new-map card: nothing of it hidden under either
    const unten = !blattEl.hidden ? Math.max(0, blattEl.offsetHeight - 14) : !frageEl.hidden ? window.innerHeight - frageEl.getBoundingClientRect().top + 8 : 0;
    leinwand.style.top = `${KOPF}px`;
    leinwand.style.height = `${Math.max(120, window.innerHeight - KOPF - unten)}px`;
    const r = leinwand.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    leinwand.width = Math.round(r.width * dpr); leinwand.height = Math.round(r.height * dpr);
    mass = { ...massVon(E, leinwand.width, leinwand.height, { dpr, sicht, rect: r }), font: tok('--font') || 'sans-serif' };
  }
  function zoomen(f, q) { // by f round the canvas point q (px), within 1 … 12 times the whole floor
    const z = Math.max(1, Math.min(12, sicht.z * f)), k = z / sicht.z;
    sicht.tx = q[0] - (q[0] - sicht.tx) * k;
    sicht.ty = q[1] - (q[1] - sicht.ty) * k;
    sicht.z = z;
    if (z === 1) sicht.tx = sicht.ty = 0;
  }
  // the chosen thing stays in sight above the sheet: panned to the middle when it is outside
  function imBlick(p) {
    if (!p) return;
    rahmen();
    const [x, y] = mass.px(p), rand = 40 * mass.dpr;
    if (x >= rand && x <= mass.w - rand && y >= rand && y <= mass.h - rand) return;
    if (sicht.z === 1 && x >= 0 && x <= mass.w && y >= 0 && y <= mass.h) return; // the whole floor fits: it is in it
    sicht.tx += mass.w / 2 - x; sicht.ty += mass.h / 2 - y;
  }
  const wahlOrt = () => {
    if (!wahl) return null;
    if (wahl.art === 'raum') { const r = E.raeume[wahl.i]; return r && mitte(r.umriss); }
    const t = wahl.art === 'geraet' ? geraete().find((d) => d.id === wahl.id) : liste().find((m) => schluessel(m) === wahl.k);
    return t && [t.x, t.y];
  };

  // ---- drawing ----
  function zeichnen() {
    if (document.body.dataset.ansicht !== 'karte') return;
    rahmen();
    const { px, s, dpr } = mass;
    cx.clearRect(0, 0, leinwand.width, leinwand.height);
    const hand = modus && modus.pose ? modus : null;
    // the layers: Robert's map under the plan (laid by hand: over it, half through), the plan picture, the Wi-Fi over
    const unter = hand ? hand.art === 'grundriss' && roberts() : dinge.ebenen.karte && roberts();
    if (unter) bildMalen(cx, unter, mass);
    const gb = !hand && dinge.ebenen.grundriss && grundrissBild();
    if (gb) bildMalen(cx, gb, mass, 0.6);
    const ms = liste().sort((a, b) => b.b * b.t - a.b * a.t).filter((m) => !ruhig(m)).map((m) => ({ m, umriss: ecken(m) }));
    const gk = wahl && wahl.art === 'geraet' ? wahl.k : null;
    const gs = hand ? [] : geraete().sort((a, b) => (b.k === gk) - (a.k === gk));
    zeichnung = zeichnungBauen(E, { mass, cx, innen, tok, moebel: ms, geraete: gs, gewaehlt: gk, namen: true,
      bereich: (i) => (dinge.raumVonPlan(E.id, i) || {}).id, haEtage: (dinge.homesEtage(E.id) || {}).id });
    symbole = zeichnung.symbole;
    const pfad = grundMalen(cx, E, { px, s, d: dpr, tok, alpha: unter || gb ? 0.45 : 1, wand: hand ? '--ink' : '--muted', liste: zeichnung });
    if (hand) return handMalen(hand);
    if (wahl && wahl.art === 'raum' && E.raeume[wahl.i]) { // the room chosen
      pfad(E.raeume[wahl.i].umriss);
      cx.fillStyle = tok('--accent-soft'); cx.fill();
      cx.lineWidth = 3 * dpr; cx.strokeStyle = tok('--accent'); cx.stroke();
    }
    if (dinge.ebenen.wlan) wlanMalen(cx, (dinge.wlan || {})[E.id], mass, tok);
    gemalt = [];
    const sk = wahl && wahl.art === 'ding' ? wahl.k : wahl && wahl.m ? schluessel(wahl.m) : null;
    for (const { m, umriss } of zeichnung.moebel) {
      gemalt.push({ name: m.name, form: m.form || null, an: !!(m.mitGeraet && live(m.mitGeraet).an) });
      const sel = sk && schluessel(m) === sk, z = m.mitGeraet ? live(m.mitGeraet) : {};
      if (m.form === 'sensor') {
        const [x, y] = px([m.x, m.y]);
        cx.beginPath(); cx.arc(x, y, 5 * dpr, 0, 2 * Math.PI); cx.fillStyle = sel ? tok('--accent') : tok('--muted'); cx.fill();
        continue;
      }
      if (m.form === 'spot' && m.b <= 3 * m.t) { // a spot in the ceiling: a small ring, glowing when its lamp is on
        const [x, y] = px([m.x, m.y]), r = Math.max(4 * dpr, (m.b / 2) * s);
        if (z.an) glimmen(cx, x, y, r * 2.4, farbe(z));
        cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI);
        if (z.an) { cx.fillStyle = farbe(z); cx.fill(); }
        cx.lineWidth = (sel ? 3 : 1.5) * dpr; cx.strokeStyle = sel ? tok('--accent') : tok('--muted'); cx.stroke();
        continue;
      }
      if (z.an && m.mitGeraet) { const [x, y] = px([m.x, m.y]); glimmen(cx, x, y, Math.max(18 * dpr, (Math.max(m.b, m.t) / 2) * s * 1.6), farbe(z)); }
      pfad(umriss);
      cx.fillStyle = sel ? tok('--accent-soft') : tok('--line');
      cx.fill();
      cx.lineWidth = (sel ? 3 : 1) * dpr;
      cx.strokeStyle = sel ? tok('--accent') : tok('--muted');
      cx.stroke();
    }
    symboleMalen(cx, symbole, SYMBOL * dpr, { tok, dpr, live, gewaehlt: gk });
    etikettenMalen(cx, zeichnung.etiketten, { tok, dpr, font: mass.font });
    etiketten = zeichnung.etiketten.map(({ text, b, sel, raum }) => ({ text, x0: b.x0 / dpr, x1: b.x1 / dpr, y0: b.y0 / dpr, y1: b.y1 / dpr, gewaehlt: sel, raum }));
    if (ich.e === E && ich.drinWar) pfeilMalen(cx, mass.px([ich.x, ich.y]), ich.blick, 16 * mass.dpr, tok, '--panel');
  }
  // laying a picture by hand: over the plan, half through, its floor's middle marked
  function handMalen(hand) {
    const { px, dpr } = mass;
    if (hand.b && hand.b.complete && hand.b.naturalWidth) {
      cx.save();
      cx.globalAlpha = 0.55;
      cx.imageSmoothingEnabled = hand.art === 'grundriss';
      aufBild(cx, poseAffin(hand.pose), mass);
      cx.drawImage(hand.b, 0, 0);
      cx.restore();
    }
    const [x, y] = px(an(poseAffin(hand.pose), hand.mitte));
    cx.strokeStyle = tok('--accent'); cx.lineWidth = 2 * dpr;
    cx.beginPath(); cx.moveTo(x - 8 * dpr, y); cx.lineTo(x + 8 * dpr, y); cx.moveTo(x, y - 8 * dpr); cx.lineTo(x, y + 8 * dpr); cx.stroke();
  }
  function roberts() { return karteVon((dinge.robertsKarte || {})[E.id], laden); }
  function grundrissBild() { return grundrissVon((dinge.grundrissBild || {})[E.id], laden); }

  // ---- what a finger takes ----
  const symbolBei = (sx, sy) => { // a device's symbol under the finger (a little bigger than drawn: a thumb)
    const x = (sx - mass.rect.left) * mass.dpr, y = (sy - mass.rect.top) * mass.dpr;
    const q = symbole.filter((t) => Math.hypot(t.x - x, t.y - y) < (SYMBOL + 6) * mass.dpr).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    return (q && geraete().find((d) => d.k === q.d.k)) || null;
  };
  // the thing under a point: the smallest; a small one (a spot) also a little beside it, for a thumb
  const dingBei = (p) => liste().filter((m) => !ruhig(m)).filter((m) => innen(p, ecken(m)) || (Math.hypot(p[0] - m.x, p[1] - m.y) < Math.max(m.b, m.t) / 2 + (14 * mass.dpr) / mass.s && Math.max(m.b, m.t) < 0.3))
    .sort((a, b) => a.b * a.t - b.b * b.t)[0] || null;
  const raumBei = (p) => E.raeume.findIndex((r) => !r.fremd && r.umriss && r.umriss.length > 2 && innen(p, r.umriss));

  // a tap: a device (switched at once when its tap switches), a thing, a room; nothing: the sheet closes
  function tippen(sx, sy) {
    const p = mass.m(sx, sy), d = symbolBei(sx, sy), m = !d && dingBei(p);
    if (d) return geraetWaehlen(d, { schalten: true, wie: 'tippen' });
    if (m && m.mitGeraet && geraete().some((x) => x.id === m.mitGeraet)) return geraetWaehlen(geraete().find((x) => x.id === m.mitGeraet), { schalten: true, ding: m, wie: 'tippen' });
    if (m) return dingWaehlen(m);
    const i = raumBei(p);
    if (i >= 0 && !(wahl && wahl.art === 'raum' && wahl.i === i)) return raumWaehlen(i);
    erzaehle('tippen', { was: 'leer', etage: E.id });
    zu();
  }
  // the tap of a device switches it when Homes says so (`tippen: schalten`); a Homes that does not say: as before, every
  // switchable one but Robert
  const tipptSchalten = (d) => { const z = live(d.id); return z.tippen ? z.tippen === 'schalten' : !!z.schaltbar && d.art !== 'sauger'; };
  function geraetWaehlen(d, { schalten = false, ding = null, wie = 'tippen' } = {}) {
    wahl = { art: 'geraet', id: d.id, k: d.k, m: ding };
    const jetzt = schalten && tipptSchalten(d);
    erzaehle('tippen', { was: 'geraet', id: d.id, schaltet: jetzt, wie, etage: E.id });
    blatt.geraet(d);
    if (jetzt) blatt.schalten(d.id);
    nachWahl();
  }
  function dingWaehlen(m) {
    wahl = { art: 'ding', k: schluessel(m) };
    erzaehle('tippen', { was: 'ding', id: m.ding || m.name, etage: E.id });
    blatt.ding(m);
    nachWahl();
  }
  function raumWaehlen(i) {
    wahl = { art: 'raum', i };
    erzaehle('tippen', { was: 'raum', id: E.raeume[i].name, etage: E.id });
    blatt.raum(E, i);
    nachWahl();
  }
  function nachWahl() { imBlick(wahlOrt()); frage.zeigen(); zeichnen(); }
  function zu() {
    if (modus) return;
    const war = !blattEl.hidden;
    wahl = null;
    blatt.zu();
    if (war) erzaehle('zu', { etage: E.id });
    frage.zeigen();
    zeichnen();
  }

  // ---- a floor shown ----
  function etageZeigen(id, { behalten = false } = {}) {
    const e = haus.etage(id);
    if (!e || modus) return;
    if (e !== E) { E = e; Object.assign(sicht, { z: 1, tx: 0, ty: 0 }); lokal = new Map(); }
    if (!behalten) { wahl = null; blatt.zu(); }
    chipsZeigen();
    erzaehle('karte', { etage: E.id, z: sicht.z });
    frage.zeigen();
    zeichnen();
  }

  // ---- gestures: one finger pans (or moves the thing, or the picture), two pinch (or turn) ----
  const winkel = () => { const [a, b] = [...zeiger.values()]; return Math.atan2(-(b.y - a.y), b.x - a.x); };
  const abstandZwei = () => { const [a, b] = [...zeiger.values()]; return Math.hypot(b.x - a.x, b.y - a.y); };
  const mitteSchirm = () => { const [a, b] = [...zeiger.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
  const mitteZwei = () => { const [x, y] = mitteSchirm(); return [(x - mass.rect.left) * mass.dpr, (y - mass.rect.top) * mass.dpr]; };
  leinwand.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    leinwand.setPointerCapture(e.pointerId);
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (modus && modus.speichert) return;
    const hand = modus && modus.pose ? modus : null;
    if (hand) {
      if (zeiger.size === 2) zug = { art: 'karteZwei', a0: winkel(), d0: abstandZwei(), p0: mass.m(...mitteSchirm()) };
      else if (zeiger.size === 1) { zug = { art: 'karte', p0: mass.m(e.clientX, e.clientY), weg: 0 }; handAnfassen(hand); }
      return;
    }
    if (modus && modus.art === 'ziehen') {
      const m = gezogen();
      if (zeiger.size === 2 && m && !m.geraet) zug = { art: 'drehen', w0: m.w, a0: winkel() };
      else if (zeiger.size === 1 && m) { const [x, y] = mass.m(e.clientX, e.clientY); zug = { art: 'ziehen', dx: m.x - x, dy: m.y - y, weg: 0 }; }
      return;
    }
    if (zeiger.size === 2) { zug = { art: 'kneifen', d0: abstandZwei(), m0: mitteZwei() }; return; }
    if (zeiger.size === 1) zug = { art: 'schieben', start: { x: e.clientX, y: e.clientY }, x: e.clientX, y: e.clientY, weg: 0 };
  });
  leinwand.addEventListener('pointermove', (e) => {
    if (!zeiger.has(e.pointerId)) return;
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!zug) return;
    const hand = modus && modus.pose ? modus : null;
    if (hand && zug.art === 'karte') {
      const p = mass.m(e.clientX, e.clientY);
      hand.pose = { ...hand.pose, tx: hand.pose.tx + p[0] - zug.p0[0], ty: hand.pose.ty + p[1] - zug.p0[1] };
      zug.p0 = p; zug.weg = 1;
      zeichnen();
      return;
    }
    if (hand && zug.art === 'karteZwei') {
      if (zeiger.size < 2) return;
      const p1 = mass.m(...mitteSchirm()), a = winkel(), d = abstandZwei();
      hand.pose = poseUm(hand.pose, zug.p0, p1, a - zug.a0, hand.fest ? 1 : d / Math.max(1, zug.d0), hand.grenzen);
      Object.assign(zug, { p0: p1, a0: a, d0: d, weg: 1 });
      zeichnen();
      return;
    }
    if (zug.art === 'schieben') {
      sicht.tx += (e.clientX - zug.x) * mass.dpr; sicht.ty += (e.clientY - zug.y) * mass.dpr;
      zug.weg += Math.hypot(e.clientX - zug.x, e.clientY - zug.y);
      zug.x = e.clientX; zug.y = e.clientY;
      zeichnen();
      return;
    }
    if (zug.art === 'kneifen') {
      if (zeiger.size < 2) return;
      const d = abstandZwei(), m = mitteZwei();
      zoomen(d / Math.max(1, zug.d0), m);
      sicht.tx += m[0] - zug.m0[0]; sicht.ty += m[1] - zug.m0[1];
      zug.d0 = d; zug.m0 = m;
      zeichnen();
      return;
    }
    const m = gezogen();
    if (!m) return;
    const alt = lokal.get(modus.k) || { x: m.x, y: m.y, w: m.w };
    if (zug.art === 'ziehen') {
      const [x, y] = mass.m(e.clientX, e.clientY);
      zug.weg += Math.hypot(x + zug.dx - alt.x, y + zug.dy - alt.y);
      lokal.set(modus.k, { ...alt, x: x + zug.dx, y: y + zug.dy });
    } else if (zug.art === 'drehen' && zeiger.size === 2) {
      lokal.set(modus.k, { ...alt, w: zug.w0 + winkel() - zug.a0 });
    }
    zeichnen();
  });
  const los = (e) => {
    zeiger.delete(e.pointerId);
    const hand = modus && modus.pose ? modus : null;
    if (hand && zug && zug.art === 'karteZwei' && zeiger.size === 1) { // one finger left: it drags on
      const [q] = [...zeiger.values()];
      zug = { art: 'karte', p0: mass.m(q.x, q.y), weg: 1 };
      return;
    }
    if (zeiger.size || !zug) return;
    const z = zug;
    zug = null;
    if (hand && (z.art === 'karte' || z.art === 'karteZwei')) { if (z.weg) handGelegt(hand, z.art === 'karte' ? 'ziehen' : 'zwei'); return; }
    if (z.art === 'kneifen') { erzaehle('karte', { etage: E.id, z: +sicht.z.toFixed(2) }); return; }
    if (z.art === 'schieben') {
      if (z.weg < TIPP) tippen(z.start.x, z.start.y);
      else erzaehle('karte', { etage: E.id, z: +sicht.z.toFixed(2), verschoben: true });
    }
  };
  leinwand.addEventListener('pointerup', los);
  leinwand.addEventListener('pointercancel', los);
  leinwand.addEventListener('wheel', (e) => { // a mouse's wheel zooms round the pointer
    e.preventDefault();
    if (!mass) return;
    zoomen(Math.pow(1.0015, -e.deltaY), [(e.clientX - mass.rect.left) * mass.dpr, (e.clientY - mass.rect.top) * mass.dpr]);
    zeichnen();
    clearTimeout(leinwand.uhr);
    leinwand.uhr = setTimeout(() => erzaehle('karte', { etage: E.id, z: +sicht.z.toFixed(2) }), 300);
  }, { passive: false });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modus && document.body.dataset.ansicht === 'karte') zu(); });

  // ---- moving a thing („Verschieben“ … „Fertig“ / „Abbrechen“) ----
  // the thing a device's „Verschieben“ moves: the plan's thing it is (the one tapped), else the device's own symbol
  function zielVon(w) {
    if (w.art === 'ding') return liste().find((m) => schluessel(m) === w.k);
    const d = geraete().find((x) => x.id === w.id);
    if (!d) return null;
    if (!d.amDing) return d;
    return (w.m && liste().find((m) => schluessel(m) === schluessel(w.m))) || liste().find((m) => m.mitGeraet === d.id && m.ziehbar) || null;
  }
  const gezogen = () => modus && modus.art === 'ziehen' && (liste().find((m) => schluessel(m) === modus.k) || geraete().find((d) => d.k === modus.k));
  function verschieben(an) {
    if (!an) { if (modus && modus.art === 'ziehen') { lokal.delete(modus.k); modus = null; } zeichnen(); return null; }
    const m = zielVon(wahl);
    if (!m || !m.ziehbar) return null;
    modus = { art: 'ziehen', k: schluessel(m), name: m.name };
    erzaehle('verschieben', { ding: m.ding || m.name, etage: E.id });
    zeichnen();
    return m;
  }
  // a place sent to the server (POST platz): „Speichert …“, then its sentence; the house is asked again
  async function senden(m, koerper) {
    let satz, gut = false;
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), ZEIT);
    try {
      const r = await fetch('platz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ab.signal,
        body: JSON.stringify({ etage: m.etage, raum: m.raum, ding: m.ding || m.name, ...koerper }) });
      const j = await r.json().catch(() => ({}));
      gut = r.ok;
      satz = j.satz || (r.ok ? 'Gespeichert.' : 'Das hat nicht geklappt.');
    } catch {
      satz = ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.';
    }
    clearTimeout(uhr);
    if (gut) await dinge.holen(); // the server places it now: the walk shows it there too
    lokal.delete(schluessel(m));
    erzaehle(gut ? (koerper.zuruecksetzen ? 'zurueckgesetzt' : 'gespeichert') : 'speicherfehler', { ding: m.ding || m.name, satz });
    zeichnen();
    return { ok: gut, satz };
  }
  function platzKoerper(m, p) {
    const u = m.umriss ? ecken({ ...m, ...p }).map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]) : undefined;
    const q = { x: p.x ?? m.x, y: p.y ?? m.y, w: p.w ?? m.w ?? 0, b: p.b ?? m.b, t: p.t ?? m.t, h: p.h ?? m.h ?? 0, umriss: u };
    erzaehle('stellen', { ding: m.ding || m.name, x: +q.x.toFixed(2), y: +q.y.toFixed(2), w: +q.w.toFixed(3), b: +(q.b ?? 0).toFixed(2), t: +(q.t ?? 0).toFixed(2), h: +(q.h ?? 0).toFixed(2) });
    return q;
  }
  async function verschiebenFertig() {
    const m = gezogen();
    if (!m) { modus = null; return { ok: true, satz: '' }; }
    modus.speichert = true;
    const p = lokal.get(modus.k);
    const a = p ? await senden(m, platzKoerper(m, p)) : { ok: true, satz: 'Es steht, wo es stand.' };
    if (a.ok) modus = null; else modus.speichert = false;
    zeichnen();
    return a;
  }
  // a size or a turn from the sheet: kept at once
  async function aendern(m, p) { lokal.set(schluessel(m), { x: m.x, y: m.y, w: m.w, b: m.b, t: m.t, h: m.h, ...p }); zeichnen(); return senden(m, platzKoerper(m, lokal.get(schluessel(m)))); }
  const zuruecksetzen = (m) => senden(m, { zuruecksetzen: true });

  // ---- laying Robert's map or the plan picture by hand ----
  const raeumeFuerKarte = () => E.raeume.filter((r) => r.fuerKarte !== false && r.umriss && r.umriss.length > 2).map((r) => r.umriss);
  const handTreffer = (hand) => (hand.art === 'karte' ? trefferVon(hand.pose, hand.boden, raeumeFuerKarte(), innen) : null);
  const handMitte = (hand) => an(poseAffin(hand.pose), hand.mitte);
  function handLog(hand, wie) {
    const p = hand.pose, t = handTreffer(hand);
    erzaehle('hand_gelegt', { wie, art: hand.art, grad: +((p.w * 180) / Math.PI).toFixed(1), m_pro_px: +p.s.toFixed(5), x: +p.tx.toFixed(2), y: +p.ty.toFixed(2), gespiegelt: p.spiegel, treffer: t == null ? null : +t.toFixed(3), etage: E.id });
  }
  async function fragen(url, init = {}, zeit = ZEIT) {
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), zeit);
    let j = {}, ok = false;
    try {
      const r = await fetch(url, { ...init, signal: ab.signal });
      j = await r.json().catch(() => ({}));
      ok = r.ok;
      if (!ok) j.satz = j.satz || 'Das hat nicht geklappt.';
    } catch {
      j = { satz: ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.', zeit: ab.signal.aborted };
    }
    clearTimeout(uhr);
    return { ok, j };
  }
  // Robert's map of the floor shown, where it lies now (else Robert's size in the floor's middle)
  async function karteLegen(bescheid = () => {}) {
    const { ok, j } = await fragen(`ausrichten/${encodeURIComponent(E.id)}?nur=jetzt`);
    if (!ok || !Array.isArray(j.boden) || !j.karte_bild) { erzaehle('hand', { an: false, art: 'karte', satz: j.satz, etage: E.id }); return { ok: false, satz: j.satz || 'Roberts Karte ließ sich nicht laden.' }; }
    const [w, h] = j.bild_px;
    let sx = 0, sy = 0;
    for (let i = 0; i < j.boden.length; i += 2) { sx += j.boden[i] + 0.5; sy += j.boden[i + 1] + 0.5; }
    const mitteK = j.boden.length ? [sx / (j.boden.length / 2), sy / (j.boden.length / 2)] : [w / 2, h / 2];
    const da = j.jetzt && j.jetzt.px_zu_m; // where the server has it lie now; none: never laid
    let pose, gesucht = null;
    if (!da) { // never laid: the server's search over the whole floor gives the start (the hand corrects it)
      bescheid('Sucht, wo sie ungefähr liegt …');
      const v = await fragen(`ausrichten/${encodeURIComponent(E.id)}`, {}, SUCHZEIT);
      gesucht = v.ok && v.j.px_zu_m;
      erzaehle('hand', { an: false, art: 'start', gefunden: !!gesucht, treffer: v.j.vorschlag && v.j.vorschlag.treffer, satz: v.j.satz, etage: E.id });
    }
    if (da || gesucht) pose = poseVon(da || gesucht);
    else {
      const pts = E.raeume.filter((r) => !r.fremd).flatMap((r) => r.umriss), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const z = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      pose = { w: 0, s: ROBERT, tx: 0, ty: 0, spiegel: false };
      const m = an(poseAffin(pose), mitteK);
      pose.tx = z[0] - m[0]; pose.ty = z[1] - m[1];
    }
    pose.s = Math.max(MIN_S, Math.min(MAX_S, pose.s));
    const b = new Image();
    b.onload = zeichnen;
    b.src = j.karte_bild;
    modus = { art: 'karte', pose, vorher: { ...pose }, b, px: [w, h], boden: j.boden, mitte: mitteK, karte: j.karte, fest: true, grenzen: [MIN_S, MAX_S], gelegt: !!da, runde: 0 };
    erzaehle('hand', { an: true, art: 'karte', gelegt: !!da, treffer: +handTreffer(modus).toFixed(3), proben: j.boden.length / 2, etage: E.id });
    wahl = null;
    zeichnen();
    return { ok: true, gelegt: !!da, gesucht: !!gesucht };
  }
  function grundrissLegen() {
    const g = (dinge.grundrissBild || {})[E.id];
    if (!g) return false;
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
    modus = { art: 'grundriss', pose, vorher: { ...pose }, b, px: [w, h], boden: [], mitte: [w / 2, h / 2], fest: false, grenzen: PLAN_S, runde: 0 };
    erzaehle('hand', { an: true, art: 'grundriss', gelegt: !!g.px_zu_m, etage: E.id });
    wahl = null;
    zeichnen();
    return true;
  }
  // a finger on the map again: a search under way is forgotten; after a snap the pose goes back to the hand's own, and
  // this release does not snap (the person did not want it there)
  function handAnfassen(hand) {
    hand.runde++;
    if (hand.einrast) { hand.pose = { ...hand.einrast.vorher }; hand.einrast = null; hand.nichtEinrasten = true; erzaehle('einrasten', { ja: false, grund: 'zurueck', etage: E.id }); blatt.hand(hand, 'Wieder, wie du sie hingelegt hast.'); }
  }
  async function handGelegt(hand, wie) {
    handLog(hand, wie);
    zeichnen();
    if (hand.art !== 'karte') { blatt.hand(hand, 'Zieh ihn mit einem Finger, mit zweien drehen und vergrößern.'); return; }
    if (hand.nichtEinrasten) { hand.nichtEinrasten = false; blatt.hand(hand, 'Liegt, wie du sie hingelegt hast.'); return; }
    const runde = ++hand.runde, p = hand.pose;
    blatt.hand(hand, 'Sucht, wo sie genau passt …', 'laeuft');
    const von = [p.w, p.s, p.tx, p.ty].map((x) => x.toFixed(6)).join(',') + ',' + (p.spiegel ? 1 : 0);
    const { ok, j } = await fragen(`ausrichten/${encodeURIComponent(E.id)}?von=${von}`, {}, SUCHZEIT);
    if (modus !== hand || hand.runde !== runde) return; // moved meanwhile, or ended
    if (!ok) { erzaehle('einrasten', { ja: false, grund: j.zeit ? 'zeit' : 'fehler', satz: j.satz, etage: E.id }); blatt.hand(hand, `Liegt, wie du sie hingelegt hast. ${j.satz}`, 'fehler'); return; }
    const e = j.einrasten || {};
    erzaehle('einrasten', { ja: !!e.ja, grund: e.grund || '', treffer: j.vorschlag && j.vorschlag.treffer, vorher: e.vorher, weg_m: e.weg_m, grad: e.grad, abdeckung: e.abdeckung, abstand: e.abstand, etage: E.id });
    if (!e.ja) { blatt.hand(hand, 'Liegt, wie du sie hingelegt hast.'); return; }
    hand.einrast = { vorher: { ...hand.pose } };
    hand.pose = poseVon(j.px_zu_m);
    handLog(hand, 'eingerastet');
    zeichnen();
    blatt.hand(hand, 'Eingerastet: Sie liegt auf den Wänden.', 'fertig');
  }
  function spiegeln() {
    const hand = modus;
    if (!hand || !hand.pose) return;
    hand.runde++; hand.einrast = null;
    const c = handMitte(hand);
    hand.pose = { ...hand.pose, spiegel: !hand.pose.spiegel };
    const n = handMitte(hand);
    hand.pose.tx += c[0] - n[0]; hand.pose.ty += c[1] - n[1];
    handGelegt(hand, 'spiegeln');
  }
  function handAbbrechen() {
    const hand = modus;
    if (!hand || !hand.pose) return;
    erzaehle('hand', { an: false, art: hand.art, verworfen: true, etage: E.id });
    modus = null;
    zeichnen();
  }
  // „Fertig“: the pose kept as three tie points (Robert's map: POST ausrichten; the plan picture: its lage)
  async function handFertig() {
    const hand = modus;
    if (!hand || !hand.pose) return { ok: true };
    hand.runde++;
    hand.speichert = true;
    const a = poseAffin(hand.pose), [w, h] = hand.px;
    const passpunkte = [[0, 0], [w, 0], [0, h]].map((p) => ({ px: p, m: an(a, p).map((x) => +x.toFixed(4)) }));
    let antwort;
    if (hand.art === 'karte') {
      const t = handTreffer(hand);
      const rk = { sauger: hand.karte.sauger, karte: hand.karte.karte, bild_px: [w, h], m_pro_px: +hand.pose.s.toFixed(5), gespiegelt: hand.pose.spiegel,
        treffer: +t.toFixed(3), hinweis: `von Hand ausgerichtet ${new Date().toISOString().slice(0, 10)}`, passpunkte };
      antwort = await fragen(`ausrichten/${encodeURIComponent(E.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vorschlag: rk }) });
      erzaehle('uebernommen', { gut: antwort.ok, satz: antwort.j.satz, treffer: rk.treffer, etage: E.id });
    } else {
      antwort = await fragen(`grundriss/${encodeURIComponent(E.id)}/lage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passpunkte }) });
      erzaehle('grundriss_gelegt', { gut: antwort.ok, satz: antwort.j.satz, m_pro_px: +hand.pose.s.toFixed(5), etage: E.id });
    }
    hand.speichert = false;
    if (antwort.ok) {
      modus = null;
      if (hand.art === 'karte' && !dinge.ebenen.karte) dinge.ebene('karte', true); // there it lies, to see
      if (hand.art === 'grundriss' && !dinge.ebenen.grundriss) dinge.ebene('grundriss', true);
      await dinge.holen(); // the server lays the map anew: the furniture follows
    }
    zeichnen();
    return { ok: antwort.ok, satz: antwort.j.satz || (antwort.ok ? 'Gespeichert.' : 'Das hat nicht geklappt.') };
  }

  // ---- the sheet and Robert's new map ----
  const blatt = blattStarten({ haus, dinge, erzaehle, innen, exportieren, karte: {
    get E() { return E; }, get modus() { return modus; }, get wahl() { return wahl; }, live, schluessel, liste, geraete, zielVon,
    zeichnen, zu, etageZeigen, ohneWahl: () => { wahl = null; zeichnen(); }, geraetWaehlen, dingWaehlen, raumWaehlen, imBlick, verschieben, verschiebenFertig, aendern, zuruecksetzen,
    karteLegen, grundrissLegen, handFertig, handAbbrechen, spiegeln, hinein: (i) => hinein(E, i, { z: sicht.z, tx: sicht.tx, ty: sicht.ty }),
    raumZuGeraet: (d) => E.raeume.findIndex((r) => !r.fremd && innen([d.x, d.y], r.umriss)),
  } });
  const frage = blatt.frage;

  window.addEventListener('resize', zeichnen);
  setInterval(() => { // the map follows the newest places and states, the sheet its thing's state
    if (document.body.dataset.ansicht !== 'karte') return;
    blatt.takt();
    if (!zug && !(modus && modus.pose && zeiger.size)) zeichnen();
  }, 500);
  ablageStarten({ haus, dinge, erzaehle, innen, tok }); // an admin's page keeps each floor's list for Homes
  chipsZeigen();

  // a link from Homes (?raum=<Homes' area>, its old ?einrichten=raeume&raum=… too): that room's sheet on its floor,
  // once the devices are there
  const link = new URLSearchParams(location.search).get('raum');
  let verlinkt = !link;
  setInterval(() => {
    if (verlinkt || dinge.erreichbar !== true) return;
    verlinkt = true;
    for (const e of haus.etagen) e.raeume.forEach((r, i) => { const hr = dinge.raumVonPlan(e.id, i); if (!verlinkt || !hr || hr.id !== link) return; verlinkt = 'gefunden'; etageZeigen(e.id); raumWaehlen(i); });
    erzaehle('verlinkt', { raum: link, gefunden: verlinkt === 'gefunden' });
  }, 300);

  // a screen point a finger reaches the map at: no sheet, card or button over it
  const frei = (q) => document.elementFromPoint(q.x, q.y) === leinwand;
  window.rundgangKarte = {
    get etage() { return E.id; },
    get zoom() { return { ...sicht }; },
    get wahl() { return wahl && { ...wahl, m: undefined }; },
    get modus() { return modus && { art: modus.art, k: modus.k || null, speichert: !!modus.speichert, eingerastet: !!modus.einrast }; },
    get liste() { return liste(); },
    get geraete() { return geraete(); },
    get symbole() { return symbole.map((q) => ({ id: q.d.id, name: q.d.name, x: q.x / mass.dpr, y: q.y / mass.dpr, r: SYMBOL })); },
    get etiketten() { return etiketten; },
    get zeichnung() { return zeichnung && zeichnungJson(zeichnung); },
    get gezeichnet() {
      return { ...(leinwand.gezeichnet || {}), karte: !!(dinge.ebenen.karte && roberts()), wlan: !!(dinge.ebenen.wlan && (dinge.wlan || {})[E.id]),
        grundriss: !!(dinge.ebenen.grundriss && grundrissBild()), geraete: symbole.map((q) => q.d.id), dinge: gemalt };
    },
    // where a device's symbol, a room's middle, a thing (a point a finger takes) or a metre point is on the screen
    symbol(id) { const q = symbole.find((x) => x.d.id === id); return q && { x: mass.rect.left + q.x / mass.dpr, y: mass.rect.top + q.y / mass.dpr }; },
    raum(name) {
      const r = E.raeume.find((x) => x.name === name || x.anzeige === name);
      if (!r || !mass) return null;
      let best = null; // a point of the room no thing or symbol covers, nearest its middle
      const [mx, my] = mitte(r.umriss);
      for (let k = 0; k < 400 && !best; k++) {
        const a = k * 2.4, d = 0.04 * Math.sqrt(k), p = [mx + Math.cos(a) * d, my + Math.sin(a) * d], q = this.aufSchirm(p);
        if (innen(p, r.umriss) && !symbolBei(q.x, q.y) && !dingBei(p) && frei(q)) best = q;
      }
      return best;
    },
    ding(name) {
      const m = liste().find((x) => x.ding === name) || liste().find((x) => x.name === name);
      if (!m || !mass) return null;
      const poly = ecken(m), xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
      let fassen = null, d = Infinity;
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
        const p = [Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 12, Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 12], q = this.aufSchirm(p);
        const sy = symbolBei(q.x, q.y), t = (!sy || sy.id === m.mitGeraet) && dingBei(p); // its own device's symbol takes the same tap
        if (t && schluessel(t) === schluessel(m) && frei(q) && Math.hypot(p[0] - m.x, p[1] - m.y) < d) { d = Math.hypot(p[0] - m.x, p[1] - m.y); fassen = q; }
      }
      return fassen && { ...fassen, m: { ding: m.ding, x: m.x, y: m.y, w: m.w, b: m.b, t: m.t, h: m.h, ziehbar: m.ziehbar } };
    },
    aufSchirm(p) { const [x, y] = mass.px(p); return { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr, mPx: mass.s / mass.dpr }; },
    // an empty spot of the map (outside every room), for a tap that closes the sheet
    leer() {
      for (let y = mass.rect.bottom - 6; y > mass.rect.top; y -= 6) for (let x = mass.rect.left + 6; x < mass.rect.right; x += 6) {
        const p = mass.m(x, y);
        if (raumBei(p) < 0 && !symbolBei(x, y) && !dingBei(p) && frei({ x, y })) return { x, y };
      }
      return null;
    },
    // laying by hand: the pose, its share in the rooms, where the map's floor's middle is on the screen
    get hand() {
      if (!modus || !modus.pose) return null;
      const [x, y] = mass.px(handMitte(modus));
      return { art: modus.art, pose: { ...modus.pose }, treffer: handTreffer(modus), eingerastet: !!modus.einrast,
        mitte: { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr }, affin: poseAffin(modus.pose) };
    },
    farbeBei(p) { const [x, y] = mass.px(p), d = cx.getImageData(Math.round(x), Math.round(y), 1, 1).data; return [d[0], d[1], d[2], d[3]]; },
    get flaeche() { const r = leinwand.getBoundingClientRect(); return { oben: r.top, unten: r.bottom, links: r.left, rechts: r.right }; },
  };
  return {
    zeichnen,
    get etage() { return E; },
    // back from the walk: the floor, the zoom and the room's sheet it was entered from
    zurueck(e, i, s) {
      document.body.dataset.ansicht = 'karte';
      E = e; Object.assign(sicht, s || { z: 1, tx: 0, ty: 0 });
      chipsZeigen();
      if (i >= 0) raumWaehlen(i); else zeichnen();
      erzaehle('karte', { etage: E.id, z: sicht.z, zurueck: true });
    },
  };
}
