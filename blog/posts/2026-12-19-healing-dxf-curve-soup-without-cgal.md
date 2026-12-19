---
title: "Skip the CAD Cleanup: Auto-Healing Dirty Plasma DXFs, Post-Kerf G2/G3 Arcs, and Smart Scribe Paths"
date: 2026-12-19
slug: healing-dxf-curve-soup-without-cgal
description: "Stop paying the AutoCAD OVERKILL and PEDIT tax on customer DXFs. Here is how RotaryCAM auto-heals dirty 2D files, preserves exact bolt holes, fits post-kerf G2/G3 arcs, and merges scribe paths in milliseconds."
tags: [engineering, dxf, geometry, rust, plasma]
author: "Raphael Randschau"
image: /blog/assets/healing-dxf-curve-soup-og.png
cta_kicker: "DXF/SVG AUTO-HEAL IN ROTARYCAM v1.0"
cta_title: "Drop your dirtiest customer DXF in and skip the CAD cleanup"
cta_text: "Import a messy DXF or SVG, let it close gaps and strip double lines, and post smooth G2/G3 arcs offline."
---

Every CNC plasma, laser, and waterjet operator knows the pain of opening a customer-supplied DXF (or an Illustrator or CorelDRAW export) and watching a five-minute bracket turn into a twenty-minute cleanup job. One double-drawn line forces your plasma torch to fire a second time over an open kerf, lose arc transfer, and dive straight into the plate. A `0.04 mm (0.0016")` gap at a T-junction stops your CAM software from closing the loop. A tiny self-intersecting bowtie flips the loop area negative and puts kerf compensation on the wrong side of the line, scrapping the part.

Most shops handle dirty files by paying the "CAD cleanup tax": bouncing back into AutoCAD, QCAD, or Inkscape to run `EXPLODE`, `OVERKILL`, and `PEDIT -> Join`, then zooming in 500% hunting for stray crossings before CAM will even assign an inside/outside kerf. Built-in CAM cleanup tools usually just snap nearby endpoints together, which completely misses double-drawn lines, T-junctions, and figure-eight bowties, or freezes your shop PC when someone sends over a 30,000-segment spline logo.

We built [RotaryCAM](../../)'s 2D geometry engine from scratch so you can drop raw customer DXFs and SVGs straight onto the sheet without opening CAD first. Every import runs through three automated passes in milliseconds:

1. **Layer-Safe Contour Auto-Healing:** Closes micro-gaps, trims T-junctions, strips duplicate overlapping lines, and untangles self-intersecting loops on import, while keeping **Cut** and **Scribe** layers strictly isolated so a bend line never slices a part perimeter in half. A non-blocking **Auto-Heal Diagnostics Banner** reports every repair made and gives you a one-click **Outer Envelope Union** toggle when overlapping shapes need to be welded into one silhouette.
2. **Post-Kerf `G2`/`G3` Arc Fitting:** Compresses choppy spline chords **5x to 20x** into smooth circular arcs *after* kerf compensation, lead-ins, tabs, and THC lock zones are applied, while leaving true bolt holes as untouched single circles.
3. **Tool-Safe Scribe Merging:** Cuts redundant Z-axis lifts by **40% to 80%** on exploded stencil text and layout grids, strictly enforcing zero back-tracing on carbide drag-tips and plasma markers so you never snap a stylus or gouge a plate.

