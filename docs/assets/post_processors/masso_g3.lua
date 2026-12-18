-- MASSO G3 Touch + MASSO DTHC Plasma Post-Processor

post = {
    api_version = 2,
    id = "masso_g3",
    name = "MASSO G3 Touch",
    description = "MASSO G3 Touch + MASSO DTHC Plasma supporting parameterized G200 auto-IHS, Hybrid Option B1 3D ramps (C=P, M666/M667), Bare G200 + explicit G38.2/G92 Z for 4D/external THC, T112/T111 tool swaps, and M30 L bar-advance loops.",
    file_extension = "nc",
    base_dialect = "masso_g3",
    comment_style = "parens",
    percent_framing = "none",
    trailing_newline = false,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "inverse_time_g93",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    dwell_unit = "milliseconds",
    z_model = "controller",
    supports_hardware_kerf = false,
    supports_scribe_g52 = false,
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

local function format_dwell(seconds)
    local ms = math.max(1, math.floor(rc.round(seconds * 1000.0)))
    return "G04 P" .. tostring(ms)
end

-- Bare G200 (explicit G38.2 + G92 Z + G04 + G1 Z) is used for:
-- - External Up/Down THC (external_up_down_thc)
-- - Non-flat, non-round rotary stock (Square/Rect HSS, Angle, Channel, I-Beam)
-- - Eccentric bevels on round stock
-- - 3D ramp lead-ins unless Hybrid Option B1 (masso_dthc_auto_ihs + hybrid_c_equals_p_dthc + inline positive arc_volts) applies.
local function uses_bare_g200(ctx)
    local s = ctx.settings
    if s.masso_thc_mode == "external_up_down_thc" then
        return true
    end
    local prof = ctx.stock.profile
    if (prof ~= "flat" and prof ~= "round") or (ctx.program_has_non_flat_non_round_stock == true) then
        return true
    end
    if s.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature or (ctx.program_has_eccentric_bevel == true) then
        return true
    end
    if ctx.program_has_non_ramp_dynamic_z == true then
        return true
    end
    if ctx.program_requires_dynamic_z == true then
        local volts = ctx.arc_volts or 0.0
        local can_hybrid_b1 = (s.masso_thc_mode == "masso_dthc_auto_ihs")
            and (s.masso_3d_ramp_strategy == "hybrid_c_equals_p_dthc")
            and (not s.use_controller_material_table)
            and (volts > 0.0)
        return not can_hybrid_b1
    end
    return false
end

local function format_g200_line(ctx, use_base_settings)
    local s = (use_base_settings and ctx.base_settings) or ctx.settings
    local probe_f = fmt_feed(ctx, s.probe_feed_rate_mm_min or 1000.0)
    local pierce_sec = use_base_settings
        and (ctx.base_effective_pierce_time_sec or s.pierce_time_seconds)
        or (ctx.effective_pierce_time_sec or s.pierce_time_seconds)
    local pierce_ms = math.floor(rc.round(math.max(0.0, pierce_sec * 1000.0)))
    local resolved_volts = (use_base_settings and ctx.base_arc_volts) or ctx.arc_volts or 0.0
    local volts_int = 0
    if s.masso_thc_mode ~= "fixed_height_no_thc" and (not s.use_controller_material_table) and resolved_volts > 0.0 then
        volts_int = math.floor(rc.round(resolved_volts))
    end
    -- In Hybrid Option B1 (dynamic-Z 3D ramp on flat/concentric round), set C == P so M3 holds
    -- at pierce_height and the G1 ramp descends smoothly to cut_height under M666 before M667 unlocks.
    local c_height_mm = ctx.program_requires_dynamic_z and s.pierce_height or s.cut_height
    local o_flag = s.masso_use_ohmic_touch_off and 1 or 0
    local s_flag = s.masso_stop_after_pierce_s1 and 1 or 0
    return "G200"
        .. " F" .. probe_f
        .. " P" .. fmt_u(ctx, s.pierce_height)
        .. " D" .. tostring(pierce_ms)
        .. " C" .. fmt_u(ctx, c_height_mm)
        .. " V" .. tostring(volts_int)
        .. " A0"
        .. " O" .. tostring(o_flag)
        .. " S" .. tostring(s_flag)
end

local function format_g200_mark_line(ctx)
    local s = ctx.settings
    local probe_f = fmt_feed(ctx, s.probe_feed_rate_mm_min or 1000.0)
    local mark_h = (s.plasma_mark_height and s.plasma_mark_height > 0.0) and s.plasma_mark_height or s.cut_height
    local o_flag = s.masso_use_ohmic_touch_off and 1 or 0
    local s_flag = s.masso_stop_after_pierce_s1 and 1 or 0
    return "G200"
        .. " F" .. probe_f
        .. " P" .. fmt_u(ctx, mark_h)
        .. " D0"
        .. " C" .. fmt_u(ctx, mark_h)
        .. " V0"
        .. " A0"
        .. " O" .. tostring(o_flag)
        .. " S" .. tostring(s_flag)
end

local function thc_unlock_command(ctx)
    local raw = ctx.settings.masso_thc_z_feed_mm_min
    local norm = 500.0
    if raw ~= nil and raw > 0.0 then
        norm = rc.clamp(raw, 10.0, 5000.0)
    end
    return "M667 F" .. fmt_feed(ctx, norm)
end

-- Safe software modulo-360° A-axis coordinate reset via `G92 A<mod360>`.
-- NEVER emits mechanical homing (`G91 / G28 A0`) with stock clamped in the chuck.
local function modulo_rotary_reset(ctx, after_g92_cancel)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
        ctx.emit("G94")
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local base_a = ctx.last_a or 0.0
    local g92_off = ctx.rotary_g92_offset_deg or 0.0
    local raw_a = base_a + (after_g92_cancel and g92_off or 0.0)
    local mod_deg = raw_a % 360.0
    if mod_deg < 0.0 then
        mod_deg = mod_deg + 360.0
    end
    if math.abs(mod_deg) < 1e-4 or math.abs(mod_deg - 360.0) < 1e-4 then
        mod_deg = 0.0
    end
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
    if after_g92_cancel then
        ctx.set_state("rotary_g92_offset_deg", raw_a - mod_deg)
        ctx.rotary_g92_offset_deg = raw_a - mod_deg
    else
        ctx.set_state("rotary_g92_offset_delta", raw_a - mod_deg)
        ctx.rotary_g92_offset_deg = g92_off + (raw_a - mod_deg)
    end
    ctx.set_state("last_a", mod_deg)
    ctx.last_a = mod_deg
    ctx.set_state("invalidate_modal", true)
end

-- Emits `G92.1` and resynchronizes software rotary modulo state whenever `G92.1` cancels a
-- prior `G92 <axis><mod>` offset on a rotary job.
local function g92_cancel_and_resync_rotary(ctx)
    ctx.emit("G92.1")
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    local prev_offset = ctx.rotary_g92_offset_deg or 0.0
    ctx.set_state("rotary_g92_offset_deg", 0.0)
    ctx.rotary_g92_offset_deg = 0.0
    if math.abs(prev_offset) > 1e-4 then
        local raw_a = (ctx.last_a or 0.0) + prev_offset
        local mod_deg = raw_a % 360.0
        if mod_deg < 0.0 then
            mod_deg = mod_deg + 360.0
        end
        if math.abs(mod_deg) < 1e-4 or math.abs(mod_deg - 360.0) < 1e-4 then
            mod_deg = 0.0
        end
        ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
        ctx.set_state("rotary_g92_offset_deg", raw_a - mod_deg)
        ctx.rotary_g92_offset_deg = raw_a - mod_deg
        ctx.set_state("last_a", mod_deg)
        ctx.last_a = mod_deg
    end
end

function on_capabilities(ctx)
    local s = ctx.settings
    local bare = uses_bare_g200(ctx)
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    local can_mod_mid = false
    if s.masso_thc_mode == "masso_dthc_auto_ihs" then
        can_mod_mid = not bare
    elseif s.masso_thc_mode == "external_up_down_thc" then
        can_mod_mid = not feat_dyn_z
    end
    local cut_z_mode = "none"
    if ctx.program_requires_dynamic_z == true then
        cut_z_mode = bare and "surface_plus_cut" or "explicit_delta"
    end
    return {
        sim_z_model = bare and "EXPLICIT" or "PIERCE_DELTA",
        uses_external_z_datum = (s.masso_thc_mode == "masso_dthc_auto_ihs") and (not bare),
        effective_float_switch_offset_mm = s.masso_use_ohmic_touch_off and 0.0 or (s.float_switch_offset_mm or 0.0),
        should_omit_safe_z_retract = (not bare) and (not (ctx.has_executed_first_plasma_pierce == true)),
        splits_final_cut_segment_before_m5 = (s.masso_thc_mode ~= "fixed_height_no_thc"),
        post_ramp_thc_unlock = (not bare) and "first_segment" or "none",
        uses_explicit_ihs_for_edge_start = bare,
        can_modulate_mid_contour_thc = can_mod_mid,
        cut_z_mode = cut_z_mode,
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        ctx.emit(ctx.unit_word)
        ctx.emit("G17")
        ctx.emit("G90")
        ctx.emit("G80")
        ctx.emit("G92.1")
        ctx.emit("M666")
        ctx.emit("G53 G0 Z" .. fmt_u(ctx, 0.0))
        ctx.emit("T112 M6 (Select MASSO Plasma Tool 112)")
        ctx.set_state("active_tool", 112)
        if uses_bare_g200(ctx) then
            ctx.emit("G200")
        else
            ctx.emit(format_g200_line(ctx))
        end
        ctx.emit("G94")
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
            ctx.set_state("invalidate_modal", true)
        end
        ctx.emit("G92.1")
        ctx.emit("G53 G0 Z" .. fmt_u(ctx, 0.0))
        local active_tool = ctx.active_tool or 112
        if active_tool ~= 112 then
            ctx.emit("T112 M6")
            ctx.set_state("active_tool", 112)
        end
        if (not ctx.is_flat) and (not ctx.use_y_wrap) then
            modulo_rotary_reset(ctx, true)
        end
        if ctx.pause_at_program_end then
            ctx.emit("M0 (pause)")
        end
        local repeat_count = s.masso_bar_advance_repeat_count or 0
        if (not ctx.is_flat) and (not ctx.use_y_wrap) and (repeat_count > 0) and (not ctx.is_pack_mode) then
            local zero_u = fmt_u(ctx, 0.0)
            ctx.emit("G0 X" .. zero_u .. " Y" .. zero_u .. " " .. ctx.rotary_axis_letter .. "0.000")
            ctx.emit("MSG Advance Tube to X0 Stop {Close Chuck Before Cycle Start}")
            ctx.emit("M0 (Pause for tube advance)")
            ctx.emit("MSG")
            ctx.emit("M30 L" .. tostring(math.floor(repeat_count)))
        else
            ctx.emit("M30")
        end
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "post_wrap" then
        if ctx.is_flat or ctx.use_y_wrap then
            return {}
        end
        local cancelled_g92 = uses_bare_g200(ctx)
        if cancelled_g92 then
            ctx.emit("G92.1")
        end
        modulo_rotary_reset(ctx, cancelled_g92)
        return {}
    end
    return nil
end

function on_feature(ctx)
    local p = ctx.phase
    if p == "ensure_plasma_tool" then
        if (ctx.active_tool or 112) == 112 then
            return {}
        end
        ctx.emit("T112 M6")
        ctx.set_state("active_tool", 112)
        if ctx.emit_g93_if_needed and ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
        end
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local is_mark = (ctx.is_plasma_mark == true)
        local mark_h = (s.plasma_mark_height and s.plasma_mark_height > 0.0) and s.plasma_mark_height or s.cut_height
        ctx.set_state("has_executed_first_plasma_pierce", true)

        if uses_bare_g200(ctx) then
            ctx.emit_explicit_probe(ctx.pierce_surface_z)
            local fire_h = is_mark and mark_h or (ctx.has_edge_start_move and s.cut_height or s.pierce_height)
            ctx.emit("G0 Z" .. fmt_u(ctx, (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h))
            if ctx.has_edge_start_move then
                ctx.emit_edge_start_move()
            end
            ctx.emit("M3")
            local final_dwell = is_mark and 0.0
                or (((ctx.is_entry_ramped == true) and (not is_mark))
                    and math.max(ctx.effective_dwell_sec, 0.40)
                    or ctx.effective_dwell_sec)
            if final_dwell > 0 then
                ctx.emit(format_dwell(final_dwell))
            end
            ctx.emit(ctx.feat_dynamic_z and "M666 (DTHC OFF - 4D Z tracking)" or "M666 (DTHC OFF - lead-in)")
            if ctx.should_emit_vertical_plunge and (not is_mark) then
                if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
                    ctx.emit("G94")
                    ctx.set_state("active_feed_is_g93", false)
                    ctx.active_feed_is_g93 = false
                end
                ctx.emit("G1 Z" .. fmt_u(ctx, ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                ctx.set_state("invalidate_modal", true)
            end
            local initial_locked = true
            if s.masso_thc_mode == "external_up_down_thc"
                and (not ctx.feat_dynamic_z)
                and (not s.enable_dynamic_thc)
                and (not ctx.is_small_hole)
                and (not is_mark) then
                ctx.emit(thc_unlock_command(ctx))
                initial_locked = false
            end
            if ctx.is_rotary_g93 then
                ctx.emit("G93")
                ctx.set_state("active_feed_is_g93", true)
                ctx.set_state("invalidate_modal", true)
            end
            return { initial_thc_locked = initial_locked }
        end

        if is_mark then
            ctx.emit(format_g200_mark_line(ctx))
            ctx.set_state("needs_post_scribe_g200", true)
        elseif ctx.needs_post_scribe_g200 == true then
            ctx.emit(format_g200_line(ctx, true))
            ctx.set_state("needs_post_scribe_g200", false)
        end
        ctx.emit("M3")
        local initial_locked = true
        if s.masso_thc_mode == "fixed_height_no_thc" then
            ctx.emit("M666 (DTHC OFF - Fixed Height)")
        elseif ctx.program_requires_dynamic_z then
            ctx.emit("M666 (DTHC OFF - lead-in)")
            if ctx.should_emit_vertical_plunge and (not is_mark) then
                if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
                    ctx.emit("G94")
                    ctx.set_state("active_feed_is_g93", false)
                    ctx.active_feed_is_g93 = false
                end
                ctx.emit("G1 Z" .. fmt_u(ctx, (ctx.entry_z - ctx.pierce_surface_z) + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                ctx.set_state("invalidate_modal", true)
            end
        elseif (not s.enable_dynamic_thc) and (not ctx.is_small_hole) and (not is_mark) then
            ctx.emit(thc_unlock_command(ctx))
            initial_locked = false
        else
            ctx.emit("M666 (DTHC OFF - lead-in)")
        end
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
        end
        return { initial_thc_locked = initial_locked }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "post_safe_z_retract" then
        if uses_bare_g200(ctx) then
            g92_cancel_and_resync_rotary(ctx)
        end
        return {}
    elseif p == "torch_off" then
        if ctx.thc_locked ~= true then
            ctx.emit("M666")
        end
        ctx.emit("M5")
        return { thc_locked = true }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("M666")
        return {}
    elseif p == "unlock" then
        local cmd = thc_unlock_command(ctx)
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.set_state("invalidate_modal", true)
            ctx.emit("G94")
            ctx.emit(cmd)
            ctx.emit("G93")
            return {}
        end
        if ctx.is_rotary_g93 then
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
            ctx.emit(cmd)
            ctx.emit("G93")
            return {}
        end
        ctx.emit(cmd)
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local needs_g200_restore = not uses_bare_g200(ctx)
        if needs_g200_restore then
            ctx.emit("G200")
            g92_cancel_and_resync_rotary(ctx)
        end
        ctx.emit("M666")
        ctx.emit_explicit_probe(ctx.target_z)
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        ctx.emit("M3")
        ctx.emit(format_dwell(ctx.spot_sec))
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        g92_cancel_and_resync_rotary(ctx)
        if needs_g200_restore then
            ctx.emit(format_g200_line(ctx, true))
            ctx.set_state("has_executed_first_plasma_pierce", false)
        end
        return {}
    elseif p == "coaxial_preamble" then
        if not uses_bare_g200(ctx) then
            ctx.emit("G200")
        end
        g92_cancel_and_resync_rotary(ctx)
        ctx.emit("M666")
        return {}
    elseif p == "coaxial_postamble" then
        g92_cancel_and_resync_rotary(ctx)
        if not uses_bare_g200(ctx) then
            ctx.set_state("needs_post_scribe_g200", true)
            ctx.set_state("has_executed_first_plasma_pierce", false)
        end
        return {}
    elseif p == "pneumatic_select" then
        local s = ctx.settings
        local ox_mm = s.scribe_offset_x_mm or 0.0
        local oy_mm = s.scribe_offset_y_mm or 0.0
        if math.abs(ox_mm) > 1e-6 or math.abs(oy_mm) > 1e-6 then
            local unit_label = ctx.is_imperial and "in" or "mm"
            ctx.emit("(REMINDER: Verify MASSO tool-table T111 X/Y offset matches X=" .. fmt_u(ctx, ox_mm) .. unit_label .. " Y=" .. fmt_u(ctx, oy_mm) .. unit_label .. ")")
        end
        ctx.emit("T111 M6 (Select MASSO Air Scribe Tool 111)")
        ctx.set_state("active_tool", 111)
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
        end
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M3 (Air Scribe ON)")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M5 (Air Scribe OFF)")
        return {}
    elseif p == "pneumatic_restore" then
        ctx.emit("T112 M6 (Restore MASSO Plasma Tool 112)")
        ctx.set_state("active_tool", 112)
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
        end
        return {}
    end
    return nil
end
