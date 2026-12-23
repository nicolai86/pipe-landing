---
title: "Cut Nested Windows Clean and Keep Sharp Outer Corners Crisp with Cut-Graph v2"
date: 2027-03-20
slug: common-line-serpentine-and-chain-v2
description: "How RotaryCAM v1.3 sequences multi-level nested cutouts with an all-pairs containment forest, trims rapid travel via continuous entry search, and extends THC-locked exterior corner loops across linked and serpentine nests."
tags: [v1.3, nesting, plasma-physics, thc, toolpath]
author: "Raphael Randschau"
image: /blog/assets/common-line-serpentine-and-chain-v2-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Cut Nested Windows Clean and Keep Corners Crisp"
cta_text: "Try RotaryCAM offline on your own flat-sheet DXF and STEP nests. Zero cloud lock-in, full G-code simulation."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Picture a 10 mm (3/8 in) mild steel plate on your water table. You nested two small gussets inside the lightening window of a mounting frame to save scrap, and grouped the rest of the sheet with common-line and chain-bridge cuts to save pierces. Halfway through, the torch severs the frame perimeter before cutting the gussets inside its window. The frame drops onto a slat, the inside blanks tilt out of plane, and the next pierce blows through a crooked edge.

Meanwhile, two quieter problems eat into your margin on every sheet. First, rapid traverses zigzag across a 1.5 m x 3 m (5 ft x 10 ft) plate because each closed loop starts at an arbitrary CAD vertex instead of near where the torch just extinguished. Second, sharp 90-degree outer corners on linked chain-bridge and serpentine nests round off or pick up divots because the torch decelerates while Torch Height Control (THC) sees rising arc voltage and drives the nozzle downward.

In RotaryCAM v1.3, **Cut-Graph v2** fixes all three failures under one deterministic engine: an all-pairs Matryoshka containment-forest sequencer with Clark-Evans adaptive routing, continuous entry-point search with hysteresis, and a shared corner-loop safety context with contour-local THC lock windows.

![Three-panel engineering diagram showing an all-pairs Matryoshka containment-forest DAG, continuous entry-point search reducing rapid traverse distance, and a shared corner-loop safety check with baked THC lock windows](../assets/common-line-serpentine-and-chain-v2-overview.png "Cut-Graph v2: containment-forest sequencing, continuous entry search, and THC-locked exterior corner loops (click to zoom)")

## 1. All-Pairs Matryoshka Containment-Forest Sequencing

When a flat sheet only contains simple single parts, basic hole-before-outer sorting is enough. Real production nests are rarely that tidy. One sheet often mixes plain standalone parts, common-line clusters, chain-bridge groups, serpentine runners, and multi-level "Matryoshka" cutouts (small brackets nested inside the window of a medium gusset, which itself sits inside a large frame).

Older index-order containment checks assume a parent contour always appears after its child in the pack list (`idx_p > idx_c`). The moment parts are reordered or grouped into common-line clusters and linked trees, that index ordering breaks. A host outer can fire before an enclosed child part has even started.

Cut-Graph v2 replaces index assumptions with an **all-pairs `(i, j)` Matryoshka containment forest** across all nested sheet parts prior to common-line, chain-bridge, and serpentine grouping:

```text
  [Frame Outer (Depth 2)]
         ^
         | must cut after
  [Window Gusset (Depth 1)]       [Standalone Bracket (Depth 0)]
         ^
         | must cut after
  [Inner Shim (Depth 0)]          ready_set = { Inner Shim, Standalone Bracket }
```

Here is how the sequencer builds and runs that graph in under `5 ms` for 100 parts:

1. **True all-pairs Matryoshka containment:** In production flat-pack compilation, `FlatContainmentSequencer` tests every nested `PackPieceEntry` part against every other part `(i, j)` to build strict host-child precedence edges before common-line clustering and chain-bridge or serpentine emission run.
2. **Explicit Kahn cycle certification:** Kahn's topological sort assigns `Depth 0` to innermost zero-prerequisite parts (seeding `ready_set`), increments depth outward toward enclosing hosts, and certifies the graph is a valid DAG. If corrupt geometry creates an impossible mutual containment cycle, the planner rejects it explicitly instead of silently emitting broken cut order.
3. **`O(1)`-amortized `ready_set` dispatch:** Only parts with zero unfinished children enter the `ready_set`. Completing a child decrements its parent's counter and unlocks it automatically. Scoring also penalizes rapid crossings over freshly severed slugs likely to tip up on a slat.

