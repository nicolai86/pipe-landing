---
title: "Five-Axis Bevel Geometry and Physics for Plasma and Fiber Laser"
date: 2027-05-03
slug: five-axis-bevel-geometry-and-physics
description: "Why bolting a tilt angle onto a 2D contour ruins weld fit-up, and how RotaryCAM v1.5 couples STEP B-Rep weld preps, scrap-to-part sequencing, effective thickness, and THC void locks."
tags: [v1.5, bevel, plasma-physics, fiber-laser, thc, rotary]
author: "Raphael Randschau"
image: /blog/assets/five-axis-bevel-geometry-and-physics-og.png
cta_kicker: "COMING IN V1.5"
cta_title: "Cut Weld-Ready V, Y, X, and K Bevels Offline"
cta_text: "Test RotaryCAM on your own STEP plates and pipes. Inspect multi-pass bevel geometry, kerf offsets, and THC lock windows before burning steel."
---

*This post is part of our **Road to v1.5** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.5.*

A 30-degree Y-bevel on 12 mm structural plate with a 2 mm root land looks straightforward on a print. Run it on a 5-axis plasma or fiber laser table and three failures show up fast: the top pass drops the scrap early so the bottom pass pierces into thin air, the Torch Height Controller (THC) crosses a prior kerf void and dives into the steel, or the root land measures 0.7 mm off spec because the CAM post projected kerf width onto the top surface twice.

Most bevel CAM packages treat weld prep as a 2D contour with a fixed tilt bolted on. On real plate and pipe, that shortcut burns twenty minutes with an angle grinder per joint or scraps heavy plate outright.

In RotaryCAM v1.5, five-axis bevel cutting starts from the B-Rep faces and plasma/laser physics. Every pass enforces a strict **Plasma and Fiber Laser** process fence (no oxy-fuel, waterjet, or milling bevel paths), keeping geometry, feedrates, kerf offsets, and height control coupled from STEP import to G-code.

![Three-panel engineering diagram showing STEP B-Rep Darboux bevel extraction for V, Y, X, and K weld preps, the strict scrap-to-part three-pass sequence with THC lock windows, and the effective thickness t/cos(beta) and unified top-surface kerf offset law](../assets/five-axis-bevel-geometry-and-physics-overview.png "Five-axis bevel geometry and physics coupling in RotaryCAM v1.5 (click to zoom)")

## 1. Reading Weld Preps Directly from STEP B-Rep Faces

Fabricators should not have to redraw 3D weld preps as 2D lines and tag bevel sides by hand. On **STEP flat plates**, RotaryCAM v1.5 extracts slanted faces automatically from the B-Rep face topology using Darboux tangent projection.

For each slanted face along a flat plate edge, the planner projects the outward stock wall normal onto the bevel face tangent plane to compute the exact unit beam axis and signed transverse bevel angle `beta_signed`:

- `beta_signed > 0`: **Top Bevel** (head tilts toward the good part as Z rises).
- `beta_signed < 0`: **Bottom Bevel** (head tilts toward scrap as Z rises, undercutting the bottom face).
- `beta_signed = 0`: **Vertical Land** (square root face).

Continuous edge chains on flat plates classify automatically as **Top V, Bottom V, Top Y, Bottom Y, X, or K**. To catch bad CAD exports, the extractor cross-checks every computed bevel angle against the B-Rep dihedral angles between adjacent faces: wall-to-bevel edges check `|90 deg - |dihedral||`, while interior edges between adjacent bevel faces in a Y, X, or K chain check `|beta_j - beta_{j+1}|`.

On **rotary pipes and structural profiles**, STEP auto-extraction covers axial start-cut and end-cut bevels (Top V and Top Y end preps). Curved rotary pipe saddle copes, bottom or double-sided rotary preps (Bottom V, Bottom Y, X, and K), flat DXF imports, and quick WPS fit-up changes are handled through per-feature bevel overrides in the feature inspector (with MCP automation available for batch shop-floor workflows) or the upcoming v1.7 variable-dihedral saddle solver. Manual overrides feed into the exact same bevel pass plan as auto-extracted STEP faces, with full Parametric Timeline Undo/Redo.

