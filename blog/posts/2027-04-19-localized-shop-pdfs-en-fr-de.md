---
title: "Zero-Mojibake Offline Shop PDFs in English, French, and German"
date: 2027-04-19
slug: localized-shop-pdfs-en-fr-de
description: "How RotaryCAM v1.4 localizes quotes, shop travelers, press-brake sheets, fit-up packets, and MTR dossiers into English, French, and German offline with zero font bloat and zero mojibake."
tags: [v1.4, quoting, shop-floor, localization, press-brake, traceability]
author: "Raphael Randschau"
image: /blog/assets/localized-shop-pdfs-en-fr-de-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Print Shop PDFs Your Floor Actually Reads"
cta_text: "Test RotaryCAM offline on your own STEP and DXF files and export clean English, French, and German shop packets."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Walk through a fabrication shop in Quebec, France, Switzerland, Germany, or Austria and you will see the same split everywhere. The CAM programmer sits at an English workstation programming 6 mm mild steel brackets on a plasma table or 3 mm 304 stainless enclosures on a fiber laser. Ten minutes later, printed Shop Travelers, Press-Brake Bend Sheets, and Fit-Up Packets land in front of French- or German-speaking brake operators and welders, while the Customer Quote goes out to a regional buyer.

When CAM software localizes PDFs the naive way, three things break fast. It bundles megabytes of licensed TrueType fonts and still fails on air-gapped shop networks, dumps raw UTF-8 into PDF streams so headers print as `PiÃ¨ce`, `StÃ¼ckliste`, or `Main-d'?uvre`, or feeds strings through literal translation tools that invent terms nobody on a fab floor uses. Worse, French and German labels run 15% to 35% longer than English. When a tight table column clips `Biegeverkürzung` or pushes a V-die callout across a border on a 6 mm plate job, a brake operator wastes 20 minutes checking prints or bends the wrong flange first.

RotaryCAM v1.4 solves this with a strict PDF-only boundary, single-pass WinAnsi (CP1252) encoding over built-in Type1 core fonts, and an embedded offline fabricator glossary.

