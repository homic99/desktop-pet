'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const { createVinylSpin, VINYL_REV_SECONDS } = require('../pet3d/lulu-model.js');

test('3D 黑胶唱片与迷你播放器同节奏：18 秒/圈、顺时针，暂停定格且继续播放不重置', () => {
  assert.equal(VINYL_REV_SECONDS, 18);
  const spin = createVinylSpin();
  const dt = 1 / 60;

  // 播放 1 秒后达到稳态，角速度为 -20°/s（顺时针）。
  for (let i = 0; i < 180; i += 1) spin.step(dt, 1);
  assert.ok(Math.abs(spin.getVelocity() - 1) < 1e-6, '播放时旋转权重应收敛到 1');
  assert.ok(Math.abs(spin.getDegreesPerSecond() + 20) < 1e-6, '稳态应顺时针 20°/s');
  const startAngle = spin.getAngle();
  for (let i = 0; i < 60 * 18; i += 1) spin.step(dt, 1);
  const fullTurnDeg = Math.abs(((spin.getAngle() - startAngle) * 180) / Math.PI);
  assert.ok(Math.abs(fullTurnDeg - 360) < 0.1, `18 秒应转满一圈，实际 ${fullTurnDeg}`);

  // 暂停：减速到 0 后角度完全定格；继续播放从原位继续，不回到 0。
  for (let i = 0; i < 60 * 1.5; i += 1) spin.step(dt, 0);
  assert.equal(spin.getVelocity(), 0, '暂停后旋转权重应归零');
  const frozen = spin.getAngle();
  for (let i = 0; i < 120; i += 1) spin.step(dt, 0);
  assert.equal(spin.getAngle(), frozen, '暂停期间角度必须完全定格');

  for (let i = 0; i < 20; i += 1) spin.step(dt, 1);
  assert.ok(spin.getAngle() < frozen, '继续播放应保持顺时针且从暂停角度继续');
  assert.ok(spin.getAngle() - frozen > -0.2, '恢复播放不应跳变回 0');
});

test('黑胶封面链路：主进程复用封面缓存并经 preload 推给桌宠，切歌/停止先清空', () => {
  const main = read('main.cjs') + '\n' + read('main/cover-sync.cjs');
  for (const token of [
    'petPlaybackCoverLastSentKey',
    'function buildPetCoverPayload(snapshot)',
    'function pushPlaybackCoverToPet(snapshot)',
    'function syncPlaybackCover(snapshot)',
    'sendToPet(\'desktop-pet:cover\', payload)',
    'ipcMain.handle(\'desktop-pet:get-cover\', onIpcGetCover)',
    'petPlaybackCoverLastSentKey = \'\'',
    'cover: belongs ? playbackControlsCover.dataUrl : \'\'',
  ]) {
    assert.ok(main.includes(token), `main.cjs 缺少桌宠封面链路 ${token}`);
  }
  assert.match(
    main,
    /syncPlaybackCover\(state\.snapshot\);[\s\S]*?sendToPet\('desktop-pet:state', state\)/,
    '广播前应先同步封面，且不依赖迷你播放器窗口是否已加载',
  );

  const preload = read('preload.cjs');
  for (const token of ['desktop-pet:get-cover', 'desktop-pet:cover', 'onCover', 'getCover']) {
    assert.ok(preload.includes(token), `preload.cjs 缺少桌宠封面接口 ${token}`);
  }

  const pet = read('pet.js');
  for (const token of [
    'playbackCover:',
    'onCover',
    'getCover',
    'normalizePlaybackCover',
    'applyPlaybackCover',
    'pushPlaybackCoverTo3D',
    'instance.setCover',
    'pushPlaybackCoverTo3D();',
    '__petCoverDebug',
  ]) {
    assert.ok(pet.includes(token), `pet.js 缺少桌宠封面接线 ${token}`);
  }
});

