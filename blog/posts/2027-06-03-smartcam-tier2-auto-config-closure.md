---
title: "Closing the Last Eight Manual SmartCAM Toggles"
date: 2027-06-03
slug: smartcam-tier2-auto-config-closure
description: "RotaryCAM v1.6 builds a deterministic Tier-2/3 SmartCAM policy engine for common-line, slug handling, ramp pierces, G41/G42 kerf, joinery, scribing, bend relief, and rotary stick flip under operator precedence."
tags: [v1.6, smartcam, nesting, plasma-physics, fiber-laser, rotary]
author: "Raphael Randschau"
image: /blog/assets/smartcam-tier2-auto-config-closure-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Stop Flipping Eight Manual CAM Toggles Every Nest"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts. See every automated decision in plain English before you strike an arc."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Even after a CAM system picks the right cut chart and places retention tabs, table operators still spend 10 to 15 minutes per nest flipping the same eight "expert" switches. Should these 6 mm mild-steel brackets use common-line cutting? Will that 90 mm slug straddle a slat and tip up into a fiber laser nozzle? Does this 16 mm baseplate have enough clearance for a moving ramp pierce? Did someone leave hardware `G41` kerf enabled on a contour with micro-tabs?

Flip one switch the wrong way on 1.5 mm 304 stainless and heat distortion ruins half a sheet. Miss a chuck keep-out check on a 6-meter RHS tube stick and you end up stopping the job mid-run for a manual flip-and-rechuck.

In RotaryCAM v1.6, we implemented Rules `#6` through `#13` inside a deterministic, pure-Rust, WASM-safe Tier-2/3 SmartCAM policy engine (`tier2_auto_config.rs` and `tube_stick_orientation.rs`). It evaluates all eight settings directly from B-Rep geometry, table slat pitch, alloy metallurgy, and stock constraints without adding any new top-level UI panels, surfacing every decision with plain-English provenance while we finish wiring the remaining policy outputs into downstream toolpath and nest planners.

![Three-panel engineering diagram showing RotaryCAM v1.6 Tier-2 SmartCAM auto-configuration: five-tier precedence resolution on the left, warp-gated common-line and 4-way slug arbitration in the center, and thick-plate ramp pierce, G41 kerf safety, and SO(3) rotary stick orientation on the right.](../assets/smartcam-tier2-auto-config-closure-overview.png "How Tier-2/3 SmartCAM derives eight shop-floor settings from geometry and machine limits while respecting operator locks (click to zoom)")

## 1. Strict 5-Tier Precedence and Zero New Top-Level Panels

Fabricators distrust "magic" CAM automation for a good reason: if a solver quietly undoes a tweak you made five minutes ago, you stop trusting the post-processor. Every Tier-2/3 rule in v1.6 resolves through `SmartCAMPrecedenceResolver` using a strict five-level hierarchy:

```text
Lowest Priority                                          Highest Priority
SafeBaselineDefault < SmartCAMPolicy < UserPreference < SessionExplicitSetting < PerFeatureUserOverride
```

SmartCAM policies evaluate at `SmartCAMPolicy`, below `UserPreference`, `SessionExplicitSetting`, and `PerFeatureUserOverride`. When a session switch or per-feature override is set, SmartCAM backs off and logs why, with one deliberate safety exception: Rule `#9` passes `session_explicit = None` when hardware `G41`/`G42` blockers exist, overriding `has_explicit_hardware_kerf` so an unsafe contour cannot slip through. Note also that every `SmartCAMPrecedenceResolver::resolve(...)` call in `tier2_auto_config.rs` currently passes `None` for the `user_preference` tier parameter; the `⋮` preferences toggle whether each `enable_auto_*` rule runs rather than locking target CAM settings at `PolicyPrecedenceTier::UserPreference`.

Three execution modes keep rollout auditable:

- **`Off`**: Produces byte-identical legacy output with zero Tier-2 mutations.
- **`AdvisoryOnly`**: Evaluates the Tier-2/3 rules and displays a read-only provenance diff without mutating the feature plan.
- **`Active`**: Propagates direct `SmartCAMFeaturePlan` mutations where higher-priority locks do not exist (`common_line_eligibility` in `#6`, `auto_tab_recommended` in `#7`, and `receiver_slot_expansion_mm` / `slot_corner_relief*` in `#10`). In the current `SmartCAMPolicyOrchestrator::evaluate_with_context` integration, `apply_tier2_feature_policies` is still called with `Tier2FeatureHints::default()` and its returned `Tier2FeatureEvaluation` is discarded, while `apply_tier2_stock_policies` keeps `tier2_stock_eval.decisions` and discards the stock-level output fields (`auto_scribe_part_labels`, `auto_scribe_bend_ticks`, `adjusted_sheet_k_factor`, `hole_near_bend_relief_feature_ids`, and `stick_orientation`). Wiring those remaining recommendations into `FeatureMachiningPlan`, `GCodeSettings`, and live nest execution is the next step before final v1.6 release.

We added **zero new top-level UI panels**. Every decision renders with plain-English provenance inside the existing **Show Smart CAM Diff** drawer, with 1-click override or revert per feature or session. Inside the existing Smart CAM **Material & Shop Inputs** drawer, eight toggle rows backed by eight `⋮` UserPreferences keys (`smart_cam_enable_auto_flat_common_line`, `smart_cam_enable_auto_slug_arbitration`, `smart_cam_enable_auto_pierce_lead_selection`, `smart_cam_enable_auto_kerf_arbitration`, `smart_cam_enable_auto_joinery_sizing`, `smart_cam_enable_auto_flat_scribe`, `smart_cam_enable_auto_sheet_bend_kfactor`, and `smart_cam_enable_auto_stick_orientation`) persist which rules run by default, with Parametric Timeline Undo/Redo and MCP parity (`update_smart_cam_settings`, `get_smart_cam_plan`).

## 2. Warp-Gated Common-Line Cutting and 4-Way Slug Arbitration (`#6`, `#7`)

Two of the fastest ways to save pierces or wreck a torch head live right on the flat-sheet nest: shared-kerf common-line cutting and internal slug handling.

**Rule `#6`: Flat 2D Common-Line Arbitration (`FlatCommonLineArbitration`)**
Common-line cutting merges adjacent straight edges into a single kerf pass, cutting pierce counts and skeleton scrap on thick mild steel. On thin or high-residual-stress alloys, it is a trap: once the shared cut releases internal stress, the sheet shifts and the next pass gouges the part. SmartCAM automatically enables flat common-line cutting (propagating `common_line_eligibility` directly onto `SmartCAMFeaturePlan`) on `MildCarbonSteel` and `GalvanizedSteel` with `t > 3.0 mm`, a straight edge segment `>= 15.0 mm`, and a non-precision weld intent (`ProductionMigGeneral` or `StructuralOpenRootAwsD11`). It automatically blocks common-line cutting on:

- `AusteniticStainless` (304/316) and `PrecipitationAluminum` (6061/7075) at **all thicknesses** (both set `forbid_common_line_double_heat = true`),
- Thin warp-prone `WorkHardenedAluminum` (such as 5052/5083) at `t <= 3.0 mm` (above `3.0 mm`, work-hardened aluminum leaves common-line unchanged rather than auto-enabling),
- Wear and HSLA plate (`AR400`, `Hardox`, `S700MC`),
- Tight-tolerance `WeldProcessIntent` classes (`TightFusionTigThinMig`, `CosmeticShowExterior`, and `MechanicalSlipFit`) where thermal drift breaks weld fit-up.

**Rule `#7`: Unified 4-Way Slug Management (`SlugManagement`)**
A cutout slug is only harmless if it drops cleanly between slats or stays pinned to the sheet. For every internal cutout, SmartCAM compares the cutout's minimum-area oriented bounding box (OBB) against your machine's configured slat pitch and kerf width, then evaluates four deterministic strategies in order for both plasma and fiber laser:

| Strategy | Geometric Trigger (Evaluation Order) | Shop-Floor Result |
|---|---|---|
| `Vaporize` | 1st: `max_span <= 2.5 * kerf_width` | Consumed safely in place with zero loose slug. |
| `DropFree` | 2nd: `min_span < 0.75 * slat_pitch` and NOT (`thickness_mm <= 3.5 && aspect >= 2.5 && area_mm2 >= 400.0`) | Falls cleanly into the water table or slag tray while excluding thin, elongated tip-up-prone slugs. |
| `DropPartitionChop` | 3rd: `min_span >= 0.75 * slat_pitch`, `max_span >= 1.25 * slat_pitch`, and `area_mm2 >= 1200.0` | Recommends `CutoutDropPartitionMode::AutoTipUpOnly` (the enum defines `AutoTipUpOnly` and `AggressiveAll`) to slice the slug into drop-safe halves. |
| `MicroTabRetain` | 4th: Unconditional `else` fallback across all sheet thicknesses | Sets `auto_tab_recommended` on `SmartCAMFeaturePlan` so the slug stays pinned to the skeleton. |

In live orchestrator runs today, `auto_tab_recommended` propagates directly to `SmartCAMFeaturePlan`, while `recommended_drop_partition_mode` is returned on `Tier2FeatureEvaluation` and not yet wired into `FeatureMachiningPlan` or `GCodeSettings`.

> **Fewer blown nozzles, less manual guesswork.** RotaryCAM evaluates slat pitch, material warp risk, and cutout geometry automatically before you post G-code, so your operator can review every recommendation in plain English instead of hunting down tip-up traps by hand. [Download the Free Trial](../../download/thanks.html) and run your own DXF or STEP nests offline.

## 3. Thick-Plate Ramp Piercing and `G41`/`G42` Kerf Safety (`#8`, `#9`)

Piercing 16 mm or 20 mm mild steel with a stationary plasma torch blasts molten slag straight back into the shield cap and nozzle orifice. Moving 3D ramp pierces solve that problem by translating along the lead-in while the arc punches through, deflecting blowback away from the consumables. The catch: if the lead-in is too short, the torch reaches the finished part edge before the arc breaks through the bottom of the plate.

**Rule `#8`: Pierce and Lead-In Geometry (`PierceAndLeadGeometry`)**
On thick plasma plate (`t >= 12.0 mm`), the policy recommends 3D ramp piercing (`enable_3d_ramp_pierce`) only when available clearance meets or exceeds `min_lead_in_length_for_ramp_mm`. When clearance falls below that threshold, the ramp-pierce branch simply skips without emitting a `PolicyDecision` record (so no tight-clearance explanation appears in the diff drawer). When `hints.available_lead_in_clearance_mm` is `None` (which is always true in `SmartCAMPolicyOrchestrator` today because it passes `Tier2FeatureHints::default()`), clearance is estimated as `0.45 * inscribed_diameter` of the opening (or `min_ramp_lead + 2.0` if no inscribed diameter is present) rather than measured external scrap clearance. Across all thicknesses, Rule `#8` recommends tight-pocket `Linear` leads when `inscribed_d < 4.0 * nominal_lead`, sweeping `TangentArc` leads on `alloy.forbid_sharp_corner_pierce` alloys (`AR400`, `Hardox`, `S700MC`) as well as `CosmeticShowExterior` and `StructuralOpenRootAwsD11`, and edge-starts on raw stock boundaries. Both `enable_3d_ramp_pierce` and `recommended_lead_in_strategy` are currently returned on `Tier2FeatureEvaluation` and await wiring into `FeatureMachiningPlan` and `GCodeSettings`.

