// 桌面宠物 · 小核 / 噜噜自主行为导演（纯逻辑，浏览器经典脚本 + Node 单元测试共用）
// 设计目标：像老式 QQ 宠物一样“有自己的小生活”，但保持各自气质（噜噜佛系松弛、小核软萌机灵）：
// 大部分时间安静待机，每隔几秒做一段完整的连续小动作，轻量精力 / 无聊 / 心情驱动。
// 待机和听歌时都会自己活动（听歌时动作叠在播放摇摆上），暂停睡觉和点击回应时不抢戏。
(function attachBehaviorCore(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.Pet3DBehavior = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function buildBehaviorCore() {
  'use strict';

  const ACTIONS = Object.freeze([
    'daydream',
    'lookAround',
    'earFlick',
    'stretch',
    'yawn',
    'bellyPat',
    'headScratch',
    'wiggle',
    'hop',
    'sniff',
    'peek',
    'shy',
    'eat',
    'bath',
    'wink',
  ]);

  // 动作反馈小图标：与歌词气泡分离，只做动作存在感提示，不抢歌词位置。
  const ACTION_EMOTES = Object.freeze({
    daydream: '…',
    lookAround: '👀',
    earFlick: '♪',
    stretch: '✨',
    yawn: 'Z',
    bellyPat: '♥',
    headScratch: '?',
    wiggle: '♪',
    hop: '!',
    sniff: '~',
    peek: '👀',
    shy: '…',
    eat: '🍊',
    bath: '♨',
    wink: '😉',
  });

  // 小核专属口吻：不自称“噜”，不搬用“肚子软软的”等噜噜身体梗，换成更贴合小核（耳机 / 天线 / 电量）的短句。
  // 台词中的 {name} 会替换为用户在「桌宠设置中心」里设置的称呼。
  const XIAOHE_BUBBLES = Object.freeze({
    daydream: ['小核在放空一下…', '慢慢来，不着急～', '{name}，小核陪你发会儿呆。', '脑袋转慢一点，也是在充电。', '今天也在努力陪着你呀。', '嗯……小核在听周围的安静。'],
    lookAround: ['{name}，你在忙什么呀？', '小核看看你在干嘛～', '咦，刚才好像有动静？', '小核在找你呢，{name}。', '屏幕那边的人，是小核的{name}吗？', '左看看，右看看，你在哪呀？'],
    earFlick: ['耳朵痒痒的～', '小核听到好听的啦！', '耳机刚才动了一下。', '嗯？有声音。'],
    stretch: ['伸个懒腰～', '坐久啦，起来动一动吧，{name}。', '小核长长地伸一下～', '{name}，要不要一起伸个懒腰？', '嗖——手臂举高高！', '骨头都松快啦。'],
    yawn: ['哈啊……充会儿电。', '有点困了，小核打个哈欠。', '{name}，连续用眼要记得休息哦。', '哈啊——电量慢慢补。', '小核先眯一小会儿……', '有点犯困，但还能陪你。'],
    bellyPat: ['胸口的小徽章亮亮的。', '{name}，今天也辛苦啦。', '小核的指示灯暖暖的。', '拍拍小肚子，充充电。', '嗯，能量还剩八成～', '有{name}在，小核就很安心。'],
    wiggle: ['心情不错～', '小核晃一晃～', '{name}，今天也要开心呀。', '跟着小核一起动一动！', '嘿嘿，有点想转圈。', '小核现在状态很好！'],
    hop: ['嘿咻！', '电量满格！', '{name}，小核跳给你看！', '蹦一下，烦恼少一点。', '嘿！接住小核的好心情！', '小跳一下，精神满满～'],
    sniff: ['传感器闻到橘子味了～', '要不要吃个小橘子，{name}？', '嗯？是甜丝丝的味道。', '小核的嗅探器启动了。', '橘子味的空气，真好闻。', '嘿嘿，好像有好吃的。'],
    peek: ['小核看到你啦。', '嘿嘿，被你发现了。', '{name}，别躲啦～', '悄悄看一眼你在做什么。', '小核在这里，{name}。', '探头探头，被你看到啦。'],
    headScratch: ['唔……这个有点难。', '小核在认真想呢，{name}。', '耳机里好像有杂音？', '嗯……让我再想想。', '有个问题绕住小核啦。', '嘿，敲敲脑袋，灵感快来。'],
    shy: ['哎呀，被夸得有点害羞。', '小核的脸好像热热的……', '{name}，别一直盯着看啦。', '嘿嘿，暗爽中。', '小核会不好意思的。', '那个……谢谢{name}。'],
    eat: ['啊呜～橘子好甜！', '谢谢{name}的橘子～', '甜甜的，能量加一！', '剥橘子可是小核的强项。', '好吃！小核还要一口。', '嗯～是幸福的甜味。'],
    bath: ['洗香香～', '泡泡快把小核藏起来啦。', '冲干净灰尘，重新上线！', '水温刚刚好，{name}。', '小核要变得亮晶晶。', '呼——好舒服的泡泡浴。'],
    wink: ['小核对你眨眨眼～', '{name}，收到小核的信号了吗？', '咔哒！小核是满电状态。'],
  });

  const ACTION_DEFS = Object.freeze({
    daydream: {
      duration: 4.8,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: (ctx) => 2.5 + ctx.boredom * 1.1,
      bubbles: ['噜在发呆，这样就很舒服。', '慢慢来，不着急～', '{name}，噜陪你放空一会儿。', '今天的云看起来软软的。', '什么都不做，也很好呀。', '嗯……噜在听风的声音。'],
    },
    lookAround: {
      duration: 3.3,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: () => 2.2,
      bubbles: ['{name}，你在忙什么呀？', '噜看看你在干嘛～', '咦，旁边有什么东西？', '噜在找{name}呢。', '左看看，右看看～', '嗯？刚才是不是有人叫我？'],
    },
    earFlick: {
      duration: 1.7,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: () => 1.8,
      bubbles: ['耳朵痒痒的～', '噜抖抖耳朵，清醒一下。', '嗯？有声音。', '耳朵先动为敬。'],
    },
    stretch: {
      duration: 3.9,
      kind: 'major',
      reducedOk: false,
      bubble: true,
      weight: (ctx) => 1.2 + (ctx.energy < 0.6 ? 1.5 : 0),
      bubbles: ['伸个懒腰～', '坐太久的话，起来动一动吧，{name}。', '唔——长长地伸一下。', '{name}，要不要也站起来松松肩膀？', '噜的手手举高高～', '骨头都舒展开啦。'],
    },
    yawn: {
      duration: 3.4,
      kind: 'subtle',
      reducedOk: false,
      bubble: true,
      weight: (ctx) => 0.7 + (ctx.energy < 0.55 ? 1.7 : 0),
      bubbles: ['哈啊……有点困了。', '噜打个哈欠，{name}也别硬撑哦。', '困困的，眼皮好重……', '哈啊——慢慢补个觉。', '噜先眯一小会儿。', '嗯……精神电量不足了。'],
    },
    bellyPat: {
      duration: 3.5,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: () => 1.45,
      bubbles: ['肚子软软的。', '{name}，今天也辛苦啦。', '拍拍肚子，心满意足。', '噜的肚子都在说好幸福。', '吃饱喝足，心情好好。', '摸摸肚子，充充电～'],
    },
    headScratch: {
      duration: 3.2,
      kind: 'subtle',
      reducedOk: false,
      bubble: true,
      weight: () => 1.1,
      bubbles: ['唔……噜有点想不明白。', '嗯？刚才要做什么来着？', '{name}，帮噜看看这个。', '挠挠头，灵感快来。', '噜的脑袋打了个结……', '嘿嘿，好像有点忘了。'],
    },
    wiggle: {
      duration: 2.4,
      kind: 'major',
      reducedOk: false,
      bubble: true,
      weight: (ctx) => 1.0 + ctx.mood * 0.9,
      bubbles: ['心情不错～', '噜晃一晃，开心一下。', '{name}，今天也要开心呀。', '跟着噜一起动一动！', '嘿嘿，身上暖乎乎的。', '转一圈，把烦恼甩掉～'],
    },
    hop: {
      duration: 1.65,
      kind: 'major',
      reducedOk: false,
      bubble: true,
      weight: (ctx) => 0.24 + (ctx.energy > 0.65 ? 0.8 : 0) + (ctx.boredom > 0.45 ? 0.45 : 0),
      bubbles: ['嘿咻！', '噜跳给你看，{name}！', '蹦一下，烦恼少一点。', '嘿！接住噜的好心情！', '小跳一下，精神满满～', '扑通！稳稳落地。'],
    },
    sniff: {
      duration: 2.9,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: (ctx) => 0.85 + ctx.boredom * 0.95,
      bubbles: ['闻到橘子味了～', '要不要吃个小橘子，{name}？', '嗯？是甜丝丝的味道。', '噜的鼻子动了动。', '橘子味的空气，真好闻。', '嘿嘿，好像有好吃的。'],
    },
    peek: {
      duration: 3.0,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: () => 0.62,
      bubbles: ['噜看到你啦。', '嘿嘿，被你发现了。', '{name}，别躲啦～', '悄悄看一眼你在做什么。', '噜在这里，{name}。', '探头探头，被你看到啦。'],
    },
    shy: {
      duration: 2.8,
      kind: 'subtle',
      reducedOk: true,
      bubble: true,
      weight: () => 0.72,
      bubbles: ['哎呀，有点不好意思。', '噜的脸好像热热的……', '{name}，别一直盯着看啦。', '嘿嘿，暗爽中。', '噜会害羞的。', '那个……谢谢{name}。'],
    },
    eat: {
      duration: 3.2,
      kind: 'manual',
      reducedOk: true,
      bubble: false,
      manualOnly: true,
      weight: () => 0,
      bubbles: [],
    },
    bath: {
      duration: 4.2,
      kind: 'manual',
      reducedOk: true,
      bubble: false,
      manualOnly: true,
      weight: () => 0,
      bubbles: [],
    },
    // 小核专属：单眼 wink 表情动作，噜噜的动作池会跳过。
    wink: {
      duration: 1.9,
      kind: 'subtle',
      reducedOk: true,
      bubble: false,
      weight: () => 1.55,
      bubbles: [],
      models: ['xiaohe'],
    },
  });

  const COOLDOWNS = Object.freeze({
    daydream: 15,
    lookAround: 11,
    earFlick: 9,
    stretch: 20,
    yawn: 20,
    bellyPat: 14,
    headScratch: 18,
    wiggle: 16,
    hop: 22,
    sniff: 15,
    peek: 26,
    shy: 18,
    eat: 0,
    bath: 0,
    wink: 16,
  });

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clamp01(value) {
    return clamp(Number.isFinite(value) ? value : 0, 0, 1);
  }

  function smoothstep(edge0, edge1, value) {
    const span = edge1 - edge0 || 1;
    const t = clamp01((value - edge0) / span);
    return t * t * (3 - 2 * t);
  }

  function bell(t, inEnd = 0.22, outStart = 0.78) {
    if (t <= 0 || t >= 1) return 0;
    const rise = smoothstep(0, inEnd, t);
    const fall = 1 - smoothstep(outStart, 1, t);
    return Math.min(rise, fall);
  }

  function roundCurve(value) {
    return Math.round((Number.isFinite(value) ? value : 0) * 10000) / 10000;
  }

  function normalizeNickname(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 12);
  }

  function formatBubbleText(text, nickname) {
    const name = normalizeNickname(nickname) || '你';
    return String(text == null ? '' : text).replace(/\{name\}/g, name);
  }

  function createCurves() {
    return {
      root: { y: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1 },
      head: { rx: 0, ry: 0, rz: 0, y: 0 },
      arms: { rxR: 0, rxL: 0, rzR: 0, rzL: 0 },
      ears: { r: 0, l: 0 },
      mandarin: { rx: 0, rz: 0 },
      face: { smile: 1, mouthOpen: 0, mouthRound: 0, eyeOpen: 1, lookX: 0, lookY: 0, lid: 0 },
      // 表情扩展通道：供小核的电子眉、wink、腮红、天线情绪灯使用；噜噜模型不读取，不影响现有表现。
      expr: { browRaise: 0, browTilt: 0, browAsym: 0, wink: 0, blush: 0, pout: 0, antenna: 0, orbit: 0 },
    };
  }

  // 把动作名 + 归一化进度 t 转成模型可直接叠加的姿态曲线；reduced-motion 下幅度温和降低。
  function computeActionCurves(name, tInput, options = {}) {
    const t = clamp01(Number(tInput));
    const c = createCurves();
    const gx = clamp(Number.isFinite(Number(options.gazeX)) ? Number(options.gazeX) : 0, -1, 1);
    const gy = clamp(Number.isFinite(Number(options.gazeY)) ? Number(options.gazeY) : 0, -1, 1);

    if (name === 'daydream') {
      const env = bell(t, 0.22, 0.7);
      const sway = Math.sin(t * Math.PI * 2);
      c.root.rz = 0.055 * env * sway;
      c.root.y = -0.012 * env;
      c.head.y = -0.02 * env;
      c.head.rz = 0.24 * env * (0.68 + 0.32 * sway);
      c.head.ry = 0.28 * env * Math.sin(t * Math.PI * 2 + 0.4);
      c.head.rx = 0.07 * env;
      c.arms.rxR = -0.16 * env;
      c.arms.rxL = -0.16 * env;
      c.arms.rzR = -0.08 * env;
      c.arms.rzL = 0.08 * env;
      c.ears.r = 0.11 * env;
      c.ears.l = -0.11 * env;
      c.mandarin.rz = 0.11 * env * sway;
      c.face.eyeOpen = 1 - 0.52 * env;
      c.face.lookX = 0.35 * env * sway;
      c.face.lookY = -0.26 * env;
      c.face.smile = 0.94;
      c.face.lid = 0.18 * env;
      c.expr.browRaise = -0.12 * env;
      c.expr.browTilt = 0.16 * env;
      c.expr.blush = 0.14 * env;
      c.expr.antenna = -0.4 * env;
      c.expr.orbit = -0.45 * env;
    } else if (name === 'lookAround') {
      // 两段式：先探头看一侧并停住，再转向另一侧，最后慢慢收回。
      const left = smoothstep(0.02, 0.2, t) * (1 - smoothstep(0.36, 0.5, t));
      const right = smoothstep(0.48, 0.68, t) * (1 - smoothstep(0.82, 0.98, t));
      const dir = left - right;
      const env = Math.max(left, right);
      const peekTilt = Math.sin(t * Math.PI * 4) * 0.04 * env;
      c.root.rz = 0.055 * dir;
      c.root.ry = 0.075 * dir;
      c.head.ry = 0.68 * dir;
      c.head.rz = -0.11 * dir + peekTilt;
      c.head.rx = 0.04 * env;
      c.head.y = 0.02 * env;
      c.arms.rxR = -0.12 * env;
      c.arms.rxL = -0.12 * env;
      c.ears.r = -0.16 * Math.max(0, -dir);
      c.ears.l = 0.16 * Math.max(0, dir);
      c.mandarin.rz = 0.12 * dir;
      c.face.lookX = 0.9 * dir;
      c.face.lookY = -0.06 * env;
      c.face.smile = 1.08;
      c.face.eyeOpen = 1 - 0.06 * env;
      c.expr.browRaise = 0.38 * env;
      c.expr.browTilt = 0.1 * env;
      c.expr.blush = 0.1 * env;
      c.expr.antenna = 0.2 * env;
      c.expr.orbit = 0.2 * env;
    } else if (name === 'earFlick') {
      // 左右耳先后抖动，带一点身体反作用与歪头。
      const env = bell(t, 0.1, 0.74);
      const flickR = Math.sin(t * Math.PI * 8);
      const flickL = Math.sin(t * Math.PI * 8 - 0.9);
      const damp = 0.65 + 0.35 * Math.abs(Math.sin(t * Math.PI * 4));
      c.root.sx = 1 + 0.034 * env;
      c.root.sy = 1 - 0.026 * env;
      c.root.rz = 0.035 * env * Math.sin(t * Math.PI * 4);
      c.head.rz = 0.11 * env * Math.sin(t * Math.PI * 4);
      c.head.ry = 0.1 * env * Math.sin(t * Math.PI * 3);
      c.head.rx = 0.03 * env;
      c.ears.r = -0.78 * env * damp * (0.68 + 0.32 * flickR);
      c.ears.l = 0.78 * env * damp * (0.68 + 0.32 * flickL);
      c.mandarin.rz = 0.1 * env * flickR;
      c.face.eyeOpen = 1 - 0.22 * env;
      c.face.smile = 1.05;
      c.expr.browRaise = 0.22 * env;
      c.expr.blush = 0.08 * env;
      c.expr.antenna = 0.4 * env;
      c.expr.orbit = 0.4 * env;
    } else if (name === 'stretch') {
      // 预备下蹲 → 双臂举高拉长 → 停住轻颤 → 呼气回落带一次小回弹。
      const anti = Math.sin(Math.PI * clamp01(t / 0.16));
      const ext = smoothstep(0.14, 0.42, t) * (1 - smoothstep(0.74, 0.94, t));
      const holdEnv = smoothstep(0.42, 0.5, t) * (1 - smoothstep(0.66, 0.74, t));
      const tremble = Math.sin(t * Math.PI * 22) * 0.016 * holdEnv;
      const settle = Math.sin(Math.PI * clamp01((t - 0.74) / 0.26));
      c.root.y = 0.078 * ext - 0.038 * anti + 0.022 * settle;
      c.root.sy = 1 + 0.145 * ext - 0.095 * anti - 0.052 * settle + tremble;
      c.root.sx = 1 - 0.068 * ext + 0.078 * anti + 0.032 * settle - tremble * 0.6;
      c.root.rx = -0.035 * ext + 0.02 * settle;
      c.head.rx = -0.3 * ext + 0.055 * settle;
      c.head.rz = 0.06 * ext * Math.sin(t * Math.PI * 2);
      c.head.y = 0.025 * ext;
      c.arms.rzR = 1.98 * ext;
      c.arms.rzL = -1.98 * ext;
      c.arms.rxR = -0.56 * ext - 0.04 * settle;
      c.arms.rxL = -0.56 * ext - 0.04 * settle;
      c.ears.r = -0.34 * ext;
      c.ears.l = 0.34 * ext;
      c.mandarin.rz = -0.15 * ext * Math.sin(t * Math.PI * 2);
      c.face.eyeOpen = 1 - 0.8 * ext;
      c.face.mouthOpen = 0.76 * ext;
      c.face.mouthRound = 0.7 * ext;
      c.face.smile = 0.8 + 0.1 * ext;
      c.face.lid = 0.18 * ext;
      c.expr.browRaise = 0.22 * ext;
      c.expr.browTilt = 0.1 * ext;
      c.expr.blush = 0.34 * ext;
      c.expr.antenna = 0.68 * ext;
      c.expr.orbit = 0.7 * ext;
    } else if (name === 'yawn') {
      // 眼皮慢慢耷拉 → 张嘴后仰 → 收势抖一下。
      const env = smoothstep(0.08, 0.32, t) * (1 - smoothstep(0.76, 0.96, t));
      const peakHold = smoothstep(0.3, 0.4, t) * (1 - smoothstep(0.68, 0.78, t));
      const quiver = Math.sin(t * Math.PI * 16) * 0.012 * peakHold;
      const settle = Math.sin(Math.PI * clamp01((t - 0.76) / 0.24));
      c.root.y = 0.032 * env - 0.02 * settle;
      c.root.sy = 1 + 0.075 * env - 0.035 * settle + quiver;
      c.root.sx = 1 - 0.038 * env + 0.018 * settle;
      c.root.rx = -0.04 * env;
      c.head.rx = -0.32 * env + 0.05 * settle;
      c.head.y = -0.025 * env;
      c.head.rz = 0.09 * env * Math.sin(t * Math.PI * 2);
      c.arms.rzR = 0.72 * env;
      c.arms.rzL = -0.72 * env;
      c.arms.rxR = -0.62 * env;
      c.arms.rxL = -0.62 * env;
      c.ears.r = -0.34 * env;
      c.ears.l = 0.34 * env;
      c.mandarin.rx = -0.06 * env;
      c.face.eyeOpen = 1 - 0.94 * env;
      c.face.mouthOpen = 0.98 * env;
      c.face.mouthRound = 0.95;
      c.face.smile = 0.56;
      c.face.lid = 0.26 * env;
      c.expr.browRaise = -0.16 * env;
      c.expr.browTilt = 0.24 * env;
      c.expr.blush = 0.1 * env;
      c.expr.antenna = -0.82 * env;
      c.expr.orbit = -0.75 * env;
    } else if (name === 'bellyPat') {
      // 双手贴肚皮，肚子一鼓一鼓地配合拍打，身体前后轻晃。
      const env = smoothstep(0.06, 0.24, t) * (1 - smoothstep(0.78, 0.98, t));
      const pat = Math.sin(t * Math.PI * 6.4) * env;
      const bulge = Math.max(0, pat);
      c.root.y = 0.024 * Math.abs(pat);
      c.root.rx = 0.075 * env + 0.025 * pat;
      c.root.sy = 1 + 0.048 * env + 0.022 * bulge;
      c.root.sx = 1 - 0.026 * env - 0.012 * bulge;
      c.root.rz = 0.03 * env * Math.sin(t * Math.PI * 2);
      c.head.rx = 0.16 * env + 0.028 * pat;
      c.head.y = -0.02 * env;
      c.head.rz = 0.075 * env * Math.sin(t * Math.PI * 2);
      c.arms.rxR = -1.2 * env + 0.26 * pat;
      c.arms.rxL = -1.2 * env + 0.26 * pat;
      c.arms.rzR = -0.64 * env;
      c.arms.rzL = 0.64 * env;
      c.ears.r = 0.09 * env * pat;
      c.ears.l = -0.09 * env * pat;
      c.mandarin.rz = 0.08 * env * pat;
      c.face.eyeOpen = 1 - 0.28 * env;
      c.face.smile = 1.18;
      c.face.lid = 0.12 * env;
      c.expr.browRaise = 0.24 * env;
      c.expr.browTilt = 0.14 * env;
      c.expr.blush = 0.46 * env;
      c.expr.antenna = 0.4 * env;
      c.expr.orbit = 0.36 * env;
    } else if (name === 'headScratch') {
      // 抬手挠耳侧，歪头困惑，挠三下带耳朵和身体跟着抖。
      const env = smoothstep(0.05, 0.24, t) * (1 - smoothstep(0.78, 0.98, t));
      const wig = Math.sin(t * Math.PI * 9.5) * env;
      c.root.rz = 0.065 * env;
      c.root.ry = 0.04 * env;
      c.root.y = 0.012 * Math.abs(wig) * 0.4;
      c.head.ry = 0.24 * env + 0.04 * wig;
      c.head.rz = -0.19 * env - 0.028 * wig;
      c.head.rx = 0.075 * env;
      c.head.y = -0.015 * env;
      c.arms.rxR = -1.74 * env + 0.05 * wig;
      c.arms.rzR = 1.38 * env + 0.16 * wig;
      c.arms.rxL = -0.16 * env;
      c.arms.rzL = 0.08 * env;
      c.ears.r = -0.2 * env + 0.09 * wig;
      c.ears.l = 0.16 * env - 0.05 * wig;
      c.mandarin.rz = 0.1 * env * wig;
      c.face.eyeOpen = 1 - 0.3 * env;
      c.face.lookX = -0.46 * env;
      c.face.lookY = 0.12 * env;
      c.face.smile = 0.9;
      c.expr.browRaise = 0.2 * env;
      c.expr.browTilt = 0.16 * env;
      c.expr.browAsym = 0.95 * env;
      c.expr.pout = 0.3 * env;
      c.expr.blush = 0.12 * env;
      c.expr.antenna = 0.18 * env;
      c.expr.orbit = 0.48 * env;
    } else if (name === 'wiggle') {
      const env = smoothstep(0.06, 0.22, t) * (1 - smoothstep(0.78, 0.98, t));
      const w = Math.sin(t * Math.PI * 4.2);
      const absW = Math.abs(w);
      c.root.rz = 0.33 * w * env;
      c.root.ry = 0.22 * w * env;
      c.root.y = 0.046 * absW * env;
      c.root.sy = 1 + 0.032 * absW * env;
      c.root.sx = 1 - 0.016 * absW * env;
      c.head.rz = -0.14 * w * env;
      c.head.ry = 0.16 * w * env;
      c.head.y = 0.015 * absW * env;
      c.arms.rzR = 0.34 * env + 0.24 * w * env;
      c.arms.rzL = -0.34 * env + 0.24 * w * env;
      c.arms.rxR = -0.18 * env;
      c.arms.rxL = -0.18 * env;
      c.ears.r = -0.22 * w * env;
      c.ears.l = -0.22 * w * env;
      c.mandarin.rz = 0.24 * w * env;
      c.face.eyeOpen = 1 - 0.18 * env;
      c.face.smile = 1.18;
      c.expr.browRaise = 0.34 * env;
      c.expr.blush = 0.46 * env;
      c.expr.antenna = 0.75 * env;
      c.expr.orbit = 0.78 * env;
    } else if (name === 'hop') {
      const crouch = Math.sin(Math.PI * clamp01(t / 0.17));
      const jumpU = clamp01((t - 0.16) / 0.54);
      const jump = t >= 0.16 && t <= 0.7 ? Math.sin(Math.PI * jumpU) : 0;
      const land = Math.sin(Math.PI * clamp01((t - 0.7) / 0.27));
      const stretchAir = Math.sin(Math.PI * jumpU) * 0.04;
      c.root.y = 0.27 * Math.pow(jump, 0.92) - 0.01 * land;
      c.root.sy = 1 - 0.16 * crouch + 0.085 * jump + stretchAir - 0.1 * land;
      c.root.sx = 1 + 0.1 * crouch - 0.04 * jump - stretchAir + 0.085 * land;
      c.root.rx = -0.04 * jump + 0.025 * land;
      c.head.rx = -0.1 * jump + 0.055 * land;
      c.head.y = 0.02 * jump;
      c.arms.rzR = 0.86 * jump + 0.18 * land;
      c.arms.rzL = -0.86 * jump - 0.18 * land;
      c.arms.rxR = -0.4 * jump;
      c.arms.rxL = -0.4 * jump;
      c.ears.r = -0.3 * jump;
      c.ears.l = 0.3 * jump;
      c.mandarin.rz = 0.2 * jump * Math.sin(t * Math.PI * 4);
      c.face.eyeOpen = 1 - 0.24 * jump;
      c.face.mouthOpen = 0.35 * jump;
      c.face.mouthRound = 0.4 * jump;
      c.face.smile = 1.2;
      c.expr.browRaise = 0.68 * jump;
      c.expr.blush = 0.42 * jump;
      c.expr.antenna = 1.0 * jump;
      c.expr.orbit = 0.95 * jump;
    } else if (name === 'sniff') {
      const env = smoothstep(0.08, 0.26, t) * (1 - smoothstep(0.76, 0.98, t));
      const sniff = Math.sin(t * Math.PI * 7) * env;
      c.root.rx = 0.09 * env;
      c.root.y = 0.018 * env;
      c.head.rx = 0.3 * env + 0.022 * sniff;
      c.head.ry = 0.12 * env * Math.sin(t * Math.PI * 3);
      c.head.y = -0.035 * env;
      c.arms.rxR = -0.46 * env + 0.04 * sniff;
      c.arms.rxL = -0.46 * env - 0.04 * sniff;
      c.arms.rzR = -0.12 * env;
      c.arms.rzL = 0.12 * env;
      c.ears.r = 0.16 * env + 0.05 * sniff;
      c.ears.l = -0.16 * env - 0.05 * sniff;
      c.mandarin.rx = -0.1 * env;
      c.face.eyeOpen = 1 - 0.18 * env;
      c.face.smile = 0.94;
      c.face.lookY = -0.2 * env;
      c.face.lookX = 0.15 * env;
      c.expr.browRaise = 0.42 * env;
      c.expr.browTilt = 0.1 * env;
      c.expr.blush = 0.22 * env;
      c.expr.antenna = 0.36 * env;
      c.expr.orbit = 0.5 * env;
    } else if (name === 'peek') {
      const env = smoothstep(0.08, 0.3, t) * (1 - smoothstep(0.78, 0.98, t));
      const dir = gx === 0 ? 0.58 : gx;
      const lean = Math.sin(t * Math.PI * 2) * 0.03 * env;
      c.root.rz = 0.065 * dir * env + lean;
      c.root.ry = 0.08 * dir * env;
      c.head.ry = 0.58 * dir * env;
      c.head.rz = -0.17 * dir * env;
      c.head.rx = 0.09 * gy * env;
      c.head.y = 0.025 * env;
      c.ears.r = -0.16 * Math.max(0, dir) * env;
      c.ears.l = 0.16 * Math.max(0, -dir) * env;
      c.mandarin.rz = -0.12 * dir * env;
      c.face.lookX = 0.95 * dir * env;
      c.face.lookY = 0.46 * gy * env;
      c.face.eyeOpen = 1 - 0.12 * env;
      c.face.smile = 1.12;
      c.expr.browRaise = 0.4 * env;
      c.expr.browAsym = 0.3 * env;
      c.expr.blush = 0.24 * env;
      c.expr.antenna = 0.36 * env;
      c.expr.orbit = 0.4 * env;
    } else if (name === 'shy') {
      const env = smoothstep(0.08, 0.28, t) * (1 - smoothstep(0.76, 0.98, t));
      const fidget = Math.sin(t * Math.PI * 5) * 0.025 * env;
      c.root.rz = 0.085 * env + fidget;
      c.root.sy = 1 - 0.03 * env;
      c.root.sx = 1 + 0.02 * env;
      c.head.rx = 0.26 * env;
      c.head.rz = 0.24 * env;
      c.head.ry = 0.3 * env;
      c.head.y = -0.025 * env;
      c.arms.rxR = -0.46 * env;
      c.arms.rxL = -0.46 * env;
      c.arms.rzR = -0.3 * env;
      c.arms.rzL = 0.3 * env;
      c.ears.r = -0.2 * env;
      c.ears.l = 0.28 * env;
      c.mandarin.rz = 0.08 * env * fidget * 10;
      c.face.eyeOpen = 1 - 0.42 * env;
      c.face.lookX = -0.46 * env;
      c.face.lookY = 0.32 * env;
      c.face.smile = 0.74;
      c.face.lid = 0.16 * env;
      c.expr.browRaise = -0.06 * env;
      c.expr.browTilt = 0.62 * env;
      c.expr.blush = 1.0 * env;
      c.expr.pout = 0.62 * env;
      c.expr.antenna = -0.25 * env;
      c.expr.orbit = -0.25 * env;
    } else if (name === 'eat') {
      const env = smoothstep(0.04, 0.18, t) * (1 - smoothstep(0.84, 0.98, t));
      const chew = Math.sin(t * Math.PI * 11) * env;
      const bite = Math.max(0, chew);
      c.root.y = 0.01 * Math.sin(t * Math.PI * 8) * env;
      c.root.sy = 1 + 0.02 * chew + 0.012 * bite;
      c.root.sx = 1 - 0.01 * bite;
      c.head.rx = 0.12 * env + 0.025 * chew;
      c.head.rz = 0.04 * env * Math.sin(t * Math.PI * 4);
      c.arms.rxR = -1.16 * env + 0.06 * chew;
      c.arms.rxL = -1.16 * env - 0.06 * chew;
      c.arms.rzR = -0.5 * env;
      c.arms.rzL = 0.5 * env;
      c.ears.r = -0.1 * env + 0.05 * chew;
      c.ears.l = 0.1 * env + 0.05 * chew;
      c.mandarin.rz = 0.06 * env * chew;
      c.face.eyeOpen = 1 - 0.34 * env;
      c.face.mouthOpen = 0.24 * env + 0.16 * env * (0.5 + 0.5 * chew);
      c.face.mouthRound = 0.34;
      c.face.smile = 0.86;
      c.expr.browRaise = 0.2 * env;
      c.expr.browTilt = 0.12 * env;
      c.expr.blush = 0.5 * env;
      c.expr.antenna = 0.42 * env;
      c.expr.orbit = 0.42 * env;
    } else if (name === 'bath') {
      const env = smoothstep(0.06, 0.2, t) * (1 - smoothstep(0.82, 0.98, t));
      const wave = Math.sin(t * Math.PI * 8) * env;
      c.root.y = 0.032 * Math.sin(t * Math.PI * 4) * env;
      c.root.rz = 0.085 * Math.sin(t * Math.PI * 4) * env;
      c.root.ry = 0.05 * Math.sin(t * Math.PI * 2) * env;
      c.root.sy = 1 - 0.025 * env;
      c.head.rz = 0.12 * Math.sin(t * Math.PI * 4) * env;
      c.head.rx = -0.07 * env;
      c.head.y = 0.025 * env * Math.abs(Math.sin(t * Math.PI * 4));
      c.arms.rxR = -0.58 * env;
      c.arms.rxL = -0.58 * env;
      c.arms.rzR = 0.68 * env + 0.22 * wave;
      c.arms.rzL = -0.68 * env + 0.22 * wave;
      c.ears.r = -0.14 * env * wave;
      c.ears.l = 0.14 * env * wave;
      c.mandarin.rz = 0.12 * env * wave;
      c.face.eyeOpen = 1 - 0.94 * env;
      c.face.smile = 1.18;
      c.face.mouthOpen = 0.15 * env;
      c.expr.browRaise = 0.2 * env;
      c.expr.browTilt = 0.24 * env;
      c.expr.blush = 0.58 * env;
      c.expr.antenna = 0.28 * env;
      c.expr.orbit = 0.32 * env;
    } else if (name === 'wink') {
      const env = smoothstep(0.06, 0.22, t) * (1 - smoothstep(0.76, 0.96, t));
      const pop = Math.sin(t * Math.PI * 3) * env;
      c.root.rz = 0.1 * env;
      c.root.y = 0.015 * Math.abs(pop) * 0.5;
      c.head.rz = 0.14 * env + 0.06 * pop;
      c.head.ry = -0.12 * env;
      c.arms.rzR = 0.52 * env;
      c.arms.rzL = -0.18 * env;
      c.arms.rxR = -0.2 * env;
      c.ears.r = -0.16 * env;
      c.ears.l = 0.12 * env;
      c.mandarin.rz = 0.1 * env * pop;
      c.face.smile = 1.2;
      c.face.mouthOpen = 0.1 * env;
      c.face.mouthRound = 0.38;
      c.expr.wink = env;
      c.expr.browRaise = 0.42 * env;
      c.expr.blush = 0.58 * env;
      c.expr.antenna = 0.68 * env;
      c.expr.orbit = 0.72 * env;
    }

    if (options.reduced === true) {
      const motionAmp = 0.45;
      for (const key of ['rx', 'ry', 'rz', 'y']) {
        c.root[key] *= motionAmp;
        c.head[key] *= motionAmp;
      }
      c.root.sx = 1 + (c.root.sx - 1) * motionAmp;
      c.root.sy = 1 + (c.root.sy - 1) * motionAmp;
      for (const key of ['rxR', 'rxL', 'rzR', 'rzL']) c.arms[key] *= motionAmp;
      c.ears.r *= motionAmp;
      c.ears.l *= motionAmp;
      c.mandarin.rx *= motionAmp;
      c.mandarin.rz *= motionAmp;
      c.face.eyeOpen = 1 - (1 - c.face.eyeOpen) * 0.72;
      c.face.mouthOpen *= 0.55;
      c.face.lookX *= 0.68;
      c.face.lookY *= 0.68;
      c.face.lid *= 0.65;
      c.expr.browRaise *= 0.72;
      c.expr.browTilt *= 0.72;
      c.expr.browAsym *= 0.72;
      c.expr.blush *= 0.82;
      c.expr.pout *= 0.72;
      c.expr.antenna *= 0.75;
      c.expr.orbit *= 0.6;
    }

    // 统一保留四位小数，便于单元测试与调试输出稳定。
    c.root.y = roundCurve(c.root.y);
    c.root.rx = roundCurve(c.root.rx);
    c.root.ry = roundCurve(c.root.ry);
    c.root.rz = roundCurve(c.root.rz);
    c.root.sx = roundCurve(c.root.sx);
    c.root.sy = roundCurve(c.root.sy);
    for (const key of Object.keys(c.head)) c.head[key] = roundCurve(c.head[key]);
    for (const key of Object.keys(c.arms)) c.arms[key] = roundCurve(c.arms[key]);
    c.ears.r = roundCurve(c.ears.r);
    c.ears.l = roundCurve(c.ears.l);
    c.mandarin.rx = roundCurve(c.mandarin.rx);
    c.mandarin.rz = roundCurve(c.mandarin.rz);
    for (const key of Object.keys(c.face)) c.face[key] = roundCurve(c.face[key]);
    for (const key of Object.keys(c.expr)) c.expr[key] = roundCurve(c.expr[key]);
    return c;
  }

  function createBehaviorDirector(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const persona = opts.model === 'xiaohe' || opts.persona === 'xiaohe' ? 'xiaohe' : 'lulu';
    let nickname = normalizeNickname(opts.nickname);

    let currentTime = Number.isFinite(Number(opts.now)) ? Number(opts.now) : 0;
    let autonomy = opts.autonomy !== false;
    let reducedMotion = opts.reducedMotion === true;
    let visual = opts.visual === 'play' || opts.visual === 'sleep' ? opts.visual : 'idle';

    let energy = 0.72;
    let boredom = 0.34;
    let mood = 0.76;
    let nextActionAt = autonomy && visual !== 'sleep' ? 3.2 + clamp01(rng()) * 3.2 : Infinity;
    let action = null;
    let pendingEvent = null;
    let pendingActionEvent = null;
    let lastActionEvent = null;
    let bubbleNextAt = 25 + clamp01(rng()) * 15;
    let suppressUntil = -Infinity;
    let lastAction = '';
    let subtleStreak = 0;
    let recent = [];
    const cooldownUntil = Object.create(null);
    let pointerInterest = 0;
    let pointerCooldownUntil = 0;
    let pointerDueAt = Infinity;
    let lastGaze = { x: 0, y: 0 };
    let actionSerial = 0;
    let actionsStarted = 0;
    let bubbleSerial = 0;
    let bubblesEmitted = 0;
    let suppressedMicro = false;

    function setAutonomy(flag) {
      const next = flag !== false;
      if (next === autonomy) return autonomy;
      autonomy = next;
      if (!autonomy) {
        action = null;
        pendingEvent = null;
        pendingActionEvent = null;
        pointerInterest = 0;
        pointerDueAt = Infinity;
        nextActionAt = Infinity;
      } else if (visual !== 'sleep') {
        nextActionAt = currentTime + 2.6 + clamp01(rng()) * 2.6;
      }
      return autonomy;
    }

    function setReducedMotion(flag) {
      reducedMotion = flag === true;
      return reducedMotion;
    }

    function setNickname(value) {
      nickname = normalizeNickname(value);
      return nickname;
    }

    function syncVisual(next, time) {
      const nextVisual = next === 'play' || next === 'sleep' ? next : 'idle';
      if (Number.isFinite(Number(time))) currentTime = Number(time);
      if (nextVisual === visual) return visual;
      const wasSleep = visual === 'sleep';
      visual = nextVisual;
      if (visual === 'sleep') {
        // 暂停进入休息：停止当前动作，等醒来后再重新安排。
        action = null;
        pendingEvent = null;
        pendingActionEvent = null;
        pointerInterest = 0;
        pointerDueAt = Infinity;
        nextActionAt = Infinity;
      } else if (wasSleep) {
        // 从休息醒来（待机或听歌）：先安静一小会儿再开始自己的小动作。
        if (autonomy) nextActionAt = currentTime + 2.8 + clamp01(rng()) * 2.4;
      } else if (autonomy && !action && !Number.isFinite(nextActionAt)) {
        // 待机 <-> 听歌：保留当前动作和下一次安排；若尚未排期则补一次。
        nextActionAt = currentTime + 2.6 + clamp01(rng()) * 2.6;
      }
      return visual;
    }

    function applyActionMood(name) {
      const def = ACTION_DEFS[name];
      if (!def) return;
      const restful = name === 'daydream' || name === 'yawn' || name === 'stretch' || name === 'sniff';
      const active = name === 'hop' || name === 'wiggle' || name === 'lookAround' || name === 'headScratch';
      if (restful) {
        energy = clamp01(energy + 0.045);
        boredom = clamp01(boredom - 0.24);
        mood = clamp01(mood + 0.035);
      } else if (active) {
        energy = clamp01(energy - 0.04);
        boredom = clamp01(boredom - 0.3);
        mood = clamp01(mood + 0.05);
      } else {
        energy = clamp01(energy - 0.015);
        boredom = clamp01(boredom - 0.26);
        mood = clamp01(mood + 0.025);
      }
      if (def.kind === 'manual') {
        energy = clamp01(energy - 0.01);
        boredom = clamp01(boredom - 0.2);
        mood = clamp01(mood + 0.06);
      }
    }

    function triggerAction(name, time, options = {}) {
      const def = ACTION_DEFS[name];
      if (!def) return false;
      if (def.models && !def.models.includes(persona)) return false;
      const now = Number.isFinite(Number(time)) ? Number(time) : currentTime;
      const forced = options.forced === true;
      if (!forced) {
        if (!autonomy || visual === 'sleep') return false;
        if (now < suppressUntil) return false;
        if (action) return false;
        if (reducedMotion && !def.reducedOk) return false;
        if (now < (cooldownUntil[name] || 0)) return false;
      }
      const duration = def.duration * (reducedMotion && !forced ? 1.1 : 1);
      action = {
        serial: ++actionSerial,
        name,
        kind: def.kind,
        start: now,
        duration,
        reduced: reducedMotion,
        // 手动互动（喂橘子 / 泡澡等 forced 触发）不受“自主行为关闭”影响，仍需完整播放。
        manual: forced || def.kind === 'manual',
      };
      actionsStarted += 1;
      applyActionMood(name);
      lastAction = name;
      recent.push(name);
      if (recent.length > 4) recent.shift();
      const cooldown = COOLDOWNS[name] || 0;
      if (cooldown > 0) cooldownUntil[name] = now + cooldown;
      pointerDueAt = Infinity;
      if (name === 'peek') {
        pointerInterest = 0;
        pointerCooldownUntil = now + 22;
      }
      const emote = ACTION_EMOTES[name] || '';
      if (emote) {
        // 每次动作独立产生一条小表情事件；与文字气泡分开，避免听歌时盖住歌词。
        pendingActionEvent = {
          id: ++actionSerial,
          type: 'emote',
          action: name,
          emote,
          duration,
          at: now,
        };
        lastActionEvent = pendingActionEvent;
      }
      if (!forced && def.bubble && def.bubbles && def.bubbles.length && now >= bubbleNextAt && rng() < 0.8) {
        const bubbles = persona === 'xiaohe' && XIAOHE_BUBBLES[name]
          ? XIAOHE_BUBBLES[name]
          : def.bubbles;
        const text = formatBubbleText(
          bubbles[Math.floor(clamp01(rng()) * bubbles.length) % bubbles.length],
          nickname,
        );
        pendingEvent = {
          id: ++bubbleSerial,
          type: 'bubble',
          text,
          action: name,
          at: now,
        };
        bubbleNextAt = now + 25 + clamp01(rng()) * 15;
      }
      return true;
    }

    function interrupt(time) {
      const now = Number.isFinite(Number(time)) ? Number(time) : currentTime;
      if (action) action = null;
      pendingEvent = null;
      pendingActionEvent = null;
      pointerInterest = 0;
      pointerDueAt = Infinity;
      suppressUntil = Math.max(suppressUntil, now + 1.5);
      mood = clamp01(mood + 0.14);
      boredom = clamp01(boredom - 0.16);
      energy = clamp01(energy + 0.025);
      if (autonomy && visual !== 'sleep') {
        nextActionAt = Math.max(nextActionAt, now + 3.0 + clamp01(rng()) * 1.8);
      }
    }

    function chooseAction(time) {
      const ctx = { energy, boredom, mood };
      const preferMajor = subtleStreak >= 2 && !reducedMotion;
      let total = 0;
      const weighted = [];
      for (const name of ACTIONS) {
        const def = ACTION_DEFS[name];
        if (!def || def.manualOnly) continue;
        if (def.models && !def.models.includes(persona)) continue;
        if (preferMajor && def.kind !== 'major') continue;
        if (reducedMotion && !def.reducedOk) continue;
        if (time < (cooldownUntil[name] || 0)) continue;
        if (name === 'peek' && (pointerInterest < 0.35 || time < pointerCooldownUntil)) continue;
        let weight = Number(def.weight(ctx)) || 0;
        if (weight <= 0) continue;
        if (name === 'peek') weight = Math.max(weight, pointerInterest * 2.6);
        if (name === lastAction) weight *= 0.12;
        else if (recent.includes(name)) weight *= 0.42;
        weighted.push({ name, weight });
        total += weight;
      }
      if (!total) return null;
      let roll = clamp01(rng()) * total;
      for (const item of weighted) {
        roll -= item.weight;
        if (roll <= 0) return item.name;
      }
      return weighted[weighted.length - 1].name;
    }

    function scheduleNext(time, kind) {
      if (!autonomy) {
        nextActionAt = Infinity;
        return;
      }
      let gap;
      if (reducedMotion) {
        gap = 9.5 + clamp01(rng()) * 6.5;
      } else {
        // 普通 6–12 秒一次；大动作后略留回味。鼠标停在附近时由 update 的 pointerInterest 提前到约 4–7 秒。
        gap = kind === 'major' ? 7.0 + clamp01(rng()) * 5.0 : 6.0 + clamp01(rng()) * 5.5;
        if (boredom > 0.72) gap *= 0.8;
        if (energy > 0.82) gap *= 0.9;
      }
      nextActionAt = time + gap;
    }

    function finishAction(time) {
      if (!action) return;
      const finished = action;
      action = null;
      if (finished.kind === 'subtle') subtleStreak += 1;
      else if (finished.kind === 'major') subtleStreak = 0;
      scheduleNext(time, finished.kind);
    }

    function updateBehavior(dtInput, timeInput, context = {}) {
      const dt = clamp(Number.isFinite(Number(dtInput)) ? Number(dtInput) : 0, 0, 0.1);
      currentTime = Number.isFinite(Number(timeInput)) ? Number(timeInput) : currentTime + dt;
      if (context.visual) syncVisual(context.visual, currentTime);

      const gazeX = clamp(Number.isFinite(Number(context.gazeX)) ? Number(context.gazeX) : 0, -1, 1);
      const gazeY = clamp(Number.isFinite(Number(context.gazeY)) ? Number(context.gazeY) : 0, -1, 1);
      lastGaze = { x: gazeX, y: gazeY };
      const gazeMag = Math.hypot(gazeX, gazeY);

      // 鼠标久久停在桌宠附近：不立刻打断当前动作，只积累“想看你一眼”的兴趣，等下一次自主行为优先张望/探头。
      if (autonomy && visual !== 'sleep') {
        if (gazeMag > 0.62) pointerInterest = clamp01(pointerInterest + dt * 0.9);
        else if (gazeMag < 0.4) {
          pointerInterest = clamp01(pointerInterest - dt * 0.35);
          pointerDueAt = Infinity;
        }
        if (pointerInterest >= 0.95 && currentTime >= pointerCooldownUntil && !action && currentTime >= suppressUntil) {
          if (!Number.isFinite(pointerDueAt)) pointerDueAt = currentTime + 4.0 + clamp01(rng()) * 3.0;
          nextActionAt = Math.min(nextActionAt, pointerDueAt);
        }
      } else {
        pointerInterest = clamp01(pointerInterest - dt * 0.5);
      }

      let event = pendingEvent;
      pendingEvent = null;
      if (event) bubblesEmitted += 1;
      let actionEvent = pendingActionEvent;
      pendingActionEvent = null;

      // 只有正在播放完整自主动作时才抑制随机小动作；未开启自主行为（如小核）或暂停睡觉时，仍保留原有小动作。
      suppressedMicro = Boolean(action);

      if (visual === 'sleep') {
        if (action) action = null;
        return { action: null, event, actionEvent: null, suppressedMicro: false };
      }
      // 关闭自主行为时只清掉自动动作；用户手动触发的互动动作继续播放。
      if (!autonomy && action && !action.manual) action = null;

      if (action) {
        const elapsed = currentTime - action.start;
        if (elapsed >= action.duration) {
          finishAction(currentTime);
        } else {
          const t = clamp01(elapsed / action.duration);
          // 待机 / 听歌时精力慢慢消耗、无聊慢慢积累；动作期间恢复慢一些。
          energy = clamp01(energy - dt * 0.0028);
          boredom = clamp01(boredom + dt * 0.0018);
          mood = clamp01(mood - dt * 0.0006);
          const curves = computeActionCurves(action.name, t, {
            reduced: action.reduced,
            gazeX,
            gazeY,
          });
          return {
            action: {
              active: true,
              name: action.name,
              kind: action.kind,
              serial: action.serial,
              t,
              elapsed,
              duration: action.duration,
              reduced: action.reduced,
              curves,
            },
            event,
            actionEvent,
            suppressedMicro: true,
          };
        }
      }

      energy = clamp01(energy - dt * 0.0036);
      boredom = clamp01(boredom + dt * 0.0052);
      mood = clamp01(mood - dt * 0.0008);

      if (currentTime < suppressUntil) {
        nextActionAt = Math.max(nextActionAt, suppressUntil + 1.8);
      } else if (currentTime >= nextActionAt) {
        const name = chooseAction(currentTime);
        if (name && triggerAction(name, currentTime, { forced: false })) {
          const started = action;
          const startedEvent = pendingActionEvent;
          pendingActionEvent = null;
          const t = 0;
          return {
            action: {
              active: true,
              name: started.name,
              kind: started.kind,
              serial: started.serial,
              t,
              elapsed: 0,
              duration: started.duration,
              reduced: started.reduced,
              curves: computeActionCurves(started.name, t, {
                reduced: started.reduced,
                gazeX,
                gazeY,
              }),
            },
            event,
            actionEvent: startedEvent,
            suppressedMicro: true,
          };
        }
        nextActionAt = currentTime + 2.2 + clamp01(rng()) * 2.2;
      }

      return { action: null, event, actionEvent, suppressedMicro: false };
    }

    function getState() {
      return {
        autonomy,
        persona,
        nickname,
        reducedMotion,
        visual,
        energy: Number(energy.toFixed(3)),
        boredom: Number(boredom.toFixed(3)),
        mood: Number(mood.toFixed(3)),
        nextActionAt: Number.isFinite(nextActionAt) ? Number(nextActionAt.toFixed(2)) : null,
        action: action
          ? {
              name: action.name,
              kind: action.kind,
              t: Number(clamp01((currentTime - action.start) / action.duration).toFixed(3)),
              duration: action.duration,
              serial: action.serial,
            }
          : null,
        lastAction,
        lastActionEvent,
        subtleStreak,
        recent: [...recent],
        pointerInterest: Number(pointerInterest.toFixed(3)),
        actionsStarted,
        bubblesEmitted,
        bubbleNextAt: Number(bubbleNextAt.toFixed(2)),
        suppressUntil: Number.isFinite(suppressUntil) ? Number(suppressUntil.toFixed(2)) : null,
        gaze: { ...lastGaze },
      };
    }

    return {
      setAutonomy,
      setReducedMotion,
      setNickname,
      syncVisual,
      triggerAction,
      interrupt,
      update: updateBehavior,
      getState,
    };
  }

  return {
    ACTIONS,
    ACTION_DEFS,
    ACTION_EMOTES,
    XIAOHE_BUBBLES,
    computeActionCurves,
    createBehaviorDirector,
    formatBubbleText,
    normalizeNickname,
  };
});