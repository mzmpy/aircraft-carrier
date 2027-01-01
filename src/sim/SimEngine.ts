import type {
  ActiveAssistKind,
  AircraftConfig,
  AtmosphereSample,
  ControlInput,
  ControllerContext,
  ControllerDecision,
  ExperienceMode,
  FlightState,
  ManeuverController,
  ManeuverId,
  ManeuverRunState,
  ManualFlightSettings,
  Quat,
  ScenarioInit,
  SimEngine,
  SimEngineOptions,
  Vec3,
  WindConfig,
  WindSample,
} from '../shared/contracts';
import {
  DEFAULT_AIRCRAFT_CONFIG,
  DEFAULT_MANUAL_FLIGHT_SETTINGS,
  DEFAULT_SCENARIO_INIT,
  DEFAULT_SEED,
  DEFAULT_WIND_CONFIG,
  FIXED_DT_S,
  G0_MPS2,
  MANEUVER_IDS,
  SURFACE_IDS,
} from '../shared/contracts';
import {
  add3,
  clamp,
  cross3,
  degToRad,
  dot3,
  flightEulerFromQuat,
  length3,
  qConj,
  qFromHeadingPitchRoll,
  qMul,
  qNormalize,
  qRotateVec3,
  scale3,
  sub3,
} from '../shared/math';
import { sampleWindField } from '../shared/wind';
import { sampleISAAtmosphere } from './atmosphere';
import { computeAero, type AeroEvaluation } from './aero';
import {
  computeThrustMoment,
  computeThrustTarget,
  computeThrustVector,
  fuelFlowKgPerS,
  spoolFactor,
} from './propulsion';
import {
  NEUTRAL_CONTROL,
  SAFE_FALLBACK_CONTROL,
  allocateControl,
  applyManualInputPatch,
  clampControl,
  cloneControl,
  sanitizeControllerControl,
} from './controlAllocation';
import {
  clonePhysicalActuators,
  createInitialPhysicalActuators,
  toPublicActuatorState,
  updatePhysicalActuators,
  type PhysicalActuatorState,
} from './actuators';
import {
  MAX_GROUND_PENETRATION_M,
  TOUCHDOWN_CLAMP_PENETRATION_M,
  TOUCHDOWN_SINK_CLAMP_MPS,
  computeGroundContact,
  groundClearanceM,
  groundSurfaceM,
  type GroundContactResult,
} from './ground';
import {
  createManualAssistController,
  createRecoveryController,
  type ManualAssistController,
  type RecoveryController,
} from './guidance';
import {
  ATTRACT_PHASE,
  createAttractController,
  createManeuverControllers,
  type InternalController,
} from './maneuvers/controllers';
import {
  baselineMetrics,
  cloneRunState,
  computeRawProgress,
  createIdleRun,
  createPreviewRun,
  createRunningRun,
  getManeuverMeta,
  meanSplitOpeningDeg,
  updateMetricsFromState,
} from './maneuvers/runner';
import { computeWarnings } from './warnings';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface CoreState { p: Vec3; v: Vec3; q: Quat; w: Vec3 }
interface ForceEvaluation {
  atmosphere: AtmosphereSample;
  wind: WindSample;
  vAirWorld: Vec3;
  vAirBody: Vec3;
  aero: AeroEvaluation;
  ground: GroundContactResult;
}
interface RollbackState {
  core: CoreState;
  actuators: PhysicalActuatorState;
  fuelKg: number;
  thrustSmoothN: number;
  afterburner01: number;
  stepIndex: number;
  timeSimS: number;
  run: ManeuverRunState;
  recoveryActive: boolean;
  recoveryElapsedS: number;
  guardStreak: number;
}

function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}
function cloneQuat(q: Quat): Quat {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}
function cloneCore(c: CoreState): CoreState {
  return { p: cloneVec3(c.p), v: cloneVec3(c.v), q: cloneQuat(c.q), w: cloneVec3(c.w) };
}
function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}
function isFiniteCore(c: CoreState): boolean {
  return (
    isFiniteVec3(c.p) && isFiniteVec3(c.v) && isFiniteVec3(c.w) &&
    Number.isFinite(c.q.x) && Number.isFinite(c.q.y) && Number.isFinite(c.q.z) && Number.isFinite(c.q.w)
  );
}
function dot4(a: Quat, b: Quat): number {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Deep-merge a partial config over the default. Base numbers/booleans/strings are only replaced
 * by values of the same type (non-finite numbers are ignored) so a bad patch cannot poison the
 * frozen effective config. Unknown extra keys are dropped.
 */
function mergeConfigValue(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (typeof base === 'number') {
    return typeof patch === 'number' && Number.isFinite(patch) ? patch : base;
  }
  if (typeof base === 'boolean') return typeof patch === 'boolean' ? patch : base;
  if (typeof base === 'string') return typeof patch === 'string' ? patch : base;
  if (isPlainRecord(base)) {
    if (!isPlainRecord(patch)) return base;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(base)) out[key] = mergeConfigValue(base[key], patch[key]);
    return out;
  }
  return base;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) deepFreeze(record[key]);
    Object.freeze(value);
  }
  return value;
}

/** Shallow, type-safe merge of wind config fields with turbulence clamped to [0, 1]. */
function sanitizeWindConfig(base: WindConfig, patch: unknown): WindConfig {
  const out: WindConfig = { ...base };
  if (!isPlainRecord(patch)) return out;
  if (typeof patch.enabled === 'boolean') out.enabled = patch.enabled;
  if (typeof patch.prevailingEastMps === 'number' && Number.isFinite(patch.prevailingEastMps)) out.prevailingEastMps = patch.prevailingEastMps;
  if (typeof patch.prevailingNorthMps === 'number' && Number.isFinite(patch.prevailingNorthMps)) out.prevailingNorthMps = patch.prevailingNorthMps;
  if (typeof patch.turbulence === 'number' && Number.isFinite(patch.turbulence)) out.turbulence = clamp(patch.turbulence, 0, 1);
  if (typeof patch.altitudeGainPer10km === 'number' && Number.isFinite(patch.altitudeGainPer10km)) out.altitudeGainPer10km = patch.altitudeGainPer10km;
  if (typeof patch.seed === 'number' && Number.isFinite(patch.seed)) out.seed = patch.seed;
  return out;
}

