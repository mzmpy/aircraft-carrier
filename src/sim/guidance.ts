import type { AircraftConfig, ControlInput, FlightState, ManualFlightSettings } from '../shared/contracts';
import { FIXED_DT_S, G0_MPS2 } from '../shared/contracts';
import { clamp, degToRad, wrapPi } from '../shared/math';

/** Inner-loop integrator memory shared by the controller helpers (cleared in reset()). */
export interface PitchLoopMemory { integral: number }

export function resetPitchMemory(mem: PitchLoopMemory): void {
  mem.integral = 0;
}

/**
 * Gains of the SIM load-factor → pitch-rate → pitch-stick cascade (control-law assumptions).
 * kNPerG turns a load-factor error into a commanded pitch rate; the inner loop converts the
 * pitch-rate error to stick using the analytic attached-flow pitch-rate gain per stick
 * (≈ 0.0015·V rad/s per unit stick). The integrator learns the elevator/TVC trim stick.
 */
export interface LoadLoopGains {
  kNPerG: number;
  omegaMax: number;
  wPerStickPerMps: number;
  wPerStickMinRadS: number;
  kOmega: number;
  ki: number;
  iMax: number;
  minAirspeedMps: number;
}
export const LOAD_LOOP_GAINS: Readonly<LoadLoopGains> = Object.freeze({
  kNPerG: 0.14,
  omegaMax: 0.5,
  wPerStickPerMps: 0.0015,
  wPerStickMinRadS: 0.05,
  kOmega: 1.0,
  ki: 0.2,
  iMax: 0.7,
  minAirspeedMps: 25,
});

/**
 * Load-factor command → pitch stick (positive = nose up).
 * Cascade: n error → pitch-rate command ω_cmd = clamp(kN·(nTarget−n_z), ±ωmax);
 * pitch-rate error → stick via the analytic pitch-rate gain per stick; slow integral trim.
 * Conditional integration prevents wind-up while the stick is saturated.
 */
export function pitchCommandForLoadFactor(
  state: FlightState,
  nTarget: number,
  mem: PitchLoopMemory,
  gains: Partial<LoadLoopGains> = {},
  dtS: number = FIXED_DT_S,
): number {
  const g: LoadLoopGains = { ...LOAD_LOOP_GAINS, ...gains };
  const errN = nTarget - state.loadFactorG;
  const wCmd = clamp(g.kNPerG * errN, -g.omegaMax, g.omegaMax);
  const wErr = wCmd - state.angularVelocityBodyRadS.x;
  const V = Math.max(g.minAirspeedMps, state.airspeedMps);
  const wPerStick = Math.max(g.wPerStickMinRadS, g.wPerStickPerMps * V);
  const base = (g.kOmega * wErr) / wPerStick;
  const candidate = base + mem.integral;
  if (
    Math.abs(candidate) < 1 ||
    (candidate > 1 && wErr < 0) ||
    (candidate < -1 && wErr > 0)
  ) {
    mem.integral = clamp(mem.integral + g.ki * wErr * dtS, -g.iMax, g.iMax);
  }
  return clamp(base + mem.integral, -1, 1);
}

/**
 * Alpha-hold PID loop for the high-AoA and approach controllers. The integral learns the
 * elevator/TVC trim stick; conditional integration avoids wind-up at saturation.
 */
export function pitchCommandForAlpha(
  state: FlightState,
  alphaTargetRad: number,
  mem: PitchLoopMemory,
  kp = 3.0,
  ki = 0.9,
  kd = 0.14,
  dtS: number = FIXED_DT_S,
): number {
  const err = alphaTargetRad - state.alphaRad;
  const pTerm = kp * err - kd * state.angularVelocityBodyRadS.x;
  const candidate = pTerm + mem.integral + ki * err * dtS;
  if (
    Math.abs(candidate) < 1 ||
    (candidate > 1 && err < 0) ||
    (candidate < -1 && err > 0)
  ) {
    mem.integral = clamp(mem.integral + ki * err * dtS, -0.9, 0.9);
  }
  return clamp(pTerm + mem.integral, -1, 1);
}

/** Bank-angle hold → roll stick. Positive roll stick rolls right (increases rollRad). */
export function rollCommandForBank(
  state: FlightState,
  bankTargetRad: number,
  kp = 1.8,
  kd = 0.32,
): number {
  return clamp(kp * (bankTargetRad - state.rollRad) + kd * state.angularVelocityBodyRadS.z, -1, 1);
}

/** Turn-coordination / weathervane damping → yaw stick (positive = yaw right). */
export function yawCommandForCoordination(
  state: FlightState,
  gain = 0.35,
  betaGain = 2.0,
  dampingGain = 0.5,
): number {
  return clamp(gain * (betaGain * state.betaRad + dampingGain * state.angularVelocityBodyRadS.y), -0.6, 0.6);
}

