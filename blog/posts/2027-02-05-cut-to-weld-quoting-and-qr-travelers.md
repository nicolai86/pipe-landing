---
title: "Cut-to-Weld Quoting, Honest Remnant Costing & Vector QR/DataMatrix Travelers"
date: 2027-02-05
slug: cut-to-weld-quoting-and-qr-travelers
description: "How RotaryCAM v1.2 closes the gap between the plasma table, press brake, and welding bay with B-Rep-driven cut-to-weld quotes, five-mode remnant costing, and crisp vector QR/DataMatrix travelers."
tags: [v1.2, quoting, nesting, fabrication, barcodes]
author: "Raphael Randschau"
cta_kicker: "CUT-TO-WELD QUOTING: COMING IN V1.2"
cta_title: "Quote steel, burn time, and drops from live CAD"
cta_text: "Cut-to-weld quoting and vector DataMatrix travelers arrive in v1.2. Test RotaryCAM offline on your own STEP and DXF assemblies today."
image: /blog/assets/cut-to-weld-quoting-and-qr-travelers-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Most CNC plasma shops quote a weldment the same way: weigh the steel, multiply burn time by an hourly table rate, add a rough guess for shop labor, and send the PDF. Then the job hits the floor and the margin disappears.

Take a structural skid with `1/4 in` mild-steel frame plates, `10 ga` bent brackets, and `2x2x0.120 in` square tubing. The plasma table finishes in 18 minutes. Next, the press-brake operator spends 36 minutes swapping between two V-dies and an acute punch to form 40 hits with mid-part flips. Then the welder spends roughly five hours squaring loose miters and laying down `18 m` of MIG fillet weld. Finally, a clean `36x48 in` drop comes off the water table, leans against the rack with a faded Sharpie note, and gets priced like scrap on the next quote because nobody knows its heat number or cost basis.

For RotaryCAM v1.2, we wired **Cut-to-Weld Quoting**, **Five-Mode Remnant Costing**, and **Vector QR & ECC200 DataMatrix Travelers** straight into the live CAD and nesting pipeline. No spreadsheet re-keying, no cloud lock-in, and no guesswork between the burn table and the welding bay.

![Three-panel technical overview of Cut-to-Weld Quoting, Honest Remnant Costing & Vector QR/DataMatrix Travelers](../assets/cut-to-weld-quoting-and-qr-travelers-overview.png "Cut-to-Weld Quoting, Honest Remnant Costing & Vector QR/DataMatrix Travelers (click to zoom)")

## 1. Quoting Beyond the Burn Table: Live Weld & Press-Brake Telemetry

RotaryCAM already parses the full 3D B-Rep assembly, unfolds sheet-metal flanges, and computes fit-up weld seams. In v1.2, that live geometry flows straight into the Quote Engine instead of stopping at the plasma torch.

### Welding Cost from Real Seams, Not Wild Guesses

For every weldment, the engine reads exact linear weld meters (`L_weld`), deposited weld mass, filler consumable mass (already adjusted for real process deposition efficiency: `92%` for MIG, `98%` for TIG, `78%` for STICK), and joint counts directly from the Fit-Up Packet.

```text
Arc Time (hr)   = L_weld / travel_speed        (MIG 12.0, TIG 4.5, STICK 7.5 m/hr)
Fit-Up Time     = (N_manual * 4.0 + N_tab_slot * 1.0 + N_folded * 0.5) / 60
Weld Labor (hr) = (Arc Time / operator_factor) + Fit-Up Time
Total Weld Cost = (Weld Labor * R_weld) + (M_filler * C_filler) + (Arc Time * C_gas)
```

Notice the per-joint additive split. Real assemblies mix self-fixturing joints with manual joints, so splitting `N_manual`, `N_tab_slot`, and `N_folded` prevents over-discounting manual jig work just because a few brackets use tabs and slots. Material-specific filler rates (`Mild Steel`, `Stainless Steel`, `Aluminum`, `Copper`) and shielding gas (`$12/arc-hr` MIG, `$16/arc-hr` TIG, `$0` STICK) pull automatically from your local `shop_rates.json`.

### Press-Brake Forming from Unfolded B-Rep Geometry

Whenever a BOM solid contains sheet-metal bends, RotaryCAM reads its unfolded bend sequence and pulls exact forming demand:

- **Distinct tooling setups:** Unique V-die width and acute punch combinations across the job (`12 min` default per changeover).
- **Hits and flips:** Total up-bends and down-bends times BOM quantity (`0.35 min/hit`), plus each bend step requiring a mid-part flip (`0.15 min/flip`).
- **Heavy-tonnage multiplier:** Peak bend tonnage triggers a configurable `1.25x` multiplier above your standard brake limit (default `600 kN`).

| Cost Component | Plasma-Only Quote | Cut-to-Weld Quote (v1.2) | Source Telemetry |
| :--- | :---: | :---: | :--- |
| Steel + Plasma Burn + Pierces | `$640` | `$640` | Nested pack + cut chart |
| Press-Brake (2 V-dies, 40 hits, 12 flips) | `$0` (guessed) | `$70` | Unfolded sheet-metal bends |
| MIG Welding (`18 m`, `2.6 kg` wire, 24 joints) | `$0` (guessed) | `$595` | Live fit-up weld seams |
| **Direct Job Cost** | **`$640`** | **`$1,305`** | **Zero manual re-entry** |

