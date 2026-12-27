-- grblHAL 32-Bit Plasma + Rotary Post-Processor

post = {
    api_version = 2,
    id = "grblhal",
    name = "grblHAL Plasma",
    description = "32-bit grblHAL Plasma + Rotary ($674 virtual ports P2/P3, optional G187 accuracy/blending, M67/M68 E3 small-hole override, G38.2 probing, and stroke-only G93).",
    file_extension = "nc",
    base_dialect = "grblhal",
    comment_style = "parens",
    percent_framing = "none",
    trailing_newline = false,
    max_line_length = 255,
    strip_realtime_chars = true,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "inverse_time_g93",
    g93_scope = "stroke_only",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    dwell_unit = "seconds",
    z_model = "explicit",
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
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M2", "M02"},
}

local function fmt_u(ctx, val_mm)
    return rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
end

local function fmt_trim_u(ctx, val_mm)
    local s = rc.fmt(val_mm / ctx.unit_scale_mm, ctx.linear_decimals)
    if string.find(s, ".", 1, true) then
        local idx = #s
        while idx > 1 and string.sub(s, idx, idx) == "0" do
            idx = idx - 1
        end
        if string.sub(s, idx, idx) == "." then
            idx = idx - 1
        end
        s = string.sub(s, 1, idx)
    end
    return s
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

local function immediate_thc_lock_line(s)
    return s.grblhal_use_virtual_ports_p2 and "M64 P2 (THC Lock)" or "M65 P0 (THC Lock)"
end

local function synced_thc_lock_line(s)
    return s.grblhal_use_virtual_ports_p2 and "M62 P2 (THC Lock)" or "M63 P0 (THC Lock)"
end

local function synced_thc_unlock_line(s)
    return s.grblhal_use_virtual_ports_p2 and "M63 P2 (THC Unlock)" or "M62 P0 (THC Unlock)"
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

function on_capabilities(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    return {
        uses_controller_small_hole_feed_override = s.grblhal_emit_feed_override_e3 == true,
        uses_explicit_ihs_for_edge_start = true,
        can_modulate_mid_contour_thc = (not ctx.feat_dynamic_z) or is_structural_4d,
        g94_restore_line = g94_restore_line(ctx),
        cut_z_mode = "surface_plus_cut",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G17 G40 G49")
        ctx.emit("G94")
        local g187_mode = tonumber(s.grblhal_g187_mode or (ctx.options and ctx.options.grblhal_g187_mode) or 0) or 0
        if g187_mode >= 1 and g187_mode <= 3 then
            local p_mode = rc.round(g187_mode)
            local tol_mm = tonumber(s.grblhal_g187_tolerance_mm or (ctx.options and ctx.options.grblhal_g187_tolerance_mm) or 0.05) or 0.05
            local max_tol_mm = ctx.is_imperial and (2.0 * 25.4) or 50.0
            if tol_mm > 0.0 then
                local clamped_mm = math.min(tol_mm, max_tol_mm)
                ctx.emit("G187 P" .. tostring(p_mode) .. " E" .. fmt_trim_u(ctx, clamped_mm))
            else
                ctx.emit("G187 P" .. tostring(p_mode))
            end
        end
        -- Standalone M-code blocks only (combining M-codes on one line triggers grblHAL error:36).
        if s.grblhal_use_virtual_ports_p2 then
            if s.use_controller_material_table then
                ctx.emit("M190 P" .. tostring(math.max(1, rc.round(s.controller_material_number))))
            else
                ctx.emit("M190 P-1")
            end
            ctx.emit("M65 P3")
        elseif s.use_controller_material_table then
            ctx.emit("M190 P" .. tostring(math.max(1, rc.round(s.controller_material_number))))
        end
        if s.grblhal_emit_feed_override_e3 then
            ctx.emit("M68 E3 Q100")
        end
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("active_feed_is_g93", false)
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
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
        if s.grblhal_use_virtual_ports_p2 then
            ctx.emit("M65 P2 (THC Unlock)")
        end
        ctx.emit("G92.1")
        ctx.emitted_z = ez
        ctx.active_feed_is_g93 = active_g93
        modulo_rotary_reset(ctx, ctx.safe_z, true)
        if ctx.pause_at_program_end then
            ctx.emit("M0 (Pause)")
        end
        ctx.emit("M30")
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "between" then
        modulo_rotary_reset(ctx, ctx.safe_z, false)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        ctx.emit_explicit_probe(ctx.pierce_surface_z)
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        local fire_z = (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", fire_z)

        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        ctx.emit(immediate_thc_lock_line(s))
        if ctx.is_small_hole and s.grblhal_emit_feed_override_e3 then
            ctx.emit("M67 E3 Q60")
        end
        ctx.emit("M3")
        if ctx.effective_dwell_sec > 0 then
            ctx.emit("G4 P" .. rc.fmt(math.max(0.0, ctx.effective_dwell_sec), 3))
        end
        local preserved_z = fire_z
        if ctx.should_emit_vertical_plunge then
            local cut_z = ctx.entry_z + s.cut_height
            ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", cut_z)
            preserved_z = cut_z
        end
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
            ctx.set_state("invalidate_modal", true)
            ctx.set_state("emitted_z", preserved_z)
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
            ctx.emit(immediate_thc_lock_line(s))
            locked = true
        end
        ctx.emit("M5")
        if ctx.is_small_hole and s.grblhal_emit_feed_override_e3 then
            ctx.emit("M68 E3 Q100")
        end
        if ctx.is_rotary_g93 then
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
        ctx.emit(synced_thc_lock_line(ctx.settings))
        return {}
    elseif p == "unlock" then
        ctx.emit(synced_thc_unlock_line(ctx.settings))
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        if ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        ctx.emit_explicit_probe(ctx.target_z)
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        ctx.emit(immediate_thc_lock_line(s))
        ctx.emit("M3")
        ctx.emit("G4 P" .. rc.fmt(math.max(0.0, ctx.spot_sec), 3))
        ctx.emit("M5")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        return {}
    elseif p == "coaxial_touch_off" then
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        local surf_z = ctx.entry_surface_zm or 0.0
        if math.abs(surf_z) > 1e-6 then
            ctx.emit_explicit_probe(surf_z)
        else
            ctx.emit_raw_probe_zero()
        end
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
