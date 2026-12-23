---
title: "Flange Two-Holing and Pipe-End Witness Scribing for Rotary CNC"
date: 2027-06-26
slug: flange-two-holing-and-witness-scribing
description: "How RotaryCAM v1.6 reads bolt-circle geometry from plate and forged STEP flanges, solves clock angles in a chirality-safe pipe frame, and scribes weld-clear witness ticks and insertion stops straight onto the pipe."
tags: [v1.6, piping, rotary, plasma-physics, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/flange-two-holing-and-witness-scribing-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Scribe Flange Clock Angles Straight on the Rotary Table"
cta_text: "Test RotaryCAM offline on your own STEP pipe spools. Auto-detect flange bolt circles and scribe weld-clear fit-up marks in one cycle."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Ask any pipefitter where time disappears between a rotary CNC cut and a tacked spool, and flange layout is near the top of the list. Take a 6-inch Schedule 40 spool (7.11 mm wall) with a pair of 8-bolt Class 150 slip-on flanges. Your plasma or fiber laser cuts the pipe and bevels in two minutes. Then the fitter spends twenty minutes with a wrap-around, soapstone, and a two-hole pin level trying to straddle top dead center on both ends.

Manual layout fails in predictable ways. On a double-flanged spool with a 15-degree intentional offset, it is easy to mirror the clock angle on the far end and catch it only after the root pass is in. On a vertical riser, "top" does not exist, so one fitter references plant north while another grabs an arbitrary seam. On a slip-on flange, the hub slides right over the soapstone line and buries the mark before fit-up.

RotaryCAM v1.6 moves flange layout onto the rotary table. It reads bolt-circle geometry straight from your STEP spool assembly, solves clock angles in one chirality-safe pipe frame, and generates weld-clear witness ticks, callouts, and slip-on insertion stops in the same CNC cycle via low-amp plasma marking, pneumatic scribing, or cutting passes.

![Three-panel engineering diagram showing dual-source bolt-circle detection with dowel-pin anti-aliasing, chirality-safe pipe frame projection with vertical riser Plant North fallback, and end-kind-aware axial setback with slip-on insertion stop scribing](../assets/flange-two-holing-and-witness-scribing-overview.png "Dual-source bolt-circle detection, chirality-safe pipe frame projection, and weld-clear witness scribing (click to zoom)")

## 1. Reading Both Plate Flanges and Forged STEP Hardware Without Aliasing

Real piping assemblies mix cuttable flat plate flanges with forged ASME or AWWA Weld-Neck (`WN`), Slip-On (`SO`), Socket-Weld (`SW`), and Blind (`BL`) flanges bought off the shelf. You do not want your CAM software cutting a forged flange out of plate, yet you still need its bolt holes to drive the witness marks on the mating pipe end.

RotaryCAM handles both sources uniformly. It inspects cuttable flat plate flanges and read-only forged reference hardware solids alike, extracting cylindrical through-hole faces aligned with the flange normal within 1.5 degrees on a shared bolt-circle radius (`R_BCD`) within 0.25 mm. During automatic STEP discovery, read-only forged solids default to Slip-On (`SO`) fit-up and cuttable flat plates default to slip-on plate rings (assuming the bore slips over the pipe OD). Weld-Neck (`WN`), Socket-Weld (`SW`), Blind (`BL`), and butt-weld plate rings are specified by passing explicit end descriptors through the API or MCP inspection workflow.

A naive angular-spacing detector fails on a common shop detail: locating dowel pins. Take an 8-bolt flange with one same-diameter dowel pin drilled halfway between two bolts (at `theta + 22.5 deg`). A greatest-common-divisor spacing check sees the 22.5-degree gap, aliases it to a 16-bolt circle (`K = 2N`), and computes the two-hole angle as `11.25 deg` instead of `22.5 deg`. Every bolt hole on the spool clocks wrong by 11.25 degrees.

RotaryCAM defeats dowel-pin aliasing with a two-stage gate:

1. **Strict Full-Ring Slot Occupancy (all `k` slots matched):** A candidate bolt circle (`k >= 4`) is accepted only when every evenly spaced angular slot `theta_0 + j * (360 deg / k)` is matched by a distinct through-hole within 0.5 degrees. A sparse 16-slot hypothesis with 9 holes fails immediately, while an 8-bolt ring with an extra same-diameter dowel pin on the bolt circle passes with all 8 slots matched and isolates the dowel pin as an outlier.
2. **Compact Offline Catalog Cross-Check:** Each detected ring `(k, 2 * R_BCD, d_hole)` is checked within 0.5 mm against a compact 26-size offline reference table covering ASME B16.5 Class 150 (2" to 24") and Class 300 (2" to 12"), ASME B16.47-A Class 150 (26", 30", 36"), and AWWA C207 Class D (4", 6", 8", 12"). Other valid full-ring sizes or pressure classes are classified cleanly as custom bolt circles.

From bolt count `N`, RotaryCAM computes the two-holing datum `theta_2H = 180 deg / N` and signed clock deviation `delta_theta_clk`, wrapped into the closed interval `[-180 deg / N, +180 deg / N]`. Within tolerance (0.5 degrees default), the end is classified as two-holed. An intentional offset, such as `+15.0 deg`, is classified as clocked off two-hole and scribed as `TOP CLK +15.0` with zero errors. When `N` is not divisible by 4 (6-bolt or 10-bolt rings that cannot straddle both vertical and horizontal planes), RotaryCAM emits a non-quadrant bolt count advisory.

## 2. Chirality-Safe Pipe Projection and the Vertical Riser Guard

Double-flanged spools invite a subtle geometry bug: if a CAM kernel projects bolt angles onto each end's local outward face normal, the `+X` and `-X` ends face opposite directions and flip the sign of `delta_theta_clk`. A `+15 deg` flange on one end gets scribed at `-15 deg` on the other.

```text
  STEP SPOOL ASSEMBLY                   CANONICAL PIPE FRAME (+X along pipe)
   (-X End)        (+X End)             v_perp  = v_ref - (v_ref . x_stock) * x_stock
   [Flange A]=====[Flange B]            A_datum = atan2(v_perp . z_stock, v_perp . y_stock)
     |               |                  A_bolt  = atan2(r_i    . z_stock, r_i    . y_stock)
     +--- Same right-handed basis --->  Identical chirality on both ends
```

RotaryCAM prevents mirror inversion by projecting every bolt center and world reference vector `v_ref` (Gravity Up `+Z_world` by default) into the pipe's single canonical right-handed coordinate frame. Both `A_datum` and every bolt angle use the same `atan2` basis on `(y_stock, z_stock)`, keeping handedness identical across both ends.

Vertical risers trigger a second edge case. Within 3 degrees of vertical (`||v_perp|| < sin 3 deg`, roughly `0.05234`), Gravity Up is nearly collinear with the pipe axis and `atan2` loses numerical stability. RotaryCAM's Vertical Riser Singularity Guard automatically switches `v_ref` to Plant North (`+Y_world`), tags the end as a Plant North riser, and changes the scribed callout from `TOP 2H` to `N / 2H` (or `N CLK +15.0` when clocked). Fitters see immediately which reference plane the tick uses.

> **Stop spending 20 minutes per spool with a wrap-around and soapstone.** RotaryCAM reads forged and plate flanges directly from your STEP assembly and sets up exact fit-up marks for your rotary cut cycle. [Download the Free Trial](../../download/thanks.html) and test it offline on your own spools.

## 3. Weld-Clear Axial Setbacks and Insertion-Depth Stop Rings

A witness mark that lands inside the bevel zone, weld cap, or slip-on hub is useless as soon as fit-up begins. RotaryCAM shifts every axial witness tick and text callout inward from the cut face by an end-kind-aware setback `x_setback`:

| Flange End Kind | Axial Setback Formula (`x_setback`) | Worked Example (6" Sch 40, `t = 7.11 mm`, `s_user = 15.0 mm`) | Extra Fit-Up Scribe |
|---|---|---|---|
| **Slip-On (`SO`) / Socket-Weld (`SW`)** | `delta_insert + min(1.4 * t_pipe, t_hub) + s_user` | `8.71 + 9.95 + 15.0 = 33.66 mm` (Slip-On with `delta_insert = 7.11 + 1.6 = 8.71 mm`) | Circumferential insertion-depth stop ring at `x = delta_insert` |
| **Weld-Neck (`WN`) / Blind (`BL`)** | `t_pipe * tan(beta) + c_cap + s_user` | `7.11 * tan(37.5 deg) + 4.0 + 15.0 = 24.46 mm` (with `c_cap = 4.0 mm`) | None (clears bevel shoulder plus weld cap) |
| **Plate Ring / Custom** | `SO` formula when bore slips over pipe OD, else `WN` formula | Matches configured fit-up | Insertion stop ring when slip-on |

For Slip-On flanges, the optional transverse insertion-depth stop ring sits at `t_pipe + 1.6 mm` from the pipe end. For Socket-Weld flanges, it uses an explicit insertion-depth override when supplied, or defaults to `max(t_hub - 1.6 mm, t_pipe + 1.6 mm)` from the hub thickness (a `25.0 mm` default hub thickness yields `23.4 mm`). The fitter slides the flange on until the hub meets the scribed ring, aligns the bolt holes to the `TOP 2H` tick (plus optional `90 / 180 / 270 deg` quadrant ticks), and tacks without reaching for a tape measure.

## 4. Flip-Invariant Nesting and Pre-Flight Safety Checks

On a rotary table, parts rarely stay in their CAD orientation. During 1D rotary stick nesting, the nester rolls parts and applies `0 deg` or `180 deg` auto-flips to pair complementary bevels and cut scrap.

To prevent post-nest angle drift, RotaryCAM bakes axial datum ticks, quadrant ticks, insertion stop rings, and single-stroke engraving callouts directly into the pipe's part geometry in the canonical pipe frame as scribe features. Each witness feature uses RotaryCAM's scribe mode (`plasma_mark` by default, with `mark` and `cut` also supported for pneumatic scribing or cutting passes). Because those strokes travel rigidly with the pipe body through 1D stick nesting, a 180-degree nest flip keeps every tick locked to the exact mating end. Note that in the current v1.6 build, materializing witness features onto the pipe geometry requires passing the inspection analyses into the witness-scribing configuration call via the API or MCP automation workflow rather than triggering Apply Scribe alone in the web UI.

Four built-in pre-flight checks validate flange inspection and offline QA trace audits so bad bolt-circle readings or unsafe setbacks are caught early:

- **Full-ring slot occupancy:** Rejects any bolt circle where all `k` angular slots are not occupied by distinct matched holes.
- **Riser fallback:** Confirms vertical risers within 3 degrees switched to Plant North (`N / 2H`).
- **Weld-zone clearance:** Checks that witness ticks clear the minimum pipe-wall floor (`t_pipe`) during flange inspection, and verifies full hub, fillet, and bevel-zone clearance during offline QA trace audits.
- **Post-nest transform drift:** Verifies in offline QA trace audits that scribed ticks stay within `0.1 deg` of the transformed flange datum after stick nesting.

Shop defaults for scribing enable, two-hole tolerance, user setback, quadrant ticks, and slip-on insertion stops carry cleanly across sessions with full undo/redo support, and both flange inspection and witness-scribing configuration are exposed through the API and MCP automation layer for repeatable spool pipelines.

## Try RotaryCAM Offline on Your Own Spools

Flange two-holing and pipe-end witness scribing are part of the v1.6 piping release, built specifically for plasma and fiber laser shops running rotary tables. You do not need to wait to evaluate the core rotary workflow: grab the free offline trial, load your own STEP or DXF tube and plate files, and inspect the generated toolpaths and G-code directly on your shop workstation.

[Download the Free Trial](../../download/thanks.html)
