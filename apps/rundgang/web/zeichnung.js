// One picture of the house (owner 2026-12-21: „two pictures of one house“ were one too many; since 2026-12-22 the one
// map is the Rundgang's, Homes ADR 0008). A floor from above is one list, the „Zeichnung“: what the family's top view
// draws (rooms by kind with their names where they fit, stairs, the solid walls, the furniture's shapes, each
// device's symbol where the view puts it, pushed aside from the others, and its place). The map's canvas is painted
// from that list (karte.js); window.rundgangKarte.zeichnung shows it (zeichnungJson).

import { grundListe, draussenEtikett, raumName } from './plan.js';
import { symbolArt, symboleLegen, kurzFormen } from './geraete.js';

export const SYMBOL = 13; // css px: a device symbol's radius
const RAND = 16; // css px round the floor when it is fitted

// passend: the first of texte (a text, or its shorter forms, geraete.js kurzFormen) that fits breite pixels (messen: a
// text's width), '' when none does: a label is never cut (owner 2026-12-21: „Die Texte sind abgeschnitten“)
export function passend(texte, breite, messen) {
  return [].concat(texte).find((t) => t && messen(t) <= breite) || '';
}

// massVon: floor e fitted into a canvas of w × h px (rand css px round it, dpr canvas px a css px), then zoomed and
// panned by sicht {z, tx, ty}: X = s x + bx, Y = −s y + by; px metres → canvas px, inM back, m from the screen (rect)
export function massVon(e, w, h, { dpr = 1, sicht = { z: 1, tx: 0, ty: 0 }, rect = { left: 0, top: 0 } } = {}) {
  const pts = [...e.raeume.filter((x) => !x.fremd).flatMap((x) => x.umriss), ...e.waende.filter((x) => !x.fremd).flatMap((x) => [x.a, x.b])];
  const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
  const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
  const rand = RAND * dpr, s0 = Math.min((w - 2 * rand) / (x1 - x0), (h - 2 * rand) / (y1 - y0));
  const ox = (w - (x1 - x0) * s0) / 2, oy = (h - (y1 - y0) * s0) / 2;
  const s = s0 * sicht.z, bx = (ox - x0 * s0) * sicht.z + sicht.tx, by = (h - oy + y0 * s0) * sicht.z + sicht.ty;
  const inM = (X, Y) => [(X - bx) / s, (by - Y) / s];
  return { s, s0, dpr, rect, bx, by, w, h, inM,
    px: ([x, y]) => [s * x + bx, -s * y + by],
    m: (sx, sy) => inM((sx - rect.left) * dpr, (sy - rect.top) * dpr) };
}

// eckenVon: a thing's outline from above, metres (its own, else its box turned by w)
export function eckenVon(m) {
  if (m.umriss) return m.umriss;
  const u = [Math.cos(m.w), Math.sin(m.w)], n = [-u[1], u[0]];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [m.x + (a * u[0] * m.b) / 2 + (b * n[0] * m.t) / 2, m.y + (a * u[1] * m.b) / 2 + (b * n[1] * m.t) / 2]);
}

// a box round a label of width w at (x, y), h high
const kasten = (x, y, w, h, dpr) => ({ x0: x - w / 2 - 2 * dpr, x1: x + w / 2 + 2 * dpr, y0: y - h / 2, y1: y + h / 2 });
const ueber = (b, q) => b.x0 < q.x1 && q.x0 < b.x1 && b.y0 < q.y1 && q.y0 < b.y1;

