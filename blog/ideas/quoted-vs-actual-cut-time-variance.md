# Closing the Quoting Blind Spot: Tracking Quoted vs. Actual Cut Time on the Shop Floor

**Status:** Implemented (v1.4 #8)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma and Fiber Laser (flat sheet and 4-axis rotary tube quoting and shop-floor execution analytics)

## Hook / Angle

Shops live and die on accurate quoting. If CAM quotes 14.0 minutes of cut time and the operator actually spends 19.0 minutes at the table (+35.7% variance), the shop silently bleeds margin on every repeat order until someone catches it weeks later. Most CAM packages treat quoting as a one-way estimate with no return path from the cutting table.

RotaryCAM v1.4 #8 closes that feedback loop with a 5-second operator log on the Shop Traveler and Job History views, time-weighted variance analytics in SQLite, and a zero-migration telemetry contract built to accept automated `rotary-agent` sidecar runs and feed `quote_v2` Ridge runtime calibration in v1.5.

## Outline

### 1. Why Unweighted Averages Lie on Mixed-Job Tables (Weighted Variance Math)
- Per-job variance follows strict first-principles math with zero division-by-zero magic:
  - `variance_sec = actual_sec - quoted_sec` (positive means slower or over budget; negative means faster or under budget).
  - `variance_pct = ((actual_sec - quoted_sec) / quoted_sec) * 100.0` when `quoted_sec > 0`, and SQL `NULL` when `quoted_sec <= 0` (never `NaN` or `Inf`).
- Why arithmetic mean of per-job percentages misleads fabricators:
  - A 30-second test coupon running 15 seconds long (+50%) would skew an unweighted average just as heavily as a 45-minute full-sheet production nest.
- Primary rolling KPI over the last `N` jobs (default `20`, configurable `1..500`):
  $$\text{weighted\_variance\_pct} = \frac{\sum \text{actual\_sec} - \sum \text{quoted\_sec}}{\sum \text{quoted\_sec}} \times 100$$
- Zero-estimate guard:
  - Rows with `quoted_sec <= 0` are excluded from both numerator and denominator and surfaced separately via `unquoted_sample_count`.
  - When `sumQuoted == 0`, the API returns JSON `null` rather than dividing by zero.
- Concrete worked example:
  - Job 1 (`14.0 min` quoted, `19.0 min` actual, `+35.7%`) plus Job 2 (`10.0 min` quoted, `9.5 min` actual, `-5.0%`) produces `+18.8%` weighted variance (`(28.5 - 24.0) / 24.0`), alongside `mean_abs_error_sec`, `over_threshold_count` (`|variance_pct| >= default_cut_time_variance_warn_pct`), and breakdowns by `material_family` and `machine_id`.

### 2. Physics Feature Snapshotting for Zero-Migration `v1.5` Ridge Calibration
- The SQLite `cut_time_actuals` table in `session_metadata.db` (indexed on `recorded_at DESC` and `process_id`) snapshots cut geometry and motion metrics at log time:
  - `cut_length_mm`, `pierce_count`, `rapid_length_mm`, `bevel_pass_count`, `thickness_mm`, `process_kind`, and optional hardware `arc_on_sec`.
- Because these physics features are persisted alongside `quoted_sec` and `actual_sec`, historical rows convert directly into `RuntimeCalibrationSample` records for `quote_v2` Ridge regression calibration even after old CAD/CAM sessions are purged.
- Strict separation from CAM state:
  - Logging actual table runtimes is post-execution analytics stored in SQLite; it never mutates `TimelineOpPayload`, triggers re-compilation, or invalidates verified G-code.

### 3. Idempotent Dual-Source Telemetry (`manual` vs. `rotary_agent`) and Operator Mode Safety
- One table serves both human operator logs today and v1.5's `rotary-agent` hardware sidecar via `source IN ('manual', 'rotary_agent')` and `UNIQUE (process_id, external_run_id)`.
- Collision-free manual logging vs. idempotent sidecar retries:
  - Blank `external_run_id` values are stored as SQL `NULL` (guarded by `CHECK (external_run_id IS NULL OR length(trim(external_run_id)) > 0)`), allowing multiple manual entries for the same `process_id`.
  - Automated `rotary_agent` deliveries supply a hardware run ID and deduplicate via `ON CONFLICT(process_id, external_run_id) DO NOTHING`, returning `deduplicated: true` when a retry arrives.
- Locked Operator Mode (`v1.3 #18`) and input validation:
  - `POST /api/process/{id}/cut-time-actual` remains allowlisted under locked Operator Mode while forcing `source = "manual"` and ignoring any client-supplied `quoted_sec` override.
  - Quoted duration resolves from the session's latest quote and falls back cleanly to the latest G-code `estimated_cut_time_sec` when no quote exists.
  - Non-positive `actual_sec`, negative `quoted_sec`, `NaN`, or `Inf` inputs fail fast with HTTP `400`, and accidental typos can be removed via `DELETE /api/cut-time-actuals/{id}` (`404` if missing).

### 4. Shop-Floor Ergonomics: 5-Second Logging, Locale-Safe Decimals, and Formula-Safe CSV
- Inline "Log Actual Cut Time" controls sit directly on the Shop Traveler (`weld_traveler.html`) and Job History (`index_recent_models.html`) with a `Quoted` badge (or G-code estimate fallback badge) and an immediate variance chip (`+5.0 min, +35.7%`, amber/red above threshold, green on or under target).
- Locale-safe tablet and desktop entry:
  - Uses `<input type="text" inputmode="decimal">` backed by `parseLocaleFloatRaw` so mobile and desktop browsers never block European comma decimals (`19,5`) while accepting dot decimals (`19.5`).
- Variance Summary drawer (`GET /api/cut-time-variance`):
  - Rolling KPI strip (`Jobs Logged`, `Weighted Variance %`, `Avg Abs Error`, `Out-of-Band Jobs`), filter pills (`All | Manual | Rotary Agent`, Material, Machine, Rolling Window `N`), and a sortable per-job table with `source` badges.
- Formula-safe RFC 4180 CSV export (`GET /api/cut-time-variance/export.csv`):
  - Served with `X-Content-Type-Options: nosniff` and UTF-8 BOM-free headers.
  - Neutralizes spreadsheet formula injection (leading `=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'` after trimming leading whitespace) across every string column so accounting and ERP imports stay safe from notes like `=SUM(A1)`.

### 5. Pure-Go Preferences and First-Class MCP Parity
- Three configurable defaults live in pure-Go `goOnlyFields` SQLite preferences (`preferences_cut_time_variance.go`) exposed via the `⋮` menu with zero Rust or protobuf churn:
  - `default_cut_time_variance_warn_pct` (`15.0%`), `default_cut_time_variance_rolling_window_jobs` (`20`), and `default_cut_time_auto_log_source` (`manual` or `rotary_agent`).
- First-class MCP tools (`log_actual_cut_time`, `get_cut_time_variance_report`, `export_cut_time_variance_csv`) let ERP scripts, AI shop assistants, and external automation log runtimes and audit material or machine drift over gRPC without touching the browser UI.

## Key Shop-Floor Takeaways
- Track **weighted variance %** sliced by `material_family` and `machine_id` instead of unweighted job averages so short test coupons never hide margin bleed on full-sheet nests.
- Make the 5-second Shop Traveler runtime log part of unloading the table to catch pierce-delay, rapid-rate, or consumable-changeover drift before the next repeat quote goes out.
- Set `default_cut_time_variance_warn_pct` and `default_cut_time_variance_rolling_window_jobs` via the `⋮` Preferences menu to match your shop's margin tolerance.
- Export formula-safe CSV variance reports for weekly job-costing reviews today while building a physics-snapshotted dataset that feeds automated `v1.5` Ridge runtime calibration with zero schema migration.
