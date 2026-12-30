import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { FIXED_DT_S, G0_MPS2, DEFAULT_AIRCRAFT_CONFIG } from '../../src/shared/contracts';
import { createSimEngine } from '../../src/sim';
import { createAircraft } from '../../src/model';
import { createEnvironment } from '../../src/environment';

const NO_WIND = { enabled: false, turbulence: 0 };
function advance(e: ReturnType<typeof createSimEngine>, s: number) {
  for (let i = 0; i < Math.round(s / FIXED_DT_S); i += 1) e.step();
}
function eng(opts: Parameters<typeof createSimEngine>[0] = {}) {
  return createSimEngine({ windConfig: NO_WIND, ...opts });
}

describe('QA reproducible numeric spot-checks (writes docs/evidence/verification/qa-metrics.json)', () => {
  it('measures energy, limits, determinism, tier budgets and sim CPU cost', () => {
    const outDir = join(process.cwd(), 'docs/evidence/verification');
    mkdirSync(outDir, { recursive: true });
    // 1. Airbrake comparison (FR-014 / FR-024)
    const brakeTrial = (airbrake: number) => {
      const e = eng({ initial: { positionWorldM: { x: 0, y: 740, z: 6500 }, pitchRad: 0, rollRad: 0, airspeedMps: 91, throttle: 0.5, gearDown: true } });
      e.setMode('manual'); e.setManualInput({ throttle: 0.5, airbrake, gearDown: true });
      advance(e, 15);
      const s = e.getState();
      return { speedMps: s.airspeedMps, kineticEnergyPerKg: 0.5 * s.airspeedMps ** 2, meanSbrDeg: s.actuators.surfacesDeg['sbr-l-up'] };
    };
    const airbrakeOff = brakeTrial(0);
    const airbrakeOn = brakeTrial(1);
    // 2. Glide energy
    const glide = eng({ initial: { positionWorldM: { x: 0, y: 11000, z: 0 }, airspeedMps: 240, throttle: 0 } });
    glide.setMode('manual'); glide.setManualInput({ throttle: 0, afterburner: 0 });
    const e0 = G0_MPS2 * glide.getState().altitudeMSLM + 0.5 * glide.getState().airspeedMps ** 2;
    let maxE = e0;
    for (let i = 0; i < 20 / FIXED_DT_S; i += 1) { glide.step(); const s = glide.getState(); maxE = Math.max(maxE, G0_MPS2 * s.altitudeMSLM + 0.5 * s.airspeedMps ** 2); }
    // 3. M1 dry thrust halved
    const m1Run = (dryThrustPerEngineN: number) => {
      const e = eng({ config: { propulsion: { dryThrustPerEngineN } }, initial: { positionWorldM: { x: 0, y: 13000, z: 0 } } });
      e.startManeuver('M1'); advance(e, 60); return e.getState().airspeedMps;
    };
    const m1Base = m1Run(DEFAULT_AIRCRAFT_CONFIG.propulsion.dryThrustPerEngineN);
    const m1Half = m1Run(DEFAULT_AIRCRAFT_CONFIG.propulsion.dryThrustPerEngineN / 2);
    // 4. Determinism and pause
    const d1 = eng(); const d2 = eng(); d1.startManeuver('M4'); d2.startManeuver('M4');
    advance(d1, 20); advance(d2, 20);
    const deterministic = JSON.stringify(d1.getState()) === JSON.stringify(d2.getState());
    d1.setPaused(true); const beforePause = JSON.stringify(d1.getState()); advance(d1, 5);
    const pauseFrozen = JSON.stringify(d1.getState()) === beforePause;
    // 5. Tier budgets
    const tiers: Record<string, unknown> = {};
    for (const quality of ['high', 'medium', 'low'] as const) {
      const a = createAircraft({ quality });
      const env = createEnvironment({ scene: new THREE.Scene(), quality });
      tiers[quality] = {
        aircraftTriangles: a.getStats().triangles, aircraftDraws: a.getStats().drawCallEstimate,
        envTriangles: env.getStats().triangles, envDraws: env.getStats().drawCallEstimate,
        airflowStreaks: env.getStats().airflowStreaks, cloudLayers: env.getStats().cloudLayers,
        cloudBillboards: env.getStats().cloudBillboards,
      };
      a.dispose(); env.dispose();
    }
    // 6. Sim CPU cost (NFR-005): warm 1000 steps then time 5000 steps
    const bench = eng(); bench.setMode('manual'); bench.setManualInput({ throttle: 0.8, pitch: 0.1 });
    advance(bench, 1000 / 120);
    const t0 = performance.now();
    for (let i = 0; i < 5000; i += 1) bench.step();
    const avgStepMs = (performance.now() - t0) / 5000;
    const report = {
      generatedBy: 'tests/qa/qa-metrics.test.ts',
      environment: { node: process.version, platform: process.platform, arch: process.arch },
      airbrake15s: { off: airbrakeOff, on: airbrakeOn, kineticDeltaJPerKg: airbrakeOff.kineticEnergyPerKg - airbrakeOn.kineticEnergyPerKg, speedDeltaMps: airbrakeOff.speedMps - airbrakeOn.speedMps },
      unpoweredGlide20s: { initialSpecificEnergy: e0, maxSpecificEnergy: maxE, relativeGain: (maxE - e0) / e0 },
      m1ThrustHalving60s: { baseAirspeedMps: m1Base, halfThrustAirspeedMps: m1Half, deltaMps: m1Base - m1Half },
      determinism: { identicalAfter20sM4: deterministic, pauseFrozen5s: pauseFrozen },
      tiers,
      simStepBenchmark: { warmupSteps: 1000, measuredSteps: 5000, averageMsPerStep: avgStepMs },
      note: 'Node-only numeric measurements; browser GPU FPS, draw calls and pixel layout remain UNVERIFIED in this sandbox.',
    };
    writeFileSync(join(outDir, 'qa-metrics.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    expect(avgStepMs).toBeLessThan(1.5);
    expect(deterministic && pauseFrozen).toBe(true);
    expect(report.airbrake15s.kineticDeltaJPerKg).toBeGreaterThan(400);
  });
});