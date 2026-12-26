(() => {
  'use strict';

  // 桌面宠物 · 悬浮播放控制条渲染层（0.9.4 迷你播放器：真实封面 + 三档外观）
  // 按钮 / 进度条只发送动作与参数；真正的 Folia 播放控制由主进程转交 client.mjs 执行。

  const api = window.desktopPlaybackControls;
  const stage = document.getElementById('controlsStage');
  const pill = document.getElementById('controlsPill');
  const toggleBtn = pill ? pill.querySelector('[data-action="toggle"]') : null;
  const coverBtn = pill ? pill.querySelector('[data-action="focus"]') : null;
  const coverImg = document.getElementById('coverImg');
  const beatBars = document.getElementById('beatBars');
  let beatBarEls = beatBars ? Array.from(beatBars.querySelectorAll('i')) : [];
  const resizeHandles = document.getElementById('resizeHandles');
  const resizeGrip = document.getElementById('resizeGrip');
  const loopBtn = document.getElementById('loopBtn');
  const likeBtn = pill ? pill.querySelector('[data-action="like"]') : null;
  const alwaysVisibleBtn = pill ? pill.querySelector('[data-action="always-visible"]') : null;
  const playlistBtn = pill ? pill.querySelector('[data-action="playlist"]') : null;
  const playlistPanel = document.getElementById('playlistPanel');
  const playlistSongEl = document.getElementById('playlistSong');
  const playlistRefreshBtn = playlistPanel ? playlistPanel.querySelector('[data-panel-action="refresh"]') : null;
  const playlistSearchWrap = document.getElementById('playlistSearchWrap');
  const playlistSearch = document.getElementById('playlistSearch');
  const playlistLoading = document.getElementById('playlistLoading');
  const playlistLoadingText = document.getElementById('playlistLoadingText');
  const playlistError = document.getElementById('playlistError');
  const playlistErrorText = document.getElementById('playlistErrorText');
  const playlistEmpty = document.getElementById('playlistEmpty');
  const playlistNoMatch = document.getElementById('playlistNoMatch');
  const playlistList = document.getElementById('playlistList');
  const playlistAddError = document.getElementById('playlistAddError');
  const shuffleBtn = pill ? pill.querySelector('[data-action="shuffle"]') : null;
  const titleEl = document.getElementById('trackTitle');
  const artistEl = document.getElementById('trackArtist');
  const moodChip = document.getElementById('moodChip');
  const moodLabel = document.getElementById('moodLabel');
  const slider = document.getElementById('progressSlider');
  const timeLabel = document.getElementById('timeLabel');
  const liveEl = document.getElementById('controlsLive');
  const toastEl = document.getElementById('controlsToast');
  const toastTextEl = document.getElementById('controlsToastText');

  const TIME_MODES = ['elapsed', 'remaining', 'total'];
  const TIME_MODE_LABELS = { elapsed: '已播 / 总时长', remaining: '剩余时长', total: '总时长' };
  const TIME_MODE_STORAGE_KEY = 'desktop-pet:time-mode';
  const COVER_REACTIONS = [
    { kind: 'dance', label: '桌宠跟着音乐摇摆起来' },
    { kind: 'heart', label: '桌宠给你比了个心' },
    { kind: 'music', label: '桌宠冒出了小音符' },
  ];
  const LOOP_MODE_LABELS = Object.freeze({ off: '顺序播放', all: '列表循环', one: '单曲循环' });
  const COVER_SINGLE_CLICK_DELAY = 420;
  const WHEEL_TIP_KEY = 'desktop-pet:controls-tip-v2';
  const WHEEL_TIP_TEXT = '拖动边角调大小 · 双击右下角复原 · 滚轮 ±5 秒';
  const BEAT_WAVE_SPEED = 0.0032; // rad/ms，约 2 秒走完一个波形周期
  const BEAT_BAR_MIN_COUNT = 64;
  const BEAT_BAR_MAX_COUNT = 192;
  const BEAT_BAR_TARGET_PITCH = (360 - 38) / 96; // 默认 360 宽时底部频带 322px，恰好 96 根
  const RESIZE_CURSORS = {
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    ne: 'nesw-resize',
    nw: 'nwse-resize',
    se: 'nwse-resize',
    sw: 'nesw-resize',
  };
  let resizeDrag = null;
  let resizeFrame = 0;
  let resizeQueued = null;
  let beatDensityFrame = 0;
  let beatBarCount = beatBarEls.length;

  function readStoredTimeMode() {
    try {
      const saved = localStorage.getItem(TIME_MODE_STORAGE_KEY);
      return TIME_MODES.includes(saved) ? saved : 'elapsed';
    } catch {
      return 'elapsed';
    }
  }

  const view = {
    playing: false,
    playbackState: 'stopped',
    song: '',
    artist: '',
    lyric: '',
    lyricBubble: true,
    position: 0,
    duration: 0,
    confirmedPosition: 0,
    loopMode: 'off',
    beat: { active: false, level: 0, pulse: 0, bass: 0, bpm: 0 },
    beatPhase: 0,
    beatPhaseAt: 0,
    timeMode: readStoredTimeMode(),
    liked: false,
    canLike: false,
    likeReady: false,
    alwaysVisible: false,
    canPlaylist: false,
    playlistLabel: '收藏到歌单',
    playlistOpen: false,
    playlistTitleHold: '',
    playlistTitleHoldUntil: 0,
    playlistTriggeredByKeyboard: false,
    playlistPendingKeyboardFocus: false,
    playlistQuery: '',
    lastAddErrorAnnounced: '',
    playlist: {
      open: false,
      placement: 'up',
      status: 'idle',
      loading: false,
      song: null,
      playlists: [],
      error: '',
      addingId: '',
      addError: '',
    },
    mood: null,
    seeking: false,
    pendingSeek: null,
    pendingLike: null,
    pendingLikeAt: 0,
    style: 'glass',
    coverRev: -1,
    coverUrl: '',
    coverCacheKey: '',
    coverState: 'fallback',
    coverColor: '',
    reactionIndex: 0,
    wheelTipShown: false,
  };
  const CONTROL_STYLES = ['glass', 'light', 'transparent'];
  let coverLoadSeq = 0;
  let liveTimer = null;
  let playlistTitleTimer = null;
  let toastTimer = null;
  let toastHideTimer = null;
  let coverClickTimer = null;
  let wheelAccum = 0;
  let wheelResetTimer = null;
  const baseTitles = new WeakMap();

  function sendAction(action, payload) {
    if (!api || typeof api.command !== 'function') return;
    try {
      if (payload === undefined) api.command(action);
      else api.command(action, payload);
    } catch {
      // 桥不可用时静默，不影响当前画面
    }
  }

  function sendResize(phase, edge, screenX, screenY) {
    if (!api || typeof api.resize !== 'function') return;
    try {
      api.resize({ phase, edge, screenX, screenY });
    } catch {
      // 窗口缩放桥不可用时只忽略缩放，不影响播放控制
    }
  }

  function sendInteraction(active) {
    if (api && typeof api.setInteraction === 'function') {
      try {
        api.setInteraction(Boolean(active));
      } catch {
        // 交互保持信号失败只影响自动隐藏时机
      }
    }
  }

  function pulse(element, className, duration) {
    if (!element) return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
    window.setTimeout(() => element.classList.remove(className), duration);
  }

  function hideToast() {
    if (toastHideTimer) {
      clearTimeout(toastHideTimer);
      toastHideTimer = null;
    }
    if (!toastEl) return;
    toastEl.classList.remove('is-show');
    toastHideTimer = window.setTimeout(() => {
      toastHideTimer = null;
      if (!toastEl.classList.contains('is-show')) {
        toastEl.hidden = true;
        sendInteraction(false);
      }
    }, 180);
  }

  // 迷你播放器本地可见提示：收藏 / 取消收藏 / 歌单结果都直接叠在控制条上，保证三档外观下都看得见。
  function showToast(message, tone = 'success', duration = 2400) {
    const text = String(message || '').trim();
    if (!toastEl || !toastTextEl || !text) return;
    const safeTone = tone === 'info' || tone === 'error' ? tone : 'success';
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toastHideTimer) {
      clearTimeout(toastHideTimer);
      toastHideTimer = null;
    }
    toastTextEl.textContent = text;
    toastTextEl.title = text;
    toastEl.dataset.tone = safeTone;
    toastEl.hidden = false;
    toastEl.classList.remove('is-show');
    void toastEl.offsetWidth;
    toastEl.classList.add('is-show');
    sendInteraction(true);
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      hideToast();
    }, Math.max(1200, Number(duration) || 2400));
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return `${minutes}:${String(secs).padStart(2, '0')}`;
  }

  function clamp01(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.min(1, Math.max(0, n));
  }

  function parseHexColor(value) {
    const match = /^#([0-9a-f]{6})$/i.exec(String(value || '').trim());
    if (!match) return null;
    const hex = match[1];
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  function rgba(color, alpha) {
    return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
  }

  // 首次看到控制条时提示一次拉伸 / 时间 / 滚轮用法，之后不再打扰。
  function maybeShowWheelTip() {
    if (!view.playing || view.wheelTipShown || view.playlistOpen) return;
    if (!stage.classList.contains('is-visible') || !stage.dataset || stage.dataset.playing !== 'true') return;
    try {
      if (localStorage.getItem(WHEEL_TIP_KEY) === '1') {
        view.wheelTipShown = true;
        return;
      }
    } catch {
      // 无法读取本地偏好时只在本次运行提示一次
    }
    view.wheelTipShown = true;
    try {
      localStorage.setItem(WHEEL_TIP_KEY, '1');
    } catch {
      // 写入失败不阻挡提示
    }
    showToast(WHEEL_TIP_TEXT, 'info', 3400);
  }

  function inlineLyricText() {
    if (!view || view.lyricBubble !== false || !view.playing) return '';
    return String(view.lyric || '').trim();
  }

  function inlineLyricActive() {
    return Boolean(inlineLyricText());
  }

  function timeDisplayText(position, duration) {
    const safeDuration = Math.max(0, Number(duration) || 0);
    const safePosition = Math.max(0, Number(position) || 0);
    if (view.timeMode === 'remaining') {
      const remaining = safeDuration > 0 ? Math.max(0, safeDuration - Math.min(safePosition, safeDuration)) : 0;
      return `-${formatTime(remaining)}`;
    }
    if (view.timeMode === 'total') return formatTime(safeDuration);
    return `${formatTime(safePosition)} / ${formatTime(safeDuration)}`;
  }

  function cycleTimeMode() {
    const current = TIME_MODES.indexOf(view.timeMode);
    view.timeMode = TIME_MODES[(current + 1) % TIME_MODES.length];
    try {
      localStorage.setItem(TIME_MODE_STORAGE_KEY, view.timeMode);
    } catch {
      // 无法写入本地偏好时只在当前窗口生效
    }
    renderProgress();
    announce(`时间显示切换为：${TIME_MODE_LABELS[view.timeMode]}`);
  }

  function seekRelative(deltaSeconds) {
    const duration = Math.max(0, Number(view.duration) || 0);
    if (duration <= 0) return;
    const base = view.seeking && slider ? (clamp01(Number(slider.value) / 1000) * duration) : view.position;
    const target = Math.round(Math.min(duration, Math.max(0, base + deltaSeconds)) * 10) / 10;
    if (Math.abs(target - base) < 0.05) {
      announce(deltaSeconds > 0 ? '已经在进度末尾' : '已经回到开头');
      pulse(slider, 'is-denied', 260);
      return;
    }
    view.seeking = false;
    view.position = target;
    view.pendingSeek = { seconds: target, at: Date.now() };
    renderProgress();
    sendAction('seek', { seconds: target });
    announce(`${deltaSeconds > 0 ? '快进' : '快退'} 5 秒，到 ${formatTime(target)}`);
  }

  function handleSliderWheel(event) {
    if (!slider || slider.disabled) return;
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 300 : 1;
    const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const delta = raw * unit;
    if (!delta) return;
    event.preventDefault();
    wheelAccum += delta;
    if (wheelResetTimer) clearTimeout(wheelResetTimer);
    wheelResetTimer = window.setTimeout(() => {
      wheelResetTimer = null;
      wheelAccum = 0;
    }, 260);
    if (Math.abs(wheelAccum) < 20) return;
    // 向上滚（deltaY 为负）快进 +5 秒，向下滚（deltaY 为正）快退 5 秒。
    const direction = wheelAccum > 0 ? -1 : 1;
    wheelAccum = 0;
    seekRelative(direction * 5);
  }

  function rgbToHex(color) {
    const part = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
    return `#${part(color.r)}${part(color.g)}${part(color.b)}`;
  }

  // 从当前封面采样 16×16 像素，优先选择高饱和 / 中等亮度像素，作为胶囊底部光带与柔光染色。
  function extractCoverAccent() {
    if (!coverImg || !coverBtn || !coverBtn.classList.contains('has-cover')) return '';
    try {
      if (!coverImg.naturalWidth || !coverImg.naturalHeight) return '';
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return '';
      ctx.drawImage(coverImg, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      let r = 0;
      let g = 0;
      let b = 0;
      let weightSum = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const pr = data[i];
        const pg = data[i + 1];
        const pb = data[i + 2];
        const max = Math.max(pr, pg, pb);
        const min = Math.min(pr, pg, pb);
        const lum = (pr + pg + pb) / 3;
        if (lum < 24 || lum > 242) continue;
        const sat = max > 0 ? (max - min) / max : 0;
        const weight = 0.25 + sat * 1.5 + (1 - Math.abs(lum - 128) / 128) * 0.2;
        r += pr * weight;
        g += pg * weight;
        b += pb * weight;
        weightSum += weight;
      }
      if (weightSum <= 0) return '';
      const color = { r: r / weightSum, g: g / weightSum, b: b / weightSum };
      const hex = rgbToHex(color);
      return { hex, glow: rgba({ r: Math.round(color.r), g: Math.round(color.g), b: Math.round(color.b) }, 0.24) };
    } catch {
      return '';
    }
  }

  function clearCoverAccent() {
    view.coverColor = '';
    if (!stage) return;
    stage.classList.remove('has-cover-accent');
    stage.style.removeProperty('--cover-color');
    stage.style.removeProperty('--cover-glow');
  }

  function applyCoverAccent() {
    const accent = extractCoverAccent();
    if (!accent) {
      clearCoverAccent();
      return;
    }
    view.coverColor = accent.hex;
    stage.style.setProperty('--cover-color', accent.hex);
    stage.style.setProperty('--cover-glow', accent.glow);
    stage.classList.add('has-cover-accent');
  }

  function syncBeatBars() {
    if (!beatBars) return;
    const active = Boolean(view.playing && view.beat && view.beat.active);
    beatBars.classList.toggle('is-active', active);
    if (!active) {
      beatBarEls.forEach((el) => {
        el.style.setProperty('--bar-scale', '0.18');
      });
    }
  }

  function paintBeatBars(energy, pulseValue, phase) {
    if (!beatBarEls.length) return;
    // 频谱带：缓慢移动的主波叠加次波与高频细波，两端略微收窄，
    // 中央随整体电平 / 低音 / 脉冲起伏，避免每根柱子各自乱跳。
    const count = beatBarEls.length;
    beatBarEls.forEach((el, index) => {
      const x = count > 1 ? index / (count - 1) : 0.5;
      const envelope = 0.55 + 0.45 * Math.pow(Math.sin(Math.PI * x), 0.7);
      const waveA = 0.5 + 0.5 * Math.sin(x * Math.PI * 3.4 - phase);
      const waveB = 0.5 + 0.5 * Math.sin(x * Math.PI * 6.8 + phase * 1.25 + 1.1);
      const waveC = 0.5 + 0.5 * Math.sin(x * Math.PI * 10.2 - phase * 0.75 + 2.3);
      const wave = waveA * 0.46 + waveB * 0.34 + waveC * 0.2;
      const lift = pulseValue * 0.1 * (0.5 + 0.5 * Math.sin(x * Math.PI * 4.2 + phase * 1.8));
      const scale = 0.18 + envelope * (0.1 + energy * 0.74) * (0.34 + wave * 0.98) + lift;
      el.style.setProperty('--bar-scale', clamp01(scale).toFixed(3));
    });
  }

  function paintLastBeat() {
    const beat = view.beat || {};
    const active = Boolean(view.playing && beat.active);
    if (!active) {
      beatBarEls.forEach((el) => {
        el.style.setProperty('--bar-scale', '0.18');
      });
      return;
    }
    const level = clamp01(beat.level);
    const pulseValue = clamp01(beat.pulse);
    const bass = clamp01(beat.bass);
    const energy = clamp01(level * 0.45 + bass * 0.32 + pulseValue * 0.32);
    paintBeatBars(energy, pulseValue, view.beatPhase);
  }

  function beatBarTargetCount(width) {
    const usable = Number(width);
    if (!Number.isFinite(usable) || usable <= 0) return 96;
    const raw = Math.round(usable / BEAT_BAR_TARGET_PITCH);
    return Math.min(BEAT_BAR_MAX_COUNT, Math.max(BEAT_BAR_MIN_COUNT, raw));
  }

  function rebuildBeatBars(count) {
    if (!beatBars) return;
    const safe = Math.min(BEAT_BAR_MAX_COUNT, Math.max(BEAT_BAR_MIN_COUNT, Math.round(count) || 96));
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < safe; index += 1) {
      const bar = document.createElement('i');
      bar.style.setProperty('--bar-scale', '0.18');
      fragment.appendChild(bar);
    }
    beatBars.replaceChildren(fragment);
    beatBarEls = Array.from(beatBars.querySelectorAll('i'));
    beatBarCount = safe;
    paintLastBeat();
    syncBeatBars();
  }

  function syncBeatBarDensity() {
    if (!beatBars) return;
    const width = beatBars.clientWidth || Math.max(0, window.innerWidth - 38);
    if (width <= 0) return;
    const target = beatBarTargetCount(width);
    if (target !== beatBarCount || beatBarEls.length !== target) {
      rebuildBeatBars(target);
    }
  }

  function scheduleBeatBarDensity() {
    if (beatDensityFrame) return;
    beatDensityFrame = requestAnimationFrame(() => {
      beatDensityFrame = 0;
      syncBeatBarDensity();
    });
  }

  function updateBeat(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const level = clamp01(p.level);
    const pulseValue = clamp01(p.pulse);
    const bass = clamp01(p.bass);
    view.beat = {
      active: p.active === true && (level > 0.015 || bass > 0.02),
      level,
      pulse: pulseValue,
      bass,
      bpm: Math.max(0, Math.round(Number(p.bpm) || 0)),
    };
    const now = performance.now();
    const elapsed = view.beatPhaseAt ? Math.min(140, Math.max(16, now - view.beatPhaseAt)) : 60;
    view.beatPhaseAt = now;
    view.beatPhase = (view.beatPhase + elapsed * BEAT_WAVE_SPEED) % (Math.PI * 2);
    paintLastBeat();
    syncBeatBars();
  }

  function normalizeLoopMode(value) {
    return value === 'all' || value === 'one' ? value : 'off';
  }

  function updateLoopButton(mode = view.loopMode) {
    view.loopMode = normalizeLoopMode(mode);
    if (!loopBtn) return;
    const label = LOOP_MODE_LABELS[view.loopMode] || LOOP_MODE_LABELS.off;
    loopBtn.dataset.loopMode = view.loopMode;
    loopBtn.classList.toggle('is-active', view.loopMode !== 'off');
    loopBtn.classList.toggle('is-loop-one', view.loopMode === 'one');
    loopBtn.setAttribute('aria-label', `播放模式：${label}`);
    loopBtn.title = `播放模式：${label}（点击切换）`;
  }

  function triggerCoverReaction() {
    if (!COVER_REACTIONS.length) return;
    const reaction = COVER_REACTIONS[view.reactionIndex % COVER_REACTIONS.length];
    view.reactionIndex = (view.reactionIndex + 1) % COVER_REACTIONS.length;
    sendAction('pet-react', { kind: reaction.kind });
    pulse(coverBtn, 'is-pulse', 360);
    announce(reaction.label);
  }

  function announce(message) {
    if (!liveEl || !message) return;
    liveEl.textContent = '';
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = window.setTimeout(() => {
      liveEl.textContent = String(message);
      liveTimer = window.setTimeout(() => {
        liveEl.textContent = '';
        liveTimer = null;
      }, 2600);
    }, 20);
  }

  function setElementTitle(element, value) {
    if (!element) return;
    if (!baseTitles.has(element)) baseTitles.set(element, element.title || '');
    element.title = value;
  }

  function restoreElementTitle(element) {
    if (!element || !baseTitles.has(element)) return;
    element.title = baseTitles.get(element);
    baseTitles.delete(element);
  }

  function applyPlayingVisual() {
    stage.dataset.playing = view.playing ? 'true' : 'false';
    stage.dataset.state = view.playing
      ? 'playing'
      : view.playbackState === 'paused'
        ? 'paused'
        : 'stopped';
    if (toggleBtn) {
      const label = view.playing ? '暂停' : '播放';
      toggleBtn.setAttribute('aria-label', label);
      toggleBtn.title = view.song ? `${label} · ${view.song}` : label;
    }
    syncBeatBars();
  }

  function applyStyle(style) {
    const next = CONTROL_STYLES.includes(style) ? style : 'glass';
    view.style = next;
    stage.dataset.style = next;
  }

  function setCover(cover) {
    if (!coverBtn || !coverImg) return;
    const url = typeof cover === 'string' && cover.startsWith('data:image/') ? cover : '';
    coverLoadSeq += 1;
    const seq = coverLoadSeq;
    if (!url) {
      coverImg.onload = null;
      coverImg.onerror = null;
      coverImg.hidden = true;
      coverImg.removeAttribute('src');
      coverBtn.classList.remove('has-cover');
      coverBtn.dataset.coverState = 'fallback';
      view.coverState = 'fallback';
      clearCoverAccent();
      return;
    }
    coverBtn.dataset.coverState = 'loading';
    view.coverState = 'loading';
    coverImg.onload = () => {
      if (seq !== coverLoadSeq) return;
      coverImg.hidden = false;
      coverBtn.classList.add('has-cover');
      coverBtn.dataset.coverState = 'ready';
      view.coverState = 'ready';
      applyCoverAccent();
    };
    coverImg.onerror = () => {
      if (seq !== coverLoadSeq) return;
      coverImg.hidden = true;
      coverBtn.classList.remove('has-cover');
      coverBtn.dataset.coverState = 'fallback';
      view.coverState = 'fallback';
      clearCoverAccent();
    };
    coverImg.src = url;
  }

  function updateCover(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const rev = Number(p.rev);
    if (!Number.isFinite(rev)) return;
    const cover = typeof p.cover === 'string' ? p.cover : '';
    if (rev < view.coverRev) return;
    if (rev === view.coverRev && cover === view.coverUrl) return;
    view.coverRev = rev;
    view.coverUrl = cover;
    view.coverCacheKey = String(p.cacheKey || '');
    setCover(cover);
  }

  function updateLikeButton() {
    if (!likeBtn) return;
    const ready = view.likeReady === true;
    const enabled = ready && view.canLike !== false;
    const liked = view.pendingLike !== null ? view.pendingLike === true : view.liked === true;
    likeBtn.disabled = !enabled;
    likeBtn.classList.toggle('is-liked', liked);
    likeBtn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    const label = !ready
      ? '正在同步收藏状态'
      : !enabled
        ? '当前歌曲暂不支持收藏'
        : liked
          ? '取消收藏'
          : '收藏当前歌曲';
    likeBtn.setAttribute('aria-label', label);
    likeBtn.title = label;
  }

  function updateAlwaysVisibleButton() {
    if (!alwaysVisibleBtn) return;
    const active = view.alwaysVisible === true;
    alwaysVisibleBtn.classList.toggle('is-active', active);
    alwaysVisibleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const label = active
      ? '迷你播放器常显：已开启，点击切回自动隐藏'
      : '迷你播放器常显：已关闭，点击开启始终显示';
    alwaysVisibleBtn.setAttribute('aria-label', label);
    alwaysVisibleBtn.title = active ? '常显：开 · 点击关闭（切回自动隐藏）' : '常显：关 · 点击开启始终显示';
  }

  function updatePlaylistButton() {
    if (!playlistBtn) return;
    playlistBtn.disabled = !view.canPlaylist;
    playlistBtn.classList.toggle('is-open', view.playlistOpen);
    playlistBtn.classList.toggle('is-busy', Boolean(view.playlistOpen && view.playlist.loading));
    playlistBtn.setAttribute('aria-expanded', view.playlistOpen ? 'true' : 'false');
    const baseLabel = view.playlistLabel || '收藏到歌单';
    const holding = view.playlistTitleHoldUntil > Date.now() && Boolean(view.playlistTitleHold);
    playlistBtn.title = holding ? view.playlistTitleHold : baseLabel;
    playlistBtn.setAttribute('aria-label', holding ? `${baseLabel}：${view.playlistTitleHold}` : baseLabel);
  }

  function holdPlaylistTitle(message, duration = 2400) {
    view.playlistTitleHold = String(message || '');
    view.playlistTitleHoldUntil = view.playlistTitleHold ? Date.now() + duration : 0;
    if (playlistTitleTimer) clearTimeout(playlistTitleTimer);
    playlistTitleTimer = null;
    if (view.playlistTitleHold) {
      playlistTitleTimer = window.setTimeout(() => {
        playlistTitleTimer = null;
        view.playlistTitleHold = '';
        view.playlistTitleHoldUntil = 0;
        updatePlaylistButton();
      }, duration + 40);
    }
    updatePlaylistButton();
  }

  function normalizePlaylistFromPayload(item) {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id || '').trim();
    const name = String(item.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!/^\d{1,20}$/.test(id) || !name) return null;
    const count = Math.max(0, Math.floor(Number(item.trackCount) || 0));
    return { id, name, trackCount: count };
  }

  function setHidden(element, hidden) {
    if (element) element.hidden = Boolean(hidden);
  }

  function buildPlaylistItem(item) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'playlist-item';
    button.dataset.playlistId = item.id;
    const adding = view.playlist.addingId === item.id;
    const busy = Boolean(view.playlist.addingId);
    if (adding) button.classList.add('is-adding');
    button.disabled = busy;
    button.setAttribute(
      'aria-label',
      adding ? `正在收藏到「${item.name}」` : `收藏到「${item.name}」，${item.trackCount} 首歌曲`,
    );
    const icon = document.createElement('span');
    icon.className = 'playlist-item-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML =
      '<svg viewBox="0 0 24 24" focusable="false"><path d="M9 17.5V7l7-1.8v9.6"/><circle cx="7" cy="17.6" r="1.8"/><circle cx="14" cy="15.4" r="1.8"/></svg>';
    const name = document.createElement('span');
    name.className = 'playlist-item-name';
    name.textContent = item.name;
    name.title = item.name;
    const count = document.createElement('span');
    count.className = 'playlist-item-count';
    count.textContent = `${item.trackCount} 首`;
    const status = document.createElement('span');
    status.className = 'playlist-item-status';
    if (adding) {
      const spinner = document.createElement('span');
      spinner.className = 'playlist-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      status.appendChild(spinner);
    }
    button.append(icon, name, count, status);
    li.appendChild(button);
    return li;
  }

  function focusPlaylistPanelForKeyboard(showSearch) {
    window.requestAnimationFrame(() => {
      if (!view.playlistOpen) return;
      const firstItem = playlistList ? playlistList.querySelector('.playlist-item:not(:disabled)') : null;
      const target =
        (showSearch && playlistSearch) ||
        firstItem ||
        (playlistError && !playlistError.hidden ? playlistError.querySelector('button') : null) ||
        playlistRefreshBtn;
      if (target && typeof target.focus === 'function') target.focus();
    });
  }

  function renderPlaylistPanel() {
    if (!playlistPanel) return;
    const pl = view.playlist;
    const open = pl.open === true;
    const wasOpen = stage.classList.contains('has-panel');
    stage.classList.toggle('has-panel', open);
    stage.dataset.panelPlacement = pl.placement === 'down' ? 'down' : 'up';
    playlistPanel.hidden = !open;
    if (!open) {
      if (document.activeElement && playlistPanel.contains(document.activeElement) && playlistBtn) {
        try {
          playlistBtn.focus();
        } catch {
          // 忽略焦点恢复失败
        }
      }
      view.playlistPendingKeyboardFocus = false;
      updatePlaylistButton();
      return;
    }
    if (!wasOpen) {
      view.playlistQuery = '';
      if (playlistSearch) playlistSearch.value = '';
      view.lastAddErrorAnnounced = '';
      view.playlistPendingKeyboardFocus = view.playlistTriggeredByKeyboard;
      view.playlistTriggeredByKeyboard = false;
    }
    if (playlistSongEl) {
      const text = pl.song ? [pl.song.song, pl.song.artist].filter(Boolean).join(' · ') : '';
      playlistSongEl.textContent = text;
      playlistSongEl.title = text;
    }
    const status = pl.status;
    const hasList = status === 'ready';
    const query = String(view.playlistQuery || '').trim().toLowerCase();
    const filtered = hasList ? pl.playlists.filter((item) => !query || item.name.toLowerCase().includes(query)) : [];
    const showSearch = hasList && pl.playlists.length > 8;
    if (!showSearch && view.playlistQuery) {
      view.playlistQuery = '';
      if (playlistSearch) playlistSearch.value = '';
    }
    setHidden(playlistSearchWrap, !showSearch);
    const loadingOnly = status === 'loading' || (!hasList && status !== 'error');
    setHidden(playlistLoading, !loadingOnly);
    if (playlistLoadingText) playlistLoadingText.textContent = loadingOnly ? '正在读取歌单…' : '';
    const isError = status === 'error';
    setHidden(playlistError, !isError);
    if (playlistErrorText) playlistErrorText.textContent = isError ? pl.error || '歌单读取失败，请重试' : '';
    const isEmpty = hasList && pl.playlists.length === 0;
    setHidden(playlistEmpty, !isEmpty);
    const noMatch = hasList && pl.playlists.length > 0 && filtered.length === 0;
    setHidden(playlistNoMatch, !noMatch);
    if (playlistList) {
      const showList = hasList && filtered.length > 0;
      playlistList.hidden = !showList;
      playlistList.replaceChildren(...(hasList ? filtered.map(buildPlaylistItem) : []));
      playlistList.setAttribute('aria-busy', pl.loading || pl.addingId ? 'true' : 'false');
    }
    if (playlistRefreshBtn) {
      playlistRefreshBtn.disabled = Boolean(pl.loading || pl.addingId || status === 'loading');
      playlistRefreshBtn.classList.toggle('is-spinning', Boolean(pl.loading || status === 'loading'));
    }
    const addError = pl.addError ? String(pl.addError) : '';
    setHidden(playlistAddError, !addError);
    if (playlistAddError) playlistAddError.textContent = addError;
    if (addError && addError !== view.lastAddErrorAnnounced) {
      view.lastAddErrorAnnounced = addError;
      announce(`收藏失败：${addError}`);
    }
    if (!addError) view.lastAddErrorAnnounced = '';
    updatePlaylistButton();
    if (view.playlistPendingKeyboardFocus && (status === 'ready' || status === 'error') && !pl.loading) {
      view.playlistPendingKeyboardFocus = false;
      focusPlaylistPanelForKeyboard(showSearch);
    }
  }

  function updatePlaylistPanel(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const wasOpen = view.playlistOpen;
    const open = p.open === true;
    view.playlistOpen = open;
    view.playlist = {
      open,
      placement: p.placement === 'down' ? 'down' : 'up',
      status: ['loading', 'ready', 'error'].includes(p.status) ? p.status : 'idle',
      loading: p.loading === true,
      song:
        p.song && typeof p.song === 'object'
          ? { song: String(p.song.song || ''), artist: String(p.song.artist || '') }
          : null,
      playlists: Array.isArray(p.playlists)
        ? p.playlists.map(normalizePlaylistFromPayload).filter(Boolean)
        : [],
      error: p.error ? String(p.error) : '',
      addingId: p.addingId ? String(p.addingId) : '',
      addError: p.addError ? String(p.addError) : '',
    };
    if (open && !wasOpen) {
      view.lastAddErrorAnnounced = '';
    }
    if (!open) {
      view.playlistPendingKeyboardFocus = false;
    }
    renderPlaylistPanel();
  }

  function renderMood(mood) {
    const info = mood && typeof mood === 'object' ? mood : null;
    const color = info ? parseHexColor(info.color) : null;
    const accent = info ? parseHexColor(info.accent) : null;
    const active = Boolean(info && info.active && color);
    view.mood = active ? { ...info } : null;
    if (active) {
      stage.style.setProperty('--mood-color', String(info.color));
      stage.style.setProperty('--mood-soft', rgba(color, 0.17));
      stage.style.setProperty('--mood-ring', rgba(accent || color, 0.2));
      if (moodChip && moodLabel) {
        const label = String(info.label || info.shortLabel || '歌曲氛围').trim();
        const bpm = Number(info.bpm);
        moodLabel.textContent = label;
        moodChip.title = Number.isFinite(bpm) && bpm > 0 ? `歌曲氛围：${label} · ${bpm} BPM` : `歌曲氛围：${label}`;
        // 第二行被单行歌词兜底占用时，把氛围标签暂时收起，避免与歌词挤在一起。
        moodChip.hidden = inlineLyricActive();
      }
    } else {
      stage.style.removeProperty('--mood-color');
      stage.style.removeProperty('--mood-soft');
      stage.style.removeProperty('--mood-ring');
      if (moodChip) moodChip.hidden = true;
      if (moodLabel) moodLabel.textContent = '';
    }
  }

  function renderProgress() {
    if (!slider || !timeLabel) return;
    const duration = Math.max(0, Number(view.duration) || 0);
    const rawPosition = Math.max(0, Number(view.position) || 0);
    const position = duration > 0 ? Math.min(duration, rawPosition) : rawPosition;
    const fraction = duration > 0 ? clamp01(position / duration) : 0;
    const sliderValue = Math.round(fraction * 1000);
    if (!view.seeking) slider.value = String(sliderValue);
    const shownValue = view.seeking ? Number(slider.value) || 0 : sliderValue;
    const shownFraction = clamp01(shownValue / 1000);
    const shownPosition = duration > 0 ? (shownFraction) * duration : position;
    slider.style.setProperty('--progress', `${(shownFraction * 100).toFixed(1)}%`);
    slider.disabled = duration <= 0 || view.playbackState === 'stopped';
    const timeText = timeDisplayText(shownPosition, duration);
    const modeLabel = TIME_MODE_LABELS[view.timeMode] || TIME_MODE_LABELS.elapsed;
    timeLabel.textContent = timeText;
    timeLabel.setAttribute('aria-label', `播放时间（${modeLabel}），点击切换显示方式`);
    timeLabel.setAttribute('aria-description', '点击切换已播、剩余与总时长；在进度条上滚动鼠标滚轮可快退或快进 5 秒');
    slider.setAttribute('aria-valuetext', `${formatTime(shownPosition)} / ${formatTime(duration)}`);
  }

  function updateState(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const previousSongKey = `${view.song}\u0000${view.artist}`;
    const nextSong = String(p.song || '').trim();
    const nextArtist = String(p.artist || '').trim();
    const nextSongKey = `${nextSong}\u0000${nextArtist}`;
    const songChanged = nextSongKey !== previousSongKey;

    view.playing = Boolean(p.playing);
    view.playbackState = view.playing ? 'playing' : p.state === 'paused' ? 'paused' : 'stopped';
    view.song = nextSong;
    view.artist = nextArtist;
    view.lyric = String(p.lyric || '').trim().slice(0, 120);
    view.lyricBubble = p.lyricBubble !== false;
    view.loopMode = normalizeLoopMode(p.loopMode);
    applyStyle(p.style);
    view.duration = Math.max(0, Number(p.duration) || 0);
    const incomingPosition = Math.max(0, Number(p.position) || 0);

    if (songChanged) {
      view.seeking = false;
      view.pendingSeek = null;
      view.pendingLike = null;
      view.position = incomingPosition;
      view.confirmedPosition = incomingPosition;
    } else if (view.seeking) {
      // 用户正在拖动进度条，暂停采用宿主快照，避免滑块被拉回去。
    } else if (view.pendingSeek) {
      const now = Date.now();
      const diff = Math.abs(incomingPosition - view.pendingSeek.seconds);
      if (diff <= 2.5 || now - view.pendingSeek.at > 2000) {
        view.pendingSeek = null;
        view.position = incomingPosition;
        view.confirmedPosition = incomingPosition;
      } else {
        view.position = view.pendingSeek.seconds;
      }
    } else {
      view.position = incomingPosition;
      view.confirmedPosition = incomingPosition;
    }

    const likeReady = p.likeReady === true;
    view.likeReady = likeReady;
    view.canLike = likeReady && p.canLike !== false;
    view.liked = p.liked === true;
    view.alwaysVisible = p.alwaysVisible === true;
    view.canPlaylist = p.canPlaylist === true;
    view.playlistLabel = String(p.playlistLabel || '收藏到歌单');
    if (view.pendingLike !== null) {
      if (!likeReady || view.pendingLike === view.liked || Date.now() - view.pendingLikeAt > 2500) {
        view.pendingLike = null;
      }
    }

    const hasSong = Boolean(view.song);
    const playingLabel = view.playing ? '正在播放' : view.playbackState === 'paused' ? '已暂停' : '还没有在播放';
    if (titleEl) {
      titleEl.textContent = hasSong ? view.song : playingLabel;
      titleEl.title = hasSong ? view.song : '在 Folia 点一首歌吧';
    }
    if (artistEl) {
      const lyricInline = inlineLyricText();
      if (lyricInline) {
        artistEl.textContent = `♪ ${lyricInline}`;
        artistEl.title = `歌词：${lyricInline}`;
        artistEl.classList.add('is-lyric');
      } else {
        const artistText = hasSong
          ? view.artist || '未知歌手'
          : view.playbackState === 'paused'
            ? '已暂停'
            : '在 Folia 点一首歌吧';
        artistEl.textContent = artistText;
        artistEl.title = artistText;
        artistEl.classList.remove('is-lyric');
      }
    }
    if (coverBtn) {
      const label = hasSong ? `打开 Folia · ${view.song}` : '打开 Folia';
      coverBtn.setAttribute('aria-label', label);
      coverBtn.setAttribute('aria-description', '单击打开 Folia，双击让桌宠回应');
      coverBtn.removeAttribute('title');
    }
    applyPlayingVisual();
    renderMood(p.mood);
    updateLikeButton();
    updateLoopButton();
    updateAlwaysVisibleButton();
    updatePlaylistButton();
    renderProgress();
    maybeShowWheelTip();
  }

  function updateVisibility(payload) {
    const visible = !payload || payload.visible !== false;
    stage.classList.toggle('is-visible', visible);
    if (visible) {
      stage.removeAttribute('aria-hidden');
      maybeShowWheelTip();
    } else {
      if (coverClickTimer) {
        clearTimeout(coverClickTimer);
        coverClickTimer = null;
      }
      const active = document.activeElement;
      if (active && stage.contains(active) && typeof active.blur === 'function') active.blur();
      stage.setAttribute('aria-hidden', 'true');
      sendInteraction(false);
    }
  }

  function handleFeedback(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const action = String(p.action || '');
    const message = p.message ? String(p.message) : '';
    if (action === 'seek') {
      if (p.ok === false) {
        view.pendingSeek = null;
        view.position = view.confirmedPosition;
        view.seeking = false;
        renderProgress();
        pulse(slider, 'is-denied', 340);
        if (message) announce(`无法调整进度：${message}`);
      } else {
        announce('已调整播放进度');
      }
      return;
    }
    if (action === 'like') {
      if (p.ok === false) {
        view.pendingLike = null;
        updateLikeButton();
        pulse(likeBtn, 'is-denied', 340);
        if (message) announce(`收藏失败：${message}`);
      } else {
        announce(view.pendingLike === false ? '已取消收藏' : '已收藏');
      }
      return;
    }
    if (action === 'loop-next') {
      if (p.ok === false) {
        pulse(loopBtn, 'is-denied', 340);
        if (message) announce(message);
      } else {
        if (p.loopMode) updateLoopButton(p.loopMode);
        announce(message || `播放模式：${LOOP_MODE_LABELS[view.loopMode]}`);
      }
      return;
    }
    if (action === 'playlist') {
      if (p.ok === false) {
        const text = message || '收藏到歌单失败';
        pulse(playlistBtn, 'is-denied', 340);
        announce(`收藏失败：${text}`);
        showToast(text, 'error', 3000);
        holdPlaylistTitle(text);
      } else {
        const tone = p.tone === 'info' ? 'info' : 'success';
        const text = message || '已收藏';
        pulse(playlistBtn, 'is-pulse', 360);
        announce(text);
        showToast(text, tone, tone === 'info' ? 2800 : 2600);
        holdPlaylistTitle(text);
      }
      return;
    }
    const button = pill ? pill.querySelector(`[data-action="${action}"]`) : null;
    if (p.ok === false) {
      pulse(button, 'is-denied', 340);
      if (message) {
        announce(message);
        if (button) {
          setElementTitle(button, message);
          window.setTimeout(() => restoreElementTitle(button), 2400);
        }
      }
    } else if (button) {
      pulse(button, 'is-pulse', 360);
    }
  }

  function commitSeek() {
    if (!slider || slider.disabled) return;
    const duration = Math.max(0, Number(view.duration) || 0);
    if (duration <= 0) return;
    const ratio = clamp01(Number(slider.value) / 1000);
    const seconds = Math.round(ratio * duration * 10) / 10;
    view.seeking = false;
    view.position = Math.min(duration, Math.max(0, seconds));
    view.pendingSeek = { seconds: view.position, at: Date.now() };
    renderProgress();
    sendAction('seek', { seconds: view.position });
    announce(`已跳转到 ${formatTime(view.position)}`);
  }

  function beginResize(event) {
    if (!resizeHandles || !event) return;
    const target = event.target && event.target.closest ? event.target.closest('[data-resize-edge]') : null;
    if (!target || !resizeHandles.contains(target)) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (event.isPrimary === false) return;
    if (view.playlistOpen) return;
    const edge = String(target.getAttribute('data-resize-edge') || '');
    if (!edge) return;
    event.stopPropagation();
    if (target.tagName !== 'BUTTON') event.preventDefault();
    if (resizeDrag) return;
    resizeDrag = {
      edge,
      pointerId: event.pointerId,
      target,
      screenX: Number.isFinite(Number(event.screenX)) ? Number(event.screenX) : 0,
      screenY: Number.isFinite(Number(event.screenY)) ? Number(event.screenY) : 0,
    };
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // 指针捕获失败时仍可由 window 监听继续拖拽
    }
    if (stage) stage.classList.add('is-resizing');
    document.documentElement.style.cursor = RESIZE_CURSORS[edge] || '';
    sendInteraction(true);
    sendResize('start', edge, resizeDrag.screenX, resizeDrag.screenY);
  }

  function onResizePointerMove(event) {
    if (!resizeDrag || !event) return;
    if (resizeDrag.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== resizeDrag.pointerId) return;
    if (event.preventDefault) event.preventDefault();
    resizeQueued = {
      edge: resizeDrag.edge,
      screenX: Number.isFinite(Number(event.screenX)) ? Number(event.screenX) : 0,
      screenY: Number.isFinite(Number(event.screenY)) ? Number(event.screenY) : 0,
    };
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (!resizeDrag || !resizeQueued) return;
      const queued = resizeQueued;
      resizeQueued = null;
      sendResize('move', queued.edge, queued.screenX, queued.screenY);
    });
  }

  function finishResize(event, cancelled) {
    if (!resizeDrag) return;
    if (event && event.pointerId !== undefined && resizeDrag.pointerId !== undefined && event.pointerId !== resizeDrag.pointerId) return;
    const drag = resizeDrag;
    resizeDrag = null;
    resizeQueued = null;
    if (resizeFrame) {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
    }
    if (stage) stage.classList.remove('is-resizing');
    document.documentElement.style.cursor = '';
    try {
      drag.target.releasePointerCapture(drag.pointerId);
    } catch {
      // 指针捕获可能已自动释放
    }
    const sx = event && Number.isFinite(Number(event.screenX)) ? Number(event.screenX) : drag.screenX;
    const sy = event && Number.isFinite(Number(event.screenY)) ? Number(event.screenY) : drag.screenY;
    sendResize(cancelled ? 'cancel' : 'end', drag.edge, sx, sy);
    sendInteraction(false);
  }

  function resetPlaybackSizeFromUI(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (view.playlistOpen || resizeDrag) return;
    sendResize('reset', '', 0, 0);
    sendInteraction(false);
  }

  if (resizeHandles) {
    resizeHandles.addEventListener('pointerdown', beginResize);
    window.addEventListener('pointermove', onResizePointerMove, { passive: false });
    window.addEventListener('pointerup', (event) => finishResize(event, false));
    window.addEventListener('pointercancel', (event) => finishResize(event, true));
  }
  if (resizeGrip) {
    resizeGrip.addEventListener('dblclick', resetPlaybackSizeFromUI);
    resizeGrip.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      resetPlaybackSizeFromUI(event);
    });
  }
  if (api && typeof api.contextMenu === 'function') {
    window.addEventListener('contextmenu', (event) => {
      const target = event.target;
      if (target && target.closest && target.closest('input, textarea')) return;
      event.preventDefault();
      try {
        api.contextMenu();
      } catch {
        // 桥不可用时忽略
      }
    });
  }

  if (pill) {
    pill.addEventListener('click', (event) => {
      const button = event.target && event.target.closest ? event.target.closest('button[data-action]') : null;
      if (!button || button.disabled) return;
      const action = String(button.dataset.action || '');
      if (!action) return;
      if (action === 'toggle') {
        sendAction('toggle');
        // 乐观切换图标，下一次播放快照到达后会校正为宿主真实状态。
        view.playing = !view.playing;
        view.playbackState = view.playing ? 'playing' : 'paused';
        applyPlayingVisual();
        return;
      }
      if (action === 'like') {
        view.pendingLike = !(view.pendingLike !== null ? view.pendingLike : view.liked);
        view.pendingLikeAt = Date.now();
        updateLikeButton();
        sendAction('like');
        return;
      }
      if (action === 'always-visible') {
        const next = !view.alwaysVisible;
        view.alwaysVisible = next;
        updateAlwaysVisibleButton();
        pulse(alwaysVisibleBtn, 'is-pulse', 320);
        announce(next ? '已开启常显，迷你播放器将保持显示' : '已关闭常显，迷你播放器将在鼠标移开后自动隐藏');
        sendAction('always-visible', { enabled: next });
        return;
      }
      if (action === 'playlist') {
        if (view.playlistOpen) {
          view.playlistTriggeredByKeyboard = false;
          sendAction('playlist-close', { reason: 'toggle' });
          return;
        }
        view.playlistTriggeredByKeyboard = event.detail === 0;
        sendAction('playlist');
        return;
      }
      if (action === 'focus') {
        if (event.detail >= 2) {
          if (coverClickTimer) {
            clearTimeout(coverClickTimer);
            coverClickTimer = null;
          }
          triggerCoverReaction();
          return;
        }
        if (event.detail === 0) {
          sendAction('focus');
          pulse(coverBtn, 'is-pulse', 360);
          return;
        }
        // 区分单击（打开 Folia）与双击（让桌宠回应），避免双击第一下就把宿主窗口抢走。
        if (coverClickTimer) clearTimeout(coverClickTimer);
        coverClickTimer = window.setTimeout(() => {
          coverClickTimer = null;
          sendAction('focus');
          pulse(coverBtn, 'is-pulse', 360);
        }, COVER_SINGLE_CLICK_DELAY);
        return;
      }
      sendAction(action);
      if (action === 'shuffle') pulse(shuffleBtn, 'is-pulse', 360);
      if (action === 'loop-next') pulse(loopBtn, 'is-pulse', 360);
    });

    pill.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      sendInteraction(true);
    });
  }

  if (timeLabel) {
    timeLabel.addEventListener('click', () => {
      cycleTimeMode();
    });
    timeLabel.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      cycleTimeMode();
    });
  }

  if (playlistPanel) {
    playlistPanel.addEventListener('click', (event) => {
      const panelAction = event.target && event.target.closest ? event.target.closest('button[data-panel-action]') : null;
      if (panelAction && !panelAction.disabled) {
        sendAction('playlist-refresh');
        return;
      }
      const item = event.target && event.target.closest ? event.target.closest('button.playlist-item[data-playlist-id]') : null;
      if (!item || item.disabled) return;
      const playlistId = String(item.dataset.playlistId || '');
      if (/^\d{1,20}$/.test(playlistId)) sendAction('playlist-add', { playlistId });
    });
    playlistPanel.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      sendInteraction(true);
    });
  }

  if (playlistSearch) {
    playlistSearch.addEventListener('input', () => {
      view.playlistQuery = String(playlistSearch.value || '');
      renderPlaylistPanel();
    });
  }

  if (slider) {
    slider.addEventListener('input', () => {
      if (slider.disabled) return;
      view.seeking = true;
      view.pendingSeek = null;
      renderProgress();
    });
    slider.addEventListener('change', commitSeek);
    slider.addEventListener('wheel', handleSliderWheel, { passive: false });
  }

  window.addEventListener('pointerup', () => sendInteraction(false));
  window.addEventListener('pointercancel', () => sendInteraction(false));
  window.addEventListener('blur', () => {
    if (resizeDrag) finishResize(null, true);
    if (coverClickTimer) {
      clearTimeout(coverClickTimer);
      coverClickTimer = null;
    }
    sendInteraction(false);
    if (view.playlistOpen) sendAction('playlist-close', { reason: 'blur' });
  });
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !view.playlistOpen) return;
    event.preventDefault();
    sendAction('playlist-close', { reason: 'escape' });
    view.playlistPendingKeyboardFocus = false;
    if (playlistBtn) {
      try {
        playlistBtn.focus();
      } catch {
        // 忽略焦点恢复失败
      }
    }
  });

  if (api && typeof api.onState === 'function') api.onState(updateState);
  if (api && typeof api.onCover === 'function') api.onCover(updateCover);
  if (api && typeof api.onVisibility === 'function') api.onVisibility(updateVisibility);
  if (api && typeof api.onFeedback === 'function') api.onFeedback(handleFeedback);
  if (api && typeof api.onPlaylistPanel === 'function') api.onPlaylistPanel(updatePlaylistPanel);
  if (api && typeof api.onBeat === 'function') api.onBeat(updateBeat);

  window.addEventListener('resize', scheduleBeatBarDensity);
  if (typeof ResizeObserver === 'function' && beatBars) {
    const beatDensityObserver = new ResizeObserver(() => scheduleBeatBarDensity());
    beatDensityObserver.observe(beatBars);
  }
  scheduleBeatBarDensity();

  window.__playbackControlsDebug = () => ({
    visible: stage.classList.contains('is-visible'),
    playing: view.playing,
    state: stage.dataset.state || 'stopped',
    song: view.song,
    artist: view.artist,
    title: titleEl ? titleEl.textContent : '',
    position: view.position,
    duration: view.duration,
    sliderValue: slider ? Number(slider.value) : 0,
    sliderDisabled: slider ? Boolean(slider.disabled) : true,
    timeLabel: timeLabel ? timeLabel.textContent : '',
    timeMode: view.timeMode,
    lyric: view.lyric,
    lyricBubble: view.lyricBubble,
    inlineLyric: inlineLyricText(),
    mood: view.mood ? { id: view.mood.id, label: view.mood.label, bpm: view.mood.bpm || 0 } : null,
    moodChipHidden: Boolean(moodChip && moodChip.hidden),
    style: view.style,
    coverState: coverBtn && coverBtn.dataset.coverState ? coverBtn.dataset.coverState : 'fallback',
    hasCover: Boolean(coverBtn && coverBtn.classList.contains('has-cover')),
    coverRev: view.coverRev,
    coverCacheKey: view.coverCacheKey,
    coverColor: view.coverColor,
    coverAccent: Boolean(stage.classList.contains('has-cover-accent')),
    beat: { ...view.beat },
    beatBarsActive: Boolean(beatBars && beatBars.classList.contains('is-active')),
    beatBarCount: beatBarEls.length,
    beatBandHeight: beatBars ? Number(beatBars.getBoundingClientRect().height.toFixed(1)) : 0,
    beatBandWidth: beatBars ? Number(beatBars.getBoundingClientRect().width.toFixed(1)) : 0,
    beatPhase: Number(view.beatPhase.toFixed(3)),
    beatBarScales: beatBarEls.map((el) => el.style.getPropertyValue('--bar-scale')),
    resizeActive: Boolean(resizeDrag),
    resizeHandlesVisible: Boolean(resizeHandles && getComputedStyle(resizeHandles).display !== 'none'),
    loopMode: view.loopMode,
    loopLabel: LOOP_MODE_LABELS[view.loopMode] || LOOP_MODE_LABELS.off,
    loopAriaLabel: loopBtn ? loopBtn.getAttribute('aria-label') || '' : '',
    loopTitle: loopBtn ? loopBtn.title : '',
    wheelTipShown: view.wheelTipShown,
    coverTitleAttr: Boolean(coverBtn && coverBtn.hasAttribute('title')),
    timeTitleAttr: Boolean(timeLabel && timeLabel.hasAttribute('title')),
    lastReaction: COVER_REACTIONS[(view.reactionIndex + COVER_REACTIONS.length - 1) % COVER_REACTIONS.length] || null,
    toast: toastEl
      ? {
          visible: !toastEl.hidden && toastEl.classList.contains('is-show'),
          text: toastTextEl ? toastTextEl.textContent : '',
          tone: toastEl.dataset.tone || '',
        }
      : null,
    coverBytes: view.coverUrl.length,
    liked: view.pendingLike !== null ? view.pendingLike : view.liked,
    canLike: view.canLike,
    likeReady: view.likeReady,
    alwaysVisible: view.alwaysVisible,
    alwaysVisiblePressed: alwaysVisibleBtn ? alwaysVisibleBtn.getAttribute('aria-pressed') || '' : '',
    alwaysVisibleTitle: alwaysVisibleBtn ? alwaysVisibleBtn.title : '',
    toggleLabel: toggleBtn ? toggleBtn.getAttribute('aria-label') : '',
    buttons: pill ? Array.from(pill.querySelectorAll('button[data-action]')).map((b) => b.dataset.action) : [],
    canPlaylist: view.canPlaylist,
    playlistLabel: view.playlistLabel,
    playlistOpen: view.playlistOpen,
    playlist: {
      placement: view.playlist.placement,
      status: view.playlist.status,
      loading: view.playlist.loading,
      count: view.playlist.playlists.length,
      items: view.playlist.playlists.map((item) => item.name),
      addingId: view.playlist.addingId,
      addError: view.playlist.addError,
      error: view.playlist.error,
      searchVisible: Boolean(playlistSearchWrap && !playlistSearchWrap.hidden),
      panelHidden: Boolean(playlistPanel && playlistPanel.hidden),
      panelRect: playlistPanel ? (() => {
        const rect = playlistPanel.getBoundingClientRect();
        return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
      })() : null,
      pillRect: pill ? (() => {
        const rect = pill.getBoundingClientRect();
        return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
      })() : null,
    },
  });
})();