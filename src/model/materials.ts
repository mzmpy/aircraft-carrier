import * as THREE from 'three';
import { EVIDENCE_GRADE_COLORS } from '../shared/contracts';
import type { EvidenceGrade, EvidenceOverlayMode, FinishVariant } from '../shared/contracts';
import type { ProceduralTextureSet } from './textures';

export interface MaterialSet {
  skin: THREE.MeshStandardMaterial;
  radome: THREE.MeshStandardMaterial;
  conformal: THREE.MeshStandardMaterial;
  canopyGlass: THREE.MeshPhysicalMaterial;
  interior: THREE.MeshStandardMaterial;
  gearMetal: THREE.MeshStandardMaterial;
  nozzleMetal: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  eo: THREE.MeshStandardMaterial;
  rf: THREE.MeshStandardMaterial;
  probe: THREE.MeshStandardMaterial;
  navRed: THREE.MeshStandardMaterial;
  navGreen: THREE.MeshStandardMaterial;
  strobe: THREE.MeshStandardMaterial;
  decal: THREE.MeshStandardMaterial;
  plume: THREE.ShaderMaterial;
  allStandard: THREE.MeshStandardMaterial[];
  allMaterials: THREE.Material[];
}

const PLUME_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const PLUME_FRAG = /* glsl */ `
uniform float uThrottle;
uniform float uAB;
uniform float uGlow;
varying vec2 vUv;
void main() {
  float v = clamp(vUv.y, 0.0, 1.0);
  float core = pow(1.0 - v, 1.55);
  float rings = pow(max(0.0, sin(v * 25.1327 - 0.6)), 10.0) * exp(-v * 2.4) * uAB;
  float env = smoothstep(0.0, 0.06, v) * (0.55 + 0.45 * core);
  vec3 dryCol = mix(vec3(1.0, 0.72, 0.42), vec3(0.38, 0.62, 1.0), v * 1.2);
  vec3 abCol = mix(vec3(0.85, 0.95, 1.0), vec3(0.36, 0.62, 1.0), smoothstep(0.0, 0.65, v));
  vec3 col = mix(dryCol, abCol, clamp(uAB * 1.3, 0.0, 1.0));
  float drive = 0.10 * uThrottle + 0.28 * uAB;
  float alpha = (env * drive + rings * 0.22 * uAB) * uGlow * pow(1.0 - v, 0.65);
  gl_FragColor = vec4(col * (0.85 + rings * 1.4), clamp(alpha, 0.0, 0.65));
}
`;

