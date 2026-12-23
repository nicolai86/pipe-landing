---
title: "Fair Batch Nesting Cost Splits, Instant Price Breaks, and Exact Margin Variance"
date: 2027-07-24
slug: pro-shop-batch-nesting-and-quote-variance
description: "How RotaryCAM v1.7 splits multi-order plate costs fairly, calculates quantity price breaks with saw-tooth warnings, reconciles 4-term margin variance, and prints offline remnant QR labels."
tags: [v1.7, nesting, quoting, rotary, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/pro-shop-batch-nesting-and-quote-variance-og.png
cta_kicker: "COMING IN V1.7"
cta_title: "Stop guessing batch splits and chasing lost remnants"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts with fair batch quoting, instant price breaks, and QR remnant tracking."
---

*This post is part of our **Road to v1.7** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.7.*

Nesting three customer orders onto one 5 x 10 ft sheet of 3/8 in (10 mm) A36 plate pushes utilization from 62% to 88%. The torch finishes cleanly, and then the shop-floor accounting headaches begin.

Customer A ordered a frame with a 24 x 36 in cutout. Customer B's gussets nested inside that cutout, and Customer C's brackets filled the right edge. Who pays for the skeleton? Divide sheet cost by raw bounding boxes and Customer A pays for the exact steel Customer B already bought. Zero out remnant credit and everyone overpays for a 30 x 60 in offcut heading straight back to the rack.

Then a buyer asks for 1, 10, 50, and 100-piece pricing on a 1/4 in (6 mm) 304 stainless bracket, and your nester stalls for four minutes. Worse, last week's 32% margin job closed at 14% after a tip-up forced a second sheet, and the night shift just loaded a remnant reserved for another active cutting session.

Most CAM tools fudge batch splits with crude averages or push tracking into a cloud ERP. RotaryCAM v1.7 brings multi-order cost allocation, instant quantity price breaks, exact integer-cent margin variance, and printable remnant QR labels into one offline-first workflow for plasma and fiber laser shops.

![Three-panel overview showing batch nesting cost allocation, quantity price-break analysis with saw-tooth detection, and 4-term exact integer-cent margin variance with QR remnant tracking](../assets/pro-shop-batch-nesting-and-quote-variance-overview.png "How RotaryCAM v1.7 splits multi-order plate costs, calculates quantity price breaks, and reconciles margin variance (click to zoom)")

## 1. Area-Conserving Splits and Net Material Pools

Fair batch costing starts with strict area conservation. Every nested sheet must account for its full area without double-counting:

```text
A_sheet = sum(A_net, i) + sum(A_rem, r) + A_scrap_true   (A_scrap_true >= 0)
```

For offcut recovery, RotaryCAM's flat-pack planner clips rectangular guillotine drops against nested part islands and pre-cut voids so usable plate returns to inventory. When Order B's parts nest inside Order A's interior cutout, naive bounding-box billing charges Order A for the exact steel Order B already occupies. RotaryCAM's batch cost allocator subtracts the nested child bounding-box area from the enclosing part's bounding box, and its area-conservation check flags negative scrap or double-counted nested areas before quotes go out.

```text
+-----------------------------------------------+
|  Order A Frame  (A_bbox = 1,200 sq in)        |
|   +---------------------------------------+   |
|   |  Interior Void                        |   |
|   |   [Order B Gusset 1] [Order B Gusset 2]   |
|   |   (child bboxes subtracted from A)    |   |
|   +---------------------------------------+   |
+-----------------------------------------------+
```

Instead of zeroing out usable drops, RotaryCAM computes the exact net material pool:

```text
C_mat_pool = (W_gross * P_mat) - (alpha * W_rem * P_mat) - (W_scrap * P_scrap)
```

Here, `alpha` (default `0.80`) is your remnant recovery factor, and `P_scrap` is alloy scrap salvage price. To split `C_mat_pool` across orders, each part gets a containment-subtracted effective bounding-box weight:

```text
w_eff(i) = max(A_net(i), A_bbox(i) - sum(A_bbox(j) for j in children(i)))
```

Order A never pays for the interior space Order B used, and never drops below its own true net area.

## 2. Shared Common-Line Splits, Smooth Consumables, and 0-Cent Rounding

Material is only half the invoice. Common-line cutting (CLC), consumables, and cent rounding each hide traps in multi-order nests.

- **Shared-only CLC splitting:** Cut time and assist gas split 50/50 strictly on the shared common-line cutting time (`perimeter_time + 0.5 * shared_clc_time`). Non-shared perimeter cutting stays 100% charged to its owning order.
- **Smooth proportional consumable allocation:** Pricing plasma electrodes and nozzles with a hard binary switch (`max(pierces / P_life, arc_hours / H_life)`) across the whole sheet creates severe pricing cliffs. Adding one high-pierce bracket can flip the sheet from arc-hour-limited to pierce-limited, spiking another customer's consumable charge by up to 1,400%. RotaryCAM replaces that cliff with smooth proportional sharing: each order `k` computes its own standalone wear fraction `u_k = max(P_k / P_life, H_k / H_life)` and pays its proportional share `C_cons_batch * (u_k / sum(u_j))`, so one pierce-heavy part never triggers a sudden jump on another customer's invoice.
- **2D bucket-first Hamilton rounding:** Material, cut time, gas, consumables, and setup round to integer cents bucket-first, then across orders via 2D Hamilton largest-remainder. Every customer row and cost-bucket column sums to the exact batch total with `0` cents drift.

> **Turn batch nests into clean invoices without spreadsheets.** RotaryCAM runs completely offline on your shop PC and works directly on your real STEP and DXF assemblies. [Download the Free Trial](../../download/thanks.html) to test multi-order nesting and quoting on your own plate and tube jobs.

## 3. Instant Quantity Price Breaks, Saw-Tooth Cliffs, and Sort-Bin Routing

Quoting `1, 10, 50, 100` tiers should not lock up the workstation while a nester re-packs hundreds of parts from scratch. Given how many parts fit on one full sheet or stick (default `8` parts per stock), along with stock cost, setup cost, and per-part cutting cost, RotaryCAM v1.7 computes every quantity tier immediately using full-stock rounding (`stocks = ceil(Q / parts_per_stock)`), charging full stock cost whenever a partial remainder spills onto an extra sheet or stick.

Fast tier tables also expose **saw-tooth unit-price inversions**. If a 5 x 10 ft sheet fits 9 parts, quoting 10 parts spills 1 part onto a mostly empty second sheet, making 10 pieces cost *more* per part than 9. Whenever an ordered tier's unit cost jumps above the previous tier, RotaryCAM flags a saw-tooth price inversion and recommends the nearest full-stock quantity (`ceil(Q / parts_per_stock) * parts_per_stock`, or `18` parts here) so your estimator can quote a full-sheet tier at a lower unit price.

For shops with automated part unloading, batch allocation automatically assigns numbered sort bins (`BIN-01`, `BIN-02`, and so on) and routes parts to manual pallet unloading whenever a part uses breakoff tabs or exceeds your machine's maximum chute dimension.

## 4. Exact 4-Term Margin Variance and Safe Batch CSV Export

Winning a quote only helps if the shop can pinpoint why a job ran over budget and export clean numbers to accounting.

**Exact 4-term telescoping variance:** RotaryCAM compares quoted versus actual job costs in exact integer cents across four shop-floor buckets, so every dollar of overrun reconciles with zero rounding drift. A configurable margin-alert threshold (default `10.0%`) flags jobs that slip past target margin:

| Variance Term | Floor Cause | Example Delta |
|---|---|---:|
| `dC_speed` | Feedrate overrides, pierce delays, slow bevel ramps | `+$42.10` |
| `dC_handling` | Extra load/unload, crane waits, manual sorting | `+$18.50` |
| `dC_cons` | Extra pierces, arc restarts, higher gas flow | `+$9.40` |
| `dC_rework` | Scrapped parts or extra plate consumption | `+$165.00` |
| **Total (`C_actual - C_quoted`)** | **Exact telescoping sum (0-cent residual)** | **`+$235.00`** |

**Safe batch allocation CSV export:** Multi-order 2D batch splits export directly to CSV (order ID, customer, sort bin, material, cut time, gas, consumables, setup, and total cost). Text cells automatically neutralize spreadsheet formula triggers (`=`, `+`, `-`, `@`, `|`, tab, carriage return, and newline, even after leading spaces) so customer names cannot execute formulas in Excel, while numeric cost columns stay clean.

On the backend roadmap, the core engine already models batch allocation and quote-approval snapshots for deterministic offline replay, while full database-backed Quote-to-Job dispatch, remnant reservation locking across undo, and live table telemetry joins are slated for a follow-up milestone.

## 5. Offline Remnant QR Labels and Conflict-Guarded Scan-Back

Right after unloading a usable drop, RotaryCAM prints adhesive QR labels across four standard formats (4x2 and 4x6 thermal rolls, A4 2x7, and Letter 2x5 Avery sheets). Label grids stay locked to the sheet geometry so printers never spit out blank overflow pages, and alloy and material names render cleanly without garbled characters.

To keep codes coarse and scannable on oily, mill-scale steel, payloads stay strictly within `213` bytes (QR Version 10, Level M). Long text trims cleanly at whole character boundaries before encoding, and if a label still runs long, RotaryCAM sheds lower-priority fields in a fixed order: notes and heat ID first, then dimensions, and finally the alloy label, falling back to the core remnant URL (or a compact `REM:<id>` tag for very long IDs).

Scanning the full URL, the compact `REM:<id>` tag, or even a bare remnant ID runs through one unified scanner check that rejects any drop already consumed, archived, or reserved by another active cutting session.

## Shop-Floor Defaults and Local Automation

Every quoting and labeling control includes a `⋮` Preferences menu so shops can save their own defaults across sessions, including remnant recovery factor (default `0.80`), effective bounding-box weighting, margin-variance alert threshold (default `10.0%`), label sheet layout (default 4x2 thermal), and optional opt-in defaults for shared-only common-line splits, smooth consumable allocation, and automated sort-bin routing.

For CAM engineers building local quoting scripts or shop-floor integrations, RotaryCAM's local MCP interface exposes five stateless, read-only tools covering multi-order batch cost allocation, quantity price-break calculation, 4-term margin variance analysis, remnant QR label PDF rendering, and remnant QR scan validation.

## Try RotaryCAM on Your Own Parts

You do not need a cloud ERP to quote accurately and stop losing remnants on the rack. Run a real multi-part STEP or DXF job through RotaryCAM offline and inspect the nests, G-code, and cost breakdown yourself.

[Download the Free Trial](../../download/thanks.html)
