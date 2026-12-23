---
title: "Exact Branch-and-Bound Nesting for High-Value Alloys"
date: 2027-06-17
slug: milp-true-shape-nesting
description: "Why fast heuristic nesters leave expensive stainless, titanium, and AR500 on the skeleton, and how RotaryCAM v1.6's deterministic Branch-and-Bound solver squeezes provable extra yield out of compact high-value nests."
tags: [v1.6, nesting, plasma, fiber-laser, remnants]
author: "Raphael Randschau"
image: /blog/assets/milp-true-shape-nesting-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Squeeze More Parts Out of Exotic Plate"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts, with exact Branch-and-Bound nesting arriving in v1.6."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

When you are burning 100 brackets out of a $240 sheet of 1/4" A36 mild steel, a fast heuristic nester is the right tool. Waiting 15 seconds to shave 3% off the skeleton saves seven dollars, and the operator just wants G-code on the controller.

Swap that sheet for 3/8" (10 mm) 316L stainless, 1/2" AR500 wear plate, 6 mm Grade 5 titanium, or a plate of Inconel 625. One full sheet runs $1,500 to $4,000. On a 12-part job, leaving 6% extra alloy in the skeleton costs more than the cutting time. Worse, failing to fit that twelfth gusset on one sheet forces you to break into a fresh plate for a single piece.

RotaryCAM v1.6 adds an opt-in **Exact MILP Hybrid** nesting strategy powered by a pure-Rust, WebAssembly-compatible, bit-exact Branch-and-Bound solver. On compact single-sheet rectangular nests, it warm-starts from RotaryCAM's fast Sparrow strip nester, searches exact geometric contact positions, and guarantees strict non-regression over the fast baseline. Custom remnant sheets, rack drops, sheet voids, and pinned obstacles continue to route through Sparrow plus Variable Neighborhood Search in the app today, while the underlying core solver already implements polygon-boundary margin geometry for future engine wiring.

![Three-panel engineering diagram comparing fast heuristic strip nesting against RotaryCAM v1.6 Exact MILP Hybrid Branch-and-Bound search with NFP-slice tangent anchors, dual-bound pruning, and core-solver remnant margin erosion.](../assets/milp-true-shape-nesting-overview.png "How Exact MILP Hybrid warm-starts from Sparrow and searches NFP-slice anchors for tighter alloy nests (click to zoom)")

## 1. Why Fast Heuristics Leave Exotic Alloy on the Skeleton

