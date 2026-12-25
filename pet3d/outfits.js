// 桌面宠物 · 噜噜换装清单与洗牌轮换（主进程 / 设置页 / 渲染层共用的纯数据规则）
// 浏览器环境挂到 window.LuluOutfits；Node 环境下通过 module.exports 复用，便于单元测试。
(function attachLuluOutfits(root) {
  'use strict';

  const OUTFITS = Object.freeze([
    { id: 'classic', label: '经典', en: 'Classic' },
    { id: 'sunny', label: '晴天出游', en: 'Sunny outing' },
    { id: 'snow', label: '冬日滑雪', en: 'Snowboarder' },
    { id: 'track', label: '快乐追踪', en: 'Happy tracker' },
    { id: 'precious', label: '你最珍贵', en: 'Precious' },
    { id: 'karaoke', label: '卡拉OK', en: 'Karaoke' },
    { id: 'raincoat', label: '透明雨衣', en: 'Raincoat' },
    { id: 'worker', label: '搬砖打工', en: 'Brick worker' },
    { id: 'bath', label: '浴帽泡澡', en: 'Bath cap' },
    { id: 'swim', label: '游泳大将', en: 'Swimmer' },
  ]);

  const OUTFIT_IDS = Object.freeze(OUTFITS.map((item) => item.id));
  // 卡拉OK 已并入日常造型清单：可手动选择，也会随自动轮换自然出现，不再由听歌状态强制触发。
  const LISTENING_OUTFIT_ID = 'karaoke';
  const MODEL_OUTFIT_IDS = Object.freeze([...OUTFIT_IDS]);
  const AUTO_INTERVALS = Object.freeze([5, 10, 15, 30, 60]);
  const DEFAULT_OUTFIT = 'classic';
  const DEFAULT_AUTO = true;
  const DEFAULT_INTERVAL_MIN = 10;

  // 天气 → 造型池：雨雪固定雨衣；高温固定游泳大将；晴朗在经典/晴天出游/卡拉OK间轮换；
  // 寒冷在浴帽泡澡/冬日滑雪/经典/卡拉OK间轮换；温和/多云不限制，沿用完整 10 套轮换。
  // 每类池子的第一项是天气切换时的默认造型，保持原有默认不变。
  const WEATHER_OUTFIT_POOLS = Object.freeze({
    rain: Object.freeze(['raincoat']),
    hot: Object.freeze(['swim']),
    cold: Object.freeze(['bath', 'snow', 'classic', 'karaoke']),
    clear: Object.freeze(['classic', 'sunny', 'karaoke']),
    mild: Object.freeze([]),
  });
  const WEATHER_KINDS = Object.freeze(Object.keys(WEATHER_OUTFIT_POOLS));

  function normalizeOutfit(value) {
    return typeof value === 'string' && OUTFIT_IDS.includes(value) ? value : DEFAULT_OUTFIT;
  }

  function outfitLabel(value) {
    const id = normalizeOutfit(value);
    const found = OUTFITS.find((item) => item.id === id);
    return found ? found.label : OUTFITS[0].label;
  }

  function normalizeAutoInterval(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return DEFAULT_INTERVAL_MIN;
    let best = AUTO_INTERVALS[0];
    let bestDiff = Infinity;
    for (const candidate of AUTO_INTERVALS) {
      const diff = Math.abs(candidate - number);
      if (diff < bestDiff) {
        best = candidate;
        bestDiff = diff;
      }
    }
    return best;
  }

  function normalizeWeatherKind(value) {
    return typeof value === 'string' && WEATHER_KINDS.includes(value) ? value : 'mild';
  }

  // 返回当前天气允许的造型清单；mild/未知 返回 null 表示不限制（完整轮换）。
  function weatherOutfitPool(kind) {
    const key = normalizeWeatherKind(kind);
    const pool = WEATHER_OUTFIT_POOLS[key];
    return Array.isArray(pool) && pool.length ? pool.slice() : null;
  }

  // 天气类别变化时优先切换到的固定造型（mild 返回空字符串表示不强制换装）。
  function preferredOutfitForWeather(kind) {
    const pool = weatherOutfitPool(kind);
    return pool ? pool[0] : '';
  }

  function shuffle(input, rng) {
    const list = input.slice();
    const random = typeof rng === 'function' ? rng : Math.random;
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.max(0, Math.min(0.999999, Number(random()) || 0)) * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  // 洗牌袋：每一轮把除当前造型以外的造型都走一遍后才重洗，不会连续两次停在同一个造型。
  // reset(current, pool) 可限定轮换范围（如雨雪天仅 raincoat）；池内仅一套且已是当前造型时 next() 返回空串。
  function createRotationDeck(rng) {
    const random = typeof rng === 'function' ? rng : Math.random;
    let deck = [];
    let activePool = null;

    function baseIds() {
      if (activePool && activePool.length) {
        return OUTFIT_IDS.filter((id) => activePool.includes(id));
      }
      return OUTFIT_IDS;
    }

    function refill(current) {
      deck = shuffle(baseIds(), random).filter((id) => id !== current);
    }

    function reset(current, pool) {
      if (Array.isArray(pool)) {
        const clean = OUTFIT_IDS.filter((id) => pool.includes(id));
        activePool = clean.length && clean.length < OUTFIT_IDS.length ? clean : null;
      } else {
        activePool = null;
      }
      refill(normalizeOutfit(current));
      return deck.slice();
    }

    function next(current) {
      const now = normalizeOutfit(current);
      if (activePool && activePool.length === 1 && activePool[0] === now) return '';
      if (!deck.length) refill(now);
      // 手动切到某个造型后，袋中可能还留着它；清掉避免下一跳无变化。
      while (deck.length && deck[deck.length - 1] === now) deck.pop();
      if (!deck.length) {
        if (activePool && activePool.length <= 1) return '';
        refill(now);
      }
      if (!deck.length) {
        if (activePool && activePool.length <= 1) return '';
        return OUTFIT_IDS[(OUTFIT_IDS.indexOf(now) + 1) % OUTFIT_IDS.length];
      }
      return deck.pop();
    }

    function size() {
      return deck.length;
    }

    return { reset, next, size };
  }

  // 动作进行中 / 泡澡 / 拖拽 / 睡眠 / 当前不是噜噜 3D 时顺延自动换装；听歌（visual === 'play'）可以直接切。
  function shouldDeferSwitch(state) {
    const info = state && typeof state === 'object' ? state : {};
    if (info.dragging) return true;
    if (info.bathing) return true;
    if (info.actionActive) return true;
    if (info.visual === 'sleep') return true;
    if (info.hidden) return true;
    if (info.skin && info.skin !== 'lulu') return true;
    if (info.lulu3d === false) return true;
    return false;
  }

  const api = {
    OUTFITS,
    OUTFIT_IDS,
    LISTENING_OUTFIT_ID,
    MODEL_OUTFIT_IDS,
    AUTO_INTERVALS,
    DEFAULT_OUTFIT,
    DEFAULT_AUTO,
    DEFAULT_INTERVAL_MIN,
    WEATHER_OUTFIT_POOLS,
    WEATHER_KINDS,
    normalizeOutfit,
    outfitLabel,
    normalizeAutoInterval,
    normalizeWeatherKind,
    weatherOutfitPool,
    preferredOutfitForWeather,
    createRotationDeck,
    shouldDeferSwitch,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.LuluOutfits = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : null);
