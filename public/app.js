'use strict';

(function () {
  const LEVELS = ['good', 'moderate', 'unhealthy_sensitive', 'unhealthy', 'very_unhealthy', 'hazardous'];

  const form = document.getElementById('assist-form');
  const cityInput = document.getElementById('city');
  const locateBtn = document.getElementById('locate-btn');
  const locateStatus = document.getElementById('locate-status');
  const submitBtn = document.getElementById('submit-btn');
  const statusEl = document.getElementById('status');
  const resultsEl = document.getElementById('results');

  let coords = null; // set only when the user taps "Use my location"

  /** Creates an element. Text is set with textContent, so it is always safe. */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setStatus(message, isError) {
    statusEl.textContent = message;
    statusEl.classList.toggle('error', Boolean(isError));
  }

  function formatNumber(value) {
    return typeof value === 'number' ? String(Math.round(value)) : 'n/a';
  }

  function placeTitle(place) {
    return [place.name, place.region, place.country].filter(Boolean).join(', ');
  }

  function readProfile() {
    return {
      hasChild: document.getElementById('hasChild').checked,
      hasElderly: document.getElementById('hasElderly').checked,
      hasRespiratory: document.getElementById('hasRespiratory').checked,
      hasPurifier: document.getElementById('hasPurifier').checked,
      exercisesOutdoors: document.getElementById('exercisesOutdoors').checked,
      commute: document.getElementById('commute').value,
    };
  }

  /** Builds the request. A typed city wins over saved location. */
  function buildPayload() {
    const profile = readProfile();
    const city = cityInput.value.trim();
    if (city) return { city, profile };
    if (coords) return { latitude: coords.latitude, longitude: coords.longitude, profile };
    return null;
  }

  function renderResults(data) {
    resultsEl.replaceChildren();

    const levelKey = LEVELS.includes(data.risk.level) ? data.risk.level : 'moderate';

    const heading = el('h2', null, 'Air quality in ' + placeTitle(data.place));
    resultsEl.appendChild(heading);

    const badge = el('div', 'badge level-' + levelKey);
    badge.appendChild(el('span', 'aqi', 'AQI ' + formatNumber(data.air.aqi)));
    badge.appendChild(el('span', 'label', 'Risk for your home: ' + data.risk.label));
    resultsEl.appendChild(badge);

    if (data.risk.sensitive) {
      resultsEl.appendChild(
        el('p', 'meta', 'Advice is one step stricter because your home has a child, an elderly person or someone with a breathing problem.')
      );
    }

    resultsEl.appendChild(
      el(
        'p',
        'meta',
        'PM2.5: ' + formatNumber(data.air.pm25) + ' µg/m³ · PM10: ' + formatNumber(data.air.pm10) +
          ' µg/m³ · Updated: ' + (data.air.time || 'n/a')
      )
    );

    resultsEl.appendChild(el('p', null, data.plan.summary));
    resultsEl.appendChild(el('h3', null, 'Your plan for today'));

    const list = el('ol', 'plan');
    data.plan.steps.forEach((step) => {
      const item = el('li');
      item.appendChild(el('span', 'when', step.when));
      item.appendChild(el('p', 'text', step.text));
      item.appendChild(el('p', 'why', 'Why it matters: ' + step.why));
      list.appendChild(item);
    });
    resultsEl.appendChild(list);

    resultsEl.appendChild(
      el(
        'p',
        'meta',
        data.plan.source === 'ai'
          ? 'This plan was written by AI from your live air data and our safety rules.'
          : 'This plan comes from our safety rules (AI is not available right now).'
      )
    );

    resultsEl.hidden = false;
    resultsEl.focus(); // moves screen reader users to the result
  }

  async function onSubmit(event) {
    event.preventDefault();
    const payload = buildPayload();
    if (!payload) {
      setStatus('Please type your city or tap "Use my location".', true);
      cityInput.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.setAttribute('aria-busy', 'true');
    setStatus('Getting live air quality...', false);

    try {
      const res = await fetch('/api/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(data.error || 'Something went wrong. Please try again.', true);
        return;
      }
      setStatus('', false);
      renderResults(data);
    } catch (err) {
      setStatus('Could not reach the server. Check your internet and try again.', true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.removeAttribute('aria-busy');
    }
  }

  function onLocate() {
    if (!('geolocation' in navigator)) {
      locateStatus.textContent = 'Your browser does not support location. Please type your city.';
      return;
    }
    locateStatus.textContent = 'Finding your location...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        locateStatus.textContent = 'Location saved. Leave the city box empty to use it.';
      },
      () => {
        coords = null;
        locateStatus.textContent = 'Could not get your location. Please type your city instead.';
      },
      { timeout: 10000, maximumAge: 600000 }
    );
  }

  form.addEventListener('submit', onSubmit);
  locateBtn.addEventListener('click', onLocate);
})();