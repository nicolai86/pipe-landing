# Blog Post Idea: Making a Plasma CAM Kernel Speak Fiber & CO2 Laser — Plus Auto Cutout Drop-Partitioning

## Target Audience
Job-shop fabricators adding a fiber laser alongside an existing CNC plasma table, multi-process metalworking shops, and CAM engineers curious how thermal cutting physics (kerf, swirl chirality, electrical grounding, slat tip-up, and choked-flow assist gas) generalize cleanly across plasma and laser.

## Core Hook
Most plasma CAM software bakes air-plasma assumptions (`1.5 mm` kerf, mandatory swirl chirality, electrical skeleton grounding, `1.5t` small-hole floors, `240 * I / t^1.15` cut charts) into every planner function. RotaryCAM `v1.2` threads a pure `&dyn ThermalProcessPhysics` interface across nesting, pierce selection, lead-ins, micro-joints, skeleton dicing, cut charts, and ShopSuite quoting — and ships Auto Cutout Drop-Partitioning to chop tip-up-prone slugs before they can ever wreck a plasma shield or low-standoff laser nozzle.

## Key Technical & Shop-Floor Highlights
- **Auto Cutout Drop-Partitioning (`cutout_drop_partition.rs`):** Detects tip-up-prone interior cutout slugs relative to the active slat pitch and synthesizes interior chop strokes strictly *before* the parent cutout contour, protecting Matryoshka nested parts, nudging off slat bars, injecting capacitive height-lock windows across Pass 1 kerfs, and suppressing false tip-up rapid detours once the slug is safely diced.
- **Process-Polymorphic Planners:** A single `&dyn ThermalProcessPhysics` trait switches seamlessly between plasma (`3.0 deg` taper, swirl-gated serpentine, grounded cell-dual skeleton BFS, `1.5t` small-hole guard) and fiber/CO2 laser (`0.15 mm` kerf, `0.35 mm` snap-out micro-joints, `0.35t` holes, bidirectional serpentine without bevel warnings, travel-optimal ungrounded skeleton dicing, zero-HAZ bend scribes).
- **Polymorphic Cut Charts & ISO 6358 Choked-Flow Assist-Gas Quoting:** Ships starter `1.5 kW` to `12 kW` Fiber and `150 W` CO2 cut charts via an idempotent SQLite migration, `0.001 mm` laser kerf interpolation, distinct Copper/Brass/Galvanized material buckets, ISO 6358 choked-flow N2/O2 assist-gas costing + kWh + optics wear on `ShopRateCard`, and generalized `PROCESS & CONSUMABLES SETUP` Shop Traveler PDFs.

## Suggested Title Angles
1. *Why Large Cutout Slugs Destroy Laser Nozzles (and How Auto Drop-Partitioning Fixes It)*
2. *One CAM Kernel for Plasma and Fiber Laser: Threading Thermal Physics Instead of `if is_laser`*
3. *Pricing Fiber Laser Jobs Accurately with ISO 6358 Choked-Flow Assist-Gas Math*
