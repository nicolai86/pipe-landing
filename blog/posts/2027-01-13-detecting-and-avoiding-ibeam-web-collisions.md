---
title: "Detecting and Avoiding I-Beam Web Collisions in Plasma Cut Path Generation"
date: 2027-01-13
slug: detecting-and-avoiding-ibeam-web-collisions
description: "Why cutting bolt holes and copes inside I-beam and C-channel webs snaps plasma torch bodies against overhanging flanges, and how RotaryCAM models conical torch reach, AISC k-zone root fillets, and physical web lead-in containment."
tags: [ibeam, structural-steel, cnc-plasma, open-section, collision, plasma-cam]
author: "Raphael Randschau"
image: /blog/assets/ibeam-web-collisions-og.png
cta_kicker: "I-BEAM WEB SAFETY IN ROTARYCAM v1.0"
cta_title: "Check your W-beam web holes for flange crashes before you cut"
cta_text: "Load the beam STEP, see torch clearance warnings on web holes in 3D, and post 4-axis G-code offline."
---

Ask any structural steel fabricator who cuts `W`-beams or `C`-channel on a 4-axis rotary plasma table what breaks the most magnetic torch breakaways, and they will give you the exact same answer: **web holes placed too close to an overhanging flange**.

In 2D CAD, a `7/8 in` (`22.2 mm`) bolt hole centered `1.5 in` (`38.0 mm`) from the inner flange of a `W6x15` I-beam looks completely clear. There is plenty of flat web steel around the hole. On the plasma table, however, a plasma torch is **not a zero-width laser beam**: it is a `28 mm` (`1.10 in`) diameter shield cap widening upward into a 15° conical torch body. When the torch drops `73 mm` (`2.9 in`) down between two overhanging flanges to pierce and then track that web down at a `3 mm` (`0.12 in`) cut height (where Z-depth into the pocket, and conical flange-lip interference, is at its worst-case maximum), the upper torch body slams sideways into the top flange lip long before the nozzle ever reaches the hole's perimeter.

Here is how RotaryCAM models real conical torch geometry, rolled AISC `k`-zone root fillets, and physical web lead-in bounds so I-beam and channel web collisions are caught and avoided before a single line of G-code leaves your workstation.

![Three-panel diagram showing a 15-degree conical plasma torch interfering with an overhanging I-beam flange, dual flange-throat and rolled k-zone root-fillet margin checks, and physical web lead-in containment](../assets/ibeam-web-collisions-overview.png "I-beam and C-channel web collision detection (click to zoom). Left: conical torch body widening above the shield cap as it reaches past overhanging flanges. Center: dual margin check against both the clear flange throat and rolled AISC k-zone root fillets. Right: physical web lead-in containment inside ±v_inner bounds.")

## 1. Modeling the Conical Torch Inside an Overhanging Flange Pocket

When the rotary chuck rotates an I-beam (`W`-shape / `S`-shape) or `C`-channel so the web faces straight up toward the vertical torch, the overhanging flanges form a physical canyon around the cut zone. Using standard structural dimensions where `h` is the beam depth (AISC `d`), `w` is the flange width (AISC `b_f`), `tf` is the flange thickness, and `tw` is the web thickness:

- On an **I-beam**, each flange overhangs the web by `flange_overhang = 0.5 * (w - tw)`.
- On a **C-channel** cut from the open inner web side, the flanges overhang by the full `flange_overhang = w - tw`.

As the nozzle tracks at `cut_height` above the web (the deepest Z-reach after piercing at higher pierce height), the height of the flange lip above the shield cap face is `z_reach = max(flange_overhang - cut_height, 0)`. At that height, a conservative bounding frustum with shield diameter `shield_od` (default `28.0 mm`) and body half-angle `half_angle` (default 15°) has widened to an effective collision radius of:

`r_torch = 0.5 * shield_od + z_reach * tan(half_angle)`

