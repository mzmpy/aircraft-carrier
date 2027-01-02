import type {
  AppAction,
  AppState,
  AppStore,
  BootPhase,
  CameraMode,
  EnvironmentFlags,
  InspectionState,
  LoadingState,
  ManualFlightSettings,
  WindConfig,
} from '../shared/contracts';
import {
  DEFAULT_MANUAL_FLIGHT_SETTINGS,
  DEFAULT_WIND_CONFIG,
  SURFACE_DEFLECTION_LIMITS_DEG,
  SURFACE_IDS,
} from '../shared/contracts';
import {
  DEFAULT_WEATHER_ID,
  isWeatherId,
  weatherPreset,
} from '../shared/weather';

const LOADING_RANK: Readonly<Record<BootPhase, number>> = {
  boot: 0,
  'building-airframe': 1,
  'building-world': 2,
  'compiling-shaders': 3,
  'warming-up': 4,
  ready: 5,
  error: 6,
};
const TIME_SCALES = [0.25, 0.5, 1, 2] as const;
const CAMERA_MODES = ['cinematic', 'chase', 'flyby', 'orbit', 'nose'] as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isCameraMode(value: unknown): value is CameraMode {
  return typeof value === 'string' && (CAMERA_MODES as readonly string[]).includes(value);
}

function normalizeTimeScale(value: number): AppState['timeScale'] {
  if ((TIME_SCALES as readonly number[]).includes(value)) return value as AppState['timeScale'];
  if (!Number.isFinite(value)) return 1;
  let nearest: AppState['timeScale'] = 1;
  let best = Infinity;
  for (const candidate of TIME_SCALES) {
    const distance = Math.abs(candidate - value);
    if (distance < best) { best = distance; nearest = candidate; }
  }
  return nearest;
}

export function reducedMotionEffectiveFor(motionPreference: AppState['motionPreference'], systemReducedMotion: boolean): boolean {
  return motionPreference === 'reduce' || (motionPreference === 'system' && systemReducedMotion);
}

/** Pure, deterministic default state (contracts F.2). Creates fresh nested objects. */
export function createInitialAppState(overrides?: Partial<AppState>): AppState {
  const base: AppState = {
    boot: { phase: 'boot', progress01: 0, labelZh: '初始化试验记录台', detailZh: null },
    error: null,
    runtimeAvailable: false,
    mode: 'attract',
    paused: false,
    timeScale: 1,
    selectedManeuverId: 'M6',
    lastManeuver: { id: null, status: 'idle', phaseId: null, progress01: 0 },
    quality: 'high',
    adaptiveQuality: true,
    cameraMode: 'cinematic',
    envFlags: { airflow: true, clouds: true, cloudShadows: true },
    wind: { ...DEFAULT_WIND_CONFIG },
    weather: DEFAULT_WEATHER_ID,
    sunElevationDeg: 26,
    motionPreference: 'system',
    systemReducedMotion: false,
    reducedMotionEffective: false,
    hudVisible: true,
    stripThirdChannel: 'mach',
    evidenceLens: 'off',
    finishVariant: 'p2-baseline',
    wireframe: false,
    inspection: {
      selectedPartId: null,
      hotspotsVisible: true,
      gearOverride01: null,
      canopyOpen01: 0,
      surfaceOverridesDeg: {},
      tvcPitchOverrideDeg: null,
      tvcYawOverrideDeg: null,
    },
    activeSheet: 'none',
    mobileDetent: 1,
    manualSettings: { ...DEFAULT_MANUAL_FLIGHT_SETTINGS },
  };
  const merged: AppState = { ...base, ...overrides };
  const effective = reducedMotionEffectiveFor(merged.motionPreference, merged.systemReducedMotion);
  let cameraMode = merged.cameraMode;
  if (effective && cameraMode === 'cinematic') cameraMode = 'chase';
  return { ...merged, reducedMotionEffective: effective, cameraMode };
}

function resetRigKeepingSelection(inspection: InspectionState): InspectionState {
  return {
    ...inspection,
    gearOverride01: null,
    canopyOpen01: 0,
    surfaceOverridesDeg: {},
    tvcPitchOverrideDeg: null,
    tvcYawOverrideDeg: null,
  };
}

function modeSwitchCamera(mode: AppState['mode'], reducedMotionEffective: boolean): CameraMode {
  if (mode === 'attract') return reducedMotionEffective ? 'chase' : 'cinematic';
  if (mode === 'inspect') return 'orbit';
  return 'chase';
}

