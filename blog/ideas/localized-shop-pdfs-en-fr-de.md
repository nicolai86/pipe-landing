# Zero-Mojibake Offline Shop PDFs in English, French, and German

**Status:** Implemented (v1.4 #5)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** All RotaryCAM shop-generated PDFs (Quotes, Shop Travelers, Press-Brake Bend Guides, Fit-Up Packets, and CWB/AWS D1.1 MTR Dossiers) across Plasma and Fiber Laser workflows

## Hook / Angle

Bilingual and European fabrication shops (Quebec, France, Switzerland, Germany, Austria) often run English CAM stations in the office while handing printed Quotes, Shop Travelers, Press-Brake Bend Sheets, and Weld Fit-Up Packets to French- or German-speaking customers, brake operators, and fitters. Most PDF localization approaches either bloat installers with licensed TTF fonts, fail on air-gapped shop networks, corrupt accented characters (`PiÃ¨ce`, `StÃ¼ckliste`, `Main-d'?uvre`), or churn the entire CAM UI and G-code post-processor.

RotaryCAM v1.4 #5 solves this with a strict PDF-only boundary, single-pass WinAnsi/CP1252 encoding over built-in Type1 core fonts, and an embedded offline fabricator glossary that guarantees zero mojibake and zero runtime dependencies.

## Outline

### 1. Strict Shop-Document Boundary and Canonical Safety
- **Scope fence across all 6 PDF outputs (`pipe-web/internal/shoppdf/`):**
  1. Customer & Internal Quote PDF (`POST /process/:id/quote.pdf`, `/api/process/:id/quote.pdf`)
  2. Shop Traveler & Setup Sheet (`GET /process/:id/bom/traveler.pdf` and `00_SHOP_TRAVELER.pdf` inside Batch `.zip` archives)
  3. Press-Brake Bend Sequence PDF (`GET /process/:id/press-brake.pdf`, also embedded inside Travelers and Fit-Up Packets)
  4. Shop Fit-Up & Welding Build Sheet (`GET /api/sessions/:id/synthesis/fitup-packet.pdf`)
  5. MTR Traceability Dossier PDF (consumes the same `shoppdf/i18n` catalog)
  6. Vector QR and DataMatrix barcode blocks accompanying Travelers, Fit-Up Packets, and MTR Dossiers
- **Zero studio or G-code churn:** In-app web-studio UI stays strictly English (deferred to v1.6+) and G-code dialect syntax is completely untouched.
- **Untranslated canonical invariants:** Machine-readable QR/DataMatrix payloads, mill Heat-IDs, SHA-256 checksums, Ed25519 signatures, and structural standard codes (`CWB`, `AWS D1.1`, `ASME`, `EN 10204 3.1`) stay strictly canonical so shop scanners, ERPs, and compliance audits never break.

### 2. Zero-Mojibake WinAnsi (CP1252) Encoding Without Font Bloat
- **Core Type1 AFM coverage:** `fpdf` built-in `Helvetica` and `Courier` Type1 fonts emit `/Encoding /WinAnsiEncoding` with exact AFM glyph widths for 100% of required English, French, and German glyphs (`é, è, ê, ë, à, â, ç, ù, û, ô, î, ï, É, À, Ç, œ, Œ, Ÿ, «, », ä, ö, ü, Ä, Ö, Ü, ß, €, „, “, ”, °, ±, ², ³, ×, µ, §`). This gives zero embedded TTF file bloat, zero font-license risk, and 100% offline execution.
- **Single-pass leaf-boundary encoding (`EncodeWinAnsi`):** Maps all 27 printable CP1252 `0x80..0x9F` codepoints, fixing legacy sanitizer bugs where `œ` (`0x9C`), `Œ` (`0x8C`), `Ÿ` (`0x9F`), and `„` (`0x84`) degraded to `'?'` (turning French `"Main-d'œuvre"` into `"Main-d'?uvre"`). Preserves Latin-1 `0xA1..0xFF`, normalizes NBSP and narrow NBSP (`\u202F`, French thousands separator) to ASCII space, and maps non-CP1252 technical symbols to deterministic ASCII fallbacks (`≥ -> >=`, `≤ -> <=`, `→ -> ->`).
- **Three classic PDF encoding failure modes eliminated:**
  1. Never pass raw UTF-8 directly to `CellFormat` or `MultiCell` (causes double-byte `PiÃ¨ce` and `StÃ¼ckliste` mojibake); encode strictly once at the draw boundary via `pdfCellUTF8`, `pdfMultiCellUTF8`, and `fitPDFTextUTF8`.
  2. Always uppercase strings in UTF-8 *before* CP1252 conversion (`UpperWinAnsi`) so accented characters (`é -> É`, `ü -> Ü`, `ç -> Ç`) uppercase accurately instead of leaving broken bytes.
  3. Always run text truncation and width measurement (`GetStringWidth`) on single-byte CP1252 strings so 15% to 35% French and German label expansion wraps or scales cleanly inside tight shop-traveler table columns without overlapping borders.

### 3. Embedded Offline Fabricator Glossary and Locale Formatting
- **Zero-network embedded catalogs:** Compiled directly into the binary via `//go:embed locales/*.json` (`en.json`, `fr.json`, `de.json`), loaded once into concurrency-safe `Bundle` instances (`T(key)`, `Tf(key, args...)`).
- **Strict BCP-47 parsing (`ParseLang`):** Accepts regional tags such as `fr-CA` or `de_DE` (validating region subtags `^[a-z0-9]{2,8}$`) and normalizes them to their base subtag while rejecting malformed values.
- **Domain-authentic shop terminology (zero literal machine translations):**
  - Quote: `Devis` (`fr`), `Angebot` (`de`)
  - Shop Traveler: `Bon de fabrication` (`fr`), `Fertigungsbegleitschein` (`de`)
  - Kerf and Pierce: `Saignée` / `Amorçage` (`fr`), `Schnittfuge` / `Einstich` (`de`)
  - Remnant and Scrap: `Chute` / `Ferraille` (`fr`), `Restblech` / `Schrott` (`de`)
  - Press-Brake, Bend Deduction, and V-Die: `Presse plieuse` / `Perte au pli` / `Vé` (`fr`), `Abkantpresse` / `Biegeverkürzung` / `Matrize` (`de`)
  - Heat # and MTR: `Numéro de coulée` / `Certificat matière (EN 10204 3.1)` (`fr`), `Schmelznummer` / `Abnahmeprüfzeugnis (EN 10204 3.1)` (`de`)
  - Fit-Up Packet, Tack, and Labor: `Dossier d'assemblage et soudage` / `Pointage` / `Main-d'œuvre` (`fr`), `Heft- und Schweißplan` / `Heftnaht` / `Arbeitszeit` (`de`)
- **Automatic currency, number, and date formatting:** When letterhead format is `"auto"`, `Bundle` derives locale conventions automatically: `en` (`$1,234.56`, `YYYY-MM-DD`), `fr` (`1 234,56 €`, `DD/MM/YYYY`), and `de` (`1.234,56 €`, `DD.MM.YYYY`).

### 4. Single Preference Contract, Fail-Closed Validation, and MCP Parity
- **Single `⋮` preference key:** `default_shop_pdf_language` (proto tag `218`, validated `en` | `fr` | `de`, default `en`) exposed through a compact `PDF Language` (`EN` | `FR` | `DE`) selector with the right-hand 3-dot (`⋮`) `openPrefMenu` control in Quote, Batch Export, and Preferences modals.
- **Server-side inheritance and fail-closed validation:** Press-Brake and Fit-Up PDFs inherit `default_shop_pdf_language` automatically while accepting an explicit `?pdf_language=` query override. Shared `ResolveShopPDFLanguage` rejects invalid explicit values with HTTP `400` or an MCP error instead of silently emitting a quote in the wrong language.
- **First-class MCP parity:** Adds `pdf_language` to `export_quote_pdf`, `export_shop_traveler_pdf`, and `export_batch_zip`, and registers `export_press_brake_pdf` and `export_fitup_packet_pdf` so headless ERP and quoting automation produce complete localized shop packets.

### 5. Automated Catalog Gates and Decompressed-Stream E2E Verification
- **Unit-level catalog invariants (`catalog_test.go`):** Enforces 100% key parity across `en`, `fr`, and `de`, identical `fmt.Sprintf` verb counts and types, zero untranslated English fallbacks outside a tight allowlist (`CNC`, `QR`, `MIG`, `TIG`), and 100% WinAnsi encodability (`IsWinAnsiEncodable` asserting zero `?` replacements).
- **Decompressed PDF stream verification:** Behavioral Playwright E2E tests (`localized-shop-pdfs.spec.mjs`) download real Quote, Shop Traveler, Batch `.zip` (`00_SHOP_TRAVELER.pdf`), Press-Brake, and Fit-Up Packet PDFs, decompress FlateDecode streams via `zlib.inflateSync` and CP1252 decoding, and assert authentic French (`DEVIS`, `Pliage`, `GAMME DE PLIAGE`, `DOSSIER D'ASSEMBLAGE`, `Main-d'œuvre`) and German (`ANGEBOT`, `FERTIGUNGSBEGLEITSCHEIN`, `Schnittfuge`, `Biegeverkürzung`, `HEFT- UND SCHWEISSPLAN`) text with zero mojibake, reload-safe `⋮` preference persistence, and an untouched English studio UI.

## Key Shop-Floor Takeaways
- Set your shop's default document language once via the 3-dot (`⋮`) preference menu (`default_shop_pdf_language`) so every Traveler, Press-Brake Sheet, Fit-Up Packet, and MTR Dossier prints in your floor's language automatically.
- Override `EN`, `FR`, or `DE` per customer quote or headless MCP export (`pdf_language`) without changing your CAM workstation UI or risking G-code dialect regressions.
- Leave letterhead currency and date formatting on `"auto"` to adapt quotes cleanly between North American (`$1,234.56`, `YYYY-MM-DD`), French (`1 234,56 €`, `DD/MM/YYYY`), and German (`1.234,56 €`, `DD.MM.YYYY`) conventions.
- Rely on canonical Heat-IDs, vector QR/DataMatrix payloads, and `CWB` / `AWS D1.1` / `EN 10204 3.1` codes staying untranslated so barcode scanning and compliance audit trails remain deterministic across every language.
