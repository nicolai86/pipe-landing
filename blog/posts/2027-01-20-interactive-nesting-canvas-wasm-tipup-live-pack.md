---
title: "One Rust Physics Engine, Zero Preview Drift (Interactive Nesting in WebAssembly)"
date: 2027-01-20
slug: interactive-nesting-canvas-wasm-tipup-live-pack
description: "A Road to v1.1 sneak peek at RotaryCAM's interactive nesting canvas: sharing one pure-Rust plasma physics kernel across native G-code and WebAssembly, 3 mm slat-warpage tip-up margins, instant-cancel live compaction, and safe diagonal scrap cuts."
tags: [v1.1, wasm, rust, nesting, plasma-physics, cnc-plasma]
author: "Raphael Randschau"
image: /blog/assets/interactive-nesting-canvas-wasm-tipup-live-pack-og.png
cta_kicker: "LIVE TIP-UP CHECKS: COMING IN v1.1"
cta_title: "Drag and snap your own parts on today's nesting canvas"
cta_text: "Tip-up checks and live packing are planned for v1.1. Today, drag, rotate, and snap DXF parts on your sheet and post offline."
---

*This post is part of our **Road to v1.1** series, a behind-the-scenes sneak peek at the engineering work heading into RotaryCAM v1.1 ahead of the `v1.1rc1` release.*

Most browser-based nesting tools carry a hidden architectural flaw: the interactive canvas you drag parts around on runs a simplified JavaScript approximation, while the actual G-code comes from a separate C++ or Python engine on the server.

That split looks harmless during a sales demo. On a real plasma table, it is how a calm green preview on your monitor turns into a tipped-up `1/4 in` (`6.35 mm`) steel slug tearing the ohmic shield cap off your torch during a `G0` rapid, or a manual scrap cut probing straight off the edge of the plate into empty water.

