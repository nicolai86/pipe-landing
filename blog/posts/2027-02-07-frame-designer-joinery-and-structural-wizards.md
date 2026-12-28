---
title: "Walk-Up Structural Steel, Multi-Bend LRA Tubes, and Self-Fixturing 3D Frames Without CAD"
date: 2027-02-07
slug: frame-designer-joinery-and-structural-wizards
description: "Design self-fixturing Tab-and-Slot and Bend-and-Fold tube frames, AISC/EN Angle Iron, C-Channel, and I-Beam parts, and 3D multi-bend LRA roll-cage tubes directly inside RotaryCAM with live WASM physics checks."
tags: [v1.2, rotary, structural-steel, tube-bending, plasma-physics]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Cut structural steel and tube frames without CAD"
cta_text: "Test RotaryCAM offline on your own STEP, DXF, or walk-up tube parts today, and get ready for v1.2's no-CAD structural wizards."
image: /blog/assets/frame-designer-joinery-and-structural-wizards-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every fabrication shop has the same walk-up job that eats half a morning before the plasma torch ever fires. A customer needs a 2" x 2" x 0.120" (50 x 50 x 3 mm) square-tube skid frame, a pair of W8x18 I-beam stringers with coped flanges and shear-tab bolt holes, or a three-bend 1.75" x 0.120" DOM roll-cage hoop off a handwritten bend card.

None of these parts are complicated. Yet on most shop floors, cutting them on a 4-axis rotary plasma table means opening CAD, sketching profiles, manually adding dogbone reliefs to every tab-and-slot joint, exporting a STEP assembly, and hoping plasma kerf taper does not turn a slip-fit tenon into a sledgehammer fit.

In RotaryCAM v1.2, you do not need CAD for any of it. We unified our browser-based 3D Tube Frame Designer and 3D Parametric Wizard directly with RotaryCAM's weldment-synthesis and structural CAM kernels. You enter dimensions, preview every slot, V-notch, cope, and mandrel warning live in WebAssembly in under 3 milliseconds, and drop straight into verified 4-axis G-code.

![Three-panel technical overview of Walk-Up Structural Steel, Multi-Bend LRA Tubes, and Self-Fixturing 3D Frames Without CAD](../assets/frame-designer-joinery-and-structural-wizards-overview.png "Walk-Up Structural Steel, Multi-Bend LRA Tubes, and Self-Fixturing 3D Frames Without CAD (click to zoom)")

## Self-Fixturing Joinery Inside the 3D Tube Frame Designer

Sketching a 3D tube frame in RotaryCAM is already fast, but welding a frame square on a flat table still takes jigs, clamps, and tape-measure checks unless the tubes fixture themselves. In v1.2, every joint in the Frame Designer can be switched per-node or frame-wide to **Tab-and-Slot tenoning** or **3-Face V-Notch Bend-and-Fold**.

The catch with self-fixturing plasma joinery is that naive CAD geometry fails on real steel. A 3 mm thick tab dropped into a 3.2 mm nominal slot binds every time on a plasma table because of three physical realities: ISO 9013 cut-edge taper (roughly 3 degrees on air plasma), mill-tolerance wall thickening on rolled HSS, and oblique wall-thickness sweep when a brace meets a host tube at an angle.

RotaryCAM's live WASM preview runs the exact same physics formulas as our production weldment-synthesis engine:

```text
           Branch wall (t_B)
              |     |
              |  B  |   <-- Angle theta < 85 deg
             /     /
  ==========+-----+==========  Host top face (t_H)
           /     /  <-- Oblique sweep adds t_H / tan(theta)
  ========+-----+============  Host inner wall
           \   /
            \_/  <-- Bottom kerf k_bot = max(0.35*k_nom, k_nom - t*tan(3 deg))
```

