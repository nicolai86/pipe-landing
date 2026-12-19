---
title: "Faster 2D True-Shape Nesting and Real-Time Magnetic Snapping on Remnant Sheets"
date: 2027-01-08
slug: true-shape-plasma-nesting-remnant-magnetic-snapping
description: "How RotaryCAM pairs multi-core true-shape nesting with plasma-aware physics, and runs the exact same collision math live on the canvas for 60 FPS kerf-safe snapping on remnants."
tags: [engineering, nesting, remnants, sheet-metal, plasma, rust]
author: "Raphael Randschau"
image: /blog/assets/nesting-cde-wasm-og.png
cta_kicker: "TRUE-SHAPE NESTING IN ROTARYCAM v1.0"
cta_title: "Nest your own gussets on a remnant and drag them by hand"
cta_text: "Drop in DXF parts, auto-nest on a full sheet or photo-traced drop, nudge parts with kerf-safe snapping, and post offline."
---

Drop 40 irregular gussets, frame tabs, and shock mounts onto a `4x8 ft (2438 x 1219 mm)` sheet of `1/4 in (6.35 mm)` steel, hit **Auto-Nest**, and watch what happens in most shop CAM packages. Either the nester stalls for 45 seconds trying to squeeze another 2% out of the drop, or it finishes quickly by packing rectangular bounding boxes that waste half the sheet. Then, when you grab one bracket by hand to tuck it into a corner on a concave remnant drop, the canvas stutters at 8 frames per second or lets you silently overlap a neighbor's kerf zone.

Legacy commercial nesters stall for a simple reason: they rely on precomputed No-Fit Polygons (pairwise part-pair lookup tables). That works fine if you lock every part to `90°` or `180°` steps, but the moment you unlock fine rotation angles (`1° to 5°`) across 40 unique parts, or trace a one-off irregular remnant with a camera, the pairwise rotation cache explodes. Worse, most CAM apps write a second, dumbed-down JavaScript collision check for manual canvas dragging, so what looks clear on screen can still clip a kerf edge at the table.

[RotaryCAM](../../) solves both problems with one unified, **100% offline** geometry engine inspired by KU Leuven's 2026 `jagua-rs` and `Sparrow` nesting research. Whether you are running RotaryCAM offline on a shop-floor PC (where the local workspace runs in your browser over `localhost` with zero cloud or internet dependency) or dragging parts by hand on a camera-traced remnant, the **exact same collision engine** powers both multi-core auto-nesting and live 60 FPS magnetic snapping.

