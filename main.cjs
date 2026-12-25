'use strict';

// 桌面宠物 · Folia 模组主进程入口（v0.9.10）
// 负责：透明置顶窗口、鼠标穿透、拖动与位置保存、右键菜单、桌宠设置中心窗口（设置 + 形象管理）、自定义形象导入、小核/噜噜 3D 开关与视线跟随、播放快照轮询、成长存档、节拍律动状态、M6 噜噜互动与桌面定节拍散步、0.9.3 迷你播放控制条与歌曲氛围联动、0.9.4 迷你播放器歌曲封面与三档外观样式、0.9.7 迷你播放器收藏到歌单、0.9.8 桌面散步固定动停节拍与播放/暂停触发、0.9.9 歌单能力自动重探与音源未就绪提示、0.9.10 歌单收藏结果本地 toast 提示、RPC 与设置持久化。
// 历史里程碑：M3 成长档案（喝水 / 久坐提醒已于 v0.9.5 移除）、M4 节拍律动、M5 原创 Q 版 3D 小核。

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, ipcMain, screen, dialog, shell } = require('electron');
const {
  SKIN_IDS,
  DEFAULT_CONFIG,
  SIZE_PRESETS,
  LYRIC_FONT_SIZE_MIN,
  LYRIC_FONT_SIZE_MAX,
  LYRIC_FONT_SIZE_DEFAULT,
  MOOD_INTENSITY_MIN,
  MOOD_INTENSITY_MAX,
  MOOD_INTENSITY_DEFAULT,
  normalizeLyricDisplay,
  normalizeLyricColor,
  normalizePetNickname,
  normalizeDoubleClickAction,
  normalizePlaybackControlsMode,
  normalizePlaybackControlsPosition,
  normalizePlaybackControlsStyle,
  clampSize,
  clampSetting,
  sanitizeConfig,
  loadConfig,
  saveConfig,
} = require('./lib/config.cjs');
const skinsLib = require('./lib/skins.cjs');
const { summarizeSnapshot, visualState } = require('./lib/state.cjs');
const growthLib = require('./lib/growth.cjs');
const beatLib = require('./lib/beat.cjs');
const outfitsLib = require('./pet3d/outfits.js');
const weatherLib = require('./lib/weather.cjs');
const playbackControlsLib = require('./lib/playback-controls.cjs');
const coverLib = require('./lib/cover-art.cjs');
const listeningLib = require('./lib/listening-stats.cjs');
const moodLib = require('./lib/mood.cjs');
const playlistsLib = require('./lib/playlists.cjs');
const roamLib = require('./lib/roam.cjs');

const MOD_VERSION = '0.9.10';
const STAGE = 'm7';
const POLL_MS = 150;
const GROWTH_ROLLOVER_MS = 60000;
const GAZE_MS = 100;
const WINDOW_TITLE = '桌面宠物';
const MANAGER_TITLE = '桌宠设置中心';
const LOG_FILE = 'desktop-pet.log';
const LOG_MAX_BYTES = 1024 * 1024;
const PET_RELOAD_WINDOW_MS = 60000;
const PET_RELOAD_MAX = 2;
const AUX_RELOAD_WINDOW_MS = 60000;
const AUX_RELOAD_MAX = 2;
const BUBBLE_OVERLAY_GAP = 2; // 文字区与桌宠窗口边缘的视觉间距（尾巴通道会向角色侧叠入）
const BUBBLE_OVERLAY_TAIL = 24; // 面向桌宠的引导点通道宽度（圆点内缩 2px，避免最外侧被窗口裁切）
const BUBBLE_OVERLAY_ANCHOR_Y = 0.42; // 对齐角色耳朵 / 脸中部的纵向锚点
const BUBBLE_OVERLAY_LINE_HEIGHT = 1.32;
const BUBBLE_OVERLAY_MAX_LINES = 2;
const BUBBLE_OVERLAY_BEAT_MS = 40;
const BUBBLE_OVERLAY_BUBBLE_PAD_X = 20; // 气泡样式左右留白（含圆角与阴影）
const BUBBLE_OVERLAY_BUBBLE_PAD_Y = 8;
const PLAYBACK_CONTROLS_GAP = playbackControlsLib.GAP;
const PLAYBACK_CONTROLS_HOVER_OUTSIDE_MS = 1500; // 鼠标离开桌宠 / 控制条后停留多久再淡出
const PLAYBACK_CONTROLS_PEEK_MS = 3200; // 播放开始或切歌时自动短暂露出控制条
const PLAYBACK_CONTROLS_POLL_MS = 80;
const PLAYBACK_CONTROLS_HIDE_FADE_MS = 160;
const LISTENING_PERSIST_MS = 12000;
const LISTENING_EXPORT_MAX_BASE64 = 12 * 1024 * 1024;
const PLAYBACK_ACTIONS = ['previous', 'next', 'toggle', 'play', 'pause', 'shuffle', 'seek', 'like'];
const PLAYBACK_CONTROLS_UI_MIN_MS = 150;
const PLAYBACK_DETAIL_COOLDOWN_MS = 1200;

