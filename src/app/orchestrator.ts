import * as THREE from 'three';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createAircraft } from '../model';
import { createEnvironment } from '../environment';
import { createSimEngine } from '../sim';
import type {
  AircraftAnchorId, AircraftHandles, AircraftRenderStats, AirframePartId, AppController, AppErrorCode, AppErrorInfo,
  AppState, AppStore, CameraMode, ControlInput, EnvironmentHandle, FlightExperience, FlightLoop, FlightLoopOptions,
  FlightRuntimePort, FlightState, J36TestApi, ManeuverRunState, MountExperienceOptions, QualityTier, RenderPerfStats,
  ScenePort, ScreenProjection, SimEngine,
} from '../shared/contracts';
import { DEFAULT_AIRCRAFT_CONFIG, DEFAULT_SEED, DEFAULT_WIND_CONFIG, FIXED_DT_S, QUALITY_TIER_SPECS } from '../shared/contracts';
import { aircraftVisualFromFlight, interpolateFlightState, mergeInspectionVisual } from '../shared/interpolate';
import { isWeatherId, weatherPreset } from '../shared/weather';
import { createAppController } from './controller';
import { createAppStore } from './store';
import { createFlightLoop } from './loop';
import { loadPreferences, savePreferences } from './preferences';
import { createTelemetryRingBuffer, buildTelemetryCsv } from './telemetryBuffer';
import { createAdaptiveQualityController, type AdaptiveQualityController } from './qualityController';
import { createInputManager, type InputManager } from './inputManager';
import { createCameraRig, type CameraRig } from './cameraRig';
import { createTestApi, installTestHooks, type ExperienceDriver, type ExperienceWithDriver, type PartHighlightState } from './testHooks';
import { RuntimeApp } from './RuntimeApp';

export interface ExperienceTestDependencies {
  createRenderer?: (canvas: HTMLCanvasElement) => THREE.WebGLRenderer;
}
export interface MountFlightExperienceOptions extends MountExperienceOptions {
  __testDeps?: ExperienceTestDependencies;
}

class BootFailure extends Error {
  readonly code: AppErrorCode;
  constructor(code: AppErrorCode, message: string) { super(message); this.name = 'BootFailure'; this.code = code; }
}

const DEFAULT_CONTROL: ControlInput = { pitch: 0, roll: 0, yaw: 0, throttle: 0.7, afterburner: 0, airbrake: 0, gearDown: false };
const CAMERA_CYCLE: readonly CameraMode[] = ['cinematic', 'chase', 'flyby', 'orbit', 'nose'];
const renderOrigin = { x: 0, y: 0, z: 0 };

function finiteState(state: FlightState): boolean {
  return Number.isFinite(state.positionWorldM.x) && Number.isFinite(state.positionWorldM.y) && Number.isFinite(state.positionWorldM.z)
    && Number.isFinite(state.velocityWorldMps.x) && Number.isFinite(state.orientationWorld.w) && Number.isFinite(state.mach)
    && Number.isFinite(state.altitudeMSLM) && Number.isFinite(state.loadFactorG);
}

function errorTitle(code: AppErrorCode): string {
  switch (code) {
    case 'webgl-unavailable': return '当前环境无法启用三维加速';
    case 'context-lost': return '图形上下文已丢失，已暂停飞行';
    case 'airframe-build-failed': return 'P2 机体构建失败';
    case 'environment-build-failed': return '大气与地形构建失败';
    case 'shader-compile-failed': return '着色器编译失败';
    case 'sim-nonfinite': return '仿真数值保护已介入并暂停';
    default: return '飞行记录台遇到未预期故障';
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return (error.stack ?? error.message).slice(0, 1200);
  return String(error).slice(0, 1200);
}

function previewOverrides(): Partial<AppState> {
  if (typeof window === 'undefined') return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('preview');
    const overrides: Partial<AppState> = {};
    if (preview === 'maneuver') Object.assign(overrides, { mode: 'maneuver', cameraMode: 'chase', selectedManeuverId: 'M6' });
    else if (preview === 'manual') Object.assign(overrides, { mode: 'manual', cameraMode: 'chase' });
    else if (preview === 'inspect') Object.assign(overrides, { mode: 'inspect', cameraMode: 'orbit', paused: true });
    const weather = params.get('weather');
    if (isWeatherId(weather)) {
      const preset = weatherPreset(weather);
      overrides.weather = weather;
      overrides.wind = {
        ...DEFAULT_WIND_CONFIG,
        prevailingEastMps: preset.wind.eastMps,
        prevailingNorthMps: preset.wind.northMps,
        turbulence: preset.wind.turbulence,
      };
    }
    return overrides;
  } catch { /* ignore malformed query */ }
  return {};
}

/**
 * Mount the real integrated experience. The orchestrator is the only file that
 * imports the sim/model/environment barrels; all rendering and UI state flow
 * through the same store, controller and fixed-step FlightLoop.
 */
