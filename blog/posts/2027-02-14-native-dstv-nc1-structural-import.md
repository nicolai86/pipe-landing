---
title: "Native DSTV (.nc1) Structural Steel Import Without STEP Round-Trips"
date: 2027-02-14
slug: native-dstv-nc1-structural-import
description: "Drop Tekla, SDS2, or Advance Steel .nc1 bundles straight into RotaryCAM v1.2 for instant 3D meshing, right-handed 4-axis beamline mapping, and stick nesting."
tags: [v1.2, structural-steel, rotary, nesting, cad-import]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Cut Tekla & SDS2 .nc1 Beams Without STEP"
cta_text: "Try RotaryCAM offline on your own STEP, DXF, and structural files with instant 3D simulation and 4-axis G-code."
image: /blog/assets/native-dstv-nc1-structural-import-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

When a structural steel detailer finishes a mezzanine or portal frame in Tekla Structures, SDS2, or Autodesk Advance Steel, they hand the shop a `.zip` folder full of `.nc1` files. Every W12x26 beam, C8x11.5 channel, L4x4x1/4 angle, HSS4x4x1/4 tube, and 1/2" gusset plate is already described in plain ASCII using the DSTV-NC standard.

Yet on most shop floors running 4-axis rotary plasma cutters or light beamlines, that clean handoff hits a wall. Desktop plasma CAM tools rarely read `.nc1` natively. So the fabricator emails the detailer back asking for 3D STEP exports, waits a day for a 150 MB assembly file, and then watches a heavy CAD kernel churn for minutes just to tessellate forty beams. Worse, the STEP round-trip strips out the exact fabrication data the detailer already entered: piece marks, steel grades, part quantities, tapped-hole flags, and scribe callouts. Operators end up re-typing stick counts by hand and chalking beam numbers with soapstone.

In RotaryCAM v1.2, you drop a single `.nc1` file, a multi-file selection, or an entire `.zip` job package straight onto the upload zone. Our pure-Rust parser reads the DSTV data directly, synthesizes a 3D verification mesh in milliseconds without invoking OpenCASCADE, maps every cope, hole, and scribe onto 4-axis Beamline Emulation coordinates, and seeds your stick nest and Shop Traveler BOM automatically.

![Three-panel technical overview of Native DSTV (.nc1) Structural Steel Import Without STEP Round-Trips](../assets/native-dstv-nc1-structural-import-overview.png "Native DSTV (.nc1) Structural Steel Import Without STEP Round-Trips (click to zoom)")

## Parsing Real-World `.nc1` Files (Not Just Textbook Spec)

The DSTV-NC 7th Edition specification looks neat on paper, with fixed 24-line `ST` headers followed by `AK` (outer contour), `IK` (inner cutout), `BO` (holes), and `SI` (scribe text) blocks. Real files exported from Tekla, SDS2, and Advance Steel are messier.

We built our pure-Rust DSTV lexer and parser (`rotary-cad-vector`, WASM-safe, zero CAD-kernel dependencies) to handle the real-world quirks that break brittle importers:

- **Embedded comments and short headers:** Exporters often slip `**` comments inside `ST` or omit optional lines 17 through 24 and jump straight into `AK` or `BO`. Our scanner strips `**` lines before counting positional fields and peeks for 2-letter block markers so the first geometry block is never lost.
- **Fortran collisions and dual lengths:** Legacy posts glue minus signs onto numbers or suffixes (`100.00-12.50`, `100.00u-5.00`) and emit dual gross/saw-cut lengths (`1200.00,1195.00`). Our tokenizer splits cleanly on sign and suffix transitions while preserving scientific notation (`1e-3`), Windows-1252 bytes, and multi-part concatenated `ST ... EN` files.
- **Datum suffixes and vertex radii:** Single-letter datum suffixes (`u`, `o`, `s`, `w`) resolve relative to each face, while vertex radii `r` in `AK`/`IK` solve as exact tangent fillets or circular arc spans (`r > 0` CCW, `r < 0` CW) tessellated to `<= 0.15 mm` chord tolerance.
- **Zero silent drops:** Unsupported 5-axis bevel tokens (`w`/`d` on `AK`) and non-cutting shop ops (`PU` punch, `KO` powder mark, `KA` camber, `SC` saw) parse cleanly and surface as explicit diagnostics rather than disappearing silently.

Even for imperial AISC profiles like `W12X26` or `L4X4X1/4`, DSTV-NC stores dimensions on disk in millimeters. The parser reads millimeters natively and leaves inch/metric formatting to the UI.

## Right-Handed (`det = +1`) 4-Axis Beamline Mapping

