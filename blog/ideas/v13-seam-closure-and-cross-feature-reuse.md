# Blog Post Ideas: Connecting What the CAM Engine Already Knows (`v1.4` #0, `R1-R6`)

> **Target Audiences:** Shop owners, CNC plasma and fiber-laser operators, press-brake fabricators, and CAM/geometry engineers.
> **Core Engineering Narrative:** Before shipping flashy new tabs, we closed every cross-feature seam between subsystems shipped in `v1.3` (`R1-R6`), reusing existing geometry, risk, traceability, and material signals across fiber-laser rapids, consumable pauses, quoting, shop-floor weld travelers, remnant racks, and multi-alloy nesting. Zero new top-level panels, strictly plasma and fiber laser.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Six Quiet Upgrades That Stop Costly Mistakes Between Nesting, Bending, Quoting, and the Rack"

### Hook
Most shop mistakes do not happen because a feature is missing. They happen in the gap between two good features: the laser jumps straight over a tipped-up scrap tab, the quote forgets the extra bending and edge dressing your bend guard already flagged, or a 6061-T6 bracket sitting inside a Mild Steel job gets bent against the wrong cracking rule.

### Key Points
- **`R1` Tip-up aware laser frog-leaps:** Fiber-laser rapid moves (`G00`) now lift over real tip-up hazard zones flagged during nesting, instead of guessing a flat jump height (and without fighting Z-axis capacitive controllers that own Z).
- **`R2` Laser-safe consumable pauses and honest wear quotes:** Planned consumable-change pauses now shut down the beam, retract the capacitive head, and close assist gas cleanly before `M0`. Multi-hole fly-cut chains count every beam-on segment instead of reporting `1`, and plasma electrode/nozzle, Hypertherm SYNC cartridge, and laser nozzle/cover-glass counters flow straight into Quote v2 wear costs.
- **`R3` Quotes and weld-table tablets see the same risk warnings:** Manufacturability risk scores, press-brake cracking guards, and jig binding reports now gate quotes with an HTTP `422` stop until an operator logs a reason. Secondary ops like press-brake hits and grinding populate automatically, and the gloved-hand LAN Weld Traveler shows compact risk and binding warning pills right on the part card.
- **`R4` Cleaner bend and bevel detection on raw STEP files:** Sharp-vs-cylindrical bend tangent checks and open-shell/T-junction edge flags catch dirty CAD geometry before it lands on the brake or bevel head.
- **`R5` Heat/lot traceability that survives cropping and splicing:** Reserve a tracked 2D plate remnant and its `LOT:<heat>/REM:<tag>` code stencils onto harvested child drops automatically. For 1D tube and bar work, coupled splicing reserves real shop-rack remnants (`available_quantity` drops immediately) and releases them cleanly if you revert or hit Timeline Undo.
- **`R6` Mixed alloys stay separated from CAD import to G-code:** Same-thickness Mild Steel and Aluminum 6061-T6 parts inside one assembly stay in separate material groups in Pack Mode, compile with their own feedrates and kerf, and trigger alloy-specific press-brake cracking checks. Unknown alloys like Copper or Brass warn loudly instead of silently falling back to Mild Steel cut charts.

### Visual / Demo Assets
- Before/after Quote v2 modal screenshot showing the HTTP `422` feasibility blocker banner, auto-populated Press-Brake and Grinding secondary ops, and the override reason flow.
- Side-by-side LAN Weld Traveler card showing Risk and Binding pills next to the Cut / Tacked / Welded gloved-hand buttons.
- Pack Mode screenshot showing two same-thickness profile groups disambiguated as `Mild Steel` and `Aluminum 6061-T6`, plus a harvested drop stencil `LOT:HT-2026-R5/REM:...`.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Cross-Feature Reuse Without Crate Leaks or UI Bloat (`R1-R6`)"

