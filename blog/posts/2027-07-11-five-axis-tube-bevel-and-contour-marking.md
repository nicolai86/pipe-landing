---
title: "5-Axis Variable-Dihedral Tube Bevels, Conical Countersinks, and Open-Profile Marking"
date: 2027-07-11
slug: five-axis-tube-bevel-and-contour-marking
description: "How RotaryCAM v1.7 models variable-dihedral pipe saddles, 5-axis laser countersink clearance, inner-wall spatter raycasting, and open-profile marking checks."
tags: [v1.7, bevel, rotary, fiber-laser, plasma-physics, piping]
author: "Raphael Randschau"
image: /blog/assets/five-axis-tube-bevel-and-contour-marking-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Cut Ready-to-Weld 5-Axis Saddles Without the Grinder"
cta_text: "Test RotaryCAM offline on your own STEP pipes, lateral branches, and I-beams before v1.7 ships."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Cut a 45-degree lateral branch on 6-inch Schedule 40 carbon steel pipe (7.1 mm wall) with a fixed bevel angle, and the joint fails at both ends. At the acute heel, the wall pinches shut against the header. At the obtuse toe, the root gap blows wide open. A welder then spends twenty minutes with a grinder before striking the first root pass.

Three other headaches hit 5-axis rotary plasma and fiber laser shops just as hard: tilted laser countersinks that gouge the far side of a tight bore, transmitted beam energy that welds slag inside 50 mm OD thin-wall tube, and layout marks on channels and I-beams that risk crossing the web-flange fillet throat.

RotaryCAM v1.7 introduces the physics solvers, raycasters, and diagnostic checks behind all four workflows, built specifically for plasma and fiber laser cutting.

![Three-panel engineering diagram showing continuous variable-dihedral saddle bevel angle tracking around a 45-degree pipe branch, 5-axis conical laser countersink bore-land clearance with collar slits, and cross-section inner-wall laser spatter raycasting inside a round tube.](../assets/five-axis-tube-bevel-and-contour-marking-overview.png "5-axis variable-dihedral saddles, conical laser countersinks, and inner-wall spatter raycasting in RotaryCAM v1.7 (click to zoom)")

## 1. Variable-Dihedral AWS D1.1 and ASME B31.3 Saddle Modeling

Around a lateral pipe saddle, the local branch-to-header dihedral angle `psi(phi)` changes at every degree of azimuth `phi`. A constant bevel angle cannot hold a uniform weld groove.

```text
          Branch pipe (45 deg lateral)
               \    \
      Obtuse    \    \   Acute heel (psi = 45 deg)
      toe        \    \  -> AWS D1.1 Z-loss telemetry
    (psi = 135)   \    \    flags tight OD-contact zone
  =================\====\=================
               Header pipe
```

To hit AWS D1.1 (Fig. 10.7) or ASME B31.3 target groove angles (`omega_target(phi)`), the v1.7 saddle solver evaluates `psi(phi)` around the branch and computes the required torch tilt:

```text
beta_req(phi) = 90 deg - psi(phi) + omega_target(phi)
```

On a cylindrical header pipe, curvature changes the side-crown dihedral compared to a flat plate. At the side crown (`phi = 90 deg`), a branch landing on a flat plate meets at `psi = 90 deg` (requiring `45 deg` tilt for a 45-degree groove). On a cylindrical header, `psi(90 deg)` is always wider than `90 deg` (`180 deg - arccos(R_branch / R_header)`): an equal-OD 6-inch-on-6-inch lateral reaches `180 deg`, while a 114.3 mm branch at 45 degrees onto a 168.3 mm header meets at `132.8 deg`.

For a 45-degree target groove on a 114.3 mm lateral branch onto a 168.3 mm header pipe:

| Station | Dihedral `psi` | Torch Tilt `beta_req` | Guard Applied |
|---|---|---|---|
| Acute heel | `45.0 deg` | Clamped to `B`-axis max | AWS D1.1 `Z`-loss computed as diagnostic telemetry |
| Side crown | `132.8 deg` | `2.2 deg` | Smooth wall-thickness tracking (`t / cos(beta)`) |
| Obtuse toe | `135.0 deg` | `0.0 deg` (with root land) | Convex-only clamp prevents concave cut |

