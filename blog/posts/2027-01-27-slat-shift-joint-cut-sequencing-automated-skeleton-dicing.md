---
title: "Slat-Aware Nest Shifting, Joint Cut Sequencing & Ground-Safe Skeleton Dicing"
date: 2027-01-27
slug: slat-shift-joint-cut-sequencing-automated-skeleton-dicing
description: "A Road to v1.1 sneak peek at three flat-sheet plasma optimizers: O(M log M) slat-avoidance nest shifting, joint pierce-entry and thermal cut sequencing built to a 250 ms WASM-safe budget, and planar cell-dual spanning-tree skeleton dicing that never severs your work-clamp ground."
tags: [v1.1, nesting, plasma-physics, algorithms, rust, wasm]
author: "Raphael Randschau"
image: /blog/assets/slat-shift-joint-cut-sequencing-automated-skeleton-dicing-og.png
cta_kicker: "SKELETON DICING: COMING IN v1.1"
cta_title: "Try today's true-shape nesting on your own plate"
cta_text: "Slat shifting and skeleton dicing are planned for v1.1. Today, nest DXF parts with grip tabs that keep the skeleton rigid."
---

*This post is part of our **Road to v1.1** series, a behind-the-scenes sneak peek at the engineering work heading into RotaryCAM v1.1 ahead of the `v1.1rc1` release.*

Most nesting software declares victory the second your parts fit tightly on a `4x8 ft` sheet. Then you walk out to the plasma table, hit Cycle Start, and run straight into three classic shop-floor headaches:

1. Half your small bolt holes pierce dead-center on top of a `1/8 in` steel slat bar, blowing molten slag straight back into your shield cap, fouling your ohmic sensor, and welding thin parts right to the bed.
2. Disconnected cut sequencing and fixed lead-in anchors rack up extra rapid travel, pour concentrated heat into one corner until `14 ga` sheet bows up into the nozzle, and drop lead-ins right back onto the slat bars you just tried to dodge.
3. When the job finishes on `1/2 in` or `3/4 in` steel plate, you are left fighting a 250-pound jagged skeleton with a pry bar and a hand torch, because naive auto-dicing severs the work-clamp ground return halfway through the cuts or leaves bottom-lag steel fins pinning the drops together.

