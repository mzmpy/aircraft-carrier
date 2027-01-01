# RANGE-02 · J-36 飞行试验记录台 — TypeScript 接口与模块契约

| 项 | 内容 |
|---|---|
| 文档编号 / 版本 | CONTRACTS v1.0（冻结基线） |
| 编写 / 日期 | systems-architect / 2026-12-29 |
| 规范地位 | **所有接口签名、字段名、单位、常量字符串和导出函数名的唯一真值**。四实现 lane 按此独立编码，不得各自另造同义类型。 |
| 复制规则 | 下方 `<!-- BEGIN src/shared/contracts.ts -->` 与 `<!-- END src/shared/contracts.ts -->` 之间的**单个 TypeScript 代码块由 t3 逐字复制**为 `src/shared/contracts.ts`（含 `import type * as THREE from 'three'`）。块内只有接口、类型别名和纯常量，无任何实现函数。 |
| 相关文档 | [requirements.md](./requirements.md) · [architecture.md](./architecture.md) · [visual-direction.md](./visual-direction.md) · [traceability.md](./traceability.md) |

**通用规则**：
- 类型导入与运行时导入分离：跨层只引用类型时用 `import type { ... } from '../shared/contracts'`。
- 契约中的 `Vec3`、`Quat` 是纯数据结构（不含 Three 方法），方便 `structuredClone`、JSON 序列化、`toEqual` 确定性断言与 Node 无头测试。模型和环境侧用 `obj.position.set(v.x, v.y, v.z)` / `obj.quaternion.set(q.x, q.y, q.z, q.w)` 转 Three 对象。
- 禁止在任何 lane 公共导出上使用 `any`；`FlightState` 等快照由提供方深拷贝返回，调用方读取后不修改。
- 坐标与符号总纲（务必先记住）：世界 `+X` 东、`+Y` 海拔上、`-Z` 北；机体 `+X` 右舷、`+Y` 机背、`-Z` 机头、`+Z` 机尾；四元数 `w` 为标量、旋转体→世界；正 `pitch` 杆抬头、正 `roll` 杆右滚、正 `yaw` 杆右偏航；`elv/ctr` 正角=后缘向下偏，`sbr` 四个角均存非负张开量。

