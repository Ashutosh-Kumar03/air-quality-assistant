'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/index');

const goodProfile = {
  hasChild: true, hasElderly: false, hasRespiratory: false,
  hasPurifier: false, exercisesOutdoors: false, commute: 'car',
};

const fakeAqi = {
  async getAirQualityForCity(city) {
    if (city === 'Nowhere') {
      const err = new Error('City not found. Try a different spelling.');
      err.status = 404;
      throw err;
    }
    return {
      place: { name: 'Delhi', region: 'Delhi', country: 'India' },
      air: { aqi: 220, pm25: 120, pm10: 180, time: '2026-11-28T10:00' },
    };
  },
  async getAirQuality() {
    return { aqi: 90, pm25: 30, pm10: 50, time: '2026-11-28T10:00' };
  },
};

const fakeAi = {
  async generatePlan() {
    return { source: 'ai', summary: 'Test plan', steps: [{ when: 'Today', text: 'a', why: 'b' }] };
  },
};

let server;
let base;

test.before(async () => {
  const app = createApp({ aqiService: fakeAqi, aiService: fakeAi });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => {
  server.close();
});

function post(body, raw) {
  return fetch(base + '/api/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: raw !== undefined ? raw : JSON.stringify(body),
  });
}

test('health endpoint returns ok', async () => {
  const res = await fetch(base + '/api/health');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { status: 'ok' });
});

test('security headers are set', async () => {
  const res = await fetch(base + '/api/health');
  assert.ok(res.headers.get('content-security-policy'));
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('x-powered-by'), null);
});

test('assist returns place, air, risk and plan', async () => {
  const res = await post({ city: 'Delhi', profile: goodProfile });
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.place.name, 'Delhi');
  assert.strictEqual(data.air.aqi, 220);
  assert.strictEqual(data.plan.source, 'ai');
  assert.ok(data.risk.actions.length > 0);
});

test('assist works with coordinates', async () => {
  const res = await post({ latitude: 28.6, longitude: 77.2, profile: goodProfile });
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.place.name, 'Your location');
});

test('missing city and coordinates gives 400', async () => {
  const res = await post({ profile: goodProfile });
  assert.strictEqual(res.status, 400);
});

test('invalid commute gives 400', async () => {
  const res = await post({ city: 'Delhi', profile: { ...goodProfile, commute: 'rocket' } });
  assert.strictEqual(res.status, 400);
});

test('broken JSON gives 400', async () => {
  const res = await post(null, '{not json');
  assert.strictEqual(res.status, 400);
});

test('city not found gives 404 with message', async () => {
  const res = await post({ city: 'Nowhere', profile: goodProfile });
  assert.strictEqual(res.status, 404);
  const data = await res.json();
  assert.ok(data.error.includes('City not found'));
});

test('oversized body gives 413', async () => {
  const res = await post({ city: 'x'.repeat(20000), profile: goodProfile });
  assert.strictEqual(res.status, 413);
});