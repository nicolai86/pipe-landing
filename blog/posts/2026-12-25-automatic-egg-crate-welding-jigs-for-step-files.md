---
title: "Automatic Egg-Crate Welding Jigs for Arbitrary STEP Weldments"
date: 2026-12-25
slug: automatic-egg-crate-welding-jigs-for-step-files
description: "How RotaryCAM synthesizes flat-pack egg-crate welding jigs from any 3D STEP assembly with dual-pose thermal shrinkage relief, 40 mm weld-toe keep-out shifting, Poka-Yoke half-lap slots, and swept-OBB lift-out verification."
tags: [rust, welding-jigs, step, fabrication, cad, algorithms]
author: "Raphael Randschau"
image: /blog/assets/egg-crate-welding-jigs-og.png
cta_kicker: "EGG-CRATE WELD JIGS IN ROTARYCAM v1.0"
cta_title: "Build a weld jig for your next frame without opening CAD"
cta_text: "Load the STEP weldment, check the rib slots and lift-out in 3D, and nest the jig plates for your plasma table."
---

Building a custom fixture table for a one-off or small-batch tube weldment usually takes longer than cutting the parts themselves. A fabricator opens CAD, projects half a dozen cross-sections onto flat plate sketches, manually trims U-notches around bent tubes, adds half-lap egg-crate slots, forgets to shift one rib clear of a weld joint, cuts the fixture on the plasma table, and discovers *after* welding the frame that thermal shrinkage locked the assembly tightly inside the jig.

RotaryCAM eliminates that entire ritual with **one-click flat-pack egg-crate welding jig synthesis** directly from any 3D STEP assembly. Drop in a headache rack, bumper, roll-cage hoop, or multi-tier structural tower, and the engine emits nest-ready flat-plate ribs, spines, baseplates, and riser shelves in pure Rust with zero manual CAD modeling.

![Three-panel architecture diagram showing weld-toe keep-out rib station planning, dual-pose cold-fit and post-weld shrinkage U-notch cradles with 60x40 mm F-clamp windows, and swept-OBB lift-out verification](../assets/egg-crate-welding-jigs-overview.png "Automatic egg-crate welding jig synthesis (click to zoom). Left: auto plate sizing and 40 mm weld-toe keep-out shifting. Center: dual-pose cold-registration and post-weld shrinkage U-notches with 3-5 deg release draft and F-clamp windows. Right: swept-OBB extraction verification along the lift axis.")

## 1. Plate Sizing, Weld-Toe Keep-Out & Poka-Yoke Half-Lap Slots

A useful shop-floor jig has to survive real welding heat and assemble without a blueprint. Before cutting a single cradle notch, the planner locks in four physical shop constraints:

- **Automatic plate thickness:** Light and medium weldments default to `3/16 in` (`4.76 mm`, or `5 mm` metric) plate; whenever total weldment mass exceeds `330 lb` (`150 kg`), the synthesizer automatically steps up to `1/4 in` (`6.35 mm`, or `6 mm` metric) plate, with manual thickness override available for whatever drops sit on your rack.
- **Strict weld-toe keep-out shifting (`>= 30 mm`, default `40 mm`):** Every candidate rib station is checked against the assembly contact graph's joint centroids from [Weldment Fabrication Synthesis](../../docs/weldment-fabrication-synthesis.html). If a rib lands inside the `40 mm` (`1.57 in`) keep-out zone around a miter or saddle weld, it automatically shifts clear so the welder has full torch access and never accidentally fuses the jig to the frame.
- **Plasma-ready Poka-Yoke half-lap slots:** Spines and ribs interlock with configurable slip-fit half-lap slots (`0.010 in` / `0.25 mm` default clearance, tuned alongside [Kerf & Taper Calibration](../../docs/kerf-taper-calibration-coupon.html) so ISO 9013 plasma bevel never causes binding). Every slot automatically adds a **45 deg Flared Bell-Root relief** at the bottom so rounded plasma kerf corners never stop mating ribs from seating dead-flat, plus **45 deg entry chamfers** on slot openings and male tabs while SmartCAM keeps pierces and lead-ins off datum corners. Slots are offset asymmetrically by at least `15 mm` (`0.59 in`) so it is physically impossible to assemble a rib backward or upside down, and every plate carries single-stroke station scribes for pneumatic markers or low-amp plasma marking (and on tables without scribing enabled, the asymmetric Poka-Yoke offsets still physically prevent swapping ribs).
- **Modular welding table pin registration:** Optional table-pin registration holes and horizontal pin feet snap directly to **`5/8 in` on `2 in` (`50.8 mm`) centers** (BuildPro / CertiFlat / Langmuir), **`16 mm` (D16) on `50 mm` centers**, and **`28 mm` (D28) on `100 mm` centers** (Siegmund / Demmeler), with plasma exit-conicity-compensated hole diameters and radial thermal-expansion obround slots centered on the primary datum pin.
- **Selectable world build planes:** Operators can leave the build plane on `Auto` or lock the jig base directly to world `XY` (`+Z` lift), `XZ` (`+Y` lift), or `YZ` (`+X` lift) right in the Egg-Crate Jig Fixture Guide window:

![RotaryCAM Egg-Crate Jig Fixture Guide showing a 14-plate multi-tier fixture generated for a truck headache rack with build-plane selector, 40 mm weld-toe keep-out, 4 deg draft, and live Lift-Out Extraction slider](../../docs/assets/weldment-synth-05-jig-fixture-window.png "Live Egg-Crate Jig Fixture Guide in RotaryCAM (click to zoom): 4 cradle ribs, 2 longitudinal spines, and 8 removable Tier-2 risers generated in 3/16 in (4.76 mm) plate for a truck headache rack, with verified 40.2 mm weld-toe clearance and an interactive Lift-Out Extraction slider.")

## 2. Dual-Pose Cradles: Cold Registration + Post-Weld Shrinkage Relief

Here is the single biggest trap in CAD-generated welding jigs: **weld shrinkage**. When you weld a closed rectangular frame or a multi-bay rack, transverse weld contraction pulls the side rails inward by `0.5` to `2.0 mm`. If every U-notch was cut to a tight `0.010 in` (`0.25 mm`) cold fit, the welded frame clamps itself onto the inner walls of the jig and has to be beaten free with a dead-blow hammer.

RotaryCAM estimates `s_pull` automatically per joint from Blodgett's empirical transverse weld shrinkage model solved across the closed frame (with both a global shrinkage multiplier and per-joint overrides so pulsed MIG on thin-wall chromoly and heavy multi-pass spray-transfer HSS can be dialed in accurately), and profiles every U-notch against **two poses simultaneously**:

- **Cold pre-weld pose (`+0.5 mm` registration):** Outer datum walls hold the raw tack-up steel squarely in position before welding.
- **Post-weld shrinkage pose (`max(1.0 mm, s_pull + 0.5 mm)` relief):** Inner-loop cradle walls open smoothly to accommodate predicted weld contraction, combined with a monotonic **`3 deg` to `5 deg`** (default `4 deg`) upward release draft so the finished weldment lifts straight out without binding.
- **F-clamp pass-through windows:** Directly `25 mm` (`1.0 in`) below each saddle, the synthesizer punches a `60 x 40 mm` (`2.36 x 1.57 in`) rounded-corner F-clamp window, automatically verifying a minimum `12 mm` (`0.47 in`) structural steel ligament floor so the rib never buckles under clamp force.

## 3. Swept-OBB Extraction & Multi-Tier Risers

A flat-pack jig is useless if a diagonal gusset, bent-tube arch, or upper rail traps the finished weldment underneath an overhanging rib.

