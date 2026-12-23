---
title: "Fiber Laser SmartCAM, Conical Countersinks, 7 Dialects, and a 3D Laser Simulator"
date: 2027-03-14
slug: fiber-laser-cam-and-dialects
description: "How RotaryCAM v1.3 adds velocity-coupled PWM modulation, corner cooling, PVC pre-passes, conical countersink planning, 7 laser dialects, and a 3D laser nozzle simulator with zero plasma regressions."
tags: [v1.3, fiber-laser, post-processors, bevel, nesting, rotary]
author: "Raphael Randschau"
image: /blog/assets/fiber-laser-cam-and-dialects-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Cut Crisp Corners, Safe Alloys, and 7 Laser Dialects"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts with velocity-coupled PWM, corner cooling, and 3D laser simulation."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Running a fiber laser with plasma habits ruins parts before the first nest finishes. Load 2 mm brushed 304 stainless wrapped in protective film, and a full-power through-cut melts plastic back into the kerf unless you peel sheets by hand. Hit a 40-degree acute corner on 6 mm mild steel at constant power, and heat pools during deceleration until the tip blows out into a slag blob. Fire an unguarded continuous-wave (CW) pierce into 3 mm copper, brass, or aluminum, and back-reflection cooks an expensive cover glass or trips the laser source. Add countersunk bolt holes that still go to a drill press and controllers that speak seven incompatible dialects, and a fast fiber laser cell loses hours every week to prep work and post-processor edits.

RotaryCAM v1.2 laid the thermal physics foundation with Fly-Cut, flat-sheet cutout drop-partitioning, and native `SimCNC` and `CypCut` laser posts. In RotaryCAM v1.3, we expand the fiber laser pipeline with process-native Laser SmartCAM recipes, conical countersink geometry recognition and 5-axis waypoint planning, kerf-aware laser stitch-bend geometry, five new laser controller dialects (7 laser dialects, 26 total), and a dedicated 3D laser nozzle simulator.

![Three-panel engineering diagram showing velocity-coupled PWM modulation and corner cooling on acute corners, inward-cone countersink extraction with kerf-aware laser stitch-bends, and 7-dialect laser parity paired with a 3D conical copper nozzle simulator.](../assets/fiber-laser-cam-and-dialects-overview.png "How RotaryCAM v1.3 brings native laser physics, countersinks, 7 dialects, and 3D nozzle simulation to flat and rotary CAM (click to zoom)")

## 1. Laser SmartCAM: Velocity-Coupled PWM, Corner Cooling, and Reflective-Alloy Guards

Plasma CAM assumes a relatively fixed arc current and wide kerf. Fiber and CO2 lasers demand tight coupling between motion speed, beam power, gas chemistry, and material reflectivity. In v1.3, switching to any laser machine profile activates dedicated Laser SmartCAM recipe synthesis and compile-time pierce and parameter resolution, keeping all 19 existing plasma dialects completely untouched.

Four shop-floor controls do the heavy lifting:

1. **Velocity-coupled PWM modulation:** When a gantry decelerates into tight radii or sharp corners, holding 100% power dumps excess energy per millimeter into the kerf. RotaryCAM generates velocity-coupled power, duty cycle, and frequency schedules so beam energy tracks actual head speed.
2. **Corner cooling points:** On acute corners sharper than `60 deg` (adjustable via the corner-cooling angle threshold), the compiler inserts a cooling dwell or power drop at the vertex. Heat dissipates before the head accelerates out of the turn, stopping corner blowout on 4 mm to 12 mm plate.

```text
Constant power (blowout):               Velocity-coupled PWM + cooling point:
  100% power into 40 deg tip              Power scales down with feedrate,
  --> heat pools at vertex                brief cooling pause at vertex
        /\                                      /\
       /##\   <-- melted slag blob             /  \   <-- crisp sharp tip
      /    \                                  /    \
```

3. **PVC film-vaporization pre-pass:** Toggle film vaporization to run a low-power (`S <= 15%`) pre-pass along the cut contour before piercing. Brushed stainless stays wrapped and scratch-free during nesting, handling, and offloading, with zero manual peeling.
4. **Laser-native hole gating, micro-joints, and same-head etching:** Fiber lasers cut clean small holes down to `D >= 0.35t` (versus `1.5t` on plasma). Instead of chunky plasma tabs that need a grinder, RotaryCAM places snap-out micro-joints from `0.2 mm` to `0.5 mm` (default `0.3 mm`), and emits same-head laser etching for part marking with zero `M0` tool-swap pauses.

For reflective alloys (copper, brass, and aluminum), SmartCAM automatically enforces multi-stage pulse or ramp pierces instead of CW blasts, and pairs nitrogen (`N2`) or oxygen (`O2`) gas rules with the right nozzle type for clean edges.

## 2. Conical Countersinks, Laser Stitch-Bends, and Tiny-Slug Vaporization

Countersunk fasteners usually force sheet and tube parts onto a secondary drill press. In v1.3, RotaryCAM's laser geometry engine recognizes inward conical faces with semi-angles between `15 deg` and `65 deg` adjacent to cylindrical bolt holes. That range captures standard `82 deg`, `90 deg`, `100 deg`, and `120 deg` countersunk bores and records the major diameter, minor diameter, included angle, depth, axis, and opening side.

The countersink engine classifies each bore by machine kinematics and includes a 5-axis conical waypoint planner, building the foundation for automated STEP ingestion and full G-code countersink pass emission:

| Machine Capability | Countersink Strategy | Shop-Floor Goal |
| :--- | :--- | :--- |
| **5-Axis / Bevel Laser Head** | Angled conical bevel waypoint planning | Flush fastener seating straight off the table |
| **Rotary Tube Laser** | Stepped rotary bore classification | Repeatable tube countersinks without secondary fixturing |
| **2D Flat Laser Table** | Structured advisory fallback | Cuts the minor bolt bore cleanly and flags the CSK callout instead of silently ignoring it |