/**
 * Deterministic SIM limit used by controllers to avoid demanding more lift than the wing can
 * deliver at the current dynamic pressure (0.92·CLmax margin). Not a structural limit.
 */
export function aeroLoadFactorCap(state: FlightState, config: AircraftConfig, safety = 0.92): number {
  const weight = Math.max(1, state.massKg * G0_MPS2);
  return (safety * config.aero.clMax * state.dynamicPressurePa * config.geometry.referenceAreaM2) / weight;
}

// ---------------------------------------------------------------------------
// Manual flight assistance (SAS): closed-loop stick shaping only, never state writes
// ---------------------------------------------------------------------------

/** Controller gains declared as SIM control-law assumptions. */
export const MANUAL_ASSIST_GAINS = Object.freeze({
  pitchLoadPerStickG: 2.5,
  altitudeHoldKp: 0.0028, altitudeHoldKd: 0.038,
  rollRateMaxRadS: 1.2, rollTimeConstantS: 2.5, kpRoll: 0.8,
  yawCoordGain: 0.35, yawBetaGain: 2.0, yawDampingGain: 0.5,
  positiveGLimit: 6.0, negativeGLimit: -3.0, lowSpeedMps: 55,
});

/** Speed-scheduled pitch cascade used by the manual SAS (stick-to-rate gain is 1 / V). */
export const MANUAL_SAS_PITCH_GAINS: Readonly<Partial<LoadLoopGains>> = Object.freeze({
  kNPerG: 0.2,
  omegaMax: 0.6,
  kOmega: 0.5,
  ki: 0.08,
  iMax: 0.6,
});

/**
 * Reference dynamic-pressure-over-speed (q / V = rho / 2 * V, kg/(m^2 s)) for the manual
 * load-factor loop. At and below it the manual pitch gains are used verbatim; above it the
 * outer gain is divided by (q/V) / reference.
 *
 * Why: the control surfaces produce lift directly, so an outer load-factor error multiplied by
 * a fixed gain produces a feedback loop whose gain grows with (rho*V*S/m). Left unscheduled, the
 * loop crosses unity around ~400-420 m/s at 3 km and develops a ~2 s pitch limit cycle at full
 * afterburner. Dividing the outer gain by rho*V keeps the closed-loop response constant from
 * approach speed to supersonic flight.
 */
export const MANUAL_SAS_SPEED_REF_RHO_V = 160;
export const MANUAL_SAS_MAX_GAIN_SCALE = 8;

/** Dynamic-pressure scheduling factor (>= 1) for the manual SAS outer load-factor gain. */
export function manualSasGainDivisor(state: FlightState): number {
  const q = Math.max(0, state.dynamicPressurePa);
  const V = Math.max(25, state.airspeedMps);
  const rhoV = (2 * q) / V;
  return clamp(rhoV / MANUAL_SAS_SPEED_REF_RHO_V, 1, MANUAL_SAS_MAX_GAIN_SCALE);
}

export interface ManualAssistController {
  reset(): void;
  compute(state: FlightState, raw: ControlInput, settings: ManualFlightSettings, config: AircraftConfig): ControlInput;
}

/**
 * Manual SAS (architecture §5.6): when attitudeAssist is on, stick commands are interpreted as
 * - pitch: target load factor 1 + 2.5·stick (neutral = altitude hold around the release altitude),
 * - roll : target roll rate 1.2 rad/s (neutral = gentle auto-level within maxBankDeg),
 * then closed-loop proportional feedback acts on the SAME mixer stick channels. Auto-coordination
 * adds yaw feedback. Envelope protection only clips stick commands.
 */
