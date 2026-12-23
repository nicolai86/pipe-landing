# Non-Destructive Weldment Synthesis DAG Overlay: Spatial Finish Physics, ECO Provenance Rebinding, and Verified Early Cutoff

**Status:** Implemented (v1.6 #8)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Multi-stage rotary tube and flat-plate plasma and fiber-laser weldment synthesis (100% offline pure-Rust/WASM, zero OCCT runtime dependency)

## Hook / Angle

Real fabrication jobs rarely share one assembly-wide finish or stay frozen at Revision A. A single structural frame often mixes hot-dip galvanized (HDG) sub-weldments, duplex (HDG + powder) exterior rails, and bolted pre-coated brackets, and then gets re-exported from CAD with renumbered solid IDs after an engineering change order (ECO). Traditional CAM either applies weld shrinkage to bolted joints, misses ASTM A385 trapped zinc cavities behind welded end caps, orphans manual joint overrides on ECO re-import, or recomputes the entire weldment from scratch. RotaryCAM v1.6 #8 upgrades the 4-stage non-destructive `SessionSynthesisOverlay` DAG with two-pass spatial finish lowering (Stage 1.5 and Stage 2.5), SE(3)-invariant ECO provenance rebinding, and 6-stage cryptographic evidence receipts with bit-exact cluster caching and pre-apply impact diffs.

## Outline

### 1. The 4-Stage Non-Destructive DAG and Stage 1.5 / 2.5 Spatial Finish Lowering
- Preserve the canonical 4-stage pipeline (`StockTopology -> DimensionalClosure -> JoineryAndDetails -> DownstreamDeliverables`) with 1-click lossless base-solid revert and full 4-bit `StageDirtyMask` backwards compatibility, while inserting two pure-Rust lowering passes.
- Replace flat assembly-wide finish modes with a hierarchical `FinishIntentField` (joint override -> member override -> assembly default):
  - `FinishSystem`: `BarePaint`, `PowderCoat`, `HotDipGalvanized`, or `DuplexHdgPowder` (plus optional per-face `film_thickness_um` in `[0, 2000] um`, displayed in dual `um`/`mil` UI labels).
  - `CoatingSequence`: `AssembleThenCoat` (monolithically welded before dipping/coating) vs. `CoatBeforeAssemble` (pre-coated members assembled afterward).
  - `JointConnectionKind` (`Welded`, `Bolted`, `SlipFit`, `RemovableCap`) and `MaskingPolicy` (`Unmasked`, `MaskBeforeCoat`, `GrindBackBeforeWeldAndColdGalvTouchUp`, `HighTempStopOffMask`).
- Build `Stage1LineageMap` at the end of Stage 1 so `4A` splices propagate parent finish onto `sub_solid_ids` and `backing_sleeve_solid_ids`, and `3B` tube origami bars immediately flag a mixed-dip conflict if an HDG segment and a bare segment merge into one folded bar.
- Run Stage 1.5 (`resolve_finish_topology`) before Stage 2 (`tolerance_solver.rs`), populating `non_welded_zero_shrinkage_joints` so Blodgett transverse weld shrinkage and root-gap weld contraction are forced to `0.0 mm` on bolted, slip-fit, and removable-cap joints.

### 2. Galvanizing Safety Gates, AWS D19.0 Workflows, and Post-1C ASTM A385 Closure
- Build connected monolithic sub-weldments using only `AssembleThenCoat` edges and enforce hard `DiagnosticSeverity::Hazard` gates:
  - `MIXED_DIP_FINISH_ACROSS_WELDED_SUBASSEMBLY`: blocks welding an HDG/Duplex member to a Bare/Powder member in one dipped sub-assembly.
  - `WELD_OVER_GALVANIZED_UNMASKED` and `UNSUPPORTED_HDG_MASK_BEFORE_COAT`: blocks unmasked pre-galvanized welds (toxic ZnO fumes and weld porosity) and conventional paint/powder tape that fails in acid pickling and 450 C molten zinc.
- Support compliant pre-galvanized workflows: `GrindBackBeforeWeldAndColdGalvTouchUp` clears the hazard and emits AWS D19.0 / ASTM A780 Fit-Up Packet callouts (grind zinc `>= 25 mm` back from weld toes, fume extraction, zinc-rich touch-up), while `DuplexHdgPowder` emits ASTM D6386 sweep-blasting and `200 to 220 C` (`20 to 30 min`) pre-bake degassing callouts.
- Build sealed-chamber connectivity for Stage 3 `1A` (`vent_drain.rs`) from the post-`1C` sealed-chamber graph: Stage 1.5 `AssembleThenCoat` edges plus Stage 3 `1C` `SeparateFlatPlate` synthetic caps and `fold_vent_proxies`. Welded end caps and fold-over flaps on HDG/Duplex tubes never escape ASTM A385 trapped-cavity checks, while `RemovableCap` + `CoatBeforeAssemble` caps stay open during dipping.

### 3. Plasma-Calibrated Coated Clearances and Kerf/Ligament Floors (Stage 2.5)
- Compute width-axis combined coating allowances with zero double-counting: `0.0 mm` for `AssembleThenCoat` or masked joints; for unmasked `CoatBeforeAssemble`, 4-face slot/pocket allowances (`Delta_c_coat_slot`) and 2-face circular hole allowances (`Delta_c_coat_hole`) follow:
  $$\Delta c_{\text{coat,slot}}(j) = \text{clamp}_{\text{sys}}\!\left(2 \cdot k_{\text{edge}}(j) \cdot \frac{t_{\text{film}}(m_a) + t_{\text{film}}(m_b)}{1000.0} + 2 \cdot \Delta_{\text{drip,side}}(m_a, m_b)\right)$$
  yielding calibrated defaults of `0.140 mm` (`BarePaint`), `0.350 mm` (`PowderCoat`), `0.750 mm` (`HotDipGalvanized`), and `1.138 mm` (`DuplexHdgPowder`).
- Unify Stage 2.5 (`lower_finish_clearances`) directly with `PlasmaTabSlotMetrics::compute` (`3.0 deg` nominal taper or thickness-gated `calibrated_bottom_kerf_mm`, ASTM A500/A36 mill tolerance `delta_mill = clamp(0.03 * t_male, 0.15, 0.40) mm`, oblique `< 85 deg` projection, and corner relief `r_relief >= 2.50 mm` whenever `Delta_c_coat_slot >= 0.50 mm`):
  $$W_{\text{slot}}(j) = \max\!\left(t_{\text{male}} + \delta_{\text{mill}} + (k_{\text{nom}} - k_{\text{bot,recv}})_+ + c_{\text{slip}} + \Delta c_{\text{coat,slot}}(j),\; t_{\text{male}} + 0.70 + \Delta c_{\text{coat,slot}}(j)\right)$$
  and feed `Delta_c_coat_slot` into captive joinery (`bevel_scaled_slip_clearance_mm + Delta_c_coat_slot`) and Tab-and-Slot rebasing (explicitly cleared on revert).
- Enforce hard cuttable plasma kerf and ligament floors instead of silent clamping:
  - Open end-cut recesses: `W_slot >= max(2.0 * k_nom + 0.8 mm, t_male + 0.70 mm)` and `6.0 mm` minimum cheek ligament.
  - Enclosed through-slots: `W_slot >= max(2.2 * k_nom, t_male + 0.70 mm)` (plus a `4.5 mm` FineCut warning at `k_nom >= 1.5 mm`) and remaining web ligament `w_rem >= max(2.0 * t_recv, 2.0 * k_nom, 3.0 mm)`, emitting `DiagnosticSeverity::Hazard` on violation.

### 4. SE(3)-Invariant ECO Provenance Rebinding with Bilateral Ambiguity Guards
- Keep `JointProvenanceKey` strictly identity-only (preserving `Ord`, `Eq`, and `+/-1 mm` `lookup_with_jitter`) while persisting parallel `JointGeometricSignature` records in `SessionSnapshotV1` via JSON-safe array-of-entries serialization (`joint_map_serde` / `member_map_serde`) and mandatory pre-quantization `validate_finite()` guards.
- Construct pure-IR local descriptors that survive rigid SE(3) transforms, solid-ID shuffles, `+axis -> -axis` stock flips (midpoint-referenced `abs_midpoint_dist_q1000` in `[0, 500]`), 90-degree rectangular HSS rolls (`(min, max)` dims with continuous `max(2.0 mm, 3%)` profile-family tolerance), wall-thickness ECOs (`0.05` tie-breaker), and variable `Flat` blank sizes.
- Run two-phase matching on ECO re-import:
  1. **Phase 1 (Tight Verified Exact Match):** accept `ExactMatch` only when both endpoints pass `profile_family_matches` and distance `d(o, j) <= tau_verify = 0.15`, catching recycled solid IDs mapped onto unrelated joints.
  2. **Phase 2 (Fixed-Point `u32` Padded Kuhn-Munkres):** quantize costs to deterministic `u32` (`TAU_REBIND_U32 = 180_000`, `DELTA_MARGIN_U32 = 30_000`, `DUMMY_COST = 1_180_000`) with bilateral row+column ambiguity guards and gated length-weighted PCA (`lambda_k / lambda_{k+1} >= 1.15` and `|skew_k| >= 0.05`). On symmetric frames or deleted mirror twins, competing matches flag `RebindStatus::Ambiguous` for operator confirmation instead of silently mis-binding.

### 5. 6-Stage Cryptographic Receipts, Bit-Exact Cluster Caching, and Pre-Apply Impact Diffs
- Track each stage with a dedicated 6-variant `ReceiptStageId` (`StockTopology`, `FinishTopology`, `DimensionalClosure`, `FinishClearances`, `JoineryAndDetails`, `DownstreamDeliverables`) and pure-Rust SHA-256 digests quantized to `1e-4 mm`, hashing every side-channel input (`apply_mode`, `Stage1LineageMap`, `captive_cfg`, `job_name`, `open_end_artifacts`, `disabled_joint_keys`, `session_calibration_fingerprint`).
- Isolate `analyze_slot` (`apply_mode = false`) from `applied_slot` (`apply_mode = true`) so dry-run Analyze calls can never poison Apply mutations, enforce a hard `4 MiB` cache cap inside `EngineSession::approx_bytes()` (auto-evicting heavy stock clones while retaining lightweight receipts), and clear cached snapshots on revert, overlay reseed, external mutation, or snapshot hydration.
- Replace global scallop sequence counters with deterministic quantized-vertex IDs (`synth_scallop_{target_uid}_{vx}_{vy}_{vz}`) and canonical output sorting so intra-Stage 3 `1B` stock-cluster caching and post-`1C` `1A` `CavityComponent` caching are bit-for-bit identical to cold full-DAG rebuilds (verified across 10 mutation-tested invariants in `w58_weldment_synthesis_dag.py`).
- Surface a receipt-grounded pre-apply `SynthesisImpactDiff` (deadlock, ASTM A385 hazard, finish hazard, closure residual mm, added pierces, coated clearance joints, early-cutoff stages, and changed joint/solid highlights) in the Weldment Prep panel, interactive DAG overlay (`synthesis-dag-overlay.js`), and MCP tools (`get_synthesis_dag_receipts`, `preview_synthesis_impact_diff`).

## Key Shop-Floor Takeaways
- Assign `FinishSystem`, `CoatingSequence`, and `MaskingPolicy` per sub-weldment or joint before clicking Apply so Stage 2 zeroes weld shrinkage on bolted brackets and Stage 2.5 sizes plasma slots for real powder, HDG, or Duplex film build.
- Treat any `MIXED_DIP_FINISH_ACROSS_WELDED_SUBASSEMBLY`, `WELD_OVER_GALVANIZED_UNMASKED`, or ASTM A385 sealed-cavity `Hazard` as a hard shop-floor stop before cutting or sending frames to the galvanizer.
- On CAD ECO re-imports, review the ECO Rebind banner to confirm any `Ambiguous` symmetric-twin matches rather than manually re-entering joint overrides across a 40-member frame.
- Inspect the inline Pre-Apply Impact Diff (or query `get_synthesis_dag_receipts` and `preview_synthesis_impact_diff` over MCP) to verify exact pierce, hazard, and closure-residual deltas before committing mutations, knowing 1-click Revert restores base solids losslessly.
