-- CandCNC CommandCNC (LinuxCNC + DTHC IV / V) Plasma Post-Processor

post = {
    api_version = 2,
    id = "candcnc_commandcnc",
    name = "CandCNC CommandCNC",
    description = "CandCNC CommandCNC (LinuxCNC + DTHC IV/V) with M68 E0 Q### DCC cut-chart presets, o<touchoff> call or explicit G38.2/#5063/G10 L20 IHS, M3 S100 plasma fire, M67/M68 E0 Q10/Q20 DTHC control, G41.1/G42.1 hardware kerf, and G93 inverse-time rotary motion.",
    file_extension = "ngc",
    base_dialect = "candcnc_commandcnc",
    comment_style = "semicolon_and_parens",
    percent_framing = "none",
    trailing_newline = true,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "inverse_time_g93",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    dwell_unit = "seconds",
    z_model = "explicit",
    supports_hardware_kerf = true,
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = true,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = false,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M2", "M02"},
    options = {
        {
            key = "ihs_mode",
            label = "IHS Touch-Off Mode",
            description = "Use CommandCNC o<touchoff> call subroutine on 2D flat jobs, or explicit G38.2 / #5063 / G10 L20 probing everywhere.",
            type = "enum",
            default = "touchoff_sub",
            choices = {
                { value = "touchoff_sub", label = "o<touchoff> call (2D Flat)" },
                { value = "explicit_g38", label = "Explicit G38.2 / G10 L20" },
            },
        },
        {
            key = "emit_dcc_presets",
            label = "Emit DTHC DCC Presets",
            description = "Emit M68 E0 Q### cut-chart presets (Global DTHC, Preset Volts, DTHC Delay, optional Amps/Air/Tuning) in the preamble.",
            type = "bool",
            default = true,
        },
        {
            key = "dthc_delay_sec",
            label = "DTHC Delay",
            description = "CommandCNC DTHC activation delay after arc transfer (emitted as M68 E0 Q500..Q599).",
            type = "float",
            default = 1.0,
            min = 0.0,
            max = 9.9,
            step = 0.1,
            unit = "s",
        },
        {
            key = "emit_preset_amps",
            label = "Emit Preset Amps (RS485)",
            description = "Emit M68 E0 Q4### amperage preset for RS485-connected plasma supplies.",
            type = "bool",
            default = false,
        },
        {
            key = "preset_air_psi",
            label = "Preset Air Pressure",
            description = "Optional RS485 air pressure preset emitted as M68 E0 Q8### when >= 30 PSI (0 = disabled).",
            type = "int",
            default = 0,
            min = 0,
            max = 120,
            unit = "PSI",
        },
        {
            key = "dthc_tuning_level",
            label = "DTHC Tuning Level",
            description = "Optional DTHC response tuning profile emitted as M68 E0 Q711..Q715 (0 = disabled).",
            type = "int",
            default = 0,
            min = 0,
            max = 5,
        },
        {
            key = "use_centerline_z_datum",
            label = "Centerline Z Datum (Rotary HSS/Open)",
            description = "Shift Z0 to the rotary centerline on rectangular HSS and open profiles instead of top-of-stock Z0.",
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

local function z_origin_offset_mm(stock, opts)
    if not (opts and opts.use_centerline_z_datum == true) then
        return 0.0
    end
    local prof = stock.profile
    if prof == "flat" or prof == "round" then
        return 0.0
    end
    return (stock.od_y or stock.od or 50.0) / 2.0
end

local function should_use_touchoff_sub(ctx)
    local opts = ctx.options or {}
    return (ctx.is_flat == true)
        and (not (ctx.program_requires_dynamic_z == true))
        and (not (ctx.feat_dynamic_z == true))
        and (not (ctx.has_edge_start_move == true))
        and (not (opts.use_centerline_z_datum == true))
        and ((opts.ihs_mode or "touchoff_sub") == "touchoff_sub")
end

local function emit_explicit_g38_probe(ctx, surface_z)
    local s = ctx.settings
    local opts = ctx.options or {}
    if ctx.active_feed_is_g93 or ctx.is_rotary_g93 then
        ctx.emit("G94")
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 50.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    local settle_feed = math.min(300.0, probe_feed)
    local z_origin = z_origin_offset_mm(ctx.stock, opts)
    local float_offset = math.max(
        0.0,
        s.effective_float_switch_offset_mm
            or (math.max(0.0, s.float_switch_offset_mm or 0.0) + math.max(0.0, s.ihs_springback_mm or 0.0))
    )
    local start_z = ctx.emitted_z or ctx.safe_z or 25.0
    local drop_to_surf = math.max(0.0, start_z - (z_origin + surface_z))
    local req_stroke = math.max(search_dist, drop_to_surf + math.max(15.0, float_offset + 10.0))

    ctx.emit("G91")
    ctx.emit("G38.2 Z-" .. fmt_u(ctx, req_stroke) .. " F" .. fmt_feed(ctx, probe_feed))
    ctx.emit("G90")
    ctx.emit("G1 Z#5063 F" .. fmt_feed(ctx, settle_feed))
    ctx.emit("G10 L20 P0 Z" .. fmt_u(ctx, z_origin + surface_z - float_offset))
end

local function rotary_unwind_and_rezero(ctx, safe_z)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.active_feed_is_g93 then
        ctx.emit("G94")
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local ez = ctx.emitted_z
    if ez == nil or math.abs(ez - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    local current_a = ctx.last_a or 0.0
    if math.abs(current_a) < 360.0 then
        return
    end
    local nearest_rev_deg = rc.round(current_a / 360.0) * 360.0
    if math.abs(current_a - nearest_rev_deg) > 1e-3 then
        ctx.emit("G0 " .. ctx.rotary_axis_letter .. fmt_deg(nearest_rev_deg))
    end
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. "0.000")
    ctx.set_state("rotary_g92_offset_delta", nearest_rev_deg)
    ctx.set_state("last_a", 0.0)
    ctx.last_a = 0.0
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", safe_z)
end

function on_capabilities(ctx)
    local opts = ctx.options or {}
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    return {
        z_origin_offset_mm = z_origin_offset_mm(ctx.stock, opts),
        sim_z_model = "EXPLICIT",
        should_omit_safe_z_retract = false,
        can_modulate_mid_contour_thc = (not feat_dyn_z) or is_structural_4d,
        post_ramp_thc_unlock = "constant_z_first_segment",
        cut_z_mode = "surface_plus_cut_with_z_origin",
        uses_explicit_ihs_for_edge_start = true,
        hardware_kerf_format = "dynamic_diameter",
        forbids_synced_io_during_hardware_kerf = true,
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local opts = ctx.options or {}
        local is_rotary_or_ramp = (not ctx.is_flat) or (ctx.program_requires_dynamic_z == true)
        local g64_filter
        if is_rotary_or_ramp then
            g64_filter = ctx.is_imperial and "G64 P0.010 Q0.002" or "G64 P0.25 Q0.05"
        else
            g64_filter = ctx.is_imperial and "G64 P0.004 Q0.001" or "G64 P0.1 Q0.02"
        end
        ctx.emit(ctx.unit_word .. " G17 G40 G49 " .. g64_filter .. " G80 G90 G91.1 G92.1 G94")

        if opts.emit_dcc_presets ~= false then
            if ctx.program_has_plasma_cut == false then
                ctx.emit("M68 E0 Q999 (Global DTHC OFF - Non-Plasma)")
                ctx.emit("G4 P0.1")
            else
                ctx.emit("M68 E0 Q900 (Global DTHC ON)")
                ctx.emit("G4 P0.1")

                local volts = ctx.arc_volts or 0.0
                if volts > 0.0 then
                    local v_int = math.floor(rc.round(volts))
                    ctx.emit("M68 E0 Q3" .. tostring(v_int) .. " (Preset Volts " .. tostring(v_int) .. "V)")
                    ctx.emit("G4 P0.1")
                end

                local delay_sec = rc.clamp(opts.dthc_delay_sec or 1.0, 0.0, 9.9)
                local delay_code = 500 + math.floor(rc.round(delay_sec * 10.0))
                ctx.emit("M68 E0 Q" .. tostring(delay_code) .. " (DTHC Delay " .. rc.fmt(delay_sec, 1) .. "s)")
                ctx.emit("G4 P0.1")

                if opts.emit_preset_amps == true then
                    local amps = ctx.amps or 0.0
                    if amps > 0.0 then
                        local a_int = math.floor(rc.round(amps))
                        ctx.emit("M68 E0 Q4" .. tostring(a_int) .. " (Preset Amps " .. tostring(a_int) .. "A)")
                        ctx.emit("G4 P0.1")
                    end
                end

                local air_psi = math.floor(rc.round(opts.preset_air_psi or 0))
                if air_psi >= 30 then
                    ctx.emit("M68 E0 Q8" .. tostring(air_psi) .. " (Preset Air " .. tostring(air_psi) .. " PSI)")
                    ctx.emit("G4 P0.1")
                end

                local tune_lvl = math.floor(rc.round(opts.dthc_tuning_level or 0))
                if tune_lvl >= 1 and tune_lvl <= 5 then
                    ctx.emit("M68 E0 Q71" .. tostring(tune_lvl) .. " (DTHC Tuning Level " .. tostring(tune_lvl) .. ")")
                    ctx.emit("G4 P0.1")
                end

                ctx.emit("M68 E0 Q10 (DTHC OFF)")
                ctx.emit("G4 P0.1")
            end
        end

        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        if ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            rotary_unwind_and_rezero(ctx, ctx.safe_z)
        elseif ctx.emitted_z == nil or math.abs(ctx.emitted_z - ctx.safe_z) > 1e-4 then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        if ctx.pause_at_program_end then
            ctx.emit("M0 (pause)")
        end
        ctx.emit("M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "between" then
        if ctx.is_flat or ctx.use_y_wrap then
            return {}
        end
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("G4 P0.1")
        rotary_unwind_and_rezero(ctx, ctx.safe_z)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local opts = ctx.options or {}
        local z_origin = z_origin_offset_mm(ctx.stock, opts)

        if should_use_touchoff_sub(ctx) then
            ctx.emit("o<touchoff> call")
        else
            emit_explicit_g38_probe(ctx, ctx.pierce_surface_z)
        end

        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local fire_z = z_origin + (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
        ctx.set_state("emitted_z", fire_z)

        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("M3 S100")

        if ctx.effective_dwell_sec > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, ctx.effective_dwell_sec), 3))
        end

        local preserved_z = fire_z
        if ctx.should_emit_vertical_plunge then
            local cut_z = z_origin + ctx.entry_z + s.cut_height
            ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            preserved_z = cut_z
        end

        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
        else
            ctx.set_state("active_feed_is_g93", false)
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
        local locked = (ctx.thc_locked == true)
        if not locked then
            ctx.emit("M68 E0 Q10 (DTHC OFF)")
            locked = true
        end
        ctx.emit("M5")
        if ctx.is_hardware_kerf_active then
            ctx.emit("G40")
            ctx.set_state("is_hardware_kerf_active", false)
        end
        if ctx.is_rotary_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("M67 E0 Q10 (DTHC OFF)")
        return {}
    elseif p == "unlock" then
        ctx.emit("M67 E0 Q20 (DTHC ON)")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local opts = ctx.options or {}
        local z_origin = z_origin_offset_mm(ctx.stock, opts)
        if ctx.active_feed_is_g93 or ctx.is_rotary_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        if should_use_touchoff_sub(ctx) then
            ctx.emit("o<touchoff> call")
        else
            emit_explicit_g38_probe(ctx, ctx.target_z)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, z_origin + ctx.target_z + ctx.standoff_mm))
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("M3 S100")
        ctx.emit("G4 P" .. rc.fmt(math.max(0.01, ctx.spot_sec), 3))
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "coaxial_preamble" then
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("G4 P0.1")
        return {}
    elseif p == "coaxial_touch_off" then
        emit_explicit_g38_probe(ctx, ctx.entry_surface_zm or 0.0)
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("G4 P0.1")
        ctx.emit(ctx.settings.scribe_mcode_on .. " (SCRIBE ON)")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M68 E0 Q10 (DTHC OFF)")
        ctx.emit("G4 P0.1")
        ctx.emit(ctx.settings.scribe_mcode_off .. " (SCRIBE OFF)")
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "hardware_kerf" then
        local gcode = (ctx.mode == "g41") and "G41.1" or "G42.1"
        return { gcode, "D" .. fmt_u(ctx, ctx.kerf_diameter_mm or 0.0) }
    end
    return nil
end
