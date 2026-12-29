-- CSLab SimCNC (3.5 / 3.6+) Plasma Post-Processor

post = {
    api_version = 2,
    use_simcnc_bridge = true,
    id = "simcnc",
    name = "CSLab SimCNC (3.5 / 3.6+)",
    description = "CSLab SimCNC IP-M/IP-S post-processor supporting SimCNC 3.5 (4D spoofed G94 / modal G94) and SimCNC 3.6+ (G93 inverse-time, #4061 parameter THC, G64 path blending, IJK arcs, and stroke feathering).",
    file_extension = "nc",
    base_dialect = "simcnc",
    comment_style = "semicolon_and_parens",
    percent_framing = "both",
    trailing_newline = false,
    strip_realtime_chars = false,
    uppercase_ascii_comments = false,
    preserve_coord_lines_over_max = false,
    converts_parens_to_semicolon = false,
    rotary_feed_mode = "modal_g94",
    g93_scope = "program",
    rotary_axis_letter = "A",
    force_rotary_y_wrap = false,
    dwell_unit = "milliseconds",
    z_model = "explicit",
    supports_hardware_kerf = true,
    supports_scribe_g52 = true,
    bakes_scribe_xy_offset = false,
    forces_modal_g94_only = false,
    strict_rs274_cartesian_feed = false,
    ensure_safe_z_before_rotary_rapid = false,
    micro_move_min_mm = 0.05,
    g93_linear_deadband_mm = 0.0,
    restores_g94_before_safe_z = false,
    emits_program_end_safe_z_before_footer = true,
    probes_relative_to_pierce_surface = false,
    uses_direct_g92_switch_offset = false,
    default_probe_gcode = "G31",
    dwell_g_word = "G4",
    dwell_param_word = "P",
    program_end_codes = {"M30", "M2", "M02"},
}

local function fmt_sanitized(val, decimals)
    local half_lsb = 0.5 * (10.0 ^ (-decimals))
    local clean = (math.abs(val) < half_lsb) and 0.0 or val
    return rc.fmt(clean, decimals)
end

local function fmt_u(ctx, val_mm)
    local is_imperial = (ctx.is_imperial == true)
    local is_36 = (ctx.is_simcnc_36 == true)
    local scale = is_imperial and 25.4 or 1.0
    local decimals = is_imperial and (is_36 and 5 or 4) or 3
    return fmt_sanitized(val_mm / scale, decimals)
end

local function format_target_z(ctx, rel_zm)
    local is_imperial = (ctx.is_imperial == true)
    local is_36 = (ctx.is_simcnc_36 == true)
    local offset = is_imperial and (rel_zm / 25.4) or rel_zm
    local decimals = is_imperial and (is_36 and 5 or 4) or 3
    local half_lsb = 0.5 * (10.0 ^ (-decimals))
    if math.abs(offset) < half_lsb then
        return "Z#3"
    end
    local mag_str = fmt_sanitized(math.abs(offset), decimals)
    if (tonumber(mag_str) or 0.0) == 0.0 then
        return "Z#3"
    end
    return (offset > 0) and ("Z[#3 + " .. mag_str .. "]") or ("Z[#3 - " .. mag_str .. "]")
end

local function thc_lock_code(ctx, comment, semicolon_after_value)
    local c = comment and (" ; " .. comment) or ""
    local mode = ctx.thc_output_mode
    if mode == "simCNC" then
        local semi = semicolon_after_value and ";" or ""
        return "#50 = #4061; #4061 = 100" .. semi .. c
    elseif mode == "digitalOutput" then
        return "M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. c
    elseif mode == "customMCode" then
        return "M" .. tostring(ctx.m_code_thc_lock or 0) .. c
    end
    return ""
end

local function format_dwell_ms(seconds, comment)
    local ms = math.floor(rc.round(math.max(0.0, seconds) * 1000.0))
    if ms < 1 then
        return nil
    end
    local base = "G4 P" .. tostring(ms)
    if comment and comment ~= "" then
        return base .. " ; " .. comment
    end
    return base
end

local function is_simcnc_36_param_thc(ctx)
    return (ctx.is_simcnc_36 == true) and (ctx.thc_output_mode == "simCNC")
end

local function trim_ws(s)
    return (s:gsub("^[ \t]+", ""):gsub("[ \t]+$", ""))
end

local function append_rotary_pre_pierce_ops(ops, ctx, target_label, use_initial_g92_fallback)
    local target_x = ctx.target_x
    local target_y = ctx.target_y
    local target_a = ctx.target_a
    local target_uninv = ctx.target_uninv

    local prev_x = ctx.last_x
    if prev_x == nil then
        prev_x = use_initial_g92_fallback and (ctx.initial_g92_x or target_x) or target_x
    end
    local prev_y = ctx.last_y
    if prev_y == nil then
        prev_y = use_initial_g92_fallback and (ctx.initial_g92_y or 0.0) or 0.0
    end
    local prev_a = ctx.last_a or 0.0

    local dx = target_x - prev_x
    local dy = target_y - prev_y
    local da = (target_a or 0.0) - prev_a
    local dist_xy = math.sqrt(dx * dx + dy * dy)

    if ctx.is_rotary_g93 then
        local lin_rate = math.max(ctx.rapid_rate or 10000.0, 1.0)
        local max_vel_a = math.max(ctx.max_vel_a or 1.0, 1.0)
        local inter_rot = ctx.inter_feature_rotation_feed_rate or 0.0
        local rot_rate = (inter_rot > 0) and math.min(max_vel_a, inter_rot) or max_vel_a
        local t_xy = dist_xy / lin_rate
        local t_a = math.abs(da) / rot_rate
        local min_floor_min = 1.0 / math.max(lin_rate, rot_rate)
        local t_min = math.max(t_xy, t_a, min_floor_min)
        local g93_feed = math.max(0.0001, 1.0 / math.max(t_min, 1e-5))
        table.insert(ops, {
            kind = "motion",
            g = "G1",
            x = target_x,
            y = target_y,
            a = target_a,
            f = g93_feed,
            uninv = target_uninv,
            comment = " ; combined rapid/rotation to " .. target_label,
            prefix_lines_if_emitted = { "G93 ; inverse-time feed mode" },
            suffix_lines_if_emitted = { "G94 F" .. ctx.cut_feed_g94_str .. " ; restore units-per-minute feed mode" },
            invalidate_if_emitted = { g_word = true, f_string = true },
        })
    else
        local raw_inter_rot = ctx.inter_feature_rotation_feed_rate or 0.0
        local inter_rot = (raw_inter_rot > 0) and raw_inter_rot or 1500.0
        local safe_rot_feed = ctx.is_imperial and (inter_rot * 25.4) or inter_rot
        table.insert(ops, {
            kind = "motion",
            g = "G0",
            x = target_x,
            y = target_y,
            uninv = target_uninv,
            comment = " ; rapid to " .. target_label .. " (XY)",
        })
        if target_a ~= nil then
            table.insert(ops, { kind = "invalidate", f_string = true })
            table.insert(ops, {
                kind = "motion",
                g = "G1",
                a = target_a,
                f = safe_rot_feed,
                comment = " ; rotation to " .. target_label .. " (A)",
            })
        end
    end
