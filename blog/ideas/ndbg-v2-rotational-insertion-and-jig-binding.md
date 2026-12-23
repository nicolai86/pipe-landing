# Blog Post Ideas: Smarter Assembly Sequencing and Egg-Crate Welding Jigs That Unbind After Welding (`v1.3` #4)

> **Target Audiences:** Structural weldment fabricators, fixture and jig builders, tab-and-slot designers, and computational geometry / CAM engineers.
> **Core Engineering Narrative:** Upgrading NDBG disassembly sequencing with subassembly escapes, synchronized motion, fixtureless Coulomb friction equilibrium, and tilt-and-pivot rotational insertion, paired with a compliant CCP post-weld jig-binding verifier, AND/OR fastener extraction planning, and SE(3)-invariant ECO provenance rebinding.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Why Your Flat-Pack Welding Jig Locks Up After Tack-Up (and How to Design Slots That Lift Clean)"

### Hook
Every fab shop has burned an hour beating a welded frame out of a slotted egg-crate jig with a dead-blow hammer. Heat shrinks the weldment, a slightly crooked crane pick jams the tube into the saddle walls, and suddenly a 10-minute fixture teardown turns into a grinder job.

### Key Points
- **Stopping post-weld wedging before you cut plate:** RotaryCAM simulates uneven crane pulls (1 nominal plus 6 worst-case eccentric hoist corners) and thermal pin expansion (`40 K` to `120 K`) so tight saddles flag binding hazards before a single sheet hits the slats.
- **One-click asymmetric saddle relief:** Enabling auto-remediation widens and drafts the loaded cheek while keeping the datum cheek true, so your weldment stays accurately located during welding and still lifts straight out afterward.
- **Unpin, slide, lift order built into the Fit-Up Packet:** Gloved-hand clearance checks confirm there is room to pull hitch pins and R-clips on both sides, and the printed packet plus 3D preview walk welders through `UnpinFastener -> SlidePlate -> LiftWeldment` step by step.
- **Fixtures and frames that actually go together on the bench:** Interlocking closed frames get tilt-and-pivot insertion hints and bench-tacked subassembly groupings instead of losing their captive tabs to a naive straight-line collision check.

### Visual / Demo Assets
- 3D jig fixture preview screenshot showing the binding-cheek heat overlay and hitch-pin gloved-hand clearance capsules.
- Side-by-side G-code contour overlay comparing a straight symmetric saddle vs. an auto-remediated asymmetric drafted saddle.
- Fit-Up Packet PDF page highlighting tack stability callouts and multi-stage jig extraction steps.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Contact-Manifold Rotational Insertion, Delassus-PGS Binding Checks, and ECO-Safe Provenance Rebinding"

### Hook
Purely translational disassembly graphs stall on real steel assemblies: closed frames that require a slight rock-and-pivot to seat captive tabs, paired plates that must slide together, and welded fixtures that bind under hoist eccentricity. Solving all three inside a deterministic, `wasm32`-clean Rust pipeline demands tight convex kernels and strict fallback gating.

### Key Points
- **Hardened deterministic `tiny_lp.rs` for NDBG v2 escapes:** A bounded-variable `f64` Simplex solver (Harris two-pass ratio test, Bland degeneracy rule after 8 pivots, LU refactorization every 25 pivots, `< 1e-8` primal/dual certification) drives both synchronized coordinate-motion escapes (`<= 25 kg`, `<= 3` parts) and 8-sided Coulomb friction-cone static equilibrium checks (`< 0.03 ms` for 12-row `IncrementalTackPerStep`).
- **Gated tilt-and-pivot rotational insertion:** Only after translational and subassembly escapes fail does `rotational_insertion.rs` run ISO 9013 multi-tab 8-corner prism binding checks, analytical contact-edge pivot sweeps (`< 1.5 ms`), and a bounded deterministic manifold-guided RRT (`400` nodes, `1,200` iterations, `< 15 ms` native) with certified micro-step poses.
- **Compliant CCP wedging solver and AND/OR extraction graph:** `frictional_contact.rs` pairs damped semismooth Newton `6x6` Cholesky settling with 5-DoF Delassus-PGS and 14-step bisection to catch Whitney wedging on asymmetric cheek saddles. `extraction_graph.rs` models fastener-centric AND/OR extraction with lazy `AxialEndStop` promotion and Partial-Order Reduction (`<= 2,048` states).
- **SE(3)-invariant DAG provenance rebinding and spatial finish lowering:** When an ECO revises part IDs, `provenance_rebind.rs` matches 1-hop neighborhood signatures using deterministic integer Kuhn-Munkres assignment with bilateral ambiguity rejection. Six-stage `sha2` digest early-cutoff receipts and finish-mode clearance lowering keep duplex HDG/powder clearances synchronized without invalidating unrelated stages.

### Visual / Demo Assets
- Solver pipeline diagram mapping `tiny_lp.rs` -> `scc_escape.rs` -> `static_equilibrium.rs` -> `rotational_insertion.rs` and highlighting the `wasm32` boundary.
- Benchmark table of solver budgets (`tiny_lp` 6-row `< 0.015 ms`, Tier C1 `< 1.5 ms`, Tier C2 `< 15 ms`, Jig CCP + AND/OR `< 10 ms` native / `< 30 ms` WASM).
