'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngSize(file) {
  const buffer = fs.readFileSync(file);
  assert.ok(buffer.length > 24, `${file} 不是有效 PNG`);
  assert.ok(buffer.subarray(0, 8).equals(PNG_SIGNATURE), `${file} PNG 签名无效`);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bytes: buffer.length };
}

test('mod.json 符合同一个 Folia 2 模组包规范', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'mod.json'), 'utf8'));
  assert.equal(manifest.folium, 2);
  assert.equal(manifest.id, 'desktop-pet');
  assert.equal(manifest.name, '桌面宠物');
  assert.equal(manifest.version, '0.9.10');
  assert.equal(manifest.author, 'homic99');
  assert.equal(manifest.main, 'main.cjs');
  assert.ok(manifest.description.length <= 1200, `mod.json 描述过长：${manifest.description.length} 字符`);
  for (const token of [
    '3D', '小核', 'Q 版', '自定义', 'PNG', '28 项配置', '歌单', 'toast',
    '节拍律动', '氛围', '迷你播放器', '不访问麦克风', '成长', '听歌陪伴',
    '固定节拍', '摸摸头', '喂橘子', '泡澡',
  ]) {
    assert.ok(manifest.description.includes(token), `mod.json 描述缺少 ${token}`);
  }
  for (const stale of ['番茄钟', '喝水提醒', '久坐提醒', '偶尔小跑', 'M6 新增']) {
    assert.ok(!manifest.description.includes(stale), `mod.json 描述仍残留过期文案：${stale}`);
  }
  assert.equal(manifest.client, 'client.mjs');
  assert.deepEqual(manifest.contexts, ['main']);
  assert.ok(manifest.permissions.includes('playback.read'));
  assert.ok(manifest.permissions.includes('playback.control'));
  assert.ok(manifest.permissions.includes('filesystem.data'));
  assert.ok(manifest.permissions.includes('platform.netease.read'));
  assert.ok(manifest.permissions.includes('platform.netease.write'));
  assert.deepEqual(manifest.experimental, ['platform.raw']);
  assert.ok(!manifest.permissions.includes('microphone'));
  assert.equal(manifest.preview, 'assets/preview.jpg');
  assert.equal(manifest.folia, '>=0.8.0');
  assert.equal(manifest.repository, 'https://github.com/homic99/desktop-pet');
  assert.equal(manifest.bugs, 'https://github.com/homic99/desktop-pet/issues');
  // Folia 清单只会读取已声明字段；不要加入 license / homepage 等未支持字段。
  assert.deepEqual(Object.keys(manifest).sort(), [
    'author', 'bugs', 'client', 'contexts', 'description', 'experimental', 'folia',
    'folium', 'id', 'main', 'name', 'permissions', 'preview', 'repository', 'version',
  ]);
});

test('市场预览图符合 1280×720 / ≤1MB / 接近 16:9 规则', () => {
  const file = path.join(root, 'assets', 'preview.jpg');
  const buffer = fs.readFileSync(file);
  assert.ok(buffer.length <= 1024 * 1024, `preview.jpg 超过 1MB：${buffer.length}`);
  assert.equal(buffer[0], 0xff);
  assert.equal(buffer[1], 0xd8);
  let offset = 2;
  let size = null;
  while (offset + 9 < buffer.length) {
    assert.equal(buffer[offset], 0xff);
    const marker = buffer[offset + 1];
    if (marker === 0xff) { offset += 1; continue; }
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      size = { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      break;
    }
    offset += 2 + length;
  }
  assert.ok(size, 'preview.jpg 不是有效 JPEG');
  assert.equal(size.width, 1280);
  assert.equal(size.height, 720);
  assert.ok(size.width / size.height >= 1.5 && size.width / size.height <= 2.0);
});

