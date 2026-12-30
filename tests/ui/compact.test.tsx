// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import type { AppState } from '../../src/shared/contracts';
import { MANEUVER_CATALOG } from '../../src/shared/contracts';
import { createShellHarness } from './fixtures';

const ORIGINAL_WIDTH = window.innerWidth;
beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 }));
afterEach(() => { cleanup(); Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: ORIGINAL_WIDTH }); });

function mountCompact(overrides: Partial<AppState> = {}) {
  const h = createShellHarness({ mode: 'maneuver', cameraMode: 'chase', mobileDetent: 1, ...overrides });
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

describe('390×844 compact bottom-sheet shell', () => {
  it('renders the compact header, chip rail, selected M6 detail, and three-detent controls', () => {
    const h = mountCompact();
    const root = screen.getByTestId('app-root');
    expect(root).toHaveAttribute('data-layout', 'compact');
    expect(root).toHaveAttribute('data-detent', '1');
    expect(root).toHaveAttribute('data-chips', 'true');
    const banner = screen.getByRole('banner');
    expect(banner).toHaveTextContent('非官方');
    expect(within(banner).getByTestId('sim-telemetry-badge')).toBeInTheDocument();
    expect(within(banner).getByTestId('unofficial-badge')).toBeVisible();
    // header still exposes all four mode buttons and the pause/menu controls
    for (const testId of ['mode-attract', 'mode-maneuver', 'mode-manual', 'mode-inspect', 'pause-toggle', 'mobile-menu-toggle']) {
      expect(within(banner).getByTestId(testId)).toBeInTheDocument();
    }
    expect(screen.getByTestId('maneuver-rail')).toHaveClass('maneuver-chips');
    const chips = screen.getAllByTestId(/^maneuver-card-M/);
    expect(chips).toHaveLength(6);
    for (const meta of MANEUVER_CATALOG) expect(screen.getByTestId('maneuver-card-' + meta.id)).toHaveAttribute('aria-pressed', meta.id === 'M6' ? 'true' : 'false');
    expect(screen.getByTestId('mobile-detent-1')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('maneuver-start')).toBeEnabled();
    expect(screen.getByTestId('maneuver-start')).toHaveTextContent('开始试验');
    expect(screen.getByTestId('maneuver-reset')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-tab-test')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('mobile-tab-telemetry')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('maneuver-card-M4')).toHaveTextContent('WHAT-IF');
    expect(screen.queryByTestId('hud-root')).toBeNull();
    fireEvent.click(screen.getByTestId('maneuver-card-M4'));
    expect(h.store.getState().selectedManeuverId).toBe('M4');
    expect(screen.getByTestId('maneuver-card-M4')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('maneuver-start')).toBeInTheDocument();
  });

  it('switches tabs: 遥测 exposes HUD+strip with --, 环境 exposes sliders, 部件 exposes 24 options', () => {
    mountCompact();
    fireEvent.click(screen.getByTestId('mobile-tab-telemetry'));
    expect(screen.getByTestId('mobile-tab-telemetry')).toHaveAttribute('aria-pressed', 'true');
    const hud = screen.getByTestId('hud-root');
    expect(hud).toHaveTextContent('SIM 遥测 · 仿真输出');
    expect(within(hud).getByTestId('hud-mach')).toHaveTextContent('--');
    expect(within(hud).getByTestId('hud-altitude')).toHaveTextContent('--');
    expect(within(hud).getByTestId('shell-preview-badge')).toBeInTheDocument();
    expect(within(hud).getByTestId('strip-charts')).toBeInTheDocument();
    expect(within(hud).getByTestId('strip-charts')).toHaveTextContent('SHELL PREVIEW');
    expect(screen.queryByTestId('quality-select')).toBeNull();

    fireEvent.click(screen.getByTestId('mobile-tab-env'));
    expect(screen.queryByTestId('hud-root')).toBeNull();
    expect(screen.getByTestId('quality-select')).toBeInTheDocument();
    expect(screen.getByTestId('sun-slider')).toBeInTheDocument();
    expect(screen.getByTestId('camera-mode-group')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('quality-select'), { target: { value: 'medium' } });
    expect(screen.getByTestId('quality-select')).toHaveValue('medium');

    fireEvent.click(screen.getByTestId('mobile-tab-parts'));
    expect(screen.getByTestId('inspect-part-list')).toBeInTheDocument();
    expect(within(screen.getByTestId('inspect-part-list')).getAllByRole('button')).toHaveLength(24);
    expect(screen.queryByTestId('hud-root')).toBeNull();
    expect(screen.queryByTestId('quality-select')).toBeNull();
  });

  it('cycles collapsed / half / expanded detents and preserves the stage budget markers', () => {
    mountCompact();
    fireEvent.click(screen.getByTestId('mobile-detent-0'));
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-detent', '0');
    expect(screen.getByTestId('mobile-detent-0')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('maneuver-card-M6')).toBeNull();
    expect(screen.queryByTestId('hud-root')).toBeNull();
    expect(screen.getByText('MACH')).toBeInTheDocument();
    expect(screen.getAllByText('--', { selector: '.collapsed-metrics dd' })).toHaveLength(4);
    const expand = screen.getByRole('button', { name: '展开 ›' });
    fireEvent.click(expand);
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-detent', '1');
    expect(screen.getByTestId('maneuver-card-M6')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('mobile-detent-2'));
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-detent', '2');
    expect(screen.getByTestId('mobile-detent-2')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('maneuver-rail')).toBeNull(); // chips hidden when expanded
    expect(screen.queryByTestId('maneuver-card-M6')).toBeNull();
    expect(screen.getByText('收起查看飞机')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起查看飞机' }));
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-detent', '1');
    expect(screen.getByTestId('maneuver-card-M6')).toBeInTheDocument();
  });

  it('mode inspect auto-selects the 部件 tab; mode manual exposes touch flight controls until expanded', () => {
    const h = mountCompact();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    expect(h.store.getState()).toMatchObject({ mode: 'inspect', paused: true, cameraMode: 'orbit' });
    // effect sets the compact tab to parts
    return waitFor(() => expect(screen.getByTestId('mobile-tab-parts')).toHaveAttribute('aria-pressed', 'true')).then(() => {
      expect(screen.getByTestId('inspect-part-list')).toBeInTheDocument();
      expect(screen.getByTestId('mode-inspect')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByTestId('mode-manual'));
      expect(h.store.getState().mode).toBe('manual');
      fireEvent.click(screen.getByTestId('mobile-tab-test'));
      expect(screen.getByTestId('touch-stick-pad')).toBeInTheDocument();
      expect(screen.getByTestId('touch-throttle-slider')).toBeInTheDocument();
      // range interaction through the real manual port
      fireEvent.change(screen.getByTestId('touch-throttle-slider'), { target: { value: '80' } });
      expect(h.flight.calls).toContainEqual({ method: 'setManualInput', args: [{ throttle: 0.8 }] });
      fireEvent.click(screen.getByTestId('mobile-detent-2'));
      expect(screen.queryByTestId('touch-stick-pad')).toBeNull();
      expect(screen.getByRole('button', { name: '收起查看飞机' })).toBeInTheDocument();
    });
  });

  it('opens the status/data menu in compact header and keeps all sheet entries reachable', () => {
    mountCompact();
    const menuButton = screen.getByTestId('mobile-menu-toggle');
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('sources-open').parentElement).toHaveAttribute('data-open', 'false');
    fireEvent.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('sources-open').parentElement).toHaveAttribute('data-open', 'true');
    expect(screen.getByTestId('sources-open')).toBeInTheDocument();
    expect(screen.getByTestId('help-open')).toBeInTheDocument();
    expect(screen.getByTestId('settings-open')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sources-open'));
    expect(screen.getByTestId('sources-sheet')).toBeInTheDocument();
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sources-sheet')).toBeNull();
    // Escape closes the non-modal menu too.
    fireEvent.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });
});
