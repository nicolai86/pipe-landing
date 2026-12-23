# Inherent-Strain Distortion-Aware Cut Sequencing and Thermal-ALNS

**Status:** Implemented (v1.6 #3)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (flat-sheet nesting and cut sequencing)

## Hook / Angle

Even a "thermally dispersed" flat-sheet nest will still banana-bow long narrow gussets and oil-can thin stainless sheet on the slats. Spreading heat evenly across a plate ignores *which side* of a slender part gets heated first and whether local compressive stress exceeds the plate's unsupported slat-span buckling limit. RotaryCAM v1.6 pairs a 2D plane-stress inherent-strain and Euler-Bryan buckling surrogate with an Adaptive Large Neighborhood Search (ALNS) optimizer that re-sequences clusters of cuts inside exact DAG precedence bounds in milliseconds.

## Outline

### 1. Why Scalar Thermal Dispersion Misses Banana-Bowing and Oil-Canning
- Shortest-rapid sequencing concentrates heat in one corner and warps the skeleton; standard thermal-dispersion Simulated Annealing (SA) spreads cuts apart in space, but treats every part as a featureless point heat source.
- Two physical failure modes still ruin parts on real cutting tables:
  1. **Unilateral banana-bowing:** cutting several adjacent strips sequentially along one side of a slender part (`L / W > 6.0`, such as `12:1` stiffeners or flat bar strips) induces an unbalanced thermal contraction moment that bows the part out of tolerance before its final perimeter cut completes.
  2. **Thin-plate oil-canning:** accumulated compressive thermal stress on thin gauge sheet pops the plate upward between table slats, triggering THC dives on plasma tables or capacitive nozzle collisions on fiber lasers.
- Process-polymorphic heat input models plasma and fiber laser accurately (`q_i = eta_plate * P_src / v_cut`), using `eta_plate = 0.22` for CNC plasma and `0.08` to `0.12` for fiber laser.

### 2. 2D Plane-Stress Inherent-Strain Tendon Model and Euler-Bryan Buckling Surrogate
- **Slenderness detection:** Minimum-area oriented bounding box (OBB) extraction computes part spans `(L_i, W_i)` and unit principal axis `e_i`, activating slender-part guards whenever `L_i / W_i > slender_aspect_threshold` (default `6.0`).
- **Murakawa / Jokiaho tendon moment:** For each slender part, earlier cuts among its top-32 spatial neighbors (`t_j < t_i`) accumulate a signed lateral thermal moment projected onto the transverse normal `n_i = (-e_{i,y}, e_{i,x})`:
  $$M_{\text{asym}, i} = \sum_{t_j < t_i} \ell_{ji} \cdot \Delta T_{j \to i}, \qquad \delta_{\text{bow}, i} = \frac{\alpha_{\text{CTE}} \, |M_{\text{asym}, i}|}{W_i} \cdot \frac{L_i^2}{8}$$
  Alternating cuts across opposite sides (`+n_i` and `-n_i`) cancels `M_asym_i` toward zero instead of letting heat pile up on one flank.
- **Euler-Bryan slat-span buckling:** Local compressive stress `sigma_comp_i = E * alpha_CTE * sum(dT_{j -> i})` is checked against the critical buckling stress across unsupported slat pitch `b_span` (default `75 mm`):
  $$\sigma_{\text{cr}} = \frac{4\pi^2 E}{12(1 - \nu^2)} \left(\frac{t}{b_{\text{span}}}\right)^2$$
- **Alloy-specific elasticity and barrier scaling:**
  - Uses first-principles room-temperature elastic and CTE constants by alloy family: mild steel (`E = 205 GPa`, `alpha = 12.0e-6 /K`), stainless steel (`E = 193 GPa`, `alpha = 17.3e-6 /K`), and aluminum (`E = 69 GPa`, `alpha = 23.1e-6 /K`).
  - Applies a smooth quadratic barrier `max(0, sigma_comp_i / sigma_cr - limit)^2` above `oil_canning_buckling_limit` (default `0.70`).
  - Reference scaling (`0.05 mm` ISO 9013 flatness scale mapped to `50 K` thermal equivalent) keeps `distortion_weight = 1.0` naturally commensurate with thermal energy.

### 3. ALNS Destroy and Repair Inside Exact DAG Precedence Bounds
- Local 1-relocate and Or-opt SA moves get trapped in deep local minima when an entire row of parallel slender strips must be interleaved across opposite sides of a nest at once.
- **Exact feasibility by construction:**
  - Each ALNS macro-perturbation removes `q` nodes (`2 <= q <= min(8, floor(0.15 * n))`) into subset `R`.
  - Nodes in `R` are re-inserted in topological order of the induced subgraph `G[R]` strictly inside exact feasible slot bounds `[L_u, U_u]` derived from `prereqs` and `dependents` (`0 <= L_u <= U_u <= m'`).
  - Hole-before-outer-contour order, drop-order prerequisites, and nested containment trees are guaranteed intact with zero infeasible repair rejections.
- **Adaptive destroy and repair operators:**
  - Three destroy operators (`WorstThermal`, `WorstDistortion`, and `ShawSpatial` with deterministic power-bias `p = 4` via `SplitMix64`) target the worst hot spots, highest bowing/buckling contributors, or spatially clustered strips.
  - Two repair operators (`GreedyMinDelta` and `Regret2`, subsampling `[L_u, U_u]` to at most 16 candidate slots when wide) re-insert parts using adaptive roulette weights (`rho = 0.15`).

### 4. Incremental `O(window * K_32)` Evaluation and Deterministic Runtime Budgets
- Shares `SpatialNeighborIndex` (top-32 spatial neighbors) and `FastExpNegLut` with thermal SA, using zero-allocation visit-stamp scratch buffers for incremental delta evaluation.
- Exact full-energy resync every 32 accepted moves prevents floating-point drift (`|E_inc - E_full| <= 1e-5`).
- Strict performance budget:
  - ALNS macro-moves trigger every 64 Or-opt attempts and share at most 25% of `sa_max_pair_evals`.
  - Default-off (`enable_distortion_alns = false`) incurs `0.0 ms` overhead; enabled runs target `< 15 ms` on 64-part nests and `< 45 ms` on 320-part nests.
  - Pure-Rust implementation with zero `HashMap` or wall-clock nondeterminism delivers bit-identical cut orders across native `x86_64` and `wasm32`.

### 5. Telemetry, WASM-Safe Runtime Invariants, and Shop Controls
- **Data contracts:** `FlatSequenceConfig` and `JointSequenceTelemetry` (hashed into `telemetry_hash_u64`) record `alns_iterations`, `alns_accepted_moves`, `initial_distortion_score`, `final_distortion_score`, `max_banana_bow_mm`, `max_buckling_ratio`, and `slender_part_count`.
- **Four WASM-safe runtime IR invariants** guard every sequenced sheet and feed the diagnostics badge and downloadable IR traces:
  1. `S2_DISTORTION_ALNS_DAG_PRECEDENCE_VIOLATED`: enforces exact prerequisite order (`pos[prereq] < pos[dependent]`).
  2. `S2_DISTORTION_ALNS_NON_MONOTONIC_INCUMBENT`: guarantees the final incumbent never regresses above the initial objective.
  3. `S2_DISTORTION_ALNS_INCREMENTAL_DRIFT`: verifies `|E_inc - E_full| <= 1e-5` across periodic resyncs.
  4. `S2_SLENDER_STRIP_UNBALANCED_HEAT_RISK`: advisory warning when slender-part bow exceeds `1.0 mm` or buckling ratio exceeds the configured limit.
- **Full studio and automation parity:** backed by `⋮` user-preference defaults (`default_enable_distortion_alns`, `default_distortion_weight`, `default_slender_aspect_threshold`, `default_oil_canning_buckling_limit`), Parametric Timeline Undo/Redo, and MCP (`update_flat_sequence_settings`, `get_pack_telemetry`).

## Key Shop-Floor Takeaways
- Enable Distortion-ALNS on nests with long narrow strips (`L / W > 6`), high-CTE stainless or aluminum sheet, or thin gauge plate prone to slat-span oil-canning.
- Inspect `max_banana_bow_mm` and `max_buckling_ratio` in pack telemetry (or via `get_pack_telemetry` over MCP) before posting G-code on tight-tolerance weldments.
- If `S2_SLENDER_STRIP_UNBALANCED_HEAT_RISK` fires even after ALNS optimization, raise `distortion_weight`, widen strip spacing in the nest, or check whether your table slat pitch matches the buckling model.
- Save shop-specific thresholds once via the `⋮` preference menu so every future thin-sheet or strip nest inherits your table's defaults automatically.
