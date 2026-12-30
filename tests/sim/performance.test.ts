import { describe, expect, it } from 'vitest';
import { createSimEngine } from '../../src/sim';

/**
 * NFR-005 sanity check: the fixed-step physics must stay far below the per-frame render budget.
 * The hard bound is a mean ≤ 1.5 ms/step (target: mean < 0.5 ms, median ≤ 1.0 ms). The measured
 * numbers are also recorded in docs/flight-model.md.
 */
describe('NFR-005 simulation CPU budget', () => {
  it('attract-mode step cost stays below the 1.5 ms mean bound (warm-up 500, measure 2000)', () => {
    const engine = createSimEngine();
    for (let i = 0; i < 500; i += 1) engine.step();
    const samples: number[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const t0 = performance.now();
      engine.step();
      samples.push(performance.now() - t0);
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const mean = samples.reduce((acc, v) => acc + v, 0) / samples.length;
    const median = sorted[Math.floor(sorted.length * 0.5)];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    // eslint-disable-next-line no-console
    console.log(`[NFR-005] sim step mean=${mean.toFixed(4)} ms median=${median.toFixed(4)} ms p95=${p95.toFixed(4)} ms (n=${samples.length})`);
    expect(Number.isFinite(mean)).toBe(true);
    expect(mean).toBeLessThan(1.5);
    expect(median).toBeLessThan(1.0);
  });

  it('a full six-maneuver-style workload does not leak state between episodes', () => {
    const e = createSimEngine();
    for (let i = 0; i < 2400; i += 1) e.step();
    const attract = e.getState();
    expect(attract.stepIndex).toBe(2400);
    expect(Number.isFinite(attract.positionWorldM.x)).toBe(true);
    e.startManeuver('M1');
    for (let i = 0; i < 120; i += 1) e.step();
    expect(e.getManeuverRun().status).toBe('running');
    e.reset();
    expect(e.getState().stepIndex).toBe(0);
    expect(e.getState().timeSimS).toBe(0);
    expect(e.getState().mode).toBe('attract');
  });
});
