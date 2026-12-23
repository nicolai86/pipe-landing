---
title: "Shop Bend Deduction Tables, 3D Brake Collision Search, and Back-Gauge Tab Planning"
date: 2027-03-02
slug: sheet-unfold-v2-bdt-and-brake-collision
description: "How RotaryCAM v1.3 replaces generic K-factor guesses with monotone PCHIP shop bend tables, catches 3D punch collisions before you pierce, and plans sacrificial back-gauge tabs for curved blanks."
tags: [v1.3, sheet-metal, press-brake, dfm, cad-unfolding]
author: "Raphael Randschau"
image: /blog/assets/sheet-unfold-v2-bdt-and-brake-collision-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Catch Brake Collisions Before You Pierce"
cta_text: "Test RotaryCAM offline on your own bent STEP brackets, verify flat blanks, and export Press-Brake Setup Packets."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Every shop with a plasma table and a press brake knows the slow bleed of unfolding errors. You import a 10ga mild steel enclosure or a 1/4" AR400 bucket liner, accept the textbook `K = 0.42` flat pattern, nest 40 blanks, and burn the whole sheet. Then the parts reach the brake.

Your worn 25 mm V-die stretches the bend 0.7 mm more than the formula predicted, walking bolt holes nearly 3 mm off center across four bends. On bend three of a deep return flange, the wall slams into your straight punch before bottom dead center. And on tapered gussets, the operator burns five minutes shimming a curved edge against two back-gauge fingers just to get a square first hit.

RotaryCAM v1.2 shipped forming-feature isolation (louvers, beads, dimples, countersinks) and chamfer/fillet bend-zone bridging. In **v1.3**, we close more of the loop between your 3D STEP model, your cutting table, and your actual press brake.

![Three-panel engineering diagram showing monotone Fritsch-Carlson PCHIP bend deduction curves over measured shop bends, sequential 3D fold-collision checking with straight versus gooseneck punches, and a tapered flat blank with a planned sacrificial back-gauge alignment tab.](../assets/sheet-unfold-v2-bdt-and-brake-collision-overview.png "Shop-calibrated BDT interpolation, 3D fold-sequence collision checks, and sacrificial back-gauge tab planning (click to zoom)")

## 1. Shop-Calibrated Bend Deduction Tables Without Spline Overshoot

A generic K-factor is only a starting guess. Real bend deduction shifts with V-die shoulder wear, punch tip radius, rolling grain direction, and heat-to-heat yield strength. In v1.3, you can save your own measured test-bend results directly in RotaryCAM's local SQLite shop database. Curves are indexed by material class and thickness (within ±0.05 mm) and matched by material class, thickness (±0.05 mm), V-die opening (±0.25 mm), and optional punch radius (±0.15 mm), with bend angles normalized to a common angle convention before lookup.

Switch a 3D STEP sheet-metal part from `K-Factor / DIN` to `Shop Calibrated BDT`, and RotaryCAM re-unfolds the solid against your actual press brake. (These calibrated re-unfold tools operate on 3D STEP solids rather than imported 2D DXF flat patterns.) Take a 4-bend chassis bracket in 10ga (3.4 mm) mild steel on a 25 mm V-die:

- Textbook K-factor predicts **5.4 mm** bend deduction per 90-degree hit.
- Your shop test coupon measures **6.1 mm** at 90 degrees.
- Switching to `Shop Calibrated BDT` shifts the compiled flat-blank cut coordinates by **0.7 mm per bend (2.8 mm total)**, so the laser or plasma table cuts the blank that your brake actually folds to print.

Under the hood, interpolating measured bends is trickier than it looks. Fitting a standard cubic spline through five shop test angles (30, 45, 60, 90, and 120 degrees) invites Runge-style overshoot between knots, producing bad or even negative bend allowances at intermediate angles like 72 degrees.

Instead, v1.3 uses **Fritsch-Carlson monotone PCHIP** (Piecewise Cubic Hermite Interpolating Polynomial) interpolation across up to 32 curves and 32 points per curve. PCHIP preserves non-decreasing monotonicity between every measured knot with zero overshoot (allowing flat intervals where measurements level off) across normalized bend angles in `(0, 179)` degrees with at least `0.5` degree knot spacing and deductions up to `500` mm:

```text
Deduction (mm)
  ^
  |               ...* (cubic spline overshoot -> bad flat length)
  |            ..*   |
  |          .*-----* (Fritsch-Carlson PCHIP -> monotone, no overshoot)
  |        .*
  |      .*
  +----*-------------------> Bend Angle (deg)
      30   60   90   120
```

Because a shop database evolves over time, RotaryCAM snapshots the active BDT curve inside the part's parametric Timeline unfold operation. If you reopen a job six months later after updating your shop tables, Timeline replay remains 100% deterministic.

## 2. Honest AHSS and AR400 Tonnage, Springback, and Crack Guards

Single-number press-brake calculators are risky on high-strength low-alloy (HSLA), AHSS, and AR400/Hardox wear plate. Mill yield strength varies widely across heats, and running an optimistic tonnage formula is a fast way to overload a ram or crack a die.

In v1.3, our press-brake mechanics engine adds dedicated AHSS material modeling and replaces false precision with honest engineering bands:

| Check | What Generic Calculators Show | What RotaryCAM v1.3 Reports |
|---|---|---|
| **Bending Tonnage** | One nominal kN/m number | Uncertainty band (`-10%` to `+35%` for HSLA and `+40%` for AHSS / AR400 wear plate; `+15%` to `+20%` for mild steel, aluminum, and stainless) checked against your press capacity (`kN` in the UI, plus `kN/m` in the engine and MCP) |
| **Springback** | Fixed 2-degree rule of thumb | Work-hardening Gardiner range `[nominal, upper]` across a gap-free `(0, 170)` deg target bend-angle domain (skipping `>= 170` deg hems, with die angles clamped to `[10, 169]` deg) |
| **Bend Cracking** | None | Datsko-Yang local outer-fiber fracture strain check comparing the CAD inner bend radius (or natural air-bend radius) against the minimum safe inner radius |
| **Thermal Edge Risk** | None | Conservative plasma dross HAZ check across bends and plasma-scribe notch guard on full-inset plasma mark lines |

That last guard helps prevent cracked flanges on wear-plate jobs. Plasma dross and heat-affected zones are brittle, and heavy full-inset scribe marks along a bend zone can act as stress risers during forming. Flagging those edge and scribe risks before the nest hits the water table costs zero plate.

> **Stop burning test sheets to dial in your brake.** Every minute spent re-cutting a 40-part nest because of a bad K-factor or a surprise punch collision comes straight out of shop margin. [Download the Free Trial](../../download/thanks.html) to test RotaryCAM offline on your own bent STEP brackets.

## 3. Sequential 3D Fold-Collision Search and BenDFM Taxonomy

Even when your flat length is dead on, a flat pattern is worthless if your brake cannot fold it in sequence. A deep inward C-channel or closed box can look clean in 2D while trapping the punch on bend three.

In v1.3, RotaryCAM runs a bounded **3D sequential fold-collision search** on 3D STEP parts directly over a cached 3D bend tree (evaluating joint poses with analytical K-factor bend allowance). Coaxial bend groups are evaluated in symmetric `+/- alpha/2` bisector frames using a hem-safe Separating Axis Theorem (SAT) test (`penetration > 0.08 mm`, so intentional closed hems do not trigger false alarms).

To keep interactive editing responsive, the solver runs across three bounded tiers:

1. **Tier 0 (Greedy):** Tries a fast greedy bend order first, solving straightforward brackets in **under 1 ms** in the native Rust engine.
2. **Tier 1 (Untruncated Frontier Search, up to 8 coaxial bend groups):** When greedy hits a collision on parts with 8 or fewer coaxial groups, the solver runs an untruncated level-by-level breadth-first frontier search capped at `256` step evaluations.
3. **Tier 2 (Beam Search, 9 to 64 coaxial bend groups):** For larger multi-flange enclosures with 9 to 64 coaxial groups, the same breadth-first search narrows each depth frontier to beam width `W = 12` (capped at `256` step evaluations, plus up to `256` more in a flange-only diagnostic pass).

Just as important as finding a collision is telling the fabricator *why* it failed. v1.3 adopts the **BenDFM two-axis taxonomy**:

- **Feasibility Axis (intrinsic geometry vs. tooling or setup):** Separates genuinely impossible parts (two flanges physically intersect in 3D space no matter what brake you own) from tooling-limited parts (a standard straight punch collides, while switching to a gooseneck punch or adjusting tooling setup clears it; sectional tooling is enabled by default).
- **Metric Axis (discrete pass/fail feasibility vs. continuous operator effort):** Keeps hard pass/fail blockers separate from a 5-factor operator effort model in the core mechanics engine covering perpendicular box corners, non-parallel bend-axis pairs, blank and bend mirror asymmetry, Up/Down bend direction mix (part flipping), and the share of free-perimeter bends with unstable or marginal straight back-gauge support. (This continuous effort score is computed internally in the mechanics engine and is not yet surfaced in the UI or PDF.)

On 3D STEP parts, you can also toggle `Scribe Order (1U/2D)` at any time, independently of whether a collision-free order was solved. A pure-math stick font renders crisp ASCII sequence marks (`1U`, `2D`, `3U`) alongside a vector directional chevron directly onto the flat blank's scribe layer, so the brake operator sees both the hit order and Up/Down orientation right on the steel.

## 4. Sacrificial Back-Gauge Tab Planning

Ask any brake operator what they hate most about custom brackets, and tapered or curved blanks are near the top of the list. Press-brake back-gauge fingers need a straight reference edge parallel to the bend line. Without one, the operator is eyeballing scribe marks or clamping temporary stops on every hit.

Toggle `Auto Gauge Tabs` on a 3D STEP part in v1.3, and RotaryCAM analyzes back-gauge edge stability automatically. When a blank lacks a reliable straight gauge edge, the engine synthesizes a sacrificial straight alignment tab plan outside the blank perimeter and emits a 3 to 6 mm cut-off witness scribe line onto the part's scribe layer. In the current implementation, the outer cut contour in the compiled G-code remains unmodified (the planned tab polygon is not yet spliced into the outer plasma cut path), so the witness scribe marks the reference position without altering the finished blank profile:

```text
          Back-Gauge Fingers
            [===]    [===]
              |        |
      +-------+--------+-------+   <-- Planned sacrificial gauge edge
      |   Planned Gauge Tab    |
      +---------.====.---------+   <-- 3-6 mm witness scribe line
               /      \
             /  Tapered \          <-- Unmodified blank outer contour
           /    Bracket   \
          +----------------+
          - - Bend Line - -
```

This lays the geometric foundation for automatic back-gauge tabs while giving operators immediate visibility into unstable gauge edges before cutting.

## 5. Setup Packets, Runtime Checks, and Pure-Rust Architecture

Here is how the v1.3 sheet-unfold engine connects to the rest of RotaryCAM today:

- **Press-Brake Setup Packet PDF:** Prints the high-strength tonnage uncertainty band (for HSLA, AHSS, and AR400 wear plate) alongside bend tables and 2D flange-leg sequence labels. The PDF template also defines fields for shop BDT provenance, `[nominal, upper]` springback ranges, 3D collision-solved bend sequences, and sacrificial tab cut-off notes as the remaining builder wiring lands.
- **Shop Defaults & Timeline:** Exposed web UI settings (such as total press capacity in `kN`, bend allowance mode, and scribing toggles) carry a `⋮` default-preference menu and full Parametric Timeline Undo/Redo. Additional parameters including per-meter press capacity (`kN/m`), punch radius, rolling grain direction, and the fold-sequence toggle are currently configurable through the engine and MCP API.
- **Automatic Runtime Checks (3D STEP Unfold Updates):** Whenever you update sheet-unfold settings on a 3D STEP part, three automatic runtime checks verify the flat pattern: non-decreasing bend-table monotonicity with finite, non-negative bend allowance; zero intrinsic 3D fold self-collisions; and valid planned sacrificial gauge-tab placement outside the blank perimeter.

All of this runs in 100% pure Rust with zero OCCT or external dependencies inside the native RotaryCAM engine.

## Try It on Your Own Parts

Drop your own bent 3D STEP brackets into RotaryCAM offline, inspect the Press-Brake Guard checks, and verify your flat patterns and setup packets before you burn steel.

[Download the Free Trial](../../download/thanks.html)
