# Blog Post Ideas: Rotary Mid-Cut Recovery and Consumable-Life Pauses (`v1.3` #5)

> **Target Audiences:** Rotary tube/pipe plasma operators, high-production job shops, multi-dialect CNC programmers, and post-processor engineers.
> **Core Engineering Narrative:** Extending mid-cut recovery (`rotary-post-core/src/compiler/recovery.rs`) across all rotary profiles (`G93`, `G94`, and `use_y_wrap`) with safe-Z `G94` retract and modulo `A`-axis re-indexing, paired with controller-agnostic offline pierce/arc-time tracking and clean-boundary `M00` consumable-check pauses (`consumable_pauses.rs`).

---

## Post 1 (Fabricator & Shop-Floor Focus): "Resume a Tube Cut After a Blown Nozzle Without Winding Your Chuck Around 4 Times (and Stop Guessing Consumable Life)"

### Hook
Flat-sheet recovery is only half the battle when you run structural pipe, HSS, channel, or I-beam. Lose an arc halfway down a 20-foot tube and a sloppy restart either blasts `A` backwards through 1,080 degrees of windup or fires a rapid move under `G93` inverse-time mode and faults the controller. Meanwhile, running a nozzle 40 pierces past its prime quietly ruins bevel quality across the rest of the shift.

### Key Points
- **Click any contour on a 3D tube to resume:** Pick Cut `#N` directly on the 3D tube/HSS mesh in the Simulator (showing its exact `A=<deg>` badge) and download `<stem>_stick<K>_recovery_cut<N>.nc` with cuts `1..(N-1)` skipped cleanly.
- **Safe retract, shortest chuck index, fresh pierce:** Every rotary recovery file switches cleanly to `G94`, retracts to `safe_z`, re-indexes `A` within `[0, 360)` (or `[-180, 180)`), pops an optional `M0` datum-verify hold, probes a fresh IHS touch-off, and enters Cut `#N` with a full lead-in before restoring `G93`.
- **Automatic consumable-check pauses on any controller:** Set `max_pierces` (default `150`) and `max_arc_time_min` (default `45.0`) plus a boundary (`BetweenContours`, `BetweenParts`, or `BetweenSticks`). RotaryCAM parks the torch at your service XY, shuts off the arc, and inserts an `M0` check pause without relying on proprietary THC hardware.
- **Never interrupts mid-contour:** Consumable pauses wait strictly for clean contour, part, or stick boundaries, and force a fresh IHS probe and modal reset when you hit Cycle Start again.

### Visual / Demo Assets
- 3D Simulator screenshot of a multi-feature HSS tube with Cut `#3` picked (`A=<deg>` badge) alongside consumable-pause markers on the timeline slider.
- Annotated rotary G-code recovery snippet showing `G94` -> `G00 Z<safe_z>` -> `G00 A<wrapped_start_a>` -> `M0` verify -> fresh IHS -> lead-in -> `G93` restore.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Modulo A-Axis Recovery Re-Indexing and Controller-Agnostic Consumable-Life State Tracking"

### Hook
Mid-cut recovery on 4-axis `G93` rotary plasma fails in subtle controller-specific ways: leaving `G93` latched during a safe-Z rapid or `M0` resume trips `SimCNC`, `Mach4`, and `LinuxCNC`, while raw accumulated `A` angles cause dangerous multi-turn unwinds. Adding offline consumable pauses across 19+ dialects requires deterministic accounting that never breaks modal state.

### Key Points
- **Lifting the flat-sheet guard with exact modulo `A`-shift:** Removing `recovery_flat_sheet_only` in `recovery.rs` extends recovery to `Round`, `Rectangular`, `AngleIron`, `Channel`, and `IBeam` in `G93`, `G94`, and `use_y_wrap`. `a_recovery_shift_deg` uses `PostProcessorMath::modulo_rotary_angle_deg` so resumed contours start cleanly inside one turn while keeping angular continuity across cuts `N..=total`.
- **`G94`-safe resume sequence and void-index continuity:** `reset_state_for_recovery_resume()` forces `active_feed_is_g93 = false`, clears `last_a`, sets `force_explicit_a_on_next_motion = true`, and emits `G94` -> `G00 Z<safe_z>` -> `G00 A<wrapped_start_a>` before fresh IHS and `G93` restoration. Skipped rotary sever cuts continue feeding `SpatialVoidIndexCore` via `register_skipped_feature_voids`.
- **Deterministic offline consumable accounting:** `consumable_pauses.rs` (`ConsumableLifeRuntimeState`) counts `+1` pierce per thermal feature (`0` for mechanical scribes) and accumulates exact arc-on duration across segments and pierce dwell, emitting `M0 (CONSUMABLE CHECK #<k>: <P> pierces / <T>s arc-on)` with park move, `invalidate_modal_cut_state()`, and `mach4_needs_probe_on_next_pierce = true` while carrying counters across pack sticks.
- **Zero-overhead IR invariants and MCP parity:** Two WASM-safe invariants in `invariants_v13.rs` (`S3_ROTARY_RECOVERY_UNRETRACTED_A_INDEX` and `S3_CONSUMABLE_PAUSE_MID_CONTOUR`) prevent unretracted A-index moves and torch-ON pauses across all dialects at `< 0.5 ms` overhead, backed by `get_recovery_cut_index` in MCP.

### Visual / Demo Assets
- State-machine diagram covering `active_feed_is_g93`, `last_a`, `a_recovery_shift_deg`, and `invalidate_modal_cut_state()` across recovery entry and consumable pause resume.
- Multi-stick counter carry-over flow showing `initial_pierce_count` and `initial_arc_time_sec` flowing through `extra_options_json` into `ConsumableLifeManifest`.
