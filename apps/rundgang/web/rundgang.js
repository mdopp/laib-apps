// Rundgang: walk through the house in first person (laib-apps#37).
// The plan (haus.json) is in metres, x to the right along the front, y from the
// front to the back. In three.js: X = x, Y = height, Z = -y (seen from above the
// plan is not mirrored). blick (the view) in degrees: 0 looks to the back (+y),
// 90 to the right (+x).
//
// The program tells what it does: one JSON line per event behind '[rundgang]'
// (start, raum, etage, treppe, stufe, wand, fehler) and a 'stand' line every second;
// window.rundgang is the hook for tests.
import * as THREE from './three.min.js';
import { dingeStarten } from './dinge.js';
import { karteStarten } from './karte.js';
import { exportStarten } from './export.js';
import { dachLesen, dachBauen, wandAnDach } from './dach.js';
import { grundMalen, raumName, pfeilMalen, bilderLader, karteVon, grundrissVon, bildMalen, wlanMalen } from './plan.js';
import { symboleLegen, symboleMalen } from './geraete.js';
import { treppenLesen, gelaenderBauen, gelaenderIm, stehen, richtung, treppenZeichnen, treppenBeschreiben } from './treppen.js';

const AUGE = 1.65; // eye height above the floor one stands on
const RADIUS = 0.2; // a person, seen from above
const TEMPO = 1.4; // m/s walking
const DREHEN = 1.8; // rad/s with the arrow keys
const RAUMHOEHE = 2.5; // a room with a floor of its own and no ceiling given (issue: assumed 2.5 m)
const AUF_STUFEN = 0.6; // on a flight one walks slower: 0.84 m/s
const HEBEN = 1.5; // m/s: the eye rises or sinks at most this fast (a step of 18 cm in an eighth of a second)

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

// a polygon without an axis-parallel rectangle (a stair's hole): the pieces around it
function ohne(polys, loch) {
  const r = rahmen(loch), aus = [];
  for (const p of polys) {
    const q = rahmen(p);
    if (Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) < 1e-6 || Math.min(q.y1, r.y1) - Math.max(q.y0, r.y0) < 1e-6) { aus.push(p); continue; }
    for (const g of [[[0, r.x0, 1]], [[0, r.x1, -1]], [[0, r.x0, -1], [0, r.x1, 1], [1, r.y0, 1]], [[0, r.x0, -1], [0, r.x1, 1], [1, r.y1, -1]]]) {
      const st = schneideAlle(p, g);
      if (st) aus.push(st);
    }
  }
  return aus;
}

// ---------- the plan, read once into what the walk needs ----------

const NAMEN = { keller: 'Keller', kg: 'Keller', erdgeschoss: 'Erdgeschoss', eg: 'Erdgeschoss', '1_og': '1 OG', og: '1 OG', '2_og': '2 OG', dg: 'Dachgeschoss' };

function etagenName(g) {
  return g.name || NAMEN[g.id] || g.id;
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
        name: r.name || '', anzeige: r.anzeige || null, umriss: r.umriss, boden: rb, begehbar, aussen: begehbar && r.aussen === true, farben: r.farben || null,
        fuerKarte: r.begehbar !== false && r.aussen !== true, // what the map's fit counts, as the server does (ausrichten.go maskeVon)
        // in the open (`aussen`: a terrace, a balcony), or on a floor whose rooms name their ceilings one without: no ceiling
        offen: begehbar && (r.aussen === true || (mitDecken && r.decke_abs_m == null)),
        decke: r.decke_abs_m ?? (eigen ? rb + RAUMHOEHE : oben),
        schraegen: (r.dachschraege || []).map(schraege),
        flaeche: flaeche(r.umriss),
      };
    });
    const e = { id: g.id, name: etagenName(g), boden, oben, raeume, waende: [], treppen: [], roh: g, dach: dachLesen(g) };
    e.min = Math.min(boden, ...raeume.map((r) => r.boden));
    e.max = Math.max(oben, ...raeume.filter((r) => !r.offen && r.begehbar).map((r) => r.decke));
    return e;
  });
  const etage = (id) => etagen.find((e) => e.id === id);
  for (const e of etagen) e.waende = (e.roh.waende || []).map((w) => wand(e, w));
  // the stairs, each once, with its flights and landings (treppen.js); a floor knows those it is joined by
  const frei = (F, q) => bodenBei(F, q) != null && !F.waende.some((w) => abstandZurStrecke(q, w.a, w.b) < w.d / 2 + 0.15);
  const treppen = treppenLesen(plan, etage, frei);
  const podeste = treppen.flatMap((S) => S.podeste);
  for (const e of etagen) {
    for (const t of e.roh.tueren || []) oeffnung(e, t, true, podeste);
    for (const f of e.roh.fenster || []) oeffnung(e, f, false, podeste);
  }
  // a wall reaches down to the lowest floor beside it (a half floor's walls to its floor), not the floor's lowest
  for (const e of etagen) {
    for (const w of e.waende) {
      const seiten = [0.25, 0.5, 0.75].flatMap((t) => [1, -1].map((k) => raumAn(e, w, w.l * t, k))).filter((r) => r);
      w.lo = seiten.length ? Math.min(...seiten.map((r) => r.boden)) : e.boden;
    }
  }
  // drawn together, the floors are cut at their heights (beschneiden); a half floor's wall that no wall of another
  // floor runs beside is drawn whole
  for (const e of etagen) for (const w of e.waende) w.eigen = w.lo < e.boden - 0.01 && !etagen.some((e2) => e2 !== e && e2.waende.some((v) => nebenher(w, v)));
  tuerenDurchreichen(etagen);
  for (const e of etagen) for (const w of e.waende) w.stuecke = stuecke(w, e);
  for (const e of etagen) {
    e.treppen = treppen.filter((S) => S.L === e || S.U === e).map((S) => ({ umriss: S.umriss, ziel: (S.L === e ? S.U : S.L).id, S }));
  }
  planTeilen(etagen);
  // its own frame: a floor's plan is fitted to the floor alone, nothing of another one moves it
  for (const e of etagen) e.grenzen = rahmen(planPunkte(e));
  const alle = etagen.flatMap((e) => [...e.raeume.map((r) => r.umriss), ...e.waende.map((w) => [w.a, w.b])]).flat();
  const grenzen = rahmen(alle.length ? alle : [[0, 0], [1, 1]]);
  const haus = { etagen, etage, grenzen, treppen };
  gelaenderBauen(haus, bodenBei);
  return haus;
}

// what a floor's plan from above (plan.js) leaves out or draws as ground, the walk keeps as it is:
//  - fremd: a room another floor writes too (the same outline and floor height), whose height lies in that floor's
//    band and not in this one's (a half floor's garage written in the Keller and the Erdgeschoss is the Keller's), and
//    a wall with only such rooms (or none) beside it — owner 2026-12-21: „Die Linien aus der anderen Etage“;
//  - draussen: a room one cannot walk into outside the house (its middle over 0.4 m beyond the walkable rooms: a
//    shed, an outbuilding), drawn as ground with its name, and its walls with it; a void inside (hohlraum) stays
function planTeilen(etagen) {
  const gleich = (r, r2) => Math.abs(r.boden - r2.boden) < 0.01 && JSON.stringify(r.umriss) === JSON.stringify(r2.umriss);
  const imBand = (e, h) => h >= e.boden - 0.01 && h < e.oben - 0.01;
  for (const e of etagen) {
    for (const r of e.raeume) {
      r.fremd = !imBand(e, r.boden) && etagen.some((e2) => e2 !== e && imBand(e2, r.boden) && e2.raeume.some((r2) => gleich(r, r2)));
    }
    const geh = e.raeume.filter((r) => r.begehbar && !r.fremd).flatMap((r) => r.umriss);
    const g = geh.length ? rahmen(geh) : null;
    for (const r of e.raeume) {
      const [mx, my] = mitte(r.umriss);
      r.draussen = !r.begehbar && !r.fremd && !!g && (mx < g.x0 - 0.4 || mx > g.x1 + 0.4 || my < g.y0 - 0.4 || my > g.y1 + 0.4);
    }
    for (const w of e.waende) {
      const seiten = [0.25, 0.5, 0.75].flatMap((t) => [1, -1].map((k) => raumAn(e, w, w.l * t, k)));
      const weg = (r) => r && (r.fremd || r.draussen);
      w.fremd = seiten.some(weg) && seiten.every((r) => !r || weg(r));
    }
  }
}

