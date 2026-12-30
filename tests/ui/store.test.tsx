import { describe, expect, it, vi } from 'vitest';
import type { AppAction, AppState } from '../../src/shared/contracts';
import { createInitialAppState, appReducer, createAppStore } from '../../src/app/store';

const ready = { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null } as const;
const initial = (): AppState => createInitialAppState({ boot: { ...ready }, mode: 'maneuver' });

function reduce(state: AppState, action: AppAction): AppState {
  return appReducer(state, action);
}

describe('AppState defaults and purity (contracts F.2)', () => {
  it('matches the frozen default values and gives fresh nested objects', () => {
    const s = createInitialAppState();
    expect(s.boot).toEqual({ phase: 'boot', progress01: 0, labelZh: '初始化试验记录台', detailZh: null });
    expect(s.error).toBeNull();
    expect(s.runtimeAvailable).toBe(false);
    expect(s.mode).toBe('attract');
    expect(s.paused).toBe(false);
    expect(s.timeScale).toBe(1);
    expect(s.selectedManeuverId).toBe('M6');
    expect(s.lastManeuver).toEqual({ id: null, status: 'idle', phaseId: null, progress01: 0 });
    expect(s.quality).toBe('high');
    expect(s.adaptiveQuality).toBe(true);
    expect(s.cameraMode).toBe('cinematic');
    expect(s.envFlags).toEqual({ airflow: true, clouds: true, cloudShadows: true });
    expect(s.wind).toEqual({ enabled: true, prevailingEastMps: 10, prevailingNorthMps: 6, turbulence: 0.15, altitudeGainPer10km: 0.35, seed: 20251028 });
    expect(s.sunElevationDeg).toBe(26);
    expect(s.motionPreference).toBe('system');
    expect(s.systemReducedMotion).toBe(false);
    expect(s.reducedMotionEffective).toBe(false);
    expect(s.hudVisible).toBe(true);
    expect(s.evidenceLens).toBe('off');
    expect(s.finishVariant).toBe('p2-baseline');
    expect(s.wireframe).toBe(false);
    expect(s.inspection).toEqual({ selectedPartId: null, hotspotsVisible: true, gearOverride01: null, canopyOpen01: 0, surfaceOverridesDeg: {}, tvcPitchOverrideDeg: null, tvcYawOverrideDeg: null });
    expect(s.activeSheet).toBe('none');
    expect(s.mobileDetent).toBe(1);
    expect(s.manualSettings).toEqual({ attitudeAssist: true, autoCoordination: true, envelopeProtection: true, maxBankDeg: 65 });
    s.envFlags.airflow = false;
    s.inspection.surfaceOverridesDeg['ctr-1'] = 4;
    s.manualSettings.attitudeAssist = false;
    const fresh = createInitialAppState();
    expect(fresh.envFlags.airflow).toBe(true);
    expect(fresh.inspection.surfaceOverridesDeg).toEqual({});
    expect(fresh.manualSettings.attitudeAssist).toBe(true);
  });

  it('derives reducedMotionEffective and switches a cinematic default to chase', () => {
    const reduced = createInitialAppState({ motionPreference: 'reduce' });
    expect(reduced.reducedMotionEffective).toBe(true);
    expect(reduced.cameraMode).toBe('chase');
    const system = createInitialAppState({ systemReducedMotion: true });
    expect(system.reducedMotionEffective).toBe(true);
    expect(system.cameraMode).toBe('chase');
    const explicit = createInitialAppState({ systemReducedMotion: true, cameraMode: 'orbit' });
    expect(explicit.cameraMode).toBe('orbit');
  });
});