export function createManualAssistController(): ManualAssistController {
  const g = MANUAL_ASSIST_GAINS;
  // The inner loop is a load-factor -> pitch-rate -> stick cascade. Its stick-to-rate gain is
  // speed-scheduled (1 / V) through LOAD_LOOP_GAINS, so the same control law remains damped
  // from approach speed up to supersonic flight (a fixed stick gain diverges with dynamic pressure).
  const pitchMemory: PitchLoopMemory = { integral: 0 };
  let hRefM: number | null = null;
  return {
    reset(): void {
      resetPitchMemory(pitchMemory);
      hRefM = null;
    },
    compute(state, raw, settings, config): ControlInput {
      let effPitch: number;
      let effRoll: number;
      let effYaw = raw.yaw;
      if (settings.attitudeAssist) {
        const pitchActive = Math.abs(raw.pitch) > 0.05;
        const rollActive = Math.abs(raw.roll) > 0.05;
        let nTarget: number;
        if (pitchActive) {
          nTarget = 1 + raw.pitch * g.pitchLoadPerStickG;
          hRefM = state.altitudeMSLM;
        } else {
          if (hRefM === null) hRefM = state.altitudeMSLM;
          nTarget = 1 + g.altitudeHoldKp * (hRefM - state.altitudeMSLM) - g.altitudeHoldKd * state.verticalSpeedMps;
        }
        nTarget = clamp(nTarget, -1.0, 5.5);
        const speedGains: LoadLoopGains = {
          ...LOAD_LOOP_GAINS,
          ...MANUAL_SAS_PITCH_GAINS,
          kNPerG: (MANUAL_SAS_PITCH_GAINS.kNPerG ?? LOAD_LOOP_GAINS.kNPerG) / manualSasGainDivisor(state),
        };
        effPitch = pitchCommandForLoadFactor(state, nTarget, pitchMemory, speedGains, FIXED_DT_S);
        let wzCmd: number;
        if (rollActive) {
          wzCmd = -raw.roll * g.rollRateMaxRadS;
        } else if (Math.abs(state.rollRad) <= degToRad(Math.max(5, settings.maxBankDeg))) {
          wzCmd = state.rollRad / g.rollTimeConstantS;
        } else {
          wzCmd = 0;
        }
        effRoll = clamp(
          -wzCmd / 1.1 + g.kpRoll * (state.angularVelocityBodyRadS.z - wzCmd),
          -1, 1,
        );
      } else {
        effPitch = raw.pitch;
        effRoll = raw.roll;
      }
      if (settings.autoCoordination) {
        const coord = clamp(
          g.yawCoordGain * (g.yawBetaGain * state.betaRad + g.yawDampingGain * state.angularVelocityBodyRadS.y),
          -0.5, 0.5,
        );
        effYaw = clamp(raw.yaw + coord, -1, 1);
      }
      // --- Envelope protection: clip only the stick commands (never the state) ---
      if (settings.envelopeProtection) {
        const aLim = 0.85 * config.aero.alphaStallRad;
        if (state.alphaRad > aLim && effPitch > 0) effPitch = 0;
        if (state.alphaRad < -aLim && effPitch < 0) effPitch = 0;
        if (state.loadFactorG > g.positiveGLimit && effPitch > 0) effPitch = 0;
        if (state.loadFactorG < g.negativeGLimit && effPitch < 0) effPitch = 0;
        if (state.airspeedMps < g.lowSpeedMps && effPitch > 0.15) effPitch = 0.15;
      }
      return {
        pitch: effPitch, roll: effRoll, yaw: effYaw, throttle: raw.throttle,
        afterburner: raw.afterburner, airbrake: raw.airbrake, gearDown: raw.gearDown,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Recovery controller (abort → recover): closed loop via ControlInput only
// ---------------------------------------------------------------------------

export const RECOVERY_GAINS = Object.freeze({
  bankKp: 1.8, bankKd: 0.35,
  alphaTargetDeg: 6.0, alphaKp: 2.6, alphaKi: 0.6, alphaKd: 0.18,
  positiveGLimit: 5.5, minThrottle: 0.9,
});

export interface RecoveryController {
  reset(): void;
  compute(state: FlightState, manualInput: ControlInput, config: AircraftConfig): ControlInput;
}

/**
 * Automatic recovery: roll wings level, drive alpha toward 6° and add power. It never touches
 * state; the engine runs it until |AoA| < 10° and |roll| < 15° (or at most 35 s) and then hands
 * control back to the ordinary manual SAS.
 */
export function createRecoveryController(): RecoveryController {
  const g = RECOVERY_GAINS;
  let alphaIntegral = 0;
  return {
    reset(): void {
      alphaIntegral = 0;
    },
    compute(state, manualInput, _config): ControlInput {
      const roll = clamp(-g.bankKp * state.rollRad + g.bankKd * state.angularVelocityBodyRadS.z, -1, 1);
      const err = degToRad(g.alphaTargetDeg) - state.alphaRad;
      alphaIntegral = clamp(alphaIntegral + g.alphaKi * err * FIXED_DT_S, -0.6, 0.6);
      let pitch = clamp(g.alphaKp * err + alphaIntegral - g.alphaKd * state.angularVelocityBodyRadS.x, -1, 1);
      if (state.loadFactorG > g.positiveGLimit && pitch > 0) pitch = 0;
      if (state.loadFactorG < -2.5 && pitch < 0) pitch = 0;
      const yaw = yawCommandForCoordination(state, 0.3);
      return {
        pitch, roll, yaw,
        throttle: Math.max(manualInput.throttle, g.minThrottle),
        afterburner: 0, airbrake: 0, gearDown: false,
      };
    },
  };
}

// Convenience re-exports for controllers that want a plain angle wrap.
export { wrapPi };