// the points of floor e's plan from above (what plan.js draws of it)
export function planPunkte(e) {
  const p = [...e.raeume.filter((r) => !r.fremd).flatMap((r) => r.umriss), ...e.waende.filter((w) => !w.fremd).flatMap((w) => [w.a, w.b])];
  return p.length ? p : [[0, 0], [1, 1]];
}

// does wall v run beside wall w (the same wall, written in another floor)?
function nebenher(w, v) {
  if (Math.abs(w.u[0] * v.u[0] + w.u[1] * v.u[1]) < 0.99) return false;
  const quer = Math.abs((v.a[0] - w.a[0]) * w.n[0] + (v.a[1] - w.a[1]) * w.n[1]);
  if (quer > (v.d + w.d) / 2 + 0.05) return false;
  const s = (p) => (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1], s0 = Math.min(s(v.a), s(v.b)), s1 = Math.max(s(v.a), s(v.b));
  return Math.min(w.l, s1) - Math.max(0, s0) > 0.1;
}

// a door of one floor in a wall that another floor's wall runs beside (the same wall, written in both): the other
// wall gets the same opening where their heights overlap (a half floor's door off a landing, a door off a cellar
// stair's landing), so the floors drawn together leave it open
function tuerenDurchreichen(etagen) {
  for (const e of etagen) {
    for (const w of e.waende) {
      for (const o of w.oeffnungen.filter((x) => x.tuer && !x.kopie)) {
        const mitte = [w.a[0] + w.u[0] * ((o.s0 + o.s1) / 2), w.a[1] + w.u[1] * ((o.s0 + o.s1) / 2)];
        for (const e2 of etagen) {
          if (e2 === e) continue;
          for (const v of e2.waende) {
            if (Math.abs(w.u[0] * v.u[0] + w.u[1] * v.u[1]) < 0.99 || abstandZurStrecke(mitte, v.a, v.b) > (v.d + w.d) / 2 + 0.05) continue;
            const unten = Math.max(o.unten, v.lo), oben = Math.min(o.oben, v.hi);
            if (oben - unten < 0.05) continue;
            const s = (mitte[0] - v.a[0]) * v.u[0] + (mitte[1] - v.a[1]) * v.u[1], halb = (o.s1 - o.s0) / 2;
            v.oeffnungen.push({ s0: s - halb, s1: s + halb, unten, oben, tuer: true, kopie: true });
          }
        }
      }
    }
  }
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

// a door or a window, cut into its wall; its sill and lintel from the higher floor on either side, where one stands
// there: a stair's landing (a door off it into a half floor, owner 2026-12-20: „Türen sind in den Zwischenetagen
// falsch“), else the room's own floor
function oeffnung(e, o, tuer, podeste = []) {
  const kandidaten = e.waende.filter((w) => w.id === o.an_wand);
  if (!kandidaten.length || !o.pos) return;
  const w = kandidaten.reduce((a, b) => (abstandZurStrecke(o.pos, a.a, a.b) <= abstandZurStrecke(o.pos, b.a, b.b) ? a : b));
  const s = (o.pos[0] - w.a[0]) * w.u[0] + (o.pos[1] - w.a[1]) * w.u[1];
  const halb = (o.breite_m ?? 0.9) / 2, weg = w.d / 2 + 0.15;
  const seiten = [1, -1].map((k) => {
    const p = [o.pos[0] + k * weg * w.n[0], o.pos[1] + k * weg * w.n[1]], pd = podeste.find((x) => innen(p, x.umriss));
    return pd ? pd.hoehe : bodenBei(e, p);
  }).filter((b) => b != null);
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
// a sliding door's fixed half and a glass wall are glass, a wall around a room in the open a railing. Openings may
// overlap along the wall (a half floor's door over a cellar door, the same wall written in two floors): along each
// stretch the wall is solid only where none of the openings over it is (owner 2026-12-20: „Hier ist eine Tür halb
// zur Wand geworden“)
export function stuecke(w, e) {
  const auf = w.oeffnungen.map((o) => ({ ...o, s0: Math.max(0, o.s0), s1: Math.min(w.l, o.s1) })).filter((o) => o.s1 > o.s0);
  const marken = [...new Set([0, w.l, ...auf.flatMap((o) => [o.s0, o.s1])])].sort((a, b) => a - b);
  const aus = [];
  let vorher = null; // the last stretch's pieces, to join a stretch to it when it is the same
  for (let i = 0; i + 1 < marken.length; i++) {
    const s0 = marken[i], s1 = marken[i + 1], m = (s0 + s1) / 2;
    if (s1 - s0 < 1e-6) continue;
    const hier = auf.filter((o) => o.s0 <= m && m <= o.s1).sort((a, b) => a.unten - b.unten);
    const tuer = hier.some((o) => o.tuer && !o.kopie);
    const teile = [];
    let z = w.lo;
    for (const o of hier) {
      if (o.unten > z + 0.01) teile.push({ unten: z, oben: o.unten, fest: !teile.length && !tuer });
      if (!o.tuer) teile.push({ unten: Math.max(z, o.unten), oben: o.oben, glas: true, fest: true });
      z = Math.max(z, o.oben);
    }
    if (z < w.hi - 0.01) teile.push({ unten: z, oben: w.hi, fest: !hier.length });
    const form = JSON.stringify(teile);
    if (vorher && vorher.form === form && Math.abs(vorher.s1 - s0) < 1e-9) {
      for (const st of vorher.stuecke) st.s1 = s1;
      vorher.s1 = s1;
      continue;
    }
    const stuecke = teile.map((t) => ({ s0, s1, ...t }));
    aus.push(...stuecke);
    vorher = { form, s1, stuecke };
  }
  for (const o of auf.filter((x) => x.schiebe)) {
    const [f0, f1] = o.schiebe;
    aus.push({ s0: f0, s1: f1, unten: o.unten, oben: o.oben, glas: true, fest: true });
    aus.push({ s0: f0, s1: f1, unten: o.unten, oben: o.oben, glas: true, fest: false, versatz: 0.05 }); // the open leaf
  }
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
    grund: new THREE.MeshLambertMaterial({ color: f.boden(0) }), // the ground: seen from above only
    dach: new THREE.MeshLambertMaterial({ color: f.token.ink.clone().lerp(f.token.warn, 0.35) }), // the roof's tiles
    dachfenster: new THREE.MeshBasicMaterial({ color: f.himmelMitte }), // a window in the slope: the sky in it, from inside and out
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
  const dachZahl = { flaechen: 0, gaube: 0, fenster: 0, waende: 0 };
  const treppenZahl = { stufen: 0, setzstufen: 0, wangen: 0, handlaeufe: 0, pfosten: 0, podeste: 0, gelaender: 0, deckel: 0 };
  // the stairs' holes: a floor has none where a stair comes up into it, a ceiling none where one goes up from under it
  const loecherBoden = (e) => haus.treppen.filter((S) => S.U === e).map((S) => S.umriss);
  const loecherDecke = (e) => haus.treppen.filter((S) => S.L === e).map((S) => S.umriss);
  const geschnitten = (poly, loecher) => loecher.reduce((ps, l) => ohne(ps, l), [poly]);
  for (const e of haus.etagen) {
    const gruppe = new THREE.Group(), draussen = new THREE.Group(), ganz = new THREE.Group();
    e.gruppe = gruppe;
    ganz.userData.unbeschnitten = true; // a half floor's own walls and shadows: not cut (beschneiden)
    gruppe.add(ganz);
    e.draussen = draussen; // the ground, the garden and the hedge: only the floor you are on
    draussen.userData.unbeschnitten = true;
    gruppe.add(draussen);
    // the ground under everything: wall feet, thresholds
    const eck = (r) => [[g.x0 - r, g.y0 - r], [g.x1 + r, g.y0 - r], [g.x1 + r, g.y1 + r], [g.x0 - r, g.y1 + r]];
    for (const st of geschnitten(eck(0), loecherBoden(e))) draussen.add(flaecheMesh(st, m.grund, () => e.min - 0.03));
    // the garden around the house, at the ground floor's height (never above a floor of this one)
    const garten = new THREE.Shape(eck(45).map(([x, y]) => new THREE.Vector2(x, y)));
    garten.holes.push(new THREE.Shape(eck(0).map(([x, y]) => new THREE.Vector2(x, y))));
    const gGeo = new THREE.ShapeGeometry(garten);
    gGeo.rotateX(-Math.PI / 2);
    const gMesh = new THREE.Mesh(gGeo, m.garten);
    gMesh.position.y = Math.min(e.boden, 0) - 0.06;
    draussen.add(gMesh);
    const D = 9, bx = g.x1 - g.x0 + 2 * D, by = g.y1 - g.y0 + 2 * D, mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2;
    for (const [x, y, b, t] of [[mx, g.y0 - D, bx, 0.8], [mx, g.y1 + D, bx, 0.8], [g.x0 - D, my, 0.8, by], [g.x1 + D, my, 0.8, by]]) {
      const hecke = new THREE.Mesh(new THREE.BoxGeometry(b, 1.1, t), m.hecke); // a hedge 9 m out: the garden's edge
      hecke.position.set(x, gMesh.position.y + 0.55, -y);
      draussen.add(hecke);
    }
    e.raeume.forEach((r, i) => {
      const fa = r.farben || {};
      const bodenStoff = r.begehbar ? (fa.boden ? stoff(fa.boden, fa.boden_art, 1, 1, true) : m.boden[i % 3]) : m.leer;
      // what the 3D file takes (export.js): each mesh tagged with its part and room; the garden, shadows and labels are not
      const teil = (mesh, was) => { mesh.userData.gltf = { teil: was, raum: i }; return mesh; };
      // a half floor's own floor (a room off a landing) is drawn whole, unless another floor has the same room
      const eigen = r.boden < e.boden - 0.01 && !haus.etagen.some((e2) => e2 !== e && e2.raeume.some((r2) => Math.abs(r2.boden - r.boden) < 0.01 && innen(mitte(r.umriss), r2.umriss)));
      for (const st of geschnitten(r.umriss, loecherBoden(e))) {
        const mesh = mitKante(teil(flaecheMesh(st, bodenStoff, () => r.boden), 'boden'));
        if (eigen) mesh.userData.unbeschnitten = true;
        gruppe.add(mesh);
      }
      if (!r.begehbar) return;
      const deckenStoff = fa.decke ? stoff(fa.decke, fa.decke_art, 1, 1, true) : m.decke;
      if (!r.offen) {
        for (const st of deckenStuecke(r)) {
          for (const p of geschnitten(st.umriss, loecherDecke(e))) gruppe.add(mitKante(teil(flaecheMesh(p, deckenStoff, (x, y) => st.hoehe(y), true), 'decke')));
        }
      }
      if (!r.aussen) schatten += raumSchatten(eigen ? ganz : gruppe, e, r);
      const [lx, ly] = mitte(r.umriss);
      const unterDecke = Math.min(...deckenStuecke(r).filter((st) => innen([lx, ly], st.umriss)).map((st) => st.hoehe(ly)), r.decke);
      const sp = schild(raumName(r.anzeige || r.name), f);
      sp.position.set(lx, Math.min(r.boden + 2.05, unterDecke - 0.3), -ly);
      sp.userData.y = sp.position.y;
      schilder.push(sp);
      gruppe.add(sp);
    });
    // the stairs that go up from here: drawn whole, not cut by the floors' heights; the stairwell's own floor here
    for (const S of haus.treppen.filter((T) => T.L === e)) {
      const z = treppenZeichnen({ THREE, S, gruppe, stoff: treppenStoffe(S) });
      for (const k of Object.keys(z)) treppenZahl[k] = (treppenZahl[k] || 0) + z[k];
      const vorRaum = e.raeume.find((r) => r.begehbar && r.farben && r.farben.boden && S.laeufe[0] && innen(S.laeufe[0].linie[0], r.umriss))
        || e.raeume.filter((r) => r.begehbar && r.farben && r.farben.boden).sort((a, b) => Math.hypot(...sub2(mitte(a.umriss), mitte(S.umriss))) - Math.hypot(...sub2(mitte(b.umriss), mitte(S.umriss))))[0];
      const bodenStoff = vorRaum ? stoff(vorRaum.farben.boden, vorRaum.farben.boden_art, 1, 1, true) : m.boden[0];
      for (const st of geschnitten(S.umriss, loecherBoden(e))) {
        const mesh = flaecheMesh(st, bodenStoff, () => e.boden);
        mesh.userData.gltf = { teil: 'treppe', ziel: S.U.id, was: 'boden' };
        gruppe.add(mesh);
      }
    }
    // where no stair goes on up, the stairwell is closed above
    for (const S of haus.treppen.filter((T) => T.U === e && !haus.treppen.some((o) => o.L === e && ueberlappen(o.umriss, T.umriss)))) {
      const deckel = flaecheMesh(S.umriss, m.decke, () => e.max, true);
      deckel.userData.gltf = { teil: 'decke', raum: -1 };
      gruppe.add(deckel);
      treppenZahl.deckel++;
    }
    for (const w of e.waende) {
      const zu = w.eigen ? ganz : gruppe;
      for (const st of w.stuecke) {
        const lang = st.s1 - st.s0, hoch = st.oben - st.unten;
        if (lang < 0.005 || hoch < 0.005) continue;
        const dick = st.glas ? 0.02 : w.d, s = (st.s0 + st.s1) / 2;
        // under a roof a wall is split along its length, so its top can follow the slopes (dach.js)
        const teile = e.dach ? Math.max(1, Math.ceil(lang / 0.2)) : 1;
        const box = new THREE.Mesh(new THREE.BoxGeometry(lang, hoch, dick, teile), st.glas ? m.glas : wandStoffe(e, w, s, lang, hoch));
        const v = st.versatz || 0;
        box.position.set(w.a[0] + w.u[0] * s + w.n[0] * v, (st.unten + st.oben) / 2, -(w.a[1] + w.u[1] * s + w.n[1] * v));
        box.rotation.y = Math.atan2(w.u[1], w.u[0]);
        if (e.dach) {
          // a gable wall goes up to the roof, but only its top piece: a sill under a door stays a sill
          const giebel = Math.abs(w.u[1]) > 0.9 && e.dach.flaechen.some((f) => [f.x0, f.x1].some((x) => Math.abs(w.a[0] - x) < 0.45)) &&
            !w.stuecke.some((o) => o !== st && o.unten >= st.oben - 0.001 && o.s0 < st.s1 && o.s1 > st.s0);
          if (!wandAnDach(THREE, box, e.dach, { giebel, unten: st.unten })) continue;
          dachZahl.waende++;
        }
        box.userData.gltf = { teil: 'wand', wand: w.id, glas: !!st.glas };
        zu.add(st.glas && !st.rahmen ? box : mitKante(box));
        if (!st.glas) akzente(zu, e, w, st);
        if (st.gelaender) gelaender(zu, w, st);
      }
      for (const o of w.oeffnungen) if (o.fluegel) fluegel(zu, o);
    }
    // the roof outside, over the floor that has one
    if (e.dach) {
      const fenster = (e.roh.fenster || []).filter((o) => o.pos).map((o) => ({ x: o.pos[0], y: o.pos[1], breite: o.breite_m ?? 0.8,
        hoehe: o.hoehe_m ?? 1.2, mitte: e.boden + (o.bruestung_m ?? 0.9) + (o.hoehe_m ?? 1.2) / 2 }));
      const z = dachBauen(THREE, { dach: e.dach, gruppe: ganz, oben: e.oben, raeume: e.raeume, treppen: haus.treppen.filter((S) => S.U === e).map((S) => S.umriss), fenster, stoff: m.dach, glas: m.dachfenster, schneideAlle });
      for (const k of Object.keys(z)) dachZahl[k] += z[k];
    }
  }
  for (const e of haus.etagen) beschneiden(THREE, e);
  return { schilder, handlaeufe, schatten, tuerfluegel, treppen: treppenZahl, dach: dachZahl };
}

const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
function ueberlappen(a, b) {
  const r = rahmen(a), q = rahmen(b);
  return Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) > 0.01 && Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) > 0.01;
}

