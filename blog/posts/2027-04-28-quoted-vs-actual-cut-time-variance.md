---
title: "Closing the Quoting Blind Spot: Quoted vs. Actual Cut Time on the Shop Floor"
date: 2027-04-28
slug: quoted-vs-actual-cut-time-variance
description: "How RotaryCAM v1.4 closes the quoting feedback loop with a 5-second operator log, time-weighted variance math, formula-safe CSV exports, and MCP automation."
tags: [v1.4, quoting, rotary, fiber-laser, plasma-physics]
author: "Raphael Randschau"
image: /blog/assets/quoted-vs-actual-cut-time-variance-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Stop Bleeding Margin on Repeat Plasma and Laser Jobs"
cta_text: "Test RotaryCAM offline on your own STEP and DXF files. Verify cut-time estimates, travelers, and G-code before the torch fires."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Every fabrication shop knows this math. You quote a sheet of 12 mm (1/2 in) mild steel gussets and baseplates at 14.0 minutes of plasma cut time. At the table, heavy mill scale triggers extra ohmic touch-offs, the operator pauses to clear a tip-up, and the nest finishes in 19.0 minutes. That 5-minute gap (+35.7%) is easy to shrug off once. When the customer reorders the same assembly every month, your shop silently eats unbilled machine time on every sheet until someone audits the books weeks later.

Most CAM packages treat quoting as a one-way estimate with no return path from the cutting table. RotaryCAM v1.4 closes that loop with a 5-second operator log on the Shop Traveler and inside the Studio Variance Report modal, time-weighted variance analytics in SQLite, formula-safe CSV exports, and structured run telemetry built to support automated `rotary-agent` logging and future cut-time auto-calibration (automatically tuning cut-time estimates from real table runs without losing historical logs).

![Three-panel engineering diagram showing time-weighted cut-time variance math, SQLite run-metric storage, and dual-source manual plus rotary-agent telemetry.](../assets/quoted-vs-actual-cut-time-variance-overview.png "Quoted vs. actual cut-time feedback loop from the Shop Traveler to variance analytics (click to zoom)")

## 1. Why Unweighted Averages Lie on Mixed-Job Tables

When shops start tracking estimated versus actual cut times in a spreadsheet, the first instinct is to average the percentage error across recent jobs. On a mixed plasma or fiber-laser table, that arithmetic mean lies.

Suppose you cut a 30-second test coupon on 6 mm stainless that runs 15 seconds long (+50.0%), followed by a 45-minute production nest of 10 mm mild steel that finishes on target (+1.0%). An unweighted average reports +25.5% variance, even though total machine time was off by less than a minute across 45.5 minutes of cutting. The reverse is worse: ten fast 1-minute brackets can hide a 20% bleed on heavy rotary pipe runs.

RotaryCAM v1.4 uses first-principles per-job math paired with a **time-weighted rolling variance** over a configurable rolling window (default **30 days** in the UI, configurable from **1 to 3,650 days**, with API and MCP queries also supporting a row limit of **1 to 5,000 jobs**, defaulting to **200**):

- **Per-job variance (seconds):** `variance_sec = actual_sec - quoted_sec` (positive means slower or over budget; negative means faster or under budget).
- **Per-job variance (%):** `((actual_sec - quoted_sec) / quoted_sec) * 100.0` when `quoted_sec > 0`, and empty/null when `quoted_sec <= 0` (never `NaN` or `Inf`).
- **Weighted rolling variance (%):** `((sum(actual_sec) - sum(quoted_sec)) / sum(quoted_sec)) * 100.0`.

Unquoted runs (`quoted_sec <= 0`) are excluded from both the numerator and denominator of the rolling KPI and counted separately so they never skew your percentage. If no quoted jobs exist in the selected window, the report returns an empty rolling percentage rather than dividing by zero.

Here is how a two-job shift looks under both calculations:

| Job | Quoted | Actual | Variance | Per-Job % |
|---|---:|---:|---:|---:|
| 12 mm plate nest | 14.0 min | 19.0 min | +5.0 min | +35.7% |
| 4 in Sch 40 rotary pipe | 10.0 min | 9.5 min | -0.5 min | -5.0% |
| **Totals / Weighted KPI** | **24.0 min** | **28.5 min** | **+4.5 min** | **+18.8%** |

An unweighted average reports `+15.4%`, understating the real capacity hit. The weighted metric `(28.5 - 24.0) / 24.0 = +18.8%` reflects actual machine minutes lost. Alongside it, the report tracks average absolute error, out-of-band job count (runs exceeding your warning band), and API/MCP breakdowns by material family and machine so you can see immediately whether drift belongs to one alloy, one gas chart, or one table.

## 2. Capturing Cut Context Without Losing History

Logging minutes alone tells you *that* a quote drifted, not *why*. Was the pierce delay too optimistic on 16 mm plate? Are rapid traverses on your 4-axis rotary chuck slower than modeled? Did multi-pass bevel cuts add extra torch-height cycles?

Each entry in the local cut-time history table stores the run's quoted and actual durations alongside columns for part and process context:

- Material family, machine, plate or wall thickness, pierce count, and bevel pass count (populated from the active session when available)
- Cut length, rapid length, process kind (`plasma` or `laser`), and optional hardware arc-on time when supplied by an automated controller sidecar or JSON integration

When an operator logs a run manually from the UI, they only type the actual finish time (plus an optional note, or an optional quoted override when unlocked). RotaryCAM fills in available session context automatically, while motion totals like cut length and rapid length remain zero (and process kind defaults to `plasma`) unless provided by an automated client.

```text
Shop Traveler / Studio Modal (manual) ─┐
                                       ├──> cut_time_actuals (SQLite)
v1.5 rotary-agent sidecar (automated) ─┘      ├─ quoted_sec, actual_sec, variance
                                              └─ session context & optional sidecar metrics
                                                       │
                       ┌───────────────────────────────┴───────────────────────────────┐
                       v                                                               v
       Rolling Variance Report & CSV                                 Future Auto-Calibration Inputs
       (UI summary + API/MCP breakdowns)                             (Audit drift alongside Quote v2 tuning)
```

Because this run history is stored independently of CAD geometry, your shop can purge old CAM sessions without losing its historical cut-time record. Quote v2's persistent Ridge regression calibrator (which automatically tunes cut-time estimates from real table runs) currently maintains its own dedicated calibration-sample store, and keeping a clean, durable log of actual table runs today gives your shop the ground-truth baseline needed to spot drift and feed future calibration workflows.

Runtime logging is also decoupled from CAM state. Recording a table time writes only to post-execution telemetry. It never mutates the Parametric Timeline, triggers recompilation, or invalidates verified G-code.

> **Turn table feedback into better quotes before the next repeat order.** Catching a 20% pierce-delay or rapid-rate drift on 12 mm plate pays for itself on the very next batch. [Download the Free Trial](../../download/thanks.html) and run your own STEP or DXF parts through RotaryCAM's quoting and traveler workflow offline.

## 3. One Log for Operators Today and Hardware Sidecars Tomorrow

Shops should not have to maintain separate logs for manual operator entries today and automated CNC controller telemetry tomorrow. RotaryCAM tracks every entry with its origin (`manual` or `rotary_agent`) and handles repeat runs cleanly for both workflows:

- **Repeat manual runs never collide:** An operator can cut and log the same job five times across a busy week without hitting duplicate-entry errors.
- **Automated retries never double-count:** When a controller sidecar submits a hardware run ID over the network, duplicate retries are detected automatically and acknowledged without creating a second record.

Locked Operator Mode (introduced in v1.3) stays strict here too. Operators on locked shop tablets can still log actual finish times, while RotaryCAM forces the entry source to `manual` and ignores any client-supplied quoted-time override.

How the quoted baseline is resolved depends on the workflow:

- **Unlocked Studio UI:** Estimators can optionally enter a **Quoted Override (min)** directly in the form. When provided, RotaryCAM uses that override instead of computing a baseline from the session.
- **Session fallback (Locked Mode or no override):** RotaryCAM resolves the baseline server-side from the session's BOM job plan (derived from feature cut length, feed rate, and pierce delay).
- **Automated MCP logging:** The MCP `log_actual_cut_time` tool does not auto-resolve a quoted duration from the session; it defaults to `0` unless you pass a quoted baseline explicitly.

Invalid or negative durations are rejected immediately, and accidental typos can be deleted straight from the log.

## 4. Shop-Floor Ergonomics: Five Seconds at Unload, Zero Spreadsheet Traps

If logging actual cut time takes three screens and a login prompt, operators will skip it during a busy shift. In v1.4, the inline **Log Actual Cut Time** form sits directly on the LAN **Weld-Table Traveler** (Shop Traveler) for tablet use at the table. Inside the main Studio interface, the same logging form lives in the **Quoted vs. Actual Cut-Time Variance Report** modal, accessible from the top header `⋯` overflow menu or the **Quote** modal footer.

When an operator unloads a sheet or tube, they see the active session label, type the minutes shown on the CNC controller, add an optional note, and tap **Save Actual**. An immediate variance chip (`+5.0 min · +35.7%`) color-codes the result against your shop's warning threshold:

- **Green:** On or under target, and within your warning band.
- **Amber:** Over target (slower than quoted), but still below your warning threshold.
- **Red:** Out of band in either direction (at or above your warning threshold, whether the job ran too slow or finished far faster than quoted).

Two practical details prevent real-world headaches:

1. **Locale-safe decimal entry:** The runtime field accepts both European commas (`19,5`) and decimal dots (`19.5`) seamlessly across shop tablets and desktops, so browser validation never silently rejects a comma.
2. **Formula-safe CSV exports:** Opening the **Quoted vs. Actual Cut-Time Variance Report** modal gives you a rolling KPI strip (`Jobs Logged`, `Weighted Variance %`, `Avg Abs Error`, `Out-of-Band Jobs`), quick controls for **Warn %**, **Window (days)** (default `30`), and a **Source** dropdown (`All`, `Manual`, or `Rotary Agent`), a newest-first per-job history table, and a one-click RFC 4180 CSV export. Every text column is protected against spreadsheet formula injection by prefixing leading `=`, `+`, `-`, `@`, tab, or carriage-return characters with `'` (after trimming leading whitespace), so an operator note like `=check consumables` stays plain text in Excel and ERP imports.

## 5. Shop Defaults and First-Class MCP Automation

Every shop has its own margin tolerance. Inside the Variance Report modal, two shop defaults live right behind the `⋮` Preferences menu so operators and estimators can save or reset their baseline across sessions:

- **Warn %** (default `15.0%`): The variance percentage threshold that flags a job in red.
- **Window (days)** (default `30` days, configurable from `1` to `3,650` days): The rolling lookback window used for the summary KPIs.

A third shop preference for the default auto-log source (`manual` or `rotary_agent`) is available through the preferences API and MCP tooling for automated shop integrations.

For shops running custom ERP scripts, automated dashboards, or AI shop assistants, v1.4 ships first-class MCP automation (`rotarycam-mcp` over JSON-RPC stdio) with `log_actual_cut_time`, `get_cut_time_variance_report`, and `export_cut_time_variance_csv`. These tools read and write the local SQLite metadata store directly in-process, letting you record runtimes from external tooling or pull weekly material-by-material and machine-by-machine variance audits without opening the browser UI.

## Try RotaryCAM on Your Own Parts

Accurate quoting starts with honest feedback from the cutting table. Make the 5-second Shop Traveler log part of unloading your next sheet or rotary stick, track time-weighted variance across your shop, and turn real table runtimes into sharper repeat-job quotes.

Test RotaryCAM's quoting, Shop Travelers, and plasma or fiber-laser G-code on your own STEP and DXF files offline: [Download the Free Trial](../../download/thanks.html).
