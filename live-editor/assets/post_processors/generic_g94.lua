-- Portable RS-274 Generic G94 / Explicit-IHS Post-Processor

post = {
    api_version = 2,
    id = "generic_g94",
    name = "Generic RS-274 (G94)",
    description = "Portable RS-274 G94 post-processor with strict ASCII uppercase comments, 80-char line wrapping, and optional surface touch-off probing.",
    file_extension = "nc",
    base_dialect = "generic_g94",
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
    force_rotary_y_wrap = false,
    dwell_unit = "seconds",
    z_model = "explicit",
    supports_hardware_kerf = false,
    supports_scribe_g52 = true,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = true,
    strict_rs274_cartesian_feed = true,
    ensure_safe_z_before_rotary_rapid = true,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = false,
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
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

local function has_explicit_touch_off(s)
    local st = s.touch_off_strategy
    return st == "probe_g38_2" or st == "probe_g31" or st == "home_g28_1" or st == "firecontrol_dual_probe"
end

local function format_dwell(ctx, seconds)
    local s = ctx.settings
    if s.generic_g94_dry_run or s.generic_g94_dwell_format == "suppress" then
        return ""
    end
    if seconds <= 1e-6 then
        return ""
    end
    if s.generic_g94_dwell_format == "seconds_p" then
        return "G04 P" .. rc.fmt(math.max(0.010, seconds), 3)
    elseif s.generic_g94_dwell_format == "seconds_x" then
        return "G04 X" .. rc.fmt(math.max(0.010, seconds), 3)
    elseif s.generic_g94_dwell_format == "milliseconds_p" then
        local ms = math.max(10.0, rc.round(seconds * 1000.0))
        return "G04 P" .. rc.fmt(ms, 0)
    end
    return ""
end

local function immediate_thc_lock_lines(reason, s)
    if s.generic_g94_dry_run then
        return {}
    end
    if s.thc_output_mode == "digitalOutput" then
        return {"M65 P" .. tostring(s.thc_digital_output_pin) .. " (THC LOCK: " .. reason .. ")"}
    elseif s.thc_output_mode == "customMCode" then
        return {"M" .. tostring(s.m_code_thc_lock) .. " (THC LOCK: " .. reason .. ")"}
    end
    return {}
end

local function immediate_thc_unlock_lines(s)
    if s.generic_g94_dry_run then
        return {}
    end
    if s.thc_output_mode == "digitalOutput" then
        return {"M64 P" .. tostring(s.thc_digital_output_pin) .. " (THC UNLOCK)"}
    elseif s.thc_output_mode == "customMCode" then
        return {"M" .. tostring(s.m_code_thc_unlock) .. " (THC UNLOCK)"}
    end
    return {}
end

local function modulo_rotary_reset(ctx, safe_z)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.emitted_z == nil or math.abs(ctx.emitted_z - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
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
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", safe_z)
    end
end

local function emit_optional_surface_touch_off(ctx, pierce_surface_z)
    local s = ctx.settings
    local st = s.touch_off_strategy
    if st == "probe_g38_2" or st == "probe_g31" or st == "home_g28_1" then
        ctx.emit_explicit_probe(pierce_surface_z)
    elseif st == "firecontrol_dual_probe" then
        ctx.emit_firecontrol_probe()
        if math.abs(pierce_surface_z) > 1e-6 then
            ctx.emit("G92 Z" .. fmt_u(ctx, pierce_surface_z))
        end
    end
end

function on_capabilities(ctx)
    local s = ctx.settings
    local dry_run = s.generic_g94_dry_run == true
    local extra = {
        "ROTARY_FEED=" .. (s.generic_g94_rotary_feed_unit == "rad_per_min" and "RAD_MIN" or "DEG_MIN")
    }
    if dry_run then
        table.insert(extra, "DRY_RUN=1")
    end
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    return {
        dwell_unit = (s.generic_g94_dwell_format == "milliseconds_p") and "milliseconds" or "seconds",
        extra_sim_tokens = extra,
        rotary_g94_feed_unit = s.generic_g94_rotary_feed_unit,
        uses_explicit_ihs_for_edge_start = ctx.is_flat and (not dry_run) and has_explicit_touch_off(s),
        can_modulate_mid_contour_thc = (not dry_run) and (s.thc_output_mode ~= "none") and ((not ctx.feat_dynamic_z) or is_structural_4d),
        cut_z_mode = "surface_plus_cut",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble_post_sim" then
        local s = ctx.settings
        if (not s.generic_g94_dry_run)
            and s.thc_output_mode == "none"
            and s.generic_g94_emit_thc_lock_warning
            and ctx.program_requires_dynamic_z then
            ctx.emit("(WARNING: THC=NONE - DISABLE EXTERNAL THC FOR 3D RAMPS AND 4D Z)")
        end
        return {}
    elseif p == "preamble" then
        ctx.emit(ctx.unit_word)
        ctx.emit("G90")
        ctx.emit("G17")
        ctx.emit("G40")
        ctx.emit("G94")
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        modulo_rotary_reset(ctx, ctx.safe_z)
        if (not s.generic_g94_dry_run) and s.enable_dynamic_thc then
            ctx.emit_lines(immediate_thc_unlock_lines(s))
        end
        local homing = (s.a_axis_homing_macro or ""):gsub("^%s+", ""):gsub("%s+$", "")
        if (not ctx.is_flat) and homing ~= "" and string.upper(homing) ~= "M112" then
            ctx.emit(homing .. " (ROTARY AXIS RESET/HOMING MACRO)")
        end
        if not ctx.is_flat then
            ctx.emit("G0 " .. ctx.recenter_axis .. "0")
        end
        if ctx.pause_at_program_end then
            ctx.emit("M0 (PAUSE)")
        end
        ctx.emit("M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "between" then
        modulo_rotary_reset(ctx, ctx.safe_z)
        return {}
    elseif p == "post_wrap" then
        modulo_rotary_reset(ctx, ctx.safe_z)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local active_cut_h = ctx.is_plasma_mark and s.plasma_mark_height or s.cut_height
        if s.generic_g94_dry_run then
            local cut_z = ctx.entry_z + active_cut_h
            ctx.emit("G0 Z" .. fmt_u(ctx, cut_z))
            ctx.emit("(--- DRY RUN: TORCH IGNITION POINT ---)")
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", cut_z)
            return { initial_thc_locked = false }
        end

        emit_optional_surface_touch_off(ctx, ctx.pierce_surface_z)
        local is_edge = ctx.has_edge_start_move or ctx.is_edge_start_pierce
        local fire_h = ctx.is_plasma_mark and s.plasma_mark_height or (is_edge and s.cut_height or s.pierce_height)
        local pierce_z = (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        if is_edge and not ctx.has_edge_start_move then
            ctx.emit("(EDGE-START PIERCE AT CUT HEIGHT)")
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, pierce_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", pierce_z)

        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        local thc_locked = false
        if s.enable_dynamic_thc then
            local lock_lines = immediate_thc_lock_lines("Pierce", s)
            if #lock_lines > 0 then
                ctx.emit_lines(lock_lines)
                thc_locked = true
            end
        end

        ctx.emit("M03")
        if ctx.effective_dwell_sec > 0 then
            local dwell = format_dwell(ctx, ctx.effective_dwell_sec)
            if dwell ~= "" then
                ctx.emit(dwell)
            end
        end

        if ctx.should_emit_vertical_plunge then
            local cut_z = ctx.entry_z + active_cut_h
            ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", cut_z)
        end

        return { initial_thc_locked = thc_locked }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            return { thc_locked = ctx.thc_locked }
        end
        local locked = ctx.thc_locked == true
        if s.enable_dynamic_thc and (not locked) then
            ctx.emit_lines(immediate_thc_lock_lines("Torch Off", s))
            locked = true
        end
        ctx.emit("M05")
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            return {}
        end
        local reason = ctx.reason or "Lock"
        if s.thc_output_mode == "digitalOutput" then
            ctx.emit("M63 P" .. tostring(s.thc_digital_output_pin) .. " (THC LOCK: " .. reason .. ")")
        elseif s.thc_output_mode == "customMCode" then
            ctx.emit("M" .. tostring(s.m_code_thc_lock) .. " (THC LOCK: " .. reason .. ")")
        end
        return {}
    elseif p == "unlock" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            return {}
        end
        if s.thc_output_mode == "digitalOutput" then
            ctx.emit("M62 P" .. tostring(s.thc_digital_output_pin) .. " (THC UNLOCK)")
        elseif s.thc_output_mode == "customMCode" then
            ctx.emit("M" .. tostring(s.m_code_thc_unlock) .. " (THC UNLOCK)")
        end
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            ctx.set_state("emitted_z", ctx.safe_z)
            ctx.emit("(--- DRY RUN: CENTER SPOT POINT ---)")
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            return {}
        end
        emit_optional_surface_touch_off(ctx, ctx.target_z)
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        if s.enable_dynamic_thc and s.thc_output_mode ~= "none" then
            ctx.emit_lines(immediate_thc_lock_lines("Center Spot", s))
        end
        ctx.emit("M03")
        local dwell = format_dwell(ctx, ctx.spot_sec)
        if dwell ~= "" then
            ctx.emit(dwell)
        end
        ctx.emit("M05")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        if ctx.settings.generic_g94_dry_run then
            return {}
        end
        if not has_explicit_touch_off(ctx.settings) then
            return {}
        end
        local surf_z = ctx.entry_surface_zm or 0.0
        if math.abs(surf_z) > 1e-6 then
            ctx.emit_explicit_probe(surf_z)
        else
            ctx.emit_raw_probe_zero()
        end
        return {}
    elseif p == "pneumatic_on" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            ctx.emit("(--- DRY RUN: SCRIBE ON ---)")
            return {}
        end
        ctx.emit(s.scribe_mcode_on .. " (SCRIBE ON)")
        return {}
    elseif p == "pneumatic_off" then
        local s = ctx.settings
        if s.generic_g94_dry_run then
            ctx.emit("(--- DRY RUN: SCRIBE OFF ---)")
            return {}
        end
        ctx.emit(s.scribe_mcode_off .. " (SCRIBE OFF)")
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "dwell" then
        return format_dwell(ctx, ctx.seconds)
    end
    return nil
end
