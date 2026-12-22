// The walk through the made-up demo house (demo/haus.json), as a person on a
// phone meets it: it starts in a room, walking moves, a wall stops, a door lets
// through, the stair changes the floor, no script error, a picture that is not
// one colour. The page tells what it does ('[rundgang]' lines); the tests read
// those and window.rundgang.
const { test, expect } = require('@playwright/test');

let fehler, log;
test.beforeEach(async ({ page }) => {
  fehler = [];
  log = [];
  page.on('pageerror', (e) => fehler.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') fehler.push(m.text());
    const t = m.text();
    if (t.startsWith('[rundgang] ')) log.push(JSON.parse(t.slice('[rundgang] '.length)));
  });
  await page.goto('/');
  await page.waitForFunction(() => window.rundgang && window.rundgang.raum, null, { timeout: 15_000 });
});
test.afterEach(() => expect(fehler, 'script errors').toEqual([]));

const rg = (page) => page.evaluate(() => ({ ...window.rundgang.position, etage: window.rundgang.etage, raum: window.rundgang.raum, lauf: window.rundgang.lauf }));
const setze = (page, wo) => page.evaluate((w) => window.rundgang.setze(w), wo);
async function halte(page, taste, ms) {
  await page.keyboard.down(taste);
  await page.waitForTimeout(ms);
  await page.keyboard.up(taste);
}
// walk forward until the page says so (a slow machine draws few frames: time alone is no measure)
async function geheBis(page, bedingung, timeout = 15_000) {
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(bedingung, null, { timeout, polling: 50 });
  } finally {
    await page.keyboard.up('w');
  }
}
const ereignisse = (name) => log.filter((l) => l.ereignis === name);

test('ablauf:A-25 starts inside a room at eye height and walking forward moves', async ({ page }) => {
  const a = await rg(page);
  expect(a.etage).toBe('erdgeschoss');
  expect(a.raum).toBe('wohnzimmer');
  expect(a.auge - a.boden).toBeCloseTo(1.65, 2);
  expect(ereignisse('start')).toHaveLength(1);
  expect(ereignisse('start')[0]).toMatchObject({ etagen: 3, raum: 'wohnzimmer' });
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Wohnzimmer');

  await setze(page, { x: 1.0, y: 1.0, blick: 0 });
  await halte(page, 'w', 1000);
  const b = await rg(page);
  const weg = Math.hypot(b.x - 1.0, b.y - 1.0);
  expect(weg).toBeGreaterThan(0.3);
  expect(weg).toBeLessThan(2.2); // walking pace, 1.4 m/s
  expect(Math.abs(b.x - 1.0)).toBeLessThan(0.01); // forward with blick 0 is to the back (+y), straight
  expect(b.lauf - a.lauf).toBeCloseTo(weg, 1);
});

test('ablauf:A-26 a wall stops you, a door lets you through', async ({ page }) => {
  // the front wall: its face at y 0.2, a person is 0.2 wide each way
  await setze(page, { x: 0.8, y: 2.0, blick: 180 });
  await geheBis(page, () => window.rundgang.position.y < 0.45);
  await halte(page, 'w', 800);
  let p = await rg(page);
  expect(p.y).toBeGreaterThan(0.39);
  expect(p.y).toBeLessThan(0.45);
  expect(ereignisse('wand').map((w) => w.wand)).toContain('vorn');

  // the wall to the back rooms where it has no door: still in the living room
  await setze(page, { x: 2.4, y: 3.0, blick: 0 });
  await geheBis(page, () => window.rundgang.position.y > 3.7);
  await halte(page, 'w', 800);
  p = await rg(page);
  expect(p.raum).toBe('wohnzimmer');
  expect(p.y).toBeLessThan(3.76);

  // its door at x 1.5: into the kitchen
  await setze(page, { x: 1.5, y: 3.0, blick: 0 });
  await geheBis(page, () => window.rundgang.position.y > 4.5);
  p = await rg(page);
  expect(p.raum).toBe('küche');
  expect(ereignisse('raum').map((r) => r.name)).toContain('küche');
});

// the eye in every frame, recorded in the page (a slow machine draws few frames: the page's own clock)
const augeAufzeichnen = (page) => page.evaluate(() => {
  window.augen = [];
  const mal = (t) => { window.augen.push({ t, auge: window.rundgang.position.auge, flaeche: window.rundgang.position.flaeche }); window.augenId = requestAnimationFrame(mal); };
  window.augenId = requestAnimationFrame(mal);
});
const augen = (page) => page.evaluate(() => { cancelAnimationFrame(window.augenId); return window.augen; });
// standing still on what you stand on: the eye at its height plus 1.65 within 2 cm
async function stehtAuf(page) {
  await page.waitForTimeout(400);
  const p = await rg(page);
  expect(Math.abs(p.auge - (p.flaeche + 1.65)), `Auge ${p.auge} über ${p.flaeche}`).toBeLessThan(0.02);
  return p;
}

test('ablauf:A-27 the stair is walked: step by step the eye rises, slower, without a jump; the open side holds you; at the top the floor above', async ({ page }, info) => {
  const t = await page.evaluate(() => window.rundgang.treppen);
  expect(t.map((x) => [x.von, x.nach, x.quelle, x.laeufe.length, x.podeste.length])).toEqual([['keller', 'erdgeschoss', 'plan', 2, 1], ['erdgeschoss', '1_og', 'plan', 2, 1]]);
  expect(await page.evaluate(() => window.rundgang.sichtbar)).toEqual(['keller', 'erdgeschoss', '1_og']); // all drawn, each in its band
  const start = ereignisse('start').at(-1);
  expect(start.treppenteile.stufen).toBeGreaterThan(20);
  expect(start.treppenteile.handlaeufe).toBeGreaterThan(5);
  expect(start.treppenteile.deckel).toBe(1); // only the top stairwell is closed above

  // up the first flight from the hall: each tread 1.3/7 m higher, the eye with it
  await setze(page, { x: 5.575, y: 4.3, blick: 0 });
  await augeAufzeichnen(page);
  await geheBis(page, () => (window.rundgang.position.teil || {}).stufe >= 5);
  const kurven = await augen(page);
  const p = await stehtAuf(page);
  expect(p.teil).toMatchObject({ art: 'lauf', i: 0 });
  expect(p.flaeche).toBeCloseTo(((p.teil.stufe + 1) * 1.3) / 7, 3);
  // no jump: the eye never moves faster than 1.6 m/s between two frames
  for (let i = 1; i < kurven.length; i++) {
    const dt = (kurven[i].t - kurven[i - 1].t) / 1000;
    if (dt > 0) expect(Math.abs(kurven[i].auge - kurven[i - 1].auge) / dt).toBeLessThan(1.6);
  }
  expect(new Set(kurven.map((k) => k.flaeche.toFixed(3))).size).toBeGreaterThanOrEqual(4); // step by step
  // slower on the steps (0.84 m/s) than the 1.4 m/s on the floor: four treads, timed by the page's own events,
  // must come out under the midpoint (a slow machine's frames make the timing coarse)
  const st = ereignisse('stufe').filter((e) => e.treppe === 1 && e.lauf === 0);
  const a = st.find((e) => e.stufe === 1), b = st.find((e) => e.stufe === 5);
  expect((4 * (1.6 / 6)) / ((b.t - a.t) / 1000)).toBeLessThan(1.12);
  expect(st.map((e) => e.hoehe).slice(0, 4)).toEqual([0.186, 0.371, 0.557, 0.743]);
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Treppe');

  // the open side (to the stairwell's eye, x 5.15): a railing; you stay on the flight
  await setze(page, { x: 5.575, y: 5.4, blick: 270, boden: 0.6 });
  await halte(page, 'w', 1200);
  let q = await rg(page);
  expect(q.x).toBeGreaterThan(5.3);
  expect(q.teil).toMatchObject({ art: 'lauf', i: 0 });
  expect(ereignisse('wand').map((w) => w.wand)).toContain('geländer');

  // on along the landing and up the second flight: the floor above, its name, its button, its map
  await setze(page, { x: 4.525, y: 6.6, blick: 180, boden: 1.3 });
  expect((await rg(page)).etage).toBe('1_og'); // the landing leads to the half floor upstairs
  await geheBis(page, () => window.rundgang.raum === 'flur oben');
  const oben = await stehtAuf(page);
  expect(oben).toMatchObject({ etage: '1_og', raum: 'flur oben' });
  expect(oben.flaeche).toBeCloseTo(2.6, 3);
  await expect(page.locator('#ort')).toHaveText('1 OG · Flur oben');
  await expect(page.locator('button[data-etage="1_og"]')).toHaveAttribute('aria-pressed', 'true');
  // looking down the stairwell: the floor below through the hole
  await setze(page, { x: 3.7, y: 5.2, blick: 110, neigung: -0.55 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('treppenloch.png') });

  // and down again: the second flight, the landing, the first flight, the hall
  await setze(page, { x: 4.525, y: 4.35, blick: 0 });
  await geheBis(page, () => (window.rundgang.position.teil || {}).art === 'podest');
  expect((await stehtAuf(page)).flaeche).toBeCloseTo(1.3, 3);
  await setze(page, { x: 5.575, y: 6.45, blick: 180, boden: 1.3 });
  await geheBis(page, () => window.rundgang.raum === 'flur');
  const unten = await stehtAuf(page);
  expect(unten).toMatchObject({ etage: 'erdgeschoss', raum: 'flur' });
  expect(unten.flaeche).toBeCloseTo(0, 3);
  await expect(page.locator('button[data-etage="erdgeschoss"]')).toHaveAttribute('aria-pressed', 'true');
  expect(ereignisse('etage').filter((e) => e.grund === 'treppe').map((e) => [e.von, e.id])).toContainEqual(['1_og', 'erdgeschoss']); // walked, not set

  // the floor buttons still switch at once
  await page.locator('button[data-etage="keller"]').click();
  expect(await page.evaluate(() => window.rundgang.etage)).toBe('keller');
  expect(await page.evaluate(() => window.rundgang.raum)).not.toBeNull();
  expect(ereignisse('etage').at(-1)).toMatchObject({ id: 'keller', grund: 'knopf' });
});

test('ablauf:A-46 the landing leads into the half floor, and back down to the hall', async ({ page }, info) => {
  await setze(page, { x: 5.05, y: 6.5, blick: 0, boden: 1.3 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('podest-zum-atelier.png') });
  await geheBis(page, () => window.rundgang.raum === 'atelier');
  const drin = await stehtAuf(page);
  expect(drin).toMatchObject({ etage: '1_og', raum: 'atelier' });
  expect(drin.flaeche).toBeCloseTo(1.3, 3);
  await expect(page.locator('#ort')).toHaveText('1 OG · Atelier');
  // back out onto the landing, and down the first flight into the hall
  await setze(page, { x: 5.05, y: 7.6, blick: 180 });
  expect((await rg(page)).raum).toBe('atelier');
  await geheBis(page, () => (window.rundgang.position.teil || {}).art === 'podest' && window.rundgang.position.y < 6.6);
  await setze(page, { blick: 90 }); // along the landing to the first flight
  await geheBis(page, () => window.rundgang.position.x > 5.5);
  await setze(page, { blick: 180 });
  await geheBis(page, () => window.rundgang.etage === 'erdgeschoss' && window.rundgang.raum === 'flur');
  expect((await stehtAuf(page)).flaeche).toBeCloseTo(0, 3);
  expect(ereignisse('treppe').map((e) => e.teil)).toContain('podest');
});

test('ablauf:A-53 every door of the house is open from its sill to its lintel, on every floor; a door off a landing starts at the landing', async ({ page }, info) => {
  // the page walks each door itself: rays across its opening against everything built, every floor as cut to its band
  // (RUNDGANG_HAUS=<another plan> runs this against that house)
  await page.waitForTimeout(300);
  const tueren = ereignisse('tuer');
  expect(tueren.length).toBeGreaterThan(5);
  expect(tueren.filter((t) => !t.frei), 'doors something stands in').toEqual([]);
  if (!process.env.RUNDGANG_HAUS) {
    const atelier = tueren.find((t) => t.etage === '1_og' && t.wand === 'hinten_flur' && t.unten < 2);
    expect(atelier.unten).toBeCloseTo(1.3, 1); // the landing's height, ±2 cm
    expect(Math.abs(atelier.unten - 1.3)).toBeLessThanOrEqual(0.02);
    await setze(page, { x: 5.05, y: 6.5, blick: 0, boden: 1.3 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath('tuer-atelier.png') });
    await geheBis(page, () => window.rundgang.raum === 'atelier'); // and one walks through it
  }
});

test('ablauf:A-53 openings that overlap along a wall (a half floor\'s door over a cellar door) leave both open', async ({ page }) => {
  // the wall's solid pieces, for a made-up wall 4 m long from -2.4 to 2.8: a cellar door, a door from a half floor
  // above it, overlapping along the wall, and a window beside them
  const r = await page.evaluate(async () => {
    const { stuecke } = await import('./rundgang.js');
    const w = { id: 't', a: [0, 0], b: [4, 0], l: 4, u: [1, 0], n: [0, 1], d: 0.24, lo: -2.4, hi: 2.8, oeffnungen: [
      { s0: 0.5, s1: 1.4, unten: -2.4, oben: -0.4, tuer: true },
      { s0: 0.9, s1: 1.8, unten: 1.6, oben: 2.8, tuer: true, kopie: true },
      { s0: 2.6, s1: 3.6, unten: -1.4, oben: -0.4, tuer: false }] };
    return stuecke(w, { raeume: [] });
  });
  const offen = [[0.5, 1.4, -2.4, -0.4], [0.9, 1.8, 1.6, 2.8]];
  for (const [s0, s1, u, o] of offen) {
    const im = r.filter((st) => !st.glas && st.s0 < s1 - 0.001 && st.s1 > s0 + 0.001 && st.unten < o - 0.001 && st.oben > u + 0.001);
    expect(im, `solid in the door ${s0}–${s1}`).toEqual([]);
  }
  // everything else is wall: at 0.2 (no opening) full height, between the doors' heights at 1.2, the window glass
  const fest = (s, z) => r.some((st) => !st.glas && st.s0 <= s && s <= st.s1 && st.unten <= z && z <= st.oben);
  expect([fest(0.2, -1), fest(0.2, 2), fest(1.2, 0.5), fest(3, -2), fest(3, 0)]).toEqual([true, true, true, true, true]);
  expect(r.some((st) => st.glas && st.s0 <= 3 && 3 <= st.s1 && st.unten <= -1 && -1 <= st.oben)).toBe(true);
});

test('ablauf:A-54 a thing behind a wall is not named; seen from its own room it is', async ({ page }) => {
  await page.waitForFunction(() => window.rundgangDinge && window.rundgangDinge.moebelListe.some((m) => m.name === 'Stühle'), null, { timeout: 15_000 });
  const stuhl = (await page.evaluate(() => window.rundgangDinge.moebelListe)).find((m) => m.name === 'Stühle' && m.raum === 'küche');
  const sieht = async () => {
    const gesehen = new Set();
    for (let i = 0; i < 10; i++) { (await page.evaluate(() => window.rundgangDinge.etiketten)).forEach((t) => gesehen.add(t)); await page.waitForTimeout(50); }
    return [...gesehen];
  };
  // from the living room, a metre away, looking straight at it through the wall
  await setze(page, { x: stuhl.x, y: 3.3, etage: 'erdgeschoss', blick: 0 });
  await page.waitForTimeout(300);
  expect(await sieht()).not.toContain('Stuhl');
  // from the kitchen, as near, it is named
  await setze(page, { x: stuhl.x, y: stuhl.y + 1.0, etage: 'erdgeschoss', blick: 180 });
  await page.waitForTimeout(300);
  expect(await sieht()).toContain('Stuhl');
});

// the joystick's middle, where a thumb starts to walk (A-57)
const stickMitte = async (page) => { const r = await page.locator('#stick').boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
test('ablauf:A-27 on the phone the thumb on the joystick walks down the cellar stair round its winder; the view turns with it', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  // at the foot of the cellar stair, the thumb pushes straight ahead: up the flight, round the winder to the landing
  await setze(page, { etage: 'keller', x: 5.575, y: 4.3, blick: 0 });
  const links = await stickMitte(page); // the thumb on the joystick
  await touch('touchStart', links.x, links.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', links.x, links.y - 8 * i);
  await page.waitForFunction(() => (window.rundgang.position.teil || {}).art === 'podest', null, { timeout: 30_000, polling: 50 });
  await touch('touchEnd');
  const p = await stehtAuf(page);
  expect(p.flaeche).toBeCloseTo(-1.06, 3);
  const blick = await page.evaluate(() => window.rundgang.blick);
  expect(Math.abs(((blick - 270 + 540) % 360) - 180)).toBeLessThan(35); // the winder turned the view toward the landing
  expect(ereignisse('stufe').filter((e) => e.treppe === 0).length).toBeGreaterThanOrEqual(6);
});

test('ablauf:A-47 a stair the plan gives only its outline is derived and walked', async ({ page }) => {
  await page.route('**/haus.json', async (route) => {
    const plan = await (await route.fetch()).json();
    // a house with one stair, written as before: its outline and its steps
    for (const g of plan.geschosse) {
      g.treppen = (g.treppen || []).filter((t) => t.von === 'erdgeschoss');
      for (const t of g.treppen) { delete t.laeufe; delete t.podeste; }
    }
    await route.fulfill({ json: plan });
  });
  log = [];
  await page.reload();
  await page.waitForFunction(() => window.rundgang && window.rundgang.raum, null, { timeout: 15_000 });
  const t = (await page.evaluate(() => window.rundgang.treppen)).find((x) => x.von === 'erdgeschoss');
  expect(t).toMatchObject({ quelle: 'umriss' });
  expect(t.laeufe).toHaveLength(2); // the outline is too short for one flight of 14: two, and a landing at half height
  expect(t.podeste[0].hoehe).toBeCloseTo(1.3, 2);
  // its foot is at the hall (y 4.6), not against the back wall
  for (const lf of t.laeufe) expect(Math.min(lf.linie[0][1], lf.linie.at(-1)[1])).toBeCloseTo(4.6, 2);
  const [l1, l2] = t.laeufe, d = (lf) => Math.atan2(lf.linie[1][0] - lf.linie[0][0], lf.linie[1][1] - lf.linie[0][1]) * (180 / Math.PI);
  await setze(page, { x: l1.linie[0][0], y: 4.3, blick: (d(l1) + 360) % 360 });
  await geheBis(page, () => (window.rundgang.position.teil || {}).art === 'podest');
  await setze(page, { x: l2.linie[0][0], y: l2.linie[0][1] + 0.3, blick: (d(l2) + 360) % 360, boden: 1.3 });
  await geheBis(page, () => window.rundgang.etage === '1_og' && window.rundgang.raum === 'flur oben');
  expect((await stehtAuf(page)).flaeche).toBeCloseTo(2.6, 3);
  expect(ereignisse('start').at(-1).treppen.map((x) => x.quelle)).toEqual(['umriss']);
});

test('ablauf:A-25 on the phone the thumb on the joystick walks and one elsewhere looks', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await setze(page, { x: 1.0, y: 1.0, blick: 0 });
  const links = await stickMitte(page); // the thumb on the joystick
  await touch('touchStart', links.x, links.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', links.x, links.y - 8 * i);
  await page.waitForFunction(() => window.rundgang.position.y > 1.5, null, { timeout: 15_000, polling: 50 });
  await touch('touchEnd');
  const a = await rg(page);
  expect(Math.abs(a.x - 1.0)).toBeLessThan(0.1); // the thumb pushed straight up: straight ahead

  const b0 = await page.evaluate(() => window.rundgang.blick);
  const rechts = { x: vp.width * 0.75, y: vp.height * 0.5 };
  await touch('touchStart', rechts.x, rechts.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', rechts.x + 20 * i, rechts.y);
  await touch('touchEnd');
  const b1 = await page.evaluate(() => window.rundgang.blick);
  expect((b1 - b0 + 360) % 360).toBeGreaterThan(10);
  expect((await rg(page)).y).toBeCloseTo(a.y, 3); // looking does not walk
});

test('ablauf:A-25 the picture is a house, not one colour', async ({ page }, info) => {
  await setze(page, { x: 3.0, y: 0.6, blick: 0 });
  await page.waitForTimeout(500);
  const farben = await page.evaluate(() => {
    const gl = document.querySelector('#welt canvas'), c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    const ctx = c.getContext('2d');
    ctx.drawImage(gl, 0, 0, 48, 48);
    const d = ctx.getImageData(0, 0, 48, 48).data, zahl = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const k = `${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`;
      zahl.set(k, (zahl.get(k) || 0) + 1);
    }
    return { verschieden: zahl.size, haeufigste: Math.max(...zahl.values()) / (48 * 48) };
  });
  await page.screenshot({ path: info.outputPath('wohnzimmer.png') });
  expect(farben.verschieden).toBeGreaterThanOrEqual(6);
  expect(farben.haeufigste).toBeLessThan(0.8);
  await expect(page.locator('#karte')).toBeVisible();
});

// what the middle of the picture's upper part (or of its middle) is: the share of its pixels in the colour of the sky
async function himmelAnteil(page, mitte = false) {
  return page.evaluate((mitte) => {
    const gl = document.querySelector('#welt canvas'), c = document.createElement('canvas');
    c.width = 40; c.height = 40;
    const ctx = c.getContext('2d');
    ctx.drawImage(gl, gl.width * 0.3, mitte ? gl.height * 0.35 : 0, gl.width * 0.4, gl.height * 0.3, 0, 0, 40, 40);
    const d = ctx.getImageData(0, 0, 40, 40).data, ecke = [d[0], d[1], d[2]], unten = [d[d.length - 160], d[d.length - 159], d[d.length - 158]];
    let gleich = 0, blau = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - ecke[0]) + Math.abs(d[i + 1] - ecke[1]) + Math.abs(d[i + 2] - ecke[2]) < 12) gleich++;
      if (d[i + 2] > d[i] + 8) blau++; // the sky's blue, not a wall's white or a ceiling's
    }
    const hell = (v) => v[0] + v[1] + v[2];
    return { anteil: gleich / 1600, blau: blau / 1600, oben: ecke, unten, hell: hell(ecke) };
  }, mitte);
}

