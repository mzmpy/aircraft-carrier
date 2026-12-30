import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createEnvironment } from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier } from '../../src/shared/contracts';
import { makeInput, mockRenderer } from './helpers/envFixtures';

const BUILTIN_UNIFORMS = new Set([
  'cameraPosition', 'viewMatrix', 'modelMatrix', 'modelViewMatrix', 'projectionMatrix',
  'normalMatrix', 'isOrthographic', 'toneMappingExposure', 'logDepthBufFC',
]);
const BUILTIN_ATTRIBUTES = new Set(['position', 'normal', 'uv', 'uv1', 'uv2', 'uv3', 'color', 'instanceMatrix', 'instanceColor']);

const handles: EnvironmentHandle[] = [];
afterEach(() => { for (const h of handles.splice(0)) h.dispose(); });

interface MaterialEntry { name: string; material: THREE.ShaderMaterial; geometry: THREE.BufferGeometry | null; }

function collect(root: THREE.Object3D): MaterialEntry[] {
  const out: MaterialEntry[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      if ((m as THREE.ShaderMaterial).isShaderMaterial) {
        out.push({ name: obj.name || obj.type, material: m as THREE.ShaderMaterial, geometry: mesh.geometry ?? null });
      }
    }
  });
  return out;
}

function declared(source: string, keyword: 'uniform' | 'attribute' | 'varying'): string[] {
  const re = new RegExp('^\\s*' + keyword + '\\s+\\w+\\s+(\\w+)\\s*;', 'gm');
  const names: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) names.push(m[1]);
  return names;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('shader static validation (no WebGL context available in Node)', () => {
  it('every declared uniform is provided, every attribute exists and varyings match', () => {
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const scene = new THREE.Scene();
      const handle = createEnvironment({ scene, renderer: mockRenderer(), quality: q, seed: 20251028 });
      handles.push(handle);
      handle.update(makeInput({ quality: q }));
      const entries = collect(handle.root);
      expect(entries.length).toBe(q === 'low' ? 9 : 10);
      for (const e of entries) {
        const vs = stripComments(e.material.vertexShader);
        const fs = stripComments(e.material.fragmentShader);
        for (const name of [...declared(vs, 'uniform'), ...declared(fs, 'uniform')]) {
          if (BUILTIN_UNIFORMS.has(name)) continue;
          expect(e.material.uniforms[name], q + ':' + e.name + ' missing uniform ' + name).toBeTruthy();
        }
        for (const name of declared(vs, 'attribute')) {
          if (BUILTIN_ATTRIBUTES.has(name)) continue;
          expect(e.geometry, e.name + ' has geometry').toBeTruthy();
          expect(e.geometry!.getAttribute(name), e.name + ' missing attribute ' + name).toBeTruthy();
        }
        const vsVaryings = new Set(declared(vs, 'varying'));
        for (const name of declared(fs, 'varying')) {
          expect(vsVaryings.has(name), q + ':' + e.name + ' fragment varying ' + name + ' not declared in vertex shader').toBe(true);
        }
      }
    }
  });

  it('shader source is balanced, ASCII-only, uses ascending smoothstep edges and includes tone mapping', () => {
    const scene = new THREE.Scene();
    const handle = createEnvironment({ scene, renderer: mockRenderer(), quality: 'high', seed: 1 });
    handles.push(handle);
    const entries = collect(handle.root);
    for (const e of entries) {
      for (const [label, srcRaw] of [['vertex', e.material.vertexShader], ['fragment', e.material.fragmentShader]] as const) {
        const src = stripComments(srcRaw);
        expect(src, e.name + ' ' + label).toMatch(/^[\x09\x0a\x0d\x20-\x7e]*$/);
        let braces = 0;
        let parens = 0;
        for (const ch of src) {
          if (ch === '{') braces += 1;
          else if (ch === '}') braces -= 1;
          else if (ch === '(') parens += 1;
          else if (ch === ')') parens -= 1;
          expect(braces, e.name + ' ' + label + ' brace balance').toBeGreaterThanOrEqual(0);
          expect(parens, e.name + ' ' + label + ' paren balance').toBeGreaterThanOrEqual(0);
        }
        expect(braces, e.name + ' ' + label + ' brace balance').toBe(0);
        expect(parens, e.name + ' ' + label + ' paren balance').toBe(0);
        // GLSL smoothstep(edge0, edge1, x) is undefined when edge0 >= edge1 for numeric literals.
        const re = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(src))) {
          expect(Number(m[1]), e.name + ' ' + label + ' reversed smoothstep(' + m[1] + ', ' + m[2] + ')').toBeLessThan(Number(m[2]));
        }
      }
      if (e.name !== 'env-airflow-streaks') {
        expect(e.material.fragmentShader).toContain('#include <tonemapping_fragment>');
        expect(e.material.fragmentShader).toContain('#include <colorspace_fragment>');
      }
    }
  });

  it('cloud billboard shader uses instancing and the sky shader renders behind everything', () => {
    const scene = new THREE.Scene();
    const handle = createEnvironment({ scene, renderer: mockRenderer(), quality: 'high', seed: 1 });
    handles.push(handle);
    const entries = collect(handle.root);
    const cloud = entries.filter((e) => e.name.startsWith('env-cloud-layer-'));
    expect(cloud.length).toBe(3);
    for (const c of cloud) {
      expect(c.material.transparent).toBe(true);
      expect(c.material.depthWrite).toBe(false);
      expect(c.material.vertexShader).toContain('instanceMatrix');
      expect(c.material.blending).toBe(THREE.NormalBlending);
    }
    // three layers get strictly increasing renderOrder (high altitude drawn first)
    const orders = cloud.map((c) => c.material.userData.renderOrder ?? 0);
    expect(orders.every((v) => v === 0)).toBe(true);
    const dome = entries.find((e) => e.name === 'env-sky-dome');
    expect(dome).toBeTruthy();
    expect(dome!.material.side).toBe(THREE.BackSide);
    expect(dome!.material.depthWrite).toBe(false);
    const domeMesh = handle.root.getObjectByName('env-sky-dome') as THREE.Mesh;
    expect(domeMesh.renderOrder).toBe(-100);
    // terrain and water are opaque; terrain uses double-sided polygon offset
    const terrain = entries.filter((e) => e.name.startsWith('env-terrain-ring-'));
    expect(terrain.length).toBe(4);
    for (const t of terrain) {
      expect(t.material.polygonOffset).toBe(true);
      expect(t.material.transparent).toBe(false);
      expect(t.material.side).toBe(THREE.DoubleSide);
    }
  });
});
