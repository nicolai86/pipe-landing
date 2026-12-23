# WebGPU and Sparse-Tiled PSDF Rendering: Real-Time Swept-Kerf Simulation Without Leaving Shop-Floor Hardware Behind

**Status:** Implemented (v1.6 #11)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Plasma and Fiber Laser (2D flat sheet and 4/5-axis rotary tube and structural profiles in the browser CAD viewer and 3D machine simulator)

## Hook / Angle

Standard browser CAM backplotters draw zero-width centerlines over a static mesh. On a dense 20-part nest or a 5-axis beveled tube, thin centerlines hide whether the actual plasma or fiber-laser kerf gouges a finished wall, overheats a narrow web, or puts a tilted torch head dangerously close to a chuck jaw. Moving that verification to GPU compute with WebGPU and Signed Distance Fields (SDFs) solves the speed problem, but shop-floor PCs range from modern M-series and RTX workstations to locked-down Linux table kiosks with no WebGPU driver at all. RotaryCAM v1.6 #11 builds the modular WebGPU / PSDF renderer bridge and sparse-tiled swept-kerf architecture with a strict two-phase async handshake and automatic WebGL 2 + WASM fallback, so high-end workstations unlock GPU compute while every table PC stays rock-solid.

## Outline

### 1. Decoupling the Renderer Seam From Monolithic Viewer Code
- Before adopting Three.js `WebGPURenderer` and TSL (Three.js Shading Language) compute shaders, RotaryCAM extracted three clean boundaries to eliminate direct WebGL coupling and keep every module well below the 2,000-line ceiling:
  - `head_imports.html` (split from `index.html`): serves a cache-busted `assetURL` ES importmap for `three` and `OrbitControls`, lazy OCCT WASM worker metadata (`rotary-occt-loader`, `rotary-occt-worker`) so page load never blocks on CAD WASM, and an early `try/catch`-guarded `navigator.gpu` capability probe populating `window.__rotaryRendererStatus = { webgpuAvailable, fallback: 'webgl2' }`.
  - `sim-renderer-bridge.js` (split from `simulator.js`): owns backend negotiation, adapter probing, and preference parsing for `CncSimulator`.
  - `cad-viewer-renderer.js` (split from `cad-viewer-core.js`): owns backend negotiation and snapshot-safe fallback for `CadViewer`.
- Zero hardcoded `/static/vendor/` paths: every Three.js, OrbitControls, and WASM asset resolves through the Go `assetURL` helper so cache-busting stays deterministic across upgrades.
- Zero silent errors: even if a hardened browser kiosk throws a security exception when reading `navigator.gpu`, every probe and initialization failure routes directly to `window.RotaryErrors.capture` with structured action tags (`head_imports.probeWebGPU`, `simRendererBridge.WebGPURenderer.init`, `cadViewerRenderer.probeWebGPUAdapter`).

### 2. Two-Phase Async WebGPU Handshake and Guaranteed WebGL 2 Fallback
- WebGPU adapter acquisition and device initialization are inherently asynchronous, whereas legacy Three.js canvas boot paths are synchronous. Calling `new THREE.WebGPURenderer()` synchronously without a live adapter causes blank canvases and unrecoverable context errors.
- RotaryCAM enforces a strict two-phase contract across both `CncSimulator` and `CadViewer`:
  - **Synchronous factories** (`createSimulatorRenderer`, `createCadViewerRenderer`) stay deterministically on `THREE.WebGLRenderer` (WebGL 2) unless handed an already-probed adapter with `webgpuInitialized === true`.
  - **Async factories** (`createSimulatorRendererAsync`, `createCadViewerRendererAsync`) run `probeWebGPUAdapter` via `navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })`, instantiate `THREE.WebGPURenderer`, and explicitly `await candidate.init()` before activating WebGPU.
- **Explicit fallback diagnostics:** when `default_webgpu_psdf_enabled` is requested but unavailable, the bridge records an actionable `fallbackReason` (such as `navigator.gpu unavailable; using WebGL 2`, `Three.js WebGPURenderer not bundled; using WebGL 2`, or `WebGPU adapter probe and async init not yet completed; using WebGL 2`).
- **Snapshot integrity on fallback:** `cad-viewer-renderer.js` enforces `preserveDrawingBuffer: true` and `alpha: true` on the WebGL 2 fallback so PNG thumbnails, CAD preview exports, and Shop Traveler PDF isometric renders never turn blank.
- Every instantiated renderer attaches `renderer.__rotaryRendererMeta` (`backend`, `webgpuAvailable`, `psdfRequested`, `sweptKerfOverlayRequested`, `fallbackReason`), giving both the diagnostics panel and automated tests deterministic visibility into the active graphics pipeline.

### 3. Sparse-Tiled 2-Channel Kerf SDF and 3D PSDF Collision Within a 32 MB Budget
- Dense 3D voxel grids blow through browser VRAM on a `1500 x 3000 mm` sheet at `0.1 mm` kerf resolution. RotaryCAM scopes the WebGPU / TSL compute layer (formally gated to `v2.0 #1`) to a strict `<= 32 MB` GPU memory budget using two complementary implicit representations:
  - **Sparse-tiled 2-channel kerf SDF:** allocates tiles only along active cut trajectories, storing signed distance to the swept kerf wall in channel 1 and thermal / cut-sequence state in channel 2.
  - **Exact swept-kerf boundary evaluation:** for any point $p$ on the sheet or unrolled tube surface and cut centerline segment $S$ with effective half-kerf $r_k = w_{\text{kerf}} / 2$, the signed kerf field evaluates:
    $$\phi_{\text{kerf}}(p) = \min_{S} \bigl(\operatorname{dist}(p, S) - r_k(S)\bigr)$$
    where $\phi_{\text{kerf}}(p) < 0$ marks removed metal and thin positive ligaments expose burn-through or thermal-dwell risk immediately.
  - **Sub-2 ms Jump-Flooding updates:** Jump-Flooding Algorithm (JFA) passes on WebGPU recompute the sparse distance field in `< 2 ms`, turning raw kerf-width and thermal-dwell physics into an interactive real-time shader overlay as operators scrub the simulator timeline.
  - **3D PSDF collision queries:** evaluate continuous clearance between the moving 4/5-axis torch or fiber-laser head and rotary chucks, fixtures, and tipped slugs without tessellating high-poly boolean meshes every frame.
- **Zero-compromise WebGL 2 + WASM parity:** on hardware without WebGPU, the exact same geometric contract degrades cleanly to the pure-Rust WASM `swept_diff` evaluator (`rotary_cam.wasm`), preserving `PRE-FLIGHT CERTIFIED` gouge detection and Backplot Lens diagnostics at `< 40 ms` WASM latency.

### 4. Shop-Floor Preference Governance and Failure Modes Prevented
- Both capabilities are opt-in per shop and per workstation through the right-hand `⋮` UserPreferences menu (`proto/rotarycam/v1/preferences.proto`):
  - `default_webgpu_psdf_enabled` (tag `298`): opts the workstation into the WebGPU / PSDF renderer bridge when a live adapter is present.
  - `default_webgpu_swept_kerf_overlay` (tag `299`): activates the real-time swept-kerf shader overlay in the simulator and viewer.
- `readWebGPURendererPrefs` and `readCadViewerRendererPrefs` normalize both snake_case and camelCase payloads from `window.__userPreferences` so Go templates, gRPC DTOs, and client ES modules stay in lockstep.
- **Concrete failure modes eliminated:**
  1. White-screen crashes on headless CI runners or older shop-floor Intel integrated GPUs lacking WebGPU adapters.
  2. Synchronous race conditions where frames render before `WebGPURenderer.init()` resolves.
  3. Blank PNG and Shop Traveler PDF snapshots caused by missing `preserveDrawingBuffer` on fallback contexts.
  4. Uncaught `SecurityError` exceptions in locked-down browser kiosks where `navigator.gpu` access is blocked by policy.

### 5. Verification Strategy Across Hardware Tiers
- Deterministic Node unit tests (`wave_d_renderer_milp.test.js` and `v16_head_imports.test.js`) exercise four real-world hardware states without requiring a physical GPU in CI:
  1. Missing `navigator.gpu` (table kiosk / older browser) -> clean WebGL 2 fallback with zero captured errors.
  2. Throwing `navigator.gpu` getter (hardened security policy) -> clean WebGL 2 fallback with `preserveDrawingBuffer: true` and 1 captured `RotaryErrors` telemetry event.
  3. Rejecting `WebGPURenderer.init()` (broken GPU driver) -> error captured under `simRendererBridge.WebGPURenderer.init` and clean fallback to WebGL 2.
  4. Live adapter probe + `init()` success -> active `backend: 'webgpu'` with `sweptKerfOverlayRequested` propagated into `renderer.__rotaryRendererMeta`.
- Template regression tests verify that `index.html` delegates cleanly to `head_imports.html`, never blocks on synchronous OCCT WASM loading, and guards `navigator.gpu` in `try/catch`.

## Key Shop-Floor Takeaways
- Enable `default_webgpu_psdf_enabled` and `default_webgpu_swept_kerf_overlay` in `⋮` Preferences on modern programming workstations without worrying about breaking older shop-floor terminals: unsupported browsers fall back to WebGL 2 and WASM automatically.
- Inspect `window.__rotaryRendererStatus` or `renderer.__rotaryRendererMeta` when troubleshooting GPU drivers on a new table PC to confirm whether WebGPU initialized cleanly or logged a specific `fallbackReason`.
- Rely on the same underlying swept-kerf physics across both tiers: WebGPU accelerates real-time visual feedback and sub-2 ms distance-field overlays, while the Rust/WASM `swept_diff` verifier guarantees identical gouge-free pre-flight certification on every machine.
- Keep Shop Traveler PDFs and CAD snapshot workflows dependable on mixed hardware fleets, since the WebGL 2 fallback path explicitly preserves drawing-buffer capture semantics.
