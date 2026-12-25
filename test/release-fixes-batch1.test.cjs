'use strict';

// 第一批上架前修复的回归测试：覆盖设置同步、歌单失败提示、辅助窗口崩溃恢复、
// 退出清理、3D 失败复位、歌单能力重探、设置中心并发保存与文案一致性。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const stripComments = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const compact = (text) => stripComments(text).replace(/\s+/g, ' ');

test('第一批：设置页对桌面散步与联网范围的说明与实际行为一致', () => {
  const client = read('client.mjs');
  const manager = read('manager.html');

  assert.ok(!client.includes('关闭后不再自动联网'), 'client.mjs 不应再声称关闭天气联动后完全不联网');
  assert.ok(!manager.includes('关闭后不再自动联网'), 'manager.html 不应再声称关闭天气联动后完全不联网');
  assert.ok(!client.includes('空闲时在桌面水平短距离挪动'), 'client.mjs 不应再使用旧的散步文案');
  assert.ok(!manager.includes('空闲时在桌面水平短距离挪动'), 'manager.html 不应再使用旧的散步文案');
  assert.ok(!client.includes('Take short horizontal strolls'), '英文散步说明也应同步更新');

  for (const [name, text] of [
    ['client.mjs', client],
    ['manager.html', manager],
  ]) {
    assert.ok(text.includes('停止天气定位与天气请求'), `${name} 应说明关闭天气联动只停止定位与天气请求`);
    assert.ok(text.includes('歌曲封面和歌单仍会按需联网'), `${name} 应如实说明封面与歌单仍会联网`);
    assert.ok(text.includes('按固定节拍循环'), `${name} 应说明桌面散步采用固定节拍`);
    assert.ok(text.includes('每 4 次移动中有 1 次'), `${name} 应说明小跑节奏`);
    assert.ok(text.includes('听歌、暂停与未播放时都会触发'), `${name} 应说明散步不再只在空闲时触发`);
  }
});

test('第一批：歌单收藏所有失败路径都会点击错误提示（error toast）', () => {
  const main = compact(read('main.cjs'));

  assert.ok(
    main.includes(
      "playlistPanel.addError = message; pushPlaybackPlaylistPanel(); } sendPlaylistFeedback(false, message, 'error');",
    ),
    'handlePlaylistAddFailure 应统一发送错误 toast',
  );
  assert.ok(
    main.includes(
      "if (!rpcReady) { playlistPanel.addError = '正在连接 Folia，请稍后再试'; pushPlaybackPlaylistPanel(); sendPlaylistFeedback(false, playlistPanel.addError, 'error'); return; }",
    ),
    'RPC 未就绪的失败路径也应弹 toast',
  );
  assert.ok(
    main.includes(
      "playlistPanel.addError = '操作超时，歌曲可能已加入，请先到歌单确认再重试'; pushPlaybackPlaylistPanel(); sendPlaylistFeedback(false, playlistPanel.addError, 'error');",
    ),
    '超时失败路径也应弹 toast',
  );
  assert.ok(main.includes("sendPlaylistFeedback(true, duplicateMessage, 'info')"), '重复收藏应继续使用 info 语气');
});

