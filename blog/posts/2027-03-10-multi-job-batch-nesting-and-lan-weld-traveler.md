---
title: "Multi-Job Batch Tracking, Exact-Cent Cost Splits, and LAN Weld Travelers"
date: 2027-03-10
slug: multi-job-batch-nesting-and-lan-weld-traveler
description: "Group customer jobs in SQLite, split shared stock costs to the exact cent with Hamilton allocation, and track part status on a gloved-hand LAN weld traveler."
tags: [v1.3, nesting, quoting, rotary, weldments]
author: "Raphael Randschau"
image: /blog/assets/multi-job-batch-nesting-and-lan-weld-traveler-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Split shared sheet costs cleanly and track fit-up"
cta_text: "Test RotaryCAM offline on your own STEP and DXF assemblies. Estimate cuts, split batch costs, and track shop-floor weld status."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

It is Tuesday afternoon in a busy job shop. Three customers ordered 1/4-inch A36 mild steel brackets, gussets, and baseplates. Job 101 needs 38% of a 4x8 sheet, Job 102 needs 29%, and Job 103 needs 24%. Grouping those jobs together saves plate and setup time, but it immediately raises two headaches: splitting the shared material bill fairly without penny-rounding drift, and tracking which parts have been cut, tacked, and welded once they leave the slats.

RotaryCAM v1.3 builds the core plumbing for both workflows: **SQLite-backed multi-job batch records with exact-cent Hamilton cost splitting**, paired with a **touch-first offline LAN Weld Traveler** for shop-floor status tracking.

![Three-panel engineering diagram illustrating multi-job batch grouping on the left, Hamilton largest-remainder cent allocation in the center, and a gloved-hand LAN weld traveler checklist with Cut, Tacked, and Welded status buttons on the right.](../assets/multi-job-batch-nesting-and-lan-weld-traveler-overview.png "Group customer jobs in SQLite, split shared costs to the exact cent, and track Cut, Tacked, and Welded status on any shop tablet (click to zoom)")

## 1. Persisting Multi-Job Batches and Provenance Foundations

Tracking which parts belong to which customer job starts with durable local storage.

In v1.3, `POST /api/batches` persists batch manifests and member rows inside local SQLite (`shop_config.db`) across two tables: `multi_job_batches` and `multi_job_batch_members`. Each member row records its job identifier, part metadata, quantity, area, and perimeter so downstream cost splitting and reporting stay grounded in one local database.

```text
[Job 101] --+
[Job 102] --+--> POST /api/batches --> shop_config.db
[Job 103] --+                          (multi_job_batches, multi_job_batch_members)
                                               |
                         +---------------------+---------------------+
                         v                                           v
               ComputeBatchCostSplit                       LAN Weld Traveler
            (Hamilton cent allocation)                (GET /traveler/{session_id})
```

Today, this layer focuses on batch persistence and cost allocation rather than automated multi-session geometry merging. There is no Production Queue UI, no one-click "Nest Batch" hydration button, and no `CreateMultiJobBatchSession` gRPC merger yet.

On the Rust IR side, `StockInfo` already carries optional additive provenance fields (`source_job_id`, `source_customer_name`, and `job_part_label`) for future batch-merged sessions. Live multi-part pack runs check material consistency through `S2_PACK_MULTI_MATERIAL_CONTAMINATION`. A dedicated batch invariant module (`check_batch_nesting_invariants` in `rotary-ir`) also defines `S3_BATCH_MIXED_STOCK_MISMATCH` and `S3_BATCH_JOB_SCRIBE_COLLISION`, though those checks are not yet wired into `execute_pipeline` or `gcode_exec`, and IR invariants record diagnostic violations rather than blocking G-code emission.

## 2. Scribe Tag Preferences and Single-Session Shop Travelers

To prepare for automated batch part tagging, user preferences in v1.3 include `default_batch_job_scribe_format` (defaulting to `"{job}-{part}"`) alongside `StockInfo.job_part_label`.

Currently, no engine service populates `job_part_label`, and `synthesize_all_label_features` resolves scribed text from `settings.custom_part_label`, `stock.part_name`, or `fallback_label`. Likewise, `S3_BATCH_JOB_SCRIBE_COLLISION` inspects pre-set boolean flags (`inside_part_interior`, `overlaps_cutout`) and duplicate tag strings on `BatchJobScribeTag` rather than running geometric polygon containment checks.

For printed paperwork, `RenderShopTravelerPDF` continues to generate single-session Shop Travelers at `/process/{id}/bom/traveler.pdf`. A combined multi-job Batch Traveler PDF with per-job sort bins (`Bin A`, `Bin B`, `Bin C`) is not part of this release.

> **Stop losing margin to spreadsheet rounding and lost parts.**
> Even before full multi-session auto-merging lands, exact-cent batch cost splits and live shop-floor part status eliminate manual spreadsheet math and bench-side guesswork. Test RotaryCAM offline on your own STEP and DXF parts today: [Download the Free Trial](../../download/thanks.html).

