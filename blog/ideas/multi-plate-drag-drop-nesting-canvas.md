# Blog Post Idea: Bambu Studio-Style Multi-Plate & Multi-Stick Drag-and-Drop Nesting for Plasma & Laser Shops

## Target Audience
Metal fabricators running batch flat-sheet jobs and multi-stick rotary tube weldments who want fast, visual, drag-and-drop control over which parts land on which sheet or tube stick without wrestling with dropdowns or hidden menus.

## Core Hook
3D printing slicers like Bambu Studio and OrcaSlicer made multi-plate layout effortless: you see every build plate at once, zoom/pan around, drag parts between plates, and add or remove plates on the fly. RotaryCAM `v1.2` brings that exact multi-plate & multi-stick workbench to 2D flat-sheet and 1D rotary tube plasma/laser CAM — with live WASM kerf/collision/overflow validation, per-plate locks, and unified Parametric Timeline Undo/Redo.

## Key Technical & Shop-Floor Highlights
- **Unified Zoomable/Pannable Multi-Plate & Multi-Stick Board:** View all active flat sheets or all rotary tube sticks simultaneously in a responsive grid (`1–4` columns) with cursor-centered scroll zoom, Space/middle-mouse pan, and always-enabled `All Plates` / `All Sticks` toggle even starting from a single plate.
- **Drag-and-Drop Across Sheets & Sticks (Plus Drop-to-Create):** Drag parts directly between plates or tube sticks with a floating ghost, live kerf/spacing/collision/OOB/length-overflow badges, per-plate Lock/Unlock, `+ Add Sheet` / `+ Add Stick`, trailing `+ Drop Here for New Sheet/Stick` dropzones, and safe empty-plate removal with full index compaction.
- **Parametric Timeline & 3-Dot Defaults:** Every plate add/remove, lock toggle, and cross-plate/cross-stick move records a deterministic `TimelineOpPayload` (`AddPackPlate`, `RemovePackPlate`, `SetPackPlateLock`, `SetPackEntryPlacement` with exact `piece_uid` occurrence tracking) so Undo/Redo restores both layout and compiled G-code identically, and all 4 canvas defaults (`default_multi_plate_view`, `canvas_snap_enabled`, `canvas_show_collision_halos`, `canvas_grid_columns`) persist via right-hand `⋮` default menus.

## Suggested Title Angles
1. *Why Plasma & Laser Nesting Should Feel Like Bambu Studio*
2. *Drag-and-Drop Parts Across Sheets & Tube Sticks with Live WASM Collision Checks and Timeline Undo*
3. *Building a Multi-Plate & Multi-Stick Nesting Workbench for Real Metal Shops*