<!-- BEGIN src/shared/contracts.ts -->
```ts
import type * as THREE from 'three';

// ============================================================================
// RANGE-02 · J-36 Flight Test Lab — Canonical shared contracts
// Target file: src/shared/contracts.ts (copied verbatim by scaffold lane t3).
// Pure types + pure constants only: no classes, no functions, no side effects.
// Units: SI (m, kg, s, rad, rad/s, N, N·m, Pa, K) unless field name says Deg.
// ============================================================================

export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number } // Hamilton (x,y,z vector, w scalar), body -> world
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type EvidenceGrade = 'A' | 'B' | 'C' | 'D' | 'SIM'; // A-D = dossier scale; SIM = simulator assumption/output (orthogonal label)
export type ProvenanceBasis =
  | 'observed-imagery'
  | 'satellite-estimate'
  | 'reported-measurement'
  | 'analyst-inference'
  | 'unverified-rumor'
  | 'simulator-assumption'
  | 'blockout-choice'
  | 'simulation-output';
export type EvidenceOverlayMode = 'off' | 'grade';
export type QualityTier = 'low' | 'medium' | 'high';
export type TimeScale = 0.25 | 0.5 | 1 | 2;
export type ExperienceMode = 'attract' | 'maneuver' | 'manual' | 'inspect';
export type CameraMode = 'cinematic' | 'chase' | 'flyby' | 'orbit' | 'nose';
export type AircraftVariant = 'P2'; // Fixed P2 prototype only (CAP-01). Future extension widens this union explicitly.
export type FinishVariant = 'p2-baseline' | 'conformal-study';

export const FIXED_DT_S = 1 / 120;
export const MAX_SUBSTEPS_PER_FRAME = 8;
export const MAX_FRAME_DELTA_S = 0.1;
export const G0_MPS2 = 9.80665;
export const R_AIR_SPECIFIC = 287.05287;
export const GAMMA_AIR = 1.4;
export const ISA_T0_K = 288.15;
export const ISA_P0_PA = 101325;
export const ISA_RHO0 = 1.225;
export const MIN_ATMOS_ALTITUDE_M = -500;
export const MAX_ATMOS_ALTITUDE_M = 32000;
export const WATER_LEVEL_M = 0;
export const DRY_LAKE_ELEVATION_M = 40;
export const DRY_LAKE_FLAT_RADIUS_M = 9000;
export const DRY_LAKE_BLEND_OUTER_M = 14000;
export const DEFAULT_SEED = 20251028; // P2 public reveal date; deterministic seed, NOT serial evidence

// ---------------------------------------------------------------------------
// Discrete ID arrays and derived union types (DRY source of truth)
// ---------------------------------------------------------------------------
export const SURFACE_IDS = [
  'elv-l-1', 'elv-l-2', 'elv-l-3', 'elv-l-4',
  'elv-r-1', 'elv-r-2', 'elv-r-3', 'elv-r-4',
  'sbr-l-up', 'sbr-l-lo', 'sbr-r-up', 'sbr-r-lo',
  'ctr-1', 'ctr-2', 'ctr-3', 'ctr-4', 'ctr-5'
] as const;
export type SurfaceId = (typeof SURFACE_IDS)[number];

export const MANEUVER_IDS = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'] as const;
export type ManeuverId = (typeof MANEUVER_IDS)[number];

export const AIRFRAME_PART_IDS = [
  'nose-radome', 'canopy', 'dorsal-dsi', 'ventral-dsi-left', 'ventral-dsi-right',
  'tvc-nozzle-left', 'tvc-nozzle-center', 'tvc-nozzle-right',
  'split-ruddervon-left', 'split-ruddervon-right', 'elevon-left', 'elevon-right',
  'main-gear-left', 'main-gear-right', 'nose-gear',
  'eo-aperture-left', 'eo-aperture-right', 'rf-aperture-left', 'rf-aperture-right',
  'air-data-probe', 'center-bay', 'side-bay-left', 'side-bay-right', 'conformal-panel-dorsal'
] as const;
export type AirframePartId = (typeof AIRFRAME_PART_IDS)[number];

export const HOTSPOT_PART_IDS = [
  'canopy', 'dorsal-dsi', 'ventral-dsi-left', 'ventral-dsi-right',
  'tvc-nozzle-left', 'tvc-nozzle-center', 'tvc-nozzle-right',
  'split-ruddervon-left', 'split-ruddervon-right', 'main-gear-left', 'main-gear-right',
  'eo-aperture-left', 'eo-aperture-right', 'air-data-probe', 'center-bay', 'conformal-panel-dorsal'
] as const satisfies readonly AirframePartId[];

export const AIRCRAFT_ANCHOR_IDS = [
  'cg', 'nose-tip', 'tail-center', 'canopy-cockpit', 'pilot-head', 'chase-base',
  'wingtip-left', 'wingtip-right', 'dorsal-top',
  'nozzle-left', 'nozzle-center', 'nozzle-right',
  'gear-contact-nose', 'gear-contact-left', 'gear-contact-right'
] as const;
export type AircraftAnchorId = (typeof AIRCRAFT_ANCHOR_IDS)[number];

// Surface sign convention:
// elv-* and ctr-*: positive = trailing edge DOWN (deg, range -25..+25).
// sbr-* (up and lo BOTH): positive = non-negative OPENING angle magnitude (deg, 0..55);
//   model rotates upper leaf upward and lower leaf downward by this angle internally.
export const SURFACE_DEFLECTION_LIMITS_DEG: Readonly<Record<SurfaceId, { min: number; max: number }>> = {
  'elv-l-1': { min: -25, max: 25 }, 'elv-l-2': { min: -25, max: 25 },
  'elv-l-3': { min: -25, max: 25 }, 'elv-l-4': { min: -25, max: 25 },
  'elv-r-1': { min: -25, max: 25 }, 'elv-r-2': { min: -25, max: 25 },
  'elv-r-3': { min: -25, max: 25 }, 'elv-r-4': { min: -25, max: 25 },
  'sbr-l-up': { min: 0, max: 55 }, 'sbr-l-lo': { min: 0, max: 55 },
  'sbr-r-up': { min: 0, max: 55 }, 'sbr-r-lo': { min: 0, max: 55 },
  'ctr-1': { min: -25, max: 25 }, 'ctr-2': { min: -25, max: 25 },
  'ctr-3': { min: -25, max: 25 }, 'ctr-4': { min: -25, max: 25 }, 'ctr-5': { min: -25, max: 25 }
};

// P2 geometric anchor constants (span-normalized values from dossier 4.2 are BLOCKOUT choices, not measurements).
// x = fraction * wingspanM; zBody = zNormFromNose * wingspanM - lengthM * cgFromNoseFraction.
export const P2_GEOMETRY = {
  wingspanM: 19.812,               // 65 ft * 0.3048 (B-grade satellite estimate; +-5-8% editorial uncertainty)
  lengthM: 18.898,                 // ~62 ft (ratio ~0.954; conflicting 18.9 / >=21.34 / ~27.74 m estimates)
  normalizedLengthOverSpan: 0.954, // rounded display ratio
  cgFromNoseFraction: 0.46,        // SIM blockout assumption
  cgHeightAboveGroundM: 2.6,       // SIM gear-down CG height above ground
  bellyClearanceM: 1.5,            // SIM minimum belly clearance used by ground constraint
  referenceAreaM2: 219,            // SIM blockout planform area
  referenceChordM: 11.05,          // SIM S / span reference chord
  nozzleOrderLeftCenterRight: true, // nozzles[0]=left(-X), [1]=center(0), [2]=right(+X)
  nozzleXFractionsOfSpan: [-0.13, 0, 0.13],
  nozzleZNormFromNose: 0.94,
  nozzleCenterYBodyM: 0.15,        // SIM nozzle axis height relative to CG plane
  thrustInsetFromTailM: 1.0,       // thrust application point z = zTail - 1.0 m
  intakeLateralFraction: 0.13,
  mainGearXFraction: 0.15,
  mainGearZNorm: 0.55,
  noseGearZNorm: 0.12,
  canopyZNormMin: 0.10,
  canopyZNormMax: 0.26,
  dorsalIntakeZNormMin: 0.28,
  dorsalIntakeZNormMax: 0.55,
  ventralIntakeZNormMin: 0.22,
  ventralIntakeZNormMax: 0.40,
  controlSurfaceLeverZNorm: 0.90
} as const;

// ---------------------------------------------------------------------------
// Atmosphere, wind and quality tier specs
// ---------------------------------------------------------------------------
export interface AtmosphereSample {
  altitudeM: number;           // clamped sampled altitude MSL in [-500, 32000]
  temperatureK: number;
  pressurePa: number;
  densityKgM3: number;
  speedOfSoundMps: number;
  dynamicViscosityPaS: number;
}

export interface WindConfig {
  enabled: boolean;             // false -> zero wind and zero gusts
  prevailingEastMps: number;    // positive = air moves East (+X world); North component maps to -Z
  prevailingNorthMps: number;   // positive = air moves North (-Z world)
  turbulence: number;           // 0..1 (clamped); 0 => gust vector exactly (0,0,0)
  altitudeGainPer10km: number;  // horizontal prevailing scale gain per 10 km, default 0.35
  seed: number;                 // integer seed for gust phase offsets
}
export const DEFAULT_WIND_CONFIG: WindConfig = {
  enabled: true, prevailingEastMps: 10, prevailingNorthMps: 6,
  turbulence: 0.15, altitudeGainPer10km: 0.35, seed: DEFAULT_SEED
};

export interface WindSample {
  velocityWorldMps: Vec3;      // total wind (prevailing + gust), air mass velocity relative ground
  gustVelocityWorldMps: Vec3;  // gust-only subset
  turbulenceIntensity: number; // effective applied turbulence 0..1 (0 when disabled)
}

export interface QualityTierSpec {
  maxPixelRatio: number;
  shadowMapSize: number;
  modelMaxTriangles: number;
  modelMaxDrawCalls: number;
  envMaxTriangles: number;
  envMaxDrawCalls: number;
  sceneMaxDrawCalls: number;
  sceneMaxTriangles: number;
  airflowStreaks: number;
  cloudDetailScale: number;
  cloudShadowsEnabled: boolean;
}
export const QUALITY_TIER_SPECS: Readonly<Record<QualityTier, QualityTierSpec>> = {
  high:   { maxPixelRatio: 1.75, shadowMapSize: 2048, modelMaxTriangles: 150000, modelMaxDrawCalls: 130, envMaxTriangles: 450000, envMaxDrawCalls: 65, sceneMaxDrawCalls: 260, sceneMaxTriangles: 1200000, airflowStreaks: 1600, cloudDetailScale: 1.0,  cloudShadowsEnabled: true },
  medium: { maxPixelRatio: 1.25, shadowMapSize: 1024, modelMaxTriangles: 90000,  modelMaxDrawCalls: 85,  envMaxTriangles: 240000, envMaxDrawCalls: 45, sceneMaxDrawCalls: 180, sceneMaxTriangles: 650000,  airflowStreaks: 900,  cloudDetailScale: 0.72, cloudShadowsEnabled: true },
  low:    { maxPixelRatio: 1.0,  shadowMapSize: 512,  modelMaxTriangles: 45000,  modelMaxDrawCalls: 45,  envMaxTriangles: 120000, envMaxDrawCalls: 30, sceneMaxDrawCalls: 110, sceneMaxTriangles: 300000,  airflowStreaks: 400,  cloudDetailScale: 0.45, cloudShadowsEnabled: false }
};

// ---------------------------------------------------------------------------
// Aircraft configuration — every aerodynamic / propulsion number here is SIM assumption
// ---------------------------------------------------------------------------
export interface GeometryConfig {
  wingspanM: number;
  lengthM: number;
  cgFromNoseFraction: number;
  cgHeightAboveGroundM: number;
  referenceAreaM2: number;
  referenceChordM: number;
}
export interface MassInertiaAssumptions {
  initialMassKg: number;          // gross initial mass incl. initialFuelKg (SIM)
  fuelCapacityKg: number;         // SIM
  initialFuelKg: number;          // SIM (dry mass = initialMassKg - initialFuelKg)
  inertiaBodyKgM2: Vec3;          // about body X (pitch), Y (yaw), Z (roll) axes respectively (SIM)
}
export interface AeroAssumptions {
  cl0: number;                    // SIM lift intercept
  liftSlopePerRad: number;        // SIM lift slope dCL/dalpha
  clMax: number;                  // SIM peak lift coefficient
  alphaStallRad: number;          // SIM stall alpha (rad)
  flatPlateClFactor: number;      // SIM post-stall flat-plate CL = factor * sin(2*alpha) blend
  cd0Subsonic: number;            // SIM zero-lift drag subsonic
  cd0Supersonic: number;          // SIM zero-lift drag supersonic
  waveDragMachStart: number;      // SIM transonic rise start Mach
  waveDragMachFull: number;       // SIM wave-drag full Mach
  inducedDragFactor: number;      // SIM CDi = k * CL^2
  cdHighAoaFactor: number;        // SIM separation / high-AoA pressure drag scale
  cdAirbrakeMax: number;          // SIM added CD at reference 50 deg symmetric split opening
  cdGearDown: number;             // SIM added CD at gearPosition = 1
  sideForceBetaSlope: number;     // SIM positive slope magnitude: CY(+X body) = -slope * beta
  pitchStaticCmAlphaPerRad: number; // SIM pitch static stability slope of Mx coefficient wrt alpha (negative = restoring)
  pitchDampingDerivative: number; // SIM pitch rate damping derivative magnitude (positive value -> damping opposes +omega_x)
  rollDampingDerivative: number;  // SIM roll damping derivative magnitude about body Z axis (positive magnitude -> opposes omega_z)
  yawDampingDerivative: number;   // SIM yaw damping derivative magnitude about body Y axis (positive magnitude -> opposes omega_y)
  yawWeathervaneCmPerRad: number; // SIM weathervane slope magnitude: positive beta -> restoring yaw-right moment My < 0
  controlLiftDeltaPerRad: number; // SIM incremental local CL per radian of trailing-edge-down deflection
  controlLeverArmM: number;       // SIM distance behind CG for symmetric elevon lift increment
  controlEffectivenessScale: number; // SIM global multiplier on control-surface aero effect (tests set 0 to disable)
}
export interface PropulsionAssumptions {
  engineCount: number;            // 3 (visible); per-engine parameters below
  dryThrustPerEngineN: number;    // SIM military rated thrust per engine at sea level static
  afterburnerThrustPerEngineN: number; // SIM max afterburning thrust per engine at sea level static
  idleThrustFraction: number;     // SIM fraction of dry thrust at throttle = 0
  afterburnerMinThrottle: number; // SIM throttle gate (0.85) below which AB cannot ignite
  spoolTimeConstantS: number;     // SIM first-order thrust spool time constant
  tsfcDryKgPerNPerS: number;      // SIM specific fuel consumption dry
  tsfcAbKgPerNPerS: number;       // SIM specific fuel consumption under afterburner
  thrustLapseDensityExponent: number;  // SIM density lapse exponent (0.55)
  thrustRamMachGainPerMach: number;    // SIM ram recovery gain per Mach above 0.8 (0.18)
  thrustLapseMinFactor: number;        // SIM lower clamp of lapse factor
  thrustLapseMaxFactor: number;        // SIM upper clamp of lapse factor
  highMachBoostStartMach: number;      // SIM WHAT-IF: Mach where combined-cycle augmentation begins (1.9)
  highMachBoostFullMach: number;       // Mach where augmentation reaches its maximum (2.6)
  highMachBoostFadeStartMach: number;  // Mach where augmentation starts fading toward 1 (6.85)
  highMachBoostFadeEndMach: number;    // Mach where augmentation is back to 1 (7.45)
  highMachThrustMultiplier: number;    // WHAT-IF max thrust multiplier above lapse-limited thrust (8.0)
  highMachTsfcScale: number;           // WHAT-IF fuel-flow scale while augmented (0.2)
  tvcMaxPitchDeg: number;              // SIM P2 TVC pitch actuator limit (+15)
  tvcMaxYawDeg: number;                // SIM simplified lateral vectoring limit (+10); real 2D nozzle yaw authority unproven
  tvcThrustCosLoss: boolean;           // true -> thrust force vector projected with cos losses
}
export interface ActuatorConfig {
  surfaceRateDegPerS: number;     // SIM elevon/center rate limit (90)
  splitRateDegPerS: number;       // SIM split ruddervon rate limit (60)
  tvcRateDegPerS: number;         // SIM TVC angle rate limit (45)
  gearTransitTimeS: number;       // SIM full 0->1 or 1->0 gear transit time (10)
}
export interface AircraftConfig {
  variant: AircraftVariant;       // 'P2'
  geometry: GeometryConfig;
  mass: MassInertiaAssumptions;
  aero: AeroAssumptions;
  propulsion: PropulsionAssumptions;
  actuator: ActuatorConfig;
}

export const DEFAULT_AIRCRAFT_CONFIG: AircraftConfig = {
  variant: 'P2',
  geometry: {
    wingspanM: P2_GEOMETRY.wingspanM, lengthM: P2_GEOMETRY.lengthM,
    cgFromNoseFraction: P2_GEOMETRY.cgFromNoseFraction, cgHeightAboveGroundM: P2_GEOMETRY.cgHeightAboveGroundM,
    referenceAreaM2: P2_GEOMETRY.referenceAreaM2, referenceChordM: P2_GEOMETRY.referenceChordM
  },
  mass: {
    initialMassKg: 48000, fuelCapacityKg: 14000, initialFuelKg: 11000,
    inertiaBodyKgM2: { x: 1650000, y: 2100000, z: 340000 }
  },
  aero: {
    cl0: 0.05, liftSlopePerRad: 2.8, clMax: 1.15, alphaStallRad: 0.38, flatPlateClFactor: 1.1,
    cd0Subsonic: 0.0135, cd0Supersonic: 0.0205, waveDragMachStart: 0.85, waveDragMachFull: 1.3,
    inducedDragFactor: 0.25, cdHighAoaFactor: 0.65, cdAirbrakeMax: 0.095, cdGearDown: 0.025,
    sideForceBetaSlope: 1.4, pitchStaticCmAlphaPerRad: -0.35,
    pitchDampingDerivative: 9.0, rollDampingDerivative: 0.42, yawDampingDerivative: 1.8, yawWeathervaneCmPerRad: 0.06,
    controlLiftDeltaPerRad: 0.45, controlLeverArmM: 4.8, controlEffectivenessScale: 1.0
  },
  propulsion: {
    engineCount: 3, dryThrustPerEngineN: 98000, afterburnerThrustPerEngineN: 132000,
    idleThrustFraction: 0.06, afterburnerMinThrottle: 0.85, spoolTimeConstantS: 1.6,
    tsfcDryKgPerNPerS: 0.000027, tsfcAbKgPerNPerS: 0.00006,
    thrustLapseDensityExponent: 0.55, thrustRamMachGainPerMach: 0.18, thrustLapseMinFactor: 0.12, thrustLapseMaxFactor: 1.35,
    highMachBoostStartMach: 1.9, highMachBoostFullMach: 2.6, highMachBoostFadeStartMach: 6.85, highMachBoostFadeEndMach: 7.45,
    highMachThrustMultiplier: 8.0, highMachTsfcScale: 0.2,
    tvcMaxPitchDeg: 15, tvcMaxYawDeg: 10, tvcThrustCosLoss: true
  },
  actuator: { surfaceRateDegPerS: 90, splitRateDegPerS: 60, tvcRateDegPerS: 45, gearTransitTimeS: 10 }
};

// ---------------------------------------------------------------------------
// Controls, actuators, flight state, warnings
// ---------------------------------------------------------------------------
export interface ControlInput {
  pitch: number;      // -1..+1, positive = pull up (pitch up)
  roll: number;       // -1..+1, positive = roll right (right wing down)
  yaw: number;        // -1..+1, positive = yaw right (nose toward +X)
  throttle: number;   // 0..1 (military/dry throttle fraction; AB requires >= afterburnerMinThrottle)
  afterburner: number; // 0..1 command
  airbrake: number;   // 0..1 symmetric split-ruddervon opening command (1 ~ 50 deg nominal target)
  gearDown: boolean;  // target gear position
}

export interface ActuatorState {
  surfacesDeg: Record<SurfaceId, number>; // actual physical angles after rate/position limits (17 keys)
  gearPosition: number;          // actual 0..1 (0 retracted, 1 down & locked)
  tvcPitchDeg: number;           // actual TVC pitch angle (force-vector sense: negative pushes tail down -> nose up)
  tvcYawDeg: number;             // actual TVC yaw angle (positive = thrust force component +X right -> pushes tail right)
  thrustN: number;               // magnitude of resultant thrust vector |thrustVectorBodyN| (N)
  thrustVectorBodyN: Vec3;       // actual 3D thrust force vector in body frame (acts near -Z forward when neutral)
}

export type WarningCode =
  | 'alpha-high' | 'alpha-stall' | 'beta-high' | 'g-pos-limit' | 'g-neg-limit'
  | 'mach-high' | 'altitude-floor' | 'altitude-ceiling' | 'fuel-low' | 'fuel-starved'
  | 'gear-speed-high' | 'gear-not-down' | 'afterburner-gate' | 'numerical-guard';
export interface LimitWarning {
  code: WarningCode;
  severity: 'info' | 'caution' | 'warning';
  labelZh: string;
  value: number;   // current value in SI or deg depending on code (documented in flight-model.md)
  limit: number;   // SIM threshold that triggered warning
}

export type ActiveAssistKind = 'none' | 'manual-sas' | 'recovery' | 'attract' | 'maneuver';

export interface FlightState {
  timeSimS: number;                 // episode simulation time (0 after reset / startManeuver)
  stepIndex: number;                // fixed steps executed since episode reset
  paused: boolean;
  mode: ExperienceMode;
  positionWorldM: Vec3;             // CG position in local world frame (x East, y alt MSL, z South/-z North)
  velocityWorldMps: Vec3;           // ground/inertial velocity relative local frame
  velocityAirWorldMps: Vec3;         // velocity relative to moving air = velocityWorldMps - wind.velocityWorldMps
  orientationWorld: Quat;           // unit quaternion rotating body -> world
  angularVelocityBodyRadS: Vec3;    // body angular velocity about body +X (pitch up +), +Y (yaw left +), +Z (roll left +)
  massKg: number;
  inertiaBodyKgM2: Vec3;            // current principal moments about body X/Y/Z
  altitudeMSLM: number;             // = positionWorldM.y
  aglM: number;                     // height above max(terrainHeight, WATER_LEVEL_M)
  verticalSpeedMps: number;         // = velocityWorldMps.y
  airspeedMps: number;              // TAS = |velocityAirWorldMps|
  mach: number;                     // = airspeedMps / atmosphere.speedOfSoundMps
  dynamicPressurePa: number;        // 0.5 * rho * airspeedMps^2
  alphaRad: number;                 // atan2(-vAirB.y, -vAirB.z), guarded at low speed
  betaRad: number;                  // asin(clamp(vAirB.x / V, -1, 1)), positive wind from starboard
  loadFactorG: number;              // specific force along body up (+Y) / G0_MPS2 (includes non-gravitational ground force)
  headingRad: number;               // display Euler [0, 2pi), derived from quaternion
  pitchRad: number;                 // display Euler (nose up +), derived from quaternion
  rollRad: number;                  // display Euler (right wing down +), derived from quaternion
  throttle01: number;               // actual spooled dry-equivalent throttle fraction 0..1
  afterburner01: number;            // actual smoothed afterburner fraction 0..1 (0 if fuel starved or below gate)
  fuelKg: number;
  specificEnergyJPerKg: number;     // G0*altitudeMSLM + 0.5*airspeedMps^2
  atmosphere: AtmosphereSample;     // local atmosphere at aircraft altitude
  wind: WindSample;                 // wind at aircraft position at current timeSimS
  actuators: ActuatorState;
  forcesBodyN: { aero: Vec3; thrust: Vec3 }; // last evaluated aerodynamic and thrust forces in body frame (N)
  momentsBodyNm: { aero: Vec3; thrust: Vec3; total: Vec3 }; // moments about CG in body frame (N·m)
  warnings: readonly LimitWarning[];
  activeAssist: ActiveAssistKind;
}

export interface ManualFlightSettings {
  attitudeAssist: boolean;          // default true
  autoCoordination: boolean;        // default true
  envelopeProtection: boolean;      // default true
  maxBankDeg: number;               // default 65
}
export const DEFAULT_MANUAL_FLIGHT_SETTINGS: ManualFlightSettings = {
  attitudeAssist: true, autoCoordination: true, envelopeProtection: true, maxBankDeg: 65
};

export interface ScenarioInit {
  positionWorldM: Vec3;
  headingRad: number;
  pitchRad: number;
  rollRad: number;
  airspeedMps: number;              // initial airspeed relative to air (wind added to ground velocity to match)
  throttle: number;
  gearDown: boolean;
}
export const DEFAULT_SCENARIO_INIT: ScenarioInit = {
  positionWorldM: { x: 0, y: 1200, z: 0 },
  headingRad: 0, pitchRad: 2 * Math.PI / 180, rollRad: 0,
  airspeedMps: 180, throttle: 0.7, gearDown: false
};

export interface SimEngineOptions {
  config?: DeepPartial<AircraftConfig>;
  windConfig?: Partial<WindConfig>;
  seed?: number;
  initial?: Partial<ScenarioInit>;
  paused?: boolean;
}

// ---------------------------------------------------------------------------
// Maneuver metadata, controllers and run state
// ---------------------------------------------------------------------------
export type ManeuverStatus = 'idle' | 'running' | 'paused' | 'completed' | 'aborted' | 'failed';
export type ManeuverPlausibility = 'imagery-supported' | 'analyst-expectation' | 'sim-plausible-only' | 'p2-tvc-what-if';

export interface ManeuverPhaseSpec {
  id: string;                      // unique within maneuver, stable
  labelZh: string;
  expectedDurationS: number;       // nominal phase guidance duration (>0), used in progress weighting
}
export interface ManeuverEntrySpec {
  startPositionWorldM: Vec3;       // initial CG world position (altitude MSL = startPositionWorldM.y)
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  mach: number;                    // initial airspeed = mach * speedOfSound(entry altitude)
  throttle: number;
  afterburner: number;
  airbrake: number;
  gearDown: boolean;
  initialGearPosition01: number;   // M6 = 1 (already down and locked at start); others 0
}
export interface ManeuverMeta {
  id: ManeuverId;
  nameZh: string;
  nameEn: string;
  evidenceGrade: EvidenceGrade;    // M6 = 'A' for supported behavior/hardware; others C or D per dossier
  hardwareEvidenceGrade?: EvidenceGrade; // M4 sets 'A' to explicitly show TVC hardware A vs behavior D
  plausibility: ManeuverPlausibility;
  badgeZh: string;                 // EXACT short badge string mandated by requirements FR-018
  summaryZh: string;
  expectedBehaviorZh: string;
  uncertaintyZh: string;
  sourceIds: string[];             // S-codes from SOURCE_CITATIONS
  entry: ManeuverEntrySpec;
  phases: readonly ManeuverPhaseSpec[];
  durationLimitS: number;          // hard episode cap > sum(expectedDurationS)
  assumptionsZh: readonly string[];
}

export interface ControllerContext {
  state: FlightState;              // read-only snapshot for this fixed step (controller must not mutate it)
  phase: ManeuverPhaseSpec;        // current phase descriptor (attract internal controller may pass internal segment spec)
  phaseIndex: number;
  phaseCount: number;
  phaseElapsedS: number;
  maneuverElapsedS: number;        // seconds since maneuver start (equals timeSimS for maneuver episodes)
  config: AircraftConfig;
  windConfig: WindConfig;
}
export interface ControllerDecision {
  control: ControlInput;           // ONLY physical channel from controller to aircraft
  nextPhaseId?: string;            // optional forward phase transition request (must be a later phase id)
  completed?: boolean;             // nominal completion signal
  failedReason?: string;           // controller-detected abort/failure reason code
}
export interface ManeuverController {
  readonly maneuverId: ManeuverId;
  reset(): void;                   // clears integrators/filters; MUST NOT touch SimEngine
  computeCommand(ctx: ControllerContext): ControllerDecision; // pure function of inputs/state returning ControlInput
}

export interface ManeuverMetrics {
  elapsedS: number;
  phaseElapsedS: number;
  maxNormalG: number;
  minNormalG: number;
  maxAbsAoaDeg: number;
  maxAbsBetaDeg: number;
  maxPitchDeg: number;
  minPitchDeg: number;
  minAltitudeM: number;
  maxAltitudeM: number;
  entryAirspeedMps: number;
  currentAirspeedMps: number;
  minAirspeedMps: number;
  maxAirspeedMps: number;
  entryMach: number;
  currentMach: number;
  maxAirbrakeDeg: number;          // max mean of the 4 sbr leaves (deg)
  meanAirbrakeDeg: number;         // running mean over current maneuver elapsed time
  specificEnergyJPerKg: number;
  deltaSpecificEnergyJPerKg: number; // current - entry specific energy
  currentTurnRadiusM: number;      // horizontal speed^2 / max(|headingRateRadS|, 1e-3), capped at 999999
}
export interface ManeuverRunState {
  maneuverId: ManeuverId | null;
  status: ManeuverStatus;
  phaseIndex: number;              // -1 when idle and never started; 0..phaseCount-1 during active run
  phaseCount: number;
  phaseId: string | null;
  phaseLabelZh: string | null;
  phaseElapsedS: number;
  progress01: number;              // monotonic non-decreasing during a run; exactly 1 when status === 'completed'
  abortReason: string | null;      // stable codes: 'user-abort', 'manual-takeover', 'mode-changed', 'timeout', 'envelope-limit', 'numerical-guard', 'controller-nonfinite', or custom
  recoveryActive: boolean;
  metrics: ManeuverMetrics;
}
export interface StartManeuverOptions { resetToEntry?: boolean } // default true; false starts controller from current flight state (no placement)
export interface AbortManeuverOptions { recover?: boolean }        // default recover = true

export interface SimEngine {
  readonly config: AircraftConfig; // frozen copy of effective config
  getState(): FlightState;         // deep-copy snapshot (callers may retain/mutate without affecting engine)
  step(dtS?: number): void;        // advances one fixed step (default FIXED_DT_S); no-op when paused or mode === 'inspect'
  setPaused(paused: boolean): void;
  setMode(mode: ExperienceMode): void; // entering inspect sets paused=true internally; manual takeover aborts active run continuously
  setManualInput(patch: Partial<ControlInput>): void;
  getManualInput(): ControlInput;
  setManualSettings(patch: Partial<ManualFlightSettings>): void;
  cancelRecovery(): void;          // immediate manual takeover from active recovery controller
  setWindConfig(patch: Partial<WindConfig>): void; // shallow merge with existing wind config
  getWindConfig(): WindConfig;
  startManeuver(id: ManeuverId, options?: StartManeuverOptions): void; // default: init entry, reset clock, paused=false, status=running
  resetManeuver(id: ManeuverId): void;  // init entry state of id, clock=0, status='idle', paused=true (ready preview on start line)
  abortManeuver(options?: AbortManeuverOptions): void; // status='aborted', mode='manual'; recover defaults true
  reset(init?: Partial<ScenarioInit>): void; // deterministic scenario reset: clock=0, fuel/actuators/metrics reset, status='idle', run.maneuverId=null
  getManeuverRun(): ManeuverRunState;   // deep-copy run state snapshot
}

// ---------------------------------------------------------------------------
// Provenance, source citations and maneuver catalog (pure shared data)
// ---------------------------------------------------------------------------
export interface SourceCitation {
  id: string;                      // 'S1' .. 'S15'
  publisher: string;
  author: string;
  title: string;                   // original title
  publishedDate: string;
  url: string;
  accessedDate: string;            // '2026-12-29'
  establishesZh: string;
}
export interface ProvenanceRecord {
  id: string;                      // stable key, e.g. part.canopy or maneuver.M6
  grade: EvidenceGrade;
  basis: ProvenanceBasis;
  sourceIds: string[];
  labelZh: string;                 // short display label
  detailZh: string;                // what is supported and how it is represented
  uncertaintyZh: string;           // explicit uncertainty / limitation text (never empty)
}

export const EVIDENCE_GRADE_COLORS: Readonly<Record<EvidenceGrade, string>> = {
  A: '#9ED18B', B: '#64D2C8', C: '#E09055', D: '#C7B8A7', SIM: '#FFB000'
};

export const EVIDENCE_GRADE_META: Readonly<Record<EvidenceGrade, { labelZh: string; borderStyle: 'solid' | 'double' | 'dashed' | 'dotted'; symbol: string }>> = {
  A:   { labelZh: 'A 公开影像可见',     borderStyle: 'solid',  symbol: '●' },
  B:   { labelZh: 'B 可信报道/测量估计', borderStyle: 'double', symbol: '◎' },
  C:   { labelZh: 'C 分析推断',         borderStyle: 'dashed', symbol: '◆' },
  D:   { labelZh: 'D 猜测/行为假设',     borderStyle: 'dotted', symbol: '□' },
  SIM: { labelZh: 'SIM 仿真假设/输出',   borderStyle: 'dashed', symbol: '▨' }
};
// UI pairing rule: A=solid+filled circle, B=double+ring, C=dashed+diamond, D=dotted+open square, SIM=dashed+hatch background + 'SIM' text.

export const SOURCE_CITATIONS: readonly SourceCitation[] = [
  { id: 'S1', publisher: 'The War Zone (TWZ)', author: 'Thomas Newdick', title: 'China Stuns With Heavy Stealth Tactical Jet\'s Sudden Appearance (Updated)', publishedDate: '2024-12-26', url: 'https://www.twz.com/air/china-stuns-with-heavy-stealth-tactical-jets-sudden-appearance', accessedDate: '2026-12-29', establishesZh: '首现；五片尾缘面/18 段说法；三进气道；YF-23 式尾槽；双轮主起；机头孔径；空速管；无官方评论；J-36 非官方称谓' },
  { id: 'S2', publisher: 'The War Zone (TWZ)', author: 'Tyler Rogoway', title: 'What China\'s Next Generation Stealth Jet Reveal Really Means', publishedDate: '2025-01-15', url: 'https://www.twz.com/air/what-chinas-next-generation-stealth-jet-reveal-really-means', accessedDate: '2026-12-29', establishesZh: '最详细的构型分析：平面形、进气道、尾槽、15 段、SLAR 式孔径；载重/航程/超巡均属分析猜测' },
  { id: 'S3', publisher: 'The War Zone (TWZ)', author: 'Tyler Rogoway', title: 'China\'s J-36 Tailless Stealth Fighter Seen Flying For Second Time', publishedDate: '2025-03-17', url: 'https://www.twz.com/air/chinas-j-36-heavy-stealth-fighter-seen-flying-for-second-time', accessedDate: '2026-12-29', establishesZh: '第二次飞行观察；侧视；背部 DSI 鼓包；三发加力；座舱盖与机背融合' },
  { id: 'S4', publisher: 'The War Zone (TWZ)', author: 'Thomas Newdick', title: 'China\'s J-36 Tailless Fighter Zips Over Road On Landing Giving Us Our Best Look Yet', publishedDate: '2025-04-07', url: 'https://www.twz.com/air/chinas-j-36-tailless-fighter-zips-over-road-on-landing-giving-us-our-best-look-yet', accessedDate: '2026-12-29', establishesZh: '低空进场视频：重型起落架双轮、开裂式舵面作稳定减速板（A 级最强机动证据）、碎片迷彩、浅色前缘、三喷口' },
  { id: 'S5', publisher: 'The War Zone (TWZ)', author: 'Joseph Trevithick', title: 'New Views Of China\'s Next Generation Fighters', publishedDate: '2025-04-23', url: 'https://www.twz.com/air/new-views-of-chinas-next-generation-fighters', accessedDate: '2026-12-29', establishesZh: '尾槽上方花瓣结构；HUD 反光可能性；提醒网上流传生成式 AI 增强照片' },
  { id: 'S6', publisher: 'The War Zone (TWZ)', author: 'Tyler Rogoway', title: 'China\'s J-36 Very Heavy Stealth Tactical Jet Photographed Head-On For First Time', publishedDate: '2025-05-31', url: 'https://www.twz.com/air/chinas-j-36-very-heavy-stealth-tactical-jet-photographed-head-on-for-first-time', accessedDate: '2026-12-29', establishesZh: '首批正面照：宽大泡泡座舱、背部 DSI 鼓包、金色 EO 窗、腹部进气道' },
  { id: 'S7', publisher: 'The War Zone (TWZ)', author: 'Joseph Trevithick', title: 'This Could Be Our Best View Yet Of China\'s J-36 Very Heavy Stealth Tactical Jet', publishedDate: '2025-06-06', url: 'https://www.twz.com/air/this-could-be-our-best-view-yet-of-chinas-j-36-very-heavy-stealth-tactical-jet', accessedDate: '2026-12-29', establishesZh: '地面照：两个绿色 HUD 反光、两个侧弹舱强证据，但照片有涂抹/克隆疑点' },
  { id: 'S8', publisher: 'The War Zone (TWZ)', author: 'Tyler Rogoway', title: 'China\'s Massive J-36 Stealth \'Fighter\' Gets Major Design Tweaks With Second Prototype', publishedDate: '2025-10-28', url: 'https://www.twz.com/air/chinas-massive-j-36-tailless-fighter-gets-major-design-tweaks-with-second-prototype', accessedDate: '2026-12-29', establishesZh: '第二架原型 P2：3 组 2D TVC 喷口、腹进气道改 DSI（下唇前掠）、主起落架改并排双轮小车、空速管变小' },
  { id: 'S9', publisher: 'The War Zone (TWZ)', author: 'Joseph Trevithick', title: 'China\'s New Tailless Stealth Fighters Both Appear At Secretive Test Base', publishedDate: '2025-11-04', url: 'https://www.twz.com/air/chinas-6th-generation-stealth-fighters-both-appear-at-secretive-test-base', accessedDate: '2026-12-29', establishesZh: 'Planet Labs 卫星图（2025-08-27）估计翼展约 65 ft、长约 62 ft；罗布泊附近试验基地；拍摄对象原型不明' },
  { id: 'S10', publisher: 'The War Zone (TWZ)', author: 'Tyler Rogoway', title: 'China\'s J-36 Tailless Stealth Jet\'s New Thrust Vectoring Nozzles Seen From Behind', publishedDate: '2025-11-24', url: 'https://www.twz.com/air/chinas-j-36-heavy-tactical-jets-new-thrust-vectoring-nozzles-seen-from-behind', accessedDate: '2026-12-29', establishesZh: '后视确认三组 2D TVC 外形；与 P1 尾槽对比；讨论 TVC 增稳与控制收益及重量/效率权衡' },
  { id: 'S11', publisher: 'The War Zone (TWZ)', author: 'Joseph Trevithick', title: 'China\'s Recent J-36 Heavy Stealth Tactical Jet Testing Offers New Insights Into Its Evolving Design', publishedDate: '2026-09-23', url: 'https://www.twz.com/air/chinas-recent-j-36-heavy-stealth-tactical-jet-testing-offers-new-insights-into-its-evolving-design', accessedDate: '2026-12-29', establishesZh: '至少 4 架、可能 5 架原型；浅色雷达罩与共形天线浅色区；36011 或共用；设计偏重直线性能/航程/载荷；2035 为评估非事实' },
  { id: 'S12', publisher: 'The War Zone (TWZ)', author: 'TWZ', title: 'J-36 (Topic Archive)', publishedDate: '持续更新', url: 'https://www.twz.com/category/j-36', accessedDate: '2026-12-29', establishesZh: 'TWZ 关于该系列报道的汇总入口' },
  { id: 'S13', publisher: 'Air & Space Forces Magazine', author: 'John Tirpak', title: 'Experts: New Chinese Combat Aircraft Likely a Medium-Range Bomber', publishedDate: '2025-01-02', url: 'https://www.airandspaceforces.com/new-chinese-combat-aircraft-medium-range-bomber/', accessedDate: '2026-12-29', establishesZh: 'JH-36 称谓；专家称比 70 ft J-20S 大约 30%（语义模糊，与卫星估计冲突）；每侧五片操纵面；角色为中型轰炸机等分析观点' },
  { id: 'S14', publisher: '腾讯新闻（国平视野自媒体）', author: '国平视野', title: '成飞新军机称“歼-36”，迄今最好的六代战机，能执行空战和对地攻击', publishedDate: '2025-01-01', url: 'https://news.qq.com/rain/a/20250101A04ULH00', accessedDate: '2026-12-29', establishesZh: '反面示例：作战半径 3000 km、变循环发动机等营销式未证实说法，不作为事实证据' },
  { id: 'S15', publisher: 'Wikidata', author: 'Wikidata contributors', title: 'Chengdu J-36 (Q131567332)', publishedDate: '未标注', url: 'https://www.wikidata.org/wiki/Q131567332', accessedDate: '2026-12-29', establishesZh: '仅跨语言链接与基础断言，无尺寸或性能实测数据' }
];

export const PART_PROVENANCE: Readonly<Record<AirframePartId, ProvenanceRecord>> = {
  'nose-radome': { id: 'part.nose-radome', grade: 'C', basis: 'analyst-inference', sourceIds: ['S1', 'S2', 'S11'], labelZh: '宽机头雷达罩', detailZh: '宽机头与边条融合外形为公开可见；雷达罩包线尺寸按大口径主阵列分析推断重建。', uncertaintyZh: '雷达型号、孔径精确尺寸与材料未知；2026-09 报道中的浅色雷达罩见于另一架机体，涂装色值为示意。' },
  'canopy': { id: 'part.canopy', grade: 'A', basis: 'observed-imagery', sourceIds: ['S3', 'S6', 'S7'], labelZh: '宽泡泡座舱盖与并列双座', detailZh: '宽大且与机背模线融合的泡泡座舱盖为 A 级可见；地面照两个绿色 HUD 反光支持并列双座（官方乘员数未确认）。', uncertaintyZh: '官方乘员数从未确认；风挡框架、开盖铰链机构与座椅型号未知，开盖后铰链转动为通用建模假设（SIM）。' },
  'dorsal-dsi': { id: 'part.dorsal-dsi', grade: 'A', basis: 'observed-imagery', sourceIds: ['S3', 'S6'], labelZh: '背部 DSI 进气道', detailZh: '背部中央单个 DSI 进气道及其明显鼓包与较前倾上唇在多次公开飞行/正面影像中描述。', uncertaintyZh: '具体鼓包曲线、唇口宽度与内部 S 形管道走向为程序化近似（SIM），中央发动机是否巡航关闭纯属推测未采用。' },
  'ventral-dsi-left': { id: 'part.ventral-dsi-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8'], labelZh: '左腹 DSI 进气道（P2）', detailZh: 'P2 腹侧进气道改为 DSI、下唇前掠（TWZ 2025-10-28 报道）；本 P2 模型左右腹进气道均为 DSI。', uncertaintyZh: '精确唇口角度、隔板间隙和进气道长度无公开测量（SIM 比例重建）。' },
  'ventral-dsi-right': { id: 'part.ventral-dsi-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8'], labelZh: '右腹 DSI 进气道（P2）', detailZh: 'P2 右侧腹部 DSI 进气道，与左侧对称布置并对应右侧发动机。', uncertaintyZh: '内部流道与边界层排放细节未知，内道深度仅作视觉遮挡近似（SIM）。' },
  'tvc-nozzle-left': { id: 'part.tvc-nozzle-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8', 'S10'], labelZh: '左 2D 推力矢量喷口（P2）', detailZh: 'P2 左外侧棱角分明的 2D 喷口外形为 A 级可见（含锯齿/调节片外观描述）。', uncertaintyZh: '俯仰矢量偏角 ±15°、偏航 ±10° 及调节片铰链数量为 SIM 占位；2D 喷口真实偏航能力与是否全矢量未证实。' },
  'tvc-nozzle-center': { id: 'part.tvc-nozzle-center', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8', 'S10'], labelZh: '中央 2D 推力矢量喷口（P2）', detailZh: '中央发动机对应的中间 2D 喷口位于尾部推进甲板中轴。', uncertaintyZh: '是否三喷口均具备相同矢量能力仅据外观推测；尾焰发光为视觉表现而非推力实测标定。' },
  'tvc-nozzle-right': { id: 'part.tvc-nozzle-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8', 'S10'], labelZh: '右 2D 推力矢量喷口（P2）', detailZh: 'P2 右外侧 2D TVC 喷口几何与左外侧对称。', uncertaintyZh: '偏航矢量偏角与内部作动机构属 SIM 简化模型。' },
  'split-ruddervon-left': { id: 'part.split-ruddervon-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S4', 'S2'], labelZh: '左翼外侧开裂式减速舵面', detailZh: '最外侧开裂面可上下分开；同时张开用作减速板有 2025-04-07 进场视频直接支持（A），差动用于偏航控制为公开报道解释。', uncertaintyZh: '30–50° 开度与最大 55° 开合范围为仿真假设（SIM）；具体铰链位置与面积非实测。' },
  'split-ruddervon-right': { id: 'part.split-ruddervon-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S4'], labelZh: '右翼外侧开裂式减速舵面', detailZh: '与左外侧对称的开裂式尾缘面，张开作减速板有影像支持。', uncertaintyZh: '偏航差动分配增益为控制律 SIM 假设。' },
  'elevon-left': { id: 'part.elevon-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S13'], labelZh: '左翼尾缘襟副翼组', detailZh: '每翼 5 个尾缘操纵面站位中靠内侧的 4 片连续面，之间留独立缝隙（计数口径存在 15/18 段差异，见来源说明）。', uncertaintyZh: '单段弦长、面积和偏转角度 ±25° 为 blockout/控制律 SIM 假设。' },
  'elevon-right': { id: 'part.elevon-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S13'], labelZh: '右翼尾缘襟副翼组', detailZh: '右翼内侧至中外侧 4 片尾缘操纵面，与左侧对称。', uncertaintyZh: '控制分配权重为 SIM 控制律假设。' },
  'main-gear-left': { id: 'part.main-gear-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8'], labelZh: '左主起落架（并排双轮小车）', detailZh: 'P2 主起落架为并排双轮小车构型（区别于 P1 串列双轮），带较小锯齿边舱门。', uncertaintyZh: '轮距、轮胎尺寸、支柱收放角度与舱门铰链时序为建模近似（SIM）。' },
  'main-gear-right': { id: 'part.main-gear-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8'], labelZh: '右主起落架（并排双轮小车）', detailZh: 'P2 右侧并排双轮主起落架。', uncertaintyZh: '轮舱深度与收放轨迹为几何近似（SIM）。' },
  'nose-gear': { id: 'part.nose-gear', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S4'], labelZh: '前起落架（双轮）', detailZh: '前三点布局、前起双轮为公开影像可见。', uncertaintyZh: '转向机构、支柱长度与舱门开启角度为 SIM 建模假设。' },
  'eo-aperture-left': { id: 'part.eo-aperture-left', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S6'], labelZh: '左侧光电（EO）窗口', detailZh: '机头侧面大型光电窗口存在为 A 级报道描述，正面照描述有金色反光。', uncertaintyZh: '窗口曲率、内部光学器件型号与探测能力未知；金色色调为材质示意。' },
  'eo-aperture-right': { id: 'part.eo-aperture-right', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S6'], labelZh: '右侧光电（EO）窗口', detailZh: '机头右侧对称大型 EO 窗口。', uncertaintyZh: '是否具备全部光电瞄准/IRST 功能未证实，不添加未见的正前方 EOTS 球。' },
  'rf-aperture-left': { id: 'part.rf-aperture-left', grade: 'C', basis: 'analyst-inference', sourceIds: ['S1', 'S2'], labelZh: '左侧射频（RF）孔径区', detailZh: '公开分析将其解释为机头侧部另一处大型射频/侧视阵列（SLAR 式）孔径（基于 A 级外观的分析判断）。', uncertaintyZh: '确切频段、阵列体制与能力未知；外观边界位置为近似重建。' },
  'rf-aperture-right': { id: 'part.rf-aperture-right', grade: 'C', basis: 'analyst-inference', sourceIds: ['S1', 'S2'], labelZh: '右侧射频（RF）孔径区', detailZh: '右侧对应的 RF/共形阵列孔径外形区。', uncertaintyZh: '材料与频率参数未知，表面颜色为程序化近似。' },
  'air-data-probe': { id: 'part.air-data-probe', grade: 'A', basis: 'observed-imagery', sourceIds: ['S8'], labelZh: '小型飞行试验空速管（P2）', detailZh: 'P2 公开照显示比首架原型更不显眼的空速管（S8 指出也可能受图像压缩影响）。', uncertaintyZh: '长度、安装位置精确坐标与是否带攻角传感器叶片为简化模型（SIM）；S8 对图像伪影留有保留。' },
  'center-bay': { id: 'part.center-bay', grade: 'A', basis: 'observed-imagery', sourceIds: ['S1', 'S2'], labelZh: '机腹中央弹舱区（闭合外形）', detailZh: '机腹深大中央舱段轮廓被多篇报道描述；本模型只建闭合锯齿舱门缝线与低对比面板。', uncertaintyZh: '内部深度、挂架、可挂武器完全未知；弹舱尺寸与开启机构为推断。' },
  'side-bay-left': { id: 'part.side-bay-left', grade: 'C', basis: 'analyst-inference', sourceIds: ['S7', 'S2'], labelZh: '左侧弹舱舱门轮廓（保留）', detailZh: '2025-06-06 地面照提供两个侧舱的较强证据，但同一张照片被 TWZ 指出局部有涂抹/克隆疑点；2025-01 曾无清晰证据。', uncertaintyZh: '所有原型是否均有侧弹舱未确认；这里仅以低对比闭合轮廓示意并明确标注证据有保留。' },
  'side-bay-right': { id: 'part.side-bay-right', grade: 'C', basis: 'analyst-inference', sourceIds: ['S7', 'S2'], labelZh: '右侧弹舱舱门轮廓（保留）', detailZh: '与左侧对应的侧舱外缘示意，保留来源中的涂抹疑点声明。', uncertaintyZh: '尺寸、舱门开口方向细节及跨原型一致性均未证实。' },
  'conformal-panel-dorsal': { id: 'part.conformal-panel-dorsal', grade: 'C', basis: 'analyst-inference', sourceIds: ['S11', 'S4'], labelZh: '背部浅色共形面板/天线区示意', detailZh: '浅色前缘、背部进气道周围或背部共形浅色区的描述见于公开报道；本模型以低对比分区色块表达。', uncertaintyZh: '是否为共形天线/BLOS 孔径属分析推断（C）；具体色号、RAM 涂层与 RCS 均无公开数据。' }
};

export const MANEUVER_CATALOG: readonly ManeuverMeta[] = [
  {
    id: 'M1', nameZh: '高空超音速巡航 / 持续冲刺', nameEn: 'High-Altitude Supersonic Dash',
    evidenceGrade: 'C', plausibility: 'analyst-expectation', badgeZh: '分析预期 C · 未证实',
    summaryZh: '在分析者预期的高空高速直线巡航场景下，由闭环油门/配平控制维持高速平飞。',
    expectedBehaviorZh: '不使用加力维持标称 Mach 1.4、法向过载约 1；若当前假设推力不足，空速按真实阻力平衡衰减。',
    uncertaintyZh: 'J-36 未公开证实具备超巡能力；高度、Mach 与推力/油耗参数均为分析预期下的仿真设定。',
    sourceIds: ['S2', 'S11'],
    entry: { startPositionWorldM: { x: 0, y: 13000, z: 0 }, headingDeg: 0, pitchDeg: 0, rollDeg: 0, mach: 1.4, throttle: 0.95, afterburner: 0, airbrake: 0, gearDown: false, initialGearPosition01: 0 },
    phases: [
      { id: 'entry-trim', labelZh: '进入与配平', expectedDurationS: 15 },
      { id: 'supersonic-hold', labelZh: '无加力高速保持', expectedDurationS: 60 },
      { id: 'dash-cooldown', labelZh: '数据整理段', expectedDurationS: 20 }
    ],
    durationLimitS: 140,
    assumptionsZh: ['13 km / M1.4 来自底稿 §6 M1 仿真示例，非实测包线', '军推 3×98 kN、推力衰减指数 0.55 为 SIM 参数', '参考面积 219 m² 与巡航波阻 cd0=0.0205 为 blockout/气动 SIM 假设']
  },
  {
    id: 'M2', nameZh: '能量管理跃升爬升', nameEn: 'Energy Zoom Climb',
    evidenceGrade: 'D', plausibility: 'sim-plausible-only', badgeZh: '仿真推演 D · 非实测',
    summaryZh: '通用能量机动：用速度换取高度，观察动能—势能转换与爬升顶点的能量管理。',
    expectedBehaviorZh: '从约 8 km / M1.1 拉杆建立 2–3 g 抬头至标称 42° 俯仰角，随后在速度降低时收杆控制爬升并恢复平飞。',
    uncertaintyZh: '无公开跃升影像；示例高度、速度、俯仰目标及加力使用均为通用飞行力学假设（D/SIM）。',
    sourceIds: ['S2'],
    entry: { startPositionWorldM: { x: 0, y: 8000, z: 0 }, headingDeg: 0, pitchDeg: 5, rollDeg: 0, mach: 1.1, throttle: 1.0, afterburner: 1, airbrake: 0, gearDown: false, initialGearPosition01: 0 },
    phases: [
      { id: 'entry-trim', labelZh: '能量进入段', expectedDurationS: 10 },
      { id: 'pull-up', labelZh: '过载拉杆抬头', expectedDurationS: 18 },
      { id: 'zoom-climb', labelZh: '大仰角动能换高度', expectedDurationS: 25 },
      { id: 'recovery', labelZh: '顶点收杆与改平', expectedDurationS: 25 }
    ],
    durationLimitS: 130,
    assumptionsZh: ['8 km / M1.1 进入与 40–50° 抬头角取自底稿 §6 M2 通用示例', '控制器允许使用假设加力推力', '无公开升限数据，高度曲线仅为本次仿真计算值']
  },
  {
    id: 'M3', nameZh: '持续大过载盘旋物理研究', nameEn: 'Sustained Turn Physics Study',
    evidenceGrade: 'D', plausibility: 'sim-plausible-only', badgeZh: '物理研究 D · 非优势项',
    summaryZh: '以物理模型检验大三角无尾高翼载构型在持续盘旋中的诱导阻力与能量代价，不作机动优势宣传。',
    expectedBehaviorZh: '控制器尝试约 5 g 盘旋并受 6.5 g SIM 结构限幅约束；预期速度快速衰减、盘旋半径增大，如实显示峰值与可持续过载的差异。',
    uncertaintyZh: '无任何公开盘旋/过载影像；S11 分析认为该构型偏重直线性能、航程和载荷而非敏捷性；6.5 g 与 CLmax 均为 SIM 占位。',
    sourceIds: ['S11', 'S2'],
    entry: { startPositionWorldM: { x: 0, y: 6000, z: 0 }, headingDeg: 0, pitchDeg: 2, rollDeg: 0, mach: 0.88, throttle: 1.0, afterburner: 1, airbrake: 0, gearDown: false, initialGearPosition01: 0 },
    phases: [
      { id: 'entry-bank', labelZh: '进入盘旋坡度', expectedDurationS: 12 },
      { id: 'sustained-pull', labelZh: '持续盘旋拉载保持', expectedDurationS: 45 },
      { id: 'unwind', labelZh: '卸载改出', expectedDurationS: 20 }
    ],
    durationLimitS: 130,
    assumptionsZh: ['CLmax 1.15、诱导阻力因子 0.25 与 6.5 g 结构限制均为 SIM', '加力开启以隔离推力余量因素，仍可能无法维持高 G']
  },
  {
    id: 'M4', nameZh: '高迎角急转 / P2 TVC what-if', nameEn: 'High-AoA TVC What-If',
    evidenceGrade: 'D', hardwareEvidenceGrade: 'A', plausibility: 'p2-tvc-what-if', badgeZh: 'WHAT-IF · P2 TVC 假设',
    summaryZh: 'What-if 推演：只凭 P2 的 2D 矢量喷口硬件外形，在假设控制律下探索大迎角抬头与改出。',
    expectedBehaviorZh: '在非线性失速后气动下通过升降舵与 TVC 俯仰通道把迎角拉向标称 26–30° 区间并保持短时可控后改出，迎角超过常规限制。',
    uncertaintyZh: 'WHAT-IF 非 J-36 已验证性能：公开影像只证明 P2 喷口外观（A），没有任何过失速/大迎角飞行证据（行为 D）；偏航 TVC ±10° 为简化假设。',
    sourceIds: ['S8', 'S10'],
    entry: { startPositionWorldM: { x: 0, y: 5000, z: 0 }, headingDeg: 0, pitchDeg: 4, rollDeg: 0, mach: 0.65, throttle: 0.85, afterburner: 0, airbrake: 0, gearDown: false, initialGearPosition01: 0 },
    phases: [
      { id: 'entry-trim', labelZh: '低速进入', expectedDurationS: 10 },
      { id: 'pitch-break', labelZh: '大迎角抬头建立', expectedDurationS: 22 },
      { id: 'high-aoa-hold', labelZh: 'what-if 高迎角保持', expectedDurationS: 18 },
      { id: 'tvc-recovery', labelZh: 'TVC 辅助低头改出', expectedDurationS: 25 }
    ],
    durationLimitS: 135,
    assumptionsZh: ['TVC 俯仰 ±15°、偏航 ±10° 为底稿 §4.3 SIM 占位', '非线性失速后升力/阻力曲线为 SIM 模型', 'P2 喷口是否三台全矢量与内部作动方式未证实']
  },
  {
    id: 'M5', nameZh: '滚转反转 / S 形机动', nameEn: 'Roll Reversal',
    evidenceGrade: 'D', plausibility: 'sim-plausible-only', badgeZh: '仿真推演 D · 非实测',
    summaryZh: '利用升降副翼差动与外侧开裂面配合，在横滚—偏航耦合下执行左右大坡度反转。',
    expectedBehaviorZh: '先向右滚向约 60° 坡度目标，随后反滚至约 -60° 并改平，控制器抑制过大侧滑与荷兰滚振荡。',
    uncertaintyZh: '无公开滚转机动影像；滚转角目标、分配增益与阻尼响应均为控制律 SIM 假设（行为 D）。',
    sourceIds: ['S1', 'S2'],
    entry: { startPositionWorldM: { x: 0, y: 6500, z: 0 }, headingDeg: 0, pitchDeg: 2, rollDeg: 0, mach: 0.9, throttle: 0.85, afterburner: 0, airbrake: 0, gearDown: false, initialGearPosition01: 0 },
    phases: [
      { id: 'roll-right', labelZh: '右滚建立', expectedDurationS: 14 },
      { id: 'reversal-left', labelZh: '左向反滚', expectedDurationS: 16 },
      { id: 'recover-level', labelZh: '回中改平', expectedDurationS: 18 }
    ],
    durationLimitS: 95,
    assumptionsZh: ['6.5 km / M0.9 与 60° 目标坡度为底稿 §6 M5 仿真示例', '控制分配增益为 SIM 控制律假设，非真实飞控软件']
  },
  {
    id: 'M6', nameZh: '开裂式舵面减速进场', nameEn: 'Split-Ruddervon Airbrake Approach',
    evidenceGrade: 'A', plausibility: 'imagery-supported', badgeZh: '影像支持 A · 参数为仿真',
    summaryZh: '证据最强场景：公开放起落架与外侧开裂式舵面作减速板的进场形态（S4），用动力学呈现阻力减速与低速姿态配平。',
    expectedBehaviorZh: '起落架保持放下锁定（gearPosition=1），稳定减速段外侧开裂面开至标称 30–50° 区间，迎角约 8–12°，沿浅下滑线飞向干盐湖靶场瞄准点。',
    uncertaintyZh: 'A 级证据支持的是「开裂式舵面作减速板并放起落架进场」这一可见行为；30–50° 开度、8–12° AoA、Mach 0.27 和下滑轨迹参数均为 SIM 仿真设定，非实测轨迹。',
    sourceIds: ['S4', 'S1'],
    entry: { startPositionWorldM: { x: 0, y: 740, z: 6500 }, headingDeg: 0, pitchDeg: 3, rollDeg: 0, mach: 0.27, throttle: 0.55, afterburner: 0, airbrake: 0, gearDown: true, initialGearPosition01: 1 },
    phases: [
      { id: 'approach-setup', labelZh: '起落架确认与进场建立', expectedDurationS: 20 },
      { id: 'stabilized-decel', labelZh: '开裂舵面稳定减速段', expectedDurationS: 45 },
      { id: 'aimpoint-hold', labelZh: '瞄准点浅下滑保持', expectedDurationS: 35 }
    ],
    durationLimitS: 160,
    assumptionsZh: ['740 m MSL 起点位于标高 40 m 的程序化干盐湖上空约 700 m，地形非真实罗布泊坐标', '初始 Mach 0.27（约 91 m/s）使默认升力曲线自然对应约 8.3° AoA', '减速板附加阻力 cdAirbrakeMax=0.095 为 SIM 参数']
  }
];

// ---------------------------------------------------------------------------
// Airframe handles (model lane t5)
// ---------------------------------------------------------------------------
export interface CreateAircraftOptions {
  config?: DeepPartial<AircraftConfig>; // merged over DEFAULT_AIRCRAFT_CONFIG; non-P2 variant throws
  quality?: QualityTier;
  seed?: number;
}
export interface AircraftVisualState {
  surfacesDeg: Record<SurfaceId, number>;
  gearPosition01: number;      // 0..1
  canopyOpen01: number;        // 0..1 (visual hinge only; 0 in flight)
  tvcPitchDeg: number;         // degrees
  tvcYawDeg: number;           // degrees
  throttle01: number;          // 0..1 visual plume drive
  afterburner01: number;       // 0..1 visual AB plume drive
  speedMps: number;            // air-relative speed (visual context only)
  ambientPressurePa: number;   // local pressure (plume expansion visual context)
  lightsOn: boolean;
}
export const DEFAULT_AIRCRAFT_VISUAL: AircraftVisualState = {
  surfacesDeg: {
    'elv-l-1': 0, 'elv-l-2': 0, 'elv-l-3': 0, 'elv-l-4': 0,
    'elv-r-1': 0, 'elv-r-2': 0, 'elv-r-3': 0, 'elv-r-4': 0,
    'sbr-l-up': 0, 'sbr-l-lo': 0, 'sbr-r-up': 0, 'sbr-r-lo': 0,
    'ctr-1': 0, 'ctr-2': 0, 'ctr-3': 0, 'ctr-4': 0, 'ctr-5': 0
  },
  gearPosition01: 1, canopyOpen01: 0, tvcPitchDeg: 0, tvcYawDeg: 0,
  throttle01: 0.5, afterburner01: 0, speedMps: 0, ambientPressurePa: 101325, lightsOn: true
};

export interface AircraftRenderStats {
  quality: QualityTier;
  triangles: number;           // visible geometry triangles (instances multiplied), non-shadow-pass count
  visibleMeshCount: number;
  drawCallEstimate: number;    // visible meshes summed with material groups
  materialCount: number;       // distinct live material objects
  textureCount: number;        // distinct live texture objects
  boundsLocalM: { min: Vec3; max: Vec3 }; // local bounding box relative to root (CG origin)
}

export interface AircraftHandles {
  readonly root: THREE.Group;  // named 'J36_P2_Airframe'; local origin = CG; body +X right, +Y up, -Z nose
  readonly variant: AircraftVariant; // 'P2'
  readonly config: AircraftConfig;
  readonly quality: QualityTier;
  readonly anchors: Record<AircraftAnchorId, THREE.Object3D>;       // all 15 camera/telemetry anchors
  readonly partAnchors: Record<AirframePartId, THREE.Object3D>;     // all 24 hotspot anchors (on part surface exterior)
  readonly parts: Record<AirframePartId, THREE.Object3D>;           // all 24 semantic part groups
  readonly surfaces: Record<SurfaceId, THREE.Object3D>;             // all 17 control-surface pivot objects
  readonly nozzles: readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D]; // [left(-X), center(0), right(+X)]
  applyVisualState(state: AircraftVisualState): void; // synchronous pivot/geometry update; clamps to surface limits
  getVisualState(): AircraftVisualState;              // last applied visual state copy
  setSurfaceDeflection(id: SurfaceId, deflectionDeg: number): void; // updates one surface + internal visual state
  setGearPosition(position01: number): void;
  setCanopyOpen(open01: number): void;
  setFinishVariant(variant: FinishVariant): void;      // material color/accent mask only, no geometry rebuild
  setEvidenceOverlay(mode: EvidenceOverlayMode): void; // grade tints or exact original materials restore
  setWireframe(enabled: boolean): void;
  setQuality(tier: QualityTier): void;                 // rebuilds LOD geometry cleanly, preserving handle keys
  getAnchorWorldPosition(id: AircraftAnchorId, target: THREE.Vector3): THREE.Vector3;
  getPartWorldPosition(id: AirframePartId, target: THREE.Vector3): THREE.Vector3;
  getStats(): AircraftRenderStats;
  dispose(): void;                                     // idempotent; detaches root and disposes tracked GPU objects
}

// ---------------------------------------------------------------------------
// Environment handle (environment lane t6)
// ---------------------------------------------------------------------------
export interface EnvironmentFlags {
  airflow: boolean;         // relative airflow tracers visible
  clouds: boolean;          // cloud layers visible
  cloudShadows: boolean;    // requested cloud shadows (auto-disabled internally at low tier)
}
export const DEFAULT_ENVIRONMENT_FLAGS: EnvironmentFlags = {
  airflow: true, clouds: true, cloudShadows: true
};

export interface CreateEnvironmentOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer; // mock/stub tolerated: PMREM/real-GL operations wrapped in try/catch for Node tests
  seed?: number;
  quality?: QualityTier;
  windConfig?: Partial<WindConfig>;
}
export interface EnvironmentUpdateInput {
  camera: THREE.Camera;                 // render-space camera (position = world - renderOrigin)
  cameraPositionWorldM: Vec3;           // camera position in un-rebased sim world coordinates (m)
  renderOriginWorldM: Vec3;             // current render origin (y always 0)
  aircraftPositionWorldM: Vec3;         // aircraft CG in un-rebased world coordinates
  aircraftVelocityAirMps: Vec3;         // FlightState.velocityAirWorldMps (vGround - total wind)
  aircraftMach: number;
  alphaRad: number;
  betaRad: number;
  atmosphere: AtmosphereSample;         // sampled at aircraft altitude (sky/haze interpolation also uses camera altitude)
  wind: WindSample;                     // total local wind at aircraft (gust subset included)
  timeSimS: number;                     // continuous interpolated simulation time (pauses and resets with sim; handle backward jump cleanly)
  renderDeltaS: number;                 // clamped real render delta seconds (non-physical fades only)
  quality: QualityTier;                 // idempotent quality check: rebuild tier-dependent buffers only on change
  sunElevationDeg: number;              // -4..75 (clamped)
  flags: EnvironmentFlags;
}
export interface EnvironmentRenderStats {
  quality: QualityTier;
  drawCallEstimate: number;
  triangles: number;                    // non-shadow-pass geometry triangles incl. instances
  cloudLayers: number;                  // active altitude layers present (2 or 3 depending on tier)
  cloudBillboards: number;              // active cloud instance count
  airflowStreaks: number;               // active airflow streak count (matches tier budget when airflow on, else 0)
  meanRelativeFlowWorldMps: Vec3;       // mean tracer velocity relative aircraft in world axes
  inCloudFactor: number;                // 0..1 at camera world position after last update
  skyZenithHex: string;                 // current sky zenith hex color (for tests/HUD tint)
  skyHorizonHex: string;                // current sky horizon hex color
  starVisibility: number;               // 0..1 current star opacity
  terrainIsProceduralLabel: string;     // '程序化地形 · 非真实地理'
}
export interface EnvironmentHandle {
  readonly root: THREE.Group;           // added to scene by createEnvironment; removed on dispose
  readonly quality: QualityTier;
  update(input: EnvironmentUpdateInput): void;
  setQuality(tier: QualityTier): void;
  sampleGroundHeightM(worldXM: number, worldZM: number): number; // MUST equal sampleTerrainHeightM(x, z, seed)
  getInCloudFactor(): number;
  getStats(): EnvironmentRenderStats;
  dispose(): void;                      // idempotent; removes root, disposes GPU objects, restores scene fog/env/background
}

// ---------------------------------------------------------------------------
// App state, actions, ports and test hooks
// ---------------------------------------------------------------------------
export type BootPhase = 'boot' | 'building-airframe' | 'building-world' | 'compiling-shaders' | 'warming-up' | 'ready' | 'error';
export interface LoadingState {
  phase: BootPhase;
  progress01: number;                   // monotonic 0..1 while loading, exactly 1 on ready
  labelZh: string;
  detailZh: string | null;
}
export type AppErrorCode =
  | 'webgl-unavailable' | 'context-lost' | 'airframe-build-failed' | 'environment-build-failed'
  | 'shader-compile-failed' | 'sim-nonfinite' | 'unknown';
export interface AppErrorInfo {
  code: AppErrorCode;
  titleZh: string;
  messageZh: string;
  recoverable: boolean;
  canRetryQuality: boolean;             // true only when current quality !== 'low'
  canResetFlight: boolean;
  diagnosticDetail?: string;            // short technical message / stack excerpt
}
export type MotionPreference = 'system' | 'reduce' | 'full';
export type SheetId = 'none' | 'sources' | 'help' | 'settings';
export type MobileDetent = 0 | 1 | 2; // collapsed, half, expanded

export interface InspectionState {
  selectedPartId: AirframePartId | null;
  hotspotsVisible: boolean;
  gearOverride01: number | null;        // null = follow flight/sim gear
  canopyOpen01: number;                 // visual only
  surfaceOverridesDeg: Partial<Record<SurfaceId, number>>;
  tvcPitchOverrideDeg: number | null;
  tvcYawOverrideDeg: number | null;
}

export interface AppState {
  boot: LoadingState;
  error: AppErrorInfo | null;
  runtimeAvailable: boolean;            // false in t7 stub shell -> HUD '--' + SHELL PREVIEW; true in integrated app
  mode: ExperienceMode;
  paused: boolean;
  timeScale: TimeScale;
  selectedManeuverId: ManeuverId;
  lastManeuver: {
    id: ManeuverId | null;
    status: ManeuverStatus;
    phaseId: string | null;
    progress01: number;
  };
  quality: QualityTier;
  adaptiveQuality: boolean;
  cameraMode: CameraMode;
  envFlags: EnvironmentFlags;
  wind: WindConfig;
  sunElevationDeg: number;
  motionPreference: MotionPreference;
  systemReducedMotion: boolean;         // OS prefers-reduced-motion media query match
  reducedMotionEffective: boolean;      // derived by reducer: motionPreference==='reduce' || (motionPreference==='system' && systemReducedMotion)
  hudVisible: boolean;
  stripThirdChannel: 'mach' | 'altitude';   // selectable third strip channel (FR-034); not persisted
  evidenceLens: EvidenceOverlayMode;
  finishVariant: FinishVariant;
  wireframe: boolean;
  inspection: InspectionState;
  activeSheet: SheetId;
  mobileDetent: MobileDetent;
  manualSettings: ManualFlightSettings;
}

export type AppAction =
  | { type: 'BOOT_PROGRESS'; loading: LoadingState }
  | { type: 'BOOT_READY' }
  | { type: 'RUNTIME_AVAILABILITY'; available: boolean }
  | { type: 'APP_ERROR'; error: AppErrorInfo }
  | { type: 'CLEAR_ERROR' }
  | { type: 'SET_MODE'; mode: ExperienceMode }
  | { type: 'SET_PAUSED'; paused: boolean }
  | { type: 'SET_TIME_SCALE'; timeScale: TimeScale }
  | { type: 'SELECT_MANEUVER'; id: ManeuverId }
  | { type: 'MANEUVER_START' }
  | { type: 'MANEUVER_ABORT'; recover: boolean }
  | { type: 'MANEUVER_RESET' }
  | { type: 'MANEUVER_RUN_UPDATED'; id: ManeuverId | null; status: ManeuverStatus; phaseId: string | null; progress01: number; paused?: boolean }
  | { type: 'SET_QUALITY'; quality: QualityTier } // manual quality selection sets adaptiveQuality=false
  | { type: 'SET_ADAPTIVE_QUALITY'; enabled: boolean }
  | { type: 'SET_CAMERA_MODE'; cameraMode: CameraMode }
  | { type: 'SET_ENV_FLAGS'; patch: Partial<EnvironmentFlags> }
  | { type: 'SET_WIND'; patch: Partial<WindConfig> }
  | { type: 'SET_SUN_ELEVATION'; deg: number }
  | { type: 'SET_MOTION_PREFERENCE'; preference: MotionPreference }
  | { type: 'SYSTEM_REDUCED_MOTION'; matches: boolean }
  | { type: 'SET_HUD_VISIBLE'; visible: boolean }
  | { type: 'SET_STRIP_THIRD_CHANNEL'; channel: 'mach' | 'altitude' }
  | { type: 'SET_EVIDENCE_LENS'; mode: EvidenceOverlayMode }
  | { type: 'SET_FINISH_VARIANT'; variant: FinishVariant }
  | { type: 'SET_WIREFRAME'; enabled: boolean }
  | { type: 'INSPECT_SELECT_PART'; partId: AirframePartId | null }
  | { type: 'INSPECT_SET_HOTSPOTS'; visible: boolean }
  | { type: 'INSPECT_SET_GEAR'; position01: number | null }
  | { type: 'INSPECT_SET_CANOPY'; open01: number }
  | { type: 'INSPECT_SET_SURFACE'; id: SurfaceId; deg: number | null }
  | { type: 'INSPECT_SET_TVC'; pitchDeg?: number | null; yawDeg?: number | null }
  | { type: 'INSPECT_RESET_RIG' }
  | { type: 'SET_ACTIVE_SHEET'; sheet: SheetId }
  | { type: 'SET_MOBILE_DETENT'; detent: MobileDetent }
  | { type: 'SET_MANUAL_ASSIST'; patch: Partial<ManualFlightSettings> };

export interface AppStore {
  getState(): AppState;
  subscribe(listener: (state: AppState) => void): () => void;
  dispatch(action: AppAction): void; // pure store dispatch (no port side effects)
}

export interface FlightRuntimePort {
  readonly available: boolean;
  getSimState(): FlightState | null;
  getManeuverRun(): ManeuverRunState | null;
  setMode(mode: ExperienceMode): void;
  setPaused(paused: boolean): void;
  setTimeScale(scale: TimeScale): void;
  setManualInput(patch: Partial<ControlInput>): void;
  setManualSettings(patch: Partial<ManualFlightSettings>): void;
  setWindConfig(patch: Partial<WindConfig>): void;
  startManeuver(id: ManeuverId): void;
  resetManeuver(id: ManeuverId): void;
  abortManeuver(recover: boolean): void;
  resetFlight(): void;
  cancelRecovery(): void;
}

export interface ScenePort {
  readonly available: boolean;
  setCameraMode(mode: CameraMode): void;
  resetCamera(): void;
  skipIntro(): void;
  nudgeCamera(deltaAzimuthDeg: number, deltaElevationDeg: number, zoomScale: number): void;
  setEnvironmentFlags(patch: Partial<EnvironmentFlags>): void;
  setSunElevation(deg: number): void;
  setQuality(tier: QualityTier): void;
  setEvidenceLens(mode: EvidenceOverlayMode): void;
  setFinishVariant(variant: FinishVariant): void;
  setWireframe(enabled: boolean): void;
  applyInspectionVisual(visual: AircraftVisualState | null): void; // null clears override and follows live flight
  focusPart(partId: AirframePartId | null): void;
  pickPartAtClientPoint(clientX: number, clientY: number): AirframePartId | null;
}

export interface AppController {
  readonly store: AppStore;
  dispatch(action: AppAction): void; // store update + mapped port side effects per contracts 6.F table
}

// Loop contracts (src/app/loop.ts, implemented by t7 against SimEngine interface only)
export interface LoopFrameInfo {
  prev: FlightState;
  curr: FlightState;
  alpha: number;              // interpolation factor in [0, 1)
  realDeltaS: number;         // clamped real delta seconds for this frame
  simStepsThisFrame: number;
  droppedSimTimeS: number;    // cumulative discarded sim seconds from max-substep clamp
}
export interface FlightLoop {
  start(): void;              // schedules rAF via injected requestFrame; idempotent
  stop(): void;               // cancels scheduled frame; idempotent
  tickOnce(nowMs?: number): void; // deterministic manual pump or rAF callback; nowMs defaults to clock()
  setAutoLoop(enabled: boolean): void; // false -> no engine.step, still emits onFrame for camera/render updates
  isAutoLoop(): boolean;
  notifyStateDiscontinuity(): void;     // snaps prev=curr=engine.getState() and clears accumulator
}
export interface FlightLoopOptions {
  engine: SimEngine;
  onFrame(info: LoopFrameInfo): void;
  clock?: () => number;       // milliseconds, default performance.now
  requestFrame?: (cb: (nowMs: number) => void) => number;
  cancelFrame?: (handle: number) => void;
  maxSubsteps?: number;       // default MAX_SUBSTEPS_PER_FRAME (8)
  maxFrameDeltaS?: number;    // default MAX_FRAME_DELTA_S (0.1)
  getPaused?: () => boolean;  // external pause gate (document.hidden); default uses engine.getState().paused
  getTimeScale?: () => number; // current timeScale multiplier (default returns 1)
}

// High-level experience orchestrator (src/app/orchestrator.ts, t8)
export interface FlightExperience {
  readonly store: AppStore;
  readonly controller: AppController;
  start(): Promise<void>;     // idempotent staged boot; resolves at ready or after fatal error UI shown
  dispose(): void;            // idempotent full teardown in architecture 10.3 order
  getTestApi(): J36TestApi | null;
}
export interface MountExperienceOptions {
  container: HTMLElement;
  store?: AppStore;           // default creates store with initial preferences
  clock?: () => number;       // optional injected clock for deterministic tests
  initialQuality?: QualityTier;
}

export interface RenderPerfStats {
  quality: QualityTier;
  pixelRatio: number;
  fpsRolling: number;         // rolling 1 s mean FPS (0 before enough samples)
  frameTimeMsP50: number;
  frameTimeMsP95: number;
  drawCalls: number;          // renderer.info.render.calls after main render (incl. shadow pass)
  triangles: number;          // renderer.info.render.triangles
  geometries: number;         // renderer.info.memory.geometries
  textures: number;           // renderer.info.memory.textures
  renderOriginWorldM: Vec3;
  droppedSimTimeS: number;
  webglRenderer: string;
  inCloudFactor: number;
  visibleStageRectPx: { x: number; y: number; width: number; height: number };
}
export interface ScreenProjection {
  x: number;                  // CSS pixel x relative to viewport left edge
  y: number;                  // CSS pixel y relative to viewport top edge
  inFrustum: boolean;         // inside camera frustum and in front of near plane
  occluded: boolean;          // occluded by another aircraft part (raycast) or terrain
}
export interface J36TestApi {
  ready(): Promise<void>;
  getAppState(): AppState;
  getFlightState(): FlightState | null;
  getManeuverRun(): ManeuverRunState | null;
  dispatch(action: AppAction): void;
  setAutoLoop(enabled: boolean): void;
  stepSimulation(steps: number): FlightState | null; // advances exact fixed steps synchronously and renders one frame
  getRenderStats(): RenderPerfStats;
  getAirframeStats(): AircraftRenderStats | null;
  projectAnchor(id: AircraftAnchorId): ScreenProjection | null;
  projectPart(id: AirframePartId): ScreenProjection | null;
  injectFrameDurations(durationsS: readonly number[]): void; // feeds adaptive quality controller deterministically
  triggerErrorForTest(): void; // only attached when test hooks enabled
  resetStorage(): void;
}

export const TEST_IDS = {
  root: 'app-root',
  stage: 'viewport-stage',
  canvas: 'viewport-canvas',
  loadingOverlay: 'loading-overlay',
  loadingProgress: 'loading-progress',
  errorOverlay: 'error-overlay',
  errorRetryQuality: 'error-retry-quality',
  errorResetFlight: 'error-reset-flight',
  errorRetryBoot: 'error-retry-boot',
  errorCopyDiagnostics: 'error-copy-diagnostics',
  errorBlueprintSvg: 'error-blueprint-svg',
  contextLostNotice: 'context-lost-notice',
  pausedBadge: 'paused-badge',
  shellPreviewBadge: 'shell-preview-badge',
  unofficialBadge: 'unofficial-badge',
  simTelemetryBadge: 'sim-telemetry-badge',
  modeAttract: 'mode-attract',
  modeManeuver: 'mode-maneuver',
  modeManual: 'mode-manual',
  modeInspect: 'mode-inspect',
  maneuverRail: 'maneuver-rail',
  maneuverStart: 'maneuver-start',
  maneuverAbort: 'maneuver-abort',
  maneuverReset: 'maneuver-reset',
  maneuverPause: 'maneuver-pause',
  maneuverSummary: 'maneuver-summary',
  whatifBanner: 'whatif-banner',
  m3NoticeBanner: 'm3-notice-banner',
  skipIntro: 'skip-intro',
  pauseToggle: 'pause-toggle',
  timeScaleSelect: 'time-scale-select',
  hudRoot: 'hud-root',
  hudMach: 'hud-mach',
  hudTas: 'hud-tas',
  hudAltitude: 'hud-altitude',
  hudAgl: 'hud-agl',
  hudAlpha: 'hud-alpha',
  hudBeta: 'hud-beta',
  hudG: 'hud-g',
  hudAirbrake: 'hud-airbrake',
  hudTvc: 'hud-tvc',
  hudGear: 'hud-gear',
  hudFuel: 'hud-fuel',
  stripCharts: 'strip-charts',
  telemetryAnnounceButton: 'telemetry-announce',
  telemetryLiveRegion: 'telemetry-live-region',
  globalLiveRegion: 'global-live-region',
  sourcesOpen: 'sources-open',
  sourcesSheet: 'sources-sheet',
  sizeConflict: 'size-conflict',
  helpOpen: 'help-open',
  helpSheet: 'help-sheet',
  settingsOpen: 'settings-open',
  settingsSheet: 'settings-sheet',
  sheetClose: 'sheet-close',
  airflowToggle: 'airflow-toggle',
  cloudsToggle: 'clouds-toggle',
  cloudShadowsToggle: 'cloud-shadows-toggle',
  qualitySelect: 'quality-select',
  adaptiveQualityToggle: 'adaptive-quality-toggle',
  sunSlider: 'sun-slider',
  turbulenceSlider: 'turbulence-slider',
  windEastSlider: 'wind-east-slider',
  windNorthSlider: 'wind-north-slider',
  evidenceLensToggle: 'evidence-lens-toggle',
  wireframeToggle: 'wireframe-toggle',
  reducedMotionToggle: 'reduced-motion-toggle',
  motionPreferenceSelect: 'motion-preference-select',
  finishVariantSelect: 'finish-variant-select',
  inspectPartList: 'inspect-part-list',
  gearSlider: 'gear-slider',
  canopySlider: 'canopy-slider',
  tvcPitchSlider: 'tvc-pitch-slider',
  tvcYawSlider: 'tvc-yaw-slider',
  inspectionRigReset: 'inspection-rig-reset',
  hotspotsToggle: 'hotspots-toggle',
  cameraModeGroup: 'camera-mode-group',
  cameraNudgeLeft: 'camera-nudge-left',
  cameraNudgeRight: 'camera-nudge-right',
  cameraNudgeUp: 'camera-nudge-up',
  cameraNudgeDown: 'camera-nudge-down',
  cameraZoomIn: 'camera-zoom-in',
  cameraZoomOut: 'camera-zoom-out',
  mobileDetent0: 'mobile-detent-0',
  mobileDetent1: 'mobile-detent-1',
  mobileDetent2: 'mobile-detent-2',
  touchStickPad: 'touch-stick-pad',
  touchThrottleSlider: 'touch-throttle-slider',
  skipLink: 'skip-link',
  exportCsvButton: 'export-csv-button',
  attributionWatermark: 'provenance-watermark'
} as const;


```
<!-- END src/shared/contracts.ts -->

