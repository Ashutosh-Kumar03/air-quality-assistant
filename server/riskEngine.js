'use strict';

/**
 * Risk engine: converts live AQI + user profile into a risk level
 * and a list of practical actions with a short "why it matters" note.
 * Pure functions only (no network calls), so it is easy to test.
 */

// US AQI bands
const LEVELS = [
  { max: 50, key: 'good', label: 'Good' },
  { max: 100, key: 'moderate', label: 'Moderate' },
  { max: 150, key: 'unhealthy_sensitive', label: 'Unhealthy for sensitive groups' },
  { max: 200, key: 'unhealthy', label: 'Unhealthy' },
  { max: 300, key: 'very_unhealthy', label: 'Very unhealthy' },
  { max: Infinity, key: 'hazardous', label: 'Hazardous' },
];

const COMMUTES = ['walk', 'bike', 'public', 'car', 'two_wheeler'];

/** Returns the index (0-5) of the AQI band. */
function getLevelIndex(aqi) {
  return LEVELS.findIndex((level) => aqi <= level.max);
}

/** Checks and cleans the profile. Throws an Error if input is invalid. */
function validateProfile(input) {
  const p = input || {};
  const commute = COMMUTES.includes(p.commute) ? p.commute : null;
  if (!commute) {
    throw new Error('commute must be one of: ' + COMMUTES.join(', '));
  }
  return {
    hasChild: Boolean(p.hasChild),
    hasElderly: Boolean(p.hasElderly),
    hasRespiratory: Boolean(p.hasRespiratory), // asthma, COPD, etc.
    hasPurifier: Boolean(p.hasPurifier),
    exercisesOutdoors: Boolean(p.exercisesOutdoors),
    commute,
  };
}

/** Sensitive household = child, elderly or respiratory condition. */
function isSensitive(profile) {
  return profile.hasChild || profile.hasElderly || profile.hasRespiratory;
}

/**
 * Main function.
 * @param {number} aqi  US AQI value from the live API
 * @param {object} rawProfile  user profile
 * @returns {{level, label, sensitive, actions}}
 */
function assessRisk(aqi, rawProfile) {
  if (typeof aqi !== 'number' || Number.isNaN(aqi) || aqi < 0) {
    throw new Error('aqi must be a non-negative number');
  }
  const profile = validateProfile(rawProfile);
  const sensitive = isSensitive(profile);

  // Sensitive households get one level stricter (except when air is good)
  let idx = getLevelIndex(aqi);
  if (sensitive && idx >= 1) idx = Math.min(idx + 1, LEVELS.length - 1);

  const actions = buildActions(idx, profile, sensitive);
  return { level: LEVELS[idx].key, label: LEVELS[idx].label, sensitive, actions };
}

function buildActions(idx, profile, sensitive) {
  const actions = [];
  const add = (id, text, impact) => actions.push({ id, text, impact });

  // Outdoor exercise
  if (profile.exercisesOutdoors) {
    if (idx >= 3) {
      add(
        'move_workout_indoors',
        'Move your workout indoors today (yoga, stretching, home exercise).',
        'Hard exercise makes you breathe faster and deeper, so you take in much more polluted air than when resting.'
      );
    } else if (idx === 2) {
      add(
        'light_workout',
        'Keep outdoor exercise light and short, and avoid busy roads.',
        'Lower intensity means less polluted air reaches your lungs.'
      );
    }
  }

  // Masks
  if (idx >= 2) {
    add(
      'wear_n95',
      'Wear a well-fitted N95/FFP2 mask outside. Cloth and surgical masks filter fine particles poorly.',
      'A tight-fitting N95 blocks most fine PM2.5 particles, which are the ones that reach deep into the lungs.'
    );
  }

  // Children and elderly
  if (profile.hasChild && idx >= 2) {
    add(
      'child_indoor_play',
      'Keep children indoors for play. Avoid outdoor sports and long school-gate waits.',
      'Children breathe faster for their body size and their lungs are still developing.'
    );
  }
  if (profile.hasElderly && idx >= 2) {
    add(
      'elderly_midday_walk',
      'Elderly family members should walk only in the afternoon, if at all, and not in early morning.',
      'In winter, smog is often worst in cold early mornings and late evenings.'
    );
  }
  if (profile.hasRespiratory && idx >= 2) {
    add(
      'keep_medication_ready',
      'Keep prescribed inhalers/medicines within reach and follow your doctor\'s plan.',
      'Smog can trigger asthma and breathing flare-ups.'
    );
  }

  // Commute
  if (idx >= 2) {
    if (profile.commute === 'walk' || profile.commute === 'bike' || profile.commute === 'two_wheeler') {
      add(
        'commute_protect',
        'Wear an N95 on your commute and choose quieter side roads over main traffic roads.',
        'Exposure is highest next to heavy traffic, so a small route change lowers what you breathe in.'
      );
    }
    if (profile.commute === 'car') {
      add(
        'car_recirculate',
        'Keep car windows closed and use recirculation mode. Consider carpooling or metro on smoggy days.',
        'Fewer cars on the road means less emission, which helps everyone in your area.'
      );
    }
  }
  if (idx <= 1 && (profile.commute === 'car' || profile.commute === 'two_wheeler')) {
    add(
      'try_low_emission',
      'Air is fine now. Try public transport, carpooling or cycling for short trips to keep it that way.',
      'Vehicle exhaust is one of the main sources of urban PM2.5.'
    );
  }

  // Indoor air
  if (idx >= 2) {
    if (profile.hasPurifier) {
      add(
        'run_purifier',
        'Run your air purifier with windows closed, in the room where you spend most time (bedroom at night).',
        'A purifier with a HEPA filter removes fine particles from the room air you breathe for hours.'
      );
    } else {
      add(
        'no_purifier_hacks',
        'No purifier? Keep windows closed, seal door gaps, and avoid sweeping dry. Mop or wipe with a damp cloth.',
        'Dry sweeping lifts settled dust back into the air.'
      );
    }
    add(
      'ventilate_smart',
      'If you must open windows, do it briefly in the afternoon when air is usually a bit better.',
      'Short, well-timed ventilation lets stale indoor air out without letting in peak smog.'
    );
    add(
      'avoid_indoor_smoke',
      'Avoid incense, candles, mosquito coils and burning anything indoors.',
      'These add extra particles inside your home, where smog is already a problem.'
    );
  }

  // Sustainable choices for everyone when air is not good
  if (idx >= 1) {
    add(
      'no_open_burning',
      'Do not burn leaves, trash or wood for warmth. Use an electric heater or extra layers instead.',
      'Open burning adds smoke to your own neighbourhood air.'
    );
  }

  // Good air
  if (idx === 0) {
    add(
      'enjoy_outdoors',
      'Air quality is good. A great day for outdoor walks and play.',
      'No special precautions are needed right now.'
    );
  }

  return actions;
}

module.exports = {
  assessRisk,
  validateProfile,
  getLevelIndex,
  isSensitive,
  LEVELS,
  COMMUTES,
};