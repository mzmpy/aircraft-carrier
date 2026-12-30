import type {
  ControlInput,
  ControllerContext,
  ControllerDecision,
  ManeuverController,
  ManeuverId,
  ManeuverMeta,
} from '../../shared/contracts';
import { FIXED_DT_S, G0_MPS2, MANEUVER_CATALOG } from '../../shared/contracts';
import { clamp, degToRad, wrapPi } from '../../shared/math';
import { pitchTrimStickFromAlpha } from '../aero';
import {
  aeroLoadFactorCap,
  pitchCommandForAlpha,
  pitchCommandForLoadFactor,
  resetPitchMemory,
  rollCommandForBank,
  yawCommandForCoordination,
  type PitchLoopMemory,
} from '../guidance';

/**
 * ============================================================================
 * CLOSED-LOOP MANEUVER CONTROLLERS (SIM control-law assumptions, not J-36 flight software).
 * Every controller only reads the read-only ControllerContext and returns a ControllerDecision
 * whose `control` is a physical ControlInput. No controller can write flight state; all
 * manoeuvring is produced by the same mixer, actuators, aerodynamics and propulsion as manual
 * flight.
 * ============================================================================
 */

function metaOf(id: ManeuverId): ManeuverMeta {
  const meta = MANEUVER_CATALOG.find((m) => m.id === id);
  if (!meta) throw new Error(`Missing maneuver metadata for ${id}`);
  return meta;
}

/** Timed phase progression used by the catalogue's nominal-duration phases. */
export function advanceTimedPhase(
  ctx: ControllerContext,
  meta: ManeuverMeta,
  control: ControlInput,
): ControllerDecision {
  const current = meta.phases[ctx.phaseIndex];
  if (current && ctx.phaseElapsedS + 1e-9 >= current.expectedDurationS) {
    const next = meta.phases[ctx.phaseIndex + 1];
    if (next) return { control, nextPhaseId: next.id };
    return { control, completed: true };
  }
  return { control };
}

function trimThrottleControl(pitch: number, roll: number, yaw: number): ControlInput {
  return { pitch, roll, yaw, throttle: 1, afterburner: 0, airbrake: 0, gearDown: false };
}