---

## B. 共享纯函数模块签名（`src/shared/*.ts`，由 t3 实现）

以下文件只 import `./contracts`（`import type`）与纯常量，**不 import `three` 运行时类**，不读写 DOM、不访问时钟或全局随机数。t3 在交付脚手架时必须全部实现并通过 `tests/smoke/shared-math.test.ts` 等测试（公式见 [architecture.md](./architecture.md) §6）。

### `src/shared/math.ts`

```ts
import type { Vec3, Quat } from './contracts';

export declare const IDENTITY_QUAT: Quat;
export declare function clamp(v: number, min: number, max: number): number;
export declare function lerp(a: number, b: number, t: number): number;
export declare function degToRad(deg: number): number;
export declare function radToDeg(rad: number): number;
export declare function wrapPi(rad: number): number; // wraps to (-pi, pi]
export declare function v3(x: number, y: number, z: number): Vec3;
export declare function add3(a: Vec3, b: Vec3): Vec3;
export declare function sub3(a: Vec3, b: Vec3): Vec3;
export declare function scale3(a: Vec3, s: number): Vec3;
export declare function dot3(a: Vec3, b: Vec3): number;
export declare function cross3(a: Vec3, b: Vec3): Vec3;
export declare function length3(a: Vec3): number;
export declare function normalize3(a: Vec3): Vec3; // returns {0,0,0} when length < 1e-12
export declare function qIdentity(): Quat;
export declare function qNormalize(q: Quat): Quat;  // returns IDENTITY_QUAT when norm < 1e-12
export declare function qConj(q: Quat): Quat;
export declare function qMul(a: Quat, b: Quat): Quat; // Hamilton a ⊗ b: applies b first, then a
export declare function qFromAxisAngle(axis: Vec3, angleRad: number): Quat; // zero axis -> identity
export declare function qRotateVec3(q: Quat, v: Vec3): Vec3; // assumes unit q (normalizes internally)
export declare function qSlerp(a: Quat, b: Quat, t: number): Quat; // shortest path, t clamped [0,1]
export declare function qIntegrateBodyRate(q: Quat, omegaBodyRadS: Vec3, dtS: number): Quat; // qNorm(q ⊗ deltaQ(axis=omegaBody, angle=|omegaBody|*dtS))
export declare function qFromHeadingPitchRoll(headingRad: number, pitchRad: number, rollRad: number): Quat;
export declare function flightEulerFromQuat(q: Quat): { headingRad: number; pitchRad: number; rollRad: number }; // heading [0,2pi), roll right-down positive
```

