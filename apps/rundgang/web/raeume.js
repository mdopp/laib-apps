// A room's sheet on the map (blatt.js; owner 2026-12-22: everything at one place, the map in the middle): under its
// devices, for everyone its photos (a tap shows one big), and for an admin what the room is — the name it is shown by
// and the area of Home Assistant it is (POST raum, kept over the plan in raeume.json), adding and deleting its photos
// and panoramas (POST foto/<area>, a photo taken or chosen, made
// a JPEG of at most 4096 pixels in the browser first; DELETE foto/<area>/<id> one of the Rundgang's; Homes' own until
// they came over are shown, not deleted here), and „Möbel erkennen“ on its newest photos (POST erkennen/start, the
// step while it runs from GET erkennen, then one list: each thing „Stimmt“ / „Stimmt nicht“ / „Umbenennen“, a lamp
// or blind the models saw asked which device it is). Every button says what it does while it does it, and how it
// ended, in a sentence.
//
// It tells what it does: '[rundgang]' lines `raum` {etage, raum, bereich}, `raum_gespeichert` {gut, satz},
// `foto_hoch` {gut, satz, raum}, `foto_weg` {gut, raum}, `erkennen` {gut, satz, raum, fotos}, `erkennen_fertig`
// {raum, dinge}, `erkennen_wort` {tun, gut}.

const ZEIT = 15000; // ms a request may take
const FOTO_KANTE = 4096; // px a photo is made at most in the browser (the server keeps 2048, a panorama 4096)
const TAKT = 2000; // ms between two looks at a running recognition

import { planName, raumName } from './plan.js';

// h: an element with its attributes (text: its words, on…: a handler) and children
export const h = (tag, attrs = {}, ...kinder) => {
  const x = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') x.textContent = v;
    else if (k.startsWith('on')) x.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) x.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kinder) if (k) x.append(k);
  return x;
};
// a button's request: „… läuft“ on it (a choice keeps its options: the line says it), an honest end in its own line
// (ebenen.js too)
export async function fragen(knopf, laeuftText, zeile, url, init = {}) {
  knopf.disabled = true; knopf.setAttribute('aria-busy', 'true');
  const wahl = knopf.tagName === 'SELECT', alt = knopf.textContent;
  if (!wahl) knopf.textContent = laeuftText;
  zeile.textContent = wahl ? laeuftText : ''; if (wahl) zeile.dataset.art = 'laeuft'; else delete zeile.dataset.art;
  const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), ZEIT * 4);
  let j = {}, ok = false;
  try {
    const r = await fetch(url, { ...init, signal: ab.signal });
    j = await r.json().catch(() => ({}));
    ok = r.ok;
    if (!ok) j.satz = j.satz || 'Das hat nicht geklappt.';
  } catch {
    j = { satz: ab.signal.aborted ? 'Keine Antwort – versuch es gleich noch einmal.' : 'Der Rundgang ist gerade nicht erreichbar.' };
  }
  clearTimeout(uhr);
  knopf.disabled = false; knopf.removeAttribute('aria-busy'); if (!wahl) knopf.textContent = alt;
  zeile.textContent = j.satz || ''; zeile.dataset.art = ok ? 'fertig' : 'fehler';
  return { ok, j };
}

