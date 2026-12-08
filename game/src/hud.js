// Broadcast HUD: top scorebug, tactical stance pills, live commentary, goal banner, and match overlays.

import { TACTICAL_STANCES } from './config.js';
import {
  MONO_FONT,
  UI_FONT,
  clampVal,
  drawText,
  fillRoundRect,
  fontStr,
  line,
  roundedRectPath,
  strokeRoundRect,
} from './stadium.js';

const CANVAS_W = 1280;
const CANVAS_H = 720;

export function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function formatMatchMinute(elapsedSec) {
  const s = Math.max(0, Math.round(elapsedSec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/**
 * Return interactive button rectangles in 1280x720 canvas coordinates for hit testing.
 */
export function getButtonRects(world = {}) {
  const phase = String(world?.phase ?? 'playing').toLowerCase();
  const isPlayingHud = phase !== 'title' && phase !== 'paused' && phase !== 'fulltime';
  const rect = (x, y, w, h, label, active) => ({ x, y, w, h, width: w, height: h, label, active });

  const mute = rect(908, 13, 68, 36, 'Sound', true);
  const kickoff = rect(460, 522, 360, 52, 'Kick Off', phase === 'title');
  const rematch = rect(460, 558, 360, 48, 'Play Again', phase === 'fulltime');

  return {
    mute,
    sound: mute,
    kickoff,
    play: kickoff,
    rematch,
    playAgain: rematch,
    resume: rect(446, 378, 184, 48, 'Resume', phase === 'paused'),
    restart: rect(650, 378, 184, 48, 'Restart', phase === 'paused'),
    stanceBalanced: rect(248, 685, 76, 22, 'Balanced', isPlayingHud),
    stancePress: rect(328, 685, 84, 22, 'High Press', isPlayingHud),
    stanceCounter: rect(416, 685, 76, 22, 'Counter', isPlayingHud),
  };
}

function drawTeamCrest(ctx, cx, cy, team, isHome, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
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
    ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = team.accent || team.trim;
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3;
      line(ctx, Math.cos(a) * 8.2, Math.sin(a) * 8.2, Math.cos(a) * 11.4, Math.sin(a) * 11.4);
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
  ctx.shadowColor = `rgba(251, 191, 36, ${0.26 + pulse * 0.24})`;
  ctx.shadowBlur = 16 + pulse * 8;
  fillRoundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12, grad);
  ctx.shadowBlur = 0;
  strokeRoundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12, '#fef3c7', 1.4);
  drawText(ctx, label, btn.x + btn.w * 0.5, btn.y + btn.h * 0.52, 900, 17.5, '#090e1a');
}

function readStatPair(stats, k1, k2, fbA = 0, fbB = 0) {
  if (!stats) return [fbA, fbB];
  const node = stats[k1] ?? (k2 ? stats[k2] : undefined);
  if (Array.isArray(node)) return [Number(node[0] ?? fbA), Number(node[1] ?? fbB)];
  if (node && typeof node === 'object') return [Number(node.home ?? node[0] ?? fbA), Number(node.away ?? node[1] ?? fbB)];
  return [fbA, fbB];
}

function extractStats(world) {
  const s = world?.stats || {};
  let [possH, possA] = readStatPair(s, 'possession', 'possessionTime', 50, 50);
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
  const [compH, compA] = readStatPair(s, 'passesCompleted', null, passH, passA);
  const [tackH, tackA] = readStatPair(s, 'tackles', null, 0, 0);
  const [xgH, xgA] = readStatPair(s, 'xg', null, 0, 0);
  return { possH, possA, shotsH, shotsA, sotH, sotA, passH, passA, compH, compA, tackH, tackA, xgH, xgA };
}

function drawScorebug(ctx, world, teams, clockStr, isMuted, rects) {
  ctx.save();
  // Competition badge left of scorebug.
  fillRoundRect(ctx, 248, 13, 136, 36, 8, 'rgba(7, 13, 25, 0.88)');
  strokeRoundRect(ctx, 248, 13, 136, 36, 8, 'rgba(255, 255, 255, 0.14)', 1);
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(264, 31, 3.5, 0, Math.PI * 2);
  ctx.fill();
  drawText(ctx, 'FLOODLIGHT CUP', 274, 31.5, 800, 10.5, '#e2e8f0', 'left');

  // Main broadcast scorebug.
  const sx = 392;
  const sy = 10;
  const sw = 508;
  const sh = 42;
  fillRoundRect(ctx, sx, sy, sw, sh, 10, 'rgba(8, 14, 28, 0.93)');
  strokeRoundRect(ctx, sx, sy, sw, sh, 10, 'rgba(255, 255, 255, 0.2)', 1.1);
  fillRoundRect(ctx, sx + 3, sy + 4, 6, sh - 8, 3, teams[0].jersey);
  fillRoundRect(ctx, sx + sw - 9, sy + 4, 6, sh - 8, 3, teams[1].jersey);

  drawTeamCrest(ctx, sx + 26, sy + 21, teams[0], true, 0.56);
  drawText(ctx, teams[0].short, sx + 44, sy + 21.5, 800, 15, '#f8fafc', 'left');
  drawText(ctx, String(teams[0].score), sx + 148, sy + 22, 900, 23, teams[0].trim, 'center', MONO_FONT);

  const secsLeft = Number(world?.clockRemaining ?? world?.clock ?? 0);
  const halfLabel = secsLeft <= 60 ? '2ND HALF' : '1ST HALF';
  fillRoundRect(ctx, sx + 178, sy + 4, 152, sh - 8, 7, 'rgba(15, 23, 42, 0.98)');
  strokeRoundRect(ctx, sx + 178, sy + 4, 152, sh - 8, 7, 'rgba(255, 255, 255, 0.12)', 0.9);
  drawText(ctx, halfLabel, 646, sy + 12.5, 800, 7.8, '#94a3b8');
  drawText(ctx, clockStr, 646, sy + 27.5, 900, 16.5, secsLeft > 0 && secsLeft <= 15 ? '#fbbf24' : '#f8fafc', 'center', MONO_FONT);

  drawText(ctx, String(teams[1].score), sx + sw - 148, sy + 22, 900, 23, teams[1].trim, 'center', MONO_FONT);
  drawText(ctx, teams[1].short, sx + sw - 44, sy + 21.5, 800, 15, '#f8fafc', 'right');
  drawTeamCrest(ctx, sx + sw - 26, sy + 21, teams[1], false, 0.56);

  // Subtle momentum / possession strip tucked directly beneath the scorebug.
  const mom = clampVal(Number(world?.momentum ?? 0), -1, 1);
  const barX = 486;
  const barY = 55;
  const barW = 320;
  fillRoundRect(ctx, barX, barY, barW, 5, 2.5, 'rgba(15, 23, 42, 0.85)');
  const split = barW * (0.5 + mom * 0.35);
  fillRoundRect(ctx, barX, barY, split - 1, 5, 2.5, teams[0].jersey);
  fillRoundRect(ctx, barX + split + 1, barY, barW - split - 1, 5, 2.5, teams[1].jersey);

  // Mute button [M].
  const m = rects.mute;
  fillRoundRect(ctx, m.x, m.y, m.w, m.h, 8, isMuted ? 'rgba(30, 41, 59, 0.84)' : 'rgba(7, 13, 25, 0.88)');
  strokeRoundRect(ctx, m.x, m.y, m.w, m.h, 8, isMuted ? 'rgba(244, 63, 94, 0.45)' : 'rgba(56, 189, 248, 0.38)', 1);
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

function drawBottomBar(ctx, world, inputState, rects, teams) {
  const bx = 46;
  const by = 680;
  const bw = 1188;
  const bh = 32;
  ctx.save();
  fillRoundRect(ctx, bx, by, bw, bh, 8, 'rgba(6, 12, 24, 0.88)');
  strokeRoundRect(ctx, bx, by, bw, bh, 8, 'rgba(255, 255, 255, 0.14)', 0.9);

  // Active player pill & live stamina meter.
  const active = world?.players?.[world?.activePlayerId ?? 4];
  if (active) {
    const stam = clampVal(Number(active.stamina ?? 1), 0, 1);
    fillRoundRect(ctx, bx + 6, by + 5, 188, 22, 5, 'rgba(15, 23, 42, 0.95)');
    strokeRoundRect(ctx, bx + 6, by + 5, 188, 22, 5, 'rgba(245, 158, 11, 0.35)', 0.9);
    drawText(ctx, `#${active.num} ${active.name}`, bx + 14, by + 16.5, 800, 10, teams[0].trim, 'left');
    fillRoundRect(ctx, bx + 120, by + 12, 66, 7, 3.5, 'rgba(30, 41, 59, 0.95)');
    const stCol = stam > 0.5 ? '#22c55e' : stam > 0.24 ? '#f59e0b' : '#ef4444';
    fillRoundRect(ctx, bx + 121, by + 13, Math.max(4, 64 * stam), 5, 2.5, stCol);
  }

  // Clickable Tactical Stance pills [1] BALANCED, [2] HIGH PRESS, [3] COUNTER.
  const activeStance = world?.tactics?.[0] || 'balanced';
  const stances = [
    [rects.stanceBalanced, '1', 'BALANCED', 'balanced'],
    [rects.stancePress, '2', 'HIGH PRESS', 'press'],
    [rects.stanceCounter, '3', 'COUNTER', 'counter'],
  ];
  for (let i = 0; i < stances.length; i += 1) {
    const [r, key, label, id] = stances[i];
    const on = activeStance === id;
    fillRoundRect(ctx, r.x, r.y, r.w, r.h, 5, on ? 'rgba(245, 158, 11, 0.24)' : 'rgba(15, 23, 42, 0.9)');
    strokeRoundRect(ctx, r.x, r.y, r.w, r.h, 5, on ? '#fbbf24' : 'rgba(148, 163, 184, 0.22)', on ? 1.2 : 0.8);
    drawText(ctx, `[${key}] ${label}`, r.x + r.w * 0.5, r.y + r.h * 0.52, 800, 8.8, on ? '#fef3c7' : '#94a3b8');
  }

  // Compact controls strip.
  const items = [
    ['WASD', 'Move'],
    ['SPACE', 'Pass/Tackle'],
    ['Q', 'Through'],
    ['SHIFT', 'Shoot'],
    ['F', 'Press'],
    ['E', 'Switch'],
    ['R', 'Sprint'],
  ];
  let cursor = 504;
  const cy = by + bh * 0.52;
  for (let i = 0; i < items.length; i += 1) {
    const [key, label] = items[i];
    ctx.font = fontStr(800, 9, MONO_FONT);
    const kw = ctx.measureText(key).width + 8;
    fillRoundRect(ctx, cursor, cy - 8, kw, 16, 4, 'rgba(30, 41, 59, 0.95)');
    strokeRoundRect(ctx, cursor, cy - 8, kw, 16, 4, 'rgba(148, 163, 184, 0.24)', 0.8);
    drawText(ctx, key, cursor + kw * 0.5, cy + 0.3, 800, 9, '#fde68a', 'center', MONO_FONT);
    cursor += kw + 4;
    drawText(ctx, label, cursor, cy + 0.3, 600, 10, '#cbd5e1', 'left');
    cursor += ctx.measureText(label).width + 10;
  }

  // Live commentary / shot state callout on right.
  const charging = Number(world?.shotCharge ?? 0) > 0.05 || inputState?.charging;
  const msg = charging
    ? 'RELEASE TO STRIKE!'
    : world?.teamPressActive
      ? 'TEAM PRESS ACTIVE'
      : world?.commentaryTimer > 0 && world?.commentary
        ? world.commentary
        : 'FLOODLIGHT CUP LIVE';
  const msgCol = charging ? '#fb923c' : world?.teamPressActive ? '#fbbf24' : '#38bdf8';
  drawText(ctx, msg, bx + bw - 12, cy + 0.3, 800, 10, msgCol, 'right');
  ctx.restore();
}

function drawGoalBanner(ctx, world, teams, time) {
  const teamIdx = Number(world?.goalTeam ?? 0) === 1 ? 1 : 0;
  const team = teams[teamIdx];
  const latest = Array.isArray(world?.goalLog) && world.goalLog.length > 0
    ? world.goalLog[world.goalLog.length - 1]
    : null;
  const scorer = String(latest?.scorer ?? world?.goalScorerName ?? team.name).toUpperCase();
  const numTag = latest?.scorerNum ? `#${latest.scorerNum}` : '';
  const assistPart = latest?.assist ? `ASSIST: ${latest.assist}` : 'UNASSISTED';
  const speedPart = latest?.speedKmh ? `${latest.speedKmh} KM/H` : 'CLINICAL FINISH';
  const cornerPart = latest?.topCorner ? 'TOP CORNER' : 'LOW DRIVE';

  const bx = 240;
  const by = 102;
  const bw = 800;
  const bh = 96;

  ctx.save();
  ctx.shadowColor = team.jersey;
  ctx.shadowBlur = 24;
  fillRoundRect(ctx, bx, by, bw, bh, 14, 'rgba(7, 13, 26, 0.92)');
  ctx.shadowBlur = 0;
  strokeRoundRect(ctx, bx, by, bw, bh, 14, team.jersey, 2.2);
  fillRoundRect(ctx, bx + 4, by + 4, 16, bh - 8, 8, team.jersey);
  fillRoundRect(ctx, bx + bw - 20, by + 4, 16, bh - 8, 8, team.jersey);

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

  drawText(ctx, 'GOAL!', 640, by + 32, 'italic 900', 42, team.trim);
  drawText(ctx, `${team.name}   •   ${scorer} ${numTag}`, 640, by + 64, 800, 15.5, '#f8fafc');
  drawText(ctx, `${assistPart}   •   ${speedPart}   •   ${cornerPart}`, 640, by + 83, 700, 11, team.jersey);
  ctx.restore();
}

function drawTitleOverlay(ctx, teams, time, rects) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 9, 19, 0.56)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const cardX = 295;
  const cardY = 98;
  const cardW = 690;
  fillRoundRect(ctx, cardX, cardY, cardW, 504, 18, 'rgba(8, 15, 29, 0.92)');
  strokeRoundRect(ctx, cardX, cardY, cardW, 504, 18, 'rgba(255, 255, 255, 0.18)', 1.4);

  const bar = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
  bar.addColorStop(0, teams[0].jersey);
  bar.addColorStop(0.5, '#f8fafc');
  bar.addColorStop(1, teams[1].jersey);
  fillRoundRect(ctx, cardX + 24, cardY + 2, cardW - 48, 4, 2, bar);

  fillRoundRect(ctx, 480, cardY + 22, 320, 24, 12, 'rgba(30, 41, 59, 0.85)');
  strokeRoundRect(ctx, 480, cardY + 22, 320, 24, 12, 'rgba(251, 191, 36, 0.35)', 1);
  drawText(ctx, '5v5 TACTICAL SOCCER  //  NIGHT ARENA', 640, cardY + 34.5, 800, 11, '#fde68a');

  const tg = ctx.createLinearGradient(460, cardY + 58, 820, cardY + 118);
  tg.addColorStop(0, '#ffffff');
  tg.addColorStop(1, '#cbd5e1');
  drawText(ctx, 'PITCHCRAFT', 640, cardY + 94, 900, 54, 'rgba(0, 0, 0, 0.45)');
  drawText(ctx, 'PITCHCRAFT', 640, cardY + 91, 900, 54, tg);
  drawText(ctx, 'FLOODLIGHT CUP', 640, cardY + 129, 800, 19, '#fbbf24');

  fillRoundRect(ctx, cardX + 44, cardY + 152, cardW - 88, 72, 12, 'rgba(15, 23, 42, 0.80)');
  strokeRoundRect(ctx, cardX + 44, cardY + 152, cardW - 88, 72, 12, 'rgba(255, 255, 255, 0.10)', 1);
  drawTeamCrest(ctx, cardX + 94, cardY + 188, teams[0], true);
  drawText(ctx, teams[0].name, cardX + 124, cardY + 179, 900, 17, '#f8fafc', 'left');
  drawText(ctx, 'HOME  •  ATTACKING RIGHT', cardX + 124, cardY + 199, 700, 11, teams[0].jersey, 'left');

  fillRoundRect(ctx, 618, cardY + 174, 44, 28, 7, 'rgba(30, 41, 59, 0.95)');
  drawText(ctx, 'VS', 640, cardY + 189, 900, 13, '#94a3b8');

  drawTeamCrest(ctx, cardX + cardW - 94, cardY + 188, teams[1], false);
  drawText(ctx, teams[1].name, cardX + cardW - 124, cardY + 179, 900, 17, '#f8fafc', 'right');
  drawText(ctx, 'AWAY  •  ATTACKING LEFT', cardX + cardW - 124, cardY + 199, 700, 11, teams[1].jersey, 'right');

  fillRoundRect(ctx, cardX + 44, cardY + 240, cardW - 88, 164, 12, 'rgba(11, 18, 33, 0.86)');
  strokeRoundRect(ctx, cardX + 44, cardY + 240, cardW - 88, 164, 12, 'rgba(255, 255, 255, 0.09)', 1);
  [
    ['WASD / ARROWS', 'Move & Aim Dribble (Mouse Optional)'],
    ['SPACE / L-CLICK', 'Pass (In Possession) / Slide Tackle'],
    ['Q  •  SHIFT / R-CLICK', 'Through Ball  •  Hold for Rising Power Shot'],
    ['F  •  E  •  R', 'Team Press  •  Switch Player  •  Sprint'],
    ['1 / 2 / 3  •  P  •  M', 'Tactical Stance  •  Pause  •  Mute'],
  ].forEach(([k, desc], i) => {
    const ry = cardY + 262 + i * 29;
    fillRoundRect(ctx, cardX + 66, ry - 10, 166, 22, 5, 'rgba(30, 41, 59, 0.98)');
    strokeRoundRect(ctx, cardX + 66, ry - 10, 166, 22, 5, 'rgba(148, 163, 184, 0.25)', 0.9);
    drawText(ctx, k, cardX + 149, ry + 1.5, 800, 10.5, '#fde68a', 'center', MONO_FONT);
    drawText(ctx, desc, cardX + 248, ry + 1.5, 600, 13, '#e2e8f0', 'left');
  });

  drawCtaButton(ctx, rects.kickoff, 'KICK OFF   [ENTER / CLICK]', time);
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
  const secs = formatClock(world?.clockRemaining ?? world?.clock ?? 0);
  drawText(ctx, `${teams[0].short}  ${teams[0].score}  -  ${teams[1].score}  ${teams[1].short}    •    ${secs} REMAINING`, 640, py + 106, 700, 15, '#cbd5e1');

  const r = rects.resume;
  fillRoundRect(ctx, r.x, r.y, r.w, r.h, 10, '#10b981');
  strokeRoundRect(ctx, r.x, r.y, r.w, r.h, 10, '#a7f3d0', 1.2);
  drawText(ctx, '[P] RESUME', r.x + r.w * 0.5, r.y + r.h * 0.52, 900, 15, '#04140e');

  const s = rects.restart;
  fillRoundRect(ctx, s.x, s.y, s.w, s.h, 10, 'rgba(30, 41, 59, 0.95)');
  strokeRoundRect(ctx, s.x, s.y, s.w, s.h, 10, 'rgba(148, 163, 184, 0.35)', 1.2);
  drawText(ctx, '[R] RESTART', s.x + s.w * 0.5, s.y + s.h * 0.52, 900, 15, '#f8fafc');

  drawText(ctx, 'Press P or Enter to return to pitch  •  1/2/3 switches tactical stance', 640, py + 244, 600, 12, '#94a3b8');
  ctx.restore();
}

