---
title: "Fail-Closed Fleet Dispatch, Weibull Consumable Forecasting, and Bevel Calibration v2"
date: 2027-07-20
slug: rotary-agent-fleet-and-calibration-v2
description: "How RotaryCAM v1.7 turns rotary-agent into a fail-closed local-LAN fleet dispatcher with pierce-weighted Weibull consumable forecasting and partition-isolated bevel recalibration."
tags: [v1.7, rotary, plasma-physics, fiber-laser, bevel]
author: "Raphael Randschau"
image: /blog/assets/rotary-agent-fleet-and-calibration-v2-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Run multi-table plasma & laser fleets offline"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts before v1.7 ships fail-closed LAN dispatch and calibration v2."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Running one plasma or fiber laser table is mostly a geometry and cut-chart problem. Running two or more tables on the same shop floor turns into a reliability problem, and naive shop software breaks in three expensive ways:

1. **The double-cut sheet:** Shop Wi-Fi drops right as a 12 mm mild steel nest hits Table 1. A naive dispatcher assumes the transfer failed, auto-requeues the job onto Table 2, and two operators burn the same $650 plate at once.
2. **The mid-nest burnout:** A cut-meter counter says you still have 40 meters left, so you start a 6 mm bracket nest with 190 bolt holes. The electrode craters halfway through because raw distance ignores pierce wear.
3. **The poisoned kerf table:** An operator probes a tired nozzle and writes 0.3 mm of blow-out into the machine's permanent bevel table. The next morning, on fresh consumables, every 45-degree weld prep comes out undersize.

In RotaryCAM v1.7, `rotary-agent` and our closed-loop calibration engine target all three failure modes locally over your shop LAN. No cloud dashboards, no internet requirement, and engineered strictly for plasma and fiber laser production.

![Three-panel engineering diagram showing fail-closed two-phase LAN dispatch with HandoffUncertain quarantine, right-censored Weibull consumable survival forecasting with an 85 percent live sensor override, and 8-tuple partition-isolated bevel recalibration with a 50 percent fresh-consumable gate.](../assets/rotary-agent-fleet-and-calibration-v2-overview.png "Local-LAN fleet dispatch, Weibull consumable life, and partition-isolated bevel calibration in RotaryCAM v1.7 (click to zoom)")

## 1. Fail-Closed Two-Phase Dispatch: Zero Double-Cut Scrap

Copying G-code to a controller hot-folder over a noisy shop LAN cannot rely on fire-and-forget file writes. When a fume extractor kicks on or packets drop, the dispatcher must know whether a table may already be cutting a plate or pipe stick.

RotaryCAM v1.7 tracks every dispatched job through an explicit two-phase state machine in the dispatch queue:

```text
Queued -> Leased -> CommitAuthorized -> HandoffSent -> Cutting -> Completed
                          |
                (reported lease drop)
                          v
                  HandoffUncertain
           (quarantined; NEVER auto-requeued)
```

Each handoff follows four strict rules:

- **Atomic controller-folder staging:** When `rotary-agent` writes a G-code file to a controller hot-folder, it forbids dot-prefixed filenames, stages to `<filename>.<16-hex-nonce>.rotarytmp` (a temporary suffix ignored until complete), flushes the bytes to disk (`fsync`) so a sudden power loss cannot leave half-written G-code, and atomically renames the file into place in one step. On the dispatch server, the queue tracks a staging metadata token (`.rotarytmp_<job_id>_e<epoch>_<sha256[:8]>`) tied to the current lease generation number (epoch) so stale retries cannot collide with a newer handoff.
- **Fail-closed quarantine:** If a lease drop is reported at or past `CommitAuthorized` (via the fleet drop endpoint or lifecycle command), the job enters `HandoffUncertain` quarantine and is **never** auto-requeued to another table. Clearing quarantine requires explicit operator confirmation or a verified tombstone flag on the queue entry.
- **SHA-verified cancellation:** Canceling a job requires matching the job's recorded SHA-256 digest in queue state before the entry transitions to `cancelled` with its tombstone verification flag set, preventing accidental cancellation of the wrong revision.
- **Explicit capability-fenced leasing:** Rather than blindly auto-routing to an idle table, leasing a job takes an explicit target machine and validates all **7 capability axes** first: (1) process (Plasma or Fiber Laser), (2) axis topology (2D, 4-axis, or 5-axis), (3) controller dialect, (4) work envelope (`X`/`Y`/`Z` and tube length), (5) power class, (6) available assist gas, and (7) auxiliary hardware (chucks, unloaders, fume extraction). A 5-axis nitrogen bevel nest will never land on a 4-axis air-plasma table.