![Three-panel overview of RotaryCAM's decoupled nesting engine: inscribed surrogate circles for fast rejection, 6-core multi-start nesting with plasma-aware scoring, and 60 FPS kerf-safe magnetic snapping on a concave remnant sheet.](../assets/nesting-cde-wasm-overview.png "Unified 2D nesting and live magnetic snapping in RotaryCAM (click to zoom). Panel 1: inscribed surrogate circles reject misses and confirm deep overlaps without touching polygon edges. Panel 2: six parallel CPU cores explore distinct starting layouts while sharing strictly tighter zero-overlap nests. Panel 3: the identical collision engine runs live in the canvas for 60 FPS kerf-safe snapping against sibling parts, sheet margins, concave remnants, and pre-cut voids.")

## Why Decoupling Geometry Makes Your Sheet Nest Tighter and Faster

During true-shape nesting, over 90% of CPU time goes into answering two simple questions: *"Does this placement overlap anything?"* and *"If it does, how deep is the overlap?"*

By separating collision math from the search strategy, RotaryCAM avoids the pairwise rotation-table bottleneck completely and evaluates candidate placements through three fast filters:

1. **Instant Broad-Phase Rejection:** Parts nowhere near each other are skipped in nanoseconds, freeing up to six CPU cores to test radically different starting layouts (area strips, interlocked periodic pairs, height strips, and gravity-packed clusters) instead of running six copies of the same guess.
2. **Inscribed Surrogate Circles:** Every part carries a tight outer bounding circle plus up to five strictly inscribed interior circles (starting from the part's [pole of inaccessibility](https://en.wikipedia.org/wiki/Pole_of_inaccessibility), shrunk `0.5%` inward). Deep overlaps confirm immediately without checking individual polygon edges.
3. **Early-Exit Overlap Pruning:** Whenever the optimizer tests a move that already exceeds its current best overlap budget, it aborts on the spot instead of wasting cycles measuring bad placements.

On a standard shop PC, that architecture nests **200 mixed shop parts (`5.0 mm` gap) to 75.1% utilization in 79 ms**, and compacts 43 irregular shapes to **84.6% utilization in 434 ms** (`+5.2%` yield over the initial constructive pass, shortening the cut strip by `116 mm / 4.6 in` with zero overlaps). In **Pack Tighter** (`1.5 s`) or **Deep Pack** (`4 s`) mode, up to six parallel cores run 70% exploration and 30% tight compression while explicitly maximizing your usable rectangular guillotine remnant drop.

## Plasma-Aware Nesting: Tight Yield Without Table Crashes

Generic open-source nesters pack polygons tightly on screen and create disasters on a water table. In CNC plasma cutting, safe spacing is never uniform: a part needs web strength along cut edges, extra room for molten pierce blow-out, grain-aligned bend lines on formed brackets, and clean sequencing along shared common-line seams. Because RotaryCAM's collision engine is decoupled and fast, it enforces five real plasma-table rules directly during placement (pairing with [Tutorial 3.7: Fabrication-Aware Smart CAM](../../docs/tutorial-smart-cam.html)):

- **Per-Part Grain & Bend-Axis Locks:** Unfolded 3D STEP sheet-metal parts with tight bend radii (`R/t < 2.0`) or crack-sensitive alloys (`6061-T6`, `AR400`, `HSLA`) automatically lock cross-grain (`0°/180°` perpendicular to the sheet's rolling direction) so outer bend fibers never crack at the press brake, while flat gussets and washers in the exact same nest remain free to rotate in `1° to 5°` steps.
- **Pierce-Zone & Lead-In Clearance Halo:** A `3.0 mm (0.12 in)` part-to-part web is plenty between two finished edges, but piercing `1/4 in` steel typically needs a `4 to 6 mm` lead-in. RotaryCAM scores exterior pierce halos so lead-ins naturally land in open scrap bays instead of squeezing against a neighboring part or pre-cut remnant void.
- **Water-Table Slat-Gap Tip-Up Avoidance:** Enter your table's actual slat spacing (for example, `76.2 mm / 3 in` slats) and orientation. Small parts narrower than `1.25x` your slat pitch are steered so their center of gravity rests over a slat spine instead of dropping unsupported into the gap between two slats.
- **Thin-Sheet Thermal Dispersal:** A 2D heat-density grid tracks cumulative pierces per zone (`1 + 0.75x interior cutouts`) and spreads high-pierce parts across the sheet so `14 ga` to `16 ga` steel does not warp upward into the torch mid-nest.
- **Common-Line Mating, Part-in-Hole Nesting & True `G02`/`G03` Arcs:** RotaryCAM supports shared `1x kerf` common-line cutting and nests small tabs or washers inside large flange bores. Physically, a single `1x kerf` shared pass puts the square right-hand CW plasma swirl edge on one part and the slight bevel on its neighbor, so common-line seams are best used on non-datum or weld-prep edges; downstream, RotaryCAM splits common-line clusters into internal divider passes (with solid-start offsets and kerf-stop pullback to keep arcs out of open T-junction voids, pairing cleanly with [our 10 kHz Hardware THC](../../plasma-thc.html)) followed by CW outer perimeter trails. Crucially, the polygon envelope is used *only* for fast collision checks: true circular holes and `G02`/`G03` arcs are preserved untouched in your final G-code, never faceted into jerky `G01` chords.

![Live RotaryCAM Stock Nesting workspace showing 11 nested parts on a 4x8 ft sheet with Photo Remnant, Keep-Out zones, Common-line cutting toggle, usable remnant readout, and compiled G-code side by side.](../../docs/assets/unfold-3-flat-pack-nest.png "Live RotaryCAM Stock Nesting canvas (click to zoom). Unfolded brackets and flat washers nest tightly on a 4x8 ft (2438 x 1219 mm) sheet with live usable-remnant tracking (1914 x 1118 mm), one-click Photo Remnant import, Keep-Out zones, and Common-line cutting.")

## Zero-Jitter Magnetic Snapping on Concave Remnants

Fabricators rarely leave an auto-nest 100% untouched. You want to drop a rush bracket onto a camera-traced scrap plate using [Tutorial 2.6: Photo-to-Remnant Nesting](../../docs/photo-remnant-nesting.html), rotate it `90°`, and tuck it cleanly against a neighbor with [Tutorial 2.4: Interactive Canvas Controls](../../docs/interactive-canvas-controls.html).

Because RotaryCAM compiles the exact same collision engine to [WebAssembly](https://en.wikipedia.org/wiki/WebAssembly) for the local canvas UI, manual dragging runs the exact same geometry rules as the auto-nester:

- **Zero-Jitter Gusset & Corner Sliding:** Instead of approximate push-back that chatters on sharp gusset tips, parts glide smoothly along neighboring edges and settle cleanly into tight concave pockets without crossing remnant bay corners or pre-cut voids.
- **Kerf-Safe Magnetic Capture & Escape:** Drag within `6.0 mm (0.24 in)` of a neighboring part or sheet edge and the part snaps cleanly to your configured gap (plus a `0.05 mm / 0.002 in` safety pad). Drag into an overlap and the solver immediately slides the part to the nearest legal collision-free pose within `35.0 mm (1.38 in)`.
- **Guaranteed 60 FPS Canvas Response:** Every interactive drag frame is capped at `24` narrow-phase evaluations, keeping dragging butter-smooth even on a full `5x10 ft (3048 x 1524 mm)` nest.

## Deterministic Repeatability & Crash-Free Geometry

While the high-level architecture of decoupling a Collision Detection Engine from an overlap-compacting optimizer was inspired by Gardeyn, Vanden Berghe, and Wauters' 2026 `jagua-rs` and `Sparrow` research, RotaryCAM's entire 2D nesting suite is an **independent clean-room implementation written from scratch in pure Rust**.

On the shop floor, that gives you two practical guarantees: memory-safe geometry code means a malformed customer DXF will never crash your nest mid-shift, and seeded determinism means re-opening a customer job six months later reproduces the exact same sheet layout, remnant drop, and cut sequence.

<details>
<summary>Under the hood: surrogate circle construction, bounded early-exit & 3-stage SAT snap solver</summary>

RotaryCAM's decoupled Collision Detection Engine separates static shape preprocessing from per-move queries so both the multi-core native compactor and single-threaded browser WASM build execute identical deterministic math (zero `unsafe` Rust, deterministic `SplitMix64` PRNG):

<ol>
<li>
<strong>Surrogate Model Construction:</strong>
Each polygon builds a tight <a href="https://en.wikipedia.org/wiki/Smallest-circle_problem" target="_blank" rel="noopener noreferrer">bounding circle</a> plus up to five strictly inscribed surrogate circles. For exact outer loops, the primary circle uses the exact <a href="https://en.wikipedia.org/wiki/Pole_of_inaccessibility" target="_blank" rel="noopener noreferrer">pole of inaccessibility</a> shrunk by <code>0.995x</code>; up to four secondary poles are sampled from convex-component centroids with signed boundary distance <code>&gt;= max(0.28 * r_0, 0.5 mm)</code> and mutual center separation <code>&gt; 0.55 * (r_i + r_j)</code>, sorted in descending radius order. For convex-hull super-clusters (periodic tiles), poles are computed strictly inside each individual convex component so concave bays never produce false interior hits.
</li>

<li>
<strong>X-Sorted AABB Sweep &amp; Monotonic Bounded Early-Exit Penetration:</strong>
During <a href="https://en.wikipedia.org/wiki/Guided_local_search" target="_blank" rel="noopener noreferrer">Guided Local Search</a> and Ruin-and-Recreate, an X-sorted AABB sweep avoids tree-rebalance overhead across millions of evaluations. Evaluating a candidate pose passes the current best overlap budget <code>max_allowed</code>: each neighbor pair checks bounding-circle separation, descending-radius PIA circle overlap (returning immediately if circle overlap alone exceeds <code>max_allowed</code>), and exact convex-component <a href="https://en.wikipedia.org/wiki/Hyperplane_separation_theorem" target="_blank" rel="noopener noreferrer">Separating Axis Theorem (SAT)</a> penetration. Because pairwise penetration terms are non-negative, accumulation aborts early the instant the running total exceeds <code>max_allowed</code>.
</li>

<li>
<strong>Dual-<code>EdgeBvh</code> Concave Remnant &amp; 3-Stage SAT MTV Magnetic Snap:</strong>
Interactive canvas dragging queries a unified hazard scene covering sibling parts, rectangular sheet margins, concave remnant polygons, and pre-cut voids via a dual <a href="https://en.wikipedia.org/wiki/Bounding_volume_hierarchy" target="_blank" rel="noopener noreferrer">bounding volume hierarchy (EdgeBvh)</a> so narrow protruding corners crossing a bay edge never slip through vertex-only containment tests. Each drag frame runs a 3-stage certified snap solver (direct Minimum Translation Vector escape, tangent slide along the blocking normal, and corner pocket settle) capped at <code>MAX_SNAP_EVALS = 24</code> narrow-phase checks, returning an exact collision-free delta <code>(snap_dx, snap_dy)</code> with verified clearance <code>&gt;= gap + 0.05 mm</code>.
</li>
</ol>

</details>

## References

1. Gardeyn, J., Vanden Berghe, G., & Wauters, T. (2026). *Decoupling Geometry from Optimization in 2D Irregular Cutting and Packing Problems: An Open-Source Collision Detection Engine*. INFORMS Journal on Computing, 38(5), 1761-1775. [doi:10.1287/ijoc.2024.1025](https://doi.org/10.1287/ijoc.2024.1025).
2. Gardeyn, J., Vanden Berghe, G., & Wauters, T. (2025). *Sparrow: An open-source heuristic to reboot 2D nesting research*. [arXiv:2509.13329](https://arxiv.org/abs/2509.13329).
