# Blog Post Ideas: Coupled Splice Placement and 1D Remnant Solver (`v1.3` #3)

> **Target Audiences:** Structural steel fabricators, weldment shops, industrial engineers, and combinatorial-optimization / kinematics engineers.
> **Core Engineering Narrative:** Jointly optimizing over-length tube splice positions (`intervals.rs`) with a deterministic multi-bar and finite-remnant 1D cutting-and-skiving solver (`coupled_csp.rs`), verified by two-tier spherical LP insertion cones (`motion_cone.rs` reusing `cones::solve_chebyshev_cone`) and axial/retract sleeve sequencing.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Stop Splicing Long Beams in Isolation and Leaving Half-Sticks to Rust on the Rack"

### Hook
On a `7,200 mm` HSS beam coming off `6,096 mm` mill sticks, picking a splice at the midpoint feels tidy until you realize you just bought an extra mill stick while a perfectly good `3,600 mm` drop sat ten feet away on your rack. Worse, a symmetric puzzle-piece splice cut with normal plasma taper can jam tight when the welder tries to slide it together.

### Key Points
- **Splice location and stick nesting solved together:** Toggle `Coupled Multi-Bar & Remnant Solver` and RotaryCAM slides splice positions inside valid quiet zones to fit both your variable mill-stick lengths and real `TubeRackItem` remnants from your shop rack, showing an instant `Saved X sticks` summary.
- **Unidirectional hooked scarfs that actually slide together:** Replacing symmetric mushroom dovetails with draft-angled hooked scarfs (`>= max(14 deg, theta_bad + 4 deg)`) and kerf-safe root gaps prevents plasma bevel taper from locking two halves permanently short of home.
- **Real sleeve assembly sequences:** Internal backing sleeves check actual bore depth (`d_clear >= L_sleeve + h_splice`) and choose an explicit assembly strategy (`AxialTelescope`, `RetractAndSlideBack`, `LateralFlangePreTackWithRetractedWebStrips`, or `TwoPieceFlangeBackingOnly`) with pull-slots included.
- **Guaranteed no-worse result:** A hard monotonicity guard ensures the optimizer never returns a higher cost or more sticks than the baseline splice plan, and snapshots the exact rack drops used so Undo/Redo stays reproducible.

### Visual / Demo Assets
- Before/after stick manifest graphic: two `7,200 mm` HSS beams + one `3,600 mm` rack remnant dropping from 4 mill sticks down to `<= 3` total bars.
- Cutaway sketch comparing a taper-locked symmetric dovetail vs. a unidirectional hooked-scarf splice with draft angle `beta_draft` and root gap `Delta_g`.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Co-Optimizing Over-Length Splice Partitions, Finite Remnant Cutting-and-Skiving, and Two-Tier Motion Cones"

### Hook
Decoupling splice placement from 1D cutting-stock optimization leaves a massive feasibility gap: the best local structural cut point frequently creates an unusable offcut, while naive bin-packers cannot move a cut boundary by `400 mm` to consume a finite rack remnant. And a geometrically matching scarf can still be physically unassemblable under swirl-asymmetric V-kerf taper.

### Key Points
- **Curated partition intervals and exact `O(1)` polishing:** `splice/intervals.rs` groups compatible profiles canonically (`0.5 mm` tolerance), computes usable stick length `L_eff` (accounting for chuck dead zone, grip, split margin, end trim, and Wave 4B length-compensation reserve `Delta_tol`), generates up to `24` curated partition tuples per solid, and applies piecewise closed-form continuous polishing.
- **Deterministic outer/inner cutting-and-skiving solver:** `coupled_csp.rs` pairs remnant subset-sum and variable-length mill-stick BFD (zero self-pairing) inside an exact outer search (`prod |T_m| <= 256`) or bounded Tabu/ALNS (`max_solver_moves` default `200`, max `2000`) with zero wall-clock cutoffs, hitting `< 5 ms` native / `< 15 ms` WASM for up to `15` over-length solids.
- **Two-tier spherical LP insertion cones:** `motion_cone.rs` separates `sliding_normals` from `clearance_normals` inside `cones::solve_chebyshev_cone`, models swirl-asymmetric good/bad edge kerf taper (`good_edge_taper_deg`, `bad_edge_taper_deg`), enforces conservative `c_comp = 1.0` ID-lip interference checks (`g_root >= delta_id`), and feeds mated scarf engagement into Stage 3 NDBG disassembly.
- **Strict IR conservation and MCP parity:** `IR_S1_SPLICE_PIECE_EXCEEDS_USABLE_STICK`, `IR_S1_SPLICE_LENGTH_CONSERVATION`, and `IR_S1_SPLICE_MOTION_CONE_LOCKED` validate every manifest in `invariants_v13.rs`, while `ApplyTubeSplice` timeline snapshots and extended `apply_tube_splice` MCP args preserve full replay determinism.

### Visual / Demo Assets
- Optimization architecture diagram: quiet-zone partition tuples `T_m` -> inner remnant/mill-stick BFD (`coupled_csp.rs`) -> outer exact/Tabu search -> `PlannedStickManifest`.
- Spherical cone feasibility diagram showing `sliding_normals` vs. `clearance_normals` tilted by plasma V-kerf taper inside `solve_chebyshev_cone`.
