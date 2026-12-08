// Pitchcraft: Floodlight Cup — tactical stances, through-ball vision, second-man press, and momentum.

import { PITCH, TACTICAL_STANCES, TEAMS } from './config.js';
import { clamp, dist, dot, lerp, normalize, pointToSegmentDistSq } from './math.js';

export const TACTICAL_PRESETS = TACTICAL_STANCES;

/**
 * Resolve tactical stance profile for a team ('balanced' | 'press' | 'counter').
 */
export function getStanceProfile(stanceId) {
  return TACTICAL_STANCES[stanceId] || TACTICAL_STANCES.balanced;
}

/**
 * Compute shifted off-ball formation anchor respecting active tactical stance and ball position.
 */
export function computeFormationAnchor(world, player, stanceProfile, inPossession) {
  const team = TEAMS[player.team];
  const ball = world.ball;
  const ballProgress = ((ball.x - PITCH.cx) / (PITCH.width * 0.5)) * team.attackDir;
  const shiftDir = team.attackDir * stanceProfile.lineShift;

  if (inPossession) {
    const pushForward = player.role === 'DEF' ? shiftDir * 0.55 : shiftDir * 0.85;
    return {
      x: clamp(player.homeX + pushForward + team.attackDir * ballProgress * 45, PITCH.left + 48, PITCH.right - 48),
      y: clamp(lerp(player.homeY, ball.y, 0.25), PITCH.top + 38, PITCH.bottom - 38),
    };
  }

  const defShift = team.attackDir * clamp(ballProgress * 145 - 65, -175, 95) + shiftDir * 0.9;
  return {
    x: clamp(player.homeX + defShift, PITCH.left + 32, PITCH.right - 32),
    y: clamp(lerp(player.homeY, ball.y, 0.34), PITCH.top + 34, PITCH.bottom - 34),
  };
}

/**
 * Find the best forward-running teammate for a leading through-ball into open space.
 */
export function findThroughBallTarget(world, passer, dirX, dirY) {
  const team = TEAMS[passer.team];
  const aim = normalize(dirX, dirY);
  let bestTarget = null;
  let bestScore = -Infinity;
  let bestLeadX = passer.x;
  let bestLeadY = passer.y;

  for (let i = 0; i < world.players.length; i += 1) {
    const tm = world.players[i];
    if (tm.team !== passer.team || tm.id === passer.id || tm.role === 'GK') continue;

    const toTm = normalize(tm.x - passer.x, tm.y - passer.y);
    if (toTm.len < 24) continue;

    const align = aim.len > 0 ? dot(aim.x, aim.y, toTm.x, toTm.y) : toTm.x * team.attackDir;
    const forwardGain = ((tm.x - passer.x) * team.attackDir) / 240;

    // Lead further ahead into attacking space along team attackDir + teammate velocity.
    const leadStep = clamp(88 + toTm.len * 0.24, 72, 168);
    const leadX = clamp(
      tm.x + team.attackDir * leadStep + tm.vx * 0.28,
      PITCH.left + 28,
      PITCH.right - 28
    );
    const leadY = clamp(tm.y + tm.vy * 0.32, PITCH.top + 34, PITCH.bottom - 34);

    let minLaneDist = Infinity;
    let minSpaceDist = Infinity;
    for (let j = 0; j < world.players.length; j += 1) {
      const opp = world.players[j];
      if (opp.team === passer.team) continue;
      const dLane = Math.sqrt(pointToSegmentDistSq(opp.x, opp.y, passer.x, passer.y, leadX, leadY));
      if (dLane < minLaneDist) minLaneDist = dLane;
      const dSpace = dist(opp.x, opp.y, leadX, leadY);
      if (dSpace < minSpaceDist) minSpaceDist = dSpace;
    }

    const laneScore = clamp((minLaneDist - 14) / 70, 0, 1);
    const spaceScore = clamp((minSpaceDist - 24) / 96, 0, 1);
    const roleBoost = tm.role === 'FWD' ? 0.45 : tm.role === 'WING' ? 0.38 : 0.1;
    const score = align * 1.45 + forwardGain * 1.3 + laneScore * 0.85 + spaceScore * 0.75 + roleBoost;

    if (score > bestScore) {
      bestScore = score;
      bestTarget = tm;
      bestLeadX = leadX;
      bestLeadY = leadY;
    }
  }

  if (!bestTarget) return null;
  const leadDist = dist(passer.x, passer.y, bestLeadX, bestLeadY);
  const speed = clamp(470 + leadDist * 0.68, 500, 790);
  const vz = clamp(88 + leadDist * 0.14, 95, 138);
  return {
    type: 'through',
    target: bestTarget,
    targetId: bestTarget.id,
    leadX: bestLeadX,
    leadY: bestLeadY,
    speed,
    vz,
    power: clamp((speed - 450) / 340, 0.35, 1.0),
  };
}

/**
 * Select the closest non-GK, non-active teammate to double-team the opponent ball carrier.
 */
export function selectSecondManPresser(world, teamId, activePlayerId) {
  const ball = world.ball;
  let bestId = null;
  let bestDist = Infinity;

  for (let i = 0; i < world.players.length; i += 1) {
    const p = world.players[i];
    if (p.team !== teamId || p.role === 'GK' || p.id === activePlayerId || p.hasBall) continue;
    const d = dist(p.x, p.y, ball.x, ball.y);
    if (d < bestDist) {
      bestDist = d;
      bestId = p.id;
    }
  }
  return bestId;
}

/**
 * Compute smooth [-1..+1] match momentum from ball territory, possession, shots, and recent goals.
 */
export function computeMomentum(world) {
  const ballTerritory = clamp((world.ball.x - PITCH.cx) / (PITCH.width * 0.5), -1, 1) * 0.45;
  const p0 = world.stats?.possessionTime?.[0] || 0;
  const p1 = world.stats?.possessionTime?.[1] || 0;
  const pTotal = p0 + p1;
  const possDelta = pTotal > 1 ? ((p0 - p1) / pTotal) * 0.25 : 0;
  const xg0 = world.stats?.xg?.[0] || 0;
  const xg1 = world.stats?.xg?.[1] || 0;
  const xgDelta = clamp((xg0 - xg1) * 0.18, -0.3, 0.3);
  return clamp(ballTerritory + possDelta + xgDelta, -1, 1);
}
