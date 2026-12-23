---
title: "Fiber Laser Kinematics: Asymmetric GJLAP S-Curves, Tilt-Prevention, and Hex/Rotary Fly-Cut"
date: 2027-08-22
slug: laser-kinematics-gjlap-and-advanced-flycut
description: "How RotaryCAM v1.8 is tackling double-rounded corners, tipped slugs, air re-senses, and chuck reversals on 2D flat-sheet and rotary fiber lasers."
tags: [v1.8, fiber-laser, rotary, kinematics, fly-cut, post-processors]
author: "Raphael Randschau"
image: /blog/assets/laser-kinematics-gjlap-and-advanced-flycut-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Faster corners, fewer tipped slugs, smoother rotary cuts"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts. Try our current sheet and rotary CAM workflows while v1.8 laser kinematics land."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

A 6 kW fiber laser cutting 2 mm mild steel brackets or 60.3 mm OD perforated tube rarely loses cycle time on the straightaways. It loses time and money on five recurring shop-floor failures: corner deceleration chatter, double-rounded tolerances when CAM splines collide with native CNC lookahead, tipped slugs shattering a ceramic ring and nozzle, capacitive height sensors diving into an already-vaporized 8 mm bolt hole, and rotary chucks reversing back and forth across a 24-hole tube ring.

In RotaryCAM v1.8, we are building four coordinated physics layers into our local-first, offline fiber laser planner: asymmetric GJLAP S-curve corner blending, non-convex slug remediation, beam-gated corner nanojoints, and continuous rotary and 60-degree hex fly-cutting. Today, these planners run inside our post-compile laser audit pass alongside four built-in pre-flight safety checks, laying the verified math foundation before we wire the synthesized toolpaths directly into the emitted `.nc` G-code stream and 3D simulator.

![Three-panel engineering diagram showing asymmetric GJLAP S-curve corner blending without double-rounding, single-pierce spiral slug vaporization with beam-gated nanojoints, and 3-pass Steinmetz rotary hole-ring fly-cutting with inner-bore back-wall energy checks.](../assets/laser-kinematics-gjlap-and-advanced-flycut-overview.png "RotaryCAM v1.8 fiber laser kinematics, slug tilt-prevention, and continuous rotary/hex fly-cutting (click to zoom)")

## 1. Asymmetric GJLAP S-Curve Blending Without Double-Rounding

Most modern laser controllers already run high-speed corner smoothing (`G187`, `G64`, `G642`, or `G05.1`). When a CAM system unconditionally injects explicit corner splines on top of those modes, the controller smooths the spline a second time. That double-rounding silently blows through a `0.05 mm` tab-and-slot fit-up tolerance.

RotaryCAM v1.8 enforces a strict either-or blend ownership model so CAM and controller never fight over the same corner:

- **Controller-owned corners (default):** RotaryCAM calculates velocity caps without modifying the corner geometry. The controller owns the path smoothing, so zero double-rounding can occur.
- **CAM-blended corners:** For controllers without built-in spline lookahead, RotaryCAM generates explicit corner blends within your corner tolerance (`0.05 mm` default), sampling each blend across a fixed 7-point curve grid.

Real parts also have asymmetric corners: a 60 mm straight edge meeting a 4 mm locating notch. A symmetric blend either crawls on the long edge or overflows the short notch. Our 2D XY corner planner enforces shared-segment non-overlap across every straight edge:

```text
  Corner i-1              Shared Straight Edge                 Corner i
  -----------+====================|====================+-----------
             |<-- Outgoing leg -->| |<-- Incoming leg -->|
             (max 45% of edge)       (max 45% of edge)
             Scaled down proportionally whenever both legs exceed 95%
```

Each blend leg is capped at `45%` of its straight segment, and neighboring legs scale down proportionally whenever their combined length exceeds `95%` of that shared edge. Keeping the curve control handles inside half of each leg length guarantees the blend stays strictly inside the original corner triangle, so it never bulges into an adjacent notch. An iterative corner-deviation solver then checks true worst-case distance from the sharp corner to stay inside tolerance.

