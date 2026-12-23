---
title: "Rotary Mid-Cut Recovery and Consumable-Life Pauses"
date: 2027-03-07
slug: mid-cut-recovery-and-consumable-pauses
description: "How RotaryCAM v1.3 brings modulo A-axis mid-cut recovery to 4-axis tube cutting and adds controller-agnostic M00 consumable-check pauses across every dialect."
tags: [v1.3, rotary, post-processors, thc, plasma-physics]
author: "Raphael Randschau"
image: /blog/assets/mid-cut-recovery-and-consumable-pauses-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Recover Any Tube Cut Without Re-Winding Your Chuck"
cta_text: "Test RotaryCAM offline on your own STEP or DXF files. Safe rotary recovery and automatic consumable pauses arrive in v1.3."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Picture a Tuesday afternoon on a rotary plasma table. You are fourteen cuts into a 20-foot stick of 4" x 4" x 1/4" HSS. Halfway through a saddle cope, the electrode blows or the water-table float trips. The torch kills the arc. You swap consumables, clear the fault, and stare at the pendant.

On flat sheet, restarting from Cut #14 is straightforward. On a 4-axis rotary tube running `G93` inverse-time feedrates, a sloppy restart is how you bend a torch breakaway or scrap a $180 stick of steel. Hand-editing a 4-axis program invites two classic failures: leaving `G93` active during a safe-Z rapid move (which faults SimCNC, Mach4, and LinuxCNC immediately), or commanding a raw accumulated `A1125.000` coordinate that winds the chuck backwards three full turns into your steady rest.

And there is a quieter failure mode right beside it. On long production runs, operators rarely know whether a 65A nozzle is on pierce #110 or pierce #190 until bevel angles start drifting, dross welds itself to the bottom edge, and the last four parts of the shift head for the scrap bin.

In RotaryCAM v1.3, we are solving both problems together: full 4-axis rotary **Mid-Cut Recovery ("Resume From Contour")** across every tube and structural profile, paired with **controller-agnostic Consumable-Life Pauses** that track pierces and arc-on time offline across every post-processor dialect.

![Three-panel engineering diagram showing modulo A-axis rotary recovery re-indexing, G94-safe retract and fresh IHS touch-off sequence, and controller-agnostic consumable-life M00 pause tracking across contours, parts, and sticks](../assets/mid-cut-recovery-and-consumable-pauses-overview.png "Rotary mid-cut recovery, G94-safe resume sequencing, and boundary-locked consumable pauses in RotaryCAM v1.3 (click to zoom)")

## 1. Why Rotary Mid-Cut Recovery Breaks Naive G-Code Restarts

RotaryCAM v1.2 shipped mid-cut recovery for flat 2D sheet programs. Extending that same one-click workflow to `Round` pipe, `Rectangular` HSS, `AngleIron`, `Channel`, and `IBeam` profiles required solving three 4-axis constraints that flat tables never see:

1. **Multi-turn A-axis windup:** Rotary post-processors accumulate continuous `A` angles across contours so the chuck never pauses to unwind between holes. By Cut #14, the raw `A` coordinate might sit at `1125.0°`. If you strip Cuts 1 through 13 and jump straight to `A1125.0`, the chuck either spins three full revolutions from home or hits a soft limit.
2. **The G93 inverse-time modal trap:** In `G93` mode, every feed word (`F`) is `1 / minutes` rather than linear velocity. Controllers like SimCNC, Mach4, and LinuxCNC reject rapid positioning or `M0` resumes if `G93` is still latched in the modal state.
3. **THC void-locking across skipped cuts:** Suppose Cut #7 was a large cutout or sever cut that is already physically missing from the tube. If the recovery compiler simply deletes Cuts 1 through 13 from memory, the spatial void index forgets Cut #7 exists. When Cut #14 crosses near that open kerf, the Torch Height Controller (THC) fails to lock, dives into the void, and crashes the shield into the tube wall.

## 2. Modulo A-Axis Re-Indexing and the G94-Safe Resume Sequence