## 3. Exact-Cent Cost Splitting with Hamilton Largest-Remainder Allocation

When three customers share one 4x8 sheet of 1/4-inch A36 plate, splitting a shared material or batch cost by hand often leaves a `$0.01` or `$0.02` rounding discrepancy between the individual job shares and the batch total.

In v1.3, `shopconfig.ComputeBatchCostSplit` (in `batch_nesting.go`) takes a caller-supplied `total_cost` scalar, prorates it across the batch's member rows in `shop_config.db`, and sums the allocated cents per job. Allocation supports area-based weighting (`"net_area_pro_rata"` and `"bbox_pro_rata"`, both weighted by `AreaMm2 * qty`) and perimeter-based weighting (`"length"`, weighted by `PerimeterMm * qty`). It splits that single total cleanly without tallying direct toolpath costs (pierces, arc-on, gas, electricity, bevel/marking), applying remnant credits, or exporting separate customer Quote PDFs.

Here is a worked example splitting a `$168.00` shared steel cost across three jobs by net area share:

| Customer Job | Net Area Share | Exact Pro-Rated Share | Floor (Cents) | Remainder | Final Steel Billed |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **J101 (Acme)** | 41.67% | $70.0056 | $70.00 | 0.56c (+1c) | **$70.01** |
| **J102 (Northstar)** | 31.94% | $53.6592 | $53.65 | 0.92c (+1c) | **$53.66** |
| **J103 (Ridgeway)** | 26.39% | $44.3352 | $44.33 | 0.52c (+0c) | **$44.33** |
| **Batch Total** | **100.00%** | **$168.0000** | **$167.98** | **+2c allocated** | **$168.00** |

Instead of rounding each customer independently, RotaryCAM uses **Hamilton (largest-remainder) cent allocation**: every member receives its integer cent floor first, and any leftover pennies are awarded in descending order of fractional remainder before rolling up by job. The invariant `sum(JobShares) == BatchTotal` holds to the exact cent, every time.

## 4. Gloved-Hand LAN Weld Travelers for the Shop Floor

Once parts come off the plasma table, welders need a fast way to check off progress without walking back to the CAM PC or fighting tiny dropdowns with MIG gloves on.

In v1.3, RotaryCAM serves a dedicated, offline 2D touch-checklist route over your local network: `GET /traveler/{session_id}`, backed by `GET/PUT /api/traveler/{session_id}/status`.

There is no cloud login, no external CDN, and no heavy 3D canvas overhead on the traveler page. Parts render as an alphabetically sorted 2D card list built for touch screens:

- **Gloved-hand status buttons:** Each part card displays `48x48 px` minimum touch targets (`min-height: 60px` in gloved mode) for **Cut**, **Tacked**, **Welded**, and a one-tap **Next: \<Status\>** advance button.
- **Quick navigation and defaults:** The header includes an **Open Session** link back to the main workspace and a **Batch & Traveler Defaults** section for shop preferences.
- **Direct SQLite persistence:** Status changes save straight to the `weld_traveler_part_status` table in `shop_config.db` via `ON CONFLICT(session_id, part_id) DO UPDATE` (last-write-wins overwrite, with no optimistic concurrency or `localStorage` offline queue).

If your welder needs interactive 3D assembly visuals, RotaryCAM offers a separate 3D step-motion fit-up view at `GET /process/{id}/fitup-packet` (which does not track `Cut/Tacked/Welded` statuses). Note also that the printed Shop Traveler PDF cover QR currently encodes `/?process_id=<PID>&lot=<LOT>` rather than reading `default_traveler_qr_target` or linking directly to `/traveler/{session_id}`.

For LAN connectivity, `pipe-web` binds to `0.0.0.0:<port>` by default (port `3000`) with no `--listen` CLI flag required, so tablets on the shop Wi-Fi can open `/traveler/{session_id}` right away. When you want to restrict LAN writes, enabling **Operator Mode** (`AutoLockLAN` / `Enabled`) locks down LAN access.

## 5. Local Persistence and `rotarycam-mcp` Automation

Multi-job batch CRUD mutates `shop_config.db` directly rather than recording a parametric timeline operation (there is no `ConfigureMultiJobBatch` op in `TimelineOpPayload`).

For shops automating quoting or floor tracking through AI agents or local scripts, `rotarycam-mcp` exposes four dedicated tools:

- `manage_multi_job_batch`
- `compute_batch_cost_split`
- `get_weld_traveler_status`
- `update_weld_traveler_status`

Neither `/api/batches` nor `/traveler/{session_id}` is gated behind a Pro Shop license check, so every shop running RotaryCAM can use batch tracking, exact-cent cost splits, and the LAN Weld Traveler out of the box.

## Try RotaryCAM on Your Own Parts Today

Multi-job batch tracking, Hamilton exact-cent cost splitting, and the gloved-hand LAN Weld Traveler arrive in RotaryCAM v1.3. Drop your own STEP weldments or flat DXF parts into the current offline build today, inspect the 3D simulator, and verify G-code right on your shop PC.

[Download the Free Trial](../../download/thanks.html)
