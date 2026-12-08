// Pitchcraft: Floodlight Cup — 5v5 tactical AI, pass targeting, and player switching.

import { GOAL, PITCH, PHYSICS, TEAMS } from './config.js';
import {
  clamp,
  dist,
  distSq,
  dot,
  lerp,
  normalize,
  pointToSegmentDistSq,
  worldRand,
} from './math.js';
import { computeFormationAnchor, getStanceProfile } from './tactics.js';

/**
 * Compute lane openness [0..1] for segment A -> B against all opponents of `teamId`.
 */
function computePassLaneOpenness(world, ax, ay, bx, by, teamId) {
  let minLaneDist = Infinity;
  let minReceiverDist = Infinity;
  for (let i = 0; i < world.players.length; i++) {
    const opp = world.players[i];
    if (opp.team === teamId) continue;
    const dLane = Math.sqrt(pointToSegmentDistSq(opp.x, opp.y, ax, ay, bx, by));
    if (dLane < minLaneDist) minLaneDist = dLane;
    const dRec = dist(opp.x, opp.y, bx, by);
    if (dRec < minReceiverDist) minReceiverDist = dRec;
  }
  const laneScore = clamp((minLaneDist - 16) / 72, 0, 1);
  const spaceScore = clamp((minReceiverDist - 22) / 95, 0, 1);
  return {
    openness: laneScore * 0.6 + spaceScore * 0.4,
    minLaneDist,
    minReceiverDist,
  };
}

/**
 * Find the best open teammate for `passer` weighted by alignment with `(dirX, dirY)`.
 * Returns { target, score, openness } or null.
 */
export function findBestPassTarget(world, passer, dirX, dirY, excludeGkBonus = true) {
  const dir = normalize(dirX, dirY);
  const team = TEAMS[passer.team];
  let bestTarget = null;
  let bestScore = -Infinity;
  let bestOpenness = 0;

  for (let i = 0; i < world.players.length; i++) {
    const tm = world.players[i];
    if (tm.team !== passer.team || tm.id === passer.id) continue;

    const toTm = normalize(tm.x - passer.x, tm.y - passer.y);
    const d = toTm.len;
    if (d < 12) continue;

    const align = dir.len > 0 ? dot(dir.x, dir.y, toTm.x, toTm.y) : toTm.x * team.attackDir;
    const { openness } = computePassLaneOpenness(
      world,
      passer.x,
      passer.y,
      tm.x,
      tm.y,
      passer.team
    );

    const forwardGain = clamp(((tm.x - passer.x) * team.attackDir) / 260, -0.45, 0.75);
    let distScore = 0;
    if (d < 55) distScore = -0.35;
    else if (d <= 390) distScore = 0.25;
    else distScore = clamp(0.25 - (d - 390) / 360, -0.5, 0.25);

    const gkPenalty = excludeGkBonus && tm.role === 'GK' ? -0.65 : 0;
    const roleBoost = tm.role === 'FWD' || tm.role === 'WING' ? 0.12 : 0;

    const score = align * 2.15 + openness * 1.15 + forwardGain * 0.75 + distScore + gkPenalty + roleBoost;

    if (score > bestScore) {
      bestScore = score;
      bestTarget = tm;
      bestOpenness = openness;
    }
  }

  return bestTarget ? { target: bestTarget, score: bestScore, openness: bestOpenness } : null;
}

/**
 * Compute lead pass velocity & loft from `passer` to `target`.
 */
export function buildPassAction(passer, target) {
  const d = dist(passer.x, passer.y, target.x, target.y);
  const leadTime = clamp(d / 640, 0.06, 0.48);
  const leadX = clamp(target.x + target.vx * leadTime * 0.65, PITCH.left + 16, PITCH.right - 16);
  const leadY = clamp(target.y + target.vy * leadTime * 0.65, PITCH.top + 16, PITCH.bottom - 16);
  const leadDist = dist(passer.x, passer.y, leadX, leadY);
  const speed = clamp(390 + leadDist * 0.72, 435, 725);
  const vz = leadDist > 265 ? clamp((leadDist - 225) * 0.42, 24, 128) : 14;
  const power = clamp((speed - 390) / 335, 0.2, 1.0);
  return {
    type: 'pass',
    targetId: target.id,
    leadX,
    leadY,
    speed,
    vz,
    power,
  };
}

