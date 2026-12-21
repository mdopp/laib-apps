// What is in the house (owner 2026-12-19: „Auf der Darstellung sieht man nichts von den Fotos, also
// nichts von der Einrichtung. Und damit auch nichts Echtes, was geschaltet werden kann.“): Homes'
// devices, live, its furniture from the probe, the rooms' photos, all through the Rundgang's own
// server (geraete.json, schalten, foto/…), never Homes directly.
//
// Where a thing stands, in the plan's metres:
// - a device Homes placed on the floor's plan (plan_px) where haus.json says where Homes' plan
//   picture lies (the floor's `grundriss: {px: [[u, v], [u, v]], m: [[x, y], [x, y]]}`, two points
//   of the picture and the same two in metres): there, exact;
// - else in its room (Homes' room matched to the plan's by `bereich`, else by its name), around the
//   room's middle: `geschaetzt`, drawn lighter, and its label says so;
// - furniture where the Rundgang's server placed it (platz.go: from the models' words „unter dem Fenster“,
//   „vor dem Sofa“, „um den Tisch herum“ and the plan's windows, doors and Kamin; each thing's `regel` says
//   how), its lower edge at `ab_m` (a picture on the wall, a lamp under the ceiling); what no person confirmed
//   in Homes is `vermutet`, lighter;
// - a thing whose footprint is Robert's (`aus_karte`, platz.go/flecken.go: where the robot never gets) stands as the
//   map shows it, an L sofa as an L (`umriss`); a big footprint nobody named is „Unbekanntes Möbelstück“, neutral;
//   what an admin placed (`von_hand`, the top view, draufsicht.js) stands where he put it;
// - a device Homes linked to a thing of the photos (the thing's `geraet`, owner 2026-12-19): the thing's
//   shape and place (a pendant over the table, at the ceiling; a TV on its wall), unless Homes placed the
//   device exactly; the thing itself is not drawn twice.
// The program tells what it does: '[rundgang]' lines `geraete` (with `verbunden`), `homes`, `schalten`, `geschaltet`,
// `schaltfehler`, `foto`; window.rundgang.dinge for tests.

import { formBauen, einzahl, farbeFuer } from './formen.js';

const TAKT = 4000; // ms between two asks for the devices' state
const ZEIT = 10000; // ms a tap waits for its answer
const NAH = 3.2; // m: a label shows from here, one at a time: the one you look at (within BLICK)
const BLICK = 0.3; // rad either side of where you look

// kurz: a label's words, short: the name without its brackets (Homes' „Küchenzeile (unterschränke + …)“), at
// most 24 letters; nothing undefined ever
export function kurz(...teile) {
  const t = teile.filter((x) => x != null && x !== '' && x !== 'undefined').map(String);
  const name = (t[0] || '').replace(/\s*\([^)]*\)?/g, '').trim() || t[0] || '';
  const k = name.length > 24 ? name.slice(0, 23) + '…' : name;
  return [k, ...t.slice(1)].join(' · ');
}
const ARTEN_HOEHE = { licht: 1.75, schalter: 1.1, rollo: 1.5, fenster: 1.5, lautsprecher: 0.9, sauger: 0.05, heizung: 0.45 };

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

// fensterWahl: which of a room's windows a blind with no place of its own covers (owner 2026-12-20: the
// „Esszimmerjalousien“ on the dining side, the „Wohnzimmerjalousien“ on the living side): the one whose plan room shares
// the start of its name (3 letters and more), else the biggest; one already taken only if nothing else fits
export function fensterWahl(name, ks, belegt = new Set()) {
  const n = norm(name), anfang = (a) => { let i = 0; while (i < a.length && a[i] === n[i]) i++; return i; };
  let best = -1, wert = -Infinity;
  ks.forEach((k, i) => {
    const p = anfang(norm(k.raum)), w = (p >= 3 ? 100 + p : 0) - (belegt.has(i) ? 50 : 0) + k.flaeche;
    if (w > wert) { wert = w; best = i; }
  });
  return best;
}

export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
}

// Homes' room for a room of the plan: its `bereich` (HA's area id), else the same name, else a shared
// start of at least four letters that only one of Homes' rooms has
export function raumVon(roh, raeume, vergeben) {
  const frei = raeume.filter((r) => !vergeben.has(r.id));
  if (roh.bereich) return frei.find((r) => r.id === roh.bereich) || null;
  const n = norm(roh.name);
  const gleich = frei.find((r) => norm(r.name) === n || norm(r.id) === n);
  if (gleich || n.length < 4) return gleich || null;
  const anfang = frei.filter((r) => { const m = norm(r.name); let i = 0; while (i < n.length && n[i] === m[i]) i++; return i >= 4; });
  return anfang.length === 1 ? anfang[0] : null;
}

// where n devices without a place stand in their room: never on one spot (owner 2026-12-20: „Lampen überlagern
// sich“), the room's middle and rings around it 0.6 m apart (6, 12, 18 … slots, each 0.6 m from the next), only
// slots inside the room; a room too small for them all gives its middle to the rest
export function auffaechern([cx, cy], n, umriss, innen, abst = 0.6) {
  const out = innen([cx, cy], umriss) && n ? [[cx, cy]] : [];
  for (let ring = 1; out.length < n && ring <= 15; ring++) {
    const k = 6 * ring, dreh = ring * 0.37;
    for (let i = 0; i < k && out.length < n; i++) {
      const a = dreh + (2 * Math.PI * i) / k, p = [cx + Math.cos(a) * abst * ring, cy + Math.sin(a) * abst * ring];
      if (innen(p, umriss)) out.push(p);
    }
  }
  while (out.length < n) out.push([cx, cy]);
  return out;
}

// the plan picture's pixel → metres, from two points (the picture seen from above, its y down)
export function rahmenVon(g) {
  const p = g && g.px, m = g && g.m;
  if (!p || !m || p.length !== 2 || m.length !== 2) return null;
  const c = ([u, v]) => [u, -v];
  const [a1, a2] = [c(p[0]), c(p[1])], [b1, b2] = m;
  const da = [a2[0] - a1[0], a2[1] - a1[1]], db = [b2[0] - b1[0], b2[1] - b1[1]], l = da[0] ** 2 + da[1] ** 2;
  if (l < 1) return null;
  const k = [(db[0] * da[0] + db[1] * da[1]) / l, (db[1] * da[0] - db[0] * da[1]) / l]; // db / da
  return (px) => {
    const z = c(px), d = [z[0] - a1[0], z[1] - a1[1]];
    return [b1[0] + k[0] * d[0] - k[1] * d[1], b1[1] + k[0] * d[1] + k[1] * d[0]];
  };
}

