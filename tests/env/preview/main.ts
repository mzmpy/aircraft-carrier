// tests/env/preview/main.ts — standalone browser harness for the environment lane (not app code).
// Bundled by tests/env/preview/build.mjs into public/env/preview.bundle.js and served at
// /env/preview.html. URL params pick a scenario; window.__ENV_PREVIEW__ exposes stats for QA.
import * as THREE from 'three';
import {
  CLOUD_LAYERS, cloudClusterAt, createEnvironment, computeSkySample, isWeatherId, weatherPreset,
} from '../../../src/environment/index';
import type {
  AtmosphereSample, EnvironmentHandle, EnvironmentRenderStats, QualityTier, WindConfig,
} from '../../../src/shared/contracts';
import { DEFAULT_SEED, DEFAULT_WIND_CONFIG, QUALITY_TIER_SPECS } from '../../../src/shared/contracts';
import { sampleWindField } from '../../../src/shared/wind';

const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => {
  const v = params.get(key);
  if (v === null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const flag = (key: string, fallback: boolean): boolean => {
  const v = params.get(key);
  if (v === null) return fallback;
  return v !== '0' && v !== 'false';
};

const scenario = params.get('scenario') ?? 'chase';
const quality = (params.get('quality') ?? 'high') as QualityTier;
const tierSpec = QUALITY_TIER_SPECS[quality] ?? QUALITY_TIER_SPECS.high;
const still = flag('still', true);
const timeScale = num('timescale', 1);
const showProxy = flag('proxy', scenario !== 'cloudfar' && scenario !== 'cloudnear');
const cameraMode = params.get('cam') ?? (scenario === 'ground' ? 'fixed' : scenario === 'high' ? 'chase' : 'chase');

// ---- scenario defaults -------------------------------------------------------------
interface Scenario {
  altitude: number; speed: number; sun: number; fov: number;
  camOffset: [number, number, number]; lookAhead: number; lookDy?: number;
  fixedCam?: [number, number, number];
  startX: number; startZ: number; t0: number;
  fogTurbulence: number; airflow: boolean; clouds: boolean; shadows: boolean;
}
const scenarios: Record<string, Scenario> = {
  chase: { altitude: 900, speed: 210, sun: 26, fov: 50, camOffset: [0, 16, 62], lookAhead: 30, startX: 0, startZ: 2500, t0: 12, fogTurbulence: 0.3, airflow: true, clouds: true, shadows: true },
  high: { altitude: 10500, speed: 290, sun: 30, fov: 46, camOffset: [-90, 22, 150], lookAhead: 400, startX: -3000, startZ: 5000, t0: 40, fogTurbulence: 0.25, airflow: true, clouds: true, shadows: true },
  ground: { altitude: 160, speed: 170, sun: 22, fov: 38, camOffset: [0, 14, 55], lookAhead: 30, fixedCam: [140, 46, 760], startX: 0, startZ: 700, t0: 4, fogTurbulence: 0.2, airflow: true, clouds: true, shadows: true },
  twilight: { altitude: 3500, speed: 230, sun: -1.5, fov: 48, camOffset: [26, 12, 70], lookAhead: 40, startX: 0, startZ: 2500, t0: 12, fogTurbulence: 0.2, airflow: true, clouds: true, shadows: true },
  cirrus: { altitude: 9900, speed: 260, sun: 14, fov: 52, camOffset: [0, 30, 130], lookAhead: 500, startX: 0, startZ: 8000, t0: 30, fogTurbulence: 0.2, airflow: true, clouds: true, shadows: true },
  infloud: { altitude: 2300, speed: 200, sun: 30, fov: 60, camOffset: [0, 8, 40], lookAhead: 60, startX: 0, startZ: 0, t0: 10, fogTurbulence: 0.4, airflow: true, clouds: true, shadows: true },
  clear: { altitude: 6000, speed: 250, sun: 48, fov: 50, camOffset: [40, 14, 80], lookAhead: 100, startX: 20000, startZ: 30000, t0: 8, fogTurbulence: 0.1, airflow: true, clouds: true, shadows: true },
  // Cloud review scenes (airflow off, slow flight so the field stays in frame).
  // cloudfar: cruise below the cumulus base looking at the whole layered field + horizon.
  cloudfar: { altitude: 1500, speed: 90, sun: 20, fov: 52, camOffset: [0, 6, 40], lookAhead: 300, lookDy: 70, startX: 0, startZ: 2500, t0: 12, fogTurbulence: 0.2, airflow: false, clouds: true, shadows: true },
  // cloudnear: parked just under / beside one cumulus cluster, looking up into its lobes.
  cloudnear: { altitude: 2050, speed: 60, sun: 32, fov: 58, camOffset: [0, -30, 90], lookAhead: 260, lookDy: 130, startX: 0, startZ: 0, t0: 20, fogTurbulence: 0.2, airflow: false, clouds: true, shadows: true },
};
const base = scenarios[scenario] ?? scenarios.chase;
const altitude = num('alt', base.altitude);
const speed = num('speed', base.speed);
const sunEl = num('sun', base.sun);
const fov = num('fov', base.fov);
const turbulence = num('turbulence', base.fogTurbulence);
const airflowOn = flag('airflow', base.airflow);
const cloudsOn = flag('clouds', base.clouds);
const shadowsOn = flag('cloudshadows', base.shadows);
let startX = num('x', base.startX);
let startZ = num('z', base.startZ);
const t0 = num('t0', base.t0);
const weatherParam = params.get('weather');
const previewWeather = isWeatherId(weatherParam) ? weatherParam : undefined;
const weatherPresetValue = previewWeather ? weatherPreset(previewWeather) : null;
const lookDy = num('lookdy', base.lookDy ?? 0);
const camOffset = new THREE.Vector3(
  num('ox', base.camOffset[0]), num('oy', base.camOffset[1]), num('oz', base.camOffset[2]),
);
const fixedCam = base.fixedCam
  ? new THREE.Vector3(num('camx', base.fixedCam[0]), num('camy', base.fixedCam[1]), num('camz', base.fixedCam[2]))
  : new THREE.Vector3(num('camx', 200), num('camy', 100), num('camz', 900));

// For the in-cloud scenario, start the aircraft inside a deterministic low cloud cluster.
// For cloudnear, park a few kilometres south of one so the camera looks straight at its tower.
if (scenario === 'infloud' || scenario === 'incloud' || scenario === 'cloudnear') {
  for (let iz = -8; iz <= 8; iz += 1) {
    for (let ix = -8; ix <= 8; ix += 1) {
      const c = cloudClusterAt(0, ix, iz, DEFAULT_SEED);
      if (c) {
        startX = c.x;
        startZ = scenario === 'cloudnear' ? c.z + c.radiusM * 1.35 + 900 : c.z + 40;
        break;
      }
    }
    if (startX !== base.startX) break;
  }
}

// ---- error capture ----------------------------------------------------------------------
const errors: string[] = [];
window.addEventListener('error', (e) => { errors.push('error: ' + e.message); });
window.addEventListener('unhandledrejection', (e) => { errors.push('rejection: ' + String((e as PromiseRejectionEvent).reason)); });
const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]): void => {
  errors.push('console.error: ' + args.map((a) => (typeof a === 'string' ? a : (a && (a as Error).message) || String(a))).join(' '));
  origConsoleError(...args);
};

