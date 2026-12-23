# Blog Post Ideas: Post-VM Dialect Parity (`grblHAL G187`, `LinuxCNC 2.9.10`) and `mlua 0.12.x` Telemetry (`v1.3` #8)

> **Target Audiences:** Post-processor authors, `grblHAL` / `LinuxCNC QtPlasmaC` integrators, SheetCam migrators, and Rust/Lua sandbox engineers.
> **Core Engineering Narrative:** Upgrading the sandboxed Lua 5.4 VM from `mlua 0.10` to `0.12.x`, fixing `HookId::from_name` for laser hooks, shipping high-resolution per-hook `VmTelemetry`, and closing `grblHAL G187` / `255`-char / `$674` polarity and `LinuxCNC 2.9.10` system-parameter parity across independent linter and `rs274_shadow` decoders.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Dial In Corner Blending on grblHAL and Catch LinuxCNC 2.9.10 Post Bugs Before They Stall Your Table"

### Hook
Nothing kills momentum on a Saturday cut job like loading a brand-new post-processor and watching the controller reject a 90-character comment or choke on a parameter write halfway through a sheet. Modern `grblHAL` and `LinuxCNC 2.9.10` firmware updates tightened the rules, and your CAM validator should catch them before you walk out to the controller.

### Key Points
- **Built-in `grblHAL G187` blending control:** Set `G187` rough/medium/finish mode (`P1` to `P3`) and path tolerance (`0.05 mm` default) right in Machine Settings, save it as a 3-dot default, and verify it posts cleanly in your preamble without breaking older non-`grblHAL` machines.
- **Line-length and `$674` polarity checks that match firmware:** The validator warns on `81` to `255`-character lines, hard-errors above `255` characters, and understands `Plugin_plasma` `$674` `M62`/`M64 P2` polarity versus legacy `M63`/`M65 P0`.
- **LinuxCNC `2.9.10+` offset parameter safety:** Posts referencing applied tool offsets (`#5081` to `#5089`) vs. loaded tool-table offsets (`#5401` to `#5409`) are checked cleanly, `#<_hal[plasmac.*]>` references must balance, and accidental writes like `#5403 = 1.0` are flagged with a direct line-jump in the editor.
- **Faster troubleshooting for custom Lua posts:** When you edit or import a SheetCam post, you now see exact per-hook instruction counts, memory peaks, and wall times so runaway loops show up instantly instead of feeling like a black box.

### Visual / Demo Assets
- Machines modal screenshot showing `grblHAL G187` mode (`P1` to `P3`) and tolerance input with 3-dot preference menu.
- Post Template Editor screenshot showing a flagged `G187 P9` / `#5403 = 1.0` diagnostic with line-jump and the per-hook `VmTelemetry` table.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Dual-Decoder RS-274 Parity, High-Res Lua 5.4 VM Telemetry, and Upgrading `mlua` to `0.12.x`"

### Hook
Validating user-authored Lua post-processors with a single parser invites blind spots: if the linter and simulator share assumptions, a subtle dialect bug passes both. Upgrading `mlua` while synchronizing `dialect_2026.rs` against an independent `rs274_shadow` decoder guarantees every dialect rule is verified twice with zero shared code.

### Key Points
- **Zero-shared-code dual validation (`dialect_2026.rs` + `rs274_shadow`):** `rotary-post-core/src/linter/dialect_2026.rs` (zero `rotary-gcode-parser` imports) and `rotary-gcode-parser/src/rs274_shadow/{dialect_rules, modal_machine}.rs` independently enforce `G187` (`P in {1,2,3}`, `0 < E <= 50 mm` / `2.0 in`, Group-1 motion exclusion), `GRBLHAL_MAX_LINE_LEN = 255`, `$674` polarity, and `LinuxCNC 2.9.10` read-only `#5081..#5089` / `#5401..#5409` checks.
- **Fixing `HookId::from_name` and upgrading to `mlua 0.12.x`:** Upgrading vendored Lua 5.4 (`MIT`) from `mlua 0.10` to `0.12` keeps `rotary-cam-wasm` untouched (`0 B` WASM delta), while fixing `HookId::from_name` restores `"on_laser_params"`, `"on_height_control"`, and `"on_fly_cut"` dispatch (previously returning `None` despite being present in `ALL_HOOK_NAMES`).
- **Tunable per-hook VM telemetry over protobuf:** Adding `instruction_hook_step: u32` (`100` in preview/validation vs. `2,000` in production) populates `VmTelemetryPb` (`total_instructions`, `peak_memory_bytes`, `total_wall_time_us`, `per_hook` stats) using strictly `uint32`/`string` fields with zero JSON nulls across `ValidatePostProcessorResponse` and `ImportSheetCamPostResponse`.
- **Stage 3 dialect invariants under `< 3 ms`:** `ir_stage3_grblhal_g187_invalid_or_misplaced` and `ir_stage3_linuxcnc_readonly_sysparam_write` run in WASM-safe IR validation while full single-pass decode + `dialect_2026` + spatial/kinematic checks finish in `< 3 ms` on a 10k-line program.

### Visual / Demo Assets
- Dual-decoder verification diagram comparing `rotary-post-core/linter/dialect_2026.rs` and `rotary-gcode-parser/rs274_shadow/` feeding `invariants_dialect.rs`.
- Screenshot or table of `HookResourceStatsPb` telemetry comparing `instruction_hook_step = 100` validation vs. `2,000` production runs.
