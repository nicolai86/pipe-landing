-- Proma Elektronika MyPlasm PRO (FW v1.2 / v1.3+) & Legacy 2D CNC Post-Processor

post = {
    api_version = 2,
    id = "myplasm_cnc",
    name = "Proma MyPlasm PRO / CNC",
    description = "Proma Elektronika MyPlasm PRO (FW v1.2/v1.3+) and Legacy 2D CNC plasma controller with forced metric G21 PRO mode, G38.2/G92 or G92.38 IHS, M667/M666 inline I THC, M0 S#/M66 Q# Arc-OK wait, G4 P<ms> integer dwells, M62/M63 P<pin> scribe, and modal G94 rotary A-axis or Y-wrap.",
    file_extension = "gcode",
    base_dialect = "myplasm_cnc",
    comment_style = "semicolon_and_parens",
    percent_framing = "none",
    trailing_newline = false,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "modal_g94",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    forces_modal_g94_only = true,
    forces_metric_output = true,
    dwell_unit = "milliseconds",
    z_model = "explicit",
    supports_hardware_kerf = false,
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = true,
    strict_rs274_cartesian_feed = true,
    ensure_safe_z_before_rotary_rapid = true,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = false,
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = true,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    program_end_codes = {"M30"},
    options = {
        {
            key = "controller_mode",
            label = "Controller Mode / Firmware",
            description = "Select MyPlasm PRO FW 1.2 (G92 Z + M0 S#), MyPlasm PRO FW 1.3+ (G92.38 + M66 Q#), or Legacy 2D MyPlasm CNC.",
            type = "enum",
            default = "pro_fw12",
            choices = {
                { value = "pro_fw12", label = "MyPlasm PRO (FW 1.2)" },
                { value = "pro_fw13", label = "MyPlasm PRO (FW 1.3+)" },
                { value = "legacy_2d", label = "MyPlasm CNC (Legacy 2D)" },
            },
        },
        {
            key = "thc_voltage_mode",
            label = "THC Voltage Source",
            description = "Configure preamble M667 setpoint: cut-chart voltage (M667 P<V>), Auto ATHC sample (M667 P-1), or controller UI setpoint (M667).",
            type = "enum",
            default = "from_profile",
            choices = {
                { value = "from_profile", label = "From Cut Chart (M667 P<V>)" },
                { value = "auto_athc", label = "Auto ATHC Sample (M667 P-1)" },
                { value = "controller_ui", label = "Controller UI Setpoint (M667)" },
            },
        },
        {
            key = "enable_thc_antidive",
            label = "Enable THC Anti-Dive (A1)",
            description = "Append A1 anti-dive flag to the preamble M667 THC setup line.",
            type = "bool",
            default = true,
        },
        {
            key = "wait_arc_ok_timeout_sec",
            label = "Arc-OK Wait Timeout",
            description = "Wait-for-Arc-OK timeout after M3 (M0 S<t> on FW 1.2, M66 Q<t> on FW 1.3+, 0 = disabled).",
            type = "int",
            default = 3,
            min = 0,
            max = 15,
            unit = "s",
        },
        {
            key = "use_inline_m5",
            label = "Inline Torch Off (M5 I)",
            description = "Emit motion-synced M5 I instead of standalone M5 at contour end.",
            type = "bool",
            default = false,
        },
        {
            key = "scribe_output_pin",
            label = "Scribe Digital Output Pin",
            description = "MyPlasm PRO digital output pin P1..P6 for pneumatic scribe (M62 P<pin> / M63 P<pin>).",
            type = "int",
            default = 1,
            min = 1,
            max = 6,
        },
        {
            key = "rotary_use_y_wrap",
            label = "Rotary Y-Wrap Mode",
            description = "Wrap concentric round tube circumference onto Y axis instead of 4th-axis A degrees.",
            type = "bool",
            default = false,
        },
    },
}

local function fmt_u(ctx, val_mm)
    return rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
end

local function fmt_feed(ctx, val_mm_min)
    return rc.fmt(math.max(0.1, val_mm_min / ctx.unit_scale_mm), 1)
end

local function fmt_deg(val_deg)
    return rc.fmt(val_deg, 3)
end

local function controller_mode(ctx)
    local opts = ctx.options or {}
    return opts.controller_mode or "pro_fw12"
end

local function is_legacy(ctx)
    return controller_mode(ctx) == "legacy_2d"
end

local function is_fw13(ctx)
    return controller_mode(ctx) == "pro_fw13"
end

