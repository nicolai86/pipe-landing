/**
 * sim-laser-head.js - 3D Fiber / CO2 Laser Cutting Head & Dynamic Beam Renderer
 *
 * Matches the simulator.js Three.js scene coordinate convention:
 *   - Nozzle tip orifice sits at local Y = 0
 *   - Head body extends upward along +Y
 *   - Laser beam cone projects downward along -Y toward the workpiece surface
 *
 * Exports ES module helpers for simulator.js and Node tests, and attaches
 * `window.SimLaserHead` when running in a browser context.
 */

export const LASER_HEAD_GEOMETRY = Object.freeze({
  // Tapered copper cutting nozzle (physical typical double/single-layer M11 nozzle)
  nozzleTopRadiusMm: 3.4,
  nozzleTipRadiusMm: 0.9,
  nozzleHeightMm: 5.0,
  nozzleCenterYMm: 2.5,
  // White ceramic capacitive height-sensor ring above the copper nozzle
  ceramicTopRadiusMm: 6.8,
  ceramicBotRadiusMm: 3.6,
  ceramicHeightMm: 4.5,
  ceramicCenterYMm: 7.25,
  // Brass/anodized lock nut retaining ring
  lockRingTopRadiusMm: 8.2,
  lockRingBotRadiusMm: 6.8,
  lockRingHeightMm: 4.5,
  lockRingCenterYMm: 11.75,
  // Lower focusing lens barrel
  barrelTopRadiusMm: 9.0,
  barrelBotRadiusMm: 8.2,
  barrelHeightMm: 34.0,
  barrelCenterYMm: 31.0,
  // Upper fiber collimator / mounting neck
  neckTopRadiusMm: 7.0,
  neckBotRadiusMm: 9.0,
  neckHeightMm: 14.0,
  neckCenterYMm: 55.0,
  // Coaxial laser beam cone (visible standoff + kerf plume below nozzle tip)
  beamOuterRadiusMm: 1.1,
  beamOuterHeightMm: 4.5,
  beamOuterCenterYMm: -2.25,
  beamCoreRadiusMm: 0.45,
  beamCoreHeightMm: 4.2,
  beamCoreCenterYMm: -2.1,
  radialSegments: 24,
  beamRadialSegments: 16
});

export const LASER_HEAD_COLORS = Object.freeze({
  copperNozzle: 0xd97706,
  ceramicRing: 0xf8fafc,
  lockRing: 0xb45309,
  bodyAnodized: 0x0f172a,
  collimatorNeck: 0x1e293b,
  beamCut: 0x38bdf8,
  beamScribe: 0xa78bfa,
  beamCore: 0xffffff
});

// Physical/HMI optical intensity bounds (normalized 0..1 power -> opacity/emissive/light)
const BEAM_MIN_ACTIVE_POWER = 0.08;
const BEAM_OPACITY_BASE = 0.18;
const BEAM_OPACITY_SPAN = 0.77;
const BEAM_CORE_OPACITY_BASE = 0.25;
const BEAM_CORE_OPACITY_SPAN = 0.73;
const BEAM_EMISSIVE_BASE = 0.6;
const BEAM_EMISSIVE_SPAN = 2.8;
const BEAM_CORE_EMISSIVE_BASE = 1.0;
const BEAM_CORE_EMISSIVE_SPAN = 3.5;
const BEAM_LIGHT_MAX_INTENSITY = 3.4;
const BEAM_LIGHT_DISTANCE_MM = 120;
const BEAM_SCRIBE_POWER_FACTOR = 0.45;
const DEFAULT_MAX_POWER_PCT = 100.0;

const LASER_PROCESS_KINDS = new Set(['fiber_laser', 'fiberlaser', 'fiber', 'co2_laser', 'co2laser', 'co2']);
const LASER_DIALECTS = new Set(['simcnc_laser', 'cypcut_fscut']);
const LASER_GCODE_RE = /\b(?:simcnc_laser|cypcut_fscut|fiber_laser|co2_laser)\b/i;

function reportError(err, action, extra) {
  const errObj = err instanceof Error ? err : new Error(String(err || 'SimLaserHead error'));
  if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
    window.RotaryErrors.capture(errObj, Object.assign({
      module: 'sim-laser-head',
      action: action || 'simLaserHead',
      kind: 'caught_error'
    }, extra || {}));
  }
}

