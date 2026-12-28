---
title: "Cut What Is on Your Rack With Exact Geodesic Stock Substitution"
date: 2027-02-04
slug: rack-aware-stock-substitution
description: "Swap metric or out-of-stock CAD tube profiles directly onto local shop rack inventory with exact geodesic re-unwrapping, live d/t plasma physics, and assembly fit-up warnings."
tags: [v1.2, rotary, nesting, plasma-physics, quoting]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Cut what is on your rack, not what CAD assumed"
cta_text: "Test RotaryCAM offline on your own STEP weldments. Preview geodesic re-unwraps, d/t hole checks, and cut charts before striking an arc."
image: /blog/assets/rack-aware-stock-substitution-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every North American fab shop sees this email weekly. A customer sends a multi-solid STEP weldment modeled in metric tubing: `50x50x3.0 mm` HSS frames, `48.3x3.2 mm` EN 10219 pipe braces, or `60x40x3.0 mm` rectangular rails. You are not ordering a special mill run when you have 14 sticks of `2"x2"x0.120"` (`50.8x50.8x3.048 mm`) A500 sitting on Rack B-3, plus clean 8-foot drops from last week's job.

In conventional CAM, that leaves two bad options:

1. **Reopen the assembly in SolidWorks or Fusion 360**, rebuild every structural member, repair broken mates and copes, and re-export STEP. That burns half an afternoon before you cut a single inch of steel.
2. **Override the nominal tube size in CAM** and hope for the best. On a rotary plasma table, a naive dimension edit leaves stale `(X, A)` toolpaths, wrong miter lengths, misaligned saddle copes, stretched bolt holes, outdated `d/t` hole callouts, and hidden fit-up clashes that only appear on the welding table.

In RotaryCAM v1.2, **Rack-Aware Stock Substitution** ("Cut What's On My Rack") solves this directly in CAM. Pick the bar or linear drop on your rack, inspect the exact geometry, plasma physics, and assembly fit-up diff live, and apply it in one click without reopening CAD.

![Three-panel technical overview of Cut What Is on Your Rack With Exact Geodesic Stock Substitution](../assets/rack-aware-stock-substitution-overview.png "Cut What Is on Your Rack With Exact Geodesic Stock Substitution (click to zoom)")

## Why Naive Perimeter Scaling Breaks Rotary Cuts

On a 4-axis XYZA rotary plasma table, every feature lives in unwrapped `(X, A)` coordinates: axial position `X` along the tube and rotary angle `A` around the cross-section. When you swap `50x50x3.0 mm` to `50.8x50.8x3.048 mm` (or bump up to `60x60x6.0 mm`), scaling the unwrapped path by the perimeter ratio fails in four ways:

- **Bolt holes turn into ovals.** Scaling `A` stretches a `10.0 mm` bolt hole around the circumference so it no longer fits an M10 or 3/8" bolt.
- **45-degree miter tips drift into negative `X`.** A wider cross-section pushes the long point of an oblique miter past `X = 0` into the chuck datum, breaking single-part G-code and Pack Mode stick nesting.
- **Corner fillets lose tangency.** HSS mill corner radii (`R_mill`) change with wall thickness. Missing those tangency knots leaves miter gaps to fill with weld wire.
- **Open sections collapse.** Angle iron, C-channel, and I-beams have no closed perimeter; blind angle scaling pushes flange holes right off the physical steel leg.

## Exact Geodesic Re-Unwrapping Without a B-Rep Kernel

Re-running a 3D B-Rep CAD kernel on every rack click would be slow and fragile on messy STEP imports. Instead, RotaryCAM v1.2 runs deterministic pure-Rust geodesic re-unwrapping directly on each part's feature geometry in under 5 milliseconds.

```
Customer STEP (50x50x3.0 mm)       Shop Rack B-3 (2"x2"x0.120" / 50.8x50.8x3.048 mm)
           |                                          |
           +-----> [1. Pre-Sub Baseline Snapshot] <---+
                                 |
         +-----------------------+-----------------------+
         v                       v                       v
  [Planar Miters]       [Cylindrical Saddles]     [Holes & Slots]
  OLS 3D plane fit      Closed-form quadratic     Arc-length anchored
  + 8 HSS corner knots  + coupled header OD       10.00 mm stays 10.00 mm
  + inner wall offset   + D < 0 overhang guard    + fillet & wall checks
         |                       |                       |
         +-----------------------+-----------------------+
                                 v
             [Axial Normalization: min_x -> 0.0, new_length]
                                 v
        [Live d/t Physics + Cut Chart Rematch + Fit-Up Warnings]
```

