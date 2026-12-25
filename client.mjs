// 桌面宠物 · Folia 渲染层入口（0.9.7）
// 注册设置页与命令面板，与主进程保持配置同步；M4 起在 Folia 播放音频图里旁路读取 AnalyserNode 能量并上报节拍；M6 增加噜噜自主行为 / 偶尔冒泡 / 桌面散步开关；0.9.3 增加控制条收藏 / 进度跳转与歌曲氛围联动设置；0.9.4 迷你播放器增加歌曲封面（联网获取并缓存）与三档外观样式；0.9.5 移除喝水 / 久坐提醒设置与命令，只分析 Folia 自身播放的音频，不访问麦克风；0.9.6 修复迷你播放器歌名与歌手首字被左侧 overflow 裁切的问题；0.9.7 迷你播放器新增「收藏到歌单」（仅网易云、仅自己创建的歌单，通过 platform.raw 读写）。

const LOCALE = (zhCN, en) => ({ 'zh-CN': zhCN, en });
const PATCH_KEYS = [
  'visible',
  'locked',
  'alwaysOnTop',
  'skin',
  'size',
  'lyricBubble',
  'lyricFontSize',
  'lyricDisplay',
  'lyricColor',
  'xiaohe3d',
  'lulu3d',
  'autonomousBehavior',
  'autonomousBubble',
  'desktopRoam',
  'petNickname',
  'doubleClickAction',
  'beatReactive',
  'beatIntensity',
  'luluOutfit',
  'luluAutoOutfit',
  'luluOutfitIntervalMin',
  'weatherLink',
  'playbackControls',
  'playbackControlsMode',
  'playbackControlsPosition',
  'playbackControlsStyle',
  'moodLink',
  'moodIntensity',
];
const BUILTIN_SKIN_IDS = ['xiaohe', 'lulu'];

