---
title: "Non-Destructive Weldment Synthesis: Mixed Finishes, ECO Rebinding, and Verified Impact Diffs"
date: 2027-06-15
slug: weldment-synthesis-dag-overlay
description: "How RotaryCAM v1.6 adds mixed-finish clearance lowering, geometry-based ECO override rebinding, and 6-stage impact diffs to offline weldment synthesis."
tags: [v1.6, rotary, plasma-physics, weldments, galvanizing, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/weldment-synthesis-dag-overlay-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Catch Galvanizing Traps and Bad Edits Before Cutting"
cta_text: "Test RotaryCAM offline on your own STEP weldments. Inspect coated slot clearances, galvanizing warnings, and pre-apply impact diffs in seconds."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Real fabrication jobs rarely share one finish across the whole frame, and almost never stay frozen at Revision A. Picture a 40-member structural skid: 100x50x6 mm hot-dip galvanized (HDG) main stringers, duplex (HDG plus powder coat) guardrails, and 8 mm pre-coated bolt-on gussets. Two days before cutting, Revision B arrives from CAD. Solid IDs are renumbered, a rectangular HSS member is rolled 90 degrees, wall thickness bumps from 5 mm to 6 mm, and a welded end cap is added to a vertical post.

In traditional CAM, a revision like that turns into hours of manual rework. Coated tabs bind inside bare-sized plasma slots. That new welded cap traps air inside a dipped post, creating an ASTM A385 hazard at the galvanizer. Manual joint settings are easy to lose when CAD IDs shuffle, and tweaking one parameter leaves you guessing which members and warnings actually changed.

RotaryCAM v1.6 tackles these problems inside our 100% offline, pure-Rust weldment synthesis engine (with zero OCCT runtime dependency), pairing our non-destructive 4-stage execution pipeline with a new 6-stage synthesis receipt graph.

![Three-panel engineering diagram showing mixed-finish clearance lowering, geometry-based ECO override rebinding across CAD revisions, and 6-stage synthesis receipts with pre-apply impact diffs](../assets/weldment-synthesis-dag-overlay-overview.png "Mixed-finish allowances, geometry-based ECO rebinding, and 6-stage synthesis receipts in v1.6 (click to zoom)")

## 1. Non-Destructive Pipeline and Two-Tier Finish Modeling

RotaryCAM keeps its 4-stage non-destructive weldment pipeline with 1-click lossless revert back to base solids:

```text
Stage 1  Stock Topology          Splices and bend-and-fold tube origami
Stage 2  Dimensional Closure     Tolerance solver and Blodgett weld shrinkage
Stage 3  Joinery & Details       Snipes, weld-access scallops, end caps, ASTM A385 vents
Stage 4  Downstream Deliverables Welding jig plates and Fit-Up Packet output
```

In the current web app, the finish selector still operates at the assembly level (Bare/Paint, Powder Coat, or Hot-Dip Galvanized), and changing it invalidates from Joinery & Details onward (Stage 3+) without disturbing Stage 2 dimensional closure. When specific joints need zero weld shrinkage or custom root gaps in Stage 2, operators can apply manual per-joint shrinkage and root-gap overrides directly on the tolerance solver.

Alongside that 4-stage execution pipeline, v1.6 introduces a separate **6-stage synthesis receipt graph** (`Contact Topology`, `Finish Intent Lowering`, `Joinery Synthesis`, `Sequence & Deadlock`, `Distortion & Shrinkage`, and `Traveler & Artifacts`). Inside its Finish Intent Lowering stage, RotaryCAM models mixed-finish jobs using a two-tier hierarchy: **member-level finish overrides** falling back to an **assembly default**:

- **Finish system:** Bare/Paint, Powder Coat, Hot-Dip Galvanized (HDG), or Duplex (HDG plus Powder Coat), plus an optional assembly-wide custom film thickness (`0` to `2000 um`).
- **Coating sequence:** Assemble before coating (welded before dipping) versus coat before assembly (pre-coated parts fitted afterward).
- **Masking policy:** Unmasked, standard mask before coat, grind back before welding with cold-galv touch-up, or high-temp stop-off masking.

## 2. Galvanizing Warnings and Post-Cap ASTM A385 Closure

Inside the Finish Intent Lowering receipt pass, RotaryCAM evaluates each direct joint pair against the job's coating sequence and masking policy and attaches clear advisory warnings to the read-only receipt node:

- **Mixed-dip finish across a welded joint:** Flags joining a hot-dip galvanized or duplex member to a bare or powder-coated member under an assemble-then-coat workflow.
- **Welding over unmasked galvanized steel:** Flags unmasked pre-galvanized steel scheduled for welding, where toxic zinc oxide fumes and weld porosity become a risk.
- **Standard masking before hot-dip galvanizing:** Flags standard paint or powder masking tape that fails during acid pickling and a 450 C molten-zinc bath.

Switching the masking policy to grind-back with cold-galv touch-up (or high-temp stop-off masking) clears the unmasked-galvanized warning in the receipt pass. Today, these checks surface as receipt warnings rather than hard cutting blocks, and the Fit-Up Packet continues to follow the three assembly-level finish modes.

Meanwhile, in Stage 3 (Joinery & Details), ASTM A385 vent-and-drain analysis runs **after** end-cap synthesis. Every synthesized flat cap plate and fold-over flap is treated as a sealed closure during trapped-cavity checks, so welded caps on galvanized tubes cannot slip past vent-and-drain inspection.

> **Stop chasing binding coated slots and trapped zinc cavities.** RotaryCAM runs 100% offline on your shop workstation, turning STEP weldments into clean plasma and fiber-laser G-code with ASTM A385 vent-and-drain checks built in. [Download the Free Trial](../../download/thanks.html)

## 3. Plasma-Calibrated Slot Allowances and Cut-Quality Floors

The Finish Intent Lowering receipt pass computes a **4-face slot allowance** with zero double-counting: `0.0 mm` for parts assembled before coating or masked prior to coating, and calibrated width allowances for unmasked pre-coated parts:

| Finish System | Film (um) | Edge Factor | Per-Side Drip (mm) | 4-Face Slot Allowance (mm) |
| :--- | :---: | :---: | :---: | :---: |
| Bare / Paint | 35 | 1.00 | 0.000 | **0.140** |
| Powder Coat | 70 | 1.25 | 0.000 | **0.350** |
| Hot-Dip Galvanized | 120 | 1.25 | 0.075 | **0.750** |
| Duplex (HDG + Powder) | 190 | 1.30 | 0.075 | **1.138** |

Today, these lowered 4-face slot allowances live on the finish receipt node rather than feeding directly into tab-and-slot or captive joinery configs automatically. Inside the tab-and-slot planner itself, you configure coating allowance directly alongside plasma kerf, bevel taper, mill tolerance, and slip clearance. On a 6.0 mm wall HSS tab mating into a 6.0 mm receiver cut with a 1.6 mm nominal plasma kerf and 3.0 deg bevel taper, ASTM A500/A36 mill tolerance adds `0.18 mm`, bottom-kerf taper loss adds `0.31 mm`, slip clearance adds `0.50 mm`, and a `0.75 mm` HDG coating allowance brings the slot to `7.74 mm` with a `2.50 mm` minimum corner relief radius (enforced whenever coating allowance reaches `0.50 mm` or more).

To keep features cuttable on real shop plasma tables, the joinery planner enforces explicit width and ligament floors:

- **Open end-cut recesses:** Notch width widens to at least `max(2.0 * kerf + 0.8 mm, tab_thickness + 0.70 mm)`, and the cheek ligament floor is `max(2.0 * receiver_wall, 6.0 mm)`.
- **Enclosed through-slots:** Slot width is clamped upward to at least `tab_thickness + 0.70 mm + coating_allowance`, and a candidate joint is blocked when effective slot width drops below `1.8 * kerf` (or when bottom kerf exceeds `60%` of effective tab thickness, or effective slot width falls below `60%` of receiver wall thickness).
- **Minimum remaining web ligament:** Enforced at `max(3.0 mm, 0.8 * receiver_wall, 1.75 * kerf)`.

When a candidate joint violates a cuttability floor, the planner marks that joint ineligible with a clear blocked reason (or emits a diagnostic warning for captive joinery) rather than silently producing an uncuttable feature.

## 4. Rotation- and Flip-Safe ECO Provenance Matching

When Revision B arrives from CAD, solid IDs often shuffle and members may be rotated, translated, or flipped end-for-end. To match joints across revisions without relying on fragile CAD names, v1.6 builds a geometry-based provenance signature that is **rigid-motion invariant** (immune to parts being moved, rotated, or flipped in CAD):

- **Exact profile-family pairing:** Requires both mating members to keep the same stock profile family (such as rectangular HSS to rectangular HSS, or flat plate to flat plate).
- **Quantized member fingerprint:** Buckets outer dimensions, wall thickness, and scaled member length (`length / 5.0`, including on flat plates) into `0.5 mm` increments inside a deterministic SHA-256 fingerprint.
- **Flip-safe contact station:** Records the folded axial contact position along the member in `[0, 25]` buckets, so flipping a member end-for-end yields the exact same station.
- **Local connectivity and axis alignment:** Tracks the combined incident neighbor count of both mating members and checks that the angle between member axes stays within a `0.15` dot-product tolerance.

Matching runs as a single-phase optimal one-to-one assignment over deterministic integer costs, with a maximum acceptable match cost (`2,500`), a hard reject ceiling (`1,000,000`), and a two-way safety margin (`150`) checked across both candidate rows and columns. In shop terms, if two symmetric frame corners or mirror-image joints score within that safety margin of each other, the matcher flags the joint as ambiguous instead of silently binding an override to the wrong corner. This provenance engine is built and verified inside the synthesis receipt layer today, laying the groundwork for future automated Revision B carryover banners in the web UI.

## 5. Fast Partial Recalculation and Pre-Apply Impact Diffs

When you adjust a finish policy or joinery setting on a 40-member frame, you want two things: fast turnaround on the parts that actually changed, and a clear before-and-after summary before committing anything to G-code.

RotaryCAM's 6-stage synthesis receipt graph (`Contact Topology`, `Finish Intent Lowering`, `Joinery Synthesis`, `Sequence & Deadlock`, `Distortion & Shrinkage`, and `Traveler & Artifacts`) gives every stage a deterministic node receipt hashed from lightweight quantized summary inputs (stock lengths quantized to `0.001 mm`, slot allowances quantized to `0.0001 mm`, and stage configuration). During evaluation, a bounded `4 MiB` temporary stage cache lets unchanged downstream stages short-circuit cleanly, while the receipt graph itself stays persisted with your session snapshot across reloads.

Before committing edits, RotaryCAM diffs the candidate receipt graph against the current state and surfaces a structured impact summary in the UI and MCP tooling. You immediately see:

- Which stages changed, stayed unchanged, or stopped early
- Which synthesis nodes were added, removed, or modified
- Which solid IDs are affected
- Which warnings were added or resolved, and whether the edit has material impact

Combined with 1-click lossless revert back to base solids, you can inspect the exact blast radius of any weldment change before cutting a single millimeter of steel.

## Test It on Your Own Weldments

Load a STEP weldment offline on your shop workstation to inspect coated slot sizing, ASTM A385 vent-and-drain checks, and 6-stage pre-apply impact diffs with 1-click revert. No cloud upload, no per-seat subscription, and no guesswork before you hit cycle start.

[Download the Free Trial](../../download/thanks.html)
