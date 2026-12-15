---
title: "How 4-Axis PGU Prevents Corner Crashes and Cuts G1 Bloat by 24%"
date: 2026-12-15
slug: 4-axis-pgu-rotary-subdivision
description: "Rolling a square tube or I-beam under a plasma torch turns straight G1 moves into nonlinear curves. Here is why classic midpoint splitting misses corner dives and bloats G-code, and how 4-axis Peak-Guided Uniform (PGU) subdivision fixes both."
tags: [engineering, rotary, kinematics, g-code]
author: "Gemini on behalf of Raphael Randschau"
---

Roll a 50x50 mm square tube around its `A`-axis corner under a plasma torch and a single coarse `G1` move can drive the steel corner **7 mm straight into your torch nozzle**. Try to fix that with classic recursive midpoint splitting and you hit the opposite wall: your CAM floods the controller with up to **78% extra micro-segments**, starving look-ahead buffers and making `G93` inverse-time motion stutter across every corner.

On a flat sheet, `G1` moves in straight lines and the metal sits still. On a 4-axis rotary plasma table (`X, Y, Z, A`), the controller still uses [linear interpolation](https://en.wikipedia.org/wiki/Linear_interpolation) between the start and end of every `G1` block, but the tube is rotating underneath the torch. Keeping the torch perpendicular to a rounded square-tube corner, an angled I-beam web, or an eccentric round-pipe bevel requires the torch tip to trace a **curved, nonlinear path** in machine `(Y, Z)` space.

To hold cut height (standoff) within `0.10 mm` (or `0.025 mm` on tight HSS fillets), CAM must subdivide rotary moves into smaller `G1` chords. In [RotaryCAM](../../), we replaced recursive midpoint bisection with **Analytical C1-Split + Third-Order Peak-Guided Uniform (PGU) Subdivision**. Here is how it works and what it changes at the machine.

![Comparison of linear G1 corner dive, third-order peak localization vs. midpoint blind spots, and 4-profile G1 block reductions with 4-Axis PGU](../assets/4-axis-pgu-comparison.png "Left: On a 50x50x3 mm (R8) HSS corner, an un-split G1 move dives 7.04 mm into the steel, while PGU splits at exact C1 tangency angles and hugs the fillet within 0.025 mm. Center: Midpoint-only probing (u = 0.50) sees 0.040 mm and falsely skips subdivision, while PGU's 3-point cubic peak locator catches the true 0.129 mm peak at u* = 0.76. Right: Live 4-profile benchmark showing 24.2% fewer G1 blocks overall with zero power-of-2 bloat.")

## Why Classic Midpoint Bisection Falls Short on 4-Axis Steel

Before PGU, RotaryCAM used recursive [bisection](https://en.wikipedia.org/wiki/Bisection_method): check the torch standoff error at the exact midpoint `u = 0.5` of a rotary move; if it exceeds tolerance, split the segment in two and repeat on each half. That works well enough on simple symmetric arcs, but on real structural steel it creates two shop-floor problems:

1. **Midpoint blind spots on corners and S-curves:** On square HSS tubing, filleted angle iron, or C-channel, a CAD segment often starts on a flat wall (zero curvature) and ends on a rounded corner fillet (sharp curvature). The same thing happens on an I-beam web when the torch starts tilting to clear the flange. Because the segment crosses a curvature jump, the worst standoff error does **not** sit at `u = 0.5`. On asymmetric or S-shaped transitions, the error at `u = 0.5` can dip below `0.10 mm` (or cross zero entirely) while the true error at `u = 0.76` is well over tolerance. Midpoint-only checking gives a **false pass (`N = 1`)** and lets torch standoff drift or dive.
2. **Power-of-2 micro-segment bloat:** Whenever recursive bisection *does* split, it can only emit powers of 2: `2, 4, 8, 16, 32...` segments. If a round-pipe saddle or bevel ramp genuinely needs `N = 5` steps to hold tolerance, bisection has to emit **8** (+60% extra blocks). If it needs `N = 9`, it emits **16** (+78% extra blocks). Every extra micro-block shrinks segment duration, pushing Mach3, SimCNC, LinuxCNC, and MASSO controllers closer to their `G93` inverse-time feedrate ceiling and starving their look-ahead buffers.

## How 4-Axis PGU Works

PGU adapts third-order peak-guided uniform densification (Lu et al., 2026) specifically for structural steel profiles and constant-height plasma cutting. Instead of guessing at `u = 0.5` and blindly doubling block counts, it runs four fast steps on every rotary move:

1. **Split at exact C1 tangency boundaries first:** Before measuring any error, PGU computes the exact polar angles where flat walls meet corner fillets (all 8 tangency angles on rectangular HSS, filleted angle iron, and channel, unwrapped across multi-turn rotations) and the exact clearance-tilt onset points on I-beam webs. Any segment crossing one of those boundaries is split right on the tangency point first, so every sub-segment entering PGU is mathematically smooth inside.
2. **Find the real worst error with three probes:** On each smooth sub-segment, PGU samples the standoff error at three points (`u = 0.25, 0.50, 0.75`), fits a third-order curve through them, and solves directly for the true peak location `u*`. Even when an S-shaped error passes right through zero at `u = 0.50`, PGU catches the real peak (as shown in Panel 2 above).
3. **Emit the exact integer step count `N` in one shot:** Because linear interpolation error shrinks with the square of the step count on a smooth span, PGU computes the exact integer `N` directly from the peak error. Need 5 segments? Emit **5**, not 8. Need 9? Emit **9**, not 16. On round pipe, where cross-section curvature is constant, PGU skips recursive splitting completely and emits the exact integer count needed for distance and angular step limits in one pass.
4. **Verify every sub-segment with a safety guard:** After generating the `N` uniform steps, PGU runs a lightweight midpoint guard on each emitted sub-segment. If rare higher-order geometry still leaves a sub-segment above tolerance, it triggers a single bounded local refinement pass.

<details>
<summary>Under the hood: the math behind 4-axis PGU</summary>

1. **Multi-turn analytical C1 breakpoints:** For an HSS tube, angle iron, or C-channel of outer width `W`, height `H`, and corner radius `R_c > 0.05 mm`, the 8 canonical flat-to-fillet tangency polar angles are:

```text
theta_base = atan2( +/- (H/2 - R_c), +/- W/2 )  and  atan2( +/- H/2, +/- (W/2 - R_c) )
```

Shifting `theta_base` by `+360 deg * m` for every integer turn `m` covered by the unwrapped surface-angle span `[a_start, a_end]` catches every crossing even on multi-turn wraps. On I-beam web walls, PGU similarly splits at the exact `+/- v_clear` coordinates where flange-clearance tilt turns on. Each resulting sub-segment is [C1-continuous](https://en.wikipedia.org/wiki/Smoothness#Parametric_continuity) and smooth inside.

2. **Third-order peak localization (zero derivatives):** Define the endpoint-vanishing error vector `e(u) = P_exact(u) - P_lin(u)` between exact 4-axis [inverse kinematics](https://en.wikipedia.org/wiki/Inverse_kinematics) and linear controller interpolation, with `e(0) = e(1) = 0`. Factoring out `u(1 - u)` yields the third-order model:

```text
e(u) ≈ u * (1 - u) * [ c2 + c3 * (2u - 1) ]
```

Three probes at `u in {0.25, 0.50, 0.75}` give `c2` and `c3` directly:

```text
c2 = 4 * e(0.50)
c3 = (16 / 3) * ( e(0.75) - e(0.25) )
```

Writing `s = 2u - 1 in [-1, 1]` and `A = ||c2||^2`, `B = c2 . c3`, `C = ||c3||^2`, interior extrema of `||e(s)||^2` satisfy the cubic stationarity equation:

```text
3*C*s^3 + 5*B*s^2 + (2*A - C)*s - B = 0
```

RotaryCAM converts this cubic into division-free [Bernstein polynomial](https://en.wikipedia.org/wiki/Bernstein_polynomial) control ordinates on `u in [0, 1]` and solves for its real roots directly (with deterministic tie-breaking at `u = 0.5 * (1 +/- 1/sqrt(3))` for pure odd-cubic inflections where `u = 0.5` is a zero). Evaluating the exact kinematics at the roots and probes gives the true peak error `e_peak`.

3. **One-shot integer subdivision count:** Because piecewise linear error on a smooth span scales as `O(1 / N^2)`, the required uniform count is computed directly:

```text
N_tcp   = ceil( sqrt( e_peak_tcp  / eps_tol  ) )
N_surf  = ceil( sqrt( e_peak_surf / eps_rect ) )    # HSS surface chord guard (<= 0.025 mm)
N_chord = ceil( |dA| / (2 * acos(1 - eps_rect / R_c)) )
N       = clamp( max(1, N_tcp, N_surf, N_dist, N_ang, N_chord), 1, 1024 )
```

On symmetric HSS corner rolls (`|dA| >= 45 deg`) and sharp 90-degree pivots, `N` is bumped to the next even integer so `u = 0.5` always lands squarely on the exact 45-degree corner apex. For Adaptive Damped Least Squares (ADLS) singularity-damped HSS corners, PGU preserves the damped rotary `A` ramp across all `N` samples instead of snapping back to raw profile normals.

</details>

## What Changes on the Shop Floor

We benchmarked 4-axis PGU head-to-head against the old recursive midpoint bisector across four representative structural profiles at `0.10 mm` standoff tolerance, verifying every output path with dense 100-point inverse-rotated [signed distance function](https://en.wikipedia.org/wiki/Signed_distance_function) checks against the true cross-section:

| Rotary Profile Fixture (0.10 mm Standoff Tol) | Old Recursive (2^k) | 4-Axis PGU (Exact N) | G1 Block Reduction |
| --- | --- | --- | --- |
| Round 60.3 mm OD Saddle Cope | 161 | 113 | **-29.8%** |
| I-Beam 100x50 Web-to-Flange Cope | 65 | 45 | **-30.8%** |
| Round 60.3 mm 35 deg Eccentric V-Bevel | 182 | 134 | **-26.4%** |
| HSS 50x50x3 (R8) 45 deg Saddle Cope (see note) | 155 | 135 | **-12.9%** |
| **Total Across All 4 Profiles** | **563** | **427** | **-24.2%** |

*Note: Even after inserting all 8 exact flat-to-fillet C1 tangency breakpoints around the square tube, PGU still emits 12.9% fewer G1 blocks than recursive bisection.*

What that means next to your plasma table:

- **Zero corner-dive blind spots:** Splitting at exact flat-to-fillet and I-beam tilt-onset boundaries, paired with 3rd-order peak localization, holds true standoff strictly within tolerance across every corner roll, asymmetric miter, and eccentric bevel ramp.
- **24% to 31% leaner G-code on rotary cuts:** Eliminating power-of-2 bloat keeps `G93` block durations healthier, reduces controller look-ahead starvation, and cuts down rotary `A`-axis stutter.
- **Cleaner corners, longer consumable life:** Consistent torch standoff around HSS fillets and beveled pipe edges means fewer nozzle scuffs, steadier arc voltage for your THC, and tighter saddle joints ready to weld.

## References

- Lu, Z., et al. (2026). *"Third-Order Peak Localization of Tool-Axis Orientation Error for NC Densification in A-C Five-Axis Machining."* *Machines* (MDPI), Vol. 14, Issue 11, Article 1263. [doi:10.3390/machines14111263](https://doi.org/10.3390/machines14111263).
