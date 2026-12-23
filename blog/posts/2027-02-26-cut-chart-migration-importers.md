---
title: "Migrating Legacy Plasma Cut Charts Without Losing Five Years of Shop Tuning"
date: 2027-02-26
slug: cut-chart-migration-importers
description: "Import SheetCAM .tools, Hypertherm ProNest CSV, and FastCAM cut charts into RotaryCAM with metric-safe parsing, physical hazard guards, side-by-side diffs, and 1-click atomic SQLite rollback."
tags: [v1.2, plasma-physics, thc, post-processors, fiber-laser]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Bring Five Years of Shop Cut Charts to RotaryCAM"
cta_text: "Import SheetCAM .tools, ProNest CSV, and FastCAM tables with automatic unit checks, hazard guards, and 1-click rollback."
image: /blog/assets/cut-chart-migration-importers-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Importing a post-processor (`.scpost`) is only half the work when you move a plasma table to new CAM software. The real shop-floor asset sitting on your old PC is five years of hand-tuned cut charts.

Factory manuals give you a starting point for clean A36 plate on new consumables. They do not know that your 1/4" mild steel table runs 129 V instead of 133 V because of your compressor dryer, that your 3/8" plate needs a 0.75 s pierce delay for heavy mill scale, or that your 65A fine-cut kerf measures 1.52 mm on your slats. Re-typing 150 presets from SheetCAM, ProNest, or FastCAM is slow and dangerous. One missed decimal or wrong unit toggle turns a 1.5 mm kerf into 38.1 mm, cuts bolt holes undersized by half a kerf, or drives a shield into 11ga sheet on pierce.

In RotaryCAM v1.2, Cut-Chart Migration Importers eliminate manual re-entry. You drop in your legacy `.tools` or `.csv` file, review every unit conversion and conflict side by side, and apply the batch with 1-click atomic rollback if anything looks off.

![Three-panel technical overview of Migrating Legacy Plasma Cut Charts Without Losing Five Years of Shop Tuning](../assets/cut-chart-migration-importers-overview.png "Migrating Legacy Plasma Cut Charts Without Losing Five Years of Shop Tuning (click to zoom)")

## 1. The SheetCAM `.tools` Unit Trap and Dialect Sniffing

When you upload or paste a legacy cut table (up to 4 MiB and 2,000 rows), RotaryCAM inspects the filename extension (`.tools`, `.ini`, `.csv`, `.txt`) and the first 8 KiB of content to classify the dialect automatically: `sheetcam_tools`, `pronest_csv`, or `fastcam_csv`. Unrecognized formats return explicit guidance rather than silently importing partial rows.

SheetCAM `.tools` files have three quirks that break naive INI parsers:

1. **Legacy Windows encoding:** Older SheetCAM exports frequently use Windows-1252 rather than UTF-8 (for example, degree symbols or smart quotes in tool notes). RotaryCAM decodes UTF-8 first and falls back to Windows-1252 automatically.
2. **Spaced keys and mixed shop tools:** SheetCAM TNG writes both compact keys (`KerfWidth=`, `FeedRate=`, `CutVolts=`) and spaced keys (`Kerf width=`, `Feed rate=`, `Preset volts=`), and shops often keep router, drill, and plasma tools in the same `.tools` table. The parser matches both key styles, strips `;` and `#` comments, and accepts plasma and jet-style entries (`Type=Plasma`, `Type=4`, `Type=jet`, `Class=PlasmaTool`, `Class` values containing `jet` or `laser` such as `JetTool`, or untyped `[ToolN]` sections that define `kerfwidth`, `kerf`, `pierceheight`, or `cutheight`). All accepted `.tools` entries import with `process_kind: "plasma"` (whereas CSV rows with `fiber`, `laser`, or `co2` in a `Process` column map to `fiber_laser` or `co2_laser`). Milling and drilling tools are never dropped silently; they appear in the preview as `skipped_non_plasma` warnings.
3. **The metric-storage trap:** SheetCAM TNG stores numeric values in native metric (`mm`, `mm/min`, `s`) inside the `.tools` file even when the shop works in inches and names the tool `1/4" MS 65A`.

