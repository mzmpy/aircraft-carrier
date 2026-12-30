import type { FlightState } from '../shared/contracts';
import { SURFACE_IDS } from '../shared/contracts';
import { radToDeg } from '../shared/math';

/** Optional t8 integration buffer. Snapshots are expected to be immutable deep copies. */
export interface TelemetryRingBuffer {
  readonly capacity: number;
  readonly length: number;
  push(state: FlightState): void;
  clear(): void;
  at(index: number): FlightState | null;
  toArray(): FlightState[];
}

export function createTelemetryRingBuffer(capacity = 4096): TelemetryRingBuffer {
  if (!Number.isFinite(capacity) || capacity < 1) throw new Error('Telemetry buffer capacity must be >= 1');
  const cap = Math.floor(capacity);
  const slots: Array<FlightState | null> = new Array(cap).fill(null);
  let head = 0;
  let count = 0;
  return {
    capacity: cap,
    get length() { return count; },
    push(state) {
      slots[head] = state;
      head = (head + 1) % cap;
      if (count < cap) count += 1;
    },
    clear() {
      slots.fill(null);
      head = 0;
      count = 0;
    },
    at(index) {
      if (!Number.isInteger(index) || index < 0 || index >= count) return null;
      const oldest = (head - count + cap) % cap;
      return slots[(oldest + index) % cap];
    },
    toArray() {
      const out: FlightState[] = [];
      for (let i = 0; i < count; i += 1) {
        const item = this.at(i);
        if (item) out.push(item);
      }
      return out;
    },
  };
}

const CSV_COMMENT = [
  '# SIMULATION OUTPUT - RANGE-02 J-36 flight test lab (unofficial P2 reconstruction)',
  '# Model assumptions: range-02-sim-v1; local simulator output, not measured flight data',
  '# CSV generated locally. Values below are reproduced from simulator snapshots.',
];

function fmt(value: number): string {
  return Number.isFinite(value) ? String(value) : '';
}

function headerColumns(): string[] {
  const columns = [
    'time_s', 'step_index', 'paused', 'mode', 'mass_kg',
    'position_x_m', 'position_y_m', 'position_z_m',
    'altitude_msl_m', 'agl_m', 'vertical_speed_mps',
    'airspeed_mps', 'ground_speed_mps', 'mach', 'dynamic_pressure_pa',
    'alpha_deg', 'beta_deg', 'load_factor_g',
    'heading_deg', 'pitch_deg', 'roll_deg',
    'throttle_01', 'afterburner_01', 'fuel_kg', 'specific_energy_j_per_kg',
    'gear_position_01', 'tvc_pitch_deg', 'tvc_yaw_deg', 'thrust_n',
    'airbrake_mean_deg',
  ];
  for (const id of SURFACE_IDS) columns.push('surface_' + id.replace(/-/g, '_') + '_deg');
  return columns;
}

/**
 * Pure CSV builder shared by the export button and tests. The first comment line
 * always carries SIMULATION; all data rows have exactly the same column count.
 */
export function buildTelemetryCsv(samples: readonly FlightState[]): string {
  const columns = headerColumns();
  const rows: string[] = [CSV_COMMENT.join('\n'), columns.join(',')];
  for (const s of samples) {
    const vel = s.velocityWorldMps;
    const groundSpeed = Math.hypot(vel.x, vel.y, vel.z);
    const airbrakeMean = (
      s.actuators.surfacesDeg['sbr-l-up'] + s.actuators.surfacesDeg['sbr-l-lo'] +
      s.actuators.surfacesDeg['sbr-r-up'] + s.actuators.surfacesDeg['sbr-r-lo']
    ) / 4;
    const row: Array<string | number> = [
      fmt(s.timeSimS), String(s.stepIndex), s.paused ? '1' : '0', s.mode, fmt(s.massKg),
      fmt(s.positionWorldM.x), fmt(s.positionWorldM.y), fmt(s.positionWorldM.z),
      fmt(s.altitudeMSLM), fmt(s.aglM), fmt(s.verticalSpeedMps),
      fmt(s.airspeedMps), fmt(groundSpeed), fmt(s.mach), fmt(s.dynamicPressurePa),
      fmt(radToDeg(s.alphaRad)), fmt(radToDeg(s.betaRad)), fmt(s.loadFactorG),
      fmt(radToDeg(s.headingRad)), fmt(radToDeg(s.pitchRad)), fmt(radToDeg(s.rollRad)),
      fmt(s.throttle01), fmt(s.afterburner01), fmt(s.fuelKg), fmt(s.specificEnergyJPerKg),
      fmt(s.actuators.gearPosition), fmt(s.actuators.tvcPitchDeg), fmt(s.actuators.tvcYawDeg), fmt(s.actuators.thrustN),
      fmt(airbrakeMean),
    ];
    for (const id of SURFACE_IDS) row.push(fmt(s.actuators.surfacesDeg[id]));
    rows.push(row.join(','));
  }
  return rows.join('\n') + '\n';
}