For speed, the corner velocity ceiling is calculated from the shorter of the two blend legs rather than an average that overestimates short-notch clearance, keeping transitions smooth without slamming into tight features.

## 2. Non-Convex Slug Chopping, Spiral Vaporization, and Corner Nanojoints

On 1.5 mm to 4.0 mm sheet, a single tipped slug can knock the cutting head offline and ruin an entire nested sheet. Our v1.8 slug-prevention planner targets the three main tip-up failure modes:

### Non-Convex Slug Cross-Chopping
Real internal scrap is rarely a neat rectangle. L-shaped cutouts and notched pockets defeat simple grid choppers. RotaryCAM erodes the scrap boundary inward to protect part edges, subtracts any internal islands when present, and slices axis-aligned horizontal and vertical chop cuts across the scrap bounding box to break large drops into manageable pieces. It maintains two practical clearances:

- **Wall clearance:** Half the kerf width plus at least `0.35 mm` (or `0.75x` kerf width on wider kerfs), giving roughly `0.43 mm` on a `0.16 mm` fiber kerf.
- **Pierce clearance:** Half the minimum pierce diameter plus at least `0.35 mm` (or `0.5x` kerf width), keeping every chop pierce safely away from finished walls.

Whenever a chop line crosses an earlier kerf, the planner inserts a height-sensor lock window so the capacitive sensor holds steady across the slot instead of diving into it.

### Single-Pierce Spiral Vaporization
Small holes (`<= 12 mm` inscribed diameter; `6.0 mm` default in the UI, API, and MCP tool, or `10.0 mm` in the underlying planner defaults) on thin steel (`<= 3.0 mm`) or aluminum (`<= 2.5 mm`) are better vaporized from the inside out than left as loose slugs. The material safety check blocks copper, brass, and PVC to protect optics and shop air.

Historically, spiral vaporization had a notorious failure mode: the machine vaporized the slug, then issued a second capacitive sense and re-pierce on the hole perimeter over an empty void. RotaryCAM connects the spiral tail directly to the nearest perimeter vertex with a straight positional join, firing a single height sense on intact center metal, locking height across both the spiral and the perimeter, and marking the hole consumed. Zero air re-sense.

> **Cut cleaner nests without babysitting the head.** Every tipped slug or air re-sense costs you a ceramic ring, a nozzle, and a scrapped sheet. RotaryCAM is built to help you validate sheet and tube nests offline before you load a single plate. [Download the Free Trial](../../download/thanks.html)

### Beam-Gated Corner Nanojoints
For thin parts (`<= 4.0 mm`) that can tip onto the slats, RotaryCAM plans a tiny physical nanojoint tab (`0.35 mm` default, configurable from `0.15 mm` to `0.50 mm`). Adding the effective kerf width (`0.16 mm` default) produces a `0.51 mm` centerline beam-off gap.

Instead of decelerating to a dead stop, the planner emits high-speed beam-gated fly-over hooks (`M63`/`M107` off and `M62`/`M106` on for standard laser controllers, or `M5 S0` / `M4 S<power>` for grblHAL lasers) while the head glides across the gap. Plate thicker than `4.0 mm` automatically falls back to a standard micro-joint.

To prevent fused parts and heavy grind work, the core planner checks for adequate post-kerf leg length (covering sensor margin, gap, and kerf clearance), supports `+/- 3 mm` slat keep-out zones, protected edge spans, and bend-line corridors, and flags that software kerf compensation is required. Wiring live slat and bend-line exclusions plus automatic software-kerf enforcement into the session audit pass is part of our upcoming integration step.

## 3. Continuous Rotary Fly-Cut and 60-Degree Hex-Grid Regimes

Perforated tubes and dense sheet grids punish standard contour-by-contour cutting. On a rotary chuck, reversing the `A` axis on every hole shakes the tube, heats the drive, and wastes seconds per ring.

