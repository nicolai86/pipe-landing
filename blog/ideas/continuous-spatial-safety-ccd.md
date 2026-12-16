# Blog Post Ideas: Continuous Spatial Safety Prover (`v1.1` #6 — `continuous-spatial-safety-ccd`)

Interesting engineering & shop-floor angles from upgrading RotaryCAM's G-code spatial safety verifier from discrete substep sampling to exact continuous collision detection (CCD) with adaptive Lipschitz bisection and live 3D gouge markers.

---

## 1. "Why Discrete G-Code Verification Tunnels Through 3 mm I-Beam Webs (and How We Proved `< 10 µm` Safety in 11 ms)"
- **Audience:** CAM engineers, CNC post-processor authors, plasma table builders.
- **Core Hook:** A 1,500 mm rapid move sampled at 128 uniform steps has an **11.7 mm blind spot** between samples — wide enough to tunnel completely through a 3 mm I-beam web or a 10 mm hold-down clamp without firing a single warning. Meanwhile, checking rotary collisions only at top-dead-center (`atan2` peaks) misses `0.4–1.2 mm` off-center (`Y != 0`) grazing against a 36 mm torch barrel or 50 mm breakaway collar.
- **Technical Deep Dive:**
  - Why we chose **zero-alloc best-first Adaptive Lipschitz Bisection** (`DELTA_STOP = 1 µm`, `MAX_BISECT_DEPTH = 24`) over Conservative Advancement (avoiding Zeno grazing stalls near tight flanges).
  - The **Minkowski Additivity Trick**: dropping `+ r_c` from $R_{\max}$ (`d_signed(S, B_core ⊕ D(r_c)) = d_signed(S, B_core) - r_c`) collapses centered round pipe to $R_{\max} = 0$, routing routine `A360` rotary cuts straight to an $O(1)$ stack-allocated 6-gon swept hull + Minkowski-difference Cyrus–Beck TOI fast path.
  - Why **never taking the convex hull of concave open structural profiles** (`AngleIron`, `Channel`, `IBeam`) matters: convex decomposition (2–3 boxes) lets the torch safely traverse inside an open channel pocket while catching a `5 µm` flange graze.
  - Real-world performance: **11.09 ms** across a 20,004-line mixed rotary + flat G-code program in release mode.

## 2. "The Golden-Section Plateau Bug That Almost Hid a 10 mm Clamp Collision"
- **Audience:** Computational geometry & numerical optimization engineers.
- **Core Hook:** A great war story from our `< 10 µm` mutation suite (M17): how a single innocent `.max(0.0)` inside a golden-section objective flattened the signed-distance landscape to `0.0` outside a 10 mm clamp on a 1,500 mm rapid, causing golden-section search to discard the clamp interval on iteration 1.
- **Key Lesson:** Keep signed-distance objectives strictly smooth/concave inside optimization loops and clamp to `>= 0` only at the return boundary — and always write adversarial analytical mutation tests (`< 10 µm` grazing, thin-obstacle tunneling, straddling `G18` arcs) alongside happy-path tests.

## 3. "Why First-Contact (`t_entry`) Beats Deepest-Penetration (`t_deepest`) in a 3D CNC Crash Simulator"
- **Audience:** Fabricators, CAD/CAM UX engineers, Three.js developers.
- **Core Hook:** When a rapid move tunnels straight through a hollow tube, the point of deepest penetration (`t_deepest`) sits mid-air inside the empty tube bore. If your 3D simulator drops a red crash pin at `t_deepest`, the operator sees a floating dot in empty space instead of where the torch shield actually smacked the steel wall.
- **Technical Deep Dive:**
  - Dual-witness CCD: using best-first branch-and-bound for `t_deepest` (severity ranking and Z-retract repair hints) paired with a fast leftmost-first DFS on `[t_x0, t_deepest]` for exact first-impact `t_entry`.
  - Parenting the gouge pin to `stockGroup` via `machineToStockLocalPoint` so the impact dot rotates rigidly with the physical tube as you scrub the 3D timeline, while mounting an instantaneous ghost torch wireframe on `machineGroup` at exact `line + contact_t`.

## 4. "Exact Polar-Spiral Arc Bounds (`G17`/`G18`/`G19`) and the `G68` Double-Unrotation Trap"
- **Audience:** CNC controller & post-processor developers.
- **Core Hook:** Two subtle traps in real-world G-code verification:
  1. Naive bounding-box half-width $\frac{1}{2}(Y_{\max} - Y_{\min})$ underestimates midpoint arc deviation by **50%** on a $[0, \pi]$ arc! You must use $\max(s_{\max} - \sin\theta_m,\; \sin\theta_m - s_{\min})$ over exact cardinal-angle extrema.
  2. When a controller uses `G68` coordinate rotation for a skewed plate *and* the CAM engine already attached a `MachineCoordinateFrame` with baked skew, blindly un-rotating `G68` in the linter applies $-2\theta$! Plus why bed-mounted stationary table clamps (`PhysicalMachine` frame) must be checked differently from stock-mounted clamps (`CanonicalStock` frame).
