# Tier-2/3 SmartCAM Auto-Configuration: Closing the Last Eight Manual Toggles

**Status:** Implemented (v1.6 #2)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (flat plate, sheet metal, and rotary tube/profile; zero new UI panels)

## Hook / Angle

Even after a CAM system auto-binds cut charts and places retention tabs, operators still spend 10 to 15 minutes per nest flipping eight "expert" switches: common-line cutting, slug chopping, thick-plate ramp pierces, hardware `G41`/`G42` kerf, joinery clearance, part-ID scribing, bend K-factors, and rotary stick orientation. Flip the wrong switch on thin stainless or a tabbed contour and you get tip-up torch crashes, blown nozzles, or mirrored tube cuts.

RotaryCAM v1.6 closes Rules `#6` through `#13` in a pure-Rust, deterministic, WASM-safe Tier-2/3 SmartCAM policy engine (`tier2_auto_config.rs`) that derives every setting from B-Rep geometry, slat pitch, alloy metallurgy, and machine kinematics, while never silently overriding an operator lock.

## Outline

### 1. Strict 5-Tier Precedence and Zero-Panel Ergonomics
- Every Tier-2/3 rule resolves through `SmartCAMPrecedenceResolver` under a strict five-level hierarchy:
  `SafeBaselineDefault < SmartCAMPolicy < UserPreference < SessionExplicitSetting < PerFeatureUserOverride`.
- Three execution modes keep automation auditable and safe:
  - `Off`: produces byte-identical legacy output with zero Tier-2 mutations.
  - `AdvisoryOnly`: evaluates all rules and emits a read-only provenance diff without altering the toolpath.
  - `Active`: mutates only unlocked tiers below `UserPreference`.
- Zero new UI panels are added. All decisions render with plain-English provenance inside the existing **Show Smart CAM Diff** drawer with 1-click per-feature or per-session override/revert.
- Six `⋮` UserPreferences keys (`smart_cam_enable_auto_flat_common_line`, `smart_cam_enable_auto_slug_arbitration`, `smart_cam_enable_auto_pierce_lead_selection`, `smart_cam_enable_auto_kerf_arbitration`, `smart_cam_enable_auto_flat_scribe`, `smart_cam_enable_auto_stick_orientation`) persist shop defaults across sessions with full Parametric Timeline Undo/Redo and MCP parity (`update_smart_cam_settings`, `get_smart_cam_plan`).

### 2. Warp-Gated Flat Common-Line Cutting and 4-Way Slug Arbitration (`#6`, `#7`)
- **Flat 2D Common-Line Arbitration (`FlatCommonLineArbitration`):**
  - Auto-enables shared-kerf common-line cutting on straight-edged mild-steel brackets (`t > 3.0 mm`, `ProductionMigGeneral`) to eliminate duplicate pierces and reduce skeleton scrap.
  - Automatically disables common-line cutting on warp-prone thin stainless or aluminum (`<= 3.0 mm`), wear/HSLA plate (`AR400`/`Hardox`/`S700MC`), or `TightFusion`, `Cosmetic`, and `SlipFit` contours where thermal drift ruins weld fit-up.
- **Unified 4-Way Slug Management (`SlugManagement`):**
  - Classifies every internal cutout against table slat pitch and minimum-area oriented bounding box (OBB) spans into one of four deterministic strategies:
    1. `DropFree`: small slugs (`< 0.75 * slat_pitch`) that fall cleanly between slats.
    2. `Vaporize`: tiny cutouts (`max_span <= 2.5 * kerf_width`) consumed safely in place.
    3. `MicroTabRetain`: thin-sheet (`<= 3.5 mm`) slugs at risk of gas-pressure tip-up onto a slat.
    4. `DropPartitionChop`: awkward medium slugs (`>= 1200 mm^2`) straddling a slat, auto-wiring `CutoutDropPartitionMode::Auto` to slice them into drop-safe halves for both plasma and fiber laser.

### 3. Thick-Plate Ramp Piercing and `G41`/`G42` vs. Software Kerf Arbitration (`#8`, `#9`)
- **Pierce and Lead-In Geometry (`PierceAndLeadGeometry`):**
  - On thick plasma plate (`t >= 12.0 mm`), auto-enables 3D ramp/moving pierce to deflect molten blowback away from the nozzle, strictly gated on available scrap clearance meeting or exceeding `min_lead_in_length_for_ramp_mm`.
  - Automatically selects straight leads in tight internal pockets, sweeping arc leads on cosmetic or structural edges, and edge-starts wherever a contour meets the raw stock boundary.
- **Hardware (`G41`/`G42`) vs. Software Kerf (`KerfCompensationArbitration`):**
  - Enforces software kerf with plain-English provenance whenever a contour contains micro-tabs, variable-radius kerf, hairpin slivers, rotary stock, or targets a controller without native `G41`/`G42` support.
  - Preserves hardware `G41`/`G42` kerf on clean, untabbed flat contours when requested by shops that dial kerf wear directly at the CNC control.

### 4. Fabrication Intelligence: Joinery Fit-Up, Auto-Scribe, and Bend-Zone Guardrails (`#10`, `#11`, `#12`)
- **Weldment Joinery Auto-Sizing (`WeldmentJoineryAutoSizing`):** Auto-binds `TabAndSlotConfig` slot clearance and dogbone/teardrop corner relief radius from the live active cut-chart kerf, calibrated taper, and `WeldProcessIntent` (TIG `0.15 mm`, MIG `0.30 mm`, AWS D1.1) whenever not user-locked.
- **Flat Auto-Scribe (`FlatAutoScribeArbitration`):** Auto-enables part-ID labels on visually similar nested flat parts (`>= 85%` bounding-box and area congruence) and bend-line tick marks only when the machine profile declares pneumatic/coaxial scribe or fiber-laser etch capability.
- **Sheet-Metal K-Factor and Bend Relief (`SheetBendKFactorAndRelief`):** Applies material-family K-factor offsets (`Mild 0.0`, `SS +0.02`, `5052/6061 -0.02`, `HSLA/Hardox +0.03`, clamped to `[0.15, 0.50]`) and proposes relief slots when bolt holes or tab slots intrude into press-brake bend deformation corridors, preventing ovalized holes during forming.

### 5. Rotary Stick `0°`/`180°` SO(3) Auto-Flip, Overlength Splices, and IR Invariants (`#13`)
- Extracted into `tube_stick_orientation.rs`, Rule `#13` evaluates `0°` vs. `180°` end-for-end stick orientation lexicographically on:
  1. `rechuck_required == false` (primary goal: eliminate manual flip-and-rechuck),
  2. fewer chuck and tailstock keep-out feature collisions,
  3. lower dead-zone scrap length (mm),
  4. deterministic `0°` tie-break.
- Strictly preserves rigid-body `SO(3)` chirality (`det(R) = +1.0`, zero mirroring) and honors `can_flip_end_for_end_in_pack` so origami fold-notch bars and asymmetric angle iron never flip illegally.
- When `stock.length > max_x_travel_mm`, emits `OverlengthSpliceSuggestion` proposing an axial X splice plane clear of existing holes and notches.
- Five WASM-safe runtime IR invariants (`invariants_v16_tier2.rs`) and fuzz oracle `w77_tier2_auto_config.py` enforce zero silent regressions across every compiled program:
  - `S3_TIER2_PRECEDENCE_VIOLATION`
  - `S3_TIER2_G41_UNSAFE_CONTOUR`
  - `S3_TIER2_RAMP_PIERCE_UNDER_MIN_LEAD`
  - `S2_TIER2_STICK_FLIP_CHIRALITY_VIOLATION`
  - `S3_TIER2_AUTO_SCRIBE_WITHOUT_HEAD`

## Key Shop-Floor Takeaways
- Run SmartCAM in `Active` mode on mixed mild-steel and thin-stainless nests: it enables common-line cutting and 3D ramp pierces where physics supports them and automatically blocks them where heat warp or short lead-ins would scrap parts.
- Inspect **Show Smart CAM Diff** before posting unfamiliar jobs; use 1-click override or revert on any individual feature without turning off the rest of Tier-2 automation.
- Keep table slat pitch, chuck keep-out depth, axial X travel limit, and scribe head capability accurate in Machine Settings, because Rules `#7`, `#11`, and `#13` compute their decisions directly from those physical dimensions.
- Use the `⋮` menu on the six Tier-2 preference toggles (or `update_smart_cam_settings` via MCP) to standardize shop-wide defaults with full Parametric Timeline Undo/Redo.
