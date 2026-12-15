const MAX_RECENT_CITIES = 5;

const state = {
  units: localStorage.getItem('weather_units') === 'imperial' ? 'imperial' : 'metric',
  lastQuery: null,
  activeCity: '',
  recentCities: loadRecentCities(),
};

const els = {
  searchForm: document.getElementById('searchForm'),
  cityInput: document.getElementById('cityInput'),
  locateBtn: document.getElementById('locateBtn'),
  unitMetric: document.getElementById('unitMetric'),
  unitImperial: document.getElementById('unitImperial'),
  statusBanner: document.getElementById('statusBanner'),
  weatherContent: document.getElementById('weatherContent'),
  locationName: document.getElementById('locationName'),
  localTime: document.getElementById('localTime'),
  weatherDesc: document.getElementById('weatherDesc'),
  weatherIcon: document.getElementById('weatherIcon'),
  currentTemp: document.getElementById('currentTemp'),
  feelsLike: document.getElementById('feelsLike'),
  tempRange: document.getElementById('tempRange'),
  humidityVal: document.getElementById('humidityVal'),
  windVal: document.getElementById('windVal'),
  pressureVal: document.getElementById('pressureVal'),
  visibilityVal: document.getElementById('visibilityVal'),
  sunriseVal: document.getElementById('sunriseVal'),
  sunsetVal: document.getElementById('sunsetVal'),
  hourlyGrid: document.getElementById('hourlyGrid'),
  forecastGrid: document.getElementById('forecastGrid'),
  recentCitiesWrap: document.getElementById('recentCitiesWrap'),
  recentCities: document.getElementById('recentCities'),
  clearRecentBtn: document.getElementById('clearRecentBtn'),
};

function loadRecentCities() {
  try {
    const raw = JSON.parse(localStorage.getItem('weather_recent_cities') || '[]');
    return Array.isArray(raw) ? raw.filter((c) => typeof c === 'string' && c.trim()).slice(0, MAX_RECENT_CITIES) : [];
  } catch {
    return [];
  }
}

function saveRecentCity(cityName) {
  const normalized = (cityName || '').trim();
  if (!normalized) return;
  const filtered = state.recentCities.filter((c) => c.toLowerCase() !== normalized.toLowerCase());
  state.recentCities = [normalized, ...filtered].slice(0, MAX_RECENT_CITIES);
  localStorage.setItem('weather_recent_cities', JSON.stringify(state.recentCities));
  renderRecentCities();
}

function updateActiveChips() {
  const activeLower = state.activeCity.toLowerCase();
  document.querySelectorAll('.chip[data-city]').forEach((chip) => {
    chip.classList.toggle('active', (chip.dataset.city || '').toLowerCase() === activeLower);
  });
}

function renderRecentCities() {
  els.recentCities.replaceChildren();
  if (state.recentCities.length === 0) {
    els.recentCitiesWrap.classList.add('hidden');
    updateActiveChips();
    return;
  }

  for (const city of state.recentCities) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.city = city;
    btn.textContent = city;
    btn.addEventListener('click', () => {
      els.cityInput.value = city;
      fetchWeather({ type: 'city', city });
    });
    els.recentCities.appendChild(btn);
  }

  els.recentCitiesWrap.classList.remove('hidden');
  updateActiveChips();
}

function showStatus(message, isError = false) {
  els.statusBanner.textContent = message;
  els.statusBanner.classList.toggle('error', isError);
  els.statusBanner.classList.remove('hidden');
}

function hideStatus() {
  els.statusBanner.classList.add('hidden');
}

