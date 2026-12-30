// RANGE-02 shell capture entry (not executed in the blocked DSH sandbox).
// Usage: after `npm run build` and with preview running on :4173:
//   node docs/evidence/ui-shell/capture-shell.mjs
// For a system browser when bundled Chromium is absent:
//   PowerShell: $env:J36_BROWSER_CHANNEL='msedge'; node docs/evidence/ui-shell/capture-shell.mjs
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const base = (process.env.J36_PREVIEW_URL ?? 'http://127.0.0.1:4173').replace(/\/$/, '');
const channel = process.env.J36_BROWSER_CHANNEL || undefined;
const shots = [
  { file: 'shell-desktop-1440x900.png', width: 1440, height: 900, layout: 'wide', mobile: false },
  { file: 'shell-mobile-390x844.png', width: 390, height: 844, layout: 'compact', mobile: true },
];

const browser = await chromium.launch({ channel });
try {
  for (const shot of shots) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      deviceScaleFactor: 1,
      isMobile: shot.mobile,
      hasTouch: shot.mobile,
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(error.message));
    const url = base + '/?preview=maneuver';
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="app-root"][data-layout="${shot.layout}"]`, { timeout: 15000 });
    await page.evaluate(async () => { if (document.fonts && document.fonts.ready) await document.fonts.ready; });
    const diagnostics = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="app-root"]');
      const stage = document.querySelector('[data-testid="viewport-stage"]');
      const brand = document.querySelector('.brand-title');
      const mono = document.querySelector('[data-testid="hud-mach"]');
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        documentScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        layout: root?.getAttribute('data-layout') ?? null,
        mode: root?.getAttribute('data-mode') ?? null,
        stageAriaLabel: stage?.getAttribute('aria-label') ?? null,
        brandFontFamily: brand ? getComputedStyle(brand).fontFamily : null,
        monoFontFamily: mono ? getComputedStyle(mono).fontFamily : null,
        fontsStatus: document.fonts ? document.fonts.status : 'unavailable',
        previewBadgeCount: document.querySelectorAll('[data-testid="shell-preview-badge"]').length,
      };
    });
    const outPath = resolve(here, shot.file);
    await page.screenshot({ path: outPath, fullPage: false, animations: 'disabled' });
    console.log(JSON.stringify({ file: shot.file, url, diagnostics }, null, 2));
    if (errors.length > 0) throw new Error(`Console/page errors for ${shot.file}:\n${errors.join('\n')}`);
    await context.close();
  }
} finally {
  await browser.close();
}
