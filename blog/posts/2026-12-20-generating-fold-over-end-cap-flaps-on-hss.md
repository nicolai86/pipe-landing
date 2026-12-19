---
title: "The Surprisingly Hard Geometry of Generating Fold-Over End-Cap Flaps on HSS"
date: 2026-12-20
slug: generating-fold-over-end-cap-flaps-on-hss
description: "Why rounded ASTM A500 HSS tube corners make self-closing fold-over end-cap flaps harder than a simple rectangle, and how RotaryCAM closes the MIG/TIG side weld gap with corner-fillet flaring, bend deduction, and automatic HDG vent compliance."
tags: [hss, tube-cutting, cnc-plasma, fabrication, sheet-metal, fold-over-caps]
author: "Raphael Randschau"
image: /blog/assets/fold-over-end-caps-og.png
cta_kicker: "FOLD-OVER END CAPS IN ROTARYCAM v1.0"
cta_title: "Cap your own HSS frame ends without cutting a loose plate"
cta_text: "Load a STEP weldment, check every flared end-cap flap in the 3D simulator, and post the tube G-code offline."
---

Closing the open end of a `2" x 2"` (`50.8 x 50.8 mm`) HSS square tube sounds trivial: cut a flat square plate, hold it flush against the open end, tack it, and weld all four sides. Except now you have an extra loose part to nest, track, deburr, and hold in place with welding magnets while trying not to burn your gloves.

A much cleaner shop-floor trick is a **fold-over end-cap flap**: leave one wall of the HSS tube extending past the nominal cut plane, trim away the other three walls, fold that integral flap down 90° into the open bore, and run three quick weld beads. Zero extra parts. Zero loose end caps falling through the slats.

When we set out to generate fold-over flaps automatically in RotaryCAM, it looked like a 30-minute geometry feature. It turned out to be one of the trickiest pieces of 3D rotary tube geometry in the entire codebase because **real ASTM A500 HSS tubes do not have sharp 90° corners**.

![Three-panel geometry diagram showing the flat hinge neck plus flared ear body, the 35-degree corner-fillet roll cap tucking curved lips inside the hollow bore, and the monotonic 360-degree sever contour with heavy-wall hinge stitch slits](../assets/fold-over-end-caps-overview.png "HSS fold-over end-cap flap geometry (click to zoom). Left: obstruction-aware wall selection, 90° bend deduction, and smooth corner relief notches. Center: flaring the ear body onto the corner radius (capped at 35°) to close the MIG/TIG side weld gap. Right: monotonic 360° sever path starting on the opposite wall with heavy-wall stitch slits cut first.")

## 1. The Rounded-Corner Gap Trap

Look closely at the cross-section of a real `2" x 2" x 1/8"` (`50.8 x 50.8 x 3.18 mm`) ASTM A500 rectangular HSS tube. Depending on mill roll-forming wear (ASTM A500 allows up to `3t`, while tighter ASTM A1085 spec runs `1.6t` to `2.4t`), its outer corner radius sits around `2t` to `2.5t` (`~6.4` to `7.9 mm`).

If you cut a naive rectangular flap strictly on the flat portion of the top wall, here is what happens when you fold it down 90° into the open tube:

- The tube's clear inner bore width is roughly `1.75 in` (`44.4 mm`).
- Your flat-face flap is only `~1.38 in` (`35.0 mm`) wide!
- You are left with a gaping **`3/16 in` (`4.7 mm`) wide slot on BOTH sides** of the folded flap, which is far too wide for a clean MIG or TIG seal weld without fighting blow-through.

On the other hand, if you make the *hinge root* itself wider than the flat face, the hinge wraps onto the curved corner radii of the tube, where it turns into a stiff structural channel that refuses to bend cleanly and tears at the corners.

## 2. The Solution: Flat Hinge Neck + Flared Ear Body

RotaryCAM pulls the actual tube corner radius straight from your STEP file or editable stock profile (so a batch of tight-radius ASTM A1085 or loose-radius A500 mill stock never causes the folded ears to bind) and solves both constraints simultaneously on the tube's unrolled [geodesic](https://en.wikipedia.org/wiki/Geodesic) surface:

1. **Keep the hinge neck strictly flat with kerf-sized corner reliefs:** Right at the 90° bend line, the flap narrows to the flat face width and drops two smooth, tangent semicircular relief notches ("mouseholes") into the flat wall so the torch never hesitates and leaves a divot. Each notch radius scales with plasma kerf (`max(1.5 mm, 0.75 * kerf)`), leaving a clean `~1/8 in` (`3 mm`) corner keyhole that stops tearing and bridges easily with a standard MIG pass (no copper backing spoon needed).
2. **Flare the flap body past the inner corner fillet:** Once the flap clears the tube's inner corner radius, the contour flares smoothly outward onto the tube's outer corner radii until its exact projected width matches the clear inner bore minus plasma bevel-scaled slip clearance.
3. **Cap the corner-fillet roll at 35°:** As the ear flares onto the outer corner radius, its edges naturally curl slightly inward. Capping the roll angle at 35° solves two real machine-floor problems at once:
   - On **4-axis (XYZA) surface-normal tables** where the Y-axis shifts to keep the torch perpendicular to the corner fillet, the 35° cap keeps inward lip curl to `<= 0.18 * r_c` (`<= 1.3 mm` on a `7.15 mm` corner radius) so the curved ear lips tuck neatly inside the hollow bore without colliding with adjacent walls.
   - On **3+1 (XZA) fixed-Y rotary tables**, keeping roll within 35° also prevents extreme off-normal torch incidence that would otherwise blow out kerf bevel and dross under ISO 9013 cut-quality limits.
4. **Sniped leading tips + 90° bend deduction:** At the far end of the flap, two leading corner snipes clear the opposite wall's inner fillets as the flap swings shut, while the tucked length deducts exact 90° neutral-axis bend allowance (`K = 0.42`). On heavy-wall stitch-slit tubes, the hinge slits localize the bend so the effective inside radius collapses near zero; on unstitched thin wall (`11 ga` / `1/8 in`), the bevel-scaled tip clearance naturally absorbs slight free-bend radius growth during manual hammer or vise folding.

## 3. Obstruction-Aware Wall Selection, Stitch Slits & HDG Vent Compliance

You cannot blindly put the flap on Face `0` (0°), and a sealed tube end changes downstream shop requirements:

- **Feature obstruction scanning:** RotaryCAM checks all four faces in priority order, rejecting any wall where an existing bolt hole, cutout, or notch encroaches on the hinge or corner-relief exclusion zone, and rejecting any wall whose tucked flap length falls below `8 mm` (`5/16 in`). If all four walls are obstructed (or the stock is round pipe, which cannot fold a flat flap), it falls back gracefully to a separate flat end-cap plate.
- **Monotonic 360° sever starting on the opposite wall:** The sever contour always pierces and finishes at the center of the **opposite wall** (180° from the hinge), never at a tube corner or inside a hinge relief notch, guaranteeing a clean pierce and zero rotary A-axis reversals.
- **Heavy-wall hinge stitch perforations (`t >= 3/16 in` / `4.76 mm`):** On heavy structural HSS (`3/16 in` and thicker), RotaryCAM automatically emits stadium-shaped stitch-fold slits along the hinge centerline (leaving at least two load-bearing bend ligaments) **before** the end-sever contour runs, so the bar stays rigidly supported while the stitch slits are pierced.
- **Automatic hot-dip galvanizing (HDG) vent & drain compliance:** Folding an integral end cap seals a hollow tube cavity just like a welded plate. RotaryCAM registers a virtual closure proxy at every folded end so downstream ASTM A385 vent and drain hole synthesis sees the sealed cavity and automatically places compliant galvanizing holes without manual tracking.
- **Downstream CAM & nesting protection:** Every fold-over sever carries end-protrusion metadata so our 1D stick nester automatically clears the protruding flap (never common-lining through it) and tab-and-slot synthesis refuses to place a cutout straddling the flap.

<details class="blog-details">
<summary>Under the hood: geodesic arc-to-chord mapping, bend deduction math, and clean-room architecture</summary>

RotaryCAM's fold-over end-cap wall selector, chord-capped corner-radius flare solver, geodesic sever contour generator, and heavy-wall stitch perforator are independent, clean-room Rust implementations written from scratch based on the published sheet-metal bending and differential-geometry principles cited below:

```rust
const MAX_FLAP_FLARE_ROLL_DEG: f64 = 35.0;

/// Exact 90-degree bend allowance and bend deduction (K = 0.42, R_i = 0, OSSB = t).
/// Stitch slits collapse effective R_i -> 0 on heavy wall; bevel-scaled tip clearance
/// `c_tip` absorbs minor free-bend radius growth on unstitched thin wall.
#[inline]
pub fn fold_over_bend_deduction_mm(wall_t: f64) -> (f64, f64) {
    let t = wall_t.max(0.0);
    let ba = 0.5 * std::f64::consts::PI * 0.42 * t;
    let bd = 2.0 * t - ba;
    (ba, bd)
}

// Flare ear body onto corner radii up to exact outer chord width `w_inset`,
// capped at 35 deg roll so curved lips tuck cleanly inside the hollow bore.
let max_sin = libm::sin(MAX_FLAP_FLARE_ROLL_DEG.to_radians());
let sin_phi = ((0.5 * w_inset - 0.5 * w_hinge) / r_c).clamp(0.0, max_sin);
let phi_max = libm::asin(sin_phi);
let chord_w = w_hinge + 2.0 * r_c * sin_phi;
let arc_w = w_hinge + 2.0 * r_c * phi_max;
```

<ol>
<li><strong>Chord width vs. geodesic arc span:</strong> On a rounded rectangular cross-section with flat face width <code>w_hinge = W - 2 * r_c</code> and corner radius <code>r_c</code>, rolling angle <code>phi in [0, 35 deg]</code> onto each corner radius increases the projected outer chord width by <code>2 * r_c * sin(phi)</code> while the unrolled rotary surface arc length increases by <code>2 * r_c * phi</code>. Solving <code>sin(phi) = clamp((w_inset - w_hinge) / (2 * r_c), 0, sin(35 deg))</code> hits the exact bore fit <code>w_inset = W - 2t - 2 * c_side</code> past the inner fillet (<code>d_flare_end &gt;= r_i + c_side</code>) without exceeding the rotary kerf-tilt limit.</li>
<li><strong>Inward lip curl bound:</strong> At maximum roll angle <code>phi_max = 35 deg</code>, the radial inward curl of the flared ear tip is <code>r_c * (1 - cos(35 deg)) = 0.1808 * r_c</code>. Because the corner radius curves toward the interior of the tube, this lip tucks naturally into the hollow bore when folded 90° rather than colliding with the adjacent side walls.</li>
<li><strong>Tucked flap length &amp; origin-invariant axial shifting:</strong> The tucked flap length is <code>l_flap_tucked = h_perp - t - c_tip - bd</code> with distal corner snipes <code>r_tip = clamp(r_i + 0.5 * c_side, ...)</code> and <code>C^1</code> corner relief notches sampled with 10 arc points each. When a fold-over flap extends past the <code>X = 0</code> start end of a tube, the synthesizer shifts all feature axial coordinates cleanly so nominal world-space positions remain invariant while keeping machine coordinates non-negative.</li>
</ol>

</details>

## Zero Loose Caps, Tight Weld Gaps

Fold-over end-cap flaps are one of those fabrication details that look effortless on the welding table precisely because the geometry behind them respects real steel: editable ASTM A500/A1085 corner radii, 90° neutral-axis bend deduction, kerf-sized corner relief notches, heavy-wall stitch perforations, and automatic HDG vent tracking all working together in one monotonic 360° cut.

## References

1. **ASTM A500/A500M & ASTM A1085/A1085M.** *Standard Specifications for Cold-Formed Welded Carbon Steel Hollow Structural Sections (Corner Radius Tolerances).* ASTM International.
2. **ASTM A385/A385M.** *Standard Practice for Providing High-Quality Zinc Coatings (Hot-Dip) (Vent & Drain Hole Sizing).* ASTM International.
3. **DIN 6935:2011.** *Cold bending of flat rolled steel products (90-degree neutral-axis K-factor and bend deduction).* [DIN Standard](https://www.din.de/en)
4. **ISO 9013:2017.** *Thermal cutting: Classification of thermal cuts, geometrical product specification and quality tolerances.*
5. **Oberg, E., Jones, F. D., Horton, H. L., & Ryffel, H. H.** *Machinery's Handbook* (Sheet-Metal Bend Allowance & Relief Notches). Industrial Press.
