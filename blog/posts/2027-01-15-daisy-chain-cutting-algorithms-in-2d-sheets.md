---
title: "Designing Daisy-Chain & Bridge Cutting Algorithms in 2D Flat Sheets"
date: 2027-01-15
slug: daisy-chain-cutting-algorithms-in-2d-sheets
description: "Cut 70-90% fewer pierces on 1/4 in to 1/2 in plate without gouging neighbors, tipping small parts, or diving your THC, using serpentine scrap runners, Eulerian micro-bridges, and Matryoshka part-in-hole chaining."
tags: [daisy-chain, micro-bridge, flat-sheet-nesting, cnc-plasma, consumable-life, plasma-cam]
author: "Raphael Randschau"
image: /blog/assets/daisy-chain-2d-sheets-og.png
cta_kicker: "CHAIN & BRIDGE CUTTING IN ROTARYCAM v1.0"
cta_title: "Run one pierce through a row of your own gussets"
cta_text: "Drop in DXF parts, link them with daisy-chain or micro-bridge cuts (Pro Shop), check every link in 3D, and post offline."
---

On `1/4 in` (`6.35 mm`) to `1/2 in` (`12.7 mm`) steel plate, **piercing is what kills your plasma consumables**. Every time the torch fires cold into solid steel, molten blowout blasts back onto the shield cap, erodes the hafnium electrode emitter, and burns `0.5` to `1.5 seconds` of pierce delay plus IHS touch-off overhead. On a `4x8 ft` sheet packed with 80 gussets and washers, 80 separate outer pierces burn more electrode life than the entire rest of the cut path combined.

The shop-floor cure is **2D daisy-chain and micro-bridge cutting**: pierce once, keep the arc lit, and sweep cleanly across an entire strip or cluster of nested parts. The hard part is doing it safely on irregular, concave, and part-in-hole nested shapes without gouging a neighbor, reversing plasma swirl direction, diving the THC at bridge junctions, or letting a link cross an interior bolt hole.

As part of RotaryCAM's unified 4-axis rotary tube and 2D flat-plate CNC plasma CAM engine, our 2D chain-and-bridge planner solves all three regimes offline right at the table: **Serpentine Scrap Runners**, **Eulerian Tree-Walk Micro-Bridges**, and **Matryoshka Part-in-Hole Sibling Chaining**.

![Three-panel architecture diagram showing serpentine scrap-margin runners linking aligned parts in one pierce, Eulerian spanning-tree twin micro-bridges keeping parts attached to the skeleton, and Matryoshka part-in-hole sibling chaining inside host cutouts](../assets/daisy-chain-2d-sheets-overview.png "2D flat-sheet daisy-chain and micro-bridge cutting (click to zoom). Left: serpentine scrap-margin runner (dashed amber corridor) linking CW torch-on outer contours (cyan) from a single pierce. Center: Eulerian tree-walk twin micro-bridge rails with 3-tier lead-in clearance. Right: Matryoshka sibling chaining strictly inside a host part's interior cutout.")

## 1. Serpentine Scrap-Margin Runners (Zero Tab Cleanup on Heavy Plate)

When parts sit in roughly aligned rows or columns with clean scrap corridors between them (especially on `1/4 in` to `1/2 in` plate where grinding off thick steel bridges would eat up `$45–$85/hr` in flap-disc labor), **serpentine chain cutting** links outer contours into one continuous torch-on path while severing every finished part completely free:

- **Interior holes first, CW swirl on every part:** All interior bolt holes and slots cut before the outer chain fires. Every part's outer loop is normalized clockwise (CW), keeping the square plasma swirl edge on the finished part and the bevel in the scrap.
- **Tangent arc entry & exit into the scrap corridor:** At each part's optimal boundary anchor, the torch exits on a tangent lead-out arc into the scrap corridor, cruises along collision-checked waypoints to the next part, and arcs tangentially onto the next outer contour with zero bridge nubs left on the part.
- **Zero gouging & automatic THC lock across transitions:** Every runner segment is checked against all part polygons, interior hole obstacles, and already-committed kerf paths; blocked corridors split cleanly into separate strips (which also bounds continuous-arc heat buildup across the skeleton). Across every tight tangent arc (`R < 15 mm`), sharp bridge mouth (`> 10°`), and kerf-proximity junction, RotaryCAM's post-processor automatically locks THC (`M63`/`M62` synchronous outputs or controller THC-off), and pairs directly with our [10 kHz hardware THC's active corner and anti-dive tracking](../active-corner-and-small-hole-tracking-in-hardware-thc/) so arc-voltage spikes never dive the nozzle into the plate.

