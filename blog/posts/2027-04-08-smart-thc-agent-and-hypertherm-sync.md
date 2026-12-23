---
title: "Hypertherm SYNC RS485, Cartridge Batching, and 50 Hz THC Heatmaps"
date: 2027-04-08
slug: smart-thc-agent-and-hypertherm-sync
description: "RotaryCAM v1.4 closes the loop between your CAM desk and the plasma torch with live Hypertherm SYNC RS485 reads, fail-closed mismatch blocking, cartridge-grouped batching, and 50 Hz THC heatmaps."
tags: [v1.4, thc, plasma-physics, nesting, post-processors]
author: "Raphael Randschau"
image: /blog/assets/smart-thc-agent-and-hypertherm-sync-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Stop Wrong-Cartridge Crashes Before the Arc Strikes"
cta_text: "Explore RotaryCAM offline on built-in Quick CAD fixtures or your own STEP and DXF parts, including M00 swap pauses and 50 Hz THC heatmaps."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Every plasma shop has scrapped a good sheet of steel to the same quiet mistake. You post a nest for 16 mm (5/8 in) A36 baseplates using a `105A` mechanized cut chart. Out at the table, the torch still has a `45A FineCut` cartridge clicked in from a 3 mm (11 ga) bracket run finished twenty minutes earlier. Nobody checks the cartridge color. The gantry moves to the first pierce, fires, blows out the nozzle, and leaves a cratered kerf across a $280 plate.

Two related headaches follow right behind it. Consumables hit end-of-life mid-sheet with no clean pause in the G-code, forcing a risky manual feed-hold mid-contour. Meanwhile, multi-profile assemblies export in alphabetical order by profile key, sending the operator back and forth across `85A`, `105A`, `45A`, and `65A` cartridges four times on one job.

RotaryCAM v1.4 closes the loop between your CAM desk and the shop floor. By connecting to `rotarycut-agent` over RS485, the CAM engine reads what is physically installed in your Hypertherm Powermax SYNC torch before a single line of G-code leaves the desk, groups multi-profile batches to cut cartridge swaps, and maps post-cut THC arc telemetry onto your 2D nest and 3D simulator at 50 Hz.

![Three-panel engineering diagram showing Hypertherm SYNC RS485 cartridge auto-config with fail-closed HTTP 409 gating, cartridge-grouped multi-profile batch ordering, and decimated 50 Hz THC cut-quality heatmaps across 2D SVG and 3D simulator views](../assets/smart-thc-agent-and-hypertherm-sync-overview.png "Closed-loop Hypertherm SYNC and 50 Hz THC telemetry architecture (click to zoom)")

## 1. One-Click Hypertherm SYNC RS485 Auto-Config

Hypertherm Powermax SYNC cartridges store their identity and wear history in an RFID chip exposed over RS485. Clicking **Read Hypertherm SYNC** in RotaryCAM queries `rotarycut-agent` for live torch state:

- Cartridge part number and nominal amperage (`45A`, `65A`, `85A`, `105A`)
- Process kind (`cut`, `finecut`, `gouge`, `flushcut`) and torch type (mechanized vs. hand torch)
- Live gas pressure (PSI) and active power-supply fault codes
- Remaining equivalent arc life and current wear percentage

Patching raw amperage alone is not enough. Stepping from a `105A` cartridge down to `65A` on 10 mm plate shifts kerf width, pierce height, pierce delay, cut height, and feedrate together. RotaryCAM therefore re-matches your shop's calibrated cut chart on `(material, thickness, installed_amps, consumable_type)` instead of overwriting one field.

When a mechanized torch passes preflight with auto-apply enabled (or when you explicitly apply the read), the matched settings land as a Parametric Timeline action you can audit or undo in one click; incompatible or faulted reads are recorded in local session storage without mutating your job settings. Save your `rotarycut-agent` URL once via the right-hand `⋮` preference menu so RotaryCAM automatically checks agent connectivity on new jobs, ready to pull verified hardware state as soon as you click **Read Hypertherm SYNC**.

