// Rundgang: walk through the house in first person (laib-apps#37).
// The plan (haus.json) is in metres, x to the right along the front, y from the
// front to the back. In three.js: X = x, Y = height, Z = -y (seen from above the
// plan is not mirrored). blick (the view) in degrees: 0 looks to the back (+y),
// 90 to the right (+x).
//
// The program tells what it does: one JSON line per event behind '[rundgang]'
// (start, raum, etage, treppe, wand, fehler) and a 'stand' line every second;
// window.rundgang is the hook for tests.
import * as THREE from './three.min.js';
import { dingeStarten } from './dinge.js';
import { draufsichtStarten } from './draufsicht.js';
import { exportStarten } from './export.js';

const AUGE = 1.65; // eye height above the floor one stands on
const RADIUS = 0.2; // a person, seen from above
const TEMPO = 1.4; // m/s walking
const DREHEN = 1.8; // rad/s with the arrow keys
const RAUMHOEHE = 2.5; // a room with a floor of its own and no ceiling given (issue: assumed 2.5 m)

function erzaehle(ereignis, felder = {}) {
  console.debug('[rundgang]', JSON.stringify({ t: Date.now(), ereignis, ...felder }));
}

// ---------- plane geometry (plan coordinates) ----------

function innen([x, y], poly) {
  let drin = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) drin = !drin;
  }
  return drin;
}

