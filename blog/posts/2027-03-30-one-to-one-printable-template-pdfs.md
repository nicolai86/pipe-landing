---
title: "Stop Trusting 'Fit to Page': True-Scale 1:1 Multi-Page Shop Templates With Built-In Verification Rulers"
date: 2027-03-30
slug: one-to-one-printable-template-pdfs
description: "RotaryCAM v1.3 exports millimeter-exact 1:1 multi-page vector PDF templates from nominal zero-kerf CAD contours, complete with corner registration crosshairs, blank-tile culling, and dual-axis calibration rulers."
tags: [v1.3, flat-sheet, sheet-metal, shop-floor, pdf-templates]
author: "Raphael Randschau"
image: /blog/assets/one-to-one-printable-template-pdfs-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Print true-scale 1:1 shop templates before burning plate"
cta_text: "Try RotaryCAM offline on your own STEP and DXF parts. Verify hole patterns, unfolded brackets, and press-brake bends on plain office paper."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Before you burn a 12 mm (1/2 in) AR400 wear gusset or a 450 x 180 mm 10-gauge stainless bracket with six bolt holes and two press-brake flanges, a five-cent paper check can save a $400 sheet of plate. Every fabricator wants the same workflow: print a true-scale `1:1` template on the office Letter or A4 printer, tape the tiles together, and lay the steel right on top.

Two silent failures usually ruin paper templates on the shop floor:

1. **Printer drivers quietly shrink the page.** Most PDF viewers default to "Fit to Page" (~94% scale), and office feed rollers add anisotropic X/Y drift. On a 200 mm bolt span, a 6% shrink shifts your bolt pattern by 12 mm with zero warning.
2. **Naive CAM exports print torch paths instead of part geometry.** Printing a kerf-compensated plasma or fiber-laser toolpath shifts every edge and bolt hole by half a kerf width (0.75 to 1.2 mm on 100 A plasma) and clutters the contour with lead-in tails.

RotaryCAM v1.3 fixes both with a pure-Go vector PDF engine: strictly nominal CAD contours, deterministic Letter/A4 overlap tiling, `%PDF-1.6` `/PrintScaling /None` locking, and dual-axis `100 mm` / `4 in` verification rulers.

![Three-panel engineering diagram showing nominal zero-kerf CAD contours versus kerf-shifted toolpaths, deterministic multi-page overlap tiling with corner registration crosshairs and Liang-Barsky blank-tile culling, and dual-axis 100 mm and 4 in PDF calibration rulers locked at 2.8346 points per millimeter.](../assets/one-to-one-printable-template-pdfs-overview.png "True-scale 1:1 template pipeline: nominal geometry, overlap tiling, and dual-axis print verification (click to zoom)")

## 1. Nominal Zero-Kerf Geometry, Never Torch Paths

An inspection template must show the finished part, never the torch path. For single-part flat sessions, RotaryCAM extracts the raw nominal feature contours directly from the part geometry; for individual parts pulled from packed sheets, it extracts each nested part's sheet-placed outer perimeter and hole contours. When exporting unfolded sheet-metal parts, K-factor bend centerlines come from the stock's unfolded bend-line segments rather than the scalar blank summary.

Upstream 2D vector imports tessellate arcs to `0.008 mm`, circles to `0.020 mm`, and splines to `0.025 mm` chord tolerance before the PDF renderer receives the polylines, and a fixed stroke hierarchy keeps inspection clear on plain office paper:

| Element | Line Style | Width | Purpose |
|---|---|---|---|
| Outer perimeter | Dark solid | `0.35 mm` | Lay finished blank against part edge |
| Cutouts & slots | Dark blue solid | `0.25 mm` | Check bolt patterns and clearances |
| Bend centerlines | Dashed orange | `0.25 mm` | Verify press-brake bend lines |
| Hole crosshairs | Hairline | `0.18 mm` | Center-punch or caliper check |

A fail-fast geometry guard rejects 3D rotary-only tube sessions (HTTP `400`) instead of silently distorting a cylinder, while unfolded sheet-metal parts automatically export their flat pattern.

## 2. Exact Millimeter-to-Point Math and `/PrintScaling /None`

Bitmap exports introduce DPI rounding and fuzzy edges. RotaryCAM renders pure vector PDF in millimeter units, disables automatic page breaks, and clips every tile strictly to its printable rectangle so overhanging contours never bleed into margins, rulers, or stamp boxes.

PDF defines exactly `72` points per inch (`25.4 mm`):

```text
PointsPerMm = 72.0 / 25.4 = 2.83464567 pt/mm
100.00 mm ruler -> 283.46 pt  |  4.00 in ruler -> 288.00 pt
Letter MediaBox -> 612.00 x 792.00 pt  |  A4 -> 595.28 x 841.89 pt
```

After rendering, a post-processor upgrades the header to `%PDF-1.6`, injects `/ViewerPreferences << /PrintScaling /None >>` into the document Catalog so modern PDF viewers default away from Fit-to-Page, and recomputes every `xref` byte offset. Unit tests verify every `xref` pointer, and end-to-end tests decompress the raw PDF content stream to assert that both X and Y ruler vectors measure `283.46 pt` (`100 mm`) and `288.00 pt` (`4 in`) within `+/- 0.15 pt`.

> **Catch fit-up errors on five-cent paper, not expensive plate.**
> Checking a mirrored gusset, tight bolt circle, or unfolded bend blank on a verified `1:1` printout takes two minutes at the bench and prevents scrapping heavy plate before the torch ever fires.
> [Download the Free Trial](../../download/thanks.html)

