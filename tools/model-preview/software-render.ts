import * as THREE from 'three';
import { deflateSync } from 'node:zlib';
import { createAircraft } from '../../src/model/index';
import { DEFAULT_AIRCRAFT_VISUAL } from '../../src/shared/contracts';
import type { AircraftHandles, AircraftVisualState } from '../../src/shared/contracts';

// Deterministic pure-CPU z-buffer + sun shadow-map renderer for the exact Three.js airframe.
// Used for evidence renders on hosts where sandbox IPC (Mojo named pipes) prevents Chrome launch.

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}
export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) { raw[y * stride] = 0; raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1); }
  const compressed = deflateSync(raw, { level: 6 });
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false); dv.setUint32(4, height, false);
  ihdr[8] = 8; ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk('IHDR', ihdr), c2 = pngChunk('IDAT', compressed), c3 = pngChunk('IEND', new Uint8Array(0));
  const total = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  for (const part of [sig, c1, c2, c3]) { total.set(part, off); off += part.length; }
  return total;
}

interface SV { x: number; y: number; z: number; iz: number; r: number; g: number; b: number; a: number }
interface Batch { tris: SV[][]; alpha: number; additive: boolean; depthWrite: boolean; bias: number }

function clipNear(poly: SV[], nearZ: number): SV[] {
  // Keep points with view z <= -nearZ (z negative).
  const out: SV[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const inA = a.z <= -nearZ, inB = b.z <= -nearZ;
    if (inA) out.push(a);
    if (inA !== inB) {
      const t = (-nearZ - a.z) / (b.z - a.z);
      out.push({
        x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: -nearZ, iz: 1 / nearZ,
        r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: a.a,
      });
    }
  }
  return out;
}

export interface SoftwareRenderOptions {
  width?: number;
  height?: number;
  includeNames?: string[];
}

