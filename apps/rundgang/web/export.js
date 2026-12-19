// The house as a 3D file (owner 2026-12-19: „in was für ein Modell-Format … damit es weiter genutzt werden kann“): an
// admin's „Als 3D-Datei speichern“ in the top view writes glTF 2.0 binary (haus-<datum>.glb), built here from the very
// scene the page shows: the walls with their openings, the floors, ceilings and stairs, each thing in its shape and
// colours, each device. One node per floor, room and thing, named in German; metres, Y up (the plan's x is x, its y
// is -z); each node's extras say its floor, room, Home Assistant's area and device. The garden, the sky, the
// shadows and the labels are not in it. It opens in Blender, online viewers and Windows' 3D Viewer. haus.json stays
// the source: the file is made anew from it each time.
//
// What the page tagged (rundgang.js, dinge.js: `userData.gltf`) is taken: {teil: boden|decke|wand|treppe, raum?} on a
// mesh, {teil: ding|geraet, name, raum, bereich, geraet, form} on a thing's group. '[rundgang] export' tells.

export function exportStarten({ THREE, haus, erzaehle, raumName }) {
  const knopf = document.querySelector('[data-glb]'), status = document.querySelector('#draufsicht [role=status]');
  if (!knopf) return;
  const stoffe = new Map(), schwarz = new THREE.Color(0, 0, 0);
  // a material as glTF's: its colour (a pattern's base colour), its transparency and sides, no pictures
  const stoff = (m) => {
    if (Array.isArray(m)) return m.map(stoff);
    if (!stoffe.has(m.uuid)) {
      const farbe = m.map && m.userData.farbe ? new THREE.Color(m.userData.farbe) : m.color ? m.color.clone() : new THREE.Color(1, 1, 1);
      stoffe.set(m.uuid, new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.85, metalness: 0, side: m.side,
        transparent: !!m.transparent && m.opacity < 1, opacity: m.opacity ?? 1, emissive: m.emissive ? m.emissive.clone() : schwarz }));
    }
    return stoffe.get(m.uuid);
  };
  const extras = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
  const knoten = (name, daten = {}) => { const g = new THREE.Group(); g.name = name; g.userData = extras(daten); return g; };
  // a copy of a mesh, placed relative to `zu` (its world matrix inverted), without its edge lines
  const kopie = (mesh, zu) => {
    const k = new THREE.Mesh(mesh.geometry, stoff(mesh.material));
    k.matrixAutoUpdate = false;
    k.matrix.copy(zu.clone().invert().multiply(mesh.matrixWorld));
    k.matrix.decompose(k.position, k.quaternion, k.scale);
    k.matrixAutoUpdate = true;
    return k;
  };

  function bauen() {
    const wurzel = knoten('Haus', { quelle: 'Rundgang', einheit: 'm', achsen: 'x = Plan x, y = Höhe, z = −Plan y' });
    const zahl = { etagen: 0, raeume: 0, dinge: 0, geraete: 0, waende: 0, netze: 0 };
    const eins = new THREE.Matrix4();
    for (const e of haus.etagen) {
      if (!e.gruppe) continue;
      e.gruppe.updateMatrixWorld(true);
      const etage = knoten(e.name, { etage: e.id, boden_m: e.boden });
      const raeume = e.raeume.map((r, i) => knoten(`Raum ${raumName(r.name)}`, { etage: e.id, raum: r.name, bereich: (e.roh.raeume[i] || {}).bereich, begehbar: r.begehbar }));
      const waende = knoten('Wände', { etage: e.id }), treppen = knoten('Treppen', { etage: e.id }), lose = knoten('Geräte ohne Raum', { etage: e.id });
      const raumNamens = (n) => raeume[e.raeume.findIndex((r) => r.name === n)];
      const gehen = (o) => {
        const t = o.userData.gltf;
        if (t && (t.teil === 'ding' || t.teil === 'geraet')) { // a thing: one node at its place, its pieces inside
          const n = knoten(t.name || 'Ding', { etage: e.id, raum: t.raum, bereich: t.bereich, geraet: t.geraet, form: t.form, art: t.art, einrichtung: t.einrichtung || null });
          n.matrix.copy(o.matrixWorld);
          n.matrix.decompose(n.position, n.quaternion, n.scale);
          const teile = o.isMesh ? [o] : [];
          o.traverse((c) => { if (c !== o && c.isMesh && !c.userData.ohneExport) teile.push(c); });
          for (const c of teile) { n.add(kopie(c, o.matrixWorld)); zahl.netze++; }
          (raumNamens(t.raum) || lose).add(n);
          zahl[t.teil === 'ding' ? 'dinge' : 'geraete']++;
          return;
        }
        if (t && o.isMesh) {
          const k = kopie(o, eins);
          zahl.netze++;
          if (t.teil === 'wand') { k.name = t.glas ? `Glas ${t.wand}` : `Wand ${t.wand}`; waende.add(k); zahl.waende++; }
          else if (t.teil === 'treppe') { k.name = 'Treppe'; k.userData = extras({ nach: t.ziel }); treppen.add(k); }
          else if (raeume[t.raum]) { k.name = t.teil === 'boden' ? 'Boden' : 'Decke'; raeume[t.raum].add(k); }
        }
        for (const c of o.children) gehen(c);
      };
      gehen(e.gruppe);
      for (const r of raeume) if (r.children.length) { etage.add(r); zahl.raeume++; }
      for (const g of [waende, treppen, lose]) if (g.children.length) etage.add(g);
      wurzel.add(etage);
      zahl.etagen++;
    }
    return { wurzel, zahl };
  }

  let laeuft = false;
  knopf.addEventListener('click', async () => {
    if (laeuft) return;
    laeuft = true;
    const text = knopf.textContent;
    knopf.textContent = 'Speichert …';
    knopf.setAttribute('aria-busy', 'true');
    const sagen = (satz, art) => { if (status) { status.textContent = satz; status.dataset.art = art || ''; } };
    sagen('Die 3D-Datei wird gebaut …');
    try {
      await new Promise((r) => setTimeout(r, 30)); // the button's „Speichert …“ shows before the work
      const { wurzel, zahl } = bauen();
      const glb = await new THREE.GLTFExporter().parseAsync(wurzel, { binary: true, onlyVisible: false, trs: true });
      const name = `haus-${new Date().toISOString().slice(0, 10)}.glb`, a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      erzaehle('export', { datei: name, bytes: glb.byteLength, ...zahl });
      sagen(`Gespeichert: ${name} (${(glb.byteLength / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB). Öffnet sich in Blender oder jedem glTF-Betrachter.`);
    } catch (err) {
      erzaehle('fehler', { grund: 'export ' + String(err) });
      sagen('Die 3D-Datei ließ sich nicht bauen. Lade die Seite neu und versuch es noch einmal.', 'fehler');
    }
    knopf.textContent = text;
    knopf.removeAttribute('aria-busy');
    laeuft = false;
  });
}