**Rule `#9`: Hardware (`G41`/`G42`) vs. Software Kerf (`KerfCompensationArbitration`)**
Hardware cutter compensation (`G41`/`G42`) lets operators dial nozzle wear at the CNC control on clean, untabbed flat profiles, but fails on micro-tabs, variable-radius kerf, hairpin slivers, rotary stock, or unsupported controllers. When any unsafe blocker triggers, Rule `#9` records a software-kerf decision with plain-English provenance and passes `session_explicit = None` to `SmartCAMPrecedenceResolver`, overriding `has_explicit_hardware_kerf` as a safety override instead of backing off to a session lock. Two wiring gaps remain ahead of v1.6: first, `tier2_auto_config::controller_supports_hardware_g41` currently excludes only 4 of 26 dialects (`LangmuirFireControl`, `GrblHal`, `GrblHalLaser`, `GenericG94`), treating the other 22 dialects as G41-capable at the policy layer, whereas the planner/post-processor gate `ToolpathCAMSettings::supports_hardware_kerf_in_post` supports hardware `G41`/`G42` on 9 plasma dialects (`SimCnc`, `CandCncCommandCnc`, `EdingCnc`, `HyperthermEia`, `LinuxCncQtPlasmaC`, `Mach3`, `Mach4Ess`, `PlanetCnc`, `Uccnc`). Second, `effective_use_hardware_kerf` is currently returned on `Tier2FeatureEvaluation` and discarded in `SmartCAMPolicyOrchestrator` rather than mutating `GCodeSettings` directly.

## 4. Joinery Fit-Up, Auto-Scribe, and Bend-Zone Guardrails (`#10`, `#11`, `#12`)

Cutting accurate parts is only half the job; they still have to form on the press brake and assemble on the welding table.

- **Rule `#10` (`WeldmentJoineryAutoSizing`):** Unless user-locked, Rule `#10` updates `SmartCAMFeaturePlan` directly on `ReceiverSlot` and `ClearanceSlot` features (`receiver_slot_expansion_mm`, `receiver_slot_width_expansion_mm`, `slot_corner_relief`, and `slot_corner_relief_radius_mm`), propagating directly in live orchestrator runs. It does not touch `TabAndSlotConfig`, which is seeded separately in `feature_tab_slot.rs`. Slot clearance derives from the active cut-chart kerf, calibrated taper, and `WeldProcessIntent` (base clearance `0.15 mm` for TIG, `0.30 mm` for MIG and `StructuralOpenRootAwsD11`), and corner relief exclusively assigns `SlotCornerReliefKind::DogBoneDiagonal` (`SlotCornerReliefKind` supports `None`, `TBoneLongitudinal`, `DogBoneDiagonal`, `TBoneTransverse`, and `Stadium`, with no teardrop variant) with radius `0.65 * max(k_bot, k_nom)` (falling back to `k_bot = 0.85 * k_nom` when `bottom_kerf_width_mm` is unset).
- **Rule `#11` (`FlatAutoScribeArbitration`):** On visually similar nested flat parts (`>= 85%` bounding-box and area congruence), the policy recommends part-ID scribing and bend-line ticks strictly when the machine profile declares a pneumatic/coaxial scribe or fiber-laser etch head. In the current orchestrator integration, `nested_flat_parts` is still passed as an empty slice (`&[]`), so the `>= 85%` congruence check does not trigger in live orchestrator runs yet, and `auto_scribe_part_labels` / `auto_scribe_bend_ticks` are not yet applied downstream.
- **Rule `#12` (`SheetBendKFactorAndRelief`):** The policy computes material-family K-factor offsets (`Mild 0.0`, stainless `+0.02`, `5052`/`6061` aluminum `-0.02`, HSLA/Hardox `+0.03`, clamped to `[0.15, 0.50]`) and flags `hole_near_bend_relief_feature_ids` when bolt holes or tab slots intrude into press-brake bend zones, preventing ovalized holes. In `SmartCAMPolicyOrchestrator`, the provenance decisions are recorded while `adjusted_sheet_k_factor` and `hole_near_bend_relief_feature_ids` await downstream wiring.