/**
 * Select the closest teammate on `teamId` to the ball (excluding `currentId`),
 * preferring outfield players unless GK is the only close option.
 */
export function selectClosestSwitchPlayer(world, teamId, currentId) {
  const bx = world.ball.x;
  const by = world.ball.y;
  let bestOutfield = null;
  let bestOutfieldDist = Infinity;
  let gkPlayer = null;
  let gkDist = Infinity;

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.team !== teamId || p.id === currentId) continue;
    const d = dist(p.x, p.y, bx, by);
    if (p.role === 'GK') {
      gkPlayer = p;
      gkDist = d;
    } else if (d < bestOutfieldDist) {
      bestOutfieldDist = d;
      bestOutfield = p;
    }
  }

  if (bestOutfield && gkPlayer) {
    if (gkDist < bestOutfieldDist * 0.55 && gkDist < 120) {
      return gkPlayer.id;
    }
    return bestOutfield.id;
  }
  return bestOutfield ? bestOutfield.id : gkPlayer ? gkPlayer.id : currentId;
}

function getOpponentGK(world, teamId) {
  const oppTeam = 1 - teamId;
  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.team === oppTeam && p.role === 'GK') return p;
  }
  return null;
}

function isShotLaneClear(world, sx, sy, tx, ty, teamId) {
  const toGoal = normalize(tx - sx, ty - sy);
  const checkLen = Math.min(toGoal.len, 220);
  const ex = sx + toGoal.x * checkLen;
  const ey = sy + toGoal.y * checkLen;

  for (let i = 0; i < world.players.length; i++) {
    const opp = world.players[i];
    if (opp.team === teamId || opp.role === 'GK') continue;
    const dSq = pointToSegmentDistSq(opp.x, opp.y, sx, sy, ex, ey);
    if (dSq < 21 * 21) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluate team-level pressing and cover assignments (1 presser, 1 cover).
 */
export function evaluateTeamTactics(world, teamId) {
  const ball = world.ball;
  const team = TEAMS[teamId];
  const ownGoalX = team.attackDir > 0 ? PITCH.left : PITCH.right;

  const owner = ball.ownerId !== null ? world.players[ball.ownerId] : null;
  const inPossession = owner !== null && owner.team === teamId;

  let presserId = -1;
  let bestPressScore = Infinity;
  let coverId = -1;
  let bestCoverScore = Infinity;

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.team !== teamId || p.role === 'GK') continue;
    if (p.hasBall) continue;

    const dBall = dist(p.x, p.y, ball.x + ball.vx * 0.14, ball.y + ball.vy * 0.14);
    const goalSidePenalty = (p.x - ball.x) * team.attackDir > 40 ? 48 : 0;
    const mem = world.aiMemory[p.id];
    const incomingBonus = mem && mem.incomingPassTimer > 0 ? -120 : 0;
    const pressScore = dBall + goalSidePenalty + incomingBonus;

    if (pressScore < bestPressScore) {
      bestPressScore = pressScore;
      presserId = p.id;
    }
  }

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.team !== teamId || p.role === 'GK' || p.id === presserId || p.hasBall) continue;
    const dGoal = dist(p.x, p.y, ownGoalX, PITCH.cy);
    const dBall = dist(p.x, p.y, ball.x, ball.y);
    const roleBonus = p.role === 'DEF' ? -95 : 0;
    const coverScore = dGoal * 0.65 + dBall * 0.45 + roleBonus;
    if (coverScore < bestCoverScore) {
      bestCoverScore = coverScore;
      coverId = p.id;
    }
  }

  const stanceId = world.tactics?.[teamId] || 'balanced';
  const stance = getStanceProfile(stanceId);

  return { inPossession, presserId, coverId, owner, stance };
}