export default async function activate(folium) {
  const log = folium.log;
  const hasRpc = Boolean(folium.rpc && typeof folium.rpc.call === 'function');
  const call = (name, ...args) => {
    if (!hasRpc) return Promise.reject(new Error('Folia RPC 不可用'));
    return folium.rpc.call(name, ...args);
  };
  const BEAT_FRAME_TIMEOUT_MS = 1500;
  const withTimeout = (promise, ms, label = '操作') =>
    new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`${label}超时`));
      }, ms);
      Promise.resolve(promise).then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  const toast = (message) => {
    try {
      if (folium.ui && typeof folium.ui.toast === 'function') folium.ui.toast(message);
    } catch {
      // 通知失败不影响功能
    }
  };

  // 悬浮播放控制条 / 右键菜单 / 命令面板共用的 Folia 播放控制入口。
  // shuffleQueue() 返回 false 表示当前队列无法打乱；成功时由宿主自己给出反馈。
  function invokePlaybackAction(action, options = {}) {
    const act = String(action || '');
    const silent = Boolean(options && options.silent);
    const playback = folium.playback;
    if (!playback || typeof playback !== 'object') {
      if (!silent) toast('当前 Folia 版本不支持播放控制');
      return { ok: false, action: act, reason: 'unavailable', message: '当前 Folia 版本不支持播放控制' };
    }
    const fail = (message, reason = 'failed', error = null) => {
      if (error) log.warn(`播放控制失败 ${act}`, error);
      if (!silent) toast(message);
      return { ok: false, action: act, reason, message };
    };
    const readState = () => {
      if (typeof playback.getState !== 'function') return null;
      try {
        const state = playback.getState();
        return state && typeof state === 'object' ? state : null;
      } catch (error) {
        log.warn('读取 Folia 播放详情失败', error);
        return null;
      }
    };
    const detailFromState = (state) => {
      if (!state) return { likeReady: false, liked: false, canLike: false };
      const likeReady = typeof state.liked === 'boolean' || typeof state.canLike === 'boolean';
      return {
        likeReady,
        liked: state.liked === true,
        canLike: likeReady && state.canLike !== false,
      };
    };
    try {
      if (act === 'query') {
        const state = readState();
        if (!state) return { ok: true, action: act, likeReady: false, liked: false, canLike: false };
        const detail = detailFromState(state);
        return {
          ok: true,
          action: act,
          ...detail,
          state: ['playing', 'paused', 'stopped'].includes(state.state) ? state.state : '',
          position: Number.isFinite(Number(state.position)) ? Math.max(0, Number(state.position)) : null,
          duration: Number.isFinite(Number(state.duration)) ? Math.max(0, Number(state.duration)) : null,
        };
      }
      if (act === 'previous') {
        if (typeof playback.previous !== 'function') return fail('当前 Folia 版本不支持上一曲', 'unavailable');
        playback.previous();
        return { ok: true, action: act };
      }
      if (act === 'next') {
        if (typeof playback.next !== 'function') return fail('当前 Folia 版本不支持下一曲', 'unavailable');
        playback.next();
        return { ok: true, action: act };
      }
      if (act === 'toggle') {
        if (typeof playback.toggle === 'function') {
          playback.toggle();
          return { ok: true, action: act };
        }
        const state = readState();
        const playing = Boolean(state && state.state === 'playing');
        if (playing && typeof playback.pause === 'function') {
          playback.pause();
          return { ok: true, action: act };
        }
        if (!playing && typeof playback.play === 'function') {
          playback.play();
          return { ok: true, action: act };
        }
        return fail('当前 Folia 版本不支持播放 / 暂停', 'unavailable');
      }
      if (act === 'play') {
        if (typeof playback.play !== 'function') return fail('当前 Folia 版本不支持播放', 'unavailable');
        playback.play();
        return { ok: true, action: act };
      }
      if (act === 'pause') {
        if (typeof playback.pause !== 'function') return fail('当前 Folia 版本不支持暂停', 'unavailable');
        playback.pause();
        return { ok: true, action: act };
      }
      if (act === 'shuffle') {
        if (typeof playback.shuffleQueue !== 'function') return fail('当前 Folia 版本不支持打乱队列', 'unavailable');
        const changed = playback.shuffleQueue();
        if (!changed) return fail('当前队列无法打乱', 'unshufflable');
        return { ok: true, action: act };
      }
      if (act === 'seek') {
        if (typeof playback.seek !== 'function') return fail('当前 Folia 版本不支持调整播放进度', 'unavailable');
        const seconds = Number(options && options.seconds);
        if (!Number.isFinite(seconds) || seconds < 0) return fail('播放进度无效', 'invalid');
        const state = readState();
        const duration = state && Number.isFinite(Number(state.duration)) ? Math.max(0, Number(state.duration)) : 0;
        const target = duration > 0 ? Math.min(duration, Math.max(0, seconds)) : Math.max(0, seconds);
        playback.seek(target);
        return { ok: true, action: act, seconds: target };
      }
      if (act === 'like') {
        if (typeof playback.toggleLike !== 'function') {
          return fail('当前 Folia 版本不支持收藏歌曲', 'unavailable');
        }
        const before = readState();
        if (before && before.canLike === false) return fail('这首歌暂不支持收藏', 'unavailable');
        const changed = playback.toggleLike();
        if (changed === false) return fail('收藏操作未生效', 'failed');
        const after = readState();
        const detail = detailFromState(after);
        // Folia 的 getState() 要等宿主状态刷新后才反映新收藏值；先按切换前状态给出确定结果，
        // 主进程稍后会再查询一次与宿主对齐，避免首次返回旧值导致按钮回弹。
        if (before && typeof before.liked === 'boolean') {
          detail.likeReady = true;
          detail.liked = !before.liked;
          detail.canLike = before.canLike !== false;
        }
        return { ok: true, action: act, ...detail };
      }
      return fail('未知的播放控制操作', 'unknown');
    } catch (error) {
      return fail('播放控制失败，请确认 Folia 正在播放音乐', 'error', error);
    }
  }

  // ---------- 0.9.7 迷你播放器「收藏到歌单」：走 Folia 实验接口 platform.raw（仅网易云） ----------
  const PLAYLIST_PAGE_LIMIT = 100;
  const PLAYLIST_MAX_PAGES = 5;
  const PLAYLIST_ID_RE = /^\d{1,20}$/;

  function getPlatformRaw() {
    try {
      const experimental = folium && folium.experimental;
      if (!experimental) return null;
      const raw = experimental['platform.raw'];
      if (!raw || typeof raw.request !== 'function' || typeof raw.describe !== 'function') return null;
      return raw;
    } catch {
      // 某些宿主版本没有实验接口，按不支持处理
      return null;
    }
  }

  function playlistCapability() {
    const raw = getPlatformRaw();
    if (!raw) return { available: false, reason: 'unsupported' };
    try {
      const info = raw.describe('netease');
      return info && info.supported === true
        ? { available: true, reason: '' }
        : { available: false, reason: 'source-unavailable' };
    } catch {
      return { available: false, reason: 'source-unavailable' };
    }
  }

  function playlistErrorReason(error) {
    if (error && typeof error.code === 'string' && error.code) return error.code.slice(0, 96);
    if (error && typeof error.message === 'string' && error.message) return error.message.slice(0, 96);
    return 'network';
  }

  function slimPlaylistItem(item) {
    if (!item || typeof item !== 'object') return null;
    const creator = item.creator && typeof item.creator === 'object' ? item.creator.userId : undefined;
    return {
      id: item.id ?? item.playlistId,
      name: item.name,
      trackCount: item.trackCount ?? item.track_count,
      subscribed: item.subscribed,
      specialType: item.specialType,
      userId: item.userId,
      creator: creator === undefined ? null : { userId: creator },
    };
  }

  async function listNeteasePlaylists(requestId) {
    const raw = getPlatformRaw();
    if (!raw) return { ok: false, action: 'list', requestId, reason: 'unsupported' };
    const playlists = [];
    let accountKey = null;
    let offset = 0;
    try {
      for (let page = 0; page < PLAYLIST_MAX_PAGES; page += 1) {
        const response = await raw.request('netease', 'user_playlist', {
          limit: PLAYLIST_PAGE_LIMIT,
          offset,
        });
        const body = response && response.body !== undefined ? response.body : response;
        if (response && response.accountKey !== undefined) accountKey = response.accountKey;
        const inner = body && body.body && typeof body.body === 'object' ? body.body : null;
        const code = Number((inner && inner.code) ?? (body && body.code));
        if (Number.isFinite(code) && code !== 200) {
          const reason = code === 301 || code === 401 || code === 403 ? 'auth-required' : code === 405 || code === 429 ? 'rate-limited' : 'remote-error';
          return { ok: false, action: 'list', requestId, reason, remoteCode: code };
        }
        const pageItems = inner && Array.isArray(inner.playlist)
          ? inner.playlist
          : body && Array.isArray(body.playlist)
            ? body.playlist
            : Array.isArray(body)
              ? body
              : null;
        if (!pageItems) return { ok: false, action: 'list', requestId, reason: 'invalid-response' };
        for (const item of pageItems) {
          const slim = slimPlaylistItem(item);
          if (slim) playlists.push(slim);
        }
        offset += pageItems.length;
        const more = Boolean((inner && inner.more === true) || (body && body.more === true));
        if (!more || pageItems.length === 0) break;
      }
    } catch (error) {
      const reason = playlistErrorReason(error);
      log.warn('读取网易云歌单失败', error);
      return { ok: false, action: 'list', requestId, reason };
    }
    return { ok: true, action: 'list', requestId, accountKey, playlists };
  }

  async function addNeteasePlaylistSong(payload) {
    const requestId = payload && payload.requestId;
    const playlistId = String((payload && payload.playlistId) || '').trim();
    const songId = String((payload && payload.songId) || '').trim();
    if (!PLAYLIST_ID_RE.test(playlistId) || !PLAYLIST_ID_RE.test(songId)) {
      return { ok: false, action: 'add', requestId, reason: 'invalid-params' };
    }
    const raw = getPlatformRaw();
    if (!raw) return { ok: false, action: 'add', requestId, reason: 'unsupported' };
    try {
      const response = await raw.request('netease', 'playlist_tracks', {
        op: 'add',
        pid: playlistId,
        tracks: songId,
        timestamp: Date.now(),
      });
      const body = response && response.body !== undefined ? response.body : response;
      const inner = body && body.body && typeof body.body === 'object' ? body.body : null;
      const code = Number((inner && inner.code) ?? (body && body.code));
      if (!Number.isFinite(code) || code !== 200) {
        const remoteMessage = String((inner && (inner.message || inner.msg)) || (body && (body.message || body.msg)) || '').replace(/\s+/g, ' ');
        if (code === 502 && /重复|已存在/.test(remoteMessage)) {
          return { ok: false, action: 'add', requestId, reason: 'duplicate' };
        }
        const reason = code === 301 || code === 401 || code === 403
          ? 'auth-required'
          : code === 405 || code === 429
            ? 'rate-limited'
            : 'remote-error';
        return { ok: false, action: 'add', requestId, reason, remoteCode: Number.isFinite(code) ? code : undefined };
      }
      // 完成提示由主进程交回悬浮播放器，用窗口内本地 toast 展示，避免依赖宿主 ui.toast。
      return { ok: true, action: 'add', requestId };
    } catch (error) {
      const reason = playlistErrorReason(error);
      log.warn('添加歌曲到网易云歌单失败', error);
      return { ok: false, action: 'add', requestId, reason };
    }
  }

  // Folia 0.8.3+ 的网易云改由音源模组提供，音源模组可能比桌宠晚一步就绪；
  // 探测结果不可用时按退避节奏自动重探，恢复后立即回传并停止重试。
  const PLAYLIST_PROBE_DELAYS_MS = [1000, 3000, 8000, 15000, 30000];
  let playlistProbeTimer = null;
  let playlistProbeAttempt = 0;
  let lastPlaylistCapabilityKey = '';

  function clearPlaylistProbeTimer() {
    if (playlistProbeTimer) {
      clearTimeout(playlistProbeTimer);
      playlistProbeTimer = null;
    }
  }

  function schedulePlaylistProbe() {
    if (playlistProbeTimer) return;
    const index = Math.min(playlistProbeAttempt, PLAYLIST_PROBE_DELAYS_MS.length - 1);
    const delay = PLAYLIST_PROBE_DELAYS_MS[index];
    playlistProbeAttempt += 1;
    playlistProbeTimer = setTimeout(() => {
      playlistProbeTimer = null;
      probePlaylistCapability(false);
    }, delay);
  }

  function probePlaylistCapability(forceReport = false) {
    const result = playlistCapability();
    const key = `${result.available ? '1' : '0'}|${result.reason}`;
    let reporting = false;
    if (forceReport || key !== lastPlaylistCapabilityKey) {
      reporting = true;
      lastPlaylistCapabilityKey = key;
      call('playlist-capability', result)
        .then(() => {
          if (lastPlaylistCapabilityKey !== key) return;
          if (result.available) {
            playlistProbeAttempt = 0;
            clearPlaylistProbeTimer();
          }
        })
        .catch(() => {
          // RPC 尚未就绪时允许下一次探测重新上报；已排期的重探保留，不能在这里被成功分支清掉。
          if (lastPlaylistCapabilityKey === key) lastPlaylistCapabilityKey = '';
          schedulePlaylistProbe();
        });
    }
    if (result.available) {
      // 上报请求进行中时不提前清掉退避定时器，等上报成功后再停；失败则继续按退避重探。
      if (!reporting) {
        playlistProbeAttempt = 0;
        clearPlaylistProbeTimer();
      }
    } else {
      schedulePlaylistProbe();
    }
    return result;
  }

  function reportPlaylistCapability() {
    return probePlaylistCapability(false);
  }

  const cleanups = [];
  let settingsAccess = null;
  let applyingRemote = false;
  let lastConfig = null;
  let lastControlValues = null;

  function pickPatch(values) {
    const patch = {};
    if (!values || typeof values !== 'object') return patch;
    for (const key of PATCH_KEYS) {
      if (Object.prototype.hasOwnProperty.call(values, key)) patch[key] = values[key];
    }
    return patch;
  }

  function readControlValues() {
    if (!settingsAccess || typeof settingsAccess.get !== 'function') return null;
    try {
      const values = settingsAccess.get();
      return values && typeof values === 'object' ? { ...values } : null;
    } catch (error) {
      log.warn('读取桌宠设置控件值失败', error);
      return null;
    }
  }

  function applyConfigToControls(config, force = false) {
    if (!settingsAccess || !config) return;
    const patch = pickPatch(config);
    if (!force && lastConfig) {
      const same = PATCH_KEYS.every((key) => patch[key] === lastConfig[key]);
      if (same) return;
    }
    const controlPatch = { ...patch };
    // Folia 设置页的下拉框选项值需要字符串；自动轮换间隔在主进程配置中保持数字。
    if (Object.prototype.hasOwnProperty.call(controlPatch, 'luluOutfitIntervalMin')) {
      controlPatch.luluOutfitIntervalMin = String(controlPatch.luluOutfitIntervalMin);
    }
    // Folia 设置页的形象下拉框只列内置预设；自定义形象生效时不写这个控件，
    // 避免把自定义形象误显示成「小核同学」，也避免下次改其他设置时覆盖回去。
    if (!BUILTIN_SKIN_IDS.includes(controlPatch.skin)) {
      delete controlPatch.skin;
    }
    applyingRemote = true;
    try {
      if (typeof settingsAccess.set === 'function') {
        settingsAccess.set(controlPatch);
      }
    } catch (error) {
      log.warn('同步桌宠设置控件失败', error);
    } finally {
      applyingRemote = false;
    }
    lastConfig = { ...patch };
    lastControlValues = readControlValues();
  }

  // ---------- M4：Folia 播放音频旁路采样 ----------
  // Folia 播放音频图末段固定为「… → 均衡器 → 音效链 → 淡入淡出 → 音量 → Analyser(fftSize=2048, smoothing=0.6) → destination」。
  // 我们只包一层 AudioNode.prototype.connect / disconnect 记录并跟踪 Folia 实际播放链的 Analyser，
  // 不改变音频路由；以 20Hz 读取频段能量与 RMS 上报主进程，不访问麦克风、不联网。
  function installBeatTap() {
    if (typeof window === 'undefined' || typeof window.AudioNode !== 'function') return () => {};
    const proto = window.AudioNode.prototype;
    const prevConnect = proto.connect;
    if (typeof prevConnect !== 'function') return () => {};
    const prevDisconnect = proto.disconnect;
    const hasPrevDisconnect = typeof prevDisconnect === 'function';
    const analysers = new Set();
    const buffers = new WeakMap();
    // 只记录宿主的连接关系，用来识别 Folia 实际播放图（而不是按 fftSize 乱抓分析器）。
    const incomingEdges = new WeakMap();
    const outgoingEdges = new WeakMap();
    const tap = {
      hooked: false,
      hookedAt: 0,
      analysers: 0,
      frames: 0,
      sent: 0,
      beats: 0,
      lastBeatAt: 0,
      lastError: '',
      lastFrame: null,
    };
    let disposed = false;
    let inFlight = false;
    let lastSentZero = true;
    let tickCount = 0;

    try {
      window.__foliaPetBeatTap = tap;
      window.__foliaPetBeatDebug = () => ({ ...tap, analysers: analysers.size });
    } catch {
      // 调试接口失败不影响采样
    }

    function trackEdge(src, dest) {
      if (!src || !dest || typeof src !== 'object' || typeof dest !== 'object') return;
      let outs = outgoingEdges.get(src);
      if (!outs) {
        outs = new Set();
        outgoingEdges.set(src, outs);
      }
      outs.add(dest);
      let ins = incomingEdges.get(dest);
      if (!ins) {
        ins = new Set();
        incomingEdges.set(dest, ins);
      }
      ins.add(src);
    }

    function untrackEdge(src, dest) {
      if (!src || !dest || typeof src !== 'object' || typeof dest !== 'object') return;
      const outs = outgoingEdges.get(src);
      if (outs) outs.delete(dest);
      const ins = incomingEdges.get(dest);
      if (ins) ins.delete(src);
    }

    function untrackAllOutgoing(src) {
      if (!src || typeof src !== 'object') return;
      const outs = outgoingEdges.get(src);
      if (!outs) return;
      for (const dest of [...outs]) {
        const ins = incomingEdges.get(dest);
        if (ins) ins.delete(src);
      }
      outs.clear();
    }

    const isBiquadFilter = (node) =>
      !!(
        node &&
        typeof node === 'object' &&
        typeof node.type === 'string' &&
        /^(lowpass|highpass|bandpass|lowshelf|highshelf|peaking|notch|allpass)$/.test(node.type) &&
        node.frequency &&
        node.Q &&
        node.gain
      );
    const isWaveShaper = (node) => !!(node && typeof node === 'object' && 'oversample' in node && 'curve' in node);
    const isDynamicsCompressor = (node) =>
      !!(
        node &&
        typeof node === 'object' &&
        node.threshold &&
        node.knee &&
        node.ratio &&
        node.attack &&
        node.release
      );

    // Folia 播放图固定为：decks → 分轨 → ReplayGain → 均衡器 → 音效链 → 淡入淡出 → 音量 → Analyser → destination。
    // 真正播放链的 Analyser 上游必然包含均衡器（BiquadFilter）、音效链（WaveShaper）与动态压缩器；
    // 仅凭 fftSize=2048 会把其他模组创建的独立分析器也卷进来，所以必须同时核对上游拓扑签名。
    function isFoliaPlaybackAnalyser(analyser, ctx) {
      if (!analyser || analyser.context !== ctx) return false;
      if (typeof analyser.frequencyBinCount !== 'number') return false;
      if (analyser.fftSize !== 2048) return false;
      // Folia 建图时固定平滑系数 0.6；其他模组常用默认 0.8。
      if (
        typeof analyser.smoothingTimeConstant === 'number' &&
        Math.abs(analyser.smoothingTimeConstant - 0.6) > 0.02
      ) {
        return false;
      }
      const first = incomingEdges.get(analyser);
      if (!first || !first.size) return false;
      const seen = new Set([analyser]);
      const queue = [];
      for (const src of first) {
        if (!seen.has(src)) {
          seen.add(src);
          queue.push(src);
        }
      }
      let hasFilter = false;
      let hasShaper = false;
      let hasCompressor = false;
      for (let scanned = 0; queue.length && scanned < 512; scanned += 1) {
        const node = queue.shift();
        if (isBiquadFilter(node)) hasFilter = true;
        if (isWaveShaper(node)) hasShaper = true;
        if (isDynamicsCompressor(node)) hasCompressor = true;
        if (hasFilter && hasShaper && hasCompressor) return true;
        const ins = incomingEdges.get(node);
        if (!ins) continue;
        for (const prev of ins) {
          if (!seen.has(prev)) {
            seen.add(prev);
            queue.push(prev);
          }
        }
      }
      return false;
    }

    // 桌宠只读采样，不修改路由；宿主断开分析器后立即释放引用，绝不重新接回。
    function releaseAnalyser(analyser) {
      if (!analyser) return;
      if (analysers.delete(analyser)) {
        buffers.delete(analyser);
        tap.analysers = analysers.size;
      }
    }

    const patchedConnect = function connect(dest, ...rest) {
      if (disposed) {
        // 如果外层模组已卸载并把 connect 还原到我们这层，顺带把已停用的包装摘掉。
        if (proto.connect === patchedConnect) {
          try {
            proto.connect = prevConnect;
          } catch {
            // 忽略恢复失败
          }
        }
        return prevConnect.apply(this, [dest, ...rest]);
      }
      try {
        trackEdge(this, dest);
        const ctx = this && this.context;
        // 只认带 Folia 播放链拓扑签名、且接到本 context destination 的 Analyser，其它连接原样透传。
        if (dest && ctx && dest === ctx.destination && isFoliaPlaybackAnalyser(this, ctx)) {
          if (!analysers.has(this)) {
            while (analysers.size >= 6) {
              const oldest = analysers.values().next().value;
              if (!oldest) break;
              releaseAnalyser(oldest);
            }
            analysers.add(this);
            tap.hooked = true;
            tap.hookedAt = tap.hookedAt || Date.now();
            tap.analysers = analysers.size;
          }
        }
      } catch (error) {
        tap.lastError = String((error && error.message) || error);
      }
      return prevConnect.apply(this, [dest, ...rest]);
    };
    proto.connect = patchedConnect;

    const patchedDisconnect = function disconnect(...args) {
      if (disposed) {
        if (hasPrevDisconnect && proto.disconnect === patchedDisconnect) {
          try {
            proto.disconnect = prevDisconnect;
          } catch {
            // 忽略恢复失败
          }
        }
        return hasPrevDisconnect ? prevDisconnect.apply(this, args) : undefined;
      }
      try {
        const src = this;
        const first = args[0];
        let target = null;
        let allOutgoing = false;
        if (!args.length) allOutgoing = true;
        else if (typeof first === 'number') allOutgoing = true;
        else if (first && typeof first === 'object') target = first;
        if (allOutgoing) untrackAllOutgoing(src);
        else if (target) untrackEdge(src, target);
        if (analysers.has(src)) {
          const ctx = src && src.context;
          if (allOutgoing || (ctx && target === ctx.destination)) releaseAnalyser(src);
        }
      } catch (error) {
        tap.lastError = String((error && error.message) || error);
      }
      return hasPrevDisconnect ? prevDisconnect.apply(this, args) : undefined;
    };
    if (hasPrevDisconnect) proto.disconnect = patchedDisconnect;

    function getBuffers(analyser) {
      let entry = buffers.get(analyser);
      if (!entry || entry.freq.length !== analyser.frequencyBinCount) {
        entry = {
          freq: new Uint8Array(analyser.frequencyBinCount),
          freqFloat:
            typeof analyser.getFloatFrequencyData === 'function'
              ? new Float32Array(analyser.frequencyBinCount)
              : null,
          time:
            typeof analyser.getFloatTimeDomainData === 'function'
              ? new Float32Array(analyser.fftSize || 2048)
              : null,
        };
        buffers.set(analyser, entry);
      }
      return entry;
    }

    function normalizeDb(db, floorDb) {
      const safe = Number.isFinite(db) ? Math.max(floorDb, Math.min(0, db)) : floorDb;
      return Math.max(0, Math.min(1, (safe - floorDb) / (0 - floorDb)));
    }

    function readAnalyser(analyser, now) {
      const ctx = analyser.context;
      if (!ctx || ctx.state === 'closed') {
        releaseAnalyser(analyser);
        return null;
      }
      const entry = getBuffers(analyser);
      const bins = entry.freq.length;
      const nyquist = (ctx.sampleRate || 48000) / 2;
      const binAt = (hz) =>
        Math.min(bins - 1, Math.max(0, Math.round((hz / nyquist) * bins)));

      function bandAverageDb(fromHz, toHz) {
        const start = binAt(fromHz);
        const end = binAt(toHz);
        let sum = 0;
        let count = 0;
        for (let i = start; i <= end; i += 1) {
          const db = entry.freqFloat ? entry.freqFloat[i] : entry.freq[i];
          if (Number.isFinite(db) && db > -115) {
            sum += db;
            count += 1;
          }
        }
        return count ? sum / count : -120;
      }

      let bass;
      let mid;
      let high;
      let bassDb;
      let midDb;
      let highDb;
      if (entry.freqFloat && typeof analyser.getFloatFrequencyData === 'function') {
        // 用真实 dBFS 浮点频谱计算频段能量：避免 getByteFrequencyData 在响歌里顶部饱和成 255，
        // 保留鼓点起音的 dB 跳变，再线性映射到 0~1 交给主进程节拍引擎。
        analyser.getFloatFrequencyData(entry.freqFloat);
        bassDb = bandAverageDb(40, 180);
        midDb = bandAverageDb(180, 2000);
        highDb = bandAverageDb(2000, 10000);
        bass = normalizeDb(bassDb, -70);
        mid = normalizeDb(midDb, -75);
        high = normalizeDb(highDb, -80);
      } else {
        analyser.getByteFrequencyData(entry.freq);
        bassDb = bandAverageDb(40, 180);
        midDb = bandAverageDb(180, 2000);
        highDb = bandAverageDb(2000, 10000);
        bass = Math.min(1, (bassDb / 255) * 1.15);
        mid = Math.min(1, (midDb / 255) * 1.2);
        high = Math.min(1, (highDb / 255) * 1.3);
      }
      tap.lastBands = {
        bassDb: Number(bassDb.toFixed(1)),
        midDb: Number(midDb.toFixed(1)),
        highDb: Number(highDb.toFixed(1)),
      };
      let rms = 0;
      if (entry.time && typeof analyser.getFloatTimeDomainData === 'function') {
        try {
          analyser.getFloatTimeDomainData(entry.time);
          let sumSq = 0;
          for (let i = 0; i < entry.time.length; i += 1) {
            sumSq += entry.time[i] * entry.time[i];
          }
          rms = Math.sqrt(sumSq / entry.time.length);
        } catch {
          rms = 0;
        }
      }
      if (!Number.isFinite(rms)) rms = 0;
      if (!entry.time && entry.freqFloat) rms = Math.max(bass, mid) * 0.7;
      return {
        bass,
        mid,
        high,
        rms: Math.min(1, rms * 2.2),
        at: now,
      };
    }

    function sample() {
      if (disposed) return;
      const now = Date.now();
      tickCount += 1;
      let best = null;
      for (const analyser of [...analysers]) {
        if (!analysers.has(analyser)) continue;
        try {
          const frame = readAnalyser(analyser, now);
          if (!frame) continue;
          if (!best || frame.rms + frame.bass > best.rms + best.bass) best = frame;
        } catch (error) {
          tap.lastError = String((error && error.message) || error);
        }
      }
      if (!best) best = { bass: 0, mid: 0, high: 0, rms: 0, at: now };
      tap.lastFrame = best;
      const energetic = best.rms > 0.015 || best.bass > 0.03 || best.mid > 0.06;
      if (energetic) {
        tap.frames += 1;
        lastSentZero = false;
      } else if (lastSentZero && tickCount % 10 !== 0) {
        // 静音时只以 2Hz 发送零帧，让主进程的 active/level 平滑回落后停止广播。
        return;
      }
      if (inFlight) return;
      inFlight = true;
      // 本地 IPC 正常在毫秒级返回；加超时保护，避免一次挂起后本会话节拍采样永久停摆。
      withTimeout(call('beat-frame', best), BEAT_FRAME_TIMEOUT_MS, 'beat-frame')
        .then((result) => {
          tap.sent += 1;
          if (result && result.beat) {
            tap.beats += 1;
            tap.lastBeatAt = Date.now();
          }
          if (!energetic) lastSentZero = true;
        })
        .catch((error) => {
          tap.lastError = String((error && error.message) || error);
        })
        .finally(() => {
          inFlight = false;
        });
    }

    const timer = setInterval(sample, 50);

    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      analysers.clear();
      tap.analysers = 0;
      tap.hooked = false;
      try {
        if (proto.connect === patchedConnect) proto.connect = prevConnect;
      } catch {
        // 忽略恢复失败
      }
      if (hasPrevDisconnect) {
        try {
          if (proto.disconnect === patchedDisconnect) proto.disconnect = prevDisconnect;
        } catch {
          // 忽略恢复失败
        }
      }
      try {
        if (window.__foliaPetBeatTap === tap) delete window.__foliaPetBeatTap;
        delete window.__foliaPetBeatDebug;
      } catch {
        // 忽略
      }
    };
  }

  // 音频图钩子要尽早安装（在 Folia 建播放图之前），卸载时一并还原。
  try {
    const offBeatTap = installBeatTap();
    if (typeof offBeatTap === 'function') cleanups.push(offBeatTap);
  } catch (error) {
    log.warn('安装桌宠节拍采样钩子失败', error);
  }

  // 1. 尝试与主进程握手（主进程可能比渲染层稍晚准备好，失败不阻塞激活）
  try {
    const pong = await call('ping', { at: Date.now() });
    if (!pong || pong.ok !== true) log.warn('桌面宠物主进程握手返回异常', pong);
  } catch (error) {
    log.warn('桌面宠物主进程尚未就绪，稍后由用户操作时重试', error);
  }
  try {
    reportPlaylistCapability();
  } catch {
    // 实验接口探测失败不影响其它功能
  }

  // 2. 设置页
  try {
    const section = folium.registries.settingsSections.register({
      id: 'general',
      label: LOCALE('桌面宠物', 'Desktop Pet'),
      description: LOCALE(
        '透明置顶小窗、内置（小核与噜噜均支持 3D）与自定义形象、歌词气泡、播放互动；M3 提供成长档案；M4 新增节拍律动（仅分析 Folia 播放音频，不使用麦克风）；M5 新增原创 Q 版 3D 小核；M6 新增噜噜自主行为（待机与听歌时都会活动）、偶尔冒泡、桌面短距离散步与摸摸头 / 喂橘子 / 泡澡互动。',
        'Transparent desktop pet with built-in (3D for both Xiaohe and Lulu) / custom skins, lyrics bubble, playback reactions and growth; M4 beat-reactive motion from Folia playback audio only (no microphone); M5 original 3D Xiaohe; M6 Lulu autonomous actions (idle and while listening), occasional bubbles, short desktop strolls and pat / orange / bath interactions.',
      ),
      settings: [
        {
          key: 'visible',
          type: 'boolean',
          label: LOCALE('显示桌宠', 'Show pet'),
          description: LOCALE('关闭后会隐藏桌宠；可在这里或命令面板重新显示。', 'Hide the pet window; show it again here or from commands.'),
          defaultValue: true,
        },
        {
          key: 'locked',
          type: 'boolean',
          label: LOCALE('鼠标穿透', 'Click-through'),
          description: LOCALE('开启后鼠标点击会穿过桌宠，不挡桌面和其他窗口。', 'Mouse clicks pass through the pet.'),
          defaultValue: false,
        },
        {
          key: 'alwaysOnTop',
          type: 'boolean',
          label: LOCALE('窗口置顶', 'Always on top'),
          description: LOCALE('让桌宠显示在普通窗口上方。', 'Keep the pet above normal windows.'),
          defaultValue: true,
        },
        {
          key: 'skin',
          type: 'select',
          label: LOCALE('内置宠物形象', 'Built-in pet skin'),
          description: LOCALE(
            '内置「小核同学」与「噜噜」；自定义图片 / GIF 请在桌宠右键菜单或命令面板打开「桌宠设置中心 → 形象管理」。',
            'Choose Xiaohe or Lulu. For custom image/GIF skins, open “Manage custom skins” from the pet context menu or command palette.',
          ),
          defaultValue: 'xiaohe',
          options: [
            { value: 'xiaohe', label: LOCALE('小核同学', 'Xiaohe') },
            { value: 'lulu', label: LOCALE('噜噜', 'Lulu') },
          ],
        },
        {
          key: 'lyricBubble',
          type: 'boolean',
          label: LOCALE('歌词气泡', 'Lyrics bubble'),
          description: LOCALE('播放时在桌宠旁边显示透明歌词，不遮挡脸；关闭后只提示歌名。', 'Show transparent lyrics beside the pet while playing without covering its face; when off, only song titles appear.'),
          defaultValue: true,
        },
        {
          key: 'lyricFontSize',
          type: 'number',
          label: LOCALE('歌词字号（像素）', 'Lyrics font size (px)'),
          description: LOCALE(
            '范围 8～24 像素，默认 14；调大或调小歌词与歌名气泡的字号，其他气泡保持不变。',
            '8–24 px, default 14; adjust the font size of lyric and song-title bubbles only.',
          ),
          min: 8,
          max: 24,
          step: 1,
          defaultValue: 14,
        },
        {
          key: 'lyricDisplay',
          type: 'select',
          label: LOCALE('歌词显示样式', 'Lyrics display style'),
          description: LOCALE(
            '透明：只显示带阴影的文字；气泡：在角色旁加一层半透明圆角底色，文字更清楚，也可随时改回透明。',
            'Transparent: outlined text only; Bubble: a soft translucent rounded card beside the pet for easier reading. Switch anytime.',
          ),
          defaultValue: 'transparent',
          options: [
            { value: 'transparent', label: LOCALE('透明文字', 'Transparent text') },
            { value: 'bubble', label: LOCALE('柔光气泡', 'Soft bubble') },
          ],
        },
        {
          key: 'lyricColor',
          type: 'text',
          label: LOCALE('歌词文字颜色', 'Lyrics text color'),
          description: LOCALE(
            '填十六进制颜色，例如 #ffffff（白）、#fde68a（暖黄）、#ffd0e0（樱粉）、#bfe9ff（天蓝）、#c8f7d4（薄荷）、#e3d4ff（薰衣草）、#ffd2a8（蜜桃）；歌词与歌名统一使用这个颜色。',
            'Hex color such as #ffffff (white), #fde68a (warm yellow), #ffd0e0 (pink), #bfe9ff (sky), #c8f7d4 (mint), #e3d4ff (lavender), #ffd2a8 (peach). Applies to lyrics and song titles.',
          ),
          defaultValue: '#ffffff',
          placeholder: '#ffffff',
        },
        {
          key: 'playbackControls',
          type: 'boolean',
          label: LOCALE('悬浮播放控制条', 'Floating playback controls'),
          description: LOCALE(
            '在桌宠脚边 / 侧下方显示上一曲、播放暂停、下一曲和打乱队列四个按钮；开启鼠标穿透时自动隐藏。',
            'Show previous, play/pause, next and shuffle buttons next to the pet; hidden automatically while click-through is on.',
          ),
          defaultValue: true,
        },
        {
          key: 'playbackControlsMode',
          type: 'select',
          label: LOCALE('控制条显示时机', 'Playback controls visibility'),
          description: LOCALE(
            '自动：鼠标悬停时显示，播放开始或切歌时短暂露出；仅悬停：只有鼠标靠近才显示；始终显示：桌宠可见时常驻。',
            'Auto: show on hover and briefly when playback starts or the song changes; Hover only: show on hover; Always: keep visible while the pet is shown.',
          ),
          defaultValue: 'auto',
          options: [
            { value: 'auto', label: LOCALE('自动（悬停 + 切歌短暂显示）', 'Auto (hover + brief on song change)') },
            { value: 'hover', label: LOCALE('仅悬停显示', 'Hover only') },
            { value: 'always', label: LOCALE('始终显示', 'Always visible') },
          ],
        },
        {
          key: 'playbackControlsPosition',
          type: 'select',
          label: LOCALE('控制条位置', 'Playback controls position'),
          description: LOCALE(
            '自动：桌宠下方有空间就放下方，贴屏幕底部时自动换到空间更充足的一侧，并避开歌词浮窗；也可固定放在左侧、右侧或下方。',
            'Auto: below the pet when there is room, otherwise the roomier side, avoiding the lyrics overlay; or pin to left, right or bottom.',
          ),
          defaultValue: 'auto',
          options: [
            { value: 'auto', label: LOCALE('自动', 'Auto') },
            { value: 'left', label: LOCALE('左侧', 'Left') },
            { value: 'right', label: LOCALE('右侧', 'Right') },
            { value: 'bottom', label: LOCALE('下方', 'Bottom') },
          ],
        },
        {
          key: 'playbackControlsStyle',
          type: 'select',
          label: LOCALE('控制条外观', 'Playback controls appearance'),
          description: LOCALE(
            '暗色玻璃：默认的深色半透明玻璃；轻透玻璃：更通透的磨砂玻璃，透出更多桌面色彩；透明：不显示底板和描边，只保留带阴影的文字与图标。歌曲封面会自动联网获取（网易云音乐优先）并缓存在本机，失败时显示音符占位。',
            'Glass: default dark translucent glass; Light glass: clearer frosted glass that lets more desktop colour through; Transparent: no panel or border, only text and icons with shadows. Song covers are fetched online (NetEase Cloud Music first) and cached locally; falls back to the music-note placeholder on failure.',
          ),
          defaultValue: 'glass',
          options: [
            { value: 'glass', label: LOCALE('暗色玻璃（默认）', 'Glass (default)') },
            { value: 'light', label: LOCALE('轻透玻璃', 'Light glass') },
            { value: 'transparent', label: LOCALE('透明', 'Transparent') },
          ],
        },
        {
          key: 'moodLink',
          type: 'boolean',
          label: LOCALE('歌曲氛围联动', 'Song mood atmosphere'),
          description: LOCALE(
            '听歌时根据歌名、歌手、当前歌词以及播放音频的能量 / BPM 推断氛围（元气动感 / 甜暖心动 / 治愈松弛 / 深夜怀旧 / 专注律动），让桌宠周围出现对应色光与粒子，并微调律动幅度；只读取 Folia 播放信息与播放音频，不联网、不使用麦克风。',
            'While music plays, infer a mood (energetic / sweet / calm / nostalgic / focus) from the song, artist, current lyrics and Folia playback audio energy / BPM, then show a matching glow and particles around the pet with a subtle motion bias. Uses Folia playback info and playback audio only; no network or microphone.',
          ),
          defaultValue: true,
        },
        {
          key: 'moodIntensity',
          type: 'number',
          label: LOCALE('氛围光效强度（30～100）', 'Mood atmosphere intensity (30–100)'),
          description: LOCALE('默认 65；数值越大，桌宠周围的光晕与粒子越明显。', 'Default 65; higher values make the glow and particles around the pet stronger.'),
          min: 30,
          max: 100,
          step: 5,
          defaultValue: 65,
        },
        {
          key: 'xiaohe3d',
          type: 'boolean',
          label: LOCALE('小核 3D 形象', 'Xiaohe 3D model'),
          description: LOCALE(
            '小核同学使用原创 Q 版 3D 实时形象（待机 / 听歌 / 睡觉 / 点击开心）；关闭后改用 2D 图片。',
            'Use the original 3D Xiaohe model (idle / listening / sleeping / happy); turn off to fall back to 2D images.',
          ),
          defaultValue: true,
        },
        {
          key: 'lulu3d',
          type: 'boolean',
          label: LOCALE('噜噜 3D 形象', 'Lulu 3D model'),
          description: LOCALE(
            '噜噜使用 3D 实时形象（待机 / 听歌 / 睡觉 / 点击开心）；关闭后改用 2D 图片。',
            'Use the 3D Lulu model (idle / listening / sleeping / happy); turn off to fall back to 2D images.',
          ),
          defaultValue: true,
        },
        {
          key: 'luluOutfit',
          type: 'select',
          label: LOCALE('噜噜造型换装', 'Lulu outfit'),
          description: LOCALE(
            '经典、晴天出游、冬日滑雪、快乐追踪、你最珍贵、卡拉OK、透明雨衣、搬砖打工、浴帽泡澡、游泳大将共 10 套日常造型；右键菜单「噜噜换装」也可随时切换。',
            'Choose from 10 daily Lulu outfits: Classic, Sunny outing, Snowboarder, Happy tracker, Precious, Karaoke, Raincoat, Brick worker, Bath cap and Swimmer. Also available from the pet context menu.',
          ),
          defaultValue: 'classic',
          options: [
            { value: 'classic', label: LOCALE('经典', 'Classic') },
            { value: 'sunny', label: LOCALE('晴天出游', 'Sunny outing') },
            { value: 'snow', label: LOCALE('冬日滑雪', 'Snowboarder') },
            { value: 'track', label: LOCALE('快乐追踪', 'Happy tracker') },
            { value: 'precious', label: LOCALE('你最珍贵', 'Precious') },
            { value: 'karaoke', label: LOCALE('卡拉OK', 'Karaoke') },
            { value: 'raincoat', label: LOCALE('透明雨衣', 'Raincoat') },
            { value: 'worker', label: LOCALE('搬砖打工', 'Brick worker') },
            { value: 'bath', label: LOCALE('浴帽泡澡', 'Bath cap') },
            { value: 'swim', label: LOCALE('游泳大将', 'Swimmer') },
          ],
        },
        {
          key: 'luluAutoOutfit',
          type: 'boolean',
          label: LOCALE('自动轮换造型', 'Auto-rotate outfits'),
          description: LOCALE(
            '按下方间隔从其余造型中随机洗牌轮换，不会连续重复；动作、泡澡、拖拽或睡眠中顺延，听歌时可正常切换。',
            'Rotate through the other outfits in shuffled order without immediate repeats; deferred during actions, bath, drag or sleep, allowed while listening.',
          ),
          defaultValue: true,
        },
        {
          key: 'luluOutfitIntervalMin',
          type: 'select',
          label: LOCALE('自动轮换间隔', 'Auto-rotate interval'),
          description: LOCALE('默认每 10 分钟换一套；手动换装后重新计时。', 'Default every 10 minutes; manual switches restart the timer.'),
          defaultValue: '10',
          options: [
            { value: '5', label: LOCALE('每 5 分钟', 'Every 5 min') },
            { value: '10', label: LOCALE('每 10 分钟', 'Every 10 min') },
            { value: '15', label: LOCALE('每 15 分钟', 'Every 15 min') },
            { value: '30', label: LOCALE('每 30 分钟', 'Every 30 min') },
            { value: '60', label: LOCALE('每 60 分钟', 'Every 60 min') },
          ],
        },
        {
          key: 'weatherLink',
          type: 'boolean',
          label: LOCALE('天气联动换装', 'Weather-linked outfits'),
          description: LOCALE(
            '开启后会优先通过 IPv4 粗略定位所在城市（区县级优先，英文地名自动反查中文）并获取当前天气，每 30 分钟刷新：雨雪→透明雨衣，高温→游泳大将，晴朗→经典/晴天出游/卡拉OK，寒冷→浴帽泡澡/冬日滑雪/经典/卡拉OK；关闭后停止天气定位与天气请求（歌曲封面和歌单仍会按需联网），不影响手动换装与自动轮换。',
            'Prefers IPv4 for coarse city/district location (English place names are localized to Chinese) and current weather refreshed every 30 min: rain/snow → raincoat, hot → swimmer, clear → classic/sunny outing/karaoke, cold → bath cap/snowboarder/classic/karaoke. Turn off to stop location and weather requests (cover art and playlists may still use the network on demand); manual switching and rotation still work.',
          ),
          defaultValue: true,
        },
        {
          key: 'petNickname',
          type: 'text',
          label: LOCALE('怎么称呼你', 'How to call you'),
          description: LOCALE(
            '最多 12 个字，气泡台词中的 {name} 会替换成这个称呼；留空时用“你”。',
            'Up to 12 characters; {name} in pet lines is replaced with it. Empty falls back to “你”.',
          ),
          defaultValue: '',
          placeholder: '例如：阿明',
        },
        {
          key: 'doubleClickAction',
          type: 'select',
          label: LOCALE('双击桌宠', 'Double-click action'),
          description: LOCALE(
            '默认双击打开 Folia 主窗口；也可以改成触发随机动作 / 表情彩蛋。',
            'Choose whether double-click opens the Folia window or triggers a random action / emote.',
          ),
          defaultValue: 'openFolia',
          options: [
            { value: 'openFolia', label: LOCALE('打开 Folia 主窗口', 'Open Folia') },
            { value: 'emote', label: LOCALE('随机动作 / 表情彩蛋', 'Random action / emote') },
          ],
        },
        {
          key: 'autonomousBehavior',
          type: 'boolean',
          label: LOCALE('桌宠自主行为', 'Pet autonomous actions'),
          description: LOCALE(
            '开启后小核与噜噜在待机和听歌时都会自己张望、伸懒腰、打哈欠、挠头、小跳等；小核还会挑眉、wink、抖耳机、歪天线和抱橘子；听歌时保留播放摇摆并叠加小动作。',
            'Let Xiaohe and Lulu act on their own while idle or listening to music, keeping the playback sway underneath.',
          ),
          defaultValue: true,
        },
        {
          key: 'autonomousBubble',
          type: 'boolean',
          label: LOCALE('桌宠偶尔冒泡', 'Pet occasional bubbles'),
          description: LOCALE(
            '自主行为时偶尔冒出一句短话；只在没有其他短时气泡时出现，听歌时短暂显示后恢复歌词。',
            'Occasionally show a short line during autonomous actions when no other temporary bubble is active; while listening it briefly replaces the lyric and then returns.',
          ),
          defaultValue: true,
        },
        {
          key: 'desktopRoam',
          type: 'boolean',
          label: LOCALE('桌面散步', 'Desktop stroll'),
          description: LOCALE(
            '启动后先静止 8 秒（被打断恢复时先静止 5 秒），之后按固定节拍循环：移动 2 秒（约 90 像素）→ 静止 20 秒，每 4 次移动中有 1 次改为 1.5 秒小跑（约 120 像素）。听歌、暂停与未播放时都会触发；拖动、右键菜单、设置中心、「陪我歇会儿」、隐藏或开启鼠标穿透时会中止。',
            'After an initial 8 s pause (5 s after an interruption), cycles a 2 s walk (~90 px) and 20 s of rest; every 4th move is a 1.5 s jog (~120 px). Runs while playing, paused or stopped; stops while dragging, in menus/settings, resting, hidden, or click-through is on.',
          ),
          defaultValue: true,
        },
        {
          key: 'beatReactive',
          type: 'boolean',
          label: LOCALE('节拍律动', 'Beat-reactive motion'),
          description: LOCALE(
            '播放音乐时让桌宠跟随 Folia 播放音频的节拍弹跳、摇摆（只分析正在播放的声音，不使用麦克风）。',
            'Make the pet bounce and sway to the beat of audio playing in Folia (playback audio only, no microphone).',
          ),
          defaultValue: true,
        },
        {
          key: 'beatIntensity',
          type: 'number',
          label: LOCALE('节拍律动强度（20～100）', 'Beat intensity (20–100)'),
          description: LOCALE('默认 60；数值越大，跟随节拍的弹跳和摇摆越明显。', 'Default 60; higher values make beat motion more pronounced.'),
          min: 20,
          max: 100,
          step: 5,
          defaultValue: 60,
        },
        {
          key: 'size',
          type: 'number',
          label: LOCALE('桌宠大小（像素）', 'Pet size (px)'),
          description: LOCALE('范围 100～360 像素，默认 140。', '100–360 px, default 140.'),
          min: 100,
          max: 360,
          step: 10,
          defaultValue: 140,
        },
      ],
    });
    settingsAccess = section && section.settings ? section.settings : null;
  } catch (error) {
    log.warn('注册桌宠设置页失败', error);
  }

  // 3. 设置页初始值同步 + 修改回写主进程
  if (settingsAccess) {
    try {
      const result = await call('get-config');
      if (result && result.ok && result.config) {
        applyConfigToControls(result.config, true);
      }
    } catch (error) {
      log.warn('读取桌宠初始配置失败', error);
    }

    if (typeof settingsAccess.onChange === 'function') {
      const offChange = settingsAccess.onChange(() => {
        if (applyingRemote) return;
        const current = readControlValues();
        if (!current) return;
        const patch = {};
        for (const key of PATCH_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(current, key)) continue;
          if (lastControlValues && lastControlValues[key] === current[key]) continue;
          if (!lastControlValues && lastConfig && lastConfig[key] === current[key]) continue;
          if (key === 'lyricColor') {
            const raw = String(current[key] == null ? '' : current[key]).trim().toLowerCase();
            const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(raw);
            // 输入 hex 的过程中不把半截值提交给主进程，避免输入框被默认值重置。
            if (!match) continue;
            const hex = match[1];
            patch.lyricColor = `#${hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex}`;
            continue;
          }
          patch[key] = current[key];
        }
        lastControlValues = { ...current };
        // 下拉框只可能返回内置形象；若没有实际变化，patch 不会带 skin。
        if (typeof patch.skin === 'string' && !BUILTIN_SKIN_IDS.includes(patch.skin)) {
          delete patch.skin;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'luluOutfitIntervalMin')) {
          const minutes = Number(patch.luluOutfitIntervalMin);
          patch.luluOutfitIntervalMin = Number.isFinite(minutes) ? minutes : 10;
        }
        if (Object.keys(patch).length === 0) return;
        lastConfig = { ...(lastConfig || {}), ...patch };
        call('apply-settings', patch).catch((error) => {
          log.warn('保存桌宠设置失败', error);
        });
      });
      if (typeof offChange === 'function') cleanups.push(offChange);
    }
  }

  // 4. 监听主进程推送的配置（右键菜单修改后也同步设置控件）
  if (folium.rpc && typeof folium.rpc.on === 'function') {
    try {
      const offConfig = folium.rpc.on('pet-config', (payload) => {
        const config = payload && payload.config ? payload.config : payload;
        if (!config) return;
        applyConfigToControls(config, false);
      });
      if (typeof offConfig === 'function') cleanups.push(offConfig);
    } catch (error) {
      log.warn('订阅桌宠配置推送失败', error);
    }
    try {
      const offPlayback = folium.rpc.on('pet-playback', (payload) => {
        const action = payload && typeof payload.action === 'string' ? payload.action : '';
        const seconds = payload && payload.seconds !== undefined ? payload.seconds : undefined;
        const requestId = payload && payload.requestId !== undefined ? payload.requestId : undefined;
        const result = invokePlaybackAction(action, {
          silent: action === 'shuffle' || action === 'query',
          seconds,
          requestId,
        });
        // 成功也回传：主进程据此同步收藏状态 / 进度条；失败时回到主进程让悬浮控制条抖动提示。
        call('playback-action-result', {
          action,
          requestId,
          ok: result.ok,
          reason: result.reason || '',
          message: result.message || '',
          liked: result.liked,
          canLike: result.canLike,
          likeReady: result.likeReady,
          seconds: result.seconds,
          state: result.state,
          position: result.position,
          duration: result.duration,
        }).catch(() => {});
      });
      if (typeof offPlayback === 'function') cleanups.push(offPlayback);
    } catch (error) {
      log.warn('订阅播放控制事件失败', error);
    }
    // 用户在 Folia 自己的界面点收藏 / 取消收藏时同步给桌宠控制条，避免两边状态不一致。
    try {
      if (folium.events && typeof folium.events.on === 'function') {
        const offLike = folium.events.on('playback.likeChanged', (event) => {
          const liked = Boolean(event && event.liked);
          call('playback-like-sync', { liked }).catch(() => {});
        });
        if (typeof offLike === 'function') cleanups.push(offLike);
        for (const eventName of ['playback.songChanged', 'account.changed']) {
          const offProbe = folium.events.on(eventName, () => {
            probePlaylistCapability(false);
          });
          if (typeof offProbe === 'function') cleanups.push(offProbe);
        }
      }
    } catch (error) {
      log.warn('订阅收藏变化事件失败', error);
    }
    // 0.9.7：主进程转发的歌单读取 / 加入歌单动作，结果统一通过 playlist-action-result 回传。
    try {
      const offPlaylist = folium.rpc.on('pet-playlists', (payload) => {
        const info = payload && typeof payload === 'object' ? payload : {};
        const action = String(info.action || '');
        const requestId = info.requestId;
        const reply = (result) => {
          call('playlist-action-result', result).catch(() => {});
        };
        if (action === 'list') {
          const capability = probePlaylistCapability(false);
          if (!capability.available) {
            reply({ ok: false, action: 'list', requestId, reason: capability.reason || 'unsupported' });
            return;
          }
          listNeteasePlaylists(requestId).then(reply);
          return;
        }
        if (action === 'add') {
          const capability = probePlaylistCapability(false);
          if (!capability.available) {
            reply({ ok: false, action: 'add', requestId, reason: capability.reason || 'unsupported' });
            return;
          }
          addNeteasePlaylistSong({ requestId, playlistId: info.playlistId, songId: info.songId, playlistName: info.playlistName }).then(reply);
          return;
        }
        reply({ ok: false, action, requestId, reason: 'unsupported' });
      });
      if (typeof offPlaylist === 'function') cleanups.push(offPlaylist);
    } catch (error) {
      log.warn('订阅歌单操作失败', error);
    }
  }

  // 5. 命令面板
  const commands = [
    {
      id: 'pet-toggle-visible',
      label: LOCALE('桌宠：显示 / 隐藏', 'Pet: show / hide'),
      description: LOCALE('显示或隐藏桌面上的宠物窗口。', 'Show or hide the desktop pet window.'),
      keywords: ['桌宠', '宠物', '显示', '隐藏', 'pet', 'visible'],
      run: async () => {
        const result = await call('pet-command', 'toggle-visible');
        toast(result && result.visible ? '桌宠已显示' : '桌宠已隐藏');
        return result;
      },
    },
    {
      id: 'pet-toggle-lock',
      label: LOCALE('桌宠：切换鼠标穿透', 'Pet: toggle click-through'),
      description: LOCALE('开启后点击会穿过桌宠，适合全屏看歌词或打游戏。', 'Let mouse clicks pass through the pet.'),
      keywords: ['桌宠', '穿透', '锁定', '鼠标', 'pet', 'lock', 'through'],
      run: async () => {
        const result = await call('pet-command', 'toggle-lock');
        toast(result && result.locked ? '桌宠已开启鼠标穿透' : '桌宠已关闭鼠标穿透');
        return result;
      },
    },
    {
      id: 'pet-toggle-bubble',
      label: LOCALE('桌宠：切换歌词气泡', 'Pet: toggle lyrics bubble'),
      description: LOCALE('开启或关闭桌宠头顶的歌词气泡。', 'Turn the lyrics bubble above the pet on or off.'),
      keywords: ['桌宠', '歌词', '气泡', '歌词气泡', 'pet', 'lyric', 'bubble'],
      run: async () => {
        const result = await call('pet-command', 'toggle-bubble');
        toast(result && result.lyricBubble ? '已开启歌词气泡' : '已关闭歌词气泡');
        return result;
      },
    },
    {
      id: 'pet-playback-previous',
      label: LOCALE('桌宠：上一曲', 'Pet: previous track'),
      description: LOCALE('控制 Folia 播放队列的上一曲。', 'Play the previous track in Folia.'),
      keywords: ['桌宠', '音乐', '播放', '上一曲', '上一首', 'pet', 'music', 'previous', 'track'],
      run: async () => {
        const result = invokePlaybackAction('previous');
        if (result.ok) toast('上一曲');
        return result;
      },
    },
    {
      id: 'pet-playback-toggle',
      label: LOCALE('桌宠：播放 / 暂停', 'Pet: play / pause'),
      description: LOCALE('切换 Folia 当前歌曲的播放与暂停。', 'Toggle play / pause in Folia.'),
      keywords: ['桌宠', '音乐', '播放', '暂停', '继续', 'pet', 'music', 'play', 'pause', 'toggle'],
      run: async () => {
        const result = invokePlaybackAction('toggle');
        if (result.ok) toast('已切换播放 / 暂停');
        return result;
      },
    },
    {
      id: 'pet-playback-next',
      label: LOCALE('桌宠：下一曲', 'Pet: next track'),
      description: LOCALE('控制 Folia 播放队列的下一曲。', 'Play the next track in Folia.'),
      keywords: ['桌宠', '音乐', '播放', '下一曲', '下一首', 'pet', 'music', 'next', 'track'],
      run: async () => {
        const result = invokePlaybackAction('next');
        if (result.ok) toast('下一曲');
        return result;
      },
    },
    {
      id: 'pet-playback-shuffle',
      label: LOCALE('桌宠：打乱队列', 'Pet: shuffle queue'),
      description: LOCALE('打乱 Folia 当前的播放队列；无法打乱时会提示原因。', 'Shuffle the current Folia play queue.'),
      keywords: ['桌宠', '音乐', '播放', '打乱', '随机', '队列', 'pet', 'music', 'shuffle', 'queue'],
      run: async () => invokePlaybackAction('shuffle'),
    },
    {
      id: 'pet-toggle-mood',
      label: LOCALE('桌宠：切换歌曲氛围联动', 'Pet: toggle song mood atmosphere'),
      description: LOCALE('开启或关闭跟随歌曲氛围变化的光晕、粒子与律动微调。', 'Turn the song mood glow, particles and motion bias on or off.'),
      keywords: ['桌宠', '氛围', '光效', '情绪', '歌曲', 'pet', 'mood', 'atmosphere', 'glow'],
      run: async () => {
        const result = await call('pet-command', 'toggle-mood');
        toast(result && result.moodLink ? '已开启歌曲氛围联动' : '已关闭歌曲氛围联动');
        return result;
      },
    },
    {
      id: 'pet-toggle-beat',
      label: LOCALE('桌宠：切换节拍律动', 'Pet: toggle beat-reactive motion'),
      description: LOCALE(
        '开启或关闭跟随 Folia 播放音频的节拍律动（仅分析播放音频，不使用麦克风）。',
        'Turn beat-reactive motion from Folia playback audio on or off (no microphone).',
      ),
      keywords: ['桌宠', '节拍', '律动', '音乐', '摇摆', 'pet', 'beat', 'rhythm'],
      run: async () => {
        const result = await call('pet-command', 'toggle-beat');
        toast(
          result && result.beatReactive
            ? `已开启节拍律动（强度 ${result.beatIntensity}）`
            : '已关闭节拍律动',
        );
        return result;
      },
    },
    {
      id: 'pet-toggle-autonomy',
      label: LOCALE('桌宠：切换自主行为', 'Pet: toggle autonomous actions'),
      description: LOCALE('开启或关闭小核与噜噜在待机和听歌时自己活动（张望、伸懒腰、打哈欠、挑眉、wink 等）。', 'Turn Xiaohe and Lulu autonomous actions on or off while idle or listening.'),
      keywords: ['桌宠', '小核', '噜噜', '自主', '行为', '动作', 'pet', 'xiaohe', 'lulu', 'autonomy'],
      run: async () => {
        const result = await call('pet-command', 'toggle-autonomy');
        toast(result && result.autonomousBehavior ? '已开启桌宠自主行为' : '已关闭桌宠自主行为');
        return result;
      },
    },
    {
      id: 'pet-toggle-autobubble',
      label: LOCALE('桌宠：切换偶尔冒泡', 'Pet: toggle occasional bubbles'),
      description: LOCALE('开启或关闭小核与噜噜自主行为时偶尔冒出的短句气泡。', 'Turn the pet’s occasional short bubbles on or off.'),
      keywords: ['桌宠', '小核', '噜噜', '冒泡', '气泡', 'pet', 'xiaohe', 'lulu', 'bubble'],
      run: async () => {
        const result = await call('pet-command', 'toggle-autobubble');
        toast(result && result.autonomousBubble ? '已开启桌宠偶尔冒泡' : '已关闭桌宠偶尔冒泡');
        return result;
      },
    },
    {
      id: 'pet-toggle-roam',
      label: LOCALE('桌宠：切换桌面散步', 'Pet: toggle desktop stroll'),
      description: LOCALE('开启或关闭固定节拍的桌面散步：走动或小跑，听歌、暂停时也会触发。', 'Turn the fixed-rhythm desktop stroll on or off; the pet walks or jogs even while music is playing or paused.'),
      keywords: ['桌宠', '散步', '溜达', '移动', 'pet', 'roam', 'walk'],
      run: async () => {
        const result = await call('pet-command', 'toggle-roam');
        toast(result && result.desktopRoam ? '已开启桌面散步' : '已关闭桌面散步');
        return result;
      },
    },
    {
      id: 'pet-growth',
      label: LOCALE('桌宠：查看成长状态', 'Pet: view growth progress'),
      description: LOCALE('查看当前等级、陪伴天数、成长值与点击互动次数。', 'View level, companion days, growth points and click interactions.'),
      keywords: ['桌宠', '成长', '等级', '经验', '陪伴', 'pet', 'growth', 'level'],
      run: async () => {
        const result = await call('pet-command', 'growth-summary');
        const g = result && result.growth ? result.growth : null;
        if (!g) {
          toast('暂时读不到成长档案');
        } else {
          const label = result && result.skinLabel ? result.skinLabel : '桌宠';
          const ix = g.interactions || {};
          toast(
            `「${label}」Lv.${g.level} · 陪伴第 ${g.companionDays} 天 · 成长值 ${g.exp} · 点击 ${ix.clicks || 0}`,
          );
        }
        return result;
      },
    },
    {
      id: 'pet-switch-skin',
      label: LOCALE('桌宠：切换下一个形象', 'Pet: switch to next skin'),
      description: LOCALE('依次切换内置与自定义形象；自定义形象可在「桌宠设置中心 → 形象管理」中导入。', 'Cycle through built-in and custom skins; import new ones in the Skin Management tab of the Desktop Pet Settings Center.'),
      keywords: ['桌宠', '形象', '皮肤', '小核', '噜噜', '自定义', 'pet', 'skin', 'next'],
      run: async () => {
        const result = await call('pet-command', 'next-skin');
        const label = result && result.skinLabel ? result.skinLabel : '';
        toast(label ? `已切换为「${label}」` : '已切换形象');
        return result;
      },
    },
    {
      id: 'pet-open-settings',
      label: LOCALE('桌宠：打开桌宠设置中心', 'Pet: open settings center'),
      description: LOCALE(
        '打开独立的「桌宠设置中心」窗口，在「桌宠设置」标签页集中调整显示、歌词、3D、换装、行为与互动，也可切换到「形象管理」标签页。',
        'Open the standalone Desktop Pet Settings Center with Pet Settings and Skin Management tabs.',
      ),
      keywords: ['桌宠', '设置', '设置中心', '歌词', '换装', '互动', 'pet', 'settings', 'center'],
      run: async () => {
        const result = await call('pet-command', 'manage-settings');
        toast('已打开桌宠设置中心');
        return result;
      },
    },
    {
      id: 'pet-manage-skins',
      label: LOCALE('桌宠：打开形象管理', 'Pet: manage custom skins'),
      description: LOCALE(
        '打开桌宠设置中心的「形象管理」标签页：导入 PNG / GIF / APNG / WebP，单图使用或按待机/听歌/休息/开心替换，也可以复制默认皮肤后再修改。',
        'Open the Skin Management tab in the Desktop Pet Settings Center: import PNG/GIF/APNG/WebP, use a single image or replace each state, and duplicate built-in skins.',
      ),
      keywords: ['桌宠', '形象', '皮肤', '自定义', '导入', '图片', 'gif', 'webp', '管理', 'pet', 'skin', 'manager'],
      run: async () => {
        const result = await call('pet-command', 'manage-skins');
        toast('已打开形象管理');
        return result;
      },
    },
    {
      id: 'pet-listening-report',
      label: LOCALE('桌宠：听歌陪伴周报', 'Pet: listening companion weekly report'),
      description: LOCALE(
        '打开桌宠设置中心的「听歌陪伴」标签页：查看今天、本周与累计听歌时长、常听歌曲和歌手、最活跃时段，并导出周报 PNG。所有统计只保存在本机。',
        'Open the Listening Companion tab: view today/week/all-time listening time, top songs and artists, peak hour, and export a weekly report PNG. Everything stays local.',
      ),
      keywords: ['桌宠', '听歌', '陪伴', '周报', '统计', '时长', '歌单', '导出', 'png', 'pet', 'listening', 'report'],
      run: async () => {
        const result = await call('pet-command', 'manage-listening');
        toast('已打开听歌陪伴周报');
        return result;
      },
    },
    {
      id: 'pet-toggle-rest',
      label: LOCALE('桌宠：陪我歇会儿 / 结束歇息', 'Pet: rest together / end rest'),
      description: LOCALE('让桌宠滑到屏幕右下角打盹（显示 Z），再次执行结束歇息。', 'Let the pet doze in the bottom-right corner, or end the rest.'),
      keywords: ['桌宠', '歇息', '休息', '打盹', '陪我', 'pet', 'rest', 'nap'],
      run: async () => {
        const result = await call('pet-command', 'toggle-rest');
        toast(result && result.resting ? '好呀，陪你歇会儿' : '歇息结束');
        return result;
      },
    },
    {
      id: 'pet-random-emote',
      label: LOCALE('桌宠：随机表情动作', 'Pet: random emote'),
      description: LOCALE('让桌宠立刻做一个随机动作或表情彩蛋。', 'Trigger a random pet action or emote.'),
      keywords: ['桌宠', '随机', '动作', '表情', '彩蛋', 'pet', 'random', 'emote'],
      run: async () => {
        const result = await call('pet-command', 'random-emote');
        return result;
      },
    },
    {
      id: 'pet-reset-position',
      label: LOCALE('桌宠：重置位置', 'Pet: reset position'),
      description: LOCALE('把桌宠收回主屏幕右下角并恢复显示。', 'Move the pet back to the bottom-right corner.'),
      keywords: ['桌宠', '位置', '重置', '回家', 'pet', 'reset', 'position'],
      run: async () => {
        const result = await call('pet-command', 'reset-position');
        toast('桌宠已回到右下角');
        return result;
      },
    },
    {
      id: 'pet-open-folia',
      label: LOCALE('桌宠：打开 Folia 主窗口', 'Pet: open Folia window'),
      description: LOCALE('从桌宠唤起 Folia 主窗口。', 'Bring the Folia main window to the front.'),
      keywords: ['桌宠', '打开', 'Folia', '窗口', 'pet', 'open'],
      run: async () => {
        const result = await call('pet-command', 'open-folia');
        toast('已切换到 Folia');
        return result;
      },
    },
  ];

  for (const command of commands) {
    try {
      folium.registries.commands.register({ ...command, globalShortcut: true });
    } catch (error) {
      log.warn('注册桌宠命令失败', command.id, error);
    }
  }

  // 6. 卸载清理
  const cleanup = () => {
    clearPlaylistProbeTimer();
    for (const off of cleanups.splice(0)) {
      try {
        if (typeof off === 'function') off();
      } catch {
        // 忽略清理失败
      }
    }
  };
  if (typeof folium.onDispose === 'function') {
    try {
      folium.onDispose(cleanup);
    } catch {
      // 忽略
    }
  }
}