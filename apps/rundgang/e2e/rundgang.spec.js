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
  // the page's test hooks: the walk on the test's clock, a wait for frames drawn (rundgang.js, window.RUNDGANG_E2E)
  await page.addInitScript(() => { window.RUNDGANG_E2E = true; });
  await page.goto('/');
  await page.waitForFunction(() => window.rundgang && window.rundgang.raum, null, { timeout: 15_000 });
});
test.afterEach(() => expect(fehler, 'script errors').toEqual([]));

const rg = (page) => page.evaluate(() => ({ ...window.rundgang.position, etage: window.rundgang.etage, raum: window.rundgang.raum, lauf: window.rundgang.lauf }));
const setze = (page, wo) => page.evaluate((w) => window.rundgang.setze(w), wo);
// a key held ms long on the walk's own clock (steps of 1/60 s): as far on a slow machine as on a fast one
const halte = (page, taste, ms) => page.evaluate(([t, s]) => window.rundgang.gehen(t, s), [taste, ms / 1000]);
// walk forward until the page says so, at most 30 s of walking; each step's eye, floor and tread on the walk's clock
async function geheBis(page, bedingung) {
  const { gelungen, spur } = await page.evaluate((b) => {
    const f = eval(`(${b})`), spur = window.rundgang.gehen('w', 30, f);
    return { gelungen: f(), spur };
  }, bedingung.toString());
  expect(gelungen, `walked until ${bedingung}`).toBe(true);
  return spur;
}
// the picture after a change: two more frames drawn, however long that takes
const gemalt = (page, n = 2) => page.evaluate((k) => window.rundgang.bilder(k), n);
const ereignisse = (name) => log.filter((l) => l.ereignis === name);

test('ablauf:A-25 starts inside a room at eye height and walking forward moves', async ({ page }) => {
  const a = await rg(page);
  expect(a.etage).toBe('erdgeschoss');
  expect(a.raum).toBe('wohnzimmer');
  expect(a.auge - a.boden).toBeCloseTo(1.65, 2);
  expect(ereignisse('start')).toHaveLength(1);
  expect(ereignisse('start')[0]).toMatchObject({ etagen: 3, raum: 'wohnzimmer' });
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Wohnzimmer');

  // the real key: held, it walks
  await setze(page, { x: 1.0, y: 1.0, blick: 0 });
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => window.rundgang.position.y > 1.3, null, { timeout: 15_000 });
  } finally {
    await page.keyboard.up('w');
  }
  // a second of it is walking pace, 1.4 m/s
  await setze(page, { x: 1.0, y: 1.0, blick: 0 });
  const l0 = (await rg(page)).lauf;
  await halte(page, 'w', 1000);
  const b = await rg(page);
  const weg = Math.hypot(b.x - 1.0, b.y - 1.0);
  expect(weg).toBeCloseTo(1.4, 1);
  expect(Math.abs(b.x - 1.0)).toBeLessThan(0.01); // forward with blick 0 is to the back (+y), straight
  expect(b.lauf - l0).toBeCloseTo(weg, 1);
});

test('ablauf:A-26 a wall stops you, a door lets you through', async ({ page }) => {
  // the front wall: its face at y 0.2, a person is 0.2 wide each way
  await setze(page, { x: 0.8, y: 2.0, blick: 180 });
  await geheBis(page, () => window.rundgang.position.y < 0.45);
  await halte(page, 'w', 800);
  let p = await rg(page);
  expect(p.y).toBeGreaterThan(0.39);
  expect(p.y).toBeLessThan(0.45);
  await expect.poll(() => ereignisse('wand').map((w) => w.wand)).toContain('vorn');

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
  await expect.poll(() => ereignisse('raum').map((r) => r.name)).toContain('küche');
});

// standing still on what you stand on: the eye at its height plus 1.65 within 2 cm
async function stehtAuf(page) {
  await page.evaluate(() => window.rundgang.gehen('', 1)); // a second standing: the eye settles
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
  const kurven = await geheBis(page, () => (window.rundgang.position.teil || {}).stufe >= 5);
  const p = await stehtAuf(page);
  expect(p.teil).toMatchObject({ art: 'lauf', i: 0 });
  expect(p.flaeche).toBeCloseTo(((p.teil.stufe + 1) * 1.3) / 7, 3);
  // no jump: the eye never moves faster than 1.6 m/s between two frames
  for (let i = 1; i < kurven.length; i++) {
    const dt = (kurven[i].t - kurven[i - 1].t) / 1000;
    if (dt > 0) expect(Math.abs(kurven[i].auge - kurven[i - 1].auge) / dt).toBeLessThan(1.6);
  }
  expect(new Set(kurven.map((k) => k.flaeche.toFixed(3))).size).toBeGreaterThanOrEqual(4); // step by step
  // slower on the steps (0.84 m/s) than the 1.4 m/s on the floor: four treads, timed on the walk's clock, must come
  // out under the midpoint
  const a = kurven.find((k) => k.stufe === 1), b = kurven.find((k) => k.stufe === 5);
  expect((4 * (1.6 / 6)) / ((b.t - a.t) / 1000)).toBeLessThan(1.12);
  await expect.poll(() => ereignisse('stufe').filter((e) => e.treppe === 1 && e.lauf === 0).length).toBeGreaterThanOrEqual(5);
  const st = ereignisse('stufe').filter((e) => e.treppe === 1 && e.lauf === 0);
  expect(st.map((e) => e.hoehe).slice(0, 4)).toEqual([0.186, 0.371, 0.557, 0.743]);
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Treppe');

  // the open side (to the stairwell's eye, x 5.15): a railing; you stay on the flight
  await setze(page, { x: 5.575, y: 5.4, blick: 270, boden: 0.6 });
  await halte(page, 'w', 1200);
  let q = await rg(page);
  expect(q.x).toBeGreaterThan(5.3);
  expect(q.teil).toMatchObject({ art: 'lauf', i: 0 });
  await expect.poll(() => ereignisse('wand').map((w) => w.wand)).toContain('geländer');

  // on along the landing and up the second flight: the floor above, its name, its button, its map
  await setze(page, { x: 4.525, y: 6.6, blick: 180, boden: 1.3 });
  expect((await rg(page)).etage).toBe('1_og'); // the landing leads to the half floor upstairs
  await geheBis(page, () => window.rundgang.raum === 'flur oben');
  const oben = await stehtAuf(page);
  expect(oben).toMatchObject({ etage: '1_og', raum: 'flur oben' });
  expect(oben.flaeche).toBeCloseTo(2.6, 3);
  await expect(page.locator('#ort')).toHaveText('1 OG · Flur oben');
  // „Zur Karte“: this floor from above, its chip marked; back in, where one was
  await page.locator('#zurKarte').click();
  await expect(page.locator('button[data-etage="1_og"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#drinnen')).toBeHidden();
  // looking down the stairwell: the floor below through the hole
  await setze(page, { x: 3.7, y: 5.2, blick: 110, neigung: -0.55 });
  await gemalt(page);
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
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Flur');
  await expect.poll(() => ereignisse('etage').filter((e) => e.grund === 'treppe').map((e) => [e.von, e.id])).toContainEqual(['1_og', 'erdgeschoss']); // walked, not set

  // back on the map the floor chips show a floor at once; the walk has none of them
  await page.locator('#zurKarte').click();
  await expect(page.locator('button[data-etage="erdgeschoss"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('button[data-etage="keller"]').click();
  await expect(page.locator('button[data-etage="keller"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await karte(page, 'etage')).toBe('keller');
  expect(ereignisse('karte').at(-1)).toMatchObject({ etage: 'keller' });
});

test('ablauf:A-46 the landing leads into the half floor, and back down to the hall', async ({ page }, info) => {
  await setze(page, { x: 5.05, y: 6.5, blick: 0, boden: 1.3 });
  await gemalt(page);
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
  await expect.poll(() => ereignisse('treppe').map((e) => e.teil)).toContain('podest');
});

test('ablauf:A-53 every door of the house is open from its sill to its lintel, on every floor; a door off a landing starts at the landing', async ({ page }, info) => {
  // the page walks each door itself: rays across its opening against everything built, every floor as cut to its band
  // (RUNDGANG_HAUS=<another plan> runs this against that house)
  await expect.poll(() => ereignisse('tuer').length).toBeGreaterThan(5);
  const tueren = ereignisse('tuer');
  expect(tueren.length).toBeGreaterThan(5);
  expect(tueren.filter((t) => !t.frei), 'doors something stands in').toEqual([]);
  if (!process.env.RUNDGANG_HAUS) {
    const atelier = tueren.find((t) => t.etage === '1_og' && t.wand === 'hinten_flur' && t.unten < 2);
    expect(atelier.unten).toBeCloseTo(1.3, 1); // the landing's height, ±2 cm
    expect(Math.abs(atelier.unten - 1.3)).toBeLessThanOrEqual(0.02);
    await setze(page, { x: 5.05, y: 6.5, blick: 0, boden: 1.3 });
    await gemalt(page);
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
    for (let i = 0; i < 10; i++) { (await page.evaluate(() => window.rundgangDinge.etiketten)).forEach((t) => gesehen.add(t)); await gemalt(page, 1); }
    return [...gesehen];
  };
  // from the living room, a metre away, looking straight at it through the wall
  await setze(page, { x: stuhl.x, y: 3.3, etage: 'erdgeschoss', blick: 0 });
  await gemalt(page);
  expect(await sieht()).not.toContain('Stuhl');
  // from the kitchen, as near, it is named
  await setze(page, { x: stuhl.x, y: stuhl.y + 1.0, etage: 'erdgeschoss', blick: 180 });
  await gemalt(page);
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
  await expect.poll(() => ereignisse('stufe').filter((e) => e.treppe === 0).length).toBeGreaterThanOrEqual(6);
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
  await gemalt(page);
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
  const farbe = async (wo, mitte) => { await setze(page, wo); await gemalt(page); return himmelAnteil(page, mitte); };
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('glaswand.png') });
  // the kitchen's sliding door: through its open leaf into the garden, its fixed half stops you
  await setze(page, { etage: 'erdgeschoss', x: 1.9, y: 6.5, blick: 0 });
  await geheBis(page, () => window.rundgang.position.y > 7.5);
  await setze(page, { etage: 'erdgeschoss', x: 1.1, y: 6.5, blick: 0 });
  await halte(page, 'w', 1500);
  expect((await rg(page)).y).toBeLessThan(7.0);
  await setze(page, { etage: 'erdgeschoss', x: 1.5, y: 5.0, blick: 0, neigung: 0.05 });
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('schiebetuer.png') });
  // a room in its own colours: the living room's stone wall and its dark section
  await setze(page, { etage: 'erdgeschoss', x: 3.0, y: 2.0, blick: 250, neigung: 0.05 });
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('farben.png') });
});

// ---- what is in the house, from a made-up Homes (homes-fake.js, beside the app) ----
const fake = 'http://127.0.0.1:18642';
const dinge = (page) => page.evaluate(() => window.rundgangDinge && window.rundgangDinge.geraete);
const geraet = async (page, id) => (await dinge(page)).find((d) => d.id === id);

async function geladen(page) {
  await page.waitForFunction(() => window.rundgangDinge && window.rundgangDinge.geraete.length > 0, null, { timeout: 15_000 });
}

// ---- the one map (karte.js) and its one sheet (blatt.js) ----
const blatt = (page) => page.locator('#blatt');
const satz = (page) => page.locator('#blatt [data-satz]');
const karte = (page, was) => page.evaluate((w) => { const k = window.rundgangKarte, v = k[w]; return typeof v === 'function' ? v.call(k) : v; }, was);
// back on the map (a test that walked first), the sheet closed
async function aufDieKarte(page) {
  if (await page.locator('#drinnen').isVisible()) await page.locator('#zurKarte').click();
  await expect(page.locator('#drinnen')).toBeHidden();
}
// a tap on a device's symbol, a thing of the plan, a room (its free spot), as a finger does it
async function tippeSymbol(page, id) {
  await expect.poll(() => page.evaluate((i) => window.rundgangKarte.symbol(i), id), { message: `symbol ${id} on the map` }).toBeTruthy();
  const q = await page.evaluate((i) => window.rundgangKarte.symbol(i), id);
  await page.mouse.click(q.x, q.y);
}
async function tippeDing(page, name) {
  await expect.poll(() => page.evaluate((n) => window.rundgangKarte.ding(n), name), { message: `thing ${name} on the map` }).toBeTruthy();
  const q = await page.evaluate((n) => window.rundgangKarte.ding(n), name);
  await page.mouse.click(q.x, q.y);
}
async function tippeRaum(page, name) {
  await expect.poll(() => page.evaluate((n) => window.rundgangKarte.raum(n), name), { message: `room ${name} on the map` }).toBeTruthy();
  const q = await page.evaluate((n) => window.rundgangKarte.raum(n), name);
  await page.mouse.click(q.x, q.y);
}
async function etage(page, name) {
  await page.locator('#etagen button', { hasText: name }).click();
}
// a finger's drag on the map from a to b, in small steps
async function ziehe(page, a, b, schritte = 10) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= schritte; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / schritte, a.y + ((b.y - a.y) * i) / schritte);
  await page.mouse.up();
}
// the layers' sheet (the stack at the top right)
async function ebenen(page) {
  if ((await page.locator('#ebenen').getAttribute('aria-expanded')) !== 'true') await page.locator('#ebenen').click();
  await expect(blatt(page)).toHaveAttribute('data-art', 'ebenen');
}

