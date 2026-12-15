---
title: "From Recursive Path Subdivision to Area-Optimal 2D Tessellation"
date: 2026-12-14
slug: from-path-subdivision-to-area-optimal-tessellation
description: "Why recursive midpoint Bezier subdivision creates hidden feedrate drops on plasma artwork like the Tree of Life, and how area-optimal curvature tessellation fixes it."
tags: [engineering, flat-sheet, kinematics, g-code]
author: Raphael Randschau
---

Every 2D SVG or DXF spline eventually becomes a chain of `G1` line segments before your plasma table can cut it. Since its first public release, [RotaryCAM](../../) converted cubic Beziers and NURBS curves using classic recursive midpoint subdivision. It is simple, fast, and hits a `0.025 mm` chord tolerance on paper.

On real steel, though, hitting a geometric tolerance is only half the job. When you run a CNC velocity profiler or lookahead planner over that polyline, **how** you placed the vertices matters just as much as **how close** they sit to the original curve.

Here is how recursive subdivision broke feedrate calculations on our Tree of Life artwork fixture, and how switching to area-optimal tessellation fixed it.

## How the Old Algorithm Divided the Tree of Life

Our Tree of Life quick-CAD fixture (`artwork.svg`) contains 70 closed contours and 1,762 cubic Bezier curves. Scaled to a typical 24-inch (610 mm) wall-art sign at `0.025 mm` chord tolerance, the old algorithm ran recursive [de Casteljau midpoint subdivision](https://en.wikipedia.org/wiki/De_Casteljau%27s_algorithm) on every Bezier:

1. Measure the distance of the two interior control points (`P1`, `P2`) from the straight chord `P0 -> P3`.
2. If `0.75 * max(d1, d2) <= 0.025 mm`, emit the chord and stop.
3. Otherwise, split the curve at parameter `t = 0.5` and recurse on both halves.

Because each branch splits independently at `t = 0.5`, adjacent halves of the same smooth curve often stop at different recursion depths. One side passes the flatness check at depth `d`, while its neighbor barely misses and splits one or two levels deeper.

The result is a **dyadic depth cliff**: a sudden 2x to 4x jump in chord length sitting right in the middle of a smooth curve. Across the Tree of Life sign, recursive subdivision produces **526 chord-length cliffs of 3x or greater**.

![Old recursive midpoint subdivision on the Tree of Life artwork showing 526 dyadic chord cliffs and a phantom 1,440 mm/min feedrate drop](../assets/2d-tessellation-old-subdivision.png "Old recursive midpoint subdivision on the 610 mm Tree of Life fixture. On the zoomed 37.4 mm canopy branch, micro-chords (0.20 mm, 0.31 mm) collide with longer chords (0.95 mm, 4.41 mm), triggering a phantom -52% feedrate drop right inside the 85% THC anti-dive lockout zone.")

Look at the zoomed 37.4 mm canopy branch in the figure above. Its 11 chords come out as:

```text
Old chord lengths (mm):
[0.20, 0.31, 0.95, 1.37, 1.74, 4.41, 5.34, 5.89, 6.06, 5.85, 5.26]
```

There are two sudden cliffs on one smooth curve: `0.31 mm -> 0.95 mm` (a `3.06x` jump) and `1.74 mm -> 4.41 mm` (a `2.53x` jump).

## What This Breaks in Feedrate Calculations

A plasma velocity profiler (and most CNC motion planners) computes a safe corner speed at each vertex `i` between the incoming chord `L_prev` and outgoing chord `L_curr`:

```text
L_avg = (L_prev + L_curr) / 2
dj_x  = |dx_curr / L_curr - dx_prev / L_prev|
dj_y  = |dy_curr / L_curr - dy_prev / L_prev|
v_j   = min(F_nom, sqrt(a_max_x * L_avg / dj_x), sqrt(a_max_y * L_avg / dj_y))
```

Notice `L_avg` in the numerator. When recursive subdivision piles up tiny `0.20 mm` and `0.31 mm` micro-chords next to a longer chord:

- **Phantom feedrate drops:** Shrinking `L_avg` makes the profiler think the torch is whipping around a tight kink, even when the underlying spline is smooth. On the zoomed Tree of Life branch (nominal `3,000 mm/min`, `500 mm/s^2` accel), the first vertex slams down to **1,440 mm/min (-52%)** before snapping right back to `3,000 mm/min`.
- **False THC anti-dive lockouts:** Plasma height controllers lock the Z-axis whenever torch speed drops below roughly 85% of programmed feed (`2,550 mm/min` here). A phantom dip trips anti-dive on a smooth sweep, leaving dross or uneven kerf width on clean curves. Across the Tree of Life, 58 curves suffer phantom feedrate spikes above `300 mm/min` under the old algorithm.
- **Wasteful power-of-2 G-code bloat:** On clean circular arcs like the Tree of Life's outer ring, recursive bisection can only pick powers of two (`8, 16, 32`). When 16 chords barely miss `0.025 mm`, it jumps straight to **32 chords** where **18 to 24 chords** already clear tolerance, bloating G-code files and stressing older controller lookahead buffers.

## How the Current Area-Optimal Tessellation Works

Instead of chopping curves blindly at `t = 0.5`, RotaryCAM now uses an **area-optimal 2D parametric tessellator** that places vertices directly by curvature density.

For any smooth 2D spline `r(u) = (x(u), y(u))`, the piecewise-linear approximation that minimizes enclosed area error per chord distributes vertices evenly in the cumulative density:

```text
Phi(u) = integral_a^u ( |x'(t)*y''(t) - y'(t)*x''(t)|^(1/3) + kappa_reg^(1/3) * ||r'(t)|| ) dt
```

That cube-root curvature density `|kappa|^(1/3) ds` puts vertices closer together where curvature rises and lets them open up gradually where the curve flattens out. The small regularization term `kappa_reg = 1e-6 / mm` keeps inflection points and straight sections well behaved so spacing never degenerates.

Here is the pipeline on every smooth Bezier or NURBS span:

1. **Integrate `Phi(u)` and arc length `L`:** Evaluate 16 subintervals with 4-point Gauss-Legendre quadrature to build a cumulative lookup table `Phi(u)` and total integral `Phi_tot`.
2. **Pick the exact integer segment count `N`:** Estimate `N = ceil(sqrt(Phi_tot^3 / (8 * L * tol)))`. Notice `N` can be any integer (`9`, `14`, `18`, `21`), never forced to jump from `16` to `32`.
3. **Invert `Phi(u_k) = (k / N) * Phi_tot`:** Binary-search the 16-bin table and run two iterations of bracketed Newton-Raphson to solve for each exact parameter `u_k`.
4. **Verify every chord with a micro-segment floor:** Check actual sagitta at quarter, mid, and three-quarter points on each chord against `0.025 mm`. If a chord exceeds tolerance and is longer than the `0.05 mm` minimum segment floor, refine cleanly without creating microscopic chatter stubs.

For quadratic Beziers, `det(B'(t), B''(t))` is constant, so uniform `t_k = k / N` is already analytically area-optimal and solves in closed form without quadrature.

## How This Resolves the Feedrate Issues

Running the exact same 610 mm Tree of Life fixture through the area-optimal tessellator transforms both the geometry and the velocity profile.

![Current area-optimal tessellation on the Tree of Life artwork reducing chord cliffs by 99 percent and smoothing the feedrate profile](../assets/2d-tessellation-new-area-optimal.png "Current area-optimal |kappa|^(1/3) ds tessellation on the same 610 mm Tree of Life fixture. Chord cliffs of 3x or more drop from 526 to 5 (-99%), chord lengths grade smoothly, and the feedrate floor rises by +991 mm/min.")

Compare the chord lengths on that exact same 37.4 mm canopy branch:

```text
Old (recursive midpoint, 11 chords):
[0.20, 0.31, 0.95, 1.37, 1.74, 4.41, 5.34, 5.89, 6.06, 5.85, 5.26]

New (area-optimal, 16 chords):
[0.48, 0.91, 1.34, 1.75, 2.11, 2.43, 2.69, 2.89, 3.02, 3.09, 3.09, 3.03, 2.91, 2.76, 2.56, 2.34]
```

The practical shop-floor gains show up immediately:

- **99% fewer chord-length cliffs:** Across the entire Tree of Life artwork, adjacent `>=3x` chord jumps drop from **526** down to **5**, and the 95th-percentile within-curve length ratio falls from **3.72x** to **2.27x**.
- **Steady torch speed and cleaner edges:** On the zoomed branch, the minimum junction speed rises from **1,440 mm/min** to **2,431 mm/min (+991 mm/min)** and transitions straight to full `3,000 mm/min` cut speed with zero sawtooth chatter.
- **No more power-of-2 waste on large arcs:** On the Tree of Life's outer ring, each sweeping arc drops from **32 chords** down to **18 to 24 chords** at the exact same `0.025 mm` tolerance.

If you cut intricate DXF or SVG wall art, signs, or organic brackets on a plasma table, smooth tessellation pays off before the torch even fires. Your velocity profiler sees the true shape of the curve instead of artifacts from a binary tree, your THC stays engaged through sweeping arcs, and your steel comes off the slats with far less dross to grind.
