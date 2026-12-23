---
title: "Five-Axis Bevel Oracles, True TCP Backplot, and Live 3D Head Simulation"
date: 2027-05-15
slug: five-axis-bevel-oracles-and-simulator
description: "How RotaryCAM v1.5 reconstructs true nozzle-tip TCP from raw 5-axis G-code, enforces six automated bevel safety oracles, and lets you inspect the tilting head in 3D before cutting plate."
tags: [v1.5, bevel, plasma-physics, fiber-laser, post-processors]
author: "Raphael Randschau"
image: /blog/assets/five-axis-bevel-oracles-and-simulator-og.png
cta_kicker: "COMING IN V1.5"
cta_title: "Verify every 5-axis bevel before you burn plate"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts with true TCP backplot, live 3D head simulation, and built-in bevel safety checks."
---

*This post is part of our **Road to v1.5** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.5.*

Cutting a 45-degree weld prep on 12 mm plate looks tidy in CAD. On a real 5-axis plasma or fiber laser table, a small post-processor bug ruins expensive steel in seconds. A flipped B-axis sign tilts the kerf into the good part instead of the drop. An uncompensated 140 mm pivot offset shifts the cut line by nearly 100 mm. Worse, a C-axis hitting its cable-wrap stop mid-contour whips the head around while the arc is lit, snapping torch leads or slamming the nozzle shield into tipped-up scrap.

Most CAM tools give you a flat 2D backplot and leave you to dry-run the program with one hand over E-stop. In RotaryCAM v1.5, we built a verification and simulation stack that treats 5-axis G-code as guilty until proven safe.

![Three-panel engineering diagram showing raw 5-axis G-code reconstructed into true nozzle-tip TCP coordinates, six automated verification oracles w70 through w75 checking collision and un-tilt order, and the live 3D tilting torch head simulator with bevel angle HUD.](../assets/five-axis-bevel-oracles-and-simulator-overview.png "From raw 5-axis G-code to true TCP reconstruction, automated safety oracles, and live 3D head simulation (click to zoom)")

## 1. Why Five-Axis Bevel G-Code Fails Silently

On a 2D table, `X`, `Y`, and `Z` in your `.nc` file match the nozzle tip. Tilt the head by angle `beta`, and that changes by controller:

- **Native RTCP controllers** (`G43.4` Fanuc, `TRAORI(1)` Sinumerik, `#TRAFO ON` Beckhoff TwinCAT, `M128` Heidenhain) read true nozzle-tip Tool Center Point (TCP) coordinates and offset the wrist pivot internally.
- **Non-RTCP controllers** (SimCNC, Mach3/Mach4, CypCut/FSCUT, grblHAL) lack built-in 5-axis inverse kinematics. The post must pre-shift commanded `X`, `Y`, and `Z` to the wrist pivot so the nozzle tip lands on the weld line.

Consider a 45-degree V-bevel on 12 mm mild steel with a 140 mm wrist-to-nozzle pivot length `L`:

```text
         Wrist Pivot P_pivot (X_cmd, Y_cmd, Z_cmd when RTCP=0)
                    o
                   / \
         L=140mm  /   |  dZ = L * (1 - cos 45 deg) = 41.01 mm
                 /    |
                / beta = 45 deg
               v
       Nozzle Tip P_tcp (actual cut line on plate)
               |<---->|
                 dXY = L * sin 45 deg = 98.99 mm
```

If a backplot plots raw `X/Y/Z` from a non-RTCP program, the part looks 99 mm off in XY and 41 mm off in Z. Conversely, if a post emits raw TCP to a non-RTCP machine, the actual cut lands 99 mm in the wrong place.

Two more failure modes hide in plain sight:

1. **Cable-wrap windup:** Most 5-axis plasma heads stop around `+/-540 deg` on the C-axis, and fiber laser heads often stop at `+/-360 deg` because of the fiber delivery cable. Crossing straight through vertical (`beta = 0 deg`) can trigger an instant 180-degree C-axis flip if the solver does not smooth the pole.
2. **Effective thickness mismatch:** Tilting a torch to 45 degrees through 12 mm plate forces the arc or beam through `t_eff = 12 / cos(45 deg) = 16.97 mm` of steel. Running vertical 12 mm feedrates on a 17 mm cut path leaves heavy dross or fails to sever the bottom edge.

## 2. True TCP Reconstruction From Raw G-Code

RotaryCAM does not trust internal planner structs to verify cut safety. It re-parses the compiled `.nc` file from scratch inside a single Rust kernel (`five_axis.rs`) compiled to both the native backend and WebAssembly (`rotary_cam.wasm`).

Every 5-axis program includes a machine-readable header:

```gcode
(FIVE_AXIS=FLAT_BC PIVOT_MM=140.000 RTCP=0)
```

The parser tracks RTCP modal states (`G43.4`/`G49`, `TRAORI`/`TRAFOOF`, `#TRAFO ON`/`OFF`, `M128`/`M129`) and `A`/`B`/`C` axis words. When `RTCP=0`, it reverses the pivot-length offset to recover true `P_tcp`; when `RTCP=1`, it reads `P_tcp` directly.

Instead of duplicating A/B and B/C wrist trigonometry downstream, the parser emits a kinematic-agnostic unit head vector `(u_start_x, u_start_y, u_end_x, u_end_y)` per segment, recovering `u_z = sqrt(max(0, 1 - u_x^2 - u_y^2))`. One math contract drives the Rust backend gRPC verifier (`FeatureService/VerifyFiveAxisGCode`, exposed over Go HTTP and MCP), the MCP tools (`verify_five_axis_gcode` and `get_five_axis_bevel_summary`), the spatial contour and kerf verifiers, and the browser 3D simulator. What gets verified is exactly what you see on screen.

> **Stop burning test coupons to debug 5-axis posts.** True TCP reconstruction checks the exact `.nc` file your controller runs, catching pivot-offset errors, inverted bevels, and cable-wrap limits before you load a sheet. [Download the Free Trial](../../download/thanks.html)

## 3. Six Automated Five-Axis Oracles (`w70` to `w75`)

In CI and QA, six automated fuzz-audit oracles (`w70` through `w75`) validate exported 5-axis bevel manifests and G-code across synthetic and real-world parts. Inside the shipping Rust engine, a runtime verification gate pairs seven WASM-safe IR invariants with swept 3-station continuous collision detection (CCD) and the Phase-1 5-axis linter, reporting feature IDs and G-code line numbers directly to the diagnostics badge and IR trace export (while `five_axis.rs` TCP reconstruction is shared with browser WASM).

| Oracle | What It Checks | Shop-Floor Failure Prevented |
|---|---|---|
| **w70** | Reconstructs `P_tcp` from raw G-code and asserts `<= 0.10 mm` error across all RTCP and pivot-IK dialects. | Oversize parts, shifted copes, or sign-flipped pivot offsets. |
| **w71** | Checks reconstructed `u(s)` against the B-Rep dihedral angle within `<= 1.0 deg` and verifies root land height (masked strictly to kept-contour bevels so tilt ramps and corner loops never false-trigger). | Wrong weld-prep angle, missing root land, or inverted bevel side. |
| **w72** | Flags pole lockups, beam-ON unit-vector jumps, angular acceleration spikes, and `FlatBC` C-axis soft limits (`+/-360 deg` laser, `+/-540 deg` plasma). | Mid-cut 180-degree head whip or ripped leads and fiber cables. |
| **w73** | Sweeps a 3-station `CuttingHeadEnvelope` (nozzle shield, torch barrel, wrist pivot) along `u(s)` against stock, chucks, I-beam flanges, and tip-up scrap. | Head crashes into tube walls, chuck jaws, or flanges. |
| **w74** | Verifies `t_eff = t / cos(beta)` scales cut-chart feedrate (plus `cos^1.15(beta)` plasma / `cos^1.05(beta)` laser drag factor), tilted kerf width `w_perp`, plasma arc voltage, and fiber laser focus/gas pressure while pierce delay stays at nominal thickness `t` for vertical (`beta = 0 deg`) pierces; blocks CO2 laser, oxy-fuel, waterjet, and milling bevels. | Incomplete severance, heavy slag, or undersized parts. |
| **w75** | Enforces the 4-step safe un-tilt order before every retract, chuck transition, and program end, plus vertical-only piercing (`beta = 0 deg`). | Gouging plate during low un-tilts or angled-pierce nozzle blowouts. |

