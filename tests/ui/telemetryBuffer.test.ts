import { describe, expect, it } from 'vitest';
import { buildTelemetryCsv, createTelemetryRingBuffer } from '../../src/app/telemetryBuffer';
import { makeFlightState } from './fixtures';

describe('telemetry ring buffer and CSV export (FR-009)', () => {
  it('keeps the newest N snapshots in order and wraps safely', () => {
    const ring = createTelemetryRingBuffer(3);
    expect(ring.capacity).toBe(3);
    expect(ring.length).toBe(0);
    for (let i = 0; i < 5; i += 1) ring.push(makeFlightState({ timeSimS: i, stepIndex: i }));
    expect(ring.length).toBe(3);
    expect([0, 1, 2].map((i) => ring.at(i)?.timeSimS)).toEqual([2, 3, 4]);
    expect(ring.at(-1)).toBeNull();
    expect(ring.at(3)).toBeNull();
    expect(ring.toArray().map((s) => s.timeSimS)).toEqual([2, 3, 4]);
    ring.clear();
    expect(ring.length).toBe(0);
    expect(ring.toArray()).toEqual([]);
    expect(() => createTelemetryRingBuffer(0)).toThrow();
  });

  it('labels the export as simulation output and keeps every row aligned with the header', () => {
    const a = makeFlightState();
    const b = makeFlightState({
      timeSimS: 12.45, stepIndex: 1490, altitudeMSLM: 13010.5, airspeedMps: 399.25, mach: 1.34,
      alphaRad: 0.2, betaRad: 0, loadFactorG: 2.04, headingRad: Math.PI,
    });
    const csv = buildTelemetryCsv([a, b]);
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toContain('SIMULATION');
    expect(lines.slice(0, 3).join('\n').toLowerCase()).toContain('not measured');
    const header = lines[3].split(',');
    expect(header).toContain('time_s');
    expect(header).toContain('altitude_msl_m');
    expect(header).toContain('airspeed_mps');
    expect(header).toContain('mach');
    expect(header).toContain('alpha_deg');
    expect(header).toContain('load_factor_g');
    expect(header).toContain('airbrake_mean_deg');
    expect(header.filter((h) => h.startsWith('surface_'))).toHaveLength(17);
    expect(lines).toHaveLength(6); // 3 comments + header + 2 snapshot rows
    const rowA = lines[4].split(',');
    expect(rowA).toHaveLength(header.length);
    expect(Number(rowA[header.indexOf('time_s')])).toBe(12.4);
    expect(Number(rowA[header.indexOf('altitude_msl_m')])).toBe(13020);
    expect(Number(rowA[header.indexOf('airspeed_mps')])).toBe(401.2);
    expect(Number(rowA[header.indexOf('mach')])).toBe(1.35);
    expect(Number(rowA[header.indexOf('alpha_deg')])).toBeCloseTo(8.4, 10);
    expect(Number(rowA[header.indexOf('load_factor_g')])).toBe(1.02);
    expect(Number(rowA[header.indexOf('airbrake_mean_deg')])).toBe(20);
    expect(Number(rowA[header.indexOf('surface_ctr_5_deg')])).toBe(0);
    expect(Number(rowA[header.indexOf('surface_sbr_l_up_deg')])).toBe(20);
    // second row: values change with the provided snapshot, not fixed copy.
    const rowB = lines[5]?.split(',');
    expect(rowB).toHaveLength(header.length);
    expect(Number(rowB[header.indexOf('mach')])).toBe(1.34);
    expect(Number(rowB[header.indexOf('heading_deg')])).toBeCloseTo(180, 10);
    expect(Number(rowB[header.indexOf('beta_deg')])).toBe(0);
  });

  it('handles an empty sample list without misaligning columns', () => {
    const lines = buildTelemetryCsv([]).trimEnd().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('SIMULATION');
    expect(new Set(lines[3].split(',')).size).toBe(lines[3].split(',').length);
  });
});
