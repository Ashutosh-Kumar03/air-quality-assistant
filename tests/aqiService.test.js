'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createAqiService, CACHE_TTL_MS } = require('../server/aqiService');

/** Builds a fake fetch that returns given JSON and counts calls. */
function makeFetch(body, ok = true, status = 200) {
  const fn = async () => {
    fn.calls += 1;
    return { ok, status, json: async () => body };
  };
  fn.calls = 0;
  return fn;
}

const geoBody = {
  results: [{ name: 'Delhi', admin1: 'Delhi', country: 'India', latitude: 28.65, longitude: 77.23 }],
};
const aqBody = { current: { us_aqi: 180, pm2_5: 95.2, pm10: 140.1, time: '2026-11-28T10:00' } };

test('geocodeCity returns place details', async () => {
  const svc = createAqiService({ fetchFn: makeFetch(geoBody) });
  const place = await svc.geocodeCity('Delhi');
  assert.strictEqual(place.name, 'Delhi');
  assert.strictEqual(place.latitude, 28.65);
});

test('geocodeCity rejects bad input with 400', async () => {
  const svc = createAqiService({ fetchFn: makeFetch(geoBody) });
  await assert.rejects(() => svc.geocodeCity('a'), { status: 400 });
  await assert.rejects(() => svc.geocodeCity(123), { status: 400 });
});

test('geocodeCity gives 404 when city is not found', async () => {
  const svc = createAqiService({ fetchFn: makeFetch({}) });
  await assert.rejects(() => svc.geocodeCity('Nowhereville'), { status: 404 });
});

test('getAirQuality returns aqi and particles', async () => {
  const svc = createAqiService({ fetchFn: makeFetch(aqBody) });
  const air = await svc.getAirQuality(28.65, 77.23);
  assert.strictEqual(air.aqi, 180);
  assert.strictEqual(air.pm25, 95.2);
});

test('getAirQuality validates coordinates', async () => {
  const svc = createAqiService({ fetchFn: makeFetch(aqBody) });
  await assert.rejects(() => svc.getAirQuality(200, 10), { status: 400 });
  await assert.rejects(() => svc.getAirQuality(10, 'x'), { status: 400 });
});

test('upstream failure gives 502', async () => {
  const svc = createAqiService({ fetchFn: makeFetch({}, false, 500) });
  await assert.rejects(() => svc.getAirQuality(10, 10), { status: 502 });
});

test('missing aqi in response gives 502', async () => {
  const svc = createAqiService({ fetchFn: makeFetch({ current: {} }) });
  await assert.rejects(() => svc.getAirQuality(10, 10), { status: 502 });
});

test('second call within 10 minutes uses cache', async () => {
  const f = makeFetch(aqBody);
  const svc = createAqiService({ fetchFn: f, now: () => 1000 });
  await svc.getAirQuality(28.65, 77.23);
  await svc.getAirQuality(28.65, 77.23);
  assert.strictEqual(f.calls, 1);
});

test('cache expires after 10 minutes', async () => {
  const f = makeFetch(aqBody);
  let t = 1000;
  const svc = createAqiService({ fetchFn: f, now: () => t });
  await svc.getAirQuality(28.65, 77.23);
  t += CACHE_TTL_MS + 1;
  await svc.getAirQuality(28.65, 77.23);
  assert.strictEqual(f.calls, 2);
});