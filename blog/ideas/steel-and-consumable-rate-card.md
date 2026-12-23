# Why Flat $/kg Quotes Lose Money: Alloy-Thickness Rate Cards, Consumable Wear Math, and Safe CSV Pricing

**Status:** Implemented (v1.1 #12)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Commercial quoting for Plasma, Fiber Laser, and CO2 Laser shops (Pro Shop tier, offline-first)

## Hook / Angle

Most CNC plasma and laser shops still quote steel off a single flat `$/kg` or `$/lb` number per material family and a guessed per-pierce consumable adder. That breaks the moment 11ga 304 stainless, 3/16" 6061-T6 aluminum, and 1/4" A36 mild steel move independently at the service center, or when a high-pierce perforated panel burns through an electrode and nozzle in half an arc hour. RotaryCAM v1.1 replaces flat material estimates with a deterministic Steel and Consumable Rate Card wired directly into `ShopRateCard` quoting, combining exact NIST unit conversion, material-aware gauge matching, worst-case consumable wear modeling, gross-only steel surcharges, and two-step validated CSV sync.

## Outline

### 1. Canonical NIST Unit Storage and Zero-Drift `$/lb` / `$/kg` Sync
- Fabrication purchasing sheets arrive in `$/lb` in North America and `$/kg` in metric markets, often with European comma decimals. Rounding on every edit causes silent price drift across re-saves and CSV round-trips.
- Store `price_per_kg` canonically as full `float64` using exact international avoirdupois constants (`KgPerLb = 0.45359237`, `LbPerKg = 1.0 / KgPerLb`), deriving wire `PricePerLb = PricePerKg * KgPerLb` live in both the UI and API.
- Emit at least 4 decimal places for `price_per_kg` on CSV export so `$/lb` to `$/kg` and back never quantizes away cents per pound.
- Parse every inline table edit, surcharge field, and CSV cell through `pipeapi.ParseLocaleFloat` so European `,` and North American `.` decimals behave identically everywhere.

### 2. Bounded Thickness Matching, Material-Dependent Gauges, and Alloy Precedence
- Naive fixed tolerances (for example, `+/- 0.5 mm`) cause adjacent thin sheet gauges like `22ga` and `20ga` to collide and price the wrong SKU.
- Resolve `SteelThicknessRate` rows using a bounded relative tolerance:
  $$\Delta t_{\max} = \min(0.15\text{ mm},\ 0.05 \cdot t_{\text{batch}})$$
  with closest-distance tie-breaking. At `0.76 mm` (`22ga`), `Delta t_max` tightens to `0.038 mm`, keeping thin gauges cleanly separated while still absorbing nominal mill-tolerance variation on heavy plate.
- Use separate gauge tables for Mild Steel, Stainless Steel, and Aluminum because `11ga` mild steel, `11ga` stainless, and `11ga` aluminum are physically different thicknesses.
- Enforce strict lookup precedence inside the pure `ShopRateCard.ResolveMaterialPricePerKg` helper:
  1. Exact alloy (`304` vs `316` stainless) within tolerance
  2. Canonical material family within tolerance
  3. Alloy-wide default (`thickness_mm == 0`)
  4. Legacy `MaterialRates` and `DefaultMaterialPricePerKg` (preserving cent-for-cent parity for existing `shop_rates.json` files)

### 3. Consumable Wear Physics: Pierce-Limited vs. Arc-Hour-Limited Failure
- Plasma electrodes, nozzles, shields, SYNC cartridges, and laser protective lenses fail by two distinct wear mechanisms: thermal shock from pierces (dominant on signage, louvers, and perforated plate) and steady-state erosion from arc-on hours (dominant on long heavy-plate contours).
- Adding pierce cost and arc-hour cost together double-charges the same cartridge. Instead, `ResolveConsumableCost` computes the worst-case wear driver for each matched active `ConsumableRateEntry`:
  $$C_{\text{part}} = \max\!\left(\frac{N_{\text{pierces}}}{L_{\text{pierces}}},\ \frac{T_{\text{arc}}}{L_{\text{arc}}}\right) \cdot C_{\text{unit}}$$
  falling back to whichever denominator is positive when only one life rating is configured.
- Concrete shop-floor example: a 600-pierce perforated sheet running 0.25 arc hours on a `$45` Hypertherm SYNC 85A cartridge rated for `1200` pierces or `3.0` arc hours yields a pierce ratio of `0.50` vs. an arc-hour ratio of `0.083`, pricing `$22.50` instead of under-quoting at `$3.75` or double-charging at `$26.25`.
- Three guardrails prevent silent quoting bugs:
  1. Scope consumables strictly by both `process_kind` (`plasma`, `fiber_laser`, `co2_laser`) and active `torch_or_head` / kit so storing a Hypertherm SYNC 85A kit next to a FineCut or Raytools 3kW kit never double-counts parts.
  2. Reject any `active: true` row where both `life_pierces == 0` and `life_arc_hours == 0` with strict HTTP `400` (and a blocking CSV row error) instead of silently pricing consumables at `$0.00`.
  3. Fall back cleanly to legacy `CostPerPierce`, `NozzleReplacementCostUSD`, and `ProtectiveLensCostUSD` when no active entries match.

### 4. Gross-Material Steel Surcharges and Cent-Exact Accounting
- Mill fuel and alloy surcharges spike overnight; overwriting base steel prices destroys historical baselines and makes reverting error-prone.
- Model `steel_surcharge_percent` (strictly validated in `[0, 200]` with HTTP `400` on out-of-range input, never silently clamped) and `apply_steel_surcharge` as a one-click toggle in both the Rate Card and per-quote overrides (`POST /api/process/{id}/quote`).
- Apply the surcharge strictly to gross/charged material cost (`surcharge = gross_material_cost * surcharge_pct / 100`), never to `ScrapPricePerKg` credits.
- Itemize **Base Material Cost** and **Steel Surcharge (`X%`)** separately before overhead and markup so `sum(LineItems) == SubtotalBeforeTax` holds to the exact cent across both Quote V1 (`quote.go`) and downstream `quote_v2.go` adoption.

### 5. Two-Step Validated CSV Sync, Concurrency, and Formula-Injection Defense
- Service centers send 40+ SKU spreadsheets with mixed delimiters (`,`, `;`, `\t`), UTF-8 BOMs, imperial fractions (`1/4"`), gauge labels (`11ga`), and occasional malformed rows.
- Split bulk updates into `POST /api/shop-rates/csv/preview` (up to `2 MiB`) and `POST /api/shop-rates/csv/import` (`merge` or `replace`): preview sniffs delimiters, normalizes units and thicknesses, flags row-level `error` and `warning` diagnostics with an `added / updated / unchanged` diff summary, and blocks commit whenever `error_count > 0` unless the operator explicitly opts in to `skip_invalid`.
- On `GET /api/shop-rates/csv/export`, neutralize spreadsheet formula injection by prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters with `'` on exported text columns only (supplier names, SKUs, part names) while leaving numeric price columns untouched.
- Guard concurrent edits inside `ShopRateStore` with mutex locking and full deep copies (`cloneRateCard`), and surface all CSV, JSON, and persistence failures through `recordDiagError` and `window.RotaryErrors`.

### 6. Shop-Floor Ergonomics, `⋮` Defaults, and MCP Automation Parity
- Every rate-card display default (`RateCardWeightUnit`, `DefaultApplySteelSurcharge`, `DefaultSteelSurchargePercent`) persists in SQLite (`goOnlyFields`) behind the right-hand `⋮` `UserPreferences` menu (`Save as Default` / `Reset to Default`), while session-level quote surcharge overrides record deterministic Parametric Timeline operations for full Undo/Redo.
- Full five-tool MCP parity (`get_rate_card`, `update_steel_consumable_rate_card`, `preview_rate_card_csv`, `import_rate_card_csv`, `export_rate_card_csv`) plus Quote surcharge and `torch_or_head` arguments let estimators and scripts refresh shop pricing from supplier CSVs and re-run quotes headlessly without opening the browser.

## Key Shop-Floor Takeaways
- Separate base steel prices from mill surcharges: keep your alloy/thickness matrix clean and toggle the surcharge `%` when steel service centers add temporary fuel or nickel surcharges.
- Rate every active consumable by both `life_pierces` and `life_arc_hours` (scoped to its exact torch or laser head kit) so high-pierce sheet jobs and long heavy-plate cuts both recover real consumable wear without double-charging.
- Always run supplier price sheets through CSV Preview before applying `merge` or `replace` so bad decimals, missing life ratings, or duplicate SKUs get caught before they hit customer quotes.
- Lock your shop's preferred weight unit (`$/lb` or `$/kg`) and default surcharge policy via the `⋮` preference menu so every estimator starts from the same baseline.