## 2. Eulerian Tree-Walk Micro-Bridges (Anti-Tip-Up for Small Parts)

For small thin-to-medium gauge (`16 ga` to `1/4 in`) gussets, tabs, or washers that would otherwise **tip up on the slats** and trip the torch breakaway on the next rapid move, **micro-bridge cutting** leaves a narrow solid steel ligament linking adjacent parts together as one rigid cluster until you snap them apart off the table. On heavier plate (`>= 3/8 in` / `10 mm`), operators can use serpentine runners for zero cleanup, or leave auto-bridging off and drop **manual drag-line bridges** only on specific small parts (where RotaryCAM automatically injects `R >= 0.25 * kerf` junction micro-fillets and corner speed caps).

Building a valid single-pierce micro-bridge loop over an arbitrary cluster of parts follows three physical steps:

1. **Build an obstacle-clear bridge spanning tree:** Find shortest-distance anchor pairs between neighboring parts within the maximum link distance (default `25 mm` / `1 in`) whose twin parallel bridge rails clear all other contours and interior holes. Bridge width is floored at a physical kerf-plus-thickness minimum (`3.5 mm` on `3 mm` steel / `1.5 mm` kerf; `7.0 mm` on `10 mm` plate / `2.0 mm` kerf) so heat never burns through the ligament.
2. **Select the safest root & lead-in using 3-tier clearance physics:** Before piercing the cluster, the root selector evaluates every candidate boundary anchor against physical plate-pierce ligament bounds (all dimensions in **millimeters**) to prevent pierce-puddle blowout into an adjacent finished part edge:

```rust
// All inputs and returned clearances are in millimeters (mm).
fn compute_lead_clearance_metrics(thickness: f64, kerf_width: f64) -> (f64, f64, f64) {
    let k = kerf_width.max(0.0);
    let t = thickness.max(0.5); // 0.5 mm (~24 ga) minimum sheet gauge floor
    let d_pierce_min = CAMAutoDefaults::d_pierce_min(t, k);
    // Physical web ligament preventing heavy-plate pierce-puddle blowout into neighbors
    let w_lig = (1.5 * t).max((2.0 * k).max(d_pierce_min - k));
    let delta_clear = k + w_lig;
    let min_physical_floor = k + 0.5 * d_pierce_min;
    (w_lig, delta_clear, min_physical_floor)
}
```

