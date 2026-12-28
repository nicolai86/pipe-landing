---
title: "How We Stress-Test Every CNC Post-Processor: 39 Physics Oracles and Real Controller Shadow Runs"
date: 2027-01-11
slug: stress-testing-cnc-post-processors-39-physics-oracles
description: "How RotaryCAM verifies 110 real CAD parts across 21 machines using 39 cut-physics checks, swept-kerf geometric diffing, and containerized LinuxCNC, QTPlasmaC, and grblHAL shadow runs."
tags: [engineering, testing, fuzzing, gcode, linuxcnc, grblhal, post-processor]
author: "Raphael Randschau"
image: /blog/assets/physics-oracles-fuzzing-og.png
cta_kicker: "19 CONTROLLER POSTS IN ROTARYCAM v1.0"
cta_title: "Post your own part for your controller and dry-run it"
cta_text: "Pick from 21 built-in machine profiles, simulate in 3D, and post from code tested against 39 cut-physics checks each release."
---

Every CNC shop owner has been burned by a "minor" CAM update. The release notes say *"Fixed a lead-in bug on Mach4,"* you update on Tuesday morning, and five minutes later your LinuxCNC or grblHAL plasma table throws an arc-endpoint alarm halfway through a `$400` stick of `3" x 3"` HSS tube, or worse, skips a torch-off command before a rapid move.

Traditional software unit tests are terrible at catching those bugs. Testing a kerf function in isolation does not tell you what happens when a `45°` mitered rectangular tube passes through SmartCAM, gets packed onto a `20 ft (6096 mm)` mill stick, emits `G93` inverse-time rotary feeds through a Lua post-processor, and hits a real motion controller's parser.

At [RotaryCAM](../../), we treat our CAM pipeline like a safety-critical compiler. Before any release ships, our automated verification harness compiles **110 real CAD parts** (STEP assemblies, folded sheet-metal brackets, and dirty DXF/SVG sheets) across **21 machine profiles and 19 controller dialects**, checking every generated `.nc` file against **39 automated cut-physics rules** (called *oracles* in compiler testing) and **real containerized CNC controller interpreters**.

![Three-panel verification architecture: metamorphic fuzz matrix over 110 CAD fixtures and 21 machines, real Docker shadow runs in LinuxCNC rs274, QTPlasmaC, and grblHAL with swept-kerf geometric diffing, and 39 mutation-verified physics oracles.](../assets/physics-oracles-fuzzing-overview.png "RotaryCAM's post-processor verification pipeline (click to zoom). Panel 1: 110 real CAD fixtures run through equivalence transforms (metric/imperial, chuck remapping, rotary wrap-around) across 19 dialects. Panel 2: emitted .nc programs execute inside real containerized LinuxCNC, QTPlasmaC, and grblHAL interpreters for swept-kerf geometric diffing. Panel 3: 39 cut-physics checks are themselves mutation-tested to guarantee zero silent false passes.")

## Tier 1 Real Controller Docker Runs vs. Tier 2 Proprietary Dialects

A CAM package checking its own G-code with its own parser is grading its own homework. In 5-axis aerospace milling, shops pay `$20,000+` for standalone post-G-code verifiers like VERICUT specifically because pre-post CAM backplots miss modal post-processor bugs. We built that same post-G-code verification loop directly into our release pipeline in two tiers:

- **Tier 1 (Real Containerized CNC Interpreters in Docker):** For open-source controllers, our harness pipes emitted `.nc` files straight into real containerized firmware and motion interpreters:
  - **LinuxCNC `rs274`:** Parses the full canonical motion stream, verifying modal state transitions, `G93` inverse-time rotary feeds, `G54` work offsets, and clean rotary indexing. (Because standalone `rs274` checks canonical motion while velocity/acceleration clamping and `G64` corner blending live in LinuxCNC's trajectory planner, our dedicated kinematics checks cover the dynamic velocity envelope too.)
  - **QTPlasmaC:** Validates plasma-specific cut rules, `M3 $0 S1` / `M5 $0` torch cycles, hole speed overrides, and THC disable/enable windows.
  - **grblHAL:** Enforces strict arc-endpoint radial tolerances so quantized `G2`/`G3` `I/J` arcs never trigger `Error 33` invalid-target faults on shop tables.
- **Tier 2 (Proprietary Windows & Embedded Dialects):** Proprietary controllers (`Mach4`, `Mach3`, `SimCNC`, `MASSO`, `FlashCut`, `Centroid Acorn`, `FireControl`, `UCCNC`) cannot run headless firmware inside Linux Docker containers. For all 19 dialects, an independent dialect parser lifts the emitted `.nc` text back into a normalized motion tree and enforces each controller's exact modal rules, macro sequences, and arc-center tolerances.

Once a `.nc` file is parsed back into actual tool motion, RotaryCAM runs a **swept-kerf geometric diff** on the 2D unwrapped surface trajectories, measuring the worst-case dimensional gouge or uncut deviation (using [Hausdorff distance](https://en.wikipedia.org/wiki/Hausdorff_distance)) between the metal removed by the plasma kerf and the target kerf- and fit-up-compensated contour. If a post-processor accidentally flips kerf side, drops a lead-in, or clips a part corner by `0.08 mm (0.003 in)` on flat sheet or `0.15 mm (0.006 in)` on rotary tube, the diff catches it immediately.

### Example: A Real `G20` Arc-Rounding Bug Caught Before Release

Here is a concrete fault our grblHAL shadow run catches automatically when a `1.0 mm` (`0.0394 in`) lead-in arc is converted to 4-decimal `G20` inches without re-projecting the `I/J` center onto the rounded chord's perpendicular bisector. Internally, grblHAL converts `G20` back to millimeters and throws `Error 33` whenever the start-to-end radial mismatch exceeds `0.002 mm (0.000079 in)` and `0.001 * R`:

```text
CAUGHT BY GRBLHAL SHADOW RUN (1.0 mm lead-in rounded to 4-dec G20 -> Error 33):
G20 G90
G1 X1.2504 Y0.8400 F95.0
G3 X1.2899 Y0.8794 I0.0000 J0.0394   ; R_start = 0.0394", R_end = 0.0395" (dR = 0.0001" / 0.00254 mm > 0.002 mm limit -> ALARM!)

FIXED OUTPUT (Center re-projected onto rounded chord bisector):
G20 G90
G1 X1.2504 Y0.8400 F95.0
G3 X1.2899 Y0.8794 I0.0001 J0.0394   ; R_start = 0.0394001", R_end = 0.0394000" (dR = 0.000003 mm -> PASS)
```

We re-project `I/J` center offsets rather than falling back to `R`-word radius arcs because `R`-format arcs become numerically unstable near `180°` U-hooks (where tiny rounding errors shift the solved arc center by `10x` to `50x`) and cannot represent full `360°` bolt-hole circles at all.

## Metamorphic Testing: Same Steel Part, Different Coordinates

How do you automatically test a complex 3D mitered roll-cage node without hand-verifying 4,000 lines of G-code? You use [metamorphic testing](https://en.wikipedia.org/wiki/Metamorphic_testing) and [differential testing](https://en.wikipedia.org/wiki/Differential_testing).

Even on a brand-new randomized setting combination with no hand-written "golden" `.nc` file, physical reality gives you ironclad rules:

- **Metric vs. Imperial (`G21` vs. `G20`):** Exporting the same bracket in millimeters and in inches must sweep the exact same physical geometry in steel once scaled by `25.4`.
- **Chuck & Table Axis Remapping (`A`-Axis Wrap & Rollover):** Rotating a tube `180°` in the chuck, remapping rotary `A` from `X` to `Y`, or reversing `A`-axis sign convention must produce an identical cut silhouette with matching **torch swirl direction** (clockwise outer contours, counter-clockwise holes) and zero destructive `360° -> 0°` rotary unwinds or corrupted `G92 A0` resets while the torch is firing.
- **Cross-Process Bitwise Determinism:** Running the exact same job twice in separate OS processes must produce byte-for-byte identical `.nc` output, guaranteeing that parallel multi-core nesting never introduces flaky order-dependent bugs.

## 39 Cut-Physics Checks (And Testing the Tests With Fault Injection)

Every emitted program is audited by **39 independent physics and safety rules** spanning four shop-floor domains:

| Check Group | What It Verifies on Every Emitted `.nc` File |
| --- | --- |
| **Torch & IHS Safety** | Every pierce is preceded by an IHS touch-off and pierce-height move; every rapid (`G0`) runs with the torch strictly `OFF`; no mid-air firing at rapid height. |
| **Kinematics & Feedrates** | No sudden `G93` inverse-time `F`-word spikes on tight HSS corners; commanded feeds stay within axis velocity and acceleration ceilings; `G2`/`G3` arcs stay tangent-continuous. |
| **Spatial & Fixture Clearances** | The 3D torch envelope never intersects spinning steel walls, chuck jaws, or hold-down clamps; unfolded sheet-metal bends clear press-brake V-die and hole-pull limits. |
| **Kerf & Cut Quality** | Torch swirl direction keeps the square cut edge on the finished part; small bolt holes trigger speed reduction and THC lock; no lead-in pierces across a previously cut kerf void. |

There is one trap in automated verification: a buggy check that silently returns `PASS` on everything looks just like a healthy test suite. We separate two distinct techniques to prevent blind spots:

1. **Mutation Consistency Across Dialects** (inspired by Papaleo, Guglielmo, and Denaro, `arXiv:2607.29247`, and Ludwig et al.'s Kaizen framework, `arXiv:2607.04058`): Mutating an input program (like flipping units or reordering cuts) must produce structurally consistent, physically equivalent changes across all 19 post-processors.
2. **Oracle [Mutation Testing](https://en.wikipedia.org/wiki/Mutation_testing) (Testing the Checks Themselves):** We deliberately inject tracked faults (dropping an `M5` before a rapid, flipping kerf offset direction, or perturbing an arc `I/J` center by `0.05 mm`) and require the matching physics check to fail. If any check lets a deliberate fault slip through, the QA build itself fails.

## What This Catches Before G-Code Reaches Your Table

This verification is not just locked away in our pre-release test harness:

- **Before every RotaryCAM release:** All 110 CAD fixtures, 21 machine profiles, 19 dialects, containerized Docker shadow runs, and all 39 mutation-verified physics checks run before we tag a build so a fix for one controller cannot silently break another.
- **Every time you export on your shop PC (Offline):** RotaryCAM runs its built-in modal G-code and 3D spatial safety verifier directly on the final emitted `.nc` file (including when you edit a custom [Lua 5.4 post-processor](../../docs/custom-post-processors.html)), catching missing torch-offs, unsafe rapids, and rotary clearance crashes in milliseconds before the file ever touches your USB stick.

<div class="blog-inline-cta" role="region" aria-label="Compare all 19 plasma Lua 5.4 post-processors live in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Compare live G-code across all 19 plasma Lua 5.4 post-processors</strong>
    <span class="blog-inline-cta-text">This metric DN50 SCH40 handrail post and dual coped rails open on LinuxCNC QTPlasmaC. Switch dialects in the G-code pane to compare SimCNC, grblHAL, Mach4, WinCNC, MASSO, and FireControl side by side.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=fZJRT8MgFIXf-RU38WUmusDSJtuSGqM-mEx9mL43SO9WLBQE6vbzpWXVzZgRnk7P4Xy9cAHPGJwU8PCSU3i9f8wo1LytHJcKrPEBdjLUUHVcgTAWq2iMlv6zX0ZFW-4QuFLAFmAV95rDU8eHqCddK4MHrYnmopYtgpJttxetKD9DMgtinRHo_SEcnQGdjG1aqqr0AVERUXeiAYWbAA2iNV0o5jSeah1-SdxBMLbsiQhpTYVwR2FCr6Dfl0l5-1EYnY_iisFkkSc5z0Z1faQyOosy0ajf0aVpDMtKi8cD2zij-9ZgYtOSANRGIVSSF2ymNeyLRaQFoYxoClrh9ryDzQfPobVpEct0G6k1O2ntoW4jfUzH9hUbY-NI4Eys_72UW7NTajowZfkfbPJhZBuGd_DLNfWBuwDXN2lAW24LNu1v58g80hy8_5i_AQ" class="blog-cta-primary blog-inline-cta-btn">Compare 19 Plasma Posts in Live Editor</a>
  </div>
</div>

<details>
<summary>Under the hood: two-boundary mutation consistency, void-aware AST diffing & clean-room Rust verifier</summary>

While our metamorphic and mutation-consistency methodology draws inspiration from Papaleo et al.'s `arXiv:2607.29247` and Ludwig et al.'s `arXiv:2607.04058` Kaizen framework, RotaryCAM's native QA verification core (independent `rs274` AST lifting, 19-dialect arc-cycle partitioning, swept-kerf boolean and Hausdorff diffing, spatial safety prover, and two-boundary IR mutation runner) is an **independent clean-room implementation written from scratch in pure Rust**, orchestrated across all 39 physics-oracle suites by our standalone fuzz harness.

<ol>
<li>
<strong>Boundary A1 (Post-Native IR Mutations):</strong>
Mutates the canonical machining program right before Lua dialect emission (swapping cut order, shifting work offsets, toggling metric/imperial units, or injecting deliberate torch-state faults) across a pooled multi-threaded Lua runner and verifies that every dialect responds with a structurally consistent, unit-normalized shadow AST.
</li>

<li>
<strong>Boundary A2 (Full-Pipeline Replay Mutations):</strong>
Replays serialized CAD inputs through the entire geometry, SmartCAM, kinematics, and post-processing pipeline under semantics-preserving rewrites (<code class="mono">G21 &lt;-&gt; G20</code>, rotary phase shifts, axis swaps) and asserts that lifted cut trajectories match within strict swept-kerf <a href="https://en.wikipedia.org/wiki/Hausdorff_distance" target="_blank" rel="noopener noreferrer">Hausdorff distance</a> bounds.
</li>

<li>
<strong>Void-Aware Structural Diffing &amp; Anti-No-Op Tracking:</strong>
When comparing two valid nests or cut-order variants, a spatial void index tracks previously cut regions so legitimate lead-in relocations around already-cut air voids are distinguished from genuine geometric regressions. Every injected mutation tracks <code class="mono">applied_count &gt; 0</code> so a silently skipped mutation can never produce a false green pass.
</li>
</ol>

</details>

## References

1. Papaleo, E. R. I., Guglielmo, L., & Denaro, G. (2026). *Metamorphic Testing of Transpilers via Mutation Consistency of Programs*. [arXiv:2607.29247](https://arxiv.org/abs/2607.29247).
2. Ludwig, O., Anklesaria, N., Jin, Z., Pophale, S., Moshood, K., DeVore, C. J., Gill, B., et al. (2026). *Kaizen: Metamorphic Fuzzing and Differential Testing for LLM-Translated HPC Applications*. [arXiv:2607.04058](https://arxiv.org/abs/2607.04058).
