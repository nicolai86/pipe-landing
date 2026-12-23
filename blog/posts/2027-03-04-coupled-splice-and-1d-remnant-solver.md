---
title: "Coupled Tube Splicing, Remnant Nesting, and Taper-Safe Scarf Joints"
date: 2027-03-04
slug: coupled-splice-and-1d-remnant-solver
description: "How RotaryCAM v1.3 jointly optimizes over-length tube splice positions with 1D rack remnants, replaces taper-locked dovetails with hooked scarfs, and verifies sleeve assembly with spherical insertion cones."
tags: [v1.3, nesting, rotary, weldments, plasma-physics]
author: "Raphael Randschau"
image: /blog/assets/coupled-splice-and-1d-remnant-solver-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Turn Half-Sticks Into Finished Beams"
cta_text: "Test RotaryCAM offline on your own STEP tubes and see how coupled splicing and remnant nesting cut steel waste."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Picture a routine structural job on a rotary plasma table: two 7,200 mm (23.6 ft) HSS 100x100x6.3 mm beams coming off standard 6,096 mm (20 ft) mill sticks, while a clean 3,600 mm drop of the exact same wall thickness sits ten feet away on the shop rack.

Most CAM tools treat splicing and nesting as separate problems. First you split each beam at a tidy midpoint (3,600 mm + 3,600 mm) or nudge it past a bolt group (4,200 mm + 3,000 mm). Then the 1D stick nester packs those frozen sub-bars. Because it cannot slide the cut line inside a clear span, that 3,600 mm rack drop sits untouched once chuck grip and trim allowances are deducted. You pull four fresh 6,096 mm mill sticks and toss four awkward half-sticks onto the scrap pile.

Then comes the second surprise on the welding horses. You cut a symmetric "puzzle-piece" dovetail splice on a plasma table, carry the two halves together, and they jam solid 4 mm short of home. Plasma swirl creates asymmetric V-kerf taper through a 6.3 mm wall: the CAD outlines match on the OD, while the angled ID lip wedges the joint shut.

In RotaryCAM v1.3, we are tackling both problems together: a coupled splice-and-remnant 1D solver paired with plasma-taper-aware hooked scarfs, spherical insertion-cone verification, and buildable backing-sleeve sequences.

![Three-panel engineering diagram showing coupled splice placement with 1D remnant nesting, plasma V-kerf taper lockup versus a unidirectional hooked scarf, and two-tier spherical insertion cone verification with sleeve assembly sequencing.](../assets/coupled-splice-and-1d-remnant-solver-overview.png "Coupled splice-and-remnant nesting, taper-safe hooked scarfs, and insertion cone checks (click to zoom)")

## 1. Why Decoupled Splicing Burns Steel (And How Coupled Nesting Fixes It)

A 6,096 mm mill stick never gives you 6,096 mm of cuttable steel. Every rotary chuck has a dead zone and minimum grip length, plus end-trim and split-kerf margins. RotaryCAM computes the real usable capacity of every mill bar and rack drop with the exact same deduction up front:

```text
L_eff = max(0, L_raw - max(chuck_dead_zone, min_grip) - split_margin - end_trim)
```

Meanwhile, each individual sub-bar's physical nesting envelope adds its spliced-end scarf length (`h_splice = scarf_proj + 0.5 * kerf` per spliced end) plus any weld-shrinkage / tolerance reserve (`delta_tol`):

```text
L_sub_bar = nominal_len + left_h_splice + right_h_splice + delta_tol
```

Note that in the current v1.3 pre-release wiring, these coupled-nesting allowances (chuck dead zone, minimum grip, split margin, end trim, part spacing, tolerance reserve, and part quantities) default to `0` (quantity `1`) unless passed explicitly in the coupled-nesting parameters; automatic seeding from the active machine and pack settings is still being wired up.

Take our two 7,200 mm HSS 100x100x6.3 mm beams (14,400 mm of finished steel). Suppose your chuck grip, split margin, and end trim deduct `296 mm` from every bar, and `delta_tol = 0`. That leaves `L_eff = 5,800 mm` on a 6,096 mm mill stick and `L_eff = 3,304 mm` on a 3,600 mm shop remnant. At the default 60-degree scarf with a 1.5 mm plasma kerf, each spliced end adds `h_splice = 50 / tan(60 deg) + 0.75 = 29.62 mm` to the sub-bar's envelope.

| Strategy | Nominal Splice Split per Beam | Bars Consumed | Usable Remnant Used? |
| :--- | :--- | :--- | :--- |
| **Decoupled Midpoint Splice** | `3,600 + 3,600 mm` (`3,629.62 mm` each) | **4 mill sticks** (one piece per stick) | No (`3,629.62 > 3,304 mm`) |
| **Coupled Splice + Remnant Solver** | `5,600 + 1,600 mm` (`5,629.62` and `1,629.62 mm`) | **2 mill sticks + 1 remnant (3 bars)** | Yes (`1,629.62 + 1,629.62 + 20 mm cut/lead-in spacing = 3,279.24 mm <= 3,304 mm`) |

