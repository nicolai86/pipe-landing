# Flange Two-Holing Clock Angles and Pipe-End Witness Scribing

**Status:** Implemented (v1.6 #13)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (pneumatic scribe, laser etch, or low-amp plasma marking via shared marking mode `155`; no oxy-fuel, waterjet, milling, or CAD plugins)

## Hook / Angle

Fitters still burn hours with spirit levels, wrap-arounds, and soapstone trying to "two-hole" flanges onto cut pipe spools, only to discover after tacking that a double-flanged spool is mirrored end-to-end, a vertical riser had no valid "top" datum, or a slip-on hub swallowed the chalk mark. RotaryCAM v1.6 #13 reads bolt-circle geometry directly from both cuttable plate flanges and read-only forged STEP hardware, solves clock angles in a single chirality-safe pipe frame, and scribes weld-clear witness ticks and insertion stops straight onto the pipe during CNC cutting.

## Outline

### 1. Dual-Source Bolt-Circle Detection and Anti-Aliasing (`flange_clock.rs`)
- Inspects both cuttable flat plate flanges (user-modeled or v1.6 #12 generated rings) and read-only `ReferenceHardware` forged ASME/AWWA flanges (`WN`, `SO`, `SW`, `BL`) imported inside STEP assemblies so forged hardware drives pipe-end scribing without itself being cut.
- Extracts cylindrical through-hole faces whose axes align with the mating flange normal (`|a_i · n| > cos 1.5 deg`) and whose centers share a common bolt-circle radius `R_BCD` within `+-0.25 mm`.
- Applies a mandatory two-stage anti-aliasing gate to defeat dowel-pin `K = 2N` aliasing:
  1. **Strict Full-Ring Occupancy (`ring.len() == k`):** Accepts a candidate bolt circle of count `k >= 4` only when every slot `theta_0 + j * (2*pi / k)` is occupied by a distinct through-hole within `+-0.5 deg` and `ring.len() == k`. Without this gate, an 8-bolt flange with one locating dowel pin halfway between two bolts aliases to `K = 16` and miscomputes `theta_2H = 11.25 deg` instead of `22.5 deg`.
  2. **Catalog Cross-Check:** Matches `(k, 2*R_BCD, d_hole)` within `+-0.5 mm` against the offline `piping_catalog` (`asme_b16_5`, `asme_b16_47`, `awwa_c207`) to distinguish `CatalogMatch(Standard, NPS, Class)` from `CustomBoltCircle`.
- Computes the two-holing datum `theta_2H = 180 deg / N` and signed clock deviation:
  $$\Delta\theta_{\text{clk}} = \operatorname{wrap}\!\left(\theta_{\text{first\_bolt}} - \theta_{2H},\; \frac{360^\circ}{N}\right) \in \left(-\frac{180^\circ}{N},\; +\frac{180^\circ}{N}\right]$$
- Classifies each flange end as `TwoHoled` (`|delta_theta_clk| <= 0.5 deg` default) or `ClockedOffTwoHole { delta_deg }` (a valid, intentional clocked orientation that never raises an error), and emits a `NON_QUAD_BOLT_COUNT` advisory when `N mod 4 != 0` (such as 6-bolt or 10-bolt rings that cannot straddle both vertical and horizontal centerlines).

### 2. Chirality-Safe `StockFrame` Projection and Vertical Riser Singularity Guard
- Projecting bolt angles onto local outward end-face normals flips the sign of `delta_theta_clk` between the `+X` and `-X` ends of a double-flanged spool. RotaryCAM eliminates mirror inversion by projecting every bolt center and reference vector into the pipe's single canonical right-handed `StockFrame` `(x_stock, y_stock, z_stock)`.
- Projects the world reference vector `v_ref` (default Gravity Up `+Z_world`) perpendicular to the pipe axis `x_stock`:
  $$\mathbf{v}_\perp = \mathbf{v}_{\text{ref}} - (\mathbf{v}_{\text{ref}} \cdot \hat{\mathbf{x}}_{\text{stock}})\,\hat{\mathbf{x}}_{\text{stock}}$$
  and derives rotary chuck angle `A_datum = atan2(v_perp · z_stock, v_perp · y_stock)` using the exact same `atan2` basis as every bolt center.
- **Vertical Riser Singularity Guard:** When a pipe is vertical or within 3 degrees of vertical (`||v_perp|| < sin 3 deg`, roughly `0.05234`), Gravity Up is nearly collinear with `x_stock` and `atan2` loses numerical stability. RotaryCAM automatically switches `v_ref` to Plant North (`+Y_world`), records `DatumBasis::PlantNorthRiser`, and changes the scribed callout from `TOP 2H` to `N / 2H` (or `N CLK +-XX.X` when intentionally clocked).

### 3. End-Kind-Aware Axial Setback and Insertion-Depth Stop Scribing
- Witness ticks must survive beveling, welding, and slip-on hub fit-up. Axial setback `x_setback` inward from the pipe end adapts automatically to `FlangeEndKind`:
  - **Slip-On (`SO`) and Socket-Weld (`SW`):** `x_setback = delta_insert + min(1.4 * t_pipe, t_hub) + s_user` (default `s_user = 15.0 mm`), plus an optional transverse circumferential insertion-depth stop ring at `x = delta_insert` (default `t_pipe + 1.6 mm` for `SO`, or ASME B16.11 socket depth minus `1.6 mm` expansion gap for `SW`).
  - **Weld-Neck (`WN`) and Butt-Weld:** `x_setback = t_pipe * tan(beta) + c_cap + s_user`, clearing the bevel shoulder plus a `4.0 mm` weld cap and user setback.
  - **Plate Ring / Custom:** Uses the `SO` formula when the bore slips over the pipe OD, and the `WN` formula otherwise.

### 4. Concrete `GeometricFeature` Materialization for 1D Stick-Nest Flip Invariance
- Reuses `witness_marks`, `stick_font.rs`, and the existing marking mode (`default_tube_mark_scribe_mode = 155`) to materialize axial datum ticks, optional `90/180/270 deg` quadrant ticks, `SO`/`SW` insertion stop rings, and single-stroke callouts (`TOP 2H`, `N / 2H`, `TOP CLK +12.5`, `TOP CLK -7.0`) directly as concrete `GeometricFeature` entries inside `stock.features` in canonical `StockFrame` coordinates.
- Downstream 1D rotary stick nesting (`pack_build.rs`, `tube_stick_nester.rs`, and `0/180 deg` auto-flip) transforms `stock.features` rigidly as part of the pipe body. Because witness geometry lives inside `stock.features` instead of being re-derived post-nest, every flipped or rolled spool keeps exact rotational and axial alignment with zero drift.

### 5. Runtime IR Invariants, Preferences, Timeline, and MCP Parity
- Four WASM-safe runtime IR invariants (`invariants_v16_flange_clock.rs`) verify every compiled program while preserving zero false positives on intentionally clocked flanges:
  - `INV_V16_FLANGE_CLOCK_ALIASING_OCCUPANCY`: rejects bolt circles violating strict `ring.len() == k` occupancy.
  - `INV_V16_FLANGE_CLOCK_RISER_SINGULARITY_FALLBACK`: ensures vertical risers (`||v_perp|| < sin 3 deg`) switch cleanly to Plant North (`N / 2H`).
  - `INV_V16_FLANGE_WITNESS_SETBACK_COLLIDES_WELD_ZONE`: flags any tick encroaching on the `SO`/`SW` hub+fillet or `WN` bevel+cap exclusion zone.
  - `INV_V16_FLANGE_WITNESS_NEST_TRANSFORM_DRIFT`: fails if post-nest tick angle deviates from the transformed flange datum by more than `0.1 deg`.
- Service and UI contract:
  - Rust RPCs (`InspectFlangeTwoHoling`, `ConfigureFlangeWitnessScribing`) and Go handlers accept locale-safe decimal inputs (supporting both comma and dot separators) and emit `HX-Trigger: rotaryTimelineUpdated`.
  - Five `UserPreferences` defaults (`proto` tags `307..=311`) persist shop standards via the `⋮` preferences menu:
    - `default_flange_witness_scribing_enabled` (`true`)
    - `default_flange_two_hole_tolerance_deg` (`0.5`)
    - `default_flange_witness_user_setback_mm` (`15.0`)
    - `default_flange_witness_quadrant_ticks` (`true`)
    - `default_flange_so_insertion_stop_scribe` (`true`)
  - Every configuration change records Parametric Timeline Op `#76` (`ConfigureFlangeTwoHolingScribe`) for deterministic Undo/Redo, mirrored 1:1 in MCP (`inspect_flange_two_holing`, `configure_flange_witness_scribing`).
- End-to-end verification (`w84_flange_two_holing_scribing.py` fuzz oracle and Playwright behavioral E2E) validates identical `+X`/`-X` chirality on double-flanged spools, vertical riser `N / 2H` switching, 8-bolt plus dowel-pin anti-aliasing, intentional `+15 deg` clocking (`TOP CLK +15.0`) with zero IR errors, and `180 deg` stick-nest flip alignment in compiled G-code.

## Key Shop-Floor Takeaways
- Import complete STEP spool assemblies including forged `ReferenceHardware` flanges so RotaryCAM can auto-detect two-holing and scribe mating pipe ends without attempting to cut the forged flanges.
- Enable `default_flange_so_insertion_stop_scribe` on slip-on and socket-weld spools so fitters get both the rotational clock tick and the exact axial setback stop ring in one machine cycle.
- Look for `N / 2H` callouts on vertical risers and `TOP CLK +-XX.X` on intentionally rotated flanges; both are first-class datums backed by runtime invariants rather than error states.
- Tune `default_flange_witness_user_setback_mm` (default `15.0 mm`) and `default_flange_two_hole_tolerance_deg` (default `0.5 deg`) in Preferences, or automate spool inspection via MCP with full Parametric Timeline Undo/Redo.
