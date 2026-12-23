# Custom Post Certification Lab, Safe-Zone Rails, and Cross-Tab DFM Navigation

**Status:** Implemented (v1.8 #6)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (100% offline, local-first; zero cloud services, telemetry exfiltration, or CAD plugins)

## Hook / Angle

Two silent failure modes ruin more cut sheets than bad cut charts: a one-line custom post-processor edit that quietly drops a torch-off or shifts a kerf-compensated contour, and a pierce or micro-tab dragged onto a mating face or bend heat-affected zone (HAZ) right before export. RotaryCAM v1.8 turns custom post development and pre-flight DFM checks into deterministic, machine-verified engineering gates backed by a zero-clone Lua proxy, non-vacuous G-code shadow reconstruction, shared native/WASM safe-zone rails, and hardened local IPC.

## Outline

### 1. Zero-Clone Lua Post Proxy and Cross-Compile State Isolation
- Custom Lua and SheetCam posts historically paid a heavy CPU and memory penalty from deep-cloning IR tables on every hook invocation, while global `_G.post` mutations could bleed silently between consecutive jobs.
- RotaryCAM replaces deep cloning in `hooks_context.rs` (`proxy_v18.rs`) with a cached empty-shell Lua `Table` proxy backed by `'static` `Arc` `AnyUserData` stored in the Lua registry (never `scope.create_userdata`).
- Full Lua table semantics are preserved without copying:
  - `type(obj) == "table"` so legacy SheetCam and Lua helper libraries behave unchanged.
  - Integer-key `__index` for `ipairs`, stateless `__pairs`, `__len`, `__rc_ro_proxy = true`, and locked `__metatable = false`.
- Per-compile mutations live in an ephemeral copy-on-write (COW) overlay on `_G.post` wiped inside `reset_fn()`, paired with reserved-key write protection on `ctx`.
- Runtime IR invariant `INV_V18_LUA_PROXY_MUTATION_LEAK` flags any post attempting to mutate a read-only proxy or leak `_G.post` state across compiles.

### 2. Emit-Site Stack Attribution, Interactive Stepping, and Non-Vacuous C8 Post Certification
- Batch and corpus attribution walks `lua.inspect_stack` directly inside `ctx.emit`, `emit_lines`, and `post.Eol()` (`debugger_v18.rs`) to the first non-runtime user frame in $O(N_{\text{emitted\_lines}})$ time, preserving `instruction_hook_step = 2_000` for batch instruction budgets.
- Line-by-line `HookTriggers::on_line()` stepping is restricted strictly to interactive single-feature debugging (`default_post_debugger_max_trace = 50000` events, proto tag `438`) so large nests never stall.
- The Post Certification Lab (`post_cert_lab_v18.rs`) runs C8 verification (`rs274_shadow` + `W59` bound to `CustomPostVerificationProfile`, `default_post_lab_strict_c8 = true`) with a non-vacuity contract:
  $$\text{reconstructed\_cut\_strokes} \ge \text{expected\_cut\_features} \quad \land \quad \text{total\_cut\_len\_mm} > 0$$
  Any vacuous pass where a broken post emits empty or skipped cuts is caught by `INV_V18_POST_C8_VACUOUS_RECONSTRUCTION`.
- Geometric fidelity is verified by `W58` equivalence using kerf-compensated trajectory Hausdorff distance (`default_post_lab_w58_hausdorff_mm = 0.15 mm`) plus topological bijection against reference IR.
- Shop regression corpora store compact SQLite metadata rows (`<= 32 KB`, `default_post_lab_max_corpus_jobs = 20`) in `post_certification_corpus` pointing to content-addressed `<data_dir>/post_corpus/<sha256>.ir` blobs, releasing the SQLite lock before launching the gRPC C8 run.

### 3. Semantic Safe-Zone Rails with Native and WASM Solver Parity
- Dragging a pierce or tab onto a precision mating edge, bend-HAZ corridor, or table slat causes costly rework. RotaryCAM solves forbidden intervals once using a single `libm` `PeriodicIntervalUnion1D` solver (`safe_zone_rails_v18.rs`) over normalized `raw_path` station $u \in [0, 1)$, compiled verbatim into both the Rust planner and the browser WASM canvas.
- The solver subtracts `ProtectedEdgeSpan` mating faces, bend-HAZ corridors, and slat interference bands with configurable clearance (`default_dfm_rail_margin_mm = 1.5 mm`, `default_dfm_rail_snap_enabled = true`).
- To eliminate cursor chatter at rail boundaries without weakening backend authority:
  - Browser WASM applies `+0.05 mm` inward snap hysteresis during interactive dragging.
  - The Rust planner enforces `0.00 mm` exact authority at compile time.
- When an entire contour is constrained ($S_{\text{safe}} = \emptyset$), the planner emits deterministic `DFM_RAIL_SOFT_FALLBACK`; any forbidden pierce or tab without that fallback triggers `INV_V18_DFM_RAIL_VIOLATION_WITHOUT_FALLBACK`.

### 4. Cross-Tab DFM Pre-Flight Navigator and 5-Surface Blocking Export Gate
- Multi-tab shop workflows lose context when a warning in Nest or Sim points to a feature edited in 3D or 2D. A session-scoped `BroadcastChannel("rotarycam-dfm:" + sessionId)` (`dfm_navigator_v18.js`) validates `{ session_id, timeline_revision, solid_id, feature_ref }` so clicking any DFM finding focuses the exact offending geometry across 3D, 2D, Nest, and Sim tabs without stale cross-session jumps.
- A server-side blocking-only export gate (`default_dfm_blocking_export_gate = true`, `handlers_dfm_v18.go`) enforces the same policy across all 5 export surfaces:
  1. Single-Part G-code export
  2. Pack export
  3. Batch ZIP archive
  4. `rotary-agent` shop-floor handoff
  5. `rotarycam-mcp` tool exports
- Warnings (`default_dfm_preflight_severity_filter = "warning_and_error"`) never stall the table, while blocking DFM errors halt G-code emission until fixed or explicitly overridden in Parametric Timeline op `#103` (`RecordDfmGateOverrideOrCertSnapshot`), guarded by `INV_V18_DFM_BLOCKING_EXPORT_BYPASS`.
- Configuration changes record into Timeline op `#102` (`ConfigurePostLabAndDfmRails`) with full Undo/Redo and right-hand `⋮` defaults across proto tags `435..=444`.

### 5. Local-First Platform Hardening: Authenticated IPC, SQLite 3.54.1, and Offline CycloneDX 1.6 SBOM
- Engine-to-web gRPC (`ipc_v18.rs`, `ipc_v18.go`) upgrades from open loopback defaults to hardened local IPC with `BearerAuthInterceptor` on every transport and automatic TCP loopback fallback (`default_ipc_transport_mode = "auto_uds_pipe"`):
  - **Unix Domain Socket (UDS):** Verified `0700` parent directory under 36 bytes, `lstat` uid and non-symlink check, `flock` on `engine.lock` plus `is_socket()` before stale unlink, dialed via `passthrough:///engine` and `WithAuthority("localhost")`.
  - **Windows Named Pipe:** `first_pipe_instance(true)`, owner-SID and `SYSTEM` SDDL DACL, `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`, and accept-loop pre-creation.
- Embedded SQLite `3.54.1` (`modernc.org/sqlite v1.64.0`) enforces DSN-level pragmas (`trusted_schema(0)`, `cell_size_check(1)`, `foreign_keys(1)`, `busy_timeout(5000)`) on every opened handle.
- An offline generator (`scripts/generate_sbom.py`) emits deterministic (`SOURCE_DATE_EPOCH` + UUIDv5) CycloneDX 1.6 JSON covering Cargo, Go, OCCT C++, vendored Lua 5.4, embedded SQLite `3.54.1`, and shipped JS/WASM assets (strictly excluding `devDependencies`), optionally bundled into support packs (`default_sbom_include_in_support_bundle`).
- Continuous verification pairs fuzz oracle `w98_post_cert_lab_and_dfm_navigator.py` with Playwright E2E coverage (`post-lab-dfm-v18.spec.mjs`) and full MCP parity (`run_post_certification_c8`, `debug_post_single_feature`, `list_dfm_preflight_defects`, `set_pierce_on_safe_zone_rail`, `override_dfm_blocking_gate`).

## Key Shop-Floor Takeaways
- Gate every custom post edit against your own shop corpus (up to 20 real IR jobs) using Post Cert Lab C8 (`run_post_certification_c8`) and `0.15 mm` W58 Hausdorff tolerance before cutting live plate or pipe.
- Keep `default_dfm_rail_snap_enabled` on when relocating pierces and tabs so mating edges, bend HAZ zones, and slats stay protected with native/WASM math parity.
- Use the Cross-Tab DFM Navigator to jump straight from a pre-flight error to the exact feature, and reserve Timeline `#103` overrides (`override_dfm_blocking_gate`) for audited shop-floor exceptions.
- Inspect Lua post output line-by-line with `debug_post_single_feature` when tuning torch macros, THC locks, or rotary feedrate headers without slowing down full-nest compilation.
