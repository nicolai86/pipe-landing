# Pure-Rust PCF and ISOGEN IDF Piping Importer: From Plant Isometric to 1D Stick Nesting

**Status:** Implemented (v1.6 #14)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (no waterjet, oxy-fuel, milling, or CAD plugins)

## Hook / Angle

Pipe fab shops receive spools as `.pcf` or legacy 80-column Fortran `.idf` files from Plant 3D, Revit, SolidWorks Routing, AVEVA E3D/PDMS, and SmartPlant Isometrics. Turning those files into rotary plasma or fiber laser G-code usually means manual spreadsheet take-outs, broken slip-on flange lengths, or a heavy CAD kernel just to cope a branch tee. RotaryCAM v1.6 ships a zero-OCCT, WASM-safe pure-Rust PCF/IDF importer (`rotary-cad-vector/src/pcf/`) that computes exact weld-to-weld cut lengths, enforces convex ASME B16.25 bevel physics, and feeds spools straight into 1D rotary stick nesting.

## Outline

### 1. Zero-OCCT Pure-Rust Parsing for `.pcf` and 80-Column Fortran `.idf`
- Mirrors the pure-Rust `dstv/` importer architecture with zero OCCT dependency, normalizing both `.pcf` and `.idf` into a unified `PcfDocument` / `PcfComponent` / `PcfCutItem` IR (`parse_pcf_or_idf`).
- Transparently decodes UTF-8 (with or without BOM `EF BB BF`), UTF-16LE (`FF FE`), UTF-16BE (`FE FF`), and Windows-1252 fallback (common in legacy European Plant 3D and AVEVA exports), normalizing CRLF/LF endings before parsing.
- Resolves DN and NPS bores via an explicit piping catalog lookup table (`UNITS-BORE MM` vs. `INCH`), handling fractional and mixed imperial bores (`1 1/2`, `2-1/2`, `3/4"`, `0.75`) alongside schedule aliases (`STD`, `XS`/`XH`, `XXS`/`XXH`, `S-40S`, `SCH 80`, `10S`).
- Parses ISOGEN `.idf` using authentic 80-column Fortran fixed-width slicing rather than `.split_whitespace()`. This eliminates tokenization failures on concatenated negative coordinates (such as `-10500-20400` in columns `5..22`), decodes `-6`/`-21` coordinate divisors (`/100` mm or `/16` inch) and `1/16"` integer bores (`96` -> `6"` NPS, `24` -> `1-1/2"` NPS), and maps record codes (`100` PIPE, `30..39` ELBOW/BEND, `45..49` TEE/TEE-SET-ON, `55..59` REDUCER, `105..107` FLANGE/FLSO).
- Excludes `ERECTION-ITEM` components (`STATUS ERECTION`, field valves, gaskets, bolts) from shop cut-list generation by default (`default_pcf_exclude_erection_items`, proto tag `317`) while preserving them in the read-only BOM summary.

### 2. Weld-to-Weld Cut-to-Cut Math: Zero Double Take-Outs and Asymmetric Root Gaps
- In PCF and IDF, `PIPE` `END-POINT` coordinates `(P1, P2)` already terminate at the weld line or fitting end face. Raw pipe span is computed directly as:
  $$L_{\text{raw}} = \|\mathbf{P}_2 - \mathbf{P}_1\|_2$$
  Catalog fitting take-outs and gasket thicknesses are never double-deducted on `PIPE` records; ASME B16.9 catalog take-outs are reserved strictly for centerline-routing mode or non-mutating geometry cross-check diagnostics.
- Applies asymmetric weld root gap deductions (`default_pcf_weld_root_gap_mm = 2.4 mm`, tag `312`) per pipe end:
  - **Pipe-to-forged-fitting butt weld** (`WN` flange, B16.9 elbow, tee, reducer, cap): deduct `1.0 * g_root` from the pipe end because forged fittings are fixed-length.
  - **Pipe-to-pipe butt weld** (pup-to-pup or field splice): deduct `0.5 * g_root` from each mating pipe end so the combined gap equals `g_root`.
- Handles `SKEY WF` / `FFW` (Field-Fit Weld) ends by adding `default_pcf_field_fit_trim_allowance_mm` (default `100.0 mm`, tag `313`, or explicit PCF allowance attribute) and forcing a square cut for field trimming.

### 3. Vendor-Agnostic `FLSO` Slip-On Flange Geometric Normalization
- Exporters disagree on whether a `PIPE` `END-POINT` ends at the slip-on flange raised face or the hub back, a classic source of short or over-long shop cuts.
- Rather than relying on brittle vendor heuristics, RotaryCAM normalizes geometrically from the measured distance `d_face` between the pipe end and the mating `FLSO` face plane:
  $$\Delta L_{\text{FLSO}} = d_{\text{face}} - \bigl(t_{\text{pipe}} + 1.6\text{ mm} + f_{\text{RF,excl}}\bigr)$$
- Pulls `f_RF,excl` directly from the ASME B16.5 / B16.47 catalog: `0.0 mm` for Class 150 and 300 (where raised-face height is included in flange thickness/Y) vs. `6.4 mm` for Class 400 and above (where raised-face height is excluded).

### 4. Analytic 3D Spool Geometry Without a Heavy B-Rep Kernel
- **`TEE-SET-ON`:** Synthesizes an analytic 3D rotary saddle cope on the branch pipe and a matching header cutout on the run pipe with exact branch angle and weld clearance, all in pure Rust.
- **`BEND` routing:** Pulled bends (`NUMBER-OF-MITRES` absent or `0`) route into `BentTubeSpec` with arc-length unroll and bend-tangent scribe marks; mitered bends (`NUMBER-OF-MITRES >= 1`) split into exact mitered pipe segments with half-angle cuts and seam witness ticks.
- **`REDUCER-ECCENTRIC`:** Derives exact port axes and the flat-side vector from mating pipe `END-POINT`s and reducer `CO-ORDS`, automatically emitting `FOB` (Flat on Bottom) or `FOT` (Flat on Top) witness ticks on mating pipe ends (`default_pcf_auto_fob_fot_ticks`, tag `318`).
- Clear scope boundary: `v1.6` delivers direct PCF/IDF spool-to-nest fabrication, while STEP B-Rep fitting recognition, compound 3D rolled-offset `SpoolGraph` solving, and multi-page Spool Fit-Up Shop Traveler PDFs remain scoped for `v2.0`.

### 5. ASME B16.25 Convex `YTop` Bevels and the Concave J-Bevel Physics Guard
- Emits 5-axis plasma and fiber laser weld preps strictly as convex `BevelPrepKind::YTop` (default `37.5 deg` angle, tag `315`; `1.6 mm` root land, tag `316`), clamped by the active machine's `max_chart_t_eff_mm` and `default_bevel_max_angle_deg` (tag `224`).
- Explicitly forbids ASME B16.25 Fig. 2(b)/3(b) two-slope concave compound J-bevels (`37.5 deg / 10 deg`): a straight plasma arc or fiber laser kerf cannot cut a re-entrant concave slope without gouging up to `6.5 mm` into the pipe OD wall. On thick walls (`t > 22 mm`), RotaryCAM emits a single-slope convex `YTop` plus a non-dismissible advisory.
- Automatically falls back to `BevelPrepKind::Square` on thin walls (`t < 4.8 mm`, tag `314`), `FLSO`/`SW`/`THRD` ends, `FFW`/`WF` trim ends, and any 4-axis machine without a 5-axis bevel head.

### 6. Direct-to-Nesting Pipeline, Runtime IR Invariants, and Automation Parity
- Wraps imported spools in `SessionInputSpec::PcfBundle` so every cut item feeds directly into 1D rotary stick nesting (`tube_stick_nester.rs`) and bent-tube workflows, with full Parametric Timeline Undo/Redo (`ConfigurePcfImportRules`, Op `#77`), comma-decimal UI input support (`parseLocaleFloat`), and MCP parity (`import_pcf_idf_piping`, `configure_pcf_takeout_bevel`).
- Enforces five WASM-safe runtime IR invariants (`invariants_v16_pcf.rs`) before G-code ever reaches the table:
  - `INV_V16_PCF_CONCAVE_J_BEVEL_FORBIDDEN`: blocks concave J-bevels on plasma/laser.
  - `INV_V16_PCF_SQUARE_END_BEVELED`: blocks bevels on `FLSO`, `SW`, `THRD`, `FFW`/`WF`, thin wall, or 4-axis machines.
  - `INV_V16_PCF_DOUBLE_TAKEOUT_DETECTED`: flags cut-length drift beyond `0.25 mm` from weld-to-weld math.
  - `INV_V16_PCF_ERECTION_ITEM_LEAKED_TO_CUTLIST`: blocks field items from entering shop cut-lists when exclusion is enabled.
  - `INV_V16_PCF_NEGATIVE_OR_ZERO_CUT_LENGTH`: catches zero or negative sticks after deductions while allowing valid short pup sticks (`L >= 25.0 mm`).

## Key Shop-Floor Takeaways
- Verify your shop's default weld root gap (`2.4 mm`), `FFW` trim allowance (`100.0 mm`), and minimum bevel wall (`4.8 mm`) in Preferences (`⋮` menu) so every imported spool matches your WPS out of the box.
- Never trust raw exporter lengths on Class 400+ slip-on flanges: let geometric `FLSO` normalization account for the `6.4 mm` excluded raised face automatically.
- On heavy-wall pipe (`t > 22 mm`), respect the convex `YTop` advisory instead of forcing a compound J-bevel on a plasma or fiber laser head, and route J-prep joints to a machining beveler when the WPS requires it.
- Keep `default_pcf_auto_fob_fot_ticks` enabled on spools with eccentric reducers so welders have permanent `FOB`/`FOT` witness marks scribed directly on the pipe ends before fit-up.
