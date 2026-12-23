---
title: "Watch-Folder Shop Recipes, Fail-Closed BOM Gates, and Signed MTR Traceability"
date: 2027-04-15
slug: watch-folder-shop-recipes-and-mtr-traceability
description: "How RotaryCAM v1.4 automates repeat shop jobs on SMB shares, blocks silent alloy and BOM errors before cutting, and produces Ed25519-signed CWB/AWS D1.1 MTR traceability archives."
tags: [v1.4, automation, nesting, plasma-physics, fiber-laser, compliance]
author: "Raphael Randschau"
image: /blog/assets/watch-folder-shop-recipes-and-mtr-traceability-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Automate Repeat Jobs Without Risking Bad Cuts"
cta_text: "Try RotaryCAM offline on your own STEP and DXF files. Preview remnant nesting, BOM checks, and clean G-code before v1.4 ships."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Every custom fabrication shop has the same Tuesday afternoon bottleneck. Engineering drops a 34-part STEP assembly and a BOM spreadsheet onto the shop NAS (`\\nas\cut-queue\job-4182`). The CAM programmer opens the same sequence of dialogs for the tenth time that week: heal DXF gaps, map scribe layers, pick the 65 A Mild Steel chart, pull 1/4" and 3/8" drops from the remnant rack, reconcile the BOM quantities, export G-code, and dig through a shared folder to find which Mill Test Report (MTR) PDF matches heat lot `HT-260419A`.

Manual repetition burns hours, and silent fallbacks burn plate. If a BOM line lists `0.120` with no unit and gets parsed as millimeters instead of 0.120" wall DOM tube, or if a `C110 Copper` bracket quietly falls back to Mild Steel plasma amperage, you do not catch the mistake until the torch ruins a $400 sheet and a nozzle.

RotaryCAM v1.4 closes that loop with three connected systems: NAS-safe watch-folder Shop Recipes with a yellow-warning review gate, fail-closed geometric BOM matching, and Ed25519-signed MTR traceability archives.

![Three-panel engineering diagram showing NAS-safe watch-folder polling with a yellow-warning review gate, fail-closed geometric CSV BOM reconciliation and material normalization, and the three-stage acyclic Ed25519-signed MTR dossier and AAS v3.2 archive pipeline.](../assets/watch-folder-shop-recipes-and-mtr-traceability-overview.png "Watch-folder automation, fail-closed BOM gating, and signed MTR archiving in RotaryCAM v1.4 (click to zoom)")

## 1. NAS-Safe Watch Folders and the Yellow-Warning Gate

Most watch-folder tools rely on OS kernel file events. Those work on a local SSD, and they break on shop-floor SMB, CIFS, and NFS shares. Network file systems routinely drop events or fire mid-write while SolidWorks or AutoCAD is still flushing a 40 MB STEP export, causing truncated imports or duplicate runs.

In v1.4, RotaryCAM uses a built-in polling watcher with zero external dependencies. It polls all enabled watch folders on a fixed 250 ms interval, rejects symbolic links so jobs cannot escape the watched directory, ignores temporary and lock files (`.*`, `~$*`, `*.tmp`, `*.part`, `*.crdownload`), and promotes a CAD file only when:

1. File size is greater than zero.
2. Size and modification time stay unchanged across at least two consecutive polls spanning the debounce window (default: 2,000 ms).
3. RotaryCAM opens the file and computes its SHA-256 hash without an OS lock error.

Matching `<stem>.bom.csv` and `<stem>.mtr.json` sidecars are picked up alongside the CAD file: the runner verifies that `<stem>.bom.csv` is readable and non-empty, and carries the heat lot number from `<stem>.mtr.json` into the job's `<stem>.recipe.json` output summary.

The queue lives in local SQLite with crash-safe leases: workers hold a 60-second lease renewed every 15 seconds, stale leases recover on startup after a reboot, and each recipe tracks every processed file's SHA-256 hash so a power flicker never triggers duplicate runs.

