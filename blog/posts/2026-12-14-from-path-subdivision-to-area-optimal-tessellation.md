---
title: "Why Your Plasma Table Jerks on Smooth Curves (And How Area-Optimal Tessellation Fixes It)"
date: 2026-12-14
slug: from-path-subdivision-to-area-optimal-tessellation
description: "A 24-inch Tree of Life sign can pass a 0.025 mm tolerance check on paper and still send your gantry into tight leaf bends 59% too fast. Here is why recursive Bezier subdivision distorts cornering speeds, and how area-optimal tessellation fixes it."
tags: [engineering, flat-sheet, kinematics, g-code]
author: "Raphael Randschau"
image: /blog/assets/2d-tessellation-new-area-optimal.png
cta_kicker: "AREA-OPTIMAL CURVES IN ROTARYCAM v1.0"
cta_title: "Test your curviest sign art before it hits the steel"
cta_text: "Drop in a DXF or SVG sign, check every tight bend in the 3D simulator, and post smooth G-code offline."
---

A 24-inch Tree of Life sign can pass a `0.025 mm` tolerance check on paper and still make your gantry slam into tight leaf bends 59% too fast. When a CNC velocity profiler estimates safe cornering speed from a discretized spline, **how** the vertices are spaced matters just as much as **how close** they sit to the original curve.

