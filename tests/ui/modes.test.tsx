// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import { PART_PROVENANCE, SOURCE_CITATIONS } from '../../src/shared/contracts';
import { createShellHarness } from './fixtures';

beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }));
afterEach(() => cleanup());

function mount(overrides = {}) {
  const h = createShellHarness(overrides);
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

describe('mode rail swaps', () => {
  it('switches attract → manual → inspect → attract with the correct content and port orders', () => {
    const h = mount();
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-mode', 'attract');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('靶场镜头导览');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('镜头只改变观察位置，飞行始终由气动与推力计算');
    h.scene.clearCalls();
    fireEvent.click(screen.getByTestId('skip-intro'));
    expect(h.scene.calls).toEqual([{ method: 'skipIntro', args: [] }]);
    fireEvent.click(screen.getByTestId('mode-manual'));
    expect(h.store.getState()).toMatchObject({ mode: 'manual', paused: false, cameraMode: 'chase' });
    expect(screen.getByTestId('mode-manual')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('驾驶台辅助与配平');
    const assist = within(screen.getByTestId('maneuver-rail')).getByRole('button', { name: /姿态辅助/ });
    expect(assist).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(assist);
    expect(assist).toHaveAttribute('aria-pressed', 'false');
    expect(h.store.getState().manualSettings.attitudeAssist).toBe(false);
    expect(h.flight.calls).toContainEqual({ method: 'setManualSettings', args: [{ attitudeAssist: false }] });
    h.flight.clearCalls(); h.scene.clearCalls();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    expect(h.store.getState()).toMatchObject({ mode: 'inspect', paused: true, cameraMode: 'orbit' });
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('机体检视台架');
    expect(h.flight.calls).toEqual([{ method: 'setMode', args: ['inspect'] }, { method: 'setPaused', args: [true] }]);
    expect(h.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }, { method: 'setCameraMode', args: ['orbit'] }]);
    h.flight.clearCalls(); h.scene.clearCalls();
    fireEvent.click(screen.getByTestId('mode-attract'));
    expect(h.store.getState()).toMatchObject({ mode: 'attract', paused: false, cameraMode: 'cinematic' });
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('靶场镜头导览');
    expect(h.flight.calls).toEqual([{ method: 'setMode', args: ['attract'] }, { method: 'setPaused', args: [false] }]);
    expect(h.scene.calls).toEqual([{ method: 'applyInspectionVisual', args: [null] }, { method: 'setCameraMode', args: ['cinematic'] }]);
    // pressing skip while in manual doesn't exist; mode buttons can still change modes
  });

  it('reduced-motion defaults attract to a fixed chase view and manual copy reflects it', () => {
    const h = mount({ systemReducedMotion: true });
    expect(h.store.getState().cameraMode).toBe('chase');
    expect(h.store.getState().reducedMotionEffective).toBe(true);
    expect(screen.getByTestId('app-root')).toHaveAttribute('data-reduced-motion', 'true');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('固定追踪机位');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('减少动态已启用');
    fireEvent.click(screen.getByTestId('mode-attract'));
    expect(h.scene.calls).toContainEqual({ method: 'setCameraMode', args: ['chase'] });
  });
});

