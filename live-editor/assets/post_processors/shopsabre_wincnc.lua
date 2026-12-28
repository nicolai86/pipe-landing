-- ShopSabre WinCNC (+ SideKick Rotary) Plasma Post-Processor

post = {
    api_version = 2,
    id = "shopsabre_wincnc",
    name = "ShopSabre WinCNC",
    description = "ShopSabre WinCNC (+ SideKick Rotary) Plasma with square-bracket comments, G22 metric mode, configurable rotary axis (A/W/B), L38.1 cut-chart setup, v3.106d inline D1/D0 THC suffix, and software G92 modulo-360 rotary unwind.",
    file_extension = "tap",
    base_dialect = "shopsabre_wincnc",
    comment_style = "brackets",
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
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = true,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G31",
    dwell_g_word = "G04",
    dwell_param_word = "X",
    program_end_codes = {"M66"},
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

local function normalize_rotary_axis(raw)
    if raw == nil then
        return "A"
    end
    local trimmed = string.upper(raw:gsub("^%s+", ""):gsub("%s+$", ""))
    if trimmed == "A" or trimmed == "W" or trimmed == "B" then
        return trimmed
    end
    return "A"
end

local function format_dwell(seconds)
    return "G04 X" .. rc.fmt(math.max(0.0, seconds), 3)
end

local function is_v3106d(s)
    return s.wincnc_thc_mode == "v3106d_continuous"
end

local function post_piece_or_end_rotary_wrap(ctx)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
        ctx.emit("G94")
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local current_a = ctx.last_a or 0.0
    local mod_deg = current_a % 360.0
    if mod_deg < 0.0 then
        mod_deg = mod_deg + 360.0
    end
    if math.abs(mod_deg) < 1e-4 or math.abs(mod_deg - 360.0) < 1e-4 then
        mod_deg = 0.0
    end
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
    ctx.set_state("rotary_g92_offset_delta", current_a - mod_deg)
    ctx.set_state("last_a", mod_deg)
    ctx.last_a = mod_deg
    ctx.set_state("invalidate_modal", true)
end

function on_capabilities(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local prog_dyn_z = (ctx.program_requires_dynamic_z == true)
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    local continuous = is_v3106d(s)
    return {
        sim_z_model = prog_dyn_z and "EXPLICIT" or "PIERCE_DELTA",
        rotary_axis_letter = normalize_rotary_axis(s.wincnc_rotary_axis_letter),
        uses_inline_thc_suffix = continuous,
        uses_inline_thc_suffix_only_mid_cut = continuous,
        post_ramp_thc_unlock = continuous and "constant_z_first_segment" or "none",
        can_modulate_mid_contour_thc = (not feat_dyn_z) or is_structural_4d,
        cut_z_mode = feat_dyn_z and "surface_plus_cut" or "none",
        uses_explicit_ihs_for_edge_start = (s.wincnc_z_control_strategy == "pattern2_direct_l38_bypass"),
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble_post_sim" then
        local s = ctx.settings
        local unit_summary = "Units=" .. (ctx.is_imperial and "G20 in" or "G22 mm") .. " | G20=in / G22=mm"
        local rotary_letter = ctx.rotary_axis_letter
        local thc_summary = is_v3106d(s)
            and "THC=v3.106d L37.2 D1/D0 + inline D1/D0"
            or "THC=Legacy L37/L36"
        ctx.emit("[CONFIG: ShopSabre WinCNC | " .. unit_summary .. " | Rotary=" .. rotary_letter .. " | " .. thc_summary .. "]")
        local is_ramp = (s.enable_3d_ramp_lead_in == true) or (s.has_3d_ramp_lead_in_override == true)
        if is_ramp and ((not s.wincnc_emit_l38_1_cut_parameters) or (not is_v3106d(s))) then
            ctx.emit("[CONFIG: 3D Ramp Fallback=Pattern 2 Direct L38 Bypass]")
        end
        return {}
    elseif p == "preamble" then
        local s = ctx.settings
        -- WinCNC uses G22 for metric millimeters (G21 is centimeters = 10x scale error!).
        local unit_word = ctx.is_imperial and "G20" or "G22"
        local modal_line = s.wincnc_emit_g9_s10_smoothing and "G90 G40 G9 S10" or "G90 G40"
        ctx.emit(unit_word)
        ctx.emit(modal_line)
        ctx.emit("M65")
        ctx.emit("G94")
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        return {}
    elseif p == "footer" then
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        post_piece_or_end_rotary_wrap(ctx)
        -- Preserve indexed stick G92 X across Pack Mode runs via L92; omit on single-part so WinCNC auto-restores pre-job G92.
        if ctx.is_pack_mode then
            ctx.emit("L92")
        end
        ctx.emit("M66")
        if ctx.pause_at_program_end then
            ctx.emit("M0 [pause]")
        end
        return {}
    end
    return nil
end

function on_piece(ctx)
    local p = ctx.phase
    if p == "post_wrap" then
        post_piece_or_end_rotary_wrap(ctx)
        return {}
    end
    return nil
end

function on_feature(ctx)
    local p = ctx.phase
    if p == "pre_cut_setup" then
        local s = ctx.settings
        if not (s.wincnc_emit_l38_1_cut_parameters and is_v3106d(s)) then
            return {}
        end
        local is_p1 = (s.wincnc_z_control_strategy == "pattern1_m61_d1_lock")
        local is_zero_plunge_ramp = (ctx.is_entry_ramped == true) and is_p1
        local use_ext_g04 = is_p1 and (s.wincnc_force_external_g04_dwell == true)
        local is_mark = (ctx.is_plasma_mark == true)
        local dwell_sec = (is_mark or is_zero_plunge_ramp or use_ext_g04)
            and 0.0
            or math.max(0.0, ctx.effective_pierce_time_sec or 0.0)
        local pierce_h = is_mark and s.plasma_mark_height or s.pierce_height
        local cut_h = is_mark and s.plasma_mark_height or (is_zero_plunge_ramp and s.pierce_height or s.cut_height)
        local lift_h = math.max(s.safe_height, ctx.safe_z)
        local cut_feed = ctx.feature_cut_feed or (is_mark and ctx.plasma_mark_feed_rate or s.feed_rate)
        local plunge_f = math.max(1.0, math.min(s.max_vel_z, cut_feed))
        local volts = is_mark and ctx.plasma_mark_voltage or (ctx.arc_volts or 0.0)
        local cut_amps = is_mark and ctx.plasma_mark_amperage or (ctx.amps or 0.0)

        local l38_line = "L38.1"
            .. " T" .. tostring(rc.round(volts))
            .. " F" .. fmt_feed(ctx, cut_feed)
            .. " W0.3"
            .. " S" .. rc.fmt(dwell_sec, 2)
            .. " E0.0"
            .. " Z" .. fmt_u(ctx, pierce_h)
            .. " R" .. fmt_u(ctx, cut_h)
            .. " L" .. fmt_u(ctx, lift_h)
            .. " N" .. fmt_feed(ctx, plunge_f)
            .. " C" .. tostring(rc.round(cut_amps))
        ctx.emit(l38_line)
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local start_locked = (ctx.feat_dynamic_z == true)
            or (ctx.is_small_hole == true)
            or (ctx.is_plasma_mark == true)
            or (ctx.is_entry_ramped == true)
            or (not s.enable_dynamic_thc)
            or (ctx.initial_thc_locked == true)

        local thc_latch_line
        if is_v3106d(s) then
            thc_latch_line = start_locked and "L37.2 D1" or "L37.2 D0"
        else
            thc_latch_line = start_locked and "L37 [THC Off]" or "L36 [THC On]"
        end

        -- Coupling guardrail: 3D ramps require L38.1 Z==R zero-plunge on Pattern 1; fall back to Pattern 2 L38 bypass otherwise.
        local use_p2_fallback = (ctx.is_entry_ramped == true)
            and ((not s.wincnc_emit_l38_1_cut_parameters) or (not is_v3106d(s)))
        local use_pattern1 = (not use_p2_fallback) and (s.wincnc_z_control_strategy == "pattern1_m61_d1_lock")

        if use_pattern1 then
            ctx.emit(thc_latch_line)
            ctx.emit("M61")
            if ((ctx.is_entry_ramped == true) or (s.wincnc_force_external_g04_dwell == true)) and (ctx.effective_dwell_sec > 0) then
                ctx.emit(format_dwell(ctx.effective_dwell_sec))
            end
            if ctx.feat_dynamic_z then
                -- M61 probes the physical steel surface (`pierce_surface_z`), fires, and leaves
                -- the torch at `pierce_surface_z + pierce_height` on Pattern 1 zero-plunge ramps
                -- (where L38.1 sets Z == R == pierce_height), or at `pierce_surface_z + cut_height`
                -- on normal M61 cycles. Always anchor G92 Z to that exact physical position —
                -- NEVER `entry_z + cut_height`, which would corrupt the Z work datum on tilted
                -- or beveled I-beam webs where `entry_z != pierce_surface_z`.
                local physical_z = (ctx.is_entry_ramped == true)
                    and (ctx.pierce_surface_z + s.pierce_height)
                    or (ctx.pierce_surface_z + s.cut_height)
                local target_z = ctx.entry_z + s.cut_height
                ctx.emit("G92 Z" .. fmt_u(ctx, physical_z))
                if math.abs(target_z - physical_z) > 1e-4 then
                    ctx.emit("G1 Z" .. fmt_u(ctx, target_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                    ctx.set_state("invalidate_modal", true)
                end
            end
            if ctx.is_rotary_g93 then
                ctx.emit("G93")
                ctx.set_state("active_feed_is_g93", true)
                ctx.set_state("invalidate_modal", true)
            end
            return { initial_thc_locked = start_locked }
        end

        -- Pattern 2: Explicit G31 surface probe + L38 T0.0 P100 bypass
        ctx.emit_explicit_probe(ctx.pierce_surface_z)
        local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
        ctx.emit("G0 Z" .. fmt_u(ctx, (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h))
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end
        ctx.emit(thc_latch_line)
        ctx.emit("L38 T0.0 P100")
        if ctx.effective_dwell_sec > 0 then
            ctx.emit(format_dwell(ctx.effective_dwell_sec))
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
        return { initial_thc_locked = start_locked }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        if ctx.is_rotary_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        ctx.emit("M62")
        return { thc_locked = false }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "inline_suffix" then
        local s = ctx.settings
        if (ctx.is_plasma_cut == true) and is_v3106d(s) then
            -- WinCNC v3.106d+ inline THC polarity: D1 = THC Disabled (Lock), D0 = THC Enabled (Auto)
            return (ctx.thc_locked == true) and "D1" or "D0"
        end
        return nil
    elseif p == "lock" then
        ctx.emit(is_v3106d(ctx.settings) and "L37.2 D1" or "L37 [THC Off]")
        return {}
    elseif p == "unlock" then
        ctx.emit(is_v3106d(ctx.settings) and "L37.2 D0" or "L36 [THC On]")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "center_spot" then
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.target_z + ctx.standoff_mm))
        ctx.emit("M61")
        ctx.emit(format_dwell(ctx.spot_sec))
        ctx.emit("M62")
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit(ctx.settings.scribe_mcode_on .. " [SCRIBE ON]")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit(ctx.settings.scribe_mcode_off .. " [SCRIBE OFF]")
        return {}
    end
    return nil
end