Before finalizing any plate contour, the engine runs a **universal multi-plane slab clearance profiler** followed by a **swept [oriented bounding box (OBB)](https://en.wikipedia.org/wiki/Minimum_bounding_box#Oriented_minimum_bounding_box) interference check** along `+lift_axis_world`:

- **Bent-tube hoops & arches:** Instead of wrapping a curved roll-bar hoop in one giant coarse bounding box, each bent tube is decomposed into a per-spine-segment OBB collision chain so ribs cradle the real tube geometry tightly while guaranteeing zero interference on upward extraction.
- **Stacked multi-tier weldments:** When a headache rack or tower has upper-tier rails stacked directly above lower rails, single-piece ribs cannot reach the upper tier without trapping the lower tier. The planner automatically emits **two-stage removable upper-tier riser shelves** and optional axial end stops (skipping redundant stops to respect [3-2-1 kinematic locating](https://en.wikipedia.org/wiki/Kinematic_coupling) without over-constraining the frame).

The entire synthesis pass generates a 14-plate multi-tier rack fixture, verifies lift-out clearance, and drops every flat plate into the 2D nester in under `0.2` seconds, 100% offline.

<details class="blog-details">
<summary>Under the hood: dual-pose cradle bounds, swept-OBB extraction, build-plane types, and clean-room architecture</summary>

RotaryCAM's egg-crate welding jig synthesizer, dual-pose U-notch profiler, multi-tier riser planner, and swept-OBB interference verifier are independent, clean-room Rust implementations written from scratch with zero OpenCASCADE dependency (all 23 welding jig unit tests covering dual-pose thermal relief, `40 mm` weld-toe keep-out shifting, bent-tube hoops, 4-level stacked towers, F-clamp ligament checks, table-pin grids, and swept-OBB extraction pass in `0.15 s`), based on the published computational-geometry and fixture-design principles cited below:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum EggCrateBuildPlane {
    #[default]
    Auto,
    Xy, // base plane XY, lift normal +Z
    Xz, // base plane XZ, lift normal +Y
    Yz, // base plane YZ, lift normal +X
}

impl EggCrateBuildPlane {
    #[must_use]
    pub const fn lift_axis_world(self) -> Option<[f64; 3]> {
        match self {
            Self::Auto => None,
            Self::Xy => Some([0.0, 0.0, 1.0]),
            Self::Xz => Some([0.0, 1.0, 0.0]),
            Self::Yz => Some([1.0, 0.0, 0.0]),
        }
    }
}
```

<ol>
<li><strong>Swept-OBB lift-out verification:</strong> Every jig plate is decomposed into axis-aligned 2D slab collision blocks extruded by plate thickness <code>t_plate</code>. To prove the finished weldment lifts clear along unit vector <code>u_lift</code>, each member's post-weld OBB (or per-segment spine OBB chain for bent tubes) is swept along <code>+u_lift</code> and tested against every jig plate block via the 3D <a href="https://en.wikipedia.org/wiki/Hyperplane_separation_theorem" target="_blank" rel="noopener noreferrer">Separating Axis Theorem (SAT)</a>.</li>
<li><strong>Monotonic release draft &amp; adjacent rail merging:</strong> Each cradle side wall is tilted outward by <code>theta_draft in [3 deg, 5 deg]</code> and verified to widen monotonically with increasing height along <code>+u_lift</code>. When two parallel rails sit close enough that their U-notches overlap, the top-profile boolean merges them into a single continuous drafted pocket without creating thin fragile steel slivers.</li>
<li><strong>Plasma bell-root slot relief &amp; radial pin elongation:</strong> Half-lap slots flare into a <code>45 deg</code> bell-root relief (<code>e = clamp(0.90 * kerf, 1.25, 1.60 mm)</code>) with <code>45 deg</code> entry chamfers so plasma kerf corner radii never keep mating ribs from seating flush. Modular table pins apply plasma exit-conicity hole compensation and radial thermal-expansion obround elongation <code>E_slot(L) = clamp(2.0 + 0.0035 * L, 6.0, 12.0) mm</code> centered on the primary datum pin.</li>
<li><strong>3-2-1 non-overconstraint axial stops &amp; flat-sheet emission:</strong> On open-ended frames, axial end stops register one datum end along the primary axis while leaving the opposite thermal-expansion end free so the frame never binds lengthwise during cooling. Every emitted jig plate is a counter-clockwise closed outer contour with clockwise interior clamp windows and single-stroke scribe paths ready for 2D true-shape nesting on <code>3/16 in</code> or <code>1/4 in</code> stock.</li>
</ol>

</details>

## Cut the Fixture Before You Strike an Arc

Instead of burning half a day laying out chalk lines on a weld table, or burning a fresh `4x8` sheet on a one-off fixture, drop the customer STEP assembly in, generate the egg-crate jig plates alongside the weldment's own flat gussets, and pack them straight onto shop-floor scrap drops using [Photo-to-Remnant Nesting](../../docs/photo-remnant-nesting.html). The slots lock together one way only, the clamps drop straight through the `60 x 40 mm` windows, and the finished frame lifts cleanly out of the drafted cradles as soon as the welds cool.

## References

1. **Gottschalk, S., Lin, M. C., & Manocha, D. (1996).** *OBBTree: A Hierarchical Structure for Rapid Interference Detection.* Proceedings of SIGGRAPH '96, pp. 171-180. [DOI: 10.1145/237170.237244](https://doi.org/10.1145/237170.237244)
2. **Boyes, W. E. (1989).** *Handbook of Jig and Fixture Design* (2nd ed., 3-2-1 Locating Principles). Society of Manufacturing Engineers.
3. **Blodgett, O. W. (1966).** *Design of Welded Structures* (Transverse & Longitudinal Weld Shrinkage Mechanics). James F. Lincoln Arc Welding Foundation.
