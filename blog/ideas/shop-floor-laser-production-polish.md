# Shop-Floor Fiber Laser Production Polish: Film Vaporization, Stitch-Bend Joinery, and Breakthrough Sensors

**Status:** Implemented (v1.7 #4)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Fiber Laser (2D flat sheet and 4/5-axis rotary tube/profile cutting; zero waterjet, oxy-fuel, or milling)

## Hook / Angle

Every fiber laser shop fights the same three daily production snags: protective plastic film bubbling into the cut head or fouling protective windows, press-brake bottlenecks on low-volume brackets and tube joints, and wasted pierce dwell seconds multiplied across every hole in a nest. Most CAM packages bolt on brittle workarounds (raw `Z` offsets that fight autofocus heads, fixed-blank stitch slots that wreck finished bend dimensions, or unguarded optical pierce sensors that false-trigger on zinc flash and copper back-reflection). RotaryCAM v1.7 #4 solves all three from laser optics, sheet-forming mechanics, and controller-dialect contracts.

## Outline

### 1. Protective-Film Vaporization Without Autofocus Crashes or Window Fouling
- Call out the two classic CAM defects when pre-vaporizing protective film on brushed stainless or aluminum: emitting raw `Z` axis words to defocus the beam (which collides with `cypcut_fscut`/BCS100 capacitive height controllers and motorized autofocus lenses) and leaving 16 bar through-cut nitrogen active (which blasts molten polyethylene back across the kerf and fouls the protective window).
- Route Gaussian spot defocus (`+4.0` to `+10.0 mm`, default `6.0 mm`) exclusively through `on_laser_params("film_vaporize", defocus_mm, power_w, gas_bar)` with zero raw `Z` words on autofocus or BCS100 heads, always emitting explicit `"sense"` (capacitive plate-find) before `"lock"` (height hold) when transitioning between vaporization and through-cut passes.
- Drop assist gas to low-pressure `1.0` to `2.5 bar` air or N2 (default `1.5 bar`, hard runtime invariant ceiling at `3.0 bar`) and schedule `Auto` `PerPart` vaporization immediately preceding each part's cut pass with explicit regulator blowdown (`16 bar -> 1.5 bar`) and ramp-up (`1.5 bar -> 16 bar`) pressure-settling dwells to avoid whole-sheet thermal drift.

### 2. Fail-Closed PVC / HCl Safety Interlock and Audited Overrides
- Vaporizing chlorinated PVC protective film releases corrosive hydrogen chloride (HCl) gas that etches optics, corrodes linear motion hardware, and creates an immediate respiratory hazard on the shop floor.
- Model film chemistry explicitly via `ProtectiveFilmKind::{PolyethylenePe, PvcChlorinated, UnknownUnverified}` (defaulting to laser-safe `PolyethylenePe`).
- Enforce a fail-closed emission gate: `PvcChlorinated` and `UnknownUnverified` block G-code generation unless the active machine profile declares `acid_scrubbed_extraction == true` AND the operator records an explicit safety acknowledgement in Parametric Timeline op `#84` (`ConfigureLaserFilmAndPierceSensor`), verified by runtime invariant `INV_V17_FILM_PVC_HCL_UNACKNOWLEDGED`.

### 3. Press-Brake-Free Stitch-Bend, Living-Hinge, and Zero-Drift Sheet Unfolding
- Couple `SheetBendExecutionMode::{PressBrake, StitchBend, LivingHinge}` directly into `propagate_bend` during 3D STEP unfolding so bend deduction is recomputed from the true stitch or hinge neutral axis, giving zero blank-length drift between 3D CAD geometry and hand-formed final parts.
- On already-flat 2D DXF imports where the outer blank cannot be resized, emit an explicit `DXF_2D_FIXED_BLANK_BD_DELTA` diagnostic reporting the exact leg-length delta.
- Enforce a two-regime, alloy-aware chord-closure law:
  - `SingleKerfPinch`: permitted only on ductile alloys (`MildSteel`, `304`/`316`, `5052-H32`) where inner kerf closure bends without cracking; hard-blocked on brittle or work-hardened grades (`6061-T6`, `7075-T6`, `AR400`/Hardox) by `INV_V17_STITCH_BRITTLE_SINGLE_KERF_PINCH`.
  - `RelievedObround`: sizes obround relief slots to exact inner-chord compression:
    $$\Delta c = \theta (R_{\text{in}} + k t)$$
    for thicker or brittle grades.
  - `LivingHinge`: computes exact zero-pinch parallel slit row count:
    $$N_{\text{rows}} = \left\lceil \frac{\theta (R_{\text{in}} + t/2)}{w_{\text{kerf}}} \right\rceil$$
    so bend curvature closes smoothly without torsional tear.
- Enforce minimum web ligament $l_{\text{web}} \ge \max(1.5\,t, 1.2\text{ mm})$ to all nearby holes and `#73` `ProtectedEdgeSpan` boundaries.

### 4. Bevel-Scaled Tube Joinery (`SharkFin`, `HookAndSlot`, and Laser `TubeOrigami`)
- Angled tube tabs traverse a diagonal wall thickness of $t / \cos\beta$; nominal-thickness slots bind during fit-up and force operators to grind tabs by hand.
- Compute `bevel_scaled_slip_clearance_mm(t, bevel_deg, kerf_mm)` (default slip clearance `0.25 mm`) so angled `SharkFin` and `HookAndSlot` tube joints account for diagonal wall thickness and kerf automatically.
- Tune fiber-laser `TubeOrigami` corner relief radii and lead-in offsets to prevent inner-corner burn-out on thin-wall square and rectangular tubing.

### 5. `PierceLine` Breakthrough-Sensor Hooks With Reflective-Alloy and Blind-Time Guards
- Optical breakthrough sensors reclaim significant cycle time on dense nests by terminating pierce dwells as soon as the beam punches through, but unguarded triggers cause premature travel starts and nozzle collisions.
- Hard auto-disable optical sensing on **Copper, Brass, and Bronze**, where intense back-reflection saturates photodiodes and causes false breakthrough trips.
- Enforce a mandatory Stage-1 blind-time floor on Aluminum, Galvanized Steel, and every active sensor pierce before arming the input:
  $$t_{\text{blind}} = \max(0.080\text{ s},\; 0.35 \cdot t_{\text{pierce,nom}})$$
  eliminating false triggers from initial surface-oxide or zinc-coating flash.
- Emit controller-native synchronized blocks (`G04 F<t_blind>` plus `ID=2 WHEN $A_IN[<ch>] >= <thresh> DO ...` with hard max-pierce timeout on `sinumerik_840d_one`; `G04 X<t_blind>` plus `#WAIT INP[<ch>]=1 TIMEOUT=<t_max>` on `beckhoff_twincat`) using configurable `default_pierce_sensor_timeout_scale` (default `1.5`).
- Keep `rs274_shadow` and `phase1_laser.rs` in strict lockstep so shadow G-code validation and laser phase verification parse synchronized breakthrough blocks cleanly without false rejections.

### 6. Runtime Invariants, Preferences, Timeline, and MCP Parity
- Five WASM-safe runtime IR invariants (`invariants_v17_laser_polish.rs`) catch misconfiguration before G-code leaves the shop PC:
  - `INV_V17_FILM_Z_WORD_ON_AUTOFOCUS`: blocks raw `Z` words for film defocus on `cypcut_fscut`/BCS100/autofocus heads.
  - `INV_V17_FILM_HIGH_PRESSURE_GAS`: blocks `"film_vaporize"` gas pressure above `3.0 bar`.
  - `INV_V17_FILM_PVC_HCL_UNACKNOWLEDGED`: blocks `PvcChlorinated` or `UnknownUnverified` vaporization without `acid_scrubbed_extraction` plus Timeline ack.
  - `INV_V17_STITCH_BRITTLE_SINGLE_KERF_PINCH`: blocks `SingleKerfPinch` on `6061-T6`, `7075-T6`, and `AR400`.
  - `INV_V17_PIERCE_SENSOR_REFLECTIVE_OR_NO_BLIND`: blocks breakthrough sensing on Copper/Brass/Bronze or when $t_{\text{blind}} < \max(0.080\text{ s}, 0.35\,t_{\text{pierce,nom}})$.
- Ten persisted user preferences (proto tags `347..=356` with right-hand 3-dot `⋮` menus, including `default_film_defocus_mm = 6.0`, `default_film_gas_bar = 1.5`, `default_stitch_bend_slot_regime = "auto_alloy"`, and `default_tube_joinery_slip_clearance_mm = 0.25`) keep shop defaults consistent across sessions.
- Parametric Timeline ops `#84..=#85` (`ConfigureLaserFilmAndPierceSensor`, `ConfigureStitchBendAndTubeJoinery`), four MCP tools (`configure_film_vaporization`, `acknowledge_pvc_extraction_safety`, `configure_stitch_bend_joinery`, `configure_pierce_breakthrough_sensor`), fuzz oracle `w87_laser_production_polish.py`, and Playwright E2E coverage keep UI, automation, and G-code emission aligned.

## Key Shop-Floor Takeaways
- Never use raw `Z` height moves to defocus an autofocus or BCS100 head for film vaporization: route defocus through `on_laser_params("film_vaporize")` at `1.0` to `2.5 bar` gas, schedule `PerPart` with pressure-settling dwells, and verify laser-safe PE film before running.
- Switch prototype and press-brake-free STEP brackets to `StitchBend` or `LivingHinge` directly in the unfold stage so bend deduction matches hand-forming physics, and rely on the alloy guard to block single-kerf pinch on `6061-T6`, `7075-T6`, and `AR400`.
- Let `bevel_scaled_slip_clearance_mm` size angled `SharkFin` and `HookAndSlot` tube tabs so $t / \cos\beta$ diagonal wall thickness never causes binding on the welding table.
- Enable `PierceLine` breakthrough sensing on Sinumerik 840D/ONE and Beckhoff TwinCAT nests to shave pierce cycle time safely, backed by automatic Copper/Brass/Bronze disable and the `max(0.080 s, 0.35 * t_pierce_nom)` blind-time floor.
