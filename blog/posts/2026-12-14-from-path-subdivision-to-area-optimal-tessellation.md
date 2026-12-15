---
title: "From Recursive Path Subdivision to Area-Optimal 2D Tessellation"
date: 2026-12-14
slug: from-path-subdivision-to-area-optimal-tessellation
description: "Why recursive midpoint Bezier subdivision distorts discrete curvature and cornering speed estimates on plasma artwork like the Tree of Life, and how area-optimal tessellation fixes it."
tags: [engineering, flat-sheet, kinematics, g-code]
author: Raphael Randschau
---

When a CNC plasma CAM pipeline imports 2D SVG or DXF splines, it has to turn smooth Bezier and NURBS curves into something the rest of the pipeline can offset, nest, and cut. Many modern CAM systems (including [RotaryCAM](../../)'s own biarc fitter) convert splines into `G2`/`G3` circular arcs for controllers that support them. Even so, polyline tessellation into `G1` chords still underpins kerf offsetting, planar-map healing, nesting, simulation, and any controller or mode that outputs linear moves.

For a long time, RotaryCAM tessellated 2D cubic Beziers and NURBS curves using classic recursive midpoint subdivision. It is simple, fast, and hits a `0.025 mm` chord tolerance on paper.

On intricate variable-curvature artwork, though, hitting a geometric tolerance is only half the job. When a velocity profiler estimates local curvature and safe cornering speed from that polyline, **how** you distribute the vertices matters just as much as **how close** they sit to the original curve.

Here is how recursive subdivision distorted feedrate calculations on our Tree of Life artwork fixture, and how switching to area-optimal tessellation fixed it.

## How the Old Algorithm Divided the Tree of Life

Our Tree of Life quick-CAD fixture (`artwork.svg`) contains 70 closed contours and 1,762 cubic Bezier curves. Scaled to a 24-inch (610 mm) wall-art sign at `0.025 mm` chord tolerance, the old algorithm ran recursive de Casteljau midpoint subdivision on every Bezier:

1. Measure the distance of the two interior control points (`P1`, `P2`) from the straight chord `P0 -> P3`.
2. If `0.75 * max(d1, d2) <= 0.025 mm`, emit the chord and stop.
3. Otherwise, split the curve at parameter `t = 0.5` and recurse on both halves.

Because each branch splits independently at `t = 0.5`, adjacent halves of the same smooth curve often stop at different recursion depths. One side clears tolerance at depth `d`, while its neighbor barely misses and splits one or two levels deeper.

The result is a **dyadic depth cliff**: an abrupt 3x to 7x jump in adjacent chord length sitting right on a smooth curve. Across the Tree of Life sign, recursive subdivision produces **526 chord-length cliffs of 3x or greater**.

![Old recursive midpoint subdivision on the Tree of Life artwork showing 526 dyadic chord cliffs and an +899 mm/min cornering speed overshoot](../assets/2d-tessellation-old-subdivision.png "Old recursive midpoint subdivision on the 610 mm Tree of Life fixture. On the zoomed 7.1 mm leaf bend, a 7.2x dyadic depth cliff (1.23 mm into 0.17 mm) biases discrete curvature low and overshoots the true physical centripetal speed limit by +899 mm/min.")

Look at the zoomed 7.1 mm leaf bend in the figure above. Its 8 chords come out as:

```text
Old chord lengths (mm):
[1.23, 0.17, 0.13, 0.12, 0.17, 0.60, 1.03, 3.69]
```

Right as the path enters the tight bend, chord length plunges from `1.23 mm` to `0.17 mm` (a `7.2x` cliff). Leaving the bend, it jumps straight back from `0.17 mm` to `0.60 mm` (`3.5x`) and then `3.69 mm`.

## What This Breaks in Feedrate Calculations

A velocity profiler estimates the safe cornering speed at vertex `i` between incoming chord `L_prev` and outgoing chord `L_curr` from the change in unit tangent vector `|dt|`:

```text
L_avg = (L_prev + L_curr) / 2
k_est = |t_curr - t_prev| / L_avg
v_j   = min(F_nom, sqrt(a_max / k_est)) = min(F_nom, sqrt(a_max * L_avg / |dt|))
```

On a **constant-curvature** circular arc (`kappa = 1 / R`), the tangent change scales with chord length (`|dt| ≈ kappa * L_avg`), so `L_avg` cancels out and `v_j ≈ sqrt(a_max * R)` regardless of chord length.

The trouble starts when **curvature is changing rapidly** across an asymmetric dyadic depth cliff, and when G-code hits real controller constraints:

- **Curvature-sampling distortion across depth cliffs:** On the zoomed Tree of Life leaf bend (`3,000 mm/min` nominal, `500 mm/s^2` accel), the first vertex sits right at the `1.23 mm -> 0.17 mm` cliff. Because `L_avg = 0.70 mm` is dominated by the long `1.23 mm` chord from the flatter entry, `k_est = |dt| / L_avg` smears the tight bend across that long flat chord and underestimates true local curvature. The profiler commands **2,418 mm/min** where the true physical centripetal limit `sqrt(a_max / kappa)` is **1,519 mm/min**: a **+899 mm/min (+59%) speed overshoot**. Entering a tight leaf bend that far above the gantry's acceleration limit causes late braking, `G64` path-blending washout, or mechanical jerk. Across all 1,729 multi-chord curves in the Tree of Life, 218 curves suffer `>200 mm/min` speed estimation errors that are more than 1.5x worse than area-optimal tessellation (90th-percentile error: **256 mm/min**).
- **Coordinate quantization sensitivity on micro-chords:** Recursive subdivision has no physical minimum segment floor beyond a hard recursion depth cap. When G-code coordinates are formatted to finite controller precision (such as `0.01 mm` or `0.001 in`), tiny unguarded micro-chords amplify rounding error into angular jitter in `|dt|`, injecting noise into the controller's own lookahead planner.
- **Power-of-2 G-code bloat on clean arcs:** On gentle circular arcs like the Tree of Life's outer ring, recursive bisection can only pick powers of two (`8, 16, 32`). When 16 chords barely miss `0.025 mm`, it jumps straight to **32 chords** where **18 to 24 chords** already clear tolerance. Across the outer ring alone, recursive subdivision emits **352 chords** where **277** suffice (`+27%` extra `G1` blocks), burning lookahead buffer slots on older controllers.

## How the Current Area-Optimal Tessellation Works

Instead of bisecting curves blindly at `t = 0.5`, RotaryCAM now uses an **area-optimal 2D parametric tessellator** (implemented in `rotary-geom-core/src/area_spline_discretizer.rs`) that places vertices directly by curvature density.

For any smooth 2D spline `r(u) = (x(u), y(u))`, the piecewise-linear approximation that minimizes enclosed area error per chord distributes vertices evenly in the cumulative density:

```text
Phi(u) = integral_a^u ( |x'(t)*y''(t) - y'(t)*x''(t)|^(1/3) + kappa_reg^(1/3) * ||r'(t)|| ) dt
```

That cube-root curvature density `|kappa|^(1/3) ds` packs vertices smoothly as curvature rises and opens them up gradually as the curve straightens. The small regularization term `kappa_reg = 1e-6 / mm` keeps inflection points and flat spans well behaved so spacing never degenerates.

Here is the pipeline on every smooth Bezier or NURBS span:

1. **Integrate `Phi(u)` and arc length `L`:** Evaluate 16 subintervals with 4-point Gauss-Legendre quadrature to build a cumulative lookup table `Phi(u)` and total integral `Phi_tot`.
2. **Pick the exact integer segment count `N`:** Estimate `N = ceil(sqrt(Phi_tot^3 / (8 * L * tol)))`. Because `N` can be any integer (`9`, `14`, `18`, `21`), gentle arcs are never forced to jump from `16` to `32`.
3. **Invert `Phi(u_k) = (k / N) * Phi_tot`:** Binary-search the 16-bin table and run two iterations of bracketed Newton-Raphson to solve for each exact parameter `u_k`.
4. **Verify every chord with a minimum-segment floor:** Check actual sagitta at quarter, mid, and three-quarter points on each chord against `0.025 mm`. If a chord exceeds tolerance and is longer than the `0.05 mm` minimum segment floor, refine cleanly without emitting microscopic rounding-noise stubs.

For quadratic Beziers, `det(B'(t), B''(t))` is constant, so uniform `t_k = k / N` is already analytically area-optimal (as shown in Pokutnyi, Salimov, and Stefanchuk, [arXiv:2607.24828](https://arxiv.org/abs/2607.24828)) and solves in closed form without quadrature. For 2D rational and non-rational NURBS curves, `area_spline_discretizer.rs` evaluates exact first and second derivatives `(C(u), C'(u), C''(u))` via Piegl and Tiller Algorithms A2.1, A2.3, and A4.2.

## How This Resolves the Feedrate Issues

Running the exact same 610 mm Tree of Life fixture through the area-optimal tessellator eliminates the dyadic cliffs and locks the discrete velocity profile onto the true physical curve.

![Current area-optimal tessellation on the Tree of Life artwork reducing chord cliffs by 99 percent and tracking true cornering speed within 23 mm/min](../assets/2d-tessellation-new-area-optimal.png "Current area-optimal |kappa|^(1/3) ds tessellation on the same 610 mm Tree of Life fixture. Chord cliffs of 3x or more drop from 526 to 5 (-99%), and discrete profiler speed tracks the true analytical limit sqrt(a_max / kappa) within 23 mm/min max error.")

Compare the chord lengths on that exact same 7.1 mm leaf bend:

```text
Old (recursive midpoint, 8 chords):
[1.23, 0.17, 0.13, 0.12, 0.17, 0.60, 1.03, 3.69]

New (area-optimal, 16 chords):
[0.44, 0.50, 0.25, 0.17, 0.12, 0.10, 0.11, 0.15, 0.20, 0.27, 0.34, 0.44, 0.57, 0.78, 1.45, 1.25]
```

The improvements show up directly in the profiler numbers and on the table:

- **39x lower speed error on the zoomed bend (and -57% p90 error artwork-wide):** On the zoomed leaf bend, maximum error against the true analytical speed limit `sqrt(a_max / kappa)` drops from **+899 mm/min** down to **23 mm/min**. Across all 1,729 multi-chord curves in the Tree of Life, 90th-percentile speed estimation error drops from **256 mm/min** to **111 mm/min (-57%)**.
- **99% fewer chord-length cliffs:** Adjacent `>=3x` chord jumps across the entire Tree of Life drop from **526** down to **5**, so discrete tangent differences stay well-conditioned through every bend entry and exit.
- **21.3% fewer G1 blocks on the outer ring:** Dropping the power-of-2 constraint cuts the Tree of Life's outer ring from **352 chords** to **277 chords** at the exact same `0.025 mm` chord tolerance, leaving more lookahead headroom for your CNC controller.

Whether you finish with `G2`/`G3` biarc fitting or stream `G1` polylines straight to a table, starting from an area-optimal tessellation means every downstream step sees the true curvature of your part instead of artifacts from a binary subdivision tree.

## References

- O. O. Pokutnyi, R. R. Salimov, and M. V. Stefanchuk, *Extremal problem of area approximation*, [arXiv:2607.24828](https://arxiv.org/abs/2607.24828) (2026). Proves uniform partitioning is analytically area-optimal for quadratic curves and derives non-uniform area-optimal node placement for cubic curves, with applications to CAD and CNC toolpath generation.
- D. E. McClure and R. A. Vitale, *Polygonal approximation of plane convex bodies*, Journal of Mathematical Analysis and Applications 51(2), 326-358 (1975). Classical `|kappa|^(1/3) ds` asymptotic vertex density for area-optimal polygonal approximation of smooth curves.
- L. Piegl and W. Tiller, *The NURBS Book* (2nd ed., Springer, 1997). Algorithms A2.1, A2.3, and A4.2 for knot-span lookup and exact 1st/2nd derivatives of rational and non-rational B-splines.
