// src/environment/sky.ts
// Sky dome, sun / hemisphere lights, directional shadow setup and throttled PMREM environment
// baking. Every renderer-dependent call is wrapped in try/catch so a mock renderer in Node
// tests can construct the environment without a WebGL context.
import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { QUALITY_TIER_SPECS } from '../shared/contracts';
import { ENV_SKY_FRAGMENT, ENV_SKY_VERTEX, SKY_FRAGMENT, SKY_VERTEX } from './shaders';
import type { EnvUniforms } from './uniforms';

export interface SkySystemOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  shared: EnvUniforms;
  quality: QualityTier;
}

export class SkySystem {
  readonly group = new THREE.Group();
  readonly dome: THREE.Mesh;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly domeTriangles: number;

  private readonly shared: EnvUniforms;
  private readonly scene: THREE.Scene;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly envMaterial: THREE.ShaderMaterial;
  private readonly envScene: THREE.Scene;
  private readonly envGeometry: THREE.SphereGeometry;
  private readonly envMesh: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private framesSinceBake = 30;
  private lastBakeSunEl = Number.NaN;
  private lastBakeQuality = '';
  private envOk = true;
  private disposed = false;

  constructor(opts: SkySystemOptions) {
    const { renderer, scene, shared, quality } = opts;
    this.shared = shared;
    this.scene = scene;
    this.group.name = 'env-sky-lighting';

    const geo = new THREE.SphereGeometry(120000, 48, 24);
    this.domeTriangles = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uSunDir: shared.uSunDir,
        uZenith: shared.uZenith,
        uHorizon: shared.uHorizon,
        uHaze: shared.uHazeColor,
        uGround: { value: new THREE.Color(0.2, 0.22, 0.26) },
        uSunColor: shared.uSunColor,
        uCloudFog: shared.uCloudFogColor,
        uHorizonDip: { value: 0 },
        uStarVisibility: { value: 0 },
        uInCloud: shared.uInCloud,
        uSunDisk: { value: 1 },
        uLightning: shared.uLightning,
      },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.dome = new THREE.Mesh(geo, this.skyMaterial);
    this.dome.name = 'env-sky-dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;
    this.dome.matrixAutoUpdate = true;
    this.group.add(this.dome);