function decideGoalkeeperAI(world, gk, dt) {
  const team = TEAMS[gk.team];
  const ball = world.ball;
  const ownGoalX = team.attackDir > 0 ? PITCH.left : PITCH.right;
  const mem = world.aiMemory[gk.id];

  // If GK holds the ball, pause briefly then distribute cleanly.
  if (gk.hasBall) {
    mem.holdTimer += dt;
    const stepOutX = ownGoalX + team.attackDir * 52;
    const steer = normalize(stepOutX - gk.x, PITCH.cy - gk.y);
    let action = null;

    if (mem.holdTimer >= 0.34 && gk.kickCooldown <= 0) {
      const choice = findBestPassTarget(world, gk, team.attackDir, 0, false);
      if (choice) {
        action = buildPassAction(gk, choice.target);
      }
    }

    return {
      moveX: steer.len > 14 ? steer.x * 0.55 : 0,
      moveY: steer.len > 14 ? steer.y * 0.55 : 0,
      sprint: false,
      action,
    };
  }

  // Detect fast incoming shot toward own goal.
  const shotIncoming =
    ball.ownerId === null &&
    ball.vx * -team.attackDir > 175 &&
    (ball.x - ownGoalX) * team.attackDir < 460;

  let targetX = ownGoalX + team.attackDir * 30;
  let targetY = PITCH.cy;
  let sprint = false;

  if (shotIncoming) {
    const timeToLine = Math.abs(ownGoalX - ball.x) / Math.max(120, Math.abs(ball.vx));
    if (timeToLine < 0.78) {
      const predictedY = ball.y + ball.vy * timeToLine;
      targetX = ownGoalX + team.attackDir * 24;
      targetY = clamp(predictedY, GOAL.top + 14, GOAL.bottom - 14);
      sprint = true;
    }
  } else {
    const ballDistToGoal = dist(ball.x, ball.y, ownGoalX, PITCH.cy);
    const stepOut = clamp(1 - ballDistToGoal / 520, 0, 1);
    targetX = ownGoalX + team.attackDir * lerp(26, 62, stepOut);

    // Bisect angle between ball and goal center to protect near post.
    const toBall = normalize(ball.x - ownGoalX, ball.y - PITCH.cy);
    const desiredY = PITCH.cy + toBall.y * lerp(38, 66, stepOut);
    targetY = clamp(desiredY, GOAL.top + 18, GOAL.bottom - 18);

    // Collect loose slow ball inside own penalty box.
    const inBox =
      (ball.x - ownGoalX) * team.attackDir < 142 &&
      Math.abs(ball.y - PITCH.cy) < 135;
    if (ball.ownerId === null && inBox && Math.hypot(ball.vx, ball.vy) < 260) {
      targetX = clamp(ball.x, PITCH.left + 12, PITCH.right - 12);
      targetY = clamp(ball.y, GOAL.top - 48, GOAL.bottom + 48);
      sprint = dist(gk.x, gk.y, targetX, targetY) > 26;
    }
  }

  const delta = normalize(targetX - gk.x, targetY - gk.y);
  if (delta.len < 6) {
    return { moveX: 0, moveY: 0, sprint: false, action: null };
  }
  const speedScale = delta.len < 22 ? delta.len / 22 : 1;
  return {
    moveX: delta.x * speedScale,
    moveY: delta.y * speedScale,
    sprint: sprint && delta.len > 14,
    action: null,
  };
}