function drawComparisonBar(ctx, x, y, w, label, lTxt, rTxt, lVal, rVal, teams) {
  drawText(ctx, lTxt, x, y, 800, 12, teams[0].trim, 'left', MONO_FONT);
  drawText(ctx, label, x + w * 0.5, y, 700, 11, '#cbd5e1');
  drawText(ctx, rTxt, x + w, y, 800, 12, teams[1].trim, 'right', MONO_FONT);
  const by = y + 13;
  fillRoundRect(ctx, x, by, w, 7.5, 3.8, 'rgba(30, 41, 59, 0.92)');
  const sum = lVal + rVal;
  const split = clampVal(w * (sum <= 0 ? 0.5 : lVal / sum), 6, w - 6);
  fillRoundRect(ctx, x, by, split - 1.5, 7.5, 3.8, teams[0].jersey);
  fillRoundRect(ctx, x + split + 1.5, by, w - split - 1.5, 7.5, 3.8, teams[1].jersey);
}

function drawFulltimeOverlay(ctx, world, teams, time, rects) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 9, 19, 0.58)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const px = 265;
  const py = 74;
  const pw = 750;
  const ph = 558;
  fillRoundRect(ctx, px, py, pw, ph, 18, 'rgba(8, 15, 29, 0.93)');
  strokeRoundRect(ctx, px, py, pw, ph, 18, 'rgba(255, 255, 255, 0.18)', 1.4);

  const [hs, as] = [teams[0].score, teams[1].score];
  const win = hs > as ? 0 : as > hs ? 1 : -1;
  fillRoundRect(ctx, 495, py + 16, 290, 22, 11, 'rgba(30, 41, 59, 0.9)');
  drawText(ctx, 'FULL TIME  //  FLOODLIGHT CUP FINAL', 640, py + 27.5, 800, 10.5, '#94a3b8');

  const callout = win === 0 ? `${teams[0].name} LIFT THE CUP!` : win === 1 ? `${teams[1].name} TAKE THE CUP!` : 'FLOODLIGHT CUP DRAW!';
  drawText(ctx, callout, 640, py + 62, 900, 28, win >= 0 ? teams[win].jersey : '#e2e8f0');

  fillRoundRect(ctx, px + 40, py + 86, pw - 80, 66, 12, 'rgba(15, 23, 42, 0.88)');
  strokeRoundRect(ctx, px + 40, py + 86, pw - 80, 66, 12, 'rgba(255, 255, 255, 0.10)', 1);
  drawTeamCrest(ctx, px + 88, py + 119, teams[0], true);
  drawText(ctx, teams[0].name, px + 118, py + 119, 800, 16.5, '#f8fafc', 'left');
  drawTeamCrest(ctx, px + pw - 88, py + 119, teams[1], false);
  drawText(ctx, teams[1].name, px + pw - 118, py + 119, 800, 16.5, '#f8fafc', 'right');
  drawText(ctx, `${hs}  -  ${as}`, 640, py + 120, 900, 32, '#ffffff', 'center', MONO_FONT);

  // Scorers summary strip.
  const goalLog = Array.isArray(world?.goalLog) ? world.goalLog : [];
  const homeGoals = goalLog.filter((g) => g.team === 0).slice(0, 4).map((g) => `${formatMatchMinute(g.clockElapsed)} ${g.scorer}`).join('  ·  ') || '—';
  const awayGoals = goalLog.filter((g) => g.team === 1).slice(0, 4).map((g) => `${formatMatchMinute(g.clockElapsed)} ${g.scorer}`).join('  ·  ') || '—';
  drawText(ctx, homeGoals, px + 44, py + 168, 700, 10.5, teams[0].trim, 'left');
  drawText(ctx, 'SCORERS', 640, py + 168, 700, 9.5, '#64748b');
  drawText(ctx, awayGoals, px + pw - 44, py + 168, 700, 10.5, teams[1].trim, 'right');

  const st = extractStats(world);
  const sx = px + 56;
  const sw = pw - 112;
  drawComparisonBar(ctx, sx, py + 196, sw, 'POSSESSION', `${st.possH}%`, `${st.possA}%`, st.possH, st.possA, teams);
  drawComparisonBar(ctx, sx, py + 240, sw, 'EXPECTED GOALS (xG)', st.xgH.toFixed(2), st.xgA.toFixed(2), st.xgH, st.xgA, teams);
  drawComparisonBar(ctx, sx, py + 284, sw, 'SHOTS (ON TARGET)', `${st.shotsH} (${st.sotH})`, `${st.shotsA} (${st.sotA})`, st.shotsH, st.shotsA, teams);
  const accH = st.passH > 0 ? Math.min(100, Math.round((st.compH / st.passH) * 100)) : 0;
  const accA = st.passA > 0 ? Math.min(100, Math.round((st.compA / st.passA) * 100)) : 0;
  drawComparisonBar(ctx, sx, py + 328, sw, 'PASSES (ACCURACY)', `${st.passH} (${accH}%)`, `${st.passA} (${accA}%)`, st.passH, st.passA, teams);
  drawComparisonBar(ctx, sx, py + 372, sw, 'TACKLES WON', String(st.tackH), String(st.tackA), st.tackH, st.tackA, teams);

  // Man of the Match pill.
  const motmGoal = goalLog.find((g) => g.team === (win >= 0 ? win : 0)) || goalLog[0];
  const motmName = motmGoal ? `${motmGoal.scorer} #${motmGoal.scorerNum} (${teams[motmGoal.team].short})` : `DANTE #9 (${teams[0].short})`;
  fillRoundRect(ctx, 415, py + 416, 450, 28, 8, 'rgba(30, 41, 59, 0.88)');
  strokeRoundRect(ctx, 415, py + 416, 450, 28, 8, 'rgba(251, 191, 36, 0.35)', 1);
  drawText(ctx, `MAN OF THE MATCH  •  ${motmName}`, 640, py + 430.5, 800, 11.5, '#fde68a');

  drawCtaButton(ctx, rects.rematch, 'PLAY AGAIN   [ENTER / CLICK]', time);
  ctx.restore();
}

