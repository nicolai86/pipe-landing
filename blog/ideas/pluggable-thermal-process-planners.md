# Blog Post Ideas: Pluggable Thermal Process Planners and Auto Cutout Drop-Partitioning (`v1.2` #10)

> **Target Audiences:** Plasma and fiber laser shop owners, CNC programmers, quoting estimators, and CAM systems engineers.
> **Core Engineering Narrative:** Threading a single `ThermalProcessPhysics` trait (with static `libm`-only `ProcessPhysics` dispatch) through nesting, CAM planning, cut charts, and quoting removes hardcoded plasma assumptions with zero plasma regression, while Auto Cutout Drop-Partitioning slices tip-up-prone interior slugs before the parent cutout breaks free.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Stop Shattering Nozzles on Tipped-Up Slugs (and Quote Fiber Laser Jobs With Real Gas Math)"

### Hook
Nothing ruins a morning faster than a heavy cutout slug balancing on a slat, tipping straight up after the last millimeter severs, and cracking a ceramic ring at `0.5` to `1.5 mm` standoff. On the office side, quoting a fiber laser job with flat plasma arc-hour math is just as painful when high-pressure `N2` assist gas dominates your real cost per part.

### Key Points
- **Drop-partitioning chops slugs before they can rock:** Toggle Auto Cutout Drop-Partitioning and RotaryCAM draws interior chop lines strictly *before* the parent cutout contour, turning oversized slugs into sub-slat drop-through pieces that fall straight into the pan instead of kicking up into the shield or nozzle.
- **No babysitting tabs on scrap slugs:** Instead of grinding off operator tabs on waste steel inside windows and gussets, the head drops the scrap cleanly in both Single-Part and Pack Mode.
- **Fiber laser rules that actually fit fiber lasers:** A 3 kW fiber profile plans `0.10` to `0.20 mm` kerfs, `0.30` to `0.60 mm` snap-out micro-joints, `0.35t` small holes, bidirectional serpentine grids without swirl-bevel warnings, and zero-HAZ press-brake bend lines out of the box.
- **Quotes and travelers speak the machine's language:** Starter laser cut charts (`1.5 kW` to `12 kW` Fiber, `150 W` to `4 kW` CO2) work alongside air-plasma fallbacks (`240 * I / t^1.15`), while `ShopRateCard` prices choked-flow `N2`/`O2`/`Air` assist gas, kWh draw, and optics wear on polymorphic `PROCESS & CONSUMABLES SETUP` Traveler PDFs.

### Visual / Demo Assets
- Side-by-side 2D nest preview showing a large tip-up cutout slug before and after Auto Cutout Drop-Partitioning (chop lines sequenced ahead of the outer cutout).
- Shop Traveler PDF comparison: air-plasma consumables table vs. fiber laser nozzle, gas, pressure, and optics setup block.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Decoupling a Production Plasma CAM Kernel Into a Pluggable Multi-Process Planner Without Changing One Bit of Output"

### Hook
Every mature plasma CAM engine eventually hardcodes `1.5 mm` kerf floors, `3.0 deg` bevel taper, `125 V` arc power, and `2.5 * t` IHS clearances deep inside nesting and skeleton-chop heuristics. Ripping those out with scattered `if is_laser` checks turns planning code into a maintenance trap and risks drifting golden plasma outputs.

### Key Points
- **Static `libm`-only dispatch through `&dyn ThermalProcessPhysics`:** Extending `ThermalProcessPhysics` in `rotary-geom-core` with `max_pierce_thickness_mm`, `nominal_source_power_watts`, `has_thermal_haz_bend_risk`, and `is_reflective_alloy_risk` keeps WASM and native hot paths dependency-free while preserving bit-identical `timeline_state_hash`, `compute_flat_nest_input_fingerprint`, and 19-dialect fuzz audit parity for plasma defaults.
- **Alloy-aware pierce physics with `crate::math::pow`:** A canonical alloy classifier (`mild_steel`, `stainless_steel`, `aluminum`, `copper`, `brass`, `galvanized`) handles Fiber 1064 nm back-reflection flags and CO2 10600 nm copper/brass rejection without breaking serialized `PlasmaMaterialFamily` IR enums.
- **Resolving process-kind mismatches safely:** Constructing `ProcessPhysics::from_gcode_settings` fixes the latent bug where `LaserPhysicsProfile::process_kind()` derived solely from `source_kind`, ensuring `Co2Laser` profiles never silently fall back to Fiber 1064 nm laws.
- **Targeted pre-flight splits for maintainability:** Extracting `scrap_pocket_metrics.rs`, `skeleton_chop_grounding.rs`, `slot_relief_physics.rs`, `cut_presets_fallback.rs`, and `cut_presets_process.go` keeps every module under the 2,000-line ceiling before threading process physics through `rotary-nester-core`, `rotary-cam-planner`, and `rotary-cam-engine`.

### Visual / Demo Assets
- Architecture diagram showing `ThermalProcessPhysics` / `ProcessPhysics` feeding `slat_shift.rs`, `grid_serpentine.rs`, `skeleton_chop_grounding.rs`, `scribes.rs`, and `cut_presets_fallback.rs`.
- Parity check summary proving zero hash drift on plasma defaults alongside fiber laser fallback cut-chart curves (`1.5 kW` to `12 kW`).