test('ablauf:A-35 outdoors is open, a sliding door is glass, a glass wall is glass, rooms wear their colours', async ({ page }, info) => {
  const start = ereignisse('start').at(-1);
  expect(start).toMatchObject({ aussen: 1, glaswaende: 1, schiebetueren: 1 });
  expect(start.farben).toBeGreaterThanOrEqual(7);
  expect(start.gelaender).toBeGreaterThanOrEqual(2); // the balcony's two open sides, a metre high (the third is the atelier)
  // straight up: in the hall a ceiling, on the balcony the sky; looking out from the balcony: the sky above the
  // railing, not a wall (a wall there would be the wall's colour); the railing stops you
  const farbe = async (wo, mitte) => { await setze(page, wo); await page.waitForTimeout(400); return himmelAnteil(page, mitte); };
  const decke = await farbe({ etage: '1_og', x: 3.5, y: 5.0, blick: 0, neigung: 1.5 }, true);
  const himmel = await farbe({ etage: '1_og', x: 3.4, y: 7.5, blick: 0, neigung: 1.5 }, true); // beside the room's name
  const draussen = await farbe({ etage: '1_og', x: 3.4, y: 7.5, blick: 0, neigung: -0.2 });
  await page.screenshot({ path: info.outputPath('balkon.png') });
  const nah = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 12;
  expect(nah(decke.oben, himmel.oben), 'the hall has a ceiling, the balcony none').toBe(false);
  expect(himmel.blau, 'straight up on the balcony: the sky').toBeGreaterThan(0.9);
  expect(decke.blau, 'straight up in the hall: its ceiling').toBeLessThan(0.1);
  expect(draussen.blau, 'looking out from the balcony: sky').toBeGreaterThan(0.9);
  expect(nah(draussen.oben, draussen.unten), 'the sky is lighter towards the horizon').toBe(false);
  expect(draussen.unten[0] + draussen.unten[1] + draussen.unten[2]).toBeGreaterThan(draussen.hell);
  await halte(page, 'w', 1500);
  expect((await rg(page)).y).toBeLessThan(8.4);
  // the same from inside, through the glass wall
  await setze(page, { etage: '1_og', x: 3.5, y: 6.7, blick: 20, neigung: 0.1 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('glaswand.png') });
  // the kitchen's sliding door: through its open leaf into the garden, its fixed half stops you
  await setze(page, { etage: 'erdgeschoss', x: 1.9, y: 6.5, blick: 0 });
  await geheBis(page, () => window.rundgang.position.y > 7.5);
  await setze(page, { etage: 'erdgeschoss', x: 1.1, y: 6.5, blick: 0 });
  await halte(page, 'w', 1500);
  expect((await rg(page)).y).toBeLessThan(7.0);
  await setze(page, { etage: 'erdgeschoss', x: 1.5, y: 5.0, blick: 0, neigung: 0.05 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('schiebetuer.png') });
  // a room in its own colours: the living room's stone wall and its dark section
  await setze(page, { etage: 'erdgeschoss', x: 3.0, y: 2.0, blick: 250, neigung: 0.05 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('farben.png') });
});

// ---- what is in the house, from a made-up Homes (homes-fake.js, beside the app) ----
const fake = 'http://127.0.0.1:18642';
const dinge = (page) => page.evaluate(() => window.rundgangDinge && window.rundgangDinge.geraete);
const geraet = async (page, id) => (await dinge(page)).find((d) => d.id === id);
// „Mehr …“ in „Einrichten“: the rare buttons, opened when it is closed
async function mehr(page) {
  const k = page.locator('#draufsicht [data-mehr]');
  if ((await k.getAttribute('aria-expanded')) !== 'true') await k.click();
}

async function geladen(page) {
  await page.waitForFunction(() => window.rundgangDinge && window.rundgangDinge.geraete.length > 0, null, { timeout: 15_000 });
}

test('ablauf:A-30 the furniture and the devices from Homes and a room photo the Rundgang keeps are in their rooms', async ({ page }, info) => {
  await geladen(page);
  const g = ereignisse('geraete').at(-1);
  expect(g).toMatchObject({ geraete: 22, fotos: 1, ohneRaum: 0 });
  expect(g.moebel).toBeGreaterThanOrEqual(4);
  // placed by an admin (platz.json; Homes' plan_px and geschaetzt are not read): exact
  const lampe = await geraet(page, 'light.stehlampe');
  expect(lampe.x).toBeCloseTo(4.5, 2);
  expect(lampe.y).toBeCloseTo(2.0, 2);
  expect(lampe.geschaetzt).toBe(false);
  // not placed: in its room (Homes' „Küche“ is the plan's „küche“), its place estimated
  const kueche = await geraet(page, 'light.kueche');
  expect(kueche.geschaetzt).toBe(true);
  expect(kueche.x).toBeGreaterThan(0.2); expect(kueche.x).toBeLessThan(2.95);
  expect(kueche.y).toBeGreaterThan(4.05); expect(kueche.y).toBeLessThan(7.0);
  await setze(page, { x: 3.2, y: 3.6, blick: 200, neigung: -0.25 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('wohnzimmer-moebel.png') });
  // labels: one at a time, the thing you look at, short, never „undefined“; the device you aim at shows its state
  const gesehen = new Set();
  for (const blick of [0, 45, 90, 135, 180, 225, 270, 315]) {
    await setze(page, { x: 3.2, y: 2.0, blick, neigung: -0.1 });
    await page.waitForTimeout(250);
    const e = await page.evaluate(() => window.rundgangDinge.etiketten);
    expect(e.length).toBeLessThanOrEqual(1);
    e.forEach((t) => gesehen.add(t));
    // the label is one small line inside the screen, never wider than most of it (owner 2026-12-19, on a phone)
    const s = await page.evaluate(() => window.rundgangDinge.schild), breit = page.viewportSize().width;
    if (s) {
      expect(s.schrift).toBeLessThanOrEqual(16);
      expect(s.breite).toBeLessThanOrEqual(breit * 0.7 + 1);
      expect(s.links).toBeGreaterThanOrEqual(0);
      expect(s.rechts).toBeLessThanOrEqual(breit);
      expect(s.unten - s.oben).toBeLessThan(30);
    }
  }
  expect(gesehen.size).toBeGreaterThanOrEqual(2);
  for (const t of gesehen) { expect(t).not.toContain('undefined'); expect(t.length).toBeLessThanOrEqual(40); }
  const kurz = await page.evaluate(async () => {
    const { kurz } = await import('./geraete.js');
    return [kurz('Küchenzeile (unterschränke + arbeitsplatte)'), kurz('Pendelleuchten', undefined, 'Platz geschätzt'), kurz('Sofa', 'vermutet')];
  });
  expect(kurz).toEqual(['Küchenzeile', 'Pendelleuchten · Platz geschätzt', 'Sofa · vermutet']);
  // the photo frame on the living room's wall opens the photo large
  const rahmen = await page.evaluate(() => {
    const welt = document.getElementById('welt');
    return { w: welt.clientWidth, h: welt.clientHeight };
  });
  // stand in front of the frame: on the longest wall of the living room (the front one, y 0.2), a metre right of its middle, 2 m up
  await setze(page, { x: 4.1, y: 1.4, blick: 180, neigung: 0.29 });
  await page.waitForTimeout(400);
  // a slow runner may not have drawn the new view yet when the tap comes: tap again until it opens (main, 2026-12-19)
  await expect(async () => {
    await page.mouse.click(rahmen.w / 2, rahmen.h / 2);
    await expect(page.locator('#foto')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator('#foto p')).toHaveText('Wohnzimmer · Foto 1 von 1');
  await expect.poll(() => page.evaluate(() => document.querySelector('#foto img').naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('foto.png') });
  await page.locator('#foto [data-zu]').click();
  await expect(page.locator('#foto')).toBeHidden();
});

test('ablauf:A-31 looking at a lamp and tapping switches it; it glows; an error is said', async ({ page }, info) => {
  await geladen(page);
  await setze(page, { x: 4.5, y: 0.9, blick: 0, neigung: 0.05 });
  const vorher = (await geraet(page, 'light.stehlampe')).an;
  // the target is named once a frame has looked through the view: on a slow runner (SwiftShader) that takes seconds
  await expect(page.locator('#ziel')).toHaveText('Stehlampe schalten', { timeout: 20_000 });
  await page.locator('#ziel').click();
  await expect(page.locator('#ziel')).toHaveText('Stehlampe: schaltet …'); // at once, before Homes answered
  await expect.poll(() => geraet(page, 'light.stehlampe').then((d) => d.an)).toBe(!vorher);
  expect(ereignisse('geschaltet').at(-1)).toMatchObject({ id: 'light.stehlampe', an: !vorher });
  await expect(page.locator('#hinweis')).toHaveText(`Stehlampe: ${vorher ? 'aus' : 'an'}`);
  if (vorher) { await page.locator('#ziel').click(); await expect.poll(() => geraet(page, 'light.stehlampe').then((d) => d.an)).toBe(true); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('lampe-an.png') });
  // it glows: the middle of the picture is the lamp's warm colour
  const glut = await page.evaluate(() => {
    const gl = document.querySelector('#welt canvas'), c = document.createElement('canvas');
    c.width = gl.width; c.height = gl.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(gl, 0, 0);
    const d = ctx.getImageData(Math.round(gl.width / 2), Math.round(gl.height / 2) - 4, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  expect(glut[0]).toBeGreaterThan(200);
  expect(glut[0] - glut[2]).toBeGreaterThan(60);
  // a tap on the lamp itself on the screen switches it off
  const wo = await page.evaluate(() => window.rundgangDinge.bildschirm('light.stehlampe'));
  await page.mouse.click(wo.x, wo.y);
  await expect.poll(() => geraet(page, 'light.stehlampe').then((d) => d.an)).toBe(false);
  // Homes refuses: its sentence is said where it happened
  await page.evaluate(() => window.rundgangDinge.schalten('cover.tor'));
  await expect(page.locator('#hinweis')).toHaveText('Tore und Türen schaltest du in Homes, dort fragt es vorher nach.');
  expect(ereignisse('schaltfehler').at(-1)).toMatchObject({ id: 'cover.tor' });
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f)); // the refusal's answer, as Homes gave it
});

test('ablauf:A-33 a lamp Homes linked to the photos hangs over the table it names; a TV on its wall', async ({ page }, info) => {
  await geladen(page);
  const g = ereignisse('geraete').at(-1);
  expect(g).toMatchObject({ geraete: 22, verbunden: 10 }); // the Bad's lamp hangs where the plan furnishes it
  const orte = await page.evaluate(() => window.rundgangDinge.orte);
  expect(orte['Esstisch']).toBeTruthy();
  expect(orte['Hängeleuchte über dem Esstisch']).toBeUndefined(); // not a block of its own as well
  expect(orte['Fernseher']).toBeUndefined();
  const lampe = await geraet(page, 'light.kueche');
  expect(lampe).toMatchObject({ form: 'haenge', moebel: 'Hängeleuchte über dem Esstisch', geschaetzt: true });
  expect(lampe.x).toBeCloseTo(orte['Esstisch'][0], 2);
  expect(lampe.y).toBeCloseTo(orte['Esstisch'][1], 2);
  expect(lampe.hoehe).toBeGreaterThan(2.6 - 0.9); // the Erdgeschoss is 2.6 m high: the shade hangs 0.7 m under the ceiling
  expect(lampe.hoehe).toBeLessThan(2.6 - 0.6);
  const tv = await geraet(page, 'media_player.tv');
  expect(tv.form).toBe('tv');
  expect(tv.hoehe).toBeCloseTo(1.05, 2);
  expect(Math.min(tv.y - 0.2, 3.95 - tv.y, tv.x - 0.2, 6.0 - tv.x)).toBeLessThan(0.2); // at a wall of the living room
  // it glows while on, and a tap switches it as any lamp
  const vorher = lampe.an;
  await page.evaluate(() => window.rundgangDinge.schalten('light.kueche'));
  await expect.poll(() => geraet(page, 'light.kueche').then((d) => d.an)).toBe(!vorher);
  expect(ereignisse('geschaltet').at(-1)).toMatchObject({ id: 'light.kueche', an: !vorher });
  if (vorher) await page.evaluate(() => window.rundgangDinge.schalten('light.kueche'));
  await expect.poll(() => geraet(page, 'light.kueche').then((d) => d.an)).toBe(true);
  await setze(page, { x: 1.6, y: 4.4, blick: 0, neigung: 0.35 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('haengeleuchte.png') });
});

test('ablauf:A-40 the furniture looks like furniture: four chairs under the table top, one name each; a sofa; a railing and the sky', async ({ page }, info) => {
  await geladen(page);
  const liste = await page.evaluate(() => window.rundgangDinge.moebelListe);
  const tisch = liste.find((m) => m.name === 'Esszimmertisch'), sofa = liste.find((m) => m.name === 'Ecksofa');
  const stuehle = liste.filter((m) => m.form === 'stuhl' && m.raum === 'schlafen');
  expect(stuehle).toHaveLength(4); // „Esszimmerstühle (4 Stück)“: as many as its name says, one thing of Homes
  for (const s of stuehle) {
    expect(s).toMatchObject({ name: 'Esszimmerstühle (4 Stück)', wort: 'Esszimmerstuhl' }); // each one, singular
    expect(s.sitz).toBeGreaterThan(0.4);
    expect(s.sitz).toBeLessThan(tisch.oben - 0.2); // the seat under the table top, the chair no pillar
    expect(s.oben).toBeLessThan(1.0);
  }
  expect(tisch).toMatchObject({ form: 'tisch' });
  expect(tisch.oben).toBeGreaterThan(0.7); expect(tisch.oben).toBeLessThan(0.8);
  expect(sofa).toMatchObject({ form: 'sofa' });
  expect(sofa.sitz).toBeLessThan(0.5); expect(sofa.oben).toBeGreaterThan(sofa.sitz + 0.25);
  expect(liste.find((m) => m.name === 'Regal')).toMatchObject({ form: 'regal', vermutet: true });
  // looking round the table: one label at a time, a chair says „Esszimmerstuhl“, never the group's plural
  // (round again on a slow machine, where a frame comes late)
  const gesehen = new Set();
  await expect.poll(async () => {
    for (const blick of [0, 40, 80, 120, 160, 200, 240, 280, 320]) {
      await setze(page, { etage: '1_og', x: tisch.x - 1.6, y: tisch.y + 1.0, blick, neigung: -0.4 });
      await page.waitForTimeout(200);
      (await page.evaluate(() => window.rundgangDinge.etiketten)).forEach((t) => gesehen.add(t));
    }
    return [...gesehen];
  }, { timeout: 30_000 }).toContain('Esszimmerstuhl');
  for (const t of gesehen) expect(t).not.toMatch(/stühle/i);
  await setze(page, { etage: '1_og', x: tisch.x - 1.6, y: tisch.y + 1.0, blick: 125, neigung: -0.45 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('stuehle.png') });
  // outdoors: a handrail on the balcony's railing, the sky above, the rooms' corners a little darker
  const start = ereignisse('start').at(-1);
  expect(start.handlauf).toBeGreaterThanOrEqual(2);
  expect(start).toMatchObject({ himmel: 'verlauf' });
  expect(start.schatten).toBeGreaterThan(10);
  expect(start.tuerfluegel).toBe(1); // the kitchen door the plan gives a colour stands open in it
  await setze(page, { etage: '1_og', x: 3.4, y: 7.6, blick: 0, neigung: -0.35 });
  await expect.poll(() => page.evaluate(() => { // the handrail: a dark line across the picture's middle (polled: a slow machine draws late)
    const gl = document.querySelector('#welt canvas'), c = document.createElement('canvas');
    c.width = 1; c.height = 200;
    const ctx = c.getContext('2d');
    ctx.drawImage(gl, gl.width / 2, 0, 1, gl.height, 0, 0, 1, 200);
    const d = ctx.getImageData(0, 0, 1, 200).data;
    let dunkel = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) dunkel++;
    return dunkel;
  }), { message: 'the railing\'s handrail is seen', timeout: 10_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('balkon-gelaender.png') });
});

test('ablauf:A-41 a TV or decoration only guessed is not drawn, the sure ones are; never two TVs in a room', async ({ page }) => {
  await geladen(page);
  const orte = await page.evaluate(() => window.rundgangDinge.orte);
  expect(orte['TV/Media-Unit']).toBeUndefined();
  expect(orte['Wanddekoration']).toBeUndefined();
  expect(orte['Bild']).toBeTruthy(); // sure: drawn
  const liste = await page.evaluate(() => window.rundgangDinge.moebelListe), geraete = await dinge(page);
  const tvs = liste.filter((m) => m.form === 'tv' && m.raum === 'wohnzimmer').length + geraete.filter((d) => d.form === 'tv').length;
  expect(tvs).toBe(1); // the real one, Homes' device
});

test('ablauf:A-32 without Homes the walk goes on and says so; back, the devices come back', async ({ page, request }) => {
  await geladen(page);
  await request.post(`${fake}/fake/weg`, { data: { weg: true } });
  try {
    await expect(page.locator('#hinweis')).toHaveText('Geräte gerade nicht erreichbar', { timeout: 10_000 });
    expect(ereignisse('homes').at(-1)).toMatchObject({ erreichbar: false });
    await setze(page, { x: 1.0, y: 1.0, blick: 0 });
    await halte(page, 'w', 600);
    expect((await rg(page)).y).toBeGreaterThan(1.2);
    // the hint stays out of the way: at the top under the room's name, and a tap on its × closes it for good
    const kasten = await page.locator('#hinweis').boundingBox();
    expect(kasten.y + kasten.height).toBeLessThan(160);
    await page.locator('#hinweis button').click();
    await expect(page.locator('#hinweis')).toBeHidden();
    await page.waitForTimeout(4500); // Homes asked again, still away: not shown again
    await expect(page.locator('#hinweis')).toBeHidden();
  } finally {
    await request.post(`${fake}/fake/weg`, { data: { weg: false } });
  }
  await expect.poll(() => ereignisse('homes').at(-1).erreichbar, { timeout: 10_000 }).toBe(true);
  await expect(page.locator('#hinweis')).toBeHidden();
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f)); // Homes away, on purpose
});

test('ablauf:A-36 ablauf:A-37 where Robert never gets stands the furniture, an L sofa as an L, a block nobody named neutral', async ({ page }, info) => {
  await geladen(page);
  const g = ereignisse('geraete').at(-1);
  expect(g.ausKarte).toBeGreaterThanOrEqual(5); // sofa, cupboard, coffee table, dining table, the unknown block
  const liste = await page.evaluate(() => window.rundgangDinge.liste);
  const sofa = liste.find((m) => m.name === 'Ecksofa');
  expect(sofa).toMatchObject({ ausKarte: true });
  expect(sofa.umriss).toHaveLength(6);
  expect(sofa.x).toBeCloseTo(1.2, 1);
  expect(sofa.y).toBeCloseTo(2.3, 1);
  const unbekannt = liste.filter((m) => m.name === 'Unbekanntes Möbelstück');
  expect(unbekannt).toHaveLength(1);
  expect(unbekannt[0].ziehbar).toBe(false);
  expect(liste.find((m) => m.name === 'Esstisch')).toMatchObject({ ausKarte: true });
  await setze(page, { x: 3.4, y: 1.0, blick: 300, neigung: -0.35 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('wohnzimmer-aus-karte.png') });
});

test('ablauf:A-39 only an admin sees „Einrichten“ and may save a place', async ({ page }) => {
  await geladen(page);
  await page.waitForTimeout(700);
  await expect(page.locator('#stellen')).toBeHidden();
  expect(await page.evaluate(() => window.rundgangDinge.darfStellen)).toBe(false);
  const r = await page.evaluate(async () => {
    const a = await fetch('platz', { method: 'POST', body: JSON.stringify({ etage: 'erdgeschoss', raum: 'wohnzimmer', ding: 'Ecksofa', x: 3, y: 2, w: 0 }) });
    return { code: a.status, satz: (await a.json()).satz };
  });
  expect(r).toEqual({ code: 403, satz: 'Möbel verschieben dürfen nur Admins.' });
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f)); // the refusal, on purpose
});

