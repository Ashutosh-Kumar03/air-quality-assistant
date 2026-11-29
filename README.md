# Urban Air Quality Assistant

A GenAI-powered assistant that helps families navigate severe winter smog. It reads **live air quality** for your location, applies **clear safety rules** for your household, and uses AI to write a **personal daily plan** that explains the direct impact of every choice.

## Chosen vertical

**Challenge 6: Urban Air Quality Assistant.**

Persona: a family or community in a smog-hit city (for example Delhi NCR in winter) that wants practical, low-emission daily routines, indoor air quality tips and sustainable alternatives, tailored to who lives at home and how they travel.

## Approach and logic

The app separates **decisions** from **writing**:

1. **Live data (no fake data):** AQI, PM2.5 and PM10 come from the free Open-Meteo Air Quality API. City names are converted to coordinates with the Open-Meteo Geocoding API.
2. **Rule engine (`server/riskEngine.js`):** pure, testable logic that decides the risk level and the actions. This is the safety layer. The AI never decides the risk.
3. **GenAI layer (`server/aiService.js`):** Gemini turns the rule engine's actions and the live data into a friendly plan split by time of day, with a one-line "why it matters" for each step.
4. **Safe fallback:** if the AI key is missing, the network fails, or the AI returns something unusable, the app shows the rule-based plan. It never breaks and the page says which source was used.

### How the rules decide

- AQI is mapped to US AQI bands: Good, Moderate, Unhealthy for sensitive groups, Unhealthy, Very unhealthy, Hazardous.
- A household with a **child, an elderly person or someone with a breathing problem** is moved **one band stricter** (unless air is Good).
- Actions depend on the band and the profile:
  - **Exercise:** move indoors in Unhealthy air or worse, keep it light in "sensitive" air.
  - **Masks:** N95/FFP2 advice from "sensitive" air upwards.
  - **Children, elderly, breathing problems:** indoor play, safer walking hours, medicines within reach.
  - **Commute:** protective routes for walkers, cyclists and two-wheelers; recirculation and carpooling for car users; low-emission suggestions when the air is fine.
  - **Indoor air:** run the purifier if present, otherwise sealing and damp-cleaning tips; short, well-timed ventilation; no indoor smoke.
  - **Sustainable choices:** no open burning, use electric heating or extra layers.

## How it works

```
Browser form  ->  POST /api/assist
                    |
                    +-- validate input (city or coordinates, profile)
                    +-- aqiService: geocode + live AQI (cached 10 min)
                    +-- riskEngine: risk level + actions
                    +-- aiService: personal plan (falls back to rules)
                    |
Browser shows: AQI, risk, PM values, plan with "why it matters"
```

## Project structure

```
server/
  index.js        Express app, validation, rate limit, security headers
  aqiService.js   Open-Meteo geocoding and live air quality, 10 min cache
  riskEngine.js   Risk level and action rules (pure functions)
  aiService.js    Gemini prompt, response checks, rule-based fallback
public/
  index.html      Accessible form and results area
  style.css       High-contrast, responsive styles
  app.js          Frontend logic (safe DOM, no innerHTML)
tests/            Unit and API tests (Node's built-in test runner)
```

## Run it locally

Requirements: Node.js 18 or newer.

```bash
npm install
cp .env.example .env     # then add your Gemini API key in .env
npm start
```

Open http://localhost:3000

Without a Gemini key the app still works and shows the rule-based plan.

```bash
npm test
```

## API

`POST /api/assist`

```json
{
  "city": "Delhi",
  "profile": {
    "hasChild": true,
    "hasElderly": false,
    "hasRespiratory": false,
    "hasPurifier": false,
    "exercisesOutdoors": true,
    "commute": "car"
  }
}
```

Instead of `city` you can send `latitude` and `longitude`. `commute` is one of `walk`, `bike`, `public`, `car`, `two_wheeler`.

`GET /api/health` returns `{"status":"ok"}`.

## Evaluation focus areas

- **Code quality:** small files with one job each; services receive their dependencies (fetch, clock, keys) so they are easy to test.
- **Security:** the AI key lives only in `.env` on the server (ignored by Git) and is sent in a header, never in a URL; input validation on every field; 10 KB body limit; rate limit of 30 requests per minute; Content-Security-Policy and other security headers; the AI reply is checked and length-limited before use; the frontend writes text with `textContent`, never `innerHTML`; error messages do not leak internals.
- **Efficiency:** air quality and geocoding results are cached for 10 minutes with a size cap; the AI prompt is short and built only from validated data; requests have timeouts; no heavy dependencies.
- **Testing:** 36 automated tests cover the rule engine, the AQI service (including cache expiry and failures), the AI service (including fallback) and the API (validation, errors, headers). Tests use fake network calls, so they need no internet or key.
- **Accessibility:** semantic HTML, a skip link, labels on every field, keyboard-friendly controls with visible focus, risk shown as text, number and colour together, results announced by moving focus, reduced-motion support, and responsive layout.
- **Problem alignment:** built around winter smog: N95 guidance, purifier and no-purifier indoor hacks, ventilation timing, low-emission commute choices and a clear "why it matters" for each action.

## Assumptions

- Air data is modelled data from Open-Meteo for the chosen coordinates, so it can differ from a local monitoring station.
- Risk bands use the US AQI scale.
- The profile is a simple set of yes/no choices; no personal data is stored. Nothing about the user is saved on the server.
- The app gives general guidance only. It is not medical advice and does not replace a doctor.
- Plan times (Morning, Afternoon, Evening, Night) are general; smog patterns differ by city.

## Limitations and next steps

- No forecast yet; the plan uses current conditions only.
- English only; local languages would help families.
- Could add hourly forecasts to suggest the cleanest hour for a walk.