local function emit_myplasm_probe(ctx, surface_z)
    local s = ctx.settings
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 50.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    local float_offset = math.max(0.0, s.float_switch_offset_mm or 0.0)
    local probe_target = surface_z - search_dist

    ctx.emit("G38.2 Z" .. fmt_u(ctx, probe_target) .. " F" .. fmt_feed(ctx, probe_feed))
    if is_fw13(ctx) and math.abs(surface_z) <= 1e-4 then
        ctx.emit("G92.38")
    else
        ctx.emit("G92 Z" .. fmt_u(ctx, surface_z - float_offset))
    end
end

local function emit_arc_ok_wait(ctx)
    local opts = ctx.options or {}
    local timeout = math.floor(rc.round(rc.clamp(opts.wait_arc_ok_timeout_sec or 3, 0, 15)))
    if timeout > 0 then
        if is_fw13(ctx) then
            ctx.emit("M66 Q" .. tostring(timeout))
        else
            ctx.emit("M0 S" .. tostring(timeout))
        end
    end
end

local function emit_ms_dwell(ctx, seconds)
    if seconds ~= nil and seconds > 0.0 then
        local ms = math.floor(rc.round(seconds * 1000.0))
        if ms >= 1 then
            ctx.emit("G4 P" .. tostring(ms))
        end
    end
end

local function rotary_modulo_unwind(ctx)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    local current_a = ctx.last_a or 0.0
    local mod_deg = current_a % 360.0
    if mod_deg < 0.0 then
        mod_deg = mod_deg + 360.0
    end
    if math.abs(mod_deg) < 1e-4 or math.abs(mod_deg - 360.0) < 1e-4 then
        mod_deg = 0.0
    end
    if math.abs(current_a - mod_deg) > 1e-3 then
        ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
        ctx.set_state("rotary_g92_offset_delta", current_a - mod_deg)
        ctx.set_state("last_a", mod_deg)
        ctx.last_a = mod_deg
        ctx.set_state("invalidate_modal", true)
    end
end

function on_validate(ctx)
    local opts = ctx.options or {}
    local legacy = is_legacy(ctx)
    local y_wrap = (opts.rotary_use_y_wrap == true)
    local profile = ctx.stock.profile

    if legacy then
        if ctx.has_3d_ramp == true or ctx.feature_requires_dynamic_z == true then
            return "Proma MyPlasm CNC (Legacy 2D) does not support 3D dynamic-Z ramps or 4-axis Z tracking. Switch Controller Mode to MyPlasm PRO (FW 1.2 or FW 1.3+)."
        end
        if profile == "flat" then
            return nil
        elseif profile == "round" then
            if not y_wrap then
                return "Proma MyPlasm CNC (Legacy 2D) requires Rotary Y-Wrap Mode for concentric round tube (or switch to MyPlasm PRO for 4-axis A rotary)."
            end
            if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
                return "Proma MyPlasm CNC (Legacy 2D) Y-wrap supports concentric round tube only. Switch to MyPlasm PRO for eccentric bevels."
            end
            return nil
        else
            return "Proma MyPlasm CNC (Legacy 2D) supports Flat Sheet and Concentric Y-Wrap Round Tube only. Switch to MyPlasm PRO for 4-axis "
                .. (ctx.stock.profile_display_name or profile) .. "."
        end
    end

    if y_wrap then
        if profile == "flat" then
            return nil
        elseif profile == "round" then
            if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
                return "Proma MyPlasm PRO in Y-Wrap mode supports concentric round tube only. Disable Rotary Y-Wrap to use 4-axis A rotary for eccentric bevels."
            end
            return nil
        else
            return "Proma MyPlasm PRO in Y-Wrap mode supports Flat Sheet and Concentric Round Tube only. Disable Rotary Y-Wrap to use 4-axis A rotary for "
                .. (ctx.stock.profile_display_name or profile) .. "."
        end
    end

    return nil
end

