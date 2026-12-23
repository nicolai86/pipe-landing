---
title: "Closed-Loop SYNC and THC Intelligence: Drift Detection, Safe Cut-Chart Tuning, and Atomic Handoff"
date: 2027-05-27
slug: rotary-agent-closed-loop-thc-intelligence
description: "How RotaryCAM v1.5 filters 50 Hz THC telemetry to steady-state square cuts, tags five plasma failure modes, clones shop-tuned cut charts safely, and hands off G-code atomically."
tags: [v1.5, thc, plasma-physics, quoting, post-processors]
author: "Raphael Randschau"
image: /blog/assets/rotary-agent-closed-loop-thc-intelligence-og.png
cta_kicker: "COMING IN V1.5"
cta_title: "Catch Consumable Drift Before It Scraps a Nest"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts, inspect cut-quality heatmaps, and tune shop charts without overwriting factory presets."
---

*This post is part of our **Road to v1.5** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.5.*

Most plasma shops run CAM and cutting as a one-way street. The office posts G-code for a 12 mm mild steel nest, the table operator sees heavy bottom dross halfway through the second sheet, bumps arc voltage up by 4 V at the console to nurse a tiring 105 A cartridge through the shift, and none of that hard-won data ever makes it back to the programmer.

Naive telemetry dashboards make the problem worse. Feed raw 50 Hz Torch Height Control (THC) streams straight into a threshold alarm, and the dashboard screams about consumable wear every time the head tilts for a 45-degree bevel or crosses a kerf. Worse still, let an automated tuner write voltage from an aging electrode back into your cut charts, and the next morning a brand-new cartridge runs 6 V too high and cuts wide, beveled edges from the first pierce.

In RotaryCAM v1.5, we closed the loop between Hypertherm SYNC / Smart-THC plasma tables and the CAM office through `rotary-agent`, using strict steady-state physics filtering, robust drift regression, fail-closed statistical gates, and atomic machine handoff.

![Three-panel engineering diagram showing steady-state square-cut THC telemetry filtering with Huber and Theil-Sen drift regression, fail-closed Ridge runtime calibration with immutable shop cut-chart cloning, and atomic dropbox G-code handoff alongside monotonic cut-count heartbeats for the LAN Weld-Table Traveler.](../assets/rotary-agent-closed-loop-thc-intelligence-overview.png "Closed-loop SYNC/THC drift detection, fail-closed Ridge quoting, and atomic machine handoff in RotaryCAM v1.5 (click to zoom)")

## 1. Steady-State Square-Cut Filtering: Why Raw THC Streams Lie

Raw 50 Hz THC telemetry mixes real consumable wear with normal cutting physics. Tilt a plasma torch to 45 degrees on 12 mm plate, and the arc has to bridge an effective thickness of `12 / cos(45 deg) = 16.97 mm`. Arc voltage naturally climbs on that bevel pass even with a brand-new nozzle. The same thing happens during lead-in acceleration, lead-out deceleration, and tight corners where the controller locks THC to prevent diving into a widened kerf.

Before computing any drift slope or cut-chart proposal, RotaryCAM passes incoming `rotary-agent` buckets through a strict four-part steady-state square-cut filter:

```text
Raw 50 Hz THC Stream
   |
   +--> |beta| <= 1.5 deg          (drop bevel passes where t_eff = t / cos(beta))
   +--> thc_locked == false        (drop corner-lock and kerf-crossing windows)
   +--> v >= 0.90 * v_target       (drop lead-in / lead-out accel and decel ramps)
   +--> cruise_length >= 50 mm     (require a sustained steady-state segment)
   |
   v
Clean Square-Cut Samples --> Drift Regression & Cut-Chart Proposals
```

The Go steady-state filter in `pipe-web` enforces this boundary directly before drift regression or cut-chart proposal generation (backed by the matching `INV_V15_THC_DRIFT_BEVEL_CONTAMINATION` specification check in `rotary-ir` unit tests, which is not yet wired into live `DiagnosticsStore` or IR trace emission).

## 2. Robust Drift Regression and Five Root-Cause Drift Tags

Even after filtering to clean square cuts, a single mill-scale pit or stray pierce hiccup can create an outlier. Standard ordinary least squares (OLS) chases outliers and exaggerates the trend line.

RotaryCAM analyzes consecutive steady-state square cuts on the same cartridge using **duration-weighted Huber and Theil-Sen robust OLS** to detect `ELECTRODE_WEAR_ARC_CLIMB` and `THC_Z_OSCILLATION`. Long cruise segments carry more weight than short 55 mm clips, and isolated single-cut spikes cannot pull the slope off course. Meanwhile, `OHMIC_DIVE_CLUSTER`, `TIP_UP_HAZARD_CLUSTER`, and `PIERCE_TRANSFER_DEGRADATION` evaluate all chronologically ordered cuts so transient ohmic, pierce, and slug-collision events are not discarded by the steady-state filter.

