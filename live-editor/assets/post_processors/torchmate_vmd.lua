-- Lincoln Electric Torchmate VMD (Accumove MVC) Plasma Post-Processor

post = {
    api_version = 2,
    id = "torchmate_vmd",
    name = "Lincoln Electric Torchmate VMD",
    description = "Lincoln Electric Torchmate VMD (Accumove MVC) with apostrophe comments, G70/G71 units, M64/M65 tool down/up plasma and plate marker control, G04 D<ms> dwells, explicit G00/G01/G02/G03 per block, and 3-axis Y-wrap concentric round rotary.",
    file_extension = "gm",
    base_dialect = "torchmate_vmd",
    comment_style = "apostrophe",
    percent_framing = "none",
    trailing_newline = false,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "modal_g94",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = true,
    dwell_unit = "milliseconds",
    z_model = "controller",
    supports_hardware_kerf = false,
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = true,
    emits_explicit_motion_code_per_line = true,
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
    dwell_param_word = "D",
    program_end_codes = {"M02", "M2"},
    options = {
        {
            key = "emit_tool_change_m06",
            label = "Emit Tool Change (M06 T1 / T2)",
            description = "Emit M06 T1 for plasma torch and M06 T2 for pneumatic plate marker.",
            type = "bool",
            default = true,
        },
        {
            key = "emit_g40_cancel_comp",
            label = "Emit G40 in Preamble",
            description = "Emit G40 cutter compensation cancel in the program preamble.",
            type = "bool",
            default = false,
        },
        {
            key = "return_to_zero_at_end",
            label = "Return to X0 Y0 at End",
            description = "Emit G00 X0 Y0 before M02 program end.",
            type = "bool",
            default = false,
        },
        {
            key = "plate_marker_offset_mode",
            label = "Plate Marker XY Offset Mode",
            description = "Let VMD Tool Library (T2) apply the plate marker offset, or bake the XY offset directly into G-code coordinates.",
            type = "enum",
            default = "vmd_tool_library",
            choices = {
                { value = "vmd_tool_library", label = "VMD Tool Library (T2)" },
                { value = "bake_xy_offset", label = "Bake XY Offset into G-Code" },
            },
        },
        {
            key = "center_spot_tool",
            label = "Center Spot Tool",
            description = "Select Plate Marker (T2) or Plasma Torch (T1) for center-spot punch/dimple operations.",
            type = "enum",
            default = "plate_marker_t2",
            choices = {
                { value = "plate_marker_t2", label = "Plate Marker (T2)" },
                { value = "plasma_t1", label = "Plasma Torch (T1)" },
            },
        },
        {
            key = "center_spot_dwell_ms",
            label = "Center Spot Dwell",
            description = "Tool-down dwell duration for center-spot operations (emitted as G04 D<ms>).",
            type = "int",
            default = 150,
            min = 10,
            max = 2000,
            unit = "ms",
        },
    },
}

local function fmt_u(ctx, val_mm)
    return rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
end

function on_validate(ctx)
    local profile = ctx.stock.profile
    if ctx.has_3d_ramp == true or ctx.feature_requires_dynamic_z == true then
        return "Lincoln Electric Torchmate VMD (Accumove MVC) locks out Z motion whenever M64 is present and does not support 3D dynamic-Z ramps or 4th-axis A/G93 tracking. Disable 3D Ramp Lead-In to cut on Torchmate VMD."
    end
    if profile == "flat" then
        return nil
    elseif profile == "round" then
        if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
            return "Lincoln Electric Torchmate VMD (Accumove MVC) locks out Z motion whenever M64 is present and lacks 4th-axis A/G93. Eccentric round-tube bevels are unsupported; use concentric round tube Y-wrap only."
        end
        return nil
    else
        return "Lincoln Electric Torchmate VMD (Accumove MVC) locks out Z motion whenever M64 is present and lacks 4th-axis A/G93. "
            .. (ctx.stock.profile_display_name or profile)
            .. " requires 4-axis A rotary + dynamic Z tracking and cannot run on Torchmate VMD."
    end
end

