---
title: "Hybrid Plasma and Fiber-Laser Routing, Tap-Safe Scribing, and Signed .rotaryjob Capsules"
date: 2027-08-12
slug: hybrid-shop-router-and-portable-rotaryjob
description: "How RotaryCAM v1.8 plans plasma vs. fiber-laser routing, keeps plasma arc-marks out of tap halos, deduplicates secondary-op quotes, and packages signed offline .rotaryjob capsules."
tags: [v1.8, nesting, fiber-laser, plasma-physics, quoting, post-processors]
author: "Raphael Randschau"
image: /blog/assets/hybrid-shop-router-and-portable-rotaryjob-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Route Plasma & Laser Jobs Automatically, Offline"
cta_text: "Plan plasma vs. fiber-laser routing, protect tapped holes from HAZ, deduplicate secondary-op quotes, and archive signed .rotaryjob files."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

A mixed-thickness skid job lands in a shop running both a 6 kW fiber laser and a 260 A plasma table: 3 mm stainless guards, 6 mm brackets, 8 mm gussets, and 20 mm A36 baseplates. Before a torch ever fires, three familiar problems hit. First, someone burns 45 minutes sorting parts between laser and plasma folders, only to strand two 8 mm gussets on a nearly empty laser sheet. Second, the plasma table arc-marks right beside a pre-tap hole, hardening the rim and snapping an M10 tap at the drill press. Third, an untrusted or modified job package from outside the shop reaches a floor terminal with custom overrides still attached.

RotaryCAM v1.8 builds the offline foundation for all three workflows, strictly scoped to Plasma and Fiber Laser: physics-aware station routing and sheet coalescing, tap-halo-safe secondary-op scribe planning, repeat-safe secondary-op quote deduplication, and cryptographically signed `.rotaryjob` capsules.

![Three-panel engineering diagram showing part-first plasma and fiber-laser sheet coalescing, tap-halo HAZ clearance for secondary-op scribing, and the four-tier cryptographic trust gate for signed offline .rotaryjob capsules.](../assets/hybrid-shop-router-and-portable-rotaryjob-overview.png "Hybrid shop routing, tap-safe scribing, and signed .rotaryjob capsules in RotaryCAM v1.8 (click to zoom)")

## 1. Part-First Envelope Routing and Sheet-Quantum Coalescing

Most nesters group parts by material and thickness first, leaving programmers to sort machines by hand. On a mixed-process floor, that breaks down quickly: a 6 mm stainless bracket with tight bolt holes belongs on the fiber laser, while a 20 mm baseplate belongs on the plasma table.

In v1.8, the hybrid routing engine evaluates every part against each enabled Plasma and Fiber Laser station before batching. For each station, it checks thickness capacity, alloy support, minimum hole diameter-to-thickness ratio (`D/t`), table bed dimensions, and strict grain-lock bounding box limits. Every part then receives a deterministic station-tagged batch key combining its material profile and assigned machine ID.

### Solving the Overlap-Band Orphan-Sheet Problem

Overlap-band parts are where naive routing wastes steel. Out of the box, RotaryCAM treats 3 mm to 8 mm plate as the plasma/laser overlap band (while 10 mm and heavier plate routes strictly to plasma unless your shop raises its fiber-laser thickness ceiling). Inside that overlap band, the router checks tight hole-to-thickness geometry (`D/t < 1.25` favors fiber laser) and bevel capability first, then falls back to lowest unit cut cost.

Even with smart per-part scoring, sending two 8 mm gussets to the laser can force a fresh 1500 x 3000 mm sheet at 10% utilization while the plasma table already has open skeleton space on 8 mm plate. With sheet coalescing turned on, the router compares total job cost (material sheet drop, cut time, consumables, and setup) and merges an orphan fractional sheet onto the alternate capable station whenever:

```text
J_merge <= J_split
```

If two 8 mm gussets save $14 in laser cut time but trigger $42 in sheet drop and loader setup, coalescing folds them onto the plasma 8 mm nest, saving $28 and a sheet changeover.

