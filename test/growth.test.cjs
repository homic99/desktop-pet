'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  GROWTH_FILE,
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
} = require('../lib/growth.cjs');

const T0 = new Date(2026, 11, 22, 10, 0, 0).getTime();
const NEXT_DAY = new Date(2026, 11, 23, 9, 30, 0).getTime();

test('dateKey 与默认成长档案', () => {
  assert.equal(dateKey(T0), '2026-12-22');
  const growth = defaultGrowth(T0);
  assert.equal(growth.version, 1);
  assert.equal(growth.companionDays, 1);
  assert.equal(growth.exp, 0);
  assert.equal(growth.lastSeenDate, '2026-12-22');
  assert.deepEqual(growth.interactions, { clicks: 0 });
  const summary = growthSummary(growth, T0);
  assert.equal(summary.level, 1);
  assert.equal(summary.exp, 0);
  assert.equal(summary.expToNext, 100);
  assert.equal(summary.label, 'Lv.1 · 陪伴第 1 天');
});

test('等级每 100 成长值升一级', () => {
  assert.equal(LEVEL_STEP, 100);
  assert.deepEqual(levelInfo(0), {
    level: 1,
    exp: 0,
    levelExp: 0,
    levelSpan: 100,
    nextLevelAt: 100,
    expToNext: 100,
  });
  assert.equal(levelInfo(99).level, 1);
  assert.equal(levelInfo(99).expToNext, 1);
  assert.equal(levelInfo(100).level, 2);
  assert.equal(levelInfo(100).levelExp, 0);
  assert.equal(levelInfo(255).level, 3);
  assert.equal(levelInfo(255).levelExp, 55);
  assert.equal(levelInfo(255).expToNext, 45);
  assert.equal(levelInfo(-20).level, 1);
  assert.equal(levelInfo('bad').exp, 0);
});

test('点击互动按规则累加成长值与次数，旧提醒事件不再生效', () => {
  let growth = defaultGrowth(T0);
  growth = recordEvent(growth, 'click', T0 + 1000);
  assert.equal(growth.exp, 2);
  assert.equal(CLICK_EXP, 2);
  assert.deepEqual(growth.interactions, { clicks: 1 });

  growth = recordEvent(growth, 'click', T0 + 2000);
  assert.equal(growth.exp, 4);
  assert.deepEqual(growth.interactions, { clicks: 2 });

  for (const kind of ['water', 'sedentary', 'unknown']) {
    assert.equal(recordEvent(growth, kind, T0 + 3000), growth);
  }
  assert.equal(Object.keys(growth.interactions).length, 1);
});

test('陪伴天数同一个本地自然日只算一次，跨日累计并随互动写入', () => {
  const day1 = defaultGrowth(T0);
  assert.equal(touchDay(day1, T0 + 3 * 60 * 60 * 1000), day1);

  const day2 = touchDay(day1, NEXT_DAY);
  assert.notEqual(day2, day1);
  assert.equal(day2.companionDays, 2);
  assert.equal(day2.lastSeenDate, '2026-12-23');
  assert.equal(touchDay(day2, NEXT_DAY + 5000), day2);

  // 隔了多天再打开也只累计一次（不会按自然日差跳很多天）
  const later = new Date(2026, 11, 30, 8, 0, 0).getTime();
  const resumed = touchDay(day2, later);
  assert.equal(resumed.companionDays, 3);

  const clickedNextDay = recordEvent(day1, 'click', NEXT_DAY);
  assert.equal(clickedNextDay.companionDays, 2);
  assert.equal(clickedNextDay.exp, 2);
});

test('成长档案可原子保存并读回，旧存档保留成长值并丢弃提醒计数', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-growth-'));
  try {
    assert.equal(fs.existsSync(path.join(dir, GROWTH_FILE)), false);
    const initial = loadGrowth(dir, T0);
    assert.equal(initial.companionDays, 1);
    assert.equal(initial.exp, 0);

    let growth = defaultGrowth(T0);
    growth = recordEvent(growth, 'click', T0);
    growth = recordEvent(growth, 'click', T0);
    const saved = saveGrowth(dir, growth, T0);
    assert.equal(saved.exp, 4);
    assert.equal(fs.existsSync(path.join(dir, GROWTH_FILE)), true);

    const loaded = loadGrowth(dir, T0);
    assert.equal(loaded.exp, 4);
    assert.equal(loaded.interactions.clicks, 2);
    assert.equal('water' in loaded.interactions, false);
    assert.equal('sedentary' in loaded.interactions, false);

    // v0.9.4 及更早的 growth.json：保留 exp / 陪伴天数 / 点击次数，丢弃喝水与起身计数。
    fs.writeFileSync(
      path.join(dir, GROWTH_FILE),
      JSON.stringify({
        version: 1,
        createdAt: T0,
        lastSeenDate: '2026-12-22',
        companionDays: 4,
        exp: 15,
        interactions: { clicks: 2, water: 3, sedentary: 1 },
      }),
      'utf8',
    );
    const legacy = loadGrowth(dir, T0);
    assert.equal(legacy.exp, 15);
    assert.equal(legacy.companionDays, 4);
    assert.deepEqual(legacy.interactions, { clicks: 2 });
    saveGrowth(dir, legacy, T0);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, GROWTH_FILE), 'utf8'));
    assert.equal(raw.exp, 15);
    assert.deepEqual(raw.interactions, { clicks: 2 });

    fs.writeFileSync(path.join(dir, GROWTH_FILE), '{bad json', 'utf8');
    const fallback = loadGrowth(dir, T0);
    assert.equal(fallback.exp, 0);
    assert.equal(fallback.companionDays, 1);
    assert.equal(fs.existsSync(path.join(dir, `${GROWTH_FILE}.bad`)), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitizeGrowth 清理非法值并保留合法的非负整数', () => {
  const cleaned = sanitizeGrowth(
    {
      createdAt: 'bad',
      lastSeenDate: 'not-a-date',
      companionDays: -3,
      exp: -10.8,
      interactions: {
        clicks: 3.9,
        water: -2,
        sedentary: 'abc',
        pomodoroFocus: 2,
        pomodoroBreak: 4,
      },
    },
    T0,
  );
  assert.equal(cleaned.createdAt, T0);
  assert.equal(cleaned.lastSeenDate, '2026-12-22');
  assert.equal(cleaned.companionDays, 1);
  assert.equal(cleaned.exp, 0);
  assert.deepEqual(cleaned.interactions, { clicks: 3 });

  const summary = growthSummary({ ...cleaned, exp: 120, companionDays: 4 }, T0);
  assert.equal(summary.level, 2);
  assert.equal(summary.exp, 120);
  assert.equal(summary.levelExp, 20);
  assert.equal(summary.label, 'Lv.2 · 陪伴第 4 天');
});