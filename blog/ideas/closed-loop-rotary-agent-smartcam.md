# Closed-Loop Adaptive SmartCAM: Feeding Live THC and Consumable Telemetry Back Into the Planner

**Status:** Implemented (v1.6 #6)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma and Fiber Laser (Pro Shop, paired with the `rotary-agent` THC/SYNC sidecar)

## Hook / Angle

Traditional CNC CAM is strictly open-loop: you post G-code, walk to the table, and watch the same nest tip up a slug on cut #14, clip a nozzle, or drift out of bolt-hole tolerance as an electrode erodes across a shift. Operators patch the symptom at the controller, and the next run repeats the exact same failure. RotaryCAM v1.6 closes the loop by aggregating live `rotary-agent` THC and Hypertherm SYNC telemetry into deterministic, human-reviewable Tier-1 SmartCAM policy priors with cut-ID provenance, strict physical bounds, and atomic Parametric Timeline undo.

## Outline

### 1. Deterministic Telemetry Aggregation and Provenance Digests
- `rotary-agent` persists `CutEvent` streams (decimated Z-RMS buckets, tip-up spike flags, and corner-dive tracking flags) alongside `WearResult` arc-voltage snapshots.
- `SummarizeClosedLoopTelemetry` sorts cut records deterministically, sanitizes non-finite sensor readings, and quantizes sheet XY locations onto a `50.0 mm` spatial grid into a finite `ClosedLoopTelemetrySummary`:
  - `TipUpClusters` (capped at 256 clusters per summary) recording `tipUpCount`, `maxZSpikeMm`, and `meanZSpikeMm`.
  - `WearDriftSummary` recording `cartridgeId`, `nominalArcVoltageV` (default `128.0 V`), `observedArcVoltageV`, `wearDriftV`, and `estimatedWearPct`.
  - `CornerDiveClusters` recording `cornerDiveCount`, `maxDiveMm`, and `meanCornerAngleDeg`.
- Every summary carries a SHA-256 `provenanceDigest` and explicit `evidenceCutIds` (for example `cut #14, #18, #21`) so every proposed CAM adjustment traces directly back to measured table events rather than black-box heuristics.

### 2. Three Bounded Physical Priors (Tip-Up, Wear Drift, and Corner Dive)
- **Tip-Up Cluster Prior (`tip_up_count >= 2`):**
  - Escalates plasma `safe_retract_z_mm` (default base `15.0 mm`) or fiber laser `frog_leap_hazard_z_mm` by:
    $$\Delta z = \max\bigl(5.0,\; \min(15.0,\; z_{\text{spike,max}} + 3.0)\bigr)\text{ mm}$$
  - Strictly clamped to `machine_max_z_mm - 5.0` mm so the head never collides with the upper Z soft limit.
  - Elevates `auto_tab_policy` `recommended_tab_count` (capped at 6 tabs) while strictly respecting `#73` `MatingProtectedEdgeSpan` weld and mating-face exclusions (requiring at least `5%` free contour fraction to place tabs and capping conservatively when free span drops below `35%`).
- **Arc-Voltage Wear Drift Prior (`wear_drift_v >= 4.0 V`):**
  - As electrode hafnium erodes, steady-state arc voltage climbs above the nominal baseline and the plasma column widens, oversizing holes and undercutting external profiles.
  - While `wear_pct < 85%` and `wear_drift_v < 12.0 V`, SmartCAM proposes bounded kerf widening (at most `min(max_kerf_adjust_pct, 25%)` and never exceeding `+0.40 mm`) paired with feedrate derating (hard floor `>= max(min_feed_scale_pct / 100, 0.80)`).
  - At `wear_pct >= 85%` or `wear_drift_v >= 12.0 V`, the planner refuses to mask a dead electrode and emits `WearDriftConsumableReplaceWarning` instead of derating further.
- **Corner-Dive / Z-Tracking Prior (`corner_dive_count >= 2`):**
  - Expands `AthcLockWindow` lead and corner lock distance (default base `4.0 mm`) by `+2.0` to `+6.0 mm` so torch height control stays locked through sharp deceleration zones where voltage spikes otherwise drive the torch into the plate.

### 3. Policy Precedence Tiering and Zero Silent Mutation
- Every closed-loop recommendation executes strictly at `PolicyPrecedenceTier::SmartCAMPolicy` (Tier 1). It never silently overwrites Tier-3 (`SessionExplicitSetting`) or Tier-4 (`PerFeatureUserOverride`) operator locks (such as explicit session kerf width or manual per-feature tab positions).
- The gRPC boundary cleanly separates read-only evaluation from state mutation:
  - `ProposeClosedLoopSmartCamPriors` computes `Before -> After` numeric deltas with zero side effects.
  - `ApplyClosedLoopSmartCamPriors` executes only after explicit operator selection in the compact, non-blocking SmartCAM review card (or an intentional MCP call), recording an atomic `TimelineOpPayload::ApplyClosedLoopSmartCamPriors` with a complete rollback snapshot and refreshing `window.RotaryTimeline`.
- One-click Timeline Undo restores the exact pre-adaptation retract Z, retention tabs, kerf width, and feedrate scale, preserving offline Timeline replay parity.

### 4. Failure Modes Prevented and WASM-Safe Runtime IR Invariants
- Five pure-Rust, WASM-safe invariants in `invariants_v16_closed_loop.rs` audit every proposed and applied prior with zero false positives when disabled:
  1. `INV_V16_CL_UNBOUNDED_WEAR_DERATING`: blocks runaway kerf widening (`> 25%` or `> +0.40 mm`), feedrate collapse (`< 0.80` scale), or silent derating on dead consumables (`>= 85%` wear or `>= 12.0 V` drift).
  2. `INV_V16_CL_PRECEDENCE_VIOLATION`: blocks any unapproved overwrite of Tier-3 or Tier-4 operator overrides.
  3. `INV_V16_CL_TAB_ON_MATING_FACE`: forbids auto-tab elevation on `#73` protected weld or mating edges.
  4. `INV_V16_CL_Z_ESCALATION_SOFT_LIMIT`: guarantees escalated retract Z remains strictly within `max_z_travel_mm - 5.0`.
  5. `INV_V16_CL_PROVENANCE_MISSING`: requires a non-empty SHA-256 summary digest, cut-ID evidence list, and human-readable provenance reason.
- Verified end-to-end by the `w81_closed_loop_smartcam.py` fuzz oracle and a deterministic `thcagent/simulator.go` loopback Playwright E2E spec proving zero silent mutation before approval and real compiled G-code `Z`, tab, kerf, and `F` deltas after approval.

### 5. Operator Preferences, Review Ergonomics, and MCP Parity
- Every threshold is configurable per shop via the right-hand `⋮` UserPreferences menu (`closed_loop_smartcam_enabled`, `closed_loop_min_tipup_count`, `closed_loop_min_wear_drift_v`, `closed_loop_max_kerf_adjust_pct`, `closed_loop_min_feed_scale_pct`, `closed_loop_require_human_review`).
- First-class MCP tools (`get_closed_loop_telemetry_summary`, `propose_closed_loop_smartcam_priors`, `apply_closed_loop_smartcam_priors`) expose the exact same read-propose-approve contract so shift-change automation can inspect telemetry drift and queue human-reviewed adaptations before the next sheet loads.

## Key Shop-Floor Takeaways
- Treat recurring tip-ups as a retract and retention-tab problem rather than a one-off table pause: let spatial cluster telemetry escalate frog-leap Z clearance and add tabs automatically while keeping weld-prep mating faces clean.
- Use bounded arc-voltage wear derating to hold bolt-hole and fit-up tolerances across mid-life consumables, but always honor the `85%` wear / `+12.0 V` replacement warning instead of trying to out-program a burned electrode.
- Keep critical manual overrides locked at Tier 3 or Tier 4 without fear of drift: closed-loop priors stay strictly at Tier 1, surface exact `Before -> After` deltas with cut-ID evidence, and remain fully reversible via Parametric Timeline Undo.
- Dial in shop-wide guardrails once in `⋮` Preferences (such as tighter `closed_loop_max_kerf_adjust_pct` for precision fiber laser nests or lower `closed_loop_min_tipup_count` on heavy bevel plate).