A naive importer sees `1/4"` in the tool name, assumes the numbers below it are imperial, and multiplies everything by `25.4`. Suddenly your `1.50 mm` kerf becomes `38.1 mm`, and your `2200 mm/min` feedrate becomes `55,880 mm/min`. RotaryCAM defaults SheetCAM `.tools` numeric parsing strictly to metric, never infers imperial from tool names, and switches to inches only on an explicit file-level directive or operator `unit_override`.

## 2. ProNest and FastCAM CSV Normalization

ProNest and FastCAM CSV exports bring a different set of headaches. Vendor exports routinely prepend title or metadata preamble rows before the real column headers, place a separate unit subheader row (`ipm`, `mm/min`, `in`, `mm`, `ms`, `s`) right beneath the header names, or export semicolon-delimited files with European comma decimals (`1,52` instead of `1.52`).

```text
  Legacy File (.tools / ProNest CSV / FastCAM CSV)
        |
        v
  [1] Sniff dialect + delimiter (, ; \t) + strip UTF-8 BOM / Win-1252 fallback
        |
        v
  [2] Scan past preamble rows -> locate header row + optional unit subheader
        |
        v
  [3] Parse numbers (dot & comma decimals) + separate primary vs lead-in feedrate
        |
        v
  [4] Normalize material aliases & fractional/gauge thickness (11ga, 3/16", 0.250)
        |
        v
  [5] Canonical metric conversion + physical hazard guards -> Diff Preview
```

Two details save real cut quality here:

- **Primary feedrate isolation:** ProNest and FastCAM tables often include lead-in or small-hole slowdown columns. The header resolver separates primary cut feedrate from slowdown columns so a 60% hole speed never overwrites `feed_rate`.
- **Material and gauge normalization:** Legacy aliases map to canonical materials (`MS`, `CRS`, `A36` to `Mild Steel`; `304`, `SS` to `Stainless Steel`; `AL`, `5052` to `Aluminum`), and fractional or gauge thicknesses (`11ga`, `3/16"`, `0.250`) convert to millimeters. If a SheetCAM tool name lacks a parseable thickness or material, RotaryCAM flags it as `needs_review` for inline editing instead of guessing.

## 3. Canonical Units and Physical Hazard Guards

Every imported preset converts into canonical metric storage using exact factors (`1 in = 25.4 mm`, `1 ipm = 25.4 mm/min`, `ms / 1000` seconds), rounded to 4 decimal places, while preserving source provenance. All preview rows, inline edits, and `Current -> Imported` deltas render in canonical metric units (`mm`, `mm/min`, `s`, `V`).

Before you click Apply, every row runs through physical validation (hard errors block negative, `NaN`, `Inf`, or `feed_rate <= 0` values, plus missing `material` or `thickness_mm <= 0` at Apply time) alongside soft upper-bound warnings and two plasma-specific hazard guards:

| Check | Rule | What It Catches on the Table |
| :--- | :--- | :--- |
| **Hard errors** | Negative, `NaN`, or `Inf` values, `feed_rate <= 0`, or missing `material` / `thickness_mm <= 0` at Apply | Corrupt rows, missing required fields, or zero-feedrate stalls |
| **Upper-bound warnings (`high_*`)** | `thickness > 150 mm`, `kerf_width > 10 mm`, `heights > 50 mm`, `delay > 30 s`, `feed_rate > 30,000 mm/min`, `volts > 400 V`, `amps > 600 A` | Likely `25.4x` unit blowups or extreme outliers (emits soft warnings while leaving rows checked and importable if intentional) |
| **Half-kerf warning** | `kerf_width < 0.5 mm` on `>= 45A` plasma | Legacy exports that stored kerf radius offset instead of full kerf width, which cuts every bolt hole undersized and every part oversized |
| **Torch-crash warning** | `pierce_height < cut_height` | Swapped pierce and cut height columns that would slam the shield into the plate during pierce |

