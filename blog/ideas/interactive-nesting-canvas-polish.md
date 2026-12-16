# Blog Post Ideas — Interactive Nesting Canvas Polish (`v1.1` #2)

> **Audience:** CNC plasma fabricators, nesting operators, and CAM / WebAssembly systems engineers.  
> **Tone:** Candid, first-principles shop-floor & geometry engineering (open technical storytelling without open-sourcing code).

---

## Idea 1: "One Rust CAM Kernel, Two Runtimes: How We Killed Preview-to-G-Code Drift With `wasm32`"
- **Hook:** Most browser-based nesting tools show you a "pretty good" JavaScript preview on screen, then run a completely different C++ or Python engine on the server to emit G-code. That's how a green checkmark in the UI turns into a tipped-up slug crashing your plasma torch on the table.
- **Technical Deep-Dive Angles:**
  - **Zero-Dependency Shared Geometry Core (`rotary-geom-core`):** Extracting tip-up physics (`plasma_tipup.rs`) and kerf/pierce floor equations (`plasma_physics.rs`) into a pure-Rust, zero-IO crate compiled into *both* the native G-code planner and the browser's `wasm32` bundle.
  - **`< 1e-6 mm` Parity:** Why Tier 1/2/3 rapid detours, `TorchBarrel` Z-escalation, pierce-crater clearance checks, and drag-line bridge/crop validation produce the *exact* same numbers while dragging at 60 FPS as when exporting G-code.
  - **Capability Bitmasks Over Fragile Version Checks:** How a tiny `wasm_interactive_capabilities()` bitmask lets the frontend gracefully detect newly built WASM features without silent regressions.
- **Takeaway for CAM Engineers:** Stop maintaining a lossy JS twin of your CAM kernel—compile the real physics to WASM once.

---

## Idea 2: "The Physics of Plasma Tip-Up (and Why Calibrated Table Slats Still Need a 3 mm Warpage Margin)"
- **Hook:** You drop a 1/4" bracket out of a nest and it tilts up 15° like a shark fin right into your next `G0` rapid. Even if you measured your slat spacing to the millimeter, real plasma slats bow thermally by `±4–10 mm` and grow asymmetric dross cones.
- **Technical Deep-Dive Angles:**
  - **CoG vs. Slat Support Polygons:** How we evaluate whether a cut slug's center of gravity is actually supported by adjacent slats—and why subtracting a `3.0 mm` `slat_positional_uncertainty_mm` inset prevents false-safe tip-up suppression on warped tables.
  - **Three-Tier Rapid Detours & `TorchBarrel` Escalation:** Explaining Tier 1 (safe-height rapid), Tier 2 (lateral skirt detour around a hot slug), and Tier 3 (full `TorchBarrel` Z-retract when detours can't clear a dense nest) directly on the interactive sheet canvas.
  - **Why Pierce-Crater Radius Matters:** Checking existing lead-in/lead-out pierce craters with their full `0.5 * d_pierce_min(t, k)` radius instead of thin centerline segments—because crossing an existing crater blows out arc transfer mid-cut.
- **Takeaway for Fabricators:** Visual tip-up & slat overlays turn invisible torch-collision traps into obvious amber/red badges *before* you walk out to the table.

---

## Idea 3: "Live 'Pack Tighter' Streaming Over SSE Without Stalling the Shop PC"
- **Hook:** Operators hate clicking "Auto-Nest" and staring at a frozen spinner for 4 seconds while the backend searches for a tighter layout—especially when they change their mind mid-search and grab a part to move it by hand.
- **Technical Deep-Dive Angles:**
  - **Lock-Free `SharedIncumbent` Across Rayon Threads:** How parallel NFP compaction workers publish rate-limited (`>= 100 ms`) improvements to a `Sync` snapshot hook without serializing the search loop.
  - **The Tonic + Rayon `CancelOnDrop` Trap:** Why closing a browser `EventSource` drops the gRPC stream receiver, *not* the `spawn_blocking` Rayon pool—and how a 15-line RAII `CancelOnDrop` guard (`Arc<AtomicU8>`) halts Rayon compaction within `< 1 ms` the instant the user clicks Cancel or starts dragging a part.
  - **Exact SVG Delta Matrices for Mirrored, Y-Inverted Canvases:** Why applying raw `(x, y, theta)` transforms to pre-baked SVG `<path d>` elements double-applies the pose, and how transmitting `initial_poses` alongside streaming poses lets the browser apply the exact rigid/reflection delta $\mathbf{M}_\Delta = \mathbf{M}_{\text{stream}} \cdot \mathbf{M}_{\text{initial}}^{-1}$ at 60 FPS.
  - **Optimistic `layout_revision` Concurrency & Zero-Mutation Cancel:** Ensuring Cancel never touches session state and Accept can never clobber a coalesced part-quantity edit that landed mid-stream.
- **Takeaway for Systems Engineers:** Responsive CAM UX is as much about cancellation semantics and coordinate-space math as it is about NFP algorithms.

---

## Idea 4: "Diagonal Scrap Cuts, Swirl-Consistent Micro-Bridges, and the Double-Inset IHS Trap"
- **Hook:** Drawing a diagonal scrap-cut line across a skeleton in a nesting UI looks like a 10-line feature. On a real plasma table, it's three physics bugs waiting to happen: probing off the plate, diving the torch into the slats on exit, and flipping your bevel quality on bridged parts.
- **Technical Deep-Dive Angles:**
  - **The Diagonal IHS Double-Inset Bug:** When a scrap cut enters a plate edge at angle $\alpha$, the ohmic touch-off probe must advance $d_{\text{advance}} = d_{\text{ihs}} / \sin(\alpha)$ along the cut vector (and auto-downgrade grazing `< 25°` entries to an interior pierce). If the post-processor then applies its *own* orthogonal edge-start inset on top, you double-advance into clamps or probe air—solved via `PlannedPath.explicit_ihs_probe_pt`.
  - **Breakout ATHC Voltage-Lock:** Why every scrap cut that exits off the sheet edge or into a remnant void needs an automatic THC freeze window ($\ge \max(2 w_k, 6.0\text{ mm})$) so the arc-voltage spike at breakthrough doesn't slam the torch shield into the slats.
  - **Swirl-Consistent Twin-Rail Micro-Bridging:** Why outward kerf offsetting requires CCW math while right-hand plasma swirl rings demand CW exterior motion—and why thick plate (`t >= 10 mm`) needs micro-fillets ($R \ge 0.25 w_k$) and corner slowdown hints at bridge transitions so trailing plasma lag doesn't undercut the bridge web.
- **Takeaway for Fabricators & CAM Developers:** Drag-line manual bridges and diagonal scrap cuts only feel effortless on the shop floor when the planner enforces every IHS, ATHC, and swirl-direction invariant underneath.