`GET /api/thc-intel/drift-report` returns both `drift_tags` and `heatmap_spans`. In the current UI, the five typed root-cause tags are rendered as pill badges inside the top-header Rotary-Agent popover (they are not yet fetched or drawn directly onto the 2D nest SVG or 3D Cut-Quality Heatmap overlays):

| Root-Cause Drift Tag | Trigger Condition | Shop-Floor Action |
|---|---|---|
| `ELECTRODE_WEAR_ARC_CLIMB` | Sustained slope `> +0.8 V/cut` or `+6 V` over nominal (steady-state square cuts) | Swap cartridge before top-edge rounding and beveling scrap heavy parts |
| `THC_Z_OSCILLATION` | Steady-state Z RMS `> 0.45 mm` with dominant oscillation band (steady-state square cuts) | Lower THC gain or check Z-axis backlash and rail binding |
| `OHMIC_DIVE_CLUSTER` | `>= 2` ohmic-sense or voltage-spike dives in a 10-cut window (all chronological cuts) | Inspect ohmic shield cap, work clamp ground, and plate mill scale |
| `TIP_UP_HAZARD_CLUSTER` | `>= 2` Z-collision or torch-breakaway events on slugs `<= 2,500 mm^2` (all chronological cuts) | Add lead-out micro-tabs or adjust slug drop clearance |
| `PIERCE_TRANSFER_DEGRADATION` | Pierce-to-arc-transfer latency `> 1.4x` nominal (all chronological cuts) | Check air pressure, dry-air filters, and swirl ring seating |

## 3. Safe 1-Click Cut-Chart Tuning Without Touching Factory Presets

When a shop dials in a specific batch of hot-rolled plate or a particular torch setup, verified steady-state cuts compute a `CutChartTuneProposal` on the backend covering arc voltage, cut height, pierce delay, and feedrate. The UI surfaces a reviewable 1-click tune card inside the top-header Rotary-Agent pill popover (currently displaying the proposed verified arc voltage and sample cut count rather than living inside the Hypertherm SYNC panel).

Two guardrails keep automated tuning from ever poisoning your baseline data:

1. **Fresh-Consumable Data Hygiene:** A proposal is generated only from `N >= 3` verified good steady-state cuts where cartridge `wear < 65%`. The Go proposal builder enforces this cutoff directly (with a matching `INV_V15_THC_TUNE_WORN_CARTRIDGE` check in `rotary-ir` unit tests) so worn-electrode voltage climb never enters a cut-chart proposal.
2. **Immutable Factory Charts:** Built-in factory presets are never overwritten in place. Clicking **Clone & Apply Cut-Chart Tune** inserts a new user-owned shop preset named `"<Preset Name> (Shop Tuned)"` into `shop_config.db`, leaving the original factory chart untouched so operators can always switch back cleanly. While `TimelineOpPayload::ApplyCutChartTelemetryTune` (`#61`) is already defined in `rotary-ir` with a replay arm in `rotary-cam-engine`, `POST /api/thc-intel/apply-cut-chart-tune` currently writes the cloned preset to `shop_config.db` without recording op `#61` on the session timeline, so Timeline Undo/Redo does not yet revert cut-chart tunes.

> **Stop losing shop-floor setup knowledge between shifts.** See how RotaryCAM pairs THC drift diagnostics, immutable shop cut charts, and fail-closed quoting with offline plasma and rotary CAM. [Download the Free Trial](../../download/thanks.html)

## 4. Fail-Closed Ridge Runtime Calibration for Quote v2

Textbook cut speeds rarely match real shop cycle times. Slag cleanout, plate warpage, ohmic touch-offs, and bevel re-orientation add minutes that quietly eat job margin.

RotaryCAM v1.5 persists verified job runtimes in a `ridge_runtime_samples` table inside `shop_config.db`, filtered in SQL by `material` and `process` with six numerical feature columns: thickness, cut length, pierce count, rapid length, bevel pass count, and baseline `predicted_sec`. Before fitting Ridge regression, all non-constant feature columns are z-score standardized (`mu = 0`, `sigma = 1`, dropping zero-variance columns cleanly) so 45,000 mm of cut length and 18 pierces are regularized on equal footing. Note that Quote v2's `ResolvePersistentRidgeCalibration` query currently passes `rapid_length_mm = 0` and `bevel_pass_count = 0` on quote predictions while those fields are wired through from full toolpath summaries.

More importantly, Quote v2 is strictly **fail-closed**. The learned runtime multiplier activates on customer quotes only when all three statistical gates pass:

1. **Sample depth:** `N >= 8` stored sample rows (up to the 250 most recent rows; deduplicated per job when `dedup_key` is populated via `rotary-agent` ingest, or counted per sample row when posted directly to `/api/thc-intel/ridge-samples` without a `dedup_key`).
2. **Explanatory fit:** In-sample `R^2 >= 0.50`.
3. **Out-of-sample gain:** Leave-one-out cross-validation `LOOCV_RMSE < uncalibrated_RMSE`.

