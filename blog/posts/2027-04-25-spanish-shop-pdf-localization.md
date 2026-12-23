---
title: "Bilingual Fab Shops Without the Chaos: Spanish Shop PDFs Straight From English CAM"
date: 2027-04-25
slug: spanish-shop-pdf-localization
description: "How RotaryCAM v1.4 prints authentic North American fabrication Spanish across all six shop PDFs offline, with crisp accents and without changing your English CAM menus."
tags: [v1.4, quoting, localization, press-brake, fiber-laser, plasma]
author: "Raphael Randschau"
image: /blog/assets/spanish-shop-pdf-localization-og.png
cta_kicker: "COMING IN V1.4"
cta_title: "Print Spanish Shop PDFs Straight From English CAM"
cta_text: "Export Spanish quotes, travelers, bend guides, and 1:1 templates offline with zero garbled accents and without changing your English CAM menus."
---

*This post is part of our **Road to v1.4** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.4.*

Walk onto almost any plasma, laser, or structural fabrication floor across Texas, California, the Midwest, or Mexico, and you will see the same daily friction. The CAM programmer runs an English workstation. Half the press-brake operators, fitters, and welders on the floor read Spanish faster than English. And customers requesting rush steel quotes want a clean `Cotización` in Spanish, not an English sheet hastily retyped in Word.

When a shop hands an English-only traveler or bend guide to a Spanish-speaking operator running 1/4-inch A36 brackets, small ambiguities turn into scrap fast. A missed flange flip, a misread bend deduction, or a tack-weld note lost in translation costs a sheet of steel and an hour of rework. Most CAM suites force an all-or-nothing choice: flip the whole CAD/CAM interface into clunky machine-translated menus, or leave the floor translating paper packets by hand.

RotaryCAM v1.4 takes a cleaner path. Extending the offline PDF-only localization engine (`en`, `fr`, `de`), v1.4 adds North American fabrication-authentic Spanish (`es`) across all six shop-generated PDFs, including 1:1 printable templates and embedded fiber-laser cost blocks. Your CAM studio stays strictly English, your G-code dialects stay untouched, and every Spanish accent and `ñ` prints cleanly on air-gapped shop stations.

![Three-panel engineering diagram showing English CAM studio outputting six Spanish shop PDFs via embedded CP1252/WinAnsi encoding and NFC-normalized fabrication glossaries](../assets/spanish-shop-pdf-localization-overview.png "Offline Spanish shop PDF pipeline: English CAM studio in, six CP1252-encoded Spanish shop documents out (click to zoom)")

## 1. Six Shop Documents, Zero Studio or G-Code Churn

Shop communication fails when only half the packet is translated. Selecting Spanish (`ES` or `ES (Español)`) in RotaryCAM v1.4 localizes every shop-generated PDF through one shared offline catalog:

1. **Customer and Internal Quotes:** Pricing, material breakdowns, embedded fiber-laser cost blocks (assist gas, energy, and optics/nozzle wear when present), and terms formatted as a ready-to-send `Cotización`.
2. **Shop Travelers (and `00_SHOP_TRAVELER.pdf` in Batch `.zip` exports):** Cut-to-weld routing, thickness, kerf/pierce counts, remnant harvest notes, and embedded fiber-laser cost summaries.
3. **Welder Fit-Up and Build Sheets:** Assembly callouts, weld plans, tack-weld (`Punteo`) notes, and labor estimates.
4. **Press-Brake Bend Guides:** Bend order (`TABLA DE SECUENCIA DE DOBLEZ`), V-die (`Matriz V` in the bend table and `MATRIZ EN V RECOM.` in the KPI strip), compact `K / CD / DD` bend allowance and deduction columns, and flange orientation.
5. **CWB / AWS D1.1 / ASME MTR Dossiers:** Heat numbers (`Número de colada`) and mill certificate audit packets.
6. **1:1 Printable Templates:** Overview and tile stamps (`CLAVE DE ARMADO - PLANTILLA A ESCALA 1:1`), the `REGLA DE VERIFICACIÓN (IMPRIMA AL 100%) - NO AJUSTAR A LA PÁGINA` scale warning, and 100 mm / 4 in calibration rulers (`Medir al centro de la línea`).

Just as important is what stays untouched. The web studio UI stays strictly English so programmers never hunt through unfamiliar menus, and G-code emission is unchanged. Inside the PDFs, canonical codes (`CNC`, `QR`, `MIG`, `TIG`, `CWB`, `AWS D1.1`, `ASME`, `N2`, `O2`, Heat-IDs, SHA-256 digests, and Ed25519 signatures) remain verbatim so barcode scanners and compliance audits never break.

