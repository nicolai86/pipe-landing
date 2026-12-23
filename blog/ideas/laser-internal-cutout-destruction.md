# Laser-Only Internal Cutout Slug Destruction: Zero-Gouge Hole Shredding for Fiber Lasers

**Status:** Implemented (v1.4 #6)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Fiber Laser flat-sheet cutting (`StockProfile::Flat`; hard-blocked on Plasma)

## Hook / Angle

On a fiber laser table, large internal cutouts are a silent head-crash trap. When a 100 mm window finishes its perimeter cut, the scrap slug is too wide to drop cleanly between slat bars. One edge catches a slat, the opposite edge tips up like a shark fin, and the next high-speed rapid move drives the capacitive nozzle straight into vertical steel. Industrial CAM suites like Bystronic BySoft and Trumpf TruTops solve this by shredding internal scrap into narrow strips or grid tiles before the perimeter releases them.

RotaryCAM v1.4 brings that exact workflow to all 7 GA fiber laser dialects. Rather than bolting a naive line-grid onto a 2D contour, the planner solves the six real failure modes that break hole shredding in production: plasma ground-loss hazards, concave-wall gouging, reversed oriented bounding boxes, inverse-skew slat misalignment, capacitive ring dives across prior kerfs, and accidental shredding of Matryoshka nested child parts.

## Outline

### 1. Hard Laser-Only Process Gate and Containment Exclusions
- **Electrical ground-loss physics fence:** Plasma cutting relies on a continuous electrical ground return through the workpiece. Dicing internal scrap risks arc-transfer failure and electrically isolated slag islands. `PlasmaPhysicsProfile::supports_cutout_drop_partitioning()` is hard-locked to `false`, and both planning and emission enforce `settings.process_kind.is_laser() && !physics.requires_electrical_grounding() && stock.profile == StockProfile::Flat`.
- **Feature exclusions:** The containment pass skips `StartCut`/`EndCut`, `Scribe`, `Notch`, center-dimpled holes, already-synthesized chops, and micro-jointed/tabbed cutouts (`TabConfig.enabled == true` is mutually exclusive with shredding).
- **Matryoshka child-part protection:** Host cutouts containing nested child parts are excluded in both Pack Mode (`state.matryoshka_hosts`) and Single-Part mode (`point_in_polygon_xy`), while non-part interior voids are subtracted cleanly via Vatti `BooleanOp::Difference`.
- **Slat-pitch sizing and skew alignment:** Uses the corrected `(obb_major, obb_minor)` oriented bounding box span unpack alongside `resolve_sheet_local_slat_band(&self.settings)` for inverse-skewed plates. Small cutouts satisfying `s_perp < 0.85 * slat_pitch && obb_minor < 0.85 * slat_pitch` are skipped because they already drop cleanly between slats.

### 2. Zero-Gouge Inset-Stop Geometry (`c_wall`)
- **Round-join inward erosion:** Erode the CCW cutout polygon inward using `KerfJoin::Round` (replacing `KerfJoin::Miter`, which can project spikes into acute corners) by the wall-protection clearance:
  $$c_{\text{wall}} = 0.5 \cdot k_{\text{eff}} + \text{wall\_clearance\_mm}$$
  with `wall_clearance_mm >= 0.25 mm` and default `max(0.35 mm, 0.75 * k_eff)`.
- **Tethered-strip drop physics:** Every internal destruction stroke starts and stops strictly inside the eroded scrap boundary. Keeping all strips attached to the cutout wall during shredding eliminates mid-shred tip-up and releases every sub-slug cleanly in one shot when the final hole perimeter completes.
- **Full-segment concave-wall verification:** Checking only chord endpoints (`point_to_polyline_dist`) fails on concave cutouts such as L-shapes, keyhole slots, and notched windows, where a chord can clip an inward reflex corner. Every candidate stroke must satisfy `segment_to_polygon_dist(a, b, &ccw_cutout) >= c_wall - 1e-4` plus interior containment checks on `a`, `b`, and the segment midpoint.

### 3. Monotonic Boustrophedon Sequencing, Capacitive Halo Locks, and Frog-Leap Synergy
- **Strict pre-perimeter sequence:** Emit all internal destruction strokes for hole `H` strictly before hole `H`'s perimeter contour (`is_centerline_slit: true`, `OpenPathKerfSide::Center`, `HardwareKerfMode::None`, zero lead-in/lead-out).
- **Two-pass monotonic ordering:** Pass 1 strips run monotonically along `v` in a boustrophedon zig-zag to cut non-cutting rapid distance. In `"grid"` mode, Pass 2 cross-cuts run monotonically along `u` while keeping pierce points at least `d_pierce` away from Pass 1 kerfs.
- **Capacitive halo kerf-crossing locks:** Emit `ATHCLockWindow` spans of `±max(capacitive_halo_radius_mm, height_control_exit_lock_mm)` (default `12.0 mm` capacitive halo, replacing the legacy `4.5 mm` hardcode) across every Pass 2 kerf crossing and void-adjacent stroke so the capacitive sensor cannot dive into a prior kerf.
- **Dynamic frog-leap payoff (`R1`):** When every resulting sub-slug satisfies `< 0.85 * slat_pitch`, the planner sets `drop_partitioned_slug_safe = true`. That suppresses `TipUpHazardZone` for the hole and allows dynamic frog-leap to fly low at `frog_leap_base_z_mm` instead of burning cycle time on full Z-retracts.

### 4. Seven-Dialect Provenance, 2D SVG Overlay, and Runtime IR Invariants
- **Post-core provenance across all 7 laser dialects:** `PlannedPath.is_internal_hole_destruction = true` emits `"{cap_type} (INTERNAL HOLE DESTRUCTION)"` comments automatically across `simcnc_laser`, `cypcut_fscut`, `beckhoff_twincat`, `fanuc_31i_lb`, `sinumerik_840d_one`, `grblhal_laser`, and `linuxcnc_laser`, while staying wired into `void_index` tracking and `R2` consumable-pause safety.
- **Shop-floor visual verification:** Optional `HoleDestructionCuts` render as dashed amber lines inside `<g class="flat-sheet-hole-destruction-group">` in the 2D flat-sheet SVG nest preview so operators can check shred orientation against slat bars before posting code.
- **Three WASM-safe runtime IR invariants (`invariants_v14_laser.rs`):**
  1. `INV_S2_LASER_CUTOUT_DESTROY_PERIMETER_GOUGE`: verifies zero encroachment into the finished hole wall.
  2. `INV_S3_LASER_CUTOUT_DESTROY_ORDER_VIOLATION`: verifies strict pre-perimeter ordering and capacitive height-control locks over kerf crossings.
  3. `INV_S3_PLASMA_CUTOUT_DESTROY_FORBIDDEN`: hard-fails if any plasma program ever emits internal cutout destruction cuts.

### 5. Data Contracts, Operator Controls, MCP Parity, and Behavioral Verification
- **Preferences schema (`preferences.proto` fields `219..=222`) and `⋮` defaults:**

| Field | Proto Tag | Default | Allowed Range / Values |
|---|---|---|---|
| `laser_hole_destruction_enabled` | `219` | `false` | `bool` |
| `laser_hole_destruction_min_span_mm` | `220` | `60.0` | `[15.0, 1000.0]` |
| `laser_hole_destruction_strip_width_mm` | `221` | `25.0` | `[5.0, 200.0]` |
| `laser_hole_destruction_grid_mode` | `222` | `"strips"` | `"strips"` \| `"grid"` |

- **UI, Timeline, and locale safety:** Exposed as compact controls inside the Laser GA panel with `⋮` user default persistence, European comma decimal parsing, and immediate Parametric Timeline Undo/Redo capture.
- **MCP parity and behavioral E2E:** `update_user_preferences`, `get_user_preferences`, and `update_session_settings` expose full headless automation. Playwright E2E verifies real compiled `.nc` G-code diffs (OFF vs ON, strict pre-perimeter line order, plasma omission, reload persistence, and Timeline Undo/Redo), alongside zero `w62`/`w65` fuzz oracle findings across all 7 dialects.

## Key Shop-Floor Takeaways
- Set `laser_hole_destruction_strip_width_mm` narrower than `0.85 * slat_pitch` (for example, 25 mm strips on a 40 mm slat bed) so every shredded sub-slug drops straight into the scrap tray and unlocks low frog-leap rapids.
- Use `"strips"` mode for fast single-pass clearing on rectangular windows, and switch to `"grid"` mode on oversized openings where long narrow strips could still bridge parallel slat bars.
- Leave micro-joints/tabs enabled on cosmetic or delicate cutouts where you want the slug retained on purpose; tabbed holes are automatically excluded from shredding.
- Inspect the dashed amber strokes in the 2D sheet preview before cutting nested assemblies to confirm Matryoshka child parts remain untouched and shred lines cut perpendicular to the slats.
