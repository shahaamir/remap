/*
 * End-to-end check: loads the unpacked extension in Chromium, serves mock
 * 99acres / MagicBricks result pages, stubs Nominatim + OSM tiles, opens the
 * side panel page pinned to the listing tab and checks that markers render.
 *
 *   node test/e2e.js [outDir]
 */
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'remap-e2e'));
fs.mkdirSync(OUT, { recursive: true });

const COORDS = {
  'sector 62, noida': [28.6270, 77.3650], 'sector 43, noida': [28.5590, 77.3480],
  'godrej woods, sector 43, noida': [28.5585, 77.3485], 'sector 150, noida': [28.4280, 77.4840],
  'indirapuram, ghaziabad': [28.6410, 77.3710], 'wakad, pune': [18.5990, 73.7630],
  'baner, pune': [18.5590, 73.7860], 'hinjewadi phase 1, pune': [18.5910, 73.7390], 'pune': [18.5204, 73.8567],
  'noida': [28.5355, 77.3910]
};
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP88P/LfwAJYgPPhjvTzwAAAABJRU5ErkJggg==', 'base64');

const net = { blockNominatim: false, photonHits: 0, esriTiles: 0 };

async function stubNetwork(ctx) {
  await ctx.route('https://nominatim.openstreetmap.org/**', route => {
    if (net.blockNominatim) return route.fulfill({ status: 403, contentType: 'text/plain', body: 'Access blocked' });
    const q = new URL(route.request().url()).searchParams.get('q').toLowerCase().replace(/, india$/, '');
    const c = COORDS[q];
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(c ? [{ lat: String(c[0]), lon: String(c[1]), display_name: q }] : []) });
  });
  await ctx.route('https://photon.komoot.io/**', route => {
    net.photonHits++;
    const q = new URL(route.request().url()).searchParams.get('q').toLowerCase().replace(/, india$/, '');
    const c = COORDS[q];
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      type: 'FeatureCollection',
      features: c ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [c[1], c[0]] }, properties: { name: q, type: 'district' } }] : []
    }) });
  });
  await ctx.route('https://server.arcgisonline.com/**', r => { net.esriTiles++; r.fulfill({ contentType: 'image/png', body: TILE }); });
  await ctx.route('https://*.basemaps.cartocdn.com/**', r => r.fulfill({ contentType: 'image/png', body: TILE }));
  await ctx.route('https://*.openstreetmap.org/**/*.png', r => r.fulfill({ contentType: 'image/png', body: TILE }));
  await ctx.route('https://tile.openstreetmap.org/**', r => r.fulfill({ contentType: 'image/png', body: TILE }));
  await ctx.route('https://www.magicbricks.com/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'fixtures/magicbricks.html')) }));
  await ctx.route('https://www.99acres.com/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'fixtures/99acres.html')) }));
}

async function run() {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remap-profile-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    headless: true,
    channel: 'chromium',
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
    viewport: { width: 400, height: 800 }
  });
  await stubNetwork(ctx);
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;

  const cases = [
    { name: 'magicbricks', url: 'https://www.magicbricks.com/property-for-sale/residential-real-estate?cityName=Noida', expectListings: 5, expectMarkers: 4 },
    { name: '99acres', url: 'https://www.99acres.com/flats-in-pune-ffid', expectListings: 4, expectMarkers: 4 },
    // Nominatim refuses (403): geocoding must fall back to Photon.
    { name: 'photon-fallback', url: 'https://www.magicbricks.com/property-for-sale/residential-real-estate?cityName=Noida', expectListings: 5, expectMarkers: 4, blockNominatim: true }
  ];
  let failed = false;
  for (const c of cases) {
    if (c.blockNominatim) {
      net.blockNominatim = true;
      await sw.evaluate(() => chrome.storage.local.clear()); // drop cached locations
    }
    const page = await ctx.newPage();
    await page.goto(c.url);
    await page.waitForTimeout(500);
    const tabId = await sw.evaluate(async u => (await chrome.tabs.query({ url: u.split('?')[0] + '*' }))[0].id, c.url);
    const panel = await ctx.newPage();
    panel.on('console', m => m.type() === 'error' && console.log(`[${c.name} console]`, m.text()));
    await panel.goto(`chrome-extension://${extId}/src/sidepanel/sidepanel.html?tab=${tabId}`);
    await panel.waitForFunction(() => /mapped/.test(document.getElementById('status').textContent), null, { timeout: 30000 });
    const status = await panel.textContent('#status');
    const rows = await panel.locator('.row').count();
    const markers = await panel.locator('.remap-count-marker').count();
    await panel.waitForTimeout(800);
    await panel.screenshot({ path: path.join(OUT, `${c.name}.png`) });

    // Click the first row: page card should be highlighted.
    await panel.locator('.row').first().click();
    await page.waitForTimeout(300);
    const highlighted = await page.locator('.remap-highlight').count();

    const ok = rows === c.expectListings && markers === c.expectMarkers && highlighted === 1 && net.esriTiles > 0 &&
      (!c.blockNominatim || net.photonHits > 0);
    failed = failed || !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: status="${status}" rows=${rows} markers=${markers} highlighted=${highlighted} esriTiles=${net.esriTiles}${c.blockNominatim ? ` photonHits=${net.photonHits}` : ''}`);
    await panel.close();
    await page.close();
  }
  await ctx.close();
  console.log('screenshots in', OUT);
  process.exit(failed ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
