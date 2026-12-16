# Blog Post Ideas: 2D Flat-Pattern DXF Bend Intelligence (`v1.1` #7)

Engineering & shop-floor story angles for CAM engineers, sheet-metal estimators, and press-brake operators.

---

## 1. Why "Just Read the BEND Layer" Breaks on Real Customer DXFs
- **Hook:** Every CAD system exports 2D flat-pattern DXFs differently: SolidWorks uses `BEND` + `BEND_EXTENT`, Inventor uses `IV_BEND` / `IV_BEND_DOWN` / `IV_BEND_EXTENT`, Solid Edge uses `BEND_CENTERLINES`, Creo uses `SMT_BEND_LINE`, and Trumpf exports `BIEGELINIE` with signed `-90°` angles. Worse, a naive parser that treats `BEND_EXTENT` lines as bend lines silently triples your bend count and ruins your press-brake quote.
- **Technical meat:**
  - The 3-tier detection cascade: Tier 1 explicit CAD layers (with `BEND_EXTENT`/`IV_BEND_EXTENT` paired as tangent envelopes, never standalone bends), Tier 2 linetype (`6`) & ACI color (`62`) with `BYBLOCK`/`BYLAYER` inheritance across nested `INSERT` blocks, strictly gated on both a directional token AND an angle token so decorative dashed lines never promote.
  - Why `MTEXT` group `3`+`1` chunking, `\U+00B0` Unicode decoding, `%%d`, and `LEADER`/`MULTILEADER` arrowhead-to-bend anchoring matter when SolidWorks pushes bend notes 40 mm off narrow Z-flanges.
  - Deferred Hershey stroke rasterization: parse bend callouts first, mark consumed notes, and only rasterize remaining text so the plasma torch never scribes `"UP 90° R3.0"` on top of the bend line.

## 2. Recovering 3D Press-Brake Flange Topology From Flat 2D Lines (PSLG Partitioning)
- **Hook:** You can't run U-channel collision checks, Z-offset die interference, or hole-pull distortion checks without knowing which flange is on which side of every bend. In a 3D STEP unfold, B-Rep adjacency gives you `parent_flange_face_id` and `child_flange_face_id` for free. In a 2D DXF, bend lines stop short at relief notches, tear-stop holes, and box-pan corners.
- **Technical meat:**
  - Relief endpoint bridging (`d_snap = max(2.0 mm, 1.5 * t)`) with ray casting, box-pan corner intersection rules, and no-cross guards against non-incident bends.
  - Exact 2D planarization (`orient2d_exact`) + half-edge DCEL minimal CCW cycle extraction to separate material flanges from relief cavities and internal lance-and-form tabs.
  - Strict collinear merging: why you merge bend segments interrupted by a weight-reduction slot, but NEVER merge two collinear chassis mounting tabs where one bends `UP 90°` and the next bends `DOWN 90°`.

## 3. Lossless Involutive Dross Flip & Why `45°` vs. `135°` Scraps Blanks
- **Hook:** Plasma cuts have a cleaner top face and a dross-bearing bottom face, so fabricators routinely mirror a flat pattern ("Flip Dross Side") to keep the cosmetic face on the outside of a bent enclosure. Do that naively and your `UP`/`DOWN` bend overrides scramble every time you toggle flip, remap a layer, or hit Undo.
- **Technical meat:**
  - Storing `(raw_2d_bends, bend_overrides_unmirrored, dross_flipped)` orthogonally and applying a pure involutive reflection operator `P(true) ∘ P(true) == Id` that reverses segment orientation `(p0, p1) -> (M(p1), M(p0))` so the bend normal stays aligned with `(parent_flange, child_flange)` under `det = -1`.
  - Canonical un-mirrored `bend_uid` (`b2d:<fnv1a_64>`) + `(2 mm, 2°)` spatial fallback so manual angle/radius overrides survive live DXF layer remaps without re-uploading.
  - Shop-floor ergonomics: the 1-click `45° <-> 135°` complement toggle for ambiguous DXF bend-vs-included-die callouts, plus the `StaticFlatPatternCompensationWarning` reminding operators that changing V-die width on a 2D DXF cannot stretch a baked-in flat pattern.

## 4. Metallurgy on the Plasma Table: Why You Never Plasma-Mark the Tensile Crest of 6061-T6 or AR400
- **Hook:** Scribing a bend centerline with a plasma torch looks clean on mild steel, until an operator bends a 6061-T6 aluminum or AR400 wear-plate part `DOWN` and watches the flange snap right along the plasma mark.
- **Technical meat:**
  - A plasma mark leaves a tiny heat-affected zone (HAZ) and micro-notch. On a `DOWN` bend, the top cut face becomes the outer **tensile crest** under air bending; on low-ductility `6061-T6` and `AR400`, that micro-notch acts as a crack initiator even when `R/t` looks generous.
  - Unconditional tensile-crest downgrade to edge-only witness ticks for `6061-T6` and `AR400` across both 3D STEP unfolds and 2D DXF flat patterns.
