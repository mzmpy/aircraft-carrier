// @vitest-environment jsdom
import '../ui/setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import { mountFlightExperience, type MountFlightExperienceOptions } from '../../src/app/orchestrator';
import { PART_PROVENANCE, SOURCE_CITATIONS, TEST_IDS } from '../../src/shared/contracts';
import type { FlightExperience, J36TestApi } from '../../src/shared/contracts';

const active: Array<{ experience: FlightExperience; container: HTMLElement; renderer: FakeRenderer }> = [];

interface FakeRenderer {
  domElement: HTMLCanvasElement | null;
  capabilities: { isWebGL2: boolean };
  info: { render: { calls: number; triangles: number }; memory: { geometries: number; textures: number } };
  shadowMap: { enabled: boolean; type: number };
  toneMapping: number; toneMappingExposure: number; outputColorSpace: string;
  pixelRatio: number; width: number; height: number; disposed: boolean; contextLost: boolean;
  setPixelRatio(v: number): void; getPixelRatio(): number; setSize(w: number, h: number): void;
  render(): void; dispose(): void; forceContextLoss(): void; compileAsync(): Promise<void>;
}
function fakeRenderer(): FakeRenderer {
  return {
    domElement: null, capabilities: { isWebGL2: true },
    info: { render: { calls: 37, triangles: 116948 }, memory: { geometries: 128, textures: 64 } },
    shadowMap: { enabled: false, type: 0 }, toneMapping: 0, toneMappingExposure: 1, outputColorSpace: '',
    pixelRatio: 1, width: 0, height: 0, disposed: false, contextLost: false,
    setPixelRatio(v) { this.pixelRatio = v; }, getPixelRatio() { return this.pixelRatio; },
    setSize(w, h) { this.width = w; this.height = h; },
    render() {},
    async compileAsync() {},
    dispose() { this.disposed = true; }, forceContextLoss() { this.contextLost = true; },
  };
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
  api.setAutoLoop(false);
  await waitFor(() => document.querySelector('[data-testid="hud-mach"]')?.textContent !== '--');
  return { experience, api, container, renderer };
}
const q = (c: HTMLElement, id: string) => c.querySelector('[data-testid="' + id + '"]') as HTMLElement | null;

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });
  document.body.innerHTML = '';
  document.body.focus();
});
afterEach(() => {
  for (const item of active.splice(0)) { try { item.experience.dispose(); } catch { /* idempotent */ } item.container.remove(); }
  delete window.__J36_TEST__;
});

