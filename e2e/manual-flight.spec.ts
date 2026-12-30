import { expect, test } from '@playwright/test';
import { capture, expectNoPageErrors, flight, openLab, state, stepSim, stopAuto } from './helpers';

test('manual flight: keyboard stick takes over into assisted mode and real pitch changes', async ({ page }) => {
  const errors = await openLab(page);
  await stopAuto(page);
  await page.getByTestId('mode-manual').click();
  await expect.poll(async () => (await state(page)).mode).toBe('manual');
  await page.getByTestId('viewport-stage').focus();
  const before = await flight(page);
  await page.keyboard.down('s');
  await page.waitForTimeout(30);
  await stepSim(page, 90); // 0.75 s of real fixed-step simulation
  const after = await flight(page);
  expect(after?.mode).toBe('manual');
  expect(after?.pitchRad).toBeGreaterThan((before?.pitchRad ?? 0) + 0.001);
  expect(after?.timeSimS).toBeGreaterThan(0);
  await page.keyboard.up('s');

  // P toggles pause via the global key map while the stage is focused.
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).paused).toBe(false);
  await capture(page, 'desktop-manual');

  // R resets manual flight back to a clean attract scenario.
  await page.keyboard.press('r');
  await expect.poll(async () => (await state(page)).mode).toBe('attract');
  const reset = await flight(page);
  expect(reset?.mode).toBe('attract');
  expect(reset?.timeSimS).toBe(0);

  // Help/legend is reachable by keyboard and states the real key map.
  await page.getByTestId('viewport-stage').focus();
  await page.keyboard.press('h');
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await expect(page.getByTestId('help-sheet')).toContainText('W / S');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);
  await expectNoPageErrors(errors);
});
