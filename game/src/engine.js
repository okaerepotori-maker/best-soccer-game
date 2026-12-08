// Pitchcraft: Floodlight Cup — deterministic 5v5 simulation engine and 3D ball physics.

import {
  DEFAULT_SEED,
  GOAL,
  MATCH_DURATION,
  PHYSICS,
  PITCH,
  ROLE_STATS,
  TACTICAL_STANCES,
  TEAM_ROSTERS,
  TEAMS,
  TIMERS,
} from './config.js';
import {
  buildPassAction,
  decidePlayerAI,
  evaluateTeamTactics,
  findBestPassTarget,
  selectClosestSwitchPlayer,
} from './ai.js';
import {
  computeMomentum,
  findThroughBallTarget,
  getStanceProfile,
  selectSecondManPresser,
} from './tactics.js';
import {
  clamp,
  damp,
  dist,
  lerpAngle,
  normalize,
  randRange,
  worldRand,
} from './math.js';

function createPlayerMemory() {
  return {
    holdTimer: 0,
    lungeTimer: 0,
    tackleCooldown: 0,
    sprintExhausted: false,
    incomingPassTimer: 0,
    stealGrace: 0,
  };
}

function createPlayers() {
  const players = [];
  for (let teamId = 0; teamId < 2; teamId++) {
    const roster = TEAM_ROSTERS[teamId];
    const facing = TEAMS[teamId].attackDir > 0 ? 0 : Math.PI;
    for (let slot = 0; slot < roster.length; slot++) {
      const spec = roster[slot];
      players.push({
        id: teamId * 5 + slot,
        team: teamId,
        role: spec.role,
        num: spec.num,
        name: spec.name,
        x: spec.homeX,
        y: spec.homeY,
        vx: 0,
        vy: 0,
        facing,
        stamina: 1.0,
        sprinting: false,
        kickCooldown: 0,
        homeX: spec.homeX,
        homeY: spec.homeY,
        hasBall: false,
        stridePhase: 0,
      });
    }
  }
  return players;
}

function arrangeKickoff(world, kickoffTeam) {
  const kickoffPositions = [
    // Team 0 (attacks right)
    [
      { x: 146, y: 370 },
      { x: 340, y: 370 },
      { x: kickoffTeam === 0 ? 545 : 515, y: 468 },
      { x: kickoffTeam === 0 ? 558 : 525, y: 248 },
      { x: kickoffTeam === 0 ? 624 : 485, y: 370 },
    ],
    // Team 1 (attacks left)
    [
      { x: 1134, y: 370 },
      { x: 940, y: 370 },
      { x: kickoffTeam === 1 ? 735 : 765, y: 272 },
      { x: kickoffTeam === 1 ? 722 : 755, y: 492 },
      { x: kickoffTeam === 1 ? 656 : 795, y: 370 },
    ],
  ];

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    const slot = i % 5;
    const pos = kickoffPositions[p.team][slot];
    p.x = pos.x;
    p.y = pos.y;
    p.vx = 0;
    p.vy = 0;
    p.facing = TEAMS[p.team].attackDir > 0 ? 0 : Math.PI;
    p.sprinting = false;
    p.kickCooldown = 0;
    p.hasBall = false;
    p.stridePhase = 0;

    const mem = world.aiMemory[i];
    mem.holdTimer = 0;
    mem.lungeTimer = 0;
    mem.tackleCooldown = 0;
    mem.sprintExhausted = false;
    mem.incomingPassTimer = 0;
    mem.stealGrace = 0;
  }

  world.ball.x = PITCH.cx;
  world.ball.y = PITCH.cy;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.vz = 0;
  world.ball.spin = 0;
  world.ball.ownerId = null;
  world.ball.lastTouchId = null;
  world.ball.lastTouchTeam = null;
  world.ball.trail = [];

  world.activePlayerId = 4;
  world.passTargetId = 3;
  world.shotCharge = 0;
  world.activePassArc = null;
  world.gkDiveState = [null, null];
}

function setCommentary(world, text, duration = 2.6) {
  world.commentary = text;
  world.commentaryTimer = duration;
}

/**
 * Set a team's tactical stance ('balanced' | 'press' | 'counter').
 */
export function setTacticalStance(world, teamId, stanceId) {
  const profile = getStanceProfile(stanceId);
  if (!Array.isArray(world.tactics)) {
    world.tactics = ['balanced', 'balanced'];
  }
  world.tactics[teamId] = profile.id;
  if (teamId === 0) {
    setCommentary(world, `TACTICS: ${profile.label}`, 2.1);
  }
  return profile.id;
}

/**
 * Create a new Pitchcraft: Floodlight Cup simulation world in 'title' attract phase.
 */
export function createWorld(seed = DEFAULT_SEED) {
  const normalizedSeed = (seed >>> 0) || DEFAULT_SEED;
  const players = createPlayers();
  const aiMemory = players.map(() => createPlayerMemory());

  const world = {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    pitch: PITCH,
    goal: GOAL,
    teams: TEAMS,
    players,
    ball: {
      x: PITCH.cx,
      y: PITCH.cy,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      ownerId: null,
      lastTouchId: null,
      lastTouchTeam: null,
      trail: [],
    },
    phase: 'title',
    clockRemaining: MATCH_DURATION,
    matchDuration: MATCH_DURATION,
    score: [0, 0],
    activePlayerId: 4,
    passTargetId: 3,
    shotCharge: 0,
    shotPowerMax: 1.0,
    goalBannerTimer: 0,
    goalScorerName: '',
    goalTeam: null,
    netRipple: [0, 0],
    crowdExcitement: 0.25,
    events: [],
    stats: {
      passes: [0, 0],
      passesCompleted: [0, 0],
      shots: [0, 0],
      shotsOnTarget: [0, 0],
      xg: [0, 0],
      tackles: [0, 0],
      possessionTime: [0, 0],
    },
    tactics: ['balanced', 'balanced'],
    teamPressActive: false,
    teamPressId: null,
    goalLog: [],
    lastPasserId: [null, null],
    lastPassClock: [0, 0],
    lastShotSpeedKmh: 0,
    commentary: 'FLOODLIGHT CUP LIVE',
    commentaryTimer: 3.0,
    activePassArc: null,
    gkDiveState: [null, null],
    momentum: 0,
    particles: [],
    kickoffTimer: 0,
    elapsed: 0,
    cameraShake: 0,
    kickoffTeam: 0,
    pausedFromPhase: 'playing',
    postCooldown: 0,
    lastTeamTouch: [4, 9],
    aiMemory,
  };

  arrangeKickoff(world, 0);
  return world;
}

/**
 * Reset score, stats, clock, formations, and enter 'kickoff' phase.
 */