// the materials of a stair: treads and handrail in wood (its `farbe` over it), risers and stringers in white
let treppenStoffCache = null;
function treppenStoffe(S) {
  const f = farbenCache, T = f.token;
  if (!treppenStoffCache) {
    const holz = T.warn.clone().offsetHSL(0.03, -0.5, 0.2);
    treppenStoffCache = {
      tritt: new THREE.MeshLambertMaterial({ color: holz }), holz: new THREE.MeshLambertMaterial({ color: holz.clone().offsetHSL(0, 0, -0.08) }),
      setz: new THREE.MeshLambertMaterial({ color: f.wand, side: THREE.DoubleSide }), wange: new THREE.MeshLambertMaterial({ color: f.wand.clone().offsetHSL(0, 0, -0.04), side: THREE.DoubleSide }),
      // the fittings a plan may name (treppen.js ausstattung): dark wooden treads, black steel stringers, an oak cap and
      // rail, a step light (its own copy each, lit by its device in dinge.js)
      trittDunkel: new THREE.MeshLambertMaterial({ color: T.warn.clone().offsetHSL(0.02, -0.45, -0.12) }),
      schwarz: new THREE.MeshLambertMaterial({ color: T.ink.clone(), side: THREE.DoubleSide }),
      eiche: new THREE.MeshLambertMaterial({ color: holz.clone().offsetHSL(0, 0.05, 0.05) }),
      licht: new THREE.MeshLambertMaterial({ color: T.panel.clone() }),
    };
  }
  if (!S.farbe) return treppenStoffCache;
  return { ...treppenStoffCache, tritt: new THREE.MeshLambertMaterial({ color: new THREE.Color(S.farbe) }) };
}

