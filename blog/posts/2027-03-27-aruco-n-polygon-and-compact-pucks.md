---
title: "Scan L-Shaped and Notched Steel Drops in One Photo With 44 mm Magnetic ArUco Pucks"
date: 2027-03-27
slug: aruco-n-polygon-and-compact-pucks
description: "RotaryCAM v1.3 shrinks printable magnetic ArUco targets down to 44 mm compact pucks and adds photo-guided concave N-polygon remnant scanning that ignores rust, mill scale, and dark slats."
tags: [v1.3, nesting, remnants, computer-vision, 3d-printing]
author: "Raphael Randschau"
image: /blog/assets/aruco-n-polygon-and-compact-pucks-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Turn L-Shaped Drops Into Usable Parts in One Photo"
cta_text: "Test RotaryCAM offline on your own STEP and DXF files. Print compact ArUco pucks and nest irregular remnants before you strike an arc."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Every fabrication shop has the same corner next to the plasma table: a pallet stacked with half-used 6 mm (1/4") and 10 mm (3/8") mild steel drops that are too valuable to scrap and too annoying to nest. They are rarely neat rectangles. They are L-shapes, notched skeletons, and skewed trapezoids covered in mill scale, flash rust, and wet water-table streaks.

When you need six gussets out of an L-shaped drop, you usually face two bad options: spend ten minutes measuring every leg with a tape measure and sketching it in CAD, or snap a phone photo and watch an auto-threshold tool let dark slat shadows, rust patches, and overhead glare chew fake bites out of the perimeter.

In RotaryCAM v1.3, we solved both halves of this problem. We shrunk our printable magnetic ArUco targets down to compact 44 mm pucks (at the 30 mm minimum tag size) that fit on narrow steel webs, and extended our pure-Rust vision pipeline from 4-corner rectangles to arbitrary concave N-polygons. Drop the pucks on the corners, take one standing-height phone photo, and nest straight onto the exact offcut.

![Three-panel engineering diagram comparing 44 mm compact magnetic CAL and V-series ArUco pucks, homography projection of a 6-vertex concave L-shape remnant, and photo-guided ATSP edge contrast sampling at plus-or-minus 10 mm normal offsets.](../assets/aruco-n-polygon-and-compact-pucks-overview.png "Compact magnetic pucks, concave N-polygon projection, and photo-guided edge contrast (click to zoom)")

## 1. Compact Magnetic Pucks Built for Real Steel Webs

Our earlier 3D-printed ArUco targets worked reliably at full 4'x8' table distance, but they were 80 x 80 mm squares with four diagonal magnet pockets. That footprint is fine on a full sheet, yet clumsy on a 65 mm wide remnant leg or a tight inside notch.

