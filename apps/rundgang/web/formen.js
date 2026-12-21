// The furniture as things a person recognises at a glance (owner 2026-12-19, on the real house: crude boxes before):
// a few primitives per kind, in calm colours by material (wood, fabric, white lacquer), proportions from the usual
// norms (a seat at 45 cm, a table top at 75 cm), the sizes from Homes' thing, clamped. No textures, no models.
//
// formBauen(THREE, m, stoff, mehr) → { g, sitz, oben }: a group whose origin is the middle of the thing's footprint
// on the floor (or at its lower edge, `ab`), its front towards local +Z, its width along X. `m`: {form, name, b, t, h};
// `stoff(rolle)` a material by its role (holz, stoff, lack, …); `mehr`: {decke (m above the origin), lSeite (+1/-1: the
// end an L-shaped sofa's long part runs from)}. sitz: a chair's or sofa's seat height, oben: its highest point.

const zw = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function formBauen(THREE, m, stoff, mehr = {}) {
  const g = new THREE.Group();
  g.userData.stoff = stoff;
  const box = (b, h, t, x, y, z, rolle) => {
    const k = new THREE.Mesh(new THREE.BoxGeometry(Math.max(b, 0.005), Math.max(h, 0.005), Math.max(t, 0.005)), stoff(rolle));
    k.position.set(x, y, z);
    g.add(k);
    return k;
  };
  const zyl = (r1, r2, h, x, y, z, rolle, seg = 16, offen = false) => {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg, 1, offen), stoff(rolle));
    k.position.set(x, y, z);
    g.add(k);
    return k;
  };
  const beine = (b, t, h, d, ein, rolle) => { // four legs, d thick, ein in from the edges
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(d, h, d, sx * (b / 2 - ein - d / 2), h / 2, sz * (t / 2 - ein - d / 2), rolle);
  };
  g.userData.kante = (k) => { if (mehr.kante) k.add(new THREE.LineSegments(new THREE.EdgesGeometry(k.geometry), mehr.kante)); return k; };
  const bau = BAU[m.form] || BAU.ding;
  const r = bau({ m, b: m.b, t: m.t, h: m.h, box, zyl, beine, mehr, g, THREE }) || {};
  return { g, sitz: r.sitz ?? null, oben: r.oben ?? m.h };
}

// a box stove (owner 2026-12-21, from his photo: „Ofen“ in front of the chimney's stone strip): a tall black box, a
// large glass door in its front with the fire's glow behind, a glass window in one side (mehr.seite: +1 local +X,
// -1 -X, the side with more room), an open log compartment underneath with a few logs, and its flue up out of the top
// to about 1.9 m above the floor, then bending back into the wall behind (the chimney)
function ofen({ b, t, h, box, zyl, mehr }) {
  const B = zw(b, 0.35, 0.9), T = zw(t, 0.3, 0.8), H = zw(h, 0.6, 2), z = T / 2;
  const fach = zw(H * 0.22, 0.18, 0.4), sockel = 0.03; // the log compartment under the fire
  box(B, sockel, T, 0, sockel / 2, 0, 'dunkel');
  box(0.03, fach, T, -B / 2 + 0.015, sockel + fach / 2, 0, 'dunkel'); // the compartment's sides, back and top
  box(0.03, fach, T, B / 2 - 0.015, sockel + fach / 2, 0, 'dunkel');
  box(B, fach, 0.02, 0, sockel + fach / 2, -z + 0.01, 'dunkel');
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2 - (i === 2); j++) { // logs, end on
    zyl(0.045, 0.045, T * 0.85, -B * 0.22 + j * 0.1 + (i === 2 ? 0.05 : 0), sockel + 0.05 + i * 0.08 - (i === 2 ? 0.0 : 0), 0, 'scheit', 8).rotation.x = Math.PI / 2;
  }
  const korpus = H - sockel - fach;
  box(B, korpus, T, 0, sockel + fach + korpus / 2, 0, 'dunkel'); // the box, dark steel or its own colour
  box(B + 0.02, 0.025, T + 0.02, 0, H - 0.0125, 0, 'dunkel'); // the top plate
  // the door: a large glass in a narrow dark frame, the fire glowing behind it, the handle at its side
  const tH = zw(korpus * 0.62, 0.3, 0.75), tY = sockel + fach + 0.06 + tH / 2, gb = B * 0.78, rand = (B * 0.9 - gb) / 2;
  box(gb, tH, 0.003, 0, tY, z + 0.002, 'ofenglas'); // the firebox seen through the glass
  box(gb * 0.8, tH * 0.5, 0.003, 0, tY - tH * 0.2, z + 0.005, 'glut'); // the fire
  box(gb, tH, 0.004, 0, tY, z + 0.012, 'glas');
  for (const sx of [-1, 1]) box(rand, tH + 2 * rand, 0.012, sx * (gb + rand) / 2, tY, z + 0.006, 'dunkel'); // the frame
  for (const sy of [-1, 1]) box(gb, rand, 0.012, 0, tY + sy * (tH + rand) / 2, z + 0.006, 'dunkel');
  box(0.02, tH * 0.45, 0.035, B * 0.41, tY, z + 0.03, 'metall');
  // the side window, in the side with more room: the fire seen through it too
  const s = mehr.seite || 1, sx = s * B / 2, sT = T * 0.6, sh = tH * 0.8;
  box(0.003, sh, sT, sx + s * 0.002, tY, 0.02, 'ofenglas');
  box(0.003, sh * 0.5, sT * 0.8, sx + s * 0.005, tY - sh * 0.2, 0.02, 'glut');
  box(0.004, sh, sT, sx + s * 0.012, tY, 0.02, 'glas');
  // the flue: up to about 1.9 m (under the ceiling), then a bend back into the wall
  const r = 0.075, oben = Math.max(H + 0.25, Math.min(1.9, (mehr.decke ?? 2.5) - 0.25)), zurueck = Math.max(0.15, mehr.wandAb ?? 0.25) + T * 0.3 + 0.05;
  zyl(r, r, oben - H, 0, H + (oben - H) / 2, -T * 0.2, 'dunkel');
  zyl(r * 1.15, r * 1.15, 0.05, 0, oben - r, -T * 0.2, 'dunkel'); // the elbow
  zyl(r, r, zurueck, 0, oben - r, -T * 0.2 - zurueck / 2, 'dunkel').rotation.x = Math.PI / 2;
  return { oben };
}

