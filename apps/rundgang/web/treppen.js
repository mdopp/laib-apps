// Walkable stairs (owner 2026-12-20: „Können wir die Treppen begehbar machen?“). Each stair of haus.json is its
// flights (`laeufe`) and landings (`podeste`): a flight is its walking line through its middle, from its first riser
// to its last, `stufen` risers shared evenly between the height it starts at and the one it reaches; a bend in the
// line is a quarter turn of winders, their treads fanning out from the turn's inner corner. A stair that names
// neither is derived from its outline (`ableiten`): one straight flight where the outline is long enough, else two
// side by side with a landing across the far end. The walk asks `flaechen` for the heights under a point; the page
// draws treads, risers, stringers, the handrail on the open side, the landings and the railings round the hole.
// Plan metres (x along the front, y to the back), heights absolute.

const SCHRITT = 0.3; // the most a person steps up or down without a stair: beyond it is an edge
const KOPF = 2.0; // under a part of a stair lower than this above it, the floor below is not walkable
const HANDLAUF = 0.9; // the handrail above the treads' front edges
const BRUESTUNG = 1.0; // a railing round a landing or the hole in the floor above

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const einheit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const rechts = (d) => [d[1], -d[0]];

function rahmen(poly) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

function innen([x, y], poly) {
  let drin = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) drin = !drin;
  }
  return drin;
}

function abstandZurStrecke(p, a, b) {
  const d = sub(b, a), l2 = dot(d, d), t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0;
  return len(sub(p, add(a, mul(d, t))));
}

// is a wall of one of the floors within reach of p (its face, plus `rand`)?
function wandNah(etagen, p, rand = 0.12) {
  return etagen.some((e) => e.waende.some((w) => abstandZurStrecke(p, w.a, w.b) <= w.d / 2 + rand));
}

// ---------- one flight ----------

// a flight from its walking line: straight pieces, and at each bend the quarter turn's square, its treads fanning
// from the inner corner P (a: from P along the entry edge, b: along the exit edge)
function lauf(linie, w, stufen, h0, h1) {
  const teile = [];
  let s = 0;
  for (let i = 0; i + 1 < linie.length; i++) {
    const A = linie[i], B = linie[i + 1], l = len(sub(B, A)), d = einheit(sub(B, A));
    const vor = i > 0 ? w / 2 : 0, nach = i + 2 < linie.length ? w / 2 : 0;
    if (l - vor - nach > 1e-6) teile.push({ gerade: true, von: add(A, mul(d, vor)), d, r: rechts(d), l: l - vor - nach, s0: s + vor });
    if (nach) {
      const d2 = einheit(sub(linie[i + 2], B));
      teile.push({ gerade: false, P: add(B, mul(sub(d2, d), w / 2)), a: mul(d2, -1), b: d, d2, s0: s + l - w / 2 });
    }
    s += l;
  }
  const n = Math.max(2, Math.round(stufen || 2));
  return { linie, w, n, h0, h1, L: s, tl: s / (n - 1), steig: (h1 - h0) / n, teile };
}

// where along the walking line a point of the flight is, or null when it is not on it
function sBei(lf, p) {
  for (const t of lf.teile) {
    if (t.gerade) {
      const v = sub(p, t.von), u = dot(v, t.d), q = dot(v, t.r);
      if (u >= -1e-6 && u <= t.l + 1e-6 && Math.abs(q) <= lf.w / 2 + 1e-6) return t.s0 + Math.max(0, Math.min(t.l, u));
    } else {
      const v = sub(p, t.P), x = dot(v, t.a), y = dot(v, t.b);
      if (x >= -1e-6 && y >= -1e-6 && x <= lf.w + 1e-6 && y <= lf.w + 1e-6) return t.s0 + (Math.atan2(Math.max(0, y), Math.max(0, x)) / (Math.PI / 2)) * lf.w;
    }
  }
  return null;
}

const stufeBei = (lf, s) => Math.min(lf.n - 2, Math.max(0, Math.floor(s / lf.tl)));
const stufenHoehe = (lf, k) => lf.h0 + (k + 1) * lf.steig;
// the line through the treads' front edges: the handrail and the stringers follow it
const kantenHoehe = (lf, s) => lf.h0 + lf.steig * (1 + Math.max(0, Math.min(lf.L, s)) / lf.tl);