## 2. Strict Scrap-to-Part Multi-Pass Sequencing

Multi-pass Y, X, and K bevels fail when a planner cuts in the wrong order. Severing the part or dropping the scrap slug too early leaves the torch piercing into air or colliding with a shifted skeleton.

RotaryCAM v1.5 enforces strict scrap-to-part sequencing in both the planner and automatic pre-post validation across the planner and simulator:

```text
  Good Part      Pass 3: Top Bevel (beta > 0)       Scrap
  =========  \   <-- final chamfer, THC locked
              |  Pass 2: Vertical Land (beta = 0)
  =========  /   <-- root land, THC locked over Pass 1 kerf
                 Pass 1: Bottom Bevel (beta < 0)
                 <-- cut first while full plate holds the slug
```

On **flat exterior perimeters**, the canonical sequence runs bottom-up:

1. **Pass 1 (Bottom Bevel):** Undercut toward scrap first while the surrounding sheet holds full rigidity.
2. **Pass 2 (Vertical Land):** Cut the square root land cleanly against the established scrap boundary.
3. **Pass 3 (Top Bevel):** Finish the upper weld-prep face last.

On **rotary tubes and structural profiles** as well as **flat interior holes and cutouts**, the 5-axis G-code compiler automatically moves the severing **Vertical Land** pass to run **last** (`Bottom Bevel -> Top Bevel -> Vertical Land`). Finishing all tilted bevel passes before the final severing cut keeps the tube end or interior slug attached until the weld prep is complete.

Two hard safety gates back the sequencer:

- **Thin-plate auto-downgrade:** Multi-pass Y, X, and K bevels require at least **6.0 mm** on plasma or **3.0 mm** on fiber laser (configurable in Preferences). On thinner material, overlapping angled kerfs burn away the root land. RotaryCAM automatically downgrades thin plates to single-pass V with a structured diagnostic warning.
- **Max effective thickness gate:** RotaryCAM validates `t_eff` against the built-in process bevel chart ceiling (**32.0 mm** on plasma, **25.0 mm** on fiber laser). Manual bevel overrides that exceed that ceiling raise a hard compile error rather than stalling mid-cut, while out-of-range auto-extracted STEP B-Rep chains are skipped with a structured warning so the rest of the job still posts cleanly.

> **Stop burning test coupons to dial in weld prep.** RotaryCAM v1.5 validates pass order, thin-plate limits, and effective thickness offline on your real STEP and DXF parts before a torch fires. [Download the Free Trial](../../download/thanks.html)

## 3. Effective Thickness and Process-Specific Feedrate Scaling

Tilting a plasma torch or fiber laser beam by angle `beta` forces the cut through effective thickness:

```text
t_eff = t / cos(beta)
```

On 12 mm plate at 30 degrees, `t_eff` reaches **13.86 mm**, nearly 16% thicker than the nominal wall. At 45 degrees, that 12 mm plate cuts like **16.97 mm** steel (+41.4%). Running nominal 12 mm feedrates at 30 or 45 degrees causes heavy dross, arc lag, or incomplete cut-through.

Because every pierce executes vertically at `beta = 0 deg`, RotaryCAM looks up pierce delay at nominal thickness `t`. All cutting parameters (feedrate, kerf width, plasma arc voltage, assist-gas pressure, and laser focus offset) are looked up at `t_eff`, and feedrate is then scaled with a process-specific cosine law:

- **Plasma:** `v(beta) = v_0(t_eff) * cos(beta)^1.15` (accounting for angular swirl-gas drag).
- **Fiber Laser:** `v(beta) = v_0(t_eff) * cos(beta)^1.05`.

