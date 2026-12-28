---
title: "Custom Post Certification Lab, Safe-Zone Rails, and Cross-Tab DFM"
date: 2027-08-27
slug: post-certification-lab-and-dfm-navigator
description: "How RotaryCAM v1.8 brings interactive Lua post debugging, baseline G-code certification, safe-zone rail math, and pre-flight DFM audits to your shop."
tags: [v1.8, post-processors, plasma-physics, fiber-laser, rotary]
author: "Raphael Randschau"
image: /blog/assets/post-certification-lab-and-dfm-navigator-og.png
cta_kicker: "COMING IN V1.8"
cta_title: "Certify Custom Posts and Catch DFM Errors Early"
cta_text: "Test RotaryCAM on your own Lua posts, STEP assemblies, and DXF nests to verify post baselines, safe-zone rails, and DFM audits."
---

*This post is part of our **Road to v1.8** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.8.*

Two silent mistakes scrap more 10 mm steel plate and 6 mm stainless pipe than bad cut charts. Someone tweaks a custom Lua or SheetCam post-processor for a torch-height lock or rotary feedrate header, and a one-line typo drops an `M05` torch-off or shifts a kerf-compensated bore by 0.8 mm on the next nest. Or an operator nudges a plasma pierce or micro-tab three millimeters to clear a slat right before export and unknowingly lands it on a machined mating face or press-brake bend heat-affected zone (HAZ).

Both failures slip past visual G-code skimming and surface only after the arc fires. RotaryCAM v1.8 builds a deterministic, local-first verification layer for plasma and fiber laser shops: an interactive Lua post debugger with read-only sandbox protection, a Post Certification Lab for checking post edits against saved shop baselines, shared native-and-browser safe-zone rail math, a cross-tab pre-flight DFM navigator, and local platform hardening.

![Three-panel engineering diagram showing the read-only Lua post debugger with source-line attribution and baseline G-code certification, shared native and browser safe-zone rail math with 0.05 mm snap hysteresis, and the cross-tab pre-flight DFM navigator and audit workflow.](../assets/post-certification-lab-and-dfm-navigator-overview.png "Custom Post Certification Lab, shared safe-zone rails, and pre-flight DFM navigator in RotaryCAM v1.8 (click to zoom)")

## 1. Read-Only Post Debugging and Interactive Line Stepping

Debugging a 4,000-line `.nc` file usually means scattering `print()` calls through custom post hooks, while accidentally mutating shared geometry or global helper state can corrupt the next job. RotaryCAM v1.8 separates interactive post debugging from full-nest batch compilation so you can inspect hooks safely without slowing down production nests:

- **Lightweight read-only proxies in the Post Debugger:** When stepping through a custom post in the interactive Post Debugger, RotaryCAM exposes part and cut data through read-only Lua table proxies instead of deep-copying contour arrays, while keeping standard Lua table behavior intact so existing helper libraries work unchanged. Production batch compilation continues to use cached Lua context tables with locked read-only globals so dense nests compile fast.
- **Per-compile state isolation helper:** v1.8 adds an ephemeral copy-on-write state overlay for `_G.post` helper values so per-job post state can be reset cleanly between runs, paired with reserved-key write protection on the post context.
- **Source-line attribution and single-feature stepping:** Inside the Post Debugger, every line emitted through `ctx.emit` and `ctx.emit_lines` is mapped back to the exact Lua source line that produced it. You can step line-by-line through a single feature (capped by a configurable trace limit) to inspect a torch-on macro or rotary header without stalling a full nest.

If a custom script attempts to break out of the read-only sandbox or mutate protected state, RotaryCAM's runtime safety invariant (`INV_V18_LUA_SANDBOX_ESCAPE`) flags the violation immediately before bad modal code reaches the table.

## 2. Post Certification Lab and Baseline Regression Checks

Even a small tweak to a custom post can quietly break an older part family. The **Post Certification Lab** gives fabricators and CAM engineers a repeatable way to catch regressions before cutting live steel:

- **Local baseline corpus:** Save known-good G-code programs directly into RotaryCAM's local SQLite certification corpus alongside a maximum allowed contour deviation (Hausdorff distance, which measures the worst-case point-to-point geometric gap between cut paths so a localized gouge or shifted bore cannot hide inside an average error).
- **Configurable tolerances and shop defaults:** Baseline contour tolerance defaults to `0.05 mm` in the corpus database (`0.02 mm` in the Post Certification Lab UI, and `0.15 mm` in the session-level post and DFM settings). Every setting supports right-hand `⋮` saved shop defaults and Undo/Redo in the parametric timeline.
- **Deterministic baseline verification:** When you edit a custom post and run verification against a saved job, the lab compares the newly generated G-code's SHA-256 fingerprint against the baseline, checks that the measured contour deviation stays within the baseline's Hausdorff tolerance, and confirms that shadow G-code verification (re-parsing the emitted G-code to check cut geometry) passed.

> **Stop discovering custom post bugs on live 10 mm plate.** Run RotaryCAM on your shop workstation to step through custom Lua post hooks line-by-line and check every edit against your own saved G-code baselines before the torch ever fires. [Download the Free Trial](../../download/thanks.html)

## 3. Shared Safe-Zone Rail Math with Native and Browser Parity

On a 12 mm structural gusset or a 6 mm stainless flange, not every millimeter of a contour is safe for a plasma pierce or fiber laser micro-tab. Piercing on a machined mating edge ruins bolt-up flatness; piercing inside a bend HAZ invites cracking at the press brake; placing a tab over a table slat welds the drop to the bed.