Constructive and local-compaction nesters (like RotaryCAM's Sparrow strip nester) sort parts, place them greedily, and run local slide moves to compact the sheet. For a 150-part mild-steel batch, that speed is hard to beat.

On compact, high-value single-sheet rectangular nests (up to 16 parts by default; configurable up to 64 in preferences, with an internal 32-part solver cap), greedy orderings miss global combinations:

- **Interlocking L-brackets and C-channels:** Rotating one bracket 180 degrees can open an interior pocket large enough for two smaller gussets. A greedy placer rarely flips an earlier part to unlock a pocket three steps later.
- **Opposing right-triangle gussets:** Nesting two 300 x 180 mm brackets hypotenuse-to-hypotenuse collapses strip length by nearly an entire part width, leaving a straight offcut instead of a staircase.

Exact MILP Hybrid is strictly opt-in (`0.0 ms` overhead when off). Jobs above the effective 32-part cap, multi-sheet jobs, custom remnant or void sheets, and runs cancelled before tree search starts fall back immediately to Sparrow so production batches never stall. If an active search is cancelled mid-run, it halts cleanly and returns the best verified layout found so far (or the Sparrow warm-start if nothing beat it), flagged as not having proved full optimality.

| Nesting Mode | Best Fit on the Shop Floor | Part Count Scope | Overhead | Guarantee |
|---|---|---|---|---|
| Sparrow (Default) | Mild steel production sheets, multi-sheet jobs, custom remnants and rack drops | Unlimited (100+ parts) | Sub-second | Fast heuristic compaction |
| Exact MILP Hybrid (v1.6) | Compact single-sheet rectangular nests in 316L, AR500, titanium, Inconel | `<= 16` default (`32` solver max) | Deterministic budget (`15 s` default) | Strict non-regression over Sparrow |

## 2. Warm-Start Baseline and Strict Non-Regression

Every Exact MILP Hybrid run begins with a deterministic fixed-budget Sparrow pass to establish a verified baseline layout, scored by placed part count, total part area, consumed sheet area, bounding-box envelope, and sheet utilization.

Every candidate layout from the search tree is materialized back into real part placements and re-checked against the exact same sheet boundary, kerf-plus-web spacing, and polygon clearance rules before it can replace the baseline. An inline post-verification guard inside the solver and layout comparator enforces strict non-regression:

- It never places fewer parts than the Sparrow baseline.
- It never returns worse sheet utilization when part counts tie.
- When utilization ties, it prefers a tighter bounding box for a cleaner, more reusable drop.

In plain shop terms: exact search can recover extra yield or leave a straighter offcut, and it can never hand you a worse sheet than Sparrow. On $3,000 stainless or titanium plate, that guarantee means operators can turn exact search on without risking a worse drop or an extra sheet change.

> **Stop throwing high-cost alloy into the scrap bin.** RotaryCAM already runs fast Sparrow nesting, irregular remnant tracking, and 4-axis rotary plus flat-sheet plasma/laser CAM completely offline. Test it on your own STEP and DXF parts today: [Download the Free Trial](../../download/thanks.html).

## 3. Exact NFP-Slice Tangent Anchors and Core Remnant Geometry

Coarse pixel grids fail twice on a plasma or fiber laser table: a 5 mm grid misses tight 2 mm kerf-plus-web fits, while a 0.5 mm grid explodes the search tree. Instead, Exact MILP Hybrid generates exact tangent candidate positions from horizontal and vertical No-Fit Polygon (NFP) slices:

```text
Sheet Boundary (inset by sheet edge margin)
+----------------------------------------------+
|  [Placed Part A] : <- NFP X-slice tangent    |
|                  :   (part edge + gap)       |
|..................+..................         |
|  ^ NFP Y-slice   | [Candidate B]   |         |
|  tangent         | exact fit in    |         |
|                  | tight pocket    |         |
+------------------+-----------------+---------+
```

Slice lines are seeded from placed part edges (with kerf-plus-web clearance) and boundary corners. One-dimensional X and Y slice coordinates are deduplicated within `0.001 mm` (`1e-3 mm`), while the resulting 2D candidate anchor points are deduplicated within `0.1 mm`. Every candidate placement is verified against exact polygon clearance and tight sheet-boundary tolerances (`0.0001 mm`).

In the RotaryCAM app today, Exact MILP Hybrid dispatches on single-sheet rectangular nests, while custom remnants, rack drops, sheet voids, and pinned obstacles continue to run through Sparrow plus Variable Neighborhood Search. Inside the core nesting solver library, however, irregular remnant polygon support is already built and unit-tested: it erodes concave remnant boundaries inward using miter-clamped offsetting (capped at a `4x` miter limit), dilates voids and fixed obstacles outward, seeds concave corner anchors, and enforces per-placement edge-margin checks so narrow remnants return a clear diagnostic instead of cutting outside the plate.

## 4. Dual-Bound Pruning, Symmetry Breaking, and Grain Locks

Exact tree search only stays fast on shop hardware when dead branches are pruned early. Exact MILP Hybrid combines four bounds:

1. **Identical-part symmetry breaking:** Duplicate parts sharing the same shape, rotation and mirror permissions, and grain lock collapse into one equivalence class, so the search never wastes time testing identical permutations.
2. **Grain and shape-aware orientation pruning:** Respects brushed-stainless and bend-line grain constraints (free rotation, parallel to X or Y, or fixed angles within `0.5 deg`). Circles collapse to 1 orientation, rectangles reduce modulo `180 deg` (capped at 8 rotations), and mirroring is skipped for rectangular and circular profiles.
3. **Remaining-area upper bound:** Greedily packs the smallest unplaced part areas into the remaining usable sheet area. If the branch cannot possibly match the best placed part count found so far, the entire subtree is pruned immediately.
4. **Guillotine strip-length lower bound:** Once the baseline fits all parts, any new branch must beat the best consumed sheet area using the minimum possible X and Y extent implied by the remaining part area:

```text
Min X extent = max(current X, widest unplaced part, total part area / sheet width)
Min Y extent = max(current Y, tallest unplaced part, total part area / sheet length)
```

If that lower-bound area cannot beat the current best layout (including bounding-box tie-breaking), the branch is pruned. Anchors are ranked by consumed area, bounding box, and position, and capped (default 8 per branch, range 1 to 32). Piece-order branching runs full depth up to 6 parts, depth 3 up to 10, and depth 2 above 10.

## 5. Bit-Exact Determinism Without Wall-Clock Flakiness

Wall-clock timers make Branch-and-Bound flaky: an office workstation and a shop-floor laptop produce different nests for the same job.

Instead of branching on wall-clock time, Exact MILP Hybrid maps the configured search budget (`15 s` by default) deterministically to a fixed node-expansion cap (`1,600` nodes per second, clamped between `1` and `200,000` nodes, or an explicit node override), with cooperative cancellation and zero unsafe memory code. With zero native C/C++ solver dependencies (no HiGHS, CBC, or GLPK), the pure-Rust solver is 100% WebAssembly-compatible (`wasm32`-safe) and produces bit-exact identical nests across desktop studio and gRPC worker architectures. Browser WASM previews currently handle interactive drag, snap, and diagnostics rather than running MILP nesting directly.

At the core solver API level, each run reports nodes explored, nodes pruned, warm-start vs. final sheet utilization (giving the exact yield gain), whether search beat the Sparrow warm-start (boolean), a fallback flag, and whether search proved optimality (only when the tree finishes without hitting the node, candidate, or depth cap). Inside RotaryCAM, pack diagnostics summarize nodes explored, nodes pruned, final utilization, warm-start improvement, and optimality.

Operators configure the **Nesting Strategy**, **Search Budget**, and **Max Parts Threshold** as shop-wide User Preferences via the Pack controls or the right-hand `⋮` User Preferences menu. Parametric per-session overrides are also supported through session settings and recorded in the Timeline (Timeline Op `#71`).

## Shop-Floor Takeaways

- **Reserve exact search for high-value rectangular plate:** Keep Sparrow as your default for mild steel, multi-sheet batches, and custom rack drops; enable Exact MILP Hybrid on compact single-sheet nests of 316L, duplex, titanium, or AR500 where one extra part pays for the search budget immediately.
- **Lock grain and mirror rules first:** Tighter grain constraints shrink the search tree and help the solver prove optimality faster.
- **Check the pack diagnostics:** Strict non-regression guarantees Exact MILP Hybrid can never hurt yield, and the diagnostics summary tells you whether exact search beat the Sparrow baseline and proved full optimality.

Ready to test RotaryCAM offline on your own flat-sheet and rotary tube STEP/DXF files, with no cloud lock-in? [Download the Free Trial](../../download/thanks.html).
