# Blog Post Ideas: Multi-Job Shared-Stock Batch Nesting and Gloved-Hand LAN 3D Weld Travelers (`v1.3` #7)

> **Target Audiences:** Job-shop owners, production planners, welding leads, and full-stack CAM / SQLite systems engineers.
> **Core Engineering Narrative:** Pooling parts from multiple customer sessions onto shared sheets or rotary sticks with automatic `JOB#-PART#` scribing and exact-cent pro-rated split Quote PDFs, paired with an offline LAN tablet route (`/weld/{process_id}`) launched from traveler QR codes to track `Cut -> Tacked -> Welded` progress in SQLite.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Stop Wasting Half-Sheets Between Customer Jobs (and Ditch Paper Checklists at the Weld Table)"

### Hook
Running three separate 1/4-inch mild steel jobs on three half-empty sheets burns drop space and eats your margin. Then after the parts come off the table, the welder spends twenty minutes hunting through a stack of flat plates with a faded printout trying to figure out which gusset mates to which beam.

### Key Points
- **Pool matching jobs onto one sheet or stick:** Select parts from multiple customer orders with the same material, thickness, and profile, and nest them together in a single run to squeeze out maximum yield while keeping remnants intact.
- **Automatic `JOB#-PART#` scribing for instant sorting:** Every part carries its own interior scribe mark like `J104-P12`, so operators drop cut pieces straight into the right customer bin without pulling out a sharpie.
- **Fair, exact-cent split quoting per customer:** Each customer gets their own Quote PDF billed for their actual share of steel, kerf skeleton, pierces, cut time, and gas, with remnant credit allocated proportionally so all customer subtotals match the batch total within `$0.01`.
- **Scan a QR code, run the weld table with gloves on:** Point any shop tablet at the traveler QR code to open `/weld/{process_id}` over your local LAN (no internet needed). Tap `P12` or the 3D part itself to light up its mating steel and seam, then tap big `56x56 px` `Cut`, `Tacked`, and `Welded` buttons that save even if the shop Wi-Fi blinks.

### Visual / Demo Assets
- Shared-sheet nest preview showing parts from `J001` and `J002` with interior `J001-P1` and `J002-P1` scribe marks.
- Side-by-side split customer Quote PDFs and combined Production Batch Traveler PDF with sort bins.
- Tablet screenshot of `/weld/{process_id}` showing high-contrast `Cut` (cyan), `Tacked` (amber), and `Welded` (emerald) controls beside the 3D mating-part highlight.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Exact-Cent Hamilton Cost Splitting Across Merged Sessions and Offline-First LAN 3D State"

### Hook
Multi-job nesting looks simple until you have to preserve per-job provenance across session eviction, guarantee zero scribe collisions on shared nests, keep customer quote arithmetic reconciled to the penny, and expose a shop-floor tablet UI without widening your CAM mutation surface.

### Key Points
- **Synthetic batch session composition with hydration:** `CreateMultiJobBatchSession` hydrates any RAM-evicted source sessions via `HydrateSessionFromStore`, tags additive `StockInfo` provenance fields (`source_job_id`, `source_customer_name`, `job_part_label`), and feeds 100% of the existing 2D VNS/compact nester, 1D `TubeStickNester`, and `PartLabelPlacer`.
- **Largest-remainder cent allocation for split quotes:** `shopsuite/quote_split.go` prorates gross sheet/stick cost by exact net area (2D) or net length (1D) plus shared kerf/skeleton overhead, bills direct pierce/cut-time/arc-on/gas/electricity per customer, credits remnants proportionally, and uses largest-remainder rounding so `sum(CustomerSubtotals) === BatchSubtotal` to the exact cent.
- **Stage 3 provenance and stock-mixing invariants:** `S3_BATCH_JOB_SCRIBE_COLLISION` verifies every tagged part emits a unique `JOB#-PART#` scribe strictly inside its own interior without cutout intrusion, and `S3_BATCH_MIXED_STOCK_MISMATCH` blocks pooling incompatible alloys, thicknesses, or profiles.
- **Scoped offline-first tablet architecture:** `/weld/{process_id}` serves zero-CDN embedded `three.js` and RCM1 binary meshes (`< 150 ms` on LAN tablets), backed by SQLite `weld_part_status` with optimistic concurrency and a `localStorage` write-through sync queue. Routes remain strictly read-only for geometry so weld-table tablets can never mutate CAM settings.

### Visual / Demo Assets
- Data-flow diagram linking `production_batches` SQLite tables -> `CreateMultiJobBatchSession` -> `quote_split.go` -> split PDFs + `/weld/{process_id}`.
- Example JSON payload of `GET /api/weld/{process_id}/state` showing mating pairs, part codes, and `weld_part_status` optimistic concurrency tokens.
