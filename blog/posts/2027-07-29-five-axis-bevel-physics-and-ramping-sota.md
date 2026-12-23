---
title: "Five-Axis Plasma and Fiber Laser Bevel Physics: Swirl Tables, C2 Ramping, and X/K Guards"
date: 2027-07-29
slug: five-axis-bevel-physics-and-ramping-sota
description: "How RotaryCAM v1.7 models non-odd plasma swirl tables, C2 hinge-locus lead-in ramping, C-axis safe unwind splits, and fiber laser X/K retro-reflection guards."
tags: [v1.7, bevel, plasma-physics, fiber-laser, post-processors]
author: "Raphael Randschau"
image: /blog/assets/five-axis-bevel-physics-and-ramping-sota-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Dial In 5-Axis Plasma and Laser Bevels Without Trial Scrap"
cta_text: "Test RotaryCAM offline on your own STEP and DXF weld preps, inspect real B/C trajectories, and check bevel safety guards before cutting steel."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Program a 45-degree weld prep on 20 mm mild steel, hit cycle start, and textbook geometry breaks down fast on a real 5-axis plasma or fiber laser table.

On plasma, bottom bevels drift undersized because arc-attachment lag widens the lower kerf. Mirror a gusset to pack a tighter nest, and the good part suddenly gets the rough, dross-heavy side of the swirl vortex. Leave the arc active while un-tilting on lead-out, and you gouge a divot straight into the weld face. On a 12 kW fiber laser, tilt 45 degrees without raising axial standoff and the nozzle rim clips the plate. Run a second pass on an X- or K-bevel at the wrong angle, and the first bevel wall can bounce infrared light straight back into the fiber core.

In RotaryCAM v1.7, we added a dedicated 5-axis plasma and fiber laser bevel physics model and post-compile audit pipeline alongside our live 5-axis bevel compiler.

![Three-panel engineering diagram showing non-odd plasma swirl compensation and mirrored chirality reversal, C2 hinge-locus lead-in ramping with air-only un-tilt, and fiber laser oblique nozzle clearance with split X/K retro-reflection guards.](../assets/five-axis-bevel-physics-and-ramping-sota-overview.png "5-axis bevel physics, C2 lead-in ramping, and laser X/K optical guards in RotaryCAM v1.7 (click to zoom)")

## 1. Plasma Swirl Compensation, Mirrored Nests, and Single-Projection Kerf

A tilted plasma arc does not cut symmetrically. Swirling plasma gas pushes the cut face to one side, and on negative (bottom) bevels, arc-attachment lag and gas-vortex drag widen the bottom kerf faster than the top. Symmetric offset tables leave top bevels close while bottom bevels come out shallow, forcing welders to grind open the root gap.

RotaryCAM v1.7 introduces a frame-invariant, signed 2D swirl-bevel model:

```text
beta_cmd = beta_target + delta_beta_phys(beta_target in [-50 deg, +50 deg], swirl_sign in {+1, -1})
```

The table is strictly non-odd on bottom bevels (`beta < 0`), computing a steeper physical tilt (`|beta_cmd| > |beta_target|`) so the finished face hits the weld angle without under-cutting the root. While the underlying `BevelPhysicsV17Config::default()` struct initializes `swirl_comp_enabled` to `true`, factory user preferences and live sessions explicitly default `default_bevel_swirl_comp_enabled` to `false`. Today, `evaluate_bevel_physics_v17_sync` runs as a post-compile sidecar audit rather than rewriting the trajectories, kerf offsets, or feedrates emitted by the live 5-axis bevel compiler (`gcode_exec_bevel.rs`).

