# Thick-Plate Fiber Laser ARM Ring-Mode and Optical Wobble (12-30 kW)

**Status:** Implemented (v1.6 #5)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Fiber Laser (`12-30 kW` thick-plate cutting; 100% invariant on Plasma, CO2 Laser, and `<= 12 kW` laser setups)

## Hook / Angle

Pushing a 15-30 kW fiber laser through 20 mm mild steel or 16 mm aluminum with a tight single-mode Gaussian spot is a recipe for violent pierce blowouts, heavy bottom dross, back-reflection trips, and narrow kerfs that weld scrap back to the part. Shops that try to fake beam oscillation with G01 XY micro-chords choke the CNC look-ahead buffer and rattle the gantry. RotaryCAM v1.6 #5 models Adjustable Ring Mode (ARM) core-to-ring power shaping and native optical head wobble directly in the IR, kerf planner, and four industrial laser dialects.

## Outline

### 1. Core-to-Ring Power Shaping (ARM Ring-Mode)
- Explain the physics of dual-beam (core + outer ring) fiber sources on thick plate: a pure Gaussian core concentrates too much irradiance in a narrow keyhole, causing melt-pool instability during piercing and sluggish slag ejection on 10-30 mm plate.
- Detail the additive IR contract on `LaserProcessConfig`, `LaserCutParams`, and per-stage `LaserPierceStage`:
  - `arm_ring_mode_enabled`: explicit opt-in flag that leaves Plasma and `<= 12 kW` fiber jobs 100% unchanged.
  - `ring_power_ratio`: core-to-ring power split strictly bounded to `[0.0, 1.0]`, configurable per cut and per pierce stage.
- Show how multi-stage thick-plate piercing uses higher ring power in early stages to preheat and calm spatter, then shifts power back toward the core for steady-state cutting.
- Highlight the `back_reflection_interlock: true` safeguard on reflective thick-plate Aluminum, Copper, and Brass presets to protect the delivery fiber from specular back-reflection trips.

### 2. Native Optical Wobble vs. G01 XY Micro-Chords
- Contrast true galvo/head optical oscillation against CAM-generated XY micro-segments: optical wobble runs at hundreds of hertz inside the cutting head without bloating G-code, starving motion look-ahead, or exciting gantry resonance.
- Cover the `LaserWobblePattern` enum (`Off`, `Circular`, `Figure8`, `Transverse`) and its calibrated physical bounds:
  - `wobble_amplitude_mm`: `(0.0, 1.5] mm`
  - `wobble_freq_hz`: `[0.0, 2000.0] Hz`
- Explain the nozzle clearance safety envelope enforced by the planner and invariants:
  $$A_{\text{wobble}} < 0.45 \cdot D_{\text{nozzle}}$$
- Concrete example: on a `2.0 mm` nozzle, active wobble amplitude must remain strictly below `0.90 mm` so the oscillating beam never clips the copper nozzle orifice, overheats the tip, or disrupts coaxial assist-gas laminar flow.

### 3. Deterministic Kerf Widening and Automatic Wobble Suspension
- When optical wobble is active, the beam sweeps a wider slot deterministically:
  $$w_{\text{eff}} = w_0 + 2.0 \cdot A_{\text{wobble}}$$
- Concrete example: a `0.25 mm` base kerf with `0.35 mm` optical wobble produces `w_eff = 0.95 mm`. Unless a cut-chart preset explicitly flags `kerf_includes_wobble: true`, the planner widens toolpath kerf compensation by `2.0 * wobble_amplitude_mm` (verified within `1e-4 mm`) so bolt holes are not oversized and outer contours stay on print.
- Detail automatic wobble suspension rules across non-cutting or precision regimes:
  - Suspended during `LaserEtch` marking, `pvc_prepass` film vaporization, `FlyCut` high-speed grid cutting, and acute `corner_cool` pauses.
  - Explicitly reset to off before every rapid (`G0`), shutter-off (`M05`/`M5`), and program footer (`M30`) so scribe lines stay crisp and the head never rapids with a stale scan command.

### 4. Four Industrial Controller Dialects and 12-30 kW Cut Charts
- Walk through the extended `OnLaserParams` Lua post-processor hook (`phase = "beam_shape"`, `ring_power_ratio`, `wobble_pattern`, `wobble_amplitude_mm`, `wobble_freq_hz`) emitting native syntax across four industrial controllers:
  - `cypcut_fscut.lua`: `(CYP_LAYER_1: ... RingRatio=.. Wobble=..)` paired with `(CYP_ARM_RING ...)` and `(CYP_WOBBLE ...)` directives.
  - `beckhoff_twincat.lua`: `(TWINCAT_LASER_BEAM_SHAPE RING_RATIO=.. CORE_S=.. RING_S=.. WOBBLE_MODE=.. AMP=.. FREQ=..)` with OEM macro hooks.
  - `sinumerik_840d_one.lua`: fast analog outputs `$A_OUT[5..8]` (ring %, wobble mode `0..3`, amplitude mm, frequency Hz), explicitly zeroed in preamble, footer, and before `M5`.
  - `fanuc_31i_lb.lua`: `(FANUC_31ILB_BEAM_SHAPE ...)` with optional OEM `G65 P9010` macro emission (comment-only by default for drop-in safety).
- Summarize the ~60 calibrated thick-plate presets seeded across `15 kW`, `20 kW`, and `30 kW`:
  - Mild Steel (`10-30 mm`), Stainless Steel (`8-25 mm`), and Aluminum (`8-20 mm`) with tuned `ring_power_ratio`, wobble parameters, and multi-stage `pierce_stages`.
  - Backed by Go migration `cut_presets_laser_v16_arm_seed` and an extended `30 kW` fallback ceiling in `cut_presets_fallback.rs`.

### 5. WASM-Safe IR Invariants, Fuzz Oracle (w80), and Shop Ergonomics
- Detail the four WASM-safe runtime invariants (`invariants_v16_laser_arm.rs`) mirrored in the `w80` fuzz oracle (`w80_laser_arm_wobble.py`):
  1. `S3_LASER_ARM_RING_RATIO_BOUNDS`: finite `[0.0, 1.0]` ratios on cut configs and pierce stages.
  2. `S3_LASER_WOBBLE_RAPID_OR_ETCH_ACTIVE`: wobble suspended during rapid, etch, PVC pre-pass, fly-cut, `M05`/`M5`, and `M30`.
  3. `S3_LASER_WOBBLE_NOZZLE_CLEARANCE`: amplitude in `(0.0, 1.5] mm`, `< 0.45 * nozzle_diameter_mm`, frequency in `[0.0, 2000.0] Hz`.
  4. `S3_LASER_WOBBLE_KERF_UNCOMPENSATED`: effective kerf includes `2.0 * wobble_amplitude_mm` when `!kerf_includes_wobble`.
- Explain how `w80` also parses emitted G-code directly to catch missing wobble-off resets before `M05`/`M5` and `M30`, alongside `15/20/30 kW` regression fixtures in `matrix_laser.rs`.
- Cover operator ergonomics in `laser_v2_panel.html` (gated on `>= 6 kW` or opt-in):
  - `⋮` UserPreferences defaults (`laser_arm_ring_mode_enabled`, `laser_ring_power_ratio`, `laser_wobble_pattern`, `laser_wobble_amplitude_mm`, `laser_wobble_freq_hz`, proto tags `280..=284`).
  - European comma decimal parsing (for example `0,35`), Parametric Timeline Undo/Redo (`UpdateSessionSettings`), and MCP parity (`list_cut_charts`, `update_user_preferences`, `verify_laser_dialect_readiness`).

## Key Shop-Floor Takeaways
- Match wobble amplitude to nozzle bore (`< 0.45 * nozzle_diameter_mm`) before cutting heavy plate; oversizing amplitude burns copper nozzles faster than any feedrate mistake.
- Let RotaryCAM widen kerf automatically (`w_0 + 2 * A_wobble`) unless your vendor cut chart explicitly bakes wobble width into its nominal kerf column.
- Use multi-stage pierce ring ratios on 15-30 mm steel and keep `back_reflection_interlock` enabled on thick Aluminum, Copper, and Brass to protect the fiber delivery cable.
- Save proven beam-shape defaults through the `⋮` preference menu and run `verify_laser_dialect_readiness` before releasing a new `12-30 kW` post to the floor.