Two physical rules govern the extremes:

- **Acute-heel `Z`-loss telemetry (`psi < 60 deg`):** On tight heels, the inner wall hits the header first and lifts the outer wall off the weld line. The solver calculates the AWS D1.1 `Z`-loss value at each station as diagnostic telemetry while clamping `|beta|` to the machine `B`-axis limit.
- **Obtuse-toe convex-only clamp:** Whenever a non-zero root land is set, the solver clamps `beta(phi) >= 0 deg`. Negative tilt with a root land would require a concave two-pass groove that a single straight plasma arc or laser beam cannot cut. Negative tilt is permitted only on single-pass full-depth V-bevels with a `0.0 mm` root land.

Today in the v1.7 pipeline, this variable-dihedral solver runs as a 16-station post-compile engineering audit reporting tilt, effective wall thickness `t_eff(phi) = t / cos(beta(phi))`, and `Z`-loss telemetry. Live 5-axis G-code compilation still emits constant-angle bevel passes, and neither axial `Z`-loss path backoff nor per-station kerf interpolation is wired into emitted G-code yet.

## 2. 3D Surface Frames, Pack Chirality, and 5-Axis Chuck Clearance

Reading bevel geometry off a curved STEP model requires a true 3D surface frame. During B-Rep bevel extraction, RotaryCAM builds the Darboux frame directly on the tube wall (surface normal `n`, contour tangent `t`, and scrap-side binormal `b = t x n`) so extracted bevels preserve the real wall orientation. For live rotary 5-axis G-code target generation, the current compiler still tilts along the tube X-axis relative to the radial wall normal.

Nesting parts head-to-tail also risks inverting left and right weld preps when parts are mirrored in X. Flat-plate pack mode already honors flipped-X chirality so mirrored sheet parts cut the right bevel side. For rotary tube nests, the reflection math is in place in the physics layer, while rotary pack-mode G-code compilation does not yet apply flipped-X chirality to tube targets.

To flag physical crashes before stock hits the chuck, our 5-axis Continuous Collision Detection (CCD) checks tilted moves against:

- **Rotary chuck jaw dead zone:** Sweeps the tilted head against the configured chuck jaw dead zone on rotary jobs.
- **Sheet bounds on flat-plate jobs:** Keeps tilted flat-sheet bevels inside plate boundaries.
- **Quasi-periodic `A`-axis unwrapping:** Unwraps rotary angles smoothly across `+/-180 deg` to prevent 360-degree snap-backs.

When 5-axis CCD detects a collision, it appends structured warnings to the job diagnostics so operators can spot chuck-clearance risks before running the part. Today these CCD findings are non-blocking warnings rather than hard export blocks, and workpiece tube-cylinder clearance and rotary eccentric-tilt `Y`-travel checks remain on the roadmap.

> **Stop guessing at lateral fit-up before you load stock.** RotaryCAM lets you inspect STEP pipe assemblies, bevel geometry, and 5-axis G-code offline on your own shop machine. [Download the Free Trial](../../download/thanks.html)

## 3. Five-Axis Conical Laser Countersink Planning

Tilting a fiber laser head to cut a 90-degree countersink (45-degree half-cone `alpha_c`) can eliminate a secondary drill-press step, unless the exit beam gouges the opposite bore wall or the severed conical ring flips upward into the nozzle.

Before planning a countersink, RotaryCAM checks the opposite-bore-land gouge gate using wall thickness `t`, major and minor radii `R_maj` and `R_min`, and perpendicular kerf `w_perp`:

```text
t * tan(alpha_c) <= R_maj + R_min - w_perp / (2 * cos(alpha_c))
```

At a 45-degree half-cone (`tan 45 = 1`, `cos 45 = 0.707`) with `0.2 mm` kerf:

- **M6 in 6 mm wall** (`R_maj = 6.3 mm`, `R_min = 3.3 mm`): `6.0 <= 9.46 mm`. Safe to cut.
- **M4 in 8 mm wall** (`R_maj = 4.2 mm`, `R_min = 2.2 mm`): `8.0 > 6.26 mm`. Fails the gate and would gouge the far bore wall.