function abstandZurStrecke([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function abstandZumRand(p, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, abstandZurStrecke(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

function flaeche(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

function rahmen(poly) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// the point inside a room farthest from its edges (for its name and for the start)
function mitte(poly) {
  const r = rahmen(poly), schritt = Math.max(0.05, Math.min(r.x1 - r.x0, r.y1 - r.y0) / 24);
  let best = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], weit = -1;
  for (let x = r.x0 + schritt / 2; x < r.x1; x += schritt) {
    for (let y = r.y0 + schritt / 2; y < r.y1; y += schritt) {
      if (!innen([x, y], poly)) continue;
      const d = abstandZumRand([x, y], poly);
      if (d > weit) { weit = d; best = [x, y]; }
    }
  }
  return best;
}

// Sutherland–Hodgman against one axis-parallel half-plane: keep the side where
// sign * (p[achse] - wert) <= 0
function schneide(poly, achse, wert, sign) {
  const drin = (p) => sign * (p[achse] - wert) <= 1e-9;
  const aus = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (drin(a)) aus.push(a);
    if (drin(a) !== drin(b)) {
      const t = (wert - a[achse]) / (b[achse] - a[achse]);
      aus.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return aus.length >= 3 && flaeche(aus) > 1e-4 ? aus : null;
}

function schneideAlle(poly, grenzen) {
  for (const [achse, wert, sign] of grenzen) {
    if (!poly) return null;
    poly = schneide(poly, achse, wert, sign);
  }
  return poly;
}

// ---------- the plan, read once into what the walk needs ----------

const NAMEN = { keller: 'Keller', kg: 'Keller', erdgeschoss: 'Erdgeschoss', eg: 'Erdgeschoss', '1_og': '1 OG', og: '1 OG', '2_og': '2 OG', dg: 'Dachgeschoss' };

function etagenName(g) {
  return g.name || NAMEN[g.id] || g.id;
}

function raumName(n) {
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : '';
}

// a slope of the roof in a room: its height above the room's floor at y, and where it holds
function schraege(s) {
  const y0 = Math.min(s.von_y, s.bis_y), y1 = Math.max(s.von_y, s.bis_y);
  const hoehe = (y) => s.hoehe_bei_von_y_m + ((y - s.von_y) * (s.hoehe_bei_bis_y_m - s.hoehe_bei_von_y_m)) / (s.bis_y - s.von_y);
  const x0 = s.gilt_fuer_x_von ?? -Infinity, x1 = s.gilt_fuer_x_bis ?? Infinity;
  return { y0, y1, x0, x1, hoehe };
}

// the ceiling of a room as pieces: flat ones (h a number) and sloped ones (h a function of y)
function deckenStuecke(raum) {
  let flach = [raum.umriss];
  const schraeg = [];
  for (const s of raum.schraegen) {
    const neu = [];
    for (const p of flach) {
      const innerhalb = schneideAlle(p, [[1, s.y0, -1], [1, s.y1, 1], [0, s.x0, -1], [0, s.x1, 1]]);
      if (innerhalb) schraeg.push({ umriss: innerhalb, s });
      for (const rest of [
        [[1, s.y0, 1]], [[1, s.y1, -1]],
        [[1, s.y0, -1], [1, s.y1, 1], [0, s.x0, 1]], [[1, s.y0, -1], [1, s.y1, 1], [0, s.x1, -1]],
      ]) {
        const r = schneideAlle(p, rest);
        if (r) neu.push(r);
      }
    }
    flach = neu;
  }
  const decke = raum.decke;
  return [
    ...flach.map((umriss) => ({ umriss, hoehe: () => decke })),
    ...schraeg.map(({ umriss, s }) => ({ umriss, hoehe: (y) => Math.min(decke, raum.boden + s.hoehe(y)) })),
  ];
}

function lesen(plan) {
  const etagen = plan.geschosse.map((g) => {
    const boden = g.boden_m ?? 0, oben = boden + (g.hoehe_m ?? 2.5);
    const mitDecken = (g.raeume || []).some((r) => r.decke_abs_m != null);
    const raeume = (g.raeume || []).map((r) => {
      const eigen = r.boden_m != null;
      const rb = eigen ? r.boden_m : boden;
      const begehbar = r.begehbar !== false && !/^hohlraum/i.test(r.name || '');
      return {
        name: r.name || '', umriss: r.umriss, boden: rb, begehbar, aussen: begehbar && r.aussen === true, farben: r.farben || null,
        // in the open (`aussen`: a terrace, a balcony), or on a floor whose rooms name their ceilings one without: no ceiling
        offen: begehbar && (r.aussen === true || (mitDecken && r.decke_abs_m == null)),
        decke: r.decke_abs_m ?? (eigen ? rb + RAUMHOEHE : oben),
        schraegen: (r.dachschraege || []).map(schraege),
        flaeche: flaeche(r.umriss),
      };
    });
    const e = { id: g.id, name: etagenName(g), boden, oben, raeume, waende: [], treppen: [], roh: g };
    e.min = Math.min(boden, ...raeume.map((r) => r.boden));
    e.max = Math.max(oben, ...raeume.filter((r) => !r.offen && r.begehbar).map((r) => r.decke));
    return e;
  });
  const etage = (id) => etagen.find((e) => e.id === id);
  for (const e of etagen) {
    e.waende = (e.roh.waende || []).map((w) => wand(e, w));
    for (const t of e.roh.tueren || []) oeffnung(e, t, true);
    for (const f of e.roh.fenster || []) oeffnung(e, f, false);
    for (const w of e.waende) w.stuecke = stuecke(w, e);
  }
  // a stair is in the floor it is written in and in the floors it joins; walking onto it goes to the other one
  for (const g of plan.geschosse) {
    for (const t of g.treppen || []) {
      for (const [hier, dort] of [[t.von, t.nach], [t.nach, t.von]]) {
        const e = etage(hier);
        if (e && etage(dort) && !e.treppen.some((x) => x.ziel === dort && JSON.stringify(x.umriss) === JSON.stringify(t.umriss))) {
          e.treppen.push({ umriss: t.umriss, ziel: dort });
        }
      }
    }
  }
  // stairs that overlap on a floor are one stairwell: stepping onto any part offers all of its floors
  // (in a real house the stair down to the cellar runs under the stair up)
  for (const e of etagen) {
    for (const t of e.treppen) {
      const r = rahmen(t.umriss);
      t.ziele = [...new Set(e.treppen.filter((o) => {
        const q = rahmen(o.umriss);
        return Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) > 0.01 && Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) > 0.01;
      }).map((o) => o.ziel))];
    }
  }
  const alle = etagen.flatMap((e) => [...e.raeume.map((r) => r.umriss), ...e.waende.map((w) => [w.a, w.b])]).flat();
  const grenzen = rahmen(alle.length ? alle : [[0, 0], [1, 1]]);
  return { etagen, etage, grenzen };
}

function bodenBei(e, p) {
  const r = e.raeume.find((r) => r.begehbar && innen(p, r.umriss));
  return r ? r.boden : null;
}

function wand(e, w) {
  const [ax, ay] = w.a, [bx, by] = w.b, l = Math.hypot(bx - ax, by - ay) || 1e-6;
  const u = [(bx - ax) / l, (by - ay) / l];
  return { id: w.id || '', a: w.a, b: w.b, l, u, n: [-u[1], u[0]], d: w.dicke_m ?? 0.2, glas: w.glas === true, farbe: w.farbe, art: w.art,
    kamin: /kamin|schornstein/i.test(w.id || ''), oeffnungen: [], lo: e.min, hi: e.max };
}

// the room on one side of a wall at s along it (k: +1 the side of its normal), or null
function raumAn(e, w, s, k) {
  const p = [w.a[0] + w.u[0] * s + k * w.n[0] * (w.d / 2 + 0.15), w.a[1] + w.u[1] * s + k * w.n[1] * (w.d / 2 + 0.15)];
  return e.raeume.find((r) => innen(p, r.umriss)) || null;
}

// the ceiling's height over a point of a room
function deckeBei(r, [x, y]) {
  return Math.min(r.decke, ...deckenStuecke(r).filter((st) => innen([x, y], st.umriss)).map((st) => st.hoehe(y)));
}

// a door or a window, cut into its wall; its sill and lintel from the higher floor on either side
function oeffnung(e, o, tuer) {
  const kandidaten = e.waende.filter((w) => w.id === o.an_wand);
  if (!kandidaten.length || !o.pos) return;
  const w = kandidaten.reduce((a, b) => (abstandZurStrecke(o.pos, a.a, a.b) <= abstandZurStrecke(o.pos, b.a, b.b) ? a : b));
  const s = (o.pos[0] - w.a[0]) * w.u[0] + (o.pos[1] - w.a[1]) * w.u[1];
  const halb = (o.breite_m ?? 0.9) / 2, weg = w.d / 2 + 0.15;
  const seiten = [1, -1].map((k) => bodenBei(e, [o.pos[0] + k * weg * w.n[0], o.pos[1] + k * weg * w.n[1]])).filter((b) => b != null);
  const basis = seiten.length ? Math.max(...seiten) : e.boden;
  const unten = tuer ? basis : basis + (o.bruestung_m ?? 0.9);
  const auf = { s0: s - halb, s1: s + halb, unten, oben: Math.min(w.hi, unten + (o.hoehe_m ?? (tuer ? 2.0 : 1.2))), tuer };
  if (tuer && o.farbe && o.art !== 'schiebetuer') auf.fluegel = { farbe: o.farbe, angel: o.angel || [w.a[0] + w.u[0] * (s - halb), w.a[1] + w.u[1] * (s - halb)],
    nach: o.oeffnet_nach || w.n, breite: halb * 2 }; // a door the plan gives a colour: its leaf, standing open
  if (tuer && o.art === 'schiebetuer') { // glass; one leaf slid open over the other (`fluegel_pos`: the open one's middle)
    const f = o.fluegel_pos ? (o.fluegel_pos[0] - w.a[0]) * w.u[0] + (o.fluegel_pos[1] - w.a[1]) * w.u[1] : s + halb / 2;
    auf.schiebe = f >= s ? [s - halb, s] : [s, s + halb]; // the fixed half, glass
  }
  w.oeffnungen.push(auf);
}

// the solid parts of a wall along its length: between the openings full height, at an opening below and above it;
// a sliding door's fixed half and a glass wall are glass, a wall around a room in the open a railing
function stuecke(w, e) {
  const ab = [...w.oeffnungen].sort((a, b) => a.s0 - b.s0);
  const aus = [];
  let s = 0;
  for (const o of ab) {
    const s0 = Math.max(0, o.s0), s1 = Math.min(w.l, o.s1);
    if (s1 <= s0) continue;
    if (s0 > s) aus.push({ s0: s, s1: s0, unten: w.lo, oben: w.hi, fest: true });
    if (o.unten > w.lo + 0.01) aus.push({ s0, s1, unten: w.lo, oben: o.unten, fest: !o.tuer });
    if (o.oben < w.hi - 0.01) aus.push({ s0, s1, unten: o.oben, oben: w.hi, fest: false });
    if (!o.tuer) aus.push({ s0, s1, unten: o.unten, oben: o.oben, glas: true, fest: true });
    if (o.schiebe) {
      const [f0, f1] = o.schiebe;
      aus.push({ s0: f0, s1: f1, unten: o.unten, oben: o.oben, glas: true, fest: true });
      aus.push({ s0: f0, s1: f1, unten: o.unten, oben: o.oben, glas: true, fest: false, versatz: 0.05 }); // the open leaf
    }
    s = Math.max(s, s1);
  }
  if (s < w.l) aus.push({ s0: s, s1: w.l, unten: w.lo, oben: w.hi, fest: true });
  return aus.flatMap((st) => (st.glas ? [st] : glasUndBruestung(w, e, st)));
}

// a solid piece of a glass wall is glass up to just under the ceiling beside it; along a room in the open
// (with nothing closed on the other side) a solid wall is a railing: a low kerb, glass up to one metre
function glasUndBruestung(w, e, st) {
  if (w.glas) {
    const m = (st.s0 + st.s1) / 2, zu = [1, -1].map((k) => raumAn(e, w, m, k)).filter((r) => r && r.begehbar && !r.offen);
    const p = [w.a[0] + w.u[0] * m, w.a[1] + w.u[1] * m];
    const oben = zu.length ? Math.min(...zu.map((r) => deckeBei(r, p))) - 0.08 : w.hi;
    if (oben <= st.unten + 0.05) return [st];
    return [{ ...st, oben: Math.min(st.oben, oben), glas: true, rahmen: true }, ...(oben < st.oben - 0.01 ? [{ ...st, unten: oben }] : [])];
  }
  const aus = [];
  const art = (s) => { // the open room, when one side is in the open and the other not a closed room
    const [r1, r2] = [raumAn(e, w, s, 1), raumAn(e, w, s, -1)];
    const zu = (r) => r && r.begehbar && !r.aussen;
    return r1 && r1.aussen && !zu(r2) ? r1 : r2 && r2.aussen && !zu(r1) ? r2 : null;
  };
  const laeufe = [];
  for (let s = st.s0; s < st.s1 - 0.001; s += 0.25) {
    const bis = Math.min(s + 0.25, st.s1), r = art((s + bis) / 2), letzt = laeufe[laeufe.length - 1];
    if (letzt && letzt.r === r) letzt.s1 = bis;
    else laeufe.push({ s0: s, s1: bis, r });
  }
  for (const { s0, s1, r } of laeufe) {
    if (!r) { aus.push({ ...st, s0, s1 }); continue; }
    aus.push({ ...st, s0, s1, oben: Math.min(st.oben, r.boden + 0.12) });
    aus.push({ ...st, s0, s1, unten: r.boden + 0.12, oben: r.boden + 1.0, glas: true, rahmen: true, fest: true, gelaender: true });
  }
  return aus;
}

// ---------- colours: the household's tokens (gestaltung), the light set for the house itself ----------

function farben() {
  const probe = document.createElement('div');
  probe.dataset.theme = 'light';
  document.body.appendChild(probe);
  const css = getComputedStyle(probe), c = (n) => new THREE.Color(css.getPropertyValue(n).trim());
  const f = { bg: c('--bg'), panel: c('--panel'), ink: c('--ink'), muted: c('--muted'), faint: c('--faint'), accent: c('--accent'), ok: c('--ok'), warn: c('--warn') };
  probe.remove();
  const mix = (a, b, t) => a.clone().lerp(b, t);
  return {
    himmel: f.bg.clone().offsetHSL(0, 0.35, -0.06), wand: mix(f.panel, f.warn, 0.04), decke: mix(f.panel, f.muted, 0.04),
    boden: (i) => mix(f.bg, f.warn, 0.26 + 0.06 * (i % 3)), kamin: mix(f.accent, f.bg, 0.3),
    treppe: mix(f.bg, f.accent, 0.42), glas: mix(f.bg, f.ok, 0.15), garten: mix(f.ok, f.bg, 0.38), leer: f.faint,
    // the sky from the household's own blue-grey (--bg's hue, more of it): deeper above, light at the horizon
    himmelOben: f.bg.clone().offsetHSL(0, 0.5, -0.24), himmelMitte: f.bg.clone().offsetHSL(0, 0.45, -0.12), hecke: mix(f.ok, f.bg, 0.35),
    handlauf: mix(f.muted, f.ink, 0.3), licht: mix(f.panel, f.bg, 0.3), lichtBoden: mix(f.panel, f.muted, 0.3),
    kante: f.muted.clone(), schrift: '#' + f.ink.getHexString(), schild: '#' + f.panel.getHexString(),
    token: f, // the light set itself, for the furniture's materials (dinge.js)
  };
}

// ---------- the 3D world ----------

function flaecheMesh(umriss, material, hoehe, unten = false) {
  const form = new THREE.Shape(umriss.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ShapeGeometry(form);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, hoehe(pos.getX(i), -pos.getZ(i)));
  geo.computeVertexNormals();
  if (unten) {
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  return new THREE.Mesh(geo, material);
}

function schild(text, f) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d'), px = 56;
  ctx.font = `600 ${px}px system-ui, sans-serif`;
  const breit = Math.ceil(ctx.measureText(text).width) + px;
  c.width = breit; c.height = px * 1.7;
  ctx.font = `600 ${px}px system-ui, sans-serif`;
  ctx.fillStyle = f.schild; ctx.globalAlpha = 0.82;
  ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, px * 0.5); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = f.schrift; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.9 }));
  const h = 0.26;
  sp.scale.set((h * c.width) / c.height, h, 1);
  return sp;
}

