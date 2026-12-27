-- Langmuir CrossFire PRO / XR (FireControl v1.6+) Post-Processor

post = {
    api_version = 2,
    id = "langmuir_firecontrol",
    name = "Langmuir FireControl",
    description = "Langmuir FireControl v1.6+ with dual-probe IHS backlash/springback loop, H0/H1 THC control, 3-axis Y-wrap rotary, and (PS<feed>) footer.",
    file_extension = "tap",
    base_dialect = "langmuir_firecontrol",
    comment_style = "parens",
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
    dwell_unit = "seconds",
    z_model = "explicit",
    supports_hardware_kerf = false,
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.025,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = false,
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = false,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    preamble_sentinel_line = "(v1.6-sc)",
    program_end_codes = {"M30", "M2", "M02"},
}

local function fmt_u(ctx, val_mm)
    return rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
end

local function fmt_feed(ctx, val_mm_min)
    return rc.fmt(math.max(0.1, val_mm_min / ctx.unit_scale_mm), 1)
end

function on_validate(ctx)
    local profile = ctx.stock.profile
    if profile == "flat" then
        return nil
    elseif profile == "round" then
        if ctx.settings.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature then
            return "Langmuir FireControl (3-axis Y-wrap rotary) supports Flat Sheet and Concentric Round Tube (Y = R * A_rad) only. Eccentric round-tube bevels require an independent 4th A axis, lateral Y offset, and dynamic Z tracking."
        end
        return nil
    else
        return "Langmuir FireControl (3-axis Y-wrap rotary) supports Flat Sheet and Concentric Round Tube (Y = R * A_rad) only. " .. (ctx.stock.profile_display_name or profile) .. " requires an independent 4th A axis and dynamic Z corner tracking."
    end
end

function on_capabilities(ctx)
    return {
        uses_explicit_ihs_for_edge_start = true,
        filters_micro_moves = true,
        can_modulate_mid_contour_thc = not ctx.feat_dynamic_z,
        cut_z_mode = "explicit_delta_when_dynamic",
        post_ramp_thc_unlock = "first_segment",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble_post_sim" then
        if ctx.stock.profile ~= "round" then
            return {}
        end
        local s = ctx.settings
        local od_mm = ctx.stock.od or (ctx.stock.radius * 2.0)
        local wrap_label = (s.rotary_tube_axis == "y") and "X-WRAP" or "Y-WRAP"
        local chuck_suffix = ""
        if s.chuck_travel_per_rev_mm ~= nil and s.chuck_travel_per_rev_mm > 0 then
            if ctx.is_imperial then
                chuck_suffix = " [CHUCK L_REV=" .. rc.fmt(s.chuck_travel_per_rev_mm / 25.4, 4) .. "in]"
            else
                chuck_suffix = " [CHUCK L_REV=" .. rc.fmt(s.chuck_travel_per_rev_mm, 3) .. "mm]"
            end
        end
        if ctx.is_imperial then
            ctx.emit("(FIRECONTROL ROTARY " .. wrap_label .. ": OD=" .. rc.fmt(od_mm / 25.4, 4) .. "in" .. chuck_suffix .. ")")
        else
            ctx.emit("(FIRECONTROL ROTARY " .. wrap_label .. ": OD=" .. rc.fmt(od_mm, 3) .. "mm" .. chuck_suffix .. ")")
        end
        return {}
    elseif p == "preamble" then
        ctx.emit("G90 G94")
        ctx.emit("G17")
        ctx.emit(ctx.unit_word)
        ctx.emit("H0")
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        ctx.emit("H0")
        if ctx.pause_at_program_end then
            ctx.emit("M0 (pause)")
        end
        ctx.emit("M30")
        local feed_active = ctx.is_imperial and (s.feed_rate / 25.4) or s.feed_rate
        local ps_int = math.max(1, rc.round(feed_active))
        -- MUST be the strictly final line of the file!
        ctx.emit("(PS" .. tostring(ps_int) .. ")")
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        ctx.emit("H0")
        ctx.emit_firecontrol_probe()
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_h))
        ctx.set_state("invalidate_modal", true)
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end
        ctx.emit("M3")

        local dwell_sec = ctx.effective_dwell_sec
        local latency = math.max(0.0, s.firecontrol_arc_transfer_latency_sec or 0.0)
        if (not ctx.is_plasma_mark) and ctx.is_entry_ramped then
            -- FireControl lacks a hardware Arc OK input: enforce >= 0.55s ignition dwell
            -- on 3D ramps so pilot arc transfers to VIM before X/Y/Z start moving.
            dwell_sec = math.max(dwell_sec, math.max(0.55, latency))
        else
            dwell_sec = dwell_sec + latency
        end
        if not ctx.has_executed_first_plasma_pierce then
            dwell_sec = dwell_sec + math.max(0.0, s.firecontrol_first_pierce_extra_delay_sec or 0.0)
        end
        ctx.set_state("has_executed_first_plasma_pierce", true)

        if dwell_sec > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, dwell_sec), 3))
        end
        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
        end
        ctx.emit("H0")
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
            ctx.emit("H0")
            locked = true
        end
        ctx.emit("M5")
        local post_dwell = s.firecontrol_post_cut_dwell_sec or 0.0
        if post_dwell > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, post_dwell), 3))
        end
        ctx.set_state("invalidate_modal", true)
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("H0")
        return {}
    elseif p == "unlock" then
        ctx.emit("H1")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        ctx.emit("H0")
        ctx.emit_firecontrol_probe()
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.standoff_mm))
        ctx.set_state("invalidate_modal", true)
        ctx.emit("M3")
        local eff_spot = ctx.spot_sec + math.max(0.0, s.firecontrol_arc_transfer_latency_sec or 0.0)
        if not ctx.has_executed_first_plasma_pierce then
            eff_spot = eff_spot + math.max(0.0, s.firecontrol_first_pierce_extra_delay_sec or 0.0)
        end
        ctx.set_state("has_executed_first_plasma_pierce", true)
        if eff_spot > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, eff_spot), 3))
        end
        ctx.emit("M5")
        local post_dwell = s.firecontrol_post_cut_dwell_sec or 0.0
        if post_dwell > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, post_dwell), 3))
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "coaxial_preamble" then
        ctx.emit("H0")
        return {}
    elseif p == "coaxial_touch_off" then
        ctx.emit_firecontrol_probe()
        local surf_z = ctx.entry_surface_zm or 0.0
        if math.abs(surf_z) > 1e-6 then
            ctx.emit("G92 Z" .. fmt_u(ctx, surf_z))
        end
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("(SCRIBE ON)")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("(SCRIBE OFF)")
        return {}
    end
    return nil
end
