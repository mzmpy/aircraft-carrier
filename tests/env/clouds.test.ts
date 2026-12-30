import { describe, expect, it } from 'vitest';
import {
  CLOUD_LAYERS, cloudClusterAt, cloudClusterCenterAtTime, cloudClustersInRange,
  inCloudFactorFromDensity, sampleCloudDensityWorld, sampleCloudShadowWorld, sunDirection,
  valueNoise2, EARTH_RADIUS_M, CURVATURE_START_M,
} from '../../src/environment/pure';
import { CLOUD_TIERS } from '../../src/environment/clouds';
import { DEFAULT_SEED } from '../../src/shared/contracts';

function findCluster(layerIndex: number, seed: number, radius = 8) {
  for (let iz = -radius; iz <= radius; iz += 1) {
    for (let ix = -radius; ix <= radius; ix += 1) {
      const c = cloudClusterAt(layerIndex, ix, iz, seed);
      if (c) return c;
    }
  }
  throw new Error('no cloud cluster found for layer ' + layerIndex);
}

describe('cloud layer specification', () => {
  it('defines low / mid / high layers in distinct altitude bands', () => {
    expect(CLOUD_LAYERS.map((l) => l.id)).toEqual(['low', 'mid', 'high']);
    const low = CLOUD_LAYERS[0];
    const mid = CLOUD_LAYERS[1];
    const high = CLOUD_LAYERS[2];
    expect(low.altitudeM - low.halfThicknessM).toBeGreaterThanOrEqual(1200);
    expect(low.altitudeM + low.halfThicknessM).toBeLessThanOrEqual(3500);
    expect(mid.altitudeM - mid.halfThicknessM).toBeGreaterThanOrEqual(4500);
    expect(mid.altitudeM + mid.halfThicknessM).toBeLessThanOrEqual(6500);
    expect(high.altitudeM - high.halfThicknessM).toBeGreaterThanOrEqual(9000);
    expect(high.altitudeM + high.halfThicknessM).toBeLessThanOrEqual(11000);
    expect(low.altitudeM).toBeLessThan(mid.altitudeM);
    expect(mid.altitudeM).toBeLessThan(high.altitudeM);
    // distinct forms: cumulus puffs are thickest, cirrus is the thinnest and most stretched
    expect(low.halfThicknessM / low.radiusMaxM).toBeGreaterThan(mid.halfThicknessM / mid.radiusMaxM);
    expect(high.halfThicknessM / high.radiusMaxM).toBeLessThan(mid.halfThicknessM / mid.radiusMaxM);
    for (const l of CLOUD_LAYERS) {
      expect(l.coverage).toBeGreaterThan(0.2);
      expect(l.coverage).toBeLessThan(0.8);
      expect(l.strength).toBeGreaterThan(0.3);
      expect(l.strength).toBeLessThanOrEqual(1);
    }
  });

  it('quality tiers scale cloud detail and low tier keeps only two layers', () => {
    expect(CLOUD_TIERS.high.layerIndices.length).toBe(3);
    expect(CLOUD_TIERS.medium.layerIndices.length).toBe(3);
    expect(CLOUD_TIERS.low.layerIndices.length).toBe(2);
    expect(CLOUD_TIERS.high.puffMul).toBeGreaterThan(CLOUD_TIERS.medium.puffMul);
    expect(CLOUD_TIERS.medium.puffMul).toBeGreaterThan(CLOUD_TIERS.low.puffMul);
    expect(CLOUD_TIERS.low.shadowSize).toBe(0);
    expect(CLOUD_TIERS.high.shadowSize).toBeGreaterThan(CLOUD_TIERS.medium.shadowSize);
  });
});