/**
 * Normalizes a power reading to [0, 1].
 * Accepts explicit powerPct (0..100), or powerWatts/maxPowerWatts.
 */
export function normalizeLaserPower(state = {}) {
  const s = state || {};
  if (typeof s.powerPct === 'number' && Number.isFinite(s.powerPct)) {
    return Math.max(0, Math.min(1, s.powerPct / DEFAULT_MAX_POWER_PCT));
  }
  if (
    typeof s.powerWatts === 'number' && Number.isFinite(s.powerWatts) &&
    typeof s.maxPowerWatts === 'number' && Number.isFinite(s.maxPowerWatts) &&
    s.maxPowerWatts > 0
  ) {
    return Math.max(0, Math.min(1, s.powerWatts / s.maxPowerWatts));
  }
  if (typeof s.power === 'number' && Number.isFinite(s.power)) {
    const scaled = s.power > 1.0 ? s.power / DEFAULT_MAX_POWER_PCT : s.power;
    return Math.max(0, Math.min(1, scaled));
  }
  if (s.isScribe) {
    return BEAM_SCRIBE_POWER_FACTOR;
  }
  return s.isFiring ? 1.0 : 0.0;
}

/**
 * Determines whether the given stock/machine/G-code context represents a laser process.
 */
export function isLaserProcess(stockInfoOrMachine, gcodeText) {
  try {
    const badges = (typeof window !== 'undefined' && window.RotaryMachinesProcessBadges)
      ? window.RotaryMachinesProcessBadges
      : null;

    const inspectObj = (obj) => {
      if (!obj || typeof obj !== 'object') return null;
      const adv = (obj.advanced && typeof obj.advanced === 'object') ? obj.advanced : obj;
      const pk = String(adv.processKind || adv.process_kind || obj.processKind || obj.process_kind || '').trim().toLowerCase();
      if (pk) {
        if (badges && typeof badges.isLaserProcessKind === 'function') {
          return badges.isLaserProcessKind(pk);
        }
        return LASER_PROCESS_KINDS.has(pk);
      }
      const dialect = String(adv.controllerDialect || adv.controller_dialect || obj.controllerDialect || obj.controller_dialect || '').trim().toLowerCase();
      if (dialect) {
        return LASER_DIALECTS.has(dialect);
      }
      const caps = obj.capabilities || (adv && adv.capabilities);
      if (caps && (caps.supportsFlyCutting !== undefined || caps.supports_fly_cutting !== undefined)) {
        return Boolean(caps.supportsFlyCutting ?? caps.supports_fly_cutting);
      }
      return null;
    };

    const direct = inspectObj(stockInfoOrMachine);
    if (direct !== null) return direct;

    if (typeof gcodeText === 'string' && gcodeText.length > 0 && LASER_GCODE_RE.test(gcodeText.slice(0, 4096))) {
      return true;
    }

    if (typeof window !== 'undefined') {
      const fromActive = inspectObj(window.__activeMachine);
      if (fromActive !== null) return fromActive;
      const fromCfg = inspectObj(window.__sessionCfg);
      if (fromCfg !== null) return fromCfg;
    }

    return false;
  } catch (err) {
    reportError(err, 'isLaserProcess');
    return false;
  }
}

/**
 * Builds the conical fiber-laser nozzle head assembly matching simulator.js coordinates.
 * Returns { group, nozzleMesh, ceramicMesh, beamConeMesh, beamCoreMesh, beamLight }.
 */
