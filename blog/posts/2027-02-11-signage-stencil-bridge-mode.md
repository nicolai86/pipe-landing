---
title: "From PNG Logo to Plasma-Ready Stencil Sign in One Click"
date: 2027-02-11
slug: signage-stencil-bridge-mode
description: "How RotaryCAM v1.2 traces PNG and JPG artwork in browser WebAssembly, detects floating letter centers automatically, and builds kerf-safe stencil bridges without leaving your CAM."
tags: [v1.2, signage, plasma-physics, cad-healing, wasm]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Turn PNG logos into plasma-ready steel signs in minutes"
cta_text: "Drop a PNG, JPG, SVG, or DXF into RotaryCAM, auto-bridge every floating letter center, and export clean G-code offline."
image: /blog/assets/signage-stencil-bridge-mode-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every plasma shop has taken this job. A customer texts a PNG logo for a ranch gate, monogram, or business sign and wants it cut from 11ga (3 mm) or 3/16" (4.8 mm) mild steel by Friday.

What should be a ten-minute cut turns into an hour of software gymnastics. You trace the image in Inkscape, export a DXF with 4,000 tiny line segments that make your gantry stutter, draw bridges across `O`, `A`, `R`, `B`, `0`, `4`, `6`, `8`, and `9` in CorelDRAW or LightBurn, boolean-union them, and re-export to CAM. Then you hit Cycle Start and watch the center of a `B` melt free into the water table because a 2 mm bridge on 3/16" plate could not survive the bilateral heat-affected zone (HAZ).

In **RotaryCAM v1.2**, **Signage & Stencil Studio** (included in both Maker and Pro Shop tiers) removes that entire detour. Drop a `.png` or `.jpg` straight onto RotaryCAM, dial in threshold and smoothing live in browser WebAssembly, let the engine bridge every floating letter center with plasma-safe widths, drag any bridge visually on the canvas, and export kerf-compensated G-code or a healed DXF/SVG. The exact same stencil bridge workflow works on any `.svg` or `.dxf` sign too.

Here is the geometry, plasma physics, and WebAssembly engineering behind it.

![Three-panel technical overview of From PNG Logo to Plasma-Ready Stencil Sign in One Click](../assets/signage-stencil-bridge-mode-overview.png "From PNG Logo to Plasma-Ready Stencil Sign in One Click (click to zoom)")

## 1. Sub-Pixel Bitmap Tracing Without Stuttering G-Code

Naive raster tracers turn pixel edges into stair-stepped polylines. On a CNC plasma table, thousands of 0.3 mm line segments starve the motion planner, pull the torch below target feedrate, trigger THC dive or corner over-burn, and leave heavy dross on every curve.

RotaryCAM's pure-Rust tracer builds plasma-ready vectors in four deterministic stages:

1. **Alpha-on-white compositing and metal-density normalization:** Transparent PNGs often store RGB `(0, 0, 0)` under `alpha = 0`, fooling basic tracers into cutting black rectangles. We composite RGBA over white first, then map BT.601 luminance into a metal-density field (`0` = void, `255` = metal) per your dark/light toggle. A 1-pixel `0.0` void border ensures edge-touching artwork closes cleanly without creating a phantom outer box.
2. **Otsu thresholding, smoothing, and despeckling:** Automatic Otsu thresholding picks a clean cutoff out of the box (with a manual slider override). Separable 3x3 binomial smoothing and optional morphological open/close passes strip JPEG noise and speckles below a configurable area floor (default `4.0 mm^2`).
3. **Division-free Asymptotic Decider Marching Squares:** Standard Marching Squares is ambiguous on 2x2 saddle cells where opposite corners are metal and void. Picking the wrong diagonal creates self-intersections or pinches thin strokes. We test shifted densities (`d_ij = m_ij - threshold`) with the division-free Asymptotic Decider (`d00 * d11 > d10 * d01`), avoiding floating-point cancellation and guaranteeing watertight, canonically oriented loops (CCW outers, CW holes).
4. **RDP simplification and G1 biarc fitting:** Closed rings run through an initial light Ramer-Douglas-Peucker pre-pass (`clamp(0.35 * simplify_tol, 0.03, 0.12)` = `0.0875 mm` at the `0.25 mm` default `simplify_tol_mm`) and corner-preserving Taubin smoothing before circle and G1 biarc arc-spline fitting, with full `0.25 mm` RDP simplification applied to straight line runs. Pixel staircases collapse by 60%+ into smooth `G02`/`G03` arcs and crisp corners before entering RotaryCAM's BSP planar-map healer.

To keep threshold and smoothing sliders instant (`< 30 ms` per tick), the Rust tracer compiles to WebAssembly and runs a fast RDP/Taubin ring preview (`<= 1024 px`) directly in your browser. To keep the WASM bundle under its 800 KiB gzipped ceiling, PNG and JPEG decoders stay engine-side: the browser decodes the image natively via `<canvas>` to RGBA and passes raw pixels to WASM, matching native preview math within `< 1e-6 mm` on identical RGBA buffers, while full G1 biarc fitting and BSP planar-map healing (`<= 2048 px`) run on engine apply.

> **Skip the Inkscape-to-LightBurn detour on your next custom metal sign.**
> RotaryCAM takes messy customer artwork straight to clean, kerf-compensated G-code without hand-fixing broken contours or guessing at torch clearances. [Download the Free Trial](../../download/thanks.html) and test it offline on your own DXF, SVG, or STEP files today.

## 2. Finding Every Floating Island Before Stock Splitting

Once a logo or DXF is healed into closed loops, the engine has to know which pieces of steel will actually fall onto the slats.

