const test = require('node:test');
const assert = require('node:assert');
const { pick, nameMatches, distanceKm } = require('../src/geo-match.js');
const { extractLocation, buildQueries } = require('../src/content/location.js');

const HYD = { lat: 17.385, lng: 78.4867 };

test('Chevella: rejects a Hyderabad-city guess, accepts the town', () => {
  const loc = extractLocation('Residential land / Plot in Chevella, Hyderabad');
  const qs = buildQueries(loc);
  assert.deepEqual(qs.map(x => x.q), ['Chevella, Hyderabad, India', 'Chevella, India', 'Hyderabad, India']);
  // Geocoder's guess for "Chevella, Hyderabad": some place in the city that isn't Chevella.
  const wrong = [{ lat: 17.39, lng: 78.49, name: 'Hyderabad', label: 'Hyderabad, Telangana' }];
  assert.equal(pick(wrong, qs[0], HYD), null);
  const town = [{ lat: 17.3067, lng: 78.1353, name: 'Chevella', label: 'Chevella, Ranga Reddy, Telangana' }];
  const hit = pick(town, qs[1], HYD);
  assert.ok(hit && hit.name === 'Chevella');
  assert.ok(distanceKm(HYD, hit) < 60);
});

test('rejects a same-named place far from the city', () => {
  const far = [{ lat: 13.0, lng: 77.5, name: 'Chevella', label: 'Chevella, elsewhere' }];
  assert.equal(pick(far, { q: 'Chevella, India', name: 'Chevella' }, HYD), null);
});

test('Al Hasnath Colony: tries the colony with the city, then the road (approximate)', () => {
  const loc = extractLocation(['Al Hasnath Colony, Old Mumbai Highway, Hyderabad']);
  const qs = buildQueries(loc).map(x => x.q);
  assert.deepEqual(qs.slice(0, 3), [
    'Al Hasnath Colony, Old Mumbai Highway, Hyderabad, India',
    'Al Hasnath Colony, Hyderabad, India',
    'Old Mumbai Highway, Hyderabad, India'
  ]);
  // A fuzzy match on "Colony" alone must not count.
  assert.equal(nameMatches('Al Hasnath Colony', { name: 'Sun City Colony' }), false);
  assert.equal(nameMatches('Al Hasnath Colony', { name: 'Al-Hasnat Colony' }), true);
  // Road stretches are averaged.
  const stretches = [
    { lat: 17.40, lng: 78.40, name: 'Old Mumbai Highway', isRoad: true },
    { lat: 17.36, lng: 78.30, name: 'Old Mumbai Highway', isRoad: true }
  ];
  const hit = pick(stretches, { q: 'Old Mumbai Highway, Hyderabad, India', name: 'Old Mumbai Highway' }, HYD);
  assert.ok(Math.abs(hit.lat - 17.38) < 1e-9 && hit.isRoad);
});

test('numbers must match exactly (Sector 62 is not Sector 63)', () => {
  assert.equal(nameMatches('Sector 62', { name: 'Sector 63' }), false);
  assert.equal(nameMatches('Sector 62', { name: 'Sector 62' }), true);
});