end

local function approx_eq(a, b)
    return a ~= nil and math.abs(a - b) <= 1e-12
end

function on_capabilities(ctx)
    local is_36 = (ctx.is_simcnc_36 == true)
    local is_imperial = (ctx.is_imperial == true)
    local prof = ctx.stock_profile or "flat"
    local eff_mode = ctx.effective_feedrate_mode or "simCNC"
    local is_36_thc = is_36 and (ctx.thc_output_mode == "simCNC")
    local is_ramped = (ctx.is_ramped == true)
    local ecc_lock = (ctx.eccentric_round_lock == true)
    local has_first_unlock = (ctx.has_emitted_first_unlock == true)
    local is_rotary_g93 = (ctx.is_rotary_g93 == true)

    return {
        is_simcnc_36 = is_36,
        uses_spoofed_surface_speed = (eff_mode == "simCNC"),
        uses_pierce_relative_zm = true,
        coalesce_degenerate_g93 = is_rotary_g93,
        track_stroke_feathering = is_rotary_g93,
        uses_ijk_for_arcs = is_36,
        is_plunged_at_torch_on = not is_ramped,
        should_lock_whole_feature_param_thc = is_36_thc and ((prof ~= "flat") or is_ramped or ecc_lock),
        should_emit_flat_param_thc_sync_boundary = is_36_thc and (prof == "flat") and (not is_ramped) and (not has_first_unlock),
        should_skip_concentric_yz_tracking = (prof == "round")
            and (not (ctx.eccentric_cutting_enabled == true))
            and (eff_mode == "modalG94" or eff_mode == "inverseTimeG93"),
        linear_scale_mm = is_imperial and 25.4 or 1.0,
        linear_decimals = is_imperial and (is_36 and 5 or 4) or 3,
        g93_feed_decimals = 4,
        g93_feed_min = 0.0001,
        g94_feed_decimals = 3,
        z_zero_token = "Z#3",
        z_pos_prefix = "Z[#3 + ",
        z_pos_suffix = "]",
        z_neg_prefix = "Z[#3 - ",
        z_neg_suffix = "]",
    }
end