Operators save their workflow configuration as a **Shop Recipe** with review gates and material rules. When a clean file arrives, the watch runner imports the part, checks the recipe's gate rules, compiles single-part G-code alongside `<stem>.recipe.json`, and writes outputs atomically through a temporary staging file before renaming into place. Full Parametric Timeline step replay and automatic BOM/vault binding inside the watch runner are staged next; today, if any recipe warning, feasibility blocker, or gate flag trips, the job stops in review with **zero exported G-code files** until an operator inspects it in Studio and clicks Resume.

## 2. Fail-Closed Geometric BOM Matching (No More Silent Fallbacks)

Real shop BOM CSVs are never clean. A single spreadsheet often mixes BWG for mechanical DOM tubing, GSG for galvanized sheet, ASME B36.10M/B36.19M nominal pipe sizes (`1/8"` through `12"`), and AISC rolled structural shapes (`C6x8.2`, `W8x18`) where the trailing number is pounds per foot, not wall thickness.

RotaryCAM v1.4 replaces loose string matching with a fail-closed geometric BOM reconciler and a two-tier pre-batch gate. Here is how it handles common shop-floor traps:

| BOM / Material Trap | Old Failure Mode | RotaryCAM v1.4 Gate Behavior |
|---|---|---|
| Bare decimal `0.120` (no unit) | Parsed as 0.120 mm or dropped as non-CAD hardware | Flagged ambiguous and skipped for human review |
| `C6x8.2` or `W8x18` channel/beam | `8.2` misread as 8.2 mm wall thickness | AISC `lb/ft` guard prevents wall-thickness misparse |
| Outer dimension off by `> 5%` | Silently matched to wrong bracket | Hard block before nesting |
| Mill sheet tolerance variance | Rigid fixed cutoff caused false rejections | Relative-dominant bound: `max(0.15 mm, 10% of nominal)` |
| Two CSV rows matching one solid | Second row overwrote first row's quantity | Many-to-one solid collision caught and blocked |
| `Copper` or `Brass` on plasma | Silently fell back to Mild Steel cut chart | Blocked on plasma; fiber laser charts built in; blocked on CO2 unless calibrated |

That last row matters on multi-process floors. A shared process-aware material normalizer maps `4130`, `AR400`, and `G90` cleanly to Mild Steel charts on plasma, while refusing to silently fall back `Copper` or `Brass` to Mild Steel. On **fiber laser** machines, `Copper`, `Brass`, and `Galvanized` stay distinct and route straight to the built-in v1.4 fiber laser cut charts (1.5 to 30 kW). On **CO2 laser** machines, those alloys also stay distinct rather than falling back to Mild Steel; because the built-in CO2 catalog covers only thin Mild Steel and Stainless Steel, preflight blocks uncalibrated reflective alloys like Copper and Brass before a job can run, matching 10.6 um CO2 laser physics.

> **Stop silent BOM and material mistakes before they reach the table.** RotaryCAM checks real 3D B-Rep geometry, remnant stock, and cut-chart limits offline on your own shop PC, with zero cloud uploads. [Download the Free Trial](../../download/thanks.html) and run your next STEP or DXF job through the preflight checks.

Before any G-code is written, the two-tier pre-batch gate runs two checks:

- **Tier A (Static Preflight):** Fast read-only check before nesting or pack generation. Verifies cut-chart minimum and maximum thickness limits, interior cutout pierce limits on edge-start-only charts, tube backwall impingement risk, uncalibrated reflective alloys on laser, and unresolved BOM discrepancies.
- **Tier B (Pre-Generation):** Runs inside the batch export worker right before final G-code generation. In strict mode (the default), any blocked profile aborts with zero G-code files emitted.

## 3. Heat-Lot Tracking Across Plate Drops and Tube Racks

Certified structural and pressure-vessel shops rarely cut an entire job from one heat lot. One project often pulls fresh mill plate (`HT-260419A`), leftover guillotine drops from last month (`HT-260112C`), and 2" x 2" HSS tubes from the bar rack (`HT-260305B`).

