---
title: "Why G68 Breaks Plasma Touch-Off on Most Controllers (and How Safe 2-Point Plate Alignment Works)"
date: 2027-01-18
slug: plate-skew-2-point-sheet-alignment-cnc-plasma
description: "A Road to v1.1 sneak peek at 2-point plate skew alignment for CNC plasma tables: why G68 collides with floating-head touch-off on 16 of 19 controllers, how rotated G2/G3 arcs trigger RS274NGC alarms, and why atan2 lies when you jog right-to-left."
tags: [v1.1, sheet-indexing, g68, cnc-plasma, post-processors, geometry]
author: "Raphael Randschau"
image: /blog/assets/plate-skew-2-point-sheet-alignment-cnc-plasma-og.png
cta_kicker: "2-POINT PLATE SKEW: COMING IN v1.1"
cta_title: "Try today's nesting and sheet indexing on your own plate"
cta_text: "Plate skew is planned for v1.1 (end of January). Today, drop in DXF parts, nest them on your sheet, and post G-code offline."
---

*This post is part of our **Road to v1.1** series, a behind-the-scenes sneak peek at the engineering work heading into RotaryCAM v1.1 ahead of the `v1.1rc1` release.*

You drop a 400 lb `1/2 in` (`12.7 mm`) steel plate onto your water table with a forklift. It lands **`2.4°` crooked**. Shoving it square with a pry bar bends your slats, risks pinching your fingers, and burns ten minutes on every sheet change.

Every CNC textbook offers the same one-line answer: "Just probe two points along the plate edge and emit `G68 X0 Y0 R2.4`."

On a vertical milling center cutting aluminum clamped in a stationary vise, that advice works. On a CNC plasma table with floating-head Initial Height Sensing (IHS), blindly emitting `G68` is one of the fastest ways to trigger an unknown-code alarm, wipe out an operator's work offsets, or crash a torch mid-sheet.

For RotaryCAM v1.1, we audited all **19 supported CNC plasma controller dialects** and built a 2-point plate alignment pipeline from first principles for plasma tables. Here is what actually goes wrong when you rotate a sheet on a plasma table, and the three controller, geometric, and shop-floor fixes that make it reliable.

![Overview diagram of RotaryCAM v1.1 2-point plate skew alignment showing controller G68 gating across 19 plasma dialects, perpendicular-bisector arc re-centering, and shop-floor probing guardrails.](../assets/plate-skew-2-point-sheet-alignment-cnc-plasma-overview.png "2-point plate skew alignment pipeline: controller safety gating, quantized arc re-centering, and shop-floor probing guardrails (click to zoom)")

## 1. The Plasma IHS Conflict: Why `G68` Only Works Safely on 3 of 19 Controllers

To see why mill textbook advice fails on plasma, compare what happens to the `Z` axis during a cut.

On a vertical machining center, you probe a rigid vise jaw once at setup, load a tool length offset, and `Z = 0` stays fixed for the entire cycle. Rotating `(X, Y)` with `G68` sits quietly upstream while `Z` behaves like a rigid quill.

A plasma table has **no rigid `Z` datum**. Thermal warpage and slat droop push a `1/4 in` plate up and down by `5` to `15 mm` across the table, so the machine runs a full IHS touch-off sequence before **every single pierce**, often 100 to 300 times on a single nested sheet:

```text
VMC Mill:    [Setup G68 once] ---> [Cut X/Y/Z against a fixed spindle Z datum]

Plasma IHS:  [Probe Z down (G31 / G38.2)] ---> [Write temp Z zero (G92 Z / G10 L20)]
                     ^                                            |
                     | (repeat 100-300x per sheet)                v
             [M0 / Resume] <--- [THC drives Z] <--- [Retract -> Fire M3 -> Plunge]
```

Every time `G68` is active on a plasma table, it has to survive hundreds of inline `Z` probes, temporary `G92` Z resets, Torch Height Control (THC) handoffs, and operator `M0` pauses to clean slag off a nozzle or clear a tipped slug. Across hobby, retrofit, and industrial plasma controllers, that loop breaks in four distinct ways:

1. **No `G68` support at all (`grblHAL`, `FireControl`, `LinuxCNC/QTPlasmaC`, `CommandCNC`, `Starfire/Fangling`, `MyPlasm`):** Embedded plasma consoles and Grbl/RS274NGC-based interpreters either lack Fanuc `G68`/`G69` entirely (halting on line 1 with an unrecognized G-code error) or rotate the work coordinate system around the origin via `G10 L2 P1 R<deg>` (as in LinuxCNC) rather than rotating around an arbitrary `(X, Y)` pivot.
2. **Inline `G92` and probing collisions:** Floating-head IHS posts routinely issue `G31` or `G38.2` followed by `G92 Z` (or `G92.1` offset resets) on every pierce or program boundary. Depending on how a controller orders coordinate rotation, temporary `G92` shifts, probe captures, and `Run From Here` mid-sheet restarts, mixing `G68` with `G92` can corrupt `Z` offsets, reject probing moves, or silently drop active rotation after an operator pause.
3. **Boilerplate `G69` and `G92 X0 Y0` wipe operator probing:** Controllers like `QTPlasmaC`, `MASSO`, and `Mach4` ship built-in 2-point alignment wizards right on the touchscreen. Yet standard CAM preambles and footers often emit "cleanup" codes (`G69`, `G92 X0 Y0`, `G10 L2`, or `G52 X0 Y0`) that silently erase the operator's carefully probed sheet angle right before the first pierce.
4. **Indexed tiling offset clobbers:** Auditing all 19 plasma dialects for this release caught a subtle tiling bug in `Starfire/Fangling` posts where a standard startup `G92 X0 Y0` (convenient when jogging onto a single fresh sheet) would overwrite an active indexed-sheet datum mid-job unless explicitly suppressed.

When we mapped every supported plasma dialect against its documented `G68` and plasma IHS behavior, only **3 out of 19** proved safe for native `G68` rotation during inline touch-off:

- **SimCNC** (in native `G68`/`G69` coordinate-rotation mode)
- **Centroid Acorn** (during 2D controller-managed touch-off without dynamic Z motion)
- **FlashCut** (in Mode 1 2D cutting without dynamic Z motion, coaxial or pneumatic scribes, or center-spot marks)

On the other **16 plasma controllers** (including `LinuxCNC/QTPlasmaC`, `Mach3`, `Mach4`, `UCCNC`, `MASSO`, `FireControl`, `grblHAL`, `CommandCNC`, `Starfire/Fangling`, `MyPlasm`, `PlanetCNC`, `EdingCNC`, `Torchmate VMD`, `ShopSabre WinCNC`, `Hypertherm EIA`, and `Generic G94`), emitting `G68` alongside plasma touch-off is either unsupported or a shop-floor liability. (Indexed multi-tile sheets and XY-offset pneumatic scribes force software pre-rotation on all 19 plasma dialects, and FlashCut also falls back to software pre-rotation whenever a program uses zero-offset coaxial scribes or center-spot marks.)

### Four Explicit Alignment Modes

Instead of forcing every shop into one brittle assumption, RotaryCAM v1.1 exposes four active alignment modes (five dropdown options starting at **Off**, which switches to **Auto** as soon as you enter probe points or an angle):

| Alignment Mode | How It Handles Plate Skew | Best Used When |
| --- | --- | --- |
| **Auto** | Emits native `G68` on the 3 verified plasma dialects (when origin-shift to `P1`, indexed tiling, and incompatible scribe/center-spot operations are off, including coaxial scribes and center-spots on FlashCut); automatically uses **Baked XY** on the other 16 | Everyday shop cutting with zero controller guesswork |
| **Baked XY** | Pre-rotates every pierce, rapid, scribe, and `G2`/`G3` arc in the CAM kernel (`G69` cleared) | You want DROs aligned to gantry axes, clean `Run From Here` restarts, or universal controller compatibility |
| **Controller G68** | Forces native `G68`/`G69` coordinate rotation on supported dialects, including explicit `G68 X<ox> Y<oy> R<deg>` when shifting the job origin to `P1` | You run SimCNC, Centroid Acorn, or FlashCut and explicitly want controller-side `G68` rotation |
| **Preserve Controller** | Strips `G69`, startup `G92 X/Y/Z`, `G52`, and `G10 L2` resets from preambles and omits `G69`/`G52` cleanup in footers | You already probe plate skew natively in `QTPlasmaC`, `MASSO`, `Mach4`, or `Acorn` and want the controller to own rotation |

With **Baked XY**, even a USD 200 `grblHAL` plasma table cuts `2.4°` crooked plate using plain, unrotated `G0`/`G1`/`G2`/`G3` motion.

Wait: if pre-rotating coordinates in software works on every controller, why did CAM post-processors struggle with it for decades? Because rotating circular `G2`/`G3` arcs by an arbitrary skew angle runs straight into a floating-point rounding trap.

