---
title: "Zero-Gouge Hole Shredding for Fiber Lasers: Stopping Tip-Ups Before the Perimeter Cuts"
date: 2027-04-22
slug: laser-internal-cutout-destruction
description: "How RotaryCAM v1.4 shreds large flat-sheet laser cutouts into slat-clearing strips before the perimeter releases them, preventing head crashes without gouging finished walls."
tags: [v1.4, fiber-laser, nesting, flat-sheet, thc, post-processors]
author: "Raphael Randschau"
image: /blog/assets/laser-internal-cutout-destruction-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Stop Tip-Ups Before the Perimeter Cuts"
cta_text: "Test laser-only hole shredding, 2D slat previews, and 7 fiber laser post-processors offline on your own STEP and DXF parts."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

On a flat-sheet fiber laser, large internal cutouts are a silent head-crash trap. Picture cutting 6 mm or 8 mm mild steel mounting plates on a 6 kW table with 40 mm slat spacing. A 110 mm by 85 mm access window finishes its perimeter cut. Because the scrap slug is wider than the gap between slats, one edge catches a slat tooth while the far edge tips up like a shark fin. Two seconds later, the head rapids across at 45 m/min and drives a ceramic ring and copper nozzle straight into vertical steel, knocking the head out of alignment and scrapping a half-cut sheet.

Industrial laser CAM suites like Bystronic BySoft and Trumpf TruTops solve this by dicing internal scrap into narrow strips or grid tiles before the perimeter ever releases the slug. RotaryCAM v1.4 brings that workflow to all 7 supported fiber laser controllers, engineered around the six real failure modes that break naive grid shredding in production: plasma ground-loss hazards, concave-wall gouging, reversed bounding-box spans, skewed slat misalignment, capacitive sensor dives over prior kerfs, and accidental shredding of nested child parts.

![Three-panel engineering diagram comparing a tipped-up cutout slug crashing into a laser nozzle, inset-stop zero-gouge strip shredding with wall clearance c_wall, and boustrophedon pre-perimeter sequencing with capacitive halo locks.](../assets/laser-internal-cutout-destruction-overview.png "How pre-perimeter hole shredding turns tipped scrap slugs into slat-clearing strips (click to zoom)")

## 1. Hard Laser-Only Process Gate and Containment Protection

Hole shredding is strictly a flat-sheet laser operation. Plasma cutting relies on a continuous electrical ground return through the sheet; dicing an internal slug into narrow strips risks arc-transfer loss and electrically floating slag islands. RotaryCAM hard-locks plasma cutout destruction to off in both planning and G-code emission, restricting it to flat-sheet laser jobs (fiber and CO2) with no electrical grounding requirement.

Before generating any chop line, the containment pass enforces three boundaries:

- **Non-cutout and tabbed exclusions:** Start/end cuts, scribes, notches, center-dimpled holes, already-synthesized chops, and micro-jointed/tabbed cutouts are skipped automatically. Retaining a slug with tabs and shredding it into scrap are mutually exclusive.
- **Matryoshka child-part protection:** Host cutouts containing nested child parts are skipped in both Pack Mode and Single-Part mode, while non-part interior voids are subtracted cleanly via Boolean difference.
- **Slat-pitch sizing and skewed sheets:** RotaryCAM measures each cutout's actual span along and across the slats (even when a plate is loaded crooked with sheet-skew compensation enabled) alongside its minimum-area bounding box. When hole shredding is enabled from the Laser settings panel, the planner skips any cutout whose slat-aligned spans and longest bounding-box dimension all fall below your **Min Cutout Span** threshold (default `60.0 mm`, range `15.0` to `1000.0 mm`). In automatic tip-up-only mode (without a manual minimum span), the planner instead skips cutouts whose span across the slats and narrowest bounding-box span already sit under `0.85 * slat_pitch`. If a slug already drops cleanly between slats, there is no reason to burn extra pierces on it.

## 2. Zero-Gouge Inset-Stop Geometry (`c_wall`)

The fastest way to ruin a part with hole shredding is running chop lines too close to the finished contour, or offsetting inward with sharp miter joins that shoot spikes into acute corners.

RotaryCAM erodes each counterclockwise cutout boundary inward using rounded corner joins by a wall-protection clearance:

```text
c_wall = 0.5 * k_eff + wall_clearance
```

Here, `k_eff` is the effective laser kerf width, and the planner computes a fixed clearance of `wall_clearance = max(0.35 mm, 0.75 * k_eff)` (audited against a `0.25 mm` minimum wall-margin floor by the built-in safety check). On a typical `0.20 mm` fiber laser kerf, `c_wall` is `0.10 + 0.35 = 0.45 mm` of protected scrap margin all around the finished hole wall.

```text
+-----------------------------------+  <- Finished cutout perimeter (cuts LAST)
|  . . . . . . . . . . . . . . . .  |  <- Eroded inset boundary (c_wall margin)
|  .   |     |     |     |     | .  |
|  .   |     |     |     |     | .  |  <- Shred strokes stay strictly inside
|  .   |     |     |     |     | .  |     (strips remain tethered flat to wall)
|  . . . . . . . . . . . . . . . .  |
+-----------------------------------+
```

Stopping every shred stroke strictly inside that inset boundary creates tethered-strip drop physics. While the laser dices the interior, every strip stays bridged to the surrounding cutout wall by that thin `c_wall` web. Nothing tips up mid-shred. The moment the final hole perimeter completes, every narrow sub-slug releases at once and drops straight between the slats.

Checking only the start and end points of a chop stroke is not enough on concave geometry. On an L-shaped window, keyhole slot, or notched cutout, both endpoints can sit safely inside the polygon while the middle of the stroke clips an inward reflex corner. RotaryCAM verifies full segment-to-polygon clearance (`>= c_wall`) along the entire chord, plus interior containment checks on both endpoints and the midpoint, before accepting any destruction stroke.

