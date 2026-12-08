// Broadcast Canvas 2D renderer for Pitchcraft: Floodlight Cup (1280x720 logical space).
// Pure standalone module: reads world state with local contract fallbacks, zero external URLs.

const CANVAS_W = 1280;
const CANVAS_H = 720;

const DEFAULT_PITCH = { x: 110, y: 92, width: 1060, height: 556, cx: 640, cy: 370, left: 110, right: 1170, top: 92, bottom: 648 };
const DEFAULT_GOAL = { width: 42, height: 156, top: 292, bottom: 448, crossZ: 34 };
const DEFAULT_TEAMS = [
  { id: 0, name: 'SOLARIS FC', short: 'SOL', jersey: '#f59e0b', trim: '#fef3c7', shorts: '#1e293b', gk: '#10b981', score: 0 },
  { id: 1, name: 'VESPERA UTD', short: 'VES', jersey: '#38bdf8', trim: '#e0f2fe', shorts: '#0f172a', gk: '#f43f5e', score: 0 },
];

const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const SKIN_TONES = ['#f1c29b', '#e0a97d', '#c68652', '#8d5524', '#f5cfa8'];

let cachedBackdrop = null;
let cachedKey = '';
let cachedCrowd = null;
let cachedCrowdKey = '';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const fontStr = (w, sz, fam = UI_FONT) => `${w} ${sz}px ${fam}`;

function drawText(ctx, str, x, y, w, sz, color, align = 'center', fam = UI_FONT, base = 'middle') {
  ctx.font = fontStr(w, sz, fam);
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, fill) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundRect(ctx, x, y, w, h, r, stroke, lw = 1) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function resolvePitch(world) {
  const p = world?.pitch || {};
  const x = Number.isFinite(p.x) ? p.x : Number.isFinite(p.left) ? p.left : DEFAULT_PITCH.x;
  const y = Number.isFinite(p.y) ? p.y : Number.isFinite(p.top) ? p.top : DEFAULT_PITCH.y;
  const width = Number.isFinite(p.width) ? p.width : Number.isFinite(p.right) ? p.right - x : DEFAULT_PITCH.width;
  const height = Number.isFinite(p.height) ? p.height : Number.isFinite(p.bottom) ? p.bottom - y : DEFAULT_PITCH.height;
  return {
    x, y, width, height, left: x, right: x + width, top: y, bottom: y + height,
    cx: Number.isFinite(p.cx) ? p.cx : x + width * 0.5,
    cy: Number.isFinite(p.cy) ? p.cy : y + height * 0.5,
  };
}

function resolveGoal(world, pitch) {
  const g = world?.goal || {};
  const width = Number.isFinite(g.width) ? g.width : DEFAULT_GOAL.width;
  const height = Number.isFinite(g.height) ? g.height : DEFAULT_GOAL.height;
  const top = Number.isFinite(g.top) ? g.top : pitch.cy - height * 0.5;
  return { width, height, top, bottom: Number.isFinite(g.bottom) ? g.bottom : top + height, crossZ: Number.isFinite(g.crossZ) ? g.crossZ : DEFAULT_GOAL.crossZ };
}

function resolveTeams(world) {
  const raw = Array.isArray(world?.teams) ? world.teams : [];
  const scores = Array.isArray(world?.score) ? world.score : Array.isArray(world?.scores) ? world.scores : null;
  return [0, 1].map((idx) => {
    const def = DEFAULT_TEAMS[idx];
    const src = raw[idx] || {};
    const fb = idx === 0 ? world?.homeScore : world?.awayScore;
    const score = Number.isFinite(src.score) ? src.score : Number.isFinite(scores?.[idx]) ? scores[idx] : Number.isFinite(fb) ? fb : 0;
    return {
      id: idx,
      name: String(src.name ?? def.name),
      short: String(src.short ?? src.code ?? src.abbr ?? def.short),
      jersey: src.jersey ?? src.primary ?? src.color ?? def.jersey,
      trim: src.trim ?? src.jerseyAlt ?? src.secondary ?? def.trim,
      shorts: src.shorts ?? def.shorts,
      gk: src.gk ?? src.gkJersey ?? src.gkColor ?? def.gk,
      score,
    };
  });
}

function normalizePhase(world) {
  const raw = String(world?.phase ?? world?.screen ?? world?.state ?? 'playing').toLowerCase();
  if (raw === 'play' || raw === 'active' || raw === 'live') return 'playing';
  if (raw === 'over' || raw === 'end' || raw === 'finished' || raw === 'match_end') return 'fulltime';
  return raw === 'pause' ? 'paused' : raw;
}

function getWorldTime(world) {
  if (Number.isFinite(world?.time)) return world.time;
  if (Number.isFinite(world?.elapsed)) return world.elapsed;
  if (Number.isFinite(world?.tick)) return world.tick / 60;
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
}

function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Return interactive button rectangles in 1280x720 canvas coordinates for hit testing. */
export function getButtonRects(world = {}) {
  const phase = normalizePhase(world);
  const rect = (x, y, w, h, label, active) => ({ x, y, w, h, width: w, height: h, label, active });
  const mute = rect(860, 17, 68, 36, 'Sound', true);
  const kickoff = rect(460, 518, 360, 54, 'Kick Off', phase === 'title');
  const rematch = rect(460, 542, 360, 52, 'Play Again', phase === 'fulltime');
  return {
    mute, sound: mute,
    kickoff, play: kickoff,
    rematch, playAgain: rematch,
    resume: rect(446, 378, 184, 48, 'Resume', phase === 'paused'),
    restart: rect(650, 378, 184, 48, 'Restart', phase === 'paused'),
  };
}

