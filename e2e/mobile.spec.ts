import { expect, test } from '@playwright/test';
import { capture, expectNoPageErrors, flight, openLab, setRange, state, stepSim, stopAuto } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

interface HeaderRect { label: string; x: number; y: number; width: number; height: number; right: number; bottom: number; }

async function headerControlRects(page: import('@playwright/test').Page): Promise<HeaderRect[]> {
  return page.evaluate(() => {
    const header = document.querySelector('.site-header');
    if (!header) return [];
    const nodes = Array.from(header.querySelectorAll('.brand, button, select, .glossary-control'));
    return nodes.map((node) => {
      const el = node as HTMLElement;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { el, r, cs };
    }).filter(({ r, cs }) => r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden')
      .map(({ el, r }) => ({
        label: el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.className || el.tagName,
        x: r.left, y: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom,
      }));
  });
}

function expectHeaderRectsFit(rects: HeaderRect[], width: number, height: number): void {
  expect(rects.length).toBeGreaterThanOrEqual(6);
  for (const r of rects) {
    expect(r.x, r.label + ' left').toBeGreaterThanOrEqual(-0.5);
    expect(r.y, r.label + ' top').toBeGreaterThanOrEqual(-0.5);
    expect(r.right, r.label + ' right').toBeLessThanOrEqual(width + 0.5);
    expect(r.bottom, r.label + ' bottom').toBeLessThanOrEqual(height + 0.5);
  }
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i]; const b = rects[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      expect(overlapX > 0.5 && overlapY > 0.5, a.label + ' overlaps ' + b.label).toBe(false);
    }
  }
}



test('mobile compact header fits viewport without overlaps at 390 and 360 and glossary stays reachable via menu', async ({ page }) => {
  const errors = await openLab(page);
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(80);
    await expect(page.locator('[data-testid="app-root"]')).toHaveAttribute('data-layout', 'compact');
    // Menu must start closed so its hidden items are not counted as floating header controls.
    if (await page.getByTestId('mobile-menu-toggle').getAttribute('aria-expanded') === 'true') {
      await page.getByTestId('mobile-menu-toggle').click();
    }
    expectHeaderRectsFit(await headerControlRects(page), size.width, size.height);
    expect((await page.evaluate(() => document.documentElement.scrollWidth))).toBeLessThanOrEqual(size.width + 1);
    // Glossary trigger is now inside the compact status menu; open it and verify it is visible and reachable.
    await page.getByTestId('mobile-menu-toggle').click();
    const glossary = page.getByTestId('glossary-open');
    await expect(glossary).toBeVisible();
    const glossaryBox = await glossary.boundingBox();
    expect(glossaryBox).not.toBeNull();
    expect(glossaryBox!.x).toBeGreaterThanOrEqual(0);
    expect(glossaryBox!.x + glossaryBox!.width).toBeLessThanOrEqual(size.width + 0.5);
    const menuBox = await page.locator('.status-extra').boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(size.width + 0.5);
    await glossary.click();
    await expect(page.getByTestId('glossary-popover')).toBeVisible();
    await expect(page.getByTestId('glossary-popover')).toContainText('AoA');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('glossary-popover')).toHaveCount(0);
    await page.getByTestId('mobile-menu-toggle').click(); // close status menu again
    await expect(page.getByTestId('glossary-open')).toBeHidden(); // element remains in DOM inside the closed menu
  }
  await expectNoPageErrors(errors);
});

test('mobile 390×844: compact shell, live canvas, touch stick/throttle, inspection hotspots and no overflow', async ({ page }) => {
  const errors = await openLab(page);
  await expect(page.locator('[data-testid="app-root"]')).toHaveAttribute('data-layout', 'compact');
  const canvas = await page.getByTestId('viewport-canvas').boundingBox();
  expect(canvas!.width).toBeGreaterThanOrEqual(389);
  expect(canvas!.height).toBeGreaterThan(840);
  const s0 = await state(page);
  expect(s0.runtimeAvailable).toBe(true);
  expect(s0.boot.phase).toBe('ready');
  expect((await page.evaluate(() => document.documentElement.scrollWidth))).toBeLessThanOrEqual(391);
  await page.waitForTimeout(400);
  await capture(page, 'mobile-attract');

  await stopAuto(page);
  // Touch controls appear for manual flight unless the bottom sheet is fully expanded.
  await page.evaluate(() => window.__J36_TEST__!.dispatch({ type: 'SET_MODE', mode: 'manual' }));
  await expect.poll(async () => (await state(page)).mode).toBe('manual');
  const pad = page.getByTestId('touch-stick-pad');
  await expect(pad).toBeVisible();
  const padBox = await pad.boundingBox();
  expect(padBox).not.toBeNull();
  const before = await flight(page);
  await page.mouse.move(padBox!.x + padBox!.width / 2, padBox!.y + padBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(padBox!.x + padBox!.width * 0.8, padBox!.y + padBox!.height * 0.78, { steps: 6 });
  await stepSim(page, 60);
  const after = await flight(page);
  expect(after?.pitchRad).toBeGreaterThan((before?.pitchRad ?? 0) + 0.0005);
  await page.mouse.up();
  await setRange(page, 'touch-throttle-slider', 80);
  await expect(page.locator('output[for="touch-throttle-slider"]')).toHaveText('80%');
  await expect(page.locator('.touch-controls button[aria-label="左偏航（按住）"]')).toBeVisible();

  await page.evaluate(() => window.__J36_TEST__!.dispatch({ type: 'SET_MODE', mode: 'inspect' }));
  await expect.poll(async () => (await state(page)).mode).toBe('inspect');
  await expect(page.locator('[data-testid="app-root"]')).toHaveAttribute('data-mode', 'inspect');
  await page.getByTestId('mobile-detent-1').click();
  await page.getByTestId('mobile-tab-parts').click();
  await expect(page.getByTestId('mobile-tab-parts')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('inspect-part-list')).toBeVisible();
  await page.getByTestId('part-option-canopy').click();
  await expect.poll(async () => (await state(page)).inspection.selectedPartId).toBe('canopy');
  await expect(page.getByTestId('part-option-canopy')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mobile-tab-env').click();
  await expect(page.getByTestId('quality-select')).toBeVisible();
  await page.getByTestId('mobile-detent-0').click();
  await expect(page.getByTestId('mobile-detent-0')).toHaveAttribute('aria-pressed', 'true');
  await capture(page, 'mobile-inspection');
  expect((await page.evaluate(() => document.documentElement.scrollWidth))).toBeLessThanOrEqual(391);

  // Mobile status menu exposes sources/help (not a desktop-only path).
  await page.getByTestId('mobile-menu-toggle').click();
  await page.getByTestId('help-open').click();
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);
  await expectNoPageErrors(errors);
});