### Clark-Evans `R` Adaptive Routing

Different plate layouts call for different routing priorities. Upfront, the sequencer computes the **Clark-Evans nearest-neighbor dispersion index (`R`)** once over all work-unit centroids on the sheet, using a Minkowski-buffered 2D convex hull with a minimum-area oriented bounding box (OBB) guard so concentric nested rings and narrow 1D strips (`major / minor > 8.0`) never skew the area estimate. That single `R` value drives piecewise-linear routing weights: on tightly clustered nests (`R <= 0.65`), rapid travel distance (`0.55`), local density (`0.25`), and parent unlocking (`0.20`) carry higher weight; on uniform or dispersed layouts (`R >= 1.20`), distance weight drops (`0.35`) and thermal-dispersion weight rises (up to `0.50`) when `ThermalDispersed` mode is active so heat spreads evenly across the plate.

## 2. Continuous Entry-Point Search with Hysteresis

Even with clean cut order, fixed CAD start vertices waste machine time. If the torch finishes at `(1420, 380)` and the next closed outer loop or chain-bridge root defaults to `(1810, 740)`, you burn over `530 mm` of rapid air travel on one transition. Across a 60-part nest, those detours add 15 to 25 meters of wasted gantry travel per sheet.

Cut-Graph v2 tracks where the torch last extinguished and pairs it with your table's sheet datum selection (a 6-variant `FlatDatumOrigin` enum mapping to 5 sheet-space datum points: bottom-left, bottom-right, top-left, top-right, and sheet center, with moving-workpiece X mode anchored at bottom-left). On the shop floor, that means the very first pierce starts near where your gantry actually homes on the plate, and every subsequent closed outer cluster loop or chain-bridge root searches continuously along valid cut edges to start as close as possible to the prior exit. A configurable hysteresis threshold (default `0.5 mm`) prevents near-ties from jittering pierce locations between runs.

> **Stop losing nested blanks to dropped frames and wasted air travel.** Cut-Graph v2 sequences every interior child strictly before its host separates from the skeleton and starts every loop near the prior exit. [Download the Free Trial](../../download/thanks.html) and test your toughest nested DXF or STEP sheets offline.

## 3. Unified Corner-Loop Safety Across Mixed Cut Graphs

In plasma cutting, a sharp 90-degree outer corner forces the gantry to decelerate to near zero, change direction, and re-accelerate, widening the kerf and rounding the corner. An **exterior corner loop** solves this: the torch drives past the vertex into scrap, loops around in a smooth arc, and re-enters the next edge at full speed, leaving a crisp square corner.

Previously, exterior corner loops only worked on basic common-line cuts. Linked chain-bridge nests and serpentine groups lacked shared clearance checks for neighbor parts, bridge rails, and open-kerf crossings.

In v1.3, the three grouped and linked flat emitters (common-line clusters, chain-bridge tree walks, and serpentine groups) share one unified corner-loop safety context (`FlatPackCornerLoopSafetyContext`), while standalone flat-pack parts continue to use their dedicated validator (`FlatPackCornerLoopValidator`). Before injecting any loop on grouped or linked nests, the shared context enforces five hard checks:

| Safety Check | What It Protects | Rule / Threshold |
| :--- | :--- | :--- |
| **Sibling clearance** | Adjacent parts | Minimum clearance `>= 0.5k - 0.05 mm` (`k` = kerf width) |
| **Sheet bounds** | Plate edge | Full loop sweep stays inside the stock boundary with a `>= 0.5k` inset margin |
| **Open-kerf & T-junction** | Arc stability | Minimum `>= 0.75k` clearance from committed open kerfs and `>= max(corner_loop_junction_exclusion_mm, 1.5k)` (default `2.0 mm`) from T-junctions |
| **Bridge & runner integrity** | Chain-bridge rails & serpentine spines | Minimum `>= max(corner_loop_junction_exclusion_mm, 2.0k)` from bridge/runner anchors and `>= 0.5k + 1.0 mm` from rail segments |
| **Geometry & scrap-side placement** | Valid outward loop | Verifies finite loop coordinates and places loops on the scrap side assuming clockwise (CW) outer contour winding |

