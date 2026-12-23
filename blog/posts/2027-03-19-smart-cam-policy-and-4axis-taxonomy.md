---
title: "Why CAM AI Should Flag Bad Tube Joints and Grinding Time, Not Rewrite Your Cut File"
date: 2027-03-19
slug: smart-cam-policy-and-4axis-taxonomy
description: "How RotaryCAM v1.3 separates A1 to A6 mate fit-up checks, strictly isolated pure-Rust advisory hints, and 4-axis bevel heel volume scoring so automation never silently rewrites your G-code."
tags: [v1.3, rotary, plasma-physics, bevel, weldments]
author: "Raphael Randschau"
image: /blog/assets/smart-cam-policy-and-4axis-taxonomy-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Test RotaryCAM on Your Own Tube & Sheet Assemblies"
cta_text: "Import your STEP or DXF weldments offline and inspect every cut, miter, and kerf offset before you strike an arc."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Smart CAM automation feels great right up until it quietly alters a miter or widens a slot on a 6 mm (1/4 in) HSS frame headed for weld inspection.

On the shop floor, the same three failures repeat every week. An imported STEP weldment has an ambiguous saddle or off-angle gusset, and an auto-compensation rule mutates the path on a bad guess. A 45-degree tab-and-slot joint passes a 2D clearance check in CAD, then jams on the weld table because plasma taper pinched the bottom of the slot. Or an estimator quotes a pack of mitered 4-axis tubes without knowing how many cubic millimeters of uncut bevel heel the welder will spend an hour grinding off.

RotaryCAM v1.3 is designed to solve all three by putting hard walls between **geometric proof**, **advisory ML**, and **manufacturability risk scoring**.

![Three-panel engineering diagram showing A1-A6 axiomatic mate verification, isolated pure-Rust panoptic B-Rep advisory hints capped at 0.85 confidence, and non-mutating 4-axis heel volume and plasma risk scoring](../assets/smart-cam-policy-and-4axis-taxonomy-overview.png "SmartCAM 4-axis taxonomy: axiomatic gates, isolated advisory ML, and zero-diff weld-prep risk (click to zoom)")

## 1. Two-Step Mate Fit-Up Verification (`A1` to `A6`)

Third-party STEP assemblies from SolidWorks, Fusion, Inventor, or Onshape carry raw 3D surfaces and edges, not authored mating joints. Guessing that two touching parts form a tab-and-slot joint without checking whether the parts can physically assemble turns bad guesses into scrapped steel.

In v1.3, the new mate-verification engine inside `rotary-topology-core` splits fit-up proof into two deterministic steps:

1. **Port extraction (`port_witness.rs`):** The compact IR records six standard tube-and-plate port categories (round pipe, rectangular HSS tube, slot receiver, tab tenon, flat-face butt, and open-section flange). From raw 3D B-Rep faces, the current extractor builds four concrete mating shapes (through-wall slots, tab blades, branch saddles, and miter butts), while additional shapes (edge-slide slots, header cylinders, and concentric bores) are modeled in the type system for upcoming extraction support. Degenerate or ambiguous geometry fails closed as ambiguous instead of guessing.
2. **Fit-up axiom checks (`axiom_verifier.rs`):** Six geometric checks (`A1` to `A6`) test whether a detected joint can actually slide together and weld cleanly given the kerf, weld intent, bevel cap, and measured wall thickness.

| Axiom | What It Checks | Failure Result |
|---|---|---|
| **A1** | Alignment, steep entry angle (`cos(angle) >= cos(65 deg)`), and saddle overlap (`>= 25%`) | Hard fail: caps confidence at `0.65`, blocks auto-mutation |
| **A2** | Seating gap (AWS D1.1 structural gaps up to `3.5 mm` vs. `0.5 mm` TIG) and saddle fit error | Hard fail: blocks auto-mutation |
| **A3a** | Nominal CAD insertability on a 4-axis perpendicular torch, including oblique wall shift | Hard fail: blocks auto-mutation |
| **A3b** | Plasma taper across slot width (rolled tab) vs. slot length (plasma-cut tab edges) | Soft advisory: keeps mate, flags grinding risk |
| **A4** | 3D pull-out clearance check along the insertion path to catch cross-wall collisions | Hard fail: blocks auto-mutation |
| **A5** | Matching mating roles (branch-to-receiver, symmetric butt pair, or concentric slip-fit) | Hard fail: blocks auto-mutation |
| **A6** | Verified wall thickness (honoring caliper overrides) and exclusion of scribed paths | Hard fail: clamps confidence or excludes scribe |

