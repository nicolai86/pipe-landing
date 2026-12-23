---
title: "Rotation-Proof STEP Recognition: Inside FOVNet v2 and SO3brep"
date: 2027-06-19
slug: fovnet-v2-retraining
description: "How RotaryCAM v1.6 recognizes rotated and tilted STEP structural parts offline without manual CAD prep, using orientation-independent B-Rep geometry and safe OOD fallback."
tags: [v1.6, rotary, bevel, plasma-physics, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/fovnet-v2-retraining-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Drop Any Rotated STEP File Straight onto the Table"
cta_text: "Test offline STEP B-Rep recognition, rotary tube nesting, and cut simulation on your own structural parts before you strike an arc."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Drop a multi-body STEP assembly from SolidWorks, Tekla, or Inventor onto a CNC CAM table, and almost none of the parts arrive aligned to the world X-axis. A sloped stair stringer made from 150x75x6 mm C-channel sits pitched at 37 degrees. A conveyor truss brace cut from 25x25x2 mm HSS tubing rolls off-axis in two planes. A 16 mm gusset plate carries a 45-degree V-bevel weld prep facing diagonally into space.

Traditional CAD classifiers normalize parts using an axis-aligned bounding box (AABB) or 2D orthographic snapshots. The moment a part rotates off the world axes, those shortcuts quietly fail. A tilted C-channel gets tagged as flat plate, or a thin-wall tube loses its inner-wall thickness signature. Operators end up manually rotating solids in CAD, overriding profile types by hand, or catching a bad rotary setup only after burning $180 of structural steel.

In RotaryCAM v1.6, we expanded the shop-floor dataset and upgraded the B-Rep stock-profile recognition stack to **SO3brep** (shipped in the `FOVW` v3 binary format alongside legacy v1/v2 EGAT support, with v4 planned for v2.0). Stock profile classification and out-of-distribution (OOD) safety now behave consistently at any 3D orientation, executing 100% offline in RotaryCAM's native Rust engine (backed by a WASM-compatible math core) at under `1e-5` numerical parity with training.

![Three-panel engineering diagram comparing world-axis AABB distortion on a tilted structural part against rotation-invariant surface-area scaling with per-face local reference frames and bidirectional hemisphere raycasting across opposing flanges.](../assets/fovnet-v2-retraining-overview.png "Rotation-invariant B-Rep feature extraction, SO3brep local frame transport, and offline Rust inference (click to zoom)")

## 1. Why World-Axis Bounding Boxes Fail on Rotated Assemblies

If a CAM recognizer scales a solid by its world-AABB diagonal, rotating a 1,000 x 1,000 mm square gusset plate by 45 degrees inflates its bounding-box diagonal by 1.41x. Pitch a 1.5 m stick of 50x50x4 mm HSS tubing by 45 degrees, and its cross-axis bounding-box extents blow out from 50 mm to over 1,096 mm. Every downstream scale ratio and raycast limit shifts with the angle of the part in the assembly.

```text
World-AABB (Tilts with Part)       SO3brep Local Frame (Rotation-Invariant)
+-----------------------+              n (face normal)
|       /=======/       |              ^   tangent v
|      / C-chan/        |              |  /
|     /=======/         |              +----> tangent u
+-----------------------+          Anchored to each face and true surface area
Box extents shift with tilt
```

RotaryCAM v1.6 removes world-axis dependence from the ground up:

- **True surface-area scaling:** Instead of measuring a part by its bounding box, RotaryCAM computes scale directly from the solid's analytical CAD surface area. Surface area never changes when a part tilts or rolls in an assembly, so raycast offsets and reach limits stay identical at every angle.
- **Per-face local coordinate frames:** Every CAD face gets its own right-handed coordinate frame anchored to the face's surface normal and tangent directions. Each face describes its surrounding geometry relative to itself rather than the world X, Y, and Z axes.
- **Bidirectional hemisphere raycasting and surface sampling:** From every face, RotaryCAM fires 72 outward rays and 72 inward rays (144 rays per face) across a hemisphere, paired with local surface-grid sampling weighted by true surface area. Wall thickness, webs, and internal cavities produce the same local signature whether the part sits flat at 0 degrees or pitched at 137 degrees.

## 2. Orientation-Independent Recognition on Real Structural Parts

Once each face carries orientation-independent local measurements, the recognizer passes geometric context from face to face across the solid's CAD topology. As information crosses from one face to a neighbor, directional cues rotate cleanly into the receiving face's local frame so world coordinates never leak into the prediction. The math core is completely self-contained, with zero heavy Python or ML framework runtimes required on the shop floor.

Two real fabrication geometry cases forced us to harden the geometry math beyond textbook networks:

1. **Concentric tube walls (round and rectangular HSS):** On hollow structural tubing, the inner and outer walls share the exact same center point. Standard directional math divides by zero distance between those centers and crashes or produces invalid outputs. RotaryCAM guards zero-length offsets, normalizes directional features without distorting their orientation, and handles self-face context cleanly so round and square tube walls stay rock-solid at any angle.
2. **Opposing parallel flanges and webs (I-beams and C-channels):** On open structural profiles like I-beams and C-channels, opposing parallel flanges do not share a direct topological CAD edge. `SO3brep` bridges those disconnected walls by combining 144-ray bidirectional hemisphere sensing with multi-hop message passing across the connecting web, so opposing flanges exchange wall thickness and spacing context directly. Meanwhile, heavy-plate weld-prep bevels (V, Y, X, and K bevels with narrow root lands) are extracted deterministically from exact CAD geometry rather than guessed by a neural network, paired with two-skin heavy-plate detection up to 75 mm.

> **Stop rotating STEP assemblies by hand before nesting.**
> Whether you cut coped C-channel on a rotary plasma chuck or 16 mm V-bevel plate on a fiber laser, RotaryCAM v1.6 classifies tilted assemblies on the first pass and protects your cut charts from bad automatic setups. [Download the Free Trial](../../download/thanks.html) to test your own STEP files offline.

## 3. Expanded Shop-Floor Dataset and OOD Safety

Architecture alone does not fix blind spots in training data. For v1.6, we expanded the training corpus across all 6 structural stock profile families (rectangular HSS, round HSS, C-channel, I-beam, L-angle, and flat plate), using multi-task supervision across 13 fabrication feature classes and 19 face-segmentation classes so the model learns richer structural geometry during training. In production, the neural model supplies the 6-class stock profile probabilities and out-of-distribution score to RotaryCAM's profile arbiter, while deterministic B-Rep geometry handles production CAM feature and weld-prep bevel extraction.

The expanded training data focused on two recurring shop-floor failure modes:

- **Structural open-profile cutouts:** Coped C-channels, rat-holed I-beam webs, and slotted L-angles where aggressive cutouts remove half the nominal profile.
- **Small-section, thin-wall HSS tubing:** Compact sections from 12.7 to 31.75 mm (0.5" x 0.5", 0.5" x 1.0", and 0.75" to 1.25" tubing with 1.24 to 2.11 mm / 0.049" to 0.083" walls) where tight internal cavities and thin walls previously tripped up coarser recognizers.

Just as important as accuracy is knowing when **not** to guess. Every checkpoint stores class-calibrated temperature scaling and Mahalanobis distance statistics over its learned part embedding. When a customer sends a cast bracket, a non-structural weldment, or a corrupted STEP body that sits outside the 6 trained structural families, RotaryCAM computes a high out-of-distribution distance (`ood_distance`). Inside RotaryCAM's rule-and-ML log-odds arbitration, that distance smoothly decays the neural network's fusion weight (using fixed decay parameters `d0 = 1.5` and `sigma = 1.0`) alongside deterministic physical vetoes. Instead of confidently assigning the wrong profile and loading the wrong rotary kinematics, RotaryCAM hands control safely back to geometric rules.

## 4. Guaranteed Training-to-Shop-Floor Parity, 100% Offline

Training a model in Python and running it inside a native C++ and Rust CAM engine creates a classic trap: subtle differences in surface normals, face ordering, or floating-point rounding can silently degrade accuracy on the shop floor.

To prevent drift, RotaryCAM enforces a 10-rule equivalence contract between the training pipeline and the offline production engine on every change:

| Parity Layer | How RotaryCAM Prevents Drift | Automated Verification |
|---|---|---|
| Raw CAD surfaces & normals | Training and the native C++ STEP reader evaluate raw CAD surfaces and face normals identically, preserving exact face-graph ordering before any spline splitting. | Under `1e-5` exact numerical parity across structural STEP fixtures. |
| Shared rotation math | A single code generator emits identical rotation and harmonic lookup tables to both Python training and the pure-Rust inference core, validated under deterministic CPU execution. | Global 3D rotation invariance under `1e-5`, unaffected by GPU floating-point quirks. |
| Exact parity vs. shop-floor speed | Automated gates verify exact analytical raycasting to under `1e-5` parity, while shop-floor imports default to fast BVH raycasting with analytical plane and cylinder hit refinement. | Thin and grazing curved-face BVH deltas are audited independently so speed never masks regressions. |
| Offline weights & WASM-ready core | Self-describing `FOVW` binary weights currently dispatch legacy v1/v2 (EGAT) and v3 (`SO3brep`) models offline, with v4 planned for v2.0 (v1.6 wires an off-by-default readiness toggle in preferences). | Pure-Rust inference core is verified for `wasm32` compatibility with zero native runtime leaks. |

On the shop floor, `SO3brep` executes 100% offline inside RotaryCAM's native STEP worker engine for sub-second stock profile arbitration: zero Python install, zero GPU requirement, and zero cloud uploads of customer STEP files.

## Try RotaryCAM Offline on Your Own STEP Assemblies

Grab a rotated structural assembly, a coped C-channel, or a beveled plate STEP file from your job queue and run it through RotaryCAM offline. Verify the profile recognition, 3D cut simulation, and G-code before you touch a torch.

[Download the Free Trial](../../download/thanks.html)