describe('boot, error and runtime actions', () => {
  it('keeps boot progress monotonic, rejects backward phases and allows a boot restart', () => {
    let s = createInitialAppState();
    s = reduce(s, { type: 'BOOT_PROGRESS', loading: { phase: 'building-airframe', progress01: 0.4, labelZh: '构建 P2 程序化机体', detailZh: null } });
    expect(s.boot.phase).toBe('building-airframe');
    expect(s.boot.progress01).toBe(0.4);
    s = reduce(s, { type: 'BOOT_PROGRESS', loading: { phase: 'building-world', progress01: 0.3, labelZh: '生成大气、云层与地形', detailZh: null } });
    expect(s.boot.phase).toBe('building-world');
    expect(s.boot.progress01).toBe(0.4);
    const before = s;
    s = reduce(s, { type: 'BOOT_PROGRESS', loading: { phase: 'building-airframe', progress01: 0.9, labelZh: '旧阶段', detailZh: null } });
    expect(s).toBe(before);
    s = reduce(s, { type: 'MANEUVER_RUN_UPDATED', id: null, status: 'idle', phaseId: null, progress01: 0 });
    const failed = { code: 'webgl-unavailable', titleZh: '当前环境无法启用三维加速', messageZh: '无 WebGL2', recoverable: true, canRetryQuality: false, canResetFlight: false } as const;
    s = reduce(s, { type: 'APP_ERROR', error: failed });
    expect(s.boot.phase).toBe('error');
    expect(s.error?.code).toBe('webgl-unavailable');
    expect(s.paused).toBe(true);
    s = reduce(s, { type: 'BOOT_PROGRESS', loading: { phase: 'boot', progress01: 0.01, labelZh: '初始化试验记录台', detailZh: null } });
    expect(s.boot.phase).toBe('boot');
    expect(s.boot.progress01).toBe(0.01);
    expect(s.error).toBeNull();
    s = reduce(s, { type: 'BOOT_READY' });
    expect(s.boot).toEqual(ready);
    expect(s.error).toBeNull();
    expect(reduce(s, { type: 'BOOT_READY' })).toBe(s);
  });

  it('keeps ready phase on runtime errors but pauses; clear only clears', () => {
    let s = createInitialAppState({ boot: { ...ready } });
    const err = { code: 'sim-nonfinite', titleZh: '仿真数值保护已介入并暂停', messageZh: '非有限值', recoverable: true, canRetryQuality: false, canResetFlight: true } as const;
    s = reduce(s, { type: 'APP_ERROR', error: err });
    expect(s.boot.phase).toBe('ready');
    expect(s.paused).toBe(true);
    expect(s.error).toEqual(err);
    const cleared = reduce(s, { type: 'CLEAR_ERROR' });
    expect(cleared.error).toBeNull();
    expect(cleared.paused).toBe(true);
    expect(reduce(cleared, { type: 'CLEAR_ERROR' })).toBe(cleared);
  });

  it('handles runtime availability and unknown actions safely', () => {
    const s = createInitialAppState();
    const on = reduce(s, { type: 'RUNTIME_AVAILABILITY', available: true });
    expect(on.runtimeAvailable).toBe(true);
    expect(reduce(on, { type: 'RUNTIME_AVAILABILITY', available: true })).toBe(on);
    expect(reduce(s, { type: 'NOT_A_REAL_ACTION' } as unknown as AppAction)).toBe(s);
  });
});

