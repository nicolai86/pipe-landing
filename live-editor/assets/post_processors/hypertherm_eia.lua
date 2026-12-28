-- Hypertherm EDGE Connect / ProNest Industrial EIA Plasma Post-Processor

post = {
    api_version = 2,
    id = "hypertherm_eia",
    name = "Hypertherm EDGE Connect (EIA)",
    description = "Hypertherm EDGE Connect / ProNest industrial EIA post-processor with G70/G71 units, M07/M08 torch control, M50/M51 THC disable/enable, optional G59 V### cut-chart parameters, G41/G42 + optional G43 D# X<kerf> hardware kerf, Marker 1 M11/M09/M10/M12, and concentric round Y-wrap.",
    file_extension = "cnc",
    base_dialect = "hypertherm_eia",
    comment_style = "parens",
    percent_framing = "none",
    trailing_newline = true,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "modal_g94",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = true,
    forces_modal_g94_only = true,
    zero_pad_motion_codes = true,
    coordinate_mode = "absolute",
    allow_native_arcs = true,
    max_arc_sweep_deg = 180.0,
    emit_comments = true,
    emit_feedrate = true,
    emit_line_numbers = false,
    dwell_unit = "seconds",
    z_model = "controller",
    supports_hardware_kerf = true,
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = true,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = false,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = false,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G04",
    dwell_param_word = "X",
    program_end_codes = {"M02", "M2", "M30"},
    options = {
        {
            key = "unit_code_style",
            label = "Unit Code Style",
            description = "Use Hypertherm EIA standard G70/G71 (default) or ISO G20/G21 unit selection codes.",
            type = "enum",
            default = "g70_g71",
            choices = {
                { value = "g70_g71", label = "G70 / G71 (EIA Default)" },
                { value = "g20_g21", label = "G20 / G21 (ISO)" },
            },
        },
        {
            key = "torch_syntax",
            label = "Torch On/Off Syntax",
            description = "Emit M07/M08 plasma cut codes (default) or Hypertherm RF/RT rapid-fire codes.",
            type = "enum",
            default = "m07_m08",
            choices = {
                { value = "m07_m08", label = "M07 / M08 (EIA Standard)" },
                { value = "rf_rt", label = "RF / RT (Hypertherm Legacy)" },
            },
        },
        {
            key = "program_end_code",
            label = "Program End Code",
            description = "Emit M02 (EIA default) or M30 at program end.",
            type = "enum",
            default = "M02",
            choices = {
                { value = "M02", label = "M02 (EIA Default)" },
                { value = "M30", label = "M30" },
            },
        },
        {
            key = "emit_percent_framing",
            label = "Emit Tape % Framing",
            description = "Wrap program with leading and trailing % delimiters.",
            type = "bool",
            default = false,
        },
        {
            key = "emit_g59_cut_chart",
            label = "Emit G59 V### Process Variables",
            description = "Emit Hypertherm EDGE Connect G59 V600..V603 (arc voltage, pierce delay, pierce height %, cut height) and optional V509 process ID in preamble.",
            type = "bool",
            default = false,
        },
        {
            key = "g59_process_id",
            label = "G59 V509 Process ID",
            description = "Optional EDGE Connect cut-chart process ID emitted as G59 V509 F<id> when > 0 (0 = omit).",
            type = "int",
            default = 0,
            min = 0,
            max = 999,
        },
        {
            key = "emit_g43_kerf",
            label = "Emit G43 D# X<kerf> Kerf Register",
            description = "Emit G43 D<slot> X<kerf> before hardware cutter compensation (G41/G42).",
            type = "bool",
            default = false,
        },
        {
            key = "g43_tool_slot",
            label = "G43 Kerf Slot (D#)",
            description = "Tool/kerf register slot index D1..D99 used with G43 D<slot> X<kerf>.",
            type = "int",
            default = 1,
            min = 1,
            max = 99,
        },
        {
            key = "plasma_mark_mode",
            label = "Plasma Marking Syntax",
            description = "Emit M09/M10 for plasma marking (default) or M07/M08 for XPR Argon/N2 process-switched marking.",
            type = "enum",
            default = "m09_m10",
            choices = {
                { value = "m09_m10", label = "M09 / M10 (Standard Marker)" },
                { value = "xpr_m07_m08", label = "M07 / M08 (XPR Process Mark)" },
            },
        },
        {
            key = "emit_feedrate",
            label = "Emit Feedrate (F) Words",
            description = "Include F cut-speed words in G-code (disable if EDGE Connect cut chart owns speed).",
            type = "bool",
            default = true,
        },
        {
            key = "emit_line_numbers",
            label = "Emit Line Numbers (N10, N20...)",
            description = "Prefix code blocks with sequential EIA N-numbers.",
            type = "bool",
            default = false,
        },
    },
}

