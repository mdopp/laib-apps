// The walk in a real browser (laib-apps#37): the app itself (go run ..) on the
// made-up demo house, a phone-sized viewport. Caddy's proxy header is set as
// the box would after the login. WebGL in headless Chromium is SwiftShader.
const { defineConfig, devices } = require('@playwright/test');

const port = 18641, homes = 18642;
// an admin's places (eigen.go), a new file for each run
// (kept in the environment: the test workers read the config again and must name the same files)
const platz = process.env.RUNDGANG_E2E_PLATZ ||= require('path').join(require('os').tmpdir(), `rundgang-e2e-platz-${Date.now()}.json`);
const roboterkarte = process.env.RUNDGANG_E2E_ROBOTERKARTE ||= platz.replace('platz-', 'roboterkarte-'); // an admin's „Übernehmen“, never into demo/
const bilder = process.env.RUNDGANG_E2E_BILDER ||= platz.replace('platz-', 'bilder-').replace('.json', ''); // plans, photos, rooms' words
// what the house had when the Rundgang took it over from Homes, written once per run (the workers read this file again):
// the demo plan with what the models saw in its rooms beside it (erkennen.json, as erkennung.go keeps it), the
// Wohnzimmer's photo among the Rundgang's own (bilder.go), the standing lamp and the living room's blind where an admin
// put them (eigen.go)
const fs = require('fs'), path = require('path');
const plan = process.env.RUNDGANG_E2E_HAUS ||= path.join(platz.replace('platz-', 'haus-').replace('.json', ''), 'haus.json');
if (!fs.existsSync(plan)) {
  fs.mkdirSync(path.dirname(plan), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'demo', 'haus.json'), plan);
  fs.copyFileSync(path.join(__dirname, 'erkennen.json'), path.join(path.dirname(plan), 'erkennen.json'));
}
const JPEG = Buffer.from('/9j/2wCEAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk8BDg4OExETJhUVJk81LTVPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT//AABEIABgAIAMBIgACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/ALipUipUipUqpWjmY05kSpUqpUipUipWbmd1OZGqVIqULUi1m2ePTbFVKkVKFqRazbO6m2f/2Q==', 'base64');
const fotos = path.join(bilder, 'raumfotos', 'wohnzimmer');
if (!fs.existsSync(fotos)) {
  fs.mkdirSync(fotos, { recursive: true });
  for (const n of ['20261219-120000-abcdef.jpg', '20261219-120000-abcdef.klein.jpg']) fs.writeFileSync(path.join(fotos, n), JPEG);
}
// Robert's upstairs map (31415926, a number without a name), kept when he cleaned there the day before (kartenablage.go):
// HA has his Erdgeschoss loaded now, so only the kept picture shows the upstairs
const oben = path.join(bilder, 'karten', 'vacuum.robert');
if (!fs.existsSync(oben)) {
  fs.mkdirSync(oben, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'karte-erdgeschoss.svg'), path.join(oben, Buffer.from('31415926').toString('hex') + '.svg'));
  fs.writeFileSync(path.join(bilder, 'karten.json'), JSON.stringify({ 'vacuum.robert': { 31415926: { typ: 'image/svg+xml', stand: '2026-12-18T09:00:00Z', w: 160, h: 150 } } }));
}
if (!fs.existsSync(platz)) fs.writeFileSync(platz, JSON.stringify({ 'erdgeschoss/wohnzimmer': { 'light.stehlampe': { x: 4.5, y: 2, w: 0 }, 'cover.wohnzimmer': { x: 0.5, y: 0.1, w: 0 } } }));
module.exports = defineConfig({
  testDir: '.',
  workers: 1,
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Pixel 7'],
    deviceScaleFactor: 1, // the phone's size, a quarter of its pixels: SwiftShader draws each on the CPU
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    extraHTTPHeaders: { 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
    trace: 'retain-on-failure',
  },
  // a made-up Homes beside it (homes-fake.js): the devices, the rooms, the robots' relay, the switch
  webServer: [{
    command: `PORT=${homes} TOKEN=e2e-homes node homes-fake.js`,
    url: `http://127.0.0.1:${homes}/fake/stand`,
    reuseExistingServer: !process.env.CI,
  }, {
    command: `cd .. && LISTEN=127.0.0.1:${port} PROXY_SECRET=e2e RUNDGANG_HAUS=\${RUNDGANG_HAUS:-${plan}} RUNDGANG_PLATZ=${platz} RUNDGANG_ROBOTERKARTE=${roboterkarte} RUNDGANG_BILDER=${bilder} HOMES_URL=http://127.0.0.1:${homes} HOMES_TOKEN=e2e-homes go run .`,
    url: `http://127.0.0.1:${port}/healthz`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  }],
});
