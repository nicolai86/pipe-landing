# Blog Post Ideas: Faster Multi-Part STEP Assembly Imports and Datum Hints (`v1.3` #11)

> **Target Audiences:** CAM/CAD engineers, CNC plasma and laser programmers, structural weldment fabricators, and SolidWorks / Inventor / Fusion 360 users.
> **Core Engineering Narrative:** Upgrading the geometry kernel to OpenCASCADE 8.0.2 with constant-time face-adjacency tables (`BRepGraphInc`), lossless Archive v9 edge topology, deterministic multi-thread scaling, and opt-in AP242 Datum A/B/C shop hints that never override physical chuck keep-out zones or tube weld seams.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Why Datum Callouts on a Blueprint Should Inform Your Cut Plan, Not Override Your Chuck or Weld Seam"

### Hook
Modern engineering prints exported as STEP AP242 files often carry Datum A, Datum B, and Datum C callouts right on the tube faces and bearing housings. Blindly following CAD datum order on a rotary plasma cutter is a fast way to crash a torch into the chuck jaws or pierce directly on a structural tube's ERW weld bead.

### Key Points
- **What Datum A/B/C means to a fabricator vs. a machinist:** A mill operator probes Datum A to set work offsets. On a rotary plasma table, physical workholding (chuck dead zones, steady-rest rollers) and material metallurgy (longitudinal ERW weld seam avoidance) are hard physics constraints that always win.
- **Opt-in subordinate advisory hints:** When enabled in Smart CAM (`AP242 Datum A/B/C Advisory Hints`) or saved as a shop default, RotaryCAM surfaces Datum A/B/C references on validated bores and solid frames so operators see which faces the print treats as primary datums without letting datum sequence override chuck safety or seam rules.
- **Respecting tight H7 bearing bores and unit mismatches:** Validated AP242 tolerances still cross-check nominal PMI dimensions against the actual 3D bore diameter (`0.5x` to `2.0x` guard) before downgrading a tight housing to a center-spot dimple or gated drill-prep.
- **Tuning import speed on shop workstations:** Setting `OCCT STEP Worker Threads` (`0` for auto CPU detection, or `1` to `64`) lets shops cap CPU usage during heavy 100-part weldment imports without ever changing the resulting toolpath or nest.

### Visual / Demo Assets
- Smart CAM drawer screenshot showing `Respect CAD PMI tolerances` and `AP242 Datum A/B/C Advisory Hints` with 3-dot user default controls.
- Preferences modal screenshot showing `OCCT STEP Worker Threads` (`0` to `64`) under STEP CAD Ingestion & OCCT Performance.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Upgrading a Production CAD Pipeline to OpenCASCADE 8.0.2 Without Breaking Downstream Neural Features"

### Hook
Upgrading an OpenCASCADE kernel across a multi-language C++ / Rust / Go CAM stack is easy to underestimate. A subtle change in surface derivative evaluation (`Geom_Surface::EvalD1`) or face orientation parity (`TopAbs_REVERSED ^ loc.IsNegative()`) can silently shift dihedral angles, invert inward bore normals, or break pretrained B-Rep GNN equivalence.

### Key Points
- **Constant-time face-edge incidence with `BRepGraphInc`:** Replacing repeated `TopExp::MapShapesAndAncestors` traversals with OCCT 8.0.2 `BRepGraphInc` (`TopoView` / `RefsView`) incidence lookups speeds up multi-body STEP adjacency extraction while keeping legacy unsigned `dihedral_dot`, `dihedral_angle_deg`, and `convexity` bit-identical (`<= 1e-5` parity with Python OCP / FOVNet).
- **Exception-free `EvalD1` compatibility shim:** Wrapping OCCT 8.0.2's single-argument POD `Geom_Surface::EvalD1` behind `OCCTCompat.hpp` avoids C++ exception overhead on degenerate UV boundaries while preserving exact `TopAbs_REVERSED ^ loc.IsNegative()` normal signs (`dot > 0.999`).
- **Additive Archive v9 edge topology (`v8_compat` lossless migration):** Adding `signed_dihedral_rad`, `manifold_degree`, and `is_seam_edge` to edge records in Archive v9 gives downstream sheet-unfold and miter planners exact concave/convex sign and non-manifold counts without invalidating existing v8 session caches.
- **Bit-identical determinism across worker thread counts:** Running parallel OCCT tessellation and extraction with `ROTARY_OCCT_THREADS=1` vs. `4` produces identical canonical SHA-256 Archive v9 payloads by sorting shape/face/edge indices deterministically before serialization.

### Visual / Demo Assets
- Architecture diagram showing `OCCTCompat.hpp` + `STEPBridgeBRepGraph` feeding Archive v9 into pure-Rust topology, FOVNet, and Smart CAM invariants.
- Terminal benchmark comparison of multi-body STEP face-adjacency traversal and `ROTARY_OCCT_THREADS=1` vs. `4` SHA-256 determinism verification.