export function resetMatch(world) {
  world.rngState = world.seed >>> 0;
  world.phase = 'kickoff';
  world.clockRemaining = world.matchDuration;
  world.score = [0, 0];
  world.goalBannerTimer = 0;
  world.goalScorerName = '';
  world.goalTeam = null;
  world.netRipple = [0, 0];
  world.crowdExcitement = 0.35;
  world.events = [];
  world.particles = [];
  world.kickoffTimer = TIMERS.kickoffCountdown;
  world.elapsed = 0;
  world.cameraShake = 0;
  world.kickoffTeam = 0;
  world.pausedFromPhase = 'playing';
  world.postCooldown = 0;
  world.lastTeamTouch = [4, 9];
  world.tactics = world.tactics || ['balanced', 'balanced'];
  world.teamPressActive = false;
  world.teamPressId = null;
  world.goalLog = [];
  world.lastPasserId = [null, null];
  world.lastPassClock = [0, 0];
  world.lastShotSpeedKmh = 0;
  world.commentary = 'KICKOFF — FLOODLIGHT CUP';
  world.commentaryTimer = 2.4;
  world.activePassArc = null;
  world.gkDiveState = [null, null];
  world.momentum = 0;
  world.stats = {
    passes: [0, 0],
    passesCompleted: [0, 0],
    shots: [0, 0],
    shotsOnTarget: [0, 0],
    xg: [0, 0],
    tackles: [0, 0],
    possessionTime: [0, 0],
  };

  for (let i = 0; i < world.players.length; i++) {
    world.players[i].stamina = 1.0;
  }
  arrangeKickoff(world, 0);
  return world;
}

/**
 * Start a fresh match cleanly in 'kickoff' phase.
 */
export function startMatch(world) {
  return resetMatch(world);
}

/**
 * Toggle between 'paused' and the active match phase.
 */
export function togglePause(world) {
  if (world.phase === 'paused') {
    world.phase = world.pausedFromPhase || 'playing';
  } else if (world.phase === 'playing' || world.phase === 'kickoff' || world.phase === 'goal') {
    world.pausedFromPhase = world.phase;
    world.phase = 'paused';
  }
  return world.phase;
}

/**
 * Drain and return all pending simulation events.
 */
export function consumeEvents(world) {
  if (world.events.length === 0) return [];
  const out = world.events;
  world.events = [];
  return out;
}

function spawnParticles(world, x, y, z, count, colors, speedMin, speedMax, lifeMin, lifeMax, sizeMin, sizeMax, zBoost = 130, kind = 'spark') {
  for (let i = 0; i < count; i++) {
    const angle = randRange(world, 0, Math.PI * 2);
    const speed = randRange(world, speedMin, speedMax);
    const life = randRange(world, lifeMin, lifeMax);
    const color = colors[Math.floor(worldRand(world) * colors.length) % colors.length];
    world.particles.push({
      x,
      y,
      z,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      vz: randRange(world, zBoost * 0.35, zBoost),
      life,
      maxLife: life,
      size: randRange(world, sizeMin, sizeMax),
      color,
      kind,
      rot: randRange(world, 0, Math.PI * 2),
    });
  }
}

function stepParticles(world, dt) {
  const particles = world.particles;
  let writeIdx = 0;
  for (let i = 0; i < particles.length; i++) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) continue;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.z += pt.vz * dt;
    pt.vz -= 540 * dt;
    if (pt.z < 0) {
      pt.z = 0;
      pt.vz = -pt.vz * 0.38;
      pt.vx *= 0.78;
      pt.vy *= 0.78;
    }
    pt.vx *= Math.exp(-1.8 * dt);
    pt.vy *= Math.exp(-1.8 * dt);
    particles[writeIdx++] = pt;
  }
  particles.length = writeIdx;
}

function resolveControlAim(world, player, controls) {
  const moveX = Number.isFinite(controls.moveX) ? controls.moveX : 0;
  const moveY = Number.isFinite(controls.moveY) ? controls.moveY : 0;
  const aimX = controls.aimX;
  const aimY = controls.aimY;
  const team = TEAMS[player.team];
  const oppGoalX = team.attackDir > 0 ? PITCH.right : PITCH.left;

  const hasFiniteAim = Number.isFinite(aimX) && Number.isFinite(aimY);
  const isAnalogVector =
    hasFiniteAim &&
    (aimX !== 0 || aimY !== 0) &&
    Math.abs(aimX) <= 1.05 &&
    Math.abs(aimY) <= 1.05;
  const isWorldPoint =
    hasFiniteAim &&
    !isAnalogVector &&
    (aimX > 10 || aimY > 10);

  // Pass direction vector.
  let passDir;
  if (isAnalogVector) {
    passDir = normalize(aimX, aimY);
  } else if (isWorldPoint) {
    passDir = normalize(aimX - player.x, aimY - player.y);
  } else if (Math.abs(moveX) > 0.08 || Math.abs(moveY) > 0.08) {
    passDir = normalize(moveX, moveY);
  } else {
    passDir = { x: Math.cos(player.facing), y: Math.sin(player.facing), len: 1 };
  }

  // Shot target world point.
  let shotTargetX = oppGoalX;
  let shotTargetY = PITCH.cy;

  if (isWorldPoint) {
    shotTargetX = aimX;
    shotTargetY = aimY;
  } else if (isAnalogVector && aimX * team.attackDir > 0.12) {
    const dxToGoal = Math.max(40, Math.abs(oppGoalX - player.x));
    const slopeY = aimY / Math.max(0.25, Math.abs(aimX));
    shotTargetY = clamp(player.y + slopeY * dxToGoal * 0.45, GOAL.top + 14, GOAL.bottom - 14);
  } else if (isAnalogVector) {
    shotTargetX = player.x + passDir.x * 260;
    shotTargetY = player.y + passDir.y * 260;
  } else {
    // Keyboard-only intelligent goal targeting via moveY or opposite corner to GK.
    if (Math.abs(moveY) > 0.18) {
      shotTargetY = moveY < 0 ? GOAL.top + 20 : GOAL.bottom - 20;
    } else {
      const oppGk = world.players[player.team === 0 ? 5 : 0];
      shotTargetY = oppGk.y >= PITCH.cy ? GOAL.top + 22 : GOAL.bottom - 22;
    }
    if (moveX * team.attackDir < -0.5) {
      shotTargetX = player.x + passDir.x * 240;
      shotTargetY = player.y + passDir.y * 240;
    }
  }

  return { passDir, shotTargetX, shotTargetY };
}

function executePass(world, passer, passAction) {
  const ball = world.ball;
  const dir = normalize(passAction.leadX - passer.x, passAction.leadY - passer.y);
  const startOffset = PHYSICS.playerRadius + 2;

  ball.ownerId = null;
  ball.x = clamp(passer.x + dir.x * startOffset, PITCH.left + 8, PITCH.right - 8);
  ball.y = clamp(passer.y + dir.y * startOffset, PITCH.top + 8, PITCH.bottom - 8);
  ball.z = Math.max(ball.z, 1);
  ball.vx = dir.x * passAction.speed;
  ball.vy = dir.y * passAction.speed;
  ball.vz = passAction.vz;
  ball.spin = 0;
  ball.lastTouchId = passer.id;
  ball.lastTouchTeam = passer.team;
  world.lastTeamTouch[passer.team] = passer.id;

  passer.hasBall = false;
  passer.kickCooldown = TIMERS.passCooldown;
  passer.facing = Math.atan2(dir.y, dir.x);
  world.shotCharge = 0;

  if (passAction.targetId !== undefined && world.aiMemory[passAction.targetId]) {
    world.aiMemory[passAction.targetId].incomingPassTimer = passAction.type === 'through' ? 0.95 : 0.72;
  }

  world.activePassArc = {
    fromX: passer.x,
    fromY: passer.y,
    toX: passAction.leadX,
    toY: passAction.leadY,
    team: passer.team,
    targetId: passAction.targetId ?? null,
    kind: passAction.type === 'through' ? 'through' : 'ground',
    timer: 0.72,
    maxTimer: 0.72,
  };

  if (world.phase === 'playing') {
    world.stats.passes[passer.team] += 1;
    world.lastPasserId[passer.team] = passer.id;
    world.lastPassClock[passer.team] = world.elapsed;
    const targetPlayer = passAction.targetId !== undefined ? world.players[passAction.targetId] : null;
    if (passAction.type === 'through' && targetPlayer) {
      setCommentary(world, `THROUGH BALL TO ${targetPlayer.name}!`, 2.2);
    } else if (passer.team === 0 && targetPlayer) {
      setCommentary(world, `${passer.name} -> ${targetPlayer.name}`, 1.6);
    }
    world.events.push({
      type: 'pass',
      team: passer.team,
      power: passAction.power,
      fromId: passer.id,
      toId: passAction.targetId,
    });
  }

  spawnParticles(world, ball.x, ball.y, 2, 4, ['#e2e8f0', '#a7f3d0'], 40, 110, 0.18, 0.34, 2, 3.5, 65);
}