/**
 * Draw top broadcast scorebug and bottom live tactical bar during play.
 */
export function drawBroadcastHud(ctx, world, teams, inputState, time, rects) {
  const clockStr = formatClock(world?.clockRemaining ?? world?.clock ?? 0);
  drawScorebug(ctx, world, teams, clockStr, Boolean(inputState?.muted ?? world?.muted ?? false), rects);

  const phase = String(world?.phase ?? 'playing').toLowerCase();
  if (phase !== 'title' && phase !== 'paused' && phase !== 'fulltime') {
    if (phase === 'goal') {
      drawGoalBanner(ctx, world, teams, time);
    } else if (phase === 'kickoff') {
      const kt = teams[Number(world?.kickoffTeam ?? 0) === 1 ? 1 : 0];
      fillRoundRect(ctx, 518, 102, 244, 30, 8, 'rgba(7, 13, 26, 0.86)');
      strokeRoundRect(ctx, 518, 102, 244, 30, 8, kt.jersey, 1.4);
      drawText(ctx, `KICK OFF  •  ${kt.short}`, 640, 117.5, 800, 12, '#f8fafc');
    }
    drawBottomBar(ctx, world, inputState, rects, teams);
  }
}

/**
 * Draw modal phase overlays (title, paused, fulltime).
 */
export function drawPhaseOverlay(ctx, world, teams, time, rects) {
  const phase = String(world?.phase ?? 'playing').toLowerCase();
  if (phase === 'title') drawTitleOverlay(ctx, teams, time, rects);
  else if (phase === 'paused') drawPausedOverlay(ctx, world, teams, rects);
  else if (phase === 'fulltime') drawFulltimeOverlay(ctx, world, teams, time, rects);
}