In v1.4, RotaryCAM tracks heat lot lineage for harvested **2D flat plate drops** and adds heat lot, mill cert reference, attached MTR PDF, and an optional parent-bar reference directly to **1D tube-rack inventory**. When you crop a remnant off a partially cut flat sheet, the child drop automatically inherits its parent remnant's heat lot and attached MTR PDF across generations, capped at 16 generations with automatic cycle checks so lineage never loops. (For multi-sheet batches that mix fresh mill plate with reserved drops in a single export, verify sheet heat assignments until full per-sheet batch harvesting lands; on 1D tube racks, heat lot and parent-bar references are recorded manually today rather than auto-inherited.)

To keep physical steel tied to digital records, v1.4 also adds `{HEAT}` and `{LOT}` scribe tokens for parts and automatic `REM-<HASH>` plus `HT:<HEAT>` scribing on harvested drops. When an operator pulls a drop back off the rack three months later, a handheld barcode wedge scanner can look up its Mill Test Report immediately using the built-in MTR lookup, stripping stray spaces and hyphens from the scanned heat code.

Every uploaded MTR PDF is stored in a local content-addressed vault, validated for a real `%PDF-` header, and capped at 25 MiB so a corrupt scan or bloated file never breaks an export.

## 4. Acyclic 3-Stage Ed25519-Signed MTR Archives and AAS v3.2

Passing a CWB W47.1, AWS D1.1, or ASME Section IX audit should not mean spending Friday afternoon manually matching heat certificates to cut lists in a binder. In the v1.4 signed archive format, RotaryCAM builds each batch archive in three strictly acyclic stages:

```text
Stage 1: Build Artifacts
  ├─ Compiled G-code programs (*.nc / *.tap)
  ├─ 02_MTR_CERTIFICATES/<heat>_<sha8>.pdf     (original mill PDFs, embedded verbatim by default)
  ├─ 00_MTR_TRACEABILITY_DOSSIER.pdf           (opt-in; CWB W47.1 / AWS D1.1 / ASME Sec. IX + QR & DataMatrix)
  └─ 01_AAS_ENVIRONMENT.json                   (opt-in; IDTA AAS v3.2 MaterialTraceability submodel)
        │
        ▼
Stage 2: Hash Everything
  └─ 00_MANIFEST.json                          (SHA-256 of every G-code & auxiliary file)
        │
        ▼
Stage 3: Sign Manifest
  └─ 00_MANIFEST.json.sig                      (Ed25519 signature over sha256(00_MANIFEST.json))
```

Because the pipeline is acyclic, there are no circular self-hashes. Original mill MTR PDFs are embedded verbatim by default. When enabled, RotaryCAM also bundles an opt-in `00_MTR_TRACEABILITY_DOSSIER.pdf` (pure Go PDF with vector QR and DataMatrix ECC200 barcodes) and an opt-in IDTA Asset Administration Shell (AAS) v3.2 JSON sidecar for ERP/MES ingestion.

The local Ed25519 signing key sits on disk with owner-only (`0600`) permissions. The built-in offline archive verifier checks the signature and every file hash, rejecting even a single flipped byte in any G-code file, MTR PDF, AAS sidecar, or manifest.

Built-in automatic traceability safety checks also run during G-code compilation and record findings into the job trace report. Three checks execute live on every compiled session today: missing heat lots on certified jobs, mixed heat lots on a single sheet, and unexpected pre-batch material fallbacks. Three additional checks (remnant heat inheritance mismatches, lineage cycles, and heat-scribe collisions) are built into the engine's verification suite and are being wired into live session data, the diagnostics badge, and watch-folder gating ahead of final v1.4 release.

## Try RotaryCAM Offline on Your Own Parts

Watch-folder Shop Recipes, fail-closed geometric BOM gating, and Ed25519-signed MTR archives are landing in RotaryCAM v1.4. You do not need to wait for v1.4 to see how RotaryCAM handles your real parts, remnant racks, and plasma or laser cut charts.

[Download the Free Trial](../../download/thanks.html) and test RotaryCAM offline on your own STEP and DXF assemblies today.
