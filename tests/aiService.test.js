'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createAiService, normalizeAiPlan } = require('../server/aiService');
const { assessRisk, validateProfile } = require('../server/riskEngine');

const quietLogger = { error: () => {} };

const rawProfile = {
  hasChild: true, hasElderly: false, hasRespiratory: false,
  hasPurifier: true, exercisesOutdoors: true, commute: 'car',
};
const profile = validateProfile(rawProfile);
const air = { aqi: 220, pm25: 120, pm10: 180, time: '2026-11-28T10:00' };
const place = { name: 'Delhi', country: 'India' };
const risk = assessRisk(air.aqi, rawProfile);
const context = { place, air, risk, profile };

function aiResponse(obj) {
  return { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] };
}

function makeFetch(body, ok = true, status = 200) {
  const fn = async (url, options) => {
    fn.calls.push({ url, options });
    return { ok, status, json: async () => body };
  };
  fn.calls = [];
  return fn;
}

const goodPlan = {
  summary: 'Air is unhealthy today.',
  steps: [
    { when: 'Morning', text: 'Keep kids indoors.', why: 'Children breathe faster.' },
    { when: 'Evening', text: 'Run the purifier.', why: 'It removes fine particles.' },
  ],
};

test('no api key returns rule-based plan', async () => {
  const f = makeFetch({});
  const svc = createAiService({ fetchFn: f, apiKey: '', logger: quietLogger });
  const plan = await svc.generatePlan(context);
  assert.strictEqual(plan.source, 'rules');
  assert.strictEqual(f.calls.length, 0);
  assert.strictEqual(plan.steps.length, risk.actions.length);
});

test('valid AI response returns ai plan', async () => {
  const svc = createAiService({ fetchFn: makeFetch(aiResponse(goodPlan)), apiKey: 'k', logger: quietLogger });
  const plan = await svc.generatePlan(context);
  assert.strictEqual(plan.source, 'ai');
  assert.strictEqual(plan.steps.length, 2);
});

test('api key is sent in header, not in url', async () => {
  const f = makeFetch(aiResponse(goodPlan));
  const svc = createAiService({ fetchFn: f, apiKey: 'secret-key', logger: quietLogger });
  await svc.generatePlan(context);
  assert.ok(!f.calls[0].url.includes('secret-key'));
  assert.strictEqual(f.calls[0].options.headers['x-goog-api-key'], 'secret-key');
});

test('http error falls back to rules', async () => {
  const svc = createAiService({ fetchFn: makeFetch({}, false, 500), apiKey: 'k', logger: quietLogger });
  const plan = await svc.generatePlan(context);
  assert.strictEqual(plan.source, 'rules');
});

test('invalid JSON from AI falls back to rules', async () => {
  const bad = { candidates: [{ content: { parts: [{ text: 'not json' }] } }] };
  const svc = createAiService({ fetchFn: makeFetch(bad), apiKey: 'k', logger: quietLogger });
  const plan = await svc.generatePlan(context);
  assert.strictEqual(plan.source, 'rules');
});

test('network failure falls back to rules', async () => {
  const failing = async () => { throw new Error('offline'); };
  const svc = createAiService({ fetchFn: failing, apiKey: 'k', logger: quietLogger });
  const plan = await svc.generatePlan(context);
  assert.strictEqual(plan.source, 'rules');
});

test('normalizeAiPlan rejects empty or wrong shape', () => {
  assert.strictEqual(normalizeAiPlan(null), null);
  assert.strictEqual(normalizeAiPlan({ summary: 'x', steps: [] }), null);
  assert.strictEqual(normalizeAiPlan({ steps: [{ text: 'a', why: 'b' }] }), null);
});

test('normalizeAiPlan fixes unknown time and limits steps and length', () => {
  const many = Array.from({ length: 10 }, () => ({ when: 'Midnight', text: 'a'.repeat(1000), why: 'b' }));
  const plan = normalizeAiPlan({ summary: 'ok', steps: many });
  assert.strictEqual(plan.steps.length, 6);
  assert.strictEqual(plan.steps[0].when, 'Today');
  assert.strictEqual(plan.steps[0].text.length, 400);
});