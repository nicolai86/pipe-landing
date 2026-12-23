---
title: "OpenCASCADE 8.0.2, O(1) BRepGraph Ingestion, and Chuck-Safe AP242 Datum Hints"
date: 2027-03-17
slug: step-occt8-brepgraph-and-pmi
description: "How RotaryCAM v1.3 upgrades to OpenCASCADE 8.0.2 with O(1) BRepGraph edge incidence, Archive v9 edge topology, deterministic worker threads, and chuck-safe AP242 Datum A/B/C hints."
tags: [v1.3, rotary, cad, pmi, plasma-physics]
author: "Raphael Randschau"
image: /blog/assets/step-occt8-brepgraph-and-pmi-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Faster STEP Imports and Chuck-Safe Datum Hints"
cta_text: "Test RotaryCAM offline on your own STEP weldments with faster multi-core imports, safer bearing-bore tolerances, and repeatable G-code."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Drop a 120-part structural weldment from SolidWorks or Inventor into a CAM workstation, and two headaches hit before the torch fires. First, large assemblies with dozens of `100 x 100 x 6 mm` structural tubes and `12 mm` gusset plates stall the shop PC while the CAD kernel tessellates solids and extracts face-edge topology across thousands of edges. Second, modern STEP AP242 exports carry Datum A, B, and C callouts plus `50 mm H7` bearing-bore tolerances straight from the print. Blindly letting CAD datum order dictate a rotary plasma cut plan is a fast way to drive a torch into the 3-jaw chuck keep-out zone or pierce directly onto a tube's hard longitudinal ERW weld seam.

In RotaryCAM v1.3, we tackled both sides of the STEP ingestion pipeline. Under the hood, the isolated CAD worker moves to OpenCASCADE 8.0.2 with constant-time `BRepGraph` edge-incidence extraction, lossless Archive v9 edge topology, and bit-identical multi-thread scaling. On the shop floor, operators get opt-in AP242 Datum A/B/C advisory hints and unit-validated tolerance gating that inform the cut plan without ever overriding chuck safety or seam rules.

![Three-panel engineering diagram showing OpenCASCADE 8.0.2 O(1) BRepGraph face-edge adjacency extraction, lossless Archive v9 signed dihedral and seam edge topology with deterministic worker threads, and subordinate AP242 Datum A/B/C advisory hints respecting chuck keep-out and ERW weld seams.](../assets/step-occt8-brepgraph-and-pmi-overview.png "How RotaryCAM v1.3 speeds up multi-body STEP imports while keeping AP242 datum hints subordinate to shop-floor physics (click to zoom)")

## 1. Constant-Time Edge Incidence with OpenCASCADE 8.0.2 `BRepGraph`

To recognize tube miters, bend lines, interior cutouts, and wall thicknesses on a multi-body STEP assembly, a CAM engine has to answer one question thousands of times: which faces meet along this edge, and how do they meet?

A typical 120-part structural weldment easily spans 3,000 to 6,000 edges. In v1.3, RotaryCAM upgrades its process-isolated CAD worker to OpenCASCADE 8.0.2 and uses `BRepGraph` (`TopoView`, `ShapesView`, and `BRepGraph_Tool::Edge::IsSeamOnFace`, with an OpenCASCADE 7.x `TopExp::MapShapesAndAncestors` fallback) to extract additive `O(1)` per-edge incidence alongside the existing face-graph builder. Instead of running extra ancestor-map traversals for each new edge attribute, every edge's adjacent face count, seam status, and signed dihedral angle is resolved in a single direct graph lookup. Paired with multi-core worker scaling across a 4- to 8-core shop workstation, heavy weldments move into nesting faster while keeping cached session load overhead within `max(5.0%, 10.0 ms)` of v1.2.

Upgrading a CAD kernel inside a CAM stack carries a quiet trap. A small shift in surface derivative evaluation or face orientation parity can silently flip inward bore normals, skew dihedral angles, or break pretrained B-Rep feature recognition (FOVNet).

We guarded against kernel drift in two places:

1. **No-throw `EvalD1` compatibility shim:** OpenCASCADE 8.0.2 introduces a two-argument `(u, v)` POD-returning `Geom_Surface::EvalD1(u, v)` evaluator. RotaryCAM wraps `EvalD1(u, v)` in a `noexcept` `try/catch` and finiteness check paired with 1-argument `BRep_Tool::Surface(face)` and exact `TopAbs_REVERSED ^ loc.IsNegative()` normal parity (`dot > 0.999`). Degenerate UV boundaries cleanly report a safe failure result instead of aborting imports or flipping normals on mirrored subassemblies with negative transforms.
2. **Bit-identical legacy graph features:** Legacy unsigned dihedral dot products, bend angles, and convexity classifications remain bit-identical (`<= 1e-5` parity) against our B-Rep and FOVNet verification suites.

```text
STEP AP242 Assembly
  |
  v
Isolated OCCT 8.0.2 CAD Worker (memory-capped subprocess)
  |-- Safe 2-arg EvalD1(u, v) shim + parity-safe surface normals
  |-- BRepGraph O(1) edge incidence (TopoView / ShapesView) alongside FaceGraph
  '-- Deterministic TopExp slot indexing -> Archive v9 payload (canonical SHA-256)
  |
  v
Pure-Rust Topology + FOVNet + Smart CAM + Runtime Safety Audits
```

## 2. Lossless Archive v9 Edge Topology Without Invalidating Caches

Unsigned dihedral angles tell you how sharp a corner is, not whether it bends inward or outward. Downstream sheet-metal unfolding, miter bevel planning, and non-manifold CAD repair need richer per-edge topology straight from the CAD kernel.

RotaryCAM v1.3 bumps its binary handoff format from Archive v8 to Archive v9 and adds three per-edge properties, unpacked from compact C-ABI bridge fields (`f64` with `NaN` sentinel, `u16`, and `u8`) into typed Rust edge records (`Option<f64>`, `u16`, and `bool`):

| Edge Property | Rust / C-ABI Type | Shop-Floor and Planner Value | v8 Cache Default |
| :--- | :--- | :--- | :--- |
| **Signed dihedral angle** | `Option<f64>` / `f64` | Exact concave vs. convex bend sign for sheet unfolding and miter prep | `None` |
| **Manifold degree** | `u16` / `u16` | Unique adjacent face count; flags non-manifold T-junctions in messy CAD | `2` |
| **Seam edge flag** | `bool` / `u8` | Explicit cylindrical and conical UV seam flag for rotary bore/tube extraction | `false` |

Because v1.3 ships with a lossless Archive v8 compatibility loader, existing shop session caches on disk keep opening cleanly after you upgrade with zero forced re-imports.

> **Tired of waiting on sluggish 100-part STEP imports or guessing whether an imported bearing bore kept its tolerance?** Load your own SolidWorks, Inventor, or Fusion 360 STEP AP242 assemblies in RotaryCAM offline and inspect the exact cut plan before burning a single stick of tube. [Download the Free Trial](../../download/thanks.html)

## 3. Deterministic Multi-Thread Scaling (`ROTARY_OCCT_THREADS`)

Not every PC in a fabrication shop looks the same. The office CAD station might have 16 cores, while the table PC has 4 cores and also drives the motion controller. Parallel OCCT tessellation speeds up heavy weldment imports, but naive multi-threading lets faces and edges finish in different orders depending on thread scheduling. If face IDs shuffle between runs, cached nests, feature overrides, and regression diffs drift.

RotaryCAM v1.3 adds an **OCCT STEP Worker Threads** setting (`0` for auto CPU detection or `1` to `64`) under STEP CAD Ingestion and OCCT Performance in Preferences. To keep output deterministic across thread counts, solids, faces, and edges are mapped once on the main thread in deterministic `TopExp` order (with single-threaded `BRepGraph` shape indexing) into fixed pre-allocated output slots. Worker threads write directly into their assigned slots, while per-edge incident face lists and PMI annotations are sorted deterministically.

Running the exact same multi-body assembly at `ROTARY_OCCT_THREADS=1` versus `ROTARY_OCCT_THREADS=4` produces a bit-identical Archive v9 SHA-256 hash. You can cap CPU usage on a busy table PC without changing a single toolpath coordinate, lead-in, or stick nest.

