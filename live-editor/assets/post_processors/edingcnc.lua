-- EdingCNC Plasma Post-Processor

post = {
    api_version = 2,
    id = "edingcnc",
    name = "EdingCNC Plasma",
    description = "EdingCNC Plasma with If/Endif guarded G38.2 probing, M22/M23 arc-voltage setpoint, M56 Arc-OK wait, M20/M21 THC, G10 L20 rotary zeroing, and stroke-only G93.",
    file_extension = "nc",
    base_dialect = "edingcnc",
    comment_style = "semicolon_and_parens",
    percent_framing = "none",
    trailing_newline = false,
    max_line_length = 256,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "inverse_time_g93",
    g93_scope = "stroke_only",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    dwell_unit = "seconds",
    z_model = "explicit",
    supports_hardware_kerf = true,
    supports_scribe_g52 = true,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.005,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = true,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M60", "M2"},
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

local function g94_restore_line(ctx)
    return "G94 F" .. fmt_feed(ctx, ctx.settings.feed_rate)
end

local function normalize_g64_tol_mm(raw)
    if raw == nil then
        return 0.0
    end
    return rc.clamp(raw, 0.0, 2.0)
end

local function normalize_arc_ok_port(raw)
    if raw == nil then
        return 1
    end
    return rc.round(rc.clamp(raw, 1, 128))
end

local function normalize_arc_ok_timeout(raw)
    if raw == nil or raw <= 0.0 then
        return 3.0
    end
    return rc.clamp(raw, 0.5, 10.0)
end

local function normalize_post_cut_dwell(raw)
    if raw == nil then
        return 0.20
    end
    return rc.clamp(raw, 0.0, 2.0)
end

local function thc_lock_mcode(s)
    return s.edingcnc_invert_thc_polarity and "M20" or "M21"
end

local function thc_unlock_mcode(s)
    return s.edingcnc_invert_thc_polarity and "M21" or "M20"
end

local function z_origin_offset_mm(stock, s)
    if not s.edingcnc_use_centerline_z_zero then
        return 0.0
    end
    local prof = stock.profile
    if prof == "flat" then
        return 0.0
    elseif prof == "round" then
        return (stock.od or (stock.radius * 2.0)) / 2.0
    else
        return (stock.od_y or stock.od or 50.0) / 2.0
    end
end

local function can_modulate_mid_contour(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    if prof == "round" and (s.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature) then
        return false
    end
    if prof ~= "flat" and prof ~= "round" then
        -- Structural 4-axis profiles (Rect/IBeam/Channel/Angle): 5-rule THC mask locks corners,
        -- rotations, dynamic Z, oblique webs/bevels, small holes, and voids, unlocking only on
        -- long straight constant-A flat faces.
        return true
    end
    return not ((ctx.feat_dynamic_z == true) and (ctx.current_feature_has_contour_z_motion == true))
end

local function emit_edingcnc_surface_probe(ctx, datum_zm)
    local s = ctx.settings
    if ctx.active_feed_is_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 75.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    local switch_offset_mm = s.float_switch_offset_mm or 0.0
    local min_margin = math.max(15.0, math.max(0.0, switch_offset_mm) + 10.0)
    local current_z = ctx.emitted_z or ctx.safe_z
    if (current_z - datum_zm) > (search_dist - min_margin) then
        local approach_z = datum_zm + math.min(15.0, math.max(5.0, s.safe_height or 25.0))
        ctx.emit("G0 Z" .. fmt_u(ctx, approach_z))
        ctx.set_state("emitted_z", approach_z)
        current_z = approach_z
    end
    local effective_search = math.max(search_dist, math.max(0.0, current_z - datum_zm) + min_margin)
    local probe_target_zm = datum_zm - effective_search

    ctx.emit("If [[#5380 == 0] AND [#5397 == 0]]")
    ctx.emit("  G38.2 Z" .. fmt_u(ctx, probe_target_zm) .. " F" .. fmt_feed(ctx, probe_feed))
    ctx.emit("  If [#5067 == 0]")
    ctx.emit('    Errmsg "IHS probe failed to detect stock surface"')
    ctx.emit("  Endif")
    ctx.emit("  G92 Z" .. fmt_u(ctx, datum_zm - switch_offset_mm))
    ctx.emit("Endif")
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", datum_zm)
end

local function modulo_rotary_reset(ctx, safe_z, current_ez, current_g93)
    local s = ctx.settings
    if (s.edingcnc_emit_zero_unwind_mod360 == false) or ctx.is_flat or ctx.use_y_wrap then
        return
    end
    local current_a = ctx.last_a or 0.0
    local mod_deg = current_a % 360.0
    if mod_deg < 0.0 then
        mod_deg = mod_deg + 360.0
    end
    if math.abs(mod_deg) < 1e-3 or math.abs(mod_deg - 360.0) < 1e-3 then
        mod_deg = 0.0
    end
    if math.abs(current_a - mod_deg) <= 1e-3 then
        return
    end

    if ctx.is_rotary_g93 and current_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
    end
    if current_ez == nil or math.abs(current_ez - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    if math.abs(mod_deg) < 1e-3 then
        ctx.emit("G10 L20 P#5220 " .. ctx.rotary_axis_letter .. "0.000")
    else
        ctx.emit("G10 L20 P#5220 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
    end
    ctx.set_state("rotary_g92_offset_delta", current_a - mod_deg)
    ctx.set_state("last_a", mod_deg)
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", safe_z)
end

function on_capabilities(ctx)
    local s = ctx.settings
    return {
        z_origin_offset_mm = z_origin_offset_mm(ctx.stock, s),
        uses_explicit_ihs_for_edge_start = true,
        can_modulate_mid_contour_thc = can_modulate_mid_contour(ctx),
        post_ramp_thc_unlock = "constant_z_first_segment",
        splits_final_cut_segment_before_m5 = true,
        g94_restore_line = g94_restore_line(ctx),
        hardware_kerf_format = "dynamic_diameter",
        cut_z_mode = "surface_plus_cut_with_z_origin",
        allows_intra_body_modulo_rotary_reset = (s.edingcnc_emit_zero_unwind_mod360 ~= false),
        uses_unsigned_intra_body_rotary_modulo = true,
        rotary_zero_work_offset_prefix = "G10 L20 P#5220",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        local g64_tol_mm = normalize_g64_tol_mm(s.edingcnc_g64_tolerance_mm)
        local g64_word = (g64_tol_mm > 1e-6) and ("G64 R" .. fmt_u(ctx, g64_tol_mm)) or "G64"

        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G17 G40 G49 " .. g64_word)
        ctx.emit(g94_restore_line(ctx))
        ctx.emit(thc_lock_mcode(s))
        ctx.emit("M5")
        if not ctx.is_flat then
            if ctx.use_y_wrap then
                ctx.emit(ctx.rotary_zero_line)
            else
                ctx.emit("If [#5150 != 0]")
                ctx.emit('  Errmsg "Disable 4THMILL cylindrical mapping before running XYZA"')
                ctx.emit("Endif")
                ctx.emit("G10 L20 P#5220 " .. ctx.rotary_axis_letter .. "0.000")
            end
        end
        ctx.emit("; SETUP CHECKLIST (EdingCNC):")
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            ctx.emit(";   - Disable 4THMILL (#5150 == 0) before XYZA rotary execution")
        end
        if s.edingcnc_use_centerline_z_zero and (not ctx.is_flat) then
            ctx.emit(";   - Z0 datum = rotary centerline")
        else
            ctx.emit(";   - Z0 datum = stock top surface at pierce")
        end
        ctx.emit(";   - THC polarity: " .. thc_unlock_mcode(s) .. "=THC ON, " .. thc_lock_mcode(s) .. "=THC OFF")
        if s.edingcnc_arc_ok_wait_mode == "m56_input" then
            local port = normalize_arc_ok_port(s.edingcnc_arc_ok_input_port)
            local timeout = normalize_arc_ok_timeout(s.edingcnc_arc_ok_timeout_sec)
            ctx.emit(";   - Verify Arc-OK input M56 P" .. tostring(port) .. " L1 (timeout " .. rc.fmt(timeout, 1) .. "s)")
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        local active_g93 = ctx.active_feed_is_g93 == true
        if active_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
            active_g93 = false
        end
        ctx.emit(thc_lock_mcode(s))
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        modulo_rotary_reset(ctx, ctx.safe_z, ctx.safe_z, active_g93)
        if ctx.pause_at_program_end then
            ctx.emit("M0 ; pause")
        end
        ctx.emit("G92.1")
        ctx.emit(s.edingcnc_use_m60_program_end and "M60" or "M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "between" then
        modulo_rotary_reset(ctx, ctx.safe_z, ctx.emitted_z, ctx.active_feed_is_g93 == true)
        return {}
    elseif p == "post_wrap" then
        modulo_rotary_reset(ctx, ctx.safe_z, ctx.emitted_z, ctx.active_feed_is_g93 == true)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local z_origin = z_origin_offset_mm(ctx.stock, s)
        local datum_zm = z_origin + ctx.pierce_surface_z
        emit_edingcnc_surface_probe(ctx, datum_zm)

        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local pierce_z = z_origin + (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, pierce_z))
        ctx.set_state("emitted_z", pierce_z)
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        if (not ctx.is_plasma_mark) and (not s.use_controller_material_table) and s.edingcnc_voltage_mcode ~= "off" then
            local arc_volts = ctx.arc_volts or 0.0
            if arc_volts > 0 then
                local v_mcode = (s.edingcnc_voltage_mcode == "m23") and "M23" or "M22"
                ctx.emit(v_mcode .. " Q" .. rc.fmt(arc_volts, 0))
            end
        end

        ctx.emit(thc_lock_mcode(s) .. " ; Lock THC")
        ctx.emit("M3")

        if s.edingcnc_arc_ok_wait_mode == "m56_input" then
            local port = normalize_arc_ok_port(s.edingcnc_arc_ok_input_port)
            local timeout = normalize_arc_ok_timeout(s.edingcnc_arc_ok_timeout_sec)
            ctx.emit("If [[#5380 == 0] AND [#5397 == 0]]")
            ctx.emit("  M56 P" .. tostring(port) .. " L1 Q" .. rc.fmt(timeout, 3))
            ctx.emit("  If [#5399 == -1]")
            ctx.emit("    M5")
            ctx.emit('    Errmsg "Arc OK timeout"')
            ctx.emit("  Endif")
            ctx.emit("Endif")
        end

        if ctx.effective_dwell_sec > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, ctx.effective_dwell_sec), 3))
        end
        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, z_origin + ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
        end
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
        else
            ctx.set_state("active_feed_is_g93", false)
        end
        return { initial_thc_locked = true }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local s = ctx.settings
        local locked = ctx.thc_locked == true
        if not locked then
            ctx.emit(thc_lock_mcode(s) .. " ; Lock THC")
            locked = true
        end
        ctx.emit("M5")
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        local dwell_sec = normalize_post_cut_dwell(s.edingcnc_post_cut_dwell_sec)
        if dwell_sec > 1e-6 then
            ctx.emit("G4 P" .. rc.fmt(dwell_sec, 3))
        end
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        local reason = ctx.reason or "Lock"
        ctx.emit(thc_lock_mcode(ctx.settings) .. " ; Lock THC (" .. reason .. ")")
        return {}
    elseif p == "unlock" then
        ctx.emit(thc_unlock_mcode(ctx.settings) .. " ; Unlock THC")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        local z_origin = z_origin_offset_mm(ctx.stock, s)
        local datum_zm = z_origin + ctx.target_z
        ctx.emit(thc_lock_mcode(s) .. " ; Lock THC (center spot)")
        emit_edingcnc_surface_probe(ctx, datum_zm)
        ctx.emit("G0 Z" .. fmt_u(ctx, datum_zm + ctx.standoff_mm))
        ctx.emit("M3")
        if s.edingcnc_arc_ok_wait_mode == "m56_input" then
            local port = normalize_arc_ok_port(s.edingcnc_arc_ok_input_port)
            local timeout = normalize_arc_ok_timeout(s.edingcnc_arc_ok_timeout_sec)
            ctx.emit("If [[#5380 == 0] AND [#5397 == 0]]")
            ctx.emit("  M56 P" .. tostring(port) .. " L1 Q" .. rc.fmt(timeout, 3))
            ctx.emit("  If [#5399 == -1]")
            ctx.emit("    M5")
            ctx.emit('    Errmsg "Arc OK timeout"')
            ctx.emit("  Endif")
            ctx.emit("Endif")
        end
        if ctx.spot_sec > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, ctx.spot_sec), 3))
        end
        ctx.emit("M5")
        if ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        local z_origin = z_origin_offset_mm(ctx.stock, ctx.settings)
        emit_edingcnc_surface_probe(ctx, z_origin + (ctx.entry_surface_zm or 0.0))
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit(ctx.settings.scribe_mcode_on .. " ; Pneumatic Scribe ON")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit(ctx.settings.scribe_mcode_off .. " ; Pneumatic Scribe OFF")
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "hardware_kerf" then
        if ctx.mode == "none" or (ctx.kerf_diameter_mm or 0.0) <= 0.0 then
            return {}
        end
        local g_code = (ctx.mode == "g41") and "G41.1" or "G42.1"
        return { g_code, "D" .. fmt_u(ctx, ctx.kerf_diameter_mm) }
    end
    return nil
end
