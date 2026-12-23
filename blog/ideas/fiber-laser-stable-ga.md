# Blog Post Ideas: Stable Fiber Laser GA Across 7 Certified Dialects (`v1.4` #1)

> **Target Audiences:** Fiber laser fabricators, sheet-metal job shops, tube-laser operators, CNC controller integrators, and CAM/post-processor engineers.
> **Core Engineering Narrative:** Graduating all 7 fiber laser controller dialects from Beta to Hardware Verified by fixing controller-crashing dwell and follower bugs, shipping power-tiered 1.5 to 12 kW cut charts with multi-stage pierces, adding dynamic frog-leap kinematics, progressive bay-by-bay skeleton chopping, zero-grind mating face hygiene, a 1-click Qualification Lab, and laser-native gas/energy/optics costing.

---

## Post 1 (Fabricator & Shop-Floor Focus): "7 Certified Laser Posts, Real 1.5 to 12 kW Cut Charts, and Quotes That Actually Track Nitrogen and Lenses"

### Hook
Buying a 6 kW fiber laser is easy; getting clean G-code that does not trigger a Siemens repeat-loop alarm, crash the head into a tipped skeleton, or lose money quoting nitrogen like shop air is the hard part. `v1.4` takes RotaryCAM fiber laser support from Beta to stable GA across seven real controllers.

### Key Points
- **Seven graduated controllers with native height control:** Every laser preset (`SimCNC`, `CypCut / FSCUT`, `Beckhoff TwinCAT`, `FANUC 31i-LB`, `SINUMERIK 840D sl / ONE`, `grblHAL Laser`, and `LinuxCNC Laser`) moves from Beta to `Hardware Verified`. Height control commands now match each controller natively (`CLC(1)/(0)/(2)` + `$A_OUT[1..4]` on SINUMERIK, `M26`/`M27` + `G24` pierce stages on FANUC, `#DISTANCE CONTROL ON/OFF` on TwinCAT, and standalone BCS100 Z suppression on external-follower tables).
- **1-click Dialect Qualification Lab before cutting real plate:** Launch a `100 x 60 mm` test coupon straight from the Machines modal. One coupon exercises true `G02/G03` arcs, multi-stage pierce with focus shift, a `3 x 2` Fly-Cut grid, a `30 deg` acute corner with `0.3 mm` micro-joint, a `LaserEtch` ID block, and a dynamic frog-leap hop, paired with an automated handshake readiness checklist.
- **Curated 1.5, 3, 6, and 12 kW cut charts with reflective interlock:** Over 110 curated presets cover Mild Steel (O2/N2/Air), Stainless (N2), Aluminum (N2), Galvanized Steel (N2/Air), Brass, and Copper. Every preset includes real multi-stage `pierce_stages`, and reflective alloys (Cu/Brass/Al) default to `back_reflection_interlock: true`.
- **Faster travel, safer skeletons, cleaner weld edges:** Dynamic per-hop frog-leap keeps hazard-free rapids down at `3 to 5 mm` while hopping or detouring around tipped scrap. Optional progressive bay-by-bay skeleton chopping clears laser webs as each bay finishes without plasma grounding constraints. Zero-grind mating hygiene keeps pierces and micro-joints off tab-and-slot cheeks and weld mating faces.
- **Laser-native quoting and travelers:** Built-in `rate_fiber_laser` rate card breaks down `N2`/`O2`/`Air` gas consumption in `Nm3`, cutting and standby `kWh`, nozzle wear (by arc hours or pierces), protective lens wear, and scheduled `R2` consumable inspection pauses on both Quote PDF and Shop Traveler PDF.

### Visual / Demo Assets
- Machines modal showing all 7 laser presets marked `Hardware Verified` with the `Qualify Dialect` action button.
- Qualification Lab SVG preview and live compiled SINUMERIK `CLC(` / `G4 F` handshake snippet.
- Cut Charts modal filtered to `Fiber Laser` -> `6 kW` -> `Copper` showing multi-stage pierce and back-reflection interlock badge.
- Quote modal `Fiber Laser Process Cost Breakdown` card side-by-side with downloaded Quote PDF and Traveler PDF operating block.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Eliminating Entire Classes of Fiber Laser Controller Crashes with Runtime IR Invariants and 7-Dialect Oracle Parity"

### Hook
Copy-pasted post metadata, wrong dwell words, and conflicting capacitive follower Z moves are silent killers in multi-dialect CAM. This post walks through how we audited every layer from Lua posts to Rust runtime invariants and Fuzz oracles to lock down all 7 fiber laser dialects before shipping GA.

### Key Points
- **Dwell and follower correctness by construction:** Fixed `base_dialect = "simcnc_laser"` leaks in 5 Lua posts and switched `sinumerik_840d_one` and `beckhoff_twincat` from `G4 P<ms>` to native `G4 F<seconds>` (`P` is subprogram repeat count on SINUMERIK). Added `capacitive_follower_mode` (`ExternalStandaloneOwnsZ` | `ControllerIntegratedClc` | `ExplicitZ`) so BCS100-class heads never receive conflicting absolute Z moves.
- **Dynamic frog-leap (`R1`), bay chop, and halo void-lock:** Extended `TipUpHazardZone` with `estimated_tip_height_mm = min(slat_drop_depth_mm, 0.5 * W_perp_slat)` (capped at `25 mm`) to arbitrate planar detour time vs. Z-lift time. Progressive bay chopping stays strictly gated on `!physics.requires_electrical_grounding()`, injecting detached cells into `active_hazards` at exact emission indices. Capacitive void-lock now covers PVC film pre-passes and remnant sheet void indices.
- **Zero-grind mating face projection:** Projects `AssemblyGraph` B-Rep mating faces and `TabAndSlot` cheeks onto part contours as `ProtectedEdgeSpan` (`source: AssemblyMatingFace`), blocking both lead-in pierces (`SmartCAMForbiddenPierceZone`) and micro-joints/tabs in `auto_tab_policy.rs`.
- **Seven WASM-safe IR invariants and expanded oracle matrix:** Added `rust/crates/rotary-ir/src/invariants_v14_laser.rs` covering follower/Z conflicts, dwell unit mismatches, frog-leap hazard collisions, unlocked void-halo traverses, mating-face pierces/tabs, soft-limit breaches (`w64`), and bay-chop ordering violations. Expanded `w65_laser_dialect_contracts.py` from 2 dialects to all 7 laser dialects alongside `w62`, `w63`, `w64`, `w68`, `phase1_laser.rs`, and `rs274_shadow/dialect_rules.rs`.
- **Full platform parity:** Reserved `preferences.proto` fields `182..=189` with European comma decimal parsing, Timeline undo/redo capture, `pipe-web/mcp/tools_laser_qual.go` MCP tools, and embedded `laser_cut_presets_seed.json` synced between Go and Rust.

### Visual / Demo Assets
- Dialect contract matrix table comparing dwell word/unit, follower mode, shutter/focus commands, and arc format across all 7 dialects.
- Diagram showing progressive X-axis bay chopping emitting `detached_cell` hazards into the dynamic frog-leap planner.
- Table mapping each of the 7 new `invariants_v14_laser.rs` checks to the failure mode it prevents.
