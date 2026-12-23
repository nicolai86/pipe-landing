# Closed-Loop SYNC/THC Drift Detection, Cut-Chart Feedback, and Machine Handoff

**Status:** Implemented (v1.5 #5)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Hypertherm SYNC and Smart-THC plasma tables connected via `rotary-agent` (with direct G-code dropbox handoff and LAN 3D Weld Traveler integration)

## Hook / Angle

Most plasma shops run CAM and cutting as a one-way street: the office sends G-code to the table, the operator tweaks arc voltage or feedrate at the console to fight consumable wear, and those hard-won lessons evaporate at the end of the shift. Naive telemetry dashboards make things worse by screaming false drift alarms on every bevel pass or writing worn-electrode voltage back into factory cut charts. RotaryCAM v1.5 closes the loop with `rotary-agent` using strict steady-state physics filtering, robust regression, fail-closed statistical gates, and atomic machine handoff.

## Outline

### 1. Steady-State Square-Cut Filtering: Why Naive Drift Alerts Lie
- Raw 50 Hz THC streams mix true consumable wear with normal geometric disturbances: bevel tilt raises effective thickness (`t / cos(beta)`) and naturally elevates arc voltage, while lead-in ramps and corner THC locks spike voltage and Z-height briefly.
- Before computing drift slopes or cut-chart proposals, `rotary-agent` telemetry passes through a strict steady-state square-cut filter:
  - Tilt angle `|beta| <= 1.5 deg` (excludes bevel passes).
  - `thc_locked == false` (excludes kerf-crossing and corner-lock windows).
  - Feedrate `v >= 0.90 * v_target` (excludes lead-in/lead-out acceleration and deceleration ramps).
  - Continuous cruise segment length `>= 50 mm`.
- Runtime IR invariant `INV_V15_THC_DRIFT_BEVEL_CONTAMINATION` enforces this boundary so bevel or transient buckets never pollute drift math.

### 2. Duration-Weighted Robust Drift Detection and Five Root-Cause Heatmap Tags
- Consecutive steady-state cuts on the same cartridge are analyzed using duration-weighted Huber and Theil-Sen robust OLS so a single dross spike or stray pierce hiccup cannot skew the trend line.
- Five typed, actionable root-cause tags attach directly to the 2D/3D Cut-Quality Heatmap so operators see both what failed and where on the nest it happened:
  1. `ELECTRODE_WEAR_ARC_CLIMB`: sustained positive voltage slope `> +0.8 V/cut` or `+6 V` above chart nominal.
  2. `THC_Z_OSCILLATION`: steady-state Z RMS `> 0.45 mm` with a dominant oscillation band.
  3. `OHMIC_DIVE_CLUSTER`: `>= 2` ohmic-sense or voltage-spike dives inside a 10-cut window.
  4. `TIP_UP_HAZARD_CLUSTER`: repeated Z-collision or torch-breakaway events correlated with small-slug features.
  5. `PIERCE_TRANSFER_DEGRADATION`: rising pierce-to-arc-transfer latency `> 1.4x` nominal.

### 3. Safe 1-Click Cut-Chart Tuning With Immutable Factory Presets
- Verified shop-floor cuts generate reviewable 1-click proposals for arc voltage, cut height, pierce delay, and feedrate inside the SYNC panel.
- Strict data-hygiene gate (enforced by `INV_V15_THC_TUNE_WORN_CARTRIDGE`): requires `N >= 3` verified good steady-state cuts with cartridge `wear < 65%`, preventing worn-electrode voltage climb from corrupting baseline shop charts.
- Factory charts are strictly immutable: clicking `Clone & Apply Cut-Chart Tune` clones the source chart into a user-owned preset (`"<Preset Name> (Shop Tuned)"`) and records Parametric Timeline op `#61` (`ApplyCutChartTelemetryTune`) for full Undo/Redo auditability.

### 4. Fail-Closed Ridge Runtime Calibration for Quote v2
- Verified job runtimes persist in `ridge_runtime_samples` inside `shop_config.db`, keyed by material, thickness, process, cut length, pierce count, rapid length, and bevel pass count.
- All non-constant feature columns are z-score standardized (`mu = 0, sigma = 1`, dropping zero-variance columns cleanly) before Ridge regression so millimeter cut lengths and dimensionless pierce counts are regularized on equal footing.
- Quote v2 activates the learned runtime multiplier only when all three fail-closed statistical gates pass:
  1. `N >= 8` distinct completed jobs.
  2. In-sample `R^2 >= 0.50`.
  3. Leave-one-out cross-validation `LOOCV_RMSE < uncalibrated_RMSE`.
- Applied multipliers are clamped to `[0.50, 2.50]` (verified by `INV_V15_RIDGE_GATE_BYPASS`). If any gate fails, Quote v2 falls back cleanly to the uncalibrated physics model with a transparent status note.

### 5. Fail-Closed Dropbox Machine Handoff
- Direct CAM-to-controller handoff is disabled by default and activates only when `rotary-agent` starts with an explicit `--allow-handoff-dir <dir>` flag and valid Bearer token authentication.
- All filesystem writes are confined with Go 1.26 `os.OpenRoot(handoffDir)` to block symlink escapes and `..` path traversal, combined with basename-only filename validation (`alphanumeric/._-`) and a strict CNC extension allowlist (`.nc`, `.tap`, `.gcode`, `.ngc`, `.mpf`, `.txt`).
- Every program writes to `<name>.rotarytmp`, flushes with `Sync()`, and atomically renames to `<name>` so the CNC controller never reads a half-written G-code file.

### 6. Monotonic Multi-Instance Live Weld Traveler Over Gapless SSE
- Cut-complete heartbeats stream straight from the cutting table to the LAN 3D Weld Traveler using a monotonic status rank ladder (`0: pending -> 1: queued -> 2: cutting -> 3: cut -> 4: welded -> 5: inspected`).
- Multi-instance parts track explicit `cut_qty / total_qty` counts, advancing to `cutting` when `0 < cut_qty < total_qty` and reaching `cut` only when `cut_qty >= total_qty`.
- Atomic SQL `ON CONFLICT` monotonicity guards (checked by `INV_V15_TRAVELER_STATUS_REGRESSION`) prevent out-of-order replays from regressing status or exceeding `total_qty`.
- A bounded in-memory event ring with monotonic integer IDs honors `Last-Event-ID` on reconnect to replay missed heartbeats, while non-blocking subscriber channels (drop-oldest plus resync signal) keep a stalled shop tablet from blocking live ingest.

## Key Shop-Floor Takeaways
- Watch the 2D/3D Cut-Quality Heatmap root-cause tags (`ELECTRODE_WEAR_ARC_CLIMB`, `OHMIC_DIVE_CLUSTER`, `TIP_UP_HAZARD_CLUSTER`) to swap consumables or adjust slug tabbing before scrapping a heavy nest.
- Tune cut charts confidently using `Clone & Apply Cut-Chart Tune`: factory presets stay untouched, worn cartridges (`wear >= 65%`) are automatically excluded, and every change is reversible via Parametric Timeline Undo/Redo.
- Let Quote v2 earn its calibration: once 8 coherent jobs clear the `R^2` and LOOCV gates, shop-specific cycle times improve quote accuracy automatically without risking wild outliers.
- Configure `--allow-handoff-dir` on `rotary-agent` and tune thresholds (`default_thc_drift_*`, `default_ridge_*`, `default_handoff_auto_push_on_compile`, `default_traveler_live_sse_enabled`) via the right-hand `⋮` Preferences menu or MCP tools (`get_thc_drift_report`, `apply_cut_chart_tune_proposal`, `get_ridge_calibration_status`, `handoff_gcode_to_machine`, `get_traveler_live_status`).
