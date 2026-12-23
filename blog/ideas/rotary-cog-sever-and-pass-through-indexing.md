# Blog Post Ideas: Heavy-Cutoff CoG Sever Sequencing and Long-Tube Pass-Through Indexing (`v1.3` #6)

> **Target Audiences:** Rotary plasma tube operators, structural steel fabricators, compact-table shop owners, and CAM motion/post-processor engineers.
> **Core Engineering Narrative:** Computing axial center-of-gravity and cantilever overhang moments to enforce tail-to-chuck sever order, auto-inject break-off micro-tabs, and trigger synchronized `M64`/`M65` steady-rest drops, while extending flat-sheet indexing into guided multi-station rotary pass-through for 16 ft to 20 ft rails on 4 ft to 8 ft axes.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Cut 20-Foot Handrails on a 6-Foot Rotary Axis (and Stop Heavy Drop-Offs From Slamming Your Rest)"

### Hook
Not every shop owns a 24-foot bed or a robotic loader. Most fabricators are running 4 ft to 8 ft rotary axes while customers keep sending 16 ft to 20 ft stair rails and stringers, and one badly ordered sever cut on a heavy HSS beam can bend a roller rest or drop a 15-pound slug onto the slats mid-arc.

### Key Points
- **Strict tail-to-chuck sever order automatically:** RotaryCAM calculates the remaining weight and balance point of every cutoff so downstream holes, copes, and free-end severs finish before an upstream cut can detach the stick.
- **Auto break-off micro-tabs when a heavy slug has no support:** When an unsupported cutoff crosses your mass (`4.0 kg` default) or overhang moment (`12.0 Nm` default) limit, the planner drops 1 or 2 break-off tabs (`3.0 mm` default) on the top flat face away from HSS corners so the piece stays put until you tap it free.
- **Hands-free steady-rest drop sync (`M64`/`M65`):** Pneumatic and hydraulic support rests can drop right before the torch crosses a zone and recover after the sever, or fall back cleanly to a manual `M0` pause on controllers without spare digital outputs.
- **Guided pass-through stations with scribed alignment marks:** A 20-foot rail splits into contiguous stations that fit your machine travel, scribes a crosshair or center-dimple fiducial at `(X_fid, A=0 deg)` in the overlap zone, and pauses with exact `M0` feed-forward and re-clamp instructions printed right on the traveler sheet.

### Visual / Demo Assets
- Pass-through station ruler screenshot showing a 6 m HSS tube split across a 1,500 mm rotary axis with overlap zones, chuck grip bands, and scribed fiducials.
- Traveler PDF excerpt showing the Pass-Through Station Feed-Through & Fiducial Table.
- Operator panel screenshot of the CoG overhang moment badge and steady-rest drop-zone editor with 3-dot user defaults.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Exact Cantilever Moment Sequencing, Dialect-Safe Aux I/O, and Feature-Clear Multi-Station Rotary Splitting"

### Hook
Generalizing 2D sheet indexing to a 4-axis tube introduces hard physical constraints: you cannot sever upstream stock that still holds downstream parts, a chuck cannot re-clamp over a miter or lightening hole, and auxiliary steady-rest digital outputs cannot collide with reserved torch or THC lock pins.

### Key Points
- **Axial CoG and overhang moment modeling:** `orchestrator/rotary_cog_sever.rs` integrates the axial cross-section area profile (accounting for cutouts and copes) to evaluate `M = m * g * max(0, x_CoG - x_support)` against both the chuck and active steady-rest zones, injecting obstacle-aware micro-tabs via `TabSplitter::apply_tabs_with_obstacles`.
- **Feature-clear DP/greedy station solver:** Mirroring `sheet_index_splitter.rs`, `flat_pack/rotary_index_splitter.rs` partitions long sticks in `O(F log F)` (`< 1 ms` for 200 features) so every split plane lands outside feature axial spans plus `chuck_keep_out_mm`, guarantees at least `chuck_grip_min_mm` of solid re-clamp wall, and only falls back to mid-seam axial clipping when a single feature exceeds axis travel.
- **Dialect-aware aux I/O with pin-collision linting:** `FeatureMachiningPlan` gains `pre_feature_io_events` and `post_feature_io_events` emitted through `DialectHooks::emit_aux_io_output()` (`M64`/`M65` + `G04` dwell on `Mach4`/`LinuxCNC`/`SimCNC`/`grblHAL`, graceful `M0` fallback otherwise). `linter/modal_io.rs` blocks any pin colliding with reserved THC lock pins (`M62`/`M63`).
- **Four WASM-safe Stage 3 production invariants:** `S3_ROTARY_UNSUPPORTED_HEAVY_SEVER`, `S3_ROTARY_CHUCK_BEFORE_TAIL_SEVER`, `S3_ROTARY_AUX_IO_PIN_CONFLICT`, and `S3_ROTARY_PASS_THROUGH_TRAVEL_EXCEEDED` catch unsafe plans before G-code leaves the engine.

### Visual / Demo Assets
- Diagram of cantilever moment arm `x_CoG - x_support` over chuck and steady-rest drop zones with pre/post `M64`/`M65` timeline.
- Sequence diagram showing `Station i` fiducial scribing -> `M0` advance -> `Station i+1` probe macro and guaranteed solid chuck re-clamp window.