| Bevel Angle (`beta`) | Effective Thickness (`t_eff`) | Wall Increase | Plasma Feed (`cos^1.15`) | Fiber Laser Feed (`cos^1.05`) |
| --- | --- | --- | --- | --- |
| 0 deg (square) | 12.00 mm | +0.0% | 1.000 | 1.000 |
| 15 deg | 12.42 mm | +3.5% | 0.961 | 0.964 |
| 30 deg | 13.86 mm | +15.5% | 0.848 | 0.860 |
| 45 deg | 16.97 mm | +41.4% | 0.671 | 0.695 |

Feedrates stay clamped inside the cut chart's valid speed envelope so the arc never destabilizes.

## 4. Elliptical Tilted Kerf and the Unified Top-Surface Offset Law

An angled jet widens perpendicular kerf through drag:

```text
w_perp(beta) = w_chart(t_eff) * (1 + c_drag * sin^2(beta))
```

Here `w_chart(t_eff)` comes from the cut chart at effective thickness, and `c_drag` is a process-calibrated drag factor (default `0.12` for plasma, `0.06` for fiber laser, tunable under the plasma and fiber laser bevel kerf drag settings in Preferences).

RotaryCAM places the cut face using one unified top-surface scrap-side offset from hinge height `z_hinge`:

```text
delta_scrap = -(t - z_hinge) * tan(beta_signed) + w_perp(beta) / (2 * cos(beta))
```

This avoids a classic bevel CAM bug: applying `1 / cos(beta)` inside the kerf model and dividing by `cos(beta)` a second time when projecting onto the top plate face. On a 45-degree bevel with a 2.4 mm perpendicular kerf, double projection over-offsets the top entry line by **0.70 mm**, shifting a 2 mm root land straight out of WPS tolerance. Projecting true perpendicular kerf `w_perp` onto the top face once eliminates that error.

## 5. Vertical Pierces, Corner Loops, and THC Void Locks

Three dynamic transitions still ruin bevel parts if left unmanaged:

1. **Vertical pierce with scrap-side tilt ramp:** Angled pierces blast molten spatter sideways across the finished bevel face and clog the nozzle shield. RotaryCAM pierces vertically at `beta = 0 deg` in scrap, then ramps smoothly to `beta_signed` along the lead-in before entering the part.
2. **Scrap-side corner loop-outs:** Whenever the bevel angle change `|delta_beta|` across a corner exceeds the configured threshold (default `2.0 deg`), or on any sharp geometric corner (turn angle `> 15 deg`) carrying a non-zero bevel (`|beta| > 0.5 deg`), RotaryCAM loops into scrap so head re-orientation finishes clear of the weld face without gouging the corner.
3. **Automatic THC locks on tilt and kerf voids:** When a later pass crosses a kerf void from an earlier pass, or while cutting at tilt, arc voltage spikes can pull the torch into the plate. RotaryCAM tracks every mid-pass kerf-void lock window in the bevel plan and emits explicit `THC_LOCK_ON` and `THC_LOCK_OFF` tags (alongside controller-specific M-codes or SimCNC macros). On plasma passes, THC locks continuously across the entire pass whenever tilt exceeds `1 deg` (`|B| > 1.0 deg`) or during a **Vertical Land** pass.

## Shop-Floor Checklist Before Burning Heavy Plate

- Verify root land height and weld-prep type (Top/Bottom V, Top/Bottom Y, X, or K) against the WPS in the feature inspector before posting.
- Review the diagnostics panel for thin-plate auto-downgrade notices or out-of-range effective thickness warnings before sending G-code to the table.
- Confirm your calibrated plasma or fiber laser bevel kerf drag factor in Preferences matches the active material and consumable set so root lands hold print tolerance on the first cut.
- Check the 3D simulator preview to confirm vertical pierces start in scrap, corner loop-outs clear the weld face, and THC lock zones cover every tilted and vertical-land pass.

## Test Your Own Parts Offline

Load your own STEP plates or rotary pipes into RotaryCAM offline, inspect the multi-pass bevel geometry and cut-chart physics, and verify every pierce and lead-in on your workstation before burning steel. [Download the Free Trial](../../download/thanks.html)
