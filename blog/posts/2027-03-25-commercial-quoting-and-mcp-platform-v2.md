---
title: "Setup-Amortized Quantity Breaks, Floor-Calibrated Runtimes, and Unit-Safe WebMCP"
date: 2027-03-25
slug: commercial-quoting-and-mcp-platform-v2
description: "How RotaryCAM v1.3 replaces flat-rate guesswork with setup-amortized quantity breaks, hard feasibility gates, floor-calibrated runtimes, and unit-safe browser WebMCP."
tags: [v1.3, quoting, nesting, travelers, webmcp, calibration]
author: "Raphael Randschau"
image: /blog/assets/commercial-quoting-and-mcp-platform-v2-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Quote Real Nests and Guard Your Shop Floor"
cta_text: "Test RotaryCAM offline on your own STEP and DXF jobs. Price quantity breaks, catch infeasible cuts early, and export traceable travelers."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

A customer emails a STEP assembly of 10 mm (3/8 in) mild steel gussets and 50x50x5 mm HSS brackets and asks for quotes at quantities of 1, 10, and 50. Most shops handle that in one of two painful ways. Either you multiply a 1-piece quote straight by 50 and price yourself out of the job because fixed setup time gets billed 50 times over, or you guess a flat volume discount and lose money when extra pierces and bevel passes eat your margin.

Two more hazards sit right beside bad pricing. A part that exceeds table travel, machine thickness capacity, or press-brake tonnage can slip into a customer quote unless caught by hand. And as shops adopt browser-based AI helpers to inspect 3D parts and speed up quoting, a unit mismatch between inches and millimeters can introduce a silent `25.4x` error.

RotaryCAM v1.3 addresses all three together: setup-amortized quantity breaks with clean cent reconciliation, hard machine feasibility gates paired with floor-calibrated runtimes, and unit-safe browser WebMCP inspection.

![Three-panel engineering diagram showing setup-amortized quantity breaks with exact cent reconciliation, local floor-calibrated runtimes, and unit-safe browser WebMCP inspection with machine feasibility gates](../assets/commercial-quoting-and-mcp-platform-v2-overview.png "Commercial quoting v2, local runtime calibration, and unit-safe WebMCP inspection in RotaryCAM v1.3 (click to zoom)")

## 1. Setup-Amortized Quantity Breaks and Exact Cent Reconciliation

A 1-piece prototype and a 50-piece production run do not share the same per-part setup burden. Program prep, fixture loading, and first-article checks happen once per job, while plate consumption, pierce time, and cutting consumables scale with each piece.

Instead of multiplying a single-piece price straight by quantity, RotaryCAM v1.3 splits fixed setup costs from per-unit variable costs across up to 10 quantity breaks (from 1 to 10,000 units). Each tier amortizes your fixed setup cleanly across the batch and reports fixed setup, amortized setup per piece, variable per-unit cost, subtotal, total, unit price, and the percentage discount compared to a 1-piece order.

Here is how a mixed 10 mm plate gusset and 50x50x5 mm HSS bracket job breaks down across three quantity tiers (with `$95.00` in fixed setup and `$28.50` in variable per-unit cost):

| Quantity Break | Fixed Setup | Amortized Setup / pc | Variable / pc | Unit Price | Subtotal | Discount vs. 1 pc |
|---|---:|---:|---:|---:|---:|---:|
| **1 pc** | $95.00 | $95.00 | $28.50 | $123.50 | $123.50 | 0.0% |
| **10 pcs** | $95.00 | $9.50 | $28.50 | $38.00 | $380.00 | 69.2% |
| **50 pcs** | $95.00 | $1.90 | $28.50 | $30.40 | $1,520.00 | 75.4% |

On the active nest itself, RotaryCAM also reports a non-negative nesting savings dollar figure comparing your net material cost against full-stock pricing, so estimators can see right away how much steel value the nest recovers before sending the bid.

Every commercial quoting control (scrap mode, remnant recovery percentage, hidden-item policy, and feasibility gating) exposes the `⋮` User Preferences menu so your shop defaults stick across sessions. Separately, the engine's Parametric Timeline schema records line-visibility provenance (`normal`, `hidden`, or `folded`) for auditability as quoting workflows expand.

To eliminate the classic 1-cent PDF rounding mismatch, Quote v2 line items round to the cent and absorb any leftover penny onto a single designated sink line (preferring the largest single-quantity calculated line), so visible lines always add up to the exact invoice total. When splitting shared sheet costs across multiple customer orders in batch costing, RotaryCAM uses integer-cent Hamilton largest-remainder allocation so multi-order totals reconcile to the cent as well.

## 2. Hard Machine Feasibility Gates and Floor-Calibrated Runtimes

A fast quote is useless if the shop cannot cut or form the part. RotaryCAM v1.3 adds a hard feasibility gate that checks every part against your configured machine capabilities before a quote finalizes. It checks part length and width against your table envelope, material thickness against maximum rated thickness, press-brake bend tonnage along with cracking and fold-sequence limits, assist-gas compatibility, high-risk manufacturability flags, and jig-binding deadlocks.