// the direction one walks up at a point of the flight (a winder turns it)
function richtungBei(lf, p) {
  const s = sBei(lf, p);
  if (s == null) return null;
  for (const t of lf.teile) {
    if (t.gerade) { if (s >= t.s0 - 1e-6 && s <= t.s0 + t.l + 1e-6) return t.d; continue; }
    if (s >= t.s0 - 1e-6 && s <= t.s0 + lf.w + 1e-6) {
      const f = ((s - t.s0) / lf.w) * (Math.PI / 2);
      return einheit(add(mul(t.b, Math.cos(f)), mul(t.d2, Math.sin(f))));
    }
  }
  return null;
}

// each side of the flight as points along it with their place on the walking line; at a winder's inner corner the
// side stands still while the line turns (a newel post)
function seiten(lf) {
  const L = lf.linie, n = L.length, d = (i) => einheit(sub(L[i + 1], L[i])), aus = [];
  for (const sg of [1, -1]) {
    const pts = [{ p: add(L[0], mul(rechts(d(0)), (sg * lf.w) / 2)), s: 0 }];
    let s = 0;
    for (let i = 1; i < n - 1; i++) {
      s += len(sub(L[i], L[i - 1]));
      const v = add(L[i], mul(add(rechts(d(i - 1)), rechts(d(i))), (sg * lf.w) / 2));
      const P = add(L[i], mul(sub(d(i), d(i - 1)), lf.w / 2));
      if (len(sub(v, P)) < 1e-3) pts.push({ p: P, s: s - lf.w / 2 }, { p: P, s: s + lf.w / 2 });
      else pts.push({ p: v, s });
    }
    pts.push({ p: add(L[n - 1], mul(rechts(d(n - 2)), (sg * lf.w) / 2)), s: lf.L });
    aus.push({ sg, pts });
  }
  return aus;
}

// the treads as pieces of floor plan: tread k is where the walking line is between k and k+1 tread lengths
function stufenStuecke(lf) {
  const aus = [];
  for (let k = 0; k < lf.n - 1; k++) {
    const sa = k * lf.tl, sb = (k + 1) * lf.tl;
    for (const t of lf.teile) {
      const lang = t.gerade ? t.l : lf.w, a = Math.max(sa, t.s0), b = Math.min(sb, t.s0 + lang);
      if (b - a < 1e-4) continue;
      if (t.gerade) {
        const p0 = add(t.von, mul(t.d, a - t.s0)), p1 = add(t.von, mul(t.d, b - t.s0)), q = mul(t.r, lf.w / 2);
        aus.push({ k, umriss: [sub(p0, q), sub(p1, q), add(p1, q), add(p0, q)], vorne: Math.abs(a - sa) < 1e-6 ? [sub(p0, q), add(p0, q)] : null,
          hinten: Math.abs(b - sb) < 1e-6 ? [sub(p1, q), add(p1, q)] : null });
      } else {
        const strahl = (f) => { // from P at the share f of the quarter turn to the square's far edge
          const th = f * (Math.PI / 2), c = Math.cos(th), sn = Math.sin(th), l = lf.w / Math.max(c, sn);
          return add(t.P, add(mul(t.a, c * l), mul(t.b, sn * l)));
        };
        const f0 = (a - t.s0) / lf.w, f1 = (b - t.s0) / lf.w;
        const umriss = [t.P, strahl(f0), ...(f0 < 0.5 && f1 > 0.5 ? [add(t.P, mul(add(t.a, t.b), lf.w))] : []), strahl(f1)];
        aus.push({ k, umriss, vorne: Math.abs(a - sa) < 1e-6 ? [t.P, strahl(f0)] : null, hinten: Math.abs(b - sb) < 1e-6 ? [t.P, strahl(f1)] : null });
      }
    }
  }
  return aus;
}

// ---------- one stair ----------

function flaeche(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) a += poly[i][0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * poly[i][1];
  return a / 2;
}

// an outline's edges in pieces of at most `stueck` m, each with its outward normal
function kanten(umriss, stueck = 0.25) {
  const aus = [], ccw = flaeche(umriss) > 0;
  for (let i = 0; i < umriss.length; i++) {
    const a = umriss[i], b = umriss[(i + 1) % umriss.length], l = len(sub(b, a)), d = einheit(sub(b, a));
    const o = ccw ? rechts(d) : mul(rechts(d), -1), n = Math.max(1, Math.ceil(l / stueck));
    for (let j = 0; j < n; j++) aus.push({ a: add(a, mul(d, (l * j) / n)), b: add(a, mul(d, (l * (j + 1)) / n)), o });
  }
  return aus;
}