describe('inspection bench (inspect mode)', () => {
  it('lists 24 parts, renders provenance detail and focuses the selected part', () => {
    const h = mount();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    expect(h.store.getState().mode).toBe('inspect');
    const list = screen.getByTestId('inspect-part-list');
    expect(within(list).getAllByRole('button')).toHaveLength(24);
    expect(within(list).getByTestId('part-option-canopy')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/从上方 24 项部件清单选择/)).toBeInTheDocument();
    fireEvent.click(within(list).getByTestId('part-option-canopy'));
    expect(h.store.getState().inspection.selectedPartId).toBe('canopy');
    expect(within(list).getByTestId('part-option-canopy')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('宽泡泡座舱盖与并列双座');
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent(PART_PROVENANCE.canopy.detailZh);
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent(PART_PROVENANCE.canopy.uncertaintyZh);
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('边界与未知');
    expect(screen.getByTestId('maneuver-rail').querySelector('[data-evidence-grade="A"]')).not.toBeNull();
    expect(h.scene.calls).toContainEqual({ method: 'focusPart', args: ['canopy'] });
    const anchor = screen.getByTestId('maneuver-rail').querySelector('a[href]') as HTMLAnchorElement;
    expect(anchor.getAttribute('href')).toMatch(/^https:\/\//);
    expect(anchor).toHaveAttribute('target', '_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
    expect(SOURCE_CITATIONS.some((s) => s.url === anchor.getAttribute('href'))).toBe(true);
    // Re-dispatch selects/focuses through the controller without changing physics state.
    h.scene.clearCalls();
    fireEvent.click(screen.getByRole('button', { name: '定位到此部件' }));
    expect(h.scene.calls).toEqual([{ method: 'focusPart', args: ['canopy'] }]);
  });

  it('drives gear, canopy, TVC, presets and view toggles through real state', () => {
    const h = mount();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    const gear = screen.getByTestId('gear-slider');
    expect(gear).toHaveAttribute('aria-label', '起落架覆盖位置，百分比');
    expect(gear).toHaveValue('0');
    fireEvent.change(gear, { target: { value: '50' } });
    expect(h.store.getState().inspection.gearOverride01).toBeCloseTo(0.5, 10);
    expect(screen.getByText('50%')).toBeInTheDocument();
    const canopy = screen.getByTestId('canopy-slider');
    fireEvent.change(canopy, { target: { value: '30' } });
    expect(h.store.getState().inspection.canopyOpen01).toBeCloseTo(0.3, 10);
    const pitch = screen.getByTestId('tvc-pitch-slider');
    fireEvent.change(pitch, { target: { value: '7.5' } });
    expect(h.store.getState().inspection.tvcPitchOverrideDeg).toBe(7.5);
    const yaw = screen.getByTestId('tvc-yaw-slider');
    fireEvent.change(yaw, { target: { value: '-4' } });
    expect(h.store.getState().inspection.tvcYawOverrideDeg).toBe(-4);
    expect(screen.getByTestId('maneuver-rail')).toHaveTextContent('通用后铰链 SIM 假设');

    fireEvent.click(screen.getByTestId('surface-preset-airbrake'));
    let overrides = h.store.getState().inspection.surfaceOverridesDeg;
    expect(Object.keys(overrides)).toHaveLength(17);
    expect(overrides['sbr-l-up']).toBe(50);
    expect(overrides['sbr-r-lo']).toBe(50);
    expect(overrides['elv-l-1']).toBe(0);
    fireEvent.click(screen.getByTestId('surface-preset-nose-up'));
    overrides = h.store.getState().inspection.surfaceOverridesDeg;
    expect(overrides['elv-l-1']).toBe(-18);
    expect(overrides['ctr-3']).toBe(-10);
    expect(overrides['sbr-l-up']).toBe(0);
    fireEvent.click(screen.getByTestId('surface-preset-roll-right'));
    overrides = h.store.getState().inspection.surfaceOverridesDeg;
    expect(overrides['elv-l-1']).toBe(14);
    expect(overrides['elv-r-1']).toBe(-14);

    fireEvent.click(screen.getByTestId('hotspots-toggle'));
    expect(h.store.getState().inspection.hotspotsVisible).toBe(false);
    fireEvent.click(screen.getByTestId('wireframe-toggle'));
    expect(h.store.getState().wireframe).toBe(true);
    expect(screen.getByTestId('wireframe-toggle')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByTestId('finish-variant-select'), { target: { value: 'conformal-study' } });
    expect(h.store.getState().finishVariant).toBe('conformal-study');

    fireEvent.click(screen.getByTestId('evidence-lens-toggle'));
    expect(h.store.getState().evidenceLens).toBe('grade');
    const legend = screen.getByRole('group', { name: '证据透视图例' });
    expect(legend).toHaveTextContent('A 影像');
    expect(legend).toHaveTextContent('SIM 设定');
    expect(legend.querySelectorAll('[data-evidence-grade]')).toHaveLength(5);
    fireEvent.click(within(legend).getByRole('button', { name: '关闭透视' }));
    expect(h.store.getState().evidenceLens).toBe('off');
    expect(screen.queryByRole('group', { name: '证据透视图例' })).toBeNull();
  });

  it('resets the rig, then clears remaining overrides when leaving inspect but keeps selection', () => {
    const h = mount();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    fireEvent.click(screen.getByTestId('part-option-tvc-nozzle-left'));
    fireEvent.change(screen.getByTestId('gear-slider'), { target: { value: '60' } });
    fireEvent.change(screen.getByTestId('canopy-slider'), { target: { value: '70' } });
    fireEvent.click(screen.getByTestId('surface-preset-airbrake'));
    fireEvent.change(screen.getByTestId('tvc-yaw-slider'), { target: { value: '5' } });
    h.scene.clearCalls();
    fireEvent.click(screen.getByTestId('inspection-rig-reset'));
    const afterReset = h.store.getState().inspection;
    expect(afterReset.gearOverride01).toBeNull();
    expect(afterReset.canopyOpen01).toBe(0);
    expect(afterReset.surfaceOverridesDeg).toEqual({});
    expect(afterReset.tvcYawOverrideDeg).toBeNull();
    expect(afterReset.selectedPartId).toBe('tvc-nozzle-left');
    expect(h.scene.calls).toContainEqual({ method: 'applyInspectionVisual', args: [null] });
    fireEvent.change(screen.getByTestId('gear-slider'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId('mode-attract'));
    const afterLeave = h.store.getState().inspection;
    expect(afterLeave.gearOverride01).toBeNull();
    expect(afterLeave.canopyOpen01).toBe(0);
    expect(afterLeave.selectedPartId).toBe('tvc-nozzle-left');
    expect(h.scene.calls).toContainEqual({ method: 'applyInspectionVisual', args: [null] });
  });

  it('opens the sources drawer from a selected part evidence link', async () => {
    mount();
    fireEvent.click(screen.getByTestId('mode-inspect'));
    fireEvent.click(screen.getByTestId('part-option-main-gear-left'));
    fireEvent.click(screen.getByRole('button', { name: '在来源抽屉查看' }));
    expect(screen.getByTestId('sources-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('source-S8')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('source-S8')).toBeInTheDocument());
  });
});
