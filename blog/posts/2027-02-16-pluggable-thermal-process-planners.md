---
title: "Pluggable Thermal Process Planners and Auto Cutout Drop-Partitioning"
date: 2027-02-16
slug: pluggable-thermal-process-planners
description: "How RotaryCAM v1.2 decouples nesting, CAM planning, cut charts, and quoting from hardcoded plasma assumptions while slicing tip-up-prone laser cutout slugs before they crash your head."
tags: [v1.2, plasma-physics, fiber-laser, nesting, thc, quoting]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Stop slug tip-ups and plan plasma or laser cleanly"
cta_text: "Test RotaryCAM offline on your own STEP or DXF files. Preview auto cutout drop-partitioning, multi-process cut charts, and shop travelers."
image: /blog/assets/pluggable-thermal-process-planners-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Nothing ruins a morning on a CNC table faster than a heavy cutout slug balancing on a slat. You are cutting 10 mm plate on 75 mm slat spacing. A 110 mm x 95 mm window finishes its last millimeter of cut, the slug rocks across a single slat, and one corner kicks straight up into the travel path. On plasma, that knocks the shield off its breakaway. On a fiber laser at 0.8 mm standoff, it shatters a ceramic ring and knocks the head out of calibration.

The office side has a quieter version of the same problem. Quoting a 3 kW fiber laser stainless job with flat plasma arc-hour math underbids the gas bill, and running a fiber laser through a CAM planner with hardcoded 1.5 mm kerf floors, 12 mm lead-ins, and swirl-bevel warnings wastes steel and cycle time.

RotaryCAM v1.2 solves both together: **Auto Cutout Drop-Partitioning** eliminates tip-up slugs on laser tables at the toolpath level, and a **Pluggable Thermal Process Planner** threads real process physics through nesting, CAM planning, cut charts, and quoting without changing existing plasma output.

![Three-panel technical overview of Pluggable Thermal Process Planners and Auto Cutout Drop-Partitioning](../assets/pluggable-thermal-process-planners-overview.png "Pluggable Thermal Process Planners and Auto Cutout Drop-Partitioning (click to zoom)")

## Auto Cutout Drop-Partitioning: Chop the Laser Slug Before It Breaks Free

Operators usually fight tip-up slugs by tabbing scrap windows (forcing hand grinding later) or programming tall rapid Z-hops around every cutout (burning cycle time while leaving a landmine on the table).

Auto Cutout Drop-Partitioning is a **laser-only** feature that takes a cleaner route. It is intentionally disabled and blocked on plasma profiles: chopping an interior cutout before severing breaks the electrical work-return path and risks tip-up arc dive, so plasma jobs continue using tip-up rapid avoidance and holding tabs. On laser tables, in both Single-Part and Pack Mode, RotaryCAM checks every closed interior cutout against the table's slat pitch (`P_slat`) and orientation. When a cutout falls in the tip-up hazard regime (`0.85 * P_slat` to `2.25 * P_slat` across the slats), the planner synthesizes interior chop lines strictly **before** the parent cutout contour runs.

```text
BEFORE (Tip-Up Hazard)                 AFTER (Drop-Partitioned)
     +-------------------+                  +-------------------+
     |                   |                  |     :       :     |
     |  110 x 95 mm slug |                  | (1) :  (2)  : (3) |
     | balances on 1 slat|                  |- - -+- - - -+- - -| <-- Pass 2 (slat-normal)
     |  and kicks up at  |                  | (4) :  (5)  : (6) |
     |   final sever!    |                  |     :       :     |
     +-------------------+                  +-------------------+
  |            |            |            |            |            |
slat         slat         slat         slat         slat         slat
                                                  ^       ^
                                            Pass 1 (slat-parallel)
                                            + parent contour LAST
```

The planner targets a nominal slice pitch of `0.70 * P_slat`, nudges slat-parallel chops off slat centerlines, and verifies every resulting sub-slug stays strictly below `0.85 * P_slat` so scrap drops straight through the slats into the pan when the parent cutout severs.

Five geometric guards keep this safe on production laser nests:

1. **Matryoshka host protection:** Cutouts hosting nested parts are skipped completely so a chop never cuts a good part. Non-part internal islands are subtracted before slicing.
2. **Inward wall erosion:** The cutout is eroded inward by safe wall clearance (`c_wall`, half the effective kerf plus a buffer), and every chop endpoint is verified to stay strictly inside that eroded domain.
3. **Slat-frame alignment and anti-slat-weld nudging:** Slicing runs in the sheet's local slat frame (handling skewed plates natively). Slat-parallel chops nudge up to `+/- 15%` of the nominal slice pitch off slat-bar centerlines so the laser beam never welds scrap to a slat.
4. **Two-pass sequencing with capacitive height-control locks:** Pass 1 cuts mutually disjoint slat-parallel chords first. Pass 2 cuts orthogonal slat-normal chords, orients each chord to pierce from the endpoint farthest from Pass 1 kerfs, and applies a symmetric capacitive height-control lock across every Pass 1 crossing (`+/- 12.0 mm` default, with a `>= +/- 4.5 mm` floor).
5. **Tiny-slug laser vaporization (optional):** Cutouts `<= 15 mm` too tight for a straight chop can opt into a bounded Archimedean spiral that vaporizes the whole disc. For single-loop holes, the spiral fuses directly into the kerf-offset parent perimeter in one continuous pierce, consuming the parent cutout instead of running the parent contour separately afterward.

Chop strokes are emitted as open interior cuts and partitioned parent cutouts are marked safe, so tip-up avoidance stops inserting unnecessary elevated rapid detours.

