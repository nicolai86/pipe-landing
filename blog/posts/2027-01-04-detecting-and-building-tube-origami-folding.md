---
title: "Automatic Cut-and-Fold Tube CAM: Turning Multi-Body STEP Frames into Self-Fixturing Fold Bars"
slug: "detecting-and-building-tube-origami-folding"
date: 2027-01-04
author: "Raphael Randschau"
description: "How RotaryCAM detects foldable mitered HSS and HSS-O weldment frames from multi-body STEP files, packs them onto 20 ft / 24 ft / 6 m mill sticks, synthesizes plasma-ready fold notches and heavy-wall stitch slits, and prevents rotary cantilever droop."
tags: ["rust", "tube-origami", "hss", "plasma-cam", "fabrication", "algorithms"]
image: /blog/assets/tube-origami-folding-og.png
read_time_min: 7
cta_kicker: "TUBE CUT-AND-FOLD IN ROTARYCAM v1.0"
cta_title: "Turn your 4-piece mitered frame into one folding stick"
cta_text: "Load a multi-body STEP frame, check the fold notches and stitch slits in 3D, and post the stick G-code offline."
---

Take a simple four-bar rectangular frame built from `2" x 2" x 1/8"` (`50.8 x 50.8 x 3.18 mm`) HSS square tube. Cut it the traditional way and you get four loose sticks, eight `45 deg` miter cuts, a welding table covered in squares and clamps, and four full-perimeter corners that want to pull out of square the moment you strike an arc.

Cut that same frame with **cut-and-fold tube origami** and you cut **one straight stick** with three precision 3-wall miter notches, fold the uncut outer wall by hand into a dead-square rectangle, and weld a single closing joint plus three self-aligned inside seams. No fixture table. No chasing diagonal measurements. For equipment frames, skids, machine guards, architectural structures, and general industrial weldments (non-cyclic applications where cold-folded living hinges replace full-perimeter fit-up), it cuts fit-up time in half. And for shops running heavy `3/16"` (`4.76 mm`) or `1/4"` (`6.35 mm`) wall HSS, adding dashed stitch-fold perforations along the hinge face lets a single welder fold thick structural tube cleanly without a press brake.

The hard part is doing this **automatically from a standard multi-part 3D STEP assembly** where the customer modeled four separate mitered solids, not a single folded bar. Here is how RotaryCAM detects foldable tube chains, solves the stock-length partitioning problem, generates plasma-safe notch geometry, and remaps every bolt hole and external weldment joint onto the unified straight bar.

![Three-panel diagram showing coplanar miter chain detection and 1D DP stock partitioning, 3-wall fold notch and heavy-wall stitch perforation geometry, and distal-to-chuck cantilever droop protection with (X, A) parallel transport](../assets/tube-origami-folding-overview.png "RotaryCAM's Tube Origami pipeline (click to zoom): from a multi-solid mitered STEP assembly to a single stock-bounded foldable bar with plasma relief caps, heavy-wall stitch perforations, and distal-to-chuck cut ordering.")

## 1. Detecting Foldable Miter Chains & Packing Them Onto Your Mill Stick

Starting from the multi-solid assembly contact graph (built by our [STEP topology engine](../building-a-step-topology-engine-in-rust/)), the origami detector filters for eligible end-to-end miter joints between tubes that share the same cross-section profile (`Rectangular` HSS or `Round` HSS-O) within `0.5 mm` (`0.020 in`) and meet at a valid fold angle between `10 deg` and `165 deg`.

Next, it walks the adjacency graph to extract **coplanar chains** (requiring consecutive bend-plane normals to agree within a dot product of `>= 0.99`), handling both open U-frames / Z-frames and closed 4-bar loops while rejecting non-coplanar 3D corners and mixed-profile transitions.

A closed 4-bar loop has 4 miter joints, so turning it into a straight bar requires breaking at least one corner. Worse, a 5-segment frame might have a total developed length of `7,400 mm` (`24.3 ft`) when your mill rack holds `20 ft` (`6.0 m`) ornamental tube or `24 ft` (`7.3 m`) ASTM A500 structural sticks. Greedy left-to-right splitting often leaves you with an extra weld or an awkward short stub.

