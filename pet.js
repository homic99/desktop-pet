(() => {
  'use strict';

  // 桌面宠物 · 渲染层（M6 v0.7）
  // 状态由主进程通过 preload 最小桥推送；本页负责内置（小核 / 噜噜 3D）/自定义形象渲染、状态动画、气泡（歌词与 M6 自主冒泡）、M4 节拍律动、M6 互动（摸摸头/喂橘子/泡澡）与桌面散步表现、点击反馈与拖动输入。

  const api = window.desktopPet;
  const stage = document.getElementById('stage');
  const pet = document.getElementById('pet');
  const petRig = document.getElementById('petRig');
  const petArt = document.getElementById('petArt');
  let canvas3d = document.getElementById('pet3d');
  const roamDust = document.getElementById('roamDust');
  let roamDustTimer = null;
  const bubble = document.getElementById('bubble');
  const bubbleText = document.getElementById('bubbleText');
  const SKIN_IDS = ['xiaohe', 'lulu'];
  const VISUAL_STATES = ['idle', 'play', 'sleep'];
  const CUSTOM_SKIN_RE = /^custom-[a-z0-9-]{3,40}$/;
  const PET3D_RETRY_WINDOW_MS = 60000;
  const PET3D_RETRY_LIMIT = 3;

  // 两套内置官方皮肤：idle 待机 / play 听歌 / sleep 暂停休息 / happy 点击开心
  const SKIN_ASSETS = {
    xiaohe: {
      idle: 'skins/xiaohe/idle.png',
      play: 'skins/xiaohe/play.png',
      sleep: 'skins/xiaohe/sleep.png',
      happy: 'skins/xiaohe/happy.png',
    },
    lulu: {
      idle: 'skins/lulu/idle.png',
      play: 'skins/lulu/play.png',
      sleep: 'skins/lulu/sleep.png',
      happy: 'skins/lulu/happy.png',
    },
  };

  const state = {
    lastSkin: '',
    lastVisual: 'idle',
    happy: false,
    happyTimer: null,
    bubbleTimer: null,
    currentBubble: '',
    bubbleKind: '',
    bubbleVisible: false,
    lastSongKey: '',
    lyricFontSize: 14,
    payload: null,
    rpcReady: false,
    clientReady: false,
    skinsRevision: 0,
    skinLabel: '',
    customAssetsReady: false,
    assetError: '',
    lulu3d: true,
    xiaohe3d: true,
    autonomy: true,
    autonomousBubble: true,
    desktopRoam: true,
    petNickname: '',
    doubleClickAction: 'openFolia',
    resting: false,
    lastEmoteAction: '',
    luluOutfit: 'classic',
    luluAutoOutfit: true,
    luluOutfitIntervalMin: 10,
    weatherLink: true,
    weather: null,
    outfitTimer: null,
    outfitNextAt: 0,
    outfitDeck: null,
    outfitDeckKey: '',
    outfitSwitching: false,
    outfitPendingAuto: '',
    outfitPendingAt: 0,
    outfitSwitchTimer: null,
    actionBusyUntil: 0,
    roam: {
      active: false,
      direction: 1,
      mode: 'walk',
      durationMs: 0,
      startedAt: 0,
      distance: 0,
      speed: 45,
      elapsedMs: 0,
      stepMs: 500,
    },
    roamDustSig: '',
    bathing: false,
    bathTimer: null,
    lastInteraction: null,
    sizePx: 140,
    use3d: false,
    renderMode: '2d',
    webglError: '',
    pet3d: null,
    pet3dModel: '',
    pet3dInitFailed: false,
    pet3dRetryTimer: null,
    pet3dFailureTimes: [],
    reducedMotion: false,
    lastGaze: { x: 0, y: 0 },
    beat: { active: false, pulse: 0, level: 0, beats: 0, side: 1, beatAt: 0 },
    mood: null,
    moodKey: 'none',
    beatRaf: 0,
    beatTransform: '',
    beatAppliedAt: 0,
    emoteTimer: null,
    lastEmote: '',
  };

  const MOOD_IDS = ['energetic', 'sweet', 'calm', 'nostalgic', 'focus'];
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  const motionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  state.reducedMotion = Boolean(motionQuery && motionQuery.matches);

  // 自定义形象图片地址来自主进程（用户数据目录）；内置皮肤仍使用随模组打包的相对路径。
  const customAssets = new Map();
  const customRequests = new Map();
  const customErrors = new Map();

  // 预加载全部状态图片，切换状态不闪烁
  Object.values(SKIN_ASSETS).forEach((assets) => {
    Object.values(assets).forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  });

  // ---------- 图片与状态 ----------

  function normalizeSkin(skin) {
    if (SKIN_IDS.includes(skin)) return skin;
    if (typeof skin === 'string' && CUSTOM_SKIN_RE.test(skin)) return skin;
    return 'xiaohe';
  }

  function isBuiltinSkin(skin) {
    return SKIN_IDS.includes(skin);
  }

  function normalizeVisual(visual) {
    return VISUAL_STATES.includes(visual) ? visual : 'idle';
  }

  function ensureCustomAssets(skin, revision) {
    if (isBuiltinSkin(skin) || !CUSTOM_SKIN_RE.test(skin)) return;
    if (!api || typeof api.getSkinAssets !== 'function') return;
    const cached = customAssets.get(skin);
    if (cached && cached.revision === revision) return;
    if (customRequests.get(skin) === revision) return;
    if (customErrors.get(skin) === revision) return;
    customRequests.set(skin, revision);
    api
      .getSkinAssets(skin)
      .then((result) => {
        if (customRequests.get(skin) !== revision) return;
        customRequests.delete(skin);
        if (!result || result.ok !== true || !result.assets || !result.assets.idle) {
          customErrors.set(skin, revision);
          if (normalizeSkin(state.lastSkin) === skin) applyArt();
          return;
        }
        customAssets.set(skin, { revision, assets: result.assets });
        customErrors.delete(skin);
        for (const src of new Set(Object.values(result.assets))) {
          const img = new Image();
          img.src = src;
        }
        if (normalizeSkin(state.lastSkin) === skin) {
          applyStageClasses();
          applyArt();
        }
      })
      .catch(() => {
        if (customRequests.get(skin) === revision) {
          customRequests.delete(skin);
          customErrors.set(skin, revision);
        }
        if (normalizeSkin(state.lastSkin) === skin) applyArt();
      });
  }

  function applyStageClasses() {
    const skin = normalizeSkin(state.lastSkin);
    const visual = state.resting ? 'sleep' : normalizeVisual(state.lastVisual);
    const skinKind = isBuiltinSkin(skin) ? skin : 'custom';
    stage.classList.remove(
      'skin-xiaohe',
      'skin-lulu',
      'skin-custom',
      'state-idle',
      'state-play',
      'state-sleep',
      'is-happy',
      'is-roaming',
      'roam-left',
      'roam-right',
      'is-jogging',
      'is-bathing',
      'is-resting',
    );
    stage.classList.add(`skin-${skinKind}`, `state-${visual}`);
    if (state.resting) stage.classList.add('is-resting');
    if (state.happy) stage.classList.add('is-happy');
    if (state.bathing) stage.classList.add('is-bathing');
    if (state.roam && state.roam.active) {
      stage.classList.add('is-roaming', state.roam.direction < 0 ? 'roam-left' : 'roam-right');
      if (state.roam.mode === 'jog') stage.classList.add('is-jogging');
    }
    stage.dataset.skin = skin;
    stage.dataset.skinKind = skinKind;
    stage.dataset.state = visual;
    stage.dataset.roam = state.roam && state.roam.active ? '1' : '0';
    stage.dataset.roamMode = state.roam && state.roam.active ? state.roam.mode : '';
    stage.dataset.bathing = state.bathing ? '1' : '0';
  }

  function resolveAssetSrc(skin, assetState) {
    if (isBuiltinSkin(skin)) {
      const assets = SKIN_ASSETS[skin] || SKIN_ASSETS.xiaohe;
      return assets[assetState] || assets.idle;
    }
    const cached = customAssets.get(skin);
    if (cached && cached.assets) {
      return cached.assets[assetState] || cached.assets.idle || SKIN_ASSETS.xiaohe.idle;
    }
    return SKIN_ASSETS.xiaohe.idle;
  }

  function applyArt() {
    const skin = normalizeSkin(state.lastSkin);
    const visual = state.resting ? 'sleep' : normalizeVisual(state.lastVisual);
    const assetState = state.happy ? 'happy' : visual;
    // 移动中即使在暂停（睡眠）状态，也临时换回清醒的待机图并隐藏 Zzz；停下后再恢复睡姿。
    const displayAssetState = state.roam.active && assetState === 'sleep' ? 'idle' : assetState;
    let src = resolveAssetSrc(skin, displayAssetState);
    if (state.assetError && src === state.assetError) {
      src = SKIN_ASSETS.xiaohe.idle;
    } else if (src !== state.assetError) {
      state.assetError = '';
    }
    if (petArt.getAttribute('src') !== src) {
      petArt.setAttribute('src', src);
    }
    petArt.dataset.skin = skin;
    petArt.dataset.state = displayAssetState;
    state.customAssetsReady = !isBuiltinSkin(skin) && customAssets.has(skin);
  }

  petArt.addEventListener('error', () => {
    const current = petArt.getAttribute('src') || '';
    const fallback = SKIN_ASSETS.xiaohe.idle;
    if (!current || current === fallback) return;
    state.assetError = current;
    petArt.setAttribute('src', fallback);
  });

  // ---------- 内置形象 3D 渲染（小核 / 噜噜）与 2D 回退 ----------

  function disposePet3D() {
    const broken = state.pet3d;
    state.pet3d = null;
    state.pet3dModel = '';
    if (broken && typeof broken.dispose === 'function') {
      try {
        broken.dispose();
      } catch {
        // 忽略清理异常
      }
    }
  }

  // 3D 上下文丢失或初始化失败后换一块全新 canvas：同一个 canvas 上的 lost 上下文会被 getContext 复用，
  // 原 canvas 上重试往往拿不回可用上下文；旧节点移除后由浏览器回收其 WebGL 资源。
  function renewPet3DCanvas() {
    const previous = canvas3d;
    const next = document.createElement('canvas');
    next.id = 'pet3d';
    next.className = 'pet-3d';
    next.setAttribute('aria-hidden', 'true');
    if (previous && previous.parentNode) {
      previous.parentNode.replaceChild(next, previous);
    } else {
      pet.appendChild(next);
    }
    canvas3d = next;
    return next;
  }

  function clearPet3DRetry() {
    if (state.pet3dRetryTimer) {
      clearTimeout(state.pet3dRetryTimer);
      state.pet3dRetryTimer = null;
    }
  }

  function resetPet3DRecovery() {
    clearPet3DRetry();
    state.pet3dFailureTimes = [];
    state.pet3dInitFailed = false;
    state.webglError = '';
  }

  function setRenderModeFallback(error, options = {}) {
    state.webglError = String((error && error.message) || error || '3D 渲染不可用');
    state.pet3dInitFailed = true;
    disposePet3D();
    renewPet3DCanvas();
    state.use3d = false;
    state.renderMode = '2d';
    stage.classList.remove('is-3d');
    stage.dataset.renderMode = '2d';
    applyStageClasses();
    applyArt();
    clearPet3DRetry();
    if (options.retryable === false) return;
    const now = Date.now();
    state.pet3dFailureTimes = state.pet3dFailureTimes.filter((ts) => now - ts < PET3D_RETRY_WINDOW_MS);
    state.pet3dFailureTimes.push(now);
    if (state.pet3dFailureTimes.length >= PET3D_RETRY_LIMIT) return;
    const attempt = state.pet3dFailureTimes.length;
    state.pet3dRetryTimer = setTimeout(() => {
      state.pet3dRetryTimer = null;
      if (!state.payload) return;
      state.pet3dInitFailed = false;
      state.webglError = '';
      applyRendererMode();
    }, 900 * attempt);
  }

  // 造型只跟随用户选择与自动轮换；听歌时不强制切卡拉OK，卡拉OK 本身也会自然轮换到。
  function displayOutfit() {
    return normalizeOutfit(state.luluOutfit);
  }

  function ensurePet3D(modelId) {
    const id = modelId === 'xiaohe' ? 'xiaohe' : 'lulu';
    if (state.pet3d && state.pet3dModel === id) return state.pet3d;
    if (state.pet3d) {
      // 内置形象切换时释放旧模型实例，避免 WebGL 上下文与显存堆积。
      disposePet3D();
    }
    if (state.pet3dInitFailed) return null;
    if (!window.Pet3D || typeof window.Pet3D.create !== 'function') {
      setRenderModeFallback(new Error('3D 渲染模块未加载'), { retryable: false });
      return null;
    }
    try {
      const instance = window.Pet3D.create(canvas3d, {
        model: id,
        outfit: displayOutfit(),
        nickname: state.petNickname,
        autonomy: state.autonomy,
        onBubble: (text, event) => handleAutonomousBubble(text, event),
        onAction: (event) => handleAutonomousAction(event),
        onContextLost: (error) => setRenderModeFallback(error || new Error('WebGL context lost')),
      });
      if (state.pet3dInitFailed) {
        if (instance && typeof instance.dispose === 'function') {
          try {
            instance.dispose();
          } catch {
            // 忽略
          }
        }
        return null;
      }
      state.pet3d = instance;
      state.pet3dModel = id;
      return state.pet3d;
    } catch (error) {
      setRenderModeFallback(error, { retryable: true });
      return null;
    }
  }

  function has3DModel(skin) {
    if (!window.THREE || !window.Pet3D) return false;
    if (skin === 'xiaohe') return Boolean(window.Pet3DXiaohe);
    if (skin === 'lulu') return Boolean(window.Pet3DLulu);
    return false;
  }

  function want3D() {
    const skin = normalizeSkin(state.lastSkin);
    const hasThree = has3DModel(skin);
    if (window.Pet3DAnim && typeof window.Pet3DAnim.shouldUse3D === 'function') {
      return window.Pet3DAnim.shouldUse3D({
        skin,
        lulu3d: state.lulu3d,
        xiaohe3d: state.xiaohe3d,
        hasThree,
        hasWebGL: hasThree,
        failed: state.pet3dInitFailed,
      });
    }
    const enabled = skin === 'xiaohe' ? state.xiaohe3d : skin === 'lulu' ? state.lulu3d : false;
    return Boolean(enabled !== false && hasThree && !state.pet3dInitFailed);
  }

  function roamFor3D() {
    const roam = state.roam;
    return {
      active: Boolean(roam && roam.active),
      direction: roam && roam.direction === -1 ? -1 : 1,
      mode: roam && roam.mode === 'jog' ? 'jog' : 'walk',
      durationMs: roam ? roam.durationMs : 0,
      startedAt: roam ? roam.startedAt : 0,
      speed: roam ? roam.speed : 45,
      elapsedMs: roam ? roam.elapsedMs : 0,
    };
  }

  // 2D 尘土：走路每步散开两粒，小跑每步三粒且更远；方向与窗口移动方向相反；3D / reduced-motion 不生成。
  function spawnRoamDust() {
    if (!roamDust || !state.roam.active || state.use3d || state.reducedMotion) return;
    const away = state.roam.direction < 0 ? 1 : -1;
    const jogging = state.roam.mode === 'jog';
    const puffs = jogging ? 3 : 2;
    for (let i = 0; i < puffs; i += 1) {
      const puff = document.createElement('span');
      puff.className = 'roam-dust-puff';
      const reach = ((jogging ? 15 : 11) + Math.random() * (jogging ? 15 : 10)) * away;
      const rise = -((jogging ? 5 : 3) + Math.random() * (jogging ? 7 : 5));
      puff.style.left = `${(46.5 + Math.random() * 7).toFixed(1)}%`;
      puff.style.setProperty('--dust-dx', `${reach.toFixed(1)}px`);
      puff.style.setProperty('--dust-dy', `${rise.toFixed(1)}px`);
      puff.style.animationDelay = `${i * (jogging ? 55 : 70)}ms`;
      roamDust.appendChild(puff);
      setTimeout(() => puff.remove(), 820);
    }
  }

  function syncRoamDust(force = false) {
    const should = state.roam.active && !state.use3d && !state.reducedMotion;
    const sig = `${should ? 1 : 0}|${state.roam.direction}|${state.roam.mode}|${state.roam.stepMs}|${state.use3d ? '3d' : '2d'}|${state.reducedMotion ? 'r' : 'n'}`;
    if (!force && sig === state.roamDustSig) return;
    state.roamDustSig = sig;
    if (roamDustTimer) {
      clearInterval(roamDustTimer);
      roamDustTimer = null;
    }
    if (roamDust) roamDust.replaceChildren();
    if (!should) return;
    spawnRoamDust();
    roamDustTimer = setInterval(spawnRoamDust, state.roam.stepMs);
  }

  function applyRendererMode() {
    const visible = !state.payload || state.payload.visible !== false;
    const skin = normalizeSkin(state.lastSkin);
    let active3d = want3D() && visible;

    if (active3d) {
      const inst = ensurePet3D(skin);
      if (!inst) active3d = false;
    }

    if (active3d && state.pet3d) {
      state.use3d = true;
      state.renderMode = '3d';
      state.webglError = '';
      stage.classList.add('is-3d');
      stage.dataset.renderMode = '3d';
      state.pet3d.setState({
        visual: state.resting ? 'sleep' : normalizeVisual(state.lastVisual),
        size: state.sizePx,
        reducedMotion: state.reducedMotion,
        autonomy: state.autonomy,
        nickname: state.petNickname,
        outfit: displayOutfit(),
        roam: roamFor3D(),
      });
      state.pet3d.setGaze(state.lastGaze.x, state.lastGaze.y);
      pushBeatTo3D();
      pushMoodTo3D();
      state.pet3d.setActive(true);
      return;
    }

    if (state.pet3d) {
      state.pet3d.setActive(false);
    }
    state.use3d = false;
    state.renderMode = '2d';
    stage.classList.remove('is-3d');
    stage.dataset.renderMode = '2d';
  }

  function syncReducedMotion() {
    state.reducedMotion = Boolean(motionQuery && motionQuery.matches);
    if (state.use3d && state.pet3d) {
      state.pet3d.setState({
        visual: state.resting ? 'sleep' : normalizeVisual(state.lastVisual),
        size: state.sizePx,
        reducedMotion: state.reducedMotion,
        autonomy: state.autonomy,
        nickname: state.petNickname,
        outfit: displayOutfit(),
        roam: roamFor3D(),
      });
    }
    syncBeatLoop();
    syncRoamDust(true);
  }

  // ---------- M4 节拍律动：2D 层独立变换 + 3D 参数 ----------

  function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function beatSettings() {
    const config = (state.payload && state.payload.config) || {};
    const enabled = config.beatReactive !== false;
    const intensity = clampNumber(config.beatIntensity, 20, 100, 60);
    return { enabled, intensity, gain: (intensity / 60) * moodBeatGain() };
  }

  function moodBeatGain() {
    const mood = state.mood;
    if (!mood || !mood.active) return 1;
    return clampNumber(mood.beatGain, 0.5, 1.45, 1);
  }

  // ---------- 0.9.3 歌曲氛围：校验主进程下发的氛围状态，映射为柔光晕 / 粒子 / 3D 灯光 ----------

  function hexToRgbTriplet(hex) {
    const match = HEX_COLOR_RE.test(String(hex || '')) ? String(hex).slice(1) : 'ffffff';
    const value = parseInt(match, 16);
    return `${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255}`;
  }

  function normalizeMood(input) {
    const raw = input && typeof input === 'object' ? input : null;
    const active = Boolean(raw && raw.active === true && raw.enabled !== false && MOOD_IDS.includes(raw.id));
    const pick = (value, fallback) =>
      HEX_COLOR_RE.test(String(value || '')) ? String(value).toLowerCase() : fallback;
    if (!active) {
      return {
        active: false,
        enabled: Boolean(raw && raw.enabled !== false),
        id: 'none',
        label: '',
        color: '#ffffff',
        accent: '#ffffff',
        glow: '#ffffff',
        intensity: 0,
        beatGain: 1,
        bpm: 0,
      };
    }
    return {
      active: true,
      enabled: true,
      id: raw.id,
      label: String(raw.label || '').slice(0, 16),
      color: pick(raw.color, '#ffffff'),
      accent: pick(raw.accent, '#ffffff'),
      glow: pick(raw.glow || raw.color, '#ffffff'),
      intensity: clampNumber(raw.intensity, 0, 1, 0.5),
      beatGain: clampNumber(raw.beatGain, 0.5, 1.45, 1),
      bpm: Math.max(0, Math.round(clampNumber(raw.bpm, 0, 240, 0))),
    };
  }

  function applyMoodVisual() {
    const mood = state.mood;
    const active = Boolean(mood && mood.active);
    const key = active
      ? `${mood.id}|${mood.color}|${mood.accent}|${mood.glow}|${mood.intensity.toFixed(3)}`
      : 'none';
    if (key === state.moodKey) return;
    state.moodKey = key;
    if (!active) {
      stage.dataset.mood = 'none';
      stage.classList.remove('mood-active');
      stage.style.setProperty('--mood-strength', '0');
      return;
    }
    stage.dataset.mood = mood.id;
    stage.classList.add('mood-active');
    stage.style.setProperty('--mood-color', mood.color);
    stage.style.setProperty('--mood-accent', mood.accent);
    stage.style.setProperty('--mood-glow', mood.glow);
    stage.style.setProperty('--mood-color-rgb', hexToRgbTriplet(mood.color));
    stage.style.setProperty('--mood-accent-rgb', hexToRgbTriplet(mood.accent));
    stage.style.setProperty('--mood-glow-rgb', hexToRgbTriplet(mood.glow));
    stage.style.setProperty('--mood-strength', mood.intensity.toFixed(3));
  }

  function pushMoodTo3D() {
    if (!state.use3d || !state.pet3d || typeof state.pet3d.setMood !== 'function') return;
    state.pet3d.setMood(state.mood);
  }

  function beatFor3D() {
    const { enabled, gain } = beatSettings();
    const allow = enabled && state.lastVisual === 'play';
    if (!allow) {
      return { active: false, pulse: 0, level: 0, side: 1 };
    }
    return {
      active: Boolean(state.beat.active),
      pulse: Math.min(1, Math.max(0, state.beat.pulse * gain)),
      level: Math.min(1, Math.max(0, state.beat.level * gain)),
      side: state.beat.side < 0 ? -1 : 1,
    };
  }

  function pushBeatTo3D() {
    if (!state.use3d || !state.pet3d || typeof state.pet3d.setBeat !== 'function') return;
    state.pet3d.setBeat(beatFor3D());
  }

  function computeBeatTransform(now) {
    const { enabled, gain } = beatSettings();
    if (!enabled || state.use3d || state.lastVisual !== 'play') return '';
    const motion = state.reducedMotion ? 0.45 : 1;
    const pulse = Math.min(1, Math.max(0, state.beat.pulse * gain));
    const level = Math.min(1, Math.max(0, state.beat.level * gain));
    if (pulse < 0.004 && level < 0.008) return '';
    // 脉冲突起时向上小跳 + 轻微压缩拉伸，左右按拍交替倾斜；持续能量给一点点呼吸式晃动。
    const hop = pulse * 5.4 * motion;
    const squash = pulse * 3.4 * motion;
    const beatTilt = state.beat.side * pulse * 2.6 * motion;
    const levelTilt = Math.sin(now * 0.0042) * level * 1.35 * motion;
    const tilt = Math.max(-5, Math.min(5, beatTilt + levelTilt));
    const scaleX = 1 + (squash / 100) * 0.55;
    const scaleY = 1 - (squash / 100) * 0.8;
    return `translateY(${(-hop).toFixed(2)}%) rotate(${tilt.toFixed(2)}deg) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
  }

  function applyBeatTransform(transform) {
    const next = transform || '';
    if (next === state.beatTransform) return;
    state.beatTransform = next;
    state.beatAppliedAt = performance.now();
    if (petRig) petRig.style.transform = next;
  }

  function stopBeatLoop(reset = true) {
    if (state.beatRaf) {
      cancelAnimationFrame(state.beatRaf);
      state.beatRaf = 0;
    }
    if (reset) applyBeatTransform('');
  }

  function beatTick(now) {
    state.beatRaf = 0;
    const { enabled } = beatSettings();
    if (!enabled || state.use3d || state.lastVisual !== 'play') {
      applyBeatTransform('');
      return;
    }
    applyBeatTransform(computeBeatTransform(now));
    if (state.beat.active || state.beat.pulse > 0.004 || state.beat.level > 0.008) {
      state.beatRaf = requestAnimationFrame(beatTick);
    }
  }

  function syncBeatLoop() {
    const { enabled } = beatSettings();
    const want = Boolean(
      enabled &&
        !state.use3d &&
        state.lastVisual === 'play' &&
        (state.beat.active || state.beat.pulse > 0.004 || state.beat.level > 0.008),
    );
    if (!want) {
      stopBeatLoop(true);
      return;
    }
    if (!state.beatRaf) state.beatRaf = requestAnimationFrame(beatTick);
  }

  // ---------- 气泡 ----------
  // 歌词与歌名由主进程的透明侧边浮窗显示，不再遮挡桌宠脸部；自主短句仍显示在桌宠页面内。

  function usesSideBubble(kind) {
    return kind === 'lyric' || kind === 'song';
  }

  function syncSideBubble(text, kind, visible) {
    if (!api || typeof api.command !== 'function') return;
    api.command('bubble-sync', {
      visible: Boolean(visible),
      text: String(text || ''),
      kind: String(kind || 'lyric'),
    });
  }

  function hideBubble() {
    const wasVisible = state.bubbleVisible;
    bubble.classList.remove('show');
    bubbleText.textContent = '';
    bubble.removeAttribute('data-kind');
    state.currentBubble = '';
    state.bubbleKind = '';
    state.bubbleVisible = false;
    if (wasVisible) syncSideBubble('', '', false);
  }

  function showBubble(text, duration = 0, kind = 'lyric') {
    const value = String(text || '').trim();
    if (!value) {
      hideBubble();
      return;
    }
    const overlay = usesSideBubble(kind);
    if (state.currentBubble === value && state.bubbleVisible) {
      const kindChanged = state.bubbleKind !== kind;
      state.bubbleKind = kind;
      bubble.dataset.kind = kind;
      if (overlay) {
        bubble.classList.remove('show');
        if (kindChanged) syncSideBubble(value, kind, true);
      } else if (kindChanged) {
        bubble.classList.add('show');
        syncSideBubble('', '', false);
      }
      return;
    }
    state.currentBubble = value;
    state.bubbleKind = kind;
    state.bubbleVisible = true;
    bubble.dataset.kind = kind;
    bubbleText.textContent = value;
    if (overlay) {
      bubble.classList.remove('show');
      syncSideBubble(value, kind, true);
    } else {
      bubble.classList.add('show');
      syncSideBubble('', '', false);
    }
    if (state.bubbleTimer) {
      clearTimeout(state.bubbleTimer);
      state.bubbleTimer = null;
    }
    if (duration > 0) {
      state.bubbleTimer = setTimeout(() => {
        state.bubbleTimer = null;
        if (state.payload) updateBubble(state.payload);
      }, duration);
    }
  }

  function updateBubble(payload) {
    const snapshot = payload && payload.snapshot ? payload.snapshot : null;
    const config = (payload && payload.config) || {};
    const bubbleEnabled = config.lyricBubble !== false;
    const song = snapshot && snapshot.song ? String(snapshot.song).trim() : '';
    const artist = snapshot && snapshot.artist ? String(snapshot.artist).trim() : '';
    const lyric = snapshot && snapshot.lyric ? String(snapshot.lyric).trim() : '';
    const playing = Boolean(snapshot && snapshot.state === 'playing');

    const songKey = song ? `${song}\u0000${artist}` : '';
    if (songKey && songKey !== state.lastSongKey) {
      state.lastSongKey = songKey;
      const title = artist ? `♪ ${song} · ${artist}` : `♪ ${song}`;
      showBubble(title, 3600, 'song');
      return;
    }
    if (!song) {
      state.lastSongKey = '';
      if (!state.bubbleTimer) hideBubble();
      return;
    }
    if (!playing) {
      if (!state.bubbleTimer) hideBubble();
      return;
    }
    if (lyric && bubbleEnabled) {
      if (!state.bubbleTimer) showBubble(lyric, 0, 'lyric');
    } else if (!state.bubbleTimer) {
      hideBubble();
    }
  }

  // 小核 / 噜噜 3D 自主行为在待机时偶尔冒出的短句。有睡眠、休息或短时气泡时让路。
  // 听歌时保留常驻歌词气泡，不再用自主短句覆盖，动作反馈改走头顶小表情。
  function handleAutonomousBubble(text, event) {
    const payload = state.payload || {};
    const config = payload.config || {};
    if (config.autonomousBubble === false || !SKIN_IDS.includes(state.lastSkin)) return;
    if (state.lastVisual === 'sleep' || state.resting) return;
    if (state.lastVisual === 'play') return;
    if (state.bubbleTimer) return;
    const value = String(text || '').trim();
    if (!value) return;
    showBubble(value, 4400, 'pet');
  }

  // P2：动作反馈小表情（✨ / Z / ? / ♪ / ♥ / ! / 👀 等）。独立于歌词气泡，显示约 2 秒。
  function showPetEmote(text, actionName) {
    const el = document.getElementById('petEmote');
    if (!el) return;
    el.textContent = text;
    el.dataset.action = actionName || '';
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    state.lastEmote = actionName || text;
    if (state.emoteTimer) clearTimeout(state.emoteTimer);
    state.emoteTimer = setTimeout(() => {
      el.classList.remove('show');
      state.emoteTimer = null;
    }, 1950);
  }

  function handleAutonomousAction(event) {
    if (!event || !SKIN_IDS.includes(state.lastSkin)) return;
    if (state.lastVisual === 'sleep' || state.resting) return;
    const name = String(event.action || event.name || '');
    const duration = clampNumber(event.duration, 1.2, 6, 2.8);
    state.actionBusyUntil = Math.max(state.actionBusyUntil, Date.now() + duration * 1000 + 120);
    const emote = String(event.emote || '').trim();
    if (!emote) return;
    showPetEmote(emote, name);
  }

  // ---------- 换装：10 套日常造型手动切换 + 洗牌自动轮换 ----------
  const OUTFIT_IDS = ['classic', 'sunny', 'snow', 'track', 'precious', 'karaoke', 'raincoat', 'worker', 'bath', 'swim'];
  const OUTFIT_INTERVALS = [5, 10, 15, 30, 60];

  function normalizeOutfit(value) {
    if (window.LuluOutfits && typeof window.LuluOutfits.normalizeOutfit === 'function') {
      return window.LuluOutfits.normalizeOutfit(value);
    }
    return OUTFIT_IDS.includes(value) ? value : 'classic';
  }

  function normalizeOutfitInterval(value) {
    if (window.LuluOutfits && typeof window.LuluOutfits.normalizeAutoInterval === 'function') {
      return window.LuluOutfits.normalizeAutoInterval(value);
    }
    const number = Number(value);
    return OUTFIT_INTERVALS.includes(number) ? number : 10;
  }

  function outfitIntervalMs() {
    return normalizeOutfitInterval(state.luluOutfitIntervalMin) * 60 * 1000;
  }

  function normalizeWeatherKind(value) {
    if (window.LuluOutfits && typeof window.LuluOutfits.normalizeWeatherKind === 'function') {
      return window.LuluOutfits.normalizeWeatherKind(value);
    }
    return ['rain', 'hot', 'cold', 'clear', 'mild'].includes(value) ? value : 'mild';
  }

  // 天气联动开启时：雨雪=雨衣；高温=游泳；寒冷=浴帽/冬日滑雪/经典/卡拉OK；晴朗=经典/晴天出游/卡拉OK；温和或未获取=完整 10 套。
  function allowedOutfitPool() {
    if (!state.weatherLink) return null;
    const weather = state.weather;
    if (!weather || weather.ok === false) return null;
    // 过期天气缓存（超过 30 分钟）只用于展示，不锁制造型池；否则离线时会一直停留在旧天气的造型里。
    if (weather.stale === true) return null;
    if (window.LuluOutfits && typeof window.LuluOutfits.weatherOutfitPool === 'function') {
      return window.LuluOutfits.weatherOutfitPool(weather.kind);
    }
    return null;
  }

  function outfitPoolKey(pool) {
    return pool && pool.length ? pool.join(',') : '*';
  }

  function outfitDeckSignature(current, pool) {
    return `${normalizeOutfit(current)}|${outfitPoolKey(pool)}`;
  }

  function weatherDeckSignature(link, weather) {
    if (!link) return 'off';
    if (!weather || weather.ok === false) return 'pending';
    const kind = normalizeWeatherKind(weather.kind);
    return weather.stale === true ? `stale:${kind}` : `on:${kind}`;
  }

  function resetOutfitDeck(current, pool) {
    const activePool = pool === undefined ? allowedOutfitPool() : pool;
    if (window.LuluOutfits && typeof window.LuluOutfits.createRotationDeck === 'function') {
      state.outfitDeck = window.LuluOutfits.createRotationDeck();
      state.outfitDeck.reset(normalizeOutfit(current), activePool || undefined);
    } else {
      state.outfitDeck = null;
    }
    state.outfitDeckKey = outfitDeckSignature(current, activePool);
  }

  function scheduleNextOutfitSwitch(now = Date.now(), fullInterval = true) {
    state.outfitNextAt = now + (fullInterval ? outfitIntervalMs() : 2000);
  }

  function outfitSwitchDeferred(now) {
    if (state.outfitSwitching) return true;
    if (drag.active) return true;
    if (state.bathing) return true;
    if (now < state.actionBusyUntil) return true;
    const visible = !state.payload || state.payload.visible !== false;
    if (window.LuluOutfits && typeof window.LuluOutfits.shouldDeferSwitch === 'function') {
      return window.LuluOutfits.shouldDeferSwitch({
        dragging: drag.active,
        bathing: state.bathing,
        actionActive: now < state.actionBusyUntil,
        visual: state.lastVisual,
        hidden: !visible,
        skin: state.lastSkin,
        lulu3d: state.lulu3d,
      });
    }
    return (
      state.lastVisual === 'sleep' ||
      !visible ||
      state.lastSkin !== 'lulu' ||
      state.lulu3d === false
    );
  }

  function outfitTick() {
    if (state.outfitTimer === null) return;
    if (!state.luluAutoOutfit) return;
    const now = Date.now();
    if (!state.outfitNextAt) {
      scheduleNextOutfitSwitch(now, true);
      return;
    }
    if (now < state.outfitNextAt) return;
    if (outfitSwitchDeferred(now)) {
      // 动作 / 泡澡 / 拖拽 / 睡眠顺延：2 秒后再看，不重新计满整个间隔。
      scheduleNextOutfitSwitch(now, false);
      return;
    }
    const pool = allowedOutfitPool();
    const signature = outfitDeckSignature(state.luluOutfit, pool);
    if (state.outfitDeck && state.outfitDeckKey !== signature) resetOutfitDeck(state.luluOutfit, pool);
    let next = '';
    if (state.outfitDeck && typeof state.outfitDeck.next === 'function') {
      next = state.outfitDeck.next(state.luluOutfit);
    } else {
      const candidates = (pool && pool.length ? pool : OUTFIT_IDS).filter((id) => id !== state.luluOutfit);
      next = candidates[Math.floor(Math.random() * candidates.length)] || '';
    }
    if (!next || next === state.luluOutfit) {
      // 当前天气池里只有一套且已经是当前造型（如雨雪天雨衣），保持并照常等待下一次检查。
      scheduleNextOutfitSwitch(now, true);
      return;
    }
    state.outfitSwitching = true;
    state.outfitPendingAuto = next;
    state.outfitPendingAt = now;
    scheduleNextOutfitSwitch(now, true);
    sendCommand('set-lulu-outfit', { outfit: next, reason: 'auto' });
    if (state.outfitSwitchTimer) clearTimeout(state.outfitSwitchTimer);
    state.outfitSwitchTimer = setTimeout(() => {
      state.outfitSwitchTimer = null;
      state.outfitSwitching = false;
    }, 1500);
  }

  function ensureOutfitTimer() {
    if (state.outfitTimer !== null) return;
    state.outfitTimer = setInterval(outfitTick, 1000);
    scheduleNextOutfitSwitch(Date.now(), true);
  }

  function syncOutfitConfig(config) {
    const source = config && typeof config === 'object' ? config : {};
    const nextOutfit = normalizeOutfit(source.luluOutfit);
    const nextAuto = source.luluAutoOutfit !== false && source.luluAutoOutfit !== 0;
    const nextInterval = normalizeOutfitInterval(source.luluOutfitIntervalMin);
    const now = Date.now();
    const previousOutfit = state.luluOutfit;
    const previousAuto = state.luluAutoOutfit;
    const previousInterval = state.luluOutfitIntervalMin;
    const changedOutfit = nextOutfit !== previousOutfit;
    const changedAuto = nextAuto !== previousAuto;
    const changedInterval = nextInterval !== previousInterval;
    state.luluOutfit = nextOutfit;
    state.luluAutoOutfit = nextAuto;
    state.luluOutfitIntervalMin = nextInterval;
    const autoArrival =
      changedOutfit &&
      state.outfitPendingAuto === nextOutfit &&
      state.outfitPendingAt &&
      now - state.outfitPendingAt < 12000;
    if (autoArrival) {
      // 自动轮换回来的配置：保留洗牌袋与已排好的下一次时间，同时把袋键同步到新造型，
      // 否则下一次 outfitTick 会因 outfitDeckKey 落后而误重洗牌（一轮内重复、提前回到经典）。
      state.outfitDeckKey = outfitDeckSignature(nextOutfit, allowedOutfitPool());
      state.outfitPendingAuto = '';
      state.outfitPendingAt = 0;
      state.outfitSwitching = false;
      if (state.outfitSwitchTimer) {
        clearTimeout(state.outfitSwitchTimer);
        state.outfitSwitchTimer = null;
      }
      return;
    }
    if (changedOutfit) {
      state.outfitPendingAuto = '';
      state.outfitPendingAt = 0;
      state.outfitSwitching = false;
      if (state.outfitSwitchTimer) {
        clearTimeout(state.outfitSwitchTimer);
        state.outfitSwitchTimer = null;
      }
      resetOutfitDeck(nextOutfit);
      scheduleNextOutfitSwitch(now, true);
    } else if (changedAuto || changedInterval) {
      resetOutfitDeck(nextOutfit);
      scheduleNextOutfitSwitch(now, true);
    } else if (!state.outfitDeck) {
      resetOutfitDeck(nextOutfit);
    }
    if (changedAuto || changedInterval) {
      state.outfitNextAt = now + outfitIntervalMs();
    }
  }

  // 内置形象互动（摸摸头 / 喂个橘子 / 泡个澡），小核与噜噜各自使用贴合设定的文案。
  function handleInteraction(payload) {
    const kind = payload && typeof payload.kind === 'string' ? payload.kind : '';
    if (!kind || !SKIN_IDS.includes(state.lastSkin)) return;
    if (state.resting) {
      state.resting = false;
      sendCommand('set-rest', false);
      applyStageClasses();
      applyArt();
    }
    const isXiaohe = state.lastSkin === 'xiaohe';
    state.lastInteraction = kind;
    if (kind === 'pat') {
      triggerHappy();
      spawnHearts(4);
      showBubble(isXiaohe ? '嘿嘿，小核好舒服～' : '嘿嘿，好舒服～', 3200, 'pet');
      return;
    }
    if (kind === 'orange') {
      let acted = false;
      if (state.lastVisual === 'idle' && state.use3d && state.pet3d && typeof state.pet3d.triggerAction === 'function') {
        acted = Boolean(state.pet3d.triggerAction('eat'));
      }
      if (!acted) triggerHappy();
      spawnHearts(2);
      showBubble(isXiaohe ? '啊呜～橘子好甜，能量加一！' : '啊呜～橘子好甜！', 3400, 'pet');
      return;
    }
    if (kind === 'bath') {
      state.bathing = true;
      applyStageClasses();
      if (state.lastVisual === 'idle' && state.use3d && state.pet3d && typeof state.pet3d.triggerAction === 'function') {
        state.pet3d.triggerAction('bath');
      }
      showBubble(isXiaohe ? '洗香香～灰尘都冲走啦。' : '洗香香～', 3600, 'pet');
      if (state.bathTimer) clearTimeout(state.bathTimer);
      state.bathTimer = setTimeout(() => {
        state.bathTimer = null;
        state.bathing = false;
        applyStageClasses();
        if (state.payload) updateBubble(state.payload);
      }, 3400);
    }
  }

  // ---------- 渲染 ----------

  function render(payload) {
    if (!payload || typeof payload !== 'object') return;
    state.payload = payload;
    state.rpcReady = Boolean(payload.rpcReady);
    state.clientReady = Boolean(payload.clientReady);
    state.skinsRevision = Number(payload.skinsRevision) || 0;
    state.skinLabel = String(payload.skinLabel || '');
    const previousLulu3d = state.lulu3d;
    const previousXiaohe3d = state.xiaohe3d;
    state.lulu3d = !payload.config || payload.config.lulu3d !== false;
    state.xiaohe3d = !payload.config || payload.config.xiaohe3d !== false;
    if ((!previousLulu3d && state.lulu3d) || (!previousXiaohe3d && state.xiaohe3d)) {
      // 用户重新打开 3D 开关时允许立即重试一次，不必重启 Folia。
      resetPet3DRecovery();
    }
    state.autonomy = !payload.config || payload.config.autonomousBehavior !== false;
    state.autonomousBubble = !payload.config || payload.config.autonomousBubble !== false;
    state.desktopRoam = !payload.config || payload.config.desktopRoam !== false;
    state.petNickname = String((payload.config && payload.config.petNickname) || '').trim().slice(0, 12);
    state.doubleClickAction = payload.config && payload.config.doubleClickAction === 'emote' ? 'emote' : 'openFolia';
    const wasResting = state.resting;
    state.resting = Boolean(payload.rest);
    state.lyricFontSize = Math.round(
      clampNumber(payload.config && payload.config.lyricFontSize, 8, 24, 14),
    );
    bubble.style.setProperty('--lyric-font-size', `${state.lyricFontSize}px`);
    const previousWeatherDeckSig = weatherDeckSignature(state.weatherLink, state.weather);
    const nextWeatherLink = !payload.config || payload.config.weatherLink !== false;
    const nextWeather = payload.weather && typeof payload.weather === 'object' ? { ...payload.weather } : null;
    state.weatherLink = nextWeatherLink;
    state.weather = nextWeather;
    syncOutfitConfig(payload.config || {});
    const nextWeatherDeckSig = weatherDeckSignature(state.weatherLink, state.weather);
    if (previousWeatherDeckSig !== nextWeatherDeckSig) {
      resetOutfitDeck(state.luluOutfit);
      scheduleNextOutfitSwitch(Date.now(), true);
    }
    ensureOutfitTimer();
    const roamPayload = payload.roam && typeof payload.roam === 'object' ? payload.roam : null;
    const roamActive = Boolean(roamPayload && roamPayload.active);
    const roamDirection = roamPayload && roamPayload.direction === -1 ? -1 : 1;
    const roamDurationMs = Math.round(clampNumber(roamPayload && roamPayload.durationMs, 0, 30000, 2000));
    const roamStartedAt = Math.max(0, Number(roamPayload && roamPayload.startedAt) || 0);
    const roamDistance = Math.max(0, Number(roamPayload && roamPayload.distance) || 0);
    let roamSpeed = Number(roamPayload && roamPayload.speed);
    if (!Number.isFinite(roamSpeed) || roamSpeed <= 0) {
      roamSpeed = roamDistance > 0 && roamDurationMs > 0 ? roamDistance / (roamDurationMs / 1000) : 45;
    }
    const roamMode = roamPayload && (roamPayload.mode === 'jog' || roamPayload.mode === 'run') ? 'jog' : 'walk';
    const roamStepMs = Math.round(clampNumber(22500 / roamSpeed, 280, 900, 500));
    const roamElapsedMs =
      roamActive && roamStartedAt > 0
        ? Math.max(0, Math.min(roamDurationMs || 30000, Date.now() - roamStartedAt))
        : 0;
    state.roam = {
      active: roamActive,
      direction: roamDirection,
      mode: roamMode,
      durationMs: roamDurationMs,
      startedAt: roamStartedAt,
      distance: roamDistance,
      speed: roamSpeed,
      elapsedMs: roamElapsedMs,
      stepMs: roamStepMs,
    };
    stage.style.setProperty('--roam-step', `${(roamStepMs / 1000).toFixed(3)}s`);
    const payloadSize = Number(payload.size) || Number(payload.config && payload.config.size) || 140;
    state.sizePx = Math.max(60, Math.min(480, Math.round(payloadSize)));
    const previousSkin = normalizeSkin(state.lastSkin);
    const nextSkin = normalizeSkin(payload.skin);
    if (
      state.pet3dInitFailed &&
      nextSkin !== previousSkin &&
      (previousSkin === 'xiaohe' || previousSkin === 'lulu' || nextSkin === 'xiaohe' || nextSkin === 'lulu')
    ) {
      // 切换到另一个可 3D 的内置形象时，旧模型的失败标记不应封死新模型的重试机会。
      resetPet3DRecovery();
    }
    state.lastSkin = nextSkin;
    state.lastVisual = normalizeVisual(payload.visualState);
    const beatPayload = payload.beat && typeof payload.beat === 'object' ? payload.beat : null;
    state.beat = {
      active: Boolean(beatPayload && beatPayload.active),
      pulse: clampNumber(beatPayload && beatPayload.pulse, 0, 1, 0),
      level: clampNumber(beatPayload && beatPayload.level, 0, 1, 0),
      beats: Number(beatPayload && beatPayload.beats) || 0,
      side: beatPayload && beatPayload.side === -1 ? -1 : 1,
      beatAt: Number(beatPayload && beatPayload.beatAt) || 0,
    };
    state.mood = normalizeMood(payload.mood);
    applyMoodVisual();
    if (!isBuiltinSkin(state.lastSkin)) {
      ensureCustomAssets(state.lastSkin, state.skinsRevision);
    }
    applyStageClasses();
    applyArt();
    applyRendererMode();
    syncRoamDust();
    pushBeatTo3D();
    syncBeatLoop();
    updateBubble(payload);
    if (state.resting && !wasResting) {
      showPetEmote('Z', 'rest');
      showBubble(state.lastSkin === 'xiaohe' ? '小核先歇一会儿…' : '呼噜噜……歇一会儿。', 3200, 'pet');
    } else if (!state.resting && wasResting) {
      hideBubble();
    }
  }

  // ---------- 点击开心 + 小爱心 ----------

  function spawnHearts(count = 3) {
    for (let i = 0; i < count; i += 1) {
      const heart = document.createElement('span');
      heart.className = 'heart';
      heart.textContent = '♥';
      heart.setAttribute('aria-hidden', 'true');
      heart.style.left = `${43 + Math.random() * 14}%`;
      heart.style.bottom = `${34 + Math.random() * 18}%`;
      heart.style.setProperty('--size', `${10 + Math.round(Math.random() * 6)}px`);
      heart.style.setProperty('--dx', `${(Math.random() * 34 - 17).toFixed(1)}px`);
      heart.style.setProperty('--rot', `${(Math.random() * 24 - 12).toFixed(1)}deg`);
      heart.style.setProperty('--delay', `${Math.round(i * 70 + Math.random() * 60)}ms`);
      stage.appendChild(heart);
      setTimeout(() => heart.remove(), 1200);
    }
  }

  function triggerHappy() {
    if (!state.happy) spawnHearts(3);
    state.happy = true;
    applyStageClasses();
    applyArt();
    if (state.use3d && state.pet3d) {
      state.pet3d.triggerHappy();
    }
    if (state.happyTimer) clearTimeout(state.happyTimer);
    state.happyTimer = setTimeout(() => {
      state.happy = false;
      state.happyTimer = null;
      applyStageClasses();
      applyArt();
    }, 920);
  }

  // ---------- 交互：拖动 / 单击 / 双击 / 右键 ----------

  const drag = { active: false, moved: false, pointerId: null, startX: 0, startY: 0, lastX: 0, lastY: 0, tilt: 0 };
  let lastClickAt = 0;

  function sendCommand(name, arg) {
    if (!api || typeof api.command !== 'function') return;
    try {
      api.command(name, arg);
    } catch {
      // 桥不可用时静默，不影响画面
    }
  }

  const RANDOM_EMOTE_ACTIONS = {
    lulu: ['stretch', 'yawn', 'bellyPat', 'headScratch', 'earFlick', 'lookAround', 'wiggle', 'hop', 'sniff', 'peek', 'shy', 'daydream'],
    xiaohe: ['stretch', 'yawn', 'bellyPat', 'headScratch', 'earFlick', 'lookAround', 'wiggle', 'hop', 'sniff', 'peek', 'shy', 'wink', 'daydream'],
  };
  const EMOTE_SYMBOLS = {
    stretch: '✨', yawn: 'Z', bellyPat: '♥', headScratch: '?', earFlick: '♪', lookAround: '👀', wiggle: '♫',
    hop: '!', sniff: '🍊', peek: '👀', shy: '☺', wink: '😉', daydream: '☁', eat: '🍊', bath: '🫧',
  };

  function triggerRandomEmoteUi(source = 'ui') {
    if (!SKIN_IDS.includes(state.lastSkin)) {
      triggerHappy();
      return;
    }
    if (state.resting) {
      sendCommand('set-rest', false);
      state.resting = false;
      applyStageClasses();
      applyArt();
    }
    const pool = RANDOM_EMOTE_ACTIONS[state.lastSkin] || RANDOM_EMOTE_ACTIONS.lulu;
    const candidates = pool.filter((name) => name !== state.lastEmoteAction);
    const name = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    state.lastEmoteAction = name;
    let acted = false;
    if (state.use3d && state.pet3d && typeof state.pet3d.triggerAction === 'function') {
      acted = Boolean(state.pet3d.triggerAction(name));
    }
    if (!acted) triggerHappy();
    showPetEmote(EMOTE_SYMBOLS[name] || '✨', name);
    if (Math.random() < 0.6) spawnHearts(2);
    state.actionBusyUntil = Date.now() + 2600;
    if (source === 'dblclick') sendCommand('pet-click');
  }

  function handleEmote(payload) {
    const kind = payload && typeof payload.kind === 'string' ? payload.kind : '';
    if (kind === 'random') triggerRandomEmoteUi(payload.source || 'menu');
    else if (kind === 'rest') showPetEmote('Z', 'rest');
  }

  pet.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag.active = true;
    drag.moved = false;
    drag.pointerId = event.pointerId;
    drag.startX = event.screenX;
    drag.startY = event.screenY;
    drag.lastX = event.screenX;
    drag.lastY = event.screenY;
    try {
      pet.setPointerCapture(event.pointerId);
    } catch {
      // 某些环境不支持 pointer capture，不影响后续 move 事件
    }
    event.preventDefault();
  });

  pet.addEventListener('pointermove', (event) => {
    if (!drag.active || event.pointerId !== drag.pointerId) return;
    const dx = event.screenX - drag.startX;
    const dy = event.screenY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      drag.lastX = event.screenX;
      drag.lastY = event.screenY;
      stage.classList.add('is-dragging');
      sendCommand('drag-start', { x: drag.startX, y: drag.startY });
    }
    drag.lastX = event.screenX;
    drag.lastY = event.screenY;
    sendCommand('drag-move', { x: event.screenX, y: event.screenY });
  });

  function endPointer(event, cancelled = false) {
    if (!drag.active || (event && event.pointerId !== drag.pointerId)) return;
    const pointerId = event && event.pointerId != null ? event.pointerId : drag.pointerId;
    const moved = drag.moved;
    drag.active = false;
    drag.moved = false;
    drag.pointerId = null;
    stage.classList.remove('is-dragging');
    if (pointerId != null) {
      try {
        pet.releasePointerCapture(pointerId);
      } catch {
        // ignore
      }
    }
    if (moved) {
      sendCommand('drag-end');
      return;
    }
    if (!cancelled && event && event.button === 0) {
      const now = performance.now();
      if (now - lastClickAt > 280) {
        lastClickAt = now;
        triggerHappy();
        sendCommand('pet-click');
      }
    }
  }

  pet.addEventListener('pointerup', (event) => endPointer(event, false));
  pet.addEventListener('pointercancel', (event) => endPointer(event, true));
  pet.addEventListener('lostpointercapture', (event) => endPointer(event, true));
  window.addEventListener('blur', () => endPointer(null, true));
  window.addEventListener('pagehide', () => endPointer(null, true));

  pet.addEventListener('dblclick', (event) => {
    if (event.button !== 0) return;
    if (state.doubleClickAction === 'emote') {
      triggerRandomEmoteUi('dblclick');
    } else {
      sendCommand('open-folia');
    }
  });

  window.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    // Electron 的 popup 坐标按窗口内坐标解释，这里用 clientX / clientY（无边框窗口下即窗口内位置）。
    sendCommand('context-menu', {
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
    });
  });

  window.addEventListener('dragstart', (event) => event.preventDefault());

  // 暴露给真机调试与自动化验证
  window.__petDebug = () => ({
    hasApi: Boolean(api),
    rpcReady: state.rpcReady,
    clientReady: state.clientReady,
    lastSkin: state.lastSkin,
    lastVisual: state.lastVisual,
    stageClass: stage.className,
    renderMode: state.renderMode,
    use3d: state.use3d,
    lulu3d: state.lulu3d,
    xiaohe3d: state.xiaohe3d,
    autonomy: state.autonomy,
    autonomousBubble: state.autonomousBubble,
    desktopRoam: state.desktopRoam,
    roam: { ...state.roam },
    roamDustActive: Boolean(roamDustTimer),
    roamDustCount: roamDust ? roamDust.children.length : 0,
    resting: state.resting,
    petNickname: state.petNickname,
    doubleClickAction: state.doubleClickAction,
    bathing: state.bathing,
    luluOutfit: state.luluOutfit,
    luluAutoOutfit: state.luluAutoOutfit,
    luluOutfitIntervalMin: state.luluOutfitIntervalMin,
    weatherLink: state.weatherLink,
    weather: state.weather ? { ...state.weather } : null,
    outfitPool: allowedOutfitPool(),
    outfitDeckKey: state.outfitDeckKey,
    outfitNextAt: state.outfitNextAt,
    outfitDeckSize: state.outfitDeck && typeof state.outfitDeck.size === 'function' ? state.outfitDeck.size() : null,
    outfitSwitching: state.outfitSwitching,
    lastInteraction: state.lastInteraction,
    lastEmote: state.lastEmote,
    lyricFontSize: state.lyricFontSize,
    emoteText: document.getElementById('petEmote') ? document.getElementById('petEmote').textContent : '',
    emoteVisible: Boolean(document.getElementById('petEmote') && document.getElementById('petEmote').classList.contains('show')),
    pet3dModel: state.pet3dModel,
    webglError: state.webglError,
    pet3dFailureCount: state.pet3dFailureTimes.length,
    pet3dRetryPending: Boolean(state.pet3dRetryTimer),
    gaze: { ...state.lastGaze },
    pet3d: state.pet3d && typeof state.pet3d.getDebug === 'function' ? state.pet3d.getDebug() : null,
    artSrc: petArt.getAttribute('src'),
    artState: petArt.dataset.state || '',
    customAssetsReady: state.customAssetsReady,
    assetError: state.assetError,
    happyActive: state.happy,
    bubbleText: state.currentBubble || bubbleText.textContent,
    bubbleKind: state.bubbleKind || bubble.getAttribute('data-kind') || '',
    bubbleVisible: state.bubbleVisible,
    snapshot: state.payload ? state.payload.snapshot : null,
    growth: state.payload ? state.payload.growth : null,
    beat: state.payload ? state.payload.beat : null,
    beatTransform: state.beatTransform,
    beatAppliedAt: state.beatAppliedAt,
    mood: state.mood ? { ...state.mood } : null,
    moodKey: state.moodKey,
    stageMood: stage.dataset.mood || 'none',
    moodActive: stage.classList.contains('mood-active'),
    moodStrength: stage.style.getPropertyValue('--mood-strength') || '',
    config: state.payload ? state.payload.config : null,
    bounds: state.payload ? state.payload.bounds : null,
    size: state.payload ? state.payload.size : null,
    skin: state.payload ? state.payload.skin : null,
    skinLabel: state.skinLabel,
    skinsRevision: state.skinsRevision,
  });
  window.__pet3dDebug = () => {
    if (!state.pet3d || typeof state.pet3d.getDebug !== 'function') return null;
    return {
      ...state.pet3d.getDebug(),
      renderMode: state.renderMode,
      webglError: state.webglError,
      lulu3d: state.lulu3d,
      xiaohe3d: state.xiaohe3d,
      pet3dModel: state.pet3dModel,
      lastSkin: state.lastSkin,
      lastVisual: state.lastVisual,
    };
  };

  window.__petOutfitDebug = () => ({
    outfit: state.luluOutfit,
    auto: state.luluAutoOutfit,
    intervalMin: state.luluOutfitIntervalMin,
    weatherLink: state.weatherLink,
    weather: state.weather
      ? {
          ok: state.weather.ok,
          kind: state.weather.kind,
          label: state.weather.label,
          city: state.weather.city,
          temperature: state.weather.temperature,
          outfit: state.weather.outfit,
        }
      : null,
    pool: allowedOutfitPool(),
    deckKey: state.outfitDeckKey,
    nextAt: state.outfitNextAt,
    deckSize: state.outfitDeck && typeof state.outfitDeck.size === 'function' ? state.outfitDeck.size() : null,
    switching: state.outfitSwitching,
    pendingAuto: state.outfitPendingAuto || '',
    deferred: outfitSwitchDeferred(Date.now()),
  });
  window.__petDebugForceOutfitDue = () => {
    state.outfitNextAt = Date.now() - 1;
    return state.outfitNextAt;
  };

  // ---------- 启动 ----------

  if (api && typeof api.onState === 'function') {
    api.onState((payload) => render(payload));
  }
  if (api && typeof api.onGaze === 'function') {
    api.onGaze((payload) => {
      const x = Number(payload && payload.x);
      const y = Number(payload && payload.y);
      state.lastGaze = {
        x: Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0,
        y: Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0,
      };
      if (state.use3d && state.pet3d) {
        state.pet3d.setGaze(state.lastGaze.x, state.lastGaze.y);
      }
    });
  }
  if (api && typeof api.onInteraction === 'function') {
    api.onInteraction((payload) => handleInteraction(payload));
  }
  if (api && typeof api.onEmote === 'function') {
    api.onEmote((payload) => handleEmote(payload));
  }
  if (api && typeof api.onRestEnd === 'function') {
    api.onRestEnd(() => {
      if (!state.resting) return;
      state.resting = false;
      applyStageClasses();
      applyArt();
      applyRendererMode();
    });
  }
  if (api && typeof api.getState === 'function') {
    api
      .getState()
      .then((payload) => render(payload))
      .catch(() => {});
  }
  if (motionQuery) {
    if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', syncReducedMotion);
    else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(syncReducedMotion);
  }
})();