function on_capabilities(ctx)
    local opts = ctx.options or {}
    return {
        sim_z_model = "PIERCE_DELTA",
        should_omit_safe_z_retract = true,
        can_modulate_mid_contour_thc = false,
        cut_z_mode = "none",
        uses_explicit_ihs_for_edge_start = false,
        bakes_scribe_xy_offset = (opts.plate_marker_offset_mode == "bake_xy_offset"),
        routes_coaxial_scribe_to_pneumatic_marker = true,
        routes_center_spot_to_pneumatic_marker = ((opts.center_spot_tool or "plate_marker_t2") ~= "plasma_t1"),
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local opts = ctx.options or {}
        -- Torchmate VMD / Accumove MVC uses G70 (inches) and G71 (mm) — NEVER G20/G21.
        ctx.emit(ctx.is_imperial and "G70" or "G71")
        ctx.emit("G90")
        if opts.emit_g40_cancel_comp == true then
            ctx.emit("G40")
        end
        if (opts.emit_tool_change_m06 ~= false) and (ctx.program_has_plasma_cut == true) then
            ctx.emit("M06 T1")
            ctx.set_state("active_tool", 1)
        end
        return {}
    elseif p == "footer" then
        local opts = ctx.options or {}
        if opts.return_to_zero_at_end == true then
            local zero_str = fmt_u(ctx, 0.0)
            ctx.emit("G00 X" .. zero_str .. " Y" .. zero_str)
        end
        if ctx.pause_at_program_end then
            ctx.emit("M0 ' pause")
        end
        ctx.emit("M02")
        return {}
    end
    return nil
end

function on_feature(ctx)
    local p = ctx.phase
    if p == "ensure_plasma_tool" then
        local opts = ctx.options or {}
        if (opts.emit_tool_change_m06 ~= false) and ((ctx.active_tool or 0) ~= 1) then
            ctx.emit("M06 T1")
            ctx.set_state("active_tool", 1)
        end
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local opts = ctx.options or {}
        if (opts.emit_tool_change_m06 ~= false) and ((ctx.active_tool or 0) ~= 1) then
            ctx.emit("M06 T1")
            ctx.set_state("active_tool", 1)
        end
        ctx.emit("M64")
        ctx.set_state("invalidate_modal", true)
        return { initial_thc_locked = true }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        ctx.emit("M65")
        ctx.set_state("invalidate_modal", true)
        return { thc_locked = true }
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "pneumatic_select" then
        local opts = ctx.options or {}
        if (opts.emit_tool_change_m06 ~= false) and ((ctx.active_tool or 0) ~= 2) then
            ctx.emit("M06 T2")
            ctx.set_state("active_tool", 2)
        end
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M64")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M65")
        return {}
    elseif p == "pneumatic_restore" then
        local opts = ctx.options or {}
        if (opts.emit_tool_change_m06 ~= false) and ((ctx.active_tool or 0) ~= 1) then
            ctx.emit("M06 T1")
            ctx.set_state("active_tool", 1)
        end
        return {}
    elseif p == "center_spot" then
        local opts = ctx.options or {}
        local use_t2 = ((opts.center_spot_tool or "plate_marker_t2") ~= "plasma_t1")
        local target_tool = use_t2 and 2 or 1
        if (opts.emit_tool_change_m06 ~= false) and ((ctx.active_tool or 0) ~= target_tool) then
            ctx.emit("M06 T" .. tostring(target_tool))
            ctx.set_state("active_tool", target_tool)
        end
        local dwell_ms = math.floor(rc.round(rc.clamp(opts.center_spot_dwell_ms or 150, 10, 2000)))
        ctx.emit("M64")
        ctx.emit("G04 D" .. tostring(dwell_ms))
        ctx.emit("M65")
        if use_t2 and (opts.emit_tool_change_m06 ~= false) and (ctx.program_has_plasma_cut == true) then
            ctx.emit("M06 T1")
            ctx.set_state("active_tool", 1)
        end
        ctx.set_state("invalidate_modal", true)
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "dwell" then
        local ms = math.max(1, math.floor(rc.round((ctx.seconds or 0.15) * 1000.0)))
        return "G04 D" .. tostring(ms)
    end
    return nil
end
