---
title: "Offline ASME Piping Catalog and Zero-NaN 2D Parametric Flanges, Repads, and Cradles"
date: 2027-06-23
slug: asme-piping-catalog-and-2d-accessories
description: "RotaryCAM v1.6 embeds an offline ASME, AWWA, and MSS piping catalog with 2D parametric flanges, geodesically unrolled saddle repads, and pipe cradles wired straight into flat nesting and thick-plate hole protection."
tags: [v1.6, piping, nesting, fiber-laser, plasma-physics]
author: "Raphael Randschau"
image: /blog/assets/asme-piping-catalog-and-2d-accessories-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Cut ASME Flanges and Saddle Repads Without CAD Rework"
cta_text: "Generate slip-on rings, auto-split repads, and pipe cradles straight into flat nesting with offline ASME tables and thick-plate hole protection."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Every pipe shop knows the small-parts tax. A spool job asks for a dozen 6" Class 150 slip-on ring flanges in 25.4 mm (1") plate, four 8" x 8" Sch 40 saddle repads in 10 mm plate, and a stack of pipe-support cradles. Someone burns an hour redrawing standard flanges in CAD, cuts a bore to raw 168.3 mm pipe OD instead of ASME `B_min` (170.7 mm), or hits `#NUM!` in an Excel repad sheet when an equal-diameter tee breaks `arcsin`. On the plasma table, 22.2 mm bolt holes in 25.4 mm plate taper out because the hole-to-thickness ratio is under 1:1.

RotaryCAM v1.6 embeds an offline, deterministic ASME, AWWA, and MSS piping catalog directly inside its geometry engine and pairs it with 2D parametric accessory generators that feed straight into flat-sheet nesting with thick-plate hole protection for plasma and fiber laser tables.

![Three-panel engineering diagram showing the offline ASME, AWWA, and MSS piping catalog lookup, a slip-on plate ring flange with two-holing bolt angles and an OD weld-toe scribe circle, and a geodesically unrolled equal-diameter saddle repad auto-split with ASME B31.3 weep holes](../assets/asme-piping-catalog-and-2d-accessories-overview.png "Offline ASME catalog lookup, two-holed flange plate with scribe marks, and auto-split saddle repad unroll (click to zoom)")

## 1. An Offline Piping Catalog Built Into the CAM Engine

The built-in piping catalog runs completely offline with zero external CAD plugins and lossless `DN 15..1200 <-> NPS 1/2"..48"` conversion across six shop-critical standards:

| Standard | Coverage | Key Dimensions |
|---|---|---|
| ASME B36.10M / B36.19M | NPS 1/2" to 48", Sch 5 to XXS | Pipe OD and wall thickness `t` |
| ASME B16.5 | NPS 1/2" to 24" (excl. 22"), Classes 150 to 1500; Class 2500 up to 12" | OD, BCD, `N`, bolt/hole dia, `B_min`, `t_f`, hub `Y`, RF OD |
| ASME B16.47 Series A & B | NPS 26" to 48", Classes 150 to 900 (Class 75 on Series B) | MSS SP-44 (Series A) and API 605 (Series B) |
| AWWA C207 | NPS 4" to 48", Classes B, D, E, F | Steel ring thickness, `B_min` bore, OD, BCD, bolts |
| ASME B16.9 | Elbows, tees, reducers, caps | Center-to-end take-out dimensions |
| MSS SP-97 | Weldolet, Sockolet, Thredolet | Run-pipe cutouts and branch seat heights |

Baking these tables into the engine prevents three common fit-up errors:

1. **Raised-face thickness accounting:** On Class 150 and 300 flanges, the 1.6 mm (1/16") raised face is included inside tabulated `t_f` and hub length `Y`. On Class 400 and above, the 6.4 mm (1/4") raised face adds on top. Every catalog entry tracks whether the raised face is included in plate thickness and hub length, keeping thickness, hub setback, and spool import aligned.
2. **Proper slip-on bore clearance (`B_min`):** NPS 6" pipe OD is 168.3 mm, while ASME B16.5 `B_min` is 170.7 mm. RotaryCAM cuts tabulated `B_min` bores on ASME B16.5 and AWWA C207 rings, and applies a `+4.8 mm` large-bore clearance (`pipe OD + 4.8 mm`) on ASME B16.47 plate rings, saving 15 minutes of die-grinding per ring.
3. **Bolt clearance and code compliance:** Standard bolt holes default to `d_bolt + 3.175 mm` (+1/8"), overridable only on custom flanges. Catalog lookups and accessory generation responses also return a B31.3 compliance advisory noting that a plate-cut B16.5 or B16.47 ring is a non-hubbed bolt-pattern plate ring and reminding the shop to verify ASME B31.3 code compliance.

## 2. Two-Holed Flanges, Scribe Marks, and Thick-Plate Protection

Piping flanges are normally "two-holed" so bolt holes straddle the vertical and horizontal centerlines. RotaryCAM computes `start_angle_deg = 180.0 / N` automatically (`22.5 deg` on 8-bolt rings, `15.0 deg` on 12-bolt rings), with a manual clock-angle override when needed.

Alignment marks and cutting rules protect the finished weld:

- **Default scribe-only marks:** Four 8.0 mm radial `"SCRIBE"` ticks at 0, 90, 180, and 270 deg inward from the OD, plus a concentric weld-toe scribe circle at `D_toe = D_pipe_OD + 2 * w_fillet` on slip-on rings. Fitters center the pipe and gauge fillet size without soapstone.
- **Clamped outer micro-notches:** Optional outer-rim micro-notches are hard-clamped to `depth <= 2.0 mm` (default 1.5 mm) on the outer rim only, and disallowed on the inner bore to prevent weld-root or gasket stress risers.
- **Thick-plate bolt-hole protection:** Catalog flange thickness `t_f` populates the part's plate thickness automatically, while the accessory generator checks `d_hole / t` at generation time. When generated for plasma with `d_hole / t < 1.25` (such as a 6" Class 150 ring with `t_f = 25.4 mm` and 22.2 mm holes, where `d_hole / t = 0.87`), the generator outputs `"SCRIBE"`-layer `CenterSpot` crosshairs and reference circles instead of cut holes so you can punch clean holes on a mag drill rather than scrapping 1" plate to taper. Generating the flange for fiber laser (via the API or automation workflow) or for thinner plate where `d_hole / t >= 1.25` outputs full-cut bolt-hole circles. Because `"SCRIBE"` marks are baked into the 2D geometry at generation time (and the Studio UI currently generates for plasma by default), moving a part to fiber laser requires regenerating it for fiber laser rather than switching the machine after the fact.

> **Stop losing 1" plate to bad bores and tapered bolt holes.** RotaryCAM runs offline, pulls tabulated ASME bores automatically, and converts undersized plasma bolt holes to `CenterSpot` marks before you strike an arc. [Download the Free Trial](../../download/thanks.html) and test it on your own parts.

## 3. Geodesic Saddle Repads Without Equal-Diameter NaN Failures

Legacy repad spreadsheets compute the outer pad boundary with `arcsin((R_br + W_pad) / R_run)`. On an equal-diameter `8" x 8"` tee or large lateral, the ratio exceeds `1.0` and throws `NaN`.

RotaryCAM v1.6 solves saddle repads in three deterministic steps:

1. **Neutral bending axis unroll:** Cylinder coordinates `(x, theta)` map to `(u, v) = (x, R_neutral * theta)` using `R_neutral = R_run + K * t_pad` (`K` in `[0.33, 0.55]`, default `0.50`).
2. **Dual-surface clearance envelope (`Gamma_hole`):** The branch intersection is evaluated on both inner (`lambda = 0`, radius `R_run`) and outer (`lambda = 1`, radius `R_run + t_pad`) pad surfaces against `R_br + c_weld` across branch angles `30 to 90 deg` and lateral offsets. Taking the 2D outer envelope automatically captures the `+t_pad * cot(alpha)` shift at the obtuse toe on oblique laterals (a full +10 mm on a 45 deg lateral in 10 mm plate) so the rolled pad drops on without hand grinding.
3. **2D outward polygon offset (`Gamma_outer`):** Instead of inverting `arcsin`, the outer boundary is computed by a rounded outward offset of `Gamma_hole` by the pad width. Equal-diameter tees stay finite and smooth every time.

```text
          v (R_neutral * theta)
          ^
          |    .----- Gamma_outer (2D round offset by W_pad) -----.
          |   /     o 1/4" NPT weep hole (d_toe >= max(15,1.5t))   \
    v_mid +--|-----=== 3.0 mm split seam (wrap > 180 deg) ===-------|--> u (run)
          |   \    ( Gamma_hole: ID + OD dual-surface envelope )   /
          |    '--- o 2nd weep hole (ASME B31.3 §328.5.4(g)) -----'
```

## 4. Auto-Split Over 180 Degrees, Weep Holes, and 1-Click Nesting

Wrap angle is measured directly from the unrolled outer boundary: `delta_theta = (v_max - v_min) / R_neutral`. When auto-split over 180 deg is enabled and `delta_theta > 180 deg`, the planner splits the repad along the symmetry seam (`v = v_mid`) with a configurable weld gap (default `3.0 mm`), outputting two ready-to-roll halves and two `1/4" NPT` (`11.11 mm`) weep holes per ASME B31.3 section 328.5.4(g).

Each weep hole sits at the 2D medial low-point flank and enforces `d_toe >= max(15.0 mm, 1.5 * t_pad)` from the bore, outer perimeter, and split seam (omitting the weep hole with a structured warning if the pad is too narrow). When generated for plasma on plate `>= 8.0 mm`, the generator switches the 11.11 mm hole to a `"SCRIBE"`-layer `CenterSpot` mark for tapping prep, while generating for fiber laser or thinner plate cuts full diameter. Repad generation API and automation responses also include a `VERIFY REPAD SIZING PER ASME B31.3 §304.3.3` advisory alongside the part.

In the Studio UI, the same workflow generates pipe-support saddle cradles (60 to 180 deg wrap, optional tab-and-slot stiffeners) and trapezoidal shoe gussets with 10 to 15 mm weld-relief snipes (with trunnion wear plates and the full DN 15 to 1200 flange generation range available via the API and automation interface; Studio UI flange generation currently maps DN 50 to 300, while catalog lookup covers the full range). One-click Send to Nesting hands the generated contours and plate thickness straight into flat-sheet nesting with zero DXF export, creating a single part (or two halves for a split repad) using the active session material.

## 5. Pre-Export Safety Checks, Shop Defaults, and Batch Automation

Built-in generator guards and pre-export safety checks watch over every accessory before you cut plate. Input and geometry guards reject outer-rim notches deeper than `2.0 mm`, disallow inner-bore notches by design, and omit unsafe weep holes with a warning rather than cutting into a weld toe. Alongside those guards, six automatic pre-cut safety checks audit each generated part and log warnings or errors to the session diagnostics panel (and automated QA audits) for non-finite repad vertices, under-clearance catalog bolt holes, weep-hole toe violations, or unsplit `> 180 deg` repads.

Every run records a Parametric Timeline step for deterministic Undo/Redo, every setting exposes a `⋮` shop-default menu (with European comma-decimal parsing like `0,48`), and both catalog lookups and flat-accessory generation are exposed through RotaryCAM's automation interface for scripted or AI-assisted batch kit generation.

## Try RotaryCAM Offline on Your Own Parts

Whether you cut 1" slip-on flanges on plasma, roll equal-diameter repads, or nest pipe-support kits on a fiber laser, RotaryCAM runs offline on your shop machine. Load your own STEP or DXF files, inspect the compiled G-code, and see how RotaryCAM protects your plate before you burn a sheet.

[Download the Free Trial](../../download/thanks.html)
