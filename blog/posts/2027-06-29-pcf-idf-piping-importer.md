---
title: "Pure-Rust PCF and ISOGEN IDF Import: Exact Cut-to-Cut Piping Without a CAD Kernel"
date: 2027-06-29
slug: pcf-idf-piping-importer
description: "RotaryCAM v1.6 introduces a fast, standalone pure-Rust PCF and 80-column Fortran IDF piping importer that computes exact weld-to-weld cut lengths, normalizes slip-on flanges geometrically, and enforces convex ASME B16.25 bevel rules without CAD kernel overhead."
tags: [v1.6, piping, rotary, bevel, nesting]
author: "Raphael Randschau"
image: /blog/assets/pcf-idf-piping-importer-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Turn Plant Isometrics Into Rotary G-Code"
cta_text: "Import PCF and ISOGEN IDF spools directly into 1D stick nesting with exact weld-to-weld cut lengths and convex ASME B16.25 bevel prep."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Every pipe fab shop knows the Monday morning isometric bottleneck. A client sends `.pcf` files from AutoCAD Plant 3D, Revit, SolidWorks Routing, or AVEVA E3D, alongside legacy `.idf` files from SmartPlant Isometrics. Turning those spools into 1D stick nests for a rotary plasma or fiber laser table usually means manual spreadsheet take-outs, re-typed coordinates, and costly fit-up rework.

One double-deducted elbow take-out scraps a 6-inch Schedule 40 spool. One misread Class 600 slip-on flange hub leaves a pipe 6.4 mm short at the tack table. Sending a 25 mm wall through a 5-axis plasma head with a compound J-bevel gouges the pipe OD before the welder strikes an arc.

RotaryCAM v1.6 eliminates that manual step with a fast, standalone pure-Rust PCF and ISOGEN IDF importer that loads spools instantly on a shop PC without heavyweight CAD kernel overhead or crashes. It parses plant isometrics directly, computes exact weld-to-weld cut lengths, enforces plasma and fiber laser bevel physics, and feeds every stick straight into 1D rotary stick nesting.

![Three-panel engineering diagram showing PCF and 80-column Fortran IDF parsing, geometric FLSO slip-on flange and asymmetric root-gap cut-length math, and convex ASME B16.25 YTop bevel prep feeding 1D rotary stick nesting](../assets/pcf-idf-piping-importer-overview.png "How RotaryCAM v1.6 converts Plant 3D, AVEVA, and ISOGEN piping spools straight into nested rotary plasma and fiber laser G-code (click to zoom)")

## 1. Kernel-Free Parsing for `.pcf` and 80-Column Fortran `.idf`

Most CAM systems boot a heavyweight 3D CAD kernel just to cope a branch tee or measure a straight pup stick, slowing down shop PCs and inviting import crashes. RotaryCAM v1.6 mirrors our pure-Rust DSTV importer without any CAD kernel dependency, normalizing both `.pcf` and `.idf` files into one consistent shop cut-list model for instant loading.

Real plant exports are rarely clean UTF-8, so the parser handles legacy shop files natively:

- **Mixed encodings:** Transparently decodes UTF-8 (with or without BOM), UTF-16LE, UTF-16BE, and Windows-1252 (common in European Plant 3D and AVEVA exports), normalizing Windows (CRLF) and Unix (LF) line endings automatically before reading the file.
- **DN and NPS catalog resolution:** Resolves bores through an explicit piping catalog honoring `UNITS-BORE MM` and `INCH`, including fractional imperial bores (`1 1/2`, `2-1/2`, `3/4"`, `0.75`) and schedule aliases (`STD`, `XS`/`XH`, `XXS`/`XXH`, `S-40S`, `SCH 80`, `10S`).
- **Authentic 80-column Fortran `.idf` slicing:** Legacy ISOGEN `.idf` files pack coordinates into fixed columns. Adjacent negative numbers concatenate with no whitespace (such as `-10500-20400` packed into compact 6-column Fortran fields across columns 6 to 17, or 0-indexed columns 5 to 17), breaking whitespace-splitting parsers. RotaryCAM slices fixed Fortran columns directly, decodes `-6` and `-21` coordinate divisors (`/100` mm or `/16` inch), converts `1/16"` integer bores (`96` to `6"` NPS, `24` to `1-1/2"` NPS), and maps record codes (`100` PIPE, `30..39` ELBOW/BEND, `45..49` TEE/TEE-SET-ON, `55..59` REDUCER, `105..107` FLANGE/FLSO/FLANGE-BLIND).
- **`ERECTION-ITEM` filtering:** Field valves, gaskets, bolts, and `STATUS ERECTION` items stay out of shop cut-lists by default while remaining in the read-only BOM summary.