module.exports = function activate(api) {
  let disposed = false;
  let isQuitting = false;
  let win = null;
  let managerWin = null;
  let bubbleWin = null;
  let bubbleOverlayReady = false;
  let bubbleOverlaySentKey = '';
  let bubbleOverlayState = { visible: false, text: '', kind: 'lyric' };
  let bubbleOverlayTimer = null;
  let bubbleOverlayBeatTimer = null;
  let bubbleOverlayBeatSent = '';
  let playbackControlsWin = null;
  let playbackControlsReady = false;
  let playbackControlsVisible = false;
  let playbackControlsPollTimer = null;
  let playbackControlsLayoutTimer = null;
  let playbackControlsHideTimer = null;
  let playbackControlsPeekUntil = 0;
  let playbackControlsHideAt = 0;
  let playbackControlsLastPlaying = false;
  let playbackControlsLastSongKey = '';
  let playbackControlsLastUiKey = '';
  let playbackControlsLastLayoutKey = '';
  let playbackControlsLastUiSentAt = 0;
  let playbackControlsLastUiPosition = 0;
  let playbackControlsCoverLastSentRev = -1;
  let playbackControlsInteracting = false;
  let playbackDetails = {
    songKey: '',
    queried: false,
    likeReady: false,
    liked: false,
    canLike: false,
    updatedAt: 0,
  };
  let playbackDetailSeq = 0;
  let playbackDetailRequestedAt = 0;
  let playbackLikeSeq = 0;
  let pendingLikeRequestId = '';
  let playbackLikeVerifyTimer = null;
  let playlistCapability = { checked: false, available: true, reason: '' };
  let playlistCache = null;
  let playlistPanel = createPlaylistPanelState();
  let playlistRequestSeq = 0;
  let playlistListPendingId = 0;
  let playlistListTimer = null;
  let playlistAddSeq = 0;
  let playlistAddPendingId = 0;
  let playlistAddTimer = null;
  let coverArtService = null;
  let playbackControlsCover = {
    songKey: '',
    cacheKey: '',
    dataUrl: '',
    rev: 0,
    pendingCacheKey: '',
    failedCacheKey: '',
    failedAt: 0,
  };
  let playbackCoverSeq = 0;
  const PLAYBACK_COVER_RETRY_MS = 60000;
  let lastKnownSnapshot = summarizeSnapshot(null);
  let activeMenu = null;
  let dataDir = '';
  let config = { ...DEFAULT_CONFIG };
  let growth = growthLib.defaultGrowth();
  let listeningTracker = null;
  let listeningDirty = false;
  let listeningLastPersistAt = 0;
  let listeningLastStateKey = '';
  const beatEngine = new beatLib.BeatEngine();
  const moodEngine = new moodLib.MoodEngine();
  let growthTimer = null;
  let lastClickProgressAt = 0;
  let customSkinCache = [];
  let skinsRevision = 1;
  let pollTimer = null;
  let gazeTimer = null;
  let lastGazeKey = '';
  let gazeWarned = false;
  let savePositionTimer = null;
  let lastSentKey = '';
  let clientReady = false;
  let rpcReady = false;
  let dragState = null;
  let lastSnapshotWarning = '';
  let roamState = null;
  let roamMoveTimer = null;
  let roamCheckTimer = null;
  let roamNextAt = Date.now() + roamLib.ROAM.INITIAL_DELAY_MS;
  let roamDirection = 1;
  let roamCompletedWalks = 0;
  let roamBlocked = false;
  let menuOpen = false;
  let restMode = false;
  let restMoveTimer = null;
  let petReloadTimer = null;
  let petCrashReloadTimes = [];
  let weatherService = null;
  let weatherSnapshot = null;
  let weatherTimer = null;
  let weatherLastAppliedKind = '';
  const auxWindowReloadState = {
    manager: { label: 'manager', timer: null, times: [] },
    controls: { label: 'playback controls', timer: null, times: [] },
    bubble: { label: 'lyric overlay', timer: null, times: [] },
  };

  function fileLog(message) {
    if (!dataDir) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const file = path.join(dataDir, LOG_FILE);
      // 单文件超过 1MB 时轮转为 .1（只保留一份旧日志），避免长期运行无限增长。
      try {
        const stat = fs.statSync(file);
        if (stat.size >= LOG_MAX_BYTES) {
          const backup = `${file}.1`;
          try {
            if (fs.existsSync(backup)) fs.rmSync(backup, { force: true });
            fs.renameSync(file, backup);
          } catch {
            // 轮转失败时继续追加到当前文件
          }
        }
      } catch {
        // 日志文件尚不存在
      }
      fs.appendFileSync(
        file,
        `[${new Date().toISOString()}] ${message}\n`,
        'utf8',
      );
    } catch {
      // 诊断日志失败不能影响桌宠本身
    }
  }

  function safeListCustomSkins() {
    if (!dataDir) return [];
    try {
      return skinsLib.listCustomSkins(dataDir);
    } catch (error) {
      api.log.warn('读取自定义形象目录失败', error);
      return [];
    }
  }

  function reloadSkins(bump = true) {
    customSkinCache = safeListCustomSkins();
    if (bump) skinsRevision += 1;
    return customSkinCache;
  }

  function getValidSkinIds() {
    return [...SKIN_IDS, ...customSkinCache.map((skin) => skin.id)];
  }

  function isValidSkin(skin) {
    return typeof skin === 'string' && getValidSkinIds().includes(skin);
  }

  function skinLabel(skin) {
    if (skinsLib.isBuiltinSkin(skin)) return skinsLib.builtinName(skin);
    const found = customSkinCache.find((item) => item.id === skin);
    return found ? found.name : '自定义形象';
  }

  function nextSkinId(current = config.skin) {
    const ids = getValidSkinIds();
    if (!ids.length) return DEFAULT_CONFIG.skin;
    const index = ids.indexOf(current);
    return ids[(index + 1 + ids.length) % ids.length] || ids[0];
  }

  function nextSizePreset(current) {
    const presets = [...SIZE_PRESETS];
    const exact = presets.indexOf(current);
    if (exact >= 0) return presets[(exact + 1) % presets.length];
    return presets.find((size) => size > current) || presets[0];
  }

  try {
    dataDir = api.storage.paths.data;
    reloadSkins(false);
    config = loadConfig(dataDir, getValidSkinIds());
    const loadedAt = Date.now();
    growth = growthLib.loadGrowth(dataDir, loadedAt);
    growth = growthLib.touchDay(growth, loadedAt);
    // 首次启动或跨日时都要落盘，保证陪伴天数在次日启动能接着累计。
    try {
      growth = growthLib.saveGrowth(dataDir, growth, loadedAt);
    } catch (error) {
      api.log.warn('保存成长初始存档失败', error);
    }
    listeningTracker = new listeningLib.ListeningTracker({
      stats: listeningLib.loadListeningStats(dataDir, loadedAt),
      now: loadedAt,
    });
    listeningDirty = false;
    listeningLastPersistAt = loadedAt;
    listeningLastStateKey = 'stopped|';
  } catch (error) {
    api.log.error('读取配置目录失败', error);
    dataDir = '';
    customSkinCache = [];
    config = { ...DEFAULT_CONFIG };
    growth = growthLib.defaultGrowth();
    listeningTracker = new listeningLib.ListeningTracker({ now: Date.now() });
    listeningDirty = false;
    listeningLastPersistAt = 0;
    listeningLastStateKey = 'stopped|';
  }
  try {
    coverArtService = new coverLib.CoverArtService({
      cacheDir: dataDir ? path.join(dataDir, coverLib.CACHE_DIR_NAME) : '',
      log: (message) => fileLog(`cover ${message}`),
    });
  } catch (error) {
    coverArtService = null;
    api.log.warn('初始化歌曲封面缓存失败', error);
  }
  fileLog(
    `activate version=${MOD_VERSION} stage=${STAGE} dataDir=${dataDir} customSkins=${customSkinCache.length} lyricFont=${config.lyricFontSize} lyricDisplay=${config.lyricDisplay} lyricColor=${config.lyricColor} lulu3d=${config.lulu3d} xiaohe3d=${config.xiaohe3d} autonomy=${config.autonomousBehavior}/${config.autonomousBubble} roam=${config.desktopRoam} beat=${config.beatReactive}/${config.beatIntensity} outfit=${config.luluOutfit} autoOutfit=${config.luluAutoOutfit}/${config.luluOutfitIntervalMin} weatherLink=${config.weatherLink} nickname=${config.petNickname || '-'} dblClick=${config.doubleClickAction} controls=${config.playbackControls}/${config.playbackControlsMode}/${config.playbackControlsPosition}/${config.playbackControlsStyle} mood=${config.moodLink}/${config.moodIntensity}`,
  );

  // Folia 退出时会关闭所有窗口：必须在 before-quit 标记，避免把"隐藏桌宠"误写进配置。
  const onBeforeQuit = () => {
    isQuitting = true;
    flushListening();
    fileLog('app before-quit');
  };
  try {
    app.on('before-quit', onBeforeQuit);
  } catch {
    // 忽略
  }

  // ---------- 窗口几何与多屏保护 ----------

  function displayWorkAreaFor(bounds) {
    const displays = screen.getAllDisplays();
    if (!displays.length) return { x: 0, y: 0, width: 1280, height: 720 };
    if (!bounds) return screen.getPrimaryDisplay().workArea;

    let best = null;
    let bestArea = 0;
    for (const display of displays) {
      const area = display.workArea;
      const overlapWidth = Math.max(
        0,
        Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x),
      );
      const overlapHeight = Math.max(
        0,
        Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y),
      );
      const overlap = overlapWidth * overlapHeight;
      if (overlap > bestArea) {
        bestArea = overlap;
        best = area;
      }
    }
    return best || screen.getPrimaryDisplay().workArea;
  }

  function clampToDisplay(bounds) {
    // 桌宠窗口尺寸只由配置决定，禁止从当前窗口 bounds 反推，避免拖动/移动时把临时尺寸写回而越拖越大。
    const width = clampSize(config.size);
    const height = width;
    const area = displayWorkAreaFor({ x: bounds.x, y: bounds.y, width, height });
    const x = Math.min(Math.max(Math.round(bounds.x), area.x), area.x + Math.max(0, area.width - width));
    const y = Math.min(Math.max(Math.round(bounds.y), area.y), area.y + Math.max(0, area.height - height));
    return { x, y, width, height };
  }

  function defaultBounds() {
    const area = screen.getPrimaryDisplay().workArea;
    const size = clampSize(config.size);
    return clampToDisplay({
      x: area.x + area.width - size - 24,
      y: area.y + area.height - size - 24,
      width: size,
      height: size,
    });
  }

  function initialBounds() {
    const size = clampSize(config.size);
    if (config.position) {
      return clampToDisplay({ x: config.position.x, y: config.position.y, width: size, height: size });
    }
    return defaultBounds();
  }

  // ---------- 状态与广播 ----------

  function readSnapshot() {
    try {
      const raw = api.runtime.getPlaybackSnapshot();
      const summary = summarizeSnapshot(raw);
      lastSnapshotWarning = '';
      return summary;
    } catch (error) {
      const message = String((error && error.message) || error);
      if (message !== lastSnapshotWarning) {
        lastSnapshotWarning = message;
        api.log.warn('读取播放快照失败', error);
        fileLog(`snapshot error ${message}`);
      }
      return summarizeSnapshot(null);
    }
  }

  function buildState(summary) {
    const snapshot = summary || readSnapshot();
    lastKnownSnapshot = snapshot;
    const now = Date.now();
    const bounds = win && !win.isDestroyed() ? win.getBounds() : null;
    let displayId = null;
    if (bounds) {
      try {
        displayId = screen.getDisplayMatching(bounds).id;
      } catch {
        displayId = null;
      }
    }
    const beatSnapshot = beatEngine.snapshot(now);
    // 歌曲氛围联动：即使关闭节拍律动，也复用同一份播放音频采样来判断氛围（只分析 Folia 播放音频）。
    const mood = moodEngine.evaluate(
      snapshot,
      {
        active: Boolean(beatSnapshot.active),
        level: Number(beatSnapshot.level) || 0,
        bass: Number(beatSnapshot.bass) || 0,
        bpm: Number(beatSnapshot.bpm) || 0,
      },
      {
        now,
        enabled: config.moodLink && !restMode,
        intensity: config.moodIntensity,
      },
    );
    return {
      mod: 'desktop-pet',
      version: MOD_VERSION,
      stage: STAGE,
      config: { ...config },
      bounds,
      visible: Boolean(win && !win.isDestroyed() && win.isVisible()),
      locked: config.locked,
      alwaysOnTop: config.alwaysOnTop,
      size: config.size,
      skin: config.skin,
      skinLabel: skinLabel(config.skin),
      skinsRevision,
      customSkinCount: customSkinCache.length,
      snapshot,
      visualState: visualState(snapshot),
      growth: growthLib.growthSummary(growth, now),
      beat: config.beatReactive ? beatSnapshot : beatLib.emptySnapshot(),
      mood,
      weather: buildWeatherState(now),
      roam: roamSnapshot(),
      rest: restMode,
      clientReady,
      rpcReady,
      displayId,
    };
  }

  function sendToPet(channel, payload) {
    if (!win || win.isDestroyed()) return;
    if (win.webContents.isLoading()) return;
    try {
      win.webContents.send(channel, payload);
    } catch (error) {
      api.log.warn('发送桌宠消息失败', error);
    }
  }

  function broadcastState(force = false) {
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return;
    const state = buildState();
    const key = JSON.stringify({
      config: state.config,
      bounds: state.bounds,
      visible: state.visible,
      locked: state.locked,
      alwaysOnTop: state.alwaysOnTop,
      size: state.size,
      skin: state.skin,
      skinLabel: state.skinLabel,
      skinsRevision: state.skinsRevision,
      snapshot: state.snapshot,
      visualState: state.visualState,
      growth: {
        level: state.growth.level,
        exp: state.growth.exp,
        companionDays: state.growth.companionDays,
        interactions: state.growth.interactions,
      },
      beat: {
        active: state.beat.active,
        level: state.beat.level,
        pulse: state.beat.pulse,
        beats: state.beat.beats,
        side: state.beat.side,
        beatAt: state.beat.beatAt,
      },
      mood: {
        active: state.mood.active,
        enabled: state.mood.enabled,
        id: state.mood.id,
        intensity: state.mood.intensity,
        confidence: state.mood.confidence,
        bpm: state.mood.bpm,
        source: state.mood.source,
      },
      roam: { active: state.roam.active, direction: state.roam.direction, mode: state.roam.mode },
      rest: state.rest,
      weather: {
        ok: state.weather.ok,
        link: state.weather.link,
        kind: state.weather.kind || '',
        label: state.weather.label || '',
        city: state.weather.city || '',
        temperature: state.weather.temperature,
        updatedAt: state.weather.updatedAt || 0,
        appliedKind: state.weather.appliedKind || '',
      },
      clientReady: state.clientReady,
      rpcReady: state.rpcReady,
    });
    if (!force && key === lastSentKey) return;
    lastSentKey = key;
    sendToPet('desktop-pet:state', state);
    updatePlaybackControlsUI(state.snapshot);
  }

  function persistConfig() {
    if (!dataDir) return;
    try {
      config = saveConfig(dataDir, config, getValidSkinIds());
    } catch (error) {
      api.log.warn('保存桌宠配置失败', error);
      fileLog(`save config failed ${String((error && error.message) || error)}`);
    }
  }

  function persistGrowth() {
    if (!dataDir) return;
    try {
      growth = growthLib.saveGrowth(dataDir, growth);
    } catch (error) {
      api.log.warn('保存成长存档失败', error);
      fileLog(`save growth failed ${String((error && error.message) || error)}`);
    }
  }

  function flushListening(now = Date.now()) {
    if (!dataDir || !listeningTracker || !listeningDirty) return;
    try {
      listeningLib.saveListeningStats(dataDir, listeningTracker.stats, now);
      listeningDirty = false;
      listeningLastPersistAt = now;
    } catch (error) {
      api.log.warn('保存听歌统计失败', error);
      fileLog(`save listening failed ${String((error && error.message) || error)}`);
    }
  }

  function observeListening(now = Date.now()) {
    if (!listeningTracker) return;
    const beforeState = listeningTracker.lastState;
    const beforeSong = listeningTracker.lastSongKey;
    const beforeCounts = `${listeningTracker.stats.lifetimePlays}|${listeningTracker.stats.lifetimePauses}|${listeningTracker.stats.lifetimeSkips}`;
    const result = listeningTracker.observe(lastKnownSnapshot, now);
    if (!result.changed) return;
    listeningDirty = true;
    const stateKey = `${listeningTracker.lastState}|${listeningTracker.lastSongKey}`;
    const stateChanged =
      beforeState !== listeningTracker.lastState ||
      beforeSong !== listeningTracker.lastSongKey ||
      stateKey !== listeningLastStateKey;
    const afterCounts = `${listeningTracker.stats.lifetimePlays}|${listeningTracker.stats.lifetimePauses}|${listeningTracker.stats.lifetimeSkips}`;
    const countsChanged = beforeCounts !== afterCounts;
    listeningLastStateKey = stateKey;
    if (stateChanged || countsChanged || now - listeningLastPersistAt >= LISTENING_PERSIST_MS) {
      flushListening(now);
    }
  }

  function managerListeningReport(options = {}) {
    const report = listeningLib.buildListeningReport(
      listeningTracker ? listeningTracker.stats : null,
      { now: Date.now(), weekOffset: options.weekOffset },
    );
    return {
      ...report,
      companionDays: growth && Number.isFinite(Number(growth.companionDays))
        ? Number(growth.companionDays)
        : 0,
    };
  }

  function recordGrowth(kind, now = Date.now()) {
    const next = growthLib.recordEvent(growth, kind, now);
    if (next === growth) return false;
    growth = next;
    persistGrowth();
    return true;
  }

  // ---------- M6：噜噜 3D 小互动 + 桌面定节拍散步（v0.9.8） ----------

  function roamSnapshot() {
    if (!roamState) {
      return { active: false, direction: 0, mode: 'walk', durationMs: 0, startedAt: 0, distance: 0, speed: 0 };
    }
    return {
      active: true,
      direction: roamState.direction,
      mode: roamState.mode || 'walk',
      durationMs: roamState.duration,
      startedAt: roamState.startAt,
      distance: Math.abs(roamState.targetX - roamState.startX),
      speed: roamState.speed,
    };
  }

  function cancelRoam(reason = 'stop') {
    if (!roamState) return;
    const finished = roamState;
    roamState = null;
    if (roamMoveTimer) {
      clearInterval(roamMoveTimer);
      roamMoveTimer = null;
    }
    if (win && !win.isDestroyed()) {
      const bounds = win.getBounds();
      config.position = { x: bounds.x, y: bounds.y };
      persistConfig();
    }
    roamBlocked = true;
    fileLog(`roam end reason=${reason} x=${config.position ? config.position.x : '?'}`);
    broadcast(true);
  }

  function canRoam() {
    if (disposed || !config.desktopRoam || config.locked || !config.visible) return false;
    if (!win || win.isDestroyed() || !win.isVisible()) return false;
    if (roamState || dragState || restMode || menuOpen || (managerWin && !managerWin.isDestroyed())) return false;
    // 听歌、暂停、未播放都按同一固定节拍散步，不再等待空闲。
    return true;
  }

  function startRoam(options = {}) {
    const now = Date.now();
    if (!options.force && !canRoam()) return false;
    if (!win || win.isDestroyed()) return false;
    const bounds = win.getBounds();
    const size = clampSize(config.size);
    const area = displayWorkAreaFor(bounds);
    const mode = roamLib.modeForMove(roamCompletedWalks);
    const plan = roamLib.planRoam({
      boundsX: bounds.x,
      size,
      workArea: area,
      direction: roamDirection,
      mode,
    });
    if (!plan) return false;

    roamDirection = plan.nextDirection;
    const distance = Math.abs(plan.targetX - plan.startX);
    const speed = plan.durationMs > 0 ? distance / (plan.durationMs / 1000) : 0;
    roamState = {
      direction: plan.direction,
      mode: plan.mode || 'walk',
      startX: plan.startX,
      targetX: plan.targetX,
      startY: bounds.y,
      startAt: now,
      duration: plan.durationMs,
      distance,
      speed,
      size,
    };
    fileLog(
      `roam start ${plan.startX} -> ${plan.targetX} duration=${plan.durationMs} mode=${plan.mode || 'walk'} direction=${plan.direction} speed=${speed.toFixed(1)}`,
    );
    broadcast(true);
    if (roamMoveTimer) clearInterval(roamMoveTimer);
    roamMoveTimer = setInterval(() => {
      if (disposed || !roamState) return;
      if (
        !win ||
        win.isDestroyed() ||
        !config.desktopRoam ||
        config.locked ||
        !config.visible ||
        dragState ||
        restMode ||
        menuOpen ||
        (managerWin && !managerWin.isDestroyed())
      ) {
        cancelRoam('interrupted');
        return;
      }
      if (clampSize(config.size) !== roamState.size) {
        cancelRoam('resize');
        return;
      }
      const elapsed = Date.now() - roamState.startAt;
      const p = Math.max(0, Math.min(1, elapsed / roamState.duration));
      // 匀速平移：走路 45px/s × 2s ≈ 90px；小跑 80px/s × 1.5s ≈ 120px。
      const x = Math.round(roamState.startX + (roamState.targetX - roamState.startX) * p);
      win.setBounds({ x, y: roamState.startY, width: roamState.size, height: roamState.size });
      scheduleBubbleOverlayUpdate();
      if (p >= 1) {
        const finished = roamState;
        roamState = null;
        if (roamMoveTimer) {
          clearInterval(roamMoveTimer);
          roamMoveTimer = null;
        }
        config.position = { x: finished.targetX, y: finished.startY };
        persistConfig();
        // 只有完整走完（含小跑）才推进固定序列；被拖动 / 菜单打断时保留当前模式，下次重试。
        if (finished.mode === 'jog') roamCompletedWalks = 0;
        else roamCompletedWalks = (roamCompletedWalks + 1) % roamLib.ROAM.JOG_EVERY;
        const nextMode = roamLib.modeForMove(roamCompletedWalks);
        roamNextAt = Date.now() + roamLib.ROAM.REST_DURATION_MS;
        fileLog(`roam end x=${finished.targetX} mode=${finished.mode} next=${nextMode}`);
        broadcast(true);
      }
    }, 16);
    return true;
  }

  function maybeAutoRoam() {
    if (disposed || !config.desktopRoam) return;
    if (roamState) return;
    const now = Date.now();
    if (!canRoam()) {
      roamBlocked = true;
      return;
    }
    if (roamBlocked) {
      roamBlocked = false;
      roamNextAt = Math.max(roamNextAt, now + roamLib.ROAM.RESUME_DELAY_MS);
      return;
    }
    if (now < roamNextAt) return;
    if (startRoam({ force: false })) return;
    // 工作区暂时放不下时稍后再试，不积压立即出发。
    roamNextAt = now + roamLib.ROAM.RESUME_DELAY_MS;
  }

  function triggerInteraction(kind, source = 'menu') {
    const valid = ['pat', 'orange', 'bath'];
    if (!valid.includes(kind)) return { ok: false, error: `unknown interaction: ${kind}` };
    sendToPet('desktop-pet:interaction', { kind, at: Date.now() });
    const now = Date.now();
    recordGrowth('click', now);
    fileLog(`interaction ${kind} source=${source}`);
    broadcast(true);
    return { ok: true, kind };
  }

  // P3：右键 / 双击彩蛋统一由渲染层挑一个不重复的动作 + 小表情。
  function triggerRandomEmote(source = 'menu') {
    if (!win || win.isDestroyed() || !config.visible) return { ok: false };
    sendToPet('desktop-pet:emote', { kind: 'random', source, at: Date.now() });
    fileLog(`random emote source=${source}`);
    return { ok: true };
  }

  // P4：陪我歇会儿（无计时器）——走到当前屏幕右下角并进入睡眠，再点一次恢复。
  function stopRestMove() {
    if (restMoveTimer) {
      clearInterval(restMoveTimer);
      restMoveTimer = null;
    }
  }

  function movePetToRestCorner() {
    if (!win || win.isDestroyed()) return;
    stopRestMove();
    const bounds = win.getBounds();
    const area = displayWorkAreaFor(bounds);
    const targetX = Math.round(area.x + area.width - bounds.width - 8);
    const targetY = Math.round(area.y + area.height - bounds.height - 8);
    const startX = bounds.x;
    const startY = bounds.y;
    if (Math.abs(targetX - startX) < 2 && Math.abs(targetY - startY) < 2) {
      config.position = { x: targetX, y: targetY };
      persistConfig();
      scheduleBubbleOverlayUpdate();
      return;
    }
    const startAt = Date.now();
    const duration = 520;
    restMoveTimer = setInterval(() => {
      if (disposed || !win || win.isDestroyed() || !restMode) {
        stopRestMove();
        return;
      }
      const p = Math.max(0, Math.min(1, (Date.now() - startAt) / duration));
      const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const x = Math.round(startX + (targetX - startX) * eased);
      const y = Math.round(startY + (targetY - startY) * eased);
      win.setBounds({ x, y, width: bounds.width, height: bounds.height });
      scheduleBubbleOverlayUpdate();
      if (p >= 1) {
        stopRestMove();
        config.position = { x: targetX, y: targetY };
        persistConfig();
        broadcast(true);
      }
    }, 16);
  }

  function setRestMode(flag) {
    const next = flag === true;
    if (next === restMode) return restMode;
    roamBlocked = true;
    if (next) {
      if (roamState) cancelRoam('rest');
      if (dragState) dragState = null;
      restMode = true;
      sendToPet('desktop-pet:emote', { kind: 'rest', at: Date.now() });
      movePetToRestCorner();
      fileLog('rest mode on');
      broadcast(true);
    } else {
      restMode = false;
      stopRestMove();
      sendToPet('desktop-pet:rest-end', { at: Date.now() });
      fileLog('rest mode off');
      broadcast(true);
    }
    return restMode;
  }

  // ---------- 配置变更与窗口行为 ----------

  // 统一校验来自 Folia 设置页与桌宠设置中心的配置补丁，避免两处校验规则漂移。
  function buildSettingsPatch(patch) {
    if (!patch || typeof patch !== 'object') return {};
    const safePatch = {};
    if (typeof patch.visible === 'boolean') safePatch.visible = patch.visible;
    if (typeof patch.locked === 'boolean') safePatch.locked = patch.locked;
    if (typeof patch.alwaysOnTop === 'boolean') safePatch.alwaysOnTop = patch.alwaysOnTop;
    if (typeof patch.skin === 'string' && isValidSkin(patch.skin)) safePatch.skin = patch.skin;
    if (typeof patch.lyricBubble === 'boolean') safePatch.lyricBubble = patch.lyricBubble;
    if (patch.lyricFontSize !== undefined) {
      safePatch.lyricFontSize = clampSetting(
        patch.lyricFontSize,
        LYRIC_FONT_SIZE_MIN,
        LYRIC_FONT_SIZE_MAX,
        LYRIC_FONT_SIZE_DEFAULT,
      );
    }
    if (patch.lyricDisplay !== undefined) {
      safePatch.lyricDisplay = normalizeLyricDisplay(patch.lyricDisplay);
    }
    if (patch.lyricColor !== undefined) {
      safePatch.lyricColor = normalizeLyricColor(patch.lyricColor);
    }
    if (typeof patch.lulu3d === 'boolean') safePatch.lulu3d = patch.lulu3d;
    if (typeof patch.xiaohe3d === 'boolean') safePatch.xiaohe3d = patch.xiaohe3d;
    if (typeof patch.autonomousBehavior === 'boolean') {
      safePatch.autonomousBehavior = patch.autonomousBehavior;
    }
    if (typeof patch.autonomousBubble === 'boolean') {
      safePatch.autonomousBubble = patch.autonomousBubble;
    }
    if (typeof patch.desktopRoam === 'boolean') safePatch.desktopRoam = patch.desktopRoam;
    if (typeof patch.beatReactive === 'boolean') safePatch.beatReactive = patch.beatReactive;
    if (patch.beatIntensity !== undefined) safePatch.beatIntensity = patch.beatIntensity;
    if (typeof patch.luluOutfit === 'string') safePatch.luluOutfit = outfitsLib.normalizeOutfit(patch.luluOutfit);
    if (typeof patch.luluAutoOutfit === 'boolean') safePatch.luluAutoOutfit = patch.luluAutoOutfit;
    if (patch.luluOutfitIntervalMin !== undefined) {
      safePatch.luluOutfitIntervalMin = outfitsLib.normalizeAutoInterval(patch.luluOutfitIntervalMin);
    }
    if (typeof patch.weatherLink === 'boolean') safePatch.weatherLink = patch.weatherLink;
    if (patch.petNickname !== undefined) safePatch.petNickname = normalizePetNickname(patch.petNickname);
    if (patch.doubleClickAction !== undefined) {
      safePatch.doubleClickAction = normalizeDoubleClickAction(patch.doubleClickAction);
    }
    if (typeof patch.playbackControls === 'boolean') {
      safePatch.playbackControls = patch.playbackControls;
    }
    if (patch.playbackControlsMode !== undefined) {
      safePatch.playbackControlsMode = normalizePlaybackControlsMode(patch.playbackControlsMode);
    }
    if (patch.playbackControlsPosition !== undefined) {
      safePatch.playbackControlsPosition = normalizePlaybackControlsPosition(patch.playbackControlsPosition);
    }
    if (patch.playbackControlsStyle !== undefined) {
      safePatch.playbackControlsStyle = normalizePlaybackControlsStyle(patch.playbackControlsStyle);
    }
    if (typeof patch.moodLink === 'boolean') safePatch.moodLink = patch.moodLink;
    if (patch.moodIntensity !== undefined) {
      safePatch.moodIntensity = clampSetting(
        patch.moodIntensity,
        MOOD_INTENSITY_MIN,
        MOOD_INTENSITY_MAX,
        MOOD_INTENSITY_DEFAULT,
      );
    }
    if (patch.size !== undefined) safePatch.size = clampSize(patch.size);
    return safePatch;
  }

  function applyPatch(patch, options = {}) {
    if (!patch || typeof patch !== 'object') return { ...config };
    const previous = { ...config };
    const next = {
      ...previous,
      ...patch,
    };
    if (!isValidSkin(next.skin)) next.skin = previous.skin;
    // 用 lib 的校验兜底，避免外部传入异常字段
    config = sanitizeConfig(next, getValidSkinIds());
    const weatherJustEnabled = !previous.weatherLink && config.weatherLink;
    const weatherJustDisabled = previous.weatherLink && !config.weatherLink;
    if (weatherJustEnabled || weatherJustDisabled) weatherLastAppliedKind = '';

    if (config.skin !== previous.skin) {
      fileLog(`skin changed ${previous.skin} -> ${config.skin}`);
    }
    if (config.lulu3d !== previous.lulu3d) {
      fileLog(`lulu3d changed ${previous.lulu3d} -> ${config.lulu3d}`);
    }
    if (config.xiaohe3d !== previous.xiaohe3d) {
      fileLog(`xiaohe3d changed ${previous.xiaohe3d} -> ${config.xiaohe3d}`);
    }
    for (const key of [
      'lyricFontSize',
      'lyricDisplay',
      'lyricColor',
      'autonomousBehavior',
      'autonomousBubble',
      'desktopRoam',
      'beatReactive',
      'beatIntensity',
      'luluOutfit',
      'luluAutoOutfit',
      'luluOutfitIntervalMin',
      'weatherLink',
      'petNickname',
      'doubleClickAction',
      'playbackControls',
      'playbackControlsMode',
      'playbackControlsPosition',
      'playbackControlsStyle',
      'moodLink',
      'moodIntensity',
    ]) {
      if (config[key] !== previous[key]) {
        fileLog(`${key} changed ${previous[key]} -> ${config[key]}`);
      }
    }
    if (config.beatReactive !== previous.beatReactive || config.beatIntensity !== previous.beatIntensity) {
      if (!config.beatReactive) beatEngine.reset();
    }
    if (config.moodLink !== previous.moodLink || config.moodIntensity !== previous.moodIntensity) {
      fileLog(`mood atmosphere link=${config.moodLink} intensity=${config.moodIntensity}`);
    }
    if (config.playbackControls && !previous.playbackControls) {
      playbackControlsPeekUntil = Date.now() + PLAYBACK_CONTROLS_PEEK_MS;
    }
    if (roamState && (config.locked || !config.visible || !config.desktopRoam || config.size !== previous.size)) {
      cancelRoam(config.size !== previous.size ? 'resize' : 'config');
    }
    if (config.desktopRoam !== previous.desktopRoam) {
      roamBlocked = false;
      if (config.desktopRoam) roamNextAt = Date.now() + roamLib.ROAM.RESUME_DELAY_MS;
    } else if (
      config.desktopRoam &&
      (config.locked !== previous.locked || config.visible !== previous.visible || config.size !== previous.size)
    ) {
      roamBlocked = true;
    }
    if (restMode && (config.locked || !config.visible || config.size !== previous.size)) {
      restMode = false;
      stopRestMove();
      sendToPet('desktop-pet:rest-end', { at: Date.now() });
    }

    if (win && !win.isDestroyed()) {
      const bounds = win.getBounds();
      const needResize = config.size !== previous.size;
      const needMove = Boolean(
        options.position &&
          (!previous.position ||
            previous.position.x !== options.position.x ||
            previous.position.y !== options.position.y),
      );
      if (needResize || needMove) {
        const width = config.size;
        const height = config.size;
        const target = options.position
          ? { x: options.position.x, y: options.position.y, width, height }
          : {
              x: Math.round(bounds.x + bounds.width / 2 - width / 2),
              y: Math.round(bounds.y + bounds.height - height),
              width,
              height,
            };
        const clamped = clampToDisplay(target);
        win.setBounds(clamped);
        config.position = { x: clamped.x, y: clamped.y };
      }

      if (config.locked !== previous.locked) {
        win.setIgnoreMouseEvents(config.locked, { forward: true });
      }
      if (config.alwaysOnTop !== previous.alwaysOnTop) {
        win.setAlwaysOnTop(config.alwaysOnTop, 'normal');
        if (bubbleWin && !bubbleWin.isDestroyed()) {
          bubbleWin.setAlwaysOnTop(config.alwaysOnTop, 'normal');
        }
        if (playbackControlsWin && !playbackControlsWin.isDestroyed()) {
          playbackControlsWin.setAlwaysOnTop(config.alwaysOnTop, 'normal');
        }
      }
      if (config.visible !== previous.visible) {
        if (config.visible) {
          const clamped = clampToDisplay(win.getBounds());
          win.setBounds(clamped);
          config.position = { x: clamped.x, y: clamped.y };
          win.showInactive();
        } else {
          win.hide();
          hidePlaybackControls({ immediate: true });
        }
      }
    }

    scheduleBubbleOverlayUpdate();
    schedulePlaybackControlsUpdate();
    syncPlaybackControls({ force: true });
    broadcast(true);
    if (weatherJustEnabled) {
      if (weatherSnapshot && weatherSnapshotFresh(weatherSnapshot)) {
        applyWeatherOutfit(weatherSnapshot, { force: true, source: 'enabled' });
      }
      weatherTick('enabled');
    }
    // 设置修改后立即落盘，避免仅靠 roam / ready-to-show 等事件顺带保存导致重启后回退。
    persistConfig();
    return { ...config };
  }

  function setVisible(visible) {
    return applyPatch({ visible: Boolean(visible) });
  }

  function setLocked(locked) {
    return applyPatch({ locked: Boolean(locked) });
  }

  function setAlwaysOnTop(enabled) {
    return applyPatch({ alwaysOnTop: Boolean(enabled) });
  }

  function setSkin(skin) {
    if (!isValidSkin(skin)) return { ...config };
    return applyPatch({ skin });
  }

  function setLyricBubble(enabled) {
    return applyPatch({ lyricBubble: Boolean(enabled) });
  }

  function setLyricFontSize(size) {
    return applyPatch({
      lyricFontSize: clampSetting(size, LYRIC_FONT_SIZE_MIN, LYRIC_FONT_SIZE_MAX, LYRIC_FONT_SIZE_DEFAULT),
    });
  }

  function setLyricDisplay(value) {
    return applyPatch({ lyricDisplay: normalizeLyricDisplay(value) });
  }

  function setLyricColor(value) {
    return applyPatch({ lyricColor: normalizeLyricColor(value) });
  }

  function setPlaybackControls(enabled) {
    return applyPatch({ playbackControls: Boolean(enabled) });
  }

  function setPlaybackControlsMode(mode) {
    return applyPatch({ playbackControlsMode: normalizePlaybackControlsMode(mode) });
  }

  function setPlaybackControlsPosition(position) {
    return applyPatch({ playbackControlsPosition: normalizePlaybackControlsPosition(position) });
  }

  function setPlaybackControlsStyle(style) {
    return applyPatch({ playbackControlsStyle: normalizePlaybackControlsStyle(style) });
  }

  function setMoodLink(enabled) {
    return applyPatch({ moodLink: Boolean(enabled) });
  }

  function setMoodIntensity(value) {
    return applyPatch({
      moodIntensity: clampSetting(value, MOOD_INTENSITY_MIN, MOOD_INTENSITY_MAX, MOOD_INTENSITY_DEFAULT),
    });
  }

  function setLulu3d(enabled) {
    return applyPatch({ lulu3d: Boolean(enabled) });
  }

  function setXiaohe3d(enabled) {
    return applyPatch({ xiaohe3d: Boolean(enabled) });
  }

  function setLuluOutfit(outfit, meta = {}) {
    const next = outfitsLib.normalizeOutfit(outfit);
    if (next === config.luluOutfit) return { ...config };
    const reason = meta && typeof meta.reason === 'string' && meta.reason ? meta.reason : 'manual';
    if (reason === 'auto' && config.weatherLink && weatherSnapshot) {
      const pool = outfitsLib.weatherOutfitPool(weatherSnapshot.kind);
      if (pool && pool.length && !pool.includes(next)) {
        fileLog(`luluOutfit auto ignored ${next} not in weather pool kind=${outfitsLib.normalizeWeatherKind(weatherSnapshot.kind)}`);
        return { ...config };
      }
    }
    fileLog(`luluOutfit ${config.luluOutfit} -> ${next} reason=${reason}`);
    return applyPatch({ luluOutfit: next });
  }

  function setLuluAutoOutfit(enabled) {
    return applyPatch({ luluAutoOutfit: Boolean(enabled) });
  }

  function setLuluOutfitIntervalMin(minutes) {
    return applyPatch({ luluOutfitIntervalMin: outfitsLib.normalizeAutoInterval(minutes) });
  }

  function setWeatherLink(enabled) {
    return applyPatch({ weatherLink: Boolean(enabled) });
  }

  // ---------- 天气联动：IPv4 定位 + Open-Meteo 当前天气 → 噜噜造型 ----------

  function weatherMenuLabel() {
    if (!weatherSnapshot) {
      const err = weatherService ? weatherService.getLastError() : '';
      return err ? '天气：获取失败（可刷新重试）' : '天气：获取中…';
    }
    const temp = Number(weatherSnapshot.temperature);
    const tempLabel = Number.isFinite(temp) ? `${Math.round(temp)}℃` : '';
    const city = weatherSnapshot.city || '当前位置';
    return `天气：${weatherSnapshot.label || '--'} ${tempLabel} · ${city}`;
  }

  function buildWeatherState(now = Date.now()) {
    if (!weatherSnapshot) {
      return {
        ok: false,
        link: config.weatherLink,
        appliedKind: weatherLastAppliedKind,
        error: weatherService ? weatherService.getLastError() : '',
      };
    }
    const updatedAt = Number(weatherSnapshot.updatedAt) || 0;
    return {
      ...weatherSnapshot,
      pool: Array.isArray(weatherSnapshot.pool) ? weatherSnapshot.pool.slice() : [],
      link: config.weatherLink,
      stale: Boolean(updatedAt && now - updatedAt >= weatherLib.WEATHER_REFRESH_MS),
      appliedKind: weatherLastAppliedKind,
    };
  }

  function weatherSnapshotFresh(snapshot, now = Date.now()) {
    const updatedAt = Number(snapshot && snapshot.updatedAt) || 0;
    return Boolean(updatedAt && now - updatedAt < weatherLib.WEATHER_REFRESH_MS);
  }

  function applyWeatherOutfit(snapshot, meta = {}) {
    if (!snapshot) return false;
    const kind = outfitsLib.normalizeWeatherKind(snapshot.kind);
    const force = Boolean(meta.force);
    // 天气联动关闭时不能记下 appliedKind，否则重新打开前后状态会错位。
    if (!config.weatherLink) return false;
    if (!force && kind === weatherLastAppliedKind) return false;
    weatherLastAppliedKind = kind;
    const source = meta.source || 'weather';
    const target = outfitsLib.preferredOutfitForWeather(kind);
    if (!target) {
      fileLog(`weather outfit kept=${config.luluOutfit} kind=${kind} label=${snapshot.label || ''} source=${source}`);
      return false;
    }
    if (target === config.luluOutfit) {
      fileLog(`weather outfit match=${target} kind=${kind} city=${snapshot.city || ''} source=${source}`);
      return false;
    }
    fileLog(`weather outfit ${config.luluOutfit} -> ${target} kind=${kind} label=${snapshot.label || ''} city=${snapshot.city || ''} source=${source}`);
    setLuluOutfit(target, { reason: `weather:${kind}` });
    return true;
  }

  async function refreshWeather(reason = 'auto', options = {}) {
    if (disposed || !weatherService) return { ok: false, error: 'weather unavailable' };
    const forceLocation = Boolean(options.forceLocation);
    const result = await weatherService.refresh({ forceLocation, reason });
    if (disposed) return result;
    if (result && result.ok && result.snapshot) {
      weatherSnapshot = result.snapshot;
      applyWeatherOutfit(weatherSnapshot, { source: reason });
    } else {
      fileLog(`weather refresh result reason=${reason} ok=false error=${result && result.error ? result.error : 'unknown'}`);
    }
    broadcast(true);
    return result;
  }

  function weatherTick(reason = 'interval') {
    if (disposed || !weatherService || !config.weatherLink) return;
    if (!weatherService.needsRefresh(Date.now())) return;
    refreshWeather(reason, { forceLocation: false }).catch((error) => {
      fileLog(`weather refresh rejected reason=${reason} error=${String((error && error.message) || error)}`);
    });
  }

  function initWeather() {
    if (!dataDir) return;
    try {
      weatherService = weatherLib.createWeatherService({
        dataDir,
        log: (message) => fileLog(`weather ${message}`),
      });
    } catch (error) {
      weatherService = null;
      fileLog(`weather service init failed ${String((error && error.message) || error)}`);
    }
    weatherSnapshot = weatherService ? weatherService.getSnapshot() : null;
    if (weatherSnapshot) {
      const ageSec = Math.round((Date.now() - Number(weatherSnapshot.updatedAt || Date.now())) / 1000);
      fileLog(`weather cache loaded city=${weatherSnapshot.city} temp=${weatherSnapshot.temperature} code=${weatherSnapshot.weatherCode} label=${weatherSnapshot.label} kind=${weatherSnapshot.kind} outfit=${weatherSnapshot.outfit} ageSec=${ageSec}`);
    }
    // 只让 30 分钟内的缓存参与启动换装；过期缓存仅用于展示，等后台刷新成功后再套造型，
    // 避免离线时被几天前的旧天气永久锁在旧造型。
    if (config.weatherLink && weatherSnapshot && weatherSnapshotFresh(weatherSnapshot)) {
      applyWeatherOutfit(weatherSnapshot, { force: true, source: 'cache' });
    } else {
      weatherLastAppliedKind = '';
    }
    if (weatherTimer) clearInterval(weatherTimer);
    weatherTimer = setInterval(() => weatherTick('interval'), weatherLib.CHECK_INTERVAL_MS);
    if (config.weatherLink) {
      weatherTick('startup');
    }
  }

  function setAutonomousBehavior(enabled) {
    return applyPatch({ autonomousBehavior: Boolean(enabled) });
  }

  function setAutonomousBubble(enabled) {
    return applyPatch({ autonomousBubble: Boolean(enabled) });
  }

  function setDesktopRoam(enabled) {
    return applyPatch({ desktopRoam: Boolean(enabled) });
  }

  function setSize(size) {
    return applyPatch({ size: clampSize(size) });
  }

  function setBeatReactive(enabled) {
    return applyPatch({ beatReactive: Boolean(enabled) });
  }

  function resetPosition() {
    if (roamState) cancelRoam('reset-position');
    if (!win || win.isDestroyed()) {
      config.position = null;
      config.visible = true;
      persistConfig();
      broadcast(true);
      return { ...config };
    }
    const bounds = defaultBounds();
    win.setBounds(bounds);
    return applyPatch({ position: null, visible: true }, { position: { x: bounds.x, y: bounds.y } });
  }

  function focusMainWindow() {
    try {
      const candidates = BrowserWindow.getAllWindows().filter(
        (item) => item && item !== win && item !== managerWin && item !== bubbleWin && !item.isDestroyed(),
      );
      const target = candidates.find((item) => item.isVisible()) || candidates[0];
      if (!target) return false;
      if (target.isMinimized()) target.restore();
      target.show();
      target.focus();
      return true;
    } catch (error) {
      api.log.warn('聚焦 Folia 主窗口失败', error);
      return false;
    }
  }

  // ---------- 拖动（使用 screenX/screenY，不使用 -webkit-app-region 以免吞掉点击） ----------

  // 拖动后保持自由摆放：松手就停在当前屏幕工作区内的任意位置（越界时夹回屏幕，不下落、不吸附边缘）。
  function dragStart(payload) {
    roamBlocked = true;
    if (roamState) cancelRoam('drag');
    if (restMode) setRestMode(false);
    if (!win || win.isDestroyed() || config.locked) return false;
    if (!payload || !Number.isFinite(Number(payload.x)) || !Number.isFinite(Number(payload.y))) return false;
    const bounds = win.getBounds();
    const size = clampSize(config.size);
    dragState = {
      pointerX: Number(payload.x),
      pointerY: Number(payload.y),
      windowX: bounds.x,
      windowY: bounds.y,
      size,
    };
    return true;
  }

  function dragMove(payload) {
    if (!dragState || !win || win.isDestroyed()) return false;
    if (!payload || !Number.isFinite(Number(payload.x)) || !Number.isFinite(Number(payload.y))) return false;
    const nextX = dragState.windowX + (Number(payload.x) - dragState.pointerX);
    const nextY = dragState.windowY + (Number(payload.y) - dragState.pointerY);
    const size = dragState.size;
    win.setBounds({ x: Math.round(nextX), y: Math.round(nextY), width: size, height: size });
    scheduleBubbleOverlayUpdate();
    return true;
  }

  function dragEnd() {
    if (!dragState) return false;
    dragState = null;
    roamBlocked = true;
    if (!win || win.isDestroyed()) return false;
    const clamped = clampToDisplay(win.getBounds());
    win.setBounds(clamped);
    scheduleBubbleOverlayUpdate();
    config.position = { x: clamped.x, y: clamped.y };
    persistConfig();
    broadcast(true);
    return true;
  }

  // ---------- 形象资源、管理窗口与管理 IPC ----------

  function buildSkinAssets(skinId) {
    if (skinsLib.isBuiltinSkin(skinId)) {
      const meta = skinsLib.getBuiltinSkin(__dirname, skinId);
      if (!meta) return null;
      const skinDir = path.join(__dirname, 'skins', skinId);
      const assets = {};
      for (const state of skinsLib.STATES) {
        const relative = meta.assets[state];
        if (!relative) continue;
        assets[state] = pathToFileURL(path.join(skinDir, relative)).href;
      }
      return { meta, assets };
    }
    const meta =
      customSkinCache.find((item) => item.id === skinId) ||
      (dataDir ? skinsLib.getCustomSkin(dataDir, skinId) : null);
    if (!meta) return null;
    let skinDir = '';
    try {
      skinDir = skinsLib.customSkinDir(dataDir, meta.id);
    } catch {
      return null;
    }
    const assets = {};
    for (const state of skinsLib.STATES) {
      const relative = meta.assets[state];
      if (!relative) continue;
      const abs = path.join(skinDir, relative);
      assets[state] = `${pathToFileURL(abs).href}?v=${encodeURIComponent(meta.updatedAt || '')}`;
    }
    return { meta, assets };
  }

  function managerSkinEntry(meta, built) {
    return {
      id: meta.id,
      name: meta.name,
      builtin: Boolean(meta.builtin),
      mode: meta.mode === 'single' ? 'single' : 'states',
      active: config.skin === meta.id,
      createdAt: meta.createdAt || null,
      updatedAt: meta.updatedAt || null,
      previewUrl: built && built.assets.idle ? built.assets.idle : '',
      assets: built ? built.assets : {},
      assetFiles: { ...(meta.assets || {}) },
    };
  }

  function managerSkinList() {
    const list = [];
    for (const builtin of skinsLib.BUILTIN_SKINS) {
      const built = buildSkinAssets(builtin.id);
      if (!built) continue;
      list.push(managerSkinEntry(built.meta, built));
    }
    for (const meta of customSkinCache) {
      const built = buildSkinAssets(meta.id);
      if (!built) continue;
      list.push(managerSkinEntry(meta, built));
    }
    return list;
  }

  function managerPayload(extra = {}) {
    return {
      ok: true,
      activeSkin: config.skin,
      activeSkinLabel: skinLabel(config.skin),
      skins: managerSkinList(),
      config: { ...config },
      listening: managerListeningReport(),
      ...extra,
    };
  }

  function resolvePetSkinAssets(skinId) {
    if (skinsLib.isBuiltinSkin(skinId)) {
      return { ok: true, skin: skinId, builtin: true, assets: {} };
    }
    const built = buildSkinAssets(skinId);
    if (!built || !built.assets.idle) {
      return { ok: false, skin: skinId, error: '找不到这个自定义形象' };
    }
    return {
      ok: true,
      skin: skinId,
      builtin: false,
      updatedAt: built.meta.updatedAt || '',
      assets: built.assets,
    };
  }

  function normalizeManagerTab(tab) {
    if (tab === 'skins' || tab === 'listening') return tab;
    return 'settings';
  }

  function showManagerTab(tab) {
    if (!managerWin || managerWin.isDestroyed()) return;
    const target = normalizeManagerTab(tab);
    const sendTab = () => {
      if (!managerWin || managerWin.isDestroyed()) return;
      try {
        managerWin.webContents.send('manager:switch-tab', target);
      } catch {
        // 管理窗口可能正在关闭
      }
    };
    if (managerWin.webContents.isLoading()) {
      managerWin.webContents.once('did-finish-load', sendTab);
    } else {
      sendTab();
    }
  }

  function openManagerWindow(initialTab = 'settings') {
    const tab = normalizeManagerTab(initialTab);
    roamBlocked = true;
    if (roamState) cancelRoam('manager');
    if (managerWin && !managerWin.isDestroyed()) {
      if (managerWin.isMinimized()) managerWin.restore();
      managerWin.show();
      managerWin.focus();
      showManagerTab(tab);
      return true;
    }
    managerWin = new BrowserWindow({
      width: 1040,
      height: 760,
      minWidth: 860,
      minHeight: 600,
      title: MANAGER_TITLE,
      backgroundColor: '#0d1018',
      show: false,
      autoHideMenuBar: true,
      resizable: true,
      minimizable: true,
      maximizable: true,
      webPreferences: {
        preload: path.join(__dirname, 'manager-preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      },
    });
    try {
      managerWin.setMenuBarVisibility(false);
      managerWin.setMenu(null);
    } catch {
      // 忽略
    }
    managerWin.once('ready-to-show', () => {
      if (disposed || !managerWin || managerWin.isDestroyed()) return;
      managerWin.show();
      managerWin.focus();
      fileLog('manager window shown');
    });
    managerWin.on('closed', () => {
      managerWin = null;
      roamBlocked = true;
      clearAuxWindowReload('manager');
      fileLog('manager window closed');
    });
    managerWin.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) fileLog(`manager console[${level}] ${message}`);
    });
    managerWin.webContents.on('render-process-gone', (_event, details) => {
      api.log.warn('桌宠设置中心渲染进程退出', details);
      fileLog(`manager render-process-gone ${JSON.stringify(details)}`);
      const reason = String((details && details.reason) || '');
      const scheduled = scheduleAuxWindowReload('manager', () => managerWin, details);
      if (!scheduled && reason !== 'clean-exit' && !disposed && !isQuitting) {
        // 频繁崩溃时关闭窗口，下一次打开设置中心会重新创建干净的渲染进程。
        closeManagerWindow();
      }
    });
    managerWin.loadFile(path.join(__dirname, 'manager.html'), { query: { tab } }).catch((error) => {
      api.log.error('加载桌宠设置中心失败', error);
      fileLog(`manager load failed ${String((error && error.stack) || error)}`);
    });
    fileLog(`manager window open tab=${tab}`);
    return true;
  }

  function closeManagerWindow() {
    if (!managerWin || managerWin.isDestroyed()) return;
    try {
      managerWin.close();
    } catch {
      // 忽略关闭失败
    }
  }

  async function pickImageFile(title) {
    const options = {
      title,
      properties: ['openFile'],
      filters: [
        {
          name: '图片（PNG / GIF / APNG / WebP / JPEG）',
          extensions: ['png', 'gif', 'apng', 'webp', 'jpg', 'jpeg'],
        },
      ],
    };
    const parent = managerWin && !managerWin.isDestroyed() ? managerWin : undefined;
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    if (!result || result.canceled || !Array.isArray(result.filePaths) || !result.filePaths[0]) {
      return null;
    }
    return result.filePaths[0];
  }

  function afterSkinMutation(extra = {}) {
    reloadSkins(true);
    broadcast(true);
    return managerPayload(extra);
  }

  const managerIpcHandlers = {
    'manager:list': async () => managerPayload(),
    'manager:save-settings': async (patch) => {
      const safePatch = buildSettingsPatch(patch);
      applyPatch(safePatch);
      fileLog(`manager apply-settings ${JSON.stringify(safePatch)}`);
      return managerPayload();
    },
    'manager:import-single': async () => {
      const file = await pickImageFile('选择自定义形象图片（单图模式）');
      if (!file) return { ok: false, cancelled: true };
      const meta = skinsLib.importSingleImage(dataDir, file);
      fileLog(`skin import-single id=${meta.id} name=${meta.name}`);
      return afterSkinMutation({ selectedId: meta.id });
    },
    'manager:copy-builtin': async (builtinId) => {
      const meta = skinsLib.copyBuiltinSkin(dataDir, __dirname, String(builtinId || ''));
      fileLog(`skin copy-builtin ${builtinId} -> ${meta.id}`);
      return afterSkinMutation({ selectedId: meta.id });
    },
    'manager:copy-custom': async (skinId) => {
      const meta = skinsLib.copyCustomSkin(dataDir, String(skinId || ''));
      fileLog(`skin copy-custom ${skinId} -> ${meta.id}`);
      return afterSkinMutation({ selectedId: meta.id });
    },
    'manager:rename': async (payload) => {
      const id = String((payload && payload.id) || '');
      const name = payload && payload.name;
      const meta = skinsLib.renameCustomSkin(dataDir, id, name);
      fileLog(`skin rename ${id} -> ${meta.name}`);
      return afterSkinMutation({ selectedId: meta.id });
    },
    'manager:replace-single': async (skinId) => {
      const id = String(skinId || '');
      const meta = skinsLib.getCustomSkin(dataDir, id);
      if (!meta) throw new Error('找不到要更新的自定义形象');
      if (meta.mode !== 'single') throw new Error('当前形象不是单图模式');
      const file = await pickImageFile('选择新的单图形象图片');
      if (!file) return { ok: false, cancelled: true };
      skinsLib.replaceSingleImage(dataDir, id, file);
      fileLog(`skin replace-single ${id}`);
      return afterSkinMutation({ selectedId: id });
    },
    'manager:convert-to-states': async (skinId) => {
      const id = String(skinId || '');
      skinsLib.convertToStates(dataDir, id);
      fileLog(`skin convert-to-states ${id}`);
      return afterSkinMutation({ selectedId: id });
    },
    'manager:set-state-image': async (payload) => {
      const id = String((payload && payload.id) || '');
      const state = String((payload && payload.state) || '');
      if (!skinsLib.STATES.includes(state)) throw new Error('未知的状态类型');
      const meta = skinsLib.getCustomSkin(dataDir, id);
      if (!meta) throw new Error('找不到要更新的自定义形象');
      const file = await pickImageFile(`选择「${skinsLib.STATE_LABELS[state]}」状态图片`);
      if (!file) return { ok: false, cancelled: true };
      skinsLib.setStateAsset(dataDir, id, state, file);
      fileLog(`skin set-state ${id} ${state}`);
      return afterSkinMutation({ selectedId: id });
    },
    'manager:clear-state': async (payload) => {
      const id = String((payload && payload.id) || '');
      const state = String((payload && payload.state) || '');
      skinsLib.clearStateAsset(dataDir, id, state);
      fileLog(`skin clear-state ${id} ${state}`);
      return afterSkinMutation({ selectedId: id });
    },
    'manager:delete-skin': async (skinId) => {
      const id = String(skinId || '');
      if (!skinsLib.isValidCustomId(id)) throw new Error('只能删除自定义形象');
      if (!skinsLib.getCustomSkin(dataDir, id)) throw new Error('找不到要删除的自定义形象');
      const wasActive = config.skin === id;
      skinsLib.deleteCustomSkin(dataDir, id);
      fileLog(`skin delete ${id} active=${wasActive}`);
      reloadSkins(true);
      if (wasActive) {
        applyPatch({ skin: DEFAULT_CONFIG.skin });
      } else {
        broadcast(true);
      }
      return managerPayload({
        deletedId: id,
        ...(wasActive ? { selectedId: DEFAULT_CONFIG.skin } : {}),
      });
    },
    'manager:activate': async (skinId) => {
      const id = String(skinId || '');
      if (!isValidSkin(id)) throw new Error('找不到要切换的形象');
      setSkin(id);
      fileLog(`manager activate ${id}`);
      return managerPayload();
    },
    'manager:open-folder': async () => {
      if (!dataDir) throw new Error('数据目录不可用');
      const root = skinsLib.getCustomSkinsRoot(dataDir);
      fs.mkdirSync(root, { recursive: true });
      const error = await shell.openPath(root);
      if (error) throw new Error(error);
      return { ok: true };
    },
    'manager:listening-report': async (weekOffset) => ({
      ok: true,
      report: managerListeningReport({ weekOffset }),
    }),
    'manager:export-listening-report': async (payload) => {
      const info = payload && typeof payload === 'object' ? payload : {};
      const dataUrl = typeof info.png === 'string' ? info.png : '';
      const prefix = 'data:image/png;base64,';
      if (!dataUrl.startsWith(prefix)) throw new Error('周报图片格式不正确');
      const base64 = dataUrl.slice(prefix.length);
      if (!base64 || base64.length > LISTENING_EXPORT_MAX_BASE64) {
        throw new Error('周报图片体积超出限制');
      }
      const buffer = Buffer.from(base64, 'base64');
      if (
        buffer.length < 8 ||
        buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      ) {
        throw new Error('周报图片不是有效的 PNG');
      }
      const rawName = String(info.filename || '')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
        .trim()
        .slice(0, 80);
      let suggestion = rawName || `桌宠听歌周报-${listeningLib.dateKey()}`;
      if (!suggestion.toLowerCase().endsWith('.png')) suggestion += '.png';
      let defaultDir = '';
      try {
        defaultDir = app.getPath('pictures');
      } catch {
        defaultDir = dataDir || '';
      }
      const options = {
        title: '导出听歌陪伴周报',
        defaultPath: defaultDir ? path.join(defaultDir, suggestion) : suggestion,
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      };
      const parent = managerWin && !managerWin.isDestroyed() ? managerWin : undefined;
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);
      if (!result || result.canceled || !result.filePath) {
        return { ok: false, cancelled: true };
      }
      const filePath = result.filePath.toLowerCase().endsWith('.png')
        ? result.filePath
        : `${result.filePath}.png`;
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, buffer);
      fileLog(`listening report exported bytes=${buffer.length}`);
      return { ok: true, filePath, filename: path.basename(filePath) };
    },
  };

  // ---------- 播放控制：悬浮控制条 + 右键子菜单 + Folia RPC 桥接 ----------

  function dispatchPlaybackAction(action, source = 'ui', payload = {}) {
    const act = String(action || '');
    if (!PLAYBACK_ACTIONS.includes(act)) {
      return { ok: false, error: `unknown playback action: ${act}` };
    }
    const extra = payload && typeof payload === 'object' ? payload : {};
    const message = { action: act, source, at: Date.now() };
    if (act === 'seek') {
      const seconds = Number(extra.seconds);
      if (!Number.isFinite(seconds) || seconds < 0) {
        return { ok: false, error: 'invalid seek position' };
      }
      message.seconds = seconds;
    }
    if (act === 'like') {
      playbackLikeSeq += 1;
      pendingLikeRequestId = `like-${playbackLikeSeq}`;
      message.requestId = pendingLikeRequestId;
    }
    try {
      api.rpc.send('pet-playback', message);
      fileLog(
        `playback action=${act} source=${source} rpcReady=${rpcReady}${act === 'seek' ? ` seconds=${message.seconds}` : ''}`,
      );
      return { ok: true, action: act, ...(act === 'seek' ? { seconds: message.seconds } : {}) };
    } catch (error) {
      const errorMessage = String((error && error.message) || error);
      fileLog(`playback action failed action=${act} source=${source} error=${errorMessage}`);
      return { ok: false, error: errorMessage };
    }
  }

  function requestPlaybackDetails(force = false) {
    if (disposed || !rpcReady) return;
    const now = Date.now();
    if (
      !force &&
      playbackDetails.queried &&
      now - playbackDetails.updatedAt < Math.max(3500, PLAYBACK_DETAIL_COOLDOWN_MS)
    ) {
      return;
    }
    if (!force && now - playbackDetailRequestedAt < PLAYBACK_DETAIL_COOLDOWN_MS) return;
    playbackDetailRequestedAt = now;
    playbackDetailSeq += 1;
    const requestId = playbackDetailSeq;
    try {
      api.rpc.send('pet-playback', {
        action: 'query',
        source: 'controls',
        requestId,
        at: now,
      });
    } catch {
      // client 尚未激活时忽略，下一次显示控制条或切歌会重新查询
    }
  }

  function resetPlaybackDetails(songKey) {
    playbackDetails = {
      songKey: String(songKey || ''),
      queried: false,
      likeReady: false,
      liked: false,
      canLike: false,
      updatedAt: 0,
    };
    playbackDetailSeq += 1;
    playbackDetailRequestedAt = 0;
    pendingLikeRequestId = '';
  }

  function songKeyOfSnapshot(snapshot) {
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    const song = String(summary.song || '');
    const artist = String(summary.artist || '');
    return song ? `${song}\u0000${artist}` : '';
  }

  function ensurePlaybackDetailsForSnapshot(snapshot, request = false) {
    const songKey = songKeyOfSnapshot(snapshot);
    if (playbackDetails.songKey !== songKey) {
      resetPlaybackDetails(songKey);
      if (request) requestPlaybackDetails(true);
    }
  }

  function coverSongKeyOfSnapshot(snapshot) {
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    if (!summary.song && !summary.songId) return '';
    return `${songKeyOfSnapshot(summary)}\u0000${String(summary.source || '')}\u0000${String(summary.songId || '')}`;
  }

  function resetPlaybackCover(songKey = '') {
    playbackCoverSeq += 1;
    playbackControlsCover = {
      songKey: String(songKey || ''),
      cacheKey: '',
      dataUrl: '',
      rev: playbackControlsCover.rev + 1,
      pendingCacheKey: '',
      failedCacheKey: '',
      failedAt: 0,
    };
  }

  // 封面独立于播放状态：切歌时立即清空旧封面并尝试读缓存 / 拉取；失败冷却 60 秒后再试。
  function ensurePlaybackCoverForSnapshot(snapshot) {
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    const songKey = coverSongKeyOfSnapshot(summary);
    if (playbackControlsCover.songKey !== songKey) resetPlaybackCover(songKey);
    if (!songKey || !coverArtService) return;
    const info = coverArtService.describe(summary);
    if (!info.cacheKey || info.fetchKind === 'none' || info.fetchKind === 'unsupported') return;
    if (playbackControlsCover.cacheKey === info.cacheKey && playbackControlsCover.dataUrl) return;
    if (playbackControlsCover.pendingCacheKey === info.cacheKey) return;
    const now = Date.now();
    if (
      playbackControlsCover.failedCacheKey === info.cacheKey &&
      now - playbackControlsCover.failedAt < PLAYBACK_COVER_RETRY_MS
    ) {
      return;
    }
    const cached = coverArtService.getCached(summary);
    if (cached) {
      playbackCoverSeq += 1;
      playbackControlsCover = {
        ...playbackControlsCover,
        songKey,
        cacheKey: info.cacheKey,
        dataUrl: cached,
        rev: playbackControlsCover.rev + 1,
        pendingCacheKey: '',
        failedCacheKey: '',
        failedAt: 0,
      };
      return;
    }
    const seq = ++playbackCoverSeq;
    playbackControlsCover.pendingCacheKey = info.cacheKey;
    coverArtService
      .resolve(summary)
      .then((result) => {
        if (disposed || seq !== playbackCoverSeq) return;
        const currentSnapshot = lastKnownSnapshot || summarizeSnapshot(null);
        if (coverSongKeyOfSnapshot(currentSnapshot) !== songKey) return;
        if (!result || !result.dataUrl) {
          playbackControlsCover = {
            ...playbackControlsCover,
            pendingCacheKey: '',
            failedCacheKey: info.cacheKey,
            failedAt: Date.now(),
          };
          return;
        }
        playbackControlsCover = {
          songKey,
          cacheKey: result.cacheKey,
          dataUrl: result.dataUrl,
          rev: playbackControlsCover.rev + 1,
          pendingCacheKey: '',
          failedCacheKey: '',
          failedAt: 0,
        };
        fileLog(`cover ready key=${result.cacheKey} fromCache=${Boolean(result.fromCache)} bytes=${result.dataUrl.length}`);
        updatePlaybackControlsUI(lastKnownSnapshot || currentSnapshot, true);
      })
      .catch((error) => {
        if (seq !== playbackCoverSeq) return;
        playbackControlsCover = {
          ...playbackControlsCover,
          pendingCacheKey: '',
          failedCacheKey: info.cacheKey,
          failedAt: Date.now(),
        };
        fileLog(`cover failed key=${info.cacheKey} error=${String((error && error.message) || error).slice(0, 160)}`);
      });
  }

  function pushPlaybackControlsCover(snapshot) {
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
    if (playbackControlsWin.webContents.isLoading()) return;
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    const belongs = Boolean(coverSongKeyOfSnapshot(summary)) && playbackControlsCover.songKey === coverSongKeyOfSnapshot(summary);
    const payload = {
      rev: belongs ? playbackControlsCover.rev : 0,
      cacheKey: belongs ? playbackControlsCover.cacheKey : '',
      cover: belongs ? playbackControlsCover.dataUrl : '',
    };
    if (payload.rev === playbackControlsCoverLastSentRev) return;
    playbackControlsCoverLastSentRev = payload.rev;
    sendToPlaybackControls('desktop-controls:cover', payload);
  }

  // ---------- 0.9.7 迷你播放器「收藏到歌单」：面板状态、60 秒缓存、超时与切歌保护 ----------

  function createPlaylistPanelState(placement = 'up') {
    return {
      open: false,
      placement: placement === 'down' ? 'down' : 'up',
      songRef: null,
      status: 'idle',
      loading: false,
      playlists: [],
      error: '',
      addingId: '',
      addError: '',
      requestId: 0,
    };
  }

  function isPlaylistAuthReason(reason) {
    const text = String(reason || '').trim().toLowerCase();
    return text === 'not-signed-in' || text === 'auth-required' || text === 'session-expired' || text === 'account-changed';
  }

  function clearPlaylistListTimer() {
    if (playlistListTimer) {
      clearTimeout(playlistListTimer);
      playlistListTimer = null;
    }
  }

  function clearPlaylistAddTimer() {
    if (playlistAddTimer) {
      clearTimeout(playlistAddTimer);
      playlistAddTimer = null;
    }
  }

  function invalidatePlaylistRequests() {
    playlistRequestSeq += 1;
    playlistListPendingId = 0;
    clearPlaylistListTimer();
    playlistAddSeq += 1;
    playlistAddPendingId = 0;
    clearPlaylistAddTimer();
  }

  function resetPlaylistPanelState() {
    invalidatePlaylistRequests();
    playlistPanel = createPlaylistPanelState(playlistPanel.placement);
  }

  function buildPlaylistPanelPayload() {
    const panel = playlistPanel;
    return {
      open: panel.open,
      placement: panel.placement,
      status: panel.status,
      loading: panel.loading,
      song: panel.songRef ? { song: panel.songRef.song, artist: panel.songRef.artist } : null,
      playlists: panel.open ? panel.playlists.map((item) => ({ ...item })) : [],
      error: panel.error,
      addingId: panel.addingId,
      addError: panel.addError,
    };
  }

  function pushPlaybackPlaylistPanel() {
    sendToPlaybackControls('desktop-controls:playlist-panel', buildPlaylistPanelPayload());
  }

  function sendPlaylistFeedback(ok, message, tone) {
    const safeTone = tone === 'info' || tone === 'error' || tone === 'success' ? tone : (ok ? 'success' : 'error');
    sendToPlaybackControls('desktop-controls:feedback', {
      action: 'playlist',
      ok: Boolean(ok),
      message: String(message || ''),
      tone: safeTone,
    });
  }

  function updatePlaybackPlaylistControl(snapshot = lastKnownSnapshot) {
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    const available = playlistCapability.available !== false;
    const canPlaylist = available && playlistsLib.canAddSummaryToPlaylist(summary);
    let playlistLabel = '收藏到歌单';
    if (!available) {
      playlistLabel = playlistsLib.mapPlaylistFailure(playlistCapability.reason || 'unsupported');
    } else if (!summary.song || summary.state === 'stopped') {
      playlistLabel = '打开 Folia 播放歌曲后可以收藏到歌单';
    } else if (!playlistsLib.isNeteaseSong(summary)) {
      playlistLabel = '仅支持网易云音乐歌曲加入歌单';
    }
    return { canPlaylist, playlistLabel };
  }

  function finishPlaylistListFailure(seq, info) {
    if (seq !== playlistRequestSeq) return;
    if (playlistListPendingId === seq) playlistListPendingId = 0;
    clearPlaylistListTimer();
    const failure = info && typeof info === 'object' ? info : {};
    const message = playlistsLib.mapPlaylistFailure({
      reason: failure.reason,
      remoteCode: failure.remoteCode,
    });
    // 失败后不保留“新鲜”缓存：下次打开会重新拉取，避免把旧列表当作当前数据。
    if (playlistCache) playlistCache = { ...playlistCache, fetchedAt: 0 };
    if (playlistPanel.open) {
      playlistPanel.status = 'error';
      playlistPanel.loading = false;
      playlistPanel.error = message;
      playlistPanel.playlists = [];
      playlistPanel.addingId = '';
      playlistPanel.addError = '';
      pushPlaybackPlaylistPanel();
    }
    fileLog(
      `playlist list failed seq=${seq} reason=${String(failure.reason || '')} code=${failure.remoteCode === undefined ? '' : failure.remoteCode}`,
    );
  }

  function requestPlaylistList() {
    if (disposed || !playlistPanel.open || playlistPanel.addingId) return;
    clearPlaylistListTimer();
    playlistRequestSeq += 1;
    const seq = playlistRequestSeq;
    playlistListPendingId = seq;
    playlistPanel.loading = true;
    playlistPanel.error = '';
    playlistPanel.addError = '';
    if (!playlistPanel.playlists.length) playlistPanel.status = 'loading';
    pushPlaybackPlaylistPanel();
    if (!rpcReady) {
      finishPlaylistListFailure(seq, { reason: 'network' });
      return;
    }
    try {
      api.rpc.send('pet-playlists', { action: 'list', requestId: seq });
    } catch (error) {
      fileLog(`playlist list send failed ${String((error && error.message) || error)}`);
      finishPlaylistListFailure(seq, { reason: 'network' });
      return;
    }
    playlistListTimer = setTimeout(() => {
      playlistListTimer = null;
      if (disposed || seq !== playlistRequestSeq || playlistListPendingId !== seq) return;
      playlistListPendingId = 0;
      finishPlaylistListFailure(seq, { reason: 'timeout' });
    }, playlistsLib.LIST_TIMEOUT_MS);
  }

  function openPlaylistPanel() {
    const summary = lastKnownSnapshot || summarizeSnapshot(null);
    const songRef = playlistsLib.playlistSongRef(summary);
    if (!songRef) {
      sendPlaylistFeedback(false, '仅支持网易云音乐歌曲加入歌单');
      return;
    }
    if (playlistCapability.available === false) {
      sendPlaylistFeedback(false, playlistsLib.mapPlaylistFailure(playlistCapability.reason || 'unsupported'));
      return;
    }
    if (!rpcReady) {
      sendPlaylistFeedback(false, '正在连接 Folia，请稍后再试');
      return;
    }
    invalidatePlaylistRequests();
    playlistPanel.open = true;
    playlistPanel.songRef = songRef;
    playlistPanel.status = 'loading';
    playlistPanel.loading = false;
    playlistPanel.playlists = [];
    playlistPanel.error = '';
    playlistPanel.addingId = '';
    playlistPanel.addError = '';
    playlistPanel.requestId = playlistRequestSeq;
    updatePlaybackControlsLayout(true);
    if (playlistsLib.isPlaylistCacheFresh(playlistCache, Date.now())) {
      playlistPanel.status = 'ready';
      playlistPanel.playlists = playlistCache.playlists.map((item) => ({ ...item }));
      playlistPanel.loading = false;
      pushPlaybackPlaylistPanel();
      fileLog(`playlist panel open cached count=${playlistPanel.playlists.length}`);
      return;
    }
    pushPlaybackPlaylistPanel();
    fileLog(`playlist panel open songId=${songRef.songId}`);
    requestPlaylistList();
  }

  function closePlaylistPanel(reason = '') {
    if (!playlistPanel.open) return;
    const placement = playlistPanel.placement;
    invalidatePlaylistRequests();
    playlistPanel = createPlaylistPanelState(placement);
    if (!disposed && playbackControlsWin && !playbackControlsWin.isDestroyed()) {
      updatePlaybackControlsLayout(true);
      pushPlaybackPlaylistPanel();
    }
    if (reason) fileLog(`playlist panel closed reason=${reason}`);
  }

  function togglePlaylistPanel() {
    if (playlistPanel.open) {
      closePlaylistPanel('toggle');
      return;
    }
    openPlaylistPanel();
  }

  function refreshPlaylistPanel() {
    if (!playlistPanel.open || playlistPanel.addingId) return;
    requestPlaylistList();
  }

  function handlePlaylistAddFailure(seq, info, alreadyCleared = false) {
    if (!alreadyCleared && seq !== playlistAddPendingId) return;
    playlistAddPendingId = 0;
    clearPlaylistAddTimer();
    const failure = info && typeof info === 'object' ? info : {};
    const message = playlistsLib.mapPlaylistFailure({
      reason: failure.reason,
      remoteCode: failure.remoteCode,
    });
    if (isPlaylistAuthReason(failure.reason)) playlistCache = null;
    else if (playlistCache) playlistCache = { ...playlistCache, fetchedAt: 0 };
    if (playlistPanel.open) {
      playlistPanel.addingId = '';
      playlistPanel.addError = message;
      pushPlaybackPlaylistPanel();
    }
    sendPlaylistFeedback(false, message, 'error');
    fileLog(
      `playlist add failed seq=${seq} reason=${String(failure.reason || '')} code=${failure.remoteCode === undefined ? '' : failure.remoteCode}`,
    );
  }

  function addPlaylistSong(payload) {
    if (!playlistPanel.open || playlistPanel.status !== 'ready' || playlistPanel.loading || playlistPanel.addingId) return;
    const info = payload && typeof payload === 'object' ? payload : {};
    const playlistId = playlistsLib.normalizeId(info.playlistId);
    if (!playlistId) return;
    const target = playlistPanel.playlists.find((item) => item.id === playlistId);
    if (!target) return;
    const summary = lastKnownSnapshot || summarizeSnapshot(null);
    if (!playlistPanel.songRef || !playlistsLib.playlistMatchesSummary(playlistPanel.songRef, summary) || !playlistsLib.canAddSummaryToPlaylist(summary)) {
      closePlaylistPanel('song-changed');
      sendPlaylistFeedback(false, '歌曲已切换，请重新打开歌单面板');
      return;
    }
    if (!rpcReady) {
      playlistPanel.addError = '正在连接 Folia，请稍后再试';
      pushPlaybackPlaylistPanel();
      sendPlaylistFeedback(false, playlistPanel.addError, 'error');
      return;
    }
    playlistAddSeq += 1;
    const seq = playlistAddSeq;
    playlistAddPendingId = seq;
    playlistPanel.addingId = playlistId;
    playlistPanel.addError = '';
    pushPlaybackPlaylistPanel();
    clearPlaylistAddTimer();
    try {
      api.rpc.send('pet-playlists', {
        action: 'add',
        requestId: seq,
        playlistId,
        songId: playlistPanel.songRef.songId,
        playlistName: target.name,
      });
    } catch (error) {
      fileLog(`playlist add send failed ${String((error && error.message) || error)}`);
      handlePlaylistAddFailure(seq, { reason: 'network' });
      return;
    }
    playlistAddTimer = setTimeout(() => {
      playlistAddTimer = null;
      if (disposed || playlistAddPendingId !== seq || !playlistPanel.open) return;
      playlistAddPendingId = 0;
      if (playlistPanel.addingId === playlistId) playlistPanel.addingId = '';
      // 超时不能证明外部写入没发生，提示用户先确认再重试，避免重复操作。
      playlistPanel.addError = '操作超时，歌曲可能已加入，请先到歌单确认再重试';
      pushPlaybackPlaylistPanel();
      sendPlaylistFeedback(false, playlistPanel.addError, 'error');
      fileLog(`playlist add timeout seq=${seq} playlist=${playlistId}`);
    }, playlistsLib.ADD_TIMEOUT_MS);
  }

  function handlePlaylistActionResult(payload) {
    const info = payload && typeof payload === 'object' ? payload : {};
    const action = String(info.action || '');
    if (action === 'list') {
      const seq = Number(info.requestId);
      if (!Number.isFinite(seq) || seq !== playlistListPendingId) return { ok: true };
      playlistListPendingId = 0;
      clearPlaylistListTimer();
      if (info.ok !== true) {
        finishPlaylistListFailure(seq, { reason: info.reason, remoteCode: info.remoteCode });
        return { ok: true };
      }
      const playlists = playlistsLib.normalizeUserPlaylists(info.playlists || []);
      playlistCache = playlistsLib.createPlaylistCacheEntry(info.accountKey, playlists, Date.now());
      if (seq === playlistRequestSeq && playlistPanel.open) {
        playlistPanel.status = 'ready';
        playlistPanel.loading = false;
        playlistPanel.playlists = playlists;
        playlistPanel.error = '';
        playlistPanel.addError = '';
        playlistPanel.updatedAt = Date.now();
        pushPlaybackPlaylistPanel();
      }
      fileLog(`playlist list ok seq=${seq} count=${playlists.length}`);
      return { ok: true };
    }
    if (action === 'add') {
      const seq = Number(info.requestId);
      if (!Number.isFinite(seq) || seq !== playlistAddPendingId) return { ok: true };
      const playlistAddIdForResult = playlistPanel.addingId;
      const playlistAddTarget = playlistPanel.playlists.find((item) => item.id === playlistAddIdForResult);
      playlistAddPendingId = 0;
      clearPlaylistAddTimer();
      if (info.ok !== true) {
        if (info.reason === 'duplicate') {
          playlistPanel.addingId = '';
          const duplicateMessage = playlistsLib.playlistDuplicateMessage(playlistAddTarget ? playlistAddTarget.name : '');
          if (playlistPanel.open) closePlaylistPanel('duplicate');
          sendPlaylistFeedback(true, duplicateMessage, 'info');
          fileLog(`playlist add duplicate seq=${seq} playlist=${playlistAddIdForResult}`);
          return { ok: true };
        }
        handlePlaylistAddFailure(seq, { reason: info.reason, remoteCode: info.remoteCode }, true);
        return { ok: true };
      }
      const playlistId = playlistPanel.addingId;
      const target = playlistPanel.playlists.find((item) => item.id === playlistId);
      const addedSongId = playlistPanel.songRef ? playlistPanel.songRef.songId : '';
      playlistPanel.addingId = '';
      if (playlistCache) playlistCache = { ...playlistCache, fetchedAt: 0 };
      const message = playlistsLib.playlistAddedMessage(target ? target.name : '');
      if (playlistPanel.open) closePlaylistPanel('added');
      sendPlaylistFeedback(true, message);
      fileLog(`playlist add ok seq=${seq} playlist=${playlistId} song=${addedSongId}`);
      return { ok: true };
    }
    return { ok: true };
  }

  // 0.9.9：Folia 0.8.3+ 的网易云音源模组可能比桌宠晚就绪；渲染层会自动重探并回传能力变化。
  function handlePlaylistCapability(payload) {
    const info = payload && typeof payload === 'object' ? payload : {};
    const wasChecked = playlistCapability.checked === true;
    const wasAvailable = playlistCapability.available !== false;
    const previousReason = playlistCapability.reason;
    const reason = String(info.reason || '');
    playlistCapability = {
      checked: true,
      available: info.available === true,
      reason,
    };
    const nowAvailable = playlistCapability.available;
    if (!nowAvailable && playlistPanel.open) closePlaylistPanel('unsupported');
    if (nowAvailable && wasChecked && !wasAvailable) {
      // 音源从不可用恢复时丢弃旧缓存与错误文案，下一次打开按当前账号重新读取。
      playlistCache = null;
      if (playlistPanel.open) {
        playlistPanel.error = '';
        playlistPanel.addError = '';
        playlistPanel.status = 'idle';
      }
    }
    if (!disposed) updatePlaybackControlsUI(lastKnownSnapshot, true);
    const changed = !wasChecked || wasAvailable !== nowAvailable || previousReason !== reason;
    fileLog(`playlist capability available=${nowAvailable} reason=${reason} changed=${changed}`);
    return { ok: true };
  }

  function buildPlaybackMenu() {
    const snapshot = lastKnownSnapshot || summarizeSnapshot(null);
    ensurePlaybackDetailsForSnapshot(snapshot, true);
    const playing = snapshot.state === 'playing';
    const title = String(snapshot.song || '').trim();
    const shortTitle = title.length > 12 ? `${title.slice(0, 11)}…` : title;
    const canLike = playbackDetails.likeReady && playbackDetails.canLike;
    return {
      label: shortTitle ? `播放控制 · ${shortTitle}` : '播放控制',
      submenu: [
        {
          label: '上一曲',
          click: () => dispatchPlaybackAction('previous', 'menu'),
        },
        {
          label: playing ? '暂停' : '播放',
          click: () => dispatchPlaybackAction('toggle', 'menu'),
        },
        {
          label: '下一曲',
          click: () => dispatchPlaybackAction('next', 'menu'),
        },
        { type: 'separator' },
        {
          label: playbackDetails.liked ? '取消收藏当前歌曲' : '收藏当前歌曲',
          enabled: Boolean(title && canLike),
          click: () => dispatchPlaybackAction('like', 'menu'),
        },
        {
          label: '打乱队列',
          click: () => dispatchPlaybackAction('shuffle', 'menu'),
        },
        { type: 'separator' },
        {
          label: '悬浮播放控制条',
          type: 'checkbox',
          checked: config.playbackControls,
          click: (item) => {
            fileLog(`menu playbackControls ${config.playbackControls} -> ${item.checked}`);
            setPlaybackControls(item.checked);
          },
        },
      ],
    };
  }

  function sendToPlaybackControls(channel, payload) {
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
    if (playbackControlsWin.webContents.isLoading()) return;
    try {
      playbackControlsWin.webContents.send(channel, payload);
    } catch (error) {
      api.log.warn('发送播放控制条消息失败', error);
    }
  }

  function playbackControlsLayout() {
    const width = playbackControlsLib.WIDTH;
    const height = playbackControlsLib.HEIGHT;
    if (!win || win.isDestroyed()) {
      return { x: 0, y: 0, width, height, side: 'bottom' };
    }
    const petBounds = win.getBounds();
    const area = displayWorkAreaFor(petBounds);
    let bubbleBounds = null;
    if (bubbleWin && !bubbleWin.isDestroyed() && bubbleWin.isVisible()) {
      try {
        bubbleBounds = bubbleWin.getBounds();
      } catch {
        bubbleBounds = null;
      }
    }
    return playbackControlsLib.positionPlaybackControls({
      petBounds,
      area,
      bubbleBounds,
      preference: config.playbackControlsPosition,
      gap: PLAYBACK_CONTROLS_GAP,
    });
  }

  function currentPlaybackControlsLayout() {
    const base = playbackControlsLayout();
    if (!playlistPanel.open) return { base, layout: base, placement: 'up' };
    let area;
    try {
      area = displayWorkAreaFor({ x: base.x, y: base.y, width: base.width, height: base.height });
    } catch {
      area = { x: 0, y: 0, width: 1280, height: 720 };
    }
    const expanded = playbackControlsLib.expandPlaybackControlsLayout(base, {
      panelHeight: playbackControlsLib.PANEL_MAX_HEIGHT,
      area,
    });
    return { base, layout: { ...base, ...expanded }, placement: expanded.placement };
  }

  function updatePlaybackControlsLayout(force = false) {
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
    const computed = currentPlaybackControlsLayout();
    const layout = computed.layout;
    const placement = playlistPanel.open ? computed.placement : 'up';
    const placementChanged = playlistPanel.open && playlistPanel.placement !== placement;
    if (playlistPanel.open) playlistPanel.placement = placement;
    const key = `${layout.x},${layout.y},${layout.width},${layout.height},${layout.side || ''},${playlistPanel.open ? placement : ''}`;
    if (!force && key === playbackControlsLastLayoutKey) {
      if (placementChanged) pushPlaybackPlaylistPanel();
      return;
    }
    playbackControlsLastLayoutKey = key;
    try {
      playbackControlsWin.setBounds({
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      });
    } catch (error) {
      api.log.warn('设置播放控制条位置失败', error);
    }
    if (placementChanged) pushPlaybackPlaylistPanel();
  }

  function schedulePlaybackControlsUpdate() {
    if (playbackControlsLayoutTimer) return;
    playbackControlsLayoutTimer = setTimeout(() => {
      playbackControlsLayoutTimer = null;
      if (disposed) return;
      updatePlaybackControlsLayout(true);
    }, 16);
  }

  function updatePlaybackControlsUI(snapshot, force = false) {
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
    if (playbackControlsWin.webContents.isLoading()) return;
    const summary = snapshot && typeof snapshot === 'object' ? snapshot : summarizeSnapshot(null);
    const playing = summary.state === 'playing';
    const song = String(summary.song || '');
    const artist = String(summary.artist || '');
    const songKey = songKeyOfSnapshot(summary);
    ensurePlaybackDetailsForSnapshot(summary, true);
    ensurePlaybackCoverForSnapshot(summary);
    pushPlaybackControlsCover(summary);
    const now = Date.now();
    const duration = Math.max(0, Number(summary.duration) || 0);
    const position = Math.max(0, Number(summary.position) || 0);
    const mood = moodEngine.getState();
    const moodActive = Boolean(mood && mood.active && playing);
    const playlistControl = updatePlaybackPlaylistControl(summary);
    const payload = {
      playing,
      state: ['playing', 'paused', 'stopped'].includes(summary.state) ? summary.state : 'stopped',
      song,
      artist,
      style: normalizePlaybackControlsStyle(config.playbackControlsStyle),
      position,
      duration,
      mood: mood
        ? {
            active: moodActive,
            id: moodActive ? mood.id : 'none',
            label: moodActive ? mood.label : '',
            color: moodActive ? mood.color : '#ffffff',
            accent: moodActive ? mood.accent : '#ffffff',
            bpm: moodActive ? mood.bpm : 0,
          }
        : null,
      liked: playbackDetails.songKey === songKey ? playbackDetails.liked : false,
      canLike: playbackDetails.songKey === songKey && playbackDetails.likeReady && playbackDetails.canLike,
      likeReady: playbackDetails.songKey === songKey && playbackDetails.likeReady,
      canPlaylist: playlistControl.canPlaylist,
      playlistLabel: playlistControl.playlistLabel,
    };
    const key = JSON.stringify({
      playing: payload.playing,
      state: payload.state,
      song: payload.song,
      artist: payload.artist,
      style: payload.style,
      duration: Math.round(payload.duration * 10),
      mood: payload.mood ? [payload.mood.active, payload.mood.id, payload.mood.label, payload.mood.color, payload.mood.bpm] : null,
      liked: payload.liked,
      canLike: payload.canLike,
      likeReady: payload.likeReady,
      canPlaylist: payload.canPlaylist,
      playlistLabel: payload.playlistLabel,
    });
    const periodic = playbackControlsVisible && playing && now - playbackControlsLastUiSentAt >= PLAYBACK_CONTROLS_UI_MIN_MS;
    if (!force && key === playbackControlsLastUiKey && !periodic) return;
    if (!force && key === playbackControlsLastUiKey && periodic) {
      // 播放中只在进度变化足够明显时更新，保持进度条平滑又不过度发送。
      const lastPosition = Number(playbackControlsLastUiPosition) || 0;
      if (Math.abs(payload.position - lastPosition) < 0.2) return;
    }
    playbackControlsLastUiKey = key;
    playbackControlsLastUiPosition = position;
    playbackControlsLastUiSentAt = now;
    sendToPlaybackControls('desktop-controls:state', payload);
  }

  function isCursorOverPlaybackControlsTarget() {
    try {
      const cursor = screen.getCursorScreenPoint();
      const inside = (bounds, pad) =>
        bounds &&
        cursor.x >= bounds.x - pad &&
        cursor.x <= bounds.x + bounds.width + pad &&
        cursor.y >= bounds.y - pad &&
        cursor.y <= bounds.y + bounds.height + pad;
      if (win && !win.isDestroyed() && win.isVisible() && inside(win.getBounds(), 8)) return true;
      if (
        playbackControlsVisible &&
        playbackControlsWin &&
        !playbackControlsWin.isDestroyed() &&
        playbackControlsWin.isVisible() &&
        inside(playbackControlsWin.getBounds(), 10)
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  function showPlaybackControls() {
    if (disposed || !playbackControlsWin || playbackControlsWin.isDestroyed() || !playbackControlsReady) return;
    if (playbackControlsHideTimer) {
      clearTimeout(playbackControlsHideTimer);
      playbackControlsHideTimer = null;
    }
    updatePlaybackControlsLayout(true);
    const wasVisible = playbackControlsVisible;
    if (!playbackControlsWin.isVisible()) {
      sendToPlaybackControls('desktop-controls:visibility', { visible: true });
      try {
        playbackControlsWin.showInactive();
      } catch (error) {
        api.log.warn('显示播放控制条失败', error);
        return;
      }
      playbackControlsVisible = true;
    } else if (!playbackControlsVisible) {
      playbackControlsVisible = true;
      sendToPlaybackControls('desktop-controls:visibility', { visible: true });
    }
    if (!wasVisible) {
      updatePlaybackControlsUI(lastKnownSnapshot, true);
    }
    requestPlaybackDetails();
  }

  function hidePlaybackControls(options = {}) {
    const immediate = Boolean(options && options.immediate);
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) {
      playbackControlsVisible = false;
      resetPlaylistPanelState();
      return;
    }
    if (playlistPanel.open) closePlaylistPanel('controls-hidden');
    if (!playbackControlsVisible) {
      if (immediate && playbackControlsWin.isVisible()) {
        try {
          playbackControlsWin.hide();
        } catch {
          // 忽略隐藏失败
        }
      }
      return;
    }
    playbackControlsVisible = false;
    sendToPlaybackControls('desktop-controls:visibility', { visible: false });
    if (playbackControlsHideTimer) {
      clearTimeout(playbackControlsHideTimer);
      playbackControlsHideTimer = null;
    }
    if (immediate) {
      try {
        playbackControlsWin.hide();
      } catch {
        // 忽略隐藏失败
      }
      return;
    }
    playbackControlsHideTimer = setTimeout(() => {
      playbackControlsHideTimer = null;
      if (playbackControlsVisible) return;
      if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
      try {
        playbackControlsWin.hide();
      } catch {
        // 忽略隐藏失败
      }
    }, PLAYBACK_CONTROLS_HIDE_FADE_MS);
  }

  function updatePlaybackControlsVisibility(force = false) {
    if (disposed || !playbackControlsWin || playbackControlsWin.isDestroyed() || !playbackControlsReady) return;
    const now = Date.now();
    const available = Boolean(
      win &&
        !win.isDestroyed() &&
        win.isVisible() &&
        config.visible &&
        config.playbackControls &&
        !config.locked,
    );
    if (!available) {
      playbackControlsHideAt = 0;
      playbackControlsLastPlaying = false;
      playbackControlsInteracting = false;
      hidePlaybackControls({ immediate: true });
      return;
    }
    if (playbackControlsInteracting || playlistPanel.open) {
      // 歌单面板打开时（包括键盘打开、光标暂时移出窗口）不自动隐藏，避免面板被 1.5 秒计时连带关闭。
      playbackControlsHideAt = 0;
      showPlaybackControls();
      return;
    }
    const snapshot = lastKnownSnapshot || summarizeSnapshot(null);
    const playing = snapshot.state === 'playing';
    const songKey = snapshot.song ? `${snapshot.song}\u0000${snapshot.artist || ''}` : '';
    const mode = normalizePlaybackControlsMode(config.playbackControlsMode);
    if (mode === 'auto') {
      if ((playing && !playbackControlsLastPlaying) || (songKey && songKey !== playbackControlsLastSongKey)) {
        playbackControlsPeekUntil = now + PLAYBACK_CONTROLS_PEEK_MS;
      }
    }
    playbackControlsLastPlaying = playing;
    playbackControlsLastSongKey = songKey;
    if (force) playbackControlsHideAt = 0;

    if (mode === 'always') {
      playbackControlsHideAt = 0;
      showPlaybackControls();
      return;
    }
    if (isCursorOverPlaybackControlsTarget()) {
      playbackControlsHideAt = 0;
      showPlaybackControls();
      return;
    }
    if (mode === 'auto' && now < playbackControlsPeekUntil) {
      playbackControlsHideAt = 0;
      showPlaybackControls();
      return;
    }
    if (playbackControlsVisible) {
      if (!playbackControlsHideAt) playbackControlsHideAt = now + PLAYBACK_CONTROLS_HOVER_OUTSIDE_MS;
      if (now >= playbackControlsHideAt) {
        playbackControlsHideAt = 0;
        hidePlaybackControls();
      }
    } else {
      playbackControlsHideAt = 0;
    }
  }

  function syncPlaybackControls(options = {}) {
    if (disposed) return;
    lastKnownSnapshot = readSnapshot();
    if (
      playlistPanel.open &&
      (!playlistPanel.songRef ||
        !playlistsLib.playlistMatchesSummary(playlistPanel.songRef, lastKnownSnapshot) ||
        !playlistsLib.canAddSummaryToPlaylist(lastKnownSnapshot))
    ) {
      closePlaylistPanel('song-changed');
    }
    ensurePlaybackDetailsForSnapshot(lastKnownSnapshot, false);
    if (!playbackControlsWin || playbackControlsWin.isDestroyed()) return;
    updatePlaybackControlsLayout(true);
    updatePlaybackControlsUI(lastKnownSnapshot, Boolean(options.force));
    updatePlaybackControlsVisibility(Boolean(options.force));
    if (playbackControlsVisible) requestPlaybackDetails();
  }

  function createPlaybackControlsWindow() {
    if (playbackControlsWin && !playbackControlsWin.isDestroyed()) return playbackControlsWin;
    const layout = playbackControlsLayout();
    playbackControlsWin = new BrowserWindow({
      x: layout.x,
      y: layout.y,
      width: layout.width,
      height: layout.height,
      title: '桌面宠物 · 播放控制',
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: config.alwaysOnTop,
      // Windows 上 focusable:false（WS_EX_NOACTIVATE）会让真实鼠标点击无法激活窗口并落进按钮事件；
      // 控制条是交互窗口，必须可聚焦；仍保留 showInactive()，单纯显示时不抢焦点。
      focusable: true,
      acceptFirstMouse: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'controls-preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    if (config.alwaysOnTop) playbackControlsWin.setAlwaysOnTop(true, 'normal');
    try {
      playbackControlsWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      // 某些桌面环境不支持，忽略即可
    }
    try {
      playbackControlsWin.setMenuBarVisibility(false);
      playbackControlsWin.setMenu(null);
    } catch {
      // 忽略
    }
    playbackControlsReady = false;
    playbackControlsVisible = false;
    playbackControlsInteracting = false;
    playbackControlsLastUiKey = '';
    playbackControlsLastLayoutKey = '';
    playbackControlsLastUiSentAt = 0;
    playbackControlsWin.on('closed', () => {
      playbackControlsWin = null;
      playbackControlsReady = false;
      playbackControlsVisible = false;
      playbackControlsInteracting = false;
      playbackControlsLastUiKey = '';
      playbackControlsLastLayoutKey = '';
      playbackControlsLastUiSentAt = 0;
      playbackControlsCoverLastSentRev = -1;
      resetPlaylistPanelState();
      clearAuxWindowReload('controls');
    });
    playbackControlsWin.webContents.on('did-finish-load', () => {
      if (disposed || !playbackControlsWin || playbackControlsWin.isDestroyed()) return;
      playbackControlsReady = true;
      playbackControlsInteracting = false;
      playbackControlsLastUiKey = '';
      playbackControlsLastUiSentAt = 0;
      playbackControlsCoverLastSentRev = -1;
      resetPlaylistPanelState();
      lastKnownSnapshot = readSnapshot();
      updatePlaybackControlsLayout(true);
      updatePlaybackControlsUI(lastKnownSnapshot, true);
      pushPlaybackPlaylistPanel();
      fileLog(`playback controls did-finish-load bounds=${JSON.stringify(playbackControlsWin.getBounds())}`);
      syncPlaybackControls({ force: true });
    });
    playbackControlsWin.webContents.on('render-process-gone', (_event, details) => {
      playbackControlsReady = false;
      playbackControlsVisible = false;
      playbackControlsInteracting = false;
      playbackControlsLastUiKey = '';
      playbackControlsLastUiSentAt = 0;
      playbackControlsCoverLastSentRev = -1;
      resetPlaylistPanelState();
      try {
        if (playbackControlsWin && !playbackControlsWin.isDestroyed()) playbackControlsWin.hide();
      } catch {
        // 忽略隐藏失败
      }
      fileLog(`playback controls render-process-gone ${JSON.stringify(details)}`);
      // 隐藏后按限频策略自动重载；加载完成时 did-finish-load 会重新同步当前歌曲与可见性。
      scheduleAuxWindowReload('controls', () => playbackControlsWin, details);
    });
    playbackControlsWin.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) fileLog(`playback controls console[${level}] ${message}`);
    });
    playbackControlsWin.loadFile(path.join(__dirname, 'controls.html')).catch((error) => {
      fileLog(`playback controls load failed ${String((error && error.message) || error)}`);
    });
    return playbackControlsWin;
  }

  // ---------- 右键菜单 ----------

  function showContextMenu(point) {
    if (!win || win.isDestroyed()) return;
    roamBlocked = true;
    if (roamState) cancelRoam('menu');
    menuOpen = true;
    const nextSkin = nextSkinId(config.skin);
    const nextSize = nextSizePreset(config.size);
    const now = Date.now();
    const growInfo = growthLib.growthSummary(growth, now);
    const interactionMenu = config.skin === 'xiaohe' || config.skin === 'lulu'
      ? {
          label: config.skin === 'xiaohe' ? '和小核互动' : '和噜噜互动',
          submenu: [
            {
              label: '摸摸头',
              click: () => triggerInteraction('pat', 'menu'),
            },
            {
              label: '喂个橘子',
              click: () => triggerInteraction('orange', 'menu'),
            },
            {
              label: '泡个澡',
              click: () => triggerInteraction('bath', 'menu'),
            },
            {
              label: '随机表情动作',
              click: () => triggerRandomEmote('menu'),
            },
            { type: 'separator' },
            {
              label: restMode ? '结束歇息' : '陪我歇会儿',
              click: () => setRestMode(!restMode),
            },
            { type: 'separator' },
            {
              label: '自主行为',
              type: 'checkbox',
              checked: config.autonomousBehavior,
              click: (item) => {
                fileLog(`menu autonomousBehavior ${config.autonomousBehavior} -> ${item.checked}`);
                setAutonomousBehavior(item.checked);
              },
            },
            {
              label: '偶尔冒泡',
              type: 'checkbox',
              checked: config.autonomousBubble,
              click: (item) => {
                fileLog(`menu autonomousBubble ${config.autonomousBubble} -> ${item.checked}`);
                setAutonomousBubble(item.checked);
              },
            },
          ],
        }
      : null;
    const items = [
      { label: `${skinLabel(config.skin)} · ${growInfo.label}`, enabled: false },
    ];
    // 常用操作直接放顶层，一次点击就生效；内置形象（小核 / 噜噜）的互动与自主开关收进一个子菜单，控制原生菜单总高度避免被屏幕裁切。
    items.push(
      {
        label: `切换为「${skinLabel(nextSkin)}」`,
        click: () => {
          fileLog(`menu switch-skin ${config.skin} -> ${nextSkin}`);
          setSkin(nextSkin);
        },
      },
      {
        label: '桌宠设置中心…',
        click: () => {
          fileLog('menu manage-skins settings-center');
          openManagerWindow('settings');
        },
      },
      {
        label: '听歌陪伴周报…',
        click: () => {
          fileLog('menu open listening report');
          openManagerWindow('listening');
        },
      },
      buildPlaybackMenu(),
      {
        label: '歌词气泡',
        type: 'checkbox',
        checked: config.lyricBubble,
        click: (item) => setLyricBubble(item.checked),
      },
      {
        label: '歌词带气泡底色',
        type: 'checkbox',
        checked: config.lyricDisplay === 'bubble',
        click: (item) => setLyricDisplay(item.checked ? 'bubble' : 'transparent'),
      },
      ...(config.skin === 'xiaohe'
        ? [{
            label: '小核 3D 形象',
            type: 'checkbox',
            checked: config.xiaohe3d,
            click: (item) => {
              fileLog(`menu xiaohe3d ${config.xiaohe3d} -> ${item.checked}`);
              setXiaohe3d(item.checked);
            },
          }]
        : config.skin === 'lulu'
          ? [
              {
                label: '噜噜 3D 形象',
                type: 'checkbox',
                checked: config.lulu3d,
                click: (item) => {
                  fileLog(`menu lulu3d ${config.lulu3d} -> ${item.checked}`);
                  setLulu3d(item.checked);
                },
              },
              {
                label: `噜噜换装（${outfitsLib.outfitLabel(config.luluOutfit)}）`,
                submenu: [
                  ...outfitsLib.OUTFITS.map((outfit) => ({
                    label: outfit.label,
                    type: 'checkbox',
                    checked: config.luluOutfit === outfit.id,
                    click: () => {
                      fileLog(`menu luluOutfit ${config.luluOutfit} -> ${outfit.id}`);
                      setLuluOutfit(outfit.id, { reason: 'menu' });
                    },
                  })),
                  { type: 'separator' },
                  {
                    label: '自动轮换造型',
                    type: 'checkbox',
                    checked: config.luluAutoOutfit,
                    click: (item) => {
                      fileLog(`menu luluAutoOutfit ${config.luluAutoOutfit} -> ${item.checked}`);
                      setLuluAutoOutfit(item.checked);
                    },
                  },
                  {
                    label: `自动轮换间隔（每 ${config.luluOutfitIntervalMin} 分钟）`,
                    submenu: outfitsLib.AUTO_INTERVALS.map((minutes) => ({
                      label: `每 ${minutes} 分钟`,
                      type: 'radio',
                      checked: config.luluOutfitIntervalMin === minutes,
                      click: () => {
                        fileLog(`menu luluOutfitIntervalMin ${config.luluOutfitIntervalMin} -> ${minutes}`);
                        setLuluOutfitIntervalMin(minutes);
                      },
                    })),
                  },
                  { type: 'separator' },
                  { label: weatherMenuLabel(), enabled: false },
                  { label: '天气数据：Open-Meteo · 定位：ip.sb / BigDataCloud', enabled: false },
                  {
                    label: '天气联动换装',
                    type: 'checkbox',
                    checked: config.weatherLink,
                    click: (item) => {
                      fileLog(`menu weatherLink ${config.weatherLink} -> ${item.checked}`);
                      setWeatherLink(item.checked);
                    },
                  },
                  {
                    label: '立即刷新定位与天气',
                    click: () => {
                      fileLog('menu weather refresh');
                      refreshWeather('menu', { forceLocation: true }).catch((error) => {
                        fileLog(`weather refresh rejected reason=menu error=${String((error && error.message) || error)}`);
                      });
                    },
                  },
                ],
              },
            ]
          : []),
      ...(interactionMenu ? [interactionMenu] : []),
      {
        label: `节拍律动（强度 ${config.beatIntensity}）`,
        type: 'checkbox',
        checked: config.beatReactive,
        click: (item) => {
          fileLog(`menu beatReactive ${config.beatReactive} -> ${item.checked}`);
          setBeatReactive(item.checked);
        },
      },
      {
        label: '桌面散步',
        type: 'checkbox',
        checked: config.desktopRoam,
        click: (item) => {
          fileLog(`menu desktopRoam ${config.desktopRoam} -> ${item.checked}`);
          setDesktopRoam(item.checked);
        },
      },
      { type: 'separator' },
      {
        label: '鼠标穿透',
        type: 'checkbox',
        checked: config.locked,
        click: (item) => setLocked(item.checked),
      },
      {
        label: '窗口置顶',
        type: 'checkbox',
        checked: config.alwaysOnTop,
        click: (item) => setAlwaysOnTop(item.checked),
      },
      {
        label: `大小：${config.size}px → ${nextSize}px`,
        click: () => {
          fileLog(`menu cycle-size ${config.size} -> ${nextSize}`);
          setSize(nextSize);
        },
      },
      { type: 'separator' },
      { label: '隐藏桌宠', click: () => setVisible(false) },
      { type: 'separator' },
      { label: `桌面宠物 v${MOD_VERSION}`, enabled: false },
    );
    const menu = Menu.buildFromTemplate(items);
    // 持有引用直到下一次打开，避免菜单对象在显示期间失去引用。
    activeMenu = menu;
    menu.once('menu-will-close', () => {
      menuOpen = false;
      roamBlocked = true;
      if (activeMenu === menu) activeMenu = null;
    });
    const popupOptions = { window: win };
    // Electron 的 popup x/y 为窗口内坐标（与当前鼠标位置语义一致）；调用方传入窗口内点击点。
    if (
      point &&
      Number.isFinite(Number(point.x)) &&
      Number.isFinite(Number(point.y))
    ) {
      popupOptions.x = Math.round(Number(point.x));
      popupOptions.y = Math.round(Number(point.y));
    }
    const at = popupOptions.x === undefined ? 'cursor' : `${popupOptions.x},${popupOptions.y}`;
    fileLog(`menu open skin=${config.skin} at=${at}`);
    try {
      menu.popup(popupOptions);
    } catch (error) {
      activeMenu = null;
      menuOpen = false;
      fileLog(`menu popup failed ${String((error && error.message) || error)}`);
      api.log.warn('打开桌宠右键菜单失败', error);
    }
  }

  function commandResult(command) {
    const now = Date.now();
    return {
      ok: true,
      command,
      ...config,
      position: config.position ? { ...config.position } : null,
      roam: roamSnapshot(),
      rest: restMode,
      luluOutfitLabel: outfitsLib.outfitLabel(config.luluOutfit),
      weather: buildWeatherState(now),
      skinLabel: skinLabel(config.skin),
      growth: growthLib.growthSummary(growth, now),
      beat: config.beatReactive ? beatEngine.snapshot(now) : beatLib.emptySnapshot(),
    };
  }

  function handleCommand(name, arg) {
    switch (name) {
      case 'toggle-visible':
        setVisible(!config.visible);
        return commandResult(name);
      case 'set-visible':
        setVisible(arg);
        return commandResult(name);
      case 'toggle-lock':
        setLocked(!config.locked);
        return commandResult(name);
      case 'set-lock':
        setLocked(arg);
        return commandResult(name);
      case 'toggle-top':
        setAlwaysOnTop(!config.alwaysOnTop);
        return commandResult(name);
      case 'set-skin':
        setSkin(arg);
        return commandResult(name);
      case 'next-skin':
      case 'cycle-skin': {
        const next = nextSkinId(config.skin);
        setSkin(next);
        return commandResult(name);
      }
      case 'manage-settings':
        openManagerWindow('settings');
        return commandResult(name);
      case 'manage-skins':
        openManagerWindow('skins');
        return commandResult(name);
      case 'manage-listening':
        openManagerWindow('listening');
        return commandResult(name);
      case 'toggle-bubble':
        setLyricBubble(!config.lyricBubble);
        return commandResult(name);
      case 'set-bubble':
        setLyricBubble(arg);
        return commandResult(name);
      case 'set-lyric-font-size':
        setLyricFontSize(arg);
        return commandResult(name);
      case 'set-lyric-display':
        setLyricDisplay(arg);
        return commandResult(name);
      case 'set-lyric-color':
        setLyricColor(arg);
        return commandResult(name);
      case 'bubble-sync': {
        const payload = arg && typeof arg === 'object' ? arg : {};
        const kind = payload.kind === 'song' ? 'song' : 'lyric';
        const text = String(payload.text || '').trim();
        bubbleOverlayState = {
          visible: payload.visible !== false && Boolean(text),
          text,
          kind,
        };
        updateBubbleOverlay();
        return { ok: true };
      }
      case 'toggle-lulu3d':
        setLulu3d(!config.lulu3d);
        return commandResult(name);
      case 'set-lulu3d':
        setLulu3d(arg);
        return commandResult(name);
      case 'toggle-xiaohe3d':
        setXiaohe3d(!config.xiaohe3d);
        return commandResult(name);
      case 'set-xiaohe3d':
        setXiaohe3d(arg);
        return commandResult(name);
      case 'set-lulu-outfit': {
        const outfit = arg && typeof arg === 'object' ? arg.outfit || arg.id : arg;
        const reason = arg && typeof arg === 'object' && arg.reason ? String(arg.reason) : 'command';
        setLuluOutfit(outfit, { reason });
        return commandResult(name);
      }
      case 'toggle-auto-outfit':
        setLuluAutoOutfit(!config.luluAutoOutfit);
        return commandResult(name);
      case 'set-auto-outfit':
        setLuluAutoOutfit(arg);
        return commandResult(name);
      case 'set-outfit-interval':
        setLuluOutfitIntervalMin(arg);
        return commandResult(name);
      case 'set-weather-link':
        setWeatherLink(arg);
        return commandResult(name);
      case 'toggle-weather-link':
        setWeatherLink(!config.weatherLink);
        return commandResult(name);
      case 'refresh-weather':
        refreshWeather('command', { forceLocation: true }).catch((error) => {
          fileLog(`weather refresh rejected reason=command error=${String((error && error.message) || error)}`);
        });
        return commandResult(name);
      case 'toggle-autonomy':
        setAutonomousBehavior(!config.autonomousBehavior);
        return commandResult(name);
      case 'set-autonomy':
        setAutonomousBehavior(arg);
        return commandResult(name);
      case 'toggle-autobubble':
        setAutonomousBubble(!config.autonomousBubble);
        return commandResult(name);
      case 'set-autobubble':
        setAutonomousBubble(arg);
        return commandResult(name);
      case 'toggle-roam':
        setDesktopRoam(!config.desktopRoam);
        return commandResult(name);
      case 'set-roam':
        setDesktopRoam(arg);
        return commandResult(name);
      case 'interact': {
        const kind = typeof arg === 'string' ? arg : arg && arg.kind;
        const interaction = triggerInteraction(String(kind || ''), 'command');
        return { ...commandResult(name), interaction };
      }
      case 'set-size':
        setSize(arg);
        return commandResult(name);
      case 'pet-click': {
        const now = Date.now();
        if (now - lastClickProgressAt >= 800) {
          lastClickProgressAt = now;
          if (recordGrowth('click', now)) broadcast(true);
        }
        return commandResult(name);
      }
      case 'toggle-mood':
        setMoodLink(!config.moodLink);
        return commandResult(name);
      case 'set-mood':
        setMoodLink(arg);
        return commandResult(name);
      case 'set-mood-intensity':
        setMoodIntensity(arg);
        return commandResult(name);
      case 'playback-like':
        return { ...commandResult(name), ...dispatchPlaybackAction('like', 'command') };
      case 'toggle-beat':
        setBeatReactive(!config.beatReactive);
        return commandResult(name);
      case 'set-beat':
        setBeatReactive(arg);
        return commandResult(name);
      case 'growth-summary':
        return commandResult(name);
      case 'reset-position':
        resetPosition();
        return commandResult(name);
      case 'open-folia':
        focusMainWindow();
        return commandResult(name);
      case 'context-menu':
        showContextMenu(arg);
        return commandResult(name);
      case 'drag-start':
        dragStart(arg);
        return commandResult(name);
      case 'drag-move':
        dragMove(arg);
        return commandResult(name);
      case 'drag-end':
        dragEnd();
        return commandResult(name);
      case 'toggle-rest':
        setRestMode(!restMode);
        return commandResult(name);
      case 'set-rest':
        setRestMode(arg === true);
        return commandResult(name);
      case 'random-emote':
        triggerRandomEmote('command');
        return commandResult(name);
      case 'playback-previous':
        dispatchPlaybackAction('previous', 'command');
        return commandResult(name);
      case 'playback-next':
        dispatchPlaybackAction('next', 'command');
        return commandResult(name);
      case 'playback-toggle':
        dispatchPlaybackAction('toggle', 'command');
        return commandResult(name);
      case 'playback-shuffle':
        dispatchPlaybackAction('shuffle', 'command');
        return commandResult(name);
      case 'playback-action': {
        const action = typeof arg === 'string' ? arg : arg && arg.action;
        const result = dispatchPlaybackAction(action, 'command');
        return { ...commandResult(name), playback: result };
      }
      case 'set-playback-controls':
        setPlaybackControls(arg);
        return commandResult(name);
      case 'set-playback-controls-mode':
        setPlaybackControlsMode(arg);
        return commandResult(name);
      case 'set-playback-controls-position':
        setPlaybackControlsPosition(arg);
        return commandResult(name);
      case 'set-playback-controls-style':
        setPlaybackControlsStyle(arg);
        return commandResult(name);
      case 'status':
      case 'm0-status':
        return { ok: true, state: buildState() };
      default:
        return { ok: false, error: `unknown command: ${name}` };
    }
  }

  // ---------- 窗口创建 ----------

  // 渲染进程崩溃后限频自动重载；60 秒内最多自动重载 2 次，避免崩溃循环。
  function schedulePetReload(details) {
    if (disposed || isQuitting || !win || win.isDestroyed()) return false;
    const reason = String((details && details.reason) || '');
    if (reason === 'clean-exit') return false;
    if (dragState) dragState = null;
    const now = Date.now();
    petCrashReloadTimes = petCrashReloadTimes.filter((ts) => now - ts < PET_RELOAD_WINDOW_MS);
    if (petCrashReloadTimes.length >= PET_RELOAD_MAX) {
      fileLog(`pet reload suppressed reason=${reason} recent=${petCrashReloadTimes.length}`);
      api.log.warn('桌宠渲染进程连续异常，暂缓自动重载');
      return false;
    }
    petCrashReloadTimes.push(now);
    const attempt = petCrashReloadTimes.length;
    if (petReloadTimer) clearTimeout(petReloadTimer);
    petReloadTimer = setTimeout(() => {
      petReloadTimer = null;
      if (disposed || isQuitting || !win || win.isDestroyed()) return;
      try {
        if (win.webContents.isDestroyed()) return;
        fileLog(`pet reload attempt=${attempt} reason=${reason}`);
        win.webContents.reload();
      } catch (error) {
        api.log.warn('自动重载桌宠页面失败', error);
        fileLog(`pet reload failed ${String((error && error.message) || error)}`);
      }
    }, 600 * attempt);
    fileLog(`pet reload scheduled attempt=${attempt} delay=${600 * attempt} reason=${reason}`);
    return true;
  }

  // 辅助窗口（设置中心 / 播放控制条 / 歌词浮窗）同样做限频重载，避免一次崩溃后永久白板。
  function clearAuxWindowReload(key) {
    const state = auxWindowReloadState[key];
    if (!state) return;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    state.times = [];
  }

  function clearAllAuxWindowReloads() {
    for (const key of Object.keys(auxWindowReloadState)) clearAuxWindowReload(key);
  }

  function scheduleAuxWindowReload(key, getWindow, details) {
    const state = auxWindowReloadState[key];
    if (!state || disposed || isQuitting) return false;
    const target = typeof getWindow === 'function' ? getWindow() : null;
    if (!target || target.isDestroyed()) return false;
    const reason = String((details && details.reason) || '');
    if (reason === 'clean-exit') return false;
    const now = Date.now();
    state.times = state.times.filter((ts) => now - ts < AUX_RELOAD_WINDOW_MS);
    if (state.times.length >= AUX_RELOAD_MAX) {
      fileLog(`${state.label} reload suppressed reason=${reason} recent=${state.times.length}`);
      api.log.warn(`桌宠辅助窗口连续异常，暂缓自动重载：${state.label}`);
      return false;
    }
    state.times.push(now);
    const attempt = state.times.length;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = null;
      if (disposed || isQuitting) return;
      const current = getWindow();
      if (!current || current.isDestroyed()) return;
      try {
        if (!current.webContents || current.webContents.isDestroyed()) return;
        fileLog(`${state.label} reload attempt=${attempt} reason=${reason}`);
        current.webContents.reload();
      } catch (error) {
        api.log.warn(`自动重载辅助窗口失败：${state.label}`, error);
        fileLog(`${state.label} reload failed ${String((error && error.message) || error)}`);
      }
    }, 600 * attempt);
    fileLog(`${state.label} reload scheduled attempt=${attempt} delay=${600 * attempt} reason=${reason}`);
    return true;
  }

  // ---------- 歌词/歌名：透明侧边浮窗（不遮挡桌宠脸部，鼠标完全穿透） ----------

  function bubbleOverlayFontSize() {
    return clampSetting(
      config.lyricFontSize,
      LYRIC_FONT_SIZE_MIN,
      LYRIC_FONT_SIZE_MAX,
      LYRIC_FONT_SIZE_DEFAULT,
    );
  }

  function bubbleOverlayDisplay() {
    return normalizeLyricDisplay(config.lyricDisplay);
  }

  function bubbleOverlayColor() {
    return normalizeLyricColor(config.lyricColor);
  }

  function bubbleOverlayBeatSnapshot() {
    if (!config.beatReactive) return { active: false, pulse: 0, side: 1 };
    const snapshot = beatEngine.snapshot(Date.now());
    return {
      active: Boolean(snapshot.active),
      pulse: Math.max(0, Math.min(1, Number(snapshot.pulse) || 0)),
      side: snapshot.side < 0 ? -1 : 1,
    };
  }

  function pushBubbleOverlayBeat() {
    if (!bubbleWin || bubbleWin.isDestroyed()) return;
    if (!bubbleOverlayReady || bubbleWin.webContents.isDestroyed()) return;
    const beat = bubbleOverlayBeatSnapshot();
    const key = `${beat.active ? 1 : 0}|${beat.pulse.toFixed(2)}|${beat.side}`;
    if (key === bubbleOverlayBeatSent) return;
    bubbleOverlayBeatSent = key;
    bubbleWin.webContents.send('desktop-pet:lyric-overlay', { beat });
  }

  function startBubbleOverlayBeatLoop() {
    if (!config.beatReactive) {
      if (bubbleOverlayBeatTimer) {
        clearInterval(bubbleOverlayBeatTimer);
        bubbleOverlayBeatTimer = null;
      }
      bubbleOverlayBeatSent = '';
      pushBubbleOverlayBeat();
      return;
    }
    if (bubbleOverlayBeatTimer) return;
    pushBubbleOverlayBeat();
    bubbleOverlayBeatTimer = setInterval(pushBubbleOverlayBeat, BUBBLE_OVERLAY_BEAT_MS);
  }

  function stopBubbleOverlayBeatLoop() {
    if (bubbleOverlayBeatTimer) {
      clearInterval(bubbleOverlayBeatTimer);
      bubbleOverlayBeatTimer = null;
    }
    bubbleOverlayBeatSent = '';
  }

  function bubbleOverlayLayout() {
    const fontSize = bubbleOverlayFontSize();
    const bubbleMode = bubbleOverlayDisplay() === 'bubble';
    const padX = bubbleMode ? BUBBLE_OVERLAY_BUBBLE_PAD_X : 12;
    const padY = bubbleMode ? BUBBLE_OVERLAY_BUBBLE_PAD_Y : 0;
    const textWidth = Math.round(Math.max(120, Math.min(300, fontSize * 13))) + padX;
    const textHeight = Math.round(fontSize * BUBBLE_OVERLAY_LINE_HEIGHT * BUBBLE_OVERLAY_MAX_LINES + 10 + padY);
    if (!win || win.isDestroyed()) {
      return { x: 0, y: 0, width: textWidth, height: textHeight, side: 'right' };
    }
    const petBounds = win.getBounds();
    let area = { x: 0, y: 0, width: 1280, height: 720 };
    try {
      const display = screen.getDisplayMatching(petBounds);
      if (display && display.workArea) area = display.workArea;
    } catch {
      // 忽略屏幕信息读取失败，使用保守回退区域
    }
    const rightTextX = petBounds.x + petBounds.width + BUBBLE_OVERLAY_GAP;
    const leftTextX = petBounds.x - BUBBLE_OVERLAY_GAP - textWidth;
    let side = 'right';
    let x = rightTextX - BUBBLE_OVERLAY_TAIL;
    let width = textWidth + BUBBLE_OVERLAY_TAIL;
    let height = textHeight;
    if (rightTextX + textWidth > area.x + area.width - 4) {
      if (leftTextX >= area.x + 4) {
        side = 'left';
        x = leftTextX;
      } else {
        // 左右都放不下时，先选更宽的一侧贴边；两侧都太窄则退到桌宠上方。
        const rightRoom = area.x + area.width - 4 - rightTextX;
        const leftRoom = petBounds.x - BUBBLE_OVERLAY_GAP - (area.x + 4);
        if (Math.max(rightRoom, leftRoom) >= 96) {
          side = rightRoom >= leftRoom ? 'right' : 'left';
          if (side === 'right') {
            x = area.x + area.width - 4 - textWidth - BUBBLE_OVERLAY_TAIL;
          } else {
            x = area.x + 4;
          }
        } else {
          side = 'top';
          width = textWidth + 8 + (bubbleMode ? BUBBLE_OVERLAY_BUBBLE_PAD_X : 12);
          height = textHeight + BUBBLE_OVERLAY_TAIL;
          x = Math.round(petBounds.x + petBounds.width / 2 - width / 2);
        }
      }
    }
    x = Math.max(area.x + 4, Math.min(area.x + area.width - width - 4, Math.round(x)));
    let y;
    if (side === 'top') {
      y = petBounds.y - BUBBLE_OVERLAY_GAP - textHeight;
      if (y < area.y + 4) y = area.y + 4;
    } else {
      // 与角色耳朵 / 脸中部对齐，不再固定在窗口顶端。
      y = petBounds.y + Math.round(petBounds.height * BUBBLE_OVERLAY_ANCHOR_Y - height / 2);
    }
    y = Math.max(area.y + 4, Math.min(area.y + area.height - height - 4, Math.round(y)));
    return { x, y, width, height, side };
  }

  function updateBubbleOverlay(force = false) {
    if (!bubbleWin || bubbleWin.isDestroyed()) return;
    const layout = bubbleOverlayLayout();
    const petReady = Boolean(win && !win.isDestroyed() && win.isVisible() && config.visible);
    const shouldShow = Boolean(bubbleOverlayState.visible && bubbleOverlayState.text && petReady);

    if (!shouldShow) {
      stopBubbleOverlayBeatLoop();
      if (bubbleWin.isVisible()) bubbleWin.hide();
      if (bubbleOverlayReady && bubbleOverlaySentKey !== 'hidden' && !bubbleWin.webContents.isDestroyed()) {
        bubbleOverlaySentKey = 'hidden';
        bubbleWin.webContents.send('desktop-pet:lyric-overlay', {
          visible: false,
          text: '',
          kind: bubbleOverlayState.kind === 'song' ? 'song' : 'lyric',
          fontSize: bubbleOverlayFontSize(),
          display: bubbleOverlayDisplay(),
          color: bubbleOverlayColor(),
          side: layout.side,
        });
      }
      return;
    }

    const bounds = { x: layout.x, y: layout.y, width: layout.width, height: layout.height };
    const current = bubbleWin.getBounds();
    if (
      force ||
      current.x !== bounds.x ||
      current.y !== bounds.y ||
      current.width !== bounds.width ||
      current.height !== bounds.height
    ) {
      bubbleWin.setBounds(bounds);
    }
    if (bubbleOverlayReady && !bubbleWin.isVisible()) bubbleWin.showInactive();
    if (bubbleOverlayReady && !bubbleWin.webContents.isDestroyed()) {
      const payload = {
        visible: true,
        text: bubbleOverlayState.text,
        kind: bubbleOverlayState.kind === 'song' ? 'song' : 'lyric',
        fontSize: bubbleOverlayFontSize(),
        display: bubbleOverlayDisplay(),
        color: bubbleOverlayColor(),
        side: layout.side,
        beat: bubbleOverlayBeatSnapshot(),
      };
      const key = JSON.stringify(payload);
      if (force || key !== bubbleOverlaySentKey) {
        bubbleOverlaySentKey = key;
        bubbleWin.webContents.send('desktop-pet:lyric-overlay', payload);
      }
    }
    startBubbleOverlayBeatLoop();
  }

  function scheduleBubbleOverlayUpdate() {
    if (bubbleOverlayTimer) return;
    bubbleOverlayTimer = setTimeout(() => {
      bubbleOverlayTimer = null;
      updateBubbleOverlay();
    }, 16);
  }

  function createBubbleWindow() {
    if (bubbleWin && !bubbleWin.isDestroyed()) return bubbleWin;
    const layout = bubbleOverlayLayout();
    bubbleWin = new BrowserWindow({
      x: layout.x,
      y: layout.y,
      width: layout.width,
      height: layout.height,
      title: '桌面宠物 · 歌词',
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: config.alwaysOnTop,
      focusable: false,
      acceptFirstMouse: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'lyric-preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    if (config.alwaysOnTop) bubbleWin.setAlwaysOnTop(true, 'normal');
    try {
      bubbleWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      // 某些桌面环境不支持，忽略即可
    }
    try {
      bubbleWin.setMenuBarVisibility(false);
    } catch {
      // 忽略
    }
    try {
      bubbleWin.setIgnoreMouseEvents(true);
    } catch {
      // 忽略
    }
    bubbleOverlayReady = false;
    bubbleOverlaySentKey = '';
    bubbleWin.on('closed', () => {
      stopBubbleOverlayBeatLoop();
      bubbleWin = null;
      bubbleOverlayReady = false;
      bubbleOverlaySentKey = '';
      clearAuxWindowReload('bubble');
    });
    bubbleWin.webContents.on('did-finish-load', () => {
      if (disposed || !bubbleWin || bubbleWin.isDestroyed()) return;
      bubbleOverlayReady = true;
      bubbleOverlaySentKey = '';
      updateBubbleOverlay(true);
      fileLog(`lyric overlay did-finish-load bounds=${JSON.stringify(bubbleWin.getBounds())}`);
    });
    bubbleWin.webContents.on('render-process-gone', (_event, details) => {
      bubbleOverlayReady = false;
      bubbleOverlaySentKey = '';
      stopBubbleOverlayBeatLoop();
      try {
        if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.hide();
      } catch {
        // 忽略隐藏失败
      }
      fileLog(`lyric overlay render-process-gone ${JSON.stringify(details)}`);
      // 先隐藏避免空白浮窗残留；重载完成后 did-finish-load 会按当前歌词/歌名恢复显示。
      scheduleAuxWindowReload('bubble', () => bubbleWin, details);
    });
    bubbleWin.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) fileLog(`lyric overlay console[${level}] ${message}`);
    });
    bubbleWin.loadFile(path.join(__dirname, 'lyric.html')).catch((error) => {
      fileLog(`lyric overlay load failed ${String((error && error.message) || error)}`);
    });
    return bubbleWin;
  }

  async function createWindow() {
    const bounds = initialBounds();
    win = new BrowserWindow({
      ...bounds,
      title: WINDOW_TITLE,
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      backgroundColor: '#00000000',
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: config.alwaysOnTop,
      acceptFirstMouse: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });

    if (config.alwaysOnTop) win.setAlwaysOnTop(true, 'normal');
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      // 某些桌面环境不支持，忽略即可
    }
    try {
      win.setMenuBarVisibility(false);
    } catch {
      // 忽略
    }

    createBubbleWindow();
    createPlaybackControlsWindow();

    win.once('ready-to-show', () => {
      if (disposed || !win || win.isDestroyed()) return;
      if (config.visible) {
        // 窗口尺寸始终按配置回收，避免无边框透明窗口被系统额外边框撑大。
        const current = win.getBounds();
        const size = clampSize(config.size);
        const clamped = clampToDisplay({ x: current.x, y: current.y, width: size, height: size });
        win.setBounds(clamped);
        config.position = { x: clamped.x, y: clamped.y };
        win.showInactive();
      }
      if (config.locked) win.setIgnoreMouseEvents(true, { forward: true });
      persistConfig();
      fileLog(`ready-to-show bounds=${JSON.stringify(win.getBounds())}`);
      broadcast(true);
      scheduleBubbleOverlayUpdate();
      schedulePlaybackControlsUpdate();
      syncPlaybackControls({ force: true });
    });

    win.on('move', () => {
      if (disposed) return;
      scheduleBubbleOverlayUpdate();
      schedulePlaybackControlsUpdate();
    });

    win.on('moved', () => {
      if (disposed) return;
      clearTimeout(savePositionTimer);
      savePositionTimer = setTimeout(() => {
        savePositionTimer = null;
        if (disposed || !win || win.isDestroyed()) return;
        const current = win.getBounds();
        const clamped = clampToDisplay(current);
        if (current.x !== clamped.x || current.y !== clamped.y) win.setBounds(clamped);
        config.position = { x: clamped.x, y: clamped.y };
        persistConfig();
        updatePlaybackControlsLayout(true);
        broadcast(true);
      }, 180);
    });

    win.on('close', (event) => {
      if (disposed || isQuitting) return;
      event.preventDefault();
      roamBlocked = true;
      if (roamState) cancelRoam('hide');
      config.visible = false;
      if (win && !win.isDestroyed()) win.hide();
      hidePlaybackControls({ immediate: true });
      updateBubbleOverlay();
      persistConfig();
      broadcast(true);
    });

    win.on('closed', () => {
      win = null;
      if (petReloadTimer) {
        clearTimeout(petReloadTimer);
        petReloadTimer = null;
      }
      hidePlaybackControls({ immediate: true });
      updateBubbleOverlay();
    });

    win.webContents.on('did-finish-load', () => {
      fileLog('pet page did-finish-load');
      // 页面重载后上一次拖动会话已不存在，清理主进程残留状态，避免阻挡自动散步。
      dragState = null;
      broadcast(true);
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      api.log.warn('桌宠页面渲染进程退出', details);
      fileLog(`render-process-gone ${JSON.stringify(details)}`);
      schedulePetReload(details);
    });

    win.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) fileLog(`pet console[${level}] ${message}`);
    });

    await win.loadFile(path.join(__dirname, 'pet.html'));
    fileLog('loadFile finished');
  }

  // ---------- IPC（只接受桌宠页面发来的消息） ----------

  function isPetSender(event) {
    return Boolean(win && !win.isDestroyed() && event && event.sender === win.webContents);
  }

  const onIpcCommand = (event, name, arg) => {
    if (!isPetSender(event)) return;
    try {
      const result = handleCommand(String(name || ''), arg);
      if (name === 'm0-status') {
        event.sender.send('desktop-pet:state', result.state);
      }
    } catch (error) {
      api.log.warn('桌宠页面命令失败', name, error);
      fileLog(`ipc command failed ${name} ${String((error && error.message) || error)}`);
    }
  };

  const onIpcGetState = (event) => {
    if (!isPetSender(event)) throw new Error('desktop-pet: forbidden sender');
    return buildState();
  };

  const onIpcGetSkinAssets = (event, skinId) => {
    if (!isPetSender(event)) throw new Error('desktop-pet: forbidden sender');
    return resolvePetSkinAssets(String(skinId || ''));
  };

  ipcMain.on('desktop-pet:command', onIpcCommand);
  ipcMain.handle('desktop-pet:get-state', onIpcGetState);
  ipcMain.handle('desktop-pet:get-skin-assets', onIpcGetSkinAssets);

  // ---------- 悬浮播放控制条 IPC（只接受控制条页发来的消息） ----------

  function isPlaybackControlsSender(event) {
    return Boolean(
      playbackControlsWin &&
        !playbackControlsWin.isDestroyed() &&
        event &&
        event.sender === playbackControlsWin.webContents,
    );
  }

  const onPlaybackControlsCommand = (event, command) => {
    if (!isPlaybackControlsSender(event)) return;
    let act = '';
    let payload = {};
    if (typeof command === 'string') {
      act = command;
    } else if (command && typeof command === 'object') {
      act = String(command.action || '');
      payload = command.payload && typeof command.payload === 'object' ? command.payload : {};
    }
    if (act === 'focus') {
      focusMainWindow();
      return;
    }
    if (act === 'playlist') {
      togglePlaylistPanel();
      return;
    }
    if (act === 'playlist-refresh') {
      refreshPlaylistPanel();
      return;
    }
    if (act === 'playlist-close') {
      closePlaylistPanel(String(payload.reason || 'dismiss'));
      return;
    }
    if (act === 'playlist-add') {
      addPlaylistSong(payload);
      return;
    }
    if (!PLAYBACK_ACTIONS.includes(act)) return;
    if (act === 'seek') {
      const seconds = Number(payload.seconds);
      if (!Number.isFinite(seconds) || seconds < 0) return;
      dispatchPlaybackAction('seek', 'controls', { seconds });
      return;
    }
    dispatchPlaybackAction(act, 'controls');
  };
  const onPlaybackControlsInteraction = (event, payload) => {
    if (!isPlaybackControlsSender(event)) return;
    playbackControlsInteracting = Boolean(payload && payload.active);
    if (playbackControlsInteracting) {
      playbackControlsHideAt = 0;
      if (playbackControlsVisible) updatePlaybackControlsVisibility(true);
      else showPlaybackControls();
    }
  };
  ipcMain.on('desktop-controls:command', onPlaybackControlsCommand);
  ipcMain.on('desktop-controls:interaction', onPlaybackControlsInteraction);

  // ---------- 桌宠设置中心 IPC（只接受设置中心页发来的消息） ----------

  function isManagerSender(event) {
    return Boolean(
      managerWin &&
        !managerWin.isDestroyed() &&
        event &&
        event.sender === managerWin.webContents,
    );
  }

  const managerListeners = {};
  for (const [channel, handler] of Object.entries(managerIpcHandlers)) {
    const wrapped = async (event, ...args) => {
      if (!isManagerSender(event)) return { ok: false, error: 'forbidden' };
      try {
        return await handler(...args);
      } catch (error) {
        const message = String((error && error.message) || error);
        api.log.warn(`桌宠设置中心操作失败 ${channel}`, error);
        fileLog(`manager op failed ${channel} ${message}`);
        return { ok: false, error: message };
      }
    };
    managerListeners[channel] = wrapped;
    ipcMain.handle(channel, wrapped);
  }

  const onManagerClose = (event) => {
    if (!isManagerSender(event)) return;
    closeManagerWindow();
  };
  ipcMain.on('manager:close', onManagerClose);

  // ---------- RPC：client.mjs ↔ main.cjs ----------

  api.rpc.handle('ping', (info) => {
    clientReady = true;
    rpcReady = true;
    fileLog(`rpc ping ${JSON.stringify(info || null)}`);
    broadcast(true);
    return { ok: true, version: MOD_VERSION, state: buildState() };
  });

  api.rpc.handle('get-config', () => {
    rpcReady = true;
    broadcast(true);
    return { ok: true, config: { ...config }, state: buildState() };
  });

  api.rpc.handle('apply-settings', (patch) => {
    rpcReady = true;
    if (!patch || typeof patch !== 'object') return { ok: false, config: { ...config } };
    const safePatch = buildSettingsPatch(patch);
    applyPatch(safePatch);
    fileLog(`apply-settings ${JSON.stringify(safePatch)}`);
    return { ok: true, config: { ...config } };
  });

  api.rpc.handle('pet-command', (command, arg) => {
    rpcReady = true;
    return handleCommand(String(command || ''), arg);
  });

  // M4：client.mjs 从 Folia 播放音频的 AnalyserNode 采到能量帧后上报；主进程负责节拍判定与状态广播。
  api.rpc.handle('beat-frame', (frame) => {
    rpcReady = true;
    if (disposed) return { ok: false, beat: false };
    // 即使关闭了节拍律动，也继续分析播放音频，供歌曲氛围（BPM / 能量）使用；关闭时不下发律动广播。
    const result = beatEngine.push(frame, Date.now());
    if (!config.beatReactive) {
      return { ok: true, ignored: true, beat: false, beats: 0 };
    }
    if (result.beat) broadcastState(false);
    return {
      ok: true,
      beat: result.beat,
      strength: Number(result.strength.toFixed(3)),
      beats: result.beats,
    };
  });

  api.rpc.handle('playback-action-result', (payload) => {
    rpcReady = true;
    const info = payload && typeof payload === 'object' ? payload : {};
    const action = String(info.action || '');
    if (info.ok === false) {
      if (action === 'like') {
        if (
          info.requestId !== undefined &&
          String(info.requestId) === pendingLikeRequestId
        ) {
          pendingLikeRequestId = '';
        }
        sendToPlaybackControls('desktop-controls:feedback', {
          action,
          ok: false,
          message: String(info.message || '收藏操作未生效'),
        });
      } else if (action === 'seek') {
        sendToPlaybackControls('desktop-controls:feedback', {
          action,
          ok: false,
          message: String(info.message || '调整播放进度失败'),
        });
      } else {
        sendToPlaybackControls('desktop-controls:feedback', {
          action,
          ok: false,
          message: String(info.message || '操作未生效'),
        });
      }
      fileLog(`playback action result ok=false action=${action} reason=${String(info.reason || info.message || '')}`);
      return { ok: true };
    }
    if (action === 'query') {
      const requestId = Number(info.requestId);
      if (!Number.isFinite(requestId) || requestId !== playbackDetailSeq) return { ok: true };
      const summary = lastKnownSnapshot || summarizeSnapshot(null);
      const songKey = summary.song ? `${String(summary.song)}\u0000${String(summary.artist || '')}` : '';
      if (songKey !== playbackDetails.songKey) return { ok: true };
      const likeReady = info.likeReady === true;
      playbackDetails.queried = true;
      playbackDetails.likeReady = likeReady;
      playbackDetails.liked = info.liked === true;
      playbackDetails.canLike = likeReady && info.canLike !== false;
      playbackDetails.updatedAt = Date.now();
      updatePlaybackControlsUI(lastKnownSnapshot, true);
      return { ok: true };
    }
    if (action === 'like') {
      if (
        !pendingLikeRequestId ||
        info.requestId === undefined ||
        String(info.requestId) !== pendingLikeRequestId
      ) {
        return { ok: true };
      }
      pendingLikeRequestId = '';
      playbackDetails.queried = true;
      playbackDetails.likeReady = info.likeReady === undefined ? true : info.likeReady === true;
      playbackDetails.liked = info.liked === true;
      playbackDetails.canLike =
        playbackDetails.likeReady && info.canLike !== false;
      playbackDetails.updatedAt = Date.now();
      sendToPlaybackControls('desktop-controls:feedback', { action, ok: true });
      updatePlaybackControlsUI(lastKnownSnapshot, true);
      // 客户端先按切换前状态立即返回新收藏值；稍后重查一次，与 Folia 宿主真实状态对齐。
      if (playbackLikeVerifyTimer) clearTimeout(playbackLikeVerifyTimer);
      playbackLikeVerifyTimer = setTimeout(() => {
        playbackLikeVerifyTimer = null;
        if (disposed) return;
        requestPlaybackDetails(true);
      }, 450);
      fileLog(`playback action result action=like liked=${playbackDetails.liked} likeReady=${playbackDetails.likeReady}`);
      return { ok: true };
    }
    if (action === 'seek') {
      sendToPlaybackControls('desktop-controls:feedback', {
        action,
        ok: true,
        seconds: Number(info.seconds),
      });
      return { ok: true };
    }
    return { ok: true };
  });

  api.rpc.handle('status', () => {
    rpcReady = true;
    return { ok: true, ...buildState() };
  });

  // Folia 宿主（或用户点 Folia 自带收藏按钮）改变收藏状态时，同步到悬浮迷你播放器。
  api.rpc.handle('playback-like-sync', (payload) => {
    rpcReady = true;
    const info = payload && typeof payload === 'object' ? payload : {};
    if (typeof info.liked !== 'boolean') return { ok: true, ignored: true };
    if (pendingLikeRequestId) return { ok: true, ignored: true };
    const summary = lastKnownSnapshot || summarizeSnapshot(null);
    const songKey = songKeyOfSnapshot(summary);
    if (!songKey || playbackDetails.songKey !== songKey) return { ok: true, ignored: true };
    const changed = !playbackDetails.likeReady || playbackDetails.liked !== info.liked;
    playbackDetails.queried = true;
    playbackDetails.likeReady = true;
    playbackDetails.canLike = true;
    playbackDetails.liked = info.liked;
    playbackDetails.updatedAt = Date.now();
    if (changed) {
      updatePlaybackControlsUI(lastKnownSnapshot, true);
      fileLog(`playback like synced liked=${info.liked}`);
    }
    return { ok: true };
  });

  // 0.9.7：client.mjs 探测 platform.raw 能力并回传；歌单读取 / 加入歌单结果也由此通道返回。
  api.rpc.handle('playlist-capability', (payload) => {
    rpcReady = true;
    return handlePlaylistCapability(payload);
  });

  api.rpc.handle('playlist-action-result', (payload) => {
    rpcReady = true;
    return handlePlaylistActionResult(payload);
  });

  // 兼容 M0 调试脚本
  api.rpc.handle('m0-status', () => {
    rpcReady = true;
    return { ok: true, ...buildState() };
  });

  // 配置变化时同步推给 client.mjs 的设置页
  function pushConfigToClient() {
    if (!win || win.isDestroyed()) return;
    try {
      api.rpc.send('pet-config', { config: { ...config }, bounds: win.getBounds() });
    } catch {
      // 设置页尚未激活时发送可能失败，忽略并等待下一次 ping/get-config
    }
  }

  function broadcast(force = false) {
    broadcastState(force);
    if (force) {
      pushConfigToClient();
      if (managerWin && !managerWin.isDestroyed() && !managerWin.webContents.isLoading()) {
        try {
          managerWin.webContents.send('manager:payload', managerPayload());
        } catch {
          // 管理窗口可能正在关闭
        }
      }
    }
  }

  // ---------- 定时轮询播放快照 ----------

  pollTimer = setInterval(() => {
    if (disposed) return;
    if (!win || win.isDestroyed() || win.webContents.isLoading()) {
      lastKnownSnapshot = readSnapshot();
    } else {
      broadcast(false);
    }
    try {
      observeListening(Date.now());
    } catch (error) {
      api.log.warn('记录听歌统计失败', error);
    }
  }, POLL_MS);

  playbackControlsPollTimer = setInterval(() => {
    if (disposed) return;
    updatePlaybackControlsVisibility(false);
  }, PLAYBACK_CONTROLS_POLL_MS);

  // ---------- 成长陪伴天数跨日滚动（每 60 秒检查一次） ----------

  function runGrowthTick() {
    if (disposed) return;
    const now = Date.now();
    const touched = growthLib.touchDay(growth, now);
    if (touched !== growth) {
      growth = touched;
      persistGrowth();
      broadcast(true);
    }
  }

  growthTimer = setInterval(runGrowthTick, GROWTH_ROLLOVER_MS);

  // ---------- M6：桌面定节拍散步检查（初始 8 秒；动 2 秒 → 停 20 秒；播放 / 暂停 / 未播放均触发） ----------

  roamCheckTimer = setInterval(maybeAutoRoam, 250);

  // ---------- 内置形象 3D 视线跟随：读取桌面鼠标相对桌宠窗口的方向 ----------

  function shouldTrackGaze() {
    if (
      disposed ||
      !win ||
      win.isDestroyed() ||
      !win.isVisible() ||
      !config.visible
    ) {
      return false;
    }
    if (config.skin === 'lulu') return config.lulu3d !== false;
    if (config.skin === 'xiaohe') return config.xiaohe3d !== false;
    return false;
  }

  function trackGaze() {
    if (!shouldTrackGaze()) {
      lastGazeKey = '';
      return;
    }
    try {
      const cursor = screen.getCursorScreenPoint();
      const bounds = win.getBounds();
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      const spanX = Math.max(160, bounds.width * 1.6);
      const spanY = Math.max(160, bounds.height * 1.6);
      const x = Math.max(-1, Math.min(1, (cursor.x - centerX) / spanX));
      const y = Math.max(-1, Math.min(1, (cursor.y - centerY) / spanY));
      const key = `${x.toFixed(2)},${y.toFixed(2)}`;
      if (key === lastGazeKey) return;
      lastGazeKey = key;
      sendToPet('desktop-pet:gaze', {
        x: Number(x.toFixed(3)),
        y: Number(y.toFixed(3)),
      });
    } catch (error) {
      if (!gazeWarned) {
        gazeWarned = true;
        fileLog(`gaze track failed ${String((error && error.message) || error)}`);
      }
    }
  }

  gazeTimer = setInterval(trackGaze, GAZE_MS);

  // ---------- 生命周期清理 ----------

  api.onDispose(() => {
    disposed = true;
    try {
      app.removeListener('before-quit', onBeforeQuit);
    } catch {
      // 忽略
    }
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    flushListening();
    listeningTracker = null;
    if (gazeTimer) clearInterval(gazeTimer);
    gazeTimer = null;
    if (growthTimer) clearInterval(growthTimer);
    growthTimer = null;
    if (roamCheckTimer) clearInterval(roamCheckTimer);
    roamCheckTimer = null;
    if (roamMoveTimer) clearInterval(roamMoveTimer);
    roamMoveTimer = null;
    roamState = null;
    if (restMoveTimer) clearInterval(restMoveTimer);
    restMoveTimer = null;
    restMode = false;
    if (weatherTimer) clearInterval(weatherTimer);
    weatherTimer = null;
    if (petReloadTimer) clearTimeout(petReloadTimer);
    petReloadTimer = null;
    petCrashReloadTimes = [];
    clearAllAuxWindowReloads();
    if (bubbleOverlayTimer) clearTimeout(bubbleOverlayTimer);
    bubbleOverlayTimer = null;
    if (playbackControlsPollTimer) clearInterval(playbackControlsPollTimer);
    playbackControlsPollTimer = null;
    if (playbackControlsLayoutTimer) clearTimeout(playbackControlsLayoutTimer);
    playbackControlsLayoutTimer = null;
    if (playbackControlsHideTimer) clearTimeout(playbackControlsHideTimer);
    playbackControlsHideTimer = null;
    playbackControlsVisible = false;
    playbackControlsReady = false;
    stopBubbleOverlayBeatLoop();
    try {
      beatEngine.reset();
    } catch {
      // 忽略
    }
    if (playbackLikeVerifyTimer) clearTimeout(playbackLikeVerifyTimer);
    playbackLikeVerifyTimer = null;
    invalidatePlaylistRequests();
    playlistPanel = createPlaylistPanelState();
    lastGazeKey = '';
    const positionSavePending = Boolean(savePositionTimer);
    clearTimeout(savePositionTimer);
    savePositionTimer = null;
    if (positionSavePending && win && !win.isDestroyed()) {
      // 退出时把 180ms 防抖窗口内尚未写入的最终位置落盘，避免下次启动回到旧位置。
      try {
        const current = win.getBounds();
        const clamped = clampToDisplay(current);
        config.position = { x: clamped.x, y: clamped.y };
        persistConfig();
      } catch {
        // 忽略退出时的位置保存失败
      }
    }
    dragState = null;
    if (activeMenu) {
      try {
        activeMenu.closePopup();
      } catch {
        // 忽略
      }
      activeMenu = null;
    }
    try {
      ipcMain.removeListener('desktop-pet:command', onIpcCommand);
    } catch {
      // 忽略
    }
    try {
      ipcMain.removeHandler('desktop-pet:get-state');
    } catch {
      // 忽略
    }
    try {
      ipcMain.removeHandler('desktop-pet:get-skin-assets');
    } catch {
      // 忽略
    }
    try {
      ipcMain.removeListener('desktop-controls:command', onPlaybackControlsCommand);
    } catch {
      // 忽略
    }
    try {
      ipcMain.removeListener('desktop-controls:interaction', onPlaybackControlsInteraction);
    } catch {
      // 忽略
    }
    for (const channel of Object.keys(managerListeners)) {
      try {
        ipcMain.removeHandler(channel);
      } catch {
        // 忽略
      }
    }
    try {
      ipcMain.removeListener('manager:close', onManagerClose);
    } catch {
      // 忽略
    }
    if (managerWin && !managerWin.isDestroyed()) {
      try {
        managerWin.removeAllListeners('closed');
        managerWin.destroy();
      } catch {
        // 忽略
      }
    }
    managerWin = null;
    if (bubbleWin && !bubbleWin.isDestroyed()) {
      try {
        bubbleWin.removeAllListeners('closed');
        bubbleWin.destroy();
      } catch {
        // 忽略
      }
    }
    bubbleWin = null;
    bubbleOverlayReady = false;
    bubbleOverlaySentKey = '';
    bubbleOverlayState = { visible: false, text: '', kind: 'lyric' };
    if (playbackControlsWin && !playbackControlsWin.isDestroyed()) {
      try {
        playbackControlsWin.removeAllListeners('closed');
        playbackControlsWin.destroy();
      } catch {
        // 忽略
      }
    }
    playbackControlsWin = null;
    playbackControlsLastUiKey = '';
    playbackControlsLastLayoutKey = '';
    if (win && !win.isDestroyed()) {
      try {
        win.removeAllListeners('close');
        win.destroy();
      } catch {
        // 忽略
      }
    }
    win = null;
    fileLog('disposed');
  });

  // 启动天气联动：先用本地缓存，过期或首次启动时后台刷新，不阻塞窗口创建
  initWeather();

  // 启动窗口
  createWindow().catch((error) => {
    api.log.error('创建桌宠窗口失败', error);
    fileLog(`createWindow failed ${String((error && error.stack) || error)}`);
  });
};