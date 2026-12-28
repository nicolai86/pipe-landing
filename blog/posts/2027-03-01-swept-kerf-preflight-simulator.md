---
title: "Catch Kerf Gouges and Bad G-Code Before You Strike an Arc"
date: 2027-03-01
slug: swept-kerf-preflight-simulator
description: "RotaryCAM v1.3 embeds our swept-kerf differential evaluator and independent RS274 shadow validator into single-part compiles and the 3D Simulator."
tags: [v1.3, plasma-physics, post-processors, rotary, thc]
author: "Raphael Randschau"
image: /blog/assets/swept-kerf-preflight-simulator-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Verify Every Kerf Before You Strike an Arc"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts and inspect live 3D swept-kerf and RS274 verification."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Every fabricator knows the sinking sound of a bad pierce on expensive steel. You load a fresh sheet of 1/2" A36 plate or chuck up a 20-foot stick of 4"x4"x1/4" HSS tube, press Cycle Start, and thirty seconds later watch the torch lead in from the wrong side of a bolt hole. A 1.8 mm plasma kerf chews straight into the finished flange. By the time you hit E-Stop, you have burned $180 of material and lost forty-five minutes recutting and grinding.

Standard CAM backplotters rarely catch this. They draw a thin centerline along the programmed toolpath and assume the post-processor behaved itself. A centerline preview hides the physical width of metal your plasma arc or fiber laser removes, misses flipped G2/G3 arc chirality from custom post edits, and never checks whether the controller's modal state is safe when the torch fires.

In RotaryCAM v1.3, our pre-flight verification engine runs directly inside the compile pipeline and the 3D Simulator. Before a `.nc` file ever touches a USB drive, RotaryCAM validates every RS274 modal block, reconstructs the physical swept kerf from the emitted G-code on single-part compiles, and places fault markers directly onto the 3D stock mesh.

![Three-panel engineering diagram showing compiled G-code flowing through RS274 shadow validation and swept-kerf differential evaluation into 3D simulator gouge markers, the 3-mode Backplot Lens, and the Shop Traveler PDF certificate layout](../assets/swept-kerf-preflight-simulator-overview.png "As-cut swept-kerf and RS274 pre-flight verification pipeline (click to zoom)")

## 1. Why Centerline Backplotters Miss Real Shop-Floor Scrap

Most CAM simulators cheat by rendering the planner's internal metadata. If the planner *thinks* it offset a contour to the outside, the preview looks clean even when the post-processor inverts an arc, drops a sign on a rotary `A`-axis move, or leaks a modal feedrate from the previous cut. Reading 3,000+ lines of raw G-code at the CNC console is not realistic either.

In v1.3, RotaryCAM treats the emitted `.nc` file as untrusted output. It runs a staged verification pipeline that traces the compiled program and combines three layers of checks:

1. **Independent RS274 shadow validation:** Replays the raw `.nc` text through a dialect-aware modal state machine (in parallel with hashing the `.nc` payload) to catch illegal transitions, missing arc-off sequences, or controller syntax faults, while tracing the exact torch-on trajectory.
2. **Swept-kerf differential evaluation (single-part compiles):** Feeds the traced torch-on trajectory into the swept-kerf evaluator, sweeping the physical kerf width and comparing removed metal against CAD intent across `Flat` plate, round pipe and closed HSS tube (`Cylinder`), open channel/angle (`OpenStrip`), and `IBeam` stock. Nested flat-sheet and rotary-stick packs (`pack_mode == true`) currently skip swept-kerf evaluation and report an advisory status until pack-level piece jobs are wired.
3. **4-axis spatial safety aggregation:** Merges the RS274 and swept-kerf findings with chuck collision and travel-limit checks into a single report.

```text
Compiled .nc + Stock CAD Geometry
   |
   +--> [1] RS274 Shadow Validator (modal leaks, syntax errors) + SHA-256 hash
   |       |
   |       v (traced torch-on trajectory, single-part compiles)
   |    [2] Swept-Kerf Evaluator   (gouges, uncut bridges, drift)
   |
   +--> [3] Spatial Safety Check   (chuck collisions, travel limits)
   |
   v
PreflightVerificationReport (Status + Line # + SHA-256)
   |
   +--> 3D Simulator (3D fault pins, slider ticks, drawer, Backplot Lens)
   +--> MCP Tool (verify_gcode_preflight automated checks)
```

## 2. Swept-Kerf Physics and Clear Status Signals

A useful verifier has to catch real defects without crying wolf on intentional fabrication features. If a checker flags every scribe line as a failure, operators will turn it off on day one.

