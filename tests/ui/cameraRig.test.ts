// @vitest-environment jsdom
import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_AIRCRAFT_CONFIG } from '../../src/shared/contracts';
import type { AircraftHandles, AirframePartId, CameraMode } from '../../src/shared/contracts';
import { createCameraRig, type CameraRigUpdate } from '../../src/app/cameraRig';
import { sampleTerrainHeightM } from '../../src/shared/terrain';
import { makeFlightState } from './fixtures';

const canvases: HTMLCanvasElement[] = [];
afterEach(() => { canvases.splice(0).forEach((c) => c.remove()); });

function setup(initialMode: CameraMode = 'chase') {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas); canvases.push(canvas);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 160000);
  const rig = createCameraRig({ camera, canvas, seed: 20251028 });
  rig.setMode(initialMode);
  return { rig, camera, canvas };
}

function fakeAircraft(rootPos: THREE.Vector3): AircraftHandles {
  const root = new THREE.Group();
  root.position.copy(rootPos);
  const offsets: Partial<Record<AirframePartId, [number, number, number]>> = {
    canopy: [0, 2.4, -3], 'tvc-nozzle-left': [-2.5, 0.3, 9.5], 'main-gear-left': [-2.5, -2.4, 1],
  };
  return {
    root, config: DEFAULT_AIRCRAFT_CONFIG,
    getPartWorldPosition(id: AirframePartId, target: THREE.Vector3) {
      const o = offsets[id] ?? [0, 0, 0];
      return target.set(root.position.x + o[0], root.position.y + o[1], root.position.z + o[2]);
    },
  } as unknown as AircraftHandles;
}

function inputFor(mode: CameraMode, overrides: Partial<CameraRigUpdate> = {}): CameraRigUpdate {
  const flight = (overrides.flight ?? makeFlightState({ timeSimS: 0, altitudeMSLM: 1200, aglM: 1160, headingRad: 0, orientationWorld: { x: 0, y: 0, z: 0, w: 1 }, positionWorldM: { x: 0, y: 1200, z: 0 } }));
  const position = overrides.renderPosition ?? new THREE.Vector3(flight.positionWorldM.x, flight.positionWorldM.y, flight.positionWorldM.z);
  return {
    mode, reducedMotion: true, dtS: 1 / 60, flight, renderPosition: position, originX: 0, originZ: 0,
    aircraft: fakeAircraft(position), selectedPartId: null,
    viewportWidth: 1440, viewportHeight: 900, visibleRect: { x: 312, y: 92, width: 772, height: 636 },
    ...overrides,
    flight: overrides.flight ?? flight,
  };
}

function relativeLocal(camera: THREE.PerspectiveCamera, position: THREE.Vector3): THREE.Vector3 {
  return camera.position.clone().sub(position).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0));
}

