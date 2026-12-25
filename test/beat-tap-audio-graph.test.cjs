'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const clientUrl = pathToFileURL(path.join(root, 'client.mjs')).href;
let importSeq = 0;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeAudioNode {
  constructor(ctx, props = {}) {
    this.context = ctx;
    Object.assign(this, props);
    this.outgoing = new Set();
  }

  connect(dest) {
    this.outgoing.add(dest);
    return dest;
  }

  disconnect(...args) {
    if (!args.length || typeof args[0] === 'number') {
      this.outgoing.clear();
      return;
    }
    const target = args[0];
    if (!this.outgoing.has(target)) {
      const error = new Error('destination is not connected');
      error.name = 'InvalidAccessError';
      throw error;
    }
    this.outgoing.delete(target);
  }
}

function makeContext() {
  const destination = {};
  return { destination, state: 'running', sampleRate: 48000 };
}

function makeAnalyser(NativeNode, ctx, options = {}) {
  const { fftSize = 2048, smoothing = 0.6 } = options;
  const analyser = new NativeNode(ctx, {
    fftSize,
    frequencyBinCount: fftSize / 2,
    smoothingTimeConstant: smoothing,
    reads: 0,
    getFloatFrequencyData(buffer) {
      this.reads += 1;
      buffer.fill(-42);
    },
    getFloatTimeDomainData(buffer) {
      buffer.fill(0.15);
    },
    getByteFrequencyData(buffer) {
      buffer.fill(120);
    },
  });
  return analyser;
}

function makeFoliaChain(NativeNode, ctx, options = {}) {
  const filter = new NativeNode(ctx, {
    type: options.filterType || 'peaking',
    frequency: {},
    Q: {},
    gain: {},
  });
  const shaper = new NativeNode(ctx, { oversample: 'none', curve: new Float32Array(1) });
  const compressor = new NativeNode(ctx, {
    threshold: {},
    knee: {},
    ratio: {},
    attack: {},
    release: {},
  });
  const analyser = makeAnalyser(NativeNode, ctx, options);
  filter.connect(shaper);
  shaper.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(ctx.destination);
  return { filter, shaper, compressor, analyser };
}

async function activateTap() {
  const NativeAudioNode = FakeAudioNode;
  const originalConnect = NativeAudioNode.prototype.connect;
  const originalDisconnect = NativeAudioNode.prototype.disconnect;
  global.window = { AudioNode: NativeAudioNode };

  const rpcCalls = [];
  let dispose = null;
  const folium = {
    log: { warn() {}, info() {}, error() {} },
    registries: {
      settingsSections: {
        register() {
          return {
            settings: {
              get() {
                return {};
              },
              set() {},
              onChange() {
                return () => {};
              },
            },
          };
        },
      },
      commands: { register() {} },
    },
    rpc: {
      async call(name, ...args) {
        rpcCalls.push({ name, args });
        if (name === 'ping') return { ok: true };
        if (name === 'get-config') return { ok: true, config: {} };
        if (name === 'beat-frame') return { ok: true, beat: false };
        return { ok: true };
      },
      on() {
        return () => {};
      },
    },
    ui: { toast() {} },
    onDispose(fn) {
      dispose = fn;
    },
  };

  const moduleUrl = `${clientUrl}?test=${Date.now()}-${(importSeq += 1)}`;
  const mod = await import(moduleUrl);
  await mod.default(folium);
  return {
    NativeAudioNode,
    originalConnect,
    originalDisconnect,
    dispose,
    rpcCalls,
  };
}

function teardown(env) {
  try {
    if (typeof env.dispose === 'function') env.dispose();
  } finally {
    delete global.window;
  }
}

test('节拍采样只接管带 Folia 播放链拓扑签名的分析器', async (t) => {
  const env = await activateTap();
  t.after(() => teardown(env));

  const ctx = makeContext();
  const chain = makeFoliaChain(env.NativeAudioNode, ctx);
  await wait(90);

  const tap = global.window.__foliaPetBeatTap;
  assert.equal(tap.hooked, true, '真实播放链应触发节拍采样');
  assert.equal(tap.analysers, 1, '只应接管一个真实播放链分析器');
  assert.ok(chain.analyser.reads > 0, '被接管的分析器应被定时采样');

  const gain = new env.NativeAudioNode(ctx, { gain: {} });
  const otherAnalyser = makeAnalyser(env.NativeAudioNode, ctx, { smoothing: 0.6 });
  gain.connect(otherAnalyser);
  otherAnalyser.connect(ctx.destination);
  await wait(90);
  assert.equal(tap.analysers, 1, '其他模组的同规格分析器不应被接管');
  assert.equal(otherAnalyser.reads, 0, '不属于 Folia 播放链的分析器不应被读取');

  const wrongSmoothing = makeFoliaChain(env.NativeAudioNode, ctx, { smoothing: 0.8 });
  await wait(90);
  assert.equal(tap.analysers, 1, '平滑系数不符合 Folia 播放图的同规格分析器不应被接管');
  assert.equal(wrongSmoothing.analyser.reads, 0, '非 Folia 平滑参数的分析器不应被读取');
});

