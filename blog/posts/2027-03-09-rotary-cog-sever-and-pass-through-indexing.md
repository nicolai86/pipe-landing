---
title: "Cut 20-Foot Rails on a 6-Foot Rotary Axis Without Dropping Heavy Slugs"
date: 2027-03-09
slug: rotary-cog-sever-and-pass-through-indexing
description: "How RotaryCAM v1.3 calculates axial center-of-gravity to sequence heavy rotary severs, sync pneumatic steady-rest drops, and split 20-foot tubes across compact 4-to-8-foot rotary axes."
tags: [v1.3, rotary, plasma-physics, post-processors, nesting]
author: "Raphael Randschau"
image: /blog/assets/rotary-cog-sever-and-pass-through-indexing-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Test Rotary CoG Sequencing & Pass-Through"
cta_text: "Load your own HSS or pipe STEP files offline, inspect station splits and overhang moments, and verify clean G-code before cutting steel."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Most fabrication shops do not own a 24-foot tube laser with an automated bundle loader. You are far more likely running a 4-foot to 8-foot rotary axis bolted beside a plasma table while customers keep sending 16-foot to 20-foot stair handrails, structural stringers, and trailer rails.

That mismatch creates two expensive shop-floor failures. First, when you nest multiple heavy HSS parts on one stick, a poorly ordered sever cut detaches the tube upstream while downstream holes are still uncut, or drops a 15-pound slug mid-arc onto your slats and bends a roller rest. Second, trying to hand-split a 20-foot rail in CAD to fit a 6-foot bed is a recipe for scrapping steel: one miscalculated split puts the chuck jaws right over a lightening hole or leaves you guessing where the datum moved after sliding the tube forward.

RotaryCAM v1.3 solves both problems in the planner before a single line of G-code reaches the controller.

![Three-panel engineering diagram showing rotary cantilever CoG sever sequencing with auto break-off micro-tabs, synchronized M64/M65 steady-rest drop I/O timing, and multi-station guided pass-through indexing with scribed fiducials on a compact rotary axis.](../assets/rotary-cog-sever-and-pass-through-indexing-overview.png "Rotary CoG sever sequencing, steady-rest drop I/O, and guided pass-through stations (click to zoom)")

## 1. Cantilever Physics, Tail-to-Chuck Order, and Auto Break-Off Tabs

On a flat plate, gravity holds the skeleton on the slats. On a rotary axis, the chuck grips one end and everything past the last roller rest is a live cantilever beam.

In v1.3, the rotary planner computes the nominal prismatic cutoff mass (`m = rho * A_nominal * L_dropoff`, using the nominal rectangular HSS or round-pipe wall cross-section) and sets the axial center of gravity (`x_CoG`) to the cutoff span midpoint between the sever cut plane (`x_sever`) and the free tail end. From the active support point (`x_support`, either the sever cut plane `x_sever` itself or the nearest supporting steady-rest edge between `x_sever` and `x_CoG`), it evaluates the cantilever overhang moment using `g = 9.80665 m/s^2`:

```text
M = m * g * max(0, x_CoG - x_support)
```