function executeShot(world, shooter, powerInput, targetX, targetY) {
  const ball = world.ball;
  const team = TEAMS[shooter.team];
  const power = clamp(powerInput, 0.24, 1.0);

  const rawDir = normalize(targetX - shooter.x, targetY - shooter.y);
  const oppGoalX = team.attackDir > 0 ? PITCH.right : PITCH.left;
  const distToTarget = Math.max(40, rawDir.len);

  const speed = 595 + power * 370;
  const closeDamp = clamp(distToTarget / 215, 0.56, 1.0);
  const overcook = Math.max(0, power - 0.78);
  const vz = (118 + power * 185 + overcook * 180) * closeDamp;

  // Measure nearby defender pressure so rushed or full-blast shots risk spraying wide or grazing the woodwork.
  let minOppDist = Infinity;
  for (const p of world.players) {
    if (p.team === shooter.team) continue;
    const d = dist(p.x, p.y, shooter.x, shooter.y);
    if (d < minOppDist) minOppDist = d;
  }
  const pressure = clamp(1 - minOppDist / 72, 0, 1);

  // Top-corner curl: pre-aim slightly inside so Magnus swerve arcs smoothly into the target corner.
  const cornerRatio = clamp((targetY - PITCH.cy) / (GOAL.height * 0.5), -1.0, 1.0);
  const spin = clamp(cornerRatio * (0.85 + power * 0.95) * team.attackDir, -1.8, 1.8);
  const flightTime = clamp(distToTarget / speed, 0.1, 0.55);
  const expectedCurveY =
    0.5 * spin * PHYSICS.magnusFactor * Math.min(speed, 880) * team.attackDir * flightTime * flightTime;
  const compensatedTargetY = targetY - expectedCurveY * 0.72;
  const baseDir = normalize(targetX - shooter.x, compensatedTargetY - shooter.y);
  const scatter = (worldRand(world) - 0.5) * (0.11 + pressure * 0.24 + overcook * 0.18);
  const baseAngle = Math.atan2(baseDir.y, baseDir.x) + scatter;
  const dir = { x: Math.cos(baseAngle), y: Math.sin(baseAngle), len: baseDir.len };

  const startOffset = PHYSICS.playerRadius + 2;
  ball.ownerId = null;
  ball.x = clamp(shooter.x + dir.x * startOffset, PITCH.left + 8, PITCH.right - 8);
  ball.y = clamp(shooter.y + dir.y * startOffset, PITCH.top + 8, PITCH.bottom - 8);
  ball.z = 2;
  ball.vx = dir.x * speed;
  ball.vy = dir.y * speed;
  ball.vz = vz;
  ball.spin = spin;
  ball.lastTouchId = shooter.id;
  ball.lastTouchTeam = shooter.team;
  world.lastTeamTouch[shooter.team] = shooter.id;

  shooter.hasBall = false;
  shooter.kickCooldown = TIMERS.shotCooldown;
  shooter.facing = baseAngle;
  world.shotCharge = 0;

  // Determine whether shot trajectory is strictly inside the goal frame at the opponent goal line.
  let onTarget = false;
  if (ball.vx * team.attackDir > 35) {
    const tGoal = (oppGoalX - ball.x) / ball.vx;
    if (tGoal > 0 && tGoal < 2.2) {
      const curveAtGoal =
        0.5 * spin * PHYSICS.magnusFactor * Math.min(speed, 880) * (ball.vx / speed) * tGoal * tGoal;
      const yAtGoal = ball.y + ball.vy * tGoal + curveAtGoal;
      const zAtGoal = Math.max(0, ball.vz * tGoal - 0.5 * PHYSICS.gravity * tGoal * tGoal);
      if (yAtGoal >= GOAL.top + 2 && yAtGoal <= GOAL.bottom - 2 && zAtGoal <= GOAL.crossZ) {
        onTarget = true;
      }
    }
  }

  const shotSpeedKmh = Math.round(74 + power * 42);
  world.lastShotSpeedKmh = shotSpeedKmh;
  world.activePassArc = null;

  if (world.phase === 'playing') {
    world.stats.shots[shooter.team] += 1;
    const distFactor = clamp(1 - distToTarget / 420, 0.08, 0.92);
    const angleFactor = clamp(1 - Math.abs(shooter.y - PITCH.cy) / 260, 0.35, 1.0);
    const shotXg = Number((0.04 + distFactor * angleFactor * (onTarget ? 0.34 : 0.14)).toFixed(2));
    world.stats.xg[shooter.team] = Number((world.stats.xg[shooter.team] + shotXg).toFixed(2));
    if (onTarget) {
      world.stats.shotsOnTarget[shooter.team] += 1;
      const oppTeam = 1 - shooter.team;
      const oppGk = world.players[oppTeam * 5];
      if (oppGk) {
        const diveDir = targetY >= oppGk.y ? 1 : -1;
        world.gkDiveState[oppTeam] = { dir: diveDir, timer: 0.45, stretch: 1.0 };
      }
      setCommentary(
        world,
        Math.abs(spin) > 0.7 ? `CURLED STRIKE! ${shotSpeedKmh} KM/H` : `RISING DRIVE! ${shotSpeedKmh} KM/H`,
        2.3
      );
    } else {
      setCommentary(world, `${shooter.name} STRIKES (${shotSpeedKmh} KM/H)`, 1.9);
    }
    world.crowdExcitement = clamp(world.crowdExcitement + 0.18 + power * 0.22, 0, 1);
    world.cameraShake = Math.max(world.cameraShake, 1.4 + power * 2.1);
    world.events.push({
      type: 'shot',
      team: shooter.team,
      power,
      onTarget,
      playerId: shooter.id,
    });
  }

  const flashColors = [team.jersey, team.jerseyAlt, '#ffffff'];
  spawnParticles(world, ball.x, ball.y, 4, 9, flashColors, 65, 195, 0.16, 0.38, 2.2, 4.4, 115, 'spark');
}

function triggerLungeTackle(world, player) {
  const mem = world.aiMemory[player.id];
  if (mem.tackleCooldown > 0) return;

  const toBall = normalize(world.ball.x - player.x, world.ball.y - player.y);
  const dirX = toBall.len > 4 ? toBall.x : Math.cos(player.facing);
  const dirY = toBall.len > 4 ? toBall.y : Math.sin(player.facing);

  player.vx = clamp(player.vx + dirX * 255, -395, 395);
  player.vy = clamp(player.vy + dirY * 255, -395, 395);
  player.facing = Math.atan2(dirY, dirX);
  mem.lungeTimer = TIMERS.lungeDuration;
  mem.tackleCooldown = TIMERS.tackleCooldown;
}