test('宿主断开分析器后立即释放，不再读取也不会在卸载时接回', async (t) => {
  const env = await activateTap();
  t.after(() => teardown(env));

  const ctx = makeContext();
  const chainA = makeFoliaChain(env.NativeAudioNode, ctx);
  const chainB = makeFoliaChain(env.NativeAudioNode, ctx);
  const tap = global.window.__foliaPetBeatTap;
  assert.equal(tap.analysers, 2, '两条真实播放链的分析器都应被接管');
  await wait(90);
  assert.ok(chainA.analyser.reads > 0 && chainB.analyser.reads > 0, '两条播放链的分析器都应被采样');

  chainA.analyser.disconnect(ctx.destination);
  assert.equal(tap.analysers, 1, '宿主断开一条路径后应立即从名单移除');
  const readsA = chainA.analyser.reads;
  const readsB = chainB.analyser.reads;
  await wait(120);
  assert.equal(chainA.analyser.reads, readsA, '已断开分析器不应继续被读取');
  assert.equal(chainA.analyser.outgoing.size, 0, '桌宠不应把已断开的路径重新接回');
  assert.ok(chainB.analyser.reads > readsB, '另一条仍连接的分析器应继续被采样');

  chainB.analyser.disconnect();
  assert.equal(tap.analysers, 0, '无参 disconnect 也应立即释放分析器');
  const readsBAfter = chainB.analyser.reads;
  await wait(120);
  assert.equal(chainB.analyser.reads, readsBAfter, '无参 disconnect 后不应再读取');
  assert.equal(chainB.analyser.outgoing.size, 0, '不应把已断开路径重新接回');

  const chainC = makeFoliaChain(env.NativeAudioNode, ctx);
  assert.equal(tap.analysers, 1, '新的真实播放链仍应正常接管');
  await wait(70);
  const readsC = chainC.analyser.reads;
  chainC.analyser.disconnect();
  assert.equal(tap.analysers, 0, '再次无参 disconnect 应立即释放');

  env.dispose();
  assert.equal(env.NativeAudioNode.prototype.connect, env.originalConnect, '卸载应还原 connect');
  assert.equal(env.NativeAudioNode.prototype.disconnect, env.originalDisconnect, '卸载应还原 disconnect');
  assert.equal(global.window.__foliaPetBeatTap, undefined, '卸载应清理调试状态');
  assert.equal(chainA.analyser.outgoing.size, 0, '卸载不应把断开的分析器接回 destination');
  assert.equal(chainC.analyser.outgoing.size, 0, '卸载不应把断开的分析器接回 destination');
  assert.equal(chainC.analyser.reads, readsC, '卸载后不应继续读取');
});

test('其他模组后包 connect 时，桌宠卸载后停止采样且最终能摘掉残留钩子', async (t) => {
  const env = await activateTap();
  t.after(() => teardown(env));

  const proto = env.NativeAudioNode.prototype;
  const petConnect = proto.connect;
  let outerCalls = 0;
  const outerConnect = function connect(dest, ...rest) {
    outerCalls += 1;
    return petConnect.apply(this, [dest, ...rest]);
  };
  proto.connect = outerConnect;

  const ctx = makeContext();
  const chain = makeFoliaChain(env.NativeAudioNode, ctx);
  assert.equal(global.window.__foliaPetBeatTap.analysers, 1, '外层包装存在时仍应正常识别播放链');

  env.dispose();
  assert.equal(proto.connect, outerConnect, '外层模组仍在时不应覆盖它的 connect');
  assert.equal(proto.disconnect, env.originalDisconnect, 'disconnect 应直接还原');

  const chainAfterDispose = makeFoliaChain(env.NativeAudioNode, ctx);
  assert.equal(outerCalls > 0, true);
  assert.equal(global.window.__foliaPetBeatTap, undefined, '卸载后不应重新暴露采样状态');
  assert.equal(chainAfterDispose.analyser.reads, 0, '卸载后不应继续读取新分析器');

  // 外层模组卸载并还原到桌宠的旧包装时，下一次 connect 应触发自愈，把旧包装摘掉。
  proto.connect = petConnect;
  const node = new env.NativeAudioNode(ctx, {});
  node.connect(ctx.destination);
  assert.equal(proto.connect, env.originalConnect, '外层还原后应自动摘除已停用的桌宠包装');
});