// ---------- the rooms' own colours (haus.json `farben`): flat, with a hint of stone, brick, wood or tiles ----------

const MUSTER = { stein: 1.0, ziegel: 0.5, holz: 1.2, fliese: 0.6, mosaik: 0.2, platten: 0.6 }; // metres one picture covers

// one picture of a surface, 128 px: the colour, a little lighter and darker in its pattern; the same every time
function musterBild(art, farbe) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), basis = new THREE.Color(farbe);
  c.width = c.height = 128;
  let saat = 7;
  const zufall = () => ((saat = (saat * 16807) % 2147483647) / 2147483647);
  const ton = (d) => '#' + basis.clone().offsetHSL(0, 0, d).getHexString();
  x.fillStyle = ton(0);
  x.fillRect(0, 0, 128, 128);
  const fugen = (d) => { x.fillStyle = ton(d); };
  if (art === 'ziegel' || art === 'holz' || art === 'stein') {
    const zeile = art === 'ziegel' ? 16 : art === 'holz' ? 21.3 : 0;
    for (let y = 0, i = 0; y < 128; i++) {
      const h = zeile || 14 + Math.floor(zufall() * 18), versatz = art === 'ziegel' ? (i % 2) * 32 : -Math.floor(zufall() * 60);
      for (let xx = versatz; xx < 128;) {
        const b = art === 'ziegel' ? 64 : art === 'holz' ? 70 + Math.floor(zufall() * 58) : 18 + Math.floor(zufall() * 42);
        x.fillStyle = ton((zufall() - 0.5) * (art === 'holz' ? 0.04 : 0.06));
        x.fillRect(xx, y, b, h);
        fugen(art === 'ziegel' ? 0.05 : -0.05);
        x.fillRect(xx, y, art === 'holz' ? 1 : 2, h);
        xx += b;
      }
      fugen(art === 'ziegel' ? 0.05 : -0.05);
      x.fillRect(0, y, 128, art === 'holz' ? 1 : 2);
      y += h;
    }
  } else if (art === 'fliese' || art === 'platten' || art === 'mosaik') {
    const n = art === 'mosaik' ? 8 : 1, z = 128 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = ton((zufall() - 0.5) * (art === 'mosaik' ? 0.12 : 0.03)); x.fillRect(i * z, j * z, z, z); }
    if (art === 'platten') for (let k = 0; k < 400; k++) { x.fillStyle = ton((zufall() - 0.5) * 0.08); x.fillRect(zufall() * 128, zufall() * 128, 2, 2); }
    fugen(-0.1);
    for (let i = 0; i < n; i++) { x.fillRect(i * z, 0, art === 'mosaik' ? 1.5 : 2, 128); x.fillRect(0, i * z, 128, art === 'mosaik' ? 1.5 : 2); }
  }
  return c;
}

// a material in a colour and pattern, for a surface `breit` × `hoch` metres (repeat: 0 0 for floors in plan metres)
function stoffe() {
  const bilder = new Map(), schon = new Map();
  return (farbe, art, breit = 1, hoch = 1, flach = false) => {
    const t = MUSTER[art], key = [farbe, art, breit.toFixed(1), hoch.toFixed(1), flach].join('|');
    if (schon.has(key)) return schon.get(key);
    let map = null;
    if (t) {
      if (!bilder.has(farbe + art)) bilder.set(farbe + art, musterBild(art, farbe));
      map = new THREE.CanvasTexture(bilder.get(farbe + art));
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(flach ? 1 / t : breit / t, flach ? 1 / t : hoch / t);
    }
    const m = new THREE.MeshLambertMaterial({ color: t ? 0xffffff : farbe, map, side: flach ? THREE.DoubleSide : THREE.FrontSide });
    m.userData.farbe = farbe; // the 3D file takes the colour, not the pattern (export.js)
    schon.set(key, m);
    return m;
  };
}

