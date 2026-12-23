---
title: "Thick-Plate Fiber Laser ARM Ring-Mode and Optical Wobble"
date: 2027-06-09
slug: fiber-laser-arm-ring-and-wobble
description: "How RotaryCAM v1.6 models Adjustable Ring Mode (ARM) core-to-ring power shaping, native optical head wobble, automatic kerf widening, and 12-30 kW cut charts across four industrial laser controllers."
tags: [v1.6, fiber-laser, post-processors, kerf, thick-plate]
author: "Raphael Randschau"
image: /blog/assets/fiber-laser-arm-ring-and-wobble-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Cut 12-30 kW Thick Plate Without Blowouts or Nozzle Burn"
cta_text: "Try RotaryCAM offline on your own STEP or DXF plate jobs, complete with calibrated cut charts and industrial laser post-processors."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Pushing a 15 to 30 kW fiber laser through 20 mm mild steel or 16 mm aluminum with a tight single-mode Gaussian spot is a fast way to scrap a sheet and ruin a protective window. Concentrate 20 kW into a needle-thin keyhole and the pierce explodes upward. Once cutting starts, the narrow kerf traps molten slag at the bottom of the plate, welding slugs back to the part and leaving heavy bottom dross. On thick aluminum or copper, specular back-reflection trips the source interlock mid-sheet.

Faking beam oscillation with CAM-generated `G01` XY micro-chords only trades one problem for another. Thousands of sub-millimeter moves starve the CNC look-ahead buffer, rattle the gantry, and leave chatter marks along the cut edge.

RotaryCAM v1.6 solves this at the physics and controller layer. It models Adjustable Ring Mode (ARM) core-to-ring power shaping and native optical head wobble directly in the cut charts, kerf planner, and four industrial laser post-processors. Plasma tables, CO2 lasers, and fiber setups at or below 12 kW stay 100% unchanged unless you explicitly opt in.

![Three-panel engineering diagram comparing Gaussian vs. ARM core-to-ring power shaping, optical wobble amplitude clearance inside a copper nozzle bore, and deterministic effective kerf widening across four industrial laser controllers](../assets/fiber-laser-arm-ring-and-wobble-overview.png "ARM ring-mode power shaping, optical wobble nozzle clearance, and effective kerf compensation in RotaryCAM v1.6 (click to zoom)")

## 1. Core-to-Ring Power Shaping (ARM Ring-Mode)

Dual-beam fiber sources split power between a dense inner core and a concentric outer ring. On 10 to 30 mm plate, that outer ring widens the thermal footprint around the keyhole and stabilizes the melt pool so assist gas flushes slag cleanly out of the kerf.

RotaryCAM v1.6 exposes two primary ARM controls across the Laser panel, cut charts, and multi-stage pierce schedules:

- **ARM Ring-Mode toggle:** An explicit opt-in switch that keeps plasma jobs and `<= 12 kW` laser setups byte-for-byte unchanged unless enabled.
- **Ring power ratio:** Bounded to `0.0` through `1.0` (`0%` to `100%` outer-ring power), tunable independently for steady-state cuts and each individual pierce stage.

Multi-stage piercing shows the biggest immediate gain. On 25 mm mild steel, early pierce stages push more power into the outer ring to preheat the puddle and calm blowout spatter, then shift energy back toward the core to punch through cleanly and transition into steady-state cutting.

To protect the delivery fiber on reflective plate, all seeded thick-plate Aluminum presets (`15-30 kW`) ship with the back-reflection interlock enabled by default, as does the dynamic fallback cut-chart generator when synthesizing thick-plate parameters for Aluminum, Copper, and Brass.

## 2. Native Optical Wobble vs. G01 XY Micro-Chords

Rather than shaking a heavy gantry with `G01` XY micro-segments, modern high-power heads oscillate the beam optically with internal galvo mirrors. The machine glides along the nominal contour while the beam sweeps at hundreds of hertz inside the kerf, keeping G-code compact and look-ahead buffers full.

RotaryCAM v1.6 supports four native wobble patterns (Off, Circular, Figure-8, and Transverse) within calibrated physical bounds:

- **Amplitude:** `0.0` to `1.5 mm`
- **Frequency:** `0.0` to `2000.0 Hz`

Amplitude also needs a clear margin inside the copper nozzle orifice so the oscillating beam never clips the tip, overheats the copper, or disrupts coaxial assist-gas flow:

```text
          Nozzle Bore (D_nozzle = 2.0 mm)
      |-------------------------------------|
      |   <-- safe clearance margin -->     |
      |        [  === beam sweep ===  ]     |
      |          |<-- 2 * A_wobble -->|     |
      |-------------------------------------|

  Safety envelope:  A_wobble < 0.45 * D_nozzle
  For D = 2.0 mm:   A_wobble < 0.90 mm  (max sweep < 1.80 mm)
```

When synthesizing fallback cut charts, RotaryCAM keeps default wobble amplitudes conservatively at or below `0.40 * D_nozzle`. Manual settings are clamped to `1.5 mm`, and pre-export diagnostics flag any active amplitude at or above `0.45 * D_nozzle` (such as `0.90 mm` on a `2.0 mm` nozzle) as a non-blocking warning so you can dial it back before sending the program to the table.

> **Stop burning copper nozzles and scrapping 20 mm plate.** RotaryCAM flags oversized wobble sweep, widens kerf automatically, and outputs native controller beam-shaping directives offline before you press Cycle Start. [Download the Free Trial](../../download/thanks.html) and test your own thick-plate STEP or DXF files.

