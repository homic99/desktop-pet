'use strict';

// 桌面宠物 M3：成长数值与本地存档。
// 纯逻辑与文件存储放在一起：exp / 等级由互动累计推导，companionDays 按本地自然日累计一次。
// v0.9.5 起移除喝水 / 久坐提醒，成长事件只保留点击桌宠；旧存档中的 water / sedentary 计数自动丢弃，exp 保留。

const fs = require('node:fs');
const path = require('node:path');

const GROWTH_FILE = 'growth.json';
const GROWTH_VERSION = 1;
const LEVEL_STEP = 100;
const CLICK_EXP = 2;

function toMs(value, fallback = Date.now()) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
}

function dateKey(now = Date.now()) {
  const date = new Date(toMs(now));
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyInteractions() {
  return { clicks: 0 };
}

function defaultGrowth(now = Date.now()) {
  const time = toMs(now);
  return {
    version: GROWTH_VERSION,
    createdAt: time,
    lastSeenDate: dateKey(time),
    companionDays: 1,
    exp: 0,
    interactions: emptyInteractions(),
  };
}

function sanitizeGrowth(input, now = Date.now()) {
  const time = toMs(now);
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawInteractions =
    source.interactions && typeof source.interactions === 'object' && !Array.isArray(source.interactions)
      ? source.interactions
      : {};
  const interactions = emptyInteractions();
  interactions.clicks = Math.max(0, Math.floor(Number(rawInteractions.clicks) || 0));
  const lastSeenDate = /^\d{4}-\d{2}-\d{2}$/.test(String(source.lastSeenDate || ''))
    ? String(source.lastSeenDate)
    : dateKey(time);
  return {
    version: GROWTH_VERSION,
    createdAt: toMs(source.createdAt, time),
    lastSeenDate,
    companionDays: Math.max(1, Math.floor(Number(source.companionDays) || 1)),
    exp: Math.max(0, Math.floor(Number(source.exp) || 0)),
    interactions,
  };
}

// 同一个本地自然日只累计一次陪伴天数；Folia 跨午夜运行也由主进程定时调用。
function touchDay(state, now = Date.now()) {
  const today = dateKey(now);
  // 已经是今天时直接返回原对象，主进程的 500ms 定时检查才能用引用判断是否变化。
  if (state && typeof state === 'object' && state.lastSeenDate === today) return state;
  const base = sanitizeGrowth(state, now);
  if (base.lastSeenDate === today) return base;
  return {
    ...base,
    lastSeenDate: today,
    companionDays: base.companionDays + 1,
  };
}

function levelInfo(exp) {
  const safeExp = Math.max(0, Math.floor(Number(exp) || 0));
  const level = Math.floor(safeExp / LEVEL_STEP) + 1;
  const levelExp = safeExp % LEVEL_STEP;
  return {
    level,
    exp: safeExp,
    levelExp,
    levelSpan: LEVEL_STEP,
    nextLevelAt: level * LEVEL_STEP,
    expToNext: LEVEL_STEP - levelExp,
  };
}

function recordEvent(state, kind, now = Date.now()) {
  if (kind !== 'click') return state;
  const base = touchDay(sanitizeGrowth(state, now), now);
  return {
    ...base,
    exp: base.exp + CLICK_EXP,
    interactions: {
      ...base.interactions,
      clicks: base.interactions.clicks + 1,
    },
  };
}

function growthSummary(state, now = Date.now()) {
  const safe = sanitizeGrowth(state, now);
  const info = levelInfo(safe.exp);
  return {
    ...info,
    companionDays: safe.companionDays,
    interactions: { ...safe.interactions },
    label: `Lv.${info.level} · 陪伴第 ${safe.companionDays} 天`,
    createdAt: safe.createdAt,
  };
}

function loadGrowth(dataDir, now = Date.now()) {
  const fallback = defaultGrowth(now);
  if (!dataDir) return fallback;
  const file = path.join(dataDir, GROWTH_FILE);
  try {
    return sanitizeGrowth(JSON.parse(fs.readFileSync(file, 'utf8')), now);
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      try {
        fs.copyFileSync(file, `${file}.bad`);
      } catch {
        // 备份损坏存档失败不影响使用默认成长数据
      }
    }
    return fallback;
  }
}

function saveGrowth(dataDir, state, now = Date.now()) {
  const safe = sanitizeGrowth(state, now);
  if (!dataDir) return safe;
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, GROWTH_FILE);
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(safe, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, file);
  return safe;
}

module.exports = {
  GROWTH_FILE,
  GROWTH_VERSION,
  LEVEL_STEP,
  CLICK_EXP,
  dateKey,
  defaultGrowth,
  sanitizeGrowth,
  touchDay,
  levelInfo,
  recordEvent,
  growthSummary,
  loadGrowth,
  saveGrowth,
};