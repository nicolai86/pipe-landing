---
title: "Physics-Validated Suction Unloading and Tube Bin Sorting"
date: 2027-07-06
slug: automated-part-unloading-and-sorting
description: "How RotaryCAM v1.7 models suction lip sealing, Kirchhoff thin-gauge sag, valve-bank isolation, and 6-step tube chute I/O so automated unloaders stop dropping parts."
tags: [v1.7, nesting, rotary, fiber-laser, post-processors]
author: "Raphael Randschau"
image: /blog/assets/automated-part-unloading-and-sorting-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Test Physics-Checked Unloading on Your Parts"
cta_text: "Download RotaryCAM free and configure unloading policy limits, tube bin cutoffs, and G-code simulation offline on your own STEP or DXF files."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Automated laser and plasma unloaders rarely fail from mystery controller bugs. They fail for plain, repeatable physical reasons on the shop floor.

A suction cup straddles a 0.2 mm stitch-bend slit on 1.5 mm stainless and dumps vacuum two seconds into the lift. A 1.2 mm mild steel panel overhangs its outer cups by 400 mm, sags 8.9 mm at the corner, hooks the scrap skeleton, and peels off the bellows. A shared-bank manifold energizes an idle cup over the web and drags half the skeleton onto the finished stack. On the rotary tube table, a tabbed or over-length pipe drops into the wrong chute when sorting ignores part length or breakoff tabs.

In RotaryCAM v1.7, flat-sheet suction pick-zones, breakaway tab mechanics, and rotary tube bin sorting are backed by deterministic physics checks and five automatic pre-post safety checks before code reaches the controller. This applies strictly to plasma and fiber laser workflows across 2D flat sheet and 4/5-axis rotary tube.

![Three-panel engineering diagram showing flat-sheet suction cup lip-seal containment and Kirchhoff thin-gauge sag limits, individual-cup versus zone-bank vacuum manifold isolation, and a rotary tube 6-step Safe-Z chute discharge sequence.](../assets/automated-part-unloading-and-sorting-overview.png "Suction pick-zone physics, manifold bank isolation, and 6-step rotary tube chute sorting (click to zoom)")

## 1. Net-Metal Lip Containment and Common-Line Wedging Guards

Every active suction cup of outer seal radius `R_cup` must sit strictly inside the part's usable net-metal area with a minimum lip clearance `m_lip` (default `4.0 mm`).

Rather than checking only the outer perimeter, the unloading planner measures clearance from the cup seal radius directly to the outer contour, internal bolt holes, and any through-slits supplied in the part geometry (such as stitch-bend slots, living-hinge slits, or open relief notches). Note that clearance is measured directly against those contours without subtracting outer kerf width, and automatic extraction of through-slits from live nested features is still being wired up.

Common-line cut (`CLC`) nests add a second hazard: kerf wedging. On 6 mm A36 brackets sharing a cut line, minor thermal burr can lock two neighbors together lightly. When common-line sibling relationships are supplied to the planner, RotaryCAM assigns staggered lift-sequence ranks (enabled by default) so adjacent siblings lift in alternating order instead of pulling a twin off the slats. In individual-cup mode, each part's pick zone is solved independently, and automatic extraction of common-line sibling pairs from live nests is still in progress.

## 2. CoG Stability, Thin-Gauge Sag, and Valve-Bank Topology

Even with sealed cups, a bad pick layout can still drop or crease a part. RotaryCAM v1.7 validates cup centers `P = {c_1, ..., c_N}` against the part center of gravity `g` using a configurable suction safety factor `S_f` (default `2.0`, adjustable from `1.0` to `10.0`) across three cup-count gates:

- **Three or more cups (`N >= 3`):** `g` must lie strictly inside the non-collinear convex hull of the cup centers (or span more than 180 degrees around `g` for ring-shaped parts) with a minimum hull-edge margin.
- **Two cups (`N = 2`, slender straps):** Allowed only when `g` falls inside the segment capsule between the two cups and the lateral roll moment `M_roll = m * g * e_perp` stays within the bellows rating.
- **One cup (`N = 1`, compact parts):** Allowed only when peel torque `M_peel = m * g * ||g - c_1||` stays below `M_peel,max`. Otherwise, the planner escalates the part to manual unload.

