# Decoupling Plasma and Laser Physics in a Shared CAM Engine Without Breaking a Single Plasma Cut

**Status:** Implemented (v1.1 #10)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma, Fiber Laser (1064 nm), and CO2 Laser (10600 nm)

## Hook / Angle

Most CNC CAM engines start life hardcoded for one cutting process. When a shop adds a fiber laser next to its plasma table, the CAM vendor bolts laser support on with scattered `if (isLaser)` branches across lead-ins, kerf offsets, height-control locks, and collision checks. Every new branch risks silently shifting plasma toolpaths, breaking golden G-code regressions, or carrying plasma assumptions (like swirl chirality and arc-transfer grounding) into laser nests.

RotaryCAM v1.1 #10 solves this at the architectural root before a single laser dialect ships. It introduces a zero-dependency, statically dispatched `ThermalProcessPhysics` trait, a unified 3-station `CuttingHeadEnvelope`, and an additive IR schema that keeps all 19 existing plasma dialects 100% bit-for-bit identical while letting v1.2 laser planners and v1.3 fiber laser dialects plug straight in.

## Outline

### 1. Static Enum Dispatch (`ThermalProcessPhysics`) for Zero-Bloat WASM and Exact `1e-12` Parity
- Define `CuttingProcessKind` (`Plasma`, `FiberLaser`, `Co2Laser`) and `LaserSourceKind` (`Fiber1064nm`, `Co2_10600nm`) in `rotary-geom-core` with zero required dependencies (`libm` only; optional `serde` feature enabled solely by `rotary-ir`).
- Dispatch `PlasmaPhysicsProfile` and `LaserPhysicsProfile` through a static `ProcessPhysics` enum rather than `&'static dyn ThermalProcessPhysics`:
  - Eliminates vtable overhead in hot geometry loops.
  - Enables full LTO dead-code elimination inside the browser WASM bundle, keeping `rotary-cam-wasm` at `414,939 B` gzipped (well under the `460,800 B` budget).
- Enforce exact `1e-12` numerical parity between `PlasmaPhysicsProfile` and every legacy helper in `plasma_physics.rs` so existing plasma lead-ins, bridges, tabs, and void locks cannot drift by even a rounding error.
- Guard every floating-point entry point with `sanitize_range` and `sanitize_floor` so `NaN`, `+Inf`, or `-Inf` inputs from malformed JSON or presets never leak through `f64::max`.

### 2. Plasma vs. Laser Physics Regimes: What Actually Changes Under the Hood
- **Process capabilities:** Plasma requires swirl chirality (`has_swirl_chirality`), electrical grounding (`requires_electrical_grounding`), and arc-velocity THC locks (`requires_arc_velocity_lock`). Lasers drop all three while unlocking fly cutting (`supports_fly_cutting`) and same-head marking (`supports_same_head_marking`).
- **Kerf, pierce, and ligament formulas:**
  - Minimum kerf drops from `0.5 mm` (plasma) to `0.05 mm` (fiber) and `0.08 mm` (CO2).
  - Minimum pierce clearance (`d_pierce_min_mm`) scales to `max(0.5, 0.35*t, 2.0*k)` for fiber and `max(0.8, 0.45*t, 2.0*k)` for CO2.
  - Snap-out micro-joint tab widths stay strictly positive (`k + max(0.15*t, 0.25)` for fiber; `k + max(0.20*t, 0.35)` for CO2), and scrap kerf clearance drops to `max(2.0*k, 0.5 mm)` without electrical arc-transfer loss.
- **Hole ratios and thermal load:** Minimum hole diameter-to-thickness ratio (`min_hole_d_over_t`) tightens from `1.5` (plasma) to `0.35` (fiber) and `0.50` (CO2), and zero-DOF slat hole ratio tightens from `2.5` to `1.0`. Intrinsic edge taper drops from `2.5 deg` (good side) / `4.0 deg` (scrap side) to `0.2 deg`; plate thermal absorption `eta` falls from `0.22` to `0.08` (fiber) / `0.12` (CO2); IHS/sense cycle time drops from `1.5 s` to `0.25 s`.
- **Failure mode prevented (`corner_alpha_min`):** Plasma thin-gauge corner slowdown floors at `>= 0.35`, whereas lasers can decelerate much further. Clamping laser `corner_alpha_min` to strictly `0.05` (`> 0.0`) prevents zero-velocity singularities that would trip `PlannedPath::validate_finite`.
- **Early shutoff:** Plasma shuts off early by `[0.6, min(3.2, 0.35*t + 1.0)] mm` (`<= 2.5 mm` above `10 mm` plate) to suppress tail-out divots; lasers disable early shutoff (`0.0 mm`) for `t <= 2.0 mm` and cap it at `0.3 mm` on thicker plate.

### 3. The Capacitive Sensor Halo Trap (Why `2 * kerf` Crashes Fiber Laser Heads)
- On a plasma torch, void-avoidance halos scale from kerf width: `(kerf + 0.5).clamp(1.0, 3.0) mm`.
- Naively scaling a `0.15 mm` fiber laser kerf by `2x` yields `0.3 mm`, which is physically catastrophic. A capacitive height-control ring senses capacitance over a `4.5 mm` radius around the nozzle tip; crossing a `0.3 mm` offset next to a cut void or plate edge causes the sensor to read open air and dive the nozzle straight into the steel.
- Fix: `LaserPhysicsProfile` enforces `sensor_halo_radius_mm` (default `4.5 mm`, clamped to `[1.5, 15.0] mm`) as a hard floor on `void_lateral_halo_mm`, `edge_start_sense_inset_mm`, and `height_control_exit_lock_mm`, while keeping plasma's sensor halo at `0.0 mm`.

### 4. Unified 3-Station `CuttingHeadEnvelope` for Spatial Collision Safety
- Represent both plasma torches and laser heads with a single 3-station axisymmetric frustum model (`HeadEnvelopeStation`: `z_bottom_mm`, `z_top_mm`, `r_bottom_mm`, `r_top_mm`) maintaining 1:1 parity with `TorchEnvelope` in the continuous spatial safety prover:
  - **Plasma default (`28 mm` shield, `18 mm` cone, `2 mm` margin):** Station 0 shield frustum `[0, 18 mm]` (`r: 1.5 -> 16 mm`), Station 1 barrel `[18, 70 mm]` (`r: 20 mm`), Station 2 breakaway collar `[70, 100 mm]` (`r: 27 mm`), `1.5 mm` nominal standoff, `120 mm` thermal plume reach.
  - **Fiber laser default:** Station 0 slender conical nozzle `[0, 18 mm]` (`r: 1.5 -> 14 mm`), Station 1 ceramic/sensor collar `[18, 45 mm]` (`r: 16 mm`), Station 2 water-cooled body `[45, 100 mm]` (`r: 22 mm`), `0.7 mm` nominal standoff, `1.5 mm` margin, no thermal plume (`None`), `4.5 mm` capacitive sensor halo.
- Result: the same continuous collision detector verifies tight I-beam flanges, clamps, and rotary pipe clearances for both plasma and laser heads without duplicating geometry code.

### 5. Zero-Drift Additive IR Schema Across Rust, Go, and SQLite
- Extend `GCodeSettings`, `CutPreset`, and `GCodeSettingsSummary` with additive fields (`process_kind`, `laser_config`, `laser_params`, plus `LaserAssistGas`, `LaserNozzleType`, `LaserPierceStage`, and `ProcessCapabilities`), with every `f64` checked by `validate_finite`.
- Apply `skip_serializing_if` on plasma defaults (`CuttingProcessKind::is_plasma`, `Option::is_none`) in both derived and manual `CutPreset` codecs, paired with `omitempty` Go structs in `pipe-web/internal/pipeapi/process_types.go`.
- **Avoiding hidden snapshot drift:** Deliberately leave `machine_snapshot_to_json` untouched in Phase 0 (because `compute_timeline_state_hash` hashes `session.machine_config` verbatim) and defer `ScribeMode::LaserEtch` / `TouchOffStrategy::CapacitiveSense` enum variants to v1.2 so no dead match arms pollute near-ceiling files.
- SQLite `cut_presets.payload_json` round-trips laser presets cleanly with zero DDL migrations.

### 6. Automated Regression Gates That Prove Zero Plasma Drift
- **Key-for-key contract test:** `test_gcode_settings_all_329_coding_keys_exact_match` stays unchanged and green because plasma defaults emit zero extra JSON keys.
- **Timeline and snapshot parity:** `compute_timeline_state_hash` and `SessionSnapshotV1` produce identical digests before and after the refactor, verified alongside all 19 plasma dialects in the fuzz audit.
- **Settings wiring hygiene:** `audit_settings_wiring.py --fail-on-dropped` stays at `unused: 0` by routing `settings.process_kind` and `settings.laser_config` through `detail_dto_process.rs` (`resolve_process_capabilities`).

## Key Shop-Floor Takeaways
- Existing plasma shops get guaranteed zero-drift upgrades: every saved session, cut preset, timeline hash, and 19-dialect G-code output stays byte-for-byte identical when running plasma.
- Shops running both plasma and fiber laser tables can share one unified part library, nesting engine, and spatial crash prover without cross-contaminating kerf, hole-ratio, or height-control rules.
- Laser operators avoid nozzle crashes over cut voids and plate edges because capacitive sensor halo geometry (`4.5 mm` default radius) is modeled as a first-class physical constraint rather than guessed from kerf width.
- Cut presets carry optional multi-stage laser pierce and assist-gas parameters (`Nitrogen`, `Oxygen`, `Air`, `Argon`) cleanly through SQLite and JSON without breaking legacy plasma preset libraries.
