# Alloy Metallurgy and ISO 9013 SmartCAM Guardrails for Plasma and Fiber Laser

**Status:** Implemented (v1.6 #1)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (2D flat sheet and 4-axis/5-axis rotary profiles)

## Hook / Angle

Most CAM suites treat Hardox 450, S700MC, 304L stainless, and 6061-T6 aluminum like mild steel with a different feedrate lookup. On real shop floors, that shortcut causes cold-cracked wear-plate corners, softened structural edges, sensitized stainless webs that rust along the heat-affected zone (HAZ), and overaged aluminum brackets that fracture in the press brake. RotaryCAM v1.6 #1 builds alloy metallurgy and ISO 9013 cut-quality physics directly into deterministic SmartCAM policies and automatic runtime invariants.

## Outline

### 1. Deterministic Alloy Metallurgy Classification (8 Families, Pure Rust/WASM)
- `AlloyMetallurgyProfile` (`rotary-geom-core/src/alloy_metallurgy.rs`) deterministically classifies stock or XCAF CAD material strings into 8 metallurgy families with zero cloud calls:
  - `MildCarbonSteel` (A36, S235, S355, 1018)
  - `WearPlateMartensitic` (AR400, AR450, AR500, Hardox, Raex, XAR)
  - `HslaThermoMechanical` (S700MC, Strenx 700, Weldox, Domex)
  - `AusteniticStainless` (304, 304L, 316, 316L, 1.4301, 1.4404)
  - `PrecipitationAluminum` (6061-T6, 7075-T6, 2024, 6082)
  - `WorkHardenedAluminum` (5052, 5083, 3003), `CopperBrass`, and `GalvanizedSteel`
- Every profile encodes first-principles constants: IIW carbon equivalent (`carbon_equivalent_iiw`), thermal diffusivity (`alpha_mm2_s`), volumetric heat capacity (`rho_cp_j_per_mm3_k`), maximum linear heat input (`max_linear_heat_input_j_per_mm`), sensitization window, preheat thickness threshold, ligament multiplier, and nitrogen gas preference.
- Strict `SmartCAMPrecedenceResolver` gating guarantees `Off` stays byte-identical to legacy output, `AdvisoryOnly` emits read-only diffs without mutating plans, and `Active` never overrides Tier 4 per-feature operator edits.

### 2. Alloy-Specific HAZ, Cracking, and Bend-Zone Guardrails
- **AR400 / Hardox martensitic wear plate (`CE_IIW ~ 0.58`):**
  - Piercing directly on a sharp corner creates an untempered martensite notch that cold-cracks under residual stress.
  - `AlloyMartensiticCrackGuard` blocks sharp-corner pierces, enforces sweeping scrap-side arc lead-ins (`min_arc_r = max(4.0, 0.5 * t)`), forbids common-line double heating, and emits a hydrogen-cracking preheat advisory at `t >= 15.0 mm`.
- **S700MC / Strenx 700 HSLA-TMCP:**
  - Excessive linear heat input ($Q_{\text{lin}} = \eta V I / v$) dissolves micro-alloy precipitates and softens the tempered fine-grain yield strength.
  - `AlloyHazSofteningGuard` enforces an `800 J/mm` linear heat input ceiling and blocks common-line double-heating on structural edges.
- **6061-T6 / 7075-T6 precipitation-hardened aluminum:**
  - `AlloyOveragingLigamentGuard` enforces a `1.35x` minimum hole-to-edge ligament floor to prevent `Mg2Si` overaging collapse.
  - Suppresses thermal scribing or etching inside press-brake `bend_corridors` where surface heat marks nucleate cracks during bending.

### 3. Adiabatic-Image Green's Kernel for Stainless Sensitization (550 to 850 C)
- Austenitic stainless conducts heat slowly (`alpha = 4.1 mm^2/s` vs. `12.5 mm^2/s` in mild steel). When consecutive cuts trap heat in a narrow web, grain boundaries linger in the 550 to 850 C chromium carbide (`M23C6`) precipitation window and lose corrosion resistance.
- `FlatThermalModel` upgrades its finite-spot 2D Green's kernel with Levichev-Dewil-Duflou Neumann zero-flux image reflections across up to `K_img = 4` nearest prior kerfs and sheet edges (`ThermalBoundarySeg`), capturing heat reflection off already-cut slots.
- `sensitization_dwell_seconds` integrates cumulative residence time `t_550_850` on a deterministic 16-point grid over `[0, 3 * tau_cool]` via `FastExpNegLut`.
- Exceeding `12.0 s` (304) or `25.0 s` (316L) fires `AlloySensitizationThermalGuard`, preferring `N2` assist gas and injecting a `ThermalSkipSequence` jump so the ligament cools before the adjacent contour runs.

### 4. AP242 PMI to ISO 9013:2017 Speed Windows and Bevel Wedge HAZ Bias
- Maps validated AP242 PMI tolerances (`FeaturePmiToleranceSummary.effective_tolerance_mm`) or an explicit `iso9013_default_class` (`auto`, `range1` to `range4`) against ISO 9013 perpendicularity bands:
  - Range 1: $u_1 = 0.05 + 0.003 t$
  - Range 2: $u_2 = 0.15 + 0.007 t$
- `Iso9013SpeedWindow` clamps feedrate into process-specific speed-scale bands: Range 1 targets `[0.78, 0.92]` for HD plasma and `[0.85, 0.96]` for fiber laser; Range 2 targets `[0.88, 1.00]` for plasma and `[0.92, 1.00]` for fiber laser.
- On 5-axis weld-prep bevels, an acute bevel nose has less parent metal to conduct heat away. `BevelAsymmetricHazBias` models this via:
  $$\psi_{\text{wedge}} = \frac{\pi / 2}{\pi / 2 - |\beta|}$$
  scaling corner dwell by `1 / psi_wedge` and overburn by `1 / sqrt(psi_wedge)` so acute weld edges do not melt back or lose root land geometry.

### 5. WASM-Safe Runtime Invariants, Fuzz Oracles, and Studio Parity
- Five WASM-safe IR invariants (`invariants_v16_metallurgy.rs`) automatically audit every compiled program with zero false positives on mild steel:
  1. `S3_METALLURGY_AR400_SHARP_CORNER_PIERCE`
  2. `S3_METALLURGY_S700_COMMON_LINE_DOUBLE_HEAT`
  3. `S3_METALLURGY_STAINLESS_SENSITIZATION_EXCEEDED`
  4. `S3_ISO9013_SPEED_OUT_OF_WINDOW`
  5. `S3_METALLURGY_6061_SCRIBE_IN_BEND_ZONE`
- Continuously verified by fuzz oracle `w76_metallurgy_iso9013.py` and behavioral Playwright E2E specs (`v16_metallurgy_iso9013.spec.mjs`) covering Hardox 450 16 mm arc lead-ins, AP242 PMI Range 1 feedrate drops, and 304L thermal-skip G-code reordering.
- Full studio parity: 3-dot UserPreferences (`smart_cam_enable_metallurgy_guardrails`, `smart_cam_enable_iso9013_pmi_speed_windows`, `smart_cam_iso9013_default_class`), Parametric Timeline Undo/Redo (`PatchSmartCamPolicy`), and `rotarycam-mcp` (`update_smart_cam_settings`, `get_smart_cam_plan`).

## Key Shop-Floor Takeaways
- Set exact alloy grades (such as `Hardox 450`, `S700MC`, `304L`, or `6061-T6`) in your STEP/XCAF material properties or stock panel so RotaryCAM selects the right metallurgical guardrails automatically instead of falling back to mild steel.
- Keep `smart_cam_enable_metallurgy_guardrails` enabled on wear-plate and structural HSLA nests to eliminate sharp-corner micro-cracks and double-heated common-line edges before the sheet hits the table.
- Let AP242 PMI tolerances drive ISO 9013 Range 1/2 speed windows per feature so precision bearing bores and mating edges slow down for squareness while non-critical exterior cuts stay at full production speed.
- Review `AlloySensitizationThermalGuard` and `BevelAsymmetricHazBias` decisions in the SmartCAM inspector (or via `get_smart_cam_plan` in MCP) whenever nesting tight stainless webs or steep 5-axis weld preps.
