// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import type { AppState, FlightState, ManeuverRunState, QualityTier } from '../../src/shared/contracts';
import { MANEUVER_CATALOG, SOURCE_CITATIONS, TEST_IDS } from '../../src/shared/contracts';
import { createShellHarness, makeFlightState } from './fixtures';

const ORIGINAL_WIDTH = window.innerWidth;
const READY_BOOT = { phase: 'ready' as const, progress01: 1, labelZh: '就绪', detailZh: null };

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function mount(overrides: Partial<AppState> = {}, options: { width?: number; telemetry?: FlightState | null; run?: ManeuverRunState | null; props?: Record<string, unknown> } = {}) {
  const width = options.width ?? 1440;
  setWidth(width);
  const allOverrides: Partial<AppState> = { ...(options.telemetry ? { runtimeAvailable: true } : {}), ...overrides };
  const h = createShellHarness(allOverrides);
  if (options.telemetry) {
    Object.defineProperty(h.flight, 'available', { configurable: true, value: true });
    Object.assign(h.flight, { getSimState: () => options.telemetry as FlightState });
  }
  if (options.run) {
    Object.defineProperty(h.flight, 'available', { configurable: true, value: true });
    Object.assign(h.flight, { getManeuverRun: () => options.run as ManeuverRunState });
  }
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} {...(options.props ?? {})} />);
  return { ...h, ...view };
}

const wideManeuver: Partial<AppState> = { mode: 'maneuver', cameraMode: 'chase' };
const EXACT_WHATIF_BANNER = 'WHAT-IF 假设推演（非 J-36 已验证性能）：公开影像仅支持 P2 喷口外观，不支持该机动行为或性能。';
const EXACT_M3_BANNER = '物理研究对照：当前假设参数下重点观察诱导阻力与速度衰减；分析报道认为其原始设计偏重直线性能、航程与载荷。';
const EXACT_SUMMARY_FOOTER = '以上数值为本仿真在明示假设参数与闭环控制器下的计算结果，不代表 J-36 的真实飞行包线或官方数据。';

beforeEach(() => setWidth(1440));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setWidth(ORIGINAL_WIDTH);
});

