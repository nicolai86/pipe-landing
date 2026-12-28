---
title: "Catching Post-Processor Torch Crashes Before Cycle Start"
date: 2026-12-24
slug: spatial-safety-linter-separation-logic
description: "Most plasma and tube CAM tools check your toolpath before the post-processor runs, never the final .nc file going onto your USB drive. Here is how RotaryCAM verifies raw G-code across 19 controller dialects using continuous swept-envelope geometry and Separation Logic."
tags: [engineering, safety, g-code, formal-verification]
author: "Raphael Randschau"
image: /blog/assets/spatial-safety-linter-og.png
cta_kicker: "SPATIAL SAFETY LINTER IN ROTARYCAM v1.0"
cta_title: "Check the final .nc file for crashes before Cycle Start"
cta_text: "Post G-code for your controller and every export gets checked line by line, with any failing line flagged in 3D."
---

One missing `G0 Z` retract before spinning a 50x50 mm (2"x2") square tube can drive a steel corner **7 mm (over 1/4") straight into your torch shield** and snap a magnetic breakaway mount. Worse yet, a post-processor glitch that leaves a plasma torch live during a `G0` rapid will drag an arc right across a 20 ft stick of steel or straight into a hold-down clamp.

High-end 5-axis milling shops have used standalone post-processed `.nc` verifiers (like VERICUT or NCSIMUL) for decades, but most plasma and tube CAM software only checks your cut path *before* the post-processor runs. Once a post-processor formats that path into `.nc` text for SimCNC, LinuxCNC QTPlasmaC, Mach3, MASSO, Centroid Acorn, or Hypertherm EIA, nobody checks the actual lines of G-code going onto your USB drive. You only find out a retract was dropped, a `G92` offset shifted, or a rotary index stayed too low when you press Cycle Start.

In [RotaryCAM](../../), we built a **Spatial Safety Linter** that verifies the *final emitted `.nc` file* across all **19 supported controller dialects**. It runs automatically in milliseconds on **every G-code export** (single parts, 2D flat sheets, and multi-stick packs), as well as whenever you validate a custom Lua post-processor or import a SheetCam `.scpost` file, with zero extra clicks. Clean exports show a green **Spatial Safety: Verified** badge and stay one-click to download; if a crash risk is caught, RotaryCAM highlights the exact failing line and asks you to confirm before saving the file to your USB drive.

![Overview of RotaryCAM's Spatial Safety Linter showing the 3-station torch envelope over a rotating 50x50 mm square tube, the 19-dialect verification pipeline, and a caught counterexample](../assets/spatial-safety-linter-overview.png "Panel 1: A 3-station torch model (shield cone, barrel, breakaway collar) swept against a rotating 50x50x3 mm (2x2 in, R8) tube. At Z = 5.0 mm, spinning to A = 45 deg drives the corner (+7.04 mm) into the nozzle. Panel 2: An independent single-pass decoder reads the final .nc file across all 19 dialects and runs six spatial checks plus a kinematic speed and dwell check. Panel 3: A caught counterexample pinpointing Line 41, the exact 4.04 mm clearance intrusion, and the minimum safe Z retract (9.04 mm / 0.36 in).")

## Why We Decode the Final `.nc` File Independently

A safety check is only trustworthy if it does not share blind spots with the code that generated the toolpath. RotaryCAM's linter runs a **completely independent, single-pass G-code modal decoder** directly on the final `.nc` text across all 19 controller dialects.

Before checking a single millimeter of geometry, it reconstructs the exact controller state line by line:

- **Units and coordinates:** `G20` (inches), `G21` (mm), and WinCNC `G22`, plus `G90`/`G91` absolute/incremental distance modes, `G53` machine-home retracts, and `G92`/`G52` work offsets.
- **Controller-specific torch fire and IHS:** Standard `M3`/`M5`, Mach4 `M62`/`M63` synced output pins, Mach3 `M11P`/`M10P` polarity rules, FlashCut Mode 1 auto-fire (`G1` on, `G0` off), SimCNC `Z#3` live surface-tracked moves, and `G38.2` / `G31` / `G200` initial height sensing (IHS) probes.
- **Scribe passes and machine frames:** Coaxial pneumatic scribe blocks (which intentionally press slightly below the stock surface to mark steel) and custom machine coordinate frames (such as `Y`-axis rotary tubes, inverted motor polarity, or linear `Y`-wrap setups).

Because the decoder reads only the emitted `.nc` text, even a typo in a custom user Lua post-processor gets caught before the file leaves your computer.

## Six Spatial Checks Plus a Speed and Dwell Check

For every decoded motion block (`G0`, `G1`, `G2`, `G3`), the linter sweeps a **3-station physical torch model** (16 mm / 5/8" shield cone, 36 mm / 1.4" torch barrel, and 50 mm / 2.0" breakaway collar) against the true cross-section of your stock (flat plate, round pipe, square/rectangular HSS, angle iron, C-channel, or I-beam):

| Check | What It Catches on the Shop Floor |
| --- | --- |
| **1. Rapid with Torch ON** | Any `G0` rapid move emitted while the plasma arc is still active (missing `M5` or torch-off pin). |
| **2. Rapid into the Steel** | Any `G0` travel move that dips below the stock surface plus rapid clearance (`2.0 mm / 0.08"`). |
| **3. Unretracted Rotary Spin** | Spinning a square tube, angle iron, channel, or I-beam while `Z` is too low to clear the swept corner peak (Panel 1 & Panel 3 above). |
| **4. Tip Dive & Flange Crash** | Driving the nozzle tip below the stock surface during a cut (beyond `1.5 mm / 0.06"`, or `2.25 mm / 0.09"` for pneumatic scribes), or banging the wider torch barrel/collar into an overhanging I-beam or channel flange. |
| **5. Chuck, Tailstock & Clamp Keep-Outs** | Sweeping linear or arc moves into rotary chuck jaws, tailstock zones, or 3D hold-down clamp boxes. |
| **6. Machine Travel Soft-Limits** | Any physical `X`, `Y`, or `Z` coordinate that steps outside your table's configured travel envelope. |

Right alongside those six spatial checks, a companion **Kinematic Rate & Dwell Verifier** checks the same decoded `.nc` stream to make sure no block exceeds your machine's `X`, `Y`, `Z`, or `A` axis velocity ceilings, catches broken `G93` inverse-time or `G94` surface-speed feedrates, and flags wrong dwell units (seconds vs. milliseconds) for the active controller dialect.

## What a Caught Bug Actually Looks Like

Here is a real bug that happens easily when someone tweaks a custom post-processor for a `50x50x3 mm (2"x2", R8)` square tube. Line 40 retracts `Z` to `5.0 mm` (plenty on flat plate), then Line 41 spins the chuck 90 degrees:

```text
38  G1 X120.000 Y0.000 F2400
39  M5                         (Torch OFF)
40  G0 Z5.000                  (Clears flat face, NOT the corner)
41  G0 A90.000                 (<-- Corner peaks at +7.04 mm at A=45 deg)
42  G0 X185.000 Y0.000
43  G38.2 Z-15.000 F600        (Next IHS touch-off)
```

Instead of silently letting a broken `.nc` file onto your USB drive, RotaryCAM flags the export, opens the counterexample drawer so you can click `Line 41` to jump straight to the offending move in the G-code viewer, and asks you to confirm before downloading:

```text
SPATIAL SAFETY FAILED (Line 41, G0, torch_on: false)
  Violation:   unretracted_rotary_index (A: 0.0 -> 90.0 deg, worst at 45.0 deg)
  Intrusion:   4.04 mm (0.16") into clearance zone (2.04 mm solid steel collision)
  Repair hint: Retract Z above rotated profile corner clearance (>= 9.04 mm / 0.36")
               before indexing A from 0.0 to 90.0 deg.
```

## Where the Math Comes From: Separation Logic Without the Voxel Tax

Under the hood, the verifier draws on recent formal-methods research applying [Separation logic](https://en.wikipedia.org/wiki/Separation_logic) to CNC programs (Lee, 2026). In software [static program analysis](https://en.wikipedia.org/wiki/Static_program_analysis), Separation Logic proves that two threads never write to the same block of memory at the same time (a [data race](https://en.wikipedia.org/wiki/Race_condition#Data_race)). Lee applied the same idea to a CNC table: treat the workspace as a **"Spatial Heap"** where the torch, the stock, and your fixtures must stay strictly disjoint, and treat any physical overlap as a **"Spatial Data Race."**

In `arXiv:2605.10437`, Lee models that spatial heap as a discrete 3D integer voxel grid dilated by bounding boxes. That works well on small milling volumes, but a `6000 x 1500 x 300 mm` (20 x 5 ft) rotary plasma table at `0.1 mm` resolution would span **2.7 trillion voxel cells**. Rather than allocating gigabytes of voxel grids or introducing voxel stair-stepping error on rounded HSS corners, we built an independent clean-room verifier in pure Rust that applies the published spatial-disjointness concept directly to **continuous analytical cross-sections, exact `atan2` corner-peak solvers, and 2D Separating Axis Theorem (SAT) polygons**.

<details>
<summary>Under the hood: swept geometry, SAT polygons & counterexamples</summary>

1. **Exact rotated cross-sections and Minkowski-rounded corners:** Flat plate is modeled as a bounded slab (`[-t, 0]` for top-of-stock datum or `[0, t]` for slat-zero datum). Round pipe uses its exact circular profile `z = sqrt(R^2 - y^2) - z_shift`. Square/rectangular HSS tubes are modeled as an inner core rectangle expanded by [Minkowski addition](https://en.wikipedia.org/wiki/Minkowski_addition) with a disk of outer corner radius `R_c` (falling back to ASTM A500 `2.0 * t` when unspecified). Open structural profiles (angle iron, C-channel, I-beam) are decomposed into exact unioned flange and web rectangles in local `(u, v)` coordinates.

2. **Exact corner-peak angles for rotary indexing:** Naive angle sampling can miss the exact peak of a sharp tube corner or angle-iron leg during a large `G0 A` index. In addition to sampling every `<= 2 deg` across `[a_start, a_end]`, the verifier solves analytically for every vertex peak angle:

   ```text
   A_i* = atan2(u_i - u_p, v_i - v_p)   (shifted by +/- 360 deg into [a_lo, a_hi])
   ```

   where `(u_p, v_p)` is the active rotation pivot (both bounding-box center and conservative area-centroid pivot for asymmetric angle iron and C-channel). For pure rotary indexing (`G0 A`), this guarantees exact worst-case corner detection. For simultaneous coordinated `(Y, Z, A)` cuts around a rounded corner, the relative path is trochoidal and verified via high-precision `<= 2 deg` discrete sampling with conservative torch-body clearance margins.

3. **Multi-station 2D Separating Axis Theorem (SAT) collision checks:** Rather than modeling the torch as a single point, the verifier builds three convex 2D polygons in the machine `(Y, Z)` plane above the nozzle tip: the tapered shield frustum (`h = 0..18 mm`), the cylindrical torch barrel (`h = 18..70 mm`), and the upper breakaway collar (`h = 70..100 mm`). At each swept sample along linear (`G0`/`G1`) and tessellated circular arc (`G2`/`G3`, chord error `<= 0.1 mm`) moves, it runs exact 2D [Separating Axis Theorem](https://en.wikipedia.org/wiki/Hyperplane_separation_theorem) overlap checks against the rotated stock rectangles and corner disks.

4. **Controller-aware Z-datum regimes:** Some plasma controllers own the `Z` axis internally (Hypertherm EIA, Starfire, Torchmate VMD, FlashCut Mode 1, and pure-2D QTPlasmaC). For those dialects, the verifier automatically enters `ControllerOwnedOpaque` mode: it skips `Z`-penetration predicates while still enforcing `RapidTorchOn`, XY `FixtureExclusionCollision`, and XY `OutOfEnvelopeMove`.

5. **Structured counterexamples:** Every failure emits a deterministic counterexample containing the violation class (`SpatialRaceKind`), 1-based line number, exact penetration depth in mm, 3D [axis-aligned bounding boxes](https://en.wikipedia.org/wiki/Minimum_bounding_box) (AABBs) for both the torch and the obstacle, active modal motion and torch state, swept `A`-axis range, and a human-readable repair hint.

</details>

## What Static Verification Does (and Does Not) Replace

No software linter can see physical steel on your table. Real 20 ft mill sticks have bow, twist, weld-seam crown, and chuck runout; cut slugs can tip up into the torch path; and an external Hardware THC dynamically adjusts `Z` outside the `.nc` file while cutting.

Static `.nc` verification draws a clean boundary: **it eliminates software and post-processor crashes in the commanded G-code**, so your magnetic breakaway mount, ohmic sensing, and THC only have to handle warped steel and tipped drops, never a buggy Lua script or a missing retract.

- **No more "dry run and pray" on exports or custom posts:** Every single-part, flat-sheet, and multi-stick `.nc` export is verified automatically right in the G-code viewer, and every custom Lua or imported SheetCam `.scpost` is checked across Flat, Round, HSS, and Multi-Part Pack jobs in milliseconds.
- **Catches real 4-axis and open-beam traps:** Overhanging I-beam flanges, spinning HSS corners, and `G92` Z-datum shifts after IHS probes are the exact failure modes that break torches on rotary tables.
- **Pinpoint fixes instead of guesswork:** When something is wrong (like a clamp inside a lead-in arc or a safe-Z setting that is 4 mm too low for a 2"x2" tube), you get the exact line number and the exact clearance needed to fix it.

<div class="blog-inline-cta" role="region" aria-label="Inspect a 4 in Sch40 process pipe Y-manifold in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect live G-code and safety checks on a 4" Sch40 pipe Y-manifold</strong>
    <span class="blog-inline-cta-text">Click any line in the G-code pane to highlight the oblique 45-degree branch cope in 3D, scrub the 1D Stick torch path, and compare emitted code across all 19 plasma Lua post-processors.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=hZFfa8IwFMXf8yku24vC1FarqNAx3IvvPu1Jrultk5k_XZJOP_7S2grCxiA0cHJy8runz5BJAwcusgToKrDxAWZQO8vJe6hlTfAx0WhkaVWxhWxZUAX2pORXQ3ByaLiAiwwCSoWmipJVAYRV5FljZPAgDdPIhTQEXmpuOLuHK_Qa42kgJ1EBLlaMi4afQVEZ4ExU2ybkkS9eoW9Jl_5BxowtCPYJjJIXaNe4V1IYZWtpHsRdKya9OJ9LM2ZMkz6RA0FYxK2bMnuCw_s-tlA6q9vsYGPelkE3DRQS8zSdpavY1jVvv1xZfs6T2Md_nnT9tyub322bzjWw9d12bIsHthv1WxoHbSF3j5CbIbk7_x3yN88dkkzBmwA-OJSVCIx9WmkCcFsPP3zqA7oAk9ehwArrPJkmyy6MsDXRUcfy89uFo8P4rGI_" class="blog-cta-primary blog-inline-cta-btn">Open 4" Sch40 Pipe Y-Manifold in Live Editor</a>
  </div>
</div>

## References

- Lee, Y. (2026). *"Separation Logic for Verifying Physical Collisions of CNC Programs."* arXiv preprint [arXiv:2605.10437](https://arxiv.org/abs/2605.10437).
- Lee, Y. (2026). *"Correct-by-Construction G-Code Generation: A Neuro-Symbolic Approach via Separation Logic."* arXiv preprint [arXiv:2605.10568](https://arxiv.org/abs/2605.10568).
