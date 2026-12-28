/**
 * Synchronous PUC-Rio Lua 5.4 Host Adapter for RotaryCAM Live Editor (RFC v3 Sections 6.1 & 6.3).
 *
 * Wraps locally vendored Wasmoon (Emscripten PUC-Rio Lua 5.4) with hard C-level sandbox parity
 * matching native `mlua` (`rust/crates/rotary-post-core/src/lua_vm/mod.rs`):
 *   - 4 MiB hard memory cap (`setMemoryMax`)
 *   - 2,000,000 instruction cap via `lua_sethook` (`LuaEventMasks.Count = 8`, step 2,000)
 *   - Safe stdlibs only (`base` stripped of `dofile`/`loadfile`/`load`/`loadstring`/`collectgarbage`,
 *     plus `string`, `table`, `math`, `utf8`; never `io`, `os`, `package`, `debug`, `coroutine`)
 *   - Hardened `string.{find,match,gsub,gmatch}` pattern DoS & backtracking budget guards
 *   - Protected string metatable (`__metatable = false`)
 *   - Preloaded `rc.{clamp,round,fmt}` helpers matching native `mlua` 1:1
 *   - 100% synchronous `loadPost` & `invokeHook` execution with re-entrant action callbacks
 */

import {
  LuaFactory,
  LuaEngine,
  LuaLibraries,
  LuaType,
  LuaReturn,
  LuaEventMasks,
} from '../../vendor/wasmoon.mjs';

export const DEFAULT_MAX_MEMORY_BYTES = 4 * 1024 * 1024;
export const DEFAULT_MAX_INSTRUCTIONS = 2_000_000;
export const HOOK_STEP_INSTRUCTIONS = 2_000;

export const MAX_JSON_DEPTH = 64;
export const MAX_CYCLE_DEPTH = 32;

export const MAX_STRING_PATTERN_INPUT_BYTES = 65_536;
export const MAX_STRING_PATTERN_LEN_BYTES = 256;
export const MAX_STRING_PATTERN_QUANTIFIERS = 6;
export const MAX_STRING_PATTERN_CAPTURES = 16;
export const MAX_STRING_PATTERN_WORK_BUDGET = 1_000_000;
export const PATTERN_LIMIT_ERR_PREFIX = 'Lua string pattern exceeded sandbox limit:';

export const HOOK_LOAD_ERROR_MASK = 0xffffffff;

/**
 * Exact 19 api_version = 2 lifecycle hooks matching `HookId` in
 * `rust/crates/rotary-post-core/src/lua_vm/mod.rs` (bit position = index).
 */
export const ALL_HOOK_NAMES = Object.freeze([
  'on_capabilities',
  'on_validate',
  'on_program',
  'on_piece',
  'on_feature',
  'on_pierce',
  'on_torch_off',
  'on_thc',
  'on_scribe',
  'on_tab',
  'on_mode',
  'on_format',
  'on_laser_params',
  'on_height_control',
  'on_fly_cut',
  'on_chuck_handoff',
  'rtcp_on',
  'rtcp_off',
  'head_tilt',
]);

const STRIPPED_GLOBALS = Object.freeze([
  'dofile',
  'loadfile',
  'load',
  'loadstring',
  'collectgarbage',
  'require',
  'io',
  'os',
  'package',
  'debug',
  'coroutine',
]);

const HOST_ACTION_NAMES = Object.freeze([
  'emit_explicit_probe',
  'emit_firecontrol_probe',
  'emit_raw_probe_zero',
  'emit_edge_start_move',
]);

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value) {
  if (typeof value === 'string') {
    return utf8Encoder.encode(value).length;
  }
  if (typeof value === 'number') {
    return String(value).length;
  }
  throw new Error(`bad argument (string expected, got ${typeof value})`);
}

function asPatternBytes(value) {
  if (typeof value === 'string') {
    return utf8Encoder.encode(value);
  }
  if (typeof value === 'number') {
    return utf8Encoder.encode(String(value));
  }
  throw new Error(`bad pattern argument (string expected, got ${typeof value})`);
}

/**
 * Exact JS port of `check_string_pattern_limits` from `rotary-post-core/src/lua_vm/mod.rs`.
 */
