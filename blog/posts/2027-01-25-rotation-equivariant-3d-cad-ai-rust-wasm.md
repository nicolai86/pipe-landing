---
title: "Why CAD Neural Networks Break at 37 Degrees (Exact SO(3)-Equivariant B-Rep AI in Pure, WASM-Portable Rust)"
date: 2027-01-25
slug: rotation-equivariant-3d-cad-ai-rust-wasm
image: /blog/assets/rotation-equivariant-3d-cad-ai-rust-wasm-og.png
description: "A Road to v1.1 sneak peek at RotaryCAM's SO(3)-equivariant B-Rep neural network: eliminating 5 hidden coordinate-frame leaks, preserving left/right-hand chirality, and shipping Wigner-D and Clebsch-Gordan tensor products in a 3.37 MiB weights payload with a WebAssembly-portable Rust kernel."
tags: [v1.1, machine-learning, rust, wasm, 3d-cad, geometry]
author: "Raphael Randschau"
cta_kicker: "TILT-PROOF 3D AI: COMING IN v1.1"
cta_title: "Test today's profile detection on your angled weldment"
cta_text: "The rotation-proof model is planned for v1.1. Today, load a STEP frame, check each detected profile in 3D, and override any part."
---

*This post is part of our **Road to v1.1** series, a behind-the-scenes sneak peek at the engineering work heading into RotaryCAM v1.1 ahead of the `v1.1rc1` release.*

Drop a welded handrail, roll cage, trailer tongue, or staircase stringer into most CAD neural networks, and you will notice a quiet failure mode: **the network secretly memorized which way is "up."**

Inside a real customer weldment exported from SolidWorks or Inventor, almost nothing lies neatly along the world X, Y, or Z axes. A stair stringer climbs at `37°`. Diagonal roll-cage gusset tubes sit at compound pitch-and-yaw angles. Brackets hang upside down in assembly coordinates. When a square tube runs flat along the world X axis, a standard CAD classifier nails it. Tilt that exact same tube `37°` in 3D space, and confidence falls off a cliff, or worse, flips a `2 in × 2 in` HSS tube into `Flat Plate`.

