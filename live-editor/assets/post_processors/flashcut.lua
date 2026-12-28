-- FlashCut CNC Plasma Post-Processor

post = {
    api_version = 2,
    id = "flashcut",
    name = "FlashCut CNC Plasma",
    description = "FlashCut CNC Plasma supporting Mode 1 FabHead Cut2D (#fabhead.mode = Cut / G600 / M51) and Mode 2 Explicit Dynamic-Z (G631/G630, G602/G603 THC, G605 touch-off, M50/M51, M101 arc transfer).",
    file_extension = "nc",
    base_dialect = "flashcut",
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
    z_model = "controller",
    supports_hardware_kerf = false,
    supports_scribe_g52 = true,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.0,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = true,
    emits_program_end_safe_z_before_footer = false,
    probes_relative_to_pierce_surface = false,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G31",
    dwell_g_word = "G04",
    dwell_param_word = "X",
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
    return "G04 X" .. rc.fmt(math.max(0.0, seconds), 3)
end

local function torch_on_mcode(s)
    return s.flash_cut_torch_on_mcode or 50
end

local function torch_off_mcode(s)
    return s.flash_cut_torch_off_mcode or 51
end

local function plasma_head_id(s)
    return s.flash_cut_plasma_head_id or 1
end

-- Mode 2 (G631 explicit lift suspension + explicit G605/M50/M51) is mandatory whenever
-- the program needs dynamic Z OR executes mechanical scribe / center-spot operations,
-- because Mode 1 (`#fabhead.mode = Cut`) auto-fires M80/M50 plasma on every G1 move.
local function uses_explicit_z_mode2(ctx)
    return (ctx.program_requires_dynamic_z == true)
        or (ctx.program_has_coaxial_scribe == true)
        or (ctx.program_has_pneumatic_scribe == true)
        or (ctx.program_has_center_spot == true)
end

local function should_omit_safe_z(ctx)
    -- Mode 1 (`#fabhead.mode = Cut`) gives FlashCut's FabHead controller exclusive ownership
    -- of the Z axis; emitting explicit `G0 Z...` in Mode 1 is illegal for ANY stock profile
    -- (including empty/unknown bodies where `program_requires_dynamic_z` is false).
    return not uses_explicit_z_mode2(ctx)
end

local function modulo_rotary_reset(ctx)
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
    if math.abs(current_a - mod_deg) <= 1e-3 then
        return
    end
    ctx.set_state("rotary_g92_offset_delta", current_a - mod_deg)
    ctx.set_state("last_a", mod_deg)
    ctx.set_state("invalidate_modal", true)
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. fmt_deg(mod_deg))
end

