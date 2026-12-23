# Five-Axis Bevel Geometry and Physics for Plasma and Fiber Laser

**Status:** Wave 1 implemented (v1.5 #1)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (no oxy-fuel, waterjet, or milling bevel paths)

## Hook / Angle

Most bevel software treats a 30-degree weld prep like a 2D contour with a tilt angle bolted onto the end. On real plate and pipe, that destroys root fit-up, dives the THC into the prior pass kerf, or drops the scrap mid-pass. RotaryCAM v1.5 solves bevel cutting from the B-Rep faces and plasma/laser physics first.

## Outline

### 1. B-Rep Weld-Prep Extraction (V, Y, X, K)
- Read slanted faces directly from STEP B-Rep topology and classify each continuous edge chain as `VTop`, `VBottom`, `YTop`, `YBottom`, `X`, or `K`.
- Keep manual per-feature bevel overrides (`SetFeatureBevelOverride`, Timeline op `#58`, `ClearFeatureBevelOverride`, op `#59`) on the exact same IR contract (`BevelEdgeSegment` and `BevelPassSpec`) as auto-extracted B-Rep bevels.
- Explain why weld-prep classification stops at Plasma and Fiber Laser with an explicit process fence instead of silently degrading unsupported processes.

### 2. Strict Scrap-to-Part Multi-Pass Sequencing
- Drop order physics: never pierce into air or leave a floating bevel edge unsupported.
- Canonical pass sequence enforced by the planner and runtime invariants:
  1. `BottomBevel` (first, under-cut toward scrap)
  2. `VerticalLand` (root land, square vertical cut)
  3. `TopBevel` (final, top weld-prep face)
- Thin-plate safety gate: plates thinner than 6.0 mm (plasma) or 3.0 mm (fiber laser) auto-downgrade multi-pass Y/X/K bevels to single-pass V with a structured diagnostic warning rather than burning overlapping kerfs.

### 3. Effective Thickness and Feedrate Scaling
- Tilting the torch or fiber laser beam by bevel angle `beta` forces the cut through effective thickness:
  $$t_{\text{eff}} = \frac{t}{\cos(\beta)}$$
- Example on 12 mm plate at 30 degrees: `t_eff = 13.86 mm`, nearly 16% thicker than the nominal plate wall.
- Feedrate slows automatically with a process-specific cosine law (`cos(beta)^1.15` for plasma, `cos(beta)^1.05` for fiber laser), matching the cut chart lookup at `t_eff` rather than nominal thickness.

### 4. Elliptical Tilted Kerf and the Unified Top-Surface Offset Law
- An angled jet widens perpendicular kerf via a calibrated drag factor:
  $$w_{\perp}(\beta) = w_{\text{chart}}(t_{\text{eff}}) \cdot (1 + c_{\text{drag}} \sin^2\beta)$$
- Unified top-surface scrap-side offset measured from the hinge height `z_hinge`:
  $$\delta_{\text{scrap}} = -(t - z_{\text{hinge}})\tan(\beta_{\text{signed}}) + \frac{w_{\perp}(\beta)}{2\cos(\beta)}$$
- Call out the classic CAM bug this prevents: applying `1/cos(beta)` twice when projecting perpendicular kerf width onto the top plate face.

### 5. Vertical-Pierce Tilt-In Lead-Ins, Corner Loops, and THC Void Locks
- Pierce vertically at `beta = 0 deg` in scrap, then tilt smoothly onto `beta_signed` along a scrap-side ramp so the head never blows molten spatter sideways across the finished bevel face.
- When `|delta_beta|` across a corner exceeds the configured threshold (default 2.0 deg), loop out into scrap so head re-orientation finishes clear of the weld bevel.
- Emit explicit THC / capacitive height-control lock windows whenever a later pass crosses a kerf void cut by an earlier pass, preventing torch dives.

## Key Shop-Floor Takeaways
- Always verify root land and prep kind against the WPS before running heavy plate.
- Use the per-feature bevel override panel or MCP tools (`get_feature_bevels`, `set_feature_bevel_override`, `clear_feature_bevel_override`) to test fit-up changes with full Parametric Timeline Undo/Redo.
- Keep plasma and fiber laser drag coefficients tuned via `default_bevel_kerf_drag_coeff_plasma` and `default_bevel_kerf_drag_coeff_laser` defaults in Preferences.
