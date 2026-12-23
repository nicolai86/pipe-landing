---
title: "Cutting Custom .TTF and .OTF Steel Signs Without Burning Thin Letters"
date: 2027-03-15
slug: sign-builder-custom-fonts
description: "RotaryCAM v1.3 adds local .ttf and .otf font uploads to the Sign & Monogram Builder, with kerf-plus-HAZ thin-stroke checks, live WASM previews, and single-piece bridge guarantees."
tags: [v1.3, signage, plasma-physics, kerf, cad-cam]
author: "Raphael Randschau"
image: /blog/assets/sign-builder-custom-fonts-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Cut Custom-Font Steel Signs Without Burning Thin Strokes"
cta_text: "Upload shop .ttf and .otf fonts once, catch narrow strokes before piercing, and export single-piece bridged signs offline."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

A customer emails a cursive wedding monogram or a ranch brand font they bought online and wants it cut from 1/8-inch (3.2 mm) mild steel by Friday. On a laptop screen, the script looks sharp. On a CNC plasma table, it turns into twenty minutes of prep work and a scrap plate.

First, you open a vector editor, convert the text to outlines, weld overlapping script tails by hand, draw manual bridges for every `O`, `A`, `R`, and `8`, and export a DXF. Then you load the plate, hit Cycle Start, and watch a 45 A arc melt a 1.8 mm cursive crossbar into slag while an unbridged counter island drops through the slats.

In RotaryCAM v1.3, the Sign & Monogram Builder accepts `.ttf` and `.otf` font files directly. Upload a customer font once, save it to your local shop library, and let the engine handle curve flattening, kerf-plus-HAZ thin-stroke checks, letter welding, and single-piece bridging before a single torch pierce.

![Three-panel engineering diagram showing TTF and OTF bezier extraction, kerf-plus-HAZ opposing-wall thin-stroke analysis, and single-piece bridged union geometry in RotaryCAM v1.3.](../assets/sign-builder-custom-fonts-overview.png "From customer font file to single-piece cut-ready steel sign (click to zoom)")

## 1. Why Skinny Letters Disappear on a Plasma Table

A plasma kerf is not a razor blade. On 1/8-inch (3.2 mm) mild steel with a 45 A fine-cut or standard nozzle, the kerf width sits around 1.4 mm. Even when your CAM software offsets the toolpath by half the kerf (`0.7 mm`) on each side of a letter stroke, heat still conducts sideways into the metal. That heat-affected zone (HAZ) softens the edge, rounds off tight peninsulas, and causes top-edge melt-back whenever two opposing cuts pass too close together.

When a narrow script crossbar or serif stem is cut from both sides, the surviving steel bridge has to beat the kerf plus two HAZ margins:

```text
  Pass 1 (top edge)       Surviving steel?       Pass 2 (bottom edge)
  ==================|~~~~|  [  stroke  ]  |~~~~|==================
       kerf/2        HAZ    narrow stem    HAZ       kerf/2

  Safe stroke threshold:  min_stroke_mm >= kerf_mm + 2 * haz_mm
```

If a cursive `e` crossbar measures `1.9 mm` wide on a `600 mm` gate sign, and your 45 A setup needs `3.4 mm` to survive, the crossbar will vaporize mid-cut or curl upward and catch the torch shield on the next rapid.

RotaryCAM computes the per-side HAZ margin as `haz_mm = max(0.25 * thickness_mm, 1.00 mm)`, enforcing a `1.00 mm` per-side (`2.00 mm` bilateral) floor so thin sheet never gets an unrealistically tight bridge allowance. Here are the resulting `ThinStrokeWarning` thresholds across common steel sign thicknesses (using typical kerf widths; when no cut preset is active, `TextSignBuilder` defaults `kerf_mm` to `1.5 mm`, while built-in presets such as Hypertherm SYNC 45 A Standard on 1/8 in mild steel drop kerf to `0.91 mm`):

| Plate Thickness | Typical Plasma Setup | Example Kerf Width | Per-Side HAZ Margin (`max(0.25 * t, 1.00)`) | Minimum Safe Stroke (`kerf + 2 * HAZ`) |
|---|---|---|---|---|
| 14 ga (2.0 mm) | 30 A to 45 A FineCut | 1.1 mm | 1.00 mm | **3.1 mm** |
| 1/8 in (3.2 mm) | 45 A Standard | 1.4 mm | 1.00 mm | **3.4 mm** |
| 3/16 in (4.8 mm) | 65 A Standard | 1.7 mm | 1.20 mm | **4.1 mm** |
| 1/4 in (6.4 mm) | 85 A Standard | 2.1 mm | 1.60 mm | **5.3 mm** |

Most vector editors have no idea what amperage or kerf you are cutting. They happily export a `1.2 mm` serif tail that looks fine at 400% zoom and turns into a slag drip on the water table.

In v1.3, RotaryCAM runs an inward-normal opposing-wall ray probe across every custom-font glyph against your active `kerf_mm + 2 * haz_mm` budget, sampling points along each contour segment and casting inward rays to opposing walls whose normals face back across the stroke. If any letter drops below threshold, the preview raises a `ThinStrokeWarning` naming the character, its measured stroke width, and the recommended minimum so you can scale the sign up or switch to a bolder face before cutting.

> **Stop burning scrap plates on skinny script fonts.** RotaryCAM runs 100% offline on your shop PC, checks kerf and thin strokes before you pierce, and outputs clean single-piece G-code from your own files. [Download the Free Trial](../../download/thanks.html)

## 2. Parsing `.ttf` and `.otf` Inside a Tight WASM Budget

Custom sign design only feels fast if the preview updates as you type or drag the sign-width slider. That meant running font extraction directly inside our browser WebAssembly (WASM) engine, which lives under a strict `655 KB` gzipped ceiling with less than `50 KB` of headroom left.