## 2. Why Irrational `sin`/`cos` Rounding Halts Strict Controllers on Rotated Arcs

Baking a `2.4°` rotation into G-code looks like high-school trigonometry: multiply every `(X, Y)` by a [2D rotation matrix](https://en.wikipedia.org/wiki/Rotation_matrix#In_two_dimensions) and round to 4 decimal places.

Try that on a real nest in inch mode (`G20`), and strict [RS274NGC](https://en.wikipedia.org/wiki/G-code) interpreters like `grblHAL`, `LinuxCNC`, `QTPlasmaC`, and `Centroid Acorn` will halt mid-sheet with:

> `Radius to end of arc differs from radius to start.`

### The Geometric Intuition: Over-Constraining a Circle on Graph Paper

A straight `G1` cut only gives the controller an endpoint `(X, Y)`. Round those numbers onto a decimal grid (`0.0001 in` steps in `G20`, or `0.001 mm` steps in `G21`), and you still get a valid line.

A circular `G2`/`G3` arc with incremental center offsets `(I, J)` is **over-constrained** on that same decimal grid because the controller receives three quantized points at once:

- Start point `S_q` (from the previous G-code block)
- End point `E_q` (the `X, Y` words on the arc line)
- Center `C = S_q + (I, J)` (from the `I, J` words)

For a single circle to pass through both `S_q` and `E_q`, the center `C` cannot sit anywhere in the plane. It **must** lie on one exact line: the **[perpendicular bisector](https://en.wikipedia.org/wiki/Bisection#Line_segment_bisector)** of the chord `S_q -> E_q`, where `R_start = ||S_q - C||` equals `R_end = ||E_q - C||`.

```text
Quantized 0.0001" G20 grid (exaggerated):

                    |  perpendicular bisector (only line where R_start == R_end)
                    |
    S_q *-----------+-----------* E_q   <-- endpoints snapped independently to grid
                    |
             C_n o  |                   <-- naive I/J drifts off the bisector:
                    |                       R_start != R_end  -->  ALARM!
                    |
            C_proj  *                   <-- projected onto bisector:
                    |                       R_start == R_end  -->  PASS!
```

When you rotate a part by `90°`, `180°`, or `270°`, `cos` and `sin` are `{0, ±1}`, so coordinates swap or flip cleanly on grid intersections with zero drift. When you rotate by a real forklift skew like **`2.4°`**, both `cos(2.4°) = 0.99912283...` and `sin(2.4°) = 0.04187565...` are irrational numbers. Every endpoint and center lands mid-cell and rounds independently in different directions, nudging `C` off the perpendicular bisector.

### A Concrete Walkthrough: One `2.4°` Lead-In Arc in `G20` Inches

Let's trace real numbers on a standard `R = 0.0800 in` (`2.03 mm`) `90°` counter-clockwise plasma lead-in arc (`G3`, sweeping `45° -> 135°` around center `C_0 = (1.0000, 1.0000)`):

- **Before rotation:** `S_0 = (1.056569, 1.056569)` to `E_0 = (0.943431, 1.056569)`.
- **After rotating `2.4°` (`cos = 0.99912283`, `sin = 0.04187565`) and snapping to 4-decimal `G20` (`0.0001 in`):**
  - `S_rot = (1.011397, 1.099886)` rounds to `S_q = (1.0114, 1.0999)`
  - `E_rot = (0.898359, 1.095149)` rounds to `E_q = (0.8984, 1.0951)`
  - `C_rot = (0.957247, 1.040998)` rounds to `C_q = (0.9572, 1.0410)`

Notice that **both** naive post-processor formulas produce the exact same broken offsets here:
- Round `(C_rot - S_rot) = (-0.054150, -0.058888)` directly -> `I-0.0542 J-0.0589`
- Or subtract quantized `C_q - S_q = (0.9572 - 1.0114, 1.0410 - 1.0999)` -> `I-0.0542 J-0.0589`

Now run that block through the controller's arc-validity check:

```gcode
; NAIVE ROUNDING (breaks strict RS274NGC / grblHAL Error 33):
G20 G90
G1 X1.0114 Y1.0999 F95.0
G3 X0.8984 Y1.0951 I-0.0542 J-0.0589
```

1. Reconstructed center: `C_naive = (1.0114 - 0.0542, 1.0999 - 0.0589) = (0.9572, 1.0410)`
2. Start radius: `R_start = sqrt(0.0542^2 + 0.0589^2) = 0.080043 in`
3. End radius: `R_end = sqrt((-0.0588)^2 + 0.0541^2) = 0.079902 in`
4. **Mismatch: `|R_start - R_end| = 0.000141 in` (`0.0036 mm`)**

A single `0.0001 in` (`0.00254 mm`) grid step along the `45°` diagonal created a `sqrt(2) × 0.0001 in` (`0.0036 mm`) radial error. (Across arbitrary corner arc angles in `G20`, naive rounding can drift even farther, up to `~0.006 mm`.) Strict RS274NGC-style interpreters (`grblHAL`, `LinuxCNC`, `QTPlasmaC`, and `Centroid Acorn`) check `|R_start - R_end|` against tight internal arc-error tolerances and halt the cut immediately.

And falling back to `R`-word radius arcs (`G3 X.. Y.. R0.0800`) is a false shortcut: `R`-format arcs cannot represent full `360°` bolt-hole circles at all, and near `180°` U-hooks (`chord ≈ 2R`) tiny endpoint rounding errors magnify solved center drift by `10×` to `50×` sideways or trip impossible-geometry faults (`chord > 2R`).

### The Fix: Perpendicular-Bisector Re-Centering

Instead of rounding `(I, J)` independently of the rounded endpoints, RotaryCAM v1.1 enforces exact chord symmetry after rotating every `G2`/`G3` arc:

1. **Quantize the rotated endpoints `(S_q, E_q)` first** to the target dialect's exact decimal precision (`0.0001 in` for `G20`, `0.001 mm` for `G21`).
2. **Project `C_rot` orthogonally onto the perpendicular bisector of the quantized chord `S_q -> E_q`**, then run a bounded `0..=20 LSB` search outward along that bisector (evaluating the surrounding `2x2` decimal lattice points until `|R_start - R_end| <= 0.05 * LSB`) before emitting `(I, J)`. Simply rounding `C_proj - S_q` to 3 or 4 decimals can still drift by up to `0.5 * sqrt(2) * LSB` (`~7.1e-5 in` in `G20`), so the lattice search guarantees a tight quantized match. For full `360°` bolt holes, lock `E_q == S_q` identically before emitting `(I, J)`.

Watch what happens on our exact `2.4°` lead-in arc. Because `S_q` and `E_q` both rounded slightly `+X` while `C_rot` rounded `-X`, `C_rot` sat `0.000053 in` off the perpendicular bisector of `S_q -> E_q`. Projecting orthogonally onto that bisector shifts the center to `C_proj = (0.957300, 1.041001)`, nudging `I` by a single ten-thousandth of an inch (`I-0.0542` -> **`I-0.0541`**):

```gcode
; PERPENDICULAR-BISECTOR RE-CENTERED (exact radial match):
G20 G90
G1 X1.0114 Y1.0999 F95.0
G3 X0.8984 Y1.0951 I-0.0541 J-0.0589
```

Check the controller's math now around `C_fix = (0.9573, 1.0410)`:
- `S_q - C_fix = (0.0541, 0.0589)` -> `R_start = 0.079975 in`
- `E_q - C_fix = (-0.0589, 0.0541)` -> `R_end = 0.079975 in`
- **Mismatch: `|R_start - R_end| = 0.000000 in` (`0.0000 mm`)**

Across rotated `G20` and `G21` test programs, perpendicular-bisector projection plus the bounded `±20 LSB` lattice search keeps quantized G-code radial arc mismatch below `1e-5 in` in `G20` and `1e-4 mm` in `G21`.

> **Put this post-processor on your own shop PC today:** Every controller safety rule and arc-recentering fix we build for v1.1 runs in the same offline desktop CAM engine you can test right now. [Download the Free Trial](../../download/thanks.html) to nest your DXF parts and verify clean, alarm-free G-code on your own plasma controller.

### A Second Geometric Trap: Rotating AABB Corners Triggers False Table Alarms

Table-bounds checking hides a closely related bug. Place a `1500 mm` round flange on a `1525 mm` (`5 ft`) wide table and rotate the sheet by `2.4°`.

A circle does not get wider when you spin it: its footprint stays `1500.0 mm`. Yet if a CAM bounds checker lazily rotates the 4 corners of the flange's [axis-aligned bounding box](https://en.wikipedia.org/wiki/Minimum_bounding_box) (`1500 × 1500 mm`), the rotated box swells to `1500 × (cos 2.4° + sin 2.4°) = 1561.5 mm`, falsely alarming `"Part exceeds table width"`! RotaryCAM v1.1 instead evaluates **exact rotated arc extrema** by checking only the endpoints plus whichever cardinal angles (`0°`, `90°`, `180°`, `270°`) actually fall inside the rotated arc sweep.

<details class="blog-details">
<summary>Technical Deep-Dive: Orthogonal bisector projection &amp; exact rotated arc bounds</summary>

Let `S_q` and `E_q` be the quantized start and end points of a rotated arc, and let `C_rot` be the unquantized rotated arc center. Define the chord midpoint `M = (S_q + E_q) / 2` and the chord vector `D = E_q - S_q`.

For any non-degenerate chord (`||D|| > 0`), let `u = D / ||D||` be the unit chord direction. Taking the [orthogonal projection](https://en.wikipedia.org/wiki/Vector_projection) of `C_rot - M` onto `u` and subtracting it removes the component parallel to the chord:

```text
M      = (S_q + E_q) / 2
u      = (E_q - S_q) / ||E_q - S_q||
C_proj = C_rot - ((C_rot - M) · u) * u
```

Because `(C_proj - M) · (E_q - S_q) = 0`, `C_proj - M` is strictly orthogonal to the chord `S_q -> E_q`, making `||S_q - C_proj||` and `||E_q - C_proj||` identical to `f64` machine epsilon before `(I, J)` formatting. Because directly rounding `C_proj - S_q` to 3 or 4 decimal places can still drift off the bisector by up to `0.5 * sqrt(2) * LSB` (`~7.1e-5 in` in `G20`), RotaryCAM follows the projection with a bounded `0..=20 LSB` search along the perpendicular bisector, evaluating the surrounding `2x2` decimal lattice points until `|R_start - R_end| <= 0.05 * LSB`. That keeps quantized G-code radial mismatch below `1e-5 in` in `G20` and `1e-4 mm` in `G21`.

For rotated bounding-box limits of any arc with rotated start angle `a_start`, sweep `delta_a`, center `C_rot`, and radius `R`:

```text
bounds_points = { S_rot, E_rot }
for cardinal in [0°, 90°, 180°, 270°]:
    if cardinal lies inside arc sweep [a_start, a_start + delta_a]:
        add C_rot + R * (cos(cardinal), sin(cardinal)) to bounds_points
```

Evaluating tight sheet bounds from `bounds_points` keeps the `1500 mm` flange at exactly `1500.0 mm` at any skew angle.

</details>

## 3. Shop-Floor Probing Ergonomics: Why `atan2` Lies When You Jog Right-to-Left

Clean G-code math still fails in the real world if the probing workflow fights where the operator actually stands beside a `4×8` or `5×10` water table. Three real-world shop habits break textbook 2-point alignment dialogs.

### 1. Right-to-Left Probing and Undirected Edge Folding

Operators stand near the control pendant, often at the front-right corner of the table. Suppose a fabricator marks `P1 = (2400, 10) mm` near the front-right corner and jogs left (`-X`) along the plate edge to mark `P2 = (100, 106) mm` (`dX = -2300 mm`, `dY = +96 mm`).

A textbook [`atan2(dY, dX)`](https://en.wikipedia.org/wiki/Atan2) call returns **`+177.61°`**, immediately failing an `"out of skew range"` check on a nearly square sheet.

Notice an even subtler programming bug: if you try to fix `dX < 0` by flipping **only** the sign of `dX`, `atan2(+96, +2300)` returns **`+2.39°`** when the plate is actually sloped **`-2.39°`**! Emitting `+2.39°` instead of `-2.39°` rotates your nest twice as crooked (`4.78°` off!).

A sheared steel edge is an undirected line, not a one-way vector. When probing along an X-edge with `dX < 0` (or a Y-edge with `dY < 0`), RotaryCAM v1.1 negates **both** `(dX, dY)` together, folding the vector by `180°` to recover the true signed acute skew (`+2300, -96 -> -2.39°`), and displays a **"Probed Right -> Left (direction folded)"** badge on `X-Axis` edges (or **"Probed Back -> Front (direction folded)"** on `Y-Axis` edges) so the operator sees that the software understood their jog direction.

### 2. The Short-Baseline Lever-Arm Trap

A red-dot alignment laser or plasma shield tip is easy to eyeball within `±0.5 mm` (`0.020 in`). Across a long sheet edge, the plate acts like a mechanical lever arm that multiplies any pointing jitter by the ratio `(sheet_length / probe_span)`:

```text
far_edge_error ≈ pointer_jitter × (L_sheet / L_probe)
```

Look at what that single `±0.5 mm` eyeball error does across a `2440 mm` (`8 ft`) steel sheet:

| Probe Span `L_probe` | Magnification (`L_sheet / L_probe`) | Induced Angle Error | Error at Far End of `8 ft` Sheet |
| --- | --- | --- | --- |
| **`2440 mm` (`96 in`, full edge)** | `1.0×` | `0.01°` | `0.5 mm` (`0.02 in`) |
| **`610 mm` (`24 in`, 25% edge)** | `4.0×` | `0.05°` | `2.0 mm` (`0.08 in`) |
| **`150 mm` (`5.9 in` minimum)** | `16.3×` | `0.19°` | `8.1 mm` (`0.32 in`) |
| **`25 mm` (`1.0 in` lazy tap)** | `97.6×` | `1.15°` | **`48.8 mm` (nearly `2 in` off the plate!)** |

To protect shops from accidental short baselines, RotaryCAM v1.1 enforces two guardrails:
- A **hard block** below `5 mm` probe distance (effectively coincident points).
- A **soft amber accuracy warning** whenever the probe span falls below `max(150 mm, 25% of the sheet edge)`, showing the short baseline against the recommended minimum span before you ever press Cycle Start.

### 3. Dog-Eared Corners, "Shift Origin to P1", and Tile 2+ Re-Probing

Flame-cut mill sheets rarely have crisp `90°` corners; operators routinely touch `P1` `100 mm` (`4 in`) or more inward along a clean section of the edge. By default (**"Shift origin to P1"** unchecked), RotaryCAM uses `P1` and `P2` strictly to measure the edge angle `angle_deg` and pivots strictly around `(0, 0)` in both **Baked XY** and **Controller G68** (`G68 X0.000 Y0.000 R<deg>`). Probing `P1` inward off a ragged corner therefore measures the true skew angle without pulling the nest away from your sheet origin, and switching between **Baked XY** and **Controller G68** keeps every cut on the exact same coordinates.

When you intentionally probe `P1` at the exact sheet corner where you want the job datum to start, checking **"Shift origin to P1"** translates the job's `(0, 0)` origin itself to `P1` (`P1 + R(theta) * X`), rather than pivoting in place around an inset edge point. Leave it unchecked if `P1` was probed `100` to `500 mm` inward off a dog-eared corner, or the entire nest would shift `100` to `500 mm` inward along the sheet. With **"Shift origin to P1"** checked, **Auto** automatically switches to **Baked XY** for universal safety, while explicit **Controller G68** pre-shifts emitted XY coordinates by `+P1` and emits `G68 X<ox> Y<oy> R<deg>` around that shifted origin so both modes still match identically.

Finally, when you combine plate skew with oversized sheet tiling (covered in [Tiling Oversized DXF & SVG Files](../tiling-oversized-dxf-svg-files-for-cnc-plasma/)), sliding a `10 ft` plate forward between stations always introduces a fresh `0.5°` to `2.0°` bump. RotaryCAM's printed Shop Traveler PDF records the skew angle, `P1` and `P2` coordinates, and a prominent **Tile 2+ Re-Probe Reminder** so operators never run Tile 2 at Tile 1's angle and step a seam.

## What Comes Next on the Road to v1.1

Plate alignment is just the first piece of the v1.1 flat-sheet workflow. Next up in this series, we will look at how v1.1 compiles the exact same pure-Rust plasma physics kernel to both native code and WebAssembly inside the interactive nesting canvas so real-time tip-up warnings, pierce-crater discs, and diagonal scrap cuts match your exported G-code down to the micron while native multi-core "Pack Tighter" compaction streams onto the canvas over SSE.

> **Try RotaryCAM on your next sheet:** Drop in your DXF or SVG parts, nest them for your table size, and post controller-ready plasma G-code offline with zero cloud lock-in. [Download the Free Trial](../../download/thanks.html) and put it to work on your shop floor today.

## References

1. **NIST (Kramer, T. R., Proctor, F. M., & Messina, E. R., 2000).** *The NIST RS274NGC Interpreter - Version 3.* NISTIR 6556.
2. **ISO 6983-1:2009.** *Automation systems and integration - Numerical control of machines - Program format and definitions of address words.*