function seededVal(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildCrowd(goal, teams) {
  const seats = [];
  const homePal = [teams[0].jersey, teams[0].trim, '#fb923c', '#334155', '#475569'];
  const awayPal = [teams[1].jersey, teams[1].trim, '#0ea5e9', '#334155', '#475569'];
  let idx = 1;
  const addSeat = (x, y, bias) => {
    const r1 = seededVal(idx * 3.1);
    const r2 = seededVal(idx * 7.7);
    const r3 = seededVal(idx * 13.3);
    idx += 1;
    const home = r1 < bias;
    const pal = home ? homePal : awayPal;
    seats.push({ x, y, color: pal[Math.floor(r2 * pal.length)], phase: r3 * Math.PI * 2, scale: 0.85 + r2 * 0.35, hasFlag: r1 > 0.91 || r1 < 0.08, teamTint: home ? teams[0].jersey : teams[1].jersey });
  };

  [14, 30, 46, 61].forEach((y, r) => {
    for (let x = 96; x <= 1184; x += 17) {
      if ((r <= 2 && x > 300 && x < 980) || Math.abs(x - 640) % 180 < 12) continue;
      addSeat(x + (r % 2) * 8, y, x < 640 ? 0.78 : 0.22);
    }
  });
  [674, 689, 704].forEach((y, r) => {
    for (let x = 96; x <= 1184; x += 17) {
      if ((r >= 1 && x > 260 && x < 1020) || Math.abs(x - 640) % 180 < 12) continue;
      addSeat(x + (r % 2) * 8, y, x < 640 ? 0.76 : 0.24);
    }
  });
  [14, 30, 46].forEach((x, c) => {
    for (let y = 78; y <= 654; y += 16) {
      if (y > goal.top - 18 && y < goal.bottom + 18 && x > 42) continue;
      addSeat(x, y + (c % 2) * 7, 0.88);
    }
  });
  [1234, 1250, 1266].forEach((x, c) => {
    for (let y = 78; y <= 654; y += 16) {
      if (y > goal.top - 18 && y < goal.bottom + 18 && x < 1238) continue;
      addSeat(x, y + (c % 2) * 7, 0.12);
    }
  });
  return seats;
}

function drawStaticStadiumAndPitch(ctx, pitch, goal, teams) {
  const bg = ctx.createRadialGradient(pitch.cx, pitch.cy, 120, pitch.cx, pitch.cy, 820);
  bg.addColorStop(0, '#0f1b2e');
  bg.addColorStop(0.65, '#091120');
  bg.addColorStop(1, '#040811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Tiered stands & risers.
  ctx.fillStyle = '#0d1626';
  ctx.fillRect(0, 0, CANVAS_W, 74);
  ctx.fillRect(0, 666, CANVAS_W, 54);
  ctx.fillRect(0, 70, 62, 600);
  ctx.fillRect(1218, 70, 62, 600);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.lineWidth = 1;
  [20, 36, 52, 676, 692, 708].forEach((y) => line(ctx, 62, y, 1218, y));
  [18, 34, 50, 1230, 1246, 1262].forEach((x) => line(ctx, x, 70, x, 670));

  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let x = 100; x <= 1180; x += 180) {
    ctx.fillRect(x - 5, 4, 10, 68);
    ctx.fillRect(x - 5, 668, 10, 48);
  }

  // Turf run-off apron & mowed grass bands.
  fillRoundRect(ctx, pitch.left - 28, pitch.top - 14, pitch.width + 56, pitch.height + 28, 12, '#124023');
  strokeRoundRect(ctx, pitch.left - 28, pitch.top - 14, pitch.width + 56, pitch.height + 28, 12, 'rgba(15, 23, 42, 0.7)', 2);

  const bands = 14;
  const bandW = pitch.width / bands;
  for (let i = 0; i < bands; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#1a5c32' : '#1f6a3a';
    ctx.fillRect(pitch.left + i * bandW, pitch.top, bandW + 0.5, pitch.height);
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  const rowH = pitch.height / 10;
  for (let r = 0; r < 10; r += 2) ctx.fillRect(pitch.left, pitch.top + r * rowH, pitch.width, rowH);

  const sheen = ctx.createRadialGradient(pitch.cx, pitch.cy, 40, pitch.cx, pitch.cy, 640);
  sheen.addColorStop(0, 'rgba(134, 239, 172, 0.08)');
  sheen.addColorStop(0.55, 'rgba(34, 197, 94, 0.02)');
  sheen.addColorStop(1, 'rgba(2, 6, 12, 0.20)');
  ctx.fillStyle = sheen;
  ctx.fillRect(pitch.left - 8, pitch.top - 8, pitch.width + 16, pitch.height + 16);

  // Subtle center watermark.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 48, 0, Math.PI * 2);
  ctx.stroke();
  line(ctx, pitch.cx - 32, pitch.cy, pitch.cx + 32, pitch.cy);

  // Chalk pitch markings.
  ctx.strokeStyle = 'rgba(244, 250, 246, 0.88)';
  ctx.fillStyle = 'rgba(244, 250, 246, 0.88)';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(pitch.left, pitch.top, pitch.width, pitch.height);
  line(ctx, pitch.cx, pitch.top, pitch.cx, pitch.bottom);
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 4, 0, Math.PI * 2);
  ctx.fill();

  const boxW = 158;
  const boxH = 316;
  const sixW = 54;
  const sixH = 188;
  const spotDist = 110;
  const arcR = 74;
  const arcSpan = Math.acos((boxW - spotDist) / arcR);

  // Left & Right penalty boxes, 6-yard boxes, spots, arcs.
  [
    { edge: pitch.left, dir: 1, a0: -arcSpan, a1: arcSpan },
    { edge: pitch.right, dir: -1, a0: Math.PI - arcSpan, a1: Math.PI + arcSpan },
  ].forEach(({ edge, dir, a0, a1 }) => {
    const bx = dir > 0 ? edge : edge - boxW;
    const sx = dir > 0 ? edge : edge - sixW;
    ctx.strokeRect(bx, pitch.cy - boxH * 0.5, boxW, boxH);
    ctx.strokeRect(sx, pitch.cy - sixH * 0.5, sixW, sixH);
    ctx.beginPath();
    ctx.arc(edge + dir * spotDist, pitch.cy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(edge + dir * spotDist, pitch.cy, arcR, a0, a1);
    ctx.stroke();
  });

  // Corner quarter-arcs & flag poles.
  [
    [pitch.left, pitch.top, 0, Math.PI * 0.5, teams[0].jersey],
    [pitch.right, pitch.top, Math.PI * 0.5, Math.PI, teams[1].jersey],
    [pitch.right, pitch.bottom, Math.PI, Math.PI * 1.5, teams[1].jersey],
    [pitch.left, pitch.bottom, Math.PI * 1.5, Math.PI * 2, teams[0].jersey],
  ].forEach(([cx, cy, a0, a1, col]) => {
    ctx.strokeStyle = 'rgba(244, 250, 246, 0.88)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 16, a0, a1);
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    line(ctx, cx, cy, cx, cy - 11);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11);
    ctx.lineTo(cx + (cx < pitch.cx ? 7 : -7), cy - 8);
    ctx.lineTo(cx, cy - 5);
    ctx.closePath();
    ctx.fill();
  });

  // Technical dugout benches.
  fillRoundRect(ctx, pitch.cx - 125, pitch.top - 16, 72, 6, 3, 'rgba(245, 158, 11, 0.35)');
  fillRoundRect(ctx, pitch.cx + 53, pitch.top - 16, 72, 6, 3, 'rgba(56, 189, 248, 0.35)');
}

function getBackdropCanvas(pitch, goal, teams) {
  const key = `${pitch.x},${pitch.y},${pitch.width},${pitch.height},${goal.width},${goal.top},${goal.bottom},${teams[0].jersey},${teams[1].jersey}`;
  if (cachedCrowdKey !== key) {
    cachedCrowd = buildCrowd(goal, teams);
    cachedCrowdKey = key;
  }
  if (typeof document === 'undefined') return null;
  if (cachedBackdrop && cachedKey === key) return cachedBackdrop;
  const off = document.createElement('canvas');
  off.width = CANVAS_W;
  off.height = CANVAS_H;
  drawStaticStadiumAndPitch(off.getContext('2d'), pitch, goal, teams);
  cachedBackdrop = off;
  cachedKey = key;
  return cachedBackdrop;
}

function drawCrowd(ctx, excitement, time, isGoal) {
  if (!cachedCrowd) return;
  const amp = clamp(excitement, 0, 1.5) * 5.2 + (isGoal ? 2.2 : 0);
  const spd = 11 + excitement * 7;
  for (let i = 0; i < cachedCrowd.length; i += 1) {
    const s = cachedCrowd[i];
    const dy = amp > 0.05 ? -Math.abs(Math.sin(time * spd + s.phase)) * amp : Math.sin(time * 1.4 + s.phase) * 0.45;
    const x = s.x;
    const y = s.y + dy;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(x, y + 2, 3.6 * s.scale, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(x, y - 1.4, 2.0 * s.scale, 0, Math.PI * 2);
    ctx.fill();
    if (s.hasFlag && excitement > 0.25) {
      ctx.strokeStyle = s.teamTint;
      ctx.lineWidth = 1.6;
      line(ctx, x + 2, y, x + 2 + Math.sin(time * 16 + s.phase) * 3.5, y - 7);
    }
    if (excitement > 0.35 && ((i + Math.floor(time * 9)) % 67 === 0)) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(x, y - 2, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLedBoards(ctx, pitch, teams, time, excitement, goalTeam) {
  const pulse = 0.55 + 0.45 * Math.sin(time * 3.2);
  const slots = [
    { text: 'PITCHCRAFT', color: '#e2e8f0', bg: '#0b1628' },
    { text: 'FLOODLIGHT CUP', color: '#fbbf24', bg: '#151b2b' },
    { text: teams[0].name, color: teams[0].jersey, bg: '#18140d' },
    { text: teams[1].name, color: teams[1].jersey, bg: '#0c1a28' },
  ];
  const drawRow = (y) => {
    const startX = pitch.left + 8;
    const segW = (pitch.width - 16 - 56) / 8;
    for (let i = 0; i < 8; i += 1) {
      const sx = startX + i * (segW + 8);
      const slot = slots[(i + Math.floor(time * 0.45)) % slots.length];
      const hitGoal = goalTeam !== null && excitement > 0.4;
      const accent = hitGoal ? teams[goalTeam].jersey : slot.color;
      fillRoundRect(ctx, sx, y, segW, 11, 2, hitGoal ? '#12192b' : slot.bg);
      strokeRoundRect(ctx, sx, y, segW, 11, 2, `rgba(255,255,255,${0.12 + pulse * 0.08})`, 0.8);
      ctx.fillStyle = accent;
      ctx.fillRect(sx + 2, y + 1.5, segW - 4, 1.5);
      drawText(ctx, hitGoal ? 'GOAL! GOAL! GOAL!' : slot.text, sx + segW * 0.5, y + 6.4, 800, 7.5, accent);
    }
  };
  drawRow(pitch.top - 22);
  drawRow(pitch.bottom + 11);
}

function drawFloodlights(ctx, pitch, time) {
  const towers = [
    [26, 26, pitch.left + 210, pitch.top + 140, 'rgba(254, 243, 199, 0.09)'],
    [1254, 26, pitch.right - 210, pitch.top + 140, 'rgba(224, 242, 254, 0.09)'],
    [26, 694, pitch.left + 210, pitch.bottom - 140, 'rgba(254, 243, 199, 0.07)'],
    [1254, 694, pitch.right - 210, pitch.bottom - 140, 'rgba(224, 242, 254, 0.07)'],
  ];
  ctx.save();
  for (let i = 0; i < towers.length; i += 1) {
    const [x, y, tx, ty, col] = towers[i];
    const shimmer = 0.92 + 0.08 * Math.sin(time * 2.1 + i * 1.7);
    const dx = tx - x;
    const dy = ty - y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const grad = ctx.createLinearGradient(x, y, tx, ty);
    grad.addColorStop(0, `rgba(255, 252, 240, ${0.14 * shimmer})`);
    grad.addColorStop(0.45, col);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x + nx * 12, y + ny * 12);
    ctx.lineTo(tx + nx * 175, ty + ny * 175);
    ctx.lineTo(tx - nx * 175, ty - ny * 175);
    ctx.lineTo(x - nx * 12, y - ny * 12);
    ctx.closePath();
    ctx.fill();

    const halo = ctx.createRadialGradient(x, y, 2, x, y, 44);
    halo.addColorStop(0, `rgba(255, 255, 255, ${0.72 * shimmer})`);
    halo.addColorStop(0.35, `rgba(224, 242, 254, ${0.24 * shimmer})`);
    halo.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    fillRoundRect(ctx, -10, -13, 18, 26, 4, '#1e293b');
    strokeRoundRect(ctx, -10, -13, 18, 26, 4, '#64748b', 1.2);
    ctx.fillStyle = '#fffbeb';
    for (let r = -1; r <= 1; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        ctx.beginPath();
        ctx.arc(-4 + c * 6, r * 6.5, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

function getGoalGeom(pitch, goal, side) {
  const dir = side === 'left' ? -1 : 1;
  const mouthX = side === 'left' ? pitch.left : pitch.right;
  return {
    dir, mouthX, backX: mouthX + dir * goal.width, topY: goal.top, botY: goal.bottom,
    liftY: -Math.round(goal.crossZ * 0.36), backTopY: goal.top + 6, backBotY: goal.bottom - 6,
  };
}

function drawGoalBackAndNet(ctx, pitch, goal, side, ripple, time, teamColor) {
  const g = getGoalGeom(pitch, goal, side);
  const rip = clamp(ripple || 0, 0, 1.5);
  const off = (v) => {
    if (rip <= 0.01) return { dx: 0, dy: 0 };
    const bell = Math.sin(v * Math.PI);
    return {
      dx: g.dir * (0.55 + 0.45 * Math.sin(time * 28 + v * 7.5)) * rip * 14 * bell,
      dy: Math.cos(time * 22 + v * 6) * rip * 3.5 * bell,
    };
  };

  ctx.save();
  ctx.fillStyle = 'rgba(6, 18, 12, 0.42)';
  ctx.beginPath();
  ctx.moveTo(g.mouthX, g.topY);
  ctx.lineTo(g.backX, g.backTopY);
  ctx.lineTo(g.backX, g.backBotY);
  ctx.lineTo(g.mouthX, g.botY);
  ctx.closePath();
  ctx.fill();

  const cols = 5;
  const rows = 12;
  ctx.strokeStyle = `rgba(226, 232, 240, ${0.30 + clamp(rip, 0, 1) * 0.28})`;
  ctx.lineWidth = 1.0;

  for (let c = 0; c <= cols; c += 1) {
    const hFrac = c / cols;
    ctx.beginPath();
    for (let r = 0; r <= rows; r += 1) {
      const v = r / rows;
      const d = off(v);
      const arch = 0.35 + 0.65 * Math.sin(hFrac * Math.PI);
      const gx = g.backX + d.dx * arch;
      const gy = lerp(g.backTopY, g.backBotY, v) + g.liftY * 0.55 * hFrac + d.dy * arch;
      if (r === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
  }

  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const d = off(v);
    const my = lerp(g.topY, g.botY, v);
    const by = lerp(g.backTopY, g.backBotY, v) + d.dy * 0.65;
    ctx.beginPath();
    ctx.moveTo(g.mouthX, my + g.liftY);
    ctx.lineTo(g.backX + d.dx * 0.4, by + g.liftY * 0.55);
    ctx.lineTo(g.backX + d.dx * 0.65, by);
    ctx.stroke();
  }

  for (let c = 1; c < cols; c += 1) {
    const u = c / cols;
    const sx = lerp(g.mouthX, g.backX, u);
    const l = lerp(g.liftY, g.liftY * 0.55, u);
    const ty = lerp(g.topY, g.backTopY, u);
    const by = lerp(g.botY, g.backBotY, u);
    line(ctx, sx, ty + l, sx, ty);
    line(ctx, sx, by + l, sx, by);
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(g.mouthX, g.topY);
  ctx.lineTo(g.backX, g.backTopY);
  ctx.lineTo(g.backX, g.backBotY);
  ctx.lineTo(g.mouthX, g.botY);
  ctx.stroke();

  ctx.fillStyle = teamColor;
  ctx.fillRect(g.backX - 2, g.backTopY - 2, 4, 6);
  ctx.fillRect(g.backX - 2, g.backBotY - 4, 4, 6);
  ctx.restore();
}

function drawGoalPostsAndCrossbar(ctx, pitch, goal, side) {
  const g = getGoalGeom(pitch, goal, side);
  ctx.save();
  ctx.strokeStyle = 'rgba(2, 6, 12, 0.45)';
  ctx.lineWidth = 5;
  line(ctx, g.mouthX, g.topY, g.mouthX + 5, g.topY + 4);
  line(ctx, g.mouthX, g.botY, g.mouthX + 5, g.botY + 4);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(g.mouthX, g.topY);
  ctx.lineTo(g.mouthX, g.topY + g.liftY);
  ctx.lineTo(g.mouthX, g.botY + g.liftY);
  ctx.lineTo(g.mouthX, g.botY);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1.4;
  line(ctx, g.mouthX + g.dir, g.topY + g.liftY + 1, g.mouthX + g.dir, g.botY + g.liftY - 1);

  ctx.fillStyle = '#ffffff';
  [g.topY, g.botY].forEach((py) => {
    ctx.beginPath();
    ctx.arc(g.mouthX, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

const isGK = (p) => Boolean(p && (p.isGK || p.isGoalkeeper || String(p.role ?? '').toUpperCase().startsWith('GK') || Number(p.number ?? p.num ?? p.shirt) === 1));
const teamOf = (p) => (Number(p?.team ?? p?.teamId ?? 0) === 1 ? 1 : 0);

function getFacing(p, teamIdx) {
  if (Number.isFinite(p.facing)) return p.facing;
  if (Number.isFinite(p.angle)) return p.angle;
  if (Number.isFinite(p.dir)) return p.dir;
  const vx = Number(p.vx ?? 0);
  const vy = Number(p.vy ?? 0);
  return vx * vx + vy * vy > 40 ? Math.atan2(vy, vx) : teamIdx === 0 ? 0 : Math.PI;
}

function drawTacticalIndicators(ctx, world, players, time) {
  const activeId = world?.activePlayerId;
  const passId = world?.passTargetId;
  const charge = clamp(Number(world?.shotCharge ?? 0), 0, 1);
  const active = players.find((p) => p.id === activeId) || null;
  const passTarget = players.find((p) => p.id === passId) || null;
  const ownerId = world?.ball?.ownerId ?? world?.carrierId ?? null;

  if (active && passTarget && active.id !== passTarget.id && charge <= 0.04) {
    const hasBall = active.hasBall || active.carrier || ownerId === active.id;
    if (hasBall || teamOf(active) === teamOf(passTarget)) {
      const dx = passTarget.x - active.x;
      const dy = passTarget.y - active.y;
      if (Math.hypot(dx, dy) > 28) {
        const ang = Math.atan2(dy, dx);
        ctx.save();
        ctx.strokeStyle = hasBall ? 'rgba(253, 224, 71, 0.34)' : 'rgba(253, 224, 71, 0.16)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 7]);
        ctx.lineDashOffset = -time * 28;
        line(ctx, active.x + Math.cos(ang) * 18, active.y + Math.sin(ang) * 18, passTarget.x - Math.cos(ang) * 18, passTarget.y - Math.sin(ang) * 18);
        ctx.setLineDash([]);
        ctx.translate(active.x + dx * 0.55, active.y + dy * 0.55);
        ctx.rotate(ang);
        ctx.strokeStyle = hasBall ? 'rgba(253, 224, 71, 0.65)' : 'rgba(253, 224, 71, 0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-4, -5);
        ctx.lineTo(3, 0);
        ctx.lineTo(-4, 5);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  if (passTarget && passTarget.id !== activeId && charge <= 0.04) {
    ctx.save();
    ctx.translate(passTarget.x, passTarget.y);
    ctx.rotate(time * 0.85);
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.58 + 0.16 * Math.sin(time * 7)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (!active) return;
  const facing = getFacing(active, teamOf(active));
  const pulse = 0.88 + 0.12 * Math.sin(time * 6);
  ctx.save();
  ctx.translate(active.x, active.y);

  ctx.strokeStyle = `rgba(251, 191, 36, ${0.32 * pulse})`;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 19.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 19.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.rotate(facing);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.moveTo(25.5, 0);
  ctx.lineTo(19.5, -4.2);
  ctx.lineTo(17.5, 0);
  ctx.lineTo(19.5, 4.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (charge > 0.02) {
    const col = charge < 0.45 ? '#fbbf24' : charge < 0.78 ? '#f97316' : '#ef4444';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(0, 0, 25.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 25.5, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * charge);
    ctx.stroke();
    ctx.save();
    ctx.rotate(facing);
    ctx.lineWidth = 2.4;
    line(ctx, 26, 0, 28 + charge * 22, 0);
    ctx.restore();
  }

  const rawStam = active.stamina;
  const stamina = Number.isFinite(rawStam) ? (rawStam > 1.01 ? clamp(rawStam / 100, 0, 1) : clamp(rawStam, 0, 1)) : 1;
  if (stamina < 0.96) {
    fillRoundRect(ctx, -15, 21, 30, 6, 2, 'rgba(6, 12, 22, 0.82)');
    fillRoundRect(ctx, -14, 22, Math.max(2, 28 * stamina), 4, 1.5, stamina > 0.45 ? '#22c55e' : stamina > 0.2 ? '#f59e0b' : '#ef4444');
  }
  ctx.restore();
}

function drawPlayerSprite(ctx, p, teams, isActive, isCarrier) {
  const tIdx = teamOf(p);
  const team = teams[tIdx];
  const gk = isGK(p);
  const facing = getFacing(p, tIdx);
  const speed = Math.hypot(Number(p.vx ?? 0), Number(p.vy ?? 0));
  const stride = speed > 10 ? Math.sin(Number.isFinite(p.stridePhase) ? p.stridePhase : 0) * clamp(speed / 190, 0.35, 1.15) * 6.2 : 0;
  const numStr = String(p.number ?? p.num ?? p.shirt ?? '');
  const skin = SKIN_TONES[Math.abs(Number(p.number ?? p.num ?? p.id ?? 0)) % SKIN_TONES.length];

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(3, 8, 15, 0.48)';
  ctx.beginPath();
  ctx.ellipse(2.5, 4.5, 12.5, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(facing);
  if (p.sprinting && speed > 140) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.4;
    line(ctx, -13, -5, -20, -5);
    line(ctx, -14, 5, -21, 5);
  }

  [[-4.8, 2 + stride], [4.8, 2 - stride]].forEach(([fy, fx]) => {
    ctx.fillStyle = team.trim;
    ctx.beginPath();
    ctx.ellipse(fx - 1.5, fy, 4.2, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(fx + 1.8, fy, 3.2, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = team.shorts;
  ctx.beginPath();
  ctx.ellipse(-3.5, 0, 6.2, 8.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = gk ? team.gk : team.jersey;
  ctx.strokeStyle = 'rgba(8, 14, 28, 0.88)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, 7.8, 11.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  fillRoundRect(ctx, -2.5, -11.2, 5.2, 3.0, 1.2, team.trim);
  fillRoundRect(ctx, -2.5, 8.2, 5.2, 3.0, 1.2, team.trim);

  if (gk) {
    ctx.fillStyle = tIdx === 0 ? '#ecfdf5' : '#ffe4e6';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    [-9.5, 9.5].forEach((gy) => {
      ctx.beginPath();
      ctx.arc(6.5, gy, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }

  ctx.fillStyle = skin;
  ctx.strokeStyle = 'rgba(8, 14, 28, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(2.2, 0, 5.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = tIdx === 0 ? '#1e293b' : '#0f172a';
  ctx.beginPath();
  ctx.arc(1.2, 0, 5.1, Math.PI * 0.58, Math.PI * 1.42);
  ctx.fill();
  ctx.restore();

  if (numStr) {
    ctx.font = fontStr(800, 9.5, UI_FONT);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = gk ? 'rgba(6, 12, 22, 0.88)' : 'rgba(15, 23, 42, 0.72)';
    const nx = -2.5 * Math.cos(facing);
    const ny = -2.5 * Math.sin(facing) + 0.5;
    ctx.strokeText(numStr, nx, ny);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(numStr, nx, ny);
  }

  if (isActive || isCarrier) {
    const label = String(p.name ?? `${team.short} ${numStr}`).toUpperCase();
    ctx.font = fontStr(700, 9.5, UI_FONT);
    const pw = ctx.measureText(label).width + 14;
    const py = isActive ? -39 : -29;
    fillRoundRect(ctx, -pw * 0.5, py, pw, 15, 4, 'rgba(6, 12, 24, 0.84)');
    strokeRoundRect(ctx, -pw * 0.5, py, pw, 15, 4, 'rgba(255, 255, 255, 0.14)', 0.8);
    ctx.fillStyle = isActive ? '#fbbf24' : team.jersey;
    ctx.fillRect(-pw * 0.5 + 2, py + 2.5, 2.5, 10);
    drawText(ctx, label, 1.5, py + 8, 700, 9.5, '#f8fafc');
  }
  ctx.restore();
}

function drawPlayers(ctx, world, teams, time) {
  const players = Array.isArray(world?.players) ? world.players : [];
  if (!players.length) return;
  drawTacticalIndicators(ctx, world, players, time);
  const activeId = world?.activePlayerId;
  const ownerId = world?.ball?.ownerId ?? world?.carrierId ?? null;
  const sorted = players.slice().sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
  for (let i = 0; i < sorted.length; i += 1) {
    const p = sorted[i];
    drawPlayerSprite(ctx, p, teams, activeId != null && p.id === activeId, Boolean(p.hasBall || p.carrier || (ownerId !== null && p.id === ownerId)));
  }
}

function drawBall(ctx, world, teams, time) {
  const b = world?.ball;
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const z = Math.max(0, Number(b.z ?? 0));
  const baseR = Number.isFinite(b.radius) ? b.radius : 7.0;
  const r = baseR * (1 + z * 0.012);
  const drawY = b.y - z * 0.72;
  const isPower = Boolean(b.powerShot) || Math.hypot(Number(b.vx ?? 0), Number(b.vy ?? 0)) > 360 || z > 18;

  const trail = Array.isArray(b.trail) ? b.trail : [];
  if (trail.length > 1) {
    const tCol = (b.lastTouchTeam ?? world?.lastTouchTeam) === 1 ? teams[1].jersey : teams[0].jersey;
    ctx.save();
    for (let i = 0; i < trail.length; i += 1) {
      const pt = trail[i];
      const tx = Array.isArray(pt) ? pt[0] : pt?.x;
      const ty = Array.isArray(pt) ? pt[1] : pt?.y;
      const tz = Array.isArray(pt) ? (pt[2] ?? 0) : (pt?.z ?? 0);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const f = (i + 1) / trail.length;
      ctx.globalAlpha = (isPower ? 0.38 : 0.18) * f * f;
      ctx.fillStyle = isPower ? tCol : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(tx, ty - tz * 0.72, Math.max(1.8, r * (0.3 + 0.6 * f)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const sScale = clamp(1 - z * 0.0085, 0.38, 1);
  ctx.fillStyle = `rgba(3, 8, 15, ${clamp(0.46 - z * 0.0042, 0.14, 0.46)})`;
  ctx.beginPath();
  ctx.ellipse(b.x + 2 + z * 0.24, b.y + 3 + z * 0.34, baseR * 1.15 * sScale, baseR * 0.78 * sScale, 0, 0, Math.PI * 2);
  ctx.fill();

  const spin = (Number.isFinite(b.spinAngle) ? b.spinAngle : Number(b.spin ?? 0) * time * 4) + b.x * 0.035 + b.y * 0.02;
  ctx.save();
  ctx.beginPath();
  ctx.arc(b.x, drawY, r, 0, Math.PI * 2);
  ctx.clip();

  const sphere = ctx.createRadialGradient(b.x - r * 0.32, drawY - r * 0.32, r * 0.12, b.x, drawY, r);
  sphere.addColorStop(0, '#ffffff');
  sphere.addColorStop(0.68, '#e2e8f0');
  sphere.addColorStop(1, '#94a3b8');
  ctx.fillStyle = sphere;
  ctx.fillRect(b.x - r - 1, drawY - r - 1, r * 2 + 2, r * 2 + 2);

  const px = b.x + Math.cos(spin * 0.7) * r * 0.22;
  const py = drawY + Math.sin(spin * 0.7) * r * 0.22;
  const pr = r * 0.38;
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  for (let i = 0; i < 5; i += 1) {
    const a = spin + (i * Math.PI * 2) / 5;
    if (i === 0) ctx.moveTo(px + Math.cos(a) * pr, py + Math.sin(a) * pr);
    else ctx.lineTo(px + Math.cos(a) * pr, py + Math.sin(a) * pr);
  }
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 5; i += 1) {
    const a = spin + (i * Math.PI * 2) / 5;
    const x2 = px + Math.cos(a) * r * 1.15;
    const y2 = py + Math.sin(a) * r * 1.15;
    line(ctx, px + Math.cos(a) * pr, py + Math.sin(a) * pr, x2, y2);
    ctx.beginPath();
    ctx.arc(x2, y2, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(b.x, drawY, r, 0, Math.PI * 2);
  ctx.stroke();
}

function drawParticles(ctx, world) {
  const list = Array.isArray(world?.particles) ? world.particles : [];
  if (!list.length) return;
  ctx.save();
  for (let i = 0; i < list.length; i += 1) {
    const pt = list[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const maxLife = Number.isFinite(pt.maxLife) && pt.maxLife > 0 ? pt.maxLife : 1;
    const alpha = Number.isFinite(pt.alpha) ? pt.alpha : Number.isFinite(pt.life) ? clamp(pt.life / maxLife, 0, 1) : 0.9;
    if (alpha <= 0.01) continue;
    const kind = String(pt.kind ?? pt.type ?? 'spark').toLowerCase();
    const size = Number.isFinite(pt.size) ? pt.size : Number.isFinite(pt.r) ? pt.r : 3.2;
    const py = pt.y - (Number.isFinite(pt.z) ? pt.z * 0.65 : 0);
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = pt.color || (kind === 'turf' || kind === 'divot' ? '#14532d' : '#fbbf24');
    if (kind === 'confetti' || kind === 'turf' || kind === 'divot') {
      ctx.save();
      ctx.translate(pt.x, py);
      ctx.rotate(Number.isFinite(pt.rot) ? pt.rot : Number.isFinite(pt.angle) ? pt.angle : i * 0.7);
      const w = kind === 'confetti' ? size * 1.9 : size * 1.3;
      const h = kind === 'confetti' ? size * 0.85 : size * 0.75;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(pt.x, py, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawScorebug(ctx, world, teams, clockStr, isMuted, rects) {
  ctx.save();
  fillRoundRect(ctx, 286, 17, 134, 36, 8, 'rgba(7, 13, 25, 0.84)');
  strokeRoundRect(ctx, 286, 17, 134, 36, 8, 'rgba(255, 255, 255, 0.14)', 1);
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(303, 35, 3.5, 0, Math.PI * 2);
  ctx.fill();
  drawText(ctx, 'FLOODLIGHT CUP', 313, 35.5, 800, 10.5, '#e2e8f0', 'left');

  const sx = 428;
  const sy = 14;
  const sw = 424;
  const sh = 42;
  fillRoundRect(ctx, sx, sy, sw, sh, 10, 'rgba(8, 14, 28, 0.90)');
  strokeRoundRect(ctx, sx, sy, sw, sh, 10, 'rgba(255, 255, 255, 0.18)', 1.1);
  fillRoundRect(ctx, sx + 3, sy + 4, 6, sh - 8, 3, teams[0].jersey);
  fillRoundRect(ctx, sx + sw - 9, sy + 4, 6, sh - 8, 3, teams[1].jersey);

  drawText(ctx, teams[0].short, sx + 18, sy + 22, 800, 15, '#f8fafc', 'left');
  drawText(ctx, String(teams[0].score), sx + 112, sy + 22.5, 900, 22, teams[0].trim, 'center', MONO_FONT);

  fillRoundRect(ctx, sx + 148, sy + 5, 128, sh - 10, 7, 'rgba(15, 23, 42, 0.96)');
  strokeRoundRect(ctx, sx + 148, sy + 5, 128, sh - 10, 7, 'rgba(255, 255, 255, 0.10)', 0.8);
  const secsLeft = Number(world?.clockRemaining ?? world?.clock ?? world?.timeRemaining ?? 0);
  drawText(ctx, clockStr, 640, sy + 22.5, 800, 17.5, secsLeft > 0 && secsLeft <= 15 ? '#fbbf24' : '#f8fafc', 'center', MONO_FONT);

  drawText(ctx, String(teams[1].score), sx + sw - 112, sy + 22.5, 900, 22, teams[1].trim, 'center', MONO_FONT);
  drawText(ctx, teams[1].short, sx + sw - 18, sy + 22, 800, 15, '#f8fafc', 'right');

  const m = rects.mute;
  fillRoundRect(ctx, m.x, m.y, m.w, m.h, 8, isMuted ? 'rgba(30, 41, 59, 0.82)' : 'rgba(7, 13, 25, 0.84)');
  strokeRoundRect(ctx, m.x, m.y, m.w, m.h, 8, isMuted ? 'rgba(244, 63, 94, 0.45)' : 'rgba(56, 189, 248, 0.35)', 1);
  const gx = m.x + 15;
  const gy = m.y + m.h * 0.5;
  ctx.fillStyle = isMuted ? '#94a3b8' : '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(gx - 5, gy - 3);
  ctx.lineTo(gx - 1, gy - 3);
  ctx.lineTo(gx + 4, gy - 7);
  ctx.lineTo(gx + 4, gy + 7);
  ctx.lineTo(gx - 1, gy + 3);
  ctx.lineTo(gx - 5, gy + 3);
  ctx.closePath();
  ctx.fill();
  if (isMuted) {
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.8;
    line(ctx, gx + 6, gy - 4, gx + 12, gy + 4);
    line(ctx, gx + 12, gy - 4, gx + 6, gy + 4);
  } else {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(gx + 4, gy, 5, -0.7, 0.7);
    ctx.stroke();
  }
  drawText(ctx, '[M]', m.x + m.w - 9, gy + 0.5, 800, 10.5, isMuted ? '#fda4af' : '#cbd5e1', 'right', MONO_FONT);
  ctx.restore();
}

function drawBottomControls(ctx, world, inputState) {
  const bx = 180;
  const by = 685;
  const bw = 920;
  const bh = 26;
  ctx.save();
  fillRoundRect(ctx, bx, by, bw, bh, 8, 'rgba(6, 12, 24, 0.82)');
  strokeRoundRect(ctx, bx, by, bw, bh, 8, 'rgba(255, 255, 255, 0.12)', 0.9);
  const items = [
    ['WASD / ARROWS', 'Move'],
    ['SPACE / L-CLICK', 'Pass / Tackle'],
    ['SHIFT / R-CLICK', 'Shoot'],
    ['E', 'Switch'],
    ['R', 'Sprint'],
    ['P', 'Pause'],
  ];
  let cursor = bx + 16;
  const cy = by + bh * 0.52;
  for (let i = 0; i < items.length; i += 1) {
    const [key, label] = items[i];
    ctx.font = fontStr(800, 9.5, MONO_FONT);
    const kw = ctx.measureText(key).width + 10;
    fillRoundRect(ctx, cursor, cy - 8, kw, 16, 4, 'rgba(30, 41, 59, 0.95)');
    strokeRoundRect(ctx, cursor, cy - 8, kw, 16, 4, 'rgba(148, 163, 184, 0.25)', 0.8);
    drawText(ctx, key, cursor + kw * 0.5, cy + 0.3, 800, 9.5, '#fde68a', 'center', MONO_FONT);
    cursor += kw + 5;
    drawText(ctx, label, cursor, cy + 0.3, 600, 10.5, '#cbd5e1', 'left');
    cursor += ctx.measureText(label).width + 14;
  }
  const charging = Number(world?.shotCharge ?? 0) > 0.05 || inputState?.charging;
  drawText(ctx, charging ? 'RELEASE TO STRIKE' : 'FLOODLIGHT CUP LIVE', bx + bw - 14, cy + 0.3, 800, 10, charging ? '#fb923c' : '#64748b', 'right');
  ctx.restore();
}

function drawTeamCrest(ctx, cx, cy, team, isHome) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.lineTo(16, -12);
  ctx.lineTo(14, 7);
  ctx.lineTo(0, 19);
  ctx.lineTo(-14, 7);
  ctx.lineTo(-16, -12);
  ctx.closePath();
  ctx.fillStyle = team.shorts;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = team.jersey;
  ctx.stroke();
  ctx.fillStyle = team.jersey;
  if (isHome) {
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = team.trim;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3;
      line(ctx, Math.cos(a) * 8.5, Math.sin(a) * 8.5, Math.cos(a) * 11.5, Math.sin(a) * 11.5);
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(3, -3);
    ctx.lineTo(10, 0);
    ctx.lineTo(3, 3);
    ctx.lineTo(0, 10);
    ctx.lineTo(-3, 3);
    ctx.lineTo(-10, 0);
    ctx.lineTo(-3, -3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawCtaButton(ctx, btn, label, time) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
  const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x + btn.w, btn.y + btn.h);
  grad.addColorStop(0, '#fbbf24');
  grad.addColorStop(1, '#f59e0b');
  ctx.shadowColor = `rgba(251, 191, 36, ${0.26 + pulse * 0.25})`;
  ctx.shadowBlur = 17 + pulse * 9;
  fillRoundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12, grad);
  ctx.shadowBlur = 0;
  strokeRoundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12, '#fef3c7', 1.4);
  drawText(ctx, label, btn.x + btn.w * 0.5, btn.y + btn.h * 0.52, 900, 18.5, '#090e1a');
}

function drawTitleOverlay(ctx, teams, time, rects) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 9, 19, 0.56)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const cardX = 295;
  const cardY = 104;
  const cardW = 690;
  fillRoundRect(ctx, cardX, cardY, cardW, 496, 18, 'rgba(8, 15, 29, 0.90)');
  strokeRoundRect(ctx, cardX, cardY, cardW, 496, 18, 'rgba(255, 255, 255, 0.18)', 1.4);

  const bar = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
  bar.addColorStop(0, teams[0].jersey);
  bar.addColorStop(0.5, '#f8fafc');
  bar.addColorStop(1, teams[1].jersey);
  fillRoundRect(ctx, cardX + 24, cardY + 2, cardW - 48, 4, 2, bar);

  fillRoundRect(ctx, 490, cardY + 24, 300, 24, 12, 'rgba(30, 41, 59, 0.85)');
  strokeRoundRect(ctx, 490, cardY + 24, 300, 24, 12, 'rgba(251, 191, 36, 0.35)', 1);
  drawText(ctx, '5v5 TACTICAL SOCCER  //  NIGHT ARENA', 640, cardY + 36.5, 800, 11, '#fde68a');

  const tg = ctx.createLinearGradient(460, cardY + 62, 820, cardY + 122);
  tg.addColorStop(0, '#ffffff');
  tg.addColorStop(0.5, '#f8fafc');
  tg.addColorStop(1, '#cbd5e1');
  drawText(ctx, 'PITCHCRAFT', 640, cardY + 98, 900, 56, 'rgba(0, 0, 0, 0.45)');
  drawText(ctx, 'PITCHCRAFT', 640, cardY + 95, 900, 56, tg);
  drawText(ctx, 'FLOODLIGHT CUP', 640, cardY + 134, 800, 20, '#fbbf24');
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
  ctx.lineWidth = 1.5;
  line(ctx, cardX + 100, cardY + 134, 530, cardY + 134);
  line(ctx, 750, cardY + 134, cardX + cardW - 100, cardY + 134);

  fillRoundRect(ctx, cardX + 44, cardY + 160, cardW - 88, 76, 12, 'rgba(15, 23, 42, 0.78)');
  strokeRoundRect(ctx, cardX + 44, cardY + 160, cardW - 88, 76, 12, 'rgba(255, 255, 255, 0.10)', 1);
  drawTeamCrest(ctx, cardX + 94, cardY + 198, teams[0], true);
  drawText(ctx, teams[0].name, cardX + 124, cardY + 189, 900, 17, '#f8fafc', 'left');
  drawText(ctx, 'HOME  •  ATTACKING RIGHT', cardX + 124, cardY + 209, 700, 11.5, teams[0].jersey, 'left');

  fillRoundRect(ctx, 618, cardY + 184, 44, 28, 7, 'rgba(30, 41, 59, 0.95)');
  drawText(ctx, 'VS', 640, cardY + 199, 900, 13, '#94a3b8');

  drawTeamCrest(ctx, cardX + cardW - 94, cardY + 198, teams[1], false);
  drawText(ctx, teams[1].name, cardX + cardW - 124, cardY + 189, 900, 17, '#f8fafc', 'right');
  drawText(ctx, 'AWAY  •  ATTACKING LEFT', cardX + cardW - 124, cardY + 209, 700, 11.5, teams[1].jersey, 'right');

  fillRoundRect(ctx, cardX + 44, cardY + 252, cardW - 88, 140, 12, 'rgba(11, 18, 33, 0.85)');
  strokeRoundRect(ctx, cardX + 44, cardY + 252, cardW - 88, 140, 12, 'rgba(255, 255, 255, 0.09)', 1);
  [
    ['WASD / ARROWS', 'Move & Aim Dribble'],
    ['SPACE / CLICK', 'Pass (In Possession) / Slide Tackle'],
    ['SHIFT / R-CLICK', 'Hold to Charge Power Shot'],
    ['E  •  R  •  P', 'Switch Player  •  Sprint  •  Pause'],
  ].forEach(([k, desc], i) => {
    const ry = cardY + 275 + i * 30;
    fillRoundRect(ctx, cardX + 68, ry - 10, 152, 22, 5, 'rgba(30, 41, 59, 0.98)');
    strokeRoundRect(ctx, cardX + 68, ry - 10, 152, 22, 5, 'rgba(148, 163, 184, 0.25)', 0.9);
    drawText(ctx, k, cardX + 144, ry + 1.5, 800, 11, '#fde68a', 'center', MONO_FONT);
    drawText(ctx, desc, cardX + 238, ry + 1.5, 600, 13.5, '#e2e8f0', 'left');
  });

  drawCtaButton(ctx, rects.kickoff, 'KICK OFF   [ENTER / CLICK]', time);
  ctx.restore();
}

function drawGoalBanner(ctx, world, teams, time) {
  const evt = world?.goalEvent ?? world?.lastGoal ?? {};
  const team = teams[Number(evt.team ?? world?.goalTeam ?? world?.scoringTeam ?? 0) === 1 ? 1 : 0];
  const scorer = String(evt.scorerName ?? evt.scorer ?? world?.goalScorerName ?? world?.scorerName ?? team.name).toUpperCase();
  const bx = 210;
  const by = 102;
  const bw = 860;
  const bh = 98;

  ctx.save();
  ctx.shadowColor = team.jersey;
  ctx.shadowBlur = 24;
  fillRoundRect(ctx, bx, by, bw, bh, 14, 'rgba(7, 13, 26, 0.92)');
  ctx.shadowBlur = 0;
  strokeRoundRect(ctx, bx, by, bw, bh, 14, team.jersey, 2.2);
  fillRoundRect(ctx, bx + 4, by + 4, 18, bh - 8, 8, team.jersey);
  fillRoundRect(ctx, bx + bw - 22, by + 4, 18, bh - 8, 8, team.jersey);

  ctx.save();
  roundedRectPath(ctx, bx, by, bw, bh, 14);
  ctx.clip();
  ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + (0.5 + 0.5 * Math.sin(time * 12)) * 0.05})`;
  ctx.beginPath();
  ctx.moveTo(bx + 120, by);
  ctx.lineTo(bx + 210, by);
  ctx.lineTo(bx + 160, by + bh);
  ctx.lineTo(bx + 70, by + bh);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  drawText(ctx, 'GOAL!', 640, by + 38, 'italic 900', 46, team.trim);
  drawText(ctx, `${team.name}   •   SCORED BY ${scorer}`, 640, by + 76, 800, 15.5, '#f8fafc');
  ctx.restore();
}

function drawPausedOverlay(ctx, world, teams, rects) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 9, 19, 0.64)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const py = 212;
  fillRoundRect(ctx, 390, py, 500, 278, 16, 'rgba(8, 15, 29, 0.93)');
  strokeRoundRect(ctx, 390, py, 500, 278, 16, 'rgba(255, 255, 255, 0.18)', 1.4);

  drawText(ctx, 'MATCH PAUSED', 640, py + 58, 900, 34, '#f8fafc');
  const secs = formatClock(world?.clockRemaining ?? world?.clock ?? world?.timeRemaining ?? 0);
  drawText(ctx, `${teams[0].short}  ${teams[0].score}  -  ${teams[1].score}  ${teams[1].short}    •    ${secs} REMAINING`, 640, py + 106, 700, 15, '#cbd5e1');

  const r = rects.resume;
  fillRoundRect(ctx, r.x, r.y, r.w, r.h, 10, '#10b981');
  strokeRoundRect(ctx, r.x, r.y, r.w, r.h, 10, '#a7f3d0', 1.2);
  drawText(ctx, '[P] RESUME', r.x + r.w * 0.5, r.y + r.h * 0.52, 900, 15, '#04140e');

  const s = rects.restart;
  fillRoundRect(ctx, s.x, s.y, s.w, s.h, 10, 'rgba(30, 41, 59, 0.95)');
  strokeRoundRect(ctx, s.x, s.y, s.w, s.h, 10, 'rgba(148, 163, 184, 0.35)', 1.2);
  drawText(ctx, '[R] RESTART', s.x + s.w * 0.5, s.y + s.h * 0.52, 900, 15, '#f8fafc');

  drawText(ctx, 'Press P or Enter to return to pitch  •  M toggles stadium audio', 640, py + 244, 600, 12, '#94a3b8');
  ctx.restore();
}

function readStatPair(stats, k1, k2, fbA = 0, fbB = 0) {
  if (!stats) return [fbA, fbB];
  const node = stats[k1] ?? (k2 ? stats[k2] : undefined);
  if (Array.isArray(node)) return [Number(node[0] ?? fbA), Number(node[1] ?? fbB)];
  if (node && typeof node === 'object') return [Number(node.home ?? node[0] ?? fbA), Number(node.away ?? node[1] ?? fbB)];
  if (stats.home || stats.away || stats[0] || stats[1]) {
    const h = stats.home ?? stats[0] ?? {};
    const a = stats.away ?? stats[1] ?? {};
    return [Number((h[k1] ?? (k2 ? h[k2] : undefined)) ?? fbA), Number((a[k1] ?? (k2 ? a[k2] : undefined)) ?? fbB)];
  }
  return [fbA, fbB];
}

function extractStats(world) {
  const s = world?.stats || {};
  let [possH, possA] = readStatPair(s, 'possession', 'possessionTime', 50, 50);
  if (possH === 50 && possA === 50 && s.poss) [possH, possA] = readStatPair(s, 'poss', null, 50, 50);
  if (possH + possA > 0 && Math.abs(possH + possA - 100) > 0.5) {
    const tot = possH + possA;
    possH = Math.round((possH / tot) * 100);
    possA = 100 - possH;
  } else if (possH + possA <= 0) {
    possH = 50;
    possA = 50;
  } else {
    possH = Math.round(possH);
    possA = Math.round(possA);
  }
  const [shotsH, shotsA] = readStatPair(s, 'shots', null, 0, 0);
  const [sotH, sotA] = readStatPair(s, 'shotsOnTarget', 'onTarget', 0, 0);
  const [passH, passA] = readStatPair(s, 'passes', null, 0, 0);
  const [tackH, tackA] = readStatPair(s, 'tackles', null, 0, 0);
  return { possH, possA, shotsH, shotsA, sotH, sotA, passH, passA, tackH, tackA };
}

function drawComparisonBar(ctx, x, y, w, label, lTxt, rTxt, lVal, rVal, teams) {
  drawText(ctx, lTxt, x, y, 800, 12.5, teams[0].trim, 'left', MONO_FONT);
  drawText(ctx, label, x + w * 0.5, y, 700, 11.5, '#cbd5e1');
  drawText(ctx, rTxt, x + w, y, 800, 12.5, teams[1].trim, 'right', MONO_FONT);
  const by = y + 14;
  fillRoundRect(ctx, x, by, w, 8, 4, 'rgba(30, 41, 59, 0.92)');
  const sum = lVal + rVal;
  const split = clamp(w * (sum <= 0 ? 0.5 : lVal / sum), 6, w - 6);
  fillRoundRect(ctx, x, by, split - 1.5, 8, 4, teams[0].jersey);
  fillRoundRect(ctx, x + split + 1.5, by, w - split - 1.5, 8, 4, teams[1].jersey);
}

function drawFulltimeOverlay(ctx, world, teams, time, rects) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 9, 19, 0.68)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const px = 285;
  const py = 92;
  const pw = 710;
  fillRoundRect(ctx, px, py, pw, 532, 18, 'rgba(8, 15, 29, 0.94)');
  strokeRoundRect(ctx, px, py, pw, 532, 18, 'rgba(255, 255, 255, 0.18)', 1.4);

  const [hs, as] = [teams[0].score, teams[1].score];
  const win = hs > as ? 0 : as > hs ? 1 : -1;
  fillRoundRect(ctx, 515, py + 20, 250, 24, 12, 'rgba(30, 41, 59, 0.9)');
  drawText(ctx, 'FULL TIME  //  MATCH REPORT', 640, py + 32.5, 800, 11, '#94a3b8');

  const callout = win === 0 ? `${teams[0].name} LIFT THE CUP!` : win === 1 ? `${teams[1].name} TAKE THE CUP!` : 'FLOODLIGHT CUP DRAW!';
  drawText(ctx, callout, 640, py + 72, 900, 30, win >= 0 ? teams[win].jersey : '#e2e8f0');

  fillRoundRect(ctx, px + 44, py + 100, pw - 88, 72, 12, 'rgba(15, 23, 42, 0.85)');
  strokeRoundRect(ctx, px + 44, py + 100, pw - 88, 72, 12, 'rgba(255, 255, 255, 0.10)', 1);
  drawTeamCrest(ctx, px + 92, py + 136, teams[0], true);
  drawText(ctx, teams[0].name, px + 122, py + 136, 800, 17, '#f8fafc', 'left');
  drawTeamCrest(ctx, px + pw - 92, py + 136, teams[1], false);
  drawText(ctx, teams[1].name, px + pw - 122, py + 136, 800, 17, '#f8fafc', 'right');
  drawText(ctx, `${hs}  -  ${as}`, 640, py + 137, 900, 34, '#ffffff', 'center', MONO_FONT);

  const st = extractStats(world);
  const sx = px + 60;
  const sw = pw - 120;
  drawComparisonBar(ctx, sx, py + 206, sw, 'POSSESSION', `${st.possH}%`, `${st.possA}%`, st.possH, st.possA, teams);
  drawComparisonBar(ctx, sx, py + 258, sw, 'SHOTS (ON TARGET)', `${st.shotsH} (${st.sotH})`, `${st.shotsA} (${st.sotA})`, st.shotsH, st.shotsA, teams);
  drawComparisonBar(ctx, sx, py + 310, sw, 'PASSES', String(st.passH), String(st.passA), st.passH, st.passA, teams);
  drawComparisonBar(ctx, sx, py + 362, sw, 'TACKLES', String(st.tackH), String(st.tackA), st.tackH, st.tackA, teams);

  drawCtaButton(ctx, rects.rematch, 'PLAY AGAIN   [ENTER / CLICK]', time);
  ctx.restore();
}

/** Render one complete 1280x720 broadcast frame onto ctx. */
export function renderMatch(ctx, world, inputState = {}) {
  if (!ctx) return;
  const pitch = resolvePitch(world);
  const goal = resolveGoal(world, pitch);
  const teams = resolveTeams(world);
  const phase = normalizePhase(world);
  const time = getWorldTime(world);
  const rects = getButtonRects(world);

  const isGoal = phase === 'goal';
  const excitement = isGoal ? Math.max(0.9, Number(world?.crowdExcitement ?? 0)) : Number(world?.crowdExcitement ?? 0);
  const rippleL = Array.isArray(world?.netRipple) ? Number(world.netRipple[0] ?? 0) : Number(world?.netRipple ?? 0);
  const rippleR = Array.isArray(world?.netRipple) ? Number(world.netRipple[1] ?? 0) : Number(world?.netRipple ?? 0);
  const goalTeam = isGoal ? (Number(world?.goalEvent?.team ?? world?.lastGoal?.team ?? world?.goalTeam ?? world?.scoringTeam ?? 0) === 1 ? 1 : 0) : null;

  ctx.save();
  const shake = clamp(Number(world?.cameraShake ?? world?.shake ?? 0), 0, 12);
  if (shake > 0.1) ctx.translate(Math.sin(time * 57) * shake, Math.cos(time * 63) * shake * 0.7);

  const backdrop = getBackdropCanvas(pitch, goal, teams);
  if (backdrop) ctx.drawImage(backdrop, 0, 0);
  else drawStaticStadiumAndPitch(ctx, pitch, goal, teams);

  drawCrowd(ctx, excitement, time, isGoal);
  drawLedBoards(ctx, pitch, teams, time, excitement, goalTeam);
  drawFloodlights(ctx, pitch, time);

  drawGoalBackAndNet(ctx, pitch, goal, 'left', rippleL, time, teams[0].jersey);
  drawGoalBackAndNet(ctx, pitch, goal, 'right', rippleR, time, teams[1].jersey);
  drawPlayers(ctx, world, teams, time);

  if (Number(world?.ball?.z ?? 0) < goal.crossZ) {
    drawBall(ctx, world, teams, time);
    drawGoalPostsAndCrossbar(ctx, pitch, goal, 'left');
    drawGoalPostsAndCrossbar(ctx, pitch, goal, 'right');
  } else {
    drawGoalPostsAndCrossbar(ctx, pitch, goal, 'left');
    drawGoalPostsAndCrossbar(ctx, pitch, goal, 'right');
    drawBall(ctx, world, teams, time);
  }

  drawParticles(ctx, world);
  const clockStr = formatClock(world?.clockRemaining ?? world?.clock ?? world?.timeRemaining ?? 0);
  drawScorebug(ctx, world, teams, clockStr, Boolean(inputState?.muted ?? world?.muted ?? false), rects);

  if (phase === 'title') drawTitleOverlay(ctx, teams, time, rects);
  else if (phase === 'paused') drawPausedOverlay(ctx, world, teams, rects);
  else if (phase === 'fulltime') drawFulltimeOverlay(ctx, world, teams, time, rects);
  else {
    if (isGoal) drawGoalBanner(ctx, world, teams, time);
    else if (phase === 'kickoff') {
      const kt = teams[Number(world?.kickoffTeam ?? 0) === 1 ? 1 : 0];
      fillRoundRect(ctx, 518, 102, 244, 30, 8, 'rgba(7, 13, 26, 0.86)');
      strokeRoundRect(ctx, 518, 102, 244, 30, 8, kt.jersey, 1.4);
      drawText(ctx, `KICK OFF  •  ${kt.short}`, 640, 117.5, 800, 12, '#f8fafc');
    }
    drawBottomControls(ctx, world, inputState);
  }
  ctx.restore();
}