function mergeScenarioInit(base: ScenarioInit, patch: Partial<ScenarioInit> | undefined): ScenarioInit {
  const src: Partial<ScenarioInit> = isPlainRecord(patch) ? patch : {};
  const posPatch = isPlainRecord(src.positionWorldM) ? src.positionWorldM : undefined;
  const pick = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return {
    positionWorldM: {
      x: pick(posPatch?.x, base.positionWorldM.x),
      y: pick(posPatch?.y, base.positionWorldM.y),
      z: pick(posPatch?.z, base.positionWorldM.z),
    },
    headingRad: pick(src.headingRad, base.headingRad),
    pitchRad: pick(src.pitchRad, base.pitchRad),
    rollRad: pick(src.rollRad, base.rollRad),
    airspeedMps: pick(src.airspeedMps, base.airspeedMps),
    throttle: pick(src.throttle, base.throttle),
    gearDown: typeof src.gearDown === 'boolean' ? src.gearDown : base.gearDown,
  };
}

// ---------------------------------------------------------------------------
// SimEngine implementation
// ---------------------------------------------------------------------------

/**
 * Deterministic 120 Hz fixed-step 6-DOF simulation engine.
 *
 * All aerodynamic, propulsion, mass, inertia and control-law values are SIM research assumptions
 * merged from DEFAULT_AIRCRAFT_CONFIG; they are not official J-36 data. The engine never calls
 * Date.now / performance.now / Math.random: time only advances through step(dtS).
 */
export class SimEngineImpl implements SimEngine {
  readonly config: AircraftConfig;

  private readonly seed: number;
  private windConfig: WindConfig;
  private readonly dryMassKg: number;

  private mode: ExperienceMode = 'attract';
  private paused = false;
  private core: CoreState = {
    p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, w: { x: 0, y: 0, z: 0 },
  };
  private fuelKg = 0;
  private actuators: PhysicalActuatorState = {
    surfacesDeg: {} as Record<string, number> as PhysicalActuatorState['surfacesDeg'],
    gearPosition: 0, tvcPitchDeg: 0, tvcYawDeg: 0,
  };
  private thrustSmoothN = 0;
  private afterburner01 = 0;
  private stepIndex = 0;
  private timeSimS = 0;
  private manualInput: ControlInput = cloneControl(NEUTRAL_CONTROL);
  private manualSettings: ManualFlightSettings = { ...DEFAULT_MANUAL_FLIGHT_SETTINGS };
  private recoveryActive = false;
  private recoveryElapsedS = 0;
  private guardStreak = 0;
  private guardLatched = false;
  private run: ManeuverRunState = createIdleRun();
  private entryEnergyJPerKg = 0;
  private airbrakeSumDeg = 0;
  private airbrakeCount = 0;

  private lastCommand: ControlInput = cloneControl(NEUTRAL_CONTROL);
  private lastEffective: ControlInput = cloneControl(NEUTRAL_CONTROL);
  private lastAeroForceBody: Vec3 = { x: 0, y: 0, z: 0 };
  private lastAeroMomentBody: Vec3 = { x: 0, y: 0, z: 0 };
  private lastThrustForceBody: Vec3 = { x: 0, y: 0, z: 0 };
  private lastThrustMomentBody: Vec3 = { x: 0, y: 0, z: 0 };
  private lastGroundForceWorld: Vec3 = { x: 0, y: 0, z: 0 };

  private readonly controllers: Record<ManeuverId, ManeuverController>;
  private readonly attract: InternalController;
  private readonly manualAssist: ManualAssistController;
  private readonly recovery: RecoveryController;

  constructor(options: SimEngineOptions = {}) {
    if (options.config !== undefined && options.config.variant !== undefined && options.config.variant !== 'P2') {
      throw new Error('SimEngine supports the P2 variant only; received variant ' + String(options.config.variant));
    }
    const merged = mergeConfigValue(DEFAULT_AIRCRAFT_CONFIG, options.config) as AircraftConfig;
    if (merged.variant !== 'P2') {
      throw new Error('SimEngine supports the P2 variant only; received variant ' + String(merged.variant));
    }
    this.config = deepFreeze(merged);
    this.seed =
      typeof options.seed === 'number' && Number.isFinite(options.seed) ? options.seed : DEFAULT_SEED;
    const wind = sanitizeWindConfig({ ...DEFAULT_WIND_CONFIG }, options.windConfig);
    const explicitWindSeed =
      isPlainRecord(options.windConfig) &&
      typeof options.windConfig.seed === 'number' && Number.isFinite(options.windConfig.seed);
    if (!explicitWindSeed) wind.seed = this.seed;
    this.windConfig = wind;
    this.dryMassKg = Math.max(0, this.config.mass.initialMassKg - this.config.mass.initialFuelKg);
    this.controllers = createManeuverControllers();
    this.attract = createAttractController();
    this.manualAssist = createManualAssistController();
    this.recovery = createRecoveryController();
    this.placeAtScenario(mergeScenarioInit(DEFAULT_SCENARIO_INIT, options.initial));
    this.mode = 'attract';
    this.paused = options.paused ?? false;
    this.run = createIdleRun();
    this.entryEnergyJPerKg = 0;
    this.airbrakeSumDeg = 0;
    this.airbrakeCount = 0;
    this.recoveryActive = false;
    this.recoveryElapsedS = 0;
    this.guardStreak = 0;
    this.guardLatched = false;
  }

  // -------------------------------------------------------------------------
  // Initialisation boundaries (the ONLY places where a flight state is placed)
  // -------------------------------------------------------------------------

