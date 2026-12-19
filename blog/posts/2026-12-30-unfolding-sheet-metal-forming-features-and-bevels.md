---
title: "Unfolding Real-World Sheet Metal STEP Parts: Louvers, Countersinks, and Beveled Bends"
date: 2026-12-30
slug: unfolding-sheet-metal-forming-features-and-bevels
description: "Skip suppressing features in CAD. How RotaryCAM unfolds customer STEP brackets offline with louvers, stiffening beads, dimples, countersinks, bend-zone chamfers, and live V-die press-brake checks."
tags: [engineering, sheet-metal, unfolding, b-rep, rust, plasma, press-brake]
author: "Raphael Randschau"
image: /blog/assets/sheet-metal-forming-unfold-og.png
cta_kicker: "SHEET METAL UNFOLDING IN ROTARYCAM v1.0"
cta_title: "Unfold a louvered, countersunk bracket straight from STEP"
cta_text: "Drop in the 3D part, check the flat blank and V-die warnings, and nest the blank for plasma offline."
---

Drop a customer's 14-gauge (`2.0 mm / 0.075 in`) electrical enclosure or skid-steer battery box STEP file into most plasma CAM unfolders, and you hit the same brick wall: **"Non-developable surface: cannot unfold."**

Nothing is wrong with the bracket. Press-brake shops build parts like this every day. The customer simply modeled four cooling louvers, a couple of stiffening beads, a dimpled drain recess, four `82°` countersunk mounting holes, and a `45°` weld-prep chamfer touching a bend tangent line. Legacy unfolders see a single conical countersink or stamped hood, trip their non-developable surface check, and burn 20 minutes of your shift kicking the file back into a `$4,000` SolidWorks seat (or waiting on engineering in Inventor or Fusion 360) just to suppress features before you can nest a flat blank.

[RotaryCAM](../../) eliminates that CAD cleanup round-trip. Its offline sheet-metal unfolder flattens real customer STEP brackets in milliseconds (running natively on standard 2-axis and 3-axis flat plasma tables as well as 4-axis XYZA rotary machines) by solving the two exact failure modes that break ordinary unfolders: **isolating enclosed forming features on flanges** and **bridging chamfers, weld bevels, and small blend fillets across bend zones and blank edges**.

