// Pitchcraft: Floodlight Cup — deterministic ?shot= showcase scene generator.

import { decidePlayerAI, evaluateTeamTactics } from './ai.js';
import { DEFAULT_SEED, GOAL, PITCH } from './config.js';
import { consumeEvents, createWorld, startMatch, stepWorld } from './engine.js';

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
  let shootHeld = false;
  let shootReleased = false;
  let switchPressed = false;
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
        state.targetPower = Math.min(0.65, Math.max(0.32, action.power * 0.65));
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
    }
  }

  return { moveX, moveY, sprint, passPressed, shootHeld, shootReleased, switchPressed, aimX, aimY };
}

function buildCoverShot() {
  const world = createWorld(DEFAULT_SEED);
  for (let i = 0; i < 240; i += 1) {
    stepWorld(world, FIXED_DT, {});
    consumeEvents(world);
  }
  return world;
}

function buildPlayShot() {
  const world = createWorld(DEFAULT_SEED);
  startMatch(world);
  const state = {};

  for (let t = 0; t < 2400; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);

    const ap = world.players[world.activePlayerId];
    const inClockWindow = world.clockRemaining >= 90 && world.clockRemaining <= 105;
    if (
      world.phase === 'playing' &&
      inClockWindow &&
      ap.hasBall &&
      ap.x > PITCH.cx + 25 &&
      nearestOpponentDist(world, ap) > 90
    ) {
      for (let k = 0; k < 14; k += 1) {
        stepWorld(world, FIXED_DT, {
          moveX: 0.9,
          moveY: 0.25,
          sprint: false,
          shootHeld: true,
          aimX: PITCH.right,
          aimY: GOAL.top + 24,
        });
        consumeEvents(world);
      }
      if (world.phase === 'playing' && world.players[world.activePlayerId].hasBall) {
        break;
      }
    }
  }

  return world;
}

function buildGoalShot() {
  const world = createWorld(2026);
  startMatch(world);
  const state = {};

  for (let t = 0; t < 6000; t += 1) {
    const controls = world.phase === 'playing' ? pilotControls(world, FIXED_DT, state) : {};
    stepWorld(world, FIXED_DT, controls);
    consumeEvents(world);

    if (world.phase === 'goal' && world.goalTeam === 0) {
      for (let k = 0; k < 6; k += 1) {
        stepWorld(world, FIXED_DT, {});
        consumeEvents(world);
      }
      break;
    }
  }

  return world;
}

function buildEndShot() {
  const world = createWorld(DEFAULT_SEED);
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
