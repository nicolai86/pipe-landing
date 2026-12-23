# ASME Piping Catalog and 2D Parametric Piping Accessories for Plasma and Fiber Laser

**Status:** Implemented (v1.6 #12)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (no waterjet, oxy-fuel, milling, or external CAD plugins)

## Hook / Angle

Pipe shops still burn hours redrawing standard slip-on ring flanges in CAD, fighting broken `arcsin` spreadsheets on equal-diameter saddle repads, and discovering on the welding table that a bore was cut to raw pipe OD instead of ASME $B_{\text{min}}$ or a bolt hole was tapered out by thick-plate plasma. RotaryCAM v1.6 embeds an offline, deterministic ASME/AWWA/MSS piping catalog directly into the WASM-safe geometry kernel and pairs it with 2D parametric accessory generators that feed straight into flat-sheet nesting and SmartCAM hole-quality guardrails.

## Outline

### 1. Offline Deterministic Piping Standards Catalog (ASME, AWWA, MSS)
- Zero-OCCT, zero-I/O, pure-Rust/WASM lookup tables (`piping_catalog/`) backed by `const` tables and deterministic `libm` math, with a lossless `DN 15..1200 <-> NPS 1/2"..48"` bijection.
- Covers six shop-critical standards under a unified data contract:
  - ASME B36.10M and B36.19M pipe schedules (`5, 5S, 10, 10S, 20, 30, 40, 40S, STD, 60, 80, 80S, XS, 100, 120, 140, 160, XXS`).
  - ASME B16.5 flanges (`1/2"..24"`, Classes `150..2500`) and ASME B16.47 Series A (MSS SP-44) and Series B (API 605) (`26"..48"`, Classes `75..900`).
  - AWWA C207 steel ring flanges (`4"..48"`, Classes `B, D, E, F`), ASME B16.9 butt-weld fitting center-to-end take-outs, and MSS SP-97 branch outlet cutouts.
- Explicit raised-face inclusion bit (`rf_height_included_in_thickness_and_y`): `true` on Class 150 and 300 (where the `1.6 mm` / `1/16"` raised face is included inside tabulated $t_f$ and hub length $Y$) and `false` on Class 400 and above (where the `6.4 mm` / `1/4"` raised face adds on top, $f_{\text{RF,excl}} = 6.4\text{ mm}$). Shared across plate thickness, hub setback, and PCF/IDF spool import.
- Tabulated slip-on bore clearances ($B_{\text{min}}$) rather than raw pipe OD (for example, NPS 6" pipe OD `168.3 mm` maps to ASME B16.5 $B_{\text{min}} = 170.7\text{ mm}$) and standard bolt-hole clearance $d_{\text{hole}} = d_{\text{bolt}} + 3.175\text{ mm}$ (`+1/8"`), overridable only under `FlangeStandard::Custom`.
- Every plate-cut ASME B16.5 or B16.47 ring flange carries a persistent, non-dismissible plate-ring advisory (`B16.5 Bolt-Pattern Plate Ring`, non-hubbed, verify ASME B31.3 code compliance) across IR diagnostics, Studio UI cards, and exported Shop PDFs.

### 2. Plate, Slip-On, and Blind Flanges with SmartCAM Thick-Plate Protection
- Default two-holing bolt patterns compute `start_angle_deg = 180.0 / N` (`22.5 deg` on 8-bolt, `15.0 deg` on 12-bolt) so bolt holes straddle the vertical and horizontal centerlines out of the box, with explicit angle overrides when a custom clock angle is required.
- Alignment marks default to `ScribeOnly`: four `8.0 mm` radial `"SCRIBE"` ticks at `0, 90, 180, 270 deg` inward from the OD, plus a concentric OD weld-toe scribe circle at $D_{\text{toe}} = D_{\text{pipe,OD}} + 2 \cdot w_{\text{fillet}}$ on slip-on rings for fast pipe centering and fillet gauging.
- Optional `OuterRimMicroNotch` is hard-clamped to `depth_mm <= 2.0 mm` (default `1.5 mm`) on the outer diameter only and strictly forbidden on the inner bore to eliminate weld-root and gasket stress risers.
- Catalog flange thickness propagates automatically into `StockInfo.thickness_mm`, so SmartCAM thick-plate hole guardrails ($d_{\text{hole}} / t < 1.0\text{ to }1.5$ on plasma) convert undersized bolt holes into `CenterSpot` drill-start marks on heavy plasma plate while keeping full cuts on fiber laser or thin plate.
- Optional `v1.5` convex `YTop` weld-prep bevel metadata attaches cleanly to the inner bore or outer chamfer without disturbing 2D kerf invariants.

### 3. Geodesically Unrolled Saddle Repads Without Equal-Diameter NaN Failures
- Flat patterns unroll along the neutral bending axis:
  $$R_{\text{neutral}} = R_{\text{run}} + K \cdot t_{\text{pad}}, \quad K \in [0.33, 0.55]\; (\text{default } 0.50)$$
  mapping cylinder coordinates $(x, \theta)$ to $(u, v) = (x,\; R_{\text{neutral}} \cdot \theta)$.
- Inner branch clearance ($\Gamma_{\text{hole}}$) evaluates the pipe-to-branch intersection on both cylindrical surfaces ($\lambda = 0$ at ID and $\lambda = 1$ at OD) against radius $R_{\text{br}} + c_{\text{weld}}$ across branch angles $\alpha \in [30^\circ, 90^\circ]$ and lateral offsets $e$, then takes the 2D radial outer envelope in $(u, v)$ space.
- On oblique laterals ($\alpha < 90^\circ$), the dual-surface envelope automatically captures the $+t_{\text{pad}}\cot\alpha$ clearance shift at the obtuse toe so the rolled pad drops cleanly over the branch without hand grinding.
- Outer pad boundary ($\Gamma_{\text{outer}}$) is computed by 2D Euclidean outward polygon offset (`KerfJoin::Round` by `pad_width_mm`) of $\Gamma_{\text{hole}}$ rather than analytical cylinder-radius inversion, completely eliminating $\arcsin((R_{\text{br}} + W_{\text{pad}}) / R_{\text{run}})$ domain `NaN` failures on equal-diameter (`8" x 8"`) and large-branch tees.

### 4. AutoSplitOver180 Split Repads, Weep-Hole Clearance, and ASME B31.3 Guardrails
- Circumferential wrap is measured directly from the unrolled outer envelope: $\Delta\theta_{\text{outer}} = (v_{\max} - v_{\min}) / R_{\text{neutral}}$.
- When `AutoSplitOver180` is enabled and $\Delta\theta_{\text{outer}} > 180^\circ$, the planner deterministically splits $\Gamma_{\text{outer}} \setminus \Gamma_{\text{hole}}$ along the longitudinal crown/saddle symmetry seam ($v = v_{\text{mid}}$) with a configurable weld gap (default `3.0 mm`), producing two ready-to-roll half-pads and two weep holes (one per half) per ASME B31.3 section 328.5.4(g).
- A `1/4" NPT` (`11.11 mm` tap-drill) weep hole is placed at the 2D medial low-point flank with strict weld-toe clearance:
  $$d_{\text{toe}} \ge \max(15.0\text{ mm},\; 1.5 \cdot t_{\text{pad}})$$
  from $\Gamma_{\text{hole}}$, $\Gamma_{\text{outer}}$, and any split seam. If the configured pad width cannot satisfy $2 \cdot d_{\text{toe}} + d_{\text{weep}}$, the engine emits a structured `CamError` warning instead of placing an unsafe hole.
- `WeepHoleProcessMode::AutoProcess` selects `CenterSpot` on thick plasma ($t_{\text{pad}} \ge 8.0\text{ mm}$) and `FullCut` on fiber laser or thin plate, while attaching the non-dismissible `VERIFY REPAD SIZING PER ASME B31.3 §304.3.3` advisory to the result, IR diagnostics, and Studio preview banner.

### 5. Pipe-Support Cradles, Gussets, Trunnions, and 1-Click Flat Nesting
- Saddle cradles generate outer pipe arc radius $R_{\text{run}} + c_{\text{fit}}$, wrap angle `60..180 deg`, centerline height $H$, and optional tab-and-slot stiffener cutouts.
- Pipe-shoe gussets and trunnion wear plates generate parametric right or trapezoidal profiles with `10..15 mm` corner weld-relief snipes and rolled or flat wear pads.
- Setting `open_in_pack: true` passes generated 2D contours, quantity, material alloy, and `StockInfo.thickness_mm` directly into `FlatPackSession` (`pack_flat.rs`) with zero intermediate DXF export.

### 6. Runtime IR Invariants, Parametric Timeline, and Automation Parity
- Six WASM-safe runtime IR invariants (`invariants_v16_piping.rs`) feed the Diagnostics badge and IR trace errors with zero false positives on valid parts:
  1. `INV_V16_FLANGE_INNER_BORE_NOTCH_FORBIDDEN` (Error): alignment notches can never touch the inner bore.
  2. `INV_V16_FLANGE_OUTER_NOTCH_EXCEEDS_2MM` (Error): outer micro-notch depth must satisfy `0.0 < depth_mm <= 2.0`.
  3. `INV_V16_FLANGE_BOLT_CLEARANCE_UNDER_CATALOG` (Warning): enforces `+3.175 mm` clearance on catalog flanges, bypassed for `FlangeStandard::Custom`.
  4. `INV_V16_REPAD_NON_FINITE_UNROLL` (Error): every vertex in $\Gamma_{\text{hole}}$ and $\Gamma_{\text{outer}}$ must be finite and non-self-intersecting.
  5. `INV_V16_REPAD_WEEP_HOLE_TOO_CLOSE_TO_TOE` (Error): verifies weep-hole distance against $\max(15.0, 1.5 \cdot t_{\text{pad}})$.
  6. `INV_V16_REPAD_OVER_180_UNSPLIT` (Warning): flags unsplit repads above `180 deg` or split repads missing two weep holes.
- Every generation records Parametric Timeline Op `#75` (`GeneratePipingFlatAccessory`) with deterministic Undo/Redo, persists shop defaults via `UserPreferences` proto tags `300..306` (`⋮` menus with European comma-decimal parsing), and exposes full MCP parity (`lookup_asme_piping_catalog`, `generate_piping_flat_accessory`) verified by fuzz oracle `w83` and behavioral Playwright E2E G-code assertions.

## Key Shop-Floor Takeaways
- Never cut slip-on flange bores to nominal pipe OD: rely on the catalog $B_{\text{min}}$ bore and OD weld-toe scribe circle so fitters can center the pipe and verify fillet size without layout soapstone.
- Leave SmartCAM hole guardrails and `WeepHoleProcessMode::AutoProcess` active on heavy plasma plate so undersized bolt holes and `1/4" NPT` weep holes automatically switch to `CenterSpot` drill marks instead of tapered blowouts.
- Keep `AutoSplitOver180` enabled on equal-diameter tees and large laterals so rolled repads wrap cleanly without binding and automatically include one ASME B31.3 weep hole per half.
- Lock shop defaults for piping standard, `NPS`/`DN` units, repad neutral K-factor, and alignment mark mode via the `⋮` preference menus (or automate batch kits through MCP) with full Timeline Undo/Redo.