export function maskToAscii(mask: Uint8Array, w: number, h: number, cols = 108, rows = 34): string {
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * w) / cols), x1 = Math.floor(((c + 1) * w) / cols);
      const y0 = Math.floor((r * h) / rows), y1 = Math.floor(((r + 1) * h) / rows);
      let hit = 0, total = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { total++; if (mask[y * w + x]) hit++; }
      const f = hit / Math.max(1, total);
      line += f > 0.62 ? '#' : f > 0.28 ? '+' : f > 0.06 ? '.' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function renderSoftwareShots(opts: SoftwareRenderOptions = {}) {
  const W = opts.width ?? 1280, H = opts.height ?? 860;
  const aircraft: AircraftHandles = createAircraft({ quality: 'high' });
  const sunDir = new THREE.Vector3(-0.46, 0.80, -0.40).normalize();
  const rimDir = new THREE.Vector3(0.62, 0.40, 0.66).normalize();
  const SM = 1024;
  const shadowDepth = new Float32Array(SM * SM);
  const groundY = -aircraft.config.geometry.cgHeightAboveGroundM;
  const sCam = new THREE.OrthographicCamera(-16.5, 16.5, 16.5, -16.5, 1, 95);
  sCam.position.copy(sunDir).multiplyScalar(38);
  sCam.lookAt(0, 0, 0);
  sCam.updateMatrixWorld(true); sCam.updateProjectionMatrix();
  const sVP = new THREE.Matrix4().multiplyMatrices(sCam.projectionMatrix, sCam.matrixWorldInverse);

  const neutral = { throttle01: 0, afterburner01: 0, gearPosition01: 1, canopyOpen01: 0, tvcPitchDeg: 0, tvcYawDeg: 0 };
  const airbrakeSurfaces: AircraftVisualState['surfacesDeg'] = {
    'elv-l-1': 0, 'elv-l-2': 0, 'elv-l-3': 0, 'elv-l-4': 0,
    'elv-r-1': 0, 'elv-r-2': 0, 'elv-r-3': 0, 'elv-r-4': 0,
    'sbr-l-up': 45, 'sbr-l-lo': 45, 'sbr-r-up': 45, 'sbr-r-lo': 45,
    'ctr-1': 0, 'ctr-2': 0, 'ctr-3': 0, 'ctr-4': 0, 'ctr-5': 0,
  };
  type ShotT = { name: string; pos: [number, number, number]; target: [number, number, number]; up?: [number, number, number]; ground: boolean; patch: Partial<AircraftVisualState> };
  const allShots: ShotT[] = [
    { name: 'front', pos: [0, 1.0, -26], target: [0, -0.35, -1.5], ground: true, patch: neutral },
    { name: 'top', pos: [0, 37, 0.76], target: [0, 0, 0.76], up: [0, 0, -1], ground: false, patch: { ...neutral, gearPosition01: 0 } },
    { name: 'rear-quarter', pos: [16.5, 6.8, 22.5], target: [0, 0.3, 1.5], ground: false, patch: { ...neutral } },
    { name: 'front-quarter', pos: [-15.5, 6.2, -20.5], target: [0, 0.1, -1.2], ground: false, patch: { ...neutral } },
    { name: 'rear', pos: [0, 2.2, 22.5], target: [0, 0.2, 3], ground: false, patch: { ...neutral } },
    { name: 'side', pos: [26, 1.4, 0.7], target: [0, 0, 0.7], ground: true, patch: { ...neutral } },
    { name: 'm6-airbrake', pos: [16, 5.4, 21], target: [0, 0.2, 2], ground: false, patch: { ...neutral, throttle01: 0.4, surfacesDeg: airbrakeSurfaces } },
    { name: 'canopy-closeup', pos: [-3.9, 3.1, -9.2], target: [0, 0.7, -5.15], ground: false, patch: { ...neutral } },
    { name: 'canopy-open', pos: [-4.6, 3.6, -9.4], target: [0, 1.05, -5.0], ground: false, patch: { ...neutral, canopyOpen01: 1 } },
    { name: 'nozzle-closeup', pos: [5.2, 2.5, 16.5], target: [0.2, 0.2, 9.3], ground: false, patch: { ...neutral } },
    { name: 'gear-closeup', pos: [-8.6, -1.55, -2.7], target: [-2.95, -1.35, 2.2], ground: true, patch: { ...neutral } },
    { name: 'underside', pos: [-10.5, -9.5, -12.5], target: [0, -0.3, 0], ground: false, patch: { ...neutral } },
  ];
  const shots = allShots.filter((s) => !opts.includeNames || opts.includeNames.includes(s.name));

  const results: { name: string; png: Uint8Array; ascii: string; stats: ReturnType<AircraftHandles['getStats']>; ms: number }[] = [];
  const toneMap = (v: number) => {
    // ACES-like filmic curve approximation in linear space.
    const x = Math.max(0, v) * 1.05;
    const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    const c = Math.min(1, Math.max(0, y));
    return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
  };

  for (const shot of shots) {
    const t0 = Date.now();
    aircraft.applyVisualState({
      ...structuredClone(DEFAULT_AIRCRAFT_VISUAL), ...shot.patch,
      surfacesDeg: { ...DEFAULT_AIRCRAFT_VISUAL.surfacesDeg, ...(shot.patch?.surfacesDeg ?? {}) },
    });
    aircraft.root.updateMatrixWorld(true);
    const stats = aircraft.getStats();

    const cam = new THREE.PerspectiveCamera(34, W / H, 0.06, 300);
    cam.up.set(...(shot.up ?? [0, 1, 0]));
    cam.position.set(...shot.pos);
    cam.lookAt(new THREE.Vector3(...shot.target));
    cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    // 1. Build shadow map (world triangles).
    shadowDepth.fill(Infinity);
    aircraft.root.traverseVisible((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || m.userData.excludeFromStructuralBounds) return;
      if ((m.material as THREE.Material).transparent) return;
      const pos = m.geometry.getAttribute('position'); const idx = m.geometry.index;
      const n = idx ? idx.count : pos.count;
      const pS: [number, number, number][] = new Array(n);
      for (let i = 0; i < n; i++) {
        const vi = idx ? idx.getX(i) : i;
        const v = new THREE.Vector4(pos.getX(vi), pos.getY(vi), pos.getZ(vi), 1).applyMatrix4(m.matrixWorld).applyMatrix4(sVP);
        pS[i] = [(v.x * 0.5 + 0.5) * SM, (0.5 - v.y * 0.5) * SM, v.z];
      }
      for (let t = 0; t < n; t += 3) {
        const a = pS[t], b = pS[t + 1], c = pS[t + 2];
        const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(SM - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
        const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(SM - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
        const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        if (Math.abs(den) < 1e-9) continue;
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const x = px + 0.5, y = py + 0.5;
            const w0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den;
            const w1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
            const ii = py * SM + px;
            if (z < shadowDepth[ii]) shadowDepth[ii] = z;
          }
        }
      }
    });
    const sampleShadow = (wx: number, wy: number, wz: number): number => {
      const v = new THREE.Vector4(wx, wy, wz, 1).applyMatrix4(sVP);
      const sx = Math.round((v.x * 0.5 + 0.5) * SM), sy = Math.round((0.5 - v.y * 0.5) * SM);
      if (sx < 1 || sy < 1 || sx >= SM - 1 || sy >= SM - 1) return 1;
      // 4-tap PCF for soft penumbra
      let lit = 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const d = shadowDepth[(sy + oy) * SM + (sx + ox)];
        lit += (v.z - d <= 0.0012 ? 1 : 0); // ~0.11 m world bias so 0.22 m nozzle cavities self-shadow
      }
      return 0.36 + 0.64 * (lit / 4);
    };

    // 2. Background: sky gradient + optional dry-lake ground plane with ground shadowing.
    const rgba = new Uint8Array(W * H * 4);
    const mask = new Uint8Array(W * H);
    const depth = new Float32Array(W * H); // stores iz = 1/-viewZ; larger is closer
    depth.fill(0);
    const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
    const aspect = W / H;
    const camRot = new THREE.Matrix3().setFromMatrix4(cam.matrixWorld);
    for (let y = 0; y < H; y++) {
      const ndcY = 1 - ((y + 0.5) / H) * 2;
      const skyT = Math.min(1, Math.max(0, ndcY * 0.7 + 0.35));
      for (let x = 0; x < W; x++) {
        const i4 = (y * W + x) * 4;
        let lr = 0.10 + skyT * 0.22, lg = 0.16 + skyT * 0.26, lb = 0.24 + skyT * 0.28;
        if (shot.ground) {
          const dirView = new THREE.Vector3(((x + 0.5) / W * 2 - 1) * tanHalf * aspect, ndcY * tanHalf, -1).normalize();
          const dirWorld = dirView.clone().applyMatrix3(camRot).normalize();
          if (dirWorld.y < -0.0008) {
            const tHit = (groundY - cam.position.y) / dirWorld.y;
            if (tHit > 0) {
              const hx = cam.position.x + dirWorld.x * tHit, hz = cam.position.z + dirWorld.z * tHit;
              const sh = sampleShadow(hx, groundY, hz);
              const gridX = Math.abs(((hx / 2) % 1 + 1) % 1 - 0.5), gridZ = Math.abs(((hz / 2) % 1 + 1) % 1 - 0.5);
              const line = gridX > 0.482 || gridZ > 0.482 ? 0.93 : 1;
              const distFade = Math.exp(-tHit / 95);
              const gr = 0.46 * sh * line, gg = 0.43 * sh * line, gb = 0.36 * sh * line;
              lr = gr * distFade + lr * (1 - distFade) * 0.9; lg = gg * distFade + lg * (1 - distFade) * 0.9; lb = gb * distFade + lb * (1 - distFade) * 0.9;
              // Depth of ground point in camera view space.
              const hitView = new THREE.Vector3(hx, groundY, hz).applyMatrix4(cam.matrixWorldInverse);
              depth[y * W + x] = -1 / hitView.z;
            }
          }
        }
        rgba[i4] = toneMap(lr); rgba[i4 + 1] = toneMap(lg); rgba[i4 + 2] = toneMap(lb); rgba[i4 + 3] = 255;
      }
    }

    // 3. Collect triangle batches in view space (lit per vertex).
    const opaque: Batch = { tris: [], alpha: 1, additive: false, depthWrite: true, bias: 0 };
    const transparent: Batch[] = [];
    aircraft.root.traverseVisible((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const geom = m.geometry;
      const pos = geom.getAttribute('position'); const nrm = geom.getAttribute('normal'); const col = geom.getAttribute('color');
      if (!pos) return;
      const idx = geom.index;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      const isPlume = Boolean((mat as unknown as { isShaderMaterial?: boolean }).isShaderMaterial);
      const isGlass = mat.transparent && !isPlume;
      const baseC = mat.color ? mat.color.clone() : new THREE.Color('#9aa2a8');
      const metalness = isPlume ? 0 : (mat.metalness ?? 0.1);
      const roughness = isPlume ? 0.5 : (mat.roughness ?? 0.65);
      const emissive = mat.emissive ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 0) : new THREE.Color(0, 0, 0);
      const viewMesh = new THREE.Matrix4().multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld);
      const normMat = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
      const count = idx ? idx.count : pos.count;
      const worldPts: THREE.Vector3[] = new Array(count);
      const viewPts: THREE.Vector3[] = new Array(count);
      const colors: [number, number, number][] = new Array(count);
      for (let i = 0; i < count; i++) {
        const vi = idx ? idx.getX(i) : i;
        const wp = new THREE.Vector3(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(m.matrixWorld);
        const vp3 = wp.clone().applyMatrix4(cam.matrixWorldInverse);
        worldPts[i] = wp; viewPts[i] = vp3;
        const n = nrm ? new THREE.Vector3(nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)).applyMatrix3(normMat).normalize() : new THREE.Vector3(0, 1, 0);
        const viewDir = cam.position.clone().sub(wp).normalize();
        if (mat.side === THREE.DoubleSide && n.dot(viewDir) < 0) n.negate();
        const sh = isPlume || isGlass ? 1 : sampleShadow(wp.x, wp.y, wp.z);
        // PBR-like diffuse attenuation by (1 - metalness) plus metallic environment body-color reflection.
        const diffWeight = 1 - metalness * 0.88;
        const diff1 = Math.max(0, n.dot(sunDir)) * sh * 1.65 * diffWeight;
        const diff2 = Math.max(0, n.dot(rimDir)) * 0.4 * diffWeight;
        const hemi = (0.36 + 0.3 * (n.y * 0.5 + 0.5)) * diffWeight;
        const metalEnv = metalness * (0.22 + 0.38 * (n.y * 0.5 + 0.5)) * (0.55 + 0.45 * sh);
        const halfV = viewDir.clone().add(sunDir).normalize();
        const spec = Math.pow(Math.max(0, n.dot(halfV)), Math.max(4, Math.round(96 - roughness * 80))) * (0.14 + metalness * 0.8) * sh;
        const fres = Math.pow(1 - Math.max(0, n.dot(viewDir)), 4) * (isGlass ? 0.5 : metalness * 0.22);
        let cr = baseC.r, cg = baseC.g, cb = baseC.b;
        if (col) { cr *= col.getX(vi); cg *= col.getY(vi); cb *= col.getZ(vi); }
        colors[i] = [cr * (hemi + diff1 + diff2 + metalEnv) + spec + fres + emissive.r, cg * (hemi + diff1 + diff2 + metalEnv) + spec * 0.95 + fres + emissive.g, cb * (hemi + diff1 + diff2 + metalEnv) + spec * 0.9 + fres + emissive.b];
      }
      let batch: Batch = opaque;
      if (isGlass || isPlume || mat.transparent) {
        batch = { tris: [], alpha: isPlume ? 1 : (mat.opacity ?? 0.85), additive: isPlume || mat.blending === THREE.AdditiveBlending, depthWrite: false, bias: (mat.polygonOffsetFactor ?? 0) * 0.00005 };
        transparent.push(batch);
      } else if ((mat.polygonOffsetFactor ?? 0) !== 0) {
        batch = { tris: [], alpha: 1, additive: false, depthWrite: true, bias: (mat.polygonOffsetFactor ?? 0) * 0.00008 };
        batch.bias = 0.00003;
        transparent.push(batch); // drawn after main skin so decal offset never loses
      }
      for (let t = 0; t < count; t += 3) {
        const va = viewPts[t], vb = viewPts[t + 1], vc = viewPts[t + 2];
        const nView = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va));
        const centerView = new THREE.Vector3().add(va).add(vb).add(vc).multiplyScalar(1 / 3);
        if (mat.side !== THREE.DoubleSide && nView.dot(centerView) > 0) continue; // back-face away from camera
        batch.tris.push([
          { x: va.x, y: va.y, z: va.z, iz: -1 / va.z, r: colors[t][0], g: colors[t][1], b: colors[t][2], a: 1 },
          { x: vb.x, y: vb.y, z: vb.z, iz: -1 / vb.z, r: colors[t + 1][0], g: colors[t + 1][1], b: colors[t + 1][2], a: 1 },
          { x: vc.x, y: vc.y, z: vc.z, iz: -1 / vc.z, r: colors[t + 2][0], g: colors[t + 2][1], b: colors[t + 2][2], a: 1 },
        ]);
      }
      void worldPts;
    });
    // Fix front-face sign convention explicitly by testing first triangle later via normal dot view.
    // (Handled below during rasterization with screen-space area sign per batch.))
    void vp;

    const rasterBatch = (batch: Batch) => {
      for (const tri of batch.tris) {
        const clipped = clipNear(tri, 0.06);
        if (clipped.length < 3) continue;
        for (let k = 1; k + 1 < clipped.length; k++) {
          const a0 = clipped[0], b0 = clipped[k], c0 = clipped[k + 1];
          const proj = (p: SV) => {
            const iz = -1 / p.z;
            const ndcX = (p.x * iz) / (tanHalf * aspect), ndcY = (p.y * iz) / tanHalf;
            return { sx: (ndcX * 0.5 + 0.5) * W, sy: (0.5 - ndcY * 0.5) * H, iz, r: p.r, g: p.g, b: p.b };
          };
          const A = proj(a0), B = proj(b0), C = proj(c0);
          const area2 = (B.sx - A.sx) * (C.sy - A.sy) - (B.sy - A.sy) * (C.sx - A.sx);
          if (Math.abs(area2) < 1e-7) continue;
          const minX = Math.max(0, Math.floor(Math.min(A.sx, B.sx, C.sx))), maxX = Math.min(W - 1, Math.ceil(Math.max(A.sx, B.sx, C.sx)));
          const minY = Math.max(0, Math.floor(Math.min(A.sy, B.sy, C.sy))), maxY = Math.min(H - 1, Math.ceil(Math.max(A.sy, B.sy, C.sy)));
          if (minX > maxX || minY > maxY) continue;
          const invArea = 1 / area2;
          for (let py = minY; py <= maxY; py++) {
            const y = py + 0.5;
            for (let px = minX; px <= maxX; px++) {
              const x = px + 0.5;
              const w0 = ((B.sy - C.sy) * (x - C.sx) + (C.sx - B.sx) * (y - C.sy)) * invArea;
              const w1 = ((C.sy - A.sy) * (x - C.sx) + (A.sx - C.sx) * (y - C.sy)) * invArea;
              const w2 = 1 - w0 - w1;
              if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
              const iz = w0 * A.iz + w1 * B.iz + w2 * C.iz + batch.bias;
              const ii = py * W + px;
              if (iz <= depth[ii]) continue;
              mask[ii] = 1;
              const r = w0 * A.r + w1 * B.r + w2 * C.r, g = w0 * A.g + w1 * B.g + w2 * C.g, b = w0 * A.b + w1 * B.b + w2 * C.b;
              if (batch.depthWrite) {
                depth[ii] = iz;
                rgba[ii * 4] = toneMap(r); rgba[ii * 4 + 1] = toneMap(g); rgba[ii * 4 + 2] = toneMap(b);
              } else {
                if (batch.additive) {
                  const a = 0.07;
                  rgba[ii * 4] = Math.min(255, rgba[ii * 4] + toneMap(r) * a);
                  rgba[ii * 4 + 1] = Math.min(255, rgba[ii * 4 + 1] + toneMap(g) * a);
                  rgba[ii * 4 + 2] = Math.min(255, rgba[ii * 4 + 2] + toneMap(b) * a);
                } else {
                  const a = batch.alpha;
                  rgba[ii * 4] = Math.round(rgba[ii * 4] * (1 - a) + toneMap(r) * a);
                  rgba[ii * 4 + 1] = Math.round(rgba[ii * 4 + 1] * (1 - a) + toneMap(g) * a);
                  rgba[ii * 4 + 2] = Math.round(rgba[ii * 4 + 2] * (1 - a) + toneMap(b) * a);
                }
              }
            }
          }
        }
      }
    };
    rasterBatch(opaque);
    // Sort transparent batches by rough depth (all decals/panels offset use depthWrite true; glass/plume last).
    transparent.sort((a, b) => Number(b.depthWrite) - Number(a.depthWrite));
    for (const b of transparent) rasterBatch(b);

    results.push({ name: shot.name, png: encodePng(rgba, W, H), ascii: maskToAscii(mask, W, H), stats, ms: Date.now() - t0 });
  }
  const defaultState = structuredClone(DEFAULT_AIRCRAFT_VISUAL);
  aircraft.applyVisualState(defaultState);
  const tierStats: Record<string, ReturnType<AircraftHandles['getStats']>> = {};
  for (const q of ['high', 'medium', 'low'] as const) {
    aircraft.setQuality(q);
    aircraft.applyVisualState(defaultState);
    tierStats[q] = aircraft.getStats();
  }
  aircraft.setQuality('high');
  aircraft.dispose();
  return {
    shots: results,
    metadata: {
      tierStats,
      renderer: 'deterministic CPU z-buffer + PCF shadow-map rasterizer of Three.js scene graph geometry',
      width: W, height: H,
      note: 'Browser WebGL capture unavailable inside this Windows sandbox (Chrome Mojo named-pipe creation denied 0x5); tests/model/preview.html and tools/model-preview/capture.mjs provided for WebGL run.',
    },
  };
}