Consider a common structural job: 100x100x6.3 mm (4x4x1/4") HSS tubing weighs roughly 18.4 kg/m (12.4 lb/ft). A 450 mm (18 in) drop-off weighs 8.3 kg (18.3 lb). If its midpoint center of gravity overhangs the sever plane (or nearest supporting steady-rest edge) by 225 mm (0.225 m), the cantilever moment hits `8.3 * 9.80665 * 0.225 = 18.3 Nm`. As the plasma arc finishes the final 20 mm of the top web, that bending load snaps the remaining ligament, drops the cutoff out of square, and drags the kerf into a gouge.

CoG Sever Guard is an opt-in mode (disabled by default, and persisted shop-wide through the `⋮` defaults menu when you turn it on). Once enabled, RotaryCAM applies two protections:

1. **Strict tail-to-chuck sever sequencing:** Across both single parts and multi-part rotary pack sticks, all downstream holes, slots, copes, and free-end severs finish before any upstream sever can detach the stick from the chuck.
2. **Automatic break-off micro-tabs on heavy unsupported cutoffs:** Whenever an unsupported drop-off crosses your shop's mass limit (`4.0 kg` default) or cantilever moment limit (`12.0 Nm` default) with no steady rest under `x_CoG`, the planner injects 1 or 2 break-off micro-tabs (`1` by default, `3.0 mm` default width).

The planner places break-off micro-tabs at uniform contour arc-length fractions (`50%` for one tab, or `33%` and `67%` for two) and applies a corner-vertex penalty (`25.0 mm`) so tabs favor flat wall sections over corner radii. The cutoff stays rigid through the end of the arc, and once the torch retracts, a single tap with a dead-blow hammer snaps the part free cleanly.

## 2. Synchronized Steady-Rest Drops (`M64`/`M65`) Without Pin Collisions

If your rotary table runs pneumatic or hydraulic support rests, you should not have to stand over the pendant hitting Cycle Start at every roller stand.

In v1.3, you select the Steady-Rest Drop I/O mode in the Plasma Cut panel and define your steady-rest support zones along `X` (start, end, drop output pin, raise output pin, and actuator dwell time) in your JSON settings or machine API. When a rotary sever cut crosses a support zone, the planner attaches pre-sever and post-sever I/O events directly to that sever operation:

```text
Torch approaches rest zone -> M64 P<drop_pin> + G04 P<dwell> (rest drops clear)
                           -> Execute rotary sever cut
                           -> M65 P<drop_pin>, then M64 P<raise_pin> + G04 P<dwell> (rest recovers)
```

Different CNC controllers handle auxiliary digital outputs differently, so the post-processor routes every steady-rest event through controller-specific dialect hooks:

| Controller Family | Steady-Rest Output Mode | Fallback / Disabled Behavior |
| :--- | :--- | :--- |
| **SimCNC, LinuxCNC (QtPlasmaC), CommandCNC, Mach4, grblHAL, UCCNC, Centroid Acorn, PlanetCNC, EdingCNC, Generic G94** | `M64 P<n>` / `M65 P<n>` + `G4`/`G04` dwell | Skips drop-zone I/O in Manual `M0` mode (manual roller pauses come from machine roller keep-out zones); blocks export on pin collision |
| **Controllers without `M64`/`M65` aux I/O (Mach3, FlashCut, Torchmate VMD, Masso G3, Langmuir FireControl, MyPlasmCNC, ShopSabre WinCNC, Hypertherm EIA, Starfire, fiber-laser dialects)** | Automatic graceful `M0` operator prompt | Emits `M0 (MANUAL STEADY REST: ...)` drop and raise instructions in G-code comments |

There is one hard safety rule here: an auxiliary steady-rest output must never share a pin with a reserved torch or THC digital output. During pre-compile CoG sever planning (and again in runtime IR invariant validation), RotaryCAM validates every configured drop and raise pin against the active dialect's reserved I/O map and blocks export if a collision exists. That reserved map covers configured THC digital output pins, motion-sync and Mach4 torch output pins, `P0` through `P3` on LinuxCNC QtPlasmaC and CommandCNC, `P0` (plus `P2` when virtual ports are enabled) on grblHAL, and the THC pin on Mach3.

> **Stop babysitting heavy drop-offs on your rotary axis.** You can already test RotaryCAM's rotary planning, 3D simulation, and clean multi-dialect G-code on your own HSS and pipe STEP files offline. [Download the Free Trial](../../download/thanks.html)

## 3. Guided Multi-Station Rotary Pass-Through Indexing

In v1.0, RotaryCAM introduced guided flat-sheet indexing so a 4x4 table could tile 4x8 sheets with scribed alignment marks. Extending that workflow to a 4-axis rotary tube is much harder than slicing a 2D rectangle:

- **You cannot re-clamp the chuck over a cutout:** If a station boundary lands on a miter, slot, or coped end, the jaws have nothing solid to grip.
- **Tubes can drift in both `X` and `A`:** Sliding a 20-foot rail forward by 1,450 mm manually can introduce a millimeter of axial error or a degree of twist if you rely on a tape measure and a soapstone mark.

RotaryCAM v1.3 introduces a feature-clear rotary station solver. Given your machine's max X travel (for example, `1,500 mm` on a 5-foot bed), minimum chuck grip (`80 mm` default), chuck keep-out margin, and station overlap (`50 mm` default), the solver partitions a 6,000 mm (20 ft) rail into 5 contiguous pass-through stations in under 1 millisecond for 200 features, with every station staying strictly within the 1,500 mm travel limit:

```text
6,000 mm HSS Rail on a 1,500 mm Rotary Axis (5 Guided Stations)

Station 1: [0 -------- 1500]  (scribes fiducial F1 at X=1475, A=0 deg)
Station 2:       [1450 -------- 2950]  (feed +1450 mm, probe F1, scribes F2 at X=2925)
Station 3:             [2900 -------- 4400]  (feed +1450 mm, probe F2, scribes F3 at X=4375)
Station 4:                   [4350 -------- 5850]  (feed +1450 mm, probe F3, scribes F4 at X=5825)
Station 5:                         [5800 -- 6000]  (feed +1450 mm, probe F4, final sever)
                  ^-- 50 mm station overlap at every split (every span <= 1,500 mm)
```

The greedy solver places each split in a feature-clear axial gap up to your max X travel and assigns every feature intact to a single station rather than clipping features mid-cut. At each station boundary, it searches the chuck keep-out and station overlap window for a feature-clear solid grip band at least as wide as your minimum chuck grip, falling back to a nominal grip band at the station origin if no clear interval fits inside that search window.

To eliminate registration drift between stations, Station `i` automatically scribes an alignment fiducial inside the overlap zone (either a 6 mm x 6 mm scribed crosshair or a single center dimple) at a known `(X_fid, A=0 deg)` on both HSS and round pipe. When Station `i` finishes, RotaryCAM emits the station banner comment, retracts to safe `Z`, pauses with a guided `M0` prompt, and resets the local work X datum with `G92 X0.000` (after any configured touch-probe or laser-pointer macro):

```gcode
(ROTARY PASS-THROUGH STATION 2/5 | WINDOW X=[1450.000..2950.000]mm | FEED +1450.000mm | CLAMP X=[1450.000..1530.000]mm)
G0 Z50.000
M0 (FEED TUBE +1450.000mm, CLAMP AT X=[1450.000..1530.000]mm, PROBE FIDUCIAL AT X=25.000mm A=0.0deg)
G92 X0.000
```

Notice the two coordinate frames in that prompt (emitted with `;` comments on SimCNC): `CLAMP AT X=[1450.000..1530.000]mm` names the verified 80 mm solid stock band in global tube coordinates where the chuck jaws grip behind the active cutting zone, while `PROBE FIDUCIAL AT X=25.000mm A=0.0deg` is in local station coordinates inside the 50 mm overlap window, clear of the chuck jaws so a touch probe or laser pointer can read it directly.

## 4. Built-In Pre-Flight Guards and Shop Defaults

When you are cutting 1/4-inch structural steel on a rotary axis, silent CAM mistakes cost real money. Every rotary CoG and pass-through plan in v1.3 runs through four automatic runtime safety invariants before G-code leaves the engine:

1. **Unsupported heavy sever check:** Flags any rotary sever above your mass or moment threshold that lacks both a steady rest under `x_CoG` and a break-off micro-tab.
2. **Tail-to-chuck sever order check:** Flags any rotary sever sequence where an upstream sever cut is ordered ahead of a downstream sever cut.
3. **Aux I/O pin conflict check:** Flags any steady-rest `M64`/`M65` output pin colliding with a reserved torch or THC pin for the active controller dialect.
4. **Pass-through travel and grip-width check:** Verifies that every station's window width stays within `[0, max X travel]` and its assigned clamp band meets your minimum chuck grip width.

All thresholds (break-off mass, cantilever moment, tab width, steady-rest I/O mode, station overlap, and fiducial style) support RotaryCAM's 3-dot (`⋮`) shop defaults menu, so you dial in your rotary table once and every future job inherits your machine's physical limits. Changes to your rotary CoG sever and pass-through settings also record directly in the parametric timeline with full undo and redo.

## Ready to Test Your Own Rotary Jobs Offline?

You do not need to wait for v1.3 to see how RotaryCAM handles your tube, pipe, and HSS assemblies. Load your own STEP or DXF files offline, inspect the 3D rotary toolpath and cut order, and verify clean G-code for SimCNC, Mach4, LinuxCNC, or grblHAL before burning a single inch of steel.

[Download the Free Trial](../../download/thanks.html)
