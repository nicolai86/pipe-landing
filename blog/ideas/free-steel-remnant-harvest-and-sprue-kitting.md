# Free-Steel Remnant Harvest, Void Edge-Starts, and Breakaway Sprue Kitting

**Status:** Implemented (v1.8 #2)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (100% offline/local-first; no waterjet, oxy-fuel, or milling)

## Hook / Angle

Every nested plate leaves money in the waterbed: large interior cutouts drop straight into the scrap bin, small brackets tip between slats, plasma consumables burn out on unnecessary pierces, and half-cut remnants go unlogged because nobody wants to re-photograph a skeleton between jobs. RotaryCAM v1.8 turns dead skeleton voids into `$0.00`-billed shop stock and QA coupons, replaces pierces with cold-IHS-protected void edge-starts, bridges small parts into slat-safe breakaway sprue trees, and depletes digital-twin remnants automatically with full heat-lot traceability.

## Outline

### 1. Unconditional 4-Stage Matryoshka Containment and `$0.00` Quote Isolation
- When shop-stock staples (gussets, weld tabs, washers) or 1-click True-Hole/kerf proof coupons nest inside a host part's interior cutout, cutting the host cutout first drops the steel out from under the nested child and ruins both parts.
- `FlatContainmentSequencer` enforces an unconditional 4-stage topological partial order across the containment DAG:
  $$\text{Child Inner} \prec \text{Child Outer} \prec \text{Host Enclosing Cutout} \prec \text{Host Outer}$$
  keeping the interior drop rigidly tethered to the skeleton until every child contour completes.
- Failure mode guard: any host cutout or outer contour scheduled ahead of a nested child immediately trips `INV_V18_MATRYOSHKA_HOST_CUT_BEFORE_CHILD`.
- Every packed instance carries a typed `PackItemOrigin` (`CustomerOrder`, `ShopStockFiller`, or `QaProofCoupon`).
- Financial and paperwork isolation: `ShopStockFiller` and `QaProofCoupon` items contribute an exact `$0.00` delta to customer Quote, BOM, and Batch-Cost totals (`INV_V18_FILLER_CUSTOMER_QUOTE_LEAK`) and print in a separate `STK-` / `QA-` Traveler PDF footer table instead of the customer packing list.

### 2. Plasma-Safe Void Edge-Starts with Two-Tier Cold-IHS Clearance
- Starting a plasma cut from an existing void rim eliminates pierce dross and extends electrode and nozzle life.
- Process fence: void edge-starts default strictly to `PlasmaOnly` (`default_void_edge_start_process_scope = "plasma_only"`), leaving fiber laser on pierce-on-material unless explicitly overridden.
- Pilot-arc straddle is capped at `<= 0.5 mm` (`default_void_edge_start_straddle_mm`) to prevent lost-arc flameouts on the rim, and candidate voids must clear an inscribed diameter gate:
  $$D_{\text{void}} \ge \max(0.5\,D_{\text{shield\_cap}} + 4\text{ mm},\; 16\text{ mm})$$
- Cold-IHS touch-off probe points are placed on solid plate with two-tier clearance:
  $$R_{\text{ihs\_foot}} \ge \max(\text{edge\_start\_ihs\_inset},\; 0.25\,D_{\text{shield\_cap}},\; 5.0\text{ mm})$$
  verified against both the target void and every previously cut hole or void so the ohmic/float shield cap never drops into an open cutout (`INV_V18_VOID_EDGE_START_IHS_CLEARANCE`).
- An explicit ATHC rim lock holds torch height across the void-rim entry transition until full kerf engagement is established on solid steel.

### 3. Breakaway Sprue Trees: Thermal Neck Physics and Slat-Span Stability
- Small subassembly parts that would otherwise tip between slats or scatter in the slag tray are bridged into snap-apart kits using `minimum_physical_bridge_width_for_process` (process- and kerf-derived rather than magic constants).
- Thickness clamp: breakaway sprue generation is restricted strictly to `t <= 6.0 mm` (`default_sprue_tree_max_thickness_mm`) because thicker plate cannot be hand-snapped safely without grinding.
- Thin-sheet thermal protection: on return rails (`t <= 4.0 mm` with revisit interval `dt < 2.5 s`), the planner widens the sprue neck proportionally to transient HAZ heat diffusion and locks ATHC across the narrow bridge so arc-voltage spikes do not dive the torch.
- Native containment scheduling: each kit is scheduled as an atomic `ContainmentWorkUnitKind::SprueTreeCluster` inside `FlatContainmentSequencer` (never deferred to sheet-end) so Matryoshka ordering and thermal distribution stay unified.
- Slat-tipping prevention: every cluster is validated against `machine_slat_normal` span `>= 2.2 * p_slat` (`default_sprue_tree_slat_span_ratio`) and center-of-mass (CoM) support-hull margin `>= +5.0 mm` (`default_sprue_tree_com_margin_mm`), enforced by `INV_V18_SPRUE_TREE_SLAT_AND_THICKNESS`.

### 4. Zero-Rephoto Remnant Depletion with Mid-Sheet Truncation
- Surviving remnant polygons are computed in canonical sheet coordinates (pre-`PlateSkew`, post-`SlatShift`) by Boolean-subtracting both placed closed part polygons and all open cutting strokes (`skeleton_chop`, `guillotine`, `manual_scrap_cuts`, and lead-in kerf corridors via `stroke_open_path`), guarded by `INV_V18_REMNANT_DEPLETION_STROKE_SUBTRACTION`.
- Dry-run safety: remnants never deplete on preview or G-code export. Depletion runs strictly on explicit operator `"Mark Sheet Cut & Deplete Remnant"` or `rotary-agent` completion telemetry.
- Mid-sheet abort recovery: when a job stops early, cut-index truncation subtracts only completed cuts so all uncut plate regions remain intact in remnant inventory.
- Idempotency and traceability: SQLite `_txlock=immediate` keyed by `(session_id, sheet_index, layout_revision, gcode_sha256, parent_remnant_id)` blocks duplicate depletion on retries, and every surviving child remnant inherits parent `heat_lot` and `mtr_cert_id` automatically (`default_remnant_deplete_inherit_mtr = true`).

### 5. Runtime IR Invariants, Parametric Timeline Parity, and MCP Automation
- Five WASM-safe runtime IR invariants (`invariants_v18_free_steel.rs`) verify containment ordering, `$0.00` quote isolation, void IHS clearance, sprue thickness/slat geometry, and stroke subtraction on every compiled program, backed by fuzz oracle `w94_free_steel_depletion_and_sprue.py`.
- All ten settings (`UserPreferences` proto tags `395..=404`) expose the right-hand `⋮` default menu and record deterministic Parametric Timeline operations (`#94` `ApplyFreeSteelFillersAndSprueTrees`, `#95` `DepleteRemnantFromCutExecution`) for full Undo/Redo.
- Shop automation stays at parity through `rotarycam-mcp` tools (`harvest_free_steel_fillers`, `configure_sprue_tree_kit`, `deplete_remnant_from_sheet`) without touching the UI.

## Key Shop-Floor Takeaways
- Turn on free-steel harvesting for recurring shop staples (gussets, weld tabs, washers) and 1-click True-Hole proof coupons; customer quotes and packing lists stay untouched at `$0.00` delta while `STK-` and `QA-` items track cleanly in the Traveler footer.
- Keep void edge-starts scoped to `plasma_only` with `straddle <= 0.5 mm` and `ihs_inset >= 5.0 mm` to cut consumable wear without risking ohmic cap crashes into prior holes.
- Use breakaway sprue trees on `<= 6.0 mm` sheet when cutting small brackets so entire subassembly kits span at least `2.2` slat pitches with `>= +5.0 mm` CoM margin and lift off the table in one piece.
- Deplete remnants only after real cutting via `"Mark Sheet Cut & Deplete Remnant"` or `rotary-agent` telemetry so partial runs truncate cleanly and surviving drops keep their parent heat-lot and MTR certificate IDs.
