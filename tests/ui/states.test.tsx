// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import type { AppErrorInfo, AppState } from '../../src/shared/contracts';
import { createShellHarness } from './fixtures';

beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
import { vi } from 'vitest';

const READY = { phase: 'ready' as const, progress01: 1, labelZh: '就绪', detailZh: null };
const ERROR: AppErrorInfo = {
  code: 'context-lost', titleZh: '图形上下文已丢失，已暂停飞行', messageZh: 'WebGL 上下文丢失，物理循环保持暂停。',
  recoverable: true, canRetryQuality: true, canResetFlight: true, diagnosticDetail: 'CONTEXT_LOST_WEBGL: loseContext',
};

function mountError(overrides: Partial<AppState> = {}, error: AppErrorInfo = ERROR) {
  const h = createShellHarness({ mode: 'maneuver', cameraMode: 'chase', boot: { ...READY }, paused: true, error, ...overrides });
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

describe('loading and fault-report states', () => {
  it('shows the calibration boot overlay with real progressbar semantics and no shell actions exposed as ready', () => {
    const h = createShellHarness({ boot: { phase: 'building-world', progress01: 0.7, labelZh: '生成大气、云层与地形', detailZh: '程序化地形生成中' } });
    render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
    const overlay = screen.getByTestId('loading-overlay');
    expect(overlay).toHaveAttribute('role', 'dialog');
    expect(overlay).toHaveTextContent('RANGE-02 / FLIGHT TEST RECORDER');
    expect(overlay).toHaveTextContent('J-36（非官方称谓） · P2 公开影像重建');
    const progress = screen.getByTestId('loading-progress');
    expect(progress).toHaveAttribute('role', 'progressbar');
    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '100');
    expect(progress).toHaveAttribute('aria-valuenow', '70');
    expect(progress).toHaveAttribute('aria-valuetext', '70% · 生成大气、云层与地形');
    expect(overlay).toHaveTextContent('70%');
    expect(overlay).toHaveTextContent('完全本地生成');
    expect(overlay).toHaveTextContent('Unofficial reconstruction based on publicly available imagery and reporting.');
    // It is an honest real boot stage, not an endlessly spinning fake bar.
    h.controller.dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'compiling-shaders', progress01: 0.95, labelZh: '编译材质与着色器', detailZh: null } });
    return waitFor(() => expect(progress).toHaveAttribute('aria-valuenow', '95'));
  });

  it('renders FAULT REPORT with blueprint, diagnostics, context-lost notice and recovery buttons', () => {
    const { container } = mountError();
    const overlay = screen.getByTestId('error-overlay');
    expect(overlay).toHaveAttribute('role', 'alertdialog');
    expect(overlay).toHaveAttribute('aria-modal', 'true');
    expect(overlay).toHaveAccessibleName('图形上下文已丢失，已暂停飞行');
    expect(overlay).toHaveTextContent('FAULT // CONTEXT-LOST');
    expect(overlay).toHaveTextContent('WebGL 上下文丢失，物理循环保持暂停。');
    expect(overlay).toHaveTextContent('CONTEXT_LOST_WEBGL: loseContext');
    expect(screen.getByTestId('context-lost-notice')).toHaveTextContent('物理循环保持暂停');
    const blueprint = screen.getByTestId('error-blueprint-svg');
    expect(blueprint).toHaveAttribute('role', 'img');
    expect(blueprint).toHaveAccessibleName(/原创 P2 俯视示意线稿/);
    expect(overlay.querySelectorAll('iframe')).toHaveLength(0);
    expect(screen.getByTestId('error-retry-boot')).toHaveTextContent('重试初始化');
    expect(screen.getByTestId('error-retry-quality')).toHaveTextContent('降低一档至 medium 并重试');
    expect(screen.getByTestId('error-reset-flight')).toBeInTheDocument();
    expect(screen.getByTestId('error-copy-diagnostics')).toBeInTheDocument();
    expect(screen.getByTestId('error-open-sources')).toBeInTheDocument();
    // diagnostic table values come from state; telemetry-less fields display honest dashes
    expect(overlay).toHaveTextContent('HIGH');
    expect(overlay).toHaveTextContent('MANEUVER');
    expect(overlay).toHaveTextContent('--');
    expect(container.querySelector('[data-testid="loading-overlay"]')).toBeNull();
    // sources remain available from the error state
    fireEvent.click(screen.getByTestId('error-open-sources'));
    expect(screen.getByTestId('sources-sheet')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sources-sheet')).toBeNull();
  });

  it('retry boot resets to loading; quality retry lowers one tier and clears the error', () => {
    const h = mountError();
    fireEvent.click(screen.getByTestId('error-retry-boot'));
    expect(h.store.getState().error).toBeNull();
    expect(h.store.getState().boot.phase).toBe('boot');
    expect(screen.getByTestId('loading-overlay')).toBeInTheDocument();
    expect(screen.queryByTestId('error-overlay')).toBeNull();

    cleanup();
    const h2 = mountError();
    fireEvent.click(screen.getByTestId('error-retry-quality'));
    expect(h2.store.getState().quality).toBe('medium');
    expect(h2.store.getState().adaptiveQuality).toBe(false);
    expect(h2.store.getState().error).toBeNull();
    expect(h2.store.getState().boot.phase).toBe('ready');
    expect(screen.queryByTestId('error-overlay')).toBeNull();
    expect(h2.scene.calls).toContainEqual({ method: 'setQuality', args: ['medium'] });
  });

  it('reset-flight recovery restores attract and uses the flight reset port', () => {
    const h = mountError();
    fireEvent.click(screen.getByTestId('error-reset-flight'));
    expect(h.store.getState().error).toBeNull();
    expect(h.store.getState().mode).toBe('attract');
    expect(h.store.getState().boot.phase).toBe('ready');
    expect(h.flight.calls).toContainEqual({ method: 'resetFlight', args: [] });
    expect(screen.queryByTestId('error-overlay')).toBeNull();
  });

  it('copies diagnostics when possible and exposes a read-only textarea fallback otherwise', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    mountError();
    fireEvent.click(screen.getByTestId('error-copy-diagnostics'));
    const area = await screen.findByLabelText('诊断 JSON，只读');
    expect(area.tagName).toBe('TEXTAREA');
    expect(area).toHaveAttribute('readonly');
    const parsed = JSON.parse((area as HTMLTextAreaElement).value);
    expect(parsed.app).toBe('range-02-j36-flight-lab');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.error.code).toBe('context-lost');
    expect(parsed.quality).toBe('high');
    expect(typeof parsed.timestampIso).toBe('string');
    expect(typeof parsed.userAgent).toBe('string');
    expect(area).toHaveValue((area as HTMLTextAreaElement).value);
  });

  it('copies the diagnostic document to the clipboard when permitted', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mountError();
    fireEvent.click(screen.getByTestId('error-copy-diagnostics'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0] as string;
    expect(JSON.parse(text).error.code).toBe('context-lost');
    expect(screen.getByText('诊断信息已复制到剪贴板。')).toBeInTheDocument();
    expect(screen.queryByLabelText('诊断 JSON，只读')).toBeNull();
  });

  it('omits the retry-quality button when already at low quality or not permitted', () => {
    const low = mountError({ quality: 'low' });
    expect(screen.queryByTestId('error-retry-quality')).toBeNull();
    cleanup();
    mountError({}, { ...ERROR, canRetryQuality: false });
    expect(screen.queryByTestId('error-retry-quality')).toBeNull();
    expect(low.store.getState().quality).toBe('low');
  });
});