// ---- renderer / scene ---------------------------------------------------------------------
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tierSpec.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(fov, window.innerWidth / window.innerHeight, 0.5, 160000);

const windConfig: WindConfig = {
  ...DEFAULT_WIND_CONFIG,
  turbulence: weatherPresetValue ? weatherPresetValue.wind.turbulence : Math.max(0, Math.min(1, turbulence)),
  ...(weatherPresetValue ? {
    prevailingEastMps: weatherPresetValue.wind.eastMps,
    prevailingNorthMps: weatherPresetValue.wind.northMps,
  } : {}),
  seed: num('windseed', DEFAULT_SEED),
};

const env: EnvironmentHandle = createEnvironment({
  scene, renderer, seed: num('seed', DEFAULT_SEED), quality, windConfig, weather: previewWeather,
});

// ---- placeholder proxy airframe (NOT the t5 model; just a scale + lighting reference) -----
function makeProxy(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3f4649, roughness: 0.62, metalness: 0.35 });
  const wingGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // delta planform, +Z aft, -Z nose (top surface, double sided material)
    -9.9, 0, 3.2, 9.9, 0, 3.2, 0, 0, -7.4,
    -4.6, 0.9, 6.0, 4.6, 0.9, 6.0, 0, 0.9, -3.0,
  ]);
  wingGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  wingGeo.setIndex([0, 1, 2, 3, 4, 5, 0, 2, 3, 2, 5, 3, 1, 4, 2, 2, 4, 5]);
  wingGeo.computeVertexNormals();
  const wing = new THREE.Mesh(wingGeo, mat);
  wing.castShadow = true; wing.receiveShadow = true;
  g.add(wing);
  const fus = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.25, 13.5), mat);
  fus.position.set(0, 0.5, -0.8);
  fus.castShadow = true; fus.receiveShadow = true;
  g.add(fus);
  const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 5.2), mat);
  dorsal.position.set(0, 1.3, 1.5);
  dorsal.castShadow = true; dorsal.receiveShadow = true;
  g.add(dorsal);
  return g;
}
const proxy = makeProxy();
proxy.visible = showProxy;
scene.add(proxy);

