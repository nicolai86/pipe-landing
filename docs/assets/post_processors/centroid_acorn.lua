-- Centroid Acorn CNC12 v5.4+ Plasma Post-Processor

post = {
    api_version = 2,
    id = "centroid_acorn",
    name = "Centroid Acorn CNC12",
    description = "Centroid Acorn CNC12 v5.4+ Plasma with semicolon-only comments, Regime A (2D Flat M65/M61/M62) vs Regime B (3D/4D M150 macro, G92 Z, M36 ATHC, and G93.1).",
    file_extension = "nc",
    base_dialect = "centroid_acorn",
    comment_style = "semicolon",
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
    z_model = "controller",
    supports_hardware_kerf = false,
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
}

local BANNED_TOUCH_OFF_MCODES = {
    [37] = true,
    [38] = true,
    [61] = true,
    [62] = true,
    [63] = true,
    [64] = true,
    [65] = true,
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

local function normalize_touch_off_macro(raw)
    if raw == nil then
        return "M150"
    end
    local trimmed = raw:gsub("^%s+", ""):gsub("%s+$", "")
    local upper = string.upper(trimmed)
    local num_str = string.match(upper, "^M(%d+)$")
    if num_str ~= nil then
        local m_num = tonumber(num_str)
        if m_num ~= nil then
            return "M" .. tostring(math.floor(m_num))
        end
    end
    return upper
end

local function uses_regime_b(ctx)
    return (not ctx.is_flat) or (ctx.program_requires_dynamic_z == true)
end

local function g93_cmd(s)
    return (s.acorn_use_smoothed_g93_1 ~= false) and "G93.1" or "G93"
end

local function g94_restore_line(ctx)
    return "G94 F" .. fmt_feed(ctx, ctx.settings.feed_rate)
end

local function z_origin_offset_mm(stock, s)
    if not s.acorn_use_centerline_z_zero then
        return 0.0
    end
    local prof = stock.profile
    if prof == "flat" then
        return 0.0
    elseif prof == "round" then
        local od = stock.od or math.max(stock.od_x or 50.0, stock.od_y or 50.0)
        return od / 2.0
    else
        return (stock.od_y or stock.od or 50.0) / 2.0
    end
end

local function rotary_unwind_and_rezero(ctx, safe_z)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.emitted_z == nil or math.abs(ctx.emitted_z - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    local current_a = ctx.last_a or 0.0
    if math.abs(current_a) < 360.0 then
        return
    end
    local nearest_rev = rc.round(current_a / 360.0) * 360.0
    if math.abs(current_a - nearest_rev) > 1e-3 then
        ctx.emit("G0 " .. ctx.rotary_axis_letter .. fmt_deg(nearest_rev))
    end
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. "0.000")
    ctx.set_state("rotary_g92_offset_delta", nearest_rev)
    ctx.set_state("last_a", 0.0)
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", safe_z)
end

function on_validate(ctx)
    local norm = normalize_touch_off_macro(ctx.settings.acorn_rotary_touch_off_macro)
    if norm == "" then
        return "Centroid Acorn rotary touch-off macro cannot be empty (expected e.g. M150)."
    end
    local num_str = string.match(norm, "^M(%d+)$")
    if num_str == nil then
        return "Centroid Acorn rotary touch-off macro '" .. norm .. "' must use M<digits> syntax (e.g. M150)."
    end
    local m_num = tonumber(num_str)
    if m_num == nil then
        return "Centroid Acorn rotary touch-off macro '" .. norm .. "' must use M<digits> syntax (e.g. M150)."
    end
    if BANNED_TOUCH_OFF_MCODES[m_num] then
        return "Centroid Acorn rotary touch-off macro '" .. norm .. "' conflicts with reserved CNC12 M-codes (banned: M37/M38 Laser Safety Interlock, M61-M65 Wizard Plasma outputs 1-5)."
    end
    return nil
end

function on_capabilities(ctx)
    local s = ctx.settings
    local regime_b = uses_regime_b(ctx)
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    return {
        z_origin_offset_mm = z_origin_offset_mm(ctx.stock, s),
        sim_z_model = regime_b and "EXPLICIT" or "PIERCE_DELTA",
        g93_enter_command = g93_cmd(s),
        g94_restore_line = g94_restore_line(ctx),
        should_omit_safe_z_retract = not regime_b,
        uses_explicit_ihs_for_edge_start = regime_b,
        can_modulate_mid_contour_thc = (not feat_dyn_z) or is_structural_4d,
        post_ramp_thc_unlock = "constant_z_first_segment",
        cut_z_mode = regime_b and "surface_plus_cut_with_z_origin" or "none",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        local unit_desc = ctx.is_imperial and "inch mode" or "metric mode"
        local is_regime_b = uses_regime_b(ctx)

        if is_regime_b then
            ctx.emit("G54 ; Work coordinate offset")
        end
        ctx.emit("G17 ; XY plane")
        ctx.emit(ctx.unit_word .. " ; " .. unit_desc)
        ctx.emit("G90 ; absolute positioning")
        ctx.emit("G94")
        ctx.emit("G64 ON ; Centroid CNC12 Plasma Smoothing ON")
        local post_probe_offset_mm = math.max(0.0, s.acorn_post_probe_z_offset_mm or 0.0)
        if post_probe_offset_mm > 1e-6 then
            local unit_label = ctx.is_imperial and "in" or "mm"
            ctx.emit("; Post-probe Z switch offset: " .. fmt_u(ctx, post_probe_offset_mm) .. " " .. unit_label)
        end
        if (not is_regime_b) or s.use_controller_material_table then
            ctx.emit("M65 ; Load active Material Profile from CNC12 Profile Manager")
        end
        if is_regime_b then
            ctx.emit("M36 ; Hold ATHC")
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
            if (not ctx.is_flat) and (not ctx.use_y_wrap) then
                ctx.emit(ctx.rotary_zero_line)
            end
        end
        return {}
    elseif p == "footer" then
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
        end
        if uses_regime_b(ctx) then
            if (not ctx.is_flat) and (not ctx.use_y_wrap) then
                rotary_unwind_and_rezero(ctx, ctx.safe_z)
            elseif ctx.emitted_z == nil or math.abs(ctx.emitted_z - ctx.safe_z) > 1e-4 then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
            if not ctx.has_executed_first_plasma_pierce then
                ctx.emit("M35 ; Release ATHC")
            end
        end
        ctx.emit("G64 OFF ; Centroid CNC12 Plasma Smoothing OFF")
        if ctx.pause_at_program_end then
            ctx.emit("M0 ; Pause")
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
        rotary_unwind_and_rezero(ctx, ctx.safe_z)
        ctx.emit("; Pack X-station transition: next M150 probe cancels tube bow")
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        if not uses_regime_b(ctx) then
            if ctx.is_small_hole and (not ctx.is_plasma_mark) and s.enable_dynamic_thc then
                ctx.emit("M61")
                ctx.emit("M36 ; Hold ATHC")
                return { initial_thc_locked = true }
            end
            ctx.emit("M61")
            return { initial_thc_locked = false }
        end

        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end

        local macro = normalize_touch_off_macro(s.acorn_rotary_touch_off_macro)
        local z_origin = z_origin_offset_mm(ctx.stock, s)
        local post_probe_offset_mm = math.max(0.0, s.acorn_post_probe_z_offset_mm or 0.0)

        ctx.emit(macro .. " ; Touch-off macro")
        ctx.emit("G92 Z" .. fmt_u(ctx, z_origin + ctx.pierce_surface_z - post_probe_offset_mm))
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local fire_z = z_origin + (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
        ctx.set_state("emitted_z", fire_z)
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end
        ctx.emit("M36 ; Hold ATHC")
        ctx.emit("M3")

        -- CNC12 G4 P requires decimal seconds in [0.01, 327.67] and must never omit P.
        local clamped_dwell = rc.clamp(ctx.effective_dwell_sec, 0.01, 327.67)
        ctx.emit("G4 P" .. rc.fmt(clamped_dwell, 2))

        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, z_origin + ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
        end
        if ctx.is_rotary_g93 then
            ctx.emit(g93_cmd(s))
            ctx.set_state("active_feed_is_g93", true)
        end
        ctx.set_state("invalidate_modal", true)
        return { initial_thc_locked = true }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        if not uses_regime_b(ctx) then
            if ctx.thc_locked == true then
                ctx.emit("M62")
                ctx.emit("M35 ; Release ATHC")
            else
                ctx.emit("M62")
            end
            return { thc_locked = false }
        end
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        ctx.emit("M5")
        if ctx.thc_locked == true then
            ctx.emit("M35 ; Release ATHC")
        end
        return { thc_locked = false }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("M36 ; Hold ATHC")
        return {}
    elseif p == "unlock" then
        ctx.emit("M35")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        ctx.emit("M64")
        if uses_regime_b(ctx) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", ctx.safe_z)
        else
            ctx.set_state("invalidate_modal", true)
        end
        return {}
    elseif p == "coaxial_touch_off" then
        local s = ctx.settings
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
        end
        local macro = normalize_touch_off_macro(s.acorn_rotary_touch_off_macro)
        local offset_mm = math.max(0.0, s.acorn_post_probe_z_offset_mm or 0.0)
        local surf_z = z_origin_offset_mm(ctx.stock, s) + (ctx.entry_surface_zm or 0.0)
        ctx.emit(macro .. " ; Touch-off macro")
        ctx.emit("G92 Z" .. fmt_u(ctx, surf_z - offset_mm))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", surf_z - offset_mm)
        return {}
    elseif p == "coaxial_postamble" then
        -- Centroid CNC12 does not support G92.1/G92.2/G92.3; never emit them.
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M39 ; Pneumatic Scribe ON")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M40 ; Pneumatic Scribe OFF")
        return {}
    end
    return nil
end
