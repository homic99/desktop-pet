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
  const likeBtn = pill ? pill.querySelector('[data-action="like"]') : null;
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

  const view = {
    playing: false,
    playbackState: 'stopped',
    song: '',
    artist: '',
    position: 0,
    duration: 0,
    confirmedPosition: 0,
    liked: false,
    canLike: false,
    likeReady: false,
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
  };
  const CONTROL_STYLES = ['glass', 'light', 'transparent'];
  let coverLoadSeq = 0;
  let liveTimer = null;
  let playlistTitleTimer = null;
  let toastTimer = null;
  let toastHideTimer = null;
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
    };
    coverImg.onerror = () => {
      if (seq !== coverLoadSeq) return;
      coverImg.hidden = true;
      coverBtn.classList.remove('has-cover');
      coverBtn.dataset.coverState = 'fallback';
      view.coverState = 'fallback';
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
        moodChip.hidden = false;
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
    const timeText = `${formatTime(shownPosition)} / ${formatTime(duration)}`;
    timeLabel.textContent = timeText;
    slider.setAttribute('aria-valuetext', timeText);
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
      const artistText = hasSong
        ? view.artist || '未知歌手'
        : view.playbackState === 'paused'
          ? '已暂停'
          : '在 Folia 点一首歌吧';
      artistEl.textContent = artistText;
      artistEl.title = artistText;
    }
    if (coverBtn) {
      const label = hasSong ? `打开 Folia · ${view.song}` : '打开 Folia';
      coverBtn.setAttribute('aria-label', label);
      coverBtn.title = label;
    }

    applyPlayingVisual();
    renderMood(p.mood);
    updateLikeButton();
    updatePlaylistButton();
    renderProgress();
  }

  function updateVisibility(payload) {
    const visible = !payload || payload.visible !== false;
    stage.classList.toggle('is-visible', visible);
    if (visible) {
      stage.removeAttribute('aria-hidden');
    } else {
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
      sendAction(action);
      if (action === 'shuffle') pulse(shuffleBtn, 'is-pulse', 360);
      if (action === 'focus') pulse(coverBtn, 'is-pulse', 360);
    });

    pill.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      sendInteraction(true);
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
  }

  window.addEventListener('pointerup', () => sendInteraction(false));
  window.addEventListener('pointercancel', () => sendInteraction(false));
  window.addEventListener('blur', () => {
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
    mood: view.mood ? { id: view.mood.id, label: view.mood.label, bpm: view.mood.bpm || 0 } : null,
    style: view.style,
    coverState: coverBtn && coverBtn.dataset.coverState ? coverBtn.dataset.coverState : 'fallback',
    hasCover: Boolean(coverBtn && coverBtn.classList.contains('has-cover')),
    coverRev: view.coverRev,
    coverCacheKey: view.coverCacheKey,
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