During normal multi-part DXF import, RotaryCAM promotes every even-depth closed loop into its own solid and shifts each bounding box to `(0, 0)` for nesting. Detecting stencil islands *after* that split would fail because the center of an `O` would already look like an unrelated washer sitting at the origin.

Signage & Stencil Studio solves this by holding a **session-level planar scene in unshifted document coordinates** and building an exact containment parity tree before stock splitting:

```text
  Depth 0 (CCW, solid metal) : Outer sign plate
    └── Depth 1 (CW, cutout) : Letter 'O' outer stroke
          └── Depth 2 (CCW)  : Floating center of 'O' (drops without a bridge)
                └── Depth 3  : Optional inner cutout
                      └── Depth 4 : Nested floating island (also bridged)
```

Every `depth >= 2` even-depth loop is a floating island that needs at least one bridge across its `(depth - 1)` cutout to its `(depth - 2)` solid parent.

If you import standalone positive letters (`"O A R B"`) without an outer plate, each letter is a Depth-0 body and its counter is a Depth-1 hole. Switch **Cut Mode** to **One-Piece Stencil** or enable **Wrap Artwork in Backing Plate Frame** (with configurable margin and corner radius), and RotaryCAM wraps a Depth-0 backing plate around the artwork. Every letter flips to a Depth-1 cutout, and every counter becomes a Depth-2 floating island ready for one-click auto-bridging.

## 3. Stencil Bridge Physics: HAZ Survival, Pierce Clearance, and Thin Serifs

Drawing a rectangle across a gap is easy in CAD. Building a bridge that survives a 45 A or 85 A plasma arc without ruining the cutout next to it takes real plasma physics.

### Bilateral HAZ Survival Floor

A stencil bridge is cut along both parallel sides. Each pass removes half a kerf width and drives heat into the remaining ligament. Make it too narrow and the two HAZ fronts meet and melt the tab away.

RotaryCAM enforces the same physical floor used across our nesting and tabbing engine:

```text
w_bridge_min(k, t) = k + max(0.5 * t, 2.0)   [mm]
```

Here `k` is your active kerf width and `t` is plate thickness. Default bridge width starts at `max(w_bridge_min + 1.0, 4.0) mm`:

| Material Thickness (`t`) | Typical Kerf (`k`) | Minimum Bridge (`w_bridge_min`) | Default Bridge Width |
| :--- | :--- | :--- | :--- |
| 14ga (`1.9 mm`) | `1.1 mm` | `3.1 mm` | `4.1 mm` |
| 11ga (`3.0 mm`) | `1.3 mm` | `3.3 mm` | `4.3 mm` |
| 3/16" (`4.8 mm`) | `1.5 mm` | `3.9 mm` | `4.9 mm` |
| 1/4" (`6.35 mm`) | `1.8 mm` | `5.0 mm` | `6.0 mm` |

### Surviving-Pocket Pierce Clearance

Bridging a letter counter splits one cutout into two smaller lobes. On small lettering, a wide bridge can pinch a lobe below the stationary plasma pierce crater diameter and blow out the letter edge.

After placing bridges, RotaryCAM runs a multi-scale pole-of-inaccessibility search to measure the largest inscribed circle inside every surviving cutout lobe against `d_pierce_min(t, k) + k`. If any pocket is too tight to pierce safely, the backend stencil engine emits `PocketTooSmallForPierce` (`pocket_too_small_for_pierce`) in `StencilTopologyReport.diagnostics` (exposed via API and MCP) so you catch tight lobes before striking an arc.

### Clamped End Embedding (Zero Serif Punch-Through)

To union a bridge cleanly via exact 2D Booleans (`FillRule::NonZero`) without zero-width sliver vertices, each bridge end extends slightly into solid metal. A blind `1.5 mm` overhang punches straight out the back of a `1.8 mm` serif stroke.

RotaryCAM casts an inward ray from each bridge anchor to measure local wall thickness (`d_solid_wall`) and clamps embedding to:

```text
e_embed = max(0.10, min(0.35 * d_solid_wall, 0.5 * w_bridge, 0.80))   [mm]
```

Large islands (`> 40 mm` span or `> 500 mm^2` area) automatically get two bridges separated by at least `120 deg`. An optional corner micro-fillet toggle (recommended for thicker plate) adds a 3-point concave-corner chamfer with setback `max(0.25 * k, 0.5 mm)` (clamped to `0.3` of the shorter adjacent edge) to relieve sharp inside corners where plasma arcs dwell. A Disjoint-Set connectivity proof then verifies every floating island is anchored to a Depth-0 parent before re-healing the planar map.

## 4. Drag-to-Adjust Canvas, Parametric Timeline, and Clean Export

Auto-placement handles most signs in one click, but signage is visual. Every bridge renders on the interactive SVG canvas so you can drag either anchor along the contour, add extra manual bridges, or delete one with live clearance checks. Stable geometry-based island IDs keep your manual edits intact even if you tweak threshold or smoothing sliders afterward.

Every retrace and bridge edit records into RotaryCAM's **Parametric Timeline**. Merging five loose islands into one solid plate invalidates stale nests and G-code caches automatically, persists across reloads, and reverses cleanly with `Ctrl+Z`. When it looks right, compile G-code for your table or download a clean, bridged DXF or SVG with fitted arcs.

## Try RotaryCAM on Your Own Files

Signage & Stencil Studio ships in **RotaryCAM v1.2** for Maker and Pro Shop users. Want to see how RotaryCAM handles your shop's flat-sheet DXFs, SVGs, or rotary tube STEP assemblies today? Grab the free trial and test it completely offline on your own machine.

[Download the Free Trial](../../download/thanks.html)
