/*
 * Location parsing helpers shared by the site adapters.
 * Turns listing text such as "3 BHK Flat for Sale in Sector 62, Noida"
 * into { locality: "Sector 62", city: "Noida" }.
 *
 * Loaded as a content script (attaches to globalThis.ReMap) and as a
 * CommonJS module in Node tests.
 */
(function (root) {
  'use strict';

  const KNOWN_CITIES = [
    'Mumbai', 'Navi Mumbai', 'Thane', 'Pune', 'Delhi', 'New Delhi', 'Noida', 'Greater Noida',
    'Gurgaon', 'Gurugram', 'Faridabad', 'Ghaziabad', 'Bangalore', 'Bengaluru', 'Hyderabad',
    'Secunderabad', 'Chennai', 'Kolkata', 'Ahmedabad', 'Gandhinagar', 'Surat', 'Vadodara',
    'Jaipur', 'Lucknow', 'Kanpur', 'Nagpur', 'Nashik', 'Indore', 'Bhopal', 'Chandigarh',
    'Mohali', 'Zirakpur', 'Panchkula', 'Kochi', 'Cochin', 'Thiruvananthapuram', 'Trivandrum',
    'Coimbatore', 'Madurai', 'Mysore', 'Mysuru', 'Mangalore', 'Visakhapatnam', 'Vizag',
    'Vijayawada', 'Bhubaneswar', 'Patna', 'Ranchi', 'Raipur', 'Dehradun', 'Goa', 'Panaji',
    'Ludhiana', 'Amritsar', 'Agra', 'Varanasi', 'Kalyan', 'Dombivli', 'Mira Road',
    'Vasai', 'Virar', 'Palghar', 'Panvel', 'Sonipat', 'Bhiwadi', 'Guwahati', 'Jodhpur',
    'Udaipur', 'Rajkot', 'Aurangabad', 'Kolhapur', 'Satara', 'Allahabad', 'Prayagraj', 'Meerut'
  ];
  const CITY_LOOKUP = new Map(KNOWN_CITIES.map(c => [c.toLowerCase(), c]));

  // Words that indicate a fragment is not a place name.
  const NOISE = /\b(\d+(\.\d+)?\s*(bhk|rk|sq\.?\s*ft|sqft|sq\.?\s*yards?|sq\.?\s*m|acres?|lacs?|lakhs?|cr|crores?)|₹|rs\.?\s*\d|for\s+(sale|rent|lease)|ready\s+to\s+move|under\s+construction|resale|new\s+booking|by\s+owner|by\s+dealer|by\s+builder|posted|verified|rera)\b/i;

  function clean(s) {
    return (s || '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,\-|:]+|[\s,\-|:.]+$/g, '')
      .trim();
  }

  function canonicalCity(name) {
    if (!name) return null;
    return CITY_LOOKUP.get(clean(name).toLowerCase()) || null;
  }

  function titleCase(s) {
    return s.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim();
  }

  /** Guess the search city from the page URL / document title. */
  function cityFromUrl(href) {
    if (!href) return null;
    let u;
    try { u = new URL(href); } catch (e) { return null; }
    for (const key of ['cityName', 'city', 'City']) {
      const v = u.searchParams.get(key);
      if (v && !/^\d+$/.test(v)) return canonicalCity(v) || titleCase(v.split(',')[0]);
    }
    const path = decodeURIComponent(u.pathname).toLowerCase();
    // 99acres: /property-for-sale-in-pune-ffid, /flats-in-wakad-pune-ffid
    // magicbricks: /property-for-sale-rent-in-Pune/residential-real-estate-Pune
    const m = path.match(/-in-([a-z0-9-]+?)(?:-ffid|-npxid|\/|$)/);
    if (m) {
      const parts = m[1].split('-');
      // Try longest known city suffix ("greater-noida", "navi-mumbai").
      for (let i = 0; i < parts.length; i++) {
        const cand = canonicalCity(parts.slice(i).join(' '));
        if (cand) return cand;
      }
      return titleCase(m[1]);
    }
    return null;
  }

  /** Find a known city mentioned anywhere in text (prefers the last mention). */
  function findCityInText(text) {
    if (!text) return null;
    const lower = text.toLowerCase();
    let best = null, bestIdx = -1;
    for (const [key, city] of CITY_LOOKUP) {
      const re = new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
      let m;
      while ((m = re.exec(lower))) {
        // Prefer later mentions, and longer names at the same position.
        if (m.index > bestIdx || (m.index === bestIdx && city.length > best.length)) {
          best = city; bestIdx = m.index;
        }
      }
    }
    return best;
  }

  function splitPlaceList(s) {
    return s.split(/\s*,\s*/).map(clean).filter(p => p && !NOISE.test(p) && p.length < 60);
  }

  /**
   * Parse a "<something> in <A>, <B>, <City>" style string.
   * Returns { locality, city } or null.
   */
  function parseInPhrase(text, cityHint) {
    if (!text) return null;
    // Take the text after the last " in " that is followed by something place-like.
    const re = /\b(?:in|at)\s+([A-Z0-9][^|•\n]*)/g;
    let m, last = null;
    while ((m = re.exec(text))) last = m[1];
    if (!last) return null;
    // Cut trailing clauses: " - ", "(", " near ", " for ".
    last = last.split(/\s+-\s+|\(|\s+near\s+|\s+for\s+|\s+with\s+|\s+by\s+/i)[0];
    const parts = splitPlaceList(last);
    if (!parts.length) return null;
    return fromParts(parts, cityHint);
  }

  function fromParts(parts, cityHint) {
    parts = parts.slice();
    let city = null;
    const lastCity = canonicalCity(parts[parts.length - 1]);
    if (lastCity) {
      city = lastCity;
      parts.pop();
    } else if (cityHint) {
      city = cityHint;
    }
    // Remove repeats of the city name.
    if (city) parts = parts.filter(p => p.toLowerCase() !== city.toLowerCase());
    if (!parts.length) return city ? { locality: null, city } : null;
    // Last remaining part is the most specific *locality* (earlier ones are often project names).
    const locality = parts[parts.length - 1];
    const sublocality = parts.length > 1 ? parts[parts.length - 2] : null;
    return { locality, sublocality, city };
  }

  /**
   * Main entry: given candidate strings (most reliable first), return the best
   * location guess { locality, sublocality, city, source }.
   */
  function extractLocation(texts, opts) {
    opts = opts || {};
    const cityHint = opts.cityHint || null;
    const list = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).map(t => String(t));

    // 1. "… in Locality, City"
    for (const t of list) {
      const r = parseInPhrase(t, cityHint);
      if (r && r.locality) return Object.assign(r, { source: t });
    }
    // 2. A plain "Locality, City" string (location lines on cards).
    // Prefer strings that name a known city; then any comma-separated list.
    for (const strict of [true, false]) {
      for (const t of list) {
        if (t.length > 80 || NOISE.test(t)) continue;
        const parts = splitPlaceList(t);
        if (!parts.length) continue;
        if (strict && !canonicalCity(parts[parts.length - 1])) continue;
        if (!strict && parts.length < 2 && !cityHint) continue;
        const r = fromParts(parts, cityHint);
        if (r && r.locality) return Object.assign(r, { source: t });
      }
    }
    // 3. "near <Landmark>"
    for (const t of list) {
      const m = t.match(/\bnear\s+([A-Z][\w .'&-]{2,40})/);
      if (m) {
        const city = findCityInText(t) || cityHint;
        return { locality: clean(m[1].split(/[,.]/)[0]), sublocality: null, city, source: t, approximate: true };
      }
    }
    // 4. City only.
    const city = list.map(findCityInText).find(Boolean) || cityHint;
    return city ? { locality: null, sublocality: null, city, source: null } : null;
  }

  /**
   * Build geocoder queries, most specific first. Each has the place name the
   * result must carry (`name`), so wrong guesses from the geocoder can be rejected.
   * Places are also tried without the city, because outlying towns
   * (e.g. Chevella, listed under "Hyderabad") aren't addressed as part of it.
   */
  function buildQueries(loc) {
    if (!loc) return [];
    const out = [];
    const tail = loc.city ? `, ${loc.city}` : '';
    const add = (q, name, extra) => {
      if (!out.some(x => x.q === q)) out.push(Object.assign({ q, name }, extra));
    };
    const { sublocality: sub, locality: lo, city } = loc;
    if (sub && lo) add(`${sub}, ${lo}${tail}, India`, sub);
    if (sub) add(`${sub}${tail}, India`, sub);
    if (lo) add(`${lo}${tail}, India`, lo);
    if (city && sub) add(`${sub}, India`, sub);
    if (city && lo) add(`${lo}, India`, lo);
    if (city) add(`${city}, India`, city, { cityOnly: true });
    return out;
  }

  const api = { extractLocation, buildQueries, cityFromUrl, findCityInText, canonicalCity, parseInPhrase };
  root.ReMap = Object.assign(root.ReMap || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