- 角度跨边界辅助 `wrapPi` 用于测试航向差比较（避免 0 与 `2π` 比较出 `2π` 误差）。`flightEulerFromQuat` 在水平分量 `< 1e-6` 时返回 `{ headingRad: 0, pitchRad: ±π/2, rollRad: 0 }`。

### `src/shared/interpolate.ts`

```ts
import type { FlightState, AircraftVisualState, InspectionState } from './contracts';

export declare function interpolateFlightState(a: FlightState, b: FlightState, alpha: number): FlightState;
export declare function aircraftVisualFromFlight(
  state: FlightState,
  options?: { canopyOpen01?: number; lightsOn?: boolean }
): AircraftVisualState;
export declare function mergeInspectionVisual(base: AircraftVisualState, inspection: InspectionState): AircraftVisualState;
```

- `interpolateFlightState` 规则严格按 architecture §6.4：连续量 lerp，`orientationWorld` slerp 后重新调用 `flightEulerFromQuat` 生成三个显示角，`timeSimS` lerp，`actuators.surfacesDeg` 17 键逐一 lerp，离散枚举/`warnings`/`paused` 取 `b` 值（`warnings` 深拷贝数组）。返回新对象，绝不修改 `a` 或 `b`。
- `aircraftVisualFromFlight` 返回新对象与新 `surfacesDeg` Record，`canopyOpen01` 默认 `0`、`lightsOn` 默认 `true`。
- `mergeInspectionVisual(base, inspection)` 返回新对象：以 `base` 为基础，若 `inspection.gearOverride01 !== null` 覆盖 `gearPosition01`；把 `inspection.surfaceOverridesDeg` 中每个非 undefined 键覆盖进克隆后的 `surfacesDeg`（并夹紧对应限制）；若 `tvcPitchOverrideDeg`/`tvcYawOverrideDeg` 非 null 覆盖对应 TVC 字段；`canopyOpen01` 恒取 `inspection.canopyOpen01`。

