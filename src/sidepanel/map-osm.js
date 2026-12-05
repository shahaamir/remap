/* Leaflet + OpenStreetMap renderer. Interface: setGroups(groups, fit), focus(key), destroy(). */
(function (root) {
  'use strict';

  function countIcon(n, approximate) {
    return L.divIcon({
      className: 'remap-count-marker' + (approximate ? ' is-approx' : ''),
      html: `<span>${Number(n)}</span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -14]
    });
  }

  function create(el, actions) {
    const map = L.map(el, { zoomControl: true }).setView([21.0, 78.0], 5); // India
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors'
    }).addTo(map);
    L.Icon.Default.imagePath = '../../vendor/leaflet/images/';

    const layer = L.featureGroup().addTo(map);
    const markers = new Map();

    function setGroups(groups, fit) {
      layer.clearLayers();
      markers.clear();
      for (const g of groups) {
        const m = L.marker([g.lat, g.lng], { icon: countIcon(g.listings.length, g.approximate), title: g.label });
        m.bindPopup(() => ReMapPopup.buildPopup(g, actions), { maxWidth: 280, maxHeight: 260 });
        m.addTo(layer);
        markers.set(g.key, m);
      }
      if (fit && groups.length) {
        map.fitBounds(layer.getBounds(), { padding: [30, 30], maxZoom: 15, animate: false });
      }
    }

    function focus(key) {
      const m = markers.get(key);
      if (!m) return;
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 14));
      m.openPopup();
    }

    function onUserMove(cb) {
      map.on('dragstart', cb);
      el.addEventListener('wheel', cb, { passive: true });
    }

    return {
      setGroups, focus, onUserMove,
      invalidate: () => map.invalidateSize(),
      destroy: () => map.remove()
    };
  }

  root.ReMapOsm = { create };
})(globalThis);