// the heights one can stand on at p on this stair: its treads and its landings
export function flaechen(S, p) {
  const aus = [];
  S.laeufe.forEach((lf, i) => {
    const s = sBei(lf, p);
    if (s != null) { const k = stufeBei(lf, s); aus.push({ h: stufenHoehe(lf, k), teil: { art: 'lauf', i, stufe: k } }); }
  });
  S.podeste.forEach((pd, i) => { if (innen(p, pd.umriss)) aus.push({ h: pd.hoehe, teil: { art: 'podest', i } }); });
  return aus;
}

function aufTreppe(S, p) {
  return innen(p, S.umriss) || S.laeufe.some((lf) => sBei(lf, p) != null) || S.podeste.some((pd) => innen(p, pd.umriss));
}

// derive the flights from the outline alone (a stair written before `laeufe`): straight along its long side when the
// treads would be 20 cm deep at least, else two flights side by side and a landing across the far end; which end is
// the foot is where the lower floor is walkable just outside, the top where the upper floor is
function ableiten(t, L, U, frei) {
  const r = rahmen(t.umriss), bx = r.x1 - r.x0, by = r.y1 - r.y0, hoch = U.boden - L.boden;
  const n = Math.max(2, Math.round(t.stufen || hoch / 0.18)), lang = Math.max(bx, by), breit = Math.min(bx, by);
  const eL = bx >= by ? [1, 0] : [0, 1], eK = bx >= by ? [0, 1] : [1, 0];
  const ecke = [r.x0, r.y0], punkt = (l, k) => add(ecke, add(mul(eL, l), mul(eK, k))); // l along, k across
  const punkte = (fuss, kopf) => (frei(L, fuss) ? 1 : 0) + (frei(U, kopf) ? 1 : 0);
  const auswahl = [];
  if (lang / (n - 1) >= 0.2 || breit < 1.3) {
    for (const [a, b] of [[0, lang], [lang, 0]]) {
      const dir = Math.sign(b - a);
      auswahl.push({ wert: punkte(punkt(a - dir * 0.35, breit / 2), punkt(b + dir * 0.35, breit / 2)),
        laeufe: [{ linie: [punkt(a, breit / 2), punkt(b, breit / 2)], stufen: n, breite_m: breit }], podeste: [] });
    }
  } else {
    const w = (breit - 0.1) / 2, n1 = Math.ceil(n / 2), tiefe = Math.min(w, lang / 3);
    for (const nah of [0, lang]) {
      const dir = nah ? -1 : 1, fern = nah ? tiefe : lang - tiefe; // where the landing starts, from the near end
      for (const [k1, k2] of [[w / 2, breit - w / 2], [breit - w / 2, w / 2]]) {
        const podest = [punkt(fern, 0), punkt(nah ? 0 : lang, 0), punkt(nah ? 0 : lang, breit), punkt(fern, breit)];
        auswahl.push({ wert: punkte(punkt(nah - dir * 0.35, k1), punkt(nah - dir * 0.35, k2)),
          laeufe: [{ linie: [punkt(nah, k1), punkt(fern, k1)], stufen: n1, breite_m: w }, { linie: [punkt(fern, k2), punkt(nah, k2)], stufen: n - n1, breite_m: w }],
          podeste: [{ umriss: podest, hoehe_m: L.boden + (hoch * n1) / n }] });
      }
    }
  }
  return auswahl.reduce((a, b) => (b.wert > a.wert ? b : a));
}