On a real 4-axis plasma table, `A3a` and `A3b` prevent classic fit-up surprises. Take a `6 mm` rolled tab entering a `6 mm` tube wall at `45 deg`. Because the torch cuts perpendicular to the receiver wall, the rigid tab shifts sideways across the wall thickness. The minimum nominal slot width is not `6 / cos(45 deg) = 8.49 mm`, it is `6 / cos(45 deg) + 6 * tan(45 deg) = 14.49 mm`.

Even at `90 deg`, plasma taper acts differently along width and length. Across width, the rolled tab faces have zero plasma taper, so only the receiver walls narrow the slot (`2 * t_recv * tan(phi_recv)`). Along length, the tab's plasma-cut side edges add `+t_tab * tan(phi_tab)` of flare. `A3b` checks both directions using the true perpendicular wall depth `t_recv` and a consistent swirl direction across CAD exports, skipping double-counting when tab-and-slot synthesis or bottom-kerf compensation already adjusted the slot.

Today, these `A1` to `A6` port-extraction and verification helpers are built and unit-tested inside `rotary-topology-core`, and are still being wired into live STEP import, SmartCAM policy planning, and G-code compilation for the v1.3 release. Once wired, shops will be able to run the gate in `shadow` mode to audit what would be blocked, or `enforce` mode to block unsafe auto-mutations. Manually confirming a feature classification already elevates its confidence to `1.0`, and v1.3 work is underway so user overrides stay locked through assembly reclassification, unverified-wall checks, and Undo/Redo replay.

> **Keep human judgment in charge of every cut.** RotaryCAM puts deterministic geometry checks and clear shop-floor overrides ahead of silent path edits. [Download the Free Trial](../../download/thanks.html) and test your own tube and sheet assemblies offline.

## 2. Pure-Rust Compound-Feature Hints With Hard ML Isolation

Real weldments often merge two cuts into one contour, like a gusset slot hitting a multi-plane cope or a fold notch running into a bend relief. Hand-written rules struggle to label merged boundaries, while GPU neural networks bring gigabytes of Python and LibTorch baggage.

RotaryCAM v1.3 includes a lightweight, pure-Rust panoptic B-Rep classifier compiled unconditionally inside `rotary-topology-core` (`panoptic_ml.rs`). It builds a deterministic face-and-edge connectivity graph, merges cylindrical CAD seam edges and coplanar splits so holes and saddles never break along a CAD exporter seam, runs three compact embedded 5-node decision trees (15 tree nodes total) with a deterministic 256-bit weight digest to prune boundary edges, and groups connected faces into cut features using deterministic surface-count scoring.

Crucially, the architecture keeps advisory ML completely isolated from G-code generation:

```text
  STEP SolidBRep (rotary-topology-core)
    |-- port_witness.rs    --> A1, A2, A3a, A4 fit-up witnesses (compact IR)
    |-- panoptic_ml.rs     --> advisory compound-feature hints (confidence <= 0.85)
    |-- axiom_verifier.rs  --> A1..A6 fit-up gate (hard-fail blocks auto-mutation)
    |-- risk_scorer.rs     --> read-only bevel heel & plasma hazard scoring
                                        |
                                        v  (strict isolation invariants in rotary-ir)
  SmartCAM Planner & G-Code Pipeline (being wired for v1.3)
    |-- Axiom Gate         : auto-mutation requires user override OR exact >= 0.90 + A1..A6
    |-- ML Isolation       : ML hints can never auto-mutate geometry or auto-tune process params
    |-- Browser WASM       : rotary-cam-wasm stays lean (depends on neither topology-core nor planner)
```