## 4. AP242 Datum A/B/C Hints That Bow to Shop-Floor Physics

A CNC machinist and a rotary plasma operator read the same blueprint differently. On a 3-axis mill, you probe Datum A to set `G54` work offsets and machine every subsequent feature relative to it. On a 4-axis rotary plasma cutter, physical workholding and tube metallurgy always come first:

- **Chuck keep-out zones:** If Datum A sits near the clamped end of a `6 m` tube, the torch still cannot enter the chuck jaw envelope.
- **ERW weld seam avoidance:** Piercing directly onto the hardened longitudinal weld bead of structural square or round tubing causes erratic arc voltage, heavy dross, and premature nozzle wear.
- **Stick-pack nesting:** Part orientation along the bar is governed by cutoff sequencing and shared miter savings, not mill-setup datum labels.

In v1.3, operators can turn on **AP242 Datum A/B/C Advisory Hints** in Smart CAM (and save their preferred default in Preferences). When enabled, RotaryCAM surfaces subordinate Datum A, B, and C advisory entries on session detail and MCP responses alongside the feature PMI datum chips in Smart CAM. Those hints help programmers see which features the print treats as primary inspection datums without ever overriding chuck keep-out zones, ERW seam avoidance, or stick nesting.

### Unit-Validated H7 Bearing Bore Gating

AP242 tolerance gating also protects against broken CAD unit exports. Suppose a structural frame has a `50.0 mm H7` (`+0.025 / -0.000 mm`) bearing housing that needs to be center-spot dimpled for post-weld line boring instead of plasma-cut to final size. Before Smart CAM downgrades a bore based on PMI tolerance data, Stage 3 Smart CAM cross-checks the nominal PMI dimension (`S_nom`) against the measured 3D B-Rep bore diameter (`S_geom`):

```text
Unit validation guard:   0.5 <= (S_nom / S_geom) <= 2.0

Valid metric STEP:       S_nom = 50.0 mm,  S_geom = 50.0 mm  -> ratio = 1.000 (PASS -> center-spot dimple)
Broken inch PMI export:  S_nom = 1.9685,   S_geom = 50.0 mm  -> ratio = 0.039 (FAIL -> block false gating)
```

If an upstream CAD exporter writes an inch nominal against millimeter geometry, the `0.5x` to `2.0x` guard rejects the corrupted PMI value instead of silently applying the wrong recipe to your cut file.

## 5. Pre-Export Safety Audits, Shop Defaults, and Automation

Before G-code leaves the workstation, two runtime safety invariants audit every compiled program and raise a diagnostic alert in the About badge and IR trace if anything slips out of spec:

- **PMI unit-validation audit:** Flags a diagnostic error if unvalidated PMI ever drove a Smart CAM recipe downgrade or promotion.
- **Datum subordination audit:** Verifies that advisory Datum A/B/C hints never overrode chuck keep-out zones or ERW weld seam avoidance.

Day-to-day setup stays fast across both the UI and scripted shop pipelines:

- **3-dot (`⋮`) shop defaults:** Save your preferred **AP242 Datum A/B/C Advisory Hints** default and **OCCT STEP Worker Threads** cap once, and carry them across every new job.
- **Parametric Timeline undo/redo:** Toggling AP242 Datum A/B/C Advisory Hints inside a Smart CAM session is captured in the Parametric Timeline so you can step backward and forward cleanly.
- **Full `rotarycam-mcp` parity:** Automated scripts and AI assistants can inspect the active OpenCASCADE version, ingestion diagnostics, and subordinate datum advisories directly through `analyze_step` and `get_process`.

## Test RotaryCAM on Your Own STEP and DXF Files

Whether you program 100-part structural weldments or tight-tolerance bearing frames on a rotary plasma table, you can test OpenCASCADE 8.0.2 ingestion, AP242 tolerance gating, and chuck-safe Datum A/B/C hints offline on your own CAD files before cutting live metal. Load a STEP or DXF assembly and inspect the compiled G-code on your machine profile. [Download the Free Trial](../../download/thanks.html)