In v1.3, you pick Cut #14 from the Simulator's recovery panel (`#sim-recovery-panel`) cut list or stepper input (canvas click-to-pick and the contour highlight overlay are currently flat 2D sheet only). The panel displays Cut #14's raw unwrapped rotary angle badge (`A=1125.0°`) and exports a clean recovery file (`<stem>_recovery_cut14.<ext>` in single-part mode, or `<stem>_sheet<K>_recovery_cut14.<ext>` in Pack Mode, using your dialect's file extension).

Under the hood, the compiler handles the geometry and modal state in four deterministic steps:

- **Exact modulo A-shift:** The compiler reads the raw start angle of Cut #14 (`raw_start_a = 1125.0°`) and wraps it into a single turn (`[0, 360)` or `(-180, 180]`, matching your machine's rotary convention) to get `wrapped_start_a = 45.0°`. It then computes a constant offset: `a_recovery_shift_deg = 45.0 - 1125.0 = -1080.0°`. Applying that shift uniformly across Cuts `14..=total` keeps the resumed start inside one turn while preserving exact angular continuity for every cut that follows. The same modulo shift applies to `G94` rotary machines; on `use_y_wrap` machines (where linear `Y` substitutes for `A`), the compiler skips single-turn modulo wrapping (`a_recovery_shift_deg = 0.0`) and positions directly with unwrapped linear `G00 Y<phys.y>`.
- **Void-index replay for skipped cuts:** Cuts 1 through 13 are never emitted to G-code, but their geometry and tab-gap flares are still registered in the spatial void index. THC anti-dive locking remains 100% accurate on the resumed half of the stick.
- **Modal reset and G94-safe retract:** Before emitting any recovery motion, the compiler clears `G93` modal state, clears cached `A` coordinates, and forces an explicit `A` word on the next move.
- **Safe preamble and fresh pierce:** The recovery header retracts `Z` first, indexes the chuck at safe height, optionally pauses so the operator can verify chuck alignment, and enters Cut #14 with a fresh Initial Height Sense (IHS) touch-off and full lead-in:

```gcode
(MID-CUT RECOVERY: STARTING AT CUT #14)
G94
G00 Z65.000
G00 A45.000
M0 (VERIFY CHUCK A=45.000 & DATUM BEFORE CUT #14)
G00 X1420.500 Y0.000 A45.000
(FRESH IHS TOUCH-OFF + PIERCE + FULL LEAD-IN)
G93
G01 X1428.200 A51.400 F24.80
```

Zero air-cutting. Zero 3-turn chuck unwind. Zero `G93` controller faults.

> **Stop scrapping 20-foot sticks over a $4 nozzle.** RotaryCAM runs 100% offline on your own STEP and DXF files with full 3D simulation before you strike an arc. [Download the Free Trial](../../download/thanks.html)

## 3. Controller-Agnostic Consumable-Life Pauses

Proprietary THC consoles with smart cartridges can count pierces in hardware, but most fabrication shops run mixed fleets (SimCNC, Mach4, LinuxCNC, grblHAL, UCCNC, Masso, and standard hand-swapped torches) where the controller has no idea how hard the nozzle has been working.

RotaryCAM v1.3 brings deterministic offline consumable-life tracking directly into the post-processor compiler, so it works across all 26 supported dialects (19 plasma and 7 laser) with zero proprietary hardware required.

As the compiler emits your program, it maintains two running counters:

- **Pierce count:** Adds `+1` for every thermal plasma or laser cut, mark, or plasma-marked center-spot feature (`CenterSpot` features count `+1` only in `PlasmaMark` mode and `0` for mechanical center-spot marks), while multi-hole laser fly-cutting adds `+N` (one per beam-on transition) per feature. Mechanical scribes (like an EasyScribe plate marker) add `0`, so part-numbering passes never inflate your nozzle wear count.
- **Arc-on time:** Accumulates exact torch-on duration from every toolpath segment plus pierce dwell time.

You set your shop thresholds (default: `150` pierces or `45.0` minutes of arc-on time), choose an optional XY service park position near the front of the table, and pick a pause boundary:

| Boundary Mode | When M00 Fires | Best Shop-Floor Use Case |
|---|---|---|
| `BetweenContours` | Before the next cut contour once a limit is crossed | Heavy 3/4" to 1" plate where a single multi-hole part burns through a nozzle |
| `BetweenParts` (default) | After the current part finishes severing | Production nests and mixed-part sheets where you want clean part completion |
| `BetweenSticks` | Between packed bars in Pack Mode | High-volume rotary runs where counters carry across sticks automatically |

Notice what is missing from that table: **mid-contour pauses**. RotaryCAM never stops the torch halfway through a hole, cope, or perimeter cut. It waits strictly for the next clean boundary, then executes a dialect-safe service sequence:

1. Restore `G94` first if `G93` inverse-time mode was active (retracting Z while `G93` is active would fault controllers). On Fiber Laser dialects, the compiler also resets wobble/beam shape, turns the beam OFF, retracts the capacitive follower, and shuts off assist gas before retracting.
2. Retract to `safe_z` (`G0`/`G00 Z<safe_z>`).
3. Optional rapid to your service park coordinates (`G00 X<park_x> Y<park_y>`) on absolute-XY dialects (omitted on incremental-XY dialects) so you can inspect the nozzle without climbing across the water table.
4. Emit a dialect-formatted operator prompt with one-decimal arc-on seconds, such as `M0 (CONSUMABLE CHECK #1: 152 pierces / 2640.0s arc-on)` on parenthesized dialects or `M0 ; CONSUMABLE CHECK #1: 152 pierces / 2640.0s arc-on` on semicolon dialects like SimCNC (bare-EIA dialects emit `M0` with comments stripped).
5. Invalidate modal cut state, force a fresh IHS touch-off on the very next pierce, and reset the interval counters.

In multi-stick Pack Mode with the pause boundary set to `BetweenSticks`, remaining pierce and arc-time totals carry forward automatically from Stick 1 into Stick 2. If Stick 1 ends at 112 pierces and 31 minutes of arc-on time, Stick 2 starts at 112 and 31 instead of silently resetting to zero. Under the default `BetweenParts` (or `BetweenContours`) boundary, sticks compile in parallel and each stick starts with fresh counters (`0` pierces and `0.0s` arc-on time).

## 4. Built-In Guardrails: Runtime IR Invariants and Shop Defaults

A recovery or pause feature is only trustworthy if it is mathematically impossible for a dialect quirk to emit an unsafe move. RotaryCAM v1.3 adds two automatic, WASM-safe runtime IR invariants at under `0.5 ms` overhead:

- **`S3_ROTARY_RECOVERY_UNRETRACTED_A_INDEX`:** Runs automatically whenever a recovery start cut is active, verifying that the rotary recovery preamble switches to `G94` and retracts to `safe_z` before commanding any `A`-axis re-index and before restoring `G93`.
- **`S3_CONSUMABLE_PAUSE_MID_CONTOUR`:** Runs on compiled programs to verify that no consumable `M0` pause fires while the torch is ON or while `G93` is active, and that at least one safe positioning, probing, or torch-restart command (`G0`, `G28`, `G31`, `G38`, `G92`, `M3`, `M11`, `M62`, or `M150`) appears before the next cutting move (`G1`/`G2`/`G3`).

On the shop floor, every consumable-life setting includes RotaryCAM's `⋮` menu so you can save your preferred pierce limits, arc-time thresholds, and service park coordinates as permanent shop defaults. Every change records cleanly in the Parametric Timeline for one-click Undo/Redo, and `rotarycam-mcp` exposes the recovery generation parameters (`start_from_cut_index`, `recovery_emit_restart_headers`, `recovery_emit_verify_prompt_hold`, and `rotary_recovery_wrap_a`) on `generate_gcode` plus consumable-life settings on `update_session_settings` for automated job-shop workflows.

## Try RotaryCAM Offline on Your Own Parts

You do not have to wait for a blown nozzle in the middle of a rush job to test your recovery workflow. Load your own STEP tubes or DXF nests into RotaryCAM, inspect the 3D simulator, and verify the exact G-code output offline before it ever touches your table.

[Download the Free Trial](../../download/thanks.html)
