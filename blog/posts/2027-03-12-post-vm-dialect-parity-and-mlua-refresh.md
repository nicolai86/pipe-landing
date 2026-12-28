---
title: "grblHAL G187 Blending, LinuxCNC 2.9.10 Parity, and High-Res Lua 5.4 Post Telemetry"
date: 2027-03-12
slug: post-vm-dialect-parity-and-mlua-refresh
description: "How RotaryCAM v1.3 adds native grblHAL G187 corner blending, catches LinuxCNC 2.9.10 parameter and grblHAL $674 polarity bugs with independent RS-274 verification, upgrades the Lua 5.4 VM to mlua 0.12.x, and exposes per-hook telemetry."
tags: [v1.3, post-processors, plasma-physics, thc, fiber-laser]
author: "Raphael Randschau"
image: /blog/assets/post-vm-dialect-parity-and-mlua-refresh-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Catch Controller Dialect Bugs Before Walking to the Table"
cta_text: "Test RotaryCAM offline with grblHAL G187 blending, LinuxCNC 2.9.10 checks, and per-hook Lua VM telemetry on your own parts."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Nothing kills momentum on a Saturday cut job faster than walking out to the plasma table with a fresh post-processor and watching the controller reject the file before the first pierce. You nest `6 mm` mild steel gussets and `2 mm` stainless brackets, load the file on a `grblHAL` table, and the controller chokes on an 88-character comment or locks your torch height controller backward because `Plugin_plasma` `$674` flipped `M62`/`M64` polarity. Or you run a migrated SheetCam post on `LinuxCNC 2.9.10` QtPlasmaC, and the interpreter aborts on line 14 because a legacy macro writes `#5403 = 1.0` to a read-only tool-table parameter. Worse, when a custom Lua post stalls for three seconds on a 400-part sheet, you have no idea which hook is spinning in a loop.

In RotaryCAM v1.3, we closed those dialect gaps for `grblHAL` and `LinuxCNC 2.9.10`, cross-checked core safety rules across independent RS-274 verification layers, upgraded our sandboxed Lua 5.4 VM to `mlua 0.12.x`, restored constant-time lookup parity across all 19 lifecycle hooks, and wired per-hook VM telemetry into the Post Template Editor and MCP.

![Three-panel engineering diagram showing native grblHAL G187 corner-blending and 255-character line validation, independent RS-274 verification enforcing LinuxCNC 2.9.10 read-only system-parameter rules, and mlua 0.12.x per-hook instruction, memory, and wall-time telemetry.](../assets/post-vm-dialect-parity-and-mlua-refresh-overview.png "How RotaryCAM v1.3 catches controller dialect bugs and Lua post bottlenecks before you walk to the table (click to zoom)")

## 1. Native grblHAL G187 Blending, 255-Char Limits, and `$674` Polarity

On `3 mm` to `10 mm` plate, sharp inside corners and bolt slots depend on path-blending tolerance. Too loose, and tab-and-slot joinery rounds out during fit-up. Too tight, and the gantry stutters into every corner, widening kerf and leaving heavy bottom dross.

Modern `grblHAL` exposes corner blending through `G187`, but hand-editing `G187` blocks into every `.nc` file is error-prone. In v1.3, `grblHAL G187` lives directly in Machine Settings:

- **Blending mode (`grblhal_g187_mode`):** `0` (off), `1` (rough), `2` (medium), or `3` (finish).
- **Path tolerance (`grblhal_g187_tolerance_mm`):** Defaults to `0.05 mm` when enabled (`0 < E <= 50 mm`, or `<= 2.0 in` imperial).
- **Defaults and undo parity:** Both fields ship with the right-hand `⋮` (3-dot) default preferences menu, Parametric Timeline undo/redo, and `create_machine` / `update_machine` parity in `rotarycam-mcp`.

When `grblhal_g187_mode > 0`, `grblhal.lua` emits `G187 P<1..3> E<tol>` in the preamble (for example, `G187 P2 E0.05`) without touching non-`grblHAL` profiles. Before export, the validator checks that `P` is in `{1, 2, 3}`, `E` is positive and within bounds, `G187` never shares a block with Group-1 motion (`G0` to `G3`), and `G187` never leaks onto a non-`grblHAL` dialect.

Line-length and THC polarity rules also match current `grblHAL` firmware:

- **Line length (255-character limit):** Lines from `81` to `255` characters raise a non-blocking warning so descriptive part comments stay intact, while lines above `255` characters fail with a hard error.
- **`Plugin_plasma` `$674` polarity:** The linter distinguishes `$674` `M62`/`M64 P2` THC hold polarity from legacy `M63`/`M65 P0` wiring, catching inverted lock signals before they dive a torch into fresh plate.

## 2. Catching LinuxCNC 2.9.10 Parameter Bugs Before the Arc Fires