### `src/shared/prng.ts`、`terrain.ts`、`wind.ts`

```ts
// src/shared/prng.ts
export declare function mulberry32(seed: number): () => number; // sequence in [0,1)
export declare function hashInt2(ix: number, iz: number, seed: number): number; // [0,1) integer-hash, cross-engine exact

// src/shared/terrain.ts
export declare function sampleTerrainHeightM(worldXM: number, worldZM: number, seed: number): number;

// src/shared/wind.ts
import type { Vec3, WindConfig, WindSample } from './contracts';
export declare function sampleWindField(positionWorldM: Vec3, timeSimS: number, config: WindConfig): WindSample;
```

- `sampleTerrainHeightM` 采用 architecture §6.2 五步精确公式，无默认 seed（调用方显式传入 `DEFAULT_SEED` 或配置 seed），保证环境 `sampleGroundHeightM` 与物理 `aglM` 完全一致。
- `sampleWindField` 采用 architecture §6.3 公式；当 `config.enabled=false` 或 `turbulence=0` 时，`gustVelocityWorldMps` 精确为 `{x:0,y:0,z:0}`。

---

## C. 仿真模块公开导出（`src/sim/index.ts`，由 t4 实现）

```ts
import type { SimEngine, SimEngineOptions, AtmosphereSample } from '../shared/contracts';

export declare function createSimEngine(options?: SimEngineOptions): SimEngine;
export declare function sampleISAAtmosphere(altitudeM: number): AtmosphereSample;
```

