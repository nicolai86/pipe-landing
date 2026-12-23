---
title: "Calibrated Table Slats, Sub-4 ms Pierce Diagnostics, and Safety Checks in Interactive Nesting Canvas v2"
date: 2027-03-24
slug: interactive-nesting-canvas-v2
description: "How RotaryCAM v1.3 advances Interactive Nesting Canvas v2 with calibrated table slats, sub-4 ms profile-gated pierce diagnostics, built-in bridge and scrap safety checks, Parametric Timeline undo, and MCP configuration."
tags: [v1.3, nesting, plasma-physics, rotary, post-processors]
author: "Raphael Randschau"
image: /blog/assets/interactive-nesting-canvas-v2-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Match Real Slats and Catch Bad Pierces Before Cutting"
cta_text: "Calibrate table slats, drag manual bridges and scrap cuts, and preview profile-aware pierce diagnostics offline on your own STEP or DXF files."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Load a 12.7 mm (1/2 in) mild steel plate onto a busy shop water table, and the limits of pure auto-nesting show up fast. Two weeks ago you replaced a chewed-up 3.2 mm slat bar and nudged the rack 15 mm to the left. Now your CAM tip-up overlay no longer lines up with the real steel bars underneath, and a small cutout tips right into the torch shield. On the same sheet, you want to link two heavy gussets with a single manual bridge to skip an extra 12.7 mm pierce, then drop one diagonal scrap cut so two people can lift the 65 kg skeleton off the table instead of wrestling it as one piece.

Switch over to the rotary axis on a 101.6 mm (4 in) round HSS tube or a 76 mm angle iron, and a different frustration appears: dragging a pierce point either gives you zero feedback until you post G-code, or floods your viewport with flat-table slat alerts and ERW weld-seam warnings that do not apply to open structural profiles.

RotaryCAM v1.3 brings **Interactive Nesting Canvas v2** together with browser-side WebAssembly geometry and hazard checks: calibrated slat overlays, sub-4 ms profile-gated pierce diagnostics, built-in physical safety checks for manual bridges and scrap cuts, Parametric Timeline undo/redo, and headless `configure_pack` automation over MCP.

![Three-panel engineering diagram showing calibrated table slat-grid phase alignment with manual chain bridges and diagonal scrap cuts, profile-gated live pierce diagnostics across flat plate, closed HSS, and open structural profiles, and the cut-plan safety and automation pipeline.](../assets/interactive-nesting-canvas-v2-overview.png "Calibrated slat overlays, profile-gated live pierce diagnostics, and real-time cut-plan safety checks (click to zoom)")

---

## 1. Calibrated Table Slats and Saved Shop Defaults

Real plasma tables rarely match an idealized `X = 0`, `0 deg` slat grid. Slats get flipped, replaced with thicker flat bar, laid at an angle on diagonal-slat beds, or shifted when a rack wears in. If the CAM overlay assumes an uncalibrated grid, tip-up detour logic protects the wrong spots on the plate.

RotaryCAM v1.3 places a **Slat Calibration Popover** directly in the pack panel's sheet overrides bar so operators can match the on-screen grid to their physical table in seconds:

| Setting | Default | What It Controls |
|---|---|---|
| **Slat Phase Calibrated** | `Off` | Enables phase-locked slat alignment against your physical table origin. |
| **Slat Bar Width** | `3.2 mm` (`1/8 in`) | Actual flat-bar thickness (in mm) used for tip-up support and detour calculations. |
| **Slat Angle** | `0.0 deg` | Slat orientation for straight or angled-slat water tables. |
| **Slat Phase Offset** | `0.0 mm` | Measured offset (in mm) from table datum to the first slat centerline. |
| **Default Bridge Width** | `4.0 mm` | Default web width (in mm) when dragging a manual chain bridge between parts. |
| **Scrap Cut Clearance** | `3.0 mm` | Default clearance (in mm) kept around finished part contours when drawing scrap cuts. |

Every setting carries the right-hand `⋮` (3-dot) saved-defaults menu alongside default slat-overlay visibility and live pierce diagnostics toggles. Measure your table once in millimeters (for example, `3.2 mm` for 1/8 in flat bar), save your shop default, and every future flat nest opens aligned to your real bed.

---

## 2. Profile-Gated Live Pierce Diagnostics Under 4 Milliseconds

Dragging a pierce point or breakaway tab should feel immediate, not like waiting on a server round-trip after every mouse move. RotaryCAM v1.3 evaluates live pierce and tab drag diagnostics directly inside the browser WebAssembly runtime, updating in **under 4 ms** with zero network traffic.

Just as important, the diagnostics HUD is **profile-gated** to the stock you are cutting, eliminating cross-profile noise:

