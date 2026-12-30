import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

declare global {
  interface Window { __J36_TEST__?: import('../src/shared/contracts').J36TestApi }
}

export async function openLab(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().includes('favicon')) return;
    errors.push(`console.error: ${message.text()}`);
  });
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* storage disabled */ } });
  await page.goto('/?test=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const api = window.__J36_TEST__;
    if (!api) return false;
    const state = api.getAppState();
    return state.boot.phase === 'ready' && state.runtimeAvailable === true && state.error === null;
  }, null, { timeout: 90_000 });
  await expect(page.getByTestId('viewport-canvas')).toBeVisible();
  await expect(page.getByTestId('loading-overlay')).toHaveCount(0);
  return errors;
}

export async function stopAuto(page: Page): Promise<void> {
  await page.evaluate(() => window.__J36_TEST__!.setAutoLoop(false));
}

export async function stepSim(page: Page, steps: number): Promise<void> {
  await page.evaluate((n) => { window.__J36_TEST__!.stepSimulation(n); }, steps);
}

export async function state(page: Page) { return page.evaluate(() => window.__J36_TEST__!.getAppState()); }
export async function flight(page: Page) { return page.evaluate(() => window.__J36_TEST__!.getFlightState()); }
export async function run(page: Page) { return page.evaluate(() => window.__J36_TEST__!.getManeuverRun()); }
export async function dispatch(page: Page, action: import('../src/shared/contracts').AppAction): Promise<void> {
  await page.evaluate((a) => window.__J36_TEST__!.dispatch(a), action);
}

/** Drive a controlled React range input through the native value setter + input event. */
export async function setRange(page: Page, testId: string, value: number): Promise<void> {
  await page.getByTestId(testId).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

export async function capture(page: Page, name: string): Promise<void> {
  mkdirSync('docs/evidence/integration', { recursive: true });
  await page.screenshot({ path: `docs/evidence/integration/${name}.png`, animations: 'disabled' });
}

export async function expectNoPageErrors(errors: string[]): Promise<void> {
  expect(errors, errors.join('\n')).toEqual([]);
}
