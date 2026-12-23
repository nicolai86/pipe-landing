---
title: "Killing Smartphone Lens Bow on Scrap Plate Photos with ArUco Fiducials"
date: 2027-02-12
slug: photo-to-remnant-v2-aruco-homography
description: "How RotaryCAM v1.2 turns wide-angle phone photos of irregular scrap drops into calibrated, THC-safe plasma nests using multi-scale ArUco mats, pure-Rust radial-distortion calibration, and paired concave-void nesting."
tags: [v1.2, nesting, plasma-physics, thc, remnants]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Turn irregular scrap drops into clean parts, offline"
cta_text: "Download RotaryCAM and test flat-sheet nesting, remnant workflows, and shop-ready G-code directly on your own STEP and DXF files."
image: /blog/assets/photo-to-remnant-v2-aruco-homography-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Every flat-sheet plasma shop has the same rack behind the water table: half-cut 1/4" (6 mm) and 1/2" (12 mm) A36 skeletons with plenty of usable steel between old cutouts, but too irregular to measure with a tape. You throw a drop on the slats, snap a phone photo from 1.8 m up, and drop it into CAM.

Then the torch fires 8 mm off the edge of the plate.

It is not user error. A smartphone wide-angle lens bends straight lines outward (barrel distortion). Across a 4'x8' or 5'x10' bed, a 4-point flat pinhole calibration pins the four corners cleanly while the middle of the sheet bows by 5 to 15 mm. Add wet mill-scale glare, rust patches, teal water-table reflections, and thick-plate Z-height parallax, and photo nesting turns into blown nozzles, off-plate pierces, and premature torch height control (THC) dives into pre-cut voids.

In RotaryCAM v1.2, we rebuilt **Photo-to-Remnant v2** in pure Rust (zero cloud uploads, zero C++ OpenCV runtime) to solve the metrology, plasma physics, and irregular-pocket nesting together.

![Three-panel technical overview of Killing Smartphone Lens Bow on Scrap Plate Photos with ArUco Fiducials](../assets/photo-to-remnant-v2-aruco-homography-overview.png "Killing Smartphone Lens Bow on Scrap Plate Photos with ArUco Fiducials (click to zoom)")

## 1. Printable Multi-Scale ArUco Fiducials That Survive Shop Occlusion

Four-corner paper targets break down fast on a real table when a plate slides over a card or a magnet sits on the steel instead of the slats.

RotaryCAM v1.2 generates a unit-aware (`mm` or `in`) printable fiducial mat straight from the app using 4x4 ArUco markers (6x6 cells including a 1-cell black border, chosen for strong error resistance under rotation). On a 120 x 120 mm card, each square module is 20 mm wide, giving over 15 pixels per bit across a 2,400 mm bed at 2048 px resolution.

```text
  [ID 0: TL] -------- [ID 4: TM] -------- [ID 1: TR]
       |                                       |
       |       Irregular 1/2" Steel Drop       |
  [ID 6: LM]   (with L-shaped pre-cut void)   [ID 7: RM]
       |                                       |
  [ID 3: BL] -------- [ID 5: BM] -------- [ID 2: BR]
```

Each tag yields four oriented corners locked to sub-pixel accuracy (0.15 to 0.30 px), keeping calibration tight even on handheld phone shots:

- **Occlusion tolerance:** Any 2 separated tags (8 corners) are enough for flat pinhole calibration. Radial distortion calibration runs when all 4 corner tags plus mid-edge tags are visible, or when exactly 3 tags with good radial spread (12 corners) are visible. On a printed mat, if steel covers a corner tag while 4 or more total tags remain visible, v1.2 currently falls back to 4-puck pinhole ordering rather than radial distortion correction.
- **Gated inner sub-markers:** Optional 30 mm inner 4x4 sub-markers (`ID + 16`) only decode when the outer card is large and sharp enough in the frame (at least 180 px wide, or 6+ pixels per bit), ignoring blurry or tiny markers so bad reads never corrupt the calibration.
- **Slat-level vs. plate-top target modes:** Every detected tag gets a 4 mm exclusion collar, and you choose one sheet-wide target height mode for the photo (defaulting to slat-level). In slat-level mode, all detected cards are subtracted from the steel mask so paper targets never turn into phantom tabs. When you switch to plate-top mode for magnetic targets sitting directly on the steel, exterior cards are still subtracted while strictly interior cards become magnet keep-out boxes rather than fake voids, letting you route parts around them or heal solid steel beneath removed magnets without triggering false THC locks.

## 2. Killing 5-15 mm Lens Bow with Joint Distortion Calibration

Photo-to-Remnant v2 replaces the old flat pinhole fit with a **joint perspective-and-lens-bow solver** that estimates the table tilt and wide-angle barrel curve at the same time. After scaling image pixels and bed millimeters into a balanced coordinate frame, the solver calculates the perspective warp and barrel curve directly, filters out noisy or mismatched corners, and polishes the final fit so a single bad tag corner cannot pull the sheet off square. On wide-angle test shots, mid-edge error drops from 5-15 mm to under 0.75 mm.

Two guards keep the solver honest in shop conditions:

1. **Lens-curve reliability guard:** Free single-photo barrel-distortion solving only runs when the shot has enough geometric spread to measure the lens curve reliably (6+ tags, or markers across all four quadrants with at least a 1.35x inner-to-outer radial spread). Otherwise it locks distortion to zero, falls back to flat pinhole calibration, and surfaces a warning instead of overfitting noise.
2. **Out-of-bounds and fold-back guards:** Every flattened pixel is checked to confirm it projects cleanly in front of the camera without folding back on itself, masking invalid border regions out of view instead of smearing stretched pixels onto your plate outline.