test('ablauf:A-30 the furniture and the devices from Homes and a room photo the Rundgang keeps are in their rooms', async ({ page }, info) => {
  await geladen(page);
  const g = ereignisse('geraete').at(-1);
  expect(g).toMatchObject({ geraete: 25, fotos: 1, ohneRaum: 0 });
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('wohnzimmer-moebel.png') });
  // labels: one at a time, the thing you look at, short, never „undefined“; the device you aim at shows its state
  const gesehen = new Set();
  for (const blick of [0, 45, 90, 135, 180, 225, 270, 315]) {
    await setze(page, { x: 3.2, y: 2.0, blick, neigung: -0.1 });
    await gemalt(page);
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
  await gemalt(page);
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
  await gemalt(page);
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
  expect(g).toMatchObject({ geraete: 25, verbunden: 10 }); // the Bad's lamp hangs where the plan furnishes it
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
  await gemalt(page);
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
      await gemalt(page);
      (await page.evaluate(() => window.rundgangDinge.etiketten)).forEach((t) => gesehen.add(t));
    }
    return [...gesehen];
  }, { timeout: 30_000 }).toContain('Esszimmerstuhl');
  for (const t of gesehen) expect(t).not.toMatch(/stühle/i);
  await setze(page, { etage: '1_og', x: tisch.x - 1.6, y: tisch.y + 1.0, blick: 125, neigung: -0.45 });
  await gemalt(page);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('wohnzimmer-aus-karte.png') });
});

test('ablauf:A-39 only an admin has „Verschieben“ in a thing\'s sheet and may save a place', async ({ page }) => {
  await geladen(page);
  await tippeDing(page, 'Ecksofa');
  await expect(blatt(page)).toHaveAttribute('data-art', 'ding');
  await expect(blatt(page).locator('h2')).toHaveText('Ecksofa');
  await expect(blatt(page).locator('[data-verschieben], [data-drehen], [data-mass], [data-zuruecksetzen]')).toHaveCount(0);
  expect(await page.evaluate(() => window.rundgangDinge.darfStellen)).toBe(false);
  const r = await page.evaluate(async () => {
    const a = await fetch('platz', { method: 'POST', body: JSON.stringify({ etage: 'erdgeschoss', raum: 'wohnzimmer', ding: 'Ecksofa', x: 3, y: 2, w: 0 }) });
    return { code: a.status, satz: (await a.json()).satz };
  });
  expect(r).toEqual({ code: 403, satz: 'Das Haus einrichten dürfen nur Admins.' });
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f)); // the refusal, on purpose
});

test('ablauf:A-38 ablauf:A-39 an admin moves the sofa with „Verschieben“ and turns the cupboard; a plain drag only pans; it stays; „Zurücksetzen“ gives it back', async ({ page }, info) => {
  await admin(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.darfStellen)).toBe(true);
  const sofaVon = async () => (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa');
  const vorher = await sofaVon();
  // a plain drag over the sofa pans the map, the sofa stays
  let s = await page.evaluate(() => window.rundgangKarte.ding('Ecksofa'));
  await ziehe(page, s, { x: s.x + 60, y: s.y });
  expect((await sofaVon()).x).toBeCloseTo(vorher.x, 3);
  expect((await karte(page, 'zoom')).tx).not.toBe(0);
  await etage(page, 'Erdgeschoss'); // the floor shown, again: the whole floor
  // its sheet: „Verschieben“, then a finger moves it a metre; „Fertig“ keeps it
  await tippeDing(page, 'Ecksofa');
  await expect(blatt(page).locator('h2')).toHaveText('Ecksofa');
  await blatt(page).locator('[data-verschieben]').click();
  await expect(blatt(page).locator('button')).toHaveText(['Fertig', 'Abbrechen']);
  s = await page.evaluate(() => window.rundgangKarte.ding('Ecksofa'));
  const mPx = (await page.evaluate(() => window.rundgangKarte.aufSchirm([0, 0]))).mPx; // css px a metre
  await ziehe(page, s, { x: s.x + mPx, y: s.y });
  await page.screenshot({ path: info.outputPath('verschieben.png') });
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect(blatt(page)).toHaveAttribute('data-art', 'ding'); // back in its own sheet
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Ecksofa' });
  expect(ereignisse('gespeichert').at(-1)).toMatchObject({ ding: 'Ecksofa' });
  let sofa = await sofaVon();
  expect(sofa.vonHand).toBe(true);
  expect(sofa.x).toBeCloseTo(vorher.x + 1, 1);
  // „Abbrechen“ puts it back where it stood
  await blatt(page).locator('[data-verschieben]').click();
  s = await page.evaluate(() => window.rundgangKarte.ding('Ecksofa'));
  await ziehe(page, s, { x: s.x - 50, y: s.y + 30 });
  await blatt(page).locator('[data-abbrechen]').click();
  await expect(satz(page)).toHaveText('Es steht, wo es stand.');
  expect((await sofaVon()).x).toBeCloseTo(sofa.x, 3);
  // the cupboard turned 15° by its sheet's button, saved at once
  const regalVorher = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Regal');
  await page.keyboard.press('Escape'); // the sofa's sheet closed, the whole floor again: the room to tap in
  await expect(blatt(page)).toBeHidden();
  await etage(page, 'Erdgeschoss');
  await tippeDing(page, 'Regal');
  await expect(blatt(page).locator('h2')).toHaveText('Regal');
  await blatt(page).locator('[data-drehen="-1"]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  const regal = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Regal');
  expect(regal.vonHand).toBe(true);
  expect(Math.abs(regal.w - regalVorher.w)).toBeCloseTo(Math.PI / 12, 2);
  await page.screenshot({ path: info.outputPath('gestellt.png') });
  // a save that fails says why, in words, and „Fertig“ stays
  await page.route('**/platz', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ satz: 'Der Platz ließ sich nicht speichern: der Rundgang darf auf der Box noch nichts ablegen. Sag es dem, der die Box betreut.' }) }));
  await blatt(page).locator('[data-verschieben]').click();
  const r = await page.evaluate(() => window.rundgangKarte.ding('Regal'));
  await ziehe(page, r, { x: r.x - 20, y: r.y }, 4);
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toContainText('ließ sich nicht speichern', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fehler');
  await expect(blatt(page).locator('[data-fertig]')).toBeVisible();
  await page.unroute('**/platz');
  await blatt(page).locator('[data-abbrechen]').click();
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f)); // the failure, on purpose
  // it stays: after a reload the sofa is where the admin put it, in the walk too
  await page.reload();
  await geladen(page);
  await expect.poll(async () => (await sofaVon())?.vonHand).toBe(true);
  expect((await sofaVon()).x).toBeCloseTo(vorher.x + 1, 1);
  // „Zurücksetzen“: back to Robert's map
  await tippeDing(page, 'Ecksofa');
  await blatt(page).locator('[data-zuruecksetzen]').click();
  await expect(satz(page)).toHaveText('Zurückgesetzt', { timeout: 10_000 });
  sofa = await sofaVon();
  expect(sofa).toMatchObject({ vonHand: false, ausKarte: true });
  expect(sofa.x).toBeCloseTo(vorher.x, 1);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('bad-waschtisch.png') });
  const px = await page.evaluate(() => {
    const c = document.querySelector('#welt canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'), p = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width * 0.4), Math.floor(c.height * 0.3), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); // GL's y from below: the cupboard's front
    return [...p];
  });
  expect(px[2], `blue over red at the Waschtisch: ${px}`).toBeGreaterThan(px[0] + 20);
  await setze(page, { etage: '1_og', x: 2.5, y: 6.6, blick: 215, neigung: 0.1 });
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('bad.png') });
});

test('ablauf:A-43 an admin saves the house as a 3D file from the layers\' sheet; it opens and names its floors, rooms and things', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.reload();
  await geladen(page);
  await page.waitForFunction(() => window.rundgangDinge.moebelListe.some((m) => m.raum === 'bad'), null, { timeout: 15_000 });
  await ebenen(page);
  // seldom: behind „Roberts Karten verwalten“
  await expect(page.locator('#blatt [data-glb]')).toBeHidden();
  await page.locator('#blatt [data-verwalten-auf]').click();
  const knopf = page.locator('#blatt [data-glb]');
  await expect(knopf).toHaveText('Als 3D-Datei speichern');
  await expect(page.locator('#blatt button').last()).toHaveText('Als 3D-Datei speichern'); // the last thing of the layers
  const [download] = await Promise.all([page.waitForEvent('download'), knopf.click()]);
  expect(download.suggestedFilename()).toMatch(/^haus-\d{4}-\d{2}-\d{2}\.glb$/);
  await expect(satz(page)).toContainText('Gespeichert: haus-');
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

test('ablauf:A-43 a family member\'s layers have no 3D file and nothing to set up', async ({ page }) => {
  await geladen(page);
  await ebenen(page);
  await expect(page.locator('#blatt [data-ebene="karte"]')).toBeVisible();
  await expect(page.locator('#blatt [data-glb], #blatt [data-ausrichten], #blatt [data-grundriss-hoch], #blatt [data-karten]')).toHaveCount(0);
});

// ---- Robert's map under the plan, and laying it by itself (roboterkarte.go, ausrichten.go) ----
test('ablauf:A-44 ablauf:A-45 everyone has Robert\'s map as a layer; an admin lays a never laid map where it fits best, the search\'s start; a family member may not search', async ({ page }, info) => {
  // the layer „Wo Robert war“, for anna: off on a new device, on draws the map under the plan
  await geladen(page);
  await ebenen(page);
  const ebene = page.locator('#blatt [data-ebene="karte"]');
  await expect(ebene).toHaveAttribute('aria-checked', 'false');
  const farbe = () => page.evaluate(() => window.rundgangKarte.farbeBei([4.0, 2.0]));
  const ohne = await farbe();
  await ebene.click();
  await expect(page.locator('#blatt [data-ebene="karte"]')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'karte', an: true, da: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('roberts-karte.png') });
  await page.locator('#blatt [data-ebene="karte"]').click();
  await expect.poll(farbe).toEqual(ohne);
  expect(await page.evaluate(async () => (await fetch('karte/erdgeschoss.png')).status)).toBe(200);
  expect(await page.evaluate(async () => (await fetch('ausrichten/erdgeschoss')).status)).toBe(403);
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f));
  // an admin, with the map never laid (as if the plan had no tie points): „Sucht, wo sie ungefähr liegt …“, then it lies
  // where most of Robert's floor is in the rooms, ready for the hand
  await admin(page);
  await page.route('**/ausrichten/erdgeschoss?nur=jetzt', async (route) => {
    const r = await route.fetch(), j = await r.json();
    delete j.jetzt; // never laid
    await route.fulfill({ response: r, json: j });
  });
  await ebenen(page);
  await page.locator('#blatt [data-ausrichten]').click();
  await expect(satz(page)).toHaveText('Sucht, wo sie ungefähr liegt …', { timeout: 5000 }).catch(() => {}); // may be over already
  await expect.poll(() => karte(page, 'hand'), { timeout: 40_000 }).toBeTruthy();
  const h = await karte(page, 'hand');
  expect(h.treffer).toBeGreaterThan(0.9);
  expect(ereignisse('hand').find((e) => e.art === 'start')).toMatchObject({ gefunden: true });
  await expect(satz(page)).toHaveText('So passt sie am besten.');
  await expect(blatt(page).locator('[data-unter]')).toHaveText('Schieb sie grob hin, den Rest macht sie selbst.');
  await page.screenshot({ path: info.outputPath('gesucht.png') });
  await blatt(page).locator('[data-abbrechen]').click();
  await expect(blatt(page).locator('[data-unter]')).toHaveText('Roberts Karte liegt wie vorher.');
  await page.unroute('**/ausrichten/erdgeschoss?nur=jetzt');
});