let farbenCache = null;
function bauen(haus, f) {
  farbenCache = f;
  const stoff = stoffe();
  const m = {
    wand: new THREE.MeshLambertMaterial({ color: f.wand }),
    decke: new THREE.MeshLambertMaterial({ color: f.decke, emissive: f.decke.clone().multiplyScalar(0.12), side: THREE.DoubleSide }),
    kamin: new THREE.MeshLambertMaterial({ color: f.kamin }),
    treppe: new THREE.MeshLambertMaterial({ color: f.treppe, side: THREE.DoubleSide }),
    glas: new THREE.MeshBasicMaterial({ color: f.glas, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    garten: new THREE.MeshLambertMaterial({ color: f.garten, side: THREE.DoubleSide }),
    hecke: new THREE.MeshLambertMaterial({ color: f.hecke }),
    handlauf: new THREE.MeshLambertMaterial({ color: f.handlauf }),
    leer: new THREE.MeshLambertMaterial({ color: f.leer, side: THREE.DoubleSide }),
    boden: [0, 1, 2].map((i) => new THREE.MeshLambertMaterial({ color: f.boden(i), side: THREE.DoubleSide })),
  };
  const kante = new THREE.LineBasicMaterial({ color: f.kante, transparent: true, opacity: 0.7 });
  // a wall's faces in the colour of the room each looks into (+z of the box looks to the side -n), a wall's own
  // colour (a Kamin in stone) on all of them
  const wandStoffe = (e, w, s, lang, hoch) => {
    const fallback = w.kamin ? m.kamin : m.wand;
    if (w.farbe) return stoff(w.farbe, w.art, lang, hoch);
    const seite = (k) => { const r = raumAn(e, w, s, k), fa = r && r.farben; return fa && fa.wand ? stoff(fa.wand, fa.wand_art, lang, hoch) : fallback; };
    return [fallback, fallback, fallback, fallback, seite(-1), seite(1)];
  };
  // a room's accents on a wall (`farben.akzente`: a stone wall, a dark section, a band, tiles over the worktop),
  // laid on its solid pieces a few millimetres into the room
  const akzente = (gruppe, e, w, st) => {
    for (const k of [1, -1]) {
      const r = raumAn(e, w, (st.s0 + st.s1) / 2, k);
      for (const a of (r && r.farben && r.farben.akzente) || []) {
        if (a.wand !== w.id) continue;
        const s0 = Math.max(st.s0, a.von_m ?? 0), s1 = Math.min(st.s1, a.bis_m ?? w.l);
        const z0 = Math.max(st.unten, r.boden + (a.unten_m ?? 0)), z1 = Math.min(st.oben, r.boden + (a.oben_m ?? 99));
        if (s1 - s0 < 0.01 || z1 - z0 < 0.01) continue;
        const platte = new THREE.Mesh(new THREE.PlaneGeometry(s1 - s0, z1 - z0), stoff(a.farbe, a.art, s1 - s0, z1 - z0));
        const s = (s0 + s1) / 2, weg = w.d / 2 + 0.004;
        platte.position.set(w.a[0] + w.u[0] * s + k * w.n[0] * weg, (z0 + z1) / 2, -(w.a[1] + w.u[1] * s + k * w.n[1] * weg));
        platte.rotation.y = Math.atan2(w.u[1], w.u[0]) + (k > 0 ? Math.PI : 0);
        platte.userData.gltf = { teil: 'wand', wand: w.id };
        gruppe.add(platte);
      }
    }
  };
  // a railing's handrail on its glass, and a post at each end and every 1.2 m
  const gelaender = (gruppe, w, st) => {
    const lang = st.s1 - st.s0, n = Math.max(1, Math.ceil(lang / 1.2)), stab = (s, b, h, t, z) => {
      const k = new THREE.Mesh(new THREE.BoxGeometry(b, h, t), m.handlauf);
      k.position.set(w.a[0] + w.u[0] * s, z, -(w.a[1] + w.u[1] * s));
      k.rotation.y = Math.atan2(w.u[1], w.u[0]);
      k.userData.gltf = { teil: 'wand', wand: w.id };
      gruppe.add(k);
    };
    stab((st.s0 + st.s1) / 2, lang, 0.045, 0.07, st.oben + 0.022);
    for (let i = 0; i <= n; i++) stab(st.s0 + (lang * i) / n, 0.04, st.oben - st.unten, 0.04, (st.unten + st.oben) / 2);
    handlaeufe++;
  };
  // a door's leaf in its own colour (haus.json `tueren[].farbe`), open at a right angle to where it opens, from its hinge
  const fluegel = (gruppe, o) => {
    const { angel, nach, breite, farbe } = o.fluegel, l = Math.hypot(nach[0], nach[1]) || 1, d = [nach[0] / l, nach[1] / l];
    const blatt = new THREE.Mesh(new THREE.BoxGeometry(breite - 0.02, o.oben - o.unten - 0.01, 0.04), stoff(farbe, null, 1, 1));
    blatt.position.set(angel[0] + d[0] * (breite / 2), (o.unten + o.oben) / 2, -(angel[1] + d[1] * (breite / 2)));
    blatt.rotation.y = Math.atan2(d[1], d[0]);
    blatt.userData.gltf = { teil: 'wand', wand: 'Türblatt' };
    gruppe.add(mitKante(blatt));
    tuerfluegel++;
  };
  const mitKante = (mesh) => {
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), kante));
    return mesh;
  };
  const g = haus.grenzen, schilder = [];
  let handlaeufe = 0, schatten = 0, tuerfluegel = 0;
  for (const e of haus.etagen) {
    const gruppe = new THREE.Group();
    e.gruppe = gruppe;
    // the ground under everything: wall feet, thresholds, stair holes
    const eck = (r) => [[g.x0 - r, g.y0 - r], [g.x1 + r, g.y0 - r], [g.x1 + r, g.y1 + r], [g.x0 - r, g.y1 + r]];
    gruppe.add(flaecheMesh(eck(0), m.boden[0], () => e.min - 0.03));
    // the garden around the house, at the ground floor's height (never above a floor of this one)
    const garten = new THREE.Shape(eck(45).map(([x, y]) => new THREE.Vector2(x, y)));
    garten.holes.push(new THREE.Shape(eck(0).map(([x, y]) => new THREE.Vector2(x, y))));
    const gGeo = new THREE.ShapeGeometry(garten);
    gGeo.rotateX(-Math.PI / 2);
    const gMesh = new THREE.Mesh(gGeo, m.garten);
    gMesh.position.y = Math.min(e.boden, 0) - 0.06;
    gruppe.add(gMesh);
    const D = 9, bx = g.x1 - g.x0 + 2 * D, by = g.y1 - g.y0 + 2 * D, mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2;
    for (const [x, y, b, t] of [[mx, g.y0 - D, bx, 0.8], [mx, g.y1 + D, bx, 0.8], [g.x0 - D, my, 0.8, by], [g.x1 + D, my, 0.8, by]]) {
      const hecke = new THREE.Mesh(new THREE.BoxGeometry(b, 1.1, t), m.hecke); // a hedge 9 m out: the garden's edge
      hecke.position.set(x, gMesh.position.y + 0.55, -y);
      gruppe.add(hecke);
    }
    e.raeume.forEach((r, i) => {
      const fa = r.farben || {};
      const bodenStoff = r.begehbar ? (fa.boden ? stoff(fa.boden, fa.boden_art, 1, 1, true) : m.boden[i % 3]) : m.leer;
      // what the 3D file takes (export.js): each mesh tagged with its part and room; the garden, shadows and labels are not
      const teil = (mesh, was) => { mesh.userData.gltf = { teil: was, raum: i }; return mesh; };
      gruppe.add(mitKante(teil(flaecheMesh(r.umriss, bodenStoff, () => r.boden), 'boden')));
      if (!r.begehbar) return;
      const deckenStoff = fa.decke ? stoff(fa.decke, fa.decke_art, 1, 1, true) : m.decke;
      if (!r.offen) for (const st of deckenStuecke(r)) gruppe.add(mitKante(teil(flaecheMesh(st.umriss, deckenStoff, (x, y) => st.hoehe(y), true), 'decke')));
      if (!r.aussen) schatten += raumSchatten(gruppe, e, r);
      const [lx, ly] = mitte(r.umriss);
      const unterDecke = Math.min(...deckenStuecke(r).filter((st) => innen([lx, ly], st.umriss)).map((st) => st.hoehe(ly)), r.decke);
      const sp = schild(raumName(r.name), f);
      sp.position.set(lx, Math.min(r.boden + 2.05, unterDecke - 0.3), -ly);
      sp.userData.y = sp.position.y;
      schilder.push(sp);
      gruppe.add(sp);
    });
    for (const t of e.treppen) {
      const ziel = haus.etage(t.ziel), hoch = ziel.boden > e.boden;
      gruppe.add(flaecheMesh(t.umriss, m.decke, () => e.max, true)); // the stairwell closed above: the next floor is not drawn
      const lauf = flaecheMesh(t.umriss, m.treppe, () => (hoch ? e.boden + 0.01 : Math.max(e.min, ziel.boden)));
      lauf.userData.gltf = { teil: 'treppe', ziel: t.ziel };
      gruppe.add(lauf);
      const [lx, ly] = mitte(t.umriss);
      const sp = schild(`Treppe ${hoch ? '↑' : '↓'} ${ziel.name}`, f);
      sp.position.set(lx, e.boden + 1.2, -ly);
      sp.userData.y = sp.position.y;
      schilder.push(sp);
      gruppe.add(sp);
    }
    for (const w of e.waende) {
      for (const st of w.stuecke) {
        const lang = st.s1 - st.s0, hoch = st.oben - st.unten;
        if (lang < 0.005 || hoch < 0.005) continue;
        const dick = st.glas ? 0.02 : w.d, s = (st.s0 + st.s1) / 2;
        const box = new THREE.Mesh(new THREE.BoxGeometry(lang, hoch, dick), st.glas ? m.glas : wandStoffe(e, w, s, lang, hoch));
        const v = st.versatz || 0;
        box.position.set(w.a[0] + w.u[0] * s + w.n[0] * v, (st.unten + st.oben) / 2, -(w.a[1] + w.u[1] * s + w.n[1] * v));
        box.rotation.y = Math.atan2(w.u[1], w.u[0]);
        box.userData.gltf = { teil: 'wand', wand: w.id, glas: !!st.glas };
        gruppe.add(st.glas && !st.rahmen ? box : mitKante(box));
        if (!st.glas) akzente(gruppe, e, w, st);
        if (st.gelaender) gelaender(gruppe, w, st);
      }
      for (const o of w.oeffnungen) if (o.fluegel) fluegel(gruppe, o);
    }
    gruppe.visible = false;
  }
  return { schilder, handlaeufe, schatten, tuerfluegel };
}