Even after passing all three gates, the Go evaluator clamps the applied multiplier to `[0.50, 2.50]` (with a matching `INV_V15_RIDGE_GATE_BYPASS` check in `rotary-ir` unit tests). If your shop has fewer than 8 logged samples or a messy outlier batch fails LOOCV, Quote v2 falls back cleanly to the uncalibrated physics model rather than issuing a wild estimate, and the current calibration Active/Inactive status is reported in the top-header Rotary-Agent popover (the Quote v2 modal does not yet render an inline fallback status note).

## 5. Fail-Closed Dropbox Machine Handoff

Walking USB sticks across the shop floor is slow and error-prone, but blindly exposing a network write path to a CNC controller is a security and reliability hazard.

Direct CAM-to-controller handoff (`POST /api/rotary-agent/handoff`) is served by `pipe-web` and is disabled by default. It activates only when `pipe-web` is started with `--allow-handoff-dir <dir>` or the `ROTARY_AGENT_HANDOFF_DIR` environment variable (the matching `--allow-handoff-dir` flag on the `rotary-agent` sidecar binary is currently parsed and logged as a placeholder only). Requests accept a configured Bearer token as well as same-origin `application/json` posts from the local `pipe-web` UI, and every write is locked down in three layers:

- **Kernel-enforced directory confinement:** Built on Go 1.26 `os.OpenRoot(handoffDir)` to block symlink escapes and `..` path traversal at the OS level.
- **Strict filename and extension allowlist:** Basename-only names (`alphanumeric`, `.`, `_`, `-`) restricted to CNC program extensions (`.nc`, `.tap`, `.gcode`, `.ngc`, `.mpf`, `.txt`).
- **Atomic write-and-rename:** Each program writes to `<filename>.<16-hex-nonce>.rotarytmp` (using an 8-byte CSPRNG hex nonce), flushes to disk with `Sync()`, and atomically renames to `<filename>`. A watching CNC controller never loads a half-written G-code file mid-transfer.

## 6. Monotonic Live Weld Traveler Over Gapless SSE

Once the table starts cutting, welders and fit-up leads want to know which parts on a multi-piece assembly are actually ready to pull off the slats.

Cut-complete heartbeats posted to `POST /api/traveler/{job_id}/heartbeat` update the 2D card-list LAN Weld-Table Traveler (`/traveler/{id}`) over a strict backend monotonic rank ladder (note that `rotary-agent` currently uploads telemetry to `/api/rotary-agent/ingest-batch` and does not yet emit Traveler heartbeats automatically):

```text
0: pending -> 1: queued -> 2: cutting -> 3: cut -> 4: welded -> 5: inspected
```

Multi-instance parts track explicit `cut_qty / total_qty` progress, moving to `cutting` while `0 < cut_qty < total_qty` and advancing to `cut` only when `cut_qty >= total_qty` (the 2D Traveler UI also shows an intermediate manual `tacked` step between `cut` and `welded` that the live heartbeat store currently rejects until aligned). Serialized SQLite `BEGIN IMMEDIATE` transactions read the current row, merge `status_rank` and `cut_qty` monotonically in Go, and commit an `INSERT` or `UPDATE` (with a matching `INV_V15_TRAVELER_STATUS_REGRESSION` check in `rotary-ir` unit tests), guaranteeing that out-of-order network replays never push a welded part backward or increment `cut_qty` past `total_qty`.

On the transport side, a bounded in-memory event ring assigns monotonic integer IDs and honors `Last-Event-ID` on reconnect so a tablet walking out of Wi-Fi range replays every missed heartbeat without gaps. Non-blocking subscriber channels (drop-oldest plus a resync signal) ensure a sleeping browser tab on the shop floor never stalls live heartbeat ingest.

Every threshold in this pipeline (`default_thc_drift_*`, `default_ridge_*`, `default_handoff_auto_push_on_compile`, and `default_traveler_live_sse_enabled`) is configurable through the right-hand `⋮` Preferences menu and paired with MCP tools (`get_thc_drift_report`, `apply_cut_chart_tune_proposal`, `get_ridge_calibration_status`, `handoff_gcode_to_machine`, and `get_traveler_live_status`) for shop automation. Note that `default_handoff_auto_push_on_compile` is persisted in preferences today but is not yet wired to auto-push during G-code compilation; machine handoff currently runs on explicit API or MCP invocation.

## Try RotaryCAM on Your Own Parts

You do not need a live table connection to evaluate the CAM engine. Load your own STEP tubes or flat DXF nests offline, inspect cut sequencing, kerf compensation, and simulation trajectories, and see how RotaryCAM structures clean, audit-ready plasma and rotary programs before you cut steel. [Download the Free Trial](../../download/thanks.html)