  private placeAtScenario(init: ScenarioInit): void {
    const q = qFromHeadingPitchRoll(init.headingRad, init.pitchRad, init.rollRad);
    const position = cloneVec3(init.positionWorldM);
    const wind0 = sampleWindField(position, 0, this.windConfig);
    const vAir = {
      x: Math.sin(init.headingRad) * init.airspeedMps,
      y: 0,
      z: -Math.cos(init.headingRad) * init.airspeedMps,
    };
    this.core = { p: position, v: add3(wind0.velocityWorldMps, vAir), q, w: { x: 0, y: 0, z: 0 } };
    this.timeSimS = 0;
    this.stepIndex = 0;
    this.fuelKg = this.config.mass.initialFuelKg;
    const control: ControlInput = {
      pitch: 0, roll: 0, yaw: 0, throttle: init.throttle, afterburner: 0, airbrake: 0, gearDown: init.gearDown,
    };
    this.manualInput = cloneControl(control);
    this.lastCommand = cloneControl(control);
    this.lastEffective = cloneControl(control);
    const targets = allocateControl(control, this.config);
    this.actuators = createInitialPhysicalActuators(control, targets, this.config, init.gearDown ? 1 : 0);
    this.initialisePropulsionState(control.throttle, control.afterburner);
    this.refreshForces();
  }

  private placeAtManeuverEntry(entry: {
    startPositionWorldM: Vec3; headingDeg: number; pitchDeg: number; rollDeg: number; mach: number;
    throttle: number; afterburner: number; airbrake: number; gearDown: boolean; initialGearPosition01: number;
  }): void {
    const position = cloneVec3(entry.startPositionWorldM);
    const atm = sampleISAAtmosphere(position.y);
    const vAirMag = entry.mach * atm.speedOfSoundMps;
    const psi = degToRad(entry.headingDeg);
    const q = qFromHeadingPitchRoll(psi, degToRad(entry.pitchDeg), degToRad(entry.rollDeg));
    const wind0 = sampleWindField(position, 0, this.windConfig);
    const vAir = { x: Math.sin(psi) * vAirMag, y: 0, z: -Math.cos(psi) * vAirMag };
    this.core = { p: position, v: add3(wind0.velocityWorldMps, vAir), q, w: { x: 0, y: 0, z: 0 } };
    this.timeSimS = 0;
    this.stepIndex = 0;
    this.fuelKg = this.config.mass.initialFuelKg;
    const control: ControlInput = {
      pitch: 0, roll: 0, yaw: 0, throttle: entry.throttle, afterburner: entry.afterburner,
      airbrake: entry.airbrake, gearDown: entry.gearDown,
    };
    this.manualInput = cloneControl(control);
    this.lastCommand = cloneControl(control);
    this.lastEffective = cloneControl(control);
    const targets = allocateControl(control, this.config);
    this.actuators = createInitialPhysicalActuators(control, targets, this.config, entry.initialGearPosition01);
    this.initialisePropulsionState(control.throttle, control.afterburner);
    this.refreshForces();
  }

  private initialisePropulsionState(throttle: number, afterburner: number): void {
    const wind = sampleWindField(this.core.p, this.timeSimS, this.windConfig);
    const vRel = sub3(this.core.v, wind.velocityWorldMps);
    const V = length3(vRel);
    const atmosphere = sampleISAAtmosphere(this.core.p.y);
    const tt = computeThrustTarget(throttle, afterburner, atmosphere, V / atmosphere.speedOfSoundMps, this.fuelKg, this.config);
    this.thrustSmoothN = tt.tTargetN;
    this.afterburner01 = tt.abEff;
  }

  private currentInertia(massKg: number): Vec3 {
    const i = this.config.mass.inertiaBodyKgM2;
    const refMass = Math.max(1, this.config.mass.initialMassKg);
    const scale = Math.max(0, massKg) / refMass;
    return {
      x: Math.max(1000, i.x * scale),
      y: Math.max(1000, i.y * scale),
      z: Math.max(1000, i.z * scale),
    };
  }

  // -------------------------------------------------------------------------
  // Force evaluation, derivatives and RK4
  // -------------------------------------------------------------------------

  private evaluateAt(y: CoreState, timeSimS: number, massKg: number): ForceEvaluation {
    const atmosphere = sampleISAAtmosphere(y.p.y);
    const wind = sampleWindField(y.p, timeSimS, this.windConfig);
    const vAirWorld = sub3(y.v, wind.velocityWorldMps);
    const vAirBody = qRotateVec3(qConj(y.q), vAirWorld);
    const aero = computeAero({
      vAirBody,
      omegaBody: y.w,
      timeSimS,
      atmosphere,
      config: this.config,
      surfacesDeg: this.actuators.surfacesDeg,
      gearPosition: this.actuators.gearPosition,
    });
    const ground = computeGroundContact(
      y.p.x, y.p.y, y.p.z, y.v, massKg, this.actuators.gearPosition, this.config, this.seed,
    );
    return { atmosphere, wind, vAirWorld, vAirBody, aero, ground };
  }

  /** Refresh the cached last-evaluated forces/moments for the snapshot (no integration). */
  private refreshForces(): void {
    const massKg = Math.max(1, this.dryMassKg + this.fuelKg);
    const ev = this.evaluateAt(this.core, this.timeSimS, massKg);
    this.lastAeroForceBody = ev.aero.forceBody;
    this.lastAeroMomentBody = ev.aero.momentBody;
    this.lastGroundForceWorld = ev.ground.forceWorld;
    const tv = computeThrustVector(this.actuators.tvcPitchDeg, this.actuators.tvcYawDeg, this.thrustSmoothN, this.config);
    this.lastThrustForceBody = tv.vectorBodyN;
    this.lastThrustMomentBody = computeThrustMoment(tv.vectorBodyN, this.config);
  }