function stepPlayerKinematics(world, player, moveX, moveY, wantSprint, dt) {
  const mem = world.aiMemory[player.id];
  const stats = ROLE_STATS[player.role];

  if (player.kickCooldown > 0) {
    player.kickCooldown = Math.max(0, player.kickCooldown - dt);
  }
  if (mem.lungeTimer > 0) mem.lungeTimer = Math.max(0, mem.lungeTimer - dt);
  if (mem.tackleCooldown > 0) mem.tackleCooldown = Math.max(0, mem.tackleCooldown - dt);
  if (mem.incomingPassTimer > 0) mem.incomingPassTimer = Math.max(0, mem.incomingPassTimer - dt);
  if (mem.stealGrace > 0) mem.stealGrace = Math.max(0, mem.stealGrace - dt);

  const inputNorm = normalize(moveX, moveY);
  const mag = clamp(inputNorm.len, 0, 1);
  const moving = mag > 0.04;

  // Stamina hysteresis so sprinting never flickers at 0 stamina.
  if (player.stamina <= 0.01) {
    mem.sprintExhausted = true;
  } else if (player.stamina >= PHYSICS.staminaExhaustThreshold) {
    mem.sprintExhausted = false;
  }

  player.sprinting = Boolean(wantSprint && moving && !mem.sprintExhausted);

  if (player.sprinting) {
    player.stamina = Math.max(0, player.stamina - PHYSICS.staminaDrain * dt);
  } else {
    const rate = moving ? PHYSICS.staminaRecoverMove : PHYSICS.staminaRecoverIdle;
    player.stamina = Math.min(1, player.stamina + rate * dt);
  }

  let maxSpeed = player.sprinting ? stats.sprintSpeed : stats.baseSpeed;
  if (player.hasBall) {
    maxSpeed *= PHYSICS.dribbleSpeedScale;
  }
  if (mem.lungeTimer > 0) {
    maxSpeed = Math.max(maxSpeed, 375);
  }

  const desiredVx = moving ? inputNorm.x * mag * maxSpeed : 0;
  const desiredVy = moving ? inputNorm.y * mag * maxSpeed : 0;

  const rate = moving ? (mem.lungeTimer > 0 ? 4.5 : 11.5) : 9.5;
  player.vx = damp(player.vx, desiredVx, rate, dt);
  player.vy = damp(player.vy, desiredVy, rate, dt);

  player.x += player.vx * dt;
  player.y += player.vy * dt;

  // Keep players inside pitch apron (GK can edge near goal mouth).
  const minX = player.role === 'GK' ? PITCH.left - 4 : PITCH.left - PHYSICS.apronMargin;
  const maxX = player.role === 'GK' ? PITCH.right + 4 : PITCH.right + PHYSICS.apronMargin;
  const minY = PITCH.top - PHYSICS.apronMargin;
  const maxY = PITCH.bottom + PHYSICS.apronMargin;

  if (player.x < minX) {
    player.x = minX;
    if (player.vx < 0) player.vx = 0;
  } else if (player.x > maxX) {
    player.x = maxX;
    if (player.vx > 0) player.vx = 0;
  }
  if (player.y < minY) {
    player.y = minY;
    if (player.vy < 0) player.vy = 0;
  } else if (player.y > maxY) {
    player.y = maxY;
    if (player.vy > 0) player.vy = 0;
  }

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > 18) {
    const targetFacing = Math.atan2(player.vy, player.vx);
    player.facing = lerpAngle(player.facing, targetFacing, 1 - Math.exp(-15 * dt));
    player.stridePhase = (player.stridePhase + speed * 0.048 * dt) % (Math.PI * 2);
  } else if (moving) {
    const targetFacing = Math.atan2(inputNorm.y, inputNorm.x);
    player.facing = lerpAngle(player.facing, targetFacing, 1 - Math.exp(-12 * dt));
  }
}

function resolvePlayerCollisionsAndTackles(world) {
  const players = world.players;
  const ball = world.ball;
  const minDist = PHYSICS.playerRadius * 2;

  // 1. Disarm / tackle check against current ball owner.
  if (ball.ownerId !== null) {
    const owner = players[ball.ownerId];
    const ownerMem = world.aiMemory[owner.id];
    if (ownerMem.stealGrace <= 0) {
      let winner = null;
      let bestScore = Infinity;

      for (let i = 0; i < players.length; i++) {
        const opp = players[i];
        if (opp.team === owner.team || opp.kickCooldown > 0) continue;
        const oppMem = world.aiMemory[opp.id];
        const reach = oppMem.lungeTimer > 0 ? PHYSICS.lungeRadius : PHYSICS.tackleRadius;
        const dPlayer = dist(opp.x, opp.y, owner.x, owner.y);
        const dBall = dist(opp.x, opp.y, ball.x, ball.y);
        const effDist = Math.min(dPlayer, dBall + 2);

        if (effDist <= reach && effDist < bestScore) {
          bestScore = effDist;
          winner = opp;
        }
      }

      if (winner) {
        owner.hasBall = false;
        owner.kickCooldown = TIMERS.disarmCooldown;
        world.shotCharge = 0;

        // Separate owner and winner cleanly so they do not tangle.
        const sep = normalize(owner.x - winner.x, owner.y - winner.y);
        owner.x += sep.x * 7;
        owner.y += sep.y * 7;
        winner.x -= sep.x * 4;
        winner.y -= sep.y * 4;

        ball.ownerId = winner.id;
        ball.lastTouchId = winner.id;
        ball.lastTouchTeam = winner.team;
        world.lastTeamTouch[winner.team] = winner.id;
        winner.hasBall = true;
        winner.kickCooldown = 0;
        world.aiMemory[winner.id].holdTimer = 0;
        world.aiMemory[winner.id].stealGrace = 0.28;
        world.aiMemory[winner.id].lungeTimer = 0;

        if (world.phase === 'playing') {
          if (winner.team === 0) {
            world.activePlayerId = winner.id;
          }
          world.stats.tackles[winner.team] += 1;
          world.events.push({
            type: 'tackle',
            team: winner.team,
            playerId: winner.id,
          });
        }

        spawnParticles(world, ball.x, ball.y, 2, 6, ['#e2e8f0', '#fde68a'], 45, 135, 0.16, 0.32, 2, 3.8, 75);
      }
    }
  }

  // 2. Soft player-to-player body separation.
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d < minDist) {
        const nx = d > 1e-4 ? dx / d : (i % 2 === 0 ? 1 : -1);
        const ny = d > 1e-4 ? dy / d : 0;
        const overlap = (minDist - d) * 0.5;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        // Damp inward relative velocity along collision normal.
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const impulse = vn * 0.4;
          a.vx += nx * impulse;
          a.vy += ny * impulse;
          b.vx -= nx * impulse;
          b.vy -= ny * impulse;
        }
      }
    }
  }
}