// ---- atmosphere helper (preview only) ------------------------------------------------------
function isa(alt: number): AtmosphereSample {
  const h = Math.max(-500, Math.min(32000, alt));
  const t = h < 11000 ? 288.15 - 0.0065 * h : h < 20000 ? 216.65 : 216.65 + 0.001 * (h - 20000);
  let p: number;
  if (h < 11000) p = 101325 * Math.pow(t / 288.15, 5.25588);
  else if (h < 20000) p = 22632.04 * Math.exp(-9.80665 * (h - 11000) / (287.05287 * 216.65));
  else p = 5474.877 * Math.pow(t / 216.65, -34.1632);
  return {
    altitudeM: h, temperatureK: t, pressurePa: p, densityKgM3: p / (287.05287 * t),
    speedOfSoundMps: Math.sqrt(1.4 * 287.05287 * t),
    dynamicViscosityPaS: 1.458e-6 * Math.pow(t, 1.5) / (t + 110.4),
  };
}

// ---- state ------------------------------------------------------------------------------------
const ac = { x: startX, y: altitude, z: startZ };
const origin = { x: 0, y: 0, z: 0 };
let simTime = t0;
let frames = 0;
let lastNow = performance.now();
let fps = 0;
let glChecked = false;
let firstGlError = 0;
let lastStats: EnvironmentRenderStats | null = null;
const camWorld = new THREE.Vector3();
const lookTarget = new THREE.Vector3();

const api = {
  ready: false, frames: 0, errors, fps: 0, scenario, quality, weather: previewWeather ?? env.getStats().weather,
  stats: null as EnvironmentRenderStats | null,
  info: { calls: 0, triangles: 0 }, glError: 0, cameraWorld: [0, 0, 0], aircraftWorld: [0, 0, 0],
  params: Object.fromEntries(params.entries()),
};
(window as unknown as { __ENV_PREVIEW__: typeof api }).__ENV_PREVIEW__ = api;
const hud = document.getElementById('hud');
const statsPre = document.getElementById('stats-json');