Any corner failing a check is skipped automatically and cut as a clean vertex transition without gouging a neighbor.

## 4. Contour-Local THC Lock Windows (`ATHCLockWindow`)

Corner loops fix gantry deceleration on the part edge, but create a plasma physics trap: as the torch swings around the tight loop in scrap, speed drops and arc voltage spikes. If Automatic Torch Height Control (ATHC) stays active, it misreads that voltage spike as excessive standoff and dives the torch into the plate.

Cut-Graph v2 handles this directly in the toolpath model. Every injected exterior corner loop records its exact arc-length span measured strictly from the start of the actual part contour, never shifted by the lead-in. On the shop floor, that anchor matters: you can lengthen or shorten your lead-in for thicker plate without ever pushing the THC lock window off the corner. Around each loop, the planner bakes an `ATHCLockWindow` spanning `[s_loop_start - 2k, s_loop_end + 2k]` onto the contour:

```text
  Straight Edge        THC Lock On     Corner Loop     THC Lock Off      Next Edge
  =================[===================((  loop  ))===================]=================
                   ^                   ^          ^                   ^
             s_start - 2k           s_start     s_end           s_end + 2k
```

When SmartCAM execution mode is set to **Active** (`SmartCAMExecutionMode::Active`), `FlatThcSplitter` subdivides long straight edges at those exact arc-length boundaries, and your machine's post-processor dialect hooks emit the controller-specific THC lock and unlock commands around each exterior corner loop window. The torch locks height `2k` before the loop, sweeps cleanly through the turn with zero tip dive, and re-engages THC `2k` after steady voltage returns on the next edge.

## 5. Runtime Verification and Opt-In Safety

Every upgrade in Cut-Graph v2 is opt-in by default, leaving existing flat-sheet programs unchanged until you enable it. On every flat-sheet compilation, three WASM-safe runtime invariants automatically verify the compiled program:

- **Containment cut order:** Proves every closed interior contour (holes and multi-level nested cutouts) is sequenced strictly before its enclosing outer perimeter. Open shared interior common-line divider cuts are skipped by this closed-loop check.
- **Corner-loop THC window bounds:** Proves every exterior corner-loop THC lock window stays within `[0.0, contour_cut_length_mm]` (plus travel tolerance) in contour-local coordinates so a window can never drift onto another feature.
- **Finite, valid cut-graph settings:** Pre-planning validation (`validate_finite()`) and post-planning IR checks reject non-finite or out-of-range parameters, ensuring clearance margins, gains, and junction exclusions are non-negative (`>= 0.0`) and the thermal cooling time constant (`cooling_tau_seconds`) is strictly positive (`> 0.0`).

Cut-Graph v2 exposes six controls in the plasma cut panel: **Containment-Forest Sequencer**, **Continuous Entry-Point Search**, **Min Entry Gain (mm)**, **Exterior Corner Looping** mode, **Lock THC During Exterior Corner Loops**, and **Junction Exclusion (mm)**. All six UI settings support right-hand 3-dot (`⋮`) shop defaults, MCP configuration (`configure_pack` and `update_session_settings`), and Parametric Timeline Undo/Redo (recorded via `UpdateSessionSettings`, with dedicated cut-graph config ops also supported in timeline replay). The thermal cooling time constant (`cooling_tau_seconds`) is available as an optional IR/JSON override.

## Put Cut-Graph v2 to Work on Your Own Plate

If you cut nested frames, common-line grids, or chain-bridge sheets on a plasma table, you do not have to guess whether your CAM software will drop a cutout window or dive a torch on a sharp corner. RotaryCAM runs 100% offline on your shop PC with full G-code simulation and automatic pre-flight verification. [Download the Free Trial](../../download/thanks.html) and test it on your own STEP and DXF files today.
