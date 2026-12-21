// The roof over a floor (owner 2026-12-21: „Oben sollte man eine Dachschräge haben, bzw. draußen darüber ein Dach und
// keine Wand.“). A floor's `dach` names its roof planes (`flaechen`): each rises at `neigung_grad` from the line y =
// `bezug_y` at the height `bezug_z_abs_m` towards `steigt_nach` (+y or -y), over x from `x_von` to `x_bis`, from its
// eave (`traufe_y_m`, the front's; the others as far beyond their line) to the ridge (`first_y_m`, else where two planes
// meet). What it does:
// - every wall of the floor ends at the roof's underside where a plane covers it: an outer wall at the eaves is as high
//   as the roof there, a gable wall (along y, at a plane's x end) is cut to the planes' slopes up to the ridge, an inner
//   wall (an Abseite's knee wall) is never higher than the roof over it;
// - outside, each plane is a slab of tiles from its eave to the ridge; where one side has no plane (behind the ridge
//   over x > a plane's `x_bis`: a dormer, a roof terrace), that part ends at the ridge with a vertical wall down to the
//   floor's top and a flat roof over the rooms behind it (assumed: the plan says „senkrechte Wand“ there, not how high);
// - a window of the floor whose opening lies above the roof there (`Dachflächenfenster`) sits in the plane: glass in
//   the slope, its middle where the plane is at the window's middle height.
// The rooms' sloped ceilings inside are the rooms' own `dachschraege` (rundgang.js).

const ZIEGEL = 0.22; // m: the roof's thickness over its underside
const LUFT = 0.02; // m: the slab's underside over the plane, so it never fights the room's sloped ceiling

export function dachLesen(roh) {
  const d = roh && roh.dach;
  if (!d || !Array.isArray(d.flaechen) || !d.flaechen.length) return null;
  const tan = Math.tan(((d.neigung_grad ?? 38) * Math.PI) / 180);
  const flaechen = d.flaechen.map((f) => {
    const s = f.steigt_nach === '-y' ? -1 : 1;
    return { seite: f.seite || '', x0: f.x_von ?? -Infinity, x1: f.x_bis ?? Infinity, y: f.bezug_y, z: f.bezug_z_abs_m, s,
      hoehe: (y) => f.bezug_z_abs_m + s * (y - f.bezug_y) * tan };
  });
  // the ridge: as written, else where the first two opposite planes meet
  const a = flaechen.find((f) => f.s > 0), b = flaechen.find((f) => f.s < 0);
  const first = d.first_y_m ?? (a && b ? (a.y + b.y) / 2 + (b.z - a.z) / (2 * tan) : null);
  // the eaves: the front's as written, each other plane as far beyond its line
  const ueber = d.traufe_y_m != null && a ? a.y - d.traufe_y_m : 0.6;
  for (const f of flaechen) {
    f.traufe = f.s > 0 ? (f === a && d.traufe_y_m != null ? d.traufe_y_m : f.y - ueber) : f.y + ueber;
    f.first = first ?? (f.s > 0 ? Infinity : -Infinity);
  }
  return { flaechen, first, tan, neigung: Math.atan(tan) };
}

// the roof's underside over the point (x, y), or Infinity where no plane covers it; rand widens a plane's x range (a
// gable wall stands on its edge)
export function dachUnter(dach, x, y, rand = 0) {
  let z = Infinity;
  for (const f of dach.flaechen) {
    if (x < f.x0 - rand || x > f.x1 + rand) continue;
    if (f.s > 0 ? y > f.first + 1e-6 && !gegenueber(dach, f, x) : y < f.first - 1e-6 && !gegenueber(dach, f, x)) continue;
    z = Math.min(z, f.hoehe(y));
  }
  return z;
}
// is there a plane on the other side of the ridge over x (else the plane ends at the ridge)
const gegenueber = (dach, f, x) => dach.flaechen.some((g) => g.s === -f.s && x >= g.x0 - 0.05 && x <= g.x1 + 0.05);

