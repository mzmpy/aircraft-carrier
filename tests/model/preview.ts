import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createAircraft } from '../../src/model/index';
import { DEFAULT_AIRCRAFT_VISUAL, PART_PROVENANCE } from '../../src/shared/contracts';
import type { AircraftHandles, AircraftVisualState, EvidenceOverlayMode, FinishVariant, QualityTier } from '../../src/shared/contracts';

const params = new URLSearchParams(window.location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Procedural gradient sky dome (no network, no external HDR).
const skyGeo = new THREE.SphereGeometry(400, 32, 16);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { topC: { value: new THREE.Color('#355878') }, botC: { value: new THREE.Color('#B8C8D4') } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 topC; uniform vec3 botC; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y*1.4+0.1, 0.0, 1.0); gl_FragColor = vec4(mix(botC, topC, pow(h,0.7)), 1.0); }',
});
const sky = new THREE.Mesh(skyGeo, skyMat);
scene.add(sky);

const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new RoomEnvironment();
scene.environment = pmrem.fromScene(envScene, 0.04).texture;
envScene.dispose?.();

const hemi = new THREE.HemisphereLight('#C9DFF5', '#686257', 1.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#FFF4E2', 3.1);
sun.position.set(-22, 34, -26);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 110;
sun.shadow.bias = -0.0003;
scene.add(sun);
const rim = new THREE.DirectionalLight('#C7DEFF', 1.2);
rim.position.set(24, 12, 30);
scene.add(rim);

// Dry lake bed ground plane at y = -cgHeightAboveGroundM (-2.6 m).
const ground = new THREE.Mesh(new THREE.CircleGeometry(180, 64), new THREE.MeshStandardMaterial({ color: '#B5B0A2', roughness: 0.95, metalness: 0 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -2.6;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(60, 30, '#7A766C', '#989386');
grid.position.y = -2.595;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.05, 600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.maxDistance = 90;
controls.minDistance = 1.2;

let aircraft: AircraftHandles = createAircraft({ quality: 'high' });
scene.add(aircraft.root);
let currentState: AircraftVisualState = structuredClone(DEFAULT_AIRCRAFT_VISUAL);
let currentView = 'front-quarter';
let groundMode = true;

type ViewPreset = { pos: [number, number, number]; target: [number, number, number]; up?: [number, number, number]; ground?: boolean };
const VIEWS: Record<string, ViewPreset> = {
  front: { pos: [0, 1.0, -26], target: [0, -0.35, -1.5] },
  top: { pos: [0, 37, 0.76], target: [0, 0, 0.76], up: [0, 0, -1], ground: false },
  'rear-quarter': { pos: [16.5, 6.8, 22.5], target: [0, 0.3, 1.5] },
  'front-quarter': { pos: [-16, 6.4, -21], target: [0, 0.1, -1.0] },
  rear: { pos: [0, 2.2, 22.5], target: [0, 0.2, 3] },
  side: { pos: [26, 1.4, 0.7], target: [0, 0.0, 0.7] },
  'm6-airbrake': { pos: [17, 5.5, 21], target: [0, 0.2, 2] },
  'canopy-closeup': { pos: [-3.8, 3.2, -9.4], target: [0, 0.72, -5.2] },
  'nozzle-closeup': { pos: [5.2, 2.5, 16.5], target: [0.2, 0.2, 9.3] },
  'gear-closeup': { pos: [-8.6, -1.55, -2.7], target: [-2.95, -1.35, 2.2] },
  underside: { pos: [-11, -9.5, -13], target: [0, -0.4, 0], ground: false },
};

function setView(name: string): void {
  const v = VIEWS[name] ?? VIEWS['front-quarter'];
  currentView = name in VIEWS ? name : 'front-quarter';
  camera.up.set(...(v.up ?? [0, 1, 0]));
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.update();
  groundMode = v.ground !== false;
  ground.visible = groundMode;
  grid.visible = groundMode;
  updateHud();
  renderOnce();
}

function updateHud(): void {
  const hud = document.getElementById('hud')!;
  const s = aircraft.getStats();
  const st = aircraft.getVisualState();
  hud.innerHTML = `J-36 P2 · UNOFFICIAL PROCEDURAL RECONSTRUCTION · SIM<br>` +
    `view=${currentView} quality=${aircraft.quality} tri=${s.triangles} draws=${s.drawCallEstimate} mats=${s.materialCount}<br>` +
    `gear=${st.gearPosition01.toFixed(2)} canopy=${st.canopyOpen01.toFixed(2)} AB/sbr=${st.surfacesDeg['sbr-l-up'].toFixed(0)}° TVC=${st.tvcPitchDeg.toFixed(1)}°/ ${st.tvcYawDeg.toFixed(1)}°`;
}

function renderOnce(): void {
  controls.update();
  renderer.render(scene, camera);
  updateHud();
}

function applyState(patch: Partial<AircraftVisualState>): void {
  currentState = { ...currentState, ...patch, surfacesDeg: { ...currentState.surfacesDeg, ...(patch.surfacesDeg ?? {}) } };
  aircraft.applyVisualState(currentState);
  ground.visible = groundMode && currentState.gearPosition01 > 0.95;
  grid.visible = ground.visible;
  renderOnce();
}

function setQuality(q: QualityTier): void {
  aircraft.setQuality(q);
  aircraft.applyVisualState(currentState);
  renderOnce();
}

function resetModel(q: QualityTier = 'high'): void {
  scene.remove(aircraft.root);
  aircraft.dispose();
  aircraft = createAircraft({ quality: q });
  scene.add(aircraft.root);
  aircraft.applyVisualState(currentState);
  renderOnce();
}

// Minimal manual inspection buttons.
const panel = document.getElementById('panel')!;
for (const key of Object.keys(VIEWS)) {
  const b = document.createElement('button');
  b.textContent = key;
  b.onclick = () => setView(key);
  panel.appendChild(b);
}
const actions: [string, () => void][] = [
  ['toggle gear', () => applyState({ gearPosition01: currentState.gearPosition01 > 0.5 ? 0 : 1 })],
  ['toggle canopy', () => applyState({ canopyOpen01: currentState.canopyOpen01 > 0.5 ? 0 : 1 })],
  ['airbrake 45°', () => applyState({ surfacesDeg: { ...currentState.surfacesDeg, 'sbr-l-up': 45, 'sbr-l-lo': 45, 'sbr-r-up': 45, 'sbr-r-lo': 45 } })],
  ['reset surfaces', () => applyState({ surfacesDeg: { ...DEFAULT_AIRCRAFT_VISUAL.surfacesDeg } })],
  ['TVC demo', () => applyState({ tvcPitchDeg: 15, tvcYawDeg: 8 })],
  ['evidence lens', () => { const next: EvidenceOverlayMode = aircraft.getVisualState() && overlayOn ? 'off' : 'grade'; overlayOn = !overlayOn; aircraft.setEvidenceOverlay(next); renderOnce(); }],
  ['finish variant', () => { finish = finish === 'p2-baseline' ? 'conformal-study' : 'p2-baseline'; aircraft.setFinishVariant(finish as FinishVariant); renderOnce(); }],
  ['quality high/med/low', () => { qIdx = (qIdx + 1) % 3; setQuality((['high', 'medium', 'low'] as const)[qIdx]); }],
];
let overlayOn = false, finish = 'p2-baseline', qIdx = 0;
for (const [label, fn] of actions) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; panel.appendChild(b); }
void PART_PROVENANCE;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderOnce();
});

function animateLoop() {
  requestAnimationFrame(animateLoop);
  renderOnce();
}
setView('front-quarter');
animateLoop();

(window as unknown as Record<string, unknown>).__preview = {
  ready: true,
  setView,
  applyState,
  setQuality,
  resetModel,
  setFinish: (v: FinishVariant) => { aircraft.setFinishVariant(v); renderOnce(); },
  setOverlay: (m: EvidenceOverlayMode) => { aircraft.setEvidenceOverlay(m); renderOnce(); },
  setWireframe: (on: boolean) => { aircraft.setWireframe(on); renderOnce(); },
  stats: () => aircraft.getStats(),
  hideGround: (h: boolean) => { ground.visible = !h; grid.visible = !h; renderOnce(); },
  gpuMemory: () => ({ geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  runGpuStress: (cycles = 20) => {
    const stressScene = new THREE.Scene();
    const stressCam = new THREE.PerspectiveCamera(35, 1.5, 0.1, 200);
    stressCam.position.set(14, 6, 18);
    stressCam.lookAt(0, 0, 0);
    // Warm-up cycle establishes program/material cache baseline.
    const warm = createAircraft({ quality: 'high' });
    stressScene.add(warm.root);
    renderer.render(stressScene, stressCam);
    warm.dispose();
    stressScene.clear();
    renderer.renderLists.dispose();
    const baseline = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    for (let i = 0; i < cycles; i++) {
      const a = createAircraft({ quality: i % 3 === 0 ? 'high' : i % 3 === 1 ? 'medium' : 'low' });
      stressScene.add(a.root);
      renderer.render(stressScene, stressCam);
      a.dispose();
      stressScene.clear();
      renderer.renderLists.dispose();
    }
    const after = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    return { cycles, baseline, after, delta: { geometries: after.geometries - baseline.geometries, textures: after.textures - baseline.textures } };
  },
};
