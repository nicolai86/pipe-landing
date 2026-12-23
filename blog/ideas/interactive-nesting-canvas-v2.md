# Blog Post Ideas: Interactive Nesting Canvas v2: Calibrated Slats, Live Pierce Diagnostics, and MCP Parity (`v1.3` #15)

> **Target Audiences:** Plasma table operators, interactive nesting users, imperial/metric shop technicians, and WASM / MCP automation engineers.
> **Core Engineering Narrative:** Closing out Interactive Nesting Canvas v2 by wiring profile-gated WASM live pierce/tab diagnostics (`< 4 ms` drag feedback), calibrated slat-grid overlays with unit-safe popovers, dedicated Timeline variants (`#46` to `#48`) for manual bridges, scrap cuts, and slat phase, Stage 3 invariants, and full MCP parity.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Line Up Your Real Table Slats, Drag a Manual Bridge in One Second, and Stop Piercing on Steel You Already Cut"

### Hook
Even a great auto-nester cannot know that you shifted a worn slat bar half an inch to the left or that you want one quick diagonal scrap cut to drop a heavy skeleton in two pieces. Interactive Nesting Canvas v2 puts those everyday shop tweaks directly under your cursor with live feedback before you touch the controller.

### Key Points
- **Match the overlay to your actual table slats:** Open the Slat Calibration Popover to enter your real slat bar width (`3.2 mm` default), angle, and phase offset, and save them as your shop default via the 3-dot menu. All inputs convert cleanly between Metric and Imperial so there are zero `25.4x` surprises.
- **Drag manual chain bridges and post-part scrap cuts:** Link two parts manually to save a pierce, or drop a diagonal scrap cut right where you want the skeleton broken apart. Every manual scrap cut is guaranteed to run strictly after all good parts are severed.
- **Smart live pierce warnings tuned to your stock profile:** Dragging a pierce or tab point gives instant profile-aware warnings: flat plate shows pierce-crater, acute corner (`< 60 deg`), and tip-up detour alerts; closed HSS tubes show chuck and ERW weld-seam alerts with zero slat clutter; open angle/channel/I-beam profiles show chuck and flange-tip alerts with zero ERW false alarms.
- **Every canvas tweak undoes cleanly:** Manual bridges, scrap cuts, and slat calibrations each record their own clean parametric timeline step, so one click of Undo reverts right back to your pre-bridge cut plan.

### Visual / Demo Assets
- Multi-sheet toolbar screenshot showing the Slat Calibration Popover and calibrated slat overlay beside a dragged manual chain bridge and diagonal scrap cut.
- Three-panel comparison of live pierce diagnostics HUD on Flat Plate (crater + slat detour), Closed HSS (chuck + ERW seam), and Open AngleIron (chuck + flange tip).

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Closing the WASM-to-MCP Loop: Typed Timeline Ops, Zero-Round-Trip Drag Diagnostics, and Stage 3 Bridge Invariants"

### Hook
Interactive canvas tools often drift into second-class UI-only state that breaks undo history, drifts across unit systems, and stays unreachable from headless automation. Finishing Canvas v2 means wiring every already-shipped WASM kernel (`CAP_UNIFIED_HAZARD_CDE` through `CAP_DRAG_BRIDGE_CROP`) into typed Timeline replay, Stage 3 invariants, and gRPC MCP tools.

### Key Points
- **Zero-round-trip live pierce diagnostics in `cad-viewer-pierce-diag.js`:** Extracted from `cad-viewer-interact.js` (`1,984L`) to respect the `2,000L` ceiling, the HUD calls `wasm_eval_pierce_diagnostics` directly on drag (`< 4 ms` inside WASM, zero server round-trips) and routes all coordinates through `window.RotaryUnits`.
- **Typed Timeline variants `#46` to `#48` replacing coarse catch-alls:** `SetManualChainBridges`, `SetManualScrapCuts`, and `UpdateTipUpSlatCalibration` live in the new `timeline_replay/ops_pack_interactive.rs` split (keeping `ops_cam_pack.rs` under `2,000L`), each coalescing cleanly by key and firing `HX-Trigger: rotaryTimelineUpdated`.
- **WASM-safe Stage 3 physical invariants (`invariants_v13_interactive.rs`):** Every manual bridge must meet `width >= minimum_physical_bridge_width_mm(k, t)` and remain mutually exclusive with CLC on that sheet; every manual scrap cut must run strictly after part severs with `on_plate_start_pt` inset `>= edge_start_ihs_inset_mm(k)`; and the active `piece_uid` multiset cannot duplicate across sheets or sticks.
- **Full MCP automation parity:** `pipe-web/mcp/tools_pack.go` extends `configure_pack` with `manual_chain_bridges`, `manual_scrap_cuts`, and `flat_tip_up_avoidance` calibration fields plus dedicated `manage_manual_bridges` / `manage_manual_scrap_cuts` authoring, verified by Go behavioral tests proving compiled G-code pierce reduction and post-part scrap ordering.

### Visual / Demo Assets
- End-to-end parity diagram connecting WASM `plasma_preview_ffi.rs` -> `cad-viewer-pierce-diag.js` -> Timeline `#46` to `#48` -> `invariants_v13_interactive.rs` -> MCP `tools_pack.go`.
- Test matrix excerpt comparing UI drag actions vs. MCP calls producing identical compiled G-code pierce counts and scrap-cut order.