export function checkStringPatternLimits(subjectVal, patternVal, plain) {
  const subjectLen = utf8ByteLength(subjectVal);
  const pattern = asPatternBytes(patternVal);

  if (subjectLen > MAX_STRING_PATTERN_INPUT_BYTES) {
    throw new Error(
      `${PATTERN_LIMIT_ERR_PREFIX} input length ${subjectLen} exceeds ${MAX_STRING_PATTERN_INPUT_BYTES} bytes`
    );
  }
  if (plain) {
    if (pattern.length > MAX_STRING_PATTERN_INPUT_BYTES) {
      throw new Error(
        `${PATTERN_LIMIT_ERR_PREFIX} plain search string exceeds ${MAX_STRING_PATTERN_INPUT_BYTES} bytes`
      );
    }
    return;
  }
  if (pattern.length > MAX_STRING_PATTERN_LEN_BYTES) {
    throw new Error(
      `${PATTERN_LIMIT_ERR_PREFIX} pattern length ${pattern.length} exceeds ${MAX_STRING_PATTERN_LEN_BYTES} bytes`
    );
  }

  let quantifiers = 0;
  let captures = 0;
  let inClass = false;
  let i = 0;
  while (i < pattern.length) {
    const b = pattern[i];
    if (b === 0x25 /* '%' */) {
      if (!inClass && i + 1 < pattern.length && pattern[i + 1] === 0x62 /* 'b' */) {
        quantifiers += 1;
      }
      i += 2;
      continue;
    }
    if (inClass) {
      if (b === 0x5d /* ']' */) {
        inClass = false;
      }
      i += 1;
      continue;
    }
    if (b === 0x5b /* '[' */) {
      inClass = true;
      if (i + 1 < pattern.length && pattern[i + 1] === 0x5e /* '^' */) {
        i += 1;
      }
      if (i + 1 < pattern.length && pattern[i + 1] === 0x5d /* ']' */) {
        i += 1;
      }
    } else if (
      b === 0x2a /* '*' */ ||
      b === 0x2b /* '+' */ ||
      b === 0x2d /* '-' */ ||
      b === 0x3f /* '?' */
    ) {
      quantifiers += 1;
    } else if (b === 0x28 /* '(' */) {
      captures += 1;
    }
    i += 1;
  }

  if (quantifiers > MAX_STRING_PATTERN_QUANTIFIERS) {
    throw new Error(
      `${PATTERN_LIMIT_ERR_PREFIX} pattern has ${quantifiers} quantifiers (max ${MAX_STRING_PATTERN_QUANTIFIERS})`
    );
  }
  if (captures > MAX_STRING_PATTERN_CAPTURES) {
    throw new Error(
      `${PATTERN_LIMIT_ERR_PREFIX} pattern has ${captures} captures (max ${MAX_STRING_PATTERN_CAPTURES})`
    );
  }

  if (quantifiers >= 2 && subjectLen > 1) {
    let work = 1;
    for (let q = 0; q < quantifiers; q += 1) {
      work *= subjectLen;
      if (work > MAX_STRING_PATTERN_WORK_BUDGET) {
        throw new Error(
          `${PATTERN_LIMIT_ERR_PREFIX} backtracking bound ${subjectLen}^${quantifiers} exceeds budget ${MAX_STRING_PATTERN_WORK_BUDGET}`
        );
      }
    }
  }
}

/**
 * Exact half-away-from-zero rounding matching Rust `libm::round`.
 */