We also built the math to address **odd reflections** (`is_flipped_x XOR is_flipped_y`), where mirroring a nested part across one axis flips geometry without reversing cut direction and moves clean CW/CCW swirl chirality onto the scrap skeleton. In `v17_bevel_physics_sota.rs`, `remap_odd_reflection_bevel_span` detects odd reflections and remaps bevel segment spans `[s_start, s_end]` via `s' = L - s`. That helper is currently verified in unit tests and not yet wired into live G-code emission: `build_target_points_for_pass` still mirrors coordinates with `flip_x`/`flip_y` and slices contours by the unmodified `s_range_mm` without reversing traversal direction or remapping spans.

In the v1.7 physics model, trapezoidal kerf (`w_perp_top`, `w_perp_bot` to `w_perp_hinge`) is evaluated strictly perpendicular to the tilted beam at `beta_cmd` and projected into the hinge plane once, preventing double `1 / cos(beta)` over-compensation.

## 2. C2 Hinge-Locus Lead-In Ramping, Tight Pockets, and Air-Only Un-Tilt

Piercing 20 mm plate at a 45-degree tilt blasts slag onto the shield cap and blows out the entry edge. Piercing vertically and snapping to angle in one step leaves a notch in the weld prep.

In the v1.7 bevel physics planner (`generate_vertical_pierce_bevel_ramp`), every modeled bevel lead-in starts with a vertical pierce (`beta = 0 deg`) in full-thickness scrap 3 to 5 mm (default `4.0 mm`) outside the bevel hinge line, then ramps smoothly from `0 deg` to `beta_cmd` along the hinge locus with a C2 quintic S-curve (`beta'(0) = beta''(0) = beta'(1) = beta''(1) = 0`). In live 5-axis G-code emission today, interior bevel holes use a 4-step linear tilt lead-in (`plan_vertical_pierce_tilt_lead_in`), while flat exterior leads use a cubic `3f^2 - 2f^3` smoothstep.

```text
 [Vertical Pierce]   [C2 Tilt Ramp: 0 -> beta_cmd]    [Bevel Cut]     [Beam OFF -> Retract]
    beta = 0 deg        smooth S-curve in scrap       constant beta    un-tilt strictly in air
         |                     \  \  \                   \  \  \                 |
   ------+----------------------+--+--+-------------------+--+--+----------------+------ z = t
   scrap (4 mm)          hinge locus entry             good weld face         safe Z
   ------+------------------------------------------------+----------------------+------ z = 0
```

Inside tight holes and slots, `generate_vertical_pierce_bevel_ramp` checks the scalar `available_scrap_clearance_mm` against `t * tan(|beta|)` (rather than sweeping a 3D frustum against top and bottom polygon contours) and steps through a deterministic fallback sequence:

1. Straight hinge-locus ramp.
2. Compressed ramp (`CompressedSlowdownRamp`), compressing `ramp_length_mm` down to `>= 2.0 mm` without altering feedrate.
3. Pole of Inaccessibility (PIA) center-pierce spiral on steel.
4. Explicit `bevel_ramp_frustum_gouge` error when clearance is insufficient (the `VerticalPreReliefOrDiagnostic` enum variant and a vertical pre-relief pass are not yet constructed, and the `pocket_fallback_tier` setting is stored without branching inside ramp generation).

On lead-out, RotaryCAM bans active-beam un-tilt completely: the arc or beam extinguishes first, the head retracts to safe Z, and un-tilting happens strictly in air.

> **Cut cleaner weld preps on the first sheet.** Simulate 5-axis plasma and fiber laser bevel ramps, inspect exact B/C trajectories, and verify air-only un-tilt before loading steel onto your table. [Download the Free Trial](../../download/thanks.html)

## 3. Five-Axis Head Bounds, C-Axis Unwind Splits, and Three-Mode Feedrates

