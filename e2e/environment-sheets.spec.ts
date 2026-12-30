import { expect, test } from '@playwright/test';
import { capture, expectNoPageErrors, openLab, setRange, state, stopAuto } from './helpers';

test('environment and quality controls write real state; sources, help and settings sheets open/close accessibly', async ({ page }) => {
  const errors = await openLab(page);
  await stopAuto(page);
  await page.getByTestId('clouds-toggle').click();
  await expect.poll(async () => (await state(page)).envFlags.clouds).toBe(false);
  await page.getByTestId('clouds-toggle').click();
  await expect.poll(async () => (await state(page)).envFlags.clouds).toBe(true);
  await page.getByTestId('airflow-toggle').click();
  await expect.poll(async () => (await state(page)).envFlags.airflow).toBe(false);
  await page.getByTestId('airflow-toggle').click();
  await expect.poll(async () => (await state(page)).envFlags.airflow).toBe(true);
  await page.getByTestId('sun-slider').scrollIntoViewIfNeeded();
  await setRange(page, 'sun-slider', 46);
  await expect.poll(async () => (await state(page)).sunElevationDeg).toBe(46);

  await page.getByTestId('quality-select').scrollIntoViewIfNeeded();
  await page.getByTestId('quality-select').selectOption('medium');
  await expect.poll(async () => (await state(page)).quality).toBe('medium');
  expect((await state(page)).adaptiveQuality).toBe(false);
  await expect.poll(async () => (await page.evaluate(() => window.__J36_TEST__!.getRenderStats().quality))).toBe('medium');
  await page.getByTestId('quality-select').selectOption('high');
  await expect.poll(async () => (await state(page)).quality).toBe('high');
  await expect.poll(async () => (await state(page)).adaptiveQuality).toBe(false); // manual tier turns adaptive off
  await page.getByTestId('adaptive-quality-toggle').click();
  await expect.poll(async () => (await state(page)).adaptiveQuality).toBe(true);
  await page.getByTestId('adaptive-quality-toggle').click();
  await expect.poll(async () => (await state(page)).adaptiveQuality).toBe(false);
  await page.getByTestId('adaptive-quality-toggle').click();
  await expect.poll(async () => (await state(page)).adaptiveQuality).toBe(true);

  await page.getByTestId('sources-open').click();
  await expect(page.getByTestId('sources-sheet')).toBeVisible();
  await expect(page.getByTestId('sources-sheet')).toContainText('非官方');
  await expect(page.getByTestId('source-s1')).toHaveCount(1);
  await expect(page.getByTestId('sources-sheet')).toContainText('尺寸');
  await capture(page, 'desktop-sources');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sources-sheet')).toHaveCount(0);

  await page.getByTestId('help-open').click();
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await expect(page.getByTestId('help-sheet')).toContainText('W / S');
  await expect(page.getByTestId('help-sheet')).toContainText('H / ?');
  // H/? must toggle the help sheet closed as required by the key legend.
  await page.keyboard.press('h');
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-sheet')).toBeVisible();
  await page.getByTestId('reduced-motion-toggle').click();
  await expect.poll(async () => (await state(page)).reducedMotionEffective).toBe(true);
  await expect(page.locator('[data-testid="app-root"]')).toHaveAttribute('data-reduced-motion', 'true');
  await page.getByTestId('reduced-motion-toggle').click();
  await page.getByTestId('sheet-close').click();
  await expect(page.getByTestId('settings-sheet')).toHaveCount(0);
  await expectNoPageErrors(errors);
});