Because `rotary-cam-wasm` depends on neither `rotary-topology-core` nor `rotary-cam-planner`, browser previews stay fast and small. Runtime isolation invariants in `rotary-ir` enforce that ML evidence (both FOVNet ML and panoptic feature hints) is capped at `0.85` confidence and can never auto-mutate cut geometry or auto-tune kerf, pierce, or feed parameters. Like the `A1` to `A6` verifier, the panoptic classifier is currently exercised in unit tests inside `rotary-topology-core` while live STEP-import and SmartCAM planner wiring is completed for v1.3.

## 3. Exact 4-Axis Heel Volume and Read-Only Plasma Risk Scoring

A clean 4-axis perpendicular miter still leaves a triangular residual heel whenever the bevel angle `beta` exceeds the torch bevel cap `beta_cap`. Instead of feeding black-box guesses into a quote, the read-only manufacturability risk scorer (`rotary-topology-core/src/risk_scorer.rs`) computes exact physical quantities. At any contour point where `beta > beta_cap` (clamped at `85 deg`), the uncut heel cross-section per millimeter of contour is:

```text
  A_heel(beta) = 0.5 * t_eff^2 * (tan(beta) - tan(beta_cap))^2 / tan(beta)
```

On a `6 mm` tube wall with a `70 deg` bevel cap:
- At `beta = 71 deg`, `A_heel = 0.152 mm^2/mm`: a quick flap-disc pass.
- At `beta = 80 deg`, the vertical cut leaves a `3.093 mm` heel over `17.543 mm`, giving `A_heel = 27.13 mm^2/mm`: nearly 180 times more steel to grind per millimeter of perimeter.

In the core risk library, RotaryCAM integrates `A_heel` across sampled bevel stations to compute total residual heel volume, taper-affected perimeter, and estimated grinding time using default shop weld-prep rates (`1800 mm^3/min` volumetric grind rate and `$85/hr` labor rate). In the current v1.3 development branch, the live service bridge uses a simplified maximum-bevel estimate with those default rates while per-station bevel sampling, custom shop-rate inputs, slot and hole geometry feeds, and the final UI payload field alignment for the Risk Panel are being finished.

The risk scorer evaluates seven plasma shop-floor hazards:

1. **Capped-Heel Weld Prep:** Quantifies the uncut steel heel left behind whenever a miter or saddle bevel exceeds the torch cap.
2. **Excessive Taper Constriction:** Flags slots, tabs, or bores where plasma bevel taper narrows the opening enough to jam fit-up.
3. **Small-Hole Dross Risk:** Warns on tight holes where pierce and kerf dynamics increase dross buildup and hole taper.
4. **Thin-Wall Thermal Warp:** Catches narrow webs and thin tube walls prone to heat distortion during cutting.
5. **Tight-Corner Melt Risk:** Flags sharp corners tighter than the nominal kerf width where plasma arc dwell can round or melt the corner.
6. **Open Root Gap Exposure:** Highlights exposed open root gaps at risk of burn-through or excess weld fill.
7. **Sharp-Edge Coating Pullback:** Flags sharp corners under `1.5 mm` radius on cosmetic exterior surfaces where paint or powder coat pulls away.

Risk scoring is strictly read-only: toggling the Risk Panel produces **zero bytes of difference** in compiled G-code, backed by automated byte-for-byte G-code checks and finite-risk runtime invariants. As v1.3 finishes wiring these modules into the live UI and service layer, the goal is full shop-floor workflow parity: saving your preferred defaults across sessions, keeping every setting change safely undoable in the timeline, and matching UI controls with scriptable MCP automation.

## Try RotaryCAM Offline on Your Own Parts

Good CAM automation makes your shop faster without making you guess what it changed behind your back. Load your own STEP or DXF assemblies offline, inspect every mate and kerf offset, and verify exact G-code before burning steel.

[Download the Free Trial](../../download/thanks.html) and run RotaryCAM on your next weldment job.