export function mountFlightExperience(options: MountFlightExperienceOptions): FlightExperience {
  const { container } = options;
  const testDeps = options.__testDeps;
  const clock = options.clock ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));

  const store: AppStore = options.store ?? createAppStore({
    ...loadPreferences(),
    ...(options.initialQuality ? { quality: options.initialQuality } : {}),
    ...previewOverrides(),
  });

  let engine: SimEngine | null = null;
  let aircraft: AircraftHandles | null = null;
  let environment: EnvironmentHandle | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let threeScene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let cameraRig: CameraRig | null = null;
  let loop: FlightLoop | null = null;
  let input: InputManager | null = null;
  let adaptive: AdaptiveQualityController | null = null;
  let root: Root | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let canvasResolver: ((canvas: HTMLCanvasElement) => void) | null = null;
  const canvasReady = new Promise<HTMLCanvasElement>((resolve) => { canvasResolver = resolve; });
  let ready = false;
  let disposed = false;
  let started: Promise<void> | null = null;
  let resolveStart: (() => void) | null = null;
  let testCleanup: (() => void) | null = null;
  let testApi: J36TestApi | null = null;
  let unsubscribePreferences: (() => void) | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let removeCanvasListeners: (() => void) | null = null;
  let viewportWidth = Math.max(1, container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280));
  let viewportHeight = Math.max(1, container.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));
  let lastVisibleRect: { x: number; y: number; width: number; height: number } = { x: 0, y: 0, width: 0, height: 0 };
  let lastDroppedSimTimeS = 0;
  let lastFourPoseSignature = '';
  let lastRunSyncMs = -Infinity;
  let lastFrameWallMs: number | null = null;
  let lastSampleNotifyMs = -Infinity;
  let frameMsHistory: number[] = [];
  let chartSnapshot: readonly FlightState[] = [];
  const sampleListeners = new Set<() => void>();
  const telemetryBuffer = createTelemetryRingBuffer(4096);
  const raycaster = new THREE.Raycaster();
  const tempVec = new THREE.Vector3();
  const tempAnchor = new THREE.Vector3();
  let webglRendererLabel = 'WebGL2';
  let lastRenderStats = { drawCalls: 0, triangles: 0, geometries: 0, textures: 0 };
  let partHighlightRoot: THREE.Object3D | null = null;
  let partHighlightMaterial: THREE.MeshBasicMaterial | null = null;
  let partHighlightHelper: THREE.BoxHelper | null = null;
  let highlightedPartId: AirframePartId | null = null;
  let highlightState: PartHighlightState = { active: false, partId: null, meshCount: 0, materialDisposed: true, helperActive: false };

  // ---------------------------------------------------------------- state publishing
  function publishSamples(): void {
    chartSnapshot = telemetryBuffer.toArray();
    for (const listener of [...sampleListeners]) listener();
  }
  function clearTelemetry(): void {
    telemetryBuffer.clear();
    chartSnapshot = [];
    for (const listener of [...sampleListeners]) listener();
  }
  function subscribeSamples(listener: () => void): () => void {
    sampleListeners.add(listener);
    return () => { sampleListeners.delete(listener); };
  }
  function getSamples(): readonly FlightState[] { return chartSnapshot; }

  function getHighlightState(): PartHighlightState {
    return { ...highlightState };
  }

  /** App-owned selected-part highlight: additive overlay material + a depth-independent bounding outline. */
  function clearPartHighlight(): void {
    if (!partHighlightRoot && !partHighlightMaterial && !partHighlightHelper && highlightedPartId === null) return;
    if (partHighlightRoot) {
      partHighlightRoot.parent?.remove(partHighlightRoot);
      partHighlightRoot.clear();
      partHighlightRoot = null;
    }
    if (partHighlightMaterial) {
      partHighlightMaterial.dispose();
      partHighlightMaterial = null;
    }
    if (partHighlightHelper) {
      threeScene?.remove(partHighlightHelper);
      try { partHighlightHelper.geometry.dispose(); } catch { /* noop */ }
      const helperMaterial = partHighlightHelper.material;
      if (Array.isArray(helperMaterial)) helperMaterial.forEach((m) => m.dispose());
      else helperMaterial?.dispose();
      partHighlightHelper = null;
    }
    highlightedPartId = null;
    highlightState = { active: false, partId: null, meshCount: 0, materialDisposed: true, helperActive: false };
  }

  function syncPartHighlight(partId: AirframePartId | null): void {
    if (partId === highlightedPartId) return;
    clearPartHighlight();
    if (!partId || !aircraft || !threeScene) return;
    const part = aircraft.parts[partId];
    if (!part) return;
    aircraft.root.updateMatrixWorld(true);
    part.updateWorldMatrix(true, true);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffb000, transparent: true, opacity: 0.24, depthTest: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const clone = part.clone(true);
    clone.name = 'J36_PART_HIGHLIGHT';
    let meshCount = 0;
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if ((mesh as THREE.Mesh).isMesh) {
        mesh.material = material;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 8;
        mesh.raycast = (() => {}) as THREE.Object3D['raycast'];
        meshCount += 1;
      }
    });
    if (part.parent) part.parent.add(clone); else aircraft.root.add(clone);
    const helper = new THREE.BoxHelper(part, 0xffb000);
    helper.name = 'J36_PART_HIGHLIGHT_BOX';
    helper.renderOrder = 9;
    helper.material.transparent = true;
    helper.material.opacity = 0.9;
    helper.material.depthTest = false;
    helper.material.toneMapped = false;
    threeScene.add(helper);
    partHighlightRoot = clone;
    partHighlightMaterial = material;
    partHighlightHelper = helper;
    highlightedPartId = partId;
    highlightState = { active: true, partId, meshCount, materialDisposed: false, helperActive: true };
    try { helper.update(); } catch { /* mock scene */ }
  }

  // ---------------------------------------------------------------- helpers for rendering / picking
  function aspect(): number { return viewportWidth / Math.max(1, viewportHeight); }

  function applyQuality(tier: QualityTier): void {
    if (adaptive && adaptive.getSnapshot().tier !== tier) adaptive.setTier(tier);
    // Highlight clones share model geometry, so rebuild them after a LOD change.
    clearPartHighlight();
    try { aircraft?.setQuality(tier); } catch { /* model quality retry handled by caller */ }
    try { environment?.setQuality(tier); } catch { /* environment setQuality is idempotent */ }
    if (renderer && camera) {
      const spec = QUALITY_TIER_SPECS[tier];
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      try { renderer.setPixelRatio(Math.min(dpr, spec.maxPixelRatio)); renderer.setSize(viewportWidth, viewportHeight, false); } catch { /* mock renderer */ }
      camera.aspect = aspect();
      camera.updateProjectionMatrix();
    }
  }

  function refreshSize(): void {
    const width = Math.floor(container.clientWidth || (canvasEl?.clientWidth ?? 0) || (typeof window !== 'undefined' ? window.innerWidth : 0) || 1280);
    const height = Math.floor(container.clientHeight || (canvasEl?.clientHeight ?? 0) || (typeof window !== 'undefined' ? window.innerHeight : 0) || 720);
    viewportWidth = Math.max(1, width);
    viewportHeight = Math.max(1, height);
    if (renderer) {
      const spec = QUALITY_TIER_SPECS[store.getState().quality];
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      try { renderer.setPixelRatio(Math.min(dpr, spec.maxPixelRatio)); renderer.setSize(viewportWidth, viewportHeight, false); } catch { /* mock */ }
    }
    if (camera) { camera.aspect = aspect(); camera.updateProjectionMatrix(); }
  }

  function readVisibleRect(): { x: number; y: number; width: number; height: number } | null {
    if (!canvasEl) return null;
    try {
      const c = canvasEl.getBoundingClientRect();
      const clearEl = container.querySelector<HTMLElement>('.stage-clear');
      if (!clearEl) return null;
      const r = clearEl.getBoundingClientRect();
      if (c.width <= 0 || c.height <= 0 || r.width <= 2 || r.height <= 2) return null;
      return { x: r.left - c.left, y: r.top - c.top, width: r.width, height: r.height };
    } catch { return null; }
  }

  function partIdForObject(object: THREE.Object3D): AirframePartId | null {
    let current: THREE.Object3D | null = object;
    while (current) {
      const id = current.userData?.airframePartId;
      if (typeof id === 'string') return id as AirframePartId;
      current = current.parent;
    }
    return null;
  }

  function projectPoint(point: THREE.Vector3, ownPart?: AirframePartId): ScreenProjection | null {
    if (!camera || !canvasEl) return null;
    camera.updateMatrixWorld();
    const rect = canvasEl.getBoundingClientRect();
    const width = rect.width || viewportWidth;
    const height = rect.height || viewportHeight;
    const ndc = tempVec.copy(point).project(camera);
    const x = rect.left + (ndc.x * 0.5 + 0.5) * width;
    const y = rect.top + (-ndc.y * 0.5 + 0.5) * height;
    const camSpace = point.clone().applyMatrix4(camera.matrixWorldInverse);
    let inFrustum = camSpace.z < -camera.near && ndc.x >= -1 && ndc.x <= 1 && ndc.y >= -1 && ndc.y <= 1 && ndc.z >= -1 && ndc.z <= 1;
    let occluded = false;
    if (inFrustum && aircraft) {
      try {
        raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
        const hits = raycaster.intersectObject(aircraft.root, true);
        const distance = camera.position.distanceTo(point);
        for (const hit of hits) {
          let visible = true;
          let ancestor: THREE.Object3D | null = hit.object;
          while (ancestor) { if (!ancestor.visible) { visible = false; break; } ancestor = ancestor.parent; }
          if (!visible) continue;
          if (hit.distance >= distance - 0.6) break;
          const hitPart = partIdForObject(hit.object);
          if (ownPart === undefined || hitPart !== ownPart) { occluded = true; break; }
        }
      } catch { occluded = false; }
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) inFrustum = false;
    return { x, y, inFrustum, occluded };
  }

  function pickPart(clientX: number, clientY: number): AirframePartId | null {
    if (!camera || !canvasEl || !aircraft) return null;
    try {
      camera.updateMatrixWorld();
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = raycaster.intersectObject(aircraft.root, true);
      for (const hit of hits) {
        let visible = true;
        let ancestor: THREE.Object3D | null = hit.object;
        while (ancestor) { if (!ancestor.visible) { visible = false; break; } ancestor = ancestor.parent; }
        if (!visible) continue;
        const id = partIdForObject(hit.object);
        if (id) return id;
      }
    } catch { /* picking is best-effort */ }
    return null;
  }

  // ---------------------------------------------------------------- ports
  let flight: FlightRuntimePort;
  let scenePort: ScenePort;
  let controller: AppController;
  const resetTransientAfterJump = (snapCamera: boolean): void => {
    lastFourPoseSignature = '';
    try { loop?.notifyStateDiscontinuity(); } catch { /* not created yet */ }
    if (snapCamera) cameraRig?.snap();
  };

  flight = {
    get available() { return ready && engine !== null; },
    getSimState: () => (engine ? engine.getState() : null),
    getManeuverRun: () => (engine ? engine.getManeuverRun() : null),
    setMode(mode) {
      if (!engine) return;
      // With no running/paused maneuver the engine keeps the attract showcase alive,
      // even while the UI is browsing the Maneuver Lab rail. MANEUVER_START sets the mode.
      const last = store.getState().lastManeuver;
      const engineMode = mode === 'maneuver' && last.status !== 'running' && last.status !== 'paused' ? 'attract' : mode;
      engine.setMode(engineMode);
      resetTransientAfterJump(false);
    },
    setPaused(paused) { engine?.setPaused(paused); },
    setTimeScale(_scale) { /* time scale is read from AppState by FlightLoop each frame. */ },
    setManualInput(patch) { if (!engine) return; engine.setManualInput(patch); },
    setManualSettings(patch) { if (!engine) return; engine.setManualSettings(patch); },
    setWindConfig(patch) { if (!engine) return; engine.setWindConfig(patch); },
    startManeuver(id) { if (!engine) return; engine.startManeuver(id); clearTelemetry(); resetTransientAfterJump(true); },
    resetManeuver(id) { if (!engine) return; engine.resetManeuver(id); clearTelemetry(); resetTransientAfterJump(true); },
    abortManeuver(recover) { if (!engine) return; engine.abortManeuver({ recover }); resetTransientAfterJump(false); },
    resetFlight() {
      if (!engine) return;
      engine.reset();
      engine.setMode('attract');
      engine.setPaused(false);
      clearTelemetry();
      resetTransientAfterJump(true);
    },
    cancelRecovery() { engine?.cancelRecovery(); },
  };

  scenePort = {
    get available() { return ready && renderer !== null; },
    setCameraMode(mode) { cameraRig?.setMode(mode); },
    resetCamera() { cameraRig?.reset(); },
    skipIntro() {
      const st = store.getState();
      if (st.cameraMode === 'cinematic') {
        store.dispatch({ type: 'SET_CAMERA_MODE', cameraMode: 'chase' });
        cameraRig?.setMode('chase');
      }
    },
    nudgeCamera(deltaAzimuthDeg, deltaElevationDeg, zoomScale) { cameraRig?.nudgeCamera(deltaAzimuthDeg, deltaElevationDeg, zoomScale); },
    setEnvironmentFlags(_patch) { /* environment reads the reducer state on the next frame */ },
    setSunElevation(_deg) { /* environment reads the reducer state on the next frame */ },
    setQuality(tier) { applyQuality(tier); },
    setEvidenceLens(mode) { aircraft?.setEvidenceOverlay(mode); },
    setFinishVariant(variant) { aircraft?.setFinishVariant(variant); },
    setWireframe(enabled) { aircraft?.setWireframe(enabled); },
    applyInspectionVisual(visual) {
      if (visual && aircraft) {
        aircraft.applyVisualState(visual);
        // A moved canopy/surface means the overlay clone would be stale: rebuild next frame.
        if (store.getState().mode === 'inspect') clearPartHighlight();
      } else if (store.getState().mode !== 'inspect') clearPartHighlight();
    },
    focusPart(partId) { syncPartHighlight(partId); },
    pickPartAtClientPoint(clientX, clientY) { return pickPart(clientX, clientY); },
  };

  controller = createAppController(store, flight, scenePort);

  // ---------------------------------------------------------------- telemetry / run sync / adaptive
  function captureFrameMs(ms: number): void {
    if (!(Number.isFinite(ms) && ms > 0 && ms < 1000)) return;
    frameMsHistory.push(ms);
    if (frameMsHistory.length > 180) frameMsHistory.shift();
  }

  function adaptiveSamplingAllowed(): boolean {
    if (!loop || !loop.isAutoLoop()) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  }

  function processAdaptiveFrame(ms: number): void {
    if (!adaptive) return;
    const st = store.getState();
    if (!st.adaptiveQuality) return;
    if (!(Number.isFinite(ms) && ms > 0 && ms < 1000)) return;
    const suggested = adaptive.sample(ms);
    if (!suggested) return;
    controller.dispatch({ type: 'SET_QUALITY', quality: suggested });
    if (store.getState().adaptiveQuality !== true) controller.dispatch({ type: 'SET_ADAPTIVE_QUALITY', enabled: true });
  }

  function sampleTimeFrame(nowMs: number): void {
    // Reset the wall-clock baseline during hidden / autoLoop=false periods so no gap is sampled.
    if (!adaptiveSamplingAllowed()) { lastFrameWallMs = null; return; }
    if (lastFrameWallMs === null) { lastFrameWallMs = nowMs; return; }
    const ms = nowMs - lastFrameWallMs;
    lastFrameWallMs = nowMs;
    captureFrameMs(ms);
    processAdaptiveFrame(ms);
  }

  function syncRunFromEngine(nowMs: number): void {
    if (!engine) return;
    const run = engine.getManeuverRun();
    const state = store.getState();
    const signature = (run.maneuverId ?? '') + '|' + run.status + '|' + (run.phaseId ?? '');
    const prev = state.lastManeuver;
    const changed = signature !== lastFourPoseSignature || run.maneuverId !== prev.id || run.status !== prev.status || run.phaseId !== prev.phaseId;
    const periodic = nowMs - lastRunSyncMs >= 250;
    if (!changed && !periodic) return;
    lastRunSyncMs = nowMs;
    lastFourPoseSignature = signature;
    if (run.maneuverId === null && run.status === 'idle' && prev.status === 'idle') return;
    const pausedNow = engine.getState().paused;
    if (!changed && Math.abs(run.progress01 - prev.progress01) < 1e-5) return;
    store.dispatch({
      type: 'MANEUVER_RUN_UPDATED', id: run.maneuverId, status: run.status, phaseId: run.phaseId,
      progress01: run.progress01, paused: pausedNow,
    });
  }

  function rememberSamples(forceNotify: boolean, nowMs: number): void {
    if (!engine) return;
    // renderFrame has already pushed the interpolated FlightState; notify at ≤5 Hz.
    if (forceNotify || nowMs - lastSampleNotifyMs >= 200) {
      lastSampleNotifyMs = nowMs;
      publishSamples();
    }
  }

  // ---------------------------------------------------------------- the render frame
  function renderFrame(info: FlightLoopInfoLike, forceNotify: boolean): void {
    if (disposed || !ready || !engine || !aircraft || !environment || !renderer || !camera || !cameraRig || !threeScene) return;
    const renderFlight = interpolateFlightState(info.prev, info.curr, info.alpha);
    if (!finiteState(renderFlight)) throw new BootFailure('sim-nonfinite', 'FlightState contains a non-finite numeric value');
    const pos = renderFlight.positionWorldM;
    const dx0 = pos.x - renderOrigin.x, dz0 = pos.z - renderOrigin.z;
    if (Math.hypot(dx0, dz0) > 20000) {
      const nx = Math.round(pos.x / 5000) * 5000;
      const nz = Math.round(pos.z / 5000) * 5000;
      const shiftX = nx - renderOrigin.x, shiftZ = nz - renderOrigin.z;
      renderOrigin.x = nx; renderOrigin.z = nz;
      cameraRig.shiftOrigin?.(shiftX, shiftZ);
    }
    const rx = pos.x - renderOrigin.x, ry = pos.y, rz = pos.z - renderOrigin.z;
    aircraft.root.position.set(rx, ry, rz);
    aircraft.root.quaternion.set(renderFlight.orientationWorld.x, renderFlight.orientationWorld.y, renderFlight.orientationWorld.z, renderFlight.orientationWorld.w);
    const st = store.getState();
    const baseVisual = aircraftVisualFromFlight(renderFlight, { canopyOpen01: st.mode === 'inspect' ? st.inspection.canopyOpen01 : 0, lightsOn: true });
    aircraft.applyVisualState(st.mode === 'inspect' ? mergeInspectionVisual(baseVisual, st.inspection) : baseVisual);
    if (st.mode === 'inspect') syncPartHighlight(st.inspection.selectedPartId);
    else clearPartHighlight();
    aircraft.root.updateMatrixWorld(true);
    try { partHighlightHelper?.update(); } catch { /* mock scene */ }
    const visibleRect = readVisibleRect();
    lastVisibleRect = visibleRect ?? { x: 0, y: 0, width: viewportWidth, height: viewportHeight };
    cameraRig.update({
      mode: st.cameraMode, reducedMotion: st.reducedMotionEffective, dtS: info.realDeltaS,
      flight: renderFlight, renderPosition: aircraft.root.position, originX: renderOrigin.x, originZ: renderOrigin.z,
      aircraft, selectedPartId: st.mode === 'inspect' ? st.inspection.selectedPartId : null,
      viewportWidth, viewportHeight, visibleRect,
    });
    camera.updateMatrixWorld();
    environment.update({
      camera,
      cameraPositionWorldM: { x: camera.position.x + renderOrigin.x, y: camera.position.y, z: camera.position.z + renderOrigin.z },
      renderOriginWorldM: { x: renderOrigin.x, y: 0, z: renderOrigin.z },
      aircraftPositionWorldM: { x: pos.x, y: pos.y, z: pos.z },
      aircraftVelocityAirMps: { ...renderFlight.velocityAirWorldMps },
      aircraftMach: renderFlight.mach, alphaRad: renderFlight.alphaRad, betaRad: renderFlight.betaRad,
      atmosphere: renderFlight.atmosphere, wind: renderFlight.wind,
      timeSimS: renderFlight.timeSimS, renderDeltaS: info.realDeltaS,
      quality: st.quality, sunElevationDeg: st.sunElevationDeg, flags: st.envFlags,
      weather: st.weather,
    });
    renderer.render(threeScene, camera);
    const infoRender = (renderer as unknown as { info?: { render?: { calls?: number; triangles?: number }; memory?: { geometries?: number; textures?: number } } }).info;
    lastRenderStats = {
      drawCalls: infoRender?.render?.calls ?? 0,
      triangles: infoRender?.render?.triangles ?? 0,
      geometries: infoRender?.memory?.geometries ?? 0,
      textures: infoRender?.memory?.textures ?? 0,
    };
    const last = telemetryBuffer.at(telemetryBuffer.length - 1);
    if (!last || last.stepIndex !== renderFlight.stepIndex || last.timeSimS !== renderFlight.timeSimS || last.paused !== renderFlight.paused) {
      telemetryBuffer.push(renderFlight);
    }
    const now = clock();
    syncRunFromEngine(now);
    rememberSamples(forceNotify, now);
  }

  interface FlightLoopInfoLike {
    prev: FlightState; curr: FlightState; alpha: number; realDeltaS: number; simStepsThisFrame: number; droppedSimTimeS: number;
  }

  function renderNow(): void {
    if (!engine) return;
    const snap = engine.getState();
    const now = clock();
    renderFrame({ prev: snap, curr: snap, alpha: 1, realDeltaS: 0, simStepsThisFrame: 0, droppedSimTimeS: lastDroppedSimTimeS }, true);
    lastFrameWallMs = now;
  }

  let frameFailureGuard = false;
  function reportFailure(error: unknown, overrideCode?: AppErrorCode): AppErrorInfo {
    const code: AppErrorCode = overrideCode ?? (error instanceof BootFailure ? error.code : 'unknown');
    const state = store.getState();
    const info: AppErrorInfo = {
      code, titleZh: errorTitle(code),
      messageZh: code === 'webgl-unavailable'
        ? '未能创建 WebGL2 上下文。重试初始化会重新载入页面并再次探测三维加速；请检查浏览器图形设置、扩展或远程桌面限制。'
        : (error instanceof Error ? error.message : String(error)),
      recoverable: true,
      canRetryQuality: code !== 'webgl-unavailable' && state.quality !== 'low',
      canResetFlight: code !== 'webgl-unavailable',
      diagnosticDetail: describeError(error),
    };
    try { loop?.stop(); } catch { /* noop */ }
    try { engine?.setPaused(true); } catch { /* noop */ }
    try { controller.dispatch({ type: 'APP_ERROR', error: info }); } catch { store.dispatch({ type: 'APP_ERROR', error: info }); }
    if (frameFailureGuard) return info;
    frameFailureGuard = false;
    return info;
  }

  function onLoopFrame(info: FlightLoopInfoLike): void {
    try {
      lastDroppedSimTimeS = info.droppedSimTimeS;
      input?.update(info.realDeltaS);
      renderFrame(info, false);
      sampleTimeFrame(clock());
    } catch (error) {
      reportFailure(error, error instanceof BootFailure ? error.code : 'unknown');
    }
  }

  function safeRequestFrame(cb: (ms: number) => void): number {
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
    return setTimeout(() => cb(clock()), 16) as unknown as number;
  }
  function safeCancelFrame(handle: number): void {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
    else clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
  }

  // ---------------------------------------------------------------- recovery helpers
  function resetToAttract(): void {
    if (disposed || !engine || !ready) return;
    try {
      flight.resetFlight();
      controller.dispatch({ type: 'CLEAR_ERROR' });
      store.dispatch({ type: 'MANEUVER_RUN_UPDATED', id: null, status: 'idle', phaseId: null, progress01: 0 });
      controller.dispatch({ type: 'SET_MODE', mode: 'attract' });
      loop?.setAutoLoop(true);
      loop?.start();
      renderNow();
    } catch (error) { reportFailure(error); }
  }

  function retryBoot(): void {
    if (disposed) return;
    if (ready && store.getState().error?.code === 'context-lost' && renderer) {
      const maybe = renderer as unknown as { forceContextRestore?: () => void };
      if (typeof maybe.forceContextRestore === 'function') maybe.forceContextRestore();
    }
    if (!ready || !engine) {
      try {
        if (typeof window !== 'undefined' && window.location) window.location.reload();
      } catch { /* navigation not available in harness */ }
      return;
    }
    controller.dispatch({ type: 'CLEAR_ERROR' });
    controller.dispatch({ type: 'SET_PAUSED', paused: false });
    loop?.notifyStateDiscontinuity();
    loop?.setAutoLoop(true);
    loop?.start();
  }

  function retryQuality(tier: QualityTier): void {
    if (disposed) return;
    try {
      if (store.getState().adaptiveQuality) {
        controller.dispatch({ type: 'SET_QUALITY', quality: tier });
        controller.dispatch({ type: 'SET_ADAPTIVE_QUALITY', enabled: true });
      } else {
        controller.dispatch({ type: 'SET_QUALITY', quality: tier });
      }
      if (store.getState().error?.code === 'context-lost' && renderer) {
        const maybe = renderer as unknown as { forceContextRestore?: () => void };
        if (typeof maybe.forceContextRestore === 'function') maybe.forceContextRestore();
      }
      controller.dispatch({ type: 'CLEAR_ERROR' });
      if (ready && engine) {
        controller.dispatch({ type: 'SET_PAUSED', paused: false });
        loop?.notifyStateDiscontinuity();
        loop?.setAutoLoop(true);
        loop?.start();
      }
    } catch (error) { reportFailure(error); }
  }

  function exportCsv(samples: readonly FlightState[]): void {
    try {
      const csv = buildTelemetryCsv(samples);
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') return;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'range-02-j36-simulation-telemetry.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* noop */ } }, 1000);
    } catch { /* export must never break live flight */ }
  }

  // ---------------------------------------------------------------- canvas mounting + loop
  const canvasRef = (node: HTMLCanvasElement | null): void => {
    if (node) {
      canvasEl = node;
      if (canvasResolver) { const resolve = canvasResolver; canvasResolver = null; resolve(node); }
    }
  };
  const canvasSlot = createElement('canvas', {
    className: 'runtime-canvas',
    'data-testid': 'viewport-canvas',
    'aria-label': '三维飞行场景实时渲染画布（仿真输出，非实机影像）',
    ref: canvasRef,
  });

  try {
    root = createRoot(container);
    root.render(createElement(RuntimeApp, {
      controller, flight, scene: scenePort, runtimeSlot: canvasSlot,
      getSamples, subscribeSamples, onExportCsv: exportCsv,
      onRetryBoot: retryBoot, onResetFlight: resetToAttract, onRetryQuality: retryQuality,
      projectPart: (partId: AirframePartId) => {
        if (!aircraft || !camera || !engine) return null;
        aircraft.root.updateMatrixWorld(true);
        aircraft.getPartWorldPosition(partId, tempAnchor);
        return projectPoint(tempAnchor, partId);
      },
    }));
  } catch (error) {
    // Rendering the React shell failed before anything could start.
    reportFailure(error);
  }

  const storeUnsub = store.subscribe((next) => {
    try { savePreferences(next); } catch { /* noop */ }
  });
  unsubscribePreferences = storeUnsub;

  // ---------------------------------------------------------------- test driver
  const driver: ExperienceDriver = {
    getFlightState: () => (engine ? engine.getState() : null),
    getManeuverRun: () => (engine ? engine.getManeuverRun() : null),
    setAutoLoop(enabled) { loop?.setAutoLoop(enabled); },
    stepSimulation(steps) {
      if (!engine || !ready) return null;
      const n = Math.max(0, Math.floor(steps));
      loop?.setAutoLoop(false);
      const wasPaused = engine.getState().paused;
      try {
        if (n > 0) {
          if (wasPaused) engine.setPaused(false);
          for (let i = 0; i < n; i += 1) engine.step(FIXED_DT_S);
          if (wasPaused) engine.setPaused(true);
          loop?.notifyStateDiscontinuity();
          renderNow();
        }
      } catch (error) {
        if (wasPaused) { try { engine.setPaused(true); } catch { /* noop */ } }
        reportFailure(error, 'sim-nonfinite');
      }
      return engine.getState();
    },
    getRenderStats(): RenderPerfStats {
      const sorted = [...frameMsHistory].sort((a, b) => a - b);
      const pct = (p: number): number => sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : 0;
      let fpsRolling = 0;
      if (frameMsHistory.length >= 8) {
        let total = 0; let count = 0;
        for (let i = frameMsHistory.length - 1; i >= 0 && total < 1000; i -= 1) { total += frameMsHistory[i]; count += 1; }
        if (total >= 250 && count >= 2) fpsRolling = (count / total) * 1000;
      }
      return {
        quality: store.getState().quality,
        pixelRatio: renderer ? (typeof renderer.getPixelRatio === 'function' ? renderer.getPixelRatio() : 1) : 1,
        fpsRolling, frameTimeMsP50: pct(0.5), frameTimeMsP95: pct(0.95),
        drawCalls: lastRenderStats.drawCalls, triangles: lastRenderStats.triangles,
        geometries: lastRenderStats.geometries, textures: lastRenderStats.textures,
        renderOriginWorldM: { ...renderOrigin }, droppedSimTimeS: lastDroppedSimTimeS,
        webglRenderer: webglRendererLabel,
        inCloudFactor: environment ? environment.getInCloudFactor() : 0,
        visibleStageRectPx: { ...lastVisibleRect },
      };
    },
    getAirframeStats(): AircraftRenderStats | null { return aircraft ? aircraft.getStats() : null; },
    getHighlightState,
    getAdaptiveSnapshot: () => (adaptive ? adaptive.getSnapshot() : null),
    projectAnchor(id: AircraftAnchorId): ScreenProjection | null {
      if (!aircraft || !camera || !engine) return null;
      aircraft.root.updateMatrixWorld(true);
      aircraft.getAnchorWorldPosition(id, tempAnchor);
      return projectPoint(tempAnchor);
    },
    projectPart(id: AirframePartId): ScreenProjection | null {
      if (!aircraft || !camera || !engine) return null;
      aircraft.root.updateMatrixWorld(true);
      aircraft.getPartWorldPosition(id, tempAnchor);
      return projectPoint(tempAnchor, id);
    },
    injectFrameDurations(durationsS): void {
      if (!adaptive) return;
      if (durationsS.length > 0) {
        const suggested = adaptive.injectFrameDurations(durationsS);
        if (suggested) {
          const wasAdaptive = store.getState().adaptiveQuality;
          controller.dispatch({ type: 'SET_QUALITY', quality: suggested });
          if (wasAdaptive && store.getState().adaptiveQuality !== true) controller.dispatch({ type: 'SET_ADAPTIVE_QUALITY', enabled: true });
        }
      }
    },
    triggerErrorForTest(): void {
      if (disposed) return;
      reportFailure(new BootFailure('unknown', 'J36_TEST_TRIGGERED_ERROR: injected recoverable fault for test'), 'unknown');
    },
  };

  const experience: ExperienceWithDriver = {
    store, controller,
    start,
    dispose,
    getTestApi: () => testApi,
    __j36Driver: driver,
  };

  // Test API is available in DEV and with ?test=1 only.
  let hooksEnabled = false;
  try {
    hooksEnabled = Boolean(import.meta.env.DEV) || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('test') === '1');
  } catch { hooksEnabled = true; }
  if (hooksEnabled) {
    testApi = createTestApi(experience);
    testCleanup = installTestHooks(experience, true);
    if (typeof window !== 'undefined' && window.__J36_TEST__) testApi = window.__J36_TEST__;
  }

  function resolveReady(): void {
    if (resolveStart) { const r = resolveStart; resolveStart = null; r(); }
  }

  async function yieldFrame(): Promise<void> {
    await new Promise<void>((resolve) => safeRequestFrame(() => resolve()));
  }

  async function performStart(): Promise<void> {
    if (disposed) return;
    try {
      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'boot', progress01: 0.05, labelZh: '初始化试验记录台', detailZh: '检测三维加速与准备渲染上下文' } });
      await yieldFrame();
      const canvas = await canvasReady;
      if (disposed) { resolveReady(); return; }
      if (testDeps?.createRenderer) renderer = testDeps.createRenderer(canvas);
      else {
        let gl: WebGL2RenderingContext | null = null;
        try { gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null; }
        catch { gl = null; }
        if (!gl) throw new BootFailure('webgl-unavailable', 'WebGL2 context could not be created in this browser/environment.');
        renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: false, powerPreference: 'high-performance' });
      }
      if (!renderer) throw new BootFailure('webgl-unavailable', 'Renderer factory returned no renderer.');
      webglRendererLabel = (() => {
        try {
          const gl = typeof renderer!.getContext === 'function' ? renderer!.getContext() : null;
          const ext = gl ? gl.getExtension('WEBGL_debug_renderer_info') : null;
          const value = ext && gl ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (renderer!.capabilities?.isWebGL2 ? 'WebGL2' : 'WebGL');
          return String(value || 'WebGL2');
        } catch { return 'WebGL2'; }
      })();
      try {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      } catch { /* mock renderer */ }
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      refreshSize();
      threeScene = new THREE.Scene();
      threeScene.name = 'J36_RANGE02_IntegratedScene';
      camera = new THREE.PerspectiveCamera(50, aspect(), 0.5, 160000);
      camera.position.set(0, 1215, 70);
      camera.lookAt(0, 1200, 0);

      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'building-airframe', progress01: 0.05, labelZh: '构建 P2 程序化机体', detailZh: '几何、材质与句柄装配' } });
      await yieldFrame();
      if (disposed) { resolveReady(); return; }
      try { aircraft = createAircraft({ quality: store.getState().quality, seed: DEFAULT_SEED }); }
      catch (error) { throw new BootFailure('airframe-build-failed', error instanceof Error ? error.message : String(error)); }
      threeScene.add(aircraft.root);
      aircraft.root.position.set(0, 1200, 0);
      aircraft.setEvidenceOverlay(store.getState().evidenceLens);
      aircraft.setFinishVariant(store.getState().finishVariant);
      aircraft.setWireframe(store.getState().wireframe);
      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'building-airframe', progress01: 0.40, labelZh: '构建 P2 程序化机体', detailZh: '机体 LOD 与句柄就绪' } });
      await yieldFrame();

      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'building-world', progress01: 0.40, labelZh: '生成大气、云层与地形', detailZh: '程序化世界与 LOD 构建' } });
      await yieldFrame();
      if (disposed) { resolveReady(); return; }
      try {
        environment = createEnvironment({ scene: threeScene, renderer, seed: DEFAULT_SEED, quality: store.getState().quality, windConfig: store.getState().wind, weather: store.getState().weather });
      } catch (error) { throw new BootFailure('environment-build-failed', error instanceof Error ? error.message : String(error)); }
      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'building-world', progress01: 0.70, labelZh: '生成大气、云层与地形', detailZh: '环境 LOD 与风场就绪' } });
      await yieldFrame();

      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'compiling-shaders', progress01: 0.70, labelZh: '编译材质与着色器', detailZh: '编译本地程序化材质与天空' } });
      await yieldFrame();
      if (typeof (renderer as unknown as { compileAsync?: (scene: THREE.Scene, camera: THREE.Camera) => Promise<unknown> }).compileAsync === 'function') {
        try { await (renderer as unknown as { compileAsync: (scene: THREE.Scene, camera: THREE.Camera) => Promise<unknown> }).compileAsync(threeScene, camera); }
        catch (error) { throw new BootFailure('shader-compile-failed', error instanceof Error ? error.message : String(error)); }
      }
      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'compiling-shaders', progress01: 0.95, labelZh: '编译材质与着色器', detailZh: '着色器与首绘准备完成' } });
      await yieldFrame();

      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'warming-up', progress01: 0.95, labelZh: '预热物理与首帧', detailZh: '创建 120 Hz 6-DOF 引擎与相机' } });
      engine = createSimEngine({ seed: DEFAULT_SEED, config: DEFAULT_AIRCRAFT_CONFIG, windConfig: store.getState().wind });
      const s0 = store.getState();
      // A stored 'maneuver' selection with no run is still an attractive showcase flight until started.
      const initialEngineMode = s0.mode === 'maneuver' && s0.lastManeuver.status === 'idle' ? 'attract' : s0.mode;
      engine.setMode(initialEngineMode);
      engine.setPaused(s0.mode === 'inspect' ? true : s0.paused);
      engine.setManualSettings(s0.manualSettings);
      engine.setWindConfig(s0.wind);
      if (s0.mode === 'maneuver' && s0.selectedManeuverId) {
        // Preview query convenience only: selected card remains inert until the user starts it.
      }
      cameraRig = createCameraRig({ camera, canvas, seed: DEFAULT_SEED });
      cameraRig.setMode(s0.cameraMode);
      adaptive = createAdaptiveQualityController(s0.quality);
      input = createInputManager({
        flight, getState: () => store.getState(), dispatch: (action) => controller.dispatch(action), scene: scenePort,
        getManualInput: () => engine?.getManualInput() ?? { ...DEFAULT_CONTROL },
        initialManual: engine.getManualInput(), onResetFlight: resetToAttract, window, document,
      });
      loop = createFlightLoop({
        engine, onFrame: onLoopFrame, clock, requestFrame: safeRequestFrame, cancelFrame: safeCancelFrame,
        getTimeScale: () => store.getState().timeScale,
        getPaused: () => false,
      });
      input.attach();
      refreshSize();
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => { refreshSize(); });
        try { resizeObserver.observe(container); } catch { /* noop */ }
      }
      window.addEventListener('resize', refreshSize);

      // Canvas interaction: click selects a part, drag is left to OrbitControls.
      let downX = 0, downY = 0, downId = -1;
      const onPointerDown = (event: PointerEvent): void => { if (event.button !== 0) return; downX = event.clientX; downY = event.clientY; downId = event.pointerId; };
      const onPointerUp = (event: PointerEvent): void => {
        if (downId !== event.pointerId) return;
        downId = -1;
        if (Math.hypot(event.clientX - downX, event.clientY - downY) > 4) return;
        const st = store.getState();
        if (st.mode !== 'inspect' || st.activeSheet !== 'none') return;
        const hit = pickPart(event.clientX, event.clientY);
        controller.dispatch({ type: 'INSPECT_SELECT_PART', partId: hit });
      };
      const onContextLost = (event: Event): void => {
        event.preventDefault();
        reportFailure(new BootFailure('context-lost', 'WEBGL_CONTEXT_LOST: canvas context was lost. Use retry to restore.'), 'context-lost');
      };
      const onContextRestored = (): void => { /* waiting for user recovery action */ };
      const onDocVisibility = (): void => { if (document.hidden) lastFrameWallMs = null; };
      document.addEventListener('visibilitychange', onDocVisibility);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('webglcontextlost', onContextLost as EventListener);
      canvas.addEventListener('webglcontextrestored', onContextRestored);
      removeCanvasListeners = () => {
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('webglcontextlost', onContextLost as EventListener);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        document.removeEventListener('visibilitychange', onDocVisibility);
      };

      controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'warming-up', progress01: 1.0, labelZh: '预热物理与首帧', detailZh: '推进初始步并同步 HUD' } });
      // Real preview is ready for the UI now; render once before showing RUNTIME_AVAILABLE.
      ready = true;
      refreshSize();
      renderNow();
      controller.dispatch({ type: 'RUNTIME_AVAILABILITY', available: true });
      controller.dispatch({ type: 'BOOT_READY' });
      await yieldFrame();
      if (disposed) { resolveReady(); return; }
      refreshSize();
      renderNow();
      loop.setAutoLoop(true);
      loop.start();
      resolveReady();
    } catch (error) {
      ready = false;
      reportFailure(error);
      resolveReady();
    }
  }

  function start(): Promise<void> {
    if (started) return started;
    started = new Promise<void>((resolve) => { resolveStart = resolve; });
    if (disposed) { resolveStart = null; started = Promise.resolve(); return started; }
    void performStart();
    return started;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    ready = false;
    loop?.stop();
    input?.detach();
    removeCanvasListeners?.();
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (typeof window !== 'undefined') window.removeEventListener('resize', refreshSize);
    unsubscribePreferences?.(); unsubscribePreferences = null;
    testCleanup?.(); testCleanup = null; testApi = null;
    clearPartHighlight();
    try { cameraRig?.dispose(); } catch { /* noop */ }
    try { environment?.dispose(); } catch { /* noop */ }
    try { aircraft?.dispose(); } catch { /* noop */ }
    try { root?.unmount(); } catch { /* noop */ }
    root = null;
    const r = renderer as unknown as { dispose?: () => void; forceContextLoss?: () => void } | null;
    try { r?.dispose?.(); } catch { /* noop */ }
    try { r?.forceContextLoss?.(); } catch { /* noop */ }
    renderer = null; threeScene = null; camera = null; cameraRig = null; environment = null; aircraft = null; engine = null; loop = null; input = null; adaptive = null;
    sampleListeners.clear(); chartSnapshot = []; telemetryBuffer.clear(); lastFrameWallMs = null; frameMsHistory = [];
    resolveReady();
  }

  return experience;
}
