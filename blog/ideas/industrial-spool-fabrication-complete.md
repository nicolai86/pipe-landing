# Full Industrial Pipe Spool Fabrication from Raw STEP Assemblies

**Status:** Implemented (v1.7 #1)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (4/5-axis rotary pipe cutting; no waterjet, oxy-fuel, milling, or native CAD plugins)

## Hook / Angle

Piping shops rarely receive clean, individual pipe solids. They receive multi-body STEP assemblies packed with forged butt-weld elbows, concentric and eccentric reducers, weld-neck and slip-on flanges, tees, olets, caps, and valves. Generic CAM tools choke on these assemblies: they misclassify forged elbows with short bevel collars as mandrel-bent tubes, double-deduct weld gaps that were already modeled in CAD, or drift flange clocking around compound 3D rolled offsets because of naive parallel-transport math. RotaryCAM v1.7 #1 turns raw STEP piping assemblies directly into cut-ready rotary pipe programs, path-independent rolled-offset fit-up angles, and offline 3-page localized Spool Fit-Up Shop Travelers.

## Outline

### 1. STEP B-Rep Fitting Recognition and the Physical Clamp-Leg Gate
- Forged butt-weld elbows often include short bevel-land tangent collars that naive torus-plus-cylinder classifiers misroute as mandrel-bent tubes.
- RotaryCAM enforces a physical rotary-draw bender clamp-leg gate:
  $$L_{\text{clamp,min}} = \max(1.25 \cdot \text{OD},\; 30.0\text{ mm})$$
  A torus-cylinder solid is classified as a bent tube only if at least one terminal straight leg satisfies $L_{\text{leg}} \ge L_{\text{clamp,min}}$. Solids failing the gate route to forged fitting recognition (guarded by runtime invariant `INV_V17_SPOOL_FORGED_ELBOW_HIJACKED_AS_BENT_TUBE`).
- Forged elbows match against exact ASME B16.9 catalog $R_{\text{major}}$ values by NPS in inches (`1.5 * NPS_in` for LR, `1.0 * NPS_in` for SR), never `1.5 * OD` (which errs by +7% to +31% on small NPS).
- Coaxial port-plane clustering, bolt-circle arrays, and wall/OD continuity classify `ElbowLR`, `ElbowSR`, `ReducerConcentric`, `ReducerEccentric`, `FlangeWN`, `FlangeSO`, `FlangeBlind`, `FlangeLJ`, `TeeEqual`, `TeeReducing`, `Olet`, `Cap`, and `Valve` as non-cuttable `ReferenceHardware` that feed exact port datums into pipe cut lengths.

### 2. Path-Independent `SpoolGraph` and Intrinsic Rolled-Offset Dihedral Math
- Local pipe datum stays consistent across the shop: horizontal and inclined pipes project world `+Z` orthogonal to the pipe axis $\hat{\mathbf{t}}$ as `0 deg` TDC, while vertical risers ($\angle(\hat{\mathbf{t}}, \pm\hat{\mathbf{z}}) < 3^\circ$) switch cleanly to world `+Y` (`N / 2H`).
- For consecutive run edges $(e_k, e_{k+1})$, intrinsic dihedral roll $\Delta\gamma_{e_k}$ is computed strictly from local edge datums and the bend-plane normal $\hat{\mathbf{n}}_k = (\hat{\mathbf{t}}_k \times \hat{\mathbf{t}}_{k+1}) / \|\hat{\mathbf{t}}_k \times \hat{\mathbf{t}}_{k+1}\|$, eliminating $S^2$ parallel-transport cycle holonomy and riser-to-horizontal mis-clocking.
- 180-degree return-bend guard: whenever $1 + \hat{\mathbf{t}}_k \cdot \hat{\mathbf{t}}_{k+1} < 10^{-6}$, the bend normal derives from the torus center-of-curvature vector $\mathbf{c}_{\text{torus}} - \mathbf{p}_{\text{port}}$ instead of a degenerate cross product (verified by `INV_V17_SPOOL_RETURN_BEND_NAN_FRAME`).
- A canonical Dijkstra spanning tree rooted at the lowest lexicographical `(spool_id, port_xyz)` traverses the assembly deterministically. Any closed-loop chord emits an explicit `cycle_holonomy_deg` diagnostic (`INV_V17_SPOOL_UNRESOLVED_CYCLE_HOLONOMY` flags chords above `1.0 deg` without a field-weld break) rather than silently overwriting parent clocking.

### 3. Three-Datum Cut-Length Math, Field-Weld Splitting, and Rev-B Joint Keys
- Every pipe end resolves cut length through an explicit `PortDatumKind` contract:
  1. `CenterlineNode`: deducts exact ASME B16.9 / B16.5 catalog take-out plus asymmetric root gap (`1.0 * g_root` pipe-to-fitting, `0.5 * g_root` pipe-to-pipe).
  2. `ModeledWeldFace`: measures face-to-face span directly and deducts only $\max(0.0,\; g_{\text{root,req}} - g_{\text{modeled}})$, preventing double-deduction of already-modeled STEP weld gaps (`INV_V17_SPOOL_DOUBLE_WELD_GAP_DEDUCTION` enforces a `0.05 mm` tolerance).
  3. `SlipOnFlange` / `SocketWeld`: reuses `FLSO` geometric normalization and ASME raised-face inclusion rules (`0.0 mm` for Class 150/300 vs `6.4 mm` for Class 400 and above).
- Spools exceeding shipping-box limits (defaults: `6000 x 2400 x 2400 mm`, `1500 kg`) auto-split at optimal field-weld (`FW`) candidates while preserving `FFW` square-cut trim allowances.
- Rev-B topological joint keys hash canonical `(upstream_nps, downstream_nps, joint_kind, sorted_port_midpoint_mm)` so minor CAD re-exports keep weld-bubble numbers and MTR heat-ID assignments intact. Substituting stock wall or schedule (`SubstituteStock`) automatically recalculates take-outs, `FLSO` insertion depth, and bevel eligibility.

### 4. Deterministic 8-Camera Isometric Projection and 3-Page Spool Traveler PDF
- An 8-camera axonometric selector evaluates 4 canonical isometric and 4 ISO 5456-3 trimetric views, scoring minimum pipe-segment foreshortening ($\ge 0.28$), vertical-riser separation ($\ge 8^\circ$ off vertical), and crossing count.
- Rolled and compound offsets automatically render ISOGEN hatched right-triangle offset boxes, while deterministic spring-repulsion clears weld-bubble and dimension collisions.
- Offline 3-page localized (`en`, `es`, `fr`, `de` via `EncodeWinAnsi`) Spool Fit-Up Shop Traveler PDF:
  - Page 1: vector isometric with weld bubbles, rolled-offset hatches, shipping-box summary, and shop/field weld callouts.
  - Page 2: cut-list and ASME fitting BOM with MTR heat-ID / lot-number traceability columns and bevel prep specs.
  - Page 3: per-joint 2H flange clock dials, pipe-end witness tick maps, and rolling-index fit-up table.
- A read-only LAN 3D Spool Viewer lens lets fitters inspect color-coded spool splits, weld bubbles, and rolling-index arcs on shop-floor tablets without a CAD seat.

### 5. Parametric Timeline, Runtime IR Invariants, and MCP Automation
- Shipping-box splitting rules (`#78 ConfigureSpoolSplittingRules`) and manual fitting, `PortDatumKind`, or MTR heat-ID overrides (`#79 AssignSpoolFittingOverrides`) record directly in the Parametric Timeline with full Undo/Redo and `SessionSnapshotV1` state-hash persistence.
- Ten shop defaults expose the right-hand 3-dot (`⋮`) preference menu (proto tags `319` through `328`), reusing existing bevel, scribe, 2H tolerance, and root-gap settings while adding spool-specific controls:
  - Shipping envelope (`6000 x 2400 x 2400 mm`), max spool weight (`1500 kg`), and auto field-weld split toggle.
  - Fitting OD match tolerance (`1.5 mm`) and rolling datum mode (`world_z_riser_y`).
  - Traveler layout defaults: paper size (`A4_landscape`), MTR traceability column toggle, and 8-camera selector mode (`auto_8cam`).
- Four WASM-safe runtime IR invariants catch geometry and cut-math regressions before G-code ever reaches the rotary chuck:
  1. `INV_V17_SPOOL_FORGED_ELBOW_HIJACKED_AS_BENT_TUBE`: blocks any torus solid whose terminal straight legs both fall below $L_{\text{clamp,min}}$ from routing to `BentTubeSpec`.
  2. `INV_V17_SPOOL_DOUBLE_WELD_GAP_DEDUCTION`: flags any `ModeledWeldFace` port deducting more than $\max(0,\; g_{\text{root,req}} - g_{\text{modeled}}) + 0.05\text{ mm}$.
  3. `INV_V17_SPOOL_UNRESOLVED_CYCLE_HOLONOMY`: surfaces closed-loop chords exceeding `1.0 deg` without an explicit field-weld break.
  4. `INV_V17_SPOOL_RETURN_BEND_NAN_FRAME`: blocks non-finite or zero-norm dihedral frames on `180 deg` return bends.
- Full MCP parity (`analyze_spool_assembly`, `configure_spool_rules`, `override_spool_joint`, `export_spool_traveler_pdf`) allows scripted batch spool analysis and verified PDF traveler generation without opening a browser.

### 6. Shop-Floor Verification and Failure Modes Eliminated
- Eliminates silent `1.5 * OD` elbow take-out errors that throw off small-bore schedule 40/80 cut lists by several millimeters per elbow.
- Prevents double-deducted weld root gaps on engineered STEP assemblies where drafters already modeled `3.0 mm` fit-up spacing.
- Eliminates rolled-offset flange-clocking drift on vertical-to-horizontal transitions and closed piping loops.
- Keeps weld-bubble IDs and MTR heat numbers stable across Rev-A to Rev-B CAD updates so shop travelers do not have to be manually re-keyed.

## Key Shop-Floor Takeaways
- Check whether your customer STEP files already include modeled weld gaps: `ModeledWeldFace` prevents silent double-deduction that leaves spools 3 to 6 mm short at fit-up.
- Set your shop shipping envelope and crane weight limits once via the 3-dot (`⋮`) preference menu so oversized assemblies split cleanly at `FW` joints with `FFW` trim stock preserved.
- Hand fitters Page 3 of the Spool Traveler PDF (2H flange clock dials and rolling-index witness ticks) alongside the LAN 3D Spool Viewer so compound rolled offsets tack up right the first time.
- Use `SubstituteStock` freely when shop inventory forces a schedule change: RotaryCAM recalculates fitting take-outs, `FLSO` socket depth, and bevel prep rules automatically.
