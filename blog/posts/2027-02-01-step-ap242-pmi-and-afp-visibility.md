---
title: "Reading STEP AP242 Tolerances, Recovering Tab Patterns, and Ray-Casting Weldment Interlocks"
date: 2027-02-01
slug: step-ap242-pmi-and-afp-visibility
description: "How RotaryCAM v1.2 stops burning out H7 bearing bores by reading STEP AP242 PMI, recovers borderline weldment tab patterns without hallucinating steel, and catches 0.9 mm baffle collisions with exact B-Rep ray-casting."
tags: [v1.2, step-ap242, smart-cam, plasma-physics, weldments]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Test RotaryCAM Offline Before v1.2 Lands"
cta_text: "Try RotaryCAM offline today on your STEP assemblies and 2D DXF parts, and see how v1.2 adds PMI gating and weldment checks."
image: /blog/assets/step-ap242-pmi-and-afp-visibility-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every plasma shop has scrapped a part the same way. The engineer drops a `.step` file for a 12 mm (1/2") mild steel bearing plate with a 30 mm H7 press-fit bore and four M10 tapped holes. Standard CAM sees five circles and burns all five full-size at standard speed. By the time the plate reaches the drill press or mill, the bearing bore has plasma taper and a glass-hardened heat-affected zone (HAZ) that ruins a carbide reamer on the first pass.

The same blindness hurts multi-body weldments. On a 5-tab frame rail, four tabs sit at a 0.15 mm gap while a fifth sits at 2.35 mm from a minor CAD offset. Naive pairwise joint detection drops that fifth tab and labels it a plain butt joint. Worse, an internal gusset or cross-tube can be trapped behind an end-cap 50 mm away, and nobody catches the deadlock until the steel is cut and sitting on the welding table.

In RotaryCAM v1.2, we closed all three of these CAD-to-CAM blindness gaps inside the core engine. Here is how the geometry, plasma physics, and ray-casting work under the hood.

![Three-panel technical overview of Reading STEP AP242 Tolerances, Recovering Tab Patterns, and Ray-Casting Weldment Interlocks](../assets/step-ap242-pmi-and-afp-visibility-overview.png "Reading STEP AP242 Tolerances, Recovering Tab Patterns, and Ray-Casting Weldment Interlocks (click to zoom)")

## 1. Reading STEP AP242 PMI (So Your Table Stops Burning Out H7 Bores)

Modern CAD packages (SolidWorks, Inventor, Fusion 360, Creo) can embed Product and Manufacturing Information (PMI) directly into STEP AP242 files. That metadata carries bilateral tolerances (`+-0.018 mm`), ISO fit classes (`H7`, `g6`), thread callouts (`M10x1.5`, `UNC`, `FORM TAP`), geometric tolerances (position, cylindricity, perpendicularity), and datum labels (`A`, `B`, `C`).

Most CAM importers throw all of that away and only read raw 3D faces. In v1.2, our STEP importer enables its AP242 dimension-and-tolerance reader and harvests semantic PMI before closing the CAD document. When a curved bore is split into multiple faces during ingestion, RotaryCAM propagates the PMI callout across every split face from its parent, and resolves placed assembly instances back to their base parts so mirrored or repeated brackets never lose their tolerances.

Once PMI reaches SmartCAM, we run two critical safety checks before changing a single toolpath:

1. **The 25.4x Imperial/Metric Unit Sanity Guard:** Real-world CAD exports sometimes mismatch PMI units against model geometry. Before trusting any dimensional tolerance, we compare the normalized PMI nominal span (`2 * R_nom` for radius callouts, `D_nom` for diameters) against the actual measured cylinder diameter. If the ratio falls outside `[0.5, 2.0]` (catching 25.4x inch/mm or 1000x meter/mm errors immediately), RotaryCAM marks the annotation unvalidated, suppresses automated gating, and logs a clear diagnostic warning.
2. **Plasma Physics Gating Over Press-Fit Bores:** Raw plasma cannot hold a `0.018 mm` H7 tolerance even at favorable `d/t >= 2.5` ratios under Oxygen. The combination of kerf taper and HAZ edge hardening ruins reamer life. SmartCAM evaluates the effective tolerance band `T_eff` across circular bores, applying automated recipe gating on bores up to `d <= 52 mm` while keeping large `d > 52 mm` bearing housings cut as programmed with a non-blocking PMI capability advisory for rough-cutting and post-boring:

| Validated CAD PMI Band (`T_eff`) | Shop Intent | Default SmartCAM Action |
|---|---|---|
| `< 0.25 mm` on `d <= 52 mm` (e.g., `H7`, `REAM`, `DOWEL`) | Press-fit / reamed bore | Downgrade to center-spot dimple; or, when undersized drill-prep is enabled on `16 mm <= d <= 52 mm` with Oxygen plasma, `d/t >= 2.5`, and cut diameter at least `max(consumable min, 1.0 * t)`, route to undersized drill-prep (Air/N2 always center-spot) |
| `0.25 mm` to `0.80 mm` on `d <= 52 mm` (e.g., `+-0.015 in`) | Tight plasma-capable bolt hole | Promote from standard arc to the True-Hole slow recipe when `d/t` is within the process minimum up to `5.0` |
| `< 0.80 mm` on `d > 52 mm` | Large bearing housing | Keep the cut recipe unchanged and emit a non-blocking PMI capability advisory for rough-cutting and post-boring |
| `M<d>`, `UNC`/`UNF`, `TAP`, `FORM TAP` | Tapped thread | Route to center-spot or tapped drill-prep based on process physics |
| Slot width tolerance `T_eff < max(0.25 mm, 0.5 * (k_nom - k_bot))` | Tight receiver or clearance slot | Emit non-blocking plasma taper capability warning (half the top-to-bottom kerf delta, or `0.25 mm` minimum) |

Operator control stays at the top of the 5-tier precedence stack. If you explicitly override a hole recipe or toggle off PMI tolerance gating, your shop-floor decision always wins.

> **Stop scrapping precision plates on the first pierce.** While v1.2 brings automated STEP AP242 tolerance gating for H7 bores, tap callouts, and tight bolt holes, you can test RotaryCAM's offline SmartCAM workflow on your own STEP assemblies and 2D DXF parts right now. [Download the Free Trial](../../download/thanks.html) and inspect your toolpaths before burning steel.

## 2. Assembly Feature Patterns (AFP) Without Hallucinating Steel

Multi-tab weldments and flange bolt circles expose a tricky geometry problem. Suppose a 5-tab gusset has four tabs cleanly detected at `0.15 mm` gap and one borderline tab sitting at `2.35 mm` due to CAD tolerance drift. If you leave it alone, the fifth tab gets misclassified as a butt joint. If you blindly extrapolate a pattern, you risk hallucinating a slot where solid steel exists or destroying an intentional Poka-Yoke anti-reversal key.

In v1.2, pattern recognition runs in two deterministic layers:

- **Layer 1 (Circular Bolt-Hole Rings):** During initial per-solid contour extraction (and on standalone 2D DXF/SVG parts), equal-diameter holes in the solid's 2D flat/unfolded stock plane or rotary X-band are tested with exact 2D circumcircles (`N >= 3`, 3 to 24 evenly spaced angular stations, `2.0 deg` tolerance) so unmodeled flange bolt rings group cleanly for balanced thermal sequencing. If flat-plate orientation or mirror reconciliation later flips or re-unfolds a solid, Layer 1 re-runs on that solid.
- **Layer 2 (Post-Reconcile AFP):** Strictly **after** flat-plate orientation and mirror reconciliation have stabilized every solid, RotaryCAM matches solid shapes across flat plates, tubes, open profiles, and cylindrical pins so mirrored left/right brackets stay paired and detects linear periodic, mirrored, and circular periodic joint patterns.

Our non-hallucination contract is strict:

- **Zero extrapolation on `N = 2` pairs:** Two tabs only emit pair metadata. Periodicity requires at least `N >= 3` confirmed stations so the spacing is verified rather than guessed.
- **Poka-Yoke protection:** We run male-part asymmetry detection (`1.5 mm` symmetry tolerance) first. If a tab is intentionally offset to prevent upside-down fit-up on the welding table, AFP marks the part with a keyed anti-reversal flag and never tries to "fix" the keying station.
- **Verified cutout re-probing:** For an interior skip or bounded end station, we run a tight single-cutout 3D geometry re-probe (capped at 4 re-probes per pattern). A recovered tab-in-slot joint is emitted **only** if exact solid penetration confirms a real physical cutout in the steel, and it preserves the true measured gap verbatim. If no cutout exists in the steel, RotaryCAM emits an unrecovered outlier diagnostic instead of faking a joint.

## 3. Exact All-Face B-Rep Ray-Casting vs. Sphere-Tracing

Catching trapped weldment mates before cutting requires checking physical line-of-sight across the entire assembly, not just within a 6 mm contact shell.

Many geometry tools try to solve reachability with fixed-step Signed Distance Field (SDF) sphere-tracing. On sheet-metal weldments, that fails in two expensive ways:

1. **Thin-sheet tunneling:** A `0.9 mm` internal baffle plate sitting `50 mm` away from a joint can vanish completely between sphere-tracing steps.
2. **Phantom wall hits on slotted tubes:** If you ray-cast against raw infinite cylinder surfaces, a ray passing cleanly through a plasma-cut slot in a round tube triggers a false collision with the tube wall.

```
  5-Point Contact-Plane Ray Stencil (offset = 0.35 * r_contact, start = exit + 0.25 mm)

  [Tab / Mate] ===+====>   [ 0.9 mm Baffle at 50 mm ]   -> EXACT PLANE HIT (Blocked!)
                  |
                  +====>   [===   Slotted Tube   ===]   -> TRIMMED WALL CHECK (Pass-through!)
                                   (open slot)
```

In v1.2, we built a deterministic all-face analytic ray index backed by a static bounding-box hierarchy across every solid (pruning nearest-first so a 50-part weldment checks in milliseconds on a shop PC):

- **Planar faces** (plates, tube end-caps, and cutout walls) use an exact 2D face-boundary check with interior cutouts. A `0.9 mm` baffle at `50 mm` or `500 mm` registers an exact ray-plane hit with zero tunneling.
- **Cylindrical and conical faces** solve exact quadratic intersections, then check each hit against the tube's trimmed wall boundary so rays passing through plasma-cut slots never trigger phantom walls.
- **Toroidal and curved spline faces** fall back to exact ray-triangle intersection.

From every joint, we cast a 5-point contact-plane stencil (centroid plus 4 radial offsets at `0.35 * r_contact`, starting `0.25 mm` past the exit plane) along extraction and crane/torch axes. The same bounding-box hierarchy also speeds up disassembly planning, cutting each part's extraction check from `O(N)` linear obstacle scans per sweep down to `O(log N)` nearest-first swept-AABB queries with exact separation clearance.

Finally, a 5-station 3D stroke clearance check accounts for plasma kerf flare along tab-in-slot walls (respecting zero rolled-sheet thickness taper) and raises a taper pinch warning before steel hits the table. Obscured mates, trapped cross-tubes, and assembly deadlocks surface as advisory overlays in the 3D Assembly Workspace and inside your Fit-Up Packet without ever hard-blocking G-code export.

## Try RotaryCAM Offline on Your Own Parts

Whether you are cutting 12 mm bearing plates with H7 tolerances or multi-body tube weldments with tight internal baffles, you should find fit-up and tolerance problems in CAM rather than on the welding table.

**[Download the Free Trial](../../download/thanks.html)** to run RotaryCAM offline today on your own STEP assemblies (and 2D DXF parts), and review the interactive 3D Fit-Up Packet in the workspace before burning steel. When v1.2 ships, enable Smart CAM Auto and toggle "Respect CAD PMI tolerances" to inspect the live G-code preview directly in the workspace.