By sliding each splice boundary inside the beam's structural quiet zone (clear of copes, bolt holes, and gusset zones), the solver packs one `5,600 mm` sub-bar (`5,629.62 mm` envelope) onto each mill stick and nests both `1,600 mm` tails (`1,629.62 mm` each plus `20 mm` cut/lead-in spacing) side by side on the `3,600 mm` rack drop. You just saved two full mill sticks of HSS on a single pair of beams.

Under the hood, the solver stays fast and deterministic:

1. **Canonical profile grouping:** CAD parts group by cross-section, outer dimensions, wall thickness (0.5 mm tolerance), and canonical steel alloy. Shop rack remnants match by cross-section, outer dimensions, and wall thickness (0.5 mm tolerance) without checking alloy grade yet, because rack remnant entries do not carry a material field, so operators still verify steel grade on the rack.
2. **Curated quiet-zone candidates:** Instead of locking one cut coordinate per beam, RotaryCAM generates up to 24 valid partition tuples per over-length solid and applies closed-form continuous polishing to trim waste.
3. **Deterministic outer/inner search:** The inner packer runs a fast greedy pass that sorts sub-bars longest-first into the shortest matching shop remnants that fit, then packs the remaining sub-bars onto variable-length mill sticks (longest pieces first, best fit). Sub-bars from the same beam can share a stick whenever they fit. For the outer search over splice positions, RotaryCAM checks every combination directly when the search space is small (`<= 256` combinations) and switches to a bounded local search with a short 7-move blocklist (1-opt steepest-descent Tabu search, 200 moves by default, zero wall-clock cutoffs) for larger assemblies.
4. **Hard monotonicity guard:** The solver is mathematically barred from returning more sticks or higher cost than the baseline plan, finishing in under 5 ms natively (under 15 ms in browser WASM) for up to 15 over-length solids.

> **Stop burning full mill sticks on splices your drop rack can cover.** RotaryCAM runs completely offline on your own STEP assemblies and DXF profiles, so you can verify cut lengths, remnant usage, and fit-up before you ever strike an arc. [Download the Free Trial](../../download/thanks.html)

## 2. Why Plasma Taper Locks Up Symmetric Splices (And How Hooked Scarfs Fix It)

Cutting steel cleanly off the drop rack does not help if the welder has to spend twenty minutes grinding a jammed splice.

Standard air or oxygen plasma uses a swirling gas vortex. That swirl produces a nearly vertical "good edge" (typically 1 to 2 degrees of bevel) and a noticeably sloped "bad edge" (often 4 to 8 degrees on 6 mm to 12 mm wall). On a symmetric mushroom dovetail, opposing faces tilt in opposite directions through the wall thickness. The outside-diameter profile looks spotless on screen, while the inside-diameter lip protrudes into the mating pocket and locks the joint before it can seat.

```text
Symmetric Dovetail (Taper-Locked)         Unidirectional Hooked Scarf (v1.3)

  OD:  ---+      +---                       OD:  ---\          \---
          |\    /|  <-- opposing ID lips             \          \   beta_draft >= max(14 deg,
          | \  / |      wedge tight                   \          \      bad_edge_taper + 4 deg)
  ID:  ---+  \/  +---                       ID:  ------\----------\---
       (jams short of home)                      (slides home cleanly with root gap)
```

RotaryCAM v1.3 fixes this at the geometry level:

- **Profile-gated splice styles:** The combined hooked web-puzzle and mitered-flange splice style (alongside the stepped 60-degree scarf) is restricted strictly to rectangular HSS tubes, preventing square-tube interlocks from ever leaking onto round pipe or open channels.
- **Unidirectional hooked scarfs:** Symmetric mushroom dovetails are replaced with draft-angled hooked scarfs whose draft angle clears the worst-case plasma bad-edge taper (`beta_draft >= max(14 deg, bad_edge_taper + 4 deg)`). Before selecting the hooked web-puzzle style, an eligibility gate verifies that the clear web height can fit two minimum necks (`w_neck >= max(3 * wall_thickness, 12.0 mm)`) plus four corner fillets (`r_fillet >= max(1.5 * kerf, 2.0 mm)`). During contour generation, the synthesizer scales the web-key neck proportionally (`0.18 * H`) and trims inside corner arcs to fit adjacent segment lengths (`min(r_fillet, 0.35 * min(l1, l2))`), which can produce tighter local corners on compact tubes.
- **Conservative ID-lip clearance on closed frames:** On closed structural frame loops where trapped members cannot slide freely apart, the kernel checks inside-diameter lip protrusion directly (`g_root >= delta_id`) and injects a symmetric root gap synced with the assembly joint definition. Open-ended linear beams like the two standalone 7,200 mm beams above do not trigger that closed-loop root-gap injection.

