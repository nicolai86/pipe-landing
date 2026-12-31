/**
 * RotaryCAM Live Editor Main Workbench Coordinator (RFC v3 Sections 7 & 8).
 *
 * Orchestrates:
 *   - Dedicated ES-module compile Web Worker + Wasmoon Lua 5.4 host
 *   - 16 ms keystroke debounce + monotonic `seq` stale-reply guard
 *   - Tier B LKG non-blocking amber pill (never blanks 3D/G-code while typing)
 *   - 750 ms Worker watchdog with automatic `worker.terminate()` & transparent respawn
 *   - Lazy loading of all 19 plasma `.lua` post-processors (5 flagship preloaded on boot)
 *   - URL `#v1=` deflate-raw shareable link sync
 *   - Dual-stage viewport:
 *       - `3D Model`: `LiveViewport3D` assembled/folded CAD B-Rep viewer
 *       - `1D Stick` / `Flat Sheet`: Unmodified production desktop `CncSimulator`
 *         (`../sim/simulator.js` + `rotary-cam-wasm.js` + `rotary_cam.wasm`)
 *   - Bidirectional Editor <-> 3D Viewport / 1D Simulator <-> G-Code provenance sync
 */

import { EXAMPLES, FLAGSHIP_DIALECT_IDS, DIALECT_BY_ID } from './examples.js';
import { RotaryScriptEditor } from './editor-cm.js';
import { LiveViewport3D } from './viewport-3d.js';
import { GcodePane } from './gcode-pane.js';
import { DesktopHandoffModal } from './handoff-modal.js';
import { deflateRawBase64Url, inflateRawBase64Url } from './url-codec.js';
import { CncSimulator } from '../sim/simulator.js';

const COMPILE_DEBOUNCE_MS = 120;
const SLOW_COMPILE_PILL_MS = 400;
const WATCHDOG_TIMEOUT_MS = 12000;
const MAX_CONSECUTIVE_WORKER_CRASHES = 2;
const WASM_URL = './vendor/rotary_live_editor.wasm?v=20261229b';
const LUA_WASM_URL = './vendor/wasmoon-glue.wasm';
const SIM_WASM_URL = './sim/rotary_cam.wasm';
const POSTS_BASE_URL = './assets/post_processors/';
const SIM_BG_HEX = 0x070a0f;
const SLIDER_MAX = 1000;

class LiveEditorApp {
  constructor() {
    this.worker = null;
    this.workerReady = false;
    this._compileInFlight = false;
    this._compileQueued = false;
    this.workerRespawns = 0;
    this.consecutiveWorkerCrashes = 0;
    this._respawnedAfterError = false;

    this.seq = 0;
    this.latestCompileSeq = 0;
    this.pendingStepSeq = 0;
    this.debounceTimer = 0;
    this.watchdogTimer = 0;
    this._slowPillTimer = 0;
    this._compileInFlight = false;
    this._compileQueued = false;

    this.loadedPosts = new Map();
    this.inflightPostFetches = new Map();

    this.currentExample = EXAMPLES[0];
    this.currentDialectId = EXAMPLES[0].dialect;
    this.currentProcess = 'plasma';
    this.currentMember = 'diag';
    this.viewMode = '3d';
    this._pendingAutoFit = false;
    this.lastProvenance = null;
    this.lastSummary = null;
    this.lastGcode = '';
    this.lastDiagnostics = [];
    this.lastRuntimeErrors = [];

    // Production desktop CncSimulator state (mounted lazily on first 1D Stick switch)
    this.sim = null;
    this.simFollowTorch = true;
    this.simSpeed = 1.0;
    this._simLoadSeq = 0;
    this._simLoadedGcode = null;
    this._simLoadedStockKey = '';
    this._simResizeObserver = null;
    this._isScrubbingSim = false;
    this._lastSimHighlightLine = 0;

    this._bindDom();
    this._initComponents();
    this._wireToolbar();
    this._wireSimControls();
    this._wireSplittersAndTabs();
    this._wireGlobalErrorHandlers();
    this._syncViewModeUi(null);
  }

  _bindDom() {
    this.workbenchEl = document.getElementById('liveWorkbench');
    this.exampleSelect = document.getElementById('exampleSelect');
    this.memberSelect = document.getElementById('memberSelect');
    this.viewModeButtons = Array.from(document.querySelectorAll('[data-view-mode]'));
    this.viewModeSimBtn = document.getElementById('viewModeSimBtn');
    this.gcodePaneHintEl = document.getElementById('gcodePaneHint');
    this.exportStepBtn = document.getElementById('exportStepBtn');
    this.shareUrlBtn = document.getElementById('shareUrlBtn');
    this.openDesktopBtn = document.getElementById('openDesktopBtn');
    this.desktopHandoffDialogEl = document.getElementById('desktopHandoffModal');

    this.statusPillEl = document.getElementById('compileStatusPill');
    this.timingReadoutEl = document.getElementById('timingReadout');
    this.diagStripEl = document.getElementById('diagStrip');
    this.diagListEl = document.getElementById('diagList');
    this.diagCountEl = document.getElementById('diagCount');
    this.diagToggleBtn = document.getElementById('diagToggleBtn');

    this.editorMountEl = document.getElementById('cmEditorMount');
    this.viewportPaneEl = document.getElementById('viewportPane');
    this.viewportPaneTitleEl = document.getElementById('viewportPaneTitle');
    this.viewportCanvasWrapEl = this.viewportPaneEl
      ? this.viewportPaneEl.querySelector('[data-viewport-canvas]')
      : null;
    this.simCanvasWrapEl = this.viewportPaneEl
      ? this.viewportPaneEl.querySelector('[data-sim-canvas-wrap]')
      : null;
    this.simCanvasEl = document.getElementById('cncSimCanvas');
    this.viewportLegendEl = document.getElementById('viewportLegend');
    this.viewportLoaderEl = document.getElementById('viewportLoader');
    this.viewportLoaderTextEl = document.getElementById('viewportLoaderText');
    this.torchScrubberBarEl = document.getElementById('torchScrubberBar');
    this.torchPlayBtn = document.getElementById('torchPlayBtn');
    this.torchResetBtn = document.getElementById('torchResetBtn');
    this.torchFollowBtn = document.getElementById('torchFollowBtn');
    this.torchScrubberEl = document.getElementById('torchScrubber');
    this.torchSpeedSelect = document.getElementById('torchSpeedSelect');
    this.torchReadoutEl = document.getElementById('torchReadout');
    this.gcodePaneEl = document.getElementById('gcodePane');
  }