  private derivatives(
    y: CoreState,
    timeSimS: number,
    massKg: number,
    inertia: Vec3,
    thrustBody: Vec3,
    thrustMoment: Vec3,
  ): { dp: Vec3; dv: Vec3; dq: Quat; dw: Vec3 } {
    const ev = this.evaluateAt(y, timeSimS, massKg);
    const invMass = 1 / Math.max(1e-6, massKg);
    const fBody = add3(ev.aero.forceBody, thrustBody);
    const fWorld = qRotateVec3(y.q, fBody);
    const g = ev.ground.forceWorld;
    const dv = {
      x: (fWorld.x + g.x) * invMass,
      y: (fWorld.y + g.y) * invMass - G0_MPS2,
      z: (fWorld.z + g.z) * invMass,
    };
    const mTotal = add3(ev.aero.momentBody, thrustMoment);
    const iw = { x: inertia.x * y.w.x, y: inertia.y * y.w.y, z: inertia.z * y.w.z };
    const gyro = cross3(y.w, iw);
    const dw = {
      x: (mTotal.x - gyro.x) / inertia.x,
      y: (mTotal.y - gyro.y) / inertia.y,
      z: (mTotal.z - gyro.z) / inertia.z,
    };
    // dq/dt = 0.5 * q ⊗ (ωx, ωy, ωz, 0), ω expressed in the body frame.
    const qd = qMul(y.q, { x: y.w.x, y: y.w.y, z: y.w.z, w: 0 });
    const dq = { x: 0.5 * qd.x, y: 0.5 * qd.y, z: 0.5 * qd.z, w: 0.5 * qd.w };
    return { dp: y.v, dv, dq, dw };
  }

  private integrateRK4(
    y0: CoreState,
    dtS: number,
    timeSimS: number,
    massKg: number,
    inertia: Vec3,
    thrustBody: Vec3,
    thrustMoment: Vec3,
  ): CoreState {
    const half = 0.5 * dtS;
    const k1 = this.derivatives(y0, timeSimS, massKg, inertia, thrustBody, thrustMoment);
    const y2: CoreState = {
      p: { x: y0.p.x + half * k1.dp.x, y: y0.p.y + half * k1.dp.y, z: y0.p.z + half * k1.dp.z },
      v: { x: y0.v.x + half * k1.dv.x, y: y0.v.y + half * k1.dv.y, z: y0.v.z + half * k1.dv.z },
      q: qNormalize({ x: y0.q.x + half * k1.dq.x, y: y0.q.y + half * k1.dq.y, z: y0.q.z + half * k1.dq.z, w: y0.q.w + half * k1.dq.w }),
      w: { x: y0.w.x + half * k1.dw.x, y: y0.w.y + half * k1.dw.y, z: y0.w.z + half * k1.dw.z },
    };
    const k2 = this.derivatives(y2, timeSimS + half, massKg, inertia, thrustBody, thrustMoment);
    const y3: CoreState = {
      p: { x: y0.p.x + half * k2.dp.x, y: y0.p.y + half * k2.dp.y, z: y0.p.z + half * k2.dp.z },
      v: { x: y0.v.x + half * k2.dv.x, y: y0.v.y + half * k2.dv.y, z: y0.v.z + half * k2.dv.z },
      q: qNormalize({ x: y0.q.x + half * k2.dq.x, y: y0.q.y + half * k2.dq.y, z: y0.q.z + half * k2.dq.z, w: y0.q.w + half * k2.dq.w }),
      w: { x: y0.w.x + half * k2.dw.x, y: y0.w.y + half * k2.dw.y, z: y0.w.z + half * k2.dw.z },
    };
    const k3 = this.derivatives(y3, timeSimS + half, massKg, inertia, thrustBody, thrustMoment);
    const y4: CoreState = {
      p: { x: y0.p.x + dtS * k3.dp.x, y: y0.p.y + dtS * k3.dp.y, z: y0.p.z + dtS * k3.dp.z },
      v: { x: y0.v.x + dtS * k3.dv.x, y: y0.v.y + dtS * k3.dv.y, z: y0.v.z + dtS * k3.dv.z },
      q: qNormalize({ x: y0.q.x + dtS * k3.dq.x, y: y0.q.y + dtS * k3.dq.y, z: y0.q.z + dtS * k3.dq.z, w: y0.q.w + dtS * k3.dq.w }),
      w: { x: y0.w.x + dtS * k3.dw.x, y: y0.w.y + dtS * k3.dw.y, z: y0.w.z + dtS * k3.dw.z },
    };
    const k4 = this.derivatives(y4, timeSimS + dtS, massKg, inertia, thrustBody, thrustMoment);
    const w6 = dtS / 6;
    const combine = (a: number, b: number, c: number, d: number): number => a + w6 * (b + 2 * c + 2 * d);
    const next: CoreState = {
      p: {
        x: combine(y0.p.x, k1.dp.x, k2.dp.x, k3.dp.x) + w6 * k4.dp.x,
        y: combine(y0.p.y, k1.dp.y, k2.dp.y, k3.dp.y) + w6 * k4.dp.y,
        z: combine(y0.p.z, k1.dp.z, k2.dp.z, k3.dp.z) + w6 * k4.dp.z,
      },
      v: {
        x: combine(y0.v.x, k1.dv.x, k2.dv.x, k3.dv.x) + w6 * k4.dv.x,
        y: combine(y0.v.y, k1.dv.y, k2.dv.y, k3.dv.y) + w6 * k4.dv.y,
        z: combine(y0.v.z, k1.dv.z, k2.dv.z, k3.dv.z) + w6 * k4.dv.z,
      },
      w: {
        x: combine(y0.w.x, k1.dw.x, k2.dw.x, k3.dw.x) + w6 * k4.dw.x,
        y: combine(y0.w.y, k1.dw.y, k2.dw.y, k3.dw.y) + w6 * k4.dw.y,
        z: combine(y0.w.z, k1.dw.z, k2.dw.z, k3.dw.z) + w6 * k4.dw.z,
      },
      q: qNormalize({
        x: combine(y0.q.x, k1.dq.x, k2.dq.x, k3.dq.x) + w6 * k4.dq.x,
        y: combine(y0.q.y, k1.dq.y, k2.dq.y, k3.dq.y) + w6 * k4.dq.y,
        z: combine(y0.q.z, k1.dq.z, k2.dq.z, k3.dq.z) + w6 * k4.dq.z,
        w: combine(y0.q.w, k1.dq.w, k2.dq.w, k3.dq.w) + w6 * k4.dq.w,
      }),
    };
    return next;
  }

  // -------------------------------------------------------------------------
  // Snapshot construction (every call returns fresh, caller-owned objects)
  // -------------------------------------------------------------------------

