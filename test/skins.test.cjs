'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const skins = require('../lib/skins.cjs');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pet-skins-'));
}

function writeFixture(dir, name, buffer) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, buffer);
  return file;
}

test('导入 PNG 单图形象：保存在数据目录，模式为单图且内容保持不变', () => {
  const dataDir = tempDir();
  const fixtureDir = tempDir();
  try {
    const source = path.join(root, 'skins', 'xiaohe', 'idle.png');
    const meta = skins.importSingleImage(dataDir, source, { name: '我的照片' });
    assert.match(meta.id, /^custom-[a-z0-9]+$/);
    assert.equal(meta.name, '我的照片');
    assert.equal(meta.builtin, false);
    assert.equal(meta.mode, 'single');
    assert.deepEqual(meta.assets, { idle: 'image.png' });
    assert.equal(meta.assets.idle.includes('/'), false);

    const skinDir = skins.customSkinDir(dataDir, meta.id);
    assert.equal(fs.existsSync(path.join(skinDir, 'skin.json')), true);
    assert.deepEqual(
      fs.readFileSync(path.join(skinDir, meta.assets.idle)),
      fs.readFileSync(source),
    );
    const list = skins.listCustomSkins(dataDir);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, meta.id);
    assert.equal(list[0].name, '我的照片');

    // 同名再导入会自动加序号，避免列表中重名
    const second = skins.importSingleImage(dataDir, source, { name: '我的照片' });
    assert.equal(second.name, '我的照片 2');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test('支持 GIF / APNG / WebP，并拒绝扩展名与内容不一致或损坏的图片', () => {
  const dataDir = tempDir();
  const fixtureDir = tempDir();
  try {
    const gif = writeFixture(
      fixtureDir,
      'cat.gif',
      Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
    );
    const apng = writeFixture(fixtureDir, 'anim.apng', fs.readFileSync(path.join(root, 'skins', 'xiaohe', 'idle.png')));
    const webp = writeFixture(
      fixtureDir,
      'dog.webp',
      Buffer.concat([
        Buffer.from('RIFF'),
        Buffer.from([0x16, 0, 0, 0]),
        Buffer.from('WEBPVP8X'),
        Buffer.from([0x0a, 0, 0, 0]),
        Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ]),
    );

    const a = skins.importSingleImage(dataDir, gif, { name: 'GIF 形象' });
    const b = skins.importSingleImage(dataDir, apng, { name: 'APNG 形象' });
    const c = skins.importSingleImage(dataDir, webp, { name: 'WebP 形象' });
    assert.match(a.assets.idle, /\.gif$/);
    assert.match(b.assets.idle, /\.png$/); // APNG 归一化为 .png，浏览器可正常播放动画
    assert.match(c.assets.idle, /\.webp$/);
    assert.equal(skins.getAssetMime(a.assets.idle), 'image/gif');
    assert.equal(skins.getAssetMime(b.assets.idle), 'image/png');
    assert.equal(skins.getAssetMime(c.assets.idle), 'image/webp');

    const textFile = writeFixture(fixtureDir, 'fake.png', Buffer.from('not an image'));
    assert.throws(() => skins.importSingleImage(dataDir, textFile), /有效|不一致/);
    const mismatch = writeFixture(fixtureDir, 'mismatch.gif', fs.readFileSync(path.join(root, 'skins', 'xiaohe', 'idle.png')));
    assert.throws(() => skins.importSingleImage(dataDir, mismatch), /不一致/);
    assert.throws(
      () => skins.importSingleImage(dataDir, path.join(fixtureDir, 'missing.png')),
      /找不到/,
    );
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test('图片校验限制像素尺寸、像素总量与动图帧数，防止超大图片拖垮渲染进程', () => {
  const dataDir = tempDir();
  const fixtureDir = tempDir();
  try {
    const ok = skins.validateImageFile(path.join(root, 'skins', 'xiaohe', 'idle.png'));
    assert.equal(ok.width, 512);
    assert.equal(ok.height, 512);
    assert.equal(ok.frames, 1);

    const pngBuffer = fs.readFileSync(path.join(root, 'skins', 'xiaohe', 'idle.png'));
    const oversized = Buffer.from(pngBuffer);
    oversized.writeUInt32BE(skins.MAX_IMAGE_DIMENSION + 1, 16);
    const hugePng = writeFixture(fixtureDir, 'huge.png', oversized);
    assert.throws(() => skins.importSingleImage(dataDir, hugePng), /尺寸过大/);

    function gifWithFrames(width, height, frameCount) {
      const parts = [Buffer.from('GIF89a')];
      const screen = Buffer.alloc(7);
      screen.writeUInt16LE(width, 0);
      screen.writeUInt16LE(height, 2);
      screen[4] = 0;
      parts.push(screen);
      for (let i = 0; i < frameCount; i += 1) {
        const descriptor = Buffer.alloc(10);
        descriptor[0] = 0x2c;
        parts.push(descriptor);
        parts.push(Buffer.from([0x02, 0x00])); // LZW min code size + 0 length data block
      }
      parts.push(Buffer.from([0x3b]));
      return Buffer.concat(parts);
    }

    const tooManyFrames = writeFixture(
      fixtureDir,
      'frames.gif',
      gifWithFrames(10, 10, skins.MAX_IMAGE_FRAMES + 2),
    );
    assert.throws(() => skins.importSingleImage(dataDir, tooManyFrames), /帧数过多/);

    const tooLargeAnimated = writeFixture(
      fixtureDir,
      'heavy.gif',
      gifWithFrames(4096, 4096, 5),
    );
    assert.throws(() => skins.importSingleImage(dataDir, tooLargeAnimated), /总像素量过大/);

    const brokenHeader = writeFixture(fixtureDir, 'short.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));
    assert.throws(() => skins.importSingleImage(dataDir, brokenHeader), /无法读取图片尺寸/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test('复制内置默认皮肤生成四态副本，名称自动去重且图片完整', () => {
  const dataDir = tempDir();
  try {
    const first = skins.copyBuiltinSkin(dataDir, root, 'xiaohe');
    assert.equal(first.name, '小核同学 副本');
    assert.equal(first.mode, 'states');
    assert.deepEqual(Object.keys(first.assets).sort(), ['happy', 'idle', 'play', 'sleep']);
    const dir = skins.customSkinDir(dataDir, first.id);
    for (const state of skins.STATES) {
      const dest = path.join(dir, first.assets[state]);
      const src = path.join(root, 'skins', 'xiaohe', `${state}.png`);
      assert.deepEqual(fs.readFileSync(dest), fs.readFileSync(src));
    }

    const second = skins.copyBuiltinSkin(dataDir, root, 'lulu');
    assert.equal(second.name, '噜噜 副本');
    const thirdCopy = skins.copyCustomSkin(dataDir, first.id);
    assert.equal(thirdCopy.name, '小核同学 副本 副本');
    assert.deepEqual(thirdCopy.assets, first.assets);
    assert.equal(thirdCopy.mode, 'states');

    const renamed = skins.renameCustomSkin(dataDir, first.id, '  我的小核  ');
    assert.equal(renamed.name, '我的小核');
    assert.equal(skins.getSkinName(dataDir, first.id), '我的小核');
    assert.throws(() => skins.copyBuiltinSkin(dataDir, root, 'nope'), /内置形象/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('单图转换为按状态替换，按状态设置图片、清除后回退待机并清理旧文件', () => {
  const dataDir = tempDir();
  try {
    const single = skins.importSingleImage(dataDir, path.join(root, 'skins', 'lulu', 'idle.png'), { name: '单图' });
    const states = skins.convertToStates(dataDir, single.id);
    assert.equal(states.mode, 'states');
    assert.deepEqual(states.assets, {
      idle: single.assets.idle,
      play: single.assets.idle,
      sleep: single.assets.idle,
      happy: single.assets.idle,
    });

    const updated = skins.setStateAsset(
      dataDir,
      single.id,
      'play',
      path.join(root, 'skins', 'lulu', 'play.png'),
    );
    assert.notEqual(updated.assets.play, updated.assets.idle);
    const dir = skins.customSkinDir(dataDir, single.id);
    assert.equal(fs.existsSync(path.join(dir, updated.assets.play)), true);
    assert.equal(fs.existsSync(path.join(dir, updated.assets.idle)), true);

    const cleared = skins.clearStateAsset(dataDir, single.id, 'play');
    assert.equal(cleared.assets.play, undefined);
    assert.equal(cleared.assets.idle, single.assets.idle);
    assert.equal(fs.existsSync(path.join(dir, updated.assets.play)), false);
    assert.throws(() => skins.clearStateAsset(dataDir, single.id, 'idle'), /不能清除/);
    assert.throws(
      () => skins.setStateAsset(dataDir, single.id, 'bad', path.join(root, 'skins', 'lulu', 'play.png')),
      /未知的状态/,
    );
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('单图模式支持直接更换图片并删除旧图', () => {
  const dataDir = tempDir();
  try {
    const created = skins.importSingleImage(dataDir, path.join(root, 'skins', 'xiaohe', 'idle.png'), { name: '换图' });
    const oldFile = created.assets.idle;
    const replaced = skins.replaceSingleImage(dataDir, created.id, path.join(root, 'skins', 'lulu', 'happy.png'));
    assert.equal(replaced.mode, 'single');
    assert.notEqual(replaced.assets.idle, oldFile);
    const dir = skins.customSkinDir(dataDir, created.id);
    assert.equal(fs.existsSync(path.join(dir, oldFile)), false);
    assert.deepEqual(fs.readFileSync(path.join(dir, replaced.assets.idle)), fs.readFileSync(path.join(root, 'skins', 'lulu', 'happy.png')));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('皮肤列表、循环切换、删除与损坏目录容错', () => {
  const dataDir = tempDir();
  try {
    const custom = skins.importSingleImage(dataDir, path.join(root, 'skins', 'xiaohe', 'idle.png'), { name: '自定义' });
    const badDir = path.join(dataDir, 'skins', 'custom-badbadbad');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'skin.json'), '{broken json', 'utf8');

    const entries = skins.getAllSkinEntries(dataDir);
    assert.deepEqual(entries.map((entry) => entry.id), ['xiaohe', 'lulu', custom.id]);
    assert.equal(skins.isValidSkinId(dataDir, 'xiaohe'), true);
    assert.equal(skins.isValidSkinId(dataDir, 'lulu'), true);
    assert.equal(skins.isValidSkinId(dataDir, custom.id), true);
    assert.equal(skins.isValidSkinId(dataDir, 'custom-badbadbad'), false);
    assert.equal(skins.isValidSkinId(dataDir, 'unknown'), false);

    assert.equal(skins.cycleSkinId(dataDir, 'xiaohe'), 'lulu');
    assert.equal(skins.cycleSkinId(dataDir, 'lulu'), custom.id);
    assert.equal(skins.cycleSkinId(dataDir, custom.id), 'xiaohe');
    assert.equal(skins.cycleSkinId(dataDir, 'custom-badbadbad'), 'xiaohe');

    assert.throws(() => skins.deleteCustomSkin(dataDir, 'xiaohe'), /无效/);
    assert.equal(skins.deleteCustomSkin(dataDir, custom.id), true);
    assert.equal(skins.listCustomSkins(dataDir).length, 0);
    assert.equal(fs.existsSync(skins.customSkinDir(dataDir, custom.id)), false);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});