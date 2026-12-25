'use strict';

// 桌面宠物 · 悬浮播放控制条：常量、配置归一化与纯布局计算。
// 布局只做坐标计算，不依赖 Electron，方便单元测试与真机共用同一套规则。
// 0.9.3 升级为迷你播放器：歌名 / 歌手 / 氛围标签 / 收藏 / 进度跳转 + 原有四个播放按钮。
// 0.9.4 新增迷你播放器外观样式：暗色玻璃 / 轻透玻璃 / 透明。

const WIDTH = 300;
const HEIGHT = 78;
const GAP = 4;
const EDGE_PAD = 4;
const PANEL_GAP = 4;
const PANEL_MAX_HEIGHT = 280;

const MODES = Object.freeze(['auto', 'hover', 'always']);
const POSITIONS = Object.freeze(['auto', 'left', 'right', 'bottom']);
const STYLES = Object.freeze(['glass', 'light', 'transparent']);
const MODE_DEFAULT = 'auto';
const POSITION_DEFAULT = 'auto';
const STYLE_DEFAULT = 'glass';

function normalizeMode(value) {
  return MODES.includes(value) ? value : MODE_DEFAULT;
}

function normalizePosition(value) {
  return POSITIONS.includes(value) ? value : POSITION_DEFAULT;
}

function normalizeStyle(value) {
  return STYLES.includes(value) ? value : STYLE_DEFAULT;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function rectsOverlap(a, b, padding = 0) {
  if (!a || !b) return false;
  return (
    a.x < b.x + b.width + padding &&
    a.x + a.width + padding > b.x &&
    a.y < b.y + b.height + padding &&
    a.y + a.height + padding > b.y
  );
}

// 计算控制条位置。preference: auto / left / right / bottom。
// auto：桌宠下方放得下就放正下方；贴屏幕底边时优先换到空间更充足的一侧（与桌宠下半身齐平），
//       两侧都放不下再贴屏幕底部，允许轻叠桌宠脚边透明区域，但不会遮住脸。
function positionPlaybackControls(options = {}) {
  const petBounds = options.petBounds || { x: 0, y: 0, width: 140, height: 140 };
  const area = options.area || { x: 0, y: 0, width: 1280, height: 720 };
  const bubbleBounds = options.bubbleBounds || null;
  const width = Number(options.width) || WIDTH;
  const height = Number(options.height) || HEIGHT;
  const gap = Number.isFinite(Number(options.gap)) ? Number(options.gap) : GAP;
  const preference = normalizePosition(options.preference);

  const minX = area.x + EDGE_PAD;
  const maxX = area.x + area.width - EDGE_PAD - width;
  const minY = area.y + EDGE_PAD;
  const maxY = area.y + area.height - EDGE_PAD - height;

  const leftX = petBounds.x - gap - width;
  const rightX = petBounds.x + petBounds.width + gap;
  const sideY = Math.round(petBounds.y + petBounds.height * 0.78 - height / 2);
  const bottomY = petBounds.y + petBounds.height + gap;
  const centeredX = Math.round(petBounds.x + petBounds.width / 2 - width / 2);

  const fitsLeft = leftX >= minX;
  const fitsRight = rightX <= maxX;
  const fitsBottom = bottomY <= maxY;

  let choice = preference;
  if (choice === 'auto') {
    if (fitsBottom) {
      choice = 'bottom';
    } else if (fitsLeft || fitsRight) {
      if (fitsLeft && fitsRight) {
        // 两侧都放得下时放在离屏幕中心更远的一侧，尽量不挡桌面内容。
        const petCenter = petBounds.x + petBounds.width / 2;
        choice = petCenter > area.x + area.width / 2 ? 'left' : 'right';
      } else {
        choice = fitsLeft ? 'left' : 'right';
      }
    } else {
      choice = 'bottom';
    }
  }

  let side = choice;
  let x = centeredX;
  let y = bottomY;
  if (choice === 'left') {
    x = leftX;
    y = sideY;
  } else if (choice === 'right') {
    x = rightX;
    y = sideY;
  }

  x = Math.round(clamp(x, minX, Math.max(minX, maxX)));
  y = Math.round(clamp(y, minY, Math.max(minY, maxY)));

  // 避开正在显示的歌词浮窗：优先挪到气泡下方，其次换到对面一侧，最后挪到上方。
  if (bubbleBounds && rectsOverlap({ x, y, width, height }, bubbleBounds, 2)) {
    const candidates = [
      { x, y: bubbleBounds.y + bubbleBounds.height + gap, side: 'bottom' },
      {
        x: side === 'left' ? rightX : leftX,
        y: sideY,
        side: side === 'left' ? 'right' : 'left',
      },
      { x, y: bubbleBounds.y - gap - height, side: 'top' },
    ];
    for (const candidate of candidates) {
      const cx = Math.round(clamp(candidate.x, minX, Math.max(minX, maxX)));
      const cy = Math.round(clamp(candidate.y, minY, Math.max(minY, maxY)));
      if (!rectsOverlap({ x: cx, y: cy, width, height }, bubbleBounds, 2)) {
        x = cx;
        y = cy;
        side = candidate.side;
        break;
      }
    }
  }

  return { x, y, width, height, side };
}

// 歌单面板打开时临时扩展迷你播放器透明窗口：
// 保持控制条本体仍在原来的屏幕坐标，面板优先向空间更大的一侧（上/下）展开，并限制在显示器工作区内。
function expandPlaybackControlsLayout(base, options = {}) {
  const pill = base && typeof base === 'object' ? base : { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  const pillWidth = Number(pill.width) || WIDTH;
  const pillHeight = Number(pill.height) || HEIGHT;
  const area = options.area || { x: 0, y: 0, width: 1280, height: 720 };
  const desired = clamp(Number(options.panelHeight) || PANEL_MAX_HEIGHT, 96, PANEL_MAX_HEIGHT);
  const minY = area.y + EDGE_PAD;
  const bottomLimit = area.y + area.height - EDGE_PAD;
  const spaceAbove = Math.max(0, pill.y - minY);
  const spaceBelow = Math.max(0, bottomLimit - (pill.y + pillHeight));
  const placement = spaceAbove >= spaceBelow ? 'up' : 'down';
  const available = placement === 'up' ? spaceAbove : spaceBelow;
  const panelHeight = Math.round(Math.min(desired, Math.max(96, available - PANEL_GAP)));
  const totalHeight = Math.round(pillHeight + PANEL_GAP + panelHeight);
  const idealY = placement === 'up' ? pill.y - PANEL_GAP - panelHeight : pill.y;
  const maxY = Math.max(minY, bottomLimit - totalHeight);
  const y = Math.round(clamp(idealY, minY, maxY));
  return {
    x: Math.round(Number(pill.x) || 0),
    y,
    width: pillWidth,
    height: totalHeight,
    panelHeight,
    placement,
  };
}

module.exports = {
  WIDTH,
  HEIGHT,
  GAP,
  EDGE_PAD,
  PANEL_GAP,
  PANEL_MAX_HEIGHT,
  MODES,
  POSITIONS,
  STYLES,
  MODE_DEFAULT,
  POSITION_DEFAULT,
  STYLE_DEFAULT,
  normalizeMode,
  normalizePosition,
  normalizeStyle,
  rectsOverlap,
  positionPlaybackControls,
  expandPlaybackControlsLayout,
};