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
module.exports = defineConfig({
  testDir: '.',
  workers: 1,
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    extraHTTPHeaders: { 'X-Rundgang-Proxy': 'e2e', 'Remote-User': 'anna' },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
    trace: 'retain-on-failure',
  },
  // a made-up Homes beside it (homes-fake.js): the devices, the furniture, a photo, the switch
  webServer: [{
    command: `PORT=${homes} TOKEN=e2e-homes node homes-fake.js`,
    url: `http://127.0.0.1:${homes}/fake/stand`,
    reuseExistingServer: !process.env.CI,
  }, {
    command: `cd .. && LISTEN=127.0.0.1:${port} PROXY_SECRET=e2e RUNDGANG_HAUS=\${RUNDGANG_HAUS:-demo/haus.json} RUNDGANG_PLATZ=${platz} RUNDGANG_ROBOTERKARTE=${roboterkarte} RUNDGANG_BILDER=${bilder} HOMES_URL=http://127.0.0.1:${homes} HOMES_TOKEN=e2e-homes go run .`,
    url: `http://127.0.0.1:${port}/healthz`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  }],
});