describe('CameraRig camera modes', () => {
  it('smoothly keeps chase behind/above the aircraft, looks ahead and avoids the airframe', () => {
    const { rig, camera } = setup('chase');
    const inp = inputFor('chase');
    rig.update(inp);
    let local = relativeLocal(camera, inp.renderPosition);
    expect(local.z).toBeGreaterThan(40); // behind (body +Z is aft)
    expect(local.y).toBeGreaterThan(10);
    expect(local.x).toBeCloseTo(0, 5);
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward);
    expect(forward.z).toBeLessThan(-0.9);
    expect(camera.fov).toBe(50);
    // Airframe clearance: outside the expanded local long box.
    expect(Math.abs(local.x) > 12 || Math.abs(local.y) > 6.5 || Math.abs(local.z) > 12).toBe(true);
  });

  it('flies the four cinematic shots on sim time, changes cut on segment boundaries and stays safe', () => {
    const positions: Array<[number, number, number]> = [];
    const fovs: number[] = [];
    for (const time of [0, 5, 12, 18, 24, 30, 36, 44]) {
      const { rig, camera } = setup('cinematic');
      const inp = inputFor('cinematic', { reducedMotion: false, flight: makeFlightState({ timeSimS: time, altitudeMSLM: 1200, aglM: 1160, headingRad: 0, positionWorldM: { x: 0, y: 1200, z: 0 } }) });
      rig.update(inp);
      positions.push([camera.position.x, camera.position.y, camera.position.z]);
      fovs.push(camera.fov);
      expect(camera.position.y).toBeGreaterThan(1200); // all showcase shots above the aircraft, safe here
    }
    expect(fovs[0]).toBe(26); // segment 0
    expect(fovs[2]).toBe(32); // segment 1 begins at 11 s
    expect(fovs[4]).toBe(28); // segment 2 begins at 23 s
    expect(fovs[6]).toBe(30); // segment 3 begins at 35 s
    expect(fovs[7]).toBe(30);
    expect(positions[0]).toEqual(positions[1]); // same shot within segment 0
    expect(positions[2]).not.toEqual(positions[1]); // hard cut at t=11 into shot 1
    expect(positions[4]).not.toEqual(positions[3]);
    expect(positions[6]).not.toEqual(positions[5]);
  });

  it('uses fixed stable chase instead of cinematic when reduced motion is effective', () => {
    const cine = setup('cinematic');
    cine.rig.update(inputFor('cinematic', { reducedMotion: true }));
    const chase = setup('chase');
    chase.rig.update(inputFor('chase', { reducedMotion: true }));
    expect(cine.camera.position.distanceTo(chase.camera.position)).toBeLessThan(1e-9);
  });

  it('places the nose view ahead of and above the nose, orientation-locked to the aircraft', () => {
    const { rig, camera } = setup('nose');
    const q = { x: 0, y: -Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }; // heading π/2, nose toward +X (east)
    const flight = makeFlightState({ orientationWorld: q, headingRad: Math.PI / 2, timeSimS: 3 });
    const inp = inputFor('nose', { flight });
    rig.update(inp);
    // Body nose is -Z. With heading 90° (clockwise to east/+X), ahead of nose is +X.
    expect(camera.position.x).toBeGreaterThan(inp.renderPosition.x + 30);
    expect(camera.position.y).toBeGreaterThan(inp.renderPosition.y + 2);
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward);
    expect(forward.x).toBeLessThan(-0.7);
    expect(camera.fov).toBe(58);
    expect(camera.near).toBeCloseTo(0.12, 10);
  });

  it('flyby uses a ground station 6 m over terrain, or relocates near a far aircraft', () => {
    const { rig, camera } = setup('flyby');
    const near = inputFor('flyby', { flight: makeFlightState({ timeSimS: 3, positionWorldM: { x: 60, y: 1200, z: 0 }, altitudeMSLM: 1200 }) });
    rig.update(near);
    expect(camera.position.x).toBeCloseTo(95, 6);
    expect(camera.position.z).toBeCloseTo(-650, 6);
    const ground = Math.max(sampleTerrainHeightM(95, -650, 20251028), 0);
    expect(camera.position.y).toBeCloseTo(ground + 6, 5);

    const second = setup('flyby');
    const far = inputFor('flyby', { flight: makeFlightState({ timeSimS: 3, positionWorldM: { x: 8000, y: 3000, z: 3000 }, altitudeMSLM: 3000, aglM: 2960 }) });
    second.rig.update(far);
    expect(second.camera.position.x).toBeCloseTo(8130, 5);
    expect(second.camera.position.z).toBeCloseTo(3170, 5);
    expect(second.camera.position.y).toBeCloseTo(Math.max(sampleTerrainHeightM(8130, 3170, 20251028), 0) + 6, 5);
    // It must be looking toward the aircraft.
    const toAircraft = new THREE.Vector3(8000, 3000, 3000).sub(second.camera.position).normalize();
    const look = new THREE.Vector3(); second.camera.getWorldDirection(look);
    expect(look.dot(toAircraft)).toBeGreaterThan(0.99);
  });

  it('clamps every commanded camera above terrain when the aircraft is low', () => {
    const flight = makeFlightState({ timeSimS: 4, positionWorldM: { x: 0, y: 42.6, z: 0 }, altitudeMSLM: 42.6, aglM: 2.6, headingRad: 0 });
    for (const mode of ['cinematic', 'chase', 'flyby', 'nose'] as const) {
      const { rig, camera } = setup(mode);
      const inp = inputFor(mode, { flight, reducedMotion: false });
      for (let i = 0; i < 30; i += 1) { inp.dtS = 1 / 60; rig.update(inp); }
      const ground = Math.max(sampleTerrainHeightM(camera.position.x, camera.position.z, 20251028), 0);
      const clearance = camera.position.y - ground;
      expect(clearance).toBeGreaterThanOrEqual((mode === 'flyby' ? 3 : 2.5) - 1e-5);
    }
  });
});

