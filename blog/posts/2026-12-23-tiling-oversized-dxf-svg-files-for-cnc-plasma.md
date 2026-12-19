---
title: "Tiling Oversized DXF & SVG Files for CNC Plasma Cutting"
date: 2026-12-23
slug: tiling-oversized-dxf-svg-files-for-cnc-plasma
description: "Cut 10 ft+ ranch signs, trailer rails, and privacy panels on a 4x4 or 4x8 CNC plasma table without manual CAD trimming, seam steps, or torch dives."
tags: [sheet-indexing, g68, cnc-plasma, dxf, svg, tiling]
author: "Raphael Randschau"
image: /blog/assets/tiling-oversized-dxf-svg-og.png
cta_kicker: "SHEET INDEXING IN ROTARYCAM v1.0"
cta_title: "Cut your 10 ft sign on the 4x8 table you already own"
cta_text: "Drop in the full-size DXF or SVG, pick serpentine indexing, and export per-station G-code with registration marks."
---

Every job shop with a `2x2 ft` (`610 x 610 mm`), `4x4 ft` (`1220 x 1220 mm`), or `4x8 ft` (`1220 x 2440 mm`) CNC plasma table eventually gets asked to cut a `10 ft` (`3048 mm`) ranch sign, trailer side rail, or architectural privacy panel.

In traditional plasma CAM, tiling an oversized DXF or SVG means opening CAD, drawing manual split lines, trimming dozens of overlapping loops by hand, manually assigning open-path left/right kerf offsets so you do not cut on the wrong side of the line, and hoping you did not double-cut a shared seam or lose your datum when sliding the sheet.

RotaryCAM lets you cut `10 ft+` parts on the table you already own without manual CAD trimming, seam steps, or torch dives. Drop in the full-size DXF or SVG, pick `Auto`, `X`, `Y`, or `XY` serpentine indexing, and export ready-to-run per-station `.nc` files (plus a printable `HOWTO.md` setup sheet) with built-in scrap registration marks.

![Three-panel architecture diagram showing 2D serpentine tile grid partitioning, exact Liang-Barsky mid-seam clipping with strict boundary ownership, and single-owner scrap registration marks for G68 re-indexing](../assets/tiling-oversized-dxf-svg-overview.png "Oversized flat-sheet tiling pipeline (click to zoom). Left: 1D and 2D serpentine tile grid with configurable overlap. Center: exact Liang-Barsky mid-seam clipping with half-open boundary ownership and CW-swirl open-path kerf. Right: single-owner dimple or 1/4 in pin-hole registration marks placed in scrap for G68 or Baked-XY re-indexing.")

## 1. 1D & 2D Serpentine Tile Grids Without Manual CAD Splitting

When a flat-sheet part exceeds your table's usable travel (`X`, `Y`, or both), RotaryCAM partitions the part into an `nx x ny` grid of stations using a configurable index margin (`25.0 mm` / `1.0 in` default) so every shared seam and scrap-side lead-in sits comfortably inside your table's reachable envelope:

- **1D (`X` or `Y`):** Slides a long rail or sign straight through an open-ended table along a single axis.
- **2D (`XY` serpentine):** For wide panels that exceed both `X` and `Y` travel, tiles are ordered in a **serpentine** pattern (left-to-right on even rows, right-to-left on odd rows) so operators shift the plate one axis at a time instead of hauling a `200 lb` sheet diagonally back to the origin.
- **Exact shaded steel preview:** While the torch cuts open clipped segments, the 2D/3D canvas clips the solid sheet silhouette with exact [Sutherland-Hodgman](https://en.wikipedia.org/wiki/Sutherland%E2%80%93Hodgman_algorithm) polygon clipping (skipping scribes and slits) so you see exactly which chunk of steel sits on the slats for Tile `1`, Tile `2`, and beyond.

![RotaryCAM Stock Nesting workspace showing an oversized 3x6 ft Canada Flag split across 8 indexed tiles on a 2x2 ft table with shaded steel silhouette and live compiled G-code](../../docs/assets/sheet-indexing-2-tiled-layout.png "Live RotaryCAM Sheet Indexing workspace (click to zoom). An oversized 3x6 ft (1829 x 914 mm) flag is split across 8 indexed tiles on a 2x2 ft (610 x 610 mm) table, showing the shaded tile silhouette and compiled station G-code with G92 suppressed.")

Each station exports as its own `.nc` file inside one ZIP archive alongside a printable `HOWTO.md` listing the tile order and registration coordinates. Notice how Tile 2 preserves your active `G54` work zero and `G68` coordinate rotation, lists the exact alignment references cut by Tile 1 without re-firing them, and enters the split seam from the scrap side with THC locked:

```gcode
; (INDEXED SHEET TILE: G92 suppressed - using active WCS G54-G59)
; (INDEX_ALIGN_REF REG1 X=22.5000 Y=1.2500 FROM TILE 1)
; (INDEX_ALIGN_REF REG2 X=22.5000 Y=22.7500 FROM TILE 1)
G20 G90 G40 G49 G94
G0 Z1.0000          ; move to safe height
M5                  ; torch off (ensure)

; --- Tile 2 clipped seam restart (CW outer contour -> Left scrap-side kerf) ---
G0 X0.0000 Y4.8622  ; position 0.138 in (3.5 mm) into scrap off seam
G31 Z-2.0000 F20.0  ; ohmic touch-off on solid scrap steel
M3                  ; fire arc + pierce delay (THC locked)
M63 P0              ; keep THC locked across lead-in + first 0.24 in (6 mm)
G1 X0.0000 Y5.0000 F120.0 ; 3.5 mm scrap-side linear lead-in onto seam
G1 X0.2400 Y5.0000  ; clear 6.0 mm pierce/seam stabilization zone
M62 P0              ; unlock THC on steady cut
```

## 2. Zero Double-Cut Seams, Clean Restarts & Smooth `G2`/`G3` Arcs

The nastiest failure mode in naive tiling is **double-cutting a shared seam**. If a horizontal part edge lies directly on the boundary between Tile `1` and Tile `2`, both tiles claim that edge. When Tile `2` runs, the plasma torch tries to re-cut an already-severed kerf void, loses arc voltage, and dives into the plate.

RotaryCAM eliminates double-cuts and seam blemishes with four coordinated safeguards:

- **Strict half-open boundary ownership:** Using exact 2D [Liang-Barsky](https://en.wikipedia.org/wiki/Liang%E2%80%93Barsky_algorithm) parametric clipping, every interior tile seam belongs to **one and only one** owning tile (`[x_min, x_seam)` vs. `[x_seam, x_max]`). Collinear edges running along a split line are cut once and never re-fired on the adjacent station.
- **Scrap-side seam restarts (never piercing on the part edge):** When Tile `2` resumes a clipped outer contour or cutout at `x_seam`, it does not pierce directly on the finished edge or inside Tile `1`'s kerf void. RotaryCAM automatically synthesizes a short **scrap-side linear lead-in** (`3.5 mm` / `0.138 in` at `90 deg` into the scrap margin, stepping to `60 deg` or `3.0 mm` automatically if needed to stay inside sheet limits) so the pierce crater lands safely in scrap.
- **Automatic THC lock across the seam window:** Every clipped segment keeps **THC locked** across the pierce, scrap-side lead-in, and the first `6.0 mm` (`0.24 in`) of cut travel, then re-locks THC for the final `4.0 mm` (`0.16 in`) breakout approaching the exit seam. That prevents voltage spikes from dipping the torch when entering or leaving a split boundary.
- **Native `G2`/`G3` arcs, not micro-chord stutter:** Although the seam clipper splits segments parametrically at exact tile boundaries, the downstream post-processor fits smooth curved runs back into native `G2`/`G3` circular arcs (incremental `I`/`J` centers verified within `0.002 mm` metric / `0.0002 in` imperial endpoint-radius tolerance) while stopping cleanly at seam, lead-in, and THC transition boundaries.

Inside each tile, RotaryCAM also sequences registration marks first, interior holes and cutouts second, and long outer perimeter cuts last so the plate stays rigid and tied to the scrap skeleton across the overlap zone, reducing lateral thermal camber on long `10 ft` rails.

## 3. Preserving CW Swirl Polarity & Open-Path Kerf Across Seams

A closed outer contour on a plasma table is easy to kerf-offset: cut clockwise (CW) so the square plasma swirl edge stays on the right-hand side of torch travel (the finished part) and the bevel stays in the scrap.

The moment you clip a closed outer contour across a tile seam, it turns into **open polylines**. If a naive CAM engine defaults every open polyline to centerline (`Kerf = Off`) or flips segment direction during clipping, half your sign ends up `1.5 mm` (`0.060 in`) undersized with a visible step right at the tile seam!

Before clipping begins, RotaryCAM normalizes every outer loop to canonical CW plasma swirl direction (and every interior hole or cutout to CCW). As each clipped open chain is emitted into its tile, it retains **explicit scrap-side open-path kerf assignment**, guaranteeing that Tile `1` and Tile `2` meet at the exact same kerf-compensated seam line with zero step.

## 4. Single-Owner Scrap Registration Marks (`G68`, `Baked XY`, or Mechanical Pins)

Sliding a `10 ft` sheet `46 in` down the slats by hand will always introduce `0.5` to `2.0 deg` of angular skew. If you only bump the sheet against a rough angle-iron fence, your Tile `2` cuts can miss Tile `1` by `3 mm` (`1/8 in`) at the far edge of the table.

At every shared tile seam, RotaryCAM emits **synchronized single-owner registration marks**:

- **Outer scrap rails first:** On all 1D splits (`X` or `Y`) and every perimeter tile of a 2D grid, registration marks are placed strictly in the **outer scrap rails** (`12 mm` outside the part perimeter, clamped inside the sheet rail margin) where the skeleton stays attached across shifts. Interior cutout scrap is only used as a fallback on enclosed interior tiles of `3x3` or larger 2D grids (with at least `reg_radius + 3.0 mm` clearance from finished edges), and if an enclosed interior tile cannot safely reach two marks, RotaryCAM raises an explicit diagnostic warning so you never trust a detached drop-out as a datum.
- **`Dimple` mode (2-point alignment):** Fires two quick plasma spot dimples (or plate-marker dots) on Tile `1`. After sliding the sheet, jog the torch over those two dimples and align with a 2-point rotation (see [Tutorial 2.3: Sheet Indexing & G68 Alignment](../../docs/sheet-indexing-and-g68-alignment.html)).
- **`PinHole` mode (mechanical pins):** Cuts two `6.35 mm` (`1/4 in`) holes in the outer scrap rail so you can drop mechanical indexing pins straight into a slat fixture.
- **Single-owner guarantee:** Tile `1` cuts the marks; Tile `2` records them strictly as `INDEX_ALIGN_REF` header metadata (`FROM TILE 1`) and **never** re-fires the torch over the same mark.
- **Works even on controllers without `G68`:** SimCNC, Centroid Acorn, and FlashCut support native `G68` coordinate rotation, while many popular plasma controllers (Langmuir FireControl, grblHAL, LinuxCNC QTPlasmaC, Mach3, Starfire, and Hypertherm EIA) either lack `G68` or conflict with it during inline `G92 Z` touch-offs. For any controller without plasma-safe `G68`, RotaryCAM lets you either drop `1/4 in` mechanical pins (`PinHole` mode) or enter your two measured witness points into the **Plate Skew** panel to export **Baked-XY** pre-rotated G-code (including rotated `G2`/`G3` arcs) that runs natively on all 19 supported controllers.

Splitting an oversized multi-station artwork into indexed tiles with Sutherland-Hodgman previews and single-owner registration marks completes interactively in milliseconds right on the shop PC, 100% offline.

<details class="blog-details">
<summary>Under the hood: Liang-Barsky seam math, open-path chirality, and clean-room architecture</summary>

RotaryCAM's oversized flat-sheet index splitter, Liang-Barsky seam clipper, Sutherland-Hodgman preview clipper, and single-owner registration mark placer are independent, clean-room Rust implementations written from scratch (pure WASM-safe Rust using `BTreeMap` and `libm` math for deterministic desktop and browser parity) based on the published computational-geometry algorithms cited below:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SheetIndexAxis {
    #[default]
    Auto,
    X,
    Y,
    XY,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SheetIndexRegMode {
    #[default]
    Dimple,  // plasma center-spot witness dimple
    PinHole, // 6.35 mm (1/4 in) mechanical alignment pin hole
    Off,
}
```

<ol>
<li><strong>Parametric Liang-Barsky clipping:</strong> For each directed segment <code>P(t) = P_0 + t * (P_1 - P_0)</code>, <code>t in [0, 1]</code>, the four tile boundary inequalities <code>p_k * t &lt;= q_k</code> tighten <code>[t_0, t_1]</code> in closed form without trigonometric calls. Strict half-open ownership rules resolve <code>p_k == 0</code> boundary-collinear segments deterministically so every shared seam belongs to exactly one tile.</li>
<li><strong>Swirl-preserving open-path kerf:</strong> Because outer contours are normalized CW (part on right, scrap on left) and interior cutouts CCW (scrap on left, part on right) prior to clipping, every surviving directed open segment carries the exact same scrap-on-left kerf side (<code>OpenPathKerfSide::Left</code>) without needing re-classification after splitting.</li>
<li><strong>Registration mark scrap verification:</strong> 1D splits and 2D perimeter tiles place marks on the outer scrap rails (<code>12.0 mm</code> outside the part perimeter). For enclosed interior tiles of <code>3x3+</code> grids, candidate points are tested via point-in-polygon and minimum-distance checks against outer and interior polygons so marks keep at least <code>reg_feature_radius + 3.0 mm</code> clearance from finished edges, emitting a warning if fewer than two verified marks fall within sheet reach.</li>
</ol>

</details>

## Cut Big Parts on the Table You Already Own

A `2x2 ft` or `4x4 ft` plasma table does not limit you to small jobs. With strict half-open seam ownership, scrap-side lead-ins with THC locking, swirl-preserving open-path kerf, and single-owner registration marks supporting `G68`, `Baked XY`, and mechanical pins across 19 CNC controllers, cutting a `10 ft` sign or structural rail becomes a repeatable, zero-CAD-cleanup workflow.

## References

1. **Liang, Y.-D., & Barsky, B. A. (1984).** *A New Concept and Method for Line Clipping.* ACM Transactions on Graphics, 3(1), 1-22. [DOI: 10.1145/357332.357333](https://doi.org/10.1145/357332.357333)
2. **Sutherland, I. E., & Hodgman, G. W. (1974).** *Reentrant Polygon Clipping.* Communications of the ACM, 17(1), 32-42. [DOI: 10.1145/360767.360802](https://doi.org/10.1145/360767.360802)
3. **ISO 6983-1 / RS-274NGC.** *Numerical control of machines (G68 2D Coordinate System Rotation).*
