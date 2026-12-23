---
title: "Preparing WebGPU and Sparse Kerf SDFs Without Breaking Shop-Floor PCs"
date: 2027-06-21
slug: webgpu-psdf-viewer-v2
description: "How RotaryCAM v1.6 builds the renderer bridge, async WebGPU handshake, and WebGL 2 fallback seam for v2.0 sparse-tiled kerf SDFs and 4-axis PSDF simulation."
tags: [v1.6, simulation, webgpu, rotary, plasma-physics, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/webgpu-psdf-viewer-v2-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Verify kerf and clearances on any shop PC"
cta_text: "Load STEP or DXF parts offline and check swept kerf gouges, chuck clearances, and 5-axis collisions before you strike an arc."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Standard browser CAM backplotters draw 1-pixel centerlines over a static mesh. On a simple square bracket, a thin line looks fine. On a tightly nested `1500 x 3000 mm` sheet of `12 mm` mild steel with a `2.2 mm` plasma kerf, or an 8-inch Schedule 40 pipe taking a 45-degree bevel cut inches from a 3-jaw rotary chuck, zero-width centerlines hide the exact mistakes that ruin material. They do not show when a lead-in kerf clips a neighboring part, when a `3 mm` skeleton web will melt away, or when a torch body sweeps dangerously close to a chuck jaw.

Moving visual kerf-removal and collision playback to GPU compute with WebGPU and Signed Distance Fields (SDFs) will make frame-by-frame scrubbing fast enough for dense shop nests. The catch is shop-floor hardware. Your programming workstation might run an Apple M-series chip or an RTX GPU, while the terminal bolted to the plasma table is an older Intel integrated PC or a locked-down Linux kiosk with no WebGPU driver at all.

In RotaryCAM v1.6, we are laying the foundation first: a decoupled renderer-bridge seam, an early GPU capability probe, a unit-tested two-phase async WebGPU handshake with guaranteed WebGL 2 fallback, and per-workstation opt-in preferences. Production viewers stay on rock-solid WebGL 2 throughout v1.6 while the WebGPU compute shaders, sparse-tiled kerf SDFs, and 4-axis PSDF collision kernels land in RotaryCAM v2.0.

![Three-panel engineering overview showing the two-phase async WebGPU handshake with WebGL 2 fallback, the planned v2.0 32 MB sparse-tiled 2-channel swept-kerf SDF grid, and pre-flight verification parity across workstation and kiosk hardware.](../assets/webgpu-psdf-viewer-v2-overview.png "How RotaryCAM v1.6 builds the WebGPU handshake and WebGL 2 fallback seam for v2.0 GPU simulation (click to zoom)")

## 1. Splitting the Renderer Seam Before Touching GPU Compute

Before introducing Three.js `WebGPURenderer` and TSL (Three.js Shading Language) compute shaders in v2.0, we decoupled renderer creation from the rest of the CAD viewer and machine simulator. Leaving WebGL calls tangled inside monolithic viewer scripts makes backend switching brittle and hard to verify.

We extracted three focused boundaries:

- **Early capability probe and cache-busted core imports:** The main viewer entry templates load cache-busted core 3D modules (removing hardcoded vendor paths from those entry templates), defer CAD kernel WASM initialization so pages open immediately, and run an early `try/catch`-guarded `navigator.gpu` probe. That probe records `{ webgpuAvailable, fallback: 'webgl2' }` before any viewer mounts.
- **Machine simulator renderer bridge:** Isolates backend negotiation, GPU adapter probing, and graphics preference reading for the machine simulator.
- **CAD viewer renderer bridge:** Isolates backend negotiation and snapshot-safe WebGL 2 fallback for the 3D CAD viewer.

More importantly, zero errors get swallowed. Even if a hardened shop kiosk throws a `SecurityError` when a script reads `navigator.gpu`, every probe and initialization failure routes straight to structured diagnostics capture (`window.RotaryErrors`) instead of breaking page load.

## 2. Two-Phase Async WebGPU Handshake and Guaranteed WebGL 2 Fallback

WebGPU adapter acquisition and device creation are inherently asynchronous, while legacy Three.js canvas boot paths are synchronous. Calling `new THREE.WebGPURenderer()` synchronously before an adapter is ready produces blank canvases and unrecoverable context errors.

In v1.6, RotaryCAM bundles standard Three.js WebGL 2 (without WebGPU or TSL shader bundles yet), so both production viewers intentionally boot through their synchronous WebGL 2 factories (`backend: 'webgl2'`) on every machine. Alongside that stable path, v1.6 ships and unit-tests the two-phase async upgrade factories that v2.0 will activate once GPU compute shaders land:

```text
  User enables WebGPU pref
            |
            v
  [v1.6 Synchronous Boot Path]  ---> Production viewers always boot on WebGL 2
                                     unless given a pre-probed, initialized adapter
            |
  [Tested Async Upgrade Contract (v2.0)]
            |
            +--> navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
            |         |
            |    (missing / throws / null) ---> WebGL 2 + explicit fallbackReason
            |
            +--> new THREE.WebGPURenderer() + await candidate.init()
                      |
                 (driver rejects) ------------> Capture RotaryErrors + WebGL 2
                      |
                 (init succeeds) -------------> Active WebGPU backend
```

When a workstation requests WebGPU (`default_webgpu_psdf_enabled`) and falls back, the bridge attaches an actionable `fallbackReason` to renderer metadata (for example, `navigator.gpu unavailable; using WebGL 2` or `WebGPU adapter probe and async init not yet completed; using WebGL 2`). Operators and diagnostics exports can see at a glance which graphics pipeline is active and why.

On the CAD viewer side, WebGL 2 also protects client-side image exports. The CAD viewer bridge enables `preserveDrawingBuffer: true` and `alpha: true` on its WebGL 2 context so client-side CAD viewer PNG snapshots and preview captures never come out blank. (Shop Traveler PDFs are generated server-side as crisp 2D vector nest maps, so they never depend on browser WebGL buffers.)

> **Catch kerf gouges and chuck collisions before you load a plate.** RotaryCAM runs completely offline on your shop PC, verifies swept kerf geometry across 2D sheets and 4/5-axis tubes, and exports clean vector Shop Traveler PDFs on any hardware tier. [Download the Free Trial](../../download/thanks.html)

## 3. What This Seam Unlocks in v2.0: 32 MB Sparse Kerf SDFs and PSDF Collision

With the renderer seam locked down in v1.6, RotaryCAM v2.0 will add the WebGPU and TSL compute layer without putting older shop PCs at risk. Simulating real kerf removal on a full nest hits a memory wall quickly if you use a naive dense grid. Take a standard `1500 x 3000 mm` sheet evaluated at `0.25 mm` pitch:

- **Dense 2D grid:** `6,000 x 12,000 = 72,000,000` cells. Storing two 32-bit channels (8 bytes per cell) consumes **576 MB of VRAM** for a single flat sheet (and tightening to `0.1 mm` pitch jumps to `450,000,000` cells and **3.6 GB**). Extending that naively into a 3D voxel grid for a rotary chuck envelope blows past browser memory limits immediately.
- **Planned v2.0 sparse-tiled 2-channel kerf SDF:** RotaryCAM scopes the v2.0 GPU compute layer to a hard **`32.0 MB`** VRAM ceiling: at most **`1,024` tiles** of `64 x 64` texels at **`8 bytes/texel` (`32 KB/tile`)**. Instead of allocating empty plate interior, tiles are allocated only along active cut trajectories. Target pitch is `0.25 mm` (`16 x 16 mm` per tile), adapting automatically up to `0.75 mm` (roughly `0.45` to `0.55 mm`, or `29` to `35 mm` per tile, on dense 4x8 ft nests) so full-sheet cut paths stay cleanly inside the `1,024`-tile, `32.0 MB` cap.

The two 32-bit channels serve distinct roles:

- **Channel 1 (`T_cut(q)`, `R32Uint`, 4 bytes):** Stores the earliest through-cut segment index written via an `atomicMin` prepass.
- **Channel 2 (`T_sdf_edge(q)`, `R32Float`, 4 bytes):** Stores the signed distance to the top kerf boundary. For any point `p` on the sheet or unrolled tube surface and cut segment `S` with effective half-kerf `r_k = w_kerf / 2`:

```text
phi_kerf(p) = min_S ( dist(p, S) - r_k(S) )
```

Anywhere `phi_kerf(p) < 0`, metal has been removed by the plasma arc or fiber-laser beam, immediately exposing thin skeleton webs before a single pierce fires.

Rather than re-baking distance fields on every frame, the planned v2.0 pipeline runs a one-time `atomicMin` `T_cut` prepass at program load, budgeted at **`<= 8 ms` on WebGPU** (and **`<= 90 ms` on WASM** for non-WebGPU PCs). During timeline scrubbing, there is zero re-bake: each fragment runs an $O(1)$ comparison (`T_cut(q) < active_seg_idx`) to show live material removal as you drag the playhead. A companion reverse-time 2-level Disjoint Set Union (DSU) slug-dropoff pass budgeted at **`< 40 ms` on CPU/WASM** will detect detached slugs and skeletons across both hardware tiers.

In 3D, **Polygonal Signed Distance Functions (PSDF)** in v2.0 will evaluate continuous 4-axis XYZA clearance for a vertical stacked cylinder and conical-frustum torch model in the simulator. Meanwhile, 5-axis tilted-head clearance against sheet boundaries, tipped scrap hazards, rotary chuck jaws, tube walls, and I-beam flanges is already protected today by RotaryCAM's native Rust 3-station Continuous Collision Detection (CCD) engine on the backend.

Similarly, on machines without WebGPU today, verification safety never degrades. Static 2D and geodesic polygon Boolean differential verification (`swept_diff`) on the native Rust backend powers `PRE-FLIGHT CERTIFIED` gouge detection, while the 3-mode Backplot Lens colors simulator polylines by cut type, THC lock, and feed slowdown on any browser.

## 4. Per-Workstation Opt-In and Verified Hardware Tiers

Because shops mix new office laptops with older table terminals, the upcoming v2.0 graphics toggles are already wired as opt-in per-workstation preferences through the right-hand `⋮` UserPreferences menu (`default_webgpu_psdf_enabled` and `default_webgpu_swept_kerf_overlay`). Matching preference readers in the machine simulator and CAD viewer ensure your saved per-workstation graphics choices persist reliably across browser reloads and UI tabs.

We test four real-world hardware states deterministically in automated CI against our renderer bridges and async upgrade contract without needing a physical GPU runner:

| Workstation / Browser State | Active Backend | Snapshot Buffer Safe | Diagnostics Behavior |
|---|---|---|---|
| Missing `navigator.gpu` (older kiosk) | WebGL 2 | CAD Viewer: Yes (`preserveDrawingBuffer: true`) / Simulator: No (default `false`) | Clean fallback, `0` errors |
| Throwing `navigator.gpu` getter (locked policy) | WebGL 2 | CAD Viewer: Yes / Simulator: No | `1` structured `RotaryErrors` event per probe call |
| Driver rejects `WebGPURenderer.init()` (async contract) | WebGL 2 | CAD Viewer: Yes / Simulator: No | Captured in `RotaryErrors`, clean WebGL 2 fallback |
| Live adapter + `init()` resolves (v2.0 async contract) | WebGPU | Native WebGPU surface | `backend: 'webgpu'` + overlay flags active |

This eliminates the four ugliest browser CAM failures on mixed shop fleets: white-screen crashes on older integrated GPUs, race conditions where frames render before async `init()` resolves, blank client-side CAD preview snapshots, and uncaught `SecurityError` exceptions on locked-down kiosks.

## Try It on Your Own Parts

If you cut 2D plate or 4/5-axis rotary pipe and want a CAM studio that respects both modern GPUs and the older PC bolted to your table, test RotaryCAM offline on your own STEP or DXF files. Inspect your kerf clearances, check chuck and fixture distances, and export clean G-code with zero cloud lock-in.

[Download the Free Trial](../../download/thanks.html)
