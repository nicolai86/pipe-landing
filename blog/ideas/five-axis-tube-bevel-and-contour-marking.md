# Five-Axis Variable-Dihedral Tube Bevels, Conical Countersinks, and Open-Profile Contour Marking

**Status:** Implemented (v1.7 #3)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (5-axis rotary pipe, tube, and open structural profiles; no waterjet, oxy-fuel, milling, or CAD plugins)

## Hook / Angle

Cutting a 45-degree lateral pipe saddle with a fixed bevel angle leaves the acute heel pinched shut, the obtuse toe blown wide open, and a welder spending twenty minutes with a grinder before the first root pass. Add tilted laser countersinks that gouge the far bore wall, hot beam bleed that welds slag onto the inside of small-OD tube, and witness marks that drift off I-beam webs when parts flip in a nest, and 5-axis tube CAM breaks down fast. RotaryCAM v1.7 solves all four problems in one unified 5-axis rotary planning, raycasting, and collision-checking pipeline.

## Outline

### 1. Continuous AWS D1.1 / ASME B31.3 Variable-Dihedral Saddle Bevels
- **Exact local dihedral tracking:** Evaluate the local branch-to-header dihedral angle $\psi(\phi)$ around the saddle azimuth $\phi$ to solve the required torch tilt for code target groove angle $\omega_{\text{target}}(\phi)$ (AWS D1.1 Fig. 10.7 / ASME B31.3):
  $$\beta_{\text{req}}(\phi) = 90^\circ - \psi(\phi) + \omega_{\text{target}}(\phi)$$
- **Acute-heel OD-contact backup trim ($\psi < 60^\circ$):** Compute exact AWS D1.1 `Z`-loss (`aws_d1_1_z_loss_mm`) and back off the root cut line along the branch axis so the outer wall seats flush without torch-head interference, clamping $|\beta|$ cleanly to the machine `B`-axis limit.
- **Obtuse-toe convex-only clamp:** Whenever `root_land_mm > 0`, clamp $\beta(\phi) \ge 0^\circ$ because a negative tilt with a non-zero root land requires a concave two-pass groove that a single straight beam cannot cut (enforced by `INV_V17_BEVEL_CONCAVE_LAND_FORBIDDEN`). Negative tilt is permitted only on single-pass full-depth V-bevels with `root_land_mm == 0.0` (configurable via `default_var_dihedral_allow_neg_v_zero_land`).
- **Single-pierce continuous trajectories:** Serialize `VariableBevelStation` records (`bevel.proto` field `11`) that interpolate $\beta(\phi)$, kerf offset, and effective wall thickness $t_{\text{eff}}(\phi) = t / \cos\beta(\phi)$ smoothly around the entire saddle with zero mid-contour extinguish or re-pierce marks.
- **Shop impact:** Welders receive consistent root openings around 30-to-90-degree branches without hand-grinding pinched heels or bridging blown-out toes.

### 2. True 3D Surface Darboux Frames, Pack Chirality, and Blocking 5-Axis CCD
- **3D Darboux frame emission:** Compute the exact surface normal $\hat{\mathbf{n}}(\phi)$, tangent $\hat{\mathbf{t}}(\phi)$, and binormal $\hat{\mathbf{b}} = \hat{\mathbf{n}} \times \hat{\mathbf{t}}$ directly on the curved 3D tube surface (`gcode_exec_bevel_rotary.rs`), eliminating planar-unroll twist errors on steep saddles.
- **Pack-mode chirality lock:** Fix `oriented_for_pack` when `is_flipped_x == true` so mirrored parts nested head-to-tail retain identical bevel chirality instead of silently inverting left/right weld preps.
- **5-axis Continuous Collision Detection (CCD):** Extend `ccd_five_axis.rs` and `smoother.rs` with `WorkpieceTubeCylinderObstacle`, eccentric-tilt $Y$-travel bounds, chuck keep-out expansion by $L_{\text{head}}\sin|\beta_{\max}|$ (chuck-lean clearance), and quasi-periodic `a_deg` unwrapping across $\pm 180^\circ$ to prevent 360-degree rotary snap-backs.
- **Zero silent collisions:** Any `!ccd_report.is_collision_free` escalates immediately to a blocking `PreflightFinding`, records a structured error in `DiagnosticsStore`, and trips `INV_V17_BEVEL_CCD_COLLISION_UNBLOCKED` so colliding G-code cannot export.

### 3. Five-Axis Conical Laser Countersinks Without Bore Gouges or Flying Collars
- **Opposite-bore-land gouge gate:** Before cutting a countersink of half-cone angle $\alpha_c$, wall thickness $t$, major/minor radii $R_{\text{maj}}, R_{\min}$, and perpendicular kerf $w_\perp$, verify:
  $$t \tan\alpha_c \le R_{\text{maj}} + R_{\min} - \frac{w_\perp}{2\cos\alpha_c}$$
  If the tilted beam would gouge the opposite bore wall, emit a structured warning and fall back cleanly to `CountersinkFallback::PilotAndEtchWitness` (guarded by `INV_V17_COUNTERSINK_OPPOSITE_LAND_GOUGE`).
- **Radial collar-splitting slits:** Cut 3 to 4 short radial slits through the conical waste ring (`default_countersink_collar_slits`) so the severed collar drops in segments rather than catapulting upward into the tilted nozzle.
- **Standoff and focal-plane tracking:** Enforce a tilted nozzle-rim standoff floor ($h_{\text{rim}} \ge h_{\min}$) and shift the optical focal plane along the cone generatrix to hold constant spot diameter at mid-wall.
- **Curved-tube Steinmetz rim and `FlatBC` pre-wind:** Project the exact 3D cone-cylinder intersection (Steinmetz curve) on round tubes, and pre-wind the `C`-axis on `FlatBC` heads before pierce so a full 360-degree seat finishes without a mid-seat unwind split.

### 4. Inner-Wall Laser Spatter Guard via Cross-Section Raycasting
- **Exact interior raycast:** Trace a 2D/3D ray from the exit kerf along the instantaneous beam vector across `Round`, `Rectangular`, `Channel`, and `IBeam` cross-sections (`inner_wall_spatter.rs`) to compute opposite-wall travel distance $L_{\text{ray}}$.
- **3-regime thermal exposure model:** Compute signed opposite-wall focus waist offset $z_{\text{opp}} = t_{\text{eff}} + L_{\text{ray}} + \Delta f$ and spot irradiance across three transmission regimes ($\eta_{\text{bt}} = 0.70$ breakthrough, $\eta_{\text{cut}} = 0.25$ steady cut, $\eta_{\text{dwell}}$ pierce) coupled with ray-pivot caustic sweep speed $v_{\text{opp}}$.
- **Automated mitigation and hardware advisories:** When opposite-wall fluence exceeds the alloy melt/dross threshold (default `1.8 J/mm^2` via `default_inner_wall_max_fluence_j_mm2`), schedule ramp-pierce power reduction, speed boost, or anti-spatter dwell/blowdown guards, and flag small-OD thin-wall jobs requiring an internal sacrificial mandrel or compressed-air purge (`INV_V17_INNER_WALL_SPATTER_UNMITIGATED`).

### 5. Open-Profile Contour Marking for Channels and I-Beams
- **Canonical open-profile mapping:** Extend tube-to-tube intersection contour marking to `Channel` and `IBeam` profiles via `map_ibeam_point_to_canonical_angle`, taking exact `web_thickness` and `SidecarFaceHint` (`WebTop`, `WebBottom`, `FlangeLeft`, `FlangeRight`).
- **Throat clipping and zero-stitch corners:** Clip projected scribe strokes cleanly against the web-flange fillet throat (`default_contour_mark_open_profile_clip`) and set `stitch_tolerance_mm: Some(0.0)` so break-to-break corners stay crisp (`INV_V17_CONTOUR_MARK_THROAT_CLIP_VIOLATION`).
- **Pack-invariant witness geometry:** Store canonical pre-pack 3D coordinates so single-part jobs and flipped pack-mode nests emit identical fit-up witness marks.

### 6. Preferences, Parametric Timeline, Runtime Invariants, and Verification
- **Full operator control:** All 10 configuration defaults (`UserPreferences` tags `337` to `346`) expose per-setting `⋮` preference menus and record Parametric Timeline ops `#82` (`ConfigureVariableDihedralAndCountersink`) and `#83` (`ConfigureOpenProfileContourMark`) with full Undo/Redo.
- **First-class MCP parity:** Expose `configure_variable_dihedral_bevel`, `configure_conical_countersink`, `analyze_inner_wall_spatter`, and `configure_open_profile_contour_mark` directly over gRPC in `rotarycam-mcp`.
- **WASM-safe runtime IR invariants (`invariants_v17_bevel_tube.rs`):** Every exported program is checked automatically against five non-negotiable safety contracts:
  - `INV_V17_BEVEL_CONCAVE_LAND_FORBIDDEN`: blocks any station with $\beta(\phi) < 0^\circ$ and `root_land_mm > 0`.
  - `INV_V17_BEVEL_CCD_COLLISION_UNBLOCKED`: blocks G-code emission if `!ccd_report.is_collision_free`.
  - `INV_V17_COUNTERSINK_OPPOSITE_LAND_GOUGE`: blocks countersinks that violate the bore-land inequality without falling back to `PilotAndEtchWitness`.
  - `INV_V17_INNER_WALL_SPATTER_UNMITIGATED`: flags opposite-wall fluence above threshold when the spatter guard is active and no mitigation is scheduled.
  - `INV_V17_CONTOUR_MARK_THROAT_CLIP_VIOLATION`: blocks open-profile scribe strokes that cross the web-flange throat or use non-zero stitch tolerance.
- **End-to-end automated verification:** A dedicated fuzz oracle (`w88_five_axis_tube_bevel_and_marking.py`) sweeps 30-to-90-degree saddles, pack chirality flips, CCD collisions, tight-bore countersinks, and interior raycasts, while behavioral Playwright E2E specs confirm live compiled `B`/`A`/`X` G-code changes and blocking preflight enforcement.

## Key Shop-Floor Takeaways
- Match `default_var_dihedral_code_standard` (`aws_d1_1` or ASME B31.3) and `default_var_dihedral_target_groove_deg` (default `45.0`) to your WPS so acute-heel `Z`-loss backup trim and obtuse-toe clamping stay automatic on every lateral branch.
- Keep `default_five_axis_ccd_block_on_collision` enabled: a blocked preflight catches chuck-lean and tube-cylinder interference before a tilted head ever reaches the chuck jaws.
- Leave `default_countersink_collar_slits` at 3 or 4 and `PilotAndEtchWitness` fallback active on tight bores to protect tilted laser nozzles from flying collars and opposite-wall gouges.
- Run `analyze_inner_wall_spatter` on small-OD or thin-wall tubing before cutting to see whether ramp-pierce mitigation is enough or an internal air purge / sacrificial mandrel is required.
