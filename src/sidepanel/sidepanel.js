/*
 * Side panel controller: scans the active tab, geocodes listings via the
 * service worker, and renders them on the selected map provider.
 */
'use strict';

const SUPPORTED = /^https:\/\/([a-z0-9-]+\.)*(99acres\.com|magicbricks\.com)\//i;
const CONTENT_FILES = ['src/content/location.js', 'src/content/sites/99acres.js', 'src/content/sites/magicbricks.js', 'src/content/extract.js'];
const GEOCODE_CONCURRENCY = 4;

const $ = id => document.getElementById(id);
const state = {
  tabId: null,
  listings: [],
  geo: new Map(),       // listing id -> result | {pending:true} | {error}
  queryCache: new Map(), // queries key -> Promise<result>
  token: 0,
  activeId: null,
  userMoved: false,
  renderer: null,
  provider: null
};

// ---------------------------------------------------------------- renderers --
const actions = {
  show: id => highlight(id),
  open: url => chrome.tabs.create({ url }),
  notice: text => setStatus(text)
};

function googleRenderer(apiKey) {
  const frame = $('gmap');
  frame.hidden = false;
  $('map').hidden = true;
  let ready = false, queue = [];
  const send = m => (ready ? frame.contentWindow.postMessage(m, '*') : queue.push(m));
  const onMsg = e => {
    if (e.source !== frame.contentWindow) return;
    const m = e.data || {};
    if (m.type === 'loaded') frame.contentWindow.postMessage({ type: 'init', apiKey }, '*');
    else if (m.type === 'ready') { ready = true; queue.forEach(x => frame.contentWindow.postMessage(x, '*')); queue = []; }
    else if (m.type === 'error') setStatus(m.message);
    else if (m.type === 'show') highlight(m.id);
    else if (m.type === 'open' && /^https?:/.test(m.url)) chrome.tabs.create({ url: m.url });
    else if (m.type === 'usermove') state.userMoved = true;
  };
  window.addEventListener('message', onMsg);
  // (Re)load the sandbox; it announces itself with {type:'loaded'} and we reply with the key.
  frame.src = 'google-sandbox.html';
  return {
    setGroups: (groups, fit) => send({ type: 'groups', groups, fit }),
    focus: key => send({ type: 'focus', key }),
    invalidate: () => {},
    destroy: () => {
      window.removeEventListener('message', onMsg);
      frame.hidden = true;
      frame.src = 'about:blank';
    }
  };
}

function osmRenderer(tiles) {
  $('map').hidden = false;
  $('gmap').hidden = true;
  const r = ReMapOsm.create($('map'), actions, tiles);
  r.onUserMove(() => { state.userMoved = true; });
  return r;
}

async function setupRenderer() {
  const s = await chrome.storage.sync.get({ provider: 'osm', googleApiKey: '', tiles: 'esri-street' });
  const provider = s.provider === 'google' && s.googleApiKey.trim() ? 'google' : 'osm';
  if (state.renderer) state.renderer.destroy();
  state.provider = provider;
  state.renderer = provider === 'google' ? googleRenderer(s.googleApiKey.trim()) : osmRenderer(s.tiles);
  state.userMoved = false;
}

// ------------------------------------------------------------------- scanning --
function setStatus(text) { $('status').textContent = text; }

// ?tab=<id> pins the panel to one tab (used when the panel is opened as a normal page, e.g. in tests).
const pinnedTab = Number(new URLSearchParams(location.search).get('tab')) || null;

async function activeTab() {
  if (pinnedTab) return chrome.tabs.get(pinnedTab).catch(() => null);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function requestScan(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: 'REMAP_SCAN' });
  } catch (e) {
    // Content script not present (tab opened before install/update): inject it.
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    return chrome.tabs.sendMessage(tabId, { type: 'REMAP_SCAN' });
  }
}

