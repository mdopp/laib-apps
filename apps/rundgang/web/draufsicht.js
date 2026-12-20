// The top view for admins (owner 2026-12-19: „Admins verschieben Möbel“): „Möbel stellen“ opens the floor seen
// from above, the small map made large, with the furniture where the server placed it. Tap a thing to choose it,
// drag it to move it, turn it at its round handle or with two fingers. Letting go saves at once („Speichert …“,
// then „Gespeichert“ or Homes'/the server's sentence why not); „Zurücksetzen“ gives the thing back to Robert's map
// and the rules; „Fertig“ closes. Only an admin sees the button (the server says `darf_stellen`, from the box's
// login) and only an admin's save is kept (eigen.go). A thing that stands several times (chairs around a table)
// or that nobody named (`Unbekanntes Möbelstück`) is not dragged: its tap says why.
//
//
// „Roberts Karte“ (an admin's layer, owner 2026-12-19) draws the robot's map under the plan, as the server lays it
// (haus.json's tie points or Homes' plan photo, roberts_karte {bild, px_zu_m}), so the fit can be seen. With the
// layer on, „Vorschlag suchen“ asks the server to lay it by itself (GET ausrichten/<floor>, a few seconds: „Sucht …“
// on the button), draws the proposal instead and says how much of Robert's floor lies in the rooms, now and then;
// „Übernehmen“ keeps it (POST ausrichten/<floor>), „Verwerfen“ goes back to the map as it lies.
//
// „Geräte“ (owner 2026-12-20: „man findet nicht immer die Geräte, die man sucht. TV? Lampen überlagern sich“): every
// device of the floor is a round symbol by its kind (lamp, TV/speaker, blind, switch, sensor …), never on top of
// another (a symbol pushed aside keeps a thin line to its place); the button opens a list by room with a search
// (name, room, or a kind word: „TV“ finds the players and soundbars, „Lampe“ the lights, „Ofen“ the stove); a tap
// chooses it on the plan, to drag like a thing (kept in platz.json under its room and its id, eigen.go). „noch ohne
// Platz“: it stands fanned out round its room's middle (dinge.js auffaechern) until someone puts it. Labels: the
// chosen thing's always, the others' only where they fit, cut with „…“ inside their piece, never over another.
//
// It tells what it does: '[rundgang]' lines `draufsicht` {offen}, `stellen` {ding, x, y, w}, `gespeichert`,
// `speicherfehler` {satz}, `zurueckgesetzt`, `geraete` {offen}, `suche` {wort, treffer}, `gefunden` {ding, geraet},
// `ebene` {an, karte}, `vorschlag` {treffer, abdeckung, jetzt} or
// {satz}, `uebernommen` {satz, gut}; window.rundgangDraufsicht for tests.

const ZEIT = 10000; // ms a save waits for its answer
const SUCHZEIT = 45000; // ms the search for a proposal may take
const GRIFF = 0.45; // m beyond a thing's end: its turning handle
const SYMBOL = 13; // css px: a device symbol's radius

const HINWEIS = {
  ausrichten: 'Lege den Grundriss in der Hauskarte auf Roberts Karte, dann stehen die Möbel genauer.',
  neu: 'Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet werden. Tippe „Roberts Karte“ und „Vorschlag suchen“.',
  fehlt: 'Homes hat Roberts Karte dieses Geschosses gerade nicht; die Möbel stehen nach den Regeln.',
  plan: 'Roberts Karte ist da, aber der Hausplan weiß nicht, wo der Grundriss liegt. Sag es dem, der die Box betreut.',
  lesen: 'Roberts Karte ließ sich nicht lesen; die Möbel stehen nach den Regeln.',
};

// the words that find a thing by its kind (the search's „TV“, „Lampe“, „Ofen“); a player is the TV, there is no other
const WOERTER = {
  licht: ['lampe', 'licht', 'leuchte'], lautsprecher: ['tv', 'fernseher', 'fernsehen', 'soundbar', 'lautsprecher', 'musik', 'radio', 'box'],
  rollo: ['rollo', 'rollladen', 'rolladen', 'jalousie'], schalter: ['schalter', 'steckdose'], fenster: ['fenster', 'sensor', 'kontakt'],
  heizung: ['heizung', 'thermostat'], sauger: ['sauger', 'staubsauger', 'roboter'],
  kamin: ['ofen', 'kamin', 'kaminofen', 'feuer'], tv: ['tv', 'fernseher', 'fernsehen', 'bildschirm'], haenge: ['lampe', 'leuchte', 'licht'],
  stehlampe: ['lampe', 'leuchte', 'licht'], sofa: ['sofa', 'couch'], bett: ['bett'], schrank: ['schrank'], regal: ['regal'], tisch: ['tisch'],
};
const ART_WORT = { licht: 'Lampe', lautsprecher: 'Lautsprecher', rollo: 'Rollo', schalter: 'Schalter', fenster: 'Sensor', heizung: 'Heizung', sauger: 'Sauger' };

export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}