### Local-LAN Authentication and Security Policy

Today, `rotary-agent` authenticates against the RotaryCAM server with a shared 32-byte hex Bearer token (`rotary_agent.token`), and its uploader communicates over a standard HTTP client that supports local LAN URLs. RotaryCAM v1.7 also adds a persistent shop policy preference for pinned-certificate LAN encryption (SPKI-pinned TLS, which locks transfers to a known server certificate so rogue shop Wi-Fi devices cannot inject jobs), preparing the configuration layer ahead of transport-level enforcement and per-machine revocable credentials.

## 2. Pierce-Equivalent Weibull Forecasting and the 85% Sensor Override

Raw cut-meter counters only work when every nest has the same hole density. In real fabrication, 180 small gussets with 220 pierces punish an electrode or protective window far harder than slicing long 6-meter strips of 8 mm plate.

RotaryCAM v1.7 tracks consumable exposure in **pierce-equivalent cut meters**:

```text
x_i = L_cut,i + (0.45 m * N_pierce,i)
```

Compare two nests that both cut 60 meters of path:

- **Long-cut structural nest:** 60 m + 20 pierces = `69.0` equivalent meters.
- **High-density bracket nest:** 60 m + 220 pierces = `159.0` equivalent meters.

Same cut length, more than double the real wear.

To forecast failure without downward bias, RotaryCAM combines finished replacements and currently running (right-censored) consumables across two statistical regimes:

- **Established shop data (`r >= 5` uncensored replacements):** Fits a 2-parameter Weibull `(k, lambda)` via right-censored Profile MLE and reports conditional median remaining exposure `R_0.5(x_cur) = lambda * ((x_cur / lambda)^k + ln 2)^(1/k) - x_cur`.
- **Cold-start shops (`0 <= r < 5`):** Falls back to a conjugate Gamma-prior Bayesian survival model anchored to a 120.0 m nominal exposure prior (`alpha0 = 2.0`), reporting the posterior mean remaining exposure `max(0, mean_life - x_cur)` to avoid erratic early extrapolations.

Still, physics beats statistics: whenever live arc-voltage drift (plasma) or protective-window scatter/temperature (fiber laser) reaches **85% of the alarm ceiling**, a hard sensor override immediately forces the `replace_soon` status regardless of statistical life remaining.

> **Stop burning good plate on bad handoffs and spent nozzles.** RotaryCAM runs 100% locally on your shop workstations with zero cloud lock-in. Test our current CAM engine offline on your real STEP and DXF parts today before v1.7 ships. [Download the Free Trial](../../download/thanks.html)

## 3. Partition-Isolated Kerf and Bevel Recalibration v2

Naive closed-loop probing often makes cut quality drift worse because it pools incompatible machine states or fits worn-consumable noise. Calibration v2 enforces four hard guardrails before any kerf or bevel value changes:

1. **Strict 8-tuple `CalibrationPartitionKey`:** Every calibration table is isolated by `(machine_id, kinematics_mode, process, power_source, alloy_group, thickness_band_mm, assist_gas, nozzle_or_amp_class)`. That guarantees zero cross-contamination between 4-axis eccentric `Y`-offset, 5-axis RTCP, and 5-axis Pivot-IK tables.
2. **Fresh-consumable gate (`< 50%` wear):** Probe or optical samples logged at `>= 50%` predicted consumable wear are rejected automatically so nozzle blow-out never contaminates baseline machine geometry.
3. **Identifiability lock and zero-baseline LOOCV skill score:** Measured kerf samples must be strictly positive (`measured_kerf_mm > 0`), and slant kerf (`Delta k_slant`) stays locked at `0` unless samples span at least two distinct bevel angles separated by `>= 10 deg`. Candidate updates must then pass a zero-baseline Leave-One-Out Cross-Validation skill score on the scalar kerf measurements:

```text
S_0 = 1 - [ sum((y_i - y_hat_-i)^2) / sum(y_i^2) ] >= 0.50
```

Here `y_hat_-i` is the leave-one-out scalar mean of the remaining kerf samples, checking whether the measured kerf bias is consistent rather than noisy. Why zero-baseline `S_0` instead of textbook mean-centered `R^2`? Suppose a 5-axis head has a steady `+0.25 mm` kerf offset at a single 30-degree bevel. Every measurement sits near `0.25 mm`, so variance around the mean is tiny and standard `R^2` collapses near `0`, falsely rejecting a clean constant bias fix. Measuring against zero (`sum(y_i^2)`) accepts consistent bias corrections while still blocking erratic probe runs.

4. **Hard physical clamps and calibrated preset tracking:** Accepted updates stay bounded to positive kerf offsets up to `0.40 mm` (with unlocked `Delta k_slant <= 0.05`), `|Delta beta| <= 2.0 deg`, and `|Delta Y_ecc| <= 0.50 mm`. The evaluator also generates a deterministic calibrated preset identifier (`<base>-cal-v2-<hash>`) while timeline replay applies the frozen kerf shift directly to the active session without modifying read-only factory cut charts.

## 4. Shop-Floor Defaults, Offline Undo/Redo, and Automation Parity

All nine fleet and calibration settings expose the right-hand `⋮` defaults menu so operators and CAM engineers can lock in persistent shop rules:

| Setting | Default | Shop-Floor Role |
|---|---|---|
| Auto-route fleet jobs | `false` | Stores shop opt-in policy for capability-fenced routing |
| Require SPKI-pinned TLS on LAN | `true` | Stores shop policy requiring pinned-certificate LAN encryption |
| Fleet lease timeout | `60 s` | Stores shop lease-timeout policy window |
| Pierce-equivalent wear factor | `0.45 m` | Weights pierces in Weibull consumable exposure |
| Consumable warn remaining | `20%` | Flags a warning before consumables run dry mid-nest |
| Sensor alarm override ceiling | `85%` | Forces `replace_soon` on live arc or optics drift |
| Max calibration wear gate | `50%` | Blocks worn-nozzle probes from baseline calibration |
| Min LOOCV skill score (`S_0`) | `0.50` | Rejects noisy or inconsistent probe runs |
| Auto-clone factory presets | `true` | Stores policy preference for preserving factory cut charts |

Because calibration updates save their frozen coefficients directly into the project timeline and policy changes save their nine-setting patch alongside your part history, Undo, Redo, and reopening old jobs stay 100% offline and deterministic without contacting shop-floor agents (live fleet dispatch and lifecycle actions stay in the queue rather than cluttering part history). Behind the scenes, four automatic safety checks watch every program and flag violations directly in the diagnostics panel: blocking any attempt to auto-requeue a quarantined job, catching capability mismatches between a nest and a table, preventing cross-machine calibration contamination, and flagging worn-nozzle or low-confidence probe updates.

For shops automating dispatch or diagnostics through `rotarycam-mcp`, v1.7 exposes the full toolset for registering agents (`v17_fleet_register_agent`), checking fleet health (`v17_fleet_status`), dispatching jobs (`v17_fleet_dispatch_job`), managing job lifecycle transitions (`v17_fleet_lifecycle` with `advance`, `drop`, `clear`, and `cancel` actions), forecasting consumable life (`v17_estimate_consumable_life`), and running read-only calibration checks (`v17_evaluate_calibration_v2`).

## Try RotaryCAM on Your Own Parts

Whether you run one rotary plasma table or a multi-machine plasma and fiber laser bay, RotaryCAM runs completely offline on your shop hardware. Load your own STEP assemblies, pipe spools, or flat DXF nests and inspect the bevel geometry and G-code before cutting a single millimeter of steel.

[Download the Free Trial](../../download/thanks.html)
