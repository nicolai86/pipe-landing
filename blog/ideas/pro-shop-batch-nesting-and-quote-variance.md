# Pro-Shop Batch Nesting, Qty Price-Breaks, Exact Margin Variance, and Remnant QR Labels

**Status:** Implemented (v1.7 #6)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (2D flat sheet and 4/5-axis rotary pipe and structural profiles; zero waterjet, oxy-fuel, milling, cloud dashboards, or CAD plugins)

## Hook / Angle

Batching three customer orders onto one 5x10 plate saves steel, until someone has to split the invoice fairly, quote 1/10/50/100 price breaks without waiting minutes for a nester, explain why a profitable quote lost money on the table, or keep an operator from loading a remnant that is already reserved for another job. Most shop CAM tools either fudge batch cost splits with crude bounding-box guesses, zero out remnant credit, or push job tracking into a cloud ERP. RotaryCAM v1.7 #6 solves multi-order cost allocation, sub-second qty price breaks, atomic Quote-to-Job dispatch, exact integer-cent margin variance, and printable remnant QR labels as an offline-first local engineering pipeline.

## Outline

### 1. Jordan Area Partitioning, Effective BBox Weights, and Net Material Pools
- Enforce a Matryoshka-safe Jordan area conservation identity on every sheet:
  $$A_{\text{sheet}} = \sum_i A_{\text{net},i} + \sum_r A_{\text{rem},r} + A_{\text{scrap,true}} \ge 0$$
  When a smaller order part is nested inside a harvested interior cutout drop, Boolean-subtract all nested children from the cutout polygon so area is never double-counted.
- Compute the exact sheet net material pool instead of zeroing remnant credit:
  $$C_{\text{mat,pool}} = W_{\text{gross}} P_{\text{mat}} - \alpha W_{\text{rem}} P_{\text{mat}} - W_{\text{scrap}} P_{\text{scrap}}$$
  where $\alpha \in [0, 1]$ (default `0.80`) is the shop remnant recovery factor and $P_{\text{scrap}}$ is alloy scrap salvage price.
- Define containment-subtracted effective bounding-box weight on the Matryoshka forest:
  $$w_{\text{eff}}(i) = \max\!\left(A_{\text{net}}(i),\; A_{\text{bbox}}(i) - \sum_{j \in \text{children}(i)} A_{\text{bbox}}(j)\right)$$
  so an outer frame part is never billed for the bounding area of smaller customer orders nested inside its void.
- Guard geometry and area conservation at runtime with the WASM-safe invariant `INV_V17_PROSHOP_JORDAN_AREA_PARTITION`, which flags any negative true scrap or double-counted child area.

### 2. Shared-Only Common-Line Splits, Continuous Consumables, and 0-Cent Hamilton Rounding
- Split common-line cutting (CLC) time and assist gas 50/50 strictly on sub-segments where `is_shared() == true`, keeping non-shared perimeter legs 100% charged to their owning order (`default_batch_clc_shared_only_split = true`).
- Replace discontinuous binary pierce-vs-hour consumable cliffs (which can jump up to 1,400% when an order crosses the life-limiting threshold) with Lipschitz-continuous, $O(K)$, individually rational $\ell_\infty$-norm allocation: each order $k$ computes standalone exposure $u_k = \max(P_k / P_{\text{life}}, H_k / H_{\text{life}})$ and receives $C_{\text{cons},k} = C_{\text{cons,batch}} \cdot \frac{u_k}{\sum_j u_j}$.
- Enforce individual rationality and Lipschitz monotonicity via `INV_V17_PROSHOP_CONSUMABLE_LINF_MONOTONICITY` so adding a small order never causes a wild consumable swing on an existing customer's quote.
- Round integer cents bucket-first (material, cut time, gas, consumables, setup) and then across orders with 2D Hamilton largest-remainder, guaranteeing exact 0-cent row and column conservation ($\sum_{k,b} c_{k,b} \equiv C_{\text{batch}}$, enforced by `INV_V17_PROSHOP_HAMILTON_CONSERVATION`).

### 3. Periodic Qty Price-Breaks (<= 400 ms), Saw-Tooth Cliffs, and Sort-Bin Intersection
- Solve `1/10/50/100` quantity price breaks for both 2D flat sheets and 1D rotary sticks in `<= 400 ms` total via periodic template decomposition: solve one maximal repeating full-stock template ($N_{\text{tpl}}$ parts per stock) plus at most one remainder stock:
  $$S(Q) = \left\lfloor \frac{Q}{N_{\text{tpl}}} \right\rfloor \cdot S_{\text{tpl}} + S_{\text{rem}}(Q \bmod N_{\text{tpl}})$$
- Detect saw-tooth unit-price inversions whenever $C_{\text{unit}}(Q_2) > C_{\text{unit}}(Q_1)$ for $Q_2 > Q_1$ (for example, when 10 parts spill onto a mostly empty second sheet or stick): emit `SAW_TOOTH_UNIT_PRICE_INVERSION` alongside `resonant_full_stock_qty = ceil(Q2 / N_tpl) * N_tpl` so estimators can quote a full-stock tier at a lower unit price.
- Intersect logical customer order `sort_bin_id` tags with automated unloading (`v1.7 #2`) physical chute dimensions, weight envelopes, and breakoff-tab feasibility. Parts that fail chute or tab constraints route to manual or pallet unload bins instead of jamming automated chutes (`INV_V17_PROSHOP_SORT_BIN_CHUTE_FEASIBILITY`).

### 4. Atomic Quote-to-Job Dispatch and 6-Handler Parametric Timeline Reconciliation
- Execute 1-click Quote-to-Job inside SQLite `_txlock=immediate` (`BEGIN IMMEDIATE`) with optimistic `version` compare-and-swap (accepting both `available` remnants and an already-loaded session remnant with `reserved_by_job_id = ''`) plus a `quote_job_approvals(quote_id PRIMARY KEY, job_id, created_at)` idempotency table to block double-click duplicate jobs.
- Record Parametric Timeline Ops `#88` (`ApplyBatchOrderAllocationAndQuote`) and `#89` (`ApproveQuoteToJobAndReserveRemnants`) with frozen self-contained payloads so offline CLI replay remains 100% deterministic.
- Reconcile remnant reservations and job state across all 6 timeline handlers (`Undo`, `Redo`, `Rollback`, `Suppress`, `Delete`, `Truncate`), and fail closed with `409 ErrJobDispatchedCannotUndo` once a job advances past `queued` (leased, cutting, or completed) so active floor work is never silently un-reserved.
- Route every remnant database error into structured diagnostics (`recordDiagError`) with zero swallowed errors.

### 5. Exact 4-Term Telescoping Margin Variance from Floor Telemetry
- Join quote and job tables with `rotary-agent` floor telemetry strictly in Go memory (never SQLite `ATTACH DATABASE`), preserving WAL lock isolation while tables are actively cutting.
- Track per-sheet execution in `job_sheet_executions`, distinguishing `recovery_same_plate` (`extra_plates_consumed = 0`) from `rework_new_plate` (`extra_plates_consumed >= 1`), and exclude incomplete in-progress runs from shop-wide margin rollups via an explicit partial-job gate (`default_variance_exclude_partial_jobs = true`).
- Decompose quoted-vs-actual delta into an exact integer-cent 4-term telescoping identity (`INV_V17_PROSHOP_VARIANCE_TELESCOPE_EXACT`):
  $$\Delta C_{\text{speed}} + \Delta C_{\text{handling}} + \Delta C_{\text{cons}} + \Delta C_{\text{rework}} \equiv C_{\text{actual}} - C_{\text{quoted}}$$
- Sanitize exported variance CSVs against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) strictly on text columns (customer, PO, part name, notes) while preserving signed negative numbers in numeric variance columns.

