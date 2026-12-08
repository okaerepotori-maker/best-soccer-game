// Scene compositor for Pitchcraft: Floodlight Cup (1280x720 broadcast frame).

import { drawBroadcastHud, drawPhaseOverlay, getButtonRects } from './hud.js';
import { drawBallAndTrail, drawParticles, drawPlayers, drawTacticalOverlays } from './sprites.js';
import { clampVal, drawGoalFrame, drawStadiumAndPitch } from './stadium.js';

const DEFAULT_PITCH = { x: 110, y: 92, width: 1060, height: 556, cx: 640, cy: 370, left: 110, right: 1170, top: 92, bottom: 648 };
const DEFAULT_GOAL = { width: 42, height: 156, top: 292, bottom: 448, crossZ: 34 };
const DEFAULT_TEAMS = [
  { id: 0, name: 'SOLARIS FC', short: 'SOL', jersey: '#f59e0b', accent: '#dc2626', trim: '#fef3c7', shorts: '#1e293b', gk: '#10b981', score: 0 },
  { id: 1, name: 'VESPERA UTD', short: 'VES', jersey: '#38bdf8', accent: '#1d4ed8', trim: '#e0f2fe', shorts: '#0f172a', gk: '#f43f5e', score: 0 },
];

export { getButtonRects };

function resolvePitch(world) {
  const p = world?.pitch || {};
  const x = Number.isFinite(p.x) ? p.x : Number.isFinite(p.left) ? p.left : DEFAULT_PITCH.x;
  const y = Number.isFinite(p.y) ? p.y : Number.isFinite(p.top) ? p.top : DEFAULT_PITCH.y;
  const width = Number.isFinite(p.width) ? p.width : Number.isFinite(p.right) ? p.right - x : DEFAULT_PITCH.width;
  const height = Number.isFinite(p.height) ? p.height : Number.isFinite(p.bottom) ? p.bottom - y : DEFAULT_PITCH.height;
  return {
    x,
    y,
    width,
    height,
    left: x,
    right: x + width,
    top: y,
    bottom: y + height,
    cx: Number.isFinite(p.cx) ? p.cx : x + width * 0.5,
    cy: Number.isFinite(p.cy) ? p.cy : y + height * 0.5,
  };
}

function resolveGoal(world, pitch) {
  const g = world?.goal || {};
  const width = Number.isFinite(g.width) ? g.width : DEFAULT_GOAL.width;
  const height = Number.isFinite(g.height) ? g.height : DEFAULT_GOAL.height;
  const top = Number.isFinite(g.top) ? g.top : pitch.cy - height * 0.5;
  return {
    width,
    height,
    top,
    bottom: Number.isFinite(g.bottom) ? g.bottom : top + height,
    crossZ: Number.isFinite(g.crossZ) ? g.crossZ : DEFAULT_GOAL.crossZ,
  };
}

function resolveTeams(world) {
  const raw = Array.isArray(world?.teams) ? world.teams : [];
  const scores = Array.isArray(world?.score) ? world.score : null;
  return [0, 1].map((idx) => {
    const def = DEFAULT_TEAMS[idx];
    const src = raw[idx] || {};
    const score = Number.isFinite(src.score) ? src.score : Number.isFinite(scores?.[idx]) ? scores[idx] : 0;
    return {
      id: idx,
      name: String(src.name ?? def.name),
      short: String(src.short ?? src.abbr ?? def.short),
      jersey: src.jersey ?? def.jersey,
      accent: src.accent ?? def.accent,
      trim: src.trim ?? src.jerseyAlt ?? def.trim,
      shorts: src.shorts ?? def.shorts,
      gk: src.gk ?? src.gkJersey ?? def.gk,
      score,
    };
  });
}

function getWorldTime(world) {
  if (Number.isFinite(world?.time)) return world.time;
  if (Number.isFinite(world?.elapsed)) return world.elapsed;
  if (Number.isFinite(world?.tick)) return world.tick / 60;
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
}

/**
 * Render one complete 1280x720 broadcast frame onto ctx.
 */
export function renderMatch(ctx, world, inputState = {}) {
  if (!ctx) return;
  const pitch = resolvePitch(world);
  const goal = resolveGoal(world, pitch);
  const teams = resolveTeams(world);
  const time = getWorldTime(world);
  const rects = getButtonRects(world);

  const isGoal = String(world?.phase ?? '').toLowerCase() === 'goal';
  const excitement = isGoal ? Math.max(0.95, Number(world?.crowdExcitement ?? 0)) : Number(world?.crowdExcitement ?? 0);
  const rippleL = Array.isArray(world?.netRipple) ? Number(world.netRipple[0] ?? 0) : 0;
  const rippleR = Array.isArray(world?.netRipple) ? Number(world.netRipple[1] ?? 0) : 0;
  const goalTeam = isGoal ? (Number(world?.goalTeam ?? 0) === 1 ? 1 : 0) : null;

  ctx.save();
  const shake = clampVal(Number(world?.cameraShake ?? 0), 0, 12);
  if (shake > 0.1) {
    ctx.translate(Math.sin(time * 57) * shake, Math.cos(time * 63) * shake * 0.7);
  }

  drawStadiumAndPitch(ctx, world, pitch, goal, teams, time, excitement, goalTeam, isGoal);
  drawGoalFrame(ctx, pitch, goal, 'left', rippleL, time, teams[0].jersey, 'back');
  drawGoalFrame(ctx, pitch, goal, 'right', rippleR, time, teams[1].jersey, 'back');

  drawTacticalOverlays(ctx, world, teams, time);
  drawPlayers(ctx, world, teams, time);

  if (Number(world?.ball?.z ?? 0) < goal.crossZ) {
    drawBallAndTrail(ctx, world, teams, time);
    drawGoalFrame(ctx, pitch, goal, 'left', rippleL, time, teams[0].jersey, 'front');
    drawGoalFrame(ctx, pitch, goal, 'right', rippleR, time, teams[1].jersey, 'front');
  } else {
    drawGoalFrame(ctx, pitch, goal, 'left', rippleL, time, teams[0].jersey, 'front');
    drawGoalFrame(ctx, pitch, goal, 'right', rippleR, time, teams[1].jersey, 'front');
    drawBallAndTrail(ctx, world, teams, time);
  }

  drawParticles(ctx, world);
  drawBroadcastHud(ctx, world, teams, inputState, time, rects);
  drawPhaseOverlay(ctx, world, teams, time, rects);
  ctx.restore();
}
