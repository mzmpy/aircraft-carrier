import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  AIRFRAME_PART_IDS, HOTSPOT_PART_IDS, MANEUVER_CATALOG, MANEUVER_IDS,
  PART_PROVENANCE, SOURCE_CITATIONS, SURFACE_IDS,
} from '../../src/shared/contracts';

const ROOT = process.cwd();
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function srcTexts(subdir: string): Array<{ file: string; text: string }> {
  const root = join(ROOT, subdir);
  return walk(root).filter((f) => /\.(ts|tsx|css|html|mjs|js)$/.test(f))
    .map((f) => ({ file: relative(ROOT, f).replace(/\\/g, '/'), text: readFileSync(f, 'utf8') }));
}

const EXPECTED_BADGES: Record<string, string> = {
  M1: '分析预期 C · 未证实',
  M2: '仿真推演 D · 非实测',
  M3: '物理研究 D · 非优势项',
  M4: 'WHAT-IF · P2 TVC 假设',
  M5: '仿真推演 D · 非实测',
  M6: '影像支持 A · 参数为仿真',
};

describe('QA independent honesty, provenance and offline checks', () => {
  it('has no direct pose/velocity overrides, Math.random, eval or remote loaders in product code', () => {
    const sim = srcTexts('src/sim');
    for (const { file, text } of sim) {
      expect(text, file).not.toMatch(/(positionWorldM|velocityWorldMps|orientationWorld)\s*=/);
    }
    expect(MANEUVER_CATALOG.every((m) => (m as unknown as Record<string, unknown>).controllerType !== undefined)).toBe(false);
    const src = srcTexts('src');
    for (const { file, text } of src) {
      expect(text, file).not.toMatch(/Math\.random\s*\(/);
      expect(text, file).not.toMatch(/\beval\s*\(|new Function\s*\(/);
      expect(text, file).not.toMatch(/\b(TextureLoader|FileLoader|ImageLoader)\b/);
      if (!file.endsWith('src/shared/contracts.ts')) {
        const urls = text.match(/https?:\/\/[^\s'"()<>]+/g) ?? [];
        expect(urls.filter((u) => !u.startsWith('http://www.w3.org/2000/svg')), file).toEqual([]);
      }
    }
  });

  it('matches frozen maneuver catalogue, badges, provenance keys and evidence grades', () => {
    expect([...MANEUVER_IDS]).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
    expect(MANEUVER_CATALOG.map((m) => m.id)).toEqual([...MANEUVER_IDS]);
    for (const m of MANEUVER_CATALOG) {
      expect(m.badgeZh).toBe(EXPECTED_BADGES[m.id]);
      expect(m.phases.length).toBeGreaterThanOrEqual(2);
      expect(m.sourceIds.length).toBeGreaterThan(0);
    }
    expect(Object.keys(PART_PROVENANCE).sort()).toEqual([...AIRFRAME_PART_IDS].sort());
    expect(HOTSPOT_PART_IDS.length).toBeGreaterThanOrEqual(16);
    expect(HOTSPOT_PART_IDS.every((id) => (AIRFRAME_PART_IDS as readonly string[]).includes(id))).toBe(true);
    expect(SURFACE_IDS).toHaveLength(17);
    const m4 = MANEUVER_CATALOG.find((m) => m.id === 'M4')!;
    expect(m4.uncertaintyZh).toContain('WHAT-IF');
    expect(m4.uncertaintyZh).toContain('非 J-36 已验证性能');
  });

  it('lists the 15 dossier citations with usable click-only links and matches the bilingual disclaimers', () => {
    expect(SOURCE_CITATIONS).toHaveLength(15);
    expect(SOURCE_CITATIONS.map((s) => s.id)).toEqual(Array.from({ length: 15 }, (_, i) => 'S' + (i + 1)));
    for (const s of SOURCE_CITATIONS) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.accessedDate).toBe('2026-12-29');
      expect(s.title.length).toBeGreaterThan(5);
      expect(s.publisher.length).toBeGreaterThan(1);
    }
    const deck = new Set(SOURCE_CITATIONS.map((s) => s.url));
    expect(deck.size).toBe(15);
    const dossier = readFileSync(join(ROOT, 'docs/research/j36-source-dossier.md'), 'utf8');
    const sourcesSheet = readFileSync(join(ROOT, 'src/ui/SourcesSheet.tsx'), 'utf8');
    for (const s of SOURCE_CITATIONS) expect(dossier, s.id).toContain(s.url);
    expect(dossier).toContain('Unofficial reconstruction based on publicly available imagery and reporting. Not affiliated with or endorsed by any government or manufacturer. \'J-36\' is an unofficial designation.');
    expect(sourcesSheet).toContain('Unofficial reconstruction based on publicly available imagery and reporting. Not affiliated with or endorsed by any government or manufacturer.');
    expect(sourcesSheet).toContain('外链仅在用户点击后打开');
    expect(sourcesSheet).toContain('rel="noopener noreferrer"');
    expect(sourcesSheet).toContain('网传 3×WS-10C');
    expect(sourcesSheet).toContain('未经任何官方或实测证实');
    expect(sourcesSheet).not.toContain('官方确认的第六代');
    expect(sourcesSheet).not.toContain('J-36 已服役');
  });

  it('uses the RANGE-02 local font stack with no generic SaaS fonts or purple gradients in CSS', () => {
    const css = srcTexts('src/styles').map((f) => f.text).join('\n');
    expect(css).toContain('Chakra Petch');
    expect(css).toContain('Sometype Mono');
    expect(css).toContain('Noto Sans SC');
    expect(css).not.toMatch(/\b(Inter|Roboto|Arial)\b/);
    expect(css).not.toMatch(/linear-gradient\([^)]*(purple|#8b5cf6|hsl\(\s*2[6-9][0-9])/i);
    expect(css).toMatch(/:focus-visible/);
    expect(css).toMatch(/env\(safe-area-inset-/);
    expect(css).toMatch(/@media\s*\(min-width:\s*768px\)/);
    expect(css).toMatch(/@media\s*\(max-width:\s*1023px\)/);
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  it('bundles no third-party imagery and only local assets in built HTML', () => {
    const assets = walk(join(ROOT, 'src')).concat(walk(join(ROOT, 'public')));
    expect(assets.filter((f) => /\.(jpe?g|png|webp|gif|hdr|exr|svg)$/i.test(f))).toEqual([]);
    const html = readFileSync(join(ROOT, 'dist/index.html'), 'utf8');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).toMatch(/\/assets\/index-.*\.js/);
    expect(html).toMatch(/\/assets\/index-.*\.css/);
  });
});