export function buildLaserHeadModel(THREE, options = {}) {
  if (!THREE) {
    const err = new Error('THREE instance is required to build laser head model');
    reportError(err, 'buildLaserHeadModel');
    throw err;
  }

  const g = LASER_HEAD_GEOMETRY;
  const c = LASER_HEAD_COLORS;
  const head = new THREE.Group();
  head.name = 'laserHeadGroup';
  head.userData = { headKind: 'laser', processKind: options.processKind || 'fiber_laser' };

  const addCyl = (name, rTop, rBot, h, yCenter, matOpts) => {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, g.radialSegments);
    geo.translate(0, yCenter, 0);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matOpts));
    mesh.name = name;
    head.add(mesh);
    return mesh;
  };

  // Tapered copper nozzle tip (orifice at Y = 0)
  const nozzleMesh = addCyl(
    'laserNozzleTip',
    g.nozzleTopRadiusMm,
    g.nozzleTipRadiusMm,
    g.nozzleHeightMm,
    g.nozzleCenterYMm,
    { color: c.copperNozzle, metalness: 0.9, roughness: 0.2 }
  );

  // Ceramic sensor ring insulating the capacitive height probe
  const ceramicMesh = addCyl(
    'laserCeramicRing',
    g.ceramicTopRadiusMm,
    g.ceramicBotRadiusMm,
    g.ceramicHeightMm,
    g.ceramicCenterYMm,
    { color: c.ceramicRing, metalness: 0.1, roughness: 0.45 }
  );

  // Retaining nut collar
  addCyl(
    'laserLockRing',
    g.lockRingTopRadiusMm,
    g.lockRingBotRadiusMm,
    g.lockRingHeightMm,
    g.lockRingCenterYMm,
    { color: c.lockRing, metalness: 0.85, roughness: 0.3 }
  );

  // Main anodized focusing head barrel
  addCyl(
    'laserHeadBarrel',
    g.barrelTopRadiusMm,
    g.barrelBotRadiusMm,
    g.barrelHeightMm,
    g.barrelCenterYMm,
    { color: c.bodyAnodized, metalness: 0.72, roughness: 0.32 }
  );

  // Upper collimator neck
  addCyl(
    'laserCollimatorNeck',
    g.neckTopRadiusMm,
    g.neckBotRadiusMm,
    g.neckHeightMm,
    g.neckCenterYMm,
    { color: c.collimatorNeck, metalness: 0.75, roughness: 0.35 }
  );

  const makeBeamCone = (name, r, h, yCenter, colorHex, initialOpacity, initialEmissive) => {
    const geo = new THREE.ConeGeometry(r, h, g.beamRadialSegments);
    geo.rotateZ(Math.PI);
    geo.translate(0, yCenter, 0);
    const MatCtor = THREE.MeshStandardMaterial || THREE.MeshBasicMaterial;
    const matOpts = {
      color: colorHex,
      transparent: true,
      opacity: initialOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    };
    if (MatCtor === THREE.MeshStandardMaterial) {
      matOpts.emissive = colorHex;
      matOpts.emissiveIntensity = initialEmissive;
      matOpts.roughness = 0.2;
      matOpts.metalness = 0.0;
      matOpts.toneMapped = false;
    }
    const mesh = new THREE.Mesh(geo, new MatCtor(matOpts));
    mesh.name = name;
    mesh.visible = false;
    head.add(mesh);
    return mesh;
  };

  const beamConeMesh = makeBeamCone(
    'laserBeamCone',
    g.beamOuterRadiusMm,
    g.beamOuterHeightMm,
    g.beamOuterCenterYMm,
    c.beamCut,
    0,
    0
  );
  const beamCoreMesh = makeBeamCone(
    'laserBeamCore',
    g.beamCoreRadiusMm,
    g.beamCoreHeightMm,
    g.beamCoreCenterYMm,
    c.beamCore,
    0,
    0
  );

  const beamLight = new THREE.PointLight(c.beamCut, 0, BEAM_LIGHT_DISTANCE_MM);
  beamLight.name = 'laserBeamLight';
  beamLight.position.set(0, -0.5, 0);
  head.add(beamLight);

  return {
    group: head,
    headKind: 'laser',
    nozzleMesh,
    ceramicMesh,
    beamConeMesh,
    beamCoreMesh,
    beamLight
  };
}

/**
 * Updates laser beam cone visibility, opacity, emissive intensity, and point light
 * to reflect active cutting/engraving state and normalized power.
 */