function treppe(t, L, U, frei, etage) {
  const S = { umriss: t.umriss, L, U, unten: L.boden, oben: U.boden, farbe: t.farbe || null, hinweis: t.hinweis || '', ausstattung: ausstattungLesen(t.ausstattung) };
  let { laeufe, podeste } = t;
  S.quelle = Array.isArray(laeufe) && laeufe.length ? 'plan' : 'umriss';
  if (S.quelle === 'umriss') ({ laeufe, podeste } = ableiten(t, L, U, frei));
  S.podeste = (podeste || []).map((p) => {
    const [eid, raum] = String(p.zu || '').split('/');
    return { umriss: p.umriss, hoehe: p.hoehe_m, zu: (p.zu && etage(eid)) || null, zuRaum: raum || null };
  });
  S.laeufe = laeufe.map((l, i) => {
    const h0 = l.von_m ?? (i ? S.podeste[i - 1]?.hoehe : S.unten) ?? S.unten;
    const h1 = l.bis_m ?? (i < laeufe.length - 1 ? S.podeste[i]?.hoehe : S.oben) ?? S.oben;
    return lauf(l.linie || [l.von, l.nach], l.breite_m ?? 0.9, l.stufen, h0, h1);
  });
  S.mitte = (S.unten + S.oben) / 2;
  return S;
}

// a stair's fittings as the plan describes them (`ausstattung`, optional; owner's photo 2026-12-21):
// handlauf "wand_links" | "wand_rechts": a round wooden rail on that wall, no railing on that side;
// stufen: words, "offen" → open treads without risers, "schwarz" → black stringers, "Holz" → dark wooden treads;
// stufenlicht {anzahl, wand: "links" | "rechts", geraet}: small square lights in that side of the first flight, lit by
//   the device (a tap on one switches it); an open side there is a half-height wall with an oak cap, not a railing;
// podest: "gelaender" keeps a railing round the landing, else (any ausstattung) its open edges are half-height walls
//   with an oak cap
function ausstattungLesen(a) {
  if (!a || typeof a !== 'object') return null;
  const w = String(a.stufen || ''), l = a.stufenlicht && typeof a.stufenlicht === 'object' ? a.stufenlicht : null;
  return {
    wand: a.handlauf === 'wand_links' ? -1 : a.handlauf === 'wand_rechts' ? 1 : 0, // the side (sg) of the wall rail
    offen: /offen/i.test(w), schwarz: /schwarz/i.test(w), holz: /holz/i.test(w),
    licht: l ? { anzahl: Math.max(1, Math.min(12, Math.round(l.anzahl || 3))), seite: l.wand === 'links' ? -1 : 1, geraet: l.geraet || null } : null,
    podestWand: a.podest !== 'gelaender',
  };
}

// every stair of the plan once (a stair is written in each floor it joins), its lower floor L and upper floor U
export function treppenLesen(plan, etage, frei) {
  const roh = [];
  for (const g of plan.geschosse || []) {
    for (const t of g.treppen || []) {
      const a = etage(t.von), b = etage(t.nach);
      if (!a || !b || a === b || !Array.isArray(t.umriss)) continue;
      const [L, U] = a.boden <= b.boden ? [a, b] : [b, a], key = `${L.id}|${U.id}|${JSON.stringify(t.umriss)}`;
      const da = roh.find((x) => x.key === key);
      if (da) { if (!da.t.laeufe && t.laeufe) da.t = t; continue; }
      roh.push({ key, t, L, U });
    }
  }
  return roh.map(({ t, L, U }) => treppe(t, L, U, frei, etage));
}

// ---------- the floors around a stair ----------

// the floor of F at q: a room's, the stairwell's own; null over a stair's hole or under a stair too low above it
export function bodenAuf(treppen, F, q, raumBoden) {
  if (treppen.some((T) => T.U === F && innen(q, T.umriss))) return null;
  let h = raumBoden(F, q);
  for (const T of treppen) {
    if (T.L !== F || !innen(q, T.umriss)) continue;
    if (h == null) h = F.boden;
    const unter = h;
    if (flaechen(T, q).some((x) => x.h - unter < KOPF)) return null;
  }
  return h;
}

// what one stands on when stepping to q from height h on floor e: {h, e, teil?, S?}, or null when q is an edge
// (nothing within a step); off the stairs the room's floor as before (`frei`: not near any stair)
export function stehen(haus, e, q, h, raumBoden) {
  const nah = haus.treppen.filter((S) => (S.L === e || S.U === e) && aufTreppe(S, q));
  if (!nah.length) return { h: raumBoden(e, q) ?? h, e, frei: true };
  const kand = [];
  for (const S of nah) for (const f of flaechen(S, q)) kand.push({ ...f, S });
  const etagen = new Set([e, ...nah.flatMap((S) => [S.L, S.U])]);
  for (const F of etagen) { const b = bodenAuf(haus.treppen, F, q, raumBoden); if (b != null) kand.push({ h: b, e: F }); }
  const ok = kand.filter((k) => Math.abs(k.h - h) <= SCHRITT + 1e-6);
  if (!ok.length) return null;
  const best = ok.reduce((a, b) => (Math.abs(b.h - h) < Math.abs(a.h - h) - 1e-6 || (Math.abs(Math.abs(b.h - h) - Math.abs(a.h - h)) <= 1e-6 && b.h > a.h) ? b : a));
  if (best.S) {
    const pd = best.teil.art === 'podest' ? best.S.podeste[best.teil.i] : null;
    best.e = (pd && pd.zu) || (best.h >= best.S.mitte ? best.S.U : best.S.L);
  }
  return best;
}

