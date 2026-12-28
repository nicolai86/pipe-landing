---
title: "Designing Daisy-Chain & Common-Line Cutting Algorithms for 1D Rotary Sticks"
date: 2027-01-06
slug: daisy-chain-cutting-algorithms-for-1d-sticks
description: "Get more mitered and coped parts out of every 20 ft mill stick with half the sever pierces and zero loose wedge slugs, using exact 3D tube interlocking, kerf/cos(psi) projection, and chuck-safe sequencing."
tags: [rotary-nesting, common-line, tube-cutting, cnc-plasma, hss, fabrication]
author: "Raphael Randschau"
image: /blog/assets/daisy-chain-1d-sticks-og.png
cta_kicker: "1D STICK COMMON-LINE IN ROTARYCAM v1.0"
cta_title: "Nest your mitered pickets and count the sever cuts you save"
cta_text: "Load your tube parts, let them flip and share sever cuts on a 20 ft stick, and post chuck-safe G-code offline."
---

Suppose you are cutting twenty `30 in` (`762 mm`) handrail pickets with 45° miters on both ends out of `2" x 2"` (`50.8 x 50.8 mm`) HSS tube on `20 ft` (`6,096 mm`) mill sticks.

If a 1D stick nester simply packs bounding boxes end-to-end with a `6 mm` (`1/4 in`) gap between parts, you pay three penalties on every single piece:

1. You throw away a `2 in` triangular wedge of steel between every pair of 45° miters.
2. You execute **two** full 360° sever cuts (and two pierces) where one shared cut would have separated both pieces cleanly.
3. You drop a razor-sharp loose wedge slug into the rotary bed every 90 seconds.

By flipping alternating tubes end-for-end in true 3D rigid-body space and matching their exact 360° cut envelopes, RotaryCAM **daisy-chains adjacent parts through a single shared common-line sever cut**, cutting sever pierces nearly in half and recovering extra parts out of every mill stick while budgeting for chuck dead-zone clamping (`75–200 mm` / `3"–8"`) and an initial mill-end squaring trim cut.

![Three-panel architecture diagram showing SO(3) end-for-end flipping and A-axis phase search, allocation-free 360-bin axial envelope residual matching, and oblique kerf/cos(psi) projection with protruding-tab guards](../assets/daisy-chain-1d-sticks-overview.png "1D rotary stick daisy-chain and common-line cutting (click to zoom). Left: 3D rigid-body interlocking and discrete A-axis phase rotations. Center: 360-bin axial envelope matcher requiring <= 0.25 mm shape residual. Right: oblique kerf/cos(psi) projection and hard vetoes for protruding tabs and zero-bevel ends.")

## 1. True 3D `SO(3)` Flips, Exact Phase Refinement & Chirality Guards

