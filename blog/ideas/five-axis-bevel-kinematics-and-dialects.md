# 5-Axis Bevel Kinematics and Controller Dialects for Plasma and Fiber Laser

**Audience:** Fabricators, CNC plasma/fiber-laser programmers, and CAM engineers moving from 2D/4-axis cutting into 5-axis weld-prep beveling.
**Scope:** Strictly plasma and fiber laser cutting heads.

## Working Title Options
1. Native RTCP vs Pivot-Length IK: Why Your 5-Axis Bevel Head Moves Differently on SimCNC vs Sinumerik
2. Four Things That Break First on a 5-Axis Plasma or Fiber Laser Bevel Cut (and How to Fix Them in CAM)
3. Cable Wrap, Pole Freeze, and Sag Error: Inside a Production 5-Axis Bevel Post-Processor

## Core Thesis
Moving from a vertical torch to a tilting 5-axis plasma or fiber laser bevel head changes every assumption inside a CNC post-processor. Without accurate kinematic modeling, a simple 30-degree V-prep can gouge the plate edge on a linear interpolation chord, rip a plasma lead or laser fiber umbilical, snap the C-axis 180 degrees through a vertical corner, or starve the arc of feedrate during a tilt transition.

## Outline

### 1. Two Worlds of 5-Axis TCP Control
- **Native RTCP (Tool Center Point Control):**
  - Fanuc 31i-LB and LinuxCNC QtPlasmaC/Laser (`G43.4 H1` / `G49`)
  - Siemens SINUMERIK 840D/ONE (`TRAORI(1)` / `TRAFOOF`)
  - Beckhoff TwinCAT 3 CNC (`#TRAFO ON` / `#TRAFO OFF`)
  - Heidenhain TCPM (`M128` / `M129`)
  - Controller reads nozzle tip coordinates directly and handles the pivot offset in real time inside its servo loop.
- **Pre-Compensated Pivot-Length IK (`RTCP=0`):**
  - CSLab SimCNC, ArtSoft Mach3/Mach4 ESS, CypCut/FSCUT, and grblHAL lack controller-native 5-axis RTCP.
  - CAM must emit the exact pivot center position `(X_pivot, Y_pivot, Z_pivot) = TCP + L_pivot * u_tool + d_offset`, baked with axis polarity signs `(s_A, s_B, s_C)`.
- **Explicit Head Topologies:**
  - `FlatBC` (continuous rotary C carrying tilt B)
  - `FlatABPrimaryA` and `FlatBAPrimaryB` (gimbal A/B tilting heads)
  - `RotaryAB` (tube chuck A coupled with head tilt B)

### 2. Nonlinear Sag Error and Recursive Subdivision
- On a `PivotLengthIk` machine, moving linearly from pose `q0` to `q1` makes the pivot center travel in a straight line while the nozzle tip swings along a circular arc.
- The midpoint chord deviation (sag error) scales with pivot length `L_pivot` and the half-angle squared: roughly `L_pivot * (1 - cos(dTheta / 2))`.
- Example: with `L_pivot = 120 mm` and a 10-degree tilt swing, midpoint sag is about `0.46 mm`, far beyond acceptable plasma or fiber laser bevel fit-up tolerance.
- Recursive midpoint subdivision keeps every emitted `G01` segment strictly within `sag_tolerance_mm` (default `0.05 mm`).

### 3. Hard Arc Suppression on Tilted Moves
- Standard `G02`/`G03` circular interpolation assumes the tool axis is constant and perpendicular to the XY plane.
- Rule: suppress `G02`/`G03` on any segment with `|beta| > 0` or nonzero rotary motion (`dA`, `dB`, or `dC`), while preserving native arcs on flat `beta = 0` and vertical-land passes.

### 4. Cable-Wrap Soft Limits and Safe Unwind Splits
- Slip-ring-free `FlatBC` plasma heads typically limit C to `+/- 540 deg`; fiber laser heads with armored fiber conduits limit C to `+/- 360 deg`.
- When continuous unwinding would exceed `[c_min_deg, c_max_deg]`, the CAM engine inserts a **Safe Unwind Split**:
  1. Beam/arc OFF
  2. Retract to `Z >= Z_safe`
  3. Un-tilt `B = 0 deg`
  4. Unwind `C` inside soft limits
  5. Re-approach, re-tilt, and reignite
- Infinite C rotation is always an explicit opt-in for verified slip-ring hardware.

### 5. Vertical Pole Singularity Freeze
- For a `FlatBC` head, when tilt approaches vertical (`|B| < pole_freeze_deg`, default `2.0 deg`), azimuth `C` becomes mathematically ill-defined.
- Tiny surface-normal noise across a flat spot can command a violent `+/- 180 deg` C-axis whip.
- Freezing `C` inside the pole half-cone eliminates whip while keeping the nozzle strictly vertical.

### 6. 5D `G94` Feedrate Spoofing
- Controllers running `G94` (units/min) compute combined axis feedrate across linear and rotary axes directly, often interpreting degrees as millimeters.
- When `G93` inverse-time or native RTCP is unavailable, 5D Euclidean feedrate spoofing computes the programmed `F` word from the 5D step length `(dx, dy, dz, dA, dB, dC)` divided by the target segment duration `dt`, keeping actual nozzle tip surface speed constant along the weld-prep face.

### 7. Mandatory 4-Step Safe Un-Tilt Sequence and Laser Follower Safety
- Never cancel RTCP or zero rotary axes while the beam/arc is live or inside the kerf:
  1. Beam/arc OFF
  2. Retract to `Z >= Z_safe`
  3. Return rotary axes to `0 deg` (`G00 B0.000 C0.000` or `G00 A0.000 B0.000`)
  4. Cancel RTCP (`G49`, `TRAFOOF`, `#TRAFO OFF`, or `M129`) if active
- On fiber laser bevels (`|beta| > 0`), standalone vertical capacitive followers (`ExternalStandaloneOwnsZ`) are blocked to prevent sensor-ring collision; integrated height control or explicit tilted Z standoff with `focus_offset_bevel_mm` is required.

### 8. Shop-Floor Verification Checklist
- Verify `FIVE_AXIS=<KIND> PIVOT_MM=<L> RTCP=<0|1>` header comment matches the physical machine before pressing Cycle Start.
- Dry-run above the plate to confirm `s_A`, `s_B`, and `s_C` rotation polarity matches the machine right-hand rule.
- Spot-check a bevel corner pass to confirm zero `G02`/`G03` words while tilted and clean 4-step un-tilt at pass end.

## Suggested Diagrams / Captures
- Side-by-side schematic: Pivot center line vs nozzle tip arc showing midpoint sag error.
- Polar plot of `FlatBC` cable-wrap corridor (`+/- 540 deg` plasma vs `+/- 360 deg` laser) with Safe Unwind Split callout.
- Live screenshot of RotaryCAM's 5-Axis Bevel Head Kinematics & RTCP panel and compiled `RTCP=0` vs `RTCP=1` G-code diff.