  _initComponents() {
    // 1. Populate Examples dropdown
    if (this.exampleSelect) {
      this.exampleSelect.innerHTML = '';
      for (const ex of EXAMPLES) {
        const opt = document.createElement('option');
        opt.value = ex.id;
        opt.textContent = ex.name;
        this.exampleSelect.appendChild(opt);
      }
    }

    // 2. CodeMirror 6 Editor
    this.editor = new RotaryScriptEditor(this.editorMountEl, {
      onChange: () => {
        this._scheduleCompile();
      },
      onCursorLine: (lineNo) => {
        this._syncFromEditorLine(lineNo, true);
      },
      onHoverLine: (lineNo) => {
        this._syncFromEditorLine(lineNo, false);
      },
    });

    // 3. Three.js WebGL2 3D B-Rep Viewport (3D Model view)
    this.viewport = new LiveViewport3D(this.viewportPaneEl, {
      onPickFeature: (featureNumId, memberId) => {
        this._syncFrom3DPick(featureNumId, memberId);
      },
      onError: (msg) => {
        this._recordRuntimeError('webgl', msg);
      },
    });

    // 4. Virtualized G-Code Pane
    this.gcodePane = new GcodePane(this.gcodePaneEl, {
      onSelectDialect: (dialectId) => {
        this._selectDialect(dialectId);
      },
      onSelectLine: (lineNo) => {
        if (this.viewMode === 'sim') {
          this._seekSimToLine(lineNo);
        }
        this._syncEditorFromGcodeLine(lineNo, true);
      },
      onApplyQuickFix: (quickFix) => {
        this.editor.applyQuickFix(quickFix);
      },
      onError: (msg) => {
        this._recordRuntimeError('gcode', msg);
      },
    });

    // 5. "Open in RotaryCAM" Desktop Handoff Modal
    this.handoffModal = new DesktopHandoffModal(this.desktopHandoffDialogEl, {
      onExportStep: () => {
        this._requestStepExport();
      },
      onError: (msg) => {
        this._recordRuntimeError('handoff', msg);
      },
    });
  }

