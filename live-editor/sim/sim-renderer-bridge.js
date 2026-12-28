/**
 * sim-renderer-bridge.js — Modular WebGPU / PSDF renderer bridge for CncSimulator (v1.6 #11).
 *
 * Performs safe `navigator.gpu` feature detection, reads user preference toggles
 * (`default_webgpu_psdf_enabled`, `default_webgpu_swept_kerf_overlay`), and falls back
 * automatically to Three.js WebGLRenderer (WebGL 2) with zero silent errors.
 */

export const SIM_RENDERER_PREFS_DEFAULT = {
  psdfEnabled: false,
  sweptKerfOverlay: false
};

export function readWebGPURendererPrefs(env) {
  const src = env || (typeof window !== 'undefined' ? window.__userPreferences : null);
  const prefs = (src && src.preferences && typeof src.preferences === 'object')
    ? src.preferences
    : (src && typeof src === 'object' ? src : {});
  return {
    psdfEnabled: Boolean(prefs.default_webgpu_psdf_enabled ?? prefs.defaultWebgpuPsdfEnabled ?? SIM_RENDERER_PREFS_DEFAULT.psdfEnabled),
    sweptKerfOverlay: Boolean(prefs.default_webgpu_swept_kerf_overlay ?? prefs.defaultWebgpuSweptKerfOverlay ?? SIM_RENDERER_PREFS_DEFAULT.sweptKerfOverlay)
  };
}

function captureError(err, action) {
  if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
    window.RotaryErrors.capture(err, { action, kind: 'caught_error' });
  }
}

function detectNavigatorGPU(nav = (typeof navigator !== 'undefined' ? navigator : null), action = 'simRendererBridge.detectGPU') {
  try {
    return Boolean(nav && nav.gpu && typeof nav.gpu.requestAdapter === 'function');
  } catch (err) {
    captureError(err, action);
    return false;
  }
}

export async function probeWebGPUAdapter(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
  try {
    if (!nav || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      return { supported: false, reason: 'navigator.gpu unavailable', adapter: null };
    }
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      return { supported: false, reason: 'no WebGPU adapter returned', adapter: null };
    }
    return { supported: true, reason: 'ok', adapter };
  } catch (err) {
    captureError(err, 'simRendererBridge.probeWebGPUAdapter');
    return { supported: false, reason: err && err.message ? err.message : 'requestAdapter failed', adapter: null };
  }
}

/**
 * Synchronous renderer factory. Only instantiates THREE.WebGPURenderer when caller supplies
 * an already-initialized instance from `createSimulatorRendererAsync` (or explicit
 * `options.probedAdapter` + `options.webgpuInitialized === true`); otherwise stays cleanly
 * on THREE.WebGLRenderer (WebGL 2).
 */
export function createSimulatorRenderer(THREE, canvas, options = {}) {
  const prefs = options.prefs || readWebGPURendererPrefs(options.env);
  const hasWebGPU = detectNavigatorGPU(options.navigator, 'simRendererBridge.createSimulatorRenderer');
  const hasLiveAdapter = Boolean(options.probedAdapter && options.webgpuInitialized === true);

  let renderer = null;
  let backend = 'webgl2';
  let fallbackReason = null;

  if (options.initializedWebGPURenderer && hasLiveAdapter) {
    renderer = options.initializedWebGPURenderer;
    backend = 'webgpu';
  } else if (prefs.psdfEnabled && hasWebGPU && hasLiveAdapter && typeof THREE.WebGPURenderer === 'function') {
    try {
      renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: options.antialias !== false,
        alpha: Boolean(options.alpha),
        powerPreference: options.powerPreference || 'high-performance'
      });
      backend = 'webgpu';
    } catch (err) {
      fallbackReason = err && err.message ? err.message : 'WebGPU init failed';
      captureError(err, 'simRendererBridge.WebGPURenderer');
      renderer = null;
    }
  } else if (prefs.psdfEnabled) {
    if (!hasWebGPU) {
      fallbackReason = 'navigator.gpu unavailable; using WebGL 2';
    } else if (typeof THREE.WebGPURenderer !== 'function') {
      fallbackReason = 'Three.js WebGPURenderer not bundled; using WebGL 2';
    } else {
      fallbackReason = 'WebGPU adapter probe and async init not yet completed; using WebGL 2';
    }
  }

  if (!renderer) {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: options.antialias !== false,
      alpha: Boolean(options.alpha),
      powerPreference: options.powerPreference || 'high-performance'
    });
    backend = 'webgl2';
  }

  const meta = {
    backend,
    webgpuAvailable: hasWebGPU,
    psdfRequested: Boolean(prefs.psdfEnabled),
    sweptKerfOverlayRequested: Boolean(prefs.sweptKerfOverlay),
    fallbackReason
  };
  if (renderer) {
    renderer.__rotaryRendererMeta = meta;
  }
  return { renderer, meta };
}

/**
 * Async renderer factory that probes a live WebGPU adapter and awaits `renderer.init()`
 * before returning a WebGPU backend; cleanly falls back to WebGL 2 on any error.
 */
export async function createSimulatorRendererAsync(THREE, canvas, options = {}) {
  const prefs = options.prefs || readWebGPURendererPrefs(options.env);
  if (prefs.psdfEnabled && typeof THREE.WebGPURenderer === 'function') {
    const probe = await probeWebGPUAdapter(options.navigator);
    if (probe.supported && probe.adapter) {
      try {
        const candidate = new THREE.WebGPURenderer({
          canvas,
          antialias: options.antialias !== false,
          alpha: Boolean(options.alpha),
          powerPreference: options.powerPreference || 'high-performance'
        });
        if (typeof candidate.init === 'function') {
          await candidate.init();
        } else {
          throw new Error('WebGPURenderer missing async init()');
        }
        return createSimulatorRenderer(THREE, canvas, {
          ...options,
          prefs,
          probedAdapter: probe.adapter,
          webgpuInitialized: true,
          initializedWebGPURenderer: candidate
        });
      } catch (err) {
        captureError(err, 'simRendererBridge.WebGPURenderer.init');
      }
    }
  }
  return createSimulatorRenderer(THREE, canvas, { ...options, prefs });
}
