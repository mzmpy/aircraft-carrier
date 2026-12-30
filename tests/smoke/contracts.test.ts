import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT_ANCHOR_IDS,
  AIRFRAME_PART_IDS,
  DEFAULT_AIRCRAFT_CONFIG,
  DEFAULT_WIND_CONFIG,
  HOTSPOT_PART_IDS,
  MANEUVER_CATALOG,
  MANEUVER_IDS,
  P2_GEOMETRY,
  SURFACE_DEFLECTION_LIMITS_DEG,
  SURFACE_IDS,
} from '../../src/shared/contracts';

describe('copied shared contracts', () => {
  it('keeps the frozen DRY id sets and their counts unique', () => {
    expect(SURFACE_IDS).toHaveLength(17);
    expect(new Set(SURFACE_IDS).size).toBe(17);
    expect(AIRFRAME_PART_IDS).toHaveLength(24);
    expect(new Set(AIRFRAME_PART_IDS).size).toBe(24);
    expect(AIRCRAFT_ANCHOR_IDS).toHaveLength(15);
    expect(AIRCRAFT_ANCHOR_IDS).toContain('cg');
    expect(MANEUVER_IDS).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
    expect(MANEUVER_CATALOG.map((m) => m.id)).toEqual([...MANEUVER_IDS]);
    for (const id of HOTSPOT_PART_IDS) expect(AIRFRAME_PART_IDS).toContain(id);
    for (const id of SURFACE_IDS) expect(Object.keys(SURFACE_DEFLECTION_LIMITS_DEG)).toContain(id);
  });

  it('locks P2 as the only configured variant and preserves the blockout scale constants', () => {
    expect(DEFAULT_AIRCRAFT_CONFIG.variant).toBe('P2');
    expect(P2_GEOMETRY.wingspanM).toBe(19.812);
    expect(P2_GEOMETRY.lengthM).toBe(18.898);
    expect(P2_GEOMETRY.lengthM / P2_GEOMETRY.wingspanM).toBeCloseTo(0.954, 3);
    expect(DEFAULT_AIRCRAFT_CONFIG.geometry.wingspanM).toBe(P2_GEOMETRY.wingspanM);
    expect(DEFAULT_AIRCRAFT_CONFIG.propulsion.engineCount).toBe(3);
  });

  it('exposes the default wind configuration with the deterministic reveal-date seed', () => {
    expect(DEFAULT_WIND_CONFIG).toEqual({
      enabled: true, prevailingEastMps: 10, prevailingNorthMps: 6,
      turbulence: 0.15, altitudeGainPer10km: 0.35, seed: 20251028,
    });
  });
});