// wertung: how well a thing answers the search, lower is better, Infinity none: every word of it names the thing's
// kind („Lampen“ → lampe, „TV“ → a player; 0), starts a word of its name or its room (1) or is inside them (2, the
// „Backofen“ of a cupboard's name comes after the stove)
export function wertung(suche, { name, raumName, art, form }) {
  const ws = norm(suche).split(/[^a-z0-9]+/).filter(Boolean), worte = [...(WOERTER[art] || []), ...(WOERTER[form] || [])];
  const teile = `${norm(name)} ${norm(raumName)}`.split(/[^a-z0-9]+/).filter(Boolean), text = teile.join(' ');
  return ws.reduce((schlecht, w) => Math.max(schlecht, worte.some((k) => k.startsWith(w) || (w.length > 3 && w.startsWith(k))) ? 0
    : teile.some((t) => t.startsWith(w)) ? 1 : text.includes(w) ? 2 : Infinity), 0);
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
const KOPF = ['licht', 'lampe', 'leuchte', 'wand', 'decke', 'tisch', 'steh', 'lese', 'spot', 'strahler', 'lautsprecher', 'radio', 'box', 'rollo',
  'schalter', 'steckdose', 'fernseh', 'tv', 'soundbar', 'heizung', 'thermostat', 'fenster', 'sensor', 'tuer', 'pendel', 'haenge', 'regal']

// passend: text cut with „…“ to fit breite pixels (messen: a text's width); '' when not even three letters fit
export function passend(text, breite, messen) {
  if (messen(text) <= breite) return text;
  for (let n = text.length - 1; n >= 3; n--) { const t = text.slice(0, n).trimEnd() + '…'; if (messen(t) <= breite) return t; }
  return '';
}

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

// symbolArt: which symbol a device wears
export function symbolArt(d) {
  if (d.art === 'lautsprecher') return d.form === 'tv' || /tv|fernseh|soundbar|beam/i.test(`${d.name} ${d.moebel || ''}`) ? 'tv' : 'lautsprecher';
  return { licht: 'licht', rollo: 'rollo', schalter: 'schalter', heizung: 'heizung', sauger: 'sauger' }[d.art] || 'sensor';
}

export function draufsichtStarten({ haus, ich, dinge, erzaehle, innen }) {
  const knopf = document.getElementById('stellen'), feld = document.getElementById('draufsicht');
  const leinwand = feld.querySelector('canvas'), cx = leinwand.getContext('2d');
  const status = feld.querySelector('[role=status]'), titel = feld.querySelector('h2'), hinweis = feld.querySelector('[data-hinweis]');
  const zurueck = feld.querySelector('[data-zurueck]'), fertig = feld.querySelector('[data-fertig]');
  const ebeneKnopf = feld.querySelector('[data-ebene]'), suchen = feld.querySelector('[data-suchen]');
  const uebernehmen = feld.querySelector('[data-uebernehmen]'), verwerfen = feld.querySelector('[data-verwerfen]');
  const geraeteKnopf = feld.querySelector('[data-geraete]'), geraeteFeld = feld.querySelector('[data-geraete-feld]');
  const sucheEl = feld.querySelector('[data-suche]'), listeEl = feld.querySelector('[data-geraete-liste]');
  let geraeteAn = false, symbole = [], etiketten = []; // the list open; the symbols and labels as last drawn (screen px)
  let ebene = false, vorschlag = null; // the layer on; the server's proposal {px_zu_m, vorschlag, karte_bild, …}
  const bilder = new Map(); // address → a loaded picture
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  let gewaehlt = null, lokal = new Map(), speichert = false, offen = false;
  const zeiger = new Map(); // pointerId → {x, y}
  let zug = null; // {art: 'ziehen'|'drehen'|'zwei', …}

  const schluessel = (m) => m.k || `${m.etage}/${m.raum}/${m.name}`;
  const liste = () => dinge.liste.filter((m) => m.etage === ich.e.id).map((m) => ({ ...m, ...(lokal.get(schluessel(m)) || {}) }));
  // the floor's devices, each as a thing of the top view (key g:<id>, dragged like one, saved under its id)
  const geraete = () => (dinge.geraeteListe || []).filter((d) => d.etage === ich.e.id)
    .map((d) => ({ ...d, geraet: true, ding: d.id, ziehbar: !d.amDing, k: 'g:' + d.id, w: 0, ...(lokal.get('g:' + d.id) || {}) }));
  const sage = (text, art = '') => { status.textContent = text; status.dataset.art = art; };

  // ---- the picture: metres ↔ the canvas ----
  let mass = null;
  function rahmen() {
    const r = leinwand.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    leinwand.width = Math.round(r.width * dpr); leinwand.height = Math.round(r.height * dpr);
    const pts = [...ich.e.raeume.flatMap((x) => x.umriss), ...ich.e.waende.flatMap((w) => [w.a, w.b])];
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
    const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
    const rand = 16 * dpr, s = Math.min((leinwand.width - 2 * rand) / (x1 - x0), (leinwand.height - 2 * rand) / (y1 - y0));
    const ox = (leinwand.width - (x1 - x0) * s) / 2, oy = (leinwand.height - (y1 - y0) * s) / 2;
    mass = { s, dpr, rect: r, x0, y0, ox, oy,
      px: ([x, y]) => [ox + (x - x0) * s, leinwand.height - oy - (y - y0) * s],
      m: (sx, sy) => [x0 + ((sx - r.left) * dpr - ox) / s, y0 + (leinwand.height - oy - (sy - r.top) * dpr) / s] };
  }
  const ecken = (m) => {
    if (m.umriss && !lokal.has(schluessel(m))) return m.umriss;
    const u = [Math.cos(m.w), Math.sin(m.w)], n = [-u[1], u[0]];
    if (m.umriss) { // an L moved: its outline turned and moved with it
      const o = dinge.liste.find((x) => schluessel(x) === schluessel(m)), dw = m.w - o.w, c = Math.cos(dw), sn = Math.sin(dw);
      return o.umriss.map(([x, y]) => { const dx = x - o.x, dy = y - o.y; return [m.x + c * dx - sn * dy, m.y + sn * dx + c * dy]; });
    }
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [m.x + (a * u[0] * m.b) / 2 + (b * n[0] * m.t) / 2, m.y + (a * u[1] * m.b) / 2 + (b * n[1] * m.t) / 2]);
  };
  const griff = (m) => [m.x + Math.cos(m.w) * (m.b / 2 + GRIFF), m.y + Math.sin(m.w) * (m.b / 2 + GRIFF)];

  function zeichnen() {
    if (!offen) return;
    rahmen();
    const { px, s, dpr } = mass;
    const pfad = (poly) => { cx.beginPath(); poly.forEach((p, i) => (i ? cx.lineTo(...px(p)) : cx.moveTo(...px(p)))); cx.closePath(); };
    cx.clearRect(0, 0, leinwand.width, leinwand.height);
    const unter = ebene && roberts();
    if (unter) karteMalen(unter);
    cx.globalAlpha = unter ? 0.45 : 1; // the plan over Robert's map, so both are seen
    for (const r of ich.e.raeume) { pfad(r.umriss); cx.fillStyle = r.begehbar ? tok('--line') : tok('--edge'); cx.fill(); }
    cx.globalAlpha = 1;
    for (const t of ich.e.treppen) { pfad(t.umriss); cx.fillStyle = tok('--warn-soft'); cx.fill(); }
    cx.strokeStyle = tok('--muted');
    for (const w of ich.e.waende) {
      for (const st of w.stuecke) {
        if (!st.fest || st.glas) continue;
        cx.lineWidth = Math.max(1.5 * dpr, w.d * s);
        cx.beginPath();
        cx.moveTo(...px([w.a[0] + w.u[0] * st.s0, w.a[1] + w.u[1] * st.s0]));
        cx.lineTo(...px([w.a[0] + w.u[0] * st.s1, w.a[1] + w.u[1] * st.s1]));
        cx.stroke();
      }
    }
    const ms = liste().sort((a, b) => b.b * b.t - a.b * a.t); // the small ones on top
    for (const m of ms) {
      const sel = gewaehlt && schluessel(m) === gewaehlt;
      if (m.form === 'sensor') { // a sensor: a dot
        const [x, y] = px([m.x, m.y]);
        cx.beginPath(); cx.arc(x, y, 4 * dpr, 0, 2 * Math.PI); cx.fillStyle = sel ? tok('--accent') : tok('--muted'); cx.fill();
        continue;
      }
      if (m.form === 'spot' && m.b <= 3 * m.t) { // a spot in the ceiling: a small ring, not a box
        const [x, y] = px([m.x, m.y]);
        cx.beginPath(); cx.arc(x, y, Math.max(4 * dpr, (m.b / 2) * s), 0, 2 * Math.PI);
        cx.lineWidth = (sel ? 3 : 1.5) * dpr; cx.strokeStyle = sel ? tok('--accent') : tok('--muted'); cx.stroke();
        continue;
      }
      pfad(ecken(m));
      cx.fillStyle = sel ? tok('--accent-soft') : m.ziehbar ? tok('--panel') : tok('--line');
      cx.fill();
      cx.lineWidth = (sel ? 3 : 1) * dpr;
      cx.setLineDash(m.ziehbar ? [] : [4 * dpr, 3 * dpr]);
      cx.strokeStyle = sel ? tok('--accent') : m.vonHand ? tok('--warn') : tok('--muted');
      cx.stroke();
      cx.setLineDash([]);
      if (sel && m.ziehbar) {
        const [gx, gy] = px(griff(m)), [x, y] = px([m.x, m.y]);
        cx.strokeStyle = tok('--accent'); cx.lineWidth = 2 * dpr;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(gx, gy); cx.stroke();
        cx.beginPath(); cx.arc(gx, gy, 11 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent'); cx.fill();
      }
    }
    // the devices: one symbol each, the chosen one first so it stays where it is; none on another
    const R = SYMBOL * dpr, gs = geraete().sort((a, b) => (b.k === gewaehlt) - (a.k === gewaehlt));
    const lagen = legen(gs.map((d) => px([d.x, d.y])), R);
    symbole = gs.map((d, i) => ({ d, x: lagen[i][0], y: lagen[i][1], echt: px([d.x, d.y]) }));
    for (const { d, x, y, echt } of symbole) {
      if (Math.hypot(x - echt[0], y - echt[1]) > 1) { // pushed aside: a thin line to where it stands
        cx.strokeStyle = tok('--muted'); cx.lineWidth = dpr;
        cx.beginPath(); cx.moveTo(...echt); cx.lineTo(x, y); cx.stroke();
        cx.beginPath(); cx.arc(echt[0], echt[1], 2 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--muted'); cx.fill();
      }
      symbolMalen(d, x, y, R, d.k === gewaehlt);
    }
    etikettenMalen(ms);
  }

  // a device's symbol: a round badge, the kind drawn inside (a bulb, a screen, a speaker, a blind's slats …)
  function symbolMalen(d, x, y, R, sel) {
    const { dpr } = mass, ink = sel ? tok('--accent-ink') : tok('--ink'), u = R / 13;
    if (sel) { cx.beginPath(); cx.arc(x, y, R + 5 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent-soft'); cx.fill(); }
    cx.beginPath(); cx.arc(x, y, R, 0, 2 * Math.PI);
    cx.fillStyle = sel ? tok('--accent') : tok('--panel'); cx.fill();
    cx.setLineDash(d.ohnePlatz && !sel ? [3 * dpr, 2 * dpr] : []);
    cx.lineWidth = 1.5 * dpr; cx.strokeStyle = sel ? tok('--accent') : d.vonHand ? tok('--warn') : tok('--muted'); cx.stroke();
    cx.setLineDash([]);
    cx.strokeStyle = cx.fillStyle = ink; cx.lineWidth = 1.6 * u;
    const linie = (...p) => { cx.beginPath(); cx.moveTo(x + p[0] * u, y + p[1] * u); for (let i = 2; i < p.length; i += 2) cx.lineTo(x + p[i] * u, y + p[i + 1] * u); cx.stroke(); };
    const kreis = (a, b, r, voll) => { cx.beginPath(); cx.arc(x + a * u, y + b * u, r * u, 0, 2 * Math.PI); voll ? cx.fill() : cx.stroke(); };
    const art = symbolArt(d);
    if (art === 'licht') { kreis(0, -2, 5, false); linie(-2.5, 4, 2.5, 4); linie(-2, 6.5, 2, 6.5); }
    else if (art === 'tv') { cx.strokeRect(x - 7 * u, y - 5 * u, 14 * u, 9 * u); linie(-3, 7, 3, 7); }
    else if (art === 'lautsprecher') { cx.strokeRect(x - 5 * u, y - 7 * u, 10 * u, 14 * u); kreis(0, 2, 2.5, false); kreis(0, -4, 1, true); }
    else if (art === 'rollo') { cx.strokeRect(x - 6 * u, y - 6 * u, 12 * u, 12 * u); linie(-6, -2, 6, -2); linie(-6, 2, 6, 2); }
    else if (art === 'schalter') { cx.strokeRect(x - 4 * u, y - 7 * u, 8 * u, 14 * u); kreis(0, -3, 2, true); }
    else if (art === 'heizung') { for (const a of [-5, -1.7, 1.7, 5]) linie(a, -6, a, 6); }
    else if (art === 'sauger') { kreis(0, 0, 6, false); kreis(0, -2, 1.5, true); }
    else { kreis(0, 0, 2, true); cx.beginPath(); cx.arc(x, y, 6 * u, -0.8, 0.8); cx.stroke(); }
  }

  // the labels: the chosen thing's always (on a pill), then the furniture's inside its piece and the devices' under
  // their symbol, each only where it overlaps neither another label nor a symbol; cut with „…“ to fit
  function etikettenMalen(ms) {
    const { px, dpr } = mass, h = 13 * dpr, frei = [];
    cx.font = `${12 * dpr}px ${tok('--font') || 'sans-serif'}`;
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const messen = (t) => cx.measureText(t).width;
    const kollidiert = (b, eigen) => frei.some((q) => b.x0 < q.x1 && q.x0 < b.x1 && b.y0 < q.y1 && q.y0 < b.y1)
      || symbole.some((s) => s !== eigen && b.x0 < s.x + mass.dpr * SYMBOL && s.x - mass.dpr * SYMBOL < b.x1 && b.y0 < s.y + mass.dpr * SYMBOL && s.y - mass.dpr * SYMBOL < b.y1);
    const box = (x, y, w) => ({ x0: x - w / 2 - 2 * dpr, x1: x + w / 2 + 2 * dpr, y0: y - h / 2, y1: y + h / 2 });
    const kandidaten = [];
    const sym = symbole.find((q) => q.d.k === gewaehlt), mg = !sym && gewaehlt && ms.find((m) => schluessel(m) === gewaehlt);
    if (sym) kandidaten.push({ text: kurzName(sym.d.name), x: sym.x, y: sym.y + mass.dpr * SYMBOL + h / 2 + 3 * dpr, breite: 220 * dpr, sel: true, eigen: sym });
    if (mg) { const [x, y] = px([mg.x, mg.y]); kandidaten.push({ text: kurzName(mg.name), x, y, breite: 220 * dpr, sel: true }); }
    // a piece too small for its word: under it, last, only where no other piece, label or symbol is, inside the picture
    const draussen = [], stuecke = ms.map((m) => { const xs = ecken(m).map((p) => px(p)); return { m, x0: Math.min(...xs.map((p) => p[0])),
      x1: Math.max(...xs.map((p) => p[0])), y0: Math.min(...xs.map((p) => p[1])), y1: Math.max(...xs.map((p) => p[1])) }; });
    for (const m of ms) { // the big ones first (ms is by size, biggest first)
      if (m === mg || !m.name) continue;
      const xs = ecken(m).map((p) => px(p)), w = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0]));
      const hh = Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1]));
      const [x, y] = px([m.x, m.y]), rand = Math.max(0, (hh - h) / 2 - 2 * dpr);
      if (hh < h || !passend(kurzName(m.name), w - 4 * dpr, messen)) {
        draussen.push({ text: kurzName(m.name), x, y: Math.max(...xs.map((p) => p[1])) + h / 2 + 2 * dpr, breite: 110 * dpr, meiden: m,
          orte: [0, -(hh + h + 4 * dpr)] }); // under it, else over it
        continue;
      }
      // its middle, else its upper or lower part (a lamp's symbol may sit on a table's middle)
      kandidaten.push({ text: kurzName(m.name), x, y, breite: w - 4 * dpr, orte: [0, -rand, rand] });
    }
    for (const s of symbole) if (s !== sym) kandidaten.push({ text: kurzName(s.d.name, s.d.raumName), x: s.x, y: s.y + mass.dpr * SYMBOL + h / 2 + 2 * dpr, breite: 90 * dpr, eigen: s });
    kandidaten.push(...draussen);
    etiketten = [];
    for (const k of kandidaten) {
      const t = passend(k.text, k.breite, messen);
      if (!t) continue;
      const ok = (b) => !kollidiert(b, k.eigen) && b.x0 >= 0 && b.x1 <= leinwand.width && b.y0 >= 0 && b.y1 <= leinwand.height
        && (!k.meiden || !stuecke.some((q) => q.m !== k.meiden && b.x0 < q.x1 && q.x0 < b.x1 && b.y0 < q.y1 && q.y0 < b.y1));
      const y = (k.orte || [0]).map((d) => k.y + d).find((yy) => k.sel || ok(box(k.x, yy, messen(t))));
      if (y == null) continue;
      k.y = y;
      const b = box(k.x, k.y, messen(t));
      frei.push(b);
      if (k.sel) { cx.fillStyle = tok('--panel'); cx.fillRect(b.x0 - 3 * dpr, b.y0 - 2 * dpr, b.x1 - b.x0 + 6 * dpr, b.y1 - b.y0 + 4 * dpr); }
      cx.fillStyle = tok('--ink');
      cx.fillText(t, k.x, k.y);
      etiketten.push({ text: t, x0: b.x0 / dpr, x1: b.x1 / dpr, y0: b.y0 / dpr, y1: b.y1 / dpr, gewaehlt: !!k.sel });
    }
    cx.textBaseline = 'alphabetic';
  }

  // ---- Robert's map under the plan ----
  // the layer's picture and pixels → metres: the proposal's while there is one, else the map as the server lays it
  function roberts() {
    const k = vorschlag ? { bild: vorschlag.karte_bild, px_zu_m: vorschlag.px_zu_m } : (dinge.robertsKarte || {})[ich.e.id];
    if (!k || !k.bild) return null;
    let b = bilder.get(k.bild);
    if (!b) { b = new Image(); b.onload = zeichnen; b.src = k.bild; bilder.set(k.bild, b); }
    return b.complete && b.naturalWidth ? { b, a: k.px_zu_m } : null;
  }
  function karteMalen({ b, a }) {
    // canvas = m → screen (px) after pixels → metres (a): x' = s(a0 u + a1 v + a2 - x0) + ox, y' = H - oy - s(a3 u + a4 v + a5 - y0)
    const { s, x0, y0, ox, oy } = mass, H = leinwand.height;
    cx.save();
    cx.imageSmoothingEnabled = false;
    cx.setTransform(s * a[0], -s * a[3], s * a[1], -s * a[4], s * (a[2] - x0) + ox, H - oy - s * (a[5] - y0));
    cx.drawImage(b, 0, 0);
    cx.restore();
  }
  function ebeneZeigen() {
    ebeneKnopf.setAttribute('aria-pressed', String(ebene));
    suchen.hidden = !ebene;
    uebernehmen.hidden = verwerfen.hidden = !(ebene && vorschlag);
    zeichnen();
  }
  ebeneKnopf.addEventListener('click', () => {
    ebene = !ebene;
    if (!ebene) vorschlag = null;
    const da = !!(dinge.robertsKarte || {})[ich.e.id];
    erzaehle('ebene', { an: ebene, karte: da, etage: ich.e.id });
    if (ebene && !da) sage('Auf diesem Geschoss liegt Roberts Karte noch nicht – „Vorschlag suchen“ legt sie hin.');
    ebeneZeigen();
  });
  const prozent = (x) => `${Math.round(x * 100)} %`;
  async function fragen(knopf, laeuft, zeit, url, init) { // a button's request: „… läuft“ on it, an honest end
    knopf.disabled = true; knopf.setAttribute('aria-busy', 'true');
    const alt = knopf.textContent;
    knopf.textContent = laeuft;
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), zeit);
    let j = {}, ok = false;
    try {
      const r = await fetch(url, { ...init, signal: ab.signal });
      j = await r.json().catch(() => ({}));
      ok = r.ok;
      if (!ok) j.satz = j.satz || 'Das hat nicht geklappt.';
    } catch (err) {
      j = { satz: ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.' };
    }
    clearTimeout(uhr);
    knopf.disabled = false; knopf.removeAttribute('aria-busy'); knopf.textContent = alt;
    return { ok, j };
  }
  suchen.addEventListener('click', async () => {
    sage('Sucht, wie Roberts Karte am besten auf das Geschoss passt …', 'laeuft');
    const { ok, j } = await fragen(suchen, 'Sucht …', SUCHZEIT, `ausrichten/${encodeURIComponent(ich.e.id)}`, {});
    if (!ok) { sage(j.satz, 'fehler'); erzaehle('vorschlag', { satz: j.satz }); return; }
    vorschlag = j;
    const v = j.vorschlag, jetzt = j.jetzt ? ` (so wie sie jetzt liegt: ${prozent(j.jetzt.treffer)})` : '';
    sage(`Vorschlag: ${prozent(v.treffer)} von Roberts Boden liegen in den Räumen${jetzt}, ${prozent(v.abdeckung)} der Räume hat er befahren. Passt es, tippe „Übernehmen“.`, 'fertig');
    erzaehle('vorschlag', { treffer: v.treffer, abdeckung: v.abdeckung, jetzt: j.jetzt ? j.jetzt.treffer : null, ms: j.ms });
    ebeneZeigen();
  });
  verwerfen.addEventListener('click', () => { vorschlag = null; sage('Verworfen: Roberts Karte liegt wie vorher.'); ebeneZeigen(); });
  uebernehmen.addEventListener('click', async () => {
    if (!vorschlag) return;
    sage('Übernimmt …', 'laeuft');
    const { ok, j } = await fragen(uebernehmen, 'Übernimmt …', ZEIT, `ausrichten/${encodeURIComponent(ich.e.id)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vorschlag: vorschlag.vorschlag }) });
    erzaehle('uebernommen', { gut: ok, satz: j.satz });
    if (ok) { vorschlag = null; await dinge.holen(); } // the server lays the map anew: the furniture follows
    sage(j.satz || 'Übernommen.', ok ? 'fertig' : 'fehler');
    ebeneZeigen();
  });

  // ---- choosing, dragging, turning ----
  const alles = () => [...liste(), ...geraete()];
  const symbolBei = (sx, sy) => { // a device's symbol under the finger (a little bigger than drawn: a thumb)
    const x = (sx - mass.rect.left) * mass.dpr, y = (sy - mass.rect.top) * mass.dpr;
    const s = symbole.filter((q) => Math.hypot(q.x - x, q.y - y) < (SYMBOL + 4) * mass.dpr).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    const d = s && geraete().find((x) => x.k === s.d.k);
    const ding = d && d.amDing && liste().find((m) => m.name === d.moebel && m.mitGeraet === d.id && m.ziehbar);
    return ding || d || null;
  };
  const getroffen = (p) => liste().filter((m) => innen(p, ecken(m))).sort((a, b) => a.b * a.t - b.b * b.t)[0] || null;
  const amGriff = (sx, sy) => {
    const m = gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (!m || !m.ziehbar) return null;
    const [gx, gy] = mass.px(griff(m)), r = mass.rect;
    return Math.hypot((sx - r.left) * mass.dpr - gx, (sy - r.top) * mass.dpr - gy) < 24 * mass.dpr ? m : null;
  };
  function waehle(m) {
    gewaehlt = m ? schluessel(m) : null;
    zurueck.hidden = !(m && m.vonHand);
    if (!m) sage('Tippe ein Möbel oder Gerät an – „Geräte“ sucht eines.');
    else if (m.geraet && m.amDing) sage(`${m.name} (${m.raumName}) ist im Plan „${m.moebel}“ – es steht, wo das steht.`);
    else if (m.geraet) sage(`${m.name} (${m.raumName})${m.ohnePlatz ? ', noch ohne Platz' : m.fenster ? ', am Fenster' : ''}: ziehen zum Verschieben.`);
    else if (!m.ziehbar) sage(m.art === 'unbekannt' ? 'Das ist, wo Robert nicht hinkommt – niemand hat es benannt; es lässt sich nicht verschieben.' : `${m.name} steht mehrmals da und lässt sich hier nicht einzeln verschieben.`);
    else sage(`${m.name}: ziehen zum Verschieben, am runden Griff drehen.`);
    zeichnen();
  }
  const winkel = () => { const [a, b] = [...zeiger.values()]; return Math.atan2(-(b.y - a.y), b.x - a.x); };
  leinwand.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    leinwand.setPointerCapture(e.pointerId);
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (speichert) return;
    const m = gewaehlt && alles().find((x) => schluessel(x) === gewaehlt);
    if (zeiger.size === 2 && m && m.ziehbar) { zug = { art: 'zwei', m, w0: m.w, a0: winkel() }; return; }
    const g = amGriff(e.clientX, e.clientY);
    if (g) { zug = { art: 'drehen', m: g }; return; }
    const t = symbolBei(e.clientX, e.clientY) || getroffen(mass.m(e.clientX, e.clientY));
    if (!t || (gewaehlt && schluessel(t) !== gewaehlt) || !gewaehlt) waehle(t);
    if (t && t.ziehbar) { const [x, y] = mass.m(e.clientX, e.clientY); zug = { art: 'ziehen', m: t, dx: t.x - x, dy: t.y - y, weg: 0 }; }
  });
  leinwand.addEventListener('pointermove', (e) => {
    if (!zeiger.has(e.pointerId)) return;
    zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!zug) return;
    const k = schluessel(zug.m), alt = lokal.get(k) || { x: zug.m.x, y: zug.m.y, w: zug.m.w };
    if (zug.art === 'ziehen') {
      const [x, y] = mass.m(e.clientX, e.clientY);
      zug.weg += Math.hypot(x + zug.dx - alt.x, y + zug.dy - alt.y);
      lokal.set(k, { ...alt, x: x + zug.dx, y: y + zug.dy });
    } else if (zug.art === 'drehen') {
      const [x, y] = mass.m(e.clientX, e.clientY);
      lokal.set(k, { ...alt, w: Math.atan2(y - alt.y, x - alt.x) });
      zug.weg = 1;
    } else if (zug.art === 'zwei' && zeiger.size === 2) {
      lokal.set(k, { ...alt, w: zug.w0 + winkel() - zug.a0 });
      zug.weg = 1;
    }
    zeichnen();
  });
  const los = (e) => {
    zeiger.delete(e.pointerId);
    if (zeiger.size || !zug) return;
    const z = zug;
    zug = null;
    if (z.weg > 0.01 && lokal.has(schluessel(z.m))) speichern(z.m, lokal.get(schluessel(z.m)));
  };
  leinwand.addEventListener('pointerup', los);
  leinwand.addEventListener('pointercancel', los);

  // ---- saving ----
  async function senden(m, koerper, laeuft, ok) {
    speichert = true;
    fertig.disabled = zurueck.disabled = true;
    feld.setAttribute('aria-busy', 'true');
    sage(laeuft, 'laeuft');
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), ZEIT);
    let satz, gut = false;
    try {
      const r = await fetch('platz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ab.signal,
        body: JSON.stringify({ etage: m.etage, raum: m.raum, ding: m.ding || m.name, ...koerper }) });
      const j = await r.json().catch(() => ({}));
      gut = r.ok;
      satz = j.satz || (r.ok ? ok : 'Das hat nicht geklappt.');
    } catch (err) {
      satz = ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.';
    }
    clearTimeout(uhr);
    if (gut) await dinge.holen(); // the server places it now: the walk shows it there too
    lokal.delete(schluessel(m));
    speichert = false;
    fertig.disabled = zurueck.disabled = false;
    feld.removeAttribute('aria-busy');
    sage(satz, gut ? 'fertig' : 'fehler');
    erzaehle(gut ? (koerper.zuruecksetzen ? 'zurueckgesetzt' : 'gespeichert') : 'speicherfehler', { ding: m.name, satz });
    const neu = alles().find((x) => schluessel(x) === schluessel(m));
    zurueck.hidden = !(neu && neu.vonHand);
    zeichnen();
  }
  function speichern(m, p) {
    erzaehle('stellen', { ding: m.name, x: +p.x.toFixed(2), y: +p.y.toFixed(2), w: +p.w.toFixed(3) });
    // its size and outline as it is now: an L from Robert's map stays an L where it is put
    const u = m.umriss ? ecken({ ...m, ...p }).map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]) : undefined;
    return senden(m, { x: p.x, y: p.y, w: p.w, b: m.b, t: m.t, umriss: u }, 'Speichert …', 'Gespeichert');
  }
  zurueck.addEventListener('click', () => {
    const m = gewaehlt && alles().find((x) => schluessel(x) === gewaehlt);
    if (m && !speichert) senden(m, { zuruecksetzen: true }, 'Setzt zurück …', 'Zurückgesetzt');
  });

  // ---- the devices' list: by room, searched by name, room or kind ----
  function listeZeigen() {
    const wort = sucheEl.value.trim(), gs = geraete();
    // without a search the devices; with one also the furniture it finds (the stove, the TV on its box)
    const ids = new Set(gs.map((d) => d.id)); // a thing that is a device is found as the device
    const treffer = [...gs, ...(wort ? liste().filter((m) => m.name && !ids.has(m.mitGeraet)) : [])]
      .map((x) => ({ x, w: wort ? wertung(wort, x) : 0 })).filter((t) => t.w < Infinity)
      .sort((a, b) => a.w - b.w || a.x.name.localeCompare(b.x.name, 'de')).map((t) => t.x);
    // without a search by room; with one the best first, each saying its room
    const raeume = new Map(wort ? [['', treffer]] : []);
    if (!wort) for (const x of treffer) { const r = x.raumName || x.raum; if (!raeume.has(r)) raeume.set(r, []); raeume.get(r).push(x); }
    listeEl.replaceChildren();
    const ohne = gs.filter((d) => d.ohnePlatz).length, kopf = document.createElement('p');
    kopf.textContent = wort ? (treffer.length ? `${treffer.length} gefunden` : `Nichts gefunden für „${wort}“.`)
      : `${gs.length} Geräte${ohne ? `, ${ohne} noch ohne Platz` : ''}`;
    listeEl.append(kopf);
    for (const [r, xs] of [...raeume].sort((a, b) => a[0].localeCompare(b[0], 'de'))) {
      if (r) { const h = document.createElement('h3'); h.textContent = r; listeEl.append(h); }
      for (const x of wort ? xs : xs.sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
        const b = document.createElement('button'), klein = document.createElement('small');
        b.type = 'button';
        b.dataset.ding = schluessel(x);
        b.textContent = x.name;
        klein.textContent = [wort ? x.raumName || x.raum : '', x.geraet ? (symbolArt(x) === 'tv' ? 'TV' : ART_WORT[x.art] || 'Gerät') : 'Möbel', x.ohnePlatz ? 'noch ohne Platz' : ''].filter(Boolean).join(' · ');
        b.append(klein);
        if (schluessel(x) === gewaehlt) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', () => {
          erzaehle('gefunden', { ding: x.name, geraet: x.geraet ? x.id : null, suche: wort });
          geraeteOeffnen(false);
          waehle(x);
        });
        listeEl.append(b);
      }
    }
    return treffer.length;
  }
  function geraeteOeffnen(auf) {
    geraeteAn = auf;
    geraeteFeld.hidden = !auf;
    geraeteKnopf.setAttribute('aria-pressed', String(auf));
    if (auf) listeZeigen();
    erzaehle('geraete', { offen: auf, etage: ich.e.id });
    zeichnen();
  }
  geraeteKnopf.addEventListener('click', () => geraeteOeffnen(!geraeteAn));
  let suchUhr = null;
  sucheEl.addEventListener('input', () => {
    const n = listeZeigen();
    clearTimeout(suchUhr);
    suchUhr = setTimeout(() => erzaehle('suche', { wort: sucheEl.value.trim(), treffer: n }), 400);
  });

  // ---- open and close ----
  function oeffnen(auf) {
    offen = auf;
    feld.hidden = !auf;
    knopf.setAttribute('aria-pressed', String(auf));
    erzaehle('draufsicht', { offen: auf, etage: ich.e.id });
    vorschlag = null;
    if (geraeteAn) geraeteOeffnen(false);
    ebeneZeigen();
    if (!auf) return;
    titel.textContent = `Möbel stellen · ${ich.e.name}`;
    const hier = dinge.liste.filter((m) => m.etage === ich.e.id); // a floor the plan furnishes needs no map
    const g = hier.length && hier.every((m) => m.einrichtung) ? '' : dinge.kartenGrund[ich.e.id];
    hinweis.textContent = HINWEIS[g] || '';
    hinweis.hidden = !HINWEIS[g];
    waehle(null);
  }
  knopf.addEventListener('click', () => oeffnen(!offen));
  fertig.addEventListener('click', () => { if (!speichert) oeffnen(false); });
  window.addEventListener('resize', zeichnen);
  setInterval(() => { // the button follows what the server says; an open view follows the newest places
    knopf.hidden = !dinge.darfStellen;
    if (offen && !dinge.darfStellen) oeffnen(false);
    if (offen && !zug && !speichert) zeichnen();
  }, 500);

  window.rundgangDraufsicht = {
    get offen() { return offen; },
    get liste() { return liste(); },
    get geraete() { return geraete(); },
    // the devices' symbols and the labels as drawn, in css px of the canvas (a test: none overlaps another)
    get symbole() { return symbole.map((q) => ({ id: q.d.id, name: q.d.name, x: q.x / mass.dpr, y: q.y / mass.dpr, r: SYMBOL })); },
    get etiketten() { return etiketten; },
    // where a device's symbol is on the screen
    symbol(id) {
      const q = symbole.find((x) => x.d.id === id);
      return q && { x: mass.rect.left + q.x / mass.dpr, y: mass.rect.top + q.y / mass.dpr };
    },
    get gewaehlt() { return gewaehlt; },
    get status() { return status.textContent; },
    get ebene() { return ebene; },
    get vorschlag() { return vorschlag; },
    // the canvas' colour where the floor's metre point p is drawn (for a test: Robert's map under the plan or not)
    farbeBei(p) {
      const [x, y] = mass.px(p), d = cx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return [d[0], d[1], d[2]];
    },
    // where a thing (a point on it, by its middle) and its handle are on the screen (for a test's finger)
    bildschirm(name) {
      const m = liste().find((x) => x.name === name);
      if (!m || !mass) return null;
      const an = (p) => { const [x, y] = mass.px(p); return { x: mass.rect.left + x / mass.dpr, y: mass.rect.top + y / mass.dpr }; };
      // a point on the thing nearest its middle (an L's middle is in its empty corner)
      const poly = ecken(m), xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
      let fassen = [m.x, m.y], d = Infinity;
      for (let i = 0; i <= 12; i++) {
        for (let j = 0; j <= 12; j++) {
          const p = [Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 12, Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 12];
          const dd = Math.hypot(p[0] - m.x, p[1] - m.y);
          if (innen(p, poly) && dd < d) { d = dd; fassen = p; }
        }
      }
      return { mitte: an(fassen), griff: an(griff(m)), mPx: mass.s / mass.dpr };
    },
  };
  return { zeichnen };
}
