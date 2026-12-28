---
title: "How 4-Axis PGU Prevents Corner Crashes and Cuts G1 Bloat by 24%"
date: 2026-12-15
slug: 4-axis-pgu-rotary-subdivision
description: "Rolling a square tube or I-beam under a plasma torch turns straight G1 moves into curved paths. Here is why classic midpoint splitting misses corner dives and makes your chuck stutter, and how 4-axis Peak-Guided Uniform (PGU) subdivision fixes both."
tags: [engineering, rotary, kinematics, g-code]
author: "Raphael Randschau"
image: /blog/assets/4-axis-pgu-comparison.png
cta_kicker: "4-AXIS PGU IN ROTARYCAM v1.0"
cta_title: "Test your toughest square-tube cope on your own controller"
cta_text: "Drop in a STEP weldment, inspect every corner roll in the 3D simulator, and post stutter-free G-code offline."
---

Roll a 50x50 mm (2"x2") square tube around its `A`-axis corner under a plasma torch and a single coarse `G1` move can drive the steel corner **7 mm (over 1/4") straight into your torch nozzle**. Try to fix that with classic midpoint splitting and you hit the opposite wall: your CAM floods the controller with up to **78% extra micro-segments**, making your rotary chuck stutter through every corner.

On a flat sheet, `G1` moves in straight lines and the metal sits still. On a 4-axis rotary plasma table (`X, Y, Z, A`), the controller still uses [linear interpolation](https://en.wikipedia.org/wiki/Linear_interpolation) between the start and end of every `G1` block, but the tube is spinning underneath the torch. Keeping the torch square to a rounded tube corner, an angled I-beam web, or a beveled pipe requires the torch tip to trace a **curved path** in machine `(Y, Z)` space.

To hold cut height (standoff) within `0.10 mm (0.004")`, or `0.025 mm (0.001")` on tight square-tube corners, CAM must break rotary moves into smaller `G1` chords. In [RotaryCAM](../../), we replaced classic midpoint bisection with **Exact Corner-Tangency Splitting + Peak-Guided Uniform (PGU) Subdivision**. Here is how it works and what it changes at the machine.

![Comparison of linear G1 corner dive, third-order peak localization vs. midpoint blind spots, and 4-profile G1 block reductions with 4-Axis PGU](../assets/4-axis-pgu-comparison.png "Left: On a 50x50x3 mm (2x2 in) square tube with an R8 corner, an un-split G1 move dives 7.04 mm into the steel, while PGU splits right where the flat wall meets the corner radius and hugs it within 0.025 mm (0.001 in). Center: Midpoint-only checking (50%) sees 0.040 mm and falsely skips splitting, while PGU's 3-point check catches the true 0.129 mm peak three-quarters of the way through the move (76%). Right: Live 4-profile benchmark showing 24.2% fewer G1 blocks overall with zero power-of-2 bloat.")

## Why Classic Midpoint Splitting Falls Short on 4-Axis Steel

Before PGU, RotaryCAM used recursive [bisection](https://en.wikipedia.org/wiki/Bisection_method): check torch standoff at the midpoint (50%) of a move, and if it is out of tolerance, split the move in two and repeat. On real structural steel, that causes two shop-floor headaches:

1. **Midpoint blind spots on corners and S-curves:** When a move starts on a flat wall and rolls onto a round corner (or tilts across an I-beam web to clear a flange), the worst standoff error does not sit at the 50% midpoint. On asymmetric or S-shaped transitions, the error can dip near zero right at the midpoint (`0.040 mm`) while peaking well over tolerance three-quarters of the way through the move (`0.129 mm` at 76%), fooling the old check into skipping the split.
2. **Power-of-2 micro-segment bloat:** Classic splitting can only emit powers of 2 (`2, 4, 8, 16, 32...`), so a move that needs `5` steps gets **8** (+60% bloat) and one that needs `9` gets **16** (+78% bloat). Every extra micro-block forces the controller to process more lines per second; on Mach3, SimCNC, LinuxCNC, and MASSO, that starves the look-ahead buffer, causing the rotary chuck to chug or stutter through corners, leaving ragged dross and forcing your THC to hunt.

## How 4-Axis PGU Works

Building on the published third-order peak-guided uniform densification math (Lu et al., 2026), we wrote an independent clean-room implementation in RotaryCAM specifically for structural steel profiles and constant-height plasma cutting. Instead of checking only the midpoint and blindly doubling block counts, it runs four fast steps on every rotary move:

1. **Split right where the flat wall meets the corner radius:** PGU finds the exact angles where flat walls transition into corner fillets (all 8 corner boundaries on square/rectangular tube, filleted angle iron, and channel, even when the tube spins past 360 degrees) and where I-beam web tilt starts. Splitting there first keeps every move cleanly on either a flat wall or a smooth curve.
2. **Find the real worst error with three probes:** On each smooth span, PGU checks standoff at 25%, 50%, and 75% of the move, fits a cubic curve through those three points, and solves directly for the true worst spot. Even if an S-shaped error dips near zero right at the midpoint, PGU catches the real peak (Panel 2 above).
3. **Emit the exact step count `N` in one shot:** From that peak error, PGU calculates the exact integer number of `G1` steps needed in a single pass. Need 5 steps? Emit **5**, not 8; need 9? Emit **9**, not 16.
4. **Double-check every sub-segment with a safety guard:** After emitting the `N` uniform steps, PGU runs a quick midpoint check on each one. If rare edge-case geometry still creeps over tolerance, it runs one bounded local refinement pass.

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

On symmetric HSS corner rolls (`|dA| >= 45 deg`) and sharp 90-degree pivots, `N` is bumped to the next even integer so `u = 0.5` always lands squarely on the exact 45-degree corner apex. For Adaptive Damped Least Squares (ADLS) singularity-damped HSS corners, PGU preserves the damped rotary `A` ramp across all `N` samples instead of snapping back to raw profile normals. All outputs are verified against the true cross-section using dense 100-point inverse-rotated [signed distance function](https://en.wikipedia.org/wiki/Signed_distance_function) checks.

</details>

## What Changes on the Shop Floor

We tested 4-axis PGU head-to-head against classic midpoint splitting across four structural profiles at `0.10 mm (0.004")` standoff tolerance, and checked every output move at 100 points against the true tube profile:

| Rotary Profile (0.10 mm / 0.004" Tol) | Old Recursive (2^k) | 4-Axis PGU (Exact N) | G1 Block Reduction |
| --- | --- | --- | --- |
| Round 60.3 mm (2-3/8") Saddle Cope | 161 | 113 | **-29.8%** |
| I-Beam 100x50 (4"x2") Web-to-Flange Cope | 65 | 45 | **-30.8%** |
| Round 60.3 mm 35 deg Eccentric V-Bevel | 182 | 134 | **-26.4%** |
| HSS 50x50x3 (2"x2", R8) Saddle Cope (see note) | 155 | 135 | **-12.9%** |
| **Total Across All 4 Profiles** | **563** | **427** | **-24.2%** |

*Note: Even after splitting all 8 flat-to-radius corners around the square tube, PGU still emits 12.9% fewer G1 blocks than midpoint bisection.*

What that means next to your plasma table:

- **Zero corner-dive blind spots:** Splitting right at flat-to-radius boundaries and finding the true peak error keeps torch standoff locked within `0.10 mm (0.004")` across every tube corner, miter, and bevel ramp.
- **Smoother chuck motion with 24% to 31% leaner G-code:** Dropping power-of-2 bloat gives your controller fewer lines per second to chew through, eliminating [`G93` corner stutter](../../docs/rotary-and-sheet-feedrates.html) and THC hunting.
- **Cleaner corners, longer consumable life:** Steady standoff around tube fillets and beveled pipe edges means fewer nozzle crashes, less dross to grind, and saddle joints ready to weld.

See the [machine configuration docs](../../docs/machine-configuration.html) to pair 4-axis PGU with any of RotaryCAM's 19 CNC plasma controller post-processors.

<div class="blog-inline-cta" role="region" aria-label="Try an asymmetric 3x2x0.120 in rectangular HSS bumper corner in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect 4-axis PGU corner subdivision on a 3x2x0.120 in HSS bumper corner</strong>
    <span class="blog-inline-cta-text">Switch to 1D Stick view to scrub the torch around the asymmetric rectangular tube corners, then toggle between SimCNC, LinuxCNC, Mach4, and MASSO dialects live.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=lZFPb9swDMXv_hQEdkmx1JXttFuLqdhO27FAsbMhy0zC1foDSW7cbz8qjtvm1gKCAT3y8fdMfYFf8cUYTIE0NFM9ibKqBVkIqJOyu3FQAf48PkI3Go8BtAsWwx1sLtVEER5-_z1JEMeup2eK5GwxWkoRyBZG6T1ZhEhGW1344DTGCH5Q0SiuJgykBlDNTaH3o36CAbcJnhC9G5NseIIP-Ex4gAPZXVEMmECjZVt7AAnNhjuylqttPwFr1fcz7eWoVawV1vUIDwJWYg35XJyUClbLzPNC_VaArwtjvQx-19jAqrohu4b5y3ph0HR5X7M_KBpgz3_-fsXz4lrDI6SKybTqWgjYBmdyyuQ42V0B0LmBl7lVGmVyHibJDLCT3ICnpPfyG197UvL2KtMXcA75KWJ1JNaZGAeXZiCXbGLkLZsHtLIp85iDbK42b6hE2HaKHy_j6g_imozLIX9WIj_OP0dMMpTOl1ai7eHH5f2xtYxJhQQ75aUoxTXbZpd2Hl9THB0nw9Kaw_4H" class="blog-cta-primary blog-inline-cta-btn">Open 3x2 HSS Bumper Corner in Live Editor</a>
  </div>
</div>

## References

- Lu, Z., et al. (2026). *"Third-Order Peak Localization of Tool-Axis Orientation Error for NC Densification in A-C Five-Axis Machining."* *Machines* (MDPI), Vol. 14, Issue 11, Article 1263. [doi:10.3390/machines14111263](https://doi.org/10.3390/machines14111263).
