---
title: "Alloy Metallurgy and ISO 9013 Guardrails for Plasma and Fiber Laser"
date: 2027-06-01
slug: smartcam-metallurgy-and-iso9013
description: "Inside RotaryCAM v1.6: deterministic alloy metallurgy policies, Neumann-image thermal modeling, ISO 9013 speed windows, and what is wired into G-code vs. policy-only today."
tags: [v1.6, plasma-physics, fiber-laser, bevel, metallurgy, iso-9013]
author: "Raphael Randschau"
image: /blog/assets/smartcam-metallurgy-and-iso9013-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Inspect Alloy Metallurgy Policies and Cut Plans Offline"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts. Inspect alloy classification, policy diagnostics, and deterministic cut plans."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Most CAM packages treat 16 mm Hardox 450, 10 mm S700MC structural gussets, and 6 mm 304L stainless like mild steel with a different feedrate lookup. On the shop floor, that shortcut turns expensive alloy plate into scrap.

Pierce on a sharp corner of Hardox 450, and a cold crack splits open during weld fit-up. Common-line cut S700MC crane brackets, and the double heat pass softens the tempered edge below spec. Nest tight 304L stainless webs back-to-back, and rust blooms along the heat-affected zone (HAZ) six months later. Scribe a part number across a 6061-T6 bend line, and the bracket snaps in the press brake.

RotaryCAM v1.6 introduces a deterministic alloy metallurgy policy layer, ISO 9013:2017 cut-quality math, and WASM-safe runtime invariants for plasma and fiber laser cutting. Because this is an engineering-in-progress preview, this post lays out both the physics models already running in the v1.6 policy engine and the exact downstream G-code and cache wiring still being closed before release.

![Three-panel engineering diagram showing Hardox 450 sweeping arc lead-ins, 304L adiabatic-image thermal skip sequencing, and AP242 PMI to ISO 9013 speed windows with bevel wedge HAZ bias.](../assets/smartcam-metallurgy-and-iso9013-overview.png "Architecture overview: alloy metallurgy guardrails, thermal sensitization modeling, and ISO 9013 speed windows in RotaryCAM v1.6 (click to zoom)")

## 1. Eight Alloy Families, Zero Cloud Lookups

When you import a STEP/XCAF assembly or pick a stock grade in RotaryCAM v1.6, a pure-Rust, WASM-safe classifier maps the material string deterministically into eight metallurgy families with zero cloud calls: mild carbon steel (`A36`, `S355`), martensitic wear plate (`AR400` to `AR500`, `Hardox`), HSLA thermo-mechanical steel (`S700MC`, `Strenx 700`), austenitic stainless (`304`, `304L`, `316L`), precipitation-hardened aluminum (`6061-T6`, `7075-T6`), work-hardened aluminum (`5052`, `5083`), copper/brass, and galvanized steel.

Each family encodes real physical constants in `AlloyMetallurgyProfile`: IIW carbon equivalent (`CE_IIW`, for example `0.50` on AR400 and `0.65` on AR500/Hardox 500), thermal diffusivity (`alpha`), volumetric heat capacity (`rho * cp`), maximum linear heat input, sensitization window, preheat threshold (`12.0 mm` on AR500/Hardox 500 in the profile), ligament multiplier, and nitrogen gas preference.

| Alloy Family | Physical Constraint | Shop-Floor Failure | Current v1.6 Policy Evaluation |
| :--- | :--- | :--- | :--- |
| **Hardox / AR400-500** | `CE_IIW = 0.50` (AR400) to `0.65` (AR500) | Cold-cracked corners | Computes `min_arc_r = max(4.0, 0.5 * t)`, preheat advisory at `wear_plate_preheat_min_thickness_mm` (`15.0 mm` default), policy decisions |
| **S700MC / Strenx 700** | `800 J/mm` max linear heat | Tempered HAZ softening | Emits warning `PolicyDecision` above `800 J/mm` and sets `common_line_eligibility = false` on feature plan |
| **304 / 304L / 316L** | `alpha = 4.1 mm^2/s`, 550 to 850 C | Chromium carbide rust | Neumann-image dwell kernel in `FlatThermalModel` (not yet passed into live orchestrator); `N2` info `PolicyDecision` |
| **6061-T6 / 7075-T6** | `Mg2Si` overaging | Weak webs, bend cracks | Computes `1.35x` ligament multiplier and bend-zone scribe suppression on `MetallurgyFeatureEvaluation` |

