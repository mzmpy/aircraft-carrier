// @vitest-environment jsdom
import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import type { AppState } from '../../src/shared/contracts';
import { createShellHarness } from './fixtures';

const ORIGINAL_WIDTH = window.innerWidth;
const MEDIA_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, 'matchMedia');
beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }));
afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: ORIGINAL_WIDTH });
  if (MEDIA_DESCRIPTOR) Object.defineProperty(window, 'matchMedia', MEDIA_DESCRIPTOR);
  else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  vi.restoreAllMocks();
});

function mount(overrides: Partial<AppState> = {}, width = 1440) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  const h = createShellHarness(overrides);
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

describe('semantic accessibility', () => {
  it('keeps the skip link first and moves focus to the mode control group', () => {
    const { container } = mount({ mode: 'maneuver', cameraMode: 'chase' });
    const root = screen.getByTestId('app-root');
    const first = root.querySelector('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    expect(first).toBe(screen.getByTestId('skip-link'));
    expect(screen.getByTestId('skip-link')).toHaveTextContent('跳到飞行控制');
    fireEvent.click(screen.getByTestId('skip-link'));
    expect(document.activeElement).toBe(document.getElementById('flight-controls'));
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('gives every rendered button a non-empty accessible name in wide, inspect and compact states', () => {
    const view = mount({ mode: 'maneuver', cameraMode: 'chase' });
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
    }
    fireEvent.click(screen.getByTestId('mode-inspect'));
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAccessibleName();
    cleanup();
    mount({ mode: 'maneuver', cameraMode: 'chase' }, 390);
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAccessibleName();
    fireEvent.click(screen.getByTestId('mobile-tab-telemetry'));
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAccessibleName();
    expect(view).toBeTruthy();
  });

  it('has one banner landmark, named main sections and group/heading semantics', () => {
    mount({ mode: 'maneuver', cameraMode: 'chase' });
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getByRole('banner')).toHaveClass('site-header');
    expect(screen.getByRole('group', { name: '体验模式' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '相机机位与微调' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '相机模式' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '环境图层开关' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '主能量与空速' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '气动姿态' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '推进、矢量与作动面' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '滚动示波纸带' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: '机动测试卡' })).toBeInTheDocument();
    // sliders and selects have accessible names and state
    for (const id of ['sun-slider', 'turbulence-slider', 'wind-east-slider', 'wind-north-slider']) {
      const input = screen.getByTestId(id);
      expect(input.tagName).toBe('INPUT');
      expect(input).toHaveAttribute('type', 'range');
      expect(input).toHaveAccessibleName();
    }
    expect(screen.getByTestId('quality-select')).toHaveAccessibleName('画质档位 QUALITY');
    expect(screen.getByTestId('airflow-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('adaptive-quality-toggle')).toHaveAttribute('aria-pressed', 'true');
    const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('updates live regions on discrete changes without echoing high-rate telemetry', async () => {
    const h = mount({ mode: 'maneuver', cameraMode: 'chase' });
    expect(screen.getByTestId('global-live-region')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('global-live-region')).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByTestId('telemetry-live-region')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('global-live-region')).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('mode-manual'));
    await waitFor(() => expect(screen.getByTestId('global-live-region')).toHaveTextContent('模式切换：手动驾驶'));
    expect(screen.getByTestId('telemetry-live-region')).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('pause-toggle'));
    await waitFor(() => expect(screen.getByTestId('global-live-region')).toHaveTextContent('已暂停'));
    // repeated HUD text itself is not in an aria-live region; hud-root is off.
    expect(screen.getByTestId('hud-root')).toHaveAttribute('aria-live', 'off');
    expect(h.store.getState().paused).toBe(true);
  });

  it('tracks prefers-reduced-motion from matchMedia and sets the root flag', async () => {
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, writable: true,
      value: vi.fn().mockReturnValue({ matches: true, addEventListener, removeEventListener }),
    });
    const h = mount({ mode: 'attract' });
    await waitFor(() => expect(screen.getByTestId('app-root')).toHaveAttribute('data-reduced-motion', 'true'));
    expect(h.store.getState().reducedMotionEffective).toBe(true);
    expect(h.store.getState().cameraMode).toBe('chase');
    expect(addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('design-token and CSS guardrails', () => {
  const cssFiles = ['tokens.css', 'fonts.css', 'app.css', 'hud.css', 'responsive.css'];
  const read = (name: string): string => readFileSync(resolve(process.cwd(), 'src/styles', name), 'utf8');
  const allCss = (): string => cssFiles.map(read).join('\n');

  it('ships the frozen palette, local font packages, focus ring and reduced-motion hooks', () => {
    const tokens = read('tokens.css');
    for (const [token, value] of [
      ['--bg-void', '#0C0F0E'], ['--bg-deck', '#141917'], ['--bg-panel', '#1B221F'], ['--ink-primary', '#EDE7DA'],
      ['--ink-secondary', '#B8BDB2'], ['--ink-muted', '#97A298'], ['--accent-amber', '#FFB000'],
      ['--channel-cyan', '#64D2C8'], ['--limit-vermilion', '#FF6247'], ['--evidence-a', '#9ED18B'],
      ['--evidence-c', '#E09055'], ['--evidence-d', '#C7B8A7'],
    ] as const) {
      expect(tokens).toMatch(new RegExp(token + ':\\s*' + value.replace('#', '#') + ';', 'i'));
    }
    expect(tokens).toContain("--font-display: 'Chakra Petch', 'Noto Sans SC', sans-serif;");
    expect(tokens).toContain("--font-mono: 'Sometype Mono', 'Noto Sans SC', monospace;");
    expect(tokens).toContain("--font-zh: 'Noto Sans SC', sans-serif;");
    expect(tokens).toContain("--font-ui: 'Sometype Mono', 'Noto Sans SC', sans-serif;");
    expect(tokens).toContain('--ease-instrument: cubic-bezier(0.2, 0.8, 0.2, 1);');
    expect(tokens).toContain('--dur-drawer: 280ms;');
    const fonts = read('fonts.css');
    for (const pkg of ['chakra-petch/500.css', 'chakra-petch/600.css', 'chakra-petch/700.css', 'sometype-mono/400.css', 'sometype-mono/500.css', 'sometype-mono/600.css', 'noto-sans-sc/400.css', 'noto-sans-sc/500.css', 'noto-sans-sc/700.css']) {
      expect(fonts).toContain('@fontsource/' + pkg);
    }
    expect(fonts).not.toMatch(/https?:\/\//);
    const css = allCss();
    expect(css).toContain(':focus-visible');
    expect(css).toContain('outline: 2px solid var(--focus-ring);');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('[data-reduced-motion="true"]');
    expect(css).toContain('var(--hatch-amber)');
    expect(css).toContain('repeating-linear-gradient(135deg');
    expect(css).toContain('clip-path: polygon');
    expect(css).not.toContain('@import url(http');
    expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  });

  it('bans default-font stacks, purple gradients and consumer-pill radii in font declarations', () => {
    const css = allCss();
    const fontFamilies = Array.from(css.matchAll(/font-family\s*:\s*([^;}]+)/g)).map((m) => m[1]);
    expect(fontFamilies.length).toBeGreaterThan(5);
    for (const family of fontFamilies) {
      expect(family).not.toMatch(/\b(Inter|Roboto|Arial)\b/i);
    }
    expect(css).not.toMatch(/#(?:8B5CF6|7C3AED|A855F7|6366F1|4F46E5)\b/i);
    expect(css).not.toMatch(/linear-gradient\([^)]*(?:purple|violet|#(?:8|9|A|B|C|D|E|F)[0-9a-fA-F]{5})/i);
    // design uses sharp/chamfered corners, not pill cards
    expect(css).not.toMatch(/border-radius\s*:\s*(?:1[2-9]|[2-9][0-9])px/);
    // key components keep explicit touch target minimums in the compact layer
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('min-width: 44px');
  });

  it('keeps mobile clear-area budget rules for all three detents and compact chips', () => {
    const css = read('responsive.css');
    expect(css).toContain(':is([data-layout="compact"], [data-layout="tablet"])[data-detent="0"] .stage-clear');
    expect(css).toContain(':is([data-layout="compact"], [data-layout="tablet"])[data-detent="1"][data-chips="true"] .stage-clear');
    expect(css).toContain(':is([data-layout="compact"], [data-layout="tablet"])[data-detent="2"] .stage-clear');
    expect(css).toContain('calc(34vh + 48px)');
    expect(css).toContain('bottom: 76vh');
    expect(css).toContain(':is([data-layout="compact"], [data-layout="tablet"])[data-detent="1"] .compact-sheet { height: 34vh; }');
    expect(css).toContain(':is([data-layout="compact"], [data-layout="tablet"])[data-detent="2"] .compact-sheet { height: 76vh; }');
    expect(css).toMatch(/\.maneuver-chips button[\s\S]*?min-height: 44px/);
    expect(css).toMatch(/\.compact-tabs button[\s\S]*?min-height: 44px/);
    expect(css).toMatch(/\.detent-buttons button[\s\S]*?height: 44px/);
  });
});