async function scan({ keepView = false } = {}) {
  const token = ++state.token;
  const tab = await activeTab();
  state.tabId = tab ? tab.id : null;
  if (!tab || !SUPPORTED.test(tab.url || '')) {
    state.listings = [];
    render();
    setStatus('Not a supported page');
    showEmpty('Open a property search on 99acres or MagicBricks', 'ReMap reads the listings on the page and pins them on the map.');
    return;
  }
  setStatus('Reading listings…');
  let res;
  try {
    res = await requestScan(tab.id);
  } catch (e) {
    if (token !== state.token) return;
    setStatus('Could not read this page');
    showEmpty('Could not read this page', 'Reload the tab and press ↻. ' + (e.message || ''));
    return;
  }
  if (token !== state.token) return;
  const listings = (res && res.listings) || [];
  state.listings = listings;
  if (!keepView) state.userMoved = false;
  for (const l of listings) {
    if (l.geo) state.geo.set(l.id, { lat: l.geo.lat, lng: l.geo.lng, label: [l.location?.locality, l.location?.city].filter(Boolean).join(', ') || l.title, query: 'page data' });
  }
  if (!listings.length) {
    render();
    setStatus(`${res.site || 'Page'}: no listings found`);
    showEmpty('No listings found on this page', 'Scroll the results so they load, then press ↻. If this persists the site layout may have changed (see README).');
    return;
  }
  render();
  geocodeAll(token);
}

async function geocodeAll(token) {
  const todo = state.listings.filter(l => !state.geo.has(l.id) || state.geo.get(l.id).error);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const l = todo[i++];
      if (token !== state.token) return;
      if (!l.queries.length) { state.geo.set(l.id, { error: 'no location in text' }); scheduleRender(); continue; }
      state.geo.set(l.id, { pending: true });
      const key = state.provider + '|' + l.queries.map(x => x.q).join('|');
      if (!state.queryCache.has(key)) {
        state.queryCache.set(key, chrome.runtime.sendMessage({ type: 'REMAP_GEOCODE', queries: l.queries, city: l.location && l.location.city })
          .catch(e => ({ error: e.message })));
      }
      const r = await state.queryCache.get(key);
      if (r.error) state.queryCache.delete(key); // allow retry on next scan
      if (token !== state.token) return;
      state.geo.set(l.id, r);
      scheduleRender();
    }
  };
  await Promise.all(Array.from({ length: GEOCODE_CONCURRENCY }, worker));
  if (token === state.token) render(true);
}

// -------------------------------------------------------------------- render --
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function isApproximate(l, r) {
  return !l.location || !l.location.locality || !!r.approximate;
}

function buildGroups() {
  const groups = new Map();
  for (const l of state.listings) {
    const r = state.geo.get(l.id);
    if (!r || r.pending || r.error || !Number.isFinite(r.lat)) continue;
    const key = r.lat.toFixed(5) + ',' + r.lng.toFixed(5);
    if (!groups.has(key)) {
      const label = l.location && l.location.locality
        ? [l.location.locality, l.location.city].filter(Boolean).join(', ')
        : (l.location && l.location.city) || r.label;
      groups.set(key, { key, lat: r.lat, lng: r.lng, label, approximate: isApproximate(l, r), listings: [] });
    }
    groups.get(key).listings.push({ id: l.id, title: l.title, price: l.price, url: l.url });
  }
  return [...groups.values()];
}

function groupKeyFor(id) {
  const r = state.geo.get(id);
  return r && Number.isFinite(r.lat) ? r.lat.toFixed(5) + ',' + r.lng.toFixed(5) : null;
}

