// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mountFlightExperience, type MountFlightExperienceOptions } from '../../src/app/orchestrator';
import type { FlightExperience, J36TestApi } from '../../src/shared/contracts';
import type { ExperienceWithDriver } from '../../src/app/testHooks';

const active: Array<{ experience: FlightExperience; container: HTMLElement; renderer: FakeRenderer }> = [];

interface FakeRenderer {
  domElement: HTMLCanvasElement | null;
  capabilities: { isWebGL2: boolean };
  info: { render: { calls: number; triangles: number }; memory: { geometries: number; textures: number } };
  shadowMap: { enabled: boolean; type: number };
  toneMapping: number; toneMappingExposure: number; outputColorSpace: string;
  pixelRatio: number; width: number; height: number; disposed: boolean; contextLost: boolean;
  setPixelRatio(v: number): void; getPixelRatio(): number; setSize(w: number, h: number): void;
  render(): void; dispose(): void; forceContextLoss(): void; compileAsync(scene: THREE.Scene, camera: THREE.Camera): Promise<void>;
}

function fakeRenderer(): FakeRenderer {
  const r: FakeRenderer = {
    domElement: null, capabilities: { isWebGL2: true },
    info: { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } },
    shadowMap: { enabled: false, type: 0 }, toneMapping: 0, toneMappingExposure: 1, outputColorSpace: '',
    pixelRatio: 1, width: 0, height: 0, disposed: false, contextLost: false,
    setPixelRatio(v) { this.pixelRatio = v; }, getPixelRatio() { return this.pixelRatio; },
    setSize(w, h) { this.width = w; this.height = h; },
    render() { this.info.render.calls = 37; this.info.render.triangles = 116948; this.info.memory.geometries = 128; this.info.memory.textures = 64; },
    async compileAsync() { /* shader compile simulated in the jsdom harness */ },
    dispose() { this.disposed = true; }, forceContextLoss() { this.contextLost = true; },
  };
  return r;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean, message = 'condition', timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout: ' + message);
    await sleep(12);
  }
}

async function mountLive(overrides: Partial<MountFlightExperienceOptions> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const renderer = fakeRenderer();
  const experience = mountFlightExperience({
    container, __testDeps: { createRenderer: () => renderer as unknown as THREE.WebGLRenderer }, ...overrides,
  });
  active.push({ experience, container, renderer });
  await experience.start();
  const api = experience.getTestApi() as J36TestApi;
  expect(api).not.toBeNull();
  api.setAutoLoop(false);
  await waitFor(() => document.querySelector('[data-testid="hud-mach"]')?.textContent !== '--', 'HUD receives real telemetry');
  return { experience, api, container, renderer };
}

beforeEach(() => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }); document.body.innerHTML = ''; document.body.focus(); });
afterEach(() => {
  for (const item of active.splice(0)) { try { item.experience.dispose(); } catch { /* idempotent */ } item.container.remove(); }
  delete window.__J36_TEST__;
});

