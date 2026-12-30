import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AirframePartId, CameraMode, FlightState } from '../shared/contracts';
import type { AircraftHandles } from '../shared/contracts';
import { WATER_LEVEL_M } from '../shared/contracts';
import { qConj, qFromHeadingPitchRoll, qRotateVec3 } from '../shared/math';
import { sampleTerrainHeightM } from '../shared/terrain';

export interface CameraRigOptions { camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement; seed: number; }

export interface CameraRigUpdate {
  mode: CameraMode;
  reducedMotion: boolean;
  dtS: number;
  flight: FlightState;
  renderPosition: THREE.Vector3;
  originX: number;
  originZ: number;
  aircraft: AircraftHandles;
  selectedPartId: AirframePartId | null;
  viewportWidth: number;
  viewportHeight: number;
  visibleRect: { x: number; y: number; width: number; height: number } | null;
}

export interface CameraRig {
  update(input: CameraRigUpdate): void;
  setMode(mode: CameraMode): void;
  getMode(): CameraMode;
  nudgeCamera(deltaAzimuthDeg: number, deltaElevationDeg: number, zoomScale: number): void;
  reset(): void;
  snap(): void;
  shiftOrigin(deltaX: number, deltaZ: number): void;
  dispose(): void;
}

interface DesiredShot { pos: THREE.Vector3; target: THREE.Vector3; fov: number; near: number; tau: number; up: THREE.Vector3; }

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const CINE_DURATIONS = [11, 12, 12, 13] as const;
const CINE_SHOTS: Array<{ offset: [number, number, number]; target: [number, number, number]; fov: number; tau: number; topUp?: boolean }> = [
  { offset: [68, 11, -36], target: [0, 1, -3], fov: 26, tau: 0.8 },
  { offset: [23, 8, 36], target: [0, 0.4, 3], fov: 32, tau: 0.45 },
  { offset: [-48, 10, -22], target: [0, 1.5, -2], fov: 28, tau: 0.6 },
  { offset: [0.5, 46, 13], target: [0, 0, -1], fov: 30, tau: 0.55, topUp: true },
];

function headingVec(flight: FlightState, v: { x: number; y: number; z: number }): THREE.Vector3 {
  const q = qFromHeadingPitchRoll(flight.headingRad, 0, 0);
  const w = qRotateVec3(q, v);
  return new THREE.Vector3(w.x, w.y, w.z);
}

function bodyVec(flight: FlightState, v: { x: number; y: number; z: number }): THREE.Vector3 {
  const w = qRotateVec3(flight.orientationWorld, v);
  return new THREE.Vector3(w.x, w.y, w.z);
}

function segmentForTime(timeSimS: number): number {
  const t = ((timeSimS % 48) + 48) % 48;
  let cursor = 0;
  for (let i = 0; i < CINE_DURATIONS.length; i += 1) {
    cursor += CINE_DURATIONS[i];
    if (t < cursor) return i;
  }
  return CINE_SHOTS.length - 1;
}