function step(dt: number): void {
  // Move the aircraft north (-Z) at constant ground speed.
  ac.z -= speed * dt;
  // Rebasing policy copied from the architecture: origin.y is always 0, re-centre every 20 km.
  if (Math.hypot(ac.x - origin.x, ac.z - origin.z) > 20000) {
    origin.x = Math.round(ac.x / 1000) * 1000;
    origin.z = Math.round(ac.z / 1000) * 1000;
  }
  const wind = sampleWindField(ac, simTime, windConfig);
  const velocityAir = { x: wind.velocityWorldMps.x, y: wind.velocityWorldMps.y, z: -speed + wind.velocityWorldMps.z };

  // Camera in world coordinates.
  if (cameraMode === 'fixed') {
    camWorld.copy(fixedCam);
    lookTarget.set(ac.x, ac.y, ac.z);
  } else if (cameraMode === 'orbit') {
    const ang = num('az', 0.6);
    const dist = num('dist', 70);
    camWorld.set(ac.x + Math.cos(ang) * dist, ac.y + camOffset.y, ac.z + Math.sin(ang) * dist);
    lookTarget.set(ac.x, ac.y, ac.z);
  } else {
    camWorld.set(ac.x + camOffset.x, ac.y + camOffset.y, ac.z + camOffset.z);
    lookTarget.set(ac.x, ac.y + lookDy, ac.z - base.lookAhead);
  }
  camera.position.set(camWorld.x - origin.x, camWorld.y - origin.y, camWorld.z - origin.z);
  camera.lookAt(lookTarget.x - origin.x, lookTarget.y - origin.y, lookTarget.z - origin.z);
  camera.updateMatrixWorld();

  proxy.position.set(ac.x - origin.x, ac.y - origin.y, ac.z - origin.z);

  env.update({
    camera,
    cameraPositionWorldM: { x: camWorld.x, y: camWorld.y, z: camWorld.z },
    renderOriginWorldM: { ...origin },
    aircraftPositionWorldM: { ...ac },
    aircraftVelocityAirMps: velocityAir,
    aircraftMach: speed / 300,
    alphaRad: 0.05,
    betaRad: 0,
    atmosphere: isa(ac.y),
    wind,
    timeSimS: simTime,
    renderDeltaS: dt,
    quality,
    sunElevationDeg: sunEl,
    flags: { airflow: airflowOn, clouds: cloudsOn, cloudShadows: shadowsOn },
    weather: previewWeather,
  });

  renderer.render(scene, camera);
  frames += 1;
  api.frames = frames;

  if (!glChecked) {
    glChecked = true;
    const gl = renderer.getContext();
    firstGlError = gl.getError();
    api.glError = firstGlError;
    if (firstGlError !== gl.NO_ERROR) errors.push('gl.getError after first frame: ' + firstGlError);
  }

  if (frames === 3 || frames % 20 === 0) {
    const info = renderer.info.render;
    lastStats = env.getStats();
    api.stats = lastStats;
    api.info = { calls: info.calls, triangles: info.triangles };
    api.fps = Math.round(fps * 10) / 10;
    api.cameraWorld = [camWorld.x, camWorld.y, camWorld.z];
    api.aircraftWorld = [ac.x, ac.y, ac.z];
    api.ready = true;
    if (hud) {
      hud.textContent = [
        'RANGE-02 · ENV PREVIEW · ' + scenario.toUpperCase() + ' · ' + quality.toUpperCase() + ' · WEATHER ' + (previewWeather ?? 'default').toUpperCase(),
        'fps ' + api.fps.toFixed(1) + ' | draws ' + info.calls + ' | tris ' + Math.round(info.triangles / 1000) + 'k | env.triangles ' + lastStats.triangles,
        'cloudLayers ' + lastStats.cloudLayers + ' | billboards ' + lastStats.cloudBillboards + ' | streaks ' + lastStats.airflowStreaks,
        'inCloud ' + lastStats.inCloudFactor.toFixed(3) + ' | stars ' + lastStats.starVisibility.toFixed(2) + ' | zenith ' + lastStats.skyZenithHex + ' | horizon ' + lastStats.skyHorizonHex,
        'alt ' + Math.round(ac.y) + ' m | sun ' + sunEl + '° | meanFlow ' + [lastStats.meanRelativeFlowWorldMps.x, lastStats.meanRelativeFlowWorldMps.y, lastStats.meanRelativeFlowWorldMps.z].map((v) => v.toFixed(1)).join(', '),
        'errors ' + errors.length,
      ].join('\n');
    }
    if (statsPre) statsPre.textContent = JSON.stringify(api);
    document.title = 'ENV-READY ' + scenario + ' ' + quality + ' calls=' + info.calls + ' tris=' + lastStats.triangles + ' err=' + errors.length;
    document.body.dataset.ready = '1';
  }
}

function frame(now: number): void {
  const real = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  const dt = still ? 1 / 60 : real;
  if (!still) fps = fps === 0 ? 1 / Math.max(1e-3, real) : fps * 0.92 + (1 / Math.max(1e-3, real)) * 0.08;
  simTime += dt * timeScale;
  try {
    step(dt);
  } catch (err) {
    errors.push('step exception: ' + String((err as Error).stack || err));
    document.title = 'ENV-ERROR ' + errors.length;
    return;
  }
  if (still && frames >= 30) {
    api.fps = fps;
    return;
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

requestAnimationFrame((now) => {
  lastNow = now;
  frame(now);
});

// Expose a few extras for QA/debug.
(window as unknown as { __ENV_PREVIEW_EXTRA__: unknown }).__ENV_PREVIEW_EXTRA__ = {
  env, renderer, scene, camera, CLOUD_LAYERS, computeSkySample,
};
