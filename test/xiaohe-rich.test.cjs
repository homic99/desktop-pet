'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const behavior = require('../pet3d/behavior-core.js');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function peak(name, pick, opt = {}) {
  let best = 0;
  for (let i = 0; i <= 200; i += 1) {
    const value = pick(behavior.computeActionCurves(name, i / 200, opt));
    if (Math.abs(value) > Math.abs(best)) best = value;
  }
  return best;
}

function minValue(name, pick, opt = {}) {
  let best = Infinity;
  for (let i = 0; i <= 200; i += 1) {
    const value = pick(behavior.computeActionCurves(name, i / 200, opt));
    if (value < best) best = value;
  }
  return best;
}

test('方案 A · P1：小核与噜噜共用行为导演，小核有专属 persona、口吻气泡和 wink 动作', () => {
  const xiaohe = behavior.createBehaviorDirector({ rng: () => 0.5, model: 'xiaohe', autonomy: true });
  const lulu = behavior.createBehaviorDirector({ rng: () => 0.5, model: 'lulu', autonomy: true });
  assert.equal(xiaohe.getState().persona, 'xiaohe');
  assert.equal(lulu.getState().persona, 'lulu');

  assert.deepEqual(behavior.ACTION_DEFS.wink.models, ['xiaohe']);
  assert.equal(xiaohe.triggerAction('wink', 1, { forced: true }), true, '小核可以触发专属 wink');
  assert.equal(lulu.triggerAction('wink', 1, { forced: true }), false, '噜噜动作池不应出现 wink');

  for (const name of Object.keys(behavior.XIAOHE_BUBBLES)) {
    assert.ok(behavior.ACTION_DEFS[name], `小核口吻气泡对应的动作 ${name} 应存在`);
    for (const line of behavior.XIAOHE_BUBBLES[name]) {
      assert.ok(!line.includes('噜'), `小核气泡不应自称“噜”：${line}`);
    }
  }
  assert.ok(behavior.XIAOHE_BUBBLES.sniff.some((line) => line.includes('传感器')), '小核口吻应带耳机 / 传感器梗');
});

test('方案 A · P2：动作曲线带表情扩展通道，wink / 委屈嘴 / 打哈欠 / 泡澡表情都能被驱动', () => {
  assert.ok(peak('wink', (c) => c.expr.wink) >= 0.95, 'wink 曲线应接近 1');
  assert.ok(peak('wink', (c) => c.face.smile) >= 1.1, 'wink 时应带笑意');
  assert.ok(peak('shy', (c) => c.expr.pout) >= 0.45, '害羞应触发委屈嘴');
  assert.ok(peak('shy', (c) => c.expr.blush) >= 0.85, '害羞应明显腮红');
  assert.ok(minValue('yawn', (c) => c.face.eyeOpen) <= 0.2, '打哈欠应闭眼');
  assert.ok(peak('yawn', (c) => c.face.mouthRound) >= 0.85, '打哈欠应是圆嘴');
  assert.ok(peak('headScratch', (c) => c.expr.browAsym) >= 0.7, '挠头应单边挑眉');
  assert.ok(peak('hop', (c) => c.expr.browRaise) >= 0.5, '小跳应挑眉');
  assert.ok(peak('stretch', (c) => c.expr.antenna) >= 0.4, '伸懒腰应点亮天线');
  assert.ok(minValue('bath', (c) => c.face.eyeOpen) <= 0.2, '泡澡应闭眼');
});

test('手动互动动作在关闭自主行为时仍可完整播放', () => {
  const director = behavior.createBehaviorDirector({ model: 'xiaohe', autonomy: false });
  assert.equal(director.triggerAction('hop', 0), false, '自主行为关闭后自动动作不应触发');
  assert.equal(director.triggerAction('eat', 0, { forced: true }), true, '手动喂橘子应能强制触发');
  const first = director.update(0.05, 0.05);
  assert.ok(first.action && first.action.name === 'eat', '关闭自主行为时手动动作仍应输出曲线');
  assert.ok(first.action.curves.face);
  const mid = director.update(0.05, 1.4);
  assert.ok(mid.action && Math.abs(mid.action.curves.arms.rxR) > 0.7, '动作应推进到吃橘子中段');
});

test('方案 A · 接线：渲染器、桌宠入口、右键菜单与设置页都对小核生效', () => {
  const animCore = read('pet3d/anim-core.js');
  const pet3d = read('pet3d/pet3d.js');
  const pet = read('pet.js');
  const main = read('main.cjs');
  const client = read('client.mjs');

  assert.ok(animCore.includes("model: opts.model === 'xiaohe' ? 'xiaohe' : 'lulu'"), '行为导演应按模型传入 persona');
  assert.ok(pet3d.includes('autonomy: opts.autonomy !== false') && pet3d.includes('nextState.autonomy'), 'Pet3D 应把自主行为开关传给行为导演');
  assert.ok(pet3d.includes('model: modelId'), 'Pet3D 应以当前模型初始化行为导演');

  assert.ok(pet.includes('SKIN_IDS.includes(state.lastSkin)'), '小核与噜噜都应接收自主行为气泡与动作');
  assert.ok(pet.includes('嘿嘿，小核好舒服～') && pet.includes('橘子好甜，能量加一') && pet.includes('灰尘都冲走啦'), '小核应有专属互动口吻');
  assert.ok(/function handleInteraction\(payload\)[\s\S]{0,220}SKIN_IDS\.includes\(state\.lastSkin\)/.test(pet), '右键互动不应只限制噜噜');

  assert.ok(main.includes("config.skin === 'xiaohe' || config.skin === 'lulu'"), '内置形象都应显示互动子菜单');
  assert.ok(main.includes("config.skin === 'xiaohe' ? '和小核互动' : '和噜噜互动'"), '互动子菜单标题应随形象切换');
  assert.ok(main.includes('...(interactionMenu ? [interactionMenu] : [])'), '互动子菜单应挂回顶层菜单');

  assert.ok(client.includes("'桌宠自主行为'") && client.includes("'桌宠偶尔冒泡'"), '设置页与命令面板文案应覆盖小核与噜噜');
  assert.ok(!client.includes('只对噜噜 3D 生效'), '设置描述不应再写只对噜噜生效');
});

test('方案 A · P3：小核模型消费动作曲线、表情部件、互动道具并暴露调试状态', () => {
  const model = read('pet3d/xiaohe-model.js');
  for (const token of [
    'pose.action',
    'act.expr',
    'exprBrowRaise',
    'exprWink',
    'exprPout',
    'exprBlush',
    'exprAntenna',
    'browR',
    'winkEyeR',
    'poutMouth',
    'treatOrange',
    'bathBubbles',
    'getDebug',
    'actionHoldW',
    'scratchEnv',
  ]) {
    assert.ok(model.includes(token), `xiaohe-model.js 缺少 ${token}`);
  }
  assert.ok(model.includes('const restArmW') && model.includes('const playArmW'), '小核听歌做动作时应平滑让位');
  assert.ok(model.includes("actionName === 'headScratch'"), '小核应针对短手臂重映射挠头动作');
});