/** Deterministic collision-safe camera director for cinematic/chase/flyby/nose/orbit. */
export function createCameraRig(options: CameraRigOptions): CameraRig {
  const { camera, canvas, seed } = options;
  let mode: CameraMode = 'cinematic';
  let lastRenderedMode: CameraMode | null = null;
  let lastSegment = -1;
  let sectorMode = false;
  let haveSmooth = false;
  const smoothPos = new THREE.Vector3();
  const smoothTarget = new THREE.Vector3();
  const smoothUp = new THREE.Vector3(0, 1, 0);
  const desired = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const desiredUp = new THREE.Vector3(0, 1, 0);
  let orbitEntered = false;
  let orbitPart: AirframePartId | null = null;
  let orbitLastTarget: THREE.Vector3 | null = null;
  let controls: OrbitControls | null = null;
  try {
    controls = new OrbitControls(camera, canvas);
    controls.enabled = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.85;
    controls.minDistance = 18;
    controls.maxDistance = 1800;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
  } catch {
    controls = null;
  }

  const tmpVec = new THREE.Vector3();
  const tmpLocal = new THREE.Vector3();

  function desiredOrbit(input: CameraRigUpdate, hasControls: boolean): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const target = new THREE.Vector3();
    if (input.selectedPartId) {
      input.aircraft.root.updateMatrixWorld(true);
      input.aircraft.getPartWorldPosition(input.selectedPartId, target);
    } else {
      target.copy(input.renderPosition).add(new THREE.Vector3(0, 0.6, 0));
    }
    if (!orbitEntered || !hasControls) {
      const radius = input.mode === 'orbit' ? (input.selectedPartId ? 33 : 48) : 48;
      const offset = headingVec(input.flight, { x: radius * 0.7, y: input.selectedPartId ? 12 : 17, z: radius * 0.7 });
      return { pos: target.clone().add(offset), target };
    }
    return { pos: new THREE.Vector3(), target };
  }

  function safety(pos: THREE.Vector3, target: THREE.Vector3, input: CameraRigUpdate, activeMode: CameraMode): void {
    // World-space ground clearance; render origin only shifts horizontal coordinates.
    const worldX = pos.x + input.originX;
    const worldZ = pos.z + input.originZ;
    const ground = Math.max(sampleTerrainHeightM(worldX, worldZ, seed), WATER_LEVEL_M);
    const minimum = ground + (activeMode === 'flyby' ? 3 : 2.5);
    if (pos.y < minimum) pos.y = minimum;
    if (activeMode !== 'nose') {
      const local = qRotateVec3(qConj(input.flight.orientationWorld), { x: pos.x - input.renderPosition.x, y: pos.y - input.renderPosition.y, z: pos.z - input.renderPosition.z });
      const g = input.aircraft.config.geometry;
      const zNose = g.lengthM * g.cgFromNoseFraction;
      const zTail = g.lengthM - zNose;
      const bMinX = -g.wingspanM / 2 - 2, bMaxX = g.wingspanM / 2 + 2;
      const bMinY = -4.5 - 2, bMaxY = 4.5 + 2;
      const bMinZ = -zNose - 2, bMaxZ = zTail + 2;
      if (local.x > bMinX && local.x < bMaxX && local.y > bMinY && local.y < bMaxY && local.z > bMinZ && local.z < bMaxZ) {
        let dx = local.x, dy = local.y, dz = local.z;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-6) { dx = 0; dy = 0.2; dz = 1; }
        const inv = 1 / Math.hypot(dx, dy, dz);
        dx *= inv; dy *= inv; dz *= inv;
        let tExit = Infinity;
        if (dx > 1e-9) tExit = Math.min(tExit, (bMaxX - local.x) / dx); else if (dx < -1e-9) tExit = Math.min(tExit, (bMinX - local.x) / dx);
        if (dy > 1e-9) tExit = Math.min(tExit, (bMaxY - local.y) / dy); else if (dy < -1e-9) tExit = Math.min(tExit, (bMinY - local.y) / dy);
        if (dz > 1e-9) tExit = Math.min(tExit, (bMaxZ - local.z) / dz); else if (dz < -1e-9) tExit = Math.min(tExit, (bMinZ - local.z) / dz);
        if (!Number.isFinite(tExit)) tExit = 3;
        const pushed = qRotateVec3(input.flight.orientationWorld, { x: dx * (tExit + 3), y: dy * (tExit + 3), z: dz * (tExit + 3) });
        pos.set(input.renderPosition.x + pushed.x, input.renderPosition.y + pushed.y, input.renderPosition.z + pushed.z);
      }
    }
    camera.lookAt(target);
  }

  function update(input: CameraRigUpdate): void {
    const dt = Math.max(0, Math.min(input.dtS, 0.1));
    const reduced = input.reducedMotion;
    const activeMode: CameraMode = input.mode === 'cinematic' && reduced ? 'chase' : input.mode;
    if (activeMode !== lastRenderedMode) {
      lastRenderedMode = activeMode;
      haveSmooth = false;
      orbitEntered = false;
      orbitLastTarget = null;
      if (activeMode === 'orbit') {
        camera.up.copy(WORLD_UP);
      }
    }
    if (controls) {
      controls.enabled = activeMode === 'orbit';
      controls.enableDamping = !reduced;
      controls.minDistance = 18;
      controls.maxDistance = 1800;
    }

    // Projection view offset keeps the subject centered in the visible (unoccluded) stage rectangle.
    if (input.viewportWidth > 0 && input.viewportHeight > 0) {
      const aspect = input.viewportWidth / input.viewportHeight;
      if (Math.abs(camera.aspect - aspect) > 1e-6) camera.aspect = aspect;
      const rect = input.visibleRect;
      if (rect && rect.width > 2 && rect.height > 2) {
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        const full = Math.abs(cx - input.viewportWidth / 2) < 0.6 && Math.abs(cy - input.viewportHeight / 2) < 0.6;
        if (full) camera.clearViewOffset();
        else camera.setViewOffset(input.viewportWidth, input.viewportHeight, cx - input.viewportWidth / 2, cy - input.viewportHeight / 2, input.viewportWidth, input.viewportHeight);
      } else camera.clearViewOffset();
    }

    if (activeMode === 'orbit' && controls) {
      const target = new THREE.Vector3();
      if (input.selectedPartId) {
        input.aircraft.root.updateMatrixWorld(true);
        input.aircraft.getPartWorldPosition(input.selectedPartId, target);
      } else target.copy(input.renderPosition).add(new THREE.Vector3(0, 0.6, 0));
      if (!orbitEntered) {
        const radius = input.selectedPartId ? 33 : 48;
        const offset = headingVec(input.flight, { x: radius * 0.7, y: input.selectedPartId ? 12 : 17, z: radius * 0.7 });
        camera.position.copy(target).add(offset);
        controls.target.copy(target);
        camera.up.copy(WORLD_UP);
        controls.update();
        orbitEntered = true;
        orbitPart = input.selectedPartId;
        orbitLastTarget = target.clone();
        smoothPos.copy(camera.position); smoothTarget.copy(target); smoothUp.copy(WORLD_UP); haveSmooth = true;
        camera.fov = 48; camera.near = 0.25; camera.updateProjectionMatrix();
      } else {
        // Follow moving aircraft / a newly selected part while preserving the user's orbit angles.
        if (orbitLastTarget) {
          tmpVec.copy(target).sub(orbitLastTarget);
          camera.position.add(tmpVec);
          controls.target.add(tmpVec);
        } else controls.target.copy(target);
        orbitLastTarget = target.clone();
        if (orbitPart !== input.selectedPartId) {
          controls.target.copy(target);
          orbitPart = input.selectedPartId;
        }
        controls.update();
        camera.lookAt(controls.target);
        smoothPos.copy(camera.position); smoothTarget.copy(controls.target); smoothUp.copy(camera.up); haveSmooth = true;
      }
      // Ground and airframe push-out are still enforced after OrbitControls update.
      safety(camera.position, controls.target, input, 'orbit');
      smoothPos.copy(camera.position); smoothTarget.copy(controls.target); smoothUp.copy(camera.up);
      camera.updateProjectionMatrix();
      return;
    }

    const pos = input.renderPosition;
    let fov = 50; let near = 0.5; let tau = 0.35; let rollFollow = 0.35;
    if (activeMode === 'chase') {
      const g = input.aircraft.config.geometry;
      const back = Math.max(48, g.lengthM * 3.2);
      const upOff = Math.max(11, g.wingspanM * 0.78);
      desired.copy(pos).add(headingVec(input.flight, { x: 0, y: upOff, z: back }));
      desiredTarget.copy(pos).add(headingVec(input.flight, { x: 0, y: 1, z: -Math.max(6, g.lengthM * 0.65) }));
      fov = 50; near = 0.5; tau = 0.35; rollFollow = 0.35;
      desiredUp.copy(WORLD_UP).lerp(bodyVec(input.flight, { x: 0, y: 1, z: 0 }), rollFollow).normalize();
    } else if (activeMode === 'cinematic') {
      const segment = segmentForTime(input.flight.timeSimS);
      const shot = CINE_SHOTS[segment];
      desired.copy(pos).add(headingVec(input.flight, { x: shot.offset[0], y: shot.offset[1], z: shot.offset[2] }));
      desiredTarget.copy(pos).add(headingVec(input.flight, { x: shot.target[0], y: shot.target[1], z: shot.target[2] }));
      fov = shot.fov; near = 0.5; tau = shot.tau; rollFollow = 0.12;
      if (shot.topUp) desiredUp.copy(headingVec(input.flight, { x: 0, y: 0, z: -1 }));
      else desiredUp.copy(WORLD_UP).lerp(bodyVec(input.flight, { x: 0, y: 1, z: 0 }), rollFollow).normalize();
      if (segment !== lastSegment && !reduced) {
        haveSmooth = true; smoothPos.copy(desired); smoothTarget.copy(desiredTarget); smoothUp.copy(desiredUp);
        camera.position.copy(desired); camera.up.copy(desiredUp); camera.fov = fov; camera.near = near; camera.lookAt(desiredTarget);
        lastSegment = segment; camera.updateProjectionMatrix(); return;
      } else if (segment !== lastSegment) {
        haveSmooth = false; lastSegment = segment;
      }
    } else if (activeMode === 'flyby') {
      let bx = 95, bz = -650;
      const dx0 = pos.x - bx, dz0 = pos.z - bz;
      if (Math.hypot(dx0, dz0) > 6000) { bx = pos.x + 130; bz = pos.z + 170; }
      const ground = Math.max(sampleTerrainHeightM(bx + input.originX, bz + input.originZ, seed), WATER_LEVEL_M);
      desired.set(bx, ground + 6, bz);
      desiredTarget.copy(pos).add(new THREE.Vector3(0, 0.6, 0));
      fov = 22; near = 1; tau = 0.22; rollFollow = 0; desiredUp.copy(WORLD_UP);
    } else if (activeMode === 'nose') {
      const g = input.aircraft.config.geometry;
      const nose = g.lengthM * g.cgFromNoseFraction;
      desired.copy(pos).add(bodyVec(input.flight, { x: 0, y: 3.0, z: -(nose + 26) }));
      desiredTarget.copy(pos).add(bodyVec(input.flight, { x: 0, y: 0.5, z: 2 }));
      fov = 58; near = 0.12; tau = 0.12; desiredUp.copy(bodyVec(input.flight, { x: 0, y: 1, z: 0 }));
    }

    if (reduced) { smoothPos.copy(desired); smoothTarget.copy(desiredTarget); smoothUp.copy(desiredUp); haveSmooth = true; }
    else if (!haveSmooth) { smoothPos.copy(desired); smoothTarget.copy(desiredTarget); smoothUp.copy(desiredUp); haveSmooth = true; }
    else {
      const kp = tau > 1e-4 ? 1 - Math.exp(-dt / tau) : 1;
      const kt = tau > 1e-4 ? 1 - Math.exp(-dt / Math.max(0.18, tau * 0.75)) : 1;
      smoothPos.lerp(desired, kp);
      smoothTarget.lerp(desiredTarget, kt);
      smoothUp.lerp(desiredUp, kp);
    }
    if (smoothUp.lengthSq() < 1e-8) smoothUp.copy(WORLD_UP); else smoothUp.normalize();
    camera.position.copy(smoothPos);
    camera.up.copy(smoothUp);
    const kf = reduced ? 1 : (tau > 1e-4 ? 1 - Math.exp(-dt / tau) : 1);
    camera.fov = reduced ? fov : camera.fov + (fov - camera.fov) * kf;
    if (Math.abs(camera.fov - fov) < 0.02 || reduced) camera.fov = fov;
    camera.near = near;
    safety(camera.position, smoothTarget, input, activeMode);
    camera.updateProjectionMatrix();
  }

  return {
    update,
    setMode(next) { mode = next; },
    getMode() { return mode; },
    nudgeCamera(deltaAzimuthDeg, deltaElevationDeg, zoomScale) {
      if (!controls || lastRenderedMode !== 'orbit' || !controls.enabled) return;
      const offset = new THREE.Vector3().copy(camera.position).sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += THREE.MathUtils.degToRad(deltaAzimuthDeg);
      spherical.phi = THREE.MathUtils.clamp(spherical.phi - THREE.MathUtils.degToRad(deltaElevationDeg), controls.minPolarAngle + 0.01, controls.maxPolarAngle - 0.01);
      spherical.radius = THREE.MathUtils.clamp(spherical.radius * zoomScale, controls.minDistance, controls.maxDistance);
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      controls.update();
      smoothPos.copy(camera.position);
    },
    reset() {
      lastRenderedMode = null; lastSegment = -1; orbitEntered = false; orbitLastTarget = null; orbitPart = null; haveSmooth = false;
      if (controls) { controls.enabled = false; controls.target.set(0, 0, 0); }
      camera.up.copy(WORLD_UP);
    },
    snap() { haveSmooth = false; orbitEntered = false; orbitLastTarget = null; lastSegment = -1; },
    shiftOrigin(deltaX, deltaZ) {
      camera.position.x -= deltaX; camera.position.z -= deltaZ;
      smoothPos.x -= deltaX; smoothPos.z -= deltaZ;
      smoothTarget.x -= deltaX; smoothTarget.z -= deltaZ;
      if (controls) { controls.target.x -= deltaX; controls.target.z -= deltaZ; }
      if (orbitLastTarget) { orbitLastTarget.x -= deltaX; orbitLastTarget.z -= deltaZ; }
      camera.lookAt(controls?.enabled ? controls.target : smoothTarget);
    },
    dispose() { controls?.dispose(); controls = null; },
  };
}
