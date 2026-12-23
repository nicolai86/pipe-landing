# Exact MILP and Branch-and-Bound True-Shape Nesting for High-Value Alloys

**Status:** Implemented (v1.6 #9)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Flat-sheet Plasma and Fiber Laser (Pro Shop opt-in solver for exotic alloys and irregular remnants)

## Hook / Angle

Fast heuristic nesters are built for mild steel: when a 4x8 sheet costs a couple hundred dollars, saving 3% utilization is rarely worth waiting 15 seconds. On 316L stainless, Inconel, titanium, AR500, or a tight irregular remnant from the rack, that same 3% to 8% extra skeleton waste can easily cost more than the entire cutting time. RotaryCAM v1.6 adds `NestingStrategy::ExactMilpHybrid`, a pure-Rust, WASM-safe, bit-exact deterministic Branch-and-Bound solver warm-started from Sparrow (`FlatXAxisSweep`) that squeezes provable extra yield out of small high-value nests while guaranteeing strict non-regression over the fast baseline.

## Outline

### 1. Why Heuristic Nesters Leave Exotic Alloy on the Skeleton (and When Exact Search Pays Off)
- Constructive and anytime compaction nesters (like Sparrow `FlatXAxisSweep`) explore local moves quickly, which is ideal for 100-part mild-steel batches and incurs `0.0 ms` overhead when exact search is disabled.
- On compact, high-value nests (`<= 16` parts by default via `DEFAULT_MILP_MAX_PARTS`, hard-capped at `32`) or guillotine-remnant subproblems, global combinatorial interactions are often missed by greedy placement orderings:
  - Interlocking L-brackets or C-channels where rotating one piece `180 deg` frees enough interior pocket for a pair of gussets.
  - Paired right-triangle brackets where opposing hypotenuses collapse strip length by an entire part width.
- `ExactMilpHybrid` stays strictly opt-in: jobs exceeding `max_parts_threshold` (or cancelled mid-run) automatically fall back to Sparrow (`fallback_to_sparrow = true`) so large production batches never stall.

### 2. Warm-Start Incumbent and Strict Non-Regression Contract
- Every `ExactMilpHybrid` run starts with a deterministic Sparrow pass (`deterministic_fixed_budget = true`) to establish a verified incumbent `LayoutScore`:
  - `placed_count`, `placed_area`, `consumed_area`, `envelope_area`, and `utilization`.
- Candidate solutions from the search tree are materialized back into `NestOutput` placements and re-scored against the exact same sheet boundary, voids, and polygon evaluator before replacing the incumbent.
- Strict non-regression (`INV_V16_MILP_NON_REGRESSION`) enforces:
  - `final_placed_count >= incumbent_placed_count`
  - `final_utilization >= incumbent_utilization - 1e-12` (when placement counts tie)
  - Strict improvement requires beating `utilization` by `UTIL_IMPROVE_EPS = 1e-9` (with `placed_area >= other.placed_area - 1e-6`), or tying utilization while shrinking `envelope_area` by at least `1e-3 mm^2` to leave a cleaner, more reusable offcut.

### 3. Exact NFP-Slice Tangent Anchors, Edge Margins, and Concave Remnants
- Instead of rasterizing parts onto a coarse pixel grid (which either misses tight fits or explodes the branching factor), the solver generates exact candidate placements from No-Fit Polygon (NFP) horizontal and vertical slices (`merged_forbidden_x` and `merged_forbidden_y`).
- Slice lines are seeded from placed obstacle bounding boxes (`opos.x`, `opos.x + ow + gap`, `opos.x - w - gap`, and the Y equivalents), static voids, fixed obstacles, and concave remnant corners (`corner_x_seeds` and `corner_y_seeds`), then deduplicated within `0.1 mm` (`ANCHOR_DEDUP_MM`).
- Every candidate placement is verified against exact polygon-vs-polygon clearance (`polygons_overlap` with `gap`), sheet bounds (`COORD_EPS = 1e-4 mm`), and irregular remnant containment (`SheetBoundary::contains_polygon`).
- **Edge-margin failure mode on irregular remnants:** When `sheet_edge_margin_mm > 0`, the solver erodes irregular remnant boundaries inward via miter-clamped CCW polygon offsetting (`4x` miter limit) and dilates voids and fixed obstacles outward, backed by a per-placement `boundary_margin_guard`. If inward erosion collapses the remnant to zero usable area, the solver returns a clear diagnostic rather than silently placing parts outside the margin.

### 4. Dual-Bound Pruning, Symmetry Breaking, and Grain-Locked Orientations
- **Equivalence-class symmetry breaking:** Identical pieces sharing `(polygon_shape_key, allow_rotation, allow_mirror, grain_tag, grain_angle)` collapse into a single equivalence class so DFS never wastes nodes exploring duplicate permutations of identical copies.
- **Grain and shape-aware orientation pruning:** Respects `GrainConstraint` (`Free`, `ParallelToX`, `ParallelToY`, `FixedAngleDeg`, `FixedSingleAngleDeg` within `0.5 deg`), reduces circular parts to 1 orientation and rectangles modulo `180 deg` (capped at 8 discrete rotations), and enables mirroring only for asymmetric non-rectangular, non-circular profiles.
- **Remaining-area upper bound:** Greedily packs the smallest unplaced piece areas into `free_area = usable_sheet_area - placed_area`; if `placed_count + max_add < best_score.placed_count`, the subtree is pruned immediately.
- **Guillotine strip-length lower bound:** Once all `n` pieces fit in the incumbent, the solver computes:
  $$lb_{\max x} = \max\left(x_{\text{cur}}, \max_{i \in R} w_{\min,i}, \frac{A_{\text{total}}}{W_{\text{sheet}}}\right), \quad lb_{\max y} = \max\left(y_{\text{cur}}, \max_{i \in R} h_{\min,i}, \frac{A_{\text{total}}}{L_{\text{sheet}}}\right)$$
  and prunes any branch whose `MinimizeStripLength` or `AutoSheetRemnant` lower-bound consumed area cannot beat `best_score.consumed_area` (with `lb_env` tie-breaking).
- **Controlled branching width and depth:** Candidate anchors are ranked by `(consumed_area, envelope_area, x, y, variant_idx)` and capped at `max_candidates_per_branch` (default `8`, clamped `1..=32`). Piece-order branching runs to full depth for `<= 6` parts, depth `3` for `<= 10` parts, and depth `2` above `10` parts to keep search trees responsive.

### 5. Bit-Exact Determinism Without Wall-Clock Branching
- Wall-clock `Instant::now()` timeouts inside a Branch-and-Bound loop create flaky nests that vary between a fast workstation and a shop-floor laptop (and fail on WASM targets).
- `MilpNestConfig` maps the logical budget (`DEFAULT_MILP_BUDGET_SEC = 15.0 s`) deterministically to a node-expansion cap (`1,600 nodes/sec`, clamped to `1..=200,000` nodes, or an explicit `max_nodes_override`), paired with cooperative `AtomicU8` cancellation and zero `unsafe` Rust.
- `MilpNestTelemetry` exposes `nodes_explored`, `nodes_pruned`, `incumbent_utilization`, `final_utilization`, `improved_over_warm_start`, `fallback_to_sparrow`, and `converged_optimal` (true only when DFS completes without hitting the node cap, candidate truncation, or piece-branching depth limit).

### 6. Shop-Floor Controls, Preferences, and Zero-Dependency WASM Parity
- Operators can switch between `FlatXAxisSweep` and `ExactMilpHybrid` per job or persist shop-wide defaults via the right-hand `⋮` UserPreferences menu (`default_milp_nesting_strategy`, `default_milp_nesting_budget_sec`, `default_milp_max_parts_threshold`).
- Because `rotary-nester-core/src/milp/` has zero native C/C++ solver dependencies (no HiGHS, CBC, or GLPK FFI), the exact same bit-exact layout runs identically in desktop studio, server gRPC workers, and browser WASM previews.

## Key Shop-Floor Takeaways
- Reserve `ExactMilpHybrid` for high-cost alloys (stainless, titanium, duplex, AR plate) and irregular rack remnants where recovering a single extra part or a cleaner guillotine offcut pays for the search budget immediately.
- Keep `default_milp_max_parts_threshold` near `16` (and leave `FlatXAxisSweep` as the default for high-count mild-steel batches) so routine production nesting stays instantaneous.
- Set `GrainConstraint` (brushed stainless grain or bend-line orientation) and part mirror flags explicitly before running exact search: tighter orientation constraints shrink the branch factor and let the solver prove optimality (`converged_optimal = true`) faster.
- Check `improved_over_warm_start` and `final_utilization` in the nest telemetry: thanks to strict non-regression, turning on `ExactMilpHybrid` can never produce a worse sheet than Sparrow.
