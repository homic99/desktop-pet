// 桌面宠物 · 天气与定位（主进程纯逻辑，可注入 fetch / now 做单元测试）
// 定位：优先强制 IPv4 访问 ip.sb（区县级更细），用 BigDataCloud 反查中文地名；失败时回退 ipwho.is。
// 天气：Open-Meteo 当前天气（免 Key）。失败时保留上一次缓存，不阻塞桌宠主流程；
// 不上传任何本地数据，仅发送城市级经纬度。
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const outfits = require('../pet3d/outfits.js');

const CACHE_VERSION = 2;
const CACHE_FILE = 'weather.json';
const IPSB_URL = 'https://api.ip.sb/geoip';
const REVERSE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const LOCATION_URL = 'https://ipwho.is/?lang=zh-CN';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const LOCATION_FAMILY = 4;
const REQUEST_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 3;
const WEATHER_REFRESH_MS = 30 * 60 * 1000;
const LOCATION_REFRESH_MS = 6 * 60 * 60 * 1000;
const FAILURE_RETRY_MS = 5 * 60 * 1000;
const LOCATION_RETRY_BACKOFF_MS = 30 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 1000;
const MAX_RESPONSE_BYTES = 512 * 1024;
const USER_AGENT = 'desktop-pet/0.9.10';

const WEATHER_LABELS = Object.freeze({
  0: '晴',
  1: '晴间多云',
  2: '多云',
  3: '阴',
  45: '雾',
  48: '雾凇',
  51: '小毛毛雨',
  53: '毛毛雨',
  55: '大毛毛雨',
  56: '冻毛毛雨',
  57: '强冻毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '冻雨',
  67: '强冻雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪粒',
  80: '小阵雨',
  81: '阵雨',
  82: '强阵雨',
  85: '小阵雪',
  86: '大阵雪',
  95: '雷雨',
  96: '雷雨伴冰雹',
  99: '强雷雨伴冰雹',
});

// 所有降水/降雪/雷雨类 WMO 代码都归为 rain 类（换透明雨衣）。
const PRECIP_CODES = new Set([
  51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99,
]);