// ---------------------------------------------------------------------------
// M1 — High-altitude supersonic dash (analyst expectation C, unconfirmed)
// ---------------------------------------------------------------------------
export function createM1Controller(): ManeuverController {
  const meta = metaOf('M1');
  const mem: PitchLoopMemory = { integral: 0 };
  return {
    maneuverId: 'M1',
    reset(): void { resetPitchMemory(mem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const nTarget = clamp(
        1 + 0.0012 * (13000 - st.altitudeMSLM) - 0.025 * st.verticalSpeedMps,
        0.45, 1.8,
      );
      const pitch = pitchCommandForLoadFactor(st, nTarget, mem);
      const roll = rollCommandForBank(st, 0, 1.4, 0.35);
      const yaw = yawCommandForCoordination(st, 0.3);
      // Dry-only dash: afterburner lever is always 0 and throttle stays below the AB gate.
      const control: ControlInput = {
        pitch, roll, yaw, throttle: 0.95, afterburner: 0, airbrake: 0, gearDown: false,
      };
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

// ---------------------------------------------------------------------------
// M2 — Energy zoom climb (generic energy manoeuvre, D / sim-plausible only)
// ---------------------------------------------------------------------------
export function createM2Controller(): ManeuverController {
  const meta = metaOf('M2');
  const mem: PitchLoopMemory = { integral: 0 };
  const PITCH_TARGET = degToRad(42);
  return {
    maneuverId: 'M2',
    reset(): void { resetPitchMemory(mem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const phaseId = ctx.phase.id;
      let nTarget: number;
      if (phaseId === 'entry-trim') {
        nTarget = clamp(1 + 0.0012 * (8000 - st.altitudeMSLM) - 0.025 * st.verticalSpeedMps, 0.45, 1.7);
      } else if (phaseId === 'pull-up') {
        nTarget = clamp(Math.cos(st.pitchRad) + 4.0 * (PITCH_TARGET - st.pitchRad), 0.15, 3.7);
      } else if (phaseId === 'zoom-climb') {
        // Ballistic arc: only a weak attitude term so gravity can trade speed for height.
        nTarget = clamp(Math.cos(st.pitchRad) + 1.4 * (PITCH_TARGET - st.pitchRad), 0.15, 1.8);
      } else {
        nTarget = clamp(Math.cos(st.pitchRad) + 1.15 * (degToRad(3) - st.pitchRad), 0.35, 2.2);
      }
      nTarget = Math.min(nTarget, aeroLoadFactorCap(st, ctx.config, 0.95));
      let pitch = pitchCommandForLoadFactor(st, nTarget, mem);
      // Keep the initial 4 g push-over gentle: full nose-down elevator momentarily adds tail lift.
      if (phaseId === 'entry-trim') pitch = Math.max(-0.1, pitch);
      const roll = rollCommandForBank(st, 0, 1.4, 0.35);
      const yaw = yawCommandForCoordination(st, 0.3);
      const control: ControlInput = {
        pitch, roll, yaw, throttle: 1, afterburner: 1, airbrake: 0, gearDown: false,
      };
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

// ---------------------------------------------------------------------------
// M3 — Sustained-turn physics study (D, explicitly non-advantage)
// ---------------------------------------------------------------------------
export function createM3Controller(): ManeuverController {
  const meta = metaOf('M3');
  const mem: PitchLoopMemory = { integral: 0 };
  let lastPhaseId = '';
  return {
    maneuverId: 'M3',
    reset(): void { resetPitchMemory(mem); lastPhaseId = ''; },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const phaseId = ctx.phase.id;
      if (phaseId !== lastPhaseId) {
        resetPitchMemory(mem);
        lastPhaseId = phaseId;
      }
      const aeroCap = aeroLoadFactorCap(st, ctx.config, 0.94);
      // Altitude/vertical-speed feedback folds into the load demand (attempt ~5 g, but ease off
      // when the turn starts to climb instead of letting energy run away).
      // Fixed steep bank (83 deg) with an altitude/vertical-speed trim bias on the load demand.
      // Keeping the bank fixed lets the load bias actually change the vertical force component.
      const altTrim = clamp(0.0015 * (6000 - st.altitudeMSLM) - 0.03 * st.verticalSpeedMps, -0.9, 1.6);
      const bankSteep = degToRad(83);
      let nTarget: number;
      let bankTarget: number;
      if (phaseId === 'entry-bank') {
        bankTarget = bankSteep;
        const bankFraction = clamp(Math.abs(st.rollRad) / bankSteep, 0, 1);
        nTarget = Math.min(clamp(1 + 3.9 * bankFraction + altTrim * bankFraction, 0.5, 5.4), aeroCap);
      } else if (phaseId === 'sustained-pull') {
        bankTarget = bankSteep;
        nTarget = Math.min(clamp(4.9 + altTrim, 0.8, 5.4), aeroCap);
      } else {
        bankTarget = 0;
        nTarget = Math.min(clamp(1.25 - 0.02 * st.verticalSpeedMps, 0.5, 1.9), aeroCap);
      }
      nTarget = clamp(nTarget, 0.25, 5.6);
      // Load-factor hold: static-pitch trim feed-forward at the current alpha + PI on n_z + rate
      // damping. The feed-forward removes most of the trim wind-up; alpha protection keeps the
      // study out of deep stall as the turn bleeds energy.
      const errN = nTarget - st.loadFactorG;
      mem.integral = clamp(mem.integral + 0.04 * errN * FIXED_DT_S, -0.45, 0.45);
      let pitch = pitchTrimStickFromAlpha(st.alphaRad, ctx.config) + 0.22 * errN + mem.integral - 0.1 * st.angularVelocityBodyRadS.x;
      const alphaLimit = 0.85 * ctx.config.aero.alphaStallRad;
      if (st.alphaRad > alphaLimit) pitch = Math.min(pitch, clamp((alphaLimit + 0.02 - st.alphaRad) * 12, -0.6, 1));
      // 6.5 g SIM structural placeholder: ease (and if needed reverse) the pull near the limit.
      if (st.loadFactorG > 5.3) pitch = Math.min(pitch, clamp((5.75 - st.loadFactorG) * 2.0, -0.5, 1));
      pitch = clamp(pitch, -1, 1);
      const roll = rollCommandForBank(st, bankTarget, 2.0, 0.35);
      const yaw = yawCommandForCoordination(st, 0.4);
      const control: ControlInput = {
        pitch, roll, yaw, throttle: 1, afterburner: 1, airbrake: 0, gearDown: false,
      };
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

// ---------------------------------------------------------------------------
// M4 — High-AoA / post-stall TVC what-if (hardware A, behaviour D)
// ---------------------------------------------------------------------------
export function createM4Controller(): ManeuverController {
  const meta = metaOf('M4');
  const nMem: PitchLoopMemory = { integral: 0 };
  const aMem: PitchLoopMemory = { integral: 0 };
  return {
    maneuverId: 'M4',
    reset(): void { resetPitchMemory(nMem); resetPitchMemory(aMem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const phaseId = ctx.phase.id;
      const t = ctx.phaseElapsedS;
      const roll = rollCommandForBank(st, 0, 1.5, 0.3);
      const yaw = yawCommandForCoordination(st, 0.35);
      // Preparation: bleed energy with idle thrust + the SIM split-panel airbrake (entry-trim and
      // the first 13 s of pitch-break) so the post-stall pull starts near 95 m/s.
      const decelerating = phaseId === 'entry-trim' || (phaseId === 'pitch-break' && t < 13);
      let control: ControlInput;
      if (decelerating) {
        const nTarget = Math.min(
          clamp(1 + 0.0012 * (5000 - st.altitudeMSLM) - 0.02 * st.verticalSpeedMps, 0.45, 1.6),
          aeroLoadFactorCap(st, ctx.config, 0.95),
        );
        const pitch = pitchCommandForLoadFactor(st, nTarget, nMem);
        control = {
          pitch, roll, yaw, throttle: phaseId === 'entry-trim' ? 0.15 : 0, afterburner: 0,
          airbrake: 1, gearDown: false,
        };
      } else {
        let alphaTargetDeg: number;
        if (phaseId === 'pitch-break') {
          alphaTargetDeg = 10 + 17 * Math.min(1, (t - 13) / 2.5);
        } else if (phaseId === 'high-aoa-hold') {
          alphaTargetDeg = 27;
        } else {
          alphaTargetDeg = 27 + (3 - 27) * Math.min(1, t / 6);
        }
        // Pitch-attitude governor: ease the AoA demand if the nose climbs toward the vertical,
        // so the alpha hold remains a controlled demonstration instead of a looping departure.
        if (phaseId !== 'tvc-recovery' && st.pitchRad > degToRad(62)) {
          alphaTargetDeg -= (st.pitchRad - degToRad(62)) * (180 / Math.PI) * 1.2;
          alphaTargetDeg = Math.max(8, alphaTargetDeg);
        }
        let pitch = pitchCommandForAlpha(st, degToRad(alphaTargetDeg), aMem, 2.8, 0.15, 0.22);
        // Respect the 6.5 g SIM structural placeholder while demanding high AoA.
        if (st.loadFactorG > 5.9) {
          pitch = Math.min(pitch, clamp((6.1 - st.loadFactorG) * 2.0, -0.4, 1));
        }
        const ab = phaseId === 'tvc-recovery' ? 0.5 : 1;
        control = { pitch, roll, yaw, throttle: 1, afterburner: ab, airbrake: 0, gearDown: false };
      }
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

// ---------------------------------------------------------------------------
// M5 — Roll reversal / S-turn (D, SIM control-law assumption)
// ---------------------------------------------------------------------------
export function createM5Controller(): ManeuverController {
  const meta = metaOf('M5');
  const mem: PitchLoopMemory = { integral: 0 };
  const BANK = degToRad(60);
  return {
    maneuverId: 'M5',
    reset(): void { resetPitchMemory(mem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const phaseId = ctx.phase.id;
      let bankTarget: number;
      if (phaseId === 'roll-right') bankTarget = BANK;
      else if (phaseId === 'reversal-left') bankTarget = -BANK;
      else bankTarget = 0;
      const cap = aeroLoadFactorCap(st, ctx.config, 0.95);
      const nTarget = Math.min(
        clamp(1 / Math.max(0.2, Math.cos(st.rollRad)) + 0.0008 * (6500 - st.altitudeMSLM) - 0.012 * st.verticalSpeedMps, 0.2, 2.4),
        cap,
      );
      const pitch = pitchCommandForLoadFactor(st, nTarget, mem);
      const roll = rollCommandForBank(st, bankTarget, 1.9, 0.35);
      const yaw = yawCommandForCoordination(st, 0.4);
      const control: ControlInput = {
        pitch, roll, yaw, throttle: 0.85, afterburner: 0, airbrake: 0, gearDown: false,
      };
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

// ---------------------------------------------------------------------------
// M6 — Split-ruddervon airbrake approach (imagery-supported behaviour A; numbers SIM)
// ---------------------------------------------------------------------------
export function createM6Controller(): ManeuverController {
  const meta = metaOf('M6');
  const mem: PitchLoopMemory = { integral: 0 };
  return {
    maneuverId: 'M6',
    reset(): void { resetPitchMemory(mem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const phaseId = ctx.phase.id;
      let airbrake: number;
      if (phaseId === 'approach-setup') {
        airbrake = 0.72 * clamp(ctx.phaseElapsedS / 5, 0, 1);
      } else if (phaseId === 'stabilized-decel') {
        airbrake = 0.8;
      } else {
        airbrake = 0.75;
      }
      // Speed-on-throttle: hold the SIM approach speed (~90 m/s) against split-panel + gear drag.
      const throttle = clamp(0.66 + 0.035 * (90 - st.airspeedMps), 0.2, 0.98);
      // Flight-path hold through a gentle load-factor command: −2.5 m/s target sink rate.
      // At ~90 m/s this trims near 10° AoA once the split panels + gear add drag.
      let nTarget = clamp(1 + 0.035 * (-1.5 - st.verticalSpeedMps), 0.5, 2.0);
      nTarget = Math.min(nTarget, aeroLoadFactorCap(st, ctx.config, 0.9));
      const pitch = pitchCommandForLoadFactor(st, nTarget, mem);
      const roll = rollCommandForBank(st, 0, 1.6, 0.4);
      const yaw = yawCommandForCoordination(st, 0.35);
      const control: ControlInput = {
        pitch, roll, yaw, throttle, afterburner: 0, airbrake, gearDown: true,
      };
      return advanceTimedPhase(ctx, meta, control);
    },
  };
}

export const MANEUVER_CONTROLLER_FACTORIES: Readonly<Record<ManeuverId, () => ManeuverController>> = Object.freeze({
  M1: createM1Controller,
  M2: createM2Controller,
  M3: createM3Controller,
  M4: createM4Controller,
  M5: createM5Controller,
  M6: createM6Controller,
});

export function createManeuverControllers(): Record<ManeuverId, ManeuverController> {
  return {
    M1: createM1Controller(), M2: createM2Controller(), M3: createM3Controller(),
    M4: createM4Controller(), M5: createM5Controller(), M6: createM6Controller(),
  };
}

// ---------------------------------------------------------------------------
// Attract-mode autopilot (demo cruise: gentle clockwise circle around the range at ~1.8 km)
// ---------------------------------------------------------------------------
export interface InternalController {
  readonly name: string;
  reset(): void;
  computeCommand(ctx: ControllerContext): ControllerDecision;
}

export const ATTRACT_PHASE = Object.freeze({
  id: 'attract-cruise',
  labelZh: '自动演出巡航',
  expectedDurationS: 1,
});

export function createAttractController(): InternalController {
  const mem: PitchLoopMemory = { integral: 0 };
  const R = 4500;
  const ALT = 1800;
  const V_TARGET = 200;
  return {
    name: 'attract',
    reset(): void { resetPitchMemory(mem); },
    computeCommand(ctx: ControllerContext): ControllerDecision {
      const st = ctx.state;
      const px = st.positionWorldM.x;
      const pz = st.positionWorldM.z;
      const r = Math.hypot(px, pz);
      const phi = Math.atan2(px, -pz);
      let headingErr = 0;
      if (r >= 300) {
        const desired = phi + Math.PI / 2 - clamp((R - r) / 1500, -1, 1) * 0.6;
        headingErr = wrapPi(desired - st.headingRad);
      }
      const bankTarget = clamp(0.75 * headingErr, -degToRad(25), degToRad(25));
      const roll = rollCommandForBank(st, bankTarget, 1.5, 0.35);
      let nTarget =
        1 / Math.max(0.5, Math.cos(st.rollRad)) +
        0.0012 * (ALT - st.altitudeMSLM) - 0.03 * st.verticalSpeedMps;
      nTarget = clamp(nTarget, 0.35, 2.2);
      nTarget = Math.min(nTarget, aeroLoadFactorCap(st, ctx.config, 0.85));
      const pitch = pitchCommandForLoadFactor(st, nTarget, mem);
      const yaw = clamp(yawCommandForCoordination(st, 0.45) + 0.1 * roll, -0.6, 0.6);
      const throttle = clamp(0.72 + 1.1 * (V_TARGET - st.airspeedMps) / V_TARGET, 0.2, 1.0);
      return {
        control: { pitch, roll, yaw, throttle, afterburner: 0, airbrake: 0, gearDown: false },
      };
    },
  };
}