    // Directional sun light (casts the aircraft's real shadow; terrain uses baked cloud shadows).
    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sunLight.name = 'env-sun-light';
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(QUALITY_TIER_SPECS[quality].shadowMapSize, QUALITY_TIER_SPECS[quality].shadowMapSize);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 1.5;
    this.configureShadowCamera(quality);
    this.sunLight.target.position.set(0, 0, 0);
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xbfd4ff, 0x4a4438, 1.0);
    this.hemiLight.name = 'env-hemi-light';
    this.group.add(this.hemiLight);

    // Minimal linear-output sky scene for PMREM reflections.
    this.envGeometry = new THREE.SphereGeometry(50, 24, 16);
    this.envMaterial = new THREE.ShaderMaterial({
      vertexShader: ENV_SKY_VERTEX,
      fragmentShader: ENV_SKY_FRAGMENT,
      uniforms: {
        uSunDir: shared.uSunDir,
        uZenith: shared.uZenith,
        uHorizon: shared.uHorizon,
        uSunColor: shared.uSunColor,
        uSunIntensity: shared.uSunIntensity,
      },
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.envScene = new THREE.Scene();
    this.envMesh = new THREE.Mesh(this.envGeometry, this.envMaterial);
    this.envMesh.frustumCulled = false;
    this.envScene.add(this.envMesh);

    // Only build the PMREM generator when the renderer exposes a live GL context. In Node tests
    // the mock renderer has no getContext, so we skip the GPU path entirely.
    try {
      const maybe = renderer as unknown as { getContext?: () => unknown };
      if (typeof maybe.getContext === 'function' && maybe.getContext()) {
        this.pmrem = new THREE.PMREMGenerator(renderer);
      } else {
        this.pmrem = null;
      }
    } catch {
      this.pmrem = null;
    }
  }

  private configureShadowCamera(quality: QualityTier): void {
    const half = quality === 'low' ? 60 : 110;
    const cam = this.sunLight.shadow.camera;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.near = 1; cam.far = 3000;
    cam.updateProjectionMatrix();
  }

  setQuality(quality: QualityTier): void {
    const size = QUALITY_TIER_SPECS[quality].shadowMapSize;
    this.sunLight.shadow.mapSize.set(size, size);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      // three re-creates the shadow render target lazily on the next shadow pass
      (this.sunLight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    this.configureShadowCamera(quality);
    this.framesSinceBake = 30;
  }

  /**
   * Per-frame update. cameraAltM drives the horizon dip and star visibility; aircraftRenderPos
   * anchors the shadow-casting light box to the aircraft.
   */
  update(
    sunElevationDeg: number, cameraAltM: number, quality: QualityTier,
    cameraRenderX: number, cameraRenderY: number, cameraRenderZ: number,
    aircraftRenderX: number, aircraftRenderY: number, aircraftRenderZ: number,
    starVisibility: number, sunDisk: number,
  ): void {
    const u = this.skyMaterial.uniforms;
    u.uHorizonDip.value = Math.acos(6_371_000 / (6_371_000 + Math.max(0, cameraAltM)));
    u.uStarVisibility.value = starVisibility;
    u.uSunDisk.value = sunDisk;
    const h = this.shared.uHazeColor.value;
    (u.uGround.value as THREE.Color).copy(h).multiplyScalar(0.78);

    this.dome.position.set(cameraRenderX, cameraRenderY, cameraRenderZ);

    const sun = this.shared.uSunDir.value;
    this.sunLight.position.set(
      aircraftRenderX + sun.x * 1200,
      aircraftRenderY + sun.y * 1200,
      aircraftRenderZ + sun.z * 1200,
    );
    this.sunLight.target.position.set(aircraftRenderX, aircraftRenderY, aircraftRenderZ);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.color.copy(this.shared.uSunColor.value);
    this.sunLight.intensity = this.shared.uSunIntensity.value;
    this.hemiLight.color.copy(this.shared.uZenith.value).lerp(this.shared.uHorizon.value, 0.55);
    this.hemiLight.groundColor.copy(this.shared.uHazeColor.value).multiplyScalar(0.42);
    this.hemiLight.intensity = this.shared.uHemiIntensity.value;

    // --- throttled PMREM rebake --------------------------------------------------------
    if (this.pmrem && this.envOk) {
      this.framesSinceBake += 1;
      const sunMoved = !Number.isFinite(this.lastBakeSunEl) || Math.abs(sunElevationDeg - this.lastBakeSunEl) > 1.0;
      const tierChanged = this.lastBakeQuality !== quality;
      if (this.framesSinceBake >= 30 && (sunMoved || tierChanged)) {
        try {
          const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200);
          if (this.envTarget) this.envTarget.dispose();
          this.envTarget = rt;
          this.scene.environment = rt.texture;
          this.lastBakeSunEl = sunElevationDeg;
          this.lastBakeQuality = quality;
          this.framesSinceBake = 0;
        } catch {
          this.envOk = false;
          this.pmrem = null;
        }
      }
    }
  }

  get hasPmrem(): boolean {
    return this.pmrem !== null && this.envOk;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.dome.geometry.dispose();
    this.skyMaterial.dispose();
    this.envGeometry.dispose();
    this.envMaterial.dispose();
    this.envScene.clear();
    if (this.envTarget) {
      this.envTarget.dispose();
      this.envTarget = null;
    }
    if (this.pmrem) {
      try { this.pmrem.dispose(); } catch { /* mock renderer */ }
      this.pmrem = null;
    }
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      (this.sunLight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    this.sunLight.dispose();
    this.hemiLight.dispose();
    this.group.clear();
  }
}