test('M1/M2/M2.5/M3/M4/M5/M6 运行所需文件全部存在', () => {
  const required = [
    'main.cjs',
    'client.mjs',
    'preload.cjs',
    'pet.html',
    'pet.css',
    'pet.js',
    'lyric.html',
    'lyric.css',
    'lyric.js',
    'lyric-preload.cjs',
    'controls.html',
    'controls.css',
    'controls.js',
    'controls-preload.cjs',
    'manager.html',
    'manager.css',
    'manager.js',
    'manager-preload.cjs',
    'lib/config.cjs',
    'lib/skins.cjs',
    'lib/state.cjs',
    'lib/growth.cjs',
    'lib/beat.cjs',
    'lib/playback-controls.cjs',
    'lib/playlists.cjs',
    'lib/roam.cjs',
    'lib/cover-art.cjs',
    'lib/listening-stats.cjs',
    'lib/mood.cjs',
    'skins/xiaohe/skin.json',
    'skins/lulu/skin.json',
    'vendor/three.pet.min.js',
    'vendor/three.LICENSE.txt',
    'pet3d/behavior-core.js',
    'pet3d/anim-core.js',
    'pet3d/lulu-model.js',
    'pet3d/xiaohe-model.js',
    'pet3d/pet3d.js',
    'assets/preview.jpg',
    'README.md',
    'MARKET.md',
    'CHANGELOG.md',
    'LICENSE',
  ];
  for (const relative of required) {
    assert.equal(fs.existsSync(path.join(root, relative)), true, `缺少 ${relative}`);
  }
});

test('两套内置皮肤的 skin.json 与四态透明 PNG 完整且归一化为 512×512', () => {
  const states = ['idle', 'play', 'sleep', 'happy'];
  for (const skin of ['xiaohe', 'lulu']) {
    const skinDir = path.join(root, 'skins', skin);
    const meta = JSON.parse(fs.readFileSync(path.join(skinDir, 'skin.json'), 'utf8'));
    assert.equal(meta.id, skin);
    assert.equal(meta.builtin, true);
    assert.ok(meta.assets, `${skin} 缺少 assets 映射`);
    for (const state of states) {
      const relative = meta.assets[state];
      assert.ok(relative, `${skin} 缺少 ${state} 资源映射`);
      const file = path.join(skinDir, relative);
      assert.equal(fs.existsSync(file), true, `缺少 ${skin}/${relative}`);
      const info = readPngSize(file);
      assert.equal(info.width, 512, `${skin}/${relative} 宽应为 512`);
      assert.equal(info.height, 512, `${skin}/${relative} 高应为 512`);
      assert.ok(info.bytes > 20 * 1024, `${skin}/${relative} 文件过小，疑似占位图`);
    }
  }
});

test('桌宠页面不再包含 M0 的 SVG 占位与 HUD', () => {
  const html = fs.readFileSync(path.join(root, 'pet.html'), 'utf8');
  assert.ok(!html.includes('<svg'), 'pet.html 仍残留内联 SVG 占位');
  assert.ok(!html.includes('m0-hud'), 'pet.html 仍残留 M0 HUD');
  assert.ok(html.includes('petArt'), 'pet.html 缺少皮肤图片元素');
  assert.ok(html.includes('pet3d'), 'pet.html 缺少 3D 画布');
  assert.ok(html.includes('vendor/three.pet.min.js'), 'pet.html 未引入本地 Three.js');
  assert.ok(html.includes('pet3d/pet3d.js'), 'pet.html 未引入 3D 渲染器');
  assert.ok(html.includes('pet.js') && html.includes('pet.css'), 'pet.html 未引入样式或脚本');
  // CSP 保持严格，不新增网络或内联脚本权限
  assert.ok(html.includes("script-src 'self'"), 'CSP 应保持 script-src self');
  assert.ok(!html.includes("script-src 'self' 'unsafe-inline'"), '不应放开内联脚本');
});