// ---------- soft dark corners (owner 2026-12-19: „Die Räume wirken flach“): where a wall meets the floor, the ceiling
// or another wall, a strip a little darker that fades into the room, as daylight is in a real room ----------

let schattenStoff = null;
function schattenMaterial(f) {
  if (schattenStoff) return schattenStoff;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = 4; c.height = 64;
  const v = x.createLinearGradient(0, 64, 0, 0);
  v.addColorStop(0, '#' + f.token.ink.getHexString());
  v.addColorStop(1, 'transparent');
  x.fillStyle = v;
  x.fillRect(0, 0, 4, 64);
  return (schattenStoff = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.24, depthWrite: false }));
}

// a strip from o along a (len m), fading away from its dark edge towards d (breit m); points in plan metres and height
function streifen(stoff, o, a, d, len, breit) {
  const geo = new THREE.PlaneGeometry(1, 1), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i) + 0.5;
    const p = [o[0] + a[0] * x * len + d[0] * y * breit, o[1] + a[1] * x * len + d[1] * y * breit, o[2] + a[2] * x * len + d[2] * y * breit];
    pos.setXYZ(i, p[0], p[2], -p[1]);
  }
  return new THREE.Mesh(geo, stoff);
}

// is there a solid wall (not glass, not an opening) at plan point p and height z?
function wandBei(e, p, z) {
  for (const w of e.waende) {
    const s = (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1], q = Math.abs((p[0] - w.a[0]) * w.n[0] + (p[1] - w.a[1]) * w.n[1]);
    if (s < -0.01 || s > w.l + 0.01 || q > w.d / 2 + 0.04) continue;
    if (w.stuecke.some((st) => !st.glas && st.s0 - 0.01 <= s && s <= st.s1 + 0.01 && st.unten <= z && z <= st.oben)) return true;
  }
  return false;
}

