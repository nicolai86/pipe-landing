---
title: "Blown Tip at Cut #27? Clean Mid-Cut Recovery Without Hand-Editing G-Code"
date: 2027-02-23
slug: flat-2d-mid-cut-recovery
description: "How RotaryCAM v1.2 turns any contour on a 2D flat nest into a standalone recovery .nc program with full preamble, active THC void tracking, and zero timeline mutation."
tags: [v1.2, nesting, thc, plasma-physics, fiber-laser, post-processors]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Recover Any Mid-Sheet Stop Without Ruining Good Plate"
cta_text: "Try RotaryCAM offline on your own DXF and STEP files. Preview every cut contour, simulate THC void locks, and inspect clean G-code."
image: /blog/assets/flat-2d-mid-cut-recovery-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every plasma and fiber-laser operator knows this sinking feeling. You load a fresh 4x8 ft sheet of 1/4" (6 mm) A36 mild steel, dial in your `G68` plate skew, and hit Cycle Start on a 40-part bracket nest. Twenty-six parts drop clean. On Cut #27, a small interior slug tips up on a slat, clips the shield, blows the nozzle, and kills the arc.

You hit Feed Hold, swap the consumables, and stare at a half-cut $180 plate.

From there, the traditional options are all bad:

- **Scrap the sheet** and eat the material cost plus 15 minutes of table time.
- **Re-nest the remaining 13 parts** on a brand-new sheet and leave an awkward skeleton sitting in the rack for six months.
- **Hand-edit the `.nc` file in Notepad** at the controller: scroll down 1,800 lines, highlight everything from Cut #1 through Cut #26, hit Delete, and pray you did not accidentally strip out `G21`, `G90`, `G54`, `G68`, or a required safe-Z retract.

One missed modal command in Notepad is all it takes to rapid a torch straight through a finished part or plunge a laser head into a tipped-up scrap skeleton. Controller "Run From Here" routines help on simple straight-line jobs, but many shop controllers struggle to reconstruct `G68` plate rotation, assist-gas tables, or torch height control (THC) state mid-program.

In RotaryCAM v1.2, you never touch Notepad to recover a sheet.