## 2. Real Fab-Shop Spanish Over Machine Translation

Generic translation turns "kerf" into a carpentry word, translates "remnant" into "leftover food," or uses Peninsular phrasing that sounds foreign on a North American steel floor. RotaryCAM embeds a ~20 KB JSON dictionary directly into the binary (`//go:embed`), requiring zero internet access on air-gapped shop PCs and enforcing 1:1 key parity with English:

| English CAM Term | Machine Translation | RotaryCAM North American Fab Spanish |
|---|---|---|
| Quote | Presupuesto | `Cotización` |
| Shop Traveler | Viajero de tienda | `Orden de fabricación` / `Hoja de ruta` |
| Plate / Sheet & Gauge | Plato / Hoja / Medidor | `Lámina / Placa` and `Calibre` |
| Kerf / Pierce / Bevel | Corte / Perforar / Biselado | `Sangría (Kerf)` / `Perforación inicial` / `Bisel` |
| Remnant / Scrap | Resto / Desecho | `Retazo` / `Chatarra` |
| Press-Brake / Bend / V-Die | Freno / Curva / Dado V | `Prensa dobladora` / `Doblez` / `Matriz V` (`MATRIZ EN V RECOM.`) |
| K-Factor / BA / BD | K / Margen / Deducción | `K / CD / DD` |
| Heat # / MTR | Número de calor / Informe | `Número de colada` / `Certificado de material (EN 10204 3.1)` |
| Fit-Up / Tack / Labor | Ajuste / Tachuela | `Paquete de armado y soldadura` / `Punteo` / `Mano de obra` |
| 1:1 Template / Calibration Bar | Plantilla / Regla | `CLAVE DE ARMADO - PLANTILLA A ESCALA 1:1` / `REGLA DE VERIFICACIÓN (IMPRIMA AL 100%) - NO AJUSTAR A LA PÁGINA` (`Medir al centro de la línea`) |

Numbers format as `1,234.56`, dates emit as `DD/MM/YYYY`, and currency defaults to `$1,234.56` when Shop Letterhead currency is `"auto"` (consistent with US and Mexican quoting). Shops in Spain can set `€` explicitly in Shop Rates and Letterhead without changing the language setting.

> **Stop losing bent parts and quoting time to translation friction.**
> Handing press-brake operators, welders, and bilingual customers crisp Spanish packets straight from your English CAM workflow eliminates retyped spreadsheets and prevents misread bends on the floor. [Download the Free Trial](../../download/thanks.html) to run RotaryCAM offline on your own STEP and DXF files.

## 3. CP1252 Accents, macOS Combining Marks, and 25% Label Expansion

Shipping clean localized PDFs without bloating the binary requires solving three subtle engineering traps:

```text
English Studio / MCP -> ParseLang (es, es-MX, es-US, es-ES)
  -> Embedded locales/es.json (~20 KB, NFC-normalized)
  -> Reject NFD combining marks (0x0300..0x036F)
  -> Encode UTF-8 -> CP1252/WinAnsi (0x80..0xFF) + width fitting
  -> 6 Clean Spanish Shop PDFs (+ embedded laser cost blocks)
```

**Trap 1: UTF-8 mojibake without TTF bloat.** Built-in PDF Type1 core fonts use WinAnsi (CP1252). Passing raw UTF-8 directly turns `Cotización` into `CotizaciÃ³n`, `Diseño` into `DiseÃ±o`, or corrupts glyphs into `?`. Every Spanish accent and shop symbol (`á, é, í, ó, ú, ñ, ü, Á, É, Í, Ó, Ú, Ñ, Ü, ¿, ¡, °, ±, ², ³, ×, €`) maps directly inside Latin-1 (`0xA1..0xFF`) and CP1252 (`0x80..0x9F`). Our WinAnsi encoder maps each rune to its exact single-byte code point, giving crisp typography with zero embedded font bloat.

**Trap 2: The macOS NFD combining-rune bug.** Files edited on macOS can save accented characters in NFD decomposed form (`o` plus combining acute `U+0301`), which breaks single-byte CP1252 encoding. An automated NFC normalization gate across all embedded locale catalogs rejects any combining mark in `0x0300..0x036F` before a build can pass.

