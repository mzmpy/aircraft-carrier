import { describe, expect, it, vi } from 'vitest';
import type { AppAction, AppState, FlightState } from '../../src/shared/contracts';
import { createAppController } from '../../src/app/controller';
import { createAppStore } from '../../src/app/store';
import { createStubFlightRuntimePort, createStubScenePort } from '../../src/app/ports';
import { makeFlightState } from './fixtures';

function harness(overrides: Partial<AppState> = {}) {
  const store = createAppStore({ boot: { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null }, ...overrides });
  const flight = createStubFlightRuntimePort();
  const scene = createStubScenePort();
  const controller = createAppController(store, flight, scene);
  return { store, flight, scene, controller };
}
const methodNames = (port: { calls: Array<{ method: string }> }): string[] => port.calls.map((c) => c.method);
const clear = (port: { clearCalls(): void }): void => port.clearCalls();

describe('AppController port side effects (contracts F.4)', () => {
  it('performs no port calls for internal/pure actions', () => {
    const { controller, flight, scene } = harness();
    const actions: AppAction[] = [
      { type: 'BOOT_PROGRESS', loading: { phase: 'building-world', progress01: 0.5, labelZh: '世界', detailZh: null } },
      { type: 'BOOT_READY' },
      { type: 'RUNTIME_AVAILABILITY', available: true },
      { type: 'MANEUVER_RUN_UPDATED', id: 'M6', status: 'running', phaseId: 'approach-setup', progress01: 0.1 },
      { type: 'SYSTEM_REDUCED_MOTION', matches: true },
      { type: 'CLEAR_ERROR' },
      { type: 'SET_ADAPTIVE_QUALITY', enabled: false },
      { type: 'SET_HUD_VISIBLE', visible: false },
      { type: 'INSPECT_SET_HOTSPOTS', visible: false },
      { type: 'SET_MOBILE_DETENT', detent: 2 },
    ];
    for (const action of actions) controller.dispatch(action);
    expect(flight.calls).toEqual([]);
    expect(scene.calls).toEqual([]);
  });

  it('pauses only for runtime faults on APP_ERROR', () => {
    for (const code of ['context-lost', 'sim-nonfinite', 'unknown'] as const) {
      const { controller, flight } = harness();
      controller.dispatch({ type: 'APP_ERROR', error: { code, titleZh: '故障', messageZh: 'x', recoverable: true, canRetryQuality: false, canResetFlight: true } });
      expect(flight.calls).toEqual([{ method: 'setPaused', args: [true] }]);
    }
    const { controller, flight } = harness();
    controller.dispatch({ type: 'APP_ERROR', error: { code: 'webgl-unavailable', titleZh: '无 WebGL', messageZh: 'x', recoverable: true, canRetryQuality: false, canResetFlight: false } });
    expect(flight.calls).toEqual([]);
  });

  it('maps SET_MODE to the exact flight/scene order and reducer-derived camera', () => {
    for (const [mode, cameraMode, pause] of [
      ['attract', 'cinematic', false], ['maneuver', 'chase', false], ['manual', 'chase', false], ['inspect', 'orbit', true],
    ] as const) {
      const { controller, store, flight, scene } = harness();
      controller.dispatch({ type: 'SET_MODE', mode });
      expect(store.getState().cameraMode).toBe(cameraMode);
      expect(flight.calls).toEqual([{ method: 'setMode', args: [mode] }, { method: 'setPaused', args: [pause] }]);
      expect(scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }, { method: 'setCameraMode', args: [cameraMode] }]);
    }
    const reduced = harness({ motionPreference: 'reduce' });
    reduced.controller.dispatch({ type: 'SET_MODE', mode: 'attract' });
    expect(reduced.store.getState().cameraMode).toBe('chase');
    expect(reduced.scene.calls).toContainEqual({ method: 'setCameraMode', args: ['chase'] });
  });

  it('maps pause, time scale, quality, camera, env, wind, sun, finish, wireframe and evidence', () => {
    const { controller, flight, scene } = harness();
    controller.dispatch({ type: 'SET_PAUSED', paused: true });
    controller.dispatch({ type: 'SET_TIME_SCALE', timeScale: 2 });
    expect(flight.calls).toEqual([{ method: 'setPaused', args: [true] }, { method: 'setTimeScale', args: [2] }]);
    clear(flight);
    const patch = { airflow: false };
    controller.dispatch({ type: 'SET_QUALITY', quality: 'low' });
    controller.dispatch({ type: 'SET_CAMERA_MODE', cameraMode: 'nose' });
    controller.dispatch({ type: 'SET_ENV_FLAGS', patch });
    controller.dispatch({ type: 'SET_EVIDENCE_LENS', mode: 'grade' });
    controller.dispatch({ type: 'SET_FINISH_VARIANT', variant: 'conformal-study' });
    controller.dispatch({ type: 'SET_WIREFRAME', enabled: true });
    expect(scene.calls).toEqual([
      { method: 'setQuality', args: ['low'] },
      { method: 'setCameraMode', args: ['nose'] },
      { method: 'setEnvironmentFlags', args: [patch] },
      { method: 'setEvidenceLens', args: ['grade'] },
      { method: 'setFinishVariant', args: ['conformal-study'] },
      { method: 'setWireframe', args: [true] },
    ]);
    controller.dispatch({ type: 'SET_WIND', patch: { turbulence: 0.8, prevailingEastMps: -5 } });
    controller.dispatch({ type: 'SET_SUN_ELEVATION', deg: 200 });
    expect(flight.calls).toEqual([{ method: 'setWindConfig', args: [{ turbulence: 0.8, prevailingEastMps: -5 }] }]);
    expect(scene.calls.at(-1)).toEqual({ method: 'setSunElevation', args: [75] });
  });

  it('maps SELECT_MANEUVER and MANEUVER_* side effects in order', () => {
    const fromAttract = harness();
    fromAttract.controller.dispatch({ type: 'SELECT_MANEUVER', id: 'M4' });
    expect(fromAttract.flight.calls).toEqual([{ method: 'setMode', args: ['maneuver'] }, { method: 'setPaused', args: [false] }]);
    expect(fromAttract.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }, { method: 'setCameraMode', args: ['chase'] }]);
    clear(fromAttract.flight); clear(fromAttract.scene);
    fromAttract.controller.dispatch({ type: 'SELECT_MANEUVER', id: 'M3' });
    expect(fromAttract.flight.calls).toEqual([]);
    expect(fromAttract.scene.calls).toEqual([]);
    fromAttract.controller.dispatch({ type: 'MANEUVER_START' });
    expect(fromAttract.flight.calls).toEqual([{ method: 'startManeuver', args: ['M3'] }]);
    expect(fromAttract.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }]);
    clear(fromAttract.flight); clear(fromAttract.scene);
    fromAttract.controller.dispatch({ type: 'MANEUVER_ABORT', recover: true });
    expect(fromAttract.flight.calls).toEqual([{ method: 'abortManeuver', args: [true] }]);
    expect(fromAttract.flight.calls).toHaveLength(1);
    clear(fromAttract.flight); clear(fromAttract.scene);
    fromAttract.controller.dispatch({ type: 'MANEUVER_RESET' });
    expect(fromAttract.flight.calls).toEqual([{ method: 'resetManeuver', args: ['M3'] }, { method: 'setPaused', args: [true] }]);

    const fromAttractStart = harness();
    fromAttractStart.controller.dispatch({ type: 'MANEUVER_START' });
    expect(fromAttractStart.flight.calls).toEqual([{ method: 'setMode', args: ['maneuver'] }, { method: 'startManeuver', args: ['M6'] }]);
    expect(fromAttractStart.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }]);
  });

  it('handles motion preference only on the false -> true effective transition (camera chase)', () => {
    const h = harness({ motionPreference: 'full' });
    h.controller.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(h.store.getState().reducedMotionEffective).toBe(true);
    expect(h.scene.calls).toEqual([{ method: 'setCameraMode', args: ['chase'] }]);
    clear(h.scene);
    h.controller.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(h.scene.calls).toEqual([]);
    const alreadyEffective = harness({ systemReducedMotion: true, motionPreference: 'system' });
    expect(alreadyEffective.store.getState().reducedMotionEffective).toBe(true);
    alreadyEffective.controller.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(alreadyEffective.scene.calls).toEqual([]);
  });

  it('focuses parts and applies merged inspection visuals only while in inspect mode', () => {
    const h = harness();
    h.controller.dispatch({ type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    expect(h.scene.calls).toEqual([]);
    h.controller.dispatch({ type: 'SET_MODE', mode: 'inspect' });
    clear(h.scene); clear(h.flight);
    h.controller.dispatch({ type: 'INSPECT_SELECT_PART', partId: 'tvc-nozzle-left' });
    expect(h.scene.calls).toEqual([{ method: 'focusPart', args: ['tvc-nozzle-left'] }]);
    clear(h.scene);

    // Null snapshot => do not fabricate a visual state.
    h.controller.dispatch({ type: 'INSPECT_SET_CANOPY', open01: 0.5 });
    expect(h.scene.calls).toEqual([]);
    const snapshot = makeFlightState();
    h.flight.getSimState = vi.fn(() => snapshot);
    h.controller.dispatch({ type: 'INSPECT_SET_GEAR', position01: 0.4 });
    expect(h.scene.calls).toHaveLength(1);
    expect(h.scene.calls[0].method).toBe('applyInspectionVisual');
    const visual = h.scene.calls[0].args[0] as FlightState['actuators'] & { canopyOpen01: number; gearPosition01: number };
    expect(visual.canopyOpen01).toBe(0.5);
    expect(visual.gearPosition01).toBe(0.4);
    clear(h.scene); clear(h.flight);
    h.controller.dispatch({ type: 'INSPECT_SET_SURFACE', id: 'elv-l-1', deg: 99 });
    h.controller.dispatch({ type: 'INSPECT_SET_TVC', pitchDeg: 4, yawDeg: -3 });
    expect(h.flight.getSimState).toHaveBeenCalledTimes(3);
    expect(h.scene.calls.filter((c) => c.method === 'applyInspectionVisual')).toHaveLength(2);
    clear(h.scene); clear(h.flight);
    h.controller.dispatch({ type: 'INSPECT_RESET_RIG' });
    expect(h.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }]);
    expect(h.flight.calls).toEqual([]);

    // Outside inspect none of these actions touch the ports.
    const outside = harness({ mode: 'attract' });
    outside.controller.dispatch({ type: 'INSPECT_SET_GEAR', position01: 0.5 });
    outside.controller.dispatch({ type: 'INSPECT_RESET_RIG' });
    outside.controller.dispatch({ type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    expect(outside.scene.calls).toEqual([]);
    expect(outside.flight.calls).toEqual([]);
  });

  it('neutralises manual stick only when opening a sheet from none in manual mode', () => {
    const h = harness({ mode: 'manual' });
    clear(h.flight);
    h.controller.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'help' });
    expect(h.flight.calls).toEqual([{ method: 'setManualInput', args: [{ pitch: 0, roll: 0, yaw: 0 }] }]);
    clear(h.flight);
    h.controller.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'sources' });
    expect(h.flight.calls).toEqual([]);
    h.controller.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
    h.controller.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'settings' });
    // none -> settings is a new opening and manual remains the active mode
    expect(h.flight.calls).toEqual([{ method: 'setManualInput', args: [{ pitch: 0, roll: 0, yaw: 0 }] }]);
    clear(h.flight);
    const other = harness({ mode: 'attract' });
    other.controller.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'help' });
    expect(other.flight.calls).toEqual([]);
  });

  it('passes manual assist patches straight to the flight port', () => {
    const h = harness();
    const patch = { attitudeAssist: false, autoCoordination: true };
    h.controller.dispatch({ type: 'SET_MANUAL_ASSIST', patch });
    expect(h.flight.calls).toEqual([{ method: 'setManualSettings', args: [patch] }]);
    expect(h.store.getState().manualSettings.attitudeAssist).toBe(false);
  });
});
