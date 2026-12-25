// 桌面宠物 · 小核同学 3D 模型（原创 Q 版蓝白科技小精灵）
// 外观设定：奶白圆脸 + 天空蓝软胶头身 + 蓝白耳机 + 胸口原子徽章 + 头顶小天线与发光原子轨道
// 四态：待机呼吸/眨眼/张望，听歌戴耳机摇摆（叠加 M4 节拍），睡觉闭眼，点击开心举手跳跃。
// 对外暴露 window.Pet3DXiaohe.createModel(THREE) -> { root, model, parts, updatePose, meta }
(function attachXiaoheModel(root) {
  'use strict';

  const PALETTE = Object.freeze({
    headBlue: 0x6aaef8,
    headBlueLight: 0xa6d4ff,
    headBlueDeep: 0x4a8be0,
    bodyBlue: 0x69adf7,
    bodyBlueLight: 0x9ccdff,
    bodyBlueDeep: 0x4484dc,
    armBlue: 0x65a8f2,
    armBlueLight: 0x97c9ff,
    armBlueDeep: 0x4482d6,
    face: 0xfbfdff,
    faceShade: 0xe0f0ff,
    belly: 0xf7fbff,
    bellyShade: 0xdcecff,
    boot: 0xf4faff,
    bootShade: 0xd4e7ff,
    headphone: 0x3f7fdc,
    headphoneLight: 0x8ec4ff,
    headphoneDark: 0x2b60b8,
    sclera: 0xf8fbff,
    iris: 0x112a56,
    irisGlow: 0x59d8ff,
    pupil: 0x071630,
    eyeShine: 0xffffff,
    cheek: 0xffa9bd,
    mouth: 0x1b335c,
    mouthInside: 0x162a4c,
    tongue: 0xff8fa8,
    glow: 0xbff4ff,
    glowEmissive: 0x35c8ff,
    note: 0xa9f2ff,
    shadow: 0x1c3f78,
  });

  function createModel(THREE) {
    if (!THREE) throw new Error('Three.js 未加载');

    const DEG = Math.PI / 180;
    const parts = {};
    const PAL = {};
    for (const key of Object.keys(PALETTE)) PAL[key] = new THREE.Color(PALETTE[key]);

    function clamp01(value) {
      return Math.min(1, Math.max(0, value));
    }

    function smoothstep(edge0, edge1, value) {
      const span = edge1 - edge0 || 1;
      const t = clamp01((value - edge0) / span);
      return t * t * (3 - 2 * t);
    }

    // ---------- 材质 ----------
    function standard(options = {}) {
      return new THREE.MeshStandardMaterial({
        color: options.color ?? 0xffffff,
        vertexColors: options.vertexColors === true,
        roughness: options.roughness ?? 0.64,
        metalness: 0,
        transparent: options.transparent === true,
        opacity: options.opacity ?? 1,
        depthWrite: options.depthWrite !== false,
        emissive: options.emissive ?? 0x000000,
        emissiveIntensity: options.emissiveIntensity ?? 0,
        toneMapped: options.toneMapped !== false,
      });
    }

    const clayBase = {
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0,
    };
    const clayMaterial = typeof THREE.MeshPhysicalMaterial === 'function'
      ? new THREE.MeshPhysicalMaterial({ ...clayBase, specularIntensity: 0.3 })
      : standard(clayBase);

    const glowMaterial = standard({
      color: PALETTE.glow,
      roughness: 0.34,
      emissive: PALETTE.glowEmissive,
      emissiveIntensity: 0.65,
    });
    const noteMaterial = new THREE.MeshBasicMaterial({
      color: PALETTE.note,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const cheekMaterial = standard({
      color: PALETTE.cheek,
      roughness: 0.82,
      emissive: PALETTE.cheek,
      emissiveIntensity: 0.1,
      transparent: true,
      opacity: 0.92,
    });

    const mats = {
      clay: clayMaterial,
      sclera: new THREE.MeshBasicMaterial({ color: PALETTE.sclera, toneMapped: false }),
      iris: standard({ color: PALETTE.iris, roughness: 0.24 }),
      irisGlow: standard({
        color: PALETTE.irisGlow,
        roughness: 0.3,
        emissive: PALETTE.irisGlow,
        emissiveIntensity: 0.45,
      }),
      pupil: standard({ color: PALETTE.pupil, roughness: 0.16 }),
      eyeShine: new THREE.MeshBasicMaterial({ color: PALETTE.eyeShine, toneMapped: false }),
      mouth: standard({ color: PALETTE.mouth, roughness: 0.55 }),
      mouthInside: standard({ color: PALETTE.mouthInside, roughness: 0.68 }),
      tongue: standard({ color: PALETTE.tongue, roughness: 0.58 }),
      cheek: cheekMaterial,
      glow: glowMaterial,
      note: noteMaterial,
      headphone: standard({ color: PALETTE.headphone, roughness: 0.58 }),
      headphoneLight: standard({ color: PALETTE.headphoneLight, roughness: 0.5 }),
      headphoneDark: standard({ color: PALETTE.headphoneDark, roughness: 0.62 }),
    };

    // ---------- 通用工具 ----------
    function paintGeometry(geometry, colorFn) {
      const pos = geometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const out = new THREE.Color();
      for (let i = 0; i < pos.count; i += 1) {
        colorFn(pos.getX(i), pos.getY(i), pos.getZ(i), out, i);
        colors[i * 3] = out.r;
        colors[i * 3 + 1] = out.g;
        colors[i * 3 + 2] = out.b;
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      return geometry;
    }

    function paintSolid(geometry, colorKey) {
      return paintGeometry(geometry, (x, y, z, out) => out.copy(PAL[colorKey]));
    }

    function addMesh(parent, geometry, material, options = {}) {
      const mesh = new THREE.Mesh(geometry, material);
      const { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1], name = '' } = options;
      mesh.position.set(position[0], position[1], position[2]);
      mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      mesh.name = name;
      parent.add(mesh);
      return mesh;
    }

    const unitSphere = new THREE.SphereGeometry(1, 36, 28);
    const smallSphere = new THREE.SphereGeometry(1, 22, 18);

    // ---------- 头部：蓝白软渐变（蓝头罩 + 奶白圆脸，无拼装接缝） ----------
    const HEAD_CY = 1.4;
    const HEAD_CZ = 0.0;
    const HEAD_RX = 0.66;
    const HEAD_RY = 0.57;
    const HEAD_RZ = 0.56;

    function makeHeadGeometry() {
      const geometry = new THREE.SphereGeometry(1, 144, 108);
      const pos = geometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const out = new THREE.Color();
      const faceCol = new THREE.Color();

      for (let i = 0; i < pos.count; i += 1) {
        const nx = pos.getX(i);
        const ny = pos.getY(i);
        const nz = pos.getZ(i);

        // 脸颊稍微鼓一点、下巴圆一点，更像软乎乎的团子
        const cheekK = 1 + 0.035 * (1 - smoothstep(-0.05, 0.72, ny));
        const chinK = ny < 0 ? 1 + 0.025 * smoothstep(0.0, -0.9, ny) : 1;
        const x = nx * HEAD_RX * cheekK;
        const y = ny * HEAD_RY * chinK;
        const z = nz * HEAD_RZ;

        pos.setXYZ(i, x, y, z);

        // 蓝头罩基底：顶部亮、两侧深、背面更沉，形成体积
        out.copy(PAL.headBlue);
        out.lerp(PAL.headBlueLight, 0.62 * smoothstep(0.08, 0.95, ny) * (0.55 + 0.45 * Math.max(0, nz)));
        out.lerp(PAL.headBlueDeep, 0.4 * smoothstep(-0.15, -0.95, ny) + 0.24 * Math.max(0, -nz));
        out.lerp(PAL.headBlueDeep, 0.2 * Math.pow(Math.abs(nx), 1.5));

        // 奶白圆脸：正面椭圆区域，边缘柔和过渡到头罩蓝
        const faceR = Math.sqrt(
          Math.pow(nx / 0.84, 2) + Math.pow((ny + 0.035) / 0.9, 2),
        );
        const faceMask = (1 - smoothstep(0.78, 1.02, faceR)) * smoothstep(0.02, 0.42, nz);
        if (faceMask > 0.001) {
          faceCol.copy(PAL.face);
          faceCol.lerp(PAL.faceShade, 0.5 * smoothstep(0.05, -0.9, ny) + 0.18 * Math.pow(Math.abs(nx), 1.4));
          out.lerp(faceCol, faceMask);
        }

        colors[i * 3] = out.r;
        colors[i * 3 + 1] = out.g;
        colors[i * 3 + 2] = out.b;
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      return geometry;
    }

    const headGeometry = makeHeadGeometry();

    // ---------- 身体：圆润蓝豆子 + 奶白肚皮 ----------
    function makeBodyGeometry() {
      const geometry = new THREE.SphereGeometry(1, 72, 56);
      const pos = geometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const out = new THREE.Color();

      for (let i = 0; i < pos.count; i += 1) {
        const nx = pos.getX(i);
        const ny = pos.getY(i);
        const nz = pos.getZ(i);
        const lower = 1 - smoothstep(-0.5, 0.4, ny);
        const upper = smoothstep(0.1, 0.9, ny);
        const widthK = 1 + 0.07 * lower - 0.07 * upper;
        const x = nx * 0.43 * widthK;
        const z = nz * 0.37 * (1 + 0.04 * lower - 0.03 * upper) + 0.015 * Math.max(0, nz) * lower;
        const y = ny * 0.42;
        pos.setXYZ(i, x, y, z);

        out.copy(PAL.bodyBlue);
        out.lerp(PAL.bodyBlueLight, 0.36 * Math.max(0, nz) * (1 - 0.4 * Math.abs(ny)) + 0.18 * upper);
        out.lerp(PAL.bodyBlueDeep, 0.38 * smoothstep(-0.05, -0.95, ny) + 0.22 * Math.max(0, -nz));
        out.lerp(PAL.bodyBlueDeep, 0.22 * Math.pow(Math.abs(nx), 1.5));
        colors[i * 3] = out.r;
        colors[i * 3 + 1] = out.g;
        colors[i * 3 + 2] = out.b;
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      return geometry;
    }

    const bodyGeometry = makeBodyGeometry();

    function makeBellyGeometry() {
      const geometry = new THREE.SphereGeometry(1, 48, 36);
      const pos = geometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const out = new THREE.Color();
      for (let i = 0; i < pos.count; i += 1) {
        const nx = pos.getX(i);
        const ny = pos.getY(i);
        const nz = pos.getZ(i);
        pos.setXYZ(i, nx * 0.265, ny * 0.275, nz * 0.105);
        out.copy(PAL.belly);
        out.lerp(PAL.bellyShade, 0.55 * smoothstep(0.15, -0.9, ny) + 0.25 * Math.max(0, -nz));
        colors[i * 3] = out.r;
        colors[i * 3 + 1] = out.g;
        colors[i * 3 + 2] = out.b;
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      return geometry;
    }

    const bellyGeometry = makeBellyGeometry();

    function makeBootGeometry() {
      const geometry = new THREE.SphereGeometry(1, 40, 30);
      const pos = geometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const out = new THREE.Color();
      for (let i = 0; i < pos.count; i += 1) {
        const nx = pos.getX(i);
        const ny = pos.getY(i);
        const nz = pos.getZ(i);
        const toe = nz > 0 ? 1 + 0.1 * smoothstep(0.1, 0.9, nz) : 1;
        pos.setXYZ(i, nx * 0.195, ny * 0.125, nz * 0.235 * toe);
        out.copy(PAL.boot);
        out.lerp(PAL.bootShade, 0.5 * smoothstep(0.1, -0.9, ny) + 0.2 * Math.max(0, -nz));
        colors[i * 3] = out.r;
        colors[i * 3 + 1] = out.g;
        colors[i * 3 + 2] = out.b;
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      return geometry;
    }

    const bootGeometry = makeBootGeometry();

    // ---------- 手臂：短圆胶囊 + 白手套 ----------
    const armGeo = paintGeometry(new THREE.CapsuleGeometry(0.092, 0.16, 10, 22), (x, y, z, out) => {
      const top = smoothstep(-0.16, 0.12, y);
      out.copy(PAL.armBlue);
      out.lerp(PAL.armBlueLight, 0.45 * top + 0.2 * Math.max(0, z));
      out.lerp(PAL.armBlueDeep, 0.38 * (1 - top) + 0.18 * Math.max(0, -z));
    });
    const handGeo = paintSolid(new THREE.SphereGeometry(1, 26, 20), 'boot');

    // ---------- 耳机壳 ----------
    const cupShellGeo = paintGeometry(new THREE.SphereGeometry(1, 40, 30), (x, y, z, out) => {
      out.copy(PAL.headphone);
      out.lerp(PAL.headphoneLight, 0.4 * Math.max(0, z) + 0.3 * smoothstep(-0.2, 0.9, y));
      out.lerp(PAL.headphoneDark, 0.38 * Math.max(0, -z) + 0.25 * smoothstep(0.2, -0.9, y));
    });
    const cupPlateGeo = paintSolid(new THREE.CylinderGeometry(0.135, 0.135, 0.06, 34), 'headphoneLight');
    const cupRingGeo = new THREE.TorusGeometry(0.118, 0.02, 12, 42);
    const legGeo = paintGeometry(new THREE.CapsuleGeometry(0.1, 0.1, 8, 20), (x, y, z, out) => {
      const top = smoothstep(-0.1, 0.1, y);
      out.copy(PAL.armBlueDeep);
      out.lerp(PAL.armBlue, 0.45 + 0.35 * top);
      out.lerp(PAL.bodyBlueLight, 0.18 * Math.max(0, z));
    });

    // ---------- 场景根与接地阴影 ----------
    function makeShadowTexture() {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, 'rgba(24, 58, 112, 0.42)');
      gradient.addColorStop(0.5, 'rgba(24, 58, 112, 0.22)');
      gradient.addColorStop(1, 'rgba(24, 58, 112, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    }

    const stageRoot = new THREE.Group();
    stageRoot.name = 'xiaohe-stage';

    const modelRoot = new THREE.Group();
    modelRoot.name = 'xiaohe-model';
    stageRoot.add(modelRoot);

    const shadowMaterial = new THREE.MeshBasicMaterial({
      map: makeShadowTexture(),
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      toneMapped: false,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.75), shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.006, 0.04);
    shadow.renderOrder = -1;
    stageRoot.add(shadow);
    parts.shadow = shadow;

    // ---------- 身体、肚皮、脚 ----------
    const BODY_POS = [0, 0.74, 0];
    const body = addMesh(modelRoot, bodyGeometry, mats.clay, {
      position: BODY_POS,
      name: 'body',
    });
    parts.body = body;

    const belly = addMesh(modelRoot, bellyGeometry, mats.clay, {
      position: [0, 0.72, 0.3],
      name: 'belly',
    });
    belly.scale.set(0.98, 0.96, 0.98);
    parts.belly = belly;

    const legR = addMesh(modelRoot, legGeo, mats.clay, {
      position: [0.235, 0.33, 0.02],
      name: 'legR',
    });
    const legL = addMesh(modelRoot, legGeo, mats.clay, {
      position: [-0.235, 0.33, 0.02],
      name: 'legL',
    });
    parts.legR = legR;
    parts.legL = legL;

    const footR = addMesh(modelRoot, bootGeometry, mats.clay, {
      position: [0.238, 0.152, 0.085],
      rotation: [0, 0.14, 0],
      name: 'footR',
    });
    const footL = addMesh(modelRoot, bootGeometry, mats.clay, {
      position: [-0.238, 0.152, 0.085],
      rotation: [0, -0.14, 0],
      name: 'footL',
    });
    parts.footR = footR;
    parts.footL = footL;

    // ---------- 胸口原子徽章 ----------
    const emblem = new THREE.Group();
    emblem.name = 'atom-emblem';
    emblem.position.set(0, 0.83, 0.402);
    modelRoot.add(emblem);
    parts.emblem = emblem;
    emblem.scale.setScalar(0.9);
    addMesh(emblem, smallSphere, mats.glow, {
      scale: [0.038, 0.038, 0.022],
      name: 'atom-nucleus',
    });
    for (let i = 0; i < 3; i += 1) {
      const ring = addMesh(emblem, new THREE.TorusGeometry(0.095, 0.011, 8, 36), mats.glow, {
        rotation: [0, 0, (i * Math.PI) / 3],
        scale: [1, 0.44, 1],
        name: `atom-orbit-${i}`,
      });
      ring.renderOrder = 1;
    }

    // ---------- 头部组（以脖子为轴） ----------
    const HEAD_PIVOT = [0, 1.07, 0.01];
    const headPivot = new THREE.Group();
    headPivot.position.set(HEAD_PIVOT[0], HEAD_PIVOT[1], HEAD_PIVOT[2]);
    headPivot.name = 'head-pivot';
    modelRoot.add(headPivot);
    parts.headPivot = headPivot;

    const headWorld = new THREE.Group();
    headWorld.name = 'head-world';
    headWorld.position.set(0, HEAD_CY - HEAD_PIVOT[1], HEAD_CZ - HEAD_PIVOT[2]);
    headPivot.add(headWorld);
    parts.headWorld = headWorld;

    const head = addMesh(headWorld, headGeometry, mats.clay, { name: 'head' });
    parts.head = head;

    // 耳机头带：贴着头顶后方的蓝色软弧
    const headband = addMesh(
      headWorld,
      paintSolid(new THREE.TorusGeometry(0.7, 0.034, 12, 56, Math.PI), 'headphone'),
      mats.clay,
      {
        position: [0, 0.0, -0.05],
        scale: [1, 0.86, 1],
        name: 'headband',
      },
    );
    parts.headband = headband;

    // 左右耳机罩（可轻颤）
    function makeHeadphone(side) {
      const group = new THREE.Group();
      group.position.set(side * 0.642, -0.02, 0.0);
      group.name = side > 0 ? 'headphoneR' : 'headphoneL';
      headWorld.add(group);

      addMesh(group, cupShellGeo, mats.clay, {
        scale: [0.155, 0.225, 0.195],
        name: 'cup-shell',
      });
      addMesh(group, cupPlateGeo, mats.headphoneLight, {
        position: [side * 0.105, 0, 0.01],
        rotation: [0, 0, Math.PI / 2],
        scale: [1, 1, 0.82],
        name: 'cup-plate',
      });
      addMesh(group, cupRingGeo, mats.glow, {
        position: [side * 0.145, 0, 0.01],
        rotation: [0, Math.PI / 2, 0],
        name: 'cup-glow-ring',
      });
      addMesh(group, smallSphere, mats.glow, {
        position: [side * 0.15, 0, 0.01],
        scale: [0.02, 0.03, 0.03],
        name: 'cup-glow-dot',
      });
      return group;
    }

    const headphoneR = makeHeadphone(1);
    const headphoneL = makeHeadphone(-1);
    parts.headphoneR = headphoneR;
    parts.headphoneL = headphoneL;

    // ---------- 头顶天线 + 发光原子轨道 ----------
    const antennaPivot = new THREE.Group();
    antennaPivot.position.set(0, 0.5, 0.015);
    antennaPivot.name = 'antenna-pivot';
    headWorld.add(antennaPivot);
    parts.antenna = antennaPivot;

    const antennaBaseGeo = paintSolid(new THREE.SphereGeometry(1, 24, 18), 'headphoneLight');
    addMesh(antennaPivot, antennaBaseGeo, mats.clay, {
      position: [0, 0.02, 0],
      scale: [0.075, 0.04, 0.075],
      name: 'antenna-base',
    });
    const stemGeo = paintSolid(new THREE.CapsuleGeometry(0.024, 0.12, 8, 16), 'headphoneLight');
    addMesh(antennaPivot, stemGeo, mats.clay, {
      position: [0, 0.115, 0],
      name: 'antenna-stem',
    });

    const antennaOrb = addMesh(antennaPivot, smallSphere, mats.glow, {
      position: [0, 0.25, 0],
      scale: [0.086, 0.086, 0.086],
      name: 'antenna-orb',
    });
    parts.antennaOrb = antennaOrb;

    const orbitA = new THREE.Group();
    orbitA.name = 'orbitA';
    orbitA.position.set(0, 0.25, 0);
    orbitA.rotation.set(1.12, 0.22, 0.18);
    antennaPivot.add(orbitA);
    addMesh(orbitA, new THREE.TorusGeometry(0.17, 0.012, 8, 48), mats.glow, {
      scale: [1, 1, 0.9],
      name: 'orbit-ringA',
    });
    const electronA = addMesh(orbitA, smallSphere, mats.glow, {
      scale: [0.028, 0.028, 0.028],
      name: 'electronA',
    });
    parts.orbitA = orbitA;
    parts.electronA = electronA;

    const orbitB = new THREE.Group();
    orbitB.name = 'orbitB';
    orbitB.position.set(0, 0.25, 0);
    orbitB.rotation.set(-1.05, -0.5, 0.12);
    antennaPivot.add(orbitB);
    addMesh(orbitB, new THREE.TorusGeometry(0.16, 0.011, 8, 48), mats.glow, {
      scale: [1, 1, 0.9],
      name: 'orbit-ringB',
    });
    const electronB = addMesh(orbitB, smallSphere, mats.glow, {
      scale: [0.025, 0.025, 0.025],
      name: 'electronB',
    });
    parts.orbitB = orbitB;
    parts.electronB = electronB;

    // ---------- 眼睛：白底 + 深蓝大虹膜 + 青色下光 + 两处高光 ----------
    const EYE_BASE = { x: 0.225, y: 0.04, z: 0.498 };

    function makeEye(side) {
      const group = new THREE.Group();
      group.position.set(side * EYE_BASE.x, EYE_BASE.y, EYE_BASE.z);
      group.rotation.set(-0.02, side * 0.22, 0);
      group.name = side > 0 ? 'eyeR' : 'eyeL';
      headWorld.add(group);

      addMesh(group, unitSphere, mats.sclera, {
        scale: [0.108, 0.132, 0.04],
        name: 'sclera',
      });

      const irisGroup = new THREE.Group();
      irisGroup.position.set(0, 0, 0.026);
      irisGroup.name = 'iris-group';
      group.add(irisGroup);

      addMesh(irisGroup, smallSphere, mats.iris, {
        scale: [0.088, 0.112, 0.03],
        name: 'iris',
      });
      addMesh(irisGroup, smallSphere, mats.irisGlow, {
        position: [0, -0.054, 0.022],
        scale: [0.058, 0.038, 0.014],
        name: 'iris-glow',
      });
      addMesh(irisGroup, smallSphere, mats.pupil, {
        position: [-side * 0.003, 0.004, 0.033],
        scale: [0.055, 0.074, 0.018],
        name: 'pupil',
      });
      // 高光统一偏左上，眼神更亮更萌
      addMesh(irisGroup, smallSphere, mats.eyeShine, {
        position: [-0.024, 0.048, 0.045],
        scale: [0.026, 0.03, 0.014],
        name: 'eye-shine-main',
      });
      addMesh(irisGroup, smallSphere, mats.eyeShine, {
        position: [0.026, -0.038, 0.046],
        scale: [0.0105, 0.012, 0.009],
        name: 'eye-shine-small',
      });

      return { group, irisGroup, base: { x: side * EYE_BASE.x, y: EYE_BASE.y, z: EYE_BASE.z } };
    }

    const eyeR = makeEye(1);
    const eyeL = makeEye(-1);
    parts.eyeR = eyeR.group;
    parts.eyeL = eyeL.group;

    // 睡觉闭眼线（向下弯的安睡弧）
    const sleepEyes = new THREE.Group();
    sleepEyes.name = 'sleep-eyes';
    sleepEyes.visible = false;
    headWorld.add(sleepEyes);
    parts.sleepEyes = sleepEyes;
    const closedArcGeo = new THREE.TorusGeometry(0.062, 0.013, 8, 26, Math.PI);
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * EYE_BASE.x, EYE_BASE.y - 0.01, EYE_BASE.z + 0.035);
      holder.rotation.y = side * 0.22;
      sleepEyes.add(holder);
      addMesh(holder, closedArcGeo, mats.mouth, {
        rotation: [0, 0, Math.PI],
        scale: [1, 0.62, 1],
        name: side > 0 ? 'sleep-eye-right' : 'sleep-eye-left',
      });
    }

    // 开心眯眼（向上弯的笑眼）
    const happyEyes = new THREE.Group();
    happyEyes.name = 'happy-eyes';
    happyEyes.visible = false;
    headWorld.add(happyEyes);
    parts.happyEyes = happyEyes;
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * EYE_BASE.x, EYE_BASE.y - 0.005, EYE_BASE.z + 0.045);
      holder.rotation.y = side * 0.22;
      happyEyes.add(holder);
      addMesh(holder, new THREE.TorusGeometry(0.064, 0.016, 8, 26, Math.PI), mats.mouth, {
        scale: [1, 0.72, 1],
        name: side > 0 ? 'happy-eye-right' : 'happy-eye-left',
      });
    }

    // 小核专属单眼 wink 弧（与笑眼同款线条，左右独立，可只闭一只眼）
    function makeWinkEye(side) {
      const holder = new THREE.Group();
      holder.position.set(side * EYE_BASE.x, EYE_BASE.y - 0.005, EYE_BASE.z + 0.048);
      holder.rotation.y = side * 0.22;
      holder.name = side > 0 ? 'wink-eyeR' : 'wink-eyeL';
      holder.visible = false;
      headWorld.add(holder);
      addMesh(holder, new THREE.TorusGeometry(0.064, 0.016, 8, 26, Math.PI), mats.mouth, {
        scale: [1, 0.72, 1],
        name: side > 0 ? 'wink-eye-right' : 'wink-eye-left',
      });
      return holder;
    }
    const winkEyeR = makeWinkEye(1);
    const winkEyeL = makeWinkEye(-1);

    // 小核专属电子眉：两条薄圆角短条，用来补足惊讶 / 疑惑 / 委屈等情绪层次
    const browGeo = new THREE.CapsuleGeometry(0.015, 0.082, 8, 16);
    function makeBrow(side) {
      const holder = new THREE.Group();
      holder.position.set(side * EYE_BASE.x, EYE_BASE.y + 0.205, EYE_BASE.z - 0.012);
      holder.rotation.set(-0.05, side * 0.22, 0);
      holder.name = side > 0 ? 'browR' : 'browL';
      headWorld.add(holder);
      addMesh(holder, browGeo, mats.mouth, {
        rotation: [0, 0, Math.PI / 2],
        name: side > 0 ? 'brow-barR' : 'brow-barL',
      });
      return holder;
    }
    const browR = makeBrow(1);
    const browL = makeBrow(-1);
    parts.browR = browR;
    parts.browL = browL;

    // ---------- 腮红 ----------
    const cheekGeo = new THREE.SphereGeometry(1, 22, 16);
    function makeCheek(side) {
      return addMesh(headWorld, cheekGeo, mats.cheek, {
        position: [side * 0.382, -0.118, 0.428],
        rotation: [0, side * 0.6, 0],
        scale: [0.094, 0.056, 0.022],
        name: side > 0 ? 'cheekR' : 'cheekL',
      });
    }
    const cheekR = makeCheek(1);
    const cheekL = makeCheek(-1);
    parts.cheekR = cheekR;
    parts.cheekL = cheekL;

    // ---------- 嘴巴 ----------
    const mouthGroup = new THREE.Group();
    mouthGroup.name = 'mouth';
    mouthGroup.position.set(0, -0.225, 0.512);
    headWorld.add(mouthGroup);
    parts.mouth = mouthGroup;

    const smileArc = 1.0;
    const smileRadius = 0.112;
    const idleSmile = addMesh(mouthGroup, new THREE.TorusGeometry(smileRadius, 0.014, 8, 28, smileArc), mats.mouth, {
      position: [0, smileRadius + 0.004, 0],
      rotation: [0, 0, -Math.PI / 2 - smileArc / 2],
      name: 'mouth-smile',
    });
    parts.idleSmile = idleSmile;

    const openMouth = new THREE.Group();
    openMouth.name = 'open-mouth';
    openMouth.visible = false;
    mouthGroup.add(openMouth);
    parts.openMouth = openMouth;
    addMesh(openMouth, smallSphere, mats.mouthInside, {
      position: [0, 0.018, 0.004],
      scale: [0.108, 0.08, 0.04],
      name: 'mouth-cavity',
    });
    const tongueMesh = addMesh(openMouth, smallSphere, mats.tongue, {
      position: [0, -0.03, 0.026],
      scale: [0.06, 0.03, 0.022],
      name: 'mouth-tongue',
    });
    parts.tongue = tongueMesh;

    // 小核专属委屈嘴：比微笑弧更小、向上拱起的小弧线
    const poutMouth = addMesh(
      mouthGroup,
      new THREE.TorusGeometry(0.074, 0.013, 8, 24, 1.0),
      mats.mouth,
      {
        position: [0, -0.058, 0.002],
        rotation: [0, 0, Math.PI / 2 - 0.5],
        scale: [0.82, 0.82, 1],
        name: 'mouth-pout',
      },
    );
    poutMouth.visible = false;
    parts.poutMouth = poutMouth;

    // ---------- 手臂（以肩膀为轴） ----------
    const ARM_BASE = { x: 0.405, y: 0.92, z: 0.03 };

    function makeArm(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * ARM_BASE.x, ARM_BASE.y, ARM_BASE.z);
      pivot.name = side > 0 ? 'armPivotR' : 'armPivotL';
      modelRoot.add(pivot);

      addMesh(pivot, armGeo, mats.clay, {
        position: [0, -0.12, 0],
        name: 'arm',
      });
      addMesh(pivot, handGeo, mats.clay, {
        position: [0, -0.315, 0],
        scale: [0.105, 0.1, 0.105],
        name: 'hand',
      });
      return pivot;
    }

    const armR = makeArm(1);
    const armL = makeArm(-1);
    parts.armR = armR;
    parts.armL = armL;

    // ---------- 听歌漂浮音符 ----------
    function makeNote() {
      const group = new THREE.Group();
      addMesh(group, smallSphere, mats.note, {
        rotation: [0, 0, -0.35],
        scale: [0.065, 0.05, 0.03],
        name: 'note-head',
      });
      addMesh(group, new THREE.CapsuleGeometry(0.014, 0.14, 6, 12), mats.note, {
        position: [0.055, 0.095, 0],
        name: 'note-stem',
      });
      addMesh(group, new THREE.CapsuleGeometry(0.016, 0.075, 6, 12), mats.note, {
        position: [0.098, 0.155, 0],
        rotation: [0, 0, -0.95],
        name: 'note-flag',
      });
      return group;
    }

    const noteA = makeNote();
    noteA.name = 'noteA';
    noteA.position.set(0.78, 1.83, 0.2);
    modelRoot.add(noteA);
    parts.noteA = noteA;

    const noteB = makeNote();
    noteB.name = 'noteB';
    noteB.position.set(-0.8, 1.66, 0.15);
    noteB.scale.setScalar(0.82);
    modelRoot.add(noteB);
    parts.noteB = noteB;

    // ---------- 小核专属互动道具：喂橘子 / 泡澡泡泡 ----------
    const treatOrange = new THREE.Group();
    treatOrange.name = 'treat-orange';
    treatOrange.visible = false;
    modelRoot.add(treatOrange);
    parts.treatOrange = treatOrange;
    const orangeMaterial = standard({
      color: 0xffa234,
      roughness: 0.5,
      emissive: 0x7a3600,
      emissiveIntensity: 0.08,
    });
    const orangeLeafMaterial = standard({ color: 0x5fbe62, roughness: 0.58 });
    addMesh(treatOrange, smallSphere, orangeMaterial, {
      scale: [0.09, 0.084, 0.09],
      name: 'treat-orange-fruit',
    });
    addMesh(treatOrange, smallSphere, orangeLeafMaterial, {
      position: [0.022, 0.064, 0],
      rotation: [0, 0, -0.55],
      scale: [0.042, 0.018, 0.026],
      name: 'treat-orange-leaf',
    });

    const bathBubbles = new THREE.Group();
    bathBubbles.name = 'bath-bubbles-3d';
    bathBubbles.visible = false;
    modelRoot.add(bathBubbles);
    parts.bathBubbles = bathBubbles;
    const bubbleMaterial = standard({
      color: 0xe2f8ff,
      roughness: 0.18,
      transparent: true,
      opacity: 0.72,
      emissive: 0x9fe8ff,
      emissiveIntensity: 0.46,
      depthWrite: false,
    });
    const bathBubbleDefs = [
      { angle: 0.2, radius: 0.56, phase: 0.0, size: 0.086, spin: 0.35 },
      { angle: 1.1, radius: 0.46, phase: 0.18, size: 0.064, spin: -0.28 },
      { angle: 2.0, radius: 0.6, phase: 0.36, size: 0.094, spin: 0.22 },
      { angle: 2.9, radius: 0.48, phase: 0.54, size: 0.066, spin: -0.32 },
      { angle: 3.8, radius: 0.58, phase: 0.72, size: 0.08, spin: 0.26 },
      { angle: 4.7, radius: 0.44, phase: 0.9, size: 0.058, spin: -0.24 },
      { angle: 5.4, radius: 0.62, phase: 0.28, size: 0.09, spin: 0.3 },
      { angle: 0.75, radius: 0.66, phase: 0.62, size: 0.07, spin: -0.2 },
      { angle: 3.25, radius: 0.65, phase: 0.08, size: 0.076, spin: 0.22 },
      { angle: 1.55, radius: 0.58, phase: 0.46, size: 0.074, spin: -0.18 },
      { angle: 4.2, radius: 0.6, phase: 0.8, size: 0.068, spin: 0.24 },
    ];
    const bathBubbleMeshes = bathBubbleDefs.map((def, index) => addMesh(bathBubbles, smallSphere, bubbleMaterial, {
      position: [Math.cos(def.angle) * def.radius, 0.2, Math.sin(def.angle) * def.radius * 0.7 + 0.12],
      scale: [def.size, def.size, def.size],
      name: `bath-bubble-${index}`,
    }));

    // 动作叠加与听歌让位的平滑状态（与噜噜一致：动作进入快、结束后缓慢恢复）
    let actionHoldW = 0;
    let lastPoseTime = null;
    let lastModelDebug = null;
    // P1：头 / 耳机 / 天线弹簧延迟跟随，让动作有回弹和二次跟随。
    const follow = {
      headRz: 0, headRzV: 0,
      earR: 0, earRV: 0,
      earL: 0, earLV: 0,
      antennaZ: 0, antennaZV: 0,
    };
    function springStep(value, velocity, target, stiffness, damping, dt) {
      const acc = (target - value) * stiffness - velocity * damping;
      const nextV = velocity + acc * dt;
      return [value + nextV * dt, nextV];
    }

    // ---------- 基准常量 ----------
    const BASE = {
      headY: HEAD_PIVOT[1],
      headZ: HEAD_PIVOT[2],
      armRZ: 0.3,
      modelScale: 0.93,
      shadowOpacity: 0.46,
      shadowScaleX: 1,
      shadowScaleY: 1,
    };

    function resolveEyeOpen(pose, weights) {
      const blink = pose.blink && Number.isFinite(pose.blink.open) ? pose.blink.open : 1;
      return Math.max(0.06, Math.min(blink, 1 - weights.sleep));
    }

    function updatePose(pose) {
      const weights = pose && pose.weights ? pose.weights : { idle: 1, play: 0, sleep: 0 };
      const idleW = weights.idle || 0;
      const playW = weights.play || 0;
      const sleepW = weights.sleep || 0;
      const t = Number.isFinite(pose && pose.time) ? pose.time : 0;
      const reduced = Boolean(pose && pose.reducedMotion);
      const motion = reduced ? 0.45 : 1;
      // 桌面散步步态（阶段一）：移动时叠加交替迈步、摆臂、弹跳前倾与 3/4 朝向；reduced-motion 下关闭步态。
      const roam = pose && pose.roam ? pose.roam : null;
      const roamW = roam && !reduced ? clamp01(Number(roam.blend) || 0) : 0;
      const roamPhase = roam && Number.isFinite(Number(roam.phase)) ? Number(roam.phase) : 0;
      const roamDir = roam && roam.direction === -1 ? -1 : 1;
      const gaitSin = Math.sin(roamPhase);
      const gaitBounce = Math.abs(gaitSin);
      const gaitContact = Math.pow(Math.abs(Math.cos(roamPhase)), 3);
      // 阶段二固定序列小跑：第 4 次移动时步幅、腾空、摆臂和前倾统一放大；reduced-motion 下 roamW 为 0。
      const roamMode = roam && (roam.mode === 'jog' || roam.mode === 'run') ? 'jog' : 'walk';
      const gaitBoost = roamMode === 'jog' ? 1.45 : 1;
      const roamLean = roamMode === 'jog' ? 0.14 : 0.075;

      const happy = pose && pose.happy && pose.happy.active
        ? pose.happy
        : { active: false, t: 0, jump: 0, squash: 0, armsUp: 0, squint: 0 };
      const gaze = pose && pose.gaze
        ? pose.gaze
        : { x: 0, y: 0, strength: 0, yawDeg: 0, pitchDeg: 0 };
      const micro = pose && pose.micro ? pose.micro : null;
      // 小核专属表情/动作：直接消费行为导演输出的曲线，按小核圆头短手比例叠加。
      const action = pose && pose.action && pose.action.active ? pose.action : null;
      const act = action && action.curves ? action.curves : null;
      const actionFace = act && act.face ? act.face : null;
      const expr = act && act.expr ? act.expr : null;
      const exprValue = (key) => {
        const raw = expr ? Number(expr[key]) : 0;
        return Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      };
      const exprBrowRaise = exprValue('browRaise');
      const exprBrowTilt = exprValue('browTilt');
      const exprBrowAsym = exprValue('browAsym');
      const exprWink = exprValue('wink');
      const exprBlush = clamp01(exprValue('blush'));
      const exprPout = clamp01(exprValue('pout'));
      const exprAntenna = exprValue('antenna');
      const exprOrbit = exprValue('orbit');
      const actionName = action ? action.name : '';

      const beat = pose && pose.beat ? pose.beat : { pulse: 0, level: 0, side: 1 };
      const beatSide = beat.side === -1 ? -1 : 1;
      const rawDt = lastPoseTime == null ? 1 / 60 : Math.min(0.12, Math.max(0.001, t - lastPoseTime));
      lastPoseTime = t;
      const holdTarget = action && playW > 0.02 ? 1 : 0;
      const holdRate = holdTarget > actionHoldW ? 14 : 3.2;
      actionHoldW += (holdTarget - actionHoldW) * (1 - Math.exp(-rawDt * holdRate));
      if (actionHoldW < 0.001) actionHoldW = 0;
      else if (actionHoldW > 0.999) actionHoldW = 1;
      const playYield = 1 - 0.65 * actionHoldW;
      const beatPulse = Math.min(1, Math.max(0, Number(beat.pulse) || 0)) * playW * motion * (1 - 0.55 * actionHoldW);
      const beatLevel = Math.min(1, Math.max(0, Number(beat.level) || 0)) * playW * motion * (1 - 0.55 * actionHoldW);
      const happyJump = happy.jump * (reduced ? 0.45 : 1);
      const happySquash = happy.squash * (reduced ? 0.35 : 1);
      const happyArms = happy.armsUp * (reduced ? 0.8 : 1);
      const happyOpen = happy.squint * (reduced ? 0.75 : 1);

      // ---------- 整体 ----------
      const idleBreath = Math.sin((t * Math.PI * 2) / 3.4);
      const sleepBreath = Math.sin((t * Math.PI * 2) / 4.5);
      const dancePhase = (t * Math.PI * 2) / 1.18;
      const playSway = Math.sin(dancePhase);
      const playBob = Math.abs(Math.sin((t * Math.PI * 2) / 0.59));
      const breath = (idleW * idleBreath * 0.018 + sleepW * sleepBreath * 0.012) * (reduced ? 0.45 : 1);

      let rootY = playW * playBob * 0.03 * motion * playYield + sleepW * -0.06 + happyJump * 0.17 + beatPulse * 0.055;
      if (act) rootY += act.root.y;
      rootY += roamW * (gaitBounce * 0.06 * gaitBoost - gaitContact * 0.02 * gaitBoost);
      let rootSwayZ =
        (idleW * 0.015 * Math.sin(t * 1.1) +
          playW * 0.105 * playSway * playYield +
          sleepW * 0.02 * Math.sin(t * 0.7)) *
        motion;
      if (act) rootSwayZ += act.root.rz;
      if (happy.active && motion > 0) {
        rootSwayZ += 0.065 * Math.sin(happy.t * Math.PI * 4) * (1 - happy.t) * motion;
      }
      if (micro && micro.kind === 'wiggle' && motion > 0) {
        rootSwayZ += idleW * 0.05 * micro.amp * Math.sin(micro.t * Math.PI * 4);
      }
      rootSwayZ += beatPulse * 0.05 * beatSide + beatLevel * 0.022 * Math.sin(t * 5.4);
      if (roamW > 0) {
        // 走路时压低听歌 / 待机摇摆，只保留随步点的轻微重心转移。
        rootSwayZ = rootSwayZ * (1 - 0.82 * roamW) + gaitSin * 0.032 * gaitBoost * roamW;
      }

      const gazeYaw = gaze.yawDeg * DEG * (reduced ? 0.85 : 1);
      const gazePitch = gaze.pitchDeg * DEG * (reduced ? 0.85 : 1);
      let rootYaw = gazeYaw * 0.45 + idleW * 0.015 * Math.sin(t * 0.55) * motion;
      if (act) rootYaw += act.root.ry;
      let rootLeanX = act ? act.root.rx : 0;
      if (roamW > 0) {
        // 朝移动方向转成约 54° 的 3/4 侧面，并前倾约 4.3°。
        rootYaw = rootYaw * (1 - roamW) + roamDir * 0.95 * roamW;
        rootLeanX = rootLeanX * (1 - 0.5 * roamW) + roamLean * roamW;
      }

      let scaleY = 1 + breath + playW * 0.012 * Math.cos((t * Math.PI * 2) / 0.59) * motion * playYield;
      let scaleXZ = 1 - breath * 0.4;
      scaleY += happySquash * 0.06;
      scaleXZ -= happySquash * 0.055;
      scaleY -= sleepW * 0.055;
      scaleXZ += sleepW * 0.04;
      if (micro && micro.kind === 'wiggle' && motion > 0) {
        scaleY += idleW * 0.012 * micro.amp;
      }
      scaleY += beatPulse * 0.028;
      scaleXZ -= beatPulse * 0.01;
      if (act) {
        scaleY *= act.root.sy;
        scaleXZ *= act.root.sx;
      }
      if (roamW > 0) {
        // 落地点轻微压扁、腾空时拉长，形成自然的弹跳节奏。
        scaleY *= 1 + roamW * (gaitBounce * 0.016 - gaitContact * 0.03) * gaitBoost;
        scaleXZ *= 1 + roamW * (gaitContact * 0.022 - gaitBounce * 0.007) * gaitBoost;
      }

      modelRoot.position.set(0, rootY, 0);
      modelRoot.rotation.set(rootLeanX, rootYaw, rootSwayZ);
      modelRoot.scale.set(
        scaleXZ * BASE.modelScale,
        scaleY * BASE.modelScale,
        scaleXZ * BASE.modelScale,
      );

      // 影子跟随跳跃与动作抬升
      const actionLift = act ? Math.max(0, act.root.y) * 1.2 : 0;
      const shadowLift = Math.min(1, happyJump + beatPulse * 0.3 + actionLift + roamW * gaitBounce * 0.22 * gaitBoost);
      shadow.position.y = 0.006;
      shadow.scale.set(
        BASE.shadowScaleX * (1 + sleepW * 0.07 - shadowLift * 0.16),
        BASE.shadowScaleY * (1 + sleepW * 0.06 - shadowLift * 0.2),
        1,
      );
      shadowMaterial.opacity = BASE.shadowOpacity * (1 - Math.min(0.55, shadowLift * 0.32));

      // ---------- 身体 / 肚皮 ----------
      body.scale.set(
        1 + sleepW * 0.02,
        1 + breath * 1.35 + playW * 0.012 * playBob * motion * playYield,
        1 + sleepW * 0.03,
      );

      // ---------- 头 ----------
      let headYOffset =
        (idleW * 0.008 * idleBreath + playW * 0.016 * Math.sin(dancePhase * 2) * playYield) * motion -
        sleepW * 0.052 +
        happyJump * 0.01 +
        beatPulse * 0.016;
      let headRx =
        (idleW * 0.024 * Math.sin(t * 1.05 + 0.5) +
          playW * (0.04 + 0.048 * Math.sin(dancePhase * 2)) * playYield) *
          (reduced ? 0 : 1) +
        sleepW * 0.24;
      headRx += gazePitch * 0.75;
      if (happy.active && motion > 0) {
        headRx += -0.06 * happy.jump * motion + 0.03 * Math.sin(happy.t * Math.PI * 4) * (1 - happy.t) * motion;
      }

      let headRy = gazeYaw * 0.85 + idleW * 0.02 * Math.sin(t * 0.65) * motion;
      if (micro && micro.kind === 'look' && motion > 0) {
        headRy += idleW * 0.28 * micro.amp;
      }

      let headRz =
        (idleW * 0.025 * Math.sin(t * 0.8 + 0.4) - playW * 0.055 * playSway * playYield + sleepW * 0.12) * motion;
      if (happy.active && motion > 0) {
        headRz += 0.08 * Math.sin(happy.t * Math.PI * 2) * (1 - happy.t * 0.4) * motion;
      }
      if (micro && micro.kind === 'wiggle' && motion > 0) {
        headRz += idleW * 0.035 * micro.amp * Math.sin(micro.t * Math.PI * 4);
      }
      headRz += beatPulse * 0.036 * beatSide;
      if (act) {
        headYOffset += act.head.y;
        headRx += act.head.rx;
        headRy += act.head.ry;
        headRz += act.head.rz;
      }

      const [headRzSpring, headRzVNext] = springStep(follow.headRz, follow.headRzV, headRz, 195, 16, rawDt);
      follow.headRz = headRzSpring;
      follow.headRzV = headRzVNext;
      headPivot.position.set(0, BASE.headY + headYOffset, BASE.headZ);
      headPivot.rotation.set(headRx, headRy, headRzSpring);

      // ---------- 天线与轨道（情绪灯：开心变亮加速、困倦变暗减速、疑惑歪一下） ----------
      let antennaTargetZ =
        (0.045 * Math.sin(t * 1.6) + playW * 0.075 * playSway * playYield - happyJump * 0.11 + rootSwayZ * 0.5) * motion +
        beatPulse * 0.1 * beatSide +
        exprAntenna * 0.13;
      if (actionName === 'headScratch' && action) {
        antennaTargetZ += 0.14 * Math.sin(action.t * Math.PI * 2);
      } else if (actionName === 'daydream' && action) {
        antennaTargetZ += 0.06 * Math.sin(action.t * Math.PI * 2);
      }
      const [antZ, antZV] = springStep(follow.antennaZ, follow.antennaZV, antennaTargetZ, 120, 9, rawDt);
      follow.antennaZ = antZ;
      follow.antennaZV = antZV;
      antennaPivot.rotation.z = antZ;
      antennaPivot.rotation.x =
        (0.028 * Math.sin(t * 1.3 + 0.5) + playW * 0.035 * Math.sin(dancePhase * 2) * playYield) * motion +
        exprAntenna * 0.05;

      const orbScale = Math.max(
        0.25,
        1 + beatPulse * 0.28 + playW * 0.05 * Math.sin(dancePhase * 2) * playYield + happyJump * 0.16 + exprAntenna * 0.24,
      );
      antennaOrb.scale.set(0.086 * orbScale, 0.086 * orbScale, 0.086 * orbScale);

      const orbitSpeed = (reduced ? 0.55 : 1) * Math.max(0.25, 0.8 + playW * 1.6 + happyOpen * 1.2 + exprOrbit * 0.9 + exprAntenna * 0.25);
      const orbitAngle = t * orbitSpeed;
      electronA.position.set(Math.cos(orbitAngle) * 0.17, Math.sin(orbitAngle) * 0.17, 0);
      electronB.position.set(Math.cos(-orbitAngle * 0.82 + 2.1) * 0.16, Math.sin(-orbitAngle * 0.82 + 2.1) * 0.16, 0);
      const orbitSpread = 1 + exprAntenna * 0.08 + happyOpen * 0.04;
      orbitA.scale.setScalar(Math.max(0.8, orbitSpread));
      orbitB.scale.setScalar(Math.max(0.8, 1 + exprAntenna * 0.05));
      orbitA.rotation.z = 0.18 + exprAntenna * 0.28;
      orbitB.rotation.z = 0.12 - exprAntenna * 0.24;
      const glowLevel = Math.max(0.18, 0.55 + playW * 1.15 + beatPulse * 0.9 + happyOpen * 0.45 + exprAntenna * 0.95);
      glowMaterial.emissiveIntensity = glowLevel;

      // ---------- 耳机微颤（把共享曲线的 ears 映射到耳机罩，代替耳朵） ----------
      let earRZ = playW * 0.025 * playSway * motion * playYield - happyJump * 0.05;
      let earLZ = -playW * 0.025 * playSway * motion * playYield + happyJump * 0.05;
      if (micro && micro.kind === 'ear' && motion > 0) {
        const twitch = 0.2 * micro.amp * (reduced ? 0.5 : 1);
        if (micro.serial % 2 === 0) earRZ -= twitch;
        else earLZ += twitch;
      }
      if (act) {
        earRZ += act.ears.r * 0.82;
        earLZ += act.ears.l * 0.82;
      }
      const [xhER, xhERV] = springStep(follow.earR, follow.earRV, earRZ, 250, 15, rawDt);
      const [xhEL, xhELV] = springStep(follow.earL, follow.earLV, earLZ, 250, 15, rawDt);
      follow.earR = xhER;
      follow.earRV = xhERV;
      follow.earL = xhEL;
      follow.earLV = xhELV;
      headphoneR.rotation.z = xhER;
      headphoneL.rotation.z = xhEL;
      headphoneR.rotation.x = playW * 0.04 * Math.sin(dancePhase * 2) * motion * playYield;
      headphoneL.rotation.x = playW * 0.04 * Math.sin(dancePhase * 2) * motion * playYield;

      // ---------- 表情：电子眉 / 腮红强度 ----------
      const sleepClosed = smoothstep(0.42, 0.75, sleepW);
      const browRaiseAmt = Math.max(-0.5, Math.min(1, exprBrowRaise));
      const browTiltAmt = Math.max(-1, Math.min(1, exprBrowTilt));
      const browAsymAmt = Math.max(-1, Math.min(1, exprBrowAsym));
      for (const [brow, side] of [[browR, 1], [browL, -1]]) {
        brow.visible = sleepClosed < 0.55;
        if (!brow.visible) continue;
        const sideAsym = side > 0 ? browAsymAmt : 0;
        brow.position.set(
          side * EYE_BASE.x,
          EYE_BASE.y + 0.205 + browRaiseAmt * 0.038 + sideAsym * 0.034 - sleepClosed * 0.045,
          EYE_BASE.z - 0.012,
        );
        brow.rotation.x = -0.05 - browRaiseAmt * 0.04;
        brow.rotation.z =
          -side * browTiltAmt * 0.26 +
          sideAsym * 0.24 +
          Math.sin(t * 1.1 + side * 0.8) * 0.014 * motion;
      }

      // ---------- 眼睛 / 闭眼 / 笑眼 / wink ----------
      const actionEyeTarget = actionFace ? Math.max(0.04, Number(actionFace.eyeOpen) || 1) : 1;
      const actionEyesClosed = Boolean(actionFace && actionFace.eyeOpen < 0.3);
      const actionClosedHappy = Boolean(action && action.name === 'bath');
      const eyeOpenBase = resolveEyeOpen(pose, weights);
      const eyeOpen = actionFace
        ? (actionEyesClosed ? 0.12 : Math.min(eyeOpenBase, actionEyeTarget))
        : eyeOpenBase;
      const happyClosedBase = smoothstep(0.42, 0.82, happyOpen);
      const happyClosed = actionClosedHappy ? Math.max(happyClosedBase, 1) : happyClosedBase;
      const winkRight = clamp01(exprWink);
      const winkLeft = clamp01(-exprWink);
      const winkR = winkRight >= 0.5;
      const winkL = winkLeft >= 0.5;
      const eyeShiftX = gaze.x * gaze.strength * motion * 0.014;
      const eyeShiftY = -gaze.y * gaze.strength * motion * 0.01;
      const actionLookX = actionFace ? Number(actionFace.lookX) || 0 : 0;
      const actionLookY = actionFace ? Number(actionFace.lookY) || 0 : 0;
      const eyeShiftActionX = actionLookX * 0.013 * motion;
      const eyeShiftActionY = -actionLookY * 0.01 * motion;
      const irisShiftX = gaze.x * gaze.strength * motion * 0.012 + actionLookX * 0.016 * motion;
      const irisShiftY = -gaze.y * gaze.strength * motion * 0.008 - actionLookY * 0.012 * motion;
      const eyeWiden = 1 + 0.05 * Math.max(0, exprBrowRaise);

      for (const eye of [eyeR, eyeL]) {
        const side = eye.base.x > 0 ? 1 : -1;
        const winkOn = side > 0 ? winkR : winkL;
        const eyeNormalVisible = eyeOpen > 0.12 && sleepClosed < 0.5 && happyClosed < 0.5 && !actionEyesClosed && !winkOn;
        eye.group.position.set(eye.base.x + eyeShiftX + eyeShiftActionX, eye.base.y + eyeShiftY + eyeShiftActionY, eye.base.z);
        eye.group.scale.set(eyeWiden, Math.max(0.08, eyeOpen * eyeWiden), 1);
        eye.group.visible = eyeNormalVisible;
        eye.irisGroup.position.set(irisShiftX, irisShiftY, 0.026);
      }
      sleepEyes.visible = !winkR && !winkL && (sleepClosed >= 0.5 || (actionEyesClosed && !actionClosedHappy));
      if (sleepEyes.visible) {
        const alpha = sleepClosed >= 0.5
          ? Math.max(0.08, Math.min(1, (sleepW - 0.42) / 0.35))
          : 0.96;
        sleepEyes.scale.set(1, alpha, 1);
      }
      happyEyes.visible = !winkR && !winkL && sleepClosed < 0.5 && happyClosed >= 0.5;
      if (happyEyes.visible) {
        happyEyes.scale.set(1, happyClosed, 1);
      }
      winkEyeR.visible = winkR && sleepClosed < 0.5 && happyClosed < 0.5;
      if (winkEyeR.visible) winkEyeR.scale.set(1, Math.max(0.25, winkRight), 1);
      winkEyeL.visible = winkL && sleepClosed < 0.5 && happyClosed < 0.5;
      if (winkEyeL.visible) winkEyeL.scale.set(1, Math.max(0.25, winkLeft), 1);

      // ---------- 腮红 ----------
      const cheekScale = 1 + happyOpen * 0.24 + playW * 0.08 + exprBlush * 0.34;
      cheekR.scale.set(0.094 * cheekScale, 0.056 * cheekScale, 0.022);
      cheekL.scale.set(0.094 * cheekScale, 0.056 * cheekScale, 0.022);
      cheekMaterial.emissiveIntensity = 0.1 + exprBlush * 0.35 + happyOpen * 0.1;
      cheekMaterial.opacity = Math.min(1, 0.92 + exprBlush * 0.08);

      // ---------- 嘴巴：微笑 / 张嘴圆嘴 / 委屈嘴 ----------
      const actionSmile = actionFace ? Number(actionFace.smile) || 1 : 1;
      const actionMouthOpen = actionFace ? clamp01(actionFace.mouthOpen) : 0;
      const actionMouthRound = actionFace ? clamp01(actionFace.mouthRound) : 0;
      const happyMouth = smoothstep(0.1, 0.8, happyOpen);
      // 泡澡时保持微笑弧（openMouth 的 0.12 微张只给噜噜用，小核显示闭眼笑 + 微笑最甜）。
      const mouthOpenAmt = clamp01(Math.max(happyMouth, actionName === 'bath' ? 0 : actionMouthOpen));
      const poutAmt = mouthOpenAmt < 0.2 ? clamp01(exprPout) : 0;
      const smileVisible = poutAmt < 0.35 && mouthOpenAmt < 0.12;
      idleSmile.visible = smileVisible;
      if (idleSmile.visible) {
        idleSmile.scale.set(
          (1 + mouthOpenAmt * 0.18) * (0.8 + 0.2 * actionSmile),
          Math.max(0.45, (1 - 0.25 * sleepW - 0.18 * mouthOpenAmt) * (0.78 + 0.22 * actionSmile)),
          1,
        );
      }
      poutMouth.visible = poutAmt >= 0.35;
      if (poutMouth.visible) {
        const quiver = 1 + 0.04 * Math.sin(t * 9) * poutAmt * motion;
        poutMouth.scale.set((0.82 + 0.18 * poutAmt) * quiver, 0.78 + 0.22 * poutAmt, 1);
      }
      openMouth.visible = poutAmt < 0.35 && mouthOpenAmt >= 0.12;
      if (openMouth.visible) {
        const openScaleX = Math.max(0.36, 1 + 0.08 * happyMouth - 0.34 * actionMouthRound);
        const openScaleY = Math.max(0.06, mouthOpenAmt * (1 + 0.12 * actionMouthRound));
        openMouth.scale.set(openScaleX, openScaleY, 1);
        openMouth.position.y = 0.018 * mouthOpenAmt;
        openMouth.position.z = 0.008 * mouthOpenAmt;
        tongueMesh.visible = actionMouthRound < 0.88;
      } else {
        tongueMesh.visible = true;
      }

      // ---------- 手臂 ----------
      const restRx = 0.05 + breath * 0.4;
      const restRzR = BASE.armRZ;
      const restRzL = -BASE.armRZ;
      const playRx = -0.28;
      const playRzR = 1.72;
      const playRzL = -1.72;
      const sleepRx = -0.12;
      const sleepRzR = 0.17;
      const sleepRzL = -0.17;

      // 听歌时做动作：手臂基准从“扶耳机摇摆”切回自然站姿，动作结束再平滑恢复。
      const playArmW = playW * (1 - actionHoldW);
      const restArmW = Math.max(0, 1 - playArmW - sleepW);
      const armBaseRx = restRx * restArmW + playRx * playArmW + sleepRx * sleepW;
      let armRxR = armBaseRx;
      let armRxL = armBaseRx;
      let armRzR = restRzR * restArmW + playRzR * playArmW + sleepRzR * sleepW;
      let armRzL = restRzL * restArmW + playRzL * playArmW + sleepRzL * sleepW;

      armRxR += restArmW * 0.025 * Math.sin(t * 1.1) * motion;
      armRxL += restArmW * 0.025 * Math.sin(t * 1.1) * motion;
      armRzR += restArmW * 0.03 * Math.sin(t * 1.2) * motion;
      armRzL -= restArmW * 0.03 * Math.sin(t * 1.2) * motion;
      armRxR += playArmW * 0.05 * Math.sin(dancePhase * 2) * motion;
      armRxL += playArmW * 0.05 * Math.sin(dancePhase * 2) * motion;
      armRzR += playArmW * 0.1 * playSway * motion;
      armRzL -= playArmW * 0.1 * playSway * motion;
      armRzR += beatPulse * 0.16 * Math.max(0, beatSide);
      armRzL -= beatPulse * 0.16 * Math.max(0, -beatSide);
      armRxR -= beatPulse * 0.1;
      armRxL -= beatPulse * 0.1;

      if (happyArms > 0) {
        const upRx = -0.25;
        const upRzR = 2.15;
        const upRzL = -2.15;
        armRxR += (upRx - armRxR) * happyArms;
        armRxL += (upRx - armRxL) * happyArms;
        armRzR += (upRzR - armRzR) * happyArms;
        armRzL += (upRzL - armRzL) * happyArms;
        const wave = 0.1 * Math.sin(happy.t * Math.PI * 4) * happyArms * motion;
        armRzR += wave;
        armRzL += wave;
      }
      if (act) {
        if (actionName === 'headScratch') {
          // 小核头大、手臂短：按小核肩轴把“挠头”重映射为抬手贴近耳机上侧，避免手臂只朝外平举。
          const scratchEnv = clamp01(Math.max(0, Number(act.arms.rzR) || 0) / 1.18);
          const scratchWig = Math.sin((action ? action.t : 0) * Math.PI * 8) * scratchEnv;
          armRxR += 0.8 * scratchEnv + 0.05 * scratchWig;
          armRzR += 2.3 * scratchEnv + 0.07 * scratchWig;
          armRxL += act.arms.rxL * 0.55;
          armRzL += act.arms.rzL * 0.55;
        } else {
          armRxR += act.arms.rxR;
          armRxL += act.arms.rxL;
          armRzR += act.arms.rzR;
          armRzL += act.arms.rzL;
        }
      }
      if (roamW > 0) {
        // 右腿向前（gaitSin > 0）时右臂向后摆、左臂向前摆，双臂微微外展保持平衡。
        const swing = gaitSin * 0.4 * gaitBoost * roamW;
        armRxR += swing;
        armRxL -= swing;
        armRzR += 0.06 * gaitBoost * roamW;
        armRzL -= 0.06 * gaitBoost * roamW;
      }
      armR.rotation.set(armRxR, 0, armRzR);
      armL.rotation.set(armRxL, 0, armRzL);

      // ---------- 小核道具：喂橘子 / 泡澡泡泡 ----------
      const actionT = action ? clamp01(action.t) : 0;
      const orangeEnv = actionName === 'eat' && action ? Math.sin(Math.PI * actionT) : 0;
      treatOrange.visible = orangeEnv > 0.04;
      if (treatOrange.visible) {
        const lift = 0.5 + 0.5 * Math.sin(Math.PI * actionT);
        const chew = Math.sin(actionT * Math.PI * 8) * 0.012;
        treatOrange.position.set(0, 1.16 + 0.075 * lift + chew, 0.64 + 0.035 * lift);
        treatOrange.rotation.set(0.12 * Math.sin(actionT * Math.PI * 4), actionT * Math.PI * 2, 0.16 * Math.sin(actionT * Math.PI * 8));
        const orangeScale = Math.max(0.001, 0.86 + 0.14 * lift);
        treatOrange.scale.setScalar(orangeScale);
      }

      const bathActive = Boolean(action && actionName === 'bath');
      bathBubbles.visible = bathActive;
      if (bathActive) {
        const bathEnv = Math.sin(Math.PI * actionT);
        for (let i = 0; i < bathBubbleMeshes.length; i += 1) {
          const def = bathBubbleDefs[i];
          const prog = ((actionT * 1.25 + def.phase) % 1 + 1) % 1;
          const angle = def.angle + actionT * def.spin * 2;
          const radius = def.radius * (1 - 0.28 * prog);
          const fade = Math.sin(Math.PI * prog);
          const bubbleScale = Math.max(0.0001, def.size * (0.55 + 0.45 * fade) * Math.max(0.15, bathEnv));
          bathBubbleMeshes[i].position.set(
            Math.cos(angle) * radius,
            0.08 + prog * 1.42,
            Math.sin(angle) * radius * 0.68 + 0.22,
          );
          bathBubbleMeshes[i].scale.setScalar(bubbleScale);
        }
      }

      // ---------- 腿脚步态（静止时保持建模基准位置） ----------
      const gaitStride = 0.09 * gaitBoost * gaitSin * roamW;
      const gaitLiftR = 0.052 * gaitBoost * Math.max(0, gaitSin) * roamW;
      const gaitLiftL = 0.052 * gaitBoost * Math.max(0, -gaitSin) * roamW;
      legR.position.set(0.235, 0.33, 0.02 + gaitStride * 0.55);
      legL.position.set(-0.235, 0.33, 0.02 - gaitStride * 0.55);
      footR.position.set(0.238, 0.152 + gaitLiftR, 0.085 + gaitStride);
      footL.position.set(-0.238, 0.152 + gaitLiftL, 0.085 - gaitStride);

      lastModelDebug = {
        action: action ? actionName : null,
        actionHold: Number(actionHoldW.toFixed(3)),
        actionEyeOpen: actionFace ? Number(actionEyeTarget.toFixed(3)) : 1,
        actionEyesClosed,
        happyEyes: happyEyes.visible,
        sleepEyes: sleepEyes.visible,
        wink: winkR ? 'right' : winkL ? 'left' : '',
        brow: {
          visible: browR.visible,
          raise: Number(browRaiseAmt.toFixed(3)),
          tilt: Number(browTiltAmt.toFixed(3)),
          asym: Number(browAsymAmt.toFixed(3)),
        },
        pout: poutMouth.visible,
        blush: Number(exprBlush.toFixed(3)),
        antenna: Number(exprAntenna.toFixed(3)),
        orbit: Number(exprOrbit.toFixed(3)),
        orange: treatOrange.visible,
        bubbles: bathBubbles.visible,
        roamBlend: Number(roamW.toFixed(3)),
        roamMode,
        gait: Number(gaitSin.toFixed(3)),
      };

      // ---------- 漂浮音符（只听歌时出现） ----------
      const notesVisible = playW > 0.04 && happyArms < 0.55;
      noteA.visible = notesVisible;
      noteB.visible = notesVisible;
      if (notesVisible) {
        const noteFade = playW * (1 - happyArms * 0.9);
        noteMaterial.opacity = Math.min(0.95, noteFade);
        noteA.position.set(
          0.78 + 0.035 * Math.sin(dancePhase + 0.3) * motion,
          1.83 + 0.045 * Math.sin(dancePhase * 2 + 0.4) * motion + beatPulse * 0.03,
          0.2,
        );
        noteA.rotation.set(0, 0, (0.12 * Math.sin(dancePhase) + beatPulse * 0.16 * beatSide) * motion);
        const sA = (0.9 + beatPulse * 0.14) * Math.max(0.15, noteFade);
        noteA.scale.setScalar(sA);

        noteB.position.set(
          -0.8 - 0.03 * Math.sin(dancePhase + 1.1) * motion,
          1.66 + 0.04 * Math.sin(dancePhase * 2 + 2.0) * motion + beatPulse * 0.02,
          0.15,
        );
        noteB.rotation.set(0, 0, (-0.1 * Math.sin(dancePhase) - beatPulse * 0.12 * beatSide) * motion);
        const sB = (0.76 + beatPulse * 0.12) * Math.max(0.15, noteFade);
        noteB.scale.setScalar(sB);
      }
    }

    return {
      root: stageRoot,
      model: modelRoot,
      parts,
      updatePose,
      getDebug: () => lastModelDebug || {
        action: null,
        actionHold: 0,
        brow: { visible: false, raise: 0, tilt: 0, asym: 0 },
        pout: false,
        orange: false,
        bubbles: false,
      },
      meta: {
        height: 2.24,
        palette: PALETTE,
      },
    };
  }

  root.Pet3DXiaohe = { createModel };
})(typeof window !== 'undefined' ? window : globalThis);