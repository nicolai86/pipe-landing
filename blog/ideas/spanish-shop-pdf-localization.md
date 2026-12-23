# Bilingual Fab Shops Without the Chaos: Printing Spanish Shop Travelers and Quotes Straight From English CAM

**Status:** Implemented (v1.4 #7)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** All RotaryCAM shop-generated PDFs (Customer and Internal Quotes, Shop Travelers, Welder Fit-Up Packets, Press-Brake Bend Guides, Laser Cost Breakdowns, CWB/AWS D1.1 MTR Dossiers, and 1:1 Printable Templates) across Plasma and Fiber Laser workflows

## Hook / Angle

Spanish is the second most widely spoken language on North American welding, steel fabrication, and plasma/laser shop floors, and the primary language across US border, Mexican, and Latin American shops. Most CAM suites still force an all-or-nothing choice: flip the entire CAD/CAM workstation UI into awkward machine-translated menus, or hand English-only travelers, bend guides, and quotes to Spanish-speaking welders, press-brake operators, and customers.

RotaryCAM v1.4 #7 extends v1.4 #5's offline PDF-only localization engine with North American fabrication-authentic Spanish (`es`) across all seven shop-generated PDFs (including 1:1 printable templates). It uses zero-dependency CP1252/WinAnsi encoding and NFC-normalized glossaries so every accent and `ñ` prints cleanly on air-gapped shop stations with zero web-studio UI churn and zero G-code dialect changes.

## Outline

### 1. Seven Shop Documents, Zero Studio or G-Code Churn
- **Full document coverage wired to `pipe-web/internal/shoppdf/i18n`:**
  1. Customer and Internal Quote PDF (`quote_pdf.go`)
  2. Shop Traveler PDF and `00_SHOP_TRAVELER.pdf` inside Batch `.zip` archives (`traveler_pdf.go`, `traveler_cut_to_weld.go`, `traveler_remnants.go`)
  3. Welder Fit-Up and Build Sheet PDF (`fitup_packet_pdf.go`, `fitup_packet_pdf_weld_plan.go`)
  4. Press-Brake Bend Sequence PDF (`press_brake_pdf.go`)
  5. Laser Assist Gas, Energy, and Optics Cost Breakdown block (`laser_cost_pdf.go`)
  6. CWB / AWS D1.1 / ASME MTR Traceability Dossier PDF (`mtr_dossier_pdf.go`)
  7. 1:1 Printable Template PDF (`template_1to1_pdf.go`, wired via `templateLabelsFromBundle(i18n.For(lang))` and `pdfCellUTF8` for stamps, overlap hints, and calibration ruler instructions)
- **Strict scope fence:** The web studio remains strictly English and G-code dialect emission is untouched.
- **Untranslated canonical invariants:** Shop codes and cryptographic/compliance fields (`CNC`, `QR`, `MIG`, `TIG`, `CWB`, `AWS D1.1`, `ASME`, `N2`, `O2`, Heat-IDs, SHA-256 digests, and Ed25519 signatures) remain canonical so barcode scanners and audit trails never break.

### 2. North American Fabrication Spanish Over Machine Translation
- **Embedded offline dictionary:** `pipe-web/internal/shoppdf/i18n/locales/es.json` (~20 KB, compiled via `//go:embed locales/*.json`) maintains exact 1:1 key parity with `en.json` and runs with zero network calls.
- **Shop-floor terminology standardized for North American fabrication (not literal translation or Peninsular phrasing):**
  - Quote: `Cotización` (preferred over `Presupuesto` in North American fab quoting)
  - Shop Traveler: `Orden de fabricación` / `Hoja de ruta`
  - Plate, Sheet, and Gauge: `Lámina / Placa` and `Calibre`
  - Kerf, Pierce, and Bevel: `Sangría (Kerf)` / `Sangría`, `Perforación inicial`, and `Bisel`
  - Remnant and Scrap: `Retazo` and `Chatarra`
  - Press-Brake, Bend, Bend Deduction, and V-Die: `Prensa dobladora`, `Doblez`, `Deducción de doblez`, and `Matriz en V`
  - Heat # and MTR: `Número de colada` and `Certificado de material (EN 10204 3.1)`
  - Fit-Up Packet, Tack, and Labor: `Paquete de armado y soldadura`, `Punteo`, and `Mano de obra`
  - 1:1 Template and Calibration Ruler: `Plantilla a escala 1:1` and `Regla de verificación (imprima al 100%)`
- **North American locale formatting defaults:** `FormatNumber` formats `1,234.56`, `FormatCurrency` defaults to `$1,234.56` when letterhead currency is `"auto"` (consistent with US and Mexican quoting; shops in Spain can set `€` explicitly in Shop Rates/Letterhead), and `FormatDate` emits `DD/MM/YYYY`.

### 3. CP1252/WinAnsi Encoding, NFC Normalization, and Spanish Label Expansion
- **Zero-mojibake accent mapping without TTF bloat:** Every Spanish accent and inverted punctuation glyph (`á, é, í, ó, ú, ñ, ü, Á, É, Í, Ó, Ú, Ñ, Ü, ¿, ¡, °, ±, ², ³, ×, €`) encodes cleanly in `EncodeWinAnsi` (`0xA1..0xFF` Latin-1 and `0x80..0x9F` CP1252) over built-in `fpdf` Type1 core fonts, preventing UTF-8 mojibake (`CotizaciÃ³n`, `DiseÃ±o`) and `'?'` fallback corruption.
- **macOS NFD combining-rune trap eliminated:** An automated NFC normalization gate across all `locales/*.json` rejects decomposed combining marks (`0x0300..0x036F`) before encoding so accents edited on macOS never split into unencodable rune pairs.
- **Handling 15% to 25% Spanish text expansion:** Labels like `Deducción de doblez` run significantly wider than `Bend Deduction`. Narrow table headers use compact fabrication abbreviations (`Cant.`, `Esp.`, `P. Unit.`, `Importe`), route through `fitPDFTextUTF8` on single-byte CP1252 widths, and are checked by deterministic `fpdf.GetStringWidth` column-width overflow tests.

### 4. Zero-Schema-Churn Preference Reuse, BCP-47 Parsing, and MCP Parity
- **Reuses existing proto tag `218` (`default_shop_pdf_language`):** Expands validation from `en | fr | de` to `en | fr | de | es` identically across Go (`preferences_v14_watch_mtr.go`, `ResolveShopPDFLanguage` in `services.go`), Rust (`detail_dto_preferences_v14.rs`), and the `PDF Language` selector (`<option value="es">Español (ES)</option>`) with `⋮` `openPrefMenu` in Quote, Batch Export, Preferences, and 1:1 Template popovers. Because PDF export language is read-only, it introduces zero new proto tags and zero `TimelineOpPayload` churn.
- **Fail-closed BCP-47 regional parsing (`ParseLang`):** Accepts `"es"` plus regional tags (`"es-MX"`, `"es-US"`, `"es-ES"`, `"es_MX"`) while keeping `isValidRegionSubtag` strict so malformed tags (`"es-!"`, `?pdf_language=xx`) fail closed with HTTP `400` or an explicit MCP error.
- **First-class MCP parity:** Extends `pdf_language` across `tools_commercial.go`, `tools_preferences.go`, `tools_sheet_unfold.go`, `tools_synthesis.go`, and `tools_watch_mtr.go` (`export_quote_pdf`, `export_shop_traveler_pdf`, `export_batch_zip`, `export_press_brake_pdf`, `export_fitup_packet_pdf`, `export_mtr_dossier_pdf`, and `export_template_1to1_pdf`), backed by `tools_localized_pdf_test.go`.

### 5. Per-Locale Cognate Gates and Decompressed-Stream Verification
- **Strict catalog invariants (`catalog_test.go`):** Refactors `sameAsENAllowlist` to be per-locale so genuine Spanish cognates (`Material`, `Subtotal`) pass while `fr` and `de` remain strict, alongside 100% key parity, `fmt.Sprintf` verb parity, NFC normalization, WinAnsi encodability, and zero-em-dash checks.
- **End-to-end binary stream verification:** Both Go unit tests (`localized_pdfs_test.go`) and Playwright behavioral E2E (`localized-shop-pdfs.spec.mjs`) render all seven PDF types in `LangES`, decompress every FlateDecode stream, decode CP1252, and verify authentic Spanish strings (`COTIZACIÓN`, `ORDEN DE FABRICACIÓN`, `Sangría`, `Prensa dobladora`, `Doblez`, `Bisel`, `PAQUETE DE ARMADO`, `Mano de obra`, `Plantilla a escala 1:1`), clean diacritics (`ó, ñ, á, é, í, ú, ¿, ¡`), zero mojibake (`Ã`), reload-safe `⋮` preference persistence, HTTP `400` on invalid tags, and an untouched English studio UI.

## Key Shop-Floor Takeaways
- Set `Español (ES)` once via the right-hand `⋮` (`default_shop_pdf_language`) menu so every Shop Traveler, Fit-Up Packet, Press-Brake Sheet, MTR Dossier, and 1:1 Template prints in Spanish while the CAM workstation stays in English.
- Override `pdf_language` (`"es"`, `"es-MX"`, `"es-US"`, or `"es-ES"`) per quote or headless MCP export to issue a Spanish `Cotización` for a customer without changing shop-wide defaults.
- Leave Shop Letterhead currency on `"auto"` for North American `$1,234.56` quoting, or configure `€` explicitly in Shop Rates for European Spanish shops.
- When printing 1:1 paper templates for manual fit-up or gusset checks, print at 100% scale and verify the localized `Regla de verificación (imprima al 100%)` calibration ruler before scribing steel.
