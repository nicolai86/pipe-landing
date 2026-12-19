---
title: "Testing a 10 kHz Plasma THC Before Cutting a Single Sheet: Real Firmware vs. Warped Plate, Tipped Slugs, and 350 IPM Corners"
date: 2026-12-17
slug: closed-loop-verification-hardware-thc-rust-simulator-telemetry-replay
description: "How we test unmodified STM32 hardware THC firmware at 10 kHz against warped steel, tipped slugs, 350 IPM shop-floor replays, and automated STL torture tests."
tags: [hardware, thc, verification, rust, simulation, stl, plasma]
author: "Raphael Randschau"
image: /blog/assets/thc-closed-loop-sil-og.png
cta_kicker: "SMART Z-AXIS HARDWARE THC v2"
cta_title: "Height control crash-tested in simulation before it hits your table"
cta_text: "The real firmware runs against warped sheet, tipped slugs, and 350 IPM shop captures. Get notified when Batch 1 opens, no deposit."
---

Testing plasma Torch Height Controller (THC) firmware strictly on real steel is slow, loud, and brutally expensive. A single corner-exit bug at `350 IPM (148 mm/s)` on buckled thin-gauge sheet lasts `150 milliseconds`, blows out the arc, scars a `$12` shield cap (or ruins a `$55` cartridge), and leaves you staring at a burned scrap coupon wondering what happened inside the microcontroller.

On the other hand, traditional software unit tests that feed a mock `133.0 V` sine wave into a desktop prototype miss almost every failure mode that actually kills consumables on a shop floor: tens of milliseconds of power-supply filter lag, thin-sheet pierce-crater blowouts, `1 ms` CNC servo step bursts, concurrent RS-485 Modbus polling, and Flash parameter overrides.

To ship deterministic, crash-free firmware for the [RotaryCAM Smart Z-Axis Hardware THC v2](../../plasma-thc.html), we built a **closed-loop 10 kHz Software-in-the-Loop (SIL) verification stack** that compiles the **exact unmodified production STM32 C firmware** natively inside a Rust plasma-physics simulator, replays real `350 IPM` shop-floor table captures back through it, and runs an automated torture-test falsifier to hunt down worst-case crashes before a single line of firmware is released.

![Three-panel overview of closed-loop 10 kHz THC verification: unmodified STM32 C firmware compiled into the Rust SIL harness, live 350 IPM shop-floor capture replay with Nelder-Mead plant calibration, and 96-cell QD-STL CMA-ME adversarial falsification archive.](../assets/thc-closed-loop-sil-overview.png "Closed-loop 10 kHz hardware THC verification pipeline (click to zoom). Left: unmodified STM32 C firmware runs natively at 10,000 Hz against a Rust plasma plant through a cycle-accurate peripheral shim. Center: real 350 IPM bent-steel captures replay directly through the compiled C firmware to score Sim-to-Real conformance and calibrate plant parameters. Right: a 96-cell CMA-ME archive searches a high-dimensional adversarial parameter space against 7 quantitative Signal Temporal Logic safety formulas.")

## 1. Compiling the Real Unmodified C Firmware at 10,000 Hz

The biggest trap in embedded control simulation is **model drift**: simulating a simplified Python or MATLAB replica of your controller, then hand-porting it to C and hoping the fixed-point math, timer wraps, and state transitions behave the same way.

Our verification harness eliminates model drift completely. It compiles the **exact production C firmware** (control loop, RS-485 Modbus stack, and OTA bootstub) natively on macOS and Linux against a cycle-accurate peripheral shim, and links it directly into a Rust closed-loop simulator running at **`10,000 Hz (100 µs/tick)`**.

The peripheral shim reproduces the actual STM32G431 hardware timing that causes real-world shop bugs:

- **Oversampled hardware-triggered ADC + linear-phase FIR decimation:** Places deep spectral nulls across plasma-inverter and servo-drive PWM switching bands so high-frequency switching noise is stripped out before it can trick the Z axis, paired with a **microsecond-scale hardware analog watchdog** for instant OCV/flameout trip.
- **Exact `[0..99] µs` sub-tick step-edge timestamps:** Models `1 ms` CNC servo step-burst clustering (matching real CSMIO/IP-M and LinuxCNC Mesa motion-frame timing) plus direction-reversal interrupt storm guards.
- **Concurrent RS-485 Modbus traffic and framing-error fuzzing:** Injects live telemetry polling, wire corruption, and multi-millisecond background-loop starvation while the `10 kHz` timer interrupts keep preempting cleanly underneath.

## 2. A Physics-Calibrated Plasma Plant Across 198 Closed-Loop Runs

Driving unmodified firmware only helps if the virtual plasma arc behaves like real molten steel. A real plasma arc is never a smooth DC voltage: the arc root constantly jumps along the cut face while turbulent shop-air fluctuations and mill-scale spatter create erratic voltage spikes. Our Rust plant model is calibrated directly against real Hypertherm Powermax table logs and simulates the full cut lifecycle at `10 kHz`:

- **Nonlinear standoff voltage curve:** Models consumable-dependent arc sensitivity (`V/mm` from standard mechanized tips up to high-gradient FineCut / thin-gauge arcs), high-standoff air-entrainment stiffening, near-contact double-arcing pulses, elastic sheet deflection, and breakaway-mount tilt voltage inversion after nozzle contact.
- **Realistic arc noise & front-end filtering:** Models turbulent shop-air fluctuations, mill-scale spatter spikes, and high-frequency arc-root jumping along the cut front (anodic-restrike sawtooth, multi-band [Ornstein-Uhlenbeck](https://en.wikipedia.org/wiki/Ornstein%E2%80%93Uhlenbeck_process) noise, and stochastic spatter micro-glitches) through the board's matched analog anti-aliasing RC front-end.
- **Full cut transients, CAM handoffs & 4-axis rotary tubes:** Simulates high-voltage OCV strike, pilot-arc transfer, keyhole punch-through, asymmetric corner kerf lag (`τ_decel > τ_accel`), tipped-up slugs triggering physical ohmic contact, pre-cut kerf voids, 2D triangulated bent steel sheets, and live mid-cut Feedrate Overrides or motion-synced `M62`/`M63` THC handoffs from [RotaryCAM](../../) G-code. For 4-axis tube shops, the simulator also drives a full **34-cut `1" x 1" x 16 ga` (`25.4 x 1.65 mm`) square HSS rotary tube program** (`1/8 in / 3.175 mm` outer corner radius, plus chuck runout and tube bow) at `10 kHz` so rotary corner roll-overs are verified before cutting a single stick.
- **Realistic Z actuators:** Distinct machine profiles spanning fast ClearPath servos (low-millisecond lag, `295 IPM / 125 mm/s` retract) to higher-lag stock steppers, mechanical backlash deadband, and drive transport dead-time.

Every firmware change runs through **66 multi-machine closed-loop scenarios across 3 feature-flag passes = 198 full 10 kHz cut simulations** (default production flags, full v2.1 feature stack, and experimental next-gen stack), plus firmware unit tests, OTA bootstub fault-injection tests, and randomized cold-boot Monte Carlo fuzzing.

## 3. Live Shop-Floor Telemetry Replays & Nelder-Mead Plant Calibration

Simulation alone is never the final judge. Whenever we cut real steel on our FastCut Elite test table (Hypertherm Powermax85 SYNC, ClearPath SD Z servo, `350 IPM / 148 mm/s` on steeply bent thin-gauge sheet), we record multi-variable hardware telemetry captures directly from the STM32 board. Our growing shop-floor capture corpus spans kerf crossings, steep `28°` climbs, `62 mm (2.44 in)` Z-travel bent squares, and `151 mm (5.94 in)` total-travel steep zig-zags.

Two tools close the loop between the real plasma table and the simulator:

1. **Deterministic Sim-to-Real Replay:** Feeds recorded arc voltage, `X/Y/Z/A` host steps, `ARC OK`, `THC_ENA`, and ohmic contact signals directly into the compiled C firmware at `10 kHz`, scoring **state-machine match percentage**, **Z velocity RMSE and correlation**, and **Z offset RMSE** against what the physical PCB did on the table.
2. **Nelder-Mead Plant System Identification:** Runs a deterministic [Nelder-Mead simplex optimizer](https://en.wikipedia.org/wiki/Nelder%E2%80%93Mead_method) (Nelder & Mead, 1965) over any field log to estimate the real table's physical arc sensitivity (`E_0` in `V/mm`), nominal voltage (`V_nom`), corner slowdown gain (`K_slow`), arc thermal lag (`τ_arc`), Z actuator lag, plasma jitter floor, and inferred plate warp, emitting ready-to-run simulator flags.

### Real Shop-Floor Bugs Caught by Captures and Locked Into CI

Replaying live `350 IPM` captures caught subtle physical interactions that synthetic flat-plate tests would never have imagined:

- **Corner-exit false anti-dive latch on `26°` bent squares:** On a steep bent `2 in x 2 in (50 x 50 mm)` square at `350 IPM`, host-CNC velocity-only lockouts fail because the gantry *must* accelerate out of the corner right as the plate drops away. In an early capture, rapid re-acceleration out of Corner #1 (`+4,975 mm/s²`) tripped derivative anti-dive and pinned downward Z for `465 ms` until a `223 V` flameout. After reproducing it in replay and fixing the corner-exit blanking, the very next live shop run tracked **`62 mm (2.44 in)` of total Z travel (`29.9 mm` up, `32.1 mm` down) in `1.45 seconds` at `350 IPM` with `0 ms` false anti-dive**.
- **Cross-cut spatial kerf-map reset & Hybrid Sampled Arc Voltage (`HYBRID_SAV`) A/B regression:** Beyond our [active corner and hole tracking](../active-corner-and-small-hole-tracking-in-hardware-thc/), our upcoming v2.1 firmware (queued as a free OTA update for all Hardware THC v2 boards once field validation wraps) passively reconstructs cut-kerf geometry in RAM from `X/Y` step pulses to pre-arm void-crossing protection whenever the torch approaches an existing kerf, requiring zero CAM hints. A live A/B capture comparing experimental v2.1 flags ON vs. OFF across consecutive `350 IPM` bent rectangles exposed two compounding edge cases: steep downhill starts fell outside the `HYBRID_SAV` validation window and reverted to a lower preset voltage target, while un-cleared segments in the spatial kerf map from the prior coupon false-confirmed on a small downhill voltage rise, holding downward Z for `33.5%` of active tracking and tripling voltage RMS error. Scoping kerf-map invalidation cleanly across cut/reference boundaries and widening slope-aware `HYBRID_SAV` lock resolved both issues and became permanent scenarios in our 66-scenario SIL regression suite.

### Interactive 4-Channel Hardware Oscilloscope (Real FastCut Elite Captures)

Toggle between the unedited `BEFORE` capture (corner-exit false anti-dive pinning Z for `465 ms` until `223 V` flameout) and the `AFTER` capture (`62 mm / 2.44 in` of total Z travel at `350 IPM` with `0 ms` false anti-dive). Hover to inspect exact millisecond telemetry across all four STM32 channels, or drag horizontally to box-zoom into the corner transition:

<div id="thc-scope-demo" class="thc-scope-demo" data-src="../assets/thc-oscilloscope-data.json"></div>
<script src="../assets/thc-oscilloscope-demo.js" defer></script>

## 4. Automated Torture Testing: Hunting Worst-Case Crashes with STL & CMA-ME

Human engineers are biased: we write regression tests for the bugs we *already* know about. To find the bugs we have *not* thought of yet, our simulator runs an **automated evolutionary torture tester** that actively tries to invent the nastiest combination of plate warp, stepper lag, backlash, kerf crossings, and noise that can crash the torch.

Under the hood, every simulated cut is graded by **7 continuous quantitative [Signal Temporal Logic (STL)](https://en.wikipedia.org/wiki/Temporal_logic) safety formulas** (Maler & Nickovic, 2004; Donzé & Maler, 2010), where `h(t)` is **true physical nozzle-to-sheet clearance** (around a nominal `1.5 mm / 0.060 in` cut height), positive robustness (`ρ > 0`) measures physical safety margin in millimeters or milliseconds, and negative robustness (`ρ < 0`) flags a broken spec:

| Safety Property | Quantitative STL Formula | What It Protects On Your Table |
| --- | --- | --- |
| **Minimum Clearance** | `G(h(t) >= 0.25 mm)` (`0.010 in`) | Never lets the nozzle graze the plate |
| **Max Arc Stretch** | `G(h(t) <= 6.50 mm)` (`0.256 in`) | Prevents runaway upward climb & arc flameout |
| **Tracking Accuracy** | `RMS(h_err) <= 1.25 mm` (`0.049 in`) | Keeps bevel angle tight across warped sheet |
| **Corner / Kerf Dive** | `G((Corner OR AntiDive) -> G_{0..T_post}(h >= 0.45 mm))` (`0.018 in`) | Blocks delayed plunges out of corners and kerfs |
| **Ohmic Escape Recovery** | `G(OhmicEscape -> F_{0..T_escape}(h >= 0.80 mm))` (`0.031 in`) | Guarantees rapid upward clearance off tipped slugs |
| **Anti-Deadlock** | `G(high_deadlock <= T_deadlock)` | Prevents Z from getting stuck high after a blowout |
| **Zero Hard Faults** | No NaN/Inf, dir-setup violation, or timer stall | Protects hardware timing and stepper/servo drives |

Instead of collapsing onto one single failure mode, our falsifier searches a **high-dimensional adversarial parameter space** using **Quality-Diversity [CMA-ME](https://en.wikipedia.org/wiki/CMA-ES)** (Fontaine et al., 2020; Hansen & Ostermeier, 2001) alongside full-covariance CMA-ES and [Differential Evolution](https://en.wikipedia.org/wiki/Differential_evolution). That illuminates *distinct* families of near-misses across low-lag servos, high-lag steppers, tight corners, and ohmic slug strikes so we can harden every corner of the operating envelope before flashing a single customer board.

<details class="blog-details">
<summary>Under the hood: 96-cell QD-STL archive, passive spatial kerf mapping, and clean-room architecture</summary>

The entire verification stack (the 10 kHz Rust plasma plant, cycle-accurate C peripheral shim, STL robustness monitor, Nelder-Mead plant calibrator, and CMA-ME / CMA-ES / DE falsifiers) is an independent, clean-room implementation written from scratch based on the published algorithms cited below:

<ol>
<li><strong>96-cell implication-lattice archive &amp; smooth masked routing (<code>softmin</code>):</strong> Standard STL takes a hard <code>min</code> across all 7 clauses, which masks gradient information from secondary clauses once a single constraint dominates. Inside each CMA-ME emitter, a smooth Log-Sum-Exp <code>softmin</code> focuses mutation pressure on a target clause while partitioning elites across a <code>96-cell</code> behavioral and implication-lattice archive.</li>
<li><strong>Deterministic replay verification:</strong> Every falsified genome logs its adversarial parameter vector and PRNG seed, writes a JSON report and 4-panel interactive HTML/SVG oscilloscope trace, and replays deterministically through the exact same compiled C firmware so any discovered counterexample becomes a permanent CI regression test in minutes.</li>
<li><strong>Virtual RS-485 TCP bridge:</strong> The simulator also exposes a live virtual Modbus TCP bridge backed by the compiled C firmware (plus an optional simulated Hypertherm SYNC power supply), letting our desktop diagnostic CLI and CNC macros test against real firmware responses without even plugging in a PCB.</li>
<li><strong>Passive Step/Dir spatial kerf-history map &amp; two-factor void gating (v2.1 OTA):</strong> Conventional THCs either rely on voltage-rate (<code>dV/dt</code>) spikes alone (which false-trip on steep downhill warp or air turbulence) or require CAM/CNC lookahead macros to flag kerf crossings. Inside the v2.1 STM32 firmware, the THC passively integrates tapped <code>X/Y</code> (and 4-axis <code>A</code> surface) step pulses while <code>ARC OK</code> is active into a bounded fixed-RAM spatial kerf map (supporting both per-cut lead-in/overburn self-intersection scope and multi-cut sheet-kerf scope invalidated on unreferenced jogs, homing, or coordinate resets). At run time, the controller queries whether the live or velocity-projected torch position <code>p(t) + v(t) * dt_look</code> enters a kerf-width halo of prior cut segments, excluding the contiguous trailing arc-length tail immediately behind the torch. Rather than blindly freezing Z on geometry alone, spatial proximity <em>pre-arms</em> void protection (lowering electrical confirmation thresholds) and latches downward Z hold / <a href="../active-corner-and-small-hole-tracking-in-hardware-thc/">CBF high-water floor protection</a> only when corroborated by a positive voltage-error or <code>dV/dt</code> void signature, keeping <code>100%</code> upward Z collision escape live across warped steel. On sloped pierces, <code>HYBRID_SAV</code> bounds live sampled arc voltage against nominal cut-chart targets so uphill/downhill starts cannot corrupt the baseline voltage reference.</li>
</ol>

</details>

## Why This Matters When You Hit Cycle Start

A plasma THC lives on the harshest, loudest axis in a fabrication shop: `150+ V` arcs, high-frequency noise, flying dross, and buckled sheet metal moving at `350 IPM`. Compiling the real production C firmware into a `10 kHz` closed-loop simulator, validating it against real shop-floor cuts, and letting an automated CMA-ME torture tester try to break it `24/7` means **firmware regressions get caught on a developer laptop instead of on your `$400` sheet of stainless**.

For the open-hardware mechanical and ClearPath servo testbed architecture, see the [6m 4-axis rotary CNC plasma build guide and BOM](../../build-guide.html).

## References

1. **Maler, O., & Nickovic, D. (2004).** *Monitoring Temporal Properties of Continuous Signals.* Formal Techniques, Modelling and Analysis of Timed and Fault-Tolerant Systems (FORMATS/FTRTFT 2004), LNCS 3253, pp. 152-166. [DOI: 10.1007/978-3-540-30206-3_12](https://doi.org/10.1007/978-3-540-30206-3_12)
2. **Donzé, A., & Maler, O. (2010).** *Robust Satisfaction of Temporal Logic over Real-Valued Signals.* Formal Modeling and Analysis of Timed Systems (FORMATS 2010), LNCS 6246, pp. 92-106. [DOI: 10.1007/978-3-642-15297-9_9](https://doi.org/10.1007/978-3-642-15297-9_9)
3. **Fontaine, M. C., Togelius, J., Nikolaidis, S., & Hoover, A. K. (2020).** *Covariance Matrix Adaptation for the Rapid Illumination of Behavior Space (CMA-ME).* Proceedings of the 2020 Genetic and Evolutionary Computation Conference (GECCO 2020), pp. 94-102. [DOI: 10.1145/3377930.3390232](https://doi.org/10.1145/3377930.3390232)
4. **Hansen, N., & Ostermeier, A. (2001).** *Completely Derandomized Self-Adaptation in Evolution Strategies.* Evolutionary Computation, 9(2), 159-195. [DOI: 10.1162/106365601750190398](https://doi.org/10.1162/106365601750190398)
5. **Nelder, J. A., & Mead, R. (1965).** *A Simplex Method for Function Minimization.* The Computer Journal, 7(4), 308-313. [DOI: 10.1093/comjnl/7.4.308](https://doi.org/10.1093/comjnl/7.4.308)
