---
title: "Keeping THC Live Through Tight Corners and Small Bolt Holes (No Blind Corner Freeze)"
date: 2026-12-16
slug: active-corner-and-small-hole-tracking-in-hardware-thc
description: "Stop CNC plasma THC corner and bolt-hole diving without blind 80% Z-freezes: 10 kHz thermal-kerf VEL_FF, 1.0 mm chord hole detection, and a 0.40 mm 1D CBF floor."
tags: [hardware, thc, plasma, control-theory, cbf, corners, holes]
author: "Raphael Randschau"
image: /blog/assets/active-corner-hole-thc-og.png
cta_kicker: "SMART Z-AXIS HARDWARE THC v2"
cta_title: "Keep height control live through corners and 1/2 in bolt holes"
cta_text: "10 kHz tracking spots small holes from your step pulses, no CAM macros. Get notified when Batch 1 boards open, no deposit."
---

Every CNC plasma operator knows the standard rule for tight corners and small bolt holes: **turn the THC off**. Conventional controllers either hard-freeze Z the moment your gantry slows below `80%` of cut speed, or rely on CAM to emit motion-synced THC lock macros (such as `M62`/`M63`, `M10`/`M11`, or `M666`) before every `1/2 in (12.7 mm)` bolt hole.

On dead-flat `1/4 in (6.35 mm)` plate, freezing Z works fine. On warped `14 ga` or `16 ga` sheet metal, heat-bowed stainless, or a `250 to 350 IPM (106 to 148 mm/s)` nest of `2 in (50 mm)` brackets (as well as buckled `22 to 24 ga` HVAC duct sheets), **blindly freezing Z turns your THC into a passenger right when the sheet slopes up into the nozzle**. If the sheet rises `1.5 mm (0.060 in)` across a corner or a `1/2 in` bolt hole while Z is locked, your shield cap drags straight into the steel and trips your breakaway mount.

In the [RotaryCAM Smart Z-Axis Hardware THC v2](../../plasma-thc.html), we replaced the binary `80%` corner freeze with a **5-part active tracking architecture** that runs at `10,000 Hz (100 µs)` on the STM32G431 microcontroller. Instead of giving up whenever the gantry slows down or orbits a bolt hole, the controller predicts the kerf-widening voltage rise ahead of Z motor lag, auto-detects small holes directly from `X/Y` step pulses (after a one-time `steps/mm` board setup, with zero CAM macros or post-processor edits), and keeps **100% upward collision escape live at all times** while enforcing a smooth, jerk-bounded downward floor.

![Three-panel overview of active corner and small-hole THC tracking: corner braking VEL_FF cancellation, 1.0 mm chord curvature bolt-hole detection, and 1D Control Barrier Function high-water floor on warped steel.](../assets/active-corner-hole-thc-overview.png "Active corner and small-hole THC architecture (click to zoom). Left: 1 µs step-edge jerk lookahead advances asymmetric thermal-kerf VEL_FF ahead of Z actuator lag so kerf-widening arc voltage cancels to ~0 V. Center: 1.0 mm arc-length chords auto-detect R < 8 mm bolt holes without CAM macros while rejecting G64 rounded corners. Right: a closed-form 1D Control Barrier Function keeps 100% upward tracking live on warped sheet while smoothly braking downward motion at a ratcheting 0.40 mm high-water floor.")

## Why Naive THCs Dive Into Corners and Bolt Holes

When your gantry decelerates into a `90°` corner or drops to `60%` feedrate around a `1/2 in (12.7 mm)` bolt hole, the plasma arc dwells longer over the same strip of steel. As documented in classic plasma arc cutting physics (Nemchinsky & Severance, 2006), slower travel widens the molten kerf and stretches the arc attachment point further down the cut front.

To a naive voltage-only THC, that `+6 to +14 V` kerf-widening voltage rise looks identical to the torch floating `1.5 to 3.0 mm (0.060 to 0.120 in)` too high above the plate. The THC reacts by driving the Z axis straight down into the puddle right at the corner apex, scarring the edge, ruining the nozzle, or welding molten dross to the shield cap.