For thin sheets (`t <= 3.0 mm`), the planner also runs Kirchhoff thin-plate bending across the unsupported cantilever overhang `L_cant` beyond the outermost cup:

```text
D          = E * t^3 / (12 * (1 - nu^2))
delta_cant = (rho * g * t * L_cant^4) / (8 * D)
theta_lip  = (rho * g * t * L_cant^3) / (6 * D)   [rad, converted to deg via 180 / pi]
sigma_root = (3 * rho * g * L_cant^2) / t
```

Because tip deflection grows with the fourth power of overhang, small layout changes have huge effects. Using RotaryCAM's default mild steel properties (`E = 210 GPa`, `rho = 7,850 kg/m^3`, `nu = 0.3`) on 1.2 mm sheet:

| Overhang (`L_cant`) | Tip Sag (`delta_cant`) | Limit (`8.0 mm`) | Result |
|---|---|---|---|
| `250 mm` | `1.36 mm` | `8.0 mm` | Pass (clears skeleton) |
| `350 mm` | `5.21 mm` | `8.0 mm` | Pass (within bounds) |
| `400 mm` | `8.90 mm` | `8.0 mm` | Reject (snag risk) |

Any layout exceeding the max sag limit (default `8.0 mm`), the `5.0°` bellows lip peel limit (`theta_lip` converted from radians to degrees), or `0.65 * sigma_y` (permanent creasing) is rejected automatically.

Manifold valve granularity models how your vacuum head is actually plumbed:

```text
Individual-cup: [ON] [OFF] [OFF]  -> Only cups on target part energize
Zone-bank:      [ON] [ON]  [ON]   -> Whole 2D grid cell fires together
                 ^    ^     ^
               Part Part  Scrap   -> REJECTED (escalates to manual unload)
```

Under zone-bank manifolds, the head is partitioned into 2D grid cells (default `120 mm` pitch), and energizing a bank activates every cup in that cell simultaneously. If any energized cup overlaps the scrap skeleton or an adjacent uncut part, RotaryCAM rejects that bank or escalates the part to manual unload.

> **Stop losing lights-out runs to dropped sheets and snagged skeletons.**
> Configure suction sag limits, lip clearance margins, and tube bin cutoffs offline on your own nests before sending code to the table.
> [Download the Free Trial](../../download/thanks.html)

## 3. Unloader-Aware Breakaway Tabs and Protected Edges

RotaryCAM v1.7's unloading planner separates fiber laser and plasma tab mechanics instead of forcing one width on both processes:

- **Fiber laser nanojoints:** Biased toward maximum lever-arm spacing around the part centroid for clean single-twist pneumatic breakoff, while strictly excluding protected mating and cosmetic edges.
- **Plasma grip-tab downgrade:** Plasma kerfs cannot hold a `0.15 mm` laser nanojoint. The planner automatically downgrades plasma parts to shear-rated grip-tab widths (with a breakoff-force advisory) or routes fragile parts to manual unload.

This breakaway-tab orientation planner is implemented in the unloading engine and is currently being wired into live toolpath tab placement and G-code compilation.

## 4. Rotary Tube Bin Sorting and the 6-Step Sever I/O Sequence

On rotary tube lines, the bin-sorting planner classifies severed tubes into four destinations: short chute, medium belt, long table, or scrap drop, based on axial length cutoffs and breakoff-tab status. In current live session compilation, axial length uses nominal stock length (with post-sever tip-to-tip envelope extraction from miter/cope geometry planned next) and breakoff-tab status follows the session's auto-tab cutout slug setting.

Three shop-floor interlocks protect the discharge hardware:

1. **Chuck-clamped discharge:** When a severed tube remains gripped by the front chuck, the hook emitter sequences bin-gate assertion ahead of the chuck-unclamp release so the chute is positioned before the part drops.
2. **Breakoff-tab forced manual:** Any tube carrying a breakoff tab is routed unconditionally to manual unload. An automated chute never opens while the part is still attached to the remnant.
3. **Centralized aux I/O pin registry:** The post-processor checks core torch and THC pins for the active controller dialect alongside configured bin-sorter outputs in one table so two subsystems never collide on the same digital output pin (and supports checking extra subsystem pins such as fume extraction, rotary clamp, or film purge when supplied). Auxiliary output I/O covers LinuxCNC, SimCNC, Mach4, and fiber-laser dialects including Fanuc 31i-LB (`M64`/`M65`) as well as Sinumerik 840D/ONE (`$A_OUT[<pin>]=1` / `$A_OUT[<pin>]=0`).

When automated bin-discharge hooks are enabled and bin output pins are configured, the post-processor emits a deterministic 6-step sever I/O sequence:

1. Arc or beam off plus pierce-clear.
2. Retract to Safe-Z.
3. Assert the target bin-gate output pin (`M64`/`P` on LinuxCNC, SimCNC, Mach4, and Fanuc 31i-LB; `$A_OUT[<pin>]=1` on Sinumerik 840D/ONE).
4. Execute chuck unclamp and discharge release.
5. Dwell (`G04`) for gravity drop, calculated from the chute drop height: `t_drop = sqrt(2 * h / g) + t_settle` (for a `350 mm` drop, free-fall alone takes `0.27 s` before settle time). Dwell format follows each controller dialect: seconds (`G04 F<sec>`) on Sinumerik and Beckhoff, and integer milliseconds (`G04 P<ms>`) on Fanuc 31i-LB and CypCut/FSCUT.
6. Reset the bin-gate output pin (`M65` or `$A_OUT[<pin>]=0`).

In current live G-code generation, auxiliary I/O emission defaults to off with default gripper and bin-sorter settings, and generated hook blocks are appended before program-end (`M30`/`M02`) rather than inline after each individual sever cut.

## 5. Operator Policy Controls and Automatic Pre-Post Safety Checks

In the current UI, operators configure unloading behavior through four session controls and eight saved preference defaults (each with a `⋮` menu for saving or resetting shop defaults): unloading enablement, lip margin (`4.0 mm`), safety factor (`2.0`), max sag (`8.0 mm`), common-line stagger lift (`true`), short/medium tube cutoffs (`300 mm` / `1200 mm`), and aux I/O emission.

Unloading rule updates record to the Parametric Timeline with full Undo/Redo, and RotaryCAM exposes a scriptable/AI-assisted automation endpoint to update those eight unloading policy defaults and preview tube bin-sorting length cutoffs.

Five automatic pre-post safety checks guard posted unloading plans:

| Pre-Post Safety Check | Failure Mode Caught Before Posting |
|---|---|
| Cup seal breach | Active cup intersects the outer contour, a hole, or a supplied through-slit within the lip margin. |
| Zone-bank skeleton capture | A zone-bank cell energizes a cup overlapping the scrap skeleton or an adjacent part. |
| Thin-gauge sag or crease | Thin-gauge sag, lip peel angle (`5.0°`), or root stress exceeds safe limits. |
| Aux output pin collision | Two machine subsystems share the same digital output pin. |
| Tabbed tube on auto chute | A tabbed tube is routed to an automated chute instead of manual unload. |

Treat manual-unload escalations on high-peel thin-gauge sheets, fragile plasma parts, or tabbed tubes as hard shop-floor safety interlocks. Catching a bad pick or pin collision on screen takes two seconds; clearing a jammed chute costs half a shift.

## Try RotaryCAM Offline on Your Own Parts

Load your own flat-sheet DXFs or rotary STEP assemblies offline, tune your unloading policy limits and tube bin cutoffs, and verify the generated G-code in simulation before anything hits the shop floor.

[Download the Free Trial](../../download/thanks.html)
