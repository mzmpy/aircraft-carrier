import * as THREE from 'three';
import { clamp, hash2i, smoothNoise2 } from './mathUtils';

export interface ProceduralTextureSet {
  skinAlbedo: THREE.DataTexture;
  skinNormal: THREE.DataTexture;
  skinRoughness: THREE.DataTexture;
  markingAtlas: THREE.DataTexture;
  all: THREE.DataTexture[];
}

function makeDataTex(data: Uint8Array, size: number, srgb: boolean, repeat: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function blendPixel(buf: Uint8Array, size: number, x: number, y: number, r: number, g: number, b: number, a: number): void {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= size || yi >= size || a <= 0) return;
  const i = (yi * size + xi) * 4;
  const da = buf[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0) return;
  buf[i] = Math.round((r * a + buf[i] * da * (1 - a)) / outA);
  buf[i + 1] = Math.round((g * a + buf[i + 1] * da * (1 - a)) / outA);
  buf[i + 2] = Math.round((b * a + buf[i + 2] * da * (1 - a)) / outA);
  buf[i + 3] = Math.round(outA * 255);
}

function drawSegment(buf: Uint8Array, size: number, x0: number, y0: number, x1: number, y1: number, hw: number, c: readonly [number, number, number, number]): void {
  const minX = Math.floor(Math.min(x0, x1) - hw - 2), maxX = Math.ceil(Math.max(x0, x1) + hw + 2);
  const minY = Math.floor(Math.min(y0, y1) - hw - 2), maxY = Math.ceil(Math.max(y0, y1) + hw + 2);
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = clamp(((x - x0) * dx + (y - y0) * dy) / len2, 0, 1);
      const px = x0 + t * dx, py = y0 + t * dy;
      const d = Math.hypot(x - px, y - py);
      const cov = clamp(hw + 0.6 - d, 0, 1);
      if (cov > 0) blendPixel(buf, size, x, y, c[0], c[1], c[2], c[3] * cov);
    }
  }
}

function drawPolyline(buf: Uint8Array, size: number, pts: readonly [number, number][], hw: number, c: readonly [number, number, number, number], closed = false): void {
  for (let i = 0; i < pts.length - 1; i++) drawSegment(buf, size, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], hw, c);
  if (closed && pts.length > 2) drawSegment(buf, size, pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], hw, c);
}

function fillPolygon(buf: Uint8Array, size: number, pts: readonly [number, number][], c: readonly [number, number, number, number]): void {
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(size - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y + 0.5) !== (yj > y + 0.5)) xs.push(xi + ((y + 0.5 - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(size - 1, Math.floor(xs[k + 1] - 0.5)); x++) {
        blendPixel(buf, size, x, y, c[0], c[1], c[2], c[3]);
      }
    }
  }
}

