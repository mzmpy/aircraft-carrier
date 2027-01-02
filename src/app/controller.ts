import type {
  AppAction,
  AppController,
  AppStore,
  FlightRuntimePort,
  ScenePort,
} from '../shared/contracts';
import { aircraftVisualFromFlight, mergeInspectionVisual } from '../shared/interpolate';

const RUNTIME_ERROR_CODES = new Set(['context-lost', 'sim-nonfinite', 'unknown']);

function inspectionSnapshots(flight: FlightRuntimePort): boolean {
  return flight.available !== false;
}

/**
 * Apply one action to the pure store, then fan out the exact port side effects
 * required by contracts F.4. No side effect re-enters controller.dispatch.
 */
export function createAppController(store: AppStore, flight: FlightRuntimePort, scene: ScenePort): AppController {
  function applyInspectionSideEffect(state = store.getState()): void {
    if (state.mode !== 'inspect') return;
    const snap = flight.getSimState();
    if (snap === null) return;
    const base = aircraftVisualFromFlight(snap);
    scene.applyInspectionVisual(mergeInspectionVisual(base, state.inspection));
  }

  return {
    store,
    dispatch(action: AppAction): void {
      const before = store.getState();
      store.dispatch(action);
      const after = store.getState();
      void before;
      switch (action.type) {
        case 'BOOT_PROGRESS':
        case 'BOOT_READY':
        case 'RUNTIME_AVAILABILITY':
        case 'MANEUVER_RUN_UPDATED':
        case 'SYSTEM_REDUCED_MOTION':
        case 'CLEAR_ERROR':
        case 'SET_ADAPTIVE_QUALITY':
        case 'SET_HUD_VISIBLE':
        case 'SET_STRIP_THIRD_CHANNEL':
        case 'INSPECT_SET_HOTSPOTS':
        case 'SET_MOBILE_DETENT':
          return;
        case 'APP_ERROR':
          if (RUNTIME_ERROR_CODES.has(action.error.code)) flight.setPaused(true);
          return;
        case 'SET_MODE':
          flight.setMode(action.mode);
          if (action.mode === 'inspect') flight.setPaused(true);
          else flight.setPaused(false);
          scene.applyInspectionVisual(null);
          scene.setCameraMode(after.cameraMode);
          return;
        case 'SET_PAUSED':
          flight.setPaused(action.paused);
          return;
        case 'SET_TIME_SCALE':
          flight.setTimeScale(action.timeScale);
          return;
        case 'SELECT_MANEUVER':
          if (before.mode !== 'maneuver') {
            flight.setMode('maneuver');
            flight.setPaused(false);
            scene.applyInspectionVisual(null);
            scene.setCameraMode('chase');
          }
          return;
        case 'MANEUVER_START':
          if (before.mode !== 'maneuver') flight.setMode('maneuver');
          flight.startManeuver(after.selectedManeuverId);
          scene.applyInspectionVisual(null);
          return;
        case 'MANEUVER_ABORT':
          flight.abortManeuver(action.recover);
          return;
        case 'MANEUVER_RESET':
          flight.resetManeuver(after.selectedManeuverId);
          flight.setPaused(true);
          return;
        case 'SET_QUALITY':
          scene.setQuality(action.quality);
          return;
        case 'SET_CAMERA_MODE':
          scene.setCameraMode(action.cameraMode);
          return;
        case 'SET_ENV_FLAGS':
          scene.setEnvironmentFlags(action.patch);
          return;
        case 'SET_WIND':
          flight.setWindConfig(action.patch);
          return;
        case 'SET_WEATHER':
          // Weather presets also carry a typical wind / turbulence envelope for the sim.
          if (after.weather !== before.weather) flight.setWindConfig(after.wind);
          return;
        case 'SET_SUN_ELEVATION':
          scene.setSunElevation(after.sunElevationDeg);
          return;
        case 'SET_MOTION_PREFERENCE':
          if (!before.reducedMotionEffective && after.reducedMotionEffective) scene.setCameraMode('chase');
          return;
        case 'SET_EVIDENCE_LENS':
          scene.setEvidenceLens(action.mode);
          return;
        case 'SET_FINISH_VARIANT':
          scene.setFinishVariant(action.variant);
          return;
        case 'SET_WIREFRAME':
          scene.setWireframe(action.enabled);
          return;
        case 'INSPECT_SELECT_PART':
          if (after.mode === 'inspect') scene.focusPart(action.partId);
          return;
        case 'INSPECT_SET_GEAR':
        case 'INSPECT_SET_CANOPY':
        case 'INSPECT_SET_SURFACE':
        case 'INSPECT_SET_TVC':
          applyInspectionSideEffect(after);
          return;
        case 'INSPECT_RESET_RIG':
          if (after.mode === 'inspect') scene.applyInspectionVisual(null);
          return;
        case 'SET_ACTIVE_SHEET':
          if (before.activeSheet === 'none' && action.sheet !== 'none' && after.mode === 'manual') {
            flight.setManualInput({ pitch: 0, roll: 0, yaw: 0 });
          }
          return;
        case 'SET_MANUAL_ASSIST':
          flight.setManualSettings(action.patch);
          return;
        default: {
          const exhaustive: never = action;
          return exhaustive;
        }
      }
    },
  };
}