/** Pure AppState reducer. Unknown actions and true no-ops return the original reference. */
export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'BOOT_PROGRESS': {
      const nextRank = LOADING_RANK[action.loading.phase];
      const currentRank = LOADING_RANK[state.boot.phase];
      const isRestart = action.loading.phase === 'boot';
      const allowed = isRestart || nextRank >= currentRank;
      if (!allowed) return state;
      const clamped = clamp01(action.loading.progress01);
      const progress01 = isRestart ? clamped : Math.max(state.boot.progress01, clamped);
      const boot: LoadingState = { ...action.loading, progress01 };
      if (progress01 === state.boot.progress01 && boot.phase === state.boot.phase && boot.labelZh === state.boot.labelZh && boot.detailZh === state.boot.detailZh) return state;
      return { ...state, boot, error: isRestart ? null : state.error };
    }
    case 'BOOT_READY': {
      if (state.boot.phase === 'ready' && state.boot.progress01 === 1 && state.boot.labelZh === '就绪' && state.boot.detailZh === null && state.error === null) return state;
      return {
        ...state,
        boot: { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null },
        error: null,
      };
    }
    case 'RUNTIME_AVAILABILITY': {
      if (state.runtimeAvailable === action.available) return state;
      return { ...state, runtimeAvailable: action.available };
    }
    case 'APP_ERROR': {
      const shouldMarkBootError = state.boot.phase !== 'ready';
      return {
        ...state,
        error: { ...action.error },
        paused: true,
        boot: shouldMarkBootError
          ? { ...state.boot, phase: 'error', labelZh: action.error.titleZh, detailZh: action.error.diagnosticDetail ?? null }
          : state.boot,
      };
    }
    case 'CLEAR_ERROR': {
      if (state.error === null) return state;
      return { ...state, error: null };
    }
    case 'SET_MODE': {
      const mode = action.mode;
      const leavingInspect = state.mode === 'inspect' && mode !== 'inspect';
      const inspection = leavingInspect ? resetRigKeepingSelection(state.inspection) : state.inspection;
      const cameraMode = modeSwitchCamera(mode, state.reducedMotionEffective);
      const paused = mode === 'inspect';
      if (state.mode === mode && state.cameraMode === cameraMode && state.paused === paused && inspection === state.inspection) return state;
      return { ...state, mode, cameraMode, paused, inspection };
    }
    case 'SET_PAUSED': {
      const active = state.lastManeuver.status === 'running' || state.lastManeuver.status === 'paused';
      const nextStatus = active ? (action.paused ? 'paused' : 'running') : state.lastManeuver.status;
      if (state.paused === action.paused && state.lastManeuver.status === nextStatus) return state;
      return {
        ...state,
        paused: action.paused,
        lastManeuver: active && state.lastManeuver.status !== nextStatus ? { ...state.lastManeuver, status: nextStatus } : state.lastManeuver,
      };
    }
    case 'SET_TIME_SCALE': {
      const timeScale = normalizeTimeScale(action.timeScale);
      if (state.timeScale === timeScale) return state;
      return { ...state, timeScale };
    }
    case 'SELECT_MANEUVER': {
      if (state.selectedManeuverId === action.id && state.mode === 'maneuver') return state;
      if (state.mode === 'maneuver') return { ...state, selectedManeuverId: action.id };
      const leavingInspect = state.mode === 'inspect';
      return {
        ...state,
        selectedManeuverId: action.id,
        mode: 'maneuver',
        paused: false,
        cameraMode: 'chase',
        inspection: leavingInspect ? resetRigKeepingSelection(state.inspection) : state.inspection,
      };
    }
    case 'MANEUVER_START': {
      const error = state.error?.code === 'sim-nonfinite' ? null : state.error;
      return {
        ...state,
        paused: false,
        error,
        lastManeuver: { id: state.selectedManeuverId, status: 'running', phaseId: null, progress01: 0 },
      };
    }
    case 'MANEUVER_ABORT': {
      return {
        ...state,
        mode: 'manual',
        paused: false,
        lastManeuver: { ...state.lastManeuver, status: 'aborted' },
      };
    }
    case 'MANEUVER_RESET': {
      const same = state.lastManeuver.id === state.selectedManeuverId && state.lastManeuver.status === 'idle' && state.lastManeuver.phaseId === null && state.lastManeuver.progress01 === 0;
      if (same && state.paused) return state;
      return {
        ...state,
        paused: true,
        lastManeuver: { id: state.selectedManeuverId, status: 'idle', phaseId: null, progress01: 0 },
      };
    }
    case 'MANEUVER_RUN_UPDATED': {
      const progress01 = clamp01(action.progress01);
      const nextPaused = action.paused !== undefined && state.mode !== 'inspect' ? action.paused : state.paused;
      const lastManeuver = {
        ...state.lastManeuver,
        id: action.id,
        status: action.status,
        phaseId: action.phaseId,
        progress01,
      };
      if (
        nextPaused === state.paused &&
        state.lastManeuver.id === lastManeuver.id &&
        state.lastManeuver.status === lastManeuver.status &&
        state.lastManeuver.phaseId === lastManeuver.phaseId &&
        state.lastManeuver.progress01 === progress01
      ) return state;
      return { ...state, paused: nextPaused, lastManeuver };
    }
    case 'SET_QUALITY': {
      if (!['high', 'medium', 'low'].includes(action.quality)) return state;
      if (state.quality === action.quality && state.adaptiveQuality === false) return state;
      return { ...state, quality: action.quality, adaptiveQuality: false };
    }
    case 'SET_ADAPTIVE_QUALITY': {
      if (state.adaptiveQuality === action.enabled) return state;
      return { ...state, adaptiveQuality: action.enabled };
    }
    case 'SET_CAMERA_MODE': {
      if (!isCameraMode(action.cameraMode)) return state;
      if (state.cameraMode === action.cameraMode) return state;
      return { ...state, cameraMode: action.cameraMode };
    }
    case 'SET_ENV_FLAGS': {
      const patch = action.patch;
      const next: EnvironmentFlags = { ...state.envFlags };
      let changed = false;
      for (const key of Object.keys(patch) as (keyof EnvironmentFlags)[]) {
        const value = patch[key];
        if (typeof value === 'boolean' && next[key] !== value) { next[key] = value; changed = true; }
      }
      return changed ? { ...state, envFlags: next } : state;
    }
    case 'SET_WIND': {
      const patch = action.patch;
      const next: WindConfig = { ...state.wind };
      let changed = false;
      for (const key of Object.keys(patch) as (keyof WindConfig)[]) {
        if (key === 'turbulence' && typeof patch.turbulence === 'number') {
          const value = clamp01(patch.turbulence);
          if (next.turbulence !== value) { next.turbulence = value; changed = true; }
        } else if (key in next) {
          const value = patch[key];
          if (value !== undefined && (next as unknown as Record<string, unknown>)[key] !== value) {
            (next as unknown as Record<string, unknown>)[key] = value; changed = true;
          }
        }
      }
      return changed ? { ...state, wind: next } : state;
    }
    case 'SET_WEATHER': {
      if (!isWeatherId(action.weather) || state.weather === action.weather) return state;
      const preset = weatherPreset(action.weather);
      const wind: WindConfig = {
        ...state.wind,
        prevailingEastMps: preset.wind.eastMps,
        prevailingNorthMps: preset.wind.northMps,
        turbulence: clamp01(preset.wind.turbulence),
      };
      return { ...state, weather: action.weather, wind };
    }
    case 'SET_SUN_ELEVATION': {
      const deg = clamp(Number.isFinite(action.deg) ? action.deg : state.sunElevationDeg, -4, 75);
      if (deg === state.sunElevationDeg) return state;
      return { ...state, sunElevationDeg: deg };
    }
    case 'SET_MOTION_PREFERENCE': {
      if (state.motionPreference === action.preference) return state;
      const effective = reducedMotionEffectiveFor(action.preference, state.systemReducedMotion);
      const cameraMode = effective && state.cameraMode === 'cinematic' ? 'chase' : state.cameraMode;
      return { ...state, motionPreference: action.preference, reducedMotionEffective: effective, cameraMode };
    }
    case 'SYSTEM_REDUCED_MOTION': {
      const effective = reducedMotionEffectiveFor(state.motionPreference, action.matches);
      const cameraMode = effective && state.cameraMode === 'cinematic' ? 'chase' : state.cameraMode;
      if (state.systemReducedMotion === action.matches && state.reducedMotionEffective === effective && state.cameraMode === cameraMode) return state;
      return { ...state, systemReducedMotion: action.matches, reducedMotionEffective: effective, cameraMode };
    }
    case 'SET_HUD_VISIBLE': {
      if (state.hudVisible === action.visible) return state;
      return { ...state, hudVisible: action.visible };
    }
    case 'SET_STRIP_THIRD_CHANNEL': {
      if (state.stripThirdChannel === action.channel) return state;
      return { ...state, stripThirdChannel: action.channel };
    }
    case 'SET_EVIDENCE_LENS': {
      if (state.evidenceLens === action.mode) return state;
      return { ...state, evidenceLens: action.mode };
    }
    case 'SET_FINISH_VARIANT': {
      if (state.finishVariant === action.variant) return state;
      return { ...state, finishVariant: action.variant };
    }
    case 'SET_WIREFRAME': {
      if (state.wireframe === action.enabled) return state;
      return { ...state, wireframe: action.enabled };
    }
    case 'INSPECT_SELECT_PART': {
      if (state.inspection.selectedPartId === action.partId) return state;
      return { ...state, inspection: { ...state.inspection, selectedPartId: action.partId } };
    }
    case 'INSPECT_SET_HOTSPOTS': {
      if (state.inspection.hotspotsVisible === action.visible) return state;
      return { ...state, inspection: { ...state.inspection, hotspotsVisible: action.visible } };
    }
    case 'INSPECT_SET_GEAR': {
      const gearOverride01 = action.position01 === null ? null : clamp01(action.position01);
      if (state.inspection.gearOverride01 === gearOverride01) return state;
      return { ...state, inspection: { ...state.inspection, gearOverride01 } };
    }
    case 'INSPECT_SET_CANOPY': {
      const canopyOpen01 = clamp01(action.open01);
      if (state.inspection.canopyOpen01 === canopyOpen01) return state;
      return { ...state, inspection: { ...state.inspection, canopyOpen01 } };
    }
    case 'INSPECT_SET_SURFACE': {
      const overrides = state.inspection.surfaceOverridesDeg;
      let nextOverrides = overrides;
      if (action.deg === null) {
        if (!(action.id in overrides)) return state;
        nextOverrides = { ...overrides };
        delete nextOverrides[action.id];
      } else {
        const limit = SURFACE_DEFLECTION_LIMITS_DEG[action.id];
        const deg = clamp(action.deg, limit.min, limit.max);
        if (overrides[action.id] === deg) return state;
        nextOverrides = { ...overrides, [action.id]: deg };
      }
      return { ...state, inspection: { ...state.inspection, surfaceOverridesDeg: nextOverrides } };
    }
    case 'INSPECT_SET_TVC': {
      const current = state.inspection;
      let tvcPitchOverrideDeg = current.tvcPitchOverrideDeg;
      let tvcYawOverrideDeg = current.tvcYawOverrideDeg;
      if (action.pitchDeg !== undefined) tvcPitchOverrideDeg = action.pitchDeg === null ? null : clamp(action.pitchDeg, -15, 15);
      if (action.yawDeg !== undefined) tvcYawOverrideDeg = action.yawDeg === null ? null : clamp(action.yawDeg, -10, 10);
      if (tvcPitchOverrideDeg === current.tvcPitchOverrideDeg && tvcYawOverrideDeg === current.tvcYawOverrideDeg) return state;
      return { ...state, inspection: { ...current, tvcPitchOverrideDeg, tvcYawOverrideDeg } };
    }
    case 'INSPECT_RESET_RIG': {
      const cur = state.inspection;
      const clean = cur.gearOverride01 === null && cur.canopyOpen01 === 0 && Object.keys(cur.surfaceOverridesDeg).length === 0 && cur.tvcPitchOverrideDeg === null && cur.tvcYawOverrideDeg === null;
      if (clean) return state;
      return { ...state, inspection: resetRigKeepingSelection(cur) };
    }
    case 'SET_ACTIVE_SHEET': {
      if (state.activeSheet === action.sheet) return state;
      return { ...state, activeSheet: action.sheet };
    }
    case 'SET_MOBILE_DETENT': {
      if (action.detent !== 0 && action.detent !== 1 && action.detent !== 2) return state;
      if (state.mobileDetent === action.detent) return state;
      return { ...state, mobileDetent: action.detent };
    }
    case 'SET_MANUAL_ASSIST': {
      const patch = action.patch;
      const next: ManualFlightSettings = { ...state.manualSettings };
      let changed = false;
      for (const key of Object.keys(patch) as (keyof ManualFlightSettings)[]) {
        const value = patch[key];
        if (value === undefined) continue;
        if (key === 'maxBankDeg' && typeof value === 'number') {
          const bank = clamp(Number.isFinite(value) ? value : state.manualSettings.maxBankDeg, 0, 90);
          if (next.maxBankDeg !== bank) { next.maxBankDeg = bank; changed = true; }
        } else if ((next as unknown as Record<string, unknown>)[key] !== value) {
          (next as unknown as Record<string, unknown>)[key] = value; changed = true;
        }
      }
      return changed ? { ...state, manualSettings: next } : state;
    }
    default:
      return state;
  }
}

/** Tiny synchronous external store; listeners run in registration order. */
export function createAppStore(initial?: Partial<AppState>): AppStore {
  let state = createInitialAppState(initial);
  const listeners = new Set<(next: AppState) => void>();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispatch(action) {
      const next = appReducer(state, action);
      if (next === state) return;
      state = next;
      for (const listener of [...listeners]) listener(state);
    },
  };
}

// A tiny compile-time reminder that every surface id is represented in the limits record.
void SURFACE_IDS;
