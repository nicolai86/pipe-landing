# Blog Post Ideas: `SO3brep` — Exact 3D Rotation-Equivariant B-Rep AI in Pure Rust & WASM

- **Feature:** `v1.1` #4 (`so3brep-fovnet`)
- **Audience:** CAM / CAD engineers, geometric deep-learning practitioners, Rust/WASM systems engineers, and CNC tube/plate fabricators who import arbitrarily tilted multi-body STEP weldments.
- **Core Hook:** Most CAD neural networks secretly memorize which way is "up" — tilt a welded chassis 37 degrees in a STEP assembly and their accuracy falls off a cliff. Here is how we eliminated every world-frame and bounding-box leak, built a zero-DGL/zero-`e3nn` $\mathrm{SO}(3)$-equivariant B-Rep GNN (`SO3brep`) in PyTorch and pure `no_std` Rust/WASM, and hit `1.49e-7` deterministic CPU parity across Python, C++ OpenCASCADE, and Rust.

---

## Post Idea 1: "Why Your CAD Neural Network Breaks When a Welder Tilts a Tube 37 Degrees" (Engineering Deep-Dive)
- **Angle:** The 5 hidden coordinate-frame leaks that silently poison B-Rep GNNs in production CAD pipelines:
  1. **The Axis-Aligned Bounding-Box (`Bnd_Box`) Diagonal Leak:** Rotating a slender tube by 45 degrees stretches its AABB diagonal by up to $\sqrt{3}\times$, warping every normalized distance, raycast offset, and convexity scalar. Why `Bnd_OBB` is ALSO a trap (PCA eigenvector sign/axis flips on symmetric cubes, cylinders, and square tubes) — and why exact analytical surface-area scale $s = \sqrt{\sum_i \text{area}_i}$ (via `BRepGProp::SurfaceProperties` with `useTriangulation = false`) plus exact bounding-sphere diameter `2 * max ||v - c||` solves it cleanly.
  2. **The Degenerate UV Tangent Fallback Leak:** Everyone writes `if |n_x| < 0.9: cross(n, X) else: cross(n, Y)` to pick a tangent vector on a plane — which silently leaks world axes into every face frame. Replacing it with an intrinsic chain (`D1U -> D1V -> longest boundary edge -> farthest vertex`) + `f64` modified Gram-Schmidt (`det = +1`).
  3. **The `tr(R)` Gauge-Invariance Trap:** A subtle math catch we hit during implementation — $\operatorname{tr}(R_{j\to i})$ is $\mathrm{SO}(3)$-invariant under a *global* rotation, but **not** invariant under independent per-face $\mathrm{SO}(2)$ tangent rotations $\phi_i \ne \phi_j$! Replacing it with $\|t_{j\to i}\|_2$, $n_i \cdot n_j$, and $n_i \cdot (c_j - c_i)/s$ gives true per-face gauge invariance (`1.19e-7`).
  4. **Co-Centric Pipe Walls (`c_j == c_i`):** Inner and outer walls of a round tube share the exact same 3D centroid, making $t_{j\to i} = \mathbf{0}$. How homogeneous $Y_{\ell > 0}(\mathbf{0}) = \mathbf{0}$ prevents `NaN` explosions while preserving full geometric message passing.
  5. **Global $\mathrm{SE}(3)$ vs. Discrete Raycast Perturbation:** Why a $6\times 12$ uniform azimuth hemisphere grid is alias-free for $\ell \le 2$ spherical harmonics, and why exact algebraic `< 1e-5` gauge invariance must be tested separately from non-$\frac{2\pi}{12}\mathbb{Z}$ discrete re-raycast perturbation (`< 2e-2`).

## Post Idea 2: "Shipping an $\mathrm{SO}(3)$-Equivariant Graph Neural Network in 3.37 MiB of Pure `no_std` Rust & WebAssembly" (Systems / ML-Infra)
- **Angle:** You don't need PyTorch, LibTorch, DGL, or `e3nn` at inference time — even for Wigner-$D^{(2)}$ matrices and Clebsch–Gordan tensor products!
- **Key Technical Highlights:**
  - **Single-Source-of-Truth Symbolic Codegen:** One Python script (`gen_so3_tables.py`) derives $D^{(2)}_{ab}(R) = \frac{2}{3}\operatorname{tr}(Q_a R Q_b R^T)$ and all 137 non-zero Clebsch–Gordan triplets from the $\mathfrak{so}(3)$ infinitesimal-generator nullspace (verified to `< 1e-12` in `f64`), then emits *both* the PyTorch module and the `libm`-only Rust `const` tables so basis/phase conventions can never drift.
  - **Structure-of-Arrays (SoA) Irrep Layout:** Storing node states as contiguous `x0: [N, 64]`, `x1: [N, 32, 3]`, `x2: [N, 16, 5]` turns edge transport into cache-friendly tiny `3x3` / `5x5` GEMMs and keeps per-irrep `sgemm_nt` zero-copy on `wasm32-unknown-unknown`.
  - **Why `f64 -> f32` Frame Transport Matters:** Computing $R_{j\to i}$ and $D^{(2)}(R_{j\to i})$ in `f64` before casting to `f32` prevents quadratic terms from amplifying `1e-6` frame orthogonality drift across 6 message-passing layers.
  - **Bit-Exact C++ OpenCASCADE ↔ Python OCP Parity (`0.00e+00`):** How pinning `BRep_Tool::Surface`, `D1`, `TopAbs_REVERSED`, and `RaycastMode::Exact` achieves `0.00e+00` feature diff and `<= 1.19e-7` end-to-end inference parity across all 6 real structural STEP fixtures.

## Post Idea 3: "Zero-Cleanup Weldment Imports: Teaching CAM to Recognize Any Tube, Angle, or I-Beam at Any 3D Angle" (Shop-Floor / Fabricator Story)
- **Angle:** Fabricator-friendly story showing a tilted multi-body steel frame (handrails, roll cages, trailers, staircases) dropped straight from SolidWorks/Fusion into RotaryCAM without manually aligning parts to X/Y/Z first — explaining why preserving chirality ($\mathrm{SO}(3)$, not mirror-invariant $\mathrm{O}(3)$) matters for left-hand vs. right-hand mitered angles and channels, and how rotation-invariant clone deduplication makes 100-part assemblies load in milliseconds.
