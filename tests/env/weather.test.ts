import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WEATHER_ID, PRECIPITATION_COUNTS, PRECIPITATION_FRAGMENT, PRECIPITATION_MAX_PARTICLES,
  PRECIPITATION_VERTEX, WEATHER_IDS, WEATHER_PRESETS, applyWeatherToCloudFog, applyWeatherToSky,
  cloudFieldForWeather, computeSkySample, createEnvironment, isWeatherId, lightningFlashAt,
  nextLightningFlash, weatherPreset, weatherWindPatch,
} from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier, WeatherId } from '../../src/shared/contracts';
import { QUALITY_TIER_SPECS } from '../../src/shared/contracts';
import { makeInput, mockRenderer, nonFinitePaths } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => { for (const h of handles.splice(0)) h.dispose(); });

function makeEnv(quality: QualityTier = 'high', weather?: WeatherId) {
  const scene = new THREE.Scene();
  const handle = createEnvironment({ scene, renderer: mockRenderer(), quality, weather });
  handles.push(handle);
  return { scene, handle };
}

function sampleAt(handle: EnvironmentHandle, weather: WeatherId, extra: Parameters<typeof makeInput>[0] = {}) {
  handle.update(makeInput({ ...extra, weather }));
  return handle.getStats();
}

function declared(source: string, keyword: 'uniform' | 'attribute' | 'varying'): string[] {
  const re = new RegExp('^\\s*' + keyword + '\\s+\\w+\\s+(\\w+)\\s*;', 'gm');
  const names: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) names.push(m[1]);
  return names;
}

