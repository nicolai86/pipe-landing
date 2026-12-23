# Blog Post Ideas: Laser Fly-Cutting, SimCNC/CypCut Dialects, and Laser Fuzz Oracles (`v1.2` #11)

> **Target Audiences:** Fiber laser retrofitters, CSLab SimCNC and CypCut/Raycus operators, post-processor authors, and automated CAM QA engineers.
> **Core Engineering Narrative:** End-to-end thin-plate fiber laser support combining tangent-continuous boustrophedon fly-cut grids (`rotary-cam-planner/src/flat_pack/laser_fly_cut.rs`), production `simcnc_laser` and `cypcut_fscut` Lua 5.4 dialects, conical-nozzle 3D CCD / W59 spatial checks, and process-gated adversarial fuzz oracles (`w60` to `w63`).

---

## Post 1 (Fabricator & Shop-Floor Focus): "Cut Perforated Panels 3x to 10x Faster Without Burning Your Bridges or Dragging a Nozzle"

### Hook
On a grille, filter plate, or pegboard with 400 holes, standard cutting wastes more time probing and dwelling than actually moving the beam. At `0.25 s` of capacitive sense per hole plus retract and pierce dwell, you burn over a minute and a half before the sheet finishes, and every stop leaves another pierce mark on thin steel.

### Key Points
- **One sense, locked follower, full scan speed:** Fly-cutting detects collinear hole and slot grids on flat sheets (and planar faces of HSS rectangular tubes up to `3.0 mm` default thickness), probes once on solid stock, locks the capacitive follower, and sweeps the row at `6,000` to `30,000 mm/min`.
- **Two industrial laser controls ready out of the box:** Built-in profiles for `SimCNC Laser Mode` (CSLab CSMIO/IP-S, `M62`/`M63 P<pin>` shutter, `S0..1000` analog power) and `Raycus / CypCut FSCUT` (`M106`/`M107` fast shutter, `M100` to `M103` BCS100 follower, `M07`/`M08`/`M108` assist gas) run with zero hand-edited posts.
- **No accidental rapid burns across the sheet:** Automated checks verify assist gas is ON before any beam fires, shutter pins stay OFF during frog-leap rapids, and follower sensing never stays live over open voids or fly-cut grids.
- **Built-in guardrails for thick plate and narrow webs:** Plate thicker than `fly_cut_max_thickness_mm` or bridge ligaments below minimum width automatically fall back to standard lead-in pierces instead of blowing out hole IDs or melting thin webs.

### Visual / Demo Assets
- Side-by-side cycle-time simulation of a perforated 16ga panel: individual hole piercing vs. continuous boustrophedon fly-cut scan lines.
- Annotated G-code snippet comparing `simcnc_laser` (`M62`/`M63 P<pin>`) and `cypcut_fscut` (`M106`/`M107`) shutter gating across three collinear holes.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Synthesizing G1-Continuous Boustrophedon Fly-Cut Arcs and Process-Gated Laser Fuzz Oracles"

### Hook
Generating a fast laser scan line across a hole array looks easy until you rotate the nested part 37 degrees, hit a controller that rejects 360-degree R-format arcs, or trigger a shutter 2 milliseconds late right into a `1.5 mm` bridge web. Add a plasma-trained fuzz harness that flags `M8`/`M9` assist gas as a scribe collision, and you need real geometry and oracle engineering.

### Key Points
- **Deterministic grid fitting on rotated parts:** `laser_fly_cut.rs` fits circles with `fit_circle_taubin_2d` (residual `<= 0.03 mm`) and rectangular/obround slots with `min_area_obb_spans`, buckets shapes in a `BTreeMap`, discovers the dominant nearest-neighbor unit axis `u_hat`, and aligns rows within `0.05 mm` collinearity tolerance even at arbitrary nest rotations.
- **Tangent-matched arc chirality plus servo/shutter bounds:** Scanning `+u` along the top tangent matches CW (`G2`); returning `-u` along the same tangent switches to CCW (`G3`), with every circle split into `<= 180 deg` `I/J` arcs. Feedrate is capped simultaneously by centripetal acceleration, jerk (`cbrt(j_lim * R_eff^2)`), and bridge transit latency (`t_bridge >= tau_off + tau_on + 1.0 ms`).
- **Disjoint laser M-codes and dynamic conical nozzle envelopes:** `CuttingHeadEnvelope` replaces hardcoded `70 mm`/`100 mm` plasma torch heights in both 3D CCD (`TorchEnvelope`) and W59 `spatial_heap` (`build_torch_assembly`), while Lua 5.4 `api_version = 2` hooks expand from 12 to 15 (`OnLaserParams`, `OnHeightControl`, `OnFlyCut`) with strictly disjoint M-codes on `cypcut_fscut`.
- **Process-gated QA oracles (`w60` to `w63`):** Centralizing plasma-only gates in `scripts/fuzz_oracles/process_gate.py` removes false positives on `M8`/`M9` assist gas and fly-cut inter-hole bridges (`motion_safety_oracle.py`), then adds mutation-tested checks for beam-on-rapid, bridge burns (`LASER_FLYCUT_BRIDGE_BURN`), unlocked capacitive sensing, and plasma-code leaks.

### Visual / Demo Assets
- Diagram illustrating `+u` (`G2` CW) vs. `-u` (`G3` CCW) top-tangent arc-chain transitions, pre-accel run-in anchor, and shutter lead-on/off timing against a bridge web.
- Oracle matrix table mapping `ALL_PLASMA` (19 dialects) vs. `ALL_LASER` (`simcnc_laser`, `cypcut_fscut`) across W58/W59 and `w60` to `w63`.