test('ablauf:A-38 ablauf:A-39 an admin drags the sofa and turns the cupboard on the phone; it stays; „Zurücksetzen“ gives it back', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await expect(page.locator('#stellen')).toBeVisible({ timeout: 5000 });
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht')).toBeVisible();
  await expect(page.locator('#draufsicht h2')).toHaveText('Einrichten');
  await expect(page.locator('#draufsicht [data-hinweis]')).toBeHidden(); // the Erdgeschoss lies on Robert's map
  const wo = (name) => page.evaluate((n) => window.rundgangDraufsicht.bildschirm(n), name);
  const vorher = (await page.evaluate(() => window.rundgangDraufsicht.liste)).find((m) => m.name === 'Ecksofa');
  // drag the sofa a metre to the right, with a finger's small steps
  const s = await wo('Ecksofa');
  await page.mouse.move(s.mitte.x, s.mitte.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(s.mitte.x + (s.mPx * i) / 10, s.mitte.y);
  await page.screenshot({ path: info.outputPath('draufsicht-ziehen.png') });
  await page.mouse.up();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Speichert …', { timeout: 2000 }).catch(() => {}); // may be over already
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Gespeichert', { timeout: 10_000 });
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Ecksofa' });
  expect(ereignisse('gespeichert').at(-1)).toMatchObject({ ding: 'Ecksofa' });
  let sofa = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa');
  expect(sofa.vonHand).toBe(true);
  expect(sofa.x).toBeCloseTo(vorher.x + 1, 1);
  await mehr(page);
  await expect(page.locator('#draufsicht [data-zurueck]')).toBeVisible();
  // turn the cupboard a quarter at its handle
  const regalVorher = (await page.evaluate(() => window.rundgangDraufsicht.liste)).find((m) => m.name === 'Regal');
  let r = await wo('Regal');
  await page.mouse.click(r.mitte.x, r.mitte.y);
  await expect(page.locator('#draufsicht [role=status]')).toContainText('Regal: ziehen');
  r = await wo('Regal');
  const rad = Math.hypot(r.griff.x - r.mitte.x, r.griff.y - r.mitte.y);
  await page.mouse.move(r.griff.x, r.griff.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    const a = Math.atan2(r.griff.y - r.mitte.y, r.griff.x - r.mitte.x) - (i / 8) * (Math.PI / 2);
    await page.mouse.move(r.mitte.x + Math.cos(a) * rad, r.mitte.y + Math.sin(a) * rad);
  }
  await page.mouse.up();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Gespeichert', { timeout: 10_000 });
  const regal = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Regal');
  expect(regal.vonHand).toBe(true);
  expect(Math.abs(Math.cos(regal.w - regalVorher.w))).toBeLessThan(0.2); // a quarter turned
  await page.screenshot({ path: info.outputPath('draufsicht-gestellt.png') });
  // a save that fails says why, in words
  await page.route('**/platz', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ satz: 'Der Platz ließ sich nicht speichern: der Rundgang darf auf der Box noch nichts ablegen. Sag es dem, der die Box betreut.' }) }));
  r = await wo('Regal');
  await page.mouse.move(r.mitte.x, r.mitte.y);
  await page.mouse.down();
  await page.mouse.move(r.mitte.x - r.mPx * 0.3, r.mitte.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#draufsicht [role=status]')).toContainText('ließ sich nicht speichern', { timeout: 10_000 });
  await expect(page.locator('#draufsicht [role=status]')).toHaveAttribute('data-art', 'fehler');
  await page.unroute('**/platz');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f)); // the failure, on purpose
  // it stays: after a reload the sofa is where the admin put it, in the walk too
  await page.reload();
  await geladen(page);
  await expect.poll(async () => (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa')?.vonHand).toBe(true);
  sofa = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa');
  expect(sofa.x).toBeCloseTo(vorher.x + 1, 1);
  // „Zurücksetzen“: back to Robert's map
  await page.locator('#stellen').click();
  const s2 = await wo('Ecksofa');
  await page.mouse.click(s2.mitte.x, s2.mitte.y);
  await mehr(page);
  await page.locator('#draufsicht [data-zurueck]').click();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Zurückgesetzt', { timeout: 10_000 });
  sofa = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa');
  expect(sofa).toMatchObject({ vonHand: false, ausKarte: true });
  expect(sofa.x).toBeCloseTo(vorher.x, 1);
  // the 1 OG lies on no map: the hint says what to do; the Keller's things all come from the plan: no hint
  await page.locator('#draufsicht [data-fertig]').click();
  await expect(page.locator('#draufsicht')).toBeHidden();
  await page.evaluate(() => window.rundgang.wechsle('1_og'));
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht [data-hinweis]')).toHaveText('Leg Roberts Karte unter „Ebenen“ auf das Geschoss, dann stehen die Möbel genauer.');
  await page.screenshot({ path: info.outputPath('draufsicht-1og.png') });
  await page.locator('#draufsicht [data-fertig]').click();
  await page.evaluate(() => window.rundgang.wechsle('keller'));
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht h2')).toHaveText('Einrichten');
  expect(await page.evaluate(() => window.rundgangDraufsicht.etage)).toBe('keller');
  await expect(page.locator('#draufsicht [data-hinweis]')).toBeHidden();
  await page.locator('#draufsicht [data-fertig]').click();
  // reset the cupboard for the next run
  await page.evaluate(() => fetch('platz', { method: 'POST', body: JSON.stringify({ etage: 'erdgeschoss', raum: 'wohnzimmer', ding: 'Regal', zuruecksetzen: true }) }));
});

// ---- a room the plan furnishes (demo/haus.json: the Bad's and the Vorrat's einrichtung) ----
const plan = require('../demo/haus.json');
const einrichtung = (etage, raum) => plan.geschosse.find((g) => g.id === etage).raeume.find((r) => r.name === raum).einrichtung;

test('ablauf:A-42 a room the plan furnishes shows exactly its things, in their places and colours; a lamp Homes linked takes its place', async ({ page }, info) => {
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.raum === 'bad'), null, { timeout: 15_000 });
  const liste = await page.evaluate(() => window.rundgangDinge.moebelListe);
  const bad = liste.filter((m) => m.raum === 'bad'), soll = einrichtung('1_og', 'bad');
  // the lamp over the Badewanne is the device light.bad, the things the plan names a device for are theirs: drawn once,
  // as the device (A-55)
  const geraete = soll.filter((x) => x.geraet || (x.form === 'haenge' && x.x === 1.0));
  expect(geraete).toHaveLength(10); // with the stereo pair, two things of one device
  expect(bad.length).toBe(soll.length - geraete.length);
  for (const s of soll.filter((x) => !geraete.includes(x))) {
    const m = bad.find((b) => b.name === s.name && Math.abs(b.x - s.x) < 0.001 && Math.abs(b.y - s.y) < 0.001);
    expect(m, s.name).toBeTruthy();
    expect(m).toMatchObject({ form: s.form, wort: s.name, einrichtung: true, vermutet: false, farbe: s.farbe || null });
    expect(m.w).toBeCloseTo(s.w, 3);
    expect(m.ab).toBeCloseTo(s.ab_m || 0, 3);
  }
  expect(bad.map((m) => m.name)).not.toContain('Fernseher'); // what the models saw is not drawn here
  expect(bad.filter((m) => m.form === 'bild').length).toBe(2); // two pictures: nothing left out
  const lampe = await geraet(page, 'light.bad');
  expect(lampe).toMatchObject({ form: 'haenge', moebel: 'Hängeleuchte', geschaetzt: false }); // its place is sure: drawn solid
  expect(lampe.x).toBeCloseTo(1.0, 3);
  expect(lampe.y).toBeCloseTo(4.5, 3);
  expect(lampe.hoehe).toBeCloseTo(2.8 + 1.7 + 0.1, 2); // at its own height above the Bad's floor
  // its thing has no form in the einrichtung: on its own (the server still names the recognised thing it is)
  const radio = await geraet(page, 'media_player.bad');
  expect(radio).toMatchObject({ form: null, moebel: 'Radio' });
  expect(liste.filter((m) => m.raum === 'vorrat').map((m) => m.name)).toEqual(['Vorratsregal', 'Gefriertruhe', 'Waschmaschine']); // a room Homes does not know
  // the Waschtisch wears its own blue: look at it and read the pixel in the middle
  await setze(page, { etage: '1_og', x: 1.9, y: 5.7, blick: 270, neigung: -0.25 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('bad-waschtisch.png') });
  const px = await page.evaluate(() => {
    const c = document.querySelector('#welt canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'), p = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width * 0.4), Math.floor(c.height * 0.3), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); // GL's y from below: the cupboard's front
    return [...p];
  });
  expect(px[2], `blue over red at the Waschtisch: ${px}`).toBeGreaterThan(px[0] + 20);
  await setze(page, { etage: '1_og', x: 2.5, y: 6.6, blick: 215, neigung: 0.1 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('bad.png') });
});

test('ablauf:A-43 an admin saves the house as a 3D file; it opens and names its floors, rooms and things', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.raum === 'bad'), null, { timeout: 15_000 });
  await page.locator('#stellen').click();
  const knopf = page.locator('#draufsicht [data-glb]');
  await mehr(page);
  await expect(knopf).toHaveText('Als 3D-Datei speichern');
  const [download] = await Promise.all([page.waitForEvent('download'), knopf.click()]);
  expect(download.suggestedFilename()).toMatch(/^haus-\d{4}-\d{2}-\d{2}\.glb$/);
  await expect(page.locator('#draufsicht [role=status]')).toContainText('Gespeichert: haus-');
  await expect(knopf).toHaveText('Als 3D-Datei speichern');
  const pfad = info.outputPath(download.suggestedFilename());
  await download.saveAs(pfad);
  const b = require('fs').readFileSync(pfad);
  expect(b.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
  expect(b.readUInt32LE(4)).toBe(2);
  expect(b.readUInt32LE(8)).toBe(b.length);
  const jsonLaenge = b.readUInt32LE(12);
  expect(b.readUInt32LE(16)).toBe(0x4e4f534a); // 'JSON'
  const gltf = JSON.parse(b.subarray(20, 20 + jsonLaenge).toString('utf8'));
  expect(b.readUInt32LE(20 + jsonLaenge + 4)).toBe(0x004e4942); // 'BIN'
  const namen = gltf.nodes.map((n) => n.name);
  for (const n of ['Haus', 'Keller', 'Erdgeschoss', '1 OG', 'Raum Bad', 'Raum Wohnzimmer', 'Wände', 'Treppen', 'Waschtisch', 'Badewanne', 'Vorratsregal', 'Ecksofa']) expect(namen, n).toContain(n);
  const wasch = gltf.nodes.find((n) => n.name === 'Waschtisch');
  expect(wasch.extras).toMatchObject({ etage: '1_og', raum: 'bad', bereich: 'bad', form: 'schrank', einrichtung: true });
  expect(wasch.translation[0]).toBeCloseTo(0.47, 2); // plan x
  expect(wasch.translation[2]).toBeCloseTo(-5.7, 2); // −plan y
  const farbe = (h) => ((h / 255 + 0.055) / 1.055) ** 2.4; // sRGB to linear, as glTF keeps colours
  const farben = wasch.children.map((i) => gltf.materials[gltf.meshes[gltf.nodes[i].mesh].primitives[0].material].pbrMetallicRoughness.baseColorFactor);
  expect(farben.some((c) => [0x3a, 0x5a, 0x8a].every((h, k) => Math.abs(c[k] - farbe(h)) < 0.01)), JSON.stringify(farben)).toBe(true); // its body #3a5a8a
  expect(gltf.nodes.find((n) => n.extras && n.extras.geraet === 'light.bad')).toMatchObject({ name: 'Hängeleuchte' });
  const ex = ereignisse('export').at(-1);
  expect(ex.dinge).toBeGreaterThan(15);
  expect(ex.waende).toBeGreaterThan(20);
  // the Khronos validator reads it as a valid glTF 2.0 file
  const bericht = await require('gltf-validator').validateBytes(new Uint8Array(b));
  expect(bericht.issues.numErrors, JSON.stringify(bericht.issues.messages.slice(0, 5))).toBe(0);
  await page.screenshot({ path: info.outputPath('export.png') });
});

test('ablauf:A-43 a family member has no top view, so no 3D file', async ({ page }) => {
  await geladen(page);
  await page.waitForTimeout(700);
  await expect(page.locator('#stellen')).toBeHidden();
  await expect(page.locator('#draufsicht [data-glb]')).toBeHidden();
});

// ---- Robert's map under the plan, and laying it by itself (roboterkarte.go, ausrichten.go) ----
test('ablauf:A-44 ablauf:A-45 an admin sees Robert\'s map under the plan, asks for a proposal and may drop it; a family member has the layer, not the proposal', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await expect(page.locator('#stellen')).toBeVisible({ timeout: 5000 });
  await page.locator('#stellen').click();
  const ebene = page.locator('#draufsicht [data-ebene]'), suchen = page.locator('#draufsicht [data-suchen]');
  await expect(ebene).toBeVisible();
  await expect(ebene).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#draufsicht [data-tab="moebel"]')).toHaveAttribute('aria-selected', 'true'); // the mode starts at the furniture
  await expect(suchen).toBeHidden();
  await page.locator('#draufsicht [data-tab="ebenen"]').click();
  await expect(ebene).toHaveAttribute('aria-pressed', 'true'); // the tab is about the map: it is laid under at once
  await ebene.click();
  await expect(ebene).toHaveAttribute('aria-pressed', 'false');
  await expect(suchen).toBeHidden();
  // the Wohnzimmer's floor at (3.0, 2.0) m: Robert cleaned it (a carpet); drawn under the plan it changes the colour
  const farbe = () => page.evaluate(() => window.rundgangDraufsicht.farbeBei([4.0, 2.0]));
  const ohne = await farbe();
  await ebene.click();
  await expect(ebene).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ an: true, karte: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('draufsicht-roberts-karte.png') });
  // a proposal: „Sucht …“ on the button, then how well it fits, „Übernehmen“ and „Verwerfen“
  await expect(suchen).toBeVisible();
  await suchen.click();
  await expect(suchen).toHaveText('Sucht …', { timeout: 2000 }).catch(() => {}); // may be over already
  await expect(page.locator('#draufsicht [role=status]')).toContainText('Vorschlag:', { timeout: 40_000 });
  await expect(page.locator('#draufsicht [role=status]')).toContainText('von Roberts Boden liegen in den Räumen');
  await expect(suchen).toHaveText('Vorschlag suchen');
  const v = ereignisse('vorschlag').at(-1);
  expect(v.treffer).toBeGreaterThan(0.9);
  await expect(page.locator('#draufsicht [data-uebernehmen]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('draufsicht-vorschlag.png') });
  await page.locator('#draufsicht [data-verwerfen]').click();
  await expect(page.locator('#draufsicht [data-uebernehmen]')).toBeHidden();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Verworfen: Roberts Karte liegt wie vorher.');
  // a search that fails says so in words, and the button is back
  await page.route('**/ausrichten/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ satz: 'Roberts Karte dieses Geschosses ist gerade nicht da.' }) }));
  await suchen.click();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Roberts Karte dieses Geschosses ist gerade nicht da.', { timeout: 10_000 });
  await expect(page.locator('#draufsicht [role=status]')).toHaveAttribute('data-art', 'fehler');
  await page.unroute('**/ausrichten/**');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f)); // the failure, on purpose
  await ebene.click();
  await expect(suchen).toBeHidden();
  await expect.poll(farbe).toEqual(ohne);
  await page.locator('#draufsicht [data-fertig]').click();
  // a family member (owner 2026-12-21: the layer always, not only while editing): the layer and its picture, no proposal
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.reload();
  await geladen(page);
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => window.rundgangDinge.robertsKarte.erdgeschoss)).toMatchObject({ w: expect.any(Number), h: expect.any(Number) });
  const r = await page.evaluate(async () => (await fetch('karte/erdgeschoss.png')).status);
  expect(r).toBe(200);
  const a = await page.evaluate(async () => (await fetch('ausrichten/erdgeschoss')).status);
  expect(a).toBe(403);
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f));
});

// ---- finding a device (owner 2026-12-20: „man findet nicht immer die Geräte, die man sucht. TV? Lampen überlagern sich“) ----
const ueberlappen = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test('ablauf:A-51 devices without a place are fanned out, never on one spot; the fan-out, the layout and the search words', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { auffaechern } = await import('./dinge.js');
    const { wertung, passend } = await import('./draufsicht.js');
    const { legen, kurzName, kurzFormen } = await import('./geraete.js');
    const innen = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const raum = [[0, 0], [4, 0], [4, 3], [0, 3]], flur = [[0, 0], [1, 0], [1, 6], [0, 6]];
    const abst = (ps) => Math.min(...ps.flatMap((p, i) => ps.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
    const sechs = auffaechern([2, 1.5], 6, raum, innen), fuenf = auffaechern([0.5, 3], 5, flur, innen), zwanzig = auffaechern([2, 1.5], 20, raum, innen);
    const lagen = legen([[100, 100], [100, 100], [102, 99], [300, 300], [100, 101]], 13);
    return {
      eins: auffaechern([2, 1.5], 1, raum, innen),
      sechs: { innen: sechs.every((p) => innen(p, raum)), abst: abst(sechs) },
      fuenf: { innen: fuenf.every((p) => innen(p, flur)), abst: abst(fuenf) },
      zwanzig: { innen: zwanzig.every((p) => innen(p, raum)), abst: abst(zwanzig), n: zwanzig.length },
      lagen: { erster: lagen[0], fern: lagen[3], abst: abst(lagen) },
      wertung: [['TV', { name: 'Soundbar', art: 'lautsprecher' }], ['Fernseher', { name: 'Radio', art: 'lautsprecher' }], ['TV', { name: 'Stehlampe', art: 'licht' }],
        ['Lampen', { name: 'Küchenlicht', art: 'licht' }], ['Ofen', { name: 'Kaminofen', form: 'kamin' }], ['Ofen', { name: 'Hochschrank mit Backofen', form: 'schrank' }],
        ['wohn steh', { name: 'Stehlampe', raumName: 'Wohnzimmer', art: 'licht' }], ['Bad', { name: 'Stehlampe', raumName: 'Wohnzimmer', art: 'licht' }]].map(([s, x]) => wertung(s, x)),
      kurz: [kurzName('Hängeleuchte über dem Esstisch'), kurzName('Wohnzimmerwandlicht links neben dem Fenster', 'Wohnzimmer'), kurzName('Küchenzeile (unten)'), kurzName('Lampe'),
        kurzName('Küchenlicht', 'Küche'), kurzName('Badewannenlicht', 'Bad'), kurzName('Badlicht', 'Bad'), kurzName('Küche', 'Küche')],
      passend: [passend('Küchenzeile', 1000, (t) => t.length * 10), passend(kurzFormen('Küchenzeile'), 60, (t) => t.length * 10), passend('Küchenzeile', 20, (t) => t.length * 10),
        passend(kurzFormen('Couchtisch'), 60, (t) => t.length * 10), passend(kurzFormen('Unbekanntes Möbel'), 60, (t) => t.length * 10)],
      formen: [kurzFormen('Couchtisch'), kurzFormen('Unbekanntes Möbel'), kurzFormen('Bügelbrett'), kurzFormen('Palme'), kurzFormen('Deckenspot Treppe')],
    };
  });
  expect(r.eins).toEqual([[2, 1.5]]); // one alone: the middle
  for (const k of ['sechs', 'fuenf', 'zwanzig']) {
    expect(r[k].innen, k).toBe(true); // each inside its room
    expect(r[k].abst, k).toBeGreaterThanOrEqual(0.59); // never on one spot: 60 cm apart at least
  }
  expect(r.zwanzig.n).toBe(20);
  expect(r.lagen.erster).toEqual([100, 100]); // the first stays where it is, the far one too
  expect(r.lagen.fern).toEqual([300, 300]);
  expect(r.lagen.abst).toBeGreaterThanOrEqual(26); // no symbol on another
  // „TV“ finds a player, a soundbar; „Lampen“ a light; the stove before the cupboard with an oven; a room's name finds; nothing else
  expect(r.wertung.map((x) => (x === Infinity ? 'keine' : x))).toEqual([0, 0, 'keine', 0, 0, 2, 1, 'keine']);
  expect(r.kurz).toEqual(['Hängeleuchte', 'Wandlicht', 'Küchenzeile', 'Lampe', 'Licht', 'Badewannenlicht', 'Licht', 'Küche']);
  // a label never cut (owner 2026-12-21, „radikal einfach“): the name, a shorter form that still says it, or none
  expect(r.passend).toEqual(['Küchenzeile', 'Zeile', '', 'Tisch', 'Möbel']);
  expect(r.formen).toEqual([['Couchtisch', 'Tisch'], ['Unbekanntes Möbel', 'Möbel'], ['Bügelbrett', 'Brett'], ['Palme'], ['Deckenspot Treppe', 'Deckenspot', 'Spot']]); // never only where it is
});