![Three-panel diagram showing an incoming 3D STEP bracket with louvers, stiffening beads, an 82-degree countersink, and a 45-degree bend chamfer, RotaryCAM's topology isolation, and the resulting plasma-ready 2D flat blank.](../assets/sheet-metal-forming-unfold-overview.png "End-to-end sheet-metal unfolding in RotaryCAM (click to zoom). Panel 1: real-world forming features and bend-zone chamfers cause legacy unfolders to reject the part. Panel 2: RotaryCAM isolates single-flange forming islands and bridges transitional bend chamfers across up to two narrow bevel or fillet strips. Panel 3: the unfolded 2D blank emits exact cuts, kerf-aware louver slits, and HAZ-safe witness scribes.")

## Pillar A: Isolating Forming Features Without Ruining the Blank

Stiffening beads, dimples, louvers, and countersinks are formed *after* the flat blank comes off the plasma table, using a hydraulic dimple die, press-brake tooling, turret punch, or countersink drill. On the cutting table, two things must happen automatically:

1. The unfolder must **not** reject the entire bracket just because a `25 mm (1 in)` dimple is not a flat [developable surface](https://en.wikipedia.org/wiki/Developable_surface).
2. The blank must **not** cut a giant hole where a closed stiffening bead belongs, nor burn away a narrow louver hood before it reaches the punch press.

Instead of failing whenever a part has more than `5%` non-developable surface area, RotaryCAM separates enclosed forming geometry from the structural flanges first. Any localized feature that sits strictly inside a **single** flat flange, stays clear of every bend cylinder and flange edge (at least `max(0.5t, 0.25 mm / 0.010 in)` margin), and stays within realistic stamping bounds (protrusion `<= min(40 mm / 1.57 in, 8t)` and projected area `<= 45%` of its host flange) is isolated cleanly.

Once isolated, RotaryCAM classifies the feature into one of five shop-floor types and matches the flat-pattern output to the cutting and forming tools on your floor:

| Forming Feature | How RotaryCAM Recognizes It | What Goes onto the 2D Plasma Flat Blank |
| --- | --- | --- |
| **Stiffening Bead** | Closed protrusion with length-to-width ratio `>= 2.0` (no through-opening). | `NO CUT` Suppressed from cut contours so the sheet stays solid for the bead die; emits an aligned witness scribe. |
| **Dimple / Emboss** | Closed protrusion with length-to-width ratio `< 2.0`, including double-walled emboss caps where height `h ≈ t` creates a parallel face pair. | `NO CUT` Keeps the sheet solid and emits a witness mark locating the die center and polarity (`UP` / `DN`). |
| **Countersink** | Coaxial conical face on a single flange, handling both standard pilot+cone holes and **full-depth feather-edged cones** with zero cylindrical wall. | `PILOT BORE / DIMPLE` Analytically intersects the cone with both skins to recover `r_min` and **Top vs. Bottom** side (staying synced on **Flip Up/Down**). When `2 * r_min` falls below plasma's physical hole floor (`d/t < 1.0`, or where nitrided plasma HAZ would ruin HSS countersink bits), SmartCAM downgrades it to a clean center-spot dimple for post-drilling. |
| **Louver** | Elongated formed hood (`L/W >= 2.0`) with a through-opening touching both skins. | `KERF-AWARE SLIT` Measures the lance opening against your active kerf: wide openings (`>= 2x kerf`) cut as a closed slot; narrow openings (`< 2x kerf`) emit a single **open centerline lance slit** with lead-in/lead-out suppressed so the arc never melts the hood. Operators running tight turret louver dies can also disable the slit and form off the witness mark to keep pierce dross out of the tear root. |
| **Stamped Cutout Collar** | Compact extruded or flanged hole (`L/W < 2.0`) touching both skins. | `PILOT / WITNESS` Extracts the 3D inner pilot bore and tracks the collar footprint as a witness mark. Because drawn/swaged collars (per DIN 1541) pull vertical wall metal out of the flat sheet and require a smaller pre-pierce than the finished 3D bore, operators can toggle the cut off and use the center witness mark for secondary punching or pre-drilling. |

### Plasma-Safe Forming & Bend Witness Scribes

Marking a flat blank with a cold pneumatic plate marker is one thing. Marking it with a live low-amp plasma arc (**Plasma Mark** mode) introduces real metallurgical risk if a CAM package blindly draws long lines across thin sheet or bend radii.

RotaryCAM adapts every witness scribe to the tool on your gantry and the thickness of the plate:

- **Cold Plate Marker (`Mark`):** Emits either a `+` center cross aligned to the bead or dimple's principal axis or a closed perimeter outline, keeping at least `2.0 mm (0.08 in)` clear of every bend tangent strip.
- **Thermal Plasma Mark (`PlasmaMark`):** Enforces cut-edge clearance `>= max(2x kerf, 3.0 mm / 0.12 in)` and bend-zone clearance `>= max(2x kerf, 2.5 mm / 0.10 in)`. On thin sheet (`< 2.0 mm / 14 ga`), full perimeter outlines automatically downgrade to compact **2-stroke non-crossing L-ticks** to prevent [heat-affected zone (HAZ)](https://en.wikipedia.org/wiki/Heat-affected_zone) burn-through and sheet warping. If a tight flange has no room for a safe mark, RotaryCAM omits it and posts an explicit warning instead of burning into a cut edge.
- **Tensile-Crest Bend Protection:** When scribing mild steel with an air or nitrogen plasma arc, rapid quenching creates a thin, brittle nitride/martensite skin along the mark. On downward (`DN`) bends in plate thicker than `3.0 mm (1/8 in)` or tight radii (`R/t < 2.5`), outer-fiber tensile strain hits `20% to 33%`, turning a continuous plasma line down the bend crest into a crack starter on the press brake. RotaryCAM automatically downgrades continuous or dashed bend lines to short **Edge Ticks**, keeping at least `60%` of the central bend ligament completely unscribed.

## Pillar B: Bridging Bend-Zone Chamfers and Weld Bevels

Even on a bracket with zero louvers or dimples, two everyday CAD details still trip up conventional sheet-metal unfolders: **break-edge chamfers touching a bend line** and **45-degree weld-prep bevels along a blank perimeter**.

![Two-panel cross-section diagram. Left: reconnecting a 90-degree bend cylinder to a horizontal flange across a 45-degree transitional chamfer using sign-bound tangent coincidence. Right: projecting the wider bottom skin edge e_B on a 1/4-inch weld-beveled plate so the flat blank is not undercut by 6.35 mm.](../assets/bevel-bridge-and-max-material.png "How RotaryCAM handles transitional chamfers and perimeter weld bevels (click to zoom). Left: bend cylinders disconnected by a chamfer or small blend fillet are bridged across up to two narrow bevel or fillet strips after verifying exact tangent alignment. Right: beveled perimeter edges project the max-material skin so you never lose weld-prep allowance.")

### 1. Reconnecting Bends Across Break-Edge Chamfers & Blend Fillets

When a designer puts a `0.5 mm (0.020 in)` break-edge chamfer or small blend fillet along a bend tangent seam, the flat flange no longer touches the bend cylinder directly. Most unfolders only look at direct neighboring faces, see a disconnected flange, and abort.

RotaryCAM bridges across up to **two** narrow bevel strips (`15° to 75°` [dihedral angle](https://en.wikipedia.org/wiki/Dihedral_angle)) or small fillets (`r <= 1.5t`, width `<= max(3.5t, 6.0 mm / 0.24 in)`). Before accepting a bridged bend, it verifies geometrically that the bend cylinder truly lines up with that flange: the bend axis must be parallel to the flange within `2.0°`, the radial offset must match the bend radius within `max(0.08t, 0.15 mm / 0.006 in)`, and the bend must overlap the flange axially by at least `max(t, 2.0 mm / 0.08 in)`. That prevents accidental false bridges while cleanly recovering real chamfered bends.

### 2. Max-Material Perimeter Projection for Weld-Beveled Plate

Now consider a `6.35 mm (1/4 in)` structural bracket with a `45°` weld-prep bevel along its outer edge. On the top skin (`side_A`), the edge `e_A` is set back by a full `6.35 mm (1/4 in)` from the bottom skin edge `e_B`.

A standard 2D plasma table cuts square edges; the welder grinds or machines the bevel afterward. If the unfolder blindly traces the top skin, your flat blank comes off the table `6.35 mm (1/4 in)` too short along every beveled edge, leaving zero metal for the weld joint.

RotaryCAM checks every beveled outer edge and hole against both top and bottom skins and automatically projects the **max-material edge** (the wider boundary on outer perimeters, or the tighter boundary on holes), inserting clean miter-closing segments wherever a square edge transitions onto a beveled edge so the contour stitches shut with zero gaps. When a chamfered corner slightly overhangs a bend tangent line, overhang-safe unfolding maps it cleanly onto the adjacent flange instead of collapsing vertices onto the bend line.

## Matching Customer STEP Radii to Your Actual Press-Brake V-Die

In real fabrication shops, customers model arbitrary `R = t` or `0.030 in` inside bend radii in CAD, whereas air bending on your shop press brake over an `8t` V-die produces a natural inside radius governed by the die opening and material tensile strength (`Ir ≈ 0.16 * V` for mild steel, e.g. `5.12 mm` on a `V32` die, scaling from `0.15 * V` on 5052 aluminum up to `0.19 * V` on stainless steel and `0.22 * V` on AR400 wear plate). That air-bend radius shift changes your flat-blank length far more than a `0.5 mm` edge chamfer.

RotaryCAM treats unfolding as a **press-brake-aware** workflow, not just a blind CAD flattening pass. You can keep the STEP file's nominal K-factor, switch to `DIN 6935 Auto`, or pick your actual shop **V-Die Opening** (`V6` through `V160` or custom) and **Brake Material** right inside the unfold card. RotaryCAM recalculates blank length, flags when the CAD inside radius disagrees with your V-die's natural air-bend radius (reporting the exact bend-deduction shift), checks tonnage (`kN/m` or `US ton/ft`), minimum flange width, gooseneck punch clearance, and hole/slot pull, displays the full **Press-Brake Bend Table** (`UP`/`DN` bend order, `R_in`, `K`, `BA`, `BD`, and `V-Die`), and scribes bend lines and `TOP`/`LH`/`RH` orientation marks directly onto the blank alongside your G-code.

![Real RotaryCAM viewport screenshot showing an unfolded 4-bend STEP bracket with DIN 6935 K-factor controls, V32 V-die selection, 188 kN/m tonnage readout, Press-Brake Bend Table, gooseneck punch tip, and CAD-vs-V-die air-bend radius warning.](../../docs/assets/unfold-2-kfactor-scribe.png "Live RotaryCAM Sheet-Metal Unfolding workspace (click to zoom). A 3D bent STEP bracket unfolds directly into a flat blank with live DIN 6935 / K-factor presets, V32 (10.1t) V-die and 188 kN/m tonnage guardrails, gooseneck punch guidance, and explicit warnings wherever the customer's CAD inside radius (3.18 mm) differs from the die's natural air-bend radius (5.12 mm).")

For a step-by-step walkthrough of loading bent assemblies, tuning K-factors, and nesting unfolded blanks alongside flat plates, see [Tutorial 2.5: Sheet Metal Unfolding (Pro)](../../docs/sheet-metal-unfolding.html).

## From Research to the Press Brake (Clean-Room Rust)

Recent peer-reviewed sheet-metal manufacturability research, particularly Ballegeer & Benoit's **BenDFM** taxonomy (*Journal of Intelligent Manufacturing*, April 2026) and CAD-feature-enhanced bending effort studies (*CIRP ICME '26*), makes a crucial distinction between pure geometric validity and **configuration-dependent manufacturability**: flat-pattern emission depends directly on the cutting and forming tools on the shop floor. That same gap drove recent industrial toolkit work (such as CAD Exchanger's MTK 2026.5/2026.6 releases) toward isolating enclosed forming features and bridging transitional bevels.

In RotaryCAM, every piece of this [boundary representation (B-Rep)](https://en.wikipedia.org/wiki/Boundary_representation) pipeline (planar skin pairing, DIN 6935 and fixed [K-factor bend allowance](https://en.wikipedia.org/wiki/Bending_%28metalworking%29), enclosed forming isolation, bend-zone bevel bridging, max-material perimeter projection, plasma-safe scribe emission, and press-brake guard checks) is an **independent clean-room implementation written from scratch in pure Rust**. It uses deterministic ordered collections and pure floating-point math with zero OpenCASCADE runtime dependency, running 100% offline on your shop PC and inside the browser preview with identical deterministic output.

<details>
<summary>Under the hood: B-Rep topology partitioning, cone-plane recovery & sign-bound tangent checks</summary>

RotaryCAM runs the forming-feature and bevel-bridging passes deterministically in ascending face-ID order inside its pure-Rust sheet-metal topology engine before the flat blank is unfolded and normalized:

<ol>
<li>
<strong>Forming Island Partitioning &amp; Double-Walled Emboss Guard:</strong>
Before evaluating the 5% non-developable surface gate, the engine builds the remaining face set:
<pre><code>F_rem = F_all \ (F_kept_flanges U F_bend U F_bridge U F_rim)</code></pre>
Straight-wall faces spanning <code>[0, t]</code> between <code>side_A</code> and <code>side_B</code> are classified into <code>F_rim</code> (normal cut edges and through-holes) <em>unless</em> they touch a non-rim forming face (keeping countersink pilot cylinders and louver lance mouths inside their parent island). When a double-walled emboss has protrusion height <code>h ~= t</code>, its parallel top/bottom cap pair is pruned from the main flange tree during connected-component pruning and retained in <code>F_rem</code> so it folds back into the forming island rather than triggering a fake flange. Deterministic <a href="https://en.wikipedia.org/wiki/Breadth-first_search">breadth-first search (BFS)</a> over <code>F_rem</code> accepts a component <code>C_i</code> only when:
<ul>
<li>Single host flange and zero bend adjacency: <code>|N_kept(C_i)| == 1</code> and <code>N_bend(C_i) == empty</code>.</li>
<li>Strict 2D containment of the projected <a href="https://en.wikipedia.org/wiki/Convex_hull">convex hull</a> inside the host flange outer wire with margin <code>&gt;= max(0.5 * t, 0.25 mm)</code>.</li>
<li>Bounded protrusion <code>h &lt;= min(40.0 mm, 8.0 * t)</code> and projected area ratio <code>A_proj / A_host &lt;= 0.45</code>.</li>
</ul>
Principal axis and length/width aspect ratio are computed via an exact 2D <a href="https://en.wikipedia.org/wiki/Minimum_bounding_box">minimum-area oriented bounding box (OBB)</a> over the projected convex hull.
</li>

<li>
<strong>Analytical Cone-Plane Countersink Recovery:</strong>
For any island containing a coaxial conical face (axis aligned to host normal within <code>|a . n| &gt;= 0.98</code>), the engine intersects the analytic cone directly with both flange skin planes <code>z_A</code> and <code>z_B</code>:
<pre><code>r(z) = |r_ref + z * tan(alpha_semi)|</code></pre>
If a coaxial pilot cylinder exists, <code>r_min</code> comes from the cylinder radius; on a full-depth feather-edged countersink with no cylindrical land, <code>r_min = min(r(z_A), r(z_B))</code> and <code>r_max = max(r(z_A), r(z_B))</code>. Whichever skin holds <code>r_max</code> sets <code>CountersinkSide::Top</code> or <code>Bottom</code>, automatically inverting when the operator toggles <em>Flip Up/Down</em>. A 32-point analytic circle at <code>r_min</code> is injected pre-stitch as a clean circular hole, then gated downstream by SmartCAM's minimum-hole-diameter policy.
</li>

<li>
<strong>Depth &lt;= 2 Manifold BFS &amp; Sign-Bound Tangent Coincidence:</strong>
Unattached bend cylinders search up to two manifold edge hops (edge valence <code>&lt;= 2</code>) across transitional faces bounded by minor OBB width <code>&lt;= max(3.5 * t, 6.0 mm)</code> and area <code>&lt;= 0.25 * A_host</code>. A candidate cylinder <code>(o_b, a_hat, R, sigma_cyl)</code> with <code>sigma_cyl = +1</code> (inward/concave) or <code>-1</code> (outward/convex) connects to flange skin <code>(p_side, n_side)</code> if and only if:
<pre><code>|n_side . a_hat|                           &lt;= sin(2.0 deg)
|(o_b - p_side) . n_side - sigma_cyl * R|  &lt;= max(0.08 * t, 0.15 mm)
axial_overlap(cyl, flange_skin)            &gt;= max(1.0 * t, 2.0 mm)</code></pre>
Accepted transitional faces are added to <code>F_bridge</code> so they are excluded from the non-developable gate and treated as internal bend seams during skin-boundary extraction. Overhanging coordinates outside <code>[0, theta]</code> delegate directly to the parent or child flange transform instead of clamping onto the bend tangent line.
</li>

<li>
<strong>Max-Material Bevel Projection &amp; Miter Closing:</strong>
For each <code>side_A</code> boundary edge bordering a <code>15 deg</code> to <code>75 deg</code> planar bevel face reaching <code>side_B</code>, the engine probes an adaptive epsilon <code>eps = clamp(0.05 * L, 0.001, 0.25) mm</code> perpendicular to the edge against the host wire polygon to verify the true outward normal <code>n_out</code>, then evaluates:
<pre><code>Delta = (p_B - p_A) . n_out</code></pre>
Whenever <code>Delta &gt; 0.001 mm</code>, the projected opposite-skin edge <code>e_B</code> replaces <code>e_A</code>, and explicit 2-point miter-closing segments <code>[p_A, p_B]</code> are appended at every <code>side_A &lt;-&gt; side_B</code> transition so the 2D boundary stitcher closes the blank loop with zero gaps.
</li>
</ol>

</details>

## References

1. Ballegeer, M., & Benoit, D. F. (2026). *BenDFM: A taxonomy and synthetic CAD dataset for manufacturability assessment in sheet metal bending*. Journal of Intelligent Manufacturing (April 2026), `doi:10.1007/s10845-026-02857-9` ([arXiv:2603.13102](https://arxiv.org/abs/2603.13102)).
2. Ballegeer, M., Van Camp, T., Jaspers, W., Bayar, A., Soe, A. N., Roelfs, M., Benoit, D. F., Decraemer, B., & Duflou, J. R. (2026). *CAD-feature enhanced machine learning for manufacturing effort estimation on sheet metal bending parts*. CIRP ICME '26 ([arXiv:2605.12266](https://arxiv.org/abs/2605.12266)).
3. CAD Exchanger (2026). *Manufacturing Toolkit (MTK) 2026.5 & 2026.6 Sheet-Metal Forming Feature Recognition and Unfolding Release Notes*.
4. DIN 6935 (2011). *Cold bending of flat rolled steel products* (empirical neutral-axis K-factor formula for air bending).
