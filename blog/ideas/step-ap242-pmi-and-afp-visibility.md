# Blog Post Ideas: STEP AP242 PMI Harvesting, Assembly Feature Patterns & Interlock Visibility (`v1.2` #1)

> **Target Audiences:** CAM/CAD software engineers, CNC plasma/laser programmers, weldment fabricators, and SolidWorks / Inventor / Fusion 360 power users.
> **Core Engineering Narrative:** Moving beyond dumb B-Rep geometry: reading CAD manufacturing intent (AP242 GD&T tolerances), recognizing repeated fabrication patterns without hallucinating features, and proving assembly reachability with exact analytic B-Rep ray-casting instead of leaky sphere-tracing.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Why Your Plasma Table Keeps Burning Out H7 Bearing Bores (And How Reading STEP AP242 PMI Fixes It)"

### Hook
Every fabricator has been burned by this: the mechanical engineer drops a `.step` file with a 30 mm H7 press-fit bearing bore or an M10 tapped hole. Standard CAM only sees a circle, cuts it full-size with plasma taper, and ruins the part before it ever reaches the mill or drill press.

### Key Points
- **What STEP AP242 PMI actually carries:** Bilateral tolerances (`+-0.018 mm`), ISO fit classes (`H7`, `g6`), thread callouts (`M8x1.25`), and datum references embedded directly inside modern SolidWorks, Inventor, and Fusion 360 STEP exports.
- **The 5-tier SmartCAM precedence model:** How RotaryCAM respects explicit operator overrides first, then validated CAD PMI, then geometric heuristics, without ever silently ignoring a tight bore (even large `d > 52 mm` bearing housings that naive bolt-hole classifiers miss).
- **The `ReamedPressFit` plasma physics trap:** Why cutting an H7 press-fit bore full-size under Oxygen plasma is almost always a mistake (taper + HAZ hardening destroys reamer life), and why defaulting to a center-spot dimple (or gated undersized drill-prep) saves both the part and the tooling.
- **The 25.4x imperial/metric unit sanity guard:** Real-world CAD exports sometimes mismatch PMI units vs. model geometry. Cross-checking `2*R_nom` (for radius callouts) or `D_nom` against the actual B-Rep cylinder diameter within `[0.5, 2.0]` catches broken PMI automatically instead of mis-gating a healthy cut.

### Visual / Demo Assets
- Before/after feature row screenshot showing an `H7` badge and SmartCAM `CenterSpotDowngrade` decision card.
- Side-by-side G-code diff toggling `Respect CAD PMI tolerances` on/off.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Exact All-Face B-Rep Ray-Casting vs. Sphere-Tracing: Stopping 0.9 mm Baffle Tunneling in Weldment Assemblies"

### Hook
If you try to check whether a weldment mate or tab-in-slot joint is physically reachable using an SDF sphere-tracer, a `0.9 mm` internal baffle plate sitting 50 mm away will disappear between steps. And if you intersect against raw infinite cylinder quadrics, a ray passing cleanly through a laser-cut slot in a round tube will trigger a phantom wall collision.

### Key Points
- **Why `SolidBRep` needs a cached analytic ray index (`CachedRaySolid`):** Indexing every planar face (including tube end-caps and unbent plates), every quadric face (`Cylinder` / `Cone`) with exact $S^1 \times \mathbb{R}$ trimmed UV/wire containment, and Möller-Trumbore fallback on freeform `BSpline`/`Torus` faces.
- **5-point contact-plane ray stencil:** Casting from offset contact stations (`0.35 * r_contact`) past the exit plane (`+0.25 mm`) through a deterministic static `SolidAabbBvh` (Kay-Kajiya slabs sorted by `(t_enter, solid_idx)`).
- **Unified kinematics with bit-exact 15-axis SAT equivalence:** Replacing $O(N^2)$ linear swept-OBB scans in disassembly planning with `SolidAabbBvh::query_swept_aabb_nearest` scaled by $\sqrt{3}$ (`SAT_AABB_L2_TO_LINF_SCALE`) so $L_2$ AABB pruning never misses an $L_\infty$ SAT separation.
- **5-station 3D cut-face stroke clearance & `PlasmaTaperStrokePinch`:** Measuring bidirectional insertion clearance along the actual cut wall (accounting for plasma kerf flare along the slot length while respecting zero rolled-sheet thickness taper).

### Visual / Demo Assets
- Diagram of the 5-point ray stencil hitting a `0.9 mm` baffle vs. passing through a slotted tube opening.
- 3D Assembly Workspace & Fit-Up Packet PDF screenshot showing obscured-mate beacons and deadlock callouts.

---

## Post 3 (Algorithmic Deep Dive): "Assembly Feature Pattern (AFP) Recovery Without Hallucinating Cuts (And Respecting Poka-Yoke Keying)"

### Hook
On a 5-tab weldment, four tabs sit at `0.15 mm` gap and one borderline tab sits at `2.35 mm` due to CAD modeling tolerance. Naive pairwise joint detection drops the fifth tab and misclassifies it as a plain `EndToWall` butt joint. Fixing it with blind pattern extrapolation is even worse: it will hallucinate slots that do not exist in the steel or break intentional Poka-Yoke anti-reversal keying.

### Key Points
- **Two-layer pattern recognition:** Layer 1 circular bolt-circle rings (`circumcircle_2d` with skip-aware $K \in 3..24$ angular harmonics and rotary `x`-band grouping) + Layer 2 post-reconcile AFP (`LinearPeriodic`, `MirroredCongruence`, `CircularPeriodic`) powered by Canonical Representation Graph (CRG) solid congruence across chiral mirrors and 3-face cylindrical pins.
- **Strict non-hallucination contract:** Bounded single-cutout re-probe (`MAX_REPROBES_PER_PATTERN = 4`) requires a verified B-Rep cutout (`feature_index >= 0`), preserves the true measured `signed_gap_mm`, and emits `afp_pattern_outlier_unrecovered` instead of faking a joint when steel is absent.
- **Poka-Yoke anti-reversal guard:** Reusing male-part asymmetry detection (`SYMMETRY_TOLERANCE_MM`) so intentionally asymmetric keying tabs are never "corrected" into symmetric patterns, while `N = 2` pairs emit `LinearPairMetadata` with zero extrapolation.
- **Post-reconcile ordering & Archive v8 determinism:** Why AFP, visibility, and PMI binding must run strictly *after* flat-plate orientation/mirror reconciliation, and how `ROTARY_OCCT_THREADS=1` vs. `4` bitwise Archive v8 parity is enforced in CI.
