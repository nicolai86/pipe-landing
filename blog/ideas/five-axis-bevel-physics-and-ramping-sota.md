# Five-Axis Bevel Physics, Swirl/Gas Coupling, and Dynamic Lead-In Ramping

**Status:** Implemented (v1.7 #7)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (5-axis flat-plate and rotary bevel heads; zero waterjet, oxy-fuel, or milling)

## Hook / Angle

Knowing the nominal weld-prep angle is only half of 5-axis bevel cutting. On real shop floors, bottom plasma bevels drift undersized because arc-attachment lag widens the lower kerf, mirrored parts on a nest silently flip plasma swirl chirality onto the scrap side, active-beam un-tilt on lead-out gouges the finished bevel face, tight interior pockets burn through the opposite wall during tilt-in, and fiber laser bevels either clip the tilted nozzle rim, saturate collimator focus, or reflect a second X/K pass straight back into the fiber core.

RotaryCAM v1.7 #7 upgrades the v1.5 bevel foundation to full 2006-2026 plasma and fiber-laser bevel physics, unifying non-odd swirl compensation, $C^2$ hinge-locus lead-in ramping, cable-wrap Viterbi kinematics, 3-mode jerk-limited feedrate scheduling, and split X/K optical and thermal guards.

## Outline

### 1. Non-Odd Plasma Swirl-Bevel Tables, Odd-Reflection Chirality, and Perpendicular Kerf
- Frame-invariant signed 2D swirl-bevel table computing the physical command angle:
  $$\beta_{\text{cmd}} = \beta_{\text{target}} + \Delta\beta_{\text{phys}}(\beta_{\text{target}} \in [-50^\circ, +50^\circ],\; p_{\text{swirl}} \in \{+1, -1\})$$
- Why the table is strictly non-odd on bottom bevels ($\beta < 0$): arc-attachment lag and gas-vortex drag widen the bottom kerf asymmetrically, requiring $|\beta_{\text{cmd}}| > |\beta_{\text{target}}|$ to hit the true weld-prep face without under-cutting the root.
- Odd-reflection nest fix (`is_flipped_x ^ is_flipped_y`): whenever a nested part is mirrored across one axis, the engine reverses contour traversal direction to keep CW/CCW plasma swirl chirality on the good part side and remaps bevel segment spans `[s_start, s_end]` via $s' = L - s$ before G-code emission.
- Beam-perpendicular trapezoidal kerf (`(w_perp_top, w_perp_bot) -> w_perp_hinge`) evaluated strictly perpendicular to the tilted beam axis at $\beta_{\text{cmd}}$ and projected once into the hinge plane, eliminating double $1/\cos\beta$ over-compensation.
- Operator default: `default_bevel_swirl_comp_enabled` (proto tag `376`, default `true`).

### 2. Unified Hinge-Locus C2 Lead-In Ramping, 3D Frustum Checks, and Air-Only Un-Tilt
- Anchors the vertical pierce ($\beta = 0^\circ$) in full-thickness scrap 3 to 5 mm (`default_bevel_leadin_ramp_scrap_mm`, tag `377`, default `4.0 mm`) outside the bevel hinge line $x_n = 0$.
- Smoothly ramps $\beta(u): 0^\circ \to \beta_{\text{cmd}}$ along $x_{n,\text{hinge}}(u)$ with $C^2$ quintic S-curve continuity ($\dot{\beta}(0)=\ddot{\beta}(0)=\dot{\beta}(1)=\ddot{\beta}(1)=0$) so the projected beam footprint enters the root land cleanly without corner gouging.
- Dual-plane 3D frustum containment sweeps the tilted beam cone against both top ($z=t$) and bottom ($z=0$) plate contours (`INV_V17_BEVEL_RAMP_OPPOSITE_WALL_GOUGE`).
- Deterministic 4-tier tight-pocket fallback (`default_bevel_pocket_fallback_tier`, tag `378`, default `4`) when an interior pocket cannot fit a standard ramp:
  1. Straight hinge-locus ramp.
  2. Feedrate-slowdown compressed ramp.
  3. PIA center-pierce spiral.
  4. Vertical pre-relief pass or explicit `BEVEL_POCKET_OPPOSITE_WALL_GOUGE` diagnostic.
- Hard ban on active-beam lead-out un-tilt (`INV_V17_BEVEL_ACTIVE_BEAM_UNTILT_LEADOUT_FORBIDDEN`): extinguish the plasma arc or fiber beam first, retract to safe Z, and un-tilt strictly in air via `emit_safe_untilt_sequence`.

### 3. Five-Axis Head Bounds, Cable-Wrap Viterbi Trellis, and 3-Mode Feedrate Scheduling
- Explicit `FiveAxisHeadConfig` axis bounds (`b_min_deg`/`b_max_deg`, safe single-sided default `[0 deg, +50 deg]` for `FlatBC` via tags `380`/`381`, plus `a_min_deg`/`a_max_deg`).
- Hard prohibition on mid-cut $\pm B$ pole flips away from $\beta = 0^\circ$, post-smoothing `B`/`C` clamping, and `libm`-only math with Taylor `nlerp` for angular deltas $\Omega < 10^{-4}\text{ rad}$ to guarantee bit-exact WASM determinism.
- Multi-sheet cable-wrap Viterbi trellis optimizing $C$-axis winding branch selection across every contour on a sheet, mathematically guaranteeing `#unwind_splits <= v1.5` with zero mid-contour cable wind-up trips.
- 3-mode jerk-limited 5-axis feedrate scheduler (`default_five_axis_feed_mode`, tag `379`, default `"pivot_ik_g94"`):
  1. `NativeRtcp`: `G94` TCP feedrate for controllers with native `G43.4`/TRAORI.
  2. `PivotLengthIk` (default): 6D `G94` Euclidean feedrate spoofing incorporating rotary pivot-length velocity bounds.
  3. Explicit `G93` inverse-time: enabled only on verified `G93`-capable dialects, paired with a sag-safe micro-segment coalescer, 4-decimal `F{f:.4}` emission, and unconditional `G94` modal restore (`INV_V17_G93_UNRESTORED_MODAL_LEAK`).

### 4. Fiber Laser Bevel Optics, Oblique Gas Envelopes, and Split X/K Guards
- Tilted nozzle rim clearance floor strictly decoupled from optical focus:
  $$h_{\text{axial}}(\beta) = h_{\min} + R_{\text{rim}}\sin|\beta|$$
  Focus, power, and gas route exclusively through `on_laser_params` with zero BCS100 capacitive height-control Z conflict.
- Motorized collimator stroke clamp (`[-15, +10] mm` via tags `382`/`383`) paired with Rayleigh spot-bloom feedrate derating whenever slant focal shift saturates physical stroke.
- Differential unpolarized Drude-Fresnel absorption ($\rho_{\text{Fresnel}}$) on the oblique cut front ($t_{\text{eff}} = t/\cos\beta$), boosting $\text{N}_2$/Air assist pressure along the slanted kerf while capping exothermic $\text{O}_2$ boost strictly at `<= +15%` (`default_laser_oblique_o2_cap_pct`, tag `384`) to prevent blowout.
- Dual split X/K bevel guards:
  - Optical retro-reflection (laser): computes $\theta_{\text{inc}} = \arccos(\max(0, \hat{\mathbf{u}}_2 \cdot \hat{\mathbf{n}}_{\text{wall},1}))$ against the prior bevel wall, triggering a fiber-core critical stop at `<= 6 deg` (`default_xk_retro_reflect_crit_deg`, tag `385`) and a protective-window scatter warning between `6 and 15 deg`.
  - Adiabatic X/K wedge overburn (plasma and laser): modulates heat-sink feed and power across thin residual wedge apexes on every multi-pass X/K bevel.

### 5. Convex-Only Exterior Corner Loops, Data Contracts, and Runtime Verification
- Exterior bevel corner loops restricted strictly to convex corners with tangential root-completion overrun:
  $$\Delta s_{\text{overrun}} = t\tan|\beta|\tan(\Delta\theta/2)$$
  Every loop is validated by `FlatPackCornerLoopSafetyContext`, while concave inside-corner loops are banned (`INV_V17_BEVEL_CONCAVE_CORNER_LOOP_FORBIDDEN`).
- Complete operator and automation parity: 10 `UserPreferences` defaults (`376..=385`, each exposing the right-hand `⋮` save/reset menu), Parametric Timeline ops `#90` (`ConfigureBevelPhysicsAndRampingV17`) and `#91` (`ConfigureFiveAxisHeadBoundsAndFeedMode`), and MCP tools (`configure_bevel_physics_v17`, `configure_five_axis_head_bounds`, `preview_bevel_ramp_and_xk_guards`).
- Continuous safety verification via WASM-safe runtime IR invariants (`invariants_v17_bevel_sota.rs`), fuzz oracle `w91_five_axis_bevel_physics_sota.py`, and behavioral Playwright E2E checks on real compiled V/Y/X/K plasma and fiber-laser G-code.

## Key Shop-Floor Takeaways
- Never un-tilt a bevel head while the plasma arc or laser beam is still firing; keep air-only un-tilt enforced so lead-outs leave a clean weld face.
- Keep `default_five_axis_feed_mode` on `"pivot_ik_g94"` unless your controller has verified `G93` or native RTCP (`G43.4`/TRAORI) support, and enter true `B`/`A` head limits before nesting steep bevels.
- On fiber laser X/K preps, treat retro-reflection stops (`<= 6 deg`) and collimator stroke warnings as hard hardware protections for the fiber core and protective window, not soft suggestions.
- For mirrored parts in a plasma bevel nest, rely on automatic odd-reflection reversal and the non-odd bottom-bevel swirl table rather than manually fudging bevel angles per part.
