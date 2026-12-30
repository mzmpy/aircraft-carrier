import { describe, expect, it } from 'vitest';
import {
  computeSkySample, curvatureDropM, horizonDipRad, mixHex, parseHex, sunDirection,
  EARTH_RADIUS_M, HAZE_BASE_EXTINCTION, SCALE_HEIGHT_M,
} from '../../src/environment/pure';
import type { QualityTier } from '../../src/shared/contracts';

const TIERS: QualityTier[] = ['low', 'medium', 'high'];
const HEX = /^#[0-9a-f]{6}$/;

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('computeSkySample — altitude and sun dependence', () => {
  it('returns well-formed hex colours and positive light values for the whole envelope', () => {
    for (const quality of TIERS) {
      for (const alt of [-500, 0, 2500, 8000, 12000, 20000, 32000]) {
        for (const sun of [-4, -1, 0, 2, 8, 26, 50, 75]) {
          const s = computeSkySample(alt, sun, quality);
          expect(s.zenithHex).toMatch(HEX);
          expect(s.horizonHex).toMatch(HEX);
          expect(s.sunLightColorHex).toMatch(HEX);
          expect(Number.isFinite(s.hazeDensity)).toBe(true);
          expect(s.hazeDensity).toBeGreaterThan(0);
          expect(s.sunLightIntensity).toBeGreaterThan(0);
          expect(Number.isFinite(s.sunLightIntensity)).toBe(true);
          expect(s.hemiIntensity).toBeGreaterThanOrEqual(0);
          expect(s.starVisibility).toBeGreaterThanOrEqual(0);
          expect(s.starVisibility).toBeLessThanOrEqual(1);
          expect(s.skyOpticalDepthScale).toBeGreaterThan(0);
          expect(s.skyOpticalDepthScale).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('optical depth and haze density fall with altitude while the zenith darkens', () => {
    const alts = [0, 3000, 8500, 12000, 20000, 32000];
    let lastDepth = Infinity;
    let lastHaze = Infinity;
    let lastZenith = Infinity;
    for (const alt of alts) {
      const s = computeSkySample(alt, 30, 'high');
      expect(s.skyOpticalDepthScale).toBeLessThan(lastDepth);
      expect(s.hazeDensity).toBeLessThan(lastHaze);
      // Day zenith gets darker as the rarefied high-altitude sky reveals deep blue/black
      // (8-bit hex rounding can plateau near the top of the envelope).
      expect(luminance(s.zenithHex)).toBeLessThanOrEqual(lastZenith);
      lastDepth = s.skyOpticalDepthScale;
      lastHaze = s.hazeDensity;
      lastZenith = luminance(s.zenithHex);
    }
    expect(luminance(computeSkySample(0, 30, 'high').zenithHex))
      .toBeGreaterThan(luminance(computeSkySample(20000, 30, 'high').zenithHex) + 0.1);
    expect(computeSkySample(0, 30, 'high').skyOpticalDepthScale).toBeCloseTo(1, 6);
    expect(computeSkySample(8500, 30, 'high').skyOpticalDepthScale).toBeCloseTo(Math.exp(-1), 3);
    expect(computeSkySample(0, 30, 'high').hazeDensity).toBeCloseTo(HAZE_BASE_EXTINCTION, 6);
  });

  it('sun light grows and warms from night through twilight to day', () => {
    const night = computeSkySample(0, -4, 'high');
    const twilight = computeSkySample(0, 1, 'high');
    const day = computeSkySample(0, 30, 'high');
    const noon = computeSkySample(0, 75, 'high');
    expect(night.sunLightIntensity).toBeLessThan(twilight.sunLightIntensity);
    expect(twilight.sunLightIntensity).toBeLessThan(day.sunLightIntensity);
    expect(day.sunLightIntensity).toBeLessThanOrEqual(noon.sunLightIntensity + 1e-9);
    expect(night.hemiIntensity).toBeLessThan(day.hemiIntensity);
    // Twilight light is warmer (redder relative to blue) than noon light.
    const tw = parseHex(twilight.sunLightColorHex);
    const dn = parseHex(day.sunLightColorHex);
    expect(tw[0] - tw[2]).toBeGreaterThan(dn[0] - dn[2]);
    // Zenith and horizon are clearly different hues at day.
    expect(day.zenithHex).not.toBe(day.horizonHex);
    expect(luminance(day.horizonHex)).toBeGreaterThan(luminance(day.zenithHex));
  });

  it('stars are hidden at a sea-level day, visible at night, and faintly present at 20 km', () => {
    expect(computeSkySample(0, 30, 'high').starVisibility).toBe(0);
    expect(computeSkySample(0, 10, 'high').starVisibility).toBe(0);
    expect(computeSkySample(0, -4, 'high').starVisibility).toBeGreaterThan(0.8);
    const high = computeSkySample(20000, 26, 'high').starVisibility;
    expect(high).toBeGreaterThan(0.1);
    expect(high).toBeLessThan(0.5);
    expect(computeSkySample(32000, 26, 'high').starVisibility).toBeGreaterThanOrEqual(high);
  });

  it('clamps altitude and sun elevation and stays finite for out-of-range input', () => {
    const clamped = computeSkySample(32000, 75, 'medium');
    const over = computeSkySample(999999, 400, 'medium');
    const under = computeSkySample(-9999, -400, 'medium');
    expect(over).toEqual(clamped);
    expect(under).toEqual(computeSkySample(-500, -4, 'medium'));
    expect(Number.isFinite(computeSkySample(Number.NaN, Number.NaN, 'low').sunLightIntensity)).toBe(true);
  });

  it('is deterministic and differs only slightly across quality tiers', () => {
    for (const q of TIERS) {
      expect(computeSkySample(4200, 17, q)).toEqual(computeSkySample(4200, 17, q));
    }
    const low = computeSkySample(4200, 17, 'low');
    const high = computeSkySample(4200, 17, 'high');
    expect(low.zenithHex).toBe(high.zenithHex);
    expect(low.horizonHex).toBe(high.horizonHex);
    expect(low.hazeDensity).toBeGreaterThan(high.hazeDensity);
    expect(low.hazeDensity / high.hazeDensity).toBeLessThan(1.15);
  });

  it('mixHex and parseHex round-trip', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(parseHex('#ff8000')).toEqual([1, 128 / 255, 0]);
  });
});

describe('sun direction, horizon dip and curvature drop', () => {
  it('sunDirection is a unit vector whose elevation matches the requested angle', () => {
    for (const el of [-4, 0, 10, 26, 45, 75]) {
      const d = sunDirection(el);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 10);
      expect((Math.asin(d.y) * 180) / Math.PI).toBeCloseTo(el, 6);
    }
    expect(sunDirection(80)).toEqual(sunDirection(75));
    expect(sunDirection(30).y).toBeGreaterThan(sunDirection(10).y);
  });

  it('horizon dip grows with altitude like a spherical-Earth limb', () => {
    expect(horizonDipRad(0)).toBe(0);
    expect(horizonDipRad(-50)).toBe(0);
    let prev = 0;
    for (const alt of [1000, 5000, 10000, 20000, 32000]) {
      const dip = horizonDipRad(alt);
      expect(dip).toBeGreaterThan(prev);
      prev = dip;
    }
    // 10 km: acos(R/(R+h)) ~ sqrt(2h/R) = 0.056 rad (3.2 deg)
    expect(horizonDipRad(10000)).toBeCloseTo(0.056, 2);
    expect(horizonDipRad(20000)).toBeLessThan(0.09);
  });

  it('curvature drop is zero inside 25 km and quadratic beyond', () => {
    expect(curvatureDropM(0)).toBe(0);
    expect(curvatureDropM(24999)).toBe(0);
    expect(curvatureDropM(25000)).toBe(0);
    const d = curvatureDropM(50000);
    expect(d).toBeCloseTo((25000 * 25000) / (2 * EARTH_RADIUS_M), 6);
    expect(curvatureDropM(100000)).toBeGreaterThan(d * 8);
    expect(SCALE_HEIGHT_M).toBe(8500);
  });
});
