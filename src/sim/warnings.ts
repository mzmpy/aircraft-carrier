import type { LimitWarning } from '../shared/contracts';
import { clamp, degToRad, radToDeg } from '../shared/math';

/** SIM envelope advisory thresholds used only for warning generation (documented in flight-model.md). */
export const WARNING_THRESHOLDS = Object.freeze({
  alphaHighFraction: 0.85,
  betaHighDeg: 15,
  positiveGLimit: 6.0,
  negativeGLimit: -3.0,
  machHigh: 2.2,
  altitudeFloorAglM: 150,
  altitudeCeilingMslM: 20000,
  fuelLowFraction: 0.15,
  gearSpeedMps: 140,
  gearDownAglM: 80,
});

export interface WarningInputs {
  alphaRad: number;
  betaRad: number;
  loadFactorG: number;
  mach: number;
  aglM: number;
  altitudeMSLM: number;
  fuelKg: number;
  fuelCapacityKg: number;
  airspeedMps: number;
  gearPosition: number;
  throttleCommand: number;
  afterburnerCommand: number;
  alphaStallRad: number;
  afterburnerMinThrottle: number;
  numericalGuard: boolean;
}

/**
 * Deterministic ordered warning list. `value`/`limit` units: deg for alpha/beta, g for normal
 * load, dimensionless for Mach/throttle, m for altitudes, m/s for speeds, kg for fuel.
 */
export function computeWarnings(w: WarningInputs): LimitWarning[] {
  const t = WARNING_THRESHOLDS;
  const out: LimitWarning[] = [];
  const aoaDeg = Math.abs(radToDeg(w.alphaRad));
  const stallDeg = radToDeg(Math.max(0, w.alphaStallRad));
  const alphaHighLimit = t.alphaHighFraction * stallDeg;
  if (aoaDeg > alphaHighLimit) {
    out.push({ code: 'alpha-high', severity: 'caution', labelZh: '迎角接近失速', value: aoaDeg, limit: alphaHighLimit });
  }
  if (aoaDeg > stallDeg) {
    out.push({ code: 'alpha-stall', severity: 'warning', labelZh: '迎角超过失速阈值', value: aoaDeg, limit: stallDeg });
  }
  const betaDeg = Math.abs(radToDeg(w.betaRad));
  if (betaDeg > t.betaHighDeg) {
    out.push({ code: 'beta-high', severity: 'caution', labelZh: '侧滑角偏大', value: betaDeg, limit: t.betaHighDeg });
  }
  if (w.loadFactorG > t.positiveGLimit) {
    out.push({ code: 'g-pos-limit', severity: 'caution', labelZh: '正过载接近仿真限制', value: w.loadFactorG, limit: t.positiveGLimit });
  }
  if (w.loadFactorG < t.negativeGLimit) {
    out.push({ code: 'g-neg-limit', severity: 'caution', labelZh: '负过载接近仿真限制', value: w.loadFactorG, limit: t.negativeGLimit });
  }
  if (w.mach > t.machHigh) {
    out.push({ code: 'mach-high', severity: 'caution', labelZh: '马赫数超过仿真包线', value: w.mach, limit: t.machHigh });
  }
  if (w.aglM < t.altitudeFloorAglM) {
    out.push({ code: 'altitude-floor', severity: 'caution', labelZh: '离地高度低于告警底线', value: w.aglM, limit: t.altitudeFloorAglM });
  }
  if (w.altitudeMSLM > t.altitudeCeilingMslM) {
    out.push({ code: 'altitude-ceiling', severity: 'caution', labelZh: '高度超过仿真包线', value: w.altitudeMSLM, limit: t.altitudeCeilingMslM });
  }
  if (w.fuelCapacityKg > 0 && w.fuelKg < t.fuelLowFraction * w.fuelCapacityKg) {
    out.push({ code: 'fuel-low', severity: 'caution', labelZh: '燃油偏低', value: w.fuelKg, limit: t.fuelLowFraction * w.fuelCapacityKg });
  }
  if (w.fuelKg <= 0) {
    out.push({ code: 'fuel-starved', severity: 'warning', labelZh: '燃油耗尽 · 发动机停车', value: w.fuelKg, limit: 0 });
  }
  if (w.gearPosition > 0.05 && w.airspeedMps > t.gearSpeedMps) {
    out.push({ code: 'gear-speed-high', severity: 'warning', labelZh: '起落架超速', value: w.airspeedMps, limit: t.gearSpeedMps });
  }
  if (w.gearPosition < 0.95 && w.aglM < t.gearDownAglM) {
    out.push({ code: 'gear-not-down', severity: 'caution', labelZh: '近地未放下起落架', value: w.aglM, limit: t.gearDownAglM });
  }
  if (w.afterburnerCommand > 0.05 && w.throttleCommand < w.afterburnerMinThrottle) {
    out.push({ code: 'afterburner-gate', severity: 'info', labelZh: '油门低于加力门限', value: clamp(w.throttleCommand, 0, 1), limit: w.afterburnerMinThrottle });
  }
  if (w.numericalGuard) {
    out.push({ code: 'numerical-guard', severity: 'warning', labelZh: '仿真数值保护已介入并暂停', value: 0, limit: 0 });
  }
  return out;
}

/** Threshold helper for docs/tests: alpha warning limit in radians. */
export function alphaHighLimitRad(alphaStallRad: number): number {
  return WARNING_THRESHOLDS.alphaHighFraction * Math.max(0, alphaStallRad);
}

// Reference exported to keep degree/radian conversion helpers tree-shakeable in tests.
export const BETA_HIGH_RAD = degToRad(WARNING_THRESHOLDS.betaHighDeg);