  private buildSnapshot(): FlightState {
    const core = this.core;
    const atmosphere = sampleISAAtmosphere(core.p.y);
    const wind = sampleWindField(core.p, this.timeSimS, this.windConfig);
    const velocityAirWorldMps = sub3(core.v, wind.velocityWorldMps);
    const airspeedMps = length3(velocityAirWorldMps);
    const mach = airspeedMps / atmosphere.speedOfSoundMps;
    const dynamicPressurePa = 0.5 * atmosphere.densityKgM3 * airspeedMps * airspeedMps;
    const vAirB = qRotateVec3(qConj(core.q), velocityAirWorldMps);
    const alphaRad = airspeedMps >= 1 ? Math.atan2(-vAirB.y, -vAirB.z) : 0;
    const betaRad = airspeedMps >= 1 ? Math.asin(clamp(vAirB.x / airspeedMps, -1, 1)) : 0;
    const euler = flightEulerFromQuat(core.q);
    const aglM = core.p.y - groundSurfaceM(core.p.x, core.p.z, this.seed);
    const massKg = this.dryMassKg + this.fuelKg;
    const inertiaBodyKgM2 = this.currentInertia(massKg);
    const specificEnergyJPerKg = G0_MPS2 * core.p.y + 0.5 * airspeedMps * airspeedMps;
    const massSafe = Math.max(1e-6, massKg);
    const bodyUpWorld = qRotateVec3(core.q, { x: 0, y: 1, z: 0 });
    const aeroWorld = qRotateVec3(core.q, this.lastAeroForceBody);
    const thrustWorld = qRotateVec3(core.q, this.lastThrustForceBody);
    const specificForceWorld = {
      x: (aeroWorld.x + thrustWorld.x + this.lastGroundForceWorld.x) / massSafe,
      y: (aeroWorld.y + thrustWorld.y + this.lastGroundForceWorld.y) / massSafe,
      z: (aeroWorld.z + thrustWorld.z + this.lastGroundForceWorld.z) / massSafe,
    };
    const loadFactorG = dot3(specificForceWorld, bodyUpWorld) / G0_MPS2;
    const thrustVectorBodyN = cloneVec3(this.lastThrustForceBody);
    const tt = computeThrustTarget(
      this.lastCommand.throttle, this.lastCommand.afterburner, atmosphere, mach, this.fuelKg, this.config,
    );
    const dryLapsedDenominator = tt.dryTotalN * tt.lapseFactor;
    const throttle01 = dryLapsedDenominator > 1e-9 ? clamp(this.thrustSmoothN / dryLapsedDenominator, 0, 1) : 0;
    const warnings = computeWarnings({
      alphaRad, betaRad, loadFactorG, mach, aglM, altitudeMSLM: core.p.y,
      fuelKg: this.fuelKg, fuelCapacityKg: this.config.mass.fuelCapacityKg,
      airspeedMps, gearPosition: this.actuators.gearPosition,
      throttleCommand: this.lastCommand.throttle, afterburnerCommand: this.lastCommand.afterburner,
      alphaStallRad: this.config.aero.alphaStallRad,
      afterburnerMinThrottle: this.config.propulsion.afterburnerMinThrottle,
      numericalGuard: this.guardLatched,
    });
    let activeAssist: ActiveAssistKind;
    if (this.mode === 'inspect') activeAssist = 'none';
    else if (this.recoveryActive) activeAssist = 'recovery';
    else if (this.mode === 'attract') activeAssist = 'attract';
    else if (this.mode === 'maneuver' && (this.run.status === 'running' || this.run.status === 'paused')) activeAssist = 'maneuver';
    else activeAssist = 'manual-sas';

    return {
      timeSimS: this.timeSimS,
      stepIndex: this.stepIndex,
      paused: this.paused,
      mode: this.mode,
      positionWorldM: cloneVec3(core.p),
      velocityWorldMps: cloneVec3(core.v),
      velocityAirWorldMps: cloneVec3(velocityAirWorldMps),
      orientationWorld: cloneQuat(core.q),
      angularVelocityBodyRadS: cloneVec3(core.w),
      massKg,
      inertiaBodyKgM2,
      altitudeMSLM: core.p.y,
      aglM,
      verticalSpeedMps: core.v.y,
      airspeedMps,
      mach,
      dynamicPressurePa,
      alphaRad,
      betaRad,
      loadFactorG,
      headingRad: euler.headingRad,
      pitchRad: euler.pitchRad,
      rollRad: euler.rollRad,
      throttle01,
      afterburner01: this.afterburner01,
      fuelKg: this.fuelKg,
      specificEnergyJPerKg,
      atmosphere: { ...atmosphere },
      wind: {
        velocityWorldMps: cloneVec3(wind.velocityWorldMps),
        gustVelocityWorldMps: cloneVec3(wind.gustVelocityWorldMps),
        turbulenceIntensity: wind.turbulenceIntensity,
      },
      actuators: toPublicActuatorState(this.actuators, thrustVectorBodyN),
      forcesBodyN: {
        aero: cloneVec3(this.lastAeroForceBody),
        thrust: cloneVec3(this.lastThrustForceBody),
      },
      momentsBodyNm: {
        aero: cloneVec3(this.lastAeroMomentBody),
        thrust: cloneVec3(this.lastThrustMomentBody),
        total: add3(this.lastAeroMomentBody, this.lastThrustMomentBody),
      },
      warnings,
      activeAssist,
    };
  }

  // -------------------------------------------------------------------------
  // Fixed-step integration
  // -------------------------------------------------------------------------

  private captureRollback(): RollbackState {
    return {
      core: cloneCore(this.core),
      actuators: clonePhysicalActuators(this.actuators),
      fuelKg: this.fuelKg,
      thrustSmoothN: this.thrustSmoothN,
      afterburner01: this.afterburner01,
      stepIndex: this.stepIndex,
      timeSimS: this.timeSimS,
      run: cloneRunState(this.run),
      recoveryActive: this.recoveryActive,
      recoveryElapsedS: this.recoveryElapsedS,
      guardStreak: this.guardStreak,
    };
  }

  private restoreRollback(s: RollbackState): void {
    this.core = s.core;
    this.actuators = s.actuators;
    this.fuelKg = s.fuelKg;
    this.thrustSmoothN = s.thrustSmoothN;
    this.afterburner01 = s.afterburner01;
    this.stepIndex = s.stepIndex;
    this.timeSimS = s.timeSimS;
    this.run = s.run;
    this.recoveryActive = s.recoveryActive;
    this.recoveryElapsedS = s.recoveryElapsedS;
    this.guardStreak = s.guardStreak;
  }

