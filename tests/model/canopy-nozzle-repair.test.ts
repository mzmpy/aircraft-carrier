import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAircraft } from '../../src/model';

function getMesh(root: THREE.Object3D, name: string): THREE.Mesh {
  const o = root.getObjectByName(name) as THREE.Mesh | undefined;
  if (!o || !o.isMesh) throw new Error(`Mesh not found: ${name}`);
  return o;
}

describe('t12 repair: canopy closure / backface & nozzle polish', () => {
  it('uses DoubleSide glazed canopy with rebalanced opacity, keeping twin seats and two HUDs visible', () => {
    const a = createAircraft();
    const glass = getMesh(a.root, 'canopy-glass');
    const mat = glass.material as THREE.MeshPhysicalMaterial;
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeGreaterThanOrEqual(0.28);
    expect(mat.opacity).toBeLessThanOrEqual(0.38);
    expect(mat.opacity).not.toBeCloseTo(0.44, 2);
    expect(mat.depthWrite).toBe(false);
    // Seats and two HUD green-tint panes remain present in interior mesh.
    const interior = getMesh(a.root, 'cockpit-twin-seats-huds');
    const col = interior.geometry.getAttribute('color');
    let hudVerts = 0;
    for (let i = 0; i < col.count; i++) if (col.getY(i) > 1.1 && col.getY(i) > col.getX(i) + 0.5) hudVerts++;
    expect(hudVerts).toBeGreaterThanOrEqual(16); // two box panes (24 vertices each)
    interior.geometry.computeBoundingBox();
    const bb = interior.geometry.boundingBox!;
    expect(bb.max.x - bb.min.x).toBeGreaterThan(1.4); // twin seat/interior span
    a.dispose();
  });

  it('closes front/rear canopy cross-sections and rides rear bulkhead with canopy in open state', () => {
    const a = createAircraft();
    const glass = getMesh(a.root, 'canopy-glass');
    const frame = getMesh(a.root, 'canopy-sill-frame');
    expect(frame.parent).toBe(glass.parent); // both under canopyPivot -> move together on hinge
    const gpos = glass.geometry.getAttribute('position');
    const gidx = glass.geometry.index!;
    let minZ = Infinity;
    for (let i = 0; i < gpos.count; i++) minZ = Math.min(minZ, gpos.getZ(i));
    // Front glazed end cap triangles lie in front plane (all 3 vertices at minZ).
    let frontCapTris = 0;
    for (let t = 0; t < gidx.count; t += 3) {
      const zs = [0, 1, 2].map((k) => gpos.getZ(gidx.getX(t + k)));
      if (zs.every((z) => Math.abs(z - minZ) < 1e-3)) frontCapTris++;
    }
    expect(frontCapTris).toBeGreaterThan(20);
    // Rear bulkhead slab faces in frame lie near local z = +-0.011 planes and cover rear arch width/height.
    const fpos = frame.geometry.getAttribute('position');
    const fidx = frame.geometry.index!;
    let rearBulkheadTris = 0;
    const rMin = new THREE.Vector3(Infinity, Infinity, Infinity), rMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let t = 0; t < fidx.count; t += 3) {
      const ids = [0, 1, 2].map((k) => fidx.getX(t + k));
      const zs = ids.map((i) => fpos.getZ(i));
      const onSlabPlane = zs.every((z) => Math.abs(Math.abs(z) - 0.011) < 0.0005);
      if (!onSlabPlane) continue;
      // Exclude outer side rails by requiring interior cross-section points above sill.
      rearBulkheadTris++;
      for (const i of ids) {
        rMin.min(new THREE.Vector3(fpos.getX(i), fpos.getY(i), fpos.getZ(i)));
        rMax.max(new THREE.Vector3(fpos.getX(i), fpos.getY(i), fpos.getZ(i)));
      }
    }
    expect(rearBulkheadTris).toBeGreaterThan(40);
    expect(rMax.x - rMin.x).toBeGreaterThan(0.65); // bulkhead spans true rear width (not 0.15m pinch)
    // Open state: rear bulkhead + glass share pivot so no relative gap opens between them.
    const relBefore = glass.getWorldPosition(new THREE.Vector3()).distanceTo(frame.getWorldPosition(new THREE.Vector3()));
    a.setCanopyOpen(1);
    const relAfter = glass.getWorldPosition(new THREE.Vector3()).distanceTo(frame.getWorldPosition(new THREE.Vector3()));
    expect(relAfter).toBeCloseTo(relBefore, 6);
    a.dispose();
  });

  it('widens rear neck smoothly and aligns slim rear sill beam (radius ~0.018 m) to true rear ring', () => {
    const a = createAircraft();
    const glass = getMesh(a.root, 'canopy-glass');
    const gpos = glass.geometry.getAttribute('position');
    // Rear plane of glass is local z = 0 (pivot at rear sill center).
    const widthsByZ = new Map<number, [number, number]>();
    for (let i = 0; i < gpos.count; i++) {
      const zKey = Math.round(gpos.getZ(i) * 1e4) / 1e4;
      const prev = widthsByZ.get(zKey) ?? [Infinity, -Infinity];
      prev[0] = Math.min(prev[0], gpos.getX(i)); prev[1] = Math.max(prev[1], gpos.getX(i));
      widthsByZ.set(zKey, prev);
    }
    const zs = [...widthsByZ.keys()].sort((x, y) => y - x); // 0 rear -> negative forward
    const w0 = widthsByZ.get(zs[0])![1] - widthsByZ.get(zs[0])![0];
    const w1 = widthsByZ.get(zs[1])![1] - widthsByZ.get(zs[1])![0];
    expect(w0).toBeGreaterThan(0.65); // >0.7m rear width vs old 0.154m pinch
    expect(w1 / w0).toBeGreaterThan(1.0);
    expect(w1 / w0).toBeLessThan(1.18); // smooth step (old jump ratio was ~3.36)

    // Cross-bar diameter at x ~ 0 excluding rear bulkhead planes (|z| = 0.011): expect ~2*0.018 = 0.036 m.
    const frame = getMesh(a.root, 'canopy-sill-frame');
    const fpos = frame.geometry.getAttribute('position');
    // Cylinder end-cap rings sit at x = +-halfRearWidth (w0/2); their vertices form a circle around bar axis y.
    const halfRearW = w0 * 0.5;
    const ringCandidates: number[] = [];
    for (let i = 0; i < fpos.count; i++) {
      if (Math.abs(Math.abs(fpos.getX(i)) - halfRearW) < 0.0025 && Math.abs(fpos.getZ(i)) < 0.021) ringCandidates.push(fpos.getY(i));
    }
    const sortedY = [...ringCandidates].sort((a, b) => a - b);
    const medY = sortedY[Math.floor(sortedY.length / 2)];
    let yMin = Infinity, yMax = -Infinity, barHalfSpanX = 0;
    for (let i = 0; i < fpos.count; i++) {
      const x = fpos.getX(i), y = fpos.getY(i), z = fpos.getZ(i);
      if (Math.abs(Math.abs(x) - halfRearW) < 0.0025 && Math.abs(z) < 0.021 && Math.abs(y - medY) < 0.024) {
        yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
        barHalfSpanX = Math.max(barHalfSpanX, Math.abs(x));
      }
    }
    const barDiameter = yMax - yMin;
    expect(barDiameter).toBeGreaterThanOrEqual(0.029); // radius >= 0.0145 m
    expect(barDiameter).toBeLessThanOrEqual(0.042); // radius <= 0.021 m (old 0.035m radius=0.07m)
    // Cross-bar endpoint span along X matches true rear ring width within radius tolerance.
    expect(Math.abs(2 * barHalfSpanX - w0)).toBeLessThan(w0 * 0.08 + 0.05);
    a.dispose();
  });

  it('darkens nozzle titanium and forward inner-duct multiplier toward contract targets', () => {
    const a = createAircraft();
    const petal = getMesh(a.root, 'nozzle-upper-petals-0');
    const mat = petal.material as THREE.MeshStandardMaterial;
    expect(mat.color.getHexString().toLowerCase()).toBe('8e9396');
    expect(mat.metalness).toBeCloseTo(0.62, 2);
    expect(mat.roughness).toBeCloseTo(0.4, 2);
    const cage = getMesh(a.root, 'nozzle-cage-0');
    const col = cage.geometry.getAttribute('color');
    // First vertices belong to innerWall ring 0 (forward inner-duct): R multiplier should be ~0.35 (was 0.625).
    let sumR = 0;
    for (let i = 0; i < 24; i++) sumR += col.getX(i);
    expect(sumR / 24).toBeGreaterThan(0.32);
    expect(sumR / 24).toBeLessThan(0.38);
    a.dispose();
  });

  it('produces ~15 fine aligned serration teeth (+-0.024 m) with no mismatched inner offset ring', () => {
    const a = createAircraft();
    for (const name of ['nozzle-upper-petals-0', 'nozzle-lower-petals-0', 'nozzle-upper-petals-2']) {
      const mesh = getMesh(a.root, name);
      const pos = mesh.geometry.getAttribute('position');
      let zMax = -Infinity;
      for (let i = 0; i < pos.count; i++) zMax = Math.max(zMax, pos.getZ(i));
      // Band around last station only (previous station is ~0.071 m further forward).
      const band: number[] = [];
      let zSum = 0;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > zMax - 0.055) { band.push(i); zSum += pos.getZ(i); }
      }
      const zMean = zSum / band.length;
      // Exclude the end-cap centroid vertex (sits at mean z) so only grid ring vertices remain.
      const byX = new Map<number, number[]>();
      for (const i of band) {
        const z = pos.getZ(i);
        if (Math.abs(z - zMean) < 0.006) continue;
        const xKey = Math.round(pos.getX(i) * 1e3) / 1e3;
        const arr = byX.get(xKey) ?? []; arr.push(z); byX.set(xKey, arr);
      }
      const xs = [...byX.keys()].sort((p, q) => p - q);
      expect(xs.length).toBe(31); // 30 intervals -> 31 sample columns across width
      const zs: number[] = [];
      for (const x of xs) {
        const arr = byX.get(x)!;
        expect(arr.length).toBeGreaterThanOrEqual(2); // outer & inner face vertices share x
        for (const z of arr) expect(Math.abs(z - arr[0])).toBeLessThan(0.002); // inner & outer aligned
        zs.push(arr[0]);
      }
      const meanZ = zs.reduce((s, v) => s + v, 0) / zs.length;
      let signChanges = 0;
      for (let i = 1; i < zs.length; i++) {
        if (Math.sign(zs[i] - meanZ) !== Math.sign(zs[i - 1] - meanZ)) signChanges++;
      }
      expect(signChanges).toBe(30); // 30 alternations = 15 full teeth
      const maxDev = Math.max(...zs.map((z) => Math.abs(z - meanZ)));
      expect(maxDev).toBeGreaterThan(0.021);
      expect(maxDev).toBeLessThan(0.027);
    }
    a.dispose();
  });
});
