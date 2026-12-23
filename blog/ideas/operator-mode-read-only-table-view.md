# Why Every Plasma Table Needs a Read-Only Operator Mode (Not Just a Smaller Screen)

**Status:** Implemented (v1.3 #18)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Flat-sheet and rotary Plasma and Fiber Laser shop-floor execution (`pipe-web` table PCs, touch monitors, and LAN tablets)

## Hook / Angle

Fabrication shops routinely park a dusty touch monitor or ruggedized tablet beside the plasma table so operators can pull the active `.nc` file, inspect the 2D slat layout, print a Shop Traveler, or recover after a blown nozzle. Leaving a full CAM interface open on that screen invites expensive floor mistakes: an accidental kerf nudge with a gloved finger, a re-nest after plates are already clamped, a bypassed chuck-jaw interlock, or customer profit margins sitting on a shared monitor.

RotaryCAM v1.3 #18 solves this with a fail-closed, PIN-locked Operator Mode enforced by server-side HTTP `403` middleware rather than cosmetic CSS hiding.

## Outline

### 1. Fail-Closed Server-Side Enforcement (Why CSS-Only Hiding Fails)
- Hiding sliders in the browser still leaves every REST, HTMX, and keyboard-shortcut mutation exposed to accidental triggers, browser devtools, or stale tabs.
- `withOperatorModeGuard` wraps the HTTP mux inside `httpAccessLogMiddleware` so every locked rejection is both access-logged and recorded via `recordDiagError`.
- Write access is denied by default whenever Operator Mode is locked or the peer is non-loopback:
  - Peer locality is parsed strictly from `r.RemoteAddr` via `netip.ParseAddrPort` / `netip.ParseAddr` (with IPv4-mapped IPv6 `Unmap()`).
  - Spoofable proxy headers (`X-Forwarded-For`, `X-Real-IP`) are never trusted for loopback authorization.
- When locked, a strict allowlist permits only read-only geometry, exports, and controlled floor actions:
  - **Allowed read-only routes:** `GET /operator`, `GET /operator/{id}`, `/process/{id}/mesh.bin`, `/process/{id}/cad`, `/process/{id}/pack*`, `/bom/traveler.pdf`, `/template-1to1.pdf`, and `/api/operator/status`.
  - **Allowed floor mutations:** `POST /api/operator/unlock`, `POST /api/operator/lock`, and `PUT /api/traveler/{session_id}/status` (shop-floor `Cut -> Tacked -> Welded` tracking from `v1.3 #7`).
  - **Blocked (`HTTP 403`):** Every other `POST`, `PUT`, `PATCH`, or `DELETE` route (including `PUT /process/{id}/settings`, `POST /process/{id}/gcode`, `/timeline/undo`, `/timeline/redo`, and `/timeline/revert`) returns `{"error":"operator_mode_locked", ...}`.
- A dedicated `GET /operator/{id}/gcode/download` endpoint calls `GenerateGCodeWithOptions` strictly read-only with zero mutations to persisted session settings, so the guard never has to allowlist `POST /process/{id}/gcode`.

### 2. Zero-Dependency PIN Cryptography, Unlock Sessions, and Persistent Lockout
- Shop PINs (4 to 32 printable characters) are stored in SQLite (`operator_mode_config`) using Go stdlib `crypto/pbkdf2` with HMAC-SHA256, `310,000` iterations (OWASP 2023+), a 16-byte random salt, and a 32-byte derived key, verified in constant time via `crypto/subtle.ConstantTimeCompare`.
- Neither plaintext PINs nor raw unlock tokens are ever stored or logged.
- Unlocking issues a 32-byte random token inside an `HttpOnly; SameSite=Lax; Path=/` cookie (`rc_operator_unlock`). Only the SHA-256 hash is stored in `operator_unlock_sessions`, bounded by:
  - A 12-hour absolute TTL (`OperatorUnlockDefaultTTL`).
  - Server-enforced `last_seen_at` idle auto-lock (`default_operator_mode_idle_lock_minutes`), mirrored in the browser UI timer.
- Brute-force lockout persists across server restarts in `operator_lockout_state`:
  - **Per-IP threshold:** 5 consecutive failures trigger exponential backoff from `30 s` up to `900 s` (15 min).
  - **Shop-global soft cap:** 20 failures across all IPs trigger backoff from `60 s` up to `600 s` (10 min).
  - Locked-out attempts return HTTP `429` with a `Retry-After` header and a structured diagnostic warning.
- Local workstation owners recover from a forgotten PIN via `ROTARYCAM_RESET_OPERATOR_PIN=1` on startup (logged prominently to `DiagnosticsStore`), with zero remote reset endpoints.

### 3. Safety-Interlock Hardening on Mid-Cut Recovery and Cost-Field Stripping
- Operator Mode pairs directly with `Resume From Cut #N` (`GET /process/{id}/gcode/recovery`, passing `pack_mode=true&stick_index=K` for multi-sheet and multi-stick jobs) so operators can recover from a blown consumable without opening the CAM editor.
- While locked, the middleware strips or rejects safety-interlock query overrides (`override_chuck_jaw_block`, `override_steady_rest_pause`, `override_cartridge_mismatch_block`), guaranteeing that floor recovery cannot silently bypass rotary chuck-jaw clearance or consumable cartridge checks.
- Commercial pricing stays off shared floor screens:
  - When locked and `default_operator_mode_show_cost_fields == false`, cost, margin, and customer-rate fields are stripped server-side before HTML rendering.
  - Sensitive `GET` endpoints (`/api/process/{id}/quote*`, `/process/{id}/quote.pdf`, `/api/shop-rates*`, `/api/shop-config`, `/api/preferences`, `/api/diagnostics`) return HTTP `403`.

### 4. Gloved-Hand Shop-Floor Ergonomics on Table PCs and Tablets
- The dedicated `/operator` job picker and `/operator/{process_id}` table view are tuned for `1280x720` shop monitors and `1024x768` mounted tablets with `>= 48px` touch targets and high-contrast dark-shop legibility.
- Header strips away all CAM clutter in favor of active job/part name, material and thickness badge, stock/machine ID, a `READ-ONLY · OPERATOR MODE` pill, and a touch-friendly PIN keypad modal.
- Primary viewport shows the 2D slat layout SVG and a toggleable 3D part preview (reusing the `cad-mesh-rcm1.js` fast path) with zero CAM sliders, zero nesting drag handles, and zero delete buttons.
- A focused 5-action rail keeps floor workflows one tap away: `Download G-Code`, `Print Shop Traveler`, `Print 1:1 Template` (`v1.3 #19`), `Resume From Cut #N`, and `Open Weld Traveler` (`v1.3 #7`).

### 5. Pure-Go Preferences, Parametric Timeline Hygiene, MCP Parity, and E2E Verification
- Four pure-Go `goOnlyFields` SQLite preferences (`default_operator_mode_enabled`, `default_operator_mode_auto_lock_lan`, `default_operator_mode_idle_lock_minutes`, `default_operator_mode_show_cost_fields`) integrate with the `⋮` preference menu without touching Rust/proto contracts.
- Locking and unlocking are security state, not CAM geometry edits: they never pollute the job's `TimelineOpPayload` history, while every mutating Timeline endpoint is blocked with HTTP `403` under lock.
- First-class MCP parity (`get_operator_mode_status`, `lock_operator_mode`, `unlock_operator_mode`) lets shop automation and assistants inspect or lock table terminals while failing closed on missing or invalid PINs.
- Behavioral Playwright E2E tests (`operator-mode.spec.mjs`) verify zero CAM inputs in the locked DOM, live HTTP `403`/`401`/`429` enforcement, untouched session settings after reload, and valid `.nc` bytes from both read-only download and Cut #N recovery.

## Key Shop-Floor Takeaways
- Keep `default_operator_mode_auto_lock_lan` enabled (`true` by default) so any LAN tablet or weld-station browser starts read-only while the CAM engineer's local workstation stays fast.
- Set a shop PIN and a short `default_operator_mode_idle_lock_minutes` timeout on table PCs so an unlocked engineering session automatically re-locks after adjustments.
- Leave `default_operator_mode_show_cost_fields` disabled on shared shop monitors to keep customer quotes and shop rates out of sight without blocking traveler or 1:1 template printing.
- Pair Operator Mode with `Resume From Cut #N` and LAN QR Weld Travelers (`v1.3 #7`) to handle consumable swaps and part status updates (`Cut -> Tacked -> Welded`) entirely from the locked view.
