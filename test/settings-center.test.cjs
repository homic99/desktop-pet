'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const EXPECTED_KEYS = [
  'visible',
  'locked',
  'alwaysOnTop',
  'skin',
  'size',
  'lyricBubble',
  'lyricFontSize',
  'lyricDisplay',
  'lyricColor',
  'playbackControls',
  'playbackControlsMode',
  'playbackControlsPosition',
  'playbackControlsStyle',
  'moodLink',
  'moodIntensity',
  'xiaohe3d',
  'lulu3d',
  'luluOutfit',
  'luluAutoOutfit',
  'luluOutfitIntervalMin',
  'weatherLink',
  'petNickname',
  'doubleClickAction',
  'autonomousBehavior',
  'autonomousBubble',
  'desktopRoam',
  'beatReactive',
  'beatIntensity',
];

test('桌宠设置中心有「桌宠设置 / 形象管理 / 听歌陪伴」三个标签页并保留形象管理入口', () => {
  const html = read('manager.html');
  assert.ok(html.includes('<title>桌面宠物 · 桌宠设置中心</title>'));
  assert.ok(html.includes('桌宠设置中心'), '窗口标题应改为桌宠设置中心');
  assert.ok(html.includes('role="tablist"'), '应有标签栏');
  assert.ok(
    html.includes('data-tab="settings"') && html.includes('data-tab="skins"') && html.includes('data-tab="listening"'),
    '应有桌宠设置、形象管理与听歌陪伴三个标签',
  );
  assert.ok(html.includes('id="panelSettings"') && html.includes('role="tabpanel"'), '缺少设置标签面板');
  assert.ok(html.includes('id="panelSkins"') && html.includes('role="tabpanel"'), '缺少形象管理标签面板');
  assert.ok(html.includes('id="panelListening"') && html.includes('role="tabpanel"'), '缺少听歌陪伴标签面板');
  assert.ok(
    html.includes('id="tabBtnSettings"') && html.includes('id="tabBtnSkins"') && html.includes('id="tabBtnListening"'),
  );
  for (const token of ['导入单图形象', 'skinList', 'editorBody', '复制为自定义']) {
    assert.ok(html.includes(token), `形象管理标签缺少 ${token}`);
  }
  const js = read('manager.js');
  for (const token of ['setStateImage', 'copyBuiltin', '改成按状态替换', '选择图片', '复制为自定义', 'onPayload']) {
    assert.ok(js.includes(token), `形象管理逻辑缺少 ${token}`);
  }
});

test('设置中心覆盖 Folia 设置页的全部 28 项配置，且与 client.mjs 设置清单一致', () => {
  assert.equal(EXPECTED_KEYS.length, 28);
  const html = read('manager.html');
  const keys = [...html.matchAll(/data-setting="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys.slice().sort(), EXPECTED_KEYS.slice().sort(), '设置中心控件应与配置项一一对应');
  assert.equal(new Set(keys).size, keys.length, '每个设置项只能有一个 data-setting 控件');

  const client = read('client.mjs');
  const sectionStart = client.indexOf('settingsSections.register');
  const sectionEnd = client.indexOf('settingsAccess = section', sectionStart);
  assert.ok(sectionStart >= 0 && sectionEnd > sectionStart);
  const clientKeys = [...client.slice(sectionStart, sectionEnd).matchAll(/key:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(clientKeys.slice().sort(), EXPECTED_KEYS.slice().sort(), '设置中心与 Folia 设置页的字段应保持一致');

  const patchBlock = client.match(/const PATCH_KEYS = \[([\s\S]*?)\];/);
  assert.ok(patchBlock, 'client.mjs 应定义 PATCH_KEYS');
  const patchKeys = [...patchBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(
    patchKeys.slice().sort(),
    EXPECTED_KEYS.slice().sort(),
    'PATCH_KEYS 不应漏掉设置页字段，否则保存的修改会被 apply-settings 静默丢弃',
  );
  assert.equal(new Set(patchKeys).size, patchKeys.length, 'PATCH_KEYS 不应包含重复字段');

  for (const token of ['lyricColor', 'type="color"', 'swatch-list', 'data-color="#fde68a"', 'transparent', 'bubble']) {
    assert.ok(html.includes(token), `设置中心缺少歌词样式 / 颜色能力 ${token}`);
  }
});

test('设置中心保存走受控 IPC，并与主进程 / Folia 设置页双向同步', () => {
  const main = read('main.cjs');
  for (const token of [
    "const MANAGER_TITLE = '桌宠设置中心'",
    'function buildSettingsPatch',
    "'manager:save-settings'",
    'managerPayload(extra = {})',
    'config: { ...config }',
    "label: '桌宠设置中心…'",
    "case 'manage-settings'",
    "openManagerWindow('settings')",
    "openManagerWindow('skins')",
    "managerWin.webContents.send('manager:switch-tab'",
    "loadFile(path.join(__dirname, 'manager.html'), { query: { tab } })",
  ]) {
    assert.ok(main.includes(token), `main.cjs 缺少设置中心接线 ${token}`);
  }
  const saveStart = main.indexOf("'manager:save-settings'");
  assert.ok(saveStart > 0);
  const saveBlock = main.slice(saveStart, saveStart + 500);
  assert.ok(saveBlock.includes('buildSettingsPatch') && saveBlock.includes('applyPatch'), '保存设置应复用统一校验与 applyPatch');
  const rpcStart = main.indexOf("api.rpc.handle('apply-settings'");
  assert.ok(rpcStart > 0 && main.slice(rpcStart, rpcStart + 500).includes('buildSettingsPatch'), 'Folia 设置页与设置中心应复用同一份补丁校验');
  assert.ok(main.includes('pushConfigToClient') && main.includes("managerWin.webContents.send('manager:payload', managerPayload())"), '配置变化应同时推送给 Folia 设置页与设置中心');

  const preload = read('manager-preload.cjs');
  assert.ok(preload.includes("invoke('manager:save-settings'"), 'preload 应暴露 saveSettings');
  assert.ok(preload.includes("ipcRenderer.on('manager:switch-tab'") && preload.includes('onSwitchTab'), 'preload 应支持切换标签页');

  const js = read('manager.js');
  for (const token of [
    'setActiveTab',
    'onSwitchTab',
    'api.saveSettings',
    'pendingKeys',
    'applyPayload(result',
    'forceConfigKeys',
    'renderSkinSelect',
    'applyConfig',
    'readSettingValue',
  ]) {
    assert.ok(js.includes(token), `manager.js 缺少设置中心逻辑 ${token}`);
  }

  const client = read('client.mjs');
  assert.ok(client.includes("id: 'pet-open-settings'") && client.includes('桌宠设置中心'), '命令面板应提供打开桌宠设置中心');
  assert.ok(client.includes("call('pet-command', 'manage-settings')"), '命令应调用 manage-settings');
  assert.ok(client.includes('桌宠设置中心 → 形象管理'), 'Folia 设置页文案应指向新设置中心');
  assert.ok(!client.includes('「自定义形象管理」'), '文案不应再指向旧名称');
});