// etikettenLegen: the labels' places, in the order given, each only where it overlaps neither another label nor a
// symbol, inside the picture; a room's (raum) at one of its own places (orte), clear of every symbol by a margin and
// inside its outline (umriss), first on no piece of furniture (stuecke: their boxes, canvas px); the chosen one (sel)
// always. A candidate {text (or its shorter forms), x, y, breite, orte, raum, umriss, sel, eigen (its symbol), meiden
// (the piece it belongs to)}; out: {text, x, y, b (its box), sel, raum, k (the candidate)}
export function etikettenLegen(cx, kandidaten, { mass, symbole, stuecke, innen }) {
  const { dpr, w: W, h: H } = mass, h = 13 * dpr, R = SYMBOL * dpr, frei = [], out = [];
  const messen = (t) => cx.measureText(t).width;
  const kollidiert = (b, eigen) => frei.some((q) => ueber(b, q)) || symbole.some((s) => s !== eigen && ueber(b, { x0: s.x - R, x1: s.x + R, y0: s.y - R, y1: s.y + R }));
  for (const k of kandidaten) {
    cx.font = `${(k.raum ? 10 : 12) * dpr}px ${mass.font}`;
    let t = passend(k.text, k.breite, messen), x = k.x, y = k.y;
    if (!t) continue;
    const ok = (b) => !kollidiert(b, k.eigen) && b.x0 >= 0 && b.x1 <= W && b.y0 >= 0 && b.y1 <= H
      && (!k.meiden || !stuecke.some((q) => q.m !== k.meiden && ueber(b, q)));
    if (k.raum) { // a room's name: its own places (x, y, on no furniture), clear of every symbol by a margin
      const rund = (b) => ({ x0: b.x0 - R * 0.6, x1: b.x1 + R * 0.6, y0: b.y0 - R * 0.6, y1: b.y1 + R * 0.6 });
      const drin = (b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].every(([X, Y]) => innen(mass.inM(X, Y), k.umriss));
      const platz = (wort) => k.orte.find(([ox, oy, ohne]) => { const b = kasten(ox, oy, messen(wort), h, dpr); return ok(rund(b)) && ok(b) && drin(b)
        && (!ohne || !stuecke.some((q) => ueber(b, q))); });
      const wort = [].concat(k.text).slice([].concat(k.text).indexOf(t)).find((v) => platz(v)); // the longest form that has a place
      if (!wort) continue;
      t = wort; [x, y] = platz(wort);
    } else {
      y = (k.orte || [0]).map((d) => k.y + d).find((yy) => k.sel || ok(kasten(k.x, yy, messen(t), h, dpr)));
      if (y == null) continue;
    }
    const b = kasten(x, y, messen(t), h, dpr);
    frei.push(b);
    out.push({ text: t, x, y, b, sel: !!k.sel, raum: !!k.raum, k });
  }
  return out;
}

// etikettenMalen: labels as etikettenLegen placed them (the chosen one on a pill; a room's faint and smaller)
export function etikettenMalen(cx, gelegt, { tok, dpr, font }) {
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  for (const e of gelegt) {
    const b = e.b;
    if (e.sel) { cx.fillStyle = tok('--panel'); cx.fillRect(b.x0 - 3 * dpr, b.y0 - 2 * dpr, b.x1 - b.x0 + 6 * dpr, b.y1 - b.y0 + 4 * dpr); }
    cx.font = `${(e.raum ? 10 : 12) * dpr}px ${font}`;
    cx.fillStyle = tok(e.raum ? '--muted' : '--ink');
    cx.fillText(e.text, e.x, e.y);
  }
  cx.textBaseline = 'alphabetic';
}