test('3D 噜噜固定右手持整圆封面盘：圆形铺满、无黑边、隐藏全部原手持道具、暂停/切歌与释放安全', () => {
  const model = read('pet3d/lulu-model.js');
  for (const token of [
    'const VINYL_REV_SECONDS = 18;',
    'function createVinylSpin',
    'new THREE.CircleGeometry(VINYL_RADIUS, 96)',
    'drawVinylPlaceholderLabel',
    'coverTexture',
    'vinylCoverMaterial.map = texture',
    'vinylCoverMaterial.map = vinylFallbackTexture',
    'parts.vinylCover = vinylCover',
    'const vinylPlayW = reduced ? 0 : playW;',
    'vinylSpin.step(rawDt, vinylPlayW)',
    'vinylReducedMotion = reduced',
    'reducedMotion: vinylReducedMotion',
    'vinylPivot.rotation.z = vinylAngle',
    'hiddenHandProps',
    'outfitRecords.worker.refs.brick',
    'outfitRecords.karaoke.refs.mic',
    'outfitRecords.track.refs.tool',
    'outfitRecords.precious.refs.cake',
    'armRxR = vinylHoldRx',
    'disposeVinyl',
    'setCover,',
    'dispose: disposeVinyl',
  ]) {
    assert.ok(model.includes(token), `lulu-model.js 缺少黑胶实现 ${token}`);
  }
  assert.ok(!/new THREE\.CylinderGeometry\(VINYL_RADIUS/.test(model), '不应再有黑色黑胶圆柱盘体或黑边');
  for (const removed of ['vinyl-label-edge', 'vinyl-label-rim', 'vinyl-spindle-hole', 'vinyl-fixed-glare', 'vinyl-body', 'vinyl-face']) {
    assert.ok(!model.includes(removed), `整圆封面盘不应残留旧黑胶部件 ${removed}`);
  }
  assert.match(model, /addMesh\(vinylPivot, new THREE\.CircleGeometry\(VINYL_RADIUS, 96\), vinylCoverMaterial/, '封面盘应使用与盘面同半径的整圆，不再留中心小贴纸');
  assert.ok(!/ctx\.arc\(half, half, size \* 0\.43/.test(model), '无封面占位也不应绘制外圈描边');
  assert.ok(!/currentOutfit === 'karaoke' && playW > 0\.001/.test(model), '卡拉OK不应再抢右手举麦克风');
  assert.ok(!/currentOutfit === 'track' && \(idleW/.test(model), '快乐追踪不应再抢双手举原道具');
  assert.ok(!model.includes('THREE.RingGeometry'), '本地 Three 构建不含 RingGeometry，必须用已打包的几何体实现');
  assert.ok(!/=\s*new THREE\.TextureLoader/.test(model), '不得实例化不存在的 THREE.TextureLoader');
  assert.match(model, /image\.onload = \(\) => \{[\s\S]*?new THREE\.CanvasTexture\(canvas\)/, '封面应通过 Image 解码后转为 CanvasTexture');
  assert.match(
    model,
    /const hiddenHandProps = \[[\s\S]*?outfitRecords\.track\.refs\.tool,[\s\S]*?outfitRecords\.precious\.refs\.cake,[\s\S]*?\];/,
    '应集中隐藏全部原手持道具',
  );
  assert.match(model, /for \(const prop of hiddenHandProps\) \{\s*if \(prop\) prop\.visible = false;/, '原手持道具每帧保持隐藏');
  assert.match(model, /seq !== vinylCoverState\.seq[\s\S]*?disposeTexture\(texture\)/, '迟到的旧封面贴图应被丢弃并释放');
  assert.match(model, /if \(vinylDisposed \|\| seq !== vinylCoverState\.seq\) \{\s*disposeTexture\(texture\);/, '销毁/切歌后旧封面异步完成不得覆盖当前贴图');

  const pet3d = read('pet3d/pet3d.js');
  assert.ok(pet3d.includes('function setCover(payload)'), 'pet3d 应暴露 setCover');
  assert.ok(pet3d.includes('function setCover(payload)') && pet3d.includes('model.setCover(payload)'), '3D 噜噜接收封面');
  assert.ok(!pet3d.includes('modelId'), '渲染器不再按 modelId 分支，只保留 3D 噜噜');
  assert.match(pet3d, /if \(model && typeof model\.dispose === 'function'\)[\s\S]*?model\.dispose\(\)/, '3D 销毁时应释放封面贴图');
});