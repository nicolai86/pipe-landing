# Blog Post Ideas: Making a Plasma CAM Kernel Multi-Process Ready Without Breaking a Single Line of G-Code (`v1.1` #10)

Engineering & architecture story angles for CAM developers, CNC controls engineers, and multi-process fab shops running both plasma and fiber laser tables.

---

## 1. The Hidden Coupling in Every Plasma CAM Engine (And How to Decouple It Safely)
- **Hook:** When you build a state-of-the-art plasma CAM engine, plasma physics naturally leaks everywhere: pierce-crater radius formulas inside the nester, `3.0 mm` torch-barrel clearance inside the 3D collision prover, ATHC voltage-lock windows inside the post-processor, and `amperage`/`cut_voltage` inside every cut preset. The moment you want to add fiber laser support, naive `if is_laser` branches turn the planner into an unmaintainable tangle.
- **Technical meat:**
  - Extracting a zero-overhead `ThermalProcessPhysics` trait + `ProcessPhysics` static enum dispatch inside a `libm`-only, WASM-safe core crate (`rotary-geom-core`) so the browser WASM preview and the native Rust planner share the exact same physics equations.
  - Separating **what changes by process** (`kerf`, `pierce_crater_radius`, `min_lead_in`, `void_lateral_halo`, `edge_start_sense_inset`, `height_control_exit_lock`, `corner_alpha_min`, `CuttingHeadEnvelope`) from **what stays universal** (B-Rep topology, 2D NFP nesting, PCGTSP sequencing, continuous Lipschitz collision proving, and 4-axis kinematics).

## 2. Capacitive Laser Height Sensors vs. Ohmic Plasma IHS: The 4.5 mm Halo Trap
- **Hook:** Everyone knows a fiber laser kerf is tiny (`0.15 mm` instead of `1.5 mm`), so it's tempting to scale every plasma safety margin down by 10x for laser. Do that and you'll slam a $3,000 ceramic capacitive nozzle ring straight into the edge of a cutout.
- **Technical meat:**
  - Plasma uses a mechanical/ohmic torch shield (`~12-20 mm` contact) and arc-voltage THC that dives when crossing a kerf void. Fiber laser uses a **capacitive copper nozzle ring** whose electric sensing field extends `~4.5 mm` laterally around the nozzle tip (`sensor_halo_radius_mm`).
  - Even though a laser kerf is `0.15 mm`, `void_lateral_halo_mm`, `edge_start_sense_inset_mm`, and `height_control_exit_lock_mm` must respect the capacitive sensor's physical halo floor so the Z-axis height controller doesn't lose capacitance and crash on narrow webs or edge starts.
  - Why `corner_alpha_min` must also stay strictly positive (`>= 0.05`) on laser profiles: pulsing/ramping power at sharp corners prevents melt-back without dividing velocity by zero.

## 3. Zero-Drift Schema Evolution: Shipping Phase 0 Multi-Process Foundations With Bit-for-Bit Parity
- **Hook:** The scariest part of refactoring a production CAM engine is accidentally changing a hash, breaking a saved session, or shifting one decimal place in G-code across 19 CNC controller dialects.
- **Technical meat:**
  - Additive wire-schema discipline: adding `process_kind`, `laser_config`, `laser_params`, `ScribeMode::LaserEtch`/`LaserVaporize`, and `TouchOffStrategy::CapacitiveSense` with `skip_serializing_if` plasma defaults so existing plasma JSON, `CutPreset` payloads, and `timeline_state_hash` digests stay 100% byte-for-byte identical.
  - Why `processCapabilities` belongs in a dedicated session detail DTO rather than `machine_snapshot_to_json` (which feeds deterministic replay hashes).
  - Verifying zero-drift mathematically: 1:1 `CuttingHeadEnvelope` vs `TorchEnvelope` equivalence tests, `329/329` coding-key parity checks, and full 19-dialect `fuzz_audit` regression gating before a single laser planner line is written in `v1.2`.