  /**
   * Advance exactly one fixed step. Order: controller/manual command → sanitiser → mixer →
   * rate-limited actuators → thrust spool → RK4 (aero + thrust + gravity + ground) → fuel →
   * metrics → guards. dt is restricted to (0, 0.05]; application code always passes FIXED_DT_S.
   */
  step(dtS: number = FIXED_DT_S): void {
    if (!(Number.isFinite(dtS) && dtS > 0 && dtS <= 0.05)) {
      throw new RangeError('SimEngine.step(dtS): dtS must be finite and in (0, 0.05]');
    }
    if (this.paused || this.mode === 'inspect') return;
    const isFixedStep = dtS === FIXED_DT_S;
    const rollback = this.captureRollback();
    const preSnap = this.buildSnapshot();
    const activeAtStart =
      this.mode === 'maneuver' && this.run.status === 'running' && this.run.maneuverId !== null;
    let raw: ControlInput;
    let fromController = false;
    let safetyPause = false;

    if (activeAtStart) {
      fromController = true;
      const id = this.run.maneuverId as ManeuverId;
      const meta = getManeuverMeta(id);
      const phaseIdx = Math.min(Math.max(0, this.run.phaseIndex), meta.phases.length - 1);
      const ctx: ControllerContext = {
        state: preSnap,
        phase: meta.phases[phaseIdx],
        phaseIndex: phaseIdx,
        phaseCount: meta.phases.length,
        phaseElapsedS: this.run.phaseElapsedS,
        maneuverElapsedS: this.timeSimS,
        config: this.config,
        windConfig: { ...this.windConfig },
      };
      let decision: ControllerDecision | null = null;
      try {
        decision = this.controllers[id].computeCommand(ctx);
      } catch {
        decision = null;
      }
      const sanitised = sanitizeControllerControl(decision === null ? null : decision.control, SAFE_FALLBACK_CONTROL);
      if (decision === null || sanitised.invalid) {
        raw = cloneControl(SAFE_FALLBACK_CONTROL);
        this.run.status = 'failed';
        this.run.abortReason = 'controller-nonfinite';
        safetyPause = true;
      } else {
        raw = sanitised.control;
        if (typeof decision.failedReason === 'string' && decision.failedReason.length > 0) {
          this.run.status = 'failed';
          this.run.abortReason = decision.failedReason;
        } else if (decision.completed === true) {
          this.run.status = 'completed';
          this.run.progress01 = 1;
        } else if (typeof decision.nextPhaseId === 'string') {
          const nextIdx = meta.phases.findIndex((p) => p.id === decision?.nextPhaseId);
          if (nextIdx > phaseIdx) {
            this.run.phaseIndex = nextIdx;
            this.run.phaseId = meta.phases[nextIdx].id;
            this.run.phaseLabelZh = meta.phases[nextIdx].labelZh;
            this.run.phaseElapsedS = 0;
          }
        }
      }
    } else if (this.mode === 'attract') {
      fromController = true;
      const ctx: ControllerContext = {
        state: preSnap,
        phase: ATTRACT_PHASE,
        phaseIndex: 0,
        phaseCount: 1,
        phaseElapsedS: this.timeSimS,
        maneuverElapsedS: this.timeSimS,
        config: this.config,
        windConfig: { ...this.windConfig },
      };
      let decision: ControllerDecision | null = null;
      try {
        decision = this.attract.computeCommand(ctx);
      } catch {
        decision = null;
      }
      raw = sanitizeControllerControl(decision === null ? null : decision.control, SAFE_FALLBACK_CONTROL).control;
    } else {
      raw = cloneControl(this.manualInput);
    }
    this.lastCommand = cloneControl(raw);

    // --- Effective stick command: controllers drive the mixer directly; manual flight uses SAS ---
    let effective: ControlInput;
    if (fromController) {
      effective = clampControl(raw);
    } else if (this.recoveryActive) {
      effective = clampControl(this.recovery.compute(preSnap, this.manualInput, this.config));
    } else {
      const assistedRaw: ControlInput = this.mode === 'maneuver'
        ? {
            pitch: 0, roll: 0, yaw: 0, throttle: this.manualInput.throttle,
            afterburner: this.manualInput.afterburner, airbrake: this.manualInput.airbrake,
            gearDown: this.manualInput.gearDown,
          }
        : raw;
      effective = clampControl(this.manualAssist.compute(preSnap, assistedRaw, this.manualSettings, this.config));
    }
    this.lastEffective = cloneControl(effective);

    // --- Mixer → rate-limited actuators (including TVC and gear) ---
    const targets = allocateControl(effective, this.config);
    updatePhysicalActuators(this.actuators, targets, effective.gearDown, dtS, this.config);

    // --- Propulsion spool lag (exponential update), TVC vector and nozzle moments ---
    const tt = computeThrustTarget(
      effective.throttle, effective.afterburner, preSnap.atmosphere, preSnap.mach, this.fuelKg, this.config,
    );
    const sp = spoolFactor(dtS, this.config);
    this.thrustSmoothN = Math.max(0, this.thrustSmoothN + (tt.tTargetN - this.thrustSmoothN) * sp);
    this.afterburner01 = clamp(this.afterburner01 + (tt.abEff - this.afterburner01) * sp, 0, 1);
    const tv = computeThrustVector(this.actuators.tvcPitchDeg, this.actuators.tvcYawDeg, this.thrustSmoothN, this.config);
    const thrustBody = tv.vectorBodyN;
    const thrustMoment = computeThrustMoment(thrustBody, this.config);
    const burnKg = fuelFlowKgPerS(this.thrustSmoothN, this.afterburner01, this.config, preSnap.mach) * dtS;
    const massStart = Math.max(1, this.dryMassKg + this.fuelKg);
    const inertiaStart = this.currentInertia(massStart);

    // --- One explicit classical RK4 step of (p, v, q, ω) ---
    const next = this.integrateRK4(this.core, dtS, this.timeSimS, massStart, inertiaStart, thrustBody, thrustMoment);
    if (dot4(next.q, this.core.q) < 0) {
      next.q = { x: -next.q.x, y: -next.q.y, z: -next.q.z, w: -next.q.w };
    }
    const newStepIndex = this.stepIndex + 1;
    const newTimeSimS = isFixedStep ? newStepIndex * FIXED_DT_S : this.timeSimS + dtS;

    // Ground constraint: hard penetration floor (0.2 m) on top of the soft spring-damper, then
    // the sink-rate clamp for a barely-touching gear (architecture §5.9).
    const surfaceYNow = groundSurfaceM(next.p.x, next.p.z, this.seed);
    const clearanceNow = groundClearanceM(this.actuators.gearPosition, this.config);
    let penetration = surfaceYNow + clearanceNow - next.p.y;
    if (penetration > MAX_GROUND_PENETRATION_M) {
      next.p.y = surfaceYNow + clearanceNow - MAX_GROUND_PENETRATION_M;
      if (next.v.y < 0) next.v.y = 0;
      penetration = MAX_GROUND_PENETRATION_M;
    }
    if (penetration > 0 && penetration <= TOUCHDOWN_CLAMP_PENETRATION_M && next.v.y < TOUCHDOWN_SINK_CLAMP_MPS) {
      next.v.y = TOUCHDOWN_SINK_CLAMP_MPS;
    }

    // --- Numerical guard: roll back this step and pause, never expose NaN state ---
    const finite =
      isFiniteCore(next) && Number.isFinite(this.thrustSmoothN) &&
      Number.isFinite(this.afterburner01) && Number.isFinite(burnKg);
    const omegaHigh =
      Math.abs(next.w.x) > 6 || Math.abs(next.w.y) > 6 || Math.abs(next.w.z) > 6;
    this.guardStreak = omegaHigh ? this.guardStreak + 1 : 0;
    if (!finite || this.guardStreak > 30) {
      this.restoreRollback(rollback);
      this.paused = true;
      this.guardLatched = true;
      if (this.run.maneuverId !== null && (this.run.status === 'running' || this.run.status === 'paused')) {
        this.run.status = 'failed';
        this.run.abortReason = 'numerical-guard';
      }
      this.run.recoveryActive = false;
      this.recoveryActive = false;
      this.recoveryElapsedS = 0;
      return;
    }

    // --- Commit ---
    this.core = next;
    this.stepIndex = newStepIndex;
    this.timeSimS = newTimeSimS;
    this.fuelKg = Math.max(0, this.fuelKg - burnKg);
    this.refreshForces();

    const needPostSnap = activeAtStart || this.recoveryActive;
    const postSnap = needPostSnap ? this.buildSnapshot() : null;

    if (activeAtStart && this.run.maneuverId !== null && postSnap !== null) {
      const id = this.run.maneuverId as ManeuverId;
      const meta = getManeuverMeta(id);
      this.run.phaseElapsedS += dtS;
      const snap = postSnap;
      const sbrMean = meanSplitOpeningDeg(snap);
      this.airbrakeSumDeg += sbrMean;
      this.airbrakeCount += 1;
      const meanAirbrake = this.airbrakeCount > 0 ? this.airbrakeSumDeg / this.airbrakeCount : sbrMean;
      updateMetricsFromState(this.run.metrics, snap, meanAirbrake, this.entryEnergyJPerKg);
      this.run.metrics.phaseElapsedS = this.run.phaseElapsedS;
      if (this.run.status === 'completed') {
        this.run.progress01 = 1;
      } else {
        const rawProgress = computeRawProgress(meta, this.run.phaseIndex, this.run.phaseElapsedS);
        this.run.progress01 = Math.max(this.run.progress01, rawProgress);
      }
      if (this.run.status === 'running' && this.run.metrics.elapsedS >= meta.durationLimitS) {
        this.run.status = 'failed';
        this.run.abortReason = 'timeout';
      }
      if (this.run.status === 'running') {
        const allowedContact = snap.actuators.gearPosition > 0.95 && snap.verticalSpeedMps > -3.0;
        if (snap.aglM < 15 && !allowedContact) {
          this.run.status = 'aborted';
          this.run.abortReason = 'envelope-limit';
          this.run.recoveryActive = true;
          this.mode = 'manual';
          this.recoveryActive = true;
          this.recoveryElapsedS = 0;
          this.recovery.reset();
          this.manualAssist.reset();
          this.paused = false;
          this.guardStreak = 0;
        }
      }
    }

    if (this.recoveryActive) {
      this.recoveryElapsedS += dtS;
      const snap = postSnap ?? this.buildSnapshot();
      const safe =
        Math.abs(snap.alphaRad) < degToRad(10) && Math.abs(snap.rollRad) < degToRad(15);
      if (this.recoveryElapsedS >= 35 || safe) {
        this.recoveryActive = false;
        this.recoveryElapsedS = 0;
        this.run.recoveryActive = false;
        this.manualAssist.reset();
      }
    }

    if (safetyPause) this.paused = true;
  }

