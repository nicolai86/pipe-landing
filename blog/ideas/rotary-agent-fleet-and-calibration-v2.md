# Closed-Loop Local-LAN Fleet Dispatch, Consumable Life Forecasting, and Bevel Calibration v2

**Status:** Implemented (v1.7 #5)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (local-LAN multi-machine fleet dispatch, consumable life forecasting, and kerf/bevel recalibration; zero cloud dashboards, waterjet, oxy-fuel, or milling)

## Hook / Angle

Running two or more plasma and fiber laser tables on a shop floor usually breaks down in three predictable places: a flaky shop Wi-Fi drop causes a naive dispatcher to requeue an already-cutting sheet onto a second table, consumables fail mid-nest because cut-meter counters ignore pierce density, or an operator probes a worn nozzle and bakes 0.3 mm of blow-out into the machine's permanent kerf table. RotaryCAM v1.7 #5 turns `rotary-agent` into a fail-closed, local-LAN dispatch fabric backed by right-censored Weibull survival statistics and partition-isolated bevel/kerf recalibration.

## Outline

### 1. Fail-Closed Two-Phase Fleet Dispatch (Zero Double-Cut Guarantee)
- Enforces an explicit two-phase state machine across every dispatched job:
  `Queued -> Leased -> CommitAuthorized -> HandoffSent -> Cutting -> Completed`
- **Atomic staging:** `rotary-agent` writes incoming G-code to a dot-prefixed temporary file (`.rotarytmp_<job_id>_e<E>_<nonce>`) ignored by controller hot-folders, verifies the Ed25519 signature and SHA-256 digest, calls `fsync`, and atomically renames into the controller drop directory only after receiving `CommitAuthorized` for lease epoch `E`.
- **Fail-closed `HandoffUncertain` quarantine:** If network or lease contact drops at or past `CommitAuthorized`, the dispatcher transitions the job into `HandoffUncertain` quarantine and never auto-requeues it to another table, eliminating catastrophic double-cut scrap on an already-started sheet or pipe stick.
- **SHA-verified cancellation:** `CancelJob` carries the job's SHA-256 digest; the agent unlinks the staged or queued file only when the on-disk hash matches and returns a signed tombstone receipt.

### 2. Local-LAN Security and 7-Axis Capability Fencing
- **Zero-cloud security model:** Every `rotary-agent` authenticates with a machine-bound, revocable Bearer token, enforces SPKI-pinned TLS on all non-loopback LAN addresses (`default_fleet_require_spki_tls_lan = true`, restricting plain HTTP strictly to `127.0.0.1` / `::1`), and validates Ed25519 G-code signatures before disk commit.
- **7-axis capability fencing:** Auto-routing (`default_fleet_auto_route_enabled`) leases a job only when the target machine matches all 7 axes:
  1. Process (`Plasma` or `Fiber Laser`)
  2. Axis topology (`2D`, `4-axis`, or `5-axis`)
  3. Controller dialect
  4. Work envelope (`X`/`Y`/`Z`/tube length)
  5. Power class
  6. Available assist gas
  7. Auxiliary hardware (chucks, unloaders, fume extraction)

### 3. Right-Censored Weibull Consumable-Life Forecasting and Live Sensor Override
- **Pierce-equivalent exposure:** Tracks electrode/nozzle and laser protective-window wear as:
  $$x_i = L_{\text{cut},i} + \alpha_{\text{pierce}} N_{\text{pierce},i}$$
  (default `default_consumable_pierce_equiv_m = 0.45 m`), normalizing high-pierce small-part nests against long continuous cuts.
- **Two-regime survival estimator:**
  - When `r >= 5` uncensored end-of-life replacements exist, fits a 2-parameter Weibull `(k, lambda)` via right-censored Profile MLE that incorporates both completed replacements and currently running censored lifetimes.
  - When `0 <= r < 5`, falls back to a conjugate Gamma-prior Bayesian survival model anchored to manufacturer nominal exposure so cold-start shops never get erratic MLE extrapolations.
- **Conditional residual life and hard sensor ceiling:** Reports conditional median remaining exposure:
  $$R_{0.5}(x_{\text{cur}}) = \lambda\left(\left(\frac{x_{\text{cur}}}{\lambda}\right)^k + \ln 2\right)^{1/k} - x_{\text{cur}}$$
  Whenever live arc-voltage drift or protective-window scatter/temperature hits `>= 85%` of the alarm ceiling (`default_consumable_sensor_override_pct`), a hard override immediately forces `ReplaceSoon` regardless of statistical life remaining.

### 4. Partition-Isolated Kerf and Bevel Recalibration v2
- **Strict 8-tuple `CalibrationPartitionKey`:** Isolates every calibration table by `(machine_id, kinematics_mode, process, power_source, alloy_group, thickness_band_mm, assist_gas, nozzle_or_amp_class)`, preventing cross-contamination between 4-axis eccentric `Y`-offset, 5-axis RTCP, and 5-axis Pivot-IK tables.
- **Fresh-consumable gate:** Rejects probe or optical samples logged at `consumable_wear_pct >= 50%` (`default_cal_max_wear_gate_pct`) so worn-nozzle kerf blow-out is never baked into baseline geometry calibration.
- **Identifiability lock and zero-baseline LOOCV skill score:**
  - Locks slant kerf delta (`Delta k_slant = 0`) unless samples span at least 2 distinct bevel angles (`|beta_1 - beta_2| >= 10 deg`).
  - Validates candidate updates with a zero-baseline Leave-One-Out Cross-Validation skill score:
    $$S_0 = 1 - \frac{\sum_i (y_i - \hat{y}_{-i})^2}{\sum_i y_i^2} \ge 0.50$$
    fixing the classic mean-centered `R^2 = 0` false rejection on constant single-angle bias datasets.
- **Physical clamps and factory-preset cloning:** Enforces hard bounds (`|Delta k| <= 0.40 mm`, `|Delta beta| <= 2.0 deg`, `|Delta Y_ecc| <= 0.50 mm`) and automatically clones factory charts into a user-owned calibrated preset (`default_cal_auto_clone_factory_preset = true`) without mutating read-only factory data.

### 5. Offline-Deterministic Timeline Replay, IR Invariants, and MCP Parity
- **Frozen Timeline payloads:** Parametric Timeline ops `#86` (`ApplyFrozenCalibrationUpdateV2`) and `#87` (`ConfigureFleetDispatchAndConsumablePolicy`) embed frozen calibration coefficients and policy snapshots so Undo/Redo and deterministic replay work completely offline without contacting LAN agents.
- **Four WASM-safe runtime IR invariants:** `INV_V17_FLEET_UNCERTAIN_AUTO_REQUEUE`, `INV_V17_FLEET_CAPABILITY_FENCE_BREACH`, `INV_V17_CAL_PARTITION_CONTAMINATION`, and `INV_V17_CAL_WORN_SAMPLE_OR_SKILL_FAIL` surface any dispatch or calibration violation directly in the diagnostics trace.
- **Operator defaults and MCP parity:** All 9 settings (`UserPreferences` tags `357..=365`) expose the right-hand `⋮` defaults menu, and `rotarycam-mcp` provides full programmatic parity via `dispatch_fleet_job`, `cancel_fleet_job`, `get_consumable_life_forecast`, and `apply_calibration_probe_v2`.

## Key Shop-Floor Takeaways
- Never auto-requeue a job whose network link dropped mid-handoff: verify the controller drop folder or wait for a SHA-verified tombstone before clearing a `HandoffUncertain` quarantine.
- Track pierce-equivalent cut meters rather than raw cut distance, and trust the 85% live arc-voltage or window-temperature ceiling override before starting a long plate nest.
- Run kerf and bevel calibration probes only on fresh consumables (`< 50%` wear), and include at least two bevel angles separated by `>= 10 deg` whenever you want to calibrate slant kerf (`Delta k_slant`).
- Keep SPKI-pinned TLS enabled across shop LAN tables so signed G-code handoffs stay tamper-proof without introducing cloud dependencies or internet requirements.
