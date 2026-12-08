// Pitchcraft: Floodlight Cup — deterministic ?shot= showcase scene generator.

import { decidePlayerAI, evaluateTeamTactics } from './ai.js';
import { DEFAULT_SEED, GOAL, PITCH } from './config.js';
import { consumeEvents, createWorld, setTacticalStance, startMatch, stepWorld } from './engine.js';
import { findThroughBallTarget } from './tactics.js';

const FIXED_DT = 1 / 60;
const VALID_SHOTS = new Set(['cover', 'play', 'goal', 'end']);

/**
 * Resolve `?shot=cover|play|goal|end` cleanly in browser, or return null in Node.
 */
export function resolveShotParam() {
  if (typeof window === 'undefined' || !window.location?.search) return null;
  const raw = new URLSearchParams(window.location.search).get('shot');
  const normalized = raw ? raw.trim().toLowerCase() : '';
  return VALID_SHOTS.has(normalized) ? normalized : null;
}

function nearestOpponentDist(world, player) {
  let best = Infinity;
  for (let i = 0; i < world.players.length; i += 1) {
    const opp = world.players[i];
    if (opp.team === player.team) continue;
    const d = Math.hypot(opp.x - player.x, opp.y - player.y);
    if (d < best) best = d;
  }
  return best;
}

function pilotControls(world, dt, state) {
  const ap = world.players[world.activePlayerId];
  const tactics = evaluateTeamTactics(world, 0);
  const ai = decidePlayerAI(world, ap, dt, tactics);
  const { moveX, moveY, sprint, action } = ai;

  let passPressed = false;
  let throughPressed = false;
  let shootHeld = false;
  let shootReleased = false;
  let switchPressed = false;
  let teamPressHeld = false;
  let aimX = null;
  let aimY = null;

  const nearestOpp = nearestOpponentDist(world, ap);

  if (ap.hasBall) {
    if (state.chargingAim) {
      aimX = state.chargingAim.x;
      aimY = state.chargingAim.y;
      if (world.shotCharge >= state.targetPower || nearestOpp < 56) {
        shootReleased = true;
        state.chargingAim = null;
      } else {
        shootHeld = true;
      }
    } else if (action?.type === 'shot') {
      aimX = action.aimX;
      aimY = action.aimY;
      if (nearestOpp < 68) {
        shootReleased = true;
      } else {
        state.chargingAim = { x: aimX, y: aimY };
        state.targetPower = Math.min(0.68, Math.max(0.36, action.power * 0.68));
        shootHeld = true;
      }
    } else if (action?.type === 'pass') {
      passPressed = true;
      aimX = action.leadX;
      aimY = action.leadY;
    }
  } else {
    state.chargingAim = null;
    if (action?.type === 'tackle') {
      passPressed = true;
    }
    const owner = world.ball.ownerId !== null ? world.players[world.ball.ownerId] : null;
    if (owner && owner.team === 0 && owner.id !== world.activePlayerId) {
      switchPressed = true;
    } else if (owner && owner.team === 1) {
      teamPressHeld = true;
    }
  }

  return {
    moveX,
    moveY,
    sprint,
    passPressed,
    throughPressed,
    shootHeld,
    shootReleased,
    switchPressed,
    teamPressHeld,
    aimX,
    aimY,
  };
}

function buildCoverShot() {
  const world = createWorld(2026);
  startMatch(world);
  setTacticalStance(world, 0, 'press');
  const state = {};

  for (let t = 0; t < 6200; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);

    const ap = world.players[world.activePlayerId];
    const hasScore = world.score[0] + world.score[1] >= 1;
    if (
      world.phase === 'playing' &&
      hasScore &&
      world.clockRemaining <= 95 &&
      ap.hasBall &&
      ap.x > PITCH.cx + 60 &&
      ap.x < PITCH.right - 105 &&
      nearestOpponentDist(world, ap) > 44
    ) {
      const targetY = ap.y >= PITCH.cy ? GOAL.top + 20 : GOAL.bottom - 20;
      for (let k = 0; k < 12 && world.players[world.activePlayerId].hasBall; k += 1) {
        stepWorld(world, FIXED_DT, {
          moveX: 0.7,
          moveY: 0,
          sprint: false,
          shootHeld: true,
          aimX: PITCH.right,
          aimY: targetY,
        });
        consumeEvents(world);
        if (nearestOpponentDist(world, world.players[world.activePlayerId]) < 36) break;
      }
      if (world.players[world.activePlayerId].hasBall) {
        stepWorld(world, FIXED_DT, {
          shootReleased: true,
          aimX: PITCH.right,
          aimY: targetY,
        });
        consumeEvents(world);
      }
      if (world.ball.ownerId === null) {
        for (let f = 0; f < 8; f += 1) {
          stepWorld(world, FIXED_DT, {});
          consumeEvents(world);
          if (world.ball.ownerId !== null || world.phase !== 'playing') break;
        }
      }
      if (world.phase === 'playing' && world.ball.ownerId === null && world.ball.z > 8) {
        break;
      }
    }
  }

  return world;
}

function buildPlayShot() {
  const world = createWorld(DEFAULT_SEED);
  startMatch(world);
  setTacticalStance(world, 0, 'balanced');
  const state = {};

  for (let t = 0; t < 3600; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);

    const ap = world.players[world.activePlayerId];
    if (
      world.phase === 'playing' &&
      world.clockRemaining <= 108 &&
      ap.hasBall &&
      ap.x > PITCH.left + 220 &&
      ap.x < PITCH.cx + 110
    ) {
      const tb = findThroughBallTarget(world, ap, 1, 0);
      if (tb && Math.hypot(tb.leadX - ap.x, tb.leadY - ap.y) > 130) {
        stepWorld(world, FIXED_DT, {
          moveX: 1,
          moveY: 0,
          throughPressed: true,
          aimX: tb.leadX,
          aimY: tb.leadY,
        });
        consumeEvents(world);
        for (let f = 0; f < 6; f += 1) {
          stepWorld(world, FIXED_DT, { teamPressHeld: false });
          consumeEvents(world);
        }
        if (world.phase === 'playing' && world.ball.ownerId === null && world.activePassArc) {
          break;
        }
      }
    }
  }

  return world;
}

function buildGoalShot() {
  const world = createWorld(2026);
  startMatch(world);
  setTacticalStance(world, 0, 'press');
  const state = {};

  for (let t = 0; t < 6000; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);

    if (world.phase === 'goal' && world.goalTeam === 0) {
      for (let k = 0; k < 8; k += 1) {
        stepWorld(world, FIXED_DT, {});
        consumeEvents(world);
      }
      break;
    }
  }

  return world;
}

function buildEndShot() {
  const world = createWorld(2025);
  startMatch(world);
  const state = {};

  for (let t = 0; t < 16000 && world.phase !== 'fulltime'; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);
  }

  return world;
}

/**
 * Create a deterministic real-simulation world frozen at `'cover' | 'play' | 'goal' | 'end'`.
 */
export function createShotState(shotName) {
  const key = String(shotName || 'cover').trim().toLowerCase();
  if (key === 'play') return buildPlayShot();
  if (key === 'goal') return buildGoalShot();
  if (key === 'end') return buildEndShot();
  return buildCoverShot();
}
