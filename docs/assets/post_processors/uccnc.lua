-- CNCdrive UCCNC Plasma Post-Processor

post = {
    api_version = 2,
    id = "uccnc",
    name = "CNCdrive UCCNC",
    description = "CNCdrive UCCNC Plasma supporting AXBB-E/UC300ETH Direct-Z, UC100 USB (0.2s dwell floor), and Neuron Lite External-Z, Inline G31+G92 or Legacy M31 IHS, M205-M212 THC state machine, and stroke-only G93.",
    file_extension = "nc",
    base_dialect = "uccnc",
    comment_style = "parens",
    percent_framing = "none",
    trailing_newline = false,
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
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = true,
    default_probe_gcode = "G31",
    dwell_g_word = "G04",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M2", "M02"},
}

-- Minimum pierce dwell floor (0.2 s / 200 ms) for USB-connected UC100 hardware so
-- Full-Speed USB HID/bulk buffering and ArcOK relay transfer stabilize before cut motion.
local UC100_MIN_PIERCE_DWELL_SEC = 0.2

-- Initial cut distance (mm) executed with M205 + M207 + M211 active before locking Z via
-- M206 on 3D ramps and 4D Z-tracked contours so UCCNC's ArcOK wait gate completes cleanly.
local ARC_OK_CHECK_MOVE_DISTANCE_MM = 0.200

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

local function is_neuron_lite(s)
    return s.uccnc_controller_hardware == "external_z_neuron_lite"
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
    return false
end

local function format_dwell(ctx, seconds)
    if ctx.settings.uccnc_dwell_units == "milliseconds" then
        local ms = math.max(1, rc.round(seconds * 1000.0))
        return "G04 P" .. tostring(ms)
    end
    return "G04 P" .. rc.fmt(math.max(0.0, seconds), 3)
end

local function emit_baseline_thc(ctx, include_m205)
    if is_neuron_lite(ctx.settings) then
        return
    end
    if include_m205 then
        ctx.emit("M205 (THC On)")
    end
    ctx.emit("M207 (THC Delay Off)")
    ctx.emit("M209 (THC Auto Off)")
    ctx.emit("M211 (THC Anti-Dive On)")
end

local function modulo_rotary_reset(ctx, after_g92_cancel)
    if ctx.is_flat or ctx.use_y_wrap then
        return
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
    if math.abs(raw_a - mod_deg) <= 1e-3 then
        return
    end
    if after_g92_cancel then
        ctx.set_state("rotary_g92_offset_deg", raw_a - mod_deg)
    else
        ctx.set_state("rotary_g92_offset_delta", raw_a - mod_deg)
    end
    ctx.set_state("last_a", mod_deg)
    ctx.set_state("invalidate_modal", true)
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
end

