// A device, one way in every view (owner 2026-12-21: „Man hat mit Editieren und so weiter viele gleiche Darstellungen
// und Wege. Führst du die zusammen?“): the 3D walk (dinge.js, its mesh), the map (karte.js, its symbol) and
// the small map of the walk (rundgang.js) take from here what kind a device is and how high it stands, which shape it
// takes from the thing of the plan it is, which entities are one device, the symbol it wears and the words it is
// called and found by, its live state (only HA's: on, its colour, its words, whether a tap switches it) and how that
// state is drawn from above.

// norm: a name as letters and digits only, umlauts spelt out (to compare names)
export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
}

// each kind: how high it stands in 3D (m above its floor), its word in the list, the words that find it in the search
// (a player is the TV, there is no other)
const ARTEN = {
  licht: { hoehe: 1.75, wort: 'Lampe', suche: ['lampe', 'licht', 'leuchte'] },
  schalter: { hoehe: 1.1, wort: 'Schalter', suche: ['schalter', 'steckdose'] },
  rollo: { hoehe: 1.5, wort: 'Rollo', suche: ['rollo', 'rollladen', 'rolladen', 'jalousie'] },
  fenster: { hoehe: 1.5, wort: 'Sensor', suche: ['fenster', 'sensor', 'kontakt'] },
  lautsprecher: { hoehe: 0.9, wort: 'Lautsprecher', suche: ['tv', 'fernseher', 'fernsehen', 'soundbar', 'lautsprecher', 'musik', 'radio', 'box'] },
  sauger: { hoehe: 0.05, wort: 'Sauger', suche: ['sauger', 'staubsauger', 'roboter'] },
  heizung: { hoehe: 0.45, wort: 'Heizung', suche: ['heizung', 'thermostat'] },
  sensor: { hoehe: 1.5, wort: 'Sensor', suche: ['sensor', 'temperatur', 'feuchte', 'messer'] },
  schloss: { hoehe: 1.05, wort: 'Schloss', suche: ['schloss', 'tuer', 'tuerschloss'] },
};

// hoeheVon: how high a device of kind art stands in 3D, sonst for a kind with none
export const hoeheVon = (art, sonst) => (ARTEN[art] ? ARTEN[art].hoehe : sonst);
// suchWorte: the words that find a device of kind art (null: not a device's kind)
export const suchWorte = (art) => (ARTEN[art] ? ARTEN[art].suche : null);
// artWort: a device's kind in the list's words
export const artWort = (d) => (symbolArt(d) === 'tv' ? 'TV' : (ARTEN[d.art] && ARTEN[d.art].wort) || 'Gerät');

// symbolArt: which symbol a device wears
export function symbolArt(d) {
  if (d.art === 'lautsprecher') return d.form === 'tv' || /tv|fernseh|soundbar|beam/i.test(`${d.name} ${d.moebel || ''}`) ? 'tv' : 'lautsprecher';
  return { licht: 'licht', rollo: 'rollo', schalter: 'schalter', heizung: 'heizung', sauger: 'sauger', schloss: 'schloss' }[d.art] || 'sensor';
}

// the shape a linked device takes from its thing's name: hanging from the ceiling (and how far), a strip,
// a table lamp, a TV; null: its own
export function formVon(m, d) {
  const n = norm(m.name);
  if (/pendel|haenge|kronleuchter/.test(n)) return { form: 'haenge', tief: 0.7 };
  if (/decke|spot|strahler/.test(n)) return { form: 'haenge', tief: 0.15 };
  if (/leiste/.test(n)) return { form: 'leiste' };
  if (/tischlampe|tischleuchte/.test(n)) return { form: 'tisch' };
  if (/fernseh|tv/.test(n) && d.art === 'lautsprecher') return { form: 'tv' };
  return d.art === 'licht' ? { form: 'steh' } : null;
}

// formAusDing: the shape a device takes from the plan's thing that is it (einrichtung `geraet`, owner 2026-12-20): a
// spot in the ceiling, a strip (a spot much longer than deep: under a cupboard, a bar of spots), a floor uplighter (a
// standing lamp under 60 cm), a pendant, a TV; anything else (a plug's washing machine, a soundbar) is drawn as the
// thing itself with a small light on it that says on or off
export function formAusDing(m) {
  if (m.form === 'spot') return m.b > 3 * m.t ? 'leiste' : 'spot';
  if (m.form === 'sensor') return 'sensor';
  if (m.form === 'stehlampe') return (m.hoehe_m || 1.6) < 0.6 ? 'fluter' : 'steh';
  return { haenge: 'haenge', tv: 'tv', leiste: 'leiste', lautsprecher: 'lautsprecher' }[m.form] || 'anzeige';
}

