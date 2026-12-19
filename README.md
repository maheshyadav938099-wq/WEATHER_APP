## SkyCast Weather App

A simple, responsive weather web app powered by OpenWeatherMap with a secure Node.js backend proxy so the API key is never exposed to the browser.

## Features

- Search current weather, **Next 24 Hours** (3-hour intervals), and **5-Day Forecast** by city name
- **My Location** button using browser geolocation
- **Recent searches** history (up to 5 cities in `localStorage` with quick-clear) and active city highlighting
- Keyboard shortcuts: press `/` to focus the city search input and `Escape` to clear/blur
- `°C` / `°F` unit toggle with persisted preference
- Dynamic weather themes and detailed metrics (feels like, high/low, humidity, wind, pressure, visibility, sunrise, sunset)

## Security & Backend Architecture

- `WEATHER_API_KEY` is read strictly from `.env` on the server (`.env` is excluded via `.gitignore`)
- Outbound OpenWeatherMap requests happen only in `server.js` at `/api/weather`, returning sanitized JSON
- Static file serving locks to `public/`, blocks dotfiles/path traversal (`403`), and applies `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` headers
- Includes a 5-minute in-memory cache (`X-Cache: HIT` / `MISS`), periodic stale-entry pruning, per-IP rate limiting (60 req/min), input validation, and graceful `SIGINT`/`SIGTERM` shutdown

## Setup

1. Copy `.env.example` to `.env` and add your OpenWeatherMap API key:

   ```bash
   cp .env.example .env
   ```

   ```env
   WEATHER_API_KEY=your_openweathermap_api_key_here
   PORT=3000
   ```

2. Start the server (requires Node.js 20+):

   ```bash
   npm start
   ```

3. Open `http://localhost:3000` locally (or visit the live deployment at `https://weather-6zjjbjqfs-gt-ef6f.vercel.app/`) in your browser.

## Testing

Run the automated unit and HTTP security tests:

```bash
npm test
```

> Built with ❤️ by **Mahesh Yadav**