Our existing pure-Rust TrueType parser handled `.ttf` `glyf` quadratic splines, compound glyphs, and kerning, but rejected OpenType CFF/CFF2 `.otf` files (`OTTO` headers) and did not read font family metadata (`name`) or cap height (`OS/2` `sCapHeight`). By adding `ttf-parser` (zero transitive dependencies, `MIT OR Apache-2.0`) for custom-font outline extraction alongside our existing built-in font path, we gained full `.ttf` and `.otf` support while staying well inside the `655 KB` gzipped budget.

Two shop-floor details mattered just as much as the parser itself:

1. **Smooth adaptive curve flattening:** Plasma controllers choke when a curved letter turns into hundreds of tiny jagged line segments. Rapid deceleration at micro-vertices spikes heat input, widens the kerf, and leaves heavy dross on the inside of script loops. Our extractor flattens quadratic (`.ttf`) and cubic (`.otf`) Bezier curves with a fixed `0.05 mm` chord tolerance and a Bezier subdivision depth cap of `8`, keeping curves clean without flooding the G-code with micro-moves.
2. **Hard safety limits and local WASM preview:** Customer fonts downloaded from free font sites can be malformed. On upload, the server enforces a `10 MiB` file size cap, verifies the 4-byte SFNT header, and validates the table directory (`head` plus `glyf`, `CFF `, or `CFF2`). During outline extraction, `ttf-parser` enforces compound-glyph nesting bounds while RotaryCAM caps flattened glyph vertices at `4,096` per glyph. Once fetched from the local shop library, the browser keeps the raw font bytes in memory and feeds them into an in-memory WASM font cache (`16 MiB` cap) for local preview generation without network round-trips on every keystroke. A 20-character, two-line custom-font sign re-renders in under `35 ms` in WASM, well inside a `120 ms` UI debounce.

## 3. Single-Piece Welding, Bridges, and Runtime IR Invariants

Extracting clean outlines is only half the job. A metal sign has to lift off the slats as one solid piece of steel, not a pile of loose letters and missing `O` centers.

Every custom-font layout passes through the same deterministic geometry pipeline we built for our built-in sign faces:

- **Automatic letter and frame welding:** Overlapping script letters, backing bars, and outer frames merge via `BooleanOp::Union` into clean, non-self-intersecting outer contours with normalized winding (CCW outer boundaries, CW inner cutouts).
- **Floating-island detection and draggable bridges:** Enclosed depth-2 counter islands (the insides of `O`, `A`, `P`, `R`, `B`, `8`) are detected automatically and tied back to the main body with stencil bridges. If an auto-placed bridge lands on a narrow curve, you can drag it onto a beefier vertical stem right in the preview.
- **Runtime IR invariants before export:** Three WASM-safe invariants run continuously in the background and feed the diagnostics badge if anything breaks:
  - `ir_stage1_text_sign_disconnected_parts` flags `outer_component_count > 1` whenever a layout violates the `solid_count == 1` single-part guarantee (unless you explicitly opt into multi-piece lettering).
  - `ir_stage1_text_sign_unbridged_floating_island` catches any depth-2 island left unbridged when auto-bridging is enabled.
  - `ir_stage1_text_sign_thin_stroke_burnthrough` surfaces thin-stroke warnings directly in the IR trace and diagnostics panel.

## 4. Local Shop Font Library, Timeline Parity, and MCP Automation

When a ranch or trailer builder orders a second sign six months later, nobody wants to hunt through old email attachments for the original `.otf` file.

Uploaded fonts stay 100% local on your shop machine. RotaryCAM writes the raw `.ttf` or `.otf` bytes to a content-addressed `<data_dir>/fonts/` folder and records the library entry (family name, subfamily, format, glyph count, SHA-256 digest) in `shop_config.db`. Unless explicit metadata fields are supplied on upload, `shop_config.db` defaults `family_name` to the filename stem, `subfamily` to `"Regular"`, and `glyph_count` to `0`, while the Rust and WASM engine parses `name`, `OS/2`, and `maxp` tables directly from the font bytes via `inspect_font_bytes` when inspecting or rendering the face. In the Sign & Monogram Builder, your saved fonts appear in a dedicated **Shop Custom Fonts** group right below the built-in faces.

Two small workflow details prevent real shop headaches later:

- **Timeline Undo/Redo and graceful fallback:** When you apply a custom font to a sign (`UpdateTextSign`), RotaryCAM records its `font_blob_sha256` inside the Parametric Timeline and caches the font bytes in the active session's in-memory checkpoint store so Undo/Redo reproduces the exact sign geometry during editing. Keep used fonts in your local shop library when reopening persisted sessions or `.rotaryjob` capsules after a restart; if a font is ever deleted from the shop library and no longer in memory, timeline replay emits a missing-blob warning and falls back to the built-in font cleanly instead of failing to load.
- **House-font defaults and MCP automation:** Click the **Default Custom Font** `⋮` menu underneath the upload button to save your go-to custom font as the shop default across sessions. For shops automating repeat sign orders or quoting pipelines, `rotarycam-mcp` exposes `list_custom_fonts`, `upload_custom_font`, and `delete_custom_font`, plus the `custom_font_id` parameter on `update_text_sign` to apply a shop font to an existing sign session.

## Test It on Your Own Shop Files

Custom font support lands in RotaryCAM v1.3 for both **Maker** and **Pro Shop** tiers. You can test the rest of our offline CAD-to-G-code workflow today: load your own STEP or DXF files, check kerf and lead-ins in the live simulator, and inspect output G-code locally with zero cloud lock-in.

[Download the Free Trial](../../download/thanks.html)