// a room's dark corners: along the floor and the ceiling where a wall is, and up its inner corners
function raumSchatten(gruppe, e, r) {
  const u = r.umriss, n = u.length, stoff = schattenMaterial(farbenCache), decke = r.offen || r.schraegen.length ? null : r.decke;
  let flaecheVz = 0;
  for (let i = 0; i < n; i++) flaecheVz += u[i][0] * u[(i + 1) % n][1] - u[(i + 1) % n][0] * u[i][1];
  let zahl = 0;
  const kanten = u.map((a, i) => {
    const b = u[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6, ug = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const nach = flaecheVz > 0 ? [-ug[1], ug[0]] : [ug[1], -ug[0]]; // into the room
    return { a, b, l, u: ug, n: nach };
  });
  for (const k of kanten) {
    for (const [z, hoch] of [[r.boden + 0.1, false], ...(decke ? [[decke - 0.1, true]] : [])]) {
      let von = null;
      for (let s = 0.05; s <= k.l + 0.05; s += 0.1) {
        const fest = s < k.l && wandBei(e, [k.a[0] + k.u[0] * s + k.n[0] * 0.02, k.a[1] + k.u[1] * s + k.n[1] * 0.02], z);
        if (fest && von == null) von = s - 0.05;
        if ((!fest || s + 0.1 > k.l + 0.05) && von != null) {
          const bis = Math.min(k.l, fest ? s + 0.05 : s - 0.05), len = bis - von;
          if (len > 0.08) {
            const mitte = (von + bis) / 2, p = [k.a[0] + k.u[0] * mitte + k.n[0] * 0.006, k.a[1] + k.u[1] * mitte + k.n[1] * 0.006];
            const a = [k.u[0], k.u[1], 0], hoehe = hoch ? decke - 0.003 : r.boden + 0.003;
            gruppe.add(streifen(stoff, [p[0], p[1], hoch ? decke : r.boden], a, [0, 0, hoch ? -1 : 1], len, 0.32)); // on the wall
            gruppe.add(streifen(stoff, [p[0], p[1], hoehe], a, [k.n[0], k.n[1], 0], len, hoch ? 0.25 : 0.3)); // on the floor or ceiling
            zahl += 2;
          }
          von = null;
        }
      }
    }
  }
  const oben = decke ?? r.boden + 2.4;
  for (let i = 0; i < n; i++) { // an inner corner: both walls a little darker up its height
    const vor = kanten[(i + n - 1) % n], nach = kanten[i];
    const knick = vor.u[0] * nach.u[1] - vor.u[1] * nach.u[0];
    if ((flaecheVz > 0 ? knick : -knick) <= 0.1) continue;
    const ecke = nach.a, z = r.boden + 1.2;
    const p1 = [ecke[0] + nach.u[0] * 0.1 + nach.n[0] * 0.02, ecke[1] + nach.u[1] * 0.1 + nach.n[1] * 0.02];
    const p2 = [ecke[0] - vor.u[0] * 0.1 + vor.n[0] * 0.02, ecke[1] - vor.u[1] * 0.1 + vor.n[1] * 0.02];
    if (!wandBei(e, p1, z) || !wandBei(e, p2, z)) continue;
    const h = oben - r.boden, mz = (oben + r.boden) / 2;
    gruppe.add(streifen(stoff, [ecke[0] + nach.n[0] * 0.006, ecke[1] + nach.n[1] * 0.006, mz], [0, 0, 1], [nach.u[0], nach.u[1], 0], h, 0.28));
    gruppe.add(streifen(stoff, [ecke[0] + vor.n[0] * 0.006, ecke[1] + vor.n[1] * 0.006, mz], [0, 0, 1], [-vor.u[0], -vor.u[1], 0], h, 0.28));
    zahl += 2;
  }
  return zahl;
}

// the sky: a sphere around the eye, deeper blue above, light at the horizon, the lawn's green below it
function himmelKugel(f) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), hex = (k) => '#' + k.getHexString();
  c.width = 4; c.height = 256;
  const v = x.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, hex(f.himmelOben));
  v.addColorStop(0.3, hex(f.himmelMitte));
  v.addColorStop(0.49, hex(f.himmel));
  v.addColorStop(0.52, hex(f.garten));
  v.addColorStop(1, hex(f.garten));
  x.fillStyle = v;
  x.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const k = new THREE.Mesh(new THREE.SphereGeometry(70, 24, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, depthWrite: false }));
  k.renderOrder = -1;
  return k;
}

// ---------- the walk ----------

function hindernis(e, haus, [x, y]) {
  const g = haus.grenzen;
  if (x < g.x0 - 1 || x > g.x1 + 1 || y < g.y0 - 1 || y > g.y1 + 1) return 'grenze';
  for (const w of e.waende) {
    for (const st of w.stuecke) {
      if (!st.fest) continue;
      const hl = (st.s1 - st.s0) / 2, s = (st.s0 + st.s1) / 2;
      const cx = w.a[0] + w.u[0] * s, cy = w.a[1] + w.u[1] * s;
      const du = Math.abs((x - cx) * w.u[0] + (y - cy) * w.u[1]) - hl;
      const dv = Math.abs((x - cx) * w.n[0] + (y - cy) * w.n[1]) - w.d / 2;
      const ex = Math.max(du, 0), ey = Math.max(dv, 0);
      if (ex * ex + ey * ey < RADIUS * RADIUS) return w.id || 'wand';
    }
  }
  for (const r of e.raeume) if (!r.begehbar && innen([x, y], r.umriss)) return r.name || 'hohlraum';
  return null;
}

function startPunkt(e) {
  const r = e.raeume.filter((r) => r.begehbar && !r.offen).sort((a, b) => b.flaeche - a.flaeche)[0];
  return r ? mitte(r.umriss) : [0, 0];
}

function weitesterBlick(e, haus, p) {
  let best = 0, weit = -1;
  for (let grad = 0; grad < 360; grad += 45) {
    const a = (grad * Math.PI) / 180;
    let d = 0;
    while (d < 10 && !hindernis(e, haus, [p[0] + Math.sin(a) * d, p[1] + Math.cos(a) * d])) d += 0.1;
    if (d > weit) { weit = d; best = grad; }
  }
  return best;
}