export function richtung(S, teil, p) {
  return teil && teil.art === 'lauf' ? richtungBei(S.laeufe[teil.i], p) : null;
}

// ---------- railings: what is drawn is what stops you ----------

// each stair's railings as short pieces {a, b, unten, oben} (plan metres, absolute heights): a flight's open sides
// (no wall of its floors beside it), a landing's open edges, the hole's edges in the floor above where one could fall
export function gelaenderBauen(haus, raumBoden) {
  for (const S of haus.treppen) {
    const stuecke = [], waende = [S.L, S.U];
    for (const lf of S.laeufe) {
      lf.seiten = seiten(lf).map(({ sg, pts }) => {
        const teile = [];
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1], l = len(sub(b.p, a.p));
          if (l < 1e-3) { teile.push({ pfosten: true, p: a.p, s0: a.s, s1: b.s }); continue; }
          const d = einheit(sub(b.p, a.p)), o = mul(rechts(d), sg), n = Math.max(1, Math.ceil(l / 0.25));
          for (let j = 0; j < n; j++) {
            const pa = add(a.p, mul(d, (l * j) / n)), pb = add(a.p, mul(d, (l * (j + 1)) / n));
            const sa = a.s + ((b.s - a.s) * j) / n, sb = a.s + ((b.s - a.s) * (j + 1)) / n;
            const offen = !wandNah(waende, add(mul(add(pa, pb), 0.5), mul(o, 0.12)));
            teile.push({ a: pa, b: pb, sa, sb, offen });
          }
        }
        return { sg, teile };
      });
      for (const sd of lf.seiten) {
        for (const t of sd.teile) {
          if (t.pfosten) { stuecke.push({ a: t.p, b: t.p, unten: kantenHoehe(lf, t.s0) - 0.25, oben: kantenHoehe(lf, t.s1) + HANDLAUF, pfosten: true, lf }); continue; }
          if (!t.offen) continue;
          const ha = kantenHoehe(lf, t.sa), hb = kantenHoehe(lf, t.sb);
          stuecke.push({ a: t.a, b: t.b, unten: Math.min(ha, hb) - 0.25, oben: Math.max(ha, hb) + HANDLAUF, ha, hb, lf });
        }
      }
    }
    const andereTeile = (p) => haus.treppen.some((T) => T.laeufe.some((lf) => sBei(lf, p) != null) || T.podeste.some((pd) => innen(p, pd.umriss)));
    for (const pd of S.podeste) {
      for (const k of kanten(pd.umriss)) {
        const m = mul(add(k.a, k.b), 0.5), aussen = add(m, mul(k.o, 0.12));
        if (wandNah(waende, aussen, 0.15) || andereTeile(aussen)) continue;
        const weiter = add(m, mul(k.o, 0.3));
        if ([S.L, S.U, pd.zu].some((F) => F && Math.abs((raumBoden(F, weiter) ?? -99) - pd.hoehe) <= SCHRITT)) continue;
        stuecke.push({ a: k.a, b: k.b, unten: pd.hoehe, oben: pd.hoehe + BRUESTUNG });
      }
    }
    for (const k of kanten(S.umriss)) {
      const m = mul(add(k.a, k.b), 0.5), drin = add(m, mul(k.o, -0.12)), draussen = add(m, mul(k.o, 0.3)), F = S.U;
      if (wandNah([F], m, 0.12)) continue;
      const hier = haus.treppen.flatMap((T) => flaechen(T, drin));
      if (hier.some((x) => x.h - F.boden > -SCHRITT && x.h - F.boden < KOPF)) continue; // one arrives here, or a flight passes
      if (bodenAuf(haus.treppen, F, draussen, raumBoden) == null) continue; // nothing to fall from
      stuecke.push({ a: k.a, b: k.b, unten: F.boden, oben: F.boden + BRUESTUNG, loch: true });
    }
    S.gelaender = stuecke;
  }
}

