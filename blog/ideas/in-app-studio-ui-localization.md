# Offline-First In-App Studio Localization Without Breaking G-Code or Shop Terminology

**Status:** Implemented (v1.6 #7)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Full RotaryCAM Studio UI and Shop-Generated PDFs across Plasma, Fiber Laser, Rotary, and Press-Brake workflows (`en`, `es`, `fr`, `de`)

## Hook / Angle

Multilingual fabrication shops hit two opposite failure modes with CNC CAM software. Either the studio UI stays English-only while table and press-brake operators work in Spanish, French, or German, or a naive translation layer leaks localized strings and comma decimals into G-code comments, controller macros, and state serialization, crashing the CNC control. RotaryCAM v1.6 #7 unifies the live Web Studio UI and printed shop packets onto one embedded, offline fabricator glossary while enforcing a strict canonical-English firewall around the CAM kernel, Timeline, MCP surface, and post-processor.

## Outline

### 1. One Embedded Fabricator Glossary for Both Screen and Clipboard
- Lift the v1.4 Shop PDF glossary (`pipe-web/internal/shoppdf/i18n/`) into a single shared Go package (`pipe-web/internal/i18n/`) backed by `//go:embed locales/*.json` across `en`, `es`, `fr`, and `de` (~22-24 KB per locale, 412 keys each).
- Unify `traveler.*`, `brake.*`, `fitup.*`, `quote.*`, `template_1to1.*`, `common.*`, and `studio.*` namespaces so trade terms never drift between the operator monitor and the printed clipboard packet:

| Key | EN | ES | FR | DE |
|---|---|---|---|---|
| `brake.bend_deduction_label` | Bend Deduction | Deducción de doblez | Perte au pli | Biegeverkürzung |
| `brake.dross_fmt` | Dross: %s | Escoria: %s | Bavure : %s | Bart: %s |
| `brake.col_v_die` | V-Die | Matriz V | Vé | Matrize |
| `brake.kpi_flat_blank` | FLAT BLANK (L x W) | DESARROLLO PLANO (L x A) | FLAN DÉVELOPPÉ (L x l) | ZUSCHNITT (L x B) |
| `brake.kpi_v_die` | RECOMMENDED V-DIE | MATRIZ EN V RECOM. | VÉ RECOMMANDÉ | EMPFOHLENE MATRIZE |
| `brake.legend_dn` | DN Bend (Dashed) | Doblez ABAJO (Discontinua) | Pli BAS (tirets) | Biegung TIEF (Gestrichelt) |

- Eliminate external translation APIs and CDN runtime dependencies so air-gapped shop-floor PCs localize instantaneously offline.

### 2. Server-Template + HTMX + ETag-Cached Client Hydration
- Register server-side Go template lookup (`{{t .Lang "key"}}` and `Tf` formatting) over `sync.Once`-cached locale maps alongside a lightweight client runtime (`pipe-web/static/i18n.js`, `window.RotaryI18n`).
- Serve `/static/i18n/{lang}.json` with strong SHA-256 ETags (`sum[:8]`) so repeat page loads and modal opens incur zero redundant payload transfer.
- Resolve the active locale through a deterministic precedence chain:
  1. Explicit URL query override (`?lang=de`)
  2. Persisted `rotary_ui_lang` cookie (`SameSite=Lax`, 1-year `max-age`)
  3. Saved `UserPreferences.default_ui_language`
  4. Document `<html lang>` attribute fallback
- Normalize BCP-47 regional tags strictly (`es-MX` to `es`, `fr_CA` to `fr`, `de-DE` to `de`) while safely falling back to `en` on unsupported tags.
- Enforce a three-tier key lookup fallback (`active locale` -> `English baseline` -> `raw key`) on both server (`i18n.T`) and browser (`window.RotaryI18n.t`) so an edge-case missing string never renders an empty button or blank table header.
- Re-hydrate `[data-i18n]`, `[data-i18n-title]`, and `[data-i18n-placeholder]` nodes on both `DOMContentLoaded` and every `htmx:afterSwap` partial swap, then emit `rotaryLanguageChanged` so operators switch languages live without reloading the page or losing active 3D CAD viewer state.

### 3. Decoupling Studio UI Language from Shop-Floor PDF Language
- Store `default_ui_language` in `UserPreferences` (allocated in the `v1.6` proto tag range `290..=299`, wired to the right-hand `⋮` default menu and `PUT /preferences`) independently from `default_shop_pdf_language`.
- Support mixed-language fabrication workflows natively: a CAM programmer can configure bevels, nests, and synthesis recipes in English or German while generating Spanish Shop Travelers, Fit-Up Packets, and Press-Brake Bend Sheets for the cutting table and press brake.
- Keep European comma (`,`) and dot (`.`) decimal input parsing orthogonal to UI language so typing `12,5` or `12.5` into kerf, thickness, or feedrate fields works consistently in every locale.

### 4. The Canonical-English Firewall Around CAM Semantics
- Enforce a hard boundary between presentation and machine execution: Rust IR enums, emitted G-code syntax and controller dialect headers, `rotarycam-mcp` tool schemas, and `TimelineOpPayload` undo/redo records stay strictly canonical English.
- Call out the concrete shop-floor failure modes this prevents: localized G-code comments or comma decimals tripping SimCNC, Mach3/4, or LinuxCNC parsers; translated enum names breaking Parametric Timeline replay; and unstable MCP keys breaking headless shop automation.
- Route any client-side catalog fetch error or preference-save HTTP failure into `window.RotaryErrors.capture` so broken locale state never fails silently.

### 5. Automated 100% Key Parity, Printf-Verb Safety, and Layout Overflow Gates
- Gate every build with `TestAllLocalesHave100PctKeyAndPrintfParity` (`pipe-web/internal/i18n/catalog_test.go`), asserting exact key-count parity across all four locales, rejecting blank translations, and regex-extracting Go `printf` format verbs (`%[+\-#0]*\d*(?:\.\d+)?[bcdeEfFgGopqstTxUv]`) in exact positional order.
- Prevent silent runtime formatting corruption (such as swapped `%d`/`%s` or dropped `%.1f` verbs in tonnage bands, kerf summaries, or sheet counters).
- Account for 25-45% string expansion in German and French fabrication labels by gating Playwright E2E checks on `scrollWidth <= clientWidth` across toolbars, tabs, and modals so controls never clip on shop-floor touchscreens.

## Key Shop-Floor Takeaways
- Set your personal Studio UI language from the header selector or `default_ui_language` (`⋮` menu) without changing the printed Shop Traveler language used on the floor.
- Expect identical welding, plasma, laser, and press-brake terms on screen and on paper because both draw from the same embedded offline glossary.
- Switch languages mid-job safely: active 3D models, nests, G-code output, and Parametric Timeline undo history stay untouched and controller-safe.
- Trust localized tonnage, kerf, and setup callouts: automated printf-verb parity tests verify every numeric placeholder against the English engineering baseline.