// ---- finding a device (owner 2026-12-20: „man findet nicht immer die Geräte, die man sucht. TV? Lampen überlagern sich“) ----
const ueberlappen = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test('ablauf:A-51 devices without a place are fanned out, never on one spot; the fan-out, the layout and the search words', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { auffaechern } = await import('./dinge.js');
    const { wertung, passend } = await import('./karte.js');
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

test('ablauf:A-51 ablauf:A-90 the map shows every device, none over another; the search finds devices, things and rooms of every floor; a hit opens its sheet; an admin moves a device and gives it back', async ({ page }, info) => {
  await admin(page);
  const sicht = () => page.evaluate(() => ({ symbole: window.rundgangKarte.symbole, etiketten: window.rundgangKarte.etiketten, geraete: window.rundgangKarte.geraete }));
  // every device of the Erdgeschoss has its symbol (those without a place in the Wohnzimmer too), none on another
  await expect.poll(async () => (await sicht()).symbole.map((x) => x.id).sort()).toEqual(['cover.kuechenjalousie', 'cover.wohnzimmer', 'light.kueche', 'light.leselampe', 'light.regal', 'light.stehlampe', 'light.treppe',
    'light.wandlicht', 'lock.haustuer', 'media_player.radio', 'media_player.soundbar', 'media_player.tv', 'switch.backofen', 'vacuum.robert']);
  let s = await sicht();
  for (const [i, a] of s.symbole.entries()) for (const b of s.symbole.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2 * a.r);
  // the labels: the rooms' names, none over another
  expect(s.etiketten.length).toBeGreaterThanOrEqual(3);
  for (const [i, a] of s.etiketten.entries()) for (const b of s.etiketten.slice(i + 1)) expect(ueberlappen(a, b), `${a.text} / ${b.text}`).toBe(false);
  await page.screenshot({ path: info.outputPath('geraete.png') });
  // the magnifier: „TV“ finds the players, the TV first, on every floor; no lamp
  await page.locator('#suche').click();
  await expect(blatt(page)).toHaveAttribute('data-art', 'suche');
  await expect(page.locator('#suche')).toHaveAttribute('aria-expanded', 'true');
  const feld = page.locator('#blatt [data-suche]');
  await expect(feld).toBeFocused();
  const namen = () => page.locator('#blatt [data-treffer-name]').evaluateAll((bs) => bs.map((b) => b.dataset.trefferName));
  await feld.fill('TV');
  await expect.poll(namen).toContain('Fernseher');
  let n = await namen();
  expect(n).toEqual(expect.arrayContaining(['Radio', 'Soundbar', 'Badradio']));
  expect(n.some((x) => /lampe|licht/i.test(x))).toBe(false);
  await feld.fill('Lampe');
  await expect.poll(namen).toEqual(expect.arrayContaining(['Küchenlicht', 'Leselampe', 'Stehlampe', 'Badlicht']));
  // „Ofen“: the stove, a thing of the photos; „Küche“: the room
  await feld.fill('Ofen');
  await expect.poll(namen).toContain('Kaminofen');
  await feld.fill('Küche');
  await expect(page.locator('#blatt [data-treffer-art="raum"]').first()).toHaveAttribute('data-treffer-name', 'Küche');
  await feld.fill('Fernsehturm');
  await expect(page.locator('#blatt [data-treffer] p')).toHaveText('Nichts gefunden für „Fernsehturm“.');
  await page.screenshot({ path: info.outputPath('suche-nichts.png') });
  // a hit on another floor: that floor, its sheet; a lamp found is not switched
  await feld.fill('Badlicht');
  const an = (await geraet(page, 'light.bad')).an;
  await page.locator('#blatt [data-treffer-name="Badlicht"]').click();
  await expect(blatt(page)).toHaveAttribute('data-art', 'geraet');
  await expect(blatt(page).locator('h2')).toHaveText('Badlicht');
  expect(await karte(page, 'etage')).toBe('1_og');
  await expect(page.locator('button[data-etage="1_og"]')).toHaveAttribute('aria-pressed', 'true');
  expect(ereignisse('gefunden').at(-1)).toMatchObject({ art: 'geraet', id: 'light.bad', etage: '1_og', suche: 'Badlicht' });
  expect((await geraet(page, 'light.bad')).an).toBe(an);
  await page.screenshot({ path: info.outputPath('suche-treffer.png') });
  // the Soundbar found: moved a metre to the right with „Verschieben“, saved under its id, in the walk too
  await page.locator('#suche').click();
  await page.locator('#blatt [data-suche]').fill('Soundbar');
  await page.locator('#blatt [data-treffer-name="Soundbar"]').first().click();
  await expect(blatt(page).locator('h2')).toHaveText('Soundbar');
  expect(await karte(page, 'etage')).toBe('erdgeschoss');
  s = await sicht();
  const id = (await karte(page, 'wahl')).id, vorher = s.geraete.find((d) => d.id === id);
  const wo = await page.evaluate((i) => window.rundgangKarte.symbol(i), id);
  const mPx = (await page.evaluate(() => window.rundgangKarte.aufSchirm([0, 0]))).mPx;
  await blatt(page).locator('[data-verschieben]').click();
  await ziehe(page, wo, { x: wo.x + mPx, y: wo.y });
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect.poll(async () => (await sicht()).geraete.find((d) => d.id === id).vonHand).toBe(true);
  const nachher = (await sicht()).geraete.find((d) => d.id === id);
  expect(nachher.ohnePlatz).toBe(false);
  expect(nachher.x).toBeCloseTo(vorher.x + 1, 1);
  expect((await geraet(page, id)).x).toBeCloseTo(vorher.x + 1, 1);
  // „Zurücksetzen“: back without a place
  await blatt(page).locator('[data-zuruecksetzen]').click();
  await expect(satz(page)).toHaveText('Zurückgesetzt', { timeout: 10_000 });
  await expect.poll(async () => (await sicht()).geraete.find((d) => d.id === id).ohnePlatz).toBe(true);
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
  await gemalt(page);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('bad-spots-fluter.png') });
  // the map: the spots as rings, the sensor as a dot, the devices' symbols at their things, none on another
  await admin(page);
  await etage(page, '1 OG');
  const symbole = () => page.evaluate(() => window.rundgangKarte.symbole);
  await expect.poll(async () => (await symbole()).map((x) => x.id)).toEqual(expect.arrayContaining(['light.badspots', 'light.fluter', 'switch.spiegelleuchte', 'binary_sensor.bad_bewegung']));
  const s = await symbole();
  for (const [i, a] of s.entries()) for (const b of s.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2 * a.r);
  const spots = (await page.evaluate(() => window.rundgangKarte.geraete)).find((d) => d.id === 'light.badspots');
  expect(spots).toMatchObject({ amDing: true, ziehbar: false, x: 2.3, y: 4.6 });
  await page.screenshot({ path: info.outputPath('bad-karte.png') });
});

test('ablauf:A-56 a blind with no place stands over its room\'s window, shut or open as it is; switched it opens; a tap in the walk says it is worked on the map', async ({ page }, info) => {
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('kueche-jalousie-zu.png') });
  // a Homes that says its tap only opens the sheet (`tippen: blatt`): tapped in the walk it says its state and where it is worked
  expect((await page.evaluate(() => window.rundgangDinge.zustand('cover.kuechenjalousie'))).tippen).toBe('blatt');
  const wo = await page.evaluate(() => window.rundgangDinge.bildschirm('cover.kuechenjalousie'));
  await page.mouse.click(wo.x, wo.y);
  await expect(page.locator('#hinweis')).toContainText('auf der Karte lässt es sich bedienen');
  expect((await rollo()).an).toBe(false);
  await page.evaluate(() => window.rundgangDinge.schalten('cover.kuechenjalousie'));
  await expect.poll(async () => (await rollo()).an).toBe(true);
  r = await rollo();
  expect(r.behang).toBeCloseTo(0.1, 2); // drawn up into its box
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('kueche-jalousie-offen.png') });
  const liste = await page.evaluate(() => window.rundgangDinge.geraeteListe);
  expect(liste.find((d) => d.id === 'cover.kuechenjalousie')).toMatchObject({ ohnePlatz: false, fenster: true });
});

// ---- walking (owner 2026-12-20: „Zum Steuern: lass uns einen Joystick bitte permanent einblenden.“) ----
test('ablauf:A-57 in the walk the joystick is always there; dragging its knob walks, letting go stops, a drag elsewhere only looks', async ({ page }, info) => {
  await geladen(page);
  await expect(page.locator('#stick')).toBeHidden(); // the map has none
  await page.evaluate(() => window.rundgang.drinnen());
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
  await gemalt(page);
  const wo = () => page.evaluate(() => ({ ...window.rundgang.position, blick: window.rundgang.blick }));
  const vorher = await wo();
  // the knob pushed up (forward) with the mouse, as a finger would: the view walks forward (+y at blick 0)
  const mx = r.x + r.width / 2, my = r.y + r.height / 2;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  await page.mouse.move(mx, my - 40, { steps: 4 });
  await page.waitForFunction((y) => window.rundgang.position.y > y + 0.2, vorher.y, { timeout: 15_000 });
  const unterwegs = await wo();
  expect(unterwegs.y - vorher.y).toBeGreaterThan(0.2);
  expect(Math.abs(unterwegs.x - vorher.x)).toBeLessThan(0.1);
  expect(await page.locator('#stick i').evaluate((e) => getComputedStyle(e).transform)).not.toBe('none');
  await page.mouse.up();
  await gemalt(page);
  const los = await wo();
  await gemalt(page, 10);
  const danach = await wo();
  expect(Math.hypot(danach.x - los.x, danach.y - los.y)).toBeLessThan(0.01); // let go: it stops
  await expect.poll(() => page.locator('#stick i').evaluate((e) => getComputedStyle(e).transform)).toMatch(/none|matrix\(1, 0, 0, 1, 0, 0\)/);
  // a drag on the rest of the screen turns the view, and walks not a step
  await page.mouse.move(vp.width * 0.7, vp.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(vp.width * 0.7 + 100, vp.height * 0.5, { steps: 5 });
  await gemalt(page);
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
  await expect(page.locator('#frage[data-geholt]')).toHaveCount(1, { timeout: 10_000 }); // the new-map card settled, the map framed above it
};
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
test('ablauf:A-58 the map zooms with two fingers and the wheel, pans; the floor\'s chip again shows it whole; labels keep their size; „Verschieben“ works zoomed', async ({ page }, info) => {
  await admin(page);
  await expect.poll(() => page.evaluate(() => window.rundgangKarte.symbol('light.stehlampe'))).toBeTruthy();
  const lampe = await page.evaluate(() => window.rundgangKarte.symbol('light.stehlampe')), mx = lampe.x, my = lampe.y - 30;
  const vorher = await karte(page, 'zoom');
  expect(vorher.z).toBe(1);
  const hoehe = async () => Math.max(...(await karte(page, 'etiketten')).map((e) => e.y1 - e.y0));
  const h0 = await hoehe();
  // pinch: the fingers 80 px apart, then 240: three times as big
  await zweiFinger(page, [[mx - 40, my], [mx + 40, my]], [[mx - 120, my], [mx + 120, my]]);
  await expect.poll(async () => (await karte(page, 'zoom')).z).toBeGreaterThan(2.5);
  expect(ereignisse('karte').at(-1)).toMatchObject({ etage: 'erdgeschoss' });
  expect(Math.abs((await hoehe()) - h0)).toBeLessThanOrEqual(2); // the names stay as big as they were
  expect(await blatt(page).isHidden()).toBe(true); // a pinch is no tap
  await page.screenshot({ path: info.outputPath('zoom-gekniffen.png') });
  // two fingers moved together: the picture follows
  const gross = await karte(page, 'zoom');
  await zweiFinger(page, [[mx - 60, my], [mx + 60, my]], [[mx - 60, my + 80], [mx + 60, my + 80]]);
  expect((await karte(page, 'zoom')).ty - gross.ty).toBeGreaterThan(40);
  // the floor's own chip: the whole floor again
  await etage(page, 'Erdgeschoss');
  await expect.poll(() => karte(page, 'zoom')).toEqual({ z: 1, tx: 0, ty: 0 });
  // the mouse's wheel zooms round the pointer: the sofa stays under it
  const sofa0 = await page.evaluate(() => window.rundgangKarte.ding('Ecksofa'));
  const m0 = await page.evaluate(([x, y]) => window.rundgangKarte.aufSchirm([x, y]), [sofa0.m.x, sofa0.m.y]);
  await page.mouse.move(m0.x, m0.y);
  await page.mouse.wheel(0, -1200);
  await expect.poll(async () => (await karte(page, 'zoom')).z).toBeGreaterThan(1.5);
  const m1 = await page.evaluate(([x, y]) => window.rundgangKarte.aufSchirm([x, y]), [sofa0.m.x, sofa0.m.y]);
  expect(Math.hypot(m1.x - m0.x, m1.y - m0.y)).toBeLessThan(6);
  expect(m1.mPx).toBeGreaterThan(m0.mPx * 1.5);
  // zoomed, the sofa moved half a metre lands half a metre on
  await tippeDing(page, 'Ecksofa');
  await blatt(page).locator('[data-verschieben]').click();
  const s = await page.evaluate(() => window.rundgangKarte.ding('Ecksofa')), mPx = (await page.evaluate(() => window.rundgangKarte.aufSchirm([0, 0]))).mPx;
  await ziehe(page, s, { x: s.x + mPx * 0.5, y: s.y });
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  const b = (await page.evaluate(() => window.rundgangDinge.liste)).find((m) => m.name === 'Ecksofa');
  expect(b.x - sofa0.m.x).toBeCloseTo(0.5, 1);
  await page.screenshot({ path: info.outputPath('zoom-verschoben.png') });
  await blatt(page).locator('[data-zuruecksetzen]').click();
  await expect(satz(page)).toHaveText('Zurückgesetzt', { timeout: 10_000 });
});

// owner 2026-12-22: „Ich möchte an einem Ort alles machen können. Die Karte im Zentrum.“
test('ablauf:A-59 a lamp\'s tap switches at once and opens its sheet; a blind, a lock, an oven and a sensor only open theirs; empty ground closes it; the map keeps it in sight', async ({ page }, info) => {
  await geladen(page);
  expect(await page.evaluate(() => document.body.dataset.ansicht)).toBe('karte');
  await expect(page.locator('#drinnen')).toBeHidden();
  const ganz = await karte(page, 'flaeche');
  // the Stehlampe is off; a tap on its symbol: its sheet, „schaltet …“, then Homes' sentence, and it is on
  expect((await page.evaluate(() => window.rundgangDinge.zustand('light.stehlampe'))).an).toBe(false);
  await tippeSymbol(page, 'light.stehlampe');
  await expect(blatt(page)).toBeVisible();
  await expect(blatt(page).locator('h2')).toHaveText('Stehlampe');
  await expect(satz(page)).toHaveText('Stehlampe: schaltet …', { timeout: 2000 }).catch(() => {}); // may be over already
  await expect(satz(page)).toHaveText('Stehlampe: an', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fertig');
  expect(ereignisse('tippen').at(-1)).toMatchObject({ was: 'geraet', id: 'light.stehlampe', schaltet: true, etage: 'erdgeschoss' });
  await expect.poll(async () => (await geraet(page, 'light.stehlampe')).an).toBe(true);
  await expect(blatt(page).locator('[data-schalten]')).toHaveAttribute('aria-checked', 'true');
  // the map shrank above the sheet and the lamp is in it
  const klein = await karte(page, 'flaeche');
  expect(klein.unten).toBeLessThan(ganz.unten - 100);
  const wo = await page.evaluate(() => window.rundgangKarte.symbol('light.stehlampe'));
  expect(wo.y).toBeGreaterThan(klein.oben); expect(wo.y).toBeLessThan(klein.unten);
  await page.screenshot({ path: info.outputPath('lampe-blatt.png') });
  // the sheet's switch: off again
  await blatt(page).locator('[data-schalten]').click();
  await expect(satz(page)).toHaveText('Stehlampe: aus', { timeout: 10_000 });
  // a blind, a lock, an oven: their tap only opens the sheet, nothing is switched
  for (const [id, name] of [['cover.wohnzimmer', 'Rollo'], ['lock.haustuer', 'Haustür'], ['switch.backofen', 'Backofen']]) {
    const vorher = JSON.stringify(await geraet(page, id));
    await tippeSymbol(page, id);
    await expect(blatt(page).locator('h2')).toHaveText(name);
    expect(ereignisse('tippen').at(-1)).toMatchObject({ id, schaltet: false });
    await page.waitForTimeout(400);
    expect(JSON.stringify(await geraet(page, id))).toBe(vorher);
  }
  await expect(blatt(page).locator('[data-unter]')).toContainText('aus');
  await expect(blatt(page).locator('[data-schalten]')).toHaveCount(1); // the oven: its switch, in the sheet only
  // a sensor: its value
  await etage(page, '1 OG');
  await tippeSymbol(page, 'binary_sensor.bad_bewegung');
  await expect(blatt(page).locator('[data-unter]')).toContainText('Bewegung');
  await expect(blatt(page).locator('[data-werte]')).toContainText('18,5 °C'); // the reading it shows (its `anzeige`)
  await expect(blatt(page).locator('[data-schalten]')).toHaveCount(0);
  // empty ground closes it
  const leer = await karte(page, 'leer');
  await page.mouse.click(leer.x, leer.y);
  await expect(blatt(page)).toBeHidden();
  expect(ereignisse('zu').length).toBeGreaterThan(0);
  // a lamp Homes cannot reach: no answer in ten seconds is said, the sheet stays
  await etage(page, 'Erdgeschoss');
  await page.route('**/schalten', () => {}); // never answers
  await tippeSymbol(page, 'light.leselampe');
  await expect(satz(page)).toHaveText('Keine Antwort – versuch es gleich noch einmal.', { timeout: 15_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fehler');
  await page.unroute('**/schalten');
  fehler = fehler.filter((f) => !/Failed to load resource/.test(f));
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
});

// owner 2026-12-21: „Und wenn wir Karten übereinander legen, sieht man das nur beim Editieren statt immer.“
test('ablauf:A-60 Robert\'s map is a layer of the map for everyone, kept on this device', async ({ page }, info) => {
  await geladen(page);
  await ebenen(page);
  const ebene = () => page.locator('#blatt [data-ebene="karte"]');
  await expect(ebene()).toHaveAttribute('aria-checked', 'false');
  const farbe = () => page.evaluate(() => window.rundgangKarte.farbeBei([4.0, 2.0]));
  if ((await ebene().getAttribute('aria-checked')) === 'true') await ebene().click(); // on since it was laid on this browser
  await expect(ebene()).toHaveAttribute('aria-checked', 'false');
  const ohne = await farbe();
  await ebene().click();
  await expect(ebene()).toHaveAttribute('aria-checked', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'karte', an: true, da: true });
  await page.screenshot({ path: info.outputPath('roberts-karte.png') });
  // the next time: still on
  await page.reload();
  await geladen(page);
  await ebenen(page);
  await expect(ebene()).toHaveAttribute('aria-checked', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  await ebene().click();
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
      await gemalt(page);
      const s = await page.evaluate(() => window.rundgang.durchscheinen());
      expect(s.anteil, `${p.etage} ${p.x},${p.y} ${blick}`).toBeLessThan(0.002);
    }
  }
  // right under a spot of the Bad: a ring of a few centimetres, no disc
  await setze(page, { etage: '1_og', x: 2.3, y: 5.4, blick: 0, neigung: 1.5 });
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('spot-ueber-mir.png') });
  const gross = await page.evaluate(() => window.rundgangDinge.geraete.find((g) => g.id === 'light.badspots'));
  expect(gross).toMatchObject({ form: 'spot' });
});

// owner 2026-12-21: „Wäre cool, wenn man Roberts WLAN-Abdeckung auch beim Haus begehen sieht.“
test('ablauf:A-62 Robert\'s Wi-Fi is a layer: three colours on the map, their legend only while on, the day measured; a soft tint in 3D', async ({ page }, info) => {
  await geladen(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.wlanIrgendwo)).toBe(true);
  expect(ereignisse('geraete').at(-1).wlan).toEqual(['erdgeschoss']);
  await ebenen(page);
  const knopf = () => page.locator('#blatt [data-ebene="wlan"]');
  await expect(knopf()).toBeVisible();
  await expect(page.locator('#blatt [data-legende]')).toHaveCount(0); // off: no legend
  const farbe = () => page.evaluate(() => window.rundgangKarte.farbeBei([3.0, 2.0]));
  const ohne = await farbe();
  await knopf().click();
  await expect(knopf()).toHaveAttribute('aria-checked', 'true');
  await expect.poll(farbe).not.toEqual(ohne);
  await expect(page.locator('#blatt [data-legende]')).toContainText('WLAN, von Robert gemessen am 19.12.');
  await expect(page.locator('#blatt [data-legende] li')).toHaveText(['gut', 'mittel', 'schwach']);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'wlan', an: true, da: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('karte-wlan.png') });
  // the 1 OG has no measurement: said in a sentence, nothing drawn
  await etage(page, '1 OG');
  await ebenen(page);
  await expect(page.locator('#blatt [data-legende] ul')).toHaveCount(0);
  await expect(page.locator('#blatt [data-legende]')).toContainText('kein WLAN gemessen');
  // in the walk: the same layer, the floor tinted
  expect(await page.evaluate(() => window.rundgangDinge.wlanSichtbar)).toBeTruthy();
  await setze(page, { etage: 'erdgeschoss', x: 3.0, y: 2.0, blick: 0, neigung: -0.6 });
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('3d-wlan.png') });
  await aufDieKarte(page);
  await ebenen(page);
  await page.locator('#blatt [data-ebene="wlan"]').click();
  await expect(page.locator('#blatt [data-ebene="wlan"]')).toHaveAttribute('aria-checked', 'false');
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
  await gemalt(page);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('treppe.png') });
  await setze(page, { etage: '1_og', x: 1.3, y: 5.0, blick: 120, neigung: -0.3 });
  await gemalt(page);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('dach-aussen.png') });
  await setze(page, { etage: '1_og', x: 2.4, y: 5.3, blick: 340, neigung: 0.45 });
  await gemalt(page);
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
  await gemalt(page);
  await page.screenshot({ path: info.outputPath('balkon-jalousie-zu.png') });
  // walk through the shut door to the balcony
  await setze(page, { etage: '1_og', x: 3.55, y: 6.6, blick: 0, neigung: 0 });
  await gemalt(page);
  await geheBis(page, () => window.rundgang.position.y > 7.6);
  expect(await page.evaluate(() => window.rundgang.raum)).toBe('balkon');
});

