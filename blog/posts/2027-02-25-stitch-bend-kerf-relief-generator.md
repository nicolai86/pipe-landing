---
title: "Kerf-Safe Stitch-Bend and Corner Relief Generation"
date: 2027-02-25
slug: stitch-bend-kerf-relief-generator
description: "Turn any 2D DXF or 3D unfolded STEP bend line into a symmetric, kerf-safe hand-fold stitch bend with inset corner relief holes."
tags: [v1.2, sheet-metal, plasma-physics, kerf, dxf]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Fold 14ga to 3/16 in. Steel Without a Press Brake"
cta_text: "Try RotaryCAM offline on your own STEP and DXF parts. Preview kerf-safe stitch bends, corner reliefs, and G-code before you strike an arc."
image: /blog/assets/stitch-bend-kerf-relief-generator-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

If you run a CNC plasma table in a garage or small prototype shop, you know the press-brake gap. You can cut a crisp 1/8" (3.2 mm) steel mounting bracket in forty seconds, and then you stare at two 90-degree bend lines with no 60-ton press brake in sight.

Most fabricators solve this with a sharpie, a 4.5" cutoff wheel, and a bench vise. You score dashed slots along the bend line by hand, clamp the flange, and pull. Sometimes it works. Other times you cut one slot too close to a bolt hole and tear the lug, leave a tab 1 mm too narrow so the plasma kerf burns straight through it, or stop short of the outside edge and watch the corner bulge into a dog-ear that ruins fit-up.

Drawing stitch slots manually in CAD is not much better. The moment you switch from 45A fine-cut consumables (1.5 mm kerf) to 85A nozzles (2.4 mm kerf), every hand-drawn bridge tab shrinks by nearly a millimeter. If you also unfold 3D STEP parts or flip a plate for dross side, maintaining manual bend dashes becomes tedious rework.

In RotaryCAM v1.2, you can flip any detected 2D DXF bend line or 3D unfolded STEP bend from **Scribe** to **Stitch-Bend** in one click. RotaryCAM generates symmetric, single-kerf centerline through-cut slots along the bend line, guards nearby bolt holes, and places inset circular corner relief holes at the bend ends.

![Three-panel technical overview of Kerf-Safe Stitch-Bend and Corner Relief Generation](../assets/stitch-bend-kerf-relief-generator-overview.png "Kerf-Safe Stitch-Bend and Corner Relief Generation (click to zoom)")

## Why Naive Dashed Lines Fail on a Plasma Table

Turning a bend centerline into a dashed line sounds trivial until you cut it with a thermal torch. Four failure modes show up immediately on 14ga through 3/16" (1.9 mm to 4.8 mm) mild steel:

1. **Double-pass burnout:** If a CAM tool treats each stitch slot as a narrow closed rectangle and offsets the kerf inside or around it, the torch makes two parallel passes millimeters apart. The heat input doubles and melts the surviving steel bridge tabs right off the part.
2. **Asymmetric twist:** If you step slots from one end of a bend line and dump the leftover length at the far end, one side of the flange has a 15 mm steel ligament while the other has a 3 mm tab. Clamp that in a vise and the bend twists out of square.
3. **Bolt-hole blowouts:** Bend lines on real brackets pass right next to mounting holes and weight-relief cutouts. Unclipped dashes slice straight into hole perimeters or leave a razor-thin web that cracks on the first pull.
4. **Edge-pierce craters and corner tearing:** Piercing right on the outer perimeter causes slag blowback and nozzle wear. Stopping the slot short of the edge leaves solid metal at the bend root, which bulges outward or tears during hand-folding.

## The Physics and Geometry Behind Stitch-Bend Generation

Instead of offsetting naive dashes, RotaryCAM's stitch-bend generator models the actual blank geometry and thermal kerf width before emitting a single toolpath move.

```text
  Outer Perimeter (straight outer contour; relief holes pierce inside)
  +-----------------------------------------------------------------------+
  |  (o)  B_edge  [==== S_actual ====]  B  [==== S_actual ====]  B_edge (o)
  |   ^           <-- Centerline Cut -->   <-- B_net = B - k -->         ^
  |   |                                                                  |
  | Inset relief         (  O  )  <-- hole guard = max(B, 1.5 * k)  Inset relief
  | hole (0.5 * D        Bolt Hole    (slot stops short, zero tear) hole (0.5 * D
  | inside edge)                                                    inside edge)
  +-----------------------------------------------------------------------+
```