RotaryCAM v1.8 introduces a shared periodic interval solver compiled for both the native Rust engine and the browser WASM canvas so safe and restricted contour zones are evaluated with identical math on the backend and in the UI.

```text
Normalized Contour Loop (0% to 100%)
  |----[ Restricted Zone + Margin ]----|==== Safe Zone Rail ====|---[ Restricted Zone ]---|
                                       ^ +0.05 mm inward        ^ +0.05 mm inward
                                         boundary hysteresis      boundary hysteresis
```

In v1.8's session verification passes, the solver applies `0.05 mm` inward boundary hysteresis to eliminate jitter near restricted edges, laying the deterministic foundation for full CAM-planner pierce and tab placement around mating faces, bend-HAZ corridors, and table slats. A runtime safety invariant (`INV_V18_SAFE_ZONE_RAIL_BREACHED`) monitors rail boundaries and verifies that native Rust and browser WASM results stay within `0.10 mm` of each other.

## 4. Cross-Tab DFM Pre-Flight Navigator and Audited Overrides

In multi-tab shop workflows, spotting a pre-flight DFM issue in one view and hunting for the same defect elsewhere wastes operator time. RotaryCAM v1.8 connects open tabs through a lightweight browser broadcast channel: clicking a finding in the DFM navigator shares the defect ID, severity, and target tab so multi-tab reviews stay coordinated.

Running the pre-flight DFM audit separates non-blocking warnings from blocking errors and computes an explicit `export_blocked` status flag:

- **Warnings** stay visible so operators can review tight clearances or marginal lead-ins without stalling the table.
- **Blocking DFM errors** flag the job as blocked for export until the geometry is fixed or a shop-floor override is recorded.
- **Parametric audit trail:** Post Lab settings, DFM preferences, and intentional shop exceptions are captured in the parametric timeline with Undo/Redo and right-hand `⋮` saved defaults. A third runtime safety invariant (`INV_V18_DFM_BLOCKING_GATE_BYPASSED`) catches any unoverridden bypass of a blocking DFM check, paving the way for hard export enforcement across single-part, pack, batch, and shop-agent workflows.

## 5. Shop-Floor Platform Hardening and Automation Hooks

Running locally on shop-floor workstations means data integrity and supply-chain transparency matter just as much as toolpath math. v1.8 hardens the local platform in three practical ways:

- **Protecting local job history on shared shop PCs:** RotaryCAM's shop-configuration SQLite database enables strict integrity and safety checks (`trusted_schema`, `cell_size_check`, busy timeouts, and foreign-key enforcement) to guard local settings, post baselines, and job history against corruption. Engine-to-web communication currently runs over local loopback TCP while v1.8 adds Unix socket path validation (enforcing the 100-byte socket path limit) as the foundation for isolated local-socket IPC.
- **Offline CycloneDX 1.5 SBOM for regulated shops:** Aerospace, defense, and ISO-audited fabricators running air-gapped workstations can generate an offline CycloneDX 1.5 JSON software bill of materials covering RotaryCAM's core Rust, Go, C++, Lua, SQLite, and web package dependencies (excluding development-only packages), giving IT and QA teams a clean inventory without internet access.
- **Automated shop pipeline parity:** Teams scripting CAM checks through `rotarycam-mcp` get two dedicated v1.8 tools: `v18_post_cert_run` (supporting `save`, `list`, `verify`, and `delete` actions on post-certification baselines) and `v18_dfm_audit` (to run pre-flight DFM checks programmatically and inspect warnings, blocking defects, and export-blocked status).

## Test RotaryCAM on Your Own Custom Posts and STEP Assemblies

Load your own Lua posts, STEP assemblies, and DXF nests into RotaryCAM offline to debug post hooks line-by-line, verify baseline G-code in the Post Certification Lab, and run pre-flight DFM audits directly on your shop computer. [Download the Free Trial](../../download/thanks.html)

<div class="blog-inline-cta" role="region" aria-label="Inspect live Lua 5.4 post output and 3D feature provenance on an EN IPE160 mezzanine joist in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Trace G-code lines back to 3D features across 19 plasma Lua 5.4 posts</strong>
    <span class="blog-inline-cta-text">Open this metric EN IPE160 mezzanine joist on MASSO G3, click any G-code block to highlight its source cope, bore, or bolt row in 3D, and verify diagnostics live across all 19 plasma dialects.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=XVDLasNADLz7KwZ6LtjOo0lhD4WG0EPaQj4gbNaKs80-zK5Mk3x95Tyg7U0ajWZGesCKOFmDxTvePhfVtISn81kHGwhf0WZGDFi9rNcfWI6ewUkbwvLRxIbghJTBEaNX7Ehzn6TVJsWcUc3ROZ29Rhcz56IPljO8L7w2-0Hc65zjph0VXYqGZONKlzlTstrBW9dsMhO5wux7c4CjHeNA1MWeVVWXIlZkjjK5JXcUUM3K20AnNj1jS9pvTOxIgnaXQs3LY117j21kjv4vllQ1kf1tdBJ3J8eqb9riqMaCok22UfWxRmfZ7NXkgumWNtd-Ks5orFbVTCTEXILC2GQc_ZaaDwlxUnf20z_DIefO6dCSkEcXcpAACCd1dx5f0MFajcd3UykKCs1wtLfyRIiEI1WXDbXFDw" class="blog-cta-primary blog-inline-cta-btn">Open EN IPE160 Joist in Live Editor</a>
  </div>
</div>