Standard controllers solve that dive with a sledgehammer: lock Z completely whenever speed drops below `80%` (or whenever CAM asserts `THC_OFF`). That prevents the dive, **at the cost of going blind to plate warp** for every single corner and hole on the sheet.

## How Active No-Lock Tracking Works

Because our v2 hardware board passively taps the CNC's `X`, `Y`, and `A` Step/Dir wires (`~40 ns` hardware pass-through), once you enter your machine's `steps/mm` and Z dynamic limits during initial board setup, it sees exact path kinematics at the microsecond level without needing a single G-code macro or controller plugin. Five tightly coupled mechanisms turn that step stream into live, dive-free tracking:

### 1. Sub-Microsecond Step-Edge Velocity & `t_apex` Jerk Lookahead

Counting step pulses in fixed `1 ms` buckets creates coarse stair-step velocity quantization right when you need smooth corner detection. Instead, the board combines pulse counting with `1 µs` hardware timer capture of exact inter-pulse intervals using the classic **M/T digital speed method** (Ohmae et al., 1982).

That clean tangential velocity feeds a **delay-compensated 3-state tangential jerk observer** tuned to separate CNC S-curve braking from step-timing jitter. Rather than waiting until speed has already collapsed below `80%`, the observer detects braking onset **`40 to 100 ms` upstream of the corner apex** while the torch is still moving above `90%` of cruise speed, computing a live analytical time-to-apex (`t_apex`).

### 2. Asymmetric Thermal-Kerf Velocity Feedforward (`VEL_FF`) + Online LMS Learner

Once braking begins, the firmware does not freeze Z. It **shifts the target arc voltage upward** to match the exact kerf-widening voltage the plasma arc is about to produce:

- **Differential anchor at Sampled Arc Voltage (`V_sav`):** Every cut anchors feedforward differentially against the exact speed present when `V_sav` locked. If a cut starts directly inside a reduced-speed bolt hole, the controller never double-counts the slowdown voltage rise.
- **Asymmetric thermal-kerf lag (`τ_decel > τ_accel`):** Molten kerf pools widen more slowly during deceleration than they narrow back down during re-acceleration. Passing the speed ratio through an asymmetric first-order thermal filter (with time constants `τ_decel > τ_accel` on the order of tens of milliseconds) keeps the predicted voltage in phase with the real puddle on both corner entry and exit.
- **Actuator-lag lead via `t_apex`:** Because real Z actuators and voltage-divider RC filters have physical response lag (`L_z`), the controller advances the feedforward speed ratio along the confirmed braking trajectory by a bounded fraction of calibrated `L_z` (capped by `t_apex`) so the voltage target shifts *before* the Z motor can start a false downward plunge.
- **Zero-tuning physics prior + gated Online NLMS refinement:** Every cut starts immediately with a sheath-fall-normalized gain prior `K_prior` scaled from `V_sav`. Then, during confirmed mid-speed slowdowns where thermal lag has settled, Z is quasi-stationary, and no kerf anti-dive is active, a lag-blanked `1 kHz` normalized [Least Mean Squares (LMS)](https://en.wikipedia.org/wiki/Least_mean_squares_filter) filter (Widrow & Hoff, 1960; Haykin, 2014) gently adapts `K_slow` within a bounded window around `K_prior` to match your exact steel alloy, gas mix, and consumable wear.

### 3. Progressive Corner Apex Taper (`50% -> 35%`) & Turn Slope Damping (`ACCEL_KI_DAMP`)

With `VEL_FF` cancelling the kerf voltage rise across `100%` down to `50%` of cruise speed, downward Z tracking stays **100% live** through gentle sweeps, gradual slowdowns, and pre-corner ramps. Only as speed approaches the true corner apex does downward authority progressively taper:

| Path Speed Regime | Downward Z Authority | Upward Z Collision Escape |
| --- | --- | --- |
| **`100% -> 50%` cruise** | `100%` live (pre-tapered smoothly along `t_apex` near hard stops) | `100%` live |
| **`50% -> 35%` cruise** | Linear progressive taper from `100%` down to `0%` | `100%` live |
| **`< 35%` cruise or `< 6 IPM (2.5 mm/s)`** | `0%` (apex hold; slope memory reset) | `100%` live |

To stop uphill slope memory from winding up during braking transients or flinging the torch upward after turning a corner, acceleration-damped slope tracking (`ACCEL_KI_DAMP`) damps integral windup during deceleration, multiplies slope memory by `cos(Δθ)` across every `1.0 mm (0.039 in)` turn chord, and resets it immediately on `180°` hairpin reversals (detected within a sub-millimeter window of the apex).

### 4. Corner-Proof `1.0 mm` Chord Curvature Small-Hole Clamp

Small bolt holes present two distinct physical traps: continuous slug preheating as the torch orbits a tight circle, and a sharp **discontinuous end-of-hole void spike** during lead-out and overburn when the arc crosses the pierce blowhole and lead-in kerf right as the slug tips or drops. You should not need a special CAM post-processor just to keep your torch from diving on `1/2 in` holes.

While tracking flat-sheet `X/Y` motion, the hardware THC accumulates step displacements into **`1.0 mm (0.039 in)` arc-length chords** and computes the signed turn `sin(Δθ)` between consecutive unit tangents. (On 4-axis rotary tube cuts, any active `A`-axis step pulse cleanly resets the flat-sheet chord accumulator so unrelated tube faces never correlate, while `A`-axis motion feeds rotary profile cam tracking and optional rotary `VEL_FF`.) Three consecutive same-sign chords latch small-hole protection in roughly `34 ms` on a `1/2 in` hole at `210 IPM`, **strictly gated against corner freeze and high tangential braking/re-acceleration** so `G64` blended `90°` square corners never false-trigger hole mode:

- **Band 1 (Medium Holes, `R = 8 to 12.5 mm` / `D = 0.63 to 1.00 in`):** `0.08 < |sin(Δθ)| <= 0.125` during reduced-speed hole cruise. Caps downward Z slew rate to **`20%`** while keeping `100%` upward tracking live.
- **Band 2 (Tight Bolt Holes, `R < 8 mm` / `D < 0.63 in`):** `|sin(Δθ)| > 0.125` unconditionally, even if the hole is the very first cut on the sheet. Because our hardware `V_sav` sampling locks cleanly in `~100 ms` after pierce-exit (well inside the first quarter-orbit, or immediately seeded from your cut-chart preset voltage in Hybrid/Target mode), protection is already active well before the `~396 ms` `360°` bore finishes. Band 2 caps downward Z slew rate to **`20%`** AND activates a **ratcheting `0.40 mm (0.016 in)` downward drop allowance below the hole's Z high-water mark** (leaving `~1.10 mm` of physical nozzle clearance from a `1.50 mm` cut height). Whenever the torch climbs a rising warp inside the hole, the high-water mark ratchets up with it; when the arc crosses the pierce blowhole and lead-in kerf during overburn, the `0.40 mm` high-water floor and `10 kHz` `dV/dt` anti-dive arrest the void-crossing dive cleanly.
- **Harmless on CAD relief fillets & instant straight exit:** Even if a wide `4 to 7 mm` CAD corner fillet traverses its mid-arc at steady centripetal speed and briefly latches Band 2, upward escape stays `100%` live, and a single straight `1.0 mm` chord (using hysteretic curvature release below Band 1) or two low-curvature chords release hole mode immediately upon exiting onto a straight wall.

**What about `1/2 in` to `1 in` (`12.7 to 25.4 mm`) thick plate?** Because the board reads live `X/Y` step speed directly, it separates slow heavy-plate cuts from thin-gauge sheet automatically with zero operator switches. Keeping the motion floor down at `6 IPM (2.5 mm/s)` (with isolated single-pulse EMI rejection on the M/T speed tracker so stationary pierces stay immune) keeps active hole tracking and spatial kerf protection live even on `3/4 in` and `1 in` bolt holes cut at `60%` speed. Sustained constant-curvature arcs on `5/8 in` to `1 in` (`16 to 25.4 mm`) bolt holes automatically promote onto the `0.40 mm` high-water floor even when cut first before the outer perimeter. Finally, whenever learned cruise speed falls in the heavy-plate regime, the firmware pairs fast `dV/dt` anti-dive with a macroscopic slow-speed kerf guard that averages out `50 to 500 Hz` thick-plate restrike ripple while catching the slower `50 to 250 V/s` self-kerf voltage ramps that slip underneath thin-sheet derivative thresholds.

### 5. Closed-Form 1D Backup-S-Curve Control Barrier Function (CBF)

Simply clamping Z position at the `0.40 mm` high-water floor causes harsh velocity step cliffs and stepper/servo fault alarms if Z is moving downward when it hits the boundary. Instead, both the tight-hole high-water floor and the lag-compensating voltage plate-clearance barrier are enforced by a **closed-form 1D [Control Barrier Function (CBF)](https://en.wikipedia.org/wiki/Control_barrier_function)** safety filter (Ames et al., 2019).

At every `100 µs` tick, the CBF computes the exact maximum safe downward velocity that can still brake smoothly to zero under the machine's physical acceleration (`A_max`) and jerk (`J_max`) limits before crossing the `0.40 mm` hole floor or the plate surface. The result is silky, jerk-bounded deceleration straight onto the safety floor with zero overshoot and zero mode-switching chatter.

<details class="blog-details">
<summary>Under the hood: VEL_FF lookup curve, normalized LMS update, and 1D backup-S-curve CBF math</summary>

RotaryCAM's hardware THC firmware is an independent, clean-room C implementation written from scratch for the STM32G431 based on the published control-theory and plasma-physics principles cited below. Every equation runs in single-precision hardware FPU math inside the 10 kHz control loop:

<ol>
<li><strong>Power-law kerf-widening curve &amp; differential feedforward:</strong> Speed-dependent kerf-widening voltage rise is modeled by a convex power law <code>phi(r_v) = (1 - r_v)^p</code> (<code>p &gt; 1</code>) tabulated in flash across normalized speed ratio <code>r_v</code> down to the apex-hold threshold (0 bytes of RAM). Subtracting the fixed electrode/anode sheath fall voltage <code>V_fall</code> yields a zero-tuning gain prior <code>K_prior = k_v * max(V_sav - V_fall, V_min)</code>. Advancing the asymmetric thermal-lagged speed ratio <code>r_eff</code> (<code>tau_decel &gt; tau_accel</code>) by <code>lead_s = min(alpha * L_z, t_lead_max, beta * t_apex)</code> (<code>0 &lt; alpha, beta &lt; 1</code>) to <code>r_ff</code> produces net feedforward shift <code>dV_net = blend * K_active * (phi(r_ff) - phi(r_sav))</code>, asymmetrically clamped to <code>[dV_min, dV_max]</code> and blended in above a minimum cruise-speed floor. <code>K_prior</code> is tuned conservatively below raw static kerf rise so feedforward never over-shifts target voltage upward into arc-out, leaving <code>APEX_TAPER</code> to guard the final <code>&lt;50%</code> apex zone.</li>
<li><strong>Lag-blanked normalized LMS update for <code>K_slow</code>:</strong> Referenced to a steady-cruise entry baseline (bounded voltage error and Z velocity) and gated on settled lag <code>max(t_settle, L_z)</code> within a mid-slowdown speed band while Z is quasi-stationary (<code>|Delta Z| &lt;= eps_z</code>) and free of recent anti-dive trips, the 1 kHz learner computes gated residual <code>e_res = (V_now - V_entry) - K_slow * phi(r_eff)</code> and updates <code>K_new = K_slow + (mu * phi * e_res) / (phi^2 + eps)</code>, clamped to <code>[c_min, c_max] * K_prior</code>.</li>
<li><strong>Closed-form 1D backup-S-curve CBF:</strong> Given net downward stopping clearance <code>d_rem</code> (after subtracting current accel-reversal margin and discrete pipeline lead) above a safety floor moving at <code>v_floor</code>, define the jerk-ramp velocity offset <code>v_j = A_max^2 / (2 * J_max)</code>. The maximum safe downward velocity is <code>v_safe = v_floor + sqrt(v_j^2 + 2 * A_max * d_rem) - v_j</code>. This closed form is exact in the trapezoidal braking regime and conservatively lower-bounds the cubic jerk-triangle stopping curve all the way to <code>d_rem = 0</code> without mode-switching cliffs. An optional online adaptive conformal quantile margin (Gibbs &amp; Cand&egrave;s, 2021) expands plate-clearance protection on noisy or heavily warped sheets.</li>
</ol>

</details>

## What This Changes on Your Shop Floor

All five active tracking bits (`VEL_FF`, `APEX_TAPER`, `HOLE_CLAMP`, `ONLINE_KSLOW`, and `ACCEL_KI_DAMP`, default bitmask `0x001F`) ship **enabled by default** alongside the **always-on 1D CBF safety filter** on every RotaryCAM Smart Z-Axis Hardware THC v2. On our FastCut Elite test table, that architecture tracked **`62 mm (2.44 in)` of total Z travel (`29.9 mm` up, `32.1 mm` down) across steeply bent `2 in x 2 in` squares in `1.45 seconds` at `350 IPM`** with zero corner-exit false anti-dive trips.

- **Industrial-grade dive immunity on standard retrofits:** Works out of the box with any G-code post-processor ([RotaryCAM](../../), SheetCam, Fusion 360, ProNest) on Mach3, Mach4, LinuxCNC, SimCNC, MASSO, UCCNC, Acorn, and grblHAL without a `$50,000+` integrated OEM console.
- **Survives warped thin-gauge nests:** Cut `2 in` brackets and `1/2 in` bolt holes on buckled `14 ga` or `16 ga` sheet (and `22 to 24 ga` duct nests) at `250 to 350 IPM` without locked Z slamming into rising sheet crests.
- **Built-in compatibility with SmartCAM:** When paired with [RotaryCAM's SmartCAM](../../docs/tutorial-smart-cam.html), standard controller THCs still receive clean motion-synced hole-lock outputs, while Hardware THC v2 tables can leave active hole tracking enabled right through the bore.
- **Pairs with isolated ohmic sensing:** Combine active in-cut Z tracking with the [RotaryCAM Industrial Plasma Ohmic Sensor](../../hardware-ohmic.html) for 5 kVrms-isolated initial height sensing and 100 V mill-scale fritting.

> **Continue the series:** Read [Part 2 on the RotaryCAM Blog](../closed-loop-verification-hardware-thc-rust-simulator-telemetry-replay/) to see how we compile the exact unmodified STM32 C firmware into a 10 kHz Rust simulator, replay real `350 IPM` shop-floor captures, and hunt edge cases with 96-cell Signal Temporal Logic falsification.

## References

1. **Ames, A. D., Coogan, S., Egerstedt, M., Notomista, G., Sreenath, K., & Tabuada, P. (2019).** *Control Barrier Functions: Theory and Applications.* 18th European Control Conference (ECC 2019), Naples, Italy, pp. 3420-3431. [DOI: 10.23919/ECC.2019.8796030](https://doi.org/10.23919/ECC.2019.8796030)
2. **Nemchinsky, V. A., & Severance, W. S. (2006).** *What we know and what we do not know about plasma arc cutting.* Journal of Physics D: Applied Physics, 39(22), R423-R438. [DOI: 10.1088/0022-3727/39/22/R01](https://doi.org/10.1088/0022-3727/39/22/R01)
3. **Ohmae, T., Matsuda, T., Kamiyama, K., & Tachikawa, M. (1982).** *A Microprocessor-Controlled High-Accuracy Wide-Range Speed Regulator for Motor Drives.* IEEE Transactions on Industrial Electronics, IE-29(3), 207-211. [DOI: 10.1109/TIE.1982.356665](https://doi.org/10.1109/TIE.1982.356665)
4. **Widrow, B., & Hoff, M. E. (1960).** *Adaptive Switching Circuits.* IRE WESCON Convention Record, Part 4, pp. 96-104; and **Haykin, S. (2014).** *Adaptive Filter Theory* (5th ed.), Pearson.
5. **Gibbs, I., & Candès, E. (2021).** *Adaptive Conformal Inference Under Distribution Shift.* Advances in Neural Information Processing Systems (NeurIPS 2021), 34, 1660-1672.