> **Ready to test tip-up-free nesting on your own parts?**
> Drop your STEP or DXF files into RotaryCAM offline and inspect every lead-in, slat alignment, and toolpath move before you strike an arc or fire a beam.
> [Download the Free Trial](../../download/thanks.html)

## Decoupling the CAM Kernel Without Breaking Plasma

Every mature plasma CAM engine eventually hardcodes `1.5 mm` kerf floors, `3.0 deg` bevel taper, `125 V` arc power, `2.5 * t` IHS clearances, and strict work-clamp grounding order in skeleton dicing. Sprinkling laser special cases across twenty files turns planning code into a maintenance trap and risks drifting proven plasma output.

Instead, v1.2 threads a single shared process-physics layer (compiled identically for the native desktop engine and the browser preview) through the nester, CAM planner, sheet-metal scribe guard, and cut-chart engine. Plasma defaults remain **100% unchanged**: existing plasma G-code, nested sheet layouts, and all 19 plasma post-processor dialects produce the exact same output.

Here is how the same planner adapts automatically when you switch from Air Plasma to a 3 kW Fiber Laser:

| Planning Rule | Air Plasma | 3 kW Fiber Laser |
|---|---|---|
| Effective kerf floor | `>= 0.50 mm` (typical `1.2 - 1.8 mm`) | `>= 0.05 mm` (typical `0.10 - 0.28 mm`, `0.001 mm` interpolation) |
| Small-hole cuttable `D/t` | `1.5t` (dimple below floor) | `0.35t` (cuts fine bolt/pilot holes) |
| Auto-tab / micro-joint width | `(0.45 * t)` clamped `1.0 - 4.5 mm` | `max(0.15 * t, 0.25) mm` (e.g. `0.25 - 0.60 mm` on `1 - 4 mm` sheet, scaling linearly on thicker plate) |
| Bidirectional grid serpentine | Swirl-bevel warning & `> 12 mm` guard | Clean bidirectional grids, zero bevel warnings |
| Skeleton chop ordering | Work-clamp grounding order (cuts from far edge back toward clamp) | Travel-optimal order (still tracks freed hazards) |
| Press-brake bend line marking | HAZ tensile-crest crack warning active | Zero-HAZ bend-line marking allowed |
| Thermal heat grid absorption | `1.0x` (`eta = 0.22`) | `~0.36x` (tighter thermal sequencing) |
| Corner pre-deceleration floor | `0.45 - 0.60` active floor (`0.35 - 0.55` base plasma profile) | `0.05` (sharp corners without dross pooling) |

Notice two subtle engineering details in that table:

- **Ungrounded skeleton dicing still tracks freed hazards:** A fiber laser does not need a continuous electrical ground path back to the work clamp, so skeleton chops no longer have to follow strict work-clamp grounding order from the far edge inward. Even so, RotaryCAM still partitions the skeleton into exact cells and tracks disconnected scrap pieces as chops execute in travel order, so freed pieces are still flagged as tip-up hazards.
- **Alloy-aware pierce and reflection limits:** A unified alloy classifier (mild steel, stainless steel, aluminum, copper, brass, bronze, titanium, and galvanized steel) lets Fiber 1064 nm and CO2 10600 nm profiles enforce real pierce thickness curves and flag high-reflection alloys (like copper and brass on CO2). On plasma profiles, unsupported non-ferrous alloys (copper, brass, bronze, and titanium) fail closed instead of silently falling back to mild steel.

## Polymorphic Cut Charts, Real Assist-Gas Math, and Shop Travelers

A multi-process planner only helps if your cut charts, quotes, and shop-floor paperwork speak the same language as the machine.

### Starter Laser Cut Charts and `0.001 mm` Interpolation

RotaryCAM v1.2 ships built-in starter laser cut charts spanning `1.5 kW` to `30 kW` Fiber (`1.5, 3, 6, 12, 15, 20, 30 kW`) and `150 W` CO2 alongside air-plasma fallbacks (`240 * I / t^1.15`). Preset matching filters strictly by process kind before thickness bracketing, skips plasma amperage-scaling checks on laser charts, preserves `0.001 mm` kerf precision, and linearly interpolates focus offset and gas pressure between thickness rows.

### Quoting Assist Gas With Choked-Flow Physics

Flat hourly gas pricing works for shop-air plasma, not for high-pressure nitrogen on a fiber laser. The shop rate card now supports per-cubic-meter assist-gas pricing (`$/Nm3`), machine `kWh` draw, and hourly optics wear. When nozzle diameter and gas pressure are set on a batch, the quote engine computes compressible choked-flow demand (ISO 6358, `C_d = 0.85`):

- **Mild steel with O2** (`1.4 mm` nozzle at `1.2 bar` gauge): roughly **1.8 Nm3/hr** of oxygen.
- **Stainless steel with N2** (`2.0 mm` nozzle at `14 bar` gauge): roughly **27 Nm3/hr** of nitrogen.

That is over a **13x difference in gas flow** on the same machine. At `$0.80 / Nm3`, nitrogen adds over `$21` per cutting hour before electricity or optics wear. Modeling it directly protects your margin on stainless runs while leaving plasma quotes unchanged when those fields stay at zero.

### Polymorphic Shop Travelers

Shop Traveler PDFs now print a unified **PROCESS & CONSUMABLES SETUP** block: amperage, pierce height, and cut height for plasma; source power, assist gas, pressure, nozzle diameter, and focus offset for laser.

## Try RotaryCAM Offline on Your Own Parts

Whether you run a 65 A air-plasma table today or you are adding a fiber laser next quarter, RotaryCAM v1.2 lets you plan, nest, and quote real jobs offline without cloud lock-in. Download the free trial, load your own STEP or DXF files, and check your toolpaths and cut sheets before you load a plate.

[Download the Free Trial](../../download/thanks.html)
