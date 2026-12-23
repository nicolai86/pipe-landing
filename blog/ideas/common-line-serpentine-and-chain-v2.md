# Blog Post Ideas: Flat Containment-Forest Sequencing, Linked/Serpentine Corner Loops, and Cut-Graph v2 (`v1.3` #13)

> **Target Audiences:** Flat-sheet plasma operators, nesting programmers, consumables-cost optimizers, and algorithmic geometry / graph engineers.
> **Core Engineering Narrative:** Adding an all-pairs Matryoshka containment-forest sequencer with Clark-Evans adaptive routing, continuous entry-point search with hysteresis, and a shared `FlatPackCornerLoopSafetyContext` extending exterior corner looping and baked `ATHCLockWindow` THC locks across common-line, linked chain-bridge, and serpentine cut graphs.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Cut Nested Parts Inside Scrap Windows Without Moving Steel, and Keep Sharp Outer Corners Crisp"

### Hook
Ever watched a torch sever a big frame cutout while two small gussets nested inside its window were still uncut? The frame drops slightly, those inside parts tip onto a slat, and your next pierce ruins two good blanks. Meanwhile, rapid traverses zigzag across the sheet and sharp exterior corners round off because THC dives as the torch slows down.

### Key Points
- **Parts inside cutouts always finish first:** The containment-forest sequencer handles true multi-level Matryoshka nesting (small brackets nested inside windows of larger parts nested inside a bigger frame) so every interior child cuts before its enclosing host separates from the skeleton.
- **Less wasted air travel between clusters:** Continuous entry-point search starts each closed outer loop and chain-bridge root near where the torch just finished (only shifting when it saves at least `0.5 mm` default hysteresis), trimming unnecessary rapid moves across big plates.
- **Exterior corner loops on linked and serpentine nests:** Extend crisp exterior corner loops beyond basic common-line cuts into linked chain-bridge and serpentine outers, keeping sharp corners square without cutting into neighboring parts, sheet edges, or bridge rails.
- **THC locks cleanly through every corner loop:** Baked `ATHCLockWindow` spans lock torch height control across loop entry and exit (`±2k`), preventing tip dives when the torch decelerates around a loop and keeping default-off compatibility untouched when you do not need it.

### Visual / Demo Assets
- Nested sheet screenshot showing a multi-level Matryoshka cutout with cut-order numbering proving inner child parts cut strictly before the enclosing host.
- Before/after rapid-traverse path comparison overlay reporting `rapidSavingsPct` and `exteriorCornerLoopsApplied` from `flatCutGraphTelemetry`.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "All-Pairs Containment Forests, Clark-Evans Adaptive Routing, and Unified Corner-Loop Safety Across Mixed Cut Graphs"

### Hook
Naive index-order containment assumptions (`idx_p > idx_c` in `cutout_bridge.rs`) break the moment common-line clusters, chain-bridge groups, serpentine runners, and single-part multi-level cutouts share one sheet. Building Cut-Graph v2 means unifying precedence graphs, spatial dispersion metrics, and corner-loop collision clearances under one deterministic abstraction.

### Key Points
- **All-pairs containment forest with Kahn cycle certification:** `flat_pack/containment_sequencer.rs` (`< 5 ms` for 100 parts) evaluates true all-pairs `(i, j)` host-child containment across every work unit, rejects geometric cycles explicitly via Kahn's algorithm (`Err(CamError::InvalidGeometry)`), dispatches via an `$O(1)$-amortized` `ready_set`, and integrates `TipUpHazardZone` penalties.
- **Clark-Evans `R` dispersion with degenerate-shape guards:** Using `rotary_geom_core::hull::{convex_hull_2d, min_area_obb_spans}`, the sequencer computes nearest-neighbor dispersion `R` (with explicit guards for concentric nests and elongated 1D strips where `major/minor > 8.0`) to tune piecewise-linear adaptive routing weights.
- **Shared `FlatPackCornerLoopSafetyContext` across 4 emitters:** `flat_pack/corner_loop_safety.rs` enforces sibling clearance (`>= 0.5k - 0.05`), sheet bounds, committed open-kerf and T-junction exclusions, bridge-rail/serpentine-runner integrity, and chirality uniformly across `pack_geometry.rs`, `cluster_solver.rs`, `chain_bridge/tree_walk.rs`, and `serpentine.rs`, backed by contour-local `CornerLoopInjectionResult` spans.
- **Contour-local THC lock invariants and Timeline `#43`:** `plasma_cut_athc.rs` splits incident straightaways around `flat_pack_exterior_corner_loop` baked windows. Three WASM-safe invariants (`INV_V13_FLAT_CONTAINMENT_ORDER`, `INV_V13_CORNER_LOOP_ATHC_LOCAL_ORIGIN`, `INV_V13_FLAT_GRAPH_SETTINGS_FINITE`) guarantee child-before-parent order and non-shifted contour-local arc lengths, while Timeline `#43 UpdateFlatCutGraphConfig` gives clean Undo/Redo isolation from the default-off `order_flat_sheet_pack_entries` path.

### Visual / Demo Assets
- Graph diagram showing mixed work units (plain parts, common-line clusters, chain-bridges, serpentine groups) unified in one containment forest DAG + `ready_set` scheduler.
- Geometry inset illustrating `FlatPackCornerLoopSafetyContext` checking `0.5k - 0.05` sibling clearance, T-junction exclusion, and `[s_loop_start - 2k, s_loop_end + 2k]` THC lock window.
