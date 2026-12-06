# ReMap

A Chrome extension that shows the property listings on a **99acres** or **MagicBricks** search page as pins on a map, in Chrome's side panel.

It reads each listing card on the page (title, price, link, location line and description), works out the locality and city from that text (for example *"3 BHK Flat for Sale in Sector 62, Noida"* gives *Sector 62, Noida*), geocodes it, and pins it on the map. Listings in the same locality share one numbered pin.

## Install (developer mode)

1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the repository folder.
3. Pin the ReMap icon to the toolbar (optional).

## Use

1. Open a search results page on 99acres.com or magicbricks.com.
2. Click the ReMap toolbar icon. The side panel opens, reads the listings and pins them as they are located.
3. In the side panel:
   - Click a pin to see its listings. Click a title to scroll to and highlight that card on the page, or **Open ↗** to open the listing in a new tab.
   - Click a row in the list to zoom to its pin and highlight the card on the page.
   - 📍 means located at the locality. ≈ (grey pin) means approximate: only the city was found, or the locality is a road and the pin sits along it. ✕ means no location was found.
   - Hover the icon to see the address the map service found and the search that found it.
   - A map-service result is only used if its name matches the locality and it lies within 60 km of the listing's city; otherwise the next, broader search is tried.
   - The panel updates when you scroll (infinite scroll), change filters or switch tabs. **↻** forces a rescan.

## Map providers

Open **⚙ Settings** in the side panel (or the extension's Options page).

| Provider | Key | Notes |
|---|---|---|
| **OpenStreetMap** (default) | none | Leaflet map with free Esri street/satellite or CARTO tiles (pick the style in settings); Nominatim geocoding, falling back to Photon if Nominatim refuses requests. Nominatim allows about one request per second, so a page of 30 new localities takes about 30 seconds the first time. Results are cached for 30 days. |
| **Google Maps** | your API key | Google map and Google Geocoding. Faster and usually better at matching Indian localities. |

To use Google Maps:

1. In Google Cloud Console, create a project with billing enabled.
2. Enable the **Maps JavaScript API** and the **Geocoding API**.
3. Create an API key. Restrict it by **API** (those two APIs), not by HTTP referrer, because the requests come from the extension rather than a website.
4. Paste the key in ReMap settings, choose Google Maps and click **Save**.

Under Manifest V3 extension pages cannot load remote scripts, so the Google map runs in a sandboxed page (`src/sidepanel/google-sandbox.html`) inside the side panel and talks to it with `postMessage`.

## When a site changes its layout

Site markup changes from time to time. Each site's CSS selectors are in a single config object:

- `src/content/sites/magicbricks.js`
- `src/content/sites/99acres.js`

Each config has `cards` (one element per listing) and `fields` (`title`, `location`, `price`, `description`, `link`) inside a card. Selectors are tried in order. If no card selector matches, the extension falls back to a heuristic that finds headings like *"2 BHK Flat in …"* and grows each one out to the surrounding card. It also reads schema.org JSON-LD data when the page has it.

To check what the extension sees, open DevTools on the listing page, choose the ReMap extension from the console's JavaScript-context dropdown in the console, and run `ReMap.scan()`.

## Project layout

```
manifest.json
src/background.js            service worker: side panel, geocoding queue and cache
src/content/location.js      text → {locality, city} parser
src/content/sites/*.js       per-site selector configs
src/content/extract.js       card discovery, scanning, page highlighting
src/sidepanel/               side panel UI, Leaflet renderer, Google sandbox renderer
src/options/                 settings page
vendor/leaflet/              Leaflet 1.9.4 (bundled; BSD-2-Clause)
test/                        unit tests and an end-to-end test with mock pages
```

## Tests

```bash
npm test
```

```bash
npm run e2e
```

`npm test` runs the location-parser unit tests (Node 18+). `npm run e2e` loads the extension in Playwright's Chromium against mock 99acres/MagicBricks pages, with Nominatim and map tiles stubbed. It needs `playwright` installed.

## Privacy

ReMap reads only the listing pages you open it on. It sends locality names (never your data) to the geocoder you choose: Nominatim (OpenStreetMap) or Google. Settings and the location cache stay in your Chrome profile.
