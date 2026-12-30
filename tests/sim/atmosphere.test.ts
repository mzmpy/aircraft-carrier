import { describe, expect, it } from 'vitest';
import { sampleISAAtmosphere } from '../../src/sim';
import {
  G0_MPS2,
  GAMMA_AIR,
  MAX_ATMOS_ALTITUDE_M,
  MIN_ATMOS_ALTITUDE_M,
  R_AIR_SPECIFIC,
} from '../../src/shared/contracts';

describe('ISA atmosphere (FR-010)', () => {
  it('matches standard-table anchors at 0 / 11 / 20 / 32 km', () => {
    const a0 = sampleISAAtmosphere(0);
    expect(a0.temperatureK).toBeCloseTo(288.15, 6);
    expect(a0.pressurePa).toBeCloseTo(101325, 6);
    expect(a0.densityKgM3).toBeCloseTo(1.225, 3);
    expect(a0.speedOfSoundMps).toBeCloseTo(340.294, 2);
    expect(a0.dynamicViscosityPaS).toBeCloseTo(1.7894e-5, 8);
    expect(a0.altitudeM).toBe(0);

    const a11 = sampleISAAtmosphere(11000);
    expect(a11.temperatureK).toBeCloseTo(216.65, 2);
    expect(a11.pressurePa).toBeCloseTo(22632.04, 0);
    expect(a11.densityKgM3).toBeCloseTo(0.363918, 4);
    expect(a11.speedOfSoundMps).toBeCloseTo(295.069, 2);

    const a20 = sampleISAAtmosphere(20000);
    expect(a20.temperatureK).toBeCloseTo(216.65, 2);
    expect(a20.pressurePa).toBeCloseTo(5474.877, 0);
    expect(a20.densityKgM3).toBeCloseTo(0.088035, 4);
    expect(a20.speedOfSoundMps).toBeCloseTo(295.069, 2);

    const a32 = sampleISAAtmosphere(32000);
    expect(a32.temperatureK).toBeCloseTo(228.65, 2);
    expect(a32.pressurePa).toBeCloseTo(868.016, 0);
    expect(a32.densityKgM3).toBeCloseTo(0.013225, 4);
  });

  it('covers the envelope by clamping out-of-range altitudes', () => {
    expect(MIN_ATMOS_ALTITUDE_M).toBe(-500);
    expect(MAX_ATMOS_ALTITUDE_M).toBe(32000);
    expect(sampleISAAtmosphere(-1000).altitudeM).toBe(-500);
    expect(sampleISAAtmosphere(1e9).altitudeM).toBe(32000);
    const hi = sampleISAAtmosphere(40000);
    expect(hi).toEqual(sampleISAAtmosphere(32000));
    expect(sampleISAAtmosphere(Number.NaN).altitudeM).toBe(0);
    // Negative extension is the same tropospheric law.
    const m500 = sampleISAAtmosphere(-500);
    expect(m500.temperatureK).toBeCloseTo(288.15 + 0.0065 * 500, 6);
    expect(m500.pressurePa).toBeGreaterThan(101325);
  });

  it('is continuous across the tropopause (11 km) and stratopause (20 km)', () => {
    // FR-010 specifies sampling 0.1 m either side of each layer boundary.
    for (const h of [11000, 20000]) {
      const lo = sampleISAAtmosphere(h - 0.1);
      const hi = sampleISAAtmosphere(h + 0.1);
      expect(Math.abs(hi.temperatureK - lo.temperatureK)).toBeLessThan(0.01);
      expect(Math.abs(hi.pressurePa - lo.pressurePa) / hi.pressurePa).toBeLessThan(1e-3);
      expect(Math.abs(hi.densityKgM3 - lo.densityKgM3) / hi.densityKgM3).toBeLessThan(1e-3);
      expect(Math.abs(hi.speedOfSoundMps - lo.speedOfSoundMps) / hi.speedOfSoundMps).toBeLessThan(1e-3);
    }
  });

  it('is thermodynamically consistent, positive and monotone in pressure over the envelope', () => {
    let prevP = Infinity;
    for (let h = -500; h <= 32000; h += 250) {
      const s = sampleISAAtmosphere(h);
      for (const value of Object.values(s)) expect(Number.isFinite(value)).toBe(true);
      expect(s.temperatureK).toBeGreaterThan(150);
      expect(s.pressurePa).toBeGreaterThan(0);
      expect(s.densityKgM3).toBeGreaterThan(0);
      expect(s.speedOfSoundMps).toBeGreaterThan(0);
      expect(s.dynamicViscosityPaS).toBeGreaterThan(0);
      expect(s.densityKgM3).toBeCloseTo(s.pressurePa / (R_AIR_SPECIFIC * s.temperatureK), 12);
      expect(s.speedOfSoundMps).toBeCloseTo(Math.sqrt(GAMMA_AIR * R_AIR_SPECIFIC * s.temperatureK), 9);
      expect(s.pressurePa).toBeLessThan(prevP);
      prevP = s.pressurePa;
    }
    // Linear troposphere lapse and the 20-32 km inversion.
    expect(sampleISAAtmosphere(5000).temperatureK - sampleISAAtmosphere(6000).temperatureK).toBeCloseTo(6.5, 9);
    expect(sampleISAAtmosphere(30000).temperatureK - sampleISAAtmosphere(25000).temperatureK).toBeCloseTo(5, 9);
    // Hydrostatic check in the isothermal layer.
    const p1 = sampleISAAtmosphere(15000).pressurePa;
    const p2 = sampleISAAtmosphere(15010).pressurePa;
    expect(p2 / p1).toBeCloseTo(Math.exp(-G0_MPS2 * 10 / (R_AIR_SPECIFIC * 216.65)), 9);
  });

  it('Sutherland viscosity increases with temperature and is finite at the top of the envelope', () => {
    expect(sampleISAAtmosphere(11000).dynamicViscosityPaS).toBeLessThan(sampleISAAtmosphere(0).dynamicViscosityPaS);
    expect(sampleISAAtmosphere(30000).dynamicViscosityPaS).toBeGreaterThan(sampleISAAtmosphere(22000).dynamicViscosityPaS);
  });
});
