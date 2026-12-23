---
title: "Fiber Laser Production Polish: Film Vaporization, Stitch-Bend Joinery, and Breakthrough Sensors"
date: 2027-07-15
slug: shop-floor-laser-production-polish
description: "How RotaryCAM v1.7 guards protective-film vaporization on autofocus heads, models alloy-aware stitch-bend and bevel-scaled shark-fin tube joinery, and protects optical pierce breakthrough sensors."
tags: [v1.7, fiber-laser, nesting, rotary, post-processors]
author: "Raphael Randschau"
image: /blog/assets/shop-floor-laser-production-polish-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Cut cleaner sheets, bend without a brake, pierce faster"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts: safe film vaporization, alloy-aware stitch-bend slots, and guarded breakthrough sensing."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Every fiber laser shop loses hours each week to three daily snags. Protective film on brushed 1.5 mm 304 stainless or 2.0 mm 5052 aluminum bubbles under the nozzle, fouls protective windows, or crashes autofocus heads when a post emits a raw `Z` move to defocus the beam. Low-volume brackets wait behind a booked-out press brake, or get hand-ground at the bench because a flat tab binds in an angled tube wall. Thick-plate nests burn extra seconds on fixed pierce dwells because nobody trusts an unguarded optical pierce sensor on galvanized steel or aluminum.

Most CAM tools patch around these problems with fragile macros. RotaryCAM v1.7 addresses all three from laser optics, sheet-forming mechanics, and native controller contracts.

![Three-panel engineering diagram showing low-pressure autofocus film vaporization with sense-before-lock height control, alloy-aware stitch-bend and bevel-scaled tube joinery geometry, and guarded PierceLine breakthrough-sensor timing with a Stage-1 blind-time floor.](../assets/shop-floor-laser-production-polish-overview.png "Shop-floor fiber laser production polish: film vaporization, stitch-bend joinery, and guarded breakthrough sensors (click to zoom)")

## 1. Protective-Film Vaporization Without Autofocus Crashes or Fouled Windows

Pre-vaporizing protective film requires two physical changes compared to a through-cut: a wider defocused spot (typically `+4.0` to `+10.0 mm`, default `6.0 mm`) to gently ablate the polyethylene without melting the metal underneath, and low-pressure assist gas (`1.0` to `2.5 bar`, default `1.5 bar`) so the vaporized film clears the cut line cleanly.

Two classic CAM bugs ruin this pass on real tables:

1. **Emitting raw `Z` axis words to defocus the beam.** On a CypCut / FSCUT BCS100 capacitive height controller or a motorized autofocus cutting head, injecting a raw `Z+6.0` word fights the height follower and can drive the nozzle into warped sheet on the next transition.
2. **Leaving 16 bar nitrogen active.** Blasting 16 bar through-cut gas across softened polyethylene blows molten plastic strands back across the kerf and straight up onto the lower protective window.

In v1.7, RotaryCAM's film-vaporization pre-pass planner and safety checks enforce autofocus-safe defocus commands with **zero raw `Z` words** on autofocus and BCS100 heads, and block any vaporization pass configured above `3.0 bar`. Between vaporization and through-cut passes, the post hook sequences a capacitive plate-find ("sense") before height hold ("lock") to re-establish standoff.

The vaporization planner partitions passes on a per-part basis and inserts explicit regulator settling dwells for gas blowdown (`16 bar` down to `1.5 bar`) and ramp-up (`1.5 bar` back to `16 bar`), so the regulator actually reaches target pressure before the beam fires.

## 2. A Fail-Closed PVC / HCl Safety Interlock

Not all protective film is laser-safe polyethylene (PE). Chlorinated PVC film looks identical on the pallet, but vaporizing it releases corrosive hydrogen chloride (HCl) gas that etches optics, pits linear rails, and creates a respiratory hazard.

RotaryCAM v1.7 tracks film chemistry as **Unverified / Unknown**, **Polyethylene (PE)**, or **Chlorinated PVC**, and **defaults fail-closed to Unverified / Unknown**. Unless the operator confirms the sheet carries laser-safe polyethylene PE film, both unverified film and chlorinated PVC are blocked before export until an explicit HCl / acid-scrubbed extraction safety acknowledgement is recorded for the job.

## 3. Bevel-Scaled Shark-Fin Tube Joinery

Tab-and-slot joinery on rotary tube lasers saves huge amounts of fixture time, until two tubes meet at an angle. When a 3.0 mm wall square tube intersects another member at a 45-degree miter, the tab does not pass through 3.0 mm of steel. It traverses a diagonal wall thickness of:

```
t_diag = t / cos(beta)
       = 3.0 mm / cos(45 deg)
       = 4.24 mm
```

Cut a nominal 3.25 mm slot for that tab, and the welder spends ten minutes with a die grinder making it fit. RotaryCAM v1.7's shark-fin tube joinery planner starts from a configurable base slip clearance (default `0.25 mm`), adds the bevel-driven wall growth (`t / cos(|beta|) - t`), and accounts for half the laser kerf (`0.5 * kerf`). That automatically widens angled shark-fin slots for the true diagonal wall so mitered tube assemblies drop together cleanly at the weld table.

