import type { AppState, FlightState, SurfaceId } from '../../src/shared/contracts';
import { DEFAULT_AIRCRAFT_CONFIG, SURFACE_IDS } from '../../src/shared/contracts';
import { createInitialAppState, createAppStore } from '../../src/app/store';
import { createAppController } from '../../src/app/controller';
import { createStubFlightRuntimePort, createStubScenePort, type StubFlightRuntimePort, type StubScenePort } from '../../src/app/ports';
import type { AppController, AppStore } from '../../src/shared/contracts';

export function makeFlightState(overrides: Partial<FlightState> = {}): FlightState {
  const surfacesDeg = {} as Record<SurfaceId, number>;
  SURFACE_IDS.forEach((id, index) => { surfacesDeg[id] = index === 8 || index === 9 || index === 10 || index === 11 ? 20 : 0; });
  const base: FlightState = {
    timeSimS: 12.4, stepIndex: 1488, paused: false, mode: 'attract',
    positionWorldM: { x: 12, y: 13020, z: -400 },
    velocityWorldMps: { x: 0, y: -1.2, z: -401.2 },
    velocityAirWorldMps: { x: 1, y: -2, z: -400 },
    orientationWorld: { x: 0, y: 0, z: 0, w: 1 },
    angularVelocityBodyRadS: { x: 0.01, y: 0.02, z: -0.01 },
    massKg: 43000, inertiaBodyKgM2: { x: 1650000, y: 2100000, z: 340000 },
    altitudeMSLM: 13020, aglM: 12980, verticalSpeedMps: -1.2, airspeedMps: 401.2,
    mach: 1.35, dynamicPressurePa: 28000, alphaRad: (8.4 * Math.PI) / 180, betaRad: (0.6 * Math.PI) / 180,
    loadFactorG: 1.02, headingRad: 0, pitchRad: (5 * Math.PI) / 180, rollRad: (-1 * Math.PI) / 180,
    throttle01: 0.71, afterburner01: 0.2, fuelKg: 8400, specificEnergyJPerKg: 90000,
    atmosphere: { altitudeM: 13020, temperatureK: 216.65, pressurePa: 18000, densityKgM3: 0.3, speedOfSoundMps: 295, dynamicViscosityPaS: 1.4e-5 },
    wind: { velocityWorldMps: { x: 10, y: 0, z: -6 }, gustVelocityWorldMps: { x: 0.1, y: 0, z: 0.2 }, turbulenceIntensity: 0.15 },
    actuators: { surfacesDeg, gearPosition: 1, tvcPitchDeg: 3.2, tvcYawDeg: -1.1, thrustN: 150000, thrustVectorBodyN: { x: 0, y: -500, z: -149990 } },
    forcesBodyN: { aero: { x: 0, y: 430000, z: -30000 }, thrust: { x: 0, y: -500, z: -149990 } },
    momentsBodyNm: { aero: { x: 0, y: 0, z: 0 }, thrust: { x: 0, y: 0, z: 0 }, total: { x: 0, y: 0, z: 0 } },
    warnings: [], activeAssist: 'maneuver',
  };
  return { ...base, ...overrides };
}

export interface ShellHarness {
  store: AppStore;
  controller: AppController;
  flight: StubFlightRuntimePort;
  scene: StubScenePort;
}

export function createShellHarness(overrides: Partial<AppState> = {}): ShellHarness {
  const store = createAppStore({
    boot: { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null },
    ...overrides,
  });
  const flight = createStubFlightRuntimePort();
  const scene = createStubScenePort();
  const controller = createAppController(store, flight, scene);
  return { store, controller, flight, scene };
}

export { createInitialAppState, createAppStore, DEFAULT_AIRCRAFT_CONFIG };
