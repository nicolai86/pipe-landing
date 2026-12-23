---
title: "Bowed and Twisted Stick Probing and Zero-Tailing Chuck Handoff"
date: 2027-04-12
slug: bowed-and-twisted-stick-probing
description: "How RotaryCAM v1.4 compensates for mill-run bow and twist on 24 ft tubes with normalized C2 kinematics and cuts 3- and 4-chuck tail scrap from 200 mm down to 10 mm."
tags: [v1.4, rotary, plasma-physics, fiber-laser, post-processors]
author: "Raphael Randschau"
image: /blog/assets/bowed-and-twisted-stick-probing-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Cut Bowed Tube Square and Slash Tail Scrap to 10 mm"
cta_text: "Simulate C2 bow-and-twist probing and 3- or 4-chuck zero-tailing handoffs offline on your own STEP or DXF tube nests."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Pull a 24 ft (7,300 mm) stick of 100 x 100 x 6 mm HSS or 4-inch Schedule 40 pipe off the rack and load it into your rotary chuck. On paper, the tube is straight. On the table, gravity sag and mill camber already put the centerline 4 to 8 mm off nominal fifteen feet down the bed, and rolling twist rotates square corners by one to two degrees. At the far end, saddle copes open up by 3 mm on one side, bolt holes miss their mates, and your welder burns twenty minutes filling gaps with MIG wire.

Meanwhile, a standard 2-chuck rotary table strands 120 to 250 mm of good steel inside the rear jaws on every stick. Across a 40-stick frame order, that is six to ten meters of paid tubing tossed in the scrap bin: an entire bar lost to jaw clearance.

RotaryCAM v1.4 solves both problems in one deterministic kinematics and sequencing pipeline: a unified **C2 quadratic-bow and linear-twist probing model** shared across plasma and tube fiber lasers, paired with a **3- and 4-chuck zero-tailing push-to-pull state machine**.

![Three-panel engineering diagram showing a 24 ft bowed and twisted HSS stick with multi-station probe measurements, normalized C2 4D toolpath warping with sagittal subdivision, and a 3-chuck push-to-pull handoff cutting tail scrap from 180 mm down to 10 mm.](../assets/bowed-and-twisted-stick-probing-overview.png "Bowed-stick probing, C2 4D toolpath warping, and 3-chuck zero-tailing handoff (click to zoom)")

---

## 1. Unified C2 Quadratic-Bow and Linear-Twist Stick Model

Fitting a raw polynomial `dZ(X) = a + b*X + c*X^2` in millimeters breaks down on long tubing. At `X = 7,300 mm`, `X^2` exceeds `5.3 x 10^7`, turning the 3x3 normal matrix ill-conditioned so 0.1 mm of probe noise swings the curve wildly between stations.

RotaryCAM normalizes the axial coordinate along the probed span first:

```text
u(X) = (X - X_ref) / L_span    (u in [0, 1])

dY(X) = c_y0 + c_y1*u + c_y2*u^2
dZ(X) = c_z0 + c_z1*u + c_z2*u^2
dA(X) = c_a0 + c_a1*u
```

Normalized coordinates keep the weighted ordinary least-squares fit rock-solid on 24 ft sticks: the Vandermonde design-matrix condition number stays below `25` (around `15`), keeping the 3x3 normal matrix below `250` instead of blowing up in raw millimeters. One probe station contract (`X`, `dY`, `dZ`, `dA`, plus optional measured OD and weight) serves both plasma ohmic touch-offs and 4- or 5-point capacitive tube-laser centering:

| Probe Stations (`M`) | Fitted Geometry | Typical Shop Use Case |
|---|---|---|
| **1 station** | Constant offset (`dY`, `dZ`, `dA`) | Short remnants or quick jaw-runout zeroing |
| **2 stations** | Linear skew and twist | Straight short sticks clamped slightly off-axis |
| **3 to 5 stations** | Weighted OLS quadratic bow + linear twist | Full 20 to 24 ft mill-run HSS and Schedule 40 pipe |

