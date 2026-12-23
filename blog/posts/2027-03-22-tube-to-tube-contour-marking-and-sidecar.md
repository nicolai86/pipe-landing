---
title: "Scribing Tube-to-Tube Fit-Up Lines Straight onto Your Host Pipe"
date: 2027-03-22
slug: tube-to-tube-contour-marking-and-sidecar
description: "Why paper wrap-around templates slow down multi-branch tube fit-up, and how RotaryCAM v1.3 scribes exact 3D saddle footprints, weld-clearance offsets, and centerline ticks straight onto round and RHS host tubes."
tags: [v1.3, rotary, piping, plasma-physics, layout]
author: "Raphael Randschau"
image: /blog/assets/tube-to-tube-contour-marking-and-sidecar-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Scribe Fit-Up Lines Straight onto Your Host Pipe"
cta_text: "Test RotaryCAM offline on your own STEP or DXF tube files. Zero cloud lock-in, full 4-axis simulation, and real G-code out."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Cutting a clean fishmouth on a 2-inch Sch 40 branch pipe takes under a minute on a rotary plasma table. Fitting ten of those diagonal braces onto a 20-foot 3-inch Sch 40 handrail stringer or a 4x4x1/4" HSS trailer rail is where the afternoon disappears.

Every fabricator knows the routine: pull a tape along the main rail, print a paper wrap-around template, tape it around the tube, hope it did not twist a quarter inch, trace the saddle with soapstone, and still nudge the branch around with a torpedo level during tack-up. Across ten stations on a long stick, small tape-measure errors compound until the final brace lands off print.

Your rotary table already holds the main tube in a known datum with sub-millimeter X-axis and A-axis positioning. In RotaryCAM v1.3, you can scribe exact 3D tube-to-tube intersection footprints, weld-clearance offsets, and quarter-point centerline ticks straight onto round pipe and rectangular HSS before the stick leaves the chuck.

![Three-panel engineering diagram showing paper wrap-around fit-up drift versus RotaryCAM parametric tube-to-tube intersection marking, BranchRadial versus HostGeodesic weld-clearance offsetting on round and RHS tubes, and the unified 3D-to-(X, A) sidecar projection pipeline.](../assets/tube-to-tube-contour-marking-and-sidecar-overview.png "Parametric tube-to-tube contour marking, weld-clearance offset modes, and unified 3D-to-(X, A) sidecar projection (click to zoom)")

## 1. Exact 3D Saddle Curves on Round Pipe and Rectangular HSS

A common 2D CAM shortcut approximates a branch footprint as an ellipse in flat `(X, A)` space. That shortcut breaks down on equal-diameter tees, eccentric joints, acute laterals down to 15 degrees, and rectangular hollow sections (RHS) where the branch drapes across a flat wall and rounds a corner radius.

RotaryCAM v1.3 ships parametric **round branch** marking in the modal UI and MCP (`apply_tube_contour_mark`) for both `Round` and `Rectangular` host tubes (with zero lateral offset and no station labels or custom chuck keep-out override yet). Under the hood, the underlying Rust solver (`TubeContourMarkSpec`) already supports three branch profiles:

- **Round branches** (shipped in the v1.3 modal UI and MCP tool: pipe-on-pipe saddles, roll-cage nodes, handrail stanchions)
- **Rectangular branches** (in the Rust solver core: square or rectangular HSS with an explicit `corner_radius_mm`, defaulting to `0.0 mm` sharp corners when omitted, and arbitrary roll angle, whereas rectangular host tubes use the standard corner-radius fallback)
- **Plate slots / gussets** (in the Rust solver core: flat structural tabs and reinforcement plates intersecting a tube wall)

Instead of ray-casting only forward from a branch center, the solver evaluates the full signed generator line `s in (-inf, +inf)` around the branch cross-section. At an acute lateral angle (such as a 20-degree brace landing on a 4-inch main chord), the heel of the branch cross-section can already sit past the host centerline plane relative to `host_x_mm`. A positive-only ray misses the heel and drops half the saddle. Evaluating the full signed line captures both heel and toe across `[15 deg, 165 deg]` (and handles non-zero lateral eccentricity in the Rust solver core, while the v1.3 UI and MCP keep lateral offset fixed at `0 mm`).

```text
  Branch Wall (alpha = 30 deg)
        \       \
         \   x   \  <-- Signed generator s in (-inf, +inf) hits both
  ========+=======+========  Host Tube Wall (Round or RHS)
         toe     heel
          <-- 1/sin(alpha) elongation along host X -->
```

When a branch overhangs the host edge or runs past `[0, L]` (or enters `chuck_keep_out_mm` when configured in the Rust solver), RotaryCAM rotates the closed intersection ring to a clean seam (`phi = 0`), clips the curve at the exact boundary via 36 iterations of safeguarded bisection, and emits a clear operator warning. The scribe never crashes into the chuck jaws or drops stray vertices.

## 2. Weld Clearance: `BranchRadial` vs. `HostGeodesic`

Scribing the nominal branch outside wall gives a tight tack-up line, but welders often want the mark pushed outward by a specific weld clearance (for example, `3.0 mm` for a 1/8-inch fillet toe check). On a 30-degree lateral or an RHS corner, there are two physically distinct ways to define that offset:

| Mode | How the Offset Is Computed | Best Shop-Floor Use Case | Result on a 30 deg Lateral (`3.0 mm`) |
| :--- | :--- | :--- | :--- |
| **`BranchRadial`** | Expands the branch cross-section outward by `weld_clearance_mm` normal to the branch barrel before projecting onto the host. | Matching a larger branch sleeve, weld-prep land, or radial clearance around the incoming wall. | Elongates along host X by `1 / sin(30 deg) = 2.0x` (`6.0 mm`) at the acute heel and toe. |
| **`HostGeodesic`** | Projects the nominal branch wall first, then offsets outward by `weld_clearance_mm` in unwrapped host surface coordinates `(X, s_perim)`. | Uniform fillet-weld leg boundary or soapstone-style visual alignment halo around the seated branch. | Holds a uniform `3.0 mm` distance along the host surface everywhere, with miter-clamped (`2.0x` limit) cusp removal. |

Miter-clamped cusp removal in `HostGeodesic` matters most on rectangular tubing. Where a footprint crosses a tight RHS corner radius, a naive parallel offset folds back on itself into a tiny bowtie loop, causing a plasma torch to double-back and gouge the wall. Clamping the miter ratio and pruning inverted segments guarantees a clean, single-pass scribe path.

> **Cut fit-up time before the first tack weld hits the steel.** Every scribed saddle footprint, centerline tick, and weld-clearance halo shares the exact chuck datum as your plasma cuts, eliminating cumulative tape-measure drift across long rails. [Download the Free Trial](../../download/thanks.html) and test it offline on your own STEP or DXF tubes.

## 3. Centerline Ticks and Zero-Tear A-Axis Motion

Even with an exact saddle outline on the host pipe, a welder needs a fast reference to align a clocked or mitered branch. RotaryCAM adds optional quarter-point centerline ticks (`6.0 mm` long, `1.5 mm` outside the contour) radiating outward at the heel (`-X`), toe (`+X`), and both lateral cheeks (`±s_perim`). The underlying Rust solver also supports optional stick-font station labels (not yet exposed in the v1.3 UI or MCP).

Two CAM details keep those marks clean on real machines:

1. **Per-item stitching tolerance (`stitch_tolerance_mm = 0.0`):** Standard 3D CAD marking import stitches fragmented endpoints within `0.5 mm`. Running that same stitcher on tiny `6.0 mm` ticks (or solver-generated stick-font letters) bridges neighboring strokes into zig-zags. RotaryCAM sets `stitch_tolerance_mm = 0.0` on ticks and labels so every stroke stays sharp and isolated.
2. **Adaptive angular smoothness (`|dA| <= 10 deg`) and solver-enforced safety:** Crossing the `0 deg / 360 deg` rotary seam without subdivision makes the A-axis spin almost a full turn backward while the scribe is down, tearing a spiral scar around the pipe. The solver adaptively subdivides segments so consecutive steps stay within `|dA| <= 10 deg`, clips geometry to `[0, L]`, rejects `ScribeMode::Cut` at spec validation (enforcing centerline `Mark` or `PlasmaMark` with zero through-cut kerf), and prunes self-intersecting cusps during generation.

## 4. Unifying 3D-to-`(X, A)` Sidecar Projection

Parametric tube-to-tube marks are not a one-off special case. Before v1.3, standalone `.markings.json` sidecar files and STEP-attached sidecar markings ran through two separate projection paths, and one lacked RHS `thickness`, `corner_radius`, closed-loop detection, and multi-trail grouping.

In v1.3, both STEP sidecars and parametric contour marks share one pure-Rust, WASM-safe projection module (`sidecar_project.rs`):

- **Unified RHS corner-radius unwrapping:** When a tube drawing omits an explicit corner radius, both paths use the same structural fallback: `clamp(wall * 1.5, min_od * 0.1, min_od * 0.45)`, keeping unwrapped surface arc lengths (`s_perim`) identical across CAD markings, wrapped DXFs, and parametric saddles.
- **Deterministic closed-loop detection:** Any 3D trail with at least 4 points and an endpoint gap `<= 0.05 mm` is classified as closed, while multi-stroke items stay grouped under `sub_paths`.
- **Local WebAssembly browser preview:** Because the same solver compiles to WebAssembly with zero external dependencies, editing `host_x_mm`, `clock_angle_deg`, `branch_angle_deg`, or `weld_clearance_mm` in the modal inputs triggers a local WebAssembly preview (`< 5 ms` solver execution after a `120 ms` input debounce) with zero server round-trip.

## 5. Shop-Floor Ergonomics: Defaults, Undo/Redo, and MCP

Every tube-contour-mark setting in v1.3 plugs into RotaryCAM's core operator guardrails:

- **Scribe or low-amp plasma mark:** Switch between a pneumatic/mechanical plate marker (`Mark`) and low-amperage plasma marking (`PlasmaMark`) to match your carriage.
- **Three-dot (`⋮`) shop defaults:** Save your preferred scribe mode, clearance mode, weld clearance, centerline ticks, and branch angle once so repeat handrail or cage jobs start pre-filled.
- **Parametric Timeline Undo/Redo:** Every applied or removed mark records a deterministic timeline operation, letting you test alternate brace spacing and inspect updated G-code without losing your cuts.
- **MCP parity:** `rotarycam-mcp` exposes `apply_tube_contour_mark` (for round branches on round or RHS host tubes) and `remove_tube_contour_mark` over gRPC so engineering teams can generate fit-up marks directly from weldment BOMs.

## Try It on Your Own Tubes

RotaryCAM v1.3 brings parametric tube-to-tube contour marking and unified sidecar projection to both Maker and Pro Shop tiers. If you build handrails, roll cages, structural trusses, or custom trailer frames, you can see how your current STEP or DXF tubes run in 4-axis simulation today.

[Download the Free Trial](../../download/thanks.html) and test RotaryCAM offline on your own files.
