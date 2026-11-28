'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { assessRisk, getLevelIndex, validateProfile } = require('../server/riskEngine');

const baseProfile = {
  hasChild: false,
  hasElderly: false,
  hasRespiratory: false,
  hasPurifier: false,
  exercisesOutdoors: false,
  commute: 'walk',
};

const ids = (result) => result.actions.map((a) => a.id);

test('getLevelIndex maps AQI to correct band', () => {
  assert.strictEqual(getLevelIndex(30), 0);
  assert.strictEqual(getLevelIndex(100), 1);
  assert.strictEqual(getLevelIndex(180), 3);
  assert.strictEqual(getLevelIndex(450), 5);
});

test('good air gives the enjoy outdoors action', () => {
  const r = assessRisk(30, baseProfile);
  assert.strictEqual(r.level, 'good');
  assert.ok(ids(r).includes('enjoy_outdoors'));
});

test('sensitive household gets one level stricter', () => {
  const normal = assessRisk(120, baseProfile);
  const withChild = assessRisk(120, { ...baseProfile, hasChild: true });
  assert.strictEqual(normal.level, 'unhealthy_sensitive');
  assert.strictEqual(withChild.level, 'unhealthy');
});

test('good air is never bumped up for sensitive households', () => {
  const r = assessRisk(30, { ...baseProfile, hasElderly: true });
  assert.strictEqual(r.level, 'good');
});

test('severe smog moves outdoor exercise indoors', () => {
  const r = assessRisk(250, { ...baseProfile, exercisesOutdoors: true });
  assert.ok(ids(r).includes('move_workout_indoors'));
});

test('purifier owner gets run_purifier, others get hacks', () => {
  const withP = assessRisk(220, { ...baseProfile, hasPurifier: true });
  const without = assessRisk(220, baseProfile);
  assert.ok(ids(withP).includes('run_purifier'));
  assert.ok(ids(without).includes('no_purifier_hacks'));
});

test('car commuter gets recirculation advice in smog', () => {
  const r = assessRisk(220, { ...baseProfile, commute: 'car' });
  assert.ok(ids(r).includes('car_recirculate'));
});

test('invalid aqi throws', () => {
  assert.throws(() => assessRisk(-5, baseProfile));
  assert.throws(() => assessRisk('abc', baseProfile));
});

test('invalid commute throws', () => {
  assert.throws(() => validateProfile({ commute: 'rocket' }));
});

test('every action has text and impact', () => {
  const r = assessRisk(300, { ...baseProfile, hasChild: true, hasElderly: true, hasRespiratory: true });
  for (const a of r.actions) {
    assert.ok(a.text && a.impact);
  }
});