export function raeumeStarten({ dinge, erzaehle, alsJpeg, foto, benannt = () => {} }) {
  let el = null, E = null, i = -1, hr = null, laeuft = null, admin = false;

  // zeigen: room index of floor etage into the element ziel (null: nothing); darf: an admin's parts too
  function zeigen(etage, index, ziel = el, darf = admin) {
    E = etage; i = index; el = ziel; admin = darf;
    clearTimeout(laeuft);
    if (!el) return;
    el.replaceChildren();
    if (!E || i < 0) return;
    const r = E.raeume[i], roh = E.roh.raeume[i] || {};
    hr = dinge.raumVonPlan(E.id, i);
    erzaehle('raum', { etage: E.id, raum: r.name, bereich: hr ? hr.id : null, admin });
    if (!admin) { if (hr) fotosZeigen(); return; }
    // the name and the area
    const nameEl = h('input', { 'data-raum-name': true, value: roh.anzeige || '', placeholder: raumName(r.name), maxlength: 60, 'aria-label': 'Name des Raums' });
    const wahl = h('select', { 'data-raum-bereich': true, 'aria-label': 'Bereich in Home Assistant' },
      h('option', { value: '', text: roh.bereich ? `wie im Plan` : 'von selbst zugeordnet' }),
      ...dinge.homesRaeume(E.id).map((x) => h('option', { value: x.id, text: x.name, selected: roh.bereich === x.id })),
      h('option', { value: '-', text: 'keiner' }));
    const satz = h('p', { class: 'satz', 'aria-live': 'polite', 'data-raum-satz': true });
    const speichern = h('button', { 'data-raum-speichern': true, text: 'Speichern', onclick: async () => {
      const q = { etage: E.id, raum: roh.schluessel || r.name, anzeige: nameEl.value.trim(), bereich: wahl.value };
      const { ok, j } = await fragen(speichern, 'Speichert …', satz, 'raum', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) });
      erzaehle('raum_gespeichert', { gut: ok, satz: j.satz, etage: E.id, raum: q.raum });
      if (!ok) return;
      roh.anzeige = q.anzeige || undefined; r.anzeige = q.anzeige || null; // the walk's names follow; the plan's own after a reload
      if (q.bereich === '-') delete roh.bereich; else if (q.bereich) roh.bereich = q.bereich;
      await dinge.neu(); // Homes' room for it again: its devices and photos
      benannt(E, i); // the sheet's title says the new name
      zeigen(E, i);
      el.querySelector('[data-raum-satz]').textContent = j.satz; el.querySelector('[data-raum-satz]').dataset.art = 'fertig';
    } });
    // seldom: name and area wait behind one button
    const felder = h('div', { class: 'felder', hidden: true, 'data-raum-felder': true }, h('label', {}, 'Name ', nameEl), h('label', {}, 'Bereich in Home Assistant ', wahl), h('div', { class: 'tun' }, speichern));
    const aendern = h('button', { 'data-raum-aendern': true, text: 'Raum ändern', 'aria-expanded': 'false', onclick: () => {
      felder.hidden = !felder.hidden;
      aendern.setAttribute('aria-expanded', String(!felder.hidden));
      if (!felder.hidden) nameEl.focus();
    } });
    const seltenes = h('div', {}, h('div', { class: 'tun' }, aendern), felder, satz);
    if (!hr) {
      // the room of this floor that holds the shared area, by its name on the map
      const j = roh.bereich ? E.raeume.findIndex((_, k) => (dinge.raumVonPlan(E.id, k) || {}).id === roh.bereich) : -1;
      const geteilt = j >= 0 && planName({ ...E.raeume[j], anzeige: (E.roh.raeume[j] || {}).anzeige || E.raeume[j].anzeige });
      el.append(h('p', { class: 'unter', 'data-ohne-bereich': true, text: geteilt
        ? `Seine Fotos und „Möbel erkennen“ stehen bei „${geteilt}“ – beide Räume sind in Home Assistant ein Bereich.`
        : 'Dieser Raum gehört noch zu keinem Bereich in Home Assistant – unter „Raum ändern“ wählst du einen, dann bekommt er Fotos und Geräte.' }), seltenes);
      return;
    }
    fotosZeigen();
    erkennenZeigen();
    el.append(seltenes);
  }

  // ---- the photos ----
  function fotosZeigen() {
    const fotos = hr.fotos || []; // the Rundgang's own, each may be deleted
    const satz = h('p', { class: 'satz', 'aria-live': 'polite', 'data-foto-satz': true });
    const liste = h('div', { class: 'fotos', 'data-fotos': true }, ...fotos.map((id) => {
      const bild = h('img', { src: `foto/${encodeURIComponent(hr.id)}/${encodeURIComponent(id)}?klein=1`, alt: 'Foto des Raums', loading: 'lazy', onclick: () => foto(hr, fotos.indexOf(id), planName({ ...E.raeume[i], anzeige: (E.roh.raeume[i] || {}).anzeige || E.raeume[i].anzeige })) });
      if (!admin) return h('figure', { 'data-foto': id }, bild);
      const weg = h('button', { class: 'weg', 'aria-label': 'Foto löschen', 'data-foto-weg': id, text: '×', onclick: async () => {
        if (!confirm('Dieses Foto löschen?')) return;
        const { ok } = await fragen(weg, '…', satz, `foto/${encodeURIComponent(hr.id)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
        erzaehle('foto_weg', { gut: ok, raum: hr.id });
        if (ok) await neuZeigen();
      } });
      return h('figure', { 'data-foto': id }, bild, weg);
    }));
    const datei = h('input', { type: 'file', accept: 'image/*', hidden: true, 'data-foto-datei': true });
    const knopf = h('label', { class: 'knopf', 'data-foto-hoch': true }, fotos.length ? 'Foto hinzufügen' : 'Erstes Foto machen', datei);
    datei.addEventListener('change', async () => {
      const f = datei.files[0];
      datei.value = '';
      if (!f) return;
      knopf.setAttribute('aria-busy', 'true');
      satz.textContent = 'Lädt das Foto hoch …'; satz.dataset.art = 'laeuft';
      const body = await alsJpeg(f, FOTO_KANTE);
      const fake = { disabled: false, setAttribute() {}, removeAttribute() {}, textContent: '' };
      const { ok, j } = await fragen(fake, '', satz, `foto/${encodeURIComponent(hr.id)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
      knopf.removeAttribute('aria-busy');
      erzaehle('foto_hoch', { gut: ok, satz: j.satz, raum: hr.id, panorama: !!j.panorama });
      if (ok) await neuZeigen(j.panorama ? 'Panorama gespeichert.' : 'Foto gespeichert.');
    });
    if (!admin) { if (fotos.length) el.append(h('h3', { text: `Fotos (${fotos.length})` }), liste); return; }
    el.append(h('h3', { text: `Fotos (${fotos.length})` }), liste, h('div', { class: 'tun' }, knopf), satz);
  }
  async function neuZeigen(satz) {
    await dinge.neu();
    zeigen(E, i);
    if (satz) { const z = el.querySelector('[data-foto-satz]'); if (z) { z.textContent = satz; z.dataset.art = 'fertig'; } }
  }

  // ---- „Möbel erkennen“ ----
  function erkennenZeigen() {
    const fotos = hr.fotos || [];
    const teil = h('section', { 'data-erkennen-teil': true });
    const satz = h('p', { class: 'satz', 'aria-live': 'polite', 'data-erkennen-satz': true });
    const liste = h('div', { 'data-erkennen-liste': true });
    const start = h('button', { 'data-erkennen': true, text: 'Möbel erkennen', disabled: !fotos.length, onclick: async () => {
      const ids = fotos.slice(-6);
      const { ok, j } = await fragen(start, 'Startet …', satz, 'erkennen/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raum: hr.id, fotos: ids }) });
      erzaehle('erkennen', { gut: ok, satz: j.satz, raum: hr.id, fotos: ids.length });
      if (ok) verfolgen(start, satz, liste);
    } });
    teil.append(h('h3', { text: 'Möbel erkennen' }), h('p', { class: 'unter', text: fotos.length ? 'Die Modelle der Box schauen sich die neuesten Fotos an und sagen, was im Raum steht.' : 'Mach erst ein Foto des Raums.' }), h('div', { class: 'tun' }, start), satz, liste);
    el.append(teil);
    lesen(start, satz, liste);
  }
  // the results and, while one runs, its step; again every TAKT until it ended
  async function lesen(start, satz, liste) {
    let j;
    try {
      const r = await fetch('erkennen', { cache: 'no-store' });
      j = await r.json();
      if (!r.ok) throw new Error(j.satz);
    } catch (err) { satz.textContent = 'Die Ergebnisse lassen sich gerade nicht lesen.'; satz.dataset.art = 'fehler'; return null; }
    const raum = (j.raeume || {})[hr.id];
    if (j.stand && j.stand.raum === hr.id) {
      start.disabled = true;
      satz.dataset.art = 'laeuft';
      satz.textContent = j.stand.ordnet ? 'Führt die Listen der Modelle zusammen …' : j.stand.laedt ? `Lädt ${j.stand.name} …` : `${j.stand.name} schaut sich ${j.stand.fotos} Fotos an (${j.stand.i} von ${j.stand.n}) …`;
    } else if (j.stand) {
      start.disabled = true; satz.textContent = 'Es läuft gerade eine Erkennung in einem anderen Raum.';
    } else if (!j.kann) { start.disabled = true; satz.textContent = 'Auf der Box läuft kein Sprachmodell – Möbel erkennen geht gerade nicht.'; }
    listeZeigen(liste, raum);
    return j;
  }
  async function verfolgen(start, satz, liste) {
    const j = await lesen(start, satz, liste);
    if (!E || !hr || !el || !el.isConnected) return;
    if (j && j.stand) { laeuft = setTimeout(() => verfolgen(start, satz, liste), TAKT); return; }
    start.disabled = false;
    const n = ((j && j.raeume && j.raeume[hr.id]) || { dinge: [] }).dinge.length;
    satz.textContent = n ? `Fertig: ${n} Dinge erkannt. Sag bei jedem, ob es stimmt.` : 'Fertig, aber die Modelle haben nichts erkannt.';
    satz.dataset.art = 'fertig';
    erzaehle('erkennen_fertig', { raum: hr.id, dinge: n });
  }
  // after a word the list is read again; the answer's sentence stays at the row it was given at
  async function nachWort(liste, wo, j) {
    await lesen({}, document.createElement('p'), liste);
    const z = liste.querySelector(`[${wo}] .satz`);
    if (z) { z.textContent = j.satz || 'Gemerkt.'; z.dataset.art = 'fertig'; }
  }
  function listeZeigen(liste, raum) {
    liste.replaceChildren();
    if (!raum) return;
    for (const m of raum.modelle || []) if (m.fehler) liste.append(h('p', { class: 'unter', text: `${m.name}: ${{ fehlt: 'auf der Box nicht da', besetzt: `die Grafikkarte war besetzt${m.wer ? ` (${m.wer})` : ''}`, zeit: 'hat zu lange gebraucht', kaputt: 'gab keine lesbare Liste' }[m.fehler] || m.fehler}.` }));
    for (const d of raum.dinge || []) {
      const zeile = h('p', { class: 'satz', 'aria-live': 'polite' });
      const wort = async (knopf, tun, extra = {}) => {
        const { ok, j } = await fragen(knopf, '…', zeile, 'erkennen/wort', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raum: hr.id, name: d.name, tun, ...extra }) });
        erzaehle('erkennen_wort', { tun, gut: ok, raum: hr.id });
        if (ok) await nachWort(liste, `data-ding="${CSS.escape(extra.neu || d.name)}"`, j);
      };
      const ja = h('button', { 'aria-pressed': String(d.urteil === 'ja'), text: 'Stimmt', onclick: () => wort(ja, 'urteil', { urteil: 'ja' }) });
      const nein = h('button', { 'aria-pressed': String(d.urteil === 'nein'), text: 'Stimmt nicht', onclick: () => wort(nein, 'urteil', { urteil: 'nein' }) });
      const um = h('button', { text: 'Umbenennen', onclick: () => {
        const neu = prompt('Wie heißt es richtig?', d.name);
        if (neu != null && neu.trim() && neu.trim() !== d.name) wort(um, 'umbenennen', { neu: neu.trim() });
      } });
      const von = d.sicher ? 'beide Modelle' : (d.von || []).join(', ') || 'von Hand';
      liste.append(h('div', { class: 'ding', 'data-ding': d.name }, h('span', {}, h('b', { text: d.name }), h('small', { text: ` ${d.sicher ? '' : 'vermutet · '}${von}` })), h('span', { class: 'chips' }, ja, nein, um), zeile));
    }
    for (const v of (raum.verbindungen || []).filter((x) => x.frage && !x.still)) { // which device a lamp or blind is
      const zeile = h('p', { class: 'satz', 'aria-live': 'polite' });
      const wahl = async (knopf, geraet) => {
        const { ok, j } = await fragen(knopf, '…', zeile, 'erkennen/wort', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raum: hr.id, name: v.ding, tun: 'verbinden', geraet }) });
        erzaehle('erkennen_wort', { tun: 'verbinden', gut: ok, raum: hr.id });
        if (ok) { await dinge.neu(); await nachWort(liste, `data-ding="${CSS.escape(v.ding)}"`, j); }
      };
      const chips = [...v.wahl.map((k) => { const b = h('button', { text: k.name, onclick: () => wahl(b, k.id) }); return b; })];
      const keine = h('button', { text: 'keine davon', onclick: () => wahl(keine, 'keine') });
      liste.append(h('div', { class: 'frage', 'data-frage': v.ding }, h('p', { text: `Welches Gerät ist ${v.artikel || ''} ${v.ding}?`.replace(/\s+/g, ' ') }), h('span', { class: 'chips' }, ...chips, keine), zeile));
    }
  }

  return { zeigen, get raum() { return hr ? hr.id : null; } };
}