![Three-panel technical overview of Blown Tip at Cut #27? Clean Mid-Cut Recovery Without Hand-Editing G-Code](../assets/flat-2d-mid-cut-recovery-overview.png "Blown Tip at Cut #27? Clean Mid-Cut Recovery Without Hand-Editing G-Code (click to zoom)")

## Click the Contour, Grab a Safe Recovery File

In v1.2, mid-cut recovery starts right inside the **Cut Simulator**, where you already verify toolpaths before walking to the table.

Click the contour where the cut stopped directly on the simulator canvas (or type `27` into the `Start From Cut #` field). RotaryCAM immediately updates the preview:

- Cuts `1..26` dim into translucent slate lines on the canvas (and show dashed borders in the cut list) so you can visually verify every contour you already severed.
- Cut `#27` highlights in bright amber, paired with a live summary (`Skipping Cuts #1..26, resuming at Cut #27: Bracket_09 (Cutout) (14 of 40 cuts remaining).`).
- Clicking **Download Recovery G-Code (.nc)** exports a standalone file named `<stem>_sheet1_recovery_cut27.nc`.

That filename is deliberate. When you walk a USB stick back to the table, nobody can confuse `brackets_sheet1_recovery_cut27.nc` with the full-sheet program `brackets_sheet1.nc`.

| Recovery Method | Preamble & `G68` Skew | THC Void Protection Over Cuts `1..(N-1)` | Cut `#N` Entry | Scribe / Consumable State | USB File Safety |
|---|---|---|---|---|---|
| Hand-editing in Notepad | Easy to delete by mistake | Lost if controller resets state | Often misses touch-off or safe Z | Easily skipped | Easy to overwrite full file |
| Controller "Run From Here" | Controller-dependent | Usually unaware of prior kerfs | Can attempt mid-contour arc-on | Often skips tool swaps | Same file on stick |
| **RotaryCAM v1.2 Recovery `.nc`** | **Full dialect preamble & machine setup** | **100% active across previously cut kerfs** | **Fresh rapid, touch-off/standoff, pierce, full lead-in** | **Forced modal reset & re-init** | **Dedicated `_recovery_cut<N>` file** |

## Why Naive Line-Slicing Breaks CNC State Machines

If you write post-processors or CAM software, your first instinct might be simple: record the line number where Cut `#N` starts, keep the preamble, and drop the lines in between.

In practice, G-code is stateful, and thermal cutting does not forgive missing state. Naive line-slicing breaks four invariants immediately:

1. **Modal drift and lost setup:** Units (`G20`/`G21`), absolute positioning (`G90`), plane selection (`G17`), work offsets (`G54`), active `G68` plate skew, plasma amperage/voltage init, or fiber-laser power and assist-gas tables must be emitted cleanly before the first motion block.
2. **Blind THC over already-cut holes:** Even though the recovery file skips Cuts `1..26`, those holes are physically cut into the plate on your table. If Cut `#27` traverses across a kerf or cutout left by Cut `#14`, the arc voltage spikes over open air. Without THC void-crossing lock, the torch dives straight into the slats.
3. **Stale tool and operation state:** If Cut `#26` was a pneumatic scribe or center-mark pass and Cut `#27` switches back to plasma cutting, dropping lines can leave the controller on the wrong tool, wrong offset, or stale modal feedrate.
4. **Session corruption:** A mid-cut recovery is a transient shop-floor event, not a design change. Mutating your CAM session to hide Cuts `1..26` pollutes your Undo/Redo timeline and invalidates cached full-sheet G-code.

> **Save the sheet, not just the G-code.** A blown nozzle on 1/4" or 3/8" plate should cost you two minutes for consumables, not a full sheet of steel or a crashed torch head. Test RotaryCAM's 2D nesting, simulation, and THC void-lock verification offline on your own shop parts today.
>
> [Download the Free Trial](../../download/thanks.html)

## Inside the v1.2 Recovery Compiler

Instead of hacking text after post-processing, RotaryCAM v1.2 performs deterministic contour slicing inside its post-compiler after full CAM planning (lead-ins, kerf compensation, and THC windows) is complete.

```text
  Planned Machining Program (Full lead-ins, kerf, and THC windows)
         |
         v
  Deterministic Cut Index (1-based manifest across all non-empty features)
         |
         +--> Cuts 1..(N-1): suppress G-code & empty piece headers
         |                   [STILL register skipped cutting kerfs in spatial void index]
         |
         +--> At Cut #N:     full modal & recovery state reset
         |                   (clear cached axes, feed mode, tool/consumable & probe counters)
         |
         v
  Standalone Recovery .nc:
    1. Full dialect preamble (G20/G21, G90, G17, G54, G68, gas/power)
    2. Recovery banner comment -> safe-Z retract (when dialect owns Z) -> optional M0 datum hold
    3. Fresh XY rapid -> dialect touch-off/standoff -> pierce -> full lead-in -> Cut #N..M
    4. Full dialect footer (torch/beam off, THC off, safe Z if applicable, G69 cancel, M30/M2)
```

Four design choices make this rock-solid across both plasma and fiber-laser tables:

### 1. Deterministic 1-Based Cut Indexing
The compiler walks every nested piece and feature in exact execution order, assigning sequential 1-based cut numbers to every non-empty operation (plasma cuts, laser cuts, fly-cut rows, scribes, and center spots). A shared cut manifest keeps the Cut Simulator and post-processor locked in sync on cut numbers, part labels, feature types, starting XY (and rotary A) coordinates, and G-code lines.

Out-of-range cut numbers (below 1 or above the sheet's total cut count) never silently fall back to Cut `#1`; they fail explicitly with a clear range error. The same recovery compiler also handles rotary tube profiles (round, rectangular, angle iron, channel, and I-beam with automatic A-axis angle wrapping), giving shops one consistent recovery workflow across flat plate and tube jobs.

### 2. Active Kerf Void Tracking for Skipped Cuts
Cuts `1..(N-1)` emit zero G-code lines and suppress fully skipped piece headers (along with redundant piece-change pauses), yet the compiler still registers every skipped cutting contour's kerf geometry in its spatial void index. Skipped scribes, plasma marks, and center spots are excluded since they do not pierce through the plate. Whenever Cut `#27` or a later cut crosses an already-severed hole or slot, THC lock/unlock guards still fire on cue.

### 3. Guaranteed Modal Reset at Cut `#N`
Before emitting Cut `#N`, the compiler performs a full modal and recovery state reset: clearing cached axis coordinates, modal feed state, active tool/consumable tracking, and probe-interval counters, while forcing explicit XY (and rotary A) coordinates on the next move plus a fresh touch-off probe where required.

Cut `#N` never inherits stale coordinates, feedrates, or tool state. It starts fresh with an XY rapid, dialect-appropriate height setup (IHS touch-off probe via `G31`/`G38.2`/macro and pierce dwell on plasma, or capacitive height-follower frog-leap standoff and controller pierce handling on fiber laser), and a full lead-in before entering the contour.

Right after the preamble, the file prints an unmistakable banner in the machine's native comment syntax:

```gcode
(MID-CUT RECOVERY: STARTING AT CUT #27 OF 40 (SKIPPED CUTS 1..26))
```

On plasma and rotary dialects that control Z explicitly, the recovery header emits the safe-Z retract rapid right after the banner (flat fiber-laser and external-Z controllers such as CypCut FSCUT and LinuxCNC QtPlasmaC let the height follower manage Z standoff instead). Operators can toggle two defaults in the recovery panel's 3-dot menu: `N1000`/`N1100` restart block numbers, and an `M0 (VERIFY SHEET DATUM BEFORE RECOVERY CUT #27)` hold placed after the safe-Z retract and before Cut `#N`'s XY positioning rapid.

### 4. Zero Timeline Mutation and Cache Isolation
The starting cut number is strictly a request-scoped export parameter isolated in the G-code cache key, so recovery exports never collide with cached full-sheet programs and never add Undo/Redo noise to your Parametric Timeline.

## Verified Across Plasma and Fiber Laser Dialects

Recovery exports are guarded by automated pre-export safety checks and verified across our multi-dialect test suite and G-code linter:

- **Pre-export range and header checks:** Every compile rejects out-of-range cut numbers and runs runtime header safety checks verifying that units (`G20`/`G21`), absolute mode (`G90`), and safe-Z retract (where the dialect owns Z) precede the first torch or beam fire, alongside optional RS-274 syntax preflight checks.
- **Zero skipped-cut fires:** Cross-dialect tests confirm skipped cuts `1..(N-1)` emit zero torch-on or beam-fire commands across every syntax (`M3`/`M03` on plasma and CypCut contours, `M62 P0` on SimCNC Laser, and `M106` on CypCut fly-cuts).
- **Clean Cut `#N` entry & zero-error linting:** Tests verify Cut `#N` enters via a complete touch-off or capacitive standoff, pierce, and full lead-in, and passes zero-error linting across SimCNC, Mach3, LinuxCNC QtPlasmaC, SimCNC Laser, and CypCut FSCUT.

For a 6-contour plasma test sheet recovered at Cut `#4`, the pierce count drops cleanly from 6 to 3, the preamble and safe-Z retract remain intact, and THC void locking over Cuts `1..3` still fires as expected.

## Test RotaryCAM on Your Own Parts

Flat 2D mid-cut recovery is part of the v1.2 wave, alongside multi-plate drag-and-drop nesting, laser fly-cutting, and cut-chart migration importers. You do not have to wait for v1.2 to see how RotaryCAM handles your real shop geometry.

Download the free offline trial, drop in your own STEP or DXF files, run a flat nest or rotary tube job, and inspect the generated G-code line by line before it ever touches your table.

[Download the Free Trial](../../download/thanks.html)
