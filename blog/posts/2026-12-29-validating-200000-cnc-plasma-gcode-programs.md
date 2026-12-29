---
title: "Hunting 1-in-50,000 G-Code Bugs: How We Stress-Tested 300,000+ CNC Plasma Programs"
date: 2026-12-29
slug: validating-200000-cnc-plasma-gcode-programs
description: "How we crash-tested over 300,000 compiled CNC plasma programs across 19 controllers, randomized virtual tables, and 600 procedurally generated wild STEP and dirty-DXF parts before they ever hit Cycle Start."
tags: [cnc-plasma, g-code, verification, fuzzing, mutation-testing, post-processor, engineering]
author: "Raphael Randschau"
cta_kicker: "TRY ALL 19 PLASMA POST-PROCESSORS LIVE"
cta_title: "Inspect real compiled G-code in your browser"
cta_text: "Write a tube cope, miter, or flat-plate nest in plain text and compare compiled G-code across all 19 plasma CNC controllers with zero installation."
cta_href: "../../live-editor/"
cta_button: "Open Live Editor"
---

A single bad line of [G-code](https://en.wikipedia.org/wiki/G-code) on a CNC plasma table is never just a software bug. A forgotten Torch Height Control (THC) lock dives the torch straight into a `1/2 in (12.7 mm)` plate and destroys a `$90` stack of consumables. A flipped cut direction puts the plasma swirl bevel on your finished part instead of the drop, turning a `$300` stick of 4130 chromoly into scrap. A stray `Z` move on a table wired to an external standalone THC faults the controller halfway through a rush job.

When we shipped [RotaryCAM](../../) v1.0 across **19 plasma CNC controller dialects** (SimCNC, LinuxCNC QTPlasmaC, Mach4 ESS, Mach3, MASSO G3, Centroid Acorn, Langmuir FireControl, EdingCNC, FlashCut, UCCNC, grblHAL, ShopSabre WinCNC, PlanetCNC, CandCNC CommandCNC, Torchmate VMD, MyPlasm, Hypertherm EIA, Starfire/Fangling, and Portable RS-274), standard software tests were nowhere near enough. Real fabrication shops do not run textbook demo setups. One shop puts the rotary chuck on the left in inches with a float switch; the next puts it on the right in millimeters with an inverted A-axis motor and an external standalone THC.

So we built an independent, clean-room G-code verification pipeline and ran **over 300,000 real compiled CNC plasma programs** (`200,830` across randomized shop preferences and virtual tables, plus `100,000` across `600` freshly generated wild 3D STEP parts and intentionally dirty 2D DXFs) on a single local workstation. Here is how the suite works, the real 1-in-50,000 bugs it caught before they ever reached a torch, and what that means if you run a cutting table or build plasma machines for customers.

## 1. Why "Looks Good in a Backplotter" Still Wrecks Steel

Most CAM software is tested two ways: comparing output text against saved golden files, or eyeballing a 3D backplot. Both miss the failures that actually cost shops money on the floor:

- **Saved text diffs are blind to physics.** If a baseline file started with the wrong plasma swirl direction on an inverted rotary axis, a text diff happily locks that bug in forever.
- **Visual backplotters ignore controller hardware rules.** A generic path preview draws a clean green line even when G-code follows a Mach4 Ethernet SmoothStepper synchronized `M63` output straight into a `G0` rapid, emits `G0 Z` on a table whose external THC owns the Z-axis, or triggers an ohmic touch-off `3 mm (1/8 in)` past the edge of the plate. The preview looks great; your table faults or crashes.

Instead of comparing text, we test every compiled program against **cutting physics, 3D part geometry, and each controller's exact runtime rules**.

## 2. The Five-Layer Verification Stack

Every program in the gauntlet passes through five independent checks built cleanly from scratch around published CNC standards (Kramer, Proctor, & Messina, 2000) and controller manuals:

1. **Controller Grammar and Modal State Linting:** A strict modal G-code parser tracks active units (`G20`/`G21`), absolute vs incremental mode (`G90`/`G91`), feed mode (`G93` inverse-time vs `G94` units-per-minute), arc center mode (`G90.1`/`G91.1`), torch ignition state, THC lock/unlock pairing, and controller-specific rules (such as SimCNC `#1124` probe reuse, Mach4 ESS synchronized `M62`/`M63` vs immediate `M64`/`M65`, Centroid Acorn `M35`/`M36` balance, and LinuxCNC QTPlasmaC `M3 $0`/`M3 $2` channels).
2. **External Upstream CNC Interpreter Execution:** Representative programs run directly through upstream open-source CNC interpreters as black-box test oracles (LinuxCNC's C++ RS-274NGC interpreter, QTPlasmaC's native filter, and the `grblHAL` simulator in check mode). Parse errors, arc-radius tolerance faults, and modal errors get caught by the exact firmware logic running on real tables.
3. **3D Part Geometry Replay:** Rather than trusting what the CAM planner *thinks* it emitted, our verifier reconstructs the swept 3D kerf trajectory directly from the G-code coordinates and checks it against the original 3D [boundary representation](https://en.wikipedia.org/wiki/Boundary_representation) (extending the same philosophy behind our built-in [Spatial Safety Linter](../spatial-safety-linter-separation-logic/)). That proves the pierce lands in scrap, the kerf sits on the right side of the line, plasma swirl stays correct (clockwise on outer contours, counter-clockwise on interior holes relative to the outward normal), and rapids never gouge kept steel.
4. **Before-and-After Feature Proving:** Every shop-floor toggle (3D ramp lead-in, edge-start pierce, corner loops, holding tabs, 1D rotary daisy-chain cutting, 2D common-line cutting, mid-cut recovery, and [SmartCAM](../bolt-ready-hole-physics-scrap-pocket-solver-evolving-stock-guardrails/) auto-policies) compiles twice: once on, once off. An automated diff proves the setting actually changed the emitted motion or I/O so no checkbox silently stops working.
5. **Calibrated Blind Machinist Audits:** Alongside deterministic checks, we run blinded G-code audits mixed with two-sided control cases (clean programs alongside realistic planted shop defects like wrong kerf side, missing THC lock across a hole void, or firing over empty air). Reviewer accuracy is scored with [Youden's J statistic](https://en.wikipedia.org/wiki/Youden%27s_J_statistic) (`J = sensitivity + specificity - 1`; Youden, 1950), requiring `J = 1.000` (zero missed defects and zero false alarms) before accepting any pass.

## 3. Sabotaging Our Own Programs: 100% Mutation Kill Rate

A giant test run means nothing if the checks quietly let real bugs slip past. To prove our checks have teeth, we use [mutation testing](https://en.wikipedia.org/wiki/Mutation_testing) (Jia & Harman, 2011): we deliberately sabotage clean G-code with **45 realistic shop-floor mistakes** and require the suite to catch every single one (`45 / 45 = 100.0%` kill rate):

- Stripping `G20`/`G21` unit headers or leaking millimeter constants into an inch program
- Forgetting to lock THC before a corner slowdown or small bolt hole
- Flipping clockwise vs counter-clockwise plasma swirl so the beveled edge lands on the good part
- Leaving the torch active across a `G0` rapid traverse
- Sneaking a `Z`-axis move into a controller wired to an external standalone THC
- Corrupting `G93` inverse-time feedrates on coupled 4-axis rotary cuts
- Shifting a pierce into kept steel, breaking paired macros, or emitting `F0.0`

Every time a new edge case shows up, it gets both a permanent engine test and a new sabotaged mutant so that failure class cannot sneak back in.

## 4. Running 200,830 Programs Across Randomized Virtual Tables

Because RotaryCAM's geometry, nesting, kinematics, and Lua 5.4 post-processor engine are compiled Rust, we ran the entire **200,830-program matrix locally on a single laptop CPU** across 8 worker threads:

- **Throughput:** ~`31 to 38` compiled and verified programs per second (~1 hour 47 minutes total).
- **Tight Resource Budget:** Streaming verdicts with automatic cleanup of passing `.nc` files kept peak RAM under `150 MB` and disk under `100 MB`. Every flagged case saved its full G-code, machine profile, and settings snapshot for fast root-cause debugging.
- **What Got Randomized:**
  - **46,830 preference-wave runs (35 waves):** Sweeping cut-chart overrides, lead-in strategies, holding-tab rules, nesting modes, and SmartCAM policies across 136 curated 3D STEP, 2D DXF, and SVG fabrication parts.
  - **154,000 randomized virtual tables:** Generated via [Monte Carlo sampling](https://en.wikipedia.org/wiki/Monte_Carlo_method) and property-based [fuzzing](https://en.wikipedia.org/wiki/Fuzzing) (Claessen & Hughes, 2000) across our 19 plasma controllers: random table sizes, left vs right chucks, inverted X/Y/A motor directions, rotary feedrate modes (`G93`, modal `G94`, blended 4D), metric vs imperial output, ohmic vs float-switch IHS offsets, external vs software Z control, and custom I/O pin numbers.

## 5. Real 1-in-50,000 Bugs the 200k Gauntlet Caught and Fixed

Across **154,000 randomized virtual tables**, over **99.99%** of compiled programs passed every check cleanly. The tiny fraction that failed paid for the entire run by exposing rare bugs manual testing would practically never hit:

- **Holding tabs landing in mid-air inside corner loops:** When 4-tab holding tabs and 270-degree corner rollout loops were enabled together on a square plate, the tab placer missed the rounded loop apexes and put all four tabs out in the scrap loops instead of on straight plate edges. Rollout-loop detection that works at any part angle now keeps every tab anchored on real steel.
- **Auto-scribed part labels probing off the edge of a blank plate (`2 in 154,000`):** On an unperforated flat plate with no interior holes, the part-label placer fell back to centering text at `Y = 0` (`-3 mm` to `+3 mm`), putting a SimCNC full ohmic touch-off (`#1124=0`) `3 mm (1/8 in)` off the sheet into thin air. Clamping the fallback bounds keeps every scribe inside the sheet.
- **External-Z retract leak (`1 in 46,830`):** Under one randomized preference combination on a UCCNC external-Z standalone THC setup (where software `Z` moves are strictly forbidden), a single `G00 Z25.000` retract leaked on line 958. Gating that retract hook closed the leak for both UCCNC Neuron Lite and MASSO G3 external-Z modes.
- **Unpaired synchronized torch-off on Mach4 ESS (`1 in 154,000`):** On Mach4 with a Warp9 Ethernet SmoothStepper, synchronized `M63 P#` outputs only fire on the next feed move (`G1`/`G2`/`G3`); emitting `M63` right before `M5` and a `G0` retract leaves the THC inhibit state unreliable. Switching torch-off to immediate `M65`/`M64` fixed it cleanly.
- **PlanetCNC THC unlock misread as a 360-degree arc (`1 in 154,000`):** On one random machine, `M54 P1 Q1390.4 R1 ; Unlock THC` followed a modal `G2` arc and tripped the arc linter on the `R1` parameter. Tightening how the linter tracks active `G2`/`G3` cutting arcs cleared the false alarm while keeping real illegal-arc checks intact.
- **Inch-mode `F0.0` feedrate underflow (`1 in 13,400`, caught in our 20k warm-up run):** An extremely slow imperial move rounded to `F0.0` under one `G20` formatting path, which stalls a CNC controller immediately. Enforcing a strict positive unit-aware feed floor eliminated `F0.0` across all 19 plasma controllers.

Not one of those bugs tripped our standard regression tests. Every one showed up once we crossed tens of thousands of randomized table and preference combinations, and every one now has a permanent regression test.

<details class="blog-details">
<summary>Under the hood: clean-room boundaries, matrix accounting, and calibration</summary>

RotaryCAM's verification harness (modal linter, 3D geometry replay, feature-proving diff harness, and 45-mutant suite) is an **independent, clean-room implementation** written from scratch based on published CNC standards (Kramer, Proctor, & Messina, 2000), controller manuals, and the testing methods cited below:

<ol>
<li><strong>External oracle boundary:</strong> Upstream open-source CNC interpreters (LinuxCNC's C++ RS-274NGC interpreter, QTPlasmaC's filter, and the <code>grblHAL</code> simulator) run strictly as isolated external test oracles during CI and local verification. None of their code is embedded in or ported into RotaryCAM.</li>
<li><strong>Matrix accounting:</strong> <code>46,830</code> preference-wave compilations (35 randomized shop-preference waves over 136 curated STEP, DXF, and SVG parts) + <code>154,000</code> Monte Carlo virtual tables + <code>100,000</code> procedural wild-geometry programs across <code>600</code> newly generated random STEP and dirty-DXF parts (two independent 50,000-program seeds) = <code>300,830</code> total verified programs. Failing cases persist their exact seed, geometry, machine profile, settings snapshot, and emitted <code>.nc</code> file for single-command deterministic replay.</li>
<li><strong>Two-sided audit calibration:</strong> Blind review passes mix clean verified programs with planted defects and require <code>J = sensitivity + specificity - 1 = 1.000</code> (Youden, 1950), ensuring zero missed defects and zero false-positive noise on clean G-code.</li>
</ol>

</details>

## 6. Why This Matters to Fabricators and Table Builders

All of those numbers only matter if they show up as better steel and fewer headaches on the shop floor:

### If You Run a Plasma Table or Fab Shop
- **First-cut confidence on expensive stock:** When you load a `20 ft (6096 mm)` stick of chromoly or a fresh `4 ft x 8 ft (1220 x 2440 mm)` sheet of `1/2 in (12.7 mm)` plate, the costly bugs are rarely obvious crashes. They are subtle slips like a flipped bevel on an inverted rotary axis, a tab dropped into a corner loop, or a pierce `2 mm (0.08 in)` inside the good part. Replaying every cut against the 3D solid catches those before a single spark flies.
- **No Notepad babysitting when you switch setups:** Switching from metric to imperial, turning on daisy-chain nesting, adding holding tabs, or tweaking cut charts should not mean reading 2,000 lines of G-code with a highlighter to check for a missing THC lock or `F0.0`.
- **Your shop quirks are already in the mix:** Real shops adjust defaults, swap consumable amps, add custom chuck dead zones, and run non-standard axis directions. Randomizing preferences and virtual tables exercises those combinations continuously instead of finding them on a Friday rush order.

### If You Build or Retrofit CNC Plasma Tables
- **Controller-native code, not hacked generic posts:** Mach4 ESS treats `M62`/`M63` differently from `M64`/`M65`. External standalone THCs (like UCCNC Neuron Lite or standalone DTHC setups) fault or crash on software `G0 Z` moves. SimCNC `#1124` probe skipping needs to know whether the torch is actually over steel. Testing all 19 dialects against their exact rules and upstream interpreters means clean, native code out of the box.
- **Fewer support calls after delivery:** Half of post-delivery table calls sound like *"my machine stalled on line 412"* or *"the torch dived into the slats on the last cut."* Catching 1-in-50,000 post-processor quirks up front cuts start-up calls and commissioning headaches on turnkey rotary and flat tables.
- **Built for real customer wiring:** Left chuck, right chuck, inverted X/Y/A polarity, `G93` vs `G94`, custom output pins, ohmic vs float switch: every wiring setup is tested directly, not treated as an afterthought.

## 7. Randomizing the Steel Itself: 100,000 Wild Procedural STEP and Dirty-DXF Programs

Even 200,830 programs hides a blind spot if you are not honest about what was randomized. In that first run, **machine kinematics, controller dialects, and shop preferences** were heavily randomized, but the **input CAD files** still came from a curated library of 136 parts. Real customers bring wilder steel: thin-wall tubing next to heavy schedule pipe, steep saddle copes, bolt holes packed tight against corners, 3D STEP files exported at odd angles meters from the origin, and messy DXFs full of `0.05 mm (0.002 in)` micro-gaps, duplicate lines, and tiny overlapping slivers.

So we built a **procedural wild-geometry generator** that synthesizes brand-new 3D STEP parts (random round tubes with miters, copes, and holes; rectangular HSS; open C-channels, angles, and I-beams; flat plates rotated and translated in 3D space) plus intentionally dirty 2D DXFs on every seed, then ran **two full 50,000-program sweeps** (`100,000` wild-geometry programs across `600` never-before-seen parts, ~20 minutes per 50,000-program run at `43 to 44` programs/sec on 8 local threads).

Randomizing the steel immediately paid for itself by uncovering seven real-world fabrication edge cases that zero curated test parts had ever triggered:

- **Filleted mounting plates falsely flagged as hardware:** An ordinary rectangular flat plate with rounded `8.7 mm (0.34 in)` outside corners and a larger `10.05 mm (0.40 in)` internal bolt hole tricked the cylindrical-feature check into treating the corner radius as a stepped turned shaft and quarantining the plate as reference hardware. Separating inward hole cylinders from outward convex rims eliminated the false quarantine while keeping real bolts and nuts out of the cut list.
- **Thin circular mounting flanges misclassified on wide aspect ratios:** A `341 mm (13.4 in)` OD circular flange only `8.3 mm (0.33 in)` thick looked like a round tube to the initial detector before downstream dimension checks rejected it as unknown. Enforcing the physical length-to-diameter elongation rule up front fixed thin circular flanges and large washers cleanly.
- **Non-catalog tube and channel sizes falling between standard chart rows:** Two elongated structural parts (`57.1 mm` C-channel flange and `57.6 mm` rectangular HSS width) landed in the narrow `1.5 mm` gap between `55 mm` and `60 mm` metric catalog rows (`±3%`) and fell back to unknown despite unmistakable hollow and channel 3D geometry. Letting geometrically proven elongated sections bypass discrete catalog gaps closed that blind spot.
- **Steep 45-degree rotary saddle-cope lead-out stretch:** On steep oblique tube copes and miters, adding the axial scrap clearance on top of the steep contour slope stretched a requested `3.9 mm (0.15 in)` linear lead-out to `9.0 mm (0.35 in)`. Re-normalizing the scrap-directed exit vector to exact surface length kept every rotary lead-out tightly bounded.
- **Overlapping dirty-DXF slivers blowing up on inward kerf offset:** When a messy DXF contained a tiny `1.2 mm x 4.0 mm` overlapping circle-and-slot lens narrower than the `2.47 mm (0.097 in)` plasma kerf, inward kerf compensation inverted outward to `3.7x` the original area. Adding an area-contraction guard collapses sub-kerf slivers safely to a centerline pass while leaving valid small bolt holes untouched.
- **Off-sheet ohmic touch-off on clean blank perimeters (`1 in 50,000`):** On a flat blank with no prior interior plasma cut whose perimeter arc lead-in pierced `7 mm (0.28 in)` outside the plate edge, SimCNC fired a full ohmic touch-off (`#1124=0`) into thin air past the edge of the steel. Removing the prior-cut gate fixed both native and Lua SimCNC post paths.
- **Negative-zero (`X-0.0000`) formatting in inch mode (`1 in 50,000`):** One imperial coordinate shift rounded `-0.00002 in` into a literal `X-0.0000`. Tightening the unit-aware zero sanitizer closed it across all formatted axes.

After fixing every finding with permanent regression tests, both 50,000-program wild-geometry seeds (plus the full curated matrix) re-verified **100.0% green** (`0` failures across all `600` random wild geometries). Next up, the same local workstation is scaling the procedural wild-geometry gauntlet straight to **1,000,000 compiled programs** across `1,000` freshly generated wild parts.

Want to see the same Rust CAM engine and Lua 5.4 post-processors across all 19 plasma controllers right now? Open the [RotaryCAM Live Editor](../../live-editor/) in your browser and compare compiled G-code for tubes, structural profiles, and flat-plate nests in real time.

## References

1. **Kramer, T. R., Proctor, F. M., & Messina, E. (2000).** *The NIST RS274NGC Interpreter - Version 3* (NISTIR 6556). National Institute of Standards and Technology.
2. **Jia, Y., & Harman, M. (2011).** *An Analysis and Survey of the Development of Mutation Testing*. IEEE Transactions on Software Engineering, 37(5), 649-678.
3. **Youden, W. J. (1950).** *Index for rating diagnostic tests*. Cancer, 3(1), 32-35.
4. **Claessen, K., & Hughes, J. (2000).** *QuickCheck: A Lightweight Tool for Random Testing of Haskell Programs*. ACM SIGPLAN Notices (ICFP 2000).