> **Stop re-typing cut charts by hand.** RotaryCAM imports your existing SheetCAM, ProNest, and FastCAM parameters with built-in unit checks and torch-crash guards so your first cut on a new CAM system matches the kerf and THC voltage your table already runs. [Download the Free Trial](../../download/thanks.html)

## 4. Side-by-Side Conflict Diffs and Built-In Chart Protection

Imported rows are matched against your existing custom presets using a composite conflict key:

`(source, process_kind, canonical_material, round_thickness_0.1mm, amperage, consumable_type)`

RotaryCAM compares six core cutting parameters (`feed_rate`, `kerf_width`, `pierce_height`, `pierce_time_seconds`, `cut_height`, and `cut_voltage`) within a `1e-3` tolerance. When all six match, the row classifies as `identical` (changes to non-compared fields such as `gas_pressure` or `name` still classify as `identical`). Any difference across those six parameters classifies as `conflict` and renders side-by-side `Current -> Imported` delta cells in the preview modal. You pick one of three explicit apply modes:

1. **`merge_keep_existing`**: Insert `new` rows only; leave existing custom presets untouched on `conflict`.
2. **`merge_overwrite`**: Insert `new` rows and update existing custom presets where keys collide.
3. **`replace_source`**: Replace all custom presets belonging to that specific `source` name inside a single transaction, leaving other torch families untouched.

Across every update, delete, and rollback query, RotaryCAM enforces `AND is_builtin = 0` directly in SQL. Built-in factory charts are read-only by construction and cannot be modified or wiped by any migration mode.

## 5. Atomic SQLite Rollback and Full MCP Parity

Testing a new cut-chart import should carry zero risk. Every applied migration writes a batch record to `cut_chart_import_batches` (retaining the last 50 batches) alongside row-level `before_json`, `after_json`, and SHA-256 `after_hash` snapshots in `cut_chart_import_snapshots`.

Clicking **Rollback** in the Import History tab executes inside a single `BEGIN IMMEDIATE` SQLite transaction:

- It hashes each affected preset and compares it against `after_hash`. If an operator manually tuned a preset after the import, rollback stops with `409 Conflict` instead of silently clobbering newer shop edits (requiring an explicit `force: true` confirmation to override).
- Double-rollback attempts are rejected cleanly with `409 Conflict`.
- Inserted rows are deleted, updated or deleted rows are restored from `before_json`, and `active_preset_id` is restored if the rollback removes your currently selected chart.

Both import defaults (`CutChartImportDefaultUnits` and `CutChartImportConflictMode`) include the right-hand 3-dot (`⋮`) User Preferences menu so your preferred units and merge mode stick across sessions. For automated shop pipelines, all four workflows are exposed in the Cut Charts modal, over HTTP (`/api/cut-charts/migrate/*`), and through RotaryCAM's MCP server (`preview_cut_chart_import`, `import_cut_charts`, `list_cut_chart_import_batches`, `rollback_cut_chart_import`).

## 6. Verify on One Coupon Before Cutting Production Plate

Even with deterministic parsing and hazard guards, good shop practice takes 60 seconds:

1. Import your `.tools` or CSV file and resolve any `needs_review`, half-kerf, or pierce-height warnings in the preview diff.
2. Cut a single test coupon containing one exterior square and one interior bolt hole (for example, a 100 mm square with a 16 mm bore on your most common plate thickness).
3. Measure outer width, inner hole diameter, and edge squareness with calipers. If they match your legacy table, your chart library is ready for production. If you spot a global offset, roll back in one click, adjust the affected values inline (or switch the unit override to Imperial if a metric-default file actually stores inches), and re-import.

## Try RotaryCAM Offline With Your Own Cut Charts

Your tuned kerf widths, pierce delays, and THC voltages belong on your table, not trapped inside legacy CAM software. Download RotaryCAM and run it completely offline on your own STEP, DXF, and legacy cut-chart files before you ever strike an arc on production plate.

[Download the Free Trial](../../download/thanks.html)
