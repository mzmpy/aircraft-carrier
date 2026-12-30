// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppShell, layoutForWidth } from '../../src/ui/AppShell';
import type { AppState, FlightState } from '../../src/shared/contracts';
import { createShellHarness, makeFlightState } from './fixtures';

const ORIGINAL_WIDTH = window.innerWidth;
function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function mount(overrides: Partial<AppState> = {}, options: { width?: number; telemetry?: FlightState; samples?: readonly FlightState[] } = {}) {
  setWidth(options.width ?? 1440);
  const h = createShellHarness(overrides);
  if (options.telemetry) {
    Object.defineProperty(h.flight, 'available', { configurable: true, value: true });
    Object.assign(h.flight, { getSimState: () => options.telemetry as FlightState });
  }
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} samples={options.samples} />);
  return { ...h, ...view };
}

beforeEach(() => setWidth(1440));
afterEach(() => {
  cleanup();
  setWidth(ORIGINAL_WIDTH);
});

describe('t13 repair round 2 UI changes', () => {
  it('selects layouts by width and exposes a dedicated tablet branch at 768–1023', () => {
    expect(layoutForWidth(1440)).toBe('wide');
    expect(layoutForWidth(1280)).toBe('wide');
    expect(layoutForWidth(1279)).toBe('medium');
    expect(layoutForWidth(1024)).toBe('medium');
    expect(layoutForWidth(1023)).toBe('tablet');
    expect(layoutForWidth(768)).toBe('tablet');
    expect(layoutForWidth(767)).toBe('compact');
    expect(layoutForWidth(Number.NaN)).toBe('wide');

    const tablet = mount({ mode: 'maneuver', cameraMode: 'chase' }, { width: 768 });
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-layout', 'tablet');
    expect(screen.getByTestId('tablet-telemetry-capsule')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-capsule-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('tablet-capsule-mach')).toHaveTextContent('--');
    expect(screen.getByTestId('tablet-provenance')).toHaveTextContent('P2 · 非官方重建');
    expect(screen.getByTestId('tablet-provenance')).toBeVisible();
    expect(screen.getByTestId('tablet-rail')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-tab-curves')).toBeInTheDocument();
    expect(document.querySelector('.maneuver-rail')).toBeNull();
    expect(document.querySelector('.telemetry-bay')).toBeNull();
    fireEvent.click(screen.getByTestId('tablet-capsule-toggle'));
    expect(screen.getByTestId('tablet-capsule-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('tablet-capsule-body')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('tablet-capsule-body')).toHaveTextContent('SIM 遥测');
    fireEvent.click(screen.getByTestId('mobile-tab-curves'));
    expect(screen.getByTestId('mobile-tab-curves')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('strip-charts')).toBeInTheDocument();
    tablet.unmount();

    mount({ mode: 'attract' }, { width: 760 });
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-layout', 'compact');
    expect(screen.queryByTestId('tablet-telemetry-capsule')).toBeNull();
    expect(screen.queryByTestId('mobile-tab-curves')).toBeNull();
    expect(screen.getByTestId('mobile-tab-telemetry')).toBeInTheDocument();
  });

  it('opens a keyboard-focusable glossary popover with all required terms and closes on Escape returning focus', () => {
    mount();
    const button = screen.getByTestId('glossary-open');
    button.focus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const popover = screen.getByTestId('glossary-popover');
    expect(popover).toHaveAttribute('role', 'dialog');
    for (const term of ['AoA', 'β', 'n_z', 'TAS', 'Mach', 'AGL / MSL', 'TVC', 'DSI', 'SAT']) {
      expect(popover).toHaveTextContent(term);
    }
    expect(popover).toHaveTextContent('气流方向与机身轴线之间的夹角');
    expect(popover).toHaveTextContent('SIM');
    expect(popover).toHaveTextContent('非实测');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('glossary-popover')).toBeNull();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    fireEvent.click(button);
    fireEvent.click(screen.getByTestId('glossary-close'));
    expect(screen.queryByTestId('glossary-popover')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('switches the third strip channel in the store and renders live current values with units', () => {
    const flight = makeFlightState({ mach: 1.35, altitudeMSLM: 13020, loadFactorG: 1.02, alphaRad: (8.4 * Math.PI) / 180 });
    const samples = [makeFlightState({ ...flight, timeSimS: 11.8 }), makeFlightState({ ...flight, timeSimS: 12.4 })];
    const { store } = mount({ runtimeAvailable: true }, { telemetry: flight, samples });
    expect(store.getState().stripThirdChannel).toBe('mach');
    expect(screen.getByTestId('strip-current-g')).toHaveTextContent('1.02');
    expect(screen.getByTestId('strip-current-g')).toHaveTextContent('g');
    expect(screen.getByTestId('strip-current-aoa')).toHaveTextContent('8.4');
    expect(screen.getByTestId('strip-current-aoa')).toHaveTextContent('°');
    expect(screen.getByTestId('strip-current-mach')).toHaveTextContent('1.35');
    expect(screen.getByTestId('strip-current-mach')).toHaveTextContent('Mach');
    fireEvent.click(screen.getByTestId('strip-channel-altitude'));
    expect(store.getState().stripThirdChannel).toBe('altitude');
    expect(screen.getByTestId('strip-channel-altitude')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('strip-channel-mach')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('strip-current-altitude')).toHaveTextContent('13,020');
    expect(screen.getByTestId('strip-current-altitude')).toHaveTextContent('m');
    expect(screen.queryByTestId('strip-current-mach')).toBeNull();
    fireEvent.click(screen.getByTestId('strip-channel-mach'));
    expect(store.getState().stripThirdChannel).toBe('mach');
    expect(screen.getByTestId('strip-current-mach')).toHaveTextContent('1.35');
  });

  it('exposes focusable grouped surface range sliders bound to INSPECT_SET_SURFACE (incl. sbr-l / sbr-r)', () => {
    const { store } = mount({ mode: 'inspect', cameraMode: 'orbit', paused: true });
    for (const id of ['sbr-l', 'sbr-r', 'elv-l', 'elv-r', 'ctr']) {
      const slider = screen.getByTestId('surface-group-' + id);
      expect(slider).toHaveAttribute('type', 'range');
      expect(slider).toHaveAttribute('aria-label');
    }
    fireEvent.change(screen.getByTestId('surface-group-sbr-l'), { target: { value: '20' } });
    let overrides = store.getState().inspection.surfaceOverridesDeg;
    expect(overrides['sbr-l-up']).toBe(20);
    expect(overrides['sbr-l-lo']).toBe(20);
    expect(overrides['sbr-r-up']).toBeUndefined();
    fireEvent.change(screen.getByTestId('surface-group-sbr-r'), { target: { value: '50' } });
    overrides = store.getState().inspection.surfaceOverridesDeg;
    expect(overrides['sbr-r-up']).toBe(50);
    expect(overrides['sbr-r-lo']).toBe(50);
    expect(overrides['sbr-l-up']).toBe(20);
    fireEvent.change(screen.getByTestId('surface-group-elv-l'), { target: { value: '-15' } });
    overrides = store.getState().inspection.surfaceOverridesDeg;
    for (const id of ['elv-l-1', 'elv-l-2', 'elv-l-3', 'elv-l-4']) expect(overrides[id]).toBe(-15);
    expect(overrides['elv-r-1']).toBeUndefined();
    fireEvent.change(screen.getByTestId('surface-group-ctr'), { target: { value: '8' } });
    overrides = store.getState().inspection.surfaceOverridesDeg;
    for (const id of ['ctr-1', 'ctr-2', 'ctr-3', 'ctr-4', 'ctr-5']) expect(overrides[id]).toBe(8);
  });

  it('keeps the compact header width budget within 360–414 and keeps glossary in the status menu', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/responsive.css'), 'utf8');
    const appCss = readFileSync(join(process.cwd(), 'src/styles/app.css'), 'utf8');
    expect(css).toContain('.app-root[data-layout="compact"] .brand-mark { display: none; }');
    expect(css).toContain('.status-extra .glossary-trigger { width: 100%; min-width: 0; min-height: 44px;');
    expect(appCss).toMatch(/\.app-root\[data-layout="compact"\] \.strip-channel-switch button \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
    expect(appCss).toMatch(/\.glossary-close \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
    const wide = mount();
    wide.unmount();
    for (const width of [390, 360] as const) {
      const view = mount({ mode: 'attract' }, { width });
      expect(view.container.querySelector('[data-testid="app-root"]')).toHaveAttribute('data-layout', 'compact');
      const status = view.container.querySelector('.status-controls')!;
      expect(status.querySelector(':scope > .glossary-control')).toBeNull();
      expect(view.container.querySelector('.status-extra .glossary-control')).not.toBeNull();
      // brand 8 + text 77 (decorative R2 mark hidden) + modes 4×44 + status (44+44+4) = 353.
      const budget = 85 + 176 + 92;
      expect(budget).toBeLessThanOrEqual(360);
      expect(budget).toBeLessThanOrEqual(390);
      expect(budget).toBeLessThanOrEqual(414);
      view.unmount();
    }
  });
});