## 2. Exact Weld-to-Weld Cut Lengths and Asymmetric Root Gaps

The classic spreadsheet error in piping CAM is deducting fitting take-outs twice. In PCF and IDF files, `PIPE` `END-POINT` coordinates `(P1, P2)` already end at the weld line or fitting face. Raw pipe span is always measured directly as the Euclidean distance `L_raw = || P2 - P1 ||_2`, so RotaryCAM never double-deducts ASME B16.9 take-outs or gasket thicknesses on `PIPE` records.

From `L_raw`, RotaryCAM applies asymmetric weld root gap deductions (default `2.4 mm`) per pipe end:

- **Pipe-to-forged-fitting butt weld** (`WN` flange, B16.9 elbow, tee, reducer, cap): deduct `1.0 * g_root` from the pipe end, since forged fittings are fixed-length.
- **Pipe-to-pipe butt weld** (pup-to-pup or field splice): deduct `0.5 * g_root` from each mating pipe end so the combined gap equals `g_root`.
- **Field-fit weld (`SKEY WF` / `FFW`):** add the trim allowance (default `100.0 mm`, or explicit PCF attribute) and force a square cut for field trimming. Because the current parser does not classify standalone PCF `WELD` blocks, placing `SKEY WF` or `FFW` on a recognized mating component at one end applies the `+100.0 mm` trim and square cut to that end only; tagging `SKEY WF`/`FFW` (or `WELD-TYPE FFW`) directly on the `PIPE` block itself applies `+100.0 mm` and a square cut to both ends (`1,200.0 mm` becomes `1,400.0 mm`).

On a 1,200.0 mm raw 6-inch span with a `2.4 mm` root gap:

| Pipe End Configuration | End 1 | End 2 | Final Cut Length |
|---|---|---|---|
| `WN` Flange to `90°` Elbow | `-2.4 mm` | `-2.4 mm` | `1,195.2 mm` |
| `WN` Flange to Pipe Splice | `-2.4 mm` | `-1.2 mm` | `1,196.4 mm` |
| `WN` Flange to `FFW`-Tagged Mating Component | `-2.4 mm` | `+100.0 mm` | `1,297.6 mm` (End 2 Square) |

> **Stop losing half a shift to manual pipe take-outs.** RotaryCAM runs 100% offline on your shop PC or Mac, turning STEP, DXF, DSTV, and soon PCF/IDF spools into verified rotary plasma and fiber laser G-code with zero cloud lock-in. [Download the Free Trial](../../download/thanks.html)

## 3. Vendor-Agnostic `FLSO` Slip-On Flange Normalization

Exporters disagree on whether a `PIPE` `END-POINT` ends at a slip-on flange's raised face or hub back. Instead of brittle vendor guesses, RotaryCAM normalizes `FLSO` ends geometrically from the measured distance `d_face` between the pipe endpoint and the mating flange face plane:

```text
Delta_L_FLSO = d_face - (t_pipe + 1.6 mm + f_RF_excl)
```

Here `t_pipe + 1.6 mm` sets the standard internal fillet weld setback, and `f_RF_excl` comes from the ASME B16.5 and B16.47 catalog: `0.0 mm` for Class 150 and 300 (raised-face height included in flange thickness/Y) versus `6.4 mm` for Class 400 and above (raised-face height excluded). On a 6-inch Schedule 40 pipe (`7.11 mm` wall) ending flush with the face (`d_face = 0.0 mm`), Class 150 trims `8.71 mm` while Class 600 automatically trims `15.11 mm`.

## 4. Analytic 3D Spool Geometry Without a CAD Kernel

Without loading a B-Rep kernel, RotaryCAM synthesizes analytic 3D rotary geometry and cut-item metadata for the fittings that slow down fab shops:

- **`TEE-SET-ON`:** Generates an analytic 3D rotary saddle cope on the branch pipe and a matching header cutout on the run pipe with exact branch angle and weld clearance.
- **Pulled vs. mitered `BEND`:** Pulled bends (`NUMBER-OF-MITRES` absent or `0`) route into bent-tube arc-length unrolling with fixed end witness ticks (`15.0 mm` from each pipe end). Mitered bends (`>= 1`) split into mitered cut items with computed half-miter angle metadata, square end bevels, and flat `90°` end-cut rings (rather than sinusoidal mitered toolpaths).
- **`REDUCER-ECCENTRIC`:** Resolves `FOB` (Flat on Bottom) or `FOT` (Flat on Top) from the `FLAT-DIRECTION` attribute or the vertical (`Z`) offset between the small and large reducer endpoints (matching adjacent pipes by proximity), and adds an axial `10 mm` witness tick at `A = 0.0°` labeled `FOB` or `FOT`.

In v1.6, the focus is getting PCF and IDF spools straight into 1D stick nesting and rotary cutting. Full STEP assembly fitting recognition, compound 3D rolled-offset assembly solving, and multi-page Spool Fit-Up Shop Traveler PDFs ship in v1.7.

## 5. Convex ASME B16.25 Bevels and the Concave J-Bevel Guard

For 5-axis plasma and fiber laser setups, RotaryCAM computes ASME B16.25 weld preps strictly as convex `YTop` bevel metadata (default `37.5 deg`, `1.6 mm` root land), clamped against configurable import options (defaulting to 5-axis beveling enabled, `45 deg` max tilt, and `50 mm` max effective thickness unless overridden in the import options or automation arguments). On import, those angles and root lands populate feature bevel metadata; generating 5-axis bevel passes in G-code requires explicit bevel overrides.

ASME B16.25 Fig. 2(b) and 3(b) two-slope concave compound J-bevels (`37.5 deg / 10 deg`) are explicitly forbidden. A plasma arc or fiber laser beam is a straight kerf; cutting a re-entrant concave slope gouges up to `6.5 mm` into the pipe OD wall:

```text
  Convex YTop (Valid Plasma/Laser)     Concave Compound J-Bevel (Forbidden)
       \  37.5 deg                          | 10 deg
        \                                   |   <- straight beam gouges
         \____ 1.6 mm land                   \     up to 6.5 mm into OD
         |                                    \____
  -------+----------------------       -------+---------------------------
```

On thick walls (`t > 22 mm`), RotaryCAM keeps the bevel single-slope convex `YTop` and returns an advisory message in the import and take-out/bevel configuration report JSON (`report.advisories`) so shops know to route J-prep WPS joints to a mechanical beveler instead of scrapping heavy pipe. Square cuts are enforced automatically on thin walls (`t < 4.8 mm`), `FLSO`/`SW`/`THRD` ends, `FFW`/`WF` trim ends, and whenever 5-axis beveling is disabled in the import options for 4-axis machines.

## 6. Direct-to-Nesting Pipeline and Import-Time Safety Checks

Imported spools wrap into multi-pipe sessions feeding directly into 1D rotary stick nesting and bent-tube workflows. Every setting supports comma-decimal input (`2,4` or `2.4`), saves to `⋮` User Preferences, records to the Parametric Timeline for Undo/Redo, and supports headless batch or ERP automation through RotaryCAM's MCP server so CAM engineers can import spools and adjust take-out or bevel settings programmatically.

Five automated import-time safety checks audit every spool's imported cut data (logging findings to the diagnostics panel without blocking session creation or G-code export, and verified continuously by our automated piping audit suite):

| Import Safety Check | Defect Flagged |
|---|---|
| Concave J-bevel guard | Concave two-slope compound J-bevels on plasma or fiber laser |
| Square-end bevel lock | Bevels applied to `FLSO`, `SW`, `THRD`, `FFW`/`WF`, thin wall, or 4-axis-disabled imports |
| Double take-out drift check | Cut-length drift beyond `0.25 mm` from weld-to-weld math |
| Erection-item cut-list filter | Field items leaking into shop cut-lists when excluded |
| Positive cut-length check | Zero or negative cut lengths (`<= 0.0 mm`) after root-gap or flange deductions |

## Test RotaryCAM Offline on Your Own Shop Parts

Want to see how RotaryCAM handles rotary coping, 1D stick nesting, and plasma or fiber laser G-code on your own parts? Download the free trial and test your own STEP and DXF files completely offline before v1.6 lands. [Download the Free Trial](../../download/thanks.html)