function render(final) {
  const groups = buildGroups();
  if (state.renderer) state.renderer.setGroups(groups, !state.userMoved);

  const total = state.listings.length;
  const located = state.listings.filter(l => { const r = state.geo.get(l.id); return r && Number.isFinite(r.lat); }).length;
  const pending = state.listings.filter(l => { const r = state.geo.get(l.id); return !r || r.pending; }).length;
  $('progress-bar').style.width = total && pending ? `${Math.round(100 * (total - pending) / total)}%` : '0';
  if (total) {
    setStatus(pending
      ? `Locating ${total - pending}/${total}…`
      : `${located}/${total} listings mapped · ${state.provider === 'google' ? 'Google' : 'Free map'}`);
  }
  if (!total) return;

  const list = $('list');
  list.textContent = '';
  const mapped = [], unmapped = [];
  for (const l of state.listings) {
    const r = state.geo.get(l.id);
    (r && r.error ? unmapped : mapped).push(l);
  }
  const addSection = (title, items) => {
    if (!items.length) return;
    const h = document.createElement('div');
    h.className = 'section';
    h.textContent = title;
    list.appendChild(h);
    for (const l of items) list.appendChild(row(l));
  };
  addSection(`Listings (${mapped.length})`, mapped);
  addSection(`Couldn't locate (${unmapped.length})`, unmapped);
}

function row(l) {
  const r = state.geo.get(l.id) || {};
  const el = document.createElement('div');
  el.className = 'row' + (l.id === state.activeId ? ' active' : '');
  const dot = document.createElement('div');
  dot.className = 'dot';
  dot.textContent = r.pending || !state.geo.has(l.id) ? '…' : r.error ? '✕' : isApproximate(l, r) ? '≈' : '📍';
  dot.title = r.error ? `Not found: ${r.error}`
    : r.query ? [`Found: ${r.label || '?'}`, `Searched: ${r.query}`, r.why ? `Approximate: ${r.why}` : ''].filter(Boolean).join('\n')
    : 'Locating…';
  const body = document.createElement('div');
  body.className = 'body';
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = l.title;
  t.title = l.title;
  const meta = document.createElement('div');
  meta.className = 'meta';
  if (l.price) {
    const p = document.createElement('span');
    p.className = 'price';
    p.textContent = l.price;
    meta.appendChild(p);
  }
  const w = document.createElement('span');
  w.className = 'where';
  w.textContent = l.location ? [l.location.sublocality, l.location.locality, l.location.city].filter(Boolean).join(', ') : 'no location found';
  meta.appendChild(w);
  body.append(t, meta);
  el.append(dot, body);
  el.addEventListener('click', () => {
    state.activeId = l.id;
    const key = groupKeyFor(l.id);
    if (key && state.renderer) { state.userMoved = true; state.renderer.focus(key); }
    highlight(l.id);
    document.querySelectorAll('.row.active').forEach(x => x.classList.remove('active'));
    el.classList.add('active');
  });
  return el;
}

function showEmpty(title, text) {
  const list = $('list');
  list.textContent = '';
  const d = document.createElement('div');
  d.className = 'empty';
  const s = document.createElement('strong');
  s.textContent = title;
  d.append(s, document.createTextNode(text));
  list.appendChild(d);
  $('progress-bar').style.width = '0';
}

function highlight(id) {
  if (state.tabId == null) return;
  chrome.tabs.sendMessage(state.tabId, { type: 'REMAP_HIGHLIGHT', id }).catch(() => {});
}

// -------------------------------------------------------------------- events --
let rescanTimer = null;
function rescanSoon(opts) {
  clearTimeout(rescanTimer);
  rescanTimer = setTimeout(() => scan(opts), 400);
}

$('rescan').addEventListener('click', () => { state.userMoved = false; scan(); });
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

chrome.tabs.onActivated.addListener(() => { state.userMoved = false; rescanSoon(); });
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (tabId === state.tabId && (info.status === 'complete' || info.url)) { state.userMoved = false; rescanSoon(); }
});
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'REMAP_PAGE_CHANGED' && sender.tab && sender.tab.id === state.tabId) rescanSoon({ keepView: true });
});
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync' || !(changes.provider || changes.googleApiKey || changes.tiles)) return;
  if (!changes.provider && !changes.googleApiKey) { await setupRenderer(); render(); return; } // style only
  await setupRenderer();
  state.geo.clear();
  state.queryCache.clear();
  scan();
});
new ResizeObserver(() => state.renderer && state.renderer.invalidate()).observe($('map-wrap'));

(async () => {
  await setupRenderer();
  scan();
})();
