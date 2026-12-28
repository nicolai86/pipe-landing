/**
 * Dedicated ES-module Web Worker for RotaryCAM Live Editor (RFC v3 Sections 6.3 & 7.1).
 *
 * Hosts:
 *   1. `rotary_live_editor.wasm` (pure-Rust DSL parser, 3D geometry synthesizer, STEP writer,
 *      CAM planner, 4-axis kinematics, IR invariants, and `rotary-post-core`).
 *   2. `LuaHostAdapter` (Wasmoon PUC-Rio Lua 5.4 sandbox executing all 26 unmodified `.lua` posts
 *      synchronously on the Worker call stack).
 *
 * Zero-Detachment Law:
 *   NEVER retains a TypedArray view over `rustExports.memory.buffer` across any WASM call.
 *   Every read/write creates a fresh view, copies synchronously, and drops the view immediately.
 */

import { LuaHostAdapter, HOOK_LOAD_ERROR_MASK } from './lua-host-adapter.js';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

let luaHost = null;
let rustExports = null;
let abiVersion = 0;
let engineUnavailableReason = null;
let lastFfiError = null;
const registeredPosts = new Map();

function readRustBytes(ptr, len) {
  if (!rustExports || !rustExports.memory || len === 0) {
    return new Uint8Array(0);
  }
  const view = new Uint8Array(rustExports.memory.buffer, ptr >>> 0, len >>> 0);
  const copy = new Uint8Array(len >>> 0);
  copy.set(view);
  return copy;
}

function readRustUtf8(ptr, len) {
  return utf8Decoder.decode(readRustBytes(ptr, len));
}

function withRustBytes(bytes, fn) {
  const len = bytes.length;
  const ptr = len > 0 ? rustExports.wasm_alloc(len) >>> 0 : 0;
  if (len > 0 && ptr === 0) {
    throw new Error(`wasm_alloc(${len}) returned null pointer`);
  }
  try {
    if (len > 0) {
      new Uint8Array(rustExports.memory.buffer, ptr, len).set(bytes);
    }
    return fn(ptr, len);
  } finally {
    if (len > 0) {
      rustExports.wasm_dealloc(ptr, len);
    }
  }
}

function withRustUtf8(text, fn) {
  return withRustBytes(utf8Encoder.encode(String(text)), fn);
}

function copyRustFloat32(ptr, count) {
  const n = count >>> 0;
  if (!ptr || n === 0) return new Float32Array(0);
  const out = new Float32Array(n);
  out.set(new Float32Array(rustExports.memory.buffer, ptr >>> 0, n));
  return out;
}

function copyRustUint32(ptr, count) {
  const n = count >>> 0;
  if (!ptr || n === 0) return new Uint32Array(0);
  const out = new Uint32Array(n);
  out.set(new Uint32Array(rustExports.memory.buffer, ptr >>> 0, n));
  return out;
}

function commitHookOutputToRust(payloadObj) {
  const encoded = utf8Encoder.encode(JSON.stringify(payloadObj));
  return withRustBytes(encoded, (ptr, len) => {
    if (typeof rustExports.__rc_commit_hook_output === 'function') {
      return rustExports.__rc_commit_hook_output(ptr, len);
    }
    return 0;
  });
}

function safeCommitHookOutputToRust(payloadObj) {
  try {
    commitHookOutputToRust(payloadObj);
  } catch (commitErr) {
    lastFfiError = {
      code: 'lua_ffi_commit_error',
      message: `Failed to commit Lua hook output: ${commitErr && commitErr.message ? commitErr.message : String(commitErr)}`,
    };
  }
}

