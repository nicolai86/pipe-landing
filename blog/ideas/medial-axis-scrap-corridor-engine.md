# 2D Medial-Axis and Voronoi Scrap-Corridor Engine for Dense Plasma and Fiber Laser Nests

**Status:** Implemented (v1.6 #4)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (flat-sheet nested layouts)

## Hook / Angle

On a tightly packed plate nest, almost every cutting failure happens in the scrap between parts: a pierce blows molten dross onto a neighbor, a 4 mm web melts into a glowing slag bridge, a skeleton chop nicks a finished flange, or a chain bridge clips an intervening bracket. Traditional CAM tackles each of these with separate brute-force grid heuristics and $O(m^2)$ pairwise checks. RotaryCAM v1.6 replaces that patchwork with a single pure-Rust, WASM-safe $O(n \log n)$ 2D Medial-Axis / Voronoi scrap-corridor engine that maps the exact clearance topology of the entire sheet in under 4 ms.

## Outline

### 1. Why Grid Heuristics and Pairwise Web Checks Fail on Dense Nests
- Perimeter grid sampling around individual parts misses deep diagonal scrap pockets and fails to find the widest available pierce room when parts nest tightly.
- Pairwise narrow-web burn-through checks scale as $O(m^2)$ with contour count and miss three-way junctions where multiple parts pinch a shared scrap island.
- Separate heuristic passes disagree on local clearance: a lead-in planner, a skeleton chopper, and a chain-bridge router each compute ad-hoc distances with inconsistent tolerances.
- Reframing the scrap skeleton as a single 2D geometric domain, $\Omega = \text{SheetBoundary} \setminus \bigcup P_i \setminus \bigcup V_j$, lets every downstream planner query one unified mathematical structure.

### 2. Exact-Predicate CDT and Medial-Axis Graph Extraction
- Boundary preprocessing normalizes the outer sheet ring (CCW, canonical `SHEET_BOUNDARY_SITE`) and nested part/void obstacles (CW, indexed `0..N-1`) with $10^{-6}\text{ mm}$ snap-rounding deduplication (`SNAP_DEDUP_TOL_MM`) and adaptive chord subdivision (`DEFAULT_CHORD_TOL_MM = 0.05 mm`, budgeted at `SUBDIV_TARGET_VERTICES = 2,048` so 100-part nests build in under 4 ms).
- Pure-Rust, zero-`unsafe`, deterministic $O(n \log n)$ Constrained Delaunay Triangulation (CDT) built on Shewchuk adaptive exact predicates (`orient2d_exact` and `incircle2d_exact`) with Simulation of Simplicity (SoS) tie-breaking by canonical `u32` vertex index.
- Why exact predicates and SoS matter on real shop nests: rectangular plate arrays (collinear vertices) and circular bolt-hole patterns (co-circular vertices) routinely crash, loop, or flip edges in naive floating-point triangulators.
- Extracts the interior Chordal / Medial Axis graph $M(\Omega) = (V_M, E_M)$ where each `MedialVertex` stores its exact clearance radius $r(v_\Delta)$ and opposing wall bisector pair `(site_a, site_b)` (`wall_point_a`, `wall_point_b`), and each `MedialEdge` records its bottleneck clearance $r_{\min}(e)$ and bottleneck position.
- Prunes spurious boundary-corner hairs below `HAIR_PRUNE_EPS_MM = 0.05 mm` and caps graph size at `MAX_MEDIAL_VERTICES = 65,536` to bound memory and runtime on adversarial nests.

### 3. Sub-Millisecond Queries and Data Contracts (`MedialAxisDomain`)
- `MedialAxisDomain` wraps `MedialVoronoiGraph` with three `CsrSpatialGrid2D` indices (boundary segments, interior CDT triangles, and medial vertices) for $O(1)$ amortized point clearance queries.
- Enforces a strict geometric fidelity contract (`|r_medial - d_exact| <= 0.05 mm`) between the medial clearance radius and exact Euclidean distance to $\partial\Omega$.
- Structured query contracts shared identically across native backend and browser WASM:
  - `query_clearance(pt) -> ClearanceQueryResult` (exact clearance, nearest site, nearest wall point, and nearest medial vertex)
  - `widest_corridor_anchor_near(part_site, min_radius_mm) -> Vec<MedialCorridorSeed>`
  - `detect_narrow_webs(min_web_width_mm) -> Vec<NarrowWebBottleneck>` (full web width $2 \times r_{\min}$ plus both opposing wall contact points)
  - `shortest_corridor_path(start, goal, min_radius_mm) -> Option<Vec<[f64; 2]>>`
  - `skeleton_spine_chops(max_piece_mm, min_clearance_mm) -> Vec<MedialChopCandidate>`

### 4. Five Shop-Floor Integration Seams Powered by One Graph
- **Widest-Corridor Lead-In Seeding (`scrap_pocket_corridor.rs`):** Seeds `FlatScrapPocketLeadPlanner` with `widest_corridor_anchor_near` before falling back to perimeter grid sampling, placing pierces at the center of the largest available scrap pocket to keep blowback off neighboring edges.
- **Process-Aware Narrow-Web Guardrails (`stage2_guardrail`):** Replaces $O(m^2)$ pairwise checks with a single $O(n \log n)$ `detect_narrow_webs` pass that flags fragile scrap webs narrower than plasma or fiber-laser burn-through floors.
- **Medial-Spine Skeleton Chops (`skeleton_chop.rs`):** Places skeleton chop cuts perpendicular to long medial spines at pinch-points (`skeleton_spine_chops`) with guaranteed $c_{\text{body}}$ clearance from every adjacent part wall, cutting heavy plate skeletons into manageable drops without nicking finished parts.
- **Obstacle-Free Chain Bridges (`chain_bridge/`):** Uses `shortest_corridor_path` and bisector wall pairs `(site_a, site_b)` to route multi-segment chain bridges cleanly through open scrap corridors around intervening parts.
- **Interactive Nesting Canvas Overlays (`hazard_scene_corridor.rs`):** Lazily caches per-sheet `MedialAxisDomain` in WASM to render narrow-web burn-through overlays and widest-corridor pierce hints live in the browser.

### 5. Runtime IR Invariants, Fuzz Oracles, Preferences, and MCP Control
- Three WASM-safe runtime IR invariants (`invariants_v16_medial_axis.rs`) audit every compiled sheet within `MEDIAL_CLEARANCE_TOL_MM = 0.05 mm`:
  1. `S2_MEDIAL_CORRIDOR_PIERCE_CLEARANCE_VIOLATION` (pierce clearance below required margin)
  2. `S2_MEDIAL_NARROW_WEB_BURN_THROUGH` (advisory warning when scrap web width drops below the configured burn-through floor)
  3. `S2_MEDIAL_CHOP_CLEARANCE_VIOLATION` (skeleton chop closer than required $c_{\text{body}}$ part clearance)
- Fuzz oracle `w79_medial_axis_clearance.py` continuously tests collinear rectangular grids, co-circular hole clusters, and nested L-brackets to verify exact Euclidean wall clearance and zero triangulation degeneracies.
- Operators configure persistent defaults via the 3-dot Preferences menu (`default_enable_medial_corridor_engine`, `default_narrow_web_burn_warning_mm`, `default_medial_skeleton_chop_enabled`), with full Parametric Timeline Undo/Redo (`update_flat_sequence_settings`) and MCP sheet inspection (`inspect_sheet_scrap_corridors`).

### 6. Failure Modes Eliminated and Deterministic Cross-Target Parity
- **Collinear and co-circular triangulation crashes:** Eliminated by exact Shewchuk predicates plus canonical `u32` Simulation of Simplicity tie-breaking, preventing infinite flip loops on tiled rectangles and bolt-circle patterns.
- **Unbounded hair explosion on curved arcs:** Eliminated by `SNAP_DEDUP_TOL_MM = 1e-6 mm`, `HAIR_PRUNE_EPS_MM = 0.05 mm`, and the hard `MAX_MEDIAL_VERTICES = 65,536` cap.
- **Backend vs. browser preview drift:** Because `rotary-geom-core` uses `libm`, `BTreeMap`, and zero `unsafe` or floating-point hash maps, the Interactive Nesting Canvas WASM overlay and the compiled G-code planner agree bit-for-bit on every bottleneck and pierce anchor.
- **End-to-end behavioral verification:** `v16_medial_corridor.spec.mjs` proves narrow-web warnings, compiled G-code pierce and chop relocation, 3-dot preference persistence across reload, and Timeline Undo/Redo with zero runtime errors.

## Key Shop-Floor Takeaways
- Let the medial-corridor engine seed pierces on dense plasma and fiber-laser nests so pierce craters and molten spatter land in the widest scrap pocket rather than on an adjacent finished edge.
- Set `default_narrow_web_burn_warning_mm` to match your plate thickness and process kerf so fragile scrap webs are flagged on the Interactive Nesting Canvas before cutting.
- Enable medial skeleton chops (`default_medial_skeleton_chop_enabled`) on heavy plate runs to section the scrap skeleton along safe medial pinch-points with guaranteed part clearance.
- Use `inspect_sheet_scrap_corridors` in MCP or the canvas hazard overlay to verify bottleneck widths and pierce clearances before releasing G-code to the table.