## 2. Fail-Closed Cartridge-Mismatch Blocking (HTTP 409)

A dismissible warning banner gets clicked past at 4:45 PM on a Friday when a truck is waiting at the dock. Warning-only UI checks do not stop a bad program from reaching the controller.

In v1.4, RotaryCAM enforces a fail-closed compile and dispatch gate. Compiling, downloading, handing off, or batch-exporting G-code while the installed cartridge conflicts with the active job returns HTTP `409 CARTRIDGE_MISMATCH_BLOCKED` on four hard conditions:

1. **Hand torch mounted** on a mechanized CNC job.
2. **Wrong process family**, such as a gouging, flush-cut, or `FineCut` cartridge loaded for a standard-cut program.
3. **Active power-supply fault**, such as a low/unstable gas-pressure fault (`0-20-0`) or a torch-stuck-open fault (`0-30-0`).
4. **Amperage mismatch** between the installed cartridge and the compiled cut chart.

```text
[Powermax SYNC (RS485)] -> [rotarycut-agent] -> [RotaryCAM Compile Gate]
                                                        |
                 +--------------------------------------+-------------------------------------+
                 | Match verified                       | Mismatch / Fault detected           |
                 v                                      v                                     |
       Compile & Dispatch .nc                HTTP 409 CARTRIDGE_MISMATCH_BLOCKED              |
                                                        |                                     |
                                                        +--> Explicit Timeline Override       |
                                                             (logged audit trail) ------------+
```

When an experienced operator intentionally posts code ahead of a cartridge swap, they record an explicit override acknowledgment on the Parametric Timeline. Dispatch opens immediately while keeping a clean audit trail.

> **Stop losing $250+ sheets to wrong-cartridge pierces.** RotaryCAM reads your torch over RS485 and blocks mismatched programs before the arc ever strikes. [Download the Free Trial](../../download/thanks.html) to try RotaryCAM offline on built-in Quick CAD fixtures or preview your own STEP and DXF parts.

## 3. Real Compiled M00 Cartridge-Change Pauses with Ohmic IHS Reset

A wear estimate in job notes does not stop a moving gantry. If your `65A` cartridge is at 78% wear and the next sheet pushes it to 92%, past your shop threshold (default `85%`), you need the machine to stop cleanly between parts, not halfway around a bolt hole.

When you insert a cartridge-change pause, RotaryCAM compiles a real, dialect-safe `M00` stop directly into the `.nc` file at the safest part or stick boundary. The post retracts to safe Z (default `50.0 mm` when unset, or your stock safe Z), optionally moves to your service park XY, pauses with an operator prompt, and resets modal cut state so the next pierce automatically performs a fresh ohmic initial-height-sense (IHS) touch-off (marked with `(RC_FORCE_OHMIC_TOUCHOFF)` for compile-time audit verification):

```gcode
G00 Z50.000
M00 (CARTRIDGE CHANGE #1 [65A]: 42 pierces / 185s arc-on (sync_cartridge_eol))
(RC_FORCE_OHMIC_TOUCHOFF)
```

A worn electrode erodes back inside the nozzle, shifting arc voltage and effective standoff. Forcing an ohmic reset ensures a brand-new cartridge establishes true plate zero instead of inheriting stale height offsets. Because the pause lives on the Parametric Timeline, Undo strips the `M00` block from the compiled G-code and Redo restores it.

## 4. Cartridge-Grouped Multi-Profile Batching

Mixed fabrication assemblies rarely use one thickness. One structural mild-steel skid might combine 3 mm brackets (`45A FineCut`), 6 mm gussets (`65A`), 12 mm baseplates (`85A`), and 16 mm stiffeners (`105A`). Alphabetical BOM exports sort by profile key (`flat|t=<mm>|mat=<mat>`), which puts `12` and `16` ahead of `3` and `6` and forces an unnecessary swap away from and back to the installed cartridge.