function roundHalfAwayFromZero(v) {
  if (!Number.isFinite(v)) {
    throw new Error('rc.round received non-finite number');
  }
  const r = v >= 0 ? Math.floor(v + 0.5) : Math.ceil(v - 0.5);
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Exact `rc.fmt(v, dec)` matching `rust/crates/rotary-post-core/src/lua_vm/mod.rs`.
 */
function rcFmt(v, decOpt) {
  const num = Number(v);
  if (!Number.isFinite(num)) {
    throw new Error('rc.fmt received non-finite number');
  }
  let dec = decOpt === undefined || decOpt === null ? 3 : Math.trunc(Number(decOpt));
  if (!Number.isFinite(dec)) dec = 3;
  if (dec < 0) dec = 0;
  if (dec > 12) dec = 12;

  const halfStep = 0.5 * Math.pow(10, -dec);
  let clean = Math.abs(num) < halfStep ? 0.0 : num;
  let formatted = clean.toFixed(dec);
  if (formatted.startsWith('-')) {
    const stripped = formatted.slice(1);
    if (/^0(\.0+)?$/.test(stripped)) {
      return stripped;
    }
  }
  return formatted;
}

function rcClamp(v, lo, hi) {
  let a = Number(lo);
  let b = Number(hi);
  if (a > b) {
    const tmp = a;
    a = b;
    b = tmp;
  }
  const x = Number(v);
  if (x < a) return a;
  if (x > b) return b;
  return x;
}

const SANDBOX_BOOTSTRAP_LUA = `
do
  local check_pat = __rc_internal_check_pattern
  __rc_internal_check_pattern = nil

  local is_hook_tripped = __rc_internal_is_hook_tripped
  __rc_internal_is_hook_tripped = nil

  local orig_find = string.find
  local orig_match = string.match
  local orig_gsub = string.gsub
  local orig_gmatch = string.gmatch
  local orig_pcall = pcall
  local orig_xpcall = xpcall
  local orig_error = error
  local orig_type = type
  local orig_tostring = tostring

  local function is_uncatchable_limit_error(err)
    if err ~= nil then
      local msg = orig_type(err) == "string" and err or orig_tostring(err)
      if orig_type(msg) == "string" then
        if orig_find(msg, "exceeded instruction limit", 1, true)
          or orig_find(msg, "lua_instruction_limit_exceeded", 1, true)
          or orig_find(msg, "lua_memory_limit_exceeded", 1, true)
          or orig_find(msg, "not enough memory", 1, true)
          or orig_find(msg, "memory allocation error", 1, true)
        then
          return true
        end
      end
    end
    if is_hook_tripped and is_hook_tripped() then
      return true
    end
    return false
  end

  local function rethrow_if_limit_error(ok, ...)
    if not ok then
      local err = ...
      if is_uncatchable_limit_error(err) then
        orig_error(err, 0)
      end
    end
    return ok, ...
  end

  pcall = function(fn, ...)
    return rethrow_if_limit_error(orig_pcall(fn, ...))
  end

  xpcall = function(fn, msgh, ...)
    local wrapped_msgh = function(err)
      if is_uncatchable_limit_error(err) then
        return err
      end
      if orig_type(msgh) == "function" then
        return msgh(err)
      end
      return err
    end
    return rethrow_if_limit_error(orig_xpcall(fn, wrapped_msgh, ...))
  end

  string.find = function(s, pattern, init, plain)
    if s == nil then orig_error("bad argument #1 to 'find' (string expected)", 2) end
    if pattern == nil then orig_error("bad argument #2 to 'find' (string expected)", 2) end
    local err = check_pat(s, pattern, plain and true or false)
    if err then orig_error(err, 2) end
    return orig_find(s, pattern, init, plain)
  end

  string.match = function(s, pattern, init)
    if s == nil then orig_error("bad argument #1 to 'match' (string expected)", 2) end
    if pattern == nil then orig_error("bad argument #2 to 'match' (string expected)", 2) end
    local err = check_pat(s, pattern, false)
    if err then orig_error(err, 2) end
    return orig_match(s, pattern, init)
  end

  string.gsub = function(s, pattern, repl, n)
    if s == nil then orig_error("bad argument #1 to 'gsub' (string expected)", 2) end
    if pattern == nil then orig_error("bad argument #2 to 'gsub' (string expected)", 2) end
    local err = check_pat(s, pattern, false)
    if err then orig_error(err, 2) end
    return orig_gsub(s, pattern, repl, n)
  end

  string.gmatch = function(s, pattern, init)
    if s == nil then orig_error("bad argument #1 to 'gmatch' (string expected)", 2) end
    if pattern == nil then orig_error("bad argument #2 to 'gmatch' (string expected)", 2) end
    local err = check_pat(s, pattern, false)
    if err then orig_error(err, 2) end
    return orig_gmatch(s, pattern, init)
  end

  local mt = getmetatable("")
  if mt then
    mt.__index = string
    mt.__metatable = false
  end
end
`;

export class LuaHostAdapter {
  constructor(luaWasm, options = {}) {
    this.luaWasm = luaWasm;
    this.maxMemoryBytes = options.maxMemoryBytes ?? DEFAULT_MAX_MEMORY_BYTES;
    this.maxInstructions = options.maxInstructions ?? DEFAULT_MAX_INSTRUCTIONS;
    this.instructionHookStep = options.instructionHookStep ?? HOOK_STEP_INSTRUCTIONS;

    this.engine = null;
    this.hookFnPtr = 0;
    this.currentDialectId = null;
    this.hookMask = 0;
    this._instructionCount = 0;
    this._hookTripped = false;
    this._lastError = null;
  }

  /**
   * Initializes the Wasmoon PUC-Rio Lua 5.4 WebAssembly module once asynchronously.
   * All subsequent `loadPost` and `invokeHook` calls are 100% synchronous.
   */
  static async create(luaWasmUrl, options = {}) {
    const factory = new LuaFactory(luaWasmUrl);
    const luaWasm = await factory.getLuaModule();
    return new LuaHostAdapter(luaWasm, options);
  }

  get lastError() {
    return this._lastError;
  }

  getMemoryUsed() {
    if (!this.engine) return 0;
    return this.engine.global.getMemoryUsed();
  }

  _disposeEngine() {
    if (this.engine) {
      try {
        const L = this.engine.global.address;
        if (this.hookFnPtr) {
          this.luaWasm.lua_sethook(L, 0, 0, 0);
        }
        this.engine.global.close();
      } catch (err) {
        // Engine may already be in an aborted/OOM state during teardown; log non-fatally.
        console.warn('[lua-host-adapter] dispose engine warning:', err);
      }
      this.engine = null;
    }
    if (this.hookFnPtr) {
      try {
        this.luaWasm.module.removeFunction(this.hookFnPtr);
      } catch (err) {
        console.warn('[lua-host-adapter] removeFunction warning:', err);
      }
      this.hookFnPtr = 0;
    }
  }

  close() {
    this._disposeEngine();
    this.currentDialectId = null;
    this.hookMask = 0;
  }

  _createSandboxedEngine() {
    this._disposeEngine();
    this._resetInstructionBudget();

    const engine = new LuaEngine(this.luaWasm, {
      openStandardLibs: false,
      traceAllocations: true,
      injectObjects: false,
      enableProxy: false,
    });

    const g = engine.global;
    const L = g.address;
    const wasm = this.luaWasm;

    // Load strictly safe stdlibs (matching StdLib::MATH | STRING | TABLE | UTF8 + base)
    g.loadLibrary(LuaLibraries.Base);
    g.loadLibrary(LuaLibraries.String);
    g.loadLibrary(LuaLibraries.Table);
    g.loadLibrary(LuaLibraries.Math);
    g.loadLibrary(LuaLibraries.UTF8);

    // Strip unsafe base globals
    for (const name of STRIPPED_GLOBALS) {
      wasm.lua_pushnil(L);
      wasm.lua_setglobal(L, name);
    }

    // Install `rc` helper table
    g.set('rc', {
      clamp: rcClamp,
      round: roundHalfAwayFromZero,
      fmt: rcFmt,
    });

    // Install hardened string pattern wrappers, uncatchable limit pcall/xpcall, + lock string metatable
    g.set('__rc_internal_check_pattern', (subj, pat, plain) => {
      try {
        checkStringPatternLimits(subj, pat, Boolean(plain));
        return undefined;
      } catch (err) {
        return err && err.message ? err.message : String(err);
      }
    });
    g.set('__rc_internal_is_hook_tripped', () => Boolean(this._hookTripped));
    this._execChunkTextSync(L, SANDBOX_BOOTSTRAP_LUA, '=sandbox_init');

    // Enforce 4 MiB memory limit (matching DEFAULT_MAX_MEMORY_BYTES)
    if (this.maxMemoryBytes > 0) {
      g.setMemoryMax(this.maxMemoryBytes);
    }

    // Install C-level instruction count hook (LuaEventMasks.Count = 8)
    if (this.maxInstructions > 0) {
      const step = Math.max(1, Math.min(this.maxInstructions, this.instructionHookStep));
      const adapter = this;
      this.hookFnPtr = wasm.module.addFunction((luaStatePtr, _arPtr) => {
        adapter._instructionCount += step;
        if (adapter._instructionCount > adapter.maxInstructions) {
          adapter._hookTripped = true;
          wasm.lua_pushstring(luaStatePtr, 'Lua post-processor exceeded instruction limit');
          wasm.lua_error(luaStatePtr);
        }
      }, 'vii');
      wasm.lua_sethook(L, this.hookFnPtr, LuaEventMasks.Count, step);
    }

    this.engine = engine;
    return engine;
  }

  _resetInstructionBudget() {
    this._instructionCount = 0;
    this._hookTripped = false;
  }

  _execChunkTextSync(L, source, chunkName) {
    const wasm = this.luaWasm;
    const mod = wasm.module;
    const bytes = utf8Encoder.encode(source);
    const bufPtr = mod._malloc(bytes.length + 1);
    if (!bufPtr) {
      throw new Error('Failed to allocate WASM buffer for Lua chunk');
    }
    try {
      mod.HEAPU8.set(bytes, bufPtr);
      mod.HEAPU8[bufPtr + bytes.length] = 0;
      const loadStatus = wasm.luaL_loadbufferx(L, bufPtr, bytes.length, chunkName, 't');
      if (loadStatus !== LuaReturn.Ok) {
        const msg = wasm.lua_tolstring(L, -1, 0) || `Lua syntax error (code ${loadStatus})`;
        wasm.lua_pop(L, 1);
        const err = new Error(msg);
        err.luaReturn = loadStatus;
        throw err;
      }
    } finally {
      mod._free(bufPtr);
    }

    const callStatus = wasm.lua_pcallk(L, 0, 0, 0, 0, 0);
    if (callStatus !== LuaReturn.Ok) {
      const msg = this._readLuaErrorTop(L) || `Lua runtime error (code ${callStatus})`;
      wasm.lua_pop(L, 1);
      const err = new Error(msg);
      err.luaReturn = callStatus;
      throw err;
    }
    if (this._hookTripped) {
      throw new Error('Lua post-processor exceeded instruction limit');
    }
  }

  _readLuaErrorTop(L) {
    const wasm = this.luaWasm;
    const t = wasm.lua_type(L, -1);
    if (t === LuaType.String || t === LuaType.Number) {
      return wasm.lua_tolstring(L, -1, 0);
    }
    const str = wasm.luaL_tolstring(L, -1, 0);
    wasm.lua_pop(L, 1);
    return str;
  }

  /**
   * Synchronously loads LF-normalized Lua post source into a fresh sandboxed Lua 5.4 VM.
   * Returns `{ ok, hookMask, error? }`. Matches host import `__rc_lua_load_post`.
   */
  loadPost(dialectId, luaSource) {
    this._lastError = null;
    try {
      const normalized = String(luaSource).replace(/\r\n/g, '\n');
      const engine = this._createSandboxedEngine();
      const L = engine.global.address;
      const wasm = this.luaWasm;

      this._resetInstructionBudget();
      const chunkName = dialectId ? `=${dialectId}.lua` : '=post.lua';
      this._execChunkTextSync(L, normalized, chunkName);

      // Probe all 19 HookId functions into a u32 bitmask
      let mask = 0;
      for (let i = 0; i < ALL_HOOK_NAMES.length; i += 1) {
        const t = wasm.lua_getglobal(L, ALL_HOOK_NAMES[i]);
        wasm.lua_pop(L, 1);
        if (t === LuaType.Function) {
          mask |= 1 << i;
        }
      }

      this.currentDialectId = dialectId || 'custom';
      this.hookMask = mask >>> 0;
      return { ok: true, hookMask: this.hookMask };
    } catch (err) {
      const classified = this._classifyError(err, null);
      this._lastError = classified;
      this.hookMask = 0;
      return { ok: false, hookMask: HOOK_LOAD_ERROR_MASK, error: classified };
    }
  }

  hasHook(hookIdOrName) {
    const idx =
      typeof hookIdOrName === 'number'
        ? hookIdOrName
        : ALL_HOOK_NAMES.indexOf(hookIdOrName);
    if (idx < 0 || idx >= ALL_HOOK_NAMES.length) return false;
    return ((this.hookMask >>> idx) & 1) !== 0;
  }

  /**
   * Reads a global Lua table (e.g. `post`) as plain JSON synchronously.
   */
  getGlobalJson(globalName) {
    if (!this.engine) return null;
    const L = this.engine.global.address;
    const wasm = this.luaWasm;
    const baseTop = wasm.lua_gettop(L);
    try {
      wasm.lua_getglobal(L, globalName);
      return this._luaToJson(L, -1, 0);
    } finally {
      wasm.lua_settop(L, baseTop);
    }
  }

  /**
   * Synchronously invokes a Lua hook (`hookId` 0..18 or hook name) with a plain JS context object
   * and optional re-entrant `actionCallback(actionName, encodedArgs, stateSnapshot) -> string[]`.
   *
   * Returns `{ ok: true, output: { lines, result, state } }` or `{ ok: false, error }`.
   */
  invokeHook(hookIdOrName, contextObj, actionCallback = null) {
    this._lastError = null;
    const fnName =
      typeof hookIdOrName === 'number' ? ALL_HOOK_NAMES[hookIdOrName] : hookIdOrName;
    if (!fnName) {
      const error = { code: 'lua_hook_not_found', message: `Invalid Lua hook id: ${hookIdOrName}` };
      this._lastError = error;
      return { ok: false, error };
    }
    if (!this.engine) {
      const error = { code: 'lua_vm_not_initialized', message: 'Lua VM is not loaded with a post-processor' };
      this._lastError = error;
      return { ok: false, error };
    }
    if (!contextObj || typeof contextObj !== 'object' || Array.isArray(contextObj)) {
      const error = { code: 'lua_invalid_context', message: 'Context JSON must decode to a JSON object' };
      this._lastError = error;
      return { ok: false, error };
    }

    const g = this.engine.global;
    const L = g.address;
    const wasm = this.luaWasm;
    const baseTop = wasm.lua_gettop(L);

    try {
      this._resetInstructionBudget();

      const fnType = wasm.lua_getglobal(L, fnName);
      if (fnType !== LuaType.Function) {
        wasm.lua_settop(L, baseTop);
        const error = { code: 'lua_hook_not_found', message: `Lua hook function '${fnName}' not found` };
        this._lastError = error;
        return { ok: false, error };
      }

      const lines = [];
      let state = Object.create(null);

      // Push plain Lua table for `ctx`
      this._pushJsonToLua(L, contextObj, 0);
      const ctxIdx = wasm.lua_absindex(L, -1);

      // Attach ctx.emit / ctx:emit
      this._setTableMethod(L, ctxIdx, 'emit', (...args) => {
        const arg = selectMethodArg(args, 0);
        if (arg === undefined || arg === null) return;
        if (typeof arg === 'string') {
          lines.push(arg);
          return;
        }
        if (typeof arg === 'number' || typeof arg === 'bigint') {
          lines.push(String(arg));
          return;
        }
        throw new Error(`bad argument to 'emit' (string expected, got ${typeof arg})`);
      });

      // Attach ctx.emit_lines / ctx:emit_lines
      this._setTableMethod(L, ctxIdx, 'emit_lines', (...args) => {
        const arg = selectMethodArgTable(args);
        if (arg === undefined || arg === null) return;
        if (Array.isArray(arg)) {
          for (let i = 0; i < arg.length; i += 1) {
            const item = arg[i];
            if (item === undefined || item === null) continue;
            if (typeof item === 'string') {
              lines.push(item);
            } else if (typeof item === 'number' || typeof item === 'bigint') {
              lines.push(String(item));
            } else {
              throw new Error(`bad element #${i + 1} in 'emit_lines' (string expected, got ${typeof item})`);
            }
          }
          return;
        }
        if (typeof arg === 'object') {
          // Sparse or 1-based table decoded as object
          for (let idx = 1; ; idx += 1) {
            if (!(idx in arg)) break;
            const item = arg[idx];
            if (item === undefined || item === null) continue;
            lines.push(String(item));
          }
          return;
        }
        throw new Error(`bad argument to 'emit_lines' (table expected, got ${typeof arg})`);
      });

      // Attach ctx.set_state / ctx:set_state
      this._setTableMethod(L, ctxIdx, 'set_state', (...args) => {
        const isColon = args.length >= 3 && isCtxSelfArg(args[0]);
        const key = isColon ? args[1] : args[0];
        const val = isColon ? args[2] : args[1];
        if (typeof key !== 'string') {
          throw new Error(`bad key to 'set_state' (string expected, got ${typeof key})`);
        }
        const normalizedVal = normalizeJsToJson(val, 0);
        state[key] = normalizedVal;
        if (key === 'invalidate_modal' && normalizedVal !== null && normalizedVal !== false) {
          state.emitted_z = null;
        }
      });

      // Attach 4 re-entrant host action callbacks
      for (const actionName of HOST_ACTION_NAMES) {
        this._setTableMethod(L, ctxIdx, actionName, (...args) => {
          if (typeof actionCallback !== 'function') {
            throw new Error(`Helper action '${actionName}' is not available in this context`);
          }
          const startIdx = isCtxSelfArg(args[0]) ? 1 : 0;
          const encodedArgs = [];
          for (let i = startIdx; i < args.length; i += 1) {
            encodedArgs.push(normalizeJsToJson(args[i], 0));
          }
          const stateSnapshot = { ...state };
          const emitted = actionCallback(actionName, encodedArgs, stateSnapshot);
          // Pending state synced inside action handler before computing probe/move lines
          state = Object.create(null);
          if (Array.isArray(emitted)) {
            for (const line of emitted) {
              if (line !== undefined && line !== null) {
                lines.push(String(line));
              }
            }
          }
        });
      }

      // Synchronous lua_pcallk(L, nargs=1, nresults=1, errfunc=0, ctx=0, k=0)
      const status = wasm.lua_pcallk(L, 1, 1, 0, 0, 0);
      if (status !== LuaReturn.Ok || this._hookTripped) {
        const msg =
          status !== LuaReturn.Ok
            ? this._readLuaErrorTop(L) || `Lua hook '${fnName}' failed (code ${status})`
            : 'Lua post-processor exceeded instruction limit';
        wasm.lua_settop(L, baseTop);
        const err = new Error(msg);
        err.luaReturn = status;
        const classified = this._classifyError(err, fnName);
        this._lastError = classified;
        return { ok: false, error: classified };
      }

      const result = this._luaToJson(L, -1, 0);
      wasm.lua_settop(L, baseTop);

      return {
        ok: true,
        output: {
          lines,
          result,
          state: { ...state },
        },
      };
    } catch (err) {
      wasm.lua_settop(L, baseTop);
      const classified = this._classifyError(err, fnName);
      this._lastError = classified;
      return { ok: false, error: classified };
    }
  }

  _setTableMethod(L, tableIdx, name, fn) {
    this.engine.global.pushValue(fn);
    this.luaWasm.lua_setfield(L, tableIdx, name);
  }

  _pushJsonToLua(L, value, depth) {
    if (depth > MAX_JSON_DEPTH) {
      throw new Error('JSON nesting depth exceeded sandbox limit');
    }
    const wasm = this.luaWasm;
    if (value === null || value === undefined) {
      wasm.lua_pushnil(L);
      return;
    }
    const t = typeof value;
    if (t === 'boolean') {
      wasm.lua_pushboolean(L, value ? 1 : 0);
      return;
    }
    if (t === 'number') {
      if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
        wasm.lua_pushinteger(L, BigInt(value));
      } else {
        wasm.lua_pushnumber(L, value);
      }
      return;
    }
    if (t === 'bigint') {
      wasm.lua_pushinteger(L, value);
      return;
    }
    if (t === 'string') {
      const bytes = utf8Encoder.encode(value);
      const mod = wasm.module;
      const ptr = mod._malloc(bytes.length + 1);
      if (!ptr) {
        throw new Error('Out of WASM memory while pushing string to Lua');
      }
      try {
        mod.HEAPU8.set(bytes, ptr);
        mod.HEAPU8[ptr + bytes.length] = 0;
        wasm.lua_pushlstring(L, ptr, bytes.length);
      } finally {
        mod._free(ptr);
      }
      return;
    }
    if (Array.isArray(value)) {
      wasm.lua_createtable(L, value.length, 0);
      const tblIdx = wasm.lua_absindex(L, -1);
      for (let i = 0; i < value.length; i += 1) {
        this._pushJsonToLua(L, value[i], depth + 1);
        wasm.lua_rawseti(L, tblIdx, BigInt(i + 1));
      }
      return;
    }
    if (t === 'object') {
      const keys = Object.keys(value);
      wasm.lua_createtable(L, 0, keys.length);
      const tblIdx = wasm.lua_absindex(L, -1);
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        const v = value[k];
        if (v === undefined) continue;
        this._pushJsonToLua(L, v, depth + 1);
        wasm.lua_setfield(L, tblIdx, k);
      }
      return;
    }
    wasm.lua_pushnil(L);
  }

  _luaToJson(L, idx, depth) {
    if (depth > MAX_CYCLE_DEPTH) {
      throw new Error('Lua table nesting depth exceeded sandbox limit');
    }
    const wasm = this.luaWasm;
    const absIdx = wasm.lua_absindex(L, idx);
    const t = wasm.lua_type(L, absIdx);

    if (t === LuaType.Nil || t === LuaType.None) {
      return null;
    }
    if (t === LuaType.Boolean) {
      return wasm.lua_toboolean(L, absIdx) !== 0;
    }
    if (t === LuaType.Number) {
      if (wasm.lua_isinteger(L, absIdx)) {
        const bi = wasm.lua_tointegerx(L, absIdx, 0);
        const num = Number(bi);
        return Number.isSafeInteger(num) ? num : bi.toString();
      }
      const n = wasm.lua_tonumberx(L, absIdx, 0);
      return Number.isFinite(n) ? n : null;
    }
    if (t === LuaType.String) {
      return wasm.lua_tolstring(L, absIdx, 0);
    }
    if (t === LuaType.Table) {
      const entries = [];
      let allPosIntKeys = true;
      let maxIntKey = 0;
      let count = 0;

      wasm.lua_pushnil(L);
      while (wasm.lua_next(L, absIdx) !== 0) {
        const keyType = wasm.lua_type(L, -2);
        let key;
        let isPosInt = false;
        if (keyType === LuaType.Number && wasm.lua_isinteger(L, -2)) {
          const kNum = Number(wasm.lua_tointegerx(L, -2, 0));
          key = kNum;
          if (Number.isInteger(kNum) && kNum >= 1) {
            isPosInt = true;
            if (kNum > maxIntKey) maxIntKey = kNum;
          }
        } else if (keyType === LuaType.String) {
          key = wasm.lua_tolstring(L, -2, 0);
        } else if (keyType === LuaType.Number) {
          key = String(wasm.lua_tonumberx(L, -2, 0));
        } else {
          key = null;
        }

        if (!isPosInt) {
          allPosIntKeys = false;
        }

        const val = this._luaToJson(L, -1, depth + 1);
        wasm.lua_pop(L, 1); // pop value, keep key for lua_next

        if (key !== null) {
          entries.push([key, val]);
          count += 1;
        }
      }

      if (count > 0 && allPosIntKeys && maxIntKey === count) {
        const arr = new Array(count);
        for (const [k, v] of entries) {
          arr[k - 1] = v;
        }
        return arr;
      }

      const obj = Object.create(null);
      for (const [k, v] of entries) {
        obj[String(k)] = v;
      }
      return obj;
    }

    return null;
  }

  _classifyError(err, hookName) {
    const rawMsg = err && err.message ? String(err.message) : String(err);
    if (this._hookTripped || rawMsg.includes('exceeded instruction limit')) {
      return {
        code: 'lua_instruction_limit_exceeded',
        message: 'Lua post-processor exceeded instruction limit',
        detail: rawMsg,
      };
    }
    if (
      (err && err.luaReturn === LuaReturn.ErrorMem) ||
      rawMsg.includes('not enough memory') ||
      rawMsg.includes('memory allocation error')
    ) {
      return {
        code: 'lua_memory_limit_exceeded',
        message: 'Lua post-processor exceeded sandbox memory limit',
        detail: rawMsg,
      };
    }
    if (rawMsg.includes(PATTERN_LIMIT_ERR_PREFIX)) {
      return {
        code: 'lua_pattern_limit_exceeded',
        message: 'Lua string pattern exceeded sandbox complexity limit',
        detail: rawMsg,
      };
    }
    if (err && err.luaReturn === LuaReturn.ErrorSyntax) {
      return {
        code: 'lua_syntax_error',
        message: 'Lua post-processor syntax error',
        detail: rawMsg,
      };
    }
    return {
      code: 'lua_runtime_error',
      message: hookName
        ? `Lua hook '${hookName}' failed: ${rawMsg}`
        : `Lua post-processor execution failed: ${rawMsg}`,
      detail: rawMsg,
    };
  }
}

function isCtxSelfArg(arg) {
  return (
    arg !== null &&
    typeof arg === 'object' &&
    !Array.isArray(arg) &&
    typeof arg.emit === 'function'
  );
}

function selectMethodArg(args, idx) {
  if (args.length >= idx + 2 && isCtxSelfArg(args[0])) {
    return args[idx + 1];
  }
  return args[idx];
}

function selectMethodArgTable(args) {
  if (args.length >= 2 && isCtxSelfArg(args[0]) && typeof args[1] === 'object') {
    return args[1];
  }
  return args[0];
}

function normalizeJsToJson(value, depth) {
  if (depth > MAX_CYCLE_DEPTH) {
    throw new Error('Lua value nesting depth exceeded sandbox limit');
  }
  if (value === undefined || value === null) return null;
  const t = typeof value;
  if (t === 'boolean' || t === 'string') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t === 'bigint') {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : value.toString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJsToJson(item, depth + 1));
  }
  if (t === 'object') {
    const out = Object.create(null);
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = normalizeJsToJson(v, depth + 1);
    }
    return out;
  }
  return null;
}
