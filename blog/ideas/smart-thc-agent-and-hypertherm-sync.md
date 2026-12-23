# Blog Idea: Closing the Loop with Hypertherm SYNC RS485, Cartridge Batching, and 50 Hz Cut-Quality Heatmaps

- **Status:** Draft Outline (`v1.4` #2)
- **Slug:** `smart-thc-agent-and-hypertherm-sync`
- **Target Audience:** CNC plasma shop owners, fabricators, lead programmers, and CAM engineers running Hypertherm Powermax SYNC torches with external THC hardware.
- **Core Theme:** Stop guessing which cartridge is on the torch, stop thrashing consumables across mixed jobs, and turn real THC arc telemetry into actionable cut diagnostics without drowning your CAM session in raw 10 kHz logs.

---

## Working Titles (Zero Em-Dashes)

1. **Closing the Plasma Loop: Hypertherm SYNC Auto-Config, Zero-Thrash Cartridge Batching, and 50 Hz Heatmaps**
2. **No More Wrong-Cartridge Crashes: Fail-Closed G-Code Dispatch for Hypertherm Powermax SYNC**
3. **Why Your Plasma CAM Needs 50 Hz Heatmaps (Not a 10 kHz Telemetry Firehose)**

---

## Opening Hook

Every plasma shop has lost a sheet of plate to the same quiet mistake: the CAM program was posted for a `105A` standard cartridge, the torch still had a `45A FineCut` snapped in from the last bracket job, and nobody caught it until the first pierce blew out or the kerf wandered off tolerance. On top of that, mid-job consumable end-of-life (EOL) forces awkward manual stops, and multi-profile assemblies still get sorted alphabetically instead of by the cartridge already sitting in the torch.

`v1.4` #2 connects RotaryCAM directly to the shop-floor `rotarycut-agent` over RS485 so the CAM engine knows what hardware is actually installed before a single line of G-code leaves the desk.

---

## Section Outline

### 1. One-Click Hypertherm SYNC RS485 Cartridge Auto-Config
- What `POST /process/{id}/hypertherm/sync` reads live over RS485: part number, nominal amperage, process kind (`cut`, `finecut`, `gouge`, mechanized vs. hand torch), gas pressure, active fault code, and remaining equivalent arc life.
- Why raw amperage patching is not enough: RotaryCAM automatically re-matches the shop's calibrated cut chart (`(material, thickness, installed_amps, consumable_type)`) and records the change on the Parametric Timeline (`ApplyHyperthermSyncSnapshot`) so every update is deterministic and undoable.
- Shop-floor takeaway: plug in the agent URL once, save it via the right-hand `⋮` preference menu, and every new job starts from ground truth.

### 2. Fail-Closed Cartridge-Mismatch Blocking (HTTP `409`)
- A dismissible warning banner gets ignored at 4:45 PM on a Friday.
- RotaryCAM now enforces a fail-closed dispatch gate in both Go and Rust (`CARTRIDGE_MISMATCH_BLOCKED`, HTTP `409`) when:
  - A hand torch is mounted on a mechanized job.
  - A gouging or FineCut cartridge conflicts with the active cut chart.
  - An active power-supply fault is present.
  - Installed amperage mismatches the compiled job.
- When an experienced operator genuinely needs to override, they record an explicit acknowledgment on the Parametric Timeline (`#38 SetCompileSafetyOverride` with `override_cartridge_mismatch_ack: true`), leaving a clean audit trail rather than bypassing safety silently.

### 3. Real Compiled `M00` Cartridge-Change Pauses with Ohmic IHS Reset
- Preview strings in metadata do not stop a machine.
- When projected end-of-job wear crosses the shop threshold (default `85%`), RotaryCAM recommends the safest part or stick boundary and compiles a real dialect-safe `M00` pause directly into the `.nc` program via `consumable_pauses.rs`.
- On resume, the post emits a forced ohmic initial-height-sense (IHS) reset (`RC_FORCE_OHMIC_TOUCHOFF`) so a freshly swapped cartridge never inherits stale arc-voltage or torch-height offsets.
- Operators can Undo and Redo the pause from the Parametric Timeline and watch the `M00` block cleanly disappear and reappear in the compiled G-code.

### 4. Cartridge-Grouped Multi-Profile Batching (`#23` / `#40`)
- Traditional BOM batch exports sort strictly alphabetically by profile key, causing unnecessary torch swaps between `65A`, `105A`, and `45A FineCut` sheets.
- With `group_by_cartridge: true`, `OrderBatchesByCartridge`:
  - Schedules the currently installed cartridge group first (`0` initial swap).
  - Groups every remaining profile monotonically by `(amperage, consumable_type, thickness, profile_key)` so each cartridge is installed at most once.
  - Writes a machine-readable `CartridgeBatchManifest` (including `swap_count`) into `00_MANIFEST.json`.
  - Prefixes ZIP folders deterministically (`01_65A_.../`, `02_105A_.../`) so operators run the job straight down the folder list.

### 5. Decimated 50 Hz Cut-Quality Heatmaps (Zero 10 kHz Firehose Bloat)
- Streaming raw 10 kHz THC voltage samples into a browser or SQLite session database destroys load times, bloats backups, and buries real defects under noise.
- RotaryCAM bounds telemetry at `bucket_hz <= 50` and `<= 512` decimated buckets per cut (`{ s_frac, gcode_line, x, y, a, arc_v_delta, z_rms_mm, flags }`), enforced automatically by a WASM-safe runtime IR invariant (`INV_V14_THC_TELEMETRY_DECIMATION_BOUNDS`).
- One event bus (`rotary:thc-heatmap-updated`) drives three synchronized views without bloating core viewer modules:
  - **2D Flat-Sheet SVG** (`.pack-thc-heatmap-overlay-root` with compact HUD pill inside `#flat-sheet-svg`).
  - **3D Simulator** (`thc-heatmap-stock-overlay` mounted onto `sim.stockGroup` via `machineToStockLocalPoint` with a `+0.65 mm` surface lift and click-to-seek cards).
  - **3D CAD Viewport** (colored contour diagnostics).
- Five diagnostic lenses (`severity`, `arc_voltage`, `pierce_transfer`, `z_tracking`, `tip_up_trips`) let fabricators pinpoint bad pierces, corner dives, or warped plate immediately, and persist the preferred default lens across reloads via SQLite and `⋮` preferences.

---

## Proof Points & Assets to Capture for the Final Post

- Side-by-side screenshot of the `65A` EOL pre-flight banner next to the real compiled `M00` pause block in the G-code pane.
- Screenshot of the HTTP `409 CARTRIDGE_MISMATCH_BLOCKED` gate and `#38` override confirmation.
- Terminal/JSON snippet comparing alphabetical batch order vs. `00_MANIFEST.json` cartridge-grouped order (`01_65A_...`, minimized `swap_count`).
- 2D flat-sheet SVG + 3D simulator screenshots switching across `severity`, `arc_voltage`, and `tip_up_trips` lenses.
- Brief callout noting the deterministic loopback simulator used in CI/E2E (`pipe-web/e2e/hypertherm-sync.spec.mjs`) so every release verifies all four workflows end to end with zero physical torch required.

---

## Call to Action

Link to the Hypertherm SYNC setup guide and invite Pro Shop users to test the loopback simulator workflow before wiring up their shop-floor RS485 gateway.