async function los() {
  const welt = document.getElementById('welt'), ort = document.getElementById('ort'), hilfe = document.getElementById('hilfe');
  const fehler = (satz, grund) => {
    erzaehle('fehler', { grund: String(grund) });
    const el = document.getElementById('fehler');
    el.querySelector('p').textContent = satz;
    el.style.display = 'flex';
    ort.textContent = 'Rundgang';
  };
  let plan;
  try {
    const r = await fetch('haus.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    plan = await r.json();
  } catch (err) {
    fehler('Das Haus konnte nicht geladen werden. Lade die Seite neu; bleibt es so, sag es dem, der die Box betreut.', err);
    return;
  }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch (err) {
    fehler('Dieser Browser kann keine 3D-Ansicht zeigen. Versuch es mit einem anderen Browser.', err);
    return;
  }
  const haus = lesen(plan), f = farben();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  welt.appendChild(renderer.domElement);
  const szene = new THREE.Scene();
  szene.background = f.himmel;
  renderer.toneMapping = THREE.NeutralToneMapping;
  szene.add(new THREE.HemisphereLight(f.licht, f.lichtBoden, 2.3));
  // two from above, one from low in front: a slope reads apart from the flat ceiling beside it
  for (const [x, y, z, i] of [[4, 9, 3, 0.7], [-3, 6, -4, 0.45], [1, -2, 6, 0.5]]) {
    const licht = new THREE.DirectionalLight(f.licht, i);
    licht.position.set(x, y, z);
    szene.add(licht);
  }
  const kamera = new THREE.PerspectiveCamera(72, 1, 0.05, 80);
  kamera.rotation.order = 'YXZ';
  const { schilder, handlaeufe, schatten, tuerfluegel } = bauen(haus, f);
  const himmel = himmelKugel(f);
  szene.add(himmel);
  for (const e of haus.etagen) szene.add(e.gruppe);

  const groesse = () => {
    renderer.setSize(welt.clientWidth, welt.clientHeight, false);
    kamera.aspect = welt.clientWidth / Math.max(1, welt.clientHeight);
    // about 65° across, also on a phone held upright, without bending the picture too much
    kamera.fov = Math.max(60, Math.min(100, (2 * Math.atan(Math.tan((32.5 * Math.PI) / 180) / kamera.aspect) * 180) / Math.PI));
    kamera.updateProjectionMatrix();
  };
  window.addEventListener('resize', groesse);
  groesse();

  const erd = haus.etagen.reduce((a, b) => (Math.abs(b.boden) < Math.abs(a.boden) ? b : a));
  const ich = { e: erd, x: 0, y: 0, boden: erd.boden, blick: 0, neigung: 0, lauf: 0, raum: null, scharf: false, festBoden: null };
  const [sx, sy] = startPunkt(erd);
  Object.assign(ich, { x: sx, y: sy, blick: weitesterBlick(erd, haus, [sx, sy]) });
  // what is in the house: Homes' devices, furniture and photos (dinge.js)
  const dinge = dingeStarten({ THREE, haus, f, ich, kamera, welt, schild, erzaehle, innen, mitte, abstand: abstandZurStrecke });
  // an admin's top view: drag and turn the furniture (draufsicht.js)
  draufsichtStarten({ haus, ich, dinge: window.rundgangDinge, erzaehle, innen });
  // an admin's „Als 3D-Datei speichern“: the same scene as a glTF file (export.js)
  exportStarten({ THREE, haus, erzaehle, raumName });

  // ---- floors, stairs, rooms ----
  const etagenKnoepfe = document.getElementById('etagen'), treppeKnoepfe = document.getElementById('treppe');
  const knoepfe = new Map();
  for (const e of [...haus.etagen].sort((a, b) => a.boden - b.boden)) {
    const k = document.createElement('button');
    k.textContent = e.name;
    k.dataset.etage = e.id;
    k.addEventListener('click', () => wechsle(e.id, 'knopf'));
    knoepfe.set(e.id, k);
    etagenKnoepfe.appendChild(k);
  }

  function raumBei(e, p) {
    return e.raeume.find((r) => r.begehbar && innen(p, r.umriss)) || null;
  }
  function treppenBei(e, p) {
    return [...new Set(e.treppen.filter((t) => innen(p, t.umriss)).flatMap((t) => t.ziele))];
  }
  function zeigeOrt() {
    ort.textContent = `${ich.e.name} · ${ich.raum ? raumName(ich.raum.name) : treppenBei(ich.e, [ich.x, ich.y]).length ? 'Treppe' : 'unterwegs'}`;
  }
  function raumPruefen() {
    const r = raumBei(ich.e, [ich.x, ich.y]);
    if (r !== ich.raum) {
      ich.raum = r;
      if (r) erzaehle('raum', { name: r.name, etage: ich.e.id, x: +ich.x.toFixed(2), y: +ich.y.toFixed(2) });
      zeigeOrt();
    }
  }
  function wechsle(id, grund) {
    const ziel = haus.etage(id);
    if (!ziel) return;
    const von = ich.e;
    let p = [ich.x, ich.y];
    const begehbar = (q) => !hindernis(ziel, haus, q) && (raumBei(ziel, q) || treppenBei(ziel, q).length);
    if (!begehbar(p)) p = startPunkt(ziel);
    if (grund === 'treppe') erzaehle('treppe', { von: von.id, nach: ziel.id, x: +p[0].toFixed(2), y: +p[1].toFixed(2) });
    ich.e = ziel; ich.x = p[0]; ich.y = p[1];
    ich.boden = bodenBei(ziel, p) ?? ziel.boden;
    ich.festBoden = null;
    ich.scharf = false; // a stair under you takes you only once you stepped off it
    for (const e of haus.etagen) e.gruppe.visible = e === ziel;
    for (const [eid, k] of knoepfe) k.setAttribute('aria-pressed', String(eid === ziel.id));
    treppeKnoepfe.replaceChildren();
    ich.raum = undefined;
    erzaehle('etage', { id: ziel.id, name: ziel.name, grund });
    raumPruefen();
  }
  let angeboten = '';
  function treppePruefen() {
    const ziele = treppenBei(ich.e, [ich.x, ich.y]).sort((a, b) => haus.etage(b).boden - haus.etage(a).boden);
    if (!ziele.length) {
      ich.scharf = true;
      if (angeboten) { treppeKnoepfe.replaceChildren(); angeboten = ''; zeigeOrt(); }
      return;
    }
    if (!ich.scharf) return;
    if (ziele.length === 1) { wechsle(ziele[0], 'treppe'); return; }
    const key = ziele.join(',');
    if (key === angeboten) return;
    angeboten = key;
    zeigeOrt();
    treppeKnoepfe.replaceChildren(...ziele.map((id) => {
      const z = haus.etage(id), k = document.createElement('button');
      k.textContent = `${z.boden > ich.e.boden ? 'Hoch' : 'Runter'}: ${z.name}`;
      k.dataset.treppe = id;
      k.addEventListener('click', () => wechsle(id, 'treppe'));
      return k;
    }));
  }

  // ---- input ----
  const tasten = new Set(), stick = { id: null, ox: 0, oy: 0, f: 0, s: 0 }, blickZug = { id: null, x: 0, y: 0 };
  const stickEl = document.getElementById('stick'), knauf = stickEl.querySelector('i');
  const taste = (e) => (e.code && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase());
  window.addEventListener('keydown', (e) => { tasten.add(taste(e)); if (e.key.startsWith('Arrow')) e.preventDefault(); });
  window.addEventListener('keyup', (e) => tasten.delete(taste(e)));
  window.addEventListener('blur', () => tasten.clear());
  welt.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && e.clientX < window.innerWidth / 2 && stick.id === null) {
      Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY, f: 0, s: 0 });
      stickEl.style.display = 'block';
      stickEl.style.left = e.clientX + 'px';
      stickEl.style.top = e.clientY + 'px';
      knauf.style.transform = '';
    } else if (blickZug.id === null) {
      Object.assign(blickZug, { id: e.pointerId, x: e.clientX, y: e.clientY });
    }
    welt.setPointerCapture(e.pointerId);
  });
  welt.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) {
      let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
      const l = Math.hypot(dx, dy), max = 44;
      if (l > max) { dx *= max / l; dy *= max / l; }
      stick.f = -dy / max; stick.s = dx / max;
      knauf.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (e.pointerId === blickZug.id) {
      ich.blick = (ich.blick + (e.clientX - blickZug.x) * 0.3 + 360) % 360;
      ich.neigung = Math.max(-1.2, Math.min(1.2, ich.neigung - (e.clientY - blickZug.y) * 0.005));
      blickZug.x = e.clientX; blickZug.y = e.clientY;
    }
  });
  const loslassen = (e) => {
    if (e.pointerId === stick.id) { stick.id = null; stick.f = stick.s = 0; stickEl.style.display = 'none'; }
    if (e.pointerId === blickZug.id) blickZug.id = null;
  };
  welt.addEventListener('pointerup', loslassen);
  welt.addEventListener('pointercancel', loslassen);

  // ---- each frame ----
  const gemeldet = new Map();
  function gehe(dx, dy) {
    let weg = 0;
    for (let [mx, my] of [[dx, 0], [0, dy]]) {
      if (!mx && !my) continue;
      const q = [ich.x + mx, ich.y + my], h = hindernis(ich.e, haus, q);
      // blocked: go as close as the wall lets you (a slow frame is a long step)
      for (let i = 0; h && i < 5; i++) {
        mx /= 2; my /= 2;
        const naeher = [ich.x + mx, ich.y + my];
        if (!hindernis(ich.e, haus, naeher)) { ich.x = naeher[0]; ich.y = naeher[1]; weg += Math.abs(mx + my); }
      }
      if (h) {
        const jetzt = performance.now();
        if ((gemeldet.get(h) || 0) < jetzt - 1000) {
          gemeldet.set(h, jetzt);
          erzaehle('wand', { wand: h, etage: ich.e.id, x: +ich.x.toFixed(2), y: +ich.y.toFixed(2) });
        }
        continue;
      }
      ich.x = q[0]; ich.y = q[1]; weg += Math.abs(mx + my);
    }
    ich.lauf += weg;
    if (weg) { ich.festBoden = null; hilfe.classList.add('weg'); }
  }
  let letzt = performance.now(), sek = letzt, bilder = 0;
  function schritt(jetzt) {
    const dt = Math.min(0.2, (jetzt - letzt) / 1000); // a step stays shorter than a wall is thick
    letzt = jetzt;
    let fw = stick.f, sw = stick.s;
    if (tasten.has('w') || tasten.has('arrowup')) fw += 1;
    if (tasten.has('s') || tasten.has('arrowdown')) fw -= 1;
    if (tasten.has('d')) sw += 1;
    if (tasten.has('a')) sw -= 1;
    if (tasten.has('arrowleft')) ich.blick = (ich.blick - DREHEN * dt * 57.3 + 360) % 360;
    if (tasten.has('arrowright')) ich.blick = (ich.blick + DREHEN * dt * 57.3) % 360;
    const l = Math.hypot(fw, sw);
    if (l > 1) { fw /= l; sw /= l; }
    if (l > 0.05) {
      const a = (ich.blick * Math.PI) / 180, v = TEMPO * dt;
      gehe((fw * Math.sin(a) + sw * Math.cos(a)) * v, (fw * Math.cos(a) - sw * Math.sin(a)) * v);
      raumPruefen();
      treppePruefen();
    }
    // the floor under you: a room's own floor; on a stair or a threshold the one you came on
    const ziel = ich.festBoden ?? bodenBei(ich.e, [ich.x, ich.y]) ?? ich.boden;
    ich.boden += (ziel - ich.boden) * Math.min(1, dt * 5);
    if (Math.abs(ziel - ich.boden) < 0.002) ich.boden = ziel;
    kamera.position.set(ich.x, ich.boden + AUGE, -ich.y);
    himmel.position.copy(kamera.position);
    kamera.rotation.y = (-ich.blick * Math.PI) / 180;
    kamera.rotation.x = ich.neigung;
    const t = jetzt / 1000;
    schilder.forEach((sp, i) => {
      sp.position.y = sp.userData.y + Math.sin(t * 0.9 + i) * 0.04;
      const d = Math.hypot(sp.position.x - ich.x, -sp.position.z - ich.y);
      sp.material.opacity = 0.9 * Math.max(0, Math.min(1, (d - 1.5) / 1.5));
    });
    dinge();
    renderer.render(szene, kamera);
    karte();
    bilder++;
    if (jetzt - sek >= 1000) {
      erzaehle('stand', { x: +ich.x.toFixed(2), y: +ich.y.toFixed(2), boden: +ich.boden.toFixed(2), blick: Math.round(ich.blick),
        etage: ich.e.id, raum: ich.raum ? ich.raum.name : null, lauf: +ich.lauf.toFixed(2), bilder: Math.round((bilder * 1000) / (jetzt - sek)) });
      sek = jetzt; bilder = 0;
    }
  }

  // ---- the small map, in the page's own theme ----
  const kc = document.getElementById('karte'), kx = kc.getContext('2d');
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  function karte() {
    const g = haus.grenzen, rand = 10, W = kc.width, H = kc.height;
    const s = Math.min((W - 2 * rand) / (g.x1 - g.x0), (H - 2 * rand) / (g.y1 - g.y0));
    const px = (x) => rand + (x - g.x0) * s, py = (y) => H - rand - (y - g.y0) * s;
    const pfad = (poly) => { kx.beginPath(); poly.forEach(([x, y], i) => (i ? kx.lineTo(px(x), py(y)) : kx.moveTo(px(x), py(y)))); kx.closePath(); };
    kx.clearRect(0, 0, W, H);
    for (const r of ich.e.raeume) {
      pfad(r.umriss);
      kx.fillStyle = r === ich.raum ? tok('--accent-soft') : r.begehbar ? tok('--line') : tok('--edge');
      kx.fill();
    }
    for (const t of ich.e.treppen) { pfad(t.umriss); kx.fillStyle = tok('--warn-soft'); kx.fill(); }
    kx.strokeStyle = tok('--muted'); kx.lineCap = 'butt';
    for (const w of ich.e.waende) {
      for (const st of w.stuecke) {
        if (!st.fest || st.glas) continue;
        kx.lineWidth = Math.max(1.5, w.d * s);
        kx.beginPath();
        kx.moveTo(px(w.a[0] + w.u[0] * st.s0), py(w.a[1] + w.u[1] * st.s0));
        kx.lineTo(px(w.a[0] + w.u[0] * st.s1), py(w.a[1] + w.u[1] * st.s1));
        kx.stroke();
      }
    }
    const a = (ich.blick * Math.PI) / 180, x = px(ich.x), y = py(ich.y);
    kx.fillStyle = tok('--accent');
    kx.beginPath();
    kx.moveTo(x + Math.sin(a) * 14, y - Math.cos(a) * 14);
    kx.lineTo(x + Math.sin(a + 2.5) * 8, y - Math.cos(a + 2.5) * 8);
    kx.lineTo(x + Math.sin(a - 2.5) * 8, y - Math.cos(a - 2.5) * 8);
    kx.closePath();
    kx.fill();
  }

  window.rundgang = {
    get position() { return { x: ich.x, y: ich.y, boden: ich.boden, auge: ich.boden + AUGE }; },
    get etage() { return ich.e.id; },
    get raum() { return ich.raum ? ich.raum.name : null; },
    get lauf() { return ich.lauf; },
    get blick() { return ich.blick; },
    etagen: haus.etagen.map((e) => e.id),
    himmel: [f.himmel.r, f.himmel.g, f.himmel.b].map((v) => Math.round(v * 255)), // the sky's colour, linear (for a test's look up)
    // for tests and pictures: stand somewhere (boden: on a landing, until you walk)
    setze({ x = ich.x, y = ich.y, etage, blick, neigung, boden } = {}) {
      if (etage && etage !== ich.e.id) wechsle(etage, 'setze');
      Object.assign(ich, { x, y, scharf: false });
      hilfe.classList.add('weg');
      if (blick != null) ich.blick = blick;
      if (neigung != null) ich.neigung = neigung;
      ich.festBoden = boden ?? null;
      ich.boden = boden ?? bodenBei(ich.e, [x, y]) ?? ich.boden;
      raumPruefen();
      return this.position;
    },
    wechsle: (id) => wechsle(id, 'knopf'),
  };
  wechsle(erd.id, 'start');
  const alleRaeume = haus.etagen.flatMap((e) => e.raeume), alleWaende = haus.etagen.flatMap((e) => e.waende);
  erzaehle('start', { etagen: haus.etagen.length, raeume: haus.etagen.reduce((n, e) => n + e.raeume.length, 0),
    waende: haus.etagen.reduce((n, e) => n + e.waende.length, 0), etage: ich.e.id, raum: ich.raum ? ich.raum.name : null,
    x: +ich.x.toFixed(2), y: +ich.y.toFixed(2), blick: ich.blick,
    // what the plan says beyond walls and doors: rooms with their own colours, rooms in the open, glass walls, sliding doors, railings
    farben: alleRaeume.filter((r) => r.farben).length, aussen: alleRaeume.filter((r) => r.aussen).length,
    glaswaende: alleWaende.filter((w) => w.glas).length, schiebetueren: alleWaende.reduce((n, w) => n + w.oeffnungen.filter((o) => o.schiebe).length, 0),
    gelaender: alleWaende.reduce((n, w) => n + w.stuecke.filter((st) => st.rahmen && !w.glas).length, 0),
    handlauf: handlaeufe, schatten, tuerfluegel, himmel: 'verlauf' });
  setTimeout(() => hilfe.classList.add('weg'), 7000);
  renderer.setAnimationLoop(schritt);
}

los();
