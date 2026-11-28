'use strict';

/**
 * AQI service: gets live air quality data from Open-Meteo (free, no API key).
 * - geocodeCity: city name -> latitude/longitude
 * - getAirQuality: latitude/longitude -> US AQI, PM2.5, PM10
 * Results are cached for 10 minutes to save API calls.
 */

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AQ_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 200;
const TIMEOUT_MS = 8000;

/** Makes an Error that carries an HTTP status for the API layer. */
function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Factory so tests can inject a fake fetch and a fake clock.
 */
function createAqiService({ fetchFn = globalThis.fetch, now = Date.now } = {}) {
  const cache = new Map();

  async function getJson(url) {
    let res;
    try {
      res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw httpError('Air quality service is not reachable right now', 502);
    }
    if (!res.ok) {
      throw httpError('Air quality service failed (' + res.status + ')', 502);
    }
    return res.json();
  }

  /** Returns a cached value if fresh, otherwise runs loader and stores result. */
  async function cached(key, loader) {
    const hit = cache.get(key);
    if (hit && now() - hit.time < CACHE_TTL_MS) return hit.value;

    const value = await loader();
    if (cache.size >= MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value); // drop oldest entry
    }
    cache.set(key, { value, time: now() });
    return value;
  }

  async function geocodeCity(city) {
    const name = typeof city === 'string' ? city.trim() : '';
    if (name.length < 2 || name.length > 80) {
      throw httpError('City name must be 2 to 80 characters', 400);
    }
    const key = 'geo:' + name.toLowerCase();
    return cached(key, async () => {
      const url = GEO_URL + '?name=' + encodeURIComponent(name) + '&count=1&language=en&format=json';
      const data = await getJson(url);
      const place = data && Array.isArray(data.results) ? data.results[0] : null;
      if (!place) throw httpError('City not found. Try a different spelling.', 404);
      return {
        name: place.name,
        region: place.admin1 || '',
        country: place.country || '',
        latitude: place.latitude,
        longitude: place.longitude,
      };
    });
  }

  async function getAirQuality(latitude, longitude) {
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw httpError('latitude must be between -90 and 90', 400);
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw httpError('longitude must be between -180 and 180', 400);
    }
    const latR = lat.toFixed(2);
    const lonR = lon.toFixed(2);
    return cached('aq:' + latR + ',' + lonR, async () => {
      const url =
        AQ_URL + '?latitude=' + latR + '&longitude=' + lonR +
        '&current=us_aqi,pm2_5,pm10&timezone=auto';
      const data = await getJson(url);
      const cur = data && data.current;
      if (!cur || typeof cur.us_aqi !== 'number') {
        throw httpError('No air quality data available for this location', 502);
      }
      return {
        aqi: cur.us_aqi,
        pm25: cur.pm2_5,
        pm10: cur.pm10,
        time: cur.time,
      };
    });
  }

  async function getAirQualityForCity(city) {
    const place = await geocodeCity(city);
    const air = await getAirQuality(place.latitude, place.longitude);
    return { place, air };
  }

  return { geocodeCity, getAirQuality, getAirQualityForCity };
}

module.exports = { createAqiService, CACHE_TTL_MS };