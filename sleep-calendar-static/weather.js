"use strict";

(() => {
  const storageKey = "riri.weather.city.v1";
  const searchEndpoint = "https://geocoding-api.open-meteo.com/v1/search";
  const forecastEndpoint = "https://api.open-meteo.com/v1/forecast";
  const weatherButton = document.getElementById("weather-button");
  const weatherDialog = document.getElementById("weather-dialog");
  const weatherIcon = document.getElementById("weather-icon");
  const summary = document.getElementById("weather-summary");
  const detail = document.getElementById("weather-detail");
  const form = document.getElementById("weather-form");
  const input = document.getElementById("weather-city");
  const results = document.getElementById("weather-results");
  const message = document.getElementById("weather-search-message");
  const locateButton = document.getElementById("weather-locate");

  let city = savedCity();
  let searchRevision = 0;
  let selectionRevision = 0;
  let requestRevision = 0;
  let lastWeatherAttempt = 0;

  function isLocation(place) {
    return place && typeof place.name === "string" && place.name.length > 0
      && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90
      && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180;
  }

  function savedCity() {
    try {
      const place = JSON.parse(localStorage.getItem(storageKey));
      return isLocation(place) ? place : null;
    } catch {
      return null;
    }
  }

  async function weatherJson(endpoint, parameters) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams(parameters);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9500);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("Weather provider request failed.");
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  function conditionFor(code, isDay) {
    if (code === 0) return [isDay ? "☀️" : "🌙", "晴"];
    if (code === 1 || code === 2) return [isDay ? "⛅" : "☁️", "多云"];
    if (code === 3) return ["☁️", "阴"];
    if (code === 45 || code === 48) return ["🌫️", "有雾"];
    if (code >= 95) return ["⛈️", "雷雨"];
    if ([71, 73, 75, 77, 85, 86].includes(code)) return ["🌨️", "降雪"];
    if ([56, 57, 66, 67].includes(code)) return ["🌧️", "冻雨"];
    if ([51, 53, 55].includes(code)) return ["🌦️", "毛毛雨"];
    if ([61, 63, 65, 80, 81, 82].includes(code)) return ["🌧️", "有雨"];
    return ["☁️", "天气实况"];
  }

  async function loadWeather() {
    if (!city) return;
    const place = city;
    const revision = ++requestRevision;
    lastWeatherAttempt = Date.now();
    weatherIcon.textContent = "☁";
    summary.textContent = `${place.name} · 查询中`;
    detail.hidden = true;
    detail.dataset.status = "loading";
    try {
      const data = await weatherJson(forecastEndpoint, {
        latitude: place.latitude,
        longitude: place.longitude,
        current: "temperature_2m,weather_code,is_day",
        daily: "temperature_2m_min,temperature_2m_max",
        timezone: "auto",
        forecast_days: "1",
      });
      if (revision !== requestRevision) return;
      const current = data.current;
      if (!Number.isFinite(current?.temperature_2m) || !Number.isFinite(current.weather_code)) {
        throw new Error("Weather response omitted current conditions.");
      }
      const [icon, condition] = conditionFor(current.weather_code, current.is_day === 1);
      const reading = `${place.name} · ${condition} ${Math.round(current.temperature_2m)}°C`;
      const min = data.daily?.temperature_2m_min?.[0];
      const max = data.daily?.temperature_2m_max?.[0];
      const range = Number.isFinite(min) && Number.isFinite(max) ? ` · 今日 ${Math.round(min)}～${Math.round(max)}°C` : "";
      weatherIcon.textContent = icon;
      summary.textContent = reading;
      detail.textContent = `${reading}${range}`;
      detail.dataset.status = "ready";
    } catch {
      if (revision !== requestRevision) return;
      summary.textContent = `${place.name} · 天气暂不可用`;
      detail.textContent = "天气暂时无法获取。稍后重试，或重新选择城市。";
      detail.dataset.status = "unavailable";
    }
    detail.hidden = false;
  }

  function selectPlace(place, remember) {
    selectionRevision += 1;
    city = place;
    if (remember) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(place));
      } catch {
        // The current page can still show the chosen city's weather.
      }
    }
    if (weatherDialog.open) weatherDialog.close();
    void loadWeather();
  }

  function renderResults(places) {
    const fragment = document.createDocumentFragment();
    for (const place of places) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "topic-option";
      option.textContent = [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(" · ");
      option.addEventListener("click", () => selectPlace({ name: place.name, latitude: place.latitude, longitude: place.longitude }, true));
      fragment.append(option);
    }
    results.replaceChildren(fragment);
  }

  async function searchCities(event) {
    event.preventDefault();
    const query = input.value.trim();
    if (query.length < 2) return;
    const revision = ++searchRevision;
    results.replaceChildren();
    message.textContent = "正在搜索城市…";
    try {
      const name = query.length > 2 ? query.replace(/市$/u, "") : query;
      const response = await weatherJson(searchEndpoint, { name, count: "7", language: "zh", format: "json" });
      if (revision !== searchRevision) return;
      const places = (response.results || []).filter(isLocation);
      message.textContent = places.length ? "请选择城市" : "没有找到这个城市，可以试试城市拼音。";
      renderResults(places);
    } catch {
      if (revision !== searchRevision) return;
      message.textContent = "城市查询暂不可用，请稍后重试。";
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      message.textContent = "当前浏览器无法定位，可以直接搜索城市。";
      return;
    }
    const revision = ++selectionRevision;
    searchRevision += 1;
    results.replaceChildren();
    locateButton.disabled = true;
    message.textContent = "正在获取位置，请在浏览器提示中选择是否允许。";
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      locateButton.disabled = false;
      if (revision !== selectionRevision || !weatherDialog.open) return;
      selectPlace({ name: "定位附近", latitude: Math.round(coords.latitude * 10) / 10, longitude: Math.round(coords.longitude * 10) / 10 }, false);
    }, () => {
      locateButton.disabled = false;
      if (revision !== selectionRevision || !weatherDialog.open) return;
      message.textContent = "暂时无法定位，可以直接搜索城市。";
    }, { enableHighAccuracy: false, maximumAge: 300000, timeout: 8000 });
  }

  weatherButton.addEventListener("click", () => {
    results.replaceChildren();
    message.textContent = "";
    weatherDialog.showModal();
    if (detail.dataset.status === "unavailable") void loadWeather();
  });
  weatherDialog.addEventListener("close", () => {
    searchRevision += 1;
    selectionRevision += 1;
  });
  form.addEventListener("submit", searchCities);
  locateButton.addEventListener("click", locate);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastWeatherAttempt > 1800000) void loadWeather();
  });
  setInterval(() => {
    if (!document.hidden && Date.now() - lastWeatherAttempt > 1800000) void loadWeather();
  }, 60000);

  void loadWeather();
})();
