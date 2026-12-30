import type { Vec3, WindConfig, WindSample } from './contracts';
import { clamp } from './math';
import { hashInt2 } from './prng';

const TWO_PI = Math.PI * 2;

function zeroVec(): Vec3 {
  return { x: 0, y: 0, z: 0 };
}

/**
 * Stateless shared wind field: scaled prevailing wind (east +X, north -Z) plus
 * bounded analytic gusts advected with the wind. Pure function of position/time/config.
 */
export function sampleWindField(positionWorldM: Vec3, timeSimS: number, config: WindConfig): WindSample {
  if (!config.enabled) {
    return { velocityWorldMps: zeroVec(), gustVelocityWorldMps: zeroVec(), turbulenceIntensity: 0 };
  }
  const turbulence = clamp(config.turbulence, 0, 1);
  const { x, y, z } = positionWorldM;
  const tau = timeSimS;
  const scaleH = 1 + config.altitudeGainPer10km * clamp(y, 0, 20000) / 10000;
  const wx = config.prevailingEastMps * scaleH;
  const wz = 0 - config.prevailingNorthMps * scaleH;
  if (turbulence === 0) {
    return {
      velocityWorldMps: { x: wx, y: 0, z: wz },
      gustVelocityWorldMps: zeroVec(),
      turbulenceIntensity: 0,
    };
  }
  const xp = x - wx * tau;
  const zp = z - wz * tau;
  const phi1 = hashInt2(1, 7, config.seed) * TWO_PI;
  const phi2 = hashInt2(2, 7, config.seed) * TWO_PI;
  const phi3 = hashInt2(3, 7, config.seed) * TWO_PI;
  const A = 12 * turbulence;
  const gx = A * (
    0.5 * Math.sin(0.011 * xp + 0.53 * tau + phi1) +
    0.3 * Math.sin(0.023 * zp - 0.79 * tau + phi2) +
    0.2 * Math.sin(0.037 * y + 0.31 * tau + phi3)
  );
  const gy = 0.6 * A * (
    0.5 * Math.sin(0.013 * zp + 0.61 * tau + phi2) +
    0.5 * Math.sin(0.027 * xp + 0.97 * tau + phi3)
  );
  const gz = A * (
    0.5 * Math.sin(0.012 * zp + 0.47 * tau + phi3) +
    0.3 * Math.sin(0.019 * xp - 0.83 * tau + phi1) +
    0.2 * Math.sin(0.033 * y - 0.29 * tau + phi2)
  );
  return {
    velocityWorldMps: { x: wx + gx, y: gy, z: wz + gz },
    gustVelocityWorldMps: { x: gx, y: gy, z: gz },
    turbulenceIntensity: turbulence,
  };
}