## 3. Verifying Fit-Up Before Cutting: Two-Tier Motion Cones and Backing Sleeves

Even with healthy draft angles, a multi-wall scarf or internal backing sleeve can still deadlock in 3D once you account for wall thickness and kerf bevel.

Before emitting G-code, every splice runs through a **two-tier spherical insertion-cone solver**. It separates sliding contact faces from clearance faces, tilts each normal by asymmetric plasma taper angles (defaulting to conservative 2.5-degree good-edge and 4.0-degree bad-edge values unless custom angles are set in the splice config, as cut-preset seeding is not wired yet), and solves a spherical Chebyshev linear program to prove a collision-free insertion direction exists. Feeding mated scarf engagement depth into the downstream assembly disassembly graph is planned (splice joints currently register as collinear butt joints with zero extra engagement). If a splice locks up, auto-remediation is enabled by default in the engine to adjust the geometry before cutting.

Internal backing sleeves get explicit assembly-sequence planning. On closed loops, RotaryCAM checks clear bore depth on both sides of the splice against nearby copes or obstructions, requiring both `d_clear >= L_sleeve + scarf_proj` and enough clear span for the pull-slot stroke, and selects a buildable sequence:

- **Axial telescope:** Direct end-entry slip fit chosen on open-ended frames whenever the axial insertion cone is clear (no internal bore retraction required).
- **Retract and slide back:** Used on closed loops with undersized plug-weld tube sleeves; checks both `L_sleeve + scarf_proj` and the plug-weld pull-slot span (`plug_off + 0.5 * plug_dia + l_slot + 4 mm`), retracts the sleeve into one half, aligns the scarf, and pulls it across the seam through auto-cut pull-slots. If both sides are blocked, it logs a retraction-blocked warning and still emits the tube sleeve for operator review.
- **Lateral flange pre-tack with retracted web strips:** Used on closed loops with 4-piece box sleeves; checks both `L_sleeve + scarf_proj` and the box pull-slot span (`scarf_proj + l_slot + 10 mm`), pre-tacking flange backing laterally while sliding retracted web strips into position.
- **Two-piece flange backing only:** Fallback specifically for 4-piece box sleeves when internal bore clearance is blocked on both sides.

## 4. Shop-Floor Guardrails: Reproducible Remnants, Undo/Redo, and Current v1.3 Wiring Status

Under **Long-Bar Splices** in the Weldment Synthesis panel, checking **Couple splices with 1D multi-bar & remnant nesting** pulls matching drops from your shop rack database and runs a live read-only analysis preview; clicking **Apply Splice Settings** commits the split sub-bars to your session.

Because this is a **Road to v1.3** engineering preview, four UI and pipeline seams are still being wired to match the Rust kernel before release:

- **Live summary badges:** The Rust splice report computes baseline vs. optimized stick counts and per-cut motion-cone / sleeve-sequence data; we are updating the web UI and MCP parsers to read those nested fields so stick-savings and motion-cone badges render live.
- **Auto-remediation toggle:** Kerf-taper auto-remediation runs enabled by default in the engine; we are fixing the UI, HTTP, and MCP opt-out toggle path so disabling it propagates to the splice config instead of being ignored.
- **Pack tab handoff:** Clicking **Apply Splice Settings** commits the split sub-bar solids and invalidates the old pack layout, while the `Pack` tab currently re-nests sub-bars from scratch onto uniform stock sticks. Passing the solver's exact mill-vs-remnant stick manifest straight into `Pack` and G-code is next.
- **MCP automation:** Default preferences save via the `⋮` menu, and batch prep can call `apply_tube_splice` (a field-mapping fix is underway so shop rack remnants serialize with the outer-dimension keys expected by Rust).

Every applied splice snapshots its config and remnant inventory onto RotaryCAM's parametric timeline, so Undo/Redo and reloading a job next month reproduce byte-identical sub-bars. Behind the scenes, three automatic runtime checks guard every program: no sub-bar exceeds usable stick capacity, nominal sub-bar lengths conserve the parent beam length, and every non-overridden splice holds a feasible insertion cone.

## Try It on Your Own Structural Assemblies

Stop cutting long HSS beams into arbitrary halves while usable drops pile up on the rack. Load your own STEP weldments into RotaryCAM offline and inspect every cut length, bevel, and stick layout before loading steel onto the chuck.

[Download the Free Trial](../../download/thanks.html)