| Stock Profile | Active Live Pierce & Tab Alerts | Suppressed Noise |
|---|---|---|
| **Flat Plate** | Acute inside corners (`< 60 deg` within `3.0 mm` of the vertex); slat tip-up analysis and detours run on the 2D nest overlay | Rotary chuck & ERW seam alerts |
| **Closed HSS (`Round` / `Rectangular`)** | Chuck keep-out zones, ERW weld-seam interference | Flat-table slat overlays & tip-up detours |
| **Open Structural (`AngleIron` / `Channel` / `IBeam`)** | Chuck keep-out zones, flange-tip & open-edge burn-through | Flat-table slat overlays AND ERW seam false alarms |

For example, dragging a pierce point within `3.0 mm` of a `48 deg` inside corner on `10 mm` mild steel lights up an acute-corner warning immediately under your cursor. Slide the lead-in 12 mm down the straight leg, and the alert clears in real time before you ever release the mouse button.

> **Stop burning nozzles on bad pierces and fighting heavy skeletons off the slats.** RotaryCAM v1.3 matches your real table slats, flags acute corners and chuck hazards in under 4 ms, and validates every manual bridge and scrap cut before G-code hits the controller. [Download the Free Trial](../../download/thanks.html) to test interactive nesting offline on your own STEP or DXF files.

---

## 3. Manual Chain Bridges, Post-Part Scrap Cuts, and Built-In Physical Safety Checks

Auto-nesting gets you 95% of the way to a clean sheet, but shop-floor judgment still wins the last 5%. Linking two adjacent brackets with a manual chain bridge saves a thick-plate pierce, cuts slag blowback, and extends electrode life. Dropping one diagonal scrap cut across a wide web turns a two-person skeleton wrestle into two clean drops.

Because manual canvas gestures can easily create subtle physical defects if left unchecked, RotaryCAM v1.3 runs real-time, browser-safe **cut-plan safety checks** on every sheet that includes manual chain bridges or manual scrap cuts:

1. **Physical bridge width and CLC exclusivity:** Every manual chain bridge must meet the minimum physical web width required for the active kerf and plate thickness. If a dragged bridge is too narrow for the plasma jet, the jet blows through the web and drops the part mid-cut. The check also enforces strict mutual exclusion between manual chain bridges and common-line cutting (`CLC`) on the same sheet so shared-edge kerf offsets never collide with bridge entries.
2. **Strict post-part scrap-cut ordering and IHS edge inset:** Every manual scrap cut is verified to execute strictly **after** all good part sever contours on that sheet, so you never accidentally sever the skeleton out from under an uncut part. When starting a scrap cut from the sheet boundary in edge-start mode, the start point must sit inside the plate by at least the kerf-based IHS edge inset so initial height sensing (IHS) probes solid steel instead of plunging off the edge into the water.
3. **Per-sheet duplicate-part guard:** Whenever a sheet uses manual bridges or scrap cuts, the safety check verifies that no part ID is duplicated on that sheet during interactive edits.

If any rule is violated, the check surfaces immediately in the diagnostics panel and trace output before you post `.nc` code.

---

## 4. Parametric Timeline Undo and Headless MCP Automation

Interactive canvas tools often turn into second-class browser state: you drag a bridge, hit Undo, and either lose track of your nesting state or cannot drive the same parameters from an automated workflow. RotaryCAM v1.3 keeps browser edits, Parametric Timeline history, and headless `rotarycam-mcp` configuration aligned:

```text
Browser Canvas / Slat Popover (WASM < 4 ms, zero server round-trips)
   |
   +--> Parametric Timeline History (Undo / Redo)
   |       Pack updates (manual bridges & scrap cuts) + session slat settings
   |
   +--> Real-Time Cut-Plan Safety Checks (per sheet with bridges or scrap cuts)
   |       Min bridge width | CLC exclusion | Scrap-after-parts | No duplicate parts
   |
   +--> Headless MCP Automation
           configure_pack (optional manual bridges, scrap cuts & slat calibration)
```

Manual chain bridges, manual scrap cuts, and slat-calibration settings are recorded in the Parametric Timeline instead of living only in temporary browser memory. One click of Undo steps cleanly back to your pre-bridge cut plan and restores the exact original pierce count.

On the automation side, the `configure_pack` MCP tool accepts manual chain bridges, manual scrap cuts, and all four slat-calibration fields as optional validated parameters alongside `get_pack` and `manage_pack_plates`. Headless scripts and shop-floor automations can pass the exact same bridge, scrap-cut, and slat parameters into the nesting pipeline as an operator working in the browser UI.

---

## Test Interactive Nesting Canvas v2 Offline

Whether you run a 4x8 water table with custom-spaced slats or a rotary tube plasma line cutting mixed round HSS and open angle iron, you can calibrate your slat layout, drag manual bridges and scrap cuts, and inspect live pierce diagnostics offline before cutting steel.

[Download the Free Trial](../../download/thanks.html) and load your own STEP or DXF files to test RotaryCAM on your real shop parts.
