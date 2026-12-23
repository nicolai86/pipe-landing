---
title: "Offline Studio Localization Without Breaking G-Code or Shop Terms"
date: 2027-06-13
slug: in-app-studio-ui-localization
description: "How RotaryCAM v1.6 localizes the Studio top navigation and v1.6 Wave B inspector panels in English, Spanish, French, and German using an offline embedded catalog while keeping G-code, IR, and Timeline strictly canonical English."
tags: [v1.6, localization, shop-floor, post-processors, studio-ui]
author: "Raphael Randschau"
image: /blog/assets/in-app-studio-ui-localization-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Run One Studio in Four Shop Languages"
cta_text: "Test RotaryCAM offline on your own STEP or DXF parts with English, Spanish, French, or German UI and controller-safe G-code."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Walk onto a busy fabrication floor and you rarely hear one language. A programmer at the office workstation nests 6 mm (1/4") mild steel brackets and 10 mm structural gussets in English or German. Ten meters away, the plasma operator reads Spanish on the gantry monitor, and the press-brake operator forms those blanks off a French or Spanish bend sheet.

Multilingual shops usually hit one of two CAM failures. Either the software stays English-only, forcing operators to guess terms like *Kerf*, *Pierce Delay*, or *Bend Deduction* while reconciling mismatched words between screen and clipboard, or a bolted-on translation layer leaks localized strings and comma decimals into G-code comments, controller macros, and project state. One stray `12,5` feedrate or accented comment in a SimCNC, Mach3/4, or LinuxCNC file can halt a cut mid-sheet and scrap a full 1,250 x 2,500 mm plate.

RotaryCAM v1.6 (#7) addresses both problems. It introduces offline-first UI localization in English (`en`), Spanish (`es`), French (`fr`), and German (`de`) for the Studio top navigation bar and v1.6 Wave B inspector panels, seeded from the same fabricator terminology as our Shop PDFs, while enforcing a strict canonical-English firewall around the CAM kernel, Parametric Timeline, MCP surface, and post-processor.

![Three-panel engineering diagram showing the offline embedded fabricator catalog for the web studio, the locale precedence and ETag hydration pipeline, and the canonical-English firewall isolating G-code and CAM IR.](../assets/in-app-studio-ui-localization-overview.png "Offline fabricator catalog, live HTMX hydration, and the canonical-English CAM firewall (click to zoom)")

## 1. An Embedded Fabricator Glossary Built for Offline Shops

In v1.4, RotaryCAM added localized Shop-Generated PDFs (Shop Travelers, Fit-Up Packets, and Press-Brake Bend Sheets) backed by `pipe-web/internal/shoppdf/i18n/`. In v1.6, we seed a dedicated Web Studio localization package (`pipe-web/internal/i18n/`) compiled into the binary via `//go:embed locales/*.json` using that same fabricator terminology.

Each locale (`en`, `es`, `fr`, `de`) holds 412 keys in ~22-24 KB of JSON spanning 9 top-level namespaces (`traveler.*`, `brake.*`, `fitup.*`, `quote.*`, `template_1to1.*`, `common.*`, `laser.*`, `mtr.*`, and `studio.*`). Today, the 32 `studio.*` keys drive 17 `data-i18n*` bindings across the Studio top navigation bar (`index.html`) and the v1.6 Wave B inspector panels (`closed_loop_smartcam_card.html`, `laser_v16_arm_controls.html`, and `synthesis_dag_overlay.html`), while core workspace tabs, modals, and main CAM panels remain in English as coverage expands incrementally. Shop PDF renderers in `pipe-web/internal/shoppdf/` still compile against their separate `pipe-web/internal/shoppdf/i18n/` catalog (390 keys, including 10 Quote v2 keys slated for consolidation into `pipe-web/internal/i18n/`), while sharing the same core trade vocabulary:

| Key | EN | ES | FR | DE |
|---|---|---|---|---|
| `brake.bend_deduction_label` | Bend Deduction | Deducción de doblez | Perte au pli | Biegeverkürzung |
| `brake.dross_fmt` | Dross: %s | Escoria: %s | Bavure : %s | Bart: %s |
| `brake.col_v_die` | V-Die | Matriz V | Vé | Matrize |
| `brake.kpi_flat_blank` | FLAT BLANK (L x W) | DESARROLLO PLANO (L x A) | FLAN DÉVELOPPÉ (L x l) | ZUSCHNITT (L x B) |
| `brake.kpi_v_die` | RECOMMENDED V-DIE | MATRIZ EN V RECOM. | VÉ RECOMMANDÉ | EMPFOHLENE MATRIZE |
| `brake.legend_dn` | DN Bend (Dashed) | Doblez ABAJO (Discontinua) | Pli BAS (tirets) | Biegung TIEF (Gestrichelt) |

Notice the trade-specific phrasing: *Perte au pli* and *Biegeverkürzung* instead of literal machine translations, and *Vé* or *Matrize* for a press-brake V-die. Because every JSON catalog is embedded in the binary, there are zero external translation APIs and zero CDN dependencies. Air-gapped shop-floor PCs localize instantaneously offline.

## 2. Live Language Switching Without Reloading Your 3D Nest

A CAM studio is not a static page. Operators pan 3D tube assemblies, tweak lead-ins, inspect nests, and swap HTMX inspector panels continuously. Switching languages should never force a reload that wipes out the active 3D viewport.

RotaryCAM hydrates localized UI controls on the client via `window.RotaryI18n` (`pipe-web/static/i18n.js`), keeping initial HTML fast and English-safe while swapping translated labels in place:

- **Client-side `data-i18n` hydration:** Initial HTML renders in English (with `i18n.T` registered as `t` in Go's `template.FuncMap` for future server-side template use). On `DOMContentLoaded` and every `htmx:afterSwap`, `pipe-web/static/i18n.js` fetches the active catalog and updates `[data-i18n]`, `[data-i18n-title]`, and `[data-i18n-placeholder]` nodes in place.
- **ETag-cached catalogs:** `/static/i18n/{lang}.json` ships with a strong SHA-256 ETag (`sum[:8]`), eliminating redundant transfers on repeat loads and panel swaps.
- **Deterministic precedence:** Locale resolution follows four steps: URL query (`?lang=de`) -> `rotary_ui_lang` cookie (`SameSite=Lax`, 1-year `max-age`) -> saved `UserPreferences.default_ui_language` -> `<html lang>` fallback.
- **BCP-47 normalization and safe fallback:** Regional tags normalize cleanly (`es-MX` to `es`, `fr_CA` to `fr`, `de-DE` to `de`; unsupported tags default to `en`). On the server, `i18n.T` falls back across `active locale` -> `English baseline` -> `raw key`. In the browser, `applyDom` only replaces text when the active locale defines the key, leaving server-rendered English DOM text intact if a key is missing; `window.RotaryI18n.t(key)` falls back to `cache.en` if the English catalog has already been loaded in that tab, and otherwise returns the raw key.

When an operator switches languages, `window.RotaryI18n` re-hydrates those bound nodes immediately and emits `rotaryLanguageChanged`. Active 3D models, nests, and unsaved parameters stay intact.

> **Cut miscommunication at the table and press brake.** When your gantry monitor and printed bend sheet use the exact same fabricator terms in your crew's native language, operators stop guessing die widths and kerf offsets, and fewer 6 mm and 10 mm plates end up in the scrap bin. [Download the Free Trial](../../download/thanks.html) and test RotaryCAM offline on your own parts.

## 3. Decoupling Studio UI Language from Shop-Floor PDF Language

In many shops, the CAM programmer and the floor crew speak different primary languages. Tying UI and PDF language to one global toggle forces someone into their second language.

In v1.6, `default_ui_language` lives in `UserPreferences` (proto tag `290`, wired to `PUT /preferences` and the right-hand `⋮` default menu) independently from `default_shop_pdf_language`. A programmer can configure 45-degree bevels, kerf offsets, and synthesis recipes in English or German while emitting Spanish Shop Travelers, Fit-Up Packets, and Press-Brake Bend Sheets for the table and brake.

Decimal input parsing also stays orthogonal to UI language: typing `12,5` or `12.5` into kerf, plate thickness, or feedrate fields works identically in every locale.

## 4. The Canonical-English Firewall Around CAM Semantics

Localization belongs strictly at the human presentation boundary, never inside machine execution. RotaryCAM enforces a hard architectural firewall between what operators read and what the CAM engine and CNC controller execute:

```text
+-------------------------------------------------------------------+
|  PRESENTATION LAYER (Localized: en / es / fr / de)                |
|  - Studio Top Nav & Wave B HTMX Panels (data-i18n* attributes)    |
|  - Browser Hydrator (window.RotaryI18n, SHA-256 ETag JSON)        |
|  - Shop PDFs (Travelers, Bend Sheets, Fit-Up Packets, Quotes)     |
+===================================================================+
|                  CANONICAL-ENGLISH FIREWALL                       |
+===================================================================+
|  EXECUTION & STATE LAYER (Strictly Canonical English, Dot-Decimal)|
|  - Rust CAM IR Enums & Geometry/Toolpath Kernel                   |
|  - G-Code Post-Processor & Controller Dialects (SimCNC/Mach/Linux)|
|  - TimelineOpPayload Undo/Redo Records                            |
|  - rotarycam-mcp Tool Schemas & Headless Automation APIs          |
+-------------------------------------------------------------------+
```

That boundary eliminates three real production failure modes:

1. **Controller parser crashes:** Emitted G-code coordinates, feedrates, dialect headers, and comments stay canonical ASCII with dot-decimals (`G01 X125.500 F2400`). Switching the UI to German or French will never inject `X125,500` or non-ASCII text into SimCNC, Mach3/4, or LinuxCNC.
2. **Broken undo/redo history:** `TimelineOpPayload` records stay canonical English, so a job started by a German programmer can be opened, replayed, and undone safely by a Spanish or English operator.
3. **Unstable automation:** `rotarycam-mcp` tool schemas and parameters never change with UI locale, keeping headless quoting and nesting pipelines deterministic.

We also refuse to let locale state fail silently. If a client-side catalog fetch fails or a `PUT /preferences` save returns an HTTP error, the failure is captured directly in `window.RotaryErrors.capture` so it surfaces in diagnostics instead of leaving the UI half-translated.

## 5. Automated 100% Key Parity, Printf-Verb Safety, and Layout Overflow Gates

Maintaining four languages by hand breaks quickly without automated gates. A single dropped format specifier like `%.1f` or a swapped `%d`/`%s` in a translated string can silently scramble a press-brake tonnage callout, kerf summary, or sheet counter at runtime.

Every build runs `TestAllLocalesHave100PctKeyAndPrintfParity` (`pipe-web/internal/i18n/catalog_test.go`), which enforces three strict invariants across all four catalogs:

- **100% key parity:** Every locale must contain the exact same 412 keys as the English baseline, with zero missing keys and zero extra orphan keys.
- **Zero blank translations:** Empty or whitespace-only values fail the test immediately.
- **Exact `printf` verb order:** A regex extracts every Go format verb (`%[+\-#0]*\d*(?:\.\d+)?[bcdeEfFgGopqstTxUv]`) from both the English baseline and the translated string and asserts an exact positional match.

The other classic localization bug in CNC software is UI clipping. German and French fabrication terms expand 25 to 45% over English (*RECOMMENDED V-DIE* becomes *EMPFOHLENE MATRIZE*, *Bend Deduction* becomes *Biegeverkürzung*), which can easily push an unguarded navigation bar past the viewport edge. Our Playwright E2E suite switches through all four locales (`en`, `es`, `fr`, `de`) at a `1440 x 900` viewport and asserts top-level `documentElement.scrollWidth <= documentElement.clientWidth + 1` so translated labels do not introduce horizontal page overflow.

## Try It on Your Own Shop Parts

Whether your team runs plasma, fiber laser, rotary tube, or press-brake forming in English, Spanish, French, or German, RotaryCAM keeps your screen, your printed shop packets, and your CNC G-code aligned offline with zero cloud lock-in.

Load your own STEP assemblies or DXF flat blanks and see how the workflow feels on real shop parts. [Download the Free Trial](../../download/thanks.html) to run RotaryCAM locally today.
