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

test('ablauf:A-27 the stair takes you to its floor, a half floor is at its height, the buttons switch', async ({ page }) => {
  // upstairs the stair only goes down: stepping onto it takes you there
  await setze(page, { x: 4.0, y: 6.3, etage: '1_og', blick: 90 });
  await geheBis(page, () => window.rundgang.etage === 'erdgeschoss');
  expect(ereignisse('treppe').at(-1)).toMatchObject({ von: '1_og', nach: 'erdgeschoss' });
  await expect.poll(() => page.evaluate(() => window.rundgang.position.boden)).toBeCloseTo(0, 2);
  await page.waitForTimeout(500); // standing on it does not take you back
  expect(await page.evaluate(() => window.rundgang.etage)).toBe('erdgeschoss');
  await expect(page.locator('button[data-etage="erdgeschoss"]')).toHaveAttribute('aria-pressed', 'true');

  // downstairs the stair up runs over the stair to the cellar: it asks, up or down
  await setze(page, { x: 4.0, y: 6.3, blick: 90 });
  await geheBis(page, () => document.querySelectorAll('button[data-treppe]').length > 0);
  await expect(page.locator('button[data-treppe]')).toHaveText(['Hoch: 1 OG', 'Runter: Keller']);
  expect(await page.evaluate(() => window.rundgang.etage)).toBe('erdgeschoss');
  await page.locator('button[data-treppe="1_og"]').click();
  await expect.poll(() => page.evaluate(() => window.rundgang.etage)).toBe('1_og');
  expect((await rg(page)).boden).toBeCloseTo(2.6, 1);
  await expect(page.locator('button[data-treppe]')).toHaveCount(0);

  // the bathroom upstairs is 0.2 higher
  await setze(page, { x: 3.6, y: 5.5, blick: 270 });
  await geheBis(page, () => window.rundgang.position.x < 2.5);
  expect(await page.evaluate(() => window.rundgang.raum)).toBe('bad');
  await expect.poll(() => page.evaluate(() => window.rundgang.position.boden)).toBeCloseTo(2.8, 2);

  // the floor buttons
  await page.locator('button[data-etage="keller"]').click();
  expect(await page.evaluate(() => window.rundgang.etage)).toBe('keller');
  expect(await page.evaluate(() => window.rundgang.raum)).not.toBeNull();
  expect(ereignisse('etage').at(-1)).toMatchObject({ id: 'keller', grund: 'knopf' });
});

test('ablauf:A-25 on the phone the left thumb walks and the right one looks', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await setze(page, { x: 1.0, y: 1.0, blick: 0 });
  const links = { x: vp.width * 0.25, y: vp.height * 0.6 };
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