function createRustImports() {
  return {
    env: {
      /**
       * Load LF-normalized Lua post source into the Worker's Wasmoon Lua 5.4 VM.
       * Returns hook_mask bitmask (u32, bits 0..18 matching HookId), or 0xFFFFFFFF on load error.
       * Never throws JS exceptions across Rust WASM FFI frames.
       */
      __rc_lua_load_post(idPtr, idLen, srcPtr, srcLen) {
        try {
          if (!luaHost) {
            lastFfiError = {
              code: 'lua_vm_not_initialized',
              message: 'Lua 5.4 Worker host is not initialized',
            };
            return HOOK_LOAD_ERROR_MASK;
          }
          // Zero-Detachment Law: copy strings synchronously before touching Lua VM
          const dialectId = readRustUtf8(idPtr, idLen);
          const luaSource = readRustUtf8(srcPtr, srcLen);
          const res = luaHost.loadPost(dialectId, luaSource);
          if (!res.ok) {
            lastFfiError = res.error || {
              code: 'lua_load_error',
              message: `Failed to load Lua post '${dialectId}'`,
            };
            return HOOK_LOAD_ERROR_MASK;
          }
          lastFfiError = null;
          return res.hookMask >>> 0;
        } catch (err) {
          lastFfiError = {
            code: 'lua_ffi_error',
            message: `Lua load FFI error: ${err && err.message ? err.message : String(err)}`,
          };
          return HOOK_LOAD_ERROR_MASK;
        }
      },

      /**
       * Synchronously invoke Lua hook `hookId` (HookId 0..18) with UTF-8 JSON context.
       * Supports re-entrant `__rc_lua_action_cb` calls that may grow Rust linear memory.
       * Never throws JS exceptions across Rust WASM FFI frames.
       */
      __rc_lua_invoke_hook(hookId, actionSlot, ctxPtr, ctxLen) {
        try {
          if (!luaHost) {
            const error = {
              code: 'lua_vm_not_initialized',
              message: 'Lua 5.4 Worker host is not initialized',
            };
            lastFfiError = error;
            safeCommitHookOutputToRust({ ok: false, error });
            return -1;
          }

          // Zero-Detachment Law: copy and parse context JSON BEFORE calling lua_pcallk
          let ctxObj;
          try {
            const ctxJson = readRustUtf8(ctxPtr, ctxLen);
            ctxObj = JSON.parse(ctxJson);
          } catch (err) {
            const error = {
              code: 'lua_invalid_context',
              message: `Failed to parse hook context JSON: ${err && err.message ? err.message : String(err)}`,
            };
            lastFfiError = error;
            safeCommitHookOutputToRust({ ok: false, error });
            return -1;
          }

          const actionCallback =
            typeof rustExports.__rc_lua_action_cb === 'function'
              ? (actionName, encodedArgs, stateSnapshot) => {
                  const reqJson = JSON.stringify({
                    action: actionName,
                    args: encodedArgs,
                    state: stateSnapshot,
                  });
                  const outLen = withRustUtf8(reqJson, (reqPtr, reqLen) =>
                    rustExports.__rc_lua_action_cb(actionSlot >>> 0, reqPtr, reqLen) >>> 0
                  );
                  if (outLen === 0) return [];
                  const respPtr = rustExports.wasm_scratch_ptr() >>> 0;
                  const respText = readRustUtf8(respPtr, outLen);
                  const parsed = JSON.parse(respText);
                  if (Array.isArray(parsed)) {
                    return parsed;
                  }
                  if (parsed && parsed.ok === false) {
                    throw new Error(parsed.error || `Host action '${actionName}' failed`);
                  }
                  return Array.isArray(parsed && parsed.lines) ? parsed.lines : [];
                }
              : null;

          const res = luaHost.invokeHook(hookId >>> 0, ctxObj, actionCallback);
          if (!res.ok) {
            const error = res.error || { code: 'lua_runtime_error', message: 'Lua hook failed' };
            lastFfiError = error;
            safeCommitHookOutputToRust({ ok: false, error });
            return -1;
          }

          lastFfiError = null;
          safeCommitHookOutputToRust({
            ok: true,
            lines: res.output.lines,
            result: res.output.result,
            state: res.output.state,
          });
          return 0;
        } catch (err) {
          const error = {
            code: 'lua_ffi_error',
            message: `Lua hook FFI error: ${err && err.message ? err.message : String(err)}`,
          };
          lastFfiError = error;
          safeCommitHookOutputToRust({ ok: false, error });
          return -1;
        }
      },
    },
  };
}