Plug our opening **`W6x15`** beam (`d = 152 mm`, `b_f = 152 mm`, `tw = 5.8 mm`) straight into that formula: `flange_overhang` is `73.1 mm`. At a `3.0 mm` cut height, `z_reach` is `70.1 mm`, which adds `18.8 mm` of cone expansion to the `14.0 mm` shield radius. Your torch now needs **`32.8 mm` (`1.29 in`) of clear lateral margin** measured to the **nozzle/kerf centerline**. On that `7/8 in` (`22.2 mm`, radius `11.1 mm`) hole centered `38.0 mm` from the inner flange face, the closest edge of the hole puts the nozzle at `38.0 - 11.1 = 26.9 mm`: **`-5.9 mm` (`-0.23 in`) of guaranteed breakaway collision!**

## 2. Checking Both the Flange Throat AND the Rolled `k`-Zone Fillet

Overhanging flange lips are only half of the collision geometry. Hot-rolled structural I-beams and channels also have thick internal root fillets (`r_fillet`) connecting the web to the flange, defining the AISC `k`-zone (`k_zone = tf + r_fillet`). RotaryCAM reads the rolled root fillet directly from the STEP model (or falls back conservatively to AISC `k_det`-style detailing bounds, conservatively enveloping the thicker root-side shoulder on `2:12` tapered `S`-shape and American Standard `C`-channel flanges).

If a bolt hole or lead-in strays into the `k`-zone, the torch nozzle slams into the curved fillet shoulder (or tries to pierce twice the nominal web thickness while THC chases the sloping metal). Our open-section clearance checker evaluates **both** physical margins in one pass:

```rust
let flange_overhang_mm = if !is_inner_web_cut {
    0.0
} else if stock.profile == StockProfile::IBeam {
    (0.5 * (w - tw)).max(0.0)
} else {
    (w - tw).max(0.0)
};
let z_reach_mm = (flange_overhang_mm - safe_z_offset).max(0.0);
let r_torch_mm = 0.5 * safe_shield_od
    + z_reach_mm * libm::tan(safe_half_angle_deg * (std::f64::consts::PI / 180.0));

// Clear web half-span between inner flange faces; check conical torch body at lip height
let half_throat_mm = 0.5 * (h - 2.0 * tf).max(0.0);
let flange_margin = half_throat_mm - safe_y_web_offset - r_torch_mm;

// Shield cap radius check at web level against the rolled AISC k-zone shoulder
let k_zone = tf + resolved_fillet;
let k_margin = 0.5 * (h - 2.0 * k_zone).max(0.0) - safe_y_web_offset - 0.5 * safe_shield_od;

let margin_mm = flange_margin.min(k_margin);
let is_clear = margin_mm >= 0.0;
```

Whenever `margin_mm < 0.0`, RotaryCAM raises a structured `conical_torch_flange_clearance_violation` warning reporting the exact negative interference margin and the minimum safe distance from the inner flange face. Because RotaryCAM models the torch as a conservative `(shield_od, half_angle)` bounding frustum, operators can swap to slim extended-reach HyAccess / Duramax consumables (updating `torch_shield_diameter_mm` and effective cone angle in machine settings to account for the slim extended neck) or relocate the cut before wasting a beam.

## 3. Physical `±v_inner` Web Lead-In Containment & Flange-Tip Free Edges

Even when a web hole *itself* clears the overhanging flanges, a carelessly placed lead-in can still push the pierce point straight toward the flange wall or into the `k`-zone fillet.

During lead-in validation and finalization for open sections (`IBeam`, `Channel`, and `AngleIron`):