function handleGoalPostsAndCrossbar(world) {
  const ball = world.ball;
  const rPost = PHYSICS.postRadius + PHYSICS.ballRadius;
  const rCross = PHYSICS.crossbarRadius + PHYSICS.ballRadius;
  const goalXs = [PITCH.left, PITCH.right];
  const postYs = [GOAL.top, GOAL.bottom];

  // Cylindrical goal posts.
  if (ball.z <= GOAL.crossZ + PHYSICS.ballRadius) {
    for (let side = 0; side < 2; side++) {
      const px = goalXs[side];
      for (let pIdx = 0; pIdx < 2; pIdx++) {
        const py = postYs[pIdx];
        const dx = ball.x - px;
        const dy = ball.y - py;
        const d = Math.hypot(dx, dy);
        if (d < rPost) {
          const nx = d > 1e-4 ? dx / d : (side === 0 ? 1 : -1);
          const ny = d > 1e-4 ? dy / d : 0;
          ball.x = px + nx * rPost;
          ball.y = py + ny * rPost;

          const vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            ball.vx -= (1 + PHYSICS.postRestitution) * vn * nx;
            ball.vy -= (1 + PHYSICS.postRestitution) * vn * ny;
            if (Math.abs(vn) > 65 && world.postCooldown <= 0) {
              world.postCooldown = 0.14;
              if (world.phase === 'playing') {
                world.events.push({ type: 'post', side, x: px, y: py });
                world.crowdExcitement = clamp(world.crowdExcitement + 0.38, 0, 1);
                world.cameraShake = Math.max(world.cameraShake, 4.5);
              }
              spawnParticles(world, px, py, ball.z, 8, ['#ffffff', '#fef08a'], 70, 210, 0.18, 0.38, 2, 4, 130, 'spark');
            }
          }
        }
      }
    }
  }

  // Horizontal crossbar.
  if (ball.y >= GOAL.top - 2 && ball.y <= GOAL.bottom + 2) {
    for (let side = 0; side < 2; side++) {
      const gx = goalXs[side];
      const dx = ball.x - gx;
      const dz = ball.z - GOAL.crossZ;
      const d = Math.hypot(dx, dz);
      if (d < rCross) {
        const nx = d > 1e-4 ? dx / d : (side === 0 ? 1 : -1);
        const nz = d > 1e-4 ? dz / d : 1;
        ball.x = gx + nx * rCross;
        ball.z = Math.max(0, GOAL.crossZ + nz * rCross);

        const vn = ball.vx * nx + ball.vz * nz;
        if (vn < 0) {
          ball.vx -= (1 + PHYSICS.postRestitution) * vn * nx;
          ball.vz -= (1 + PHYSICS.postRestitution) * vn * nz;
          if (Math.abs(vn) > 55 && world.postCooldown <= 0) {
            world.postCooldown = 0.14;
            if (world.phase === 'playing') {
              world.events.push({ type: 'post', side, x: gx, y: ball.y, crossbar: true });
              world.crowdExcitement = clamp(world.crowdExcitement + 0.42, 0, 1);
              world.cameraShake = Math.max(world.cameraShake, 4.8);
            }
            spawnParticles(world, gx, ball.y, GOAL.crossZ, 8, ['#ffffff', '#fef08a'], 70, 210, 0.18, 0.38, 2, 4, 130, 'spark');
          }
        }
      }
    }
  }
}

function handleGoalMouthAndBoundaries(world) {
  const ball = world.ball;
  const r = PHYSICS.ballRadius;

  // Top & bottom touchlines (fast padded arena rebound).
  if (ball.y < PITCH.top + r) {
    ball.y = PITCH.top + r;
    if (ball.vy < 0) {
      ball.vy = -ball.vy * PHYSICS.wallRestitution;
      ball.vx *= 0.92;
    }
  } else if (ball.y > PITCH.bottom - r) {
    ball.y = PITCH.bottom - r;
    if (ball.vy > 0) {
      ball.vy = -ball.vy * PHYSICS.wallRestitution;
      ball.vx *= 0.92;
    }
  }

  const inGoalMouthY = ball.y >= GOAL.top && ball.y <= GOAL.bottom;
  const underCrossbar = ball.z <= GOAL.crossZ;

  // Endlines outside the goal opening rebound cleanly to maintain fast 5v5 flow.
  if (ball.x < PITCH.left + r && (!inGoalMouthY || !underCrossbar)) {
    ball.x = PITCH.left + r;
    if (ball.vx < 0) {
      ball.vx = -ball.vx * PHYSICS.wallRestitution;
      ball.vy *= 0.9;
    }
  } else if (ball.x > PITCH.right - r && (!inGoalMouthY || !underCrossbar)) {
    ball.x = PITCH.right - r;
    if (ball.vx > 0) {
      ball.vx = -ball.vx * PHYSICS.wallRestitution;
      ball.vy *= 0.9;
    }
  }

  // Goal line detection!
  if (inGoalMouthY && underCrossbar) {
    if (ball.x < PITCH.left - PHYSICS.goalLineTriggerDepth) {
      onGoalScored(world, 1, 0);
      return true;
    }
    if (ball.x > PITCH.right + PHYSICS.goalLineTriggerDepth) {
      onGoalScored(world, 0, 1);
      return true;
    }
  }

  return false;
}

function onGoalScored(world, scoringTeam, goalSide) {
  const ball = world.ball;
  const team = TEAMS[scoringTeam];

  world.netRipple[goalSide] = 1.0;
  world.crowdExcitement = 1.0;
  world.cameraShake = Math.max(world.cameraShake, 7.2);
  world.shotCharge = 0;

  const gx = goalSide === 0 ? PITCH.left - 14 : PITCH.right + 14;
  const colors = [team.jersey, team.accent || team.jerseyAlt, '#ffffff', '#fde047'];
  spawnParticles(world, gx, ball.y, Math.max(8, ball.z), 42, colors, 85, 325, 0.45, 1.15, 2.8, 6.2, 235, 'confetti');
  // Corner pyro flares near attacking corners.
  const pyroX = goalSide === 0 ? PITCH.left + 12 : PITCH.right - 12;
  spawnParticles(world, pyroX, PITCH.top + 10, 6, 16, [team.jersey, '#fde047', '#ffffff'], 45, 160, 0.45, 1.0, 2.5, 5.2, 240, 'pyro');
  spawnParticles(world, pyroX, PITCH.bottom - 10, 6, 16, [team.jersey, '#fde047', '#ffffff'], 45, 160, 0.45, 1.0, 2.5, 5.2, 240, 'pyro');

  if (world.phase === 'title') {
    // Keep attract showcase lively with clean 0-0 score and no goal banner freeze.
    arrangeKickoff(world, 1 - scoringTeam);
    return;
  }

  world.score[scoringTeam] += 1;

  let scorerId = ball.lastTouchTeam === scoringTeam ? ball.lastTouchId : null;
  if (scorerId === null) {
    scorerId = world.lastTeamTouch[scoringTeam] ?? (scoringTeam === 0 ? 4 : 9);
  }
  const scorer = world.players[scorerId];
  const scorerName = scorer ? scorer.name : team.abbr;

  let assistName = null;
  const passId = world.lastPasserId?.[scoringTeam];
  if (
    passId !== null &&
    passId !== undefined &&
    passId !== scorerId &&
    world.elapsed - (world.lastPassClock?.[scoringTeam] || 0) <= 5.5
  ) {
    assistName = world.players[passId]?.name || null;
  }
  const topCorner = Math.abs(ball.y - PITCH.cy) > GOAL.height * 0.25 || ball.z > 14;
  const speedKmh = world.lastShotSpeedKmh || 94;
  const clockElapsed = Math.max(0, Math.round(world.matchDuration - world.clockRemaining));
  world.goalLog.push({
    team: scoringTeam,
    scorer: scorerName,
    scorerNum: scorer ? scorer.num : 9,
    assist: assistName,
    clockElapsed,
    speedKmh,
    topCorner,
  });

  world.goalTeam = scoringTeam;
  world.goalScorerName = scorerName;
  world.goalBannerTimer = TIMERS.goalCelebration;
  world.kickoffTeam = 1 - scoringTeam;
  world.phase = 'goal';
  setCommentary(world, `GOAL! ${scorerName} (${speedKmh} KM/H)`, 3.2);

  world.events.push({
    type: 'goal',
    team: scoringTeam,
    scorerName,
    assistName,
    speedKmh,
    score: [world.score[0], world.score[1]],
  });
}

