/*
 * Service worker: opens the side panel on toolbar click and geocodes
 * locations (OpenStreetMap Nominatim/Photon or Google), with a persistent cache.
 * Every geocoder answer is checked (name + distance from the city) before use.
 */
'use strict';
importScripts('geo-match.js');

const NOMINATIM_INTERVAL_MS = 1100; // Nominatim usage policy: max 1 request/second
const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;
const CANDIDATES = 5;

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

// ---- Cache (raw candidate lists per query) ----------------------------------------
const cacheKey = (provider, q) => `geo2:${provider}:${q.toLowerCase()}`;

async function cacheGet(provider, q) {
  const k = cacheKey(provider, q);
  const v = (await chrome.storage.local.get(k))[k];
  return v && Date.now() - v.t < CACHE_TTL_MS ? v.candidates : undefined;
}

function cacheSet(provider, q, candidates) {
  return chrome.storage.local.set({ [cacheKey(provider, q)]: { t: Date.now(), candidates } });
}

// ---- Providers: each returns [{lat, lng, name, label, isRoad}] ----------------------
let nominatimChain = Promise.resolve();
let lastNominatimAt = 0;

function nominatim(q) {
  // Serialize all requests and space them out.
  const run = async () => {
    const wait = lastNominatimAt + NOMINATIM_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNominatimAt = Date.now();
    const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
      q, format: 'jsonv2', limit: String(CANDIDATES), countrycodes: 'in'
    });
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if (res.status === 403 || res.status === 429) {
      const e = new Error(`Nominatim HTTP ${res.status}`);
      e.blocked = true;
      throw e;
    }
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const data = await res.json();
    return data.map(d => ({
      lat: +d.lat, lng: +d.lon, name: d.name || '', label: d.display_name,
      isRoad: d.category === 'highway'
    }));
  };
  const p = nominatimChain.then(run, run);
  nominatimChain = p.catch(() => {});
  return p;
}

// Photon: OSM-based geocoder used when Nominatim refuses our requests.
async function photon(q) {
  const url = 'https://photon.komoot.io/api/?' + new URLSearchParams({ q, limit: String(CANDIDATES), lang: 'en', bbox: '68,6,98,37' });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const data = await res.json();
  return (data.features || []).map(f => {
    const p = f.properties || {};
    const [lng, lat] = f.geometry.coordinates;
    return {
      lat, lng, name: p.name || p.street || '',
      label: [p.name, p.district, p.city || p.county, p.state].filter(Boolean).join(', '),
      isRoad: p.osm_key === 'highway'
    };
  });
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
  if (data.status === 'ZERO_RESULTS') return [];
  if (data.status !== 'OK') throw new Error(`Google: ${data.status}${data.error_message ? ' – ' + data.error_message : ''}`);
  return data.results.filter(r => !r.types.includes('country')).map(r => ({
    lat: r.geometry.location.lat, lng: r.geometry.location.lng,
    name: r.address_components[0] ? r.address_components[0].long_name : '',
    label: r.formatted_address,
    isRoad: r.types.includes('route')
  }));
}

async function candidatesFor(q, settings) {
  const cached = await cacheGet(settings.provider, q);
  if (cached !== undefined) return cached;
  const list = settings.provider === 'google' ? await google(q, settings.key) : await osmGeocode(q);
  await cacheSet(settings.provider, q, list);
  return list;
}

// ---- Geocode one listing location ------------------------------------------------
async function cityCentre(city, settings) {
  if (!city) return null;
  try {
    return ReMapGeo.pick(await candidatesFor(`${city}, India`, settings), { name: city, cityOnly: true }, null);
  } catch (e) {
    return null;
  }
}

/**
 * queries: [{q, name, cityOnly}] most specific first (see buildQueries).
 * Returns {lat, lng, label, query, approximate} or {error}.
 */
async function geocode(queries, city) {
  const settings = await getSettings();
  const centre = await cityCentre(city, settings);
  let lastError = null;
  for (const query of queries) {
    try {
      const hit = query.cityOnly ? centre : ReMapGeo.pick(await candidatesFor(query.q, settings), query, centre);
      if (hit) {
        return {
          lat: hit.lat, lng: hit.lng, label: hit.label, query: query.q, provider: settings.provider,
          approximate: !!query.cityOnly || !!hit.isRoad,
          why: query.cityOnly ? 'only the city was found' : hit.isRoad ? 'matched a road; pin is along the road' : null
        };
      }
    } catch (e) {
      lastError = e.message;
    }
  }
  return { error: lastError || 'not found', provider: settings.provider };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'REMAP_GEOCODE') {
    geocode(msg.queries || [], msg.city || null).then(sendResponse, e => sendResponse({ error: String(e) }));
    return true; // async response
  }
  if (msg && msg.type === 'REMAP_CLEAR_CACHE') {
    chrome.storage.local.get(null).then(all => {
      const keys = Object.keys(all).filter(k => k.startsWith('geo'));
      return chrome.storage.local.remove(keys).then(() => sendResponse({ removed: keys.length }));
    });
    return true;
  }
  return false;
});

// Drop entries from the old cache format (unchecked single results).
chrome.storage.local.get(null).then(all => {
  const old = Object.keys(all).filter(k => k.startsWith('geo:'));
  if (old.length) chrome.storage.local.remove(old);
});