### Planar Miters and Cylindrical Saddles
For oblique miters, RotaryCAM maps the original cut path back to 3D stock-local coordinates `(u, v, x)`, fits the cutting plane `x(u, v) = a_0 + a_u * u + a_v * v` via ordinary least squares (`< 0.15 mm` RMS), and re-evaluates it onto the new profile. On rectangular HSS, it injects all 8 corner-tangency knots from the new `R_mill` and adaptively bisects corner arcs to `<= 0.01 mm` chord error. It also regenerates the inner-wall cut path for the new wall thickness so zero-bevel compensation stays accurate.

For tube-to-tube copes, RotaryCAM solves the closed-form quadratic cylinder intersection using the mating header's orientation and offset. If the mating header is swapped in the same batch, the new header OD is coupled automatically. If a wider branch now overhangs its header (`R_branch + |offset| > R_header`), the negative discriminant is clamped safely to `0.0` (zero `NaN`) and the exact overhang in mm is flagged as a critical warning.

> **Stop rebuilding customer STEP assemblies just to match your steel rack.** RotaryCAM runs 100% offline on your shop floor, lets you preview live geodesic re-unwraps and plasma cut charts on your own files, and keeps your rotary table cutting instead of waiting on CAD rework. [Download the Free Trial](../../download/thanks.html)

### True-Size Holes, Zero-Drift Baselines, and Axial Normalization
Physical fastener geometry is never scaled. A `10.00 mm` hole on `50x50x3.0 mm` stays `10.00 +/- 0.01 mm` on `60x60x6.0 mm`. Holes and slots anchor by millimeter surface arc-length relative to their flat face center (or corner bisector for corner-radius holes). On open profiles (angle iron, C-channel, and I-beam), features preserve exact leg, flange, or web membership and validate every point against the physical steel wall.

On the first swap, RotaryCAM captures a pre-substitution feature baseline alongside the original CAD dimensions. Testing multiple rack options (`A -> B -> C`) or clicking **Revert** always re-unwraps from that untouched baseline, guaranteeing zero cumulative drift.

Finally, the engine scans the cut ends along the X-axis. Swapping a 45-degree mitered `50x50 mm` tube to `60x60 mm` shifts the start tip to `x = -5.0 mm`. RotaryCAM shifts all features by `+5.0 mm` so `min_x == 0.0` and updates `length` to the true tip-to-tip span for single-part G-code, Pack Mode nesting, and remnant checks.

## Live Plasma `d/t` Physics and Cut-Chart Rematching

Changing wall thickness changes plasma arc physics inside every hole. Immediately after re-unwrapping, RotaryCAM re-runs its plasma classifier and rematches your active cut chart:

- **Hole `d/t` gating:** Every hole is checked against `d/t` thresholds (`2.5` reamed, `2.0` tapped drill-prep, `1.5` severe taper/blowout) and minimum pierce clearance (`d_pierce_min`). A `10.0 mm` hole in `3.0 mm` wall (`d/t = 3.33`) cuts cleanly, while the same `10.0 mm` hole in `6.0 mm` wall (`d/t = 1.67`) crosses below `2.0` and raises a hole `d/t` downgrade warning so you can center-spot and drill instead of burning a tapered bore.
- **Cut-chart rematching:** RotaryCAM matches `(material, new_thickness, torch_family)` and shows the exact kerf, feedrate, and amperage diff. In multi-thickness weldments, a multi-thickness cut-chart notice alerts you before the session-wide preset changes.

## Live Assembly Fit-Up Warnings and Machine Limits

Changing one tube affects every joint touching it. RotaryCAM checks every connected joint in the assembly joint graph plus machine limits before you apply:

| Check | What It Catches | Operator Action |
| :--- | :--- | :--- |
| **Miter Partner Mismatch** | Swapping one rail of a 45-degree corner creates a `> 0.25 mm` step against its mate. | One-click **"All N Matching CAD Parts"** group swap pre-selected. |
| **Saddle Branch Overhang** | New branch half-width (or radius) plus lateral offset exceeds the mating header radius by `> 0.05 mm`. | Critical warning with exact overhang in mm; requires confirmation. |
| **Through-Pass Interference** | Radial growth shrinks a sleeve or through-tube gap below `-0.05 mm`. | Flags interference before cutting scrap. |
| **Wall Datum Shift** | Swapping a frame tube shifts a gusset or end-cap datum by `> 0.25 mm`. | Alerts the welder to the exact outward offset. |
| **Remnant & Machine Envelope** | Cut length plus kerf and chuck dead zone exceeds a drop, or mass exceeds the machine's maximum stock weight limit or chuck OD bore. | Prevents short-stick waste and chuck crashes. |

## Shop-Floor Traceability: Rack Reservations, Travelers, and Undo

RotaryCAM v1.2 adds a persistent **Tube & Bar Rack** tab inside the Drop Rack modal for full mill sticks (20 ft / 24 ft / 6 m) and linear drops, tracking bay locations, quantities, and optional `$/m` costing. Applying a rack swap tracks a per-part rack reservation for each substituted solid in the active job and updates live `Avail: M/N` badges on the rack picker (raising a reservation warning if available stock is already at zero). Clicking **Revert** or deleting the job releases those rack reservations automatically.

In 3D, a translucent substituted-stock envelope ghost overlays the base CAD mesh so you can inspect the new cross-section alongside re-unwrapped cut paths. Every BOM job plan records, and every Shop Traveler PDF prints, an explicit callout (`CAD 50x50x3.0 mm -> Rack 2x2x0.120 in [Tag: STK-2X2-120 | Loc: Rack B-3]`), and the Quote Calculator pulls in your rack `$/m` cost. Parametric Timeline Undo and Rollback revert the CAM geometry, plasma physics, and cut-chart state at any time, while clicking **Revert** (or deleting the job) clears the rack reservation.

## Try RotaryCAM on Your Own Weldments

The next time a metric STEP assembly hits your inbox and your rack is full of imperial A500, skip the CAD rebuild. Test RotaryCAM offline on your own STEP and DXF files, inspect real 4-axis toolpaths and cut-chart previews, and see how it handles your toughest miters and copes.

<div class="blog-inline-cta" role="region" aria-label="Swap metric 60x40x3 mm RHS conveyor stand to imperial 2.5x1.5x1/8 in live in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Swap a 60x40x3 mm metric RHS conveyor stand to imperial 2.5x1.5x1/8 in live</strong>
    <span class="blog-inline-cta-text">Open this metric conveyor portal in your browser, change 60x40x3mm to 63.5x38.1x3.175mm, and watch every miter, lower stretcher cope, and bolt row re-unwrap in milliseconds.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=lZLbjtsgEIbveYqRerMrtS7EcZquStXLXmxv0geICJ7EdDlYQBL37Tv4oETVVupaWIJ_Pn5mBt7BD8zRaNjwYc2H2jnYff8JOvgL_g4RUla-fYJ0VT3kAJu6aoZ6W4mhrsSnhuiHFSmi_B-3xj-CNRdkZ29yAueYU7ozHiEZp71mfQwaU4LequQURTNGoyw4Y9t9yoiW6e6sX8DiMcMLYh_OWW45OfURLwavcEDlGLOY4Wra3AFI-NwUoEgdmlOXSdquisR8aBGeOTzw91DG46yIRZk2zPKO5NH0lRC_D5EPc-gOGCnR095C-Tqq69ZEHaLHuHe0WaqU3V41nMMxBlfyoU4-i8WiVARvtBDFYieeGMAhWOr1UWmUOfQwSFHaAX6QDfQm606KTRFao6QQ5U5umce3Hbvj07GLRcoR6QCa_bfF2K9vq3XJiLzGJKZlqSXZkKdSCPaZilmPj8yil_WGJlcpVuVifwVDYWfycgUV-ha-fPg6drOiVxsznFQvRVX4e3wECj3iYwLT8m9chx5vJc6e8xY70_xf9Oi40PGO_gM" class="blog-cta-primary blog-inline-cta-btn">Open 60x40 RHS Conveyor Stand in Live Editor</a>
  </div>
</div>

[Download the Free Trial](../../download/thanks.html)