**Trap 3: 15% to 25% Spanish label expansion.** Spanish fabrication labels run wider than English (`ORDEN DE FABRICACIÓN` is 20 characters versus 13 for `SHOP TRAVELER`, and `PAQUETE DE ARMADO Y SOLDADURA` runs 29 characters versus 23 for `FIT-UP & WELDING PACKET`). Tight table columns use compact shop abbreviations (`Cant.`, `Esp.`, `P. Unit.`, `Importe`, `K / CD / DD`), CP1252-aware text fitting, and deterministic `GetStringWidth` column-overflow tests so dense tables stay legible on letter and A4 paper.

## 4. Persistent Preferences, Fail-Closed BCP-47 Parsing, and MCP Parity

Spanish adds zero database migrations and zero schema churn. RotaryCAM reuses the existing PDF language preference setting, expanding validation identically across Go, Rust, and the UI to `en | fr | de | es`. In the UI, `ES` appears in the Quote modal's `PDF` dropdown and `ES (Español)` appears in the 1:1 Template popover (both with the right-hand `⋮` default menu) as well as in the Preferences modal under `Shop PDF Language` (with status pills and Save/Reset). Because PDF language is read-only, changing it never dirties CAM geometry or Parametric Timeline history.

For headless automation and ERP pipelines, our BCP-47 parser accepts `"es"`, `"es-MX"`, `"es-US"`, `"es-ES"`, and `"es_MX"`, while staying fail-closed: invalid tags (`"es-!"`, `?pdf_language=xx`) return HTTP `400` or an explicit MCP error. All seven MCP export tools (six standalone PDF tools: `export_quote_pdf`, `export_shop_traveler_pdf`, `export_press_brake_pdf`, `export_fitup_packet_pdf`, `export_mtr_dossier_pdf`, and `export_template_1to1_pdf`, plus `export_batch_zip`, which bundles `00_SHOP_TRAVELER.pdf` and optional `00_MTR_TRACEABILITY_DOSSIER.pdf`) support `pdf_language`.

Our Go unit suite renders all six standalone shop PDFs in Spanish (including embedded fiber-laser cost blocks in Quote and Shop Traveler PDFs), decompresses every `FlateDecode` stream, decodes CP1252 bytes, and verifies authentic Spanish strings (`Cotización`, `Mano de obra`, `ORDEN DE FABRICACIÓN`, `Sangría`, `RETAZO`, `PRENSA DOBLADORA`, `SECUENCIA DE DOBLEZ`, `Doblez ARRIBA`, `Matriz V`, `PAQUETE DE ARMADO`, `PUNTEO`, `SOLDADURA`, `CERTIFICADO DE MATERIAL`, `Números de colada`, `PLANTILLA A ESCALA 1:1`, `IMPRIMA AL 100%`, and `Medir al centro de la línea`), clean diacritics, and zero mojibake (`Ã`). Playwright E2E tests verify five Spanish PDFs end-to-end (Quote, Shop Traveler, MTR Dossier, Fit-Up Packet, and 1:1 Template, asserting `Cotización`, `Mano de obra`, `ORDEN DE FABRICACIÓN`, `Sangría`, `CERTIFICADO DE MATERIAL`, `PAQUETE DE ARMADO`, `ESCALA 1:1`, and `IMPRIMA AL 100%`), reload-safe `⋮` default persistence, strict HTTP `400` rejection on invalid tags, and an untouched English studio UI. A per-locale cognate allowlist lets genuine Spanish cognates (`Material`, `Subtotal`) pass while keeping French and German gates strict.

## Try It on Your Own Shop Floor

Setting up a bilingual workflow takes ten seconds:

- **Shop-wide Spanish packets:** Save `ES` via the right-hand `⋮` menu in the Quote or 1:1 Template popover, or choose `ES (Español)` under `Shop PDF Language` in Preferences, so every traveler, fit-up sheet, bend guide, MTR dossier, and 1:1 template prints in Spanish while your CAM station stays English.
- **Per-customer Spanish quotes:** Override `pdf_language` (`"es"`, `"es-MX"`, `"es-US"`, or `"es-ES"`) per quote or MCP export without changing shop defaults.
- **1:1 template accuracy:** Print paper templates at 100% scale, confirm the `REGLA DE VERIFICACIÓN (IMPRIMA AL 100%) - NO AJUSTAR A LA PÁGINA` stamp, and check the 100 mm / 4 in calibration bars (`Medir al centro de la línea`) before scribing steel.

Want to test RotaryCAM offline on your own STEP or DXF files? [Download the Free Trial](../../download/thanks.html) and run a real job on your own hardware today.
