---
title: "Stopping Banana-Bowing and Oil-Canning with Distortion-Aware Cut Sequencing"
date: 2027-06-05
slug: inherent-strain-distortion-alns
description: "Why thermal dispersion alone still warps long narrow strips and thin stainless sheet, and how RotaryCAM v1.6 combines an inherent-strain buckling surrogate with dependency-safe Thermal-ALNS."
tags: [v1.6, nesting, plasma-physics, fiber-laser, thc]
author: "Raphael Randschau"
image: /blog/assets/inherent-strain-distortion-alns-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Cut Long Strips Straight and Keep Thin Sheet Flat"
cta_text: "Test RotaryCAM offline on your own STEP and DXF nests with thermal and distortion-aware cut sequencing."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Ask any CNC plasma or fiber laser operator what ruins a Friday nest, and two parts come up every time: long narrow stiffeners and thin stainless sheet.

Picture a nest of `6 mm` (`1/4"`) mild steel gussets and `600 mm x 45 mm` (`13:1`) stiffener bars, or a full sheet of `2 mm` (`14 ga`) 304 stainless resting across `75 mm` table slats. You already turned on thermal dispersion so the torch does not camp in one corner. Yet when the skeleton lifts off the slats, the narrow bars carry a `2 to 4 mm` banana bow that fights every clamp during fit-up. Worse, halfway through the stainless sheet, a hot zone pops upward between two slats. On plasma, the THC dives; on fiber laser, the capacitive head trips a nozzle collision and halts the table.

RotaryCAM v1.6 adds **Inherent-Strain Distortion-Aware Cut Sequencing and Thermal-ALNS** to target both failure modes at the nested-part sequencing stage, respecting part-in-part containment while separate planner stages preserve hole-before-perimeter and drop-chop order.

![Three-panel engineering diagram comparing unilateral banana-bowing and slat-span oil-canning against RotaryCAM v1.6 inherent-strain tendon balancing, Euler-Bryan buckling guard, and dependency-safe Thermal-ALNS re-sequencing.](../assets/inherent-strain-distortion-alns-overview.png "How inherent-strain distortion modeling and dependency-safe Thermal-ALNS prevent banana-bowing and oil-canning (click to zoom)")

## 1. Why Scalar Thermal Dispersion Misses Banana-Bowing and Oil-Canning

Shortest-rapid sequencing packs cuts into one corner and cooks the skeleton. Standard thermal-dispersion Simulated Annealing (SA) spreads cuts apart in space and time, but it treats every part as a featureless point heat source. It tracks *how much* heat lands nearby, not *which side* of a slender strip gets heated first, and not whether local compressive stress exceeds the sheet's buckling limit across your table slats.

That leaves two failure modes wide open:

1. **Unilateral banana-bowing:** Cutting several adjacent contours along the same flank of a slender part (`L / W > 6.0`, such as flat-bar stiffeners or frame rails) heats one edge while the opposite edge stays cool. As the hot flank contracts, it pulls the strip into a permanent bow before the perimeter finishes.
2. **Thin-plate oil-canning:** Expanding hot metal pushes against the cooler surrounding skeleton. Once compressive thermal stress exceeds the sheet's unsupported slat-span buckling limit, the plate snaps upward out of plane.

To model heat deposition across cutting processes, the thermal model computes total deposited heat per contour as `Q_j = eta_plate * P_src * (t_pierce + L_cut / v_cut)`. In preview overlay evaluation, v1.6 uses process-specific plate absorption factors: `eta_plate = 0.22` for CNC plasma, `0.08` for fiber laser, and `0.12` for CO2 laser. (Note that during G-code compilation, part sequencing currently still uses the default plasma absorption factor of `eta_plate = 0.22` until the laser profile hookup lands in G-code emission.)

## 2. 2D Plane-Stress Inherent-Strain Tendon Model and Euler-Bryan Buckling

Full nonlinear FEA inside a sequence optimizer would take minutes per candidate move. Shops need fast turnaround when tuning a nest, so v1.6 uses a lightweight 2D plane-stress surrogate grounded in thermal-cutting mechanics.

### Slenderness Detection and Lateral Heat Balancing

For every nested part, RotaryCAM extracts its minimum-area oriented bounding box (OBB) to get spans `(L_i, W_i)` and unit principal axis `e_i`. Any part whose length-to-width ratio `L_i / W_i` exceeds the slenderness threshold (default `6.0`) activates the slender-part guard.