- **Web `±v_inner` containment:** Every candidate lead-in point and arc on a web feature is tested against the physical inner flange bounds (`±v_inner`). When a default pierce leans toward a flange wall, the planner **automatically rotates the pierce angle inward toward the web centerline**, saving you from manually re-clocking 40 splice-plate bolt holes one by one.
- **Flange-tip free-edge stations:** When cutting open-section sever cuts (`StartCut` / `EndCut`) or flange copes, the planner tracks the exact rotary angles of the four flange tips (`atan2(h, w)` and its three reflections) so lead-ins and transitions never treat an open air gap between flanges as solid steel.
- **Independent G-code spatial safety verification:** After post-processing, our [3-station spatial safety linter](../spatial-safety-linter-separation-logic/) independently decodes the emitted `.nc` file and sweeps the full 3D torch body envelope against the rotating I-beam cross-section across every rapid, pierce, and rotary index move (including checking Z retraction past the beam's diagonal flange-tip swing radius `sqrt((d/2)^2 + (b_f/2)^2)` during 90° and 180° A-axis rotations).

Every open-section clearance, `k`-zone, and lead-in containment check runs deterministically in sub-millisecond time on every parametric edit, 100% offline.

<details class="blog-details">
<summary>Under the hood: web sample classification, default fillet fallback, and clean-room architecture</summary>

RotaryCAM's open-section cross-section model, conical torch-body flange clearance checker, and `±v_inner` lead-in containment validator are independent, clean-room Rust implementations written from scratch based on standard structural steel geometry and AISC detailing practice cited below:

<ol>
<li><strong>Web-face sample detection:</strong> Each sampled point <code>(x, a)</code> along a feature's raw path (or center + hole radius when un-sampled) is evaluated on the cross-section to obtain its surface normal <code>(nu, nv)</code> and local web offset <code>v</code>. Samples with <code>|nu| &gt;= |nv|</code> lie on the web; the worst-case <code>max(|v|)</code> drives the lateral clearance margin against the nearer flange.</li>
<li><strong>Rolled root-fillet fallback:</strong> When a STEP model omits explicit inner root fillets (or a user enters nominal beam dimensions without CAD), <code>resolved_fillet</code> falls back to <code>min(tf, 0.15 * min(w, h))</code> so the <code>k</code>-zone check stays conservative instead of assuming a zero-radius sharp corner.</li>
<li><strong>Outer-web vs. inner-web asymmetry on C-channels:</strong> Unlike symmetric I-beams (where both sides of the web sit inside overhanging flanges), a C-channel's flat outer back (<code>nu &gt; 0</code>) has zero flange overhang, whereas its inner pocket (<code>nu &lt; 0</code>) has full overhang <code>w - tw</code>. The evaluator inspects <code>cross.nu &lt; 0.0</code> so outer-back channel cuts are never falsely flagged.</li>
</ol>

</details>

## Keep Your Torch Off the Flanges

Cutting structural beams on a rotary plasma table saves hours of mag-drilling and torch-coping by hand, as long as your CAM actually knows how wide your torch body is. Modeling the 15° bounding cone, the rolled `k`-zone fillet, and the `±v_inner` web bounds turns flange crashes from an expensive shop-floor surprise into a zero-cost warning before you ever hit Cycle Start.

<div class="blog-inline-cta" role="region" aria-label="Try a coped W10x22 cantilever crane bracket in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect a W10x22 cantilever crane bracket with double copes and web cutouts</strong>
    <span class="blog-inline-cta-text">Edit web bolt grids, 4 in circular web cutouts, AISC J1.6 cope fillets, or the 30-degree skewed miter in your browser and inspect 4-axis QTPlasmaC G-code live.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=dZHRbsMgDEXf8xWWJu2pyhLSbuokvmOPFXHcFJVABs5G_36mzbRK256Ay_XlYD_AW9tkpQCNZ-vogyJgNJ6gjwbPxK8whKV3BBhm2kDXDDTCZJniBj6phz5ESvAIR2f8KFXBcaoWbzmB9dVk8GQlzFm_ZPR4eOfZmSRyNceAlBLczuKUSGscmP1eVXha8AyOjgxnojksrJ8lrkocRF-RHXl4UTfZRMaFoSczHQopcJivG72td7mt1c56gWMO0y856qaWtbqyw9Eg6fKzrFXdyPUY7aBV7mC2jCcRS81oRjrcC4M1uu2e2oIpJEIMaCNK4-4D5RYuuln925L_v3v7l_sOsnxxbXvW5WHwWXfgL1p9szYrqu5-INsbJPmhdOw6SpAQJ6Yy3OoL" class="blog-cta-primary blog-inline-cta-btn">Open W10x22 Crane Bracket in Live Editor</a>
  </div>
</div>

## References

1. **AISC (2023).** *Steel Construction Manual* (16th ed., Part 1: Dimensions and Properties of W-Shapes, S-Shapes, and C-Channels; `k_det` Detailing Dimensions). American Institute of Steel Construction.
2. **ASTM A6/A6M.** *Standard Specification for General Requirements for Rolled Structural Steel Bars, Plates, Shapes, and Sheet Piling.* ASTM International.
3. **Hypertherm.** *Extended-Reach Consumables & Torch Geometry Clearance Guidelines for Structural Steel Cutting.*
