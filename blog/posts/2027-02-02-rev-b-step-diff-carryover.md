---
title: "Rev-B STEP Revision Diff & Surgical CAM Carry-Over"
date: 2027-02-02
slug: rev-b-step-diff-carryover
description: "How RotaryCAM v1.2 matches 3D B-Rep solids across CAD revisions when face IDs renumber and assemblies rotate, carries over pierce and tab overrides safely, and cuts only the changed parts."
tags: [v1.2, rotary, nesting, plasma-physics, piping]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Stop Re-Programming Every Part When Rev-B Drops"
cta_text: "Try RotaryCAM offline on your own STEP weldments and DXF plates. Keep your pierce overrides, cut only what changed, and ship faster."
image: /blog/assets/rev-b-step-diff-carryover-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every custom weldment shop knows the dread of an email titled: *Updated STEP attached (Rev-B).*

Picture a real Tuesday afternoon. You just spent 45 minutes dialing in an 18-part steel frame: 6 mm mild steel gussets, 50 x 50 x 3 mm HSS uprights, and 3 mm 304 stainless mounting brackets. You placed custom pierce points inside tight corners so the plasma torch does not blow out a finished edge, added micro-tabs on drop-prone brackets, turned on witness scribes, flipped a stationary flange on a bent cover plate, and quarantined a dozen M12 bolts out of the cut list. Half the tubes are already sitting on a pallet.

Then Rev-B arrives. The engineer moved two 10 mm bolt holes on one gusset, added a 14 mm clearance bore, and lengthened one upright from 1,000 mm to 1,200 mm.

In conventional CAM, importing Rev-B wipes the slate clean. Every pierce override, micro-tab, scribe callout, kerf side, and bend K-factor across all 18 parts disappears. Worse, you have to compare two assemblies by eye so you do not burn half a sheet of 6 mm plate re-cutting brackets you already cut.

In RotaryCAM v1.2, **Rev-B Safe Re-Import** lets you open **Upload Rev-B STEP** from the top-right `...` Shop Actions menu, drop the new `.step` file into the import modal, and click **Preview Rev-B Diff** without disturbing your active job. RotaryCAM diffs the 3D B-Rep geometry against Rev-A, carries over every valid CAM override surgically, highlights only the changed parts in 3D, and exports a **Cut Delta Parts Only (.zip)** packet while leaving the rest of the job intact.

![Three-panel technical overview of Rev-B STEP Revision Diff & Surgical CAM Carry-Over](../assets/rev-b-step-diff-carryover-overview.png "Rev-B STEP Revision Diff & Surgical CAM Carry-Over (click to zoom)")

## Why Naive STEP Diffing Fails on Real CAD Exports

Export the same SolidWorks, Fusion 360, or Inventor assembly twice after editing one fillet, and almost every `ADVANCED_FACE` and `MANIFOLD_SOLID_BREP` ID shifts. Body names break too when engineers rename subassemblies, rotate a frame, or shift the origin by 250 mm. Real weldments add three extra traps that fool bounding-box matchers:

- **Mirrored LH/RH twins:** Left-hand and right-hand gussets share identical volume, area, and principal inertia. Cross-binding them puts the pierce on the wrong side.
- **Symmetric plates with small edits:** On a 300 x 150 mm plate, the top and bottom planes hold over 85% of the surface area and look identical under a 180-degree flip.
- **Lengthened tubes:** Stretching a 1,000 mm upright to 1,200 mm shifts every far-end hole and miter by 200 mm in raw coordinates, even though those features never changed relative to the far end.

Reliable Rev-B matching has to work purely on 3D geometry and physical stock properties, invariant to rigid 3D motion and face-ID renumbering.

## The Three-Stage B-Rep Revision Diff Pipeline

Opening **Upload Rev-B STEP** and clicking **Preview Rev-B Diff** runs a read-only preview first (zero mutation to your active session) driven by a three-stage matcher:

```text
Rev-A Solids + Rev-B Solids
  |
  v
[1. Hard Guards] -> Pure rigid rotation/translation only (no mirror flips)
                    + same stock family
  |
  v
[2. Tier 1: Exact Match] -> Exact 1-to-1 face match (<= 0.15 mm contours,
                            scaled face-center check) -> Unchanged
                            (elevated to Modified if CAD alloy changed)
  |
  v (unmatched)
[3. Tier 2: Partial Alignment] -> Canonical stock poses + 50/50 weighted wall
                                  overlap & feature-center proximity
                                  + rigid rotation refinement + SO3brep
                                  fingerprints + optimal global pairing
                               -> Modified / Added / Deleted
```

### Hard Guards and Tier 1 Exact Congruence

Every candidate alignment is restricted to a proper rigid 3D rotation and translation (never a mirror flip), paired with left/right handedness checks from hardware triage so LH/RH twins never cross-bind. Cross-family matches (such as a round tube matching a flat plate) are blocked unless explicitly pinned.

Tier 1 searches for strictly unchanged solids using principal-axis orientation frames and dominant face anchors, then verifies an exact 1-to-1 face match across the solid: identical face count, identical loop/wire count per face (catching new inner cutouts inside a planar face), per-face center residual within `min(0.15 mm, 0.1% of part diagonal)` (tightening automatically on small brackets under `150 mm` so tiny features cannot slip through), area ratio within `0.5%`, and worst-case edge-to-edge contour deviation within `0.15 mm`.

One shop-floor rule overrides geometry alone: if a plate matches within those geometric limits but the CAD alloy changed from mild steel to 304 stainless, RotaryCAM elevates it to **Modified (Material Changed)** so it lands in your delta cut packet.

### Tier 2: Partial Alignment, Weighted Wall Scoring, and `SO3brep` Fingerprints

