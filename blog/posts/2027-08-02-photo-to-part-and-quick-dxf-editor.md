---
title: "Offline Photo-to-Part Reverse Engineering and Quick DXF Hole Editing"
date: 2027-08-02
slug: photo-to-part-and-quick-dxf-editor
description: "How RotaryCAM v1.8 turns smartphone photos of rusted brackets and thick-plate flanges into accurate, cut-ready plasma and fiber laser parts, plus quick in-CAM DXF hole editing."
tags: [v1.8, nesting, plasma-physics, fiber-laser, post-processors]
author: "Raphael Randschau"
image: /blog/assets/photo-to-part-and-quick-dxf-editor-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Turn Shop-Floor Parts Into Cut-Ready DXFs Offline"
cta_text: "Test RotaryCAM offline on your own brackets, STEP plates, and DXF nests to inspect True-Hole snapping and plasma hole guardrails."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

A customer walks into the shop at 10:30 AM holding a rusted 12 mm gusset plate and a cracked mounting flange. They need six duplicates before the afternoon truck leaves. Measuring every fillet and bolt circle with calipers and redrawing it in CAD eats 45 minutes before the torch fires. Generic smartphone "photo-to-DXF" apps quietly ruin thick plate: perspective foreshortening inflates a 200 mm flange by 4 mm, coarse polygon tracing turns fillets into jagged facets, and sidewall shadows turn round M12 bolt holes into ovals.

Equally frustrating is the CAD detour for a five-second hole tweak: bumping four 10.5 mm holes to 13.0 mm clearance or adding two symmetric mounting holes on a tab. RotaryCAM v1.8 addresses both workflows 100% offline for plasma and fiber laser shops using local ArUco vision calibration, grazing-rim de-parallax geometry, and an in-CAM DXF hole editor backed by real plasma and press-brake guardrails.

![Three-panel engineering diagram showing ArUco homography rectification and CIELab rust rescue, thick-plate camera pose calibration with grazing-rim de-parallax and transverse-arc circle recovery, and the in-CAM Quick DXF Hole Editor with plasma pierceability checks, CenterSpot drill advisories, and press-brake BendCorridor clearance guards.](../assets/photo-to-part-and-quick-dxf-editor-overview.png "Offline photo-to-part reverse engineering and Quick DXF Hole Editor in RotaryCAM v1.8 (click to zoom)")

## 1. Sub-Pixel Contour Tracing, CIELab Rust Rescue, and Full-Span Rectification

Most shop-floor vision tools reuse remnant-nesting masks to trace parts. That works for coarse scrap sheets, where 0.5 mm polygons and morphological erosion keep parts inside the skeleton, but on a reverse-engineered bracket it chews away bolt-hole roundness and tight fillets.

RotaryCAM v1.8 processes closed outer and interior contour rings with tight simplification tolerance before curve fitting:

```text
eps = min(0.12 mm, 0.35 * dx_px)
```

Three stages keep shop-floor photos clean before curve fitting runs:

- **CIELab rust rescue:** When bright steel sits against a darker background, the segmentation pass applies a CIELab color check (`a* > 1.5`, `b* > 10.0`, `L* > 25.0`) so orange rust and mill scale stay grouped with the metal instead of dropping out as holes.
- **Single-pass full-span ArUco rectification:** ArUco fiducials rectify the full calibration span in a single homography pass at up to `4.0 px/mm`, capped at `2048 px` on native desktop builds and `1024 px` in browser WASM builds.
- **Nyquist physical void floor:** Sub-Nyquist sensor speckle and dust are discarded while preserving real fastener holes via:

```text
A_void_min = max(9 * dx_px^2, (pi / 4) * (1.5 mm)^2)
```

## 2. Camera Pose Provenance and Caliper Scale Validation

Hold a phone `600 mm` above a calibration mat and photograph a `12 mm` thick steel flange. The top face of the plate sits 2% closer to the lens than the mat plane underneath. Without height compensation, a `200 mm` flange projects onto the mat plane at `204 mm`, a `4.0 mm` error that breaks fit-up on every single hole.

For plate thicker than `3.0 mm`, RotaryCAM v1.8 tracks whether the shot has a verified camera geometry source:

| Provenance Source | How It Works on the Shop Floor | Best Use Case |
|---|---|---|
| Saved Camera Intrinsic Profile | Saved principal point, focal length, and lens distortion calibration | Dedicated overhead camera mount at the layout table |
| Plate-Top Target Plane | Calibration target resting flush on the top face of the part | Thick plate (`10 mm` to `25 mm`) with zero height offset error |

When camera pose provenance is absent on plate thicker than `3.0 mm`, the core caliper scale check requires a measured reference scale factor strictly bounded to `[0.85, 1.15]`. That window is wide enough to correct realistic uncalibrated lens error while immediately rejecting fat-finger `10x` or mm-vs-inch typos.

> **Turn walk-up brackets into cut-ready G-code without 45-minute CAD detours.** RotaryCAM runs 100% offline on your shop workstation, combining scale-verified tracing, True-Hole snapping, and plasma kerf guardrails before you burn a single inch of steel. [Download the Free Trial](../../download/thanks.html)

## 3. Grazing-Rim De-Parallax and Transverse-Arc Circle Recovery

