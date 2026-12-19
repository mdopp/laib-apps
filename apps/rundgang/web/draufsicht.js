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
// It tells what it does: '[rundgang]' lines `draufsicht` {offen}, `stellen` {ding, x, y, w}, `gespeichert`,
// `speicherfehler` {satz}, `zurueckgesetzt`, `ebene` {an, karte}, `vorschlag` {treffer, abdeckung, jetzt} or
// {satz}, `uebernommen` {satz, gut}; window.rundgangDraufsicht for tests.

const ZEIT = 10000; // ms a save waits for its answer
const SUCHZEIT = 45000; // ms the search for a proposal may take
const GRIFF = 0.45; // m beyond a thing's end: its turning handle

const HINWEIS = {
  ausrichten: 'Lege den Grundriss in der Hauskarte auf Roberts Karte, dann stehen die Möbel genauer.',
  neu: 'Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet werden. Tippe „Roberts Karte“ und „Vorschlag suchen“.',
  fehlt: 'Homes hat Roberts Karte dieses Geschosses gerade nicht; die Möbel stehen nach den Regeln.',
  plan: 'Roberts Karte ist da, aber der Hausplan weiß nicht, wo der Grundriss liegt. Sag es dem, der die Box betreut.',
  lesen: 'Roberts Karte ließ sich nicht lesen; die Möbel stehen nach den Regeln.',
};

export function draufsichtStarten({ haus, ich, dinge, erzaehle, innen }) {
  const knopf = document.getElementById('stellen'), feld = document.getElementById('draufsicht');
  const leinwand = feld.querySelector('canvas'), cx = leinwand.getContext('2d');
  const status = feld.querySelector('[role=status]'), titel = feld.querySelector('h2'), hinweis = feld.querySelector('[data-hinweis]');
  const zurueck = feld.querySelector('[data-zurueck]'), fertig = feld.querySelector('[data-fertig]');
  const ebeneKnopf = feld.querySelector('[data-ebene]'), suchen = feld.querySelector('[data-suchen]');
  const uebernehmen = feld.querySelector('[data-uebernehmen]'), verwerfen = feld.querySelector('[data-verwerfen]');
  let ebene = false, vorschlag = null; // the layer on; the server's proposal {px_zu_m, vorschlag, karte_bild, …}
  const bilder = new Map(); // address → a loaded picture
  const ui = getComputedStyle(document.documentElement), tok = (n) => ui.getPropertyValue(n).trim();
  let gewaehlt = null, lokal = new Map(), speichert = false, offen = false;
  const zeiger = new Map(); // pointerId → {x, y}
  let zug = null; // {art: 'ziehen'|'drehen'|'zwei', …}

  const schluessel = (m) => `${m.etage}/${m.raum}/${m.name}`;
  const liste = () => dinge.liste.filter((m) => m.etage === ich.e.id).map((m) => ({ ...m, ...(lokal.get(schluessel(m)) || {}) }));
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
    cx.font = `${12 * dpr}px ${tok('--font') || 'sans-serif'}`;
    cx.textAlign = 'center';
    for (const m of ms) {
      const sel = gewaehlt && schluessel(m) === gewaehlt;
      pfad(ecken(m));
      cx.fillStyle = sel ? tok('--accent-soft') : m.ziehbar ? tok('--panel') : tok('--line');
      cx.fill();
      cx.lineWidth = (sel ? 3 : 1) * dpr;
      cx.setLineDash(m.ziehbar ? [] : [4 * dpr, 3 * dpr]);
      cx.strokeStyle = sel ? tok('--accent') : m.vonHand ? tok('--warn') : tok('--muted');
      cx.stroke();
      cx.setLineDash([]);
      if (m.b * m.t * s * s > 900 * dpr * dpr || sel) {
        const [x, y] = px([m.x, m.y]);
        cx.fillStyle = tok('--ink');
        cx.fillText(m.name.replace(/\s*\(.*$/, '').slice(0, 18), x, y + 4 * dpr);
      }
      if (sel && m.ziehbar) {
        const [gx, gy] = px(griff(m)), [x, y] = px([m.x, m.y]);
        cx.strokeStyle = tok('--accent'); cx.lineWidth = 2 * dpr;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(gx, gy); cx.stroke();
        cx.beginPath(); cx.arc(gx, gy, 11 * dpr, 0, 2 * Math.PI); cx.fillStyle = tok('--accent'); cx.fill();
      }
    }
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
    if (!m) sage('Tippe ein Möbel an.');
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
    const m = gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (zeiger.size === 2 && m && m.ziehbar) { zug = { art: 'zwei', m, w0: m.w, a0: winkel() }; return; }
    const g = amGriff(e.clientX, e.clientY);
    if (g) { zug = { art: 'drehen', m: g }; return; }
    const t = getroffen(mass.m(e.clientX, e.clientY));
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
        body: JSON.stringify({ etage: m.etage, raum: m.raum, ding: m.name, ...koerper }) });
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
    const neu = liste().find((x) => schluessel(x) === schluessel(m));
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
    const m = gewaehlt && liste().find((x) => schluessel(x) === gewaehlt);
    if (m && !speichert) senden(m, { zuruecksetzen: true }, 'Setzt zurück …', 'Zurückgesetzt');
  });

  // ---- open and close ----
  function oeffnen(auf) {
    offen = auf;
    feld.hidden = !auf;
    knopf.setAttribute('aria-pressed', String(auf));
    erzaehle('draufsicht', { offen: auf, etage: ich.e.id });
    vorschlag = null;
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