// cut a wall's box (BoxGeometry, its length along local x, split in segments) to the roof: each top vertex at the
// roof's underside over it, a gable wall's up to it, an inner wall's never over it; what is no wall any more (under 2
// cm) says so (returns false)
export function wandAnDach(THREE, box, dach, { giebel, unten }) {
  box.updateMatrixWorld(true);
  const pos = box.geometry.attributes.position, v = new THREE.Vector3(), inv = box.matrixWorld.clone().invert();
  let hoch = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.y <= 0) continue; // the bottom stays
    const w = v.clone().applyMatrix4(box.matrixWorld), x = w.x, y = -w.z;
    const z = dachUnter(dach, x, y, 0.45); // a wall's end past the plane's edge (its thickness) is under it too
    if (z === Infinity) { hoch = Math.max(hoch, w.y - unten); continue; }
    const neu = giebel ? z : Math.min(w.y, z);
    w.y = Math.max(unten + 0.001, neu);
    hoch = Math.max(hoch, w.y - unten);
    v.copy(w.applyMatrix4(inv));
    pos.setY(i, v.y);
  }
  pos.needsUpdate = true;
  box.geometry.computeVertexNormals();
  box.geometry.computeBoundingSphere();
  return hoch > 0.02;
}

// the roof outside: the planes' slabs, the dormer's wall and flat roof, the windows in the slope. oben: the floor's top
// (its walls' height), raeume: its rooms, treppen: the outlines of the stairs up into it (for the flat roof behind a dormer)
export function dachBauen(THREE, { dach, gruppe, oben, raeume, treppen = [], fenster, stoff, glas, schneideAlle }) {
  const zahl = { flaechen: 0, gaube: 0, fenster: 0 };
  const cos = Math.cos(dach.neigung);
  for (const f of dach.flaechen) {
    const ya = f.traufe, yb = Number.isFinite(f.first) ? f.first : f.y + f.s * 4;
    const lang = Math.abs(yb - ya) / cos, breit = f.x1 - f.x0 + 0.2, ym = (ya + yb) / 2;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(breit, ZIEGEL, lang), stoff);
    slab.rotation.x = f.s * dach.neigung; // its far end (towards the ridge) up
    slab.position.set((f.x0 + f.x1) / 2, f.hoehe(ym) + LUFT + ZIEGEL / 2 / cos, -ym);
    slab.userData.gltf = { teil: 'dach', seite: f.seite };
    gruppe.add(slab);
    zahl.flaechen++;
  }
  // behind the ridge where no plane is: the dormer's wall from the floor's top to the ridge and a flat roof
  if (Number.isFinite(dach.first)) {
    for (const f of dach.flaechen) {
      const andere = dach.flaechen.filter((g) => g.s === -f.s);
      const lo = Math.max(f.x0, ...andere.map((g) => g.x1)), hi = f.x1;
      if (!andere.length || hi - lo < 0.2) continue;
      const hoch = f.hoehe(dach.first) - oben;
      if (hoch > 0.05) {
        const wand = new THREE.Mesh(new THREE.BoxGeometry(hi - lo, hoch, 0.2), stoff);
        wand.position.set((lo + hi) / 2, oben + hoch / 2, -(dach.first + f.s * 0.1));
        wand.userData.gltf = { teil: 'dach', was: 'gaube' };
        gruppe.add(wand);
      }
      // over its rooms and the stairwell coming up into it
      for (const umriss of [...raeume.filter((q) => q.begehbar && !q.aussen).map((q) => q.umriss), ...treppen]) {
        const p = schneideAlle(umriss, [[0, lo, -1], [0, hi, 1], [1, dach.first, f.s > 0 ? -1 : 1]]);
        if (!p) continue;
        const form = new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
        const geo = new THREE.ExtrudeGeometry(form, { depth: 0.2, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        const flach = new THREE.Mesh(geo, stoff);
        flach.position.y = oben;
        flach.userData.gltf = { teil: 'dach', was: 'flachdach' };
        gruppe.add(flach);
        zahl.gaube++;
      }
    }
  }
  // the windows in the slope: where the plane is at the window's middle height
  for (const o of fenster) {
    const f = dach.flaechen.find((g) => o.x >= g.x0 && o.x <= g.x1 && Math.abs(o.y - g.y) < 2.5 && g.hoehe(o.y) < o.mitte);
    if (!f) continue;
    const y = f.y + (o.mitte - f.z) / (f.s * dach.tan), lang = o.hoehe / Math.sin(dach.neigung) * cos;
    const scheibe = new THREE.Mesh(new THREE.BoxGeometry(o.breite, ZIEGEL + 2 * LUFT + 0.04, Math.min(1.4, Math.max(0.6, lang))), glas);
    scheibe.rotation.x = f.s * dach.neigung;
    scheibe.position.set(o.x, f.hoehe(y) + (LUFT + ZIEGEL / 2) / cos, -y);
    scheibe.userData.gltf = { teil: 'dach', was: 'fenster' };
    gruppe.add(scheibe);
    zahl.fenster++;
  }
  return zahl;
}
