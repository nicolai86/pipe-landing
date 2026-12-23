# Blog Post Ideas: Fiber Laser SmartCAM, Countersink Bores, 7 Dialects, and a 3D Laser Simulator (`v1.3` #9)

> **Target Audiences:** Fiber and CO2 laser fabricators, sheet-metal job shops, CNC controller integrators, and thermal CAM / Three.js engineers.
> **Core Engineering Narrative:** Extending RotaryCAM from basic plasma-adapted laser output to a full laser CAM pipeline with velocity-coupled PWM modulation, corner cooling points, PVC film vaporization, reflective-alloy pierce guards, conical countersink planning, kerf-aware stitch-bends, 5 new laser dialects (7 laser / 26 total), and a dedicated 3D laser nozzle simulator.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Stop Burning Corners, Peeling PVC by Hand, or Blowing Lenses on Copper and Brass"

### Hook
Running a fiber laser with plasma habits ruins stainless cosmetic finishes and turns tight acute corners into slag blobs. Laser cutting has its own shop rules: vaporize the protective film before you pierce, cool sharp tips so heat does not pool, and never fire an unguarded CW beam into shiny aluminum, brass, or copper.

### Key Points
- **Clean PVC film and crisp sharp corners automatically:** Toggle PVC film-vaporization pre-passes (`S <= 15%` low-power etch) so stainless stays scratch-free during nesting and handling, while corner cooling points pause or drop power on acute corners below `60 deg` to stop tip blowout.
- **Velocity-coupled PWM and snap-out micro-joints:** As the head slows into tight arcs, power, duty cycle, and frequency modulate smoothly with speed. Small holes drop down to `D >= 0.35t` (versus `1.5t` on plasma), tiny slugs vaporize cleanly on-sheet, and snap-out micro-joints (`0.2 mm` to `0.5 mm`) replace chunky plasma tabs.
- **Reflective-alloy and assist-gas safety rails:** Copper, brass, and aluminum automatically require multi-stage pulse/ramp pierces to protect optics from back-reflection, and N2 vs. O2 gas rules verify assist gas is flowing before any cutting beam fires (while exempting same-head `LaserEtch` marking).
- **Five more controllers plus a real 3D laser preview:** Native presets now cover `Beckhoff TwinCAT`, `FANUC 31i-LB`, `Siemens SINUMERIK 840D/ONE`, `grblHAL Laser`, and `LinuxCNC Laser` alongside `SimCNC` and `CypCut`, with a 3D conical copper nozzle, capacitive ring halo, and beam color driven by live power metadata.

### Visual / Demo Assets
- 3D Simulator screenshot showing the conical copper nozzle, capacitive ring halo, red/amber cutting beam vs. violet low-power etch pass, and pulsing pierce state.
- Machines modal screenshot displaying the 7 laser controller presets and capability-driven badges (`machines-process-badges.js`).
- G-code snippet highlighting a PVC pre-pass etch block (`S <= 15%`) and corner cooling modulation on a `grblHAL Laser` or `FANUC 31i-LB` sheet.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Building Process-Parameterized Laser Recipes, Conical Countersinks, and 7-Dialect Parity Without Plasma Regressions"

### Hook
Adding true fiber laser physics inside a mature 19-dialect plasma engine means keeping strict process gating so zero plasma programs shift by a single byte, while avoiding file-size bloat in already-large compiler (`laser_cut.rs`, `1,705L`) and simulator (`simulator.js`, `1,970L`) modules.

### Key Points
- **Dedicated laser recipe and PWM compiler modules:** `stage3_recipe/laser_recipe.rs` handles multi-stage pierce selection, `D/t >= 0.35t` gating, corner cooling synthesis, reflective-alloy guards, and same-head `LaserEtch`. `rotary-post-core/src/compiler/laser_pwm_and_film.rs` emits velocity-coupled PWM modulation, cooling points, PVC pre-passes, and countersinks without pushing `laser_cut.rs` past `2,000L`.
- **Inward-cone countersink extraction and bevel routing:** `feature_extract/countersink.rs` detects inward `SurfaceKind::Cone` faces (`15 deg` to `65 deg` semi-angles for 82/90/100/120 deg CSK bores) adjacent to bolt holes, attaching additive `CountersinkMeta`. `laser_countersink.rs` emits 5-axis/bevel passes when supported, stepped/rotary bevel-bore recipes on tubes, or structured advisories on 2D flat tables.
- **Physics-driven stitch-bends and slug vaporization:** `emit_stitch_bend_features_for_process` parameterizes `stitch_bend.rs` via `&dyn ThermalProcessPhysics` with a `>= 2.0 * kerf` and `>= 0.4 mm` net web floor for fiber laser bend-relief bridges, while `cutout_drop_partition.rs` adds tiny-slug vaporization and rotary flat-face drop partitioning.
- **26-dialect parity and four Stage 1 to 3 laser invariants:** `ALL_LASER` expands to 7 dialects (`ALL = 26`) synced across Lua 5.4 posts, `rs274_shadow`, and `linter/phase1_laser.rs`. Runtime invariants (`ir_stage2_laser_reflective_alloy_cw_pierce_hazard`, `ir_stage3_laser_beam_on_without_assist_gas`, `ir_stage3_laser_pwm_power_out_of_bounds`, and `ir_stage1_laser_stitch_bridge_below_kerf_floor`) enforce physics across every dialect while keeping SmartCAM laser evaluation under `5 ms` per 100-feature sheet.

### Visual / Demo Assets
- Architecture diagram showing `process_kind.is_laser()` gating across `laser_recipe.rs`, `laser_countersink.rs`, `laser_pwm_and_film.rs`, and the 19 untouched plasma dialects.
- Side-by-side table of the 7 laser dialects (`SimCncLaser`, `CypCutFscut`, `BeckhoffTwinCat`, `Fanuc31iLb`, `Sinumerik840dOne`, `GrblHalLaser`, `LinuxCncLaser`) showing pierce, PWM, gas, and etch conventions.
