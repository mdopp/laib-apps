// The floor's plan from above, one drawing for every top view (owner 2026-12-21: „Man hat mit Editieren und so weiter
// viele gleiche Darstellungen und Wege. Führst du die zusammen?“): the 2D view (looking, switching, placing, laying
// Robert's map by hand, draufsicht.js) and the small map in the 3D walk (rundgang.js) draw the rooms, the stairs, the
// walls and where you stand with these, each on its own canvas and scale.

// grundMalen: floor e's rooms (hier: the one you are in, lit; alpha: how opaque the rooms are, a map under them shows
// through), its stairs and its solid walls (wand: their colour), on cx with px (metres → canvas px), s canvas px a
// metre, d the thinnest line
export function grundMalen(cx, e, { px, s, d = 1, tok, hier = null, alpha = 1, treppen = true, wand = '--muted' }) {
  const pfad = (poly) => { cx.beginPath(); poly.forEach((p, i) => (i ? cx.lineTo(...px(p)) : cx.moveTo(...px(p)))); cx.closePath(); };
  cx.globalAlpha = alpha;
  for (const r of e.raeume) { pfad(r.umriss); cx.fillStyle = r === hier ? tok('--accent-soft') : r.begehbar ? tok('--line') : tok('--edge'); cx.fill(); }
  cx.globalAlpha = 1;
  if (treppen) for (const t of e.treppen) { pfad(t.umriss); cx.fillStyle = tok('--warn-soft'); cx.fill(); }
  cx.strokeStyle = tok(wand); cx.lineCap = 'butt';
  for (const w of e.waende) {
    for (const st of w.stuecke) {
      if (!st.fest || st.glas) continue;
      cx.lineWidth = Math.max(1.5 * d, w.d * s);
      cx.beginPath();
      cx.moveTo(...px([w.a[0] + w.u[0] * st.s0, w.a[1] + w.u[1] * st.s0]));
      cx.lineTo(...px([w.a[0] + w.u[0] * st.s1, w.a[1] + w.u[1] * st.s1]));
      cx.stroke();
    }
  }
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