### 6. Offline Remnant QR Labels (<= 213 B) and Conflict-Guarded Scan-Back
- Truncate UTF-8 rune boundaries before URL percent-encoding (`TruncateUTF8ForQueryParam`) to keep every QR payload strictly `<= 213 B` (QR Version 10, Level M), applying deterministic parameter shedding (notes, alloy label, dimensions, down to canonical `remnant_id`) so labels stay dense and scannable on oily shop steel.
- Render 4 adhesive layouts (`thermal_4x2`, `thermal_4x6`, `avery_a4_2x7`, `avery_letter_2x5`) with `SetAutoPageBreak(false, 0)` and `EncodeWinAnsi` so multi-label grids never spill phantom blank pages or corrupt Latin-1 alloy and customer text.
- Decode both full URL and compact `REM:<id>` scan-back payloads through a unified parser that returns `409 Conflict` whenever a scanned remnant is already `consumed`, `archived`, or `reserved` by another active job or process.

## Key Shop-Floor Takeaways
- Watch for the `resonant_full_stock_qty` callout on qty price breaks: bumping an order to a full-sheet or full-stick multiple eliminates saw-tooth scrap penalties for both the customer and the shop.
- Tune `default_batch_remnant_credit_alpha` (default `0.80`), `default_batch_alloc_method` (`effective_bbox`), and `default_margin_variance_alert_pct` (`10.0%`) via the `⋮` Preferences menu (`UserPreferences` tags `366..=375`) so quotes stay calibrated to real floor recovery.
- Print remnant QR labels right after unloading and scan them back before loading the next nest to stop double-booked stock at the rack.
- Automate local quoting, dispatch, margin variance reporting, and QR label generation over MCP (`quote_batch_orders`, `compute_qty_price_breaks`, `approve_quote_to_job`, `get_job_margin_variance`, `render_remnant_qr_labels`, `scan_remnant_qr`) with full Timeline `#88/#89` auditability.
