import * as THREE from 'three';
import {
  AIRFRAME_PART_IDS, DEFAULT_AIRCRAFT_CONFIG, DEFAULT_AIRCRAFT_VISUAL,
  DEFAULT_SEED, PART_PROVENANCE, P2_GEOMETRY, QUALITY_TIER_SPECS, SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS,
} from '../shared/contracts';
import type {
  AirframePartId, AircraftAnchorId, AircraftConfig, AircraftHandles, AircraftRenderStats,
    AircraftVisualState, CreateAircraftOptions, EvidenceOverlayMode, FinishVariant,
  QualityTier, SurfaceId, Vec3,
} from '../shared/contracts';
import { clamp, deepMerge, degToRad, lerp } from './mathUtils';
import { createPlanform, SURFACE_LAYOUT } from './planform';
import type { Planform } from './planform';
import { createProceduralTextures } from './textures';
import { createMaterials, MaterialController } from './materials';
import { buildBodyZones, buildBayDoorPlate, buildRadomePatch } from './body';
import { buildIntakeGeometry } from './intakes';
import { buildSurfaceRigGeometry, surfacePivotBasePosition } from './surfaces';
import { buildNozzleGeometries, nozzleXPositions } from './nozzles';
import { mergeParts } from './geometry';
import {
  applyGearKinematics, buildBayCollarGeometry, buildGearDoorLocalGeometry, buildStrutAssemblyGeometry,
  gearDoorSpecsFor, gearRigSpecs, tireGeometryFor,
} from './gear';
import {
  buildCanopyGeometry, buildConformalDorsalGeometry, buildEoApertureGeometry, buildLightGeometries,
  buildMarkingGeometry, buildPitotGeometry, buildRfApertureGeometry,
} from './details';

function cloneVisualState(s: AircraftVisualState): AircraftVisualState {
  return {
    surfacesDeg: { ...s.surfacesDeg },
    gearPosition01: s.gearPosition01, canopyOpen01: s.canopyOpen01,
    tvcPitchDeg: s.tvcPitchDeg, tvcYawDeg: s.tvcYawDeg,
    throttle01: s.throttle01, afterburner01: s.afterburner01,
    speedMps: s.speedMps, ambientPressurePa: s.ambientPressurePa, lightsOn: s.lightsOn,
  };
}

function mergeConfig(options?: CreateAircraftOptions): AircraftConfig {
  const merged = deepMerge<AircraftConfig>(DEFAULT_AIRCRAFT_CONFIG, options?.config);
  if (merged.variant !== 'P2') throw new Error('Only P2 variant is supported');
  return merged;
}

interface TireRecord {
  mesh: THREE.Mesh;
  specIndex: number;
  sideSign: -1 | 1;
}

