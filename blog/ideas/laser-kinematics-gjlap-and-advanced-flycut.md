# Fiber Laser Kinematics: Asymmetric GJLAP S-Curves, Tilt-Prevention, and Hex/Rotary Fly-Cut

**Status:** Implemented (v1.8 #5)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Fiber Laser (2D flat sheet and 4/5-axis rotary pipe, 100% offline/local-first; zero waterjet, oxy-fuel, milling, or CAD plugins)

## Hook / Angle

High-wattage fiber lasers rarely lose cycle time on long straight cuts. They lose it to corner deceleration chatter, double-rounded tolerances on native CNC lookahead, tipped slugs slamming into ceramic rings, capacitive height sensors diving into vaporized holes, and rotary chucks reversing back-and-forth across dense tube hole rings. RotaryCAM v1.8 #5 closes these pure-software laser physics gaps with asymmetric GJLAP S-curve corner blending, non-convex slug remediation and beam-gated nanojoints, Steinmetz rotary and 60-degree hex fly-cutting, and closed-loop photodiode dwell tuning.

## Outline

### 1. Asymmetric GJLAP S-Curve Corner Blending and Zero Double-Rounding
- **Mutually exclusive `GJLAPBlendOwnership`:**
  - `ControllerOwnsGeometry` (default for `G187`, `G64 P<tol> Q0`, `G642`, `G05.1 Q1`, and all 4/5-axis rotary or HSS PGU segments): emits velocity-cap-only lookahead so CAM never double-rounds native controller smoothing.
  - `CamEmitsExplicitBlend`: splits the corner tolerance budget (`default_gjlap_corner_tol_mm = 0.05 mm`) into `0.80` spline deviation, `0.10` tessellation error, and `0.10` CNC tracking error.
- **Coupled shared-segment non-overlap:** Enforces $\alpha_{\text{ov}} \le 0.45$ per half-segment and proportionally scales adjacent corner legs whenever:
  $$l_{2,i-1} + l_{1,i} > 0.95\,L_i$$
- **Convex-hull non-overshoot and exact Hausdorff error:** Clamping Bezier handles to $0 < 2 d_1 \le l_1$ and $0 < 2 d_2 \le l_2$ guarantees strict convex-hull containment on every asymmetric transition. True corner deviation is solved with a 12-step `libm` golden-section Hausdorff search.
- **Jacobian TCP velocity ceiling:** Corner feedrate is bounded by $l_{\min} = \min(l_1, l_2)$ (never harmonic mean, which overestimates short-leg clearance) projected through the local surface-to-joint Jacobian $J = d(X,Y,Z,A)/ds$ in 3D TCP millimeters.

### 2. Non-Convex Slug Cross-Chopping and Single-Pierce Spiral Vaporization
- **Non-convex slug cross-chopping (`slug_tilt_v18.rs`):** Clips non-convex internal scrap in its rotated OBB frame using exact 1D scanline spans and polygon boolean difference into connected sub-components, preserving two-tier clearances:
  $$c_{\text{wall}} = 0.5k + \max(0.35, 0.75k), \qquad c_{\text{pierce}} = 0.5 d_{\text{pierce,min}} + \max(0.35, 0.5k)$$
  Every depth $\ge 2$ kerf crossing emits an explicit `ATHCLockWindow` so the capacitive height sensor never dives into a prior chop kerf.
- **Tiny-slug spiral vaporization process fence:** Compact eligibility guard requires inscribed diameter $D_{\text{in}} \le 12\text{ mm}$ (`default_spiral_vaporize_max_dia_mm = 10.0 mm`), major axis $L_{\text{major}} \le \min(15, 1.35\,D_{\text{in}})$, and thickness $t \le 3.0\text{ mm}$ steel or $2.5\text{ mm}$ aluminum. Hard-blocked on copper, brass, and PVC.
- **Single-pierce `G^1` spiral-to-perimeter fusion:** Fires a single capacitive `"sense"` on intact center metal and holds `"lock"` across 100% of both the spiral and the parent perimeter, marking the parent hole consumed. This eliminates the classic failure mode where a second `"sense"` or re-pierce fires over an already-vaporized void.

### 3. Beam-Gated `AutoTiltPrevention` Corner Nanojoints
- **Fast beam-gated fly-over (`t <= 4.0 mm`):** Emits a centerline gap $g_{\text{cmd}} = W_{\text{nano}} + k_{\text{eff}}$ (`default_auto_tilt_nanojoint_width_mm = 0.35 mm`) using high-speed beam-gated fly-over (`M63`/`M107` to locked `G1` to `M62`/`M106`) so thin parts stay pinned flat without stopping the head. Plate thicker than $4.0\text{ mm}$ falls back automatically to a reduced-power bottom-skin or standard micro-joint.
- **Leg-length and exclusion-zone guards:** Forces software kerf compensation and requires post-kerf-offset leg length:
  $$L_{\text{leg}} \ge 2 d_s + g_{\text{cmd}} + \max(2k, 1.0\text{ mm})$$
  Strictly excludes $\pm 3\text{ mm}$ slat zones, `ProtectedEdgeSpan`, and `BendCorridor` so nanojoints never fuse parts to slats or mar formed edges.

### 4. Round-Pipe Rotary Fly-Cut and 60-Degree Hex-Grid Regimes
- **Round-pipe rotary fly-cutting (`flycut_advanced_v18.rs`):**
  - `RotaryCircumferentialSlitsAndSlots`: holds constant $X$ while spinning $A$ monotonically.
  - `RotaryHoleRingFlyCut`: applies an exact Steinmetz 3-helical-pass decomposition ($\pm 60^\circ$ plus axial keeping $|dX/d(RA)| \le 0.577$ with monotonic $A$) or low-inertia `CircleArcChain` using `G93` inverse-time or 4D Euclidean feedrate spoofing.
- **Unwrapped $A$ and 3D inner-bore raycast fluence:** Emits continuous unwrapped $A$ with inter-ring `G92` modulo resets strictly at safe $Z$. Replaces brittle `ID <= 25 mm` back-wall cutoffs with exact 3D inner-bore raycast fluence $F_{\text{opp}} > F_{\text{damage}}(\text{alloy})$ while preserving `link_coaxial_opposed_wall_pairs` exemptions.
- **60-degree hex-grid fly-cutting:** Selects a single optimal scan axis for circular hole grids (reserving 3-axis straight-wall scanning strictly for hexagonal honeycomb cutouts), executes smooth `G^2` U-turns inside `sheet_eroded(sensor_halo_mm)`, and holds a single intact-margin capacitive `"sense"` plus `"lock"` across connected rows.

### 5. Closed-Loop Photodiode Telemetry, Timeline Replay, and Runtime IR Invariants
- **Quantile dwell tuning with hard safety interlocks:** `rotary-agent` ingests post-cut photodiode `PierceLine`, back-reflection, and weld-seam azimuth telemetry (feeding tube clocking). Dwell-reduction proposals compute:
  $$t_{\text{dwell,proposed}} = Q_{0.95}(t_{\text{actual}}) \cdot 1.15$$
  Proposals are eligible strictly when `back_reflection_events == 0` and `consumable_wear_pct < 50%`; any back-reflection event enforces `LaserPresetBackReflectionInterlock`.
- **Preferences, Timeline, and MCP parity:** Ten settings (`UserPreferences` tags `425..=434`, all exposing the right-hand `⋮` default menu) record deterministically into Parametric Timeline ops `#100` (`ConfigureLaserGjlapSlugAndFlycut`) and `#101` (`AcceptLaserTelemetryProposal`, freezing accepted proposals immutably), with full `rotarycam-mcp` parity (`configure_laser_gjlap_and_flycut`, `configure_slug_vaporization_and_nanojoints`, `ingest_laser_telemetry_proposal`, `accept_laser_telemetry_proposal`).
- **WASM-safe runtime IR invariants (`invariants_v18_laser.rs`) and fuzz oracle `w97`:**
  - `INV_V18_GJLAP_DOUBLE_ROUNDING_OR_OVERLAP`: catches explicit splines under `ControllerOwnsGeometry`, overlapping blend legs, or Bezier handle overshoot.
  - `INV_V18_SPIRAL_AIR_RESENSE_OR_FORBIDDEN_ALLOY`: catches duplicate `"sense"`/pierce on consumed spiral holes, $D_{\text{in}} > 12\text{ mm}$, or Cu/Brass/PVC.
  - `INV_V18_NANOJOINT_FORBIDDEN_ZONE_OR_SHORT_LEG`: catches nanojoints on slats, `ProtectedEdgeSpan`, `BendCorridor`, or short legs.
  - `INV_V18_ROTARY_FLYCUT_BACKWALL_FLUENCE`: catches inner-bore fluence above $F_{\text{damage}}(\text{alloy})$ without coaxial exemption or low-Z `G92` resets.
  - `INV_V18_TELEMETRY_UNSAFE_DWELL_PROPOSAL`: catches accepted dwell reductions with back-reflection events or worn consumables.

## Key Shop-Floor Takeaways
- Keep `default_gjlap_blend_ownership` set to `controller_owns` on machines with native `G187`, `G64`, `G642`, or `G05.1 Q1` lookahead, and switch to `CamEmitsExplicitBlend` only when the controller lacks spline corner smoothing.
- Enable tiny-slug spiral vaporization (`default_spiral_vaporize_max_dia_mm = 10.0 mm`) and `AutoTiltPrevention` nanojoints (`0.35 mm` default) on thin steel and aluminum nests to eliminate tip-ups and nozzle crashes without manual tabbing.
- Use `auto_steinmetz` rotary fly-cut on dense round-pipe hole rings to keep the chuck rotating monotonically while 3D raycast fluence protects the opposite tube wall.
- Accept `Q_0.95` photodiode dwell proposals only on healthy optics (`consumable_wear_pct < 50%` and zero back-reflection events), relying on Timeline `#101` for immutable auditability and instant Undo/Redo.