For shops with a fixed overhead camera, RotaryCAM v1.2 also includes a **multi-frame camera profile estimator** (requiring 3 or more sharp frames, with a second-order radial curve enabled automatically once you capture at least 6 frames and 96 corner points). It saves a reusable camera profile in the local database whose saved focal length informs thick-plate Z-height parallax calculations on future shots.

> **Stop burning consumables on guessed scrap edges.** Every millimeter of lens bow you eliminate is a real pierce saved on expensive plate. Try RotaryCAM's offline flat-sheet nesting and remnant tools on your own parts today: [Download the Free Trial](../../download/thanks.html)

## 3. Uncertainty-Gated Margins and Real Plate Edge vs. Nestable Area

Even a great calibration is not equally sharp everywhere on a tilted photo. Camera tilt stretches pixel error along the far edge of the table, and a 12 mm (1/2") plate sitting on top of slat-level targets shifts outward in perspective as you move away from the center of the lens.

Instead of applying one blind static offset across the whole sheet, RotaryCAM v1.2 uses the calibration's local sensitivity at every point on the bed to compute an analytical **99% position confidence radius** (in mm), plus a plate-thickness Z-height parallax margin (proportional to plate thickness and viewing angle for slat-level targets, plus a side-wall visibility margin for plate-top targets).

Before you can export G-code, the calibration passes through a deterministic three-tier quality gate:

| Gate Status | Typical Trigger | Shop-Floor Action |
| :--- | :--- | :--- |
| **Pass** | Max confidence radius `<= 1.5 mm`, foreshortening `<= 1.8`, no lens fold-back | Ready to nest and export normally. |
| **Warn** | Confidence radius `1.5 to 4.0 mm`, foreshortening `> 1.8`, slat-level parallax `> 2.0 mm`, or flat-pinhole fallback | Exports allowed; adaptive safety margins automatically widen in uncertain zones. |
| **Block** | Max confidence radius `> 4.0 mm` on multi-tag (`> 4`-corner) ArUco solves (`> 15.0 mm` on minimal 4-point ArUco; manual 4-corner overrides do not block on confidence radius), reprojection RMS `> 3.5 px`, or lens fold-back | G-code export is blocked until you re-shoot or explicitly acknowledge the override. |

Just as important is **what** gets eroded. Naive photo-nesters shrink the plate outline by 8 mm and pass that shrunken shape to the entire CAM pipeline. That causes edge-start IHS to pierce 8 mm inside solid steel, THC void-rim locking to mistime pre-cut edges, and guillotine harvest cuts to stop short of the real perimeter.

Photo-to-Remnant v2 builds exact pixel-to-millimeter distance maps and traces smooth sub-pixel contours to emit two synchronized layers:

- **Nestable area (safe interior islands and padded voids):** Eroded by a spatially varying edge margin (kerf, lead-out, bevel taper, local calibration confidence radius, and parallax) and void margin (void safety buffer, minimum pierce distance, local confidence radius, and parallax). Parts only nest inside this safe area.
- **Real plate edge (un-eroded steel perimeter and cutouts):** Kept at the true detected steel outline and fed straight into edge-start IHS piercing, THC void-rim locking, rapid tip-up and void-gap Safe-Z lifts, and guillotine harvest cuts.

To separate real steel from the water table, Photo-to-Remnant v2 evaluates perceptual color directly from the camera's chroma channels in pure Rust, fills in bright glare hotspots using surrounding pixels, and adapts its brightness threshold locally across the sheet so warm rust stays classified as steel while teal water reflections drop out.

## 4. Concave Voids, Split Multi-Island Drops, and Paired Nesting

Clean contours only pay off if the nester can pack parts into them. In v1.2, RotaryCAM's flat-sheet nester fixes three classic scrap-nesting bottlenecks:

- **Non-shrinking concave void decomposition:** Pre-cut voids split into up to 64 convex sub-shapes with consistent winding instead of collapsing to loose bounding hulls or shrinking inward under aggressive outline simplification. Concave bays inside L-cuts and C-cuts stay open for parts.
- **Single-sheet split multi-island drops:** Pinched drops split into two or three disconnected steel islands stay on one sheet and one G-code program, with combined utilization, no open-air chain-cut bridges across gaps, and Safe-Z lifts between islands.
- **Paired nesting for concave shapes and tight pocket insertion:** Compatible small concave parts pair together with full rotation and flip tracking before placement. After compaction, a distance-map pocket insertion and 1-for-1 / 2-for-1 swap pass packs leftover parts into tight interior pockets.

Client-side ArUco tag detection, printable mat SVG generation, and interactive canvas drag checks run right in the browser via WebAssembly using shared pure-Rust math, while full radial-distortion calibration, dual-layer steel segmentation, and paired concave-pocket nesting execute offline in the local native Rust engine, feeding straight into v1.1's tracked remnant inventory and QR travelers.

## Test RotaryCAM Offline on Your Own Files

Photo-to-Remnant v2 brings calibrated metrology and plasma-safe G-code to irregular drops with zero cloud subscriptions. Download RotaryCAM and run it offline on your own STEP assemblies, DXF flat parts, and cut charts.

[Download the Free Trial](../../download/thanks.html)