Many modern CAM systems (including [RotaryCAM](../../)'s own [biarc](https://en.wikipedia.org/wiki/Biarc) fitter) convert 2D splines into `G2`/`G3` arcs for controllers that support them. Even then, polyline tessellation into `G1` chords still underpins kerf offsetting, planar-map healing, nesting, simulation, and any controller or mode that streams linear moves.

Since its first public release, RotaryCAM tessellated 2D cubic [Bezier curves](https://en.wikipedia.org/wiki/B%C3%A9zier_curve) and [NURBS](https://en.wikipedia.org/wiki/Non-uniform_rational_B-spline) curves with classic recursive midpoint subdivision. Here is how that algorithm broke feedrate calculations on our Tree of Life sample artwork, and how switching to area-optimal tessellation fixed it.

## The Hidden Flaw in Recursive Midpoint Subdivision

Our Tree of Life sample artwork has 70 closed contours and 1,762 cubic Bezier curves. Scaled to a 24-inch (610 mm) wall-art sign at `0.025 mm` chord tolerance, the old recursive [de Casteljau algorithm](https://en.wikipedia.org/wiki/De_Casteljau%27s_algorithm) checked whether a chord was flat enough; if not, it split the curve at parameter `t = 0.5` and recursed on both halves.

Because each half splits independently, adjacent pieces of the same smooth curve often stop at different recursion depths. One side clears tolerance at depth `d`, while its neighbor barely misses and splits one or two levels deeper. That leaves a **dyadic depth cliff**: an abrupt 3x to 7x jump in adjacent chord length right on a smooth curve. Across the Tree of Life, recursive subdivision creates **526 chord-length cliffs of 3x or greater**.

![Old recursive midpoint subdivision on the Tree of Life artwork showing 526 dyadic chord cliffs and an +899 mm/min cornering speed overshoot](../assets/2d-tessellation-old-subdivision.png "Before: recursive midpoint subdivision on the 610 mm Tree of Life fixture. On the zoomed 7.1 mm leaf bend, a 7.2x chord cliff (1.23 mm into 0.17 mm) biases discrete curvature low and overshoots the true centripetal speed limit by +899 mm/min.")

### Why Depth Cliffs Break Feedrate Calculations

A CNC velocity profiler estimates safe cornering speed at each vertex from the change in direction `|dt|` over the average adjacent chord length `L_avg`:

```text
k_est = |t_curr - t_prev| / L_avg
v_j   = min(F_nom, sqrt(a_max / k_est))
```

On a **constant-curvature** arc, `|dt|` scales directly with `L_avg`, so `L_avg` cancels out and `v_j ≈ sqrt(a_max * R)`. On **variable-curvature** artwork, however, three real problems show up immediately:

- **Speed overshoot entering tight bends:** On the zoomed 7.1 mm leaf bend above, a `7.2x` cliff (`1.23 mm -> 0.17 mm`) smears the discrete curvature estimate across the long incoming chord. The profiler commands **2,418 mm/min** where the true physical centripetal limit is **1,519 mm/min** (+59% too fast), forcing late braking, `G64` corner washout, or gantry jerk right at the leaf tip.
- **Coordinate rounding jitter on micro-chords:** With no physical minimum segment floor, tiny sub-0.2 mm chords amplify finite G-code rounding (`0.01 mm` or `0.001 in`) into fake angular noise in `|dt|`.
- **Power-of-2 G-code bloat on clean arcs:** On the Tree of Life's outer ring, recursive bisection can only pick powers of two (`8, 16, 32`), emitting 32 chords where 18 to 24 already clear tolerance and burning lookahead buffer slots on older controllers.

## How Area-Optimal Tessellation Fixes It

Instead of chopping curves in half blindly at `t = 0.5`, RotaryCAM now measures how sharply each curve bends and places vertices smoothly along it: tighter through the bends, wider on the straights, with zero power-of-2 lock-in and a hard `0.05 mm` minimum segment floor.

Compare **Panel 3** of the figure below directly against the old algorithm above. Instead of overshooting the dashed physical speed limit at the bend entry, the cyan profiler curve hugs it all the way through the leaf tip.

![Current area-optimal tessellation on the Tree of Life artwork reducing chord cliffs by 99 percent and tracking true cornering speed within 23 mm/min](../assets/2d-tessellation-new-area-optimal.png "After: area-optimal |kappa|^(1/3) ds tessellation on the exact same 610 mm Tree of Life fixture. Compare Panel 3 with the figure above: chord cliffs drop from 526 to 5 (-99%), and discrete profiler speed tracks the true analytical limit within 23 mm/min.")

<details>
<summary>Under the hood: the math, chord arrays, and Rust pipeline</summary>

Every smooth 2D Bezier or NURBS span `r(u) = (x(u), y(u))` is discretized by distributing vertices evenly in the cumulative area-optimal curvature density:

```text
Phi(u) = integral_a^u ( |x'(t)*y''(t) - y'(t)*x''(t)|^(1/3) + kappa_reg^(1/3) * ||r'(t)|| ) dt
```

That cube-root curvature density `|kappa|^(1/3) ds` minimizes enclosed area error per chord, while the small regularization term `kappa_reg = 1e-6 / mm` keeps inflection points and flat spans well behaved.

1. **Integrate `Phi(u)` and arc length `L`:** Evaluate 16 subintervals with 4-point [Gauss-Legendre quadrature](https://en.wikipedia.org/wiki/Gauss%E2%80%93Legendre_quadrature) to build a cumulative lookup table `Phi(u)` and total integral `Phi_tot`.
2. **Pick the exact integer segment count `N`:** Estimate `N = ceil(sqrt(Phi_tot^3 / (8 * L * tol)))`. Any integer (`9`, `14`, `18`, `21`) is valid, eliminating power-of-2 jumps.
3. **Invert `Phi(u_k) = (k / N) * Phi_tot`:** Binary-search the 16-bin table and run two iterations of bracketed [Newton-Raphson](https://en.wikipedia.org/wiki/Newton%27s_method) for each parameter `u_k`.
4. **Verify every chord:** Check sagitta at quarter, mid, and three-quarter points against `0.025 mm`, refining only when a chord also exceeds the `0.05 mm` minimum segment floor.

For quadratic Beziers, `det(B'(t), B''(t))` is constant, so uniform `t_k = k / N` is already analytically area-optimal (Pokutnyi, Salimov, and Stefanchuk, [arXiv:2607.24828](https://arxiv.org/abs/2607.24828)) and solves in closed form without quadrature. For 2D rational and non-rational NURBS, exact 1st and 2nd derivatives `(C(u), C'(u), C''(u))` come from Piegl and Tiller Algorithms A2.1, A2.3, and A4.2. The entire discretizer is an independent clean-room implementation written from scratch in pure Rust directly from these published equations.

Raw chord lengths on the zoomed 7.1 mm leaf bend:

```text
Old (recursive midpoint, 8 chords, mm):
[1.23, 0.17, 0.13, 0.12, 0.17, 0.60, 1.03, 3.69]

New (area-optimal, 16 chords, mm):
[0.44, 0.50, 0.25, 0.17, 0.12, 0.10, 0.11, 0.15, 0.20, 0.27, 0.34, 0.44, 0.57, 0.78, 1.45, 1.25]
```

</details>

## Before vs. After on the 610 mm Tree of Life

| Metric (610 mm Tree of Life) | Old (Recursive) | New (Area-Optimal) | Change |
| --- | --- | --- | --- |
| Chord-length cliffs (>= 3x) | 526 | 5 | **-99%** |
| Peak speed error (zoomed bend) | +899 mm/min | 23 mm/min | **39x lower** |
| 90th-percentile speed error (all 1,729 curves) | 256 mm/min | 111 mm/min | **-57%** |
| Outer ring G1 blocks | 352 | 277 | **-21.3%** |

On the shop floor, those numbers show up right on the steel: smoother gantry motion through tight organic curves, crisp leaf tips without `G64` corner washout, more lookahead headroom on sweeping rings, and far less dross to grind off the slats. Area-optimal tessellation runs across both [DXF/SVG flat-sheet CAM](../../docs/dxf-svg-flat-sheet.html) and [3D STEP cut-path configuration](../../docs/cut-path-configuration.html) in [RotaryCAM](../../) for rotary and flat-sheet CNC plasma jobs.

## References

- O. O. Pokutnyi, R. R. Salimov, and M. V. Stefanchuk, *Extremal problem of area approximation*, [arXiv:2607.24828](https://arxiv.org/abs/2607.24828) (2026). Proves uniform partitioning is analytically area-optimal for quadratic curves and derives non-uniform area-optimal node placement for cubic curves, with applications to CAD and CNC toolpath generation.
- D. E. McClure and R. A. Vitale, *Polygonal approximation of plane convex bodies*, Journal of Mathematical Analysis and Applications 51(2), 326-358 (1975). Classical `|kappa|^(1/3) ds` asymptotic vertex density for area-optimal polygonal approximation of smooth curves.
- L. Piegl and W. Tiller, *The NURBS Book* (2nd ed., Springer, 1997). Algorithms A2.1, A2.3, and A4.2 for knot-span lookup and exact 1st/2nd derivatives of rational and non-rational B-splines.
