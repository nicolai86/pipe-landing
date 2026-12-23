---
title: "Rotational Insertion (NDBG v2) and Welding Jigs That Never Bind"
date: 2027-03-05
slug: ndbg-v2-rotational-insertion-and-jig-binding
description: "How RotaryCAM v1.3 adds tilt-and-pivot rotational assembly analysis and catches post-weld egg-crate jig wedging before you cut a single plate."
tags: [v1.3, weldments, tab-and-slot, jigs, assembly-sequencing]
author: "Raphael Randschau"
image: /blog/assets/ndbg-v2-rotational-insertion-and-jig-binding-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Test Tab-and-Slot Frames and Welding Jigs Before Cutting"
cta_text: "Download RotaryCAM to run offline assembly sequencing, flat-pack jig checks, and G-code output on your own STEP weldments."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Every fabrication shop has burned an hour beating a welded frame out of a flat-pack egg-crate jig with a dead-blow hammer. You cut 6 mm (1/4 in) A36 jig plates on the plasma table, slot them together, and drop in a 50x50x3 mm RHS chassis frame. Fit-up takes ten minutes, then you weld it out. Heat pulls the frame in by 0.8 mm across the width, the crane picks it three degrees off-center, and the tube jams solid between the vertical saddle walls. A ten-minute teardown turns into forty-five minutes with a pry bar and a grinder.

The same frustration hits earlier when planning how a closed frame goes together. A box frame often needs a slight rock-and-pivot to seat the final crossmember, or two gussets tacked together on the bench before dropping into the rails. A straight-line collision checker only tests linear slide paths, so it flags those closed loops as deadlocked even when a fabricator can assemble them cleanly on the bench.

![Three-panel engineering diagram showing NDBG v2 tilt-and-pivot rotational insertion and bench subassembly escape, post-weld saddle wedging checks under off-center crane lifts with cheek relief, and multi-stage jig teardown with hitch-pin clearance.](../assets/ndbg-v2-rotational-insertion-and-jig-binding-overview.png "NDBG v2 rotational assembly escapes, jig-wedging verification, and multi-stage teardown checks in RotaryCAM v1.3 (click to zoom)")

In RotaryCAM v1.3, we are shipping a paired upgrade to the weldment engine: **NDBG v2** for real-world assembly deadlock analysis and a **hoist-wedging and teardown verifier** for flat-pack egg-crate welding jigs.

## 1. Beyond Straight-Line Assembly: NDBG v2 Escapes

A standard assembly sequence checker only tests pure straight-line translations. That works fine for open brackets, but real structural weldments hit deadlocks constantly when parts interlock around a closed loop.

While tab-and-slot discovery still relies on straight-line checks during joint generation, NDBG v2 runs a dedicated post-hoc escape evaluator over any deadlocked steps in your assembly sequence plan. Instead of stopping at a generic deadlock warning, it tests a gated three-tier ladder and records each resolved motion in the sequence report so you know up front which subassemblies to tack on the bench and which crossmembers need a tilt-and-pivot fit:

1. **Bench-tacked subassembly grouping (Stage A1):** When parts lock each other in a closed loop, the solver looks for rigid subassemblies (2 or more parts) that can be tacked on the bench and dropped into the parent frame as a single unit. Each candidate subassembly is checked recursively with swept clearance tests to confirm it can be built internally first.
2. **Synchronized hand-fit motion (Stage A2):** Paired plates or interlocking gussets that must slide together are capped at practical hand-fit limits (`<= 25 kg` total weight and `<= 3` parts by default) so the plan never asks a welder to juggle heavy beams in mid-air. The solver searches discrete synchronized slide directions and checks swept clearances to verify the parts can move together without colliding.
3. **Tilt-and-pivot rotational insertion (Upgrade C):** Invoked only after straight-line and subassembly escapes fail. First, an edge-pivot sweep rotates the part up to ±90 degrees around its bounding-box edges in 12 discrete steps, checking static clearance and linear exit at each angle to see if a simple rock-and-lift clears. If a compound rock-and-seat path is still needed, a bounded deterministic tree search (capped at 400 nodes and 1,200 iterations so the solver never hangs) samples candidate poses with discrete clearance checks to find an escape path.

Even when a part slides into place, it must stay put while the welder grabs the MIG gun. NDBG v2 adds a **fixtureless static stability check** at each step using the part's bounding-box center, its 2D support footprint, and a friction-and-tipping check (`mu = 0.25`). In the default incremental tacking mode (alongside a dry-fit untacked mode), the escape report flags the exact steps that need a clamp or tack before the welder lets go. Instead of guessing on the welding table whether a crossmember will stay square while you reach for the torch, you see the clamp and tack callouts up front in the sequence report.

> **Catch assembly deadlocks and jig binding before cutting plate.** Test your STEP weldments offline on your shop PC, inspect sequenced assembly plans and flat-pack welding jigs, and review your compiled G-code before anything hits the plasma table. [Download the Free Trial](../../download/thanks.html)

## 2. Catching Post-Weld Jig Wedging Before Plate Hits the Slats

Most CAD jig generators treat fixture release as a pure geometry check: if the tube has 0.5 mm of clearance on both sides of a vertical saddle slot, the software says it lifts out. On the shop floor, friction disagrees.

