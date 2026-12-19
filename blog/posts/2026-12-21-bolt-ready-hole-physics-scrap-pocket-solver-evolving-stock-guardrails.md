---
title: "Cutting Round Bolt Holes and Avoiding Tip-Ups: 3-Regime Hole Physics, Scrap-Pocket Lead-Ins, and Evolving-Stock Guardrails"
date: 2026-12-21
slug: bolt-ready-hole-physics-scrap-pocket-solver-evolving-stock-guardrails
description: "How RotaryCAM SmartCAM delivers round bolt-ready holes on standard air plasma using Vatti kerf offsetting, 3-regime hole physics, a scrap-pocket lead-in solver, and evolving-stock sequential guardrails."
tags: [engineering, smart-cam, plasma, kerf, vatti, bolt-holes, rust]
author: "Raphael Randschau"
image: /blog/assets/smartcam-vatti-evolving-stock-og.png
cta_kicker: "SMARTCAM HOLE PHYSICS IN ROTARYCAM v1.0"
cta_title: "Check your 1/2 in bolt holes and lead-ins before you pierce"
cta_text: "Load your plate or tube part, see every lead-in, micro-tab, and cut-order call in the 3D simulator, and post G-code offline."
---

Ask any plasma operator what separates a clean `1/4 in (6.35 mm)` structural plate from an hour of rework with a die grinder, and they will name the exact same three problems:

1. **Tapered, egg-shaped bolt holes** where a `1/2 in` bolt binds halfway through because the torch cut too fast, dove with THC unlocked, and left a divot at the exit seam.
2. **Blown-out lead-ins** that pierce too close to a finished wall, an HSS corner radius, an ERW weld seam, or right across a kerf slot that was cut ten seconds earlier.
3. **Tipped slugs and curled peninsulas** that catch the shield cap mid-sheet because the CAM software planned every feature in isolation without tracking what steel had already been cut away.

In [RotaryCAM](../../), our **SmartCAM** engine tackles all three problems as one coupled physical system on **standard air-plasma and step/dir tables** (no `$40,000+` auto-gas `O2/N2` high-definition console required): **self-intersection-free Vatti kerf offsetting**, **3-regime bolt-hole physics**, a **scrap-pocket lead-in solver with thin-gauge micro-tabs**, and **evolving-stock sequential guardrails**.

![Three-panel overview of RotaryCAM SmartCAM plasma physics: 3-regime bolt-hole control, scrap-pocket lead-in solver avoiding 6 forbidden pierce zones with anti-tip-up micro-tabs, and evolving-stock sequential guardrails tracking live kerf voids and chuck load paths.](../assets/smartcam-vatti-evolving-stock-overview.png "SmartCAM plasma cutting physics in RotaryCAM (click to zoom). Panel 1: bolt holes classify automatically into center-spot dimples, bolt-ready precision, or standard cutouts based on d/t ratio and fit intent. Panel 2: lead-ins clear 6 forbidden pierce zones with a molten-splash standoff floor and micro-tabs on tipping slugs. Panel 3: evolving-stock guardrails track kerf-inflated voids, rotary chuck load paths, and thin web ligaments as every cut progresses.")

## 1. Self-Intersection-Free Vatti Kerf Compensation

Before any lead-in or hole rule runs, the raw CAD contour has to be offset by half your calibrated plasma [kerf width](../../docs/kerf-taper-calibration-coupon.html) (`k / 2`). Naive edge-normal offsetting breaks down immediately on acute gusset corners, narrow tab slots, and tight decorative cutouts, folding edges backward into figure-eight self-intersections that cause controllers to gouge your part.