// a railing in the way of a person (radius r) standing at height h at q?
export function gelaenderIm(haus, q, h, r) {
  for (const S of haus.treppen) {
    for (const g of S.gelaender || []) {
      if (h + 1.8 < g.unten || h > g.oben - 0.05) continue;
      if (abstandZurStrecke(q, g.a, g.b) < r) return true;
    }
  }
  return false;
}

// ---------- drawing ----------

// the stair in three.js: treads (a slab each), risers, the stringers on both sides, balusters and the handrail on
// the open sides, a newel at a winder's inner corner, the landings, the railings round the hole; added to `gruppe`
export function treppenZeichnen({ THREE, S, gruppe, stoff }) {
  const zahl = { stufen: 0, setzstufen: 0, wangen: 0, handlaeufe: 0, pfosten: 0, podeste: 0, gelaender: 0 };
  const tag = (mesh, was) => { mesh.userData.gltf = { teil: 'treppe', ziel: S.U.id, was }; mesh.userData.unbeschnitten = true; return mesh; };
  const platte = (umriss, oben, dicke, m) => {
    const form = new THREE.Shape(umriss.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(form, { depth: dicke, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, oben - dicke, 0);
    return new THREE.Mesh(geo, m);
  };
  const flach = (p, q, z0p, z1p, z0q, z1q, m) => { // a vertical quad from p to q, its lower and upper edge at each end
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([p[0], z0p, -p[1], q[0], z0q, -q[1], q[0], z1q, -q[1], p[0], z1p, -p[1]], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, m);
  };
  const stab = (p, zp, q, zq, dicke, m, rund = false) => { // a bar between two points (plan metres, heights)
    const a = new THREE.Vector3(p[0], zp, -p[1]), b = new THREE.Vector3(q[0], zq, -q[1]), l = a.distanceTo(b);
    const k = new THREE.Mesh(rund ? new THREE.CylinderGeometry(dicke / 2, dicke / 2, l, 12) : new THREE.BoxGeometry(dicke, l, dicke), m);
    k.position.copy(a).add(b).multiplyScalar(0.5);
    k.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return k;
  };
  const A = S.ausstattung;
  const tritt = A && A.holz ? stoff.trittDunkel : stoff.tritt, wange = A && A.schwarz ? stoff.schwarz : stoff.wange;
  // a half-height wall with an oak cap between p and q (its foot and top at each end)
  const halbwand = (p, q, up, uq, op, oq) => {
    gruppe.add(tag(flach(p, q, up, op, uq, oq, stoff.setz), 'halbwand'));
    gruppe.add(tag(stab(p, op + 0.015, q, oq + 0.015, 0.05, stoff.eiche), 'abdeckung'));
    zahl.halbwaende = (zahl.halbwaende || 0) + 1;
  };
  S.stufenlichter = [];
  S.laeufe.forEach((lf, li) => {
    for (const st of stufenStuecke(lf)) {
      const h = stufenHoehe(lf, st.k);
      gruppe.add(tag(platte(st.umriss, h, 0.045, tritt), 'stufe'));
      zahl.stufen++;
      if (st.vorne && !(A && A.offen)) { gruppe.add(tag(flach(st.vorne[0], st.vorne[1], h - lf.steig, h - 0.045, h - lf.steig, h - 0.045, stoff.setz), 'setzstufe')); zahl.setzstufen++; }
    }
    // the top riser, up onto the landing or the floor above
    for (const st of stufenStuecke(lf)) {
      if (A && A.offen) break;
      if (st.k !== lf.n - 2 || !st.hinten) continue;
      gruppe.add(tag(flach(st.hinten[0], st.hinten[1], lf.h1 - lf.steig, lf.h1, lf.h1 - lf.steig, lf.h1, stoff.setz), 'setzstufe'));
      zahl.setzstufen++;
    }
    for (const sd of lf.seiten) {
      const lichtSeite = A && A.licht && li === 0 && sd.sg === A.licht.seite;
      for (const t of sd.teile) {
        if (t.pfosten) {
          gruppe.add(tag(stab(t.p, kantenHoehe(lf, t.s0) - 0.3, t.p, kantenHoehe(lf, t.s1) + HANDLAUF + 0.08, 0.08, stoff.holz), 'pfosten'));
          zahl.pfosten++;
          continue;
        }
        const ha = kantenHoehe(lf, t.sa), hb = kantenHoehe(lf, t.sb);
        gruppe.add(tag(flach(t.a, t.b, ha - 0.3, ha + 0.06, hb - 0.3, hb + 0.06, wange), 'wange')); // the stringer
        zahl.wangen++;
        if (A && sd.sg === A.wand) { // the round wooden rail on the wall, 6 cm off it
          const o = mul(rechts(einheit(sub(t.b, t.a))), -sd.sg * 0.06);
          gruppe.add(tag(stab(add(t.a, o), ha + HANDLAUF, add(t.b, o), hb + HANDLAUF, 0.045, stoff.eiche, true), 'wandhandlauf'));
          zahl.handlaeufe++;
          continue;
        }
        if (!t.offen) continue;
        if (lichtSeite) { halbwand(t.a, t.b, ha - 0.3, hb - 0.3, ha + HANDLAUF, hb + HANDLAUF); continue; }
        gruppe.add(tag(stab(t.a, ha + HANDLAUF, t.b, hb + HANDLAUF, 0.05, stoff.holz), 'handlauf'));
        gruppe.add(tag(stab(t.a, ha, t.a, ha + HANDLAUF, 0.025, stoff.holz), 'stab'));
        zahl.handlaeufe++;
      }
      if (!lichtSeite) continue;
      // the step lights: small squares in that side, evenly along the flight, 25 cm over the treads
      const teile = sd.teile.filter((t) => !t.pfosten);
      for (let i = 0; i < A.licht.anzahl; i++) {
        const sl = (lf.L * (i + 0.5)) / A.licht.anzahl, t = teile.find((x) => sl >= x.sa && sl <= x.sb) || teile[teile.length - 1];
        if (!t) break;
        const f = (sl - t.sa) / Math.max(1e-6, t.sb - t.sa), d = einheit(sub(t.b, t.a)), p = add(add(t.a, mul(sub(t.b, t.a), f)), mul(rechts(d), -sd.sg * 0.012));
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.02), stoff.licht.clone());
        m.position.set(p[0], kantenHoehe(lf, sl) + 0.25, -p[1]);
        m.rotation.y = Math.atan2(d[1], d[0]);
        gruppe.add(tag(m, 'stufenlicht'));
        S.stufenlichter.push(m);
      }
      zahl.stufenlichter = S.stufenlichter.length;
    }
  });
  for (const pd of S.podeste) { gruppe.add(tag(platte(pd.umriss, pd.hoehe, 0.2, tritt), 'podest')); zahl.podeste++; }
  for (const g of S.gelaender) {
    if (g.lf || g.pfosten) continue;
    if (A && A.podestWand && !g.loch) { halbwand(g.a, g.b, g.unten - 0.2, g.unten - 0.2, g.oben, g.oben); continue; }
    gruppe.add(tag(stab(g.a, g.oben, g.b, g.oben, 0.05, stoff.holz), 'gelaender'));
    gruppe.add(tag(stab(g.a, g.unten, g.a, g.oben, 0.03, stoff.holz), 'stab'));
    gruppe.add(tag(stab(g.b, g.unten, g.b, g.oben, 0.03, stoff.holz), 'stab'));
    zahl.gelaender++;
  }
  return zahl;
}

// what a test or a picture needs to know of each stair
export function treppenBeschreiben(haus) {
  return haus.treppen.map((S) => ({
    von: S.L.id, nach: S.U.id, quelle: S.quelle, umriss: S.umriss,
    laeufe: S.laeufe.map((lf) => ({ linie: lf.linie, breite: lf.w, stufen: lf.n, h0: lf.h0, h1: lf.h1, steig: +lf.steig.toFixed(4), auftritt: +lf.tl.toFixed(4) })),
    podeste: S.podeste.map((p) => ({ umriss: p.umriss, hoehe: p.hoehe, zu: p.zu ? p.zu.id : null, raum: p.zuRaum })),
    gelaender: S.gelaender.length,
    ausstattung: S.ausstattung, stufenlichter: (S.stufenlichter || []).length,
  }));
}