function formatLocalDateTime(unixSec, timezoneOffsetSec) {
  const date = new Date((unixSec + timezoneOffsetSec) * 1000);
  return date.toLocaleString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatLocalClock(unixSec, timezoneOffsetSec) {
  if (!unixSec) return '--';
  const date = new Date((unixSec + timezoneOffsetSec) * 1000);
  return date.toLocaleTimeString('en-US', {
    timeZone: 'UTC',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatForecastDay(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function windDirection(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function resolveTheme(condition, icon) {
  const isNight = icon && icon.endsWith('n');
  const main = (condition || '').toLowerCase();
  if (main.includes('thunder')) return 'thunder';
  if (main.includes('rain') || main.includes('drizzle')) return 'rain';
  if (main.includes('snow')) return 'snow';
  if (main.includes('cloud') || main.includes('mist') || main.includes('fog') || main.includes('haze')) {
    return 'clouds';
  }
  return isNight ? 'clear-night' : 'clear-day';
}

function updateUnitButtons() {
  const isMetric = state.units === 'metric';
  els.unitMetric.classList.toggle('active', isMetric);
  els.unitMetric.setAttribute('aria-pressed', String(isMetric));
  els.unitImperial.classList.toggle('active', !isMetric);
  els.unitImperial.setAttribute('aria-pressed', String(!isMetric));
}

function renderWeather(data) {
  const { location, current, hourly, forecast } = data;
  const tempUnit = state.units === 'metric' ? '°C' : '°F';
  const windUnit = state.units === 'metric' ? 'm/s' : 'mph';

  document.body.dataset.theme = resolveTheme(current.condition, current.icon);

  els.locationName.textContent = location.country
    ? `${location.name}, ${location.country}`
    : location.name;
  els.localTime.textContent = formatLocalDateTime(current.dt, location.timezone);
  els.weatherDesc.textContent = current.description || current.condition;

  els.weatherIcon.src = `https://openweathermap.org/img/wn/${encodeURIComponent(current.icon)}@2x.png`;
  els.weatherIcon.alt = current.description || current.condition;

  els.currentTemp.textContent = `${current.temp}${tempUnit}`;
  els.feelsLike.textContent = `Feels like ${current.feelsLike}${tempUnit}`;
  els.tempRange.textContent = `H: ${current.tempMax}${tempUnit} · L: ${current.tempMin}${tempUnit}`;

  els.humidityVal.textContent = `${current.humidity}%`;
  els.windVal.textContent = `${current.windSpeed} ${windUnit} ${windDirection(current.windDeg)}`;
  els.pressureVal.textContent = `${current.pressure} hPa`;
  els.visibilityVal.textContent =
    current.visibility !== null ? `${(current.visibility / 1000).toFixed(1)} km` : '--';
  els.sunriseVal.textContent = formatLocalClock(current.sunrise, location.timezone);
  els.sunsetVal.textContent = formatLocalClock(current.sunset, location.timezone);

  els.hourlyGrid.replaceChildren();
  for (const slot of hourly || []) {
    const card = document.createElement('article');
    card.className = 'hourly-item';

    const timeLabel = document.createElement('span');
    timeLabel.className = 'hourly-time';
    timeLabel.textContent = formatLocalClock(slot.dt, location.timezone);

    const img = document.createElement('img');
    img.src = `https://openweathermap.org/img/wn/${encodeURIComponent(slot.icon)}.png`;
    img.alt = slot.description || 'Weather icon';
    img.width = 42;
    img.height = 42;

    const temp = document.createElement('span');
    temp.className = 'hourly-temp';
    temp.textContent = `${slot.temp}${tempUnit}`;

    const pop = document.createElement('span');
    pop.className = 'forecast-pop';
    pop.textContent = `${slot.pop}%`;

    card.append(timeLabel, img, temp, pop);
    els.hourlyGrid.appendChild(card);
  }

  els.forecastGrid.replaceChildren();
  for (const day of forecast || []) {
    const card = document.createElement('article');
    card.className = 'forecast-item';

    const dayLabel = document.createElement('span');
    dayLabel.className = 'forecast-day';
    dayLabel.textContent = formatForecastDay(day.date);

    const img = document.createElement('img');
    img.src = `https://openweathermap.org/img/wn/${encodeURIComponent(day.icon)}.png`;
    img.alt = day.description || day.condition;
    img.width = 48;
    img.height = 48;

    const desc = document.createElement('span');
    desc.className = 'forecast-desc';
    desc.textContent = day.description || day.condition;

    const temps = document.createElement('span');
    temps.className = 'forecast-temps';
    temps.textContent = `${day.tempMax}° / ${day.tempMin}°`;

    const pop = document.createElement('span');
    pop.className = 'forecast-pop';
    pop.textContent = `Rain ${day.pop}%`;

    card.append(dayLabel, img, desc, temps, pop);
    els.forecastGrid.appendChild(card);
  }

  els.weatherContent.classList.remove('hidden');
}

async function fetchWeather(query) {
  state.lastQuery = query;
  showStatus('Loading weather...');

  const params = new URLSearchParams({ units: state.units });
  if (query.type === 'city') {
    params.set('city', query.city);
  } else {
    params.set('lat', String(query.lat));
    params.set('lon', String(query.lon));
  }

  try {
    const response = await fetch(`/api/weather?${params.toString()}`);
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || 'Could not load weather data.');
    }

    hideStatus();
    state.activeCity = payload.location.name || '';
    renderWeather(payload);

    if (query.type === 'city') {
      const resolvedName = payload.location.name || query.city;
      localStorage.setItem('weather_last_city', resolvedName);
      saveRecentCity(resolvedName);
    } else {
      updateActiveChips();
    }
  } catch (err) {
    showStatus(err.message || 'Unable to fetch weather right now.', true);
  }
}

els.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const city = els.cityInput.value.trim();
  if (!city) return;
  fetchWeather({ type: 'city', city });
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const city = chip.dataset.city;
    if (!city) return;
    els.cityInput.value = city;
    fetchWeather({ type: 'city', city });
  });
});

[els.unitMetric, els.unitImperial].forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextUnit = btn.dataset.unit;
    if (!nextUnit || nextUnit === state.units) return;
    state.units = nextUnit;
    localStorage.setItem('weather_units', nextUnit);
    updateUnitButtons();
    if (state.lastQuery) {
      fetchWeather(state.lastQuery);
    }
  });
});

els.locateBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    showStatus('Geolocation is not supported by your browser.', true);
    return;
  }

  els.locateBtn.disabled = true;
  showStatus('Detecting your location...');

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      els.locateBtn.disabled = false;
      fetchWeather({
        type: 'coords',
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      });
    },
    () => {
      els.locateBtn.disabled = false;
      showStatus('Location access was denied. Try searching by city name.', true);
    },
    { timeout: 10000 }
  );
});

els.clearRecentBtn.addEventListener('click', () => {
  state.recentCities = [];
  localStorage.removeItem('weather_recent_cities');
  renderRecentCities();
});

document.addEventListener('keydown', (event) => {
  const isTyping = document.activeElement === els.cityInput || event.target.tagName === 'TEXTAREA';
  if (event.key === '/' && !isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    els.cityInput.focus();
    els.cityInput.select();
  } else if (event.key === 'Escape' && document.activeElement === els.cityInput) {
    els.cityInput.value = '';
    els.cityInput.blur();
  }
});

updateUnitButtons();
renderRecentCities();
const savedCity = localStorage.getItem('weather_last_city') || 'London';
els.cityInput.value = savedCity;
fetchWeather({ type: 'city', city: savedCity });