async function instantiateRustEngine(wasmUrl) {
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${wasmUrl}`);
  }
  const imports = createRustImports();
  let instantiated;
  if (
    typeof WebAssembly.instantiateStreaming === 'function' &&
    (response.headers.get('content-type') || '').includes('application/wasm')
  ) {
    instantiated = await WebAssembly.instantiateStreaming(response, imports);
  } else {
    const bytes = await response.arrayBuffer();
    instantiated = await WebAssembly.instantiate(bytes, imports);
  }
  rustExports = instantiated.instance.exports;
  abiVersion =
    typeof rustExports.wasm_editor_abi_version === 'function'
      ? rustExports.wasm_editor_abi_version() >>> 0
      : 1;
}

function registerPostIntoRust(dialectId, luaSource) {
  const normalized = String(luaSource).replace(/\r\n/g, '\n');
  registeredPosts.set(dialectId, normalized);
  if (!rustExports || typeof rustExports.wasm_register_lua_post !== 'function') {
    return 0;
  }
  const idBytes = utf8Encoder.encode(dialectId);
  const srcBytes = utf8Encoder.encode(normalized);
  const rc = withRustBytes(idBytes, (idPtr, idLen) =>
    withRustBytes(srcBytes, (srcPtr, srcLen) =>
      rustExports.wasm_register_lua_post(idPtr, idLen, srcPtr, srcLen)
    )
  );
  if (rc !== 0) {
    throw new Error(`wasm_register_lua_post('${dialectId}') failed with status ${rc}`);
  }
  return rc;
}

function extractToolpathBuffers() {
  if (!rustExports || typeof rustExports.wasm_sim_segments_ptr !== 'function') {
    return { buffers: undefined, transferList: [] };
  }
  const simLen = rustExports.wasm_sim_segments_len() >>> 0;
  const simSegments = copyRustFloat32(rustExports.wasm_sim_segments_ptr(), simLen);
  const segCount = Math.floor(simLen / 10);
  const segmentToLine = new Uint32Array(segCount);
  for (let i = 0; i < segCount; i += 1) {
    segmentToLine[i] = Math.max(0, Math.round(simSegments[i * 10 + 9])) >>> 0;
  }
  return {
    buffers: { simSegments, segmentToLine },
    transferList: [simSegments.buffer, segmentToLine.buffer],
  };
}

function extractBinaryBuffers() {
  if (!rustExports || typeof rustExports.wasm_mesh_positions_ptr !== 'function') {
    return { buffers: undefined, transferList: [] };
  }

  const posLen = rustExports.wasm_mesh_positions_len() >>> 0;
  const idxLen = rustExports.wasm_mesh_indices_len() >>> 0;
  const edgeLen = rustExports.wasm_edge_positions_len() >>> 0;
  const simLen = rustExports.wasm_sim_segments_len() >>> 0;

  const meshPositions = copyRustFloat32(rustExports.wasm_mesh_positions_ptr(), posLen);
  const meshNormals = copyRustFloat32(rustExports.wasm_mesh_normals_ptr(), posLen);
  const meshIndices = copyRustUint32(rustExports.wasm_mesh_indices_ptr(), idxLen);
  const triCount = Math.floor(idxLen / 3);
  const triFeatureIds = copyRustUint32(rustExports.wasm_tri_feature_ids_ptr(), triCount);
  const edgePositions = copyRustFloat32(rustExports.wasm_edge_positions_ptr(), edgeLen);
  const simSegments = copyRustFloat32(rustExports.wasm_sim_segments_ptr(), simLen);

  const segCount = Math.floor(simLen / 10);
  const segmentToLine = new Uint32Array(segCount);
  for (let i = 0; i < segCount; i += 1) {
    segmentToLine[i] = Math.max(0, Math.round(simSegments[i * 10 + 9])) >>> 0;
  }

  const buffers = {
    meshPositions,
    meshNormals,
    meshIndices,
    triFeatureIds,
    edgePositions,
    simSegments,
    segmentToLine,
  };

  const transferList = [
    meshPositions.buffer,
    meshNormals.buffer,
    meshIndices.buffer,
    triFeatureIds.buffer,
    edgePositions.buffer,
    simSegments.buffer,
    segmentToLine.buffer,
  ];

  return { buffers, transferList };
}

function buildEngineUnavailablePayload(source, overrides) {
  const dialectMatch = /^\s*machine\s+([a-z0-9_]+)/im.exec(source || '');
  const processMatch = /^\s*process\s+([a-z0-9_]+)/im.exec(source || '');
  const previewMatch = /^\s*preview\s+([a-zA-Z0-9_]+)/im.exec(source || '');
  const dialectId = (overrides && overrides.dialectId) || (dialectMatch ? dialectMatch[1] : 'simcnc');
  const process = (overrides && overrides.process) || (processMatch ? processMatch[1] : 'plasma');
  const activeMember = (overrides && overrides.previewMember) || (previewMatch ? previewMatch[1] : 'part');

  // Verify the requested Lua post loads cleanly in Wasmoon even while Rust WASM is absent
  let luaNote = '';
  if (luaHost && registeredPosts.has(dialectId)) {
    const postRes = luaHost.loadPost(dialectId, registeredPosts.get(dialectId));
    if (postRes.ok) {
      const meta = luaHost.getGlobalJson('post') || {};
      luaNote = ` Wasmoon Lua 5.4 host verified '${meta.name || dialectId}' (hookMask=0x${postRes.hookMask.toString(16)}).`;
    } else if (postRes.error) {
      luaNote = ` Lua post error: ${postRes.error.message}`;
    }
  }

  return {
    ok: false,
    lkgFallback: false,
    timingsMs: { parse: 0, geom: 0, cam: 0, post: 0, total: 0 },
    cacheHits: { geom: false, cam: false },
    summary: {
      activeMember,
      members: [{ id: activeMember, profile: 'Pending WASM', lengthMm: 0, featureCount: 0 }],
      dialectId,
      fileExtension: '.nc',
      process,
      cutCount: 0,
      pierceCount: 0,
      estCycleSec: 0,
      irStatus: 'WARN',
      stepReady: false,
      hasFoldableJoints: false,
    },
    diagnostics: [
      {
        code: 'E0900',
        severity: 'warning',
        stage: 'parse',
        message: `Live compiler WASM engine is not yet present (${engineUnavailableReason}). Build Phase P4 via scripts/build_live_editor_wasm.sh to enable live 3D B-Rep and G-code compilation.${luaNote}`,
      },
    ],
    gcode: '',
  };
}

async function handleInit(msg) {
  try {
    luaHost = await LuaHostAdapter.create(msg.luaWasmUrl);
  } catch (err) {
    self.postMessage({
      type: 'fatalError',
      seq: 0,
      message: `Failed to initialize Wasmoon Lua 5.4 WASM host: ${err && err.message ? err.message : String(err)}`,
    });
    return;
  }

  engineUnavailableReason = null;
  try {
    await instantiateRustEngine(msg.wasmUrl);
  } catch (err) {
    rustExports = null;
    abiVersion = 0;
    engineUnavailableReason = err && err.message ? err.message : String(err);
  }

  const preloadPosts = msg.preloadPosts || {};
  try {
    for (const [dialectId, luaSource] of Object.entries(preloadPosts)) {
      registerPostIntoRust(dialectId, luaSource);
    }
  } catch (err) {
    self.postMessage({
      type: 'fatalError',
      seq: 0,
      message: `Failed to register preloaded Lua posts: ${err && err.message ? err.message : String(err)}`,
    });
    return;
  }

  self.postMessage({
    type: 'ready',
    abiVersion,
    dialectCount: registeredPosts.size,
    engineMissing: !rustExports,
    engineStatusMessage: engineUnavailableReason,
  });
}

function handleRegisterPost(msg) {
  try {
    registerPostIntoRust(msg.dialectId, msg.luaSource);
  } catch (err) {
    self.postMessage({
      type: 'fatalError',
      seq: msg.seq || 0,
      message: `Failed to register Lua post '${msg.dialectId}': ${err && err.message ? err.message : String(err)}`,
    });
  }
}

function handleCompile(msg) {
  const seq = msg.seq >>> 0;
  if (!rustExports) {
    self.postMessage({
      type: 'compileResult',
      seq,
      payload: buildEngineUnavailablePayload(msg.source, msg.overrides),
    });
    return;
  }

  try {
    const reqJson = JSON.stringify({
      source: msg.source || '',
      overrides: msg.overrides || {},
    });
    const t0 = performance.now();
    const outLen = withRustUtf8(reqJson, (ptr, len) => rustExports.wasm_compile_rcam(ptr, len) >>> 0);
    const totalMs = Math.round((performance.now() - t0) * 10) / 10;
    if (outLen === 0) {
      throw new Error('wasm_compile_rcam returned empty envelope');
    }
    const envPtr = rustExports.wasm_scratch_ptr() >>> 0;
    const envelopeText = readRustUtf8(envPtr, outLen);
    const payload = JSON.parse(envelopeText);

    if (!payload.timingsMs || typeof payload.timingsMs !== 'object') {
      payload.timingsMs = { parse: 0, geom: 0, cam: 0, post: 0, total: totalMs };
    } else {
      payload.timingsMs.total = totalMs;
    }

    let transferList = [];
    if (!payload.lkgFallback) {
      const geomCached = Boolean(payload.cacheHits && payload.cacheHits.geom);
      const extracted = geomCached ? extractToolpathBuffers() : extractBinaryBuffers();
      if (extracted.buffers) {
        payload.buffers = extracted.buffers;
        transferList = extracted.transferList;
      }
    }

    self.postMessage({ type: 'compileResult', seq, payload }, transferList);
  } catch (err) {
    const ffiNote = lastFfiError && lastFfiError.message ? ` (${lastFfiError.message})` : '';
    self.postMessage({
      type: 'fatalError',
      seq,
      message: `Compile failed: ${err && err.message ? err.message : String(err)}${ffiNote}`,
    });
  }
}

function handleExportStep(msg) {
  const seq = msg.seq >>> 0;
  if (!rustExports || typeof rustExports.wasm_export_step !== 'function') {
    self.postMessage({
      type: 'stepExport',
      seq,
      filename: 'rotarycam-model.step',
      stepBytes: new ArrayBuffer(0),
      diagnostics: [
        {
          code: 'E0900',
          severity: 'error',
          stage: 'step',
          message: `STEP export requires rotary_live_editor.wasm (${engineUnavailableReason || 'module unavailable'}).`,
        },
      ],
    });
    return;
  }

  try {
    const reqJson = JSON.stringify({
      source: msg.source || '',
      memberId: msg.memberId || null,
    });
    const outLen = withRustUtf8(reqJson, (ptr, len) => rustExports.wasm_export_step(ptr, len) >>> 0);
    const rawPtr = rustExports.wasm_scratch_ptr() >>> 0;
    const bytes = readRustBytes(rawPtr, outLen);

    // Rust returns either raw ISO-10303-21 ASCII bytes or a JSON diagnostic envelope starting with '{'
    if (bytes.length > 0 && bytes[0] === 0x7b /* '{' */) {
      const parsed = JSON.parse(utf8Decoder.decode(bytes));
      const stepStr = typeof parsed.step === 'string' ? parsed.step : '';
      const stepU8 = utf8Encoder.encode(stepStr);
      const stepBuf = stepU8.buffer.slice(stepU8.byteOffset, stepU8.byteOffset + stepU8.byteLength);
      self.postMessage(
        {
          type: 'stepExport',
          seq,
          filename: parsed.filename || (msg.memberId ? `${msg.memberId}.step` : 'rotarycam-assembly.step'),
          stepBytes: stepBuf,
          diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [],
        },
        [stepBuf]
      );
      return;
    }

    const stepBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const filename = msg.memberId ? `${msg.memberId}.step` : 'rotarycam-assembly.step';
    self.postMessage(
      {
        type: 'stepExport',
        seq,
        filename,
        stepBytes: stepBuf,
        diagnostics: [],
      },
      [stepBuf]
    );
  } catch (err) {
    self.postMessage({
      type: 'fatalError',
      seq,
      message: `STEP export failed: ${err && err.message ? err.message : String(err)}`,
    });
  }
}

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'init') {
    handleInit(msg).catch((err) => {
      self.postMessage({
        type: 'fatalError',
        seq: 0,
        message: `Worker init crashed: ${err && err.message ? err.message : String(err)}`,
      });
    });
  } else if (msg.type === 'registerPost') {
    handleRegisterPost(msg);
  } else if (msg.type === 'compile') {
    handleCompile(msg);
  } else if (msg.type === 'exportStep') {
    handleExportStep(msg);
  }
});