test('第一批：辅助窗口渲染进程崩溃后按限频自动重载', () => {
  const main = compact(read('main.cjs'));

  for (const token of [
    'const AUX_RELOAD_WINDOW_MS = 60000;',
    'const AUX_RELOAD_MAX = 2;',
    'function scheduleAuxWindowReload(key, getWindow, details) {',
    'function clearAuxWindowReload(key) {',
    'function clearAllAuxWindowReloads() {',
    'state.times.length >= AUX_RELOAD_MAX',
    'current.webContents.reload();',
    '}, 600 * attempt);',
  ]) {
    assert.ok(main.includes(token), `辅助窗口恢复逻辑缺少 ${token}`);
  }

  // 设置中心：异常后重载；连续异常（超过上限）时关闭，下次打开重新创建渲染进程。
  assert.ok(main.includes("scheduleAuxWindowReload('manager', () => managerWin, details)"), '设置中心崩溃应触发恢复重载');
  assert.ok(
    main.includes('if (!scheduled && reason !== \'clean-exit\' && !disposed && !isQuitting) { closeManagerWindow(); }'),
    '设置中心频繁崩溃时应关闭窗口以便下次重新创建',
  );
  assert.ok(
    main.includes("managerWin = null; roamBlocked = true; clearAuxWindowReload('manager');"),
    '设置中心关闭时应清理待执行的重载定时器',
  );

  // 播放控制条：崩溃后先隐藏，再重载并在 did-finish-load 重新同步。
  assert.ok(
    main.includes("fileLog(`playback controls render-process-gone ${JSON.stringify(details)}`); scheduleAuxWindowReload('controls', () => playbackControlsWin, details);"),
    '播放控制条崩溃应触发恢复重载',
  );
  assert.ok(
    main.includes("resetPlaylistPanelState(); clearAuxWindowReload('controls');"),
    '播放控制条关闭时应清理待执行的重载定时器',
  );

  // 歌词浮窗：崩溃后先隐藏并停节拍循环，重载完成后恢复；加载完成前不显示空白窗口。
  assert.ok(
    main.includes("stopBubbleOverlayBeatLoop(); try { if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.hide(); }"),
    '歌词浮窗崩溃后应先停止节拍循环并隐藏',
  );
  assert.ok(main.includes("scheduleAuxWindowReload('bubble', () => bubbleWin, details)"), '歌词浮窗崩溃应触发恢复重载');
  assert.ok(
    main.includes("bubbleOverlaySentKey = ''; clearAuxWindowReload('bubble');"),
    '歌词浮窗关闭时应清理待执行的重载定时器',
  );
  assert.ok(
    main.includes('if (bubbleOverlayReady && !bubbleWin.isVisible()) bubbleWin.showInactive();'),
    '歌词浮窗加载完成前不应显示空白窗口',
  );
});

test('第一批：dispose 移除播放控制条交互监听并落盘尚未写入的位置', () => {
  const main = read('main.cjs');
  const disposeStart = main.indexOf('api.onDispose(() => {');
  assert.ok(disposeStart > 0, '应能找到生命周期清理入口');
  const disposeBody = main.slice(disposeStart);
  const compacted = compact(disposeBody);

  assert.ok(disposeBody.includes('clearAllAuxWindowReloads();'), 'dispose 应清理辅助窗口重载定时器');
  assert.ok(
    disposeBody.includes("ipcMain.removeListener('desktop-controls:interaction', onPlaybackControlsInteraction);"),
    'dispose 应移除 desktop-controls:interaction 监听，避免热重载后泄漏',
  );
  assert.ok(disposeBody.includes('const positionSavePending = Boolean(savePositionTimer);'), 'dispose 应识别待保存的位置');
  assert.ok(
    compacted.includes('config.position = { x: clamped.x, y: clamped.y }; persistConfig();'),
    'dispose 应把防抖窗口内尚未写入的位置落盘',
  );
  assert.ok(
    disposeBody.indexOf('persistConfig();') < disposeBody.indexOf("win.removeAllListeners('close')"),
    '位置落盘必须发生在销毁主窗口之前',
  );
  assert.ok(disposeBody.includes("ipcMain.removeListener('desktop-controls:command', onPlaybackControlsCommand);"));
});

test('第一批：切换可 3D 的内置形象时复位旧模型的失败标记', () => {
  const pet = compact(read('pet.js'));
  const start = pet.indexOf('const previousSkin = normalizeSkin(state.lastSkin);');
  const end = pet.indexOf('state.lastSkin = nextSkin;', start);
  assert.ok(start > 0 && end > start, '应能找到切换形象时记录旧 skin 的逻辑');
  const block = pet.slice(start, end);
  assert.ok(block.includes('state.pet3dInitFailed && nextSkin !== previousSkin'), '切换形象且旧模型失败时应进入复位分支');
  assert.ok(
    block.includes("previousSkin === 'xiaohe' || previousSkin === 'lulu' || nextSkin === 'xiaohe' || nextSkin === 'lulu'"),
    '只有涉及内置 3D 形象（小核 / 噜噜）切换时才复位',
  );
  assert.ok(block.includes('resetPet3DRecovery();'), '切换内置 3D 形象时应允许新模型重新尝试 3D');
});