Getting `w75` out of order is the fastest way to bend a torch mount, so the verifier enforces this exact sequence:

1. **Beam or arc OFF**
2. **Retract to `Z >= Z_safe`**
3. **Un-tilt rotary axes (`B/C` or `A/B`) to `0 deg`**
4. **Cancel RTCP (`G49`, `TRAFOOF`, `#TRAFO OFF`, or `M129`)**

Inside the Rust engine pipeline, the seven WASM-safe runtime IR invariants also enforce shop-floor rules on every compiled program: strict scrap-to-part multipass order (`BottomBevel -> VerticalLand -> TopBevel`), thin-plate multipass downgrade (`< 6 mm` plasma or `< 3 mm` laser), rejection of tilted `G02`/`G03` arcs, and blocking standalone capacitive laser height followers while `|beta| > 0`.

## 4. Live 3D Tilting Head Simulator and Bevel Inspector

Pass/fail checks catch bugs, but operators still want to watch the head move before pressing Cycle Start.

Because the 3D simulator reads the same WASM `(u_start_x, u_start_y, u_end_x, u_end_y)` vectors, the torch or laser head tilts smoothly along `u(s)` as you play or scrub through a Y-bevel or K-bevel sequence (`BottomBevel -> VerticalLand -> TopBevel`). Two live overlays sit right in the simulator:

- **3-Station Collision Envelope:** Renders the tilting 3-station head wireframe envelope (nozzle shield, torch barrel, and wrist pivot) in 3D and tints amber when `|C|` exceeds 90% of the C-axis cable-wrap limit, while full 3D obstacle clearance against stock, chuck jaws, I-beam flanges, and tip-up scrap is verified by the Rust swept-envelope kernel.
- **Bevel Angle and C-Wrap HUD:** Displays live `beta` tilt and accumulated `C`-axis rotation through corners and loop-outs.

In the 3D CAD viewer, auto-extracted and manual weld preps (`V`, `Y`, `X`, and `K`) appear as color-coded overlay ribbons. Open the 5-Axis Bevel Inspector from the `∠ 5-Axis Bevel` toolbar button (or edit per-feature bevels in the feature drawer) to change prep kind, angle (such as `30 deg` to `45 deg`), or root land. Applying an override records the edit to the Parametric Timeline, updates the bevel overlay, and marks G-code dirty for recompilation, so Undo and Redo restore both the bevel state and the recompiled `.nc` coordinates.

To keep non-bevel jobs clean, display defaults live under the `⋮` preference menu: collision envelope, bevel HUD, 3D edge ribbons, and angle units (`deg` or `rad`) all persist across sessions.

## 5. Practical Takeaway for Your Shop

Treat every new 5-axis bevel program like a fixture check:

1. Confirm the header's `PIVOT_MM` and `RTCP` mode match your controller before loading code.
2. Check effective thickness `t / cos(beta)` against your cut chart, especially on 35-to-45-degree preps where `t_eff` jumps 22% to 41%.
3. Scrub the 3D simulator across lead-ins, corner loops, and retracts to verify vertical piercing, `BottomBevel -> VerticalLand -> TopBevel` order, and safe C-axis wrap margins.

Want to test how RotaryCAM handles your own beveled STEP plates, rotary copes, or DXF parts? Run it offline on your own files with zero cloud uploads and inspect the 3D toolpath and G-code yourself: [Download the Free Trial](../../download/thanks.html).