describe('QA independent must-have user journeys (jsdom + real lane modules, injected renderer stub)', () => {
  it('boots into a live cinematic attract and skips intro without touching flight state', async () => {
    const { experience, api, container } = await mountLive();
    expect(experience.store.getState().boot.phase).toBe('ready');
    expect(q(container, TEST_IDS.unofficialBadge)?.textContent).toContain('非官方');
    expect(q(container, TEST_IDS.simTelemetryBadge)?.textContent).toContain('SIM 遥测');
    expect(q(container, TEST_IDS.shellPreviewBadge)).toBeNull();
    expect(experience.store.getState().cameraMode).toBe('cinematic');
    const before = api.getFlightState();
    fireEvent.click(q(container, TEST_IDS.skipIntro)!);
    expect(experience.store.getState().cameraMode).toBe('chase');
    expect(api.getFlightState()!.positionWorldM).toEqual(before!.positionWorldM);
    expect(api.getFlightState()!.mode).toBe('attract');
    for (const expected of ['flyby', 'orbit', 'nose', 'cinematic']) {
      fireEvent.keyDown(document.body, { key: 'c' });
      expect(experience.store.getState().cameraMode).toBe(expected);
    }
  });

  it('completes M6 select/start/pause/reset/abort + inspection + help/Esc journey', async () => {
    const { api, container } = await mountLive();
    const skip = q(container, TEST_IDS.skipLink)!;
    expect(skip.getAttribute('href')).toBe('#flight-controls');
    expect(container.querySelector('#flight-controls')).not.toBeNull();
    fireEvent.click(q(container, TEST_IDS.modeManeuver)!);
    expect(api.getAppState().mode).toBe('maneuver');
    const card = q(container, 'maneuver-card-M6')!;
    expect(card.textContent).toContain('影像支持 A · 参数为仿真');
    expect(q(container, 'maneuver-card-M7')).toBeNull();
    fireEvent.click(card.querySelector('button') ?? card);
    expect(api.getAppState().selectedManeuverId).toBe('M6');
    fireEvent.click(q(container, TEST_IDS.maneuverStart)!);
    expect(api.getFlightState()!.mode).toBe('maneuver');
    expect(api.getManeuverRun()?.status).toBe('running');
    api.stepSimulation(3000);
    const live = api.getFlightState()!;
    expect(live.airspeedMps).toBeGreaterThan(20);
    expect(q(container, TEST_IDS.hudMach)?.textContent).not.toBe('--');
    expect(q(container, TEST_IDS.hudTas)?.textContent).toMatch(/\d/);
    expect(q(container, TEST_IDS.hudAlpha)?.parentElement?.textContent).toMatch(/°/);
    expect(q(container, TEST_IDS.hudG)?.parentElement?.textContent).toMatch(/g/);
    fireEvent.click(q(container, TEST_IDS.maneuverPause)!);
    expect(api.getFlightState()!.paused).toBe(true);
    fireEvent.click(q(container, TEST_IDS.maneuverReset)!);
    expect(api.getFlightState()!.timeSimS).toBe(0);
    expect(api.getFlightState()!.paused).toBe(true);
    fireEvent.click(q(container, TEST_IDS.maneuverStart)!);
    api.stepSimulation(120);
    fireEvent.click(q(container, TEST_IDS.maneuverAbort)!);
    expect(['manual', 'attract']).toContain(api.getFlightState()!.mode);
    fireEvent.click(q(container, TEST_IDS.modeInspect)!);
    expect(api.getAppState().paused).toBe(true);
    const partBtn = q(container, 'part-option-canopy')!;
    expect(partBtn).not.toBeNull();
    fireEvent.click(partBtn);
    expect(container.textContent).toContain(PART_PROVENANCE.canopy.uncertaintyZh.slice(0, 12));
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(api.getAppState().evidenceLens).toBe('grade');
    expect(container.querySelector('[aria-label="证据透视图例"]')).not.toBeNull();
    fireEvent.click(q(container, TEST_IDS.modeAttract)!);
    expect(api.getAppState().inspection.gearOverride01).toBeNull();
    expect(Object.keys(api.getAppState().inspection.surfaceOverridesDeg)).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(api.getAppState().evidenceLens).toBe('off');
    fireEvent.keyDown(document.body, { key: 'h' });
    expect(q(container, TEST_IDS.helpSheet)).not.toBeNull();
    expect(q(container, TEST_IDS.helpSheet)?.textContent).toContain('实装运行态');
    fireEvent.keyDown(q(container, TEST_IDS.helpSheet)!, { key: 'Escape' });
    expect(q(container, TEST_IDS.helpSheet)).toBeNull();
  });

  it('takes over into assisted manual flight via real keyboard, holds throttle, freezes on P and resets on R', async () => {
    const { api, container } = await mountLive();
    const s0 = api.getFlightState()!;
    fireEvent.keyDown(document.body, { key: 's' });
    await waitFor(() => api.getAppState().mode === 'manual');
    api.stepSimulation(120);
    const s1 = api.getFlightState()!;
    expect(s1.pitchRad).toBeGreaterThan(s0.pitchRad);
    expect(q(container, TEST_IDS.hudMach)?.textContent).not.toBe('--');
    fireEvent.keyUp(document.body, { key: 's' });
    api.stepSimulation(60);
    fireEvent.keyDown(document.body, { key: '=' });
    api.stepSimulation(120);
    fireEvent.keyUp(document.body, { key: '=' });
    expect(api.getFlightState()!.throttle01).toBeGreaterThan(0.7);
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(api.getAppState().paused).toBe(true);
    expect(api.getFlightState()!.paused).toBe(true);
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(api.getAppState().paused).toBe(false);
    fireEvent.keyDown(document.body, { key: 'r' });
    expect(api.getFlightState()!.timeSimS).toBe(0);
    expect(api.getFlightState()!.stepIndex).toBe(0);
  });

  it('drives environment/quality controls and adaptive downgrade through real state', async () => {
    const { api, container } = await mountLive();
    fireEvent.change(q(container, TEST_IDS.sunSlider)!, { target: { value: '-2' } });
    expect(api.getAppState().sunElevationDeg).toBe(-2);
    fireEvent.click(q(container, TEST_IDS.airflowToggle)!);
    expect(api.getAppState().envFlags.airflow).toBe(false);
    fireEvent.change(q(container, TEST_IDS.qualitySelect)!, { target: { value: 'low' } });
    expect(api.getAppState().quality).toBe('low');
    expect(api.getAppState().adaptiveQuality).toBe(false);
    fireEvent.click(q(container, TEST_IDS.adaptiveQualityToggle)!);
    expect(api.getAppState().adaptiveQuality).toBe(true);
    api.injectFrameDurations(Array(180).fill(0.04));
    expect(['low', 'medium']).toContain(api.getAppState().quality);
    expect(api.getAppState().adaptiveQuality).toBe(true);
  });

  it('exposes the full source ledger, bilingual disclaimers and 15 usable links', async () => {
    const { container } = await mountLive();
    fireEvent.click(q(container, TEST_IDS.sourcesOpen)!);
    const sheet = q(container, TEST_IDS.sourcesSheet)!;
    expect(sheet).not.toBeNull();
    expect(sheet.textContent).toContain('Unofficial reconstruction based on publicly available imagery and reporting.');
    expect(sheet.textContent).toContain('±5–8%');
    const anchors = Array.from(sheet.querySelectorAll('a[href^="https://"]'));
    expect(anchors.length).toBeGreaterThanOrEqual(15);
    for (const a of anchors) {
      expect(a.getAttribute('rel')).toContain('noopener');
      expect(a.getAttribute('rel')).toContain('noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
    }
    for (const s of SOURCE_CITATIONS) {
      expect(sheet.querySelector('[data-testid="source-' + s.id + '"]')).not.toBeNull();
      expect(sheet.innerHTML).toContain(s.url);
    }
    expect(q(sheet, TEST_IDS.sizeConflict)).not.toBeNull();
  });

  it('honours reduced-motion preference and reports telemetry once on demand', async () => {
    const { api, container } = await mountLive();
    api.dispatch({ type: 'SET_MOTION_PREFERENCE', preference: 'reduce' });
    expect(api.getAppState().reducedMotionEffective).toBe(true);
    await waitFor(() => container.querySelector('[data-testid="app-root"][data-reduced-motion="true"]') !== null);
    expect(q(container, TEST_IDS.hudRoot)?.getAttribute('aria-live')).not.toBe('polite');
    fireEvent.click(q(container, TEST_IDS.telemetryAnnounceButton)!);
    expect(q(container, TEST_IDS.telemetryLiveRegion)?.textContent).toMatch(/Mach|m\/s|高度|迎角|过载/);
  });

  it('shows a readable error fallback with inline SVG and recovers via reset-flight', async () => {
    const { api, container } = await mountLive();
    api.triggerErrorForTest();
    await waitFor(() => q(container, TEST_IDS.errorOverlay) !== null);
    expect(q(container, TEST_IDS.errorBlueprintSvg)).not.toBeNull();
    fireEvent.click(q(container, TEST_IDS.sourcesOpen)!);
    expect(q(container, TEST_IDS.sourcesSheet)).not.toBeNull();
    api.dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
    fireEvent.click(q(container, TEST_IDS.errorResetFlight)!);
    await waitFor(() => q(container, TEST_IDS.errorOverlay) === null);
    expect(api.getAppState().error).toBeNull();
  });

  it('shows webgl-unavailable error panel instead of white screen when WebGL2 context is missing', async () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const experience = mountFlightExperience({ container });
    active.push({ experience, container, renderer: fakeRenderer() });
    await experience.start();
    await waitFor(() => q(container, TEST_IDS.errorOverlay) !== null);
    const webglText = q(container, TEST_IDS.errorOverlay)?.textContent ?? '';
    expect(webglText).toContain('当前环境无法启用三维加速');
    expect(webglText).toContain('可恢复是');
    expect(webglText).not.toContain('可恢复否');
    expect(webglText).toContain('重新载入页面');
    expect(q(container, TEST_IDS.errorBlueprintSvg)).not.toBeNull();
    HTMLCanvasElement.prototype.getContext = origGetContext;
    fireEvent.click(q(container, TEST_IDS.sourcesOpen)!);
    expect(q(container, TEST_IDS.sourcesSheet)).not.toBeNull();
  });
});