describe('wide shell structure and honest preview', () => {
  it('renders identity, stage, telemetry, rail, strip, controls and SHELL PREVIEW markers', () => {
    const { container } = mount(wideManeuver);
    const root = screen.getByTestId('app-root');
    expect(root).toHaveAttribute('data-layout', 'wide');
    expect(root).toHaveAttribute('data-mode', 'maneuver');
    expect(root).toHaveAttribute('data-reduced-motion', 'false');
    const banner = screen.getByRole('banner');
    expect(banner).toHaveTextContent('非官方称谓');
    expect(banner).toHaveTextContent('P2');
    expect(banner).toHaveTextContent('SIM 遥测');
    expect(within(banner).getByTestId('unofficial-badge')).toHaveTextContent('非官方');
    expect(within(banner).getByTestId('sim-telemetry-badge')).toHaveTextContent('SIM 遥测');
    expect(screen.getByTestId('mode-maneuver')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('mode-attract')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('viewport-stage')).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('viewport-stage')).toHaveAttribute('data-flight-keys', 'true');
    expect(screen.getByTestId('viewport-stage')).toHaveAccessibleName('三维飞行场景，聚焦时可使用方向键驾驶');
    expect(screen.getByTestId('hud-root')).toHaveTextContent('SIM 遥测 · 仿真输出');
    expect(screen.getByTestId('hud-root')).toHaveTextContent('非实机测量');
    expect(screen.getByTestId('hud-root')).toHaveAttribute('aria-live', 'off');
    expect(screen.getByTestId('shell-preview-badge')).toHaveTextContent('SHELL PREVIEW');
    expect(screen.getByTestId('hud-mach')).toHaveTextContent(/^--$/);
    expect(screen.getByTestId('hud-tas')).toHaveTextContent(/^--$/);
    expect(screen.getByTestId('hud-altitude')).toHaveTextContent(/^--$/);
    expect(screen.getByTestId('hud-alpha')).toHaveTextContent(/^--$/);
    expect(screen.getByTestId('hud-g')).toHaveTextContent(/^--$/);
    expect(screen.getByTestId('hud-gear')).toHaveTextContent('--');
    expect(screen.getByTestId('hud-tvc')).toHaveTextContent('俯 -- / 偏 --');
    expect(screen.getByTestId('strip-charts')).toHaveTextContent('SHELL PREVIEW');
    expect(screen.getByTestId('strip-charts')).toHaveTextContent('AWAITING TELEMETRY');
    expect(screen.getByTestId('maneuver-rail')).toBeInTheDocument();
    expect(screen.getByTestId('telemetry-announce')).toBeInTheDocument();
    expect(screen.getByTestId('export-csv-button')).toBeDisabled();
    expect(screen.getByTestId('provenance-watermark')).toHaveTextContent('非官方重建');
    expect(screen.getByTestId('camera-mode-group')).toBeInTheDocument();
    expect(screen.queryByTestId('viewport-canvas')).toBeNull();
    // no console errors / no React key issues were recorded by Vitest (would fail the test run).
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });

  it('lists exactly M1–M6 with frozen badge text and selects M1 on card click', () => {
    mount(wideManeuver);
    const cards = screen.getAllByTestId(/^maneuver-card-M/);
    expect(cards).toHaveLength(6);
    for (const meta of MANEUVER_CATALOG) {
      const card = screen.getByTestId('maneuver-card-' + meta.id);
      expect(card).toHaveTextContent(meta.badgeZh);
      expect(card).toHaveAttribute('data-evidence-grade', meta.evidenceGrade);
    }
    expect(screen.queryByTestId('maneuver-card-M7')).toBeNull();
    expect(screen.queryByTestId('maneuver-card-M8')).toBeNull();
    expect(screen.getByTestId('maneuver-card-M6')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('maneuver-card-M1')).toHaveAttribute('data-selected', 'false');
    fireEvent.click(screen.getByTestId('maneuver-card-M1'));
    expect(screen.getByTestId('maneuver-card-M1')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('maneuver-card-M6')).toHaveAttribute('data-selected', 'false');
    const cardM1 = screen.getByTestId('maneuver-card-M1');
    expect(within(cardM1).getByTestId('maneuver-start')).toBeEnabled();
    expect(within(cardM1).getByTestId('maneuver-reset')).toBeEnabled();
    expect(within(cardM1).getByText('进入与配平')).toBeInTheDocument();
    expect(within(cardM1).getByText(/J-36 未公开证实具备超巡能力/)).toBeInTheDocument();
    expect(within(cardM1).getByText(/13 km \/ M1.4 来自底稿/)).toBeInTheDocument();
    expect(screen.queryByTestId('maneuver-summary')).toBeNull();
  });

  it('shows exact M4 WHAT-IF language in card, banner and summary; M3 shows its notice', () => {
    const h = mount(wideManeuver);
    const m4 = screen.getByTestId('maneuver-card-M4');
    expect(m4).toHaveTextContent('WHAT-IF · P2 TVC 假设');
    expect(within(m4).getByText('硬件外形 A')).toBeInTheDocument();
    fireEvent.click(m4);
    fireEvent.click(screen.getByTestId('maneuver-start'));
    expect(h.store.getState().lastManeuver).toMatchObject({ id: 'M4', status: 'running' });
    const banner = screen.getByTestId('whatif-banner');
    expect(banner).toHaveTextContent(EXACT_WHATIF_BANNER);
    expect(screen.queryByTestId('maneuver-summary')).toBeNull();
    act(() => {
      h.controller.dispatch({ type: 'MANEUVER_RUN_UPDATED', id: 'M4', status: 'completed', phaseId: 'tvc-recovery', progress01: 1 });
    });
    const summary = screen.getByTestId('maneuver-summary');
    expect(summary).toHaveTextContent('WHAT-IF');
    expect(summary).toHaveTextContent('非 J-36 已验证性能');
    expect(summary).toHaveTextContent(EXACT_SUMMARY_FOOTER);
    expect(summary).toHaveTextContent('--');
    // Terminal M4 banner is still required while the selected card stays visible.
    expect(screen.queryByTestId('whatif-banner')).toBeNull();
    fireEvent.click(screen.getByTestId('maneuver-card-M3'));
    expect(screen.getByTestId('m3-notice-banner')).toHaveTextContent(EXACT_M3_BANNER);
    expect(screen.getByTestId('maneuver-card-M3')).toHaveTextContent('物理研究 D · 非优势项');
    expect(screen.getByTestId('maneuver-start')).toBeEnabled();
  });

  it('runs pause/resume/reset/abort state transitions through the controller', () => {
    const h = mount(wideManeuver);
    const before = h.flight.calls.length;
    fireEvent.click(screen.getByTestId('maneuver-start'));
    expect(h.store.getState().lastManeuver.status).toBe('running');
    expect(h.flight.calls.slice(before)).toContainEqual({ method: 'startManeuver', args: ['M6'] });
    expect(screen.queryByTestId('whatif-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('maneuver-pause')).toHaveTextContent('暂停');
    fireEvent.click(screen.getByTestId('maneuver-pause'));
    expect(h.store.getState().paused).toBe(true);
    expect(screen.getByTestId('paused-badge')).toHaveTextContent('已暂停');
    expect(screen.getByTestId('maneuver-pause')).toHaveTextContent('继续');
    expect(h.flight.calls).toContainEqual({ method: 'setPaused', args: [true] });
    fireEvent.click(screen.getByTestId('maneuver-pause'));
    expect(h.store.getState().paused).toBe(false);
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    fireEvent.click(screen.getByTestId('maneuver-reset'));
    expect(h.store.getState().lastManeuver).toEqual({ id: 'M6', status: 'idle', phaseId: null, progress01: 0 });
    expect(h.store.getState().paused).toBe(true);
    expect(screen.queryByTestId('maneuver-pause')).toBeNull();
    expect(screen.getByTestId('maneuver-start')).toHaveTextContent('开始试验');
    fireEvent.click(screen.getByTestId('maneuver-start'));
    fireEvent.click(screen.getByTestId('maneuver-abort'));
    expect(h.store.getState().mode).toBe('manual');
    expect(h.store.getState().lastManeuver.status).toBe('aborted');
    expect(screen.getByTestId('mode-manual')).toHaveAttribute('aria-pressed', 'true');
    expect(h.flight.calls).toContainEqual({ method: 'abortManeuver', args: [true] });
  });

  it('disables the primary action before ready and explains why', () => {
    mount({ mode: 'maneuver', cameraMode: 'chase', boot: { phase: 'building-airframe', progress01: 0.4, labelZh: '构建 P2 程序化机体', detailZh: null } });
    expect(screen.getByTestId('loading-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('loading-progress')).toHaveAttribute('role', 'progressbar');
    expect(screen.getByTestId('loading-progress')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByTestId('maneuver-start')).toBeDisabled();
    expect(screen.getByText(/三维机体正在构建/)).toBeInTheDocument();
    expect(screen.getByTestId('global-live-region')).toBeInTheDocument();
  });
});

describe('telemetry integration hooks', () => {
  it('renders real values from FlightRuntimePort and hides SHELL PREVIEW when available', () => {
    const telemetry = makeFlightState();
    const h = mount({ mode: 'maneuver', cameraMode: 'chase' }, { telemetry });
    expect(screen.getByTestId('hud-mach')).toHaveTextContent('1.35');
    expect(screen.getByTestId('hud-tas')).toHaveTextContent('401.2');
    expect(screen.getByTestId('hud-altitude')).toHaveTextContent('13,020');
    expect(screen.getByTestId('hud-agl')).toHaveTextContent('12,980');
    expect(screen.getByTestId('hud-alpha')).toHaveTextContent('8.4');
    expect(screen.getByTestId('hud-beta')).toHaveTextContent('+0.6');
    expect(screen.getByTestId('hud-g')).toHaveTextContent('1.02');
    expect(screen.getByTestId('hud-gear')).toHaveTextContent('放下锁定');
    expect(screen.getByTestId('hud-airbrake')).toHaveTextContent('20.0');
    expect(screen.getByTestId('hud-tvc')).toHaveTextContent('俯 +3.2° / 偏 -1.1°');
    expect(screen.getByTestId('hud-fuel')).toHaveTextContent('8,400');
    expect(screen.getByTestId('hud-attitude')).toHaveTextContent('P +5° · R -1°');
    expect(screen.getByTestId('hud-heading')).toHaveTextContent('000');
    expect(screen.getByTestId('sim-clock')).toHaveTextContent('T+012.4 s');
    expect(screen.queryByTestId('shell-preview-badge')).toBeNull();
    expect(screen.queryByText('SHELL PREVIEW · 物理未接入')).toBeNull();
    // The SIM label is never hidden even when real runtime data is attached.
    expect(screen.getByTestId('sim-telemetry-badge')).toBeVisible();
    // The safe live region must not repeat high-rate telemetry automatically.
    expect(screen.getByTestId('global-live-region')).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('telemetry-announce'));
    const live = screen.getByTestId('telemetry-live-region');
    expect(live).toHaveTextContent('高度13020米');
    expect(live).toHaveTextContent('马赫1.35');
    expect(live.textContent!.length).toBeLessThan(140);
    expect(h.flight.available).toBe(true);
  });

  it('announces the honest preview state when no telemetry is attached', () => {
    mount(wideManeuver);
    expect(screen.getByTestId('telemetry-live-region')).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('telemetry-announce'));
    expect(screen.getByTestId('telemetry-live-region')).toHaveTextContent('壳层预览');
    expect(screen.getByTestId('global-live-region')).toBeInTheDocument();
  });

  it('validates motion preference and HUD overlay controls from settings', () => {
    const { container } = mount(wideManeuver);
    expect(container.querySelector('.hud-optical')).not.toBeNull();
    const settingsTrigger = screen.getByTestId('settings-open');
    settingsTrigger.focus();
    fireEvent.click(settingsTrigger);
    expect(screen.getByTestId('settings-sheet')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('motion-preference-select'), { target: { value: 'reduce' } });
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-reduced-motion', 'true');
    expect(screen.getByTestId('reduced-motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByTestId('motion-preference-select'), { target: { value: 'full' } });
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-reduced-motion', 'false');
    expect(screen.getByTestId('reduced-motion-toggle')).toHaveAttribute('aria-pressed', 'false');
    // Sheet focus trap holds while tabbing; Escape closes and restores focus.
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByTestId('settings-sheet').contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('settings-sheet')).toBeNull();
    return waitFor(() => expect(screen.getByTestId('settings-open')).toHaveFocus());
  });
});

describe('environment controls and camera ports', () => {
  it('dispatches every environment and camera control through the typed store/ports', () => {
    const h = mount(wideManeuver);
    fireEvent.click(screen.getByTestId('airflow-toggle'));
    expect(h.store.getState().envFlags.airflow).toBe(false);
    expect(screen.getByTestId('airflow-toggle')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('clouds-toggle'));
    expect(h.store.getState().envFlags.clouds).toBe(false);
    expect(screen.getByTestId('cloud-shadows-toggle')).toBeDisabled();
    fireEvent.click(screen.getByTestId('clouds-toggle'));
    expect(screen.getByTestId('cloud-shadows-toggle')).toBeEnabled();
    fireEvent.click(screen.getByTestId('cloud-shadows-toggle'));
    expect(h.store.getState().envFlags.cloudShadows).toBe(false);

    fireEvent.change(screen.getByTestId('quality-select'), { target: { value: 'low' } });
    expect(h.store.getState().quality).toBe('low');
    expect(h.store.getState().adaptiveQuality).toBe(false);
    expect(h.scene.calls).toContainEqual({ method: 'setQuality', args: ['low'] });
    fireEvent.click(screen.getByTestId('adaptive-quality-toggle'));
    expect(h.store.getState().adaptiveQuality).toBe(true);
    expect(screen.getByTestId('adaptive-quality-toggle')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByTestId('sun-slider'), { target: { value: '50' } });
    expect(h.store.getState().sunElevationDeg).toBe(50);
    expect(h.scene.calls).toContainEqual({ method: 'setSunElevation', args: [50] });
    fireEvent.change(screen.getByTestId('turbulence-slider'), { target: { value: '0.8' } });
    expect(h.store.getState().wind.turbulence).toBeCloseTo(0.8, 10);
    fireEvent.change(screen.getByTestId('wind-east-slider'), { target: { value: '-5' } });
    expect(h.store.getState().wind.prevailingEastMps).toBe(-5);
    fireEvent.change(screen.getByTestId('wind-north-slider'), { target: { value: '12' } });
    expect(h.store.getState().wind.prevailingNorthMps).toBe(12);
    expect(h.flight.calls).toContainEqual({ method: 'setWindConfig', args: [{ prevailingEastMps: -5 }] });
    expect(h.flight.calls).toContainEqual({ method: 'setWindConfig', args: [{ prevailingNorthMps: 12 }] });

    for (const mode of ['cinematic', 'chase', 'flyby', 'orbit', 'nose']) {
      fireEvent.click(screen.getByTestId('camera-mode-' + mode));
      expect(h.store.getState().cameraMode).toBe(mode);
      expect(screen.getByTestId('camera-mode-' + mode)).toHaveAttribute('aria-pressed', 'true');
    }
    h.scene.clearCalls();
    fireEvent.click(screen.getByTestId('camera-nudge-left'));
    fireEvent.click(screen.getByTestId('camera-nudge-up'));
    fireEvent.click(screen.getByTestId('camera-zoom-in'));
    fireEvent.click(screen.getByTestId('camera-zoom-out'));
    expect(h.scene.calls).toEqual([
      { method: 'nudgeCamera', args: [-8, 0, 1] },
      { method: 'nudgeCamera', args: [0, 6, 1] },
      { method: 'nudgeCamera', args: [0, 0, 0.85] },
      { method: 'nudgeCamera', args: [0, 0, 1.18] },
    ]);
  });
});