Real bevel heads have hard mechanical stops and finite C-axis cable wind-up limits. `FiveAxisHeadAxisBounds` inside `BevelPhysicsV17Config` stores explicit `B`-axis bounds (safe single-sided default `[0 deg, +50 deg]`) alongside internal `A`-axis bounds (not yet exposed in preferences, UI, or MCP). In the live orientation smoother (`smooth_five_axis_trajectory`), `C` (`c_deg`) is clamped after smoothing while `B` (`b_deg`) is not clamped there, and mid-cut `+/-B` pole flips away from `0 deg` are flagged post-hoc inside `schedule_jerk_limited_five_axis_feed` rather than blocked in IK. For deterministic unit-axis interpolation, `v17_bevel_physics_sota.rs` also includes a standalone `libm`-backed `deterministic_unit_axis_interp` helper using Taylor `nlerp` below `1e-4 rad`.

For C-axis cable management on live 5-axis bevels, RotaryCAM uses sequential greedy shortest-delta unwrapping from `c_prev_deg` and inserts mid-contour Safe Unwind Splits whenever a contour would exceed C-axis wind-up limits. (The codebase's Viterbi solver is used for 2D flat-pack PCGTSP entry selection, not 5-axis C-axis cable wrapping.)

For motion timing, the v1.7 `FiveAxisFeedrateMode` enum defines three modes (distinct from v1.5's `FiveAxisRtcpMode::PivotLengthIk`):

- **`PivotIkG94` (`pivot_ik_g94`, default):** Computes a 5D `G94` norm (`sqrt(ds^2 + b_arc^2 + c_arc^2)`) across XYZ and B/C pivot arcs (no A-axis) in the v1.7 scheduler. In live G-code emission, `G94` spoofing uses unweighted degree+mm Euclidean distance (`sqrt(dx^2 + dy^2 + dz^2 + da^2 + db^2 + dc^2)`), and `SimCnc` 5-axis bevel passes default to `G93` inverse-time.
- **`NativeRtcp` (`native_rtcp`):** Straight `G94` TCP feedrate for controllers with native `G43.4` or `TRAORI`.
- **`InverseTimeG93` (`inverse_time_g93`):** Enabled on verified `G93` dialects with sag subdivision (no micro-segment coalescer) and unconditional `G94` modal restore after every bevel block. The v1.7 scheduler rounds its internal `commanded_feed` to 4 decimals, while the live 5-axis post-processor emits `G93` `F` values to 1 decimal place (`{feed_val:.1}`).

## 4. Fiber Laser Bevel Optics, Oblique Gas, and Split X/K Guards

Tilting a fiber laser to 45 degrees on 20 mm mild steel increases effective cut thickness to `t_eff = 20 / cos(45 deg) = 28.3 mm`. Three optical and gas limits follow immediately:

1. **Tilted nozzle rim clearance:** A 1.0 mm vertical standoff with a 6.0 mm nozzle rim radius crashes the downhill edge at 45 degrees. RotaryCAM enforces a decoupled axial floor:
   `h_axial(beta) = 1.0 + 6.0 * sin(45 deg) = 5.24 mm`.
   During live 5-axis bevel compilation, RotaryCAM emits a `(LASER_BEVEL_FOCUS_OFFSET_MM=...)` comment and blocks `CapacitiveFollowerMode::ExternalStandaloneOwnsZ` whenever `|beta| > 0` so an external capacitive follower (such as BCS100) does not fight the tilted standoff (5-axis bevels do not route through `on_laser_params`).
2. **Collimator stroke and spot bloom:** Motorized collimator focus shifts clamp to your head's physical stroke (default `[-15, +10] mm`), triggering Rayleigh spot-bloom feedrate derating when slant shift hits the stop.
3. **Oblique absorption and gas caps:** Standard unpolarized Fresnel reflectance using a constant complex refractive index (`n = 3.5, k = 4.4`, without Drude dispersion) drives `combined_feed_scale`, while N2 and Air pressure boost uses a purely geometric `min(1 / cos(|beta|), 1.6)` factor and exothermic O2 boost is capped strictly at `<= +15%` to prevent blowout.

Multi-pass X- and K-bevels gain two dedicated guards:

- **3D optical retro-reflection (laser):** Computes incidence angle between the second-pass beam and the first bevel wall normal. Angles `<= 6 deg` trigger a fiber-core critical stop; `6 to 15 deg` raise a protective-window scatter warning.
- **Adiabatic wedge overburn (plasma and laser):** `evaluate_xk_bevel_guards` sets a boolean telemetry flag (`adiabatic_wedge_guard_active`) whenever `residual_wedge_apex_mm < 2.0 mm` (currently a standalone helper without production callers or automatic feed/power modulation).

| v1.7 Setting / Guard | Default | Shop-Floor Effect |
|---|---|---|
| Swirl compensation | `false` | Enables post-compile non-odd bottom-bevel swirl audit (off by default in prefs/sessions) |
| Scrap ramp margin | `4.0 mm` | Anchors vertical pierce in full-thickness scrap |
| Tight-pocket fallback | Tier `4` | Stored fallback pref; planner compresses to `>= 2.0 mm`, tries PIA spiral, or errors |
| 5-axis feedrate mode | `pivot_ik_g94` | 5D `G94` pivot-arc norm in v1.7 scheduler; live `SimCnc` bevels default to `G93` |
| B-axis bounds | `0 deg` to `50 deg` | Safe single-sided envelope in `FiveAxisHeadAxisBounds`; mid-cut `+/-B` flips flagged post-hoc |
| Collimator stroke | `-15` to `+10 mm` | Clamps slant focus shift; derates feed on spot bloom |
| Oblique O2 boost cap | `15%` | Prevents exothermic blowout on mild-steel bevels |
| X/K retro-reflection stop | `6.0 deg` | Blocks second-pass laser cuts reflecting into fiber core |

## 5. Corner Loops and Runtime Verification

Stopping at a sharp exterior bevel vertex leaves an uncut ear on the root face. The v1.7 kinematics library adds `plan_bevel_corner_loop`, a standalone decision helper that calculates the exact convex root-completion overrun and flags concave inside corners to skip looping:

```text
delta_s_overrun = t * tan(|beta|) * tan(delta_theta / 2)
```

On 16 mm plate with a 35-degree bevel around a 90-degree outside corner, the root requires `16 * tan(35 deg) * 1.0 = 11.2 mm` of overrun before looping cleanly onto the next edge. That helper is not yet wired into live bevel G-code emission or neighbor-part checks (neighbor-part corner-loop safety currently applies only to 2D flat-pack square-cut loops via `FlatPackCornerLoopSafetyContext`). Live 5-axis bevel compilation currently runs `plan_bevel_corner_loop_outs`, which emits fixed-radius (`max(kerf * 2.5, 3.0) mm`) teardrop loops on sharp vertices (`turn_deg > 15 deg`) without concave filtering, `delta_s_overrun`, or neighbor-part checks.

All ten bevel physics and head-bound defaults include the right-hand three-dot save/reset menu in the global Preferences modal, full Parametric Timeline Undo/Redo, and MCP parity via `v17_configure_bevel_physics_and_ramping`, while the in-session v1.7 Physics drawer exposes four quick-access controls. For runtime verification, `INV_V17_G93_UNRESTORED_MODAL_LEAK` inspects actual compiled G-code for unrestored `G93` modals whenever v1.7 bevel physics or swirl compensation is enabled, while v1.5's `check_five_axis_gcode_invariants` audits emitted 5-axis G-code for active-beam un-tilts and non-vertical pierces. The remaining five v1.7 bevel-physics invariants currently validate the `BevelPhysicsFeatureAudit` structure returned by `generate_vertical_pierce_bevel_ramp` (where its four boolean violation flags are currently hardcoded `false`) rather than scanning emitted 5-axis G-code directly.

## Test Your Own Bevel Parts Offline

Load your own STEP or DXF weld-prep files offline in RotaryCAM, inspect 3D bevel trajectories, and verify your post-processor output with zero cloud lock-in.

[Download the Free Trial](../../download/thanks.html)