Nothing gets silently clamped. If a check fails, quoting stops with a clear blocker. The estimator sees exactly what failed and can switch machines, split the part, or attach a documented override reason (for example, "Manual 2-stage index on 4x8 table" or "Subcontract 25 mm plate") that stays attached to the quote.

> **Stop guessing at quantity breaks and cycle times.**
> RotaryCAM runs 100% offline on your own hardware, prices setup-amortized quantity tiers, calibrates runtimes from your own floor logs, and catches impossible cuts before you send the PDF.
> **[Download the Free Trial](../../download/thanks.html)** and run your next customer RFQ through the real engine.

Even on feasible jobs, theoretical feedrates rarely match the shop clock. Torch height settle time, pierce delays on worn nozzles, and manual slag checks vary by material and process. Local Ridge runtime calibration learns from your own completed floor logs, grouped by material and cutting process, and stores everything privately in your local SQLite shop database:

1. **Six shop-floor job inputs:** material thickness, cut length, pierce count, rapid travel length, bevel pass count, and the baseline physics time estimate, normalized internally so thin-gauge brackets and heavy plate compare cleanly.
2. **Recent-history window:** averages across up to 250 logged runs per material and process with uniform weighting, keeping calibration grounded in real shop performance without leaving your workstation.
3. **Fail-closed 3-gate safety check:** calibration stays off until you have logged at least 8 jobs for that material and process, the model explains at least half of the timing variance (`R^2 >= 0.50`), and leave-one-out cross-checking confirms the calibrated curve beats the raw physics estimate. When active, the multiplier is bounded between `0.50x` and `2.50x` so one bad nozzle run or shop interruption cannot skew future bids.

Calibration updates finish in under a millisecond and never send your shop's cycle times to the cloud.

## 3. Traceable Shop Travelers Built for Gloved Hands

Once a quote turns into a work order, the floor needs paperwork that survives grinding dust and welding gloves. Our Traveler PDF upgrades pair directly with the commercial quoting pipeline:

- **Pure-vector cover QR codes and per-part DataMatrix barcodes:** crisp vector Byte-mode Level-M QR codes on the cover sheet pair with compact `12x12 mm` ECC200 DataMatrix barcodes on each part traceability row so shop tablets and handheld scanners read job and part IDs cleanly without raster blur.
- **Preflight Verification Stamp banners:** each traveler carries a clear preflight verification stamp confirming the job passed geometry and safety checks before hitting the table.
- **8-column G-Code File Index with shop sign-off:** the final traveler page prints a complete index listing file path, machine profile, file size, SHA-256 checksum, preflight status and certificate hash, plus physical `Loaded`, `Cut`, and `QC` checkboxes so operators verify the exact `.tap`/`.nc` file on the controller.
- **EN 10204 heat/lot traceability and MTR dossiers:** heat and lot numbers bind directly to traceable part rows and link into mill test report (MTR) dossiers, giving structural and pressure-vessel shops audit-ready material records without retyping spreadsheets.

## 4. Unit-Safe Browser WebMCP Inspection (and What Lands in v1.4+)

Modern browsers are starting to expose WebMCP so local AI assistants can inspect complex CAM workspaces alongside the operator. On a CNC workstation, though, sloppy browser integration creates real risk. If an operator works in inches and a helper reads or passes raw numbers without canonical units, a `2.0 in` value can silently turn into `2.0 mm` (a `25.4x` error).

RotaryCAM v1.3 ships a focused, unit-safe browser WebMCP layer built for safe inspection first:

```text
Browser AI Helper
        |
        v
RotaryCAM Browser WebMCP (6 inspection & 3D-viewer tools)
        |  Automatic cleanup on tab or panel switch
        v
Canonical mm & deg output (even when the UI displays inches)
        |
        v
3D Viewport & Session Inspection + Safe Imperial-to-mm Panel Forms
```

In v1.3, browser helpers get six imperative tools to inspect the current session state, select or focus a feature in the 3D viewer, switch camera views, capture a viewport screenshot, and read recent diagnostics. Every tool returns canonical millimeters and degrees even when your screen is set to inches, and active listeners clean themselves up automatically when you switch tabs or panels. Alongside that, RotaryCAM's existing Imperial-to-millimeter form conversion keeps operator edits safe when updating pack panels live.

Looking ahead to **v1.4+**, we are building on these contracts to deliver declarative unit-safe form automation (so browser helpers can fill and submit nesting and quoting panels without unit drift or duplicate writes), background task queues for large multi-sheet runs, explicit operator safety confirmations before machine-facing actions, local direct connections for external AI clients, interactive visual inspection panels, automated visual toolpath verification, and multi-nest snapshots.

## Test It Offline on Your Own STEP and DXF Files

You do not need a cloud subscription or a live machine hookup to verify how RotaryCAM quotes, nests, and generates shop travelers. Grab a real multi-part STEP weldment or DXF plate package from your last bid, run a 1 / 10 / 50 quantity break, and compare the setup-amortized pricing and calibrated cycle times against your shop clock.

**[Download the Free Trial](../../download/thanks.html)** and see how much quoting guesswork you can take off the table.