LinuxCNC `2.9.10+` tightened the distinction between **applied tool offsets** (`#5081` to `#5089`) and **loaded tool-table offsets** (`#5401` to `#5409`). In many older QtPlasmaC posts and migrated SheetCam macros, scripts either mix the two ranges, drop a bare write like `#5403 = 1.0`, or leave an unbalanced `#<_hal[plasmac.*]>` HAL pin reference.

In v1.3, `linuxcnc_qtplasmac.lua` documents and guards `2.9.10` offset compatibility, and our validator checks every emitted block for four concrete failure modes:

1. **Read-only system-parameter writes:** Any assignment to `#5081` through `#5089` or `#5401` through `#5409` is rejected immediately.
2. **Offset range awareness:** Reads against `#5081..#5089` (applied) versus `#5401..#5409` (loaded tool-table) are allowlisted cleanly without false positives.
3. **Balanced `#<_hal[plasmac.*]>` references:** Malformed or unclosed HAL parameter expressions fail validation instead of crashing QtPlasmaC mid-job.
4. **`G43` / `G43.1` migration warnings:** Legacy tool-length offset usage flags a targeted warning when migrating older posts to `2.9.10+`.

Inside the Post Template Editor, dialect violations like `G187 P9` or `#5403 = 1.0` appear right in the validation error list with clear diagnostic text, alongside spatial-safety counterexample cards that provide one-click jump-to-line buttons into the G-code preview. You catch offending blocks in seconds at your workstation instead of debugging controller alarms beside a water table.

> **Tired of controller alarms stalling your table after a firmware update or post edit?** Test RotaryCAM offline on your own STEP and DXF parts with built-in `grblHAL G187` controls, `LinuxCNC 2.9.10` validation, and pre-flight post diagnostics before burning a single sheet. [Download the Free Trial](../../download/thanks.html)

## 3. Independent RS-274 Verification: Zero Shared Code, Zero Blind Spots

Validating user-authored Lua post-processors with a single parser invites a classic compiler blind spot: if the post linter and the pre-flight verifier share the same lexer or modal state machine, a subtle dialect assumption passes both and still stalls a real machine.

To eliminate that shared-mode failure on hard controller errors, v1.3 runs **three independent Rust verification layers with zero shared parsing code** directly against the emitted G-code:

```text
           Emitted G-code (.nc)
         /          |           \
        v           v            v
  Post Dialect   RS-274 Shadow   Stage 3 IR
  Linter         Decoder         G-code Scanner
  (full ruleset  (hard safety    (WASM-safe badge
   + migration    cross-check)    + IR trace)
   warnings)
```

- **Post-processor dialect linter:** A standalone ~420-line Rust linter with zero parser imports. It enforces the complete `grblHAL` and `LinuxCNC 2.9.10` ruleset, including three controller-migration and wiring rules checked exclusively in this layer: `grblHAL` `Plugin_plasma` `$674` (`M62`/`M64 P2`) vs. legacy (`M63`/`M65 P0`) THC polarity mixing, `grblHAL` `81..=255`-character non-blocking line-length warnings, and `LinuxCNC 2.9.10+` `G43`/`G43.1` migration warnings.
- **Independent RS-274 shadow decoder:** Shares zero code with the post linter and independently cross-checks hard dialect errors: `G187` bounds and Group-1 motion exclusion, the `> 255`-character `grblHAL` hard line-length error, and `LinuxCNC 2.9.10` read-only `#5081..#5089` / `#5401..#5409` writes plus `#<_hal[plasmac.*]>` balance.
- **Independent Stage 3 IR G-code scanner:** Runs directly on the compiled G-code text with zero dependency on the post engine or G-code parser, independently flagging invalid or misplaced `grblHAL` `G187` blocks and `LinuxCNC` read-only system-parameter writes in the diagnostics badge and downloadable IR trace with zero false positives.

Even alongside spatial collision and kinematic rate checks, the full single-pass decode finishes in **under `3 ms` on a 10,000-line program**. Because our browser WASM build never pulls in the Lua post engine, `mlua` adds **`0 B`** to the browser bundle, and the RS-274 shadow decoder adds under `0.5 KB` gzipped.

## 4. Upgrading to `mlua 0.12.x`, 19-Hook Lookup Parity, and Per-Hook Telemetry

During production G-code compilation, RotaryCAM's default built-in `SimCNC` profile bypasses the Lua VM completely via a zero-VM native Rust fast path unless a custom Lua post script is active. The other 25 built-in post-processors, custom user posts, imported SheetCam `.scpost` posts, and `simcnc.lua` during Post Template Editor previews all run inside our sandboxed Lua 5.4 virtual machine. For v1.3, we shipped three targeted VM improvements:

