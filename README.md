# SkyCast Weather App

A simple, responsive weather web app powered by OpenWeatherMap with a secure Node.js backend proxy so the API key is never exposed to the browser.

## Features

- Search current weather and 5-day forecast by city name
- **My Location** button using browser geolocation
- `°C` / `°F` unit toggle
- Dynamic weather themes and detailed metrics (feels like, high/low, humidity, wind, pressure, visibility, sunrise, sunset)
- Backend API proxy with `.env` secret management, in-memory caching, rate limiting, and security headers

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

3. Open `https://weather-6zjjbjqfs-gt-ef6f.vercel.app/` in your browser.