test('第一批：歌单能力可用但上报失败时不会被同步分支清掉重探定时器', () => {
  const client = read('client.mjs');
  const start = client.indexOf('function probePlaylistCapability(forceReport = false)');
  const end = client.indexOf('function reportPlaylistCapability()', start);
  assert.ok(start > 0 && end > start, '应能找到歌单能力探测函数');
  const body = compact(client.slice(start, end));

  assert.ok(body.includes('let reporting = false;'), '需要记录本次是否发起了上报');
  assert.ok(
    body.includes('.then(() => { if (lastPlaylistCapabilityKey !== key) return; if (result.available) { playlistProbeAttempt = 0; clearPlaylistProbeTimer(); } })'),
    '仅在可用结果上报成功后才停止重探',
  );
  assert.ok(
    body.includes('.catch(() => { if (lastPlaylistCapabilityKey === key) lastPlaylistCapabilityKey = \'\'; schedulePlaylistProbe(); })'),
    '上报失败时应保留/重新安排退避重探，且不依赖定时器是否已被清掉',
  );
  assert.ok(
    body.includes('if (!reporting) { playlistProbeAttempt = 0; clearPlaylistProbeTimer(); }'),
    '上报进行中时不能同步清掉重探定时器',
  );
  assert.ok(
    body.includes('} else { schedulePlaylistProbe(); }'),
    '能力不可用时仍应按退避节奏重探',
  );
});

test('第一批：设置中心连续修改同一设置时旧响应不会把新值顶回旧值', () => {
  const manager = compact(read('manager.js'));
  assert.ok(manager.includes('pendingKeys: new Map(),'), 'pendingKeys 应记录每个键最新的保存序号');
  assert.ok(manager.includes('store.pendingKeys.set(key, seq);'), '每次保存应记录键对应的序号');
  assert.ok(!manager.includes('store.pendingKeys.add(key)'), '不应再使用无序 Set 记录待保存键');
  const conditionalDeletes = [...manager.matchAll(/if \(store\.pendingKeys\.get\(key\) === seq\) store\.pendingKeys\.delete\(key\);/g)];
  assert.equal(conditionalDeletes.length, 2, '成功与失败分支都应只清理仍属于本次保存的键');
  assert.ok(manager.includes('if (store.pendingKeys.has(key)) continue;'), '应用配置时仍应跳过待保存键');
});

test('第一批：歌单面板打开期间不因光标移出而自动隐藏控制条', () => {
  const main = compact(read('main.cjs'));
  const start = main.indexOf('function updatePlaybackControlsVisibility(force = false)');
  const end = main.indexOf('function syncPlaybackControls(options = {})', start);
  assert.ok(start > 0 && end > start, '应能找到播放控制条可见性更新函数');
  const body = main.slice(start, end);
  assert.ok(
    body.includes('if (playbackControlsInteracting || playlistPanel.open) { playbackControlsHideAt = 0; showPlaybackControls(); return; }'),
    '歌单面板打开时（含键盘打开、光标移出）不应进入自动隐藏计时',
  );
  assert.ok(main.includes('if (playlistPanel.open) closePlaylistPanel(\'controls-hidden\');'), '真正隐藏控制条时仍应关闭歌单面板');
});

test('第一批：天气请求 UA 与当前模组版本一致', () => {
  const manifest = JSON.parse(read('mod.json'));
  const weather = read('lib/weather.cjs');
  assert.ok(weather.includes(`const USER_AGENT = 'desktop-pet/${manifest.version}';`), '天气 UA 应使用当前模组版本');
  assert.ok(!weather.includes('desktop-pet/0.7.0'), '天气 UA 不应停留在旧版本号');
  const uaUses = [...weather.matchAll(/'user-agent': USER_AGENT,/g)];
  assert.equal(uaUses.length, 2, '定位与天气请求都应使用统一的 USER_AGENT 常量');
});