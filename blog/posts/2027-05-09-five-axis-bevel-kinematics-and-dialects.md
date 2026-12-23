---
title: "Native RTCP vs. Pivot-Length IK: 5-Axis Bevel Kinematics for Plasma and Fiber Laser"
date: 2027-05-09
slug: five-axis-bevel-kinematics-and-dialects
description: "Why 5-axis plasma and fiber laser bevel heads gouge corners, rip leads, or whip at vertical poles, and how RotaryCAM v1.5 solves RTCP, pivot-length IK, sag subdivision, and controller dialects."
tags: [v1.5, bevel, post-processors, plasma-physics, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/five-axis-bevel-kinematics-and-dialects-og.png
cta_kicker: "COMING IN V1.5"
cta_title: "Cut Clean 5-Axis Bevels on SimCNC, Mach4, Fanuc, and Sinumerik"
cta_text: "Test RotaryCAM offline on your own STEP or DXF files and inspect exact RTCP or pivot-length IK G-code before you cut."
---

*This post is part of our **Road to v1.5** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.5.*

You load a 16 mm A36 plate onto your table, program a 30-degree V-prep for a structural butt weld, and hit Cycle Start. On a vertical 2D torch, that cut is routine. On a tilting 5-axis plasma or fiber laser bevel head, four things break fast: the nozzle gouges 0.5 mm into a corner on a straight move, the C-axis whips 180 degrees through a vertical transition, the plasma lead or armored laser fiber winds tight against its stop, or the controller slows mid-tilt and drosses out the bevel face.

All four failures share one root cause: tilting the torch breaks the assumptions built into 2D and 4-axis post-processors. In RotaryCAM v1.5, we built a dedicated 5-axis plasma and fiber laser kinematics engine (`rotary-kinematics-core`) and dialect layer (`rotary-post-core`) so both industrial RTCP controllers and shop-floor motion controllers cut accurate, collision-free bevels from one CAM model.

![Three-panel engineering diagram comparing pivot-length IK midpoint sag error, FlatBC cable-wrap limits with a Safe Unwind Split, and Native RTCP versus Pivot-Length IK controller emission.](../assets/five-axis-bevel-kinematics-and-dialects-overview.png "5-axis bevel kinematics: sag error subdivision, FlatBC unwind corridors, and dual-mode dialect output (click to zoom)")

## 1. Two Worlds of 5-Axis TCP Control: Native RTCP vs. Pivot-Length IK

When a bevel head tilts 30 degrees, the nozzle tip swings sideways and lifts away from the plate relative to the mechanical pivot center. Either the CNC controller compensates for that swing in real time, or the CAM post-processor pre-compensates every coordinate.

| Mode | Target Controllers | Activation / Cancel | What G-Code Coordinates Represent |
|---|---|---|---|
| **Native RTCP (`RTCP=1`)** | Fanuc 31i-LB | `G43.4 H1` / `G49` | Nozzle tip (TCP); controller applies pivot offset in its servo loop |
| **Native RTCP (`RTCP=1`)** | LinuxCNC QtPlasmaC / Laser | `(RTCP=1 LinuxCNC 5axiskins TCP active)` / none (`5axiskins` module) | Nozzle tip (TCP); kinematics handled by LinuxCNC `5axiskins` / `rotarykins` (no `G43.4`/`G49`) |
| **Native RTCP (`RTCP=1`)** | Siemens SINUMERIK 840D / ONE | `TRAORI(1)` / `TRAFOOF` | Nozzle tip (TCP) with controller kinematics active |
| **Native RTCP (`RTCP=1`)** | Beckhoff TwinCAT 3 | `#TRAFO ON` / `#TRAFO OFF` | Nozzle tip (TCP) with real-time TCPM tracking |
| **Pivot-Length IK (`RTCP=0`)** | CSLab SimCNC, Mach3/Mach4 ESS, CypCut/FSCUT, grblHAL | None (baked in CAM) | Mechanical pivot center `(X_cmd, Y_cmd, Z_cmd)` for the exact head geometry |

Heidenhain `M128` / `M129` TCPM syntax is also supported via custom Lua post-processor hooks (`rtcp_on` / `rtcp_off`) and recognized by the 5-axis safety linter, rather than as a built-in controller dialect.

To eliminate machine-builder ambiguity, RotaryCAM v1.5 models four explicit head topologies:

1. **`FlatBC`**: Continuous rotary `C` carrying tilt `B` (the most common commercial plasma and fiber laser bevel head).
2. **`FlatABPrimaryA`** and **`FlatBAPrimaryB`**: Dual-axis gimbal heads where primary `A` carries `B`, or primary `B` carries `A`.
3. **`RotaryAB`**: 5-axis tube machines coupling chuck rotation `A` with head tilt `B`, integrated with our tube-probe warp compensation so bowed-tube offsets stay exact under tilt.

Both modes share the same nozzle-tip datum, and standoff height is applied **axially along the tilted beam vector**, never vertically along `Z`. Every profile also stores axis polarity signs (`s_A`, `s_B`, `s_C` in `{-1, +1}`) and any non-zero `inter_axis_offset_mm` between non-intersecting rotary axes.

## 2. Nonlinear Sag Error, Recursive Subdivision, and Arc Suppression

On a `PivotLengthIk` (`RTCP=0`) machine, a linear `G01` block moves the pivot center in a straight line while rotating the head from `q0` to `q1`. Because the nozzle tip sits at distance `L_pivot` from that pivot, the tip swings along an arc and dips below the intended chord:

```text
Pivot center path (linear G01):   P0 -------------------- P1
                                    \                    /
                                     \   L_pivot        /
                                      \                /
Target bevel edge (straight):         T0 ------------ T1
Actual nozzle tip path (curved):      T0 ..__    __.. T1
                                             ^^^^
                                      Midpoint sag error
```

Midpoint sag scales with pivot length and the half-angle squared: `sag = L_pivot * (1 - cos(dTheta / 2))`. With `L_pivot = 120 mm`, a 10-degree tilt swing in one `G01` block creates **0.46 mm** of sag. On a 12 mm stainless Y-prep with a 1.5 mm root land, a 0.46 mm dip gouges straight through the land and ruins welder fit-up.

RotaryCAM v1.5 fixes this with recursive midpoint subdivision. Whenever a `PivotLengthIk` move exceeds `sag_tolerance_mm` (default `0.05 mm`), the solver splits the segment at its midpoint until every emitted `G01` chord stays within tolerance.

Circular arcs fail for the same reason. `G02` and `G03` assume a constant vertical tool axis perpendicular to `XY`. Our post-processor enforces **hard arc suppression**: any segment with `|beta| > 0` or non-zero rotary motion (`dA`, `dB`, or `dC`) converts to sag-bounded `G01` moves. Untouched flat `beta = 0` contours stay in the 2D post-processor and keep native `G02`/`G03` arcs, whereas multi-pass vertical-land passes on beveled features are currently emitted as linear `G01` segments (even though `rotary-post-core` allows zero-tilt `VerticalLand` arcs when arc candidates are supplied).

> **Skip the test coupons and grinding wheels.** When pivot-length IK, 0.05 mm sag subdivision, and tilted arc suppression are built into your post-processor, bevel corners come off the table ready for weld fit-up on the first sheet. [Download the Free Trial](../../download/thanks.html) to run your own STEP or DXF weld preps offline.

## 3. Taming `FlatBC` Heads: Cable-Wrap Limits, Pole Freeze, and Smooth Corners

Commercial `FlatBC` heads introduce two mechanical failure modes that never show up on 3-axis tables: umbilical wind-up and the vertical pole singularity.

### Cable-Wrap Soft Limits and Safe Unwind Splits
Unless a head has a verified mechanical and gas/power slip ring, `C` cannot spin indefinitely. RotaryCAM defaults `infinite_c_rotation` to `false` with conservative soft limits:
- **Plasma `FlatBC`:** `C` bounded to `[-540 deg, +540 deg]`.
- **Fiber laser `FlatBC`:** `C` bounded to `[-360 deg, +360 deg]` to protect the armored fiber conduit.

Across corners, the planner picks the shortest angular delta (`-90 deg` instead of `+270 deg`). When a long nested sheet approaches a soft limit, RotaryCAM inserts an automatic **Safe Unwind Split**:
1. Beam or arc OFF.
2. Retract to `Z >= Z_safe`.
3. Un-tilt `B` to `0 deg`.
4. Unwind `C` inside the safe corridor.
5. Re-approach vertically (`B = 0 deg`), reignite (vertical pierce), and ramp tilt back to target bevel angle.

### Vertical Pole Freeze and Periodic `C2` Smoothing
Near vertical (`|B| < 2.0 deg`), azimuth `C` becomes ill-defined. Tiny surface-normal noise across a flat spot can command a violent `+/- 180 deg` `C`-axis whip. RotaryCAM freezes `C` inside `pole_freeze_deg` (default `2.0 deg`), eliminating whip while keeping the nozzle vertical. Outside the pole cone, a periodic `C2` banded cubic spline smoother blends `(A, B, C)` transitions across closed contours so start and end angular velocities match seamlessly.

## 4. 5D Feedrate Spoofing, Safe Un-Tilt, and Collision Guards

Accurate position is only half the cut; bevel quality also depends on surface speed and machine safety.

- **5-Axis Feedrate Control (`G93` Inverse-Time & 5D `G94` Spoofing):** On `G93`-capable non-RTCP posts (SimCNC, Mach3/Mach4, and grblHAL plasma), 5-axis bevel passes default to modal `G93` inverse-time feedrates so rotary and linear motion stay synchronized. When running in `G94` (mm/min) mode or on `G94`-default dialects (such as CypCut/FSCUT, grblHAL laser, GenericG94, and MyPlasmCNC), controllers often mix millimeters and degrees in one Euclidean feed calculation, causing the head to crawl mid-tilt and build heavy dross; RotaryCAM compensates with 5D `G94` spoofing, dividing the 5D step length `(dx, dy, dz, dA, dB, dC)` by target segment duration `dt` so nozzle surface speed stays constant along the bevel face. On tilt-ramp lead-ins, it also enforces `L_lead >= v_cut * dt_tilt` so the head reaches angle before crossing onto the finished part.
- **Mandatory 4-Step Safe Un-Tilt:** Never cancel RTCP or zero rotary axes while the arc is live or inside the kerf. Before every rapid retract, bay transition, or program end, RotaryCAM emits:
  1. Beam or arc OFF.
  2. Retract to `Z >= Z_safe`.
  3. Zero head tilt/rotary axes (`G00 B0.000 C0.000` on `FlatBC`, `G00 A0.000 B0.000` on `FlatAB`/`FlatBA`, or `G00 B0.000` on `RotaryAB` so tube chuck rotation `A` is preserved).
  4. Cancel RTCP (`G49`, `TRAFOOF`, `#TRAFO OFF`, or custom Lua `M129`) if active (LinuxCNC `5axiskins` does not emit a `G49` cancel).
- **Laser Follower & Swept Collision Guards:** On fiber laser bevels (`|beta| > 0`), standalone vertical capacitive followers (`ExternalStandaloneOwnsZ`) are blocked so tilted sensor rings cannot crash into the plate; integrated height control or tilted standoff with `focus_offset_bevel_mm` is required. During G-code compilation, our 5-axis swept collision checker tests the tilted nozzle cone, retaining cap, and torch body against flat-sheet bounds or rotary chuck jaws. In the underlying `rotary-cam-planner` CCD solver, the same swept geometry model also supports tipped-up scrap hazards, adjacent tube walls, and **5-axis I-beam web scallop** escape tilts (configured via `allow_ibeam_web_scallops` and user preference `default_allow_5axis_ibeam_web_scallops`), which are being wired into end-to-end bevel pass compilation as v1.5 matures.

## 5. Shop-Floor Pre-Flight Checklist

Before pressing Cycle Start on a new 5-axis profile:
1. **Check the header comment:** Confirm `FIVE_AXIS=<KIND> PIVOT_MM=<L> RTCP=<0|1>` matches your physical head and measured pivot length.
2. **Dry-run above the plate:** Verify `s_A`, `s_B`, and `s_C` rotation polarity matches your machine's right-hand rule.
3. **Spot-check a corner and pass end:** Confirm zero `G02`/`G03` blocks while tilted and a clean 4-step safe un-tilt before rapid retract.

## Test 5-Axis Bevel Output on Your Own Parts

Whether you run a Fanuc or Sinumerik cell with native RTCP or a SimCNC, Mach4, or CypCut table with pre-compensated pivot-length IK, you can inspect every coordinate, tilt angle, and unwind move before burning a single sheet. Load your own STEP weldments or DXF plates offline, compare `RTCP=0` and `RTCP=1` output side by side, and verify the cut paths in 3D.

[Download the Free Trial](../../download/thanks.html)
