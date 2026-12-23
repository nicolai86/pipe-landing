---
title: "The 1,000 kg/m³ Water Trap & Zero-Cleanup STEP Assembly Imports"
date: 2027-01-22
slug: zero-cleanup-step-assemblies-hardware-triage-xcaf-materials
description: "A Road to v1.1 sneak peek at multi-material STEP routing and evidence-based hardware quarantine: avoiding SolidWorks' 1.0 g/cm³ water-density trap, scribing weld-bung alignment marks without tattooing bolt holes, and separating left/right-hand hinges safely."
tags: [v1.1, step, cad, welding, fabrication, bom]
author: "Raphael Randschau"
image: /blog/assets/zero-cleanup-step-assemblies-hardware-triage-xcaf-materials-og.png
cta_kicker: "HARDWARE QUARANTINE: COMING IN v1.1"
cta_title: "Load your own STEP assembly and see today's auto-detection"
cta_text: "Hardware and material sorting is planned for v1.1. Today it sorts tube, plate, and channel and skips threaded rods."
---

*This post is part of our **Road to v1.1** series, a behind-the-scenes sneak peek at the engineering work heading into RotaryCAM v1.1 ahead of the `v1.1rc1` release.*

Every fabrication shop knows the 7:00 a.m. pre-CAM ritual. A customer emails a 40-part 3D STEP weldment exported from SolidWorks: `A36` mild steel frame rails, `304` stainless chutes, `6061-T6` aluminum inspection covers, UHMW wear pads, 60 hex bolts, 4 swivel casters, and 2 weld-on threaded bungs.

Before anyone can nest a sheet or spin a tube, someone opens the assembly in CAD, suppresses 60 bolts and 4 casters one by one, splits the mild steel, stainless, and aluminum plates into three separate STEP exports, and crosses their fingers they did not accidentally suppress a real `3/8 in` gusset tucked behind a caster mount. Then, out on the shop floor, the welder still ends up pulling a tape measure because deleting the weld-on bungs erased the only record of where they sit on the frame.

For RotaryCAM v1.1, we built **Zero-Cleanup Assembly Hardware Triage** and **XCAF Multi-Material STEP Routing** so you can drop the customer's raw, unedited STEP assembly straight in. Making that work reliably on messy real-world customer files meant solving three surprisingly sneaky traps inside STEP files, plasma witness scribing, and 3D shape clustering.

