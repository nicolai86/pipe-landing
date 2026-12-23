---
title: "Building Industrial Pipe Spool Fabrication and Shop Travelers"
date: 2027-07-02
slug: industrial-spool-fabrication-complete
description: "How RotaryCAM v1.7 is building forged fitting recognition, path-independent rolled-offset math, four-mode cut-length deductions, and offline 3-page Spool Fit-Up Shop Travelers."
tags: [v1.7, piping, rotary, bevel, post-processors]
author: "Raphael Randschau"
image: /blog/assets/industrial-spool-fabrication-complete-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Prepare Your Shop for v1.7 Pipe Spool Workflows"
cta_text: "Test RotaryCAM offline on your own piping STEP assemblies, cut lists, and shop travelers before v1.7 ships."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Piping shops rarely receive clean, pre-trimmed single-pipe CAD files. You get a multi-body STEP assembly straight from plant engineering, packed with forged butt-weld elbows, concentric and eccentric reducers, weld-neck and slip-on flanges, tees, olets, caps, and valves. Before your rotary plasma or fiber laser strikes an arc, someone has to separate cuttable pipe runs from purchased fittings, calculate take-outs, check weld gaps, and clock flanges around compound 3D rolled offsets.

Generic CAM tools fail on these assemblies in three costly ways. Forged elbows with 5 mm bevel-land collars get hijacked as mandrel-bent tubes. Naive cut-length math estimates elbow take-out from pipe OD instead of ASME NPS, or double-deducts a 3.0 mm weld gap already modeled in STEP, leaving a 4" Schedule 40 spool 6 mm short at tack-up. And naive 3D frame-tracking math drifts flange bolt holes out of 2H square across vertical risers and rolled offsets. For RotaryCAM v1.7, we have built the core spool solver, four pre-cut safety checks, and the offline 3-page Spool Fit-Up Shop Traveler PDF generator, with full live STEP upload and session wiring next in line.

![Three-panel engineering diagram showing the physical clamp-leg gate for forged elbow recognition, path-independent rolled-offset math, and cut-length datum resolution feeding a 3-page Spool Traveler PDF.](../assets/industrial-spool-fabrication-complete-overview.png "Forged fitting recognition, rolled-offset math, and 3-page Spool Traveler pipeline (click to zoom)")

## 1. Forged Elbows vs. Bent Tubes: The Physical Clamp-Leg Gate

A forged ASME B16.9 butt-weld elbow is not just a bare torus in real CAD exports. Drafters and piping catalogs routinely add short cylindrical tangent collars on both ports to represent the bevel land. A naive geometry classifier sees a torus joined to two cylinders and routes the elbow straight into the mandrel-bent tube pipeline.

Today's live STEP bent-tube classifier only rejects solids shorter than `0.8 * OD`. Inside the new v1.7 spool solver, we added a physical rotary-draw bender clamp-leg gate to separate forged elbows from true bent tubes once live STEP ingestion is wired in:

```text
L_clamp_min = max(1.25 * OD, 30.0 mm)
```

Under this gate, a torus-and-cylinder solid qualifies as a bent tube only if at least one terminal straight leg meets `L_leg >= L_clamp_min`. On 4" Schedule 40 pipe (`OD = 114.3 mm`), `L_clamp_min` is `142.88 mm`. A forged 4" elbow with 6 mm bevel collars cannot sit in a rotary-draw clamp die, so the spool solver routes it to forged fitting recognition while real mandrel-bent tubes pass cleanly.

Once in fitting recognition, the solver matches elbows against ASME B16.9 centerline radii by nominal pipe size (`1.5 * NPS` for long radius from `1"` NPS upward, `38.1 mm` or `3.0 * NPS` for `1/2"` NPS long radius, and `1.0 * NPS` for short radius starting at `1"` NPS) rather than estimating from `1.5 * OD`:

| Pipe Size | ASME B36.10M OD | ASME B16.9 LR (`1.5 * NPS`) | Naive `1.5 * OD` | Error per Elbow |
|---|---|---|---|---|
| 1" NPS (DN25) | 33.4 mm | 38.10 mm | 50.10 mm | +12.00 mm (+31.5%) |
| 2" NPS (DN50) | 60.3 mm | 76.20 mm | 90.45 mm | +14.25 mm (+18.7%) |
| 4" NPS (DN100) | 114.3 mm | 152.40 mm | 171.45 mm | +19.05 mm (+12.5%) |
| 6" NPS (DN150) | 168.3 mm | 228.60 mm | 252.45 mm | +23.85 mm (+10.4%) |

On a 2" Schedule 40 spool with two long-radius elbows, `1.5 * OD` math cuts the connecting pup piece **28.5 mm too short**. Using coaxial port clustering, bolt-circle detection, and OD/wall continuity, the v1.7 spool solver classifies elbows, concentric and eccentric reducers, weld-neck, slip-on, blind, and lap-joint flanges, equal and reducing tees, olets, caps, and valves as purchased non-cuttable fittings. Wiring that solver into live STEP upload so purchased fittings automatically populate the session BOM and stay out of the rotary nest is the next integration milestone for v1.7.

## 2. Path-Independent Rolled Offsets Without Flange Clock Drift

Once fittings are identified, the spool solver builds a connected piping network. Calculating rolling-index angles around a compound 3D rolled offset is where naive step-by-step frame tracking breaks down: small 3D rotational errors build up around turns and vertical risers, throwing flange bolt holes out of 2H square.

RotaryCAM eliminates path-dependent drift by anchoring every pipe run to a fixed world reference:

- **Horizontal and inclined pipes:** Straight up (`+Z`) projected perpendicular to the pipe centerline defines `0 deg` top-dead-center (TDC).
- **Vertical risers:** Within `3 deg` of vertical (`+/-Z`), the reference switches cleanly to world `+Y` (`North / 2H`).

```text
Horizontal / Inclined Run          Vertical Riser (< 3 deg from +/-Z)
      +Z (0 deg TDC)                     +Y (North / 2H)
         ^                                  ^
         |                                  |
   ======*======> pipe axis                 O  (vertical riser)
```

At each elbow, the solver computes the bend plane from the incoming and outgoing pipe directions and measures the roll angle directly against those fixed references. On a `180 deg` return bend, opposite pipe directions cancel out standard bend-plane math, so the solver uses the elbow's center of curvature to keep the bend plane well-defined instead of failing.

The solver walks the spool from a single starting port so every branch has a consistent reference. On closed piping loops, the closing connection reports an explicit closed-loop rotational drift warning rather than silently twisting parent flange clocking.

> **Stop losing half a shift to bad take-outs and rolled-offset rework.** RotaryCAM runs 100% locally on your shop workstation, turning piping CAD jobs into rotary plasma and fiber laser G-code you can trust before cutting a single length of Schedule 40 or 80 pipe. [Download the Free Trial](../../download/thanks.html)

## 3. Four-Mode Cut Math, Field-Weld Splits, and Revision Groundwork

Even with exact elbow dimensions, cut lengths fail when CAM ignores how the CAD file was modeled. Some exports use centerline nodes, others model physical butt-weld faces with a 3.0 mm root gap, and slip-on or socket-weld fittings require extra socket expansion clearance.

The v1.7 spool solver resolves pipe cut lengths through four explicit end-datum modes (applied symmetrically to both ends of a pipe segment):

| Pipe-End Datum Mode | How Cut Length Is Resolved |
|---|---|
| Centerline node | Deducts ASME B16.9 / B16.5 catalog take-out plus asymmetric root gap (`1.0 * root gap` pipe-to-fitting, `0.5 * root gap` pipe-to-pipe). |
| Modeled weld face | Measures face-to-face span and deducts only `max(0.0, required root gap - modeled gap)`, preventing double-deducted gaps. |
| Slip-on flange / Socket weld | Deducts catalog take-out plus a `1.6 mm` socket expansion gap (`catalog take-out + 1.6 mm`). |