## 3. Deterministic Multi-Page Overlap Tiling and Exact Blank-Tile Culling

Most structural brackets and gussets exceed a single Letter (`215.9 x 279.4 mm`) or A4 (`210.0 x 297.0 mm`) sheet. RotaryCAM's pure-Go tiling planner accounts for real office-printer hardware margins (`8.0 mm` unprintable border), visual contour padding (`4.0 mm`), and a configurable seam overlap (`10.0 mm` default, clamped to `0.0` to `40.0 mm`):

```text
stepX = W_printable - overlapMm
cols  = ceil((W_part + 2 * padMm - overlapMm) / stepX)
```

When a part fits inside a single printable area, a fast path keeps `cols = 1` or `rows = 1`. Otherwise, `orientation=auto` evaluates both portrait and landscape and picks whichever orientation minimizes total tiles (breaking ties toward portrait). For our `450 x 180 mm` bracket on Letter paper (`8.0 mm` margins, `10.0 mm` overlap), landscape yields a clean `2 x 1` strip (`R1C1` and `R1C2`) instead of a `3 x 1` portrait strip.

When registration marks are enabled, every tile (including single-page templates) draws a thin dashed border along its outer printable boundary and `6 mm` corner registration crosshairs (`+` inside a `3 mm` circle) at all four corners of that printable rectangle. Multi-page tiles also print high-contrast grid labels (`R1C1`, `R1C2`) with rightward (`-> R1C2`) and downward (`v R2C1`) join hints. With a `10.0 mm` overlap, adjacent tiles duplicate a `10.0 mm` strip of contour geometry so you can lap the sheets together along the overlapping lines; with `0.0 mm` overlap, the outer printable borders and corner crosshairs meet edge-to-edge:

```text
      Tile R1C1 (Left)                         Tile R1C2 (Right)
+-(+)-------------------(+)-+            +-(+)-------------------(+)-+
|                           |            |                           |
|   [Part                   |  10.0 mm   |                   Part]   |
|    Contour      -> R1C2   |  shared    |                 Contour   |
|                           |  overlap   |                           |
+-(+)-------------------(+)-+            +-(+)-------------------(+)-+
```

For L-shaped gussets, frames, or hollow brackets, naive grid tilers waste paper printing blank interior pages. RotaryCAM tests every tessellated contour and bend-line segment against each tile's printable rectangle using **Liang-Barsky line-segment clipping**. Empty interior tiles are omitted automatically while preserving stable `R<row>C<col>` coordinates on a prepended fit-to-page **Assembly Key** overview sheet (with blank-skipped cells shaded so operators know nothing is missing).

To prevent someone from accidentally queuing 150 office pages for a `2400 x 1200 mm` architectural sign, the planner enforces a hard `64`-tile cap (HTTP `400`) and prompts the operator to export DXF or plotter output instead.

## 4. Dual-Axis Calibration Rulers, Traceability Stamps, and Shop Workflow

Office printers often scale the feed axis differently from the cross-feed axis due to roller slip. Every template prints **both X and Y** `100 mm` and/or `4 in` calibration bars labeled `"Measure to line center"` beside a bold `"PRINT AT 100% / ACTUAL SIZE - DO NOT FIT TO PAGE"` warning. A compact stamp box records Part ID/Name, material and thickness, bounding box, tile index (`R1C2`), print date, and heat/lot number (when present), with localizable labels (`en`, `fr`, `de`, `es`).

1:1 template export is available in two places: as `1:1 Template PDF` in the Session left sidebar (Stock & Parameters pane) for flat parts, and as `Download 1:1 Template PDF` in Operator Mode's Table Actions rail. The endpoint (`GET /process/{id}/template-1to1.pdf`) supports locale-safe floats (`10,5` or `10.5`), emits diagnostic headers (`X-Template-Scale: 1:1`, `X-Template-Tile-Count`, `X-Template-Paper-Size`, `X-Template-Orientation`), and stays strictly read-only so it never clutters the Parametric Timeline. Shop defaults for paper size, orientation, tile overlap, calibration ruler, unfolded bend lines, Assembly Key overview page, and PDF language persist via the right-hand `⋮` preference menu in the template modal, and the `export_template_1to1_pdf` MCP tool exposes full automation parity.

## Shop-Floor Checklist Before Laying Steel on Paper

- **Measure both X and Y bars first:** Check `100 mm` or `4 in` center-to-center on both axes. If either is off, disable "Fit to Page" in your print dialog.
- **Square tiles and lap the overlap cleanly:** Follow the Assembly Key sheet, use the dashed printable border and `6 mm` corner crosshairs (`+` inside a `3 mm` circle) to keep sheets square, and align adjacent tiles across the shared `10.0 mm` overlap band using the duplicated contour geometry (or butt the trimmed printable borders corner-to-corner when printing with `0 mm` overlap).
- **Save defaults once:** Lock your shop's paper size (`Letter` or `A4`), orientation, overlap (`10 mm` default), and calibration ruler via the `⋮` menu.
- **Check blanks and bends:** Nominal zero-kerf contours plus K-factor bend lines let one printout verify both cut blanks and press-brake setups.

Want to test true-scale `1:1` templates and plasma/laser CAM on your own parts? RotaryCAM runs completely offline with zero cloud lock-in, so you can load your STEP and DXF brackets right at the bench. [Download the Free Trial](../../download/thanks.html)