test('渲染层与入口包含 M2 自定义形象、M1 皮肤、气泡和默认尺寸', () => {
  const js = fs.readFileSync(path.join(root, 'pet.js'), 'utf8');
  for (const token of ['skins/xiaohe/idle.png', 'skins/lulu/happy.png', 'lyricBubble', 'lyricFontSize', '--lyric-font-size', 'bubble-sync', 'usesSideBubble', 'syncSideBubble', 'triggerHappy', 'drag-start', 'open-folia', 'context-menu', 'getSkinAssets', 'customAssets', 'pet-click']) {
    assert.ok(js.includes(token), `pet.js 缺少 ${token}`);
  }
  for (const token of ['care.reminder', 'care.flash', 'lastReminderId', 'lastFlashId', '__petM0', '__petM1', '__petM2']) {
    assert.ok(!js.includes(token), `pet.js 仍残留提醒或旧调试别名 ${token}`);
  }
  assert.ok(js.includes('lyricBubble') && js.includes('beatSettings') && js.includes('computeBeatTransform') && js.includes('beatTransform'), 'pet.js 缺少 M4 节拍律动渲染逻辑');
  assert.ok(js.includes('xiaohe3d') && js.includes('pet3dModel') && js.includes('Pet3DXiaohe'), 'pet.js 缺少 M5 小核 3D 接入');
  for (const token of ['handleAutonomousBubble', 'handleInteraction', 'onInteraction', 'is-roaming', 'is-bathing', 'triggerAction', 'autonomousBubble', 'desktopRoam']) {
    assert.ok(js.includes(token), `pet.js 缺少 M6 接入点 ${token}`);
  }
  const client = fs.readFileSync(path.join(root, 'client.mjs'), 'utf8');
  for (const token of [
    "key: 'lyricBubble'",
    "key: 'lyricFontSize'",
    "key: 'xiaohe3d'",
    "key: 'lulu3d'",
    'defaultValue: 140',
    'min: 100',
    'max: 360',
    'pet-toggle-bubble',
    'pet-manage-skins',
    "key: 'autonomousBehavior'",
    "key: 'autonomousBubble'",
    "key: 'desktopRoam'",
    'pet-toggle-autonomy',
    'pet-toggle-autobubble',
    'pet-toggle-roam',
    "key: 'beatReactive'",
    "key: 'beatIntensity'",
    "key: 'moodLink'",
    "key: 'moodIntensity'",
    'pet-toggle-mood',
    'pet-toggle-beat',
    'pet-growth',
    'beat-frame',
    '__foliaPetBeatDebug',
    'analyser.fftSize !== 2048',
    'isFoliaPlaybackAnalyser',
    'proto.disconnect',
  ]) {
    assert.ok(client.includes(token), `client.mjs 缺少 ${token}`);
  }
  assert.ok(!client.includes('番茄钟'), 'client.mjs 仍残留番茄钟入口');
  assert.ok(!client.includes('pomodoro'), 'client.mjs 仍残留 pomodoro 标识');
  for (const token of ['waterReminder', 'waterIntervalMin', 'sedentaryReminder', 'sedentaryIntervalMin', 'pet-ack-reminder', 'pet-toggle-water', 'pet-toggle-sedentary']) {
    assert.ok(!client.includes(token), `client.mjs 仍残留提醒入口 ${token}`);
  }
  const main = fs.readFileSync(path.join(root, 'main.cjs'), 'utf8');
  assert.ok(!main.includes('番茄钟'), 'main.cjs 仍残留番茄钟菜单或命令');
  assert.ok(!main.includes('pomodoro'), 'main.cjs 仍残留 pomodoro 逻辑');
  for (const token of ['careLib', 'waterReminder', 'sedentaryReminder', 'ackCurrentReminder', 'runCareTick', 'persistCare', 'loadCareState']) {
    assert.ok(!main.includes(token), `main.cjs 仍残留提醒逻辑 ${token}`);
  }
  for (const token of ['桌宠设置中心', 'manager:save-settings', 'manager:import-single', 'manager:set-state-image', 'manager:copy-builtin', 'desktop-pet:get-skin-assets', 'menu manage-skins', 'manager:payload', '小核 3D 形象', '噜噜 3D 形象', 'toggle-lulu3d', 'set-lulu3d', 'lulu3d changed', 'toggle-xiaohe3d', 'set-xiaohe3d', 'xiaohe3d changed', 'desktop-pet:gaze', 'pet-click', 'growth-summary', 'loadGrowth', 'runGrowthTick', 'M3', 'M4', 'M5', 'M6', '节拍律动', 'beatReactive', 'beatIntensity', 'toggle-beat', 'set-beat', 'toggle-mood', 'set-mood', 'set-mood-intensity', 'lib/mood.cjs', 'moodEngine', 'playbackControlsInteracting', 'desktop-controls:interaction', 'requestPlaybackDetails', 'playback-action-result', 'playback-like', 'beat-frame', 'BeatEngine', 'lib/beat.cjs', 'lyricFontSize', 'set-lyric-font-size', 'bubble-sync', 'desktop-pet:lyric-overlay', 'lyric overlay did-finish-load', 'setIgnoreMouseEvents(true)', 'item !== bubbleWin', 'toggle-autonomy', 'toggle-autobubble', 'toggle-roam', 'desktop-pet:interaction', 'triggerInteraction', 'startRoam', 'cancelRoam', '摸摸头', '喂个橘子', '泡个澡', '桌面散步']) {
    assert.ok(main.includes(token), `main.cjs 缺少 ${token}`);
  }
  const manager = fs.readFileSync(path.join(root, 'manager.js'), 'utf8');
  for (const token of ['handleImportSingle', '改成按状态替换', '选择图片', '复制为自定义', 'setStateImage', 'copyBuiltin', 'onPayload']) {
    assert.ok(manager.includes(token), `manager.js 缺少 ${token}`);
  }
  const managerPreload = fs.readFileSync(path.join(root, 'manager-preload.cjs'), 'utf8');
  assert.ok(managerPreload.includes('manager:payload') && managerPreload.includes('onPayload'), 'manager-preload.cjs 应支持同步管理窗口状态');
  const managerHtml = fs.readFileSync(path.join(root, 'manager.html'), 'utf8');
  assert.ok(managerHtml.includes('manager.js') && managerHtml.includes('manager.css'), 'manager.html 未引入样式或脚本');
  assert.ok(managerHtml.includes('导入单图形象'), 'manager.html 缺少单图导入入口');
});

