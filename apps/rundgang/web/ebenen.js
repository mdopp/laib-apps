// „Einrichten › Ebenen“, Robert's maps (owner 2026-12-21: the house model moves out of Homes into the Rundgang, Homes
// ADR 0008): the maps the Rundgang keeps of each robot (kartenablage.go, GET karten), first those on the floor shown,
// then the others, each with its picture, its name, the robot, who put it where (an admin, the Rundgang by itself, or
// nobody yet) and since when the robot no longer reports it. Its floor is chosen at once from the house's floors or
// „keine Etage“ (POST karten/<vacuum>/<id> {etage}: „Speichert …“ under it, then the server's sentence); „Löschen“
// takes a kept map away (DELETE, asked first) until Robert draws it anew. After each change the house is asked again
// (the layer „Roberts Karte“ and the furniture follow the floor's maps). Laying the floor's map on the plan stays the
// buttons below („Karte ausrichten“, „Vorschlag suchen“).
//
// A map Robert reports that lies on no floor yet (no name told the Rundgang one, no admin chose one or „keine Etage“)
// stands at the top of the tab, on every floor, while there is one: „Neue Karte von Robert – welche Etage?“, its
// picture and a chip per floor; one tap puts it there (the same POST; the chip says „Speichert …“, then the server's
// sentence at the top, where it was tapped; a failure in its colour, the chips again) (2026-12-21: Robert's new upstairs map, a number
// without a name, lay on no floor and nobody saw it).
//
// It tells what it does: '[rundgang]' lines `karten` {etage, hier, andere, neu} or {gut: false, satz}, `karte_etage`
// {sauger, karte, etage, gut, satz, wo}, `karte_weg` {sauger, karte, gut, satz}.

import { h, fragen } from './raeume.js';



// a map's name as the family reads it: a name of digits only (the robot gave it none) is „Karte ohne Namen“
export function kartenName(k) {
  return k && /^\d+$/.test(k) ? 'Karte ohne Namen' : `Karte „${k}“`;
}

