const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  createServer,
  parseWeatherParams,
  summarizeHourly,
  summarizeForecast,
  sanitizeWeatherPayload,
} = require('../server');

describe('parseWeatherParams', () => {
  it('accepts and normalizes a valid city query', () => {
    const res = parseWeatherParams(new URLSearchParams('city=  New   York  &units=imperial'));
    assert.deepEqual(res, { mode: 'city', city: 'New York', units: 'imperial' });
  });

  it('rejects control characters and overly long city names', () => {
    const ctrl = parseWeatherParams(new URLSearchParams('city=Lon\ndon'));
    assert.match(ctrl.error, /invalid characters/i);

    const longCity = parseWeatherParams(new URLSearchParams(`city=${'a'.repeat(101)}`));
    assert.match(longCity.error, /too long/i);
  });

  it('accepts valid lat/lon coordinates and rejects out-of-range values', () => {
    const valid = parseWeatherParams(new URLSearchParams('lat=28.6139&lon=77.2090'));
    assert.deepEqual(valid, { mode: 'coords', lat: 28.6139, lon: 77.209, units: 'metric' });

    const invalidLat = parseWeatherParams(new URLSearchParams('lat=95&lon=10'));
    assert.match(invalidLat.error, /invalid latitude or longitude/i);
  });

  it('rejects unsupported units or missing location parameters', () => {
    const badUnits = parseWeatherParams(new URLSearchParams('city=London&units=kelvin'));
    assert.match(badUnits.error, /invalid units/i);

    const empty = parseWeatherParams(new URLSearchParams('units=metric'));
    assert.match(empty.error, /provide either/i);
  });
});

describe('forecast and payload sanitizers', () => {
  it('summarizes up to 8 hourly slots with rounded values', () => {
    const slots = Array.from({ length: 10 }, (_, idx) => ({
      dt: 1700000000 + idx * 10800,
      main: { temp: 15.6 + idx },
      pop: 0.25,
      weather: [{ description: 'clear sky', icon: '01d' }],
    }));

    const hourly = summarizeHourly(slots);
    assert.equal(hourly.length, 8);
    assert.equal(hourly[0].temp, 16);
    assert.equal(hourly[0].pop, 25);
  });

  it('summarizes daily forecast min/max temperatures and precipitation chance', () => {
    const list = [
      {
        dt: 1700035200,
        main: { temp_min: 10.2, temp_max: 14.4 },
        pop: 0.1,
        weather: [{ main: 'Clouds', description: 'few clouds', icon: '02d' }],
      },
      {
        dt: 1700049600,
        main: { temp_min: 12.1, temp_max: 18.7 },
        pop: 0.45,
        weather: [{ main: 'Rain', description: 'light rain', icon: '10d' }],
      },
    ];

    const daily = summarizeForecast(list, 0);
    assert.equal(daily.length, 1);
    assert.equal(daily[0].tempMin, 10);
    assert.equal(daily[0].tempMax, 19);
    assert.equal(daily[0].pop, 45);
    assert.equal(daily[0].condition, 'Rain');
  });

  it('sanitizes weather payload without leaking environment secrets', () => {
    const payload = sanitizeWeatherPayload(
      {
        name: 'London',
        timezone: 0,
        coord: { lat: 51.5, lon: -0.1 },
        dt: 1700040000,
        main: { temp: 12.4, feels_like: 11.1, temp_min: 10.0, temp_max: 14.0, humidity: 80, pressure: 1012 },
        wind: { speed: 4.2, deg: 210 },
        sys: { country: 'GB', sunrise: 1700030000, sunset: 1700060000 },
        weather: [{ main: 'Clouds', description: 'overcast clouds', icon: '04d' }],
      },
      { list: [] }
    );

    assert.equal(payload.location.name, 'London');
    assert.equal(payload.current.temp, 12);
    assert.deepEqual(payload.hourly, []);
    assert.deepEqual(payload.forecast, []);
  });
});

describe('HTTP server security & routing', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns health status and security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const body = await res.json();
    assert.equal(body.ok, true);
  });

  it('blocks access to .env and path traversal attempts', async () => {
    const dotEnv = await fetch(`${baseUrl}/.env`);
    assert.equal(dotEnv.status, 403);

    const traversal = await fetch(`${baseUrl}/../.env`);
    assert.equal(traversal.status, 403);
  });

  it('rejects non-GET HTTP methods with 405', async () => {
    const res = await fetch(`${baseUrl}/api/weather?city=London`, { method: 'POST' });
    assert.equal(res.status, 405);
  });

  it('returns 400 for invalid /api/weather parameters', async () => {
    const res = await fetch(`${baseUrl}/api/weather?units=kelvin`);
    assert.equal(res.status, 400);
  });
});