test('歌词与歌名使用透明侧边浮窗，页内回退样式也不再带黑色底', () => {
  const lyricHtml = fs.readFileSync(path.join(root, 'lyric.html'), 'utf8');
  assert.ok(lyricHtml.includes('lyric.css') && lyricHtml.includes('lyric.js'), 'lyric.html 未引入样式或脚本');
  assert.ok(lyricHtml.includes("script-src 'self'"), '歌词窗 CSP 应保持 script-src self');
  assert.ok(lyricHtml.includes('lyric-tail') && (lyricHtml.match(/<i><\/i>/g) || []).length >= 3, '歌词浮窗应带角色侧三点尾巴');
  assert.ok(lyricHtml.includes('lyric-float'), '歌词浮窗应有独立节拍层');
  const lyricCss = fs.readFileSync(path.join(root, 'lyric.css'), 'utf8');
  assert.ok(lyricCss.includes('background: transparent'), '歌词浮窗透明样式背景应透明');
  assert.ok(lyricCss.includes('text-shadow') && !lyricCss.includes('-webkit-text-stroke'), '透明歌词应使用干净的描边阴影而不是会裁切 / 啃字形的 text-stroke');
  assert.ok(lyricCss.includes("data-display='transparent'") && lyricCss.includes('--bubble-bg') && lyricCss.includes('--lyric-color'), '歌词应支持透明 / 气泡样式与自定义颜色');
  assert.ok(lyricCss.includes('#lyricText') && lyricCss.includes('padding: 3px 6px'), '歌词文字需留内边距避免首尾字阴影被裁切');
  assert.ok(lyricCss.includes('.lyric-bubble[data-kind=\'song\']') && !lyricCss.includes('color: #fde68a'), '歌名不应固定暖黄，应与歌词共用用户选择的颜色');
  assert.ok(lyricCss.includes("data-side='left'") && lyricCss.includes("data-side='top'"), '歌词浮窗应支持左右侧与顶部回退对齐');
  assert.ok(lyricCss.includes('.lyric-tail') && lyricCss.includes('scaleX(-1)'), '左右侧尾巴应镜像指向角色');
  assert.ok(lyricCss.includes('lyric-line-right') && lyricCss.includes('lyric-line-left') && lyricCss.includes('lyric-line-top'), '换句应支持从角色方向滑入');
  assert.ok(lyricCss.includes('--beat-x') && lyricCss.includes('prefers-reduced-motion'), '歌词浮窗应支持节拍轻晃与减少动态效果');
  const lyricJs = fs.readFileSync(path.join(root, 'lyric.js'), 'utf8');
  assert.ok(lyricJs.includes('--lyric-font-size') && lyricJs.includes("kind === 'song'"), 'lyric.js 应接入字号与歌名样式');
  assert.ok(lyricJs.includes('--lyric-color') && lyricJs.includes("p.display === 'bubble'") && lyricJs.includes('normalizeColor'), 'lyric.js 应接入样式切换与颜色');
  assert.ok(lyricJs.includes('applyBeat') && lyricJs.includes('line-swap') && lyricJs.includes('pulseLineSwap'), 'lyric.js 应接入节拍与换句动画');
  const lyricPreload = fs.readFileSync(path.join(root, 'lyric-preload.cjs'), 'utf8');
  assert.ok(lyricPreload.includes('desktop-pet:lyric-overlay') && lyricPreload.includes('contextBridge'), 'lyric-preload 应只暴露受控气泡订阅');
  const petCss = fs.readFileSync(path.join(root, 'pet.css'), 'utf8');
  const lyricBlockStart = petCss.indexOf(".bubble[data-kind='lyric'] {");
  const lyricBlockEnd = petCss.indexOf(".bubble[data-kind='song']::after");
  assert.ok(lyricBlockStart >= 0 && lyricBlockEnd > lyricBlockStart, 'pet.css 缺少歌词透明回退样式');
  const lyricBlock = petCss.slice(lyricBlockStart, lyricBlockEnd);
  assert.ok(lyricBlock.includes('background: transparent') && lyricBlock.includes('box-shadow: none'), '页内歌词回退不应有黑色底或阴影');
  assert.ok(!lyricBlock.includes('rgba(15, 23, 42, 0.9)'), '页内歌词回退仍残留黑色底色');
  const main = fs.readFileSync(path.join(root, 'main.cjs'), 'utf8');
  assert.ok(main.includes("bubbleWin.setIgnoreMouseEvents(true)"), '歌词浮窗必须鼠标穿透');
  assert.ok(main.includes('focusable: false'), '歌词浮窗不应抢占焦点');
  assert.ok(main.includes('bubbleOverlayState.visible && bubbleOverlayState.text && petReady'), '歌词浮窗应随桌宠可见性联动');
  assert.ok(main.includes('BUBBLE_OVERLAY_GAP = 2') && main.includes('BUBBLE_OVERLAY_TAIL = 24'), '歌词浮窗应贴近桌宠并预留尾巴通道');
  assert.ok(main.includes('BUBBLE_OVERLAY_ANCHOR_Y = 0.42'), '歌词浮窗应对齐耳朵 / 脸中部');
  assert.ok(main.includes('pushBubbleOverlayBeat') && main.includes('BUBBLE_OVERLAY_BEAT_MS = 40'), '主进程应把 M4 节拍推给歌词浮窗');
  assert.ok(main.includes('set-lyric-display') && main.includes('set-lyric-color') && main.includes('bubbleOverlayColor()'), '主进程应支持歌词样式切换与颜色');
  assert.ok(main.includes('display: bubbleOverlayDisplay()') && main.includes('color: bubbleOverlayColor()'), '歌词浮窗整包 payload 应携带样式与颜色');
  const client = fs.readFileSync(path.join(root, 'client.mjs'), 'utf8');
  assert.ok(client.includes("key: 'lyricDisplay'") && client.includes("key: 'lyricColor'") && client.includes("type: 'text'"), 'Folia 设置页应提供歌词透明 / 气泡与自定义颜色');
});