## 3. Deterministic Kerf Widening and Automatic Wobble Suspension

Optical wobble physically widens the cut slot. If CAM compensates only for static Gaussian kerf, bolt holes come out oversized and outer contours cut undersized.

Whenever wobble is active, RotaryCAM widens effective kerf deterministically:

```text
w_eff = w_0 + 2.0 * A_wobble
```

For example, a `0.25 mm` base kerf with `0.35 mm` wobble produces `w_eff = 0.95 mm`. Unless a vendor cut chart explicitly marks its nominal kerf as already including wobble width, the planner widens toolpath compensation by `2.0 * A_wobble` so holes and outer profiles stay on print.

RotaryCAM also suspends wobble automatically whenever oscillation would hurt cut quality or safety:

- Etch, marking, and scribe passes
- PVC protective-film pre-passes
- High-speed fly-cut grids
- Acute corner-cooling pauses

Before every rapid (`G0`), shutter-off (`M05`/`M5`), and program footer (`M30`), the post-processor emits an explicit wobble-off reset so scribe lines stay crisp and the head never rapids with a stale scan command.

## 4. Four Industrial Laser Dialects and 12-30 kW Cut Charts

Four industrial laser post-processors emit controller-specific beam-shaping and wobble directives:

| Controller Dialect | Native Beam-Shape & Wobble Output | Safety Reset Behavior |
|---|---|---|
| **CypCut / FSCUT** (`cypcut_fscut.lua`) | `(CYP_LAYER_1: ... RingRatio=.. Wobble=..)` with `(CYP_ARM_RING ...)` and `(CYP_WOBBLE ...)` | Wobble-off directive before shutter-off, rapid, and footer |
| **Beckhoff TwinCAT** (`beckhoff_twincat.lua`) | `(TWINCAT_LASER_BEAM_SHAPE RING_RATIO=.. CORE_S=.. RING_S=.. WOBBLE_MODE=.. AMP=.. FREQ=..)` comment directive | Resets active wobble before `M05`/`M5` and program end |
| **Siemens SINUMERIK 840D / ONE** (`sinumerik_840d_one.lua`) | Fast analog outputs `$A_OUT[5..8]` (ring %, wobble mode `0..3`, amplitude mm, freq Hz) | Explicitly zeroed in preamble, before `M5`, and footer |
| **FANUC 31i-LB** (`fanuc_31i_lb.lua`) | `(FANUC_31ILB_BEAM_SHAPE ...)` comment directive | Comment-only output for drop-in safety |

Note for SINUMERIK shops: while `sinumerik_840d_one.lua` emits `$A_OUT[5..8]` for ring and wobble control, RotaryCAM's built-in laser G-code linter currently whitelists only `$A_OUT[1..4]`. Expanding that whitelist is tracked before automated dialect readiness checks sign off on SINUMERIK ARM/wobble programs.

To eliminate manual spreadsheet setup, v1.6 seeds 60 calibrated thick-plate presets across **15 kW, 20 kW, and 30 kW** for Mild Steel (`10-30 mm`), Stainless Steel (`8-25 mm`), and Aluminum (`8-20 mm`), complete with tuned ring power ratios, wobble settings, and multi-stage pierce schedules. For thicknesses or reflective alloys outside the seeded catalog (such as thick-plate Copper and Brass), the dynamic fallback generator synthesizes physics-based starting charts up to `30 kW`.

## 5. Pre-Export Diagnostics and Studio Workflow

Before G-code leaves the desk, RotaryCAM runs live pre-export diagnostics on your active ARM and wobble settings. If a ring power ratio falls out of bounds or a wobble amplitude or frequency exceeds physical limits or the nozzle-clearance margin, the diagnostics panel flags a non-blocking warning so you can inspect and adjust the parameter before cutting.

In the studio UI, ARM and wobble controls live in the Laser panel and stay enabled at every power tier (including `3 kW` defaults), with a status badge indicating whether your selected source is in the recommended `>= 6 kW` active tier or running as an opt-in below `6 kW`. Every numeric field accepts both dot and European comma decimals (`0.35` or `0,35`), lets you save or reset shop defaults through the right-hand `⋮` preferences menu, and records edits in the Parametric Timeline for instant Undo/Redo. For automated shop scripting, the seeded thick-plate cut charts are also queryable through RotaryCAM's local MCP interface.

## Shop-Floor Takeaways

- **Match wobble to nozzle bore first:** Keep `A_wobble < 0.45 * D_nozzle` before cutting heavy plate; oversized sweep burns copper tips faster than feedrate mistakes.
- **Let kerf widen automatically:** Leave the "kerf includes wobble" option off unless your vendor cut chart explicitly includes wobble width in its nominal kerf column.
- **Use staged pierce ring ratios:** Ramp outer-ring power down across pierce stages on 15-30 mm steel, and keep the back-reflection interlock enabled on thick Aluminum, Copper, and Brass.
- **Save proven defaults and dry-run new posts:** Store your shop's verified ARM and wobble defaults through the `⋮` menu, and inspect the emitted beam-shaping comments or analog outputs against your controller's OEM manual before cutting live `12-30 kW` plate.

## Test It Offline on Your Own Files

RotaryCAM runs 100% offline with zero cloud lock-in. Load your own STEP or DXF plate jobs, verify kerf compensation and simulation, and inspect the generated G-code before cutting a single millimeter of steel.

[Download the Free Trial](../../download/thanks.html)