test('ablauf:A-51 an admin finds the TV and a lamp in the list, taps one, it is chosen on the plan; symbols and labels never overlap; dragged, it stays', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht')).toBeVisible();
  await page.waitForTimeout(700);
  const sicht = () => page.evaluate(() => ({ symbole: window.rundgangDraufsicht.symbole, etiketten: window.rundgangDraufsicht.etiketten, geraete: window.rundgangDraufsicht.geraete }));
  let s = await sicht();
  // every device of the Erdgeschoss has its symbol (the four without a place in the Wohnzimmer too), none on another
  expect(s.symbole.map((x) => x.id).sort()).toEqual(['cover.kuechenjalousie', 'cover.wohnzimmer', 'light.kueche', 'light.leselampe', 'light.regal', 'light.stehlampe', 'light.treppe',
    'light.wandlicht', 'media_player.radio', 'media_player.soundbar', 'media_player.tv']);
  for (const [i, a] of s.symbole.entries()) for (const b of s.symbole.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2 * a.r);
  // the labels: some, none over another, none over a symbol but its own
  expect(s.etiketten.length).toBeGreaterThanOrEqual(5);
  for (const [i, a] of s.etiketten.entries()) for (const b of s.etiketten.slice(i + 1)) expect(ueberlappen(a, b), `${a.text} / ${b.text}`).toBe(false);
  expect(s.etiketten.map((e) => e.text)).toContain('Licht'); // „Wohnzimmerlicht“ in the Wohnzimmer: the room's name before it left out
  const ohne = s.geraete.filter((d) => d.ohnePlatz).map((d) => d.id).sort();
  expect(ohne).toEqual(['light.leselampe', 'light.regal', 'light.wandlicht', 'media_player.radio', 'media_player.soundbar']); // the linked ones stand at their thing
  await page.screenshot({ path: info.outputPath('geraete-draufsicht.png') });
  // the list: by room, „noch ohne Platz“ said
  await page.locator('#draufsicht [data-geraete]').click();
  await expect(page.locator('#draufsicht [data-geraete-feld]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-geraete-liste] p')).toHaveText('11 Geräte, 5 noch ohne Platz'); // the stair's lights are at the stair
  await expect(page.locator('#draufsicht [data-geraete-liste] h3')).toHaveText(['Küche', 'Wohnzimmer']);
  // „TV“: the players, the TV first; no lamp
  await page.locator('#draufsicht [data-suche]').fill('TV');
  const namen = () => page.locator('#draufsicht [data-geraete-liste] button').evaluateAll((bs) => bs.map((b) => b.firstChild.textContent));
  await expect.poll(namen).toEqual(['Fernseher', 'Radio', 'Soundbar']);
  await page.locator('#draufsicht [data-suche]').fill('Lampe');
  await expect.poll(namen).toEqual(['Küchenlicht', 'Leselampe', 'Regalleuchte', 'Stehlampe', 'Treppenlicht', 'Wohnzimmerlicht']);
  // „Ofen“: the stove, a thing of the photos
  await page.locator('#draufsicht [data-suche]').fill('Ofen');
  await expect.poll(namen).toEqual(['Kaminofen']);
  await page.locator('#draufsicht [data-suche]').fill('Fernsehturm');
  await expect(page.locator('#draufsicht [data-geraete-liste] p')).toHaveText('Nichts gefunden für „Fernsehturm“.');
  await page.screenshot({ path: info.outputPath('geraete-nichts.png') });
  await page.locator('#draufsicht [data-suche]').fill('Soundbar');
  await page.screenshot({ path: info.outputPath('geraete-suche.png') });
  await page.locator('#draufsicht [data-geraete-liste] button', { hasText: 'Soundbar' }).click();
  // chosen: the list closes, the plan shows it, its label is drawn, the line says what to do
  await expect(page.locator('#draufsicht [data-geraete-feld]')).toBeHidden();
  expect(await page.evaluate(() => window.rundgangDraufsicht.gewaehlt)).toBe('g:media_player.soundbar');
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Soundbar (Wohnzimmer), noch ohne Platz: ziehen zum Verschieben.');
  expect(ereignisse('gefunden').at(-1)).toMatchObject({ ding: 'Soundbar', geraet: 'media_player.soundbar', suche: 'Soundbar' });
  await page.waitForTimeout(600);
  s = await sicht();
  expect(s.etiketten.find((e) => e.gewaehlt)).toMatchObject({ text: 'Soundbar' });
  await page.screenshot({ path: info.outputPath('geraete-gewaehlt.png') });
  // drag it a metre to the right: saved under its id, it has a place now, in the walk too
  const vorher = s.geraete.find((d) => d.id === 'media_player.soundbar');
  const wo = await page.evaluate(() => window.rundgangDraufsicht.symbol('media_player.soundbar'));
  const mPx = (await page.evaluate(() => window.rundgangDraufsicht.bildschirm('Ecksofa'))).mPx;
  await page.mouse.move(wo.x, wo.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(wo.x + (mPx * i) / 10, wo.y);
  await page.mouse.up();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Gespeichert', { timeout: 10_000 });
  expect(ereignisse('stellen').at(-1)).toMatchObject({ name: 'Soundbar' });
  await expect.poll(async () => (await sicht()).geraete.find((d) => d.id === 'media_player.soundbar').vonHand).toBe(true);
  const nachher = (await sicht()).geraete.find((d) => d.id === 'media_player.soundbar');
  expect(nachher.ohnePlatz).toBe(false);
  expect(nachher.x).toBeCloseTo(vorher.x + 1, 1);
  expect((await geraet(page, 'media_player.soundbar')).x).toBeCloseTo(vorher.x + 1, 1);
  await mehr(page);
  await expect(page.locator('#draufsicht [data-zurueck]')).toBeVisible();
  // „Zurücksetzen“: back without a place
  await page.locator('#draufsicht [data-zurueck]').click();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Zurückgesetzt', { timeout: 10_000 });
  await expect.poll(async () => (await sicht()).geraete.find((d) => d.id === 'media_player.soundbar').ohnePlatz).toBe(true);
});

test('ablauf:A-52 the stove is a black box stove, glass door and side window, logs under it, its flue up and back; the TV a flat screen', async ({ page }, info) => {
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.name === 'Kaminofen'), null, { timeout: 15_000 });
  const ofen = (await page.evaluate(() => window.rundgangDinge.moebelListe)).find((m) => m.name === 'Kaminofen');
  expect(ofen).toMatchObject({ form: 'kamin', raum: 'küche' });
  expect(ofen.oben).toBeGreaterThan(1.6); // its 1.55 m and the flue above it: a stove, not a chimney to the ceiling
  expect(ofen.oben).toBeLessThan(2.0);
  // the shape (owner's photo 2026-12-21): a black box, a large glass door and a side window with the fire behind, the
  // logs under it, a pipe going up to 1.9 m and bending back into the wall
  const teile = await page.evaluate(async () => {
    const { formBauen } = await import('./formen.js');
    const THREE = await import('./three.min.js');
    const rollen = [];
    const { g, oben } = formBauen(THREE, { form: 'kamin', name: 'Kaminofen', b: 0.5, t: 0.42, h: 1.55 }, (r) => { rollen.push(r); return new THREE.MeshBasicMaterial(); }, { decke: 2.6, wandAb: 0.2 });
    const zyl = g.children.filter((k) => k.geometry.type === 'CylinderGeometry' && rollen[g.children.indexOf(k)] === 'dunkel').length;
    const tv = formBauen(THREE, { form: 'tv', name: 'Fernseher', b: 1.25, t: 0.08, h: 0.72 }, () => new THREE.MeshBasicMaterial(), { ab: 0.5 });
    return { rollen, zyl, oben, tvOben: tv.oben };
  });
  {
    expect(teile.rollen).toEqual(expect.arrayContaining(['dunkel', 'glut', 'metall', 'glas', 'ofenglas', 'scheit']));
    expect(teile.rollen.filter((x) => x === 'glas')).toHaveLength(2); // the door and the side window
    expect(teile.zyl).toBe(3); // up, the elbow, back into the wall
    expect(teile.oben).toBeCloseTo(1.9, 2);
    expect(teile.tvOben).toBeCloseTo(0.07 + 0.72, 2); // on its foot on the box
  }
  await setze(page, { x: ofen.x + 0.9, y: ofen.y + 1.5, blick: (Math.atan2(-0.9, -1.5) * 180) / Math.PI, neigung: -0.12 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('kaminofen.png') });
});

// ---- the plan's things that are devices (owner 2026-12-20: „auf den Fotos siehst du doch auch Lampen und Spots“) ----
test('ablauf:A-55 spots in the ceiling, a pendant, a floor uplighter, a strip and a washing machine of the plan are their devices; a sensor says what it sees', async ({ page }, info) => {
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.geraete.some((d) => d.id === 'light.badspots'), null, { timeout: 15_000 });
  const alle = async () => Object.fromEntries((await page.evaluate(() => window.rundgangDinge.geraete)).map((d) => [d.id, d]));
  let g = await alle();
  // three spots on one dimmer: one device, three lit things, flush in the Bad's ceiling (4.9 m), each a cone of light
  expect(g['light.badspots']).toMatchObject({ form: 'spot', teile: 3, kegel: true, an: true, geschaetzt: false });
  expect(g['light.badspots'].hoehe).toBeCloseTo(4.9 - 0.008, 2);
  expect(g['light.badspots'].lichter).toEqual(['#ffd6aa', '#ffd6aa', '#ffd6aa']); // its live colour on each
  // the pendant the plan names for its own lamp hangs where the plan says, the uplighter washes its wall in its colour
  expect(g['light.bad_haenge']).toMatchObject({ form: 'haenge', moebel: 'Hängeleuchte', teile: 1 });
  expect([g['light.bad_haenge'].x, g['light.bad_haenge'].y]).toEqual([1.5, 6.0]);
  expect(g['light.fluter']).toMatchObject({ form: 'fluter', wand: true, lichter: ['#783cff'] });
  expect(g['light.fluter'].hoehe).toBeLessThan(2.8 + 0.5); // on the floor, not a standing lamp
  // a strip on a plug: at its height under the mirror's top; a washing machine on a plug: drawn as itself, its light on it
  expect(g['switch.spiegelleuchte']).toMatchObject({ form: 'leiste' });
  expect(g['switch.spiegelleuchte'].hoehe).toBeCloseTo(2.8 + 2.05, 1);
  expect(g['switch.waschmaschine']).toMatchObject({ form: 'anzeige', an: true });
  const liste = await page.evaluate(() => window.rundgangDinge.moebelListe);
  expect(liste.find((m) => m.name === 'Waschmaschine')).toMatchObject({ form: 'geraet', geraet: 'switch.waschmaschine' });
  expect(liste.filter((m) => m.name === 'Deckenspot').map((m) => m.form)).toEqual(['spot']); // the one on no device: just a spot
  // a tap switches the group: every spot goes dark together; the washing machine's plug goes off
  await page.evaluate(() => window.rundgangDinge.schalten('light.badspots'));
  await expect.poll(async () => (await alle())['light.badspots'].an).toBe(false);
  g = await alle();
  expect(new Set(g['light.badspots'].lichter).size).toBe(1);
  expect(g['light.badspots'].lichter[0]).not.toBe('#ffd6aa');
  await page.evaluate(() => window.rundgangDinge.schalten('switch.waschmaschine'));
  await expect.poll(async () => (await alle())['switch.waschmaschine'].an).toBe(false);
  // the sensor: small on its wall, a tap says what it sees and what it measures, never „schaltet“; its reading is no device
  expect(g['binary_sensor.bad_bewegung']).toMatchObject({ form: 'sensor' });
  expect(g['sensor.bad_temperatur']).toBeUndefined();
  await page.evaluate(() => window.rundgangDinge.schalten('binary_sensor.bad_bewegung'));
  await expect(page.locator('#hinweis span')).toHaveText('Bewegungsmelder Bad: Bewegung · 18,5 °C');
  // look at the Bad: the spots, the uplighter's purple wall
  await setze(page, { etage: '1_og', x: 1.2, y: 4.6, blick: 70, neigung: 0.15 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('bad-spots-fluter.png') });
  // the top view: the spots as rings, the sensor as a dot, the devices' symbols at their things, none on another
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await page.evaluate(() => window.rundgang.wechsle('1_og'));
  await page.locator('#stellen').click();
  await page.waitForTimeout(700);
  const s = await page.evaluate(() => window.rundgangDraufsicht.symbole);
  expect(s.map((x) => x.id)).toEqual(expect.arrayContaining(['light.badspots', 'light.fluter', 'switch.spiegelleuchte', 'binary_sensor.bad_bewegung']));
  for (const [i, a] of s.entries()) for (const b of s.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2 * a.r);
  const spots = (await page.evaluate(() => window.rundgangDraufsicht.geraete)).find((d) => d.id === 'light.badspots');
  expect(spots).toMatchObject({ amDing: true, ziehbar: false, x: 2.3, y: 4.6 });
  await page.screenshot({ path: info.outputPath('bad-draufsicht.png') });
});

test('ablauf:A-56 a blind with no place stands over its room\'s window, shut or open as it is; a tap opens it', async ({ page }, info) => {
  const wahl = await page.evaluate(async () => {
    const { fensterWahl } = await import('./dinge.js');
    const ks = [{ raum: 'wohnen', flaeche: 4 }, { raum: 'essen', flaeche: 1 }, { raum: 'küche', flaeche: 1.2 }];
    return [fensterWahl('Esszimmerjalousien', ks), fensterWahl('Wohnzimmerjalousien', ks), fensterWahl('Küchenjalousien', ks), fensterWahl('Jalousie', ks),
      fensterWahl('Jalousie', ks, new Set([0])), fensterWahl('Jalousie', [])];
  });
  expect(wahl).toEqual([1, 0, 2, 0, 2, -1]); // the name's side, else the biggest, a taken one last, none: none
  await geladen(page);
  const rollo = async () => (await page.evaluate(() => window.rundgangDinge.geraete)).find((d) => d.id === 'cover.kuechenjalousie');
  await expect.poll(async () => (await rollo())?.fenster).toBe(true);
  let r = await rollo();
  // the Küche's biggest opening, its sliding glass door on the wall „hinten“ (x 1.5, y 7.1, 1.6 wide, 2.1 high), bigger than
  // its window: on its inner face, shut
  expect(r.x).toBeCloseTo(1.5, 2);
  expect(r.y).toBeGreaterThan(6.85); expect(r.y).toBeLessThan(7.1);
  expect(r).toMatchObject({ an: false, behang: 2.1 });
  await setze(page, { x: 1.5, y: 4.6, blick: 0, neigung: 0 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('kueche-jalousie-zu.png') });
  await page.evaluate(() => window.rundgangDinge.schalten('cover.kuechenjalousie'));
  await expect.poll(async () => (await rollo()).an).toBe(true);
  r = await rollo();
  expect(r.behang).toBeCloseTo(0.1, 2); // drawn up into its box
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('kueche-jalousie-offen.png') });
  const liste = await page.evaluate(() => window.rundgangDinge.geraeteListe);
  expect(liste.find((d) => d.id === 'cover.kuechenjalousie')).toMatchObject({ ohnePlatz: false, fenster: true });
});