| Regime | Target Geometry | Motion Strategy | Key Details |
|---|---|---|---|
| Circumferential tube slits & slots | Tube slots & ring slits | Hold `X` constant, spin `A` continuously in one direction | Unwrapped `A` angles + safe-`Z` `G92` angle resets |
| Rotary hole-ring fly-cut | Dense round-pipe hole rings | 3-pass Steinmetz schedule (two `+/- 16.1 deg` helical passes + one circumferential pass) | Keeps axial-to-rotary slope within `+/- 0.289`; constant-feed `G1 X A F` moves |
| 60-degree hex-grid fly-cut | Staggered circular or hex sheet arrays | Single horizontal (`0 deg`) scan pass for circles; 3-axis passes for hex honeycombs | Straight collinear row strokes with locked height sensing |

For round pipes, rotary hole-ring fly-cut (off by default in the UI so operators opt in per job) decomposes dense hole rings into a 3-pass Steinmetz schedule: two shallow helical passes angled at `+16.1 deg` and `-16.1 deg` from circumferential (keeping the axial-to-circumferential slope at half of `tan(30 deg)`, or `0.289`) followed by a third circumferential pass that holds `X` constant while rotating `A`. Unwrapped `A` angles prevent winding errors, and inter-ring `G92` resets only fire at safe `Z`. (An alternative arc-chain mode is not yet implemented and currently maps to the 3-pass Steinmetz planner; moves currently emit standard constant-feed `G1 X A F` rather than `G93` inverse-time feed.)

Back-wall burn-through protection replaces fixed tube-diameter cutoffs with a 1D analytical beam-divergence estimate: dividing laser power by cutting speed and the projected spot diameter on the far wall, then comparing that energy density against an `18.0 J/cm^2` damage threshold. Today this runs as an advisory diagnostic check; wiring coaxial through-wall hole-pair exemptions and automatic stroke gating into the session pass is on the next milestone.

On 2D flat sheets with 60-degree staggered hole patterns, hex-grid fly-cut (also opt-in from the UI) scans circular hole grids along the `0 deg` horizontal axis and reserves 3-axis scanning for true hexagonal honeycomb cutouts. Each row generates straight collinear strokes with a single intact-margin height sense and lock across connected rows so the sensor does not dip over open holes.

## 4. Pre-Flight Safety Checks, Controls, and What Comes Next

Every one of the four built-in pre-flight safety checks runs continuously in our post-compile audit pass and automated laser kinematics regression suite:

1. **Corner blend accuracy:** Flags if any explicit corner blend exceeds the configured chord-error tolerance.
2. **Single-pierce spiral integrity:** Flags if a vaporized hole ever attempts a duplicate pierce or second air sense.
3. **Nanojoint width bounds:** Flags if a planned nanojoint tab falls outside the safe `0.15 mm` to `0.50 mm` physical range.
4. **Fly-cut pitch consistency:** Flags if measured fly-cut hole spacing drifts beyond the configured pitch tolerance (`0.25 mm` default).

Each setting in the v1.8 laser panel includes the right-hand `⋮` defaults menu, and changing an input or dropdown saves directly to your process settings and records into the parametric timeline for instant Undo and Redo. The panel's preview action buttons and the `rotarycam-mcp` laser planning tool currently act as stateless read-only previews (exposing 8 of the 10 settings in MCP, with full MCP user-preference parity still ahead). Built-in laser cut presets already carry a static back-reflection interlock flag and a `0.95` target dwell quantile preference, while live photodiode telemetry ingestion and automated dwell tuning remain planned for a later release.

Next on our v1.8 integration track: splicing these verified GJLAP blends, slug chops, nanojoints, and rotary fly-cut strokes directly into the main `.nc` G-code compiler and 3D simulator, plus completing live slat/bend exclusion wiring and full MCP parity.

## Try RotaryCAM Offline on Your Own Parts

You do not need a cloud account or a live machine hookup to evaluate RotaryCAM. Load your own STEP tubes or DXF sheet nests offline today, test our current rotary and flat-sheet workflows, and follow along as the v1.8 fiber laser kinematics land in compiled G-code.

[Download the Free Trial](../../download/thanks.html)