function on_format(ctx)
    local p = ctx.phase
    if p == "sanitize_comment" then
        local line = ctx.text or ""
        if ctx.is_program_name then
            return (line:gsub("%(", "["):gsub("%)", "]"))
        end
        local trimmed = trim_ws(line)
        if trimmed == "" or trimmed:sub(1, 1) == ";" then
            return line
        end
        local semi_idx = line:find(";", 1, true)
        local head = semi_idx and line:sub(1, semi_idx - 1) or line
        local semi_suffix = semi_idx and line:sub(semi_idx) or ""

        local open_count = 0
        local close_count = 0
        for i = 1, #head do
            local ch = head:sub(i, i)
            if ch == "(" then open_count = open_count + 1
            elseif ch == ")" then close_count = close_count + 1
            end
        end
        if open_count <= 1 and close_count <= 1 then
            return line
        end

        local code_out = {}
        local comment_chunks = {}
        local cur_comment = {}
        local depth = 0
        for i = 1, #head do
            local ch = head:sub(i, i)
            if ch == "(" then
                if depth > 0 then
                    table.insert(cur_comment, "[")
                end
                depth = depth + 1
            elseif ch == ")" then
                if depth > 1 then
                    table.insert(cur_comment, "]")
                    depth = depth - 1
                elseif depth == 1 then
                    local c_trim = trim_ws(table.concat(cur_comment))
                    if c_trim ~= "" then
                        table.insert(comment_chunks, c_trim)
                    end
                    cur_comment = {}
                    depth = 0
                end
            elseif depth > 0 then
                table.insert(cur_comment, ch)
            else
                table.insert(code_out, ch)
            end
        end
        local rem_trim = trim_ws(table.concat(cur_comment))
        if rem_trim ~= "" then
            table.insert(comment_chunks, rem_trim)
        end
        local code_trim = trim_ws(table.concat(code_out))
        local joined_comment = (#comment_chunks == 0) and "" or ("(" .. table.concat(comment_chunks, " | ") .. ")")
        local combined = ""
        if code_trim ~= "" and joined_comment ~= "" then
            combined = code_trim .. " " .. joined_comment
        elseif code_trim ~= "" then
            combined = code_trim
        else
            combined = joined_comment
        end
        return combined .. semi_suffix
    end
    return nil
end

function on_program(ctx)
    local p = ctx.phase
    if p == "startup_modal" then
        if ctx.is_pack then
            local prof = ctx.stock_profile
            local eff = ctx.effective_feedrate_mode
            local unit_word = ctx.unit_mode_word or "G21"
            local unit_comment = ctx.unit_mode_comment or "metric mode"
            ctx.emit("")
            ctx.emit(unit_word .. "             ; " .. unit_comment)
            if ctx.is_simcnc_36 then
                local is_imperial = (unit_word == "G20") or (ctx.is_imperial == true)
                local is_flat_or_round = (prof == "round" or prof == "flat")
                local g64_tol
                if is_imperial then
                    g64_tol = is_flat_or_round and "0.002" or "0.004"
                else
                    g64_tol = is_flat_or_round and "0.05" or "0.10"
                end
                ctx.emit("G94             ; units-per-minute feed mode")
                ctx.emit("G90             ; absolute positioning")
                ctx.emit("G17             ; XY plane")
                ctx.emit("G40             ; cancel cutter comp")
                ctx.emit("G49             ; cancel tool length offset")
                ctx.emit("G69             ; cancel coordinate rotation")
                ctx.emit("G64 P" .. g64_tol .. "        ; continuous-velocity path blending")
            else
                ctx.emit("G90             ; absolute positioning")
                ctx.emit("G40             ; cancel cutter comp")
                ctx.emit("G49             ; cancel tool length offset")
                if prof == "flat" then
                    ctx.emit("G94             ; units-per-minute feed mode")
                elseif eff == "inverseTimeG93" then
                    ctx.emit("G93             ; inverse-time feed mode (beta)")
                elseif eff == "modalG94" then
                    ctx.emit("G94             ; units-per-minute feed mode")
                end
            end
            if prof == "flat" then
                ctx.emit("#1123=0 ; Clear saved plate surface Z")
                ctx.emit("#1124=" .. (ctx.allow_flat_plate_z_reuse and "1" or "0") .. " ; Plate Z Reuse (0=Full IHS, 1=Continuous Sheet)")
            end
            return {}
        else
            local prof = ctx.stock_profile
            local eff = ctx.effective_feedrate_mode
            if ctx.is_simcnc_36 then
                ctx.emit("G94 ; units-per-minute feed mode")
            elseif prof == "flat" then
                ctx.emit("G94 ; units-per-minute feed mode")
            elseif eff == "inverseTimeG93" then
                ctx.emit("G93 ; inverse-time feed mode (beta)")
            elseif eff == "modalG94" or eff == "simCNC" then
                ctx.emit("G94 ; units-per-minute feed mode")
            end
            ctx.emit("G90 ; absolute positioning")
            ctx.emit("G17 ; XY plane")
            ctx.emit("G40 ; cancel cutter comp")
            ctx.emit("G49 ; cancel tool length offset")
            if ctx.is_simcnc_36 then
                ctx.emit("G69 ; cancel coordinate rotation")
                local is_imperial = (ctx.unit_mode_word == "G20") or (ctx.is_imperial == true)
                local is_flat_or_round = (prof == "round" or prof == "flat")
                local g64_tol
                if is_imperial then
                    g64_tol = is_flat_or_round and "0.002" or "0.004"
                else
                    g64_tol = is_flat_or_round and "0.05" or "0.10"
                end
                ctx.emit("G64 P" .. g64_tol .. " ; continuous-velocity path blending")
            end
            return {}
        end
    elseif p == "startup_vars" then
        if ctx.stock_profile ~= "flat" then
            return {}
        end
        ctx.emit("#1123=0 ; Clear saved plate surface Z")
        ctx.emit("#1124=" .. (ctx.allow_flat_plate_z_reuse and "1" or "0") .. " ; Plate Z Reuse (0=Full IHS, 1=Continuous Sheet)")
        return {}
    elseif p == "program_end" then
        ctx.emit("; === Program End ===")
        if ctx.is_simcnc_36 and (not ctx.is_flat_stock) then
            ctx.emit("G94 ; restore units-per-minute feed mode")
        end
        ctx.emit("M5")
        ctx.emit("G0 Z" .. ctx.safe_z_str)
        if (not ctx.plate_skew_preserve_controller)
            and ctx.scribe_hardware_mode == "pneumatic_offset"
            and (math.abs(ctx.scribe_offset_x_mm or 0.0) > 1e-6 or math.abs(ctx.scribe_offset_y_mm or 0.0) > 1e-6) then
            ctx.emit("G52 X0 Y0 ; ensure pneumatic scribe offset cancelled")
        end
        if ctx.thc_output_mode == "digitalOutput" then
            ctx.emit("M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. " ; Disable THC")
        end
        if not ctx.is_flat_stock then
            local homing = (ctx.a_axis_homing_macro == nil or ctx.a_axis_homing_macro == "") and "M112" or ctx.a_axis_homing_macro
            ctx.emit(homing .. " ; trigger SimCNC homing via macro to reset internal machine coordinates")
        end
        if (not ctx.is_simcnc_36) and (not ctx.is_flat_stock) and ctx.effective_feedrate_mode == "inverseTimeG93" then
            ctx.emit("G94 ; restore units-per-minute feed mode")
        end
        if not ctx.is_flat_stock then
            local rot_feed_raw = ctx.inter_feature_rotation_feed_rate or 0.0
            local rot_feed_mm_min = (rot_feed_raw > 0) and rot_feed_raw or math.max(rot_feed_raw, 1000.0)
            local end_linear_feed = ctx.is_imperial and (rot_feed_mm_min / 25.4) or rot_feed_mm_min
            local recenter_axis = (ctx.rotary_tube_axis == "y") and "X0" or "Y0"
            ctx.emit("G1 " .. recenter_axis .. " F" .. rc.fmt(end_linear_feed, 3))
        end
        ctx.emit("M30")
        ctx.emit("%")
    elseif p == "closed_profile_var" then
        ctx.emit("#1120=" .. ctx.width_str .. " ; stock width for closed-profile preamble")
        return {}
    end
    return nil
end

function on_feature(ctx)
    local p = ctx.phase
    if p == "swirl_comment" then
        local prefix = (ctx.tcp_adls_str and ctx.tcp_adls_str ~= "") and (ctx.tcp_adls_str .. " | ") or ""
        local kh = ctx.hardware_kerf_mode or "none"
        local is_ccw = (ctx.contour_is_ccw ~= nil) and (ctx.contour_is_ccw == true) or (ctx.contour_is_ccw == nil and ctx.is_internal)
        local dir_word = is_ccw and "CCW" or "CW"
        local kind_word = ctx.is_internal and "Internal" or "External"
        if ctx.is_simcnc_36 then
            local swirl_label = dir_word .. " - " .. kind_word
            local comp_str
            if kh == "g41" then
                comp_str = "Comp: Hardware - G41.1"
            elseif kh == "g42" then
                comp_str = "Comp: Hardware - G42.1"
            else
                comp_str = "Comp: Offline - " .. (ctx.enable_kerf_comp and "Enabled" or "Disabled")
            end
            return "; " .. prefix .. "Swirl Comp: " .. swirl_label .. " | Tangential OB | " .. comp_str
        else
            local direction_str = dir_word .. " (" .. kind_word .. ")"
            local comp_str
            if kh == "g41" then
                comp_str = "Comp: Hardware (G41.1)"
            elseif kh == "g42" then
                comp_str = "Comp: Hardware (G42.1)"
            else
                comp_str = "Comp: Offline (" .. (ctx.enable_kerf_comp and "Enabled" or "Disabled") .. ")"
            end
            return "; " .. prefix .. "Swirl Comp: " .. direction_str .. " | Tangential OB | " .. comp_str
        end
    elseif p == "post_cut_reset" then
        local ops = {}
        local updates = {}
        if ctx.enable_dynamic_parameters then
            local reset_parts = {}
            if ctx.emit_amperage then
                table.insert(reset_parts, "#1111=" .. rc.fmt(ctx.preset_amperage, 0))
                updates.last_emitted_amperage = ctx.preset_amperage
            end
            if ctx.emit_gas_pressure then
                table.insert(reset_parts, "#1112=" .. rc.fmt(ctx.preset_gas_pressure, 0))
                updates.last_emitted_pressure = ctx.preset_gas_pressure
            end
            table.insert(reset_parts, "#1090=" .. rc.fmt(ctx.preset_cut_voltage, 0))
            table.insert(reset_parts, "M" .. tostring(ctx.m_code_modulation) .. " ; Reset to base params")
            table.insert(ops, { kind = "line", text = table.concat(reset_parts, " ") })
            updates.last_emitted_voltage = ctx.preset_cut_voltage
            updates.last_emitted_ramp_flag = 0.0
        end
        if ctx.enable_dynamic_thc or (is_simcnc_36_param_thc(ctx) and ctx.thc_locked) then
            if ctx.thc_output_mode == "simCNC" then
                table.insert(ops, { kind = "line", text = "#4061 = #50 ; Ensure THC is unlocked for next pierce" })
            elseif ctx.thc_output_mode == "customMCode" then
                table.insert(ops, { kind = "line", text = "M" .. tostring(ctx.m_code_thc_unlock) .. " ; Ensure THC is unlocked for next pierce" })
            end
        end
        return { ops = ops, updates = updates }
    elseif p == "consumable_swap" then
        local ops = {}
        local updates = {}
        local is_coaxial_easy_scribe = (ctx.is_scribe == true)
            and (ctx.scribe_mode == "mark")
            and (ctx.scribe_hardware_mode == "coaxial_easyscribe")
        local uses_plasma = (not (ctx.is_scribe == true)) or (ctx.scribe_mode == "plasma_mark")
        local active = ctx.active_consumable or "none"

        if is_coaxial_easy_scribe then
            if active == "plasma" then
                if (not ctx.emitted_safe_z_retract) and (not ctx.last_z_matches_safe_z) then
                    table.insert(ops, { kind = "invalidate", z_expr = true })
                    table.insert(ops, {
                        kind = "motion",
                        g = "G0",
                        z = ctx.dynamic_safe_z,
                        comment = "  ; retract to safe Z before consumable swap",
                    })
                end
                table.insert(ops, { kind = "line", text = "M0 ; Install EasyScribe / remove plasma consumables" })
                if ctx.stock_profile == "flat" then
                    table.insert(ops, { kind = "line", text = "#1123=0 ; Clear saved Z after consumable swap" })
                    updates.has_emitted_previous_flat_cut = false
                end
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
            active = "easy_scribe"
        elseif uses_plasma then
            if active == "easy_scribe" then
                if (not ctx.emitted_safe_z_retract) and (not ctx.last_z_matches_safe_z) then
                    table.insert(ops, { kind = "invalidate", z_expr = true })
                    table.insert(ops, {
                        kind = "motion",
                        g = "G0",
                        z = ctx.dynamic_safe_z,
                        comment = "  ; retract to safe Z before consumable swap",
                    })
                end
                table.insert(ops, { kind = "line", text = "M0 ; Install plasma consumables / remove EasyScribe" })
                if ctx.stock_profile == "flat" then
                    table.insert(ops, { kind = "line", text = "#1123=0 ; Clear saved Z after consumable swap" })
                    updates.has_emitted_previous_flat_cut = false
                end
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
            active = "plasma"
        end
        updates.active_consumable = active
        return { ops = ops, updates = updates }
    elseif p == "end_label_plate_z_reuse" then
        ctx.emit("#1124=0 ; Restore full IHS after Part-ID label")
    end
    return nil
end

function on_pierce(ctx)
    local p = ctx.phase
    if p == "edge_start_check" then
        return (ctx.is_edge_start_pierce == true)
            and (not (ctx.is_scribe == true))
            and (not (ctx.is_center_mark == true))
            and (ctx.stock_profile == "flat")
    elseif p == "edge_start_ihs" then
        local ops = {}
        local updates = {}
        if ctx.has_emitted_previous_flat_cut == true then
            local dx = ctx.pierce_x - ctx.cut_start_x
            local dy = ctx.pierce_y - ctx.cut_start_y
            local dist = math.sqrt(dx * dx + dy * dy)
            local max_lip = 0.5
            local target_x
            local target_y
            local comment
            if dist > max_lip + 1e-4 then
                local scale = max_lip / dist
                target_x = ctx.cut_start_x + dx * scale
                target_y = ctx.cut_start_y + dy * scale
                comment = "rapid to edge-start lip (clamped <= 0.5 mm; reusing saved #1123 Z)"
            else
                target_x = ctx.pierce_x
                target_y = ctx.pierce_y
                comment = "rapid to edge-start pierce location (XY; reusing saved #1123 Z)"
            end
            table.insert(ops, {
                kind = "motion",
                g = "G0",
                x = target_x,
                y = target_y,
                uninv = ctx.pierce_uninv,
                comment = " ; " .. comment,
            })
            if not (ctx.allow_flat_plate_z_reuse == true) then
                table.insert(ops, {
                    kind = "line",
                    text = "#1124=1 ; Reuse saved plate Z for edge-start",
                })
                updates.edge_start_plate_z_reuse_active = true
            end
        else
            local probe_x = ctx.edge_start_probe_x or ctx.cut_start_x
            local probe_y = ctx.edge_start_probe_y or ctx.cut_start_y
            local probe_uninv = ctx.edge_start_probe_uninv or ctx.pierce_uninv
            table.insert(ops, {
                kind = "motion",
                g = "G0",
                x = probe_x,
                y = probe_y,
                uninv = probe_uninv,
                comment = " ; rapid to on-plate edge-start IHS location (solid plate)",
            })
        end
        return {
            ops = ops,
            updates = updates,
        }
    elseif p == "pre_pierce_move" then
        local ops = {}
        append_rotary_pre_pierce_ops(ops, ctx, ctx.target_label, ctx.use_initial_g92_fallback == true)
        return { ops = ops }
    elseif p == "pre_pierce_comment" then
        if ctx.scribe_mode == "mark" and ctx.scribe_hardware_mode == "pneumatic_offset" then
            ctx.emit("; (Pneumatic offset air-scribe: solenoid actuation, plasma torch OFF)")
        else
            ctx.emit("; (SimCNC M3 handles IHS, pierce height, and cut plunge)")
        end
    elseif p == "pre_torch_on" then
        if ctx.scribe_mode == "mark" and ctx.scribe_hardware_mode == "pneumatic_offset" then
            return {}
        end
        local ops = {}
        if ctx.scribe_mode == "plasma_mark" and ctx.plasma_mark_rfid_comment and ctx.plasma_mark_rfid_comment ~= "" then
            table.insert(ops, { kind = "line", text = "; " .. ctx.plasma_mark_rfid_comment })
        end

        local amps = (ctx.scribe_mode == "plasma_mark")
            and (ctx.is_center_mark and ctx.center_mark_amperage or ctx.plasma_mark_amperage)
            or ctx.preset_amperage
        local psi = (ctx.scribe_mode == "plasma_mark") and 0.0 or ctx.preset_gas_pressure
        local volts = (ctx.scribe_mode == "plasma_mark") and ctx.plasma_mark_voltage or ctx.preset_cut_voltage
        local mode = 1
        if ctx.scribe_mode == "plasma_mark" then mode = 2
        elseif ctx.scribe_mode == "mark" then mode = 3
        end
        local is_ramped_val = (ctx.is_ramped and (not ctx.is_scribe)) and 1.0 or 0.0

        local state_updates = {}

        -- 1. Material thickness for 3D ramp pierce scaling (#1110)
        if ctx.stock_thickness ~= nil then
            local emit_thick = ctx.is_imperial and (ctx.stock_thickness / 25.4) or ctx.stock_thickness
            if is_ramped_val > 0.0 or (ctx.stock_profile == "flat" and (not approx_eq(ctx.last_emitted_thickness, emit_thick))) then
                table.insert(ops, { kind = "line", text = "#1110=" .. rc.fmt(emit_thick, 4) })
                state_updates.last_emitted_thickness = emit_thick
            end
        end

        if ctx.scribe_mode ~= "mark" then
            -- 2. Dynamic Amperage (#1111) - Modal tracking
            local supports_dyn_amp = (ctx.supports_dynamic_amperage == true) or (ctx.base_supports_dynamic_amperage == true)
            local amps_changed = (ctx.last_emitted_amperage ~= nil) and (math.abs(ctx.last_emitted_amperage - amps) > 0.5)
            local is_indexed_tile_first = (ctx.is_indexed_flat_tile == true) and (ctx.last_emitted_amperage == nil)
            local should_emit_amps = (ctx.emit_amperage == true)
                or (ctx.scribe_mode == "plasma_mark" and (supports_dyn_amp or ctx.is_center_mark))
                or (supports_dyn_amp and ctx.last_emitted_amperage ~= nil)
                or (is_indexed_tile_first and (supports_dyn_amp or ctx.has_session_cut_config == true))
                or amps_changed
            if should_emit_amps and (ctx.is_scribe or (not approx_eq(ctx.last_emitted_amperage, amps))) then
                table.insert(ops, { kind = "line", text = "#1111=" .. rc.fmt(amps, 4) })
                state_updates.last_emitted_amperage = amps
            end

            -- 3. Dynamic Gas Pressure (#1112) - Modal tracking
            local pressure_changed = (ctx.last_emitted_pressure ~= nil) and (math.abs(ctx.last_emitted_pressure - psi) > 0.5)
            local should_emit_pressure = (ctx.emit_gas_pressure == true)
                or (ctx.scribe_mode == "plasma_mark" and (supports_dyn_amp or ctx.is_center_mark))
                or (supports_dyn_amp and ctx.last_emitted_pressure ~= nil)
                or pressure_changed or amps_changed
            if should_emit_pressure and (ctx.is_scribe or (not approx_eq(ctx.last_emitted_pressure, psi))) then
                table.insert(ops, { kind = "line", text = "#1112=" .. rc.fmt(psi, 4) })
                state_updates.last_emitted_pressure = psi
            end

            -- 4. Target Arc Voltage (#1090) - Modal tracking
            if ctx.is_scribe or (not approx_eq(ctx.last_emitted_voltage, volts)) then
                table.insert(ops, { kind = "line", text = "#1090=" .. rc.fmt(volts, 4) })
                state_updates.last_emitted_voltage = volts
            end
        end

        -- 4b. Pierce Delay (#1091) & Calculated Surface Feedrate (#1092) for SimCNC m3.py
        if ctx.has_session_cut_config or ctx.enable_3d_ramp_lead_in or ctx.is_ramped or ctx.enable_zero_overburn_torch_out
            or ctx.scribe_mode == "plasma_mark"
            or ctx.last_emitted_pierce_delay ~= nil
            or ctx.last_emitted_calc_feedrate ~= nil then
            local pierce_delay = ctx.is_scribe and 0.0 or ctx.effective_pierce_time_sec
            if ctx.is_scribe or (not approx_eq(ctx.last_emitted_pierce_delay, pierce_delay)) then
                table.insert(ops, { kind = "line", text = "#1091=" .. rc.fmt(pierce_delay, 4) })
                state_updates.last_emitted_pierce_delay = pierce_delay
            end
            local base_surface_feed = (ctx.flat_true_hole_enabled and ctx.is_small_hole and (not ctx.is_scribe) and (not ctx.is_feed_rate_already_true_hole_scaled))
                and (ctx.feed_rate * ctx.flat_true_hole_feed_scale)
                or ctx.feed_rate
            local calc_feed = ctx.is_imperial and (base_surface_feed / 25.4) or base_surface_feed
            if ctx.is_scribe or ctx.last_emitted_calc_feedrate == nil or math.abs(ctx.last_emitted_calc_feedrate - calc_feed) > 1e-4 then
                table.insert(ops, { kind = "line", text = "#1092=" .. rc.fmt(calc_feed, 4) })
                state_updates.last_emitted_calc_feedrate = calc_feed
            end
        end

        -- 5. 3D Ramp Lead-In Flag (#1113)
        if is_ramped_val > 0.0 or (not approx_eq(ctx.last_emitted_ramp_flag, is_ramped_val)) then
            table.insert(ops, { kind = "line", text = "#1113=" .. rc.fmt(is_ramped_val, 1) })
            state_updates.last_emitted_ramp_flag = is_ramped_val
        end

        -- 6. Process Mode (#1114)
        local force_indexed_tile_mode = (ctx.is_indexed_flat_tile == true) and (ctx.last_emitted_voltage == nil)
        if mode ~= 1 or ctx.last_emitted_process_mode ~= 1 or force_indexed_tile_mode then
            table.insert(ops, { kind = "line", text = "#1114=" .. tostring(mode) })
            state_updates.last_emitted_process_mode = mode
        end

        -- 7. Stationary Center Mark spot dwell (#1115) & standoff (#1116)
        if ctx.is_center_mark then
            local dwell_sec = (ctx.scribe_mode == "plasma_mark") and ctx.center_mark_dwell_sec or ctx.scribe_peck_dwell_sec
            table.insert(ops, { kind = "line", text = "#1115=" .. rc.fmt(dwell_sec, 3) })
            if ctx.scribe_mode == "plasma_mark" then
                table.insert(ops, { kind = "line", text = "#1116=" .. fmt_u(ctx, ctx.center_mark_standoff_mm) })
            end
        end

        if is_simcnc_36_param_thc(ctx) and (not ctx.is_center_mark)
            and (ctx.is_scribe or ctx.enable_dynamic_thc or ctx.eccentric_round_lock or ctx.stock_profile ~= "flat" or ctx.is_ramped) then
            if ctx.is_scribe then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Scribe)", false) })
            elseif ctx.eccentric_round_lock then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Eccentric)", false) })
            elseif ctx.is_small_hole then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Small Hole)", true) })
            else
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (lead-in)", false) })
            end
            state_updates.thc_locked = true
            if ctx.stock_profile == "flat" then
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
        end

        return { ops = ops, updates = state_updates }
    elseif p == "torch_on" then
        local ops = {
            { kind = "line", text = "M3 S1                         ; torch on" },
            { kind = "invalidate", f_string = true },
        }
        if ctx.stock_profile == "flat" then
            table.insert(ops, { kind = "invalidate", g_word = true })
        end
        return { ops = ops }
    elseif p == "post_torch_on_thc_lock" then
        if ctx.thc_locked then
            return {}
        end
        local ops = {}
        local state_updates = {}
        if ctx.is_scribe then
            table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Scribe)", false) })
            state_updates.thc_locked = true
            if ctx.stock_profile == "flat" then
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
        elseif ctx.enable_dynamic_thc then
            if ctx.eccentric_round_lock then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Eccentric)", false) })
            elseif ctx.is_small_hole then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Small Hole)", true) })
            else
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (lead-in)", false) })
            end
            state_updates.thc_locked = true
            if ctx.stock_profile == "flat" then
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
        elseif ctx.eccentric_round_lock then
            table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Eccentric)", false) })
            state_updates.thc_locked = true
        end
        return { ops = ops, updates = state_updates }
    end
    return nil
end

function on_torch_off(ctx)
    local p = ctx.phase
    if p == "early_torch_off" then
        local ops = {}
        local updates = {}
        if ctx.kind == "zero_overburn" then
            if ctx.arc_control_mode == "motion_sync_pin" then
                if not ctx.thc_locked then
                    table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (early extinguish)", false) })
                    updates.thc_locked = true
                end
                table.insert(ops, { kind = "line", text = "M63 P" .. tostring(ctx.torch_digital_output_pin or 1) .. " ; early arc extinguish (synchronized)" })
                updates.synchronized_torch_off_fired = true
                if ctx.stock_profile == "flat" then
                    table.insert(ops, { kind = "invalidate", g_word = true })
                end
                return { ops = ops, updates = updates, should_break = false }
            else
                if not ctx.thc_locked then
                    table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (early extinguish)", false) })
                    updates.thc_locked = true
                end
                table.insert(ops, { kind = "line", text = "M5 ; early torch-out" })
                updates.m5_fired = true
                if ctx.stock_profile == "flat" then
                    table.insert(ops, { kind = "invalidate", g_word = true })
                end
                return { ops = ops, updates = updates, should_break = false }
            end
        else
            table.insert(ops, { kind = "line", text = "M5 ; arc-off lead" })
            updates.m5_fired = true
            if ctx.is_hardware_kerf_active then
                table.insert(ops, { kind = "line", text = "G40 ; cancel hardware kerf compensation" })
                table.insert(ops, { kind = "invalidate", g_word = true })
                updates.is_hardware_kerf_active = false
            end
            return { ops = ops, updates = updates, should_break = true }
        end
    elseif p == "torch_off_and_retract" then
        local ops = {}
        local updates = {}
        if (not ctx.enable_modal_gcode) or ctx.current_plane ~= "G17" then
            table.insert(ops, { kind = "line", text = "G17                ; restore XY plane" })
            updates.current_plane = "G17"
        end
        if (not ctx.m5_fired) or ctx.synchronized_torch_off_fired then
            table.insert(ops, { kind = "line", text = "M5" })
            updates.m5_fired = true
            updates.synchronized_torch_off_fired = false
        end
        if ctx.edge_start_plate_z_reuse_active == true then
            table.insert(ops, { kind = "line", text = "#1124=0 ; Restore full IHS after edge-start" })
            updates.edge_start_plate_z_reuse_active = false
        end
        if ctx.is_hardware_kerf_active then
            table.insert(ops, { kind = "line", text = "G40 ; cancel hardware kerf compensation" })
            table.insert(ops, { kind = "invalidate", g_word = true })
            updates.is_hardware_kerf_active = false
        end
        if ctx.thc_output_mode == "digitalOutput" then
            if ctx.enable_thc_unwind_dwell and (ctx.thc_unwind_dwell_ms or 0.0) > 0 then
                local dwell_line = format_dwell_ms(ctx.thc_unwind_dwell_seconds or 0.0, "Wait for STM32 Z DRO unwind")
                if dwell_line then
                    table.insert(ops, { kind = "line", text = dwell_line })
                    if ctx.stock_profile == "flat" then
                        table.insert(ops, { kind = "invalidate", g_word = true })
                    end
                end
            end
            table.insert(ops, { kind = "line", text = "M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. " ; Disable THC" })
            updates.thc_locked = true
        end
        table.insert(ops, {
            kind = "motion",
            g = "G0",
            z = ctx.dynamic_safe_z,
        })
        return { ops = ops, updates = updates }
    end
    return nil
end

function on_thc(ctx)
    local p = ctx.phase
    if p == "flat_param_sync_boundary" then
        ctx.emit("G4 P1 ; 1 ms sync boundary before unlocking THC")
        return {}
    end
    return nil
end

function on_scribe(ctx)
    local p = ctx.phase
    if p == "stroke_transition" then
        local ops = {}
        local updates = {}
        table.insert(ops, { kind = "line", text = "M5" })
        if ctx.thc_output_mode == "digitalOutput" then
            if ctx.enable_thc_unwind_dwell and (ctx.thc_unwind_dwell_ms or 0.0) > 0 then
                local dwell_line = format_dwell_ms(ctx.thc_unwind_dwell_seconds or 0.0, "Wait for STM32 Z DRO unwind")
                if dwell_line then
                    table.insert(ops, { kind = "line", text = dwell_line })
                    if ctx.stock_profile == "flat" then
                        table.insert(ops, { kind = "invalidate", g_word = true })
                    end
                end
            end
            table.insert(ops, { kind = "line", text = "M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. " ; Disable THC" })
            updates.thc_locked = true
        end

        table.insert(ops, { kind = "invalidate", z = true, z_expr = true })
        local z_comment = ctx.is_local_label_hop
            and "low hop between Part-ID label strokes"
            or "retract to safe Z between strokes"
        table.insert(ops, {
            kind = "motion",
            g = "G0",
            z = ctx.retract_z,
            comment = "  ; " .. z_comment,
        })

        if ctx.stock_profile == "flat" then
            table.insert(ops, {
                kind = "motion",
                g = "G0",
                x = ctx.target_x,
                y = ctx.target_y,
                uninv = ctx.target_uninv,
                comment = " ; rapid to next stroke (XY)",
            })
        else
            append_rotary_pre_pierce_ops(ops, ctx, "next stroke", false)
        end

        local reuse_active = (ctx.label_plate_z_reuse_active == true)
        if ctx.stock_profile == "flat" and ctx.is_local_label_hop then
            if (not ctx.baseline_plate_z_reuse) and (not reuse_active) then
                table.insert(ops, { kind = "line", text = "#1124=1 ; Reuse saved plate Z within Part-ID label" })
                updates.label_plate_z_reuse_active = true
            end
        elseif reuse_active then
            table.insert(ops, { kind = "line", text = "#1124=0 ; Restore full IHS after Part-ID label local hop" })
            updates.label_plate_z_reuse_active = false
        end

        if ctx.current_pierce_surface_zm ~= nil and math.abs(ctx.current_pierce_surface_zm) > 1e-3 then
            table.insert(ops, { kind = "line", text = "; SIM: PIERCE_SURFACE_Z=" .. rc.fmt(ctx.current_pierce_surface_zm, 3) })
        end

        local current_thc_locked = updates.thc_locked
        if current_thc_locked == nil then
            current_thc_locked = (ctx.thc_locked == true)
        end

        if is_simcnc_36_param_thc(ctx) then
            if not current_thc_locked then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Scribe)", false) })
                updates.thc_locked = true
            end
            table.insert(ops, { kind = "line", text = "M3 S1                         ; torch on" })
            table.insert(ops, { kind = "invalidate", f_string = true, z = true, z_expr = true })
            if ctx.stock_profile == "flat" then
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
        else
            table.insert(ops, { kind = "line", text = "M3 S1                         ; torch on" })
            table.insert(ops, { kind = "invalidate", f_string = true, z = true, z_expr = true })
            if ctx.stock_profile == "flat" then
                table.insert(ops, { kind = "invalidate", g_word = true })
            end
            if ctx.enable_dynamic_thc then
                table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (Scribe)", false) })
                updates.thc_locked = true
            end
        end

        updates.has_plunged_to_cut_height = true
        return { ops = ops, updates = updates }
    elseif p == "center_mark_end" then
        local ops = {
            { kind = "line", text = "M5" },
        }
        if ctx.thc_output_mode == "digitalOutput" then
            table.insert(ops, { kind = "line", text = "M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. " ; Disable THC" })
        end
        table.insert(ops, { kind = "motion", g = "G0", z = ctx.dynamic_safe_z })
        table.insert(ops, { kind = "line", text = "#1115=0" })
        if ctx.scribe_mode == "plasma_mark" then
            table.insert(ops, { kind = "line", text = "#1116=0" })
        end
        if ctx.has_pneumatic_g52_offset then
            table.insert(ops, { kind = "line", text = "G52 X0 Y0" })
        end
        return { ops = ops }
    end
    return nil
end

function on_tab(ctx)
    local ops = {}
    local updates = {}
    -- F-02g/h: Lock THC BEFORE extinguishing the arc across the tab so THC stays strictly
    -- locked across M35 (torch off), pierce-height lift, tab rapid, M33 (torch on), and the
    -- post-tab Z plunge to cut height.
    if ctx.enable_dynamic_thc then
        if ctx.thc_output_mode == "digitalOutput" then
            table.insert(ops, { kind = "line", text = "M63 P" .. tostring(ctx.thc_digital_output_pin or 0) .. " ; Lock THC (tab transition)" })
            updates.thc_locked = true
        elseif not (ctx.thc_locked == true) then
            table.insert(ops, { kind = "line", text = thc_lock_code(ctx, "Lock THC (tab transition)", false) })
            updates.thc_locked = true
        end
    end
    table.insert(ops, { kind = "line", text = "M" .. tostring(ctx.m_code_tab_torch_off or 35) .. " ; torch off (tab)" })

    local pierce_delta = math.max(0.0, ctx.pierce_height - ctx.cut_height)
    local rel_pierce_zm = math.max(ctx.prev_rel_zm, ctx.next_rel_zm) + pierce_delta
    local lift_z_expr = format_target_z(ctx, rel_pierce_zm)

    table.insert(ops, { kind = "invalidate", g_word = true, z_expr = true })
    table.insert(ops, {
        kind = "motion",
        g = "G0",
        z_expr = lift_z_expr,
        comment = " ; lift to pierce height (tab)",
    })

    table.insert(ops, { kind = "invalidate", g_word = true })
    table.insert(ops, {
        kind = "motion",
        g = "G0",
        x = ctx.target_x,
        y = ctx.target_y,
        a = ctx.target_a,
        uninv = ctx.target_uninv,
        comment = " ; rapid across tab",
    })

    table.insert(ops, { kind = "line", text = "M" .. tostring(ctx.m_code_tab_torch_on or 33) .. " ; torch on (tab)" })
    table.insert(ops, { kind = "invalidate", z_expr = true, g_word = true, f_string = true })

    if rel_pierce_zm > (ctx.next_rel_zm or 0.0) + 1e-4 then
        if ctx.active_feed_is_g93 == true then
            table.insert(ops, { kind = "line", text = "G94 ; restore units-per-minute feed mode for post-tab Z plunge" })
        end
        local cut_z_expr = format_target_z(ctx, ctx.next_rel_zm or 0.0)
        local plunge_f = ctx.plunge_feed_str or "1000.0"
        table.insert(ops, { kind = "line", text = "G1 " .. cut_z_expr .. " F" .. plunge_f .. " ; plunge to cut height (post-tab)" })
    end

    updates.has_plunged_to_cut_height = true
    return { ops = ops, updates = updates }
end

function on_mode(ctx)
    local p = ctx.phase
    if p == "enter_cut_feed" then
        if (not ctx.is_rotary_g93) or ctx.g93_active then
            return {}
        end
        return {
            ops = {
                { kind = "line", text = "G93 ; inverse-time feed mode" },
                { kind = "invalidate", g_word = true },
            },
            updates = { g93_active = true },
        }
    elseif p == "exit_cut_feed" then
        if not ctx.g93_active then
            return {}
        end
        return {
            ops = {
                { kind = "line", text = "G94 F" .. ctx.cut_feed_g94_str .. " ; restore units-per-minute feed mode" },
                { kind = "invalidate", g_word = true, f_string = true },
            },
            updates = { g93_active = false },
        }
    end
    return nil
end
