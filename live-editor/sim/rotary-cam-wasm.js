/**
 * rotary-cam-wasm.js -- Hardened WebAssembly loader & ABI bridge for RotaryCAM's
 * unified Rust kernel (rotary_cam.wasm).
 *
 * Exposes all 14 legacy nester/kerf/fiducial/G-code exports plus the 4 packed u64
 * BigInt JSON exports:
 *   - wasm_parametric_2d_catalog_json()
 *   - wasm_parametric_2d_generate_json(ptr, len)
 *   - wasm_frame_resolve_json(ptr, len)
 *   - wasm_stick_font_json(ptr, len)
 *
 * Works in both browsers (fetch / data-wasm-url / __rotaryCamWasmUrl) and Node.js
 * unit tests (loadFromBytes). Aliases window.RotaryNesterWasm = window.RotaryCamWasm.
 */
(function(globalScope) {
  'use strict';

  var DEFAULT_WASM_URL = '/static/vendor/rotary_cam.wasm';
  var SCRATCH_U32_CAPACITY = 256;
  var BYTES_PER_F64 = 8;
  var BYTES_PER_U32 = 4;
  var GCODE_F64_STRIDE = 19;
  var GCODE_U32_STRIDE = 2;

  var configuredUrl = (typeof document !== 'undefined' &&
    document.currentScript &&
    typeof document.currentScript.getAttribute === 'function')
    ? document.currentScript.getAttribute('data-wasm-url')
    : null;

  var cachedModule = null;
  var currentInstance = null;
  var exportsObj = null;
  var wasmMemory = null;
  var scratchOutPtr = 0;
  var scratchOutCap = SCRATCH_U32_CAPACITY;
  var isLoaded = false;
  var instanceGeneration = 0;
  var loadPromise = null;
  var readyCallbacks = [];

  var CUT_TYPES = ['feature', 'startCut', 'endCut', 'scribe'];
  var utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  var utf8Decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

  function getDefaultUrl() {
    if (configuredUrl) return configuredUrl;
    if (globalScope && globalScope.__rotaryCamWasmUrl) return String(globalScope.__rotaryCamWasmUrl);
    return DEFAULT_WASM_URL;
  }

  function isTrapError(err) {
    if (!err) return false;
    if (typeof WebAssembly !== 'undefined' && typeof WebAssembly.RuntimeError === 'function' && err instanceof WebAssembly.RuntimeError) {
      return true;
    }
    return err.name === 'RuntimeError';
  }

  function reportWasmError(context, err, extra) {
    try {
      var errObj = err instanceof Error ? err : new Error(String(err || 'WASM error'));
      var meta = Object.assign({
        action: 'rotary-cam-wasm.' + context,
        kind: 'caught_error'
      }, extra || {});
      if (globalScope && globalScope.RotaryErrors && typeof globalScope.RotaryErrors.capture === 'function') {
        globalScope.RotaryErrors.capture(errObj, meta);
      } else if (typeof console !== 'undefined' && console.error) {
        console.error('[RotaryCamWasm]', context, errObj);
      }
    } catch (reportErr) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[RotaryCamWasm] error reporting failed:', context, reportErr);
      }
    }
  }

  function notifyReady() {
    if (!isLoaded || readyCallbacks.length === 0) return;
    var pending = readyCallbacks.splice(0, readyCallbacks.length);
    for (var i = 0; i < pending.length; i++) {
      try {
        pending[i](api);
      } catch (cbErr) {
        reportWasmError('onReadyCallback', cbErr);
      }
    }
  }

  function discardInstance() {
    currentInstance = null;
    exportsObj = null;
    wasmMemory = null;
    scratchOutPtr = 0;
    isLoaded = false;
  }

  function initInstance(instance) {
    if (!instance || !instance.exports) {
      discardInstance();
      return false;
    }
    var ex = instance.exports;
    if (!ex.memory || typeof ex.wasm_alloc !== 'function' || typeof ex.wasm_dealloc !== 'function') {
      discardInstance();
      return false;
    }
    currentInstance = instance;
    exportsObj = ex;
    wasmMemory = ex.memory;
    scratchOutCap = SCRATCH_U32_CAPACITY;
    scratchOutPtr = ex.wasm_alloc(scratchOutCap * BYTES_PER_U32);
    isLoaded = Boolean(exportsObj && wasmMemory && scratchOutPtr);
    if (isLoaded) {
      instanceGeneration += 1;
      notifyReady();
    }
    return isLoaded;
  }

  function recoverFromTrap(context, err) {
    reportWasmError(context + '.trap', err, { trapRecovery: true });
    discardInstance();
    if (!cachedModule) {
      loadPromise = null;
      return false;
    }
    try {
      var freshInstance = new WebAssembly.Instance(cachedModule, {});
      var ok = initInstance(freshInstance);
      if (ok) {
        loadPromise = Promise.resolve(true);
        return true;
      }
    } catch (syncErr) {
      reportWasmError('recoverFromTrap.sync', syncErr);
    }
    loadPromise = WebAssembly.instantiate(cachedModule, {})
      .then(function(inst) {
        return initInstance(inst);
      })
      .catch(function(asyncErr) {
        reportWasmError('recoverFromTrap.async', asyncErr);
        discardInstance();
        return false;
      });
    return false;
  }

  function loadFromBytes(bytes) {
    if (typeof WebAssembly === 'undefined') {
      return Promise.resolve(false);
    }
    return WebAssembly.compile(bytes)
      .then(function(mod) {
        cachedModule = mod;
        return WebAssembly.instantiate(mod, {});
      })
      .then(function(inst) {
        var ok = initInstance(inst);
        loadPromise = ok ? Promise.resolve(true) : null;
        return ok;
      })
      .catch(function(err) {
        reportWasmError('loadFromBytes', err);
        discardInstance();
        loadPromise = null;
        return false;
      });
  }

  function loadFromUrl(url) {
    if (isLoaded) return Promise.resolve(true);
    if (loadPromise) return loadPromise;
    var targetUrl = url || getDefaultUrl();
    if (typeof WebAssembly === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve(false);
    }
    loadPromise = fetch(targetUrl)
      .then(function(resp) {
        if (!resp.ok) {
          throw new Error('HTTP ' + resp.status + ' loading ' + targetUrl);
        }
        return resp.arrayBuffer();
      })
      .then(function(buf) {
        return loadFromBytes(buf);
      })
      .catch(function(err) {
        reportWasmError('loadFromUrl', err, { url: targetUrl });
        discardInstance();
        loadPromise = null;
        return false;
      });
    return loadPromise;
  }

  function reinstantiate() {
    if (!cachedModule || typeof WebAssembly === 'undefined') {
      return Promise.resolve(false);
    }
    discardInstance();
    return WebAssembly.instantiate(cachedModule, {})
      .then(function(inst) {
        var ok = initInstance(inst);
        loadPromise = ok ? Promise.resolve(true) : null;
        return ok;
      })
      .catch(function(err) {
        reportWasmError('reinstantiate', err);
        discardInstance();
        return false;
      });
  }

  function onReady(callback) {
    if (typeof callback !== 'function') return;
    if (isLoaded) {
      try {
        callback(api);
      } catch (err) {
        reportWasmError('onReady.immediate', err);
      }
      return;
    }
    readyCallbacks.push(callback);
  }

  function makeWasmError(code, message) {
    return {
      ok: false,
      error: {
        code: String(code || 'wasm_error'),
        message: String(message || 'WebAssembly call failed')
      }
    };
  }

  function decodePackedJsonOutput(context, packed) {
    if (typeof packed !== 'bigint' || packed === 0n) {
      var oomMsg = context + ' returned null/empty packed buffer';
      reportWasmError(context + '.oom', new Error(oomMsg));
      return makeWasmError('wasm_oom', oomMsg);
    }
    var outPtr = Number(BigInt.asUintN(32, packed >> 32n));
    var outLen = Number(BigInt.asUintN(32, packed));
    if (!outPtr || !outLen) {
      var zeroMsg = context + ' returned zero-length packed buffer';
      reportWasmError(context + '.empty', new Error(zeroMsg));
      return makeWasmError('wasm_oom', zeroMsg);
    }
    var jsonText = '';
    try {
      // Refresh wasmMemory.buffer AFTER the WASM call in case linear memory grew.
      jsonText = utf8Decoder.decode(new Uint8Array(wasmMemory.buffer, outPtr, outLen));
    } finally {
      if (exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(outPtr, outLen);
      }
    }
    try {
      return JSON.parse(jsonText);
    } catch (parseErr) {
      reportWasmError(context + '.jsonParse', parseErr);
      return makeWasmError('json_parse_error', parseErr && parseErr.message ? parseErr.message : 'Invalid JSON from WASM');
    }
  }

  function callPackedJsonNoArg(fnName) {
    if (!isLoaded || !exportsObj || !wasmMemory || !utf8Decoder || typeof exportsObj[fnName] !== 'function') {
      return makeWasmError('wasm_not_ready', 'WASM export ' + fnName + ' is not ready');
    }
    try {
      var packed = exportsObj[fnName]();
      return decodePackedJsonOutput(fnName, packed);
    } catch (err) {
      if (isTrapError(err)) {
        recoverFromTrap(fnName, err);
        return makeWasmError('wasm_trap', err && err.message ? err.message : 'WebAssembly runtime error');
      }
      reportWasmError(fnName, err);
      return makeWasmError('wasm_call_error', err && err.message ? err.message : String(err));
    }
  }

  function callPackedJsonWithPayload(fnName, payload) {
    if (!isLoaded || !exportsObj || !wasmMemory || !utf8Encoder || !utf8Decoder || typeof exportsObj[fnName] !== 'function') {
      return makeWasmError('wasm_not_ready', 'WASM export ' + fnName + ' is not ready');
    }
    var inputJson;
    try {
      inputJson = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
    } catch (serErr) {
      reportWasmError(fnName + '.serialize', serErr);
      return makeWasmError('json_serialize_error', serErr && serErr.message ? serErr.message : 'Failed to serialize JSON');
    }
    var inBytes = utf8Encoder.encode(inputJson);
    var inPtr = inBytes.length > 0 ? exportsObj.wasm_alloc(inBytes.length) : 0;
    if (inBytes.length > 0 && !inPtr) {
      var allocErr = new Error('wasm_alloc(' + inBytes.length + ') returned null');
      reportWasmError(fnName + '.alloc', allocErr);
      return makeWasmError('wasm_oom', allocErr.message);
    }

    var packed = 0n;
    var trapped = false;
    try {
      if (inBytes.length > 0) {
        new Uint8Array(wasmMemory.buffer, inPtr, inBytes.length).set(inBytes);
      }
      packed = exportsObj[fnName](inPtr, inBytes.length);
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap(fnName, err);
        return makeWasmError('wasm_trap', err && err.message ? err.message : 'WebAssembly runtime error');
      }
      reportWasmError(fnName, err);
      return makeWasmError('wasm_call_error', err && err.message ? err.message : String(err));
    } finally {
      if (!trapped && inPtr && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(inPtr, inBytes.length);
      }
    }

    try {
      return decodePackedJsonOutput(fnName, packed);
    } catch (err2) {
      if (isTrapError(err2)) {
        recoverFromTrap(fnName + '.decode', err2);
        return makeWasmError('wasm_trap', err2 && err2.message ? err2.message : 'WebAssembly runtime error');
      }
      reportWasmError(fnName + '.decode', err2);
      return makeWasmError('wasm_decode_error', err2 && err2.message ? err2.message : String(err2));
    }
  }

  // ---- New Phase 3.2c Packed BigInt JSON API ----

  function getParametric2DCatalog() {
    return callPackedJsonNoArg('wasm_parametric_2d_catalog_json');
  }

  function getParametric2DTemplateInfo(kind) {
    return callPackedJsonWithPayload('wasm_parametric_2d_generate_json', {
      op: 'template_info',
      kind: String(kind || '')
    });
  }

  function generateParametric2DSvg(kind, params, defaultThicknessMm) {
    return callPackedJsonWithPayload('wasm_parametric_2d_generate_json', {
      op: 'generate_svg',
      kind: String(kind || ''),
      params: params || {},
      defaultThicknessMm: Number(defaultThicknessMm) > 0 ? Number(defaultThicknessMm) : 6.35
    });
  }

  function generateParametric2DDxf(kind, params, defaultThicknessMm) {
    return callPackedJsonWithPayload('wasm_parametric_2d_generate_json', {
      op: 'generate_dxf',
      kind: String(kind || ''),
      params: params || {},
      defaultThicknessMm: Number(defaultThicknessMm) > 0 ? Number(defaultThicknessMm) : 6.35
    });
  }

  function generateParametric2DContours(kind, params, opts) {
    var o = opts || {};
    return callPackedJsonWithPayload('wasm_parametric_2d_generate_json', {
      op: 'generate_contours',
      kind: String(kind || ''),
      name: o.name || undefined,
      params: params || {},
      defaultThicknessMm: Number(o.defaultThicknessMm) > 0 ? Number(o.defaultThicknessMm) : 6.35,
      includeSvg: o.includeSvg !== undefined ? Boolean(o.includeSvg) : true,
      includeStock: o.includeStock !== undefined ? Boolean(o.includeStock) : true
    });
  }

  function normalizeResolvedFrame(res) {
    if (!res || !res.ok) return res;
    var tubes = Array.isArray(res.tubes) ? res.tubes : [];
    var allSlots = [];
    var allNotches = [];
    var normTubes = tubes.map(function(tube, idx) {
      var t = tube && typeof tube === 'object' ? Object.assign({}, tube) : {};
      var slots = Array.isArray(t.host_slot_previews) ? t.host_slot_previews : [];
      var notches = Array.isArray(t.v_notch_previews) ? t.v_notch_previews : [];
      t.host_slot_previews = slots;
      t.v_notch_previews = notches;
      t.cut_list_key = typeof t.cut_list_key === 'string' ? t.cut_list_key : '';
      for (var i = 0; i < slots.length; i++) {
        allSlots.push(Object.assign({ tube_index: idx, tube_name: t.name || ('Tube_' + (idx + 1)) }, slots[i]));
      }
      for (var j = 0; j < notches.length; j++) {
        allNotches.push(Object.assign({ tube_index: idx, tube_name: t.name || ('Tube_' + (idx + 1)) }, notches[j]));
      }
      return t;
    });
    return Object.assign({}, res, {
      tubes: normTubes,
      warnings: Array.isArray(res.warnings) ? res.warnings : [],
      joinery_intents: Array.isArray(res.joinery_intents) ? res.joinery_intents : [],
      origami_hints: Array.isArray(res.origami_hints) ? res.origami_hints : [],
      host_slot_previews: Array.isArray(res.host_slot_previews) ? res.host_slot_previews : allSlots,
      v_notch_previews: Array.isArray(res.v_notch_previews) ? res.v_notch_previews : allNotches
    });
  }

  function resolveFrame(frameOrRequest) {
    var res = callPackedJsonWithPayload('wasm_frame_resolve_json', frameOrRequest || {});
    return normalizeResolvedFrame(res);
  }

  var FALLBACK_STRUCTURAL_CATALOG = [
    // AISC Imperial Angle Iron
    { id: 'L2x2x1/4', profile: 'angle_iron', standard: 'aisc_imperial', label: 'L2x2x1/4', leg_a_mm: 50.8, leg_b_mm: 50.8, thickness_mm: 6.35, root_fillet_mm: 6.35, toe_fillet_mm: 3.18 },
    { id: 'L3x3x1/4', profile: 'angle_iron', standard: 'aisc_imperial', label: 'L3x3x1/4', leg_a_mm: 76.2, leg_b_mm: 76.2, thickness_mm: 6.35, root_fillet_mm: 7.94, toe_fillet_mm: 3.18 },
    { id: 'L4x4x3/8', profile: 'angle_iron', standard: 'aisc_imperial', label: 'L4x4x3/8', leg_a_mm: 101.6, leg_b_mm: 101.6, thickness_mm: 9.525, root_fillet_mm: 9.53, toe_fillet_mm: 4.76 },
    { id: 'L4x3x1/4', profile: 'angle_iron', standard: 'aisc_imperial', label: 'L4x3x1/4', leg_a_mm: 101.6, leg_b_mm: 76.2, thickness_mm: 6.35, root_fillet_mm: 9.53, toe_fillet_mm: 3.18 },
    // EN Metric Angle Iron
    { id: 'L50x50x5', profile: 'angle_iron', standard: 'en_metric', label: 'L50x50x5', leg_a_mm: 50.0, leg_b_mm: 50.0, thickness_mm: 5.0, root_fillet_mm: 7.0, toe_fillet_mm: 2.5 },
    { id: 'L75x75x6', profile: 'angle_iron', standard: 'en_metric', label: 'L75x75x6', leg_a_mm: 75.0, leg_b_mm: 75.0, thickness_mm: 6.0, root_fillet_mm: 9.0, toe_fillet_mm: 3.0 },
    { id: 'L100x100x10', profile: 'angle_iron', standard: 'en_metric', label: 'L100x100x10', leg_a_mm: 100.0, leg_b_mm: 100.0, thickness_mm: 10.0, root_fillet_mm: 12.0, toe_fillet_mm: 5.0 },
    // AISC Imperial C-Channel
    { id: 'C3x4.1', profile: 'c_channel', standard: 'aisc_imperial', label: 'C3x4.1', depth_mm: 76.2, flange_width_mm: 35.81, web_thickness_mm: 4.32, flange_thickness_mm: 6.93, root_fillet_mm: 6.86 },
    { id: 'C4x5.4', profile: 'c_channel', standard: 'aisc_imperial', label: 'C4x5.4', depth_mm: 101.6, flange_width_mm: 40.23, web_thickness_mm: 4.67, flange_thickness_mm: 7.52, root_fillet_mm: 7.11 },
    { id: 'C6x8.2', profile: 'c_channel', standard: 'aisc_imperial', label: 'C6x8.2', depth_mm: 152.4, flange_width_mm: 48.77, web_thickness_mm: 5.08, flange_thickness_mm: 8.71, root_fillet_mm: 7.87 },
    { id: 'C8x11.5', profile: 'c_channel', standard: 'aisc_imperial', label: 'C8x11.5', depth_mm: 203.2, flange_width_mm: 57.4, web_thickness_mm: 5.59, flange_thickness_mm: 9.91, root_fillet_mm: 8.64 },
    // EN Metric C-Channel
    { id: 'UPN80', profile: 'c_channel', standard: 'en_metric', label: 'UPN80', depth_mm: 80.0, flange_width_mm: 45.0, web_thickness_mm: 6.0, flange_thickness_mm: 8.0, root_fillet_mm: 8.0 },
    { id: 'UPN120', profile: 'c_channel', standard: 'en_metric', label: 'UPN120', depth_mm: 120.0, flange_width_mm: 55.0, web_thickness_mm: 7.0, flange_thickness_mm: 9.0, root_fillet_mm: 9.0 },
    { id: 'UPN160', profile: 'c_channel', standard: 'en_metric', label: 'UPN160', depth_mm: 160.0, flange_width_mm: 65.0, web_thickness_mm: 7.5, flange_thickness_mm: 10.5, root_fillet_mm: 10.5 },
    // AISC Imperial I-Beam
    { id: 'W4x13', profile: 'i_beam', standard: 'aisc_imperial', label: 'W4x13', depth_mm: 105.66, flange_width_mm: 103.12, web_thickness_mm: 7.11, flange_thickness_mm: 8.76, root_fillet_mm: 6.35 },
    { id: 'W6x15', profile: 'i_beam', standard: 'aisc_imperial', label: 'W6x15', depth_mm: 152.15, flange_width_mm: 152.15, web_thickness_mm: 5.84, flange_thickness_mm: 6.6, root_fillet_mm: 6.35 },
    { id: 'W8x18', profile: 'i_beam', standard: 'aisc_imperial', label: 'W8x18', depth_mm: 206.76, flange_width_mm: 133.35, web_thickness_mm: 5.84, flange_thickness_mm: 8.38, root_fillet_mm: 7.62 },
    { id: 'W10x22', profile: 'i_beam', standard: 'aisc_imperial', label: 'W10x22', depth_mm: 258.32, flange_width_mm: 146.05, web_thickness_mm: 6.1, flange_thickness_mm: 9.14, root_fillet_mm: 7.62 },
    // EN Metric I-Beam
    { id: 'IPE100', profile: 'i_beam', standard: 'en_metric', label: 'IPE100', depth_mm: 100.0, flange_width_mm: 55.0, web_thickness_mm: 4.1, flange_thickness_mm: 5.7, root_fillet_mm: 7.0 },
    { id: 'IPE160', profile: 'i_beam', standard: 'en_metric', label: 'IPE160', depth_mm: 160.0, flange_width_mm: 82.0, web_thickness_mm: 5.0, flange_thickness_mm: 7.4, root_fillet_mm: 9.0 },
    { id: 'IPE200', profile: 'i_beam', standard: 'en_metric', label: 'IPE200', depth_mm: 200.0, flange_width_mm: 100.0, web_thickness_mm: 5.6, flange_thickness_mm: 8.5, root_fillet_mm: 12.0 }
  ];

  function getStructuralCatalog() {
    if (isLoaded && exportsObj && typeof exportsObj.wasm_structural_catalog === 'function') {
      var res = callPackedJsonNoArg('wasm_structural_catalog');
      if (res && res.ok && Array.isArray(res.presets)) {
        return res;
      }
      return res;
    }
    return {
      ok: true,
      presets: FALLBACK_STRUCTURAL_CATALOG.map(function(p) { return Object.assign({}, p); }),
      fallback: true
    };
  }

  function fallbackResolveLraPreview(spec) {
    var s = spec && typeof spec === 'object' ? spec : {};
    var profile = String(s.profile || 'round').toLowerCase();
    var isRect = profile === 'rectangular' || profile === 'square';
    var odMm = Number(s.od_mm) || 44.45;
    var wMm = Number(s.width_mm) || 50.8;
    var hMm = Number(s.height_mm) || 50.8;
    var outerR = isRect ? (Math.max(wMm, hMm) * 0.5) : (odMm * 0.5);
    var dBend = isRect ? Math.max(wMm, hMm) : odMm;
    var leadMm = Math.max(0, Number(s.leading_straight_mm) || 0);
    var trailMm = Math.max(0, Number(s.trailing_straight_mm) || 0);
    var bends = Array.isArray(s.bends) ? s.bends : [];
    var holes = Array.isArray(s.holes) ? s.holes : [];
    var minGrip = Number(s.min_clamp_grip_mm) || 0;

    function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
    function vScale(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
    function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function vCross(a, b) {
      return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    }
    function rodrigues(v, axis, rad) {
      var c = Math.cos(rad);
      var sn = Math.sin(rad);
      var kDotV = vDot(axis, v);
      var kCrossV = vCross(axis, v);
      return [
        v[0] * c + kCrossV[0] * sn + axis[0] * kDotV * (1 - c),
        v[1] * c + kCrossV[1] * sn + axis[1] * kDotV * (1 - c),
        v[2] * c + kCrossV[2] * sn + axis[2] * kDotV * (1 - c)
      ];
    }

    var warnings = [];
    var hasErrors = false;
    var pts = [[0, 0, 0]];
    var segments = [];
    var P = [0, 0, 0];
    var T = [1, 0, 0];
    var N = [0, 0, 1];
    var B = [0, -1, 0];
    var uSec = [0, -1, 0];
    var vSec = [0, 0, 1];
    var station = 0;
    var cumRollDeg = 0;
    var bendZones = [];

    function pushStraight(lenMm, segIdx, bendIdxForWarn) {
      if (minGrip > 0 && lenMm < minGrip && bendIdxForWarn != null) {
        warnings.push({
          code: 'LRA_SHORT_CLAMP_GRIP',
          severity: 'warning',
          bend_index: bendIdxForWarn,
          measured_mm: lenMm,
          limit_mm: minGrip,
          message: 'Straight feed before bend ' + (bendIdxForWarn + 1) + ' is shorter than minimum clamp grip.'
        });
      }
      if (lenMm <= 1e-6) return;
      var endP = vAdd(P, vScale(T, lenMm));
      segments.push({
        kind: 'straight',
        index: segIdx,
        start_station_mm: station,
        end_station_mm: station + lenMm,
        length_mm: lenMm,
        start_pt: P.slice(),
        end_pt: endP.slice(),
        start_tangent: T.slice(),
        end_tangent: T.slice(),
        start_u_sec: uSec.slice(),
        start_v_sec: vSec.slice(),
        end_u_sec: uSec.slice(),
        end_v_sec: vSec.slice()
      });
      P = endP;
      station += lenMm;
      pts.push(P.slice());
    }

    var segCounter = 0;
    if (leadMm > 0) {
      pushStraight(leadMm, segCounter++, bends.length > 0 ? 0 : null);
    }

    for (var i = 0; i < bends.length; i++) {
      var b = bends[i] || {};
      var feed = Math.max(0, Number(b.feed_mm) || 0);
      var rotDeg = Number(b.rotation_deg) || 0;
      var angDeg = Number(b.angle_deg) || 0;
      var clrMm = Number(b.clr_mm) || 0;

      if (feed > 0) {
        pushStraight(feed, segCounter++, i);
      }

      cumRollDeg += rotDeg;
      if (isRect) {
        var mod90 = Math.abs(((cumRollDeg % 90) + 90) % 90);
        var dist90 = Math.min(mod90, 90 - mod90);
        if (dist90 > 0.5) {
          hasErrors = true;
          warnings.push({
            code: 'LRA_RECT_NON_ORTHOGONAL_ROLL',
            severity: 'error',
            bend_index: i,
            measured_mm: dist90,
            limit_mm: 0.5,
            message: 'Rectangular HSS bend ' + (i + 1) + ' requires 90 deg orthogonal roll alignment.'
          });
        }
      }

      var minClr = 0.5 * dBend + 2.0;
      if (!(clrMm > minClr)) {
        hasErrors = true;
        warnings.push({
          code: 'LRA_CLR_TOO_SMALL',
          severity: 'error',
          bend_index: i,
          measured_mm: clrMm,
          limit_mm: minClr,
          message: 'Bend ' + (i + 1) + ' CLR (' + clrMm.toFixed(1) + ' mm) is below physical minimum (' + minClr.toFixed(1) + ' mm).'
        });
      } else if (clrMm < 2.0 * dBend) {
        warnings.push({
          code: 'LRA_TIGHT_CLR_MANDREL_RISK',
          severity: 'warning',
          bend_index: i,
          measured_mm: clrMm,
          limit_mm: 2.0 * dBend,
          message: 'Bend ' + (i + 1) + ' CLR is tighter than 2xD; mandrel support recommended.'
        });
      }

      if (angDeg < 5.0 || angDeg > 180.0) {
        hasErrors = true;
        warnings.push({
          code: 'LRA_BEND_ANGLE_OUT_OF_RANGE',
          severity: 'error',
          bend_index: i,
          measured_mm: angDeg,
          limit_mm: 180.0,
          message: 'Bend ' + (i + 1) + ' angle must be between 5 deg and 180 deg.'
        });
      }

      var rotRad = (rotDeg * Math.PI) / 180;
      var cR = Math.cos(rotRad);
      var sR = Math.sin(rotRad);
      var nPrime = [N[0] * cR + B[0] * sR, N[1] * cR + B[1] * sR, N[2] * cR + B[2] * sR];
      var bPrime = [-N[0] * sR + B[0] * cR, -N[1] * sR + B[1] * cR, -N[2] * sR + B[2] * cR];
      var effClr = Math.max(clrMm, minClr);
      var effAngRad = (Math.max(5.0, Math.min(180.0, angDeg)) * Math.PI) / 180;
      var center = vAdd(P, vScale(nPrime, effClr));
      var omega = bPrime.slice();
      var startP = P.slice();
      var startT = T.slice();
      var startU = uSec.slice();
      var startV = vSec.slice();
      var arcLen = effClr * effAngRad;
      var steps = Math.max(6, Math.ceil(Math.abs(angDeg) / 10));
      for (var st = 1; st <= steps; st++) {
        var alpha = (effAngRad * st) / steps;
        var ca = Math.cos(alpha);
        var sa = Math.sin(alpha);
        var pt = [
          center[0] + effClr * (-nPrime[0] * ca + startT[0] * sa),
          center[1] + effClr * (-nPrime[1] * ca + startT[1] * sa),
          center[2] + effClr * (-nPrime[2] * ca + startT[2] * sa)
        ];
        pts.push(pt);
      }
      var endCa = Math.cos(effAngRad);
      var endSa = Math.sin(effAngRad);
      P = pts[pts.length - 1].slice();
      T = [
        startT[0] * endCa + nPrime[0] * endSa,
        startT[1] * endCa + nPrime[1] * endSa,
        startT[2] * endCa + nPrime[2] * endSa
      ];
      N = [
        nPrime[0] * endCa - startT[0] * endSa,
        nPrime[1] * endCa - startT[1] * endSa,
        nPrime[2] * endCa - startT[2] * endSa
      ];
      B = bPrime.slice();
      uSec = rodrigues(startU, omega, effAngRad);
      vSec = rodrigues(startV, omega, effAngRad);

      bendZones.push({ start: station, end: station + arcLen, bendIndex: i });
      segments.push({
        kind: 'bend',
        index: segCounter++,
        start_station_mm: station,
        end_station_mm: station + arcLen,
        length_mm: arcLen,
        start_pt: startP,
        end_pt: P.slice(),
        start_tangent: startT,
        end_tangent: T.slice(),
        start_u_sec: startU,
        start_v_sec: startV,
        end_u_sec: uSec.slice(),
        end_v_sec: vSec.slice(),
        bend_center: center,
        bend_axis: omega,
        clr_mm: effClr,
        angle_deg: angDeg,
        rotation_deg: rotDeg
      });
      station += arcLen;
    }

    if (trailMm > 0) {
      pushStraight(trailMm, segCounter++, null);
    }

    // Hole in bend zone check
    for (var hi = 0; hi < holes.length; hi++) {
      var h = holes[hi];
      var hs = Number(h && h.station_mm) || 0;
      for (var bz = 0; bz < bendZones.length; bz++) {
        if (hs >= bendZones[bz].start && hs <= bendZones[bz].end) {
          warnings.push({
            code: 'LRA_HOLE_IN_BEND_ZONE',
            severity: 'warning',
            bend_index: bendZones[bz].bendIndex,
            measured_mm: hs,
            limit_mm: bendZones[bz].start,
            message: 'Hole at station ' + hs.toFixed(1) + ' mm falls inside bend ' + (bendZones[bz].bendIndex + 1) + ' deformation zone.'
          });
          break;
        }
      }
    }

    // Bounding box including tube radius
    var minX = Infinity, minY = Infinity, minZ = Infinity;
    var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (var pi = 0; pi < pts.length; pi++) {
      var pt3 = pts[pi];
      if (pt3[0] < minX) minX = pt3[0];
      if (pt3[1] < minY) minY = pt3[1];
      if (pt3[2] < minZ) minZ = pt3[2];
      if (pt3[0] > maxX) maxX = pt3[0];
      if (pt3[1] > maxY) maxY = pt3[1];
      if (pt3[2] > maxZ) maxZ = pt3[2];
    }
    if (!Number.isFinite(minX)) {
      minX = minY = minZ = maxX = maxY = maxZ = 0;
    }

    return {
      ok: true,
      centerline_pts_3d: pts,
      segments: segments,
      total_developed_length_mm: Math.round(station * 1000) / 1000,
      bbox_mm: [minX - outerR, minY - outerR, minZ - outerR, maxX + outerR, maxY + outerR, maxZ + outerR],
      warnings: warnings,
      has_errors: hasErrors,
      fallback: true
    };
  }

  function resolveLraPreview(spec) {
    if (isLoaded && exportsObj && typeof exportsObj.wasm_lra_preview === 'function') {
      return callPackedJsonWithPayload('wasm_lra_preview', spec || {});
    }
    return fallbackResolveLraPreview(spec);
  }

  function stickFont(request) {
    return callPackedJsonWithPayload('wasm_stick_font_json', request || {});
  }

  function previewConeFrustum(request) {
    return callPackedJsonWithPayload('wasm_preview_cone_frustum_json', request || {});
  }

  function renderStickText(text, heightMm, mode, centered) {
    return stickFont({
      op: 'render_text',
      text: String(text == null ? '' : text),
      heightMm: Number(heightMm) || 0,
      mode: mode || 'plasma_mark',
      centered: Boolean(centered)
    });
  }

  function getStickGlyphStrokes(character) {
    return stickFont({
      op: 'glyph_strokes',
      character: String(character == null ? ' ' : character)
    });
  }

  function getStickFontHeights(mode, requestedHeightMm) {
    return stickFont({
      op: 'heights',
      mode: mode || 'plasma_mark',
      requestedHeightMm: Number(requestedHeightMm) || 0
    });
  }

  // ---- Legacy 14 Exports (Nester, Kerf Offset, Fiducials, G-Code Parser) ----

  function syncScene(sheetLength, sheetWidth, partSpacing, entries) {
    if (!isLoaded || !exportsObj || !wasmMemory) return false;
    try {
      exportsObj.wasm_scene_reset(
        Number(sheetLength) || 0,
        Number(sheetWidth) || 0,
        Math.max(0, Number(partSpacing) || 0)
      );
      if (!Array.isArray(entries) || entries.length === 0) return true;

      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry) continue;
        var poly = entry.basePoly || entry.poly;
        if (!Array.isArray(poly) || poly.length < 3) continue;

        var n = poly.length;
        var byteLen = n * 2 * BYTES_PER_F64;
        var ptr = exportsObj.wasm_alloc(byteLen);
        if (!ptr) continue;
        var trapped = false;
        try {
          var f64 = new Float64Array(wasmMemory.buffer, ptr, n * 2);
          for (var j = 0; j < n; j++) {
            f64[j * 2] = Number(poly[j].x) || 0;
            f64[j * 2 + 1] = Number(poly[j].y) || 0;
          }
          exportsObj.wasm_scene_add_part(entry.entryIndex >>> 0, ptr, n);
        } catch (partErr) {
          if (isTrapError(partErr)) {
            trapped = true;
            recoverFromTrap('syncScene.addPart', partErr);
            return false;
          }
          throw partErr;
        } finally {
          if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
            exportsObj.wasm_dealloc(ptr, byteLen);
          }
        }
      }
      return true;
    } catch (err) {
      if (isTrapError(err)) {
        recoverFromTrap('syncScene', err);
      } else {
        reportWasmError('syncScene', err);
      }
      return false;
    }
  }

  function evaluateDrag(candidateEntryIndex, dx, dy) {
    if (!isLoaded || !exportsObj || !wasmMemory || !scratchOutPtr) return null;
    try {
      var packed = exportsObj.wasm_scene_eval_drag(
        candidateEntryIndex >>> 0,
        Number(dx) || 0,
        Number(dy) || 0,
        scratchOutPtr,
        scratchOutCap
      ) >>> 0;
      var isOutOfBounds = (packed & 0x80000000) !== 0;
      var count = packed & 0x7fffffff;
      var collidingIndices = [];
      if (count > 0) {
        var u32 = new Uint32Array(wasmMemory.buffer, scratchOutPtr, count);
        for (var i = 0; i < count; i++) {
          collidingIndices.push(u32[i]);
        }
      }
      return {
        collidingIndices: collidingIndices,
        hasCollision: collidingIndices.length > 0,
        isOutOfBounds: isOutOfBounds
      };
    } catch (err) {
      if (isTrapError(err)) {
        recoverFromTrap('evaluateDrag', err);
      } else {
        reportWasmError('evaluateDrag', err);
      }
      return null;
    }
  }

  function offsetPolygon(points, delta, joinMode) {
    if (!isLoaded || !exportsObj || !wasmMemory || typeof exportsObj.wasm_offset_polygon !== 'function') {
      return null;
    }
    if (!Array.isArray(points) || points.length < 3) return [];
    var n = points.length;
    var inBytes = n * 2 * BYTES_PER_F64;
    var maxOut = Math.max(n * 8, 512);
    var outBytes = maxOut * 2 * BYTES_PER_F64;
    var inPtr = exportsObj.wasm_alloc(inBytes);
    var outPtr = exportsObj.wasm_alloc(outBytes);
    if (!inPtr || !outPtr) {
      if (inPtr) exportsObj.wasm_dealloc(inPtr, inBytes);
      if (outPtr) exportsObj.wasm_dealloc(outPtr, outBytes);
      return null;
    }
    var trapped = false;
    try {
      var f64In = new Float64Array(wasmMemory.buffer, inPtr, n * 2);
      for (var i = 0; i < n; i++) {
        f64In[i * 2] = Number(points[i].x) || 0;
        f64In[i * 2 + 1] = Number(points[i].y) || 0;
      }
      var written = exportsObj.wasm_offset_polygon(inPtr, n, Number(delta) || 0, joinMode >>> 0, outPtr, maxOut);
      var f64Out = new Float64Array(wasmMemory.buffer, outPtr, written * 2);
      var out = [];
      for (var j = 0; j < written; j++) {
        out.push({ x: f64Out[j * 2], y: f64Out[j * 2 + 1] });
      }
      return out;
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('offsetPolygon', err);
      } else {
        reportWasmError('offsetPolygon', err);
      }
      return null;
    } finally {
      if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(inPtr, inBytes);
        exportsObj.wasm_dealloc(outPtr, outBytes);
      }
    }
  }

  function detectArucoTargets(grayUint8Array, width, height) {
    if (!isLoaded || !exportsObj || !wasmMemory || !utf8Decoder || typeof exportsObj.wasm_detect_aruco_targets !== 'function') {
      return null;
    }
    var w = width >>> 0;
    var h = height >>> 0;
    if (!grayUint8Array || w < 32 || h < 32 || grayUint8Array.length < w * h) {
      return [];
    }
    var inBytes = w * h;
    var inPtr = exportsObj.wasm_alloc(inBytes);
    if (!inPtr) {
      reportWasmError('detectArucoTargets.alloc', new Error('wasm_alloc(' + inBytes + ') returned null'));
      return null;
    }
    var trapped = false;
    var packed = 0n;
    try {
      new Uint8Array(wasmMemory.buffer, inPtr, inBytes).set(grayUint8Array.subarray(0, inBytes));
      packed = exportsObj.wasm_detect_aruco_targets(inPtr, w, h);
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('detectArucoTargets', err);
      } else {
        reportWasmError('detectArucoTargets', err);
      }
      return null;
    } finally {
      if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(inPtr, inBytes);
      }
    }
    var decoded = decodePackedJsonOutput('wasm_detect_aruco_targets', packed);
    if (!decoded || decoded.ok !== true || !Array.isArray(decoded.tags)) {
      return [];
    }
    return decoded.tags;
  }

  function detectFiducials(grayUint8Array, width, height) {
    if (!isLoaded || !exportsObj || !wasmMemory || typeof exportsObj.wasm_detect_fiducials !== 'function') {
      return null;
    }
    var w = width >>> 0;
    var h = height >>> 0;
    if (!grayUint8Array || grayUint8Array.length < w * h) return [];
    var inBytes = w * h;
    var outBytes = 8 * BYTES_PER_F64;
    var inPtr = exportsObj.wasm_alloc(inBytes);
    var outPtr = exportsObj.wasm_alloc(outBytes);
    if (!inPtr || !outPtr) {
      if (inPtr) exportsObj.wasm_dealloc(inPtr, inBytes);
      if (outPtr) exportsObj.wasm_dealloc(outPtr, outBytes);
      return null;
    }
    var trapped = false;
    try {
      var u8In = new Uint8Array(wasmMemory.buffer, inPtr, inBytes);
      u8In.set(grayUint8Array.subarray(0, inBytes));
      var count = exportsObj.wasm_detect_fiducials(inPtr, w, h, outPtr);
      var f64Out = new Float64Array(wasmMemory.buffer, outPtr, count * 2);
      var corners = [];
      for (var i = 0; i < count; i++) {
        corners.push({ x: f64Out[i * 2], y: f64Out[i * 2 + 1] });
      }
      return corners;
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('detectFiducials', err);
      } else {
        reportWasmError('detectFiducials', err);
      }
      return null;
    } finally {
      if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(inPtr, inBytes);
        exportsObj.wasm_dealloc(outPtr, outBytes);
      }
    }
  }

  function detectArucoTargets(grayUint8Array, width, height) {
    if (!isLoaded || !exportsObj || !wasmMemory || !utf8Decoder || typeof exportsObj.wasm_detect_aruco_targets !== 'function') {
      return null;
    }
    var w = width >>> 0;
    var h = height >>> 0;
    if (!grayUint8Array || w < 32 || h < 32 || grayUint8Array.length < w * h) {
      return [];
    }
    var inBytes = w * h;
    var inPtr = exportsObj.wasm_alloc(inBytes);
    if (!inPtr) {
      reportWasmError('detectArucoTargets.alloc', new Error('wasm_alloc(' + inBytes + ') returned null'));
      return null;
    }
    var trapped = false;
    var packed = 0n;
    try {
      new Uint8Array(wasmMemory.buffer, inPtr, inBytes).set(grayUint8Array.subarray(0, inBytes));
      packed = exportsObj.wasm_detect_aruco_targets(inPtr, w, h);
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('detectArucoTargets', err);
      } else {
        reportWasmError('detectArucoTargets', err);
      }
      return null;
    } finally {
      if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(inPtr, inBytes);
      }
    }
    var decoded = decodePackedJsonOutput('wasm_detect_aruco_targets', packed);
    if (!decoded || decoded.ok !== true || !Array.isArray(decoded.tags)) {
      return [];
    }
    return decoded.tags;
  }

  function parseGCode(gcodeText, stockRadius, rapidFeed, options) {
    if (!isLoaded || !exportsObj || typeof exportsObj.wasm_gcode_parse !== 'function' || !utf8Encoder || !utf8Decoder) {
      return null;
    }
    var text = gcodeText || '';
    var textBytes = utf8Encoder.encode(text);
    var opts = options || {};
    var dialectStr = opts.dialect ? String(opts.dialect) : '';
    var dialectBytes = dialectStr ? utf8Encoder.encode(dialectStr) : null;
    var profileStr = opts.profile ? String(opts.profile) : '';
    var profileBytes = profileStr ? utf8Encoder.encode(profileStr) : null;

    var textPtr = textBytes.length > 0 ? exportsObj.wasm_alloc(textBytes.length) : 0;
    var dialectPtr = (dialectBytes && dialectBytes.length > 0) ? exportsObj.wasm_alloc(dialectBytes.length) : 0;
    var profilePtr = (profileBytes && profileBytes.length > 0) ? exportsObj.wasm_alloc(profileBytes.length) : 0;
    if ((textBytes.length > 0 && !textPtr) || (dialectBytes && dialectBytes.length > 0 && !dialectPtr) || (profileBytes && profileBytes.length > 0 && !profilePtr)) {
      if (textPtr) exportsObj.wasm_dealloc(textPtr, textBytes.length);
      if (dialectPtr) exportsObj.wasm_dealloc(dialectPtr, dialectBytes.length);
      if (profilePtr) exportsObj.wasm_dealloc(profilePtr, profileBytes.length);
      return null;
    }

    var trapped = false;
    try {
      if (textBytes.length > 0) {
        new Uint8Array(wasmMemory.buffer, textPtr, textBytes.length).set(textBytes);
      }
      if (dialectBytes && dialectBytes.length > 0) {
        new Uint8Array(wasmMemory.buffer, dialectPtr, dialectBytes.length).set(dialectBytes);
      }
      if (profileBytes && profileBytes.length > 0) {
        new Uint8Array(wasmMemory.buffer, profilePtr, profileBytes.length).set(profileBytes);
      }

      var isRoundTri = typeof opts.isRound === 'boolean' ? (opts.isRound ? 1 : 0) : -1;
      var isFlatTri = typeof opts.isFlat === 'boolean' ? (opts.isFlat ? 1 : 0) : -1;
      var mach4TorchPin = Number.isInteger(opts.mach4TorchPin) ? opts.mach4TorchPin : 3;
      var mach4ThcPin = Number.isInteger(opts.mach4THCInhibitPin) ? opts.mach4THCInhibitPin : -1;
      var mach4ThcActiveLowTri = typeof opts.mach4THCInhibitActiveLow === 'boolean'
        ? (opts.mach4THCInhibitActiveLow ? 1 : 0)
        : -1;
      var safeZ = opts.safeZ > 0 ? Number(opts.safeZ) : 25.0;
      var yWrapR = opts.yWrapRadiusMm > 0 ? Number(opts.yWrapRadiusMm) : 0.0;
      var fcOn = opts.torchOnMCode != null ? parseInt(String(opts.torchOnMCode).replace(/^M/i, ''), 10) : 50;
      if (isNaN(fcOn)) fcOn = 50;
      var fcOff = opts.torchOffMCode != null ? parseInt(String(opts.torchOffMCode).replace(/^M/i, ''), 10) : 51;
      if (isNaN(fcOff)) fcOff = 51;
      var odX = opts.odX > 0 ? Number(opts.odX) : 0.0;
      var odY = opts.odY > 0 ? Number(opts.odY) : 0.0;
      var thickness = opts.thickness > 0 ? Number(opts.thickness) : 0.0;
      var webThickness = opts.webThickness > 0 ? Number(opts.webThickness) : 0.0;
      var cornerRadius = opts.cornerRadius > 0 ? Number(opts.cornerRadius) : 0.0;

      var segCount = exportsObj.wasm_gcode_parse(
        textPtr,
        textBytes.length,
        stockRadius > 0 ? stockRadius : 25.0,
        rapidFeed > 0 ? rapidFeed : 3000.0,
        isRoundTri,
        isFlatTri,
        dialectPtr,
        dialectBytes ? dialectBytes.length : 0,
        yWrapR,
        mach4TorchPin,
        mach4ThcPin,
        mach4ThcActiveLowTri,
        safeZ,
        fcOn,
        fcOff,
        profilePtr,
        profileBytes ? profileBytes.length : 0,
        odX,
        odY,
        thickness,
        webThickness,
        cornerRadius
      );

      var sumPtr = exportsObj.wasm_gcode_summary_ptr();
      var sumLen = exportsObj.wasm_gcode_summary_len();
      var summary = JSON.parse(utf8Decoder.decode(new Uint8Array(wasmMemory.buffer, sumPtr, sumLen)));

      var lines = text.split(/\r?\n/);
      var segments = new Array(segCount);
      if (segCount > 0) {
        var f64Ptr = exportsObj.wasm_gcode_f64_ptr();
        var u32Ptr = exportsObj.wasm_gcode_u32_ptr();
        var f64View = new Float64Array(wasmMemory.buffer, f64Ptr, segCount * GCODE_F64_STRIDE);
        var u32View = new Uint32Array(wasmMemory.buffer, u32Ptr, segCount * GCODE_U32_STRIDE);

        for (var i = 0; i < segCount; i++) {
          var fo = i * GCODE_F64_STRIDE;
          var uo = i * GCODE_U32_STRIDE;
          var packed = u32View[uo];
          var lineNum = u32View[uo + 1];
          var isDwell = (packed & (1 << 7)) !== 0;
          var isPointMark = (packed & (1 << 8)) !== 0;
          var hasInvF = (packed & (1 << 10)) !== 0;
          var seg = {
            startX: f64View[fo],
            startY: f64View[fo + 1],
            startZ: f64View[fo + 2],
            startA: f64View[fo + 3],
            endX: f64View[fo + 4],
            endY: f64View[fo + 5],
            endZ: f64View[fo + 6],
            endA: f64View[fo + 7],
            isArc: (packed & 1) !== 0,
            arcCx: f64View[fo + 8],
            arcCy: f64View[fo + 9],
            arcR0: f64View[fo + 10],
            arcR1: f64View[fo + 11],
            arcTheta0: f64View[fo + 12],
            arcSweep: f64View[fo + 13],
            torchOn: (packed & (1 << 1)) !== 0,
            thcLocked: (packed & (1 << 2)) !== 0,
            isCoaxialScribe: (packed & (1 << 3)) !== 0,
            isDryRunCut: (packed & (1 << 4)) !== 0,
            isCut: (packed & (1 << 5)) !== 0,
            isPlunge: (packed & (1 << 6)) !== 0,
            refOffsetZ: f64View[fo + 18],
            feed: f64View[fo + 14],
            feedMode: (packed & (1 << 9)) !== 0 ? 'G93' : 'G94',
            inverseTimeF: hasInvF ? f64View[fo + 15] : null,
            missingInverseF: (packed & (1 << 11)) !== 0,
            dist: f64View[fo + 16],
            realDuration: f64View[fo + 17],
            cutType: CUT_TYPES[(packed >>> 12) & 7] || 'feature',
            lineNum: lineNum,
            rawLine: lineNum > 0 && lineNum <= lines.length ? lines[lineNum - 1] : ''
          };
          if (isDwell) seg.isDwell = true;
          if (isPointMark) seg.isPointMark = true;
          segments[i] = seg;
        }
      }

      var fiveAxisSegments = null;
      if (segCount > 0 && typeof exportsObj.wasm_gcode_five_axis_f64_ptr === 'function' && typeof exportsObj.wasm_gcode_five_axis_f64_len === 'function') {
        var faPtr = exportsObj.wasm_gcode_five_axis_f64_ptr();
        var faLen = exportsObj.wasm_gcode_five_axis_f64_len();
        if (faPtr && faLen === segCount * 6) {
          var faView = new Float64Array(wasmMemory.buffer, faPtr, faLen);
          fiveAxisSegments = new Array(segCount);
          for (var fi = 0; fi < segCount; fi++) {
            var fbo = fi * 6;
            fiveAxisSegments[fi] = {
              uStartX: faView[fbo],
              uStartY: faView[fbo + 1],
              uEndX: faView[fbo + 2],
              uEndY: faView[fbo + 3],
              betaDeg: faView[fbo + 4],
              cDeg: faView[fbo + 5],
              line: segments[fi].lineNum
            };
          }
        }
      }

      exportsObj.wasm_gcode_clear();

      var fiveAxisHeader = summary.fiveAxisHeader || (summary.fiveAxisHeadKind ? {
        headKind: summary.fiveAxisHeadKind,
        pivotLengthMm: Number.isFinite(summary.fiveAxisPivotMm) ? summary.fiveAxisPivotMm : 120.0,
        rtcpEnabled: Boolean(summary.fiveAxisRtcp)
      } : null);

      return {
        segments: segments,
        fiveAxisSegments: fiveAxisSegments,
        fiveAxisHeader: fiveAxisHeader,
        totalDuration: summary.totalDuration,
        totalCutDuration: summary.totalCutDuration,
        totalRapidDuration: summary.totalRapidDuration,
        totalDistance: summary.totalDistance,
        pierceCount: summary.pierceCount,
        lineCount: summary.lineCount,
        flangeClearanceZones: summary.flangeClearanceZones,
        detectedDialect: summary.detectedDialect,
        rotaryMode: summary.rotaryMode,
        rotaryFeedUnit: summary.rotaryFeedUnit,
        isDryRun: summary.isDryRun,
        yWrapRadiusMm: summary.yWrapRadiusMm,
        gcodeUnits: summary.gcodeUnits,
        simMeta: summary.simMeta
      };
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('parseGCode', err);
      } else {
        reportWasmError('parseGCode', err);
      }
      return null;
    } finally {
      if (!trapped && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        if (textPtr) exportsObj.wasm_dealloc(textPtr, textBytes.length);
        if (dialectPtr) exportsObj.wasm_dealloc(dialectPtr, dialectBytes.length);
        if (profilePtr) exportsObj.wasm_dealloc(profilePtr, profileBytes.length);
      }
    }
  }

  function parseFiveAxisGCode(gcodeText) {
    if (!isLoaded || !exportsObj || !wasmMemory || !utf8Encoder || typeof exportsObj.wasm_parse_five_axis_gcode_json !== 'function') {
      return null;
    }
    var raw = String(gcodeText == null ? '' : gcodeText);
    var bytes = utf8Encoder.encode(raw);
    var ptr = bytes.length > 0 ? exportsObj.wasm_alloc(bytes.length) : 0;
    if (bytes.length > 0 && !ptr) {
      reportWasmError('parseFiveAxisGCode.alloc', new Error('wasm_alloc failed'));
      return null;
    }
    var trapped = false;
    var packed = 0n;
    try {
      if (bytes.length > 0) {
        new Uint8Array(wasmMemory.buffer, ptr, bytes.length).set(bytes);
      }
      packed = exportsObj.wasm_parse_five_axis_gcode_json(ptr, bytes.length);
    } catch (err) {
      if (isTrapError(err)) {
        trapped = true;
        recoverFromTrap('parseFiveAxisGCode', err);
      } else {
        reportWasmError('parseFiveAxisGCode', err);
      }
      return null;
    } finally {
      if (!trapped && ptr && exportsObj && typeof exportsObj.wasm_dealloc === 'function') {
        exportsObj.wasm_dealloc(ptr, bytes.length);
      }
    }
    return decodePackedJsonOutput('wasm_parse_five_axis_gcode_json', packed);
  }

  function evaluateTubeWedgeCuts(payload) {
    return callPackedJsonWithPayload('wasm_evaluate_tube_wedge_cuts_json', payload || {});
  }

  var api = {
    isReady: function() { return isLoaded; },
    getInstanceGeneration: function() { return instanceGeneration; },
    onReady: onReady,
    loadFromUrl: loadFromUrl,
    loadFromBytes: loadFromBytes,
    reinstantiate: reinstantiate,
    syncScene: syncScene,
    evaluateDrag: evaluateDrag,
    offsetPolygon: offsetPolygon,
    detectFiducials: detectFiducials,
    detectArucoTargets: detectArucoTargets,
    parseGCode: parseGCode,
    parseFiveAxisGCode: parseFiveAxisGCode,
    evaluateTubeWedgeCuts: evaluateTubeWedgeCuts,
    getParametric2DCatalog: getParametric2DCatalog,
    getParametric2DTemplateInfo: getParametric2DTemplateInfo,
    generateParametric2DSvg: generateParametric2DSvg,
    generateParametric2DDxf: generateParametric2DDxf,
    generateParametric2DContours: generateParametric2DContours,
    resolveFrame: resolveFrame,
    getStructuralCatalog: getStructuralCatalog,
    resolveLraPreview: resolveLraPreview,
    previewConeFrustum: previewConeFrustum,
    stickFont: stickFont,
    renderStickText: renderStickText,
    getStickGlyphStrokes: getStickGlyphStrokes,
    getStickFontHeights: getStickFontHeights,
    _runtime: {
      getExports: function() { return exportsObj; },
      getMemory: function() { return wasmMemory; },
      isReady: function() { return isLoaded; },
      getInstanceGeneration: function() { return instanceGeneration; },
      callPackedJsonWithPayload: callPackedJsonWithPayload,
      recoverFromTrap: recoverFromTrap,
      reportWasmError: reportWasmError,
      isTrapError: isTrapError
    }
  };

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.RotaryCamWasm = api;
    globalScope.RotaryNesterWasm = api;
    // Kick off non-blocking background WASM load in real browser environments
    if (typeof globalScope.window !== 'undefined' && typeof fetch === 'function') {
      loadFromUrl(getDefaultUrl());
    }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