// a built-in oven or microwave (owner 2026-12-21: „In der Küche fehlt der Backofen.“): a front panel set into a tall
// cabinet, drawn a little in front of the cabinet's face so the cabinet's box never hides it: a dark glass door with a
// bar handle over it (an oven) or at the side (a microwave), a strip of controls along the top with a display and knobs
function einbau({ b, t, h, box }, mikro) {
  const B = zw(b, 0.3, 0.9), H = zw(h, 0.25, 0.9), frei = t > 0.1; // frei: on the counter (a microwave), its body behind
  let vorn;
  if (frei) { box(B, H, t, 0, H / 2, 0, 'metall'); vorn = t / 2 + 0.003; }
  else { const T = Math.max(0.02, Math.min(t, 0.05)); box(B, H, T, 0, H / 2, 0.018, 'metall'); vorn = T / 2 + 0.018; } // the frame, a little proud of the cabinet's face
  const leiste = Math.min(0.1, H * 0.18), tuer = H - leiste - 0.02;
  box(B - 0.02, leiste - 0.01, 0.006, 0, H - leiste / 2 - 0.005, vorn, 'dunkel'); // the strip of controls
  box(0.12, leiste * 0.45, 0.004, mikro ? B * 0.3 : 0, H - leiste / 2 - 0.005, vorn + 0.004, 'anzeige'); // its display
  for (const k of mikro ? [0.42] : [-0.36, 0.36]) {
    const knopf = box(0.035, 0.035, 0.02, k * B, H - leiste / 2 - 0.005, vorn + 0.01, 'griff'); knopf.rotation.z = Math.PI / 4;
  }
  const tb = mikro ? B * 0.68 : B - 0.02, tx = mikro ? -B * 0.15 : 0;
  box(tb, tuer, 0.008, tx, tuer / 2 + 0.01, vorn, 'ofenglas'); // the door: dark glass
  box(tb * 0.7, tuer * 0.55, 0.004, tx, tuer / 2 + 0.01, vorn + 0.005, 'ofenfenster'); // its window, a little lighter
  if (mikro) box(0.02, tuer * 0.7, 0.03, tx + tb / 2 + 0.03, tuer / 2 + 0.01, vorn + 0.02, 'griff');
  else box(B * 0.8, 0.02, 0.03, 0, tuer - 0.04, vorn + 0.025, 'griff'); // the oven's bar handle
  return { oben: H };
}

