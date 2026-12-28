-- PlanetCNC TNG Plasma Post-Processor

post = {
    api_version = 2,
    id = "planetcnc",
    name = "PlanetCNC TNG Plasma",
    description = "PlanetCNC TNG Plasma with G38.2 AL-clear probing, M54 P0/P1 Q R1 THC lookahead, centerline HSS datum, G41.1/G42.1 dynamic kerf, and stroke-only G93.",
    file_extension = "nc",
    base_dialect = "planetcnc",
    comment_style = "semicolon_and_parens",
    percent_framing = "none",
    trailing_newline = false,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = true,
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
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G04",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M02", "M2"},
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

local function z_origin_offset_mm(stock, s)
    if not s.planetcnc_use_centerline_hss_datum then
        return 0.0
    end
    local prof = stock.profile
    if prof == "flat" or prof == "round" then
        return 0.0
    end
    return (stock.od_y or stock.od or 50.0) / 2.0
end

local function is_4d_z_tracked(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    if prof ~= "flat" and prof ~= "round" then
        return true
    end
    if prof == "round" and (s.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature) then
        return true
    end
    return (ctx.feat_dynamic_z == true) and (ctx.current_feature_has_contour_z_motion == true)
end

local function modulo_rotary_reset(ctx, safe_z, after_g92_cancel)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    local active_g93 = ctx.active_feed_is_g93 == true
    if ctx.is_rotary_g93 and active_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
    end
    local ez = ctx.emitted_z
    if ez == nil or math.abs(ez - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    local base_a = ctx.last_a or 0.0
    local current_a = base_a + (after_g92_cancel and (ctx.rotary_g92_offset_deg or 0.0) or 0.0)
    local mod_deg = current_a % 360.0
    if mod_deg < 0.0 then
        mod_deg = mod_deg + 360.0
    end
    if math.abs(mod_deg) < 1e-4 or math.abs(mod_deg - 360.0) < 1e-4 then
        mod_deg = 0.0
    end
    if math.abs(current_a - mod_deg) > 1e-3 then
        ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
        if after_g92_cancel then
            ctx.set_state("rotary_g92_offset_deg", current_a - mod_deg)
        else
            ctx.set_state("rotary_g92_offset_delta", current_a - mod_deg)
        end
        ctx.set_state("last_a", mod_deg)
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", safe_z)
    end
end

local function emit_planetcnc_surface_probe(ctx, datum_zm, has_approach)
    local s = ctx.settings
    if ctx.active_feed_is_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
    end
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 75.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    if has_approach then
        local approach_z = datum_zm + math.min(search_dist * 0.4, 15.0)
        local cur_z = ctx.emitted_z or ctx.safe_z
        if cur_z > approach_z + 1e-4 then
            ctx.emit("G0 Z" .. fmt_u(ctx, approach_z))
            ctx.set_state("emitted_z", approach_z)
        end
    end
    local probe_target_zm = datum_zm - search_dist
    ctx.emit("G38.2 Z" .. fmt_u(ctx, probe_target_zm) .. " F" .. fmt_feed(ctx, probe_feed))

    local switch_offset = math.max(0.0, s.float_switch_offset_mm or 0.0)
    if s.planetcnc_use_two_stage_probe then
        local slow_feed = rc.clamp(s.planetcnc_two_stage_probe_slow_feed_mm_min or 100.0, 20.0, 500.0)
        local stage1_backoff = switch_offset > 1e-6 and switch_offset or 2.0
        local stage2_search = stage1_backoff + 2.0
        ctx.emit("G91 G01 Z" .. fmt_u(ctx, stage1_backoff) .. " F" .. fmt_feed(ctx, probe_feed))
        ctx.emit("G38.2 Z-" .. fmt_u(ctx, stage2_search) .. " F" .. fmt_feed(ctx, slow_feed))
        if switch_offset > 1e-6 then
            ctx.emit("G91 G01 Z" .. fmt_u(ctx, switch_offset) .. " F" .. fmt_feed(ctx, slow_feed))
        end
        ctx.emit("G90")
        ctx.emit("G92 Z" .. fmt_u(ctx, datum_zm))
    else
        if switch_offset > 1e-6 then
            ctx.emit("G91 G01 Z" .. fmt_u(ctx, switch_offset) .. " F" .. fmt_feed(ctx, probe_feed))
            ctx.emit("G90")
        end
        ctx.emit("G92 Z" .. fmt_u(ctx, datum_zm))
    end
    ctx.set_state("invalidate_modal", true)
end

function on_capabilities(ctx)
    local s = ctx.settings
    local z_off = z_origin_offset_mm(ctx.stock, s)
    local tracked = is_4d_z_tracked(ctx)
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    return {
        z_origin_offset_mm = z_off,
        allows_intentional_status_comments = s.planetcnc_emit_status_comments == true,
        uses_dynamic_g94_lookahead = s.planetcnc_optimize_lookahead == true,
        splits_final_cut_segment_before_m5 = true,
        suppresses_mid_contour_thc_toggling = (s.planetcnc_use_m54_qr1_lookahead == true) and (prof == "flat" or prof == "round"),
        uses_explicit_ihs_for_edge_start = true,
        can_modulate_mid_contour_thc = (not tracked) or is_structural_4d,
        post_ramp_thc_unlock = "constant_z_first_segment",
        g94_restore_line = g94_restore_line(ctx),
        hardware_kerf_format = "dynamic_diameter",
        cut_z_mode = "surface_plus_cut_with_z_origin",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G90.2 G91.1 G17 G40 G49 G64")
        ctx.emit(g94_restore_line(ctx))
        ctx.emit("M54 P0 ; Force THC OFF before positioning")
        ctx.emit("M55 P0 ; Cancel residual Transform")
        ctx.emit("M56 P0 ; Cancel residual Warp")
        ctx.emit("M57 P0 ; Cancel residual Swap")
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        if s.planetcnc_emit_status_comments then
            local prof_lower = string.lower(ctx.stock.profile_short_name or ctx.stock.profile)
            ctx.emit("(status, RotaryCAM: Starting job - " .. prof_lower .. ")")
        end
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        ctx.emit("M54 P0")
        local ez = ctx.emitted_z
        local active_g93 = ctx.active_feed_is_g93 == true
        if ctx.is_rotary_g93 and active_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
            active_g93 = false
            ez = nil
        end
        if ez == nil or math.abs(ez - ctx.safe_z) > 1e-4 then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
            ez = ctx.safe_z
        end
        if s.planetcnc_emit_status_comments then
            ctx.emit("(status, RotaryCAM: Job complete)")
        end
        ctx.emit("G92.1")
        ctx.emitted_z = ez
        ctx.active_feed_is_g93 = active_g93
        modulo_rotary_reset(ctx, ctx.safe_z, true)
        if ctx.pause_at_program_end then
            ctx.emit("M0 ; pause")
        end
        ctx.emit(s.planetcnc_use_m02_program_end and "M02" or "M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "start" then
        if ctx.settings.planetcnc_emit_status_comments and ctx.piece_index ~= nil and ctx.total_pieces ~= nil then
            ctx.emit("(status, RotaryCAM: Cutting piece " .. tostring(ctx.piece_index) .. "/" .. tostring(ctx.total_pieces) .. ")")
        end
        return {}
    elseif p == "between" then
        modulo_rotary_reset(ctx, ctx.safe_z, false)
        return {}
    elseif p == "post_wrap" then
        modulo_rotary_reset(ctx, ctx.safe_z, false)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local z_off = z_origin_offset_mm(ctx.stock, s)
        local datum_zm = z_off + ctx.pierce_surface_z
        emit_planetcnc_surface_probe(ctx, datum_zm, true)
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local pierce_z = z_off + (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, pierce_z))
        ctx.set_state("emitted_z", pierce_z)
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end
        ctx.emit("M54 P0 ; Lock THC")
        ctx.emit("M3")
        if ctx.effective_dwell_sec > 0 then
            ctx.emit("G04 P" .. rc.fmt(math.max(0.0, ctx.effective_dwell_sec), 3))
        end
        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, z_off + ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
        end
        if ctx.is_rotary_g93 and (not s.planetcnc_optimize_lookahead) then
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
        local locked = ctx.thc_locked == true
        if not locked then
            ctx.emit("M54 P0 ; Lock THC")
            locked = true
        end
        ctx.emit("M5")
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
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
        local reason = ctx.reason or "Lock"
        ctx.emit("M54 P0 ; Lock THC (" .. reason .. ")")
        return {}
    elseif p == "unlock" then
        local s = ctx.settings
        if s.planetcnc_use_m54_qr1_lookahead then
            if ctx.is_flat or ctx.use_y_wrap then
                local ratio = rc.clamp(s.planetcnc_thc_min_speed_ratio or 0.85, 0.50, 0.98)
                local min_speed = fmt_feed(ctx, ratio * s.feed_rate)
                ctx.emit("M54 P1 Q" .. min_speed .. " R1 ; Unlock THC")
                return {}
            end
            ctx.emit("M54 P1 R1 ; Unlock THC")
            return {}
        end
        ctx.emit("M54 P1 ; Unlock THC")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local z_off = z_origin_offset_mm(ctx.stock, ctx.settings)
        local datum_zm = z_off + ctx.target_z
        emit_planetcnc_surface_probe(ctx, datum_zm, true)
        ctx.emit("G0 Z" .. fmt_u(ctx, datum_zm + ctx.standoff_mm))
        ctx.emit("M54 P0 ; Lock THC (center spot)")
        ctx.emit("M3")
        if ctx.spot_sec > 0 then
            ctx.emit("G04 P" .. rc.fmt(math.max(0.0, ctx.spot_sec), 3))
        end
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        local z_off = z_origin_offset_mm(ctx.stock, ctx.settings)
        emit_planetcnc_surface_probe(ctx, z_off + (ctx.entry_surface_zm or 0.0), true)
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