When an overhead hoist lifts a welded frame slightly off-center, the tube tilts and contacts opposite walls of the saddle at the top and bottom edges. If the friction coefficient and slot aspect ratio fall inside the **Whitney wedging** zone, pulling harder with the crane only increases the normal force and locks the tube tighter. Add `40 °C to 120 °C (70 °F to 215 °F)` of weld heat expanding the jig plates against their welding-table locating pins, and the whole fixture locks down to the table.

```text
  Symmetric Vertical Saddle              Recommended Relieved Saddle
  (binds under eccentric hoist)          (Step 1: datum held vertical)

     |  / <-- off-center lift               |   / <-- off-center lift
     | /                                    |  /
   | |===| |  <-- high friction lock      | |===|  \  <-- drafted relief cheek
   | |   | |      (Whitney wedging)       | |   |   \     (widened clearance)
   | |===| |                              | |===|    \
   +-------+                              +-----------+
   datum  loaded                          datum (true)  loaded (relieved)
```

To catch this before plate hits the slats, RotaryCAM v1.3 runs a hoist-binding and thermal-expansion audit on every egg-crate jig:

- **7-case lift and thermal pin audit:** Closed-form pinch and Whitney wedging checks evaluate **1 straight vertical lift plus 6 off-center hoist directions**, paired with a linear thermal-expansion check for jig-to-table locating pins at your configured weld-heat temperature rise (default `80 °C` / `145 °F`, covering typical `40 °C to 120 °C (70 °F to 215 °F)` shop heat soak).
- **Progressive cheek relief recommendations:** When a saddle flags a wedging hazard, a 3-step remediation ladder evaluates relief options in the binding report: first drafting only the loaded cheek to keep the datum face vertical, then adding up to 6 degrees of draft per pass (capped at 30 degrees) to both cheeks if needed, and finally recommending an open-shoulder saddle. Because these recommendations are reported without silently rewriting your cut contours, you can review flagged saddles and adjust fixture geometry before nesting.
- **Nesting mirror lock:** Because an asymmetric saddle is not mirror-symmetric, flipping it during 2D nesting would put the datum on the wrong side. Synthesized jig plates are locked against mirroring in the nester, backed by an automatic pre-cut safety check.

## 3. Unpin, Slide, Lift: Teardown Clearance and Finish Modes

Clearing the vertical saddles is only half of fixture teardown. Welders still have to pull locating pins and slide interlocking plates out around the finished frame without pinching a gloved hand.

RotaryCAM v1.3 models teardown clearance and plate removal in the verification engine:

- **Gloved-hand pin clearance checks:** Every locating pin is tested on both sides of the plate using a swept `45 mm` clearance box to flag pins blocked by adjacent frame members before a welder reaches in with gloves on.
- **Ordered teardown schedule:** A three-pass planner builds a linear teardown sequence (unpin fasteners, slide out riser plates and axial end-stops, then lift the frame). Today, the 3D Jig Preview provides a two-phase teardown slider (slide Tier-2 risers, then lift the weldment), while the pin-access and three-stage schedule engine lays the groundwork for future preview overlays and Fit-Up Packet teardown sheets.
- **Finish clearances and v1.6 roadmap:** Weldment synthesis in v1.3 supports Bare/Paint, Powder Coat, and Hot-Dip Galvanized finish clearances. Geometric provenance rebinding for revised STEP files and duplex coating workflows are planned for v1.6.

## 4. Built-In Guardrails and Automatic Shop Checks

Every check in this release runs natively in deterministic Rust on your desktop or backend workstation, with strict iteration and weight guardrails so complex weldments never hang the solver.

| Verification Stage | Shop Guardrail & Default | Bench Outcome |
|---|---|---|
| Bench subassemblies (A1) | 2+ part groups, swept clearance check | Unlocks closed-loop frames |
| Synchronized motion (A2) | `<= 25 kg`, `<= 3` parts, discrete slide search | Practical hand-fit limits |
| Edge-pivot sweep (C1) | 12-step ±90° edge rotation | Finds simple rock-and-lift paths |
| Bounded tree search (C2) | 400 nodes, 1,200 iterations max | Tilt-and-seat paths, zero hangs |
| Static stability check | Bounding-box center, 2D footprint, `mu = 0.25` | Flags clamp and tack steps |
| Jig hoist & thermal check | 7 lifts + pin expansion (default `80 °C` / `145 °F`) | Catches wedging and heat-lock |
| Pin-pull clearance check | `45 mm` swept clearance on both sides | Flags blocked locating pins |

You can save your shop's default limits directly in the UI, configure per-session weldment checks via MCP automation, and rely on automatic pre-cut safety checks that catch unverified rotational steps, jig wedging hazards, or accidentally mirrored jig plates before you strike an arc.

## Try RotaryCAM on Your Own Weldments

You do not have to take a simulation's word for it. Drop one of your real STEP assemblies or DXF plate sets into RotaryCAM offline, inspect the sequenced tab-and-slot joints and flat-pack jig preview, and check the compiled G-code right on your shop PC.

[Download the Free Trial](../../download/thanks.html)