// a seat with its frame: base, cushions split in seats, the back, the arms; an L when lang (the chaise's depth)
function polster({ b, t, h, box }, { lang = 0, seite = 1, eins = false } = {}) {
  const sitz = 0.44, lehne = zw(h, 0.72, 0.95), arm = eins ? 0.16 : 0.2, armH = 0.6, tiefe = lang ? zw(t - lang + 0.9, 0.8, 1.0) : t;
  const z0 = -t / 2, lehneT = 0.22;
  const teil = (x0, x1, za, zb) => { // the base and the seat cushions over x0..x1 and za..zb (z from the back)
    box(x1 - x0 - 0.06, 0.08, zb - za - 0.06, (x0 + x1) / 2, 0.04, z0 + (za + zb) / 2, 'dunkel');
    box(x1 - x0, 0.28, zb - za, (x0 + x1) / 2, 0.08 + 0.14, z0 + (za + zb) / 2, 'stoff');
    const n = Math.max(1, Math.round((x1 - x0) / 0.8)), w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) box(w - 0.025, 0.08, zb - za - 0.02, x0 + w * (i + 0.5), sitz - 0.04, z0 + (za + zb) / 2 + 0.01, 'stoffHell');
  };
  const innen0 = -b / 2 + arm, innen1 = b / 2 - arm;
  if (lang) { // the long part along the back, the chaise at one end reaching to the front
    const ch = 0.9, cx0 = seite > 0 ? innen1 - ch : innen0, cx1 = seite > 0 ? innen1 : innen0 + ch;
    teil(seite > 0 ? innen0 : cx1, seite > 0 ? cx0 : innen1, lehneT, tiefe);
    teil(cx0, cx1, lehneT, t);
    box(arm, armH, t, seite * (b / 2 - arm / 2), armH / 2, 0, 'stoff'); // the arm along the chaise
    box(arm, armH, tiefe, -seite * (b / 2 - arm / 2), armH / 2, z0 + tiefe / 2, 'stoff');
  } else {
    teil(innen0, innen1, lehneT, tiefe);
    for (const sx of [-1, 1]) box(arm, armH, tiefe, sx * (b / 2 - arm / 2), armH / 2, z0 + tiefe / 2, 'stoff');
  }
  box(b - 2 * arm + 0.02, lehne - 0.08, lehneT, 0, 0.08 + (lehne - 0.08) / 2, z0 + lehneT / 2, 'stoff'); // the back
  const n = Math.max(1, Math.round((b - 2 * arm) / 0.8)), w = (b - 2 * arm) / n;
  for (let i = 0; i < n; i++) box(w - 0.03, lehne - sitz - 0.05, 0.12, innen0 + w * (i + 0.5), sitz + (lehne - sitz) / 2 - 0.02, z0 + lehneT + 0.05, 'stoffHell');
  return { sitz, oben: lehne };
}

// a cupboard's front: doors (or drawers when it is low and wide), each with its gap and a handle
function front({ b, h, t, box }, unten, hoch) {
  const z = t / 2 + 0.004, tuer = zw(b / Math.max(1, Math.round(b / 0.55)), 0.3, 0.7), n = Math.max(1, Math.round(b / tuer));
  const laden = hoch < 1.1 && b > 0.9 ? Math.max(2, Math.round(hoch / 0.28)) : 0;
  for (let i = 1; i < n; i++) box(0.012, hoch - 0.03, 0.006, -b / 2 + (b / n) * i, unten + hoch / 2, z, 'fuge');
  for (let j = 1; j < laden; j++) box(b - 0.03, 0.012, 0.006, 0, unten + (hoch / laden) * j, z, 'fuge');
  for (let i = 0; i < n; i++) {
    const x = -b / 2 + (b / n) * (i + 0.5), griffX = laden ? x : x + (i % 2 ? -1 : 1) * (b / n / 2 - 0.06);
    if (laden) for (let j = 0; j < laden; j++) box(Math.min(0.16, b / n - 0.1), 0.015, 0.02, x, unten + (hoch / laden) * (j + 0.5), z + 0.01, 'metall');
    else box(0.015, Math.min(0.18, hoch * 0.3), 0.02, griffX, unten + Math.min(hoch - 0.15, Math.max(0.15, 1.05 - unten)), z + 0.01, 'metall');
  }
}