// owner 2026-12-21: „Die Karte von Robert kann ich nicht manuell ausrichten … das würde ich hier aber erwarten.“
test('ablauf:A-67 an admin lays Robert\'s map by hand: one finger drags, two turn; on release it snaps when clearly better and near; touched again it is back where the hand put it; a good pose stays; a failed and a kept „Fertig“', async ({ page }, info) => {
  const fs = require('fs');
  await admin(page);
  await ebenen(page);
  const hand = () => karte(page, 'hand');
  await page.locator('#blatt [data-ausrichten]').click();
  await expect.poll(hand, { timeout: 10_000 }).toBeTruthy();
  // only „Fertig“, „Abbrechen“, „Spiegeln“; the floors, the search and the layers wait
  await expect(blatt(page).locator('button')).toHaveText(['Fertig', 'Abbrechen', 'Spiegeln']);
  const h0 = await hand();
  expect(h0.treffer).toBeGreaterThan(0.85);
  expect(ereignisse('hand').at(-1)).toMatchObject({ an: true, art: 'karte', gelegt: true, etage: 'erdgeschoss' });
  await page.screenshot({ path: info.outputPath('hand-start.png') });
  // a good pose touched and let go a hair on: the search finds nothing clearly better, it stays where the hand put it
  await ziehe(page, h0.mitte, { x: h0.mitte.x + 2, y: h0.mitte.y }, 2);
  await expect.poll(() => ereignisse('einrasten').length, { timeout: 30_000 }).toBe(1);
  expect(ereignisse('einrasten')[0]).toMatchObject({ ja: false, grund: 'nicht_besser' });
  await expect(satz(page)).toHaveText('Liegt, wie du sie hingelegt hast.');
  expect((await hand()).eingerastet).toBe(false);
  // dragged 1 m off and let go: „Sucht, wo sie genau passt …“, then it snaps back onto the walls
  const h1a = await hand();
  const mPx = (await page.evaluate(() => window.rundgangKarte.aufSchirm([0, 0]))).mPx;
  await ziehe(page, h1a.mitte, { x: h1a.mitte.x + mPx * 0.7, y: h1a.mitte.y + mPx * 0.5 });
  expect(ereignisse('hand_gelegt').at(-1)).toMatchObject({ wie: 'ziehen' });
  expect(ereignisse('hand_gelegt').at(-1).treffer).toBeLessThan(h0.treffer - 0.05);
  await expect(satz(page)).toHaveText('Eingerastet: Sie liegt auf den Wänden.', { timeout: 30_000 });
  const h1 = await hand();
  expect(h1.eingerastet).toBe(true);
  expect(h1.treffer).toBeGreaterThan(0.85);
  expect(Math.hypot(h1.pose.tx - h0.pose.tx, h1.pose.ty - h0.pose.ty)).toBeLessThan(0.15);
  expect(ereignisse('einrasten').at(-1)).toMatchObject({ ja: true });
  await page.screenshot({ path: info.outputPath('hand-eingerastet.png') });
  // touched again: back where the hand had put it, and this release does not snap
  const n = ereignisse('einrasten').length;
  await ziehe(page, h1.mitte, { x: h1.mitte.x + 1, y: h1.mitte.y }, 1);
  await expect(satz(page)).toHaveText('Liegt, wie du sie hingelegt hast.');
  const h2 = await hand();
  expect(h2.eingerastet).toBe(false);
  expect(h2.treffer).toBeLessThan(h0.treffer - 0.05);
  expect(ereignisse('einrasten').slice(n).map((e) => e.grund)).toEqual(['zurueck']); // no search asked
  // two fingers turn it about them; its size stays (Robert's 5 cm a pixel)
  const c = h2.mitte;
  await zweiFinger(page, [[c.x - 60, c.y], [c.x + 60, c.y]], [[c.x - 56, c.y - 21], [c.x + 56, c.y + 21]]);
  const h3 = await hand();
  expect(Math.abs(h3.pose.w - h2.pose.w)).toBeGreaterThan(0.2);
  expect(h3.pose.s).toBeCloseTo(h2.pose.s, 6);
  await expect(satz(page)).not.toHaveText('Sucht, wo sie genau passt …', { timeout: 30_000 });
  // „Spiegeln“ turns it over about its middle
  const vor = await hand();
  await blatt(page).locator('[data-spiegeln]').click();
  const gespiegelt = await hand();
  expect(gespiegelt.pose.spiegel).toBe(!vor.pose.spiegel);
  await expect(satz(page)).not.toHaveText('Sucht, wo sie genau passt …', { timeout: 30_000 });
  await blatt(page).locator('[data-spiegeln]').click();
  await expect(satz(page)).not.toHaveText('Sucht, wo sie genau passt …', { timeout: 30_000 });
  // a save that fails says it in words and keeps the pose
  const h5 = await hand();
  await page.route('**/ausrichten/erdgeschoss', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern. Versuch es gleich noch einmal.' }) })
    : route.continue());
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Das ließ sich nicht speichern. Versuch es gleich noch einmal.', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fehler');
  expect((await hand()).pose).toEqual(h5.pose);
  await page.unroute('**/ausrichten/erdgeschoss');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f));
  // kept: the server's sentence, the mode ends, the map lies as laid (three tie points in roboterkarte.json)
  const datei = process.env.RUNDGANG_E2E_ROBOTERKARTE;
  try {
    await blatt(page).locator('[data-fertig]').click();
    await expect(blatt(page).locator('[data-unter]')).toHaveText('Übernommen: Roberts Karte liegt jetzt so auf dem Geschoss.', { timeout: 10_000 });
    expect(await hand()).toBeNull();
    expect(ereignisse('uebernommen').at(-1)).toMatchObject({ gut: true });
    const rk = JSON.parse(fs.readFileSync(datei, 'utf8')).erdgeschoss;
    expect(rk.passpunkte).toHaveLength(3);
    expect(rk.hinweis).toMatch(/^von Hand ausgerichtet/);
    const a = h5.affin, p = rk.passpunkte[1];
    expect(Math.hypot(a[0] * p.px[0] + a[1] * p.px[1] + a[2] - p.m[0], a[3] * p.px[0] + a[4] * p.px[1] + a[5] - p.m[1])).toBeLessThan(0.01);
    await expect.poll(() => page.evaluate(() => window.rundgangDinge.ebenen.karte)).toBe(true); // there it lies, to see
    await page.screenshot({ path: info.outputPath('hand-gespeichert.png') });
  } finally {
    fs.rmSync(datei, { force: true }); // the demo's own lay again, for the other tests
    await page.evaluate(() => window.rundgangDinge.ebene('karte', false));
  }
});

