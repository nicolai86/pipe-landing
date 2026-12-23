# Closed-Loop Press-Brake Remediation, 3D Fold Collision Sim, and Chiral LH/RH Nesting

**Status:** Implemented (v1.8 #4)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (2D flat-sheet cutting paired with shop-floor press-brake forming; 100% offline/local-first, no cloud APIs, waterjet, oxy-fuel, or milling)

## Hook / Angle

On most shop floors, the cutting table and the press brake operate in separate worlds. A flat pattern looks clean on the plasma or fiber laser bed, and ten minutes later the brake operator watches a bolt hole egg out in the V-die pull zone, smashes a return flange into the gooseneck beam or C-frame throat, or discovers the nester mirrored a left-hand bracket into a second right-hand part with the brushed grain facing the wrong way. RotaryCAM v1.8 #4 closes that loop before a single pierce fires, combining fail-closed pull-zone remediation, a `< 0.15 ms/frame` WASM 3D fold collision kernel, and grain-locked chiral LH/RH nesting.

## Outline

### 1. Fail-Closed Bend Pull-Zone Remediation and Dual-Dimple Slots
- Holes and slots placed too close to a bend line stretch as sheet metal draws over the V-die shoulder, ruining bolt alignment after forming, while plasma or laser pierces inside the bend heat-affected zone (HAZ) invite edge cracking under tension.
- `bend_pull_remediation_v18.rs` enforces a strict four-gate fail-closed eligibility fence before auto-converting distortion-prone features into post-bend pilot dimples and clocking pierces clear of the bend HAZ:
  1. Feature geometry lies strictly outside the bend allowance core `[-0.5*BA, +0.5*BA]` and inside the outer pull zone `[0.5*BA, 0.5*BA + 2t + R_die]`.
  2. `!is_tear_stop` (never converts intentional tear-stop holes).
  3. `!is_bend_relief_cutout` (never alters corner bend reliefs).
  4. Never overrides Tier 4 user-locked features.
- Obround slots are never collapsed to a single center punch: `compute_slot_dual_dimple_centers` emits dual end-arc dimples at the exact arc centers plus a low-power centerline witness scribe (`MILL SLOT w×L`) on the plate (when process permits) and in the Press-Brake Setup Sheet PDF.
- Guarded at runtime by `INV_V18_BEND_PULL_FENCE_STRICT`, with frozen self-contained RPC payloads in `session_press_brake_v18.rs` recorded as Parametric Timeline op `#98` (`ApplyBendPullZoneRemediation`).

### 2. Roll-Shoulder Kinematics and Exact SAT Collision Detection
- Lightweight bend viewers pivot flanges around a stationary hinge point, which mispredicts die contact and collision timing on real V-dies.
- The pure-math kernel (`fold_sim_3d.rs`, strictly in `rotary-geom-core` rather than `rotary-topology-core`) operates in right-handed press-brake machine-world coordinates `(X_rear, Y_up, Z_bed)`. As the bend angle advances through $\alpha_m \in [0, \alpha_{\text{target}}]$, V-die shoulder roll shifts the bend apex vertically by exact contact kinematics:
  $$\Delta Y_{\text{apex}}(\alpha_m) = R_{\text{shoulder}}\!\left(\sec\frac{\alpha_m}{2} - 1\right) + \left(\frac{V}{2} - R_{\text{shoulder}}\tan\frac{\alpha_m}{2}\right)\tan\frac{\alpha_m}{2}$$
  keeping flange sweep paths physically seated on the die shoulders (default `R_shoulder = 2.0 mm`).
- Continuous Separating Axis Theorem (SAT) interference checks catch four classic brake crashes before plate is cut:
  - Return-flange impact against the upper punch, lower V-die, or gooseneck beam.
  - Backgauge finger collisions under explicit `BackgaugeRetractPolicy::{Stationary, RetractAtPinch}` rules.
  - Deep-flange rear interference against the C-frame throat wall (`X <= D_throat`, default `400.0 mm`).
  - Unsupported front sheet-whip exceeding `200.0 mm` vertical sweep (`default_fold_sim_front_whip_warn_mm`), flagging operator safety and part-sag risk.
- Runtime invariant `INV_V18_FOLD_SIM_THROAT_AND_SAT_REPORT` ensures throat violations and tooling collisions are never silently dropped.

### 3. Proper $SO(3)$ Operator Handling Cues and Sub-0.15 ms WASM Scrubbing
- Every bend step stores an explicit $D_2 \subset SO(3)$ `PartHandlingPose { flipped_upside_down, spun_180_yaw }` representing a proper rigid-body rotation ($\det(R) = +1$, never an improper mirror reflection that silently corrupts part handedness), verified by `INV_V18_FOLD_SIM_SO3_PROPER_ROTATION`.
- Between bend steps, the simulator emits explicit `FlipUpsideDown` and `Spin180Yaw` operator cues in the 3D viewport and Press-Brake Setup Sheet, while `default_fold_sim_auto_sequence_search` searches for collision-free fold orders automatically.
- A zero-JSON WASM linear-memory slab FFI (`fold_sim_ffi.rs`) streams packed `f32` 4x4 flange transform matrices and bit-packed SAT collision masks directly to Three.js in `< 0.15 ms/frame`, sustaining smooth 60 FPS scrubbing with zero serialization or garbage-collection stalls.

### 4. Grain-Locked Chiral LH/RH Nesting with Monotonic MILP Feasibility
- Bent LH and RH brackets are physically chiral (bend-up vs. bend-down, brushed cosmetic finish, and rolling-grain bend-crack resistance). Mirroring a bent 2D flat pattern in the nester turns a left-hand part into scrap, so `chiral_nest_v18.rs` hard-locks `mirrored = false` and raises `CHIRAL_BENT_PART_MIRROR_VIOLATION` (`INV_V18_CHIRAL_NON_MIRROR_LOCK`) on any mirror attempt.
- Pairwise LH+RH interlocking clusters at relative angle $\theta_B$ are filtered by the rotation-transported valid grain intersection:
  $$G_{\text{cluster}}(\theta_B) = G_A \cap \left((G_B - \theta_B) \bmod 360^\circ\right)$$
  rejecting any cluster orientation where $G_{\text{cluster}}(\theta_B) = \emptyset$.
- Deterministic `K = min(N_LH, N_RH)` paired clusters are fed into `exact_milp_hybrid` alongside individual unpaired LH and RH columns. Retaining both column families guarantees monotonic sheet utilization (never worse sheet count than unpaired nesting), guarded by `INV_V18_CHIRAL_MILP_MONOTONICITY` and recorded as Timeline op `#99` (`ApplyChiralLH_RH_NestAndFoldPlan`).

### 5. Shop-Floor Preferences, Runtime Invariants, MCP Parity, and Oracle Gates
- All 10 press-brake, fold-sim, and chiral-nesting defaults (`UserPreferences` tags `415..=424`) expose the right-hand `⋮` defaults menu and full Parametric Timeline Undo/Redo (`#98..=#99`).
- Five WASM-safe runtime IR invariants (`invariants_v18_press_brake.rs`) continuously audit the pipeline and feed both the About diagnostics badge and exported IR traces:
  1. `INV_V18_BEND_PULL_FENCE_STRICT` (blocks remediation inside `[-0.5*BA, +0.5*BA]` or on tear-stops, reliefs, and Tier 4 locks).
  2. `INV_V18_FOLD_SIM_SO3_PROPER_ROTATION` (enforces `det(R) == +1` on every `PartHandlingPose`).
  3. `INV_V18_FOLD_SIM_THROAT_AND_SAT_REPORT` (forbids silent omission of throat or punch/die/backgauge collisions).
  4. `INV_V18_CHIRAL_NON_MIRROR_LOCK` (hard-blocks `mirrored = true` on bent flat patterns).
  5. `INV_V18_CHIRAL_MILP_MONOTONICITY` (verifies paired clusters never degrade sheet count vs. unpaired baseline).
- First-class `rotarycam-mcp` tools (`remediate_bend_pull_zone`, `simulate_press_brake_fold`, `nest_chiral_lh_rh_pairs`) let shop automation pipelines validate bendability and chiral sheet yield headlessly before releasing G-code.
- Verified continuously by fuzz oracle `w96_press_brake_remediation_and_fold_sim.py` and Playwright E2E spec `v18_press_brake_and_fold_sim.spec.mjs` against real compiled G-code and Press-Brake Setup Sheet output.

## Key Shop-Floor Takeaways
- Enable pull-zone remediation on tight-flange brackets so holes outside `[-0.5*BA, +0.5*BA]` convert cleanly to center-pop pilot dimples (and dual end-arc dimples with `MILL SLOT` scribes for obround slots) without touching tear-stops or bend reliefs.
- Match `default_fold_sim_c_frame_throat_mm`, `default_fold_sim_die_shoulder_radius_mm`, `default_fold_sim_front_whip_warn_mm`, and `default_fold_sim_backgauge_retract_policy` to your actual brake in Preferences (`⋮`) so SAT clearance warnings reflect real shop tooling.
- Scrub the 3D fold sequence and review `FlipUpsideDown` / `Spin180Yaw` operator cues before printing the Press-Brake Setup Sheet to catch throat crashes and impossible bend orders before burning plate.
- Keep `default_chiral_lh_rh_pairing_enabled` and `default_chiral_grain_strict_intersect` enabled on mirrored bracket jobs to interlock LH/RH pairs tighter while hard-blocking accidental mirror flips and grain-direction errors.