On a `3.2 mm` shop root-gap spec where the customer STEP already models `3.0 mm` gaps, modeled weld-face mode deducts only `0.2 mm` per end instead of stripping another `3.2 mm`. (ASME B16.5 raised-face height adjustments of `0.0 mm` for Class 150/300 vs. `6.4 mm` for Class 400+ already live in RotaryCAM's PCF/IDF importer; bringing per-end datums and flange-class rules into the spool solver is queued for the next v1.7 pass.)

When auto-splitting is enabled in the spool solver (it defaults to off on new sessions today), any spool that exceeds your shipping box (`6000 x 2400 x 2400 mm` default) or weight limit (`1500 kg`) is split at the midpoint of long straight runs (`>= 300 mm`, leaving at least `150 mm` per side) with a field weld (`FW`). Field-fit welds (`FFW`) are currently supported as `FFW-xx` joint tags and sub-spool split boundaries, while automatic square-cut trim allowances for field-fit ends are still to come.

The solver also records a structural joint signature for every weld (capturing the connected nominal pipe sizes, weld type, and joint location rounded to `0.1 mm`) as groundwork for Rev-B CAD tracking. Today, weld bubbles are still numbered sequentially per solve; wiring those joint signatures into the revision diff engine to keep weld-bubble numbers and MTR heat-IDs intact across minor CAD revisions, and hooking pipe-schedule substitution directly into spool take-out recalculation, are both part of the remaining v1.7 session integration.

## 4. Offline 3-Page Spool Travelers and Shop-Floor Guardrails

RotaryCAM's offline 3-page Spool Fit-Up Shop Traveler PDF generator is already working in English, Spanish, French, and German on A4 landscape sheets:

1. **Page 1 (Isometric Sketch, Fitting BOM & Weld Log):** A clean schematic isometric sketch with a rolled-offset hatch triangle and weld-bubble callouts, paired with the Bill of Materials and the Shop & Field Welds table (with an optional MTR Heat ID column).
2. **Page 2 (Rolled-Offset Fit-Up & 2H Flange Clocking):** The compound rolled-offset fit-up table alongside up to four 2H flange clock dials.
3. **Page 3 (Pipe Cut List & Shop Sign-Off):** The pipe cut list with bevel details and a Fitter / Welder / QC sign-off block.

In the browser UI today, operators can enter the Spool ID, pick the traveler language, toggle the MTR Heat ID column, and download the 3-page PDF directly. Multi-angle isometric camera selection driven straight from the solved spool layout and an interactive 3D spool overlay are planned for later in the v1.7 cycle.

Shop-floor guardrails are taking shape alongside the traveler:

- **One-time shop defaults:** Ten spool settings (shipping box, max weight, auto `FW` split, `1.5 mm` OD tolerance, datum mode, traveler paper size, MTR columns, and camera mode) expose the right-hand 3-dot (`⋮`) preference menu so your shop defaults stick between sessions.
- **Four built-in pre-cut safety checks:** The core diagnostic checker flags forged elbows misclassified as bent tubes (`< L_clamp_min`), double-deducted weld gaps beyond `0.05 mm`, closed-loop rotational drift above `1.0 deg`, and degenerate `180 deg` return-bend frames. When a spool audit is present on a session during G-code generation, these checks log diagnostic error alerts in the workspace.
- **Headless shop automation:** RotaryCAM's MCP server currently exposes `v17_configure_spool_rules` (to save global shop spool defaults) and `v17_render_spool_traveler_pdf` (to generate the 3-page traveler PDF from structured spool data). Full headless assembly analysis, per-joint overrides, and per-session Undo/Redo history for spool rules are next up as the spool solver is wired into live sessions.

## Try It on Your Own STEP Assemblies

Industrial spool fabrication is coming together for RotaryCAM v1.7, building directly on the ASME piping catalog, 2H flange scribing, and rotary plasma and fiber laser kinematics already in the app today. Load one of your own STEP or DXF jobs offline, check the cut lengths and bevel preps, and see how much fit-up time you can save on the shop floor.

[Download the Free Trial](../../download/thanks.html)