### Hook
When a CAM engine grows fast, duplicate logic and silent fallbacks creep in at crate boundaries: a post-processor cannot import the planner crate, a Go quote endpoint bypasses session telemetry, or a sheet-unfold helper quietly overwrites per-solid XCAF material metadata. Here is how we wired six cross-feature contracts cleanly while keeping every file under 2,000 lines and zero new preference or timeline schema fields.

### Key Points
- **Boundary-safe IR contracts (`R1`, `R2`):** `rotary-post-core` never imports `rotary-cam-planner`; dynamic laser frog-leap clearance consumes `rotary-ir`'s `pre_feature_flat_tip_up_rapid` inside `laser_v2.rs`, keeping `laser_cut.rs` edits minimal. `ConsumableCounterKind` separates `PlasmaElectrodeNozzle`, `HyperthermSyncCartridge`, and `LaserNozzleCoverGlass`, with explicit beam-off/retract/gas-off state resets before `M0`.
- **Single Quote v2 hydration path (`R3`):** `pipe-web/internal/shopbridge/quote_v2_builder.go` centralizes hydration from `SessionDetailResponse` (`manufacturability_risk`, `press_brake_guard`, `jig_binding_report`) so `POST /api/process/{id}/quote`, `POST /process/{id}/quote.pdf`, `POST /api/quotes/v2/calculate` (with `process_id`), and MCP `calculate_quote_v2` share identical HTTP `422` feasibility gating and auto-populated secondary ops.
- **Archive v9 `BRepGraph` manifold validation (`R4`):** Cylindrical bend tangents (`|signed_dihedral_rad| < 0.087 rad`) and `manifold_degree > 2` T-junctions surface in `detect_bends.rs`, while `face_bridge_bevel.rs` reads `signed_dihedral_rad` and open non-seam boundaries (`manifold_degree == 1 && !is_seam_edge`), persisting counts on `StockInfo`.
- **Atomic 1D/2D remnant lineage (`R5`):** `lot_number`, `heat_id`, and `parent_remnant_id` flow from `RemnantHarvestConfig` to `remnant_stencil.rs` (`LOT:<heat>/REM:<tag>`). Tube rack items gain `heat_lot_number` and `mill_cert_ref`, and synthesis apply/revert/Timeline Undo reconcile reservations atomically.
- **Per-solid alloy truth (`R6`) and 6 WASM-safe IR invariants:** `effective_solid_material(solid, session)` replaces session-level fallbacks across `feature_sheet_unfold.rs`, `gcode_exec_material.rs`, `handlers_pack_profiles.go`, and splice matching. Six new invariants in `rust/crates/rotary-ir/src/invariants_v14_reuse.rs` (`S3_LASER_FROG_LEAP_HAZARD_CLEARANCE`, `S3_LASER_CONSUMABLE_PAUSE_UNSAFE_STATE`, `S1_BREP_NON_MANIFOLD_OR_OPEN_SHELL`, `S3_REMNANT_HEAT_ID_INHERITANCE_LOST`, `S1_SOLID_MATERIAL_BRAKE_GUARD_MISMATCH`, `S2_PACK_MULTI_MATERIAL_CONTAMINATION`) continuously audit every compiled program.
- **Schema discipline:** Zero new `preferences.proto` fields, zero new `TimelineOpPayload` variants, and full MCP parity across quoting, traveler warnings, remnant harvesting, stock racks, synthesis reservations, and multi-material pack profiles.

### Visual / Demo Assets
- Dataflow diagram showing how `rotary-ir` decouples `rotary-cam-planner` (`TipUpHazardZone`, `PressBrakeGuard`, `ManufacturabilityRisk`) from `rotary-post-core` (`laser_v2.rs`, `consumable_pauses.rs`) and `pipe-web/internal/shopbridge/quote_v2_builder.go`.
- Table mapping `R1-R6` to its matching runtime invariant ID in `invariants_v14_reuse.rs` and Playwright E2E check in `v14-seam-reuse-r3-r5-r6.spec.mjs`.