For a 3 mm branch meeting a 3 mm host tube at 90 degrees, the raw wall footprint is 3.00 mm. Tilt that same brace to 45 degrees, and the effective footprint jumps to `3 / sin(45 deg) + 3 / tan(45 deg) = 7.24 mm` before you even add slip clearance, mill tolerance (`0.15 to 0.40 mm`), or kerf-taper compensation. The preview calculates both slot thickness and slot length live, enforces ASTM A500 corner-tangent margins, and applies plasma-native corner reliefs: the Frame Designer UI defaults to **Stadium** with selectable **T-Bone** and inward diagonal **Dogbone** reliefs, while the underlying Rust/WASM solver auto-selects Stadium or T-Bone for narrow slots (`<= 6 mm`) and inward diagonal dogbones for wider slots whenever no explicit relief override is set.

If a closed slot is too narrow to pierce safely (`T_slot < max(1.8 * k_nom, 0.60 * t_H)`), the preview flags it with exact measured-vs-limit millimeter callouts and routes eligible joints to an open end-cut recess before you burn a single stick of tube.

For coplanar L-corners on rectangular or square HSS, **Bend-and-Fold** cuts a 3-face V-notch and leaves one spine wall uncut so you fold by hand and weld one seam. On non-square tubes like 2" x 4" HSS, the solver tracks the bend-plane normal so easy-way and hard-way dimensions never swap. A 50 x 50 x 3 mm tube folded 90 degrees (`K = 0.42`) unfolds to `L1 + L2 + 45.98 mm`, with an inboard keyhole relief keeping the hinge at full wall thickness. Heavy walls (`>= 4.76 mm`, or 3/16") gain stitch perforations, and the 1D stick nester locks the part against end-for-end flipping so distal-to-chuck droop order stays intact.

Best of all, there is zero engine drift. Clicking **Open Frame in RotaryCAM** keeps the 3D assembly clean, feeds your exact joinery intents into the Bend-and-Fold and Tab-and-Slot engines once so the cut matches the preview without double-applying features, tracks each tube's unique slot and V-notch pattern on the cut list so two same-length tubes with different cutouts never collapse into `qty: 2`, and records the sequence on the Parametric Timeline with full Undo/Redo. Need to hand a solid model to a customer? An opt-in **Bake joinery features into STEP export** toggle exports a clean AP214 STEP solid compound with every relieved slot and V-notch cut in.

> **Stop losing half a day to CAD prep and fit-up rework.** RotaryCAM already turns STEP assemblies and parametric frames into verified 4-axis plasma G-code with full kerf-taper and collision checking. [Download the Free Trial](../../download/thanks.html) and run your own shop parts offline today.

## Walk-Up Structural Steel Wizards: Angle Iron, C-Channel, and I-Beam

Open structural profiles are bread-and-butter shop work, yet drawing a coped C6x8.2 channel or a W8x18 beam with web bolt holes in CAD just to punch a few features on a rotary beamline is pure overhead.

In v1.2, the 3D Parametric Wizard adds three walk-up structural builders backed by **46 built-in AISC Imperial and EN Metric presets** (`L2x2x1/4` through `L6x6x1/2`, `C3x4.1` through `C12x20.7`, `W4x13` through `W12x26`, plus EN `L`, `UPN`, and `IPE` sections), with full mm/inch switching and live dimensioned YZ cross-section SVG previews.

| Profile | Canonical Orientation | Supported End Conditions | Wall-Indexed Features |
|---|---|---|---|
| **Angle Iron** | Outer heel at `(+U, +V)` | Straight, miter (`+/-65 deg`), leg cope (`r >= 6.35 mm`) | Round holes on Leg A or Leg B referenced from heel gauge (plus obround slots via JSON/MCP) |
| **C-Channel** | Outer web at `+U`, mouth at `-U` | Straight, miter, top/bottom flange cope (`r >= 6.35 mm`) | Round holes on web, top flange, or bottom flange (plus obround slots via JSON/MCP) |
| **I-Beam** | Doubly symmetric at `(0, 0)` | Straight, miter, top/bottom beam cope (AISC J1.6 `r >= max(10 mm, 1.5 * t_f)`) | Round holes on web or flanges (plus `rows x cols` shear-tab bolt arrays, symmetric flange gauge pairs, and obround slots via JSON/MCP) |

In the walk-up wizard UI, you can add individual round holes on any wall directly; `rows x cols` shear-tab bolt arrays, symmetric flange gauge pairs, and obround slots are currently available through raw JSON and MCP payloads.

Every generated solid is extruded along `+X` in the exact canonical frame expected by RotaryCAM's 4-axis Beamline Emulation. Cope depth is clamped mathematically to preserve at least `max(2 * t_w, 12 mm)` of remaining web height, and corner transitions enforce generous re-entrant radii to prevent stress risers and sharp plasma corner dwell: AISC J1.6 (`r >= max(10 mm, 1.5 * t_f)`) on I-Beams, and `r >= 6.35 mm` on Angle Iron and C-Channel.

<div class="blog-inline-cta" role="region" aria-label="Try Angle Iron, C-Channel, and I-Beam structural parts in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Build Angle Iron, C-Channel, and I-Beam parts with zero CAD</strong>
    <span class="blog-inline-cta-text">Open a pre-loaded AISC structural part right in your browser, edit bolt gages, miters, or beam copes, and inspect live 4-axis plasma G-code and STEP export immediately.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=hZLLTsMwEEX3_oqR2IAgJY-WlzASYoXEAgmxrqbJNDF17GA7NPD1jNuUt4SUxeja587ccfbg0dBzjzrRVMP17cMN3E2HYiiOz6BVgRxV4BvSS1g4LFcUYK1CAw2RTmqsCRZWBw9oKogGxoayEb1RrCkjWiwbZQha9N7O60J0zpbkPXQafYt8zh0UasDiRJRNX67YZRlgRdTZPsiCPTpHL4rWgK4VQvMAXMw1GZAwTfk8Stx6lPIzloSxFcF9CvvpEcTvYFQy2B_p73r-XR_tDoRoqV2Qiy05Yq3pczlLZ9vYIthoy4SXydtR8nohYNzJEkuS0QphkFNlwAxyBp3iDUmeEuL6ZD6ZcVkplFl2nJ3w8L_wBeOzLT4d8fMdnk1Od_z5Dt-8wVccg_QBXVyT4YZpBKgLDdN5pJ1MN8VH3DVqPY_P-WfmbJM532Y-HP7NXPwc-q_MZKqyD-CDQ1U3QYgnq0zY_oJx_RO-AJfJ1cdsk22kGjuePo0m7w" class="blog-cta-primary blog-inline-cta-btn">Open L4x3x3/8 Angle Brace in Live Editor</a>
    <a href="../../live-editor/#v1=jZBBboQwDEX3OYWlSl1VdALMVKqUVQ-CTPBANCFBsdFw_CaAuumiXdl68f_x9wt86cumr1UD_HAD2BSZZ5p7Sp8wxLX3BHePYSSwcSF-gyf1wBNhgj56YXgFDHaKCdhHYbUGl6ELakY7uUBQatsRs1pStLnC4pFnzANCyaEHbG7KTqt9gKe7wINoiauYNpsolpj5z46eAtzOB0xiV4GecO7KbiBx2RvTVHm80vXVhbykSJx_82QuVa7qCHFHS6Yk20xbMIzJDabealic2KkoC8SRugO0OxgcGt2861s2KvEPn_PL82ybqetTa_TunUPk7qO0T6P1X_K2_YecwlCOwZLQjZOobw" class="blog-inline-cta-price">Also try: C10x15.3 Crossmember &rarr;</a>
    <a href="../../live-editor/#v1=nZE9bsMwDIV3nYJAgU79sxMHTQGdo2Mgy7RNRKZciWrt25eOM3TuQkBPTx8fqQf4PC1VAz6GMjFkKe0HVE2HA0icocVvDM8TCaYn6IPjAaF1WUsMkuERfrCFIhRIVtUSmsKkF8Rmcn4kRgjEZfHsL18yB5dVNnOKHnOG_axOxZML4M7n2vix-CsE7AWuiHMsYhvFmSxR9T1tQIbj-666JL6IJk-OhlHMnqx3Hq1OcLmHXuyJGHixNfCqZSbxoz3UKg5uQHt40SbQkbNV9Vqp9y-njSJx-j9K8-kY4Cn5gDty25sSjupc7dvdX28vDXK3DXRbOmjHgPb2IeYX" class="blog-inline-cta-price">W6x15 Column Stub &rarr;</a>
  </div>
</div>

Custom dimensions work just as cleanly as catalog presets. When you enter a non-standard angle, channel, or beam size, RotaryCAM passes the profile type directly into the geometry loader so the part is recognized natively as Angle Iron, C-Channel, or I-Beam instead of falling back to a generic flat or unrecognized solid. That guarantees proper 4-axis beamline indexing, face orientation, and torch collision clearances even on custom-sized stock.

## Multi-Bend LRA Tube Wizard: From Bend Card to Analytic STEP

Handrail, bumper, and roll-cage fabricators think in **L-R-A-CLR** bend cards: straight feed length (`L`), plane rotation (`R`), bend angle (`A`), and die centerline radius (`CLR`). Modeling a 3D out-of-plane roll-cage hoop in CAD just to get accurate developed lengths, straight or mitered ends, and mandrel witness marks is painful, and standard CAD pipe sweeps have a nasty hidden flaw.

Most CAD kernels build multi-bend tubes using a general pipe sweep, which degrades circular bend arcs into B-Spline surfaces. When a CAM unfolder later tries to extract exact bend angles, tangency planes, and developed arc lengths from those B-Splines, precision suffers or unfolding fails outright.

RotaryCAM v1.2 solves this in two steps:

1. **Live Bishop Parallel-Transport Preview in WASM (`< 1 ms`):** As you enter `L-R-A-CLR` rows for Round Pipe or Square/Rect HSS, a pure-Rust solver integrates the 3D centerline using Bishop parallel transport. Rolling the bend plane by `R_i` rotates the bend center and bend axis without twisting the tube's cross-section frame. Before OpenCASCADE runs, WASM checks 3D capsule distances for self-collision, enforces the minimum CLR floor (`CLR > 0.5 * D_bend + 2.0 mm`), warns on tight mandrel ratios (`CLR < 2.0 * D_bend`), rejects non-orthogonal rolls on rectangular HSS dies, and flags any hole passed via API or MCP payloads that lands inside a bend arc.
2. **Piecewise Analytic B-Rep Synthesis:** On submit, RotaryCAM builds every straight segment as an analytic prism and every bend arc as an exact revolved torus bend, then fuses them into one part and runs solid geometry validation. Because every straight is an exact cylinder or plane and every bend is an exact torus, RotaryCAM's bent-tube unfolder recovers every bend angle within `+/- 0.05 deg` and developed length within `+/- 0.05 mm`.

From there, choose **Mandrel Bender** mode (picking either a built-in die or your own custom shop bender die) to open a cut-ready session with witness scribes and a printed LRA Setup Card, or **Cut-and-Bend** mode to generate kerf-bend relief cuts directly along the tube. The walk-up LRA wizard builds straight-ended tubes from your bend table, while end miters and wall holes can be supplied through API or MCP JSON payloads.

## Try RotaryCAM Offline on Your Own Parts

All of this runs 100% offline on your shop PC, with zero cloud uploads, zero CAD seats, and full Parametric Timeline history. To see how RotaryCAM handles your rotary tubes, structural beams, and flat plates before v1.2 lands, grab the trial and test it on your own STEP or DXF files.

[Download the Free Trial](../../download/thanks.html)