3. **Walk the spanning tree in a single [Eulerian tour](https://en.wikipedia.org/wiki/Eulerian_path):** Starting at the chosen root anchor, the torch cuts clockwise around Part `A` until it reaches the outgoing bridge rail to Child `B`, crosses into `B`, recursively walks all of `B`'s children, returns across the parallel return rail back onto `A`, and finishes `A`'s remaining perimeter, completing the entire cluster in **one continuous pierce** with zero backtracking over kerf voids!

## 3. Matryoshka Part-in-Hole Sibling Chaining

True-shape nesters love packing small washers, brackets, and tabs *inside* the large interior cutouts of bigger frames (part-in-hole / Matryoshka nesting). Naively running a global chain planner across the whole sheet would try to bridge a nested inner washer straight *through* the outer host frame's solid steel!

Our **Matryoshka Cutout Chain-Bridge Planner** prevents that automatically:

- **Innermost enclosing host classification:** Every piece in the nest is tested against larger parts' interior cutout loops and assigned to its smallest-area enclosing host cutout (or top-level exterior).
- **Per-cutout sibling chaining:** Whenever a host cutout contains `>= 2` nested sibling parts, those siblings are chained or micro-bridged **strictly inside the host cutout's CCW boundary** and cut *before* the host cutout drops free.
- **Strict wall-encroachment rejection:** Every candidate link and lead-in is verified to stay strictly inside the host cutout polygon with full kerf margin; any bridge that encroaches on the host cutout wall is rejected immediately, falling back cleanly to a safe singleton cut.

On our opening **`4x8 ft` 80-gusset `3/8 in` plate nest** (8 strips/clusters), the shop-floor savings add up immediately:

| Metric (80-Part `3/8 in` Plate Nest) | Standard Individual Pierces | RotaryCAM Serpentine / Chain Nest |
| --- | --- | --- |
| **Outer-Contour Pierces** | `80` | `8` (**90% fewer pierces**) |
| **IHS Touch-Offs Saved** | `0` | **`72` touch-offs eliminated** |
| **Pierce + IHS Dead Time (`~1.5 s` ea.)** | `~2 min 00 s` | **`~12 s` (~1 min 48 s saved/sheet)** |
| **Post-Cut Tab Grinding (Serpentine Mode)** | None | **Zero** (parts cut completely free) |

<details class="blog-details">
<summary>Under the hood: Eulerian tree-walk splicing, circular arc-interval guards, and clean-room architecture</summary>

RotaryCAM's serpentine scrap-margin runner planner, Eulerian tree-walk micro-bridge engine, 3-tier lead-in clearance selector, and Matryoshka cutout sibling planner are independent, clean-room Rust implementations written from scratch based on the published graph-theory and computational-geometry principles cited below:

<ol>
<li><strong>Circular arc-interval collision guards:</strong> When a parent contour hosts multiple micro-bridges (degree <code>&gt;= 2</code> in the spanning tree), each bridge attachment (<code>PartAnchorSpec</code>) claims a circular arc interval along the parent's perimeter <code>[s_start, s_end] mod P</code>. Checking circular interval overlap prevents two neighboring bridge mouths or a root lead-in from colliding on the same edge.</li>
<li><strong>Sequential spatial-index commitment:</strong> As each linked contour group is finalized, every lead-in, cut, bridge, and lead-out segment plus its pierce coordinate is committed into <code>LeadClearanceSpatialIndex</code> before planning the next cluster, guaranteeing downstream groups never route a runner across an already-cut kerf void.</li>
<li><strong>Deterministic multi-axis strip evaluation:</strong> Serpentine planning evaluates candidate strip progression axes <code>(e_par, e_perp)</code> and ranks results deterministically by total linked parts, fewest corridor crossings, and shortest total runner length using <code>BTreeMap</code> / <code>BTreeSet</code> and <code>libm</code> math for identical native and WebAssembly layouts.</li>
</ol>

</details>

## Save Your Consumables for Cutting Steel

Piercing `1/2 in` plate is the single most violent event in a plasma torch's life. Combining serpentine scrap runners for heavy plate, Eulerian spanning-tree micro-bridges for small anti-tip-up parts, and Matryoshka part-in-hole sibling chaining cuts pierce counts by 70 to 90% on dense flat nests, protects your THC at every transition, and stretches every nozzle and electrode set across dramatically more feet of steel.

<div class="blog-inline-cta" role="region" aria-label="Try 2D flat-sheet daisy-chain and micro-bridge nesting in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Daisy-chain four 3/8 in A36 gussets in one outer pierce</strong>
    <span class="blog-inline-cta-text">Open this 4-part <code class="mono">nest daisy_chain</code> + <code class="mono">qty=4</code> flat sheet in Flat Sheet view (5 total pierces vs 8 standard), or switch to <code class="mono">nest bridge</code> to inspect twin-rail micro-bridges live.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=TY1BCsIwEEX3OcUsK5SaWq26yElEZEiDHUyT2EnB3N6kduFq3ufz5y2OIgM5MaEeyRlgmrTTIsxeG2YIFnnC3EYzE1rArhfOcIQBidNDj0gOnhiUbLrzKf8RHL1-lV000O0vuX7HpI7CL9EWQfA2wa2SNchdDVXe_FPb5FPSCjVsSf7oDnMWHYpn9NbAQKiu-7bPko9q1wLSBl8" class="blog-cta-primary blog-inline-cta-btn">Open 4x 2D Daisy-Chain Sheet in Live Editor</a>
  </div>
</div>

## References

1. **Hierholzer, C., & Wiener, C. (1873).** *Ueber die Moeglichkeit, einen Linienzug ohne Wiederholung und ohne Unterbrechung zu umfahren (Eulerian Tours).* Mathematische Annalen, 6(1), 30-32. [DOI: 10.1007/BF01442866](https://doi.org/10.1007/BF01442866)
2. **de Berg, M., Cheong, O., van Kreveld, M., & Overmars, M. (2008).** *Computational Geometry: Algorithms and Applications* (3rd ed.). Springer-Verlag.
3. **Hypertherm (2020).** *ProNest Plasma Process Optimization Guide: Chain Cutting, Bridge Cutting, and Common-Line Techniques for Maximizing Consumable Life.* Hypertherm, Inc.