export function ebenenStarten({ feld, dinge, erzaehle }) {
  const el = feld.querySelector('[data-karten-feld]');
  let E = null, runde = 0;

  async function zeigen(etage, satz) {
    E = etage;
    const meine = ++runde;
    el.hidden = !E;
    if (!E) { el.replaceChildren(); return; }
    const kopf = h('p', { class: 'satz', 'aria-live': 'polite', 'data-karten-satz': true, 'data-art': 'laeuft', text: 'Lädt Roberts Karten …' });
    if (!el.children.length) el.append(h('h3', { text: 'Roberts Karten' }), kopf);
    let j;
    try {
      const r = await fetch('karten', { cache: 'no-store' });
      j = await r.json();
      if (!r.ok) throw new Error(j.satz);
    } catch (err) {
      if (meine !== runde) return;
      el.replaceChildren(h('h3', { text: 'Roberts Karten' }), kopf);
      kopf.textContent = (err && err.message) || 'Roberts Karten lassen sich gerade nicht lesen.'; kopf.dataset.art = 'fehler';
      erzaehle('karten', { gut: false, satz: kopf.textContent, etage: E.id });
      return;
    }
    if (meine !== runde || !E) return; // another floor or tab meanwhile
    liste(j.karten || [], satz);
  }

  function liste(ks, satz) {
    const he = dinge.homesEtage(E.id), hier = ks.filter((k) => he && k.etage === he.id), andere = ks.filter((k) => !hier.includes(k));
    const neu = ks.filter((k) => !k.etage && k.von !== 'admin' && (!k.fehlt || k.fehlt.startsWith('0001')));
    erzaehle('karten', { etage: E.id, hier: hier.length, andere: andere.length, neu: neu.length });
    const teile = [...neu.map(neueKarte), h('h3', { text: 'Roberts Karten' })];
    if (!ks.length) teile.push(h('p', { class: 'leise', 'data-keine-karten': true, text: 'Der Rundgang hat noch keine Karte von Robert. Sobald Robert putzt, kommt seine Karte von selbst.' }));
    else {
      if (!he) teile.push(h('p', { class: 'leise', text: 'Dieses Geschoss kennt Home Assistant nicht – ihm lässt sich keine Karte zuordnen.' }));
      teile.push(h('h4', { text: `Auf diesem Geschoss (${hier.length})` }));
      if (he && !hier.length) teile.push(h('p', { class: 'leise', 'data-hier-leer': true, text: 'Noch keine Karte von Robert auf diesem Geschoss – wähl unten bei einer Karte dieses Geschoss aus.' }));
      teile.push(h('div', { class: 'karten', 'data-karten-hier': true }, ...hier.map(zeile)));
      if (andere.length) teile.push(h('h4', { text: `Andere Karten (${andere.length})` }), h('div', { class: 'karten', 'data-karten-andere': true }, ...andere.map(zeile)));
    }
    el.replaceChildren(...teile);
    if (satz) { const z = el.querySelector(`[data-karte="${CSS.escape(satz.wo)}"] .satz`); if (z) { z.textContent = satz.text; z.dataset.art = 'fertig'; } }
  }

  function zeile(k) {
    const name = kartenName(k.karte), etagen = dinge.homesEtagen;
    const ort = etagen.find((x) => x.id === k.etage);
    const wer = k.von === 'admin' ? 'von einem Admin' : 'vom Rundgang selbst';
    const zeilen = [`${k.sauger_name || k.sauger} · ${k.etage ? `${ort ? ort.name : k.etage}, ${wer} ${k.von === 'admin' ? 'gelegt' : 'zugeordnet'}` : k.von === 'admin' ? `${wer} auf keine Etage gelegt` : 'noch keiner Etage zugeordnet'}`];
    if (k.fehlt && !k.fehlt.startsWith('0001')) zeilen.push(`Robert meldet sie seit ${new Date(k.fehlt).toLocaleDateString('de-DE')} nicht mehr; nach 14 Tagen ist sie weg.`);
    const satz = h('p', { class: 'satz', 'aria-live': 'polite' });
    const wahl = h('select', { 'data-karte-etage': true, 'aria-label': `Etage für ${name}` },
      ...etagen.map((x) => h('option', { value: x.id, text: x.name || x.id, selected: x.id === k.etage })),
      ...(k.etage && !ort ? [h('option', { value: k.etage, text: k.etage, selected: true })] : []),
      h('option', { value: '', text: 'keine Etage', selected: !k.etage }));
    const url = `karten/${encodeURIComponent(k.sauger)}/${encodeURIComponent(k.id)}`;
    wahl.addEventListener('change', async () => {
      const etage = wahl.value;
      const { ok, j } = await fragen(wahl, 'Speichert …', satz, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etage }) });
      erzaehle('karte_etage', { sauger: k.sauger, karte: k.karte, etage, gut: ok, satz: j.satz });
      if (!ok) { wahl.value = k.etage; return; }
      await nachher(k, j.satz);
    });
    const weg = h('button', { 'data-karte-weg': true, text: 'Löschen', onclick: async () => {
      if (!confirm(`${name} von ${k.sauger_name || k.sauger} löschen? Zeichnet Robert sie neu, ist sie wieder da.`)) return;
      const { ok, j } = await fragen(weg, 'Löscht …', satz, url, { method: 'DELETE' });
      erzaehle('karte_weg', { sauger: k.sauger, karte: k.karte, gut: ok, satz: j.satz });
      if (ok) await nachher(null, j.satz);
    } });
    return h('div', { class: 'karte', 'data-karte': `${k.sauger}/${k.id}` },
      h('img', { src: k.bild, alt: `${name} von ${k.sauger_name || k.sauger}`, loading: 'lazy' }),
      h('div', {}, h('b', { text: name }), ...zeilen.map((z) => h('small', { text: z })),
        h('span', { class: 'knoepfe' }, h('label', {}, 'Etage ', wahl), weg), satz));
  }

  // a map on no floor yet, at the top: one chip per floor, one tap puts it there
  function neueKarte(k) {
    const wer = k.sauger_name || k.sauger, satz = h('p', { class: 'satz', 'aria-live': 'polite' });
    const url = `karten/${encodeURIComponent(k.sauger)}/${encodeURIComponent(k.id)}`;
    const chips = dinge.homesEtagen.map((x) => {
      const b = h('button', { class: 'chip', 'data-neue-etage': x.id, 'aria-pressed': 'false', text: x.name || x.id, onclick: async () => {
        chips.forEach((c) => { c.disabled = true; });
        b.setAttribute('aria-pressed', 'true');
        const { ok, j } = await fragen(b, 'Speichert …', satz, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etage: x.id }) });
        erzaehle('karte_etage', { sauger: k.sauger, karte: k.karte, etage: x.id, gut: ok, satz: j.satz, wo: 'neu' });
        chips.forEach((c) => { c.disabled = false; });
        if (!ok) { b.setAttribute('aria-pressed', 'false'); return; }
        await nachher(null, `Gespeichert: ${kartenName(k.karte)} von ${wer} liegt jetzt auf „${x.name || x.id}“.`); // said at the top, where it was tapped
      } });
      return b;
    });
    return h('div', { class: 'neue-karte', role: 'group', 'data-neue-karte': `${k.sauger}/${k.id}`, 'aria-label': `Neue Karte von ${wer}` },
      h('img', { src: k.bild, alt: `${kartenName(k.karte)} von ${wer}`, loading: 'lazy' }),
      h('div', {}, h('b', { text: `Neue Karte von ${wer} – welche Etage?` }),
        h('small', { text: `${kartenName(k.karte)}. Tipp das Geschoss an, auf dem ${wer} sie gezeichnet hat.` }),
        h('span', { class: 'chips' }, ...chips), satz));
  }

  // after a change: the house again (its layer and furniture), then the list, the sentence at the map (or at the top)
  async function nachher(k, text) {
    await dinge.neu();
    if (!E) return;
    await zeigen(E, k ? { wo: `${k.sauger}/${k.id}`, text } : null);
    if (!k) { const z = el.querySelector('[data-karten-satz]') || h('p', { class: 'satz', 'data-karten-satz': true }); z.textContent = text; z.dataset.art = 'fertig'; el.querySelector('h3').after(z); }
  }

  return { zeigen };
}