Following the Murakawa / Jokiaho tendon model, the optimizer checks earlier cuts (`t_j < t_i`) among each slender part's top-32 spatial neighbors and projects their thermal influence onto the transverse normal `n_i = (-e_{i,y}, e_{i,x})`:

```text
Unilateral heat (high |M_asym| -> bow):       Balanced heat (M_asym -> 0 -> straight):

   [Hot]  [Hot]  [Hot]   (+n_i flank)            [Hot]          [Hot]   (+n_i flank)
  ======================                        ======================
  |  Slender Strip i   |  ---> bows up          |  Slender Strip i   |  ---> stays flat
  ======================                        ======================
   (cool) (cool) (cool)  (-n_i flank)                   [Hot]           (-n_i flank)
```

The signed lateral thermal moment and bow deflection surrogate follow:

```text
M_asym,i    = sum_{t_j < t_i} (l_ji * dT_{j -> i})
delta_bow,i = (alpha_CTE * |M_asym,i| / W_i) * (L_i^2 / 8)
```

Because `l_ji` carries a sign across opposite flanks (`+n_i` vs. `-n_i`), alternating cuts on both sides of a slender strip drives `M_asym,i` toward zero. Scaling with `L_i^2 / W_i` gives a `12:1` stiffener far higher side-balancing priority than a stubby bracket.

### Euler-Bryan Slat-Span Oil-Canning Guard

For thin sheet, the surrogate compares local compressive thermal stress `sigma_comp,i = E * alpha_CTE * sum(dT_{j -> i})` against the Euler-Bryan critical buckling stress across unsupported slat pitch `b_span` (default `75 mm`):

```text
sigma_cr = (4 * pi^2 * E) / (12 * (1 - nu^2)) * (t / b_span)^2
```

First-principles room-temperature alloy constants explain why thin stainless warps so much faster than thicker mild steel on the same `75 mm` slat bed:

| Alloy Family | Elastic Modulus `E` | Thermal Expansion `alpha_CTE` | Shop-Floor Behavior |
|---|---|---|---|
| Mild Steel | `205 GPa` | `12.0e-6 /K` | Moderate CTE; `6 mm+` plate resists buckling well |
| 304 / 316 Stainless | `193 GPa` | `17.3e-6 /K` | 44% higher CTE; thin sheet oil-cans quickly |
| Aluminum | `69 GPa` | `23.1e-6 /K` | Nearly 2x steel's CTE; slender strips bow fast |

Dropping from `6 mm` mild steel to `2 mm` 304 stainless cuts `(t / b_span)^2` by `9x` while raising thermal strain per degree by `44%`, slashing the safe temperature rise before oil-canning by over an order of magnitude.

A smooth quadratic barrier `max(0, sigma_comp,i / sigma_cr - limit)^2` activates above the oil-canning buckling limit (default `0.70`), and reference scaling (`0.05 mm` ISO 9013 flatness mapped to `50 K`) keeps a default distortion weight of `1.0` naturally balanced with thermal energy.

> **Stop straightening bowed stiffeners with a rosebud torch.** RotaryCAM's thermal and distortion-aware sequencing is built for real plasma and fiber laser tables: straighter slender bars, cleaner fit-up, and fewer oil-canning nozzle crashes. [Download the Free Trial](../../download/thanks.html) to test your own STEP and DXF nests offline.

## 3. Thermal-ALNS Destroy and Repair Inside Cut-Order Dependency Bounds

Local single-part and short-block moves shift one part or a small run at a time. On a dense row of parallel `12:1` strips, local moves get trapped because a single strip cannot cool down unless a whole cluster re-interleaves across opposite flanks together.

RotaryCAM v1.6 pairs SA with **Adaptive Large Neighborhood Search (ALNS)** macro-moves that pull out a small batch `R` of `q` parts and re-insert them across the sheet while respecting the nest's **cut-order dependency graph** (a directed acyclic graph, or DAG, tracking which parts must be cut before others). During G-code generation, Distortion-ALNS operates at the nested-part level where those dependency edges enforce Matryoshka part-in-part containment (cutting inner nested parts before their enclosing parent cutout), while intra-part hole-before-perimeter and drop-partition chop ordering are enforced by separate planner stages outside the ALNS graph.

