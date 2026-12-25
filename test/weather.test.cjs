'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const weather = require('../lib/weather.cjs');
const outfits = require('../pet3d/outfits.js');
const configLib = require('../lib/config.cjs');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-weather-'));
}

function seeded(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

const IPSB_OK = {
  ip: '120.229.231.117',
  city: 'Puning',
  region: 'Guangdong',
  country: 'China',
  latitude: 23.3211,
  longitude: 116.1765,
};

const REVERSE_OK = {
  locality: '普宁市',
  city: '揭阳市',
  principalSubdivision: '广东省',
  countryName: '中华人民共和国',
};

const IPWHO_OK = {
  success: true,
  city: '揭阳',
  region: '广东省',
  country: '中国',
  latitude: 23.5418374,
  longitude: 116.3658131,
};

function openMeteo(temp, code, extra = {}) {
  return {
    timezone: extra.timezone || 'Asia/Shanghai',
    current: {
      temperature_2m: temp,
      weather_code: code,
      is_day: 1,
      precipitation: 0,
      ...extra.current,
    },
  };
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

test('天气配置：默认开启，旧配置自动补默认值，关闭状态可持久化', () => {
  assert.equal(configLib.DEFAULT_CONFIG.weatherLink, true);
  assert.equal(configLib.sanitizeConfig({}).weatherLink, true);
  assert.equal(configLib.sanitizeConfig({ weatherLink: false }).weatherLink, false);
  assert.equal(configLib.sanitizeConfig({ weatherLink: 0 }).weatherLink, false);
  assert.equal(configLib.sanitizeConfig({ weatherLink: 'false' }).weatherLink, true);

  const dir = tempDir();
  configLib.saveConfig(dir, { ...configLib.DEFAULT_CONFIG, weatherLink: false, luluOutfit: 'bath' });
  const loaded = configLib.loadConfig(dir);
  assert.equal(loaded.weatherLink, false);
  assert.equal(loaded.luluOutfit, 'bath');
});

test('天气分类与造型映射：雨雪、高温、寒冷、晴朗、温和', () => {
  const rain = weather.classifyWeather(18, 61);
  assert.equal(rain.kind, 'rain');
  assert.equal(rain.label, '小雨');
  assert.deepEqual(rain.pool, ['raincoat']);
  assert.equal(outfits.preferredOutfitForWeather('rain'), 'raincoat');

  // 降水优先于高温
  assert.equal(weather.classifyWeather(35, 61).kind, 'rain');
  // 雪也归入雨雪池，显示具体雪量
  const snow = weather.classifyWeather(2, 71);
  assert.equal(snow.kind, 'rain');
  assert.equal(snow.label, '小雪');

  const hot = weather.classifyWeather(35, 0);
  assert.equal(hot.kind, 'hot');
  assert.equal(hot.label, '晴');
  assert.deepEqual(hot.pool, ['swim']);
  assert.equal(outfits.preferredOutfitForWeather('hot'), 'swim');

  const hotCloudy = weather.classifyWeather(32, 3);
  assert.equal(hotCloudy.kind, 'hot');

  const cold = weather.classifyWeather(5, 3);
  assert.equal(cold.kind, 'cold');
  assert.equal(cold.label, '阴');
  assert.deepEqual(cold.pool, ['bath', 'snow', 'classic', 'karaoke']);
  assert.equal(outfits.preferredOutfitForWeather('cold'), 'bath');
  assert.equal(weather.classifyWeather(10, 1).kind, 'cold');

  const clear = weather.classifyWeather(20, 0);
  assert.equal(clear.kind, 'clear');
  assert.equal(clear.label, '晴');
  assert.deepEqual(clear.pool, ['classic', 'sunny', 'karaoke']);
  assert.equal(outfits.preferredOutfitForWeather('clear'), 'classic');
  assert.equal(weather.classifyWeather(20, 1).kind, 'clear');

  const mild = weather.classifyWeather(20, 3);
  assert.equal(mild.kind, 'mild');
  assert.equal(mild.label, '阴');
  assert.deepEqual(mild.pool, []);
  assert.equal(outfits.preferredOutfitForWeather('mild'), '');
  assert.equal(outfits.weatherOutfitPool('mild'), null);
  assert.equal(outfits.normalizeWeatherKind('unknown'), 'mild');
});

test('天气造型池：限定轮换不越界、单套池保持不动、双套池交替', () => {
  const deck = outfits.createRotationDeck(seeded(7));

  deck.reset('classic', ['raincoat']);
  assert.equal(deck.next('classic'), 'raincoat');
  deck.reset('raincoat', ['raincoat']);
  assert.equal(deck.next('raincoat'), '');
  assert.equal(deck.size(), 0);

  deck.reset('swim', ['swim']);
  assert.equal(deck.next('swim'), '');
  assert.equal(deck.size(), 0);

  deck.reset('classic', ['classic']);
  assert.equal(deck.next('classic'), '');
  assert.equal(deck.size(), 0);

  // 无限制池：仍保持原 4 套洗牌轮换
  deck.reset('classic');
  const seen = new Set();
  let current = 'classic';
  for (let i = 0; i < 4; i += 1) {
    const next = deck.next(current);
    assert.ok(outfits.OUTFIT_IDS.includes(next));
    assert.notEqual(next, current);
    seen.add(next);
    current = next;
  }
  assert.equal(seen.size, 4);
  assert.ok(!seen.has('classic'));
});

test('定位与天气接口：IPv4 优先解析区县中文地名、坐标与 WMO 天气码；异常被拒绝并支持回退', async () => {
  const now = 1_700_000_000_000;
  const calls = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    calls.push(href);
    if (href.includes('api.ip.sb')) return jsonResponse(IPSB_OK);
    if (href.includes('bigdatacloud.net')) return jsonResponse(REVERSE_OK);
    if (href.includes('ipwho.is')) return jsonResponse(IPWHO_OK);
    return jsonResponse(openMeteo(20.34, 0));
  };
  const location = await weather.locateByIp({ fetchImpl, timeoutMs: 1000, now: () => now });
  assert.equal(location.city, '普宁市');
  assert.equal(location.prefecture, '揭阳市');
  assert.equal(location.region, '广东省');
  assert.equal(location.country, '中国');
  assert.equal(location.latitude, 23.32);
  assert.equal(location.longitude, 116.18);
  assert.equal(location.locatedAt, now);
  assert.equal(location.source, 'ip.sb+bigdatacloud');
  assert.equal(weather.LOCATION_FAMILY, 4);
  assert.ok(calls[0].startsWith('https://api.ip.sb/geoip'));
  assert.ok(calls[1].includes('latitude=23.32') && calls[1].includes('longitude=116.18'));
  assert.ok(calls[1].includes('localityLanguage=zh-Hans'));

  const reading = await weather.fetchWeather({
    fetchImpl,
    timeoutMs: 1000,
    now: () => now + 10,
    latitude: location.latitude,
    longitude: location.longitude,
  });
  assert.equal(reading.temperature, 20.3);
  assert.equal(reading.weatherCode, 0);
  assert.equal(reading.fetchedAt, now + 10);
  const weatherUrl = calls[2];
  assert.ok(weatherUrl.includes('latitude=23.32'));
  assert.ok(weatherUrl.includes('longitude=116.18'));
  assert.ok(weatherUrl.includes('current=temperature_2m%2Cweather_code%2Cis_day%2Cprecipitation'));

  // 中文反查失败：保留 ip.sb 更细坐标，城市名回退 ipwho.is 中文名。
  const reverseFailed = await weather.locateByIp({
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes('api.ip.sb')) return jsonResponse(IPSB_OK);
      if (href.includes('bigdatacloud.net')) throw new Error('reverse down');
      if (href.includes('ipwho.is')) return jsonResponse(IPWHO_OK);
      throw new Error('unexpected');
    },
    now: () => now,
  });
  assert.equal(reverseFailed.city, '揭阳');
  assert.equal(reverseFailed.latitude, 23.32);
  assert.equal(reverseFailed.longitude, 116.18);
  assert.equal(reverseFailed.source, 'ip.sb/ipwho.is');

  // ip.sb 失败：回退 ipwho.is（强制 IPv4 后为中文地级市）。
  const fallbackWho = await weather.locateByIp({
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes('api.ip.sb')) throw new Error('ip.sb down');
      if (href.includes('ipwho.is')) return jsonResponse(IPWHO_OK);
      throw new Error('unexpected');
    },
    now: () => now,
  });
  assert.equal(fallbackWho.city, '揭阳');
  assert.equal(fallbackWho.latitude, 23.54);
  assert.equal(fallbackWho.longitude, 116.37);
  assert.equal(fallbackWho.source, 'ipwho.is');

  await assert.rejects(
    () => weather.locateByIp({ fetchImpl: async () => jsonResponse({ success: false, message: 'reserved range' }), now: () => now }),
    /定位结果无效/,
  );
  await assert.rejects(
    () => weather.fetchWeather({ fetchImpl: async () => jsonResponse({ current: { temperature_2m: null, weather_code: 0 } }), latitude: 23, longitude: 116 }),
    /天气数据无效/,
  );
  await assert.rejects(
    () => weather.locateByIp({ fetchImpl: async () => jsonResponse({ message: 'nope' }, 500), now: () => now }),
    /HTTP 500/,
  );
});