function decideBallCarrierAI(world, player, dt) {
  const team = TEAMS[player.team];
  const mem = world.aiMemory[player.id];
  mem.holdTimer += dt;

  const oppGoalX = team.attackDir > 0 ? PITCH.right : PITCH.left;
  const dxGoal = (oppGoalX - player.x) * team.attackDir;
  const dGoal = dist(player.x, player.y, oppGoalX, PITCH.cy);

  // Measure nearest opponent pressure & forward threat.
  let nearestOppDist = Infinity;
  let oppAheadDist = Infinity;
  let avoidX = 0;
  let avoidY = 0;

  for (let i = 0; i < world.players.length; i++) {
    const opp = world.players[i];
    if (opp.team === player.team) continue;
    const d = dist(player.x, player.y, opp.x, opp.y);
    if (d < nearestOppDist) nearestOppDist = d;

    const relX = (opp.x - player.x) * team.attackDir;
    if (relX > -8 && relX < 120 && Math.abs(opp.y - player.y) < 58 && d < oppAheadDist) {
      oppAheadDist = d;
    }

    if (d < 105 && d > 1) {
      const away = normalize(player.x - opp.x, player.y - opp.y);
      const weight = (105 - d) / 105;
      avoidX += away.x * weight;
      avoidY += away.y * weight;
    }
  }

  // 1. Evaluate shooting opportunity.
  if (player.kickCooldown <= 0 && dxGoal > 24 && dGoal < 305 && Math.abs(player.y - PITCH.cy) < 205) {
    const oppGk = getOpponentGK(world, player.team);
    const topCornerY = GOAL.top + 22;
    const botCornerY = GOAL.bottom - 22;
    const preferTop = oppGk ? oppGk.y >= PITCH.cy : player.y >= PITCH.cy;
    const baseAimY = preferTop ? topCornerY : botCornerY;
    const altAimY = preferTop ? botCornerY : topCornerY;

    const primaryClear = isShotLaneClear(world, player.x, player.y, oppGoalX, baseAimY, player.team);
    const altClear = isShotLaneClear(world, player.x, player.y, oppGoalX, altAimY, player.team);

    const shouldShoot =
      dGoal < 168 ||
      (dGoal < 230 && (primaryClear || altClear)) ||
      (dGoal < 292 && primaryClear && mem.holdTimer > 0.3 && (player.role === 'FWD' || player.role === 'MID')) ||
      (dGoal < 260 && nearestOppDist < 62 && (primaryClear || altClear));

    if (shouldShoot) {
      const chosenY = primaryClear || !altClear ? baseAimY : altAimY;
      const jitter = (worldRand(world) - 0.5) * 20;
      const aimY = clamp(chosenY + jitter, GOAL.top + 14, GOAL.bottom - 14);
      const power = clamp(0.56 + (dGoal / 340) * 0.38, 0.55, 0.96);
      return {
        moveX: team.attackDir,
        moveY: 0,
        sprint: false,
        action: { type: 'shot', aimX: oppGoalX, aimY, power },
      };
    }
  }

  // 2. Evaluate passing opportunity.
  if (player.kickCooldown <= 0 && mem.holdTimer > 0.16) {
    const passChoice = findBestPassTarget(world, player, team.attackDir, 0, true);
    if (passChoice) {
      const tm = passChoice.target;
      const tmGain = (tm.x - player.x) * team.attackDir;
      const nearByline = dxGoal < 170 && Math.abs(player.y - PITCH.cy) > 125;
      const cutbackReady = nearByline && (tm.role === 'FWD' || tm.role === 'MID') && Math.abs(tm.y - PITCH.cy) < 115;

      const underPressure = nearestOppDist < 72 && mem.holdTimer > 0.22 && passChoice.openness > 0.35;
      const progressivePass = tmGain > 88 && passChoice.openness > 0.6 && mem.holdTimer > 0.3;
      const defDistribute = player.role === 'DEF' && mem.holdTimer > 0.42 && tmGain > 45 && passChoice.openness > 0.45;
      const staleCarry = mem.holdTimer > 1.35 && passChoice.score > 1.2;

      if (cutbackReady || underPressure || progressivePass || defDistribute || staleCarry) {
        return {
          moveX: team.attackDir,
          moveY: 0,
          sprint: false,
          action: buildPassAction(player, tm),
        };
      }
    }
  }

  // 3. Dribble forward into shooting corridor while evading pressure.
  const targetBoxX = oppGoalX - team.attackDir * 135;
  const targetBoxY = clamp(
    lerp(player.y, PITCH.cy + (player.y < PITCH.cy ? -48 : 48), dxGoal < 280 ? 0.55 : 0.25),
    PITCH.top + 56,
    PITCH.bottom - 56
  );

  const goalDir = normalize(targetBoxX - player.x, targetBoxY - player.y);
  const steer = normalize(goalDir.x + avoidX * 0.85, goalDir.y + avoidY * 0.85);
  const clearAhead = oppAheadDist > 92;

  return {
    moveX: steer.x,
    moveY: steer.y,
    sprint: clearAhead && player.stamina > 0.3,
    action: null,
  };
}

