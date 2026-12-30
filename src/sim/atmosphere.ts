import type { AtmosphereSample } from '../shared/contracts';
import {
  G0_MPS2,
  GAMMA_AIR,
  ISA_P0_PA,
  ISA_T0_K,
  MAX_ATMOS_ALTITUDE_M,
  MIN_ATMOS_ALTITUDE_M,
  R_AIR_SPECIFIC,
} from '../shared/contracts';

/**
 * ISA (International Standard Atmosphere) 1976 lower-atmosphere model, implemented as a
 * pure function. This is textbook physics, not a J-36 performance claim.
 *
 * Layers (geopotential-like altitude, as specified by architecture §5.2):
 *   -500 .. 11000 m : troposphere, T = T0 - L h, L = 0.0065 K/m (extended below sea level)
 *   11000 .. 20000 m : isothermal stratosphere, T = 216.65 K
 *   20000 .. 32000 m : +0.001 K/m inversion layer (ISA extension)
 */
const LAPSE_TROPOSPHERE_K_PER_M = 0.0065;
const TROPOPAUSE_M = 11000;
const STRATOPAUSE_M = 20000;
const T_TROPOPAUSE_K = 216.65;
const P_TROPOPAUSE_PA =
  ISA_P0_PA * Math.pow(T_TROPOPAUSE_K / ISA_T0_K, G0_MPS2 / (R_AIR_SPECIFIC * LAPSE_TROPOSPHERE_K_PER_M));
const P_STRATOPAUSE_PA =
  P_TROPOPAUSE_PA * Math.exp((-G0_MPS2 * (STRATOPAUSE_M - TROPOPAUSE_M)) / (R_AIR_SPECIFIC * T_TROPOPAUSE_K));

/** Sample ISA properties at altitude MSL in metres (clamped to [-500, 32000] m). */
export function sampleISAAtmosphere(altitudeM: number): AtmosphereSample {
  const finite = Number.isFinite(altitudeM) ? altitudeM : 0;
  const h = Math.min(MAX_ATMOS_ALTITUDE_M, Math.max(MIN_ATMOS_ALTITUDE_M, finite));
  let temperatureK: number;
  let pressurePa: number;
  if (h <= TROPOPAUSE_M) {
    temperatureK = ISA_T0_K - LAPSE_TROPOSPHERE_K_PER_M * h;
    pressurePa = ISA_P0_PA * Math.pow(temperatureK / ISA_T0_K, G0_MPS2 / (R_AIR_SPECIFIC * LAPSE_TROPOSPHERE_K_PER_M));
  } else if (h <= STRATOPAUSE_M) {
    temperatureK = T_TROPOPAUSE_K;
    pressurePa =
      P_TROPOPAUSE_PA * Math.exp((-G0_MPS2 * (h - TROPOPAUSE_M)) / (R_AIR_SPECIFIC * T_TROPOPAUSE_K));
  } else {
    // ISA extension: temperature rises 0.001 K per metre above 20 km.
    temperatureK = T_TROPOPAUSE_K + 0.001 * (h - STRATOPAUSE_M);
    pressurePa = P_STRATOPAUSE_PA * Math.pow(temperatureK / T_TROPOPAUSE_K, -G0_MPS2 / (R_AIR_SPECIFIC * 0.001));
  }
  const densityKgM3 = pressurePa / (R_AIR_SPECIFIC * temperatureK);
  const speedOfSoundMps = Math.sqrt(GAMMA_AIR * R_AIR_SPECIFIC * temperatureK);
  // Sutherland's law, kg/(m s).
  const dynamicViscosityPaS = (1.458e-6 * Math.pow(temperatureK, 1.5)) / (temperatureK + 110.4);
  return { altitudeM: h, temperatureK, pressurePa, densityKgM3, speedOfSoundMps, dynamicViscosityPaS };
}

/** Exposed for documentation/tests: ISA tropopause and stratopause reference pressures. */
export const ISA_ANCHOR_PRESSURES = Object.freeze({
  pTropopausePa: P_TROPOPAUSE_PA,
  pStratopausePa: P_STRATOPAUSE_PA,
});