function on_capabilities(ctx)
    local prog_mode2 = uses_explicit_z_mode2(ctx)
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    return {
        sim_z_model = prog_mode2 and "EXPLICIT" or "PIERCE_DELTA",
        should_omit_safe_z_retract = should_omit_safe_z(ctx),
        can_modulate_mid_contour_thc = (not feat_dyn_z) or is_structural_4d,
        cut_z_mode = prog_mode2 and (feat_dyn_z and "surface_plus_cut" or "none") or "explicit_delta_when_dynamic",
        uses_explicit_ihs_for_edge_start = prog_mode2,
        post_ramp_thc_unlock = prog_mode2 and "constant_z_first_segment" or "none",
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        local mode2 = uses_explicit_z_mode2(ctx)
        ctx.emit(ctx.unit_word)
        ctx.emit("G90 G17 G40")
        ctx.emit("M106 Hplasma" .. tostring(plasma_head_id(s)))
        if not mode2 then
            ctx.emit("#fabhead.mode = Cut")
        else
            ctx.emit("G631")
            ctx.emit("G602 (Suspend THC)")
            if (ctx.program_has_plasma_cut ~= false) and ((s.flash_cut_arc_transfer_input or 0) <= 0) then
                ctx.set_state("log_warning", {
                    category = "flashcut_post",
                    message = "FlashCut Mode 2 Dynamic-Z program generated without flashCutArcTransferInput; M101 arc-transfer wait omitted.",
                })
                ctx.emit("(WARNING: FlashCut Arc Transfer Input unset - M101 omitted; import Setup.xml or set Arc Transfer Input if M50 does not wait for Arc OK)")
            end
        end
        ctx.emit("G94")
        ctx.set_state("active_feed_is_g93", false)
        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        if mode2 and (not should_omit_safe_z(ctx)) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        return {}
    elseif p == "footer" then
        local s = ctx.settings
        local mode2 = uses_explicit_z_mode2(ctx)
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
        end
        if not mode2 then
            -- Mode 1 (Cut2D) omits trailing G0 Z retracts after the final G1 cut; M80 completion
            -- requires explicit G600 + M<torchOff> at program end.
            ctx.emit("G600")
            ctx.emit("M" .. tostring(torch_off_mcode(s)))
            if not should_omit_safe_z(ctx) then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
        elseif not should_omit_safe_z(ctx) then
            local ez = ctx.emitted_z
            if ez == nil or math.abs(ez - ctx.safe_z) > 1e-4 then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
        end
        modulo_rotary_reset(ctx)
        if mode2 then
            ctx.emit("G630")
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
    if p == "intra_body_rotary_reset" then
        local s = ctx.settings
        if not uses_explicit_z_mode2(ctx) then
            ctx.emit("G600")
            ctx.emit("M" .. tostring(torch_off_mcode(s)))
            if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
                ctx.emit("G94")
                ctx.set_state("active_feed_is_g93", false)
            end
            ctx.emit("G92 " .. ctx.rotary_axis_letter .. ctx.mod_deg_formatted)
            return {}
        end
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
        end
        ctx.emit("G92 " .. ctx.rotary_axis_letter .. ctx.mod_deg_formatted)
        return {}
    elseif p == "before_pause" then
        if uses_explicit_z_mode2(ctx) then
            return {}
        end
        local s = ctx.settings
        ctx.emit("G600")
        ctx.emit("M" .. tostring(torch_off_mcode(s)))
        if not should_omit_safe_z(ctx) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        end
        return {}
    end
    return nil
end

function on_feature(ctx)
    local p = ctx.phase
    if p == "before_scribe_swap" then
        if uses_explicit_z_mode2(ctx) then
            return {}
        end
        ctx.emit("G600")
        ctx.emit("M" .. tostring(torch_off_mcode(ctx.settings)))
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local should_suspend_thc = (ctx.feat_dynamic_z == true)
            or (ctx.is_small_hole == true)
            or (ctx.is_plasma_mark == true)
            or (not s.enable_dynamic_thc)
            or (ctx.initial_thc_locked == true)

        if uses_explicit_z_mode2(ctx) then
            -- Mode 2: Explicit Dynamic-Z (G631/G630 + G602/G603 + G605 + explicit Z + M50/M51)
            local surf_z = ctx.pierce_surface_z or 0.0
            local fire_h = ctx.has_edge_start_move and s.cut_height or s.pierce_height
            local pierce_z = (ctx.fire_surface_z or surf_z) + fire_h
            if ctx.is_rotary_g93 then
                ctx.emit("G94")
                ctx.set_state("active_feed_is_g93", false)
            end
            ctx.emit("G605")
            if math.abs(surf_z) > 1e-6 then
                ctx.emit("G92 Z" .. fmt_u(ctx, surf_z))
            end
            ctx.emit("G0 Z" .. fmt_u(ctx, pierce_z))
            ctx.set_state("emitted_z", pierce_z)
            if ctx.has_edge_start_move then
                ctx.emit_edge_start_move()
            end
            ctx.emit("M" .. tostring(torch_on_mcode(s)))
            local arc_in = s.flash_cut_arc_transfer_input
            if arc_in ~= nil and arc_in > 0 then
                ctx.emit("M101 I" .. tostring(arc_in))
            end
            if ctx.effective_dwell_sec > 0 then
                ctx.emit(format_dwell(ctx.effective_dwell_sec))
            end
            if ctx.is_entry_ramped then
                if ctx.is_rotary_g93 then
                    ctx.emit("G93")
                    ctx.set_state("active_feed_is_g93", true)
                end
                ctx.emit("G602 (Suspend THC)")
                return { initial_thc_locked = true }
            else
                if ctx.should_emit_vertical_plunge then
                    local cut_z = (ctx.entry_z or surf_z) + s.cut_height
                    ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
                    ctx.set_state("emitted_z", cut_z)
                end
                if ctx.is_rotary_g93 then
                    ctx.emit("G93")
                    ctx.set_state("active_feed_is_g93", true)
                end
                if should_suspend_thc then
                    ctx.emit("G602 (Suspend THC)")
                    return { initial_thc_locked = true }
                else
                    ctx.emit("G603 (Resume THC)")
                    return { initial_thc_locked = false }
                end
            end
        end

        -- Mode 1: FlashCut FabHead Cut2D (M80 executes automatically on first cut move)
        -- Enter G93 strictly AFTER G0 rapid positioning so G0 rapids never execute in G93 mode.
        if should_suspend_thc then
            ctx.emit("G602 (Suspend THC)")
            if ctx.is_rotary_g93 then
                ctx.emit("G93")
                ctx.set_state("active_feed_is_g93", true)
            end
            return { initial_thc_locked = true }
        end
        ctx.emit("G603 (Resume THC)")
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
        end
        return { initial_thc_locked = false }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        if uses_explicit_z_mode2(ctx) then
            if ctx.thc_locked ~= true then
                ctx.emit("G602 (Suspend THC)")
            end
            ctx.emit("M" .. tostring(torch_off_mcode(ctx.settings)))
            if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
                ctx.emit("G94")
                ctx.set_state("active_feed_is_g93", false)
                ctx.set_state("invalidate_modal", true)
            end
            return { thc_locked = true }
        end
        -- In FabHead Cut2D mode, restore G94 before the subsequent G0 rapid (which executes M81).
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.set_state("invalidate_modal", true)
        end
        return {}
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "lock" then
        ctx.emit("G602 (Suspend THC)")
        return {}
    elseif p == "unlock" then
        ctx.emit("G603 (Resume THC)")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "coaxial_touch_off" then
        if ctx.is_rotary_g93 and ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
        end
        local surf_z = ctx.entry_surface_zm or 0.0
        ctx.emit("G605")
        if math.abs(surf_z) > 1e-6 then
            ctx.emit("G92 Z" .. fmt_u(ctx, surf_z))
        end
        ctx.set_state("emitted_z", surf_z)
        return {}
    elseif p == "center_spot" then
        local s = ctx.settings
        local torch_on = torch_on_mcode(s)
        local torch_off = torch_off_mcode(s)
        if ctx.is_rotary_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
        end
        local surf_z = ctx.target_z or 0.0
        ctx.emit("G605")
        if math.abs(surf_z) > 1e-6 then
            ctx.emit("G92 Z" .. fmt_u(ctx, surf_z))
        end
        ctx.emit("G0 Z" .. fmt_u(ctx, surf_z + ctx.standoff_mm))
        ctx.emit("G602 (Suspend THC)")
        ctx.emit("M" .. tostring(torch_on))
        local arc_in = s.flash_cut_arc_transfer_input
        if arc_in ~= nil and arc_in > 0 then
            ctx.emit("M101 I" .. tostring(arc_in))
        end
        ctx.emit(format_dwell(ctx.spot_sec))
        ctx.emit("M" .. tostring(torch_off))
        ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
        ctx.set_state("emitted_z", ctx.safe_z)
        if ctx.is_rotary_g93 then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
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