export function createAircraft(options?: CreateAircraftOptions): AircraftHandles {
  const config = mergeConfig(options);
  const seed = Number.isFinite(options?.seed) ? Math.floor(options!.seed!) : DEFAULT_SEED;
  let currentQuality: QualityTier = options?.quality ?? 'high';
  if (!QUALITY_TIER_SPECS[currentQuality]) currentQuality = 'high';
  const planform = createPlanform(config.geometry);

  // GPU resource registries (every geometry/material/texture disposed exactly once).
  const liveGeometries = new Set<THREE.BufferGeometry>();
  const liveMaterials = new Set<THREE.Material>();
  const liveTextures = new Set<THREE.Texture>();
  const emptyGeometry = new THREE.BufferGeometry();
  emptyGeometry.name = 'lod-hidden-empty';
  emptyGeometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  emptyGeometry.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
  liveGeometries.add(emptyGeometry);

  const textures = createProceduralTextures(seed, currentQuality);
  for (const t of textures.all) liveTextures.add(t);
  const mats = createMaterials(textures);
  const materialCtl = new MaterialController(mats, liveMaterials);

  const root = new THREE.Group();
  root.name = 'J36_P2_Airframe';
  root.scale.set(1, 1, 1);
  root.userData.variant = 'P2';

  // 24 persistent semantic part groups (identity local transform under root).
  const parts = {} as Record<AirframePartId, THREE.Object3D>;
  for (const id of AIRFRAME_PART_IDS) {
    const g = new THREE.Group();
    g.name = id;
    g.userData.airframePartId = id;
    g.userData.evidenceGrade = PART_PROVENANCE[id].grade;
    root.add(g);
    parts[id] = g;
  }

  // Helper to make a tagged Group (non-mesh) with explicit part ancestry.
  const makeGroup = (name: string, parent: THREE.Object3D, partId?: AirframePartId): THREE.Group => {
    const g = new THREE.Group();
    g.name = name;
    if (partId) { g.userData.airframePartId = partId; g.userData.evidenceGrade = PART_PROVENANCE[partId].grade; }
    parent.add(g);
    return g;
  };

  const makeMesh = (name: string, parent: THREE.Object3D, partId: AirframePartId, mat: THREE.Material, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(emptyGeometry, mat);
    m.name = name;
    m.userData.airframePartId = partId;
    m.userData.evidenceGrade = PART_PROVENANCE[partId].grade;
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    allSlotMeshes.push(m);
    return m;
  };
  const allSlotMeshes: THREE.Mesh[] = [];
  const setMeshGeometry = (m: THREE.Mesh, g: THREE.BufferGeometry | null): void => {
    const old = m.geometry;
    if (old && old !== g && old !== emptyGeometry && liveGeometries.has(old)) {
      liveGeometries.delete(old);
      old.dispose();
    }
    if (g) {
      g.clearGroups();
      sanitizeNormals(g);
      liveGeometries.add(g);
      m.geometry = g;
      m.visible = true;
    } else {
      m.geometry = emptyGeometry;
      m.visible = false;
    }
  };

  // ---- Persistent moving pivots & part anchors structure ----
  const surfaces = {} as Record<SurfaceId, THREE.Object3D>;
  const surfaceMarkers: Record<SurfaceId, THREE.Object3D> = {} as Record<SurfaceId, THREE.Object3D>;
  const surfaceYaw: Record<SurfaceId, number> = {} as Record<SurfaceId, number>;
  const surfaceMeshes: Record<SurfaceId, THREE.Mesh> = {} as Record<SurfaceId, THREE.Mesh>;
  for (const id of SURFACE_IDS) {
    const layout = SURFACE_LAYOUT[id];
    const parentPart = parts[layout.partId];
    const base = surfacePivotBasePosition(planform, id);
    const pivot = new THREE.Group();
    pivot.name = `pivot_${id}`;
    pivot.rotation.order = 'YXZ';
    pivot.position.copy(base.position);
    pivot.rotation.y = base.yaw;
    parentPart.add(pivot);
    surfaceYaw[id] = base.yaw;
    surfaces[id] = pivot;
    const marker = new THREE.Object3D();
    marker.name = `TE_marker_${id}`;
    marker.userData.surfaceMarker = 'trailing-edge';
    marker.userData.isTrailingEdgeMarker = true;
    pivot.add(marker);
    surfaceMarkers[id] = marker;
    surfaceMeshes[id] = makeMesh(`surface_${id}`, pivot, layout.partId, mats.skin, true);
  }

  // Nozzles: fixed shroud in part group + movable nozzle pivot with internal flap pivots, plume and camera anchors.
  const nozPartIds: [AirframePartId, AirframePartId, AirframePartId] = ['tvc-nozzle-left', 'tvc-nozzle-center', 'tvc-nozzle-right'];
  const nozXs = nozzleXPositions(planform);
  const nozzlesArr: THREE.Object3D[] = [];
  const nozzleHousingMeshes: THREE.Mesh[] = [];
  const nozzleMainMeshes: THREE.Mesh[] = [];
  const nozzleUpperFlapPivots: THREE.Object3D[] = [];
  const nozzleLowerFlapPivots: THREE.Object3D[] = [];
  const nozzleUpperFlapMeshes: THREE.Mesh[] = [];
  const nozzleLowerFlapMeshes: THREE.Mesh[] = [];
  const plumeMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const pid = nozPartIds[i];
    const partGroup = parts[pid];
    const zG = planform.zOfNorm(0.889);
    nozzleHousingMeshes.push(makeMesh(`nozzle-housing-${i}`, partGroup, pid, mats.skin, true));
    const np = makeGroup(`nozzle-pivot-${i}`, partGroup, pid);
    np.position.set(nozXs[i], P2_GEOMETRY.nozzleCenterYBodyM, zG);
    np.rotation.order = 'YXZ';
    nozzlesArr.push(np);
    nozzleMainMeshes.push(makeMesh(`nozzle-cage-${i}`, np, pid, mats.nozzleMetal, true));
    const upP = makeGroup(`nozzle-upper-flap-${i}`, np);
    const loP = makeGroup(`nozzle-lower-flap-${i}`, np);
    nozzleUpperFlapPivots.push(upP); nozzleLowerFlapPivots.push(loP);
    nozzleUpperFlapMeshes.push(makeMesh(`nozzle-upper-petals-${i}`, upP, pid, mats.nozzleMetal, true));
    nozzleLowerFlapMeshes.push(makeMesh(`nozzle-lower-petals-${i}`, loP, pid, mats.nozzleMetal, true));
    const pl = makeMesh(`nozzle-plume-${i}`, np, pid, mats.plume, false);
    pl.userData.skipOverlay = true;
    pl.userData.excludeFromStructuralBounds = true;
    pl.renderOrder = 5;
    plumeMeshes.push(pl);
  }
  const nozzles: readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D] = [nozzlesArr[0], nozzlesArr[1], nozzlesArr[2]];

  // Canopy rear-hinge pivot under parts.canopy.
  const canopyPivot = makeGroup('canopy-hinge-pivot', parts.canopy, 'canopy');
  const canopyGlassMesh = makeMesh('canopy-glass', canopyPivot, 'canopy', mats.canopyGlass, false);
  canopyGlassMesh.renderOrder = 10;
  canopyGlassMesh.userData.skipOverlay = true;
  const canopyFrameMesh = makeMesh('canopy-sill-frame', canopyPivot, 'canopy', mats.skin, true);
  const canopyInteriorMesh = makeMesh('cockpit-twin-seats-huds', parts.canopy, 'canopy', mats.interior, false);

  // Landing gear persistent hierarchy (6 tire meshes never recreated as objects).
  const gearSpecs = gearRigSpecs(planform);
  const strutPivots: THREE.Object3D[] = [];
  const doorPivotLists: THREE.Object3D[][] = [];
  const strutMeshes: THREE.Mesh[] = [];
  const doorMeshes: THREE.Mesh[][] = [];
  const bayCollarMeshes: THREE.Mesh[] = [];
  const tireRecords: TireRecord[] = [];
  gearSpecs.forEach((spec, gi) => {
    const partGroup = parts[spec.partId];
    const sp = makeGroup(`gear-strut-pivot-${spec.key}`, partGroup);
    sp.position.set(spec.xM, spec.pivotY, spec.zM);
    strutPivots.push(sp);
    strutMeshes.push(makeMesh(`gear-strut-${spec.key}`, sp, spec.partId, mats.gearMetal, true));
    const unitGroup = makeGroup(`gear-unit-${spec.key}`, sp);
    unitGroup.userData.gearUnit = spec.key;
    unitGroup.position.set(0, -spec.strutLenM, 0);
    for (const sgn of [-1, 1] as const) {
      const tm = makeMesh(`tire-${spec.key}-${sgn < 0 ? 'in' : 'out'}`, unitGroup, spec.partId, mats.tire, true);
      tm.userData.isTire = true;
      tm.position.set(sgn * spec.wheelHalfSpacingM, 0, 0);
      tireRecords.push({ mesh: tm, specIndex: gi, sideSign: sgn });
    }
    const ds = gearDoorSpecsFor(planform, spec.key);
    const dps: THREE.Object3D[] = [];
    const dms: THREE.Mesh[] = [];
    ds.forEach((d, di) => {
      const dp = makeGroup(`gear-door-pivot-${spec.key}-${di}`, partGroup);
      dp.position.set(d.hingeX, d.hingeY, d.zM);
      dp.userData.doorSideSign = d.side;
      dp.userData.doorMaxOpenRad = d.maxOpenRad;
      dps.push(dp);
      dms.push(makeMesh(`gear-door-${spec.key}-${di}`, dp, spec.partId, mats.skin, true));
    });
    doorPivotLists.push(dps);
    doorMeshes.push(dms);
    bayCollarMeshes.push(makeMesh(`gear-bay-collar-${spec.key}`, partGroup, spec.partId, mats.skin, false));
  });

  // Static and conformal part meshes.
  const bodyCenterMesh = makeMesh('wing-body-center', parts['center-bay'], 'center-bay', mats.skin, true);
  const bodyLeftMesh = makeMesh('wing-body-left', parts['elevon-left'], 'elevon-left', mats.skin, true);
  const bodyRightMesh = makeMesh('wing-body-right', parts['elevon-right'], 'elevon-right', mats.skin, true);
  const centerBayDoorsMesh = makeMesh('center-bay-serrated-doors', parts['center-bay'], 'center-bay', mats.skin, false);
  const sideBayLeftMesh = makeMesh('side-bay-left-door-outline', parts['side-bay-left'], 'side-bay-left', mats.skin, false);
  const sideBayRightMesh = makeMesh('side-bay-right-door-outline', parts['side-bay-right'], 'side-bay-right', mats.skin, false);
  const radomeMesh = makeMesh('radome-conformal-skin', parts['nose-radome'], 'nose-radome', mats.radome, true);
  const conformalDorsalMesh = makeMesh('dorsal-conformal-panels', parts['conformal-panel-dorsal'], 'conformal-panel-dorsal', mats.conformal, false);
  const intakeMeshes: THREE.Mesh[] = [
    makeMesh('dorsal-dsi-hollow', parts['dorsal-dsi'], 'dorsal-dsi', mats.skin, true),
    makeMesh('ventral-dsi-left-hollow', parts['ventral-dsi-left'], 'ventral-dsi-left', mats.skin, true),
    makeMesh('ventral-dsi-right-hollow', parts['ventral-dsi-right'], 'ventral-dsi-right', mats.skin, true),
  ];
  const eoLeft = buildEoApertureGeometry(planform, -1);
  const eoRight = buildEoApertureGeometry(planform, 1);
  const rfLeft = buildRfApertureGeometry(planform, -1);
  const rfRight = buildRfApertureGeometry(planform, 1);
  const eoLeftMesh = makeMesh('eo-window-left', parts['eo-aperture-left'], 'eo-aperture-left', mats.eo, false);
  const eoRightMesh = makeMesh('eo-window-right', parts['eo-aperture-right'], 'eo-aperture-right', mats.eo, false);
  const rfLeftMesh = makeMesh('rf-aperture-left', parts['rf-aperture-left'], 'rf-aperture-left', mats.rf, false);
  const rfRightMesh = makeMesh('rf-aperture-right', parts['rf-aperture-right'], 'rf-aperture-right', mats.rf, false);
  void eoLeftMesh; void eoRightMesh; void rfLeftMesh; void rfRightMesh;
  const pitotMesh = makeMesh('air-data-probe-pitot', parts['air-data-probe'], 'air-data-probe', mats.probe, false);

  const navPortMesh = makeMesh('nav-light-port-red', parts['elevon-left'], 'elevon-left', mats.navRed, false);
  const navStbdMesh = makeMesh('nav-light-starboard-green', parts['elevon-right'], 'elevon-right', mats.navGreen, false);
  const formationLightMesh = makeMesh('formation-light-strips', parts['conformal-panel-dorsal'], 'conformal-panel-dorsal', mats.strobe, false);
  for (const lm of [navPortMesh, navStbdMesh, formationLightMesh]) lm.userData.skipOverlay = true;

  const markingsMesh = makeMesh('restrained-markings-decals', parts['conformal-panel-dorsal'], 'conformal-panel-dorsal', mats.decal, false);
  markingsMesh.userData.skipOverlay = true;
  markingsMesh.renderOrder = 3;

  // ---- 15 camera/telemetry anchors (all persistent identities) ----
  const anchors = {} as Record<AircraftAnchorId, THREE.Object3D>;
  const addAnchor = (id: AircraftAnchorId, parent: THREE.Object3D, pos: THREE.Vector3): THREE.Object3D => {
    const a = new THREE.Object3D();
    a.name = `anchor_${id}`;
    a.position.copy(pos);
    parent.add(a);
    anchors[id] = a;
    return a;
  };
  const zOf = planform.zOfNorm;
  addAnchor('cg', root, new THREE.Vector3(0, 0, 0));
  addAnchor('nose-tip', root, new THREE.Vector3(0, -0.12, planform.noseZ));
  addAnchor('tail-center', root, new THREE.Vector3(0, 0.05, planform.tailZ));
  addAnchor('canopy-cockpit', root, new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zOf(0.17)) + 0.85, zOf(0.17)));
  addAnchor('pilot-head', root, new THREE.Vector3(-0.47, planform.upperSurfaceYAtZ(-0.47, zOf(0.175)) + 0.56, zOf(0.175)));
  addAnchor('chase-base', root, new THREE.Vector3(0, 3.4, planform.tailZ + 15));
  addAnchor('wingtip-left', root, new THREE.Vector3(-planform.halfSpanM, 0.02, zOf(0.78)));
  addAnchor('wingtip-right', root, new THREE.Vector3(planform.halfSpanM, 0.02, zOf(0.78)));
  addAnchor('dorsal-top', root, new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zOf(0.33)) + 1.05, zOf(0.33)));
  addAnchor('gear-contact-nose', root, new THREE.Vector3(0, -planform.cgHeightAboveGroundM, gearSpecs[2].zM));
  addAnchor('gear-contact-left', root, new THREE.Vector3(gearSpecs[0].xM, -planform.cgHeightAboveGroundM, gearSpecs[0].zM));
  addAnchor('gear-contact-right', root, new THREE.Vector3(gearSpecs[1].xM, -planform.cgHeightAboveGroundM, gearSpecs[1].zM));
  // Nozzle camera anchors are attached under movable nozzle nodes (follow TVC).
  addAnchor('nozzle-left', nozzles[0], new THREE.Vector3(0, 0.065, planform.zOfNorm(0.94) - planform.zOfNorm(0.889) + 0.12));
  addAnchor('nozzle-center', nozzles[1], new THREE.Vector3(0, 0.065, planform.zOfNorm(0.94) - planform.zOfNorm(0.889) + 0.12));
  addAnchor('nozzle-right', nozzles[2], new THREE.Vector3(0, 0.065, planform.zOfNorm(0.94) - planform.zOfNorm(0.889) + 0.12));

  // ---- 24 hotspot partAnchors on part exteriors ----
  const partAnchors = {} as Record<AirframePartId, THREE.Object3D>;
  const addPartAnchor = (id: AirframePartId, pos: THREE.Vector3, parent?: THREE.Object3D) => {
    const a = new THREE.Object3D();
    a.name = `partAnchor_${id}`;
    a.position.copy(pos);
    (parent ?? parts[id]).add(a);
    partAnchors[id] = a;
  };
  addPartAnchor('nose-radome', new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zOf(0.06)) + 0.06, zOf(0.06)));
  // Canopy anchor rides on canopy pivot (filled after canopy rig built; create now with placeholder pos, updated on rebuild).
  addPartAnchor('canopy', new THREE.Vector3(), canopyPivot);
  addPartAnchor('dorsal-dsi', new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zOf(0.34)) + 0.95, zOf(0.34)));
  addPartAnchor('ventral-dsi-left', new THREE.Vector3(nozXs[0], -1.25, zOf(P2_GEOMETRY.ventralIntakeZNormMin) - 0.32));
  addPartAnchor('ventral-dsi-right', new THREE.Vector3(nozXs[2], -1.25, zOf(P2_GEOMETRY.ventralIntakeZNormMin) - 0.32));
  addPartAnchor('tvc-nozzle-left', new THREE.Vector3(-0.25, 0.22, planform.zOfNorm(0.935) - planform.zOfNorm(0.889)), nozzles[0]);
  addPartAnchor('tvc-nozzle-center', new THREE.Vector3(0, 0.22, planform.zOfNorm(0.935) - planform.zOfNorm(0.889)), nozzles[1]);
  addPartAnchor('tvc-nozzle-right', new THREE.Vector3(0.25, 0.22, planform.zOfNorm(0.935) - planform.zOfNorm(0.889)), nozzles[2]);
  for (const [side, u, id] of [[-1, 0.879, 'split-ruddervon-left'], [1, 0.879, 'split-ruddervon-right']] as const) {
    const zH = zOf(planform.zTeNorm(u) - 0.054), zT = zOf(planform.zTeNorm(u));
    addPartAnchor(id, new THREE.Vector3(side * u * planform.halfSpanM, planform.surfaceTopY(u, 0.5) + 0.1, lerp(zH, zT, 0.5)));
  }
  for (const [side, id] of [[-1, 'elevon-left'], [1, 'elevon-right']] as const) {
    const u = 0.44;
    const zH = zOf(planform.zTeNorm(u) - 0.046), zT = zOf(planform.zTeNorm(u));
    addPartAnchor(id, new THREE.Vector3(side * u * planform.halfSpanM, planform.surfaceTopY(u, 0.55) + 0.12, lerp(zH, zT, 0.55)));
  }
  addPartAnchor('main-gear-left', new THREE.Vector3(gearSpecs[0].xM - 0.35, planform.lowerSurfaceYAtZ(gearSpecs[0].xM, gearSpecs[0].zM) - 0.16, gearSpecs[0].zM));
  addPartAnchor('main-gear-right', new THREE.Vector3(gearSpecs[1].xM + 0.35, planform.lowerSurfaceYAtZ(gearSpecs[1].xM, gearSpecs[1].zM) - 0.16, gearSpecs[1].zM));
  addPartAnchor('nose-gear', new THREE.Vector3(0, planform.lowerSurfaceYAtZ(0, gearSpecs[2].zM) - 0.15, gearSpecs[2].zM));
  addPartAnchor('eo-aperture-left', eoLeft.anchorLocal, parts['eo-aperture-left']);
  addPartAnchor('eo-aperture-right', eoRight.anchorLocal, parts['eo-aperture-right']);
  addPartAnchor('rf-aperture-left', rfLeft.anchorLocal, parts['rf-aperture-left']);
  addPartAnchor('rf-aperture-right', rfRight.anchorLocal, parts['rf-aperture-right']);
  addPartAnchor('air-data-probe', new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, planform.noseZ + 0.15) + 0.05, planform.noseZ + 0.14));
  const cbZ = zOf(0.5);
  addPartAnchor('center-bay', new THREE.Vector3(0, planform.lowerSurfaceYAtZ(0, cbZ) - 0.12, cbZ));
  addPartAnchor('side-bay-left', new THREE.Vector3(-1.42, planform.lowerSurfaceYAtZ(-1.42, cbZ) - 0.1, cbZ));
  addPartAnchor('side-bay-right', new THREE.Vector3(1.42, planform.lowerSurfaceYAtZ(1.42, cbZ) - 0.1, cbZ));
  addPartAnchor('conformal-panel-dorsal', new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zOf(0.63)) + 0.08, zOf(0.63)));

  // ---- LOD rebuild (keeps all handle Object3Ds, keys and pivots identical) ----
  const rebuildLod = (tier: QualityTier): void => {
    const body = buildBodyZones(planform, tier, seed);
    setMeshGeometry(bodyCenterMesh, body.center);
    setMeshGeometry(bodyLeftMesh, body.left);
    setMeshGeometry(bodyRightMesh, body.right);
    setMeshGeometry(centerBayDoorsMesh, tier === 'low' ? null : buildBayDoorPlate(planform, tier, -1.08, 1.08, 0.29, 0.70, true));
    setMeshGeometry(sideBayLeftMesh, tier === 'low' ? null : buildBayDoorPlate(planform, tier, -1.63, -1.22, 0.44, 0.64, false));
    setMeshGeometry(sideBayRightMesh, tier === 'low' ? null : buildBayDoorPlate(planform, tier, 1.22, 1.63, 0.44, 0.64, false));
    setMeshGeometry(radomeMesh, tier === 'low' ? null : buildRadomePatch(planform, tier));
    const conformal = buildConformalDorsalGeometry(planform, tier);
    setMeshGeometry(conformalDorsalMesh, tier === 'low' ? null : conformal.geometry);

    setMeshGeometry(intakeMeshes[0], buildIntakeGeometry('dorsal', planform, tier));
    setMeshGeometry(intakeMeshes[1], buildIntakeGeometry('ventral-left', planform, tier));
    setMeshGeometry(intakeMeshes[2], buildIntakeGeometry('ventral-right', planform, tier));

    for (let i = 0; i < 3; i++) {
      const noz = buildNozzleGeometries(planform, nozXs[i], tier);
      setMeshGeometry(nozzleHousingMeshes[i], tier === 'low' ? null : noz.housing);
      if (tier === 'low') {
        // Merge fixed housing into single moving assembly local geometry at low LOD.
        const housingLocal = noz.housing.clone();
        housingLocal.translate(-nozXs[i], -P2_GEOMETRY.nozzleCenterYBodyM, -noz.gimbalZRoot);
        const merged = mergeParts([housingLocal, noz.combinedLocal]);
        setMeshGeometry(nozzleMainMeshes[i], merged);
      } else {
        setMeshGeometry(nozzleMainMeshes[i], noz.cageLocal);
      }
      setMeshGeometry(nozzleUpperFlapMeshes[i], tier === 'low' ? null : noz.upperFlapLocal);
      setMeshGeometry(nozzleLowerFlapMeshes[i], tier === 'low' ? null : noz.lowerFlapLocal);
      setMeshGeometry(plumeMeshes[i], noz.plumeLocal);
      plumeMeshes[i].position.copy(noz.exitCenterLocal);
    }

    for (const id of SURFACE_IDS) {
      const rig = buildSurfaceRigGeometry(planform, id, tier);
      setMeshGeometry(surfaceMeshes[id], rig.geometry);
      surfaceMarkers[id].position.copy(rig.markerLocal);
    }

    const canopy = buildCanopyGeometry(planform, tier);
    canopyPivot.position.copy(canopy.pivotPos);
    setMeshGeometry(canopyGlassMesh, canopy.glassLocal);
    setMeshGeometry(canopyFrameMesh, tier === 'low' ? null : canopy.frameLocal);
    setMeshGeometry(canopyInteriorMesh, canopy.interiorRoot);
    partAnchors.canopy.position.copy(canopy.apexLocal);

    gearSpecs.forEach((spec, gi) => {
      setMeshGeometry(strutMeshes[gi], buildStrutAssemblyGeometry(spec, tier));
      const ds = gearDoorSpecsFor(planform, spec.key);
      ds.forEach((d, di) => setMeshGeometry(doorMeshes[gi][di], tier === 'low' ? null : buildGearDoorLocalGeometry(d, tier)));
      setMeshGeometry(bayCollarMeshes[gi], tier === 'high' ? buildBayCollarGeometry(planform, spec, tier) : null);
    });
    for (const tr of tireRecords) setMeshGeometry(tr.mesh, tireGeometryFor(gearSpecs[tr.specIndex], tier));

    setMeshGeometry(eoLeftMesh, buildEoApertureGeometry(planform, -1).geometry);
    setMeshGeometry(eoRightMesh, buildEoApertureGeometry(planform, 1).geometry);
    setMeshGeometry(rfLeftMesh, tier === 'low' ? null : buildRfApertureGeometry(planform, -1).geometry);
    setMeshGeometry(rfRightMesh, tier === 'low' ? null : buildRfApertureGeometry(planform, 1).geometry);
    setMeshGeometry(pitotMesh, buildPitotGeometry(planform));

    const lights = buildLightGeometries(planform);
    setMeshGeometry(navPortMesh, lights.port);
    setMeshGeometry(navStbdMesh, lights.starboard);
    setMeshGeometry(formationLightMesh, tier === 'high' ? lights.formation : null);
    setMeshGeometry(markingsMesh, tier === 'low' ? null : buildMarkingGeometry(planform));

    materialCtl.applyOverlay(allSlotMeshes, materialCtl.getOverlayMode());
    materialCtl.setWireframe(materialCtl.getWireframe());
    materialCtl.setFinish(materialCtl.getFinish());
    applyVisualState(lastState);
  };

  const sanitizedSet = new WeakSet<THREE.BufferGeometry>();
  function sanitizeNormals(g: THREE.BufferGeometry): void {
    if (sanitizedSet.has(g)) return;
    sanitizedSet.add(g);
    const n = g.getAttribute('normal');
    if (!n) return;
    for (let i = 0; i < n.count; i++) {
      const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      if (!Number.isFinite(l) || l < 1e-4) n.setXYZ(i, 0, 1, 0);
    }
    n.needsUpdate = true;
  }

  // ---- State & articulation ----
  let lastState: AircraftVisualState = cloneVisualState(DEFAULT_AIRCRAFT_VISUAL);
  let disposed = false;

  function applyVisualState(state: AircraftVisualState): void {
    if (disposed) return;
    // Store last commanded values (deep copy), apply clamped targets synchronously.
    const incoming = state ?? DEFAULT_AIRCRAFT_VISUAL;
    const mergedSurfaces = { ...lastState.surfacesDeg, ...(incoming.surfacesDeg ?? {}) };
    lastState = cloneVisualState({
      surfacesDeg: mergedSurfaces,
      gearPosition01: Number.isFinite(incoming.gearPosition01) ? incoming.gearPosition01 : lastState.gearPosition01,
      canopyOpen01: Number.isFinite(incoming.canopyOpen01) ? incoming.canopyOpen01 : lastState.canopyOpen01,
      tvcPitchDeg: Number.isFinite(incoming.tvcPitchDeg) ? incoming.tvcPitchDeg : lastState.tvcPitchDeg,
      tvcYawDeg: Number.isFinite(incoming.tvcYawDeg) ? incoming.tvcYawDeg : lastState.tvcYawDeg,
      throttle01: Number.isFinite(incoming.throttle01) ? incoming.throttle01 : lastState.throttle01,
      afterburner01: Number.isFinite(incoming.afterburner01) ? incoming.afterburner01 : lastState.afterburner01,
      speedMps: Number.isFinite(incoming.speedMps) ? incoming.speedMps : lastState.speedMps,
      ambientPressurePa: Number.isFinite(incoming.ambientPressurePa) ? incoming.ambientPressurePa : lastState.ambientPressurePa,
      lightsOn: typeof incoming.lightsOn === 'boolean' ? incoming.lightsOn : lastState.lightsOn,
    });

    for (const id of SURFACE_IDS) {
      const lim = SURFACE_DEFLECTION_LIMITS_DEG[id];
      const deg = clamp(lastState.surfacesDeg[id] ?? 0, lim.min, lim.max);
      const layout = SURFACE_LAYOUT[id];
      const pivot = surfaces[id];
      if (layout.kind === 'sbr') {
        pivot.rotation.x = layout.leaf === 'up' ? -degToRad(deg) : degToRad(deg);
      } else {
        pivot.rotation.x = degToRad(deg);
      }
      pivot.rotation.y = surfaceYaw[id];
      pivot.rotation.z = 0;
      pivot.updateMatrix();
    }

    applyGearKinematics(gearSpecs, strutPivots, doorPivotLists, clamp(lastState.gearPosition01, 0, 1));
    for (const dp of doorPivotLists.flat()) dp.updateMatrix();
    for (const sp of strutPivots) sp.updateMatrix();

    const cOpen = clamp(lastState.canopyOpen01, 0, 1);
    canopyPivot.rotation.x = degToRad(28 * cOpen); // rear-hinge lifts forward canopy glass
    canopyPivot.updateMatrix();

    const pitch = clamp(lastState.tvcPitchDeg, -config.propulsion.tvcMaxPitchDeg, config.propulsion.tvcMaxPitchDeg);
    const yaw = clamp(lastState.tvcYawDeg, -config.propulsion.tvcMaxYawDeg, config.propulsion.tvcMaxYawDeg);
    for (let i = 0; i < 3; i++) {
      nozzles[i].rotation.set(degToRad(pitch), degToRad(yaw), 0);
      nozzles[i].updateMatrix();
      // Subtle relative throat-area modulation of inner petals (visible mechanical response, SIM).
      nozzleUpperFlapPivots[i].rotation.x = degToRad(-pitch * 0.12);
      nozzleLowerFlapPivots[i].rotation.x = degToRad(pitch * 0.12);
    }

    const th = clamp(lastState.throttle01, 0, 1), ab = clamp(lastState.afterburner01, 0, 1);
    const pressureFactor = clamp(Math.pow(101325 / Math.max(8000, lastState.ambientPressurePa), 0.25), 0.85, 1.45);
    const lenScale = (0.32 + 0.78 * th + 2.45 * ab) * pressureFactor;
    const widthScale = clamp(0.85 + 0.35 * pressureFactor - 0.2, 0.7, 1.35);
    (mats.plume.uniforms.uThrottle as { value: number }).value = th;
    (mats.plume.uniforms.uAB as { value: number }).value = ab;
    for (const pm of plumeMeshes) {
      pm.scale.set(widthScale, widthScale, lenScale);
      pm.visible = currentQuality !== 'low' && (th > 0.005 || ab > 0.005);
    }
    materialCtl.setLights(lastState.lightsOn);
    root.updateMatrixWorld(true);
  }

  rebuildLod(currentQuality);
  applyVisualState(lastState);

  const computeStats = (): AircraftRenderStats => {
    root.updateMatrixWorld(true);
    let triangles = 0, visibleMeshCount = 0, drawCallEstimate = 0;
    const materialsSeen = new Set<THREE.Material>();
    const texturesSeen = new Set<THREE.Texture>();
    root.traverseVisible((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const geom = m.geometry;
      const posAttr = geom.getAttribute('position');
      if (posAttr) {
        const tri = geom.index ? geom.index.count / 3 : posAttr.count / 3;
        const inst = (m as unknown as { isInstancedMesh?: boolean; count?: number }).isInstancedMesh ? ((m as unknown as { count: number }).count) : 1;
        triangles += tri * inst;
      }
      visibleMeshCount++;
      drawCallEstimate += geom.groups && geom.groups.length > 0 ? geom.groups.length : 1;
      const matList = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of matList) {
        materialsSeen.add(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap']) {
          const tex = rec[key] as THREE.Texture | null | undefined;
          if (tex && (tex as unknown as { isTexture?: boolean }).isTexture) texturesSeen.add(tex);
        }
        if ((mat as unknown as { isShaderMaterial?: boolean }).isShaderMaterial) {
          const uniforms = (mat as unknown as THREE.ShaderMaterial).uniforms;
          for (const u of Object.values(uniforms)) {
            const val = u.value as THREE.Texture | null;
            if (val && val.isTexture) texturesSeen.add(val);
          }
        }
      }
    });
    // Structural local bounding box (excludes additive exhaust plumes that extend behind tail).
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const boxMin = new THREE.Vector3(Infinity, Infinity, Infinity);
    const boxMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const corner = new THREE.Vector3();
    root.traverseVisible((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || m.userData.excludeFromStructuralBounds) return;
      const geom = m.geometry;
      if (!geom.boundingBox) geom.computeBoundingBox();
      const bb = geom.boundingBox;
      if (!bb || bb.isEmpty()) return;
      rel.multiplyMatrices(invRoot, m.matrixWorld);
      for (let ix = 0; ix < 2; ix++) for (let iy = 0; iy < 2; iy++) for (let iz = 0; iz < 2; iz++) {
        corner.set(ix ? bb.max.x : bb.min.x, iy ? bb.max.y : bb.min.y, iz ? bb.max.z : bb.min.z).applyMatrix4(rel);
        boxMin.min(corner); boxMax.max(corner);
      }
    });
    const minVec = new THREE.Vector3(0, 0, 0), maxVec = new THREE.Vector3(0, 0, 0);
    if (Number.isFinite(boxMin.x) && Number.isFinite(boxMax.x)) { minVec.copy(boxMin); maxVec.copy(boxMax); }
    const toVec3 = (v: THREE.Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
    return {
      quality: currentQuality, triangles, visibleMeshCount, drawCallEstimate,
      materialCount: materialsSeen.size, textureCount: texturesSeen.size,
      boundsLocalM: { min: toVec3(minVec), max: toVec3(maxVec) },
    };
  };

  const handle: AircraftHandles = {
    root,
    variant: 'P2',
    config,
    get quality() { return currentQuality; },
    anchors,
    partAnchors,
    parts,
    surfaces,
    nozzles,
    applyVisualState,
    getVisualState: () => cloneVisualState(lastState),
    setSurfaceDeflection(id: SurfaceId, deflectionDeg: number): void {
      if (!(id in surfaces)) throw new Error(`Unknown surface id: ${id}`);
      const next = cloneVisualState(lastState);
      next.surfacesDeg[id] = deflectionDeg;
      applyVisualState(next);
    },
    setGearPosition(position01: number): void {
      const next = cloneVisualState(lastState);
      next.gearPosition01 = position01;
      applyVisualState(next);
    },
    setCanopyOpen(open01: number): void {
      const next = cloneVisualState(lastState);
      next.canopyOpen01 = open01;
      applyVisualState(next);
    },
    setFinishVariant(variant: FinishVariant): void {
      materialCtl.setFinish(variant);
    },
    setEvidenceOverlay(mode: EvidenceOverlayMode): void {
      materialCtl.applyOverlay(allSlotMeshes, mode);
    },
    setWireframe(enabled: boolean): void {
      materialCtl.setWireframe(enabled);
    },
    setQuality(tier: QualityTier): void {
      if (disposed || tier === currentQuality || !QUALITY_TIER_SPECS[tier]) return;
      currentQuality = tier;
      rebuildLod(tier);
    },
    getAnchorWorldPosition(id: AircraftAnchorId, target: THREE.Vector3): THREE.Vector3 {
      root.updateMatrixWorld(true);
      return anchors[id].getWorldPosition(target);
    },
    getPartWorldPosition(id: AirframePartId, target: THREE.Vector3): THREE.Vector3 {
      root.updateMatrixWorld(true);
      return partAnchors[id].getWorldPosition(target);
    },
    getStats: computeStats,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (root.parent) root.parent.remove(root);
      for (const g of liveGeometries) g.dispose();
      liveGeometries.clear();
      for (const t of liveTextures) t.dispose();
      liveTextures.clear();
      materialCtl.disposeAll(); // disposes all tracked materials in liveMaterials once
      root.clear();
    },
  };

  return handle;
}
