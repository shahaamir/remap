'use strict';
const $ = id => document.getElementById(id);

function flash(text) {
  $('saved').textContent = text;
  setTimeout(() => { $('saved').textContent = ''; }, 2500);
}

function syncUi() {
  const google = document.querySelector('input[name=provider]:checked').value === 'google';
  $('google-box').style.opacity = google ? 1 : 0.5;
}

chrome.storage.sync.get({ provider: 'osm', googleApiKey: '', tiles: 'esri-street' }).then(s => {
  $('tiles').value = s.tiles;
  document.querySelector(`input[name=provider][value=${s.provider === 'google' ? 'google' : 'osm'}]`).checked = true;
  $('key').value = s.googleApiKey;
  syncUi();
});

document.querySelectorAll('input[name=provider]').forEach(r => r.addEventListener('change', syncUi));

$('save').addEventListener('click', async () => {
  const provider = document.querySelector('input[name=provider]:checked').value;
  const googleApiKey = $('key').value.trim();
  if (provider === 'google' && !googleApiKey) {
    flash('Enter an API key to use Google Maps.');
    $('saved').style.color = '#c92a2a';
    return;
  }
  $('saved').style.color = '';
  await chrome.storage.sync.set({ provider, googleApiKey, tiles: $('tiles').value });
  flash('Saved.');
});

$('clear').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'REMAP_CLEAR_CACHE' });
  flash(`Cleared ${r && r.removed || 0} cached locations.`);
});
