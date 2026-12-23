---
title: "Free-Steel Remnant Harvest, Void Edge-Starts, and Breakaway Sprue Kitting"
date: 2027-08-07
slug: free-steel-remnant-harvest-and-sprue-kitting
description: "How RotaryCAM v1.8 turns dead interior cutouts into $0.00-billed shop stock, plans cold-IHS-safe void edge-starts, bridges small parts into breakaway sprue trees, and depletes digital remnants without re-photographing."
tags: [v1.8, nesting, plasma-physics, thc, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/free-steel-remnant-harvest-and-sprue-kitting-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Turn dead skeleton drops into free shop stock"
cta_text: "Test RotaryCAM offline on your own STEP and DXF jobs with free-steel fillers, void edge-starts, sprue kits, and zero-rephoto remnant depletion."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

Watch any 5 x 10 ft sheet of 3/16 in (4.8 mm) or 1/4 in (6 mm) A36 steel come off a plasma or fiber laser table and you will spot four kinds of quiet waste on every run.

Large interior cutouts inside structural frames drop straight into the waterbed, even though your welders burn through hundreds of 3 x 3 in gussets, weld tabs, and washers every month. Every contour starts with a full pierce, chewing through plasma consumables when an already-cut void sits millimeters away. Small 2 in brackets on 11 ga (3.0 mm) sheet tip between slats and dive into the slag tray. And the half-cut remnant goes back to the rack unlogged because nobody wants to clear the slats and re-photograph a skeleton between jobs.

RotaryCAM v1.8 tackles all four leaks in one offline-first planning and shop-floor workflow built for plasma and fiber laser tables: Matryoshka-ordered `$0.00` free-steel fillers and proof coupons, cold-IHS-protected void edge-start planning, thermally guarded breakaway sprue trees, and zero-rephoto remnant depletion with heat-lot traceability.

![Three-panel engineering diagram showing 4-stage Matryoshka free-steel nesting with $0.00 quote isolation, plasma void edge-starts with two-tier cold-IHS clearance, and slat-spanning breakaway sprue trees with zero-rephoto remnant depletion](../assets/free-steel-remnant-harvest-and-sprue-kitting-overview.png "How RotaryCAM v1.8 harvests free-steel voids, plans void edge-starts, bridges breakaway sprue kits, and depletes remnants (click to zoom)")

## 1. 4-Stage Matryoshka Containment and `$0.00` Quote Isolation

Nesting shop-stock staples (gussets, weld tabs, washers) or True-Hole and kerf proof coupons inside a host part's interior cutout fails fast if the cut order slips. Cut the host interior cutout before the nested children, and the steel drop falls out from under the torch, ruining both parts.

In RotaryCAM v1.8, the free-steel nesting planner enforces a strict 4-stage Matryoshka cut order across every nested drop (complementing RotaryCAM's existing flat containment cut-order checks):

```text
Child Inner -> Child Outer -> Host Enclosing Cutout -> Host Outer
```

Every interior drop stays rigidly tethered to the skeleton until every nested child contour completes:

```text
+-------------------------------------------------+
| Host Frame (Stage 4: Host Outer)                |
|  +-------------------------------------------+  |
|  | Interior Cutout (Stage 3: Enclosing Void) |  |
|  |  [STK-01 Gusset]    [QA-01 Proof Coupon]  |  |
|  |  (Stage 1 -> 2)     (Stage 1 -> 2)        |  |
|  +-------------------------------------------+  |
+-------------------------------------------------+
```

Accounting stays just as strict. Every packed instance is tagged as a customer part, a free-steel staple, or a proof coupon. Free-steel staples and proof coupons carry `STK-` and `QA-` identification prefixes and contribute an exact `$0.00` delta to customer quote totals, with an automatic pre-export safety check catching any non-zero quote leak so internal shop stock never inflates a customer's bill.

## 2. Plasma-Safe Void Edge-Starts with Two-Tier Cold-IHS Clearance

Piercing 3/8 in (10 mm) or 1/2 in (12 mm) mild steel destroys plasma consumables fastest: molten blowout pits the shield cap, erodes the hafnium emitter, and leaves top-side dross. Starting from an existing void rim eliminates the pierce, but naive edge-starts trigger two costly crashes: lost-arc flameouts on the rim, and ohmic or float-head touch-off crashes when the shield cap drops into an open hole during Initial Height Sensing (IHS).

The v1.8 free-steel planning pass evaluates void edge-starts against four physical rules (ahead of full G-code post-processor wiring):

1. **Plasma-only default:** Void edge-starts default to plasma jobs only, leaving fiber laser jobs on pierce-on-material unless explicitly overridden so capacitive height sensors never drift over open voids.
2. **Pilot-arc straddle cap:** Entry straddle over the void rim is capped to prevent lost-arc flameouts, defaulting to `0.25 mm` in the web UI (`0.5 mm` in the core planner).
3. **Inscribed void diameter gate:** Candidate voids must clear:
   ```text
   D_void >= max(0.5 * D_shield_cap + 4.0 mm, 16.0 mm)
   ```
   With a 28 mm plasma shield cap, a void needs at least an `18.0 mm` inscribed diameter (`0.5 * 28 + 4`). Smaller holes are skipped automatically.
4. **Two-tier cold-IHS clearance and ATHC rim lock:** The cold-IHS touch-off point is placed on solid plate with clearance:
   ```text
   R_ihs_foot >= max(ihs_inset, 0.25 * D_shield_cap, 5.0 mm)
   ```
   The IHS inset defaults to `6.0 mm` in the web UI (`5.0 mm` in the core planner). For a 28 mm shield cap, `R_ihs_foot` stays at least `7.0 mm` from the rim, verified against both the target void and every previously cut hole or void on the sheet. An automatic safety check also verifies that Automatic Torch Height Control (ATHC) stays locked across the void-rim entry so arc voltage fluctuations cannot dive the torch.

> **Stop burning consumables on avoidable pierces and dropping usable steel into the waterbed.** RotaryCAM runs 100% offline on your shop PC so you can inspect cut order, IHS clearance, and `$0.00` filler quoting on real STEP and DXF jobs. [Download the Free Trial](../../download/thanks.html) to test it on your next nest.

## 3. Breakaway Sprue Trees: Thermal Neck Physics and Slat-Span Stability

On 16 ga to 1/4 in (`1.5 mm` to `6.0 mm`) sheet, small brackets and shims tip between 3 in (75 mm) slats, snag the torch, or scatter into the slag tray. RotaryCAM v1.8 plans snap-apart **breakaway sprue trees** in the free-steel planning pass, governed by cut physics:

- **Process-derived bridge width and thickness clamp:** Bridge width is derived from the active process and kerf rather than hardcoded constants, with an automatic safety check blocking bridges that fall below safe minimums. Sprue generation is capped by plate thickness (defaulting to `6.0 mm` in the core planner and `6.35 mm` / 1/4 in in the harvest API) because thicker plate cannot be hand-snapped safely.
- **Thin-sheet thermal neck widening:** On thin-sheet return rails (`t <= 4.0 mm` with revisit interval `dt < 2.5 s`), the planner widens the sprue neck proportionally to transient heat-affected zone (HAZ) diffusion and flags ATHC to lock across the bridge so arc-voltage spikes do not dive the torch.
- **Slat-normal span and center-of-mass hull check:** Every sprue cluster is validated perpendicular to the table slats against a configurable slat-span ratio (`2.0` in the web UI, `2.2` in the core planner, or `1.25` in the harvest API default, e.g. `150 mm` to `165 mm` across `75 mm` slats) and a center-of-mass (CoM) support-hull margin (`12.0 mm` in the web UI, `5.0 mm` in the core planner) so the bridged kit cannot tip between slats.

The goal is a bridged kit that stays flat across the slats, lifts off in one piece, and snaps apart cleanly at the welding bench once full post-processor wiring lands.

## 4. Zero-Rephoto Remnant Depletion with Heat-Lot Traceability

Digital remnant tracking fails when operators have to re-photograph every skeleton. RotaryCAM v1.8 tracks surviving plate area in true unskewed plate coordinates (using rectilinear grid decomposition in the core planner and scalar consumed-area tracking in the web app and API), guarded by an automatic safety check that verifies positive areas and ensures surviving area never drops below zero or exceeds the parent remnant.

| Shop-Floor Scenario | RotaryCAM v1.8 Behavior |
|---|---|
| Preview or G-code export | **Zero depletion.** Dry runs never modify remnant inventory. |
| Sheet completion | Runs only when the operator clicks **"Zero-Rephoto Deplete"** in the UI or calls the depletion API, subtracting the consumed area (and estimating child remnant dimensions when explicit width and height are omitted). |
| Retried click or duplicate request | An idempotent database lock keyed by the job and remnant ID blocks double-depletion. |
| MTR-tracked plate | Surviving child remnants inherit the parent's heat-lot number, mill certificate reference, and MTR document link automatically when MTR inheritance is enabled. |

That lets an operator log the surviving plate at the control terminal right after the cut finishes, keeping remnant stock and mill-test traceability current without clearing the slats for a photo.

## 5. Pre-Export Safety Checks, Shop Defaults, and Local Automation

Whenever free-steel harvesting or sprue-tree kitting is enabled, four automatic pre-export safety checks run on the plan to verify `$0.00` quote isolation, void edge-start ATHC lock, minimum sprue bridge width, and valid remnant depletion area bounds (alongside RotaryCAM's existing flat containment cut-order checks).

Every filler, edge-start, sprue-tree, and remnant-depletion setting exposes the right-hand `⋮` Preferences menu so operators can save and reset shop defaults across sessions. The core engine defines deterministic Parametric Timeline state for free-steel harvesting and remnant depletion in memory, while database remnant depletions commit atomically to local inventory so recorded scrap cannot be silently undone. Shops running local automation get parity through `rotarycam-mcp` via two tools: `v18_free_steel_harvest` (including sprue eligibility evaluation) and `v18_deplete_remnant`, with zero cloud dependencies.

## Test It Offline on Your Own Plate Jobs

You do not need a cloud MES or a camera rig over every table to start reclaiming interior drops and tracking remnants. Load your own STEP or DXF files into RotaryCAM offline, inspect the cut sequence and shop-floor workflow, and see how much usable steel stays out of the waterbed.

[Download the Free Trial](../../download/thanks.html)