  _wireToolbar() {
    if (this.exampleSelect) {
      this.exampleSelect.addEventListener('change', () => {
        const found = EXAMPLES.find((e) => e.id === this.exampleSelect.value);
        if (found) {
          this.loadExample(found);
        }
      });
    }

    if (this.memberSelect) {
      this.memberSelect.addEventListener('change', () => {
        const nextMember = this.memberSelect.value;
        if (!nextMember) return;
        this.currentMember = nextMember;
        this.editor.upsertDirective('preview', nextMember);
        this._scheduleCompile(0);
      });
    }

    for (const btn of this.viewModeButtons) {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.viewMode === 'sim' ? 'sim' : '3d';
        this.setViewMode(nextMode);
      });
    }

    if (this.exportStepBtn) {
      this.exportStepBtn.addEventListener('click', () => {
        this._requestStepExport();
      });
    }

    if (this.shareUrlBtn) {
      this.shareUrlBtn.addEventListener('click', async () => {
        try {
          const { encoded } = await deflateRawBase64Url(this.editor.getValue());
          const nextHash = `#v1=${encoded}`;
          history.replaceState(null, '', nextHash);
          const shareHref = window.location.href;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareHref);
          }
          const prev = this.shareUrlBtn.textContent;
          this.shareUrlBtn.textContent = 'Link Copied';
          setTimeout(() => {
            this.shareUrlBtn.textContent = prev;
          }, 1500);
        } catch (err) {
          this._recordRuntimeError('share', `Share URL failed: ${err.message}`);
        }
      });
    }

    if (this.openDesktopBtn) {
      this.openDesktopBtn.addEventListener('click', () => {
        if (!this.handoffModal) return;
        const exampleSlug = (this.currentExample && this.currentExample.id) || this.currentMember || 'rotarycam-model';
        this.handoffModal.open({
          source: this.editor.getValue(),
          dialect: this.currentDialectId,
          process: this.currentProcess,
          member: this.currentMember,
          name: exampleSlug,
        });
      });
    }

    // Viewport camera presets (routed to active 3D B-Rep viewer or 1D Stick CncSimulator)
    for (const btn of document.querySelectorAll('[data-cam-preset]')) {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.camPreset;
        if (this.viewMode === 'sim') {
          this._setSimCameraPreset(preset);
        } else {
          this.viewport.setCameraPreset(preset);
        }
      });
    }

    // Diagnostics drawer toggle
    if (this.diagToggleBtn && this.diagStripEl) {
      this.diagToggleBtn.addEventListener('click', () => {
        const expanded = this.diagStripEl.classList.toggle('is-open');
        this.diagToggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      });
    }
  }

  _wireSimControls() {
    this._syncSliderCssVars(0);

    if (this.torchPlayBtn) {
      this.torchPlayBtn.addEventListener('click', () => {
        if (!this.sim) return;
        this.sim.toggle();
      });
    }

    if (this.torchResetBtn) {
      this.torchResetBtn.addEventListener('click', () => {
        if (!this.sim) return;
        this.sim.pause();
        this.sim.reset();
        if (this.simFollowTorch) {
          this._focusSimOnTorch(this.sim, 'iso');
        }
      });
    }

    if (this.torchFollowBtn) {
      this.torchFollowBtn.addEventListener('click', () => {
        this._setSimFollowTorch(!this.simFollowTorch, true);
      });
    }

    if (this.torchScrubberEl) {
      this.torchScrubberEl.addEventListener('input', () => {
        const raw = Number(this.torchScrubberEl.value) || 0;
        this._syncSliderCssVars(raw);
        if (!this.sim) return;
        this._isScrubbingSim = true;
        try {
          this.sim.pause();
          this.sim.seekToProgress(raw / SLIDER_MAX);
        } finally {
          this._isScrubbingSim = false;
        }
      });
    }

    if (this.torchSpeedSelect) {
      this.torchSpeedSelect.addEventListener('change', () => {
        const mult = Math.max(0.1, parseFloat(this.torchSpeedSelect.value) || 1.0);
        this.simSpeed = mult;
        if (this.sim) {
          this.sim.setSpeed(mult);
        }
      });
    }
  }

  _syncSliderCssVars(val) {
    if (!this.torchScrubberEl) return;
    const clamped = Math.max(0, Math.min(SLIDER_MAX, Number(val) || 0));
    this.torchScrubberEl.style.setProperty('--attr-min', '0');
    this.torchScrubberEl.style.setProperty('--attr-max', String(SLIDER_MAX));
    this.torchScrubberEl.style.setProperty('--control-value', String(clamped));
  }

  _setSimControlsEnabled(enabled) {
    const disabled = !enabled;
    if (this.torchPlayBtn) this.torchPlayBtn.disabled = disabled;
    if (this.torchResetBtn) this.torchResetBtn.disabled = disabled;
    if (this.torchScrubberEl) this.torchScrubberEl.disabled = disabled;
    if (this.torchSpeedSelect) this.torchSpeedSelect.disabled = disabled;
  }

  async _ensureSimWasmReady() {
    const wasm = window.RotaryCamWasm || window.RotaryNesterWasm;
    if (!wasm) {
      throw new Error('RotaryCamWasm loader is not available');
    }
    if (typeof wasm.isReady === 'function' && wasm.isReady()) {
      return true;
    }
    if (typeof wasm.loadFromUrl === 'function') {
      const ok = await wasm.loadFromUrl(SIM_WASM_URL);
      if (ok && typeof wasm.isReady === 'function' && wasm.isReady()) {
        return true;
      }
    }
    throw new Error('Failed to initialize rotary_cam.wasm for 1D Stick simulator');
  }

  _ensureSimulatorMounted() {
    if (this.sim) return this.sim;
    if (!this.simCanvasWrapEl || !this.simCanvasEl) {
      throw new Error('1D Stick simulator canvas container is missing');
    }
    this.simFollowTorch = this.simFollowTorch !== false;
    this.sim = new CncSimulator(this.simCanvasWrapEl, this.simCanvasEl, {
      backgroundColor: SIM_BG_HEX,
      initialSpeed: this.simSpeed,
      followTorch: this.simFollowTorch,
    });
    this.sim.setAutoSkipM0(true);
    this.sim.onStateChange = (state) => {
      this._handleSimStateChange(state);
    };
    this.sim.onTelemetryUpdate = (telemetry) => {
      this._handleSimTelemetry(telemetry);
    };
    if (typeof ResizeObserver !== 'undefined') {
      this._simResizeObserver = new ResizeObserver(() => {
        if (this.viewMode === 'sim' && this.sim) {
          this.sim.handleResize();
        }
      });
      this._simResizeObserver.observe(this.simCanvasWrapEl);
    }
    window.__cncSimulator = this.sim;
    return this.sim;
  }

  async _syncSimProgram(forceReload = false) {
    const loadSeq = ++this._simLoadSeq;
    if (this.viewMode !== 'sim') return;

    const gcode = typeof this.lastGcode === 'string' ? this.lastGcode : '';
    if (!gcode.trim()) {
      this._setViewportLoader(false);
      this._setSimControlsEnabled(false);
      if (this.torchReadoutEl) {
        this.torchReadoutEl.textContent = 'L0 | A=0.0° | 0.0/0.0s';
      }
      return;
    }

    const stockInfo =
      this.lastSummary && this.lastSummary.simStockInfo
        ? this.lastSummary.simStockInfo
        : {};
    const stockKey = JSON.stringify(stockInfo);

    if (
      !forceReload &&
      this.sim &&
      this._simLoadedGcode === gcode &&
      this._simLoadedStockKey === stockKey
    ) {
      this.sim.handleResize();
      return;
    }

    await this._ensureSimWasmReady();
    if (loadSeq !== this._simLoadSeq || this.viewMode !== 'sim') {
      return;
    }

    const sim = this._ensureSimulatorMounted();
    sim.handleResize();
    sim.loadProgram(gcode, stockInfo);
    sim.setAutoSkipM0(true);
    sim.setSpeed(this.simSpeed);
    sim.followTorch = this.simFollowTorch !== false;
    if (sim.followTorch) {
      this._focusSimOnTorch(sim, 'iso');
    }

    this._setViewportLoader(false);
    this._simLoadedGcode = gcode;
    this._simLoadedStockKey = stockKey;
    this._lastSimHighlightLine = 0;

    const hasSegments = Array.isArray(sim.segments) && sim.segments.length > 0;
    this._setSimControlsEnabled(hasSegments);
  }

  _handleSimStateChange(state) {
    const playing = state === 'playing';
    if (this.torchPlayBtn) {
      this.torchPlayBtn.textContent = playing ? '⏸' : '▶';
      this.torchPlayBtn.setAttribute(
        'aria-label',
        playing ? 'Pause torch simulation' : 'Play torch simulation'
      );
      this.torchPlayBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    }
  }

  _handleSimTelemetry(t) {
    if (!t || this.viewMode !== 'sim') return;

    const progress = Number.isFinite(t.progress) ? Math.min(1, Math.max(0, t.progress)) : 0;
    const sliderVal = Math.round(progress * SLIDER_MAX);
    if (this.torchScrubberEl && !this._isScrubbingSim) {
      this.torchScrubberEl.value = String(sliderVal);
      this._syncSliderCssVars(sliderVal);
    }

    const lineNum = Number.isFinite(Number(t.lineNum)) ? Math.max(0, Math.floor(Number(t.lineNum))) : 0;
    const aDeg = Number.isFinite(Number(t.a)) ? Number(t.a) : 0;
    const curSec = Number.isFinite(Number(t.currentTime)) ? Math.max(0, Number(t.currentTime)) : 0;
    const totSec = Number.isFinite(Number(t.totalDuration)) ? Math.max(0, Number(t.totalDuration)) : 0;
    const label = `L${lineNum} | A=${aDeg.toFixed(1)}° | ${curSec.toFixed(1)}/${totSec.toFixed(1)}s`;

    if (this.torchReadoutEl) {
      this.torchReadoutEl.textContent = label;
    }
    if (this.torchScrubberEl) {
      this.torchScrubberEl.setAttribute('aria-valuetext', label);
    }

    if (lineNum > 0 && lineNum !== this._lastSimHighlightLine) {
      this._lastSimHighlightLine = lineNum;
      const shouldScroll = t.playbackState === 'playing';
      this.gcodePane.setActiveLine(lineNum, shouldScroll);
    }
  }

  _seekSimToLine(targetLine) {
    if (!this.sim || !Array.isArray(this.sim.segments) || this.sim.segments.length === 0) return;
    let accum = 0;
    let targetTime = 0;
    let matched = false;
    for (let i = 0; i < this.sim.segments.length; i += 1) {
      const seg = this.sim.segments[i];
      const segStart = Number.isFinite(seg.startTime) ? seg.startTime : accum;
      const segLine = Number(seg.lineNum) || 0;
      if (segLine >= targetLine) {
        targetTime = segStart;
        matched = true;
        break;
      }
      targetTime = segStart;
      accum += Number(seg.realDuration) || 0;
    }
    this.sim.pause();
    this.sim.seekToTime(matched ? targetTime : accum);
  }

  _setViewportLoader(visible, message = '') {
    if (!this.viewportLoaderEl) return;
    if (message && this.viewportLoaderTextEl) {
      this.viewportLoaderTextEl.textContent = message;
    }
    this.viewportLoaderEl.hidden = !visible;
  }

  _setSimFollowTorch(enabled, refocus = false) {
    this.simFollowTorch = Boolean(enabled);
    if (this.torchFollowBtn) {
      this.torchFollowBtn.classList.toggle('active', this.simFollowTorch);
      this.torchFollowBtn.setAttribute('aria-pressed', this.simFollowTorch ? 'true' : 'false');
    }
    if (this.sim) {
      this.sim.followTorch = this.simFollowTorch;
      if (this.simFollowTorch && refocus) {
        this._focusSimOnTorch(this.sim, 'iso');
      }
    }
  }

  _focusSimOnTorch(sim, angle = 'iso') {
    if (!sim || !sim.torchGroup || !sim.camera || !sim.controls) return;
    const tx = Number(sim.torchGroup.position.x) || 0;
    const ty = Number(sim.torchGroup.position.y) || 0;
    const tz = Number(sim.torchGroup.position.z) || 0;
    const info = sim.stockInfo || {};
    const secMm = Math.max(
      Number(info.od) || 0,
      Number(info.odX) || 0,
      Number(info.odY) || 0,
      60
    );
    const dist = Math.max(360, Math.min(640, secMm * 4.2));
    const targetY = Math.max(0, ty * 0.35);

    sim.controls.target.set(tx, targetY, tz);
    if (angle === 'front') {
      sim.camera.position.set(tx, targetY + dist * 0.16, tz + dist * 1.15);
    } else if (angle === 'top') {
      sim.camera.position.set(tx, targetY + dist * 1.2, tz + 16);
    } else {
      sim.camera.position.set(tx + dist * 0.52, targetY + dist * 0.62, tz + dist * 0.92);
    }
    sim.controls.update();
  }

  _setSimCameraPreset(preset) {
    if (!this.sim) return;
    if (preset === 'fit') {
      this._setSimFollowTorch(false, false);
      this.sim.resetCamera('iso');
      return;
    }
    if (this.simFollowTorch !== false) {
      this._focusSimOnTorch(this.sim, preset);
      return;
    }
    if (preset === 'front') {
      this.sim.resetCamera('side');
    } else if (preset === 'top') {
      this.sim.resetCamera('top');
    } else {
      this.sim.resetCamera('iso');
    }
  }

  _resizeActiveViewport() {
    if (this.viewMode === 'sim') {
      if (this.sim) this.sim.handleResize();
    } else if (this.viewport) {
      this.viewport.resize();
    }
  }

  _wireSplittersAndTabs() {
    // Desktop resizable vertical splitters
    const leftSplitter = document.getElementById('splitterLeft');
    const rightSplitter = document.getElementById('splitterRight');

    const attachSplitter = (el, side) => {
      if (!el || !this.workbenchEl) return;
      el.addEventListener('pointerdown', (startEvent) => {
        startEvent.preventDefault();
        el.setPointerCapture(startEvent.pointerId);
        const rect = this.workbenchEl.getBoundingClientRect();

        const onMove = (moveEvent) => {
          const frac = (moveEvent.clientX - rect.left) / Math.max(1, rect.width);
          if (side === 'left') {
            const pct = Math.max(20, Math.min(48, frac * 100));
            this.workbenchEl.style.setProperty('--pane-left', `${pct.toFixed(2)}%`);
          } else {
            const rightPct = Math.max(20, Math.min(46, (1 - frac) * 100));
            this.workbenchEl.style.setProperty('--pane-right', `${rightPct.toFixed(2)}%`);
          }
          this._resizeActiveViewport();
        };

        const onUp = () => {
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
          el.removeEventListener('pointercancel', onUp);
        };

        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
      });
    };

    attachSplitter(leftSplitter, 'left');
    attachSplitter(rightSplitter, 'right');

    // Tablet right-pane switch ([3D View | G-Code])
    for (const btn of document.querySelectorAll('[data-tablet-tab]')) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tabletTab;
        if (!this.workbenchEl) return;
        this.workbenchEl.dataset.tabletTab = tab;
        for (const b of document.querySelectorAll('[data-tablet-tab]')) {
          const active = b.dataset.tabletTab === tab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        if (tab === '3d') {
          requestAnimationFrame(() => this._resizeActiveViewport());
        }
      });
    }

    // Mobile bottom tab bar ([Code] [3D View] [G-Code]) without unmounting canvas
    for (const btn of document.querySelectorAll('[data-mobile-tab]')) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.mobileTab;
        if (!this.workbenchEl) return;
        this.workbenchEl.dataset.mobileTab = tab;
        for (const b of document.querySelectorAll('[data-mobile-tab]')) {
          const active = b.dataset.mobileTab === tab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        if (tab === '3d') {
          requestAnimationFrame(() => this._resizeActiveViewport());
        }
      });
    }
  }

  _wireGlobalErrorHandlers() {
    window.addEventListener('error', (event) => {
      this._recordRuntimeError('runtime', event.message || 'Unhandled script error');
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      const msg = reason && reason.message ? reason.message : String(reason);
      this._recordRuntimeError('promise', msg);
    });
  }

  async boot() {
    this._setStatus('booting', 'Loading Lua 5.4 & WASM...');

    // Decode URL hash `#v1=` if present, otherwise load Example 1
    let initialSource = EXAMPLES[0].source;
    if (window.location.hash && window.location.hash.startsWith('#v1=')) {
      try {
        const encoded = window.location.hash.slice(4);
        const decoded = await inflateRawBase64Url(encoded);
        if (decoded && decoded.trim().length > 0) {
          initialSource = decoded;
        }
      } catch (err) {
        this._recordRuntimeError('url-hash', `Failed to decode #v1= link: ${err.message}`);
      }
    }

    this.editor.setValue(initialSource, true);
    this._syncDialectFromSource(initialSource);

    // Preload 5 flagship plasma .lua posts in parallel
    await Promise.all(FLAGSHIP_DIALECT_IDS.map((id) => this._fetchLuaPost(id)));

    // Ensure the active dialect from source is also loaded if non-flagship
    await this._fetchLuaPost(this.currentDialectId);

    this._spawnWorker();
  }

  async _fetchLuaPost(dialectId) {
    if (!dialectId || this.loadedPosts.has(dialectId)) {
      return this.loadedPosts.get(dialectId) || null;
    }
    if (this.inflightPostFetches.has(dialectId)) {
      return this.inflightPostFetches.get(dialectId);
    }

    const promise = (async () => {
      try {
        const resp = await fetch(`${POSTS_BASE_URL}${dialectId}.lua`);
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} loading ${dialectId}.lua`);
        }
        const text = await resp.text();
        this.loadedPosts.set(dialectId, text);
        if (this.worker && this.workerReady) {
          this.worker.postMessage({ type: 'registerPost', dialectId, luaSource: text });
        }
        return text;
      } catch (err) {
        this._recordRuntimeError('post-fetch', `Could not load ${dialectId}.lua: ${err.message}`);
        return null;
      } finally {
        this.inflightPostFetches.delete(dialectId);
      }
    })();

    this.inflightPostFetches.set(dialectId, promise);
    return promise;
  }

  _spawnWorker() {
    this._clearWatchdog();
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch (err) {
        this._recordRuntimeError(
          'worker',
          `Worker terminate notice: ${err && err.message ? err.message : String(err)}`
        );
      }
    }
    this.workerReady = false;
    this._compileInFlight = false;
    this._compileQueued = false;

    const workerUrl = new URL('./worker/compile-worker.js', import.meta.url);
    this.worker = new Worker(workerUrl, { type: 'module' });

    this.worker.addEventListener('message', (event) => {
      this._handleWorkerMessage(event.data);
    });

    this.worker.addEventListener('error', (event) => {
      this._clearWatchdog();
      this._compileInFlight = false;
      const msg = event.message || 'Compile worker crashed';
      this._recordRuntimeError('worker', msg);
      this._setStatus('error', 'Worker error');
      this._respawnWorkerAfterFailure();
    });

    const preloadPosts = {};
    for (const [id, src] of this.loadedPosts.entries()) {
      preloadPosts[id] = src;
    }

    this.worker.postMessage({
      type: 'init',
      wasmUrl: new URL(WASM_URL, window.location.href).href,
      luaWasmUrl: new URL(LUA_WASM_URL, window.location.href).href,
      preloadPosts,
    });
  }

  _handleWorkerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ready') {
      this.workerReady = true;
      this._compileInFlight = false;
      if (this._respawnedAfterError) {
        this._respawnedAfterError = false;
        this._setViewportLoader(false);
        if (this.consecutiveWorkerCrashes >= MAX_CONSECUTIVE_WORKER_CRASHES) {
          this._setStatus('error', 'Compile failed (worker reset)');
          return;
        }
        // Auto-retry once on a fresh worker before surfacing a hard failure
        this._dispatchCompile();
        return;
      }
      if (msg.engineMissing) {
        this._setStatus('warn', `Lua 5.4 ready (${msg.dialectCount} posts) | WASM pending`);
        this._setViewportLoader(false);
      } else {
        this._setStatus('ok', `Ready (ABI v${msg.abiVersion}, ${msg.dialectCount} posts)`);
        this._setViewportLoader(true, 'Compiling 3D model & G-code...');
      }
      this._dispatchCompile();
      return;
    }

    if (msg.type === 'compileResult') {
      this._compileInFlight = false;
      this._clearWatchdog();
      if (msg.seq === this.latestCompileSeq) {
        this.consecutiveWorkerCrashes = 0;
        this._setViewportLoader(false);
        this._applyCompileResult(msg.payload);
      }
      if (this._compileQueued) {
        this._compileQueued = false;
        this._dispatchCompile();
      }
      return;
    }

    if (msg.type === 'stepExport') {
      if (msg.seq !== this.pendingStepSeq) return;
      if (msg.diagnostics && msg.diagnostics.length > 0) {
        this._recordRuntimeError('step', msg.diagnostics.map((d) => d.message).join('; '));
      }
      if (msg.stepBytes && msg.stepBytes.byteLength > 0) {
        const blob = new Blob([msg.stepBytes], { type: 'application/step' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = msg.filename || 'rotarycam-model.step';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      return;
    }

    if (msg.type === 'fatalError') {
      this._clearWatchdog();
      this._compileInFlight = false;
      this._recordRuntimeError('worker', msg.message || 'Unknown worker fatal error');
      this._setStatus('error', 'Compile failed');
      this._respawnWorkerAfterFailure();
    }
  }

  _respawnWorkerAfterFailure() {
    if (this.consecutiveWorkerCrashes >= MAX_CONSECUTIVE_WORKER_CRASHES) {
      return;
    }
    this.consecutiveWorkerCrashes += 1;
    this.workerRespawns += 1;
    this._respawnedAfterError = true;
    this._spawnWorker();
  }

  _scheduleCompile(delayMs = COMPILE_DEBOUNCE_MS) {
    this.consecutiveWorkerCrashes = 0;
    this._respawnedAfterError = false;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = 0;
      this._dispatchCompile();
    }, delayMs);
  }

  async _dispatchCompile() {
    if (!this.worker || !this.workerReady) return;
    if (this._compileInFlight) {
      // Single-flight coalescing: never flood the synchronous Web Worker queue
      this._compileQueued = true;
      return;
    }
    this._compileInFlight = true;
    this._compileQueued = false;
    const source = this.editor.getValue();
    this._syncDialectFromSource(source);

    if (!this.loadedPosts.has(this.currentDialectId)) {
      try {
        await this._fetchLuaPost(this.currentDialectId);
      } catch (err) {
        this._compileInFlight = false;
        this._recordRuntimeError(
          'post',
          `Post-processor load failed: ${err && err.message ? err.message : String(err)}`
        );
        this._setStatus('error', 'Post load failed');
        return;
      }
      if (!this.worker || !this.workerReady) {
        this._compileInFlight = false;
        return;
      }
    }

    this.seq += 1;
    const reqSeq = this.seq;
    this.latestCompileSeq = reqSeq;

    this._armWatchdog(reqSeq);

    this.worker.postMessage({
      type: 'compile',
      seq: reqSeq,
      source,
      overrides: {
        dialectId: this.currentDialectId,
        process: this.currentProcess,
        previewMember: this.currentMember || undefined,
        viewFolded: true,
      },
    });
  }

  _armWatchdog(reqSeq) {
    this._clearWatchdog();
    this._slowPillTimer = setTimeout(() => {
      if (this.latestCompileSeq === reqSeq && this._compileInFlight) {
        this._setStatus('compiling', 'Compiling...');
      }
    }, SLOW_COMPILE_PILL_MS);
    this.watchdogTimer = setTimeout(() => {
      if (this.latestCompileSeq !== reqSeq) return;
      this._compileInFlight = false;
      this.workerRespawns += 1;
      this._setViewportLoader(false);
      this._recordRuntimeError(
        'watchdog',
        `Compile exceeded ${WATCHDOG_TIMEOUT_MS} ms timeout; worker reset (#${this.workerRespawns}).`
      );
      this._setStatus('warn', 'Watchdog reset...');
      this._respawnWorkerAfterFailure();
    }, WATCHDOG_TIMEOUT_MS);
  }

  _clearWatchdog() {
    if (this._slowPillTimer) {
      clearTimeout(this._slowPillTimer);
      this._slowPillTimer = 0;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = 0;
    }
  }

  _applyCompileResult(payload) {
    if (!payload) return;

    const diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : [];
    this.lastDiagnostics = diagnostics;
    this.editor.setDiagnostics(diagnostics);
    this._renderDiagnosticsList(diagnostics);

    if (payload.timingsMs && this.timingReadoutEl) {
      const t = payload.timingsMs;
      const cacheTag =
        payload.cacheHits && payload.cacheHits.geom
          ? payload.cacheHits.cam
            ? ' (post only)'
            : ' (geom cached)'
          : '';
      this.timingReadoutEl.textContent = `${Number(t.total || 0).toFixed(1)} ms${cacheTag}`;
    }

    if (payload.lkgFallback) {
      const errCount = diagnostics.filter((d) => d.severity === 'error').length;
      this._setStatus(
        'lkg',
        `LKG preview (${errCount} ${errCount === 1 ? 'error' : 'errors'} while typing)`
      );
      // Tier B LKG law: NEVER blank 3D viewport or G-code pane while typing incomplete syntax!
      return;
    }

    const summary = payload.summary || {};
    this.lastSummary = summary;
    if (typeof payload.gcode === 'string') {
      this.lastGcode = payload.gcode;
    }
    if (summary.dialectId) {
      this.currentDialectId = summary.dialectId;
    }
    if (summary.process) {
      this.currentProcess = summary.process;
    }
    if (summary.activeMember) {
      this.currentMember = summary.activeMember;
    }

    this._updateMemberSelector(summary.members || [], summary.activeMember);
    this._syncViewModeUi(summary);

    if (this.exportStepBtn) {
      this.exportStepBtn.disabled = summary.stepReady === false;
      this.exportStepBtn.title =
        summary.stepReady === false
          ? 'Resolve geometry/syntax errors before exporting .STEP'
          : 'Export watertight AP214/AP242 .STEP file';
    }

    if (payload.provenance) {
      this.lastProvenance = payload.provenance;
    }

    const autoFit = this._pendingAutoFit;
    this._pendingAutoFit = false;

    if (payload.buffers && payload.buffers.meshPositions) {
      this.viewport.updateScene({
        buffers: payload.buffers,
        provenance: this.lastProvenance,
        activeMember: summary.activeMember,
        activeMemberFrame: summary.activeMemberFrame || null,
        autoFit,
      });
    }

    this.gcodePane.update({
      gcode: payload.gcode,
      summary,
      diagnostics,
    });

    if (this.viewMode === 'sim') {
      this._syncSimProgram(false).catch((err) => {
        this._recordRuntimeError('sim', err && err.message ? err.message : String(err));
      });
    }

    if (!payload.ok) {
      const hasErr = diagnostics.some((d) => d.severity === 'error');
      this._setStatus(hasErr ? 'error' : 'warn', hasErr ? 'Check diagnostics' : 'Engine notice');
    } else {
      const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
      this._setStatus(
        warnCount > 0 ? 'warn' : 'ok',
        warnCount > 0 ? `Compiled (${warnCount} warn)` : 'Compiled'
      );
    }
  }

  _updateMemberSelector(members, activeMember) {
    if (!this.memberSelect) return;
    const prevList = Array.from(this.memberSelect.options).map((o) => o.value).join(',');
    const nextList = members.map((m) => m.id).join(',');
    if (prevList !== nextList) {
      this.memberSelect.innerHTML = '';
      for (const m of members) {
        const opt = document.createElement('option');
        opt.value = m.id;
        const lenLabel = m.lengthMm > 0 ? ` (${Math.round(m.lengthMm)}mm)` : '';
        opt.textContent = `${m.id}: ${m.profile}${lenLabel}`;
        this.memberSelect.appendChild(opt);
      }
    }
    if (activeMember && this.memberSelect.value !== activeMember) {
      this.memberSelect.value = activeMember;
    }
  }

  _selectDialect(dialectId) {
    const meta = DIALECT_BY_ID[dialectId];
    if (!meta) return;
    const prevProcess = this.currentProcess;
    const hasProcessDirective = /^\s*process\s+\S+/im.test(this.editor.getValue());
    this.currentDialectId = dialectId;
    this.currentProcess = meta.process;
    this.gcodePane.setDialect(dialectId);
    this.editor.upsertDirective('machine', dialectId);
    if (meta.process !== 'plasma' || prevProcess !== meta.process || hasProcessDirective) {
      this.editor.upsertDirective('process', meta.process);
    }
    this._scheduleCompile(0);
  }

  _syncDialectFromSource(source) {
    const m = /^\s*machine\s+([a-z0-9_]+)/im.exec(source || '');
    if (m && DIALECT_BY_ID[m[1]]) {
      this.currentDialectId = m[1];
      this.gcodePane.setDialect(m[1]);
    }
    const p = /^\s*process\s+(plasma)/im.exec(source || '');
    if (p) {
      this.currentProcess = p[1].toLowerCase();
    }
    const pv = /^\s*preview\s+([a-zA-Z0-9_]+)/im.exec(source || '');
    if (pv) {
      this.currentMember = pv[1];
    }
  }

  setViewMode(mode) {
    const nextMode = mode === 'sim' ? 'sim' : '3d';
    if (nextMode === this.viewMode) return;
    this.viewMode = nextMode;

    if (nextMode === '3d') {
      this._setViewportLoader(false);
      if (this.sim) {
        this.sim.pause();
      }
      this._syncViewModeUi(this.lastSummary);
      requestAnimationFrame(() => this.viewport.resize());
      return;
    }

    this._syncViewModeUi(this.lastSummary);
    if (!this.sim) {
      this._setViewportLoader(true, 'Loading CNC simulator...');
    }
    requestAnimationFrame(() => {
      this._syncSimProgram(false).catch((err) => {
        this._setViewportLoader(false);
        this._recordRuntimeError('sim', err && err.message ? err.message : String(err));
      });
    });
  }

  _syncViewModeUi(summary) {
    const isSim = this.viewMode === 'sim';
    const activeMemberFrame = summary ? summary.activeMemberFrame || null : null;
    const isFlat = Boolean(activeMemberFrame && activeMemberFrame.isFlat === true);
    const nestedCount = Number(
      (summary && (summary.nestedCount ?? (summary.simStockInfo && summary.simStockInfo.nestedCount))) || 0
    );

    if (this.viewportCanvasWrapEl) {
      this.viewportCanvasWrapEl.hidden = isSim;
    }
    if (this.simCanvasWrapEl) {
      this.simCanvasWrapEl.hidden = !isSim;
    }
    if (this.viewportLegendEl) {
      this.viewportLegendEl.hidden = !isSim;
    }
    if (this.torchScrubberBarEl) {
      this.torchScrubberBarEl.hidden = !isSim;
    }
    if (this.torchFollowBtn) {
      this.torchFollowBtn.hidden = !isSim;
    }

    if (this.viewportPaneTitleEl) {
      if (!isSim) {
        this.viewportPaneTitleEl.textContent = '3D Model';
      } else if (isFlat) {
        this.viewportPaneTitleEl.textContent =
          nestedCount > 1 ? `Flat Sheet: Auto-Nested (${nestedCount} parts)` : 'Flat Sheet: Cut Simulation';
      } else {
        this.viewportPaneTitleEl.textContent =
          nestedCount > 1 ? `1D Stick: Auto-Nested (${nestedCount} parts)` : '1D Stick: Cut Simulation';
      }
    }

    if (this.viewModeSimBtn) {
      this.viewModeSimBtn.textContent = isFlat ? 'Flat Sheet' : '1D Stick';
    }
    for (const btn of this.viewModeButtons) {
      const active = btn.dataset.viewMode === this.viewMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (this.gcodePaneHintEl) {
      this.gcodePaneHintEl.textContent = isSim
        ? isFlat
          ? 'Click any line to seek Flat Sheet simulator'
          : 'Click any line to seek 1D Stick simulator'
        : 'Click any line to highlight in 3D';
    }
  }

  loadExample(example) {
    this.currentExample = example;
    this.currentDialectId = example.dialect;
    this._pendingAutoFit = true;
    this._simLoadedGcode = null;
    if (this.sim) {
      this.sim.pause();
    }
    this.editor.setValue(example.source, true);
    this._syncDialectFromSource(example.source);
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    this._scheduleCompile(0);
  }

  _requestStepExport() {
    if (!this.worker || !this.workerReady) {
      this._recordRuntimeError('step', 'Compiler worker is not ready for STEP export.');
      return;
    }
    this.seq += 1;
    this.pendingStepSeq = this.seq;
    this.worker.postMessage({
      type: 'exportStep',
      seq: this.pendingStepSeq,
      source: this.editor.getValue(),
    });
  }

  _syncFromEditorLine(lineNo, scrollGcode) {
    if (!this.lastProvenance || lineNo < 1) {
      this.viewport.highlightFeatureTriRange(null);
      this.gcodePane.setHighlightRange(null, false);
      return;
    }

    const features = this.lastProvenance.features || [];
    const hitFeat = features.find(
      (f) => f.dslSpan && lineNo >= f.dslSpan.startLine && lineNo <= f.dslSpan.endLine
    );
    if (hitFeat) {
      this.viewport.highlightFeatureTriRange(hitFeat.triRange);
      this.gcodePane.setHighlightRange(hitFeat.gcodeLineRange || null, scrollGcode);
      return;
    }

    const members = this.lastProvenance.members || [];
    const hitMember = members.find(
      (m) => m.span && lineNo >= m.span.startLine && lineNo <= m.span.endLine
    );
    if (hitMember) {
      this.viewport.highlightFeatureTriRange(hitMember.triRange);
      this.gcodePane.setHighlightRange(null, false);
      return;
    }

    this.viewport.highlightFeatureTriRange(null);
    this.gcodePane.setHighlightRange(null, false);
  }

  _syncFrom3DPick(featureNumId, memberId) {
    if (!this.lastProvenance) return;
    const feat = (this.lastProvenance.features || []).find(
      (f) => f.featureNumId === featureNumId
    );
    if (feat) {
      this.viewport.highlightFeatureTriRange(feat.triRange);
      this.editor.setHighlightSpan(feat.dslSpan, true);
      if (feat.gcodeLineRange) {
        this.gcodePane.setHighlightRange(feat.gcodeLineRange, true);
      }
      return;
    }
    if (memberId) {
      const mem = (this.lastProvenance.members || []).find((m) => m.id === memberId);
      if (mem) {
        this.viewport.highlightFeatureTriRange(mem.triRange);
        this.editor.setHighlightSpan(mem.span, true);
      }
    }
  }

  _syncEditorFromGcodeLine(lineNo, scrollEditor) {
    if (!this.lastProvenance || lineNo < 1) return;
    const feat = (this.lastProvenance.features || []).find(
      (f) => f.gcodeLineRange && lineNo >= f.gcodeLineRange[0] && lineNo <= f.gcodeLineRange[1]
    );
    if (feat) {
      this.editor.setHighlightSpan(feat.dslSpan, scrollEditor);
      this.viewport.highlightFeatureTriRange(feat.triRange);
    }
  }

  _setStatus(state, label) {
    if (!this.statusPillEl) return;
    this.statusPillEl.dataset.state = state;
    this.statusPillEl.textContent = label;
  }

  _recordRuntimeError(source, message) {
    console.error(`[live-editor:${source}]`, message);
    this.lastRuntimeErrors.push({
      code: `UI_${source.toUpperCase()}`,
      severity: 'error',
      stage: source,
      message: String(message),
    });
    if (this.lastRuntimeErrors.length > 20) {
      this.lastRuntimeErrors.shift();
    }
    this._renderDiagnosticsList([...this.lastDiagnostics, ...this.lastRuntimeErrors]);
  }

  _renderDiagnosticsList(items) {
    if (!this.diagListEl || !this.diagCountEl) return;
    const total = items.length;
    this.diagCountEl.textContent = String(total);
    this.diagCountEl.dataset.hasErrors = items.some((i) => i.severity === 'error') ? 'true' : 'false';

    this.diagListEl.innerHTML = '';
    if (total === 0) {
      const empty = document.createElement('div');
      empty.className = 'diag-empty';
      empty.textContent = 'Zero diagnostics. Model, IR checks, and Lua post passed cleanly.';
      this.diagListEl.appendChild(empty);
      return;
    }

    for (const d of items) {
      const row = document.createElement('div');
      row.className = `diag-row diag-${d.severity || 'info'}`;

      const badge = document.createElement('span');
      badge.className = 'diag-code';
      badge.textContent = d.code || d.stage || 'INFO';
      row.appendChild(badge);

      const loc = document.createElement('span');
      loc.className = 'diag-loc';
      loc.textContent = d.span && d.span.startLine ? `L${d.span.startLine}` : d.stage || '';
      row.appendChild(loc);

      const msg = document.createElement('span');
      msg.className = 'diag-msg';
      msg.textContent = d.message;
      row.appendChild(msg);

      if (d.quickFix) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'diag-fix-btn';
        btn.textContent = d.quickFix.label || 'Apply Fix';
        btn.addEventListener('click', () => {
          this.editor.applyQuickFix(d.quickFix);
        });
        row.appendChild(btn);
      }

      if (d.span) {
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          this.editor.setHighlightSpan(d.span, true);
        });
      }

      this.diagListEl.appendChild(row);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new LiveEditorApp();
  window.__rotaryLiveEditor = app;
  app.boot().catch((err) => {
    const message = err && err.message ? err.message : String(err);
    app._setStatus('error', 'Boot Error');
    app._recordRuntimeError('boot', message);
  });
});