For any nest of `n >= 4` parts (at the default max batch size of `8`), each macro-move removes `q` parts bounded by `2 <= q <= min(8, max(2, floor(0.15 * n)), n - 1)` and rebuilds the sequence in three steps:

1. **Choose which parts to pull out:** Adaptive roulette weights (`rho = 0.15`) learn during the run which of three removal strategies unlocks the biggest drop in distortion: pulling out the hottest thermal clusters, pulling out the highest-distortion parts, or pulling out a spatially grouped cluster of neighboring parts (using a deterministic bias so the same nest always explores the same candidates).
2. **Compute exact legal insertion windows:** For each removed part, the optimizer checks the current positions of its already-placed prerequisites and dependents to find the exact range of legal slots where it can land without breaking containment order.
3. **Re-insert with greedy or lookahead repair:** Two repair operators re-place the removed parts inside those legal windows (checking up to 16 evenly spaced candidate slots when a window is wide):
   - **Greedy minimum-cost insertion** pre-sorts the removed batch in dependency order and drops each part into its lowest-cost legal slot.
   - **2-regret lookahead insertion** dynamically selects at each step among all currently prerequisite-ready parts in the removed batch, placing whichever part would suffer the largest cost penalty if forced into its second-best slot instead of its best.

Because every part is only evaluated inside its exact legal window between its prerequisites and dependents, Matryoshka containment stays 100% intact with zero wasted infeasible moves.

## 4. Responsive Sequencing, Repeatable Cut Orders, and Shop Controls

- **Fast incremental re-scoring:** Rather than re-evaluating the entire sheet on every trial move, the optimizer updates only the local thermal neighborhood (the 32 nearest neighbors) and runs an exact full-sheet resync every 32 accepted moves so scoring drift stays below `1e-5`. That keeps sequencing responsive as you adjust distortion weight or slat pitch.
- **Bounded effort and repeatable cut orders:** Macro ALNS moves run on a fixed cadence (every 64 local move attempts, capped at 25% of the local search evaluation budget) and add zero overhead when Distortion-ALNS is turned off (the default). Because the solver avoids hash-order or wall-clock randomness, reopening a job produces the exact same cut order every time across desktop and browser builds.
- **Built-in distortion safety checks:** The distortion solver ships with four automated safety checks in its verification suite: containment order never breaks, final sequence quality never degrades from the starting order, incremental scoring stays locked to full recalculation, and high-bow or high-buckling slender strips are flagged. Wiring these checks into live G-code compile diagnostics is currently in progress ahead of the final v1.6 release.
- **Studio and MCP controls:** The Distortion-ALNS toggle, Distortion Weight, Slenderness Threshold, and Oil-Canning Buckling Limit all support `⋮` user-preference defaults, Parametric Timeline Undo/Redo, and MCP configuration via `update_flat_sequence_settings`. To populate pack sequence telemetry in Studio or MCP, keep **Smart Heat & Rapid Cut Order** enabled alongside Distortion-ALNS; enabling Distortion-ALNS alone leaves pack telemetry empty. In Studio, the sequence badge displays estimated maximum banana bow deflection (in mm). For automated MCP workflows, `update_flat_sequence_settings`, `get_pack`, and `inspect_sheet_scrap_corridors` return the full `jointSequenceTelemetry` payload, including both `maxBananaBowMm` and `maxBucklingRatio`.

## Shop-Floor Takeaways

- Enable both **Smart Heat & Rapid Cut Order** and **Distortion-ALNS** on nests with long narrow strips (`L / W > 6`), stainless or aluminum sheet, or thin gauge plate prone to slat-span oil-canning.
- Check the Studio bow deflection badge before posting G-code on tight-tolerance weldments (and inspect `maxBananaBowMm` and `maxBucklingRatio` via MCP pack telemetry if you run automated quoting or nesting pipelines).
- If estimated bow or buckling remains high after sequencing, raise the distortion weight, widen strip spacing, or verify that your configured slat pitch matches your table.
- Save your table's thresholds once via the `⋮` preference menu so future nests inherit them automatically.

## Try RotaryCAM on Your Own Parts

You do not need to wait for v1.6 to see how RotaryCAM sequences your flat sheets, tubes, and bevels. Grab the offline installer, load your own STEP or DXF files, and verify the simulated cut path and G-code before burning steel.

[Download the Free Trial](../../download/thanks.html)
