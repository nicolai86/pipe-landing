# SE(3)-Equivariant B-Rep Feature Recognition and FOVNet v2 Retraining

**Status:** Implemented (v1.6 #10)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma and Fiber Laser structural tube, open-profile (C-channel, I-beam, L-angle), and thick-plate bevel CAD import (STEP B-Rep)

## Hook / Angle

When a fabricator drops an arbitrary STEP file from SolidWorks, Tekla, or Inventor onto a CNC CAM table, the part rarely arrives aligned to the world X-axis. Traditional 2D-view or axis-aligned bounding-box (AABB) classifiers quietly break on rotated assemblies, mistaking a tilted C-channel for flat plate or missing bevel weld-prep faces. RotaryCAM v1.6 retrains FOVNet on an expanded shop-floor dataset and upgrades the B-Rep recognition stack (`SO3brep` with `FOVW` v3/v4 coexistence) so profile classification, feature tagging, and out-of-distribution (OOD) safety behave identically at any 3D orientation, executing in pure Rust and WASM at `< 1e-5` numerical parity with PyTorch.

## Outline

### 1. Why World-Axis Features Break on Real Fabrication STEP Assemblies
- World-AABB diagonal normalization shifts whenever a tube, angle iron, or I-beam rotates off-axis, corrupting scale ratios and raycast distance limits.
- Replace world-AABB scaling with an analytical, rotation-invariant solid scale:
  $$s = \sqrt{\sum_i \text{area}_i}$$
  computed via `BRepGProp::SurfaceProperties` (`1e-6` precision, fallback `1.0`), paired with `vg_offset = 1e-3 * s` and `max_ray_dist = 2.0 * max_v ||v - c_solid||_2`.
- Build per-face right-handed `f64` Local Reference Frames (`F_i = [t_u, t_v, n]`, `det(F_i) = +1`, `||F_i^T F_i - I|| < 1e-12`) using an intrinsic tangent fallback chain (`D1U -> D1V -> longest boundary edge -> farthest boundary vertex`) plus modified Gram-Schmidt, serialized as `face_lrf` (`[N, 12]` = `[t_u, t_v, n, c_i]`) alongside `float32` `ai_solid_scale`.
- Pair 72-ray exact hemisphere vision grids (`hemisphere_dirs_ocp(6, 12)` packed via `divmod(idx, 16)` into `(8, 16, 6)` tensors, `1e-3` load tolerance, `1e-4` min ray distance) with steerable local UV grids (`[N, 16, 16, 7]` weighted by differential surface area `dA = ||d_u p x d_v p||_2`) so wall thickness, flange webs, and internal cavities stay orientation-independent.

### 2. SO(3)-Equivariant Message Passing (`SO3brep`) and Virtual Structural Edges
- Represent per-face geometry as Structure-of-Arrays (SoA) irreps (`x0: [N, C0]` scalars, `x1: [N, C1, 3]` vectors, `x2: [N, C2, 5]` symmetric traceless tensors) transported across B-Rep adjacency edges via `f64 -> f32` Wigner-`D^(2)(R_{j->i})` rotations and Clebsch-Gordan contractions, with zero DGL and zero `e3nn` runtime dependencies.
- Preserve equivariance inside normalization layers by applying standard RMSNorm (`eps = 1e-6`) to `l = 0` scalars and Equivariant RMSNorm (scaling by vector/tensor norms without mean subtraction) to `l >= 1` irreps.
- Protect concentric tube walls and co-centric faces (`c_j = c_i`, `t_{j->i} = 0`) with a zero-`NaN` directional guard (`t_{j->i} / (||t_{j->i}||_2 + 1e-7)` and `Y_{l>0}(0) = 0`), and use dedicated equivariant self-interaction layers instead of singular self-loop edges.
- Extend `SO3brep` with PP-Brep coaxial and parallel virtual edges plus BRepMAE pretraining so disconnected parallel flanges (I-beams, C-channels, thick-plate bevel lands) exchange geometric context even when they do not share a topological B-Rep edge.

### 3. Expanded Shop-Floor Dataset and Mahalanobis OOD Safety
- Expand training corpora across all 6 structural profile classes (`Profile_HSS_Rect`, `Profile_HSS_Round`, `Profile_Channel`, `Profile_IBeam`, `Profile_Angle`, `Profile_Flat`) and 13 fabrication feature classes, closing historical shop blind spots:
  - Thick-plate weld-prep bevels (V, Y, X, K faces) paired with root lands.
  - Structural open-profile cutouts (coped C-channels, rat-holed I-beam webs, slotted L-angles).
  - Small-section HSS tubing where coarse triangulation and thin walls previously degraded raycast features.
- Train on Apple Silicon MPS for rapid iteration while locking parity verification to deterministic CPU execution (`torch.use_deterministic_algorithms(True)`, TF32 disabled) so GPU `scatter_add_` floating-point non-associativity never masks numerical regressions.
- Fit temperature scaling and a 3,076-float Mahalanobis OOD calibration block (`OodCalibrationParams` over the 256-D mean-pooled embedding across 6 profile classes) on every trained checkpoint so malformed or unfamiliar STEP solids trigger a safe geometric fallback instead of a confident misclassification.

### 4. The 10-Rule Python-to-C++ and PyTorch-to-Rust/WASM Equivalence Contract
- Running two independent feature extractors (Python OCP for training, C++ OCCT in `rotary-occt-worker` for production) and two inference runtimes (PyTorch vs pure-Rust/WASM `rotary-fovnet-core` with batched `sgemm_nt` and `libm`-only math) invites silent drift across OCCT versions and compiler targets.
- Enforce Equivalence Rules 0-9 in lockstep across both codebases:
  - **Rule 0:** Always read raw `Geom_Surface` via `BRep_Tool::Surface` (never `BRepAdaptor_Surface`).
  - **Rule 1:** Compute surface normals via `D1U x D1V` with `TopAbs_REVERSED` flip (never `BRepLProp_SLProps::Normal`).
  - **Rule 5:** Extract AI tensors on `origGraph` (pre-BSpline-split) via `TopExp::MapShapes` so Python and C++ share 1:1 face and edge indexing.
  - **Rule 8:** Compute relative rotations `R_{j->i} = F_i^T F_j`, translations `t_{j->i}`, and `D^(2)(R_{j->i})` in `f64` before casting to `f32`.
  - **Shared tables:** Single-source code generation (`gen_so3_tables.py`) emits identical real spherical harmonic, Wigner-`D^(2)`, and Clebsch-Gordan constants to both `fovnet/so3_tables.py` and `rust/crates/rotary-fovnet-core/src/so3_math.rs`.
- Gate every change on automated mathematical proofs:
  - `verify_equivalence.py --cpp --tolerance 1e-5` across 6 structural STEP fixtures (`c-channel`, `circ`, `HSS_Sq`, `i-beam`, `l-angle`, `round`).
  - Global SE(3) rotation/translation invariance (`< 1e-5`) and Gate 2c discrete re-raycast invariance (`< 2e-2`).
  - `cargo check --target wasm32-unknown-unknown` to guarantee zero native-only leaks into browser inference.

### 5. Versioned `FOVW` Binary Weights and Zero-Regression Deployment
- Dispatch transparently on the self-describing `FOVW` binary header (`v1 | v2` legacy EGAT, `v3` `SO3brep`, `v4` retrained coexistence) inside `FovNetWeights::from_bytes` while preserving the shared 3,076-float calibration block and optional segmentation head flag (`FLAG_HAS_SEG_HEAD`).
- Separate `--raycast-mode exact` (used for `< 1e-5` equivalence gating) from `--raycast-mode bvh` (fast shop-floor extraction) and audit thin/grazing curved-face BVH deltas independently (`--check-bvh`) so speedups never hide geometry regressions.
- Ship sub-second, zero-Python, zero-LibTorch neural B-Rep inference directly inside native desktop and browser WASM builds, keeping CAD recognition offline and deterministic on the shop floor.

## Key Shop-Floor Takeaways
- Drop arbitrarily rotated STEP assembly parts straight into RotaryCAM without manually re-orienting them to the world X-axis first: SE(3)-invariant scaling and `SO3brep` transport preserve profile and feature recognition at any 3D angle.
- Expect higher first-pass recognition accuracy on structural open profiles (C-channel, I-beam, L-angle), small HSS tubing, and thick-plate weld-prep bevels with fewer manual profile overrides.
- Built-in Mahalanobis OOD calibration flags unusual or corrupted CAD solids rather than guessing a wrong profile, protecting cut charts and rotary kinematics from bad automatic setups.
- Pure-Rust and WASM `FOVW` execution runs 100% offline with zero Python or GPU runtime dependencies on the shop computer, backed by `< 1e-5` automated parity against the training pipeline.
