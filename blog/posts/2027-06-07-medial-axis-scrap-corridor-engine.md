---
title: "Mapping Every Scrap Corridor: A 2D Medial-Axis Engine for Dense Plasma and Fiber Laser Nests"
date: 2027-06-07
slug: medial-axis-scrap-corridor-engine
description: "How RotaryCAM v1.6 uses a pure-Rust 2D Medial-Axis and Voronoi scrap-corridor engine to guide lead-in anchors, narrow-web warnings, skeleton chops, and daisy-chain bridges."
tags: [v1.6, nesting, plasma-physics, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/medial-axis-scrap-corridor-engine-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Map Every Scrap Corridor Before You Strike an Arc"
cta_text: "Test RotaryCAM offline on your own dense STEP and DXF nests. Inspect narrow-web warnings, corridor-seeded lead-ins, and safe skeleton chops."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Tightly nested plate is where a plasma or fiber laser table makes its money, and where most cutting failures start. Load 12 mm (1/2 in) A36 plate on a 130 A plasma table with 90 nested brackets, or pack 6 mm stainless flanges onto a 6 kW fiber laser bed, and almost every bad cut happens in the scrap between parts:

- A heavy pierce lands 3 mm from a neighbor's finished edge and blows molten dross onto the bevel.
- A 4 mm scrap web absorbs heat from both sides and melts into a glowing slag bridge.
- An automatic skeleton chop slices too close to a flange and nicks a bolt ear.
- A daisy-chain bridge links two parts across a gap and clips an intervening bracket.

Traditional CAM treats each failure with a separate heuristic: perimeter grids for pierces, pairwise contour checks for thin webs, and ad-hoc line searches for skeleton chops. On dense nests, those passes are slow, inconsistent, and blind to the actual shape of the empty steel.

RotaryCAM v1.6 introduces a pure-Rust, WASM-safe 2D Medial-Axis and Voronoi scrap-corridor engine in `rotary-geom-core`. On the backend, it maps the clearance topology of nested sheets for opt-in flat-sheet planners (at `0.05 mm` chord tolerance) and serializes a `0.25 mm` corridor summary to the browser nesting canvas.

![Three-panel engineering diagram showing a dense flat-sheet nest triangulated with exact-predicate CDT, the extracted 2D medial-axis skeleton graph annotated with clearance radii and narrow-web bottlenecks, and downstream RotaryCAM planners querying that graph for corridor-seeded lead-ins, narrow-web warnings, skeleton chops, daisy-chain bridges, and canvas overlays.](../assets/medial-axis-scrap-corridor-engine-overview.png "One exact-predicate medial-axis engine drives corridor-seeded lead-ins, narrow-web warnings, skeleton chops, daisy-chain bridges, and serialized canvas overlays (click to zoom)")

## 1. Why Grid Heuristics and Pairwise Checks Break Down

When parts sit 6 mm to 10 mm apart on a 1500 x 3000 mm sheet, local sampling breaks down in three ways:

1. **Perimeter grids miss diagonal pockets.** Sampling at a fixed radial offset around one part checks thin strips while missing a wide triangular scrap pocket 14 mm away at a corner junction.
2. **Pairwise web checks scale as $O(m^2)$.** Comparing every contour edge against every other contour slows down on dense nests and misses three-way junctions where three brackets pinch a shared scrap island.
3. **Planners disagree on clearance.** When lead-ins, skeleton chops, and chain bridges each compute their own approximate distances with different tolerances, a chop line can violate the margin the lead-in planner respected.

The clean fix is to model the scrap skeleton explicitly as one 2D domain:

$$\Omega = \text{SheetBoundary} \setminus \bigcup P_i \setminus \bigcup V_j$$

The outer sheet ring is oriented counter-clockwise as the canonical sheet-boundary site, and every nested part $P_i$ and internal void $V_j$ is oriented clockwise with its own site index. Once you extract the medial axis of $\Omega$, every point on the scrap spine tells you two things immediately: the clearance radius $r$ to the nearest wall, and which two walls pinch that corridor.

## 2. Exact-Predicate Triangulation Without Shop-Floor Crashes

Real fabrication geometry breaks naive floating-point triangulators. Shop nests are packed with collinear vertices (tiled rectangular plates and gusset arrays), co-circular vertices (bolt-hole patterns and flanges), and micro-segments on splined DXF arcs that spawn thousands of tiny skeleton hairs.

RotaryCAM v1.6 solves this in `rotary-geom-core` with zero `unsafe` code and strict cross-platform determinism (`libm` and `BTreeMap`, no floating-point hash maps):

1. **Boundary normalization and targeted subdivision.** Contours undergo $10^{-6}\text{ mm}$ snap-rounding deduplication and adaptive chord subdivision down to `0.05 mm`, using `SUBDIV_TARGET_VERTICES = 2,048` as a soft step-size target (`max_seg_len = max(total_perimeter / 2048, chord_tol)`). Because every non-collinear ring edge emits at least one segment, dense nests with more than 2,048 input vertices can exceed 2,048 points; a hard subdivision cap of `MAX_MEDIAL_VERTICES / 2 = 32,768` points bounds memory and runtime.
2. **Exact-predicate Constrained Delaunay Triangulation (CDT).** `CdtBuilder` sorts vertices by 2D Morton code in $O(n \log n)$ time for spatial locality, locates triangles with a flat walk from `last_tri` ($O(n^{1.5})$ expected walk with an $O(n^2)$ linear fallback), and recovers constrained edges via Sloan iterative flipping. Orientation and circumcircle tests use Shewchuk adaptive exact predicates (`orient2d_exact` and `incircle2d_exact`): exact `0.0` collinearity in `orient2d_exact` is resolved by explicit `OnEdge` handling and segment splitting, while exact `0.0` co-circularity in `incircle2d_exact` is broken deterministically by canonical `u32` vertex index (`min(a, d) < min(b, c)`). Collinear grids and co-circular bolt patterns cannot trigger infinite edge-flip loops or crashes.
3. **Medial graph extraction and pruning.** From the interior CDT triangles, the engine builds $M(\Omega) = (V_M, E_M)$. Each medial vertex stores its clearance radius $r$, wall bisector pair `(site_a, site_b)`, and wall contact points `q_a` and `q_b`. Each medial edge records its bottleneck clearance $r_{\min}$ and bottleneck position. Spurious corner hairs below `0.05 mm` are pruned, and graph size is capped at 65,536 vertices (`MAX_MEDIAL_VERTICES`) to bound memory on adversarial nests.

```text
  Part A (site 0)                       Part B (site 1)
  +--------------+                     +--------------+
  |              |     wide pocket     |              |
  |              +---\  (r = 9.4 mm) /-+              |
  |   contour anchor  \      *      /                 |
  |   projected from * \     |     / <- medial spine  |
  |                     |    |    |                   |
  |                     |   [x]   | <- bottleneck     |
  |                     |         |    ||q_a - q_b||  |
  |                     |         |    web = 3.8 mm   |
  +---------------------+         +-------------------+
```

For lead-in seeding, the widest pocket (`*`) near Part A is projected onto Part A's exterior contour to prioritize anchor candidates facing that open corridor. For burn-through detection, `detect_narrow_webs` measures the Euclidean distance $\|q_a - q_b\|$ between the opposing wall contact points (setting `clearance_radius_mm = 0.5 * web_width_mm`), rather than multiplying $2 \times r_{\min}$, so corner triangles do not under-report web width.

> **Stop losing good parts to bad scrap geometry.** RotaryCAM maps your scrap corridors before you post G-code, steering heavy lead-ins toward the widest open pockets and flagging narrow burn-through webs on screen. [Download the Free Trial](../../download/thanks.html) and test it offline on your own STEP and DXF parts.

## 3. One Graph, Five Shop-Floor Integration Seams

`MedialAxisDomain` wraps the graph in three `CsrSpatialGrid2D` indices (boundary segments, interior triangles, and medial vertices) for $O(1)$ amortized point clearance queries. Every medial radius obeys a strict fidelity contract: `|r_medial - d_exact| <= 0.05 mm` against exact Euclidean wall distance.

Five downstream features build on this domain:

| Shop-Floor Feature | Query Primitive | Shop-Floor Impact |
|---|---|---|
| **Corridor-Seeded Lead-Ins** | `widest_corridor_anchor_near` | Projects up to 8 widest-pocket seeds onto each part's exterior contour ahead of perimeter grid sampling, so `FlatScrapPocketLeadPlanner` builds outward lead-ins into open scrap instead of tight gaps. |
| **Narrow-Web Warnings** | `detect_narrow_webs` | Scans medial edges and reports opposing wall contact width ($\|q_a - q_b\|$) against the configured floor. The pack overlay flags thin webs on screen (a standalone Stage 2 guardrail module with plasma/laser floors is also implemented and slated to replace pairwise stock checks). |
| **Medial-Spine Skeleton Chops** | `skeleton_spine_chops` | Places chop cuts perpendicular to long medial spines at pinch-points with guaranteed part-body clearance when both `medial_skeleton_chop_enabled` and `skeleton_dicing.enabled` are active. |
| **Obstacle-Free Daisy-Chain Bridges** | `shortest_corridor_path` | Routes single-kerf Daisy-Chain bridges (`ChainBridgeMode::Chain`) through open corridors around intervening brackets when `enable_medial_corridor_engine` is enabled (twin-rail Micro-Bridge mode remains straight-line). |
| **Interactive Nesting Canvas** | Server-serialized `data-scrap-corridors` JSON | Backend builds `MedialAxisDomain` at `0.25 mm` chord tolerance (capped at 32 bottlenecks and 4 seeds per entry) and streams JSON to `pack-corridor-overlay.js` for live browser rendering. |

On 12 mm mild steel (2.2 mm plasma kerf, 4.5 mm pierce margin), leaving `narrow_web_burn_warning_mm` at `0.0` (auto) computes a `max(2.0 * kerf, 0.5 * thickness)` floor of `6.0 mm` (or you can override it manually, for example to `5.0 mm`). Suppose two gussets pinch a scrap neck to `3.8 mm` ($\|q_a - q_b\| = 3.8\text{ mm}$) along their parallel edges while opening into an `18.8 mm` pocket ($r = 9.4\text{ mm}$) at their chamfers. RotaryCAM flags the `3.8 mm` neck on the canvas, projects the `9.4 mm` pocket seed onto the gusset's chamfer contour as a top-priority anchor, and builds the outward lead-in into that open space at your configured lead-in length and arc radius.

## 4. Verification, Runtime Invariants, and Operator Control

Geometric robustness is verified directly in `rotary-geom-core` with deterministic Rust unit tests covering collinear grids, co-circular hole clusters, and nested L-brackets, asserting exact Euclidean wall clearance and zero triangulation degeneracies.

On the IR audit side, three runtime invariants are implemented in `rotary-ir`:

1. **`S2_MEDIAL_CORRIDOR_PIERCE_CLEARANCE_VIOLATION`:** Flags pierces closer to a part wall than the required margin (`0.05 mm` tolerance).
2. **`S2_MEDIAL_NARROW_WEB_BURN_THROUGH`:** Emits an advisory warning when a web narrows below your burn-through floor (`1e-6 mm` tolerance).
3. **`S2_MEDIAL_CHOP_CLEARANCE_VIOLATION`:** Catches any skeleton chop encroaching on required part-body clearance (`0.05 mm` tolerance).

As part of the remaining v1.6 integration work, the compile-time runner (`evaluate_v16_runtime_invariants`) currently passes empty placeholder vectors to those evaluators, and the `w79_medial_axis_clearance` fuzz oracle validates pre-populated `medialCorridorAudit` metadata or `; ROTARYCAM MEDIAL_*:` G-code comments rather than running geometric triangulation checks directly (with `fuzz_cli` emission still to be wired). Similarly, the browser overlay currently renders server-serialized `0.25 mm` JSON rather than compiling `MedialAxisDomain` into `rotary-cam-wasm`.

Operators keep full control through the right-hand 3-dot Preferences menu (`default_enable_medial_corridor_engine`, `default_narrow_web_burn_warning_mm`, and `default_medial_skeleton_chop_enabled`), with Parametric Timeline Undo/Redo on every change and programmatic sheet inspection via `inspect_sheet_scrap_corridors` in MCP. Both `enable_medial_corridor_engine` and `medial_skeleton_chop_enabled` default to `false` so existing shop setups stay unchanged until you opt in.

## 5. Shop-Floor Takeaways

- **Opt into the medial corridor engine on dense nests.** Enabling `enable_medial_corridor_engine` projects widest-pocket seeds onto part contours ahead of grid sampling, steering lead-ins into open scrap and routing Daisy-Chain bridges around intervening parts.
- **Tune `default_narrow_web_burn_warning_mm` (or leave it on auto)** so fragile webs below `max(2.0 * kerf, 0.5 * thickness)` are flagged on the canvas before they melt into slag bridges.
- **Pair medial skeleton chops with skeleton dicing on heavy plate runs.** Turn on both `skeleton_dicing.enabled` and `medial_skeleton_chop_enabled` to section the scrap skeleton along safe pinch-points with guaranteed part clearance.
- **Use the canvas overlay as a fast pre-cut check.** The browser renders the backend's `0.25 mm` corridor summary (up to 32 bottlenecks and 4 seeds per entry), while the lead-in and chop planners evaluate the same `MedialAxisDomain` engine at `0.05 mm` resolution when compiling G-code.

Ready to see how RotaryCAM handles your tightest plate nests? Test it completely offline on your own STEP and DXF files, inspect the live scrap-corridor overlays, and verify the compiled G-code before you light the torch. [Download the Free Trial](../../download/thanks.html).