// ---- walking (owner 2026-12-20: „Zum Steuern: lass uns einen Joystick bitte permanent einblenden.“) ----
test('ablauf:A-57 the joystick is always there; dragging its knob walks, letting go stops, a drag elsewhere only looks', async ({ page }, info) => {
  await geladen(page);
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  const r = await stick.boundingBox(), vp = page.viewportSize();
  expect(r.width).toBeGreaterThanOrEqual(100); expect(r.width).toBeLessThanOrEqual(120);
  expect(r.x).toBeLessThan(vp.width / 3); expect(r.y + r.height).toBeGreaterThan(vp.height * 0.7); // bottom left
  // never on the floors' buttons or the little map
  const trifft = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const b of [...(await page.locator('#kopf button').all()), page.locator('#karte')]) expect(trifft(r, await b.boundingBox())).toBe(false);
  await page.screenshot({ path: info.outputPath('joystick.png') });
  await setze(page, { x: 2.5, y: 3.0, blick: 0, neigung: 0 });
  await page.waitForTimeout(300);
  const wo = () => page.evaluate(() => ({ ...window.rundgang.position, blick: window.rundgang.blick }));
  const vorher = await wo();
  // the knob pushed up (forward) with the mouse, as a finger would: the view walks forward (+y at blick 0)
  const mx = r.x + r.width / 2, my = r.y + r.height / 2;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  await page.mouse.move(mx, my - 40, { steps: 4 });
  await page.waitForTimeout(700);
  const unterwegs = await wo();
  expect(unterwegs.y - vorher.y).toBeGreaterThan(0.2);
  expect(Math.abs(unterwegs.x - vorher.x)).toBeLessThan(0.1);
  expect(await page.locator('#stick i').evaluate((e) => getComputedStyle(e).transform)).not.toBe('none');
  await page.mouse.up();
  await page.waitForTimeout(200);
  const los = await wo();
  await page.waitForTimeout(500);
  const danach = await wo();
  expect(Math.hypot(danach.x - los.x, danach.y - los.y)).toBeLessThan(0.01); // let go: it stops
  await expect.poll(() => page.locator('#stick i').evaluate((e) => getComputedStyle(e).transform)).toMatch(/none|matrix\(1, 0, 0, 1, 0, 0\)/);
  // a drag on the rest of the screen turns the view, and walks not a step
  await page.mouse.move(vp.width * 0.7, vp.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(vp.width * 0.7 + 100, vp.height * 0.5, { steps: 5 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  const gedreht = await wo();
  expect(Math.abs(gedreht.blick - danach.blick)).toBeGreaterThan(10);
  expect(Math.hypot(gedreht.x - danach.x, gedreht.y - danach.y)).toBeLessThan(0.01);
});

// ---- round 3 (owner 2026-12-21, on his phone) ----
const admin = async (page) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
};
const zweiD = async (page) => {
  await page.locator('#ansicht').click();
  await expect(page.locator('#draufsicht')).toBeVisible();
  await page.waitForTimeout(500);
};
const draufsicht = (page) => page.evaluate(() => ({ zoom: window.rundgangDraufsicht.zoom, etage: window.rundgangDraufsicht.etage, offen: window.rundgangDraufsicht.offen,
  bearbeiten: window.rundgangDraufsicht.bearbeiten, etiketten: window.rundgangDraufsicht.etiketten, status: window.rundgangDraufsicht.status }));
// two fingers on the screen, as a phone sends them (touch → pointer events): from a to b, each a pair of points
async function zweiFinger(page, von, nach, schritte = 6) {
  const cdp = await page.context().newCDPSession(page);
  const punkte = (ps) => ps.map(([x, y], id) => ({ x, y, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punkte(von) });
  for (let i = 1; i <= schritte; i++) {
    const t = i / schritte, ps = von.map(([x, y], k) => [x + (nach[k][0] - x) * t, y + (nach[k][1] - y) * t]);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punkte(ps) });
    await page.waitForTimeout(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

// owner 2026-12-21: „Möbel stellen: hier muss man zoomen können, sonst ist das zu klein.“
test('ablauf:A-58 the top view zooms with two fingers and the wheel, pans, „Ganzes Geschoss“ resets; labels keep their size; a drag still places while zoomed', async ({ page }, info) => {
  await admin(page);
  await zweiD(page);
  // the fingers round the Stehlampe: its name is there before and after (the family's view names devices only)
  const lampe = await page.evaluate(() => window.rundgangDraufsicht.symbol('light.stehlampe')), mx = lampe.x, my = lampe.y - 30;
  const vorher = await draufsicht(page);
  expect(vorher.zoom.z).toBe(1);
  await expect(page.locator('#draufsicht [data-ganz]')).toBeHidden();
  const hoehe = (s) => Math.max(...s.etiketten.map((e) => e.y1 - e.y0));
  // pinch: the fingers 80 px apart, then 240: three times as big
  await zweiFinger(page, [[mx - 40, my], [mx + 40, my]], [[mx - 120, my], [mx + 120, my]]);
  await expect.poll(async () => (await draufsicht(page)).zoom.z).toBeGreaterThan(2.5);
  expect(ereignisse('zoom').at(-1)).toMatchObject({ etage: 'erdgeschoss' });
  expect(ereignisse('zoom').at(-1).z).toBeGreaterThan(2.5);
  const gross = await draufsicht(page);
  expect(Math.abs(hoehe(gross) - hoehe(vorher))).toBeLessThanOrEqual(2); // the names stay as big as they were
  await expect(page.locator('#draufsicht [data-ganz]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('zoom-gekniffen.png') });
  // two fingers moved together: the picture follows
  await zweiFinger(page, [[mx - 60, my], [mx + 60, my]], [[mx - 60, my + 80], [mx + 60, my + 80]]);
  const geschoben = await draufsicht(page);
  expect(geschoben.zoom.ty - gross.zoom.ty).toBeGreaterThan(40);
  // „Ganzes Geschoss“: back to the whole floor
  await page.locator('#draufsicht [data-ganz]').click();
  await expect.poll(async () => (await draufsicht(page)).zoom).toEqual({ z: 1, tx: 0, ty: 0 });
  await expect(page.locator('#draufsicht [data-ganz]')).toBeHidden();
  // the mouse's wheel zooms round the pointer: the sofa stays under it
  const sofa0 = await page.evaluate(() => window.rundgangDraufsicht.bildschirm('Ecksofa'));
  await page.mouse.move(sofa0.mitte.x, sofa0.mitte.y);
  await page.mouse.wheel(0, -1200);
  await expect.poll(async () => (await draufsicht(page)).zoom.z).toBeGreaterThan(1.5);
  const sofa1 = await page.evaluate(() => window.rundgangDraufsicht.bildschirm('Ecksofa'));
  expect(Math.hypot(sofa1.mitte.x - sofa0.mitte.x, sofa1.mitte.y - sofa0.mitte.y)).toBeLessThan(6);
  expect(sofa1.mPx).toBeGreaterThan(sofa0.mPx * 1.5);
  // the admin's mode, zoomed: the sofa dragged half a metre lands half a metre on
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht')).toHaveAttribute('data-bearbeiten', 'true');
  const liste = () => page.evaluate(() => window.rundgangDraufsicht.liste.find((m) => m.name === 'Ecksofa'));
  const a = await liste(), s = await page.evaluate(() => window.rundgangDraufsicht.bildschirm('Ecksofa'));
  await page.mouse.move(s.mitte.x, s.mitte.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(s.mitte.x + (s.mPx * 0.5 * i) / 10, s.mitte.y);
  await page.mouse.up();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Gespeichert', { timeout: 10_000 });
  const b = await liste();
  expect(b.x - a.x).toBeCloseTo(0.5, 1);
  await page.screenshot({ path: info.outputPath('zoom-gezogen.png') });
  await mehr(page);
  await page.locator('#draufsicht [data-zurueck]').click();
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Zurückgesetzt', { timeout: 10_000 });
});

// owner 2026-12-21: „Man sollte zwischen 3D und Draufsicht (2D) mit den Geräten drauf einfach hin und her schalten können.“
test('ablauf:A-59 everyone switches 3D ⇄ 2D; the devices are live there, a tap switches a lamp; floors switch; back in 3D where one was', async ({ page }, info) => {
  await geladen(page);
  await expect(page.locator('#stellen')).toBeHidden(); // anna is no admin
  await setze(page, { etage: 'erdgeschoss', x: 2.0, y: 1.5, blick: 40, neigung: 0 });
  await page.waitForTimeout(300);
  const wo = () => page.evaluate(() => ({ ...window.rundgang.position, etage: window.rundgang.etage, blick: Math.round(window.rundgang.blick) }));
  const vorher = await wo();
  expect(await page.evaluate(() => document.body.dataset.ansicht)).toBe('3d'); // one switch „2D | 3D“, the view you are in marked
  await zweiD(page);
  expect(await page.evaluate(() => document.body.dataset.ansicht)).toBe('2d');
  await expect(page.locator('#stick')).toBeHidden();
  await expect(page.locator('#stellen')).toBeHidden(); // placing is an admin's
  expect(ereignisse('draufsicht').at(-1)).toMatchObject({ offen: true, bearbeiten: false, etage: 'erdgeschoss' });
  // the Stehlampe is off; a tap on its symbol: „schaltet …“, then Homes' sentence, and it is on, in 2D and in the walk
  expect((await page.evaluate(() => window.rundgangDinge.zustand('light.stehlampe'))).an).toBe(false);
  const ziel = await page.evaluate(() => window.rundgangDraufsicht.symbol('light.stehlampe'));
  await page.mouse.click(ziel.x, ziel.y);
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Stehlampe: schaltet …', { timeout: 2000 }).catch(() => {}); // may be over already
  await expect(page.locator('#draufsicht [role=status]')).toHaveText('Stehlampe: an', { timeout: 10_000 });
  expect(ereignisse('tippen').at(-1)).toMatchObject({ geraet: 'light.stehlampe', etage: 'erdgeschoss' });
  await expect.poll(async () => (await geraet(page, 'light.stehlampe')).an).toBe(true);
  await page.screenshot({ path: info.outputPath('2d-lampe-an.png') });
  // a floor's button: that floor from above
  await page.locator('#etagen button', { hasText: '1 OG' }).click();
  await expect.poll(async () => (await draufsicht(page)).etage).toBe('1_og');
  await page.screenshot({ path: info.outputPath('2d-1og.png') });
  // „3D“: back where one stood, looking where one looked
  await page.locator('#ansicht').click();
  await expect(page.locator('#draufsicht')).toBeHidden();
  await expect(page.locator('#stick')).toBeVisible();
  const danach = await wo();
  expect(danach.etage).toBe(vorher.etage);
  expect(danach.x).toBeCloseTo(vorher.x, 2); expect(danach.y).toBeCloseTo(vorher.y, 2);
  expect(danach.blick).toBe(vorher.blick);
  // an admin: „Möbel stellen“ is a mode of the top view, „Fertig“ ends it and stays in 2D
  await admin(page);
  await zweiD(page);
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht')).toHaveAttribute('data-bearbeiten', 'true');
  await page.locator('#draufsicht [data-fertig]').click();
  await expect(page.locator('#draufsicht')).toHaveAttribute('data-bearbeiten', 'false');
  await expect(page.locator('#draufsicht')).toBeVisible();
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
});

// owner 2026-12-21: „Und wenn wir Karten übereinander legen, sieht man das nur beim Editieren statt immer.“
test('ablauf:A-60 Robert\'s map is a layer of the top view for everyone, kept on this device', async ({ page }, info) => {
  await geladen(page);
  await zweiD(page);
  const ebene = page.locator('#draufsicht [data-ebene]');
  await expect(ebene).toBeVisible();
  await expect(ebene).toHaveAttribute('aria-pressed', 'false');
  const farbe = () => page.evaluate(() => window.rundgangDraufsicht.farbeBei([4.0, 2.0]));
  const ohne = await farbe();
  await ebene.click();
  await expect(ebene).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'karte', an: true, karte: true });
  await page.screenshot({ path: info.outputPath('2d-roberts-karte.png') });
  // the next time: still on
  await page.reload();
  await geladen(page);
  await zweiD(page);
  await expect(page.locator('#draufsicht [data-ebene]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
});

// owner 2026-12-21: „Durch die Decken scheinen die Wände von oben durch.“
test('ablauf:A-61 no ceiling lets the floor above show through, every floor; a spot overhead is a small ring', async ({ page }, info) => {
  test.setTimeout(150_000); // every room of three floors, looked at from below: a minute on a slow machine
  await geladen(page);
  const d = await page.evaluate(() => window.rundgang.decken());
  expect(d.strahlen).toBeGreaterThan(100);
  expect(d.falsch, JSON.stringify(d.beispiele)).toBe(0);
  // from below, looking up in each room of the Erdgeschoss and the Keller: hiding the floors above changes nothing
  for (const p of [{ etage: 'erdgeschoss', x: 2.0, y: 2.0 }, { etage: 'erdgeschoss', x: 1.5, y: 5.5 }, { etage: 'keller', x: 1.5, y: 2.0 }, { etage: '1_og', x: 2.0, y: 2.5 }]) {
    for (const blick of [45, 225]) {
      await setze(page, { ...p, blick, neigung: 0.9 });
      await page.waitForTimeout(300);
      const s = await page.evaluate(() => window.rundgang.durchscheinen());
      expect(s.anteil, `${p.etage} ${p.x},${p.y} ${blick}`).toBeLessThan(0.002);
    }
  }
  // right under a spot of the Bad: a ring of a few centimetres, no disc
  await setze(page, { etage: '1_og', x: 2.3, y: 5.4, blick: 0, neigung: 1.5 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('spot-ueber-mir.png') });
  const gross = await page.evaluate(() => window.rundgangDinge.geraete.find((g) => g.id === 'light.badspots'));
  expect(gross).toMatchObject({ form: 'spot' });
});

// owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim Haus begehen sieht.“
test('ablauf:A-62 Robert\'s Wi-Fi is a layer: three colours in 2D with the day measured, a soft tint in 3D', async ({ page }, info) => {
  await geladen(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.wlanIrgendwo)).toBe(true);
  expect(ereignisse('geraete').at(-1).wlan).toEqual(['erdgeschoss']);
  await zweiD(page);
  const knopf = page.locator('#draufsicht [data-wlan]');
  await expect(knopf).toBeVisible();
  const farbe = () => page.evaluate(() => window.rundgangDraufsicht.farbeBei([3.0, 2.0]));
  const ohne = await farbe();
  await knopf.click();
  await expect(knopf).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(farbe).not.toEqual(ohne);
  await expect(page.locator('#draufsicht [data-legende]')).toContainText('WLAN, von Robert gemessen am 19.12.');
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'wlan', an: true, da: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('2d-wlan.png') });
  // the 1 OG has no map: said in a sentence, nothing drawn
  await page.locator('#etagen button', { hasText: '1 OG' }).click();
  await expect(page.locator('#draufsicht [data-legende] ul')).toBeHidden();
  await expect(page.locator('#draufsicht [data-legende]')).not.toContainText('gemessen am');
  await page.locator('#ansicht').click();
  // in the walk: the button „WLAN“ is on (the same layer), the floor is tinted
  await expect(page.locator('#bedienung [data-wlan]')).toBeVisible();
  await expect(page.locator('#bedienung [data-wlan]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.rundgangDinge.wlanSichtbar)).toBeTruthy();
  await setze(page, { etage: 'erdgeschoss', x: 3.0, y: 2.0, blick: 0, neigung: -0.6 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('3d-wlan.png') });
  await page.locator('#bedienung [data-wlan]').click();
  await expect(page.locator('#bedienung [data-wlan]')).toHaveAttribute('aria-pressed', 'false');
});

// owner 2026-12-21: „In der Küche fehlt der Backofen.“
test('ablauf:A-63 an oven and a microwave in a tall cabinet show their fronts on its face', async ({ page }, info) => {
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.name === 'Backofen'), null, { timeout: 15_000 });
  const liste = await page.evaluate(() => window.rundgangDinge.moebelListe.filter((m) => m.raum === 'atelier'));
  const ofen = liste.find((m) => m.name === 'Backofen'), mikro = liste.find((m) => m.name === 'Mikrowelle');
  // written in the cabinet's middle (x 5.7); drawn on its front face (x 5.4), not inside it
  for (const m of [ofen, mikro]) { expect(m.form).toBe('geraet'); expect(m.x).toBeLessThan(5.41); expect(m.x).toBeGreaterThan(5.3); }
  expect(ereignisse('vor_die_front').map((e) => e.ding)).toEqual(expect.arrayContaining(['Backofen', 'Mikrowelle']));
  // the shape: dark glass, a display, a handle
  const rollen = await page.evaluate(async () => {
    const { formBauen } = await import('./formen.js');
    const THREE = await import('./three.min.js');
    const r = [];
    formBauen(THREE, { form: 'geraet', name: 'Backofen', b: 0.56, t: 0.03, h: 0.6 }, (x) => { r.push(x); return new THREE.MeshBasicMaterial(); }, {});
    return r;
  });
  expect(rollen).toEqual(expect.arrayContaining(['ofenglas', 'anzeige', 'griff']));
  // standing in front of the cabinet, looking at the oven: the middle of the picture is its dark door, not the cupboard
  await setze(page, { etage: '1_og', x: 4.35, y: 7.8, boden: 1.3, blick: 90, neigung: -0.62 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('backofen.png') });
  const px = await page.evaluate(() => {
    const c = document.querySelector('#welt canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'), p = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width / 2), Math.floor(c.height * 0.45), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); // GL's y from below: under the handle
    return [...p];
  });
  expect(px[0] + px[1] + px[2], `the oven's door: ${px}`).toBeLessThan(250);
});

// the coordinator's look (2026-12-21): the Bad's things as they are; the owner's photo of the stair
test('ablauf:A-64 a basin, a toilet, the stair\'s fittings: open treads, the wall rail, the step lights glow with their device', async ({ page }, info) => {
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.name === 'Toilette'), null, { timeout: 15_000 });
  const bad = await page.evaluate(() => window.rundgangDinge.moebelListe.filter((m) => m.raum === 'bad'));
  expect(bad.find((m) => m.name === 'Waschbecken')).toMatchObject({ form: 'waschbecken' });
  expect(bad.find((m) => m.name === 'Toilette')).toMatchObject({ form: 'toilette' });
  const S = (await page.evaluate(() => window.rundgang.treppen)).find((t) => t.von === 'erdgeschoss');
  expect(S.ausstattung).toMatchObject({ wand: 1, offen: true, schwarz: true, holz: true, licht: { anzahl: 4, seite: 1, geraet: 'light.treppe' } });
  expect(S.stufenlichter).toBe(4);
  const start = ereignisse('start').at(-1);
  expect(start.treppenteile.setzstufen).toBeLessThan(13 + 1); // the cellar stair keeps its risers, this one has none
  expect(start.treppenteile.halbwaende).toBeGreaterThan(0);
  // the step lights are the device light.treppe: off, a tap on the device, on
  const lichter = () => page.evaluate(() => window.rundgangDinge.zusatzLichter('light.treppe'));
  expect(await lichter()).toEqual([{ an: false }, { an: false }, { an: false }, { an: false }]);
  expect((await page.evaluate(() => window.rundgangDinge.geraeteListe)).find((d) => d.id === 'light.treppe')).toMatchObject({ amDing: true, ohnePlatz: false });
  await page.evaluate(() => window.rundgangDinge.schalten('light.treppe'));
  await expect.poll(lichter).toEqual([{ an: true }, { an: true }, { an: true }, { an: true }]);
  await setze(page, { etage: 'erdgeschoss', x: 5.0, y: 4.3, blick: 20, neigung: 0.15 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('treppe.png') });
  await setze(page, { etage: '1_og', x: 1.3, y: 5.0, blick: 120, neigung: -0.3 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('bad-wc.png') });
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
});

// owner 2026-12-21: „Oben sollte man eine Dachschräge haben, bzw. draußen darüber ein Dach und keine Wand.“
test('ablauf:A-65 the top floor wears its roof: pitched planes over it, no wall above the eaves, a dormer\'s flat roof, a roof window', async ({ page }, info) => {
  await geladen(page);
  const start = ereignisse('start').at(-1);
  expect(start.dach).toMatchObject({ flaechen: 2, fenster: 1 });
  expect(start.dach.gaube).toBeGreaterThan(0);
  const oben = (x, y) => page.evaluate(([a, b]) => window.rundgang.dach(a, b).oben, [x, y]);
  // over the whole roofed part, from above, the first thing is the roof: no wall pokes through
  for (let x = 0.05; x <= 3.0; x += 0.5) {
    for (let y = 0.0; y <= 7.2; y += 0.4) {
      const o = await oben(x, y);
      expect(o && o.teil, `${x.toFixed(2)},${y.toFixed(2)}: ${JSON.stringify(o)}`).toBe('dach');
    }
  }
  for (let x = 3.3; x <= 6.1; x += 0.5) expect((await oben(x, 1.0)).teil, `front ${x}`).toBe('dach');
  // behind the ridge over the Flur, no back plane: the dormer's flat roof at the floor's top
  const flach = await oben(4.5, 5.5);
  expect(flach).toMatchObject({ teil: 'dach', was: 'flachdach' });
  expect(flach.z).toBeCloseTo(2.6 + 2.5 + 0.2, 1); // on the floor's walls, 20 cm thick
  // the ridge: highest in the middle
  const vorn = await oben(1.0, 1.0), first = await oben(1.0, 3.7), hinten = await oben(1.0, 6.5);
  expect(first.z).toBeGreaterThan(vorn.z + 2); expect(first.z).toBeGreaterThan(hinten.z + 2);
  await setze(page, { etage: 'erdgeschoss', x: -6, y: -5, blick: 45, neigung: 0.25 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('dach-aussen.png') });
  await setze(page, { etage: '1_og', x: 2.4, y: 5.3, blick: 340, neigung: 0.45 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('dach-bad-dachfenster.png') });
});

// owner 2026-12-21: the big blinds hang over the glass doors to the garden
test('ablauf:A-66 a blind the plan links hangs over both its glass doors, and a shut one never stops the walk', async ({ page }, info) => {
  await geladen(page);
  await expect.poll(() => ereignisse('jalousie').find((e) => e.geraet === 'cover.balkon')).toMatchObject({ oeffnungen: 2, tueren: 2 });
  const rollo = (await page.evaluate(() => window.rundgangDinge.geraete)).find((d) => d.id === 'cover.balkon');
  expect(rollo).toMatchObject({ an: false, fenster: true });
  expect(rollo.behang).toBeCloseTo(2.0, 1); // shut, down over the door
  expect((await page.evaluate(() => window.rundgangDinge.geraeteListe)).find((d) => d.id === 'cover.balkon')).toMatchObject({ ohnePlatz: false, fenster: true });
  await setze(page, { etage: '1_og', x: 4.3, y: 5.6, blick: 0, neigung: 0 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('balkon-jalousie-zu.png') });
  // walk through the shut door to the balcony
  await setze(page, { etage: '1_og', x: 3.55, y: 6.6, blick: 0, neigung: 0 });
  await page.waitForTimeout(300);
  await geheBis(page, () => window.rundgang.position.y > 7.6);
  expect(await page.evaluate(() => window.rundgang.raum)).toBe('balkon');
});

// owner 2026-12-21: „Die Karte von Robert kann ich nicht manuell ausrichten … das würde ich hier aber erwarten.“
test('ablauf:A-67 an admin lays Robert\'s map by hand: drag, twist, pinch when free, buttons, keys; the fit live; a search near it; a failed and a kept „Übernehmen“', async ({ page }, info) => {
  const fs = require('fs');
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="ebenen"]').click();
  await expect(page.locator('#draufsicht [data-ebene]')).toHaveAttribute('aria-pressed', 'true');
  const hand = () => page.evaluate(() => window.rundgangDraufsicht.hand);
  const status = page.locator('#draufsicht [role=status]'), knopf = page.locator('#draufsicht [data-hand]');
  await expect(knopf).toBeVisible();
  await expect(page.locator('#draufsicht [data-hand-feld]')).toBeHidden();
  // idle: where it lies now, the fit now and before (the same), the fine buttons
  await knopf.click();
  await expect(status).toContainText('Von Hand:', { timeout: 10_000 });
  await expect(status).toContainText('(vorher ');
  await expect(knopf).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#draufsicht [data-hand-feld]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-groesser="1"]')).toBeHidden(); // the scale fixed
  const h0 = await hand();
  expect(h0.fest).toBe(true);
  expect(h0.treffer).toBeCloseTo(h0.vorher, 5);
  expect(h0.treffer).toBeGreaterThan(0.85);
  expect(ereignisse('hand').at(-1)).toMatchObject({ an: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('hand-start.png') });
  // dragging: while the finger is down it says so; the map follows, the fit drops off the rooms
  await page.mouse.move(h0.mitte.x, h0.mitte.y);
  await page.mouse.down();
  await page.mouse.move(h0.mitte.x + 40, h0.mitte.y + 30, { steps: 5 });
  const mitten = await hand();
  expect(mitten.zieht).toBe(true);
  await expect(status).toHaveAttribute('data-art', 'laeuft');
  await page.mouse.up();
  const h1 = await hand();
  expect(h1.zieht).toBe(false);
  expect(Math.hypot(h1.pose.tx - h0.pose.tx, h1.pose.ty - h0.pose.ty)).toBeGreaterThan(0.3);
  expect(h1.treffer).toBeLessThan(h0.treffer - 0.05);
  expect(ereignisse('hand_gelegt').at(-1)).toMatchObject({ wie: 'ziehen' });
  await page.screenshot({ path: info.outputPath('hand-gezogen.png') });
  // two fingers turn it about them; with the scale fixed its size stays
  const c = h1.mitte;
  await zweiFinger(page, [[c.x - 60, c.y], [c.x + 60, c.y]], [[c.x - 56, c.y - 21], [c.x + 56, c.y + 21]]);
  const h2 = await hand();
  expect(Math.abs(h2.pose.w - h1.pose.w)).toBeGreaterThan(0.2);
  expect(h2.pose.s).toBeCloseTo(h1.pose.s, 6);
  // „Maßstab frei“: a pinch sizes it, within 4.5 … 5.5 cm a pixel
  await page.locator('#draufsicht [data-fest]').click();
  await expect(page.locator('#draufsicht [data-fest]')).toHaveText('Maßstab frei');
  await expect(page.locator('#draufsicht [data-groesser="1"]')).toBeVisible();
  await zweiFinger(page, [[c.x - 40, c.y], [c.x + 40, c.y]], [[c.x - 60, c.y], [c.x + 60, c.y]]);
  const h3 = await hand();
  expect(h3.pose.s).toBeGreaterThan(h2.pose.s);
  expect(h3.pose.s).toBeLessThanOrEqual(0.055 + 1e-9);
  await page.locator('#draufsicht [data-fest]').click();
  expect((await hand()).pose.s).toBeCloseTo(0.05, 6);
  // the buttons: ↺ 1° about its middle, „Spiegeln“ turns it over, its middle staying
  const h4 = await hand();
  await page.locator('#draufsicht [data-drehen="1"]').click();
  expect((await hand()).pose.w - h4.pose.w).toBeCloseTo(Math.PI / 180, 4);
  const vorSpiegel = await hand();
  await page.locator('#draufsicht [data-spiegeln]').click();
  const gespiegelt = await hand();
  expect(gespiegelt.pose.spiegel).toBe(!vorSpiegel.pose.spiegel);
  expect(Math.hypot(gespiegelt.mitte.x - vorSpiegel.mitte.x, gespiegelt.mitte.y - vorSpiegel.mitte.y)).toBeLessThan(1);
  await page.locator('#draufsicht [data-spiegeln]').click();
  // the keys: an arrow moves it 5 cm, and nothing else hears it (the walk does not move)
  const vorTaste = await hand(), wo = await rg(page);
  await page.keyboard.press('ArrowRight');
  expect((await hand()).pose.tx - vorTaste.pose.tx).toBeCloseTo(0.05, 5);
  expect((await rg(page)).x).toBeCloseTo(wo.x, 5);
  // „Vorschlag suchen“ from the hand's pose: near it, the fit back up, still by hand
  await page.locator('#draufsicht [data-suchen]').click();
  await expect(status).toContainText('Von Hand:', { timeout: 40_000 });
  const h5 = await hand();
  expect(h5.treffer).toBeGreaterThan(0.85);
  expect(ereignisse('vorschlag').at(-1)).toMatchObject({ von_hand: true });
  await page.screenshot({ path: info.outputPath('hand-nachgesucht.png') });
  // a save that fails says it in words and keeps the hand's pose
  await page.route('**/ausrichten/erdgeschoss', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern. Versuch es gleich noch einmal.' }) })
    : route.continue());
  await page.locator('#draufsicht [data-uebernehmen]').click();
  await expect(status).toHaveText('Das ließ sich nicht speichern. Versuch es gleich noch einmal.', { timeout: 10_000 });
  await expect(status).toHaveAttribute('data-art', 'fehler');
  expect((await hand()).pose).toEqual(h5.pose);
  await page.unroute('**/ausrichten/erdgeschoss');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f));
  // kept: the server's sentence, the mode ends, the map lies as laid (three tie points in roboterkarte.json)
  const datei = process.env.RUNDGANG_E2E_ROBOTERKARTE;
  try {
    await page.locator('#draufsicht [data-uebernehmen]').click();
    await expect(status).toHaveText('Übernommen: Roberts Karte liegt jetzt so auf dem Geschoss.', { timeout: 10_000 });
    expect(await hand()).toBeNull();
    expect(ereignisse('uebernommen').at(-1)).toMatchObject({ gut: true, von_hand: true });
    const rk = JSON.parse(fs.readFileSync(datei, 'utf8')).erdgeschoss;
    expect(rk.passpunkte).toHaveLength(3);
    expect(rk.hinweis).toMatch(/^von Hand ausgerichtet/);
    const a = h5.affin, p = rk.passpunkte[1];
    expect(Math.hypot(a[0] * p.px[0] + a[1] * p.px[1] + a[2] - p.m[0], a[3] * p.px[0] + a[4] * p.px[1] + a[5] - p.m[1])).toBeLessThan(0.01);
    await page.screenshot({ path: info.outputPath('hand-uebernommen.png') });
  } finally {
    fs.rmSync(datei, { force: true }); // the demo's own lay again, for the other tests
  }
});

// owner 2026-12-22: „Ich richte es aus und es bleibt falsch“: saved, but where no furniture followed the map (his Keller)
// the page kept drawing the old lay until it was loaded again; and the tabs slid under the floors' buttons
test('ablauf:A-67 a map laid anew shows at once, also where nothing else of the floor changed; the tabs scroll below the head', async ({ page }) => {
  await admin(page);
  await setze(page, { etage: 'erdgeschoss', x: 3, y: 3, blick: 0, neigung: 0 });
  const alt = await page.evaluate(() => window.rundgangDinge.robertsKarte.erdgeschoss.px_zu_m);
  const neu = alt.map((x, i) => (i === 2 ? x + 1 : x));
  await page.route('**/geraete.json', async (route) => { // the same floor, only Robert's map lies one metre on
    const r = await route.fetch(), j = await r.json();
    for (const e of j.etagen) if (e.roberts_karte) e.roberts_karte.px_zu_m = e.id === 'erdgeschoss' ? neu : e.roberts_karte.px_zu_m;
    await route.fulfill({ response: r, json: j });
  });
  await page.evaluate(() => window.rundgangDinge.holen());
  expect(await page.evaluate(() => window.rundgangDinge.robertsKarte.erdgeschoss.px_zu_m)).toEqual(neu);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="ebenen"]').click();
  const oben = await page.evaluate(() => {
    const d = document.querySelector('#draufsicht'), k = document.querySelector('#kopf');
    d.scrollTop = d.scrollHeight;
    return { feld: d.getBoundingClientRect().top, kopf: k.getBoundingClientRect().bottom };
  });
  expect(oben.feld).toBeGreaterThanOrEqual(oben.kopf);
});