test('右键菜单在顶层一键切换形象并在顶层调整大小，仅 M6 互动使用收纳子菜单', () => {
  const main = fs.readFileSync(path.join(root, 'main.cjs'), 'utf8');
  assert.ok(main.includes('切换为「'), 'main.cjs 缺少顶层一键切换形象菜单项');
  assert.ok(main.includes('activeMenu = menu'), 'main.cjs 应在菜单显示期间持有引用');
  assert.ok(!/label:\s*'切换形象'\s*,\s*submenu/.test(main), '切换形象不应放在二级子菜单（屏幕右缘会被裁掉）');
  const literalSubmenuLabels = [...main.matchAll(/label:\s*'([^']+)'\s*,\s*submenu\s*:/g)].map((m) => m[1]);
  assert.deepEqual(literalSubmenuLabels, [], '顶层其它操作保持扁平；互动与自主开关统一收进 interactionMenu 子菜单，避免整张原生菜单超出屏幕高度');
  assert.ok(main.includes("label: config.skin === 'xiaohe' ? '和小核互动' : '和噜噜互动'"), '内置形象应共用互动子菜单，并按当前形象显示小核 / 噜噜文案');
  assert.ok(main.includes('...(interactionMenu ? [interactionMenu] : [])'), '互动的收纳子菜单应挂回顶层菜单');
  assert.ok(main.includes("config.skin === 'xiaohe' || config.skin === 'lulu'"), '小核与噜噜都应提供摸摸头 / 喂橘子 / 泡澡入口');
  assert.ok(main.includes('大小：'), 'main.cjs 缺少顶层大小切换项');
  assert.ok(main.includes('menu switch-skin'), 'main.cjs 缺少右键切换诊断日志');
  const js = fs.readFileSync(path.join(root, 'pet.js'), 'utf8');
  assert.ok(/context-menu[\s\S]{0,200}event\.clientX/.test(js), 'pet.js 右键菜单应传入窗口内点击位置');
});