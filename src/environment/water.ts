// src/environment/water.ts
// One camera-centred ocean disc at world y = 0 (the dry lake sits at +40 m, the eastern basin at
// -145 m, so water is only visible where the shared height field dips below sea level).
// Geometry and draw-call count are unchanged; bathymetry, refraction, waves and reflections are
// computed analytically in the fragment shader.
import * as THREE from 'three';
import { WATER_FRAGMENT, WATER_VERTEX } from './shaders';
import type { EnvUniforms } from './uniforms';
import { ENV_VISUAL_TUNING } from './visualTuning';

export class WaterSystem {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly triangles: number;

  constructor(shared: EnvUniforms) {
    const geo = new THREE.CircleGeometry(130000, 64);
    geo.rotateX(-Math.PI / 2);
    this.triangles = geo.index ? geo.index.count / 3 : 64;
    const w = ENV_VISUAL_TUNING.water;
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: {
        uSunDir: shared.uSunDir,
        uSunColor: shared.uSunColor,
        uZenith: shared.uZenith,
        uHorizon: shared.uHorizon,
        uSkyColor: shared.uSkyColor,
        uHazeColor: shared.uHazeColor,
        uCloudFogColor: shared.uCloudFogColor,
        uSunIntensity: shared.uSunIntensity,
        uHemiIntensity: shared.uHemiIntensity,
        uHazeDensity: shared.uHazeDensity,
        uInCloud: shared.uInCloud,
        uTime: shared.uTime,
        uDetailScale: shared.uDetailScale,
        uWaveSlopeScale: shared.uWaveSlopeScale,
        uCloudsVisible: shared.uCloudsVisible,
        uCloudShadowStrength: shared.uCloudShadowStrength,
        uShadowCenter: shared.uShadowCenter,
        uShadowSize: shared.uShadowSize,
        uShadowMap: shared.uShadowMap,
        uRenderOrigin: shared.uRenderOrigin,
        uSeed: shared.uSeed,
        uRefractionStrength: { value: w.refractionStrength },
        uAbsorptionScale: { value: w.absorptionScale },
        uAbsorption: { value: new THREE.Vector3(w.absorptionRgb[0], w.absorptionRgb[1], w.absorptionRgb[2]) },
        uShallowColor: { value: new THREE.Color(w.shallowColorRgb[0], w.shallowColorRgb[1], w.shallowColorRgb[2]) },
        uDeepColor: { value: new THREE.Color(w.deepColorRgb[0], w.deepColorRgb[1], w.deepColorRgb[2]) },
        uFoamDepthM: { value: w.foamDepthM },
        uFoamIntensity: { value: w.foamIntensity },
        uGlintRoughness: { value: w.glintRoughness },
        uReflectionStrength: { value: w.reflectionStrength },
      },
      depthWrite: true,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'env-ocean-disc';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.group.name = 'env-water';
    this.group.add(this.mesh);
  }

  update(cameraRenderX: number, cameraRenderZ: number): void {
    this.mesh.position.set(cameraRenderX, 0, cameraRenderZ);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
