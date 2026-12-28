/**
 * CNC Rotary Plasma Cutting 3D Simulator for Pipe CAM
 * Client-Side WebGL (Three.js) & G-Code Kinematics Engine
 *
 * Simulates physical XYZA rotary plasma machine:
 * - A-axis: Chuck spindle stock rotation (degrees)
 * - X-axis: Stock longitudinal axial feed (mm)
 * - Y-axis: Transverse torch cross-slide offset (mm)
 * - Z-axis: Vertical torch height control & pierce plunge (mm)
 * - M3 / M5: Plasma arc ignition & extinguishing with dynamic illumination
 * - Real-time color-coded cut kerf trail on stock surface
 */

import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { syncSimulatorHeadModel, updateLaserBeamState } from './sim-laser-head.js';
import { createSimulatorRenderer } from './sim-renderer-bridge.js';

// Cut type color palette matching native desktop app
export const SIM_COLORS = {
  startCut: 0x00ff77,   // Neon Green
  endCut:   0xff00aa,   // Neon Magenta
  feature:  0xffcc00,   // High-vis Yellow
  scribe:   0xffffff,   // High-contrast Crisp White (shared by scribe lines & center-punch crosshairs) (high contrast on bright steel)
  rapid:    0xff5533,   // Faint Orange (air moves)
  plasma:   0x38bdf8,   // Plasma Arc Flame
  chuck:    0x2c3545,   // Machine Chuck
  jaws:     0x8da0bc,   // Machined Steel Jaws
  torch:    0xd1d5db,   // Torch Metallic Body
  chuckCollision:  0xef4444, // High-contrast danger red for chuck jaw collision
  rollerHazard:    0xf97316, // Vivid orange hazard for steady-rest intersection
  overlapGlow:     0xff1e2d  // Glowing red intersection highlight along colliding X-span
};

// Keep-out collision 3D visualization physical/HMI constants (zero magic numbers)
const KEEPOUT_PULSE_FREQ_HZ = 2.0;          // 2 Hz standard industrial HMI hazard flash cadence
const KEEPOUT_CHUCK_BASE_OPACITY = 0.28;    // Idle translucent sleeve opacity
const KEEPOUT_CHUCK_PULSE_BASE = 0.50;      // Colliding chuck sleeve mean opacity (pulses 0.26..0.74)
const KEEPOUT_CHUCK_PULSE_AMP = 0.24;
const KEEPOUT_ROLLER_BASE_OPACITY = 0.22;   // Idle steady-rest roller ring opacity
const KEEPOUT_ROLLER_PULSE_BASE = 0.46;     // Colliding steady-rest mean opacity (pulses 0.24..0.68)
const KEEPOUT_ROLLER_PULSE_AMP = 0.22;
const KEEPOUT_OVERLAP_PULSE_BASE = 0.62;    // Glowing overlap span band mean opacity (pulses 0.36..0.88)
const KEEPOUT_OVERLAP_PULSE_AMP = 0.26;
const KEEPOUT_CHUCK_CLEARANCE_MM = 1.5;     // Radial clearance outside stock OD for chuck sleeve
const KEEPOUT_ROLLER_CLEARANCE_MM = 2.5;    // Radial clearance outside stock OD for steady-rest ring
const KEEPOUT_OVERLAP_CLEARANCE_MM = 3.2;   // Radial clearance outside keep-out sleeve to prevent z-fighting
const KEEPOUT_TRAIL_LIFT_MM = 0.85;         // Elevated above 0.35 mm cut trail so colliding path stays visible

if (!globalThis.RotaryKeepOut) {
  await import('./keepout-collisions.js');
}

function getRotaryKeepOut() {
  const ko = globalThis.RotaryKeepOut || (typeof window !== 'undefined' ? window.RotaryKeepOut : null);
  if (!ko && typeof window !== 'undefined' && window.RotaryErrors) {
    window.RotaryErrors.capture(new Error('RotaryKeepOut is not loaded'), { action: 'simulator.getRotaryKeepOut', kind: 'caught_error' });
  }
  return ko;
}

function parseCollisionArray(input) {
  const ko = getRotaryKeepOut();
  return ko ? ko.parseKeepOutArray(input) : [];
}

export function normalizeKeepOutCollisions(rawCollisions, legacyWarnings = []) {
  const ko = getRotaryKeepOut();
  return ko ? ko.normalizeKeepOutCollisions(rawCollisions, legacyWarnings) : [];
}

export function detectCollidingKeepOutZones(collisionsInput, chuckDeadZoneMm = 0, rollerKeepOutZonesMm = []) {
  const ko = getRotaryKeepOut();
  return ko
    ? ko.detectCollidingKeepOutZones(collisionsInput, chuckDeadZoneMm, rollerKeepOutZonesMm)
    : { chuckColliding: false, chuckDeadZoneMm: Number(chuckDeadZoneMm) || 0, chuckCollisions: [], rollerZones: [], overlapSpans: [] };
}

export function renderKeepOutCollisionBannerHtml(collisionsInput, options = {}) {
  const ko = getRotaryKeepOut();
  return ko ? ko.renderKeepOutCollisionBannerHtml(collisionsInput, options) : '';
}

import { parseGCodeToSegments, drawRoundedRect, listingLineForTelemetry, normalizeGCodeForCompare, pickPanelForProgram, extractM0Pauses, findPendingM0Pause, syncM0PauseOverlay } from './sim-ui-helpers.js';
export { parseGCodeToSegments, drawRoundedRect, listingLineForTelemetry, normalizeGCodeForCompare, pickPanelForProgram, extractM0Pauses, findPendingM0Pause, syncM0PauseOverlay };

export class GCodeListingHighlighter {
  constructor(linesEl, options = {}) {
    this.container = linesEl || null;
    this.scrollContainer = options.scrollContainer || linesEl || null;
    this.doc = options.doc || (typeof document !== 'undefined' ? document : null);
    this.lineEls = [];
    this.activeLineNum = 0;
    this.programText = null;
  }

  isConnected() {
    return !!(this.container && this.container.isConnected !== false);
  }

  // True when this panel holds the same program text as `gcodeText` (the simulated program).
  matches(gcodeText) {
    return this.programText !== null &&
      normalizeGCodeForCompare(this.programText) === normalizeGCodeForCompare(gcodeText);
  }

  // Converts the panel into per-line spans. `gcodeText` defaults to the panel's current text.
  setProgram(gcodeText) {
    this.activeLineNum = 0;
    this.lineEls = [];
    const el = this.container;
    if (!el || !this.doc) return;
    const text = (gcodeText === undefined || gcodeText === null) ? (el.textContent || '') : String(gcodeText);
    this.programText = text;

    // Reuse an existing conversion of the same text (render once per program load).
    if (el.__gcodeLineText === text && Array.isArray(el.__gcodeLineEls)) {
      this.lineEls = el.__gcodeLineEls;
      for (const span of this.lineEls) span.classList.remove('active');
      return;
    }

    // Split on '\n' only and keep any '\r' inside the line text so textContent round-trips
    // exactly; line numbering is identical to the parser's /\r?\n/ split.
    const lines = text.split('\n');
    const frag = this.doc.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) frag.appendChild(this.doc.createTextNode('\n'));
      const span = this.doc.createElement('span');
      span.className = 'gcode-line';
      span.setAttribute('data-line', String(i + 1));
      span.textContent = lines[i];
      frag.appendChild(span);
      this.lineEls.push(span);
    }
    el.textContent = '';
    el.appendChild(frag);
    el.__gcodeLineText = text;
    el.__gcodeLineEls = this.lineEls;
  }

  clear() {
    this.highlight(0);
  }

  // lineNum is 1-based; 0 / out-of-range clears the highlight.
  highlight(lineNum) {
    const n = (lineNum >= 1 && lineNum <= this.lineEls.length) ? lineNum : 0;
    if (n === this.activeLineNum) return false;
    const prev = this.activeLineNum ? this.lineEls[this.activeLineNum - 1] : null;
    if (prev) prev.classList.remove('active');
    this.activeLineNum = n;
    if (!n) return true;
    const el = this.lineEls[n - 1];
    el.classList.add('active');
    this.scrollLineIntoView(el);
    return true;
  }

  scrollLineIntoView(el) {
    const c = this.scrollContainer;
    if (!c || !el || typeof el.getBoundingClientRect !== 'function' || typeof c.getBoundingClientRect !== 'function') return;
    const er = el.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    const viewH = c.clientHeight || 0;
    if (!(viewH > 0)) return; // hidden panel (display: none) — nothing to scroll
    const viewTop = c.scrollTop || 0;
    // line top in the container's scroll coordinates (clientTop skips the container border)
    const top = er.top - (cr.top + (c.clientTop || 0)) + viewTop;
    const h = er.height || 0;
    if (top >= viewTop && top + h <= viewTop + viewH) return;
    c.scrollTop = Math.max(0, top - (viewH - h) / 2);
  }
}

/**
 * 3D CNC Machine Simulator Viewport
 */
