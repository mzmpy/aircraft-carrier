// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppAction, ControlInput, FlightRuntimePort } from '../../src/shared/contracts';
import { createAppStore } from '../../src/app/store';
import { createAppController } from '../../src/app/controller';
import { createStubScenePort } from '../../src/app/ports';
import { createInputManager } from '../../src/app/inputManager';

const READY = { phase: 'ready' as const, progress01: 1, labelZh: '就绪', detailZh: null };
const INITIAL: ControlInput = { pitch: 0, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, airbrake: 0, gearDown: false };

function setup(overrides: Record<string, unknown> = {}) {
  let manual: ControlInput = { ...INITIAL };
  const patches: Array<Partial<ControlInput>> = [];
  const flight = {
    available: true,
    getSimState: () => null, getManeuverRun: () => null,
    setMode: vi.fn(), setPaused: vi.fn(), setTimeScale: vi.fn(),
    setManualInput: vi.fn((patch: Partial<ControlInput>) => { patches.push(patch); manual = { ...manual, ...patch }; }),
    setManualSettings: vi.fn(), setWindConfig: vi.fn(), startManeuver: vi.fn(), resetManeuver: vi.fn(),
    abortManeuver: vi.fn(), resetFlight: vi.fn(), cancelRecovery: vi.fn(),
  } as unknown as FlightRuntimePort;
  const store = createAppStore({ boot: { ...READY }, ...overrides });
  const scene = createStubScenePort();
  const controller = createAppController(store, flight, scene);
  const onResetFlight = vi.fn();
  const manager = createInputManager({
    flight, getState: () => store.getState(), dispatch: (a: AppAction) => controller.dispatch(a), scene,
    getManualInput: () => manual, onResetFlight, window, document,
  });
  manager.attach();
  return { store, flight, scene, controller, manager, manual: () => manual, patches, onResetFlight };
}

function key(keyName: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...init });
}

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { vi.restoreAllMocks(); });

