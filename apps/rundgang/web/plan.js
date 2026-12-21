// The floor's plan from above, one drawing for every top view (owner 2026-12-21: „Man hat mit Editieren und so weiter
// viele gleiche Darstellungen und Wege. Führst du die zusammen?“): the 2D view (looking, switching, placing, laying
// Robert's map by hand, draufsicht.js) and the small map in the 3D walk (rundgang.js) draw the rooms, the stairs, the
// walls, where you stand and the layers the person switched on (Robert's map, the plan picture, his Wi-Fi) with these,
// each on its own canvas and scale; the devices on them are geraete.js'.

// grundMalen: floor e's rooms (hier: the one you are in, lit; alpha: how opaque the rooms are, a map under them shows
// through), its stairs and its solid walls (wand: their colour), on cx with px (metres → canvas px), s canvas px a
// metre, d the thinnest line. Only floor e (owner 2026-12-21: „Die Linien aus der anderen Etage“): never a room, wall or
// roof of another floor; what it drew is cx.canvas.gezeichnet {etage, raeume, waende, treppen} (names, ids; for tests)
// a room's name as the family reads it: its display name, else the plan's, capitalised
export const raumName = (n) => (n ? String(n).charAt(0).toUpperCase() + String(n).slice(1) : '');

export function grundMalen(cx, e, { px, s, d = 1, tok, hier = null, alpha = 1, treppen = true, wand = '--muted' }) {
  const pfad = (poly) => { cx.beginPath(); poly.forEach((p, i) => (i ? cx.lineTo(...px(p)) : cx.moveTo(...px(p)))); cx.closePath(); };
  const g = { etage: e.id, raeume: [], waende: [], treppen: [], draussen: [] };
  cx.globalAlpha = alpha;
  for (const r of e.raeume) {
    if (r.fremd || r.draussen) continue; // another floor's (rundgang.js planTeilen); ground outside: below
    pfad(r.umriss); cx.fillStyle = r === hier ? tok('--accent-soft') : r.begehbar ? tok('--line') : tok('--edge'); cx.fill(); g.raeume.push(r.name);
  }
  // a shed or an outbuilding outside the house: ground with its name, no wall frame
  for (const r of e.raeume.filter((x) => x.draussen)) {
    pfad(r.umriss); cx.fillStyle = tok('--ok-soft'); cx.fill();
    const xs = r.umriss.map((p) => px(p)), mx = xs.reduce((a, p) => a + p[0], 0) / xs.length, my = xs.reduce((a, p) => a + p[1], 0) / xs.length;
    const w = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0]));
    cx.font = `${11 * d}px ${tok('--font') || 'sans-serif'}`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const t = raumName(r.anzeige || r.name);
    if (cx.measureText(t).width <= w - 4 * d) { cx.fillStyle = tok('--muted'); cx.fillText(t, mx, my); }
    g.draussen.push(r.name);
  }
  cx.globalAlpha = 1;
  if (treppen) for (const t of e.treppen) { pfad(t.umriss); cx.fillStyle = tok('--warn-soft'); cx.fill(); g.treppen.push(t.ziel); }
  cx.strokeStyle = tok(wand); cx.lineCap = 'butt';
  for (const w of e.waende) {
    if (w.fremd) continue;
    if (w.stuecke.some((st) => st.fest && !st.glas)) g.waende.push(w.id);
    for (const st of w.stuecke) {
      if (!st.fest || st.glas) continue;
      cx.lineWidth = Math.max(1.5 * d, w.d * s);
      cx.beginPath();
      cx.moveTo(...px([w.a[0] + w.u[0] * st.s0, w.a[1] + w.u[1] * st.s0]));
      cx.lineTo(...px([w.a[0] + w.u[0] * st.s1, w.a[1] + w.u[1] * st.s1]));
      cx.stroke();
    }
  }
  cx.canvas.gezeichnet = g;
  return pfad;
}

// pfeilMalen: where you stand and look (blick: degrees, 0 = +y), an arrow g canvas px long; rand: its outline's colour
export function pfeilMalen(cx, [x, y], blick, g, tok, rand = null) {
  const a = (blick * Math.PI) / 180, k = g / 16;
  cx.fillStyle = tok('--accent');
  cx.beginPath();
  cx.moveTo(x + Math.sin(a) * 16 * k, y - Math.cos(a) * 16 * k);
  cx.lineTo(x + Math.sin(a + 2.5) * 10 * k, y - Math.cos(a + 2.5) * 10 * k);
  cx.lineTo(x + Math.sin(a - 2.5) * 10 * k, y - Math.cos(a - 2.5) * 10 * k);
  cx.closePath();
  if (rand) { cx.strokeStyle = tok(rand); cx.lineWidth = 2 * k; cx.stroke(); }
  cx.fill();
}

// ---- the layers: pictures laid by their pixels → metres (a, [x, y] = [a0 u + a1 v + a2, a3 u + a4 v + a5]) on a
// canvas whose metres → px is X = s x + bx, Y = −s y + by (mass: {s, bx, by}) ----

// bilderLader: a picture by its address, null until it has loaded; wenn: called once one has (draw again)
export function bilderLader(wenn) {
  const bilder = new Map();
  return (src) => {
    let b = bilder.get(src);
    if (!b) { b = new Image(); b.onload = wenn; b.src = src; bilder.set(src, b); }
    return b.complete && b.naturalWidth ? b : null;
  };
}
// karteVon: Robert's map as a layer ({bild, px_zu_m}, the server's roberts_karte), once its picture is there
export function karteVon(k, laden) {
  const b = k && k.bild && laden(k.bild);
  return b ? { b, a: k.px_zu_m } : null;
}
// grundrissVon: a floor's plan picture as a layer (the server's grundriss_bild), when it is laid and its picture there
export function grundrissVon(g, laden) {
  const b = g && g.px_zu_m && laden(g.bild);
  return b ? { b, a: g.px_zu_m, weich: true } : null;
}
// aufBild: the canvas transform for a picture's pixels (u, v) → metres by a: X = s(a0 u + a1 v + a2) + bx, Y = -s(a3 u + a4 v + a5) + by
export function aufBild(cx, a, { s, bx, by }) {
  cx.setTransform(s * a[0], -s * a[3], s * a[1], -s * a[4], s * a[2] + bx, -s * a[5] + by);
}
// bildMalen: a layer's picture (karteVon's, grundrissVon's) on the canvas; Robert's pixels stay sharp, a plan's soft
export function bildMalen(cx, { b, a, weich }, mass, alpha = 1) {
  cx.save();
  cx.globalAlpha = alpha;
  cx.imageSmoothingEnabled = !!weich;
  aufBild(cx, a, mass);
  cx.drawImage(b, 0, 0);
  cx.restore();
}
// wlanMalen: Robert's Wi-Fi (w: {stufen, px_zu_m}, in his map's pixels), half through: gut, mittel, schwach
export function wlanMalen(cx, w, mass, tok) {
  if (!w) return;
  cx.save();
  aufBild(cx, w.px_zu_m, mass);
  cx.globalAlpha = 0.3; // light: the plan's lines stay readable on it
  for (const stufe of ['gut', 'mittel', 'schwach']) {
    cx.fillStyle = tok('--wlan-' + stufe) || tok('--muted');
    for (const [x, y, b, h] of w.stufen[stufe] || []) cx.fillRect(x, y, b, h);
  }
  cx.restore();
}
