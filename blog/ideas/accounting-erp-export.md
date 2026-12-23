# From Nested Steel to QuickBooks, Xero, and Steel POs: Cent-Exact Accounting Export

**Status:** Implemented (v1.1 #13)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Commercial quoting and BOM purchasing handoff across rotary and flat-sheet plasma/laser jobs (Pro Shop tier, offline file-based export with zero cloud OAuth dependencies)

## Hook / Angle

Fabrication shops spend real engineering effort nesting plate and tube, calculating steel surcharges, tracking remnant credits, and rolling up hardware BOMs in CAM, only to re-key every quote, invoice, and steel purchase order by hand into QuickBooks or Xero. Manual transcription introduces penny rounding mismatches, misassigned GL account codes, and broken imports whenever a CAD part note contains a stray character. RotaryCAM v1.1 #13 solves this with a canonical, `int64` cent-exact `AccountingDocument` intermediate ledger that compiles quotes and BOMs directly into QuickBooks Online CSV, double-entry balanced QuickBooks Desktop IIF, Xero Invoice/Bill CSV, and vendor-agnostic steel POs.

## Outline

### 1. Canonical `AccountingDocument` IR and `int64` Minor-Unit Arithmetic
- Decouple CAM commercial data from accounting file dialects by compiling two shop-floor sources into one versioned `AccountingDocument` DTO:
  ```text
  JobQuoteBreakdown (+ SteelSurchargeAmount, extraLines) -> BuildDocumentFromQuote --+
                                                                                      +-> AccountingDocument (int64 cents) -> QBO CSV | QBD IIF | Xero CSV | Generic PO CSV
  BOMJobPlan (BOMProfileBatch + ManualBOMLineItem)       -> BuildDocumentFromBOM   --+
  ```
  - `BuildDocumentFromQuote`: consumes `JobQuoteBreakdown`, `SteelSurchargeAmount`, remnant/scrap credits, tax, and forward-compatible `extraLines` (for welding and press-brake operations).
  - `BuildDocumentFromBOM`: consumes consolidated `BOMJobPlan` raw stock batches (`BOMProfileBatch` sheets and sticks) plus non-dismissed `ManualBOMLineItem` hardware and vendor SKUs.
- Eliminate floating-point accumulation drift by representing every monetary field in `int64` minor units (cents).
- Enforce a hard quantization guard: if cent-rounded lines drift from source totals by more than `+/- $0.01`, fail loudly with an explicit `400` error and log to `recordDiagError` (absorbing at most `+/- 1` cent on the largest line) rather than shipping an off-balance invoice.
- Support two explicit accounting views on the same ledger:
  - **Customer-Facing Mode (default):** Emits allocated customer line items and tax matching `quote.GrandTotal` cent-for-cent without exposing internal shop overhead or markup.
  - **Internal Costing Mode:** Emits explicit base cost lines plus a separate Overhead/Markup line for internal ERP and job-costing reconciliation.

### 2. Four Industry-Standard Dialects and Their Strict Invariants
- **QuickBooks Online CSV (`qbo_csv`):**
  - Emits Intuit's exact invoice/estimate header with `YYYY-MM-DD` dates, dot-decimal `0.00` amounts (no thousands separators), and an optional `Currency` column.
  - Enforces the line arithmetic invariant `ItemQuantity * ItemRate == ItemAmount` to the exact cent. When a lump-sum or adjusted line would disagree under unit multiplication, the writer normalizes to `ItemQuantity = 1` and `ItemRate = ItemAmount`.
- **QuickBooks Desktop IIF (`qbd_iif`):**
  - Emits tab-delimited `!TRNS` / `!SPL` / `!ENDTRNS` transaction journals with CRLF endings, Intuit-required `MM/DD/YYYY` dates, per-line `TAXABLE` (`Y`/`N`), and `EXTRA = AUTOSTAX` on the sales tax split.
  - Enforces explicit double-entry polarity (`INVOICE`: `+TRNS` / `-SPL`; `BILL`: `-TRNS` / `+SPL`) and asserts the balance invariant `TRNS.amountCents + sum(SPL.amountCents) == 0`.
  - Defaults purchase order exports to `BILL` and emits an explicit warning if an operator selects `ESTIMATE` or `PURCHORD` due to QuickBooks Desktop import caveats.
- **Xero Invoice and Bill CSV (`xero_csv`):**
  - Emits exact Xero Sales Invoice headers for quotes and invoices, and exact Xero Bill headers for supplier POs (mapping `cogs_material_account` or `inventory_asset_account` plus vendor contact fields).
- **Generic PO CSV (`generic_po_csv`):**
  - Emits a clean vendor-agnostic sheet (`po_number`, `issue_date`, `vendor`, `part_or_stock_code`, `description`, `material`, `thickness_mm`, `dimensions`, `qty`, `unit`, `est_unit_cost`, `est_line_total`, `weight_kg`, `gl_account`, `notes`) ready for any steel service center or ERP.

### 3. Persistent GL Mapping Profiles, Remnant Credits, and Locale Safety
- Persist named GL, tax, and SKU mapping profiles in SQLite (`accounting_mappings` in `shop_config.db`) so every estimator shares one chart of accounts:
  - Default GL accounts: revenue (`4000 Fabrication Sales`), raw material COGS (`5000 Raw Material COGS`), inventory asset (`1200 Raw Steel Inventory`), AR/AP, and `Sales Tax Payable`.
  - Per-category item codes for cut parts, material, steel surcharge, welding, press brake, setup, hardware, and remnant credit, plus `QT-`, `INV-`, and `PO-` prefixes and `default_due_days` (`30`).
- Model remnant and scrap credits as negative `int64` cent line amounts verified across QBO, Xero, and IIF double-entry math without inverting overall document polarity.
- Separate UI locale entry from accounting serialization: tax percentages and due days in the UI accept both comma (`,`) and dot (`.`) decimals, while exported CSV/IIF currency values strictly emit dot decimals (`.`) so accounting importers never misparse European numbers.

### 4. Security Hardening Against Malformed Shop Data
- **CSV Formula-Injection Guard:** CAD part names and customer notes are untrusted text. CSV exporters trim leading whitespace on text columns only and neutralize leading `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing `'`, leaving numeric and currency columns untouched.
- **IIF Delimiter and Directive Guard:** Strip `\t`, `\r`, `\n`, and `\x00` from every `.iif` text field and neutralize leading `!` characters so a stray shop note cannot forge `!TRNS`, `!SPL`, or `!ENDTRNS` journal directives.
- **Download Header and Empty-Document Guards:** Sanitize `doc_number` against `[A-Za-z0-9._-]` before emitting `Content-Disposition: attachment` filenames to block header injection and path traversal. Reject empty quotes or zero-quantity BOMs with `400` instead of emitting header-only files.

### 5. Offline-First Parity and the v1.1 to v1.4 Evolution Path
- Explain why offline file export is the right architectural baseline for `v1.1`: zero OAuth credentials or cloud token refresh failures on air-gapped shop PCs, instant human-auditable files, and strict parity across:
  - **UI Modal:** Launched from Quote ("Export to Accounting") and BOM ("Export PO / Bill") with live line preview, Customer-Facing vs Internal Costing toggle, and right-hand `⋮` `UserPreferences` defaults (`AccountingDefaultFormat`, `AccountingDefaultMappingID`, `AccountingDefaultDueDays`, `AccountingDocPrefix`).
  - **HTTP API:** `GET`/`PUT /api/accounting/mappings` and `POST /api/accounting/export` with strict MIME types (`text/csv` or `text/plain` for `.iif`) and Pro Shop gating.
  - **MCP Tools:** `get_accounting_mappings`, `update_accounting_mappings`, and `export_accounting_document` returning line counts, totals, and double-entry balance status.
- Show how the versioned `AccountingDocument` boundary supports iterative upgrades across `v1.2` (regional VAT/GST/HST profiles and multi-vendor PO splits), `v1.3` (progress billing and revision credit memos), and `v1.4` (optional direct API connectors) without rewriting Quote or BOM aggregation.

## Key Shop-Floor Takeaways
- Configure your shop's GL accounts, tax codes, and item SKUs once in the Accounting Mapping editor, then save your preferred format, mapping profile, due days, and document prefix via the right-hand `⋮` Preferences menu.
- Keep Customer-Facing Mode active when sending quotes or invoices to clients, and switch to Internal Costing Mode when reconciling base material, cutting, and overhead inside an ERP.
- Export steel and hardware POs directly from the BOM view so nested sheet/stick counts, weights, and manual hardware SKUs go straight to your steel supplier without manual re-entry.
- Automate recurring exports or batch PO generation over MCP using `get_accounting_mappings`, `update_accounting_mappings`, and `export_accounting_document` with built-in double-entry balance checks.