// geraeteGruppen: the entities that are one physical device (owner 2026-12-21: HA lists the TV as media_player.tv,
// tv_2, wohnzimmer_tv …): the same HA device (Homes' ha_geraet, its twins across integrations one), failing that the
// same kind and name in the same room („Soundbar“ and „Soundbar 2“). Each group's first: the one a thing of the plan is
// (it pulls the others with it), else one with a place, else the shortest id. Returns [[first, …the others]].
export function geraeteGruppen(ds, istDing = () => false, hatPlatz = () => false) {
  const vater = new Map(ds.map((d) => [d.id, d.id])), wurzel = (x) => (vater.get(x) === x ? x : wurzel(vater.get(x)));
  const eins = (a, b) => vater.set(wurzel(a), wurzel(b));
  // a player's name without its room's name („Wohnzimmer Tv“ in the wohnzimmer is its „TV“): HA names each entry of
  // one player alike (TV, TV; Soundbar, Soundbar). Lights and switches only by HA's device: two „Spot“ are two spots
  const name = (d) => {
    if (d.art !== 'lautsprecher') return '';
    const raum = norm(d.raum), n = norm(d.name);
    return raum && n.startsWith(raum) && n.length > raum.length ? n.slice(raum.length) : n;
  };
  const nach = new Map();
  for (const d of ds) {
    for (const k of [d.ha_geraet ? 'g:' + d.ha_geraet : null, name(d) ? `n:${d.art}|${d.raum}|${name(d)}` : null]) {
      if (!k) continue;
      if (nach.has(k)) eins(d.id, nach.get(k)); else nach.set(k, d.id);
    }
  }
  const gruppen = new Map();
  for (const d of ds) { const w = wurzel(d.id); if (!gruppen.has(w)) gruppen.set(w, []); gruppen.get(w).push(d); }
  const rang = (d) => (istDing(d) ? 0 : hatPlatz(d) ? 1 : 2);
  return [...gruppen.values()].map((g) => g.sort((a, b) => rang(a) - rang(b) || a.id.length - b.id.length || a.id.localeCompare(b.id)));
}

// ---- the live state: only what HA says now, never a place or a guess of Homes' ----
// liveVon: of Homes' device d, the fields that change while the house is lived in (those it sends): on, its words, its
// colour, whether it switches, and what a Homes with the grown relay adds (its section A1): how a tap acts (`tippen`),
// a light's brightness and whether it dims, the colours it offers, a blind's height and whether it is set, a sensor's
// value, a vacuum's battery. A field Homes does not send is not there (a Homes of before: the tap toggles, no slider)
const LIVE = ['an', 'zustand', 'farbe', 'schaltbar', 'tippen', 'hell', 'dimmbar', 'farben', 'farbwahl', 'position', 'positionierbar', 'wert', 'akku'];
export function liveVon(d) {
  const z = {};
  for (const k of LIVE) if (d && k in d) z[k] = d[k];
  return z;
}
// farbeCss: a lamp's own colour as HA says it (sRGB), as css; sonst when it says none
export const farbeCss = (z, sonst = null) => (z && z.farbe ? `rgb(${z.farbe.join(',')})` : sonst);
// spielt: a player that plays now
export const spielt = (art, z) => (art === 'tv' || art === 'lautsprecher') && !!(z && z.an);

// ---- the labels ----
// kurz: a label's words, short: the name without its brackets (Homes' „Küchenzeile (unterschränke + …)“), at
// most 24 letters; nothing undefined ever
export function kurz(...teile) {
  const t = teile.filter((x) => x != null && x !== '' && x !== 'undefined').map(String);
  const name = (t[0] || '').replace(/\s*\([^)]*\)?/g, '').trim() || t[0] || '';
  const k = name.length > 24 ? name.slice(0, 23) + '…' : name;
  return [k, ...t.slice(1)].join(' · ');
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
// kurzFormen: a label's words, then shorter ones that still say what it is (owner 2026-12-21: „radikal einfach“, a
// label is never cut): the word that names the thing („Deckenspot Treppe“ → „Deckenspot“, „Unbekanntes Möbel“ →
// „Möbel“), then that word's thing part („Couchtisch“ → „Tisch“); never a word that only says where; the label is the
// first that fits, or none
export function kurzFormen(name, raum = '') {
  const k = kurzName(name, raum), woerter = k.split(/\s+/).filter(Boolean);
  const ding = (w) => TEILE.find((t) => w.toLowerCase().endsWith(t));
  const wort = woerter.length > 1 ? woerter.find((w) => ding(w)) : null, w = wort || k, t = ding(w);
  const teil = t && w.length > t.length + 2 ? w.slice(w.length - t.length).replace(/^./, (c) => c.toUpperCase()) : '';
  return [...new Set([k, wort, teil].filter(Boolean))];
}
const TEILE = ['tisch', 'schrank', 'regal', 'sofa', 'stuhl', 'bank', 'brett', 'ständer', 'kommode', 'teppich', 'lampe', 'leuchte', 'licht',
  'spot', 'leiste', 'speicher', 'kiste', 'korb', 'bett', 'sessel', 'ofen', 'becken', 'heizkörper', 'maschine', 'trockner', 'kühlschrank',
  'spiegel', 'pflanze', 'möbel', 'matte', 'box', 'lautsprecher', 'teil', 'zeile', 'theke', 'insel', 'wanne', 'dusche', 'vorleger', 'tor', 'tür'];