  // -------------------------------------------------------------------------
  // SimEngine public API
  // -------------------------------------------------------------------------

  getState(): FlightState {
    return this.buildSnapshot();
  }

  setPaused(paused: boolean): void {
    const next = paused === true;
    this.paused = next;
    if (this.run.status === 'running' && next) this.run.status = 'paused';
    else if (this.run.status === 'paused' && !next) this.run.status = 'running';
  }

  setMode(mode: ExperienceMode): void {
    if (mode === this.mode) {
      if (mode === 'inspect') this.paused = true;
      return;
    }
    const previousMode = this.mode;
    if (previousMode === 'maneuver' && (this.run.status === 'running' || this.run.status === 'paused')) {
      this.run.status = 'aborted';
      this.run.abortReason = mode === 'manual' ? 'manual-takeover' : 'mode-changed';
      this.run.recoveryActive = false;
    }
    this.mode = mode;
    if (mode !== 'manual') {
      this.recoveryActive = false;
      this.recoveryElapsedS = 0;
      this.run.recoveryActive = false;
    }
    if (mode === 'inspect') this.paused = true;
    this.manualAssist.reset();
    this.recovery.reset();
    this.guardStreak = 0;
  }

  setManualInput(patch: Partial<ControlInput>): void {
    if (this.mode === 'maneuver' && (this.run.status === 'running' || this.run.status === 'paused')) {
      const p = isPlainRecord(patch) ? patch : {};
      const activeStick = (v: unknown): boolean =>
        typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > 0.05;
      if (activeStick(p.pitch) || activeStick(p.roll) || activeStick(p.yaw)) {
        // Manual stick input is an immediate, continuous takeover (no state jump).
        this.run.status = 'aborted';
        this.run.abortReason = 'manual-takeover';
        this.run.recoveryActive = false;
        this.mode = 'manual';
        this.recoveryActive = false;
        this.recoveryElapsedS = 0;
        this.paused = false;
        this.manualAssist.reset();
        this.recovery.reset();
        this.guardStreak = 0;
      }
    }
    this.manualInput = applyManualInputPatch(this.manualInput, patch);
  }