// owner 2026-12-22: „Ich richte es aus und es bleibt falsch“: saved, but where no furniture followed the map (his Keller)
// the page kept drawing the old lay until it was loaded again
test('ablauf:A-67 a map laid anew shows at once, also where nothing else of the floor changed; a long sheet scrolls below the head', async ({ page }) => {
  await admin(page);
  const alt = await page.evaluate(() => window.rundgangDinge.robertsKarte.erdgeschoss.px_zu_m);
  const neu = alt.map((x, i) => (i === 2 ? x + 1 : x));
  await page.route('**/geraete.json', async (route) => { // the same floor, only Robert's map lies one metre on
    const r = await route.fetch(), j = await r.json();
    for (const e of j.etagen) if (e.roberts_karte) e.roberts_karte.px_zu_m = e.id === 'erdgeschoss' ? neu : e.roberts_karte.px_zu_m;
    await route.fulfill({ response: r, json: j });
  });
  await page.evaluate(() => window.rundgangDinge.holen());
  expect(await page.evaluate(() => window.rundgangDinge.robertsKarte.erdgeschoss.px_zu_m)).toEqual(neu);
  await ebenen(page);
  const oben = await page.evaluate(() => {
    const d = document.querySelector('#blatt'), k = document.querySelector('#kopf');
    d.scrollTop = d.scrollHeight;
    return { blatt: d.getBoundingClientRect().top, kopf: k.getBoundingClientRect().bottom, unten: d.getBoundingClientRect().bottom, hoch: innerHeight };
  });
  expect(oben.blatt).toBeGreaterThanOrEqual(oben.kopf);
  expect(oben.unten).toBeLessThanOrEqual(oben.hoch + 1);
  await page.unroute('**/geraete.json');
});