**实现细则**：
1. `createSimEngine` 深合并 `DEFAULT_AIRCRAFT_CONFIG` 与 `options.config`，`variant` 若非 `'P2'` 抛错；深冻结 `engine.config`（防止外部篡改引擎内部参数）。`windConfig` 浅合并 `DEFAULT_WIND_CONFIG` 并夹紧 `turbulence ∈ [0,1]`。`seed` 存入内部随机种子并覆盖风场 seed（若 `options.windConfig.seed` 显式给出则优先用该 wind seed，否则用 `options.seed ?? DEFAULT_SEED`）。
2. 初始状态：默认载入 `DEFAULT_SCENARIO_INIT` 与 `options.initial` 合并后的初态（若 `options.initial` 只给部分字段，逐项覆盖；注意 `positionWorldM` 作为整体向量替换或逐分量深合并均可——规定 `positionWorldM` 深合并各分量）。初始 `mode` 固定 `'attract'`（attract 控制器初始激活），`paused` 取 `options.paused ?? false`；`maneuverRun` 初始为 `status: 'idle'`、`maneuverId: null`、`phaseIndex: -1`、`progress01: 0`、零基准 `metrics`。
3. `step()`、`reset()`、`startManeuver()`、`resetManeuver()`、`abortManeuver()`、`setMode()` 行为严格遵循 architecture §5.6–§5.9（包括 `inspect` 模式 `step` 不推进、`setMode('inspect')` 置 `paused=true`、`startManeuver` 重置 `timeSimS=0` 和 `stepIndex=0` 并取消 paused）。
4. `getManeuverRun().progress01` 计算规则：把各阶段 `expectedDurationS` 归一化为权重 `w_i = expectedDurationS_i / sum(expectedDurationS)`；原始完成比例 = 已完成阶段权重之和 + 当前阶段 `min(1, phaseElapsedS / expectedDurationS_i) * w_i`；引擎保存本 episode 历史最大原始比例并令 `progress01 = max(历史最大, 当前原始比例)`，当 `status === 'completed'` 时强制为 `1`（其余终态保持当前值）。`phaseCount` 在选中机动后等于 `meta.phases.length`（未选机动为 `0`）。
5. `ControllerContext.state` 传入当前步前快照的只读视图（内部实现可传深冻结或约定只读快照，测试型 `ManeuverController` 只读它）；运行器把 `decision.control` 经 §5.6 边界夹紧后作为本步控制量（手动模式下也走同一 `sanitizeControl` 函数）。控制器无 `SimEngine` 引用。
6. 手动接管检测：当 `mode` 为 `maneuver` 且 `status` 为 `running|paused` 时，外部调用 `setManualInput` 若给 `pitch`、`roll` 或 `yaw` 设置了非零值（`|v| > 0.05`），SimEngine 视为手动接管——自动调用与 `setMode('manual')` 相同的连续切换逻辑（`status → 'aborted'`、`abortReason = 'manual-takeover'`、`mode = 'manual'`、不瞬移、若原本暂停则解除暂停），保证「按飞行键即接管」语义在引擎层也成立。仅设置 `throttle`/`airbrake`/`gearDown` 的小幅调整不自动切模式（由 UI 决定），但若 `mode==='maneuver'` 运行中手动改了这些值可保持当前控制器或转手动——为简单一致，UI 手动杆/油门输入统一在 `inputManager` 先切 `manual` 再发 `setManualInput`，引擎只对 `pitch/roll/yaw` 非零做自动接管保护。
7. 导出的 `sampleISAAtmosphere` 同时供 `tests/sim` 直接测试；SimEngine 内部使用同一个函数。