test('天气服务：首次刷新写入缓存，30 分钟天气 / 6 小时定位过期，失败保留旧缓存', async () => {
  const dir = tempDir();
  let now = 1_700_000_000_000;
  const calls = [];
  let failLocation = false;
  let failWeather = false;
  let currentTemp = 20.3;
  let currentCode = 0;
  const fetchImpl = async (url) => {
    const href = String(url);
    calls.push({ href, at: now });
    if (href.includes('api.ip.sb')) {
      if (failLocation) throw new Error('ip.sb down');
      return jsonResponse(IPSB_OK);
    }
    if (href.includes('bigdatacloud.net')) {
      if (failLocation) throw new Error('bdc down');
      return jsonResponse(REVERSE_OK);
    }
    if (href.includes('ipwho.is')) {
      if (failLocation) throw new Error('ipwho down');
      return jsonResponse(IPWHO_OK);
    }
    if (failWeather) throw new Error('meteo down');
    return jsonResponse(openMeteo(currentTemp, currentCode));
  };
  const logs = [];
  const service = weather.createWeatherService({
    dataDir: dir,
    fetchImpl,
    now: () => now,
    log: (message) => logs.push(message),
  });

  assert.equal(service.getSnapshot(), null);
  assert.equal(service.needsRefresh(), true);
  const first = await service.refresh({ reason: 'test' });
  assert.equal(first.ok, true);
  assert.equal(first.refreshedLocation, true);
  assert.equal(calls.length, 3, '应依次请求 ip.sb、BigDataCloud 反查与 Open-Meteo');
  assert.equal(first.snapshot.city, '普宁市');
  assert.equal(first.snapshot.prefecture, '揭阳市');
  assert.equal(first.snapshot.source, 'ip.sb+bigdatacloud/open-meteo');
  assert.equal(first.snapshot.temperature, 20.3);
  assert.equal(first.snapshot.kind, 'clear');
  assert.equal(first.snapshot.outfit, 'classic');
  assert.deepEqual(first.snapshot.pool, ['classic', 'sunny', 'karaoke']);
  assert.equal(service.needsRefresh(), false);
  assert.ok(fs.existsSync(path.join(dir, weather.CACHE_FILE)));

  const cached = weather.loadWeatherCache(dir);
  assert.equal(cached.version, weather.CACHE_VERSION);
  assert.equal(cached.snapshot.city, '普宁市');
  assert.equal(cached.location.latitude, 23.32);

  // 旧版缓存（v1）自动失效定位与重试计时，升级后立即重新定位，同时保留旧快照作离线兜底。
  const legacy = weather.sanitizeCache({
    version: 1,
    location: { city: '汕头', region: '广东省', country: '中国', latitude: 23.35, longitude: 116.68, locatedAt: now },
    weather: { temperature: 19.9, weatherCode: 0, isDay: 1, precipitation: 0, timezone: 'Asia/Shanghai', fetchedAt: now },
    lastAttemptAt: now,
  });
  assert.equal(legacy.version, weather.CACHE_VERSION);
  assert.equal(legacy.location.city, '汕头');
  assert.equal(legacy.location.locatedAt, 0);
  assert.equal(legacy.lastAttemptAt, 0);

  // 29 分钟内不刷新
  now += 29 * 60 * 1000;
  assert.equal(service.needsRefresh(), false);

  // 超过 30 分钟后只刷新天气，不重新定位
  now += 2 * 60 * 1000;
  assert.equal(service.needsRefresh(), true);
  currentTemp = 33.2;
  const second = await service.refresh({ reason: 'weather-stale' });
  assert.equal(second.ok, true);
  assert.equal(second.refreshedLocation, false);
  assert.equal(second.snapshot.kind, 'hot');
  assert.equal(second.snapshot.temperature, 33.2);
  assert.equal(calls.length, 4, '只应新增一次天气请求');
  assert.ok(calls[3].href.includes('api.open-meteo.com'));

  // 天气失败：返回失败但保留上次快照与缓存
  now += 31 * 60 * 1000;
  failWeather = true;
  const failed = await service.refresh({ reason: 'weather-fail' });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /天气获取失败/);
  assert.equal(failed.snapshot.city, '普宁市');
  assert.equal(failed.snapshot.temperature, 33.2);
  assert.equal(service.getSnapshot().temperature, 33.2);
  assert.match(service.getLastError(), /meteo down/);
  assert.ok(logs.some((line) => line.includes('weather failed')));
  assert.equal(service.needsRefresh(), false, '失败后 5 分钟内不应重试');
  now += 4 * 60 * 1000;
  assert.equal(service.needsRefresh(), false);
  now += 2 * 60 * 1000;
  assert.equal(service.needsRefresh(), true);

  // 定位失败但仍有旧位置：沿用旧位置继续拿天气
  now += 7 * 60 * 60 * 1000;
  failWeather = false;
  failLocation = true;
  currentCode = 61;
  currentTemp = 19.4;
  const callsBefore = calls.length;
  const third = await service.refresh({ reason: 'location-fail' });
  assert.equal(third.ok, true);
  assert.equal(third.refreshedLocation, false);
  assert.equal(third.snapshot.city, '普宁市');
  assert.equal(third.snapshot.kind, 'rain');
  assert.equal(third.snapshot.outfit, 'raincoat');
  assert.equal(third.snapshot.temperature, 19.4);
  assert.equal(calls.length, callsBefore + 3, 'ip.sb / ipwho 各失败一次后仍应尝试天气请求');
  assert.ok(logs.some((line) => line.includes('using cached city=普宁市')));
  assert.equal(service.needsRefresh(), false, '定位失败后 30 分钟内不重复尝试定位');

  // 强制刷新定位：失败后仍沿用旧位置
  failLocation = false;
  const forced = await service.refresh({ forceLocation: true, reason: 'manual' });
  assert.equal(forced.ok, true);
  assert.equal(forced.refreshedLocation, true);
});