// All floors are drawn at once, each in its band of heights, so that from a stair one sees the floor above and below
// through the hole and no two floors' walls lie in one another: a floor from its own floor's height up to the next
// floor's (the lowest from below everything, the highest to above everything). A floor's floors end just under the
// next one's, its walls and ceilings just over it. A half floor's own floor (a room off a landing, below its floor's band) and the
// stairs are not cut. Each floor its own copies of its materials, for its planes.
//
// Ceilings are opaque (owner 2026-12-21: „Durch die Decken scheinen die Wände von oben durch.“): a floor's walls, stairs
// and things start just over the floor below's ceiling (untenWand) and end just under the next floor's floor
// (obenWand), so neither reaches into the other's ceiling or floor, where its few millimetres showed through as
// lines; only the ceilings reach a little over the band, to close it.
function beschneiden(THREE, e) {
  const ebene = (y) => new THREE.Plane(new THREE.Vector3(0, y, 0), 1e6);
  const unten = ebene(1), oben = ebene(-1), obenBoden = ebene(-1), untenWand = ebene(1), obenWand = ebene(-1);
  e.schnitt = { unten, oben, obenBoden, untenWand, obenWand };
  const kopien = new Map();
  const weg = (o) => { for (let p = o; p && p !== e.gruppe; p = p.parent) if (p.userData.unbeschnitten) return true; return false; };
  e.gruppe.traverse((o) => {
    if (!o.material || Array.isArray(o.material) && !o.material.length || weg(o)) return;
    const teil = o.userData.gltf ? o.userData.gltf.teil : o.parent && o.parent.userData.gltf ? o.parent.userData.gltf.teil : null;
    // a floor's edge lines 3 mm over it, a ceiling's 3 mm under it: lines are seen from both sides, and at the height
    // where a ceiling meets the floor above they shone through it as thin lines (measured: durchscheinen, the real
    // house, 2026-12-21)
    if (o.isLineSegments && (teil === 'boden' || teil === 'decke') && !o.userData.gehoben) {
      o.position.y += teil === 'boden' ? 0.003 : -0.003;
      o.userData.gehoben = true;
    }
    const stoffe = Array.isArray(o.material) ? o.material : [o.material];
    const neu = stoffe.map((mat) => {
      const key = `${mat.uuid}|${teil}`;
      if (!kopien.has(key)) {
        const k = mat.clone();
        if (o.isMesh && teil === 'boden') k.side = THREE.FrontSide; // a floor is seen from above
        if (o.isMesh && teil === 'decke') k.side = THREE.BackSide; // a ceiling from below
        k.clippingPlanes = teil === 'boden' ? [unten, obenBoden] : teil === 'decke' ? [unten, oben] : [untenWand, obenWand];
        kopien.set(key, k);
      }
      return kopien.get(key);
    });
    o.material = Array.isArray(o.material) ? neu : neu[0];
  });
}

// each door of the plan, walked through: rays across its opening (between its jambs, from just over its sill to just
// under its lintel) against everything built of the house, every floor, as cut to its band; what one of them hits
// stands in the door (owner 2026-12-20: „Hier ist eine Tür halb zur Wand geworden“)
function tuerenPruefen(haus) {
  const strahl = new THREE.Raycaster(), alles = [];
  for (const e of haus.etagen) {
    e.gruppe.updateMatrixWorld(true);
    e.gruppe.traverse((o) => { if (o.isMesh && o.userData.gltf && ['wand', 'treppe', 'boden', 'decke'].includes(o.userData.gltf.teil)) alles.push({ o, e }); });
  }
  const sichtbar = (o, p) => { const ms = Array.isArray(o.material) ? o.material : [o.material]; return ms.some((m) => !(m.clippingPlanes || []).some((c) => c.distanceToPoint(p) < -0.001)); };
  const aus = [];
  for (const e of haus.etagen) {
    for (const w of e.waende) {
      for (const o of w.oeffnungen.filter((x) => x.tuer && !x.kopie)) {
        const im = new Map(), [d0, d1] = o.schiebe ? (o.schiebe[0] > o.s0 + 0.01 ? [o.s0, o.schiebe[0]] : [o.schiebe[1], o.s1]) : [o.s0, o.s1];
        for (const a of [0.15, 0.5, 0.85]) {
          for (const b of [0.1, 0.5, 0.9]) {
            const s = d0 + (d1 - d0) * a, z = o.unten + 0.05 + (o.oben - o.unten - 0.1) * b, weg = w.d / 2 + 0.3;
            const p = [w.a[0] + w.u[0] * s + w.n[0] * weg, w.a[1] + w.u[1] * s + w.n[1] * weg];
            strahl.set(new THREE.Vector3(p[0], z, -p[1]), new THREE.Vector3(-w.n[0], 0, w.n[1]));
            strahl.far = 2 * weg;
            for (const t of strahl.intersectObjects(alles.map((x) => x.o), false)) {
              if (!sichtbar(t.object, t.point)) continue;
              const x = alles.find((q) => q.o === t.object), g = t.object.userData.gltf;
              im.set(`${x.e.id}/${g.teil}/${g.wand || g.ziel || g.raum}`, [+t.point.x.toFixed(2), +(-t.point.z).toFixed(2), +t.point.y.toFixed(2)]);
            }
          }
        }
        aus.push({ etage: e.id, wand: w.id, s: +((o.s0 + o.s1) / 2).toFixed(2), unten: +o.unten.toFixed(2), oben: +o.oben.toFixed(2), frei: !im.size, im_weg: [...im.keys()], ...(im.size ? { bei: [...im.values()][0] } : {}) });
      }
    }
  }
  return aus;
}