describe('mode, pause and maneuver state', () => {
  it('applies the four-mode camera/paused table and clears inspect overrides on leaving', () => {
    let s = createInitialAppState({ boot: { ...ready } });
    expect(s.cameraMode).toBe('cinematic');
    s = reduce(s, { type: 'INSPECT_SET_GEAR', position01: 0.4 });
    s = reduce(s, { type: 'INSPECT_SET_CANOPY', open01: 0.7 });
    s = reduce(s, { type: 'INSPECT_SET_SURFACE', id: 'ctr-1', deg: 12 });
    s = reduce(s, { type: 'INSPECT_SET_TVC', pitchDeg: 4, yawDeg: -3 });
    s = reduce(s, { type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    s = reduce(s, { type: 'SET_MODE', mode: 'inspect' });
    expect(s.paused).toBe(true);
    expect(s.cameraMode).toBe('orbit');
    expect(s.inspection.selectedPartId).toBe('canopy');
    s = reduce(s, { type: 'SET_MODE', mode: 'attract' });
    expect(s.paused).toBe(false);
    expect(s.cameraMode).toBe('cinematic');
    expect(s.inspection.gearOverride01).toBeNull();
    expect(s.inspection.canopyOpen01).toBe(0);
    expect(s.inspection.surfaceOverridesDeg).toEqual({});
    expect(s.inspection.tvcPitchOverrideDeg).toBeNull();
    expect(s.inspection.selectedPartId).toBe('canopy');
    s = reduce(s, { type: 'SET_MODE', mode: 'manual' });
    expect(s.cameraMode).toBe('chase');
    expect(s.paused).toBe(false);
    s = reduce(s, { type: 'SET_MODE', mode: 'maneuver' });
    expect(s.cameraMode).toBe('chase');
  });

  it('selecting a maneuver switches mode but never auto-starts it', () => {
    let s = createInitialAppState({ boot: { ...ready } });
    const next = reduce(s, { type: 'SELECT_MANEUVER', id: 'M4' });
    expect(next.selectedManeuverId).toBe('M4');
    expect(next.mode).toBe('maneuver');
    expect(next.cameraMode).toBe('chase');
    expect(next.paused).toBe(false);
    expect(next.lastManeuver).toEqual({ id: null, status: 'idle', phaseId: null, progress01: 0 });
    const same = reduce(next, { type: 'SELECT_MANEUVER', id: 'M4' });
    expect(same).toBe(next);
    s = reduce(s, { type: 'SET_MODE', mode: 'attract' });
    expect(reduce(s, { type: 'SELECT_MANEUVER', id: 'M6' }).mode).toBe('maneuver');
  });

  it('starts, pauses, aborts and resets with exact status semantics', () => {
    let s = initial();
    s = reduce(s, { type: 'MANEUVER_START' });
    expect(s.paused).toBe(false);
    expect(s.lastManeuver).toEqual({ id: 'M6', status: 'running', phaseId: null, progress01: 0 });
    s = reduce(s, { type: 'SET_PAUSED', paused: true });
    expect(s.paused).toBe(true);
    expect(s.lastManeuver.status).toBe('paused');
    s = reduce(s, { type: 'SET_PAUSED', paused: false });
    expect(s.paused).toBe(false);
    expect(s.lastManeuver.status).toBe('running');
    s = reduce(s, { type: 'MANEUVER_RUN_UPDATED', id: 'M6', status: 'running', phaseId: 'stabilized-decel', progress01: 0.25, paused: true });
    expect(s.paused).toBe(true);
    expect(s.lastManeuver.phaseId).toBe('stabilized-decel');
    expect(s.lastManeuver.progress01).toBe(0.25);
    s = reduce(s, { type: 'MANEUVER_ABORT', recover: true });
    expect(s.mode).toBe('manual');
    expect(s.paused).toBe(false);
    expect(s.lastManeuver.status).toBe('aborted');
    s = reduce(s, { type: 'MANEUVER_RESET' });
    expect(s.paused).toBe(true);
    expect(s.lastManeuver).toEqual({ id: 'M6', status: 'idle', phaseId: null, progress01: 0 });
  });

  it('clears only sim-nonfinite errors on start and clamps run progress', () => {
    let s = initial();
    const err = { code: 'sim-nonfinite', titleZh: '保护', messageZh: 'x', recoverable: true, canRetryQuality: false, canResetFlight: true, diagnosticDetail: undefined };
    s = reduce(s, { type: 'APP_ERROR', error: err });
    s = reduce(s, { type: 'MANEUVER_START' });
    expect(s.error).toBeNull();
    s = reduce(s, { type: 'MANEUVER_RUN_UPDATED', id: 'M6', status: 'completed', phaseId: 'aimpoint-hold', progress01: 3 });
    expect(s.lastManeuver.progress01).toBe(1);
    expect(s.paused).toBe(false);
    const inspect = reduce(reduce(s, { type: 'SET_MODE', mode: 'inspect' }), { type: 'MANEUVER_RUN_UPDATED', id: 'M6', status: 'running', phaseId: 'x', progress01: 0.2, paused: true });
    expect(inspect.paused).toBe(true);
    const before = inspect;
    expect(reduce(before, { type: 'MANEUVER_RUN_UPDATED', id: 'M6', status: 'running', phaseId: 'x', progress01: 0.2, paused: false })).toBe(before);
  });
});

describe('simple settings and inspection actions', () => {
  it('clamps and normalizes time scale, sun, wind turbulence and sun/g default no-ops', () => {
    let s = createInitialAppState();
    expect(reduce(s, { type: 'SET_TIME_SCALE', timeScale: 0.5 }).timeScale).toBe(0.5);
    expect(reduce(s, { type: 'SET_TIME_SCALE', timeScale: 3 as never }).timeScale).toBe(2);
    expect(reduce(s, { type: 'SET_TIME_SCALE', timeScale: -1 as never }).timeScale).toBe(0.25);
    s = reduce(s, { type: 'SET_SUN_ELEVATION', deg: 99 });
    expect(s.sunElevationDeg).toBe(75);
    expect(reduce(s, { type: 'SET_SUN_ELEVATION', deg: -99 }).sunElevationDeg).toBe(-4);
    const same = reduce(s, { type: 'SET_SUN_ELEVATION', deg: 75 });
    expect(same).toBe(s);
    const w = reduce(s, { type: 'SET_WIND', patch: { turbulence: 4 } });
    expect(w.wind.turbulence).toBe(1);
    expect(w.wind.prevailingEastMps).toBe(10);
    expect(reduce(w, { type: 'SET_WIND', patch: {} })).toBe(w);
    expect(reduce(w, { type: 'SET_ENV_FLAGS', patch: { clouds: false } }).envFlags).toEqual({ airflow: true, clouds: false, cloudShadows: true });
    expect(reduce(w, { type: 'SET_ENV_FLAGS', patch: { clouds: true } })).toBe(w);
  });

  it('sets manual quality off, switches camera and simple display fields', () => {
    let s = createInitialAppState();
    s = reduce(s, { type: 'SET_QUALITY', quality: 'low' });
    expect(s.quality).toBe('low');
    expect(s.adaptiveQuality).toBe(false);
    expect(reduce(s, { type: 'SET_ADAPTIVE_QUALITY', enabled: true }).adaptiveQuality).toBe(true);
    expect(reduce(s, { type: 'SET_CAMERA_MODE', cameraMode: 'orbit' }).cameraMode).toBe('orbit');
    expect(reduce(s, { type: 'SET_HUD_VISIBLE', visible: false }).hudVisible).toBe(false);
    expect(reduce(s, { type: 'SET_EVIDENCE_LENS', mode: 'grade' }).evidenceLens).toBe('grade');
    expect(reduce(s, { type: 'SET_FINISH_VARIANT', variant: 'conformal-study' }).finishVariant).toBe('conformal-study');
    expect(reduce(s, { type: 'SET_WIREFRAME', enabled: true }).wireframe).toBe(true);
    expect(reduce(s, { type: 'SET_ACTIVE_SHEET', sheet: 'help' }).activeSheet).toBe('help');
    expect(reduce(s, { type: 'SET_MOBILE_DETENT', detent: 2 }).mobileDetent).toBe(2);
    expect(reduce(s, { type: 'SET_MOBILE_DETENT', detent: 9 as never })).toBe(s);
  });

  it('derives reduced motion and only auto-switches cinematic camera to chase', () => {
    let s = createInitialAppState();
    const reduced = reduce(s, { type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(reduced.reducedMotionEffective).toBe(true);
    expect(reduced.cameraMode).toBe('chase');
    expect(reduce(reduced, { type: 'SET_MOTION_PREFERENCE', preference: 'reduce' })).toBe(reduced);
    const sys = reduce(s, { type: 'SYSTEM_REDUCED_MOTION', matches: true });
    expect(sys.systemReducedMotion).toBe(true);
    expect(sys.reducedMotionEffective).toBe(true);
    expect(sys.cameraMode).toBe('chase');
    const orbit = reduce(reduce(s, { type: 'SET_CAMERA_MODE', cameraMode: 'orbit' }), { type: 'SYSTEM_REDUCED_MOTION', matches: true });
    expect(orbit.cameraMode).toBe('orbit');
    expect(reduce(s, { type: 'SYSTEM_REDUCED_MOTION', matches: false })).toBe(s);
  });

  it('covers inspection fields, clamping, clearing and reset', () => {
    let s = initial();
    s = reduce(s, { type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    expect(s.inspection.selectedPartId).toBe('canopy');
    s = reduce(s, { type: 'INSPECT_SET_HOTSPOTS', visible: false });
    expect(s.inspection.hotspotsVisible).toBe(false);
    expect(reduce(s, { type: 'INSPECT_SET_GEAR', position01: 4 }).inspection.gearOverride01).toBe(1);
    expect(reduce(s, { type: 'INSPECT_SET_GEAR', position01: -2 }).inspection.gearOverride01).toBe(0);
    expect(reduce(s, { type: 'INSPECT_SET_GEAR', position01: null }).inspection.gearOverride01).toBeNull();
    expect(reduce(s, { type: 'INSPECT_SET_CANOPY', open01: 0.25 }).inspection.canopyOpen01).toBe(0.25);
    expect(reduce(s, { type: 'INSPECT_SET_CANOPY', open01: 2 }).inspection.canopyOpen01).toBe(1);
    expect(reduce(s, { type: 'INSPECT_SET_SURFACE', id: 'elv-l-1', deg: 99 }).inspection.surfaceOverridesDeg['elv-l-1']).toBe(25);
    expect(reduce(s, { type: 'INSPECT_SET_SURFACE', id: 'sbr-l-up', deg: -10 }).inspection.surfaceOverridesDeg['sbr-l-up']).toBe(0);
    s = reduce(s, { type: 'INSPECT_SET_TVC', pitchDeg: 99, yawDeg: -99 });
    expect(s.inspection.tvcPitchOverrideDeg).toBe(15);
    expect(s.inspection.tvcYawOverrideDeg).toBe(-10);
    s = reduce(s, { type: 'INSPECT_SET_TVC', pitchDeg: null });
    expect(s.inspection.tvcPitchOverrideDeg).toBeNull();
    expect(s.inspection.tvcYawOverrideDeg).toBe(-10);
    expect(reduce(s, { type: 'INSPECT_SET_TVC' })).toBe(s);
    const zeroed = reduce(s, { type: 'INSPECT_SET_SURFACE', id: 'elv-l-1', deg: null });
    expect(zeroed.inspection.surfaceOverridesDeg['elv-l-1']).toBeUndefined();
    const reset = reduce(s, { type: 'INSPECT_RESET_RIG' });
    expect(reset.inspection.selectedPartId).toBe('canopy');
    expect(reset.inspection.hotspotsVisible).toBe(false);
    expect(reset.inspection.gearOverride01).toBeNull();
    expect(reset.inspection.canopyOpen01).toBe(0);
    expect(reset.inspection.surfaceOverridesDeg).toEqual({});
    expect(reset.inspection.tvcPitchOverrideDeg).toBeNull();
    expect(reset.inspection.tvcYawOverrideDeg).toBeNull();
    expect(reduce(reset, { type: 'INSPECT_RESET_RIG' })).toBe(reset);
  });

  it('merges manual assist patches without mutating the previous object', () => {
    const s = createInitialAppState();
    const n = reduce(s, { type: 'SET_MANUAL_ASSIST', patch: { attitudeAssist: false, maxBankDeg: 50 } });
    expect(n.manualSettings).toEqual({ attitudeAssist: false, autoCoordination: true, envelopeProtection: true, maxBankDeg: 50 });
    expect(s.manualSettings.attitudeAssist).toBe(true);
    expect(reduce(n, { type: 'SET_MANUAL_ASSIST', patch: { attitudeAssist: false } })).toBe(n);
  });
});

describe('AppStore subscriptions', () => {
  it('notifies in order only when the reference changes and supports unsubscribe', () => {
    const store = createAppStore({ boot: { ...ready } });
    const calls: string[] = [];
    const off1 = store.subscribe((state) => calls.push('a:' + state.mode));
    const off2 = store.subscribe(() => calls.push('b'));
    store.dispatch({ type: 'SET_HUD_VISIBLE', visible: false });
    expect(calls).toEqual(['a:attract', 'b']);
    calls.length = 0;
    store.dispatch({ type: 'SET_HUD_VISIBLE', visible: false });
    expect(calls).toEqual([]);
    off1();
    store.dispatch({ type: 'SET_MODE', mode: 'manual' });
    expect(calls).toEqual(['b']);
    off2();
    off2();
    store.dispatch({ type: 'SET_MODE', mode: 'attract' });
    expect(calls).toEqual(['b']);
    expect(store.getState().mode).toBe('attract');
  });
});
