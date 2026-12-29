-- ArtSoft Mach4 + Warp9 ESS / TMC3in1 Post-Processor

post = {
    api_version = 2,
    id = "mach4_ess",
    name = "Mach4 + Warp9 ESS",
    description = "ArtSoft Mach4 + Warp9 ESS / TMC3in1 with G31.0..3 probing, m2020 registers, M62/M63 motion-synced torch & AD2 THC lock, 3-step pierce drop, and trailing %.",
    file_extension = "tap",
    base_dialect = "mach4_ess",
    comment_style = "parens",
    percent_framing = "trailing",
    trailing_newline = true,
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
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G31.0",
    dwell_g_word = "G04",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M2", "M02"},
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

local function effective_torch_control_mode(s)
    if s.mach4_thc_mode == "warp9_tmc3in1" then
        return "m62_m63"
    end
    return s.mach4_torch_control_mode or "m62_m63"
end

local function normalize_pin(raw, default_pin)
    local val = (raw ~= nil) and raw or default_pin
    return rc.round(rc.clamp(val, 1, 64))
end

local function torch_pin(s)
    return normalize_pin(s.mach4_torch_output_pin, 3)
end

local function inhibit_pin(s)
    local def_pin = (s.mach4_thc_mode == "warp9_tmc3in1") and 4 or 2
    return normalize_pin(s.mach4_thc_inhibit_pin, def_pin)
end

local function thc_lock_command(s)
    local pin = inhibit_pin(s)
    local mcode = s.mach4_thc_inhibit_active_low and "M63" or "M62"
    local label = (s.mach4_thc_mode == "warp9_tmc3in1") and "THC AD2 Lock" or "THC Lock"
    return mcode .. " P" .. tostring(pin) .. " (" .. label .. ")"
end

-- Immediate (non-motion-synchronized) THC lock (`M65`/`M64`) for stationary contexts
-- (pre-pierce in `m3_m5` mode, end-of-cut torch-off before `M5`/`M65` + `G0` retract)
-- where no subsequent feed move will execute a motion-synchronized `M62`/`M63`.
local function thc_lock_immediate_command(s)
    local pin = inhibit_pin(s)
    local mcode = s.mach4_thc_inhibit_active_low and "M65" or "M64"
    local label = (s.mach4_thc_mode == "warp9_tmc3in1") and "THC AD2 Lock" or "THC Lock"
    return mcode .. " P" .. tostring(pin) .. " (" .. label .. ")"
end

local function thc_unlock_command(s)
    local pin = inhibit_pin(s)
    local mcode = s.mach4_thc_inhibit_active_low and "M62" or "M63"
    local label = (s.mach4_thc_mode == "warp9_tmc3in1") and "THC AD2 Auto" or "THC Unlock"
    return mcode .. " P" .. tostring(pin) .. " (" .. label .. ")"
end

local function emit_work_z_sync(ctx, s)
    if s.mach4_thc_mode == "warp9_tmc3in1" or s.mach4_emit_m2020_work_z_sync then
        ctx.emit("m2020 (HC_WORK_Z_ZEROED=1)")
        ctx.emit("G04 P0.100 (Lua sync)")
    end
end

local function normalize_probe_index(raw)
    if raw == nil then
        return 0
    end
    return rc.round(rc.clamp(raw, 0, 3))
end

local function normalize_ref_distance(raw)
    if raw == nil then
        return 0.0
    end
    return rc.clamp(raw, 0.0, 5000.0)
end

local function normalize_ad1_delay(raw)
    if raw == nil then
        return 0.5
    end
    return rc.clamp(raw, 0.0, 5.0)
end

local function normalize_volts_band(raw, def_volts)
    if raw == nil then
        return def_volts
    end
    return rc.clamp(raw, 0.0, 50.0)
end

local function normalize_atv_buffer(raw)
    if raw == nil then
        return 40
    end
    return rc.round(rc.clamp(raw, 0, 500))
end

local function normalize_hc_z_max(raw)
    if raw == nil then
        return 0.0
    end
    return rc.clamp(raw, 0.0, 500.0)
end

local function normalize_hc_z_min(raw)
    if raw == nil then
        return 0.0
    end
    return math.min(0.0, math.max(-500.0, raw))
end

local function normalize_ad3_pct(raw)
    if raw == nil then
        return 85
    end
    return rc.round(rc.clamp(raw, 10, 100))
end

local function emit_mach4_surface_probe(ctx, datum_zm)
    local s = ctx.settings
    if ctx.active_feed_is_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
    end
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 75.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    local probe_idx = normalize_probe_index(s.mach4_probe_index)
    local switch_offset_mm = math.max(
        0.0,
        s.effective_float_switch_offset_mm
            or (math.max(0.0, s.float_switch_offset_mm or 0.0) + math.max(0.0, s.ihs_springback_mm or 0.0))
    )
    local min_margin = math.max(15.0, switch_offset_mm + 10.0)

    local current_z = ctx.emitted_z or ctx.safe_z
    if (current_z - datum_zm) < 0.50 then
        local retract_z = datum_zm + math.max(0.50, s.safe_height or 25.0)
        ctx.emit("G0 Z" .. fmt_u(ctx, retract_z))
        ctx.set_state("emitted_z", retract_z)
        current_z = retract_z
    elseif (current_z - datum_zm) > (search_dist - min_margin) then
        local approach_z = datum_zm + math.min(15.0, math.max(5.0, s.safe_height or 25.0))
        ctx.emit("G0 Z" .. fmt_u(ctx, approach_z))
        ctx.set_state("emitted_z", approach_z)
        current_z = approach_z
    end

    local effective_search = math.max(search_dist, math.max(0.0, current_z - datum_zm) + min_margin)
    local probe_target_zm = datum_zm - effective_search
    ctx.emit("G31." .. tostring(probe_idx) .. " Z" .. fmt_u(ctx, probe_target_zm) .. " F" .. fmt_feed(ctx, probe_feed))
    if switch_offset_mm > 1e-6 then
        ctx.emit("G91 G00 Z" .. fmt_u(ctx, switch_offset_mm))
        ctx.emit("G90")
    end
    ctx.emit("G92 Z" .. fmt_u(ctx, datum_zm))
    emit_work_z_sync(ctx, s)
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", datum_zm)
end

local function modulo_rotary_unwind_lines(ctx, safe_z)
    ctx.set_state("mach4_needs_probe_on_next_pierce", true)
    ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)

    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.emitted_z == nil or math.abs(ctx.emitted_z - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    if ctx.active_feed_is_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
    end
    local current_a = ctx.last_a or 0.0
    local nearest_rev = rc.round(current_a / 360.0) * 360.0
    if math.abs(current_a) > 1e-3 then
        if math.abs(current_a - nearest_rev) > 1e-3 then
            ctx.emit("G0 " .. ctx.rotary_axis_letter .. fmt_deg(nearest_rev))
        end
        ctx.emit("G92 " .. ctx.rotary_axis_letter .. "0.000")
        ctx.set_state("rotary_g92_offset_delta", nearest_rev)
        ctx.set_state("last_a", 0.0)
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", safe_z)
    end
end

function on_capabilities(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local can_mod = true
    if prof == "round" and (s.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature) then
        can_mod = false
    elseif prof == "flat" or prof == "round" then
        can_mod = not ((ctx.feat_dynamic_z == true) and (ctx.current_feature_has_contour_z_motion == true))
    else
        -- Structural 4-axis profiles (Rect/IBeam/Channel/Angle): 5-rule THC mask locks corners,
        -- rotations, dynamic Z, oblique webs/bevels, small holes, and voids, unlocking only on
        -- long straight constant-A flat faces.
        can_mod = true
    end
    return {
        uses_explicit_ihs_for_edge_start = true,
        can_modulate_mid_contour_thc = can_mod,
        post_ramp_thc_unlock = "constant_z_first_segment",
        splits_final_cut_segment_before_m5 = true,
        g94_restore_line = g94_restore_line(ctx),
        hardware_kerf_format = "inline_radius",
        cut_z_mode = "surface_plus_cut",
    }
end

local failsafe_m65_emitted_this_feature = false

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        failsafe_m65_emitted_this_feature = false
        local s = ctx.settings
        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G17 G54 G40 G49 G80")
        ctx.emit("G91.1")
        ctx.emit("G64")
        ctx.emit(g94_restore_line(ctx))
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        if s.mach4_thc_mode == "warp9_tmc3in1" then
            local ad1_delay = normalize_ad1_delay(s.mach4_ad1_delay_sec)
            local ess_pierce_delay = s.mach4_use_ess_delay_after_arc_okay and math.max(0.0, s.pierce_time_seconds or 0.0) or 0.0
            local target_band = normalize_volts_band(s.mach4_target_band_volts, 1.5)
            local band_above = normalize_volts_band(s.mach4_response_band_above_volts, 4.0)
            local band_below = normalize_volts_band(s.mach4_response_band_below_volts, 4.0)
            local atv_buffer = normalize_atv_buffer(s.mach4_atv_buffer_ms)
            local hc_z_max = normalize_hc_z_max(s.mach4_hc_z_max_mm)
            local hc_z_min = normalize_hc_z_min(s.mach4_hc_z_min_mm)
            local ad3_enabled = (s.mach4_ad3_velocity_enabled == true) and ctx.is_flat and (not ctx.is_rotary_g93) and (not ctx.program_requires_dynamic_z)
            local ad3_pct = normalize_ad3_pct(s.mach4_ad3_velocity_percent)

            ctx.emit("m2020 (W9_HC_LOAD_DEFAULT_CONFIG_VALUES=1)")
            ctx.emit("m2020 (AD1_DELAY_ENABLED=" .. (ad1_delay > 1e-6 and "1" or "0") .. ")")
            ctx.emit("m2020 (AD1_DELAY_VALUE=" .. rc.fmt(ad1_delay, 3) .. ")")
            ctx.emit("m2020 (ESS_DELAY_AFTER_ARC_OKAY=" .. rc.fmt(ess_pierce_delay, 3) .. ")")
            ctx.emit("m2020 (AD2_M62_M63_ENABLED=1)")
            ctx.emit("m2020 (AD2_EXTERNAL_LOCK_ENABLED=1)")
            ctx.emit("m2020 (AD3_VELOCITY_ENABLED=" .. (ad3_enabled and "1" or "0") .. ")")
            ctx.emit("m2020 (AD3_VELOCITY_PERCENT=" .. tostring(ad3_pct) .. ")")
            ctx.emit("m2020 (VOLTAGE_AD_ENABLED=" .. ((s.mach4_voltage_ad_enabled ~= false) and "1" or "0") .. ")")
            ctx.emit("m2020 (VOLTAGE_AD_ATV_BUFFER_SIZE=" .. tostring(atv_buffer) .. ")")
            ctx.emit("m2020 (HC_Z_MAX_VALUE=" .. fmt_u(ctx, hc_z_max) .. ")")
            ctx.emit("m2020 (HC_Z_MIN_VALUE=" .. fmt_u(ctx, hc_z_min) .. ")")
            if (not s.use_controller_material_table) and (ctx.arc_volts or 0.0) > 0.0 then
                ctx.emit("m2020 (TARGET_TIP_VOLTS=" .. rc.fmt(ctx.arc_volts, 1) .. ")")
            end
            ctx.emit("m2020 (TARGET_BAND_VOLTS=" .. rc.fmt(target_band, 3) .. ")")
            ctx.emit("m2020 (LINEAR_RESPONSE_BAND_VOLTS_ABOVE=" .. rc.fmt(band_above, 3) .. ")")
            ctx.emit("m2020 (LINEAR_RESPONSE_BAND_VOLTS_BELOW=" .. rc.fmt(band_below, 3) .. ")")
            ctx.emit("G04 P0.100 (Lua sync)")
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        local ez = ctx.emitted_z
        if ctx.is_rotary_g93 or ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
            ctx.active_feed_is_g93 = false
            ez = nil
        end
        if ez == nil or math.abs(ez - ctx.safe_z) > 1e-4 then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
            ctx.emitted_z = ctx.safe_z
        end
        local pin = inhibit_pin(s)
        ctx.emit(s.mach4_thc_inhibit_active_low and ("M64 P" .. tostring(pin) .. " (THC Unlock)") or ("M65 P" .. tostring(pin) .. " (THC Unlock)"))
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            local current_a = ctx.last_a or 0.0
            local nearest_rev = rc.round(current_a / 360.0) * 360.0
            if math.abs(current_a - nearest_rev) > 1e-3 then
                ctx.emit("G0 " .. ctx.rotary_axis_letter .. fmt_deg(nearest_rev))
            end
        end
        ctx.emit("G92.1")
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            ctx.emit("G92 " .. ctx.rotary_axis_letter .. "0.000")
            ctx.set_state("rotary_g92_offset_deg", 0.0)
            ctx.set_state("last_a", 0.0)
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        ctx.set_state("mach4_needs_probe_on_next_pierce", true)
        ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)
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
    if p == "start" then
        ctx.set_state("mach4_needs_probe_on_next_pierce", true)
        ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)
        return {}
    elseif p == "between" then
        modulo_rotary_unwind_lines(ctx, ctx.safe_z)
        return {}
    elseif p == "post_wrap" then
        modulo_rotary_unwind_lines(ctx, ctx.safe_z)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "post_explicit_probe" then
        emit_work_z_sync(ctx, ctx.settings)
        return {}
    elseif p == "pierce" then
        local s = ctx.settings
        local ref_dist = normalize_ref_distance(s.mach4_ref_distance_mm)
        local should_skip_probe = (ref_dist > 1e-6)
            and (ctx.has_executed_first_plasma_pierce == true)
            and (not (ctx.mach4_needs_probe_on_next_pierce == true))
            and ((ctx.mach4_cut_travel_since_last_probe_mm or 0.0) < ref_dist)

        if should_skip_probe then
            if ctx.active_feed_is_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
            end
            if ctx.emitted_z == nil or ctx.emitted_z < ctx.safe_z - 1e-4 then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
            emit_work_z_sync(ctx, s)
        else
            emit_mach4_surface_probe(ctx, ctx.pierce_surface_z)
            ctx.set_state("has_executed_first_plasma_pierce", true)
            ctx.set_state("mach4_needs_probe_on_next_pierce", false)
            ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)
        end

        local is_mark = (ctx.is_plasma_mark == true)
        local mark_h = (s.plasma_mark_height and s.plasma_mark_height > 0.0) and s.plasma_mark_height or s.cut_height
        local override_ess_delay = is_mark
            and (s.mach4_thc_mode == "warp9_tmc3in1")
            and (s.mach4_use_ess_delay_after_arc_okay == true)
        if override_ess_delay then
            ctx.emit("m2020 (ESS_DELAY_AFTER_ARC_OKAY=0)")
            ctx.emit("G04 P0.100 (Lua sync)")
            ctx.set_state("mach4_restore_ess_delay_on_torch_off", true)
        else
            ctx.set_state("mach4_restore_ess_delay_on_torch_off", false)
        end

        local torch_mode = effective_torch_control_mode(s)
        local pin = torch_pin(s)
        local fire_h = is_mark and mark_h or (ctx.has_edge_start_move and s.cut_height or s.pierce_height)
        local pierce_z = (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h

        if torch_mode == "m62_m63" then
            local pre_pierce_bump = (is_mark or ctx.has_edge_start_move)
                and 0.05
                or math.max(0.05, 0.03 * math.max(0.0, s.pierce_height - s.cut_height))
            local pre_pierce_z = pierce_z + pre_pierce_bump
            ctx.emit("G0 Z" .. fmt_u(ctx, pre_pierce_z))
            ctx.set_state("emitted_z", pre_pierce_z)
            if ctx.has_edge_start_move then
                ctx.emit_edge_start_move()
            end
            ctx.emit("G04 P0.0011 (Pre-pierce settle)")
            ctx.emit(thc_lock_command(s))
            ctx.emit("M62 P" .. tostring(pin) .. " (Torch Fire ON)")
            ctx.emit("G1 Z" .. fmt_u(ctx, pierce_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", pierce_z)
            local skip_dwell = (s.mach4_thc_mode == "warp9_tmc3in1") and (s.mach4_use_ess_delay_after_arc_okay == true)
            if (not is_mark) and (not skip_dwell) then
                if ctx.effective_dwell_sec >= 0.002 then
                    ctx.emit("G04 P" .. rc.fmt(ctx.effective_dwell_sec, 3))
                elseif ctx.has_edge_start_move or ctx.is_edge_start_pierce then
                    -- M62 P<pin> is a non-blocking motion-synchronized output (no M3 Arc-OK wait).
                    -- Always hold a brief pilot-to-main arc-transfer dwell (0.10..0.15 s) before
                    -- feeding across the edge air gap into plate material so the main arc transfers
                    -- cleanly without leaving an unsevered edge ligament.
                    local raw_pierce = (s.pierce_time_seconds and s.pierce_time_seconds > 0.0)
                        and s.pierce_time_seconds
                        or ((ctx.base_settings and ctx.base_settings.pierce_time_seconds and ctx.base_settings.pierce_time_seconds > 0.0)
                            and ctx.base_settings.pierce_time_seconds
                            or 0.15)
                    local edge_dwell = math.min(0.15, math.max(0.10, raw_pierce))
                    ctx.emit("G04 P" .. rc.fmt(edge_dwell, 3) .. " (Edge-start arc transfer dwell)")
                end
            end
            if ctx.should_emit_vertical_plunge and (not is_mark) then
                local cut_z = ctx.entry_z + s.cut_height
                ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                ctx.set_state("invalidate_modal", true)
                ctx.set_state("emitted_z", cut_z)
            end
        else
            ctx.emit("G0 Z" .. fmt_u(ctx, pierce_z))
            ctx.set_state("emitted_z", pierce_z)
            if ctx.has_edge_start_move then
                ctx.emit_edge_start_move()
            end
            local thc_inhibit = inhibit_pin(s)
            ctx.emit(s.mach4_thc_inhibit_active_low and ("M65 P" .. tostring(thc_inhibit) .. " (THC Lock)") or ("M64 P" .. tostring(thc_inhibit) .. " (THC Lock)"))
            ctx.emit("M3")
            if (not is_mark) and ctx.effective_dwell_sec >= 0.002 then
                ctx.emit("G04 P" .. rc.fmt(ctx.effective_dwell_sec, 3))
            end
            if ctx.should_emit_vertical_plunge and (not is_mark) then
                local cut_z = ctx.entry_z + s.cut_height
                ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                ctx.set_state("invalidate_modal", true)
                ctx.set_state("emitted_z", cut_z)
            end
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

function on_early_torch_off(ctx)
    local s = ctx.settings
    if ctx.kind ~= "zero_overburn" then
        return nil
    end
    if effective_torch_control_mode(s) ~= "m62_m63" then
        return nil
    end
    local locked = ctx.thc_locked == true
    if not locked then
        ctx.emit(thc_lock_command(s))
        locked = true
    end
    local pin = torch_pin(s)
    ctx.emit("M63 P" .. tostring(pin) .. " (Early Arc Extinguish)")
    return {
        thc_locked = locked,
        synchronized_torch_off_fired = true,
        should_break = false,
    }
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local s = ctx.settings
        local torch_mode = effective_torch_control_mode(s)
        local pin = torch_pin(s)

        local locked = ctx.thc_locked == true
        if not locked then
            -- Use immediate M65/M64 (never motion-synchronized M63/M62) before torch-off + G0
            -- retract because no intervening feed move follows to fire a synchronized output.
            ctx.emit(thc_lock_immediate_command(s))
            locked = true
        end
        if torch_mode == "m62_m63" then
            if ctx.synchronized_torch_off_fired == true then
                ctx.emit("M65 P" .. tostring(pin) .. " (Torch Fire Fail-Safe OFF)")
            else
                -- M63 P<pin> only fires on a subsequent feed move; emit immediate M65 P<pin>
                -- before retract (including on tab breaks) so torch never stays latched ON.
                ctx.emit("M65 P" .. tostring(pin) .. " (Torch Fire OFF)")
            end
            failsafe_m65_emitted_this_feature = true
        else
            ctx.emit("M5")
            failsafe_m65_emitted_this_feature = false
        end

        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end

        local post_dwell = (s.enable_thc_unwind_dwell and (s.thc_unwind_dwell_ms or 0.0) > 0.0)
            and (s.thc_unwind_dwell_seconds or 0.0)
            or 0.0
        if post_dwell >= 0.002 then
            if torch_mode == "m62_m63" then
                ctx.emit("G91 G00 Z" .. fmt_u(ctx, 0.050))
                ctx.emit("G90")
                ctx.set_state("invalidate_modal", true)
            end
            ctx.emit("G04 P" .. rc.fmt(post_dwell, 3))
        end
        if ctx.mach4_restore_ess_delay_on_torch_off == true then
            local bs = ctx.base_settings or s
            ctx.emit("m2020 (ESS_DELAY_AFTER_ARC_OKAY=" .. rc.fmt(math.max(0.0, bs.pierce_time_seconds or 0.0), 3) .. ")")
            ctx.emit("G04 P0.100 (Lua sync)")
            ctx.set_state("mach4_restore_ess_delay_on_torch_off", false)
        end
        return { thc_locked = locked }
    elseif p == "post_safe_z_retract" then
        local s = ctx.settings
        local already_emitted = failsafe_m65_emitted_this_feature
        failsafe_m65_emitted_this_feature = false
        if effective_torch_control_mode(s) == "m62_m63" and not already_emitted then
            ctx.emit("M65 P" .. tostring(torch_pin(s)) .. " (Torch Fire Fail-Safe OFF)")
        end
        return {}
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit(thc_lock_command(ctx.settings))
        return {}
    elseif p == "unlock" then
        ctx.emit(thc_unlock_command(ctx.settings))
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        emit_mach4_surface_probe(ctx, ctx.target_z)
        ctx.set_state("mach4_needs_probe_on_next_pierce", true)
        ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)

        local spot_z = math.min(ctx.target_z + ctx.standoff_mm, ctx.safe_z - 0.1)
        local torch_mode = effective_torch_control_mode(s)
        local pin = torch_pin(s)
        local plunge_f = fmt_feed(ctx, math.max(100.0, math.min(s.max_vel_z or 5000.0, s.feed_rate)))
        local override_ess_delay = (s.mach4_thc_mode == "warp9_tmc3in1") and (s.mach4_use_ess_delay_after_arc_okay == true)

        if override_ess_delay then
            ctx.emit("m2020 (ESS_DELAY_AFTER_ARC_OKAY=0)")
            ctx.emit("G04 P0.100 (Lua sync)")
        end

        if torch_mode == "m62_m63" then
            local pre_spot_z = math.min(spot_z + 0.05, ctx.safe_z - 0.05)
            ctx.emit("G0 Z" .. fmt_u(ctx, pre_spot_z))
            ctx.emit(thc_lock_command(s))
            ctx.emit("G04 P0.0011 (Pre-pierce settle)")
            ctx.emit("M62 P" .. tostring(pin) .. " (Torch Fire ON)")
            ctx.emit("G1 Z" .. fmt_u(ctx, spot_z) .. " F" .. plunge_f)
            if ctx.spot_sec >= 0.002 then
                ctx.emit("G04 P" .. rc.fmt(ctx.spot_sec, 3))
            end
            -- F-43a: Immediate M65 (not motion-synchronized M63) so torch extinguishes strictly
            -- BEFORE G0 Z safe-height retract.
            ctx.emit("M65 P" .. tostring(pin) .. " (Torch Fire OFF)")
        else
            ctx.emit("G0 Z" .. fmt_u(ctx, spot_z))
            local thc_inhibit = inhibit_pin(s)
            ctx.emit(s.mach4_thc_inhibit_active_low and ("M65 P" .. tostring(thc_inhibit) .. " (THC Lock)") or ("M64 P" .. tostring(thc_inhibit) .. " (THC Lock)"))
            ctx.emit("G04 P0.0011 (Pre-pierce settle)")
            ctx.emit("M3")
            if ctx.spot_sec >= 0.002 then
                ctx.emit("G04 P" .. rc.fmt(ctx.spot_sec, 3))
            end
            ctx.emit("M5")
        end

        if ctx.active_feed_is_g93 or ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        if torch_mode == "m62_m63" then
            ctx.emit("M65 P" .. tostring(pin) .. " (Torch Fire Fail-Safe OFF)")
        end
        if override_ess_delay then
            local bs = ctx.base_settings or s
            ctx.emit("m2020 (ESS_DELAY_AFTER_ARC_OKAY=" .. rc.fmt(math.max(0.0, bs.pierce_time_seconds or 0.0), 3) .. ")")
            ctx.emit("G04 P0.100 (Lua sync)")
        end
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        ctx.set_state("mach4_needs_probe_on_next_pierce", true)
        ctx.set_state("mach4_cut_travel_since_last_probe_mm", 0.0)
        emit_mach4_surface_probe(ctx, ctx.entry_surface_zm or 0.0)
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit(ctx.settings.scribe_mcode_on .. " (SCRIBE ON)")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit(ctx.settings.scribe_mcode_off .. " (SCRIBE OFF)")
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
        local g_code = (ctx.mode == "g41") and "G41" or "G42"
        return { g_code, "P" .. fmt_u(ctx, ctx.kerf_diameter_mm * 0.5) }
    end
    return nil
end