local function fmt_u(ctx, val_mm)
    return rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
end

local function torch_on_code(opts)
    return (opts.torch_syntax == "rf_rt") and "RF" or "M07"
end

local function torch_off_code(opts)
    return (opts.torch_syntax == "rf_rt") and "RT" or "M08"
end

function on_validate(ctx)
    local profile = ctx.stock.profile
    if ctx.has_3d_ramp == true or ctx.feature_requires_dynamic_z == true then
        return "Hypertherm EDGE Connect EIA uses controller-owned Sensor THC height control with zero Z words and does not support 3D dynamic-Z ramps or 4-axis Z tracking. Disable 3D Ramp Lead-In to cut on Hypertherm EIA."
    end
    if profile == "flat" then
        return nil
    elseif profile == "round" then
        if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
            return "Hypertherm EDGE Connect EIA supports Flat Sheet and Concentric Round Tube Y-wrap only. Eccentric round-tube bevels require 4-axis A + dynamic Z tracking."
        end
        return nil
    else
        return "Hypertherm EDGE Connect EIA supports Flat Sheet and Concentric Round Tube Y-wrap only. "
            .. (ctx.stock.profile_display_name or profile)
            .. " requires 4-axis A rotary + dynamic Z tracking and cannot run on Hypertherm EIA."
    end
end

