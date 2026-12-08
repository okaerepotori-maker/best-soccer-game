// Pitchcraft: Floodlight Cup — browser game loop and diagnostic entrypoint.

import { createAudio } from './audio.js';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './config.js';
import { consumeEvents, createWorld, setTacticalStance, startMatch, stepWorld, togglePause } from './engine.js';
import { createInput } from './input.js';
import { getButtonRects, renderMatch } from './render.js';
import { createShotState, resolveShotParam } from './shots.js';

const FIXED_DT = 1 / 60;

function hitTest(rect, x, y) {
  return Boolean(rect && rect.active && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
}

function formatStatusText(world, muted) {
  const [h, a] = world.score;
  const home = world.teams[0]?.name || 'SOLARIS FC';
  const away = world.teams[1]?.name || 'VESPERA UTD';
  const audioNote = muted ? ' Audio muted.' : '';

  switch (world.phase) {
    case 'title':
      return `Pitchcraft: Floodlight Cup — Title screen. Press Enter or click Kick Off.${audioNote}`;
    case 'kickoff':
      return `Kickoff — ${home} ${h}, ${away} ${a}.${audioNote}`;
    case 'goal': {
      const scorer = world.goalScorerName || 'Goal';
      const teamName = world.teams[world.goalTeam ?? 0]?.name || home;
      return `Goal! ${scorer} scores for ${teamName}. ${home} ${h}, ${away} ${a}.${audioNote}`;
    }
    case 'paused':
      return `Match paused — ${home} ${h}, ${away} ${a}. Press P to resume or R to restart.${audioNote}`;
    case 'fulltime':
      return `Full time — Final score ${home} ${h}, ${away} ${a}. Press Enter or click Play Again.${audioNote}`;
    default:
      return `Match live — ${home} ${h}, ${away} ${a}.${audioNote}`;
  }
}

function bootstrap() {
  if (typeof document === 'undefined') return;
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;

  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const srStatus = document.getElementById('sr-status');
  const audio = createAudio();
  const shot = resolveShotParam();

  let lastStatusKey = '';
  function syncSrStatus(world) {
    if (!srStatus) return;
    const key = `${world.phase}|${world.score[0]}-${world.score[1]}|${world.goalTeam}|${audio.isMuted()}`;
    if (key === lastStatusKey) return;
    lastStatusKey = key;
    srStatus.textContent = formatStatusText(world, audio.isMuted());
  }

  if (shot) {
    const world = createShotState(shot);
    const inputState = {
      muted: audio.isMuted(),
      charging: world.shotCharge > 0.05,
      pointerX: 0,
      pointerY: 0,
      hasPointer: false,
    };
    renderMatch(ctx, world, inputState);
    syncSrStatus(world);
    window.__PITCHCRAFT = { world, ready: true, shot };
    return;
  }

  const world = createWorld();
  let input = null;

  function beginMatch() {
    audio.playEvent('ui');
    startMatch(world);
    input?.resetInputs();
    syncSrStatus(world);
  }

  function resumeFromPause() {
    togglePause(world);
    input?.resetInputs();
    audio.playEvent('ui');
    syncSrStatus(world);
  }

  input = createInput(canvas, {
    onUserGesture: () => audio.unlock(),
    isPaused: () => world.phase === 'paused',
    isOverButton: (x, y) => {
      const rects = getButtonRects(world);
      return (
        hitTest(rects.mute, x, y) ||
        hitTest(rects.kickoff, x, y) ||
        hitTest(rects.rematch, x, y) ||
        hitTest(rects.resume, x, y) ||
        hitTest(rects.restart, x, y) ||
        hitTest(rects.stanceBalanced, x, y) ||
        hitTest(rects.stancePress, x, y) ||
        hitTest(rects.stanceCounter, x, y)
      );
    },
    onPointerClick: (x, y) => {
      audio.unlock();
      const rects = getButtonRects(world);
      if (hitTest(rects.mute, x, y)) {
        audio.setMuted(!audio.isMuted());
        if (!audio.isMuted()) audio.playEvent('ui');
        syncSrStatus(world);
        return true;
      }
      if (hitTest(rects.stanceBalanced, x, y)) {
        setTacticalStance(world, 0, 'balanced');
        audio.playEvent('ui');
        return true;
      }
      if (hitTest(rects.stancePress, x, y)) {
        setTacticalStance(world, 0, 'press');
        audio.playEvent('ui');
        return true;
      }
      if (hitTest(rects.stanceCounter, x, y)) {
        setTacticalStance(world, 0, 'counter');
        audio.playEvent('ui');
        return true;
      }
      if (hitTest(rects.kickoff, x, y) || hitTest(rects.rematch, x, y) || hitTest(rects.restart, x, y)) {
        beginMatch();
        return true;
      }
      if (hitTest(rects.resume, x, y)) {
        resumeFromPause();
        return true;
      }
      return false;
    },
    onSetStance: (stanceId) => {
      audio.unlock();
      setTacticalStance(world, 0, stanceId);
      audio.playEvent('ui');
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      if (!audio.isMuted()) audio.playEvent('ui');
      syncSrStatus(world);
    },
    onTogglePause: () => {
      audio.unlock();
      const prev = world.phase;
      const next = togglePause(world);
      if (next !== prev) {
        input.resetInputs();
        audio.playEvent('ui');
        syncSrStatus(world);
      }
    },
    onStartOrRestart: () => {
      audio.unlock();
      if (world.phase === 'title' || world.phase === 'fulltime') {
        beginMatch();
      } else if (world.phase === 'paused') {
        resumeFromPause();
      }
    },
    onRestartMatch: () => {
      audio.unlock();
      if (world.phase === 'paused') {
        beginMatch();
      }
    },
  });

  window.__PITCHCRAFT = { world, ready: true, shot: null, audio, input };
  syncSrStatus(world);
  renderMatch(ctx, world, { ...input.getState(), muted: audio.isMuted() });

  let accumulator = 0;
  let lastTs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  function frame(now) {
    const dtRaw = Math.max(0, (now - lastTs) / 1000);
    lastTs = now;
    accumulator = Math.min(accumulator + Math.min(dtRaw, 0.05), 0.1);

    while (accumulator >= FIXED_DT) {
      const controls = input.consumeControls();
      stepWorld(world, FIXED_DT, controls);
      const events = consumeEvents(world);
      for (let i = 0; i < events.length; i += 1) {
        audio.playEvent(events[i]);
      }
      accumulator -= FIXED_DT;
    }

    const peek = input.getState();
    syncSrStatus(world);
    renderMatch(ctx, world, {
      ...peek,
      muted: audio.isMuted(),
      charging: Boolean(peek.shootHeld || world.shotCharge > 0.05),
    });
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

bootstrap();
