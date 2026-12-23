# Stop Trusting "Fit to Page": True-Scale 1:1 Multi-Page Shop Templates With Built-In Verification Rulers

**Status:** Implemented (v1.3 #19)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Flat-sheet parts and K-factor unfolded sheet-metal brackets across all thermal cutting processes (non-flat and rotary-only parts are rejected explicitly with `ErrTemplateRequiresFlatGeometry`)

## Hook / Angle

Before burning expensive plate, or when checking a bent gusset and bolt pattern off the press brake, fabricators want to print a true-scale `1:1` paper template on a standard Letter or A4 office printer, tape the tiles together, and lay the steel right on top.

In practice, two silent failures ruin paper checks:
- Office printer drivers silently apply "Fit to Page" (~94% shrink) or introduce anisotropic X/Y feed-roller drift.
- Naive CAM exports print kerf-compensated plasma or laser toolpaths instead of nominal part geometry, shifting every hole and outer edge by half a kerf width.

RotaryCAM v1.3 #19 solves both problems with a millimeter-exact vector PDF engine, deterministic overlap tiling, exact blank-tile culling, `%PDF-1.6` `/PrintScaling /None` catalog injection, and dual-axis `100 mm` / `4 in` verification rulers.

## Outline

### 1. Nominal Zero-Kerf Geometry vs. Kerf-Compensated Toolpaths
- A shop-floor check template must represent the finished part, never the torch path.
- RotaryCAM extracts strictly nominal, zero-kerf, zero-lead CAD contours (`OutlinePoints`, `HolePaths`, and K-factor flat-pattern bend centerlines from `SheetUnfoldSummary`) for both packed sheet layouts (selecting the requested part's unplaced contour) and single-part flat sessions.
- Vector stroke hierarchy keeps inspection unambiguous on plain office paper:
  - Outer perimeter: `0.35 mm` dark solid line
  - Interior cutouts and slots: `0.25 mm` dark blue solid line
  - Optional flat-pattern bend lines: `0.25 mm` dashed orange
  - Optional hole center crosshairs: `0.18 mm` hairline
- Curve and arc discretization enforces a strict chord error `<= 0.05 mm` so bolt circles and fillets match true CAD within paper-check resolution.
- Fail-fast geometry fence: non-flat and rotary-only inputs return a typed `ErrTemplateRequiresFlatGeometry` (HTTP `400`) instead of silently distorting a 3D tube, while unfolded sheet-metal parts automatically export their flat pattern.

### 2. Exact Millimeter-to-PDF-Point Math and `/PrintScaling /None` Hardening
- The pure-Go vector renderer (`codeberg.org/go-pdf/fpdf`) locks coordinate units to `"mm"`, disables automatic page breaks (`SetAutoPageBreak(false, 0)`), and wraps every tile drawing pass in `fpdf.ClipRect` so overhanging contour geometry never bleeds into printer margins, rulers, or stamp boxes.
- Exact PostScript/PDF scaling maps `1.000 mm` in part space to `PointsPerMm = 72.0 / 25.4 ≈ 2.83464567 pt` in the raw PDF content stream.
- Post-processing upgrades the PDF header to `%PDF-1.6` and injects `/ViewerPreferences << /PrintScaling /None >>` into the document Catalog dictionary so modern PDF viewers default away from Fit-to-Page automatically.
- Because catalog injection shifts object byte offsets, the post-processor cleanly recomputes the entire `xref` table; unit tests parse the emitted PDF and assert every `xref` entry points to its exact object header.
- End-to-end scale verification inflates the raw content stream (`zlib.inflateSync`) and asserts:
  - `100 mm` X and Y ruler vectors measure `283.46 pt` (+/- `0.15 pt`)
  - `4 in` (`101.6 mm`) X and Y ruler vectors measure `288.00 pt` (+/- `0.15 pt`)
  - Page MediaBoxes match exact ISO/ANSI dimensions (`612.00 x 792.00 pt` for Letter, `595.28 x 841.89 pt` for A4)

### 3. Deterministic Multi-Page Overlap Tiling and Exact Blank-Tile Culling
- Pure-Go layout planner (`ComputeTemplate1to1Layout`) produces a deterministic `Template1to1Grid` for `Letter` (`215.9 x 279.4 mm`) and `A4` (`210.0 x 297.0 mm`) with `orientation=auto|portrait|landscape`, where `auto` chooses whichever orientation minimizes total tiles (breaking ties toward portrait).
- Hardware-safe unprintable borders (`TemplatePrinterMarginMm = 8.0 mm`), visual contour padding (`TemplatePartPadMm = 4.0 mm`), and configurable seam overlap (`overlap_mm`, default `10.0 mm`, clamped `[0.0, 40.0]`) drive exact step and grid-count math:
  $$\text{stepX} = W_{\text{printable}} - \text{overlapMm}, \quad \text{cols} = \left\lceil \frac{W_{\text{part}} + 2\cdot\text{padMm} - \text{overlapMm}}{\text{stepX}} \right\rceil$$
  with a small-part fast path (`cols = 1` / `rows = 1` when the part fits a single printable sheet) and exact world-to-page transforms so overlapping seams align vectors to `0.00 mm`.
- Blank interior tile skipping uses exact geometric intersection instead of coarse bounding-box tests: Liang-Barsky segment-vs-AABB clipping plus exact arc/circle-vs-AABB checks omit empty interior pages while preserving stable `R<row>C<col>` coordinates on the Assembly Key page.
- Oversized-part safety cap (`TemplateMaxTiles = 64`, returning `ErrTemplateExceedsMaxTiles`, HTTP `400`) prevents accidentally queuing 150 office pages for a large sign and prompts the operator to export DXF/plotter output instead.

### 4. Dual-Axis Calibration Rulers, Registration Crosshairs, and Traceability Stamps
- Office laser and inkjet printers frequently scale X and Y slightly differently due to feed-roller slip. Every template prints dual-axis (both horizontal X and vertical Y) `100 mm` metric and/or `4 in` imperial calibration bars labeled `"Measure to line center"` alongside a bold `"PRINT AT 100% / ACTUAL SIZE - DO NOT FIT TO PAGE"` warning.
- Multi-page templates draw `6 mm` corner registration crosshairs (`+` inside a `3 mm` circle) at printable/overlap intersections, dashed overlap trim guides, and high-contrast tile labels (`R1C1`, `R1C2`) with directional join hints.
- Whenever a part spans more than one tile, RotaryCAM prepends a fit-to-page Assembly Key overview sheet showing the full part silhouette overlaid with the `R x C` grid and shaded blank-skipped cells.
- A compact, non-overlapping part stamp box records Part ID/Name, material and thickness, overall bounding box, tile index, print date, and heat/lot number (when present), backed by localizable `TemplateLabels` (`en`, `fr`, `de`, `es`).

### 5. Shop-Floor Entry Points, Persistent Preferences, and MCP Parity
- Served via `GET /process/{id}/template-1to1.pdf` with locale-safe float parsing (`10,5` and `10.5`) and diagnostic response headers (`X-Template-Scale: 1:1`, `X-Template-Tile-Count`, `X-Template-Paper-Size`, `X-Template-Orientation`).
- One-click `Print 1:1 Template` access from the Session export menu, Sheet Unfold card, Operator Mode (`v1.3 #18`), and Shop Traveler header.
- Persistent shop defaults via right-hand `⋮` `UserPreferences` (`default_template_pdf_paper_size`, `default_template_pdf_overlap_mm`, `default_template_pdf_calibration_ruler_unit`, `default_template_pdf_include_registration_marks`, `default_template_pdf_include_hole_centers`) stored in pure-Go SQLite preferences.
- Read-only export semantics leave the Parametric Timeline untouched, while MCP tool `export_template_1to1_pdf` provides full automation parity returning PDF output plus `tile_count`, `page_count`, `part_bbox_mm`, and `scale: "1:1"`.

## Key Shop-Floor Takeaways
- Always check both the X and Y calibration bars (`100 mm` or `4 in`, center-to-center) with a tape measure before laying steel on a freshly printed template; if either axis is off, disable "Fit to Page" in the print dialog.
- Set your shop's default paper size (`Letter` or `A4`), preferred seam overlap (`10 mm` default), and ruler units (`mm`, `in`, or `both`) once via the `⋮` preference menu so every operator gets consistent prints.
- Use the prepended Assembly Key sheet on multi-page brackets to tape `R1C1`..`R<r>C<c>` tiles by aligning the `6 mm` corner registration crosshairs rather than eyeballing paper edges.
- Rely on 1:1 templates for both pre-cut blank checks and post-brake inspection: contours are strictly nominal zero-kerf CAD geometry with K-factor bend centerlines, never kerf-shifted toolpaths.
