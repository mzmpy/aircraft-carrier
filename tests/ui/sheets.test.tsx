// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import type { AppState } from '../../src/shared/contracts';
import { SOURCE_CITATIONS } from '../../src/shared/contracts';
import { createShellHarness } from './fixtures';

beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }));
afterEach(() => cleanup());

const MODE_STATE: Partial<AppState> = { mode: 'maneuver', cameraMode: 'chase' };

function mount() {
  const h = createShellHarness(MODE_STATE);
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

describe('Sources / evidence ledger modal', () => {
  it('contains the full evidence ledger, disclaimers, size-conflict vectors and all 15 citation links', () => {
    mount();
    const trigger = screen.getByTestId('sources-open');
    trigger.focus();
    fireEvent.click(trigger);
    const sheet = screen.getByTestId('sources-sheet');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(sheet).toHaveAccessibleName('来源、证据与不确定性');
    expect(sheet).toHaveTextContent('来源、证据与不确定性');
    expect(sheet).toHaveTextContent('资料访问日期 2026-12-29');
    expect(sheet).toHaveTextContent('J-36 为非官方称谓；本演示为基于公开影像与报道的程序化外形重建');
    expect(sheet).toHaveTextContent('Unofficial reconstruction based on publicly available imagery and reporting.');
    expect(sheet).toHaveTextContent('当前三维模型固定为 P2，不提供 P1 切换');
    expect(sheet).toHaveTextContent('串列双轮主起落架');
    expect(sheet).toHaveTextContent('并排双轮小车');
    expect(sheet).toHaveTextContent('反面示例（未证实自媒体说法，不作事实依据）');
    expect(sheet).toHaveTextContent('未证实传闻');
    expect(sheet).toHaveTextContent('WS-10C');
    const ws = within(sheet).getByText(/WS-10C/);
    const wsLi = ws.closest('li');
    expect(wsLi).not.toBeNull();
    expect(wsLi!.textContent).toContain('未证实');
    expect(wsLi!.textContent).toContain('传闻');
    expect(sheet).toHaveTextContent('±5–8%');
    expect(sheet).toHaveTextContent('最大与最小说法相差约 47%');
    // Source links are explicit, safe anchors and preserve exact contract URLs.
    const sourceCards = sheet.querySelectorAll('[data-source-id]');
    expect(sourceCards).toHaveLength(15);
    const first = sheet.querySelector('#source-S1') as HTMLElement;
    expect(first).not.toBeNull();
    expect(first.textContent).toContain(SOURCE_CITATIONS[0].title);
    const link = first.querySelector('h4 a') as HTMLAnchorElement;
    expect(link).toHaveAttribute('href', SOURCE_CITATIONS[0].url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(sheet.querySelectorAll('iframe')).toHaveLength(0);
    expect(sheet.querySelectorAll('img')).toHaveLength(0);
    // Every source row has its exact URL and safe rel.
    for (const citation of SOURCE_CITATIONS) {
      const row = sheet.querySelector('#source-' + citation.id) as HTMLElement;
      expect(row).not.toBeNull();
      const anchor = row.querySelector('h4 a') as HTMLAnchorElement;
      expect(anchor.getAttribute('href')).toBe(citation.url);
      expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
      expect(row.textContent).toContain(citation.accessedDate);
    }
    // Pure SVG size conflict: three measured bars share one x=80 + metres*18 scale.
    const conflict = within(sheet).getByTestId('size-conflict');
    const bars = Array.from(conflict.querySelectorAll('[data-bar]')) as SVGRectElement[];
    expect(bars).toHaveLength(3);
    const expected = [18.898 * 18, 21.336 * 18, 27.737 * 18];
    for (let i = 0; i < 3; i += 1) {
      const width = Number(bars[i].getAttribute('width'));
      expect(width).toBeCloseTo(expected[i], 4);
      expect(Number(bars[i].getAttribute('x'))).toBe(80);
      expect(Math.abs(width / expected[i] - 1)).toBeLessThan(0.02);
    }
    expect(conflict.querySelector('svg')).toHaveAttribute('viewBox', '0 0 680 250');
    // Navigable in-sheet anchor buttons are real buttons.
    expect(within(sheet).getByRole('button', { name: '尺寸三说冲突' })).toBeInTheDocument();
  });

  it('marks the background inert, traps focus, closes on Escape and restores trigger focus', async () => {
    const { container } = mount();
    const trigger = screen.getByTestId('sources-open');
    trigger.focus();
    fireEvent.click(trigger);
    const sheet = screen.getByTestId('sources-sheet');
    const background = container.querySelector('.app-background') as HTMLElement;
    expect(background).toHaveAttribute('aria-hidden', 'true');
    expect(background.hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(within(sheet).getByTestId('sheet-close'));
    // Shift+Tab at the first tabbable wraps to the last item; Tab keeps the cycle inside.
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(sheet.contains(document.activeElement)).toBe(true);
    const last = document.activeElement;
    expect(last).not.toBe(within(sheet).getByTestId('sheet-close'));
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(sheet.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sources-sheet')).toBeNull();
    expect(background).not.toHaveAttribute('aria-hidden');
    expect(background.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('opens help and settings as accessible sheets; backdrop click closes', () => {
    const { container } = mount();
    fireEvent.click(screen.getByTestId('help-open'));
    let sheet = screen.getByTestId('help-sheet');
    expect(sheet).toHaveTextContent('飞行操作与键盘图例');
    expect(sheet).toHaveTextContent('PageUp');
    expect(sheet).toHaveTextContent('Shift+Tab');
    expect(sheet).toHaveTextContent('焦点保护');
    expect(sheet).toHaveTextContent('中止运行/暂停中的机动并改出');
    fireEvent.click(within(sheet).getByTestId('sheet-close'));
    expect(screen.queryByTestId('help-sheet')).toBeNull();
    fireEvent.click(screen.getByTestId('settings-open'));
    sheet = screen.getByTestId('settings-sheet');
    expect(sheet).toHaveTextContent('显示、动态与本地偏好');
    expect(sheet).toHaveTextContent('SHELL PREVIEW');
    expect(within(sheet).getByTestId('hud-visible-toggle')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(sheet).getByTestId('hud-visible-toggle'));
    expect(container.querySelector('.hud-optical')).toBeNull();
    expect(container.querySelector('.field-notes')).not.toBeNull();
    fireEvent.mouseDown(container.querySelector('.sheet-backdrop')!);
    expect(screen.queryByTestId('settings-sheet')).toBeNull();
  });

  it('opens the size-conflict section from the provenance subbar', () => {
    mount();
    fireEvent.click(screen.getByTestId('size-conflict-link'));
    expect(screen.getByTestId('sources-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('size-conflict')).toBeInTheDocument();
  });
});