function on_capabilities(ctx)
    local opts = ctx.options or {}
    local mode = controller_mode(ctx)
    if mode == "legacy_2d" then
        return {
            forces_metric_output = false,
            sim_z_model = "PIERCE_DELTA",
            cut_z_mode = "none",
            should_omit_safe_z_retract = true,
            can_modulate_mid_contour_thc = false,
            force_rotary_y_wrap = true,
            uses_explicit_ihs_for_edge_start = false,
            routes_coaxial_scribe_to_pneumatic_marker = true,
            extra_sim_tokens = { "MYPLASM_MODE=legacy_2d" },
        }
    end
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    return {
        forces_metric_output = true,
        sim_z_model = "EXPLICIT",
        cut_z_mode = "surface_plus_cut",
        should_omit_safe_z_retract = false,
        can_modulate_mid_contour_thc = (not (ctx.feat_dynamic_z == true)) or is_structural_4d,
        force_rotary_y_wrap = (opts.rotary_use_y_wrap == true),
        uses_explicit_ihs_for_edge_start = true,
        extra_sim_tokens = { "MYPLASM_MODE=" .. mode },
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local opts = ctx.options or {}
        if is_legacy(ctx) then
            ctx.emit(ctx.unit_word)
            ctx.emit("G90")
            return {}
        end

        -- MyPlasm PRO firmware is strictly metric (mm) — ALWAYS G21, NEVER G20/G17/G40/G49/G64/G91.1/G92.1/G93/G94.
        ctx.emit("G21")
        ctx.emit("G90")

        if ctx.settings.enable_dynamic_thc then
            local v_mode = opts.thc_voltage_mode or "from_profile"
            local ad_suffix = (opts.enable_thc_antidive ~= false) and " A1" or ""
            if v_mode == "auto_athc" then
                ctx.emit("M667 P-1" .. ad_suffix)
            elseif v_mode == "controller_ui" then
                ctx.emit("M667" .. ad_suffix)
            else
                local volts = ctx.arc_volts or 0.0
                if volts > 0.0 then
                    ctx.emit("M667 P" .. tostring(math.floor(rc.round(volts))) .. ad_suffix)
                else
                    ctx.emit("M667" .. ad_suffix)
                end
            end
        end

        ctx.emit("M666")
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        if not is_legacy(ctx) then
            rotary_modulo_unwind(ctx)
        end
        if ctx.pause_at_program_end then
            ctx.emit("M0 ; pause")
        end
        ctx.emit("M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "between" then
        if is_legacy(ctx) then
            return {}
        end
        local ez = ctx.emitted_z
        if ez == nil or math.abs(ez - ctx.safe_z) > 1e-4 then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        rotary_modulo_unwind(ctx)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        if is_legacy(ctx) then
            ctx.emit("M3")
            ctx.set_state("invalidate_modal", true)
            return { initial_thc_locked = true }
        end

        local s = ctx.settings
        emit_myplasm_probe(ctx, ctx.pierce_surface_z)
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local fire_z = (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
        ctx.set_state("emitted_z", fire_z)

        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        ctx.emit("M666 I ; THC OFF")
        ctx.emit("M3")
        emit_arc_ok_wait(ctx)
        emit_ms_dwell(ctx, ctx.effective_dwell_sec)

        local preserved_z = fire_z
        if ctx.should_emit_vertical_plunge then
            local cut_z = ctx.entry_z + s.cut_height
            ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            preserved_z = cut_z
        end
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", preserved_z)
        return { initial_thc_locked = true }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        if is_legacy(ctx) then
            ctx.emit("M5")
            return { thc_locked = true }
        end
        local opts = ctx.options or {}
        local locked = (ctx.thc_locked == true)
        if not locked then
            ctx.emit("M666 I ; THC OFF")
            locked = true
        end
        if opts.use_inline_m5 == true then
            ctx.emit("M5 I")
        else
            ctx.emit("M5")
        end
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        if not is_legacy(ctx) then
            ctx.emit("M666 I ; THC OFF")
        end
        return {}
    elseif p == "unlock" then
        if not is_legacy(ctx) then
            ctx.emit("M667 I ; THC ON")
        end
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "pneumatic_on" then
        if is_legacy(ctx) then
            ctx.emit("M09 ; SCRIBE ON")
        else
            local opts = ctx.options or {}
            local pin = math.floor(rc.round(rc.clamp(opts.scribe_output_pin or 1, 1, 6)))
            ctx.emit("M62 P" .. tostring(pin) .. " ; SCRIBE ON")
        end
        return {}
    elseif p == "pneumatic_off" then
        if is_legacy(ctx) then
            ctx.emit("M10 ; SCRIBE OFF")
        else
            local opts = ctx.options or {}
            local pin = math.floor(rc.round(rc.clamp(opts.scribe_output_pin or 1, 1, 6)))
            ctx.emit("M63 P" .. tostring(pin) .. " ; SCRIBE OFF")
        end
        return {}
    elseif p == "center_spot" then
        if is_legacy(ctx) then
            ctx.emit("M3")
            emit_ms_dwell(ctx, math.max(0.05, ctx.spot_sec or 0.15))
            ctx.emit("M5")
            return {}
        end
        emit_myplasm_probe(ctx, ctx.target_z)
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        ctx.emit("M666 I ; THC OFF")
        ctx.emit("M3")
        emit_arc_ok_wait(ctx)
        emit_ms_dwell(ctx, math.max(0.05, ctx.spot_sec or 0.15))
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "coaxial_touch_off" then
        emit_myplasm_probe(ctx, ctx.entry_surface_zm or 0.0)
        ctx.set_state("invalidate_modal", true)
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "dwell" then
        local ms = math.max(5, math.floor(rc.round((ctx.seconds or 0.15) * 1000.0)))
        return "G4 P" .. tostring(ms)
    end
    return nil
end