describe('keyboard input manager and focus protection', () => {
  it('takes over into assisted manual mode on stick input and releases to neutral on keyup', () => {
    const h = setup();
    expect(h.manager.handleKeyDown(key('s'))).toBe(true);
    expect(h.store.getState().mode).toBe('manual');
    expect(h.store.getState().paused).toBe(false);
    expect(h.manual().pitch).toBe(1);
    expect(h.flight.setMode).toHaveBeenCalledWith('manual');
    h.manager.handleKeyUp(key('ArrowUp'));
    // ArrowDown held + ArrowUp pressed cancel. release both to neutral
    h.manager.handleKeyDown(key('ArrowUp'));
    expect(h.manual().pitch).toBe(0);
    h.manager.handleKeyUp(key('ArrowUp'));
    expect(h.manual().pitch).toBe(1);
    h.manager.handleKeyUp(key('s'));
    expect(h.manual().pitch).toBe(0);
    h.manager.detach();
  });

  it('combines roll/yaw keys and ignores keys when a button has focus', () => {
    const h = setup({ mode: 'manual' });
    const button = document.createElement('button'); document.body.appendChild(button); button.focus();
    expect(h.manager.handleKeyDown(key('d'))).toBe(false);
    expect(h.manual().roll).toBe(0);
    const stage = document.createElement('div'); stage.tabIndex = -1; stage.setAttribute('data-flight-keys', 'true'); document.body.appendChild(stage); stage.focus();
    expect(h.manager.handleKeyDown(key('d'))).toBe(true);
    expect(h.manual().roll).toBe(1);
    expect(h.manager.handleKeyDown(key('e'))).toBe(true);
    expect(h.manual()).toMatchObject({ roll: 1, yaw: 1 });
    expect(h.manager.handleKeyUp(key('d'))).toBe(true);
    expect(h.manual()).toMatchObject({ roll: 0, yaw: 1 });
    h.manager.clearHeld();
    expect(h.manual()).toMatchObject({ pitch: 0, roll: 0, yaw: 0 });
    h.manager.detach();
  });

  it('gives 0.2 fine stick deflection with Shift held while plain keys stay full deflection', () => {
    const h = setup({ mode: 'manual' });
    // Shift + S / ArrowDown = 20% pull (SAS load-factor target 1 + 2.5*0.2 = 1.5 g).
    expect(h.manager.handleKeyDown(key('S', { shiftKey: true }))).toBe(true);
    expect(h.manual().pitch).toBeCloseTo(0.2, 9);
    // A full key held at the same time takes precedence; releasing it returns to the fine value.
    expect(h.manager.handleKeyDown(key('ArrowDown'))).toBe(true);
    expect(h.manual().pitch).toBe(1);
    expect(h.manager.handleKeyUp(key('ArrowDown'))).toBe(true);
    expect(h.manual().pitch).toBeCloseTo(0.2, 9);
    // Keyup matches even if Shift was released first (the browser reports lowercase 's').
    expect(h.manager.handleKeyUp(key('s'))).toBe(true);
    expect(h.manual().pitch).toBe(0);
    expect(h.manager.handleKeyDown(key('W', { shiftKey: true }))).toBe(true);
    expect(h.manual().pitch).toBeCloseTo(-0.2, 9);
    expect(h.manager.handleKeyUp(key('w'))).toBe(true);
    expect(h.manager.handleKeyDown(key('D', { shiftKey: true }))).toBe(true);
    expect(h.manual().roll).toBeCloseTo(0.2, 9);
    expect(h.manager.handleKeyUp(key('D'))).toBe(true);
    expect(h.manual().roll).toBe(0);
    // Leaving the window clears held fine keys (releaseAllInputs).
    h.manager.handleKeyDown(key('E', { shiftKey: true }));
    expect(h.manual().yaw).toBeCloseTo(0.2, 9);
    window.dispatchEvent(new Event('blur'));
    expect(h.manual()).toMatchObject({ pitch: 0, roll: 0, yaw: 0 });
    h.manager.detach();
  });

  it('ignores flight keys while editing a field, with modifiers, or while a sheet is open', () => {
    const h = setup({ mode: 'attract' });
    const input = document.createElement('input'); document.body.appendChild(input); input.focus();
    expect(h.manager.handleKeyDown(key('w'))).toBe(false);
    expect(h.store.getState().mode).toBe('attract');
    input.remove(); document.body.focus();
    expect(h.manager.handleKeyDown(key('w', { ctrlKey: true }))).toBe(false);
    expect(h.store.getState().mode).toBe('attract');
    h.store.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'sources' });
    expect(h.manager.handleKeyDown(key('w'))).toBe(false);
    expect(h.manager.handleKeyDown(key('p'))).toBe(false);
    h.store.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
    h.manager.detach();
  });

  it('H / ? toggles the help sheet, while other sheets are not hijacked', () => {
    const h = setup();
    expect(h.manager.handleKeyDown(key('h'))).toBe(true);
    expect(h.store.getState().activeSheet).toBe('help');
    expect(h.manager.handleKeyDown(key('?'))).toBe(true);
    expect(h.store.getState().activeSheet).toBe('none');
    expect(h.manager.handleKeyDown(key('h'))).toBe(true);
    expect(h.store.getState().activeSheet).toBe('help');
    h.store.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'sources' });
    expect(h.manager.handleKeyDown(key('h'))).toBe(false);
    expect(h.store.getState().activeSheet).toBe('sources');
    h.manager.detach();
  });

  it('handles system toggles P, C, L, M, O without modifier shortcuts', () => {
    const h = setup();
    h.manager.handleKeyDown(key('p'));
    expect(h.store.getState().paused).toBe(true);
    h.manager.handleKeyDown(key('p'));
    expect(h.store.getState().paused).toBe(false);
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) { h.manager.handleKeyDown(key('c')); seen.push(h.store.getState().cameraMode); }
    expect(seen).toEqual(['chase', 'flyby', 'orbit', 'nose', 'cinematic']);
    h.manager.handleKeyDown(key('l')); expect(h.store.getState().evidenceLens).toBe('grade');
    h.manager.handleKeyDown(key('o')); expect(h.store.getState().envFlags.airflow).toBe(false);
    h.manager.handleKeyDown(key('m')); expect(h.store.getState().mode).toBe('manual');
    // P is ignored while inspecting (physics must remain paused).
    h.store.dispatch({ type: 'SET_MODE', mode: 'inspect' });
    expect(h.manager.handleKeyDown(key('p'))).toBe(true);
    expect(h.store.getState().paused).toBe(true);
    h.manager.detach();
  });

  it('applies throttle from held = / - keys at the documented rate and toggles X, B, G', () => {
    const h = setup({ mode: 'manual' });
    expect(h.manager.handleKeyDown(key('='))).toBe(true);
    h.manager.update(0.1);
    expect(h.manual().throttle).toBeCloseTo(0.545, 10);
    h.manager.handleKeyUp(key('='));
    h.manager.handleKeyDown(key('PageDown'));
    h.manager.update(0.1);
    expect(h.manual().throttle).toBeCloseTo(0.5, 10);
    h.manager.handleKeyUp(key('PageDown'));
    h.manager.handleKeyDown(key('x')); expect(h.manual().afterburner).toBe(1);
    h.manager.handleKeyDown(key('x')); expect(h.manual().afterburner).toBe(0);
    h.manager.handleKeyDown(key('b')); expect(h.manual().airbrake).toBe(1);
    h.manager.handleKeyDown(key('b')); expect(h.manual().airbrake).toBe(0);
    h.manager.handleKeyDown(key('g')); expect(h.manual().gearDown).toBe(true);
    h.manager.handleKeyDown(key('g')); expect(h.manual().gearDown).toBe(false);
    h.manager.detach();
  });

  it('R resets maneuver when in the lab and calls the full reset callback otherwise', () => {
    const h = setup({ mode: 'maneuver', lastManeuver: { id: 'M6', status: 'running', phaseId: 'approach-setup', progress01: 0.2 } });
    h.manager.handleKeyDown(key('r'));
    expect(h.flight.resetManeuver).toHaveBeenCalledWith('M6');
    expect(h.store.getState().lastManeuver.status).toBe('idle');
    h.manager.detach();
    const h2 = setup({ mode: 'attract' });
    h2.manager.handleKeyDown(key('r'));
    expect(h2.onResetFlight).toHaveBeenCalledTimes(1);
    h2.manager.detach();
  });

  it('releases held axes on blur, detach and visibility loss; attach/detach are idempotent', () => {
    const h = setup({ mode: 'manual' });
    expect(h.manager.isAttached()).toBe(true);
    h.manager.handleKeyDown(key('s'));
    expect(h.manual().pitch).toBe(1);
    window.dispatchEvent(new Event('blur'));
    expect(h.manual().pitch).toBe(0);
    h.manager.handleKeyDown(key('d'));
    expect(h.manual().roll).toBe(1);
    h.manager.detach();
    h.manager.detach();
    expect(h.manual().roll).toBe(0);
    expect(h.manager.isAttached()).toBe(false);
    expect(h.manager.handleKeyDown(key('w'))).toBe(false);
  });

  it('Escape with no sheet aborts a running or paused maneuver with recover=true', () => {
    for (const status of ['running', 'paused'] as const) {
      const h = setup({ mode: 'maneuver', paused: status === 'paused', lastManeuver: { id: 'M6', status, phaseId: 'approach', progress01: 0.4 } });
      const event = key('Escape');
      expect(h.manager.handleKeyDown(event)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(h.flight.abortManeuver).toHaveBeenCalledWith(true);
      expect(h.store.getState().mode).toBe('manual');
      expect(h.store.getState().lastManeuver.status).toBe('aborted');
      h.manager.detach();
    }
    const idle = setup({ mode: 'maneuver' });
    const idleEvent = key('Escape');
    expect(idle.manager.handleKeyDown(idleEvent)).toBe(false);
    expect(idle.flight.abortManeuver).not.toHaveBeenCalled();
    idle.manager.detach();
    const openSheet = setup({ mode: 'maneuver', lastManeuver: { id: 'M6', status: 'running', phaseId: 'approach', progress01: 0.4 } });
    openSheet.store.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'sources' });
    expect(openSheet.manager.handleKeyDown(key('Escape'))).toBe(false);
    expect(openSheet.flight.abortManeuver).not.toHaveBeenCalled();
    openSheet.manager.detach();
  });
});
