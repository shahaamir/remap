/*
 * Runs inside a sandboxed extension page (see manifest "sandbox"), which is
 * allowed to load the Google Maps JavaScript API. Talks to the side panel
 * through postMessage only.
 *
 *   panel -> sandbox: {type:'init', apiKey} | {type:'groups', groups, fit} | {type:'focus', key}
 *   sandbox -> panel: {type:'loaded'} | {type:'ready'} | {type:'error', message} | {type:'show', id} | {type:'open', url} | {type:'usermove'}
 */
(function () {
  'use strict';
  let map, info, markers = new Map(), pending = null, loading = false;
  const post = msg => parent.postMessage(msg, '*');

  function showError(message) {
    const el = document.getElementById('msg');
    el.textContent = message;
    el.style.display = 'flex';
    post({ type: 'error', message });
  }

  // Google calls this on invalid/unauthorized keys.
  window.gm_authFailure = () => showError('Google Maps rejected the API key. Check that the Maps JavaScript API is enabled and the key is not restricted to other referrers.');

  function load(apiKey) {
    if (loading) return;
    loading = true;
    window.__remapInit = () => {
      map = new google.maps.Map(document.getElementById('map'), {
        center: { lat: 21, lng: 78 }, zoom: 5, mapTypeControl: false, streetViewControl: false, fullscreenControl: false
      });
      info = new google.maps.InfoWindow();
      map.addListener('dragstart', () => post({ type: 'usermove' }));
      document.getElementById('map').addEventListener('wheel', () => post({ type: 'usermove' }), { passive: true });
      post({ type: 'ready' });
      if (pending) { setGroups(pending.groups, pending.fit); pending = null; }
    };
    const s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({ key: apiKey, callback: '__remapInit', region: 'IN' });
    s.async = true;
    s.onerror = () => showError('Could not load Google Maps. Check your network connection.');
    document.head.appendChild(s);
  }

  const actions = {
    show: id => post({ type: 'show', id }),
    open: url => post({ type: 'open', url })
  };

  function setGroups(groups, fit) {
    if (!map) { pending = { groups, fit }; return; }
    markers.forEach(m => m.setMap(null));
    markers.clear();
    const bounds = new google.maps.LatLngBounds();
    for (const g of groups) {
      const m = new google.maps.Marker({
        position: { lat: g.lat, lng: g.lng },
        map,
        title: g.label,
        label: g.listings.length > 1 ? { text: String(g.listings.length), color: '#fff', fontSize: '11px', fontWeight: '600' } : undefined,
        opacity: g.approximate ? 0.6 : 1
      });
      m.addListener('click', () => {
        info.setContent(ReMapPopup.buildPopup(g, actions));
        info.open({ map, anchor: m });
      });
      markers.set(g.key, m);
      bounds.extend(m.getPosition());
    }
    if (fit && groups.length) {
      map.fitBounds(bounds, 40);
      google.maps.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > 15) map.setZoom(15); });
    }
  }

  function focus(key) {
    const m = markers.get(key);
    if (!m) return;
    map.panTo(m.getPosition());
    if (map.getZoom() < 14) map.setZoom(14);
    google.maps.event.trigger(m, 'click');
  }

  post({ type: 'loaded' });

  window.addEventListener('message', e => {
    if (e.source !== parent) return;
    const msg = e.data || {};
    if (msg.type === 'init') load(msg.apiKey);
    else if (msg.type === 'groups') setGroups(msg.groups, msg.fit);
    else if (msg.type === 'focus' && map) focus(msg.key);
  });
})();
