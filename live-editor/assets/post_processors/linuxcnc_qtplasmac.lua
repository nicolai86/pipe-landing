-- LinuxCNC 2.9.10+ QTPlasmaC Plasma Post-Processor
--
-- LinuxCNC 2.9.10+ Tool-Offset Parameter Compatibility:
-- - `#5081..#5089` are read-only *applied* active tool offsets (X..W) after `G43`/`G43.1`.
-- - `#5401..#5409` are read-only *loaded* tool-table offsets (X..W) after `M6`.
-- - This post cancels tool-length offsets with `G49` in the preamble and probes via
--   `G38.2` + `Z#5063` + `G10 L20 P0`, never mutating read-only `#5081..#5089` or `#5401..#5409`.

post = {
    api_version = 2,
    id = "linuxcnc_qtplasmac",
    name = "LinuxCNC QTPlasmaC",
    description = "LinuxCNC 2.9.10+ QTPlasmaC Plasma supporting native flat-sheet magic-comment mode (#<tube_cut> = 0), rotary/3D/edge-start #<tube_cut> = 1 with G38.2/#5063/G10 L20 P0, #<keep-z-motion> coaxial scribe, M62/M63 P1 void ArcOK ignore, M62/M63 P2 THC lock, M67 E3 Q60 small-hole speed, #5081-#5089/#5401-#5409 read-only safety, and centerline HSS datum.",
    file_extension = "ngc",
    base_dialect = "linuxcnc_qtplasmac",
    comment_style = "semicolon_and_parens",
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
    supports_hardware_kerf = true,
    supports_scribe_g52 = false,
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
    default_probe_gcode = "G38.2",
    dwell_g_word = "G4",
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
    if ctx.is_flat then
        local s = ctx.settings
        if s and s.qtplasmac_emit_hal_cut_feed == true then
            return "G94 F#<_hal[plasmac.cut-feed-rate]>"
        end
        local feed = (s and s.feed_rate) or 2000.0
        return "G94 F" .. fmt_feed(ctx, feed)
    end
    return "G94"
end

local function is_pure_2d_flat_sheet(ctx)
    return ctx.is_flat
        and (not ctx.program_requires_dynamic_z)
        and (not ctx.program_has_coaxial_scribe)
        and (not ctx.program_has_edge_start_pierce)
end

local function uses_keep_z_motion(ctx)
    -- NEVER combine `#<keep-z-motion> = 1` with `M3`: valid strictly for Coaxial Scribe ONLY programs on flat sheet.
    return ctx.is_flat
        and (not ctx.program_requires_dynamic_z)
        and (not ctx.program_has_edge_start_pierce)
        and (ctx.program_has_coaxial_scribe == true)
        and (not ctx.program_has_plasma_cut)
end

local function uses_tube_cut(ctx)
    return (not ctx.is_flat)
        or (ctx.program_requires_dynamic_z == true)
        or (ctx.program_has_edge_start_pierce == true)
        or (ctx.program_has_coaxial_scribe == true and ctx.program_has_plasma_cut == true)
end

local function uses_rotary_or_3d_ramp_filter(ctx)
    return (not ctx.is_flat) or (ctx.program_requires_dynamic_z == true)
end

local function z_origin_offset_mm(stock, s)
    if not s.qtplasmac_use_centerline_hss_datum then
        return 0.0
    end
    local prof = stock.profile
    if prof == "flat" or prof == "round" then
        return 0.0
    end
    return (stock.od_y or stock.od or 50.0) / 2.0
end

local function should_omit_safe_z(ctx)
    return is_pure_2d_flat_sheet(ctx)
end

local function rotary_unwind_and_rezero(ctx, safe_z)
    if ctx.is_flat or ctx.use_y_wrap then
        return
    end
    if ctx.active_feed_is_g93 then
        ctx.emit(g94_restore_line(ctx))
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
    end
    local ez = ctx.emitted_z
    if ez == nil or math.abs(ez - safe_z) > 1e-4 then
        ctx.emit("G0 Z" .. fmt_u(ctx, safe_z))
        ctx.set_state("emitted_z", safe_z)
    end
    local current_a = ctx.last_a or 0.0
    local nearest_rev_deg = rc.round(current_a / 360.0) * 360.0
    if math.abs(current_a - nearest_rev_deg) > 1e-3 then
        ctx.emit("G0 " .. ctx.rotary_axis_letter .. fmt_deg(nearest_rev_deg))
    end
    ctx.emit("G92 " .. ctx.rotary_axis_letter .. "0.000")
    ctx.set_state("rotary_g92_offset_delta", nearest_rev_deg)
    ctx.set_state("last_a", 0.0)
    ctx.last_a = 0.0
    ctx.set_state("invalidate_modal", true)
    ctx.set_state("emitted_z", safe_z)
end

local function emit_tube_cut_surface_probe(ctx, surface_z)
    local s = ctx.settings
    local search_dist = math.max(5.0, s.probe_search_distance_mm or 50.0)
    local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
    local settle_feed = math.min(300.0, probe_feed)
    local z_origin = z_origin_offset_mm(ctx.stock, s)
    local float_offset = math.max(
        0.0,
        s.effective_float_switch_offset_mm
            or (math.max(0.0, s.float_switch_offset_mm or 0.0) + math.max(0.0, s.ihs_springback_mm or 0.0))
    )
    local start_z = ctx.emitted_z or ctx.safe_z
    local drop_to_surf = math.max(0.0, start_z - (z_origin + surface_z))
    local req_stroke = math.max(search_dist, drop_to_surf + math.max(15.0, float_offset + 10.0))

    ctx.emit("G91")
    ctx.emit("G38.2 Z-" .. fmt_u(ctx, req_stroke) .. " F" .. fmt_feed(ctx, probe_feed))
    ctx.emit("G90")
    ctx.emit("G1 Z#5063 F" .. fmt_feed(ctx, settle_feed))
    ctx.emit("G10 L20 P0 Z" .. fmt_u(ctx, z_origin + surface_z - float_offset))
end

function on_capabilities(ctx)
    local s = ctx.settings
    local prof = ctx.stock.profile
    local is_structural_4d = (prof ~= "flat" and prof ~= "round")
    local feat_dyn_z = (ctx.feat_dynamic_z == true)
    return {
        uses_controller_small_hole_feed_override = true,
        z_origin_offset_mm = z_origin_offset_mm(ctx.stock, s),
        sim_z_model = uses_tube_cut(ctx) and "EXPLICIT" or "PIERCE_DELTA",
        should_omit_safe_z_retract = should_omit_safe_z(ctx),
        uses_dynamic_g94_lookahead = (s.qtplasmac_optimize_lookahead == true),
        uses_controller_hal_cut_feed = ctx.is_flat
            and (not feat_dyn_z)
            and (ctx.is_plasma_cut == true)
            and (s.qtplasmac_emit_hal_cut_feed == true),
        can_modulate_mid_contour_thc = (not feat_dyn_z) or is_structural_4d,
        cut_z_mode = ((not ctx.is_flat) or feat_dyn_z) and "surface_plus_cut_with_z_origin" or "none",
        uses_explicit_ihs_for_edge_start = true,
        hardware_kerf_format = "dynamic_diameter",
        forbids_synced_io_during_hardware_kerf = true,
    }
end

function on_program(ctx)
    local p = ctx.phase
    if p == "preamble" then
        local s = ctx.settings
        local is_rotary_or_ramp = uses_rotary_or_3d_ramp_filter(ctx)
        local g64_filter
        if is_rotary_or_ramp then
            g64_filter = ctx.is_imperial and "G64 P0.010 Q0.002" or "G64 P0.25 Q0.05"
        else
            g64_filter = ctx.is_imperial and "G64 P0.004 Q0.001" or "G64 P0.1 Q0.02"
        end
        ctx.emit(ctx.unit_word .. " G17 G40 G49 " .. g64_filter .. " G80 G90 G92.1 G94 G97")
        -- LinuxCNC 2.9.10+: G49 clears active applied offsets (#5081..#5089) while loaded tool-table
        -- offsets remain read-only in #5401..#5409; never emit #5081..#5089= or #5401..#5409= writes.

        if s.use_controller_material_table then
            local mat_num = math.max(1, math.floor(s.controller_material_number or 1))
            ctx.emit("M190 P" .. tostring(mat_num))
            ctx.emit("M66 P3 L3 Q2")
        else
            local ch_str = fmt_u(ctx, s.cut_height)
            -- Under `#<tube_cut> = 1`, this post owns explicit G38.2 probing, G0 Z(pierce_h),
            -- and post-M3 G1 Z(cut_h) plunge. Emit `ph == ch` so QTPlasmaC's internal plunge
            -- delta (`ph - ch`) is 0.000 and never stacks a second downward Z eoffset plunge.
            local ph_str = uses_tube_cut(ctx) and ch_str or fmt_u(ctx, s.pierce_height)
            local pd_str = rc.fmt(math.max(0.0, ctx.effective_pierce_time_sec or s.pierce_time_seconds), 3)
            local fr_val = ctx.is_imperial and (s.feed_rate / 25.4) or s.feed_rate
            local fr_str = tostring(math.floor(rc.round(math.max(1.0, fr_val))))
            local kw_str = fmt_u(ctx, s.kerf_width)
            local th_en = (s.thc_output_mode ~= "none") and 1 or 0
            local ca_int = math.floor(rc.round(math.max(10.0, ctx.amps or 0.0)))
            local cv_int = math.floor(rc.round(math.max(0.0, ctx.arc_volts or 0.0)))
            ctx.emit("(o=0, ph=" .. ph_str .. ", pd=" .. pd_str .. ", ch=" .. ch_str .. ", fr=" .. fr_str .. ", kw=" .. kw_str .. ", th=" .. tostring(th_en) .. ", ca=" .. tostring(ca_int) .. ", cv=" .. tostring(cv_int) .. ")")
        end

        ctx.emit("M52 P1")
        ctx.emit("#<holes> = 0")
        ctx.emit("M68 E3 Q0")
        ctx.set_state("active_feed_is_g93", false)
        ctx.active_feed_is_g93 = false
        ctx.set_state("qtplasmac_hal_feed_dirty", false)

        if ctx.is_flat and (not ctx.program_requires_dynamic_z) and s.qtplasmac_emit_hal_cut_feed then
            ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
        end

        if uses_tube_cut(ctx) then
            ctx.emit("#<tube_cut> = 1")
        elseif uses_keep_z_motion(ctx) then
            ctx.emit("#<keep-z-motion> = 1")
        end

        if not ctx.is_flat then
            ctx.emit(ctx.rotary_zero_line)
        end
        if not should_omit_safe_z(ctx) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        return {}
    elseif p == "footer" then
        ctx.emit("M65 P2 ; Unlock THC")
        if ctx.active_feed_is_g93 then
            ctx.emit("G94")
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        if uses_tube_cut(ctx) or uses_keep_z_motion(ctx) then
            if (not ctx.is_flat) and (not ctx.use_y_wrap) then
                rotary_unwind_and_rezero(ctx, ctx.safe_z)
            elseif ctx.emitted_z == nil or math.abs(ctx.emitted_z - ctx.safe_z) > 1e-4 then
                ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
                ctx.set_state("emitted_z", ctx.safe_z)
            end
        end
        if uses_tube_cut(ctx) then
            ctx.emit("#<tube_cut> = 0")
        elseif uses_keep_z_motion(ctx) then
            ctx.emit("#<keep-z-motion> = 0")
        end
        ctx.emit("M68 E3 Q0")
        ctx.emit("M52 P0")
        -- LinuxCNC 2.9 qtplasmac_gcode strictly requires non-negative integer material IDs
        -- (M190 P-1 fails with errorBadMat / M2 abort); P0 restores built-in Default material.
        ctx.emit("M190 P0")
        local g64_footer
        if uses_rotary_or_3d_ramp_filter(ctx) then
            g64_footer = ctx.is_imperial and "G64 P0.010" or "G64 P0.25"
        else
            g64_footer = ctx.is_imperial and "G64 P0.004" or "G64 P0.1"
        end
        ctx.emit(g64_footer)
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
        rotary_unwind_and_rezero(ctx, ctx.safe_z)
        ctx.emit("; Pack X-station transition: next probe cancels camber/twist")
        return {}
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "pierce" then
        local s = ctx.settings
        local is_mark = (ctx.is_plasma_mark == true)
        local spindle = is_mark and "$2" or "$0"
        ctx.set_state("qtplasmac_active_spindle", spindle)
        local mark_h = (s.plasma_mark_height and s.plasma_mark_height > 0.0) and s.plasma_mark_height or s.cut_height
        local lock_reason = is_mark and "Plasma Mark" or (ctx.feat_dynamic_z and "4D Z tracking" or (ctx.is_small_hole and "Small Hole" or "lead-in"))
        -- LinuxCNC RS274NGC forbids M62/M63 while G41.1/G42.1 cutter radius compensation is active.
        -- On flat 2D hardware-kerf contours that are not small holes, marks, or dynamic-Z ramps,
        -- omit M62 P2 at pierce so THC stays live across long straightaways (QTPlasmaC's native
        -- plasmac THC delay and corner velocity anti-dive protect pierce and corners).
        local defer_thc_to_native_vad = (ctx.will_use_hardware_kerf == true)
            and ctx.is_flat
            and (not ctx.feat_dynamic_z)
            and (not ctx.is_small_hole)
            and (not is_mark)

        -- Option A for 2D Flat Edge-Start / Guillotine Cuts (#<tube_cut> = 1): relative G91/G38.2/G90/G1 Z#5063/G10 L20 P0 probing.
        if ctx.is_flat and (not ctx.feat_dynamic_z) then
            if ctx.has_edge_start_move then
                local z_origin = z_origin_offset_mm(ctx.stock, s)
                emit_tube_cut_surface_probe(ctx, ctx.pierce_surface_z)
                local fire_z = z_origin + (ctx.fire_surface_z or ctx.pierce_surface_z) + (is_mark and mark_h or s.cut_height)
                ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
                ctx.set_state("emitted_z", fire_z)
                ctx.emit_edge_start_move()
                if not defer_thc_to_native_vad then
                    ctx.emit("M62 P2 ; Lock THC (" .. lock_reason .. ")")
                end
                if ctx.is_small_hole then
                    ctx.emit("M67 E3 Q60")
                end
                ctx.emit("M3 " .. spindle .. " S1")
                -- Flat edge-start already positioned to `fire_z = cut_height` before M3;
                -- never stack an explicit post-M3 G1 Z plunge here.
                if (not is_mark) and s.qtplasmac_emit_hal_cut_feed then
                    ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
                    ctx.set_state("qtplasmac_hal_feed_dirty", false)
                elseif is_mark then
                    local mark_feed = (ctx.plasma_mark_feed_rate and ctx.plasma_mark_feed_rate > 0.0) and ctx.plasma_mark_feed_rate or 3500.0
                    ctx.emit("F" .. fmt_feed(ctx, mark_feed))
                    ctx.set_state("qtplasmac_hal_feed_dirty", true)
                end
                ctx.set_state("invalidate_modal", true)
                return { initial_thc_locked = not defer_thc_to_native_vad }
            end

            if not uses_tube_cut(ctx) then
                if not defer_thc_to_native_vad then
                    ctx.emit("M62 P2 ; Lock THC (" .. lock_reason .. ")")
                end
                if ctx.is_small_hole then
                    ctx.emit("M67 E3 Q60")
                end
                ctx.emit("M3 " .. spindle .. " S1")
                if is_mark then
                    -- Plasma Mark (`$2`) emits its own explicit mark feedrate (e.g. `F3000.0`),
                    -- clobbering modal `F#<_hal[plasmac.cut-feed-rate]>`; force restore on the next plasma cut.
                    ctx.set_state("qtplasmac_hal_feed_dirty", true)
                elseif s.qtplasmac_emit_hal_cut_feed and ctx.qtplasmac_hal_feed_dirty == true then
                    ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
                    ctx.set_state("qtplasmac_hal_feed_dirty", false)
                end
                return { initial_thc_locked = not defer_thc_to_native_vad }
            end
        end

        -- `#<tube_cut> = 1` Probing & Pierce Sequence (Rotary, 3D Ramp, or mixed/edge-start `#<tube_cut> = 1` flat):
        local did_restore_g94 = (ctx.active_feed_is_g93 == true) or ctx.is_rotary_g93
        if did_restore_g94 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end

        local z_origin = z_origin_offset_mm(ctx.stock, s)
        emit_tube_cut_surface_probe(ctx, ctx.pierce_surface_z)

        local fire_h = is_mark and mark_h or (ctx.has_edge_start_move and s.cut_height or s.pierce_height)
        local fire_z = z_origin + (ctx.fire_surface_z or ctx.pierce_surface_z) + fire_h
        ctx.emit("G0 Z" .. fmt_u(ctx, fire_z))
        ctx.set_state("emitted_z", fire_z)
        if ctx.has_edge_start_move then
            ctx.emit_edge_start_move()
        end

        if not defer_thc_to_native_vad then
            ctx.emit("M62 P2 ; Lock THC (" .. lock_reason .. ")")
        end
        ctx.emit("M3 " .. spindle .. " S1")

        if ctx.should_emit_vertical_plunge and (not is_mark) then
            local cut_z = z_origin + ctx.entry_z + s.cut_height
            if math.abs(cut_z - fire_z) > 1e-4 then
                if not did_restore_g94 then
                    ctx.emit("G94")
                end
                ctx.emit("G1 Z" .. fmt_u(ctx, cut_z) .. " F" .. fmt_feed(ctx, ctx.plunge_rate))
            end
        end
        if ctx.is_small_hole then
            ctx.emit("M67 E3 Q60")
        end
        if ctx.is_flat and (not ctx.feat_dynamic_z) and (not is_mark) and s.qtplasmac_emit_hal_cut_feed then
            ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
            ctx.set_state("qtplasmac_hal_feed_dirty", false)
        elseif is_mark then
            local mark_feed = (ctx.plasma_mark_feed_rate and ctx.plasma_mark_feed_rate > 0.0) and ctx.plasma_mark_feed_rate or 3500.0
            ctx.emit("F" .. fmt_feed(ctx, mark_feed))
            ctx.set_state("qtplasmac_hal_feed_dirty", true)
        end
        if ctx.is_rotary_g93 and (not s.qtplasmac_optimize_lookahead) then
            ctx.emit("G93")
            ctx.set_state("active_feed_is_g93", true)
        else
            ctx.set_state("active_feed_is_g93", false)
        end
        ctx.set_state("invalidate_modal", true)
        return { initial_thc_locked = not defer_thc_to_native_vad }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "torch_off" then
        local spindle = ctx.qtplasmac_active_spindle or "$0"
        ctx.emit("M5 " .. spindle)
        if spindle == "$2" or spindle == "$1" then
            ctx.set_state("qtplasmac_hal_feed_dirty", true)
        end
        ctx.set_state("qtplasmac_active_spindle", "$0")
        -- LinuxCNC RS274NGC forbids M62/M63/M67 while cutter radius compensation (G41.1/G42.1) is active,
        -- so cancel G40 right after M5 $0 and before M67 E3 Q0 / M63 P2.
        if ctx.is_hardware_kerf_active then
            ctx.emit("G40")
            ctx.set_state("is_hardware_kerf_active", false)
        end
        if ctx.is_small_hole then
            ctx.emit("M67 E3 Q0")
        end
        if ctx.feat_dynamic_z or ctx.is_small_hole or ctx.thc_locked then
            ctx.emit("M63 P2 ; Unlock THC")
            return { thc_locked = false }
        end
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "void_arc_ok_ignore" then
        ctx.emit("M62 P1 ; Ignore Arc OK (kerf void)")
        return {}
    elseif p == "void_arc_ok_restore" then
        ctx.emit("M63 P1 ; Restore Arc OK")
        return {}
    elseif p == "lock" then
        ctx.emit("M62 P2 ; Lock THC (" .. (ctx.reason or "") .. ")")
        return {}
    elseif p == "unlock" then
        ctx.emit("M63 P2 ; Unlock THC")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "post_pneumatic" then
        local s = ctx.settings
        if ctx.is_flat and (not ctx.program_requires_dynamic_z) and s.qtplasmac_emit_hal_cut_feed then
            ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
            ctx.set_state("qtplasmac_hal_feed_dirty", false)
        end
        return {}
    elseif p == "center_spot" then
        local s = ctx.settings
        if uses_tube_cut(ctx) then
            if ctx.active_feed_is_g93 or ctx.is_rotary_g93 then
                ctx.emit(g94_restore_line(ctx))
                ctx.set_state("active_feed_is_g93", false)
                ctx.active_feed_is_g93 = false
            end
            local z_origin = z_origin_offset_mm(ctx.stock, s)
            emit_tube_cut_surface_probe(ctx, ctx.target_z)
            ctx.emit("G0 Z" .. fmt_u(ctx, z_origin + ctx.target_z + ctx.standoff_mm))
        elseif ctx.active_feed_is_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
            ctx.active_feed_is_g93 = false
        end
        local nudge_f = fmt_feed(ctx, ctx.is_rotary_g93 and 600.0 or s.feed_rate)
        ctx.emit("M3 $2 S1")
        ctx.emit("G91")
        ctx.emit("G1 X0.0001 F" .. nudge_f)
        ctx.emit("G90")
        ctx.emit("M5 $2")
        if not should_omit_safe_z(ctx) then
            ctx.emit("G0 Z" .. fmt_u(ctx, ctx.safe_z))
            ctx.set_state("emitted_z", ctx.safe_z)
        end
        if ctx.is_flat and (not ctx.program_requires_dynamic_z) and s.qtplasmac_emit_hal_cut_feed then
            ctx.emit("F#<_hal[plasmac.cut-feed-rate]>")
            ctx.set_state("qtplasmac_hal_feed_dirty", false)
        end
        ctx.set_state("invalidate_modal", true)
        return {}
    elseif p == "pneumatic_select" then
        local s = ctx.settings
        local ox_mm = s.scribe_offset_x_mm or 0.0
        local oy_mm = s.scribe_offset_y_mm or 0.0
        if math.abs(ox_mm) <= 1e-6 and math.abs(oy_mm) <= 1e-6 then
            return {}
        end
        local unit_label = ctx.is_imperial and "in" or "mm"
        ctx.emit("; REMINDER: Verify QTPlasmaC scribe tool-table (T1) X/Y offset matches X=" .. fmt_u(ctx, ox_mm) .. unit_label .. " Y=" .. fmt_u(ctx, oy_mm) .. unit_label)
        return {}
    elseif p == "pneumatic_on" then
        ctx.emit("M3 $1 S1 ; Pneumatic Scribe ON")
        return {}
    elseif p == "pneumatic_off" then
        ctx.emit("M5 $1 ; Pneumatic Scribe OFF")
        return {}
    elseif p == "coaxial_touch_off" then
        local s = ctx.settings
        if ctx.active_feed_is_g93 or ctx.is_rotary_g93 then
            ctx.emit(g94_restore_line(ctx))
            ctx.set_state("active_feed_is_g93", false)
        end
        local z_origin = z_origin_offset_mm(ctx.stock, s)
        local datum_z = z_origin + (ctx.entry_surface_zm or 0.0)
        local search_dist = math.max(5.0, s.probe_search_distance_mm or 50.0)
        local probe_feed = math.max(50.0, s.probe_feed_rate_mm_min or 1000.0)
        local settle_feed = math.min(300.0, probe_feed)
        local float_offset = math.max(
        0.0,
        s.effective_float_switch_offset_mm
            or (math.max(0.0, s.float_switch_offset_mm or 0.0) + math.max(0.0, s.ihs_springback_mm or 0.0))
    )
        local min_margin = math.max(15.0, float_offset + 10.0)
        local current_z = ctx.emitted_z or ctx.safe_z
        if (current_z - datum_z) > (search_dist - min_margin) then
            local approach_z = datum_z + math.min(15.0, math.max(5.0, s.safe_height or 25.0))
            ctx.emit("G0 Z" .. fmt_u(ctx, approach_z))
            ctx.set_state("emitted_z", approach_z)
            current_z = approach_z
        end
        local req_stroke = math.max(search_dist, math.max(0.0, current_z - datum_z) + min_margin)
        ctx.emit("G91")
        ctx.emit("G38.2 Z-" .. fmt_u(ctx, req_stroke) .. " F" .. fmt_feed(ctx, probe_feed))
        ctx.emit("G90")
        ctx.emit("G1 Z#5063 F" .. fmt_feed(ctx, settle_feed))
        ctx.emit("G10 L20 P0 Z" .. fmt_u(ctx, datum_z - float_offset))
        -- Coaxial EasyScribe probe/scribe moves clobber the modal F word (F1000/F300/F2500);
        -- flag dirty so the first plasma pierce after the M0 consumables swap explicitly
        -- restores `F#<_hal[plasmac.cut-feed-rate]>`.
        ctx.set_state("qtplasmac_hal_feed_dirty", true)
        ctx.set_state("invalidate_modal", true)
        ctx.set_state("emitted_z", datum_z)
        return {}
    end
    return nil
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "hardware_kerf" then
        local gcode = (ctx.mode == "g41") and "G41.1" or "G42.1"
        return { gcode, "D" .. fmt_u(ctx, ctx.kerf_diameter_mm or 0.0) }
    end
    return nil
end