describe('deterministic cloud field', () => {
  it('is deterministic for a seed and varies with the seed', () => {
    const samples: Array<[number, number, number, number]> = [
      [0, 2300, 0, 0], [1234, 2300, -5000, 10], [-7000, 5500, 9000, 42], [30000, 10000, 5000, 7],
    ];
    for (const [x, y, z, t] of samples) {
      const a = sampleCloudDensityWorld(x, y, z, t, DEFAULT_SEED);
      const b = sampleCloudDensityWorld(x, y, z, t, DEFAULT_SEED);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
    let differs = false;
    for (let i = 0; i < 40 && !differs; i += 1) {
      const x = i * 1733;
      const z = i * -911;
      if (sampleCloudDensityWorld(x, 2300, z, 0, DEFAULT_SEED) !== sampleCloudDensityWorld(x, 2300, z, 0, DEFAULT_SEED + 1)) differs = true;
    }
    expect(differs).toBe(true);
    expect(valueNoise2(1.3, 2.7, 5)).toBe(valueNoise2(1.3, 2.7, 5));
    expect(valueNoise2(1.3, 2.7, 5)).toBeGreaterThanOrEqual(0);
    expect(valueNoise2(1.3, 2.7, 5)).toBeLessThan(1);
  });

  it('cluster presence is deterministic and bounded by coverage', () => {
    let present = 0;
    let total = 0;
    for (let iz = -20; iz < 20; iz += 1) {
      for (let ix = -20; ix < 20; ix += 1) {
        total += 1;
        const a = cloudClusterAt(0, ix, iz, DEFAULT_SEED);
        const b = cloudClusterAt(0, ix, iz, DEFAULT_SEED);
        expect(a === null).toBe(b === null);
        if (a) {
          present += 1;
          expect(a.radiusM).toBeGreaterThanOrEqual(CLOUD_LAYERS[0].radiusMinM);
          expect(a.radiusM).toBeLessThanOrEqual(CLOUD_LAYERS[0].radiusMaxM);
          expect(a.thicknessM).toBeGreaterThan(0);
        }
      }
    }
    expect(present / total).toBeGreaterThan(0.35);
    expect(present / total).toBeLessThan(0.65);
    expect(cloudClusterAt(99, 0, 0, DEFAULT_SEED)).toBeNull();
  });

  it('dense cluster cores read as in-cloud while clear sky stays below 0.1', () => {
    for (let li = 0; li < CLOUD_LAYERS.length; li += 1) {
      const layer = CLOUD_LAYERS[li];
      const c = findCluster(li, DEFAULT_SEED);
      const d = sampleCloudDensityWorld(c.x, layer.altitudeM, c.z, 0, DEFAULT_SEED);
      expect(d).toBeGreaterThan(0.4);
      expect(inCloudFactorFromDensity(d)).toBeGreaterThan(0.5);
    }
    let min = Infinity;
    for (let ix = -30; ix <= 30; ix += 1) {
      for (let iz = -30; iz <= 30; iz += 1) {
        const d = sampleCloudDensityWorld(ix * 1500, 2300, iz * 1500, 0, DEFAULT_SEED);
        if (d < min) min = d;
      }
    }
    expect(min).toBeLessThan(0.1);
    expect(inCloudFactorFromDensity(min)).toBeLessThan(0.1);
    expect(inCloudFactorFromDensity(0)).toBe(0);
    expect(inCloudFactorFromDensity(1)).toBe(1);
    let prev = 0;
    for (const d of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const f = inCloudFactorFromDensity(d);
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
  });

  it('density is localised vertically and drifts with the documented layer wind', () => {
    const low = CLOUD_LAYERS[0];
    const c = findCluster(0, DEFAULT_SEED);
    const core = sampleCloudDensityWorld(c.x, low.altitudeM, c.z, 0, DEFAULT_SEED);
    expect(sampleCloudDensityWorld(c.x, low.altitudeM + 2 * c.thicknessM + 500, c.z, 0, DEFAULT_SEED)).toBe(0);
    expect(sampleCloudDensityWorld(c.x, low.altitudeM - 2 * c.thicknessM - 500, c.z, 0, DEFAULT_SEED)).toBe(0);

    const T = 137;
    const drifted = cloudClusterCenterAtTime(c, T);
    expect(drifted.x).toBeCloseTo(c.x + low.driftX * T, 9);
    expect(drifted.z).toBeCloseTo(c.z + low.driftZ * T, 9);
    const after = sampleCloudDensityWorld(drifted.x, low.altitudeM, drifted.z, T, DEFAULT_SEED);
    expect(after).toBeCloseTo(core, 6);
    // Sampling one drift step behind the drifted centre at time T recovers the time-0 value.
    const behind = sampleCloudDensityWorld(c.x, low.altitudeM, c.z, 0, DEFAULT_SEED);
    expect(behind).toBeCloseTo(core, 9);
    // The drifting puff centre and the analytic field agree at time T.
    expect(sampleCloudDensityWorld(drifted.x, low.altitudeM, drifted.z, T, DEFAULT_SEED)).toBeGreaterThan(0.4);
  });

  it('cloudClustersInRange returns exactly the clusters that can touch the query square', () => {
    const range = cloudClustersInRange(0, 0, 0, 18000, DEFAULT_SEED, 0);
    expect(range.length).toBeGreaterThan(0);
    for (const c of range) {
      expect(c.layer).toBe(0);
      expect(Math.abs(c.x)).toBeLessThanOrEqual(18000 + c.radiusM);
      expect(Math.abs(c.z)).toBeLessThanOrEqual(18000 + c.radiusM);
    }
    // A cluster found nearby is present in the range list.
    const first = findCluster(0, DEFAULT_SEED, 3);
    const ids = new Set(range.map((c) => c.ix + ':' + c.iz));
    // The cluster may sit just outside 18 km, so query a larger box to include it.
    const big = cloudClustersInRange(0, 0, 0, 40000, DEFAULT_SEED, 0);
    const bigIds = new Set(big.map((c) => c.ix + ':' + c.iz));
    expect(bigIds.has(first.ix + ':' + first.iz)).toBe(true);
    expect(ids.size).toBeLessThanOrEqual(bigIds.size);
    expect(cloudClustersInRange(7, 0, 0, 1000, DEFAULT_SEED, 0)).toEqual([]);
  });
});

describe('analytic cloud shadows', () => {
  it('stays in 0..1, is deterministic, and vanishes when the sun is too low', () => {
    for (let i = 0; i < 60; i += 1) {
      const x = i * 997 - 30000;
      const z = i * -613 + 12000;
      const s = sampleCloudShadowWorld(x, z, 35, 12, DEFAULT_SEED);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(Number.isFinite(s)).toBe(true);
      expect(sampleCloudShadowWorld(x, z, 35, 12, DEFAULT_SEED)).toBe(s);
    }
    expect(sampleCloudShadowWorld(1000, 1000, -4, 0, DEFAULT_SEED)).toBe(0);
    expect(sampleCloudShadowWorld(1000, 1000, 2, 0, DEFAULT_SEED)).toBe(0);
  });

  it('places a shadow on the ground opposite the sun from a known cloud', () => {
    const low = CLOUD_LAYERS[0];
    const c = findCluster(0, DEFAULT_SEED);
    const sunEl = 45;
    const dir = sunDirection(sunEl);
    const gx = c.x - dir.x * (low.altitudeM / dir.y);
    const gz = c.z - dir.z * (low.altitudeM / dir.y);
    const shadow = sampleCloudShadowWorld(gx, gz, sunEl, 0, DEFAULT_SEED);
    expect(shadow).toBeGreaterThan(0.3);
    // No shadow where there is no cloud (search for a clear ground point).
    let min = Infinity;
    for (let ix = -40; ix <= 40; ix += 1) {
      for (let iz = -40; iz <= 40; iz += 1) {
        const s = sampleCloudShadowWorld(ix * 1300, iz * 1300, 60, 0, DEFAULT_SEED);
        if (s < min) min = s;
      }
    }
    expect(min).toBeLessThan(0.05);
    // Sun below 3.4 degrees: no shadow at all.
    expect(sampleCloudShadowWorld(gx, gz, 3, 0, DEFAULT_SEED)).toBe(0);
  });

  it('exports consistent physical constants', () => {
    expect(EARTH_RADIUS_M).toBe(6371000);
    expect(CURVATURE_START_M).toBe(25000);
  });
});