The v1.3 `.3mf` puck generator scales down to a tight 44 x 44 mm minimum outer envelope at a 30 mm tag size (scaling upward with larger tag sizes, such as 54 x 54 mm at the UI's 40 mm default tag size, up to 164 x 164 mm at 150 mm):

| Specification | Legacy Calibration Puck | v1.3 Compact Puck (at 30 mm minimum tag) |
|---|---|---|
| Outer footprint | 80 x 80 mm | 44 x 44 mm minimum (54 x 54 mm at 40 mm UI default tag) |
| `DICT_4X4_50` tag size | 60 mm (10.0 mm/cell) | 30 mm minimum (5.0 mm/cell; UI defaults to 40 mm) |
| White quiet zone | 10.0 mm (1 cell) | 5.0 mm (1 cell) + 2.0 mm chamfered lip |
| Magnet recess | 4 diagonal pockets (5 or 6 mm) | Default: 2 side-by-side pockets (5.05 mm + 6.05 mm); optional custom single centered pocket via HTTP/MCP |
| Pocket depth / total height | 2.2 mm / 3.2 mm | 3.2 mm / 4.6 mm for `<= 2.2 mm` magnets (4.0 mm / 5.4 mm for 3.0 mm magnets) |
| 180 x 180 mm build plate | 4 pucks (2x2) | Full 12-puck Complete Kit in one print (at 30 mm tag size) |

A few mechanical details keep these pucks durable on the shop floor:

- **Shop-ready magnet pockets:** Standard UI `.3mf` downloads print with two side-by-side underside pockets (`5.05 mm` + `6.05 mm`) sized for common 5 mm and 6 mm neodymium discs. If your shop stocks a different disc diameter, the HTTP API and `rotarycam-mcp` also accept a custom `magnet_dia_mm` (any positive diameter smaller than the tag size) to generate a single centered recess with `+0.25 mm` diametral (`+0.125 mm` radial) clearance. Standard `<= 2.2 mm` magnets sit in a `3.2 mm` pocket (`4.6 mm` total puck height), while `3.0 mm` magnets automatically deepen the pocket to `4.0 mm` (`5.4 mm` total height) so discs glue in flush and never rock on mill scale.
- **Zero-Z-fighting `.3mf`:** The white base and 0.4 mm flush-inlaid top pattern export as strictly disjoint watertight meshes. Drop the `.3mf` into Bambu Studio, OrcaSlicer, or PrusaSlicer and slice with zero manual painting.
- **Unmistakable calibration vs. vertex roles:** `CAL 0` through `CAL 3` carry blue corner-L accent arms and `CAL 0`..`CAL 3` 5x7 bottom-lip labels (`0.42 mm` pixel width for crisp 0.4 mm nozzle printing). Vertex pucks (`id >= 4`, `V1` through `V16`) use an unlabeled white outer lip with corner chamfers in `.3mf` so they stay pure 2-color white-and-black prints.
- **Flexible `.3mf` kits (plus paper calibration mat):** Export the **Calibration Set (`0..=3`)**, **Vertex Expansion Pack (`4..=11`, 3 to 16 pucks)**, or **Complete Kit (`0..=11`)** as multi-color `.3mf` plates. At the `30 mm` tag size (`44 x 44 mm` pucks), a full 12-puck Complete Kit fits onto a single `180 x 180 mm` build plate; at the UI's `40 mm` default tag size (`54 x 54 mm` pucks), the 12-puck plate spans `219 x 166 mm` for standard 250 mm printers. If you do not have a 3D printer handy, paper `.svg` export outputs the full-span 4-tag or 8-tag calibration mat (`120 mm` tags, labeled `ID 0`..`ID 7`).

> **Stop throwing 10 mm plate into the scrap bin just because it is L-shaped.** Print a `.3mf` kit of compact 44 mm magnetic pucks on a desktop 3D printer, snap one photo from standing height, and nest real parts onto irregular drops in seconds instead of measuring by hand. [Download the Free Trial](../../download/thanks.html)

## 2. Splitting the Tag Space: Calibration Frame vs. Boundary Vertices

Every puck encodes a `DICT_4X4_50` marker (a 4x4 binary payload inside a 1-cell black border, giving 50 unique IDs with a minimum rotational Hamming distance of 4 across all four 90-degree orientations). Rather than asking one set of markers to do two jobs, v1.3 splits the ID space cleanly:

- **Tags `0..=3` (`CAL 0` to `CAL 3`)** define the perspective and scale frame. Our detector refines each marker's corners with a 7x7 structure-tensor sub-pixel saddle-point pass and solves the exact 3x3 projective homography `H` mapping image pixels to calibrated sheet millimeters.
- **Tags `4..=49` (`V1` to `V16+`)** define the vertices of the steel drop itself. Each detected vertex tag is projected directly through `H` into calibrated `mm` coordinates.

```text
  [CAL 0]                                            [CAL 1]
    +--------------------------------------------------+
    |                                                  |
    |    (V1)-------------------------+(V2)            |
    |      |   6 mm Mild Steel Drop   |                |
    |      |                          |                |
    |      |         (V4)+------------+(V3)            |
    |      |             |                             |
    |      |             |   <- concave notch          |
    |      |             |                             |
    |    (V6)+-----------+(V5)                         |
    |                                                  |
    +--------------------------------------------------+
  [CAL 3]                                            [CAL 2]
```

Because `CAL 0..=3` already lock down camera tilt, rotation, and scale, the vertex pucks do not need to sit at fixed grid coordinates. Place `V1` through `V6` at the actual corners of an L-shaped drop, a trapezoidal shear offcut, or a 10-corner notched skeleton, and the homography puts every vertex in the right millimeter position on the first shot.

## 3. Solving Concave Polygons Even When You Drop Pucks Out of Order

On a convex rectangle, sorting four corner points by angle around their centroid always gives the right boundary. Once a drop turns concave (an L-shape, T-shape, or deep U-notch), angular sorting fails because the same six points admit multiple valid, non-self-intersecting polygons.

RotaryCAM's vision engine handles concave boundaries with two vertex-ordering strategies:

### Auto Out-of-Order (Default in the Web App): Photo-Guided Asymmetric TSP

In a busy shop, nobody wants to dig through a bucket for `V4` because they grabbed `V7` first. With Auto Out-of-Order active by default in the web app, drop vertex pucks in any order:

1. **Fast path:** If ascending tag-ID order is already simple (zero self-intersections) AND has mean photo boundary contrast `>= 0.25`, RotaryCAM accepts it directly.
2. **Exact Simple-Polygon ATSP:** Otherwise, the solver reconstructs the concave perimeter via Held-Karp dynamic programming (`O(N^2 * 2^N)` for `N <= 16`, capped at 491,520 states so it finishes in milliseconds in pure Rust, with multi-start nearest-neighbor plus 2-opt uncrossing above 16 vertices).

Why *asymmetric* TSP? In a CCW polygon, steel sits on the left of a directed boundary edge `i -> j` and dark slats sit on the right. Along every candidate edge, RotaryCAM samples the rectified steel mask at `±10 mm` normal offsets, skipping `25 mm` at both ends to clear the 44 mm puck (22 mm half-width plus 3 mm clearance):

```text
  w(i -> j) = dist(i, j) * (1.0 + alpha_photo * (1.0 - clamp(f_left - f_right, 0.0, 1.0)))
```

With `alpha_photo = 3.0`:

- A **true steel-to-background edge** (`f_left ≈ 1.0`, `f_right ≈ 0.0`) pays `1.0x` its length.
- A **false chord** bridging a U-notch mouth (air on both sides) or cutting across solid steel (steel on both sides) has contrast `≈ 0.0` and pays `4.0x` per millimeter.

Even when a deep U-notch is narrower than its own depth, bridging the mouth costs four times as much per millimeter as tracing the real walls, so the solver follows the notch instead of sealing it shut.

### Strict ID Order (`4 -> 5 -> 6 -> ...`, Core Engine Option)

When running the core vision engine in Strict ID Order mode, tags connect strictly ascending by ID (normalized to counter-clockwise winding) with zero heuristic guessing. If two pucks are accidentally swapped and their edges cross, a built-in geometry check rejects the self-intersecting loop before saving and reports the crossing tag ID pairs (such as tags `6` and `8`) so you can fix the layout and rescan.

## 4. Built for Rusty Plate and Real Shop Workflows

Whenever RotaryCAM detects `CAL 0..=3` plus three or more vertex pucks in the web app, it automatically switches into **Direct N-Polygon** mode. That uses your calibrated vertex polygon directly as the outer boundary with zero photo-segmented perimeter noise, so rust streaks, mill scale, wet puddles, slat shadows, and overhead glare cannot chew into the plate outline. The core vision engine also supports clipping interior photo cutouts inside the locked vertex perimeter for pre-cut skeletons with existing bolt holes.

You can save your shop's preferred puck tag size (`40 mm` tag default for a `54 x 54 mm` puck, or `30 mm` tag for the `44 x 44 mm` compact plate) and vertex pack count (`8` pucks by default) from the `⋮` menu so they stay set across sessions. Once you apply an extracted remnant polygon to a nesting sheet, that change is recorded in the Parametric Timeline for clean undo and redo. For scripted shop workflows, `rotarycam-mcp` exposes `.3mf` kit export (`export_aruco_pucks_3mf`, including custom single-magnet pocket sizing) alongside remnant rack management (`list_remnants`, `harvest_remnants`, `reserve_remnant`, `archive_remnant`, and `get_remnant_lineage`).

## Try It on Your Own Offcuts

Download the free trial of RotaryCAM, load your own STEP or DXF parts offline, print a compact `.3mf` ArUco puck plate, and see how cleanly your next job nests onto the drops already sitting beside your table.

[Download the Free Trial](../../download/thanks.html)
