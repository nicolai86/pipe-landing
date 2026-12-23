---
title: "Closed-Loop Press-Brake Remediation, 3D Fold Sim, and Chiral Nesting"
date: 2027-08-17
slug: closed-loop-press-brake-and-3d-fold-sim
description: "How RotaryCAM v1.8 models bend-zone hole distortion, press-brake throat clearances, and grain-locked LH/RH brackets before cutting plate."
tags: [v1.8, nesting, fiber-laser, plasma-physics, post-processors]
author: "Raphael Randschau"
image: /blog/assets/closed-loop-press-brake-and-3d-fold-sim-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Catch Brake Crashes and Chiral Scrap Before Burning Plate"
cta_text: "Test RotaryCAM offline on your own bent STEP brackets and DXF nests to inspect pull-zone checks, 3D fold kinematics, and grain-locked nesting."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

A shop cuts twenty 6 mm mild-steel chassis brackets (ten left-hand, ten right-hand) on the plasma or fiber laser bed. Every flat pattern looks crisp on the slats. Ten minutes later at the press brake, three expensive problems hit at once: a row of 10.5 mm bolt holes sitting 8 mm off a bend line stretches into ovals as the sheet pulls over the V-die shoulder, a deep return flange slams into the C-frame throat on the third bend, and half the brackets turn out to be mirrored copies with the brushed finish facing the wrong way or the flanges bent backward.

On most shop floors, the cutting table and the press brake operate in separate worlds. RotaryCAM v1.8 is closing that loop 100% offline for plasma and fiber laser fabrication, pairing a fail-closed bend pull-zone remediation kernel, a sub-0.15 ms/frame WASM 3D fold collision kernel, and grain-locked chiral LH/RH checks before plate hits the brake.

![Three-panel engineering diagram showing four-gate fail-closed bend pull-zone remediation and dual-dimple slot planning, roll-shoulder V-die kinematics with SAT collision and C-frame throat checks in 3D fold simulation, and grain-locked chiral LH/RH interlocking geometry.](../assets/closed-loop-press-brake-and-3d-fold-sim-overview.png "Closed-loop press-brake remediation, 3D fold collision simulation, and chiral LH/RH nesting in RotaryCAM v1.8 (click to zoom)")

## 1. Fail-Closed Bend Pull-Zone Remediation and Dual-Dimple Slots

When a punch drives 4 mm to 6 mm steel into a V-die, the sheet draws across the die shoulder outside the bend allowance core. Bolt holes and obround slots inside that pull zone egg out during forming, ruining fit-up, while plasma or fiber laser pierces inside the bend heat-affected zone (HAZ) leave micro-notches that crack under tension.

RotaryCAM v1.8's remediation kernel plans post-bend pilot dimples and clocks pierces clear of the bend HAZ only when all four fail-closed gates pass:

1. **Pull-zone bounds:** Geometry lies strictly outside `[-0.5 * BA, +0.5 * BA]` and inside `[0.5 * BA, 0.5 * BA + 2 * t + R_die]`.
2. **Not a tear-stop:** Intentional bend-end tear-stop holes are never converted.
3. **Not a bend relief:** Corner bend reliefs remain untouched.
4. **No user lock:** User-locked features are never modified automatically.

```text
  Bend Centerline
         |
   |<-- BA -->|
   +----------+--------------------+
   | Bend     | Outer Pull Zone    |  Safe Flat Zone
   | Core     | [0.5*BA ..         |  (Full Cut Allowed)
   | (Block)  |  0.5*BA+2t+R_die]  |
   +----------+--------------------+
   ^          ^                    ^
-0.5*BA   +0.5*BA            +0.5*BA + 2*t + R_die
```

In the remediation kernel, obround slots are never collapsed to a single center punch: they plan **dual end-arc dimples** at the exact arc centers plus a centerline witness scribe (`MILL SLOT w x L`). Today, this Rust kernel runs inside RotaryCAM's read-only session diagnostics and fuzz audit pass (checking feature center distance to the bend line, with tear-stop, relief, and user-lock exemptions supported at the kernel level), while the web UI's remediation endpoint runs a fast `2.5 * t` clearance check. Wiring direct pilot-dimple and scribe emission into compiled G-code and the Press-Brake Setup Sheet PDF is the next integration step.

## 2. Roll-Shoulder Kinematics and Multi-Sample SAT Collision Detection

Simple bend previewers pivot flanges around a stationary hinge point, which mispredicts die contact and collision timing on tight return flanges. RotaryCAM's 3D fold kernel runs in right-handed press-brake machine-world coordinates `(X_rear, Y_up, Z_bed)`. As the bend angle advances through `alpha_m` in `[0, alpha_target]`, sheet contact rolls over the V-die shoulders (default `R_shoulder = 2.0 mm` in the Rust kernel, `2.5 mm` in the web UI defaults) and shifts the bend apex vertically:

```text
Delta_Y_apex(alpha_m) = R_shoulder * (sec(alpha_m / 2) - 1)
                      + (V / 2 - R_shoulder * tan(alpha_m / 2)) * tan(alpha_m / 2)
```

On a `V = 48 mm` die (`8t` opening for 6 mm steel) with `R_shoulder = 2.0 mm` at 90 degrees (`alpha_m / 2 = 45 deg`), the apex translates `22.83 mm` vertically relative to the shoulder tangent. Modeling that roll-shoulder sweep keeps flange paths physically seated on the die shoulders throughout the stroke.

Discrete multi-sample static 15-axis oriented bounding box (OBB) Separating Axis Theorem (SAT) checks (6 angular samples per bend step in the session audit pass) catch four classic brake hazards:

| Hazard | Kernel Check | Shop-Floor Consequence Avoided |
|---|---|---|
| Tooling Interference | Return flange vs. upper punch, lower V-die, gooseneck beam | Bent tooling, crushed return flanges |
| Backgauge Collision | Rear sweep under `Stationary` or `RetractAtPinch` policy | Smashed backgauge fingers, lost X calibration |
| C-Frame Throat Wall | Rear flange clearance against `X > D_throat - 2.0 mm` (`400.0 mm` throat, `2.0 mm` margin) | Deep-flange impact against brake side frame |
| Front Sheet-Whip | Unsupported front flange vertical sweep above limit (`200.0 mm` kernel default; `600.0 mm` web UI/MCP default) | Operator safety hazard and part sag |

> **Catch stretched bolt holes and gooseneck crashes before the first pierce fires.** RotaryCAM runs 100% offline on your shop computer, pairing plasma and fiber laser nesting with real V-die kinematics and Press-Brake Setup Sheets. [Download the Free Trial](../../download/thanks.html)

## 3. Proper SO(3) Operator Handling Cues and Sub-0.15 ms WASM Scrubbing

Knowing bend angles is only half the job: operators also need unambiguous part handling between hits. In physical space, you flip a plate upside down or spin it 180 degrees in yaw, never mirror solid steel.

Every bend step in the fold kernel stores an explicit `PartHandlingPose` representing a proper rigid-body rotation in `D_2 subset SO(3)` with `det(R) = +1`. Improper reflections are forbidden, so part handedness never drifts silently. Between hits, the kernel computes explicit `FlipUpsideDown` and `Spin180Yaw` transition cues while auto-sequence search evaluates collision-free bend orders. Today, the Press-Brake Setup Sheet PDF prints a flip banner whenever consecutive bends alternate between `UP` and `DN`, while wiring the full `FlipUpsideDown` and `Spin180Yaw` cues into the PDF and 3D viewport is queued next.

To keep interactive scrubbing fast on shop laptops, a zero-JSON WASM linear-memory slab (`208 B` / `272 B` frame layout) computes packed `f32` 4x4 flange transform matrices and bit-packed SAT collision masks in under `0.15 ms/frame` with zero serialization or garbage-collection stalls, dispatching a frame event for the UI. In the current v1.8 preview, the fold scrubber drives live status telemetry against sample flange dimensions while live Three.js 3D folding flange mesh rendering is being connected to that event stream.

## 4. Grain-Locked Chiral LH/RH Nesting

Bent left-hand and right-hand brackets are physically chiral: bend direction (up vs. down), brushed cosmetic faces, and rolling-grain bend-crack resistance all depend on which side faces up. When a generic 2D nester mirrors a bent flat pattern to fit one more part, it silently turns a left-hand bracket into scrap. Production flat nesting in RotaryCAM already hard-locks `mirrored = false` on bent flat patterns so handedness can never be flipped silently.

To pack LH and RH brackets tighter without violating grain direction, our chiral pairing module filters pairwise interlocking clusters at relative angle `theta_B` by the rotation-transported valid grain intersection:

```text
G_cluster(theta_B) = G_A intersect ((G_B - theta_B) mod 360 deg)
```

Any cluster angle where `G_cluster(theta_B)` is empty is rejected immediately, and deterministic `K = min(N_LH, N_RH)` paired clusters are constructed alongside individual unpaired fallbacks so pairing can improve yield without ever degrading sheet count. Today, this grain-locked chiral pairing module runs standalone and in single-part diagnostics audits; production flat nesting uses the hybrid MILP solver on individual mirror-locked pieces (warm-started from Sparrow), with paired chiral cluster columns slated for direct integration next.

## 5. Shop-Floor Defaults, Runtime Diagnostics, and Headless MCP Checks

All ten press-brake, fold-simulation, and chiral-nesting preferences live behind the right-hand `⋮` User Preferences menu, and saving process settings records directly into the Parametric Timeline for full Undo and Redo. Note that the Rust kernel defaults (`2.0 mm` die shoulder radius, `200.0 mm` whip limit, pull-zone remediation off, chiral pairing on) differ slightly from the web UI and MCP defaults (`2.5 mm` die shoulder radius, `600.0 mm` whip limit, pull-zone remediation on, chiral pairing off), and every value can be overridden per machine in Preferences (`⋮`).

Three WASM-safe runtime diagnostics checks audit every session automatically and report into both the About diagnostics badge and exported IR traces:

- **Unremediated bend pull-zone features:** Flags non-exempt features sitting inside a bend pull zone that have not been remediated.
- **Bent-part mirror protection:** Catches any attempt to mirror a chiral bent flat pattern.
- **Unresolved 3D fold collisions:** Flags tooling, backgauge, or C-frame throat collisions that remain unresolved after fold evaluation.

For headless shop pipelines, `rotarycam-mcp` exposes `v18_press_brake_remediate`, a read-only heuristic pre-check that evaluates hole-to-bend distance (`2.5 * thickness`) and flange length against the configured whip warning threshold and C-frame throat depth. Dedicated press-brake fuzz testing exercises the Rust remediation, 3D SAT fold, and chiral kernels continuously, alongside browser E2E checks verifying the web UI controls, fold scrubber, and baseline G-code output.

**Shop-floor takeaway:** Set your press brake's real throat depth, die shoulder radius, whip threshold, and backgauge retract policy once in User Preferences (`⋮`) so RotaryCAM's diagnostics badge and MCP pre-checks catch tight-flange hazards before you burn plate.

## Test RotaryCAM Offline on Your Own Bent STEP Brackets and DXF Nests

Load your own bent STEP brackets, LH/RH pairs, and plasma or fiber laser cut charts into RotaryCAM offline to verify pull-zone clearance checks, 3D V-die kinematics, and mirror-locked flat nests directly on your shop workstation. [Download the Free Trial](../../download/thanks.html)
