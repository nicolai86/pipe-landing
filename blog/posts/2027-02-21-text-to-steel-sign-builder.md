---
title: "Type Text, Weld Script, Auto-Bridge Islands, Cut Steel in Under a Minute"
date: 2027-02-21
slug: text-to-steel-sign-builder
description: "Inside RotaryCAM v1.2's Text-to-Steel Sign Builder: procedural CNC fonts, pure-Rust custom .ttf/.otf parsing, exact 2D Boolean welding, and sub-15 ms WASM preview."
tags: [v1.2, signage, plasma-physics, wasm, geometry]
author: "Raphael Randschau"
cta_kicker: "COMING IN V1.2"
cta_title: "Cut Custom Steel Signs Without Touching a Vector Editor"
cta_text: "Download RotaryCAM offline to test flat-sheet nesting, kerf-safe stencil bridges, and clean plasma G-code on your own parts."
image: /blog/assets/text-to-steel-sign-builder-og.png
---

*This post is part of our **Road to v1.2** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.2.*

Custom lettering is supposed to be easy margin for a plasma or fiber-laser shop. A customer asks for a 24-inch ranch gate sign out of 11ga (3.175 mm) mild steel, or a shop plaque out of 14ga (2 mm) sheet: *"BARN 08"* arched over a backplate, or a family name in script welded to a bottom bar.

In practice, it turns into a 20-minute round-trip tax before the torch ever fires. You open Inkscape, Illustrator, or CorelDraw, type the text, convert strokes to paths, manually union overlapping cursive letters so the plasma arc does not double-cut across the joints, draw little bridge rectangles inside every `O`, `A`, `B`, `R`, `8`, and `0`, export a DXF, import it into CAM, and discover that two bridges are narrower than your 1.5 mm plasma kerf. Then the customer calls back and asks to fix a typo or make the arch tighter. Back to the vector editor you go.

And if you miss a single counter on a negative-cut sign, you only find out when the center of the `B` or `0` drops straight through the slats into the water table.

For RotaryCAM v1.2, we built the **Text-to-Steel Sign Builder** directly into the CAM workspace. You type up to four lines of text, pick a shop-ready font and frame, watch the welded contours and stencil bridges update live in the browser as you type, and go straight to kerf-compensated flat-sheet G-code.

![Three-panel technical overview of Type Text, Weld Script, Auto-Bridge Islands, Cut Steel in Under a Minute](../assets/text-to-steel-sign-builder-overview.png "Type Text, Weld Script, Auto-Bridge Islands, Cut Steel in Under a Minute (click to zoom)")

## The Shop-Floor Workflow: One Screen, Zero DXF Round-Trips

The builder is designed around the two ways fabricators actually cut steel signage:

1. **Positive Welded Letters:** Solid steel letters fused together (and optionally onto a bottom weld bar, banner bar, border ring, or rounded backplate). Cursive scripts default to `-4%` letter spacing so adjacent strokes reliably overlap and weld into a single watertight contour.
2. **Negative Stencil Cutouts:** Letters cut out of a solid plate, ring, or banner. Every enclosed counter (`O`, `A`, `P`, `R`, `B`, `8`, `0`) becomes a floating island that must stay bridged to the surrounding sheet.

| Setting | Built-In Options | Shop-Floor Detail |
| :--- | :--- | :--- |
| **Fonts** | `BoldSans`, `ScriptWeld`, `StencilCut`, plus `Upload .TTF / .OTF` | Three built-in procedural CNC fonts (`ScriptWeld` defaults to `-4%` spacing for overlap, `StencilCut` to `+2.0%`), plus custom `.ttf`/`.otf` uploads |
| **Layout Modes** | `Straight`, `ArchTop`, `Ring`, `Banner` | `ArchTop` and `Ring` apply continuous per-vertex polar arc warping; `Straight` and `Banner` remain linear |
| **Frames** | `None`, `BackplateRoundedRect`, `BorderRing`, `BannerBar`, `BottomWeldBar`, `SplitMonogram` | Configurable modal margin (`4-100 mm`) and API/config border width (`4-50 mm`); in negative stencil mode, `None`, `BannerBar`, and `BottomWeldBar` all generate a solid rounded backplate |
| **Mounting Holes** | `None`, `TwoSide`, `FourCorner`, `TopCenter` | Wall-centered insets with automatic diameter clamping (down to `2.0 mm` on narrow walls or weld bars); hole diameter is configurable via API/config |
| **Cutout Mode** | `PositiveWeldedLetters`, `NegativeStencilCutout` | Direct handoff to automatic stencil bridging and kerf checks |

Core shop defaults (font, default custom font, frame style, cutout mode, target width, frame margin, and auto-bridge toggle) carry the right-hand `⋮` (3-dot) preferences menu. If your shop runs 90% of its custom signs at 350 mm wide on a rounded backplate with auto-bridging enabled, you save those defaults once and every future job opens ready to cut.

## Procedural Built-In Fonts Plus Custom .TTF / .OTF Uploads

RotaryCAM compiles the same geometry core for native desktop/server builds and `wasm32-unknown-unknown` in the browser, with strict offline reproducibility. To handle both instant shop-floor lettering and customer-supplied brand fonts without native OS font dependencies, `rotary-cad-vector` uses a two-path pure-Rust font pipeline:

1. **Procedural built-in CNC fonts:** `BoldSans`, `ScriptWeld`, and `StencilCut` require zero embedded `.ttf` binaries. Each glyph is synthesized directly in Rust from hardcoded uppercase, digit, and punctuation centerline skeletons (folding lowercase characters to uppercase), inflated into solid strokes with `rotary_kerf_core::stroke_open_path(..., KerfJoin::Round)`, and merged via `boolean_op`. That gives predictable, uniform stroke geometry out of the box with no font-table quirks.
2. **Custom `.ttf` and `.otf` uploads:** When a customer sends a specific TrueType or OpenType font, you can load it directly via `Upload .TTF / .OTF`. `rotary-cad-vector` parses custom font binaries with pure-Rust `ttf-parser` (`ttf_parser::Face`), flattening Bezier curves to a `0.05 mm` chord tolerance (`CUSTOM_FONT_CHORD_TOL_MM = 0.05`), normalizing contour winding via `normalize_contour_winding`, and enforcing finite-coordinate bounds before passing the polygons into the Boolean kernel.

> **Turn a 20-minute vector cleanup job into a 45-second cut.**
> Every minute spent manually welding cursive letters and drawing stencil tabs in a separate design program is time your table sits idle. RotaryCAM v1.2 brings text layout, Boolean welding, and kerf-safe bridging into one offline CAM workspace. [Download the Free Trial](../../download/thanks.html)

## Exact 2D Boolean Welding and Containment-Depth Stencil Bridging

Flattened glyph polygons are only half the problem. Raw font outlines frequently have overlapping strokes in script fonts, self-touching corners when warped around tight arches, and inconsistent winding orders across glyph tables.

Here is the exact geometry pipeline from keystroke to cut-ready contours:

```text
Built-in fonts (BoldSans / ScriptWeld / StencilCut centerline skeletons -> stroke_open_path + boolean_op)
  OR uploaded custom .ttf / .otf (ttf_parser::Face, <= 0.05 mm chord flattening)
  |
  v
Signed-area winding normalization (outer loops CCW, inner counters CW)
  |
  v
ArchTop / Ring polar warp: theta = x / R, r = max(R + y, 1.0), (x', y') = (r * sin(theta), r * cos(theta) - R)
  |
  v
Exact 2D Boolean engine (FloatOverlay + FillRule::NonZero)
  |-- Positive mode: Union(glyphs) -> Union(frame) -> Difference(mounting holes)
  |-- Negative mode: Difference(frame, Union(glyphs)) -> Difference(mounting holes)
  |
  v
Containment tree + Auto Stencil Bridges (depth >= 2, depth % 2 == 0)
  |
  v
Kerf-compensated flat-sheet plasma / fiber-laser G-code
```

Two geometric details make this pipeline rock-solid on real steel:

1. **Winding normalization before Booleans:** Every closed ring is checked with exact signed area before entering our `i_overlay` (`FloatOverlay` + `FillRule::NonZero`) Boolean kernel. Outer glyph boundaries normalize counter-clockwise (CCW) and interior counters clockwise (CW). In Positive mode, overlapping script strokes fuse cleanly into one watertight contour with zero double-cuts at letter junctions.
2. **Automatic depth-2 floating island detection:** In Negative Stencil mode, subtracting the welded glyphs from a backplate or ring pushes every interior counter (`O`, `A`, `P`, `R`, `B`, `8`, `0`) to containment `depth == 2`. Those raw polylines flow straight into our v1.2 stencil-bridge planner, which automatically detects every even-depth island (`depth >= 2 && depth % 2 == 0`) and inserts bridges sized strictly above the physical kerf and plate-thickness survival floor.

Consider a concrete shop-floor check: on 3.175 mm (1/8") mild steel cut at 45 A with a 1.5 mm plasma kerf, a decorative 1.8 mm tab looks fine on a monitor, but two kerf halves plus heat-affected melt-back will sever it completely. The bridge planner enforces the physical minimum bridge width for your active process and thickness, while four structured diagnostics flag hazards explicitly: `DisconnectedWordWithoutFrame` when you omit a weld bar on separate words, `StrokeBelowMinimumKerfWidth` when a built-in font's nominal stroke width drops below `1.6x` your effective kerf, `ThinStrokeWarning` when a custom `.ttf`/`.otf` font's measured geometric stem width falls below plasma kerf plus bilateral HAZ (`kerf + 2 * max(0.25 * thickness, 1.0 mm)`), and `UnsupportedGlyphFallback` when a character is outside the font's supported glyph set.

We also back this with automatic runtime IR invariants in `rotary-ir`: the engine verifies unbridged text-sign floating islands (in Stage 1 and as a Stage 3 export-safety warning), disconnected parts, and thin-stroke burnthrough before G-code leaves the pipeline.

## Sub-15 ms WASM Preview and Parametric Timeline Undo

Nobody wants to click "Rebuild" and wait on a round-trip every time they nudge an arch radius or test a different word break. Because the procedural font synthesizer, `ttf-parser` outline reader, Boolean welder, and stencil-bridge planner are 100% pure Rust with no C++ or OS dependencies, we expose `wasm_preview_text_sign` directly in `rotary-cam-wasm`.

Typing characters, switching from `Bold Sans` to `Script`, or dragging the arch radius runs the exact same outline, Boolean, and island-detection math client-side in under 15 ms per keystroke. You see the real welded contours and real floating-island bridges live in SVG before anything is committed to the server.

Once you commit or edit a sign, the engine records a coalesced `UpdateTextSign` operation on the Parametric Timeline. Switch from a straight `Bold Sans` sign to an arched `Script` layout, compile G-code, decide you preferred the first version, and hit Undo: the session state, contours, and compiled G-code revert deterministically, and the full sign configuration persists cleanly across reloads.

## Try RotaryCAM Offline on Your Own Cut Files

The Text-to-Steel Sign Builder is landing in RotaryCAM v1.2 alongside bitmap tracing, automatic stencil bridges, and multi-plate nesting. If you want to see how RotaryCAM handles your flat-sheet DXFs, STEP weldments, kerf compensation, and plasma or fiber-laser G-code today, grab the offline build and run it on real parts from your own shop.

[Download the Free Trial](../../download/thanks.html)
