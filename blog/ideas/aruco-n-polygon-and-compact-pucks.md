# Blog Post Ideas: Compact Single-Magnet ArUco Pucks and N-Polygon Remnant Scanning (`v1.3` #17)

> **Target Audiences:** Plasma/laser operators using drop remnants, 3D-printing makers, and computer-vision / projective-geometry engineers.
> **Core Engineering Narrative:** Extending `DICT_4X4_50` photo-to-remnant calibration from 4-corner rectangles to arbitrary concave N-polygons with deterministic ascending tag IDs, while shrinking printable `.3mf`/`.svg` magnetic targets down to compact `36 mm` to `44 mm` single-magnet pucks with unmistakably different silhouettes for calibration (`0` to `3`) versus vertex (`4` to `19`) markers.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Scan L-Shaped and Notched Offcuts in One Phone Photo With Quarter-Sized Magnetic Pucks"

### Hook
Good steel remnants are rarely tidy rectangles. They are L-shapes, notched skeletons, and crooked trapezoids covered in mill scale, rust streaks, and dark slat shadows that fool auto-threshold photo tools. Now you just snap a few compact magnetic arrow pucks right onto the corners and take one phone photo.

### Key Points
- **Compact single-magnet pucks (`36 mm` to `44 mm`):** Ditch oversized hand-sized multi-magnet targets. The updated `.3mf` and printable `.svg` generator sizes the housing directly to a single center disc magnet (`8`, `10`, `12`, `15`, or `20 mm`) while keeping a crisp white quiet zone so your phone reads them cleanly from standing height.
- **Unmistakable calibration vs. vertex shapes (even in single-color prints):** The 4 skew-calibration pucks (`CAL 0` to `CAL 3`) use a square chamfered corner-bracket frame with raised L-tabs. Vertex pucks (`V1`, `V2`, `V3`...) use a pointed arrow-tip silhouette so you touch the tip straight onto each steel corner without mixing up sets.
- **Two smart scan modes for rusty or shiny drop:** When you place `0` to `3` plus 3 or more vertex pucks, RotaryCAM auto-switches to N-polygon mode. Pick **Direct N-Polygon Drop** to ignore rust, glare, shadows, and dark slats completely, or **Clip Photo Cutouts Inside N-Polygon** to detect existing holes strictly inside your exact outer boundary.
- **Print only the kit you need:** Download the **Calibration Set (`0` to `3`)**, **Vertex Expansion Pack (`4` to `11`, up to 16)**, or the **Complete Kit (`0` to `11`)** as ready-to-slice `.3mf` or paper-printable `.svg`.

### Visual / Demo Assets
- Photo or render comparing the compact `40 mm` square `CAL 0` corner-bracket puck beside the pointed arrow-tip `V1` vertex puck (with underside single disc-magnet pocket inset).
- Side-by-side remnant scan screenshot: phone photo of a concave 6-vertex L-shape steel drop with `0` to `3` + `4` to `9` markers vs. the extracted exact polygon nested on the remnant rack.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Deterministic Ascending-ID Homography Projection for Concave N-Polygon Remnants"

### Hook
Fitting a simple polygon to an unordered set of detected marker points is ambiguous the moment an offcut turns concave (an L-shape or notched drop has multiple valid non-self-intersecting loops). Splitting tag ID ranges between projective frame calibration and ordered vertex pointers eliminates heuristic sorting completely.

### Key Points
- **Separated `DICT_4X4_50` calibration and vertex ID spaces:** In `rotary-remnant-vision` (`aruco_targets.rs` + `lib.rs`), tags `0..=3` solve the exact `3x3` projective homography `H` (`pixel -> mm`) for perspective and scale rectification, while tags `4..=49` supply ordered polygon vertices.
- **Zero-ambiguity concave ordering and calibrated tip offset:** Detected vertex markers are sorted strictly ascending by tag ID (`4 -> 5 -> 6 -> ... -> K`), making concave L-shapes and notches 100% deterministic. Each arrow puck's physical tip sits at a known offset anchored to tag corner `0`, projected straight through `H` into calibrated `mm` (or tag center for flat paper SVGs).
- **WASM-safe self-intersection diagnostics:** Before saving to the remnant rack, a runtime invariant rejects any crossed vertex loop and names the exact offending `V#` tag IDs so operators immediately see which two pucks were swapped on the plate.
- **Parametric generator parity and preference defaults:** The `.3mf` and `.svg` generators, MCP tools, and 3-dot `UserPreferences` (`179..=181`: `default_aruco_puck_compact_mm = 40.0`, `default_aruco_vertex_pack_count = 8`, `default_aruco_npoly_mode = "direct_polygon"`) stay synchronized with automated E2E verification on a synthetic 6-vertex concave L-shape photo.

### Visual / Demo Assets
- Projective geometry diagram showing `H` solved from `CAL 0..3`, calibrated tip offset from tag corner `0` on `V1..V6`, and ascending ID closure around a concave notch.
- Diagnostic mockup illustrating the self-intersection error message highlighting swapped vertex tags (e.g., `V3` crossing `V5`).