## 5. Rotary Stick `0°`/`180°` SO(3) Auto-Flip and Runtime IR Invariants (`#13`)

On a rotary tube cutter, loading a 6-meter stick backwards can force a manual flip-and-rechuck just to clear the chuck jaws. Rule `#13` (extracted into `tube_stick_orientation.rs`) evaluates `0°` versus `180°` end-for-end stick orientation lexicographically:

1. **`rechuck_required == false`** (primary goal: eliminate manual flip-and-rechuck),
2. **Fewer chuck and tailstock keep-out collisions**,
3. **Lower dead-zone scrap length (mm)**,
4. **Deterministic `0°` tie-break**.

Every candidate flip is mathematically constrained to a rigid-body `SO(3)` rotation (`det(R) = +1.0`), guaranteeing zero accidental mirroring of left/right-hand copes. It also respects `can_flip_end_for_end_in_pack`, so origami fold-notch bars and asymmetric angle iron never flip illegally. If `stock.length > max_x_travel_mm`, SmartCAM emits an `OverlengthSpliceSuggestion` proposing an axial X splice plane clear of existing holes and notches. In the current orchestrator wiring, `max_x_travel_mm` reads `settings.stock_tube_length_mm` rather than a Machine Settings axial X travel limit, and `stick_orientation` is recorded in policy decisions rather than applied to the live rotary nest yet.

Five WASM-safe runtime IR invariants are defined in `invariants_v16_tier2.rs` and exercised across unit tests and fuzz oracle `w77_tier2_auto_config.py`:

- `S3_TIER2_AUTO_SCRIBE_WITHOUT_HEAD`: Blocks auto-scribe output when no scribe or etch head exists.
- `S3_TIER2_PRECEDENCE_VIOLATION`: Flags any SmartCAM write that overwrote a higher-precedence lock.
- `S3_TIER2_G41_UNSAFE_CONTOUR`: Catches `G41`/`G42` on tabbed, slivered, rotary, or unsupported contours.
- `S3_TIER2_RAMP_PIERCE_UNDER_MIN_LEAD`: Blocks 3D ramp pierces under minimum scrap lead-in length.
- `S2_TIER2_STICK_FLIP_CHIRALITY_VIOLATION`: Verifies `det(R) = +1.0` on every oriented stick.

In live program execution (`evaluate_v16_runtime_invariants` in `invariants_v16_runner.rs`, the sole production caller, since `rotary-pipeline/src/execute.rs` does not call `check_v16_tier2_invariants`), only `S3_TIER2_AUTO_SCRIBE_WITHOUT_HEAD` is currently populated from compiled program state (`auto_scribe_emitted` strictly for `ScribeOrigin::AssemblyWitness`, paired with `machine_has_scribe_capability`). The other four invariants currently receive hardcoded benign defaults (`mutated_by_tier2: false`, `hardware_kerf_g41_active: false`, `contour_unsafe_for_g41: false`, `ramp_pierce_enabled: false`, `min_lead_in_length_for_ramp_mm: 0.0`, `stick_flipped_180: false`, `stick_transform_det: 1.0`, `stick_flip_violated_origami_guard: false`), so wiring live compiled telemetry into all four checks is part of closing out v1.6.

## Putting It to Work on Your Table

To prepare for Tier-2/3 SmartCAM as v1.6 lands, keep your physical table measurements accurate in **Machine Settings** (table slat pitch, chuck keep-out depth, and scribe/etch head capability) alongside your stock tube length. Run unfamiliar jobs in `AdvisoryOnly` or `Active` mode, glance at **Show Smart CAM Diff** to verify the reasoning, and use the eight `⋮` toggles in **Material & Shop Inputs** to control which rules run by default as we finish wiring the remaining downstream outputs and runtime invariant hooks.

Ready to see how RotaryCAM handles your real flat-plate and rotary tube jobs without cloud logins or subscription lock-in? [Download the Free Trial](../../download/thanks.html) and test it offline on your own STEP and DXF files today.
