# Blog Post Ideas — Plate Skew & 2-Point Sheet Alignment (`v1.1` #1)

> **Audience:** CNC plasma fabricators, shop owners, and CAM / post-processor engineers.  
> **Tone:** Candid, first-principles shop-floor & geometry engineering (open technical storytelling without open-sourcing code).

---

## Idea 1: "Why `G68` Breaks Plasma IHS on 16 Out of 19 CNC Controllers (and How We Built Safe 2-Point Plate Alignment)"
- **Hook:** You drop a 400 lb 1/2" steel plate onto the water table with a forklift. It's 2.4° crooked. Pushing it square bends your slats — so you want 2-point sheet alignment. Every textbook says "just emit `G68 X0 Y0 R2.35`." Here's why blindly emitting `G68` crashes plasma torches on Mach4, UCCNC, LinuxCNC, MASSO, and FireControl.
- **Technical Deep-Dive Angles:**
  - **The Plasma IHS (`G92 Z0`) vs. `G68` Conflict:** Why floating-head ohmic touch-off (`G31`/`G38.2` + `G92 Z0`) interacts badly with active coordinate rotation on most hobby & mid-market controllers, leaving only 3 IHS-safe native-`G68` dialects (`SimCNC 3.6+`, `Centroid Acorn` Regime A, `FlashCut` Mode 1) while 16 others need baked XY math.
  - **The `PreserveController` Trap:** Why shops that *already* use their controller's built-in 2-point alignment wizard get burned when a CAM post-processor emits boilerplate `G69`, `G92 X0 Y0`, or `G52 X0 Y0` in the preamble/footer — silently wiping their alignment right before the first pierce (or right before a re-cut!).
  - **Bonus War Story:** Auditing 19 dialects caught a subtle indexed-tile `G92 X0 Y0` bug in Starfire/Fangling posts.
- **Takeaway for Fabricators:** How `Auto` picks native `G68` only when it's provably IHS-safe, falls back to exact baked XY everywhere else, and offers `Preserve Controller Alignment` when your controller already owns the rotation.

---

## Idea 2: "The Hidden Floating-Point Bug That Halts Strict CNC Controllers When You Rotate a `G2`/`G3` Arc"
- **Hook:** Rotate a square bracket by `90°` and every floating-point coordinate is an exact swap or sign flip. Rotate a plasma nest by `2.35°` in inch mode (`G20`), and LinuxCNC / QtPlasmaC / Centroid Acorn will halt mid-sheet with `"Radius to end of arc differs from radius to start."`
- **Technical Deep-Dive Angles:**
  - **The Irrational Rotation Math:** `cos(2.35°)` and `sin(2.35°)` are irrational. Quantizing rotated `(X_start, Y_start)`, `(X_end, Y_end)`, and incremental `(I, J)` independently to `0.0001"` (`0.00254 mm` per LSB!) creates up to $\sqrt{2} \times \text{LSB} \approx 0.0036\text{ mm}$ radial error between $R_{\text{start}}$ and $R_{\text{end}}$ — exceeding strict RS274NGC tolerances (`< 0.002 mm`).
  - **Perpendicular-Bisector Re-Centering:** How quantizing the endpoints *first*, then projecting the rotated center onto the exact perpendicular bisector of the quantized chord (plus exact `start == end` locking for 360° full circles) guarantees $R_1 \equiv R_2$ to machine epsilon on every controller in both `G21` mm and `G20` inch modes.
  - **Exact Rotated Arc Bounds vs. Naive AABB Corners:** Why checking the 4 rotated corners of a part's bounding box triggers false out-of-bounds alarms on a 1500 mm round flange on a 1525 mm table, whereas exact rotated arc quadrant-crossing extrema (`0°/90°/180°/270°`) tell the truth.
- **Takeaway for CAM Engineers:** A clean 20-line geometric invariant that eliminates an entire class of mid-sheet controller faults.

---

## Idea 3: "Shop-Floor Ergonomics of 2-Point Plate Probing: Why `atan2` Lies When You Jog Right-to-Left"
- **Hook:** A fabricator zeroes `P1` at the Front-Right corner of a sheet and jogs left (`-X`) to touch `P2`. Textbook `atan2(ΔY, ΔX)` returns `180°` and rejects a perfectly square plate as "out of range."
- **Technical Deep-Dive Angles:**
  - **Undirected Edge Folding:** Folding `(ΔX < 0)` along an X-edge (and `(ΔY < 0)` along a Y-edge) cleanly recovers the true acute skew angle regardless of which direction the operator jogged, paired with a clear `"Direction folded"` confirmation badge.
  - **The Short-Baseline Lever-Arm Trap:** Why a `0.5 mm` laser-pointer alignment error over a `25 mm` probe span swings **48 mm off-plate** at the far end of an 8-foot (2440 mm) sheet — justifying both a hard `< 5 mm` block and a soft amber accuracy warning below `max(150 mm, 25% of sheet edge)`.
  - **Pivot Parity (`BakedXY` vs `G68`):** Why heavy flame-cut plate corners are rarely sharp (operators touch `P1` 100 mm inset from the corner) and why the pivot `(px, py)` must match 1:1 between baked XY and `G68 X<px> Y<py> R<deg>`.
  - **Shop Traveler PDF & Indexed Tiles:** Printing the skew angle, `P1`/`P2`, and a `Tile 2+ Re-Probe Reminder` directly on the printed shop traveler so the operator doesn't forget to re-probe after sliding an oversized plate.