describe('integrated FlightExperience runtime (real SimEngine + airframe + environment, jsdom renderer stub)', () => {
  it('boots to a real loop, exposes the canvas slot, fills HUD from FlightRuntimePort and reports honest stats', async () => {
    const { experience, api, container, renderer } = await mountLive();
    expect(experience.store.getState().boot.phase).toBe('ready');
    expect(experience.store.getState().runtimeAvailable).toBe(true);
    expect(experience.store.getState().error).toBeNull();
    expect(window.__J36_TEST__).toBe(api);
    const flight = api.getFlightState();
    expect(flight).not.toBeNull();
    expect(Number.isFinite(flight!.positionWorldM.y)).toBe(true);
    expect(Number.isFinite(flight!.mach)).toBe(true);
    const dom = container.querySelector('[data-testid="hud-mach"]');
    expect(dom?.textContent).toMatch(/^\d\.\d{2}$/);
    expect(container.querySelector('[data-testid="t0"]')).toBeNull();
    expect(container.querySelector('[data-testid="shell-preview-badge"]')).toBeNull();
    expect(container.querySelector('[data-testid="stage-caption"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid="viewport-canvas"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="stage-caption"]')).toBeNull();
    expect(container.textContent).not.toContain('镜头导演端口尚未接入');
    expect(container.querySelector('[data-testid="sim-telemetry-badge"]')?.textContent).toContain('SIM 遥测');
    api.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'help' });
    await waitFor(() => container.querySelector('[data-testid="help-sheet"]') !== null, 'live help sheet');
    expect(container.querySelector('[data-testid="help-sheet"]')?.textContent).not.toContain('界面基座');
    expect(container.querySelector('[data-testid="help-sheet"]')?.textContent).toContain('实装运行态');
    api.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
    api.stepSimulation(60); // real fixed steps give the strip chart more than one sample
    await waitFor(() => !container.querySelector('[data-testid="strip-charts"]')?.textContent?.includes('AWAITING TELEMETRY'), 'real strip chart samples');
    const astat = api.getAirframeStats();
    expect(astat).not.toBeNull();
    expect(astat!.triangles).toBeGreaterThan(0);
    expect(astat!.drawCallEstimate).toBeGreaterThan(0);
    expect(astat!.quality).toBe('high');
    const stats = api.getRenderStats();
    expect(stats.quality).toBe('high');
    expect(stats.drawCalls).toBe(37);
    expect(stats.triangles).toBe(116948);
    expect(stats.geometries).toBe(128);
    expect(stats.textures).toBe(64);
    expect(stats.webglRenderer).toBe('WebGL2');
    expect(stats.pixelRatio).toBe(1);
    expect(Number.isFinite(stats.fpsRolling)).toBe(true);
    expect(stats.visibleStageRectPx.width).toBeGreaterThan(0);
    expect(renderer.disposed).toBe(false);
    expect(flight!.mode).toBe('attract');
    expect(window.__J36_TEST__).toBe(experience.getTestApi());
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    // Attract skip overrides the director without restarting flight.
    expect(experience.store.getState().cameraMode).toBe('cinematic');
    const skip = container.querySelector('[data-testid="skip-intro"]') as HTMLButtonElement | null;
    expect(skip).not.toBeNull();
    await waitFor(() => skip !== null, 'skip intro button');
    skip!.click();
    await waitFor(() => experience.store.getState().cameraMode === 'chase', 'skip intro sets chase');
    expect(api.getFlightState()!.mode).toBe('attract');
  });

  it('runs a real M6 manoeuvre through the fixed-step loop: start, live phase/progress, pause, reset and deterministic entry', async () => {
    const { experience, api } = await mountLive();
    api.dispatch({ type: 'SELECT_MANEUVER', id: 'M6' });
    const sSel = experience.store.getState();
    expect(sSel.mode).toBe('maneuver');
    expect(sSel.lastManeuver.status).toBe('idle');
    expect(api.getManeuverRun()?.status).toBe('idle');
    api.dispatch({ type: 'MANEUVER_START' });
    expect(experience.store.getState().lastManeuver).toMatchObject({ id: 'M6', status: 'running' });
    let flight = api.getFlightState()!;
    expect(flight.mode).toBe('maneuver');
    expect(flight.timeSimS).toBe(0);
    expect(flight.altitudeMSLM).toBeCloseTo(740, 0);
    const startPos = { ...flight.positionWorldM };
    expect(flight.paused).toBe(false);

    flight = api.stepSimulation(180)!;
    expect(flight.timeSimS).toBeCloseTo(1.5, 1);
    expect(flight.stepIndex).toBeGreaterThanOrEqual(179);
    expect(flight.mode).toBe('maneuver');
    const run = api.getManeuverRun()!;
    expect(run.status).toBe('running');
    expect(run.progress01).toBeGreaterThan(0);
    expect(run.maneuverId).toBe('M6');
    expect(Math.hypot(flight.positionWorldM.x - startPos.x, flight.positionWorldM.z - startPos.z)).toBeGreaterThan(0.5);
    await waitFor(() => experience.store.getState().lastManeuver.progress01 > 0, 'store run progress sync');
    expect(experience.store.getState().lastManeuver.phaseId).not.toBeNull();

    api.dispatch({ type: 'SET_PAUSED', paused: true });
    expect(api.getFlightState()!.paused).toBe(true);
    expect(experience.store.getState().lastManeuver.status).toBe('paused');
    api.dispatch({ type: 'SET_PAUSED', paused: false });
    expect(api.getFlightState()!.paused).toBe(false);
    expect(experience.store.getState().lastManeuver.status).toBe('running');

    api.dispatch({ type: 'MANEUVER_RESET' });
    flight = api.getFlightState()!;
    expect(flight.timeSimS).toBe(0);
    expect(flight.stepIndex).toBe(0);
    expect(flight.paused).toBe(true);
    expect(flight.altitudeMSLM).toBeCloseTo(740, 0);
    expect(flight.positionWorldM.z).toBeCloseTo(startPos.z, 1);
    expect(experience.store.getState().lastManeuver.status).toBe('idle');
    expect(experience.store.getState().paused).toBe(true);
    expect(api.getManeuverRun()!.status).toBe('idle');
  });

  it('takes over into assisted manual mode from the keyboard, moves the real flight state, then returns to attract', async () => {
    const { experience, api } = await mountLive();
    document.body.focus();
    const before = api.getFlightState()!;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
    expect(experience.store.getState().mode).toBe('manual');
    await waitFor(() => api.getFlightState()?.mode === 'manual', 'engine manual mode');
    const flightAfter = api.stepSimulation(90)!;
    expect(flightAfter.mode).toBe('manual');
    // Pulling the stick (S) raises pitch compared to the undisturbed attract state.
    expect(flightAfter.pitchRad).toBeGreaterThan(before.pitchRad);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 's', bubbles: true, cancelable: true }));
    expect(flightAfter.timeSimS).toBeGreaterThan(0);
    // R resets from manual to a clean attract scenario via the input manager hook.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
    expect(experience.store.getState().mode).toBe('attract');
    expect(api.getFlightState()!.timeSimS).toBe(0);
    expect(api.getFlightState()!.mode).toBe('attract');
  });

  it('inspection mode pauses physics, produces projected parts/hotspots and exposes gear/surface state changes', async () => {
    const { experience, api, container } = await mountLive();
    api.dispatch({ type: 'SET_MODE', mode: 'inspect' });
    expect(experience.store.getState().mode).toBe('inspect');
    expect(api.getFlightState()!.mode).toBe('inspect');
    expect(api.getFlightState()!.paused).toBe(true);
    const time = api.getFlightState()!.timeSimS;
    api.stepSimulation(5);
    expect(api.getFlightState()!.timeSimS).toBe(time); // inspect never advances
    await sleep(90);
    const canopy = api.projectPart('canopy');
    expect(canopy).not.toBeNull();
    expect(Number.isFinite(canopy!.x) && Number.isFinite(canopy!.y)).toBe(true);
    expect(canopy!.inFrustum).toBe(true);
    const anchor = api.projectAnchor('cg');
    expect(anchor).not.toBeNull();
    expect(anchor!.inFrustum).toBe(true);
    await waitFor(() => container.querySelectorAll('[data-testid^="hotspot-"]').length > 0, 'hotspot buttons');
    const anyHotspot = container.querySelector('[data-testid^="hotspot-"]') as HTMLButtonElement;
    expect(anyHotspot).toBeInTheDocument;
    expect(anyHotspot.getAttribute('aria-label')).toContain('检视部件');
    api.dispatch({ type: 'INSPECT_SET_GEAR', position01: 0.4 });
    api.dispatch({ type: 'INSPECT_SET_CANOPY', open01: 0.8 });
    api.dispatch({ type: 'INSPECT_SET_SURFACE', id: 'elv-l-1', deg: 12 });
    api.dispatch({ type: 'INSPECT_SET_TVC', pitchDeg: 4, yawDeg: -2 });
    const insp = experience.store.getState().inspection;
    expect(insp.gearOverride01).toBe(0.4);
    expect(insp.canopyOpen01).toBe(0.8);
    expect(insp.surfaceOverridesDeg['elv-l-1']).toBe(12);
    expect(insp.tvcPitchOverrideDeg).toBe(4);

    const driver = (experience as ExperienceWithDriver).__j36Driver!;
    expect(driver.getHighlightState().active).toBe(false);
    api.dispatch({ type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    await waitFor(() => driver.getHighlightState().active, 'part highlight active');
    let hl = driver.getHighlightState();
    expect(hl).toMatchObject({ active: true, partId: 'canopy', materialDisposed: false, helperActive: true });
    expect(hl.meshCount).toBeGreaterThan(0);
    api.dispatch({ type: 'SET_EVIDENCE_LENS', mode: 'grade' });
    await waitFor(() => experience.store.getState().evidenceLens === 'grade', 'evidence lens grade');
    expect(driver.getHighlightState()).toMatchObject({ active: true, partId: 'canopy', materialDisposed: false });
    api.dispatch({ type: 'SET_EVIDENCE_LENS', mode: 'off' });
    api.dispatch({ type: 'INSPECT_SELECT_PART', partId: null });
    await waitFor(() => !driver.getHighlightState().active, 'deselect clears highlight');
    expect(driver.getHighlightState()).toMatchObject({ active: false, meshCount: 0, materialDisposed: true, helperActive: false });
    api.dispatch({ type: 'INSPECT_SELECT_PART', partId: 'canopy' });
    await waitFor(() => driver.getHighlightState().active, 'part highlight reacquired');
    api.dispatch({ type: 'SET_MODE', mode: 'attract' });
    await waitFor(() => !driver.getHighlightState().active, 'exit inspect clears highlight');
    expect(experience.store.getState().inspection.gearOverride01).toBeNull();
    expect(api.getFlightState()!.mode).toBe('attract');
  });

  it('environment and quality actions change real state; injected slow frames downgrade adaptively without disabling adaptive mode', async () => {
    const { experience, api } = await mountLive();
    const driver = (experience as ExperienceWithDriver).__j36Driver!;
    // autoLoop=false frames are excluded from the adaptive window.
    await sleep(80);
    expect(driver.getAdaptiveSnapshot()?.sampleCount).toBe(0);
    api.setAutoLoop(true);
    await sleep(180);
    api.setAutoLoop(false);
    await sleep(50);
    const sampled = driver.getAdaptiveSnapshot()!;
    expect(sampled.windowDurationMs).toBeGreaterThan(0);
    await sleep(120);
    expect(driver.getAdaptiveSnapshot()!.windowDurationMs).toBe(sampled.windowDurationMs);
    api.dispatch({ type: 'SET_ENV_FLAGS', patch: { clouds: false, airflow: false } });
    expect(experience.store.getState().envFlags).toMatchObject({ clouds: false, airflow: false });
    api.dispatch({ type: 'SET_SUN_ELEVATION', deg: 55 });
    expect(experience.store.getState().sunElevationDeg).toBe(55);
    api.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(experience.store.getState().reducedMotionEffective).toBe(true);
    api.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'full' });
    expect(experience.store.getState().reducedMotionEffective).toBe(false);
    api.dispatch({ type: 'SET_QUALITY', quality: 'medium' });
    expect(experience.store.getState().quality).toBe('medium');
    expect(experience.store.getState().adaptiveQuality).toBe(false);
    expect(api.getRenderStats().quality).toBe('medium');
    // A manual tier choice disables adaptive; re-enable then feed real frame durations.
    api.dispatch({ type: 'SET_QUALITY', quality: 'high' });
    expect(experience.store.getState().adaptiveQuality).toBe(false);
    api.dispatch({ type: 'SET_ADAPTIVE_QUALITY', enabled: true });
    api.injectFrameDurations(Array(120).fill(0.04)); // 4.8 s: window triggers high→medium, cooldown blocks low
    expect(experience.store.getState().quality).toBe('medium');
    expect(experience.store.getState().adaptiveQuality).toBe(true);
    api.injectFrameDurations(Array(240).fill(0.04)); // +9.6 s: the ≥8 s cooldown has elapsed → low
    expect(experience.store.getState().quality).toBe('low');
    expect(experience.store.getState().adaptiveQuality).toBe(true);
    expect(api.getRenderStats().quality).toBe('low');
    api.stepSimulation(1);
    expect(Number.isFinite(api.getFlightState()!.mach)).toBe(true);
  });

  it('shows a readable FAULT overlay for the injected error and recovers via the real reset-flight callback', async () => {
    const { experience, api, container } = await mountLive();
    api.triggerErrorForTest();
    expect(experience.store.getState().error?.code).toBe('unknown');
    expect(experience.store.getState().paused).toBe(true);
    await waitFor(() => container.querySelector('[data-testid="error-overlay"]') !== null, 'error overlay');
    const resetButton = container.querySelector('[data-testid="error-reset-flight"]') as HTMLButtonElement;
    expect(resetButton).not.toBeNull();
    resetButton.click();
    await waitFor(() => experience.store.getState().error === null, 'error cleared');
    expect(experience.store.getState().mode).toBe('attract');
    expect(api.getFlightState()!.mode).toBe('attract');
    expect(api.getFlightState()!.timeSimS).toBe(0);
    await waitFor(() => container.querySelector('[data-testid="error-overlay"]') === null, 'error overlay removed');
    expect(container.querySelector('[data-testid="loading-overlay"]')).toBeNull();
  });

  it('weather selection updates the UI readout, app state and real sim wind field', async () => {
    const { experience, api, container } = await mountLive();
    expect(experience.store.getState().weather).toBe('partly-cloudy');
    const before = api.getFlightState()!.wind.turbulenceIntensity;
    const storm = container.querySelector('[data-testid="weather-storm"]') as HTMLButtonElement;
    expect(storm).not.toBeNull();
    storm.click();
    expect(experience.store.getState().weather).toBe('storm');
    expect(experience.store.getState().wind).toMatchObject({ prevailingEastMps: 22, prevailingNorthMps: 12, turbulence: 0.65 });
    await waitFor(() => container.querySelector('[data-testid="weather-active-label"]')?.textContent === '雷暴', 'storm readout');
    expect(container.querySelector('[data-testid="weather-storm"]')?.getAttribute('aria-pressed')).toBe('true');
    api.stepSimulation(20);
    const flight = api.getFlightState()!;
    expect(flight.wind.turbulenceIntensity).toBeCloseTo(0.65, 6);
    expect(flight.wind.turbulenceIntensity).toBeGreaterThan(before);
    expect(Number.isFinite(flight.mach)).toBe(true);
    const snow = container.querySelector('[data-testid="weather-snow"]') as HTMLButtonElement;
    snow.click();
    expect(experience.store.getState().weather).toBe('snow');
    api.stepSimulation(5);
    expect(api.getFlightState()!.wind.turbulenceIntensity).toBeCloseTo(0.22, 6);
    await waitFor(() => container.querySelector('[data-testid="weather-active-label"]')?.textContent === '降雪', 'snow readout');
    expect(container.querySelector('[data-testid="weather-readout"]')?.textContent).toContain('中雪');
  });


  it('reports the FR-040 boot completion weights in order 0.05 / 0.40 / 0.70 / 0.95 / 1.0', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const renderer = fakeRenderer();
    const experience = mountFlightExperience({
      container,
      __testDeps: { createRenderer: () => renderer as unknown as THREE.WebGLRenderer },
    });
    active.push({ experience, container, renderer });
    const history: Array<{ phase: string; progress: number }> = [];
    const unsubscribe = experience.store.subscribe((state) => {
      const last = history[history.length - 1];
      if (!last || last.phase !== state.boot.phase || last.progress !== state.boot.progress01) {
        history.push({ phase: state.boot.phase, progress: state.boot.progress01 });
      }
    });
    const api = experience.getTestApi() as J36TestApi;
    await experience.start();
    unsubscribe();
    api.setAutoLoop(false);
    const finalByPhase: Record<string, number> = {};
    for (const item of history) finalByPhase[item.phase] = item.progress;
    expect(finalByPhase.boot).toBe(0.05);
    expect(finalByPhase['building-airframe']).toBe(0.40);
    expect(finalByPhase['building-world']).toBe(0.70);
    expect(finalByPhase['compiling-shaders']).toBe(0.95);
    expect(finalByPhase['warming-up']).toBe(1.0);
    expect(finalByPhase.ready).toBe(1.0);
    expect([...new Set(history.map((item) => item.progress))]).toEqual([0.05, 0.40, 0.70, 0.95, 1.0]);
    expect(history.filter((item) => item.phase === 'warming-up').at(-1)).toMatchObject({ progress: 1.0 });
  });

  it('disposes idempotently, removes global hooks/canvas and frees the renderer', async () => {
    const { experience, api, container, renderer } = await mountLive();
    expect(window.__J36_TEST__).toBe(api);
    experience.dispose();
    experience.dispose();
    expect(container.querySelector('[data-testid="app-root"]')).toBeNull();
    expect(renderer.disposed).toBe(true);
    expect(window.__J36_TEST__).toBeUndefined();
    expect(experience.getTestApi()).toBeNull();
    const snapshot = JSON.stringify(experience.store.getState());
    await sleep(60);
    expect(JSON.stringify(experience.store.getState())).toBe(snapshot);
  });
});
