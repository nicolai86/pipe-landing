# Blog Post Ideas: Text-to-Steel Sign Builder (`v1.2` #13)

> **Target Audiences:** Garage makers, signage/decor shops, plasma and laser job shops, and computational-geometry / WASM engineers.
> **Core Engineering Narrative:** A zero-dependency pure-Rust TrueType (`sfnt`) outline parser paired with 3 bundled SIL OFL fonts, exact 2D Boolean welding (`rotary_kerf_core::boolean_op`), and live `< 15 ms` WASM preview feeding straight into `#7` auto stencil-bridge planning and kerf-safe G-code.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Type a Ranch Name, Weld the Script, Auto-Bridge the Islands, Cut Steel in Under a Minute"

### Hook
Every sign shop knows the slow tax of custom lettering: open a vector editor, convert text to paths, hunt down overlapping script strokes, manually Boolean-weld every letter, draw little bridges inside every `O`, `A`, `B`, and `R`, export DXF, re-import into CAM, and hope your bridges survive the kerf.

### Key Points
- **Type straight in CAM with shop-ready fonts:** Pick from three built-in fonts (`Bold Sans`, `Script/Cursive` with `-4%` default overlap spacing, or `Stencil`), type 1 to 4 lines, and wrap text straight, arched, in a ring, or across a banner.
- **Automatic welding and frame attachments:** Positive welded signs fuse touching script letters onto a rounded backplate, border ring, banner bar, or bottom weld bar with optional 2-side, 4-corner, or top-center mounting holes already sized with safe edge inset (`>= max(1.5 * dia, 10 mm)`).
- **One-click negative stencil cutouts:** Flip to Negative Stencil Cutout mode and every counter (`O`, `A`, `P`, `R`, `B`, `8`, `0`) automatically gets flagged as a floating island and bridged above your kerf and thickness survival floor so nothing drops out into the water table.
- **Live feedback and shop defaults:** Save your favorite font, frame style, cutout mode, target width, margin, and auto-bridge toggle via the 3-dot `⋮` menu so repeat customer orders start ready to cut.

### Visual / Demo Assets
- Before/after GIF inside Text Sign Builder showing script text warping onto an arch, fusing into one clean contour, and generating stencil bridges live as you type.
- Cut-ready steel sign preview comparing Positive Welded Letters (on a bottom weld bar) vs. Negative Stencil Cutout (with auto-bridged `A`/`R`/`O` counters).

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "A Zero-Dependency Pure-Rust TrueType Parser and Sub-15 ms WASM Boolean Welding Pipeline"

### Hook
Adding `ttf-parser` or `fontdue` looks harmless until you have to refresh a Bazel `crate_universe` lockfile offline, handle untrusted glyph tables, and keep native Rust and `wasm32-unknown-unknown` builds bit-identical. Writing a focused `sfnt` reader directly on top of our existing `i_overlay` Boolean engine turned out smaller, faster, and fully self-contained.

### Key Points
- **Compact `sfnt` reader in ~380 lines:** `rotary-cad-vector/src/truetype/mod.rs` parses `head`, `hhea`, `maxp`, `cmap` (format 4 + 12), `loca` (short/long), `glyf` (simple + compound glyphs), `hmtx`, and `kern` (format 0) from 3 embedded SIL OFL 1.1 `.ttf` binaries, flattening quadratic Beziers adaptively to `<= 0.05 mm` chord tolerance with strict finite bounds.
- **Winding normalization and exact Boolean union/difference:** Using `signed_area_xy`, outer contours normalize CCW and counters CW before hitting `rotary_kerf_core::boolean_op(..., BooleanOp::Union)` (`FloatOverlay` + `FillRule::NonZero`). Negative stencil mode runs `BooleanOp::Difference` against the frame so every enclosed counter naturally lands at containment `depth == 2`, triggering `#7` `materialize_stencil_bridges`.
- **Zero-round-trip WASM live preview:** `wasm_preview_text_sign` in `rotary-cam-wasm/src/signage_ffi.rs` runs outline generation, containment topology, and optional bridge planning client-side in `< 15 ms` per keystroke before committing `UpdateTextSign` to the server.
- **Parametric timeline and structured diagnostics:** Reusing `ParametricService::GenerateParametric` (`mode = "text_sign"`) plus `TimelineOpPayload::UpdateTextSign` (`CoalesceByKey("text_sign")`) gives full Undo/Redo and snapshot persistence, while `DisconnectedWordWithoutFrame`, `StrokeBelowMinimumKerfWidth`, and `UnsupportedGlyphFallback` surface every hazard explicitly.

### Visual / Demo Assets
- Pipeline diagram: embedded `.ttf` -> `truetype::TtfFace` -> arch/ring warp -> `boolean_op` weld/difference -> `materialize_stencil_bridges` -> flat-sheet G-code.
- Screenshot of the WASM live SVG preview showing depth-2 floating island detection and live bridge placement timing.