![Three-panel overview of RotaryCAM's DXF auto-healing pipeline: raw DXF curve soup defects on the left, layer-safe contour healing with clockwise plasma outer cuts and counter-clockwise bolt holes in the center, and post-kerf G2/G3 arc fitting plus continuous scribe trail merging on the right](../assets/healing-dxf-curve-soup-overview.png "Panel 1: Common broken DXF defects (double-drawn edges, T-junctions with micro-gaps, self-intersecting bowties, and scribe text crossing cut walls). Panel 2: RotaryCAM isolates cut and scribe layers first, heals overlapping geometry without faceting bolt holes, and orients loops for clockwise plasma swirl (CW outer cuts, CCW interior holes). Panel 3: Downstream, post-kerf arc fitting compresses micro-chords into smooth G2/G3 arcs while continuous scribe merging collapses exploded strokes.")

## Try It Live in Your Browser (Drop Any DXF or SVG)

Because RotaryCAM's 2D engine is written in pure Rust with zero bloated C++ or CGAL dependencies, the exact same auto-healer, `G2`/`G3` arc fitter, and scribe optimizer run right here in your browser inside a **~200 KB gzipped WebAssembly binary**. Click one of the broken DXF presets below or drop your own `.dxf` or `.svg` file (processed 100% locally on your machine, never uploaded):

<div id="dxf-healer-playground" class="dxf-demo">
  <div class="dxf-demo-header">
    <div class="dxf-demo-presets">
      <button type="button" class="dxf-demo-btn is-active" data-preset="bracket">1. Broken Bracket Soup</button>
      <button type="button" class="dxf-demo-btn" data-preset="curves">2. Overlapping Curves &amp; Arcs</button>
      <button type="button" class="dxf-demo-btn" data-preset="scribe">3. Exploded Scribe Plate</button>
      <button type="button" class="dxf-demo-btn" data-preset="gusset">4. Mountain-Truss Bracket (.svg)</button>
    </div>
    <label id="dxf-dropzone" class="dxf-demo-dropzone">
      <span>Drop .dxf / .svg (or click)</span>
      <input id="dxf-file-input" type="file" accept=".dxf,.svg">
    </label>
  </div>
  <div class="dxf-demo-controls">
    <label>Overlapping loops:
      <select id="dxf-policy">
        <option value="split">Split Simple Loops</option>
        <option value="union">Outer Envelope Union</option>
      </select>
    </label>
    <label>Scribe head:
      <select id="dxf-scribe-head">
        <option value="drag_tip">Drag-Tip (0.0 mm overtrace)</option>
        <option value="pneumatic">Pneumatic Air-Scribe (&lt;= 4.0 mm)</option>
        <option value="plasma_mark">Plasma Mark (0.0 mm strict)</option>
      </select>
    </label>
    <label>Fallback units:
      <select id="dxf-units">
        <option value="metric">mm</option>
        <option value="imperial">inches</option>
      </select>
    </label>
    <label>
      <input id="dxf-show-biarcs" type="checkbox" checked> Highlight G2/G3 arcs
    </label>
  </div>
  <div id="dxf-banner" class="dxf-demo-banner">Loading pure-Rust WebAssembly healer...</div>
  <div class="dxf-demo-canvases">
    <div class="dxf-demo-pane">
      <div class="dxf-demo-pane-head">
        <span>Before (Raw Input)</span>
        <span class="dxf-demo-legend">White: Cut | Purple: Scribe | Red: Air hops</span>
      </div>
      <canvas id="dxf-canvas-before"></canvas>
    </div>
    <div class="dxf-demo-pane">
      <div class="dxf-demo-pane-head">
        <span>After (Healed)</span>
        <span class="dxf-demo-legend">Green: Outer | Cyan: Hole | Purple: Scribe | Orange: Open | Gold: G2/G3 Arc</span>
      </div>
      <canvas id="dxf-canvas-after"></canvas>
    </div>
  </div>
  <div class="dxf-demo-metrics">
    <div class="dxf-demo-metric">
      <div class="dxf-demo-metric-label">Runtime</div>
      <div id="dxf-m-time" class="dxf-demo-metric-val">...</div>
      <div id="dxf-m-time-sub" class="dxf-demo-metric-sub"></div>
    </div>
    <div class="dxf-demo-metric">
      <div class="dxf-demo-metric-label">Auto-Heal Repairs</div>
      <div id="dxf-m-repairs" class="dxf-demo-metric-val">...</div>
      <div id="dxf-m-repairs-sub" class="dxf-demo-metric-sub"></div>
    </div>
    <div class="dxf-demo-metric">
      <div class="dxf-demo-metric-label">G2/G3 Arc Fit</div>
      <div id="dxf-m-biarcs" class="dxf-demo-metric-val">...</div>
      <div id="dxf-m-biarcs-sub" class="dxf-demo-metric-sub"></div>
    </div>
    <div class="dxf-demo-metric">
      <div class="dxf-demo-metric-label">Scribe Savings</div>
      <div id="dxf-m-scribe" class="dxf-demo-metric-val">...</div>
      <div id="dxf-m-scribe-sub" class="dxf-demo-metric-sub"></div>
    </div>
  </div>
</div>
<script src="../assets/dxf-healer-demo.js" defer></script>

## Five Broken DXF Traps (And What Happens on Steel)

Before touching a single millimeter of toolpath, RotaryCAM splits your file by process layer (**Cut** vs. **Scribe**). That single rule prevents a classic shop-floor disaster: a part number or bend-line scribe crossing a plate perimeter will never slice a cut contour in half.

From there, the auto-healer handles the five defects that break plasma and laser tables most often:

| Broken DXF Defect | What Happens on a Plasma Table | How RotaryCAM Fixes It Automatically |
| --- | --- | --- |
| **Double-drawn overlapping lines** | Torch cuts the same edge twice, loses the arc over open kerf, and triggers a THC dive or nozzle blowout. | Merges coincident lines, arcs, and Bezier curves within `0.025 mm (0.001")` and `0.5 deg` tangent alignment. |
| **Open micro-gaps & T-junctions** | Contour stays open, kerf side cannot be assigned, and interior holes are missed. | Stitches open endpoints within `0.05 mm (0.002")` (capped at `0.10 mm` max cluster spread) and resolves T-junctions cleanly. |
| **Self-intersecting bowties** | Signed area flips sign, putting kerf compensation on the good side of the part. | Splits figure-8 loops into valid simple loops (default), or merges overlapping cut loops via one-click **Outer Envelope Union** while preserving interior holes. |
| **Hairline slivers & `NaN` garbage** | Zero-area triangles stall kerf offsetters or inject bogus pierces. | Strips non-finite coordinates up front and removes micro-slivers narrower than `0.04 mm (0.0016")` or smaller than `0.01 mm^2`. |
| **Exploded `LINE`-soup curves & text** | Micro-segments starve controller look-ahead buffers; exploded scribe text wastes 15 to 30 seconds per part in Z-lifts. | Fits post-kerf `G2`/`G3` arcs on smooth curves and merges scribe strokes into continuous trails. |

### Will Auto-Heal Silently Alter My Part Dimensions (or Delete Open Relief Cuts)?

Fabricators have been burned for decades by aggressive DXF "cleanup" tools that silently warp parts or erase intentional features. RotaryCAM enforces three strict geometric trust boundaries:

- **Micro-gap stitching stops at `0.05 mm (0.002")`:** That is roughly 1/30th of a typical plasma kerf, enough to close CAD export fuzz without ever shifting real part dimensions. If a hand-drawn Illustrator or CorelDRAW file has a larger missed-snap gap (say `0.5 mm / 0.020"`), RotaryCAM refuses to silently yank the walls together. Instead, it keeps the contour open and flags it right in the **Auto-Heal Diagnostics Banner** so you see it immediately at the desk rather than discovering a missed cut at the table.
- **Intentional open cuts stay intact:** Legitimate open cut chains `0.20 mm (0.008")` and longer, such as single-kerf bend-relief slits, decorative art lines, and skeleton crop cuts, are preserved as open cuts and never stripped out as "unclosed errors."
- **True bolt holes are never faceted:** Exact DXF circles stay exact analytic circles all the way through healing, so bolt-hole recognition, synchronous hole feedrate slowdowns, center-pierce lead-ins, and low-taper hole strategies work exactly as expected on structural plates.

## How We Heal Tangled Curves Without Freezing Your Shop PC

Traditional CAM engines struggle when lines, true arcs, and splines overlap because floating-point rounding errors turn grazing tangent touches into broken loops or flipped inside/outside kerf sides. Heavy desktop packages bolt on massive legacy C++ math kernels (like [CGAL](https://en.wikipedia.org/wiki/CGAL)) to brute-force curve-against-curve intersections, while lightweight tools convert every arc into tiny straight-line facets before cleaning, turning smooth bolt holes into polygons.

RotaryCAM takes a cleaner geometric approach inspired by [SIGGRAPH 2026 research](https://doi.org/10.1145/3811357): it subdivides only the tangled trouble spots with straight reference lines, solving exact curve-to-line intersections without approximating your geometry. **Clean CAD plates bypass the healer in under 1 millisecond** (even multi-hole plates with 10,000 entities). On messy files, closed contours automatically orient for clockwise plasma swirl (**CW outer cuts, CCW interior holes**, keeping the squarest cut edge on your finished part), and strict memory and node caps ensure a corrupted 50,000-node customer logo never locks up your workstation.

## Smooth `G2`/`G3` Arc Fitting After Kerf & THC Rules (No Corner Stutter, No `Error 33`)

Healing the DXF gives you clean closed loops, but spline-heavy signs and brackets still contain hundreds of tiny `0.3 mm` to `1.5 mm` `G1` chords. On SimCNC, LinuxCNC, GRBL, and Mach3, dense micro-chords starve the controller's look-ahead buffer, causing velocity stutter, wider kerf, extra bottom dross, and false THC corner-lock trips.

A common CAM mistake is fitting `G2`/`G3` arcs *during DXF import*. On a plasma table, pre-kerf arcs are immediately invalidated by software kerf offsetting, swirl-direction reversal, pierce relocation, lead-in/lead-out splicing, nested sheet rotation, micro-tabs, and dynamic THC lock zones.

Instead, RotaryCAM runs multi-span arc fitting **post-kerf and post-THC**, strictly inside uniform flat `G17` runs that never straddle an early `M5` torch-off, a THC lock transition, a lead-in boundary, an injected macro, or a modulated feedrate ramp. True bolt holes stay untouched single circles; arc fitting only compresses fragmented splines and polyline chords:

```text
BEFORE (25 tiny G1 micro-chords across one spline sweep):
G1 X12.400 Y41.120 F2400
G1 X15.180 Y42.706
G1 X18.040 Y43.986
... (21 more micro-chords starving look-ahead) ...
G1 X78.110 Y40.702

AFTER (3 tangent-continuous G2/G3 arcs, <= 0.02 mm / 0.0008" radial error):
G1 X12.400 Y41.120 F2400
G2 X41.312 Y44.136 I17.472 J-27.404
G3 X58.692 Y43.476 I9.680 J25.740
G2 X78.110 Y40.702 I6.650 J-22.800
```

Every fitted arc is clamped to strict controller safety limits (`0.5 mm / 0.02"` minimum radius up to `5,000 mm / 196.8"` for `I/J` mode and `1,250 mm / 49.2"` for `R`-word mode) and checked against unit-aware rounding tolerances (`0.005 mm` for metric `G21`, `0.0004"` for imperial `G20`) with automatic `G1` fallback for `G91` incremental arcs so controllers never throw GRBL `Error 33` or arc-endpoint faults.

## Continuous Scribe Pathing Tuned for Your Marking Head

Part numbers, bend lines, and weld layout grids frequently arrive as exploded AutoCAD `LINE` soup. Sending those strokes straight to the table forces your Z-axis to plunge, dwell, lift, and rapid back and forth dozens of times per part.

RotaryCAM merges connected scribe strokes into the minimum number of continuous passes and reorders rapid hops to cut air-travel by **20% to 45%**, while obeying **real scribe head physics**:

- **Carbide Drag-Tip (default) & Plasma Marking (`0.0 mm` overtrace, strictly enforced):** A spring-loaded carbide drag-tip (like an EasyScribe) can snag or snap if back-traced 180 degrees down an existing groove, and a plasma-mark arc will melt a gouge if it double-traces. Both modes enforce **zero overtrace**, covering every stroke exactly once. On exploded DXF `LINE`-soup grids and text, that alone eliminates **40% to 80%** of pen lifts.
- **Pneumatic Air-Scribe (bounded overtrace up to `4.0 mm / 0.16"`):** A vibrating pneumatic tungsten-carbide stylus leaves an imperceptible hairline when back-tracing a short stem on letters like `H`, `E`, `F`, `A`, `R`, or `T`, while saving a `250 to 350 ms` Z-retract and air-dwell cycle every time. Bounded shortest-path overtrace cuts another **25% to 45%** of lifts on stick-font labels.

<details>
<summary>Under the hood: Pure-Rust BSP planar maps, Shewchuk predicates, symplectic biarcs, and Eulerian matching</summary>

All three stages are independent clean-room implementations written from scratch in pure Rust from the published mathematics (zero CGAL, C++, or external reference code), using deterministic `BTreeMap` / `BTreeSet` collections and `libm`-backed math so native desktop builds and `wasm32-unknown-unknown` produce bit-identical results.

<ol>
  <li>
    <strong>Exact Curve-Line BSP Splitting &amp; DCEL Face Extraction (<a href="https://doi.org/10.1145/3811357">Fuchs &amp; Crane 2026</a>; <a href="https://en.wikipedia.org/wiki/Adaptive_precision_floating-point_arithmetic">Shewchuk 1997</a>):</strong>
    An <code>O(N log N)</code> edge-level X-sweep bypasses clean non-intersecting contours (including multi-hole plates) in under 1 ms. Messy components undergo finiteness sanitization (<code>is_finite()</code>, <code>radius &gt; 1e-6</code>, <code>|det(M)| &gt; 1e-12</code>) and degree-1 open-endpoint stitching (<code>0.05 mm</code>, capped at <code>0.10 mm</code> cluster diameter). Each <a href="https://en.wikipedia.org/wiki/Binary_space_partitioning">BSP</a> node splits a convex cell <code>V</code> by an oriented unit line <code>f(p) = n &middot; p + d = 0</code> minimizing <code>J(L) = 3 N_split(L) + |N_+(L) - N_-(L)|</code> under hard WebAssembly budgets (<code>max_depth = 48</code>, <code>max_bsp_nodes = 65,536</code>):
    <ul>
      <li><strong>Line &cap; L:</strong> Classified with Shewchuk's adaptive exact <code>orient2d</code> (Dekker split, <code>two_sum</code>, <code>two_diff</code>, <code>two_product</code>) and split at <code>t = -f(p0) / (f(p1) - f(p0))</code>.</li>
      <li><strong>Arc &cap; L:</strong> Closed-form roots of <code>cos(theta - phi) = -(n &middot; O + d) / R</code> filtered to the active sweep interval.</li>
      <li><strong>Cubic Bezier &cap; L:</strong> Signed-distance <a href="https://en.wikipedia.org/wiki/Bernstein_polynomial">Bernstein polynomial</a> <code>g(t) = sum_i c_i B_i^3(t)</code> with <code>c_i = n &middot; P_i + d</code>, solved via <a href="https://en.wikipedia.org/wiki/De_Casteljau%27s_algorithm">de Casteljau</a> convex-hull clipping plus safeguarded Newton-Raphson polish to <code>|g(t)| &lt; 1e-11 mm</code>.</li>
    </ul>
    Post-split, vertices snap at <code>1e-5 mm</code> (never coarse <code>0.05 mm</code> welding, which would create crossings on acute corners), coincident lines/arcs/Beziers deduplicate within <code>0.025 mm</code> (testing Beziers forward and reversed at <code>t = 0.25, 0.5, 0.75</code>), and outgoing half-edges sort by tangent angle with signed-curvature tie-breaking to trace minimal <a href="https://en.wikipedia.org/wiki/Doubly_connected_edge_list">DCEL</a> faces (canonical CCW outer / CW hole at import, flipped downstream to CW outer / CCW hole for clockwise plasma swirl).
  </li>
  <li>
    <strong>Symplectic G1 Biarc Solver &amp; Greedy Arc-Spline Fitting (<a href="https://arxiv.org/abs/2511.00163">Goessner 2025</a>; <a href="https://doi.org/10.1007/s00366-025-02169-1">Alt &amp; Prautzsch 2025</a>):</strong>
    Each uniform-THC, uniform-feedrate run is split at sharp corners (<code>&gt; 12 deg</code>), inflection flips (<code>orient2d_exact</code> sign change), and straight runs (<code>&lt;= 1e-4 mm</code> deviation). For a smooth Hermite span <code>(p0, t0, p1, t1)</code> with chord <code>c = p1 - p0</code>, length <code>L = ||c||</code>, and <code>v = t0 + t1</code>, Goessner's symplectic invariants <code>sigma0 = t0 &times; c</code> and <code>sigma1 = t1 &times; c</code> classify C-shape, S-shape, J-shape, and collinear <a href="https://en.wikipedia.org/wiki/Biarc">biarc</a> cases. For valid C-shaped spans, the equal-tangent-arm join point uses the cancellation-free Citardauq root:
    <pre><code>d = L^2 / (c &middot; v + sqrt((c &middot; v)^2 + 2 (1 - t0 &middot; t1) L^2))
j = ((p0 + d * t0) + (p1 - d * t1)) / 2</code></pre>
    A greedy longest-span binary search fits either a single endpoint-constrained circular arc or a vertex-snapped biarc, enforcing exact worst-case radial deviation (<code>&lt;= 0.02 mm</code> across vertices and clamped chord projections), monotonic directed sweep, and <code>&lt;= 2.0 deg</code> tangent kink at every arc join.
  </li>
  <li>
    <strong>Eulerian Odd-Vertex Matching &amp; Kinematic 2-Opt (<a href="https://doi.org/10.3390/engproc2026128048">Peri 2026</a>; Edmonds &amp; Johnson 1973):</strong>
    For each connected scribe component with <code>2k</code> odd-degree vertices, RotaryCAM computes minimum-weight odd-vertex matching via exact bitmask dynamic programming for <code>2k &lt;= 14</code> (and deterministic greedy nearest-pair above 14). In zero-overtrace mode, <code>k - 1</code> virtual air edges yield <code>max(1, k)</code> edge-disjoint <a href="https://en.wikipedia.org/wiki/Eulerian_path">Eulerian trails</a> via <a href="https://en.wikipedia.org/wiki/Hierholzer%27s_algorithm">Hierholzer's</a> <code>O(|E|)</code> pass. In pneumatic air-scribe mode, odd pairs whose shortest graph path satisfies <code>d_G(u, v) &lt;= 4.0 mm</code> have their path edges duplicated before running Hierholzer. Finally, reversible <a href="https://en.wikipedia.org/wiki/2-opt">2-opt</a> sequences trails under Euclidean distance (flat sheets) or time-weighted rotary kinematics <code>max(|dx| / v_x, |da_wrap| / omega_a)</code> (wrapped tubes, avoiding 359-degree chuck rewinds).
  </li>
</ol>

</details>

## What Changes on the Shop Floor

You do not need to open a CAD program to run `OVERKILL`, zoom in 500% looking for a `0.04 mm` gap, or wonder why your torch just double-cut an edge. Drop the raw DXF or SVG straight into RotaryCAM, glance at the Auto-Heal Diagnostics Banner to verify what was cleaned up, and cut smooth `G2`/`G3` profiles with fast, quiet scribe passes.

## References

1. Fuchs, R., & Crane, K. (2026). *Robust Planar Maps for 3D Vectorization*. ACM Transactions on Graphics (SIGGRAPH 2026 Best Paper Award). [doi:10.1145/3811357](https://doi.org/10.1145/3811357)
2. Shewchuk, J. R. (1997). *Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates*. Discrete & Computational Geometry, 18(3), 305-363. [doi:10.1007/PL00009321](https://doi.org/10.1007/PL00009321)
3. Goessner, S. (2025). *Symplectifying Biarcs*. [arXiv:2511.00163](https://arxiv.org/abs/2511.00163)
4. Alt, S., & Prautzsch, H. (2025). *Spatial arc spline approximants with fewest arcs and their smooth representations by low-degree splines*. Engineering with Computers, 41, 3523-3537. [doi:10.1007/s00366-025-02169-1](https://doi.org/10.1007/s00366-025-02169-1)
5. Peri, S. R. (2026). *Optimization of Tool Path Planning in Additive Manufacturing Using Euler Transformation*. MDPI Engineering Proceedings, 128(1), 48. [doi:10.3390/engproc2026128048](https://doi.org/10.3390/engproc2026128048)