> **Stop losing nozzles to tipped scrap slugs.** RotaryCAM v1.4 builds zero-gouge hole shredding, slat-pitch drop checks, and 2D sheet previews directly into one offline CAM workspace so your fiber laser can run unattended without babysitting internal cutouts. [Download the Free Trial](../../download/thanks.html)

## 3. Boustrophedon Ordering, Capacitive Halo Locks, and Frog-Leap Speed

All internal destruction strokes for a hole run strictly before that hole's perimeter contour, emitted as centerline slits with zero lead-in and zero lead-out.

To keep rapids short, Pass 1 cuts strokes parallel to the slats, stepping monotonically across the perpendicular slat axis in a boustrophedon zig-zag so each strip's narrow width clears the gap between adjacent slats. In **Grid** mode, Pass 2 cross-cuts run monotonically along the orthogonal axis, orienting each cross-cut to pierce at whichever endpoint maximizes distance from Pass 1 kerfs.

Crossing a Pass 1 kerf creates a classic fiber laser trap: when the capacitive nozzle ring sweeps over an open cut gap, the height controller sees a capacitance drop and dives into the plate. Across every Pass 2 kerf crossing, RotaryCAM emits a capacitive height-control lock window spanning `±max(Void-Lock Halo, exit-lock distance)`, defaulting to a `12.0 mm` **Void-Lock Halo** radius (replacing legacy `4.5 mm` hardcodes narrower than real sensor rings). Any shred stroke that runs within that halo radius of an interior void locks height control for the entire stroke from start to finish. On controller-integrated height-control dialects, those windows post as inline follower-lock codes, while standalone height controllers such as CypCut/FSCUT (BCS100) and grblHAL handle height tracking outside inline G-code M-codes.

When every shredded sub-slug measures under `0.85 * slat_pitch` both along and across the slats, the hole is marked drop-safe. That suppresses its tip-up hazard zone so dynamic frog-leap rapids can fly low at base hover height instead of burning cycle time on full Z-retracts.

## 4. Seven Laser Controllers, 2D Slat Preview, and Built-In Safety Checks

Every destruction stroke carries `INTERNAL HOLE DESTRUCTION` provenance in the posted G-code automatically across all 7 supported fiber laser controllers: `simcnc_laser`, `cypcut_fscut`, `beckhoff_twincat`, `fanuc_31i_lb`, `sinumerik_840d_one`, `grblhal_laser`, and `linuxcnc_laser`. Those strokes stay wired into void-index tracking and consumable-inspection pause counters so nozzle and cover-glass wear tracking stays accurate.

Before you ever post code to the controller, the 2D flat-sheet SVG nest preview renders the planned shred strokes as dashed amber lines directly over the sheet. Operators can verify in seconds that shred strokes and strips run parallel to the slats (stepped across the perpendicular slat axis so each strip clears the gap between slats) and that nested Matryoshka child parts remain untouched.

Before G-code leaves your desk, three built-in automatic safety checks verify every compiled program:

1. **Perimeter gouge guard:** Verifies zero encroachment into any finished hole wall (enforcing the `0.25 mm` minimum wall-margin floor).
2. **Pre-perimeter and halo lock guard:** Verifies every destruction stroke executes before its parent perimeter and wraps kerf crossings in capacitive height-control locks.
3. **Plasma prohibition guard:** Hard-fails if any plasma program ever emits internal cutout destruction cuts.

## 5. Shop-Floor Controls and Practical Starting Settings

Hole shredding lives in the Laser settings panel as four compact controls. You can save your shop's default values via the `⋮` menu, enter decimals with either dots or commas, step back and forth instantly with undo/redo, or drive the exact same settings through scriptable headless automation:

| Panel Control | Default | Allowed Range / Options | What It Controls | Automation Key |
|---|---|---|---|---|
| **Internal hole slug destruction** | Off | On / Off | Turns laser-only pre-perimeter hole shredding on or off | `laser_hole_destruction_enabled` |
| **Min Cutout Span** | `60.0 mm` | `15.0` to `1000.0 mm` | Minimum cutout span before shredding activates | `laser_hole_destruction_min_span_mm` |
| **Strip Width** | `25.0 mm` | `5.0` to `200.0 mm` | Target width of shredded scrap strips or grid tiles | `laser_hole_destruction_strip_width_mm` |
| **Shred Pattern** | **Strips** | **Strips** or **Grid** | Single-pass strips vs. two-pass cross-cut grid | `laser_hole_destruction_grid_mode` |

Three practical shop-floor rules of thumb will cover most flat-sheet jobs:

1. **Size strips to your slat pitch:** Keep **Strip Width** below `0.85 * slat_pitch` (for example, `25 mm` strips on a `40 mm` slat bed) so every sub-slug drops straight into the scrap tray and unlocks low frog-leap rapids.
2. **Use Strips first, Grid for oversized openings:** Single-pass **Strips** are faster and avoid Pass 2 kerf crossings on standard rectangular windows. Switch to **Grid** on large openings where long, narrow strips could still bridge parallel slat bars.
3. **Keep tabs where you want retained slugs:** On cosmetic or delicate cutouts where you prefer to keep the slug intact in the skeleton, leave micro-joints enabled. Tabbed holes are excluded from shredding automatically.

## Test RotaryCAM Offline on Your Own Parts

Load your own flat-sheet STEP or DXF assemblies into RotaryCAM, inspect the dashed amber shred lines against your table's slat spacing, and check the compiled G-code for your exact laser controller before cutting a single sheet. [Download the Free Trial](../../download/thanks.html)
