# Hybrid Plasma and Fiber-Laser Shop Routing, Tap-Safe Scribing, and Signed `.rotaryjob` Capsules

**Status:** Implemented (v1.8 #3)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (100% offline/local-first; zero cloud relays, waterjet, oxy-fuel, or milling)

## Hook / Angle

Fabrication shops running both a fiber laser and a heavy plasma table still lose hours every week manually splitting mixed-thickness STEP assemblies, babysitting orphan half-sheets, snapping taps in arc-marked HAZ rings, and chasing broken file paths when a repeat job comes back six months later. RotaryCAM v1.8 turns that entire handoff into a single deterministic pipeline: physics-aware station routing, tap-halo-safe secondary-op scribing with idempotent quoting, and cryptographically signed offline `.rotaryjob` capsules.

## Outline

### 1. Part-First Grain-Aware Envelope Routing and Sheet-Quantum Coalescing
- Evaluate every part against each enabled Plasma and Fiber Laser station before sheet batching: thickness capacity, alloy support, minimum hole diameter and kerf tolerance, table dimensions, and grain-locked bounding box.
- Assign a deterministic batch key (`RoutedBatchKey = ProfileKey + "|station=" + machineID`) so mixed-thickness STEP assemblies split cleanly into per-station nests, cut programs, and shop travelers (for example, thin `<= 6 mm` sheet to Fiber Laser and heavy `> 12 mm` plate to Plasma).
- Solve the overlap-band orphan-sheet problem: parts whose thickness and alloy fit both tables start on their lowest-unit-cost station, then a sheet-quantum coalescing pass merges fractional orphan sheets onto the alternate capable station whenever total job cost (material sheet quantum, cut time, consumables, and setup) satisfies:
  $$J_{\text{merge}} \le J_{\text{split}}$$
- Degrade cleanly across shop topologies: dispatch directly to configured `rotary-agent` stations when fleet telemetry is online, or fall back to offline multi-machine shop-profile routing on air-gapped workstations.

### 2. Four-Branch Secondary-Op Scribing and Tap-Halo HAZ Avoidance
- Striking a plasma arc-mark next to a pre-tap hole creates a localized heat-affected zone (HAZ) that hardens the rim and snaps taps during secondary machining.
- Enforce four explicit `SecondaryOpScribeMode` branches with process-specific geometric floors:
  1. `LaserEtch`: low-power fiber-laser etch callouts (such as `Ø8.5 TAP M10`, bend lines, and countersinks) when feature size is `>= 4.0 mm`.
  2. `Mechanical`: pneumatic or plate-marker scribe callouts when feature size is `>= 6.0 mm`.
  3. `PlasmaArcMark`: defaults to Traveler-only (no on-plate arc mark) to protect tapped threads. When explicitly enabled on-plate (`default_plasma_arc_mark_on_plate`), requires feature size `>= max(10.0 mm, 7 * k)` and constrains every mark strictly outside the tap halo radius:
     $$R_{\text{halo}} = 0.5\,D_{\text{major}} + \max(4.0\text{ mm},\; 2.5\,k)$$
  4. `None`: strips all on-plate secondary-op scribe strokes and emits a structured `Info` diagnostic confirming Traveler-only documentation.

### 3. Idempotent Quote v2 Secondary-Op Rollups
- Re-compiling CAM after a nest or geometry edit routinely duplicates drill/tap labor lines or wipes out estimator overrides.
- Tag every secondary-op quote row with `Origin` (`auto_cam` vs. `manual_user`) and a deterministic `ScopeKey` (`<part_id>:<op_kind>:<thread_spec>`).
- Update `auto_cam` rows in place on re-compile without duplicating lines, overwriting `manual_user` adders, or resetting operator customer-visibility toggles.
- Reflect real bench setup time: aggregate tap tool-change setup once per unique thread spec across the batch (not per hole), and automatically exclude weld bevels already cut in-process on a 5-axis plasma or fiber-laser bevel head so estimators never double-bill grinding.

### 4. Signed Offline `.rotaryjob` Capsules and Fail-Closed Floor Security
- Air-gapped repeat jobs break when a project references dead host paths, misses a custom post-processor, or silently imports relaxed safety overrides from an external file.
- Gate every `.rotaryjob` import through a four-tier `RotaryJobTrustState` model:
  1. `TamperedOrInvalid`: hash or signature mismatch, always rejected (`HTTP 400/422`).
  2. `VerifiedPinnedShopKey`: valid Ed25519 signature matching a trusted shop key, loads directly.
  3. `VerifiedEmbeddedUntrustedKey`: valid self-signed key not in the shop trust store.
  4. `Unsigned`: no cryptographic signature.
- Fail closed on the shop floor: in locked `operator_mode`, both `Unsigned` and `VerifiedEmbeddedUntrustedKey` return `HTTP 403`. In unlocked mode, loading either requires explicit operator confirmation and unconditionally strips `SessionCompileSafetyOverrides`.
- Enforce strict archive bounds against ZIP bombs and path traversal: total archive `<= 256 MiB`, per-entry `<= 128 MiB`, entry count `<= 4,096`, decompression ratio `<= 32:1`, and zero symlinks or `..` segments.
- Guarantee host-independent re-cuts: export scrubs all host paths to `capsule://01_SOURCE_CAD/<sha256>_<safe_name>` with confined bundle re-binding on import and optional `.occt_archive` geometry snapshots.
- Sandbox embedded custom Lua posts under `<slug>@<sha256[:8]>` and validate them through `validate_and_preview_lua_post` before activation so imported jobs never overwrite built-in shop posts.

### 5. Runtime IR Invariants, Parametric Timeline, and MCP Automation
- Five WASM-safe runtime IR invariants verify every routed batch, scribe pass, quote rollup, and capsule import:
  - `INV_V18_HYBRID_ENVELOPE_CONFORMANCE`: rejects station assignments violating thickness, alloy, table envelope, or grain-lock limits.
  - `INV_V18_SCRIBE_TAP_HALO_CLEARANCE`: rejects `PlasmaArcMark` strokes entering the tap halo or violating mode size floors.
  - `INV_V18_QUOTE_SECONDARY_OP_IDEMPOTENCY`: rejects duplicate `(Origin, ScopeKey)` rows or double-billed 5-axis in-process bevels.
  - `INV_V18_ROTARYJOB_TRUST_AND_SAFETY_STRIP`: rejects untrusted/unsigned capsules retaining `SessionCompileSafetyOverrides` or bypassing locked `operator_mode`.
  - `INV_V18_ROTARYJOB_PATH_CONFINEMENT`: rejects any manifest path escaping `capsule://` or containing host paths/symlinks.
- Record deterministic Parametric Timeline ops (`#96` `ApplyHybridShopRoutingAndSecondaryOps` and `#97` `ImportOrExportRotaryJobCapsule`) with full Undo/Redo and `⋮` per-setting defaults (`proto` tags `405..=414`).
- Expose first-class `rotarycam-mcp` parity (`route_hybrid_shop_batch`, `configure_secondary_op_scribe`, `export_rotaryjob_capsule`, `import_rotaryjob_capsule`) so shops can automate hybrid routing and signed job archival from local ERP or BOM scripts.

## Key Shop-Floor Takeaways
- Enable `default_hybrid_router_coalesce_sheets` so overlap-band parts automatically fold orphan fractional sheets onto the alternate capable table whenever `J_merge <= J_split` saves material and setup time.
- Keep `default_plasma_arc_mark_on_plate` set to `false` on plasma tables so tapped holes stay free of HAZ hardening and rely on the shop traveler, or use `LaserEtch` / `Mechanical` scribing where supported.
- Sign production jobs with `default_rotaryjob_sign_with_shop_key` and keep floor terminals in locked `operator_mode` so unsigned or third-party capsules fail closed (`HTTP 403`) instead of importing unverified safety overrides.
- Re-compile freely after nesting or lead-in tweaks: Quote v2 preserves `manual_user` adders, deduplicates per-thread-spec tap setups, and skips 5-axis in-process bevels automatically.