  getManualInput(): ControlInput {
    return cloneControl(this.manualInput);
  }

  setManualSettings(patch: Partial<ManualFlightSettings>): void {
    if (!isPlainRecord(patch)) return;
    const next: ManualFlightSettings = { ...this.manualSettings };
    if (typeof patch.attitudeAssist === 'boolean') next.attitudeAssist = patch.attitudeAssist;
    if (typeof patch.autoCoordination === 'boolean') next.autoCoordination = patch.autoCoordination;
    if (typeof patch.envelopeProtection === 'boolean') next.envelopeProtection = patch.envelopeProtection;
    if (typeof patch.maxBankDeg === 'number' && Number.isFinite(patch.maxBankDeg)) {
      next.maxBankDeg = clamp(patch.maxBankDeg, 5, 85);
    }
    this.manualSettings = next;
  }

  cancelRecovery(): void {
    if (!this.recoveryActive) return;
    this.recoveryActive = false;
    this.recoveryElapsedS = 0;
    this.run.recoveryActive = false;
    this.manualAssist.reset();
  }

  setWindConfig(patch: Partial<WindConfig>): void {
    this.windConfig = sanitizeWindConfig(this.windConfig, patch);
  }

  getWindConfig(): WindConfig {
    return { ...this.windConfig };
  }

  startManeuver(id: ManeuverId, options?: { resetToEntry?: boolean }): void {
    const meta = getManeuverMeta(id);
    const resetToEntry = options?.resetToEntry ?? true;
    if (resetToEntry) this.placeAtManeuverEntry(meta.entry);
    this.timeSimS = 0;
    this.stepIndex = 0;
    this.mode = 'maneuver';
    this.paused = false;
    this.recoveryActive = false;
    this.recoveryElapsedS = 0;
    this.guardStreak = 0;
    this.guardLatched = false;
    for (const mid of MANEUVER_IDS) this.controllers[mid].reset();
    this.attract.reset();
    this.manualAssist.reset();
    this.recovery.reset();
    const snap = this.buildSnapshot();
    this.run = createRunningRun(id, snap);
    this.airbrakeSumDeg = meanSplitOpeningDeg(snap);
    this.airbrakeCount = 1;
    this.entryEnergyJPerKg = snap.specificEnergyJPerKg;
    this.lastCommand = cloneControl(this.manualInput);
  }

  resetManeuver(id: ManeuverId): void {
    const meta = getManeuverMeta(id);
    this.placeAtManeuverEntry(meta.entry);
    this.timeSimS = 0;
    this.stepIndex = 0;
    this.mode = 'maneuver';
    this.paused = true;
    this.recoveryActive = false;
    this.recoveryElapsedS = 0;
    this.guardStreak = 0;
    this.guardLatched = false;
    for (const mid of MANEUVER_IDS) this.controllers[mid].reset();
    this.attract.reset();
    this.manualAssist.reset();
    this.recovery.reset();
    const snap = this.buildSnapshot();
    this.run = createPreviewRun(id, snap);
    this.airbrakeSumDeg = meanSplitOpeningDeg(snap);
    this.airbrakeCount = 1;
    this.entryEnergyJPerKg = snap.specificEnergyJPerKg;
  }

  abortManeuver(options?: { recover?: boolean }): void {
    const recover = options?.recover ?? true;
    if (this.run.maneuverId !== null) {
      this.run.status = 'aborted';
      this.run.abortReason = 'user-abort';
    }
    this.mode = 'manual';
    this.recoveryActive = recover;
    this.recoveryElapsedS = 0;
    this.run.recoveryActive = recover;
    this.paused = false;
    this.manualAssist.reset();
    this.recovery.reset();
    this.guardStreak = 0;
  }

  reset(init?: Partial<ScenarioInit>): void {
    const merged = mergeScenarioInit(DEFAULT_SCENARIO_INIT, init);
    this.mode = 'attract';
    this.paused = false;
    this.placeAtScenario(merged);
    this.run = createIdleRun();
    this.entryEnergyJPerKg = 0;
    this.airbrakeSumDeg = 0;
    this.airbrakeCount = 0;
    this.recoveryActive = false;
    this.recoveryElapsedS = 0;
    this.guardStreak = 0;
    this.guardLatched = false;
    for (const mid of MANEUVER_IDS) this.controllers[mid].reset();
    this.attract.reset();
    this.manualAssist.reset();
    this.recovery.reset();
  }

  getManeuverRun(): ManeuverRunState {
    return cloneRunState(this.run);
  }

  // -------------------------------------------------------------------------
  // Read-only diagnostics (not part of the SimEngine interface; used by tests/tools)
  // -------------------------------------------------------------------------

  /** Last raw command handed to allocation (for AB-gate / controller assertions). */
  getLastCommand(): ControlInput {
    return cloneControl(this.lastCommand);
  }

  /** Last post-SAS effective sticks actually offered to the mixer. */
  getLastEffectiveControl(): ControlInput {
    return cloneControl(this.lastEffective);
  }

  /** Number of continuous-state members (for tests that assert no extra state leaks). */
  getSurfaceRecordKeys(): readonly string[] {
    return SURFACE_IDS;
  }
}