const KOPF = ['licht', 'lampe', 'leuchte', 'wand', 'decke', 'tisch', 'steh', 'lese', 'spot', 'strahler', 'lautsprecher', 'radio', 'box', 'rollo',
  'schalter', 'steckdose', 'fernseh', 'tv', 'soundbar', 'heizung', 'thermostat', 'fenster', 'sensor', 'tuer', 'pendel', 'haenge', 'regal'];

// ---- drawn from above (the top view and the small map) ----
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

// symboleLegen: devices gs as symbols of radius R on a canvas (px: metres → canvas px): {d, x, y, echt (where it is)}
export function symboleLegen(gs, px, R, luft = 3) {
  const lagen = legen(gs.map((d) => px([d.x, d.y])), R, luft);
  return gs.map((d, i) => ({ d, x: lagen[i][0], y: lagen[i][1], echt: px([d.x, d.y]) }));
}

// glimmen: a lamp's light round (x, y) in its colour, fading out
export function glimmen(cx, x, y, r, farbe) {
  const g = cx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, farbe);
  g.addColorStop(1, 'transparent');
  cx.globalAlpha = 0.55;
  cx.fillStyle = g;
  cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI); cx.fill();
  cx.globalAlpha = 1;
}

// symbolMalen: a device's symbol, a round badge of radius R with the kind drawn inside (a bulb, a screen, a speaker, a
// blind's slats …); live (z, liveVon's): a lamp that is on glows and is filled in its colour, a blind shut has its
// slats down, a player that plays is ringed. dpr: the thinnest line; sel: chosen; bearbeiten: placed by hand is marked
export function symbolMalen(cx, d, x, y, R, { tok, dpr = 1, sel = false, z = {}, bearbeiten = false }) {
  const art = symbolArt(d), licht = art === 'licht' && z.an;
  if (licht) glimmen(cx, x, y, R * 2.6, farbeCss(z, tok('--warn')));
  if (sel) { cx.beginPath(); cx.arc(x, y, R + 5 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent-soft'); cx.fill(); }
  cx.beginPath(); cx.arc(x, y, R, 0, 2 * Math.PI);
  cx.fillStyle = sel ? tok('--accent') : licht ? farbeCss(z, tok('--warn')) : tok('--panel'); cx.fill();
  cx.setLineDash(d.ohnePlatz && !sel ? [3 * dpr, 2 * dpr] : []);
  const laut = spielt(art, z);
  cx.lineWidth = (laut ? 3 : 1.5) * dpr; cx.strokeStyle = sel ? tok('--accent') : laut ? tok('--ok') : d.vonHand && bearbeiten ? tok('--warn') : tok('--muted'); cx.stroke();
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
  else if (art === 'schloss') { cx.strokeRect(x - 5 * u, y - 1 * u, 10 * u, 8 * u); cx.beginPath(); cx.arc(x, y - 1 * u, 3.5 * u, Math.PI, 0); cx.stroke(); }
  else { kreis(0, 0, 2, true); cx.beginPath(); cx.arc(x, y, 6 * u, -0.8, 0.8); cx.stroke(); }
}

// symboleMalen: the symbols as symboleLegen laid them; one pushed aside gets a thin line to where it stands. live(id):
// a device's live state; gewaehlt: the chosen one's key
export function symboleMalen(cx, symbole, R, { tok, dpr = 1, live = () => ({}), gewaehlt = null, bearbeiten = false }) {
  for (const { d, x, y, echt } of symbole) {
    if (Math.hypot(x - echt[0], y - echt[1]) > 1) {
      cx.strokeStyle = tok('--muted'); cx.lineWidth = dpr;
      cx.beginPath(); cx.moveTo(...echt); cx.lineTo(x, y); cx.stroke();
      cx.beginPath(); cx.arc(echt[0], echt[1], 2 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--muted'); cx.fill();
    }
    symbolMalen(cx, d, x, y, R, { tok, dpr, sel: d.k != null && d.k === gewaehlt, z: live(d.id), bearbeiten });
  }
}
