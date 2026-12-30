import type {
  AircraftVisualState,
  AirframePartId,
  CameraMode,
  EnvironmentFlags,
  EvidenceOverlayMode,
  FinishVariant,
  FlightRuntimePort,
  FlightState,
  ManeuverId,
  ManeuverRunState,
  QualityTier,
  ScenePort,
  TimeScale,
  WindConfig,
} from '../shared/contracts';

export type { FlightRuntimePort, ScenePort } from '../shared/contracts';

export interface StubPortCall {
  method: string;
  args: unknown[];
}

export interface StubPortRecorder {
  /** Mutating calls in order. Getters are intentionally not recorded. */
  readonly calls: StubPortCall[];
  clearCalls(): void;
}

export type StubFlightRuntimePort = FlightRuntimePort & StubPortRecorder;
export type StubScenePort = ScenePort & StubPortRecorder;

/** In-memory preview flight port: unavailable, never fabricates a FlightState. */
export function createStubFlightRuntimePort(): StubFlightRuntimePort {
  const calls: StubPortCall[] = [];
  const record = (method: string, ...args: unknown[]): void => { calls.push({ method, args }); };
  return {
    available: false,
    calls,
    clearCalls() { calls.length = 0; },
    getSimState(): FlightState | null { return null; },
    getManeuverRun(): ManeuverRunState | null { return null; },
    setMode(mode) { record('setMode', mode); },
    setPaused(paused: boolean) { record('setPaused', paused); },
    setTimeScale(scale: TimeScale) { record('setTimeScale', scale); },
    setManualInput(patch) { record('setManualInput', patch); },
    setManualSettings(patch) { record('setManualSettings', patch); },
    setWindConfig(patch: Partial<WindConfig>) { record('setWindConfig', patch); },
    startManeuver(id: ManeuverId) { record('startManeuver', id); },
    resetManeuver(id: ManeuverId) { record('resetManeuver', id); },
    abortManeuver(recover: boolean) { record('abortManeuver', recover); },
    resetFlight() { record('resetFlight'); },
    cancelRecovery() { record('cancelRecovery'); },
  };
}

/** In-memory preview scene port: every method is safe and records its arguments. */
export function createStubScenePort(): StubScenePort {
  const calls: StubPortCall[] = [];
  const record = (method: string, ...args: unknown[]): void => { calls.push({ method, args }); };
  return {
    available: false,
    calls,
    clearCalls() { calls.length = 0; },
    setCameraMode(mode: CameraMode) { record('setCameraMode', mode); },
    resetCamera() { record('resetCamera'); },
    skipIntro() { record('skipIntro'); },
    nudgeCamera(deltaAzimuthDeg: number, deltaElevationDeg: number, zoomScale: number) {
      record('nudgeCamera', deltaAzimuthDeg, deltaElevationDeg, zoomScale);
    },
    setEnvironmentFlags(patch: Partial<EnvironmentFlags>) { record('setEnvironmentFlags', patch); },
    setSunElevation(deg: number) { record('setSunElevation', deg); },
    setQuality(tier: QualityTier) { record('setQuality', tier); },
    setEvidenceLens(mode: EvidenceOverlayMode) { record('setEvidenceLens', mode); },
    setFinishVariant(variant: FinishVariant) { record('setFinishVariant', variant); },
    setWireframe(enabled: boolean) { record('setWireframe', enabled); },
    applyInspectionVisual(visual: AircraftVisualState | null) { record('applyInspectionVisual', visual); },
    focusPart(partId: AirframePartId | null) { record('focusPart', partId); },
    pickPartAtClientPoint(clientX: number, clientY: number): AirframePartId | null {
      record('pickPartAtClientPoint', clientX, clientY);
      return null;
    },
  };
}