## 2. Honest Tab-and-Slot & Tube Origami ROI

Self-fixturing Tab-and-Slot joinery and Tube Origami bend-and-fold corners save serious bench time, yet they are not free on the plasma table. Cutting 40 rectangular slots adds real pierces, extra nozzle wear, and extra torch travel.

In v1.2, the Quote Modal and Internal Cost Breakdown PDF show a transparent side-by-side **Synthesis ROI** comparison against traditional manual jigging and 4-wall cut miters:

1. **Tab-and-Slot net savings:** Credits `3.0 min` saved per synthesized joint (`4.0 min` manual down to `1.0 min`), then **subtracts** the real plasma pierce cost and slot cut length tagged on those features.
2. **Tube Origami net savings:** A folded miter leaves one tube wall intact and welds 3 walls instead of 4, saving one-quarter (25%) of traditional 4-wall weld arc time, filler, and gas (one-third of the active 3-wall seam), plus cutting alignment from `4.0 min` to `0.5 min`, minus the extra V-notch relief pierces.
3. **Zero double-counting:** Active Tab-and-Slot and Origami times are already inside your plasma and weld totals, so the ROI box stays strictly a pre-markup comparison and never inflates the quoted grand total.

> **Protect your shop margin before the first pierce.**
> Start quoting steel weight, burn time, and reusable drops directly from your STEP and DXF files today, 100% offline on your shop PC.
> [Download the Free Trial](../../download/thanks.html)

## 3. Five Honest Ways to Price Remnants and Skeleton Scrap

A single "credit reusable remnants" checkbox never fits every job. A repeat OEM customer who owns their steel should not be billed like a rush job cut from a virgin `4x8 ft` sheet of `304` stainless.

RotaryCAM v1.2 replaces that toggle with five explicit costing modes:

| Mode | Customer Pays | Credits Applied | Best For |
| :--- | :--- | :--- | :--- |
| `gross_sheet` | Full sheet/stick | None | Specialty alloys or one-off jobs |
| `harvested_remnant_credit` | Full sheet | Reusable drop weight x factor (`80%`) | Standard job-shop mild steel |
| `net_part_plus_scrap` | Net part + skeleton | Scrap recovery (`$/kg`) | High-volume production quotes |
| `remnant_stock_basis` | Exact polygon area x cost basis + virgin overflow | Child drops at effective rate | Cutting from tracked rack drops |
| `split_allocation` | Net part + `beta` (`50%`) of skeleton | Proportional scrap recovery | Shared-sheet multi-customer nests |

Mode 4 (`remnant_stock_basis`) fixes a classic CAM bug. Most tools price a remnant by its rectangular bounding box, overcharging for an L-shaped drop. RotaryCAM prices Sheet 0 from its **exact physical polygon area** (`actual area x thickness x density`) at that drop's tracked per-kilogram cost basis, while pricing overflow sheets (`Sheet 1+`) at virgin rates. Every part line item carries its material, cut, pierce, brake, and weld basis so line items reconcile to the pre-tax subtotal within `$0.01`.

## 4. Crisp Vector Barcodes & Multi-Generation Heat/Lot Lineage

Blurry raster PNG barcodes scaled onto a 203 DPI shop thermal printer fail constantly: scanners miss modules, toner bleeds across quiet zones, and operators end up typing 16-character heat numbers by hand.

RotaryCAM v1.2 ships both barcode encoders inside the single offline binary with no external barcode fonts or extra installs, drawing crisp vector edges directly into the Shop Traveler PDF so labels stay razor-sharp on 203 DPI thermal printers and office lasers alike.

### QR and ECC200 DataMatrix Built for the Shop Floor

- **Cover sheets & remnant putaway cards (QR V1-V10, Level M):** Upgraded from `62` bytes up to **`213` bytes**, giving plenty of room for full job IDs, steel grades, heat numbers, mill certs, and remnant tags on a single scan.
- **Dense part-by-part traveler tables (ECC200 DataMatrix, `10x10` to `44x44`):** Packs compact alphanumeric part records such as `RC1|J=8A4F12C0|P=GUSSET-04|M=A36|L=HT-2027-449A|R=REM-014` into a tight `12x12 mm` traveler cell (`0.353 mm` module pitch) without crowding the cut list.
- **Shop-floor durability:** Both formats include built-in error correction so handheld scanners still read labels cleanly through shop grease, weld spatter, and light scratches.

### Multi-Generation Plate Lineage in SQLite

```text
Virgin Plate (Heat: HT-2027-449A, Cert: MC-9012, Basis: $2.10/kg)
   +-- Job #1042 --> Drop REM-014 (inherits Heat, Cert, Basis)
                         +-- Job #1088 (reserves REM-014)
                               +-- Child Drop REM-029 (parent=REM-014)
```

Both manual harvests and Batch ZIP exports share one SQLite lineage resolver. It rejects ancestor cycles up to depth 16, preserves manual heat-number edits on re-harvest, and guards session deletion so deleting an old job never reverts a reserved parent drop to `available` once it has spawned child drops.

## Try RotaryCAM on Your Own Assemblies

Every piece of v1.2 follows one rule: real shop math, live B-Rep geometry, and zero cloud dependencies. Test how RotaryCAM handles your own STEP weldments, unfolded brackets, and DXF nests offline today.

[Download the Free Trial](../../download/thanks.html)