test('天气请求拒绝降级重定向；自动刷新期间的手动强制定位会排队而不是被吞掉', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(302, { Location: 'http://127.0.0.1:1/next' });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await assert.rejects(
      () => weather.fetchJson(`http://127.0.0.1:${port}/start`, { timeoutMs: 2000, family: 4 }),
      /insecure redirect/,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(weather.MAX_REDIRECTS, 3);

  const dir = tempDir();
  try {
    let now = 1_700_000_000_000;
    const calls = [];
    let gate = null;
    let releaseGate = null;
    const fetchImpl = async (url) => {
      const href = String(url);
      calls.push(href);
      if (href.includes('api.ip.sb')) return jsonResponse(IPSB_OK);
      if (href.includes('bigdatacloud.net')) return jsonResponse(REVERSE_OK);
      if (href.includes('ipwho.is')) return jsonResponse(IPWHO_OK);
      if (gate) await gate;
      return jsonResponse(openMeteo(20.3, 0));
    };
    const service = weather.createWeatherService({ dataDir: dir, fetchImpl, now: () => now });
    const seeded = await service.refresh({ reason: 'seed' });
    assert.equal(seeded.ok, true);
    const baseCalls = calls.length;
    assert.equal(baseCalls, 3);

    // 31 分钟后：天气过期、位置仍新鲜；自动刷新只请求天气。
    now += 31 * 60 * 1000;
    gate = new Promise((resolve) => {
      releaseGate = resolve;
    });
    const auto = service.refresh({ reason: 'auto' });
    for (let i = 0; i < 50 && calls.length <= baseCalls; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(calls.length, baseCalls + 1, '自动刷新应先发出天气请求');

    const manual = service.refresh({ forceLocation: true, reason: 'manual' });
    assert.equal(calls.length, baseCalls + 1, '手动强制定位应排队到当前自动刷新结束后再执行');

    const pendingGate = gate;
    gate = null;
    releaseGate();
    await pendingGate;
    const autoResult = await auto;
    const manualResult = await manual;
    assert.equal(autoResult.refreshedLocation, false);
    assert.equal(manualResult.refreshedLocation, true);
    assert.equal(calls.filter((href) => href.includes('api.ip.sb')).length, 2);
    assert.equal(calls.filter((href) => href.includes('api.open-meteo.com')).length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('天气服务：没有缓存且定位失败时返回空快照；损坏缓存自动降级', async () => {
  const dir = tempDir();
  const service = weather.createWeatherService({
    dataDir: dir,
    fetchImpl: async () => {
      throw new Error('offline');
    },
    now: () => 1_700_000_000_000,
  });
  const result = await service.refresh({ reason: 'startup' });
  assert.equal(result.ok, false);
  assert.equal(result.snapshot, null);
  assert.match(result.error, /定位失败/);
  assert.equal(service.getSnapshot(), null);
  assert.equal(service.needsRefresh(), false, '无缓存失败后 5 分钟内不应重试');
  assert.equal(fs.existsSync(path.join(dir, weather.CACHE_FILE)), false);

  const corruptDir = tempDir();
  fs.writeFileSync(path.join(corruptDir, weather.CACHE_FILE), '{broken json', 'utf8');
  assert.equal(weather.loadWeatherCache(corruptDir), null);
  assert.equal(fs.existsSync(path.join(corruptDir, `${weather.CACHE_FILE}.bad`)), true);
  assert.equal(weather.sanitizeCache({ location: { city: 'x' } }), null);
});

test('天气联动接线：主进程、设置页、渲染层与清单文档齐全', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.cjs'), 'utf8');
  const client = fs.readFileSync(path.join(ROOT, 'client.mjs'), 'utf8');
  const petJs = fs.readFileSync(path.join(ROOT, 'pet.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'mod.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const market = fs.readFileSync(path.join(ROOT, 'MARKET.md'), 'utf8');

  assert.match(main, /require\('\.\/lib\/weather\.cjs'\)/);
  assert.match(main, /weather: buildWeatherState\(now\)/);
  assert.match(main, /weatherMenuLabel\(/);
  assert.match(main, /天气联动换装/);
  assert.match(main, /立即刷新定位与天气/);
  assert.match(main, /set-weather-link/);
  assert.match(main, /toggle-weather-link/);
  assert.match(main, /refresh-weather/);
  assert.match(main, /safePatch\.weatherLink = patch\.weatherLink/);
  assert.match(main, /function applyWeatherOutfit/);
  assert.match(main, /function initWeather/);
  assert.match(main, /initWeather\(\);/);
  assert.match(main, /if \(weatherTimer\) clearInterval\(weatherTimer\)/);
  assert.match(main, /weatherLink=\$\{config\.weatherLink\}/);

  assert.match(client, /'weatherLink'/);
  assert.match(client, /key: 'weatherLink'/);
  assert.match(client, /天气联动换装/);
  assert.match(client, /IPv4/);
  assert.match(client, /区县级优先/);

  assert.match(petJs, /allowedOutfitPool/);
  assert.match(petJs, /weatherDeckSignature/);
  assert.match(petJs, /outfitDeckKey = outfitDeckSignature\(nextOutfit, allowedOutfitPool\(\)\)/);
  assert.match(petJs, /weather: state\.weather \? \{ \.\.\.state\.weather \} : null/);
  assert.match(petJs, /outfitPool: allowedOutfitPool\(\)/);
  assert.match(petJs, /pool: allowedOutfitPool\(\)/);

  assert.ok(manifest.description.includes('天气联动'));
  assert.ok(manifest.description.includes('Open-Meteo'));
  assert.ok(!manifest.description.includes('不联网'));
  assert.ok(readme.includes('天气联动'));
  assert.ok(readme.includes('Open-Meteo'));
  assert.ok(changelog.includes('天气联动'));
  assert.ok(market.includes('天气联动'));
  assert.ok(market.includes('Open-Meteo'));
});