// owner 2026-12-21, on „Möbel stellen“: „Die Deckenspots kann ich nicht verschieben“; „Der Schrank … sollte von mir in
// der Größe veränderbar sein“; the TV many times over in HA; a stereo pair on one device
test('ablauf:A-68 every thing of the plan moves (a spot of four), a cupboard is sized and made taller; one TV of three entries; a stereo pair is one device, each speaker on its own', async ({ page }, info) => {
  await admin(page);
  await setze(page, { etage: '1_og', x: 1.5, y: 5.5, blick: 0, neigung: 0 });
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht')).toHaveAttribute('data-bearbeiten', 'true');
  await expect.poll(async () => (await draufsicht(page)).etage).toBe('1_og');
  // zoomed in on the Bad, so a spot is big enough for a finger
  const bad = await page.evaluate(() => window.rundgangDraufsicht.aufSchirm([1.6, 5.5]));
  await page.mouse.move(bad.x, bad.y);
  await page.mouse.wheel(0, -900);
  await page.waitForTimeout(400);
  const wo = (k) => page.evaluate((n) => window.rundgangDraufsicht.bildschirm(n), k);
  const status = page.locator('#draufsicht [role=status]');
  // the third of four „Deckenspot“: chosen, dragged 40 cm, saved under its count, the others stay
  const s0 = await wo('Deckenspot#3'), andere0 = await wo('Deckenspot#2');
  expect(s0.m.ziehbar).toBe(true);
  await page.mouse.click(s0.mitte.x, s0.mitte.y);
  const s1 = await wo('Deckenspot#3');
  await page.mouse.move(s1.mitte.x, s1.mitte.y);
  await page.mouse.down();
  await page.mouse.move(s1.mitte.x - 0.4 * s1.mPx, s1.mitte.y, { steps: 6 });
  await page.mouse.up();
  await expect(status).toHaveText('Gespeichert', { timeout: 10_000 });
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Deckenspot#3' });
  await expect.poll(async () => (await wo('Deckenspot#3')).m.x, { timeout: 5000 }).toBeCloseTo(s0.m.x - 0.4, 1);
  expect((await wo('Deckenspot#2')).m.x).toBeCloseTo(andere0.m.x, 2);
  await page.screenshot({ path: info.outputPath('spot-verschoben.png') });
  // the Waschtisch: its square handles size it about its middle; „+ 5 cm“ makes it taller; all kept by the server
  // (tapped at its end: the basin and the mirror's light sit on its middle, and the smallest under a finger is taken)
  const w0 = await wo('Waschtisch'), ende = await page.evaluate(() => window.rundgangDraufsicht.aufSchirm([0.47, 6.1]));
  expect(await page.evaluate(([x, y]) => window.rundgangDraufsicht.treffer(x, y), [ende.x, ende.y])).toBe('1_og/bad/Waschtisch');
  await page.mouse.click(ende.x, ende.y);
  await expect(page.locator('#draufsicht [data-masse]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-hoehe-wert]')).toHaveText('Höhe 0,85 m');
  const wsel = await wo('Waschtisch');
  const weg = (p) => [p.x - wsel.mitte.x, p.y - wsel.mitte.y];
  const [bx, by] = weg(wsel.breite), lang = Math.hypot(bx, by);
  await page.mouse.move(wsel.breite.x, wsel.breite.y);
  await page.mouse.down();
  await page.mouse.move(wsel.breite.x + (bx / lang) * 0.15 * w0.mPx, wsel.breite.y + (by / lang) * 0.15 * w0.mPx, { steps: 5 });
  await page.mouse.up();
  await expect(status).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect.poll(async () => (await wo('Waschtisch')).m.b, { timeout: 5000 }).toBeCloseTo(w0.m.b + 0.3, 1);
  expect((await wo('Waschtisch')).m.t).toBeCloseTo(w0.m.t, 2);
  await expect(page.locator('#draufsicht [data-hoehe-wert]')).toHaveText('Höhe 0,85 m'); // still chosen after the save
  await page.locator('#draufsicht [data-hoehe="1"]').click();
  await expect(status).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect.poll(async () => (await wo('Waschtisch')).m.h, { timeout: 5000 }).toBeCloseTo(0.9, 2);
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Waschtisch', h: 0.9 });
  await page.screenshot({ path: info.outputPath('waschtisch-groesser.png') });
  // a save that fails says so and keeps nothing
  await page.route('**/platz', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ satz: 'Der Platz ließ sich nicht speichern.' }) }));
  await page.locator('#draufsicht [data-hoehe="1"]').click();
  await expect(status).toHaveText('Der Platz ließ sich nicht speichern.', { timeout: 10_000 });
  await expect(status).toHaveAttribute('data-art', 'fehler');
  await page.unroute('**/platz');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f));
  expect((await wo('Waschtisch')).m.h).toBeCloseTo(0.9, 2);
  // the stereo pair: two pieces, one device; each moved on its own
  const l0 = await wo('Lautsprecher links'), r0 = await wo('Lautsprecher rechts');
  expect(l0.m.ziehbar && r0.m.ziehbar).toBe(true);
  expect(await page.evaluate(([x, y]) => window.rundgangDraufsicht.treffer(x, y), [r0.mitte.x, r0.mitte.y])).toBe('1_og/bad/Lautsprecher rechts');
  await page.mouse.click(r0.mitte.x, r0.mitte.y);
  await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.gewaehlt)).toBe('1_og/bad/Lautsprecher rechts');
  const r1 = await wo('Lautsprecher rechts'); // where it is now: a longer sentence under the plan may scroll the page
  await page.mouse.move(r1.mitte.x, r1.mitte.y);
  await page.mouse.down();
  await page.mouse.move(r1.mitte.x + 0.3 * r1.mPx, r1.mitte.y, { steps: 5 });
  await page.mouse.up();
  await expect(status).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect.poll(async () => (await wo('Lautsprecher rechts')).m.x, { timeout: 5000 }).toBeCloseTo(r0.m.x + 0.3, 1);
  expect((await wo('Lautsprecher links')).m.x).toBeCloseTo(l0.m.x, 2);
  // back: every placed thing reset, for the other tests
  for (const k of ['Deckenspot#3', 'Waschtisch', 'Lautsprecher rechts']) {
    await page.evaluate((n) => fetch('platz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etage: '1_og', raum: 'bad', ding: n, zuruecksetzen: true }) }), k);
  }
  await page.locator('#draufsicht [data-fertig]').click();
  // in 3D both speakers are the device: a tap on either switches media_player.bad_paar
  await expect(page.locator('#draufsicht')).toBeHidden();
  await page.evaluate(() => window.rundgangDinge.holen());
  const teile = await page.evaluate(() => window.rundgangDinge.teileVon('media_player.bad_paar'));
  expect(teile).toBe(2);
  // the TV: three entries of HA, one symbol; the list says so; the soundbar's two entries one too
  await zweiD(page);
  await page.locator('#etagen button', { hasText: 'Erdgeschoss' }).click();
  await expect.poll(async () => (await draufsicht(page)).etage).toBe('erdgeschoss');
  const syms = await page.evaluate(() => window.rundgangDraufsicht.symbole.map((q) => q.id));
  expect(syms.filter((id) => /media_player\.(tv|tv_2|wohnzimmer_tv)$/.test(id))).toEqual(['media_player.tv']);
  expect(syms.filter((id) => /soundbar/.test(id))).toEqual(['media_player.soundbar']);
  const g = ereignisse('geraete_gruppen').find((x) => x.etage === 'erdgeschoss');
  expect(g.gruppen).toEqual(expect.arrayContaining([{ id: 'media_player.tv', mit: expect.arrayContaining(['media_player.tv_2', 'media_player.wohnzimmer_tv']) },
    { id: 'media_player.soundbar', mit: ['media_player.soundbar_2'] }]));
  await page.screenshot({ path: info.outputPath('ein-fernseher.png') });
  // the rule, alone: HA's device first; else, for players, room and name (without the room's name); the
  // one a thing of the plan is leads, then one with a place, then the shortest id
  const gr = await page.evaluate(async () => {
    const { geraeteGruppen } = await import('./geraete.js');
    const d = (id, name, raum = 'wohnzimmer', art = 'lautsprecher', ha) => ({ id, name, raum, art, ha_geraet: ha });
    return geraeteGruppen([d('media_player.tv', 'TV'), d('media_player.tv_2', 'TV'), d('media_player.tv_3', 'TV'), d('media_player.tv_alt', 'TV 3'), d('media_player.wohnzimmer_tv', 'Wohnzimmer Tv'),
      d('media_player.paar', 'Wohnzimmer Paar'), d('media_player.paar_2', 'Wohnzimmer Paar'), d('media_player.nest', 'Nest', 'kuche', 'lautsprecher', 'dev-n'),
      d('media_player.kuche', 'Küche', 'kuche', 'lautsprecher', 'dev-n'), d('media_player.wohnzimmer', 'Wohnzimmer'), d('light.tv', 'TV', 'wohnzimmer', 'licht'), d('light.spot', 'Spot', 'wohnzimmer', 'licht'), d('light.spot_2', 'Spot', 'wohnzimmer', 'licht'),
      d('media_player.tv_schlaf', 'TV', 'schlafzimmer')], (x) => x.id === 'media_player.paar_2', (x) => x.id === 'media_player.wohnzimmer_tv').map((g) => g.map((x) => x.id));
  });
  expect(gr).toEqual([['media_player.wohnzimmer_tv', 'media_player.tv', 'media_player.tv_2', 'media_player.tv_3'], ['media_player.tv_alt'], ['media_player.paar_2', 'media_player.paar'],
    ['media_player.nest', 'media_player.kuche'], ['media_player.wohnzimmer'], ['light.tv'], ['light.spot'], ['light.spot_2'], ['media_player.tv_schlaf']]);
});

// ---- „Einrichten“: all setup of the house in the one top view (owner 2026-12-21, Homes ADR 0008) ----
// a picture made in the page (a plan's walls, a room's colours): a PNG or a JPEG, as base64
const bildMachen = (page, w, h, typ) => page.evaluate(([w, h, typ]) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#222'; g.lineWidth = Math.max(4, w / 100);
  g.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
  g.beginPath(); g.moveTo(w * 0.05, h * 0.55); g.lineTo(w * 0.95, h * 0.55); g.moveTo(w * 0.5, h * 0.55); g.lineTo(w * 0.5, h * 0.95); g.stroke();
  g.fillStyle = '#b97'; g.fillRect(w * 0.2, h * 0.2, w * 0.2, h * 0.15);
  return c.toDataURL(typ).split(',')[1];
}, [w, h, typ]);

test('ablauf:A-69 an admin uploads the floor\'s plan picture in „Einrichten › Grundriss“, lays it by hand over the plan, keeps it; a failed save says so; everyone has it as a layer; deleted it is gone', async ({ page }, info) => {
  await admin(page);
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht .reiter')).toBeVisible();
  await page.locator('#draufsicht [data-tab="grundriss"]').click();
  await expect(page.locator('#draufsicht [data-tab="grundriss"]')).toHaveAttribute('aria-selected', 'true');
  const status = page.locator('#draufsicht [role=status]'), legen = page.locator('#draufsicht [data-grundriss-legen]');
  const hand = () => page.evaluate(() => window.rundgangDraufsicht.hand);
  await expect(status).toHaveText('Noch kein Grundriss für dieses Geschoss – lade ein Foto oder Bild davon hoch.');
  await expect(legen).toBeHidden();
  await expect(page.locator('#draufsicht [data-geraete]')).toBeHidden(); // the furniture's buttons are another tab's
  // a file that is no picture: the server's sentence, nothing kept
  await page.locator('#draufsicht [data-grundriss-datei]').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 kein Bild') });
  await expect(status).toContainText('kein Bild', { timeout: 10_000 });
  await expect(status).toHaveAttribute('data-art', 'fehler');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 415/.test(f));
  // a plan picture: kept, and laid at once (over the whole floor, its scale free)
  const png = await bildMachen(page, 1600, 1200, 'image/png');
  await page.locator('#draufsicht [data-grundriss-datei]').setInputFiles({ name: 'grundriss.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(status).toContainText('cm je Pixel', { timeout: 15_000 });
  expect(ereignisse('grundriss').at(-1)).toMatchObject({ gut: true, etage: 'erdgeschoss' });
  const h0 = await hand();
  expect(h0.art).toBe('grundriss');
  await expect(page.locator('#draufsicht [data-fest]')).toBeHidden();
  await expect(page.locator('#draufsicht [data-groesser="1"]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-uebernehmen]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-suchen]')).toBeHidden();
  await page.screenshot({ path: info.outputPath('einrichten-grundriss-legen.png') });
  // dragged and sized
  await page.mouse.move(h0.mitte.x, h0.mitte.y);
  await page.mouse.down();
  await page.mouse.move(h0.mitte.x + 30, h0.mitte.y - 20, { steps: 5 });
  await page.mouse.up();
  const h1 = await hand();
  expect(Math.hypot(h1.pose.tx - h0.pose.tx, h1.pose.ty - h0.pose.ty)).toBeGreaterThan(0.2);
  await page.locator('#draufsicht [data-groesser="1"]').click();
  expect((await hand()).pose.s / h1.pose.s).toBeCloseTo(1.01, 4);
  expect(ereignisse('hand_gelegt').at(-1)).toMatchObject({ art: 'grundriss', treffer: null });
  // a save that fails keeps the pose, says why
  await page.route('**/grundriss/erdgeschoss/lage', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern.' }) }));
  const vor = await hand();
  await page.locator('#draufsicht [data-uebernehmen]').click();
  await expect(status).toHaveText('Das ließ sich nicht speichern.', { timeout: 10_000 });
  expect((await hand()).pose).toEqual(vor.pose);
  await page.unroute('**/grundriss/erdgeschoss/lage');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f));
  await page.locator('#draufsicht [data-uebernehmen]').click();
  await expect(status).toHaveText('Der Grundriss liegt jetzt so.', { timeout: 10_000 });
  expect(await hand()).toBeNull();
  expect(ereignisse('grundriss_gelegt').at(-1)).toMatchObject({ gut: true });
  const g = await page.evaluate(() => window.rundgangDinge.grundrissBild.erdgeschoss);
  expect(g.px_zu_m).toHaveLength(6);
  expect(Math.hypot(g.px_zu_m[0], g.px_zu_m[3])).toBeCloseTo(vor.pose.s, 5);
  await expect(page.locator('#draufsicht [data-grundriss-weg]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('einrichten-grundriss.png') });
  // a family member: the layer, nothing to change
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.reload();
  await geladen(page);
  await page.locator('#ansicht').click();
  const ebene = page.locator('#draufsicht [data-grundriss-ebene]');
  await expect(ebene).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#draufsicht .reiter')).toBeHidden();
  const farbe = () => page.evaluate(() => window.rundgangDraufsicht.farbeBei([1.8, 1.8]));
  const ohne = await farbe();
  await ebene.click();
  await expect(ebene).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  await page.screenshot({ path: info.outputPath('draufsicht-grundriss-ebene.png') });
  expect(await page.evaluate(async () => (await fetch('grundriss/erdgeschoss', { method: 'DELETE' })).status)).toBe(403);
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f));
  // the admin deletes it
  await admin(page);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="grundriss"]').click();
  page.once('dialog', (d) => d.accept());
  await page.locator('#draufsicht [data-grundriss-weg]').click();
  await expect(status).toHaveText('Grundriss gelöscht.', { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.grundrissBild.erdgeschoss)).toBeNull();
  await expect(legen).toBeHidden();
});

test('ablauf:A-70 an admin taps a room in „Einrichten › Räume“: names it, gives it its area, adds a photo and deletes it, and gives his word on what the models saw', async ({ page }, info) => {
  await admin(page);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="raeume"]').click();
  const status = page.locator('#draufsicht [role=status]'), feld = page.locator('#draufsicht [data-raum-feld]');
  await expect(status).toContainText('Tippe einen Raum an');
  await expect(feld).toContainText('Tippe auf dem Plan einen Raum an.');
  const wo = await page.evaluate(() => window.rundgangDraufsicht.raumAufSchirm('wohnzimmer'));
  await page.mouse.click(wo.x, wo.y);
  await expect(feld.locator('h3')).toHaveText('Wohnzimmer');
  expect(ereignisse('raum').at(-1)).toMatchObject({ etage: 'erdgeschoss', raum: 'wohnzimmer', bereich: 'wohnzimmer' });
  await expect(feld.locator('[data-foto]')).toHaveCount(1); // the Rundgang's own photo (Homes' ids are not shown)
  await expect(feld.locator('[data-foto-weg]')).toHaveCount(1); // each own photo may be deleted
  // a photo: taken or chosen, made a JPEG in the page, kept; its own delete button
  const jpg = await bildMachen(page, 2400, 1800, 'image/jpeg');
  await feld.locator('[data-foto-datei]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
  await expect(feld.locator('[data-foto-satz]')).toHaveText('Foto gespeichert.', { timeout: 15_000 });
  await expect(feld.locator('[data-foto]')).toHaveCount(2);
  await expect(feld.locator('[data-foto-weg]')).toHaveCount(2);
  expect(ereignisse('foto_hoch').at(-1)).toMatchObject({ gut: true, raum: 'wohnzimmer', panorama: false });
  expect(await page.evaluate(() => window.rundgangDinge.homesRaeume('erdgeschoss').find((r) => r.id === 'wohnzimmer').fotos)).toHaveLength(2); // in the walk's frame too
  await page.screenshot({ path: info.outputPath('einrichten-raum.png') });
  // the name it is shown by
  await feld.locator('[data-raum-name]').fill('Gute Stube');
  await feld.locator('[data-raum-speichern]').click();
  await expect(feld.locator('[data-raum-satz]')).toHaveText('Gespeichert.', { timeout: 10_000 });
  await expect(feld.locator('h3')).toHaveText('Gute Stube');
  expect(ereignisse('raum_gespeichert').at(-1)).toMatchObject({ gut: true, raum: 'wohnzimmer' });
  const plan = await page.evaluate(async () => (await (await fetch('haus.json')).json()).geschosse.find((g) => g.id === 'erdgeschoss').raeume[0]);
  expect(plan).toMatchObject({ name: 'wohnzimmer', anzeige: 'Gute Stube', schluessel: 'wohnzimmer' });
  // no model on the box: said, the button off
  await expect(feld.locator('[data-erkennen-satz]')).toHaveText('Auf der Box läuft kein Sprachmodell – Möbel erkennen geht gerade nicht.', { timeout: 10_000 });
  await expect(feld.locator('[data-erkennen]')).toBeDisabled();
  // what the models saw (a run as the server keeps it): „Stimmt“ is said and kept
  await page.route('**/erkennen', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ kann: true, raeume: { wohnzimmer: {
    dinge: [{ name: 'Ecksofa', sicher: true }, { name: 'Stehlampe', von: ['Qwen 3.6'] }], modelle: [{ name: 'Inkling 2 Mini', fehler: 'zeit' }],
    verbindungen: [{ ding: 'Stehlampe', artikel: 'die', frage: true, wahl: [{ id: 'light.stehlampe', name: 'Stehlampe' }] }] } } }) }));
  await page.route('**/erkennen/wort', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ satz: 'Gemerkt.' }) }));
  await page.locator('#draufsicht [data-tab="moebel"]').click();
  await page.locator('#draufsicht [data-tab="raeume"]').click();
  await page.mouse.click(wo.x, wo.y);
  await expect(feld.locator('[data-ding]')).toHaveCount(2, { timeout: 10_000 });
  await expect(feld).toContainText('Inkling 2 Mini: hat zu lange gebraucht.');
  await expect(feld.locator('[data-ding="Stehlampe"]')).toContainText('vermutet · Qwen 3.6');
  await expect(feld.locator('[data-frage="Stehlampe"]')).toContainText('Welches Gerät ist die Stehlampe?');
  await expect(feld.locator('[data-erkennen]')).toBeEnabled();
  await feld.locator('[data-ding="Ecksofa"] button', { hasText: 'Stimmt' }).first().click();
  await expect(feld.locator('[data-ding="Ecksofa"] .satz')).toHaveText('Gemerkt.');
  expect(ereignisse('erkennen_wort').at(-1)).toMatchObject({ tun: 'urteil', gut: true });
  await page.screenshot({ path: info.outputPath('einrichten-erkennen.png') });
  await page.unroute('**/erkennen');
  await page.unroute('**/erkennen/wort');
  // the photo deleted, the name taken back: the demo as it was
  page.once('dialog', (d) => d.accept());
  await feld.locator('[data-foto]:not([data-foto="20261219-120000-abcdef"]) [data-foto-weg]').click();
  await expect(feld.locator('[data-foto]')).toHaveCount(1, { timeout: 10_000 });
  expect(ereignisse('foto_weg').at(-1)).toMatchObject({ gut: true });
  await feld.locator('[data-raum-name]').fill('');
  await feld.locator('[data-raum-speichern]').click();
  await expect(feld.locator('[data-raum-satz]')).toHaveText('Gespeichert.', { timeout: 10_000 });
  await expect(feld.locator('h3')).toHaveText('Wohnzimmer');
});

test('ablauf:A-70 Homes\' link „Im Haus einrichten“ opens the room\'s tab with the room chosen; a family member gets the walk', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.goto('/?einrichten=raeume&raum=kueche');
  await geladen(page);
  await expect(page.locator('#draufsicht')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#draufsicht [data-tab="raeume"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#draufsicht [data-raum-feld] h3')).toHaveText('Küche');
  expect(ereignisse('verlinkt').at(-1)).toMatchObject({ tab: 'raeume', raum: 'kueche', gefunden: true });
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.goto('/?einrichten=raeume&raum=kueche');
  await geladen(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('#draufsicht')).toBeHidden();
});

