'use strict';

// 桌面宠物 · 迷你播放器歌曲封面：按歌曲来源 / ID 拉取公开封面图，校验后落盘缓存。
// 说明：Folia 暴露给模组的公开播放快照只含 id / title / artist / album / source / ref，不含 coverUrl；
// 因此对网易云歌曲使用公开歌曲详情接口取 album.picUrl，其他来源或失败时返回 null，由控制条回退到音符占位。
// 本模块不依赖 Electron，所有网络与时间函数都可注入，方便单元测试。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CACHE_DIR_NAME = 'cover-cache';
const CACHE_MAX_ENTRIES = 80;
const CACHE_MAX_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_JSON_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 6000;
const NETEASE_SOURCES = new Set(['netease', 'netease-cloud-music', 'netease_cloud_music']);
const VALID_SONG_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const REQUEST_HEADERS = Object.freeze({
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
  Referer: 'https://music.163.com/',
});

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function normalizeHttpUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (parsed.protocol === 'http:' && /(^|\.)126\.net$/i.test(parsed.hostname)) {
      parsed.protocol = 'https:';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function describeSong(sourceSong) {
  const song = sourceSong && typeof sourceSong === 'object' ? sourceSong : {};
  const coverUrl = normalizeHttpUrl(song.coverUrl);
  if (coverUrl) {
    return {
      fetchKind: 'url',
      source: 'url',
      songId: '',
      cacheKey: `url:${sha256(coverUrl).slice(0, 32)}`,
      coverUrl,
    };
  }

  const source = String(song.source || song.providerId || '').trim().toLowerCase();
  const rawId = song.songId ?? song.id;
  const songId =
    rawId === null || rawId === undefined || typeof rawId === 'object' ? '' : String(rawId).trim();
  if (source && songId && VALID_SONG_ID.test(songId)) {
    if (NETEASE_SOURCES.has(source)) {
      return {
        fetchKind: 'netease',
        source,
        songId,
        cacheKey: `netease:${songId}`,
        coverUrl: '',
      };
    }
    return {
      fetchKind: 'unsupported',
      source,
      songId,
      cacheKey: `${source}:${songId}`,
      coverUrl: '',
    };
  }

  return { fetchKind: 'none', source, songId, cacheKey: '', coverUrl: '' };
}

function neteaseSongDetailUrl(songId) {
  const id = encodeURIComponent(String(songId || ''));
  return `https://music.163.com/api/song/detail/?id=${id}&ids=%5B${id}%5D`;
}

// 网易云原图可能超过 8MB；126.net 图片服务支持 param=300y300 返回 300×300 缩略图（约 100~200KB）。
function preferNeteaseThumbnail(url) {
  try {
    const parsed = new URL(url);
    if (/(^|\.)126\.net$/i.test(parsed.hostname) && !parsed.searchParams.has('param')) {
      parsed.searchParams.set('param', '300y300');
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function extractNeteaseCoverUrl(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const songs = Array.isArray(payload.songs) ? payload.songs : [];
  for (const entry of songs) {
    if (!entry || typeof entry !== 'object') continue;
    const album = entry.album && typeof entry.album === 'object' ? entry.album : {};
    const candidates = [album.picUrl, album.pic_url, album.blurPicUrl, entry.picUrl];
    for (const candidate of candidates) {
      const url = normalizeHttpUrl(candidate);
      if (!url) continue;
      try {
        const host = new URL(url).hostname;
        if (/(^|\.)126\.net$/i.test(host)) return url;
      } catch {
        // 忽略无效地址
      }
    }
  }
  return '';
}

function detectImageMime(buffer) {
  if (!buffer || typeof buffer.length !== 'number' || buffer.length < 4) return '';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 6) {
    const head = buffer.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
  }
  return '';
}

function toDataUrl(mimeType, buffer) {
  return `data:${mimeType};base64,${Buffer.from(buffer).toString('base64')}`;
}

function cacheFileName(cacheKey) {
  return `${sha256(cacheKey)}.json`;
}

function decodeCachedEntry(text, cacheKey) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || parsed.key !== cacheKey) return null;
  const mimeType = String(parsed.mimeType || '');
  const data = typeof parsed.data === 'string' ? parsed.data : '';
  if (!ALLOWED_MIME.has(mimeType) || !data || data.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 16) {
    return null;
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  return { mimeType, data, dataUrl: `data:${mimeType};base64,${data}`, savedAt: Number(parsed.savedAt) || 0 };
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  if (controller) {
    timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // 忽略
      }
    }, Math.max(100, Number(timeoutMs) || FETCH_TIMEOUT_MS));
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  try {
    return await fetchImpl(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class CoverArtService {
  constructor(options = {}) {
    this.cacheDir = typeof options.cacheDir === 'string' ? options.cacheDir : '';
    this.fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
    this.now = typeof options.now === 'function' ? options.now : Date.now;
    this.maxEntries = Math.max(1, Number(options.maxEntries) || CACHE_MAX_ENTRIES);
    this.maxBytes = Math.max(1024, Number(options.maxBytes) || CACHE_MAX_BYTES);
    this.timeoutMs = Math.max(100, Number(options.timeoutMs) || FETCH_TIMEOUT_MS);
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.memory = new Map();
    this.inflight = new Map();
  }

  describe(song) {
    return describeSong(song);
  }

  // 同步读取内存或磁盘缓存；磁盘失败 / 损坏时静默回退。
  getCached(song) {
    try {
      const info = describeSong(song);
      if (!info.cacheKey) return '';
      const hit = this.memory.get(info.cacheKey);
      if (hit && hit.dataUrl) return hit.dataUrl;
      if (!this.cacheDir) return '';
      const file = path.join(this.cacheDir, cacheFileName(info.cacheKey));
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES * 1.5 + 1024) return '';
      const entry = decodeCachedEntry(fs.readFileSync(file, 'utf8'), info.cacheKey);
      if (!entry) {
        try {
          fs.rmSync(file, { force: true });
        } catch {
          // 忽略损坏缓存清理失败
        }
        return '';
      }
      this.memory.set(info.cacheKey, entry);
      return entry.dataUrl;
    } catch {
      return '';
    }
  }

  async resolve(song) {
    const info = describeSong(song);
    if (!info.cacheKey || info.fetchKind === 'none' || info.fetchKind === 'unsupported') return null;
    const cached = this.getCached(song);
    if (cached) {
      const hit = this.memory.get(info.cacheKey);
      return {
        cacheKey: info.cacheKey,
        dataUrl: cached,
        mimeType: hit ? hit.mimeType : '',
        fromCache: true,
      };
    }
    if (this.inflight.has(info.cacheKey)) {
      return this.inflight.get(info.cacheKey);
    }
    const task = this.fetchAndCache(info)
      .catch((error) => {
        this.log(`fetch failed key=${info.cacheKey} reason=${String((error && error.message) || error).slice(0, 160)}`);
        return null;
      })
      .finally(() => {
        this.inflight.delete(info.cacheKey);
      });
    this.inflight.set(info.cacheKey, task);
    return task;
  }

  async fetchAndCache(info) {
    if (typeof this.fetchImpl !== 'function') return null;
    let imageUrl = info.coverUrl;
    if (!imageUrl && info.fetchKind === 'netease') {
      const detailUrl = neteaseSongDetailUrl(info.songId);
      const response = await fetchWithTimeout(
        this.fetchImpl,
        detailUrl,
        { method: 'GET', headers: REQUEST_HEADERS, redirect: 'follow' },
        this.timeoutMs,
      );
      if (!response || response.ok === false) {
        throw new Error(`netease detail http ${response ? response.status : 'no-response'}`);
      }
      const text = await response.text();
      if (typeof text !== 'string' || text.length > MAX_JSON_BYTES) throw new Error('netease detail too large');
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error('netease detail invalid json');
      }
      imageUrl = extractNeteaseCoverUrl(payload);
      if (!imageUrl) throw new Error('netease cover missing');
    }
    if (!imageUrl) return null;
    const fetchUrl = preferNeteaseThumbnail(imageUrl);

    const imageResponse = await fetchWithTimeout(
      this.fetchImpl,
      fetchUrl,
      { method: 'GET', headers: REQUEST_HEADERS, redirect: 'follow' },
      this.timeoutMs,
    );
    if (!imageResponse || imageResponse.ok === false) {
      throw new Error(`cover image http ${imageResponse ? imageResponse.status : 'no-response'}`);
    }
    const arrayBuffer = await imageResponse.arrayBuffer();
    if (!arrayBuffer || Number(arrayBuffer.byteLength) <= 0) throw new Error('cover image empty');
    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) throw new Error('cover image too large');
    const buffer = Buffer.from(arrayBuffer);
    const mimeType = detectImageMime(buffer);
    if (!mimeType || !ALLOWED_MIME.has(mimeType)) throw new Error('cover image invalid');

    const data = buffer.toString('base64');
    const savedAt = this.now();
    const entry = { key: info.cacheKey, mimeType, savedAt, sourceUrl: fetchUrl, data, dataUrl: toDataUrl(mimeType, buffer) };
    this.memory.set(info.cacheKey, entry);
    this.writeCache(info.cacheKey, { key: info.cacheKey, mimeType, savedAt, sourceUrl: fetchUrl, data });
    return { cacheKey: info.cacheKey, dataUrl: entry.dataUrl, mimeType, fromCache: false };
  }

  writeCache(cacheKey, record) {
    if (!this.cacheDir) return;
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      const file = path.join(this.cacheDir, cacheFileName(cacheKey));
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(record), 'utf8');
      fs.renameSync(temp, file);
    } catch (error) {
      this.log(`write failed key=${cacheKey} reason=${String((error && error.message) || error).slice(0, 120)}`);
      return;
    }
    this.pruneCache();
  }

  pruneCache() {
    if (!this.cacheDir) return;
    try {
      const names = fs.readdirSync(this.cacheDir).filter((name) => name.endsWith('.json'));
      const entries = [];
      for (const name of names) {
        const file = path.join(this.cacheDir, name);
        try {
          const stat = fs.statSync(file);
          if (!stat.isFile()) continue;
          let savedAt = stat.mtimeMs || 0;
          try {
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (parsed && Number.isFinite(Number(parsed.savedAt))) savedAt = Number(parsed.savedAt);
          } catch {
            // 损坏文件也纳入清理
          }
          entries.push({ name, file, size: stat.size, savedAt });
        } catch {
          // 忽略读取失败
        }
      }
      entries.sort((a, b) => a.savedAt - b.savedAt || a.name.localeCompare(b.name));
      let bytes = entries.reduce((sum, item) => sum + item.size, 0);
      let count = entries.length;
      for (const entry of entries) {
        if (count <= this.maxEntries && bytes <= this.maxBytes) break;
        try {
          fs.rmSync(entry.file, { force: true });
          count -= 1;
          bytes -= entry.size;
        } catch {
          // 忽略删除失败
        }
      }
    } catch {
      // 缓存目录不存在或不可读，忽略
    }
  }
}

module.exports = {
  CACHE_DIR_NAME,
  CACHE_MAX_ENTRIES,
  CACHE_MAX_BYTES,
  MAX_IMAGE_BYTES,
  FETCH_TIMEOUT_MS,
  NETEASE_SOURCES,
  describeSong,
  neteaseSongDetailUrl,
  extractNeteaseCoverUrl,
  preferNeteaseThumbnail,
  detectImageMime,
  toDataUrl,
  CoverArtService,
};