Operator control stays strict via `SmartCAMPrecedenceResolver`: `Off` (the default) stays byte-identical to legacy output, `AdvisoryOnly` emits read-only diffs without mutating plans, and `Active` enables policy evaluation while preserving explicit per-feature operator edits.

## 2. Modeling Cold Cracks, Softened Edges, and Press-Brake Fractures

Three alloy families account for most hidden structural scrap on plasma and fiber laser tables. Here is what the v1.6 policy engine evaluates today, and which downstream G-code hooks are still being wired.

### Martensitic Wear Plate (AR400, Hardox 450, AR500)
High-carbon wear plate (`CE_IIW = 0.50` on AR400 up to `0.65` on AR500/Hardox 500) forms brittle, untempered martensite around the pierce puddle. Piercing directly on a sharp corner creates a notch that cold-cracks under residual stress.

`AlloyMartensiticCrackGuard` (`evaluate_wear_plate_martensitic_guards`) computes a thickness-scaled minimum sweeping arc radius (`min_arc_r = max(4.0 mm, 0.5 * t)`, or `8.0 mm` on 16 mm Hardox 450), writes `min_sweeping_arc_lead_in_radius_mm = Some(8.0)` onto `MetallurgyFeatureEvaluation`, flags `common_line_eligibility = false`, emits `PolicyDecision` diagnostics, and raises a hydrogen-cracking preheat advisory once plate thickness meets `wear_plate_preheat_min_thickness_mm` (default `15.0 mm`, which currently shadows AR500's `12.0 mm` profile threshold unless lowered).

Downstream execution is not wired to mutate geometry yet: `SmartCAMFeaturePlan` does not carry a lead-in radius or strategy field, `SmartCAMPolicyOrchestrator` currently discards the returned `MetallurgyFeatureEvaluation`, and `LeadInOutPlanner` does not read `AlloyMetallurgyProfile` or auto-scale `LeadInConfig.arc_radius` (which defaults to `7.0 mm`, causing 16 mm Hardox 450 to trip `S3_METALLURGY_AR400_SHARP_CORNER_PIERCE` until the operator raises the arc radius). Sharp-corner pierce vertices are not yet geometrically blocked, and flat-sheet common-line deferral does not yet check `feature_plan.common_line_eligibility`.

### HSLA-TMCP Structural Steel (S700MC, Strenx 700)
Thermo-mechanically rolled steels get their 700 MPa yield strength from fine grain structure and micro-alloy precipitates. Excessive linear heat input dissolves those precipitates and softens the structural edge.

`AlloyHazSofteningGuard` (`evaluate_hsla_s700_guards`) estimates linear heat input (`Q_lin = eta * V * I / v` using `eta = 0.22` and a fixed `125.0 V` model voltage for plasma rather than `settings.cut_voltage`, or `eta = 0.18 * rated_power_watts / v` for fiber laser). When estimated `Q_lin` exceeds `800 J/mm`, it emits a Warning `PolicyDecision` rather than clamping feedrate, amperage, or laser power. It also marks `feature_plan.common_line_eligibility = Some(false)`, though flat-sheet common-line G-code compilation does not yet act on that flag.

### Precipitation-Hardened Aluminum (6061-T6, 7075-T6)
Heat trapped in a thin web between a bolt hole and an edge overages `Mg2Si` precipitates, while thermal scribing across a bend line nucleates press-brake cracks. `AlloyOveragingLigamentGuard` (`evaluate_precipitation_aluminum_guards`) records `ligament_multiplier = 1.35` and `suppress_bend_zone_scribe = true` on `MetallurgyFeatureEvaluation`. Because `SmartCAMPolicyOrchestrator` currently discards that evaluation struct, Stage 2 `SmartCAMGeometryGuardrail::minimum_ligament_mm` still runs earlier using `max(2.0 * k_nom + 1.0, 1.2 * t)` without the `1.35x` alloy multiplier, and `GCodeGenerator` does not yet strip bend-corridor scribe features from emitted G-code.

> **Verify your cut plans before expensive alloy plate hits the table.** Load your own Hardox, S700MC, or 6061-T6 STEP and DXF files offline in RotaryCAM, inspect lead-in radii, cut order, and diagnostics locally, and catch risky setups before the torch fires. [Download the Free Trial](../../download/thanks.html)

## 3. Modeling the 550 to 850 C Sensitization Trap in 304, 304L, and 316L

Austenitic stainless steel conducts heat roughly three times slower than mild steel (`alpha = 4.1 mm^2/s` vs. `12.5 mm^2/s`). When a plasma torch or fiber laser cuts two contours back-to-back across a narrow stainless web, heat cannot escape fast enough.

If the web lingers between **550 C and 850 C**, chromium carbides (`M23C6`) precipitate along the grain boundaries. That depletes nearby chromium and destroys corrosion resistance, a defect known as sensitization.

Standard 2D thermal models miss this on real nests because they assume an infinite, uncut sheet. On a real table, an already-cut kerf is an air gap. Heat hits that empty slot and bounces back into the narrow ligament instead of conducting away.

```text
  Prior kerf (air gap = zero heat flux)
  ======================================
        ^  heat reflects back  ^
        |  into narrow web     |
  --------------------------------------  <-- Current cut traps 550-850 C heat
                                              (target for future ThermalSkipSequence)
```

In `FlatThermalModel`, we implemented **Levichev-Dewil-Duflou Neumann zero-flux image reflections** (`pair_temperature_rise_with_images_k`) across up to four nearest prior kerfs and sheet boundaries, paired with `sensitization_dwell_seconds` to integrate cumulative residence time in the 550 to 850 C band over a deterministic 16-point cooling grid (`[0, 3 * tau_cool]`).

In `AlloyMetallurgyProfile::for_material_name`, both low-carbon L-grades (`304L` and `316L`) carry a **25.0 second** profile dwell limit, while standard `304` and `316` use **12.0 seconds**. Note that `metallurgy_policy` currently overrides `profile.max_sensitization_dwell_s` whenever `stainless_max_sensitization_dwell_s > 0.0`, and because that setting defaults to `12.0 s`, `304L` and `316L` also evaluate against `12.0 s` unless you raise the setting manually.

Two live-pipeline hooks are still pending before thermal skip sequencing affects emitted G-code:
1. `SmartCAMPolicyOrchestrator::evaluate_with_options` currently passes `thermal_ctx: None`, so sensitization dwell is not yet evaluated during live SmartCAM planning or G-code generation.
2. Neither Stage 4 `SmartCAMSequencePolicy` nor flat-pack `run_thermal_sa` (which currently uses `pair_temperature_rise_k` without Neumann image reflections) injects a `ThermalSkipSequence` reorder yet, and the `N2` assist-gas preference currently emits an informational `PolicyDecision` without changing gas settings.

## 4. AP242 PMI to ISO 9013 Speed Windows and Bevel Wedge HAZ Bias

Slowing an entire sheet down for two precision bores wastes table hours; running everything at production speed puts tight bores out of square. RotaryCAM v1.6 reads validated **AP242 PMI tolerances** from your STEP file (or an explicit `iso9013_default_class` override from `auto` and `range1` through `range4`) and evaluates each feature against **ISO 9013:2017** perpendicularity bands:

- **ISO 9013 Range 1:** `u1 = 0.05 + 0.003 * t`
- **ISO 9013 Range 2:** `u2 = 0.15 + 0.007 * t`

On 12 mm plate, Range 1 allows `0.086 mm` of perpendicularity deviation and Range 2 allows `0.234 mm`. For a bore calling out a `0.08 mm` PMI tolerance, `evaluate_iso9013_speed_window` maps the feature to Range 1 target speed-scale bands (`0.78 to 0.92x` for HD plasma, `0.85 to 0.96x` for fiber laser), and maps Range 2 features to `0.88 to 1.00x` (plasma) or `0.92 to 1.00x` (fiber laser).

Right now, `evaluate_iso9013_speed_window` writes those windows onto the discarded `MetallurgyFeatureEvaluation` and emits an informational `PolicyDecision`. It does not yet mutate `SmartCAMFeaturePlan`, `SmartCAMFeatureRecipeResult.applied.feed_scale`, or `GCodeSettings.feed_rate_overrides`, so downstream G-code compilation does not yet scale emitted feedrates automatically.

### Acute Bevel Noses and `BevelAsymmetricHazBias`
On weld-prep bevels, an acute bevel nose has less parent metal behind the cut face to sink heat, so standard overburn and corner dwell can melt back the root land. `BevelAsymmetricHazBias` (`evaluate_bevel_wedge_haz_bias`) models this with a wedge conduction factor `psi_wedge = (pi / 2) / (pi / 2 - |beta|)`.

At a 45-degree bevel (`psi_wedge = 2.0`), the policy computes `bevel_corner_dwell_scale = 1 / psi_wedge` (`0.50x`) on the discarded `MetallurgyFeatureEvaluation`, and `SmartCAMFeaturePlan` has no corner-dwell field yet, so corner dwell is not scaled in G-code. The policy does scale `SmartCAMFeaturePlan.post_closure_over_travel_mm` by `1 / sqrt(psi_wedge)` (`0.71x`), though that field is currently consumed only by 2D/4-axis closed-contour lead-outs rather than the 5-axis bevel pass planner/compiler.

## 5. Runtime Invariants, Six Settings, and Current Caveats

The v1.6 invariant suite defines five WASM-safe checks in `evaluate_v16_runtime_invariants`, gated so they run only when SmartCAM `execution_mode` is set to `Active` (default is `Off`) **and** `enable_metallurgy_guardrails` is enabled (including `S3_ISO9013_SPEED_OUT_OF_WINDOW`):

1. `S3_METALLURGY_AR400_SHARP_CORNER_PIERCE` (checks `lead_cfg.arc_radius` and `rotational_sweep_mm` against the thickness floor; does not yet verify whether `LeadInStrategy` is an arc or whether the pierce lands on a sharp corner)
2. `S3_METALLURGY_S700_COMMON_LINE_DOUBLE_HEAT`
3. `S3_METALLURGY_STAINLESS_SENSITIZATION_EXCEEDED` (currently inactive during live G-code compilation because the runner passes `sensitization_dwell_s: None`)
4. `S3_ISO9013_SPEED_OUT_OF_WINDOW` (currently inactive during live G-code compilation because the runner passes `iso9013_speed_window: None` and `effective_speed_scale: None`)
5. `S3_METALLURGY_6061_SCRIBE_IN_BEND_ZONE` (checks `SurfaceFeatureType::Scribe` dimensions for `inBendZone` or `bendCorridorScribe` metadata keys rather than intersecting `bend_corridors` geometrically)

Six v1.6 settings are exposed across the 3-dot UserPreferences menu, Parametric Timeline Undo/Redo, and `rotarycam-mcp` (`get_smart_cam_plan` and `update_smart_cam_settings`):

- `smart_cam_enable_metallurgy_guardrails`
- `smart_cam_enable_iso9013_pmi_speed_windows`
- `smart_cam_iso9013_default_class`
- `smart_cam_enable_bevel_haz_bias`
- `smart_cam_stainless_max_sensitization_dwell_s`
- `smart_cam_wear_plate_preheat_min_thickness_mm`

One known caching caveat to be aware of in the current build: `SmartCAMPolicyOrchestrator::compute_input_fingerprint_with_siblings` does not yet include `stock.material`, `stock.cad_material_name`, or these six policy fields in the fingerprint hash, and `SmartCamServiceImpl` evaluates with `use_cache: true`. On an already-cached part, toggling these settings or changing stock material can return stale cached SmartCAM decisions until the fingerprint key is updated.

## Try RotaryCAM Offline on Your Own Parts

Load your own STEP and DXF production files offline with zero cloud lock-in, inspect cut plans and diagnostics locally, and follow along as we wire these v1.6 metallurgy policies all the way through G-code emission.

[Download the Free Trial](../../download/thanks.html)
