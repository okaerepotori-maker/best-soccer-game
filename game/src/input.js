// Pitchcraft: Floodlight Cup — keyboard + pointer input controller.

import { CANVAS_HEIGHT, CANVAS_WIDTH } from './config.js';
import { clamp } from './math.js';

const PREVENT_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const PASS_KEYS = new Set(['Space', 'KeyJ', 'KeyZ']);
const THROUGH_KEYS = new Set(['KeyQ']);
const SHOOT_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyX']);
const SWITCH_KEYS = new Set(['KeyE']);
const PRESS_KEYS = new Set(['KeyF']);
const STANCE_KEYS = new Map([
  ['Digit1', 'balanced'],
  ['Digit2', 'press'],
  ['Digit3', 'counter'],
]);

function isShootKey(code, key) {
  return SHOOT_KEYS.has(code) || key === 'Shift';
}

function isEditableTarget(target) {
  const tag = target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
}

/**
 * Create responsive keyboard + pointer controls mapped to 1280x720 logical canvas coordinates.
 */
export function createInput(canvas, handlers = {}) {
  const heldKeys = new Set();
  let rightMouseDown = false;
  let passPressed = false;
  let throughPressed = false;
  let shootReleased = false;
  let switchPressed = false;
  let pendingStance = null;

  let pointerX = CANVAS_WIDTH * 0.5;
  let pointerY = CANVAS_HEIGHT * 0.5;
  let hasPointer = false;
  let aimActive = false;

  function isHeld(...codes) {
    for (let i = 0; i < codes.length; i += 1) {
      if (heldKeys.has(codes[i])) return true;
    }
    return false;
  }

  function isShootKeyHeld() {
    for (const code of SHOOT_KEYS) {
      if (heldKeys.has(code)) return true;
    }
    return false;
  }

  function mapCanvasCoords(e) {
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') {
      return { x: pointerX, y: pointerY };
    }
    const rect = canvas.getBoundingClientRect();
    const w = canvas.width || CANVAS_WIDTH;
    const h = canvas.height || CANVAS_HEIGHT;
    const scaleX = w / (rect.width || w);
    const scaleY = h / (rect.height || h);
    return {
      x: clamp((e.clientX - rect.left) * scaleX, 0, w),
      y: clamp((e.clientY - rect.top) * scaleY, 0, h),
    };
  }

  function updateCursor(x, y) {
    if (!canvas?.style) return;
    canvas.style.cursor = handlers.isOverButton?.(x, y) ? 'pointer' : 'default';
  }

  function resetInputs() {
    heldKeys.clear();
    rightMouseDown = false;
    passPressed = false;
    throughPressed = false;
    shootReleased = false;
    switchPressed = false;
    pendingStance = null;
    aimActive = false;
  }

  function onKeyDown(e) {
    if (isEditableTarget(e.target)) return;
    const code = e.code || e.key;
    if (PREVENT_KEYS.has(code) || PREVENT_KEYS.has(e.key)) {
      e.preventDefault();
    }
    handlers.onUserGesture?.();

    const keyId = isShootKey(code, e.key) && !SHOOT_KEYS.has(code) ? 'ShiftLeft' : code;
    const isRepeat = Boolean(e.repeat) || heldKeys.has(keyId);
    heldKeys.add(keyId);

    if (isRepeat) return;

    if (code === 'KeyP' || code === 'Escape' || e.key === 'Escape') {
      handlers.onTogglePause?.();
      return;
    }
    if (code === 'KeyM') {
      handlers.onToggleMute?.();
      return;
    }
    if (code === 'Enter' || e.key === 'Enter') {
      handlers.onStartOrRestart?.();
      return;
    }
    if (code === 'KeyR' && (!handlers.isPaused || handlers.isPaused())) {
      handlers.onRestartMatch?.();
      return;
    }
    if (PASS_KEYS.has(code)) {
      passPressed = true;
    }
    if (THROUGH_KEYS.has(code)) {
      throughPressed = true;
    }
    if (SWITCH_KEYS.has(code)) {
      switchPressed = true;
    }
    if (STANCE_KEYS.has(code)) {
      const stanceId = STANCE_KEYS.get(code);
      pendingStance = stanceId;
      handlers.onSetStance?.(stanceId);
    }
  }

  function onKeyUp(e) {
    const code = e.code || e.key;
    const keyId = isShootKey(code, e.key) && !SHOOT_KEYS.has(code) ? 'ShiftLeft' : code;
    const wasShoot = isShootKeyHeld();
    heldKeys.delete(keyId);
    if (wasShoot && !isShootKeyHeld() && !rightMouseDown) {
      shootReleased = true;
    }
  }

  function onPointerMove(e) {
    const pos = mapCanvasCoords(e);
    pointerX = pos.x;
    pointerY = pos.y;
    hasPointer = true;
    aimActive = true;
    updateCursor(pos.x, pos.y);
  }

  function onPointerDown(e) {
    handlers.onUserGesture?.();
    canvas?.focus?.({ preventScroll: true });

    const pos = mapCanvasCoords(e);
    pointerX = pos.x;
    pointerY = pos.y;
    hasPointer = true;

    if (e.button === 2) {
      e.preventDefault();
      aimActive = true;
      rightMouseDown = true;
      return;
    }

    if (e.button === 0) {
      const consumed = Boolean(handlers.onPointerClick?.(pos.x, pos.y));
      updateCursor(pos.x, pos.y);
      if (!consumed) {
        aimActive = true;
        passPressed = true;
      }
    }
  }

  function onPointerUp(e) {
    if (e.button === 2 && rightMouseDown) {
      rightMouseDown = false;
      if (!isShootKeyHeld()) {
        shootReleased = true;
      }
    }
  }

  function onPointerCancel() {
    if (rightMouseDown) {
      rightMouseDown = false;
      if (!isShootKeyHeld()) {
        shootReleased = true;
      }
    }
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  function buildSnapshot() {
    let moveX = (isHeld('KeyD', 'ArrowRight') ? 1 : 0) - (isHeld('KeyA', 'ArrowLeft') ? 1 : 0);
    let moveY = (isHeld('KeyS', 'ArrowDown') ? 1 : 0) - (isHeld('KeyW', 'ArrowUp') ? 1 : 0);
    if (moveX !== 0 && moveY !== 0) {
      moveX *= Math.SQRT1_2;
      moveY *= Math.SQRT1_2;
    }
    const shootHeld = isShootKeyHeld() || rightMouseDown;
    const teamPressHeld = isHeld('KeyF');
    return {
      moveX,
      moveY,
      sprint: isHeld('KeyR'),
      passPressed,
      throughPressed,
      shootHeld,
      shootReleased,
      switchPressed,
      teamPressHeld,
      stanceChange: pendingStance,
      aimX: aimActive ? pointerX : null,
      aimY: aimActive ? pointerY : null,
      pointerX,
      pointerY,
      hasPointer,
      charging: shootHeld,
    };
  }

  function getState() {
    return buildSnapshot();
  }

  function consumeControls() {
    const out = buildSnapshot();
    passPressed = false;
    throughPressed = false;
    shootReleased = false;
    switchPressed = false;
    pendingStance = null;
    return out;
  }

  const hasWindow = typeof window !== 'undefined';
  if (hasWindow) {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', resetInputs);
  }
  if (canvas?.addEventListener) {
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('contextmenu', onContextMenu);
  }

  function destroy() {
    if (hasWindow) {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', resetInputs);
    }
    if (canvas?.removeEventListener) {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    }
  }

  return { consumeControls, getState, resetInputs, destroy };
}