function checkGoalkeeperSavesAndBallPickups(world) {
  const ball = world.ball;
  const ballSpeed2D = Math.hypot(ball.vx, ball.vy);

  // 1. Goalkeeper save / catch check on incoming shots or close loose balls.
  for (let teamId = 0; teamId < 2; teamId++) {
    const gk = world.players[teamId * 5];
    if (gk.kickCooldown > 0) continue;

    const d = dist(gk.x, gk.y, ball.x, ball.y);
    if (d <= PHYSICS.gkPickupRadius + 3 && ball.z <= GOAL.crossZ) {
      const team = TEAMS[teamId];
      const headingTowardOwnGoal = ball.vx * -team.attackDir > 125;

      if (headingTowardOwnGoal && ballSpeed2D > 350) {
        if (ballSpeed2D < 475 && d <= 18 && ball.z <= 22) {
          // Clean catch!
          ball.ownerId = gk.id;
          ball.lastTouchId = gk.id;
          ball.lastTouchTeam = gk.team;
          world.lastTeamTouch[gk.team] = gk.id;
          gk.hasBall = true;
          gk.kickCooldown = 0.25;
          world.aiMemory[gk.id].holdTimer = 0;
          world.aiMemory[gk.id].stealGrace = 0.25;
          if (world.phase === 'playing') {
            if (gk.team === 0) world.activePlayerId = gk.id;
            world.events.push({ type: 'save', team: gk.team, playerId: gk.id, x: ball.x, y: ball.y });
            world.crowdExcitement = clamp(world.crowdExcitement + 0.35, 0, 1);
          }
          spawnParticles(world, ball.x, ball.y, ball.z, 8, [team.gkJersey, '#ffffff'], 55, 160, 0.16, 0.36, 2, 4, 110);
          return;
        }

        // Diving parry deflection wide away from goal!
        const sideSign = ball.y >= gk.y ? 1 : -1;
        const parryDir = normalize(team.attackDir * 0.9, sideSign * 0.72);
        const parrySpeed = clamp(ballSpeed2D * 0.44, 240, 415);

        ball.x = gk.x + parryDir.x * (PHYSICS.gkPickupRadius + 4);
        ball.y = gk.y + parryDir.y * (PHYSICS.gkPickupRadius + 4);
        ball.vx = parryDir.x * parrySpeed;
        ball.vy = parryDir.y * parrySpeed;
        ball.vz = clamp(65 + ball.z * 1.3, 60, 165);
        ball.spin = sideSign * 1.4;
        ball.lastTouchId = gk.id;
        ball.lastTouchTeam = gk.team;
        world.lastTeamTouch[gk.team] = gk.id;

        gk.vx = parryDir.x * 165;
        gk.vy = parryDir.y * 235;
        gk.kickCooldown = TIMERS.saveCooldown;
        world.gkDiveState[teamId] = { dir: sideSign, timer: 0.45, stretch: 1.0 };

        if (world.phase === 'playing') {
          setCommentary(world, `DIVING SAVE BY ${gk.name}!`, 2.1);
          world.events.push({ type: 'save', team: gk.team, playerId: gk.id, x: ball.x, y: ball.y });
          world.crowdExcitement = clamp(world.crowdExcitement + 0.45, 0, 1);
        }
        spawnParticles(world, ball.x, ball.y, ball.z, 11, [team.gkJersey, '#ffffff', '#fde68a'], 75, 220, 0.18, 0.42, 2.2, 4.4, 140);
        return;
      }
    }
  }

  // 2. General loose ball control / block check.
  let bestCollector = null;
  let bestDist = Infinity;

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.kickCooldown > 0) continue;
    const maxZ = p.role === 'GK' ? 32 : 25;
    if (ball.z > maxZ) continue;

    const mem = world.aiMemory[p.id];
    const radius =
      p.role === 'GK'
        ? PHYSICS.gkPickupRadius
        : mem.lungeTimer > 0
          ? PHYSICS.pickupRadius + 5
          : PHYSICS.pickupRadius;
    const d = dist(p.x, p.y, ball.x, ball.y);
    if (d <= radius && d < bestDist) {
      bestDist = d;
      bestCollector = p;
    }
  }

  if (!bestCollector) return;

  // Fierce enemy shot hitting an outfield body deflects rather than vacuum-gluing.
  if (
    bestCollector.role !== 'GK' &&
    ballSpeed2D > 565 &&
    ball.lastTouchTeam !== null &&
    ball.lastTouchTeam !== bestCollector.team
  ) {
    const normal = normalize(ball.x - bestCollector.x, ball.y - bestCollector.y);
    const scatter = (worldRand(world) - 0.5) * 0.5;
    const cosS = Math.cos(scatter);
    const sinS = Math.sin(scatter);
    const rx = normal.x * cosS - normal.y * sinS;
    const ry = normal.x * sinS + normal.y * cosS;
    const deflSpeed = ballSpeed2D * 0.36;

    ball.vx = rx * deflSpeed + bestCollector.vx * 0.4;
    ball.vy = ry * deflSpeed + bestCollector.vy * 0.4;
    ball.vz = Math.max(45, ball.vz * 0.45);
    ball.x = bestCollector.x + rx * (PHYSICS.playerRadius + PHYSICS.ballRadius + 2);
    ball.y = bestCollector.y + ry * (PHYSICS.playerRadius + PHYSICS.ballRadius + 2);
    ball.lastTouchId = bestCollector.id;
    ball.lastTouchTeam = bestCollector.team;
    world.lastTeamTouch[bestCollector.team] = bestCollector.id;
    bestCollector.kickCooldown = 0.16;
    return;
  }

  // Clean reception!
  if (
    world.phase === 'playing' &&
    ball.ownerId === null &&
    ball.lastTouchTeam === bestCollector.team &&
    ball.lastTouchId !== bestCollector.id
  ) {
    world.stats.passesCompleted[bestCollector.team] += 1;
  }
  world.activePassArc = null;
  ball.ownerId = bestCollector.id;
  ball.lastTouchId = bestCollector.id;
  ball.lastTouchTeam = bestCollector.team;
  world.lastTeamTouch[bestCollector.team] = bestCollector.id;
  bestCollector.hasBall = true;
  world.aiMemory[bestCollector.id].holdTimer = 0;
  world.aiMemory[bestCollector.id].stealGrace = 0.24;
  world.aiMemory[bestCollector.id].incomingPassTimer = 0;

  if (world.phase === 'playing' && bestCollector.team === 0) {
    world.activePlayerId = bestCollector.id;
  }
}