// raumKandidaten: each room's name once, faint, near its middle (a little above or below it, first on no furniture;
// left out where the room is too small); the biggest stairwell reads „Treppe“
function raumKandidaten(liste, e, { mass, cx, innen }) {
  const { px, dpr } = mass, h = 13 * dpr, out = [];
  const flaeche = (u) => Math.abs(u.reduce((a, p, i) => { const q = u[(i + 1) % u.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const raum = (umriss, text, ziel) => {
    const xs = umriss.map((p) => px(p)), x0 = Math.min(...xs.map((p) => p[0])), x1 = Math.max(...xs.map((p) => p[0]));
    const y0 = Math.min(...xs.map((p) => p[1])), y1 = Math.max(...xs.map((p) => p[1]));
    if (y1 - y0 < 2 * h) return;
    const [mx, my] = px(umriss.reduce((a, p) => [a[0] + p[0] / umriss.length, a[1] + p[1] / umriss.length], [0, 0]));
    const nah = [];
    for (const dy of [0, -1.5, 1.5, -3, 3, -4.5, 4.5]) for (const dx of [0, -0.25, 0.25]) nah.push([mx + dx * (x1 - x0), my + dy * h]);
    const orte = nah.filter(([x, y]) => y - h / 2 >= y0 && y + h / 2 <= y1 && innen(mass.inM(x, y), umriss));
    // „Heizung/HV“: the whole name, else its first part
    out.push({ text: [...new Set([text, text.split(/\s*\/\s*/)[0]])], breite: x1 - x0 - 8 * dpr, orte: [...orte.map((o) => [...o, true]), ...orte], raum: true, umriss, ziel });
  };
  for (const r of liste.raeume) if (r.art !== 'draussen' && r.umriss.length > 2) raum(r.umriss, r.name, r);
  const tr = liste.treppen.filter((t) => t.umriss.length > 2).sort((a, b) => flaeche(b.umriss) - flaeche(a.umriss))[0];
  if (tr) raum(tr.umriss, 'Treppe', tr);
  return out;
}

// zeichnungBauen: floor e as the family's top view draws it on a canvas measured by mass (massVon's, with font: the
// page's), the one list (metres) its canvas paints: grundListe's rooms with their name and where it stands (etikett,
// null where left out), the
// stairs (the one named „Treppe“ with its etikett), the walls; moebel [{m, umriss}] the furniture as drawn (umriss:
// its outline now), geraete the devices in the order they are laid (the chosen one first: gewaehlt, its key);
// namen: the rooms' and stairs' labels are placed (the family's view; „Einrichten“ labels its own way). Beside the
// list: symbole (geraete.js symboleLegen's, canvas px) and etiketten (placed, canvas px), what the canvas needs
export function zeichnungBauen(e, { mass, cx, innen, tok, moebel = [], geraete = [], gewaehlt = null, namen = true }) {
  const { px, dpr } = mass, liste = grundListe(e);
  for (const r of liste.raeume) Object.assign(r, { name: raumName(r.r.anzeige || r.r.name), etikett: null });
  for (const t of liste.treppen) t.etikett = null;
  for (const r of liste.raeume.filter((x) => x.art === 'draussen')) {
    const at = draussenEtikett(cx, r.umriss, r.name, px, dpr, tok);
    r.etikett = at && mass.inM(...at);
  }
  const symbole = symboleLegen(geraete, px, SYMBOL * dpr);
  let etiketten = [];
  if (namen) {
    const stuecke = moebel.map(({ m, umriss }) => { const xs = umriss.map((p) => px(p)); return { m, x0: Math.min(...xs.map((p) => p[0])),
      x1: Math.max(...xs.map((p) => p[0])), y0: Math.min(...xs.map((p) => p[1])), y1: Math.max(...xs.map((p) => p[1])) }; });
    const sym = gewaehlt && symbole.find((q) => q.d.k === gewaehlt), h = 13 * dpr;
    const kandidaten = sym ? [{ text: kurzFormen(sym.d.name), x: sym.x, y: sym.y + SYMBOL * dpr + h / 2 + 3 * dpr, breite: 220 * dpr, sel: true, eigen: sym }] : [];
    kandidaten.push(...raumKandidaten(liste, e, { mass, cx, innen }));
    etiketten = etikettenLegen(cx, kandidaten, { mass, symbole, stuecke, innen });
    for (const g of etiketten) if (g.raum) Object.assign(g.k.ziel, { etikett: mass.inM(g.x, g.y) }, g.k.ziel.r ? { name: g.text } : {});
  }
  const [x0, y1] = mass.inM(0, 0), [x1, y0] = mass.inM(mass.w, mass.h);
  return { etage: e.id, name: e.name, rahmen: [x0, y0, x1, y1], raeume: liste.raeume, treppen: liste.treppen,
    waende: liste.waende, moebel, symbole, etiketten,
    geraete: symbole.map((q) => { const [x, y] = mass.inM(q.x, q.y); return { entity: q.d.id, art: symbolArt(q.d), x, y, ax: q.d.x, ay: q.d.y }; }) };
}

// zeichnungJson: the list without what only the canvas needs, in its fixed order, numbers to the centimetre (outlines
// of fewer than three points left out)
export function zeichnungJson(z) {
  const c = (v) => Math.round(v * 100) / 100 + 0, p = (q) => q && [c(q[0]), c(q[1])], u = (pts) => pts.map(p), voll = (x) => x.umriss.length > 2;
  return {
    etage: z.etage, name: z.name, rahmen: z.rahmen.map(c),
    raeume: z.raeume.filter(voll).map((r) => ({ umriss: u(r.umriss), art: r.art, name: r.name, etikett: p(r.etikett) })),
    treppen: z.treppen.filter(voll).map((t) => ({ umriss: u(t.umriss), etikett: p(t.etikett) })),
    waende: z.waende.map((w) => ({ a: p(w.a), b: p(w.b), d: c(w.d) })),
    moebel: z.moebel.filter(voll).map((m) => ({ umriss: u(m.umriss) })),
    geraete: z.geraete.map((g) => ({ entity: g.entity, art: g.art, x: c(g.x), y: c(g.y), ax: c(g.ax), ay: c(g.ay) })),
  };
}
