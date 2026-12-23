# Migrating Legacy Plasma Cut Charts Without Losing Five Years of Shop Tuning

**Status:** Implemented (v1.2 #16)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma (default) and fiber laser cut-chart presets imported from SheetCAM `.tools`, Hypertherm ProNest CSV, and FastCAM CSV (excludes encrypted binary databases and Lua `.scpost` script execution)

## Hook / Angle

Post-processors (`.scpost`) are only half the friction when switching CNC plasma CAM software. The real shop-floor asset is five years of hand-tuned cut charts: measured kerf widths on your own slats, pierce delays dialed in for mill scale, and THC arc voltages tuned for your gas supply and consumable wear. Re-typing 150 presets into a new CAM system invites silent `25.4x` unit mistakes, half-kerf radius offsets, or overwritten factory charts. RotaryCAM v1.2 #16 removes that switching barrier with deterministic multi-dialect parsing, physical hazard checks, side-by-side conflict diffs, and atomic SQLite rollback.

## Outline

### 1. Multi-Dialect Sniffing and SheetCAM `.tools` Metric-Default Parsing
- Auto-detect `sheetcam_tools`, `pronest_csv`, and `fastcam_csv` from filename extensions (`.tools`, `.ini`, `.csv`, `.txt`) and the first 8 KiB of content.
- Enforce a `4 MiB` upload cap and `2,000`-row sanity limit, returning explicit format guidance on unrecognized files instead of silent partial parses.
- Decode SheetCAM `.tools` as UTF-8 with Windows-1252 fallback for legacy Windows exports, parsing case-insensitive `[ToolN]` INI sections and stripping `;` / `#` comments.
- Support both compact and spaced SheetCAM TNG keys (`Kerf width=` / `KerfWidth=`, `Feed rate=` / `FeedRate=`, `Pierce height=` / `PierceHeight=`, `Pierce delay=` / `PierceDelay=`, `Cut height=` / `CutHeight=`, `Preset volts=` / `CutVolts=`, `CutCurrent`, `PlungeRate`, `EndDelay`).
- Filter strictly for plasma entries (`Type=Plasma`, `Type=4`, or `Class=PlasmaTool`) and surface milling, drilling, or router tools as explicit `skipped_non_plasma` warnings.
- Prevent the classic SheetCAM TNG unit trap: SheetCAM stores numeric fields in native metric (`mm`, `mm/min`, `s`) even when the tool name contains inches (such as `1/4" MS 65A`). The parser defaults to metric, never infers imperial from tool names, and switches to inches only on an explicit file-level directive or operator `unit_override`.

### 2. ProNest and FastCAM CSV Header Resolution and Locale Normalization
- Sniff delimiters (`,`, `;`, `\t`), strip UTF-8 BOM markers, scan past vendor preamble rows to locate the true header row, and detect optional unit subheader rows (`ipm`, `mm/min`, `in`, `mm`, `ms`, `s`) directly beneath column names.
- Parse numbers with `ParseLocaleFloat` so European comma-decimal exports (`;`-delimited CSVs) import cleanly without truncation.
- Normalize fractional and gauge thicknesses (`11ga`, `3/16"`, `0.250`) alongside legacy material aliases (`MS`, `CRS`, `A36` to `Mild Steel`; `304`, `SS` to `Stainless Steel`; `AL`, `5052` to `Aluminum`).
- Separate primary cut feedrate columns from lead-in or small-hole slowdown columns so secondary slowdown speeds never overwrite `cut_speed_mm_per_min`.
- Flag ambiguous tool names lacking a parseable thickness or material as `needs_review` in the preview table so operators fix them inline before applying, rather than guessing silently.

### 3. Canonical Unit Normalization and Physical Hazard Guards
- Convert every imported preset into canonical metric `CutPreset` storage using exact factors while preserving source provenance and showing active display units side by side:
  - Length: `1 in = 25.4 mm` exact (rounded to 4 decimal places).
  - Feedrate: `1 ipm = 25.4 mm/min` exact (`mm/s * 60`, `m/min * 1000`).
  - Time: `ms / 1000` seconds.
- Reject negative, `NaN`, or zero-feedrate rows as hard errors and validate physical bounds:
  - `thickness_mm`: `(0, 150]`, `kerf_mm`: `[0, 10]`
  - `pierce_height_mm`, `cut_height_mm`: `[0, 50]`, `pierce_delay_sec`: `[0, 30]`
  - `cut_speed_mm_per_min`: `(0, 30000]`, `arc_voltage_v`: `[0, 400]`, `amperage`: `[0, 600]`
- Catch two costly plasma failure modes before a single arc strikes:
  - **Half-kerf warning:** triggers when `kerf_mm < 0.5` on `>= 45A` plasma, catching exports that stored kerf radius offset instead of full kerf width.
  - **Torch-crash warning:** triggers when `pierce_height_mm < cut_height_mm`, catching inverted height columns that would drive the shield into the plate on pierce.

### 4. Side-by-Side Conflict Diffs and Built-In Preset Protection
- Match imported rows against existing custom presets using the composite conflict key `(source, process_kind, canonical_material, round_thickness_0.1mm, amperage, consumable_type)` with a `1e-3` numeric tolerance for `identical` rows.
- Classify every row in the preview as `new`, `identical`, `conflict` (rendering side-by-side `Current -> Imported` delta cells), or `skipped_non_plasma` / `error`.
- Offer three explicit apply modes:
  1. `merge_keep_existing`: insert `new` rows only and keep existing presets on `conflict`.
  2. `merge_overwrite`: insert `new` rows and update existing custom presets on `conflict`.
  3. `replace_source`: replace all custom presets scoped strictly to the target `source` name inside one transaction.
- Enforce `AND is_builtin = 0` directly in SQL across every update, delete, and rollback path so built-in factory charts can never be modified or wiped.

### 5. Atomic SQLite Rollback, Concurrency Safety, and MCP Parity
- Record every applied migration in `cut_chart_import_batches` (retaining the last 50 batches) with per-row `before_json`, `after_json`, and SHA-256 `after_hash` snapshots in `cut_chart_import_snapshots`.
- Execute 1-click rollback inside a single `BEGIN IMMEDIATE` SQLite transaction:
  - Verify each affected preset's current hash against `after_hash` and return `409 Conflict` if an operator manually edited a preset after import (unless `force: true` is explicitly confirmed).
  - Reject double-rollback with `409 Conflict`.
  - Delete inserted rows, restore updated or deleted rows from `before_json`, and restore `active_preset_id` if the active chart was removed.
- Expose full parity across the Cut Charts migration modal (with 3-dot `UserPreferences` defaults for `CutChartImportDefaultUnits` and `CutChartImportConflictMode`), HTTP routes (`/api/cut-charts/migrate/*`), and four MCP tools (`preview_legacy_cut_chart`, `import_legacy_cut_chart`, `list_cut_chart_import_batches`, `rollback_cut_chart_import`).

### 6. Shop-Floor Verification Before Cutting Production Plate
- Walk through a 60-second verification workflow: import the legacy `.tools` or CSV file, resolve any `needs_review` or hazard warnings in the side-by-side diff, and cut a single calibration coupon with an interior bolt hole and outer square.
- Measure finished hole diameter and edge squareness to confirm full-kerf compensation, pierce delay, and THC voltage match legacy table behavior before running production nests.

## Key Shop-Floor Takeaways
- Never assume an inch-named SheetCAM tool stores inch numbers: check the preview unit badges before applying so you avoid a `25.4x` kerf or feedrate blowup.
- Watch for half-kerf (`< 0.5 mm` at `>= 45A`) and inverted pierce-height warnings in the diff preview, and verify one test coupon before cutting production plate.
- Use `merge_keep_existing` or `merge_overwrite` for incremental chart updates, and reserve `replace_source` for clean re-syncs of a single legacy torch family; built-in charts stay protected in all modes.
- Treat legacy migration as risk-free: every import batch stores SHA-256-checked snapshots and supports 1-click atomic rollback (via the Import History tab or `rollback_cut_chart_import` in MCP) without losing your previously active preset.