RotaryCAM performs polygon kerf offsetting using 64-bit fixed-point [Vatti clipping](https://en.wikipedia.org/wiki/Vatti_clipping_algorithm) (`Round`, `Miter`, or `Bevel` joins). Because exact integer-scaled boolean offsetting resolves every self-intersection cleanly, tight slots never fold inside-out. Standard plasma torches use a **clockwise (CW) gas swirl** (looking down the torch), which puts the squarest cut edge on the right-hand side of travel, so RotaryCAM automatically winds outer perimeters **CW** and interior holes **CCW** (and flips winding automatically if your cut chart specifies reverse-swirl consumables).

## 2. Physics-Driven 3-Regime Bolt-Hole Control

Most plasma CAM packages offer a single crude rule: *"If diameter < 25 mm, cut at 60% speed."* That ignores plate thickness, amperage, gas mix, and whether the fabricator intends to drop a clearance bolt through the hole or run a form tap through it.

RotaryCAM evaluates every hole by its diameter-to-thickness ratio (`d/t`), cutting current, and fit intent (`ClearanceBolt`, `TappedFormThread`, or `ReamedPressFit`), routing it into one of **three physical regimes** (and never locking you out: any individual hole can be explicitly overridden if you want to rough-burn a tight bore and clean it up with a carbide burr):

| Regime | Trigger Condition | What SmartCAM Emits |
| --- | --- | --- |
| **1. Center-Spot Dimple** | `d/t < 1.0` (or `d < 4.0 mm` consumable floor), form-tapped threads, or reamed/press-fit bores (`d/t < 2.5` or air plasma without drill-prep). | `CENTER DIMPLE` Compressed-air plasma leaves a `450 to 650 HV` martensitic/iron-nitride recast skin that snaps form taps instantly. SmartCAM downgrades these bores to a short, low-heat millisecond arc-peck (`15 to 30 A`, `50 to 150 ms`, warning if your power supply lacks automated amp step-down) or pneumatic plate-marker dimple so standard HSS or cobalt drills bite cleanly into virgin steel. |
| **2. Bolt-Ready Precision** | `1.0 <= d/t <= 2.5` (above the `4.0 mm` consumable floor). | `BOLT-READY` Drops feedrate smoothly down to `30%` nominal (combining `d/t` tiering with centripetal acceleration bounds), locks standard controller THCs across the bore so slowdown never triggers a dive (whereas our [10 kHz Hardware THC](../../plasma-thc.html) can stay actively enabled through small holes), pierces at hole center with a spiral (`<= 12 mm`) or semicircular tangent arc lead-in (**CCW winding** for standard CW gas swirl), and pairs a short **contour overburn** with synchronous **early arc-off** so the `10°` trailing bottom plasma jet finishes severing the slug cleanly without leaving an exit divot. |
| **3. Standard Cutout** | `d/t > 2.5` clearance holes and large pockets. | `FULL SPEED` Runs at production feedrate (clamped by lateral acceleration) with CCW hole winding, standard scrap-pocket lead-ins, and active THC (automatically locking THC if `d <= max(2.5 * t, 16.0 mm)` or speed drops below `80%`). |

### Why Overburn + Early Arc-Off Eliminates the Exit Divot

On `1/4 in (6.35 mm)` mild steel, the bottom of the plasma jet trails behind the torch nozzle by roughly `t * tan(10°) ≈ 1.12 mm (0.044 in)`. If you extinguish the arc *before* closing `360°`, you leave an uncut root tab at the bottom of the hole; if you wait until after deceleration to turn the torch off, the arc dwells and gouges an exit divot into the hole wall.

SmartCAM solves both sides together by accounting for power-supply and relay dropout latency: it programs a short **post-closure overburn** (`0.5 * d_lead`, capped at `5%` of circumference) past the tangent entry seam, then fires synchronous **early arc-off** (`M63 P1`) at `d_lead = v_cut * tau_off + t * tan(10°)` (`0.4 to 4.5 mm`, capped at `15%` circumference) *ahead of the end of that overburn*. That splits the overlap cleanly across the pre-pierced tangent entry zone: because `M63 P1` switches inside the trajectory planner without breaking constant-velocity lookahead, the gantry coasts through the final arc at full cut speed while the plasma column decays and the trailing bottom jet severs across the seam, before `M5` executes cleanup and safe Z retract. Here is what a `12.7 mm (1/2 in)` bolt hole in `1/4 in` plate (`1.6 mm` kerf, `45 A`) looks like in emitted **SimCNC Motion-Sync** G-code (LinuxCNC / RS-274NGC uses the same `M63` + coast-arc pattern with `G38.2` / `G4`; see [Tutorial 1.4: SimCNC Motion-Sync](../../docs/simcnc-motion-sync.html)):

```text
; SimCNC Motion-Sync dialect (Bolt-Ready Hole: D=12.7 mm in 6.35 mm mild steel, d/t=2.0, 60% feed)
G0 X40.000 Y25.000               ; Rapid to hole center pierce
#1091=0.6000                     ; Pierce delay (s) for m3.py
M63 P0                           ; Lock THC (Small Hole)
M3 S1                            ; m3.py: IHS touch-off (G31), assert P1 torch ON, dwell, cut height
G3 X45.550 Y25.000 I2.775 J0.000 F1440   ; Semicircular tangent arc lead-in (CCW winding)
G3 X45.485 Y24.154 I-5.550 J0.000        ; 351.2 deg bore @ 60% speed (0.85 mm before seam)
M63 P1                           ; Early arc extinguish (synchronized on next motion block)
G3 X45.485 Y25.846 I-5.485 J0.846        ; 1.70 mm coast arc across seam (0.85 mm overburn @ F1440)
M5                               ; m5.py: cleanup, re-arm THC (P0) & safe Z retract
```

![Two real air-plasma cut steel mounting tabs on a welding table showing clean, round, bolt-ready holes with zero exit divot straight off the plasma table.](../assets/bolt-ready-hole-cut-coupon.jpg "Real air-plasma cut steel tabs (1/4 in A36 mild steel, 45 A air plasma, straight off the slats; click to zoom). Combining center pierce, CCW tangent arc lead-in, speed scaling, locked THC, and contour overburn with synchronous early arc-off produces round, bolt-ready holes with zero exit divot.")

> **Cutting bolt holes with THC still ON?** Standard THCs have to be locked (`M63 P0`) on small holes so speed slowdowns do not dive the torch into the plate. Our [10 kHz Step-Interposing Hardware THC](../../plasma-thc.html) can keep active height tracking enabled right through small bolt holes and tight corners without diving. Read the full deep dive in [Keeping THC Live Through Tight Corners and Small Bolt Holes](../active-corner-and-small-hole-tracking-in-hardware-thc/) and explore the [10 kHz closed-loop verification oscilloscope](../closed-loop-verification-hardware-thc-rust-simulator-telemetry-replay/).

## 3. Scrap-Pocket Lead-In Solver, 6 Forbidden Zones & Thin-Gauge Micro-Tabs

A stationary plasma pierce throws a molten blowout crater around the pierce point. RotaryCAM computes the minimum safe pierce-to-wall standoff from first principles:

```text
d_pierce_min = max(3.5 mm, 1.5 * t, 2.0 * k)
```

Before placing any lead-in anchor, the 4-tier lead-in solver checks **6 forbidden pierce zones** across flat plate and 4-axis rotary tube stock:

1. **HSS corner radii & outer 20% flat margins** on square and rectangular tubing (clearing `r_corner + max(3.0 mm, 1.5 * k)`).
2. **Acute saddle heels and crown apexes** on coped pipe intersections.
3. **Bend-relief intact hinge zones** on cut-and-bend HSS frames.
4. **ERW longitudinal weld seam band** (`max(14.5 mm / 0.57 in, 1.5t + k)` keep-out referenced to the operator's chucked seam datum).
5. **Cosmetic show-exterior faces** flagged by the fabricator.
6. **Unfolded sheet-metal press-brake bend corridors** so a pierce crater never sits on a bend line.

If a narrow slot or pocket cannot fit a full curved lead-in without colliding with a finished wall or forbidden zone, the solver steps deterministically through four fallback tiers (relocating to a clear anchor, shrinking the lead-in down to minimum kerf clearance `max(1.5 * k, 1.5 mm)`, falling back to center-pierce or edge-start, or flagging manual pierce placement). On **thin-gauge (`14 to 18 ga`) flat-sheet** parts where small cutouts or narrow strips risk tipping up on water-table slats, SmartCAM can place **breakaway or scrap-skeleton micro-tabs** without forcing mid-wall plasma arc restarts on thick `1/4 in` plate.

## 4. Evolving-Stock Sequential Guardrails

Even a perfect lead-in becomes a crash if Cut #1 removes the steel right underneath Cut #2's pierce point, or if a rotary cutoff severs a tube from the chuck before its last bolt hole is cut.

RotaryCAM's **Evolving-Stock Sequential Guardrail** simulates the stock *in cut order as material disappears*:

- **Kerf-Inflated Void & THC Latency Halo:** Every completed cut is stored as a `k/2`-inflated kerf polygon, then surrounded by a dynamic safety buffer `max(clamp(k + 0.5 mm, 1.0 mm, 3.0 mm), v_cut * 0.08 s)` accounting for physical `80 ms` THC/ArcOK response latency. Later lead-ins automatically relocate clear of prior kerf slots and sibling parts in Pack mode.
- **Rotary Chuck-Side Load-Path Bridges:** Tracks intact structural cross-section back to the chuck on round, rectangular, and open-section beams (angle iron, C-channel) so interior cutouts always finish before any severing cut drops the part.
- **Transient Web Ligaments & Thermal Curl Protection:** Monitors narrowing steel bridges between adjacent cuts with material-specific HAZ cooling margins so thin-gauge (`14 ga` to `18 ga`) peninsulas do not curl upward into the torch nozzle mid-nest.

## Zero Cloud Dependency, Sub-Micron Preview Parity

In a dusty fab shop, you need instant recomputation across multi-part 4-axis tube and sheet nests without waiting on a cloud server, and you need the toolpath you inspect in the browser preview to match the `.nc` file you carry to the plasma table.

Because RotaryCAM compiles one shared pure-Rust SmartCAM engine to both the native desktop binary and the local browser WebAssembly preview, what you inspect on screen (every kerf offset, lead-in, bolt-hole dimple, and evolving-stock relocation) agrees with your exported G-code to the micron.

<details>
<summary>Under the hood: evolving-stock void tracking, fixed-point Vatti topology & clean-room Rust parity</summary>

RotaryCAM's SmartCAM physics engine is an **independent clean-room implementation in pure Rust** that separates exact integer boolean geometry from deterministic floating-point process recipes:

<ol>
<li>
<strong>Numeric Split (64-Bit Fixed-Point Topology + Deterministic <code>libm</code>):</strong>
Polygon kerf offsetting uses 64-bit fixed-point integer coordinates via <a href="https://en.wikipedia.org/wiki/Vatti_clipping_algorithm" target="_blank" rel="noopener noreferrer">Vatti clipping</a> to eliminate floating-point sliver polygons and inverted windings. Kinematic, hole-regime, and standoff recipes use IEEE-754 floating-point math paired with a deterministic software <code>libm</code> and ordered <code>BTreeMap</code>/<code>BTreeSet</code> collections so native <code>x86_64</code>/<code>aarch64</code> and browser <code>wasm32</code> outputs match to the micron.
</li>

<li>
<strong>Molten Blowout &amp; Evolving-Stock Void Safety Halos:</strong>
Minimum stationary pierce standoff and outside-kerf keep-out buffer are derived from effective wall thickness <code>t</code>, kerf width <code>k</code>, and cut feed <code>v_cut</code> (mm/s):
<pre><code>d_pierce_min = max(3.5 mm, 1.5 * t, 2.0 * k)
halo_lateral = clamp(1.0 * k + 0.5 mm, 1.0 mm, 3.0 mm)
void_buffer  = max(halo_lateral, v_cut * 0.08 s)</code></pre>
The spatial void map stores already <code>k/2</code>-inflated kerf polygons and adds <code>void_buffer</code> outside the kerf boundary.
</li>

<li>
<strong>Bolt-Ready Speed, THC Lock &amp; Early Arc-Off:</strong>
For small circular holes, <code>d/t</code> tiering and centripetal acceleration bounds smoothly scale feedrate down to <code>0.30x</code> nominal; for standard controller THCs, SmartCAM locks THC across every Regime 2 hole and on standard holes whenever diameter <code>&lt;= max(2.5 * t, 16.0 mm)</code> or speed scale <code>&lt; 0.80</code> (while our 10 kHz Hardware THC supports active hole-mode tracking with live curvature detection and downward dive clamping). With cut speed <code>v_cut</code> in <code>mm/s</code>, early arc-off lead combines electrical relay/power-supply decay travel <code>v_cut * (15 + 0.20 * amps) / 1000</code> plus bottom thermal arc drag <code>t * tan(10 deg)</code> (clamped to <code>[0.4 mm, 4.5 mm]</code> and <code>&lt;= 15%</code> circumference), firing synchronized <code>M63</code> ahead of the end of the <code>min(0.5 * d_lead, 5% circumference)</code> post-closure overburn so the gantry coasts through arc decay across the pre-pierced entry seam at full cut speed.
</li>

<li>
<strong>Periodic 1D Interval Union for Rotary Load Paths:</strong>
On closed and open rotary profiles, the evolving-stock guardrail tracks severed angular/perimeter intervals via an exact <code>O(m log m)</code> periodic 1D interval union on <code>[0, P)</code> so seam-straddling cutouts are never double-counted and chuck-side load-path bridges remain strictly intact until final part-off.
</li>
</ol>

</details>

## References

1. Vatti, B. R. (1992). *A generic solution to polygon clipping*. Communications of the ACM, 35(7), 56-63.
2. ISO 9013:2017. *Thermal cutting: Classification of thermal cuts, geometrical product specification and quality tolerances*.
3. AWS C5.2:2001. *Recommended Practices for Plasma Arc Cutting and Gouging*. American Welding Society.
4. ASTM A500 / AISC Design Guide 24. *Hollow Structural Section Connections* (cold-formed HSS corner radius and weld-seam metallurgy).
5. Nemchinsky, V. A., & Severance, W. S. (2006). *What we know and what we do not know about plasma arc cutting*. Journal of Physics D: Applied Physics, 39(22), R423-R438.
