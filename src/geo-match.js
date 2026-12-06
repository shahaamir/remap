/*
 * Checks that a geocoder result is really the place we asked for.
 * Geocoders return their best guess even when they don't know the place
 * (e.g. some street in Hyderabad for "Chevella, Hyderabad"), so each
 * candidate must (1) carry the expected name and (2) lie near the city.
 *
 * Used by the service worker (importScripts) and by Node tests.
 */
(function (root) {
  'use strict';

  const MAX_KM_FROM_CITY = 60; // covers outlying towns of a metro region (Chevella ≈ 35 km from Hyderabad)

  // Words that don't identify a place on their own.
  const GENERIC = new Set(('colony road rd street st main cross layout phase sector block society enclave extension ext ' +
    'area new old the al el of near highway hwy marg apartment apartments complex residency village india nagar ' +
    'city town east west north south').split(' '));

  function tokens(s) {
    return (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  }

  function significant(s) {
    return tokens(s).filter(t => !GENERIC.has(t) && (t.length > 2 || /^\d+$/.test(t)));
  }

  // Tolerate small spelling differences ("Hasnath"/"Hasnat", "Chevella"/"Chevela").
  function tokenMatch(a, b) {
    if (a === b) return true;
    if (/^\d+$/.test(a) || /^\d+$/.test(b)) return false;
    const n = Math.min(5, a.length, b.length);
    return n >= 4 && a.slice(0, n) === b.slice(0, n);
  }

  /** Does the candidate's own name contain the expected place name? */
  function nameMatches(expected, candidate) {
    const want = significant(expected);
    if (!want.length) return true; // nothing distinctive to check
    const have = tokens(candidate.name || (candidate.label || '').split(',')[0]);
    const hits = want.filter(w => have.some(h => tokenMatch(w, h))).length;
    return hits >= Math.ceil(want.length / 2);
  }

  function distanceKm(a, b) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /**
   * Choose the first acceptable candidate for a query.
   * query: { q, name, cityOnly }   centre: {lat,lng} of the city, or null
   * Returns { lat, lng, label, isRoad } or null.
   */
  function pick(candidates, query, centre) {
    const ok = (candidates || []).filter(c =>
      Number.isFinite(c.lat) && Number.isFinite(c.lng) &&
      nameMatches(query.name, c) &&
      (query.cityOnly || !centre || distanceKm(centre, c) <= MAX_KM_FROM_CITY));
    if (!ok.length) return null;
    const best = ok[0];
    if (!best.isRoad) return best;
    // A road comes back as separate stretches: use the middle of all matching stretches.
    const roads = ok.filter(c => c.isRoad);
    return {
      ...best,
      lat: roads.reduce((s, c) => s + c.lat, 0) / roads.length,
      lng: roads.reduce((s, c) => s + c.lng, 0) / roads.length
    };
  }

  const api = { nameMatches, distanceKm, pick, MAX_KM_FROM_CITY };
  root.ReMapGeo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