---

## D. 机体模型公开导出（`src/model/index.ts`，由 t5 实现）

```ts
import type { AircraftHandles, CreateAircraftOptions } from '../shared/contracts';

export declare function createAircraft(options?: CreateAircraftOptions): AircraftHandles;
```

**实现要点（与 architecture §7 共同构成合同）**：
- `root.name === 'J36_P2_Airframe'`，局部原点为参考 CG；`root` 不预乘世界缩放（比例 `scale = (1,1,1)`，所有尺寸直接建在米制坐标中）。
- `surfaces` 的 17 个 Object3D 的**空间枢轴点世界/局部 x 坐标**（未偏转中立态时沿 `root` 局部 x 测量）满足如下严格升序：`sbr-l-up ≈ sbr-l-lo < elv-l-4 < elv-l-3 < elv-l-2 < elv-l-1 < ctr-1 < ctr-2 < ctr-3 < ctr-4 < ctr-5 < elv-r-1 < elv-r-2 < elv-r-3 < elv-r-4 < sbr-r-up ≈ sbr-r-lo`。`l` = 左舷 = 负 X，`r` = 右舷 = 正 X。枢轴点均位于铰链线位置（靠近该面后部上/下铰线，而非面中心）——测试用尾缘参考点或 `surfaces[id]` 子网格几何 bbox 验证后缘方向，因此在 `surfaces[id]` 内放一个 `userData.isTrailingEdgeMarker = true` 或命名 `'TE_marker_' + id` 的空 `Object3D` 标记后缘中点！**统一约定：每个 `surfaces[id]` 下必须含一个子 `Object3D`（`userData.surfaceMarker === 'trailing-edge'`），位于该面后缘中点、随面偏转移动**，使测试无需猜网格几何即可断言：正 `elv` 角时标记点局部 `y` 下降，`sbr` 开角增大时 `up` 标记 `y` 上升、`lo` 标记 `y` 下降！请 t5 务必放置这 17 个标记空节点（不占 draw call）。
- 轮子约定：`userData.isTire = true` 标在每个实体轮胎 mesh 上，全机恰好 **6 个**物理轮胎 mesh（左主 2、右主 2、前起 2；均为并排双轮）。每个轮胎对的父 group 标 `userData.gearUnit`（值为 `'main-left'`、`'main-right'` 或 `'nose'`），三个 `gearUnit` 下各含 **2** 个 `isTire` 后代网格，且每对轮胎中心满足横向间距 `|Δx| > 0.2 m`、纵向差 `|Δz| < 0.15 m`（用几何中心坐标验证并排而非 P1 串列）。
- `parts` 24 个键每个对应一个非空 `Object3D`（`children.length >= 1` 或有可见几何），24 个 `partAnchors` 位于对应部件表面外侧（用于屏幕热点投影）。每个 mesh 沿父链能找到一个带 `userData.airframePartId` 的祖先。
- `AircraftRenderStats.getStats()` 遍历当前 `quality` 下可见网格计算 `triangles` 和 `drawCallEstimate`（不含隐藏 LOD 组），与 `QUALITY_TIER_SPECS` 上限对齐。

---

## E. 环境公开导出（`src/environment/index.ts` 与 `pure.ts`，由 t6 实现）

```ts
// src/environment/index.ts
import type { EnvironmentHandle, CreateEnvironmentOptions, QualityTier } from '../shared/contracts';
export declare function createEnvironment(options: CreateEnvironmentOptions): EnvironmentHandle;

// src/environment/pure.ts
import type { QualityTier } from '../shared/contracts';
export interface SkySample {
  zenithHex: string;          // '#rrggbb'
  horizonHex: string;         // '#rrggbb'
  hazeDensity: number;        // >=0 optical fog density proxy
  sunLightIntensity: number;  // >0
  sunLightColorHex: string;
  hemiIntensity: number;
  starVisibility: number;     // 0..1
  skyOpticalDepthScale: number; // decreases with altitude
}
export declare function computeSkySample(altitudeM: number, sunElevationDeg: number, quality: QualityTier): SkySample;
export declare function sampleCloudDensityWorld(x: number, y: number, z: number, timeSimS: number, seed: number): number; // 0..1
```

- `createEnvironment` 内部把 `root` 加入 `scene` 并保存 `scene` 原有 `fog`、`environment`、`background` 引用；`sampleGroundHeightM(x, z)` 返回 `sampleTerrainHeightM(x, z, effectiveSeed)`（**精确同一函数与 seed**，误差 0）。`getStats().terrainIsProceduralLabel` 恒返回 `'程序化地形 · 非真实地理'`。
- `update(input)` 是幂等画质检查点：若 `input.quality !== handle.quality` 自动调用 `setQuality(input.quality)`；`input.timeSimS` 若小于上一次值（sim 重置），重置粒子相位与云漂移相位到该绝对时间的确定性状态，不产生 NaN 或巨跳。`EnvironmentRenderStats` 在 `update` 前调用也返回合法初值（无 NaN）。
- `EnvironmentHandle` 内部 `quality` 为 getter，和最后一次 `setQuality` 或 `input.quality` 一致。

---

## F. 应用模块公开导出与状态/端口合同（t7 基座、t8 整合）

### F.1 导出函数签名

```ts
// src/app/store.ts
import type { AppState, AppAction, AppStore } from '../shared/contracts';
export declare function createInitialAppState(overrides?: Partial<AppState>): AppState;
export declare function appReducer(state: AppState, action: AppAction): AppState;
export declare function createAppStore(initial?: Partial<AppState>): AppStore;

// src/app/controller.ts
import type { AppStore } from '../shared/contracts';
import type { AppController, FlightRuntimePort, ScenePort } from '../shared/contracts';
export declare function createAppController(store: AppStore, flight: FlightRuntimePort, scene: ScenePort): AppController;

// src/app/ports.ts
import type { FlightRuntimePort, ScenePort } from '../shared/contracts';
export type { FlightRuntimePort, ScenePort } from '../shared/contracts';
export declare function createStubFlightRuntimePort(): FlightRuntimePort; // available=false, getSimState/getManeuverRun -> null, calls recorded in-memory
export declare function createStubScenePort(): ScenePort;                 // available=false, methods no-op (safe to call in tests)

// src/app/loop.ts
import type { FlightLoop, FlightLoopOptions } from '../shared/contracts';
export declare function createFlightLoop(options: FlightLoopOptions): FlightLoop;

// src/app/preferences.ts
// （NFR-009，Should）
import type { AppState } from '../shared/contracts';
export declare function loadPreferences(storage?: Pick<Storage, 'getItem'>): Partial<AppState>;
export declare function savePreferences(state: AppState, storage?: Pick<Storage, 'setItem'>): void;

// src/app/telemetryBuffer.ts
import type { FlightState } from '../shared/contracts';
export declare function buildTelemetryCsv(samples: readonly FlightState[]): string;

// src/app/orchestrator.ts （t8 实现；main.tsx 调用）
import type { FlightExperience, MountExperienceOptions } from '../shared/contracts';
export declare function mountFlightExperience(options: MountExperienceOptions): FlightExperience;

// src/app/testHooks.ts
import type { FlightExperience, J36TestApi } from '../shared/contracts';
export declare function createTestApi(experience: FlightExperience): J36TestApi;
```

### F.2 `createInitialAppState` 默认值（纯状态，全部确定）

- `boot: { phase: 'boot', progress01: 0, labelZh: '初始化试验记录台', detailZh: null }`，`error: null`，`runtimeAvailable: false`（t7 stub 壳默认未接入；t8 启动编排器在 ready 前派发 `RUNTIME_AVAILABILITY: true` 或 ready 时同步置 true）。
- `mode: 'attract'`，`paused: false`，`timeScale: 1`，`selectedManeuverId: 'M6'`（默认选中证据最强的 M6，但选中不等于自动启动），`lastManeuver: { id: null, status: 'idle', phaseId: null, progress01: 0 }`。
- `quality: 'high'`（可被本地偏好覆盖），`adaptiveQuality: true`，`cameraMode: 'cinematic'`（reducedMotion 有效时默认 `'chase'`）。
- `envFlags: { airflow: true, clouds: true, cloudShadows: true }`，`wind: { ...DEFAULT_WIND_CONFIG }`，`sunElevationDeg: 26`。
- `motionPreference: 'system'`，`systemReducedMotion: false`（在浏览器启动时由 `matchMedia('(prefers-reduced-motion: reduce)').matches` 传入初始 overrides 或通过 `SYSTEM_REDUCED_MOTION` 设置），`reducedMotionEffective` 由上述公式同步算出。
- `hudVisible: true`，`stripThirdChannel: 'mach'`（t13 additive；不属于五项持久化偏好），`evidenceLens: 'off'`，`finishVariant: 'p2-baseline'`，`wireframe: false`。
- `inspection: { selectedPartId: null, hotspotsVisible: true, gearOverride01: null, canopyOpen01: 0, surfaceOverridesDeg: {}, tvcPitchOverrideDeg: null, tvcYawOverrideDeg: null }`，`activeSheet: 'none'`，`mobileDetent: 1`，`manualSettings: { ...DEFAULT_MANUAL_FLIGHT_SETTINGS }`。

### F.3 `appReducer` 纯状态转换规则（无副作用、输入不变）

- 所有百分比/比例夹紧到 `[0,1]`，角度 `deg` 在 `INSPECT_SET_SURFACE` 夹紧到 `SURFACE_DEFLECTION_LIMITS_DEG[id]`，`INSPECT_SET_TVC` 夹紧到 `±15` / `±10`。`SET_SUN_ELEVATION` 夹紧 `[-4, 75]`。
- 涉及 `motionPreference` 或 `systemReducedMotion` 的 action 结束后，同步重算 `reducedMotionEffective`；若结果为 `true` 且当前 `cameraMode === 'cinematic'`，把 `cameraMode` 设为 `'chase'`（UI 不擅自自动轮播镜头）。
- `BOOT_PROGRESS`：仅接受合法顺序或同阶段更新，且 `progress01 = max(state.boot.progress01, clamp(action.loading.progress01, 0, 1))`（除非处于 `error` 后重新 boot，即新 `loading.phase === 'boot'` 时允许重置进度）；设置 `boot = {...action.loading, progress01}`。
- `BOOT_READY`：`boot = { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null }`、`error: null`。`APP_ERROR`：设 `error = action.error`；若致命或上下文丢失，把 `boot.phase` 仅在尚未 ready 时改为 `'error'`（已 ready 后的运行期错误保留 ready 阶段但 `paused: true`），并设 `paused: true`。
- `SET_QUALITY`：`quality = action.quality` 且 **`adaptiveQuality = false`**（FR/§12.2 手动覆盖规则）。`SET_ADAPTIVE_QUALITY`：仅设 `adaptiveQuality = action.enabled`。
- `SELECT_MANEUVER`：设 `selectedManeuverId = id`；若 `state.mode !== 'maneuver'` 同时设 `mode = 'maneuver'`（controller 同步切引擎模式）。**不自动启动机动**。
- `MANEUVER_START`：设 `paused = false`、`lastManeuver = { id: state.selectedManeuverId, status: 'running', phaseId: null, progress01: 0 }`、`error` 若为 `sim-nonfinite` 则清空。
- `MANEUVER_RESET`：设 `paused = true`、`lastManeuver = { id: state.selectedManeuverId, status: 'idle', phaseId: null, progress01: 0 }`。
- `MANEUVER_ABORT`：设 `lastManeuver.status = 'aborted'`、`mode = 'manual'`（因为引擎 abort 后进入 manual + recovery）、`paused = false`（改出需要物理继续跑；若用户在暂停态点了不恢复的纯中止按钮则保持 paused，本 action 固定 `recover` 参数对应按钮均恢复物理）。
- `SET_PAUSED`：仅设 `paused = action.paused`；若当前 `lastManeuver.status` 为 `running`/`paused` 同步把 `lastManeuver.status` 设为 `paused`（当 paused=true）或 `running`（当 paused=false）。
- `MANEUVER_RUN_UPDATED`：更新 `lastManeuver` 四字段；若提供 `action.paused !== undefined` 且当前 `mode !== 'inspect'`，同步 `paused = action.paused`。
- `INSPECT_RESET_RIG`：`inspection` 中除 `selectedPartId`、`hotspotsVisible` 外的覆盖全部恢复默认（`gearOverride01: null, canopyOpen01: 0, surfaceOverridesDeg: {}, tvcPitchOverrideDeg: null, tvcYawOverrideDeg: null`）。`SET_MODE` 离开 `inspect` 时自动附带执行 `INSPECT_RESET_RIG` 的清理（保证退出检视覆盖清空），并设置目标模式默认 `cameraMode`（与 §10.2 表一致：`attract → reducedMotionEffective ? 'chase' : 'cinematic'`，`maneuver/manual → 'chase'`，`inspect → 'orbit'`），`inspect` 下 `paused = true`，其他模式从 `SET_MODE` 的 reducer 设 `paused = false`。
- 其余简单字段 action（`SET_CAMERA_MODE`、`SET_ENV_FLAGS`、`SET_WIND`、`SET_TIME_SCALE`、`SET_HUD_VISIBLE`、`SET_STRIP_THIRD_CHANNEL`、`SET_EVIDENCE_LENS`、`SET_FINISH_VARIANT`、`SET_WIREFRAME`、`SET_ACTIVE_SHEET`、`SET_MOBILE_DETENT`、`SET_MANUAL_ASSIST`、`INSPECT_*`）做对应浅/合并更新，未知 action 返回原引用。