With cartridge grouping enabled on batch export (default on, configurable via the `⋮` preference menu's `default_batch_group_by_cartridge` setting), RotaryCAM orders batches around the cartridge already on your torch:

1. **Zero initial swap:** Profiles matching the installed cartridge run first.
2. **Monotonic grouping:** Remaining profiles group by `(amperage, consumable_type, thickness, profile_key)` so every cartridge is installed at most once.
3. **Deterministic ZIP folders:** Exported archives prefix folders in run order with the lowercase process token and sanitized stock profile key (`01_65A_cut_flat_t_6_mat_mild_steel/`, `02_45A_finecut_flat_t_3_mat_mild_steel/`) and write a machine-readable batch manifest (with exact `swap_count`) into `00_MANIFEST.json`.

With a `65A` cartridge already on the torch for a 4-profile mild-steel skid:

| Run Order | Alphabetical Profile Export (4 Swaps) | Cartridge-Grouped Export (3 Swaps) |
|---|---|---|
| 1 | `flat\|t=12\|mat=mild_steel` (`85A_cut`, swap #1) | `01_65A_cut_flat_t_6_mat_mild_steel/` (`65A_cut`, already installed) |
| 2 | `flat\|t=16\|mat=mild_steel` (`105A_cut`, swap #2) | `02_45A_finecut_flat_t_3_mat_mild_steel/` (`45A_finecut`, swap #1) |
| 3 | `flat\|t=3\|mat=mild_steel` (`45A_finecut`, swap #3) | `03_85A_cut_flat_t_12_mat_mild_steel/` (`85A_cut`, swap #2) |
| 4 | `flat\|t=6\|mat=mild_steel` (`65A_cut`, swap #4) | `04_105A_cut_flat_t_16_mat_mild_steel/` (`105A_cut`, swap #3) |

The operator runs straight down the numbered folder list without installing the same cartridge twice, and any additional stock profiles sharing an amperage stay grouped with zero extra swaps.

## 5. Decimated 50 Hz Cut-Quality Heatmaps (Zero 10 kHz Firehose)

Hardware THC units sample arc voltage and Z height at up to 10 kHz. Streaming raw 10 kHz logs into a browser or local session storage produces 12 million samples per channel on a 20-minute nest, freezing the UI and burying real defects under noise.

RotaryCAM decimates ingested telemetry to at most `50 Hz` (`bucket_hz <= 50`) and caps each contour at `512` buckets carrying only diagnostic fields:

```text
{ s_frac, gcode_line, x, y, a, arc_v_delta, z_rms_mm, flags }
```

Automatic ingest guardrails validate and enforce these payload-size and decimation bounds before anything hits local session storage, keeping sessions fast even if an agent sends noisy data. One telemetry update refreshes all three views in sync:

- **2D Flat-Sheet SVG:** Color-coded contour overlay on the nest with a compact HUD pill that appears as soon as `rotarycut-agent` connects (or telemetry records arrive).
- **3D Simulator:** Heat-mapped toolpath lifted `+0.65 mm` off the stock with 3D tip-up/dive pin markers and click-to-seek cards that jump straight to the offending G-code line.
- **3D CAD Viewport:** Per-feature contour diagnostics lifted `+0.85 mm` off the single-part 3D model, coloring each contour by its overall cut quality.

Five diagnostic lenses isolate what went wrong on the table:

- **`severity`:** Pass/warn/fail rollup across each contour.
- **`arc_voltage`:** Voltage spikes from speed drops, wide kerfs, or worn nozzles.
- **`pierce_transfer`:** Slow arc transfers and marginal pierce delays.
- **`z_tracking`:** High Z-axis RMS chatter over warped or bowed plate.
- **`tip_up_trips`:** Exact coordinates where a tipped slug triggered an ohmic trip.

Your default lens persists across reloads in local session storage and via `⋮` preferences.

## Try It on Your Own Parts

Load built-in Quick CAD fixtures to inspect full cartridge-grouped batch manifests and compiled `M00` pauses, or bring in your own STEP tubes and DXF plates offline to preview toolpaths, safety gates, and all five 50 Hz heatmap lenses right on your desktop.

[Download the Free Trial](../../download/thanks.html) and test RotaryCAM offline on your next fabrication job.
