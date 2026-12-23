# Five-Axis Bevel Oracles, True TCP Reconstruction, and Live 3D Head Simulation

Status: Blog idea / outline (`v1.5 #3`)
Audience: Structural fabricators, welding engineers, and CNC plasma/fiber laser CAM engineers

## Hook
Cutting a 45-degree weld prep on 12 mm plate looks simple on a CAD screen. On a real 5-axis plasma or fiber laser head, a small sign flip, an uncompensated pivot offset, or a C-axis cable wrap unwind mid-cut ruins expensive plate and snaps torch leads. Here is how RotaryCAM catches those bugs automatically and lets you watch the real tilting head before you strike an arc.

## Outline

### 1. Why Five-Axis Bevel G-Code Fails Silently on the Shop Floor
- Pivot-length IK (`RTCP=0`) vs native controller RTCP (`G43.4`, `TRAORI`, `M128`).
- What happens when a CAM post writes commanded pivot XYZ instead of true nozzle-tip TCP: parts come out oversize by `L * sin(beta)`.
- Cable-wrap limits on plasma (`+/-540 deg`) vs fiber laser (`+/-360 deg`) heads and why vertical singularities trigger 180-degree whip.

### 2. True TCP Reconstruction From Raw G-Code
- How RotaryCAM parses `FIVE_AXIS=<KIND> PIVOT_MM=<L> RTCP=<0|1>` headers and axis words (`A`, `B`, `C`) inside a single zero-dependency Rust kernel compiled to both native engine and WebAssembly (`rotary_cam.wasm`).
- Kinematic-agnostic unit head vector `(u_start_x, u_start_y, u_end_x, u_end_y)` with `u_z = sqrt(max(0, 1 - u_x^2 - u_y^2))`.
- One exact math contract shared across the Go backend verifier, MCP tools (`verify_five_axis_gcode`, `get_five_axis_bevel_summary`), and browser 3D simulator.

### 3. The Six Independent Five-Axis Oracles (`w70` through `w75`)
- **w70** True TCP dimensional reconstruction and pivot sag bound.
- **w71** Scrap-to-part pass order (`BottomBevel -> VerticalLand -> TopBevel`) and effective thickness cut-chart gating.
- **w72** Vertical pierce requirement and scrap-side tilt-in ramp before entering the weld face.
- **w73** C-axis cable-wrap envelope and safe un-tilt clearance above the plate.
- **w74** Tilted-arc rejection across controllers that cannot interpolate `G2`/`G3` with simultaneous tilt.
- **w75** Head collision envelope check across nozzle shield, torch barrel, and wrist pivot stations.

### 4. Live 3D Tilting Head Simulator and Interactive Bevel Inspector
- Watching the actual torch quaternion tilt smoothly along `u(s)` during playback and scrubbing.
- Toggling the 3-station collision envelope (`default_sim_show_five_axis_head_envelope`) and live `beta` / `C`-wrap HUD (`default_sim_show_bevel_angle_hud`).
- Editing weld-prep kind (`V`, `Y`, `X`, `K`), bevel angle, and root land in the interactive bevel inspector with color-coded 3D CAD edge ribbons, full Parametric Timeline Undo/Redo, and instant G-code recompilation.

### 5. Practical Shop Takeaway
- Always verify 5-axis bevel programs through both geometry oracles and true-TCP backplot before running scrap tests.
- Keep `⋮` user preference defaults tuned to your shop's head architecture, pivot length, and preferred angle display units (`deg` or `rad`).

## CTA
Link to RotaryCAM 5-axis bevel documentation and interactive session demo.