The textbook fix is random-rotation [data augmentation](https://en.wikipedia.org/wiki/Data_augmentation): spin every training part to random angles and hope the network learns to ignore orientation. In practice, augmentation only buys approximate invariance. The model burns half its capacity memorizing rotated copies of identical parts, wobbles on compound angles it never saw, and still classifies five identical braces in a 37-part assembly differently depending on which corner of the frame they sit in.

For RotaryCAM v1.1, we eliminated every world-frame and bounding-box leak from our 3D stock-recognition pipeline (introduced in our [FOV-Net architecture post](../fovnet-3d-stock-profile-recognition/)) and built an exact [SO(3)](https://en.wikipedia.org/wiki/3D_rotation_group)-equivariant [boundary representation (B-Rep)](https://en.wikipedia.org/wiki/Boundary_representation) Graph Neural Network as an independent, clean-room implementation in PyTorch and `libm`-backed pure Rust engineered with [WebAssembly](https://en.wikipedia.org/wiki/WebAssembly) portability. Instead of trusting statistical rotation augmentation, mathematical symmetry guarantees that a tilted tube produces the same geometric signature at `37°` as it does flat on X, running offline during STEP import via a compact `3.37 MiB` binary weights payload (`882,359` floats plus header) with zero Python, PyTorch, LibTorch, DGL, or `e3nn` runtime dependencies (using a pure-Rust tiled GEMM microkernel on Linux, Windows, and `wasm32-unknown-unknown`, with macOS host builds routing GEMM through Apple's built-in `Accelerate` framework) and verified `< 1e-5` worst-case CPU parity across Python, C++ OpenCASCADE, and Rust under exact ray-surface parity testing.

![Overview diagram comparing standard coordinate-frame CAD classifiers that fail on 37-degree tilted weldments against RotaryCAM's SO(3)-equivariant B-Rep neural network built on intrinsic face frames, homogeneous spherical harmonics, and Wigner-D tensor products in Rust and WebAssembly.](../assets/rotation-equivariant-3d-cad-ai-rust-wasm-overview.png "How RotaryCAM eliminates 5 coordinate-frame leaks so tilted tubes and brackets classify identically at any 3D angle (click to zoom)")

## 1. The 5 Hidden Coordinate-Frame Leaks That Poison Production CAD GNNs

Making a 3D CAD network truly rotation-invariant sounds straightforward until you audit every single geometric number coming out of a B-Rep kernel. Even networks designed with equivariant message passing can silently break invariance if any upstream feature extractor leaks global axes, scale artifacts, or inconsistent local frames. We tracked down five hidden leaks that break invariance in production.

| Leak | Why It Breaks Tilted CAD Parts | Exact Invariant Fix |
| --- | --- | --- |
| **1. AABB & PCA OBB Scale** | World AABB diagonals stretch by up to `1.67×` (`40%` distance shrink) under 3D rotation; PCA eigenvectors flip or swap on symmetric tubes and pipes (`lambda_1 == lambda_2`). | Exact analytical B-Rep surface-area scale `s = sqrt(sum(area_i))` + exact bounding-sphere diameter `2 * max_dist(v, c)`. |
| **2. World-Axis Tangent Fallback** | `cross(n, WorldX)` / `cross(n, WorldY)` injects global axes and jumps discontinuously at `abs(n.x) = 0.9` (`~25.8°` from X). | Intrinsic geometry chain (`U-derivative -> V-derivative -> longest boundary edge -> farthest vertex`) + `f64` modified Gram-Schmidt (`det = +1`). |
| **3. `tr(R)` Edge Feature Trap** | `tr(R_{j->i})` is invariant under global `SO(3)` rotation, but **breaks** under independent per-face `SO(2)` tangent twists (`phi_i != phi_j`). | Replace `tr(R)` with pure normal/centroid scalars: `dist(c_j, c_i) / s`, `n_i · n_j`, and `n_i · (c_j - c_i) / s` (`< 1e-5` gauge parity). |
| **4. Co-Centric Pipe Walls** | Inner bore and outer pipe walls share the exact same 3D centroid (`c_j == c_i`), triggering `0 / 0 = NaN` in spherical harmonics. | Homogeneous spherical harmonics with exact zero-guard (`Y_{l > 0}(0) = 0`), keeping scalar `l = 0` and wall-normal signals intact. |
| **5. Raycast Aliasing vs. Math Drift** | Rotating a discrete `6 × 12` ray grid by off-grid angles shifts ray hits near corners (`< 2e-2` output drift), hiding real `< 1e-5` algebraic bugs in unit tests. | Separate exact algebraic `SO(3)` + `SO(2)` gauge checks (`< 1e-5`) from off-grid discrete re-raycast perturbation checks (`< 2e-2`). |

### Leak 1: The Axis-Aligned Bounding Box (AABB) Diagonal Trap

Most CAD pipelines normalize part coordinates, centroid offsets, and raycast distances by dividing by the diagonal of the solid's axis-aligned bounding box (AABB). That works only when every part sits square to world X, Y, and Z.

Take a compact `2 in × 2 in × 2 in` weldment collar or block and tilt it across compound angles in 3D: its AABB diagonal stretches by up to **`1.67×`** (`5/3×`), immediately shrinking every normalized distance, raycast depth, and offset scalar by **`40%`**. Even on a `12 in × 12 in × 1/4 in` gusset plate tilted across compound 3D angles, the AABB diagonal swells up to **`1.42×`** (`~30%` feature shrink), while a `12 in`-long `2 in × 2 in` square tube still shifts by **`1.27×`** (`21%` shrink). Meanwhile, AABB volume explodes from near-zero for a flat sheet to thousands of cubic inches as soon as it leans in 3D. To a neural network, a rotated tube suddenly looks smaller, thinner-walled, and differently proportioned.

Switching to an Oriented Bounding Box (OBB) via [Principal Component Analysis (PCA)](https://en.wikipedia.org/wiki/Principal_component_analysis) looks like the clean rescue, and it is **also a trap**. On round pipe, square `2 in × 2 in` HSS tube, and square gusset plates, two or all three principal variances are identical (`lambda_1 == lambda_2`). In linear algebra, eigenvectors of repeated eigenvalues are not unique: any rotated pair of orthogonal axes inside that symmetric plane is mathematically valid. A `1e-12` rounding difference after rotating a STEP file causes PCA eigenvectors to jump `45°`, swap axes, or flip signs (`+v` to `-v`).

**The fix:** Normalize every solid strictly by rigid-motion invariants computed analytically from exact B-Rep surfaces (never triangle meshes, whose chordal tessellation changes with face orientation):

- **Analytical surface-area scale:** `s = sqrt(sum(area_i))` integrated across every exact B-Rep face.
- **Exact bounding-sphere diameter:** `2 * max ||v - c||` around the solid center.

Both quantities remain invariant down to machine precision under any 3D rotation or translation, with zero eigenvalue degeneracy.

### Leak 2: The Degenerate World-Axis UV Tangent Fallback

To build a local right-handed frame `(t1, t2, n)` on a planar face for local patch sampling or directional message passing, almost every geometry tutorial uses the same three-line fallback:

```text
if |n.x| < 0.9:
    t1 = normalize(cross(n, WorldX))
else:
    t1 = normalize(cross(n, WorldY))
```

That innocent branch leaks `WorldX` and `WorldY` straight into every planar face's coordinate system. Rotate a gusset plate in 3D, and its local `t1` direction twists relative to the plate's own cutouts. Worse still, as a tilted face passes `|n.x| == 0.9` (`~25.8°` from the X-axis), `t1` snaps discontinuously from one cross product to the other.

**The fix:** Derive `t1` exclusively from an intrinsic geometric fallback chain anchored to the face's own geometry:

```text
surface U-derivative -> surface V-derivative -> longest boundary edge -> farthest boundary vertex
```

We project out the normal component and orthonormalize `(t1, t2, n)` in `f64` double precision via modified [Gram-Schmidt](https://en.wikipedia.org/wiki/Gram%E2%80%93Schmidt_process), setting `t2 = cross(n, t1)` to guarantee strict right-handedness (`det = +1`).

Here is the subtle catch that bridges straight into Leak 3: even with an intrinsic fallback chain, different CAD exporters (SolidWorks, Fusion 360, Tekla, Inventor) pick different `(u, v)` parameter orientations, cylinder seam azimuths, or edge orderings on identical geometry. On a round pipe, `U-derivative` points around the circumference starting wherever the CAD kernel placed the cylinder seam! That means each face's local frame `(t1_i, t2_i)` is still only defined up to an arbitrary in-plane [SO(2)](https://en.wikipedia.org/wiki/Orthogonal_group#SO%282%29) rotation `phi_i` around its normal `n_i`.

### Leak 3: The `tr(R)` Gauge-Invariance Trap

During implementation we caught a subtle mathematical bug that passes standard global-rotation tests while quietly breaking CAD kernel independence.

Let edge `j -> i` connect two neighboring B-Rep faces with local frames `F_j = [t1_j, t2_j, n_j]` and `F_i = [t1_i, t2_i, n_i]`. The relative frame rotation matrix is `R_{j->i} = F_i^T * F_j`.

Now rotate the entire 3D solid globally by `Q` in `SO(3)`. Both frames turn together (`F_i' = Q * F_i`, `F_j' = Q * F_j`), so `Q^T * Q = I` cancels out and `R_{j->i}` stays unchanged. Naturally, its trace `tr(R_{j->i})` stays unchanged too, tempting you to pass `tr(R_{j->i})` into your edge MLP as a rotation-invariant scalar.

Now watch what happens when two adjacent faces pick **independent** local `SO(2)` tangent angles `phi_i != phi_j` around their own normals (which happens every time a cylinder seam rotates or two planar faces get different UV orientations):

```text
R'_{j->i} = R_z(-phi_i) * R_{j->i} * R_z(phi_j)

- Global twist (phi_i == phi_j):  tr(R_z(-phi) * R * R_z(phi)) == tr(R)   [cyclic invariance holds]
- Local twist  (phi_i != phi_j):  tr(R_z(-phi_i) * R * R_z(phi_j)) != tr(R) [GAUGE LEAK!]
```

Test it on a simple `90°` square-tube corner where `n_i = (0, 0, 1)` and `n_j = (1, 0, 0)` with baseline `tr(R) = 0.0`. Twist *only* face `i`'s arbitrary tangent frame by `90°` around its normal without moving a single vertex of steel, and `tr(R)` jumps straight from `0.0` to `1.0`!

**The fix:** Remove `tr(R)` from edge scalars completely. Replace it with geometric scalars constructed solely from face normals `n` and centroids `c`, which never move when `(t1, t2)` spins around `n`:

- Normalized centroid distance: `||t_{j->i}||_2`, where `t_{j->i} = (c_j - c_i) / s`
- Normal cosine (dihedral alignment): `n_i · n_j`
- Signed normal projection: `n_i · (c_j - c_i) / s` (separates an outer tube wall wrapping around an inner wall from coplanar flanges)

With those scalars, true per-face `SO(2)` gauge invariance holds cleanly within our `< 1e-5` floating-point gate across arbitrary independent face twists.

### Leak 4: Co-Centric Pipe Walls (`c_j == c_i`)

Ask any fabricator where the geometric center of a `3 in` Schedule 40 pipe's outer wall sits: dead center on the tube axis at mid-length. Where is the center of the inner bore wall? **At the exact same 3D point.**

Equivariant message-passing layers evaluate real [spherical harmonics](https://en.wikipedia.org/wiki/Spherical_harmonics) `Y_l(r_hat)` on the normalized direction vector `r_hat = t_{j->i} / ||t_{j->i}||` between neighboring faces. On any hollow round pipe, concentric square HSS tube, or flat washer, `c_j == c_i` gives `t_{j->i} = 0`. Naive `0 / 0` normalization produces instant `NaN`s, and a single `NaN` on one inner-to-outer wall edge poisons graph aggregation across the entire part.

**The fix:** Guard vector normalization explicitly at `||t||_2 <= 1e-7`, returning exact `Y_1(0) = [0, 0, 0]` whenever `||t||_2 <= 1e-7` (and passing unsmoothed distance `||t||_2` separately into the gauge-invariant edge scalars), while evaluating **homogeneous** degree-2 harmonics directly on that guarded vector so `Y_{l > 0}(0) = 0` identically while isotropic `l = 0` scalars stay active. Returning zero for `Y_{l > 0}(0)` is not an ad-hoc clamp; it is mathematically forced by `SO(3)` equivariance itself, because the only vector (`l = 1`) or traceless tensor (`l = 2`) invariant under every 3D rotation is zero. Meanwhile, `||t_{j->i}||_2 = 0`, antiparallel normals (`n_i · n_j = -1`), and inner-hemisphere ray distances continue passing full wall-thickness geometry across every concentric wall with zero `NaN`s.

### Leak 5: Separating Algebraic Invariance From Discrete Raycast Perturbation

For field-of-view [ray casting](https://en.wikipedia.org/wiki/Ray_casting) around each face normal, each face fires rays into outer and inner hemispheres across a uniform `6 × 12` elevation-by-azimuth angular grid. Why `12` azimuth angles? Spaced every `30°` (`2*pi / 12`), twelve azimuthal samples comfortably satisfy the [Nyquist sampling limit](https://en.wikipedia.org/wiki/Nyquist%E2%80%93Shannon_sampling_theorem) for spherical harmonics up to degree `l <= 2` (`|m| <= 2` modes, below the `6`-mode half-rate limit), preventing angular aliasing when projecting ray grids into equivariant features.

However, a discrete angular grid only rotates onto *identical* ray directions in exact `30°` steps (`(2*pi / 12) * k`). If you tilt a solid by an off-grid angle like `17°` and re-run B-Rep ray casting from scratch, rays grazing a bolt-hole edge or bevel miter shift slightly between adjacent angular bins, creating a small, bounded discretization perturbation (`< 2e-2`).

If your test suite lumps everything into one loose `atol = 2e-2` assertion, a real sign error in a Wigner matrix or a `tr(R)` gauge leak (`0.05` drift) will hide undetected inside raycast discretization noise. We separate verification into two strict checks:

1. **Exact algebraic `SO(3)` + per-face `SO(2)` gauge invariance (`< 1e-5`):** Rotate and gauge-twist already-extracted B-Rep features and frames, confirming zero architectural leaks well within `< 1e-5`.
2. **Off-grid discrete re-raycast perturbation (`< 2e-2`):** Rotate raw 3D STEP solids to arbitrary compound angles, re-run full B-Rep ray casting, and bound end-to-end classification drift.

> **Put RotaryCAM to work on your own angled weldments:** Fixing these five coordinate-frame leaks is what lets v1.1 classify tilted stair stringers, diagonal roll-cage tubes, and upside-down brackets without manual re-orientation in CAD. Want to see how RotaryCAM handles your real customer STEP frames today? **[Download the Free Trial](../../download/thanks.html)** to run it offline on your own assemblies, inspect every detected tube and plate in 3D, and override any part before nesting.

## 2. Why Chirality Matters on the Shop Floor (`SO(3)` vs. `O(3)`)

Why insist on `SO(3)` (proper 3D rotations, `det = +1`) instead of `O(3)` (the full [orthogonal group](https://en.wikipedia.org/wiki/Orthogonal_group) including mirror reflections, `det = -1`)?

A crane or welding positioner can rotate a beam to any 3D orientation (`det = +1`). It cannot pass a piece of steel through a mirror (`det = -1`).

Steel fabrication is fundamentally handed ([chiral](https://en.wikipedia.org/wiki/Chirality)):

- A left-hand mitered C-channel stair stringer is **not** interchangeable with its right-hand mirror twin.
- An asymmetric corner gusset or handed weld-on hinge bracket has identical wall thickness, identical surface area, identical hole diameters, and identical bounding-sphere radius to its opposite-hand twin.

Any `O(3)`-invariant model or scalar-only geometric descriptor collapses left-hand and right-hand parts onto identical feature embeddings, creating the exact mirror-twin BOM and nesting trap we highlighted in [Part 3 of this series](../zero-cleanup-step-assemblies-hardware-triage-xcaf-materials/).

By enforcing strict right-handed face frames (`det = +1`) and using full `SO(3)` Clebsch-Gordan tensor couplings (including parity-sensitive vector cross-product couplings `1 × 1 -> 1`, which preserve `SO(3)` rotation equivariance while flipping sign under reflections), RotaryCAM's neural architecture remains completely blind to 3D orientation while staying 100% sensitive to handedness. Tilted `37°` handrails, diagonal roll-cage tubes, and upside-down brackets classify cleanly across arbitrary 3D poses without erasing chiral structure inside the learned embeddings.

In production STEP import, fast clone deduplication and assembly BOM separation still run **ahead** of neural inference: mirrored XCAF instances (`det < 0`) reuse their unmirrored prototype's cached inference features to avoid redundant passes, and separately modeled solids pass through fast rotation-invariant scalar pre-matching before `SO3brep` runs. Actual left-hand vs. right-hand separation for assembly BOMs, congruence grouping, and hardware clustering is enforced deterministically in the B-Rep topology layer (via canonical region-graph isometry checks, XCAF `det < 0` mirrored-instance flags, and signed third-moment chirality) before any neural similarity check is consulted. Keeping the neural model itself strictly `SO(3)`-equivariant ensures its learned representations stay mathematically faithful to handed steel geometry.

## 3. Shipping Wigner-D & Clebsch-Gordan Tensor Products With a `3.37 MiB` Weights Payload

In most ML codebases, equivariant GNNs pull in a massive Python and C++ stack: `PyTorch`, `LibTorch`, `DGL`, `SymPy` JIT kernels, and `e3nn`. Shipping hundreds of megabytes of dynamic Python runtime inside an offline CNC plasma CAM app is a non-starter.

To run `SO(3)`-equivariant inference 100% offline during STEP import in pure Rust while keeping the inference kernel fully portable to `wasm32-unknown-unknown`, we built a clean-room symbolic and numerical pipeline directly from representation theory.

### 1. Single-Source-of-Truth `so(3)` Table Generation (No Euler Angles)

The quietest bug when porting an equivariant model from Python to Rust is **basis and Condon-Shortley phase drift**. If PyTorch and Rust disagree on a single sign or column permutation between spherical harmonics `Y_l`, [Wigner D-matrices](https://en.wikipedia.org/wiki/Wigner_D-matrix), and [Clebsch-Gordan coefficients](https://en.wikipedia.org/wiki/Clebsch%E2%80%93Gordan_coefficients), equivariance breaks silently with zero compiler errors.

Instead of hand-coding trigonometric Euler-angle formulas (which also suffer from gimbal lock near `0°` and `180°`), one offline symbolic generator derives every matrix and coupling constant directly from the `3×3` infinitesimal Lie-algebra generators of `so(3)`:

- **Euler-angle-free `D^(2)` matrices:** Degree-2 features live in the 5D space of `3×3` traceless symmetric matrices. Choosing an orthogonal `m = -2..+2` tensor basis `{Q_1 .. Q_5}` normalized to `tr(Q_a * Q_b) = (3/2) * delta_{ab}` (with `Q_1 = [[0, sqrt(3)/2, 0], [sqrt(3)/2, 0, 0], [0, 0, 0]]` as the off-diagonal `xy` matrix and `Q_3 = diag(-1/2, -1/2, 1)` as the middle `m = 0` zonal harmonic) turns rotation conjugation into pure matrix arithmetic with zero `atan2` or `acos` calls:

```text
D^(2)_{ab}(R) = (2/3) * tr(Q_a * R * Q_b * R^T)
```

- **137 exact Clebsch-Gordan triplets:** Solving the `so(3)` generator commutation nullspace across degrees `l <= 2` yields all **137 non-zero Clebsch-Gordan triplets** (verified to `< 1e-12` in `f64`) and emits matching constant lookup tables for both PyTorch training and `libm`-backed pure-Rust inference. Both sides share one mathematical basis by construction.

### 2. Structure-of-Arrays (SoA) Irrep Layout for Portable Pure-Rust Speed

Rather than interleaving scalar, vector, and tensor components into awkward per-node arrays, node states are stored in three contiguous Structure-of-Arrays (SoA) irreducible-representation buffers across `N` B-Rep faces:

```text
l = 0  (scalars)                  ->  [N, 64]
l = 1  (3D vectors)               ->  [N, 32, 3]
l = 2  (5D traceless tensors)     ->  [N, 16, 5]
```

This layout makes both graph edge transport and equivariant linear layers fast in Rust (with clean `wasm32-unknown-unknown` target portability when compiled with `--no-default-features` to disable native `rayon` threading):

- Transporting features from neighbor face `j` into target face `i`'s frame reduces to contiguous `3×3` (`R_{j->i}`) and `5×5` (`D^(2)(R_{j->i})`) transforms across the `32` vector and `16` tensor channels, which then couple with edge spherical harmonics `Y_l(t_{j->i})` across the `137` Clebsch-Gordan triplets gated strictly by the gauge-invariant edge scalars.
- Equivariant channel mixing compiles directly to contiguous tiled matrix-multiply blocks (`sgemm_nt_tiled`) with zero scatter/gather stride overhead and zero external BLAS libraries on Linux, Windows, and `wasm32-unknown-unknown`, while macOS native builds link Apple's built-in `Accelerate` framework (`cblas_sgemm`) for host-speed GEMM.
- Routing transcendental math through pure-Rust `libm` removes host-OS math library divergence across macOS, Windows, Linux, and `wasm32-unknown-unknown`.

### 3. Double-Precision `f64 -> f32` Frame Transport Prevents 6-Layer Drift

Notice that `D^(2)_{ab}(R) = (2/3) * tr(Q_a * R * Q_b * R^T)` is **quadratic in `R`**.

If you run face Gram-Schmidt orthonormalization, compute `R_{j->i} = F_i^T * F_j`, and build `D^(2)` in single-precision `f32`, tiny `~1e-6` orthogonality errors get squared inside `D^(2)` and compound across **6 message-passing layers**. Computing local face orthonormalization, relative frame rotations, and degree-2 Wigner matrices in **`f64` double precision** before casting the clean `3×3` and `5×5` operators down to `f32` keeps frame orthogonality error near machine epsilon (`1e-15`) entering the neural layers and preserves cross-stack parity.

<details>
<summary>Technical Deep-Dive: Exact cross-stack numerical parity &amp; clean-room architecture</summary>

RotaryCAM's `SO(3)`-equivariant B-Rep neural architecture, symbolic `so(3)` Clebsch-Gordan generator, and Rust inference engine are independent clean-room implementations written from scratch based on published `SO(3)` representation theory and field-of-view B-Rep ray-casting concepts, verified strictly against our own internal training and CAD test suite rather than any external reference codebase.

For cross-stack numerical verification, our opt-in exact ray-surface mode (`RaycastMode::Exact`, using OpenCASCADE's `IntCurvesFace_ShapeIntersector` via `--raycast-mode exact`) pins exact B-Rep surface evaluation, first-derivative evaluation, face orientation reversal flags, and exact ray-surface intersection across both our C++ OpenCASCADE extraction pipeline and Python validation harness. In production STEP imports, RotaryCAM defaults to `RaycastMode::Bvh`, which builds a `SolidBVH` over OpenCASCADE's `0.1 mm` `Poly_Triangulation` mesh, refining hits analytically on planes and cylinders while using triangle-mesh hits and normals on cones, tori, and B-splines for fast interactive import throughput (where curved-surface hits can diverge beyond `1e-5` from `Exact` mode). Under exact parity verification, we confirm:

- **`< 1e-5`** input-feature and end-to-end inference parity across C++ OpenCASCADE extraction (`RaycastMode::Exact`), Python PyTorch validation, and Rust desktop execution across all 6 structural STEP test parts.
- **`< 1e-12`** `f64` algebraic residual across all `137` Clebsch-Gordan triplets, `so(3)` commutation checks, Wigner-`D^(2)` polynomial expansion, and orthogonality checks.
- **`< 1e-5`** algebraic global `SE(3)` invariance and per-face `SO(2)` tangent-frame gauge invariance, verified independently from **`< 2e-2`** off-grid discrete `6 × 12` re-raycast perturbation.
- **`3.37 MiB`** compact binary weights payload (`882,359` `f32` parameters plus 40-byte header for the core profile/feature/OOD model) paired with a `libm`-backed Rust inference kernel with zero Python, LibTorch, DGL, or `e3nn` runtime dependencies (`rayon` enabled by default for native parallel execution, `--no-default-features` for `libm`-only `wasm32-unknown-unknown` builds, pure-Rust tiled GEMM on Linux/Windows/WASM, and Apple's built-in `Accelerate` `cblas_sgemm` on macOS).

</details>

## What Comes Next on the Road to v1.1

In the fifth and final post of our Road to v1.1 series, we bring everything back to the plasma table slats: how exact `O(M log M)` critical-interval sweeps shift a finished nest by a few millimeters to keep bolt holes off the slats, how joint pierce-and-sequence optimization is engineered to a strict `250 ms` WebAssembly compute budget, and how planar cell-dual spanning trees dice heavy steel skeletons without ever severing your work-clamp ground return.

## Try RotaryCAM Offline on Your Own Weldments

Whether your customer STEP file is a 37-degree stair stringer, a compound-angle roll cage, or a mixed tube-and-plate trailer frame, you should not have to manually re-align every member in CAD before cutting steel.

**[Download the Free Trial](../../download/thanks.html)** to run RotaryCAM offline today on your own STEP assemblies, inspect every auto-detected tube, channel, and flat plate in 3D, and override any profile before generating G-code.

## References

1. **Thomas, N., Smidt, T., Kearnes, S., Yang, L., Li, L., Kohlhoff, K., & Riley, P. (2018).** *Tensor field networks: Rotation- and translation-equivariant neural networks for 3D point clouds.* arXiv:1802.08219. [https://arxiv.org/abs/1802.08219](https://arxiv.org/abs/1802.08219)
2. **Weiler, M., Geiger, M., Welling, M., Boomsma, W., & Cohen, T. (2018).** *3D Steerable CNNs: Learning Rotationally Equivariant Features in Volumetric Data.* NeurIPS 2018. [https://arxiv.org/abs/1807.02547](https://arxiv.org/abs/1807.02547)
3. **Ballegeer, M., & Benoit, D. F. (2026).** *FoV-Net: Rotation-Invariant CAD B-rep Learning via Field-of-View Ray Casting.* arXiv:2602.24084 (CVPR 2026). [https://arxiv.org/abs/2602.24084](https://arxiv.org/abs/2602.24084)
4. **Wigner, E. P. (1959).** *Group Theory and Its Application to the Quantum Mechanics of Atomic Spectra.* Academic Press.
