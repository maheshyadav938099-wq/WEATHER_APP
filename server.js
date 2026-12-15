const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = (process.env.WEATHER_API_KEY || '').trim();
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const OWM_BASE_URL = 'https://api.openweathermap.org/data/2.5';
const CACHE_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 60;

if (!API_KEY && require.main === module) {
  console.error('Error: WEATHER_API_KEY is missing. Set it in your .env file.');
  process.exit(1);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const weatherCache = new Map();
const rateLimits = new Map();

/**
 * Loads key-value pairs from a local .env file without overwriting existing env vars.
 */
function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' https://openweathermap.org data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function pruneExpiredEntries(now = Date.now()) {
  for (const [key, entry] of weatherCache.entries()) {
    if (now >= entry.expiresAt) {
      weatherCache.delete(key);
    }
  }
  for (const [ip, entry] of rateLimits.entries()) {
    if (now > entry.resetAt) {
      rateLimits.delete(ip);
    }
  }
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimits.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_MAX_REQUESTS;
}

function parseWeatherParams(searchParams) {
  const unitsParam = searchParams.get('units') || 'metric';
  if (unitsParam !== 'metric' && unitsParam !== 'imperial') {
    return { error: 'Invalid units parameter. Use "metric" or "imperial".' };
  }

  const rawInput = searchParams.get('city') || '';
  if (/[\x00-\x1f\x7f]/.test(rawInput)) {
    return { error: 'City name contains invalid characters.' };
  }

  const rawCity = rawInput.replace(/\s+/g, ' ').trim();
  const latRaw = searchParams.get('lat');
  const lonRaw = searchParams.get('lon');

  if (rawCity) {
    if (rawCity.length > 100) {
      return { error: 'City name is too long.' };
    }
    return { mode: 'city', city: rawCity, units: unitsParam };
  }

  if (latRaw !== null && lonRaw !== null) {
    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { error: 'Invalid latitude or longitude coordinates.' };
    }
    return { mode: 'coords', lat, lon, units: unitsParam };
  }

  return { error: 'Provide either a "city" or "lat" and "lon" query parameters.' };
}

function summarizeHourly(list) {
  return (list || []).slice(0, 8).map((item) => ({
    dt: item.dt,
    temp: Math.round(item.main.temp),
    pop: Math.round((item.pop || 0) * 100),
    description: item.weather?.[0]?.description || item.weather?.[0]?.main || '',
    icon: item.weather?.[0]?.icon || '01d',
  }));
}

function summarizeForecast(list, timezoneOffsetSec) {
  const days = new Map();

  for (const item of list || []) {
    const localMs = (item.dt + timezoneOffsetSec) * 1000;
    const localDate = new Date(localMs);
    const dateKey = localDate.toISOString().slice(0, 10);
    const hour = localDate.getUTCHours();

    if (!days.has(dateKey)) {
      days.set(dateKey, {
        date: dateKey,
        dt: item.dt,
        tempMin: item.main.temp_min,
        tempMax: item.main.temp_max,
        pop: item.pop || 0,
        bestHourDiff: Math.abs(hour - 12),
        condition: item.weather[0]?.main || '',
        description: item.weather[0]?.description || '',
        icon: item.weather[0]?.icon || '01d',
      });
    } else {
      const existing = days.get(dateKey);
      existing.tempMin = Math.min(existing.tempMin, item.main.temp_min);
      existing.tempMax = Math.max(existing.tempMax, item.main.temp_max);
      existing.pop = Math.max(existing.pop, item.pop || 0);

      const hourDiff = Math.abs(hour - 12);
      if (hourDiff < existing.bestHourDiff) {
        existing.bestHourDiff = hourDiff;
        existing.condition = item.weather[0]?.main || existing.condition;
        existing.description = item.weather[0]?.description || existing.description;
        existing.icon = item.weather[0]?.icon || existing.icon;
      }
    }
  }

  return Array.from(days.values())
    .slice(0, 5)
    .map(({ bestHourDiff, ...rest }) => ({
      ...rest,
      tempMin: Math.round(rest.tempMin),
      tempMax: Math.round(rest.tempMax),
      pop: Math.round(rest.pop * 100),
    }));
}