For RotaryCAM v1.1, we eliminated that split. Building on [our unified 2D collision engine in WebAssembly](../true-shape-plasma-nesting-remnant-magnetic-snapping/), v1.1 compiles the **exact same pure-Rust plasma physics core** to both native machine code and [WebAssembly](https://en.wikipedia.org/wiki/WebAssembly). Every tip-up warning, rapid detour, pierce-crater clearance disc, and diagonal scrap cut you see while dragging parts at 60 FPS in [Interactive Canvas Controls](../../docs/interactive-canvas-controls.html) matches your exported G-code to better than `1e-6 mm`.

![Architecture diagram showing RotaryCAM v1.1's single pure-Rust plasma physics kernel compiling to both native G-code and 60 FPS WebAssembly canvas overlays for 3 mm slat tip-up margins, live SSE compaction, and angled scrap-cut validation.](../assets/interactive-nesting-canvas-wasm-tipup-live-pack-overview.png "One Rust plasma physics kernel drives both 60 FPS browser previews and native G-code with zero preview drift (click to zoom)")

## 1. Killing Preview-to-G-Code Drift With One Shared Kernel

Maintaining two geometry and cut-physics codebases in parallel is a losing battle. Why does preview drift cause real crashes in the shop? Because plasma cutting lives in narrow `0.5 mm` to `3.0 mm` margins where tiny discrepancies compound:

- **Zero-width centerlines vs. physical kerf and craters:** A frontend UI that only checks polygon outlines misses the wider molten blowout disc around a neighbor's pierce point.
- **Nominal slats vs. shop-worn slats:** A browser grid drawn on ideal `76.2 mm` (`3 in`) CAD lines misses the `1.5 mm` overhang that drops a small bracket into the water table.
- **Post-processor overrides:** A canvas that assumes straight `G0` rapids or orthogonal edge starts has no idea when a downstream post-processor injects an extra edge-start inset or switches Z-retract strategy.
- **Coordinate handedness flips:** Mirroring a bracket left-to-right or converting between CNC `Y-up` coordinates and browser `Y-down` pixels is notorious for subtly inverting angles or arc directions in UI wrappers.

In RotaryCAM v1.1, the plasma tip-up solver, kerf and pierce-crater equations, multi-stage rapid detour planner, and manual bridge/scrap validators live inside one zero-I/O pure-Rust core compiled into two targets:

- **Native desktop / server binary:** Drives final toolpath generation and G-code emission across all 19 controller dialects (and streams multi-core "Pack Tighter" compaction poses over SSE).
- **Browser `wasm32` bundle:** Executes tip-up overlays, rapid detours, pierce-crater checks, micro-bridges, and diagonal scrap validation directly inside the interactive nesting canvas on every drag, rotation, mirror flip, and draw gesture.

| Failure Mode | Split JS Preview + Native Backend | Single Rust Kernel (Native + WASM) |
| --- | --- | --- |
| **Collision & Kerf Parity** | Approximated polygons or bounding boxes in UI | Exact same solver (`< 1e-6 mm` match) |
| **Pierce Blowout Check** | Zero-width centerline or omitted in preview | Live physical crater disc (`0.5 * d_pierce_min + 0.5 * kerf`) |
| **Slat Tip-Up Prediction** | Often absent until post-processing or G-code inspection | Real-time amber/red hazard & rapid detour overlay |
| **Feature Capability Sync** | Brittle semver strings that fail silently on cached assets | Compact WASM capability bitmask checked at load time |

Using a compact **capability bitmask** instead of parsing brittle version strings means the browser UI never guesses blindly: the loaded `wasm32` module advertises exactly which physics overlays and rapid checks it supports, keeping canvas feedback honest even across incremental updates.

## 2. The Physics of Plasma Tip-Up (and Why Slats Need a 3 mm Warpage Margin)

Cut a small `1/4 in` (`6.35 mm`) gusset or slug free from a sheet, and it does not always drop politely into the water table. The millisecond the plasma arc severs the final millimeter of steel, surrounding plate tension vanishes and gravity turns the underlying steel slat bar into a seesaw fulcrum.

If the part's [center of mass](https://en.wikipedia.org/wiki/Center_of_mass) sits off that slat bar by even `1` or `2 mm`, the heavier cantilevered side plunges downward while the opposite edge levers upward `15°` to `30°`. A harmless flat `6.35 mm` plate cutout instantly becomes a razor-sharp steel shark fin rising `10` to `25 mm` above the sheet surface, aimed directly across your next `G0` rapid path.

```text
Textbook CAD check (nominal slat):      Real shop table (warped slat + dross):

   [  Part CoM  ]                          [  Part CoM  ]
      | (+1.5 mm inside)                      |  (slat bowed 4 mm left)
  ----+----  nominal slat                  |    ~~~~   crusted dross edge
      |                                   /     |
      |                                  v drops -> opposite corner tips 20 deg UP!
```

On paper, tip-up prediction looks like elementary geometry: intersect the part footprint with the table's slat lines, build the [convex hull](https://en.wikipedia.org/wiki/Convex_hull) of those contact segments, and test whether the center of mass lies inside that support polygon.

Real water tables are not precision granite surface plates. After a few weeks under a `20,000 °C` supersonic plasma jet, `1/8 in` steel slats bow thermally by `±4 to 10 mm` and grow jagged, asymmetric ridges of frozen dross along their top edges. A slug whose center of mass sits `1.5 mm` inside a textbook slat line can still slip cleanly off a bowed bar and pop into your torch.

### Shrinking Support Bands by 3.0 mm + Multi-Stage Rapid Escalation

To stamp out false-safe predictions on real shop tables, RotaryCAM v1.1 shrinks every nominal slat support band inward by a **`3.0 mm` slat positional uncertainty margin** before deciding whether a slug is safely supported. Any part failing that tightened support check immediately displays an amber or red hazard overlay on the nesting canvas alongside the exact rapid strategy the G-code will emit:

1. **Direct Safe-Height Rapid:** When the straight rapid clears every flagged tip-up hazard hull (enforcing a `6.0 mm` torch-shield clearance floor, or expanding radially to `20.0 mm` whenever low rapid Z brings the `18.0 mm`-radius upper torch barrel, located `18.0 mm` above the nozzle tip, into vertical overlap with a popped slug), the torch flies straight at normal rapid height with zero extra cycle time.
2. **Lateral Skirt Bypass Corridors:** When a straight rapid would cross a popped slug, the planner searches left/right bypass corridors and single-elbow detours around the danger convex hull along open sheet space (trying a `4.0 mm` extra safety margin inside sheet bounds first, then `0.5 mm` extra margin or bounds-clamped corridors, or a `2.5 mm` reduced hull clearance fallback on 2-axis Z-owning controllers), avoiding crashes without burning slow Z-axis retract time.
3. **Elevated Torch-Barrel Safe-Z Lift:** On dense nests where neighboring parts block every horizontal skirt path within the detour length budget (or when a tipped slug sits directly beneath a start/end plunge within vertical-overlap distance on a 3-axis Z controller), the planner lifts to an elevated Safe-Z (`>= 27.0 mm`, clearing a worst-case `25.0 mm` standing slug plus `2.0 mm` margin).

### Live Pierce-Crater Disc Checking

That same shared WASM kernel checks **pierce-crater clearance** against neighboring contours using the physical blowout radius plus half-kerf margin (`0.5 * d_pierce_min(thickness, kerf) + 0.5 * kerf`) rather than a mathematical `0 mm` dot. Cold-plate piercing blasts a localized molten crater wider than the steady-state kerf and rings it with hard oxidized slag. Dragging an adjacent contour or lead-in through that physical crater disc causes arc-transfer dropouts, sputter, and ugly wall gouges; flagging crater overlaps live at 60 FPS lets you nudge the bracket clear before you ever walk out to the table.

> **Try the interactive nesting canvas in your shop today:** Live 3 mm slat tip-up overlays and streaming compaction arrive in v1.1, and you can already drag, rotate, mirror, and magnetically snap DXF parts on your sheet and post offline G-code right now. [Download the Free Trial](../../download/thanks.html) to test RotaryCAM on your own plate jobs.

## 3. Live "Pack Tighter" Streaming Without Tearing the Canvas or Stalling the PC

Operators hate clicking "Auto-Nest" and staring at a frozen spinner for four seconds, especially when a solid layout turns up after `400 ms` or they spot one corner bracket they want to grab by hand mid-search.

In v1.1, **"Pack Tighter"** streams improving [no-fit polygon](https://en.wikipedia.org/wiki/Nesting_%28process%29) compaction frames live to your browser over [Server-Sent Events (SSE)](https://en.wikipedia.org/wiki/Server-sent_events) while keeping manual canvas interaction locked at 60 FPS. Making streaming feel instantaneous without eating CPU cores or glitching SVG transforms required solving four systems-engineering problems together:

### 1. Atomic-Gated, Rate-Limited Snapshots (`>= 100 ms`)

Parallel worker threads compacting a nest perform thousands of narrow-phase overlap checks every millisecond. Non-improving iterations reject immediately against a lock-free atomic best-length bound, and only genuine improvements update the shared layout and publish throttled snapshots at `>= 100 ms` intervals, keeping CPU cores focused on packing while feeding smooth 10 Hz visual ticks to the screen.

### 2. Instant Atomic Cancellation Across an HTTP Boundary via RAII

When you close an `EventSource` in browser JavaScript, the browser tears down the TCP/HTTP stream, which drops the server-side stream receiver. Here is the systems trap: **dropping a stream receiver does NOT automatically interrupt CPU-bound background worker threads**. Left alone, an orphaned thread pool keeps burning 100% CPU for seconds after you clicked **Cancel** or dragged a part, fighting your next UI action.

RotaryCAM ties a tiny [Resource Acquisition Is Initialization (RAII)](https://en.wikipedia.org/wiki/Resource_acquisition_is_initialization) cancellation guard directly to the SSE stream handle. The instant the stream closes, whether you click **Cancel**, close the tab, or grab a part on the canvas, dropping the guard flips a shared atomic stop flag instantaneously, and background workers poll that flag every few inner search iterations to bail out promptly instead of running out a multi-second budget.

### 3. Zero-Tear, 60 FPS SVG Motion via Exact Affine Delta Matrices

Rebuilding hundreds of spline-heavy SVG `<path d="...">` strings in JavaScript every `100 ms` triggers garbage-collection pauses and visible canvas tearing. Yet you cannot simply write each streamed `(x, y, theta)` pose straight onto existing `<g>` elements either.

Why? Because before "Pack Tighter" starts, the SVG canvas already rendered every part at its starting 2D pose `M_initial`. That matrix encodes four transforms at once: translation, rotation, optional mirror reflection (determinant `-1` for flipped parts), and the coordinate flip from CNC `Y-up` millimeters to screen `Y-down` pixels. Applying a raw streamed pose `M_stream` onto geometry already sitting at `M_initial` double-applies the starting placement and turns mirrored brackets inside out.

Instead, the SSE payload pairs each part's initial pose `M_initial` with its improved pose `M_stream`. Using 2D [affine transformation](https://en.wikipedia.org/wiki/Affine_transformation) math, the browser computes the exact relative delta matrix:

```text
M_delta = M_stream * inverse(M_initial)
```

Applying `M_delta` as a single SVG `matrix(a b c d e f)` transform onto the existing `<g>` wrapper yields `M_delta * M_initial = M_stream` mathematically. Zero DOM paths are re-tessellated, mirror handedness stays exact, and the browser compositor glides hundreds of parts across the sheet in one sub-millisecond paint pass.

### 4. Optimistic Layout-Revision Fencing

Finally, every streaming compaction session carries an optimistic layout-revision token. Clicking **Cancel** resets every temporary SVG delta transform back to identity `I` (snapping every group straight back to its starting `M_initial` pose) with zero session state mutation, and clicking **Accept** refuses to clobber a part-quantity or sheet-size edit that arrived concurrently while compaction was running.

## 4. Diagonal Scrap Cuts, Micro-Bridges, and Three Hidden Physics Traps

Dragging a cut line across a leftover steel skeleton to dice it into manageable drops, or linking two small brackets with a manual micro-bridge, feels like drawing straight lines in a vector editor. On a real CNC plasma table, a diagonal drag-line runs straight into three distinct physics traps.

### Trap 1: Diagonal Edge-Start IHS Trigonometry and the Double-Inset Bug

When you start a cut perpendicular (`90°`) to a straight sheet edge, stepping inward by `d_ihs` (say `6.0 mm`) places the ohmic touch-off cap squarely on clean steel. Enter that same plate edge at a `30°` diagonal angle `alpha`, and stepping `6.0 mm` *along the cut path* only moves `6.0 * sin(30°) = 3.0 mm` perpendicularly away from the edge! Your touch-off cap clips the bevel or mill edge, faults ohmic continuity, or plunges off the plate into empty water.

```text
Perpendicular edge start (alpha = 90 deg):
  Plate edge |---- d_ihs (6.0 mm) ----*  (probe squarely on solid steel)

Diagonal edge start (alpha = 30 deg):
  Plate edge |\
             | \  d_advance = d_ihs / sin(30 deg) = 12.0 mm along cut
             |  \
             |   *  <-- preserves full 6.0 mm perpendicular steel margin!
```

To guarantee a full perpendicular solid-steel margin `d_ihs` at acute entry angle `alpha`, the touch-off probe must advance `d_advance = d_ihs / sin(alpha)` along the cut direction (`12.0 mm` at `30°`). Below `alpha < 25°`, `1 / sin(alpha)` exceeds `2.36x` and steepens rapidly: tiny plate-edge jitter swings the touch-off coordinate wildly down the edge, making edge-starts unreliable. Below `25°`, RotaryCAM v1.1 refuses the brittle edge start and automatically downgrades to a stationary interior pierce at the stroke start point.

Here is the multi-stage trap that bites real shops: if the CAM kernel computes that exact angled touch-off coordinate, and then a controller post-processor *also* injects its own orthogonal edge-start inset on top, the torch double-advances straight into a hold-down clamp or neighboring part. In v1.1, the planned cut path carries that explicit angled touch-off coordinate as a single source of truth so post-processors across all 19 controller dialects never double-inset an angled edge start.

### Trap 2: Breakout ATHC Voltage-Lock

In [plasma cutting](https://en.wikipedia.org/wiki/Plasma_cutting), Automatic Torch Height Control (ATHC) maintains torch standoff by regulating arc voltage: longer arc means higher voltage. The split second a scrap cut exits the edge of a sheet or breaks into an empty pre-cut void, the plasma column loses conductive steel underneath its leading edge and stretches violently toward the water table.

Arc voltage spikes immediately. Without protection, a responsive ATHC reads that voltage spike as *"torch jumped way too high"* and slams the Z-axis straight down into your slats. RotaryCAM v1.1 automatically inserts a THC freeze window (`>= max(2 * kerf, 6.0 mm)`) ahead of every sheet-edge or void breakout, pairing cleanly with [active corner and small-hole THC tracking](../active-corner-and-small-hole-tracking-in-hardware-thc/) so nozzles never dive at exit boundaries.

### Trap 3: Swirl-Consistent Twin-Rail Micro-Bridging and Thick-Plate Lag

Manual drag-line micro-bridges let you chain small parts together without burning extra pierces (complementing the automated spanning-tree strategies in [Designing Daisy-Chain & Bridge Cutting Algorithms in 2D Flat Sheets](../daisy-chain-cutting-algorithms-in-2d-sheets/)). Under the hood, plasma swirl physics creates an orientation clash: mathematically, outward [parallel curve](https://en.wikipedia.org/wiki/Parallel_curve) kerf offsetting naturally runs **counter-clockwise (CCW)**, whereas right-hand plasma swirl rings spin the vortex clockwise and demand **clockwise (CW)** exterior motion to keep the square, low-bevel cut face on the finished part rather than the scrap.

When RotaryCAM synthesizes a twin-rail bridge between two parts, the outgoing rail, second contour, and parallel return rail form one continuous CW outer loop so the square cut wall stays on every finished face instead of flipping bevel sides. And on thick plate (`>= 10 mm`), where the bottom of the plasma arc trails millimeters behind the top kerf at cut speed, sharp `90°` turns at a bridge mouth allow the lagging bottom arc to sweep sideways and wash away the bridge ligament. Adding micro-fillets (`R >= 0.25 * kerf`) and corner slowdown hints at bridge junctions keeps thick-plate webs solid until you snap parts free off the table.

<details class="blog-details">
<summary>Technical Deep-Dive: Exact SVG delta matrices, angled IHS math & clean-room design</summary>

RotaryCAM's shared pure-Rust plasma physics kernel, 3 mm slat-margin tip-up solver, SSE compaction streamer, and diagonal scrap/bridge validator are **independent clean-room Rust implementations** written from scratch using standard computational-geometry, linear-algebra, and plasma-process principles.

**1. Exact 2D Affine Delta Proof (`M_delta`)**

Let `M_initial` be the 3x3 homogeneous 2D affine matrix already baked into a part's pre-rendered SVG path (encoding translation, rotation, mirror reflection `det = ±1`, and CNC `Y-up` to screen `Y-down` conversion), and let `M_stream` be the updated layout matrix emitted by the SSE compaction loop:

```text
M_delta = M_stream * inverse(M_initial)

Check combined browser compositor transform:
  M_delta * M_initial
    = (M_stream * inverse(M_initial)) * M_initial
    = M_stream * I
    = M_stream
```

Because `M_initial` is a rigid motion plus optional mirror reflection (`det = ±1`), its upper-left 2x2 submatrix is orthogonal and always invertible without numerical conditioning issues. Encoding `M_delta` into SVG's 6-value column-major `matrix(a b c d e f)` attribute updates hundreds of complex curves in one GPU compositor pass while preserving mirror handedness.

**2. Angled Edge-Start IHS Selection**

For a diagonal cut crossing a sheet edge at acute angle `alpha` with required perpendicular solid-steel margin `d_ihs`:

```text
if alpha < 25 deg:
    // 1 / sin(alpha) > 2.36x: small edge jitter shifts touch-off excessively
    downgrade to stationary interior pierce at P_start
else:
    d_advance = d_ihs / sin(alpha)
    P_probe   = P_edge + d_advance * u_cut
```

Carrying `P_probe` as an explicit touch-off coordinate in the planned toolpath prevents downstream post-processors from adding a redundant orthogonal edge inset across all 19 supported controller dialects.

</details>

## What Comes Next on the Road to v1.1

Next in the Road to v1.1 series, we step up from 2D flat sheets to full 3D STEP weldments: how RotaryCAM reads messy multi-material CAD assemblies without falling into SolidWorks' infamous `1,000 kg/m³` water trap, and why you should stop manually deleting bolts and washers before importing a customer STEP file.

Ready to cut cleaner nests with zero cloud lock-in while v1.1 finishes baking? [Download the Free Trial](../../download/thanks.html) to run RotaryCAM locally on your shop PC and see how today's interactive canvas handles your flat-sheet and rotary tube jobs.

## References

1. **Haas, A., et al. (2017).** *Bringing the Web up to Speed with WebAssembly.* Proceedings of the 38th ACM SIGPLAN Conference on Programming Language Design and Implementation (PLDI 2017). [DOI: 10.1145/3062341.3062363](https://doi.org/10.1145/3062341.3062363)
2. **Bennell, J. A., & Oliveira, J. F. (2008).** *The geometry of nesting problems: A tutorial.* European Journal of Operational Research, 184(2), 397-415. [DOI: 10.1016/j.ejor.2006.11.038](https://doi.org/10.1016/j.ejor.2006.11.038)
3. **Hypertherm (2020).** *ProNest Plasma Process Optimization Guide: Chain Cutting, Bridge Cutting, and Common-Line Techniques for Maximizing Consumable Life.* Hypertherm, Inc.
