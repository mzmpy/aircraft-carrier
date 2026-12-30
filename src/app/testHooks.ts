import type { AdaptiveQualitySnapshot } from './qualityController';
import type {
  AircraftAnchorId, AircraftRenderStats, AirframePartId, AppAction, FlightExperience, FlightState,
  J36TestApi, ManeuverRunState, RenderPerfStats, ScreenProjection,
} from '../shared/contracts';

export interface PartHighlightState {
  active: boolean;
  partId: AirframePartId | null;
  meshCount: number;
  materialDisposed: boolean;
  helperActive: boolean;
}

export interface ExperienceDriver {
  getFlightState(): FlightState | null;
  getManeuverRun(): ManeuverRunState | null;
  setAutoLoop(enabled: boolean): void;
  stepSimulation(steps: number): FlightState | null;
  getRenderStats(): RenderPerfStats;
  getAirframeStats(): AircraftRenderStats | null;
  getHighlightState(): PartHighlightState;
  getAdaptiveSnapshot(): AdaptiveQualitySnapshot | null;
  projectAnchor(id: AircraftAnchorId): ScreenProjection | null;
  projectPart(id: AirframePartId): ScreenProjection | null;
  injectFrameDurations(durationsS: readonly number[]): void;
  triggerErrorForTest(): void;
}

export interface ExperienceWithDriver extends FlightExperience { __j36Driver?: ExperienceDriver; }

const ZERO_RENDER_STATS: RenderPerfStats = {
  quality: 'low', pixelRatio: 1, fpsRolling: 0, frameTimeMsP50: 0, frameTimeMsP95: 0,
  drawCalls: 0, triangles: 0, geometries: 0, textures: 0,
  renderOriginWorldM: { x: 0, y: 0, z: 0 }, droppedSimTimeS: 0,
  webglRenderer: 'unavailable', inCloudFactor: 0,
  visibleStageRectPx: { x: 0, y: 0, width: 0, height: 0 },
};

export function createTestApi(experience: FlightExperience): J36TestApi {
  const host = experience as ExperienceWithDriver;
  const driver = host.__j36Driver;
  return {
    ready: () => experience.start(),
    getAppState: () => experience.store.getState(),
    getFlightState: () => driver?.getFlightState() ?? null,
    getManeuverRun: () => driver?.getManeuverRun() ?? null,
    dispatch: (action: AppAction) => experience.controller.dispatch(action),
    setAutoLoop: (enabled: boolean) => driver?.setAutoLoop(enabled),
    stepSimulation: (steps: number) => driver?.stepSimulation(steps) ?? null,
    getRenderStats: () => driver?.getRenderStats() ?? ZERO_RENDER_STATS,
    getAirframeStats: () => driver?.getAirframeStats() ?? null,
    projectAnchor: (id: AircraftAnchorId) => driver?.projectAnchor(id) ?? null,
    projectPart: (id: AirframePartId) => driver?.projectPart(id) ?? null,
    injectFrameDurations: (durationsS: readonly number[]) => driver?.injectFrameDurations(durationsS),
    triggerErrorForTest: () => driver?.triggerErrorForTest(),
    resetStorage() {
      try {
        if (typeof localStorage === 'undefined') return;
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (key && key.startsWith('j36-flight-lab:')) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
      } catch { /* storage can be blocked by privacy settings */ }
    },
  };
}

declare global {
  interface Window { __J36_TEST__?: J36TestApi; }
}

/** Install only for DEV or ?test=1; remove explicitly with uninstallTestHooks. */
export function installTestHooks(experience: FlightExperience, enabled: boolean): () => void {
  if (!enabled || typeof window === 'undefined') return () => {};
  const api = createTestApi(experience);
  window.__J36_TEST__ = api;
  return () => { if (window.__J36_TEST__ === api) delete window.__J36_TEST__; };
}