In v1.8, this routing planner runs per stock during the hybrid-job audit pass against your plasma and fiber-laser profiles. Full multi-station STEP assembly splitting into separate per-station nests, G-code programs, and travelers, as well as live `rotary-agent` station queue dispatch, are still ahead on the roadmap.

## 2. Four-Branch Secondary-Op Scribing and Tap-Halo HAZ Avoidance

On a fiber laser, low-power etching `Ø8.5 TAP M10` next to a hole is fast and harmless. On a plasma table, striking a low-amperage arc-mark beside a pre-tap hole creates a localized heat-affected zone (HAZ) that hardens the rim and snaps taps during secondary machining.

RotaryCAM v1.8 separates secondary-op marking into four explicit scribing modes with process-specific size floors:

| Scribing Mode | Default Behavior | Minimum Feature Floor | Tap-Halo Rule |
|---|---|---|---|
| **Laser Etch** | Fiber-laser etch callouts, bend lines, countersinks | `>= 4.0 mm` | Low heat input |
| **Mechanical Scribe** | Pneumatic or plate-marker scribe callouts | `>= 6.0 mm` | Cold indent; zero HAZ |
| **Plasma Arc-Mark** | **Traveler-only** (no on-plate arc mark) | `>= max(10.0 mm, 7 * k)` if enabled | Radially offset outside `R_halo` |
| **None** | Strips on-plate secondary-op strokes | N/A | Emits an info diagnostic for traveler-only marking |

By default, on-plate plasma arc-marking is off so tapped holes stay HAZ-free. If a shop turns on-plate plasma arc-marking on, the scribe planner applies two protections:

1. **Small-hole traveler downgrade:** Any feature smaller than `max(10.0 mm, 7 * k)` is forced to the printed shop traveler instead of being arc-marked on the plate. At a `k = 1.8 mm` plasma kerf, that floor is `12.6 mm`, so an 8.5 mm or 10.0 mm M10 hole is automatically sent to the traveler rather than arc-marked.
2. **Radial tap-halo offset:** For larger features above that floor, the planner computes the tap halo radius:

```text
R_halo = 0.5 * D_major + max(4.0 mm, 2.5 * k)
```

For a 10.0 mm major diameter at `k = 1.8 mm` kerf, `R_halo = 9.5 mm` from hole center. On features large enough to clear the floor, callout text is pushed radially outside the halo to `R_halo + 0.5 * text_height + 1.0 mm`. Today, these scribe polylines are generated in the secondary-op scribe planner and are not yet wired into G-code compilation or gated by a pre-G-code rejection check.

> **Stop burning sheets on orphan nests and snapping taps in plasma HAZ.** RotaryCAM runs 100% offline on your shop PC, compiles plasma and fiber-laser nests in seconds, and keeps secondary-op callouts safe for downstream machining. [Download the Free Trial](../../download/thanks.html) and test it on your own parts.

## 3. Repeat-Safe Secondary-Op Quoting

Running a secondary-op schedule through estimating more than once should never double-bill the same drilling, tapping, or grinding work, and internal shop items should never leak onto a customer quote.

In v1.8, RotaryCAM includes a stateless secondary-op quote deduplication pass covering drilling, tapping, and grinding operations:

- **Duplicate suppression:** Every scheduled operation is checked by its source origin and scope key (case-insensitive). Exact duplicates are dropped (first entry wins) so repeated entries cannot inflate labor hours.
- **Zero-cost shop staples:** Non-billable internal items such as steel hold-down staples and proof coupons are automatically zeroed out so they never pad a customer estimate.

Each part currently bills its own setup minutes independently; automatic per-thread-spec tap setup rollup across a batch, automatic exclusion of 5-axis in-process bevels, and stateful Quote v2 re-compile merging that updates CAM rows in place while preserving manual estimator adders are not yet wired into the main quote builder.

## 4. Signed Offline `.rotaryjob` Capsules and Fail-Closed Floor Security