Even with a known camera height `H_cam`, a thick plate casts a subtle geometric trap: on the side of the silhouette facing away from the camera nadir `C_xy`, the lens sees the elevated top rim, while on the side facing toward the camera, the lens sees the true mat-plane contact edge. A naive uniform shrink pulls both sides inward and distorts the part.

RotaryCAM v1.8 applies piecewise silhouette de-parallax around the camera nadir `C_xy` (defaulting to the part centroid at an `850 mm` reference camera height in the stock pass when an explicit camera pose is not supplied) before circle or biarc fitting. Each boundary vertex `p_i` (radial vector `r_i = p_i - C_xy`, outward normal `n_out,i`) gets a smooth occlusion weight `w_i = smoothstep(r_hat_i . n_out,i)`, shifting only outward, far-side top-rim segments inward:

```text
delta_r_i = w_i * t * (||r_i|| / H_cam)
```

Near-side, camera-facing mat-plane contact edges stay anchored right where they touch the mat.

Thick-plate bolt holes face an even trickier problem under oblique viewing angles. Whenever sidewall occlusion satisfies `t * tan(theta) >= 0.45 * D_app`, the camera sees the top rim on one side of the bore and the bottom rim on the other, turning the apparent hole into an ellipse:

```text
      Camera ray (angle theta)
             \
  Top rim  ___\____      <- occluded along radial direction r_hat_center
  Plate t |   |\   |
  Bot rim |___|_\_ |     <- un-occluded arcs sit perpendicular to r_hat_center
                 \          (|r_hat_center . n_i| <= 0.35)
```

Standard contour snapping runs a full-ring Taubin circle fit, snapping rectified rings within `0.25 mm` RMS to exact True-Hole circles and fitting smooth non-circular contours with deterministic biarcs. For severely occluded thick-plate bores where full-ring least-squares fitting degrades, the geometry kernel also provides a transverse-arc Taubin circle fit that samples only the two un-occluded arcs perpendicular to `r_hat_center` (`|r_hat_center . n_i| <= 0.35`).

## 4. Quick In-CAM DXF Hole Editor with Plasma and Press-Brake Guardrails

Once a part is traced or imported from a customer DXF, operators often need fast hole adjustments without jumping back into CAD. The v1.8 Studio Suite panel lets you resize an existing circular bolt hole by Hole ID and target diameter, or add a 2-hole or 4-hole symmetric circular mounting pattern directly onto the part.

Every hole edit is checked against fabrication physics:

- **Pierceability floor (`D >= k + 0.5 mm`):** In the core geometry kernel, resizing or placing a hole smaller than kerf plus `0.5 mm` is flagged with a structured diagnostic before G-code generation, catching impossible sub-kerf pierces early.
- **`CenterSpot` drill advisories:** On plasma, cutting holes below the thickness and kerf aspect floor (`D < max(1.2 * t, 2.5 * k)` in the geometry kernel, with configurable thickness and kerf ratio thresholds in the Studio Suite and API) produces heavy taper, top dross, and out-of-round bores. Whenever a hole edit crosses that threshold, RotaryCAM returns a spot-drill advisory so the operator knows to mark the center for drilling instead of burning a bad plasma hole.
- **Press-brake `BendCorridor` clearance guards:** Resizing or placing a mounting hole near a bend line checks clearance against the press-brake pull zone (`[-0.5 * BA - 2 * t, +0.5 * BA + 2 * t]` in the geometry kernel, paired with a conservative `2.5 * t` quick-check floor in the Studio Suite endpoint) so you know immediately if a bolt circle drifts into V-die distortion territory.

## 5. Stable TNP Identity, Pre-Export Checks, and Shop-Floor Defaults

Quick hole edits should never scramble lead-ins or kerf rules. In-place hole resizes preserve Topological Naming Protocol (TNP) identity, while newly added circular holes receive deterministic IDs derived from their quantized geometry and creation index. Changing photo-to-part and hole-editor settings integrates with RotaryCAM's Parametric Timeline so Undo and Redo refresh compiled G-code cleanly.

Before export, three WASM-safe runtime IR invariants audit caliper and camera-provenance gates, hole edge clearance, and press-brake bend-HAZ corridor clearance. Our `w94` flat-plate fuzz oracle continuously verifies those three checks across Plasma and Fiber Laser test bodies.

Shop defaults for trace resolution, contour tolerance, calibration target plane, and plasma spot-drill ratios live behind the `⋮` User Preferences menu, and automated workflows can invoke `v18_photo_to_part_trace` and `v18_quick_hole_edit` through `rotarycam-mcp`.

**Shop-floor takeaways:** rest the ArUco target flush on top of thick plate or verify scale with calipers inside `[0.85, 1.15]` on plates over `3.0 mm`, shoot rusted parts on a clean contrasting mat, follow `CenterSpot` drill advisories on small plasma holes rather than burning tapered bores, and keep mounting holes clear of the press-brake `BendCorridor`.

## Test RotaryCAM Offline on Your Own Brackets and DXF Files

Load your own STEP plates, DXF brackets, and plasma or fiber laser cut charts into RotaryCAM offline to verify True-Hole compensation, kerf guardrails, and G-code output directly on your shop computer. [Download the Free Trial](../../download/thanks.html)