Our swept-kerf evaluator checks the stock surface on single-part compiles and classifies geometric discrepancies into three finding types:

- **Part Gouge (`SWEPT_KERF_PART_GOUGE`):** The swept kerf crosses into the finished part boundary, catching inverted kerf sides, inward lead-ins, and oversized corner loops on tight notches.
- **Missing Cut Residual (`SWEPT_KERF_MISSING_CUT_RESIDUAL`):** A separation contour stopped short or went uncut, leaving the part attached to the skeleton by an unintended steel bridge.
- **Dimensional Drift (`SWEPT_KERF_DIMENSIONAL_DRIFT`):** The net cut edge deviates beyond tolerance from the CAD profile due to chordal errors or wrong kerf compensation.

In the live single-part pre-flight bridge, layout `Scribe` features are exempted automatically. While the underlying `swept_diff` kernel also supports exemptions for break-off tabs, zero-bevel cuts, early-torch-out, and common-line shared cuts when full piece metadata is supplied, wiring tab, center-spot drill, disabled-feature, and multi-piece pack metadata into the live compile bridge is next on the v1.3 roadmap.

Every compile produces one of four statuses (serialized on the wire in `snake_case`) and renders a status badge (`PRE-FLIGHT CERTIFIED`, `PRE-FLIGHT WARNING (N)`, `PRE-FLIGHT GOUGE (N)`, or `PRE-FLIGHT RS274 (N)`) in the **3D Simulator toolbar**:

| Pre-Flight Status | Shop-Floor Meaning |
| :--- | :--- |
| `CertifiedPass` (`certified_pass`) | Swept kerf matches CAD on a single-part compile, RS274 modal state is clean, and spatial limits are clear. Ready to cut. |
| `AdvisoryWarning` (`advisory_warning`) | No part gouge or illegal G-code, but an advisory check deserves a quick look: an uncut bridge (`SWEPT_KERF_MISSING_CUT_RESIDUAL`), a spatial clearance note, or a nested pack compile where swept-kerf evaluation is skipped. |
| `BlockedGouge` (`blocked_gouge`) | Swept kerf gouges a good part (`SWEPT_KERF_PART_GOUGE`) or shows `HIGH`/`CRITICAL` dimensional drift (`SWEPT_KERF_DIMENSIONAL_DRIFT`). |
| `BlockedRs274` (`blocked_rs274`) | Independent RS274 validator caught a controller syntax or modal state error in the `.nc` file. |

> **Stop discovering bad lead-ins on 1/2" plate.** RotaryCAM runs offline on your shop PC and lets you verify real parts before you burn a single consumable. [Download the Free Trial](../../download/thanks.html) and test your own STEP or DXF files today.

## 3. Jump Straight From Fault Marker to G-Code Line

Knowing *that* a file has a gouge is only half the job. Fixing it fast requires seeing *where* it happens in 3D space and *which* line of G-code caused it.

In the v1.3 3D Simulator, pre-flight findings tie directly into the playback timeline and the 3D scene:

- **Timeline fault ticks:** Red and amber markers appear along the simulator progress slider so you know immediately whether a fault hits an early interior hole or a late sever cut.
- **3D stock pins:** Gouge and uncut-bridge pins mount directly onto the 3D stock mesh at the midpoint of the offending G-code segment matching `line_num`, while 4-axis spatial-safety collision findings place pins at their exact 3D contact coordinates.
- **One-click jump-to-line:** Click the Pre-Flight badge in the 3D Simulator toolbar to open the Pre-Flight drawer, then click any finding row or any timeline fault tick. The simulator scrubs to that timestamp, positions the torch over the fault, and highlights the exact G-code line.

Alongside fault markers, the 3D Simulator adds a **3-mode Backplot Lens** driven directly by parsed G-code segments:

| Backplot Lens | What You See in 3D | Why It Matters |
| :--- | :--- | :--- |
| **Cut Type** | Rapid moves, start/end cuts, interior features, and scribe passes in the simulator's default trail palette. | Sanity-check cut order, feature sequence, and rapid moves fast. |
| **THC Lock / Void** | All THC-locked cut segments (corner slowdowns, pierce ramps, small holes, and void crossings) versus THC-active cuts and non-cut rapid moves. | Spot missing THC locks before your torch dives into a crossed kerf or tight corner. |
| **Feed Slowdown** | Programmed feedrate bands across corners, small holes, and rotary blends. | Verify tight holes and 4-axis transitions actually slow down for square edges. |

## 4. Pure-Rust Verification: Native Engine, WASM FFI, and MCP

