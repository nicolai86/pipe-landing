---
title: "How to Build a STEP Topology Engine in Rust (Without Letting C++ Crash Your CAM)"
slug: "building-a-step-topology-engine-in-rust"
date: 2026-12-22
author: "Raphael Randschau"
description: "How RotaryCAM isolates OpenCASCADE behind a memory-capped subprocess firewall, recovers exact elementary analytic surfaces from dirty NURBS faces in zero-allocation pure Rust, and builds deterministic multi-solid weldment assembly graphs."
tags: ["rust", "step", "b-rep", "topology", "cad", "architecture"]
image: /blog/assets/step-topology-engine-og.png
read_time_min: 7
cta_kicker: "CRASH-ISOLATED STEP IMPORT IN v1.0"
cta_title: "Throw your worst customer STEP file at it"
cta_text: "Load a messy multi-solid weldment, inspect exact holes and cut loops in 3D, and post tube and plate G-code offline."
---

Drop a 40-part customer [STEP](https://en.wikipedia.org/wiki/ISO_10303-21) weldment from SolidWorks, Inventor, or Rhino into a CNC plasma CAM package and you immediately collide with three ugly realities of real-world CAD files:

1. **Legacy C++ CAD kernels are hostile neighbors:** They carry global mutable state, throw C++ exceptions across FFI boundaries, and can segfault or burn gigabytes of RAM on a single malformed customer export.
2. **Real STEP files lie about their surface types:** After a sweep, offset, or Boolean split, CAD packages routinely export dead-flat plates, round pipe walls, `45 deg` bevel cones, and mandrel-bent elbows as opaque [NURBS](https://en.wikipedia.org/wiki/Non-uniform_rational_B-spline) (`Geom_BSplineSurface`) patches.
3. **A triangle mesh is not enough for CNC plasma:** Drawing a part on screen only requires triangles. Generating shop-ready 4-axis rotary and flat-sheet G-code requires exact [boundary representation (B-Rep)](https://en.wikipedia.org/wiki/Boundary_representation) topology: outer vs. inner wall separation, exact hole diameters, closed 3D cut loops, and a multi-solid assembly contact graph.

Here is how we built RotaryCAM's STEP topology engine in Rust so that a corrupt customer file can never take down the app, dirty NURBS patches snap back into exact elementary analytic surfaces (planes, circular cylinders, right circular cones, and ring tori), and the entire downstream CAM engine compiles cleanly to both native desktop binaries and WebAssembly with zero C++ dependencies.

![Three-panel architecture diagram showing the out-of-process STEP firewall, dirty NURBS-to-analytic surface fitting, and world-space B-Rep plus multi-solid assembly contact discovery](../assets/step-topology-engine-overview.png "RotaryCAM's STEP topology pipeline (click to zoom): OpenCASCADE stays behind a memory-capped subprocess firewall while all canonical surface fitting, wire stitching, and weldment joint discovery run in deterministic, WASM-pure Rust.")

## 1. The Out-of-Process CAD Firewall

Every industrial STEP importer eventually runs into [OpenCASCADE](https://en.wikipedia.org/wiki/Open_Cascade_Technology) (OCCT) for parsing ISO 10303-21 (AP203 / AP214 / AP242) entity graphs and XCAF assembly trees. Linking OCCT directly into your live desktop application, however, is a reliability trap: global `XCAFApp_Application` and `Interface_Static` state is not thread-safe, and a single pathological NURBS trim loop in a customer's `.stp` file can trigger a segmentation fault or an unbounded memory spike that wipes out the operator's open session.

Instead of trusting C++ inside our main process, RotaryCAM runs OCCT strictly behind a **process, signal, and allocator firewall**:

- **Isolated worker subprocess:** Every STEP import spawns a dedicated short-lived extractor subprocess with `Stdio::null()` for stdin/stdout. A background reader thread continuously drains `stderr` into a bounded `256 KiB` buffer so chatty C++ diagnostics can never cause an OS pipe deadlock.
- **Wall-clock watchdog + `2 GiB` physical RSS cap:** The Rust parent supervisor polls the child every `10 ms` using OS-native physical RSS APIs (`proc_pid_rusage` on macOS, `/proc/<pid>/statm` on Linux, `K32GetProcessMemoryInfo` on Windows), enforcing both a hard wall-clock timeout and a `2 GiB` physical RSS cap (never `RLIMIT_AS`, which breaks virtual address space reservations on modern allocators). Userspace RSS polling trades sub-`10 ms` allocation-spike latency for uniform, unprivileged cross-OS enforcement without requiring root cgroups or platform-specific job containers. If a corrupt STEP file hangs or explodes in memory, the supervisor kills and reaps the worker cleanly and returns a structured error to the UI while the rest of the app stays untouched.
- **Versioned binary archive handoff:** On exit `0`, the worker writes world-space millimeter solids (analytical surface parameters, edge polylines, dihedral angles, XCAF `3x4` rigid placement matrices, and `0.05 mm` display meshes) into a temporary binary archive cleaned up via RAII guards. From that line onward, **not a single line of C++ runs anywhere in the topology engine**: the desktop app reads that archive directly, and browser-based WebAssembly previews consume the exact same pre-extracted binary archive without shipping a C++ kernel to the browser.

## 2. Recovering Exact Elementary Analytic Surfaces from Dirty NURBS

Once a solid crosses into pure Rust, the first problem is "dirty CAD": a customer imports a `3 in` Schedule 40 pipe with a mitered end, or a `1/4 in` plate with `45 deg` countersunk holes, and the exporting CAD tool has quietly converted half the cylindrical and conical faces into generic B-spline surfaces.

If your topology engine trusts those `BSpline` tags at face value, tube axis extraction fails, hole diameter classification breaks, and mandrel-bent elbows vanish.

Our canonical surface fitter takes sampled 3D surface points `p_i` and outward unit normals `n_i` from every non-analytical B-Rep face and tests four exact geometric hypotheses in order of increasing degrees of freedom:

- **Plane:** Normal covariance analysis with a giant-radius check so a slightly noisy flat sheet never misclassifies as a huge-radius cylinder.
- **Circular Cylinder:** 3x3 [Jacobi eigendecomposition](https://en.wikipedia.org/wiki/Jacobi_eigenvalue_algorithm) of the normal covariance matrix recovers the cylinder axis (the eigenvector with the smallest normal variance), followed by a 2D Taubin algebraic circle fit in the cross-section plane (Taubin, 1991).
- **Right Circular Cone:** An apex-free centroid-frame parameterization refined with damped [Levenberg-Marquardt](https://en.wikipedia.org/wiki/Levenberg%E2%80%93Marquardt_algorithm) iterations, recovering both shallow `1 deg` reducers and steep `45 deg` weld bevels even on narrow `10 deg` angular sweeps without blowing up as the apex drifts toward infinity.
- **Ring Torus:** A scale-invariant 3x3 [Schur-complement](https://en.wikipedia.org/wiki/Schur_complement) solver that recovers major/minor radii and full `(u, v)` sweep bounds on bent tube elbows (a degree-4 quartic elementary surface under ISO 10303-42) while explicitly rejecting spheres, saddles, and self-intersecting spindle tori.

Strict dual-residual acceptance gates prevent a slightly crowned freeform NURBS panel or variable-radius loft from false-positively snapping to an analytic primitive: every sample point must lie within `max(1e-3 mm, 1e-4 * L_face)` of the candidate surface (further capped at `max(1e-3 mm, 1e-3 * R)` for circular cylinders), every surface normal must align within `n_i · n_pred > 1 - 1e-4` (`~0.81 deg`) for planes or `> 1 - 1e-3` (`~2.56 deg`) for cylinders, cones, and tori, and non-degenerate geometric bounds (`R_major > 1.001 * R_minor` for ring tori, `alpha in [0.5 deg, 89.5 deg]` for cones) must hold. Boundary trim wires remain untouched on the B-Rep face; any NURBS patch that fails either position or normal gates is declined and kept as non-analytical.

Across the crate, all transcendental and square-root operations (`sin`, `cos`, `asin`, `atan2`, `hypot`) route through `libm` for 0-ULP cross-OS and `no_std`/WebAssembly parity, hot-path sample counts (`<= 64` samples) execute on the stack with **zero heap allocations**, and every recovered unit axis passes through a canonical sign filter so eigenvectors never flip sign across platforms or Jacobi pivot ties:

```rust
pub const MAX_STACK_SAMPLES: usize = 64;

pub(crate) enum SampleBuf<T: Copy> {
    Stack([T; MAX_STACK_SAMPLES], usize),
    Heap(Vec<T>),
}

/// Deterministic axis sign canonicalization so unit axes never flip sign
/// across platforms, Jacobi pivot ties, or sample orderings.
///
/// The `1e-4` deadband absorbs eigensolver floating-point noise on cardinal
/// XY/XZ-plane axes (so `z = +1e-16` vs. `-1e-16` does not flip the axis),
/// shifting the sign-flip boundary to `-1e-4` (~0.006 deg below horizontal).
#[inline]
pub(crate) fn canonicalize_axis(v: Vec3) -> Vec3 {
    if v.z < -1e-4
        || (libm::fabs(v.z) <= 1e-4
            && (v.y < -1e-4 || (libm::fabs(v.y) <= 1e-4 && v.x < 0.0)))
    {
        v.negated()
    } else {
        v
    }
}
```

Our canonical surface verification suite covers 12 geometric edge cases (noisy planes, partial-arc cylinders, giant-radius near-planar sheets, `1 deg` shallow cones, `45 deg` narrow-sweep bevels, `90 deg` / `210 deg` torus elbows, and sphere/saddle/spindle-torus rejection) and finishes in `0.01 s` in `--release`.

## 3. Immutable World-Space `SolidBRep` & 3D Wire Stitching

After canonicalization, each part is stored as an immutable `Arc<SolidBRep>` in original STEP world coordinates (millimeters), using deterministic `BTreeMap` indices for `face_adjacency` and `face_to_edges` so iteration order is identical on macOS ARM64, Windows x64, Linux, and WebAssembly:

- **Outer vs. inner skin orientation (`is_inward`):** Every cylindrical, conical, and toroidal face carries an explicit concave/convex orientation flag (`Some(true)` for inward bores and tube IDs, `Some(false)` for outward tube ODs). That single bit lets stock analyzers measure true wall thickness directly across hollow sections and prevents internal bolt bores from being mistaken for outer pipe walls.
- **Dihedral convexity on every edge:** Every B-Rep edge stores its two adjacent face IDs, dihedral angle in degrees, and convexity sign, allowing instant separation of sharp cut boundaries from smooth tangent fillet seams.
- **3D wire stitching & NURBS circle recovery:** CAD kernels frequently split a single bolt hole or saddle cope into 2 to 8 separate edge curves. Our 3D wire stitcher chains open edges into closed loops and runs a first-principles 3D planar circle test on non-analytical (`Bezier` / `BSpline`) loops so a bolt hole exported as two spline halves still registers as an exact circle for bolt-ready hole CAM.

## 4. Deterministic Multi-Solid Assembly Contact Graphs

Single-part topology is only half the story. When a fabricator drops in a 40-part roll cage, trailer frame, or skid assembly, the CAM engine needs to know **how every part touches its neighbors** to drive tab-and-slot joinery, witness scribe marks, weld quoting, and tube origami folding.

Our multi-solid assembly graph runs in four deterministic passes:

1. **World-AABB broadphase culling:** Fast axis-aligned bounding-box pair filtering eliminates non-touching solids immediately.
2. **Cached coplanar region-graph overlap:** Parallel planar faces on neighboring solids are projected into shared 2D frames to detect lap gussets, flush end-cap plates, and coplanar miter faces.
3. **Cached B-Rep signed distance field (SDF) probes:** For non-planar contacts (a round tube coped into another round pipe, or a rectangular brace piercing a wall), straight round pipes and rectangular HSS chords evaluate closed-form analytic [signed distance](https://en.wikipedia.org/wiki/Signed_distance_function) directly in their local stock frame (`O(1)`). Bent tubes and open profiles (angle, channel, I-beam) query a lazily populated per-solid B-Rep distance cache holding each exposed wall face's analytic parameters, 3D world AABB for early distance pruning, and a 64-bucket Y-strip 2D spatial index for exact even-odd containment and outward-ring Euclidean boundary distance on planar faces (no voxel grids or octrees required).
4. **Canonical endpoint ordering & strict weak-ordering rank:** Every discovered contact is canonicalized so `solid_index_a < solid_index_b` and deduplicated through an order-independent priority hierarchy:

| Priority | Joint Kind | Shop-Floor Meaning |
| :--- | :--- | :--- |
| **5** | `ThroughPass` | Tube or bar passes completely through a mating wall |
| **4** | `TabInSlot` | Interlocking flat-plate or tube-wall self-fixturing joinery |
| **3** | `EndToEnd` / `EndCapPlate` | Mitered tube-to-tube joint or flush end-cap plate |
| **2** | `EndToWall` | Saddle cope / fishmouth T-joint where a tube end meets a wall |
| **1** | `WallToWall` | Parallel lap gusset, stiffener fin, or side-to-side contact |

Because tie-breaking uses a strict weak ordering (priority rank, confidence, contact extent, smallest `|signed_gap_mm|`, and deterministic kind tuple), parallelizing contact discovery with Rayon produces bit-for-bit identical assembly graphs regardless of thread scheduling.

<details class="blog-details">
<summary>Under the hood: elementary analytic surface equations, solver bounds, and clean-room architecture</summary>

RotaryCAM's process supervisor, binary B-Rep archive, elementary analytic surface fitter, 3D wire stitcher, and multi-solid assembly contact graph are independent, clean-room Rust implementations written from scratch based on the published solid-modeling and differential-geometry principles cited below:

<ol>
<li><strong>Cylinder axis &amp; Taubin 2D circle fit:</strong> Given unit surface normals <code>n_i</code>, form the 3x3 normal covariance matrix <code>C = sum(n_i * n_i^T)</code> and extract its eigenvectors via deterministic 3x3 Jacobi diagonalization. On a right circular cylinder, all normals lie perpendicular to the cylinder axis <code>a</code>, so the eigenvector with minimum eigenvalue recovers <code>a</code>. Projecting sample points <code>p_i</code> onto the plane orthogonal to <code>a</code> reduces radius and center recovery to a 2D Taubin algebraic circle fit, avoiding small-arc bias on partial fillets.</li>
<li><strong>Apex-free centroid-frame cone fit:</strong> Parameterizing a cone by its apex diverges numerically as the half-angle <code>alpha</code> approaches <code>0 deg</code> (a shallow reducer). Instead, we parameterize the cone by unit axis <code>a</code>, closest axis point <code>p_loc</code> to the sample centroid, reference radius <code>r_ref</code> at <code>p_loc</code>, and half-angle <code>alpha in [0.5 deg, 89.5 deg]</code>, refining with up to <code>8</code> damped Levenberg-Marquardt iterations using a zero-allocation fixed-size Gaussian elimination solver with partial pivoting.</li>
<li><strong>Scale-invariant 3x3 Schur-complement torus fit:</strong> Following faithful analytic-surface fitting principles (Lukács, Martin &amp; Marshall, 1998), torus residuals are solved in a normalized centroid frame using a 3x3 Schur-complement normal-equation reduction (up to <code>10</code> LM iterations), recovering major radius <code>R</code>, minor radius <code>r</code>, equatorial frame <code>(x_dir, y_dir)</code>, and angular bounds <code>[u_min, u_max]</code>, <code>[v_min, v_max]</code> while rejecting degenerate spheres and spindle tori (<code>R &lt;= r</code>).</li>
<li><strong>Worker memory isolation:</strong> Enforcing physical RSS from the parent supervisor via <code>proc_pid_rusage</code> (macOS), <code>/proc/&lt;pid&gt;/statm</code> (Linux), and <code>K32GetProcessMemoryInfo</code> (Windows) instead of POSIX <code>RLIMIT_AS</code> avoids false out-of-memory kills from large virtual memory mappings (such as thread stacks or allocator arenas) while still capping physical RAM consumption at <code>2 GiB</code> per STEP import without elevated privileges.</li>
</ol>

</details>

## Why This Architecture Matters on the Shop Floor

On real fabrication weldments measured on Apple Silicon, a 33-part tubular bale-feeder assembly (`1.0 MB` STEP) extracts through the isolated OCCT firewall into a `2.0 MB` binary B-Rep archive in **`365 ms`**, while a 33-part mixed plate-and-tube truck headache rack (`4.2 MB` STEP containing `76` raw `B_SPLINE_SURFACE` faces) completes isolated extraction, canonical surface fitting, and `0.05 mm` display meshing into a `10.1 MB` binary archive in **`1.61 s`**, with downstream Rust surface verification and Rayon assembly contact discovery finishing in single-digit milliseconds (`< 10 ms` in `--release`).

A fabricator never sees `SampleBuf<T>` or a 3x3 Schur complement. What they see is that dropping a messy multi-part customer STEP weldment into RotaryCAM never crashes the workstation, every hidden NURBS pipe and countersink hole resolves cleanly to exact dimensions, and every weldment joint is mapped automatically. And because the entire topology core is pure Rust operating on the versioned binary B-Rep archive with zero C++ dependencies, the exact same geometry engine powers offline desktop CAM and browser-based WebAssembly previews alike.

## References

1. **ISO 10303-21:2016.** *Industrial automation systems and integration: Product data representation and exchange (Part 21: Implementation methods: Clear text encoding of the exchange structure).* [ISO Standard](https://www.iso.org/standard/63141.html)
2. **Taubin, G. (1991).** *Estimation of Planar Curves, Surfaces, and Nonplanar Space Curves Defined by Implicit Equations with Applications to Edge and Range Image Segmentation.* IEEE Transactions on Pattern Analysis and Machine Intelligence, 13(11), 1115-1138. [DOI: 10.1109/34.103273](https://doi.org/10.1109/34.103273)
3. **Lukács, G., Martin, R., & Marshall, D. (1998).** *Faithful Least-Squares Fitting of Spheres, Cylinders, Cones and Tori for Reliable Segmentation.* Proceedings of the 5th European Conference on Computer Vision (ECCV '98), LNCS 1406, pp. 671-686. [DOI: 10.1007/BFb0055697](https://doi.org/10.1007/BFb0055697)
4. **Mäntylä, M. (1988).** *An Introduction to Solid Modeling.* Computer Science Press, Rockville, MD.
