'use strict';

/**
 * AI service: turns rule-engine output + live air data into a friendly,
 * personalised daily plan using the Gemini API.
 * If the key is missing or the AI fails, it returns a rule-based plan,
 * so the app always works.
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
const TIMEOUT_MS = 15000;
const MAX_TEXT = 400;
const MAX_STEPS = 6;
const WHEN_ALLOWED = ['Morning', 'Afternoon', 'Evening', 'Night', 'Today'];

const SYSTEM_PROMPT = [
  'You are an air quality assistant that helps families during winter smog.',
  'Use ONLY the data and recommended actions given by the user message.',
  'Do not invent numbers, do not diagnose any disease, and do not replace a doctor.',
  'Write in simple, friendly English that a family can follow.',
  'Reply ONLY with JSON in this exact shape:',
  '{"summary": string, "steps": [{"when": "Morning|Afternoon|Evening|Night", "text": string, "why": string}]}',
  'Give 4 to 6 steps. "why" must explain, in one sentence, the direct health or pollution impact of that step.',
].join(' ');

/** Trims and limits text coming from the AI. */
function clean(value, max = MAX_TEXT) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Builds the user prompt from validated data only. */
function buildPrompt({ place, air, risk, profile }) {
  const lines = [
    'City: ' + place.name + (place.country ? ', ' + place.country : ''),
    'Live US AQI: ' + Math.round(air.aqi) + ' (' + risk.label + ')',
    'PM2.5: ' + air.pm25 + ' ug/m3, PM10: ' + air.pm10 + ' ug/m3',
    'Household: child=' + profile.hasChild + ', elderly=' + profile.hasElderly +
      ', respiratory condition=' + profile.hasRespiratory,
    'Has air purifier: ' + profile.hasPurifier,
    'Exercises outdoors: ' + profile.exercisesOutdoors,
    'Main commute: ' + profile.commute,
    'Recommended actions from our rule engine:',
  ];
  risk.actions.forEach((a, i) => lines.push((i + 1) + '. ' + a.text + ' (impact: ' + a.impact + ')'));
  lines.push('Turn these into a day plan with Morning, Afternoon, Evening and Night steps where useful.');
  return lines.join('\n');
}

/** Checks AI output shape. Returns null if it is not usable. */
function normalizeAiPlan(parsed) {
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.steps)) return null;
  const steps = parsed.steps
    .map((s) => ({
      when: WHEN_ALLOWED.includes(s && s.when) ? s.when : 'Today',
      text: clean(s && s.text),
      why: clean(s && s.why),
    }))
    .filter((s) => s.text && s.why)
    .slice(0, MAX_STEPS);
  const summary = clean(parsed.summary);
  if (!summary || steps.length === 0) return null;
  return { summary, steps };
}

/** Plan built only from rules (used when AI is not available). */
function buildFallbackPlan({ place, air, risk }) {
  return {
    source: 'rules',
    summary: 'Air quality in ' + place.name + ' is ' + risk.label + ' (AQI ' + Math.round(air.aqi) + ').',
    steps: risk.actions.map((a) => ({ when: 'Today', text: a.text, why: a.impact })),
  };
}

function createAiService({
  fetchFn = globalThis.fetch,
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || DEFAULT_MODEL,
  logger = console,
} = {}) {
  async function generatePlan(context) {
    if (!apiKey) return buildFallbackPlan(context);

    try {
      const res = await fetchFn(API_BASE + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: buildPrompt(context) }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1500,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error('AI request failed (' + res.status + ')');

      const data = await res.json();
      const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content
        ? data.candidates[0].content.parts
        : null;
      const text = parts && parts[0] ? parts[0].text : '';
      const plan = normalizeAiPlan(JSON.parse(text));
      if (!plan) throw new Error('AI returned an unusable plan');

      return { source: 'ai', summary: plan.summary, steps: plan.steps };
    } catch (err) {
      logger.error('AI fallback used:', err.message);
      return buildFallbackPlan(context);
    }
  }

  return { generatePlan };
}

module.exports = { createAiService, buildFallbackPlan, normalizeAiPlan, buildPrompt };