![Three-panel engineering diagram showing RotaryCAM's PDF-only localization boundary across six shop documents, single-pass UTF-8 to WinAnsi CP1252 encoding over built-in Type1 fonts, and embedded offline English, French, and German fabricator glossaries with canonical QR and MTR preservation.](../assets/localized-shop-pdfs-en-fr-de-overview.png "PDF-only localization boundary, single-pass CP1252 encoding, and offline shop glossary (click to zoom)")

## 1. Draw a Hard Fence Around Shop PDFs

Multi-language software often creates risk without helping the floor when it translates every UI button, log line, and post-processor at once. Your CAM programmer already knows the English studio layout, and your CNC controller does not want localized comments or stray bytes inside a `.nc` program.

In v1.4, localization is strictly fenced to the six shop-generated PDF outputs across Plasma and Fiber Laser workflows:

1. **Customer and Internal Quote PDFs**
2. **Shop Travelers and Setup Sheets** (standalone downloads and `00_SHOP_TRAVELER.pdf` inside Batch `.zip` archives)
3. **Press-Brake Bend Sequence PDFs** (standalone and embedded inside Travelers and Fit-Up Packets)
4. **Shop Fit-Up and Welding Build Sheets**
5. **MTR Traceability Dossier PDFs** (consuming the same offline catalog)
6. **1:1 Printable Template PDFs** (full-scale flat-pattern and coped-pipe wrap templates)

The web studio stays strictly English (full UI localization is deferred to v1.6+), and G-code dialect syntax is completely untouched.

Just as critical is what stays **untranslated**. Vector QR and DataMatrix barcode payloads attached to Shop Travelers and MTR Traceability Dossiers, mill Heat-IDs, SHA-256 checksums, Ed25519 signatures, and standard codes (`CWB`, `AWS D1.1`, `ASME`, `EN 10204 3.1`) remain strictly canonical. Barcode scanners, ERPs, and compliance auditors read the exact same identifiers in every language.

## 2. Zero-Mojibake CP1252 Encoding Without Font Bloat

You do not need embedded TrueType fonts to print French or German accents cleanly. PDF's built-in `Helvetica` and `Courier` Type1 core fonts emit `/Encoding /WinAnsiEncoding` with exact AFM glyph widths for 100% of required English, French, and German glyphs:

```text
French:  é è ê ë à â ç ù û ô î ï É À Ç œ Œ Ÿ « »
German:  ä ö ü Ä Ö Ü ß „ “ ”
Shop/SI: € ° ± ² ³ × µ §
```

Built-in Type1 fonts deliver zero font-file bloat, zero font-license risk, fast rendering on shop tablets, and 100% offline execution.

Because `WinAnsiEncoding` expects single-byte CP1252 strings rather than UTF-8, we route text draw calls through one deterministic pipeline:

```text
UTF-8 String ("Main-d'œuvre · 1 234,56 €")
  -> 1. Optional UpperWinAnsi (explicit headers/badges only: ß -> SS, then UTF-8 ToUpper)
  -> 2. EncodeWinAnsi once at the leaf draw boundary (0x80..0x9F + Latin-1 + NBSP/NNBSP + >=, <=, ->)
  -> 3. Measure & truncate in CP1252 (exact AFM widths for +15-35% labels)
  -> PDF Content Stream (zero mojibake, zero border overflow)
```

This eliminates three classic PDF bugs:

1. **Full CP1252 `0x80..0x9F` mapping:** Legacy sanitizers that only pass Latin-1 (`0xA1..0xFF`) turn French `œ` (`0x9C`), `Œ` (`0x8C`), `Ÿ` (`0x9F`), German `„` (`0x84`), and narrow non-breaking spaces (`\u202F`) into `'?'`, printing `"Main-d'œuvre"` as `"Main-d'?uvre"`. Our encoder maps all 27 printable `0x80..0x9F` codepoints, normalizes NBSP and narrow NBSP to ASCII space, and converts non-CP1252 symbols (`≥`, `≤`, `→`) to deterministic ASCII (`>=`, `<=`, `->`).
2. **Single-pass leaf encoding:** Passing raw UTF-8 into PDF draw calls causes double-byte mojibake (`PiÃ¨ce`, `StÃ¼ckliste`). Every cell, multi-cell block, and fitted label preserves mixed case and encodes strictly once at the draw boundary (`pdfCellUTF8`, `pdfMultiCellUTF8`, `fitPDFTextUTF8`).
3. **Explicit header uppercasing before encoding, measure after encoding:** Mixed-case body text never gets uppercased by the leaf draw helpers. When explicit header or badge call sites need all-caps labels, `UpperWinAnsi` pre-replaces German `ß` with `SS` before running `strings.ToUpper` in UTF-8 (`é -> É`, `ü -> Ü`) and encoding to CP1252. Measuring and truncating afterward on single-byte CP1252 strings gives `GetStringWidth` exact WinAnsi widths so longer French and German headers wrap cleanly inside tight traveler columns.

> **Clearer shop prints mean faster setups and fewer scrapped parts.**
> When every Traveler, Bend Sequence, and Fit-Up Packet prints in your floor's language with clean accents and properly wrapped columns, operators stay at the brake and weld bench instead of decoding office sheets.
> [Download the Free Trial](../../download/thanks.html)

## 3. Authentic Fabricator Glossary and Auto Locale Formatting

All four embedded locale catalogs (`en.json`, `fr.json`, `de.json`, and `es.json`) are compiled directly into the RotaryCAM binary via `//go:embed locales/*.json`. Nothing hits the network on air-gapped shop PCs. Incoming language tags go through strict BCP-47 parsing so regional tags like `fr-CA` or `de_DE` normalize to `fr` and `de` while malformed values are rejected.

Every string uses real shop-floor terminology rather than literal machine translations:

| Concept | English (`en`) | French (`fr`) | German (`de`) |
|---|---|---|---|
| Quote | Quote | Devis | Angebot |
| Shop Traveler | Shop Traveler | Bon de fabrication | Fertigungsbegleitschein |
| Kerf / Pierce | Kerf / Pierce | Saignée / Amorçage | Schnittfuge / Einstich |
| Remnant / Scrap | Remnant / Scrap | Chute / Ferraille | Restblech / Schrott |
| Press-Brake / Bend Deduction / V-Die | Press-Brake / Bend Deduction / V-Die | Presse plieuse / Perte au pli / Vé | Abkantpresse / Biegeverkürzung / Matrize |
| Heat # / MTR | Heat # / MTR | Numéro de coulée / Certificat matière (EN 10204 3.1) | Schmelznummer / Abnahmeprüfzeugnis (EN 10204 3.1) |
| Fit-Up Packet / Tack / Labor | Fit-Up Packet / Tack / Labor | Dossier d'assemblage et soudage / Pointage / Main-d'œuvre | Heft- und Schweißplan / Heftnaht / Arbeitszeit |

Number separators, currency symbol placement, and dates adapt automatically too. When your letterhead format is set to `"auto"`, RotaryCAM derives regional formatting from the active PDF language while keeping your letterhead's configured currency symbol (default `"$"`, or `"€"` when explicitly set on the letterhead):

- **English (`en`):** `$1,234.56` and `YYYY-MM-DD`
- **French (`fr`):** `1 234,56 $` (or `1 234,56 €` with a `€` letterhead) and `DD/MM/YYYY`
- **German (`de`):** `1.234,56 $` (or `1.234,56 €` with a `€` letterhead) and `DD.MM.YYYY`

A shop in Montreal or Zurich can keep one letterhead and still switch number separators, symbol placement, and date formats between English, French, and German buyers with zero manual edits (or set its letterhead currency symbol to `€` to print `1 234,56 €` and `1.234,56 €` for euro quotes).

## 4. One Preference, Fail-Closed Validation, and MCP Parity

Rather than scattering separate language dropdowns everywhere, v1.4 uses one preference key: `default_shop_pdf_language` (`en`, `fr`, `de`, or `es`, default `en`).

The Quote modal exposes a compact `PDF` (`EN` | `FR` | `DE` | `ES`) selector with the right-hand 3-dot (`⋮`) preference menu, the Preferences modal exposes `Shop PDF Language` (`EN` | `FR` | `DE` | `ES`), and the Batch Export modal exposes `PDF Language` (`EN` | `FR` | `DE`) with its own 3-dot (`⋮`) menu. Save your floor language once, and Press-Brake Sheets, Fit-Up Packets, Travelers, 1:1 Templates, and MTR Dossiers inherit it automatically on the server while still accepting an explicit `?pdf_language=` override per export.

Validation fails closed. Passing an invalid code like `?pdf_language=xx` returns HTTP `400` or an explicit MCP error instead of silently printing a quote in the wrong language. For headless ERP and quoting pipelines, `rotarycam-mcp` exposes `pdf_language` across `export_quote_pdf`, `export_shop_traveler_pdf`, `export_batch_zip`, `export_press_brake_pdf`, `export_fitup_packet_pdf`, `export_mtr_dossier_pdf`, and `export_template_1to1_pdf`.

## 5. Decompressed PDF Stream Verification

We verify localization on real PDF bytes, not just JSON files. Unit-level catalog tests enforce six invariants across all embedded locales on every build:

1. **100% key parity** across `en`, `fr`, `de`, and `es`.
2. **Matching `fmt.Sprintf` verb counts and types** across all format strings.
3. **Zero untranslated English fallbacks** outside a per-locale allowlist of full catalog keys whose entire value matches English (cognates and shared labels like `common.date` = `"Date"`, `brake.col_id` = `"ID"`, `brake.col_angle` = `"Angle"`, and `laser.gas_air` = `"Air"` in French; `brake.col_id` in German; `common.material` and `quote.subtotal` in Spanish).
4. **100% WinAnsi encodability**, asserting zero `'?'` replacements.
5. **No NFD combining marks** (`U+0300`..`U+036F`), keeping accented glyphs precomposed for single-byte encoding.
6. **Zero em-dashes** (`U+2014`) in catalog strings.

Go unit tests verify decompressed Press-Brake Bend Sheet streams (`GAMME DE PLIAGE`, `Biegeverkürzung`) alongside the other PDF generators. End-to-end Playwright tests download real Internal Cost Quote, Shop Traveler, MTR Dossier, Fit-Up Packet, Batch `.zip` (`00_SHOP_TRAVELER.pdf`), and Spanish 1:1 Template PDFs, decompress their `FlateDecode` streams, decode CP1252 bytes, and verify authentic French (`Devis`, `main-d'œuvre`, `DOSSIER D'ASSEMBLAGE`) and German (`Angebot`, `FERTIGUNGSBEGLEITSCHEIN`, `Schnittfuge`, `HEFT- UND SCHWEISSPLAN`) text with zero mojibake, reload-safe `⋮` preference persistence, and an untouched English studio UI.

## Try RotaryCAM on Your Own Parts

If your shop runs English CAM in the office and hands printed travelers, bend sheets, or quotes to French- or German-speaking teams and customers, test RotaryCAM offline on your own STEP and DXF assemblies and inspect the PDF output straight on your shop floor.

[Download the Free Trial](../../download/thanks.html)