function sanitizeWeatherPayload(current, forecast) {
  const timezone = current.timezone || 0;
  return {
    location: {
      name: current.name,
      country: current.sys?.country || '',
      coord: current.coord,
      timezone,
    },
    current: {
      dt: current.dt,
      temp: Math.round(current.main.temp),
      feelsLike: Math.round(current.main.feels_like),
      tempMin: Math.round(current.main.temp_min),
      tempMax: Math.round(current.main.temp_max),
      humidity: current.main.humidity,
      pressure: current.main.pressure,
      visibility: current.visibility ?? null,
      windSpeed: current.wind?.speed ?? 0,
      windDeg: current.wind?.deg ?? 0,
      clouds: current.clouds?.all ?? 0,
      sunrise: current.sys?.sunrise ?? null,
      sunset: current.sys?.sunset ?? null,
      condition: current.weather?.[0]?.main || 'Clear',
      description: current.weather?.[0]?.description || '',
      icon: current.weather?.[0]?.icon || '01d',
    },
    hourly: summarizeHourly(forecast?.list),
    forecast: summarizeForecast(forecast?.list, timezone),
  };
}

async function handleWeatherRequest(req, res, urlObj) {
  pruneExpiredEntries();
  const clientIp = req.socket.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    return sendJson(res, 429, { error: 'Too many requests. Please wait a minute and try again.' });
  }

  const parsed = parseWeatherParams(urlObj.searchParams);
  if (parsed.error) {
    return sendJson(res, 400, { error: parsed.error });
  }

  const cacheKey =
    parsed.mode === 'city'
      ? `city:${parsed.city.toLowerCase()}:${parsed.units}`
      : `coords:${parsed.lat.toFixed(3)},${parsed.lon.toFixed(3)}:${parsed.units}`;

  const cached = weatherCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return sendJson(res, 200, cached.data, { 'X-Cache': 'HIT' });
  }

  const queryParams = new URLSearchParams({
    units: parsed.units,
    appid: API_KEY,
  });
  if (parsed.mode === 'city') {
    queryParams.set('q', parsed.city);
  } else {
    queryParams.set('lat', String(parsed.lat));
    queryParams.set('lon', String(parsed.lon));
  }

  try {
    const [currentRes, forecastRes] = await Promise.all([
      fetch(`${OWM_BASE_URL}/weather?${queryParams.toString()}`, {
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`${OWM_BASE_URL}/forecast?${queryParams.toString()}`, {
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    if (!currentRes.ok) {
      if (currentRes.status === 404) {
        return sendJson(res, 404, { error: 'Location not found. Check the city name and try again.' });
      }
      if (currentRes.status === 401) {
        return sendJson(res, 502, { error: 'Weather service authentication failed on the server.' });
      }
      return sendJson(res, 502, { error: 'Unable to fetch weather data right now.' });
    }

    const currentData = await currentRes.json();
    const forecastData = forecastRes.ok ? await forecastRes.json() : { list: [] };
    const sanitized = sanitizeWeatherPayload(currentData, forecastData);

    weatherCache.set(cacheKey, {
      data: sanitized,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return sendJson(res, 200, sanitized, { 'X-Cache': 'MISS' });
  } catch (err) {
    console.error('Weather proxy error:', err.name || 'Error');
    return sendJson(res, 504, { error: 'Weather service timed out or could not be reached.' });
  }
}

function serveStaticFile(req, res, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const safeRelative = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolvedPath = path.resolve(PUBLIC_DIR, safeRelative);

  if (!resolvedPath.startsWith(PUBLIC_DIR + path.sep) || path.basename(resolvedPath).startsWith('.')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolvedPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    setSecurityHeaders(res);
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(resolvedPath).pipe(res);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const host = req.headers.host || `localhost:${PORT}`;
    const urlObj = new URL(req.url || '/', `http://${host}`);

    if (req.method !== 'GET') {
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }

    if (urlObj.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, uptimeSec: Math.floor(process.uptime()) });
    }

    if (urlObj.pathname === '/api/weather') {
      return void handleWeatherRequest(req, res, urlObj);
    }

    return serveStaticFile(req, res, urlObj.pathname);
  });
}

if (require.main === module) {
  const server = createServer();
  const cleanupTimer = setInterval(() => pruneExpiredEntries(), CACHE_TTL_MS);
  cleanupTimer.unref();

  const shutdown = (signal) => {
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    clearInterval(cleanupTimer);
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Weather app listening at http://localhost:${PORT}`);
  });
}

module.exports = {
  createServer,
  parseWeatherParams,
  summarizeHourly,
  summarizeForecast,
  sanitizeWeatherPayload,
};