export function createMaterials(tex: ProceduralTextureSet): MaterialSet {
  const skin = new THREE.MeshStandardMaterial({
    name: 'skin-ram', color: '#474E51', roughness: 0.8, metalness: 0.14,
    map: tex.skinAlbedo, roughnessMap: tex.skinRoughness, normalMap: tex.skinNormal,
    normalScale: new THREE.Vector2(0.32, 0.32), vertexColors: true,
  });
  tex.skinAlbedo.repeat.set(1, 1);
  const radome = new THREE.MeshStandardMaterial({
    name: 'radome-panel', color: '#50575A', roughness: 0.74, metalness: 0.08,
    map: tex.skinAlbedo, normalMap: tex.skinNormal, normalScale: new THREE.Vector2(0.2, 0.2),
    vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const conformal = new THREE.MeshStandardMaterial({
    name: 'conformal-panel', color: '#4F575A', roughness: 0.68, metalness: 0.1,
    map: tex.skinAlbedo, normalMap: tex.skinNormal, normalScale: new THREE.Vector2(0.2, 0.2),
    vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const canopyGlass = new THREE.MeshPhysicalMaterial({
    name: 'canopy-glass', color: '#AABDC4', roughness: 0.1, metalness: 0.08,
    transparent: true, opacity: 0.32, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.08,
    side: THREE.DoubleSide, envMapIntensity: 1.35,
  });
  const interior = new THREE.MeshStandardMaterial({
    name: 'cockpit-interior', color: '#C2CBCE', roughness: 0.46, metalness: 0.15, vertexColors: true,
  });
  const gearMetal = new THREE.MeshStandardMaterial({
    name: 'gear-metal', color: '#C7CFD2', roughness: 0.42, metalness: 0.58, vertexColors: true,
  });
  const nozzleMetal = new THREE.MeshStandardMaterial({
    name: 'nozzle-titanium', color: '#8E9396', roughness: 0.4, metalness: 0.62, vertexColors: true,
    side: THREE.DoubleSide,
  });
  const tire = new THREE.MeshStandardMaterial({
    name: 'tire-rubber', color: '#202426', roughness: 0.88, metalness: 0.04,
  });
  const eo = new THREE.MeshStandardMaterial({
    name: 'eo-gold-aperture', color: '#B88A44', roughness: 0.18, metalness: 0.88,
    vertexColors: true, envMapIntensity: 1.5,
  });
  const rf = new THREE.MeshStandardMaterial({
    name: 'rf-matte-aperture', color: '#252A2C', roughness: 0.88, metalness: 0.05, vertexColors: true,
  });
  const probe = new THREE.MeshStandardMaterial({
    name: 'pitot-alloy', color: '#BFC8CC', roughness: 0.3, metalness: 0.82,
  });
  const navRed = new THREE.MeshStandardMaterial({
    name: 'nav-port-red', color: '#5C1F1C', emissive: '#E0483E', emissiveIntensity: 1.5, roughness: 0.25,
  });
  const navGreen = new THREE.MeshStandardMaterial({
    name: 'nav-starboard-green', color: '#1E5434', emissive: '#45D47A', emissiveIntensity: 1.4, roughness: 0.25,
  });
  const strobe = new THREE.MeshStandardMaterial({
    name: 'formation-light-strip', color: '#6E746E', emissive: '#D8EFE2', emissiveIntensity: 0.9, roughness: 0.3,
  });
  const decal = new THREE.MeshStandardMaterial({
    name: 'procedural-markings', map: tex.markingAtlas, transparent: true, opacity: 0.88,
    roughness: 0.72, metalness: 0.05, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const plume = new THREE.ShaderMaterial({
    name: 'tvc-plume-additive',
    uniforms: { uThrottle: { value: 0.5 }, uAB: { value: 0 }, uGlow: { value: 1 } },
    vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const allStandard = [skin, radome, conformal, interior, gearMetal, nozzleMetal, tire, eo, rf, probe, navRed, navGreen, strobe, decal];
  return {
    skin, radome, conformal, canopyGlass, interior, gearMetal, nozzleMetal, tire, eo, rf, probe,
    navRed, navGreen, strobe, decal, plume, allStandard,
    allMaterials: [...allStandard, canopyGlass, plume],
  };
}

export class MaterialController {
  readonly mats: MaterialSet;
  private readonly overlayCache = new Map<string, THREE.Material>();
  private readonly baseMaterials = new Map<THREE.Mesh, THREE.Material>();
  private readonly liveMaterials: Set<THREE.Material>;
  private wireframe = false;
  private overlayMode: EvidenceOverlayMode = 'off';
  private finish: FinishVariant = 'p2-baseline';

  constructor(mats: MaterialSet, liveMaterials: Set<THREE.Material>) {
    this.mats = mats;
    this.liveMaterials = liveMaterials;
    for (const m of mats.allMaterials) liveMaterials.add(m);
  }

  setFinish(variant: FinishVariant): void {
    this.finish = variant;
    const study = variant === 'conformal-study';
    this.mats.skin.color.set(study ? '#4D5558' : '#474E51');
    this.mats.radome.color.set(study ? '#737C7F' : '#50575A');
    this.mats.conformal.color.set(study ? '#5E676A' : '#4F575A');
  }

  getFinish(): FinishVariant { return this.finish; }

  setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    for (const m of this.allMaterialsInclCache()) {
      if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = enabled;
    }
  }

  getWireframe(): boolean { return this.wireframe; }

  setLights(on: boolean): void {
    this.mats.navRed.emissiveIntensity = on ? 1.5 : 0;
    this.mats.navGreen.emissiveIntensity = on ? 1.4 : 0;
    this.mats.strobe.emissiveIntensity = on ? 0.9 : 0.05;
  }

  /** Swap per-mesh materials to prebuilt grade-emissive variants (originals untouched). */
  applyOverlay(meshes: readonly THREE.Mesh[], mode: EvidenceOverlayMode): void {
    this.overlayMode = mode;
    for (const mesh of meshes) {
      if (Array.isArray(mesh.material)) continue;
      let orig = this.baseMaterials.get(mesh);
      if (!orig) { orig = mesh.material; this.baseMaterials.set(mesh, orig); }
      if (mode === 'off') {
        mesh.material = orig;
        continue;
      }
      if (mesh.userData.skipOverlay) { mesh.material = orig; continue; }
      const grade = (mesh.userData.evidenceGrade as EvidenceGrade | undefined) ?? 'C';
      const key = `${orig.uuid}:${grade}`;
      let variant = this.overlayCache.get(key);
      if (!variant) {
        const clone = orig.clone() as THREE.MeshStandardMaterial;
        clone.name = `${orig.name || 'mat'}-ev-${grade}`;
        if ('emissive' in clone && clone.emissive) {
          clone.emissive = new THREE.Color(EVIDENCE_GRADE_COLORS[grade]);
          clone.emissiveIntensity = 0.24;
          clone.emissiveMap = null;
        }
        if (clone.transparent && clone.opacity < 0.95) {
          // Keep canopy transparency readable under lens.
          clone.opacity = Math.max(clone.opacity, 0.55);
        }
        if (this.wireframe && 'wireframe' in clone) clone.wireframe = this.wireframe;
        variant = clone;
        this.overlayCache.set(key, clone);
        this.liveMaterials.add(clone);
      }
      mesh.material = variant;
    }
  }

  getOverlayMode(): EvidenceOverlayMode { return this.overlayMode; }

  disposeAll(): void {
    for (const m of this.liveMaterials) m.dispose();
    this.liveMaterials.clear();
    this.overlayCache.clear();
    this.baseMaterials.clear();
  }

  private allMaterialsInclCache(): MaterialIterable {
    return this.liveMaterials;
  }
}

type MaterialIterable = Iterable<THREE.Material>;
