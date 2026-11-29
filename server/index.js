'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { assessRisk, validateProfile } = require('./riskEngine');
const { createAqiService } = require('./aqiService');
const { createAiService } = require('./aiService');

/** Adds basic security headers to every response. */
function securityHeaders(req, res, next) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  next();
}

/** Makes an Error that carries an HTTP status. */
function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Builds the Express app. Services are injected so tests can use fakes.
 */
function createApp({ aqiService = createAqiService(), aiService = createAiService() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // hosting platforms put one proxy in front of the app
  app.use(securityHeaders);
  app.use(express.json({ limit: '10kb' }));

  app.use(
    '/api/',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many requests. Please wait a minute and try again.' },
    })
  );

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/assist', async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};

      // 1. Validate the profile first (cheap, no network)
      let profile;
      try {
        profile = validateProfile(body.profile);
      } catch (e) {
        throw badRequest(e.message);
      }

      // 2. Get live air data: by city name, or by coordinates
      let place;
      let air;
      if (typeof body.city === 'string' && body.city.trim() !== '') {
        ({ place, air } = await aqiService.getAirQualityForCity(body.city));
      } else if (body.latitude !== undefined && body.longitude !== undefined) {
        air = await aqiService.getAirQuality(body.latitude, body.longitude);
        place = { name: 'Your location', region: '', country: '' };
      } else {
        throw badRequest('Please send a city, or latitude and longitude');
      }

      // 3. Rules decide risk and actions
      const risk = assessRisk(air.aqi, profile);

      // 4. AI turns them into a personal plan (falls back to rules)
      const plan = await aiService.generatePlan({ place, air, risk, profile });

      res.json({ place, air, risk, plan });
    } catch (err) {
      next(err);
    }
  });

  // Central error handler: never leaks internal details
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error('Unexpected error:', err.message);
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
  });

  return app;
}

// Start the server only when this file is run directly (not in tests)
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => {
    console.log('Air Quality Assistant running at http://localhost:' + port);
  });
}

module.exports = { createApp };