export class CncSimulator {
  constructor(containerEl, canvasEl, options = {}) {
    this.container = containerEl;
    this.canvas = canvasEl;
    this.options = Object.assign({ backgroundColor: 0x0f141c, rapidFeed: 3000.0, initialSpeed: 1.0 }, options);
    Object.assign(this, {
      scene: null, camera: null, renderer: null, controls: null, animId: null,
      machineGroup: null, stockGroup: null, torchGroup: null, plasmaTorchGroup: null,
      laserHeadRefs: null, headKind: 'plasma', plasmaArcMesh: null, plasmaInnerCore: null,
      plasmaLight: null, cutTrailGroup: null, stockMesh: null, keepOutOverlayGroup: null,
      _pulsingKeepOutMeshes: [], keepOutCollisions: [], rollerKeepOutZonesMm: [],
      stockCenterX: 0, stockLen: 300, stockMinX: -300, stockMaxX: 0, isNegX: true,
      stockInfo: null, simData: null, gcodeUnits: 'mm', segments: [], totalDuration: 0.0,
      playbackState: 'idle', currentSegIdx: 0, segElapsed: 0.0, elapsedTotal: 0.0,
      speedMultiplier: this.options.initialSpeed, dynamicTraverse10x: true,
      autoSkipM0: false, m0Pauses: [], activeM0Pause: null, _clearedM0Lines: new Set(),
      followTorch: this.options.followTorch !== undefined ? Boolean(this.options.followTorch) : true,
      lastFrameTime: 0, onTelemetryUpdate: null, onStateChange: null
    });
    if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.wrapGlobals === 'function') {
      window.RotaryErrors.wrapGlobals(['setSimulatorProgram', 'simTogglePlay', 'simReset', 'simStepForward', 'simStepBackward', 'simOnScrub', 'simSetSpeed', 'simToggle10xTraverse', 'simToggleAutoSkipM0', 'simResumeM0', 'simResetCamera', 'simPrevStick', 'simNextStick']);
    }
    this.initScene();
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.options.backgroundColor);

    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 500;

    this.camera = new THREE.PerspectiveCamera(38, width / height, 1.0, 100000.0);
    this.camera.position.set(-160, 160, 200);

    try {
      const created = createSimulatorRenderer(THREE, this.canvas, {
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
      this.renderer = created.renderer;
      this.rendererMeta = created.meta;
    } catch (err) {
      if (typeof window !== 'undefined' && window.RotaryErrors) {
        window.RotaryErrors.capture(err, { action: 'CncSimulator.initScene.WebGLRenderer', kind: 'caught_error' });
      }
      throw err;
    }
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(-100, 0, 0);

    // Studio Lighting Rig matching pipe-macos CAD viewport
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x384152, 1.3);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
    keyLight.position.set(100, 300, 150);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7090b0, 0.5);
    fillLight.position.set(-200, 100, -100);
    this.scene.add(fillLight);

    // Root Machine Group
    this.machineGroup = new THREE.Group();
    this.scene.add(this.machineGroup);

    // Stock Group (holds stock tube & cut trails, rotates on A-axis)
    this.stockGroup = new THREE.Group();
    this.machineGroup.add(this.stockGroup);

    // Dynamic Cut Trail Group (lives inside stockGroup so it rotates with stock)
    this.cutTrailGroup = new THREE.Group();
    this.stockGroup.add(this.cutTrailGroup);

    // Plasma Torch Assembly (default; swapped for conical laser head on laser machines)
    this.plasmaTorchGroup = this.buildTorchModel();
    this.headKind = 'plasma';
    this.torchGroup = this.plasmaTorchGroup;
    this.machineGroup.add(this.torchGroup);

    // Resize & unit-toggle listeners
    this._resizeHandler = () => this.handleResize();
    window.addEventListener('resize', this._resizeHandler);
    this._unitsChangedHandler = () => this.emitTelemetry();
    window.addEventListener('rotary:units-changed', this._unitsChangedHandler);

    this.startRenderLoop();
  }

  buildTorchModel() {
    const torch = new THREE.Group();
    const addCyl = (rTop, rBot, h, yCenter, matOpts) => {
      const geo = new THREE.CylinderGeometry(rTop, rBot, h, 24);
      geo.translate(0, yCenter, 0);
      torch.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matOpts)));
    };
    addCyl(4.0, 1.8, 3.0, 1.5, { color: 0xd97706, metalness: 0.85, roughness: 0.25 });   // Copper nozzle tip
    addCyl(8.5, 4.0, 8.0, 7.0, { color: 0xf1f5f9, roughness: 0.5, metalness: 0.1 });    // Ceramic shield cup
    addCyl(9.5, 8.5, 5.0, 13.5, { color: 0xb45309, metalness: 0.85, roughness: 0.35 }); // Brass retaining collar
    addCyl(9.5, 9.5, 36.0, 34.0, { color: 0x1e293b, metalness: 0.75, roughness: 0.35 }); // Torch main barrel
    addCyl(7.0, 9.5, 14.0, 59.0, { color: 0x0f172a, roughness: 0.8 });                  // Gantry mounting neck

    const addCone = (r, h, yCenter, color, opacity) => {
      const geo = new THREE.ConeGeometry(r, h, 16);
      geo.rotateZ(Math.PI);
      geo.translate(0, yCenter, 0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending }));
      mesh.visible = false;
      torch.add(mesh);
      return mesh;
    };
    this.plasmaArcMesh = addCone(2.0, 4.5, -2.25, SIM_COLORS.plasma, 0.9);
    this.plasmaInnerCore = addCone(0.9, 4.0, -2.0, 0xffffff, 0.95);
    this.plasmaLight = new THREE.PointLight(SIM_COLORS.plasma, 0, 120);
    this.plasmaLight.position.set(0, -0.5, 0);
    torch.add(this.plasmaLight);
    torch.userData = { headKind: 'plasma' };
    return torch;
  }

  syncHeadModelForProcess(stockInfo, gcodeText) {
    return syncSimulatorHeadModel(this, THREE, stockInfo, gcodeText);
  }

  loadProgram(gcodeText, stockInfo) {
    this.stop();
    this.stockInfo = Object.assign({}, stockInfo || {});
    this.stock = this.stockInfo;
    this.syncHeadModelForProcess(this.stockInfo, gcodeText);

    // Inspect G-Code comments to detect stock profile & dimensions if not explicitly set
    if (gcodeText) {
      const gcodeLower = gcodeText.toLowerCase();
      const hasExplicitProfile = this.stockInfo.profile &&
        this.stockInfo.profile !== 'Round' &&
        this.stockInfo.profile !== 'Profile_HSS_Round';

      if (gcodeLower.includes('profile_angle')) {
        this.stockInfo.profile = 'Profile_Angle';
      } else if (gcodeLower.includes('profile_channel')) {
        this.stockInfo.profile = 'Profile_Channel';
      } else if (gcodeLower.includes('profile_ibeam') || gcodeLower.includes('profile_i_beam') || gcodeLower.includes('profile_i-beam')) {
        this.stockInfo.profile = 'Profile_IBeam';
      } else if (gcodeLower.includes('profile_flat') || gcodeLower.includes('(sheet dimensions:')) {
        this.stockInfo.profile = 'Profile_Flat';
      } else if (!hasExplicitProfile) {
        if (gcodeLower.includes('profile_hss_rect') || gcodeLower.includes('profile_rect') || gcodeLower.includes('rect hss') || gcodeLower.includes('profile_square')) {
          this.stockInfo.profile = 'Profile_HSS_Rect';
        } else if (gcodeLower.includes('profile_channel')) {
          this.stockInfo.profile = 'Profile_Channel';
        } else if (gcodeLower.includes('profile_ibeam') || gcodeLower.includes('profile_i_beam') || gcodeLower.includes('profile_i-beam')) {
          this.stockInfo.profile = 'Profile_IBeam';
        } else if (gcodeLower.includes('profile_hss_round') || gcodeLower.includes('profile_round')) {
          this.stockInfo.profile = 'Profile_HSS_Round';
        }
      }

      const headerIsInch = /\bG0*20(?![0-9.])/.test(gcodeText) && !/\bG0*21(?![0-9.])/.test(gcodeText);
      const scaleForUnitToken = (uTok) => {
        if (uTok && uTok.toLowerCase() === 'in') return 25.4;
        if (uTok && uTok.toLowerCase() === 'mm') return 1.0;
        return headerIsInch ? 25.4 : 1.0;
      };

      const simRadiusTagMatch = gcodeText.match(/ROTARYCAM\s+SIM\s*:[^\r\n)\]]*?\bRADIUS_MM\s*=\s*([+-]?\d+(?:\.\d+)?)/i);
      const simRotaryTagMatch = gcodeText.match(/ROTARYCAM\s+SIM\s*:[^\r\n)\]]*?\b(?:ROTARY\s*=\s*(?:Y_WRAP|X_WRAP)|TUBE_AXIS\s*=|TRAVEL\s*=)/i);
      const simRadiusMmVal = simRadiusTagMatch ? parseFloat(simRadiusTagMatch[1]) : NaN;
      const simHeaderIndicatesRotary = (!isNaN(simRadiusMmVal) && simRadiusMmVal > 0) ||
        (isNaN(simRadiusMmVal) && Boolean(simRotaryTagMatch)) ||
        /profile_hss_round|profile_round|profile_hss_rect|profile_rect|rect hss|profile_square|profile_angle|profile_channel|profile_ibeam|profile_i_beam|profile_i-beam/.test(gcodeLower);

      const simSheetXMatch = gcodeText.match(/ROTARYCAM\s+SIM\s*:[^\r\n)\]]*?\bSHEET_X\s*=\s*([\d.]+)/i);
      const simSheetYMatch = gcodeText.match(/ROTARYCAM\s+SIM\s*:[^\r\n)\]]*?\bSHEET_Y\s*=\s*([\d.]+)/i);
      if (simSheetXMatch && simSheetYMatch && !simHeaderIndicatesRotary) {
        const sLen = parseFloat(simSheetXMatch[1]);
        const sWid = parseFloat(simSheetYMatch[1]);
        if (!isNaN(sLen) && sLen > 0 && !isNaN(sWid) && sWid > 0) {
          if (!this.stockInfo.sheetLength) {
            this.stockInfo.sheetLength = sLen;
            this.stockInfo.length = sLen;
          }
          if (!this.stockInfo.sheetWidth) {
            this.stockInfo.sheetWidth = sWid;
            this.stockInfo.width = sWid;
          }
          this.stockInfo.profile = 'Profile_Flat';
        }
      }

      const sheetDimMatch = gcodeText.match(/\(SHEET DIMENSIONS:\s*([\d.]+)\s*(mm|in)?\s*[x×]\s*([\d.]+)\s*(mm|in)?\)/i);
      if (sheetDimMatch) {
        const uScale = scaleForUnitToken(sheetDimMatch[2] || sheetDimMatch[4]);
        const sLen = parseFloat(sheetDimMatch[1]) * uScale;
        const sWid = parseFloat(sheetDimMatch[3]) * uScale;
        if (!isNaN(sLen) && sLen > 0) {
          this.stockInfo.sheetLength = sLen;
          this.stockInfo.length = sLen;
        }
        if (!isNaN(sWid) && sWid > 0) {
          this.stockInfo.sheetWidth = sWid;
          this.stockInfo.width = sWid;
        }
        this.stockInfo.profile = 'Profile_Flat';
      }

      const odRectMatch = gcodeText.match(/\(OD:\s*([\d.]+)\s*(mm|in)?\s*[x×]\s*([\d.]+)\s*(mm|in)?\)/i) ||
                          gcodeText.match(/\(STOCK:[^)]*?([\d.]+)\s*(mm|in)?\s*[x×]\s*([\d.]+)\s*(mm|in)?\)/i);
      if (odRectMatch) {
        const uScale = scaleForUnitToken(odRectMatch[2] || odRectMatch[4]);
        if (this.stockInfo.profile === 'Profile_Flat' || gcodeLower.includes('profile_flat')) {
          const wVal = parseFloat(odRectMatch[1]) * uScale;
          const tVal = parseFloat(odRectMatch[3]) * uScale;
          if (!this.stockInfo.sheetWidth && !isNaN(wVal) && wVal > 0) {
            this.stockInfo.odX = wVal;
          }
          if (!this.stockInfo.thickness && !isNaN(tVal) && tVal > 0) {
            this.stockInfo.thickness = tVal;
            this.stockInfo.wall = tVal;
          }
        } else {
          this.stockInfo.odX = parseFloat(odRectMatch[1]) * uScale;
          this.stockInfo.odY = parseFloat(odRectMatch[3]) * uScale;
          if (!this.stockInfo.profile || this.stockInfo.profile === 'Round' || this.stockInfo.profile === 'Profile_HSS_Round') {
            this.stockInfo.profile = 'Profile_HSS_Rect';
          }
        }
      }
      const odRoundMatch = gcodeText.match(/(?:\(|;\s*)OD:\s*([\d.]+)\s*(mm|in)?/i) ||
                           gcodeText.match(/(?:\(|;\s*)STOCK:[^\r\n)]*?OD\s*([\d.]+)\s*(mm|in)?/i);
      if (odRoundMatch && !odRectMatch) {
        const uScale = scaleForUnitToken(odRoundMatch[2]);
        const parsedOd = parseFloat(odRoundMatch[1]) * uScale;
        if (!isNaN(parsedOd) && parsedOd > 0) {
          this.stockInfo.od = parsedOd;
        }
      }
      if (!this.stockInfo.od && !this.stockInfo.OuterDiameter) {
        const simRadiusMatch = gcodeText.match(/ROTARYCAM\s+SIM\s*:[^\r\n)]*?\bRADIUS_MM\s*=\s*([\d.]+)/i);
        const fcOdMatch = gcodeText.match(/FIRECONTROL\s+ROTARY\s+Y-WRAP[^\r\n)]*?\bOD\s*=\s*([\d.]+)\s*(mm|in)?/i);
        if (simRadiusMatch) {
          const rMm = parseFloat(simRadiusMatch[1]);
          if (!isNaN(rMm) && rMm > 0) this.stockInfo.od = rMm * 2.0;
        } else if (fcOdMatch) {
          const uScale = (fcOdMatch[2] && fcOdMatch[2].toLowerCase() === 'in') ? 25.4 : 1.0;
          const odMm = parseFloat(fcOdMatch[1]) * uScale;
          if (!isNaN(odMm) && odMm > 0) this.stockInfo.od = odMm;
        }
      }
      const lenMatch = gcodeText.match(/\((?:TOTAL STOCK\s+)?LENGTH:\s*([\d.]+)\s*(mm|in)?\)/i);
      if (lenMatch && (this.stockInfo.profile !== 'Profile_Flat' || !this.stockInfo.sheetLength)) {
        const parsedLen = parseFloat(lenMatch[1]);
        if (!isNaN(parsedLen) && parsedLen > 0) {
          const unitScale = scaleForUnitToken(lenMatch[2]);
          this.stockInfo.length = parsedLen * unitScale;
        }
      }
      const wallMatch = gcodeText.match(/\((?:WALL|THICKNESS):\s*([\d.]+)\s*(mm|in)?\)/i) ||
                        gcodeText.match(/\(STOCK:[^)]*?T\s*([\d.]+)\s*(mm|in)?\)/i);
      if (wallMatch && !this.stockInfo.thickness) {
        const uScale = scaleForUnitToken(wallMatch[2]);
        const parsedWall = parseFloat(wallMatch[1]) * uScale;
        if (!isNaN(parsedWall) && parsedWall > 0) {
          this.stockInfo.thickness = parsedWall;
          this.stockInfo.wall = parsedWall;
        }
      }
      const deadZoneMatch = gcodeText.match(/CHUCK DEAD ZONE:\s*([\d.]+)\s*(mm|in)?/i);
      if (deadZoneMatch && this.stockInfo.chuckJawDeadZoneMm === undefined && this.stockInfo.chuck_jaw_dead_zone_mm === undefined) {
        const parsedDeadZone = parseFloat(deadZoneMatch[1]);
        if (!isNaN(parsedDeadZone) && parsedDeadZone >= 0) {
          const unitScale = (deadZoneMatch[2] && deadZoneMatch[2].toLowerCase() === 'in') ? 25.4 : 1.0;
          this.stockInfo.chuckJawDeadZoneMm = parsedDeadZone * unitScale;
        }
      }
    }

    if (!this.stockInfo.profile) {
      this.stockInfo.profile = 'Profile_HSS_Round';
    }

    const profileLower = (this.stockInfo.profile || '').toLowerCase();
    const isFlat = profileLower === 'flat' || profileLower.includes('flat');
    const isRect = profileLower.includes('rect') || profileLower.includes('square');
    const isAngle = profileLower.includes('angle');
    const isChannel = profileLower.includes('channel');
    const isIBeam = profileLower.includes('ibeam') || profileLower.includes('i-beam') || profileLower.includes('i_beam');
    const odX = this.stockInfo.odX || this.stockInfo.od_x || this.stockInfo.width || this.stockInfo.od || this.stockInfo.OuterDiameter || 50.0;
    const odY = this.stockInfo.odY || this.stockInfo.od_y || this.stockInfo.height || this.stockInfo.od || this.stockInfo.OuterDiameter || 50.0;
    const effRadius = (isRect || isAngle || isChannel || isIBeam) ? Math.max(odX, odY) / 2.0 : ((this.stockInfo.od || this.stockInfo.OuterDiameter || 50.0) / 2.0);
    const isRound = !isFlat && !isRect && !isAngle && !isChannel && !isIBeam;

    const thickness = this.stockInfo.thickness || this.stockInfo.wall || this.stockInfo.WallThickness || 0.0;
    const webThickness = this.stockInfo.webThickness || this.stockInfo.web_thickness || 0.0;
    const cornerRadius = this.stockInfo.cornerRadius || this.stockInfo.corner_radius || 0.0;
    this.simData = parseGCodeToSegments(gcodeText, effRadius, this.options.rapidFeed, {
      isRound, isFlat, profile: this.stockInfo.profile, odX, odY, thickness, webThickness, cornerRadius
    });
    this.gcodeUnits = (this.simData && this.simData.gcodeUnits) || 'mm';
    this.segments = this.simData.segments;
    this.totalDuration = this.simData.totalDuration;
    this.m0Pauses = extractM0Pauses(gcodeText, this.segments);
    this.activeM0Pause = null;
    if (this._clearedM0Lines) this._clearedM0Lines.clear();
    else this._clearedM0Lines = new Set();

    const rawCollisions = this.stockInfo.keepOutCollisions ?? this.stockInfo.keep_out_collisions;
    const rawWarnings = this.stockInfo.collisionWarnings ?? this.stockInfo.collision_warnings;
    const rawRollers = this.stockInfo.rollerKeepOutZonesMm ?? this.stockInfo.roller_keep_out_zones_mm;
    if (rawCollisions !== undefined || rawWarnings !== undefined) {
      this.keepOutCollisions = normalizeKeepOutCollisions(rawCollisions, rawWarnings);
    }
    if (rawRollers !== undefined) {
      this.rollerKeepOutZonesMm = parseCollisionArray(rawRollers);
    }

    // Build 3D Stock Tube Mesh & Keep-Out Collision Overlays
    this.buildStockMesh();

    // Clear previous cut trail
    this.clearCutTrail();

    // Reset simulation state
    this.currentSegIdx = 0;
    this.segElapsed = 0.0;
    this.elapsedTotal = 0.0;
    this.playbackState = 'idle';

    // Position at start
    if (typeof window !== 'undefined' && window.RotarySimFiveAxisHead && typeof window.RotarySimFiveAxisHead.onProgramLoaded === 'function') window.RotarySimFiveAxisHead.onProgramLoaded(this, gcodeText, this.simData);
    this.applyInterpolatedState(0, 0.0);

    // Frame camera on stock
    this.resetCamera('iso');

    if (this.onStateChange) this.onStateChange(this.playbackState);
    this.emitTelemetry();
  }

  getOuterSurfaceRadiusAtAngle(aDeg = 0.0) {
    const stock = this.stockInfo || this.stock || {};
    const prof = String(stock.profile || stock.Profile || '').toLowerCase();
    const isChannel = prof.includes('channel');
    const isIBeam = prof.includes('ibeam') || prof.includes('i-beam') || prof.includes('i_beam');
    const isRect = prof.includes('rect') || prof.includes('square');
    const isAngle = prof.includes('angle');
    if (isChannel || isIBeam) {
      return Number(stock.height || stock.odY || stock.od_y || stock.od || stock.OuterDiameter || 50.0) / 2.0;
    }
    if (isRect || isAngle) {
      return Number(stock.odY || stock.od_y || stock.height || stock.od || stock.OuterDiameter || 50.0) / 2.0;
    }
    return Number(stock.od || stock.OuterDiameter || 50.0) / 2.0;
  }

  machineToStockLocalPoint(x, y, z, aDeg = 0.0, liftOffset = 0.0) {
    if (typeof x === 'object' && x !== null) {
      const pt = x;
      liftOffset = typeof y === 'number' ? y : 0.0;
      aDeg = Number(pt.a ?? pt.A ?? pt.aDeg ?? 0.0);
      z = Number(pt.z ?? pt.Z ?? 0.0);
      y = Number(pt.y ?? pt.Y ?? 0.0);
      x = Number(pt.x ?? pt.X ?? 0.0);
    }
    const stock = this.stockInfo || this.stock || {};
    const prof = String(stock.profile || stock.Profile || '').toLowerCase();
    const isFlat = prof === 'flat' || prof.includes('flat');
    if (isFlat) {
      const res = new THREE.Vector3(x, liftOffset, -y);
      res.u = -y;
      res.v = liftOffset;
      return res;
    }
    const isChannel = prof.includes('channel');
    const isIBeam = prof.includes('ibeam') || prof.includes('i-beam') || prof.includes('i_beam');
    const isRect = prof.includes('rect') || prof.includes('square');
    const isAngle = prof.includes('angle');

    const rad = (aDeg * Math.PI) / 180.0;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    let surfY;
    if (isRect || isAngle || isChannel || isIBeam) {
      const baselineZ = this.getOuterSurfaceRadiusAtAngle(aDeg);
      surfY = baselineZ + z + liftOffset;
    } else {
      const r = this.getOuterSurfaceRadiusAtAngle(aDeg);
      surfY = r + (liftOffset > 0 ? liftOffset : Math.max(z, 0.0));
    }

    const py = surfY * cosA - y * sinA;
    const pz = surfY * sinA + y * cosA;
    const res = new THREE.Vector3(x, py, pz);
    res.u = pz;
    res.v = py;
    return res;
  }

  buildStockMesh() {
    if (this.stockMesh) {
      if (this.stockGroup) this.stockGroup.remove(this.stockMesh);
      if (this.disposeObject) this.disposeObject(this.stockMesh);
      this.stockMesh = null;
    }
    if (this.flangeClearanceGroup) {
      if (this.stockGroup) this.stockGroup.remove(this.flangeClearanceGroup);
      if (this.disposeObject) this.disposeObject(this.flangeClearanceGroup);
    }
    this.flangeClearanceGroup = null;
    const stock = this.stockInfo || this.stock || {};
    this.stockInfo = stock;
    this.stock = stock;
    const od = (stock && (stock.od || stock.OuterDiameter)) || 50.0;
    const configuredSheetLen = (stock && (stock.sheetLength || stock.sheet_length)) || 0;
    const configuredSheetWid = (stock && (stock.sheetWidth || stock.sheet_width)) || 0;
    const profileLower = (stock && (stock.profile || stock.Profile || '')).toLowerCase();
    const isFlat = profileLower === 'flat' || profileLower.includes('flat');
    const isRect = profileLower.includes('rect') || profileLower.includes('square');
    const isAngle = profileLower.includes('angle');
    const isChannel = profileLower.includes('channel');
    const isIBeam = profileLower.includes('ibeam') || profileLower.includes('i-beam') || profileLower.includes('i_beam');
    const length = (isFlat && configuredSheetLen > 0)
      ? configuredSheetLen
      : ((stock && (stock.length || stock.Length)) || 300.0);

    // Automatically calculate stock X bounds from G-code motion
    const rawDeadZone = this.stockInfo && (this.stockInfo.chuckJawDeadZoneMm ?? this.stockInfo.chuck_jaw_dead_zone_mm);
    const deadZoneMm = isFlat
      ? 0.0
      : Math.max(0, Number(rawDeadZone !== undefined && rawDeadZone !== null ? rawDeadZone : 65.0));

    let stockMinX = -length;
    let stockMaxX = 0;
    let isNegX = true;

    if (this.simData && this.simData.segments && this.simData.segments.length > 0) {
      let minX = Infinity, maxX = -Infinity;
      for (const s of this.simData.segments) {
        if (s.startX < minX) minX = s.startX;
        if (s.endX < minX) minX = s.endX;
        if (s.startX > maxX) maxX = s.startX;
        if (s.endX > maxX) maxX = s.endX;
      }
      if (minX !== Infinity && maxX !== -Infinity) {
        if (isFlat && configuredSheetLen > 0) {
          if (maxX <= 10 && minX < -1) {
            stockMinX = Math.min(-configuredSheetLen, minX);
            stockMaxX = Math.max(0, maxX);
            isNegX = true;
          } else {
            stockMinX = Math.min(0, minX);
            stockMaxX = Math.max(configuredSheetLen, maxX);
            isNegX = false;
          }
        } else if (maxX <= 10 && minX < -5) {
          // Negative X convention: cuts span [minX, maxX] toward X=0; chuck & dead-zone sit BEYOND maxX (+X)
          stockMaxX = Math.max(0, maxX);
          stockMinX = minX - 10;
          isNegX = true;
        } else if (minX >= -10 && maxX > 5) {
          // Positive X convention: cuts span [minX, maxX] from X=0; chuck & dead-zone sit BEYOND minX (-X)
          stockMinX = Math.min(0, minX);
          stockMaxX = maxX + 10;
          isNegX = false;
        } else {
          stockMinX = minX - 10;
          stockMaxX = maxX + 10;
          isNegX = Math.abs(maxX) <= Math.abs(minX);
        }
      }
    } else if (isFlat && configuredSheetLen > 0) {
      stockMinX = 0;
      stockMaxX = configuredSheetLen;
      isNegX = false;
    }

    // Extend rotary stock beyond the last chuck-side cut by deadZoneMm so the chuck
    // and its keep-out zone grip uncut stock beyond the cuts and never overlap them.
    if (!isFlat && deadZoneMm > 0) {
      if (isNegX) {
        stockMaxX += deadZoneMm;
      } else {
        stockMinX -= deadZoneMm;
      }
    }
    const stockLen = Math.max(stockMaxX - stockMinX, 20.0);
    const stockCenterX = (stockMinX + stockMaxX) / 2.0;
    const group = new THREE.Group();

    const addExtrudedProfile = (shape, withEdges = false) => {
      const geo = new THREE.ExtrudeGeometry(shape, { depth: stockLen, bevelEnabled: false, steps: 1 });
      geo.rotateY(Math.PI / 2);
      geo.translate(stockMinX, 0, 0);
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: 0x5a6d88, metalness: 0.4, roughness: 0.42, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      if (withEdges) {
        mesh.add(new THREE.LineSegments(
          new THREE.EdgesGeometry(geo, 25),
          new THREE.LineBasicMaterial({ color: 0x1a2433, transparent: true, opacity: 0.85 })
        ));
      }
      group.add(mesh);
    };

    if (isFlat) {
      const baseWidth = configuredSheetWid > 0
        ? configuredSheetWid
        : ((this.stockInfo && (this.stockInfo.width || this.stockInfo.odX || this.stockInfo.od_x || this.stockInfo.od || this.stockInfo.OuterDiameter)) || 100.0);
      const thickness = (this.stockInfo && (this.stockInfo.thickness || this.stockInfo.wall || this.stockInfo.WallThickness)) || 6.0;
      let plateWidth = baseWidth;
      let stockCenterZ = configuredSheetWid > 0 ? -(configuredSheetWid / 2.0) : 0;
      if (this.simData && this.simData.segments && this.simData.segments.length > 0) {
        let minY = Infinity, maxY = -Infinity;
        for (const s of this.simData.segments) {
          if (s.startY < minY) minY = s.startY;
          if (s.endY < minY) minY = s.endY;
          if (s.startY > maxY) maxY = s.startY;
          if (s.endY > maxY) maxY = s.endY;
        }
        if (configuredSheetWid > 0) {
          const stockMinY = (minY !== Infinity) ? Math.min(0, minY) : 0;
          const stockMaxY = (maxY !== -Infinity) ? Math.max(configuredSheetWid, maxY) : configuredSheetWid;
          plateWidth = Math.max(stockMaxY - stockMinY, 20.0);
          stockCenterZ = -((stockMinY + stockMaxY) / 2.0);
        } else if (minY !== Infinity && maxY !== -Infinity && (maxY > 5 || minY < -5)) {
          let stockMinY = Math.min(-baseWidth / 2.0, minY - 10);
          let stockMaxY = Math.max(baseWidth / 2.0, maxY + 10);
          if (minY >= -15 && maxY > 5) {
            stockMinY = Math.min(0, minY - 10);
            stockMaxY = Math.max(baseWidth, maxY + 10);
          }
          plateWidth = Math.max(stockMaxY - stockMinY, 20.0);
          // Torch maps G-code +Y to Three.js -Z
          stockCenterZ = -((stockMinY + stockMaxY) / 2.0);
        }
      }
      const geo = new THREE.BoxGeometry(stockLen, thickness, plateWidth);
      const mat = new THREE.MeshStandardMaterial({ color: 0x50627a, metalness: 0.35, roughness: 0.45 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(stockCenterX, -thickness / 2.0, stockCenterZ);
      group.add(mesh);
      if (typeof window !== 'undefined' && window.RotarySimRemnantOverlay) window.RotarySimRemnantOverlay.attachToFlatStockGroup(THREE, group, this.stockInfo);
    } else if (isRect) {
      const width = (this.stockInfo && (this.stockInfo.odX || this.stockInfo.od_x || this.stockInfo.width || this.stockInfo.od || this.stockInfo.OuterDiameter)) || 50.0;
      const height = (this.stockInfo && (this.stockInfo.odY || this.stockInfo.od_y || this.stockInfo.height || this.stockInfo.od || this.stockInfo.OuterDiameter)) || 50.0;
      const wall = (this.stockInfo && (this.stockInfo.thickness || this.stockInfo.wall || this.stockInfo.WallThickness)) || Math.max(Math.min(width, height) * 0.08, 2.0);
      const cornerRadius = (this.stockInfo && (this.stockInfo.cornerRadius || this.stockInfo.corner_radius)) || 0.0;

      const outerShape = new THREE.Shape();
      drawRoundedRect(outerShape, width, height, cornerRadius);
      const innerHole = new THREE.Path();
      drawRoundedRect(innerHole, Math.max(width - 2 * wall, 1.0), Math.max(height - 2 * wall, 1.0), Math.max(cornerRadius - wall, 0.0));
      outerShape.holes.push(innerHole);
      addExtrudedProfile(outerShape, false);
    } else if (isAngle) {
      const width = (this.stockInfo && (this.stockInfo.odX || this.stockInfo.od_x || this.stockInfo.width || this.stockInfo.od || this.stockInfo.OuterDiameter)) || 50.8;
      const height = (this.stockInfo && (this.stockInfo.odY || this.stockInfo.od_y || this.stockInfo.height || this.stockInfo.od || this.stockInfo.OuterDiameter)) || 63.5;
      const wall = (this.stockInfo && (this.stockInfo.thickness || this.stockInfo.wall || this.stockInfo.WallThickness)) || Math.min(Math.min(width, height) * 0.12, 6.35);
      const t = Math.min(wall, Math.min(width, height) * 0.45);
      const hw = width / 2.0, hh = height / 2.0;
      // Corner at (-hw, hh) -> maps under rotateY(PI/2) to Z = +hw (right), Y = +hh (top)
      const angleShape = new THREE.Shape();
      angleShape.moveTo(-hw, hh);
      angleShape.lineTo(-hw, -hh);
      angleShape.lineTo(-hw + t, -hh);
      angleShape.lineTo(-hw + t, hh - t);
      angleShape.lineTo(hw, hh - t);
      angleShape.lineTo(hw, hh);
      angleShape.closePath();
      addExtrudedProfile(angleShape, false);
    } else if (isChannel) {
      const w = (stock && (stock.width || stock.odX || stock.od_x || stock.od || stock.OuterDiameter)) || 76.2;
      const h = (stock && (stock.height || stock.odY || stock.od_y || stock.od || stock.OuterDiameter)) || 152.4;
      const t = Math.min((stock && (stock.thickness || stock.wall || stock.WallThickness)) || 6.35, Math.min(w, h) * 0.4);
      const hw = w / 2.0, hh = h / 2.0;
      const channelShape = new THREE.Shape();
      channelShape.moveTo(-hw, -hh);
      channelShape.lineTo(hw, -hh);
      channelShape.lineTo(hw, -hh + t);
      channelShape.lineTo(-hw + t, -hh + t);
      channelShape.lineTo(-hw + t, hh - t);
      channelShape.lineTo(hw, hh - t);
      channelShape.lineTo(hw, hh);
      channelShape.lineTo(-hw, hh);
      channelShape.closePath();
      addExtrudedProfile(channelShape, true);
    } else if (isIBeam) {
      const w = (stock && (stock.width || stock.odX || stock.od_x || stock.od || stock.OuterDiameter)) || 100.0;
      const h = (stock && (stock.height || stock.odY || stock.od_y || stock.od || stock.OuterDiameter)) || 150.0;
      const t = Math.min((stock && (stock.thickness || stock.wall || stock.WallThickness)) || 8.0, Math.min(w, h) * 0.4);
      const webT = Math.min((stock && (stock.webThickness || stock.web_thickness)) || t, Math.min(w, h) * 0.4);
      const hw = w / 2.0, hh = h / 2.0, ht = webT / 2.0;
      const iBeamShape = new THREE.Shape();
      iBeamShape.moveTo(-hw, -hh);
      iBeamShape.lineTo(hw, -hh);
      iBeamShape.lineTo(hw, -hh + t);
      iBeamShape.lineTo(ht, -hh + t);
      iBeamShape.lineTo(ht, hh - t);
      iBeamShape.lineTo(hw, hh - t);
      iBeamShape.lineTo(hw, hh);
      iBeamShape.lineTo(-hw, hh);
      iBeamShape.lineTo(-hw, hh - t);
      iBeamShape.lineTo(-ht, hh - t);
      iBeamShape.lineTo(-ht, -hh + t);
      iBeamShape.lineTo(-hw, -hh + t);
      iBeamShape.closePath();
      addExtrudedProfile(iBeamShape, true);
    } else {
      const radius = od / 2.0;
      const wall = (this.stockInfo && (this.stockInfo.wall || this.stockInfo.WallThickness)) || Math.max(od * 0.07, 2.0);
      const innerRadius = Math.max(radius - wall, 0.5);

      // Outer cylinder (satin CAD steel matching pipe-macos Model3DView)
      const outerGeo = new THREE.CylinderGeometry(radius, radius, stockLen, 64, 1, true);
      outerGeo.rotateZ(Math.PI / 2);
      const outerMat = new THREE.MeshStandardMaterial({
        color: 0x5a6d88,
        metalness: 0.4,
        roughness: 0.42,
        side: THREE.FrontSide
      });
      const outerMesh = new THREE.Mesh(outerGeo, outerMat);
      outerMesh.position.set(stockCenterX, 0, 0);
      group.add(outerMesh);

      // Inner bore cylinder (darker interior)
      const innerGeo = new THREE.CylinderGeometry(innerRadius, innerRadius, stockLen, 48, 1, true);
      innerGeo.rotateZ(Math.PI / 2);
      const innerMat = new THREE.MeshStandardMaterial({
        color: 0x1f2733,
        metalness: 0.2,
        roughness: 0.7,
        side: THREE.BackSide
      });
      const innerMesh = new THREE.Mesh(innerGeo, innerMat);
      innerMesh.position.set(stockCenterX, 0, 0);
      group.add(innerMesh);

      // End cap rings (wall thickness cross-sections at both ends)
      const ringGeo = new THREE.RingGeometry(innerRadius, radius, 48);
      ringGeo.rotateY(Math.PI / 2);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0x3d4b5e,
        metalness: 0.5,
        roughness: 0.35,
        side: THREE.DoubleSide
      });

      const ring1 = new THREE.Mesh(ringGeo, ringMat);
      ring1.position.set(stockMaxX, 0, 0);
      group.add(ring1);

      const ring2 = new THREE.Mesh(ringGeo, ringMat);
      ring2.position.set(stockMinX, 0, 0);
      group.add(ring2);
    }

    this._pulsingKeepOutMeshes = [];
    this.stockMinX = stockMinX;
    this.stockMaxX = stockMaxX;
    this.isNegX = isNegX;
    this.stockCenterX = stockCenterX;
    this.stockLen = stockLen;

    const odX = (stock && (stock.odX || stock.od_x || stock.width || stock.od || stock.OuterDiameter)) || od;
    const odY = (stock && (stock.odY || stock.od_y || stock.height || stock.od || stock.OuterDiameter)) || od;
    const isNonRound = isRect || isAngle || isChannel || isIBeam;
    const effRadius = isNonRound ? Math.max(odX, odY) / 2.0 : (od / 2.0);
    const keepOutDetection = detectCollidingKeepOutZones(this.keepOutCollisions || [], deadZoneMm, this.rollerKeepOutZonesMm || []);

    if (!isFlat) {
      const effDeadZone = keepOutDetection.chuckColliding ? Math.max(deadZoneMm, keepOutDetection.chuckDeadZoneMm) : deadZoneMm;
      const chuckGroup = this.buildChuckAndKeepOutGroup(effRadius, isNonRound, odX, odY, stockMinX, stockMaxX, effDeadZone, isNegX, keepOutDetection);
      if (chuckGroup) {
        group.add(chuckGroup);
      }
    }

    this.stockMesh = group;
    if (this.stockGroup) {
      this.stockGroup.add(this.stockMesh);
    }

    if (!isFlat) {
      this.buildKeepOutOverlaysGroup(effRadius, isNonRound, odX, odY, stockMinX, stockMaxX, isNegX, keepOutDetection);
    } else if (this.keepOutOverlayGroup) {
      if (this.stockGroup) this.stockGroup.remove(this.keepOutOverlayGroup);
      if (this.disposeObject) this.disposeObject(this.keepOutOverlayGroup);
      this.keepOutOverlayGroup = null;
    }

    if (isChannel || isIBeam) {
      this.buildFlangeClearanceZonesGroup(stockMinX, stockMaxX);
    }
  }

  buildFlangeClearanceZonesGroup(stockMinX, stockMaxX) {
    if (this.flangeClearanceGroup) {
      if (this.stockGroup) this.stockGroup.remove(this.flangeClearanceGroup);
      if (this.disposeObject) this.disposeObject(this.flangeClearanceGroup);
    }
    this.flangeClearanceGroup = null;

    const stock = this.stockInfo || this.stock || {};
    const prof = String(stock.profile || stock.Profile || '').toLowerCase();
    const isChannel = prof.includes('channel');
    const isIBeam = prof.includes('ibeam') || prof.includes('i-beam') || prof.includes('i_beam');
    if (!isChannel && !isIBeam) return null;

    const w = Number(stock.width || stock.odX || stock.od_x || stock.od || stock.OuterDiameter || (isIBeam ? 100.0 : 76.2));
    const h = Number(stock.height || stock.odY || stock.od_y || stock.od || stock.OuterDiameter || (isIBeam ? 150.0 : 152.4));
    const rawT = Number(stock.thickness || stock.wall || stock.WallThickness || (isIBeam ? 8.0 : 6.35));
    const t = Math.min(rawT, Math.min(w, h) * 0.4);
    const hw = w / 2.0;
    const hh = h / 2.0;
    const vInner = Math.max(0.0, hh - t);

    const simZones = (this.simData && Array.isArray(this.simData.flangeClearanceZones))
      ? this.simData.flangeClearanceZones
      : [];
    const stockZones = Array.isArray(stock.flangeClearanceZones || stock.flange_clearance_zones)
      ? (stock.flangeClearanceZones || stock.flange_clearance_zones)
      : [];
    const zones = simZones.length > 0 ? simZones : stockZones;

    const hasShieldParam = stock.torchShieldDiameterMm !== undefined || stock.torch_shield_diameter_mm !== undefined;
    let dClear = 16.0;
    if (hasShieldParam) {
      const shieldDia = Number(stock.torchShieldDiameterMm ?? stock.torch_shield_diameter_mm ?? 28.0);
      const margin = Number(stock.torchBodyClearanceMarginMm ?? stock.torch_body_clearance_margin_mm ?? 2.0);
      dClear = Math.max(0.0, shieldDia) * 0.5 + Math.max(0.0, margin);
    } else if (zones.length > 0 && Number(zones[0].dClear) > 0) {
      dClear = Number(zones[0].dClear);
    }
    const vMax = Math.max(0.0, vInner - dClear);

    const minX = typeof stockMinX === 'number' ? stockMinX : (this.stockCenterX - (this.stockLen || 300.0) / 2.0);
    const maxX = typeof stockMaxX === 'number' ? stockMaxX : (this.stockCenterX + (this.stockLen || 300.0) / 2.0);
    const stockLen = Math.max(maxX - minX, 20.0);
    const stockCenterX = (minX + maxX) / 2.0;

    // Web U center in stockGroup local Z coordinates:
    // For I-Beam: central web is at Z = 0.
    // For C-Channel: web in channelShape (-hw..-hw+t) rotated by +PI/2 around Y sits at Z = +hw - t/2.
    const defaultWebZ = isIBeam ? 0.0 : (hw - t / 2.0);

    const flangeGroup = new THREE.Group();
    flangeGroup.name = 'flangeClearanceGroup';

    // 1. Subtle Amber Caution Strips along top (+V) and bottom (-V) web-to-flange inner root corners
    if ((zones.length > 0 || hasShieldParam) && vInner > vMax + 0.1) {
      const stripGeo = new THREE.BoxGeometry(Math.max(stockLen - 0.2, 0.5), Math.max((vInner - vMax) - 0.1, 0.1), t + 0.6);
      const stripMat = new THREE.MeshBasicMaterial({ color: 0xff9500, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const stripCenterAbsV = (vMax + vInner) / 2.0;
      for (const vSign of [1, -1]) {
        const stripMesh = new THREE.Mesh(stripGeo, stripMat.clone());
        stripMesh.name = 'flangeCautionStrip';
        stripMesh.position.set(stockCenterX, vSign * stripCenterAbsV, defaultWebZ);
        stripMesh.userData = { isCautionStrip: true, side: vSign > 0 ? '+V' : '-V' };
        flangeGroup.add(stripMesh);
      }
    }

    // 2. Highlighted Red/Amber Uncut Web-Root Corner Zones for each entry in flangeClearanceZones
    for (const zone of zones) {
      const zxMin = Number(zone.xMin ?? zone.minX ?? 0.0), zxMax = Number(zone.xMax ?? zone.maxX ?? 0.0);
      const rawV1 = Number(zone.vClamped ?? zone.vMaxReachableMm ?? vMax);
      const rawV2 = Number(zone.vTarget ?? zone.vRawExcursionMm ?? vInner);
      const isNegSide = String(zone.side || '').toUpperCase() === '-V' || Number(zone.vSign) < 0;
      const signedV1 = (isNegSide && rawV1 >= 0 && rawV2 >= 0) ? -rawV1 : rawV1;
      const signedV2 = (isNegSide && rawV1 >= 0 && rawV2 >= 0) ? -rawV2 : rawV2;
      const vLow = Math.min(signedV1, signedV2), vHigh = Math.max(signedV1, signedV2);
      const webZ = (isChannel && Number(zone.uSide) < 0) ? (-hw + t / 2.0) : defaultWebZ;
      const boxGeo = new THREE.BoxGeometry(Math.max(Math.abs(zxMax - zxMin), 1.0), Math.max(vHigh - vLow, 0.5), t + 1.0);
      const zoneMesh = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      zoneMesh.name = 'uncutWebCornerZone';
      zoneMesh.position.set((zxMin + zxMax) / 2.0, (vLow + vHigh) / 2.0, webZ);
      zoneMesh.userData = { isUncutWebCornerZone: true, zone };
      const borderLines = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), new THREE.LineBasicMaterial({ color: 0xff9500, linewidth: 2, transparent: true, opacity: 0.95 }));
      borderLines.name = 'uncutWebCornerBorder';
      zoneMesh.add(borderLines);
      flangeGroup.add(zoneMesh);
    }

    this.flangeClearanceGroup = flangeGroup;
    if (this.stockGroup) this.stockGroup.add(this.flangeClearanceGroup);
    return flangeGroup;
  }

  mapAxialToSimX(xMm) {
    const x = Number(xMm) || 0;
    const isNegX = this.isNegX !== undefined ? this.isNegX : (Math.abs(this.stockMaxX || 0) <= Math.abs(this.stockMinX || 0));
    if (x < 0 && isNegX) return x;
    const chuckFaceX = isNegX ? (this.stockMaxX || 0) : (this.stockMinX || 0);
    const inwardDir = isNegX ? -1.0 : 1.0;
    return chuckFaceX + inwardDir * x;
  }

  setKeepOutCollisions(collisions, rollerZones = null, legacyWarnings = []) {
    this.keepOutCollisions = normalizeKeepOutCollisions(collisions, legacyWarnings);
    if (rollerZones !== null && rollerZones !== undefined) {
      this.rollerKeepOutZonesMm = parseCollisionArray(rollerZones);
    }
    if (this.stockInfo) {
      this.stockInfo.keepOutCollisions = this.keepOutCollisions;
      if (rollerZones !== null && rollerZones !== undefined) this.stockInfo.rollerKeepOutZonesMm = this.rollerKeepOutZonesMm;
    }
    if (this.stockInfo || this.stock) {
      this.buildStockMesh();
      if (this.renderer && this.scene && this.camera) this.render();
    }
    return this.keepOutCollisions;
  }

  buildKeepOutOverlaysGroup(effRadius, isNonRound, odX, odY, stockMinX, stockMaxX, isNegX, detection) {
    if (this.keepOutOverlayGroup) {
      if (this.stockGroup) this.stockGroup.remove(this.keepOutOverlayGroup);
      if (this.disposeObject) this.disposeObject(this.keepOutOverlayGroup);
    }
    this.keepOutOverlayGroup = null;
    if (!detection || (!detection.rollerZones.length && !detection.overlapSpans.length)) return null;

    const overlayGroup = new THREE.Group();
    overlayGroup.name = 'keepOutCollisionOverlays';
    const makeSleeveGeo = (spanLen, clearance) => {
      if (isNonRound) return new THREE.BoxGeometry(spanLen, odY + 2 * clearance, odX + 2 * clearance);
      const geo = new THREE.CylinderGeometry(effRadius + clearance, effRadius + clearance, spanLen, 48, 1, true);
      geo.rotateZ(Math.PI / 2);
      return geo;
    };
    const makeRingAt = (xPos, radius, colorHex, tubeR) => {
      const geo = new THREE.TorusGeometry(radius, tubeR, 12, 48);
      geo.rotateY(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(xPos, 0, 0);
      return mesh;
    };

    // 1. Steady-Rest Roller Keep-Out Rings / Sleeves (amber idle, vivid pulsing orange-red when colliding)
    for (const rz of detection.rollerZones) {
      const xA = this.mapAxialToSimX(rz.startXMm), xB = this.mapAxialToSimX(rz.endXMm);
      const simMin = Math.min(xA, xB), simMax = Math.max(xA, xB);
      const geo = makeSleeveGeo(Math.max(simMax - simMin, 2.0), KEEPOUT_ROLLER_CLEARANCE_MM);
      const mat = new THREE.MeshBasicMaterial({
        color: rz.colliding ? SIM_COLORS.rollerHazard : 0xf59e0b,
        transparent: true, opacity: rz.colliding ? KEEPOUT_ROLLER_PULSE_BASE : KEEPOUT_ROLLER_BASE_OPACITY,
        depthWrite: false, side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'steadyRestKeepOutZone';
      mesh.position.set((simMin + simMax) / 2.0, 0, 0);
      mesh.userData = { keepOutKind: 'steady_rest', zoneLabel: rz.label, startXMm: rz.startXMm, endXMm: rz.endXMm, colliding: Boolean(rz.colliding), pulseBase: KEEPOUT_ROLLER_PULSE_BASE, pulseAmp: KEEPOUT_ROLLER_PULSE_AMP };
      if (rz.colliding) {
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: SIM_COLORS.chuckCollision, transparent: true, opacity: 0.95 }));
        wire.name = 'steadyRestKeepOutWireframe';
        mesh.add(wire);
        overlayGroup.add(makeRingAt(simMin, effRadius + KEEPOUT_ROLLER_CLEARANCE_MM, SIM_COLORS.chuckCollision, 0.9), makeRingAt(simMax, effRadius + KEEPOUT_ROLLER_CLEARANCE_MM, SIM_COLORS.chuckCollision, 0.9));
        this._pulsingKeepOutMeshes.push(mesh);
      }
      overlayGroup.add(mesh);
    }

    // 2. Glowing Red Collision-Intersection Markers & Highlighted Cut-Path Overlay Segments
    const highlightCoords = [];
    const segs = Array.isArray(this.segments) ? this.segments : [];
    for (const span of detection.overlapSpans) {
      const xA = this.mapAxialToSimX(span.overlapStartXMm), xB = this.mapAxialToSimX(span.overlapEndXMm);
      const simMin = Math.min(xA, xB), simMax = Math.max(xA, xB);
      const bandGeo = makeSleeveGeo(Math.max(simMax - simMin, 2.0), KEEPOUT_OVERLAP_CLEARANCE_MM);
      const bandMesh = new THREE.Mesh(bandGeo, new THREE.MeshBasicMaterial({ color: SIM_COLORS.overlapGlow, transparent: true, opacity: KEEPOUT_OVERLAP_PULSE_BASE, depthWrite: false, side: THREE.DoubleSide }));
      bandMesh.name = 'collisionOverlapBand';
      bandMesh.position.set((simMin + simMax) / 2.0, 0, 0);
      bandMesh.userData = { collisionId: span.id, keepOutKind: span.kind, colliding: true, overlapStartXMm: span.overlapStartXMm, overlapEndXMm: span.overlapEndXMm, simStartX: simMin, simEndX: simMax, pulseBase: KEEPOUT_OVERLAP_PULSE_BASE, pulseAmp: KEEPOUT_OVERLAP_PULSE_AMP };
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(bandGeo), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }));
      outline.name = 'collisionOverlapOutline';
      bandMesh.add(outline);
      overlayGroup.add(bandMesh);
      this._pulsingKeepOutMeshes.push(bandMesh);

      const ringStart = makeRingAt(simMin, effRadius + KEEPOUT_OVERLAP_CLEARANCE_MM, SIM_COLORS.overlapGlow, 1.15);
      const ringEnd = makeRingAt(simMax, effRadius + KEEPOUT_OVERLAP_CLEARANCE_MM, SIM_COLORS.overlapGlow, 1.15);
      ringStart.name = 'collisionBoundaryRing';
      ringEnd.name = 'collisionBoundaryRing';
      overlayGroup.add(ringStart, ringEnd);

      for (const seg of segs) {
        if (!seg || !seg.isCut || (!seg.torchOn && !seg.isCoaxialScribe)) continue;
        const sMin = Math.min(seg.startX, seg.endX), sMax = Math.max(seg.startX, seg.endX);
        if (!(sMax >= simMin - 0.1 && sMin <= simMax + 0.1) && !(sMax >= span.overlapStartXMm - 0.1 && sMin <= span.overlapEndXMm + 0.1)) continue;
        const steps = Math.max(1, Math.ceil(Math.abs((seg.endA || 0) - (seg.startA || 0)) / 4.0));
        for (let i = 0; i < steps; i++) {
          const f1 = i / steps, f2 = (i + 1) / steps;
          const p1 = this.machineToStockLocalPoint(seg.startX + f1 * (seg.endX - seg.startX), seg.startY + f1 * (seg.endY - seg.startY), seg.startZ + f1 * (seg.endZ - seg.startZ), (seg.startA || 0) + f1 * ((seg.endA || 0) - (seg.startA || 0)), KEEPOUT_TRAIL_LIFT_MM);
          const p2 = this.machineToStockLocalPoint(seg.startX + f2 * (seg.endX - seg.startX), seg.startY + f2 * (seg.endY - seg.startY), seg.startZ + f2 * (seg.endZ - seg.startZ), (seg.startA || 0) + f2 * ((seg.endA || 0) - (seg.startA || 0)), KEEPOUT_TRAIL_LIFT_MM);
          highlightCoords.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
      }
    }

    if (highlightCoords.length >= 6) {
      const hlGeo = new THREE.BufferGeometry();
      hlGeo.setAttribute('position', new THREE.Float32BufferAttribute(highlightCoords, 3));
      const hlLines = new THREE.LineSegments(hlGeo, new THREE.LineBasicMaterial({ color: SIM_COLORS.overlapGlow, transparent: true, opacity: 1.0, linewidth: 3 }));
      hlLines.name = 'collisionToolpathHighlight';
      hlLines.userData = { pulseBase: 0.85, pulseAmp: 0.15, colliding: true };
      overlayGroup.add(hlLines);
      this._pulsingKeepOutMeshes.push(hlLines);
    }

    this.keepOutOverlayGroup = overlayGroup;
    if (this.stockGroup) this.stockGroup.add(overlayGroup);
    return overlayGroup;
  }

  updateKeepOutPulse(nowMs) {
    if (!this._pulsingKeepOutMeshes || !this._pulsingKeepOutMeshes.length) return;
    const tSec = (Number(nowMs) || 0) / 1000.0;
    const wave = Math.sin(tSec * Math.PI * 2.0 * KEEPOUT_PULSE_FREQ_HZ);
    for (const obj of this._pulsingKeepOutMeshes) {
      if (!obj || !obj.material) continue;
      const base = obj.userData && obj.userData.pulseBase !== undefined ? obj.userData.pulseBase : KEEPOUT_CHUCK_PULSE_BASE;
      const amp = obj.userData && obj.userData.pulseAmp !== undefined ? obj.userData.pulseAmp : KEEPOUT_CHUCK_PULSE_AMP;
      obj.material.opacity = Math.max(0.08, Math.min(1.0, base + amp * wave));
    }
  }

  focusCollision(collisionOrId) {
    let col = null;
    if (typeof collisionOrId === 'string') {
      col = (this.keepOutCollisions || []).find(c => c.id === collisionOrId) || null;
    } else if (collisionOrId && typeof collisionOrId === 'object') {
      col = normalizeKeepOutCollisions([collisionOrId])[0] || null;
    }
    if (!col && this.keepOutCollisions && this.keepOutCollisions.length > 0) col = this.keepOutCollisions[0];
    if (!col) return null;

    const startMm = col.overlapEndXMm > col.overlapStartXMm ? col.overlapStartXMm : col.zoneStartXMm;
    const endMm = col.overlapEndXMm > col.overlapStartXMm ? col.overlapEndXMm : col.zoneEndXMm;
    const simX0 = this.mapAxialToSimX(startMm);
    const simX1 = this.mapAxialToSimX(endMm);
    const focusX = (simX0 + simX1) / 2.0;
    const spanX = Math.max(Math.abs(simX1 - simX0), 20.0);
    const od = (this.stockInfo && (this.stockInfo.od || this.stockInfo.OuterDiameter || this.stockInfo.height)) || 50.0;
    const viewDist = Math.max(spanX * 2.4, od * 3.2, 110.0);

    this.followTorch = false;
    if (this.controls && this.controls.target) {
      this.controls.target.set(focusX, 0, 0);
    }
    if (this.camera && this.camera.position) {
      this.camera.position.set(focusX - viewDist * 0.45, od * 1.4 + viewDist * 0.45, od * 1.2 + viewDist * 0.65);
    }
    if (this.controls && typeof this.controls.update === 'function') this.controls.update();
    if (this.renderer && this.scene && this.camera) this.render();
    return { focusX, spanX, simX0: Math.min(simX0, simX1), simX1: Math.max(simX0, simX1), collision: col };
  }

  buildChuckAndKeepOutGroup(effRadius, isRect, odX, odY, stockMinX, stockMaxX, deadZoneMm, isNegXOverride, keepOutDetection = null) {
    const chuckGroup = new THREE.Group();
    chuckGroup.name = 'chuckAndKeepOutGroup';
    const isNegX = typeof isNegXOverride === 'boolean' ? isNegXOverride : (Math.abs(stockMaxX) <= Math.abs(stockMinX));
    const chuckFaceX = isNegX ? stockMaxX : stockMinX;
    const inwardDir = isNegX ? -1.0 : 1.0, outwardDir = -inwardDir;

    // 1. Metallic Cylindrical Chuck Body behind the chuck datum face
    const chuckBodyRadius = Math.max(effRadius * 1.45, effRadius + 18.0), chuckBodyLen = 28.0;
    const chuckBodyGeo = new THREE.CylinderGeometry(chuckBodyRadius, chuckBodyRadius, chuckBodyLen, 36);
    chuckBodyGeo.rotateZ(Math.PI / 2);
    const chuckBodyMesh = new THREE.Mesh(chuckBodyGeo, new THREE.MeshStandardMaterial({ color: 0x3b4252, metalness: 0.7, roughness: 0.32 }));
    chuckBodyMesh.name = 'chuckBody';
    chuckBodyMesh.position.set(chuckFaceX + outwardDir * (chuckBodyLen / 2.0), 0, 0);
    chuckGroup.add(chuckBodyMesh);

    // 2. 4 Radial Self-Centering Chuck Jaws gripping the tube exterior
    const jawLen = Math.min(Math.max(deadZoneMm > 0 ? deadZoneMm * 0.45 : 22.0, 16.0), 32.0);
    const jawRadialHeight = Math.max((chuckBodyRadius - effRadius) * 0.85, 12.0);
    const jawGeo = new THREE.BoxGeometry(jawLen, jawRadialHeight, Math.max(effRadius * 0.32, 10.0));
    const jawMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.35 });
    for (let i = 0; i < 4; i++) {
      const angle = i * (Math.PI / 2.0);
      const surfaceR = isRect ? ((i % 2 === 0) ? (odY / 2.0) : (odX / 2.0)) : effRadius;
      const radialCenter = surfaceR + (jawRadialHeight / 2.0) - 1.0;
      const jawMesh = new THREE.Mesh(jawGeo, jawMat);
      jawMesh.name = 'chuckJaw';
      jawMesh.position.set(chuckFaceX + inwardDir * (jawLen / 2.0), Math.cos(angle) * radialCenter, Math.sin(angle) * radialCenter);
      jawMesh.rotation.x = -angle;
      chuckGroup.add(jawMesh);
    }

    // 3. Translucent Red Keep-Out Zone Sleeve (+1.5 mm radial clearance outside tube profile)
    if (deadZoneMm > 0) {
      const chuckColliding = Boolean(keepOutDetection && keepOutDetection.chuckColliding);
      const keepOutMat = new THREE.MeshBasicMaterial({
        color: SIM_COLORS.chuckCollision, transparent: true,
        opacity: chuckColliding ? KEEPOUT_CHUCK_PULSE_BASE : KEEPOUT_CHUCK_BASE_OPACITY,
        depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
      const keepOutAxialLen = Math.max(deadZoneMm - 0.2, 0.5);
      let keepOutGeo;
      if (isRect) {
        keepOutGeo = new THREE.BoxGeometry(keepOutAxialLen, odY + 2.0 * KEEPOUT_CHUCK_CLEARANCE_MM, odX + 2.0 * KEEPOUT_CHUCK_CLEARANCE_MM);
      } else {
        keepOutGeo = new THREE.CylinderGeometry(effRadius + KEEPOUT_CHUCK_CLEARANCE_MM, effRadius + KEEPOUT_CHUCK_CLEARANCE_MM, keepOutAxialLen, 48, 1, true);
        keepOutGeo.rotateZ(Math.PI / 2);
      }
      const keepOutMesh = new THREE.Mesh(keepOutGeo, keepOutMat);
      keepOutMesh.name = 'chuckKeepOutZone';
      keepOutMesh.position.set(chuckFaceX + inwardDir * (deadZoneMm / 2.0 + 0.1), 0, 0);
      keepOutMesh.userData = { keepOutKind: 'chuck_jaw', colliding: chuckColliding, pulseBase: KEEPOUT_CHUCK_PULSE_BASE, pulseAmp: KEEPOUT_CHUCK_PULSE_AMP };
      if (chuckColliding) {
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(keepOutGeo), new THREE.LineBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 0.95 }));
        wire.name = 'chuckKeepOutWireframe';
        keepOutMesh.add(wire);
        if (Array.isArray(this._pulsingKeepOutMeshes)) this._pulsingKeepOutMeshes.push(keepOutMesh);
      }
      chuckGroup.add(keepOutMesh);
    }
    return chuckGroup;
  }

  clearCutTrail() {
    while (this.cutTrailGroup.children.length > 0) {
      const obj = this.cutTrailGroup.children[0];
      this.cutTrailGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    }
    this._trailLineObjs = [];
    this._trailVertices = { startCut: [], endCut: [], feature: [], scribe: [], rapid: [] };
  }

  appendTrailSegment(p1, p2, cutType, isCut) {
    if (!this._trailVertices) return;
    const list = this._trailVertices[isCut ? cutType : 'rapid'] || this._trailVertices.feature;
    list.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    this.rebuildTrailMeshes();
  }

  rebuildTrailMeshes() {
    if (!this._trailVertices) return;
    while (this.cutTrailGroup.children.length > 0) {
      const obj = this.cutTrailGroup.children[0];
      this.cutTrailGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
    }
    for (const [key, coords] of Object.entries(this._trailVertices)) {
      if (!coords || coords.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
      const mat = new THREE.LineBasicMaterial({ color: SIM_COLORS[key] || SIM_COLORS.feature, linewidth: key === 'rapid' ? 1 : 2, transparent: key === 'rapid', opacity: key === 'rapid' ? 0.35 : 1.0 });
      this.cutTrailGroup.add(new THREE.LineSegments(geo, mat));
    }
  }

  applyInterpolatedState(segIdx, elapsedInSeg) {
    if (!this.segments || this.segments.length === 0) return;

    const idx = Math.min(Math.max(segIdx, 0), this.segments.length - 1);
    const seg = this.segments[idx];

    const dur = Math.max(seg.realDuration, 0.0001);
    const t = Math.min(Math.max(elapsedInSeg / dur, 0.0), 1.0);

    let x = seg.startX + t * (seg.endX - seg.startX);
    let y = seg.startY + t * (seg.endY - seg.startY);
    if (seg.isArc) {
      const rArc = seg.arcR0 + t * (seg.arcR1 - seg.arcR0);
      const theta = seg.arcTheta0 + t * seg.arcSweep;
      x = seg.arcCx + rArc * Math.cos(theta);
      y = seg.arcCy + rArc * Math.sin(theta);
    }
    const z = seg.startZ + t * (seg.endZ - seg.startZ);
    const a = seg.startA + t * (seg.endA - seg.startA);

    const stock = this.stockInfo || this.stock || {};
    const profileLower = (stock && (stock.profile || stock.Profile || '')).toLowerCase();
    const isFlat = profileLower === 'flat' || profileLower.includes('flat');
    const isRect = profileLower.includes('rect') || profileLower.includes('square');
    const isAngle = profileLower.includes('angle');
    const isChannel = profileLower.includes('channel');
    const isIBeam = profileLower.includes('ibeam') || profileLower.includes('i-beam') || profileLower.includes('i_beam');
    const od = (stock && (stock.od || stock.OuterDiameter)) || 50.0;
    const r = od / 2.0;

    if (isFlat) {
      // 2.5D flat plate: stock stays at origin, torch translates in X & Y
      this.stockGroup.position.set(0, 0, 0);
      this.stockGroup.rotation.set(0, 0, 0);
      this.torchGroup.position.set(x, Math.max(z, 0), -y);
    } else if (isRect || isAngle || isChannel || isIBeam) {
      // Physical Rotary CNC for Rectangular / Square HSS, Angle Iron, C-Channel & I-Beam:
      // Stock is STATIONARY along X (at X=0), rotates around X-axis by -a
      this.stockGroup.position.set(0, 0, 0);
      const aRad = (a * Math.PI) / 180.0;
      this.stockGroup.rotation.set(-aRad, 0, 0);

      const baselineZ = this.getOuterSurfaceRadiusAtAngle
        ? this.getOuterSurfaceRadiusAtAngle(a)
        : (((stock && (stock.odY || stock.od_y || stock.height || stock.od || stock.OuterDiameter)) || 50.0) / 2.0);
      // In KinematicsEngine, Machine Z = Zm - baselineZ. Therefore Zm = baselineZ + z
      const torchY = baselineZ + z;
      this.torchGroup.position.set(x, torchY, y);
    } else {
      // Physical Rotary CNC:
      // Stock is STATIONARY along X (at X=0), rotates around X-axis by -a
      // so the cut position at rotary angle a is presented directly at the TOP (+Y)
      this.stockGroup.position.set(0, 0, 0);
      const aRad = (a * Math.PI) / 180.0;
      this.stockGroup.rotation.set(-aRad, 0, 0);

      // Plasma torch is mounted from the TOP (+Y), pointing DOWN (-Y):
      // X: moves axially along the tube at cut position x
      // Y: sits at height r + z above tube center line (allowing z < 0 for eccentric Z_drop on sloped pipe walls)
      // Z: transverse cross-slide offset y (0 for on-center cuts, non-zero for eccentric bevel cuts)
      this.torchGroup.position.set(x, Math.max(0, r + z), y);
    }

    // Torch/Laser head firing beam & point light:
    // Only fires when commanded on, actively cutting (not plunging or rapid), and at cut height (relative to probed surface)
    const isFiring = Boolean(seg.torchOn && seg.isCut && !seg.isPlunge && (z <= 4.0 || (z - (seg.refOffsetZ || 0)) <= 4.0));

    if (this.headKind === 'laser' && this.laserHeadRefs) {
      updateLaserBeamState(this.laserHeadRefs, {
        isFiring,
        powerPct: seg.powerPct ?? seg.laserPowerPct,
        powerWatts: seg.powerWatts ?? seg.laserPowerWatts,
        maxPowerWatts: seg.maxPowerWatts ?? (this.stockInfo && this.stockInfo.maxLaserPowerWatts),
        isScribe: Boolean(seg.isCoaxialScribe || seg.cutType === 'scribe')
      });
    } else {
      if (this.plasmaArcMesh) {
        this.plasmaArcMesh.visible = isFiring;
        this.plasmaArcMesh.position.set(0, 0, 0);
        this.plasmaArcMesh.scale.set(1, 1, 1);
      }
      if (this.plasmaInnerCore) {
        this.plasmaInnerCore.visible = isFiring;
        this.plasmaInnerCore.position.set(0, 0, 0);
        this.plasmaInnerCore.scale.set(1, 1, 1);
      }
      if (this.plasmaLight) {
        this.plasmaLight.intensity = isFiring ? 3.0 : 0.0;
      }
    }

    this.syncCameraToTorch();
    if (typeof window !== 'undefined' && window.RotarySimFiveAxisHead && typeof window.RotarySimFiveAxisHead.onSegmentState === 'function') window.RotarySimFiveAxisHead.onSegmentState(this, idx, t, seg);

    this._currentCoords = { x, y, z, a, feed: seg.feed, feedMode: seg.feedMode || 'G94', inverseTimeF: seg.inverseTimeF ?? null, torchOn: seg.torchOn, cutType: seg.cutType, lineNum: seg.lineNum, rawLine: seg.rawLine };
  }

  syncCameraToTorch() {
    const shouldFollow = this.followTorch !== undefined ? this.followTorch : true;
    if (!shouldFollow || !this.torchGroup || !this.controls || !this.controls.target || !this.camera) return;
    if (typeof this.controls.target.x !== 'number' || typeof this.controls.target.z !== 'number') return;

    const targetX = this.torchGroup.position.x;
    const targetZ = this.torchGroup.position.z;
    const dx = targetX - this.controls.target.x;
    const dz = targetZ - this.controls.target.z;

    this.controls.target.x = targetX;
    this.controls.target.z = targetZ;

    if (this.camera.position && typeof this.camera.position.x === 'number' && typeof this.camera.position.z === 'number') {
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }
  }

  // Playback Control Methods
  play() {
    if (this.segments.length === 0) return;
    if (this.playbackState === 'completed') this.reset();
    if (this.activeM0Pause) {
      (this._clearedM0Lines ||= new Set()).add(this.activeM0Pause.lineNum);
      this.activeM0Pause = null;
    }
    this.playbackState = 'playing';
    this.lastFrameTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (this.onStateChange) this.onStateChange(this.playbackState);
  }

  pause() {
    this.playbackState = 'paused';
    if (this.onStateChange) this.onStateChange(this.playbackState);
    this.emitTelemetry();
  }

  toggle() { if (this.playbackState === 'playing') this.pause(); else this.play(); }
  stop() { this.pause(); this.reset(); }

  reset() {
    this.currentSegIdx = 0; this.segElapsed = 0.0; this.elapsedTotal = 0.0;
    this.activeM0Pause = null;
    if (this._clearedM0Lines) this._clearedM0Lines.clear();
    this.clearCutTrail();
    this.applyInterpolatedState(0, 0.0);
    this.playbackState = 'idle';
    if (this.onStateChange) this.onStateChange(this.playbackState);
    this.emitTelemetry();
  }

  stepForward(seconds = 0.5) { this.pause(); this.advanceTime(seconds); }
  stepBackward(seconds = 0.5) { this.pause(); this.seekToTime(Math.max(this.elapsedTotal - seconds, 0.0)); }

  seekToProgress(ratio) {
    if (!this.totalDuration || this.totalDuration <= 0) return;
    this.seekToTime(Math.min(Math.max(ratio, 0.0), 1.0) * this.totalDuration);
  }

  seekToTime(targetSeconds) {
    const target = Math.min(Math.max(targetSeconds, 0.0), this.totalDuration);
    this.clearCutTrail();
    let accum = 0.0, foundIdx = 0, foundElapsed = 0.0;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (accum + seg.realDuration >= target) { foundIdx = i; foundElapsed = target - accum; break; }
      this.recordSegmentToTrail(seg, seg.realDuration);
      accum += seg.realDuration;
      if (i === this.segments.length - 1) { foundIdx = i; foundElapsed = seg.realDuration; }
    }
    this.currentSegIdx = foundIdx;
    this.segElapsed = foundElapsed;
    this.elapsedTotal = target;
    this.activeM0Pause = null;
    if (this._clearedM0Lines && Array.isArray(this.m0Pauses)) {
      for (const p of this.m0Pauses) { if (p && p.segIdx >= this.currentSegIdx) this._clearedM0Lines.delete(p.lineNum); }
    }
    if (this.segments[foundIdx] && foundElapsed > 0) this.recordSegmentToTrail(this.segments[foundIdx], foundElapsed);
    this.rebuildTrailMeshes();
    this.applyInterpolatedState(this.currentSegIdx, this.segElapsed);
    this.emitTelemetry();
  }

  recordSegmentToTrail(seg, elapsed) { this.recordSegmentPartial(seg, 0, elapsed); }
  setSpeed(mult) { this.speedMultiplier = Math.max(parseFloat(mult) || 1.0, 0.1); this.emitTelemetry(); }
  setDynamicTraverse(enabled) { this.dynamicTraverse10x = !!enabled; }

  setAutoSkipM0(enabled) {
    this.autoSkipM0 = !!enabled;
    if (this.autoSkipM0 && this.activeM0Pause) {
      (this._clearedM0Lines ||= new Set()).add(this.activeM0Pause.lineNum);
      this.activeM0Pause = null;
      this.play();
    }
    this.emitTelemetry();
  }

  _pauseAtM0(m0, segIdx, segElapsed) {
    this.activeM0Pause = m0;
    this.playbackState = 'paused';
    if (this.rebuildTrailMeshes) this.rebuildTrailMeshes();
    this.applyInterpolatedState(segIdx, segElapsed);
    this._currentCoords = Object.assign({}, this._currentCoords || { x: 0, y: 0, z: 0, a: 0, feed: 0, torchOn: false, cutType: 'feature' }, { lineNum: m0.lineNum, rawLine: m0.rawLine });
    if (this.onStateChange) this.onStateChange(this.playbackState);
    this.emitTelemetry();
  }

  advanceTime(dtSec) {
    if (this.segments.length === 0) return;
    const cleared = this._clearedM0Lines || (this._clearedM0Lines = new Set());
    let dt = dtSec;
    while (dt > 0 && this.currentSegIdx < this.segments.length) {
      if (this.segElapsed === 0.0 && !this.autoSkipM0) {
        const m0 = findPendingM0Pause(this.m0Pauses, this.currentSegIdx, cleared);
        if (m0) { this._pauseAtM0(m0, this.currentSegIdx, 0.0); return; }
      }
      const seg = this.segments[this.currentSegIdx];
      const remInSeg = seg.realDuration - this.segElapsed;
      if (dt < remInSeg) {
        const prevElapsed = this.segElapsed;
        this.segElapsed += dt;
        this.elapsedTotal += dt;
        this.recordSegmentPartial(seg, prevElapsed, this.segElapsed);
        dt = 0;
      } else {
        this.recordSegmentPartial(seg, this.segElapsed, seg.realDuration);
        this.elapsedTotal += remInSeg;
        dt -= remInSeg;
        this.currentSegIdx++;
        this.segElapsed = 0.0;
        if (this.currentSegIdx === this.segments.length && !this.autoSkipM0) {
          const tailM0 = findPendingM0Pause(this.m0Pauses, this.segments.length, cleared);
          if (tailM0) {
            const lastIdx = this.segments.length - 1;
            this._pauseAtM0(tailM0, lastIdx, this.segments[lastIdx].realDuration);
            return;
          }
        }
      }
    }
    if (this.currentSegIdx >= this.segments.length) {
      this.currentSegIdx = this.segments.length - 1;
      this.segElapsed = this.segments[this.currentSegIdx].realDuration;
      this.elapsedTotal = this.totalDuration;
      this.playbackState = 'completed';
      if (this.onStateChange) this.onStateChange(this.playbackState);
    }
    this.rebuildTrailMeshes();
    this.applyInterpolatedState(this.currentSegIdx, this.segElapsed);
    this.emitTelemetry();
  }

  recordSegmentPartial(seg, tStart, tEnd) {
    if (seg.isDwell && !seg.isPointMark) return;
    const dur = Math.max(seg.realDuration, 0.0001);
    const frac1 = Math.min(Math.max(tStart / dur, 0.0), 1.0);
    const frac2 = Math.min(Math.max(tEnd / dur, 0.0), 1.0);
    if (frac1 >= frac2) return;

    const stock = this.stockInfo || this.stock || {};
    const od = (stock && (stock.od || stock.OuterDiameter)) || 50.0;
    const r = od / 2.0;
    const profileLower = (stock && (stock.profile || stock.Profile || '')).toLowerCase();
    const isFlat = profileLower === 'flat' || profileLower.includes('flat');
    const isRect = profileLower.includes('rect') || profileLower.includes('square');
    const isAngle = profileLower.includes('angle');
    const isChannel = profileLower.includes('channel');
    const isIBeam = profileLower.includes('ibeam') || profileLower.includes('i-beam') || profileLower.includes('i_beam');
    const isNonRound = isRect || isAngle || isChannel || isIBeam;

    const x1 = seg.startX + frac1 * (seg.endX - seg.startX);
    const y1 = seg.startY + frac1 * (seg.endY - seg.startY);
    const z1 = seg.startZ + frac1 * (seg.endZ - seg.startZ);
    const a1 = seg.startA + frac1 * (seg.endA - seg.startA);

    const x2 = seg.startX + frac2 * (seg.endX - seg.startX);
    const y2 = seg.startY + frac2 * (seg.endY - seg.startY);
    const z2 = seg.startZ + frac2 * (seg.endZ - seg.startZ);
    const a2 = seg.startA + frac2 * (seg.endA - seg.startA);

    const isActiveSurfaceTrail = (seg.torchOn || seg.isCoaxialScribe) && seg.isCut;
    const key = isActiveSurfaceTrail ? seg.cutType : 'rapid';
    if (!this._trailVertices) this._trailVertices = { startCut: [], endCut: [], feature: [], scribe: [], rapid: [] };
    const list = this._trailVertices[key] || this._trailVertices.feature;

    if (seg.isPointMark) {
      // Render a 4 mm (2.0 mm half-arm) 3D center-punch crosshair on the stock surface
      const armMm = 2.0;
      if (isFlat) {
        list.push(
          x1 - armMm, 0.35, -y1, x1 + armMm, 0.35, -y1,
          x1, 0.35, -(y1 - armMm), x1, 0.35, -(y1 + armMm)
        );
      } else {
        const odY = (stock && (stock.odY || stock.od_y || stock.height || stock.od || stock.OuterDiameter)) || 50.0;
        const baselineZ = odY / 2.0;
        const kerfLiftMm = 0.35; // Radial kerf trail clearance above OD mesh to avoid depth z-fighting
        const rad = (a1 * Math.PI) / 180.0;
        const cosA = Math.cos(rad);
        const sinA = Math.sin(rad);
        let worldY, worldZ;
        if (isNonRound) {
          worldY = baselineZ + z1 + kerfLiftMm;
          worldZ = y1;
        } else if (r > 0) {
          const clampedY = Math.max(-r, Math.min(r, y1));
          const chordY = Math.sqrt(Math.max(0.0, r * r - clampedY * clampedY));
          worldY = chordY + kerfLiftMm * (chordY / r);
          worldZ = clampedY + kerfLiftMm * (clampedY / r);
        } else {
          worldY = r + kerfLiftMm;
          worldZ = y1;
        }
        const py = worldY * cosA - worldZ * sinA;
        const pz = worldY * sinA + worldZ * cosA;
        // Axial crosshair arm (along X)
        list.push(x1 - armMm, py, pz, x1 + armMm, py, pz);
        // Transverse crosshair arm (along surface tangent)
        if (isNonRound) {
          const py1 = worldY * cosA - (y1 - armMm) * sinA;
          const pz1 = worldY * sinA + (y1 - armMm) * cosA;
          const py2 = worldY * cosA - (y1 + armMm) * sinA;
          const pz2 = worldY * sinA + (y1 + armMm) * cosA;
          list.push(x1, py1, pz1, x1, py2, pz2);
        } else {
          const daRad = armMm / Math.max(r, 5.0);
          const py1 = worldY * Math.cos(rad - daRad) - worldZ * Math.sin(rad - daRad);
          const pz1 = worldY * Math.sin(rad - daRad) + worldZ * Math.cos(rad - daRad);
          const py2 = worldY * Math.cos(rad + daRad) - worldZ * Math.sin(rad + daRad);
          const pz2 = worldY * Math.sin(rad + daRad) + worldZ * Math.cos(rad + daRad);
          list.push(x1, py1, pz1, x1, py2, pz2);
        }
      }
      return;
    }

    if (isFlat) {
      const mapFt = (mx, my, mz, u) => (typeof window !== 'undefined' && window.RotarySimFiveAxisHead && typeof window.RotarySimFiveAxisHead.mapFlatTrailPoint === 'function') ? window.RotarySimFiveAxisHead.mapFlatTrailPoint(mx, my, mz, seg, u) : [mx, my];
      if (seg.isArc) {
        const subSweep = Math.abs((frac2 - frac1) * seg.arcSweep);
        const arcSteps = Math.max(1, Math.ceil(subSweep / ((5.0 * Math.PI) / 180.0)));
        for (let s = 0; s < arcSteps; s++) {
          const u1 = frac1 + (s / arcSteps) * (frac2 - frac1);
          const u2 = frac1 + ((s + 1) / arcSteps) * (frac2 - frac1);
          const rA = seg.arcR0 + u1 * (seg.arcR1 - seg.arcR0);
          const rB = seg.arcR0 + u2 * (seg.arcR1 - seg.arcR0);
          const thA = seg.arcTheta0 + u1 * seg.arcSweep;
          const thB = seg.arcTheta0 + u2 * seg.arcSweep;
          const pA = mapFt(seg.arcCx + rA * Math.cos(thA), seg.arcCy + rA * Math.sin(thA), seg.startZ + u1 * (seg.endZ - seg.startZ), u1), pB = mapFt(seg.arcCx + rB * Math.cos(thB), seg.arcCy + rB * Math.sin(thB), seg.startZ + u2 * (seg.endZ - seg.startZ), u2);
          list.push(pA[0], 0.35, -pA[1], pB[0], 0.35, -pB[1]);
        }
      } else {
        const p1 = mapFt(x1, y1, z1, frac1), p2 = mapFt(x2, y2, z2, frac2);
        list.push(p1[0], 0.35, -p1[1], p2[0], 0.35, -p2[1]);
      }
    } else {
      const da = Math.abs(a2 - a1);
      // Subdivide arcs into small steps so curved toolpaths follow the cylinder/box smoothly
      const steps = Math.max(1, Math.ceil(da / 3.0));
      const odY = (stock && (stock.odY || stock.od_y || stock.height || stock.od || stock.OuterDiameter)) || 50.0;
      const baselineZ = odY / 2.0;
      const isCutMove = (seg.torchOn || seg.isCoaxialScribe) && seg.isCut;
      const kerfLiftMm = 0.35; // Visual kerf trail clearance above OD mesh to prevent z-fighting

      for (let s = 0; s < steps; s++) {
        const stepFrac1 = s / steps;
        const stepFrac2 = (s + 1) / steps;
        const curA1 = a1 + stepFrac1 * (a2 - a1);
        const curA2 = a1 + stepFrac2 * (a2 - a1);
        const curX1 = x1 + stepFrac1 * (x2 - x1);
        const curX2 = x1 + stepFrac2 * (x2 - x1);
        const curY1 = y1 + stepFrac1 * (y2 - y1);
        const curY2 = y1 + stepFrac2 * (y2 - y1);
        const curZ1 = z1 + stepFrac1 * (z2 - z1);
        const curZ2 = z1 + stepFrac2 * (z2 - z1);

        let worldY1, worldZ1, worldY2, worldZ2;
        if (isNonRound) {
          const offset = isCutMove ? kerfLiftMm : 0.0;
          worldY1 = baselineZ + curZ1 + offset;
          worldZ1 = curY1;
          worldY2 = baselineZ + curZ2 + offset;
          worldZ2 = curY2;
        } else if (isCutMove && r > 0) {
          // Project eccentric lateral offset Y onto cylinder chord height sqrt(R^2 - Y^2)
          // and offset radially outward along unit normal (chordY / R, clampedY / R) so
          // every cut-trail vertex lies at exact radius R + 0.35 mm on the pipe OD.
          const clampedY1 = Math.max(-r, Math.min(r, curY1));
          const chordY1 = Math.sqrt(Math.max(0.0, r * r - clampedY1 * clampedY1));
          worldY1 = chordY1 + kerfLiftMm * (chordY1 / r);
          worldZ1 = clampedY1 + kerfLiftMm * (clampedY1 / r);

          const clampedY2 = Math.max(-r, Math.min(r, curY2));
          const chordY2 = Math.sqrt(Math.max(0.0, r * r - clampedY2 * clampedY2));
          worldY2 = chordY2 + kerfLiftMm * (chordY2 / r);
          worldZ2 = clampedY2 + kerfLiftMm * (clampedY2 / r);
        } else {
          worldY1 = Math.max(0.0, r + curZ1);
          worldZ1 = curY1;
          worldY2 = Math.max(0.0, r + curZ2);
          worldZ2 = curY2;
        }

        const rad1 = (curA1 * Math.PI) / 180.0;
        const rad2 = (curA2 * Math.PI) / 180.0;

        const p1x = curX1;
        const p1y = worldY1 * Math.cos(rad1) - worldZ1 * Math.sin(rad1);
        const p1z = worldY1 * Math.sin(rad1) + worldZ1 * Math.cos(rad1);

        const p2x = curX2;
        const p2y = worldY2 * Math.cos(rad2) - worldZ2 * Math.sin(rad2);
        const p2z = worldY2 * Math.sin(rad2) + worldZ2 * Math.cos(rad2);

        list.push(p1x, p1y, p1z, p2x, p2y, p2z);
      }
    }
  }

  emitTelemetry() {
    if (!this.onTelemetryUpdate) return;
    const c = this._currentCoords || { x: 0, y: 0, z: 0, a: 0, feed: 0, torchOn: false, cutType: 'feature', lineNum: 0, rawLine: '' };
    const progress = this.totalDuration > 0 ? Math.min(Math.max(this.elapsedTotal / this.totalDuration, 0.0), 1.0) : 0.0;
    const gcodeUnits = this.gcodeUnits || (this.simData && this.simData.gcodeUnits) || 'mm';
    const rawActiveUnits = (typeof window !== 'undefined' && window.RotaryUnits && typeof window.RotaryUnits.getActiveUnits === 'function') ? window.RotaryUnits.getActiveUnits() : gcodeUnits;
    const isImp = /^(in|imperial)$/i.test(String(rawActiveUnits || ''));
    const activeUnits = isImp ? 'in' : 'mm';
    this.onTelemetryUpdate({
      x: c.x, y: c.y, z: c.z, a: c.a, feed: c.feed, feedMode: c.feedMode || 'G94', inverseTimeF: c.inverseTimeF ?? null,
      units: activeUnits, gcodeUnits, displayUnits: activeUnits,
      displayX: isImp ? (c.x / 25.4) : c.x, displayY: isImp ? (c.y / 25.4) : c.y, displayZ: isImp ? (c.z / 25.4) : c.z,
      displayFeed: isImp ? (c.feed / 25.4) : c.feed, feedUnitLabel: isImp ? 'IPM' : 'mm/min', lenUnitLabel: isImp ? 'in' : 'mm',
      torchOn: c.torchOn, cutType: c.cutType, lineNum: c.lineNum, rawLine: c.rawLine,
      currentTime: this.elapsedTotal, totalDuration: this.totalDuration, progress,
      speedMultiplier: this.speedMultiplier, playbackState: this.playbackState,
      currentSegIdx: this.currentSegIdx, totalSegments: this.segments.length,
      activeM0Pause: this.activeM0Pause || null, autoSkipM0: !!this.autoSkipM0
    });
  }

  /** Computes simulation time delta (seconds) for a frame, applying 10x per-segment on non-cut/rapid moves. */
  computeFrameSimDt(deltaMs) {
    let remainingRealSec = (deltaMs / 1000.0) * this.speedMultiplier;
    if (!this.dynamicTraverse10x || !this.segments || this.segments.length === 0) {
      return remainingRealSec;
    }
    let simDtSec = 0.0;
    let idx = this.currentSegIdx;
    let segEl = this.segElapsed;
    while (remainingRealSec > 1e-9 && idx < this.segments.length) {
      const seg = this.segments[idx];
      const remInSeg = Math.max(seg.realDuration - segEl, 0.0);
      const isRapidOrNonCut = (!seg.torchOn && !seg.isCoaxialScribe) || !seg.isCut;
      const segMult = isRapidOrNonCut ? 10.0 : 1.0;
      const maxSimAdvance = remainingRealSec * segMult;
      if (maxSimAdvance < remInSeg) {
        simDtSec += maxSimAdvance;
        remainingRealSec = 0;
      } else {
        simDtSec += remInSeg;
        remainingRealSec -= remInSeg / segMult;
        idx++;
        segEl = 0.0;
      }
    }
    return simDtSec;
  }

  startRenderLoop() {
    const loop = (now) => {
      this.animId = requestAnimationFrame(loop);

      if (this.playbackState === 'playing' && this.lastFrameTime) {
        const deltaMs = Math.min(now - this.lastFrameTime, 100); // clamp dt
        this.advanceTime(this.computeFrameSimDt(deltaMs));
      }

      this.lastFrameTime = now;
      this.updateKeepOutPulse(now);
      if (this.controls) this.controls.update();
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    };

    this.animId = requestAnimationFrame(loop);
  }

  handleResize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width > 0 && height > 0) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    }
  }

  render() {
    if (this.controls) this.controls.update();
    if (this.renderer && this.scene && this.camera) {
      try {
        this.renderer.render(this.scene, this.camera);
      } catch (err) {
        if (typeof window !== 'undefined' && window.RotaryErrors) {
          window.RotaryErrors.capture(err, { action: 'CncSimulator.render', kind: 'caught_error' });
        }
        throw err;
      }
    }
  }

  disposeObject(obj) {
    if (!obj) return;
    obj.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) (Array.isArray(child.material) ? child.material : [child.material]).forEach((m) => m.dispose());
    });
  }

  resetCamera(preset = 'iso') {
    if (!this.camera || !this.controls) return;
    const od = (this.stockInfo && (this.stockInfo.od || this.stockInfo.OuterDiameter)) || 50.0;
    const targetX = this.stockCenterX !== undefined ? this.stockCenterX : -(this.stockInfo.length || 300) / 2;
    const len = this.stockLen || (this.stockInfo && (this.stockInfo.length || this.stockInfo.Length)) || 300.0;
    const viewDist = Math.max(len * 0.85, od * 3.5, 120);
    if (typeof this.camera.far === 'number' && this.camera.far < Math.max(100000.0, len * 20.0)) {
      this.camera.far = Math.max(100000.0, len * 20.0);
      if (typeof this.camera.updateProjectionMatrix === 'function') this.camera.updateProjectionMatrix();
    }
    this.controls.target.set(targetX, 0, 0);
    if (preset === 'side') {
      this.camera.position.set(targetX, 0, viewDist * 1.2);
    } else if (preset === 'top') {
      this.camera.position.set(targetX, viewDist * 1.3, 0.01);
    } else if (preset === 'front') {
      this.camera.position.set(targetX + viewDist, 0, 0);
    } else if (preset === 'torch') {
      this.followTorch = true;
      const tc = this.torchGroup ? this.torchGroup.position : new THREE.Vector3(targetX, od / 2 + 10, 0);
      this.controls.target.set(tc.x, tc.y - 10, tc.z);
      this.camera.position.set(tc.x - 45, tc.y + 40, tc.z + 55);
    } else {
      this.camera.position.set(targetX - viewDist * 0.45, od * 2.0 + viewDist * 0.4, od * 1.5 + viewDist * 0.55);
    }
    this.controls.update();
  }

  step(seconds = 0.5) { return this.stepForward(seconds); }
  setSimulatorProgram(gcodeText, stockInfo = null) { return this.loadProgram(gcodeText, stockInfo); }

  destroy() {
    if (this.animId) { cancelAnimationFrame(this.animId); this.animId = null; }
    const safeRun = (action, fn) => { try { fn(); } catch (err) { if (typeof window !== 'undefined' && window.RotaryErrors) window.RotaryErrors.capture(err, { action, kind: 'caught_error' }); } };
    if (this._resizeHandler && typeof window !== 'undefined' && window.removeEventListener) { safeRun('CncSimulator.destroy.removeResizeListener', () => window.removeEventListener('resize', this._resizeHandler)); this._resizeHandler = null; }
    if (this._unitsChangedHandler && typeof window !== 'undefined' && window.removeEventListener) { safeRun('CncSimulator.destroy.removeUnitsListener', () => window.removeEventListener('rotary:units-changed', this._unitsChangedHandler)); this._unitsChangedHandler = null; }
    if (this.controls) { safeRun('CncSimulator.destroy.disposeControls', () => this.controls.dispose()); this.controls = null; }
    if (this.renderer) { safeRun('CncSimulator.destroy.disposeRenderer', () => { this.renderer.dispose(); this.renderer.forceContextLoss(); }); this.renderer = null; }
  }
}