> **Stop losing sheet, nozzles, and bench time to CAM workarounds.** RotaryCAM runs completely offline on your shop PC and lets you verify film vaporization settings, bevel-scaled tube clearances, stitch-bend deductions, and pre-export safety checks before you strike an arc or fire a beam. [Download the Free Trial](../../download/thanks.html)

## 4. Press-Brake-Free Stitch-Bend and Living-Hinge Geometry

When you need four mounting brackets or an enclosure cover today, setting up a press brake takes longer than cutting the parts. Laser-cut stitch-bend slots let a fabricator fold 2.0 mm to 3.0 mm sheet by hand and tack-weld the seam. The catch in most CAM packages is dimensional drift: a stitched bend pivots around a different neutral axis than an air-bent flange, so using standard press-brake allowances leaves finished legs off by 1 mm to 2 mm.

In v1.7, RotaryCAM's stitch-bend planner computes stitch bend deduction from a centered stitch neutral axis (`K = 0.50`) and flags a fixed-blank bend-delta warning whenever an already-flat 2D DXF blank cannot resize, showing the exact leg-length difference before cutting.

To stop tabs from snapping during hand forming, the planner enforces an alloy-aware chord-closure law:

| Slot Regime | Allowed Alloys | Geometry & Sizing Rule |
|---|---|---|
| **Single-kerf pinch** | Ductile only (mild steel, 304/316 stainless, 5052-H32) | Single laser kerf closes on the inside of the bend without fracturing. Hard-blocked on brittle or work-hardened alloys (6061-T6, 7075-T6, AR400/Hardox). |
| **Relieved obround** | Thicker or brittle grades (6061-T6, 7075-T6, AR400) | Obround relief slots sized to exact inner-chord compression: `delta_c = theta * (R_in + k * t)`. |
| **Living hinge** | Curved or wide-radius hand bends | Staggered half-pitch slit rows sized by the larger of kinematic kerf closure (`ceil(theta * (R_in + t / 2) / w_kerf)`) and an elastic torsional strain limit (minimum 2 rows), so curvature closes smoothly without torsional tear. |

Shop defaults let you choose **Auto (alloy-aware)**, **Single-kerf pinch**, or **Relieved obround** for standard stitch-bend slots, while living-hinge patterns are planned on demand for curved bends. Every stitch slot also obeys a minimum web ligament guard of `l_web >= max(1.5 * t, 1.2 mm)` against nearby mounting holes and protected edges, preventing tear-out when the welder folds the tab.

## 5. `PierceLine` Breakthrough-Sensor Hooks That Do Not False-Trigger

On a 6 mm mild steel nest with 240 holes, shaving just 0.25 seconds off each pierce saves a full minute per sheet. Optical breakthrough sensors (`PierceLine`) let the controller watch the pierce puddle and start cutting the millisecond the beam punches through.

The problem is that unguarded sensors cause expensive crashes. Copper, brass, and bronze reflect so much laser energy back up the optical path that photodiodes saturate and fire false breakthrough signals while the plate is still solid. On aluminum and galvanized steel, the initial surface-oxide or zinc-coating flash produces a bright optical spike in the first few milliseconds that triggers the same premature move.

RotaryCAM v1.7 solves both failure modes in the post-processor:

```
Beam On -> [ Stage-1 Blind Time: max(0.080 s, 0.35 * t_pierce_nom) ] -> Arm Sensor -> Breakthrough OR Max Timeout (1.5x)
                    (ignores zinc/oxide flash)                                         (safe fallback if sensor misses)
```

- **Reflective-Alloy Hard Auto-Disable:** Optical breakthrough sensing is unconditionally disabled on **Copper, Brass, and Bronze**.
- **Mandatory Stage-1 Blind-Time Floor:** On Aluminum, Galvanized Steel, and every active sensor pierce, the post emits a fixed dwell of `t_blind = max(0.080 s, 0.35 * t_pierce_nom)` before arming the sensor input.
- **Native Controller Blocks:** On Sinumerik 840D / ONE, RotaryCAM emits `G04 F<t_blind>` followed by synchronized action `ID=2 WHEN $A_IN[<ch>] >= <thresh> DO ...` with a hard timeout (default `1.5x` nominal pierce time). On Beckhoff TwinCAT, it emits `G04 F<t_blind>` followed by `#WAIT INP[<ch>]=1 TIMEOUT=<t_max>`.

## 6. Built for Daily Shop Workflow

All of these safeguards run automatically as pre-export safety checks before G-code leaves your workstation, catching unsafe focus commands, excessive vaporization gas pressure, unacknowledged PVC or unverified film, brittle single-kerf bends, and unguarded breakthrough sensors before a sheet is loaded.

Every laser production setting exposes the `⋮` menu so you can save your shop's preferred defaults once and reuse them across jobs. Session edits record directly into Undo/Redo history, and shops running lights-out or scripted CAM pipelines can update global laser-polish defaults programmatically through a single consolidated automation tool.

## Try It on Your Own Parts

If you run a fiber laser table or rotary tube laser and want cleaner protective-film cuts, accurate press-brake-free stitch bends, and breakthrough-sensor hooks that respect real shop physics, try RotaryCAM offline on your own STEP and DXF files. [Download the Free Trial](../../download/thanks.html)