A verifier that takes five seconds to run gets skipped when a customer is waiting at the counter. Because both the swept-kerf kernel and the RS274 shadow validator are pure Rust with zero heavy runtime dependencies, we compile the exact same verification logic into our native engine and our `rotary-cam-wasm` WebAssembly module.

Here is where the runtime architecture stands today:

- **Native single-part compiles:** Live RS274 shadow validation, swept-kerf evaluation, and spatial safety aggregation run automatically on every single-part compile (`pack_mode == false`), with a v1.3 design target of under 15 ms per part (formal benchmark gating is upcoming). Nested flat-sheet and rotary-stick packs currently run RS274 shadow validation and spatial safety checks (`advisory_warning`) while multi-piece pack swept-kerf jobs are being wired.
- **Browser WASM FFI and Post Editor:** `rotary-cam-wasm` already compiles and exports the pure-Rust RS274 and swept-kerf kernels (`wasm_validate_rs274_shadow` and `wasm_eval_swept_kerf_json`) for browser FFI use, with a design target of under 40 ms once wired into frontend JS. Because custom Post Editor scripts run Lua 5.4 natively, Post Editor validation and preview currently execute locally through the native backend (`POST /api/post-processors/validate`).
- **MCP parity:** The same native verification engine powers our `verify_gcode_preflight` MCP tool, so automated quoting or batch workflows can run the same RS274 and swept-kerf checks programmatically.

## 5. Shop Traveler PDF Stamps and Preference Controls

On a busy floor with two shifts and multiple operators, the hardest question at the plasma table is often the simplest one: *"Did someone actually check this file, or is this an old draft from yesterday?"*

Our Shop Traveler PDF renderer already implements the **`PRE-FLIGHT CERTIFIED: SWEPT-KERF + RS274 PASS`** stamp and SHA-256 certificate hash prefix layout for Page 1 and the G-Code File Index. Wiring live single-part and pack pre-flight reports into the standalone Shop Traveler and Whole-BOM Batch Export PDF pipelines is the next milestone so operators can match the printed traveler in their hand to the `.nc` file on the USB stick in seconds.

In the 3D Simulator toolbar, you can already save your preferred default **Backplot Lens** (`Cut Type`, `THC Lock / Void`, or `Feed Slowdown`) via its `⋮` menu (`default_sim_backplot_lens`). The backend preference schema also reserves shop-policy toggles (`default_enable_preflight_verifier` and `default_preflight_block_export_on_gouge`) for upcoming Settings UI controls and optional export gating, while live exports currently report pre-flight status without hard-blocking G-code downloads.

## Try RotaryCAM on Your Own Parts

You do not have to wait for a scrapped sheet of plate to see what real geometry verification looks like. RotaryCAM runs completely offline on macOS, Windows, and Linux with no cloud lock-in, and handles both flat-sheet DXF/STEP nests and 4-axis rotary tube coping from the same workspace.

<div class="blog-inline-cta" role="region" aria-label="Simulate an HSS4x4x1/4 trailer hitch receiver crossbeam in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Scrub an HSS4x4x1/4 trailer hitch crossbeam in the live 3D and 1D Stick simulator</strong>
    <span class="blog-inline-cta-text">Click any line in the compiled G-code pane to highlight its 20-degree miter, receiver cutout, or pin hole on the 3D tube, switch to 1D Stick to scrub the torch path, and inspect live diagnostics with zero install.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=bVBNb4MwDL3nV1iatNNEKQXWTsp99_4CEwxEDUmUmI3--5l1H520i2W_9_z07Ad4PZ_rtV73uxo4oXWUYLJsJkhkyL7JaFLIuSOcX6AqexphtkwpP_0qupAIHiFaD1NwlNXiLWewXs1oJusJsp2NNyqmYChniA7zjMKKkUUHeGiVmRZzAUcDw4UohoV1LQ4qcxD8LqYjD80XhYnNwrdEgH50pD8zKvL9_4SgYr1lZxjQkB5S8Ayrrp4l_lWXUt91VbRVs53z0yVdFlujtgtvmxzi373eom52RxF1wckD7lQnob2IwV-lxO3D-tAKOOIo0Yrv9dNuL6j6AA" class="blog-cta-primary blog-inline-cta-btn">Open HSS4x4x1/4 Hitch Beam in Live Editor</a>
  </div>
</div>

[Download the Free Trial](../../download/thanks.html) and run your own STEP or DXF parts through the 3D Simulator to inspect your cut order, kerf compensation, and G-code before you ever strike an arc.