Interlocking two tubes on a rotary chuck is not a 2D mirror flip (you cannot turn a physical steel tube inside-out). Every candidate orientation must be a true 3D rigid-body rotation in [SO(3)](https://en.wikipedia.org/wiki/3D_rotation_group):

- **End-for-end 180° flips:** Allowed on `Round`, `Rectangular`, `IBeam`, `Channel`, and equal-leg `AngleIron` (`|od_x - od_y| <= 0.5 mm`). **Forbidden** on unequal-leg angle iron (`3" x 2"` L-angle), because flipping it end-for-end swaps the long and short legs in the chuck jaws and inverts part chirality!
- **A-axis phase search + continuous extremum refinement:** On square HSS, the nester tests 0° / 90° / 180° / 270° rolls; rectangular HSS and I-beams test 0° / 180°; asymmetric channels and angles lock to 0°. On round pipe, a coarse 72-step (5°) scan is followed immediately by **exact continuous peak-to-peak and valley-to-valley roll alignment** (`end_max_angle - start_max_angle`, `end_min_angle - start_min_angle`), so a compound pipe miter whose optimal mating phase lands 2.5° off the 5° grid is locked in dead-accurate instead of failing the `0.25 mm` residual gate.
- **ERW mill weld-seam awareness:** RotaryCAM tracks `erw_seam_angle_deg` to keep pierces off the hardened mill weld seam, and on architectural handrail jobs where you want the mill seam hidden on the underside of the rail, the nester prefers zero-roll identity orientation on ties and lets you lock orientation when seam cosmetics outweigh extra stick yield.

## 2. Fast 360-Bin Axial Envelope Matching

To evaluate thousands of tube-pair orientations across a large structural weldment BOM in milliseconds with zero UI lag, every part's start and end sever contours are pre-sampled into fixed 360-element axial envelopes (`x_start_profile[0..360]` and `x_end_profile[0..360]`, one bin per rotary degree).

Testing whether Part `B` at rotary phase `shift` interlocks or shares a common line with Part `A` is a single 360-iteration integer-indexed loop:

```rust
let mut delta_max = -f64::MAX;
let mut delta_min = f64::MAX;
let shift = next_shift_deg % 360;

for k in 0..360 {
    let src = if shift == 0 { k } else { (k + 360 - shift) % 360 };
    let d = prev_envelope.x_end_profile[k] - next_envelope.x_start_profile[src];
    if d > delta_max { delta_max = d; }
    if d < delta_min { delta_min = d; }
}

let shape_residual = delta_max - delta_min;
let eligible_for_common_line = enable_common_line_sever
    && prev_envelope.has_full_end_cut
    && next_envelope.has_full_start_cut
    && !prev_envelope.end_cut_has_protruding_tabs
    && !next_envelope.start_cut_has_protruding_tabs
    && shape_residual <= 0.25
    && !prev_envelope.end_cut_has_active_zero_bevel
    && !next_envelope.start_cut_has_active_zero_bevel;
```

Look at how clean `shape_residual = delta_max - delta_min` is:

- If `shape_residual <= 0.25 mm` (`0.010 in`), the two 360° cut contours are identical up to a rigid axial shift `delta_max` (for example, two 90° square cuts, two flipped 45° miters, or two matched pipe saddles). They merge into **one single common-line sever cut**.
- Even when two ends do *not* match closely enough for a common line (say a 45° miter next to a 30° miter), `delta_max + gap` still **nests the two angled ends tightly inside each other's bounding boxes** while enforcing `start_to_start` and `end_to_end` safety floors so non-matching copes never gouge.

## 3. Oblique Kerf Projection (`kerf / cos(psi)`), Plasma Physics & Safety Vetoes

Here is a subtle geometry bug that bites almost every naive common-line tube nester: **a `1.5 mm` (`0.060 in`) plasma kerf does not consume `1.5 mm` of axial tube length on a 45° miter**.

Because the plasma jet cuts perpendicular to the tube wall while traversing diagonally at slope angle `psi` around the perimeter `s`, the axial projection of a perpendicular kerf `k` is:

`gap_common = k / cos(psi)`

At 45°, `1 / cos(45°) = 1.414`, so a `1.5 mm` kerf consumes `2.12 mm` of axial length! If you only advance the next part by `1.5 mm`, every single mitered picket on a 10-part stick loses `0.62 mm` of length, accumulating over `6 mm` (`1/4 in`) of error by the end of the bar.

RotaryCAM precomputes the exact geodesic arc-length step `ds[k]` around the tube cross-section, measures `max_tan_psi = max(|dx| / ds[k])`, computes `cos(psi) = max(1 / sqrt(1 + max_tan_psi^2), 0.25)`, and advances the shared common-line spacing by exact `kerf_width / cos(psi)`.

On a real 4-axis (non-bevel) rotary plasma table, common-line cutting also requires respecting plasma swirl and part-drop physics:

- **Swirl angularity, collar-cut interlocking & when to turn common-line off:** A clockwise plasma swirl puts the squarest edge on the right side of travel and a slight 2°–6° bevel on the left, meaning a shared sever gives one part the square edge and its neighbor the reverse bevel (plus a shared pierce point). Many structural shops disable true common-line on walls thicker than `1/4 in` (`6.35 mm`) to keep weld preps square. Even when `enable_common_line_sever` is turned off (or automatically vetoed by **zero-bevel miter compensation** or a non-zero **weld root gap**), RotaryCAM still runs full 3D `SO(3)` **collar-cut ("scrap-ring") interlocking** (`delta_max + gap`), nesting opposing miters tightly inside each other's envelope to capture roughly 85% of the material savings while giving both parts their own dedicated, square kerf pass.
- **Outboard-to-chuck sequencing & tip-up protection:** RotaryCAM cuts all internal bolt holes, slots, and copes **before** severing, and sequences severs strictly **distal-to-chuck** (outboard to chuck) so the uncut bar stays rigidly clamped. For unattended sticks without an outfeed catcher, optional **rotary micro-tabs** hold finished parts cleanly until the stick completes so a severed picket cannot kick up at 355° and trip the torch breakaway.
- **Hard vetoes for protruding features:** Any end carrying synthesized male tabs, open-end recesses, or an integral [fold-over end-cap flap](../generating-fold-over-end-cap-flaps-on-hss/) automatically flags `has_end_protrusion` so the nester clears the full extended feature and never common-lines through it.

<details class="blog-details">
<summary>Under the hood: geodesic ds table, max-slope kerf bound, and clean-room architecture</summary>

RotaryCAM's 1D rotary stick interlocking nester, 360-bin axial envelope matcher, and oblique kerf projection engine are independent Rust implementations written from scratch based on the published rigid-body kinematics and welding standards cited below:

<ol>
<li><strong>Geodesic perimeter step table:</strong> For rectangular HSS with corner radius <code>r_c</code>, angular degrees do not map uniformly to surface arc length around the flat walls and rounded corners. Precomputing the 360-entry <code>ds[k]</code> table from the geodesic unwrapper ensures <code>|dx| / ds[k]</code> reflects true surface cut slope <code>tan(psi)</code> rather than distorted angular slope.</li>
<li><strong>Why scalar <code>max_tan_psi</code> beats mean slope on HSS miters:</strong> On a 45° mitered square HSS tube, the two side webs cut at <code>psi = 45°</code> (consuming <code>2.12 mm</code> axially for a <code>1.5 mm</code> kerf) while the flat top heel and bottom toe cut perpendicular at <code>psi = 0°</code> (<code>1.50 mm</code> axially). Because two rigid tubes can only separate by one scalar axial shift, advancing by <code>max_tan_psi</code> guarantees <strong>zero undercut</strong> along the 45° side walls while leaving just <code>+0.31 mm</code> (<code>0.012 in</code>) per part at the flat heel and toe, well within AWS D1.1 fit-up tolerances and helpful against root blow-through.</li>
<li><strong>Non-matching interlock safety floors &amp; determinism:</strong> When two adjacent ends are not eligible for common-line merging, the next part's start coordinate is floored by <code>max(prev_start_x + delta_max + gap, prev_start_x + start_to_start_max + max(gap, 1.0), prev_start_x + max_end_prev - shape_residual + gap - min_end_next, prev_start_x + 1.0)</code>. All occurrence indices and tie-breaks use deterministic <code>libm</code> math for identical stick layouts across native desktop and WebAssembly browser builds.</li>
</ol>

</details>

## Closing the Loop on Those 20 Handrail Pickets

Run the numbers on our opening `30 in` (`762 mm`) 45° mitered `2" x 2"` HSS handrail picket job on `20 ft` (`6,096 mm`) sticks (budgeting `6 in` / `150 mm` for chuck clamping and `15 mm` for mill-end trim, leaving `5,931 mm` usable):

- **Naive `6 mm` gap bounding-box nesting:** `768 mm` per picket fits **7 pickets per stick** (needing 3 sticks for 20 pickets), firing **40 sever pierces** and dropping **17 loose wedge slugs** into the bed.
- **RotaryCAM 1D common-line interlocking (`2.12 mm` oblique `kerf / cos(45°)` pitch):** Interlocking flipped miters cuts pitch to `713.3 mm`, fitting **8 pickets per stick** (+1 full picket recovered per stick), dropping sever pierces from **40 down to 23**, and eliminating **every single loose wedge slug**, all computed in milliseconds right at the table, 100% offline.

<div class="blog-inline-cta" role="region" aria-label="Try a 35-degree mitered 1.5x1.5 HSS gate picket in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect a 35-degree mitered 1.5x1.5 in HSS gate picket on a 1D stick</strong>
    <span class="blog-inline-cta-text">Open this 38 in ASTM A500 gate railing picket in 3D, click 1D Stick to scrub both opposing miter severs and bolt rows, and check WinCNC or SimCNC G-code live.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=bVC7bsMwDNz1FQS6J1Zc9zFo638YtExbQmRKkGjEn1-66VR0IPg6Ho98AXsZjtO6i711kWFFIagYU-QVSvR3EnhECZBLye0s9sNMK2xRqDZYcgX7BU0UCUzqeTU7R2kQ2WzoQ2SCFnJpOFUaH5E9e1Nq9tQalIRtQ8UpWcQE2L8ZH3blSrQI3IlK3sW9KpdpkrUedOqv5kQM_YcGPlemOm55JodNthGHrjsnsYrf5SkakNdE7ucMQzz_35hy0hsW9OSWmlngcO-6gQ_X61vEB2dvms8RXX_V3SbkRE_8hKrzcPbzt2-vijTf" class="blog-cta-primary blog-inline-cta-btn">Open Mitered 1.5" HSS Picket in Live Editor</a>
  </div>
</div>

## References

1. **AWS D1.1/D1.1M.** *Structural Welding Code: Steel (Tubular Fit-Up and Mitered Connection Tolerances).* American Welding Society.
2. **Murray, R. M., Li, Z., & Sastry, S. S. (1994).** *A Mathematical Introduction to Robotic Manipulation* (Rigid-Body Transformations in `SO(3)`). CRC Press.
3. **Hypertherm.** *Common-Line Cutting Best Practices for CNC Plasma Systems.*
