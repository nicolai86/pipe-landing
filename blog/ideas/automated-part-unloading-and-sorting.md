# Physics-Validated Automated Part Unloading, Suction Pick-Zones, and Tube Bin Sorting

**Status:** Implemented (v1.7 #2)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (flat-sheet suction unloaders and rotary tube bin sorters; no waterjet, oxy-fuel, or milling)

## Hook / Angle

Automated laser and plasma unloaders fail on the shop floor for predictable physical reasons: a suction cup straddles a stitch-bend slit and dumps vacuum mid-lift, thin 1.2 mm sheet sags into the skeleton and peels off the bellows, a shared-bank vacuum manifold grabs the scrap web along with the part, or a mitered tube drops onto the wrong chute because sorting used nominal stock length instead of post-sever tip-to-tip geometry.

RotaryCAM v1.7 models suction lip containment, Kirchhoff thin-gauge plate bending, valve-bank topology, breakaway tab mechanics, and 6-step chute I/O as deterministic physics and WASM-safe runtime IR invariants before a single line of G-code reaches the controller.

## Outline

### 1. Net-Metal Lip-Seal Containment and Common-Line Wedging Guards
- Every active suction cup of outer seal radius $R_{\text{cup}}$ must lie strictly inside the net-metal polygon $\Omega_{\text{net}}$ with a clearance margin $m_{\text{lip}} \ge m_{\min}$ (default `4.0 mm` via `default_suction_lip_margin_mm`).
- $\Omega_{\text{net}}$ subtracts more than circular holes and outer kerf: it subtracts all through-cut stitch-bend slots, living-hinge slits, and relief notches, because a single slit crossing a cup seal breaks vacuum immediately.
- Multi-part Common-Line Cut (`CLC`) kerf-wedging guard: prohibits pick-zone overlap across shared cut boundaries and assigns staggered `lift_sequence_rank` values (`default_unloading_clc_stagger_lift`) so thermal burr or kerf wedging never lifts two adjacent siblings together.

### 2. Cardinality-Gated CoG Stability and Kirchhoff Thin-Gauge Sag Physics
- Active cup centers $P = \{\mathbf{c}_1, \dots, \mathbf{c}_N\}$ are verified against the part center of gravity $\mathbf{g}$ at safety factor $S_f \ge 2.0$ (`default_suction_safety_factor`):
  - **$N \ge 3$:** $\mathbf{g}$ must lie strictly inside the non-collinear convex hull $\text{conv}(P)$ (or exceed $180^\circ$ angular span for ring parts) with minimum hull-edge clearance $\ge d_{\text{cog,margin}}$.
  - **$N = 2$ (Slender Strap):** Allowed only when $\mathbf{g}$ sits inside the segment capsule of $(\mathbf{c}_1, \mathbf{c}_2)$ and lateral roll moment $M_{\text{roll}} = m g \, e_\perp$ stays below the cup bellows rating.
  - **$N = 1$ (Single Cup):** Allowed only for compact parts whose peel torque $M_{\text{peel}} = m g \, \|\mathbf{g} - \mathbf{c}_1\|_2 \le M_{\text{peel,max}}$; otherwise the planner escalates to `ManualUnload`.
- For thin sheets ($t \le 3.0\text{ mm}$) overhanging the outermost cup by cantilever span $L_{\text{cant}}$, Kirchhoff plate theory evaluates tip sag, bellows lip peel angle, and root bending stress:
  $$\delta_{\text{cant}} = \frac{\rho g \, t \, L_{\text{cant}}^4}{8 D},\quad D = \frac{E t^3}{12(1-\nu^2)},\qquad \theta_{\text{lip}} = \frac{\rho g \, t \, L_{\text{cant}}^3}{6 D},\qquad \sigma_{\text{root}} = \frac{3 \rho g \, L_{\text{cant}}^2}{t}$$
- Any pick layout exceeding $\delta_{\max}$ (default `8.0 mm`, preventing skeleton snagging during lift), $\theta_{\text{seal,max}}$ (preventing lip peel-off), or $0.65\,\sigma_y$ (preventing permanent creasing) is rejected automatically.
- `SuctionValveGranularity` distinguishes `IndividualCup` switching from `ZoneBank` manifolds: energizing a bank activates every cup on that bank simultaneously, so any bank with an energized cup overlapping an adjacent uncut part or the scrap skeleton is forbidden unless mechanically blanked.

### 3. Unloader-Aware Breakaway Tabs and Protected Edges
- **Fiber Laser Nanojoints:** Biased toward maximum lever-arm spacing around the part centroid for clean single-twist pneumatic breakoff while strictly excluding `#73` `ProtectedEdgeSpan` mating and cosmetic edges.
- **Plasma `GripTab` Shear Downgrade:** Plasma kerfs cannot hold `0.15 mm` laser nanojoints; the planner automatically downgrades to shear-rated `GripTab` widths (with a breakoff-force advisory) or routes fragile parts to `ManualUnload`.

### 4. Rotary Tube Bin Sorting and the 6-Step Sever I/O Sequence
- Post-sever tip-to-tip `AxialEnvelope` routing classifies each severed tube into `ShortChute`, `MediumBelt`, `LongTable`, or `ScrapDrop` using actual post-sever axial geometry (accounting for miters and copes) and machine discharge coordinates, never raw nominal stock length.
- **Chuck-Clamped Discharge Coordination:** When a severed tube remains gripped by front chuck `C_F`, the planner schedules `Phase2Pull` to the discharge zone and gates bin actuation on `DischargeTrigger::AfterChuckUnclamp`.
- **Breakoff-Tab Safety Interlock:** Any tube carrying `has_breakoff_tab == true` is unconditionally routed to `ManualUnload` so an automated chute never actuates while the part is still attached to the remnant.
- **Centralized Aux I/O Registry:** `collect_all_reserved_aux_pins` checks fume extraction, rotary clamp, THC, film purge, and bin-sorter digital outputs together so two subsystems can never collide on the same output pin, extending `M64`/`M65` support to fiber-laser dialects alongside LinuxCNC, SimCNC, Mach4, and Fanuc.
- **Deterministic 6-Step Sever I/O Sequence:**
  1. Arc/beam off plus pierce-clear.
  2. Retract to Safe-Z.
  3. Assert target bin-gate pin (`M64`/`P`).
  4. Execute chuck unclamp / discharge release (`AfterChuckUnclamp`).
  5. Dwell for gravity drop (`G04`) derived from chute drop height: $t_{\text{drop}} = \sqrt{2h/g} + t_{\text{settle}}$.
  6. Reset bin-gate pin (`M65`).

### 5. Hardware-vs-Operator Split, Runtime IR Invariants, and Automation Contracts
- **Strict Config Separation:** Hardware constants (digital I/O pin numbers, manifold pitch, cup catalog specs, chute drop heights) live strictly on `MachineConfigSnapshot` per machine. Only the 8 operator workflow defaults (`UserPreferences` tags `329..=336`) expose right-hand `⋮` defaults for enablement, lip margin, safety factor, max sag, CLC stagger, short/medium bin cutoffs (`300 mm` / `1200 mm`), and aux I/O emission.
- **Parametric Timeline and Sidecar Exports:** Rule updates (`#80` `ConfigureUnloadingPlanRules`) and per-part manual overrides (`#81` `OverridePartUnloadingAssignment`) support full Undo/Redo, export JSON/CSV unloading manifests, and ship with MCP parity (`compute_unloading_plan`, `configure_unloading_rules`, `override_part_unloading`, `export_unloading_manifest`).
- **Five WASM-Safe Runtime IR Invariants:**
  - `INV_V17_UNLOAD_CUP_SEAL_BREACHED`: active cup intersects a hole, outer kerf, stitch-bend slit, or living-hinge cut within `m_lip`.
  - `INV_V17_UNLOAD_ZONE_BANK_SKELETON_CAPTURE`: a `ZoneBank` energizes a cup overlapping the scrap skeleton or an adjacent part.
  - `INV_V17_UNLOAD_KIRCHHOFF_PEEL_OR_YIELD`: $\delta_{\text{cant}}$, $\theta_{\text{lip}}$, or $\sigma_{\text{root}}$ exceeds thin-gauge limits.
  - `INV_V17_UNLOAD_AUX_PIN_COLLISION`: duplicate digital output pin assignment across machine subsystems.
  - `INV_V17_UNLOAD_BREAKOFF_TAB_AUTO_CHUTE`: a tabbed tube (`has_breakoff_tab == true`) is routed to an automated chute.

## Key Shop-Floor Takeaways
- Configure vacuum manifold granularity (`IndividualCup` vs `ZoneBank`), chute drop heights, and reserved aux I/O pins once in `MachineConfigSnapshot` so RotaryCAM blocks skeleton capture and output pin collisions before posting.
- Keep `default_unloading_clc_stagger_lift` enabled on common-line nests to eliminate double-part lifts caused by thermal burr wedging.
- Tune `default_suction_lip_margin_mm` (`4.0 mm`), `default_suction_max_sag_mm` (`8.0 mm`), and tube bin cutoffs (`300 mm` short / `1200 mm` medium) via the `⋮` menu and inspect the 2D/3D suction-cup and bin overlays before running unattended shifts.
- Treat `ManualUnload` escalations on high-peel thin-gauge sheets, fragile plasma parts, or tabbed tubes as hard shop-floor safety interlocks rather than warnings to override.