function stepBallPhysics(world, dt) {
  const ball = world.ball;

  if (ball.ownerId !== null) {
    const owner = world.players[ball.ownerId];
    if (!owner || !owner.hasBall) {
      ball.ownerId = null;
    } else {
      const targetX = owner.x + Math.cos(owner.facing) * PHYSICS.dribbleDist;
      const targetY = owner.y + Math.sin(owner.facing) * PHYSICS.dribbleDist;
      const tether = 1 - Math.exp(-28 * dt);
      ball.x += (targetX - ball.x) * tether;
      ball.y += (targetY - ball.y) * tether;
      ball.z = 0;
      ball.vx = owner.vx;
      ball.vy = owner.vy;
      ball.vz = 0;
      ball.spin *= Math.exp(-4 * dt);

      if (world.phase === 'playing') {
        world.stats.possessionTime[owner.team] += dt;
      }
    }
  }

  if (ball.ownerId === null) {
    // Magnus curve perpendicular to velocity.
    const speed2D = Math.hypot(ball.vx, ball.vy);
    if (speed2D > 35 && Math.abs(ball.spin) > 0.01) {
      const perpX = -ball.vy / speed2D;
      const perpY = ball.vx / speed2D;
      const airScale = ball.z > 1 ? 1.0 : 0.35;
      const curveAccel = ball.spin * PHYSICS.magnusFactor * Math.min(speed2D, 880) * airScale;
      ball.vx += perpX * curveAccel * dt;
      ball.vy += perpY * curveAccel * dt;
      ball.spin *= Math.exp(-PHYSICS.spinDecay * dt);
    }

    // Horizontal drag (ground turf vs flight).
    const dragRate = ball.z <= 0.6 ? PHYSICS.groundFriction : PHYSICS.airDrag;
    const dragFactor = Math.exp(-dragRate * dt);
    ball.vx *= dragFactor;
    ball.vy *= dragFactor;

    if (ball.z <= 0.6 && Math.hypot(ball.vx, ball.vy) < 6) {
      ball.vx = 0;
      ball.vy = 0;
    }

    // Integrate 3D position.
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.vz -= PHYSICS.gravity * dt;
    ball.z += ball.vz * dt;

    // Ground bounce restitution.
    if (ball.z <= 0) {
      ball.z = 0;
      if (ball.vz < -46) {
        if (Math.abs(ball.vz) > 135) {
          spawnParticles(world, ball.x, ball.y, 1, 3, ['#166534', '#22c55e', '#86efac'], 25, 75, 0.14, 0.28, 1.8, 3.2, 55, 'turf');
        }
        ball.vz = -ball.vz * PHYSICS.bounceRestitution;
        ball.vx *= 0.94;
        ball.vy *= 0.94;
      } else {
        ball.vz = 0;
      }
    }

    handleGoalPostsAndCrossbar(world);
    const goalTriggered = handleGoalMouthAndBoundaries(world);
    if (!goalTriggered) {
      checkGoalkeeperSavesAndBallPickups(world);
    }
  }

  // Maintain high-speed trail (up to 14 points).
  const totalSpeed = Math.hypot(ball.vx, ball.vy, ball.vz);
  if (ball.ownerId === null && totalSpeed > PHYSICS.trailSpeedThreshold) {
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    while (ball.trail.length > PHYSICS.maxTrailLength) {
      ball.trail.shift();
    }
  } else if (ball.trail.length > 0) {
    ball.trail.shift();
  }
}

function stepGoalNetBall(world, dt) {
  const ball = world.ball;
  const side = world.goalTeam === 0 ? 1 : 0;
  const minX = side === 0 ? PITCH.left - GOAL.width + 7 : PITCH.right + 4;
  const maxX = side === 0 ? PITCH.left - 4 : PITCH.right + GOAL.width - 7;

  ball.vx *= Math.exp(-3.2 * dt);
  ball.vy *= Math.exp(-3.2 * dt);
  ball.vz -= PHYSICS.gravity * dt;

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  if (ball.z <= 0) {
    ball.z = 0;
    ball.vz = Math.abs(ball.vz) > 40 ? -ball.vz * 0.35 : 0;
  } else if (ball.z > GOAL.crossZ - 5) {
    ball.z = GOAL.crossZ - 5;
    ball.vz = -Math.abs(ball.vz) * 0.35;
  }

  if (ball.x < minX) {
    ball.x = minX;
    ball.vx = Math.abs(ball.vx) * 0.25;
  } else if (ball.x > maxX) {
    ball.x = maxX;
    ball.vx = -Math.abs(ball.vx) * 0.25;
  }

  if (ball.y < GOAL.top + 8) {
    ball.y = GOAL.top + 8;
    ball.vy = Math.abs(ball.vy) * 0.25;
  } else if (ball.y > GOAL.bottom - 8) {
    ball.y = GOAL.bottom - 8;
    ball.vy = -Math.abs(ball.vy) * 0.25;
  }

  if (ball.trail.length > 0) ball.trail.shift();
}

function stepGoalCelebration(world, dt) {
  stepGoalNetBall(world, dt);

  const scoringTeam = world.goalTeam ?? 0;
  const cornerX = scoringTeam === 0 ? PITCH.right - 95 : PITCH.left + 95;
  const cornerY = world.ball.y < PITCH.cy ? PITCH.top + 55 : PITCH.bottom - 55;

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    if (p.team === scoringTeam && p.role !== 'GK') {
      const target = normalize(cornerX - p.x, cornerY - p.y);
      const speed = target.len > 36 ? 0.72 : 0;
      stepPlayerKinematics(world, p, target.x * speed, target.y * speed, false, dt);
    } else {
      stepPlayerKinematics(world, p, 0, 0, false, dt);
    }
  }
}