> **Stop losing stainless sheets to film residue, blown corners, or tipped slugs.** Run RotaryCAM offline on your own STEP and DXF parts to inspect velocity-coupled PWM modulation, corner cooling, and laser presets before you cut. [Download the Free Trial](../../download/thanks.html)

For press-brake-free hand forming, plasma stitch-bends need wide webs to survive a 1.5 mm kerf. Because fiber lasers cut a 0.15 mm to 0.25 mm kerf, v1.3 introduces a dedicated laser stitch-bend and narrow-kerf relief generator. Instead of reusing plasma bridge floors, it sizes laser bend bridges from a configurable bridge-to-slot ratio (default `0.25`) while enforcing a gross bridge-width floor of at least `2.0 * kerf` and `0.4 mm` (plus the material's minimum net web), paired with narrow-kerf bend relief notches for cleaner hand forming.

On dense perforated flat-sheet nests, tiny slugs can tip up and slam into a capacitive nozzle traveling 0.8 mm above the plate. RotaryCAM's flat-sheet cutout drop-partitioner adds an opt-in spiral vaporization mode for compact cutouts (up to `15 mm` across where the narrow dimension cannot fit two pierces plus a minimum chord), while the laser geometry engine classifies tiny holes below a configurable diameter threshold (default `3.0 mm`) for vaporization so tip-up hazards turn into dust instead of colliding with the head.

## 3. Five New Laser Dialects (26 Total) and Automatic Pre-Export Safety Checks

Shop floors rarely standardize on one controller. RotaryCAM v1.3 expands native laser support from 2 dialects (`SimCNC Laser`, `CypCut / FSCUT`) to 7 laser dialects, bringing total controller parity to 26 built-in posts (19 plasma and 7 laser). Every dialect ships with a Lua 5.4 post-processor, built-in machine presets, and capability-driven UI badges, and all 7 laser dialects (along with all 26 built-in posts) are included on both Maker and Pro Shop with no controller paywalls:

| Laser Dialect | Built-In Lua Post | Primary Target |
| :--- | :--- | :--- |
| **SimCNC Laser** | `simcnc_laser.lua` | CSLab SimCNC rotary and flat laser cells |
| **CypCut / FSCUT** | `cypcut_fscut.lua` | Raycus / Bochu FSCUT flat and tube lasers |
| **Beckhoff TwinCAT Fiber** | `beckhoff_twincat.lua` | EtherCAT industrial fiber laser gantries |
| **FANUC 31i-LB Fiber** | `fanuc_31i_lb.lua` | High-speed production fiber and CO2 cells |
| **Siemens SINUMERIK 840D/ONE** | `sinumerik_840d_one.lua` | Multi-axis industrial and 5-axis laser systems |
| **grblHAL Laser** | `grblhal_laser.lua` | Open-hardware CNC and diode/fiber retrofits |
| **LinuxCNC Laser** | `linuxcnc_laser.lua` | Custom Mesa/HAL rotary and flat laser tables |

Every new dialect is validated end-to-end by RotaryCAM's G-code linter and modal dialect checker before export, while Laser SmartCAM recipe evaluation stays under `5 ms` for a 100-feature sheet.

To catch dangerous setups before a program ever reaches the machine, RotaryCAM automatically runs four pre-export laser safety checks on every laser compile and surfaces any findings in the About diagnostics badge and downloadable diagnostics bundle:

1. **Reflective-alloy CW pierce guard:** Flags any unguarded continuous-wave pierce on copper, brass, or aluminum lacking a pulse or ramp stage.
2. **Assist-gas verification:** Verifies assist gas is active before any cutting or piercing beam-ON across all 7 dialects, while exempting low-power (`<= 15%`) laser etching and PVC film-vaporization pre-passes.
3. **Power and PWM range check:** Catches `S` power or duty words outside the active controller's valid range or `<= 0` during a cut move.
4. **Stitch-bend bridge floor check:** Rejects stitch-bend gross bridges thinner than `max(2.0 * kerf, 0.4 mm)`.

## 4. A Dedicated 3D Laser Simulator, `⋮` Defaults, and Scripted Automation

Previewing a fiber laser program with a plasma torch mesh hides the exact details an operator needs to verify. In v1.3, the 3D simulator renders a dedicated conical copper laser nozzle with a white ceramic insulating collar and drives beam intensity directly from parsed `S`-power values during cutting moves. Through-cuts render as a bright cyan beam, low-power PVC film pre-passes render as a dimmed cyan beam (`<= 15%` power), and laser scribe or etch passes render in violet so you can verify pass order and power states at a glance.

Every new laser setting (PVC film vaporization, corner cooling toggle and angle threshold, PWM modulation, countersink mode, micro-joint width, and tiny-slug vaporization diameter) exposes the right-hand `⋮` User Preferences menu for per-shop defaults and captures deterministic Parametric Timeline Undo/Redo snapshots. For shops running headless batch CAM or AI-assisted scripted workflows, all seven laser settings are also exposed through RotaryCAM's automation interface (`rotarycam-mcp`) for session updates and preference resets.

## Test Fiber Laser CAM on Your Own Parts

Whether you run a production `FANUC 31i-LB` or `SINUMERIK 840D/ONE` cell or a shop-built `grblHAL` or `LinuxCNC` laser table, you can load your own STEP assemblies and DXF nests offline, inspect the 3D conical nozzle simulation, and verify the exact compiled G-code before cutting steel. [Download the Free Trial](../../download/thanks.html)
