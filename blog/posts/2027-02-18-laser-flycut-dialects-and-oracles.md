---
title: "Laser Fly-Cutting, SimCNC & CypCut Dialects, and Automated Laser Safety Oracles"
date: 2027-02-18
slug: laser-flycut-dialects-and-oracles
description: "How RotaryCAM v1.2 cuts perforated sheets and slotted HSS tubes 3x to 10x faster with tangent-continuous fly-cutting, native SimCNC Laser and CypCut FSCUT posts, and mutation-tested safety oracles."
tags: [v1.2, fiber-laser, post-processors, rotary, nesting]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Cut Perforated Sheets 3x to 10x Faster With Laser Fly-Cutting"
cta_text: "Test RotaryCAM offline on your own STEP or DXF files with verified SimCNC Laser and CypCut FSCUT output."
image: /blog/assets/laser-flycut-dialects-and-oracles-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Load a 16-gauge (1.5 mm) stainless filter plate, grille, or pegboard with 400 holes onto a fiber laser, and watch standard contour cutting kill your throughput. Every hole triggers a retract, a rapid move, a capacitive height sense (`~0.25 s`), a plunge, a pierce dwell, a short lead-in, and a stop. At `0.6 s` to `0.8 s` of overhead per hole, you burn four to five minutes standing still across 400 holes, and every stop leaves another pierce mark on thin steel.

The same slowdown hits rectangular HSS tubes with long rows of mounting slots. The gantry can run `6,000` to `30,000 mm/min`, yet the job crawls because the toolpath treats an aligned grid as 400 unrelated contours.

In RotaryCAM v1.2, we built a complete fiber laser workflow: tangent-continuous **boustrophedon** (alternating back-and-forth) **fly-cutting**, two production Lua post-processors (**SimCNC Laser Mode** and **Raycus / CypCut FSCUT**), conical-nozzle 3D collision envelopes, and four process-gated **laser safety oracles (`w62` to `w65`)** that catch unsafe G-code before it reaches a controller.

---

![Three-panel technical overview of Laser Fly-Cutting, SimCNC & CypCut Dialects, and Automated Laser Safety Oracles](../assets/laser-flycut-dialects-and-oracles-overview.png "Laser Fly-Cutting, SimCNC & CypCut Dialects, and Automated Laser Safety Oracles (click to zoom)")

## Tangent-Continuous Fly-Cutting Without Melted Bridges

Fly-cutting replaces 400 pierces with one capacitive sense on solid stock, a locked height follower, and a continuous scan across the row while the fast shutter gates the beam at each feature edge.

That is easy on an axis-aligned rectangle of holes. It gets much harder on real shop nests where parts sit rotated 37 degrees for material yield, bridges between holes are `1.5 mm` wide, or a controller rejects 360-degree `R`-format arcs.

### 1. Deterministic Grid Detection at Any Nest Rotation

Before synthesizing a scan line, the fly-cut planner checks strict physical guardrails:

- **Thickness ceiling:** Default `3.0 mm` max (`fly_cut_max_thickness_mm`). Flying-on-edge pierces on thicker plate blow out hole IDs, so thicker material falls back to standard lead-in pierces with a diagnostic advisory.
- **Stock domain:** Flat sheets and planar faces of rectangular HSS tubes (`0`, `90`, `180`, or `270 deg` within `0.1 deg`), keeping all cut, bridge, and capacitive-sensor halo geometry clear of tube corners.
- **Slug tip-up cap:** Rectangular and obround slots cap minor width at `min(40.0 mm, 0.80 * slat_pitch)` so freed slugs cannot rock up between slats into a `0.7 mm` standoff nozzle.

Eligible circles are fitted with a 2D Taubin circle fit (radial residual `<= 0.03 mm`), and slots with minimum-area oriented bounding boxes. Matching shapes are grouped deterministically, and the planner finds the dominant nearest-neighbor unit axis `u_hat` and orthogonal axis `v_hat`. Rows cluster within `0.05 mm` collinearity tolerance, so a perforated bracket rotated 37 degrees in a nest still aligns cleanly.

### 2. Boustrophedon Arc Chirality (`G2` vs. `G3`)

Sweeping a hole row along the top tangent line (`v = v_row + R_eff`), travel direction sets arc chirality. Scanning forward along `+u` matches a **clockwise (`G2`)** circle. Returning along `-u` on the same top tangent line switches to **counter-clockwise (`G3`)**:

```text
Pass 1 (+u, top tangent, G2 CW):
  [Sense+Lock] --->--( G2 )-->--( G2 )-->--( G2 )-->
   solid stock run-in Hole1 bridge Hole2 bridge Hole3

Pass 2 (-u, top tangent, G3 CCW):
               <--( G3 )--<--( G3 )--<--( G3 )--<--
                   Hole6 bridge Hole5 bridge Hole4
```

Every 360-degree circle emits as a pair of `<= 180 deg` `I/J` arcs so controllers like SimCNC never reject full-circle `R` moves. Rectangular slot grids use four continuous linear passes (`+u` bottom, `-u` top, `+v` left, `-v` right) with zero stops inside a pass.

### 3. Servo Velocity and Shutter Timing Bounds

For kerf-compensated radius `R_eff = R_cad - k / 2`, RotaryCAM caps scan speed by three simultaneous limits:

1. **Centripetal acceleration:** `60 * sqrt(a_lim * R_eff)`
2. **Axis jerk:** `60 * cbrt(j_lim * R_eff^2)`
3. **Shutter transit floor:** Every bridge must satisfy `t_bridge = L_bridge / (v_fly / 60) >= tau_off + tau_on + 1.0 ms`.

Webs narrower than the minimum bridge width (default `0.5 mm`) split the row or fall back to standard piercing instead of melting through. For example, on `6 mm` holes (`R_eff ~ 2.9 mm`) spaced with `1.5 mm` edge-to-edge webs and `0.20 ms` shutter rise/fall times, the top-tangent beam-OFF bridge spans the `7.5 mm` center-to-center pitch, so the `1.4 ms` transit floor allows up to `~321,400 mm/min` (or `~64,000 mm/min` across a `1.5 mm` beam-OFF bridge on rectangular slots), while a `0.5 G` gantry limit caps the circular arc cleanly at `~7,160 mm/min` with zero servo overshoot.

> **Cut perforated panels 3x to 10x faster without burning webs or dragging a nozzle.** Fly-cutting locks the capacitive follower over grids, enforces bridge and slat-pitch guardrails, and falls back cleanly on thick plate. [Download the Free Trial](../../download/thanks.html) to simulate your own DXF or STEP parts offline.

---

## Two Production Fiber Laser Dialects Out of the Box

You cannot turn a plasma post into a reliable laser post by swapping `M3` for a shutter pin. Plasma posts rely on ohmic touch-off (`G31` or `#4061`), arc-OK waits, consumable pauses, and velocity-locked THC on slow corners. Fiber lasers need explicit surface-plus-standoff Z datums, analog or percentage power words, stepped multi-stage pierces, frog-leap rapids, and capacitive followers that stay active in corners but **must lock** over void halos (`12.0 mm` default contour void-lock halo, `4.5 mm` fly-cut sensor halo) and fly-cut rows.

RotaryCAM v1.2 introduced our first two built-in laser machines and Lua 5.4 (`api_version = 2`) dialects, adding `on_laser_params`, `on_height_control`, and `on_fly_cut` hooks while keeping all 19 plasma posts bit-for-bit identical (and the current codebase now ships 26 dialects: 19 plasma and 7 fiber laser across 28 built-in machines):

| Control Feature | SimCNC Laser Mode (`simcnc_laser`) | Raycus / CypCut FSCUT (`cypcut_fscut`) |
|---|---|---|
| **Hardware** | CSLab CSMIO/IP-S + SimCNC 3.6+ | Friendess FSCUT / CypCut + Raycus |
| **Power Word** | `S0..100` (0 to 10 V analog) | `S0..100` (percentage power) |
| **Contour Beam** | `M62 P<pin>` / `M63 P<pin>` | `M03` / `M05` |
| **Fly-Cut Shutter** | `M62 P0` / `M63 P0` (motion-synced) | `M106` / `M107` (or optional `M62`/`M63`) |
| **Assist Gas** | `M62 P1` ON / `M63 P1` OFF | `M07` (O2), `M08` (N2), `M108` (Air), `M09` OFF |
| **Follower** | `M62 P2` follow / `M63 P2` lock | BCS100 internal (zero `M100` to `M103`, zero flat-sheet Z moves) |

