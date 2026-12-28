-- ArtSoft Mach3 Plasma Post-Processor

post = {
    api_version = 2,
    id = "mach3",
    name = "Mach3 Plasma",
    description = "ArtSoft Mach3 Plasma with G31 surface probing, M11P#/M10P# / CandCNC DTHC / ESS Proma THC topologies, G93 rotary deadband, % framing, and G41/G42 P<radius> kerf.",
    file_extension = "tap",
    base_dialect = "mach3",
    comment_style = "parens",
    percent_framing = "both",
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
    supports_scribe_g52 = false,
    bakes_scribe_xy_offset = true,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.002,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G31",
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

local function trim(s)
    return (s or ""):gsub("^%s+", ""):gsub("%s+$", "")
end

local function g94_restore_line(ctx)
    return "G94 F" .. fmt_feed(ctx, ctx.settings.feed_rate)
end

local function m11m10_pin(s)
    return rc.round(rc.clamp(s.mach3_thc_pin or 1, 1, 6))
end

local function m11m10_lock_code(s)
    local pin = m11m10_pin(s)
    if s.mach3_invert_m11_m10_polarity then
        return "M10P" .. tostring(pin) .. " (THC Lock)"
    end
    return "M11P" .. tostring(pin) .. " (THC Lock)"
end

local function m11m10_unlock_code(s)
    local pin = m11m10_pin(s)
    if s.mach3_invert_m11_m10_polarity then
        return "M11P" .. tostring(pin) .. " (THC Unlock)"
    end
    return "M10P" .. tostring(pin) .. " (THC Unlock)"
end

local function candcnc_off_code(s)
    return s.mach3_invert_candcnc_polarity and "S20 (DTHC OFF)" or "S10 (DTHC OFF)"
end

local function candcnc_on_code(s)
    return s.mach3_invert_candcnc_polarity and "S10 (DTHC ON)" or "S20 (DTHC ON)"
end

local function modulo_rotary_reset_lines(ctx)
    if ctx.is_flat or ctx.use_y_wrap then
        return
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
    end
end

function on_capabilities(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local mode = s.mach3_thc_mode or "m11_m10_sync"
    local can_mod = ((not ctx.feat_dynamic_z) or is_structural_4d) and (mode == "m11_m10_sync" or mode == "candcnc_dthc_dcc")
    return {
        uses_explicit_ihs_for_edge_start = true,
        forces_g31_before_every_pierce = (mode == "ess_proma_sd"),
        splits_final_cut_segment_before_m5 = (mode == "m11_m10_sync"),
        can_modulate_mid_contour_thc = can_mod,
        post_ramp_thc_unlock = "constant_z_first_segment",
        g94_restore_line = g94_restore_line(ctx),
        hardware_kerf_format = "inline_radius",
        cut_z_mode = "surface_plus_cut",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble_post_sim" then
        local s = ctx.settings
        ctx.emit("(CONFIG: Mach3 R3.043.062 | Licensed Help->About [No Demo] | G04 Dwell in ms=UNCHECKED | Spindle Delays=0 | LookAhead=200 | Plasma Mode & CV Dist=UNCHECKED | CV Feedrate=OFF)")
        if not ctx.is_flat then
            if ctx.is_rotary_g93 then
                ctx.emit("(CONFIG: G93 Inverse-Time Rotary | UNCHECK Use Radius for Feedrate | UNCHECK Rot 360 rollover & Ang Short Rot on G0)")
            else
                ctx.emit("(CONFIG: G94 Rotary | CHECK A-Rotations Enabled & Use Radius for Feedrate | Rotation Radius=+0.0001 [never 0.000] | UNCHECK Rot 360 & Ang Short Rot)")
            end
        end
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        if mode == "m11_m10_sync" then
            local pin = m11m10_pin(s)
            ctx.emit("(CONFIG: THC=M11/M10 Pin P" .. tostring(pin) .. " | Bind ESS Plugin M11P#/M10P# to Output #" .. tostring(pin) .. " [separate from M3/M5])")
        elseif mode == "candcnc_dthc_dcc" then
            ctx.emit("(CONFIG: THC=CandCNC DTHC DCC | S900 Auto | S10/S20 Zero-Pause Switch)")
        elseif mode == "ess_proma150_tmc3in1" then
            ctx.emit("(CONFIG: THC=ESS Proma150/TMC3in1 | Stationary M102/M101 | M102 forced on holes/ramps/4D)")
        elseif mode == "ess_proma_sd" then
            ctx.emit("(CONFIG: THC=ESS Proma SD | G31+G92 every pierce | Aux bypass relay on 3D/4D)")
        end
        return {}
    elseif p == "preamble" then
        local s = ctx.settings
        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G91.1 G17 G40 G49 G64")
        ctx.emit("G94")
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        if mode == "candcnc_dthc_dcc" then
            ctx.emit("S900 (CandCNC DTHC Auto)")
            ctx.emit(candcnc_off_code(s))
            if s.mach3_emit_candcnc_voltage and (ctx.arc_volts or 0.0) > 0.0 then
                ctx.emit("S" .. tostring(3000 + rc.round(ctx.arc_volts)) .. " (Target Tip Volts)")
            end
        elseif mode == "ess_proma150_tmc3in1" then
            ctx.emit("M102 (THC OFF)")
        end
        ctx.set_state("active_feed_is_g93", false)
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        if ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        modulo_rotary_reset_lines(ctx)
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        if mode == "m11_m10_sync" then
            -- Mach3 M10P# latches synchronously on the next axis move; emit unlock + upward
            -- safe-Z trigger move before M30 so Output #P is never left locked active at EOF.
            ctx.emit(m11m10_unlock_code(s))
            local trigger_z = ctx.safe_z
            if ctx.emitted_z ~= nil and math.abs(ctx.emitted_z - trigger_z) < 1e-4 then
                trigger_z = ctx.safe_z + 0.050
            end
            ctx.emit("G0 Z" .. fmt_u(ctx, trigger_z))
            ctx.set_state("emitted_z", trigger_z)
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
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        modulo_rotary_reset_lines(ctx)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local mode = s.mach3_thc_mode or "m11_m10_sync"

        ctx.emit_explicit_probe(ctx.pierce_surface_z)
        if mode == "m11_m10_sync" then
            -- Mach3 M11/M10 executes synchronously on the next axis move.
            -- Arm THC Lock BEFORE G0 Z<pierceHeight> so Output #P latches ON during the
            -- pierce-height move and THC is already locked throughout M3 + pierce dwell.
            ctx.emit(m11m10_lock_code(s))
        end

        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        ctx.emit("G0 Z" .. fmt_u(ctx, (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h))
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        local initial_locked = true
        if mode == "m11_m10_sync" then
            initial_locked = true
        elseif mode == "candcnc_dthc_dcc" then
            ctx.emit(candcnc_off_code(s))
            initial_locked = true
        elseif mode == "ess_proma150_tmc3in1" then
            local force_disable = ctx.feat_dynamic_z or ctx.is_small_hole or ctx.is_plasma_mark or ctx.is_entry_ramped or (not s.enable_dynamic_thc) or (not ctx.is_flat)
            ctx.emit(force_disable and "M102 (THC OFF)" or "M101 (THC ON)")
            initial_locked = force_disable
        elseif mode == "ess_proma_sd" then
            local needs_bypass = ctx.is_entry_ramped or ctx.feat_dynamic_z or (not ctx.is_flat) or ctx.is_small_hole or ctx.is_plasma_mark or (not s.enable_dynamic_thc)
            local on_code = trim(s.mach3_proma_sd_bypass_on_mcode)
            if needs_bypass and on_code ~= "" then
                ctx.emit(on_code .. " (Proma SD Bypass ON)")
            end
            initial_locked = needs_bypass
        end

        ctx.emit("M3")
        if ctx.effective_dwell_sec > 0 then
            ctx.emit("G04 P" .. rc.fmt(math.max(0.0, ctx.effective_dwell_sec), 3))
        end
        if ctx.should_emit_vertical_plunge then
            ctx.emit("G1 Z" .. fmt_u(ctx, ctx.entry_z + s.cut_height) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            ctx.set_state("invalidate_modal", true)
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
    if p == "torch_off" then
        local s = ctx.settings
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        local locked = ctx.thc_locked == true

        if mode == "m11_m10_sync" then
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
                ctx.set_state("invalidate_modal", true)
            end
            return { thc_locked = true }
        elseif mode == "candcnc_dthc_dcc" then
            if not locked then
                ctx.emit(candcnc_off_code(s))
            end
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
                ctx.set_state("invalidate_modal", true)
            end
            return { thc_locked = true }
        elseif mode == "ess_proma150_tmc3in1" then
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
                ctx.set_state("invalidate_modal", true)
            end
            if not locked then
                ctx.emit("M102 (THC OFF)")
            end
            return { thc_locked = true }
        elseif mode == "ess_proma_sd" then
            ctx.emit("M5")
            if ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
                ctx.set_state("invalidate_modal", true)
            end
            local off_code = trim(s.mach3_proma_sd_bypass_off_mcode)
            if locked and off_code ~= "" then
                ctx.emit(off_code .. " (Proma SD Bypass OFF)")
            end
            return { thc_locked = false }
        end

        ctx.emit("M5")
        return { thc_locked = locked }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        local s = ctx.settings
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        if mode == "m11_m10_sync" then
            ctx.emit(m11m10_lock_code(s))
        elseif mode == "candcnc_dthc_dcc" then
            ctx.emit(candcnc_off_code(s))
        end
        return {}
    elseif p == "unlock" then
        local s = ctx.settings
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        if mode == "m11_m10_sync" then
            ctx.emit(m11m10_unlock_code(s))
        elseif mode == "candcnc_dthc_dcc" then
            ctx.emit(candcnc_on_code(s))
        end
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        local s = ctx.settings
        ctx.emit_explicit_probe(ctx.target_z)
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        local mode = s.mach3_thc_mode or "m11_m10_sync"
        local bypass_off_line = nil
        if mode == "candcnc_dthc_dcc" then
            ctx.emit(candcnc_off_code(s))
        elseif mode == "ess_proma150_tmc3in1" then
            ctx.emit("M102 (THC OFF)")
        elseif mode == "ess_proma_sd" then
            local on_code = trim(s.mach3_proma_sd_bypass_on_mcode)
            if on_code ~= "" then
                ctx.emit(on_code .. " (Proma SD Bypass ON)")
                local off_code = trim(s.mach3_proma_sd_bypass_off_mcode)
                if off_code ~= "" then
                    bypass_off_line = off_code .. " (Proma SD Bypass OFF)"
                end
            end
        end
        ctx.emit("M3")
        ctx.emit("G04 P" .. rc.fmt(math.max(0.0, ctx.spot_sec), 3))
        ctx.emit("M5")
        if bypass_off_line ~= nil then
            ctx.emit(bypass_off_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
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