function stepActivePlay(world, dt, controls, allowEdgeInputs) {
  const isTitle = world.phase === 'title';

  if (world.postCooldown > 0) {
    world.postCooldown = Math.max(0, world.postCooldown - dt);
  }

  // Resolve human aim & passTargetId indicator continuously.
  const activePlayer = world.players[world.activePlayerId] || world.players[4];
  const controlAim = resolveControlAim(world, activePlayer, controls);

  const passRef =
    world.ball.ownerId !== null && world.players[world.ball.ownerId].team === 0
      ? world.players[world.ball.ownerId]
      : activePlayer;
  const bestPass = findBestPassTarget(world, passRef, controlAim.passDir.x, controlAim.passDir.y, true);
  if (bestPass) {
    world.passTargetId = bestPass.target.id;
  }

  // Handle tactical stance change, team press, and manual player switch on Team 0.
  if (!isTitle && allowEdgeInputs && controls.stanceChange) {
    setTacticalStance(world, 0, controls.stanceChange);
  }

  const owner = world.ball.ownerId !== null ? world.players[world.ball.ownerId] : null;
  if (!isTitle && controls.teamPressHeld && (!owner || owner.team !== 0)) {
    world.teamPressActive = true;
    world.teamPressId = selectSecondManPresser(world, 0, world.activePlayerId);
  } else {
    world.teamPressActive = false;
    world.teamPressId = null;
  }

  if (!isTitle && allowEdgeInputs && controls.switchPressed) {
    if (world.ball.ownerId !== world.activePlayerId) {
      world.activePlayerId = selectClosestSwitchPlayer(world, 0, world.activePlayerId);
    }
  }

  const tactics = [evaluateTeamTactics(world, 0), evaluateTeamTactics(world, 1)];
  const pendingKicks = [];

  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i];
    const mem = world.aiMemory[p.id];
    const isHuman = !isTitle && p.id === world.activePlayerId;

    let moveX = 0;
    let moveY = 0;
    let wantSprint = false;
    let action = null;

    if (isHuman) {
      moveX = Number.isFinite(controls.moveX) ? controls.moveX : 0;
      moveY = Number.isFinite(controls.moveY) ? controls.moveY : 0;
      wantSprint = Boolean(controls.sprint);

      if (p.hasBall) {
        const shootHeld = Boolean(controls.shootHeld);
        const shootReleased = allowEdgeInputs && Boolean(controls.shootReleased);
        const throughPressed = allowEdgeInputs && Boolean(controls.throughPressed);
        const passPressed = allowEdgeInputs && Boolean(controls.passPressed);

        if (shootHeld) {
          world.shotCharge = clamp(
            world.shotCharge + dt / PHYSICS.shotChargeDuration,
            0,
            world.shotPowerMax
          );
          const aimVec = normalize(controlAim.shotTargetX - p.x, controlAim.shotTargetY - p.y);
          if (aimVec.len > 4) {
            p.facing = lerpAngle(p.facing, Math.atan2(aimVec.y, aimVec.x), 1 - Math.exp(-16 * dt));
          }
          if (world.shotCharge >= world.shotPowerMax || shootReleased) {
            action = {
              type: 'shot',
              aimX: controlAim.shotTargetX,
              aimY: controlAim.shotTargetY,
              power: Math.max(0.28, world.shotCharge),
            };
          }
        } else if (shootReleased || world.shotCharge > 0) {
          action = {
            type: 'shot',
            aimX: controlAim.shotTargetX,
            aimY: controlAim.shotTargetY,
            power: Math.max(0.32, world.shotCharge),
          };
        } else if (throughPressed && p.kickCooldown <= 0) {
          const throughAction = findThroughBallTarget(world, p, controlAim.passDir.x, controlAim.passDir.y);
          if (throughAction) {
            action = throughAction;
          }
        } else if (passPressed && p.kickCooldown <= 0) {
          const target =
            findBestPassTarget(world, p, controlAim.passDir.x, controlAim.passDir.y, true)?.target ||
            world.players[world.passTargetId];
          if (target && target.id !== p.id) {
            action = buildPassAction(p, target);
          }
        }
      } else {
        world.shotCharge = 0;
        if (allowEdgeInputs && controls.passPressed && mem.tackleCooldown <= 0) {
          action = { type: 'tackle' };
        }
      }
    } else {
      const aiDecision = decidePlayerAI(world, p, dt, tactics[p.team]);
      moveX = aiDecision.moveX;
      moveY = aiDecision.moveY;
      wantSprint = aiDecision.sprint;
      action = aiDecision.action;
    }

    if (action && action.type === 'tackle') {
      triggerLungeTackle(world, p);
    } else if (action) {
      pendingKicks.push({ player: p, action });
    }

    stepPlayerKinematics(world, p, moveX, moveY, wantSprint, dt);
  }

  for (let i = 0; i < pendingKicks.length; i++) {
    const { player, action } = pendingKicks[i];
    if (!player.hasBall) continue;
    if (action.type === 'pass' || action.type === 'through') {
      executePass(world, player, action);
    } else if (action.type === 'shot') {
      executeShot(world, player, action.power, action.aimX, action.aimY);
    }
  }

  resolvePlayerCollisionsAndTackles(world);
  stepBallPhysics(world, dt);
}

function stepSingleSubframe(world, dt, controls, allowEdgeInputs) {
  world.elapsed += dt;
  world.netRipple[0] = damp(world.netRipple[0], 0, 2.8, dt);
  world.netRipple[1] = damp(world.netRipple[1], 0, 2.8, dt);
  world.crowdExcitement = damp(world.crowdExcitement, 0.24, 0.45, dt);
  world.cameraShake = damp(world.cameraShake, 0, 12, dt);
  if (world.commentaryTimer > 0) {
    world.commentaryTimer = Math.max(0, world.commentaryTimer - dt);
  }
  if (world.activePassArc) {
    world.activePassArc.timer -= dt;
    if (world.activePassArc.timer <= 0) {
      world.activePassArc = null;
    }
  }
  for (let side = 0; side < 2; side++) {
    const dive = world.gkDiveState?.[side];
    if (dive) {
      dive.timer -= dt;
      if (dive.timer <= 0) {
        world.gkDiveState[side] = null;
      }
    }
  }
  world.momentum = damp(world.momentum || 0, computeMomentum(world), 3.0, dt);
  stepParticles(world, dt);

  if (world.phase === 'kickoff') {
    world.kickoffTimer = Math.max(0, world.kickoffTimer - dt);
    const activePlayer = world.players[world.activePlayerId] || world.players[4];
    const controlAim = resolveControlAim(world, activePlayer, controls);
    const bestPass = findBestPassTarget(world, activePlayer, controlAim.passDir.x, controlAim.passDir.y, true);
    if (bestPass) {
      world.passTargetId = bestPass.target.id;
    }

    if (world.kickoffTimer <= 0) {
      world.phase = 'playing';
      world.events.push({ type: 'kickoff' });
    }
    return;
  }

  if (world.phase === 'goal') {
    world.goalBannerTimer = Math.max(0, world.goalBannerTimer - dt);
    stepGoalCelebration(world, dt);
    if (world.goalBannerTimer <= 0) {
      arrangeKickoff(world, world.kickoffTeam);
      world.phase = 'kickoff';
      world.kickoffTimer = TIMERS.kickoffCountdown;
    }
    return;
  }

  if (world.phase === 'title') {
    stepActivePlay(world, dt, controls, false);
    return;
  }

  if (world.phase === 'playing') {
    stepActivePlay(world, dt, controls, allowEdgeInputs);

    if (world.phase === 'playing') {
      world.clockRemaining = Math.max(0, world.clockRemaining - dt);
      if (world.clockRemaining <= 0) {
        world.phase = 'fulltime';
        world.shotCharge = 0;
        world.crowdExcitement = 1.0;
        const winner =
          world.score[0] > world.score[1] ? 0 : world.score[1] > world.score[0] ? 1 : -1;
        world.events.push({
          type: 'fulltime',
          score: [world.score[0], world.score[1]],
          winner,
        });
      }
    }
  }
}

/**
 * Advance simulation deterministically by `dt` seconds given player `controls`.
 */
export function stepWorld(world, dt, controls = {}) {
  const safeControls = controls || {};

  if (safeControls.pausePressed) {
    togglePause(world);
    return world;
  }

  if (world.phase === 'paused' || world.phase === 'fulltime') {
    return world;
  }

  if (!Number.isFinite(dt) || dt <= 0) {
    return world;
  }

  const clampedDt = Math.min(dt, 0.05);
  const subSteps = clampedDt > 0.025 ? 2 : 1;
  const subDt = clampedDt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    if (world.phase === 'paused' || world.phase === 'fulltime') break;
    stepSingleSubframe(world, subDt, safeControls, s === 0);
  }

  return world;
}