Mapping unfolded 2D DSTV faces (`v` front/web, `h` back, `o` top flange, `u` bottom flange) onto a 4-axis rotary chuck `(X, A)` has a notorious trap: chiral reflection. If you mix signs across faces while chasing a quick visual match, you get a `det = -1` coordinate transform. Symmetric square tubing hides the bug, but the first unequal-leg angle, one-sided bolted splice plate, or asymmetric beam cope comes off the table mirror-imaged as scrap.

To guarantee zero mirror inversion across all six supported profile codes, RotaryCAM maps the 3D DSTV beam frame `(X_d, Y_d, Z_d)` into our right-handed stock frame `(X_rc, U_rc, V_rc)` using only proper rigid rotations (`det = +1`), keeping `X = x` along the chuck axis:

| DSTV | Profile | Rigid Rotation (`det = +1`) | Canonical RotaryCAM Mapping |
|---|---|---|---|
| `I` | W-Beam / IPE | `(+X_d, -Z_d, +Y_d)` | Geodesic I-beam wall encoder (`TopFlange`, `BottomFlange`, `NegUWeb`, `PosUWeb`) |
| `M` | Rect / Sq HSS | `(+X_d, -Z_d, +Y_d)` | `A = wrap_360(atan2(v, u))` across `v`, `h`, `o`, `u` |
| `R`/`RO`/`RU` | Round Pipe | `(+X_d, -Z_d, +Y_d)` | Circumferential unwrap `A = (y / (PI * h)) * 360` |
| `B` | Flat Plate | `(+X_d, -Z_d, +Y_d)` | Direct 2D sheet `(X = x, A = y)` |
| `U` | C-Channel | `(+X_d, +Z_d, -Y_d)` (180 deg roll) | Web back locked to `+U`; flanges at `-V` and `+V` |
| `L` | Angle Iron | `(+X_d, +Z_d, -Y_d)` (180 deg roll) | Heel at `(+b/2, +h/2)`; `v`-leg on `+U`, `u`-leg on `+V` |

```text
DSTV W-Beam (code I)                RotaryCAM Right-Handed Frame (det = +1)
                                                  +V (o: TopFlange)
      o (top flange, y: 0..b)                    ===================
     +-----------------------+                           | |
     |          | |          |              v (NegUWeb)  | |  h (PosUWeb)
     |  v (web) | |  h (web) |         -U <--------------+ +--------------> +U
     |          | |          |                           | |
     +-----------------------+                   ===================
      u (bottom flange)                           -V (u: BottomFlange)
```

All five rotary profile mappings (`I`, `M`, `R`/`RO`/`RU`, `U`, `L`) are locked down by a kinematics round-trip test: we take the emitted `(X, A)` toolpath coordinates, run them back through `ProfileCrossSectionGeometry::get_profile_point`, and verify they recover the exact 3D `(X, u, v)` point within `< 0.001 mm` analytically (`< 0.002 mm` under geodesic `IBeamWall` locking), while flat `B` plates map directly as `(X = x, A = y)` in mm.

> **Zero mirrored angles, zero STEP re-exports, and zero manual BOM re-entry.** RotaryCAM v1.2 turns a 40-beam detailer `.zip` into verified 3D toolpaths, nested stick counts, and ready-to-run 4-axis G-code in seconds. Want to test our plasma CAM workflow on your current jobs right now? [Download the Free Trial](../../download/thanks.html) and run it offline on your own STEP and DXF parts.

## Built-In Plasma Guards: Flanges, `k`-Zones, Pop-Marks, and Scribes

Accurate coordinates are only half the job. Turning detailing geometry into safe plasma G-code means catching four beamline failure modes before the torch fires:

1. **Stock edges vs. actual cuts (`AK` extraction):** An `AK` block traces the full face perimeter, including uncut mill edges. RotaryCAM filters longitudinal stock edges (`y <= 0.05 mm` or `y >= face_height - 0.05 mm`), extracts end miters near `x = 0` and `x = L` as `StartCut` / `EndCut`, and isolates inward excursions as open `Notch` copes.
2. **I-beam flange-shadow clipping:** Detailers often draw a web cope in `AK` all the way to `y = 0` or `y = h`, crossing the flange thickness band `[0, s_f]` or `[h - s_f, h]`. RotaryCAM clips web `AK` notches to the inner flange bounds `[s_f, h - s_f]` so the torch never air-cuts removed flange space while meeting top and bottom flange copes cleanly.
3. **Web hole deduplication, `k`-zone checks, and `d <= 0` pop-marks:** Coincident through-web bolt holes on `v` and `h` (`<= 0.5 mm`) deduplicate so the torch never double-pierces. Holes encroaching on the root fillet `k`-zone (`y - d/2 < s_f + r`) keep their exact nominal coordinates (never silently shifted) and raise a `HoleInFilletZone` warning. Center-punch pop-marks (`d <= 0`) are filtered before kerf offsetting to prevent zero-radius contour crashes, while slotted (`l`) holes tessellate directly into stadium cutouts, and tapped (`g`) and countersunk (`s`) modifiers carry through with advisory warnings.
4. **Outward-readable `SI` scribes and mirror lock:** Scribe callouts render with our single-stroke stick font (`ScribeOrigin::DstvScribe`), check wall containment against `[s_f + r, h - s_f - r]` on I-beam webs (and a `1.0 mm` edge margin on flanges and other profiles), and flip reading direction on back-viewed `I`/`M` faces (`h` and `u`) so piece marks never read backwards. Flat `B` plates with DSTV scribes are automatically mirror-locked during 2D nesting.

## Zero-OCCT Instant 3D Meshing and End-to-End Shop Flow

Because the DSTV header already gives exact `h`, `b`, `s_f`, `s_w`, and `L`, our pure-Rust mesher builds a fast 3D stock/web/miter verification mesh along `X in [0, L]` in the same `det = +1` frame (applying 2D `AK` polygon copes and miters on I-beam webs and flat plates, `AK` span bounds on flanges, channels, and angles, and `ST` header end-cut angles on HSS and round pipe) and packs it straight into RotaryCAM's `RCM1` binary mesh, paired with 3D `BO`, `IK`, and `SI` toolpath overlays. A multi-beam `.zip` previews in the browser in milliseconds without OpenCASCADE.

From there, the rest of the shop workflow connects automatically:

- **Seeded stick and sheet quantities:** `ST` header counts pre-populate 1D stick and 2D flat-plate nesting and survive Parametric Timeline undo/redo resets.
- **Piece marks straight to the floor:** DSTV `piece_id` flows into the part inspector, BOM, and Shop Traveler PDF.
- **One-click sample verification:** Test the entire pipeline immediately using the bundled `W12x26 Coped Beam (.nc1)` Quick CAD Fixture right on the home screen.

## Test RotaryCAM on Your Own Parts Today

Native DSTV (`.nc1`) structural import ships in RotaryCAM v1.2 (Pro Shop tier, with full 3D inspection and truncated G-code preview in the free evaluation, plus full G-code preview on the bundled `W12x26 Coped Beam (.nc1)` Quick CAD Fixture). While we put the finishing touches on v1.2, you can run RotaryCAM completely offline on your own STEP assemblies, DXF brackets, and rotary tube jobs right now.

<div class="blog-inline-cta" role="region" aria-label="Try a C6x8.2 stair stringer header assembly in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect 4-axis beamline mapping on a C6x8.2 stair stringer header assembly</strong>
    <span class="blog-inline-cta-text">See right-handed web and flange tread-bolt arrays, 0.875 in AISC flange copes, and anchor slots compile straight to Mach4 ESS G-code in your browser.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=bZLfTuwgEMbveYpJTE40emrp_jnVBGPijfc-wGbKzrYcKTRA3fbthW6bddWkATrMN_y-gSt42Q5lVoAPqFwcnTI1OWgI93FC76mt9PgIFWGrlSGorA6AzuHo4Q8cdO-bOGJUgbQdedYbFTwow1qUTVKkeb0j71nnrIwzdBp9izEhkFOoAVdbJptevoOmQ4B3os72Qaxjkc7Rh6LjDMSYsXuCtxyu8ztI380c4XBdxvyL4GsMrosUXJXT1g1jbfRDX4zKBo0hvbTh4GybygebSgZLXtyOjwwm2x4OKEkcqYJB8FgYzCC20Kkgm9P_KPI47hWKh3u-jfgXwmC73dyqQZQn-XqWF0leY02CZ7zYXFZZqOdb-Y15MfScDCf81wV_-BV_lW1OABzMKIrp6N2Mki3Hc7648NqGk7yyIdj27IM_fAfXZOI6rY7nNpDZyz4kTFR1Exj7b5UJ07PapXcze8viO3QB_j6dbyh1LWVErmIz5Fn5L5WeMX5uOJFPZ9fYxdUqxdgn" class="blog-cta-primary blog-inline-cta-btn">Open C6x8.2 Stair Header in Live Editor</a>
  </div>
</div>

[Download the Free Trial](../../download/thanks.html) and see how fast your shop can go from CAD to verified G-code.