// the ceilings, looked at from below (owner 2026-12-21: „Durch die Decken scheinen die Wände von oben durch.“): from
// eye height on a grid in every closed room of every floor, a ray straight up and eight at 50° up, against everything
// drawn (as cut to its band, glass and light seen through); what a ray meets first above the room must be its own
// floor's (its ceiling, a wall, a thing) or a stair, never another floor's wall, floor or thing, except where a stair
// goes up through the ceiling
function deckenPruefen(haus) {
  const strahl = new THREE.Raycaster(), alles = [];
  for (const e of haus.etagen) {
    e.gruppe.updateMatrixWorld(true);
    e.gruppe.traverse((o) => { if (o.isMesh && o.visible !== false) alles.push(o); });
  }
  const etageVon = (o) => { for (let p = o; p; p = p.parent) { const e = haus.etagen.find((x) => x.gruppe === p); if (e) return e; } return null; };
  const teilVon = (o) => { for (let p = o; p; p = p.parent) if (p.userData.gltf) return p.userData.gltf; return {}; };
  const durch = (o, p) => { // glass, a light's cone or glow, a shadow: seen through; a part cut away here: not there
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    return ms.every((m) => (m.transparent && m.opacity < 0.6) || (m.clippingPlanes || []).some((c) => c.distanceToPoint(p) < -0.0005));
  };
  const aus = { strahlen: 0, falsch: 0, raeume: 0, beispiele: [] };
  for (const e of haus.etagen) {
    const loecher = haus.treppen.filter((S) => S.L === e || S.U === e).map((S) => S.umriss);
    for (const r of e.raeume.filter((x) => x.begehbar && !x.offen)) {
      aus.raeume++;
      // a room written in two floors (a garage at half height, in the cellar's and the ground floor's plan) is one room
      const eigen = haus.etagen.filter((e2) => e2 === e || e2.raeume.some((r2) => Math.abs(r2.boden - r.boden) < 0.01 && innen(mitte(r.umriss), r2.umriss)));
      const b = rahmen(r.umriss);
      for (let x = b.x0 + 0.35; x < b.x1 - 0.3; x += 0.7) {
        for (let y = b.y0 + 0.35; y < b.y1 - 0.3; y += 0.7) {
          if (!innen([x, y], r.umriss) || abstandZumRand([x, y], r.umriss) < 0.3 || loecher.some((l) => innen([x, y], l))) continue;
          const auge = new THREE.Vector3(x, r.boden + AUGE, -y);
          for (let k = -1; k < 8; k++) {
            const a = (k * Math.PI) / 4, hoch = k < 0 ? 1 : Math.sin((50 * Math.PI) / 180), weit = k < 0 ? 0 : Math.cos((50 * Math.PI) / 180);
            strahl.set(auge, new THREE.Vector3(Math.sin(a) * weit, hoch, -Math.cos(a) * weit).normalize());
            strahl.far = 8;
            aus.strahlen++;
            const t = strahl.intersectObjects(alles, false).find((h) => !durch(h.object, h.point));
            if (!t) continue;
            const e2 = etageVon(t.object), g = teilVon(t.object), q = [t.point.x, -t.point.z];
            if (!e2 || eigen.includes(e2) || g.teil === 'treppe' || !e.raeume.some((x) => innen(q, x.umriss)) || loecher.some((l) => innen(q, l))) continue;
            aus.falsch++;
            if (aus.beispiele.length < 12) aus.beispiele.push({ etage: e.id, raum: r.name, x: +x.toFixed(2), y: +y.toFixed(2), richtung: k,
              getroffen: `${e2.id}/${g.teil || '?'}/${g.wand || g.name || g.raum || ''}`, hoehe: +t.point.y.toFixed(3) });
          }
        }
      }
    }
  }
  return aus;
}

