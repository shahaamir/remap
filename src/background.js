/*
 * Service worker: opens the side panel on toolbar click and geocodes
 * location queries (OpenStreetMap Nominatim or Google), with a persistent cache.
 */
'use strict';

const NOMINATIM_INTERVAL_MS = 1100; // Nominatim usage policy: max 1 request/second
const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;
const NEGATIVE_TTL_MS = 2 * 24 * 3600 * 1000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
});

async function getSettings() {
  const s = await chrome.storage.sync.get({ provider: 'osm', googleApiKey: '' });
  const useGoogle = s.provider === 'google' && s.googleApiKey.trim();
  return { provider: useGoogle ? 'google' : 'osm', key: s.googleApiKey.trim() };
}

// ---- Cache ------------------------------------------------------------------
const cacheKey = (provider, q) => `geo:${provider}:${q.toLowerCase()}`;

async function cacheGet(provider, q) {
  const k = cacheKey(provider, q);
  const v = (await chrome.storage.local.get(k))[k];
  if (!v) return undefined;
  const ttl = v.result ? CACHE_TTL_MS : NEGATIVE_TTL_MS;
  return Date.now() - v.t < ttl ? v.result : undefined;
}

function cacheSet(provider, q, result) {
  return chrome.storage.local.set({ [cacheKey(provider, q)]: { t: Date.now(), result } });
}

// ---- Providers ----------------------------------------------------------------
let nominatimChain = Promise.resolve();
let lastNominatimAt = 0;

function nominatim(q) {
  // Serialize all requests and space them out.
  const run = async () => {
    const wait = lastNominatimAt + NOMINATIM_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNominatimAt = Date.now();
    const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
      q, format: 'jsonv2', limit: '1', countrycodes: 'in'
    });
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if (res.status === 403 || res.status === 429) {
      const e = new Error(`Nominatim HTTP ${res.status}`);
      e.blocked = true;
      throw e;
    }
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const data = await res.json();
    if (!data.length) return null;
    return { lat: +data[0].lat, lng: +data[0].lon, label: data[0].display_name };
  };
  const p = nominatimChain.then(run, run);
  nominatimChain = p.catch(() => {});
  return p;
}

// Photon: OSM-based geocoder used when Nominatim refuses our requests.
async function photon(q) {
  const url = 'https://photon.komoot.io/api/?' + new URLSearchParams({ q, limit: '1', lang: 'en', bbox: '68,6,98,37' });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const data = await res.json();
  const f = data.features && data.features[0];
  if (!f) return null;
  const [lng, lat] = f.geometry.coordinates;
  const p = f.properties || {};
  if (p.type === 'country') return null;
  return { lat, lng, label: [p.name, p.city || p.county, p.state].filter(Boolean).join(', ') };
}

let nominatimBlocked = false;

async function osmGeocode(q) {
  if (!nominatimBlocked) {
    try {
      return await nominatim(q);
    } catch (e) {
      if (!e.blocked) throw e;
      nominatimBlocked = true; // stay on Photon until the service worker restarts
    }
  }
  try {
    return await photon(q);
  } catch (e) {
    throw new Error('geocoder blocked or unavailable (' + e.message + ')');
  }
}

async function google(q, key) {
  const url = 'https://maps.googleapis.com/maps/api/geocode/json?' + new URLSearchParams({
    address: q, region: 'in', components: 'country:IN', key
  });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google HTTP ${res.status}`);
  const data = await res.json();
  if (data.status === 'ZERO_RESULTS') return null;
  if (data.status !== 'OK') throw new Error(`Google: ${data.status}${data.error_message ? ' – ' + data.error_message : ''}`);
  const r = data.results[0];
  // A country-level match is useless on a city map.
  if (r.types.includes('country')) return null;
  return { lat: r.geometry.location.lat, lng: r.geometry.location.lng, label: r.formatted_address };
}

async function geocodeOne(q, settings) {
  const cached = await cacheGet(settings.provider, q);
  if (cached !== undefined) return cached;
  const result = settings.provider === 'google' ? await google(q, settings.key) : await osmGeocode(q);
  await cacheSet(settings.provider, q, result);
  return result;
}

/** Try queries in order (most specific first); report which level matched. */
async function geocode(queries) {
  const settings = await getSettings();
  let lastError = null;
  for (let i = 0; i < queries.length; i++) {
    try {
      const r = await geocodeOne(queries[i], settings);
      if (r) return { ...r, query: queries[i], provider: settings.provider };
    } catch (e) {
      lastError = e.message;
    }
  }
  return { error: lastError || 'not found', provider: settings.provider };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'REMAP_GEOCODE') {
    geocode(msg.queries || []).then(sendResponse, e => sendResponse({ error: String(e) }));
    return true; // async response
  }
  if (msg && msg.type === 'REMAP_CLEAR_CACHE') {
    chrome.storage.local.get(null).then(all => {
      const keys = Object.keys(all).filter(k => k.startsWith('geo:'));
      return chrome.storage.local.remove(keys).then(() => sendResponse({ removed: keys.length }));
    });
    return true;
  }
  return false;
});