function round2(value) {
  return Math.round(value * 100) / 100;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function errorMessage(error) {
  if (!error) return 'unknown error';
  if (typeof error === 'string') return error;
  return error.message ? String(error.message) : String(error);
}

function weatherLabel(weatherCode) {
  const code = Number(weatherCode);
  return WEATHER_LABELS[code] || '多云';
}

// 天气分类：降水/雪优先，其次按温度（≥32 高温，≤10 寒冷），再按晴/多云区分晴朗与温和。
function classifyWeather(temperature, weatherCode) {
  const temp = finiteNumber(temperature);
  const code = finiteNumber(weatherCode);
  const label = weatherLabel(Number.isFinite(code) ? code : 2);
  if (Number.isFinite(code) && PRECIP_CODES.has(code)) {
    return { kind: 'rain', label, pool: outfits.weatherOutfitPool('rain') || [] };
  }
  if (Number.isFinite(temp) && temp >= 32) {
    return { kind: 'hot', label, pool: outfits.weatherOutfitPool('hot') || [] };
  }
  if (Number.isFinite(temp) && temp <= 10) {
    return { kind: 'cold', label, pool: outfits.weatherOutfitPool('cold') || [] };
  }
  if (code === 0 || code === 1) {
    return { kind: 'clear', label, pool: outfits.weatherOutfitPool('clear') || [] };
  }
  return { kind: 'mild', label, pool: [] };
}

function normalizeLocation(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.success === false) return null;
  const latitude = finiteNumber(raw.latitude);
  const longitude = finiteNumber(raw.longitude);
  if (latitude === null || longitude === null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  const city = String(raw.city || raw.region || '').trim();
  if (!city) return null;
  const locatedAtInput = finiteNumber(now);
  return {
    city,
    region: String(raw.region || '').trim(),
    prefecture: String(raw.prefecture || '').trim(),
    country: String(raw.country || '').trim(),
    latitude: round2(latitude),
    longitude: round2(longitude),
    locatedAt: locatedAtInput !== null ? locatedAtInput : Date.now(),
    source: String(raw.source || '').trim(),
  };
}

function normalizeWeather(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const current = raw.current && typeof raw.current === 'object' ? raw.current : raw;
  // 同时兼容 Open-Meteo 原始字段与 weather.json 中保存的归一化字段。
  const temperature = finiteNumber(current.temperature_2m !== undefined ? current.temperature_2m : current.temperature);
  const weatherCode = finiteNumber(current.weather_code !== undefined ? current.weather_code : current.weatherCode);
  if (temperature === null || weatherCode === null) return null;
  const isDay = finiteNumber(current.is_day !== undefined ? current.is_day : current.isDay);
  const precipitation = finiteNumber(current.precipitation);
  return {
    temperature: round1(temperature),
    weatherCode: Math.round(weatherCode),
    isDay: isDay === null ? 1 : Math.round(isDay),
    precipitation: precipitation === null ? 0 : round1(precipitation),
    timezone: String(raw.timezone || ''),
    fetchedAt: Number(now) || Date.now(),
  };
}

function buildSnapshot(location, weather) {
  const description = classifyWeather(weather.temperature, weather.weatherCode);
  const provider = String(location.source || 'ip').trim() || 'ip';
  return {
    ok: true,
    city: location.city,
    region: location.region || '',
    prefecture: location.prefecture || '',
    country: location.country || '',
    latitude: location.latitude,
    longitude: location.longitude,
    locatedAt: location.locatedAt,
    temperature: weather.temperature,
    weatherCode: weather.weatherCode,
    label: description.label,
    kind: description.kind,
    outfit: outfits.preferredOutfitForWeather(description.kind) || '',
    pool: description.pool.slice(),
    updatedAt: weather.fetchedAt,
    source: `${provider}/open-meteo`,
  };
}

function requestJson(urlString, timeoutMs, requestOptions = {}, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    let url;
    try {
      url = new URL(urlString);
    } catch (error) {
      done(reject, new Error('invalid URL'));
      return;
    }
    const client = url.protocol === 'http:' ? http : https;
    const family = Number(requestOptions.family) > 0 ? Number(requestOptions.family) : undefined;
    const req = client.get(
      url,
      {
        ...(family ? { family } : {}),
        headers: {
          accept: 'application/json',
          'accept-language': 'zh-CN,zh;q=0.9',
          'user-agent': USER_AGENT,
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            done(reject, new Error('too many redirects'));
            return;
          }
          let nextUrl;
          try {
            nextUrl = new URL(res.headers.location, url);
          } catch {
            done(reject, new Error('invalid redirect'));
            return;
          }
          if (nextUrl.protocol !== 'https:') {
            done(reject, new Error('insecure redirect'));
            return;
          }
          requestJson(nextUrl.toString(), timeoutMs, requestOptions, redirectsLeft - 1).then(
            (value) => done(resolve, value),
            (error) => done(reject, error),
          );
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          done(reject, new Error(`HTTP ${res.statusCode || 0}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('response too large'));
          }
        });
        res.on('end', () => {
          try {
            done(resolve, JSON.parse(body));
          } catch (error) {
            done(reject, new Error('invalid JSON'));
          }
        });
        res.on('error', (error) => done(reject, error));
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', (error) => done(reject, error));
  });
}

async function fetchJson(url, options = {}) {
  const fetchImpl = options.fetchImpl;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : REQUEST_TIMEOUT_MS;
  if (typeof fetchImpl === 'function') {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (controller) controller.abort();
    }, timeoutMs);
    try {
      const response = await fetchImpl(url, {
        signal: controller ? controller.signal : undefined,
        headers: {
          accept: 'application/json',
          'accept-language': 'zh-CN,zh;q=0.9',
          'user-agent': USER_AGENT,
        },
      });
      if (!response || !response.ok) {
        throw new Error(`HTTP ${response ? response.status : 0}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }
  // 生产环境统一走 Node http/https，强制 IPv4，避免双栈出口切到 IPv6 导致城市漂移。
  const family = options.family === undefined ? LOCATION_FAMILY : Number(options.family) || 0;
  return requestJson(url, timeoutMs, { family });
}

function cleanText(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
}

function normalizeCountryName(value) {
  const text = cleanText(value);
  if (!text) return '中国';
  if (/中国|中华人民共和国|中華人民共和國|China/i.test(text)) return '中国';
  return text;
}

function normalizeChineseNames(raw) {
  if (!raw || typeof raw !== 'object') return { city: '', prefecture: '', region: '', country: '' };
  const locality = cleanText(raw.locality).replace(/寧/g, '宁');
  const city = cleanText(raw.city);
  const localityIsCity = /(市|县|区|旗)$/.test(locality) && locality.length <= 8;
  const displayCity = localityIsCity ? locality : city || locality;
  return {
    city: displayCity,
    prefecture: city && city !== displayCity ? city : '',
    region: cleanText(raw.principalSubdivision),
    country: normalizeCountryName(raw.countryName),
  };
}

async function locateByIp(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const at = now();
  const geoOptions = { ...options, family: LOCATION_FAMILY };
  let ipSbLocation = null;
  let ipSbError = null;
  try {
    const raw = await fetchJson(IPSB_URL, geoOptions);
    ipSbLocation = normalizeLocation(
      {
        ...raw,
        country: normalizeCountryName(raw && raw.country),
        source: 'ip.sb',
      },
      at,
    );
  } catch (error) {
    ipSbError = error;
  }
  if (ipSbLocation) {
    try {
      const params = new URLSearchParams({
        latitude: String(ipSbLocation.latitude),
        longitude: String(ipSbLocation.longitude),
        localityLanguage: 'zh-Hans',
      });
      const reverse = await fetchJson(`${REVERSE_URL}?${params.toString()}`, geoOptions);
      const names = normalizeChineseNames(reverse);
      if (names.city) {
        return normalizeLocation(
          {
            ...ipSbLocation,
            city: names.city,
            prefecture: names.prefecture,
            region: names.region || ipSbLocation.region,
            country: names.country || ipSbLocation.country,
            source: 'ip.sb+bigdatacloud',
          },
          at,
        );
      }
    } catch (error) {}
    // 中文反查失败时，用 ipwho.is 的中文城市名兜底，但坐标仍保留更细的 ip.sb 结果。
    try {
      const raw = await fetchJson(LOCATION_URL, geoOptions);
      const loc = normalizeLocation(raw, at);
      if (loc) {
        return normalizeLocation(
          {
            ...ipSbLocation,
            city: loc.city,
            prefecture: loc.prefecture || ipSbLocation.prefecture,
            region: loc.region || ipSbLocation.region,
            country: normalizeCountryName(raw && raw.country),
            source: 'ip.sb/ipwho.is',
          },
          at,
        );
      }
    } catch (error) {}
    return normalizeLocation({ ...ipSbLocation, locatedAt: at }, at);
  }
  try {
    const raw = await fetchJson(LOCATION_URL, geoOptions);
    const location = normalizeLocation(
      {
        ...raw,
        country: normalizeCountryName(raw && raw.country),
        source: 'ipwho.is',
      },
      at,
    );
    if (!location) throw new Error('IP 定位结果无效');
    return location;
  } catch (error) {
    if (ipSbError) throw new Error(errorMessage(error));
    throw error;
  }
}

async function fetchWeather(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const latitude = finiteNumber(options.latitude);
  const longitude = finiteNumber(options.longitude);
  if (latitude === null || longitude === null) throw new Error('天气坐标无效');
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,weather_code,is_day,precipitation',
    timezone: 'auto',
  });
  const raw = await fetchJson(`${WEATHER_URL}?${params.toString()}`, options);
  const weather = normalizeWeather(raw, now());
  if (!weather) throw new Error('天气数据无效');
  return weather;
}

function sanitizeCache(input) {
  if (!input || typeof input !== 'object') return null;
  const legacy = Number(input.version) !== CACHE_VERSION;
  const rawLocation = input.location && typeof input.location === 'object' ? input.location : input.location;
  const locationInput = legacy && rawLocation && typeof rawLocation === 'object'
    ? { ...rawLocation, locatedAt: 0 }
    : rawLocation;
  const location = normalizeLocation(locationInput, locationInput && locationInput.locatedAt);
  const weather = normalizeWeather(input.weather, input.weather && input.weather.fetchedAt);
  if (!location || !weather) return null;
  return {
    version: CACHE_VERSION,
    location,
    weather,
    snapshot: buildSnapshot(location, weather),
    lastAttemptAt: legacy ? 0 : finiteNumber(input.lastAttemptAt) || 0,
  };
}

function cachePath(dataDir) {
  return path.join(dataDir, CACHE_FILE);
}

function loadWeatherCache(dataDir) {
  if (!dataDir) return null;
  const file = cachePath(dataDir);
  try {
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return sanitizeCache(raw);
  } catch (error) {
    try {
      if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bad`);
    } catch (backupError) {}
    return null;
  }
}

function saveWeatherCache(dataDir, cache) {
  if (!dataDir) return false;
  const file = cachePath(dataDir);
  const temp = `${file}.tmp`;
  const payload = {
    version: CACHE_VERSION,
    location: cache.location,
    weather: cache.weather,
    snapshot: cache.snapshot,
    lastAttemptAt: cache.lastAttemptAt || Date.now(),
  };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(temp, file);
  return true;
}

function createWeatherService(options = {}) {
  const dataDir = options.dataDir || '';
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const log = typeof options.log === 'function' ? options.log : () => {};
  const fetchOptions = {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  };
  let cache = options.initialCache !== undefined ? sanitizeCache(options.initialCache) : loadWeatherCache(dataDir);
  let inFlight = null;
  let activeWillLocate = false;
  let followUpForce = null;
  let lastError = '';
  let lastAttemptAt = cache ? Number(cache.lastAttemptAt) || 0 : 0;

  function getSnapshot() {
    return cache && cache.snapshot ? { ...cache.snapshot, pool: Array.isArray(cache.snapshot.pool) ? cache.snapshot.pool.slice() : [] } : null;
  }

  function needsRefresh(at = now()) {
    const current = Number(at) || now();
    const lastAttempt = Math.max(Number(cache ? cache.lastAttemptAt : 0) || 0, Number(lastAttemptAt) || 0);
    if (!cache || !cache.location || !cache.weather) {
      if (lastError && lastAttempt && current - lastAttempt < FAILURE_RETRY_MS) return false;
      return true;
    }
    const weatherDue = current - Number(cache.weather.fetchedAt) >= WEATHER_REFRESH_MS;
    const locationDue = current - Number(cache.location.locatedAt) >= LOCATION_REFRESH_MS;
    if (!weatherDue && !locationDue) return false;
    // 失败后 5 分钟内不重试，避免离线或接口异常时每分钟请求。
    if (lastError && lastAttempt && current - lastAttempt < FAILURE_RETRY_MS) return false;
    // 定位失败但仍用旧位置拿到天气时，30 分钟内不重复尝试定位（避免每 60 秒重试）。
    if (locationDue && lastAttempt && current - lastAttempt < LOCATION_RETRY_BACKOFF_MS) return false;
    return true;
  }

  async function doRefresh(forceLocation, reason) {
    const at = now();
    lastAttemptAt = at;
    let location = cache && cache.location ? cache.location : null;
    const locationStale = forceLocation || !location || at - Number(location.locatedAt) >= LOCATION_REFRESH_MS;
    let refreshedLocation = false;
    if (locationStale) {
      try {
        location = await locateByIp({ ...fetchOptions, now });
        refreshedLocation = true;
        log(`located city=${location.city} region=${location.region || ''} prefecture=${location.prefecture || ''} lat=${location.latitude} lon=${location.longitude} source=${location.source || ''} reason=${reason}`);
      } catch (error) {
        const message = errorMessage(error);
        if (!location) {
          lastError = `定位失败：${message}`;
          log(`location failed reason=${reason}: ${message}`);
          return { ok: false, error: lastError, snapshot: null };
        }
        log(`location failed reason=${reason}: ${message}; using cached city=${location.city}`);
      }
    }
    if (!location) {
      lastError = '定位失败：没有可用位置';
      return { ok: false, error: lastError, snapshot: getSnapshot() };
    }
    try {
      const weather = await fetchWeather({
        ...fetchOptions,
        now,
        latitude: location.latitude,
        longitude: location.longitude,
      });
      const snapshot = buildSnapshot(location, weather);
      cache = {
        version: CACHE_VERSION,
        location,
        weather,
        snapshot,
        lastAttemptAt: at,
      };
      saveWeatherCache(dataDir, cache);
      lastError = '';
      log(`updated city=${snapshot.city} temp=${snapshot.temperature} code=${snapshot.weatherCode} label=${snapshot.label} kind=${snapshot.kind} reason=${reason}`);
      return { ok: true, snapshot: getSnapshot(), refreshedLocation };
    } catch (error) {
      const message = errorMessage(error);
      lastError = `天气获取失败：${message}`;
      log(`weather failed reason=${reason}: ${message}`);
      return { ok: false, error: lastError, snapshot: getSnapshot() };
    }
  }

  function startRefresh(forceLocation, reason) {
    const currentLocation = cache && cache.location ? cache.location : null;
    activeWillLocate = Boolean(
      forceLocation ||
        !currentLocation ||
        now() - Number(currentLocation.locatedAt) >= LOCATION_REFRESH_MS,
    );
    const task = doRefresh(forceLocation, reason).finally(() => {
      if (inFlight === task) {
        inFlight = null;
        activeWillLocate = false;
      }
    });
    inFlight = task;
    return task;
  }

  function refresh(options = {}) {
    const reason = options.reason ? String(options.reason) : 'auto';
    const forceLocation = Boolean(options.forceLocation);
    if (inFlight) {
      // 已有刷新本来就会重新定位时直接复用；否则（例如启动时只刷天气）把强制刷新排队到当前请求结束后，
      // 避免用户点「重新定位与天气」时被正在进行的旧请求吞掉。
      if (!forceLocation || activeWillLocate) return inFlight;
      if (!followUpForce) {
        followUpForce = inFlight
          .catch(() => null)
          .then(() => {
            followUpForce = null;
            return startRefresh(true, reason);
          });
      }
      return followUpForce;
    }
    return startRefresh(forceLocation, reason);
  }

  return {
    getSnapshot,
    needsRefresh,
    refresh,
    getLastError: () => lastError,
  };
}

module.exports = {
  CACHE_VERSION,
  CACHE_FILE,
  IPSB_URL,
  REVERSE_URL,
  LOCATION_URL,
  LOCATION_FAMILY,
  WEATHER_URL,
  REQUEST_TIMEOUT_MS,
  MAX_REDIRECTS,
  WEATHER_REFRESH_MS,
  LOCATION_REFRESH_MS,
  FAILURE_RETRY_MS,
  LOCATION_RETRY_BACKOFF_MS,
  CHECK_INTERVAL_MS,
  WEATHER_LABELS,
  classifyWeather,
  weatherLabel,
  normalizeLocation,
  normalizeChineseNames,
  normalizeWeather,
  buildSnapshot,
  locateByIp,
  fetchWeather,
  sanitizeCache,
  loadWeatherCache,
  saveWeatherCache,
  createWeatherService,
  fetchJson,
};