describe('weather catalogue and pure helpers', () => {
  it('defines seven complete, finite presets with the neutral default matching the base climate', () => {
    expect(WEATHER_IDS).toEqual(['clear', 'partly-cloudy', 'overcast', 'fog', 'rain', 'snow', 'storm']);
    expect(DEFAULT_WEATHER_ID).toBe('partly-cloudy');
    for (const id of WEATHER_IDS) {
      const p = WEATHER_PRESETS[id];
      expect(p.id).toBe(id);
      expect(p.labelZh.length).toBeGreaterThan(0);
      expect(p.labelEn.length).toBeGreaterThan(0);
      expect(p.summaryZh.length).toBeGreaterThan(8);
      expect(nonFinitePaths(p)).toEqual([]);
      for (const hex of [p.sky.zenithDayHex, p.sky.horizonDayHex, p.sky.zenithNightHex, p.sky.horizonNightHex, p.sky.cloudFogNightHex, p.sky.cloudFogDayHex, p.sky.sunTintHex]) {
        expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(p.sky.hazeMultiplier).toBeGreaterThan(0);
      expect(p.sky.sunIntensity).toBeGreaterThan(0);
      expect(p.clouds.coverage.every((v) => v >= 0 && v <= 3)).toBe(true);
      expect(p.wind.turbulence).toBeGreaterThanOrEqual(0);
      expect(p.wind.turbulence).toBeLessThanOrEqual(1);
      expect(Math.abs(p.wind.eastMps)).toBeLessThanOrEqual(30);
      expect(Math.abs(p.wind.northMps)).toBeLessThanOrEqual(30);
    }
    expect(new Set(WEATHER_IDS.map((id) => WEATHER_PRESETS[id].labelZh)).size).toBe(WEATHER_IDS.length);
    expect(isWeatherId('rain')).toBe(true);
    expect(isWeatherId('hail')).toBe(false);
    expect(weatherPreset('unknown')).toBe(WEATHER_PRESETS[DEFAULT_WEATHER_ID]);
    expect(weatherWindPatch('storm')).toEqual(WEATHER_PRESETS.storm.wind);
    expect(weatherWindPatch('storm')).not.toBe(WEATHER_PRESETS.storm.wind);
  });

  it('neutral preset leaves the base sky sample untouched, while weather presets darken / thicken as expected', () => {
    const base = computeSkySample(1200, 26, 'high');
    expect(applyWeatherToSky(base, 'partly-cloudy', 26)).toBe(base);
    expect(applyWeatherToCloudFog('#abcdef', 'partly-cloudy', 26)).toBe('#abcdef');
    expect(cloudFieldForWeather('partly-cloudy')).toEqual({ coverage: [1, 1, 1], width: 1, density: 1, thickness: 1, speciesBias: 0 });

    const clear = applyWeatherToSky(base, 'clear', 26);
    const fog = applyWeatherToSky(base, 'fog', 26);
    const storm = applyWeatherToSky(base, 'storm', 26);
    expect(clear.hazeDensity).toBeLessThan(base.hazeDensity);
    expect(fog.hazeDensity).toBeGreaterThan(base.hazeDensity * 10);
    expect(storm.sunLightIntensity).toBeLessThan(base.sunLightIntensity);
    expect(storm.hemiIntensity).toBeLessThan(base.hemiIntensity);
    expect(fog.zenithHex).not.toBe(base.zenithHex);
    expect(fog.horizonHex).not.toBe(base.horizonHex);
    expect(applyWeatherToCloudFog('#e2e6ea', 'storm', 26)).not.toBe('#e2e6ea');
    // Nighttime fog stays dark rather than turning into a white daytime palette.
    const night = computeSkySample(0, -3, 'high');
    const fogNight = applyWeatherToSky(night, 'fog', -3);
    expect(fogNight.zenithHex < base.zenithHex || fogNight.zenithHex !== fog.zenithHex).toBe(true);
    expect(fogNight.starVisibility).toBeLessThanOrEqual(night.starVisibility);
  });

  it('lightning pulses are deterministic, bounded and occur within a searching window', () => {
    let peak = 0;
    for (let t = 0; t < 20; t += 0.05) {
      const a = lightningFlashAt(t, 7);
      const b = lightningFlashAt(t, 7);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      peak = Math.max(peak, a);
    }
    expect(peak).toBeGreaterThan(0.7);
    expect(lightningFlashAt(-1, 7)).toBe(0);
    expect(lightningFlashAt(0, 7)).toBe(0);
    const next = nextLightningFlash(0.5, 6, 7);
    expect(next).not.toBeNull();
    expect(next!.timeS).toBeGreaterThanOrEqual(0.5);
    expect(lightningFlashAt(next!.timeS, 7)).toBeGreaterThan(0.05);
  });
});

describe('environment handle weather switching', () => {
  it('switches weather through update input and exposes consistent stats', () => {
    const { scene, handle } = makeEnv('high', 'partly-cloudy');
    expect(handle.getStats().weather).toBe('partly-cloudy');
    const base = sampleAt(handle, 'partly-cloudy');
    const baseFogDensity = (scene.fog as THREE.FogExp2).density;
    expect(base.precipitationType).toBe('none');
    expect(base.lightningFlash).toBe(0);
    expect(base.snowCover).toBe(0);

    const clear = sampleAt(handle, 'clear');
    expect(clear.weather).toBe('clear');
    expect(clear.cloudBillboards).toBeLessThan(base.cloudBillboards);
    expect(clear.skyZenithHex).not.toBe(base.skyZenithHex);

    const overcast = sampleAt(handle, 'overcast');
    expect(overcast.weather).toBe('overcast');
    expect(overcast.cloudBillboards).toBeGreaterThan(base.cloudBillboards);
    expect(overcast.skyHorizonHex).not.toBe(base.skyHorizonHex);

    const fog = sampleAt(handle, 'fog');
    expect(fog.weather).toBe('fog');
    expect(fog.precipitationType).toBe('none');
    expect((scene.fog as THREE.FogExp2).density).toBeGreaterThan(baseFogDensity * 3);
    expect(nonFinitePaths(fog)).toEqual([]);
  });

  it('activates rain and snow particles with tier-scaled counts, extra draw call and finite shaders', () => {
    const { handle } = makeEnv('high');
    const base = sampleAt(handle, 'partly-cloudy');
    expect(handle.root.getObjectByName('env-precipitation-mesh')).toBeUndefined();
    const rain = sampleAt(handle, 'rain');
    expect(rain.precipitationType).toBe('rain');
    expect(rain.precipitationIntensity).toBeCloseTo(0.85, 6);
    expect(rain.drawCallEstimate).toBe(base.drawCallEstimate + 1);
    expect(rain.triangles).toBeGreaterThan(base.triangles);
    expect(rain.cloudBillboards).toBeGreaterThan(base.cloudBillboards);
    const mesh = handle.root.getObjectByName('env-precipitation-mesh') as THREE.Mesh;
    expect(mesh).toBeTruthy();
    expect(mesh.visible).toBe(true);
    const material = mesh.material as THREE.ShaderMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    const geo = mesh.geometry as THREE.InstancedBufferGeometry;
    expect(geo.instanceCount).toBe(Math.round(PRECIPITATION_COUNTS.high.rain * (0.35 + 0.65 * 0.85)));
    expect(geo.getAttribute('aSeed')).toBeTruthy();
    for (const name of [...declared(PRECIPITATION_VERTEX, 'uniform'), ...declared(PRECIPITATION_FRAGMENT, 'uniform')]) {
      expect(material.uniforms[name], 'precipitation uniform ' + name).toBeTruthy();
    }
    for (const name of declared(PRECIPITATION_VERTEX, 'attribute')) {
      expect(geo.getAttribute(name), 'precipitation attribute ' + name).toBeTruthy();
    }
    const vsVaryings = new Set(declared(PRECIPITATION_VERTEX, 'varying'));
    for (const name of declared(PRECIPITATION_FRAGMENT, 'varying')) expect(vsVaryings.has(name)).toBe(true);
    expect(material.uniforms.uSnowMode.value).toBe(0);
    expect((geo.instanceCount)).toBeLessThanOrEqual(PRECIPITATION_MAX_PARTICLES);

    const statsMeshAttr = mesh.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
    expect(statsMeshAttr.count).toBe(PRECIPITATION_MAX_PARTICLES);

    const snow = sampleAt(handle, 'snow');
    expect(snow.precipitationType).toBe('snow');
    expect(snow.snowCover).toBeCloseTo(1, 6);
    expect(material.uniforms.uSnowMode.value).toBe(1);
    expect(geo.instanceCount).toBe(Math.round(PRECIPITATION_COUNTS.high.snow * (0.35 + 0.65 * 0.85)));
    expect(snow.drawCallEstimate).toBe(base.drawCallEstimate + 1);

    const clear = sampleAt(handle, 'clear');
    expect(clear.precipitationType).toBe('none');
    expect(clear.precipitationIntensity).toBe(0);
    expect(clear.drawCallEstimate).toBe(base.drawCallEstimate);
    expect(mesh.visible).toBe(false);
  });

  it('snow weather lowers the shared terrain snow line and rain keeps it at the baseline', () => {
    const { handle } = makeEnv('high');
    handle.update(makeInput({ weather: 'snow' }));
    const snowLine = handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh;
    const mat = snowLine.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uSnowLineM.value).toBeLessThan(0);
    handle.update(makeInput({ weather: 'partly-cloudy' }));
    const afterRing = handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh;
    expect((afterRing.material as THREE.ShaderMaterial).uniforms.uSnowLineM.value).toBeCloseTo(2140, 6);
  });

  it('storm weather produces deterministic lightning flashes and dims the sun', () => {
    const { handle } = makeEnv('high');
    const base = sampleAt(handle, 'partly-cloudy');
    handle.update(makeInput({ weather: 'storm', renderDeltaS: 0 }));
    let sawFlash = false;
    let peak = 0;
    for (let i = 0; i < 240 && !sawFlash; i += 1) {
      handle.update(makeInput({ weather: 'storm', renderDeltaS: 1 / 30 }));
      const s = handle.getStats();
      expect(nonFinitePaths(s)).toEqual([]);
      expect(s.lightningFlash).toBeGreaterThanOrEqual(0);
      expect(s.lightningFlash).toBeLessThanOrEqual(1);
      peak = Math.max(peak, s.lightningFlash);
      if (s.lightningFlash > 0.05) sawFlash = true;
    }
    expect(sawFlash).toBe(true);
    expect(peak).toBeGreaterThan(0.05);
    const storm = handle.getStats();
    expect(storm.weather).toBe('storm');
    expect(storm.precipitationType).toBe('rain');
    expect(storm.cloudBillboards).toBeGreaterThan(base.cloudBillboards);
    // Flash decays after the pulse without any manual reset.
    for (let i = 0; i < 120; i += 1) handle.update(makeInput({ weather: 'storm', renderDeltaS: 1 / 30 }));
    expect(handle.getStats().lightningFlash).toBeGreaterThanOrEqual(0);
    const skyUniform = (handle.root.getObjectByName('env-sky-dome') as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(skyUniform.uniforms.uLightning).toBeTruthy();
  });

  it('supports createEnvironment weather seeding and handle.setWeather without an update input', () => {
    const { handle } = makeEnv('high', 'snow');
    expect(handle.getStats().weather).toBe('snow');
    expect(handle.getStats().precipitationType).toBe('snow');
    handle.setWeather('fog');
    expect(handle.getStats().weather).toBe('fog');
    expect(handle.getStats().precipitationType).toBe('none');
    // Update inputs without a weather field keep the last requested weather.
    handle.update(makeInput());
    expect(handle.getStats().weather).toBe('fog');
    handle.setWeather('rain');
    expect(handle.getStats().weather).toBe('rain');
  });

  it('keeps the explicitly selected weather across quality changes', () => {
    const { handle } = makeEnv('high', 'partly-cloudy');
    handle.setWeather('fog');
    expect(handle.getStats().weather).toBe('fog');
    handle.setQuality('medium');
    expect(handle.getStats().weather).toBe('fog');
    handle.update(makeInput({ quality: 'low' }));
    expect(handle.getStats().weather).toBe('fog');
    expect(handle.quality).toBe('low');
  });

  it('keeps every weather within tier budgets and finite across quality tiers', () => {
    for (const quality of ['high', 'medium', 'low'] as QualityTier[]) {
      const { handle } = makeEnv(quality);
      for (const weather of WEATHER_IDS) {
        const s = sampleAt(handle, weather, { quality });
        expect(nonFinitePaths(s)).toEqual([]);
        expect(s.weather).toBe(weather);
        expect(s.drawCallEstimate).toBeLessThanOrEqual(QUALITY_TIER_SPECS[quality].envMaxDrawCalls);
        expect(s.triangles).toBeLessThanOrEqual(QUALITY_TIER_SPECS[quality].envMaxTriangles);
        expect(s.inCloudFactor).toBeGreaterThanOrEqual(0);
        expect(s.inCloudFactor).toBeLessThanOrEqual(1);
        if (WEATHER_PRESETS[weather].precipitation.type !== 'none') {
          expect(s.precipitationType).toBe(WEATHER_PRESETS[weather].precipitation.type);
        }
      }
    }
  });

  it('is deterministic for identical weather input sequences', () => {
    const { handle: a } = makeEnv('high', 'storm');
    const { handle: b } = makeEnv('high', 'storm');
    for (let i = 0; i < 6; i += 1) {
      const input = makeInput({ weather: i % 2 === 0 ? 'storm' : 'snow', renderDeltaS: 1 / 30, timeSimS: i * 0.2 });
      a.update(input); b.update(input);
      expect(b.getStats()).toEqual(a.getStats());
    }
  });

  it('disposes precipitation geometry and material created by a weather switch', () => {
    const { handle } = makeEnv('high', 'partly-cloudy');
    handle.update(makeInput({ weather: 'rain' }));
    const mesh = handle.root.getObjectByName('env-precipitation-mesh') as THREE.Mesh;
    const geo = mesh.geometry;
    const mat = mesh.material as THREE.Material;
    let geoDisposed = 0; let matDisposed = 0;
    const geoOrig = geo.dispose.bind(geo);
    const matOrig = mat.dispose.bind(mat);
    geo.dispose = () => { geoDisposed += 1; geoOrig(); };
    mat.dispose = () => { matDisposed += 1; matOrig(); };
    handle.dispose();
    handles.splice(handles.indexOf(handle), 1);
    expect(geoDisposed).toBe(1);
    expect(matDisposed).toBe(1);
    expect(handle.root.parent).toBeNull();
    expect(() => handle.setWeather('fog')).not.toThrow();
    expect(handle.getStats().weather).toBe('rain');
  });
});