1. **Vendored `mlua 0.12.x` refresh:** We upgraded our embedded Lua runtime from `mlua 0.10` to `0.12.x` while keeping vendored Lua 5.4 (MIT licensed) across macOS, Linux, Windows, and Bazel builds, holding compilation latency within `<= 5%` of the `v1.2` baseline.
2. **O(1) lookup parity across all 19 lifecycle hooks:** An audit caught an incomplete name-to-hook lookup table that missed `"on_laser_params"`, `"on_height_control"`, and `"on_fly_cut"`. Those laser hooks still ran safely via direct bitmask checks and a global-function fallback, so no calls were dropped, and updating the lookup table restored O(1) bitmask lookup parity across all 19 supported lifecycle hooks (including `on_chuck_handoff`, `rtcp_on`, `rtcp_off`, and `head_tilt`).
3. **Tunable per-hook VM profiling:** The Lua sandbox now supports a configurable instruction sampling interval. During interactive post preview and validation, the VM samples every `100` Lua instructions for fine-grained profiling; during production G-code generation, it steps every `2,000` instructions to keep overhead negligible.

| Telemetry Metric | Unit / Example | Validation (`step = 100`) vs. Production (`step = 2,000`) | What It Catches |
| :--- | :--- | :--- | :--- |
| **Total instructions** | Count (e.g., `42,800`) | High-res count in preview; coarse guard in prod | Runaway `while` loops or accidental quadratic string concat |
| **Peak memory** | Bytes (e.g., `196,608 B`) | Peak Lua heap usage across the run | Unbounded table growth on 500+ contour nests |
| **Total wall time** | Microseconds (e.g., `1,420 us`) | Microsecond wall clock for full post execution | Slow formatting or regex-heavy custom helpers |
| **Per-hook breakdown** | Hook name, calls, instructions, wall time, peak memory | Per-hook profiling across coarse lifecycle hooks | Pinpoints whether `on_feature`, `on_pierce`, `on_thc`, or `on_format` is the bottleneck |

Because native Rust owns per-segment motion in RotaryCAM's `api_version = 2` Lua post VM (including imported SheetCam `.scpost` posts), there are no per-segment `on_move` or `on_arc` callbacks to choke on 10,000-line contours; telemetry focuses directly on the coarse lifecycle hooks where custom logic lives. Every telemetry field uses strict numeric and string values with zero missing nulls, so automated CAM pipelines and AI agents get deterministic, parse-safe profiling data through `validate_post_processor` and `import_sheetcam_post` in `rotarycam-mcp` alongside the per-hook table right next to the spatial safety badges in the Post Template Editor.

## Test Your Posts Offline Before Your Next Sheet

Whether you run `grblHAL` with `Plugin_plasma`, `LinuxCNC 2.9.10` QtPlasmaC, or a custom Lua post migrated from SheetCam, controller dialect mismatches belong in a 3-millisecond pre-flight check, not on the shop floor.

<div class="blog-inline-cta" role="region" aria-label="Inspect live grblHAL and LinuxCNC QTPlasmaC Lua 5.4 output on a 2 in SCH40 bollard brace in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Compare grblHAL and LinuxCNC QTPlasmaC Lua 5.4 posts live</strong>
    <span class="blog-inline-cta-text">This 2" SCH40 bollard and 30-degree knee brace runs the exact unmodified grblhal.lua post inside Wasmoon Lua 5.4 in your browser. Switch to QTPlasmaC in one click to compare headers and arc output.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=hZFRS8MwFIXf8ysu-qKgXdrO4QYVdS-D-aDMP3Cb3rWxaRKSdPrzTWtXEAQhD-Hk8J3ccy8hkxoO292SQ2mUQlcB6gpyXlENrSaC0qEgMBpqV6rd08sGhOksOhqFBlWieoSTh7f3V4W-wy3rtQwepGYdikbq2cmsM4K8Bzsa43MgJ1EB5ismml60oOgYoCWypg_FMiKso5Okz59vMKZNRfDM4YrfwHCuJyU9K0su9STuoy2LjLOTddSV5OZBrbQE2cU0_tGZbiAHE2kbBtAYRVBJLNaLdBVb-iryCAOhjGiLoZ__POn96JpjxyL_CN2PodOvHrPI-RWfLrKRnGYzeT3F-4AuiD7Ei0NZN4GxDyN1iCuy0-YSiuu8fZiHrtEWPOF3sdpv" class="blog-cta-primary blog-inline-cta-btn">Open 2" SCH40 Bollard Brace in Live Editor</a>
  </div>
</div>

Load your own STEP assemblies or DXF nests into RotaryCAM offline, dial in `G187` corner blending, inspect per-hook Lua telemetry in the Post Template Editor, and verify clean G-code before you ever strike an arc. [Download the Free Trial](../../download/thanks.html)
