import { expect, test } from '@playwright/test';
import { capture, dispatch, expectNoPageErrors, flight, openLab, run, state, stepSim, stopAuto } from './helpers';

test('maneuver lab: select M6, start, live physics/HUD, pause, reset and M4 WHAT-IF banner', async ({ page }) => {
  const errors = await openLab(page);
  await stopAuto(page);
  await page.getByTestId('mode-maneuver').click();
  await expect.poll(async () => (await state(page)).mode).toBe('maneuver');
  await page.getByTestId('maneuver-card-M6').click();
  await expect.poll(async () => (await state(page)).selectedManeuverId).toBe('M6');
  await page.getByTestId('maneuver-start').click();
  await expect.poll(async () => (await state(page)).lastManeuver.status).toBe('running');
  const entry = await flight(page);
  expect(entry?.mode).toBe('maneuver');
  expect(entry?.timeSimS).toBe(0);
  await stepSim(page, 180); // exactly 1.5 s at 120 Hz
  const advanced = await flight(page);
  expect(advanced?.timeSimS).toBeGreaterThan(1.4);
  expect(advanced?.mode).toBe('maneuver');
  expect(Math.hypot((advanced?.positionWorldM.x ?? 0) - (entry?.positionWorldM.x ?? 0), (advanced?.positionWorldM.z ?? 0) - (entry?.positionWorldM.z ?? 0))).toBeGreaterThan(0.5);
  const r = await run(page);
  expect(r?.status).toBe('running');
  expect(r?.progress01).toBeGreaterThan(0);
  await expect(page.getByTestId('hud-altitude')).not.toHaveText('--');
  await expect(page.getByTestId('hud-mach')).toHaveText(/^\d\.\d{2}$/);
  await expect(page.getByTestId('strip-charts')).not.toContainText('AWAITING TELEMETRY');
  await capture(page, 'desktop-maneuver-M6');

  await dispatch(page, { type: 'SET_PAUSED', paused: true });
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await expect(page.getByTestId('paused-badge')).toBeVisible();
  await dispatch(page, { type: 'SET_PAUSED', paused: false });
  await page.getByTestId('maneuver-reset').click();
  await expect.poll(async () => (await state(page)).lastManeuver.status).toBe('idle');
  const reset = await flight(page);
  expect(reset?.timeSimS).toBe(0);
  expect(reset?.stepIndex).toBe(0);
  expect(reset?.paused).toBe(true);

  // M4 must surface the persistent WHAT-IF caveat while active.
  await page.getByTestId('maneuver-card-M4').click();
  await page.getByTestId('maneuver-start').click();
  await expect.poll(async () => (await state(page)).lastManeuver.id).toBe('M4');
  await stepSim(page, 90);
  await expect(page.getByTestId('whatif-banner')).toBeVisible();
  await expect(page.getByTestId('whatif-banner')).toContainText('WHAT-IF');
  await expect(page.getByTestId('whatif-banner')).not.toContainText('已验证性能');
  await capture(page, 'desktop-maneuver-M4-whatif');
  await page.getByTestId('maneuver-reset').click();
  await expect.poll(async () => (await state(page)).lastManeuver.status).toBe('idle');
  await expectNoPageErrors(errors);
});
