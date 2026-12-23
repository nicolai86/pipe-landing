# Blog Post Ideas: Commercial Quoting v2, Runtime Calibration, and the `rotarycam-mcp` / WebMCP Platform (`v1.3` #16)

> **Target Audiences:** Job-shop estimators, operations managers, AI/automation builders, and distributed Go/Rust systems engineers.
> **Core Engineering Narrative:** Delivering exact-cent commercial quoting with physically repacked quantity breaks, feasibility blockers, and offline Ridge runtime calibration, paired with job-scoped cancellable `rotarycam-mcp` worker pools, HMAC safety elicitation gates, pure Canvas2D/SVG MCP UI apps, and unit-safe declarative browser WebMCP forms.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Quote Real Quantity Breaks Without Guessing Cycle Times, and Let AI Helpers Work Inside Hard Shop Safety Gates"

### Hook
Guessing a 50-piece quote from a 1-piece runtime usually leaves money on the table (you miss how tightly 50 parts actually pack), while a flat "shop average" estimate burns you on heavy pierce jobs. And if you want an AI assistant to help nest or quote faster, it needs hard guardrails so it can never bypass a plasma safety check behind your back.

### Key Points
- **Physically repacked quantity breaks (`1, 10, 50`):** RotaryCAM actually repacks each quantity break (`<= 10` breaks, up to `10,000` units) to compute real nesting bonuses instead of multiplying a 1-piece sheet by 50, while `"included"`, `"optional"`, and `"hidden"` line items reconcile to the exact cent.
- **Quotes that learn from your real floor clock:** Log actual batch cut times per machine and process, and offline Ridge calibration refines future runtime estimates automatically, persisted locally in `shop_calibration.json`.
- **Feasibility blockers and EN 10204 traceable travelers:** Quotes run a hard HTTP `422` blocker gate when a part exceeds machine capabilities until an operator enters a documented override reason. Traveler PDFs upgrade to crisp Alphanumeric QR codes (`>= 0.35 mm` pitch), `[FLIP X/Y]` 2D legend badges, 3-column G-code verification cards, and heat/lot metadata.
- **AI automation with real brakes:** When an assistant drives `rotarycam-mcp` or the browser's declarative WebMCP forms, Imperial/Metric units never corrupt (`data-webmcp-unit="mm"`), heavy jobs cancel cleanly mid-nest without leaving corrupted packs, and risky safety overrides stop behind explicit human confirmation gates.

### Visual / Demo Assets
- Quote modal screenshot showing `included` / `optional` / `hidden` line items, `QuantityBreaks: [1, 10, 50]` with `NestingBonusUSD`, and the Ridge calibration status badge.
- Shop Traveler PDF excerpt showcasing the Alphanumeric QR code, `[FLIP X/Y]` legend badges, EN 10204 lot block, and 3-column G-code Verification Card.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Hamilton 0-Cent Quoting, Atomic Nest Rollback, HMAC Elicitation Gates, and Unit-Safe WebMCP"

### Hook
Connecting a production CNC CAM engine to both commercial ERP-grade quoting and agentic MCP clients surfaces sharp systems problems: multi-profile pack snapshots must stay coherent under revision churn, mid-search cancellations cannot mutate active pack state, and browser agents submitting forms in Imperial UI mode must never inject `25.4x` errors.

### Key Points
- **Coherent pack snapshots and offline Ridge calibration:** Read-only `SnapshotAllPackGroups` + monotonic `pack_revision: u64` feeds a `(processID, packRevision)` cache eliminating Quote-vs-Traveler drift. `shopsuite/runtime_calibration.go` partitions per `(machine_id, process_kind)` using meter-scaled 6-feature Ridge regression with `N_eff`-normalized weights, 3-tier backoff, and guarded Hat-matrix LOO. `scrap_costing.go` runs exact 0-cent Hamilton integer reconciliation with `(LineID, idx)` tie-breaking.
- **Crate-safe cancellation and mode-independent safety audits:** `rotary-nester-core` switches to `Option<&AtomicBool>` inside `run_spatial_lns` (zero `rotary-ir` dependency), paired with atomic pre-lock `cancel_token.is_cancelled()` rollback in `services/pack.rs`. New `services/safety_audit.rs` runs unconditionally even when `SmartCAMExecutionMode::Off`, exposed via `GetPackAudit` and verified by `invariants_v13_commercial.rs`.
- **Hardened `rotarycam-mcp` control plane:** Separate worker pools (`PoolHeavy=1`, `PoolLight=4`) back `io.modelcontextprotocol/tasks` and `notifications/progress`. Five fail-closed HMAC elicitation gates bind confirmations to `ComputeSessionSafetyHash`, loopback Streamable HTTP adds DNS-rebinding/CSRF guards, and 3 zero-CDN Canvas2D/SVG `ui_assets/*.html` (`<= 64 KB` gzipped, strict CSP) pair with `verify_cam_visual_grounding` and `svg_render.go`.
- **Browser WebMCP form grounding:** `webmcp.js` prioritizes `document.modelContext` over `navigator.modelContext` with `AbortController` teardown and HTMX `waitForToolsUntil()` barriers. Four declarative `<form toolname="...">` panels carry `data-webmcp-unit="mm"`, `SubmitEvent.agentInvoked` dispatch, and `data-webmcp-submitting` `hx-put` deduplication.

### Visual / Demo Assets
- Architecture diagram covering `rotarycam-mcp` (`PoolHeavy=1`, `PoolLight=4`, HMAC elicitation, Streamable HTTP) -> gRPC `job_id` cancellation -> `services/pack.rs` atomic rollback -> `services/safety_audit.rs`.
- Visual grounding flow chart showing `svg_render.go` (`HssGeodesicProfile::encode` parity) feeding pure Canvas2D/SVG MCP UI apps and `verify_cam_visual_grounding`.
