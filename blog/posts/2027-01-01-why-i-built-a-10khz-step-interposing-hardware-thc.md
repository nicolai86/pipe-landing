---
title: "Why I Built a 10 kHz Step-Interposing Hardware THC (And What Hypertherm's Patent Expiry Unlocked)"
date: 2027-01-01
slug: why-i-built-a-10khz-step-interposing-hardware-thc
description: "Why buffered CNC plasma THCs lag on warped plate, what Hypertherm's expired US 5,866,872 patent unlocked for small shops, and how an inline 10,000 Hz Step/Dir interposer stays synced with your DRO."
tags: [hardware, thc, plasma, electronics, step-interposing, cnc]
author: "Raphael Randschau"
image: /blog/assets/step-interposing-thc-og.png
cta_kicker: "SMART Z-AXIS HARDWARE THC v2"
cta_title: "Put 10 kHz height control inline on your Step/Dir table"
cta_text: "It sits between your controller and Z driver and keeps your DRO synced. From $249. Get notified when Batch 1 opens, no deposit."
---

If you run a CNC plasma table in a real fab shop, you already know that cut quality and consumable life live and die on one number: **torch standoff height**. Run `0.5 mm (0.020 in)` too high and your bevel angle widens; run `0.5 mm` too low mid-cut and you get negative bevel, nozzle double-arcing, or a shield cap clipping warped plate.

Yet on almost every retrofit and mid-tier plasma table, the Torch Height Controller (THC) is bolted onto the slowest part of the machine: **a buffered `Up`/`Down` CNC software loop**. On Mach3, Mach4, UCCNC, MASSO, and USB hobby boards, routing voltage corrections through a `15 to 40 ms` motion queue means cutting `14 ga` mild steel at `250 to 300 IPM` carries the torch **`0.125 to 0.150 in (3.2 to 3.8 mm)` horizontally** during a `30 ms` delay before the Z motor even begins to move. Worse, that transport lag forces you to widen your voltage deadband to `±2.5 to 3.0 V` (`±0.3 to 0.5 mm` of standoff wander) just to keep Z from hunting and porpoising along the cut. (Even realtime `1 kHz` servo-thread systems like LinuxCNC `QtPlasmaC` + Mesa THCAD require dedicated FPGA/HAL wiring and lock you into one control ecosystem.)

That frustration is why I designed the [RotaryCAM Smart Z-Axis Hardware THC v2](../../plasma-thc.html) as a standalone **10,000 Hz (100 µs) step-interposing hardware controller** (starting at `$249` USD) that brings deterministic, EtherCAT-class Z-offset injection to standard Step/Dir tables.

