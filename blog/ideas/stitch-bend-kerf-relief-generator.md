# Blog Post Ideas: Stitch-Bend / Kerf-Relief Generator (`v1.2` #15)

> **Target Audiences:** Garage builders, prototype and small-run fabricators without a press brake, CAD/DXF users, and sheet-metal CAM engineers.
> **Core Engineering Narrative:** Per-bend `SheetBendExecutionMode::StitchBend` synthesis (`rotary-topology-core/src/sheet_metal/stitch_bend.rs`) clips symmetric `OpenPathKerfSide::OnLine` dash slits inside outer/inner loops, enforces net surviving bridge physics (`B - k`), and Boolean-splices corner tear-reliefs right into the outer perimeter for clean bench-vise folding.

---

## Post 1 (Fabricator & Shop-Floor Focus): "No Press Brake? Turn Any Bend Line Into a Clean Hand-Fold Stitch Bend"

### Hook
If you have a CNC plasma table and a bench vise instead of a 60-ton press brake, bending 14ga through 3/16" (`1.9` to `4.8 mm`) brackets normally means guesswork with a cutoff wheel and a hammer. Cut the slots too wide or leave tabs too skinny and the part tears or warps; stop short of the edge and the corners bulge out.

### Key Points
- **One toggle from scribe to hand-fold:** On any detected 2D DXF bend line or 3D unfolded STEP bend, flip the inline Mode pill from `Scribe` to `Stitch Bend` and dial in `Slot Length`, `Bridge Tab`, and `Corner Relief` with a live badge showing exact slot count and surviving steel width (`N slots`, `B_net mm steel tabs`).
- **Balanced tabs that fold straight:** Slots lay out symmetrically along the bend centerline with equal end tabs so a long bracket folds straight in a vise instead of twisting off one end.
- **No blown-out bolt holes or ripped corners:** Stitch slots automatically stop short of nearby holes and cutouts, while circular corner tear-reliefs merge smoothly into the outside perimeter so the corner folds flat without tearing.
- **Automatic updates when you swap consumables:** Change nozzle amperage or kerf width and every stitch tab re-checks survival width automatically; press-brake checks switch the bend to `Hand-Fold (Stitch Bend)` so V-die minimum-flange errors do not block your job.

### Visual / Demo Assets
- Inline bend table screenshot showing `Scribe | Stitch Bend` pill, `Slot Length`, `Bridge Tab`, `Corner Relief` inputs (with 3-dot `⋮` defaults), and cyan dash-slot preview vs. yellow witness scribe.
- Close-up of a folded 1/8" steel L-bracket comparing corner tear-relief splice vs. unrelieved corner bulge.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Synthesizing Kerf-Safe Single-Pass Stitch Slots and Boolean-Spliced Corner Reliefs"

### Hook
Naive dashed-line offsets along a bend centerline break down quickly on real shop blanks: double-pass closed slots burn out surviving steel ligaments, asymmetric remainders twist during bending, and piercing right at a blank edge creates blowback craters.

### Key Points
- **Exact span clipping with hole-guard padding:** `stitch_bend.rs` reuses `scribes.rs`'s polygon clipper against `outer_loop`, subtracting all `inner_loops` padded outward by `max(bridge_tab_mm, 1.5 * kerf_mm)` so stitch slits never breach adjacent bolt holes or extend outside the blank.
- **Single-kerf `OnLine` slits with survival-floor physics:** Each slot emits as an open path with `OpenPathKerfSide::OnLine` (zero double-pass burnout), symmetric count `N = max(1, floor((L - B_end) / (S + B)))`, and net surviving steel guard `B_net = B - k >= max(1.5 mm, 0.6 * t)` cross-checked against `minimum_physical_bridge_width_mm`. Slots shorter than `d_pierce_min` merge or warn instead of creating pierce craters.
- **Boolean-spliced outer-loop corner reliefs:** Where a bend centerline meets `outer_loop` within `<= 2.0 mm`, optional corner reliefs splice smoothly into `outer_loop` via `boolean_op(..., BooleanOp::Difference)`, eliminating both stress risers and double-piercing at the perimeter.
- **Unified IR, timeline, and runtime invariant parity:** Reusing `TimelineOpPayload::UpdateSheetBendOverrides` covers both 2D DXF and 3D STEP unfolded parts with full Undo/Redo, kerf-change auto-refresh (`refresh_unfolded_scribes_for_kerf`), and dross-flip propagation (`project_2d_bends_for_dross_flip`), guarded by WASM-safe IR invariants in `invariants_geometry.rs`.

### Visual / Demo Assets
- Geometry diagram annotating span length `L`, slot length `S`, nominal bridge `B`, surviving steel `B_net = B - k`, `hole_guard_mm`, and Boolean-spliced corner relief notch.
- Timeline/G-code parity check showing `UpdateSheetBendOverrides` Undo/Redo reverting stitch slots (`M3`/`M5`) back to witness scribe (`M8`/`M9`).