const BAU = {
  stuhl({ b, t, h, box, beine }) {
    const B = zw(b, 0.4, 0.5), T = zw(t, 0.4, 0.5), H = zw(h, 0.8, 0.98), sitz = 0.46;
    beine(B, T, sitz - 0.04, 0.035, 0.02, 'holz');
    box(B, 0.04, T, 0, sitz - 0.02, 0, 'holz');
    box(B - 0.05, 0.03, T - 0.06, 0, sitz + 0.012, 0.01, 'stoff');
    for (const sx of [-1, 1]) box(0.035, H - sitz + 0.04, 0.035, sx * (B / 2 - 0.0375), sitz + (H - sitz) / 2 - 0.02, -T / 2 + 0.0375, 'holz');
    box(B - 0.04, 0.22, 0.025, 0, H - 0.13, -T / 2 + 0.035, 'holz');
    return { sitz, oben: H };
  },
  tisch({ b, t, h, box, beine }) {
    const H = zw(h, 0.72, 0.78);
    box(b, 0.04, t, 0, H - 0.02, 0, 'holz');
    box(b - 0.2, 0.08, t - 0.2, 0, H - 0.08, 0, 'holzDunkel');
    beine(b, t, H - 0.04, 0.06, 0.06, 'holz');
    return { oben: H };
  },
  schreibtisch({ b, t, h, box, beine }) {
    const H = zw(h, 0.72, 0.78);
    box(b, 0.035, t, 0, H - 0.0175, 0, 'holz');
    beine(b, t, H - 0.035, 0.045, 0.03, 'metall');
    box(b - 0.1, 0.3, 0.015, 0, H - 0.2, -t / 2 + 0.06, 'lack');
    return { oben: H };
  },
  couchtisch({ b, t, h, box, beine }) {
    const H = zw(h, 0.35, 0.48);
    box(b, 0.04, t, 0, H - 0.02, 0, 'holz');
    box(b - 0.12, 0.02, t - 0.12, 0, 0.12, 0, 'holzDunkel');
    beine(b, t, H - 0.04, 0.045, 0.03, 'holz');
    return { oben: H };
  },
  sofa(a) {
    const lang = a.t > 1.3 && a.b > 1.6 ? a.t : 0;
    return polster(a, { lang, seite: a.mehr.lSeite || 1 });
  },
  sessel(a) {
    return polster({ ...a, b: zw(a.b, 0.7, 1.0), t: zw(a.t, 0.7, 1.0) }, { eins: true });
  },
  bett({ b, t, h, box }) {
    box(b, 0.3, t, 0, 0.15, 0, 'holz');
    box(b - 0.06, 0.22, t - 0.08, 0, 0.41, 0.02, 'matratze');
    box(b - 0.04, 0.05, (t - 0.08) * 0.62, 0, 0.53, t / 2 - (t - 0.08) * 0.31 - 0.02, 'stoff');
    box(b, zw(h, 0.8, 1.1), 0.07, 0, zw(h, 0.8, 1.1) / 2, -t / 2 + 0.035, 'holz');
    const n = b > 1.2 ? 2 : 1;
    for (let i = 0; i < n; i++) box((b - 0.2) / n - 0.06, 0.12, 0.38, -b / 2 + 0.1 + ((b - 0.2) / n) * (i + 0.5), 0.58, -t / 2 + 0.3, 'kissen');
    return { sitz: 0.52, oben: zw(h, 0.8, 1.1) };
  },
  schrank(a) {
    const { b, t, h, box, mehr } = a, sockel = mehr.ab > 0.05 ? 0 : 0.07;
    if (sockel) box(b - 0.04, sockel, t - 0.05, 0, sockel / 2, -0.02, 'fuge');
    a.g.userData.kante(box(b, h - sockel, t, 0, sockel + (h - sockel) / 2, 0, 'schrank'));
    if (h > 0.85 && h < 1.0 && b > 1.5 && !mehr.ab) box(b + 0.01, 0.035, t + 0.02, 0, h + 0.0175, 0.005, 'arbeit'); // a worktop
    front(a, sockel + 0.01, h - sockel - 0.02);
    return { oben: h };
  },
  regal({ b, t, h, box }) {
    const d = 0.022, n = Math.max(2, Math.round(h / 0.36));
    for (const sx of [-1, 1]) box(d, h, t, sx * (b / 2 - d / 2), h / 2, 0, 'holz');
    box(b - 2 * d, 0.008, 0.008, 0, h / 2, -t / 2 + 0.004, 'holzDunkel');
    box(b - 2 * d, h, 0.008, 0, h / 2, -t / 2 + 0.004, 'holzDunkel');
    for (let i = 0; i <= n; i++) {
      const y = i === 0 ? 0.05 : i === n ? h - d / 2 : (h / n) * i;
      box(b - 2 * d, d, t - 0.01, 0, y, 0.005, 'holz');
      if (i < n && i % 2 === 0 && b > 0.4) { // a few books
        const fach = Math.min(0.3, h / n - 0.05), rollen = ['buch1', 'buch2', 'buch3'];
        let x = -b / 2 + d + 0.04;
        for (let k = 0; x < b / 2 - 0.25 && k < 9; k++) {
          const w = 0.03 + ((k * 7) % 4) * 0.012, hh = fach * (0.7 + ((k * 5) % 3) * 0.1);
          box(w, hh, t * 0.75, x + w / 2, y + d / 2 + hh / 2, 0.02, rollen[k % 3]);
          x += w + 0.004;
        }
      }
    }
    return { oben: h };
  },
  tv({ b, h, box, mehr }) {
    // on the floor: its stand; on a box or a sideboard (ab under a metre, owner 2026-12-20: „auf der Holzkiste“): its
    // foot on that; higher: on its wall
    const B = zw(b, 0.6, 2.2), H = zw(Math.min(h, B * 0.6), 0.35, 1.2), ab = mehr.ab || 0, unten = ab > 0.05 ? (ab < 1 ? 0.07 : 0) : 0.55;
    if (unten && ab <= 0.05) { box(0.06, unten, 0.04, 0, unten / 2, -0.02, 'metall'); box(0.35, 0.02, 0.22, 0, 0.01, 0, 'metall'); }
    if (unten && ab > 0.05) { box(0.05, unten, 0.03, 0, unten / 2, -0.01, 'metall'); box(Math.min(0.45, B * 0.4), 0.012, 0.2, 0, 0.006, 0, 'metall'); }
    box(B, H, 0.05, 0, unten + H / 2, 0, 'dunkel');
    box(B - 0.04, H - 0.04, 0.002, 0, unten + H / 2, 0.026, 'bildschirm');
    return { oben: unten + H };
  },
  geraet({ m, b, t, h, box }) {
    const n = String(m.name || '').toLowerCase();
    if (/backofen|^ofen|mikrowelle/.test(n)) return einbau({ b, t, h, box }, /mikrowelle/.test(n));
    if (/kochfeld|herd/.test(n) && h < 0.2) { box(b, 0.015, t, 0, 0.0075, 0, 'dunkel'); return { oben: 0.015 }; }
    if (/sp[uü]le/.test(n) && h < 0.4) { box(b, 0.02, t, 0, 0.01, 0, 'metall'); box(b - 0.1, 0.022, t - 0.1, 0, 0.012, 0, 'fuge'); return { oben: 0.02 }; }
    box(b, h, t, 0, h / 2, 0, 'metall');
    box(b * 0.8, h * 0.55, 0.01, 0, h * 0.45, t / 2 + 0.005, 'dunkel');
    return { oben: h };
  },
  kamin({ m, b, t, h, box, zyl, mehr }) {
    const H = Math.min(h, mehr.decke ?? h);
    if (/ofen/i.test(m.name || '') || (b < 1 && H < 2)) return ofen({ b, t, h: H, box, zyl, mehr });
    box(b + 0.06, 0.06, t + 0.06, 0, 0.03, 0, 'steinHell');
    box(b, H - 0.06, t, 0, 0.06 + (H - 0.06) / 2, 0, 'stein');
    box(b * 0.62, Math.min(0.5, H * 0.3), 0.02, 0, 0.62, t / 2 + 0.008, 'dunkel');
    box(b * 0.5, Math.min(0.4, H * 0.24), 0.022, 0, 0.62, t / 2 + 0.01, 'glut');
    return { oben: H };
  },
  heizung({ b, h, box, g, mehr }) {
    const H = zw(h, 0.3, 0.9), n = Math.max(3, Math.round(b / 0.075)), unten = mehr.ab > 0.05 ? 0 : 0.12;
    box(b, H, 0.03, 0, unten + H / 2, -0.03, 'lack');
    for (let i = 0; i < n; i++) box(0.035, H - 0.02, 0.05, -b / 2 + (b / n) * (i + 0.5), unten + H / 2, 0.01, 'lack');
    g.userData.unten = unten;
    return { oben: unten + H };
  },
  spiegel({ m, b, t, h, box }) {
    if (/schrank/i.test(m.name || '') || t > 0.08) { // a mirror cabinet: a white box, mirrored doors, its light under it
      const T = zw(t, 0.08, 0.25);
      box(b, h, T, 0, h / 2, 0, 'lack');
      for (const sx of [-1, 1]) box(b / 2 - 0.015, h - 0.03, 0.006, sx * b / 4, h / 2, T / 2 + 0.003, 'spiegel');
      if (/licht|leucht/i.test(m.name || '')) box(b - 0.06, 0.02, 0.02, 0, -0.01, T / 2 - 0.02, 'leuchte');
      return { oben: h };
    }
    box(b, h, 0.025, 0, h / 2, 0, 'holzDunkel');
    box(b - 0.06, h - 0.06, 0.004, 0, h / 2, 0.014, 'spiegel');
    if (/licht|leucht/i.test(m.name || '')) box(b - 0.1, 0.025, 0.03, 0, h + 0.02, 0.02, 'leuchte');
    return { oben: h };
  },
  // a basin on a wall-hung white cabinet (owner's photos 2026-12-21), at its ab: the cabinet with its drawer's gap, the
  // basin's rim and bowl on top, a tap at the back
  waschbecken({ b, t, h, box, zyl }) {
    const H = zw(h, 0.3, 0.6), T = zw(t, 0.25, 0.6);
    box(b, H - 0.05, T, 0, (H - 0.05) / 2, 0, 'lack');
    box(b - 0.04, 0.008, 0.004, 0, (H - 0.05) / 2, T / 2 + 0.002, 'fuge');
    box(b * 0.4, 0.015, 0.02, 0, H - 0.12, T / 2 + 0.01, 'metall');
    box(b + 0.02, 0.05, T + 0.02, 0, H - 0.025, 0.01, 'keramik');
    box(b * 0.72, 0.012, T * 0.6, 0, H + 0.001, 0.03, 'becken');
    zyl(0.014, 0.014, 0.14, 0, H + 0.07, -T / 2 + 0.06, 'metall', 10);
    const hahn = zyl(0.012, 0.012, 0.09, 0, H + 0.13, -T / 2 + 0.1, 'metall', 10); hahn.rotation.x = Math.PI / 2;
    return { oben: H + 0.14 };
  },
  // a wall-hung WC: its bowl free of the floor, the seat and lid, the flush plate on the wall above
  toilette({ b, t, box, zyl }) {
    const B = zw(b, 0.34, 0.42), T = zw(t, 0.45, 0.6);
    box(B, 0.3, T * 0.35, 0, 0.27, -T / 2 + T * 0.175, 'keramik'); // the back, against the wall
    const schale = zyl(B / 2, B * 0.38, 0.3, 0, 0.27, -T / 2 + T * 0.58, 'keramik', 20);
    schale.scale.z = (T * 0.75) / B;
    const deckel = zyl(B / 2 + 0.005, B / 2 + 0.005, 0.025, 0, 0.435, -T / 2 + T * 0.58, 'lack', 20);
    deckel.scale.z = (T * 0.8) / B;
    box(0.22, 0.15, 0.012, 0, 0.95, -T / 2 + 0.006, 'lack'); // the flush plate
    box(0.07, 0.06, 0.006, -0.04, 0.95, -T / 2 + 0.014, 'fuge');
    box(0.07, 0.06, 0.006, 0.04, 0.95, -T / 2 + 0.014, 'fuge');
    return { oben: 0.45 };
  },
  // a walk-in shower: no tray, the floor's tiles a little darker, one glass panel along its open side with a slim
  // profile, a rain head on its arm, a mixer on the wall
  dusche({ b, t, h, box, zyl }) {
    const H = zw(h, 1.9, 2.2);
    box(b, 0.006, t, 0, 0.003, 0, 'duschboden');
    box(b * 0.5, 0.008, 0.06, 0, 0.007, -t / 2 + 0.1, 'metall'); // the drain along the wall
    box(0.008, H, t * 0.9, b / 2, H / 2 + 0.01, t * 0.05, 'glas'); // the glass panel along one side
    box(0.03, 0.03, t * 0.9, b / 2, H, t * 0.05, 'metall');
    box(0.02, 0.02, t * 0.4, b / 2, H - 0.02, -t * 0.25, 'metall'); // its stay to the wall
    zyl(0.012, 0.012, 0.35, 0, H + 0.08 - 0.175, -t / 2 + 0.02, 'metall', 8); // the riser
    const arm = zyl(0.01, 0.01, 0.3, 0, H + 0.08, -t / 2 + 0.17, 'metall', 8); arm.rotation.x = Math.PI / 2;
    zyl(0.14, 0.14, 0.015, 0, H + 0.07, -t / 2 + 0.32, 'metall', 24); // the rain head
    box(0.16, 0.08, 0.05, 0, 1.05, -t / 2 + 0.025, 'metall'); // the mixer
    return { oben: H + 0.08 };
  },
  bild({ b, h, box, m }) {
    box(b, h, 0.025, 0, h / 2, 0, /pinn/i.test(m.name || '') ? 'holz' : 'dunkel');
    box(b - 0.08, h - 0.08, 0.004, 0, h / 2, 0.014, /pinn/i.test(m.name || '') ? 'kork' : 'leinwand');
    return { oben: h };
  },
  teppich({ b, t, box }) {
    box(b, 0.01, t, 0, 0.005, 0, 'teppichRand');
    box(b - 0.16, 0.012, t - 0.16, 0, 0.006, 0, 'teppich');
    return { oben: 0.012 };
  },
  pflanze({ m, b, t, h, box, zyl, THREE, g }) {
    const H = zw(h, 0.4, 2.4), r = zw(Math.min(b, t) * 0.3, 0.12, 0.24), topf = zw(H * 0.2, 0.22, 0.4);
    zyl(r, r * 0.8, topf, 0, topf / 2, 0, 'topf', 20);
    zyl(r * 0.92, r * 0.92, 0.01, 0, topf - 0.02, 0, 'erde', 20);
    if (/bambus/i.test(m.name || '')) { // stalks with a little green at their tops
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26, x = Math.cos(a) * r * 0.5, z = Math.sin(a) * r * 0.5, hh = H * (0.75 + (i % 3) * 0.1);
        zyl(0.012, 0.014, hh - topf, x, topf + (hh - topf) / 2, z, 'stiel', 6);
        laub(THREE, g, x, hh - 0.05, z, 0.1, i);
      }
      return { oben: H };
    }
    const breit = zw(Math.max(b, t) * 0.45, 0.2, 0.6);
    zyl(0.02, 0.025, (H - topf) * 0.6, 0, topf + (H - topf) * 0.3, 0, 'stiel', 6);
    for (let i = 0; i < 7; i++) { // foliage in clusters, wider in the middle, a point at the top
      const k = i / 6, y = topf + (H - topf) * (0.35 + 0.6 * k), a = i * 2.4, w = breit * (1 - Math.abs(k - 0.4)) * 0.75;
      laub(THREE, g, Math.cos(a) * w * 0.6, y, Math.sin(a) * w * 0.6, Math.max(0.1, w * 0.75), i);
    }
    return { oben: H };
  },
  haenge({ m, b, box, zyl, mehr }) {
    const decke = mehr.decke ?? 1.0;
    if (/spot|strahler|decken/i.test(m.name || '')) { // flush at the ceiling, a few in a row
      const n = Math.max(1, Math.min(4, Math.round(b / 0.3)));
      for (let i = 0; i < n; i++) zyl(0.05, 0.05, 0.03, -((n - 1) * 0.3) / 2 + 0.3 * i, decke - 0.015, 0, 'metall', 12);
      return { oben: decke };
    }
    const r = zw(b / 2, 0.12, 0.3);
    if (decke > 0.25) zyl(0.005, 0.005, decke - 0.2, 0, 0.2 + (decke - 0.2) / 2, 0, 'dunkel', 6);
    zyl(0.05, 0.05, 0.02, 0, decke - 0.01, 0, 'dunkel', 12);
    zyl(r * 0.3, r, 0.2, 0, 0.1, 0, 'schirm', 24, true);
    return { oben: decke };
  },
  stehlampe({ h, zyl }) {
    if (h < 0.6) { // a floor uplighter: a small can, its light up the wall
      const H = zw(h, 0.12, 0.6);
      zyl(0.07, 0.09, H, 0, H / 2, 0, 'dunkel', 16);
      zyl(0.065, 0.065, 0.01, 0, H + 0.004, 0, 'schirm', 16);
      return { oben: H };
    }
    const H = zw(h, 1.2, 1.8);
    zyl(0.14, 0.16, 0.025, 0, 0.0125, 0, 'dunkel', 20);
    zyl(0.012, 0.012, H - 0.25, 0, (H - 0.25) / 2, 0, 'metall', 8);
    zyl(0.13, 0.2, 0.26, 0, H - 0.13, 0, 'schirm', 20, true);
    return { oben: H };
  },
  // a spot flush in the ceiling (its ab ignored, owner 2026-12-20: „auf den Fotos siehst du doch auch Lampen und Spots“),
  // or a strip where it is much longer than deep (under a cupboard, a bar of spots): at its ab, its light side down
  spot({ b, t, box, zyl, mehr }) {
    if (b > 3 * t) { box(b, 0.02, Math.max(0.02, t), 0, 0.01, 0, 'metall'); box(b - 0.02, 0.004, Math.max(0.012, t - 0.01), 0, -0.001, 0, 'schirm'); return { oben: 0.02 }; }
    const y = (mehr.decke ?? 2.5) - 0.004, r = Math.max(0.03, b / 2);
    zyl(r + 0.012, r + 0.012, 0.004, 0, y + 0.001, 0, 'metall', 20);
    zyl(r, r, 0.006, 0, y - 0.003, 0, 'schirm', 20);
    return { oben: y };
  },
  sensor({ box }) { // a small multisensor box on a wall or a cupboard, at its ab
    box(0.07, 0.07, 0.035, 0, 0.035, 0, 'lack');
    return { oben: 0.07 };
  },
  ding({ b, t, h, box, g }) {
    g.userData.kante(box(b, h, t, 0, h / 2, 0, 'ding'));
    return { oben: h };
  },
};