export function createProceduralTextures(seed: number, quality: 'low' | 'medium' | 'high'): ProceduralTextureSet {
  const s = seed | 0;
  // 1. Skin albedo multiplier + faint edge-aligned generic panel seams (no rivet noise).
  void quality;
  const n = 256;
  const albedo = new Uint8Array(n * n * 4);
  const heights = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n;
      const grain = (hash2i(x, y, s) - 0.5) * 0.028 + (smoothNoise2(x * 0.06, y * 0.06, s + 7) - 0.5) * 0.035;
      // Faint panel seam lines at low contrast aligned to UV grid.
      const uLine = Math.min(Math.abs(((u * 8) % 1) - 0.5), 0.5) ;
      const vLine = Math.min(Math.abs(((v * 6) % 1) - 0.5), 0.5);
      const du = Math.min(uLine, 0.5 - uLine);
      const dv = Math.min(vLine, 0.5 - vLine);
      const seamU = Math.min(Math.abs(u * 8 - Math.round(u * 8)), 1);
      const seamV = Math.min(Math.abs(v * 6 - Math.round(v * 6)), 1);
      void du; void dv;
      const seam = (seamU < 0.022 ? 1 - seamU / 0.022 : 0) + (seamV < 0.02 ? 0.8 - seamV * 40 : 0);
      const val = clamp(0.965 + grain - seam * 0.035, 0.86, 1);
      const byte = Math.round(val * 255);
      const idx = y * n + x;
      heights[idx] = grain * 0.4 - Math.min(0.5, seam) * 0.6;
      albedo[idx * 4] = byte; albedo[idx * 4 + 1] = byte; albedo[idx * 4 + 2] = byte; albedo[idx * 4 + 3] = 255;
    }
  }
  const skinAlbedo = makeDataTex(albedo, n, true, true);

  // 2. Subtle skin normal map from micro-grain height field (keeps large loft facets clean).
  const normal = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const hL = heights[y * n + ((x - 1 + n) % n)], hR = heights[y * n + ((x + 1) % n)];
      const hD = heights[((y - 1 + n) % n) * n + x], hU = heights[((y + 1) % n) * n + x];
      const nx = -(hR - hL) * 0.9, ny = -(hU - hD) * 0.9, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * n + x) * 4;
      normal[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }
  const skinNormal = makeDataTex(normal, n, false, true);

  // 3. Roughness variation (multiplied by material.roughness).
  const rn = 128;
  const rough = new Uint8Array(rn * rn * 4);
  for (let y = 0; y < rn; y++) {
    for (let x = 0; x < rn; x++) {
      const v = clamp(0.92 + (smoothNoise2(x * 0.08, y * 0.08, s + 31) - 0.5) * 0.18 + (hash2i(x, y, s + 5) - 0.5) * 0.05, 0.78, 1.0);
      const i = (y * rn + x) * 4;
      rough[i] = Math.round(v * 255); rough[i + 1] = Math.round(v * 255); rough[i + 2] = Math.round(v * 255); rough[i + 3] = 255;
    }
  }
  const skinRoughness = makeDataTex(rough, rn, false, true);

  // 4. Restrained marking atlas (512x512, 4 quadrants, transparent).
  const ms = 512;
  const mark = new Uint8Array(ms * ms * 4);
  // Q0: '36' low-visibility stencil (front fuselage numbers; remaining digits intentionally omitted).
  const stencil: [number, number, number, number] = [36, 42, 44, 0.78];
  // Digit 3 in box x=36..82, y=48..168
  const d3: [number, number][] = [[42, 52], [78, 52], [78, 108], [50, 108]];
  drawPolyline(mark, ms, d3, 6.5, stencil);
  drawPolyline(mark, ms, [[50, 108], [78, 108], [78, 164], [42, 164]], 6.5, stencil);
  // Digit 6 in box x=104..150, y=48..168
  drawPolyline(mark, ms, [[146, 52], [112, 52], [112, 164], [146, 164], [146, 108], [112, 108]], 6.5, stencil);
  // Small technical data bars beside digits
  drawPolyline(mark, ms, [[176, 60], [226, 60]], 3, [42, 48, 50, 0.55]);
  drawPolyline(mark, ms, [[176, 78], [214, 78]], 3, [42, 48, 50, 0.5]);
  drawPolyline(mark, ms, [[176, 96], [220, 96]], 3, [42, 48, 50, 0.5]);

  // Q1 (u 0.5..1, y 0..256): subdued low-visibility star-and-bar national marking (illustrative placement).
  const starCx = 384, starCy = 128, starOuter = 46, starInner = 19;
  const starPts: [number, number][] = [];
  for (let k = 0; k < 10; k++) {
    const ang = -Math.PI / 2 + (k * Math.PI) / 5;
    const r = k % 2 === 0 ? starOuter : starInner;
    starPts.push([starCx + Math.cos(ang) * r, starCy + Math.sin(ang) * r]);
  }
  // Darker keyline outline then muted red fill (low-vis tone, no bright yellow).
  const outlinePts = starPts.map(([x, y]) => [starCx + (x - starCx) * 1.12, starCy + (y - starCy) * 1.12] as [number, number]);
  fillPolygon(mark, ms, outlinePts, [38, 42, 44, 0.72]);
  fillPolygon(mark, ms, starPts, [116, 54, 52, 0.78]);
  for (const [bx0, bx1] of [[280, 320], [448, 488]] as const) {
    const bar: [number, number][] = [[bx0, 112], [bx1, 112], [bx1, 144], [bx0, 144]];
    fillPolygon(mark, ms, bar, [38, 42, 44, 0.72]);
    const inner: [number, number][] = [[bx0 + 2, 116], [bx1 - 2, 116], [bx1 - 2, 140], [bx0 + 2, 140]];
    fillPolygon(mark, ms, inner, [116, 54, 52, 0.78]);
  }

  // Q2 (x 0..256, y 256..512): intake warning chevron + rescue/service stencil marks (low contrast).
  const warn: [number, number, number, number] = [138, 112, 68, 0.66];
  drawPolyline(mark, ms, [[28, 372], [58, 316], [88, 372]], 4.5, warn, true);
  drawPolyline(mark, ms, [[108, 330], [164, 330]], 4, warn);
  drawPolyline(mark, ms, [[108, 346], [150, 346]], 3, [45, 51, 53, 0.62]);
  drawPolyline(mark, ms, [[108, 360], [158, 360]], 3, [45, 51, 53, 0.62]);

  // Q3 (x 256..512, y 256..512): formation / technical stencil bars.
  const tech: [number, number, number, number] = [128, 138, 136, 0.52];
  drawPolyline(mark, ms, [[292, 324], [388, 324]], 3, tech);
  drawPolyline(mark, ms, [[292, 340], [362, 340]], 3, tech);
  drawPolyline(mark, ms, [[292, 356], [398, 356]], 3, tech);
  drawPolyline(mark, ms, [[420, 316], [420, 368]], 2.5, tech);
  drawPolyline(mark, ms, [[404, 342], [436, 342]], 2.5, tech);

  const markingAtlas = makeDataTex(mark, ms, true, false);
  return { skinAlbedo, skinNormal, skinRoughness, markingAtlas, all: [skinAlbedo, skinNormal, skinRoughness, markingAtlas] };
}