When jobs move between the office, floor terminals, and outside subcontractors on air-gapped networks, operators need to know whether a package actually came from their shop and whether anyone tampered with its manifest.

RotaryCAM v1.8 packages job files into portable `.rotaryjob` ZIP capsules gated by four trust states:

```text
Incoming .rotaryjob
   |
   +--> [1] Tampered ------------> REJECT (blocked in all modes)
   +--> [2] Trusted Local -------> Direct Load (local trusted workspace)
   +--> [3] Trusted Shop Signed -> Direct Load (verified Ed25519 shop key)
   +--> [4] Unsigned ------------> Locked operator mode?
                                     |-- YES -> FAIL CLOSED (blocked)
                                     +-- NO  -> Load (strip untrusted overrides if enabled)
```

Any capsule signed by an unknown self-signed Ed25519 key is downgraded to **Unsigned**. In **locked operator mode**, both **Unsigned** and **Tampered** capsules are rejected outright. In **unlocked mode**, **Tampered** capsules are still blocked, while **Unsigned** capsules load directly without an extra confirmation prompt; when the untrusted-override stripping option is enabled, RotaryCAM clears any embedded custom post and custom overrides from the capsule's `job_meta.json` before use.

Every `.rotaryjob` archive is also checked against hard ZIP and path-safety limits before extraction:

- **Strict archive bounds:** Compressed archive `<= 64 MiB`, total and per-entry uncompressed size `<= 128 MiB`, at most `256` total entries (`254` user files on export, leaving room for metadata and manifest), and a maximum `100:1` decompression ratio for entries of `4,096 bytes` or larger.
- **Path confinement:** Entry paths reject `..` parent traversal, backslashes, NUL bytes, and absolute or drive-letter paths.
- **Current packaging scope:** Export stores the supplied relative entry paths verbatim alongside `job_meta.json` and `00_MANIFEST.json` (plus a `.sig` signature file when signed). Host-path rewriting, automatic CAD session re-binding, `.occt_archive` geometry snapshots, and sandboxed Lua post validation are not yet implemented in the export/import handler.

## 5. Pre-Flight Safety Checks, Saved Defaults, and Local Automation

Before a job moves toward the table, three automatic pre-flight safety checks audit every hybrid-job session and surface any violation in the diagnostics panel:

1. **Station capability mismatch:** Flags any part assigned to a plasma or fiber-laser station that violates thickness, alloy, hole-to-thickness ratio, table bed, or grain-lock limits.
2. **Untrusted capsule execution:** Flags any unsigned or tampered `.rotaryjob` capsule attempting to run under locked operator mode or carrying unstripped untrusted overrides.
3. **Secondary-op double counting:** Flags duplicate secondary-op schedule entries that would double-bill the same operation.

Every setting in this workflow exposes the right-hand `⋮` defaults menu so programmers can save shop-wide defaults once instead of re-entering them on every job. For shops building local ERP or BOM automation, `rotarycam-mcp` currently exposes two tools for this pillar: `v18_hybrid_route_bom` (which deduplicates and prices a secondary-op schedule) and `v18_rotaryjob_capsule` (which handles capsule export and import).

### Before You Cut: Shop-Floor Checklist

- **Check your laser thickness ceiling:** Confirm whether 8 mm plate should stay in the plasma/laser overlap band with sheet coalescing enabled so two stray gussets never burn a fresh laser sheet.
- **Keep plasma arc-marking off for tapped work:** Leave on-plate plasma arc-marking disabled so small pre-tap holes stay on the printed traveler and out of the HAZ.
- **Lock down floor terminals:** Sign released shop jobs with your Ed25519 shop key, keep floor PCs in locked operator mode, and leave untrusted-override stripping turned on for unlocked office seats.

## Test It Offline on Your Own STEP and DXF Files

Load your own mixed-thickness STEP or DXF parts on a local workstation, inspect the generated nests and G-code offline, and verify every cut path before touching steel.

[Download the Free Trial](../../download/thanks.html)
