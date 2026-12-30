import { expect, test } from '@playwright/test';
import { capture, expectNoPageErrors, flight, openLab, state, stopAuto } from './helpers';

test('boot: production-style live experience replaces SHELL PREVIEW with real telemetry', async ({ page }) => {
  const errors = await openLab(page);
  await expect(page).toHaveTitle(/RANGE-02 · J-36/);
  await expect(page.getByTestId('unofficial-badge')).toBeVisible();
  await expect(page.getByTestId('provenance-watermark')).toBeVisible();
  await expect(page.getByTestId('provenance-watermark')).toContainText('非官方重建');
  await expect(page.getByTestId('sim-telemetry-badge')).toContainText('SIM 遥测');
  await expect(page.getByTestId('shell-preview-badge')).toHaveCount(0);
  await expect(page.getByTestId('viewport-stage')).toBeVisible();
  await expect(page.getByTestId('hud-mach')).toHaveText(/^\d\.\d{2}$/);
  const s = await state(page);
  expect(s.boot.phase).toBe('ready');
  expect(s.runtimeAvailable).toBe(true);
  expect(s.error).toBeNull();
  const f = await flight(page);
  expect(f?.mode).toBe('attract');
  expect(Number.isFinite(f?.mach)).toBe(true);
  expect(Number.isFinite(f?.positionWorldM.y)).toBe(true);
  const stats = await page.evaluate(() => window.__J36_TEST__!.getRenderStats());
  expect(stats.quality).toBe('high');
  expect(stats.triangles).toBeGreaterThan(10_000);
  expect(stats.drawCalls).toBeGreaterThan(0);
  expect(stats.visibleStageRectPx.width).toBeGreaterThan(400);
  const canvas = await page.getByTestId('viewport-canvas').boundingBox();
  expect(canvas!.width).toBeGreaterThan(1300);
  expect(canvas!.height).toBeGreaterThan(800);
  await page.waitForTimeout(600);
  await capture(page, 'desktop-attract');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expectNoPageErrors(errors);
});

test('attract: skip-intro overrides cinematic autoplay, and camera buttons remain keyboard reachable', async ({ page }) => {
  const errors = await openLab(page);
  await expect(page.getByTestId('skip-intro')).toBeVisible();
  await page.getByTestId('skip-intro').click();
  await expect.poll(async () => (await state(page)).cameraMode).toBe('chase');
  await expect(page.getByTestId('camera-mode-chase')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('camera-mode-nose').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).cameraMode).toBe('nose');
  await page.getByTestId('camera-mode-orbit').click();
  await expect.poll(async () => (await state(page)).cameraMode).toBe('orbit');
  // Keep the simulation alive for real UI feedback, then stop for stable teardown.
  await stopAuto(page);
  await expectNoPageErrors(errors);
});