export function setSimulatorProgram(gcodeText, stockInfo = null) {
  const runner = () => (typeof window !== 'undefined' && window.__cncSimulator) ? window.__cncSimulator.loadProgram(gcodeText, stockInfo) : null;
  return (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.run === 'function') ? window.RotaryErrors.run('setSimulatorProgram', runner) : runner();
}

const SIMULATOR_CONTROLLER_METHODS = [
  'loadProgram', 'play', 'pause', 'toggle', 'stop', 'reset', 'step', 'stepForward', 'stepBackward',
  'seekToProgress', 'seekToTime', 'setSpeed', 'setDynamicTraverse', 'setAutoSkipM0', 'resetCamera',
  'setKeepOutCollisions', 'focusCollision', 'destroy', 'handleResize', 'setSimulatorProgram'
];
for (const method of SIMULATOR_CONTROLLER_METHODS) {
  const orig = CncSimulator.prototype[method];
  if (typeof orig === 'function' && !orig.__rotaryWrapped) {
    CncSimulator.prototype[method] = function(...args) {
      if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.run === 'function') return window.RotaryErrors.run(`CncSimulator.${method}`, () => orig.apply(this, args));
      return orig.apply(this, args);
    };
    CncSimulator.prototype[method].__rotaryWrapped = true;
    CncSimulator.prototype[method].__originalFn = orig;
  }
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    CncSimulator, parseGCodeToSegments, GCodeListingHighlighter, listingLineForTelemetry, pickPanelForProgram,
    extractM0Pauses, findPendingM0Pause, syncM0PauseOverlay, setSimulatorProgram,
    normalizeKeepOutCollisions, detectCollidingKeepOutZones, renderKeepOutCollisionBannerHtml
  });
  if (window.RotaryErrors && typeof window.RotaryErrors.wrapGlobals === 'function') {
    window.RotaryErrors.wrapGlobals([
      'setSimulatorProgram', 'simTogglePlay', 'simReset', 'simStepForward', 'simStepBackward', 'simOnScrub',
      'simSetSpeed', 'simToggle10xTraverse', 'simToggleAutoSkipM0', 'simResumeM0', 'simResetCamera', 'simPrevStick', 'simNextStick',
      'focusKeepOutCollision', 'applyKeepOutOverride', 'toggleKeepOutOverrideConfirm', 'applyKeepOutSuggestion', 'syncKeepOutCollisionBanners'
    ]);
  }
}