Take a 6,000 mm HSS stick probed at `X = 500`, `3000`, and `5500 mm` with mid-span sag `dZ = -4.5 mm`, lateral camber `dY = +3.2 mm`, and end-to-end twist `dA = +1.4 deg`. At mid-span (`u = 0.5`), the C2 fit smoothly curves `Y` and `Z` through the sagged centerline and rotates `A` by `+0.70 deg` so every slot lands dead-center on the actual flat face.

Hard safety clamps stop a bad probe hit from crashing a torch: `|dY|` and `|dZ|` cap at `25.0 mm`, `|dA|` caps at `15.0 deg`, slope caps at `0.05 rad`, and multi-station fits require at least `50.0 mm` of axial span.

---

## 2. Exact 4D Kinematics, Sagittal Subdivision, and Compiler Guards

The warp runs in canonical rotary coordinates *before* machine axis remapping and motor inversion:

```text
X_m' = X_m
Y_m' = Y_m + dY(X_m)
Z_m' = Z_m + dZ(X_m)
A_m' = A_m + dA(X_m)
```

Because `X_m` is unchanged and `dY`, `dZ`, and `dA` depend only on `X_m`, the Jacobian is lower-triangular (`det J = 1`). That gives a closed-form inverse accurate to `< 1e-12 mm` with zero iterative Newton drift.

Three compiler details keep real machine output accurate:

1. **Sagittal subdivision:** A 1,200 mm straight slitting cut along a bowed stick curves in machine space. RotaryCAM splits long axial moves wherever `Delta X > sqrt(8 * eps_tol / sqrt((dY'')^2 + (dZ'')^2))` against a `0.05 mm` chordal tolerance so curved bow never degrades into faceted chords.
2. **True `G93` inverse-time coupling:** The velocity profiler feeds exact warped `(dY', dZ', dA')` deltas into `G93` inverse-time feedrates and accel/jerk limits so surface speed stays constant along bowed pipe.
3. **Three silent compiler traps blocked:**
   - **No concentric Y/Z stripping:** Whenever tube warp has non-zero `dY` or `dZ`, RotaryCAM disables round-pipe concentric stripping so bowed pipes never lose their Y/Z corrections.
   - **No planar arc hints under bow:** Planar `G17`/`G18` (XY/XZ) arc hints are suppressed whenever the quadratic bow coefficient (`max(|c_y2|, |c_z2|)`) exceeds `1e-6 mm`, keeping controllers from fighting a curved axis.
   - **Un-warped backplot verification:** Dialects that emit simulator comments write `TUBE_WARP=cy0,cy1,cy2,cz0,cz1,cz2,ca0,ca1,xref,lspan` into their `ROTARYCAM SIM:` header (using each controller's native comment syntax) so the backplot parser inverts the warp back to the nominal tube frame for 3D visualization and offline swept-kerf auditing.

> **Stop burning welding wire on crooked 24 ft steel.** Normalized C2 probing warps the entire 4-axis toolpath automatically, keeps `G93` surface speed steady, and clamps bad probe hits before they reach your torch. [Download the Free Trial](../../download/thanks.html) to inspect warped toolpaths offline on your own STEP or DXF parts.

---

## 3. 3- and 4-Chuck Zero-Tailing Push-to-Pull State Machine

Compensating bow fixes joint fit-up, but 2-chuck tables still strand 120 to 250 mm of steel in the rear jaws. RotaryCAM v1.4 composes onto our v1.3 chuck keep-out state machine to support three explicit topologies:

| Topology | Typical Tail Scrap | How the Stick Is Finished |
|---|---|---|
| **2-Chuck Standard** | `120 to 250 mm` | Rear chuck pushes all parts; stops at jaw clearance |
| **3-Chuck Zero-Tailing** | `0 to 15 mm` | Push phase, atomic chuck handoff, pull phase on front chuck |
| **4-Chuck Heavy** | `0 to 40 mm` | Heavy-wall dual-steady push-to-pull handoff |

On 3- and 4-chuck machines, each stick splits into three deterministic phases:

```text
Phase 1 (Push): Rear chuck C_R drives stick; tail piece stays attached
  [ C_R ]======[ Part 1 ][ Part 2 ][ Tail Part (held) ]====|  Head
                                                           v
ChuckHandoff (Atomic, Torch OFF, G94, Safe Z):
  1. Retract to safe Z   2. Clamp front C_F (A-sync via hook)
  3. Unclamp rear C_R    4. Open center steady & pull-index dX_pull
                                                           v
Phase 2 (Pull): Front chuck C_F grips stick; CoG sever order flipped
  |====[ Tail Part ]========[ C_F ]   ->   0 to 15 mm tail scrap
```

In Phase 1, RotaryCAM never severs the final tail piece before front chuck `C_F` engages. After the atomic handoff, Phase 2 flips the center-of-gravity (CoG) sever order relative to `C_F` so the final tail parts cut cleanly without dropping unclamped stock.

To support real PLCs cleanly, v1.4 adds the **`on_chuck_handoff(ctx)` Lua post-processor hook**. Ten of the 19 built-in plasma posts (including SimCNC on FastCut CNC tables and LinuxCNC-family controllers) already emit `M64`/`M65` auxiliary I/O handshakes with dwell out of the box, while the remaining plasma posts and all 7 fiber and CO2 laser posts default to a safe `M0` pause with a `SYNC_A=0.000` handoff comment. OEMs on FSCUT, FANUC, FlashCut, or custom PLC controllers can attach `on_chuck_handoff(ctx)` to emit vendor-specific PLC macros and active A-encoder sync blocks instead of the `M0` fallback.

---

## 4. Shop-Floor Controls, 3D Overlays, and Pre-Flight Safety Checks

Inside the **Pack overrides bar**, a compact popover accepts 2 to 5 probe stations with European comma-decimal parsing (`2,5`, `-1,5`, `1,25`) and live pills for **Max Bow**, **Total Twist**, and **RMS Residual** (single-station constant offsets remain available through the headless automation API). In the **Rotary Production** drawer, inline controls select the 3- or 4-chuck handoff mode, display the live **Tail Scrap** pill (`180 mm -> 10 mm`), and include a shortcut to open the probe popover. Standalone 3D overlays visualize the setup before cutting: the simulator renders probe station rings, displacement arrows, a 4x exaggerated bowed centerline, and the translucent chuck handoff collar, while the Part viewer shows probe station rings and `10 mm` radial twist ticks directly on the CAD model.

Eight persistent `⋮` shop preferences save default warp mode, sensor kind, station count, warning limits, chuck topology, minimum tail scrap, and handoff I/O mode across sessions, backed by Parametric Timeline Undo/Redo and full headless automation API support. Automated pre-flight safety checks run on every program and build before G-code ever reaches a controller:

- Finite, bounded warps and `< 1e-9 mm / deg` forward/inverse parity.
- `0.05 mm` sagittal chordal subdivision, active bow (`> 0.05 mm`) preserved without concentric Y/Z stripping, and continuous `G93` feedrates.
- Handoff pin-conflict checks and tail-scrap bounds (`15 mm` on 3-chuck, `40 mm` on 4-chuck).
- Zero torch-ON handoffs, jaw collisions, or unclamped stock drops.

---

## Test Bowed-Stick Probing and Zero-Tailing Offline

Whether you run a 4-axis rotary plasma table fighting 24 ft HSS camber or a 3-chuck fiber tube laser aiming for 10 mm tail drops, you can simulate probe warps, inspect 3D handoff collars, and verify compiled `.nc` output offline before touching a stick.

[Download the Free Trial](../../download/thanks.html) and load your own STEP or DXF tube files to test RotaryCAM on your real shop steel.
