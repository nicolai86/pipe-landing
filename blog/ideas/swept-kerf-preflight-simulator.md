# Blog Post Ideas: As-Cut Swept-Kerf and RS274 Pre-Flight Verifier in 3D Simulator (`v1.3` #1)

> **Target Audiences:** Shop owners, lead CNC operators, QA leads, and verification/WASM engineers.
> **Core Engineering Narrative:** Running the exact swept-kerf differential evaluator (`rotary-kerf-core::swept_diff`) and independent RS274 shadow validator (`rotary-gcode-parser::rs274_shadow`) directly in the compile pipeline and browser WASM powers clickable 3D gouge markers, a 3-mode Backplot Lens, and SHA-256-backed `PRE-FLIGHT CERTIFIED` Shop Traveler PDF stamps.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Catch Kerf Gouges and Bad Lead-Ins Before You Waste a Sheet of Plate"

### Hook
On a thick sheet of 1/2" plate or a long HSS beam, one inverted kerf side or an inward lead-in buries the mistake in real steel before anyone notices. Checking raw G-code line by line at the controller takes forever, and standard backplotters only draw centerlines instead of the actual metal your kerf removes.

### Key Points
- **As-cut verification before export:** Every compile runs both a swept-kerf geometry check (did the kerf gouge the good part or leave an uncut bridge?) and an independent RS274 modal check, surfacing `CertifiedPass`, `AdvisoryWarning`, `BlockedGouge`, or `BlockedRs274` right beside the file.
- **Click the warning, land on the exact fault:** Fault ticks appear directly on `#sim-progress-slider` and as 3D pins on the stock mesh. Click any gouge or missing-cut marker and the simulator jumps straight to that moment and highlights the exact G-code line.
- **Three-mode Backplot Lens in the 3D Simulator:** Toggle between `Cut Type`, `THC Lock / Void`, and `Feed Slowdown` to spot voltage-lock windows over prior cuts and corner decelerations at a glance.
- **Certified Shop Traveler PDFs:** Approved runs stamp `PRE-FLIGHT CERTIFIED: SWEPT-KERF + RS274 PASS` with a certificate SHA-256 prefix on Page 1 and the G-Code File Index so operators know the USB file was actually verified before pressing Cycle Start.

### Visual / Demo Assets
- 3D Simulator screenshot comparing a clean `PRE-FLIGHT CERTIFIED` part vs. an injected `SWEPT_KERF_PART_GOUGE` pin with the progress slider tick and highlighted G-code line.
- Shop Traveler PDF Page 1 snippet highlighting the `PRE-FLIGHT CERTIFIED` stamp and manifest hash prefix.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Embedding Swept-Kerf Differential Evaluation and RS274 Shadow Validation Inside Both Native Engine and WASM"

### Hook
A backplotter that trusts the planner's own metadata cannot catch post-processor bugs, inverted arc chirality, or dialect-specific modal leaks. True pre-flight verification has to reconstruct the cut from the emitted G-code itself and compare the swept kerf against CAD intent, fast enough to stay invisible during interactive editing.

### Key Points
- **Shared CAD-to-`BodyJob` verifier pipeline:** `gcode_preflight.rs` extracts `build_body_meta` from `fuzz_cli/meta.rs` so production G-code compiles run the exact same `swept_diff::evaluator::evaluate_body_checked` (across `Flat`, `Cylinder`, `OpenStrip`, and `IBeam`) and `rs274_shadow::validate_rs274_shadow` used by our fuzz audit harness.
- **Unified `PreflightVerificationReport` IR and WASM FFI:** A WASM-safe report in `rotary-ir/src/preflight.rs` merges `SweptKerf`, `Rs274Shadow`, and `SpatialSafety` findings with exact `line_num`, `world_pos_mm`, and `certificate_sha256_prefix`. Client-side `wasm_validate_rs274_shadow` and `wasm_eval_swept_kerf_json` power zero-round-trip Post Editor feedback.
- **Sub-15 ms native performance budget:** Designed for `< 15 ms` native (`< 40 ms` WASM) on single parts and `< 80 ms` on 20-part flat pack sheets, keeping all 9 release benchmarks within `max(5.0%, 10.0 ms)`.
- **MCP parity and automatic IR invariants:** Exposing `verify_gcode_preflight` over MCP and wiring `IR_S4_PREFLIGHT_GOUGE_DETECTED` and `IR_S4_PREFLIGHT_RS274_ERROR` in `invariants_v13.rs` ensures bad exports never slip silently through UI, CLI, or automated agent workflows, while advisory export gating (`default_preflight_block_export_on_gouge`) respects shop policy.

### Visual / Demo Assets
- Dataflow diagram: compiled `.nc` + `StockInfo`/`PackPieceEntryIR` -> `swept_diff` + `rs274_shadow` + `SpatialSafety` -> `PreflightVerificationReport` -> `sim-preflight-overlay.js` + Traveler PDF + MCP.
- Backplot Lens legend showing `FLAG_THC_LOCKED` void windows and `seg.feed` slowdown bands derived straight from parsed G-code segments.
