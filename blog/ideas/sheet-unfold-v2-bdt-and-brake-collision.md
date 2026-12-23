# Blog Post Ideas: Sheet-Metal Unfolding v2, Shop Bend Deduction Tables, and 3D Brake Collision (`v1.3` #2)

> **Target Audiences:** Press-brake operators, sheet-metal job shops, DFM engineers, and computational-geometry developers.
> **Core Engineering Narrative:** Shop-calibrated SQLite Bend Deduction Tables (`shop_brake_bdt_curves` with Fritsch-Carlson monotone PCHIP interpolation), AHSS/AR400 tonnage and springback bands, 3D sequential fold-collision search (`FoldTreeCache`), sacrificial back-gauge alignment tabs (`S9`), and strict-ASCII bend-order scribing (`1U`, `2D`).

---

## Post 1 (Fabricator & Shop-Floor Focus): "Dial In Your Real Press Brake Once, Catch Impossible Boxes Before Cutting, and Fold Curved Blanks Square"

### Hook
Generic K-factor charts always lie a little bit once you switch to a worn V-die, a different mill run of 10ga, or AHSS/AR400 plate. Worse, finding out a deep box collides with your straight punch *after* you plasma-cut 40 blanks turns good plate into expensive scrap.

### Key Points
- **Shop-calibrated Bend Deduction Tables (BDT):** Save your real test-bend measurements by material class, thickness, V-die, and punch radius in SQLite. Switch from `K-Factor` to `Calibrated BDT` and your flat-blank cut dimensions shift to match your actual brake.
- **Honest AHSS/AR400 tonnage and springback bands:** Instead of a single optimistic number, Press-Brake Setup Packets report tonnage uncertainty bands (`-10%` to `+35..40%`), Gardiner work-hardening springback ranges `[nom, upper]`, Datsko-Yang crack-strain checks, and dross-side HAZ warnings.
- **Catch closed-box collisions before you pierce:** Sequential 3D fold checking flags `StandardStraight` vs. `Gooseneck` punch clearance issues early, solves a valid bend order, and optionally scribes crisp `1U`, `2D` order marks right on the blank so brake operators never guess.
- **Sacrificial snap-off back-gauge tabs (`S9`):** When a curved or tapered blank refuses to seat flat against the back-gauge fingers, toggle `Auto Sacrificial Gauge Tabs` to synthesize a temporary straight alignment ear on a micro-bridge with a cut-off scribe line.

### Visual / Demo Assets
- BDT drawer screenshot showing measured angle-vs-deduction curve points alongside the updated flat-blank preview delta (`Delta_BD`).
- Press-Brake Setup Packet PDF excerpt showing bend order (`1U`, `2D`), tonnage band, springback `[nom-upper]`, and `S9` snap-off back-gauge tab note on a tapered blank.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Monotone PCHIP Bend Deduction, Coaxial 3D Fold-Sequence Search, and BenDFM Taxonomy"

### Hook
Sheet-metal unfolding fails in production for three quiet reasons: cubic spline overshoot creates negative bend allowance between measured angles, greedy fold checks miss self-collisions on deep inward channels, and mixing tooling limits with intrinsic geometry hides whether a part is unbendable or just needs a gooseneck punch.

### Key Points
- **Fritsch-Carlson monotone PCHIP BDT interpolation:** `press_brake_bdt.rs` interpolates shop-calibrated curves (`<= 32` curves, `<= 32` points) without overshoot, backed by a two-phase async re-unfold when material or thickness changes and snapshotted inside `UpdateSheetUnfold` `config_json` so Timeline replay stays deterministic even if the shop DB mutates later.
- **Bounded 3D sequential fold-collision search:** `fold_collision.rs` and `fold_sequence.rs` evaluate coaxial bend groups in symmetric `+/- alpha/2` bisector frames with hem-safe SAT (`penetration > 0.08 mm`), layering Tier 0 greedy (`< 1 ms` native), Tier 1 branch-and-bound (`<= 256`), and Tier 2 beam search (`W=12`, `<= 256`) over a post-normalization `FoldTreeCache`.
- **BenDFM two-axis feasibility and effort taxonomy:** Separating `IntrinsicGeometry` vs. `ToolingOrSetup` and `DiscreteFeasibility` vs. `ContinuousEffort` lets shops distinguish genuinely impossible geometry from tooling upgrades, paired with a 5-factor bending effort score and pure-math `stick_font.rs` (`rotary-geom-core`) ASCII bend-order scribing.
- **Mechanical and invariant guarantees:** Gap-free `(0, 170)` die-angle partitions, Datsko-Yang fracture strain, `S9` sacrificial tab synthesis (`sacrificial_gauge_tab.rs`), and WASM-safe IR invariants (`IR_S1_SHEET_BDT_NON_MONOTONIC`, `IR_S1_SHEET_FOLD_SELF_COLLISION`, `IR_S1_SACRIFICIAL_TAB_OUTSIDE_BLANK`) guard every output without adding a single external dependency.

### Visual / Demo Assets
- Diagram comparing overshooting cubic spline vs. monotone Fritsch-Carlson PCHIP curve over measured brake test points.
- Search-tree diagram of Tier 0 greedy / Tier 1 B&B / Tier 2 beam search with `+/- alpha/2` bisector frame clearance checks and BenDFM 2x2 taxonomy.
