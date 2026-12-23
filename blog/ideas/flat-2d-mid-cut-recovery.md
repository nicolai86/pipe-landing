# Blog Post Ideas: Flat 2D Mid-Cut Recovery ("Start From Cut #N") (`v1.2` #14)

> **Target Audiences:** Plasma and laser table operators, job-shop leads, CNC post-processor engineers, and state-machine architects.
> **Core Engineering Narrative:** Deterministic 1-based cut-contour slicing (`rotary-post-core/src/compiler/recovery.rs`) emits a standalone recovery `.nc` file with full preamble, skipped-void THC tracking, reset modal cut state, and zero mutation to `timeline_state_hash` or session cache integrity.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Blown Tip at Cut #27 of 40? Download a Clean Recovery Program Without Saving Over Your Good Parts"

### Hook
Everyone who runs a plasma or laser table has watched part 27 of a 40-part sheet misfire, blow a nozzle, or lose arc because a slug tipped up. Editing G-code by hand in Notepad to delete 1,800 lines while hoping you kept `G21`, `G90`, work offsets, and safe Z is how you gouge half a sheet of fresh plate.

### Key Points
- **Click the contour, grab the recovery file:** Open the 2D Nesting Canvas or Simulator, click the contour where you want to restart (or type `Start from Cut #N`), preview cuts `1..(N-1)` dimmed in dashed slate, and download a dedicated `<stem>_sheet<K+1>_recovery_cut<N>.<ext>` file so nobody mixes it up with the full sheet program on the USB stick.
- **Full safe startup every single time:** The recovery `.nc` emits the full machine preamble (`G20`/`G21`, `G90`, `G17`, `G54`, `G68` skew if active), gas/power setup, safe-Z retract, and an unmistakable banner comment telling the operator which cuts were skipped.
- **Cut #N starts cleanly from scratch:** No sketchy mid-contour arc-on. RotaryCAM forces a fresh rapid to Cut `#N`'s start XY, a full IHS touch-off or capacitive probe, full pierce dwell, and full lead-in before resuming the contour.
- **Prior cuts stay protected from torch dives:** Even though cuts `1..(N-1)` are skipped in the output, your table still locks THC across those already-cut voids if Cut `#N` traverses over them.

### Visual / Demo Assets
- Screenshot of the recovery bar in the Simulator showing skipped cuts dimmed in dashed slate, Cut `#N` highlighted in amber, and the `Download Recovery .nc` button.
- Annotated header diff comparing a full-sheet `.nc` preamble against a recovery `.nc` header with its skip banner and optional `M0` sheet-datum verify hold.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Non-Mutating Mid-Cut G-Code Slicing With Preserved Void-Tracking and Cache Isolation"

### Hook
Naive "drop the first N lines" G-code restart breaks modal invariants immediately: lost `G68` plate skew, stale feedrates, skipped scribe swaps, missing `N`-block restart headers, and THC void trackers that forget cuts `1..(N-1)` already left holes in the plate. And mutating session state for a transient restart ruins timeline hashing.

### Key Points
- **Post-stage slicing after full Stage 1 to 3 planning:** `compiler/recovery.rs` walks `program.pieces` -> `piece.items` in execution order, assigning sequential 1-based `cut_index` values to every non-empty `PieceItem::Feature(plan)` and exporting a `CutIndexEntry` manifest (`cut_index`, `piece_index`, `feature_id`, `label`, `op_kind`, `first_xy_mm`, `gcode_start_line`).
- **Void tracker stays hot for skipped contours:** While suppressing emitted G-code lines and empty `PieceGroup` headers for cuts `1..(N-1)`, the compiler still registers those skipped contours inside `self.void_tracker` so THC void-crossing locks remain 100% accurate over previously severed stock.
- **Guaranteed modal reset at Cut #N:** Before emitting Cut `#N`, `invalidate_modal_cut_state()` clears cached state and sets `self.last_operation_kind = None`, forcing explicit rapid, touch-off, pierce, full lead-in, and scribe/consumable activation sequences. Out-of-range indices (`0` or `> total_cuts`) fail explicitly with `CamError` (`invalid_recovery_cut_index`).
- **Zero timeline mutation and isolated cache keys:** Passing `start_from_cut_index` as a request-scoped option hashed into `StickGCodeCacheKey.dialect_hash` leaves `compute_timeline_state_hash(session)` bit-identical, adds zero Undo/Redo noise, and backs automatic WASM-safe IR invariants confirming zero `M3` pierces on skipped cuts.

### Visual / Demo Assets
- Compiler flow diagram showing `MachiningProgram` -> `CutRecoveryIndex` -> skipped void registration -> `invalidate_modal_cut_state()` -> full preamble + Cut `#N..M` + footer.
- `StickGCodeCacheKey` isolation diagram comparing `timeline_state_hash` (unchanged) vs. `dialect_hash` (includes `start_from_cut_index`).