// one cluster of leaves: a few low-poly balls in two greens
function laub(THREE, g, x, y, z, r, i) {
  const s = g.userData.stoff;
  for (let k = 0; k < 3; k++) {
    const a = (i * 3 + k) * 2.1, kugel = new THREE.Mesh(new THREE.SphereGeometry(r * (0.7 + 0.15 * k), 7, 5), s((i + k) % 2 ? 'blatt' : 'blatt2'));
    kugel.position.set(x + Math.cos(a) * r * 0.5, y + (k - 1) * r * 0.35, z + Math.sin(a) * r * 0.5);
    kugel.rotation.set(a, a * 0.7, 0);
    g.add(kugel);
  }
}

// a thing's own colour (haus.json einrichtung `farbe`) on the roles that are its body, per form, each a little lighter
// or darker (a table's frame under its top, a rug's border); handles, screens, leaves and books keep theirs. null: the
// role keeps the kind's colour
const FARBROLLEN = {
  stuhl: { holz: 0, stoff: 0.06 }, tisch: { holz: 0, holzDunkel: -0.08 }, schreibtisch: { holz: 0, lack: 0 }, couchtisch: { holz: 0, holzDunkel: -0.08 },
  sofa: { stoff: 0, stoffHell: 0.06, dunkel: -0.08 }, sessel: { stoff: 0, stoffHell: 0.06, dunkel: -0.08 }, bett: { holz: 0, stoff: 0.05 },
  schrank: { schrank: 0, fuge: -0.15 }, regal: { holz: 0, holzDunkel: -0.1 }, geraet: { metall: 0, ofenglas: 0 }, kamin: { stein: 0, steinHell: 0.1, dunkel: 0 },
  waschbecken: { lack: 0, keramik: 0.02 }, toilette: { keramik: 0, lack: 0.02 }, dusche: {},
  heizung: { lack: 0 }, spiegel: { holzDunkel: 0 }, bild: { leinwand: 0 }, teppich: { teppich: 0, teppichRand: -0.06 },
  pflanze: { topf: 0 }, haenge: { schirm: 0, metall: 0 }, stehlampe: { schirm: 0, dunkel: 0 }, spot: { metall: 0 }, ding: { ding: 0 },
};
export function farbeFuer(form, rolle) {
  const r = FARBROLLEN[form] || FARBROLLEN.ding;
  return rolle in r ? r[rolle] : null;
}

// a plural's last word as one („Esszimmerstühle“ → „Esszimmerstuhl“, „Hängeleuchten“ → „Hängeleuchte“): what each of
// a group's things is called
const EINZAHL = [['stühle', 'stuhl'], ['schränke', 'schrank'], ['bänke', 'bank'], ['tische', 'tisch'], ['regale', 'regal'],
  ['leuchten', 'leuchte'], ['lampen', 'lampe'], ['pflanzen', 'pflanze'], ['bilder', 'bild'], ['spots', 'spot'], ['sofas', 'sofa'],
  ['betten', 'bett'], ['kissen', 'kissen'], ['hocker', 'hocker'], ['sessel', 'sessel'], ['strahler', 'strahler']];
export function einzahl(name) {
  const t = String(name || '').trim(), i = t.lastIndexOf(' ') + 1, w = t.slice(i), lw = w.toLowerCase();
  for (const [viele, eins] of EINZAHL) {
    if (lw.endsWith(viele)) {
      let neu = w.slice(0, w.length - viele.length) + eins;
      if (w[0] === w[0].toUpperCase()) neu = neu[0].toUpperCase() + neu.slice(1);
      return t.slice(0, i) + neu;
    }
  }
  return t;
}