export function dingeStarten({ THREE, haus, f, ich, kamera, welt, erzaehle, innen, mitte, abstand, sicht = () => true }) {
  const ziel = document.getElementById('ziel'), hinweis = document.getElementById('hinweis'), fotoEl = document.getElementById('foto');
  const hinweisText = hinweis.querySelector('span'), schildEl = document.getElementById('schild');
  let weggetippt = ''; // the sentence the person closed: not shown again while it is the same
  const ui = getComputedStyle(document.documentElement), tok = (n) => new THREE.Color(ui.getPropertyValue(n).trim() || '#888');
  const ton = { moebel: f.wand.clone().lerp(tok('--muted'), 0.35), holz: f.boden(2).clone().lerp(tok('--warn'), 0.25), an: tok('--warn'),
    aus: tok('--muted'), dunkel: tok('--ink'), rahmen: tok('--accent') };
  // the furniture's materials by role, from the household's light tokens: wood, fabric, white lacquer, green leaves …
  const T = f.token, mix = (a, b, t) => a.clone().lerp(b, t);
  const ROLLEN = {
    holz: T.warn.clone().offsetHSL(0.03, -0.5, 0.27), holzDunkel: T.warn.clone().offsetHSL(0.02, -0.55, 0.05), stoff: mix(T.muted, T.bg, 0.35), stoffHell: mix(T.muted, T.bg, 0.5),
    lack: mix(T.panel, T.muted, 0.05), dunkel: mix(T.ink, T.muted, 0.15), metall: mix(T.muted, T.bg, 0.55), fuge: mix(T.muted, T.ink, 0.3),
    arbeit: mix(T.muted, T.ink, 0.2), matratze: T.panel.clone(), kissen: mix(T.panel, T.muted, 0.08), blatt: mix(T.ok, T.bg, 0.15),
    blatt2: mix(T.ok, T.ink, 0.25), stiel: mix(T.ok, T.warn, 0.5), topf: mix(T.accent, T.bg, 0.3), erde: mix(T.warn, T.ink, 0.6),
    stein: mix(T.muted, T.bg, 0.3), steinHell: mix(T.muted, T.bg, 0.55), glut: T.accent.clone(), teppich: mix(T.muted, T.bg, 0.72),
    teppichRand: mix(T.muted, T.bg, 0.55), spiegel: mix(T.bg, T.ink, 0.12), leinwand: mix(T.accent, T.bg, 0.55), kork: mix(T.warn, T.bg, 0.45),
    bildschirm: mix(T.ink, T.bg, 0.05), schirm: mix(T.panel, T.warn, 0.1), buch1: mix(T.accent, T.bg, 0.3), buch2: mix(T.ok, T.ink, 0.2),
    buch3: mix(T.muted, T.ink, 0.2), ding: mix(T.muted, T.bg, 0.6),
    // a stove's logs and glass, an oven's dark glass and display, a basin's ceramic, a shower's floor, a mirror's light
    scheit: mix(T.warn, T.ink, 0.45), glas: mix(T.bg, T.ok, 0.15), ofenglas: mix(T.ink, T.bg, 0.02), ofenfenster: mix(T.ink, T.muted, 0.25),
    anzeige: T.accent.clone(), keramik: T.panel.clone(), becken: mix(T.panel, T.muted, 0.12), duschboden: mix(T.muted, T.bg, 0.4),
    leuchte: T.panel.clone(), griff: mix(T.muted, T.bg, 0.55),
  };
  const rollenStoffe = new Map(), kanteStoff = new THREE.LineBasicMaterial({ color: mix(T.muted, T.ink, 0.3), transparent: true, opacity: 0.35 });
  function rolleStoff(rolle, leicht, eigen, selbst = null) { // selbst: [colour, lighter by] of the thing's own (einrichtung)
    const key = [rolle, leicht, eigen, selbst].join('|');
    if (!rollenStoffe.has(key)) {
      const farbe = selbst ? new THREE.Color(selbst[0]).offsetHSL(0, 0, selbst[1])
        : rolle === 'schrank' ? (eigen ? new THREE.Color(eigen) : ROLLEN.lack) : ROLLEN[rolle] || ROLLEN.ding;
      const glas = rolle === 'glas', durch = leicht || glas;
      const m = new THREE.MeshLambertMaterial({ color: farbe, transparent: durch, opacity: glas ? 0.25 : leicht ? 0.45 : 1, depthWrite: !durch,
        side: rolle === 'schirm' ? THREE.DoubleSide : THREE.FrontSide, flatShading: rolle === 'blatt' || rolle === 'blatt2' });
      if (rolle === 'glut' || rolle === 'anzeige') m.emissive = farbe.clone().multiplyScalar(0.6);
      if (rolle === 'leuchte') m.emissive = farbe.clone().multiplyScalar(0.8);
      if (rolle === 'ofenglas') { m.emissive = farbe.clone().multiplyScalar(0.1); m.side = THREE.FrontSide; }
      if (rolle === 'spiegel' || rolle === 'bildschirm') m.emissive = farbe.clone().multiplyScalar(0.15);
      rollenStoffe.set(key, m);
    }
    return rollenStoffe.get(key);
  }
  // a soft shadow under what stands on the floor: the thing stands, it does not float
  let schattenStoff = null;
  function bodenSchatten(b, t) {
    if (!schattenStoff) {
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = c.height = 64;
      const v = x.createRadialGradient(32, 32, 8, 32, 32, 32);
      v.addColorStop(0, '#' + T.ink.getHexString());
      v.addColorStop(1, 'transparent');
      x.fillStyle = v;
      x.fillRect(0, 0, 64, 64);
      schattenStoff = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.22, depthWrite: false });
    }
    const p = new THREE.Mesh(new THREE.PlaneGeometry(b + 0.35, t + 0.35), schattenStoff);
    p.rotation.x = -Math.PI / 2;
    p.position.y = 0.004;
    p.userData.ohneExport = true;
    return p;
  }
  const stand = { geraete: new Map(), moebel: 0, fotos: 0, ohneRaum: 0, erreichbar: null, laeuft: new Set(), orte: {},
    liste: [], geraeteListe: [], gezeichnet: [], darfStellen: false, kartenGrund: {}, robertsKarte: {}, ausKarte: 0, wlan: {}, wlanGrund: {} };
  // the layers, each remembered on this device: Robert's map under the plan (2D), his Wi-Fi (2D and the floors in 3D)
  const ebenen = { karte: false, wlan: false, grundriss: false };
  for (const k of Object.keys(ebenen)) { try { ebenen[k] = localStorage.getItem('rundgang.ebene.' + k) === '1'; } catch { /* no storage: off */ } }
  const wlanGruppen = new Map(); // floor → its Wi-Fi tint on the floors (3D)
  const wlanKnopf = document.getElementById('wlan3d'), wlanLegende = document.getElementById('wlan-legende');
  function ebene(name, an) {
    ebenen[name] = !!an;
    try { localStorage.setItem('rundgang.ebene.' + name, an ? '1' : '0'); } catch { /* not kept: on for now */ }
    wlanZeigen();
  }
  function wlanZeigen() {
    const irgendwo = Object.values(stand.wlan).some(Boolean);
    for (const g of wlanGruppen.values()) g.visible = ebenen.wlan;
    if (!wlanKnopf) return;
    wlanKnopf.hidden = !irgendwo;
    wlanKnopf.setAttribute('aria-pressed', String(ebenen.wlan));
    const w = stand.wlan[ich.e.id];
    wlanLegende.hidden = !(irgendwo && ebenen.wlan);
    wlanLegende.querySelector('span').textContent = w ? `WLAN am ${new Date(w.gemessen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}:` : 'Hier kein WLAN gemessen';
    wlanLegende.querySelector('ul').hidden = !w;
  }
  if (wlanKnopf) wlanKnopf.addEventListener('click', () => { ebene('wlan', !ebenen.wlan); erzaehle('ebene', { name: 'wlan', an: ebenen.wlan, ansicht: '3d', etage: ich.e.id }); });
  let wlanEtage = null;
  const getroffen = []; // meshes a tap can hit: device and photo frames
  let gruppen = new Map(), bekannt = '';

  const satz = (text, ms = 4000) => {
    hinweisText.textContent = text;
    hinweis.hidden = !text || text === weggetippt;
    clearTimeout(satz.t);
    if (text && ms) satz.t = setTimeout(() => { hinweis.hidden = true; zeigeFehlen(); }, ms);
  };
  const UNERREICHBAR = 'Geräte gerade nicht erreichbar';
  const zeigeFehlen = () => { if (stand.erreichbar === false) { hinweisText.textContent = UNERREICHBAR; hinweis.hidden = weggetippt === UNERREICHBAR; } };
  hinweis.querySelector('button').addEventListener('click', () => { weggetippt = hinweisText.textContent; hinweis.hidden = true; });

  // a soft round glow, tinted by the lamp's colour: white in the middle, nothing at the edge
  let scheinTex = null;
  function schein() {
    if (scheinTex) return scheinTex;
    const c = document.createElement('canvas'), x = c.getContext('2d'), weiss = '#' + new THREE.Color(1, 1, 1).getHexString();
    c.width = c.height = 64;
    const v = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    v.addColorStop(0, weiss);
    v.addColorStop(1, 'transparent');
    x.fillStyle = v;
    x.fillRect(0, 0, 64, 64);
    return (scheinTex = new THREE.CanvasTexture(c));
  }
  function material(farbe, leicht) {
    return new THREE.MeshLambertMaterial({ color: farbe, transparent: leicht, opacity: leicht ? 0.45 : 1 });
  }
  // a label's place in the world; its words are shown as one small line on the page (#schild), not in the picture
  function etikett(gruppe, text, x, y, h) {
    const sp = new THREE.Group();
    sp.position.set(x, h, -y);
    sp.userData.etikett = true;
    sp.userData.wort = text;
    gruppe.add(sp);
    return sp;
  }

  // a floor's windows and sliding glass doors, each from inside its room: where it is (on the wall's inner face), the
  // room, which way the room is, its width, sill and height
  function fensterVon(e) {
    // the windows, and the doors a blind can hang over: a sliding door, a glass door (`glas: true` or „Glas“ in its
    // hinweis), or one that names its blind (owner 2026-12-21: the big blinds hang over the glass doors to the garden)
    const glastuer = (t) => t.art === 'schiebetuer' || t.glas === true || !!t.jalousie || /glas/i.test(t.hinweis || '');
    const roh = [...(e.roh.fenster || []).map((f) => ({ f, unten: f.bruestung_m ?? 0.9, hoehe: f.hoehe_m ?? 1.2 })),
      ...(e.roh.tueren || []).filter(glastuer).map((t) => ({ f: t, unten: 0, hoehe: t.hoehe_m ?? 2.1, tuer: true }))];
    const out = [];
    for (const { f, unten, hoehe, tuer } of roh) {
      const w = e.waende.find((x) => x.id === f.an_wand);
      if (!w || !f.pos) continue;
      // the room inside it: of its two sides the one that is not in the open (a glass wall to a roof terrace)
      const seiten = [1, -1].map((k) => {
        const n = [w.n[0] * k, w.n[1] * k], q = [f.pos[0] + n[0] * (w.d / 2 + 0.3), f.pos[1] + n[1] * (w.d / 2 + 0.3)];
        return { k, i: e.raeume.findIndex((x) => x.begehbar && innen(q, x.umriss)) };
      }).filter((x) => x.i >= 0).sort((a, b) => e.raeume[a.i].aussen - e.raeume[b.i].aussen);
      for (const { k, i } of seiten) {
        const n = [w.n[0] * k, w.n[1] * k];
        const breite = f.breite_m || 1;
        out.push({ r: e.raeume[i], roh: e.roh.raeume[i] || {}, raum: e.raeume[i].name, x: f.pos[0] + n[0] * (w.d / 2 + 0.05), y: f.pos[1] + n[1] * (w.d / 2 + 0.05),
          n, u: w.u, breite, unten, hoehe, flaeche: breite * hoehe, tuer: !!tuer, jalousie: f.jalousie || null });
        break;
      }
    }
    return out;
  }

  // ---- the furniture and the photo frames, once per answer that changes them ----
  function bauen(antwort) {
    for (const g of gruppen.values()) g.parent && g.parent.remove(g);
    gruppen = new Map();
    getroffen.length = 0;
    stand.geraete.clear();
    stand.moebel = stand.fotos = stand.ohneRaum = stand.ausKarte = 0;
    stand.orte = {};
    stand.liste = [];
    stand.geraeteListe = [];
    stand.gezeichnet = [];
    stand.darfStellen = !!antwort.darf_stellen;
    stand.kartenGrund = {};
    stand.robertsKarte = {};
    stand.wlan = {};
    stand.wlanGrund = {};
    stand.grundrissBild = {};
    stand.raumZu = {};
    stand.homesRaeume = {};
    stand.homesEtage = {};
    stand.homesEtagen = antwort.etagen.map((x) => ({ id: x.id, name: x.name }));
    wlanGruppen.clear();
    let geschaetzt = 0, verbunden = 0;
    const regeln = {};
    for (const e of haus.etagen) {
      const he = antwort.etagen.find((x) => x.id === e.id || norm(x.name) === norm(e.name) || norm(x.id) === norm(e.id));
      if (!he) continue;
      const gruppe = new THREE.Group();
      e.gruppe.add(gruppe);
      gruppen.set(e.id, gruppe);
      const rahmen = rahmenVon(e.roh.grundriss);
      stand.kartenGrund[e.id] = he.karte_grund || '';
      stand.robertsKarte[e.id] = he.roberts_karte || null; // the layer: the picture and its pixels → metres
      stand.wlan[e.id] = he.wlan && he.wlan.px_zu_m ? he.wlan : null; // Robert's Wi-Fi, in his map's pixels (platzer.go)
      stand.wlanGrund[e.id] = he.wlan_grund || '';
      stand.grundrissBild[e.id] = he.grundriss_bild || null; // the floor's plan picture, kept by the Rundgang (bilder.go)
      stand.homesRaeume[e.id] = he.raeume;
      stand.homesEtage[e.id] = { id: he.id, name: he.name }; // HA's floor it is: Robert's maps are put on those (ebenen.js)
      stand.raumZu[e.id] = new Map(); // a room of the plan (its index) → Homes' room it is
      if (stand.wlan[e.id]) wlanTint(gruppe, e, stand.wlan[e.id]);
      const vergeben = new Set(), zuRaum = new Map(), dinge = new Map(); // a device's id → the thing it is, placed
      const da = new Set(he.geraete.map((d) => d.id));
      e.raeume.forEach((r, i) => {
        const hr = r.begehbar && raumVon(e.roh.raeume[i] || {}, he.raeume, vergeben);
        if (!hr) return;
        vergeben.add(hr.id);
        zuRaum.set(hr.id, r);
        stand.raumZu[e.id].set(i, hr);
        if (hr.fotos && hr.fotos.length) rahmenBauen(gruppe, r, hr);
      });
      for (const hr of he.raeume) { // each thing where the server put it, in the plan's room it stands in
        const namen = new Map();
        for (const m0 of hr.moebel || []) namen.set(m0.name, (namen.get(m0.name) || 0) + 1);
        for (const m0 of hr.moebel || []) {
          if (typeof m0.x !== 'number') continue;
          // its plan room; a thing of the room that hangs outside it (a picture high over the stair, owner 2026-12-21:
          // „Bild Treppenhaus“) belongs to its room all the same
          const r = e.raeume.find((q) => q.begehbar && innen([m0.x, m0.y], q.umriss)) || (m0.einrichtung && naechsterRaum(e, hr, [m0.x, m0.y]));
          if (!r) continue;
          const m = vorDieFront({ ...m0, b: m0.breite_m, t: m0.tiefe_m, w: m0.w || 0, ab: m0.ab_m || 0, bereich: hr.id }, hr.moebel);
          // the top view's things: one placed once may be dragged (chairs around a table, two pendants: not)
          // every thing of the plan may be dragged and sized, one named several times by its count (the server's
          // schluessel, owner 2026-12-21: „Die Deckenspots kann ich nicht verschieben“); of the recognised ones, one
          // placed once (chairs around a table: not)
          const schluessel = m.schluessel || m.name;
          stand.liste.push({ etage: e.id, raum: hr.id, raumName: hr.name || hr.id, name: m.name, ding: schluessel, k: `${e.id}/${hr.id}/${schluessel}`, art: m.art, form: m.form || null,
            x: m.x, y: m.y, w: m.w, b: m.b, t: m.t, h: m.hoehe_m, umriss: m.umriss || null,
            mitGeraet: m.geraet || null, vonHand: !!m.von_hand, ausKarte: !!m.aus_karte, einrichtung: !!m.einrichtung,
            ziehbar: m.art !== 'unbekannt' && (!!m.einrichtung || namen.get(m.name) === 1) });
          stand.ausKarte += m.aus_karte ? 1 : 0;
          const regel = String(m.regel || '').split(' ')[0];
          regeln[regel] = (regeln[regel] || 0) + 1;
          if (m.geraet && da.has(m.geraet)) { // that thing is the device; several may be one (spots on one dimmer)
            if (!dinge.has(m.geraet)) dinge.set(m.geraet, []);
            dinge.get(m.geraet).push({ m, r });
          } else moebelBauen(gruppe, r, m, e.waende);
        }
      }
      // where each device stands: an admin's place (the top view), the einrichtung's thing, Homes' Hauskarte, the
      // thing Homes linked it to; the rest fanned out around its room's middle, never on one spot
      const namen = new Map(he.raeume.map((x) => [x.id, x.name]));
      // the plan thing's shape for a device: the einrichtung's own (formAusDing), else by the recognised thing's name
      const alsDing = (d, m) => (m.einrichtung ? { amPlan: true, form: formAusDing(m), ab: m.ab, aus: m.farbe || null, hoch: m.hoehe_m, breite: m.b, tiefe: m.t, w: m.w || 0, anzeige: m.anzeige || [] }
        : { ...formVon(m, d), w: m.w || 0, breite: m.b });
      // a reading a sensor of the plan names (its `anzeige`, sensor.*) is said on its tap, not drawn on its own
      const werte = new Set([...dinge.values()].flat().flatMap((t) => t.m.anzeige || []));
      // the entities of one physical device are one: its first stands for all (its place, its symbol); the others
      // switch with it from the list only, and say so
      const einheiten = geraeteGruppen(he.geraete.filter((d) => !werte.has(d.id)), (d) => dinge.has(d.id), (d) => !!(d.platz || d.plan_px));
      const mit = new Map(), nebenbei = new Set();
      for (const [erst, ...andere] of einheiten) {
        if (!andere.length) continue;
        mit.set(erst.id, andere.map((d) => d.id));
        for (const d of andere) nebenbei.add(d.id);
      }
      if (mit.size) erzaehle('geraete_gruppen', { etage: e.id, gruppen: [...mit].map(([id, ids]) => ({ id, mit: ids })) });
      const stellen = he.geraete.filter((d) => !werte.has(d.id) && !nebenbei.has(d.id)).map((d) => {
        const teile = dinge.get(d.id) || [], ding = teile[0], r = ding ? ding.r : zuRaum.get(d.raum);
        let p = ding && ding.m.einrichtung ? [ding.m.x, ding.m.y] : d.platz ? [d.platz.x, d.platz.y] : d.plan_px && rahmen ? rahmen(d.plan_px) : null;
        const eigene = !p && !ding && zusatz.get(d.id); // the plan draws its lights itself (a stair's step lights): they are it
        if (eigene && eigene.length) { p = [eigene[0].position.x, -eigene[0].position.z]; d.form = 'zusatz'; }
        const geschaetzt1 = !p;
        if (!p && ding) p = [ding.m.x, ding.m.y];
        if (ding) {
          verbunden++;
          d.moebel = ding.m.name;
          Object.assign(d, alsDing(d, ding.m));
        }
        return { d, r, p, geschaetzt1, ohnePlatz: !p, teile };
      });
      // a blind the plan links to its openings (a window's or a door's `jalousie`: its entity id): over each of them,
      // before any other place; one blind may cover several (the living room's glazing and its terrace door)
      const oeffnungen = fensterVon(e), belegt = new Set();
      for (const s of stellen.filter((x) => x.d.art === 'rollo')) {
        const ks = oeffnungen.filter((k) => k.jalousie === s.d.id);
        if (!ks.length) continue;
        s.d.fenster = ks[0];
        s.p = [ks[0].x, ks[0].y];
        s.r = ks[0].r;
        s.mehrFenster = ks.slice(1);
        s.geschaetzt1 = s.ohnePlatz = false;
        erzaehle('jalousie', { geraet: s.d.id, oeffnungen: ks.length, tueren: ks.filter((k) => k.tuer).length });
      }
      // a blind with no place: over a window of its room (or a glass door) no other blind names, drawn as its slats there
      for (const s of stellen.filter((x) => !x.p && x.d.art === 'rollo' && !x.d.tor)) {
        const ks = oeffnungen.filter((k) => !k.jalousie && (k.roh.bereich === s.d.raum || k.r === s.r)), i = fensterWahl(s.d.name, ks, belegt);
        if (i < 0) continue;
        belegt.add(i);
        s.d.fenster = ks[i];
        s.p = [ks[i].x, ks[i].y];
        s.r = ks[i].r;
        s.geschaetzt1 = s.ohnePlatz = false;
      }
      for (const r of new Set(stellen.filter((s) => !s.p && s.r).map((s) => s.r))) {
        const hier = stellen.filter((s) => !s.p && s.r === r), ps = auffaechern(mitte(r.umriss), hier.length, r.umriss, innen);
        hier.forEach((s, i) => { s.p = ps[i]; });
      }
      for (const { d, r, p, geschaetzt1, ohnePlatz, teile, mehrFenster } of stellen) {
        if (!p) { stand.ohneRaum++; continue; }
        geschaetzt += geschaetzt1;
        geraetBauen(gruppe, e, r, { ...d, x: p[0], y: p[1], geschaetzt: geschaetzt1 });
        for (const k of mehrFenster || []) geraetBauen(gruppe, e, k.r, { ...d, fenster: k, x: k.x, y: k.y, geschaetzt: false, glied: true });
        // the other things that are this device (two more spots on the dimmer): each lit, each a tap
        for (const t of teile.slice(1)) geraetBauen(gruppe, e, t.r, { ...d, ...alsDing(d, t.m), x: t.m.x, y: t.m.y, geschaetzt: false, glied: true });
        // a thing drawn as itself (a washing machine on a plug): its own shape, a tap on it switches
        for (const t of teile.filter((x) => x.m.einrichtung && formAusDing(x.m) === 'anzeige')) {
          const g = moebelBauen(gruppe, t.r, t.m, e.waende);
          g.traverse((o) => { if (o.isMesh && !o.userData.ohneExport) { o.userData.geraet = d.id; getroffen.push(o); } });
        }
        const g = stand.geraete.get(d.id).d; // a blind sits on its wall
        stand.geraeteListe.push({ etage: e.id, raum: d.raum, raumName: namen.get(d.raum) || (r && r.name) || d.raum, id: d.id, name: d.name,
          art: d.art, form: d.form || null, moebel: d.moebel || null, x: g.x, y: g.y, ohnePlatz, vonHand: !!d.platz && !(teile[0] && teile[0].m.einrichtung),
          amDing: !!(teile[0] && teile[0].m.einrichtung) || d.form === 'zusatz', fenster: !!d.fenster, mit: mit.get(d.id) || [] });
      }
    }
    wlanZeigen();
    erzaehle('geraete', { geraete: stand.geraete.size, wlan: Object.keys(stand.wlan).filter((k) => stand.wlan[k]), wlanGrund: stand.wlanGrund, moebel: stand.moebel, fotos: stand.fotos, geschaetzt, ohneRaum: stand.ohneRaum, verbunden, regeln,
      ausKarte: stand.ausKarte, vonHand: stand.liste.filter((m) => m.vonHand).length, darfStellen: stand.darfStellen });
    if (stand.ohneRaum && stand.darfStellen) satz(`${stand.ohneRaum} Geräte haben im Plan keinen Raum.`, 5000);
  }

  // Robert's Wi-Fi on a floor's floors in 3D (owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim
  // Haus begehen sieht.“): a soft tint, green good, yellow middling, red weak, nothing where he did not measure; one
  // picture of his map's pixels, laid on each walkable room's floor through the same pixels → metres as his map
  function wlanTint(gruppe, e, w) {
    const a = w.px_zu_m, det = a[0] * a[4] - a[1] * a[3];
    if (!det || !w.w || !w.h) return;
    const c = document.createElement('canvas'), x = c.getContext('2d'), k = 4; // 4 canvas px per map pixel
    c.width = w.w * k; c.height = w.h * k;

    for (const stufe of ['gut', 'mittel', 'schwach']) {
      x.fillStyle = '#' + tok('--wlan-' + stufe).getHexString();
      for (const [u, v, b, h] of w.stufen[stufe] || []) x.fillRect(u * k, v * k, b * k, h * k);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const stoff = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.3, depthWrite: false });
    const g = new THREE.Group();
    g.userData.ohneExport = true;
    for (const r of e.raeume.filter((q) => q.begehbar)) {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(r.umriss.map(([px, py]) => new THREE.Vector2(px, py))));
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) { // metres → his pixels → the picture's 0…1 (its y up)
        const mx = pos.getX(i) - a[2], my = pos.getY(i) - a[5];
        const u = (a[4] * mx - a[1] * my) / det, v = (-a[3] * mx + a[0] * my) / det;
        uv.setXY(i, u / w.w, 1 - v / w.h);
      }
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, stoff);
      m.position.y = r.boden + 0.008;
      m.renderOrder = 2;
      m.userData.ohneExport = true;
      g.add(m);
    }
    g.visible = ebenen.wlan;
    wlanGruppen.set(e.id, g);
    gruppe.add(g);
  }

  // a built-in front (an oven, a thin `geraet` in a tall cabinet) whose point lies inside another thing of the room (owner
  // 2026-12-21: „In der Küche fehlt der Backofen“, written at the cabinet's middle): moved along its front to that
  // thing's face, so it is seen on it and not hidden in its box
  function vorDieFront(m, alle) {
    if (m.form !== 'geraet' || !(m.t <= 0.08)) return m;
    const d = [-Math.sin(m.w), Math.cos(m.w)];
    for (const o of alle) {
      if (o === m || o.form === 'geraet' || typeof o.x !== 'number' || o.umriss || !(o.hoehe_m > (m.ab_m || 0))) continue;
      const u = [Math.cos(o.w || 0), Math.sin(o.w || 0)], v = [-u[1], u[0]], q = [m.x - o.x, m.y - o.y];
      const p = [q[0] * u[0] + q[1] * u[1], q[0] * v[0] + q[1] * v[1]], r = [d[0] * u[0] + d[1] * u[1], d[0] * v[0] + d[1] * v[1]];
      const halb = [o.breite_m / 2, o.tiefe_m / 2];
      if (Math.abs(p[0]) > halb[0] || Math.abs(p[1]) > halb[1]) continue;
      const s = Math.min(...[0, 1].filter((k) => Math.abs(r[k]) > 1e-6).map((k) => (Math.sign(r[k]) * halb[k] - p[k]) / r[k]));
      const weg = s + m.t / 2 + 0.003;
      erzaehle('vor_die_front', { ding: m.name, in: o.name, m: +weg.toFixed(3) });
      return { ...m, x: m.x + d[0] * weg, y: m.y + d[1] * weg };
    }
    return m;
  }

  // the plan room nearest p among those of Homes' room hr, within 3 m: a thing the plan lists for that room may hang
  // over the stairwell beside it (the stair's outline is not the room's)
  function naechsterRaum(e, hr, p) {
    const kand = e.raeume.filter((q, i) => q.begehbar && raumVon(e.roh.raeume[i] || {}, [hr], new Set()));
    const d = (q) => Math.min(...q.umriss.map((a, i) => abstand(p, a, q.umriss[(i + 1) % q.umriss.length])));
    const best = kand.sort((a, b) => d(a) - d(b))[0];
    return best && d(best) < 3 ? best : null;
  }

  // a footprint of Robert's map nobody named („Unbekanntes Möbelstück“), or its outline of a thing the shapes do not
  // draw as an L: standing up from the floor as the map shows it, neutral
  function robertsUmriss(gruppe, r, m, h) {
    const unbekannt = m.art === 'unbekannt', stoff = rolleStoff(unbekannt ? 'metall' : 'ding', m.vermutet || unbekannt);
    let box;
    if (m.umriss && m.umriss.length > 2) {
      const form = new THREE.Shape(m.umriss.map(([x, y]) => new THREE.Vector2(x - m.x, y - m.y)));
      const geo = new THREE.ExtrudeGeometry(form, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      box = new THREE.Mesh(geo, stoff);
      box.position.set(m.x, r.boden + m.ab + 0.005, -m.y);
    } else {
      box = new THREE.Mesh(new THREE.BoxGeometry(m.b, h, m.t), stoff);
      box.position.set(m.x, r.boden + m.ab + h / 2 + 0.005, -m.y);
      box.rotation.y = m.w;
    }
    box.add(new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), kanteStoff));
    box.userData.gltf = gltfDing(m, r);
    gruppe.add(box);
    const sp = etikett(gruppe, kurz(m.name, m.vermutet ? 'vermutet' : null, unbekannt ? 'Sauger kommt nicht hin' : null), m.x, m.y, Math.min(r.boden + m.ab + h + 0.3, r.decke - 0.15));
    sp.userData.ort = [m.x, m.y];
    stand.orte[m.name] = [m.x, m.y];
    stand.gezeichnet.push({ name: m.name, wort: kurz(m.name), form: 'umriss', raum: r.name, x: m.x, y: m.y, ab: m.ab, sitz: null, oben: h, vermutet: !!m.vermutet });
    stand.moebel++;
  }

  // what the 3D file says of a thing (export.js): its name, room, Home Assistant's area and device
  function gltfDing(m, r) {
    return { teil: 'ding', name: m.name, raum: r.name, form: m.form || 'ding', bereich: m.bereich || null, geraet: m.geraet || null, einrichtung: !!m.einrichtung };
  }

  // a thing as its shape (formen.js), turned so its front faces where the server says, its label one word for it
  function moebelBauen(gruppe, r, m, waende) {
    const h = Math.max(0.01, Math.min(m.hoehe_m, 2.4)), form = m.form || 'ding', boden = r.boden + m.ab;
    const wandAb = (p) => Math.min(...waende.map((w) => abstand(p, w.a, w.b) - w.d / 2));
    const u = [Math.cos(m.w), Math.sin(m.w)], v = [-u[1], u[0]]; // its width's direction, its front's by the server
    let lSeite = 1, dreh = m.w + Math.PI; // the server's front (-sin w, cos w) is the shape's +Z
    if ((m.von_hand || m.aus_karte) && wandAb([m.x + v[0] * (m.t / 2 + 0.2), m.y + v[1] * (m.t / 2 + 0.2)]) < wandAb([m.x - v[0] * (m.t / 2 + 0.2), m.y - v[1] * (m.t / 2 + 0.2)])) {
      dreh = m.w; // an admin's or the map's turn says nothing of its front: its back to the nearer wall
    }
    if (form === 'sofa' && m.t > 1.3) { // an L's long part runs along the wall nearer its end
      const k = dreh === m.w ? -1 : 1, ende = (e) => wandAb([m.x - u[0] * k * e * m.b / 2, m.y - u[1] * k * e * m.b / 2]);
      lSeite = ende(1) <= ende(-1) ? 1 : -1;
    }
    const leicht = !!m.vermutet, eigen = r.farben && r.farben.moebel;
    if (m.art === 'unbekannt' || (m.umriss && m.umriss.length > 2 && form !== 'sofa')) return robertsUmriss(gruppe, r, m, h) || new THREE.Group();
    const selbst = (rolle) => (m.farbe && farbeFuer(form, rolle) != null ? [m.farbe, farbeFuer(form, rolle)] : null);
    const { g, sitz, oben } = formBauen(THREE, { form, name: m.name, b: Math.max(0.05, m.b), t: Math.max(0.02, m.t), h }, (rolle) => rolleStoff(rolle, leicht, eigen, selbst(rolle)),
      { decke: r.decke - boden, lSeite, ab: m.ab, kante: kanteStoff, wandAb: Math.max(0.05, Math.min(1, wandAb([m.x, m.y]) - m.t / 2)),
        // a stove's side window: on the side with more room (its shape's +X is the plan's -u)
        seite: wandAb([m.x - u[0] * (m.b / 2 + 0.3), m.y - u[1] * (m.b / 2 + 0.3)]) >= wandAb([m.x + u[0] * (m.b / 2 + 0.3), m.y + u[1] * (m.b / 2 + 0.3)]) ? 1 : -1 });
    if (m.ab < 0.05 && !['teppich', 'bild', 'spiegel', 'haenge', 'heizung', 'spot'].includes(form)) g.add(bodenSchatten(m.b, m.t));
    g.position.set(m.x, boden + 0.002, -m.y);
    g.rotation.y = dreh;
    g.userData.gltf = gltfDing(m, r);
    gruppe.add(g);
    // each drawn piece is one thing: „Stühle“ placed once is still a „Stuhl“; the einrichtung's names as written
    const wort = m.einrichtung ? kurz(m.name) : einzahl(kurz(m.name));
    const sp = etikett(gruppe, kurz(wort, m.vermutet ? 'vermutet' : null), m.x, m.y, Math.min(boden + oben + 0.3, r.decke - 0.15));
    sp.userData.ort = [m.x, m.y];
    stand.orte[m.name] = [m.x, m.y];
    stand.gezeichnet.push({ name: m.name, wort, form, raum: r.name, x: m.x, y: m.y, w: m.w, ab: m.ab, sitz, oben, vermutet: leicht,
      farbe: m.farbe || null, einrichtung: !!m.einrichtung, vonHand: !!m.von_hand, geraet: m.geraet || null });
    stand.moebel++;
    return g;
  }

  // a small frame on the room's longest wall; a tap opens the photo large
  function rahmenBauen(gruppe, r, hr) {
    const u = r.umriss;
    let best = 0, lang = -1;
    for (let i = 0; i < u.length; i++) {
      const [a, b] = [u[i], u[(i + 1) % u.length]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > lang) { lang = l; best = i; }
    }
    const [a, b] = [u[best], u[(best + 1) % u.length]], dx = (b[0] - a[0]) / lang, dy = (b[1] - a[1]) / lang;
    let n = [-dy, dx];
    const mx = (a[0] + b[0]) / 2 + dx * Math.min(1, lang / 4), my = (a[1] + b[1]) / 2 + dy * Math.min(1, lang / 4);
    if (!innen([mx + n[0] * 0.3, my + n[1] * 0.3], u)) n = [dy, -dx];
    const x = mx + n[0] * 0.03, y = my + n[1] * 0.03;
    const tex = new THREE.TextureLoader().load(`foto/${hr.id}/${hr.fotos[0]}?klein=1`, undefined, undefined, () => erzaehle('fehler', { grund: 'foto ' + hr.id }));
    tex.colorSpace = THREE.SRGBColorSpace;
    const bild = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.36), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const rand = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.44), new THREE.MeshBasicMaterial({ color: ton.rahmen, side: THREE.DoubleSide }));
    rand.position.z = -0.005;
    bild.add(rand);
    bild.position.set(x, r.boden + 2.0, -y); // above a cupboard's height
    bild.lookAt(x + n[0], r.boden + 2.0, -(y + n[1]));
    bild.userData = { foto: hr, ort: [x, y] };
    gruppe.add(bild);
    getroffen.push(bild);
    etikett(gruppe, `Fotos: ${hr.name} (${hr.fotos.length})`, x + n[0] * 0.2, y + n[1] * 0.2, r.boden + 2.4).userData.ort = [x, y];
    stand.fotos++;
  }

  // a device as a recognisable thing: a lamp glows in its colour when on, a blind is open or shut,
  // a speaker shows that it plays
  // a device's foot a few millimetres over its floor: on the floor itself it showed through the ceiling below (owner
  // 2026-12-21: „Durch die Decken scheinen die Wände von oben durch.“)
  const BODENLUFT = 0.004;
  function geraetBauen(gruppe, e, r, d) {
    const boden = r ? r.boden : e.boden, g = new THREE.Group(), decke = (r ? r.decke : e.oben) - boden;
    let h = ARTEN_HOEHE[d.art] ?? 1.0;
    let wand = null;
    if (['rollo', 'fenster', 'heizung'].includes(d.art) && !d.fenster && !d.form) { // at the nearest wall, facing into the room
      let best = Infinity;
      for (const w of e.waende) { const dd = abstand([d.x, d.y], w.a, w.b); if (dd < best) { best = dd; wand = w; } }
      if (wand && best < 2) {
        const s = Math.max(0.4, Math.min(wand.l - 0.4, (d.x - wand.a[0]) * wand.u[0] + (d.y - wand.a[1]) * wand.u[1]));
        const seite = Math.sign((d.x - wand.a[0]) * wand.n[0] + (d.y - wand.a[1]) * wand.n[1]) || 1, weg = wand.d / 2 + 0.04;
        d.x = wand.a[0] + wand.u[0] * s + wand.n[0] * weg * seite; d.y = wand.a[1] + wand.u[1] * s + wand.n[1] * weg * seite;
        g.rotation.y = Math.atan2(wand.u[1], wand.u[0]);
      }
    }
    g.position.set(d.x, boden + (['spot', 'haenge', 'leiste'].includes(d.form) ? 0 : BODENLUFT), -d.y);
    if (d.form === 'tv' || d.form === 'leiste' || d.form === 'lautsprecher') g.rotation.y = d.w;
    const teil = (geo, farbe, y) => { const m = new THREE.Mesh(geo, material(farbe, d.geschaetzt)); m.position.y = y; g.add(m); return m; };
    const v = { g, d };
    const glimmen = (y, gross) => {
      v.schein = new THREE.Sprite(new THREE.SpriteMaterial({ map: schein(), color: ton.an, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      v.schein.scale.set(gross, gross, 1);
      v.schein.position.y = y;
      g.add(v.schein);
    };
    // a cone of light under a spot, a wash up a wall over an uplighter: seen when on, never in the way of a tap
    const licht = (geo, y) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ton.an, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.position.y = y;
      m.userData.ohneTreffer = m.userData.ohneExport = true;
      g.add(m);
      return m;
    };
    if (d.fenster) { // a blind over its window: a box at the top, the slats down to where it stands (zeigen)
      const F = d.fenster;
      g.rotation.y = Math.atan2(F.n[0], -F.n[1]);
      teil(new THREE.BoxGeometry(F.breite + 0.1, 0.1, 0.12), ton.moebel, F.unten + F.hoehe + 0.06);
      v.panzer = teil(new THREE.BoxGeometry(F.breite + 0.04, 1, 0.025), ton.moebel, F.unten + F.hoehe / 2);
      v.jalousie = F;
      h = F.unten + F.hoehe + 0.1;
    } else if (d.form === 'spot') { // flush in the ceiling (owner 2026-12-21: right above you it was a huge grey disc): a
      // thin ring round a small lens in the ceiling's own plane, a soft cone below when on, seen from outside it only
      const rr = Math.min(0.04, Math.max(0.025, (d.breite || 0.09) / 2 - 0.01));
      h = decke - 0.003;
      const ring = teil(new THREE.TorusGeometry(rr + 0.004, 0.004, 6, 24), ton.dunkel, h); // three.min.js has no RingGeometry
      ring.rotation.x = Math.PI / 2;
      v.kugel = teil(new THREE.CylinderGeometry(rr, rr, 0.002, 20), ton.aus, h - 0.001);
      v.flach = true;
      const lang = Math.min(1.8, decke - 0.4);
      v.kegel = licht(new THREE.CylinderGeometry(0.03, 0.45, lang, 24, 1, true), h - lang / 2);
      v.kegel.material.side = THREE.FrontSide; // from inside the cone (standing right under it) nothing
      glimmen(h - 0.03, 0.22);
    } else if (d.form === 'fluter') { // a small can on the floor washing the wall behind it in its light
      const hh = Math.max(0.12, Math.min(0.6, d.hoch || 0.35));
      teil(new THREE.CylinderGeometry(0.07, 0.09, hh, 16), ton.dunkel, hh / 2);
      v.kugel = teil(new THREE.CylinderGeometry(0.065, 0.065, 0.01, 16), ton.aus, hh + 0.004);
      h = hh;
      let wand = null, best = 1.2;
      for (const w of e.waende) { const dd = abstand([d.x, d.y], w.a, w.b); if (dd < best) { best = dd; wand = w; } }
      if (wand) {
        const s0 = (d.x - wand.a[0]) * wand.u[0] + (d.y - wand.a[1]) * wand.u[1], k = Math.sign((d.x - wand.a[0]) * wand.n[0] + (d.y - wand.a[1]) * wand.n[1]) || 1;
        const px = wand.a[0] + wand.u[0] * s0 + wand.n[0] * k * (wand.d / 2 + 0.01), py = wand.a[1] + wand.u[1] * s0 + wand.n[1] * k * (wand.d / 2 + 0.01);
        // the wash in the lamp's own colour, laid over the wall (not added to it: on a light wall added light is lost,
        // owner 2026-12-21: „Bambi“ barely lit the wall)
        const H = Math.min(2.4, decke - 0.05);
        v.wash = licht(new THREE.PlaneGeometry(1.4, H), H / 2 + 0.02);
        Object.assign(v.wash.material, { map: waschTex(), blending: new THREE.MeshBasicMaterial().blending, side: THREE.FrontSide }); // normal (three.min.js names no NormalBlending)
        v.wash.position.x = px - d.x; v.wash.position.z = -(py - d.y);
        v.wash.rotation.y = Math.atan2(wand.n[0] * k, -wand.n[1] * k);
      }
      glimmen(hh + 0.12, 0.7);
    } else if (d.form === 'sensor') { // a small box on its wall or cupboard, its light pulses while it sees something
      h = Math.max(0.05, d.ab || 1.8);
      teil(new THREE.BoxGeometry(0.07, 0.07, 0.035), ton.moebel, h);
      v.kugel = teil(new THREE.SphereGeometry(0.012, 10, 8), ton.aus, h + 0.015);
      v.puls = true;
      glimmen(h + 0.015, 0.25);
    } else if (d.form === 'anzeige') { // the thing is drawn as itself: a small light on its top says on or off
      h = (d.ab || 0) + Math.min(d.hoch || 0.5, decke - (d.ab || 0) - 0.05) + 0.03;
      v.kugel = teil(new THREE.SphereGeometry(0.03, 12, 8), ton.aus, h);
      glimmen(h, 0.35);
    } else if (d.form === 'haenge') { // a cord from the ceiling, a shade, its light below
      h = d.ab != null ? Math.min(decke - 0.05, d.ab + 0.1) : Math.max(1.0, decke - d.tief);
      if (decke - h > 0.05) teil(new THREE.CylinderGeometry(0.008, 0.008, decke - h, 6), ton.dunkel, (decke + h) / 2);
      v.kugel = teil(new THREE.CylinderGeometry(0.07, 0.24, 0.18, 20, 1, true), ton.aus, h);
      v.kugel.material.side = THREE.DoubleSide;
      glimmen(h - 0.12, 1.3);
    } else if (d.form === 'leiste') { // under the ceiling, or where the plan says (under a cupboard), glowing down
      h = d.ab > 0.05 ? Math.min(d.ab, decke - 0.03) : Math.max(1.0, decke - 0.12);
      v.kugel = teil(new THREE.BoxGeometry(Math.min(d.breite || 1.0, 2.5), 0.03, 0.04), ton.aus, h);
      glimmen(h, 1.0);
    } else if (d.form === 'tisch') { // on a small table
      teil(new THREE.BoxGeometry(0.42, 0.5, 0.42), ton.holz, 0.25);
      teil(new THREE.CylinderGeometry(0.015, 0.06, 0.3, 8), ton.dunkel, 0.65);
      h = 0.9;
      v.kugel = teil(new THREE.CylinderGeometry(0.08, 0.14, 0.16, 16), ton.aus, h);
      glimmen(h, 0.8);
    } else if (d.form === 'tv') { // flat on its wall, or on its foot on a box (the einrichtung's ab), lit while it plays
      h = 1.05;
      if (d.ab != null && d.ab > 0.05 && d.ab < 1) {
        h = d.ab + 0.07 + 0.35;
        teil(new THREE.BoxGeometry(0.05, 0.07, 0.03), ton.dunkel, d.ab + 0.035);
        teil(new THREE.BoxGeometry(Math.min(0.45, (d.breite || 1.2) * 0.4), 0.012, 0.2), ton.dunkel, d.ab + 0.006);
      }
      teil(new THREE.BoxGeometry(Math.min(d.breite || 1.2, 2.2), 0.7, 0.05), ton.dunkel, h);
      v.kugel = teil(new THREE.BoxGeometry(Math.min(d.breite || 1.2, 2.2) - 0.06, 0.64, 0.052), ton.aus, h);
    } else if (d.form === 'lautsprecher') { // a small speaker of the plan (a stereo pair, owner 2026-12-21): its box, a cone, a ring lit while it plays
      const B = Math.min(d.breite || 0.18, 0.5), T = Math.min(d.tiefe || 0.2, 0.5), Hh = Math.min(d.hoch || 0.3, 1.2), ab = d.ab || 0;
      teil(new THREE.BoxGeometry(B, Hh, T), ton.dunkel, ab + Hh / 2);
      const kone = teil(new THREE.CylinderGeometry(B * 0.32, B * 0.32, 0.012, 20), ton.moebel, ab + Hh * 0.4);
      kone.rotation.x = Math.PI / 2; kone.position.z = T / 2 + 0.004;
      v.kugel = teil(new THREE.TorusGeometry(B * 0.36, 0.008, 6, 24), ton.aus, ab + Hh * 0.4);
      v.kugel.position.z = T / 2 + 0.008;
      h = ab + Hh;
    } else if (d.form === 'zusatz') { // its lights are the plan's own (lichter): nothing more to draw
      h = 1;
    } else if (d.art === 'licht') {
      teil(new THREE.CylinderGeometry(0.02, 0.02, h - 0.15, 8), ton.dunkel, (h - 0.15) / 2);
      teil(new THREE.CylinderGeometry(0.14, 0.22, 0.04, 16), ton.dunkel, 0.02);
      v.kugel = teil(new THREE.SphereGeometry(0.16, 20, 14), ton.aus, h);
      v.schein = new THREE.Sprite(new THREE.SpriteMaterial({ map: schein(), color: ton.an, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      v.schein.scale.set(1.1, 1.1, 1);
      v.schein.position.y = h;
      g.add(v.schein);
    } else if (d.art === 'rollo' || d.art === 'fenster') {
      teil(new THREE.BoxGeometry(1.0, 1.2, 0.03), f.glas, h).material.opacity = 0.35;
      v.panzer = teil(new THREE.BoxGeometry(1.04, 1.2, 0.04), ton.moebel, h);
    } else if (d.art === 'lautsprecher') {
      teil(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 18), ton.dunkel, h);
      v.kugel = teil(new THREE.TorusGeometry(0.12, 0.015, 8, 24), ton.aus, h + 0.15);
      v.kugel.rotation.x = Math.PI / 2;
    } else if (d.art === 'sauger') {
      teil(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 24), ton.dunkel, 0.05);
    } else {
      v.kugel = teil(new THREE.BoxGeometry(0.16, 0.16, 0.08), d.art === 'heizung' ? ton.moebel : ton.aus, h);
      if (d.art === 'heizung') v.kugel.scale.set(5, 3.5, 1);
    }
    g.traverse((o) => { if (o.isMesh && !o.userData.ohneTreffer) { o.userData.geraet = d.id; getroffen.push(o); } });
    g.userData.gltf = { teil: 'geraet', name: d.moebel || d.name, raum: r ? r.name : null, geraet: d.id, bereich: d.raum || null, art: d.art };
    v.etikett = etikett(gruppe, '', d.x, d.y, boden + h + 0.45);
    v.etikett.userData.ort = [d.x, d.y];
    gruppe.add(g);
    const haupt = d.glied && stand.geraete.get(d.id);
    if (haupt) { (haupt.mehr = haupt.mehr || []).push(v); zeigen(haupt, {}); return; }
    stand.geraete.set(d.id, v);
    zeigen(v, d);
  }

  // the wash an uplighter throws up a wall: bright at its foot, fading up and to the sides
  let waschBild = null;
  function waschTex() {
    if (waschBild) return waschBild;
    const c = document.createElement('canvas'), x = c.getContext('2d'), weiss = '#' + new THREE.Color(1, 1, 1).getHexString();
    c.width = 64; c.height = 128;
    const v = x.createRadialGradient(32, 128, 2, 32, 128, 120);
    v.addColorStop(0, weiss);
    v.addColorStop(1, 'transparent');
    x.fillStyle = v;
    x.fillRect(0, 0, 64, 128);
    return (waschBild = new THREE.CanvasTexture(c));
  }

  // a lamp's colour as it washes a wall: as saturated as at least a warm white bulb looks, never paler (a white wall)
  function kraeftig(c) {
    const hsl = {};
    c.getHSL(hsl);
    return new THREE.Color().setHSL(hsl.h, Math.max(hsl.s, 0.75), Math.min(hsl.l, 0.6));
  }

  // the state on the thing itself: glowing, open, playing; the label with its words
  function zeigen(v, d) {
    v.d = { ...v.d, ...d };
    if (v.d.amPlan) v.d.geschaetzt = false; // it is where its thing of the plan is, not a guess
    const an = v.d.an, farbe = v.d.farbe ? new THREE.Color(`rgb(${v.d.farbe.join(",")})`) /* the lamp's own colour as HA says it (sRGB) */ : ton.an;
    const text = stand.laeuft.has(v.d.id) ? kurz(v.d.name, 'schaltet …') : kurz(v.d.name, v.d.zustand, v.d.geschaetzt ? 'Platz geschätzt' : null);
    for (const m of zusatz.get(v.d.id) || []) { m.material.emissive.copy(an ? farbe : new THREE.Color(0, 0, 0)); m.material.color.copy(an ? farbe : ton.aus); }
    for (const t of [v, ...(v.mehr || [])]) { // the device and every other thing that is it, all in its live colour
      if (t.kugel) {
        // a spot's lens off is the ceiling's white with a hint of grey, never a grey disc
        t.kugel.material.color.copy(an ? farbe : t.flach ? f.decke.clone().lerp(ton.aus, 0.25) : v.d.aus ? new THREE.Color(v.d.aus) : ton.aus);
        t.kugel.material.emissive.copy(an ? farbe : new THREE.Color(0, 0, 0));
      }
      if (t.schein) {
        t.schein.material.opacity = an ? 0.55 : 0;
        t.schein.material.color.copy(farbe);
      }
      for (const [teil, stark] of [[t.kegel, 0.05], [t.wash, 0.85]]) if (teil) { teil.material.opacity = an ? stark : 0; teil.material.color.copy(teil === t.wash ? kraeftig(farbe) : farbe); }
      if (t.jalousie) { // open: drawn up into its box; shut: down over the window
        const F = t.jalousie, zu = v.d.art === 'rollo' ? !an : false, hoch = zu ? F.hoehe : 0.1;
        t.panzer.scale.y = hoch; t.panzer.position.y = F.unten + F.hoehe - hoch / 2;
      } else if (t.panzer) { const zu = v.d.art === 'rollo' ? !an : false; t.panzer.scale.y = zu ? 1 : 0.15; t.panzer.position.y = (ARTEN_HOEHE[v.d.art] ?? 1.5) + (zu ? 0 : 0.51); }
      t.etikett.userData.text = text;
    }
  }

  // ---- asking Homes, through the Rundgang's server ----
  async function holen() {
    try {
      const r = await fetch('geraete.json', { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.satz || `HTTP ${r.status}`);
      if (stand.erreichbar !== true) erzaehle('homes', { erreichbar: true });
      stand.erreichbar = true;
      if (hinweisText.textContent === UNERREICHBAR) { weggetippt = ''; satz(''); }
      const form = JSON.stringify(j.etagen.map((e) => [e.id, e.raeume, e.grundriss_bild, e.geraete.map((d) => [d.id, d.raum, d.plan_px, d.platz])]));
      stand.werte = new Map(j.etagen.flatMap((e) => e.geraete.map((d) => [d.id, d.zustand])));
      if (form !== bekannt) { bekannt = form; bauen(j); return; }
      for (const e of j.etagen) for (const d of e.geraete) { const v = stand.geraete.get(d.id); if (v && !stand.laeuft.has(d.id)) zeigen(v, d); }
      stand.werte = new Map(j.etagen.flatMap((e) => e.geraete.map((d) => [d.id, d.zustand])));
    } catch (err) {
      if (stand.erreichbar !== false) erzaehle('homes', { erreichbar: false, grund: String(err) });
      stand.erreichbar = false;
      if (hinweis.hidden || hinweisText.textContent === '') zeigeFehlen();
    }
  }

  async function schalten(id) {
    const v = stand.geraete.get(id);
    if (!v || stand.laeuft.has(id)) return null;
    if (!v.d.schaltbar) { // a sensor: what it sees and what it measures (its anzeige, as far as Homes sends them)
      const werte = (v.d.anzeige || []).map((x) => stand.werte && stand.werte.get(x)).filter(Boolean);
      const was = [v.d.zustand, ...werte].filter(Boolean).join(' · ');
      satz(v.d.form === 'sensor' ? `${v.d.name}: ${was}` : `${v.d.name}: ${v.d.zustand} – das lässt sich im Rundgang nicht schalten.`, 5000);
      erzaehle('sensor', { id, satz: hinweisText.textContent });
      return { ok: false, satz: hinweisText.textContent };
    }
    stand.laeuft.add(id);
    zeigen(v, {});
    ziel.textContent = `${v.d.name}: schaltet …`;
    ziel.setAttribute('aria-busy', 'true');
    satz(`${v.d.name}: schaltet …`, 0);
    erzaehle('schalten', { id });
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), ZEIT);
    let antwort;
    try {
      const r = await fetch('schalten', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ geraet: id }), signal: ab.signal });
      const j = await r.json().catch(() => ({}));
      antwort = r.ok ? { ok: true, j } : { satz: j.satz || 'Das hat nicht geklappt.' };
    } catch (err) {
      antwort = { satz: ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Geräte gerade nicht erreichbar' };
    }
    clearTimeout(uhr);
    stand.laeuft.delete(id);
    ziel.removeAttribute('aria-busy');
    let ende;
    if (antwort.ok) {
      zeigen(v, antwort.j.geraet || {});
      erzaehle('geschaltet', { id, an: v.d.an });
      ende = { ok: true, satz: antwort.j.satz || `${v.d.name}: ${v.d.zustand}` };
      satz(ende.satz, 2500);
    } else {
      zeigen(v, {});
      erzaehle('schaltfehler', { id, satz: antwort.satz });
      ende = { ok: false, satz: antwort.satz };
      satz(antwort.satz, 6000);
    }
    zielen(true);
    return ende;
  }

  // lights the plan draws itself (a stair's step lights, treppen.js), each the device id: lit with it, a tap switches it
  const zusatz = new Map(), zusatzTreffer = [];
  function lichter(id, meshes) {
    zusatz.set(id, meshes);
    for (const m of meshes) { m.userData.geraet = id; zusatzTreffer.push(m); }
    const v = stand.geraete.get(id);
    if (v) zeigen(v, {});
  }

  // ---- looking and tapping ----
  const strahl = new THREE.Raycaster(), mittig = new THREE.Vector2(0, 0);
  let gezielt = null;
  function treffer(ndc) {
    strahl.setFromCamera(ndc, kamera);
    strahl.far = 6;
    // only the floor you are on: every floor is drawn (in its band), but you reach into your own
    const sichtbar = [...getroffen, ...zusatzTreffer].filter((o) => { let p = o, hier = false; while (p) { if (p.visible === false) return false; if (p === ich.e.gruppe) hier = true; p = p.parent; } return hier; });
    const t = strahl.intersectObjects(sichtbar, false)[0];
    // the ray passes walls (it is cast against the devices and frames only): one behind a wall is not hit
    return t && sicht([t.point.x, -t.point.z]) ? t.object : null;
  }
  function zielen(neu) {
    const o = treffer(mittig), id = o && o.userData.geraet;
    if (!neu && (id || null) === gezielt) return;
    gezielt = id || null;
    const v = id && stand.geraete.get(id);
    ziel.hidden = !(v && v.d.schaltbar);
    if (v && v.d.schaltbar && !stand.laeuft.has(id)) ziel.textContent = `${v.d.name} schalten`;
  }
  ziel.addEventListener('click', () => gezielt && schalten(gezielt));
  window.addEventListener('keydown', (e) => { if ((e.key === 'e' || e.key === 'Enter') && gezielt) schalten(gezielt); });
  let druck = null;
  welt.addEventListener('pointerdown', (e) => { druck = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  welt.addEventListener('pointerup', (e) => {
    if (!druck || performance.now() - druck.t > 350 || Math.hypot(e.clientX - druck.x, e.clientY - druck.y) > 10) return;
    const rect = welt.getBoundingClientRect();
    const o = treffer(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
    if (o && o.userData.geraet) schalten(o.userData.geraet);
    else if (o && o.userData.foto) fotoZeigen(o.userData.foto, 0);
  });

  function fotoZeigen(hr, i) {
    const n = hr.fotos.length, k = ((i % n) + n) % n;
    erzaehle('foto', { raum: hr.id, nr: k + 1 });
    fotoEl.querySelector('img').src = `foto/${hr.id}/${hr.fotos[k]}`;
    fotoEl.querySelector('img').alt = `Foto: ${hr.name}`;
    fotoEl.querySelector('p').textContent = `${hr.name} · Foto ${k + 1} von ${n}`;
    fotoEl.querySelector('[data-weiter]').hidden = n < 2;
    fotoEl.querySelector('[data-weiter]').onclick = () => fotoZeigen(hr, k + 1);
    fotoEl.hidden = false;
  }
  fotoEl.querySelector('[data-zu]').addEventListener('click', () => { fotoEl.hidden = true; });

  let laufend = null;
  const neuHolen = () => (laufend = laufend || holen().finally(() => { laufend = null; }));
  neuHolen();
  setInterval(neuHolen, TAKT);

  window.rundgangDinge = {
    get erreichbar() { return stand.erreichbar; },
    get geraete() {
      return [...stand.geraete.values()].map((v) => {
        const p = new THREE.Vector3();
        (v.kugel || v.g).getWorldPosition(p);
        // each thing that is it (three spots on one dimmer) and the colour its light shows now; a blind's drawn height
        const lichter = [v, ...(v.mehr || [])].map((t) => (t.kugel ? '#' + t.kugel.material.color.getHexString() : null));
        return { id: v.d.id, x: v.d.x, y: v.d.y, an: v.d.an, geschaetzt: v.d.geschaetzt, zustand: v.d.zustand, form: v.d.form || null, moebel: v.d.moebel || null, hoehe: p.y,
          teile: lichter.length, lichter, wand: !!v.wash, kegel: !!v.kegel, behang: v.jalousie ? +v.panzer.scale.y.toFixed(2) : null, fenster: !!v.jalousie };
      });
    },
    get moebel() { return stand.moebel; },
    get orte() { return stand.orte; },
    // each thing drawn: its name, its label's word, its shape, its seat and top above its floor
    get moebelListe() { return stand.gezeichnet; },
    get fotos() { return stand.fotos; },
    // for the top view (draufsicht.js): the things as placed, whether the person may place them, why a floor's are
    // not from Robert's map; holen asks again (after a place was saved)
    get liste() { return stand.liste; },
    // the devices as placed ({etage, raum, raumName, id, name, art, x, y, ohnePlatz, vonHand}), for the top view's list
    get geraeteListe() { return stand.geraeteListe; },
    // how many things of the walk are device id (a stereo pair: 2), each lit and a tap
    teileVon(id) { const v = stand.geraete.get(id); return v ? 1 + (v.mehr || []).length : 0; },
    get darfStellen() { return stand.darfStellen; },
    get kartenGrund() { return stand.kartenGrund; },
    get robertsKarte() { return stand.robertsKarte; },
    // for „Einrichten“: each floor's plan picture, Homes' rooms of a floor, the one a room of the plan (its index) is
    get grundrissBild() { return stand.grundrissBild || {}; },
    homesRaeume(etage) { return (stand.homesRaeume || {})[etage] || []; },
    // HA's floor a floor of the plan is, and all of HA's floors (for „Ebenen“: which floor a map of Robert's is on)
    homesEtage(etage) { return (stand.homesEtage || {})[etage] || null; },
    get homesEtagen() { return stand.homesEtagen || []; },
    raumVonPlan(etage, i) { return ((stand.raumZu || {})[etage] || new Map()).get(i) || null; },
    lichter,
    // the plan's own lights of a device (a stair's step lights): how many, and whether they glow
    zusatzLichter(id) { return (zusatz.get(id) || []).map((m) => ({ an: m.material.emissive.getHex() !== 0 })); },
    // Robert's Wi-Fi per floor ({gemessen, stufen, px_zu_m, w, h} in his map's pixels) and why a floor has none
    get wlan() { return stand.wlan; },
    get wlanGrund() { return stand.wlanGrund; },
    get wlanIrgendwo() { return Object.values(stand.wlan).some(Boolean); },
    // the layers as this device keeps them, and switching one
    get ebenen() { return { ...ebenen }; },
    ebene,
    get wlanSichtbar() { return [...wlanGruppen].filter(([, g]) => g.visible).map(([id]) => id); },
    // a device's live state for the top view: on, its colour, its words, whether a tap switches it
    zustand(id) { const v = stand.geraete.get(id); return v && { an: v.d.an, farbe: v.d.farbe, zustand: v.d.zustand, schaltbar: !!v.d.schaltbar, laeuft: stand.laeuft.has(id) }; },
    holen: neuHolen,
    // asked again and built anew whatever came (a room's area changed in „Einrichten“)
    neu() { bekannt = ''; return neuHolen(); },
    get gezielt() { return gezielt; },
    // the labels to be seen now (one at most), and their words
    get etiketten() { return gezeigt ? [gezeigt.userData.text ?? gezeigt.userData.wort] : []; },
    // where the label is on the page, for tests: its box and its font size
    get schild() {
      if (!gezeigt || schildEl.hidden) return null;
      const b = schildEl.getBoundingClientRect();
      return { links: b.left, rechts: b.right, oben: b.top, unten: b.bottom, breite: b.width, schrift: parseFloat(getComputedStyle(schildEl).fontSize) };
    },
    schalten,
    // where a device is on the screen now (for a test's tap)
    bildschirm(id) {
      const v = stand.geraete.get(id);
      if (!v) return null;
      const p = new THREE.Vector3();
      (v.kugel || v.g).getWorldPosition(p);
      p.project(kamera);
      const rect = welt.getBoundingClientRect();
      return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, vorn: p.z < 1 };
    },
  };

  // the label as one line beside its thing: the name, what else in small muted words; kept inside the screen,
  // clear of the bars at the top and the floor buttons below
  const anker = new THREE.Vector3();
  let schildText = null;
  function schildZeigen() {
    if (!gezeigt) { schildEl.style.opacity = 0; schildEl.hidden = true; return; }
    gezeigt.getWorldPosition(anker);
    anker.project(kamera);
    if (anker.z > 1) { schildEl.hidden = true; return; }
    const text = gezeigt.userData.text ?? gezeigt.userData.wort;
    if (text !== schildText) {
      const [haupt, ...neben] = text.split(' · ');
      schildEl.textContent = haupt;
      if (neben.length) { const k = document.createElement('small'); k.textContent = neben.join(' · '); schildEl.appendChild(k); }
      schildText = text;
    }
    schildEl.hidden = false;
    const rect = welt.getBoundingClientRect(), w = schildEl.offsetWidth, h = schildEl.offsetHeight, rand = 8;
    const x = Math.min(Math.max(rect.left + ((anker.x + 1) / 2) * rect.width, rand + w / 2), rect.right - rand - w / 2);
    const y = Math.min(Math.max(rect.top + ((1 - anker.y) / 2) * rect.height, rect.top + 100 + h), rect.bottom - 110);
    schildEl.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
    schildEl.style.opacity = 0.94;
  }

  // each frame: labels near you, the device you look at
  // one label at a time: of those near and not behind a wall, the one nearest to where you look; the device you aim at
  // first
  const blick = new THREE.Vector3();
  let gezeigt = null;
  return function schritt() {
    if (wlanEtage !== ich.e) { wlanEtage = ich.e; wlanZeigen(); } // the legend says this floor's
    const puls = 0.3 + 0.25 * Math.sin(performance.now() / 160); // a sensor that sees something pulses
    for (const v of stand.geraete.values()) if (v.puls && v.schein) v.schein.material.opacity = v.d.an ? puls : 0;
    kamera.getWorldDirection(blick);
    const vorn = Math.atan2(-blick.z, blick.x);
    let bestes = null, wert = Infinity;
    for (const g of gruppen.values()) {
      if (!g.visible || g.parent !== ich.e.gruppe) continue; // only the floor you are on
      for (const sp of g.children) {
        if (!sp.userData.etikett || (sp.userData.text ?? sp.userData.wort) === '') continue;
        const [x, y] = sp.userData.ort || [sp.position.x, -sp.position.z], dd = Math.hypot(x - ich.x, y - ich.y);
        const w = Math.abs(Math.atan2(Math.sin(Math.atan2(y - ich.y, x - ich.x) - vorn), Math.cos(Math.atan2(y - ich.y, x - ich.x) - vorn)));
        const v = gezielt && stand.geraete.get(gezielt);
        // a thing behind a wall is not named (owner 2026-12-20: „SENEC Speicher“ on the cellar's corridor wall)
        const s = v && v.etikett === sp ? -1 : dd > NAH || (w > BLICK && dd > 0.6) || !sicht([x, y]) ? Infinity : w + dd * 0.05;
        if (s < wert) { bestes = sp; wert = s; }
      }
    }
    gezeigt = bestes;
    schildZeigen();
    zielen(false);
  };
}
