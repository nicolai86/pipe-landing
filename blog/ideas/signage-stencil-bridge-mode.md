# Blog Idea: From PNG Logo to Plasma-Ready Stencil Sign in One Click (`v1.2 #7`)

- **Target audience:** Maker and Pro Shop plasma operators cutting custom metal signs, ranch gates, monograms, and decorative artwork who are tired of bouncing between Inkscape, CorelDRAW, and LightBurn.
- **Core hook:** Drop a `.png` or `.jpg` straight onto RotaryCAM, dial in threshold and smoothing live in browser WebAssembly, automatically bridge every floating letter center (`O`, `A`, `R`, `B`, `0`, `4`, `6`, `8`, `9`) with kerf-safe bridges, drag bridges visually on the canvas, and export G-code or a healed DXF/SVG with zero external tools.
- **Key talking points:**
  1. **Pure-Rust / WASM bitmap tracing:** Sub-pixel division-free Asymptotic Decider Marching Squares with Otsu/manual thresholding, alpha-on-white compositing, RDP simplification, and G1 biarc arc-spline smoothing feeding straight into RotaryCAM's planar-map healer.
  2. **Automatic floating-island topology detection:** Finds every disconnected even-depth solid island in unshifted document coordinates before stock splitting, and lets you wrap positive standalone letters in a backing sign frame with one toggle.
  3. **Kerf-safe auto stencil bridges & interactive drag editor:** Enforces bilateral HAZ survival (`w_bridge >= k + max(0.5*t, 2.0)`) and surviving-pocket pierce clearance (`d_pierce_min(t, k)`), clamps bridge end embedding so narrow serif strokes never punch through, and lets you drag, add, or delete bridges live on the SVG canvas.
  4. **Non-destructive Parametric Timeline & healed DXF/SVG export:** Every retrace or stencil edit is undoable/redoable in the Parametric Timeline, persists across reloads, and downloads cleanly as a bridged DXF or SVG.