### 1. Exact Span Clipping With Hole-Guard Padding

First, RotaryCAM clips the bend centerline strictly inside the part's outer perimeter. Then it subtracts every interior hole and cutout, padded outward by a hole guard margin:

`hole guard = max(B, 1.5 * k)`

Here `B` is the active bridge tab width and `k` is the kerf width. Any stitch span that approaches a bolt hole stops cleanly outside that guard zone, so you keep full ligament strength around mounting hardware without manually trimming CAD lines.

### 2. Single-Kerf Centerline Slits and Bridge Survival Floors

Each stitch slot cuts as an open-path centerline pass (kerf centered directly on the bend line, with no left or right offset). The torch pierces at the slot start, runs straight down the centerline once, and turns off. Because there is no return pass, the slot width equals one true plasma or laser kerf with minimal heat-affected zone.

To keep the bracket from snapping in half, RotaryCAM enforces a net surviving steel floor after kerf removal:

`B_net = B - k >= max(2.0 mm, 0.6 * t)`

Here `B` is the nominal center-to-center bridge gap between slots, `k` is the active kerf width, and `t` is sheet thickness. RotaryCAM cross-checks `B_net` against its plasma bridge survival model. If you enter a tab too narrow for your consumables, RotaryCAM shows a warning and automatically clamps the active bridge width upward to the survival floor instead of letting you scrap a sheet.

Short slots are guarded the same way. Every slot must meet a minimum pierce-safe length:

`S_min = max(d_pierce_min(t, k), 4.0 mm, 2.5 * max(k, 0.5 mm))`

Here `d_pierce_min(t, k)` is the minimum pierce diameter for your thickness and kerf. If your target slot length is below `S_min`, RotaryCAM warns and clamps it upward. On multi-slot spans, it reduces the slot count so the remaining slots stay long enough to pierce cleanly, and if an entire clipped span is shorter than `S_min`, that span is skipped with a warning rather than blasting a crater.

> **Stop guessing tabs with a cutoff wheel.** RotaryCAM calculates kerf-adjusted bridge widths, guards your bolt holes, and previews every stitch slot before you cut steel. [Download the Free Trial](../../download/thanks.html) and test it on your own DXF or STEP brackets offline.

Finally, slot count and length are laid out symmetrically across each clipped span. At each end of the span that touches the outer perimeter (`c_outer`, which is 0, 1, or 2), RotaryCAM reserves the active corner relief diameter `D_relief` (or `0` when relief is off) plus the outer edge-bridge tab `B_edge` (which defaults to `B`):

`L_avail = L - c_outer * (D_relief + B_edge)`

`N = max(1, floor((L_avail + B) / (S + B)))`

`S_actual = (L_avail - (N - 1) * B) / N`

Here `L` is the clipped span length, `L_avail` is the usable span length between end allowances, `S` is your target slot length, `N` is the slot count (stepped down if needed to stay above `S_min`), and `S_actual` is the equalized slot length. Because the outer end tabs stay fixed at `B_edge` and any leftover length stretches every slot equally, long brackets fold straight in a bench vise instead of corkscrewing off one side.

### 3. Worked Shop Numbers: Why Kerf Awareness Matters

Consider a 200 mm bend line on 1/8" (3.2 mm) mild steel with a target 25 mm slot length. At `t = 3.2 mm`, `0.6 * t` is `1.92 mm`, so the `2.00 mm` constant governs the minimum surviving steel floor (`max(2.0 mm, 0.6 * t) = 2.00 mm`) across all processes:

| Setup | Kerf (`k`) | Entered Bridge (`B`) | Effective Bridge | Surviving Steel (`B_net`) | Minimum Floor | Result |
|---|---|---|---|---|---|---|
| 45A Fine-Cut Plasma | 1.5 mm | 5.0 mm | 5.00 mm | 3.50 mm | 2.00 mm | Safe, crisp hand fold |
| 65A Standard Plasma | 1.9 mm | 5.0 mm | 5.00 mm | 3.10 mm | 2.00 mm | Safe, easy vise fold |
| 85A Heavy Consumables | 2.4 mm | 3.5 mm (tight override) | 4.40 mm (auto-clamped) | 2.00 mm | 2.00 mm | Warned and clamped (raw 1.10 mm blocked) |
| 1.5 kW Fiber Laser | 0.2 mm | 3.5 mm | 3.50 mm | 3.30 mm | 2.00 mm | Safe, narrow kerf seam |

Look at row three. If you design a bracket for 45A fine-cut and later run it with 85A consumables on a busy afternoon, an un-clamped 3.5 mm gap would shrink to just 1.10 mm of surviving steel. Because RotaryCAM automatically recalculates stitch tabs whenever you switch cut charts or kerf widths, it catches the drop immediately, warns you, and clamps the active bridge up to 4.40 mm so at least 2.00 mm of solid steel survives before the torch ever fires.

### 4. Inset Circular Corner Tear-Reliefs

Where a bend centerline meets the outer perimeter within 2.0 mm, setting a **Relief** diameter of 1.5 mm or larger eliminates corner tearing without forcing an edge pierce on the outside profile. Values below 1.5 mm emit no relief.

Instead of modifying the outer contour, RotaryCAM generates a standalone interior circular cutout (cut inside the circle with its own interior pierce) centered half a relief diameter inside the outer edge along the bend line, separated from the first stitch slot by the edge-bridge tab (`B_edge`). Because the pierce stays inside the plate rather than right on the edge, you avoid edge-pierce slag blowback while relieving stress at the bend root so the flange folds flat without dog-earing.

## Built Into the Full CAM Pipeline

Stitch-Bend is not a bolt-on macro that breaks the rest of your workflow. It integrates across the entire RotaryCAM engine:

- **2D DXF and 3D STEP parity:** Both 2D flat-pattern DXFs and unfolded 3D STEP sheet-metal parts share the same inline bend table. Switch any bend between `Scribe` and `Stitch-Bend`, tune `Slot`, `Bridge`, and `Relief` under the `Hand-Fold Slots` row, click `Apply`, and read the live badge (`N slots | B_net mm net tab`, or `in net tab` in imperial units; once applied, the count includes any generated corner-relief holes along that bend).
- **No false press-brake blocks:** When a bend switches to `Stitch-Bend`, the press-brake check marks it as **Hand-Fold (Stitch Bend)** so V-die minimum-flange warnings do not block your job or clutter your setup packet.
- **Flip behavior and Undo/Redo:** On 2D DXF parts, bends carry persistent IDs with mirror tracking so flipping top-to-bottom for dross side preserves stitch-bend settings cleanly. On unfolded 3D STEP parts, bend overrides match by spatial anchor position, so symmetric bends carry over while off-center bends on asymmetric parts may need to be re-applied after a flip. Every change records to the Parametric Timeline so Undo/Redo reverts both the viewport preview (cut-path cyan dashes vs. yellow scribe lines) and compiled G-code (through-cut `M3`/`M5` plasma cycles vs. your machine's configured scribe output, such as plasma-mark `M3 S1`/`M5`, pneumatic air-scribe `M8`/`M9`, coaxial Z-plunge, or laser marking commands).
- **3-dot defaults and pre-export safety checks:** Save your shop's favorite slot, bridge, and relief sizes via the right-hand `⋮` menu on each input. Before G-code export, built-in pre-export safety checks verify that configured stitch-bend bridge tabs stay above the kerf survival floor (and that custom edge-bridge tabs are not narrower than the kerf), alongside general geometry checks that flag features detached outside the part boundary.

## Try It on Your Own Brackets

Whether you are prototyping off-road mounts, electrical enclosures, or one-off shop fixtures, you should not need a hydraulic press brake just to fold accurate 14ga to 3/16" steel brackets.

[Download the Free Trial](../../download/thanks.html) to run RotaryCAM locally and offline on your own STEP assemblies and flat-pattern DXFs, inspect the generated stitch slots and G-code, and see how it fits your table.