Instead, RotaryCAM runs an exact **stock-bounded 1D [dynamic programming](https://en.wikipedia.org/wiki/Dynamic_programming)** partitioner against your configured mill stock length (`20 ft / 24 ft / 6 m / 7.3 m` or any custom stick limit):

- **Open chains:** Finds the partition into foldable sub-bars (`L_dev <= max_stock_length_mm`) that strictly maximizes eliminated miter welds, breaking ties by total folded length, fewest bars, and a deterministic canonical solid-ID key.
- **Closed loops:** Evaluates every single one of the `M` possible loop-break positions, runs the exact linear partitioner on each unrolled chain, and picks the globally optimal cut point. A 4-bar frame that fits within your stock stick automatically breaks into **one 3-fold straight bar** (eliminating 3 of 4 structural miter setups in a single click).

## 2. Neutral-Axis Bend Deduction & 3-Wall Fold Notch Physics

If you space your V-notches by raw CAD segment lengths without accounting for how the uncut outer wall stretches during bending, a 3-fold rectangular frame closes up short and refuses to meet squarely at the final corner.

Every fold station computes neutral-axis bend allowance (`BA`) and bend deduction (`BD`) for a sharp cut-and-fold extrados living hinge using a **user-tunable K-factor** (`0.42` default, adjustable across `[0.25, 0.55]` in the origami configuration so shops can dial in `0.44` to `0.48` for heavier cold-formed A500 HSS where work-hardened corner radii stiffen the hinge):

```rust
pub const DEFAULT_ORIGAMI_K_FACTOR: f64 = 0.42;
pub const MIN_ORIGAMI_K_FACTOR: f64 = 0.25;
pub const MAX_ORIGAMI_K_FACTOR: f64 = 0.55;

/// Computes neutral-axis bend allowance (BA) and bend deduction (BD) in mm
/// for a sharp cut-and-fold extrados living hinge (R_i = 0, OSSB = t * tan(theta / 2)).
pub fn compute_bend_deduction_mm(
    wall_thickness_mm: f64,
    bend_angle_deg: f64,
    k_factor: f64,
) -> (f64, f64) {
    let t = wall_thickness_mm.max(0.0);
    let theta_rad = bend_angle_deg.clamp(1.0, 175.0) * std::f64::consts::PI / 180.0;
    let k = k_factor.clamp(MIN_ORIGAMI_K_FACTOR, MAX_ORIGAMI_K_FACTOR);
    let ossb = t * libm::tan(theta_rad * 0.5);
    let ba = k * t * theta_rad;
    (ba, (2.0 * ossb - ba).max(0.0))
}
```

Once the exact fold station `X` is placed, cutting a naive sharp-pointed V-notch on a plasma table fails for four physical reasons:

1. **Inner-wall binding & rounded ASTM A500 corners:** A 4-axis plasma torch cuts perpendicular to the outer tube wall, not on a 5-axis bevel. When you fold the tube closed, the *inner* wall thickness swings inward and hits first. Our notch generator evaluates `max(d_outer, d_inner) * tan(theta / 2)` across the tube's true rounded cross-section ([geodesic](https://en.wikipedia.org/wiki/Geodesic) arc length over all four flat faces and all four `~2t` mill corner radii), so both inner walls and corner transitions fold cleanly without binding `3 deg` shy of `90 deg` or bulging outward.
2. **Kerf pinch-off & air-plasma HAZ cracking at the apex:** A zero-radius V-tip cannot be offset inward by a `1.5 mm` (`0.060 in`) plasma kerf without self-intersecting, and air-plasma's thin nitrogen-hardened recast layer will crack if plastic bend strain concentrates at a razor-sharp notch root. Every notch opens a `1.8t` apex relief across the hinge zone and terminates both ends with smooth `C^1` semicircular strain-relief caps (`r >= max(1.5 mm, 0.75 * kerf)`), spreading outer-fiber strain (`e ~ t / (2 * R_eff)`) over a smooth radius instead of a crack-initiating corner.
3. **Heavy-wall resistance (`>= 4.76 mm` / `3/16 in`):** Folding a solid `3/16"` or `1/4"` HSS outer wall by hand is a workout even with a cheater bar. Whenever wall thickness reaches `4.76 mm` (`3/16 in`) or thicker, RotaryCAM automatically emits **dashed stitch-fold perforation slits** along the center of the uncut extrados hinge face while preserving solid corner bridges (`>= max(3.0 mm, 1.5 * kerf)`) so the bar stays aligned during folding and leaves minimal weld fill afterward.
4. **Plasma kerf bevel & ERW weld seam orientation:** Every fold notch and stitch perforation is emitted as an interior cutout, so the downstream plasma planner automatically winds the contour counter-clockwise (CCW) for standard clockwise-swirl torches. That puts the square cut edge on the **mating miter flanks of the finished tube** and dumps the `3 deg` to `6 deg` plasma kerf bevel onto the scrap slug. At the rotary chuck, operators can also clock the stick's `A`-axis origin so the internal ERW mill weld seam lands on a cut side wall rather than the cold-folded living-hinge face.

On round pipe (`HSS-O`), the same engine switches smoothly to an uncut extrados chord bridge (`clamp(0.22 * OD, 10.0 mm, 18.0 mm)`) and integrates the closed elliptical miter weld perimeter via 64-step midpoint quadrature for automated shop weld quoting.

## 3. Cantilever Droop Guards & Plasma Process Control on the Rotary Table

Here is a subtle shop-floor failure that catches almost everyone who tries tube origami on a 4-axis rotary plasma table:

Suppose your `12 ft` bar is clamped in the rotary chuck at `X = 0`, and your CAM cuts Fold Notch `#1` near the chuck *first*. Now the remaining `10 ft` of steel is hanging out in space supported only by a single thin extrados hinge wall. The moment the rotary chuck indexes `90 deg` to cut Fold Notch `#2` and `#3`, gravity flexes that first notch, the distal end droops by `10 mm`, and every downstream cut lands off-center.

RotaryCAM protects both mechanical rigidity and torch height across every fold station:

- **Strict distal-to-chuck sequencing (`X` descending):** All fold miter notches and stitch perforations are automatically ordered from the far end of the stick back toward the chuck (`Cut #1` farthest out, `Cut #3` closest to the chuck), so every notch is cut while the entire upstream tube between the torch and the chuck is still 100% rigid box section.
- **Optional `2.5 mm` (`0.100 in`) snap-off micro-bridge:** For extra-long or heavy-wall sticks, operators can retain a narrow top-flange snap-off tab across the intrados notch so the tube remains structurally closed during rotary indexing, then snip the tab with a zip wheel on the weld table right before folding.
- **`G93` corner synchronization & THC anti-dive:** Cutting tight `r >= 1.5 mm` strain-relief caps and dashed hinge stitch slits across rounded HSS corners requires simultaneous `X`, `Z`, and high-acceleration `A`-axis motion. RotaryCAM outputs synchronized `G93` inverse-time feedrates to hold constant surface speed through the corner radius and emits motion-synchronized THC lock windows (`M62`/`M63` or controller anti-dive, plus [active corner tracking](../active-corner-and-small-hole-tracking-in-hardware-thc/) on Hardware THC v2) so arc-voltage spikes over corners or slits never dive the torch into the tube:

```gcode
( Fold Station #1: distal end first at X = 1842.6 mm, 90 deg miter notch )
G0 X1842.600 A0.000 Z25.000
M3 ( Touch-off + pierce inside scrap notch pocket )
M63 P0 ( Synchronous THC lock before rounded HSS corner & 1.8t relief cap )
G93 G1 X1818.420 A84.200 Z23.410 F48.2 ( Constant surface speed across corner )
G93 G1 X1817.200 A96.000 Z25.000 F62.5 ( C1 semicircular strain-relief cap )
M62 P0 ( Re-arm THC on straight side-wall flank )
```

## 4. Keeping Bolt Holes, Copes & Scribe Marks Clocked After Folding

A real frame member rarely consists of bare miters alone. Segment `#2` might have four `1/2 in` bolt holes, a part-ID scribe mark, and a coped cross-brace landing halfway down its span.

As the synthesizer walks from segment `k` to segment `k + 1` across bend angle `theta` around `bend_axis = normalize(t_a x t_b)`, it parallel-transports the cross-section's `(e_u, e_v)` rotary reference frame using [Rodrigues' rotation formula](https://en.wikipedia.org/wiki/Rodrigues%27_rotation_formula) (Bishop, 1975):

- Every absorbed segment's internal holes, slots, witness scribes, and external saddle contacts map deterministically into the unified straight bar's `(X, A)` coordinates (`map_x` accounts for reversed segment orientation and cumulative bend deduction; `map_angle_deg` applies the transported rotary offset and parity).
- Terminal segments keep their original outer coped or mitered end cuts (`StartCut` / `EndCut`) intact, while every eliminated internal miter registers a `"folded_miter"` weld seam in the fit-up packet so shop quoting and weld-length estimates stay exact.

All 15 unit tests covering U-frames, closed 4-bar loops, 5-segment stock-bounded DP splits, heavy-wall stitch perforations, round HSS-O closure, distal-to-chuck droop ordering, and `(X, A)` feature transport run in `0.01 s` with zero OpenCASCADE dependency.

<details class="blog-details">
<summary>Under the hood: fold-station geometry, hinge detection, and clean-room architecture</summary>

RotaryCAM's tube origami detector, stock-bounded 1D dynamic program, geodesic cut-and-bend relief generator, and parallel-transport feature remapper are independent, clean-room Rust implementations written from scratch based on the published sheet-metal bending and differential-geometry principles cited below:

<ol>
<li><strong>Developed length &amp; station placement:</strong> Across a chain of <code>m</code> oriented segments with lengths <code>L_0..L_{m-1}</code> and bend deductions <code>BD_0..BD_{m-2}</code>, segment <code>k</code> starts at <code>x_origin(k) = sum_{j &lt; k} (L_j - BD_j)</code>, each fold station sits at <code>X_k = x_origin(k) + L_k - 0.5 * BD_k</code>, and total developed bar length is <code>L_dev = sum(L_k) - sum(BD_j)</code>.</li>
<li><strong>3-wall rectangular &amp; round seam perimeters:</strong> For rectangular HSS of bend-plane depth <code>H_bend</code> and hinge face width <code>W_hinge</code>, the closed folded miter weld perimeter is <code>W_hinge + 2 * H_bend / cos(theta / 2)</code>. For round HSS-O of radius <code>R</code> and extrados bridge width <code>W_b</code>, the elliptical miter arc length is integrated numerically via 64-step midpoint quadrature from intrados (<code>phi = 0</code>) to the hinge edge (<code>phi_max = pi - asin(W_b / (2R))</code>).</li>
<li><strong>Detecting pre-notched HSS hinges in existing STEP models:</strong> When a customer imports a tube that <em>already</em> has V-notches modeled in CAD, our B-Rep contour descriptor classifies each 3-wall notch by computing a 4-bit wall-span mask (<code>+U, +V, -U, -V</code>), identifying the single intact hinge wall, measuring the hinge ligament width, and accumulating length-weighted side-wall edge vectors to recover the exact V-notch apex fold angle in degrees.</li>
<li><strong>Determinism &amp; WASM portability:</strong> All graph traversals, DP tie-breaks, and contour evaluations rely strictly on <code>BTreeMap</code> / <code>BTreeSet</code> and <code>libm</code> math, guaranteeing bit-for-bit identical fold bars on native desktop and WebAssembly browser previews.</li>
</ol>

</details>

## Faster Fit-Up Without Re-Drawing Your CAD

You should not have to rebuild a customer's 3D weldment as a sheet-metal part just to take advantage of fold-and-weld tube cutting. Drop in the standard mitered STEP assembly, toggle Tube Origami on, and let the topology engine figure out which corners fold into one stick, where the heavy-wall stitch perforations belong, and how to cut the bar from the far end back to the chuck so every joint lands dead square on the welding table.

<div class="blog-inline-cta" role="region" aria-label="Try an asymmetric 2x3x0.120 in cantilever cart origami frame in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Edit an asymmetric 2x3x0.120 in cantilever cart origami frame right now</strong>
    <span class="blog-inline-cta-text">Tweak K-factor, 45 mm fold radius, or tube wall on this 2-bend 60-degree + 120-degree cart frame, then switch to 1D Stick view to inspect the unfolded fold notches and SimCNC G-code.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=lZLdbtwgEIXveYqRerNRGguzazeNSqW-QF_BYvHsLl0GLGCzztt3sPPXXDWShdABzsx3PF_gV34iwpKcBTVvZ9m0SroA1oTiPD5i4m0qcEiG8AHU3R7DCL0c8Qi3wHfrJiZ3NOTgEP0Im6R3HdGNuARXMhAJMvbkAkJ2ZIMVU4oWc4bJm0yGTwsmZzyQ8-OQC6IX9nSxZ_B4KHBGnOKl6HvJTlPCR4dXyBP7CRHiiPBbwkZ-hfrdPCvti9KrV03BplOr-v1N3cKmVf07WRDSnqHJ5AJw4jY72dzP3_qG02kkg4GNKWAaiA0036LBdFJyQJFqLyVy_QcBsI-e8Q_GouazUGDWHBe_D7PewuSKPem2q8LojG5l09Wo1urJZV4_Xb1dqqsXlyWlz7uoxWVbGbKPZUUocWIAjoofewzLL4YrE3HT_7CuF3f9R1L5gVT8iY5DWUamht3UuYIfdz9X-CaXOna5PHnuMNmhtjJccTwirAMGZy2bnXrvs76sRtVnwf9_n78" class="blog-cta-primary blog-inline-cta-btn">Open Cantilever Cart Origami Frame in Live Editor</a>
  </div>
</div>

## References

1. **DIN 6935:2011.** *Cold bending of flat rolled steel products (neutral-axis K-factor and bend allowance).* [DIN Standard](https://www.din.de/en)
2. **Bishop, R. L. (1975).** *There is More than One Way to Frame a Curve.* The American Mathematical Monthly, 82(3), 246-251. [DOI: 10.1080/00029890.1975.11993807](https://doi.org/10.1080/00029890.1975.11993807)
3. **Oberg, E., Jones, F. D., Horton, H. L., & Ryffel, H. H.** *Machinery's Handbook* (Sheet-Metal Bend Allowance and Bend Deduction Formulas). Industrial Press.
4. **AWS D1.1/D1.1M.** *Structural Welding Code: Steel (Hollow Structural Section Tubular Connections).* American Welding Society.