function on_validate(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local is_dynamic_profile = (prof ~= "flat" and prof ~= "round")
    local has_eccentric = (prof == "round") and (s.eccentric_cutting_enabled or ctx.stock.has_eccentric_feature)
    local has_3d_ramp = (ctx.has_3d_ramp == true)
    local prof_name = ctx.stock.profile_display_name or prof

    if is_neuron_lite(s) then
        if is_dynamic_profile or has_eccentric or has_3d_ramp then
            return "UCCNC External-Z (Neuron Lite) mode omits G31 probing and Z-axis THC locks (M205-M212) and supports constant-Z 2D Flat Sheet and Concentric Round Pipe only. 3D ramps and 4D Z-tracked contours (" .. prof_name .. " / eccentric bevel) require integrated Z-axis control (.axbbUC300DirectZ or .uc100USB)."
        end
        if ctx.feature_requires_dynamic_z == true then
            return "UCCNC External-Z (Neuron Lite) mode blocks 3D ramps and 4D Z-tracked contours (unsafe Z-blind G-code)."
        end
    elseif s.uccnc_ihs_mode == "legacy_m31_macro" and (is_dynamic_profile or has_eccentric) then
        return "UCCNC Legacy M31 IHS macro probes vertical Z=0 flat surfaces only and supports 2D Flat Sheet and Concentric Round Pipe. 4D Z-tracked contours (" .. prof_name .. " / eccentric bevel) require Inline G31 + G92 Z mode."
    end
    return nil
end

function on_capabilities(ctx)
    local s = ctx.settings
    local neuron = is_neuron_lite(s)
    local tracked_4d = is_4d_z_tracked(ctx)
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    return {
        sim_z_model = neuron and "CONTROLLER" or "EXPLICIT",
        uses_external_z_datum = neuron,
        should_omit_safe_z_retract = neuron,
        emits_program_end_safe_z_before_footer = not neuron,
        dwell_unit = (s.uccnc_dwell_units == "milliseconds") and "milliseconds" or "seconds",
        g94_restore_line = g94_restore_line(ctx),
        splits_final_cut_segment_before_m5 = not neuron,
        arc_ok_check_move_distance_mm = ARC_OK_CHECK_MOVE_DISTANCE_MM,
        hardware_kerf_format = "inline_radius",
        cut_z_mode = neuron and "none" or "surface_plus_cut",
        uses_explicit_ihs_for_edge_start = not neuron,
        routes_coaxial_scribe_to_pneumatic_marker = neuron,
        can_modulate_mid_contour_thc = (not neuron) and ((not tracked_4d) or is_structural_4d),
        post_ramp_thc_unlock = ((not neuron) and (not tracked_4d)) and "can_modulate_first_segment" or "none",
        requires_initial_arc_ok_check_move = (not neuron)
            and (ctx.is_plasma_cut == true)
            and s.enable_dynamic_thc
            and ((ctx.is_small_hole == true) or (ctx.feat_dynamic_z == true) or tracked_4d),
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble_post_sim" then
        local s = ctx.settings
        if s.uccnc_dwell_units == "milliseconds" then
            ctx.emit("(CONFIG CHECK: DWELL IN MILLISECONDS - CHECKBOX 212 CHECKED, Z ACCEL >= 500 MM/S2)")
        else
            ctx.emit("(CONFIG CHECK: DWELL IN SECONDS - CHECKBOX 212 UNCHECKED, Z ACCEL >= 500 MM/S2)")
        end

        local hw_label = "AXBB-E/UC300ETH"
        if s.uccnc_controller_hardware == "uc100_usb" then
            hw_label = "UC100"
        elseif s.uccnc_controller_hardware == "external_z_neuron_lite" then
            hw_label = "NEURON LITE EXTERNAL-Z"
        end

        local ihs_label = "INTEGRATED G31"
        if is_neuron_lite(s) then
            ihs_label = "EXTERNAL XY-ONLY"
        elseif s.uccnc_ihs_mode == "legacy_m31_macro" then
            ihs_label = "LEGACY M31 MACRO"
        end

        ctx.emit("(HARDWARE: " .. hw_label .. " | IHS: " .. ihs_label .. ")")
        if not s.uccnc_emit_units_code then
            ctx.emit("(UNITS CODE OMITTED BY PROFILE - VERIFY UCCNC STEPS/UNIT MATCH PART UNITS)")
        end
        return {}
    elseif p == "preamble" then
        local s = ctx.settings
        if s.uccnc_emit_units_code then
            ctx.emit(ctx.unit_word)
        end
        ctx.emit("G90 G91.1 G17 G40 G49 G64")
        ctx.emit("G92.1")
        ctx.emit("G94")
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        emit_baseline_thc(ctx, s.enable_dynamic_thc)
        if not is_neuron_lite(s) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        end
        return {}
    elseif p == "footer" then
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        ctx.emit("G92.1")
        modulo_rotary_reset(ctx, true)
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
        local neuron = is_neuron_lite(ctx.settings)
        if not neuron then
            local ez = ctx.emitted_z
            if ez == nil or math.abs(ez - ctx.safe_z) > 1e-4 then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
        end
        modulo_rotary_reset(ctx, false)
        if not neuron then
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "post_arc_ok_check" then
        ctx.set_state("thc_bilateral_locked", true)
        ctx.emit("M206 (THC Bilateral Lock)")
        return {}
    elseif p == "pierce" then
        local s = ctx.settings
        ctx.set_state("thc_bilateral_locked", false)

        if is_neuron_lite(s) then
            if ctx.has_edge_start_move then
                ctx.emit_edge_start_move()
            end
            ctx.emit("M3")
            if ctx.effective_dwell_sec > 0 then
                ctx.emit(format_dwell(ctx, ctx.effective_dwell_sec))
            end
            if ctx.is_rotary_g93 then
                ctx.emit("G93")
                ctx.set_state("invalidate_modal", true)
            end
            return { initial_thc_locked = false }
        end

        if s.uccnc_ihs_mode == "legacy_m31_macro" then
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
            end
            ctx.emit("M31")
            ctx.set_state("invalidate_modal", true)
        else
            ctx.emit_explicit_probe(ctx.pierce_surface_z)
        end
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        ctx.emit("G0 Z" .. fmt_u(ctx, (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h))
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        -- Assert pre-M3 ArcOK-safe baseline: M206 must NEVER be active before M3.
        emit_baseline_thc(ctx, s.enable_dynamic_thc and (not ctx.is_plasma_mark))
        ctx.emit("M3")

        local final_dwell = ctx.effective_dwell_sec
        if (not ctx.is_plasma_mark) and (not ctx.has_edge_start_move) and s.uccnc_controller_hardware == "uc100_usb" then
            final_dwell = math.max(final_dwell, UC100_MIN_PIERCE_DWELL_SEC)
        end
        if final_dwell > 0 then
            ctx.emit(format_dwell(ctx, final_dwell))
        end

        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
        end
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("invalidate_modal", true)
        end
        return { initial_thc_locked = true }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local s = ctx.settings
        if is_neuron_lite(s) then
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
            end
            return
        end

        if ctx.thc_bilateral_locked == true then
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
            end
            if s.enable_dynamic_thc then
                ctx.emit("M205 (THC On)")
            end
            ctx.emit("M209 (THC Auto Off)")
            ctx.emit("M211 (THC Anti-Dive On)")
            ctx.set_state("thc_bilateral_locked", false)
            return { thc_locked = true }
        end

        local locked = (ctx.thc_locked == true)
        if not locked then
            ctx.emit("M211 (THC Anti-Dive On)")
            locked = true
        end
        ctx.emit("M5")
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
        end
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        if is_neuron_lite(ctx.settings) then
            return {}
        end
        local reason = tostring(ctx.reason or "")
        if reason == "4D Z tracking" or string.find(reason, "4D", 1, true) ~= nil or string.find(reason, "dynamic", 1, true) ~= nil then
            ctx.set_state("thc_bilateral_locked", true)
            ctx.emit("M206 (THC Bilateral Lock)")
            return {}
        end
        ctx.emit("M211 (THC Anti-Dive On)")
        return {}
    elseif p == "unlock" then
        if is_neuron_lite(ctx.settings) then
            return {}
        end
        if ctx.thc_bilateral_locked == true then
            ctx.set_state("thc_bilateral_locked", false)
            ctx.emit("M205 (THC On)")
            ctx.emit("M209 (THC Auto Off)")
            ctx.emit("M212 (THC Anti-Dive Off)")
            return {}
        end
        ctx.emit("M212 (THC Anti-Dive Off)")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        if is_neuron_lite(s) then
            ctx.emit("M3")
            ctx.emit(format_dwell(ctx, ctx.spot_sec))
            ctx.emit("M5")
            return {}
        end
        if s.uccnc_ihs_mode == "legacy_m31_macro" then
            if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
            end
            ctx.emit("M31")
            ctx.set_state("invalidate_modal", true)
        else
            ctx.emit_explicit_probe(ctx.target_z)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        ctx.emit("M211 (THC Anti-Dive On)")
        ctx.emit("M3")
        ctx.emit(format_dwell(ctx, ctx.spot_sec))
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        local s = ctx.settings
        if is_neuron_lite(s) then
            return {}
        end
        if s.uccnc_ihs_mode == "legacy_m31_macro" then
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
            end
            ctx.emit("M31")
            return {}
        end
        ctx.emit_explicit_probe(ctx.entry_surface_zm or 0.0)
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
        local gcode = (ctx.mode == "g41") and "G41" or "G42"
        local radius_mm = (ctx.kerf_diameter_mm or 0.0) * 0.5
        return { gcode, "P" .. fmt_u(ctx, radius_mm) }
    end
    return nil
end