Unmatched solids enter Tier 2 to pair modified parts. RotaryCAM generates candidate poses from the canonical stock frame (90-degree in-plane rotations for plates, roll symmetries and end-for-end flips for tubes) and scores each pose with a **50/50 blend** of:

- **3D face-area overlap** with a `3x` weight on inward curved faces and minor wall faces under `20%` of the largest face's area (so plate edges, pockets, and bore walls outweigh the large top and bottom faces and stop a 300 x 150 mm notched plate from flipping 180 degrees).
- **3D feature-centroid chamfer proximity** measuring how closely cutout and feature centers line up in 3D space.

The winning pose is refined with **Horn's closed-form unit-quaternion rotation fit** using a lightweight, self-contained 4x4 eigensolver with zero external math-library dependencies (WASM-safe, fast offline, and guaranteed to stay a pure rotation with no mirror flip). Candidate pairs are then scored on partial face-area overlap, shape similarity from RotaryCAM's pose-invariant `SO3brep` 3D geometry fingerprints, stock cross-section proximity, and light metadata hints, and assigned globally with a deterministic optimal-assignment solver (Hungarian algorithm) so every Rev-A solid maps to its best Rev-B match.

> **Stop losing an hour of CAM setup every time a customer sends Rev-B.** Test RotaryCAM offline on your own STEP weldments and DXF plates to see automatic feature recognition, plasma-safe lead-ins, and shop travelers in action. [Download the Free Trial](../../download/thanks.html)

## Pre-Diff Unfolding and Dual-End Rotary Anchoring

Before comparing cut contours, RotaryCAM aligns two common fabrication cases:

1. **Unfolded sheet metal and bent tubes:** Using the 3D Rev-A-to-Rev-B face map from Stage 1, RotaryCAM carries over the stationary flange mapping (`stationary_face_id`) onto the Rev-B unfold configuration and re-unfolds the part (or regenerates bent-tube relief slots) *before* comparing 2D contours, while checking flange-face match coverage for the carry-over audit report.
2. **Lengthened rotary tubes:** Feature matching evaluates both start-end and far-end axial shifts (comparing features anchored to the zero end as well as shifted by the length change `L_B - L_A`). When an upright grows from 1,000 mm to 1,200 mm, the 45-degree miter and bolt holes near the far end stay **Unchanged** and keep their overrides.

## Surgical, Fail-Closed CAM Carry-Over

Matched contours pass through a fail-closed carry-over matrix covering **21** per-feature G-code override maps, SmartCAM overrides, hardware-triage tags, and bend settings:

| Override Category | Solid Unchanged | Solid Modified, Feature Unchanged | Solid Modified, Feature Modified | Added / Deleted |
| :--- | :--- | :--- | :--- | :--- |
| **Manual pierce points** | Carry over | Re-project onto Rev-B path (keep only if <= 0.20 mm) | **Drop (fail closed)** + warning | Drop / Default |
| **Micro-tabs** | Carry over | Re-key directly as-is onto matched Rev-B feature | **Drop (fail closed)** + warning | Drop / Default |
| **Protected edge spans** | Carry over | Re-project midpoint (<= 0.20 mm) and remap `[u_start, u_end]` arc span | **Drop (fail closed)** + warning | Drop / Default |
| **Process flags** (kerf, feed, zero-bevel, scribe, loops) | Carry over | Carry over | Carry over intent flags with warning | Drop / Default |
| **Hardware & material** | Carry over (`HW#` kept) | Keep user overrides unless CAD alloy changed | N/A | Fresh triage |
| **Pack quantities** | Carry over | Carry over | N/A | Qty 1 / Prune |

The safety rule is strict: **a modified feature never silently inherits a stale manual pierce or micro-tab coordinate.** If a hole shifts by 4 mm or a slot shrinks, RotaryCAM drops the old pierce and tab positions, logs an explicit warning, and computes a clean lead-in on the new contour. On unchanged features of a rotated Modified plate, pierce points re-project mathematically and only carry over if they land within `0.20 mm` of the Rev-B path.

## Cut Delta Parts Only and One-Click Undo

Click **Apply Rev-B** and three tools light up immediately:

1. **3D Delta Highlighting:** Toggle **Rev-B Delta** in the 3D Assembly Workspace toolbar (or click **Highlight Delta in 3D** in the left-pane banner) to ghost unchanged parts and highlight Modified parts in amber and Added parts in emerald (with matching contour highlights in single-part view).
2. **Non-Mutating Delta Export:** Click **Cut Delta Parts Only (.zip)** in the banner, or check **Cut Delta Parts Only (Modified + Added)** in the Export Whole BOM modal. RotaryCAM runs a one-off delta nest strictly for Modified and Added cuttable solids, filters press-brake bend sheets to delta parts only, and writes `<job>_RevB_DELTA.zip` with a Shop Traveler PDF labeled *"Delta Cut Packet - Rev-B Changes Only"*. Your full-assembly pack quantities and cached G-code remain untouched.
3. **Deterministic Timeline Undo/Redo:** Applying Rev-B records a single Rev-B import step on the Parametric Timeline and pins the Rev-B STEP file on disk by its SHA-256 fingerprint so cleanup routines never purge it. One click on **Undo** restores Rev-A's geometry, 3D meshes, and toolpaths down to the last byte, even after a full restart.

## Ready to Test RotaryCAM on Your Own Weldments?

Rev-B Safe Re-Import is built for fabrication shops where drawings change after steel is already on the table. While v1.2 is on the way, you can test RotaryCAM offline today on your own STEP weldments, rotary tubes, and flat DXF plates, with zero cloud lock-in and full G-code simulation.

[Download the Free Trial](../../download/thanks.html)