// owner 2026-12-21, on „Möbel stellen“: „Die Deckenspots kann ich nicht verschieben“; „Der Schrank … sollte von mir in
// der Größe veränderbar sein“; the TV many times over in HA; a stereo pair on one device
test('ablauf:A-68 every thing of the plan moves (a spot of four), a cupboard is sized and made taller in its sheet; one TV of three entries; a stereo pair is one device, each speaker on its own', async ({ page }, info) => {
  await admin(page);
  await etage(page, '1 OG');
  // zoomed in on the Bad, so a spot is big enough for a finger
  const bad = await page.evaluate(() => window.rundgangKarte.aufSchirm([1.6, 5.5]));
  await page.mouse.move(bad.x, bad.y);
  const mPx = async () => (await page.evaluate(() => window.rundgangKarte.aufSchirm([0, 0]))).mPx;
  const vorZoom = await mPx();
  await page.mouse.wheel(0, -350); // about 1.7 times
  await expect.poll(mPx).toBeGreaterThan(vorZoom * 1.5);
  const wo = (k) => page.evaluate((n) => window.rundgangKarte.ding(n), k);
  // the third of four „Deckenspot“: tapped (its lamp's sheet), „Verschieben“, 40 cm on, „Fertig“: saved under its count
  const s0 = await wo('Deckenspot#3'), andere0 = await wo('Deckenspot#2');
  expect(s0.m.ziehbar).toBe(true);
  await page.mouse.click(s0.x, s0.y);
  await expect(blatt(page).locator('[data-verschieben]')).toBeVisible();
  await expect(satz(page)).not.toHaveAttribute('data-art', 'laeuft', { timeout: 10_000 }); // the lamp the tap switched answered first
  await blatt(page).locator('[data-verschieben]').click();
  const s1 = await wo('Deckenspot#3');
  await ziehe(page, s1, { x: s1.x - 0.4 * (await mPx()), y: s1.y }, 6);
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Deckenspot#3' });
  await expect.poll(async () => (await wo('Deckenspot#3')).m.x, { timeout: 5000 }).toBeCloseTo(s0.m.x - 0.4, 1);
  expect((await wo('Deckenspot#2')).m.x).toBeCloseTo(andere0.m.x, 2);
  await page.screenshot({ path: info.outputPath('spot-verschoben.png') });
  // the Waschtisch: „+“ of the width twice makes it 10 cm wider about its middle, „+“ of the height 5 cm taller; kept by the server
  await page.keyboard.press('Escape'); // the lamp's sheet closed: the whole Bad to tap in
  await expect(blatt(page)).toBeHidden();
  const w0 = await wo('Waschtisch');
  await tippeDing(page, 'Waschtisch');
  await expect(blatt(page).locator('h2')).toHaveText('Waschtisch');
  await expect(blatt(page).locator('.masse')).toContainText('Höhe 0,85 m');
  for (let i = 0; i < 2; i++) {
    await blatt(page).locator('[data-mass="b+"]').click();
    await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  }
  await expect.poll(async () => (await wo('Waschtisch')).m.b, { timeout: 5000 }).toBeCloseTo(w0.m.b + 0.1, 2);
  expect((await wo('Waschtisch')).m.t).toBeCloseTo(w0.m.t, 2);
  expect((await wo('Waschtisch')).m.x).toBeCloseTo(w0.m.x, 2);
  await blatt(page).locator('[data-mass="h+"]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect(blatt(page).locator('.masse')).toContainText('Höhe 0,90 m'); // still its sheet after the save
  expect(ereignisse('stellen').at(-1)).toMatchObject({ ding: 'Waschtisch', h: 0.9 });
  await page.screenshot({ path: info.outputPath('waschtisch-groesser.png') });
  // a save that fails says so and keeps nothing
  await page.route('**/platz', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ satz: 'Der Platz ließ sich nicht speichern.' }) }));
  await blatt(page).locator('[data-mass="h+"]').click();
  await expect(satz(page)).toHaveText('Der Platz ließ sich nicht speichern.', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fehler');
  await page.unroute('**/platz');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 503/.test(f));
  expect((await wo('Waschtisch')).m.h).toBeCloseTo(0.9, 2);
  // the stereo pair: two pieces, one device; each moved on its own
  await page.keyboard.press('Escape');
  await expect(blatt(page)).toBeHidden();
  await expect.poll(async () => !!(await wo('Lautsprecher links')) && !!(await wo('Lautsprecher rechts'))).toBe(true);
  const l0 = await wo('Lautsprecher links'), r0 = await wo('Lautsprecher rechts');
  expect(l0.m.ziehbar && r0.m.ziehbar).toBe(true);
  await page.mouse.click(r0.x, r0.y);
  await expect(blatt(page).locator('h2')).toHaveText('Badlautsprecher');
  // the tap switched the pair: its answer first, so it cannot land on the save's sentence
  await expect(satz(page)).toHaveAttribute('data-art', 'fertig', { timeout: 10_000 });
  await expect(satz(page)).toHaveText(/^Badlautsprecher: /);
  await blatt(page).locator('[data-verschieben]').click();
  const r1 = await wo('Lautsprecher rechts');
  await ziehe(page, r1, { x: r1.x + 0.3 * (await mPx()), y: r1.y }, 5);
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Gespeichert', { timeout: 10_000 });
  await expect.poll(async () => (await wo('Lautsprecher rechts')).m.x, { timeout: 5000 }).toBeCloseTo(r0.m.x + 0.3, 1);
  expect((await wo('Lautsprecher links')).m.x).toBeCloseTo(l0.m.x, 2);
  // back: every placed thing reset, for the other tests
  for (const k of ['Deckenspot#3', 'Waschtisch', 'Lautsprecher rechts']) {
    await page.evaluate((n) => fetch('platz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etage: '1_og', raum: 'bad', ding: n, zuruecksetzen: true }) }), k);
  }
  // in 3D both speakers are the device: a tap on either switches media_player.bad_paar
  await page.evaluate(() => window.rundgangDinge.holen());
  expect(await page.evaluate(() => window.rundgangDinge.teileVon('media_player.bad_paar'))).toBe(2);
  // the TV: three entries of HA, one symbol; the soundbar's two entries one too
  await etage(page, 'Erdgeschoss');
  await expect.poll(() => karte(page, 'etage')).toBe('erdgeschoss');
  const syms = (await karte(page, 'symbole')).map((q) => q.id);
  expect(syms.filter((id) => /media_player\.(tv|tv_2|wohnzimmer_tv)$/.test(id))).toEqual(['media_player.tv']);
  expect(syms.filter((id) => /soundbar/.test(id))).toEqual(['media_player.soundbar']);
  const g = ereignisse('geraete_gruppen').find((x) => x.etage === 'erdgeschoss');
  expect(g.gruppen).toEqual(expect.arrayContaining([{ id: 'media_player.tv', mit: expect.arrayContaining(['media_player.tv_2', 'media_player.wohnzimmer_tv']) },
    { id: 'media_player.soundbar', mit: ['media_player.soundbar_2'] }]));
  await page.screenshot({ path: info.outputPath('ein-fernseher.png') });
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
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

test('ablauf:A-69 an admin uploads the floor\'s plan picture in the layers\' sheet, lays it by hand over the plan, keeps it; a failed save says so; everyone has it as a layer; deleted it is gone', async ({ page }, info) => {
  await admin(page);
  await ebenen(page);
  const hand = () => karte(page, 'hand');
  await expect(page.locator('#blatt [data-grundriss-legen]')).toHaveCount(0);
  await expect(page.locator('#blatt [data-grundriss-hoch]')).toHaveText('Grundriss hochladen');
  // a file that is no picture: the server's sentence, nothing kept
  await page.locator('#blatt [data-grundriss-datei]').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 kein Bild') });
  await expect(satz(page)).toContainText('kein Bild', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fehler');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 415/.test(f));
  // a plan picture: kept, and laid at once over the whole floor, by hand
  const png = await bildMachen(page, 1600, 1200, 'image/png');
  await page.locator('#blatt [data-grundriss-datei]').setInputFiles({ name: 'grundriss.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(hand, { timeout: 15_000 }).toBeTruthy();
  expect(ereignisse('grundriss').at(-1)).toMatchObject({ gut: true, etage: 'erdgeschoss' });
  const h0 = await hand();
  expect(h0.art).toBe('grundriss');
  await expect(blatt(page).locator('button')).toHaveText(['Fertig', 'Abbrechen', 'Spiegeln']);
  await expect(satz(page)).toContainText('Leg ihn jetzt auf den Plan.');
  await page.screenshot({ path: info.outputPath('grundriss-legen.png') });
  // dragged (no search: a plan picture never snaps), and sized with two fingers
  await ziehe(page, h0.mitte, { x: h0.mitte.x + 30, y: h0.mitte.y - 20 }, 5);
  const h1 = await hand();
  expect(Math.hypot(h1.pose.tx - h0.pose.tx, h1.pose.ty - h0.pose.ty)).toBeGreaterThan(0.2);
  expect(ereignisse('hand_gelegt').at(-1)).toMatchObject({ art: 'grundriss', treffer: null });
  expect(ereignisse('einrasten')).toHaveLength(0);
  const c = h1.mitte;
  await zweiFinger(page, [[c.x - 40, c.y], [c.x + 40, c.y]], [[c.x - 60, c.y], [c.x + 60, c.y]]);
  const vor = await hand();
  expect(vor.pose.s / h1.pose.s).toBeGreaterThan(1.2);
  // a save that fails keeps the pose, says why
  await page.route('**/grundriss/erdgeschoss/lage', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern.' }) }));
  await blatt(page).locator('[data-fertig]').click();
  await expect(satz(page)).toHaveText('Das ließ sich nicht speichern.', { timeout: 10_000 });
  expect((await hand()).pose).toEqual(vor.pose);
  await page.unroute('**/grundriss/erdgeschoss/lage');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f));
  await blatt(page).locator('[data-fertig]').click();
  await expect(blatt(page).locator('[data-unter]')).toHaveText('Der Grundriss liegt jetzt so.', { timeout: 10_000 });
  expect(await hand()).toBeNull();
  expect(ereignisse('grundriss_gelegt').at(-1)).toMatchObject({ gut: true });
  const g = await page.evaluate(() => window.rundgangDinge.grundrissBild.erdgeschoss);
  expect(g.px_zu_m).toHaveLength(6);
  expect(Math.hypot(g.px_zu_m[0], g.px_zu_m[3])).toBeCloseTo(vor.pose.s, 5);
  await page.screenshot({ path: info.outputPath('grundriss-gelegt.png') });
  // a family member: the layer, nothing to change
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.reload();
  await geladen(page);
  await ebenen(page);
  const ebene = () => page.locator('#blatt [data-ebene="grundriss"]');
  await expect(ebene()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#blatt [data-grundriss-hoch], #blatt [data-grundriss-weg]')).toHaveCount(0);
  const farbe = () => page.evaluate(() => window.rundgangKarte.farbeBei([1.8, 1.8]));
  if ((await ebene().getAttribute('aria-checked')) === 'true') await ebene().click(); // on since it was laid on this browser
  await expect(ebene()).toHaveAttribute('aria-checked', 'false');
  const ohne = await farbe();
  await ebene().click();
  await expect(ebene()).toHaveAttribute('aria-checked', 'true');
  await expect.poll(farbe, { timeout: 5000 }).not.toEqual(ohne);
  await page.screenshot({ path: info.outputPath('grundriss-ebene.png') });
  expect(await page.evaluate(async () => (await fetch('grundriss/erdgeschoss', { method: 'DELETE' })).status)).toBe(403);
  fehler = fehler.filter((f) => !/Failed to load resource: .* 403/.test(f));
  // the admin deletes it (asked first)
  await admin(page);
  await ebenen(page);
  page.once('dialog', (d) => d.accept());
  await page.locator('#blatt [data-grundriss-weg]').click();
  await expect(satz(page)).toHaveText('Grundriss gelöscht.', { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.grundrissBild.erdgeschoss)).toBeNull();
  await expect(page.locator('#blatt [data-grundriss-legen]')).toHaveCount(0);
  await page.evaluate(() => window.rundgangDinge.ebene('grundriss', false));
});

test('ablauf:A-70 a room\'s sheet: its devices, „Hineingehen“, its photos; an admin names it, gives it its area, adds a photo and deletes it, and gives his word on what the models saw', async ({ page }, info) => {
  // a family member: the devices as rows, a photo to look at, nothing to change
  await geladen(page);
  await tippeRaum(page, 'wohnzimmer');
  await expect(blatt(page)).toHaveAttribute('data-art', 'raum');
  await expect(blatt(page).locator('h2')).toHaveText('Wohnzimmer');
  await expect(blatt(page).locator('[data-unter]')).toContainText(' an');
  await expect(blatt(page).locator('[data-geraet="light.stehlampe"]')).toBeVisible();
  await expect(blatt(page).locator('[data-hineingehen]')).toBeVisible();
  await expect(blatt(page).locator('[data-foto]')).toHaveCount(1);
  await expect(blatt(page).locator('[data-foto-weg], [data-foto-datei], [data-erkennen], [data-raum-name]')).toHaveCount(0);
  // a row switches what a tap switches, in place; a blind's row opens its sheet
  const an = (await geraet(page, 'light.leselampe')).an;
  await blatt(page).locator('[data-geraet="light.leselampe"]').click();
  await expect.poll(async () => (await geraet(page, 'light.leselampe')).an).toBe(!an);
  await expect(blatt(page)).toHaveAttribute('data-art', 'raum');
  await blatt(page).locator('[data-geraet="cover.wohnzimmer"]').click();
  await expect(blatt(page)).toHaveAttribute('data-art', 'geraet');
  await expect(blatt(page).locator('h2')).toHaveText('Rollo');
  // the same room again, then again: the second tap closes it
  await tippeRaum(page, 'küche');
  await expect(blatt(page).locator('h2')).toHaveText('Küche');
  await tippeRaum(page, 'küche');
  await expect(blatt(page)).toBeHidden();
  // an admin
  await admin(page);
  await tippeRaum(page, 'wohnzimmer');
  const feld = page.locator('#blatt [data-raum-mehr]');
  await expect(blatt(page).locator('h2')).toHaveText('Wohnzimmer');
  expect(ereignisse('raum').at(-1)).toMatchObject({ etage: 'erdgeschoss', raum: 'wohnzimmer', bereich: 'wohnzimmer', admin: true });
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
  await page.screenshot({ path: info.outputPath('raum-admin.png') });
  // the name it is shown by: seldom, so behind „Raum ändern“
  await expect(feld.locator('[data-raum-name]')).toBeHidden();
  await feld.locator('[data-raum-aendern]').click();
  await expect(feld.locator('[data-raum-aendern]')).toHaveAttribute('aria-expanded', 'true');
  await feld.locator('[data-raum-name]').fill('Gute Stube');
  await feld.locator('[data-raum-speichern]').click();
  await expect(feld.locator('[data-raum-satz]')).toHaveText('Gespeichert.', { timeout: 10_000 });
  await expect(blatt(page).locator('h2')).toHaveText('Gute Stube');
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
  await page.mouse.click((await karte(page, 'leer')).x, (await karte(page, 'leer')).y);
  await tippeRaum(page, 'wohnzimmer');
  await expect(feld.locator('[data-ding]')).toHaveCount(2, { timeout: 10_000 });
  await expect(feld).toContainText('Inkling 2 Mini: hat zu lange gebraucht.');
  await expect(feld.locator('[data-ding="Stehlampe"]')).toContainText('vermutet · Qwen 3.6');
  await expect(feld.locator('[data-frage="Stehlampe"]')).toContainText('Welches Gerät ist die Stehlampe?');
  await expect(feld.locator('[data-erkennen]')).toBeEnabled();
  await feld.locator('[data-ding="Ecksofa"] button', { hasText: 'Stimmt' }).first().click();
  await expect(feld.locator('[data-ding="Ecksofa"] .satz')).toHaveText('Gemerkt.');
  expect(ereignisse('erkennen_wort').at(-1)).toMatchObject({ tun: 'urteil', gut: true });
  await page.screenshot({ path: info.outputPath('raum-erkennen.png') });
  await page.unroute('**/erkennen');
  await page.unroute('**/erkennen/wort');
  // the photo deleted, the name taken back: the demo as it was
  page.once('dialog', (d) => d.accept());
  await feld.locator('[data-foto]:not([data-foto="20261219-120000-abcdef"]) [data-foto-weg]').click();
  await expect(feld.locator('[data-foto]')).toHaveCount(1, { timeout: 10_000 });
  expect(ereignisse('foto_weg').at(-1)).toMatchObject({ gut: true });
  await feld.locator('[data-raum-aendern]').click();
  await feld.locator('[data-raum-name]').fill('');
  await feld.locator('[data-raum-speichern]').click();
  await expect(feld.locator('[data-raum-satz]')).toHaveText('Gespeichert.', { timeout: 10_000 });
  await expect(blatt(page).locator('h2')).toHaveText('Wohnzimmer');
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
});

test('ablauf:A-70 Homes\' link ?raum= opens the room\'s sheet on its floor, for everyone; the old link too', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'michael', 'Remote-Groups': 'family,admins' });
  await page.goto('/?einrichten=raeume&raum=kueche');
  await geladen(page);
  await expect(blatt(page)).toHaveAttribute('data-art', 'raum', { timeout: 8000 });
  await expect(blatt(page).locator('h2')).toHaveText('Küche');
  await expect(blatt(page).locator('[data-raum-aendern]')).toBeVisible();
  expect(ereignisse('verlinkt').at(-1)).toMatchObject({ raum: 'kueche', gefunden: true });
  await page.setExtraHTTPHeaders({ 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' });
  await page.goto('/?raum=bad');
  await geladen(page);
  await expect(blatt(page).locator('h2')).toHaveText('Bad', { timeout: 8000 });
  expect(await karte(page, 'etage')).toBe('1_og');
  await expect(blatt(page).locator('[data-raum-name]')).toHaveCount(0);
});

test('ablauf:A-74 an admin sees Robert\'s kept maps in the layers\' sheet, puts one on the floor and on none, a failed save says so, deletes one; a family member may not', async ({ page }, info) => {
  await admin(page);
  // the Rundgang asked Homes' relay at its start: Robert's EG (on the Erdgeschoss by its name) and Flitzer's one map (no
  // floor); Robert's upstairs map, kept the day before, no floor either (ablauf:A-84 below)
  await expect.poll(async () => page.evaluate(async () => ((await (await fetch('karten')).json()).karten || []).length), { timeout: 15_000 }).toBe(3);
  await ebenen(page);
  // the first view has only what one does often: the list waits behind one button
  await expect(page.locator('#blatt [data-karten]')).toBeHidden();
  await page.locator('#blatt [data-verwalten-auf]').click();
  await expect(page.locator('#blatt [data-verwalten-auf]')).toHaveAttribute('aria-expanded', 'true');
  const feld = page.locator('#blatt [data-karten]');
  const hier = feld.locator('[data-karten-hier] [data-karte]'), andere = feld.locator('[data-karten-andere] [data-karte]');
  await expect(hier).toHaveCount(1, { timeout: 10_000 });
  await expect(hier.first()).toContainText('Karte „EG“');
  await expect(hier.first()).toContainText('Robert · Erdgeschoss, vom Rundgang selbst zugeordnet');
  await expect(andere).toHaveCount(2);
  await expect(andere.first()).toContainText('Flitzer · noch keiner Etage zugeordnet');
  expect(ereignisse('karten').at(-1)).toMatchObject({ etage: 'erdgeschoss', hier: 1, andere: 2, neu: 2 });
  await expect.poll(() => hier.first().locator('img').evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await expect(feld.locator('[data-karte="vacuum.oben/576f686e756e67"] select')).toHaveValue('');
  await page.screenshot({ path: info.outputPath('ebenen-karten.png') });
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
  await page.screenshot({ path: info.outputPath('ebenen-karten-gelegt.png') });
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
  await page.screenshot({ path: info.outputPath('ebenen-karten-geloescht.png') });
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
test('ablauf:A-78 the small map shows the floor\'s devices live, a lamp switched on and off, and the layers switched on on the map', async ({ page }, info) => {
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
  const kartenIds = await page.evaluate(() => window.rundgangDinge.geraeteListe.filter((d) => d.etage === 'erdgeschoss').map((d) => d.id).sort());
  expect([...ids].sort()).toEqual(kartenIds);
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
  // the layers: „Wo Robert war“ and „WLAN“ switched on on the map are on the small map in 3D, under the plan and over it
  const bei = () => page.evaluate(() => window.rundgang.karteBei([1.0, 3.0]));
  const ohne = await bei();
  const zurueck = () => setze(page, { etage: 'erdgeschoss', x: 2.0, y: 1.5, blick: 40, neigung: 0 });
  await aufDieKarte(page);
  await ebenen(page);
  await page.locator('#blatt [data-ebene="karte"]').click();
  await expect(page.locator('#blatt [data-ebene="karte"]')).toHaveAttribute('aria-checked', 'true');
  await zurueck();
  await expect.poll(async () => (await karte()).ebenen, { timeout: 5000 }).toEqual(['geraete', 'karte']);
  const mitKarte = await bei();
  expect(mitKarte).not.toEqual(ohne);
  await aufDieKarte(page);
  await ebenen(page);
  await page.locator('#blatt [data-ebene="wlan"]').click();
  await expect(page.locator('#blatt [data-ebene="wlan"]')).toHaveAttribute('aria-checked', 'true');
  await zurueck();
  await expect.poll(async () => (await karte()).ebenen, { timeout: 5000 }).toEqual(['geraete', 'karte', 'wlan']);
  expect(await bei()).not.toEqual(mitKarte); // Robert's Wi-Fi was good there: tinted over the plan
  expect((await karte()).symbole.length).toBe(ids.length); // the devices stay over the layers
  await page.locator('#karte').screenshot({ path: info.outputPath('minimap-ebenen.png') });
  await page.screenshot({ path: info.outputPath('minimap-im-rundgang.png') });
  // the map of the same floor, the same layers and symbols, for comparison
  await aufDieKarte(page);
  await page.screenshot({ path: info.outputPath('karte-ebenen.png') });
});

// owner 2026-12-21: „Die Linien aus der anderen Etage“ — a floor's plan is that floor alone
test('ablauf:A-79 each floor\'s map and small map draw that floor alone: its rooms, walls, layers and devices, nothing of another', async ({ page }, info) => {
  const haus = await (await page.request.get('/haus.json')).json();
  const von = Object.fromEntries(haus.geschosse.map((g) => [g.id, { raeume: g.raeume.map((r) => r.name), waende: g.waende.map((w) => w.id) }]));
  await geladen(page);
  // Robert's map and his Wi-Fi on: each floor still shows only its own
  await ebenen(page);
  for (const n of ['karte', 'wlan']) await page.locator(`#blatt [data-ebene="${n}"]`).click();
  await page.keyboard.press('Escape');
  const gezeichnet = () => page.evaluate(() => window.rundgangKarte.gezeichnet);
  for (const id of ['keller', 'erdgeschoss', '1_og']) {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await expect.poll(async () => (await gezeichnet()).etage).toBe(id);
    if (id === 'erdgeschoss') await expect.poll(async () => (await gezeichnet()).karte).toBe(true);
    const g = await gezeichnet();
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
  await expect.poll(async () => (await gezeichnet()).etage).toBe('erdgeschoss');
  const eg = await gezeichnet();
  expect(eg.draussen).toEqual(['schuppen']);
  expect(eg.raeume).not.toContain('schuppen');
  for (const w of ['schuppen_links', 'schuppen_rechts', 'schuppen_hinten']) expect(eg.waende).not.toContain(w);
  await page.locator('#etagen button[data-etage="1_og"]').click();
  await expect.poll(async () => (await gezeichnet()).etage).toBe('1_og');
  const og = await gezeichnet();
  expect(og.raeume).toContain('hohlraum'); // a void inside the house stays a room
  expect(og.draussen).toEqual([]);
  // where another floor has something and this one nothing, the canvas stays empty: the 1 OG's balcony (3.5, 7.8) on
  // the Erdgeschoss, the Erdgeschoss' shed (5.0, 7.8) in the Keller
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await ebenen(page);
  for (const n of ['karte', 'wlan']) await page.locator(`#blatt [data-ebene="${n}"]`).click();
  await page.keyboard.press('Escape');
  const leer = async (id, p) => {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await expect.poll(async () => (await gezeichnet()).etage).toBe(id);
    const a = await page.evaluate((q) => window.rundgangKarte.aufSchirm(q), p), c = await page.locator('#plan').boundingBox();
    expect(a.x > c.x && a.x < c.x + c.width && a.y > c.y && a.y < c.y + c.height).toBe(true); // on the canvas, so the check can fail
    return page.evaluate((q) => window.rundgangKarte.farbeBei(q), p);
  };
  expect((await leer('erdgeschoss', [3.5, 7.8]))[3]).toBe(0);
  expect((await leer('keller', [5.0, 7.8]))[3]).toBe(0);
  expect((await leer('1_og', [3.5, 7.8]))[3]).toBeGreaterThan(0); // the balcony on its own floor: drawn
  // the small map in the walk: the floor you are on, framed by it alone
  await setze(page, { etage: 'keller', x: 1, y: 1, blick: 0, neigung: 0 });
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
test('ablauf:A-80 one map in the middle, one sheet at the bottom: on top only the floors, the magnifier and the layers; no tabs, no 2D | 3D, no „Einrichten“, no row of buttons', async ({ page }, info) => {
  for (const wer of ['familie', 'admin']) {
    if (wer === 'admin') await admin(page); else await geladen(page);
    const box = (sel) => page.locator(sel).boundingBox();
    const vp = page.viewportSize();
    // the head: the floors bottom up (the shown one pressed), the magnifier, the layers' stack; nothing else
    await expect(page.locator('#etagen button')).toHaveText(['Keller', 'Erdgeschoss', '1 OG']);
    await expect(page.locator('#etagen button[aria-pressed="true"]')).toHaveText('Erdgeschoss');
    await expect(page.locator('#kopf button:visible')).toHaveCount(5);
    for (const alt of ['#ansicht', '#stellen', '#bedienung', '#draufsicht', '.reiter', '[data-tab]', '[data-mehr]']) await expect(page.locator(alt)).toHaveCount(0);
    await expect(page.locator('#drinnen')).toBeHidden();
    const kopf = await box('#kopf');
    expect(kopf.y).toBeLessThan(30);
    // the map: as wide as the page, from under the head to the bottom while no sheet is open (an admin's: to the
    // new-map card, nothing of it under the card)
    await expect(blatt(page)).toBeHidden();
    const plan = await box('#plan');
    const unten = (await page.locator('#frage').isVisible()) ? (await box('#frage')).y : vp.height;
    if (wer === 'familie') expect(await page.locator('#frage').isVisible()).toBe(false); // the card is an admin's
    expect(plan.width).toBeGreaterThan(vp.width * 0.95);
    expect(plan.y).toBeGreaterThanOrEqual(kopf.y + kopf.height - 1);
    expect(plan.y + plan.height).toBeGreaterThan(unten - 20);
    expect(plan.y + plan.height).toBeLessThanOrEqual(unten + 1);
    if (wer === 'familie') await page.screenshot({ path: info.outputPath('ordnung-karte.png') });
    // a room tapped: its sheet at the bottom, the map shrinks above it, no heading repeats the floor
    await tippeRaum(page, 'küche');
    await expect(blatt(page)).toBeVisible();
    const b = await box('#blatt'), plan2 = await box('#plan');
    expect(b.y + b.height).toBeGreaterThan(vp.height - 2);
    expect(b.y).toBeGreaterThan(vp.height * 0.4);
    expect(plan2.height).toBeLessThan(plan.height);
    await expect(page.locator('h1:visible, h2:visible', { hasText: 'Erdgeschoss' })).toHaveCount(0);
    // an admin's own parts are in the sheet, and only his
    await expect(blatt(page).locator('[data-raum-aendern]')).toHaveCount(wer === 'admin' ? 1 : 0);
    await expect(blatt(page).locator('[data-raum-name]:visible')).toHaveCount(0); // seldom: behind „Raum ändern“
    await page.screenshot({ path: info.outputPath(`ordnung-blatt-${wer}.png`) });
    await page.keyboard.press('Escape');
    await expect(blatt(page)).toBeHidden();
  }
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
  await expect.poll(() => page.evaluate(() => window.rundgangKarte.gezeichnet.etage)).toBe('erdgeschoss');
  const g = await page.evaluate(() => window.rundgangKarte.gezeichnet);
  expect(g.raeume).toContain('kammer'); // drawn, but too small for „Kammer“
  const texte = (await karte(page, 'etiketten')).map((x) => x.text);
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
  const auf = async (id) => {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await expect.poll(() => page.evaluate(() => window.rundgangKarte.gezeichnet.etage)).toBe(id);
    return page.evaluate(() => window.rundgangKarte.gezeichnet);
  };
  const keller = await auf('keller'), eg = await auf('erdgeschoss');
  expect(keller.raeume).toContain('garage');
  expect(keller.waende).toContain('garage_aussen');
  expect(eg.raeume).not.toContain('garage'); // -1.0 m is the Keller's height, not the Erdgeschoss'
  expect(eg.waende).not.toContain('garage_aussen');
  expect(eg.raeume).toEqual(expect.arrayContaining(['wohnzimmer', 'küche', 'flur']));
  await setze(page, { etage: 'erdgeschoss', x: 2, y: 2, blick: 0, neigung: 0 });
  await expect.poll(() => page.evaluate(() => window.rundgang.karte.gezeichnet && window.rundgang.karte.gezeichnet.etage)).toBe('erdgeschoss');
  expect((await page.evaluate(() => window.rundgang.karte.gezeichnet)).raeume).not.toContain('garage');
});

// owner 2026-12-21, „radikal einfach“: a new device starts calm, says its hint once, cuts no label, hides the rare
test('ablauf:A-80 a new device: the plan and its devices only, every layer off, no hint, only rooms named (a device on its tap) and never cut; an admin sees the spots to move them; a light Wi-Fi', async ({ page }, info) => {
  await geladen(page);
  // the layers: all off, no legend
  await ebenen(page);
  for (const n of ['karte', 'wlan']) await expect(page.locator(`#blatt [data-ebene="${n}"]`)).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#blatt [data-legende]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // no hint at all: the plan speaks for itself
  await expect(page.locator('#hinweis')).toBeHidden();
  // the only words on the family's map: each room's name once (faint) and „Treppe“; a device's name only on its tap,
  // never a piece of furniture's, never „…“; no ceiling spot or sensor of the plan as an empty ring or dot
  const moebel = await page.evaluate(() => window.rundgangDinge.liste.map((m) => m.name));
  for (const id of ['keller', 'erdgeschoss', '1_og']) {
    await page.locator(`#etagen button[data-etage="${id}"]`).click();
    await expect.poll(() => page.evaluate(() => window.rundgangKarte.gezeichnet.etage)).toBe(id);
    const e = await karte(page, 'etiketten'), kreise = await karte(page, 'symbole');
    const texte = e.map((x) => x.text);
    expect(e.every((x) => x.raum), JSON.stringify(texte)).toBe(true);
    expect(texte.filter((t) => t === 'Treppe')).toEqual(['Treppe']);
    expect(new Set(texte).size).toBe(texte.length); // each once
    for (const t of texte) expect(t).not.toContain('…');
    for (const x of e) for (const k of kreise) { // never over a symbol
      expect(x.x1 < k.x - k.r || x.x0 > k.x + k.r || x.y1 < k.y - k.r || x.y0 > k.y + k.r, `${x.text} over ${k.id}`).toBe(true);
    }
    for (const t of moebel) expect(texte).not.toContain(t);
    const gemalt = (await karte(page, 'gezeichnet')).dinge;
    expect(gemalt.filter((m) => m.form === 'sensor' || (m.form === 'spot' && !m.an))).toEqual([]); // a spot only while its lamp is on
    expect(gemalt.length).toBeGreaterThan(0); // the furniture is there, as shapes
  }
  // the Erdgeschoss: its rooms by name; a tap on the Leselampe says its name on the map (and in its sheet)
  await page.locator('#etagen button[data-etage="erdgeschoss"]').click();
  await expect.poll(async () => (await karte(page, 'etiketten')).map((x) => x.text)).toEqual(expect.arrayContaining(['Wohnzimmer', 'Küche', 'Flur', 'Treppe']));
  await tippeSymbol(page, 'light.leselampe');
  await expect.poll(async () => (await karte(page, 'etiketten')).filter((x) => x.gewaehlt).map((x) => x.text)).toEqual(['Leselampe']);
  await tippeSymbol(page, 'light.leselampe'); // back as it was
  await page.keyboard.press('Escape');
  await page.screenshot({ path: info.outputPath('ruhig-karte.png') });
  // the Wi-Fi light: the plan's walls stay dark under it
  const wand = [3.0, 6.5]; // kueche_flur, a solid wall (its door is at 5.5)
  const ohne = await page.evaluate((p) => window.rundgangKarte.farbeBei(p), wand);
  await ebenen(page);
  await page.locator('#blatt [data-ebene="wlan"]').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.rundgangKarte.gezeichnet.wlan)).toBe(true);
  const mit = await page.evaluate((p) => window.rundgangKarte.farbeBei(p), wand);
  expect(Math.max(...[0, 1, 2].map((i) => Math.abs(mit[i] - ohne[i])))).toBeLessThan(60); // tinted at most lightly
  await page.screenshot({ path: info.outputPath('ruhig-wlan.png') });
  // an admin: the Bad's spots and sensor are on his map, to be moved; the furniture still without words
  await admin(page);
  await page.locator('#etagen button[data-etage="1_og"]').click();
  await expect.poll(() => page.evaluate(() => window.rundgangKarte.gezeichnet.etage)).toBe('1_og');
  const d = (await karte(page, 'gezeichnet')).dinge;
  expect(d.filter((m) => m.form === 'spot').length).toBeGreaterThanOrEqual(4);
  expect(d.some((m) => m.form === 'sensor')).toBe(true);
  expect((await karte(page, 'etiketten')).every((x) => x.raum)).toBe(true);
});

// 2026-12-21: Robert cleaned the 1 OG on a new map (a number, no name) and then the EG; the new map lay on no floor and
// nobody saw it, and the 1 OG's Wi-Fi was gone. Now the new map stands at the top of „Einrichten › Ebenen“, one tap puts
// it on its floor, and each floor shows its own map's Wi-Fi. (After ablauf:A-74, which deletes Flitzer's map.)
test('ablauf:A-84 ablauf:A-82 a new map of Robert is one card on the map for an admin: „Später“ or „Auflegen“, its floor asked, then laid by hand; then each floor shows its own Wi-Fi', async ({ page }, info) => {
  test.setTimeout(150_000); // the search where a map never laid lies, on a slow runner
  // a family member: no card
  await geladen(page);
  await page.waitForTimeout(1200); // the card is looked at every half second: it never comes
  await expect(page.locator('#frage')).toBeHidden();
  await admin(page);
  const frage = page.locator('#frage');
  // the newest first: Flitzer's „Wohnung“ (its robot named), while ablauf:A-74 has not deleted it; „Später“: the next
  await expect(frage).toBeVisible({ timeout: 10_000 });
  if ((await frage.locator('b').textContent()) === 'Flitzer hat eine neue Karte gezeichnet.') {
    await expect(frage).toContainText('Karte „Wohnung“ – auf welchem Geschoss, fragt der Rundgang gleich.');
    await frage.locator('[data-spaeter]').click();
  }
  await expect(frage.locator('b')).toHaveText('Robert hat eine neue Karte gezeichnet.');
  await expect(frage).toContainText('Karte ohne Namen – auf welchem Geschoss, fragt der Rundgang gleich.');
  await page.screenshot({ path: info.outputPath('neue-karte.png') });
  // „Später“: no card any more on this device; it asks again once that is forgotten
  await frage.locator('[data-spaeter]').click();
  await expect(frage).toBeHidden();
  expect(ereignisse('frage').map((e) => e.art)).toEqual(expect.arrayContaining(['neu', 'spaeter']));
  await page.evaluate(() => localStorage.setItem('rundgang.spaeter', JSON.stringify(JSON.parse(localStorage.getItem('rundgang.spaeter')).filter((k) => k.startsWith('vacuum.oben/')))));
  await admin(page);
  await expect(frage.locator('b')).toHaveText('Robert hat eine neue Karte gezeichnet.');
  // the card hides while a sheet is open, and comes back
  await tippeRaum(page, 'flur');
  await expect(frage).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(frage).toBeVisible();
  // „Auflegen“: which floor? HA's floors in its order
  await frage.locator('[data-auflegen]').click();
  await expect(frage.locator('b')).toHaveText('Auf welchem Geschoss hat Robert sie gezeichnet?');
  await expect(frage.locator('[data-neue-etage]')).toHaveText(['Keller', 'Erdgeschoss', '1 OG']);
  // a save that fails: the chip pressed and „Speichert …“, then the sentence in its colour, the chips again
  await page.route('**/karten/vacuum.robert/*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ satz: 'Das ließ sich nicht speichern. Versuch es gleich noch einmal.' }) });
  });
  const og = frage.locator('[data-neue-etage="1_og"]');
  await og.click();
  await expect(og).toHaveText('Speichert …');
  await expect(og).toHaveAttribute('aria-pressed', 'true');
  await expect(frage.locator('[data-neue-etage="keller"]')).toBeDisabled();
  await expect(frage.locator('[data-satz]')).toHaveText('Das ließ sich nicht speichern. Versuch es gleich noch einmal.', { timeout: 10_000 });
  await expect(frage.locator('[data-satz]')).toHaveAttribute('data-art', 'fehler');
  await expect(og).toHaveText('1 OG');
  await expect(og).toHaveAttribute('aria-pressed', 'false');
  await expect(og).toBeEnabled();
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.robert', karte: '31415926', etage: '1_og', gut: false, wo: 'frage' });
  await page.unroute('**/karten/vacuum.robert/*');
  fehler = fehler.filter((f) => !/Failed to load resource: .* 500/.test(f)); // the failed save, on purpose
  // one tap: saved, the card goes, the 1 OG is shown and the map lies on it by hand, first where the search puts it
  await og.click();
  await expect(frage).toBeHidden({ timeout: 10_000 });
  expect(ereignisse('karte_etage').at(-1)).toMatchObject({ sauger: 'vacuum.robert', karte: '31415926', etage: '1_og', gut: true, wo: 'frage' });
  await expect.poll(() => karte(page, 'etage')).toBe('1_og');
  await expect(blatt(page)).toHaveAttribute('data-art', 'hand');
  await expect.poll(() => ereignisse('hand').find((e) => e.art === 'start'), { timeout: 60_000 }).toBeTruthy();
  await expect.poll(() => karte(page, 'hand'), { timeout: 10_000 }).toBeTruthy();
  await expect(blatt(page).locator('[data-fertig]')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('neue-karte-legen.png') });
  await blatt(page).locator('[data-fertig]').click();
  await expect(blatt(page).locator('[data-unter]')).toHaveText('Übernommen: Roberts Karte liegt jetzt so auf dem Geschoss.', { timeout: 10_000 });
  // the Wi-Fi: on the Erdgeschoss the EG's, on the 1 OG its own, never the other's
  await page.reload();
  await geladen(page);
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.wlanIrgendwo)).toBe(true);
  await expect.poll(() => ereignisse('geraete').at(-1).wlan).toEqual(['erdgeschoss', '1_og']);
  await expect(frage).toBeHidden(); // nothing new any more
  await ebenen(page);
  const knopf = page.locator('#blatt [data-ebene="wlan"]');
  if ((await knopf.getAttribute('aria-checked')) !== 'true') await knopf.click();
  await expect(knopf).toHaveAttribute('aria-checked', 'true');
  const legende = page.locator('#blatt [data-legende]');
  await expect(legende).toContainText('WLAN, von Robert gemessen am 19.12.');
  await page.screenshot({ path: info.outputPath('wlan-eg.png') });
  await etage(page, '1 OG');
  await expect.poll(() => karte(page, 'etage')).toBe('1_og');
  await ebenen(page);
  await expect(legende).toContainText('WLAN, von Robert gemessen am 18.12.');
  await expect(legende).not.toContainText('19.12.');
  await page.screenshot({ path: info.outputPath('wlan-og.png') });
});

// ---- one picture of the house (zeichnung.js): the family's top view is one list, kept for Homes ----

// a css token's colour as a canvas paints it on the page's background, [r, g, b]
const tokenFarbe = (page, name) => page.evaluate((n) => {
  const c = document.createElement('canvas').getContext('2d'), ui = getComputedStyle(document.documentElement);
  c.fillStyle = ui.getPropertyValue('--panel').trim(); c.fillRect(0, 0, 1, 1);
  c.fillStyle = ui.getPropertyValue(n).trim(); c.fillRect(0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}, name);

test('ablauf:A-87 the family\'s map paints the floor\'s one list: the walls, the devices where the list puts them, the rooms\' names at its places', async ({ page }, info) => {
  await geladen(page);
  await expect.poll(() => karte(page, 'etage')).toBe('erdgeschoss');
  await expect.poll(() => page.evaluate(() => (window.rundgangKarte.zeichnung || {}).geraete?.length || 0)).toBeGreaterThan(5);
  const { z, kreise, etiketten } = await page.evaluate(() => ({ z: window.rundgangKarte.zeichnung, kreise: window.rundgangKarte.symbole, etiketten: window.rundgangKarte.etiketten }));
  expect(Object.keys(z)).toEqual(['etage', 'ha_etage', 'name', 'rahmen', 'raeume', 'treppen', 'waende', 'moebel', 'geraete']);
  expect(z).toMatchObject({ etage: 'erdgeschoss', ha_etage: 'erdgeschoss', name: 'Erdgeschoss' });
  const auf = (p) => page.evaluate((q) => window.rundgangKarte.aufSchirm(q), p);
  const leinwand = await page.locator('#plan').boundingBox();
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
    if (y < 2 || y > leinwand.height - 2) continue; // off the map's frame
    if (kreise.some((k) => Math.hypot(k.x - x, k.y - y) < k.r + 6) || etiketten.some((e) => x > e.x0 - 4 && x < e.x1 + 4 && y > e.y0 - 4 && y < e.y1 + 4)) continue;
    const f = await page.evaluate((q) => window.rundgangKarte.farbeBei(q), m);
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
  await page.screenshot({ path: info.outputPath('zeichnung-karte.png') });
});

test('ablauf:A-92 Robert\'s sheet: what he does, his battery, „Alles saugen“, „Zur Station“, „Seine Karte“; a room Homes names has „Hier saugen“, another not', async ({ page }, info) => {
  await geladen(page);
  await expect.poll(() => karte(page, 'symbole').then((s) => s.some((q) => q.id === 'vacuum.robert'))).toBe(true);
  await tippeSymbol(page, 'vacuum.robert');
  await expect(blatt(page).locator('h2')).toHaveText('Robert');
  await expect(blatt(page).locator('[data-unter]')).toHaveText('wartet an der Station · Akku 86 %');
  await expect(blatt(page).locator('.tun button')).toHaveText(['Alles saugen', 'Zur Station', 'Seine Karte']);
  expect(await geraet(page, 'vacuum.robert')).toMatchObject({ an: false }); // a tap on him opens his sheet, it starts nothing
  await page.screenshot({ path: info.outputPath('robert.png') });
  // „Alles saugen“: „Robert fährt los …“ on the button's sheet, then Homes' sentence
  await blatt(page).locator('[data-tun="saugen"]').click();
  await expect(satz(page)).toHaveText('Robert: Robert fährt los …');
  await expect(satz(page)).toHaveText('Robert: saugt', { timeout: 10_000 });
  await expect(satz(page)).toHaveAttribute('data-art', 'fertig');
  await expect(blatt(page).locator('[data-unter]')).toContainText('saugt');
  await blatt(page).locator('[data-tun="station"]').click();
  await expect(satz(page)).toHaveText('Robert: fährt zur Station', { timeout: 10_000 });
  // „Seine Karte“ for a family member: the layer „Wo Robert war“ on
  expect(await page.evaluate(() => window.rundgangDinge.ebenen.karte)).toBe(false);
  await blatt(page).locator('[data-seine-karte]').click();
  await expect.poll(() => page.evaluate(() => window.rundgangDinge.ebenen.karte)).toBe(true);
  expect(ereignisse('ebene').at(-1)).toMatchObject({ name: 'karte', an: true, wie: 'robert' });
  await page.evaluate(() => window.rundgangDinge.ebene('karte', false));
  // the Wohnzimmer: Homes names it in `hier_saugen`: „Hier saugen“ sends Robert there
  await page.keyboard.press('Escape');
  await tippeRaum(page, 'wohnzimmer');
  const hier = blatt(page).locator('[data-hier-saugen]');
  await expect(hier).toHaveText('Hier saugen');
  await page.screenshot({ path: info.outputPath('raum-hier-saugen.png') });
  await hier.click();
  await expect(satz(page)).toHaveText('Robert: Robert fährt los …');
  await expect(satz(page)).toHaveText('Robert: saugt: wohnzimmer', { timeout: 10_000 });
  // the Flur: not named, no button
  await tippeRaum(page, 'flur');
  await expect(blatt(page).locator('h2')).toHaveText('Flur');
  await expect(blatt(page).locator('[data-hier-saugen]')).toHaveCount(0);
  await expect(blatt(page).locator('[data-hineingehen]')).toBeVisible();
  // a room that shares its area with another (the Flur put in the Küche's): cleaned as that area
  await page.route('**/haus.json', async (route) => {
    const plan = await (await route.fetch()).json();
    plan.geschosse.find((g) => g.id === 'erdgeschoss').raeume.find((r) => r.name === 'flur').bereich = 'kueche';
    await route.fulfill({ json: plan });
  });
  await page.reload();
  await geladen(page);
  await tippeRaum(page, 'flur');
  await blatt(page).locator('[data-hier-saugen]').click();
  await expect(satz(page)).toHaveText('Robert: saugt: kueche', { timeout: 10_000 });
  // an admin's sheet of it says where that area's photos are
  await admin(page);
  await tippeRaum(page, 'flur');
  await expect(blatt(page).locator('[data-ohne-bereich]')).toHaveText('Seine Fotos und „Möbel erkennen“ stehen bei „Küche“ – beide Räume sind in Home Assistant ein Bereich.');
  await page.unroute('**/haus.json');
  await fetch(`${fake}/fake/stand`, { method: 'POST' });
});

test('ablauf:A-91 with a Homes of before: a tap switches what can be switched, a blind too; the sheet has its state and switch only; nothing throws', async ({ page }, info) => {
  await fetch(`${fake}/fake/alt`, { method: 'POST', body: JSON.stringify({ alt: true }) });
  try {
    await page.reload();
    await geladen(page);
    await expect.poll(async () => (await page.evaluate(() => window.rundgangKarte && Object.keys(window.rundgangDinge.zustand('light.stehlampe') || {})))).not.toContain('tippen');
    // a lamp: the tap switches it, its sheet has the switch and no brightness or colour
    const an = (await geraet(page, 'light.stehlampe')).an;
    await tippeSymbol(page, 'light.stehlampe');
    await expect.poll(async () => (await geraet(page, 'light.stehlampe')).an, { timeout: 10_000 }).toBe(!an);
    await expect(blatt(page).locator('[data-schalten]')).toBeVisible();
    await expect(blatt(page).locator('[data-hell], [data-farbe], [data-tun]')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('alt-lampe.png') });
    // a blind: the tap switches it as before; no „Auf“ „Stopp“ „Zu“, no height
    const rollo = (await geraet(page, 'cover.wohnzimmer')).an;
    await tippeSymbol(page, 'cover.wohnzimmer');
    await expect.poll(async () => (await geraet(page, 'cover.wohnzimmer')).an, { timeout: 10_000 }).toBe(!rollo);
    await expect(blatt(page).locator('[data-schalten]')).toBeVisible();
    await expect(blatt(page).locator('[data-position], [data-tun]')).toHaveCount(0);
    // Robert: his sheet, a switch as before; a room: no „Hier saugen“
    await tippeSymbol(page, 'vacuum.robert');
    await expect(blatt(page).locator('h2')).toHaveText('Robert');
    await expect(blatt(page).locator('[data-tun]')).toHaveCount(0);
    await expect(blatt(page).locator('[data-schalten]')).toHaveText('Saugen');
    await page.keyboard.press('Escape');
    await tippeRaum(page, 'wohnzimmer');
    await expect(blatt(page).locator('h2')).toHaveText('Wohnzimmer');
    await expect(blatt(page).locator('[data-hier-saugen]')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('alt-raum.png') });
  } finally {
    await fetch(`${fake}/fake/stand`, { method: 'POST' });
  }
});

test('ablauf:A-93 a room has one name everywhere, the map\'s: its sheet, the rows and sheets of its devices and things, the search, its photos and the walk', async ({ page }) => {
  // the plan calls the living room „Wohnen“, Home Assistant „Wohnzimmer“
  await page.route('**/haus.json', async (route) => {
    const plan = await (await route.fetch()).json();
    plan.geschosse.find((g) => g.id === 'erdgeschoss').raeume.find((r) => r.name === 'wohnzimmer').anzeige = 'Wohnen';
    await route.fulfill({ json: plan });
  });
  await page.goto('/');
  await geladen(page);
  await expect.poll(async () => (await karte(page, 'etiketten')).map((x) => x.text)).toContain('Wohnen');
  await tippeRaum(page, 'Wohnen');
  await expect(blatt(page).locator('h2')).toHaveText('Wohnen');
  // its photo, large
  await blatt(page).locator('[data-foto] img').first().click();
  await expect(page.locator('#foto p')).toHaveText('Wohnen · Foto 1 von 1');
  await page.locator('#foto [data-zu]').click();
  // a thing and a device of it
  await page.keyboard.press('Escape');
  await tippeDing(page, 'Ecksofa');
  await expect(blatt(page).locator('h2')).toHaveText('Ecksofa');
  await expect(blatt(page).locator('[data-unter]')).toContainText('Wohnen');
  await page.keyboard.press('Escape');
  await page.locator('#suche').click();
  await page.locator('#blatt [data-suche]').fill('Stehlampe');
  const treffer = page.locator('#blatt [data-treffer-name="Stehlampe"]').first();
  await expect(treffer).toContainText('Wohnen');
  await expect(page.locator('#blatt')).not.toContainText('Wohnzimmer');
  await treffer.click();
  await expect(blatt(page).locator('h2')).toHaveText('Stehlampe');
  await expect(blatt(page)).toContainText('Wohnen');
  await expect(blatt(page)).not.toContainText('Wohnzimmer');
  // and in the walk
  await page.keyboard.press('Escape');
  await tippeRaum(page, 'Wohnen');
  await blatt(page).locator('[data-hineingehen]').click();
  await expect(page.locator('#ort')).toHaveText('Erdgeschoss · Wohnen', { timeout: 10_000 });
  await page.unroute('**/haus.json');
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

test('ablauf:A-88 the help shows once on the way into the walk, small at the bottom, and fades; after a step it never comes back', async ({ page }, info) => {
  const hilfe = page.locator('#hilfe');
  const hinein = async () => { await geladen(page); await page.evaluate(() => window.rundgang.drinnen()); await expect(page.locator('#drinnen')).toBeVisible(); };
  await geladen(page);
  expect(ereignisse('hilfe')).toEqual([]); // the map needs none
  await hinein();
  await expect.poll(() => ereignisse('hilfe')[0]).toMatchObject({ zustand: 'gezeigt' });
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
  await hinein();
  await expect.poll(() => log.slice(vorher).filter((l) => l.ereignis === 'hilfe').map((l) => l.zustand)).toContain('gezeigt');
  // a step (the real key): it goes, and is remembered on the device
  await page.keyboard.down('w');
  await expect.poll(() => log.filter((l) => l.ereignis === 'hilfe').at(-1)).toMatchObject({ zustand: 'weg', grund: 'taste' });
  await page.keyboard.up('w');
  await expect.poll(() => log.filter((l) => l.ereignis === 'hilfe').at(-1)).toMatchObject({ zustand: 'weg', grund: 'taste' });
  await expect(hilfe).toHaveCSS('opacity', '0');
  vorher = log.length;
  await page.reload();
  await hinein();
  await expect.poll(() => log.slice(vorher).filter((l) => l.ereignis === 'ansicht').length).toBe(1);
  expect(log.slice(vorher).filter((l) => l.ereignis === 'hilfe')).toEqual([]);
  await expect(hilfe).toHaveCSS('opacity', '0');
  await expect(hilfe).toHaveClass(/weg/);
});