![Side-by-side comparison of a traditional 15-40 ms software buffer THC loop versus RotaryCAM's 10 kHz step-interposing hardware THC sitting inline on Z Step/Dir with ~40 ns X/Y/A pass-through and 2.0 ms ohmic collision escape.](../assets/step-interposing-thc-architecture.png "Software buffer THC versus inline step-interposing hardware THC (click to zoom). Left: buffered software loops route voltage feedback through slow 15-40 ms CNC motion queues, causing nozzle clips on warped plate and requiring controller-specific corner macros. Right: intercepting Z Step/Dir directly in hardware runs a 100 µs closed loop with ~40 ns X/Y/A hardware logic pass-through and zero-drift Z DRO unwind at M5.")

## What Hypertherm's Patent Expiry Unlocked

For twenty years, the gap between a `$300` hobby plasma table and a `$50,000` industrial table came down to automated arc-voltage height control, fast `dV/dt` kerf-crossing freeze, and active torch-contact collision retract. In industrial systems like Hypertherm's **Sensor PHC** and **ArcGlide THC**, you never sat at the console guessing "124 volts" and chasing electrode wear all afternoon. The machine touched off with ohmic sensing, pierced, plunged to cut height (`1.5 mm / 0.060 in`), waited for the arc to settle, and locked onto that live plateau voltage automatically.

Two milestones opened that architecture up to independent builders and small fabrication shops:

1. **Foundational patents aged into the public domain:** Hypertherm's landmark positioning control patent, **U.S. Patent No. 5,866,872** (*Plasma arc torch position control*, filed July 25, 1997; granted February 2, 1999; expired July 2017), specifically covered closed-loop arc-voltage standoff control combined with `dV/dt` rate-of-change freeze (kerf-crossing anti-dive), torch-contact override retract, and linear-plus-rotary positioning, alongside adjacent late-1990s/early-2000s auto-sampling art.
2. **Legacy standalone hardware was discontinued:** At the end of 2023, Hypertherm ended production of its standalone Sensor PHC and ArcGlide hardware lines, pushing shops toward locked-in industrial consoles.

That left thousands of table builders and retrofitters with a clear path: design an **independent, clean-room hardware and firmware THC** from first principles that delivers industrial auto-sampling, kerf anti-dive, and ohmic collision escape on any Step/Dir machine.

## Why Step-Interposing Beats Buffered Software Loops

Instead of begging your CNC software to nudge Z through a slow plugin or macro, a **step-interposing THC** snaps physically inline on the `Z` `Step/Dir` cable between your CNC controller and your Z stepper or servo drive. The v2 board natively runs differential RS-422 Step/Dir and pairs with an optional `5 V` Single-Ended Adapter Kit for single-ended breakout boards and ClearPath-SD drives.

When the plasma arc is **OFF** (homing, rapids, ohmic touch-offs), your controller's Z step pulses pass straight through. Once `ARC OK` asserts and the arc settles, the board takes direct hardware ownership of the Z motor at **10,000 Hz (`100 µs` loop period)** reading a galvanically isolated `0–10 V` arc signal (`200 kSPS` hardware-triggered ADC + `120`-tap hardware FIR filter on the arc channel, `1%` `25 ppm/°C` divider, plus `16x` oversampling on the analog target input).

Controls engineers rightly ask: *why run `10 kHz` on a ballscrew lifter with `< 80 Hz` mechanical bandwidth?* You are not chasing a `5 kHz` mechanical servo bandwidth. Running at `100 µs` lets you evaluate a `3.0 ms` rolling `dV/dt` kerf-crossing detector every `100 µs` (tripping as soon as `dV` exceeds `+2.0 V`, **before** the PID loop can dive the torch), run low-phase-lag digital filtering against `120/360 Hz` rectifier ripple (backed by `200 kSPS` hardware-triggered sampling and a `120`-tap hardware FIR filter to reject high-frequency inverter switching noise), emit jitter-free step timing, and run tight `±0.3 to 0.5 V` deadbands without porpoising.

- **Zero CNC Plugins or Controller Lock-In:** Works drop-in with Mach3, Mach4, LinuxCNC, MASSO, SimCNC, UCCNC, Acorn, and grblHAL.
- **~40 ns Hardware Logic Pass-Through & Macro-Free Corner/Hole Tracking:** Your `X`, `Y`, and rotary `A` Step/Dir lines pass straight through **dedicated hardware logic buffers (~40 ns propagation delay, completely independent of MCU firmware)** so an MCU fault never interrupts X/Y/A motion. Meanwhile, hardware pulse counters track your live `X/Y` vector speed and path curvature alongside the voltage plateau (using `steps/unit` commissioned once via `smart-thc config`). When the gantry decelerates into a `90°` corner or tight bolt hole, the board reacts in microseconds with **zero CAM macros**.
- **Built for 4-Axis Rotary Tube & Bowed HSS:** On square and rectangular HSS tube, a spinning corner under `G93` inverse-time feed accelerates angular step rate (`dA/dt`) sharply while changing torch-to-wall standoff rapidly. The board supports 16-angle rotary bow mapping and high-rate **4-axis rotary tube cam feedforward**, pairing natively with [RotaryCAM's 4-axis tube CAM](../../docs/rotary-and-sheet-feedrates.html).
- **Full-Stroke Warp Tracking & 2.0 ms Ohmic Collision Escape:** Uses 100% of your lifter stroke (`< 0.002 in` tracking lag and `295 IPM` climb rate measured on Teknic ClearPath 2311S servos). Wire an arc-blanked `24 V` collision output (such as `OUT_COLLISION` from our [Smart Ohmic Sensor](../../hardware-ohmic.html)) to `J3-2` and a tipped slug triggers a `+1.0 mm` retract within `2.0 ms` (`7.0 ms` total end-to-end with Smart Ohmic) plus a `250 ms` post-collision anti-dive hold (and asserts Feedhold if a stuck short persists past `150 ms`).

> **Go deeper:** See [how we keep active THC tracking live through tight corners and small bolt holes](../active-corner-and-small-hole-tracking-in-hardware-thc/) without blind `80%` Z freezes, and explore our [10 kHz closed-loop verification & interactive hardware oscilloscope](../closed-loop-verification-hardware-thc-rust-simulator-telemetry-replay/).

![3D isometric hardware render of the RotaryCAM Smart Z-Axis Hardware THC v2 PCB showing isolated 24V cabinet I/O, differential RS-422 Step/Dir terminals, and multi-drop RS-485 diagnostics port.](../../assets/z-axis-thc-v2-preview.png "RotaryCAM Smart Z-Axis Hardware THC v2 PCB (click to zoom). Standalone 10,000 Hz inline Z Step/Dir controller with ~40 ns dedicated hardware pass-through buffers, opto-coupled 24V cabinet I/O, upstream galvanic arc isolation, and dual 50 ms E-stop watchdogs.")

## Keeping Your CNC Z DRO 100% Synced (Zero-Drift Unwind)

Early low-cost step interposers earned a bad reputation among CNC builders because injecting mid-cut Z steps caused the physical torch to drift away from the CNC controller's Z DRO.

Smart Z-Axis THC v2 tracks every single injected step in a signed 32-bit hardware accumulator (`z_offset_steps`). Mid-cut, physical Z tracks a `12 mm (1/2 in)` bowed plate freely. The moment `M5` turns the arc off, the board cleanly reconciles `z_offset_steps` back to zero:

- **Downward bows:** Extra upward recovery steps are **S-curve velocity-, acceleration-, and jerk-clamped** (never stacked blindly on top of a max-speed `G0 Z` retract), so steppers never stall and ClearPath servos never trip on following error.
- **Upward bows:** Stationary return velocity at `M5` is strictly `0` so the torch never plunges downward into a cooling crown. During the controller's subsequent upward `G0 Z` retract, the board **bleeds the negative offset at half of each actual host upward step**, guaranteeing net physical motion stays strictly upward. If an extreme upward bow exceeds the CAM retract height, the board **holds the elevated physical height across the `X/Y` rapid** and folds any remaining offset cleanly on the next downward touch-off probe (`G31` / `G38.2`), so the post-probe retract to pierce height moves `1:1`.

## Cabinet Isolation, Passive SYNC Snooping & Pre-Trigger Flight Recorder

Surviving inches from a `65 A` to `125 A` plasma arc demands real electrical isolation and diagnostics you can actually read:

- **Upstream Galvanic Isolation & Dual Watchdogs:** Raw `300 V` torch leads never enter your CNC cabinet. An external isolated HV divider (or `50:1` CPC isolation card) feeds the Schottky-clamped `0–10 V` analog stage, all `24 V` cabinet I/O is opto-coupled, and dual independent watchdogs drop the E-stop interlock within `50 ms` on any fault.
- **Zero-Collision Hypertherm Powermax SYNC Telemetry:** On RS-485, the board runs as Modbus ASCII Slave `0x02` while passively snooping live amps, air pressure, cartridge UID, and fault codes from Slave `0x01` traffic on the shared bus with zero bus collisions.
- **Pre-Trigger 10 kHz Oscilloscope Buffer:** Rather than pretending to log a 20-minute nest in SRAM, the board maintains a rolling `1,024`-frame circular buffer (`102.4 ms` at `10 kHz` / `1x` decimation, or configurable `1..255x` decimation for multi-second captures; delta-packed in `12 KB` of SRAM and streamed out as canonical `20 KB` records) that **freezes automatically on fault, cut-end, `dV/dt` kerf-hold, or ohmic-collision triggers** like a digital storage oscilloscope. Connect over RS-485 (or an RS-485-to-Ethernet bridge) and run `smart-thc log dump --ascii-plot` to inspect the exact microsecond-resolution arc voltage, Z velocity, and protection timers right around the event:

```text
$ smart-thc log dump --ascii-plot --host 10.1.1.200
Downloading 1,024 frames (10.0 kHz, 12 KB packed -> 20 KB canonical) [████████████████████] 100%
Trigger: ANTIDIVE (Kerf Anti-Dive dV/dt Spike)  Window: 102.4 ms  Unit: MM
Arc Voltage : Min 121.8 V | Mean 123.4 V | Max 126.9 V (Target 123.3 V)
Z Speed     : Max UP 94.2 mm/s (222 IPM) | Max DOWN -18.4 mm/s (-43 IPM)
Protections : ApexTaper=18.2ms | HoleClamp=0.0ms | KerfAntiDive=6.5ms | OhmicEscape=0.0ms

 127V ┤                   ╭──╮  <- Kerf crossing frozen (dV/dt anti-dive)
 125V ┤                 ╭─╯  ╰─╮
 123V ┼─┬───────────────╯      ╰──────────────────────────┬── Target 123.3V
 121V ┤ ╰──╯                                              ╰─
```

<details>
<summary>Under the hood: 100 µs deterministic loop & PID control architecture</summary>

Every `100 µs` (`10 kHz`), the firmware executes a fixed-latency interrupt loop:

<ol>
<li>
<strong>200 kSPS Hardware-Triggered Arc Sampling &amp; Filtering:</strong>
Hardware-triggered ADC1 sampling (<code class="mono">200 kSPS</code> via timer trigger) feeds a <code class="mono">120</code>-tap hardware <a href="https://en.wikipedia.org/wiki/Finite_impulse_response" target="_blank" rel="noopener noreferrer">FIR filter</a> and a 4th-order <code class="mono">1 kHz</code> <a href="https://en.wikipedia.org/wiki/Bessel_filter" target="_blank" rel="noopener noreferrer">Bessel filter</a> across the Schottky-clamped <code class="mono">0-10 V</code> input (<code class="mono">1%</code>, <code class="mono">25 ppm/°C</code> divider; backed by a <code class="mono">20 µs</code> hardware analog watchdog for hard shorts and OCV, plus <code class="mono">16x</code> hardware oversampling on the analog target channel). The conditioned stream drives both instantaneous voltage error and a <code class="mono">3.0 ms</code> rolling <code class="mono">dV/dt</code> kerf-crossing detector evaluated every <code class="mono">100 µs</code> that freezes downward corrections as soon as <code class="mono">dV</code> exceeds <code class="mono">+2.0 V</code> across a prior cut slot.
</li>

<li>
<strong>Hardware Step-Counter Velocity &amp; Rotary Cam Feedforward:</strong>
Dedicated hardware timers count incoming pulses from the <code class="mono">~40 ns</code> pass-through logic buffers on <code class="mono">X</code>, <code class="mono">Y</code>, and <code class="mono">A</code>. Tracking live 2D vector speed and path curvature drives zero-macro corner and small-hole protection automatically, while 4-axis rotary jobs blend live cam feedforward directly into the Z velocity command.
</li>

<li>
<strong>Clamped PID Step Synthesis &amp; 32-Bit DRO Accounting:</strong>
A deterministic <a href="https://en.wikipedia.org/wiki/PID_controller" target="_blank" rel="noopener noreferrer">PID controller</a> outputs S-curve slew- and jerk-clamped differential RS-422 Z step pulses while updating <code class="mono">z_offset_steps</code> atomically on every emitted pulse so post-cut DRO unwind remains exact across thousands of cuts.
</li>
</ol>

</details>

Want to explore the interactive 3D PCB model, wiring diagrams, and CLI scope? Visit the [Smart Z-Axis Hardware THC v2 page](../../plasma-thc.html).

## References

1. Lu, Z., Sobr, J., LeBlanc, N., & Riemann, J. L. (1999, expired 2017). *Plasma arc torch position control*. U.S. Patent No. 5,866,872 (filed July 25, 1997; assigned to Hypertherm, Inc.).
2. RotaryCAM Hardware Documentation (2026). [Smart Z-Axis Hardware THC v2 (10 kHz Step/Dir) Technical Specifications](../../plasma-thc.html) and [Smart Ohmic Sensor](../../hardware-ohmic.html).