test('ablauf:A-74 an admin sees Robert\'s kept maps in „Einrichten › Ebenen“, puts one on the floor and on none, a failed save says so, deletes one; a family member may not', async ({ page }, info) => {
  await admin(page);
  // the Rundgang asked Homes' relay at its start: Robert's EG (on the Erdgeschoss by its name) and Flitzer's one map (no
  // floor); Robert's upstairs map, kept the day before, no floor either (ablauf:A-84 below)
  await expect.poll(async () => page.evaluate(async () => ((await (await fetch('karten')).json()).karten || []).length), { timeout: 15_000 }).toBe(3);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="ebenen"]').click();
  const feld = page.locator('#draufsicht [data-karten-feld]');
  const hier = feld.locator('[data-karten-hier] [data-karte]'), andere = feld.locator('[data-karten-andere] [data-karte]');
  await expect(hier).toHaveCount(1, { timeout: 10_000 });
  await expect(hier.first()).toContainText('Karte „EG“');
  await expect(hier.first()).toContainText('Robert · Erdgeschoss, vom Rundgang selbst zugeordnet');
  await expect(andere).toHaveCount(2);
  await expect(andere.first()).toContainText('Flitzer · noch keiner Etage zugeordnet');
  expect(ereignisse('karten').at(-1)).toMatchObject({ etage: 'erdgeschoss', hier: 1, andere: 2, neu: 2 });
  await expect.poll(() => hier.first().locator('img').evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await expect(feld.locator('[data-karte="vacuum.oben/576f686e756e67"] select')).toHaveValue('');
  await page.screenshot({ path: info.outputPath('einrichten-ebenen.png') });
  // a save that fails: „Speichert …“ while it runs, then the server's sentence, and the choice as it was
  const flitzer = feld.locator('[data-karte="vacuum.oben/576f686e756e67"]');
  await page.route('**/karten/vacuum.oben/*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern. Versuch es gleich noch einmal.' }) });
  });
  await flitzer.locator('select').selectOption('erdgeschoss');
  await expect(flitzer.locator('.satz')).toHaveText('Speichert …');
  await expect(flitzer.locator('select')).toHaveAttribute('aria-busy', 'true');
  await expect(flitzer.locator('.satz')).toHaveText('Das ließ sich nicht speichern. Versuch es gleich noch einmal.', { timeout: 10_000 });
  await expect(flitzer.locator('.satz')).toHaveAttribute('data-art', 'fehler');
  await expect(flitzer.locator('select')).toHaveValue('');
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.oben', etage: 'erdgeschoss', gut: false });
  await page.unroute('**/karten/vacuum.oben/*');
  // put on this floor: it moves up, said at the map
  await flitzer.locator('select').selectOption('erdgeschoss');
  await expect(hier).toHaveCount(2, { timeout: 10_000 });
  await expect(flitzer.locator('.satz')).toHaveText('Gespeichert: diese Karte liegt jetzt auf dieser Etage.');
  await expect(flitzer).toContainText('Flitzer · Erdgeschoss, von einem Admin gelegt');
  await expect(andere).toHaveCount(1); // Robert's upstairs map
  await expect(feld.locator('[data-neue-karte="vacuum.oben/576f686e756e67"]')).toHaveCount(0);
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.oben', etage: 'erdgeschoss', gut: true });
  await page.screenshot({ path: info.outputPath('einrichten-ebenen-gelegt.png') });
  // on no floor again
  await flitzer.locator('select').selectOption('');
  await expect(andere).toHaveCount(2, { timeout: 10_000 });
  await expect(flitzer.locator('.satz')).toHaveText('Gespeichert: diese Karte liegt auf keiner Etage.');
  await expect(flitzer).toContainText('Flitzer · von einem Admin auf keine Etage gelegt');
  // deleted, asked first: gone, said at the top
  page.once('dialog', (d) => d.accept());
  await flitzer.locator('[data-karte-weg]').click();
  await expect(andere).toHaveCount(1, { timeout: 10_000 });
  await expect(feld.locator('[data-karten-satz]')).toHaveText('Gelöscht. Zeichnet Robert die Karte neu, ist sie wieder da.');
  expect(ereignisse('karte_weg').at(-1)).toMatchObject({ sauger: 'vacuum.oben', gut: true });
  await expect(hier).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('einrichten-ebenen-geloescht.png') });
  // a family member: no list, no change
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.reload();
  await geladen(page);
  const nein = await page.evaluate(async () => [(await fetch('karten')).status, (await fetch('karten/vacuum.robert/4547', { method: 'DELETE' })).status]);
  expect(nein).toEqual([403, 403]);
  fehler = fehler.filter((f) => !/Failed to load resource: .* (500|403)/.test(f)); // the failure and the refusals, on purpose
});

// cleanup card E (the house's setup moved from Homes into the Rundgang): the small map of the walk draws the floor's
// devices as the top view's symbols, small and live, and the layers the person switched on in the top view
test('ablauf:A-78 the small map shows the floor\'s devices live, a lamp switched on and off, and the layers switched on in 2D', async ({ page }, info) => {
  test.setTimeout(150_000); // the walk, the small map, three layers and four pictures: over a minute on a slow runner
  await geladen(page);
  await setze(page, { etage: 'erdgeschoss', x: 2.0, y: 1.5, blick: 40, neigung: 0 });
  const karte = () => page.evaluate(() => window.rundgang.karte);
  await expect.poll(async () => (await karte()).symbole.length, { timeout: 10_000 }).toBeGreaterThan(5);
  const k = await karte();
  expect(k.ebenen).toEqual(['geraete']); // a new device: only the devices, no layer switched on
  const ids = k.symbole.map((s) => s.id);
  expect(ids).toEqual(expect.arrayContaining(['light.stehlampe', 'cover.wohnzimmer', 'media_player.tv']));
  expect(ids).not.toContain('light.bad'); // only the floor one is on
  // as many as the top view draws of this floor: one symbol per physical device
  const zweiDIds = await page.evaluate(() => window.rundgangDinge.geraeteListe.filter((d) => d.etage === 'erdgeschoss').map((d) => d.id).sort());
  expect([...ids].sort()).toEqual(zweiDIds);
  // the Stehlampe: switched in the walk, its symbol on the small map fills with its own colour, and back
  const lampe = async () => (await karte()).symbole.find((s) => s.id === 'light.stehlampe');
  const pixel = async () => { const s = await lampe(); return page.evaluate(([x, y]) => window.rundgang.kartePixel(x, y), [s.x, s.y]); };
  const schalten = () => page.evaluate(() => window.rundgangDinge.schalten('light.stehlampe'));
  if ((await lampe()).an) { await schalten(); await expect.poll(async () => (await lampe()).an).toBe(false); }
  const aus = await pixel();
  await schalten();
  await expect.poll(async () => (await lampe()).an, { timeout: 10_000 }).toBe(true);
  const an = await pixel();
  expect(an).not.toEqual(aus);
  expect(an[0]).toBeGreaterThan(an[2] + 60); // its orange (255, 120, 40), not the panel's grey
  await page.locator('#karte').screenshot({ path: info.outputPath('minimap-lampe-an.png') });
  await schalten();
  await expect.poll(async () => (await lampe()).an, { timeout: 10_000 }).toBe(false);
  await expect.poll(pixel).toEqual(aus);
  await page.locator('#karte').screenshot({ path: info.outputPath('minimap-lampe-aus.png') });
  // the layers: „Roberts Karte“ and „WLAN“ switched on in 2D are on the small map in 3D, under the plan and over it
  const bei = () => page.evaluate(() => window.rundgang.karteBei([1.0, 3.0]));
  const ohne = await bei();
  await zweiD(page);
  await page.locator('#draufsicht [data-ebene]').click();
  await expect(page.locator('#draufsicht [data-ebene]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#ansicht').click();
  await expect(page.locator('#draufsicht')).toBeHidden();
  await expect.poll(async () => (await karte()).ebenen, { timeout: 5000 }).toEqual(['geraete', 'karte']);
  const mitKarte = await bei();
  expect(mitKarte).not.toEqual(ohne);
  await zweiD(page);
  await page.locator('#draufsicht [data-wlan]').click();
  await expect(page.locator('#draufsicht [data-wlan]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#ansicht').click();
  await expect.poll(async () => (await karte()).ebenen, { timeout: 5000 }).toEqual(['geraete', 'karte', 'wlan']);
  expect(await bei()).not.toEqual(mitKarte); // Robert's Wi-Fi was good there: tinted over the plan
  expect((await karte()).symbole.length).toBe(ids.length); // the devices stay over the layers
  await page.locator('#karte').screenshot({ path: info.outputPath('minimap-ebenen.png') });
  await page.screenshot({ path: info.outputPath('minimap-im-rundgang.png') });
  // the top view of the same floor, the same layers and symbols, for comparison
  await zweiD(page);
  await page.screenshot({ path: info.outputPath('draufsicht-ebenen.png') });
});

// owner 2026-12-21: „Die Linien aus der anderen Etage“ — a floor's plan is that floor alone
test('ablauf:A-79 each floor\'s top view and small map draw that floor alone: its rooms, walls, layers and devices, nothing of another', async ({ page }, info) => {
  const haus = await (await page.request.get('/haus.json')).json();
  const von = Object.fromEntries(haus.geschosse.map((g) => [g.id, { raeume: g.raeume.map((r) => r.name), waende: g.waende.map((w) => w.id) }]));
  await geladen(page);
  await zweiD(page);
  // Robert's map and his Wi-Fi on: each floor still shows only its own
  for (const sel of ['[data-ebene]', '[data-wlan]']) await page.locator('#draufsicht ' + sel).click();
  for (const id of ['keller', 'erdgeschoss', '1_og']) {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await page.waitForTimeout(400);
    if (id === 'erdgeschoss') await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.gezeichnet.karte)).toBe(true);
    const g = await page.evaluate(() => window.rundgangDraufsicht.gezeichnet);
    expect(g.etage).toBe(id);
    expect(g.raeume.length).toBeGreaterThan(0);
    for (const r of g.raeume) expect(von[id].raeume).toContain(r);
    for (const w of g.waende) expect(von[id].waende).toContain(w);
    const andere = Object.entries(von).filter(([e]) => e !== id).flatMap(([, v]) => v.waende).filter((w) => !von[id].waende.includes(w));
    for (const w of g.waende) expect(andere).not.toContain(w);
    const etageVon = await page.evaluate(() => Object.fromEntries(window.rundgangDinge.geraeteListe.map((d) => [d.id, d.etage])));
    for (const d of g.geraete) expect(etageVon[d]).toBe(id);
    expect(g.karte).toBe(id === 'erdgeschoss'); // only the Erdgeschoss has a laid map; no other floor's is borrowed
    expect(g.wlan).toBe(await page.evaluate((e) => !!window.rundgangDinge.wlan[e], id)); // its own measurement or none
    if (id === '1_og') expect(g.wlan).toBe(false); // Robert never measured up there: nothing of the floor below shows
    await page.screenshot({ path: info.outputPath(`etage-${id}.png`) });
  }
  // the Erdgeschoss' shed (`schuppen`, not walkable, outside the house): ground with its name, no wall frame
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await page.waitForTimeout(300);
  const eg = await page.evaluate(() => window.rundgangDraufsicht.gezeichnet);
  expect(eg.draussen).toEqual(['schuppen']);
  expect(eg.raeume).not.toContain('schuppen');
  for (const w of ['schuppen_links', 'schuppen_rechts', 'schuppen_hinten']) expect(eg.waende).not.toContain(w);
  const og = await (async () => { await page.locator('#etagen button[data-etage="1_og"]').click(); await page.waitForTimeout(300); return page.evaluate(() => window.rundgangDraufsicht.gezeichnet); })();
  expect(og.raeume).toContain('hohlraum'); // a void inside the house stays a room
  expect(og.draussen).toEqual([]);
  // where another floor has something and this one nothing, the canvas stays empty: the 1 OG's balcony (3.5, 7.8) on
  // the Erdgeschoss, the Erdgeschoss' shed (5.0, 7.8) in the Keller
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  for (const sel of ['[data-ebene]', '[data-wlan]']) await page.locator('#draufsicht ' + sel).click();
  const leer = async (id, p) => {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await page.waitForTimeout(300);
    const a = await page.evaluate((q) => window.rundgangDraufsicht.aufSchirm(q), p), c = await page.locator('#draufsicht canvas').boundingBox();
    expect(a.x > c.x && a.x < c.x + c.width && a.y > c.y && a.y < c.y + c.height).toBe(true); // on the canvas, so the check can fail
    return page.evaluate((q) => window.rundgangDraufsicht.farbeBei(q), p);
  };
  expect((await leer('erdgeschoss', [3.5, 7.8]))[3]).toBe(0);
  expect((await leer('keller', [5.0, 7.8]))[3]).toBe(0);
  expect((await leer('1_og', [3.5, 7.8]))[3]).toBeGreaterThan(0); // the balcony on its own floor: drawn
  // the small map in the walk: the floor you are on, framed by it alone
  await page.locator('#ansicht').click();
  for (const id of ['keller', 'erdgeschoss', '1_og']) {
    await page.evaluate((e) => window.rundgang.wechsle(e), id);
    await expect.poll(() => page.evaluate(() => window.rundgang.karte.gezeichnet && window.rundgang.karte.gezeichnet.etage)).toBe(id);
    const g = await page.evaluate(() => window.rundgang.karte.gezeichnet);
    for (const r of g.raeume) expect(von[id].raeume).toContain(r);
    for (const w of g.waende) expect(von[id].waende).toContain(w);
  }
  await page.evaluate(() => window.rundgang.wechsle('keller'));
  await expect.poll(() => page.evaluate(() => window.rundgang.karte.gezeichnet && window.rundgang.karte.gezeichnet.etage)).toBe('keller');
  await expect.poll(async () => (await page.evaluate(() => window.rundgang.karteBei([5.0, 7.8])))[3], { timeout: 20_000 }).toBe(0); // drawn: a slow machine draws late
});

// owner 2026-12-21: „Bessere Struktur der Seite, die weniger verwirrend ist“ — one calm order, as Homes' Hauskarte
test('ablauf:A-80 the page in one order: the switch 2D | 3D and the floors on top, the map, its layers and their legend under it, then „Einrichten“', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await expect(page.locator('#stellen')).toBeVisible({ timeout: 5000 });
  const box = (sel) => page.locator(sel).boundingBox();
  const vp = page.viewportSize();
  // in the walk: the switch and the floors at the top, the layers and „Einrichten“ at the bottom right, one of each
  const kopf = await box('#kopf');
  expect(kopf.y).toBeLessThan(30);
  expect(await page.locator('#ansicht').count()).toBe(1);
  expect(await page.locator('[data-ebene-geraete]').count()).toBe(1);
  expect(await page.locator('[data-wlan]').count()).toBe(1);
  expect(await page.locator('[data-legende]').count()).toBe(1);
  expect(await page.locator('button', { hasText: /^Einrichten$/ }).count()).toBe(1);
  expect((await box('#bedienung')).y).toBeGreaterThan(vp.height / 2);
  await page.screenshot({ path: info.outputPath('ordnung-3d.png') });
  // the top view: the same switch and floors on top, then the map as wide as the page, under it the layers
  await zweiD(page);
  expect(await page.evaluate(() => document.body.dataset.ansicht)).toBe('2d');
  const karte = await box('#draufsicht canvas'), reihe = await box('#draufsicht .ebenen-wahl'), stellen = await box('#stellen');
  expect((await box('#kopf')).y + (await box('#kopf')).height).toBeLessThanOrEqual(karte.y + 1);
  expect(karte.width).toBeGreaterThan(vp.width * 0.9);
  expect(reihe.y).toBeGreaterThanOrEqual(karte.y + karte.height);
  expect(reihe.y - (karte.y + karte.height)).toBeLessThan(24); // directly under the map
  expect(stellen.y).toBeGreaterThan(reihe.y);
  // the layers: segments of one row, each says whether it is on; the legend only while „WLAN“ is
  const geraete = page.locator('#draufsicht [data-ebene-geraete]'), wlan = page.locator('#draufsicht [data-wlan]'), legende = page.locator('#draufsicht [data-legende]');
  await expect(geraete).toHaveAttribute('aria-pressed', 'true');
  await expect(legende).toBeHidden();
  await wlan.click();
  await expect(wlan).toHaveAttribute('aria-pressed', 'true');
  await expect(legende).toBeVisible();
  const l = await legende.boundingBox(), r2 = await box('#draufsicht .ebenen-wahl');
  expect(l.y).toBeGreaterThanOrEqual(r2.y + r2.height);
  expect(l.y - (r2.y + r2.height)).toBeLessThan(16); // right under the row
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'wlan', an: true, ansicht: '2d', etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('ordnung-2d-wlan.png') });
  await wlan.click();
  await expect(legende).toBeHidden();
  // „Geräte“ off: no symbol on the plan or the small map, and a tap switches nothing; on again: back
  await geraete.click();
  await expect(geraete).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.symbole.length)).toBe(0);
  await page.screenshot({ path: info.outputPath('ordnung-ohne-geraete.png') });
  await geraete.click();
  await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.symbole.length)).toBeGreaterThan(5);
  // „Einrichten“: its tabs on top, then the map, then the tab's buttons; the button itself is gone until „Fertig“
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht h2')).toHaveText('Einrichten');
  await expect(page.locator('#stellen')).toBeHidden();
  const reiter = await box('#draufsicht .reiter'), karte2 = await box('#draufsicht canvas'), fertig = await box('#draufsicht [data-fertig]');
  expect(reiter.height).toBeGreaterThan(30);
  expect(reiter.y + reiter.height).toBeLessThanOrEqual(karte2.y + 1);
  expect(fertig.y).toBeGreaterThan(karte2.y + karte2.height);
  for (const t of ['grundriss', 'raeume', 'moebel', 'ebenen']) {
    await page.locator(`#draufsicht [data-tab="${t}"]`).click();
    expect((await box('#draufsicht .reiter')).height).toBeGreaterThan(30); // never squeezed away by a long tab
    await page.screenshot({ path: info.outputPath(`ordnung-einrichten-${t}.png`) });
  }
  await page.locator('#draufsicht [data-fertig]').click();
  await expect(page.locator('#stellen')).toBeVisible();
  // and back in the walk, the block is at the bottom right again
  await page.locator('#ansicht').click();
  await expect(page.locator('#draufsicht')).toBeHidden();
  expect((await box('#bedienung')).y).toBeGreaterThan(vp.height / 2);
});

test('ablauf:A-80 a room too small for its name stays unnamed; the others are named once, the stairwell „Treppe“', async ({ page }) => {
  await page.route('**/haus.json', async (route) => {
    const plan = await (await route.fetch()).json();
    const eg = plan.geschosse.find((x) => x.id === 'erdgeschoss');
    eg.raeume.push({ name: 'kammer', begehbar: true, umriss: [[7.0, 0.3], [7.4, 0.3], [7.4, 0.6], [7.0, 0.6]] });
    await route.fulfill({ json: plan });
  });
  await page.reload();
  await geladen(page);
  await zweiD(page);
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await page.waitForTimeout(300);
  const g = await page.evaluate(() => window.rundgangDraufsicht.gezeichnet);
  expect(g.raeume).toContain('kammer'); // drawn, but too small for „Kammer“
  const texte = await page.evaluate(() => window.rundgangDraufsicht.etiketten.map((x) => x.text));
  expect(texte).not.toContain('Kammer');
  for (const t of ['Wohnzimmer', 'Küche', 'Flur', 'Treppe']) expect(texte.filter((x) => x === t)).toEqual([t]);
});

test('ablauf:A-79 a room two floors write (a half floor\'s garage) is drawn on the floor whose height it is at, its walls with it', async ({ page }) => {
  await page.route('**/haus.json', async (route) => {
    const plan = await (await route.fetch()).json();
    // a garage half a floor down, written in the Keller and in the Erdgeschoss, as the real house writes one
    const garage = { name: 'garage', umriss: [[6.3, 0.2], [8.0, 0.2], [8.0, 3.0], [6.3, 3.0]], boden_m: -1.0 };
    const wand = { id: 'garage_aussen', a: [8.05, 0.1], b: [8.05, 3.1], dicke_m: 0.1 };
    for (const g of plan.geschosse.filter((x) => x.id === 'keller' || x.id === 'erdgeschoss')) {
      g.raeume.push(JSON.parse(JSON.stringify(garage)));
      g.waende.push(JSON.parse(JSON.stringify(wand)));
    }
    await route.fulfill({ json: plan });
  });
  await page.reload();
  await geladen(page);
  await zweiD(page);
  const auf = async (id) => { await page.locator(`#etagen button[data-etage="${id}"]`).click(); await page.waitForTimeout(300); return page.evaluate(() => window.rundgangDraufsicht.gezeichnet); };
  const keller = await auf('keller'), eg = await auf('erdgeschoss');
  expect(keller.raeume).toContain('garage');
  expect(keller.waende).toContain('garage_aussen');
  expect(eg.raeume).not.toContain('garage'); // -1.0 m is the Keller's height, not the Erdgeschoss'
  expect(eg.waende).not.toContain('garage_aussen');
  expect(eg.raeume).toEqual(expect.arrayContaining(['wohnzimmer', 'küche', 'flur']));
  await page.locator('#ansicht').click();
  await page.evaluate(() => window.rundgang.wechsle('erdgeschoss'));
  await expect.poll(() => page.evaluate(() => window.rundgang.karte.gezeichnet && window.rundgang.karte.gezeichnet.etage)).toBe('erdgeschoss');
  expect((await page.evaluate(() => window.rundgang.karte.gezeichnet)).raeume).not.toContain('garage');
});

