const test = require('node:test');
const assert = require('node:assert');
const { extractLocation, buildQueries, cityFromUrl } = require('../src/content/location.js');

test('MagicBricks-style title', () => {
  const r = extractLocation('3 BHK Flat for Sale in Sector 62, Noida');
  assert.equal(r.locality, 'Sector 62');
  assert.equal(r.city, 'Noida');
});

test('99acres-style title', () => {
  const r = extractLocation('2 BHK Apartment in Wakad, Pune');
  assert.equal(r.locality, 'Wakad');
  assert.equal(r.city, 'Pune');
});

test('project + locality + city', () => {
  const r = extractLocation('2 BHK Flat for Sale in Godrej Woods, Sector 43, Noida');
  assert.equal(r.locality, 'Sector 43');
  assert.equal(r.sublocality, 'Godrej Woods');
  assert.equal(r.city, 'Noida');
  assert.deepEqual(buildQueries(r).map(x => x.q), [
    'Godrej Woods, Sector 43, Noida, India',
    'Godrej Woods, Noida, India',
    'Sector 43, Noida, India',
    'Godrej Woods, India',
    'Sector 43, India',
    'Noida, India'
  ]);
  assert.equal(buildQueries(r)[2].name, 'Sector 43');
  assert.ok(buildQueries(r).at(-1).cityOnly);
});

test('multi-word city', () => {
  const r = extractLocation('4 BHK Villa for Sale in Sector 150, Greater Noida');
  assert.equal(r.city, 'Greater Noida');
  assert.equal(r.locality, 'Sector 150');
});

test('city hint when title lacks city', () => {
  const r = extractLocation('1 BHK Flat for Rent in Baner', { cityHint: 'Pune' });
  assert.equal(r.locality, 'Baner');
  assert.equal(r.city, 'Pune');
});

test('falls back to plain location line', () => {
  const r = extractLocation(['Lodha Amara', 'Kolshet Road, Thane']);
  assert.equal(r.locality, 'Kolshet Road');
  assert.equal(r.city, 'Thane');
});

test('trailing clauses are dropped', () => {
  const r = extractLocation('3 BHK Apartment in Whitefield, Bangalore - Ready to move');
  assert.equal(r.locality, 'Whitefield');
  assert.equal(r.city, 'Bangalore');
});

test('near landmark fallback', () => {
  const r = extractLocation('Spacious flat near Phoenix Mall with parking. Located in prime area of Pune.');
  assert.ok(r.city === 'Pune');
});

test('city from URLs', () => {
  assert.equal(cityFromUrl('https://www.99acres.com/property-for-sale-in-pune-ffid'), 'Pune');
  assert.equal(cityFromUrl('https://www.99acres.com/flats-in-greater-noida-ffid'), 'Greater Noida');
  assert.equal(cityFromUrl('https://www.magicbricks.com/property-for-sale/residential-real-estate?bedroom=2&cityName=Mumbai'), 'Mumbai');
  assert.equal(cityFromUrl('https://www.magicbricks.com/property-for-sale-rent-in-Hyderabad/residential-real-estate-Hyderabad'), 'Hyderabad');
});
