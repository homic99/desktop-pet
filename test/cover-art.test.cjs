'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const coverLib = require('../lib/cover-art.cjs');

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

function fakeJsonResponse(payload, status = 200) {
  const text = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  };
}

function fakeImageResponse(bytes, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => '',
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test('封面来源识别：优先显式 coverUrl，网易云按歌曲 ID，其他来源不联网', () => {
  const direct = coverLib.describeSong({ coverUrl: 'http://example.com/cover.jpg' });
  assert.equal(direct.fetchKind, 'url');
  assert.equal(direct.cacheKey.startsWith('url:'), true);

  const netease = coverLib.describeSong({ source: 'netease', songId: '190233' });
  assert.equal(netease.fetchKind, 'netease');
  assert.equal(netease.cacheKey, 'netease:190233');
  assert.equal(
    coverLib.neteaseSongDetailUrl('190233'),
    'https://music.163.com/api/song/detail/?id=190233&ids=%5B190233%5D',
  );

  const unsupported = coverLib.describeSong({ source: 'qq', songId: 'abc123' });
  assert.equal(unsupported.fetchKind, 'unsupported');
  assert.equal(coverLib.describeSong({ source: 'netease' }).fetchKind, 'none');
  assert.equal(coverLib.describeSong({ source: 'netease', songId: '../evil' }).fetchKind, 'none');
});

test('网易云封面解析只接受 126.net 图片并自动升级 https', () => {
  assert.equal(
    coverLib.extractNeteaseCoverUrl({ songs: [{ album: { picUrl: 'http://p1.music.126.net/abc.jpg' } }] }),
    'https://p1.music.126.net/abc.jpg',
  );
  assert.equal(
    coverLib.extractNeteaseCoverUrl({ songs: [{ album: { picUrl: 'https://evil.example/cover.jpg' } }] }),
    '',
  );
  assert.equal(coverLib.extractNeteaseCoverUrl({ songs: [] }), '');
  assert.equal(
    coverLib.preferNeteaseThumbnail('https://p2.music.126.net/cover.jpg'),
    'https://p2.music.126.net/cover.jpg?param=300y300',
  );
  assert.equal(
    coverLib.preferNeteaseThumbnail('https://p2.music.126.net/cover.jpg?param=300y300'),
    'https://p2.music.126.net/cover.jpg?param=300y300',
  );
  assert.equal(coverLib.detectImageMime(JPEG_BYTES), 'image/jpeg');
  assert.equal(coverLib.detectImageMime(Buffer.from('<html></html>')), '');
});

test('按歌曲 ID 拉取网易云封面、校验后缓存并可从磁盘命中', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-cover-'));
  try {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('/api/song/detail/')) {
        return fakeJsonResponse({ code: 200, songs: [{ album: { picUrl: 'http://p2.music.126.net/cover.jpg' } }] });
      }
      if (String(url).includes('music.126.net/cover.jpg')) return fakeImageResponse(JPEG_BYTES);
      throw new Error(`unexpected url ${url}`);
    };
    let now = 1000;
    const service = new coverLib.CoverArtService({
      cacheDir: path.join(dir, coverLib.CACHE_DIR_NAME),
      fetchImpl,
      now: () => now,
    });
    const song = { source: 'netease', songId: '190233' };
    assert.equal(service.getCached(song), '');
    const result = await service.resolve(song);
    assert.ok(result && result.dataUrl.startsWith('data:image/jpeg;base64,'));
    assert.equal(result.cacheKey, 'netease:190233');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://music.163.com/api/song/detail/?id=190233&ids=%5B190233%5D');
    assert.equal(calls[1].url, 'https://p2.music.126.net/cover.jpg?param=300y300');
    assert.equal(calls[0].options.headers.Referer, 'https://music.163.com/');
    assert.ok(calls[0].options.signal, '网络请求应带超时中止信号');

    const cacheDir = path.join(dir, coverLib.CACHE_DIR_NAME);
    const files = fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json'));
    assert.equal(files.length, 1);

    // 新实例不带内存缓存，应能从磁盘读回同一张封面。
    const fresh = new coverLib.CoverArtService({ cacheDir, fetchImpl: async () => { throw new Error('should not fetch'); } });
    assert.equal(fresh.getCached(song), result.dataUrl);
    const cached = await fresh.resolve(song);
    assert.equal(cached.fromCache, true);
    assert.equal(cached.dataUrl, result.dataUrl);
    now += 1000;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('网络失败、非图片响应与损坏缓存都安全回退，不抛异常', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-cover-fail-'));
  try {
    const failing = new coverLib.CoverArtService({
      cacheDir: path.join(dir, coverLib.CACHE_DIR_NAME),
      fetchImpl: async () => fakeImageResponse(Buffer.from('<html>bad gateway</html>')),
    });
    const song = { source: 'netease', songId: '42' };
    assert.equal(await failing.resolve(song), null);
    const noFetch = new coverLib.CoverArtService({ fetchImpl: null });
    assert.equal(await noFetch.resolve(song), null);

    const cacheDir = path.join(dir, coverLib.CACHE_DIR_NAME);
    fs.mkdirSync(cacheDir, { recursive: true });
    const good = new coverLib.CoverArtService({
      cacheDir,
      fetchImpl: async () => fakeImageResponse(JPEG_BYTES),
    });
    const resolved = await good.resolve({ coverUrl: 'https://p1.music.126.net/direct.jpg' });
    assert.ok(resolved);
    const files = fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json'));
    fs.writeFileSync(path.join(cacheDir, files[0]), '{broken', 'utf8');
    const fresh = new coverLib.CoverArtService({ cacheDir, fetchImpl: null });
    assert.equal(fresh.getCached({ coverUrl: 'https://p1.music.126.net/direct.jpg' }), '');
    assert.equal(fs.existsSync(path.join(cacheDir, files[0])), false, '损坏缓存应被清理');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('缓存按条目数与总大小上限清理最旧封面', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-cover-prune-'));
  try {
    const fetchImpl = async (url) => {
      if (String(url).includes('/api/song/detail/')) {
        return fakeJsonResponse({ songs: [{ album: { picUrl: 'https://p1.music.126.net/a.jpg' } }] });
      }
      return fakeImageResponse(JPEG_BYTES);
    };
    let now = 1000;
    const cacheDir = path.join(dir, coverLib.CACHE_DIR_NAME);
    const service = new coverLib.CoverArtService({
      cacheDir,
      fetchImpl,
      now: () => now,
      maxEntries: 2,
    });
    assert.ok(await service.resolve({ source: 'netease', songId: '1' }));
    now = 2000;
    assert.ok(await service.resolve({ source: 'netease', songId: '2' }));
    now = 3000;
    assert.ok(await service.resolve({ source: 'netease', songId: '3' }));
    assert.equal(fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json')).length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});