function decideOffBallAI(world, player, tactics) {
  const team = TEAMS[player.team];
  const ball = world.ball;
  const mem = world.aiMemory[player.id];
  const ownGoalX = team.attackDir > 0 ? PITCH.left : PITCH.right;
  const oppGoalX = team.attackDir > 0 ? PITCH.right : PITCH.left;

  const isTeamPressMan = player.team === 0 && world.teamPressActive && world.teamPressId === player.id;
  const isPresser = player.id === tactics.presserId || isTeamPressMan;
  const isCover = player.id === tactics.coverId && !isTeamPressMan;
  const stance = tactics.stance || getStanceProfile(world.tactics?.[player.team]);
  const receivingPass = mem.incomingPassTimer > 0 && ball.ownerId === null;

  // Priority 1: Chase incoming pass or loose ball as presser.
  if (receivingPass || (isPresser && ball.ownerId === null)) {
    const interceptX = clamp(ball.x + ball.vx * 0.16, PITCH.left + 12, PITCH.right - 12);
    const interceptY = clamp(ball.y + ball.vy * 0.16, PITCH.top + 12, PITCH.bottom - 12);
    const toIntercept = normalize(interceptX - player.x, interceptY - player.y);
    return {
      moveX: toIntercept.x,
      moveY: toIntercept.y,
      sprint: toIntercept.len > 26 && player.stamina > (isTeamPressMan ? 0.1 : 0.15),
      action: null,
    };
  }

  // Priority 2: Press opponent ball-carrier (including second-man press when F is active).
  if (!tactics.inPossession && isPresser && tactics.owner) {
    const carrier = tactics.owner;
    const dCarrier = dist(player.x, player.y, carrier.x, carrier.y);
    const targetX = dCarrier > 52 ? carrier.x - team.attackDir * 10 + carrier.vx * 0.1 : ball.x;
    const targetY = dCarrier > 52 ? carrier.y + carrier.vy * 0.1 : ball.y;
    const toTarget = normalize(targetX - player.x, targetY - player.y);

    let action = null;
    const tackleReach = 42 * (stance.pressMult >= 1.2 ? 1.1 : 1.0);
    if (dCarrier < tackleReach && dCarrier > 18 && mem.tackleCooldown <= 0 && player.kickCooldown <= 0) {
      action = { type: 'tackle' };
    }

    return {
      moveX: toTarget.x,
      moveY: toTarget.y,
      sprint: dCarrier > 28 && player.stamina > (isTeamPressMan ? 0.12 : 0.2),
      action,
    };
  }

  // Priority 3: Goal-side cover defender when defending.
  if (!tactics.inPossession && isCover) {
    const anchorX = lerp(ball.x, ownGoalX, 0.36);
    const anchorY = lerp(ball.y, PITCH.cy, 0.42);
    const clampedX =
      team.attackDir > 0
        ? clamp(anchorX, PITCH.left + 115, PITCH.cx + 120)
        : clamp(anchorX, PITCH.cx - 120, PITCH.right - 115);
    const clampedY = clamp(anchorY, PITCH.top + 65, PITCH.bottom - 65);
    const delta = normalize(clampedX - player.x, clampedY - player.y);
    const scale = delta.len < 22 ? delta.len / 22 : 1;
    return {
      moveX: delta.x * scale,
      moveY: delta.y * scale,
      sprint: delta.len > 90 && player.stamina > 0.35,
      action: null,
    };
  }

  // Priority 4: Dynamic attack or defensive zonal formation shape weighted by tactical stance.
  const anchor = computeFormationAnchor(world, player, stance, tactics.inPossession);
  const ballProgress = ((ball.x - PITCH.cx) / (PITCH.width * 0.5)) * team.attackDir; // [-1..1]
  let targetX = anchor.x;
  let targetY = anchor.y;

  if (tactics.inPossession && tactics.owner) {
    const carrier = tactics.owner;
    const runBonus = (stance.runAggression - 1.0) * 95;
    if (player.role === 'DEF') {
      targetX = player.homeX + team.attackDir * clamp(ballProgress * 165 + 75 + stance.lineShift * 0.5, -45, 215);
      targetY = lerp(PITCH.cy, ball.y, 0.42);
    } else if (player.role === 'MID') {
      targetX = clamp(carrier.x + team.attackDir * (140 + runBonus * 0.5), PITCH.left + 210, PITCH.right - 190);
      const offsetSide = carrier.y >= PITCH.cy ? -135 : 135;
      targetY = clamp(PITCH.cy + offsetSide, PITCH.top + 72, PITCH.bottom - 72);
    } else if (player.role === 'WING') {
      targetX = clamp(carrier.x + team.attackDir * (215 + runBonus), PITCH.left + 250, PITCH.right - 108);
      const wideY = ball.y >= PITCH.cy ? PITCH.top + 68 : PITCH.bottom - 68;
      targetY = lerp(player.homeY, wideY, 0.72);
    } else if (player.role === 'FWD') {
      const boxEdgeX = oppGoalX - team.attackDir * 135;
      targetX =
        team.attackDir > 0
          ? clamp(Math.max(carrier.x + 175 + runBonus, PITCH.cx + 120), PITCH.cx + 90, boxEdgeX)
          : clamp(Math.min(carrier.x - 175 - runBonus, PITCH.cx - 120), boxEdgeX, PITCH.cx - 90);
      const farSideOffset = carrier.y > PITCH.cy ? -74 : 74;
      targetY = clamp(PITCH.cy + farSideOffset, GOAL.top - 42, GOAL.bottom + 42);
    }
  } else {
    // Compact defensive shape shifted toward ball + tactical line shift.
    const shiftX = team.attackDir * clamp(ballProgress * 145 - 65 + stance.lineShift * 0.75, -185, 130);
    targetX = player.homeX + shiftX;
    targetY = lerp(player.homeY, ball.y, 0.34);
  }

  targetX = clamp(targetX, PITCH.left + 32, PITCH.right - 32);
  targetY = clamp(targetY, PITCH.top + 34, PITCH.bottom - 34);

  const toTarget = normalize(targetX - player.x, targetY - player.y);
  if (toTarget.len < 8) {
    return { moveX: 0, moveY: 0, sprint: false, action: null };
  }
  const slowDown = toTarget.len < 28 ? toTarget.len / 28 : 1;
  const wantSprint =
    tactics.inPossession &&
    (player.role === 'WING' || player.role === 'FWD') &&
    toTarget.len > 95 &&
    player.stamina > 0.38;

  return {
    moveX: toTarget.x * slowDown,
    moveY: toTarget.y * slowDown,
    sprint: wantSprint,
    action: null,
  };
}

/**
 * Compute AI movement + optional kick/tackle action for a single player.
 */
export function decidePlayerAI(world, player, dt, tactics) {
  if (player.role === 'GK') {
    return decideGoalkeeperAI(world, player, dt);
  }
  if (player.hasBall) {
    return decideBallCarrierAI(world, player, dt);
  }
  return decideOffBallAI(world, player, tactics);
}