![Architecture diagram showing RotaryCAM v1.1's zero-cleanup STEP assembly pipeline: XCAF material resolution avoiding the 1,000 kg/m3 water trap, two-tier hardware quarantine with perimeter alignment scribes, and deterministic B-Rep chirality clustering.](../assets/zero-cleanup-step-assemblies-hardware-triage-xcaf-materials-overview.png "Zero-cleanup STEP ingestion routes alloys, quarantines fasteners as ghosted 3D context, and clusters mirrored hardware safely (click to zoom)")

## 1. The `1,000 kg/m³` Water Trap (Why STEP Material Densities Lie)

Reading material names and densities out of a [STEP AP214/AP242](https://en.wikipedia.org/wiki/ISO_10303) assembly sounds like twenty lines of parser glue. On real customer exports, naive density parsing will happily exile half a structural steel weldment into the plastic bin.

### Geometric Properties Are Not Material Properties

When CAD/CAM engineers wire up [OpenCASCADE](https://en.wikipedia.org/wiki/Open_Cascade_Technology) for STEP import, the first surprise is that enabling geometric validation properties only reads mass-check sanity values (expected volume, surface area, and centroid to confirm the solid healed cleanly). It reads zero material metadata.

Actual alloy names and densities live in Extended Data Exchange (**XCAF**) material attributes. Even with XCAF material parsing turned on, designers rarely assign a material to every leaf solid one by one. In a typical weldment, the engineer tags `A36 Mild Steel` on a sub-assembly folder, overrides a chute body to `304 Stainless`, and assigns `6061-T6` on a reusable prototype cover referenced by four instances.

A reliable STEP material resolver has to walk the full XCAF assembly label hierarchy in nearest-wins specificity:

```text
sub-shape override -> instance -> prototype -> parent assembly
```

Stopping at the leaf solid misses sub-assembly and prototype assignments across half the parts in an average weldment.

### The SolidWorks `1.0 g/cm³` Placeholder Trap

Once your XCAF tree walker is pulling densities cleanly, you hit the real comedy: turn on automatic density classification on a customer weldment, and half the mild steel brackets vanish from the steel cut list and show up quarantined under **Plastic Hardware** right next to the UHMW wear pads.

Crack open the raw STEP text to see why, and a very familiar number stares back: **`1.0 g/cm³` (`1,000 kg/m³`)**.

Whenever a designer forgets to assign a material to a part in SolidWorks before exporting a STEP file, SolidWorks does not omit density. It writes the default placeholder density of **`1,000 kg/m³`**, which is the density of **liquid water**.

On a materials chart, water sits dead center in engineering plastics:

| Material or CAD Export Artifact | Reported Value | Naive Density Guess | Actual Shop-Floor Meaning |
| :--- | :--- | :--- | :--- |
| Polypropylene wear strip | `900 kg/m³` | Plastic | Non-metallic wear hardware |
| UHMW polyethylene pad | `940 kg/m³` | Plastic | Non-metallic wear hardware |
| **Unassigned SolidWorks part** | **`1,000 kg/m³` (`1.0 g/cm³`)** | **Water / Plastic** | **Unassigned metal or cuttable stock** |
| Nylon (PA6) bushing | `1,150 kg/m³` | Plastic | Non-metallic hardware |
| Imperial steel (`0.284 lb/in³`) | `0.284` (unitless) | Lighter than cork | Carbon steel (`7,850 kg/m³`) |
| FEA steel (`kg/mm³`) | `7.85e-6` (unitless) | Near-vacuum | Carbon steel (`7,850 kg/m³`) |
| `5052-H32` vs. `6061-T6` aluminum | `2,680` vs. `2,700 kg/m³` | Identical (`< 0.75%` gap) | Bendable vs. cracks on tight brake radius |

To any simple density classifier, `1,000 kg/m³` looks like a textbook plastic sandwiched between UHMW (`940 kg/m³`) and Nylon (`1,150 kg/m³`). Suddenly your `1/2 in` lifting lug gets treated like a slippery conveyor slide.

RotaryCAM v1.1 refuses to fall for it: any solid whose density lands in the `995 to 1,005 kg/m³` water band with an empty or generic material label (like `Default`, `Material`, or `None`) is flagged as **Unassigned**, never quarantined as plastic.

### Imperial Exports, FEA Units, and the Aluminum Press-Brake Trap

Two unit-scale gremlins show up almost as often as the water trap:

- **Imperial density exports:** `0.284 lb/in³` for mild steel exported without explicit density units looks like `0.284 g/cm³`, less dense than cork.
- **FEA `mm-tonne` / `kg/mm³` exports:** `7.85e-6 kg/mm³` for steel looks like empty space.

A safe XCAF resolver must parse recognized STEP unit contexts explicitly when present, and when density arrives unitless, restrict the `g/cm³` heuristic strictly to `0.5 <= d <= 25.0` (passing values between `25.0` and `30,000` through as `kg/m³` while rejecting sub-`0.5` or non-positive artifacts like unitless `lb/in³` steel or `kg/mm³` FEA exports) before guessing a material family.

Even with spotless units, physics itself sets one last trap: density alone can *never* separate bendable **`5052-H32` aluminum (`2,680 kg/m³`)** from crack-prone **`6061-T6` aluminum (`2,700 kg/m³`)**, a `< 0.75%` gap buried inside normal rounding noise. RotaryCAM tracks whether a material came from an **explicit alloy string** or a **density-only family match**. When a bent cover plate was routed by density alone without an explicit alloy name, v1.1 flags it with a yellow **grade-confirmation warning** in the press-brake guard so nobody cracks a stack of `6061-T6` covers over a tight bend radius.

> **Test your own STEP weldments offline today:** Automatic hardware quarantine and XCAF multi-material routing arrive in v1.1, and you can already drop multi-solid STEP assemblies into RotaryCAM today to auto-detect tube, plate, and channel stock and skip threaded rods without cloud uploads. [Download the Free Trial](../../download/thanks.html) to run it on your shop floor.

## 2. Keep Hardware in the Assembly Graph (Don't Delete It at Import)

Once your STEP importer spots 60 hex bolts, 4 casters, and 2 weld-on bungs, the obvious instinct is to delete them during import so the nesting engine never sees them. That throws away half the value of importing a 3D assembly in the first place.

As we covered when building our [STEP topology engine and multi-solid contact graph](../building-a-step-topology-engine-in-rust/), keeping quarantined hardware inside the assembly graph (rendered as **ghosted 3D reference context** rather than cuttable stock) gives the shop three immediate wins:

- **Automatic weld-bung alignment scribes:** Because the weld-on bung still touches its mating steel tube in the assembly contact graph, RotaryCAM automatically scribes the geometric contact footprint contour onto the tube exactly where the welder needs to tack it, while tagging the feature in the UI as `Hardware: HW1: WELD_BUNG_1IN` alongside persistent `HW1` traveler and BOM references.
- **Clean joinery & origami filtering:** Any contact touching quarantined hardware is excluded automatically from Tab-and-Slot joinery and Tube Origami folding, so the software never tries to slice a weld-tab slot into a Grade 8 hex bolt or fold a flap around a swivel caster.
- **Instant visual sanity check:** Seeing ghosted bolts seated inside their bolt circles in 3D confirms immediately that plate holes and mating hardware line up before you ever burn steel.

### Two Plasma Scribing Traps We Caught in Testing

Keeping hardware in the contact graph sounded clean until we ran real assemblies through the plasma witness-scribing pipeline and hit two shop-floor surprises:

1. **Bolt heads and flat washers make wall-to-wall planar contacts:** At first, we filtered out "shank passing through a hole" contacts and expected bolts to stay quiet. Wrong. The flat underside of a hex head, socket cap, or hardened washer sits flush against the top skin of the steel plate, forming a textbook planar face-to-face contact indistinguishable from a weld-on gusset pad. Without explicitly suppressing standard fasteners from witness scribing, the plasma plate marker would happily trace hex-head and washer witness outlines around all 60 bolt holes on the plate!
2. **Never center-peck a concentric weld-on bung over a hole:** When a round weld-on threaded bung sits concentrically over a `1.25 in` plasma-cut clearance hole, its outer lip touches the plate rim while its geometric center hovers over **empty air**. If a witness scriber dropped a center-peck mark at the contact centroid, the torch would fire straight through the cutout onto your water-table slats (or trigger an ohmic probe fault). Rather than risking center pecks over cutouts, RotaryCAM's hardware witness pipeline never emits center-peck marks at all: every hardware contact footprint emits a **perimeter contour alignment scribe** directly along the mating solid steel.

### Protecting Short Pipe Collars and Custom Gussets

No automatic classifier should ever lock a fabricator out of cutting a real part. Suppose a customer modeled a `1.5 in`-long DOM spacer collar, a thick machined hinge block, or a heavy leveling pad that trips hardware heuristics.

RotaryCAM v1.1 separates quarantine into two transparent tiers:

- **Definite hardware:** Solids backed by unambiguous non-cuttable proof, such as modeled helical threads, standard fastener profiles, or non-metallic plastics like UHMW and nylon.
- **Suspected out-of-distribution solids:** Small, chunky, or unusual parts that do not look like standard sheet or long structural tube, held for quick confirmation instead of silently dropped.

On top of that, when a recognized flat plate or structural tube carries an explicit fabrication noun alongside a hardware word in its name (such as `HINGE_GUSSET`, `CASTER_MOUNT_PLATE`, or `NUT_PLATE`), the collision guard keeps it on the cuttable side of the fence. If an irregular solid fails stock classification (`Unknown`) despite having a fabrication noun, it lands in the **Suspected OOD** review bucket rather than definite hardware so it is never silently buried. And if a short pipe collar, irregular gusset, or thick custom bushing ever lands in quarantine anyway, you never have to touch SolidWorks or re-import the STEP file. A **1-click Promote** (or bulk **`Promote All in HW1 (12×)`**) runs a two-step geometric recovery (testing a hollow-cylinder rotary fit first, then planar flat-plate projection) and puts those parts straight back into your cuttable BOM and nest.

## 3. Why Pure Geometry Confuses Left-Hand and Right-Hand Hinges

Even after bolts and hinges are cleanly quarantined, estimators do not want 60 separate BOM lines. They want a clean purchasing summary: `"12x M12x1.75 Hex Bolt"`, `"4x M12x1.25 Fine Hex Bolt"`, `"1x LH Weld Hinge"`, and `"1x RH Weld Hinge"`.

Clustering identical hardware looks like a straightforward job for deterministic [boundary representation (B-Rep)](https://en.wikipedia.org/wiki/Boundary_representation) matching: compare XCAF prototype IDs, face-type counts, quantized cylinder radii, total surface area (within `1.5%`), and oriented bounding-box dimensions (within `1.5%`).

Turn pure geometric matching loose on real industrial assemblies, and two classic shop-floor traps immediately ruin your purchase order:

1. **Cosmetic vs. unmodeled thread pitch:** In CAD fastener libraries, almost nobody models distinct helical threads for coarse and fine pitch. Twelve `M12x1.75` coarse bolts and four `M12x1.25` fine-thread bolts often reuse the exact same smooth shank cylinder. Their B-Rep face counts, cylinder radii, surface area, and bounding boxes are a `100%` identical match. Merge by geometry alone, and your buyer orders 16 coarse bolts while 4 fine-thread tapped holes sit unbolted on assembly day.
2. **Mirrored left-hand and right-hand hinges (`SO(3)` vs. `O(3)` chirality):** Reflection-invariant shape descriptors in the [orthogonal group `O(3)`](https://en.wikipedia.org/wiki/Orthogonal_group), oriented bounding-box dimensions, face-type counts, and surface area are completely blind to handedness, whereas real fabrication distinguishes proper 3D rotations ([`SO(3)`](https://en.wikipedia.org/wiki/3D_rotation_group)) from mirror reflections. Mirror a left-hand weld-on gate hinge to create its right-hand twin, and every edge length, cylinder radius, and surface area stays identical. Merge them into `"2x Weld Hinge"` on the BOM, and half your hinges weld on backward.

In RotaryCAM v1.1, two hard deterministic split keys run **before** XCAF prototype matching or B-Rep geometric invariants are allowed to merge two solids:

- **Normalized STEP product names:** Strips CAD instance clutter (like `:1`, `-2`, `_03`, `<2>`, or `(4)`) while keeping real engineering spec tokens intact (`M12x1.75` vs. `M12x1.25`, `LH` vs. `RH`, `UNC` vs. `UNF`). Different normalized names never merge, even at `1.000` shape similarity.
- **Dual-path signed 3D chirality:** Catches mirror twins both ways CAD exports create them. First, it checks the [determinant](https://en.wikipedia.org/wiki/Determinant) of each STEP assembly placement matrix (`det < 0` catches instanced mirror placements immediately). Second, it computes the solid's **signed third [central moment](https://en.wikipedia.org/wiki/Central_moment)** in its principal frame, catching standalone "Mirror Part" solids where the mirror reflection was baked straight into the B-Rep faces with an identity (`det = +1`) transform.

<details>
<summary>Technical Deep-Dive: Keeping 80 modeled-thread bolts at 60 FPS & non-clobbering quoting BOMs</summary>

Two practical engineering details keep large assemblies fast in the browser and safe for estimators:

- **Complexity-gated tessellation + GPU instancing:** A single fastener with modeled helical threads can pack hundreds of [NURBS](https://en.wikipedia.org/wiki/Non-uniform_rational_B-spline) faces into a half-inch bolt. Whenever a STEP prototype exceeds `250` faces with `20` or more toroidal or freeform B-spline thread faces, RotaryCAM tessellates its display preview coarsely and renders translated hardware clusters in the 3D assembly workspace through GPU instancing while preserving exact per-instance picking back to the underlying solid ID. Even 80 modeled-thread bolts stay smooth at 60 FPS in the 3D viewport, and clicking **Promote** immediately returns a solid to cuttable shading and triggers two-step stock recovery directly from its exact B-Rep faces and analytical features.
- **Persistent cluster signatures for quoting:** Every hardware group receives a deterministic signature key built from its normalized identity and chirality. User-edited estimator fields (unit price, vendor SKU, shop notes, and dismissed status) bind to that stable cluster key so quoting work survives promote/demote edits and STEP reloads without getting wiped out.

</details>

## What This Means at the Shop Floor

With RotaryCAM v1.1, you drop the full 40-part customer STEP assembly straight in without touching SolidWorks first. Bolts, washers, and casters turn into ghosted 3D assembly context and clean, deduplicated BOM hardware rows with persistent `HW#` traveler tags. Mild steel, stainless steel, and aluminum route cleanly to separate cut charts and nests with press-brake grade warnings where density alone cannot tell `5052` from `6061`, and weld-on bungs still get crisp perimeter alignment contours scribed right onto the mating steel.

Next in the Road to v1.1 series, we look under the hood at the 3D AI engine itself: why most CAD neural networks fall apart the moment a weldment tilts by `37°`, and how we built an exact `SO(3)`-equivariant B-Rep neural network in dependency-free, WebAssembly-portable pure Rust that recognizes tilted tubes at any angle without throwing away left/right-hand chirality.

Ready to import STEP weldments locally with zero cloud lock-in while v1.1 finishes baking? [Download the Free Trial](../../download/thanks.html) to test RotaryCAM's current STEP auto-detection, rotary tube CAM, and flat-sheet nesting on your own shop PC.

## References

1. **ISO 10303-214 / ISO 10303-242.** *Industrial automation systems and integration - Product data representation and exchange (Core data for automotive mechanical design / Managed model-based 3D engineering).*
2. **Open CASCADE Technology (OCCT).** *Extended Data Exchange (XCAF) Material and Assembly Document Architecture.*