// owner 2026-12-21, „radikal einfach“: a new device starts calm, says its hint once, cuts no label, hides the rare
test('ablauf:A-80 a new device: the plan and its devices only, no hint, only rooms named (a device on its tap) and never cut, the rare buttons behind „Mehr …“, a light Wi-Fi', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await zweiD(page);
  // the layers: only „Geräte“ on; no legend
  await expect(page.locator('#draufsicht [data-ebene-geraete]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#draufsicht [data-ebene]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#draufsicht [data-wlan]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#draufsicht [data-legende]')).toBeHidden();
  // no hint at all: the plan speaks for itself
  const status = page.locator('#draufsicht [role=status]');
  await expect(status).toHaveText('');
  // no heading repeats the floor's chip
  await expect(page.locator('#draufsicht h2')).toBeHidden();
  // the only words on the family map: each room's name once (faint) and „Treppe“; a device's name only on its tap,
  // never a piece of furniture's, never „…“; no ceiling spot or sensor of the plan as an empty ring or dot
  const moebel = await page.evaluate(() => window.rundgangDinge.liste.map((m) => m.name));
  for (const id of ['keller', 'erdgeschoss', '1_og']) {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await page.waitForTimeout(300);
    const { e, kreise } = await page.evaluate(() => ({ e: window.rundgangDraufsicht.etiketten, kreise: window.rundgangDraufsicht.kreise }));
    const texte = e.map((x) => x.text);
    expect(e.every((x) => x.raum), JSON.stringify(texte)).toBe(true);
    expect(texte.filter((t) => t === 'Treppe')).toEqual(['Treppe']);
    expect(new Set(texte).size).toBe(texte.length); // each once
    for (const t of texte) expect(t).not.toContain('…');
    for (const x of e) for (const k of kreise) { // never over a symbol
      expect(x.x1 < k.x - k.r || x.x0 > k.x + k.r || x.y1 < k.y - k.r || x.y0 > k.y + k.r, `${x.text} over ${k.id}`).toBe(true);
    }
    for (const t of moebel) expect(texte).not.toContain(t);
    const gemalt = await page.evaluate(() => window.rundgangDraufsicht.gezeichnet.dinge);
    expect(gemalt.filter((m) => m.form === 'sensor' || (m.form === 'spot' && !m.an))).toEqual([]); // a spot only while its lamp is on
    expect(gemalt.length).toBeGreaterThan(0); // the furniture is there, as shapes
  }
  // the Erdgeschoss: its rooms by name; a tap on the Stehlampe says its name on the map
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await page.waitForTimeout(300);
  expect((await page.evaluate(() => window.rundgangDraufsicht.etiketten.map((x) => x.text)))).toEqual(expect.arrayContaining(['Wohnzimmer', 'Küche', 'Flur', 'Treppe']));
  const lampe = await page.evaluate(() => window.rundgangDraufsicht.symbol('light.stehlampe'));
  await page.mouse.click(lampe.x, lampe.y);
  await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.etiketten.filter((x) => x.gewaehlt).map((x) => x.text))).toEqual(['Stehlampe']);
  await page.mouse.click(lampe.x, lampe.y); // back as it was
  expect(moebel.length).toBeGreaterThan(0);
  // „Einrichten › Möbel & Geräte“ names the furniture and shows the spots and the sensor
  await page.locator('#stellen').click();
  await page.locator('#etagen button[data-etage="1_og"]').click();
  await page.waitForTimeout(300);
  const ein = await page.evaluate(() => ({ e: window.rundgangDraufsicht.etiketten.map((x) => x.text), d: window.rundgangDraufsicht.gezeichnet.dinge }));
  expect(ein.d.filter((m) => m.form === 'spot').length).toBeGreaterThanOrEqual(4);
  expect(ein.d.some((m) => m.form === 'sensor')).toBe(true);
  expect(ein.e.some((t) => /Badewanne|Wanne|Waschtisch|Tisch/.test(t))).toBe(true);
  await page.locator('#draufsicht [data-fertig]').click();
  await page.locator('#ansicht').click();
  await zweiD(page);
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await page.screenshot({ path: info.outputPath('ruhig-2d.png') });
  // the Wi-Fi light: the plan's walls stay dark under it
  const wand = [3.0, 6.5]; // kueche_flur, a solid wall (its door is at 5.5)
  const ohne = await page.evaluate((p) => window.rundgangDraufsicht.farbeBei(p), wand);
  await page.locator('#draufsicht [data-wlan]').click();
  await page.waitForTimeout(300);
  const mit = await page.evaluate((p) => window.rundgangDraufsicht.farbeBei(p), wand);
  expect(Math.max(...[0, 1, 2].map((i) => Math.abs(mit[i] - ohne[i])))).toBeLessThan(60); // tinted at most lightly
  await page.screenshot({ path: info.outputPath('ruhig-wlan.png') });
  await page.locator('#draufsicht [data-wlan]').click();
  // „Einrichten“: one task; the rare ones behind „Mehr …“, „Gerät suchen“ and „Fertig“ in sight
  await page.locator('#stellen').click();
  await expect(page.locator('#draufsicht h2')).toHaveText('Einrichten');
  await expect(page.locator('#draufsicht [data-geraete]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-fertig]')).toBeVisible();
  await expect(page.locator('#draufsicht [data-glb]')).toBeHidden();
  await expect(page.locator('#draufsicht [data-mehr]')).toHaveAttribute('aria-expanded', 'false');
  await page.screenshot({ path: info.outputPath('ruhig-einrichten.png') });
  await page.locator('#draufsicht [data-mehr]').click();
  await expect(page.locator('#draufsicht [data-mehr]')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#draufsicht [data-glb]')).toBeVisible();
  expect(ereignisse('mehr').at(-1)).toMatchObject({ auf: true });
  await page.screenshot({ path: info.outputPath('ruhig-mehr.png') });
  // another tab: only its own buttons, „Mehr …“ closed and gone, no layers in „Räume“
  await page.locator('#draufsicht [data-tab="raeume"]').click();
  await expect(page.locator('#draufsicht [data-mehr]')).toBeHidden();
  await expect(page.locator('#draufsicht [data-glb]')).toBeHidden();
  await expect(page.locator('#draufsicht [data-geraete]')).toBeHidden();
  await expect(page.locator('#draufsicht .ebenen-wahl')).toBeHidden();
  await page.locator('#draufsicht [data-tab="moebel"]').click();
  await expect(page.locator('#draufsicht [data-mehr]')).toHaveAttribute('aria-expanded', 'false');
});

// 2026-12-21: Robert cleaned the 1 OG on a new map (a number, no name) and then the EG; the new map lay on no floor and
// nobody saw it, and the 1 OG's Wi-Fi was gone. Now the new map stands at the top of „Einrichten › Ebenen“, one tap puts
// it on its floor, and each floor shows its own map's Wi-Fi. (After ablauf:A-74, which deletes Flitzer's map.)
test('ablauf:A-84 ablauf:A-82 a new map of Robert stands at the top of „Ebenen“, one tap puts it on the 1 OG; then each floor shows its own Wi-Fi', async ({ page }, info) => {
  await admin(page);
  await page.locator('#stellen').click();
  await page.locator('#draufsicht [data-tab="ebenen"]').click();
  const feld = page.locator('#draufsicht [data-karten-feld]');
  const neu = feld.locator('[data-neue-karte="vacuum.robert/3331343135393236"]');
  await expect(neu).toBeVisible({ timeout: 10_000 });
  await expect(feld.locator('[data-neue-karte="vacuum.robert/4547"]')).toHaveCount(0); // the EG's lies on its floor by its name
  await expect(neu).toContainText('Neue Karte von Robert – welche Etage?');
  await expect(neu).toContainText('Karte ohne Namen. Tipp das Geschoss an, auf dem Robert sie gezeichnet hat.');
  await expect(neu.locator('[data-neue-etage]')).toHaveText(['Keller', 'Erdgeschoss', '1 OG']); // HA's floors in its order
  expect(await feld.evaluate((f) => f.firstElementChild.matches('[data-neue-karte]')), 'at the top of the tab').toBe(true);
  expect(ereignisse('karten').at(-1).neu).toBeGreaterThanOrEqual(1); // Flitzer's too, unless ablauf:A-74 deleted it
  await expect.poll(() => neu.locator('img').evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await neu.screenshot({ path: info.outputPath('wlan-ebenen-neu.png') });
  await page.screenshot({ path: info.outputPath('wlan-ebenen-neu-seite.png') });
  // a save that fails: the chip pressed and „Speichert …“, then the sentence in its colour, the chips again
  await page.route('**/karten/vacuum.robert/*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern. Versuch es gleich noch einmal.' }) });
  });
  const og = neu.locator('[data-neue-etage="1_og"]');
  await og.click();
  await expect(og).toHaveText('Speichert …');
  await expect(og).toHaveAttribute('aria-pressed', 'true');
  await expect(neu.locator('[data-neue-etage="keller"]')).toBeDisabled();
  await expect(neu.locator('.satz')).toHaveText('Das ließ sich nicht speichern. Versuch es gleich noch einmal.', { timeout: 10_000 });
  await expect(neu.locator('.satz')).toHaveAttribute('data-art', 'fehler');
  await expect(og).toHaveText('1 OG');
  await expect(og).toHaveAttribute('aria-pressed', 'false');
  await expect(og).toBeEnabled();
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.robert', karte: '31415926', etage: '1_og', gut: false, wo: 'neu' });
  await page.unroute('**/karten/vacuum.robert/*');
  // one tap: saved, the line goes, the map says where it lies and who put it there
  await og.click();
  await expect(neu).toHaveCount(0, { timeout: 10_000 });
  const zeile = feld.locator('[data-karte="vacuum.robert/3331343135393236"]');
  await expect(zeile).toContainText('Robert · 1 OG, von einem Admin gelegt');
  await expect(feld.locator('[data-karten-satz]')).toHaveText('Gespeichert: Karte ohne Namen von Robert liegt jetzt auf „1 OG“.'); // where it was tapped
  await expect(feld.locator('[data-karten-satz]')).toHaveAttribute('data-art', 'fertig');
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.robert', karte: '31415926', etage: '1_og', gut: true, wo: 'neu' });
  await page.screenshot({ path: info.outputPath('wlan-ebenen-gelegt.png') });
  // the admin lays it on the 1 OG's plan („Übernehmen“, ablauf:A-44): three tie points, 5 cm a pixel
  const gelegt = await page.evaluate(async () => (await fetch('ausrichten/1_og', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vorschlag: {
    sauger: 'vacuum.robert', karte: '3331343135393236', bild_px: [160, 150], m_pro_px: 0.05, gespiegelt: true,
    passpunkte: [{ px: [10, 20], m: [0, 0] }, { px: [30, 20], m: [0, 1] }, { px: [10, 40], m: [1, 0] }] } }) })).status);
  expect(gelegt).toBe(200);
  // the Wi-Fi: on the Erdgeschoss the EG's, on the 1 OG its own (weak left, good right), never the other's
  await page.reload();
  await geladen(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.wlanIrgendwo)).toBe(true);
  await expect.poll(() => ereignisse('geraete').at(-1).wlan).toEqual(['erdgeschoss', '1_og']);
  await zweiD(page);
  const knopf = page.locator('#draufsicht [data-wlan]');
  if ((await knopf.getAttribute('aria-pressed')) !== 'true') await knopf.click();
  await expect(knopf).toHaveAttribute('aria-pressed', 'true');
  const legende = page.locator('#draufsicht [data-legende]');
  await page.locator('#etagen button', { hasText: 'Erdgeschoss' }).click();
  await expect(legende).toContainText('WLAN, von Robert gemessen am 19.12.');
  await page.screenshot({ path: info.outputPath('wlan-eg.png') });
  await page.locator('#etagen button', { hasText: '1 OG' }).click();
  await expect.poll(async () => (await draufsicht(page)).etage).toBe('1_og');
  await expect(legende).toContainText('WLAN, von Robert gemessen am 18.12.');
  await expect(legende).not.toContainText('19.12.');
  await page.screenshot({ path: info.outputPath('wlan-og.png') });
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f)); // the failed save, on purpose
});

// ---- one picture of the house (zeichnung.js): the family's top view is one list, kept for Homes ----

// a css token's colour as a canvas paints it on the page's background, [r, g, b]
const tokenFarbe = (page, name) => page.evaluate((n) => {
  const c = document.createElement('canvas').getContext('2d'), ui = getComputedStyle(document.documentElement);
  c.fillStyle = ui.getPropertyValue('--panel').trim(); c.fillRect(0, 0, 1, 1);
  c.fillStyle = ui.getPropertyValue(n).trim(); c.fillRect(0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}, name);

test('ablauf:A-87 the family\'s top view paints the floor\'s one list: the walls, the devices where the list puts them, the rooms\' names at its places', async ({ page }, info) => {
  await geladen(page);
  await zweiD(page);
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await expect.poll(() => page.evaluate(() => window.rundgangDraufsicht.etage)).toBe('erdgeschoss');
  await expect.poll(() => page.evaluate(() => (window.rundgangDraufsicht.zeichnung || {}).geraete?.length || 0)).toBeGreaterThan(5);
  const { z, kreise, etiketten } = await page.evaluate(() => ({ z: window.rundgangDraufsicht.zeichnung, kreise: window.rundgangDraufsicht.kreise, etiketten: window.rundgangDraufsicht.etiketten }));
  expect(Object.keys(z)).toEqual(['etage', 'ha_etage', 'name', 'rahmen', 'raeume', 'treppen', 'waende', 'moebel', 'geraete']);
  expect(z).toMatchObject({ etage: 'erdgeschoss', ha_etage: 'erdgeschoss', name: 'Erdgeschoss' });
  const auf = (p) => page.evaluate((q) => window.rundgangDraufsicht.aufSchirm(q), p);
  const leinwand = await page.locator('#draufsicht canvas').boundingBox();
  // each device's symbol is where the list says (to the centimetre the list keeps), in the list's order
  expect(kreise.map((k) => k.id)).toEqual(z.geraete.map((g) => g.entity));
  for (const [i, g] of z.geraete.entries()) {
    const p = await auf([g.x, g.y]);
    expect(Math.hypot(p.x - leinwand.x - kreise[i].x, p.y - leinwand.y - kreise[i].y), g.entity).toBeLessThan(0.01 * p.mPx + 1);
    expect(['licht', 'tv', 'lautsprecher', 'rollo', 'schalter', 'heizung', 'sauger', 'sensor']).toContain(g.art);
  }
  expect(z.geraete.some((g) => g.x !== g.ax || g.y !== g.ay)).toBe(true); // a symbol pushed aside keeps its place beside it
  // the rooms' names stand where the list says, with the words it says; the stairwell's „Treppe“ too
  // (a shed outside the house wears its name in its middle, as the plan draws it)
  expect(z.raeume.find((r) => r.name === 'Schuppen')).toMatchObject({ art: 'draussen', etikett: expect.any(Array) });
  const namen = [...z.raeume.filter((r) => r.etikett && r.art !== 'draussen').map((r) => [r.name, r.etikett]), ...z.treppen.filter((t) => t.etikett).map((t) => ['Treppe', t.etikett])];
  const raumEtiketten = etiketten.filter((e) => e.raum);
  expect(raumEtiketten.map((e) => e.text).sort()).toEqual(namen.map((n) => n[0]).sort());
  for (const [name, [x, y]] of namen) {
    const e = raumEtiketten.find((q) => q.text === name), p = await auf([x, y]);
    expect(Math.abs((e.x0 + e.x1) / 2 - (p.x - leinwand.x)), name).toBeLessThan(0.01 * p.mPx + 1);
    expect(Math.abs((e.y0 + e.y1) / 2 - (p.y - leinwand.y)), name).toBeLessThan(0.01 * p.mPx + 1);
  }
  // each wall piece of the list is drawn in the walls' colour (away from symbols and names, which lie over it)
  const wand = await tokenFarbe(page, '--muted'), raum = await tokenFarbe(page, '--line');
  let geprueft = 0;
  for (const w of z.waende) {
    if (Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) < 0.4) continue;
    const m = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], p = await auf(m), x = p.x - leinwand.x, y = p.y - leinwand.y;
    if (kreise.some((k) => Math.hypot(k.x - x, k.y - y) < k.r + 6) || etiketten.some((e) => x > e.x0 - 4 && x < e.x1 + 4 && y > e.y0 - 4 && y < e.y1 + 4)) continue;
    const f = await page.evaluate((q) => window.rundgangDraufsicht.farbeBei(q), m);
    // (a lamp's glow may lie over it: nearer the walls' colour than the rooms', by far)
    const nah = (c) => Math.max(...c.map((v, i) => Math.abs(v - f[i])));
    expect(nah(wand), `wall at ${m}: ${f}`).toBeLessThan(40);
    expect(nah(wand), `wall at ${m}: ${f}`).toBeLessThan(nah(raum) - 20);
    geprueft++;
  }
  expect(geprueft).toBeGreaterThan(5);
  // the plan's rooms are in it by their kind, none of another floor; the furniture as shapes
  expect(z.raeume.map((r) => r.name)).toEqual(expect.arrayContaining(['Wohnzimmer', 'Küche', 'Flur']));
  for (const r of z.raeume) expect(['raum', 'zu', 'draussen']).toContain(r.art);
  expect(z.moebel.length).toBeGreaterThan(3);
  await page.screenshot({ path: info.outputPath('zeichnung-2d.png') });
});

test('ablauf:A-85 an admin\'s page keeps each floor\'s list for Homes, sends only a changed one; a family member\'s never', async ({ page }) => {
  const fs = require('fs'), path = require('path'), crypto = require('crypto');
  const ordner = path.join(process.env.RUNDGANG_E2E_BILDER, 'zeichnungen');
  // the family member's page of beforeEach: built, and nothing sent
  const gesendet = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/zeichnung/')) gesendet.push(r.url()); });
  await geladen(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.bau)).toBeGreaterThan(0);
  await page.waitForTimeout(1500); // the page looks every second whether to send: it never does
  expect(gesendet).toEqual([]);
  expect(ereignisse('zeichnung')).toEqual([]);
  // an admin's: each floor sent, as the server keeps none yet
  fs.rmSync(ordner, { recursive: true, force: true });
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await expect.poll(() => ereignisse('zeichnung').map((e) => `${e.etage} ${e.ergebnis}`).sort(), { timeout: 15_000 }).toEqual(['1_og neu', 'erdgeschoss neu', 'keller neu']);
  for (const e of ereignisse('zeichnung')) {
    const kept = JSON.parse(fs.readFileSync(path.join(ordner, `${e.etage}.json`), 'utf8'));
    const { hash, ...ohne } = kept;
    expect(hash).toBe(e.hash);
    expect(crypto.createHash('sha256').update(JSON.stringify(ohne)).digest('hex')).toBe(hash); // its hash is of exactly the list
    expect(Object.keys(kept)).toEqual(['etage', 'ha_etage', 'name', 'rahmen', 'raeume', 'treppen', 'waende', 'moebel', 'geraete', 'hash']);
    expect(kept.etage).toBe(e.etage);
    expect(kept.raeume.length).toBeGreaterThan(0);
    const [x0, y0, x1, y1] = kept.rahmen;
    expect(x1).toBeGreaterThan(x0); expect(y1).toBeGreaterThan(y0);
  }
  const eg = JSON.parse(fs.readFileSync(path.join(ordner, 'erdgeschoss.json'), 'utf8'));
  expect(eg).toMatchObject({ ha_etage: 'erdgeschoss', name: 'Erdgeschoss' });
  expect(eg.geraete.map((g) => g.entity)).toContain('light.stehlampe');
  expect(eg.raeume.find((r) => r.name === 'Wohnzimmer')).toMatchObject({ art: 'raum', area: 'wohnzimmer' });
  // again: the same lists, nothing sent
  const vorher = log.length;
  gesendet.length = 0;
  await page.reload();
  await geladen(page);
  await expect.poll(() => log.slice(vorher).filter((l) => l.ereignis === 'zeichnung').map((e) => `${e.etage} ${e.ergebnis}`).sort(), { timeout: 15_000 })
    .toEqual(['1_og gleich', 'erdgeschoss gleich', 'keller gleich']);
  expect(gesendet).toEqual([]);
});

test('ablauf:A-88 the help shows once, small at the bottom, and fades; after a step it never comes back', async ({ page }, info) => {
  const hilfe = page.locator('#hilfe');
  expect(ereignisse('hilfe')[0]).toMatchObject({ zustand: 'gezeigt' });
  const vp = page.viewportSize(), b = await hilfe.boundingBox(), stick = await page.locator('#stick').boundingBox();
  expect(b.y).toBeGreaterThan(vp.height * 0.6); // at the bottom, not over the middle of the view
  expect(b.y + b.height).toBeLessThanOrEqual(stick.y); // above the joystick
  expect(b.height).toBeLessThan(80);
  expect(Number(await hilfe.evaluate((e) => getComputedStyle(e).opacity))).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('hilfe.png') });
  await expect(hilfe).toHaveCSS('opacity', '0', { timeout: 10_000 }); // it fades by itself
  expect(ereignisse('hilfe').at(-1)).toMatchObject({ zustand: 'weg', grund: 'zeit' });
  // not moved yet: the next visit shows it again
  let vorher = log.length;
  await page.reload();
  await page.waitForFunction(() => window.rundgang && window.rundgang.raum, null, { timeout: 15_000 });
  await expect.poll(() => log.slice(vorher).filter((l) => l.ereignis === 'hilfe').map((l) => l.zustand)).toContain('gezeigt');
  // a step: it goes, and is remembered on the device
  await halte(page, 'w', 300);
  await expect.poll(() => log.filter((l) => l.ereignis === 'hilfe').at(-1)).toMatchObject({ zustand: 'weg', grund: 'taste' });
  await expect(hilfe).toHaveCSS('opacity', '0');
  vorher = log.length;
  await page.reload();
  await page.waitForFunction(() => window.rundgang && window.rundgang.raum, null, { timeout: 15_000 });
  await expect.poll(() => log.slice(vorher).filter((l) => l.ereignis === 'start').length).toBe(1);
  expect(log.slice(vorher).filter((l) => l.ereignis === 'hilfe')).toEqual([]);
  await expect(hilfe).toHaveCSS('opacity', '0');
  await expect(hilfe).toHaveClass(/weg/);
});
