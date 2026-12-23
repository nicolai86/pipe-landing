# Blog Post Ideas: SmartCAM 4-Axis Semantic Taxonomy, Panoptic ML Isolation, and Weld-Prep Risk Scoring (`v1.3` #12)

> **Target Audiences:** Structural weldment programmers, CNC plasma engineers, applied ML-for-CAD engineers, and SmartCAM systems architects.
> **Core Engineering Narrative:** Adding two-stage axiomatic port-and-mate verification (`A1` to `A6`), a pure-Rust offline B-Rep panoptic edge-pruning advisory classifier strictly isolated from auto-mutation (`confidence <= 0.85`), and a zero-diff plasma manufacturability and weld-prep risk layer computing exact 4-axis trapezoidal heel volume and taper-affected perimeter.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Why AI Should Flag Sketchy Tube Joints and Bevel Grinding Time, Not Secretly Rewrite Your Cut File"

### Hook
Smart CAM automation is great right up until a black-box guess alters a mitered saddle or changes kerf settings on a structural tube that is going straight to inspection. Fabricators want clear shop-floor warnings and honest grinding estimates before they spark an arc, with human overrides always winning.

### Key Points
- **Automatic sanity checks on every mated joint (`A1` to `A6`):** Before SmartCAM mutates a slot or mate geometry, it checks physical fit rules (insertion angle, wall thickness, swirl side, and caliper overrides) and drops back to advisory mode whenever an imported assembly is ambiguous.
- **Advisory hints that never touch your G-code:** Optional panoptic feature detection spots likely sub-features directly from your STEP B-Rep topology, capped strictly below auto-mutation confidence so it can advise the operator without silently editing geometry or torch parameters.
- **Know your bevel grinding and taper cleanup up front:** The Manufacturability Risk Panel surfaces 7 plasma risk codes alongside exact 4-axis trapezoidal heel volume (`mm^3`) and taper-affected perimeter (`mm`), helping estimators price secondary weld-prep honestly across a whole pack.
- **Your manual override always sticks:** Promoting a feature's classification locks confidence to `1.0` (`UserOverride`) so dynamic reclassification respects shop decisions across edits and reloads, and toggling the risk panel changes zero bytes of your compiled G-code.

### Visual / Demo Assets
- SmartCAM Risk Panel screenshot showing plasma risk badges, `cappedHeelVolumeMm3`, and `taperAffectedPerimeterMm` with 3-dot visibility defaults.
- Comparison screenshot showing `axiomGateMode` in `shadow` vs. `enforce` blocking an invalid mate mutation on a tabbed STEP assembly.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Enforcing Strict ML Advisory Isolation With `A1` to `A6` Port-and-Mate Axioms and Pure-Rust AAG Trees"

### Hook
Mixing exact B-Rep rules, heuristic assembly inference, and ML segmentation inside one CAM pipeline tends to produce brittle, untestable mutations. Splitting witness extraction, fast WASM-safe axiom verification, native-only panoptic trees, and zero-diff risk scoring into explicit IR invariants keeps the boundary mathematically airtight.

### Key Points
- **Two-stage `A1` to `A6` axiomatic verification (`< 0.15 ms`):** `rotary-topology-core/src/port_witness.rs` extracts ingest-time `-u_ins`, incidence (`c_inc >= cos(65 deg)`), and radius witnesses (fail-closed `AmbiguousOrIncomplete`), while WASM-safe `semantics/axiom_verifier.rs` dynamically evaluates anisotropic width/length `A3b` (true `t_recv`, exporter-invariant `PlasmaSwirlSide`), Axis 2 role duality `A5`, and caliper override `A6`.
- **Pure-Rust panoptic B-Rep classifier without LibTorch or WASM bloat:** Behind Cargo feature `panoptic-ml = ["dep:sha2"]` inside `rotary-topology-core` only, a seam-contracted AAG (`INV-SEM-09`) runs a `sha2`-verified `assets/panoptic_trees_v1.bin` (`<= 240 KB`) model with `DisjointSet` clustering, zero Python/LibTorch runtime dependencies, and explicit `panoptic_brep_unavailable_after_hydration` diagnostics when a STEP archive is missing.
- **Non-mutating Pillar C risk layer:** `semantics/risk_scorer.rs` (`< 2 ms`) scores 7 plasma risk codes and merges across packs (`PartManufacturabilityReport::merge_pack_reports`), fingerprinting with salt bytes `0xC3`/`0xC4` while proving exact G-code identity when toggled.
- **Always-on runtime invariants plus `promote_semantic_class` fix:** `invariants_v13_taxonomy.rs` enforces `INV_SEM_01_AXIOM_GATE` (auto-mutation requires `UserOverride` or `confidence >= 0.90` + valid wall + passing axioms), `INV_SEM_02_ML_ISOLATION` (`FovNetMl` / `MlPanopticTree` locked to `confidence <= 0.85`, `can_auto_mutate_geometry() == false`, `can_auto_tune_process_params() == false`), and `INV_SEM_05_FINITE_RISK`, while fixing `smart_cam_dto.rs:361` to set `cls.base_confidence = 1.0` alongside `cls.confidence = 1.0`.

### Visual / Demo Assets
- Crate boundary diagram showing `panoptic-ml` locked inside native `rotary-topology-core`, WASM-safe `axiom_verifier.rs` + `risk_scorer.rs`, and `INV_SEM_01`/`02`/`05` gates.
- Table mapping `A1` to `A6` axioms, witness requirements, and failure-mode downgrades (`shadow` vs. `enforce`).