Both dialects enforce strictly disjoint I/O namespaces. On `simcnc_laser`, header comments publish `; ROTARYCAM SIM: ... SHUTTER_PIN=0 GAS_PIN=1 FOLLOW_PIN=2 LASER_POWER_MAX=100` so offline linters and operators verify pin mapping without guessing. On `cypcut_fscut`, BCS100 owns flat-sheet Z standoff and height tracking internally via `(CYP_LAYER_1: ...)` and `(CYP_PIERCE_1: ...)` header tables, so the post emits zero `M100` to `M103` follower codes and zero flat-sheet Z moves:

```gcode
; SimCNC Laser Mode (M62/M63 P0 synced shutter)
M62 P2                  ; Sense at solid run-in anchor
M63 P2                  ; Lock follower for scan row
G1 X12.000 Y20.000 F7200
M62 P0                  ; Shutter ON at Hole 1 top tangent
G2 X12.000 Y14.200 I0.000 J-2.900
G2 X12.000 Y20.000 I0.000 J2.900
M63 P0                  ; Shutter OFF across bridge
G1 X22.000 Y20.000      ; Beam-OFF bridge (no stop, no dwell)
M62 P0                  ; Shutter ON at Hole 2

(Raycus / CypCut FSCUT: BCS100 internal height control + M106/M107 shutter)
G01 X12.000 Y20.000 F7200
M106
G02 X12.000 Y14.200 I0.000 J-2.900
G02 X12.000 Y20.000 I0.000 J2.900
M107
G01 X22.000 Y20.000
M106
```

To keep the beam from drifting onto a bridge when arcs are split into controller-safe segments, RotaryCAM locks every shutter-ON and shutter-OFF trigger to the original hole tangent points before arc segmentation and never merges adjacent moves across a shutter state boundary.

---

## Conical-Nozzle 3D Safety and Laser Safety Oracles (`w62` to `w65`)

Running our plasma verification suite against fiber laser G-code surfaced two immediate problems:

1. **Wrong head geometry:** Our 3D collision checker previously used hardcoded plasma barrel and collar heights (`70 mm` and `100 mm`). In v1.2, the verifier swaps in a process-specific conical head profile. For fiber lasers, that models the compact conical head (`0` to `18 mm` nozzle tapering `1.5` to `14.0 mm` radius, `18` to `45 mm` sensor body at `16.0 mm`, `45` to `100 mm` upper collar at `22.0 mm`) with zero plasma plume reach.
2. **Plasma false positives:** The plasma verifier treated `M8`/`M9` as a plate scribe tool and flagged beam-OFF `G1` moves as cutting with the torch off. On a fiber laser, `M08`/`M09` is nitrogen assist gas, and beam-OFF `G1` bridges are required for fly-cutting.

We made the G-code verifier process-aware (isolating plasma-only checks like arc-voltage THC and swirl chirality) and added four mutation-tested laser safety oracles (`w62` to `w65`):

| Oracle | Defect Class Caught Before Machine Execution |
|---|---|
| **`w62` Capacitive Safety** | Follower unlocked over prior voids (`12.0 mm` default contour halo, `4.5 mm` fly-cut sensor halo) or inside fly-cut rows, off-plate sensing, and frog-leap rapids below safe Z clearance. |
| **`w63` Shutter Sync** | Beam ON during `G0` rapids, unbalanced shutter pairs, bridge burns past kerf + lead tolerance, mid-row `G4` dwells, or wrong `G2`/`G3` chirality. |
| **`w64` Modal Hygiene** | Out-of-range `S` power (`> 100` SimCNC & CypCut), firing at `S0` or gas OFF, leaked plasma tokens (`#4061`, `G31`, `M33`), or dirty EOF before `M30`. |
| **`w65` Dialect Contracts** | Disjoint pin and M-code checks for `simcnc_laser` and `cypcut_fscut` (including banning `M100` to `M103` on CypCut), `<= 180 deg` arc sweeps, and conical head-envelope parity. |

Every oracle runs across all 26 shipped dialects (19 plasma + 7 fiber laser, building on the 2 fiber laser posts introduced in v1.2) in Single-Part and Pack Mode, with zero regressions on plasma output.

---

## Try RotaryCAM Offline on Your Own Parts

Whether you run a CSLab SimCNC fiber retrofit, a CypCut FSCUT flat-bed laser, or a 4-axis rotary tube plasma table, you can inspect toolpaths, fly-cut scan lines, and 3D collision envelopes offline before cutting a single sheet.

[Download the Free Trial](../../download/thanks.html) and load your own STEP or DXF files to test RotaryCAM on your real shop geometry.