// the bands: each floor from its own height to the next one's; a few millimetres over for walls and ceilings
function baenderSetzen(haus) {
  const reihe = [...haus.etagen].sort((a, b) => a.boden - b.boden);
  reihe.forEach((e, i) => {
    const von = i ? e.boden : -1e6, bis = i < reihe.length - 1 ? reihe[i + 1].boden : 1e6;
    e.schnitt.unten.constant = -(von - 0.004);
    e.schnitt.oben.constant = bis + 0.004;
    e.schnitt.obenBoden.constant = bis - 0.004;
    e.schnitt.untenWand.constant = -(von + 0.002);
    e.schnitt.obenWand.constant = bis - 0.002;
    e.band = [von, bis];
  });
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

// can one see from p to q at height z on floor e? No solid wall piece between them (glass is seen through); the last
// 12 cm before q are q's own (a picture on its wall)
export function sichtFrei(e, p, q, z) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  for (let t = 0; t < l - 0.12; t += 0.04) {
    const x = p[0] + ((q[0] - p[0]) * t) / l, y = p[1] + ((q[1] - p[1]) * t) / l;
    for (const w of e.waende) {
      const s = (x - w.a[0]) * w.u[0] + (y - w.a[1]) * w.u[1], d = Math.abs((x - w.a[0]) * w.n[0] + (y - w.a[1]) * w.n[1]);
      if (s < 0 || s > w.l || d > w.d / 2) continue;
      if (w.stuecke.some((st) => !st.glas && st.s0 <= s && s <= st.s1 && st.unten <= z && z <= st.oben)) return false;
    }
  }
  return true;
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

// what stops a person at q on floor e: a wall, a void, a stair's railing (at the height h one stands on)
function hindernis(e, haus, [x, y], h = null) {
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
  if (h != null && gelaenderIm(haus, [x, y], h, RADIUS)) return 'geländer';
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
  // the help: once a device, small at the bottom, fading after 4 s; never again once one walked or looked (stick, drag,
  // key; owner 2026-12-21: it sat in the middle of the view). Remembered on the device (localStorage)
  const HILFE = 'rundgang.hilfe';
  let hilfeDa = false;
  const gemerkt = () => { try { return localStorage.getItem(HILFE) === 'weg'; } catch { return false; } };
  function hilfeZeigen() {
    if (gemerkt()) return;
    hilfeDa = true;
    hilfe.classList.remove('weg');
    erzaehle('hilfe', { zustand: 'gezeigt', grund: 'erstes_mal' });
    setTimeout(() => hilfeWeg('zeit', false), 4000);
  }
  // hilfeWeg: the help fades (grund: why); merken: for good on this device (a move or a look, not the clock)
  function hilfeWeg(grund, merken = true) {
    if (merken && !gemerkt()) { try { localStorage.setItem(HILFE, 'weg'); } catch { /* no storage: it fades only */ } }
    if (!hilfeDa) return;
    hilfeDa = false;
    hilfe.classList.add('weg');
    erzaehle('hilfe', { zustand: 'weg', grund });
  }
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
    renderer.localClippingEnabled = true; // the floors' bands (beschneiden)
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
  const { schilder, handlaeufe, schatten, tuerfluegel, treppen: treppenZahl, dach: dachZahl } = bauen(haus, f);
  baenderSetzen(haus);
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
  // boden: the eye's floor, following `flaeche` (what one stands on) smoothly; teil: the part of a stair under you
  const ich = { e: erd, x: 0, y: 0, boden: erd.boden, flaeche: erd.boden, blick: 0, neigung: 0, lauf: 0, raum: null, teil: null, S: null };
  const [sx, sy] = startPunkt(erd);
  Object.assign(ich, { x: sx, y: sy, blick: weitesterBlick(erd, haus, [sx, sy]) });
  // what is in the house: Homes' devices, furniture and photos (dinge.js)
  const dinge = dingeStarten({ THREE, haus, f, ich, kamera, welt, schild, erzaehle, innen, mitte, abstand: abstandZurStrecke,
    sicht: (q) => sichtFrei(ich.e, [ich.x, ich.y], q, ich.boden + AUGE) });
  // a stair's step lights are its device's too: lit with it, a tap switches it
  for (const S of haus.treppen) if (S.ausstattung && S.ausstattung.licht && S.ausstattung.licht.geraet) window.rundgangDinge.lichter(S.ausstattung.licht.geraet, S.stufenlichter || []);
  // the page opens on the one map (karte.js); a room's „Hineingehen“ is the way into the walk, „Zur Karte“ the one way
  // back to the same place on the map (its floor, zoom and the room's sheet)
  const drinnenEl = document.getElementById('drinnen');
  let zurueck = null; // where the walk was entered from: {e, i, sicht}
  function drinnen(grund) {
    if (document.body.dataset.ansicht === '3d') return;
    document.body.dataset.ansicht = '3d';
    drinnenEl.hidden = false;
    ich.drinWar = true;
    groesse();
    letzt = performance.now();
    erzaehle('ansicht', { ansicht: '3d', grund, etage: ich.e.id, raum: ich.raum ? ich.raum.name : null });
    hilfeZeigen();
  }
  // a free spot of room r near its middle: no wall, and no thing of the floor within 30 cm (one stands beside the sofa,
  // never in it)
  function freiIn(e, r) {
    const [mx, my] = mitte(r.umriss), dinge = (window.rundgangDinge.liste || []).filter((m) => m.etage === e.id && (m.h ?? 1) > 0.05);
    const imDing = ([x, y]) => dinge.some((m) => {
      const c = Math.cos(-(m.w || 0)), s = Math.sin(-(m.w || 0)), dx = x - m.x, dy = y - m.y;
      return Math.abs(c * dx - s * dy) < m.b / 2 + 0.3 && Math.abs(s * dx + c * dy) < m.t / 2 + 0.3;
    });
    for (let k = 0; k < 600; k++) {
      const a = k * 2.4, d = 0.05 * Math.sqrt(k), p = [mx + Math.cos(a) * d, my + Math.sin(a) * d];
      if (innen(p, r.umriss) && !hindernis(e, haus, p) && !imDing(p)) return p;
    }
    return null;
  }
  function hinein(e, i, sicht) {
    const r = e.raeume[i];
    let p = r && freiIn(e, r);
    if (!p || !raumBei(e, p)) p = startPunkt(e);
    zurueck = { e, i, sicht };
    if (e !== ich.e) etageSetzen(e, 'hineingehen');
    ich.teil = null; ich.S = null;
    Object.assign(ich, { x: p[0], y: p[1], blick: weitesterBlick(e, haus, p), neigung: 0 });
    stellen(e, p, bodenBei(e, p) ?? e.boden);
    ich.boden = ich.flaeche;
    ich.raum = undefined;
    raumPruefen();
    drinnen('hineingehen');
  }
  document.getElementById('zurKarte').addEventListener('click', () => {
    drinnenEl.hidden = true;
    tasten.clear();
    erzaehle('ansicht', { ansicht: 'karte', etage: ich.e.id, raum: ich.raum ? ich.raum.name : null });
    const z = zurueck && zurueck.e === ich.e ? zurueck : { e: ich.e, i: ich.raum ? ich.e.raeume.indexOf(ich.raum) : -1, sicht: null };
    karteSicht.zurueck(z.e, z.i, z.sicht);
  });
  // an admin's „Als 3D-Datei speichern“: the same scene as a glTF file (export.js)
  const exportieren = exportStarten({ THREE, haus, erzaehle, raumName });
  const karteSicht = karteStarten({ haus, ich, dinge: window.rundgangDinge, erzaehle, innen, mitte, hinein, exportieren });

  // ---- floors, stairs, rooms ----

  function raumBei(e, p) {
    return e.raeume.find((r) => r.begehbar && innen(p, r.umriss)) || null;
  }
  function zeigeOrt() {
    const wo = ich.raum ? raumName(ich.raum.anzeige || ich.raum.name) : ich.teil ? (ich.teil.art === 'podest' ? 'Podest' : 'Treppe') : 'unterwegs';
    ort.textContent = `${ich.e.name} · ${wo}`;
  }
  function raumPruefen() {
    const r = raumBei(ich.e, [ich.x, ich.y]);
    if (r !== ich.raum) {
      ich.raum = r;
      if (r) erzaehle('raum', { name: r.name, etage: ich.e.id, x: +ich.x.toFixed(2), y: +ich.y.toFixed(2) });
      zeigeOrt();
    }
  }
  // the level you are on: its floor's button, its map, its garden; every floor stays drawn in its band
  function etageSetzen(ziel, grund) {
    if (ziel === ich.e && grund !== 'start') return;
    const von = ich.e;
    ich.e = ziel;
    for (const e of haus.etagen) e.draussen.visible = e === ziel;
    ich.raum = undefined;
    erzaehle('etage', { id: ziel.id, name: ziel.name, grund, ...(grund === 'treppe' ? { von: von.id } : {}) });
    raumPruefen();
  }
  // what is under you now: a tread, a landing, a floor (stehen, treppen.js); h: the height you come from
  function stellen(e, p, h) {
    const st = stehen(haus, e, p, h, bodenBei) || { h: bodenBei(e, p) ?? h, e };
    teilSetzen(st);
    ich.flaeche = st.h;
    return st;
  }
  function teilSetzen(st) {
    const neu = st.teil ? `${haus.treppen.indexOf(st.S)}|${st.teil.art}|${st.teil.i}|${st.teil.stufe ?? ''}` : '';
    const alt = ich.teil ? `${haus.treppen.indexOf(ich.S)}|${ich.teil.art}|${ich.teil.i}|${ich.teil.stufe ?? ''}` : '';
    if (neu !== alt) {
      if (st.teil && st.teil.art === 'lauf') {
        erzaehle('stufe', { treppe: haus.treppen.indexOf(st.S), lauf: st.teil.i, stufe: st.teil.stufe, hoehe: +st.h.toFixed(3), etage: (st.e || ich.e).id });
      } else if (st.teil || ich.teil) {
        erzaehle('treppe', { treppe: haus.treppen.indexOf((st.S || ich.S)), teil: st.teil ? st.teil.art : 'weg', podest: st.teil ? st.teil.i : null,
          hoehe: +st.h.toFixed(3), zu: st.teil && st.S.podeste[st.teil.i] && st.S.podeste[st.teil.i].zu ? st.S.podeste[st.teil.i].zu.id : null });
      }
    }
    const war = !!ich.teil;
    ich.teil = st.teil || null;
    ich.S = st.S || null;
    if (war !== !!ich.teil || (ich.teil && neu.split('|')[1] !== alt.split('|')[1])) zeigeOrt();
  }
  // a floor's button: there at once, where you stand if that is walkable there, else in its biggest room
  function wechsle(id, grund) {
    const ziel = haus.etage(id);
    if (!ziel) return;
    let p = [ich.x, ich.y];
    const begehbar = (q) => !hindernis(ziel, haus, q) && raumBei(ziel, q);
    if (!begehbar(p)) p = startPunkt(ziel);
    ich.x = p[0]; ich.y = p[1];
    ich.teil = null; ich.S = null;
    stellen(ziel, p, bodenBei(ziel, p) ?? ziel.boden);
    ich.boden = ich.flaeche;
    etageSetzen(ziel, grund);
  }

  // ---- input ----
  const tasten = new Set(), stick = { id: null, ox: 0, oy: 0, f: 0, s: 0 }, blickZug = { id: null, x: 0, y: 0 };
  const stickEl = document.getElementById('stick'), knauf = stickEl.querySelector('i');
  const taste = (e) => (e.code && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase());
  window.addEventListener('keydown', (e) => {
    if (document.body.dataset.ansicht !== '3d') return; // on the map the keys are the page's (the search's field)
    tasten.add(taste(e));
    if (e.key.startsWith('Arrow')) e.preventDefault();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(taste(e))) hilfeWeg('taste');
  });
  window.addEventListener('keyup', (e) => tasten.delete(taste(e)));
  window.addEventListener('blur', () => tasten.clear());
  // walking is the joystick, always there at the bottom left (owner 2026-12-20: „lass uns einen Joystick bitte permanent
  // einblenden“): its knob's way from the middle is the direction and the speed, it springs back when let go; a finger or
  // the mouse anywhere else turns the view, never walks. On a flight the stairs' own steering still takes the push.
  const STICK_WEG = 40;
  stickEl.addEventListener('pointerdown', (e) => {
    if (stick.id !== null) return;
    const r = stickEl.getBoundingClientRect();
    Object.assign(stick, { id: e.pointerId, ox: r.left + r.width / 2, oy: r.top + r.height / 2, f: 0, s: 0 });
    stickEl.setPointerCapture(e.pointerId);
    stickZiehen(e);
    hilfeWeg('stick');
    e.preventDefault();
  });
  function stickZiehen(e) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const l = Math.hypot(dx, dy);
    if (l > STICK_WEG) { dx *= STICK_WEG / l; dy *= STICK_WEG / l; }
    stick.f = -dy / STICK_WEG; stick.s = dx / STICK_WEG;
    knauf.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  const stickLos = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = null; stick.f = stick.s = 0;
    knauf.style.transform = '';
  };
  stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) stickZiehen(e); });
  stickEl.addEventListener('pointerup', stickLos);
  stickEl.addEventListener('pointercancel', stickLos);
  stickEl.addEventListener('lostpointercapture', stickLos);
  welt.addEventListener('pointerdown', (e) => {
    if (blickZug.id !== null) return;
    Object.assign(blickZug, { id: e.pointerId, x: e.clientX, y: e.clientY });
    welt.setPointerCapture(e.pointerId);
  });
  welt.addEventListener('pointermove', (e) => {
    if (e.pointerId !== blickZug.id) return;
    if (Math.hypot(e.clientX - blickZug.x, e.clientY - blickZug.y) > 2) hilfeWeg('umsehen');
    ich.blick = (ich.blick + (e.clientX - blickZug.x) * 0.3 + 360) % 360;
    ich.neigung = Math.max(-1.2, Math.min(1.2, ich.neigung - (e.clientY - blickZug.y) * 0.005));
    blickZug.x = e.clientX; blickZug.y = e.clientY;
  });
  const loslassen = (e) => { if (e.pointerId === blickZug.id) blickZug.id = null; };
  welt.addEventListener('pointerup', loslassen);
  welt.addEventListener('pointercancel', loslassen);

  // ---- each frame ----
  const gemeldet = new Map();
  // a step to q: blocked by a wall or a railing, or where nothing is within a step of where you stand (an edge)
  function versuche(q) {
    const h = hindernis(ich.e, haus, q, ich.flaeche);
    if (h) return { h };
    const st = stehen(haus, ich.e, q, ich.flaeche, bodenBei);
    return st ? { st } : { h: 'kante' };
  }
  function gehe(dx, dy) {
    let weg = 0;
    for (let [mx, my] of [[dx, 0], [0, dy]]) {
      if (!mx && !my) continue;
      const q = [ich.x + mx, ich.y + my];
      let v = versuche(q);
      const h = v.h;
      // blocked: go as close as the wall lets you (a slow frame is a long step)
      for (let i = 0; h && i < 5; i++) {
        mx /= 2; my /= 2;
        const naeher = [ich.x + mx, ich.y + my], w = versuche(naeher);
        if (!w.h) { ich.x = naeher[0]; ich.y = naeher[1]; weg += Math.abs(mx + my); auf(w.st); }
      }
      if (h) {
        const jetzt = performance.now();
        if (!(gemeldet.get(h) > jetzt - 1000)) { // once a second a wall, also in the page's first second
          gemeldet.set(h, jetzt);
          erzaehle('wand', { wand: h, etage: ich.e.id, x: +ich.x.toFixed(2), y: +ich.y.toFixed(2) });
        }
        continue;
      }
      ich.x = q[0]; ich.y = q[1]; weg += Math.abs(mx + my);
      auf(v.st);
    }
    ich.lauf += weg;
    if (weg) hilfeWeg('gegangen');
  }
  // standing on what a step found: its height, its part of a stair, its floor
  function auf(st) {
    teilSetzen(st);
    ich.flaeche = st.h;
    if (st.e && st.e !== ich.e) etageSetzen(st.e, 'treppe');
  }
  let letzt = performance.now(), sek = letzt, bilder = 0;
  const warten = []; // tests: who waits for how many more frames (window.rundgang.bilder, e2e only)
  function schritt(jetzt) {
    for (let i = warten.length - 1; i >= 0; i--) if (--warten[i].n <= 0) warten.splice(i, 1)[0].fertig();
    if (document.body.dataset.ansicht !== '3d') { letzt = jetzt; sek = jetzt; bilder = 0; return; } // on the map nothing of the walk runs
    const dt = Math.min(0.2, (jetzt - letzt) / 1000); // a step stays shorter than a wall is thick
    letzt = jetzt;
    bewegen(dt);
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
  // a step of the walk: the keys and the stick move you dt seconds on, the eye follows what you stand on
  function bewegen(dt) {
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
      const a = (ich.blick * Math.PI) / 180, aufLauf = ich.teil && ich.teil.art === 'lauf', v = TEMPO * dt * (aufLauf ? AUF_STUFEN : 1);
      let dx = (fw * Math.sin(a) + sw * Math.cos(a)) * v, dy = (fw * Math.cos(a) - sw * Math.sin(a)) * v;
      // on a flight a push roughly up or down it goes along it, and round a winder the view turns with it: the thumb
      // only pushes forward
      const d = aufLauf && richtung(ich.S, ich.teil, [ich.x, ich.y]);
      if (d) {
        const lv = Math.hypot(dx, dy), c = (dx * d[0] + dy * d[1]) / (lv || 1);
        if (Math.abs(c) > 0.5) {
          const k = Math.sign(c);
          dx = d[0] * k * lv; dy = d[1] * k * lv;
          gehe(dx, dy);
          const d2 = richtung(ich.S, ich.teil, [ich.x, ich.y]);
          if (d2 && fw > 0.3 && Math.abs(sw) < 0.5) {
            const dreh = (Math.atan2(d2[0] * k, d2[1] * k) - Math.atan2(d[0] * k, d[1] * k)) * (180 / Math.PI);
            ich.blick = (ich.blick + ((dreh + 540) % 360) - 180 + 360) % 360;
          }
        } else gehe(dx, dy);
      } else gehe(dx, dy);
      raumPruefen();
    }
    // the eye follows what you stand on: quick on a flight (each step), gentler on a half floor's threshold
    // (and never faster than HEBEN: a slow frame does not make a step a jump)
    const ziel = ich.flaeche, rate = ich.teil ? 14 : 6, d = (ziel - ich.boden) * Math.min(1, dt * rate);
    ich.boden += Math.sign(d) * Math.min(Math.abs(d), HEBEN * dt);
    if (Math.abs(ziel - ich.boden) < 0.002) ich.boden = ziel;
  }

  // ---- the small map, in the page's own theme (owner 2026-12-21): the floor you are on as the top view draws it, the
  // layers you switched on there under and over it (Roberts Karte, Grundriss, WLAN), its devices as the same symbols,
  // small and live (a lamp on glows in its colour), and where you stand ----
  const kc = document.getElementById('karte'), kx = kc.getContext('2d');
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  const kartenLaden = bilderLader(() => {}); // drawn each frame: a picture shows once it has loaded
  const KLEIN = 9; // canvas px: a device's symbol on the small map (the top view's are 13 css px)
  let kartenSymbole = null, kartenStand = { ebenen: [], symbole: [] }, kartenPx = null; // laid once per floor and list (legen)
  function karte() {
    const g = ich.e.grenzen, rand = 10, W = kc.width, H = kc.height, D = window.rundgangDinge;
    const s = Math.min((W - 2 * rand) / (g.x1 - g.x0), (H - 2 * rand) / (g.y1 - g.y0));
    const px = ([x, y]) => [rand + (x - g.x0) * s, H - rand - (y - g.y0) * s], mass = { s, bx: rand - g.x0 * s, by: H - rand + g.y0 * s };
    kx.clearRect(0, 0, W, H);
    kartenPx = px;
    const ebenen = D ? D.ebenen : {}, id = ich.e.id;
    const unter = ebenen.karte && karteVon((D.robertsKarte || {})[id], kartenLaden);
    if (unter) bildMalen(kx, unter, mass);
    const gb = ebenen.grundriss && grundrissVon((D.grundrissBild || {})[id], kartenLaden);
    if (gb) bildMalen(kx, gb, mass, 0.6);
    grundMalen(kx, ich.e, { px, s, tok, hier: ich.raum, alpha: unter || gb ? 0.45 : 1 });
    const w = ebenen.wlan && (D.wlan || {})[id];
    if (w) wlanMalen(kx, w, mass, tok);
    const liste = (D && D.geraeteListe) || [];
    if (!kartenSymbole || kartenSymbole.liste !== liste || kartenSymbole.id !== id) {
      kartenSymbole = { liste, id, symbole: symboleLegen(liste.filter((d) => d.etage === id), px, KLEIN, 1) };
    }
    const live = (gid) => (D && D.zustand(gid)) || {};
    symboleMalen(kx, kartenSymbole.symbole, KLEIN, { tok, dpr: KLEIN / 13, live });
    pfeilMalen(kx, px([ich.x, ich.y]), ich.blick, 14, tok);
    const k = W / (kc.clientWidth || W); // canvas px a css px
    kartenStand = { ebenen: ['geraete', unter && 'karte', gb && 'grundriss', w && 'wlan'].filter(Boolean), gezeichnet: kc.gezeichnet,
      symbole: kartenSymbole.symbole.map((q) => ({ id: q.d.id, x: q.x / k, y: q.y / k, an: !!live(q.d.id).an })) };
  }

  window.rundgang = {
    // the small map as last drawn: the layers on it, each device's symbol (css px on #karte, its live on/off); the
    // colour [r, g, b, a] of one css pixel of it, or of the point m (metres) of the floor
    get karte() { return kartenStand; },
    kartePixel(x, y) { const k = kc.width / (kc.clientWidth || kc.width); return [...kx.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data]; },
    karteBei(m) { const [x, y] = kartenPx(m); return [...kx.getImageData(Math.round(x), Math.round(y), 1, 1).data]; },
    get position() { return { x: ich.x, y: ich.y, boden: ich.boden, auge: ich.boden + AUGE, flaeche: ich.flaeche, teil: ich.teil ? { ...ich.teil } : null }; },
    get etage() { return ich.e.id; },
    get sichtbar() { return haus.etagen.filter((e) => e.gruppe.visible).map((e) => e.id); }, // every floor, each in its band
    get raum() { return ich.raum ? ich.raum.name : null; },
    get lauf() { return ich.lauf; },
    get blick() { return ich.blick; },
    etagen: haus.etagen.map((e) => e.id),
    treppen: treppenBeschreiben(haus), // each stair's flights and landings, as the walk has them
    himmel: [f.himmel.r, f.himmel.g, f.himmel.b].map((v) => Math.round(v * 255)), // the sky's colour, linear (for a test's look up)
    get ansicht() { return document.body.dataset.ansicht; },
    // for tests and pictures: into the walk where you stand; stand somewhere (boden: near which height, on a stair:
    // which tread or landing), which is inside too
    drinnen: () => drinnen('test'),
    // tests only (the e2e's init script sets window.RUNDGANG_E2E): walk on the test's clock, not the machine's (a key
    // held for at most sekunden, in steps of 1/60 s, until bis() holds; each step's ms, eye, floor and tread), and
    // wait until n more frames are drawn — so a slow machine walks as far and shows the same picture, only later
    ...(window.RUNDGANG_E2E ? {
      gehen(taste, sekunden, bis) {
        tasten.add(taste);
        const spur = [];
        try {
          for (let n = 0; n < sekunden * 60 && !(bis && bis()); n++) {
            bewegen(1 / 60);
            spur.push({ t: ((n + 1) * 1000) / 60, auge: ich.boden + AUGE, flaeche: ich.flaeche, stufe: ich.teil && ich.teil.art === 'lauf' ? ich.teil.stufe : null });
          }
        } finally { tasten.delete(taste); }
        return spur;
      },
      bilder: (n = 2) => new Promise((fertig) => warten.push({ n: n + 1, fertig })),
    } : {}),
    setze({ x = ich.x, y = ich.y, etage, blick, neigung, boden } = {}) {
      drinnen('setze');
      const e = (etage && haus.etage(etage)) || ich.e;
      Object.assign(ich, { x, y });
      hilfeWeg('setze', false);
      if (blick != null) ich.blick = blick;
      if (neigung != null) ich.neigung = neigung;
      ich.teil = null; ich.S = null;
      const st = stellen(e, [x, y], boden ?? bodenBei(e, [x, y]) ?? (e === ich.e ? ich.flaeche : e.boden));
      ich.boden = ich.flaeche;
      if (e !== ich.e) etageSetzen(e, 'setze');
      if (st.e && st.e !== ich.e) etageSetzen(st.e, 'setze');
      ich.raum = undefined;
      raumPruefen();
      zeigeOrt();
      return this.position;
    },
    wechsle: (id) => { drinnen('setze'); wechsle(id, 'knopf'); },
    // the ceilings from below, every floor (deckenPruefen); its line in the log too
    decken() { const d = deckenPruefen(haus); erzaehle('decken', d); return d; },
    // the picture from where you stand, once with every floor and once with only yours (and a room another floor also
    // writes): the pixels that differ are another floor seen through (a ceiling that lets it through), or a stairwell
    // the roof: what was built of it, and what one sees first from high above the plan point (x, y): its part and height
    dach(x, y) {
      const st = new THREE.Raycaster(new THREE.Vector3(x, 60, -y), new THREE.Vector3(0, -1, 0));
      const alle = [];
      for (const e of haus.etagen) e.gruppe.traverse((o) => { if (o.isMesh && o.visible && o.userData.gltf) alle.push(o); });
      const t = st.intersectObjects(alle, false)[0];
      const d = { gebaut: dachZahl, oben: t ? { teil: t.object.userData.gltf.teil, was: t.object.userData.gltf.was || null, z: +t.point.y.toFixed(3), wand: t.object.userData.gltf.wand || null, geo: t.object.geometry.type, glas: t.object.userData.gltf.glas } : null };
      erzaehle('dach', { x, y, ...d });
      return d;
    },
    // nur (for finding the cause): hide only what of the other floors it says yes to ((object, its part) → bool)
    durchscheinen(nur = null) {
      const lesen = () => { renderer.render(szene, kamera); const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return { px, w, h }; };
      const alle = lesen(), r = raumBei(ich.e, [ich.x, ich.y]);
      const zwilling = (e2) => e2 === ich.e || (r && e2.raeume.some((r2) => Math.abs(r2.boden - r.boden) < 0.01 && innen(mitte(r.umriss), r2.umriss)));
      const versteckt = [];
      for (const e2 of haus.etagen.filter((x) => !zwilling(x) && x.gruppe.visible)) {
        if (!nur) { versteckt.push(e2.gruppe); continue; }
        e2.gruppe.traverse((o) => { const t = o.userData.gltf || (o.parent && o.parent.userData.gltf) || {}; if (o !== e2.gruppe && o.visible && nur(o, t.teil)) versteckt.push(o); });
      }
      for (const o of versteckt) o.visible = false;
      const allein = lesen();
      for (const o of versteckt) o.visible = true;
      let n = 0;
      for (let i = 0; i < alle.px.length; i += 4) {
        if (Math.abs(alle.px[i] - allein.px[i]) + Math.abs(alle.px[i + 1] - allein.px[i + 1]) + Math.abs(alle.px[i + 2] - allein.px[i + 2]) > 30) n++;
      }
      const d = { etage: ich.e.id, x: +ich.x.toFixed(2), y: +ich.y.toFixed(2), blick: Math.round(ich.blick), neigung: +ich.neigung.toFixed(2), pixel: n, anteil: +(n / (alle.w * alle.h)).toFixed(5) };
      erzaehle('durchscheinen', d);
      return d;
    },
  };
  etageSetzen(erd, 'start');
  stellen(erd, [ich.x, ich.y], erd.boden);
  ich.boden = ich.flaeche;
  const alleRaeume = haus.etagen.flatMap((e) => e.raeume), alleWaende = haus.etagen.flatMap((e) => e.waende);
  erzaehle('start', { etagen: haus.etagen.length, raeume: haus.etagen.reduce((n, e) => n + e.raeume.length, 0),
    waende: haus.etagen.reduce((n, e) => n + e.waende.length, 0), etage: ich.e.id, raum: ich.raum ? ich.raum.name : null,
    x: +ich.x.toFixed(2), y: +ich.y.toFixed(2), blick: ich.blick,
    // what the plan says beyond walls and doors: rooms with their own colours, rooms in the open, glass walls, sliding doors, railings
    farben: alleRaeume.filter((r) => r.farben).length, aussen: alleRaeume.filter((r) => r.aussen).length,
    glaswaende: alleWaende.filter((w) => w.glas).length, schiebetueren: alleWaende.reduce((n, w) => n + w.oeffnungen.filter((o) => o.schiebe).length, 0),
    gelaender: alleWaende.reduce((n, w) => n + w.stuecke.filter((st) => st.rahmen && !w.glas).length, 0),
    handlauf: handlaeufe, schatten, tuerfluegel, himmel: 'verlauf', dach: dachZahl,
    // the stairs: where their flights come from (the plan, or derived from the outline), what was drawn of them
    treppen: haus.treppen.map((S) => ({ von: S.L.id, nach: S.U.id, quelle: S.quelle, laeufe: S.laeufe.length, podeste: S.podeste.length,
      stufen: S.laeufe.reduce((n, lf) => n + lf.n, 0), gelaender: S.gelaender.length })), treppenteile: treppenZahl });
  for (const t of tuerenPruefen(haus)) erzaehle('tuer', t);
  renderer.setAnimationLoop(schritt);
}

los();