describe('CameraRig orbit, view offset and origin shift', () => {
  it('starts a safe orbit around the selected part, supports nudge/zoom limits and releases cleanly', () => {
    const { rig, camera } = setup('orbit');
    let inp = inputFor('orbit', { selectedPartId: 'tvc-nozzle-left' });
    rig.update(inp);
    const target = new THREE.Vector3(-2.5, 1200.3, 9.5);
    const toTarget = target.clone().sub(camera.position).normalize();
    const look = new THREE.Vector3(); camera.getWorldDirection(look);
    expect(look.dot(toTarget)).toBeGreaterThan(0.99);
    const d0 = camera.position.distanceTo(target);
    expect(d0).toBeGreaterThanOrEqual(18);
    rig.nudgeCamera(8, 6, 0.85);
    const d1 = camera.position.distanceTo(target);
    expect(d1).toBeLessThan(d0);
    expect(d1).toBeGreaterThanOrEqual(18);
    for (let i = 0; i < 40; i += 1) rig.nudgeCamera(0, 100, 0.75);
    expect(camera.position.distanceTo(target)).toBeGreaterThanOrEqual(18 - 1e-5);
    // target remains highlighted when switching selection
    inp = { ...inp, selectedPartId: 'canopy' };
    rig.update(inp);
    const canopy = new THREE.Vector3(0, 1202.4, -3);
    camera.getWorldDirection(look);
    expect(look.dot(canopy.clone().sub(camera.position).normalize())).toBeGreaterThan(0.95);
  });

  it('applies a visible-stage view offset and clears it when the stage fills the viewport', () => {
    const { rig, camera } = setup('chase');
    rig.update(inputFor('chase'));
    expect(camera.view?.enabled).toBe(true);
    expect(camera.view?.offsetX).toBeCloseTo(-22, 3); // clear center x = 312+386 = 698, minus 720
    expect(camera.view?.offsetY).toBeCloseTo(92 + 318 - 450, 3);
    rig.update(inputFor('chase', { visibleRect: { x: 0, y: 0, width: 1440, height: 900 } }));
    expect(camera.view?.enabled).toBeFalsy();
  });

  it('shifts camera coordinates by the same delta when the render origin rebases', () => {
    const { rig, camera } = setup('chase');
    rig.update(inputFor('chase'));
    const beforeX = camera.position.x, beforeZ = camera.position.z;
    rig.shiftOrigin(5000, -5000);
    expect(camera.position.x).toBeCloseTo(beforeX - 5000, 6);
    expect(camera.position.z).toBeCloseTo(beforeZ + 5000, 6);
  });

  it('resets/disposes idempotently and reports its requested mode', () => {
    const { rig, camera } = setup('nose');
    expect(rig.getMode()).toBe('nose');
    rig.setMode('orbit');
    expect(rig.getMode()).toBe('orbit');
    rig.reset();
    rig.reset();
    rig.dispose();
    rig.dispose();
    expect(camera).toBeInstanceOf(THREE.PerspectiveCamera);
  });
});
