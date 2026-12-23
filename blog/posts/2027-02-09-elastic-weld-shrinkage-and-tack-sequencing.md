---
title: "Predicting Elastic Weld Distortion and Sequencing Frames Before You Strike an Arc"
date: 2027-02-09
slug: elastic-weld-shrinkage-and-tack-sequencing
description: "How RotaryCAM v1.2 combines a pure-Rust 12-DOF elastic frame solver, unilateral cold fit-up contact checks, pre-cambered egg-crate jigs, and Phase A/B weld sequencing to stop post-weld bow and twist."
tags: [v1.2, weldments, rotary, structural, plasma-physics]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Predict Weld Distortion Before You Cut"
cta_text: "Test RotaryCAM offline on your own STEP frames with pre-cambered jigs and Phase A/B Fit-Up Packets."
image: /blog/assets/elastic-weld-shrinkage-and-tack-sequencing-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

You cut a 2.4 m x 1.2 m trailer chassis out of 50x50x3 mm (2" x 2" x 0.120") square tubing on your rotary plasma table. Every saddle and miter fits tight on the fixture table. You clamp the perimeter rails flat, tack the corners, run full fillets around the cross-members, and let the frame cool.

Then you pop the clamps. The front rail springs 4.5 mm out of plane, and the diagonal is out by 6 mm. A clean morning of CNC cutting turns into two hours with a rosebud torch and a port-a-power trying to pull a $600 frame back into tolerance.

Adding 0.5 mm of 1D length compensation fixes axial pull, but it misses what actually warps closed tubular frames: angular pull from bevels and plasma kerf taper, weld-to-centroid eccentricity, open-section twist on angle iron and C-channel, and the order in which joints stiffen during weld-out.

In RotaryCAM v1.2 (Pro Shop tier), we are pairing our rigid-body cut-length closure with a 100% offline, pure-Rust structural distortion and weld-sequencing engine. It is not a slow, code-certified 3D transient thermo-elasto-plastic FEA suite. Instead, it gives you a fast, deterministic **Relative Elastic Shrinkage Index**, pre-cambered egg-crate jigs, post-solve dry fit-up collision checks, and a welder-ready Phase A / Phase B Fit-Up Packet in milliseconds.

![Three-panel technical overview of Predicting Elastic Weld Distortion and Sequencing Frames Before You Strike an Arc](../assets/elastic-weld-shrinkage-and-tack-sequencing-overview.png "Predicting Elastic Weld Distortion and Sequencing Frames Before You Strike an Arc (click to zoom)")

## From 1D Shrinkage to 12-DOF Elastic Frame Compliance

A tubular weldment does not shrink like independent rigid sticks. When a fillet cools on one side of a 3 mm tube wall, it pulls eccentrically against the frame and clamps holding it down.

RotaryCAM v1.2 builds a subdivided 12-DOF Timoshenko beam model directly from your CAD assembly:

- **True section mechanics:** Straight tubes, bent-tube spines, rounded-corner rectangular and square tubing, flat bars, and open profiles (angle iron, C-channel, and I-beams) use exact section properties. Asymmetric angle iron rotates into its principal axes, and both angle iron and C-channel track their shear-center offset so eccentric weld loads predict realistic twist (while doubly symmetric I-beams stay aligned on their section axes).
- **Local Joint Flexibility (LJF):** A branch welded to a thin hollow chord wall flexes locally before the chord bends. We apply CIDECT / API RP 2A chord-wall springs and flag thin-wall shell regimes (`D/t > 40` round, `b/t > 35` box).
- **Chamfer-gated angular pull and plasma kerf taper:** Through-thickness eccentricity uses actual weld-prep bevels plus active ISO 9013 plasma edge taper. Raw 4-axis saddle obliquity is never miscounted as a V-groove.
- **Satoh/Ueda restraint spring-back:** Solves clamped equilibrium first, then releases jig stiffness to predict the spring-back jump when clamps come off.

```text
CAD Assembly (STEP / 3D Frame Designer)
   |
   v
[Elastic Distortion & Dry-Fit Solver]  (< 25 ms p95)
   |-- Pairs rigid-body cut-length closure with 12-DOF Timoshenko spring-back
   |-- Extracts residual camber curves for pre-arched egg-crate jigs
   |-- Runs post-solve unilateral contact dry-fit check for miter/saddle clash
   |
   +--> [Pre-Cambered Egg-Crate Welding Jigs]
   |       Pre-arches cold tube cradles so the welded frame pulls flat;
   |       verifies post-weld extraction against the sprung-back shape
   |
   +--> [Shop Fit-Up Packet v2 (PDF + Interactive 3D Tablet)]
           Phase A (Fit-Up & Tack) + Phase B (Weld-Out Sequencing)
           Dihedral-integrated oblique saddle passes + Alloy QA gates
```

## Pre-Cambered Jigs and Catching Impossible Dry Fit-Ups

Knowing a rail will bow 4 mm downward is only half the job. You also need to hold parts in the pre-arched position without creating an impossible cold fit-up.

### Residual-Only Pre-Camber for Egg-Crate Jigs
To keep the fixture from pulling parts out of alignment, RotaryCAM subtracts rigid-body motion from the elastic spring-back shape to isolate a smooth residual camber curve (cubic Hermite profile) along each member. Egg-crate welding jigs pre-arch both vertical cradle floors and lateral notch walls to that residual curve so the frame pulls flat after welding without double-counting the rigid pre-weld poses. At the same time, RotaryCAM checks post-weld extraction clearance against the sprung-back frame so finished weldments never lock inside the fixture.

### Post-Solve Dry Fit-Up Contact Checks
Aggressive shrinkage compensation has a classic trap: shortening or pre-tilting a cross-member so it lands on nominal after welding can cause mitered heels to rock, pinch, or clash during dry assembly.

After computing compensated cut lengths, v1.2 runs a post-solve dry-fit check using a unilateral perimeter contact and 3D Coulomb friction SOCP solver. Critical miters, saddles, and T-joints use up to 4 perimeter contact pads (capped at 96 pads across large frames to stay under 15 ms native). Before a torch ever pierces steel, RotaryCAM checks whether compensated bars close cleanly dry and flags a cold fit-up interference warning listing the exact colliding perimeter pad IDs (such as `{joint_id}_p0` through `{joint_id}_p3`).

> **Stop fighting bowed frames on the welding table.** RotaryCAM v1.2 turns CAD assemblies into compensated cut files, pre-cambered egg-crate jigs, and dry-fit checks before you ever load a stick of tubing. [Download the Free Trial](../../download/thanks.html) and run it offline on your own shop parts.

## Phase A (Fit-Up & Tack) vs. Phase B (Full Weld-Out) Sequencing

Every experienced fabricator splits a frame build into two distinct phases:

1. **Phase A (Fit-Up & Tack):** Physical insertion order so parts do not deadlock, followed by balanced tack placement that locks the frame square at 20% of full joint stiffness.
2. **Phase B (Full Weld-Out):** The order and pass strategy in which you solidify each joint from 20% tacked stiffness to 100% full-weld stiffness while managing cumulative bow, twist, and heat clustering.

Testing dozens of weld-out sequences with a naive FEM loop is slow because every solidified joint changes global frame stiffness. Instead, RotaryCAM v1.2 factors the tacked frame once, projects compliance onto the joint interfaces (`G^(0) = B (K^(0))^-1 B^T`), and applies exact **Rank-6 Woodbury** 6x6 updates as each joint solidifies. That matches full re-factorization to `1e-11` while staying under 15 ms p95.

A swap-based Discrete Particle Swarm Optimizer (DPSO) then optimizes the global weld-out sequence:

- **Global joint weld-out order:** Searches joint permutations (for frames up to 32 active joints / 384 free DOFs, with a fast geometric fallback on larger frames) to balance peak displacement, angular twist, heat clustering, and torch repositioning.
- **Profile-driven pass strategies:** Pairs that global order with 4-quadrant segmented passes on closed tubes (splitting round and rectangular seams into heel, side A, side B, and toe arcs in opposite-quadrant order with alternating forward/reverse sub-arcs to cancel bending moments) and center-out passes on open or flat sections.
- **Strict safety guarantees:** Particle `#0` starts from a farthest-joint greedy baseline with strict monotonicity (never worse than baseline) and orientation-independent seeding, guaranteeing your weld order stays identical no matter how the CAD model is rotated.

## Oblique Saddle Volumes, Multi-Pass Schedules, and Plasma-to-Weld QA Gates

A 45-degree lateral branch coping onto a round or square chord does not have a single weld size. As you walk around the seam, the local dihedral angle sweeps continuously from a tight 45-degree acute heel to a 90-degree side to a wide 135-degree obtuse toe.

RotaryCAM v1.2 integrates the exact local dihedral angle along the real 3D B-Rep contour (including bent-tube spines and geodesic I-beam unwraps):

- **Acute heel (30 to 60 deg):** Computes the isosceles fillet cross-section, subtracts unfused root Z-loss per AWS D1.1, flags acute Z-loss below 45 deg, and warns when the root becomes inaccessible below 30 deg.
- **Obtuse toe (120 to 165 deg):** Blends smoothly into a radial-cut open-V groove volume plus kerf-taper allowance.
- **Adaptive thin-wall sizing and multi-pass layers:** Replaces oversized 3 mm default fillet floors on 1.2 to 1.6 mm tubing with wall-scaled legs, then generates root, fill, and cap pass counts across 6 unified alloy presets (mild steel, 4130 chromoly, 304 and 316 stainless, and 5xxx/6xxx aluminum), complete with stainless interpass ceilings (150 C) and 4130 chromoly preheat callouts (150 C minimum preheat and 260 C max interpass for walls >= 3 mm).

| Capability | RotaryCAM v1.1 (Rigid Fit-Up) | RotaryCAM v1.2 (Elastic + Weld Sequencing) |
| :--- | :--- | :--- |
| **Frame Mechanics** | Rigid-body joint springs + 1D Blodgett shrinkage | Rigid-body cut-length closure paired with 12-DOF Timoshenko spring-back, open-section twist, CIDECT LJF, Satoh/Ueda clamp release |
| **Cold Fit-Up Check** | Bilateral fit-up springs (can mask rocking or overlap) | Post-solve unilateral perimeter contact + 3D friction SOCP dry-fit check (up to 96 pads) |
| **Egg-Crate Jigs** | Dual-pose envelope (can clip upward pre-camber) | Residual pre-arched camber on cold cradle floor + lateral walls; post-weld extraction check |
| **Weld Sequencing** | Phase A insertion and tack plan only | Phase A + Rank-6 Woodbury DPSO Phase B joint order, profile-driven pass arrows, and 4-quadrant tube arcs |
| **Saddle Volume & Alloys** | Single perimeter estimate, hardcoded Mild Steel | Continuous B-Rep dihedral integration with AWS D1.1 Z-loss, multi-pass schedules, 6 alloys |

Finally, Fit-Up Packet v2 puts plasma-to-weld QA gates directly on the printable PDF and interactive 3D tablet view: air/N2/F5 plasma nitride-oxide grind gates, MIG CTWD tack-over-weld heat-spike reminders, mirrored-part handedness checks, and hot-dip galvanizing seal/vent checks. Operators can inspect the magnified 3D distortion overlay, step through Phase B direction arrows, and check off QA gates offline at the welding table.

## Try RotaryCAM Offline on Your Own Frames

Everything in RotaryCAM runs locally with no cloud queues or internet lock-in. Load one of your own multi-tube STEP assemblies (or 3D Frame Designer weldments) and go from CAD to cut-ready G-code, egg-crate jigs, and a shop-floor Fit-Up Packet in minutes.

[Download the Free Trial](../../download/thanks.html)