When a feature fails the gate in pilot-and-etch witness mode, the planner returns an empty bevel path and empty collar slits with a fallback flag instead of attempting a gouging cut, rather than synthesizing pilot and etch toolpaths automatically.

For valid countersinks, the planner builds three protections:

1. **Radial collar-splitting slits:** Plans 3 to 4 short radial slits through the conical waste ring so segments drop cleanly instead of catapulting into the tilted ceramic nozzle.
2. **Standoff and focal-plane tracking:** Enforces a tilted nozzle-rim standoff floor (`h_rim >= h_min`) and shifts focal height along the cone wall to keep spot diameter consistent at mid-wall.
3. **Cylindrical tube projection and B/C pre-wind:** Projects the countersink rim height onto the round tube cylinder surface and pre-winds the `C`-axis on flat-sheet B/C bevel heads before pierce so a 360-degree seat finishes without a mid-cut unwind seam.

In the current v1.7 build, conical countersink planning runs in the kinematics solver and is not yet wired into live session G-code emission.

## 4. Inner-Wall Laser Spatter Guard via Cross-Section Raycasting

Cutting 50 mm OD x 2 mm stainless tube on a fiber laser sends hot transmitted energy straight across the hollow bore, welding rough dross onto the far inside wall where operators cannot easily reach to clean it.

RotaryCAM v1.7 includes a cross-section raycaster covering round, rectangular, channel, and I-beam interior profiles. Along the beam vector, it computes interior travel distance `L_ray` and signed opposite-wall focus offset:

```text
z_opp = t_eff + L_ray + delta_f
```

From `z_opp` and the linear cut speed, the thermal model evaluates opposite-wall fluence across three transmission regimes (`0.70` breakthrough, `0.25` steady cut, and pierce dwell).

When opposite-wall fluence exceeds the alloy threshold (default `1.8 J/mm^2`), the guard returns concrete advisory mitigations: compressed-air purge, ramp-pierce power reduction, a steeper clearance angle, or an anti-spatter plug or mandrel. It does not yet rewrite toolpath power or speed schedules automatically or block preflight. The spatter guard is opt-in (off by default in new sessions), and live session runs currently audit a single top-dead-center ray on round tubes.

## 5. Open-Profile Contour Marking and Shop-Floor Safety Diagnostics

Structural fabricators also fit braces and gussets onto channels and I-beams, where hand layout with soapstone burns time.

Live tube-to-tube contour marking currently runs on round and rectangular tubes. For channels and I-beams, v1.7 adds an open-profile projection helper that accounts for web thickness and web/flange faces (top web, bottom web, left flange, and right flange), clips scribe strokes cleanly against the web-flange fillet throat, and locks stitch tolerance to `0.0 mm` for sharp corners. In live sessions, this currently runs as a read-only audit against existing scribe features on the top web face rather than adding new marking features on open profiles.

To keep setup fast on the shop floor, core v1.7 session toggles live in the session panel with full undo and redo, while the full set of v1.7 defaults can be saved per shop in global preferences (and updated headlessly through automation). Whenever any v1.7 feature is turned on for a job, five plain-English diagnostic checks run during G-code generation and log structured warnings to the job diagnostics and trace:

| Diagnostic Check | What It Catches on the Shop Floor |
|---|---|
| Concave bevel with root land | Flags negative bevel tilt when a non-zero root land is configured |
| Unverified 5-axis collision state | Flags 5-axis bevel jobs whose collision check did not report clear |
| Tight-bore countersink gouge risk | Flags countersinks that fail the opposite-wall clearance gate without witness fallback |
| Unmitigated inner-wall spatter | Flags opposite-wall laser fluence above threshold with no mitigation selected |
| Open-profile throat crossing | Flags scribe strokes that cross into the channel or I-beam web-flange fillet throat |

These checks currently report warnings in diagnostics and traces rather than blocking G-code export, giving operators clear visibility as each v1.7 solver is wired into full production emission.

## Try RotaryCAM Offline on Your Own Parts

If your shop cuts lateral pipe branches, countersunk tube frames, or structural I-beams on plasma or fiber laser, test the geometry directly on your own STEP or DXF files offline. Inspect the 3D bevels, diagnostics, and compiled G-code locally on your own machine.

[Download the Free Trial](../../download/thanks.html)
