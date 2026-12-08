// Stadium, lush mowed turf, dugouts, reactive crowd, floodlights, and 3D goals for Pitchcraft.

const CANVAS_W = 1280;
const CANVAS_H = 720;

export const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO_FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

let cachedBackdrop = null;
let cachedKey = '';
let cachedCrowd = null;
let cachedCrowdKey = '';

export const clampVal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerpVal = (a, b, t) => a + (b - a) * t;
export const fontStr = (w, sz, fam = UI_FONT) => `${w} ${sz}px ${fam}`;

export function drawText(ctx, str, x, y, w, sz, color, align = 'center', fam = UI_FONT, base = 'middle') {
  ctx.font = fontStr(w, sz, fam);
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

export function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

export function roundedRectPath(ctx, x, y, w, h, r) {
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

export function fillRoundRect(ctx, x, y, w, h, r, fill) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function strokeRoundRect(ctx, x, y, w, h, r, stroke, lw = 1) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function seededVal(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildCrowd(goal, teams) {
  const seats = [];
  const homePal = [teams[0].jersey, teams[0].accent || '#dc2626', teams[0].trim, '#fb923c', '#334155', '#475569'];
  const awayPal = [teams[1].jersey, teams[1].accent || '#1d4ed8', teams[1].trim, '#0ea5e9', '#334155', '#475569'];
  let idx = 1;
  const addSeat = (x, y, bias) => {
    const r1 = seededVal(idx * 3.1);
    const r2 = seededVal(idx * 7.7);
    const r3 = seededVal(idx * 13.3);
    idx += 1;
    const home = r1 < bias;
    const pal = home ? homePal : awayPal;
    seats.push({
      x,
      y,
      color: pal[Math.floor(r2 * pal.length)],
      phase: r3 * Math.PI * 2,
      scale: 0.88 + r2 * 0.34,
      hasScarf: r1 > 0.86 || r1 < 0.14,
      teamTint: home ? teams[0].jersey : teams[1].jersey,
    });
  };

  // North stands (avoid center scorebug footprint).
  [14, 29, 44, 59].forEach((y, r) => {
    for (let x = 84; x <= 1196; x += 16) {
      if ((r <= 2 && x > 268 && x < 952) || Math.abs(x - 640) % 180 < 12) continue;
      addSeat(x + (r % 2) * 7, y, x < 640 ? 0.8 : 0.2);
    }
  });
  // South stands (leave center bottom HUD strip crisp).
  [672, 687, 703].forEach((y, r) => {
    for (let x = 84; x <= 1196; x += 16) {
      if ((r >= 1 && x > 140 && x < 1140) || Math.abs(x - 640) % 180 < 12) continue;
      addSeat(x + (r % 2) * 7, y, x < 640 ? 0.78 : 0.22);
    }
  });
  // West (Home end) & East (Away end) stands.
  [14, 29, 44].forEach((x, c) => {
    for (let y = 74; y <= 656; y += 15) {
      if (y > goal.top - 18 && y < goal.bottom + 18 && x > 40) continue;
      addSeat(x, y + (c % 2) * 6, 0.9);
    }
  });
  [1236, 1251, 1266].forEach((x, c) => {
    for (let y = 74; y <= 656; y += 15) {
      if (y > goal.top - 18 && y < goal.bottom + 18 && x < 1240) continue;
      addSeat(x, y + (c % 2) * 6, 0.1);
    }
  });
  return seats;
}

function drawDugout(ctx, x, y, w, h, team, label) {
  fillRoundRect(ctx, x, y, w, h, 3, 'rgba(15, 23, 42, 0.92)');
  strokeRoundRect(ctx, x, y, w, h, 3, team.jersey, 1.1);
  fillRoundRect(ctx, x + 2, y + 1.5, w - 4, 2.5, 1, team.jersey);
  // Seated substitutes silhouette dots.
  for (let i = 0; i < 4; i += 1) {
    ctx.fillStyle = i === 0 ? team.trim : team.jersey;
    ctx.beginPath();
    ctx.arc(x + 12 + i * 16, y + 6.8, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  drawText(ctx, label, x + w * 0.5, y - 4, 700, 6.8, 'rgba(203, 213, 225, 0.7)', 'center');
}

function drawStaticStadiumAndPitch(ctx, pitch, goal, teams) {
  const bg = ctx.createRadialGradient(pitch.cx, pitch.cy, 120, pitch.cx, pitch.cy, 830);
  bg.addColorStop(0, '#0f1c30');
  bg.addColorStop(0.65, '#091120');
  bg.addColorStop(1, '#040811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Tiered stands & concourse concrete risers.
  ctx.fillStyle = '#0c1526';
  ctx.fillRect(0, 0, CANVAS_W, 74);
  ctx.fillRect(0, 666, CANVAS_W, 54);
  ctx.fillRect(0, 70, 62, 600);
  ctx.fillRect(1218, 70, 62, 600);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  [20, 35, 50, 678, 693, 708].forEach((y) => line(ctx, 62, y, 1218, y));
  [18, 33, 48, 1232, 1247, 1262].forEach((x) => line(ctx, x, 70, x, 670));

  // Stadium aisles + team end-tier tifos.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let x = 100; x <= 1180; x += 180) {
    ctx.fillRect(x - 5, 4, 10, 68);
    ctx.fillRect(x - 5, 668, 10, 48);
  }
  ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.fillRect(54, 150, 6, 440);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.fillRect(1220, 150, 6, 440);

  // Turf run-off apron & mowed checkerboard grass bands.
  fillRoundRect(ctx, pitch.left - 30, pitch.top - 15, pitch.width + 60, pitch.height + 30, 12, '#113d22');
  strokeRoundRect(ctx, pitch.left - 30, pitch.top - 15, pitch.width + 60, pitch.height + 30, 12, 'rgba(15, 23, 42, 0.78)', 2);

  const bands = 14;
  const bandW = pitch.width / bands;
  for (let i = 0; i < bands; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#185c32' : '#1e6c3b';
    ctx.fillRect(pitch.left + i * bandW, pitch.top, bandW + 0.5, pitch.height);
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
  const rowH = pitch.height / 10;
  for (let r = 0; r < 10; r += 2) {
    ctx.fillRect(pitch.left, pitch.top + r * rowH, pitch.width, rowH);
  }

  // Subtle turf wear inside 6-yard boxes & center circle.
  const wearL = ctx.createRadialGradient(pitch.left + 32, pitch.cy, 8, pitch.left + 32, pitch.cy, 72);
  wearL.addColorStop(0, 'rgba(101, 163, 13, 0.10)');
  wearL.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wearL;
  ctx.fillRect(pitch.left, pitch.cy - 80, 110, 160);

  const wearR = ctx.createRadialGradient(pitch.right - 32, pitch.cy, 8, pitch.right - 32, pitch.cy, 72);
  wearR.addColorStop(0, 'rgba(101, 163, 13, 0.10)');
  wearR.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wearR;
  ctx.fillRect(pitch.right - 110, pitch.cy - 80, 110, 160);

  // Overhead stadium illumination gradient.
  const sheen = ctx.createRadialGradient(pitch.cx, pitch.cy, 40, pitch.cx, pitch.cy, 640);
  sheen.addColorStop(0, 'rgba(134, 239, 172, 0.10)');
  sheen.addColorStop(0.55, 'rgba(34, 197, 94, 0.02)');
  sheen.addColorStop(1, 'rgba(2, 6, 12, 0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(pitch.left - 8, pitch.top - 8, pitch.width + 16, pitch.height + 16);

  // Subtle center pitch crest watermark.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 46, 0, Math.PI * 2);
  ctx.stroke();
  line(ctx, pitch.cx - 30, pitch.cy, pitch.cx + 30, pitch.cy);

  // Chalk pitch markings.
  ctx.strokeStyle = 'rgba(244, 250, 246, 0.90)';
  ctx.fillStyle = 'rgba(244, 250, 246, 0.90)';
  ctx.lineWidth = 2.3;
  ctx.strokeRect(pitch.left, pitch.top, pitch.width, pitch.height);
  line(ctx, pitch.cx, pitch.top, pitch.cx, pitch.bottom);
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pitch.cx, pitch.cy, 4.2, 0, Math.PI * 2);
  ctx.fill();

  const boxW = 158;
  const boxH = 316;
  const sixW = 54;
  const sixH = 188;
  const spotDist = 110;
  const arcR = 74;
  const arcSpan = Math.acos((boxW - spotDist) / arcR);

  [
    { edge: pitch.left, dir: 1, a0: -arcSpan, a1: arcSpan },
    { edge: pitch.right, dir: -1, a0: Math.PI - arcSpan, a1: Math.PI + arcSpan },
  ].forEach(({ edge, dir, a0, a1 }) => {
    const bx = dir > 0 ? edge : edge - boxW;
    const sx = dir > 0 ? edge : edge - sixW;
    ctx.strokeRect(bx, pitch.cy - boxH * 0.5, boxW, boxH);
    ctx.strokeRect(sx, pitch.cy - sixH * 0.5, sixW, sixH);
    ctx.beginPath();
    ctx.arc(edge + dir * spotDist, pitch.cy, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(edge + dir * spotDist, pitch.cy, arcR, a0, a1);
    ctx.stroke();
  });

  // Corner quarter-arcs.
  [
    [pitch.left, pitch.top, 0, Math.PI * 0.5],
    [pitch.right, pitch.top, Math.PI * 0.5, Math.PI],
    [pitch.right, pitch.bottom, Math.PI, Math.PI * 1.5],
    [pitch.left, pitch.bottom, Math.PI * 1.5, Math.PI * 2],
  ].forEach(([cx, cy, a0, a1]) => {
    ctx.strokeStyle = 'rgba(244, 250, 246, 0.90)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 16, a0, a1);
    ctx.stroke();
  });

  // Technical dugouts along top apron.
  drawDugout(ctx, pitch.cx - 142, pitch.top - 12, 74, 10, teams[0], 'HOME BENCH');
  drawDugout(ctx, pitch.cx + 68, pitch.top - 12, 74, 10, teams[1], 'AWAY BENCH');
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

function drawCornerFlags(ctx, pitch, teams, time) {
  const corners = [
    [pitch.left, pitch.top, 1, teams[0].jersey],
    [pitch.right, pitch.top, -1, teams[1].jersey],
    [pitch.right, pitch.bottom, -1, teams[1].jersey],
    [pitch.left, pitch.bottom, 1, teams[0].jersey],
  ];
  for (let i = 0; i < corners.length; i += 1) {
    const [cx, cy, dir, col] = corners[i];
    const flutter = Math.sin(time * 7.5 + i * 1.9) * 1.6;
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1.8;
    line(ctx, cx, cy, cx, cy - 13);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx + dir * 9, cy - 10 + flutter);
    ctx.lineTo(cx, cy - 6.5);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCrowd(ctx, excitement, time, isGoal) {
  if (!cachedCrowd) return;
  const amp = clampVal(excitement, 0, 1.5) * 5.8 + (isGoal ? 2.8 : 0);
  const spd = 11.5 + excitement * 7.5;
  for (let i = 0; i < cachedCrowd.length; i += 1) {
    const s = cachedCrowd[i];
    const dy = amp > 0.05 ? -Math.abs(Math.sin(time * spd + s.phase)) * amp : Math.sin(time * 1.4 + s.phase) * 0.45;
    const x = s.x;
    const y = s.y + dy;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(x, y + 2, 3.7 * s.scale, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(x, y - 1.4, 2.0 * s.scale, 0, Math.PI * 2);
    ctx.fill();
    if (s.hasScarf && excitement > 0.22) {
      const sway = Math.sin(time * 15 + s.phase) * 4;
      ctx.strokeStyle = s.teamTint;
      ctx.lineWidth = 2.0;
      line(ctx, x - 3 + sway * 0.3, y - 6, x + 4 + sway, y - 7.5);
    }
    // Dynamic camera flash stars during exciting shots & goals.
    if (excitement > 0.32 && ((i + Math.floor(time * 10)) % 53 === 0)) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath();
      ctx.arc(x, y - 2, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1;
      line(ctx, x - 5, y - 2, x + 5, y - 2);
      line(ctx, x, y - 7, x, y + 3);
      ctx.restore();
    }
  }
}

function drawLedBoards(ctx, pitch, teams, time, excitement, goalTeam) {
  const pulse = 0.55 + 0.45 * Math.sin(time * 3.4);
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
      drawText(
        ctx,
        hitGoal ? `GOAL!  •  ${teams[goalTeam].short}` : slot.text,
        sx + segW * 0.5,
        y + 6.5,
        800,
        7.5,
        accent
      );
    }
  };
  drawRow(pitch.top - 23);
  drawRow(pitch.bottom + 11);
}

function drawFloodlights(ctx, pitch, time) {
  const towers = [
    [26, 26, pitch.left + 220, pitch.top + 145, 'rgba(254, 243, 199, 0.10)'],
    [1254, 26, pitch.right - 220, pitch.top + 145, 'rgba(224, 242, 254, 0.10)'],
    [26, 694, pitch.left + 220, pitch.bottom - 145, 'rgba(254, 243, 199, 0.08)'],
    [1254, 694, pitch.right - 220, pitch.bottom - 145, 'rgba(224, 242, 254, 0.08)'],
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
    grad.addColorStop(0, `rgba(255, 252, 240, ${0.15 * shimmer})`);
    grad.addColorStop(0.45, col);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x + nx * 12, y + ny * 12);
    ctx.lineTo(tx + nx * 180, ty + ty * 0 + ny * 180);
    ctx.lineTo(tx - nx * 180, ty - ny * 180);
    ctx.lineTo(x - nx * 12, y - ny * 12);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.shadowColor = '#fef9c3';
    ctx.shadowBlur = 16;
    fillRoundRect(ctx, -11, -13, 22, 26, 4, '#1e293b');
    strokeRoundRect(ctx, -11, -13, 22, 26, 4, '#94a3b8', 1.2);
    ctx.fillStyle = '#fffbeb';
    for (let r = -7; r <= 7; r += 7) {
      for (let c = -5; c <= 5; c += 5) {
        ctx.beginPath();
        ctx.arc(c, r, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

function getGoalGeom(pitch, goal, side) {
  const isLeft = side === 'left' || side === 0;
  const lineX = isLeft ? pitch.left : pitch.right;
  const backX = isLeft ? pitch.left - goal.width : pitch.right + goal.width;
  const slant = isLeft ? -4 : 4;
  return { isLeft, lineX, backX, topY: goal.top, botY: goal.bottom, backTopY: goal.top + 6, backBotY: goal.bottom - 6, slant };
}

/**
 * Draw either the back frame & rippling net ('back') or metallic posts & crossbar ('front').
 */
export function drawGoalFrame(ctx, pitch, goal, side, ripple, time, teamColor, layer = 'back') {
  const g = getGoalGeom(pitch, goal, side);
  ctx.save();

  if (layer === 'back') {
    const rip = clampVal(ripple || 0, 0, 1);
    const bulge = rip * 9 * (g.isLeft ? -1 : 1) * (0.65 + 0.35 * Math.sin(time * 28));

    const shade = ctx.createLinearGradient(g.lineX, 0, g.backX, 0);
    shade.addColorStop(0, 'rgba(3, 8, 18, 0.28)');
    shade.addColorStop(1, 'rgba(3, 8, 18, 0.62)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(g.lineX, g.topY);
    ctx.lineTo(g.backX + g.slant + bulge, g.backTopY);
    ctx.lineTo(g.backX + g.slant + bulge, g.backBotY);
    ctx.lineTo(g.lineX, g.botY);
    ctx.closePath();
    ctx.fill();

    // Support stanchions.
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 2.6;
    line(ctx, g.lineX, g.topY, g.backX + g.slant, g.backTopY);
    line(ctx, g.lineX, g.botY, g.backX + g.slant, g.backBotY);
    line(ctx, g.backX + g.slant, g.backTopY, g.backX + g.slant, g.backBotY);

    // Tight taut net mesh with wave displacement on goal impact.
    ctx.strokeStyle = rip > 0.1 ? `rgba(255, 255, 255, ${0.42 + rip * 0.32})` : 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 0.95;
    for (let i = 1; i <= 5; i += 1) {
      const t = i / 6;
      const bx = lerpVal(g.lineX, g.backX + g.slant, t);
      const top = lerpVal(g.topY, g.backTopY, t);
      const bot = lerpVal(g.botY, g.backBotY, t);
      ctx.beginPath();
      ctx.moveTo(bx, top);
      ctx.quadraticCurveTo(bx + bulge * t, (top + bot) * 0.5, bx, bot);
      ctx.stroke();
    }
    for (let j = 1; j <= 10; j += 1) {
      const s = j / 11;
      const fy = lerpVal(g.topY, g.botY, s);
      const by = lerpVal(g.backTopY, g.backBotY, s);
      const wave = Math.sin(time * 24 + j) * rip * 5;
      line(ctx, g.lineX, fy, g.backX + g.slant + bulge * 0.85, by + wave);
    }

    // Subtle colored stanchion anchor ribbon.
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.72;
    line(ctx, g.backX + g.slant, g.backTopY + 12, g.backX + g.slant, g.backBotY - 12);
  } else {
    // Metallic front goal posts + elevated crossbar shadow & highlight.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    line(ctx, g.lineX + 2, g.topY + 2, g.lineX + 2, g.botY + 2);

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    line(ctx, g.lineX, g.topY, g.lineX, g.botY);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    line(ctx, g.lineX - (g.isLeft ? 1 : -1), g.topY + 2, g.lineX - (g.isLeft ? 1 : -1), g.botY - 2);

    [g.topY, g.botY].forEach((py) => {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(g.lineX, py, 6.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(g.lineX, py, 4.8, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}

/**
 * Render cached stadium + pitch backdrop plus live crowd, LED boards, corner flags, and floodlights.
 */
export function drawStadiumAndPitch(ctx, world, pitch, goal, teams, time, excitement, goalTeam, isGoal) {
  const backdrop = getBackdropCanvas(pitch, goal, teams);
  if (backdrop) ctx.drawImage(backdrop, 0, 0);
  else drawStaticStadiumAndPitch(ctx, pitch, goal, teams);

  drawCornerFlags(ctx, pitch, teams, time);
  drawCrowd(ctx, excitement, time, isGoal);
  drawLedBoards(ctx, pitch, teams, time, excitement, goalTeam);
  drawFloodlights(ctx, pitch, time);
}