### F.4 `AppController.dispatch` 端口副作用映射表（必须覆盖全部 36 种 `AppAction`）

规则：`controller` 内部先调用 `store.dispatch(action)` 得到新 `state`，再按下表触发端口（`controller.ts` 可从 `../shared/interpolate` 导入纯函数 `aircraftVisualFromFlight` 和 `mergeInspectionVisual`——纯函数不属于业务 lane 模块，t7 可直接使用）；表中需要回写内部状态（如 `MANEUVER_START` 后引擎真实状态）时不递归调用公共 `controller.dispatch`，而用 `store.dispatch` 或直接由编排器轮询同步。若端口 `available === false`（t7 stub 态）也照常调用 stub 方法（stub 方法记录调用但不报错，方便测试断言），由 stub 的 `available` 属性让 UI 显示 `SHELL PREVIEW`。

| Action `type` | 触发端口调用（参数明确） | 备注 |
|---|---|---|
| `BOOT_PROGRESS`、`BOOT_READY`、`RUNTIME_AVAILABILITY`、`MANEUVER_RUN_UPDATED`、`SYSTEM_REDUCED_MOTION`、`SET_STRIP_THIRD_CHANNEL` | 无端口调用（纯 store 更新 / controller no-op） | 状态与进度内部事件；纸带第三轨选择在下一行也有显式映射 |
| `APP_ERROR` | 若 `error.code` 属运行期故障则 `flight.setPaused(true)` | 安全停机 |
| `CLEAR_ERROR` | 无（重试/复位动作由对应 action 携带执行） | 清面板 |
| `SET_MODE` | `flight.setMode(action.mode)`；若 `action.mode === 'inspect'` 再 `flight.setPaused(true)`，否则 `flight.setPaused(false)`；随后 `scene.applyInspectionVisual(null)` 与 `scene.setCameraMode(reducer 计算出的新 state.cameraMode)` | 与 architecture §10.2 表一致；reducer 也已同步对应 `paused` 与 `cameraMode` |
| `SET_PAUSED` | `flight.setPaused(action.paused)` | 同步暂停 |
| `SET_TIME_SCALE` | `flight.setTimeScale(action.timeScale)` | 时间倍率 |
| `SELECT_MANEUVER` | 若旧 `mode !== 'maneuver'`：`flight.setMode('maneuver')`、`flight.setPaused(false)`、`scene.applyInspectionVisual(null)`、`scene.setCameraMode('chase')` | 选中测试卡并切到机动模式但不启动机动 |
| `MANEUVER_START` | `flight.setMode('maneuver')`（若当前不在 maneuver）；`flight.startManeuver(state.selectedManeuverId)`；`scene.applyInspectionVisual(null)` | 引擎 `startManeuver` 内部解除暂停；随后编排器把 loop 插值对齐（`notifyStateDiscontinuity`） |
| `MANEUVER_ABORT` | `flight.abortManeuver(action.recover)` | recover=true 改出，false 中止保持当前控制交还手动 SAS |
| `MANEUVER_RESET` | `flight.resetManeuver(state.selectedManeuverId)`；`flight.setPaused(true)` | 回到该机动进入态并暂停展示，UI 主按钮变为「开始试验」 |
| `SET_QUALITY` | `scene.setQuality(action.quality)` | 手动切档同时 reducer 关闭自适应 |
| `SET_ADAPTIVE_QUALITY` | 无直接场景端口（由编排器/qualityController 订阅 store 读取该标志） | 只切标志 |
| `SET_CAMERA_MODE` | `scene.setCameraMode(action.cameraMode)` | 机位切换 |
| `SET_ENV_FLAGS` | `scene.setEnvironmentFlags(action.patch)` | 云层/云影/气流开关 |
| `SET_WIND` | `flight.setWindConfig(action.patch)` | 物理与可视化通过引擎最新 `windConfig` 共享新参数（编排器环境侧无需重复设） |
| `SET_SUN_ELEVATION` | `scene.setSunElevation(clampedDeg)` | 光照与天空 |
| `SET_MOTION_PREFERENCE` | 若 `reducedMotionEffective` 变为 true：`scene.setCameraMode('chase')` | 关闭自动运镜与抖动由 cameraRig 读 effective flag |
| `SET_HUD_VISIBLE` | 无端口调用 | CSS/React 隐藏 HUD 层 |
| `SET_STRIP_THIRD_CHANNEL` | 无端口调用（controller no-op） | 仅切换纸带第三轨（Mach/高度），纯 UI 状态；不参与物理与持久化偏好 |
| `SET_EVIDENCE_LENS` | `scene.setEvidenceLens(action.mode)` | 三维覆盖色 |
| `SET_FINISH_VARIANT` | `scene.setFinishVariant(action.variant)` | 涂装示意 |
| `SET_WIREFRAME` | `scene.setWireframe(action.enabled)` | 线框 |
| `INSPECT_SELECT_PART` | 若当前 `state.mode === 'inspect'` 则 `scene.focusPart(action.partId)`；否则无调用 | 聚焦选中部件（仅平滑移动相机目标，不改物理） |
| `INSPECT_SET_HOTSPOTS` | 无（`HotspotOverlay` 直接读 store） | 纯 UI |
| `INSPECT_SET_GEAR`、`INSPECT_SET_CANOPY`、`INSPECT_SET_SURFACE`、`INSPECT_SET_TVC` | 若当前 `state.mode === 'inspect'`：取 `snap = flight.getSimState()`（若非 null），构造 `base = aircraftVisualFromFlight(snap)` 并调 `scene.applyInspectionVisual(mergeInspectionVisual(base, state.inspection))`；若 `snap === null` 或不在 inspect 模式则不调用 | controller 单次直接调用，无隐式订阅桥；t7 用假 `getSimState` 快照即可单测断言 |
| `INSPECT_RESET_RIG` | `scene.applyInspectionVisual(null)`（若在 inspect；清空所有临时覆盖） | 立即恢复默认视觉 |
| `SET_ACTIVE_SHEET` | 打开抽屉时（`action.sheet !== 'none'`）不清空引擎状态；键盘 `inputManager` 因 `activeSheet !== 'none'` 停止向 `flight.setManualInput` 发飞行杆量并清空当前 held keys（`flight.setManualInput({ pitch: 0, roll: 0, yaw: 0 })`，仅当 `mode === 'manual'` 时调用以中立当前杆量，避免卡杆！） | 模态打开时安全回中杆量 |
| `SET_MOBILE_DETENT` | 无直接端口（`visibleStageRect` ResizeObserver/布局 effect 触发 cameraRig viewOffset 更新） | 取景由画布可见矩形自动计算 |
| `SET_MANUAL_ASSIST` | `flight.setManualSettings(action.patch)` | 手动辅助开关 |

关于 `SET_ACTIVE_SHEET` 的中立杆量调用：仅在 `state.mode === 'manual'` 且从关闭变为打开抽屉时调用 `flight.setManualInput({ pitch: 0, roll: 0, yaw: 0 })`，防止边拉杆边开抽屉导致松键后卡杆。这条规则加入 `controller.test.ts` 断言。

### F.5 `FlightLoop` 实现语义（t7，`tests/ui/loop.test.ts` 直接测）

- 默认依赖：`clock = options.clock ?? (() => performance.now())`，`requestFrame = options.requestFrame ?? ((cb) => requestAnimationFrame(cb))`，`cancelFrame = options.cancelFrame ?? ((h) => cancelAnimationFrame(h))`。
- `start()`：若已在运行直接返回；设 `running = true`，把内部 `lastNowMs` 置为 `clock()`（不从 undefined 产生巨大首帧 delta），调用 `requestFrame(cb)`；`cb` 内若仍 `running` 则调用 `tickOnce(tMs)` 并再次排下一帧。
- `tickOnce(nowMs)`：
  - `now = nowMs ?? clock()`；首帧若 `lastNowMs` 为 null 则 `rawDt = 0`，否则 `rawDt = (now - lastNowMs) / 1000`，更新 `lastNowMs = now`；`realDeltaS = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, maxFrameDeltaS)`。
  - 外部暂停判定：`pausedNow = (options.getPaused ? options.getPaused() : false) || engine.getState().paused || engine.getState().mode === 'inspect'`。
  - 若 `autoLoop && !pausedNow`：`acc += realDeltaS * timeScale`，其中 `timeScale = options.getTimeScale ? options.getTimeScale() : 1`（默认 `1`）。循环执行子步（按 architecture §9.2 维护 `prev`/`curr`），累计 `droppedSimTimeS`。若未执行子步且尚未初始化插值对，初始化 `prev = curr = engine.getState()`。
  - 调 `onFrame({ prev, curr, alpha: pausedNow ? 1 : clamp(acc / FIXED_DT_S, 0, 1), realDeltaS, simStepsThisFrame, droppedSimTimeS })`。规定 `pausedNow` 时 `alpha = 1`（直接显示最新物理状态，不残留旧帧插值滞后）。
- `setAutoLoop(false)` 立即停止后续自动物理步（已排队的 rAF 仍执行 `onFrame` 供渲染与相机移动，也可配合 `setPaused(true)` 完全冻结物理）。
- `notifyStateDiscontinuity()`：设 `acc = 0`、`prev = curr = engine.getState()`。

> `FlightLoopOptions.getTimeScale` 在 Block A 中已定义（可选函数，默认 `() => 1`）。编排器注入 `() => store.getState().timeScale`，使时间倍率改变立即作用于后续累加而无需重建 loop。

---

## G. 规范 `data-testid` 与 DOM 选择器合同

所有自动化测试（t7、t8、t9）与 UI 组件统一使用 `TEST_IDS` 常量或下面固定的动态模板，**禁止在组件里临时编造同义 testid 导致 E2E 找不到元素**：

| 选择器 / 模板 | 对应 `TEST_IDS` 键 / 规则 | 出现条件与说明 |
|---|---|---|
| `data-testid="app-root"` | `root` | 整个 App 根容器（非加载遮罩内部，ready 或 error 时都在） |
| `data-testid="viewport-stage"` | `stage` | 画布外层容器（`tabIndex={0}`、`data-flight-keys="true"`、`aria-label="三维飞行场景，聚焦时可使用方向键驾驶"`），点击画布即聚焦到此容器 |
| `data-testid="viewport-canvas"` | `canvas` | Three.js 渲染 `<canvas>`（全屏铺满舞台背景） |
| `data-testid="maneuver-card-M1"` … `"maneuver-card-M6"` | 模板 `` `maneuver-card-${id}` ``（`id` 为 `M1`–`M6`） | 机动测试卡容器；卡内选择按钮为 `<button>` 或整卡 button 本身带此 testid；M7–M9 绝不渲染 |
| `data-testid="mode-attract"`、`mode-maneuver`、`mode-manual`、`mode-inspect` | `modeAttract` 等 | 顶栏四个模式按钮，带 `aria-pressed={state.mode === ...}` 与中文可见文本 |
| `data-testid="part-option-<partId>"` | 模板 `` `part-option-${partId}` ``（如 `part-option-canopy`） | 检视部件列表中每个部件的可聚焦 `<button>`（24 个或当前过滤后的集合；默认展示全部 24 项保证键盘可达） |
| `data-testid="camera-mode-<mode>"` | 模板 `` `camera-mode-${mode}` ``（`cinematic`、`chase`、`flyby`、`orbit`、`nose`） | 机位切换按钮组中的五个按钮，`aria-pressed` 对应当前机位 |
| `data-testid="quality-select"` | `qualitySelect` | `<select>`，option value 精确为 `'high'`、`'medium'`、`'low'` |
| `data-testid="time-scale-select"` | `timeScaleSelect` | `<select>`，option value 为 `'0.25'`、`'0.5'`、`'1'`、`'2'`（string 表单值，change 后转数值 dispatch） |
| `data-testid="motion-preference-select"` | `motionPreferenceSelect` | `<select>`，option value 为 `'system'`、`'reduce'`、`'full'`（另保留 `reduced-motion-toggle` 快捷开关亦可，二者同步同一 `motionPreference`） |
| 滑杆（`gear-slider`、`canopy-slider`、`sun-slider`、`turbulence-slider`、`tvc-pitch-slider`、`tvc-yaw-slider` 等） | 对应 `TEST_IDS` 键 | 原生 `<input type="range">`，带 `min/max/step` 与 `aria-label`；数值 `value` 使用直观显示单位（gear/canopy 滑杆 0–100 表示百分比，dispatch 时除以 100；sun 滑杆 -4–75 度；tvcPitch 滑杆 -15–15 度；tvcYaw -10–10 度） |
| 证据等级标签 | `data-evidence-grade="A|B|C|D|SIM"` 属性 + 可见文本 `A`/`B`/`C`/`D`/`SIM` | 所有部件详情、来源、卡片证据徽标统一带 `data-evidence-grade` 属性，方便测试断言等级而非解析颜色 |
| SIM 区域/字段 | `data-sim="true"` 或位于 `[data-testid="hud-root"]` 内部 | 参数假设数值和仿真输出容器统一可标识 |

补充导出到 `src/main.tsx`：根挂载点 `index.html` 固定 `<div id="root"></div>` 且 `<html lang="zh-CN">`，`<title>` 为 `RANGE-02 · J-36 飞行试验记录台（非官方重建）`。`index.html` 的 `<head>` 内联一行极短 `<style>html,body,#root{margin:0;height:100%;background:#0C0F0E;color:#EDE7DA;}</style>` 保证 JS 加载前首屏不是白闪。

---

## H. 契约自洽性检查清单（编写时已执行机器校验）

1. Block A 已通过 Node 22 `stripTypeScriptTypes` 解析并作为 ES Module 实际执行（无 `enum`/`namespace`/函数体副作用，`import type` 被完全擦除）；同时用官方 `typescript@5.6.3` 编译器 API 以 `strict: true`、`noImplicitReturns: true`、`noFallthroughCasesInSwitch: true` 对 Block A 及本文 §B–§F 全部模块签名块（18 个虚拟 `.ts` 文件，相对导入按真实目录解析）做了完整语义类型检查，诊断数为 **0**。
2. `SURFACE_IDS`（17）、`SURFACE_DEFLECTION_LIMITS_DEG` 键集、`DEFAULT_AIRCRAFT_VISUAL.surfacesDeg` 键集、`AircraftHandles.surfaces` 类型完全一致；`AIRFRAME_PART_IDS`（24）与 `PART_PROVENANCE` 键集、`parts`/`partAnchors` 类型完全一致；`HOTSPOT_PART_IDS`（16）全部为合法部件 ID。
3. `MANEUVER_CATALOG` 顺序等于 `['M1','M2','M3','M4','M5','M6']`，每项 `badgeZh` 与需求文档 FR-018 逐字一致，`durationLimitS` 严格大于所有 `expectedDurationS` 之和，全部 `sourceIds`（含 `PART_PROVENANCE` 的所有 `sourceIds`）均在 `SOURCE_CITATIONS`（`S1`–`S15`）中存在。
4. `FlightLoopOptions` 含 `getTimeScale?: () => number`，与 §F.5 时间倍率语义匹配。
5. 接口命名与四 lane 入口文件严格对应：`src/shared/contracts.ts`、`src/sim/index.ts` (`createSimEngine`, `sampleISAAtmosphere`)、`src/model/index.ts` (`createAircraft`)、`src/environment/index.ts` (`createEnvironment`)、`src/app/store.ts` / `controller.ts` / `ports.ts` / `loop.ts` / `orchestrator.ts` (`mountFlightExperience`) / `testHooks.ts`。
