import type { AppAction, AppState, CameraMode, ControlInput, FlightRuntimePort, ScenePort } from '../shared/contracts';
import { clamp } from '../shared/math';

export interface InputManagerOptions {
  flight: FlightRuntimePort;
  getState: () => AppState;
  dispatch: (action: AppAction) => void;
  scene?: ScenePort;
  getManualInput?: () => ControlInput;
  initialManual?: ControlInput;
  onResetFlight?: () => void;
  window?: Window;
  document?: Document;
  throttleRatePerS?: number;
}

export interface InputManager {
  attach(): void;
  detach(): void;
  update(dtS: number): void;
  clearHeld(): void;
  handleKeyDown(event: KeyboardEvent): boolean;
  handleKeyUp(event: KeyboardEvent): boolean;
  getHeldKeys(): string[];
  isAttached(): boolean;
}

const CAMERA_CYCLE: readonly CameraMode[] = ['cinematic', 'chase', 'flyby', 'orbit', 'nose'];
const FLIGHT_KEYS = new Set(['w', 's', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const THROTTLE_KEYS = new Set(['=', 'pageup', '-', 'pagedown']);
const TOGGLE_KEYS = new Set(['x', 'b', 'g', 'p', 'r', 'c', 'l', 'm', 'o', 'h', '?']);
const DEFAULT_MANUAL: ControlInput = { pitch: 0, roll: 0, yaw: 0, throttle: 0.7, afterburner: 0, airbrake: 0, gearDown: false };
/** Shift + flight key = 20% stick deflection (0.2) for fine climbs; plain keys stay full ±1. */
export const FINE_STICK_DEFLECTION = 0.2;
const FINE_PREFIX = 'shift:';

export function isTextEditingTarget(element: Element | null): boolean {
  if (!element) return false;
  const tag = element.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if ((element as HTMLElement).isContentEditable) return true;
  return element.getAttribute?.('contenteditable') === 'true';
}

export function isFlightKeyboardFocus(element: Element | null): boolean {
  if (!element) return true;
  const tag = element.tagName?.toLowerCase();
  if (tag === 'body' || tag === 'html') return true;
  if (element.closest?.('[data-flight-keys="true"]')) return true;
  if (tag === 'canvas' && element.closest?.('[data-testid="viewport-stage"]')) return true;
  return false;
}

export function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key.toLowerCase();
}

/**
 * Keyboard/touch-aware flight input manager. It only emits ControlInput patches;
 * all control authority, envelope and physics stay inside SimEngine.
 */
export function createInputManager(options: InputManagerOptions): InputManager {
  const win = options.window ?? window;
  const doc = options.document ?? win.document;
  const throttleRate = options.throttleRatePerS ?? 0.45;
  let attached = false;
  let fallbackManual: ControlInput = { ...(options.initialManual ?? DEFAULT_MANUAL) };
  const held = new Set<string>();

  function manual(): ControlInput {
    try { return options.getManualInput?.() ?? fallbackManual; } catch { return fallbackManual; }
  }

  function fineOrFull(positive: readonly string[], negative: readonly string[]): number {
    const full = (negative.some((key) => held.has(key)) ? -1 : 0) + (positive.some((key) => held.has(key)) ? 1 : 0);
    if (full !== 0) return clamp(full, -1, 1);
    const fine =
      (negative.some((key) => held.has(FINE_PREFIX + key)) ? -FINE_STICK_DEFLECTION : 0) +
      (positive.some((key) => held.has(FINE_PREFIX + key)) ? FINE_STICK_DEFLECTION : 0);
    return clamp(fine, -FINE_STICK_DEFLECTION, FINE_STICK_DEFLECTION);
  }

  function applyStick(): void {
    const pitch = fineOrFull(['s', 'arrowdown'], ['w', 'arrowup']);
    const roll = fineOrFull(['d', 'arrowright'], ['a', 'arrowleft']);
    const yaw = fineOrFull(['e'], ['q']);
    const state = options.getState();
    if ((pitch !== 0 || roll !== 0 || yaw !== 0) && state.mode !== 'manual') {
      options.dispatch({ type: 'SET_MODE', mode: 'manual' });
    }
    fallbackManual = { ...fallbackManual, pitch, roll, yaw };
    options.flight.setManualInput({ pitch, roll, yaw });
  }

  function releaseAllInputs(): void {
    held.clear();
    fallbackManual = { ...fallbackManual, pitch: 0, roll: 0, yaw: 0 };
    try { options.flight.setManualInput({ pitch: 0, roll: 0, yaw: 0 }); } catch { /* disposed flight port */ }
  }

  function togglePatch(patch: Partial<ControlInput>): void {
    Object.assign(fallbackManual, patch);
    options.flight.setManualInput(patch);
  }

  function handleKeyDown(event: KeyboardEvent): boolean {
    if (!attached) return false;
    if (event.defaultPrevented) return false;
    const state = options.getState();
    const key = normalizeKey(event.key);
    if (state.activeSheet !== 'none') {
      if (state.activeSheet === 'help' && (key === 'h' || key === '?') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        options.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
        return true;
      }
      return false;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (key === 'escape') {
      const status = state.lastManeuver.status;
      if (status === 'running' || status === 'paused') {
        event.preventDefault();
        options.dispatch({ type: 'MANEUVER_ABORT', recover: true });
        releaseAllInputs();
        return true;
      }
      return false;
    }
    if (isTextEditingTarget(doc.activeElement)) return false;
    if (FLIGHT_KEYS.has(key)) {
      if (!isFlightKeyboardFocus(doc.activeElement)) return false;
      if (event.repeat) return true;
      held.add(event.shiftKey ? FINE_PREFIX + key : key);
      event.preventDefault();
      applyStick();
      return true;
    }
    if (THROTTLE_KEYS.has(key)) {
      held.add(key);
      event.preventDefault();
      return true;
    }
    if (!TOGGLE_KEYS.has(key)) return false;
    if (event.repeat) return true;
    event.preventDefault();
    switch (key) {
      case 'x': {
        const next = manual().afterburner > 0.5 ? 0 : 1;
        togglePatch({ afterburner: next });
        return true;
      }
      case 'b': {
        const next = manual().airbrake > 0.5 ? 0 : 1;
        togglePatch({ airbrake: next });
        return true;
      }
      case 'g': {
        togglePatch({ gearDown: !manual().gearDown });
        return true;
      }
      case 'p':
        if (state.mode === 'inspect') return true;
        options.dispatch({ type: 'SET_PAUSED', paused: !state.paused });
        return true;
      case 'r':
        if (state.mode === 'maneuver') options.dispatch({ type: 'MANEUVER_RESET' });
        else {
          if (options.onResetFlight) options.onResetFlight();
          else { options.flight.resetFlight(); options.dispatch({ type: 'SET_MODE', mode: 'attract' }); }
        }
        releaseAllInputs();
        return true;
      case 'c': {
        const next = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(state.cameraMode) + 1) % CAMERA_CYCLE.length];
        options.dispatch({ type: 'SET_CAMERA_MODE', cameraMode: next });
        return true;
      }
      case 'l':
        options.dispatch({ type: 'SET_EVIDENCE_LENS', mode: state.evidenceLens === 'grade' ? 'off' : 'grade' });
        return true;
      case 'm':
        if (state.mode !== 'manual') options.dispatch({ type: 'SET_MODE', mode: 'manual' });
        return true;
      case 'o':
        options.dispatch({ type: 'SET_ENV_FLAGS', patch: { airflow: !state.envFlags.airflow } });
        return true;
      case 'h':
      case '?':
        // handleKeyDown returns early while any sheet is open, so H/? always opens help here.
        options.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'help' });
        return true;
      default:
        return false;
    }
  }

  function handleKeyUp(event: KeyboardEvent): boolean {
    const key = normalizeKey(event.key);
    if (!FLIGHT_KEYS.has(key) && !THROTTLE_KEYS.has(key)) return false;
    const releasedFull = held.delete(key);
    const releasedFine = held.delete(FINE_PREFIX + key);
    if (releasedFull || releasedFine) {
      if (FLIGHT_KEYS.has(key)) {
        event.preventDefault();
        applyStick();
      } else {
        event.preventDefault();
      }
      return true;
    }
    return false;
  }

  function onKeyDown(event: KeyboardEvent): void { handleKeyDown(event); }
  function onKeyUp(event: KeyboardEvent): void { handleKeyUp(event); }
  function onBlur(): void { if (attached) releaseAllInputs(); }
  function onVisibility(): void { if (doc.hidden) releaseAllInputs(); }

  return {
    attach() {
      if (attached) return;
      attached = true;
      win.addEventListener('keydown', onKeyDown);
      win.addEventListener('keyup', onKeyUp);
      win.addEventListener('blur', onBlur);
      doc.addEventListener('visibilitychange', onVisibility);
    },
    detach() {
      if (!attached) return;
      attached = false;
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
      doc.removeEventListener('visibilitychange', onVisibility);
      releaseAllInputs();
    },
    update(dtS: number) {
      if (!Number.isFinite(dtS) || dtS <= 0) return;
      if (options.getState().activeSheet !== 'none') return;
      const up = held.has('=') || held.has('pageup');
      const down = held.has('-') || held.has('pagedown');
      if (up === down) return;
      const current = manual();
      const throttle = clamp(current.throttle + (up ? 1 : -1) * throttleRate * Math.min(dtS, 0.1), 0, 1);
      if (throttle !== current.throttle) {
        fallbackManual = { ...fallbackManual, throttle };
        options.flight.setManualInput({ throttle });
      }
    },
    clearHeld() { releaseAllInputs(); },
    handleKeyDown,
    handleKeyUp,
    getHeldKeys() { return [...held]; },
    isAttached() { return attached; },
  };
}
