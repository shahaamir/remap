/* Leaflet + OpenStreetMap renderer. Interface: setGroups(groups, fit), focus(key), destroy(). */
(function (root) {
  'use strict';

  const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com" target="_blank">Esri</a> &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community';
  const DEFAULT_TILES = 'esri-street';
  const TILE_SOURCES = {
    'esri-street': {
      label: 'Street map (Esri)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      options: { maxZoom: 19, attribution: ESRI_ATTR }
    },
    'esri-satellite': {
      label: 'Satellite (Esri)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: { maxZoom: 19, attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, and the GIS user community' }
    },
    'carto': {
      label: 'Light map (CARTO)',
      url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      options: { subdomains: 'abcd', maxZoom: 20, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank">CARTO</a>' }
    }
  };

  function countIcon(n, approximate) {
    return L.divIcon({
      className: 'remap-count-marker' + (approximate ? ' is-approx' : ''),
      html: `<span>${Number(n)}</span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -14]
    });
  }

  function create(el, actions, tileId) {
    const map = L.map(el, { zoomControl: true }).setView([21.0, 78.0], 5); // India
    // Free tile sources that work from an extension page (no Referer, no key).
    // OSM's own tile servers block extension pages, so they are not offered.
    const src = TILE_SOURCES[tileId] || TILE_SOURCES[DEFAULT_TILES];
    let tileErrors = 0;
    L.tileLayer(src.url, src.options).on('tileerror', () => {
      if (++tileErrors === 5 && actions.notice) actions.notice('Map tiles failed to load. Try another map style in ⚙ Settings.');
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

  root.ReMapOsm = { create, TILE_SOURCES, DEFAULT_TILES };
})(globalThis);
