-- Starfire SF-2100C / Fangling F2100B Industrial EIA Plasma Post-Processor

post = {
    api_version = 2,
    id = "starfire_fangling",
    name = "Starfire SF-2100C / Fangling F2100B (EIA)",
    description = "Starfire SF-2100C and Fangling F2100B 2-axis XY plasma post-processor with zero-drift quantized G91 incremental default (opt G90), G21/G20 units, G92 X0 Y0, zero-padded G00/G01/G02/G03/M07/M08/M02, 180 deg arc splitting (opt G01 linearization), optional bare-EIA comment suppression, and concentric round Y-wrap.",
    file_extension = "txt",
    base_dialect = "starfire_fangling",
    comment_style = "parens",
    percent_framing = "none",
    trailing_newline = true,
    max_line_length = 80,
    strip_realtime_chars = false,
    uppercase_ascii_comments = true,
    preserve_coord_lines_over_max = true,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "modal_g94",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = true,
    forces_modal_g94_only = true,
    zero_pad_motion_codes = true,
    coordinate_mode = "incremental",
    allow_native_arcs = true,
    max_arc_sweep_deg = 180.0,
    emit_comments = true,
    emit_feedrate = true,
    emit_line_numbers = false,
    dwell_unit = "centiseconds",
    z_model = "controller",
    supports_hardware_kerf = false,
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
    dwell_param_word = "P",
    program_end_codes = {"M02", "M2"},
    options = {
        {
            key = "coordinate_mode",
            label = "Coordinate Mode (G91 / G90)",
            description = "Emit zero-drift quantized G91 incremental coordinates (default for Starfire/Fangling) or G90 absolute coordinates.",
            type = "enum",
            default = "incremental",
            choices = {
                { value = "incremental", label = "G91 Incremental (Default)" },
                { value = "absolute", label = "G90 Absolute" },
            },
        },
        {
            key = "arc_output_mode",
            label = "Arc Output Mode",
            description = "Split 360 deg circles into two 180 deg G02/G03 semicircles (default) or linearize all arcs into G01 chords.",
            type = "enum",
            default = "arcs_180",
            choices = {
                { value = "arcs_180", label = "180 deg G02/G03 Arcs (Default)" },
                { value = "linearize_g01", label = "Linearize All Arcs to G01" },
            },
        },
        {
            key = "emit_comments",
            label = "Emit (...) Comments",
            description = "Emit 7-bit uppercase ASCII comments (disable for bare-EIA firmware that rejects parentheses).",
            type = "bool",
            default = true,
        },
        {
            key = "dwell_mode",
            label = "Pierce Dwell (G04) Mode",
            description = "Omit G04 so controller console owns pierce delay (default), or emit Starfire G04 L<sec> or Fangling G04 P<centisec>.",
            type = "enum",
            default = "omit",
            choices = {
                { value = "omit", label = "Omit (Console Owns Pierce Delay)" },
                { value = "starfire_l_sec", label = "Starfire G04 L<sec>" },
                { value = "fangling_p_cs", label = "Fangling G04 P<centisec>" },
            },
        },
        {
            key = "thc_mcode_mode",
            label = "THC Lock M-Code Mode",
            description = "Let controller console/anti-dive manage THC (default), or emit M38/M39 THC disable/enable.",
            type = "enum",
            default = "none",
            choices = {
                { value = "none", label = "Console Managed (Default)" },
                { value = "m38_m39", label = "M38 Disable / M39 Enable" },
            },
        },
        {
            key = "scribe_mcode_mode",
            label = "Scribe / Marker M-Codes",
            description = "Select Fangling M09/M10 (default) or Starfire M32/M33 pneumatic marker M-codes (XY offset baked into G-code).",
            type = "enum",
            default = "fangling_m09_m10",
            choices = {
                { value = "fangling_m09_m10", label = "Fangling M09 / M10" },
                { value = "starfire_m32_m33", label = "Starfire M32 / M33" },
            },
        },
        {
            key = "emit_feedrate",
            label = "Emit Feedrate (F) Words",
            description = "Include F cut-speed words in G-code (disable if front-panel speed owns feedrate).",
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

local function format_sf_dwell(opts, seconds)
    local mode = opts.dwell_mode or "omit"
    if mode == "omit" or seconds == nil or seconds <= 0.0 then
        return nil
    elseif mode == "starfire_l_sec" then
        return "G04 L" .. rc.fmt(math.max(0.05, seconds), 2)
    else
        local cs = math.max(1, math.floor(rc.round(seconds * 100.0)))
        return "G04 P" .. tostring(cs)
    end
end

function on_validate(ctx)
    local profile = ctx.stock.profile
    if ctx.has_3d_ramp == true or ctx.feature_requires_dynamic_z == true then
        return "Starfire SF-2100C / Fangling F2100B is a strictly 2-axis XY controller (controller-owned Z/THC) and does not support 3D dynamic-Z ramps or 4-axis Z tracking. Disable 3D Ramp Lead-In to cut on Starfire/Fangling."
    end
    if profile == "flat" then
        return nil
    elseif profile == "round" then
        if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
            return "Starfire SF-2100C / Fangling F2100B supports Flat Sheet and Concentric Round Tube Y-wrap only. Eccentric round-tube bevels require 4-axis A + dynamic Z tracking."
        end
        return nil
    else
        return "Starfire SF-2100C / Fangling F2100B supports Flat Sheet and Concentric Round Tube Y-wrap only. "
            .. (ctx.stock.profile_display_name or profile)
            .. " requires 4-axis A rotary + dynamic Z tracking and cannot run on Starfire/Fangling."
    end
end

function on_capabilities(ctx)
    local opts = ctx.options or {}
    local coord_mode = (opts.coordinate_mode == "absolute") and "absolute" or "incremental"
    local thc_m38 = (opts.thc_mcode_mode == "m38_m39") and (ctx.settings and ctx.settings.enable_dynamic_thc == true)
    return {
        sim_z_model = "CONTROLLER",
        cut_z_mode = "none",
        should_omit_safe_z_retract = true,
        can_modulate_mid_contour_thc = thc_m38,
        uses_explicit_ihs_for_edge_start = false,
        bakes_scribe_xy_offset = true,
        routes_coaxial_scribe_to_pneumatic_marker = true,
        coordinate_mode = coord_mode,
        allow_native_arcs = (opts.arc_output_mode ~= "linearize_g01"),
        max_arc_sweep_deg = 180.0,
        emit_comments = (opts.emit_comments ~= false),
        emit_feedrate = (opts.emit_feedrate ~= false),
        emit_line_numbers = (opts.emit_line_numbers == true),
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local opts = ctx.options or {}
        -- Starfire / Fangling strictly use G21 (mm) / G20 (in) — NEVER G70/G71.
        ctx.emit(ctx.is_imperial and "G20" or "G21")
        ctx.emit((opts.coordinate_mode == "absolute") and "G90" or "G91")
        if not ctx.suppress_preamble_g92_xy then
            ctx.emit("G92 X0 Y0")
        end
        ctx.emit("G40")
        return {}
    elseif p == "footer" then
        if ctx.pause_at_program_end then
            ctx.emit("M00")
        end
        ctx.emit("M02")
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local opts = ctx.options or {}
        local thc_m38 = (opts.thc_mcode_mode == "m38_m39") and (ctx.settings.enable_dynamic_thc == true)
        local lock_now = thc_m38 and (ctx.initial_thc_locked == true) and (ctx.is_plasma_mark ~= true)
        if lock_now then
            ctx.emit("M38")
        end
        ctx.emit("M07")
        local dw = format_sf_dwell(opts, ctx.effective_dwell_sec)
        if dw ~= nil then
            ctx.emit(dw)
        end
        ctx.set_state("invalidate_modal", true)
        return { initial_thc_locked = lock_now }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local opts = ctx.options or {}
        if (opts.thc_mcode_mode == "m38_m39") and (ctx.thc_locked == true) then
            ctx.emit("M39")
        end
        ctx.emit("M08")
        ctx.set_state("invalidate_modal", true)
        return { thc_locked = false }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        local opts = ctx.options or {}
        if opts.thc_mcode_mode == "m38_m39" then
            ctx.emit("M38")
        end
        return {}
    elseif p == "unlock" then
        local opts = ctx.options or {}
        if opts.thc_mcode_mode == "m38_m39" then
            ctx.emit("M39")
        end
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "pneumatic_on" then
        local opts = ctx.options or {}
        if opts.scribe_mcode_mode == "starfire_m32_m33" then
            ctx.emit("M32")
        else
            ctx.emit("M09")
        end
        return {}
    elseif p == "pneumatic_off" then
        local opts = ctx.options or {}
        if opts.scribe_mcode_mode == "starfire_m32_m33" then
            ctx.emit("M33")
        else
            ctx.emit("M10")
        end
        return {}
    elseif p == "center_spot" then
        local opts = ctx.options or {}
        ctx.emit("M07")
        local dw = format_sf_dwell(opts, math.max(0.05, ctx.spot_sec or 0.15))
        if dw ~= nil then
            ctx.emit(dw)
        end
        ctx.emit("M08")
        ctx.set_state("invalidate_modal", true)
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "dwell" then
        local opts = ctx.options or {}
        local dw = format_sf_dwell(opts, ctx.seconds or 0.15)
        return dw or ""
    end
    return nil
end