function on_capabilities(ctx)
    local opts = ctx.options or {}
    local thc_on = (ctx.settings and ctx.settings.enable_dynamic_thc == true)
    return {
        sim_z_model = "CONTROLLER",
        cut_z_mode = "none",
        should_omit_safe_z_retract = true,
        can_modulate_mid_contour_thc = thc_on,
        uses_explicit_ihs_for_edge_start = false,
        hardware_kerf_format = "eia_bare",
        bakes_scribe_xy_offset = true,
        routes_coaxial_scribe_to_pneumatic_marker = true,
        emit_feedrate = (opts.emit_feedrate ~= false),
        emit_line_numbers = (opts.emit_line_numbers == true),
        percent_framing = (opts.emit_percent_framing == true) and "both" or "none",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local opts = ctx.options or {}
        if opts.unit_code_style == "g20_g21" then
            ctx.emit(ctx.is_imperial and "G20" or "G21")
        else
            ctx.emit(ctx.is_imperial and "G70" or "G71")
        end
        ctx.emit("G90")
        ctx.emit("G40")

        if opts.emit_g59_cut_chart == true and ctx.program_has_plasma_cut ~= false then
            local proc_id = math.floor(rc.round(opts.g59_process_id or 0))
            if proc_id > 0 then
                ctx.emit("G59 V509 F" .. tostring(proc_id))
            end
            local volts = ctx.arc_volts or 0.0
            if volts > 0.0 then
                ctx.emit("G59 V600 F" .. rc.fmt(volts, 1))
            end
            local p_sec = math.max(0.0, ctx.effective_pierce_time_sec or 0.0)
            if p_sec > 0.0 then
                ctx.emit("G59 V601 F" .. rc.fmt(p_sec, 2))
            end
            local cut_h = math.max(0.1, ctx.settings.cut_height or 1.5)
            local pierce_h = math.max(cut_h, ctx.settings.pierce_height or 3.8)
            local pierce_pct = math.floor(rc.round(rc.clamp((pierce_h / cut_h) * 100.0, 100.0, 400.0)))
            ctx.emit("G59 V602 F" .. tostring(pierce_pct))
            ctx.emit("G59 V603 F" .. fmt_u(ctx, cut_h))
        end

        if opts.emit_g43_kerf == true and ctx.settings.use_hardware_kerf == true and (ctx.settings.kerf_width or 0.0) > 0.0 then
            local slot = math.floor(rc.round(rc.clamp(opts.g43_tool_slot or 1, 1, 99)))
            ctx.emit("G43 D" .. tostring(slot) .. " X" .. fmt_u(ctx, ctx.settings.kerf_width))
        end
        return {}
    elseif p == "footer" then
        local opts = ctx.options or {}
        if ctx.marker1_selected == true then
            ctx.emit("M12")
            ctx.set_state("marker1_selected", false)
        end
        if ctx.pause_at_program_end then
            ctx.emit("M00 (PAUSE)")
        end
        ctx.emit((opts.program_end_code == "M30") and "M30" or "M02")
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local opts = ctx.options or {}
        if ctx.is_plasma_mark == true then
            if opts.plasma_mark_mode == "xpr_m07_m08" then
                ctx.emit(torch_on_code(opts))
                ctx.set_state("active_plasma_mark_m09", false)
            else
                ctx.emit("M09")
                ctx.set_state("active_plasma_mark_m09", true)
            end
            ctx.set_state("invalidate_modal", true)
            return { initial_thc_locked = false }
        end

        ctx.set_state("active_plasma_mark_m09", false)
        local lock_now = (ctx.initial_thc_locked == true) and (ctx.settings.enable_dynamic_thc == true)
        if lock_now then
            ctx.emit("M50")
        end
        ctx.emit(torch_on_code(opts))
        ctx.set_state("invalidate_modal", true)
        return { initial_thc_locked = lock_now }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local opts = ctx.options or {}
        if ctx.active_plasma_mark_m09 == true then
            ctx.emit("M10")
            ctx.set_state("active_plasma_mark_m09", false)
            ctx.set_state("invalidate_modal", true)
            return { thc_locked = false }
        end

        -- Always restore THC enable (M51) before torch off (M08) so EDGE Connect never latches M50.
        if ctx.thc_locked == true then
            ctx.emit("M51")
        end
        ctx.emit(torch_off_code(opts))
        if ctx.is_hardware_kerf_active == true then
            ctx.emit("G40")
            ctx.set_state("is_hardware_kerf_active", false)
        end
        ctx.set_state("invalidate_modal", true)
        return { thc_locked = false }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("M50")
        return {}
    elseif p == "unlock" then
        ctx.emit("M51")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "pneumatic_select" then
        ctx.emit("M11")
        ctx.set_state("marker1_selected", true)
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M09")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M10")
        return {}
    elseif p == "pneumatic_restore" then
        if ctx.marker1_selected == true then
            ctx.emit("M12")
            ctx.set_state("marker1_selected", false)
        end
        return {}
    elseif p == "center_spot" then
        local opts = ctx.options or {}
        local dwell_sec = math.max(0.05, ctx.spot_sec or 0.15)
        if opts.plasma_mark_mode == "xpr_m07_m08" then
            ctx.emit(torch_on_code(opts))
            ctx.emit("G04 X" .. rc.fmt(dwell_sec, 3))
            ctx.emit(torch_off_code(opts))
        else
            ctx.emit("M09")
            ctx.emit("G04 X" .. rc.fmt(dwell_sec, 3))
            ctx.emit("M10")
        end
        ctx.set_state("invalidate_modal", true)
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "hardware_kerf" then
        local gcode = (ctx.mode == "g41") and "G41" or "G42"
        return { gcode }
    elseif p == "dwell" then
        local sec = math.max(0.01, ctx.seconds or 0.15)
        return "G04 X" .. rc.fmt(sec, 3)
    end
    return nil
end