For RotaryCAM v1.1, we tackled all three problems together as one coupled geometry-and-physics pipeline written in deterministic, `libm`-only pure Rust so native desktop G-code generation stays clean and portable across `x86_64`, `aarch64`, and [WebAssembly](https://en.wikipedia.org/wiki/WebAssembly).

![Overview of RotaryCAM v1.1's coupled flat-sheet plasma pipeline showing O(M log M) slat-avoidance nest shifting, thermal PCGTSP cut sequencing with Viterbi lead-in selection, and cell-dual 0-1 BFS ground-safe skeleton dicing.](../assets/slat-shift-joint-cut-sequencing-automated-skeleton-dicing-overview.png "RotaryCAM v1.1 couples exact slat shifting, thermal-aware joint cut sequencing, and ground-safe skeleton dicing into one deterministic Rust pipeline (click to zoom)")

## 1. Stop Welding Parts to Your Slats: Exact `O(M log M)` Nest Shifting

Your water table's support slats are usually spaced `75` to `100 mm` (`3` to `4 in`) apart, with `3` to `6 mm` steel bars surrounded by a wider band of frozen dross and thermal slat bow. Shifting a finished nest by just `10` or `12 mm` along the sheet can slide dozens of bolt-hole pierces cleanly out of those narrow steel zones and into the open water bays between bars, without costing a single square inch of material or re-nesting a single part.

So why not just throw a standard numerical optimizer like [Nelder-Mead](https://en.wikipedia.org/wiki/Nelder%E2%80%93Mead_method) or Powell's method at the sheet shift `Δ`?

Because counting how many pierces land on top of a slat bar as you slide the nest is **not a smooth bowl**. It is a flat-topped staircase with vertical cliff drops:

```text
Table Bed (Top View)
  |  bay  | SLAT |     open water bay     | SLAT |     open water bay     |
  |       |######|                        |######|                        |
  |   o   |  x   |                        |  x   |        o               |
               ^                             ^
        pierce hits bar               pierce hits bar

Weighted Slat Penalty f(Δ)
  ^
  | ──────┐               ┌───────────┐
  |       │  flat plateau │           │   Nelder-Mead probes here, sees zero
  |       │  (slope = 0)  │           └────┐  slope, shrinks, and stalls!
  |       └─────┐   ┌─────┘                │
  |             └───┘  <-- narrow safe alley (coarse grid steps jump right over it)
  +-------------------------------------------------> Sheet Shift Δ (mm)
```

Shift the sheet by `+0.5 mm` or `-0.5 mm` inside a plateau, and the exact same pierces still sit on the exact same slats. The local derivative is strictly zero, so continuous optimizers collapse and stall on the nearest shelf. Meanwhile, stepping a coarse `2 mm` or `5 mm` grid easily hops straight over a narrow `8 mm` global-minimum alley where three different rows of bolt holes thread cleanly between bars at once.

### Exact Critical-Interval Sweep and Zero-DOF Pierce Weighting

For parallel table slats, we do not have to guess or sample blindly. Project every sensitive pierce `p_i` onto the slat normal vector `n_slat`, giving scalar position `u_i = p_i · n_slat`. Under periodic slat pitch `P_slat` and blowback band half-width `w_half = 0.5 · (bar_width + kerf)`, pierce `i` enters and exits a slat band at **exact, analytically known shift values** `Δ_enter` and `Δ_exit` inside the sheet's remaining margin slack `[Δ_min, Δ_max]`. In the same pass, the sweep also tracks exact **cut-segment-on-slat overlap length** `w_cut · L_overlap(Δ)` by emitting step events (`d_parallel`) for cut segments parallel to the slats and piecewise-linear slope-change events (`d_slope`) at cut-segment endpoints.

Sorting all pierce (`+weight_i` / `-weight_i`), parallel-cut, and endpoint-slope events and adding midpoints across any breakpoint gap wider than `0.25 mm` lets a single left-to-right 1D [`O(M log M)` sweep-line](https://en.wikipedia.org/wiki/Sweep_line_algorithm) evaluate **every distinct pierce plateau, exact cut-on-slat overlap length, and smooth mid-gap tip-up risk minimum** in microseconds, breaking flat-plateau ties toward the smallest shift `|Δ|`. (When an uncalibrated or skewed plate tilts slats off-axis, a deterministic 2D multi-start pattern search takes over cleanly.)

Even better, not every pierce deserves an equal vote:

- **Large outer contours** (such as a `12 in` gusset or frame plate) have plenty of geometric freedom: the downstream lead-in optimizer can slide that pierce `8` to `15 mm` along a straight outer edge for free. Burning sheet shift slack to rescue a flexible outer contour is wasteful.
- **Small bolt holes (`D <= 2.5 × t`)** have **zero degrees of freedom (zero-DOF)** because plasma hole physics locks their pierce dead-center before spiraling out to the cut wall. A small hole cannot walk off a slat bar on its own. Giving zero-DOF holes heavy priority weight steers the sheet shift to rescue the pierces that physically cannot move, leaving flexible perimeters to the downstream lead-in solver.

### Keeping Crooked Plates in Phase Across 2-Point Alignment

When a heavy plate lands `2.4°` crooked on the table and you align it with 2-point probing (covered in [Part 1 of this series](../plate-skew-2-point-sheet-alignment-cnc-plasma/)), the slats tilt in sheet-local coordinates to effective angle `θ_eff = θ_slat − θ_skew`. Finding where the sheet sits relative to the steel bars requires projecting the probed plate anchor onto the **machine-frame** slat normal rather than the unrotated sheet axis.

Just as critical is avoiding the **double-shift trap**: once the `O(M log M)` sweep chooses shift `Δ` in sheet-local space, the downstream lead-in solver must see the updated slat phase once and only once, never re-adding `Δ` a second time and walking lead-ins straight back onto the bars you just dodged.

## 2. Joint Pierce-Entry and Cut-Sequence Optimization Under a 250 ms WASM Budget

Traditional plasma CAM treats cut sequencing and pierce placement as two blind, disconnected steps: first sort parts by nearest centroid, then stamp a default lead-in onto each contour. On the shop floor, that split adds avoidable rapid travel, overheats tight corners on thin sheet, and plants lead-ins straight into slat bars or prior blowout craters.

In v1.1, RotaryCAM treats both decisions as one coupled problem, a **Precedence-Constrained Generalized Traveling Salesman Problem (PCGTSP)**:
- **Precedence constraints:** Interior bolt holes and cutouts must cut before their parent outer perimeter drops the part free, and Matryoshka part-in-hole siblings must cut before their host cutout releases.
- **Generalized contour choices:** Each contour is not a single fixed dot; it is a cluster of up to `K_max` legal pierce-entry anchors around its perimeter.

To keep the coupled solver fast enough for interactive workflows and portable to single-thread `wasm32`, the optimizer is engineered to stay under a strict **`250 ms` single-thread WebAssembly compute budget** (`< 82 ms` on native desktop CPUs for worst-case 500-contour nests). RotaryCAM hits that budget without sacrificing optimality by pairing a specialized thermal annealer with an exact dynamic program.

### Thermal-Aware Cut Sequencing Without 2-Opt Timestamp Drift

On `16 ga` mild steel, `14 ga` stainless, or thin aluminum, cutting ten parts back-to-back in one corner floods that zone with heat until the sheet oil-cans upward into the shield cap. RotaryCAM's [simulated annealing](https://en.wikipedia.org/wiki/Simulated_annealing) sequencer tracks cumulative per-contour cycle time `t_i` (the prefix sum of sequence-invariant per-contour durations: IHS touch-off + pierce delay + cut time, or `0.35 s + cut time` when unpierced, excluding dynamic inter-contour rapid travel since SA operates on contour centroids before Viterbi picks entry/exit anchors) and evaluates nearby heat accumulation across each contour's top `32` spatial neighbors using a finite-spot 2D diffusive Gaussian and cooling Green's kernel:

```text
ΔT_{j -> i} = [Q_j / (2 · π · ρ · c_p · t · (R_0^2 + 2·α·Δt))] · exp(-(r^2 / (2 · (R_0^2 + 2·α·Δt)) + Δt / τ_cool))
```

Starting from finite spot variance `R_0^2 = (0.5 · R_crit)^2` eliminates the `Δt -> 0` point-source singularity, while both cooling time constant `τ_cool = c_cool · t` in seconds (`c_cool` is `~1.6 s/mm` for mild steel, `~4.0 s/mm` for stainless steel, and `~0.5 s/mm` for aluminum, yielding `1.6 · t`, `4.0 · t`, and `0.5 · t` seconds so `Δt / τ_cool` stays dimensionless) and thermal diffusivity `α` (`12.0`, `4.0`, and `64.0 mm²/s`) scale with real alloy physics. Stainless conducts heat slowly (`α = 4.0 mm²/s`) and holds thermal stress roughly 2.5 times longer per millimeter than mild steel and 8 times longer than aluminum, so a `1,024`-step `libm` exponential lookup table automatically pushes stainless cuts apart across the sheet.

Here is the algorithmic catch that trips up naive Traveling Salesman solvers: **standard [2-opt](https://en.wikipedia.org/wiki/2-opt) reversals blow up incremental thermal evaluation.** Look at why on a 5-contour sub-tour:

```text
Original tour:
  A (t=0s) -> B (t=4s, d=6s) -> C (t=10s, d=3s) -> D (t=13s, d=9s) -> E
              |<---- all internal deltas depend on forward order ---->|

After 2-opt reverses [B -> C -> D] into [D -> C -> B]:
  - Internal elapsed gaps (t_C - t_B, t_D - t_C) flip sign AND change size
    because contour cycle durations (d_B, d_C, d_D) are unequal!
  - Every cooling term in the reversed block breaks -> O(L^2) full recomputation.

With 1-relocate and Or-opt (sliding contiguous blocks of 1 to 3 contours):
  A ──▶ [D] ──▶ [B -> C] ──▶ E
                 |____|
       Order and cycle durations inside [B -> C] stay IDENTICAL;
       t_i shifts strictly inside [lo..=hi] by one uniform block offset Δt,
       while suffix timestamps after hi never move at all!
```

Restricting neighborhood moves to **1-relocate** and **Or-opt** (moving intact contiguous blocks of length `1` to `3` without reversing them) preserves every internal timestamp delta inside moved blocks, enabling fast incremental scoring that easily explores hundreds of thermal layouts within the `250 ms` compute budget. To stop lookup-table and floating-point rounding drift from quietly steering the search off course over long runs, the annealer performs an exact full-energy resynchronization every `32` accepted moves, holding incremental drift below `|E_inc - E_full| <= 1e-5` across `200+` moves.

### Exact Viterbi Dynamic Programming With a Non-Regression Guarantee

Once the thermal cut sequence is fixed, selecting the best pierce entry on every contour simultaneously reduces to finding a minimum-cost path through `L` ordered contour layers of up to `K_max` candidate anchors each. RotaryCAM solves this globally in `O(L · K_max^2)` time via the [Viterbi algorithm](https://en.wikipedia.org/wiki/Viterbi_algorithm), jointly minimizing rapid travel, slat hits, and crater proximity while respecting plasma cut physics:

- **Swirl-safe loop orientation:** Outer contours stay strictly clockwise (CW) and all closed interior holes stay counter-clockwise (CCW) so right-hand plasma swirl always leaves the square, low-bevel edge on your finished part; small holes (`D <= 2.5t`) remain locked at a single center-pierce anchor (`K = 1`) while larger cutouts (`D > 2.5t`) search multiple CCW entry stations.
- **Center-kerf-only open-path reversal:** Reversing an edge-compensated open slit would flip which side of the line takes the kerf offset, ruining part geometry. Only true center-kerf open paths (such as single-line layout scribes or center-kerf slits) may reverse start and end points when doing so shaves off rapid travel.

There is one subtle hazard with sequential spatial clearance: what if an earlier contour picks a clever pierce candidate that happens to invade the footprint of a later contour's baseline default pierce, leaving the later contour boxed out? Because pairwise dynamic footprint collisions across non-adjacent contours are non-Markovian, RotaryCAM solves this in two steps: first it runs the unconstrained `O(L · K_max^2)` Viterbi DP trellis to obtain `q_viterbi`, and then it runs a forward **Protected `q_fixed = 0` Reservation Sweep** *after* Viterbi backtracking during sequential commitment. Before committing `q_viterbi[pos]`, the sweep validates it against all already-committed footprints `q_{<pos}` and all unvisited baseline default footprints (`q_fixed = 0` for `j > pos`), falling back to `q_fixed = 0` whenever a candidate would collide. Because every contour always retains its protected baseline fallback, the optimizer enforces a **hard mathematical non-regression guarantee**: total Viterbi objective `J(final)` (unary pierce-entry and slat-blowback costs plus weighted rapid travel) is strictly bounded by `J(final) <= J(baseline) + 1e-9`.

Finally, because the solver avoids all wall-clock timers, uses a fixed deterministic 64-bit pseudorandom generator (`SplitMix64`), and summarizes paths with quantized [FNV-1a](https://en.wikipedia.org/wiki/Fowler%E2%80%93Noll%E2%80%93Vo_hash_function) checksums, native `x86_64`, `aarch64`, and `wasm32` targets produce bit-identical results.

**Want cleaner nests on your plasma table today?** While v1.1's automated slat shifting and coupled thermal sequencing are heading into `v1.1rc1`, you can already run RotaryCAM's offline true-shape nesting, pierce-and-lead-in controls, and rotary/flat-sheet plasma post-processing on your own DXF and STEP jobs. [Download the Free Trial](../../download/thanks.html) and test it directly on your shop floor with zero cloud lock-in.

## 3. Automated Skeleton Dicing Without Losing Electrical Ground

Auto-chopping a finished skeleton into small, liftable squares sounds like stamping a grid of cut lines across leftover metal, right up until you run it on `1/2 in` (`12.7 mm`) or `3/4 in` (`19 mm`) plate:

- **Severing the work-clamp ground return:** Your ground clamp sits on one corner of the plate. If chop #1 slices through the web feeding the far half of the skeleton, chop #2 fires over electrically dead steel, fails pilot-arc transfer, and aborts the job.
- **Fuse-thin foil bridges:** Even if a narrow `1.5 mm` sliver of steel technically connects two webs in CAD, pushing `200` to `400 A` of cutting current through a paper-thin foil neck vaporizes it mid-cut like an electrical fuse.
- **Why primal-graph bridge detection fails:** A sheet with `N` cut-out parts has `N` holes, giving the leftover scrap web [first Betti number](https://en.wikipedia.org/wiki/Betti_number) `b_1 = N`. Almost every interior strap belongs to multiple closed cycles around parts, so individual chop lines rarely register as [graph bridges](https://en.wikipedia.org/wiki/Bridge_(graph_theory)) on their own. Greedy primal checks approve chop #1, chop #2, and chop #3, right until chop #4 cuts the final leg of a cycle and detaches an 80-pound peninsula with a dozen uncut chops stranded on it!

### Planar Cell-Dual BFS Spanning-Tree Grounding

Instead of testing one chop in isolation, RotaryCAM v1.1 switches to the [dual graph](https://en.wikipedia.org/wiki/Dual_graph) of the **final diced scrap cells**:

```text
Primal Skeleton (b_1 = N loops)      Planar Cell-Dual Graph G*
================================     =========================
[Clamp]═════╦═════════╦════════╗          ( r: Clamp Root )
  ║ (Part1) ║ (Part2) ║        ║           /             \
  ╠══chop A═╬══chop B═╣        ║      [Cell 1]═non-tree═[Cell 2]
  ║ (Part3) ║ (Part4) ║        ║         |                  |
  ╚═════════╩═════════╝        ║      [Cell 3]           [Cell 4]
                                        (leaf)             (leaf)

Primal trap: cutting A or B alone    Dual execution order:
misses cycles, yet wrong order       1. Non-tree chops FIRST (open cycles)
strands an ungrounded peninsula.     2. Tree chops POST-ORDER (leaves -> r)
```

First, **all** selected chop lines partition the sheet scrap boundary simultaneously into final diced scrap cells `{C_1, ..., C_R}`, defining the planar dual graph `G* = (V*, E*)` where each cell is a vertex, `r` is the virtual root touching the work-clamp edge, and each boundary segment between neighboring cells is a dual edge `e`. Any shared uncut metal neck narrower than `2 × r_erode` (with `r_erode = 0.5 · w_kerf + 0.5 · max(2 · w_kerf, 3.0 mm)`) is flagged non-conductive so fuse-thin foil slivers never masquerade as ground paths.

Notice the magic of dual space: **physically cutting a chop line corresponds to deleting its edge `e` from `G*`.** By multi-source seeding every clamp-touching cell at `dist = 0` and growing a `0-1` [breadth-first search (BFS)](https://en.wikipedia.org/wiki/Breadth-first_search) [spanning tree](https://en.wikipedia.org/wiki/Spanning_tree) `T` (assigning edge weight `w = 0` via `push_front` across permanent uncut conductive metal necks with `neck_width >= 2 · r_erode`, and weight `w = 1` via `push_back` across planned chop-line edges), uncut steel regions contract at zero cost so `dist` counts exact severing chop crossings. From `T`, the cut order falls out in two ironclad passes:

1. **Non-tree chops execute first (`e ∈ E* \ T`):** Deleting edges outside `T` opens every cycle in the skeleton while leaving the entire spanning tree `T` 100% intact. Not a single scrap cell disconnects during this cycle-opening pass, and every cell keeps a thick, low-resistance path straight to the clamp.
2. **Tree chops execute second in strict post-order (leaf-to-root / distal-to-proximal):** Working upward from the deepest leaves of `T` toward `r`, every tree chop `e = (parent, child)` detaches one finished scrap cell `C_k` while `parent` and every remaining uncut cell stay solidly grounded through `T`. Better still, the tree automatically hands the rapid-detour planner the exact detached scrap polygon `C_k` to mark as a tipped-scrap collision hazard, with zero extra boolean polygon subtraction!

### Protecting Thin-Kerf Parts, Heavy-Plate Bottom Arc Lag, and Thick-Plate Bevels

Even a perfectly grounded chop sequence will ruin steel if it ignores plasma kerf width and heavy-plate arc physics at cut boundaries:

```text
Side View: Heavy-Plate Chop Exit (t >= 16 mm)
  Travel ───▶     [ Nozzle ]
                      \  <── Arc column lags behind at bottom of thick plate
                       \
  Top severed ──▶ ------+   ◀── Stubborn 2-4 mm triangular bottom fin!
                       /|
  ====================+ |======== Prior Kerf Void =======
  [ATHC Lock: L - d_lock] [50% Feedrate over final 4 mm]
```

- **Single-kerf wall protection (`p + g = w_kerf`):** When a chop terminates at a kerf slot next to a finished part, leading-edge void penetration `p` plus remaining wall clearance `g` equals the kerf width `w_kerf`. Extending open-scrap cuts by `max(0.25 · t, 0.5 · w_kerf)` works into scrap or air, whereas terminating against a finished part would gouge across the kerf. RotaryCAM clamps part-wall-backed penetration from the leading kerf edge to `min(0.45 · w_kerf, max(0.15 mm, w_kerf - 0.5 mm))` (`g >= max(0.55 · w_kerf, 0.5 mm)` clearance even on narrow `w_kerf <= 1.0 mm` high-definition kerfs), relying on the 50% feed ramp rather than deep over-travel to sever bottom lag without nicking the part edge.
- **Two-stage heavy-plate bottom-lag exit (`t >= 16 mm`):** On `5/8 in` and thicker plate, bottom [plasma arc lag](https://en.wikipedia.org/wiki/Plasma_cutting) trails behind the top nozzle spot. Exiting at full speed severs the top skin while leaving a stubborn triangular steel fin pinning the scrap square together. RotaryCAM splits terminal heavy-plate exits twice: lock ATHC at margin `d_lock` (`>= 6.0 mm`) ahead of the void at `100%` cut speed, then drop to **`50%` cut feedrate** over the final `4 mm` so the bottom arc catches up vertically and shears the fin clean, followed by an explicit modal feedrate restore verified across all 19 plasma controller dialects.
- **Unidirectional comb strokes and asymmetric T-junction locks above `12 mm`:** On shared common-line grids thicker than `12 mm`, alternating serpentine rows reverse plasma swirl direction and flip bevel angles across neighboring parts. Above `12 mm`, RotaryCAM switches automatically to unidirectional skip-row comb strokes so every seam keeps the same swirl hand, wrapping each prior T-junction kerf crossing in an asymmetric ATHC lock window `[s - 2.5·k, s + max(4.5·k, 8.0 mm)]` so the arc stabilizes back onto solid steel before height control resumes.

| Optimizer Pass | Naive Failure on Real Steel | RotaryCAM v1.1 Solver | Shop-Floor & Math Guarantee |
| --- | --- | --- | --- |
| **1. Nest Slat Shift** | Nelder-Mead stalls on zero-slope plateaus; coarse grids skip narrow valleys | Exact `O(M log M)` 1D critical-interval sweep + `0.25 mm` gap midpoints + zero-DOF weighting | Global optimum shift in microseconds; skewed plates stay in phase |
| **2. Cut Sequencing** | 2-opt flips internal cooling timestamps; blind lead-ins step onto slats | Thermal SA (`1-relocate` / `Or-opt`, `32`-move resync) + `O(L · K_max^2)` Viterbi DP | Engineered to `< 250 ms` `wasm32` budget (`< 82 ms` native); `J(final) <= J(baseline) + 1e-9`; bit-identical `x86_64` / `wasm32` |
| **3. Skeleton Dicing** | Primal bridge checks miss cycles (`b_1 = N`); ground drops; heavy-plate fins stick | Cell-dual `0-1` BFS spanning tree (necks `< 2 · r_erode` dropped) + 2-step `50%` exit ramp | Ground preserved to the final leaf; zero bottom-lag fins; swirl-safe above `12 mm` |

<details>
<summary>Technical Deep-Dive: Clean-room formulation of the coupled v1.1 pipeline</summary>

RotaryCAM's critical-interval slat-shift sweep, thermal PCGTSP solver (`1-relocate` / `Or-opt` + Viterbi DP), and planar cell-dual skeleton-dicing planner are independent clean-room Rust implementations written from scratch from standard computational-geometry, dynamic-programming, and graph-theory primitives.

```text
1. Exact Slat-Shift Sweep
  - Project pierces onto slat normal -> periodic [Δ_enter, Δ_exit] (half-width 0.5*(bar + kerf))
  - Track exact cut-segment-on-slat overlap w_cut * L_overlap(Δ) via d_parallel steps & d_slope endpoints
  - Weight zero-DOF holes (D <= 2.5 * t) heavily over outer contours
  - Sweep sorted events + (> 0.25 mm) midpoints in O(M log M); pick min cost with |Δ| tie-break
  - Skewed off-axis plates fall back to deterministic 2D pattern search

2. Coupled Thermal PCGTSP + Viterbi DP
  - Diffusive Green's kernel: Q / (2*pi*rho*c_p*t*(R_0^2 + 2*alpha*Δt)) * exp(-(r^2 / (2*(R_0^2 + 2*alpha*Δt)) + Δt / τ_cool))
    with τ_cool = c_cool * t in seconds (1.6*t, 4.0*t, 0.5*t s)
  - Or-opt (len 1..3) + 1-relocate keep internal block cycle-time deltas intact inside lo..=hi
  - Exact energy resync every 32 moves; post-Viterbi forward reservation sweep protects unvisited baseline q_0
  - Guarantees J(final) <= J(baseline) + 1e-9 across L * K_max^2 trellis

3. Planar Cell-Dual Grounding Order on G* = (V*, E*)
  1. Partition scrap boundary across all chops into cells V*; drop necks < 2 * r_erode
  2. Multi-source seed clamp-touching cells at dist = 0; grow 0-1 BFS tree T
     (w = 0 via push_front across uncut conductive necks >= 2 * r_erode; w = 1 via push_back across chop edges)
  3. Cut non-tree chops e in (E* \ T) first (opens cycles; 100% grounded)
  4. Cut tree chops in T post-order (leaves -> r); log detached cell C_k
```

Every active chop retains a wide, low-resistance conductive path straight to the work clamp right up to the moment the final leaf drops free.

</details>

## Wrapping Up the Road to v1.1

Across all five installments of the **Road to v1.1** series, every piece connects into one offline workflow built for real steel:

- [Part 1](../plate-skew-2-point-sheet-alignment-cnc-plasma/): Safe 2-point plate alignment without tripping plasma touch-off on 16 of 19 controllers or halting strict arc interpreters.
- [Part 2](../interactive-nesting-canvas-wasm-tipup-live-pack/): One shared pure-Rust plasma physics kernel powering 60 FPS WebAssembly canvas collision, tip-up, and scrap checks alongside native "Pack Tighter" compaction with zero preview drift.
- [Part 3](../zero-cleanup-step-assemblies-hardware-triage-xcaf-materials/): Zero-cleanup multi-material STEP assembly imports that dodge the `1,000 kg/m³` water trap and preserve weld-bung witness context.
- [Part 4](../rotation-equivariant-3d-cad-ai-rust-wasm/): Exact `SO(3)`-equivariant B-Rep stock recognition in dependency-free, WebAssembly-portable pure Rust that works cleanly at any 3D angle while preserving left/right-hand chirality.
- **Part 5 (this post):** Exact slat-shift avoidance, `250 ms`-budgeted thermal-aware joint cut sequencing, and ground-safe skeleton dicing with bottom-lag cleanup.

Everything is built around one shop-floor goal: cutting real steel offline at your plasma table with fewer ruined sheets, longer consumable life, and zero babysitting. Stay tuned as these capabilities land in `v1.1rc1`.

Ready to put RotaryCAM to work on your table before `v1.1rc1` ships? [Download the Free Trial](../../download/thanks.html) to run offline true-shape nesting, rotary tube coping, and shop-ready plasma G-code on your own parts today.

## References

1. **Kirkpatrick, S., Gelatt, C. D., & Vecchi, M. P. (1983).** *Optimization by Simulated Annealing.* Science, 220(4598), 671-680. [DOI: 10.1126/science.220.4598.671](https://doi.org/10.1126/science.220.4598.671)
2. **Forney, G. D. (1973).** *The Viterbi Algorithm.* Proceedings of the IEEE, 61(3), 268-278. [DOI: 10.1109/PROC.1973.9030](https://doi.org/10.1109/PROC.1973.9030)
3. **de Berg, M., Cheong, O., van Kreveld, M., & Overmars, M. (2008).** *Computational Geometry: Algorithms and Applications* (3rd ed.). Springer.
4. **Cormen, T. H., Leiserson, C. E., Rivest, R. L., & Stein, C. (2022).** *Introduction to Algorithms* (4th ed.). MIT Press.
