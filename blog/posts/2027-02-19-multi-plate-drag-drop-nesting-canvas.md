---
title: "Bambu Studio-Style Multi-Plate & Multi-Stick Drag-and-Drop Nesting"
date: 2027-02-19
slug: multi-plate-drag-drop-nesting-canvas
description: "How RotaryCAM v1.2 brings zoomable multi-plate and multi-stick drag-and-drop nesting to plasma and laser shops, backed by live WASM collision checks and deterministic Timeline Undo."
tags: [v1.2, nesting, rotary, plasma-physics, cad-cam]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Drag-and-Drop Multi-Plate Nesting Without the Menu Tax"
cta_text: "Test RotaryCAM offline on your own STEP and DXF jobs. Drag parts across sheets and tube sticks with live collision checks and full undo."
image: /blog/assets/multi-plate-drag-drop-nesting-canvas-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Auto-nesters are great at packing geometry for yield, right up until reality hits the shop floor.

Say you are cutting 6 mm (1/4") mild steel gussets and baseplates across three 1,220 x 2,440 mm (4' x 8') sheets. The welder needs four baseplates right now, not two hours later on Sheet 3. Or Sheet 2 is a warped remnant drop, and you want to move two long stiffeners off it and pack small brackets into the flat corner.

On a rotary tube table, the friction is even worse. You load a 14-part weldment of 50.8 x 50.8 x 3.0 mm (2" x 2" x 0.120") square tube onto 6,000 mm (20 ft) sticks. You want to pull one short spacer onto Stick 1 to leave a clean 4,800 mm drop on Stick 2, or move a long mitered brace onto a fresh stick so its nose clears the chuck jaw dead zone.

In most CAM tools, that adjustment feels like filing taxes: one sheet or stick visible at a time, a hidden dropdown to transfer parts, and a full re-nest that wrecks your hand-tuned spacing.

3D printing slicers like Bambu Studio and OrcaSlicer solved this years ago: you see every build plate on one zoomable board, drag parts directly between plates, add empty plates on the fly, and immediately see whether everything fits. RotaryCAM v1.2 brings that exact workbench to 2D flat-sheet and 1D rotary plasma and laser cutting, with the physical guardrails metal shops need.

![Three-panel technical overview of Bambu Studio-Style Multi-Plate & Multi-Stick Drag-and-Drop Nesting](../assets/multi-plate-drag-drop-nesting-canvas-overview.png "Bambu Studio-Style Multi-Plate & Multi-Stick Drag-and-Drop Nesting (click to zoom)")

## Why Metal Nesting Is Harder Than 3D Printing Plates

Moving a steel gusset between plasma sheets or a mitered HSS tube between rotary sticks has four hard constraints that plastic build plates do not:

1. **Kerf and Thermal Clearance:** Two parts that do not touch in CAD can still ruin each other if their gap is narrower than `part_spacing + kerf_width`. On 6 mm mild steel with a 1.8 mm kerf and 6 mm part spacing, crowding a neighbor burns through the web and warps the edge.
2. **Chuck Dead Zones and Stick Overflow:** On a 6,000 mm tube stick with a 150 mm chuck dead zone, your cuttable length is 5,850 mm. Dragging one more mitered tube onto that stick can push the tail past 5,850 mm or shove a saddle protrusion into `X < 0` inside the chuck jaws.
3. **Stock and Material Isolation:** A 3 mm mild steel plate and a 3 mm 304 stainless plate share a thickness, but mixing them onto one nest ruins both the cut chart and the job.
4. **Indexed Tile Sheets and Plate Locks:** Oversized flat parts split across indexed tile sheets depend on fixed registration marks. Dragging a tile piece onto another sheet would break tile stitching on the table.

## Multi-Plate Board for Flat Sheets and Stacked View for Tube Sticks

In v1.2, both 2D flat sheets (`All Plates`) and 1D rotary tube sticks (`All Sticks`) keep the multi-plate toggle always enabled, even when a job starts on a single plate or stick.

For 2D flat sheets, plates render inside a zoomable, pannable board where you can switch between 1, 2, 3, or 4 grid columns, zoom around your cursor with the scroll wheel (or use the `-`, `100%`, `Fit All Sheets`, and `+` toolbar controls), and pan with `Space` + drag or middle-mouse drag. For 1D rotary tube sticks, sticks stack vertically in a dedicated full-width board outside the zoom/pan viewport, without scroll-wheel zoom, pan, or column-grid controls. Every plate and stick card shows live utilization %, piece count, lock state, and collision or overflow status.

```text
+---------------------------------------------------------------+
| [All Plates (2)] [+ Add Sheet] [- Fit +] [Cols: 2] [⋮ Prefs]  |
| Active Group: Flat 6.0mm Mild Steel                           |
+---------------------------------------------------------------+
| +-------------------------+   +-------------------------+     |
| | Sheet 1 | 74% | 5 pcs   |   | Sheet 2 | 18% | 1 pc    |     |
| |  +----+   +---------+   |   |  +------+               |     |
| |  | A  |   |    B    |   |   |  |  F   | <-- SVG Ghost |     |
| |  +----+   +---------+   |   |  +------+ [Sheet 2: OK] |     |
| +-------------------------+   +-------------------------+     |
|                               +-------------------------+     |
|                               | + Drop Here: New Sheet  |     |
|                               +-------------------------+     |
+---------------------------------------------------------------+
```

Splitting a 1-plate job takes one gesture: click `+ Add Sheet` (or `+ Add Stick`), or drag any part straight onto the trailing `+ Drop Here for New Sheet` card. RotaryCAM creates the new plate, places the part at a clean spacing offset, and keeps both plates visible side by side.

> **Ready to stop fighting nested dropdowns on real shop jobs?** RotaryCAM runs 100% locally on your shop PC or Mac with zero cloud lock-in. Load your own STEP weldments or DXF flat packs and test multi-sheet and multi-stick layout workflows firsthand. [Download the Free Trial](../../download/thanks.html)

## Live WASM Collision Checks Across Plate Gaps

Dragging a floating SVG ghost across zoomed, panned plates at 60 fps requires solving two subtle problems:

- **Exact coordinates under zoom and pan:** Naive mouse math drifts once a board combines CSS `translate(tx, ty) scale(z)` transforms with an inner SVG `viewBox`. Every drag frame maps pointer coordinates through the hovered plate's `getScreenCTM().inverse()` matrix, so parts land at the exact millimeter under your cursor.
- **Hydrating empty plates into WASM:** When you click `+ Add Sheet` and immediately drag a part onto blank Sheet 2, the client-side WebAssembly collision engine has to know Sheet 2 exists before you drop. RotaryCAM hydrates every rendered plate (including 0-part sheets) into the WASM scene state before calling `evalCrossSheetDrag`.

To keep drag feedback responsive at 60 fps, the client-side WASM scene hydrates every sheet's parts using their rectangular bounding boxes (AABB) and `part_spacing_mm`, without full contour polygons, `kerf_width_mm`, or remnant keep-out voids. As your ghost crosses into a target plate, WASM checks AABB overlaps, `part_spacing_mm` clearance, and sheet bounds live: the plate border and floating badge turn green (`Sheet N - OK`) for a clear placement and red (`Sheet N - Overlap!` or out-of-bounds) if a part violates `part_spacing_mm`, overlaps a neighbor, or exits the sheet. (When WASM is unavailable, a JS AABB fallback still flags tight spacing in amber.) On release, the Rust backend re-verifies the placement authoritatively against true part polygon contours and full `part_spacing_mm + kerf_width_mm` clearance, surfacing any post-drop kerf-clearance warning as an amber pill on the sheet header.

## 1D Rotary Multi-Stick Drag and Duplicate-Tube Splicing

Duplicate tube instances expose a classic CAM bug. Suppose a weldment calls for four identical 950 mm crossbars (`solid_id = 12`, quantity 4), two on Stick 1 and two on Stick 2. If stick order only tracks `solid_id`, dragging the third crossbar into slot 2 on Stick 1 is ambiguous.

In v1.2, every physical instance carries a stable `piece_uid` (`"{solid_id}#{occurrence}"`). Dragging a tube segment across sticks draws a live insertion caret between target pieces and calculates projected stick length before you drop.

On a 6,000 mm stick with a 150 mm chuck dead zone (`5,850 mm` cuttable length) and `10 mm` part spacing, utilization % divides total piece length (excluding inter-part gaps) by the raw 6,000 mm stock length. Dragging a part onto a non-empty stick adds `piece length + part spacing` (excluding kerf width), while dropping onto an empty stick adds just the piece length:

| Stick State | Pieces + Gaps | Used / Projected Length | Usable Limit | Live Board / Header Status |
| :--- | :--- | :--- | :--- | :--- |
| Stick 1 (before drag) | 4 tubes (5,000 mm) + 3 x 10 mm gaps | 5,030 mm | 5,850 mm | Header pills: `83.3%` (`5,000 / 6,000 mm`), `820 mm` remaining |
| Dragging 1,170 mm brace onto Stick 1 | +1,180 mm (`1,170 mm` + `10 mm` spacing) | 6,210 mm | 5,850 mm | Red: `Overflow: 6210 / 5850 mm (+360 mm)` / `Stick 1 - Overflow!` |
| Dropping 1,170 mm brace onto Stick 2 | 1 tube (`1,170 mm`, 0 gaps) on fresh stick | 1,170 mm | 5,850 mm | Green: `Projected: 1170 / 5850 mm` / `Stick 2 - OK` (commit: `19.5%`, `4,680 mm` remaining) |

On drop, the Rust engine atomically splices that exact `piece_uid` out of the source stick's `stick_order_uids`, inserts it at the target slot on the destination stick, and recomputes the sequential `X` chain. Both `protrusion_min_x >= 0` (chuck clearance) and `protrusion_max_x <= available_cut_length` (stick overflow) are checked deterministically.

## Guardrails: Plate Locks, Index Compaction, and Unified Undo

Four backend guardrails keep manual edits safe for production:

- **Per-Plate Locks:** Lock Sheet 1 once it is set for a rush cut so accidental incoming manual drops onto that target plate are rejected. Parts can still be pulled off a locked plate if needed, and plate locks guard manual drops rather than freezing a sheet during a full auto-nest or layout reset. Indexed tile sheets stay locked automatically to block accidental incoming drops.
- **Safe Empty-Plate Removal:** Removing an empty Sheet 1 shifts Sheet 2 down to Sheet 1. The Rust engine atomically compacts indices across all manual overrides, stick orders, remnant voids, chain bridges, scrap cuts, and plate locks, and refuses to delete non-empty plates or the last normal sheet.
- **Indexed-Tile Tail Invariant:** Empty user sheets always materialize before indexed tile sheets, keeping oversized tiled sheets isolated at the tail of the job.
- **Unified Parametric Timeline Undo/Redo:** Every plate add, empty-plate removal, lock toggle, and cross-plate or cross-stick move records a deterministic backend timeline op (`AddPackPlate`, `RemovePackPlate`, `SetPackPlateLock`, `SetPackEntryPlacement`). Undo and Redo restore both the board layout and the compiled G-code bit for bit.

Finally, all four canvas defaults (`default_multi_plate_view`, `canvas_snap_enabled`, `canvas_show_collision_halos`, and `canvas_grid_columns`) expose a right-hand `⋮` default menu so you can save your preferred workbench layout once and keep it across every future session.

## Try It on Your Own Parts

Whether you are sorting 1/4" gussets across flat sheets or balancing 20-foot sticks of square tube on a rotary table, you should not have to fight dropdown menus to reorganize a nest or save a clean drop.

RotaryCAM runs completely offline on macOS, Windows, and Linux. Grab the free trial, load your own STEP or DXF files, and test the multi-plate workflow before you strike an arc.

[Download the Free Trial](../../download/thanks.html)