export function updateLaserBeamState(headRefs, state = {}) {
  if (!headRefs || typeof headRefs !== 'object') return { active: false, power: 0, opacity: 0, emissiveIntensity: 0 };
  const s = state || {};
  const isFiring = Boolean(s.isFiring);
  const rawPower = isFiring ? normalizeLaserPower(s) : 0;
  const active = isFiring && rawPower > 0;
  const power = active ? Math.max(BEAM_MIN_ACTIVE_POWER, rawPower) : 0;

  const opacity = active ? (BEAM_OPACITY_BASE + BEAM_OPACITY_SPAN * power) : 0;
  const coreOpacity = active ? (BEAM_CORE_OPACITY_BASE + BEAM_CORE_OPACITY_SPAN * power) : 0;
  const emissiveIntensity = active ? (BEAM_EMISSIVE_BASE + BEAM_EMISSIVE_SPAN * power) : 0;
  const coreEmissive = active ? (BEAM_CORE_EMISSIVE_BASE + BEAM_CORE_EMISSIVE_SPAN * power) : 0;
  const lightIntensity = active ? (BEAM_LIGHT_MAX_INTENSITY * power) : 0;
  const beamColor = s.isScribe ? LASER_HEAD_COLORS.beamScribe : LASER_HEAD_COLORS.beamCut;

  if (headRefs.beamConeMesh) {
    headRefs.beamConeMesh.visible = active;
    headRefs.beamConeMesh.position.set(0, 0, 0);
    headRefs.beamConeMesh.scale.set(1, 1, 1);
    const mat = headRefs.beamConeMesh.material;
    if (mat) {
      mat.opacity = opacity;
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = emissiveIntensity;
      if (mat.color && typeof mat.color.setHex === 'function') mat.color.setHex(beamColor);
      if (mat.emissive && typeof mat.emissive.setHex === 'function') mat.emissive.setHex(beamColor);
    }
  }
  if (headRefs.beamCoreMesh) {
    headRefs.beamCoreMesh.visible = active;
    headRefs.beamCoreMesh.position.set(0, 0, 0);
    headRefs.beamCoreMesh.scale.set(1, 1, 1);
    const mat = headRefs.beamCoreMesh.material;
    if (mat) {
      mat.opacity = coreOpacity;
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = coreEmissive;
    }
  }
  if (headRefs.beamLight) {
    headRefs.beamLight.intensity = lightIntensity;
    if (headRefs.beamLight.color && typeof headRefs.beamLight.color.setHex === 'function') {
      headRefs.beamLight.color.setHex(beamColor);
    }
  }

  return { active, power, opacity, emissiveIntensity, lightIntensity };
}

export function syncSimulatorHeadModel(sim, THREE, stockInfo, gcodeText) {
  if (!sim || !THREE) return 'plasma';
  const nextKind = isLaserProcess(stockInfo || sim.stockInfo, gcodeText) ? 'laser' : 'plasma';
  if (sim.headKind === nextKind && sim.torchGroup) return sim.headKind;

  const prevPos = (sim.torchGroup && sim.torchGroup.position)
    ? { x: sim.torchGroup.position.x, y: sim.torchGroup.position.y, z: sim.torchGroup.position.z }
    : { x: 0, y: 0, z: 0 };

  if (sim.machineGroup && sim.torchGroup && typeof sim.machineGroup.remove === 'function') {
    sim.machineGroup.remove(sim.torchGroup);
  }

  if (nextKind === 'laser') {
    if (!sim.laserHeadRefs) {
      sim.laserHeadRefs = buildLaserHeadModel(THREE);
    }
    sim.torchGroup = sim.laserHeadRefs.group;
  } else {
    if (!sim.plasmaTorchGroup && typeof sim.buildTorchModel === 'function') {
      sim.plasmaTorchGroup = sim.buildTorchModel();
    }
    sim.torchGroup = sim.plasmaTorchGroup;
  }

  sim.headKind = nextKind;
  if (sim.torchGroup && sim.torchGroup.position && typeof sim.torchGroup.position.set === 'function') {
    sim.torchGroup.position.set(prevPos.x, prevPos.y, prevPos.z);
  }
  if (sim.machineGroup && sim.torchGroup && typeof sim.machineGroup.add === 'function') {
    sim.machineGroup.add(sim.torchGroup);
  }
  return sim.headKind;
}

const SimLaserHead = {
  LASER_HEAD_GEOMETRY,
  LASER_HEAD_COLORS,
  normalizeLaserPower,
  isLaserProcess,
  buildLaserHeadModel,
  updateLaserBeamState,
  syncSimulatorHeadModel
};

if (typeof window !== 'undefined') {
  window.SimLaserHead = SimLaserHead;
}

export default SimLaserHead;
