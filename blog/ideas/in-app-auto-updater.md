# One-Click Signed Updates for Shop-Floor PCs (Without Breaking Your Cut Job)

**Status:** Implemented (v1.1 #11)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Desktop app distribution across macOS and Windows (Maker and Pro Shop; Linux displays verified release links)

## Hook / Angle

Shop-floor CAM PCs live in a hostile environment for software updates: intermittent Wi-Fi or air-gapped networks, locked Windows binaries held open by background workers, and operators who cannot afford a silent restart halfway through a 40-minute nest export. RotaryCAM v1.1 upgrades read-only changelog polling into a verified in-app auto-updater with strict host allowlisting, dual-pass SHA-256 verification, pinned OS code-signature checks, pre-update SQLite snapshots, and operator-controlled install timing.

## Outline

### 1. Signed Release Manifest Contract and Strict Host Allowlisting
- Primary metadata endpoint: `https://rotarycam.app/releases/latest.json`, published by the release pipeline only after every OS installer and `SHA256SUMS.txt` digest file is uploaded.
- Bounded HTTP reads (`<= 1 MiB`), a `5s` network timeout, and a `5m` in-memory cache (`?refresh=1` bypass) keep version checks responsive without hammering shop bandwidth.
- Strict HTTPS and an exact host allowlist (`rotarycam.app`, `www.rotarycam.app`) are enforced on the initial request and on every redirect hop via a custom `CheckRedirect` policy:
  - Maximum `5` redirect hops.
  - Hard rejection of URL userinfo (`user:pass@host`), HTTPS-to-HTTP downgrades, and any off-allowlist host.
  - Release builds restrict `PIPE_UPDATE_MANIFEST_URL` to the same allowlist, reserving localhost overrides strictly for non-release Go test harnesses.
- Deterministic OS and architecture asset selection (`runtime.GOOS` / `runtime.GOARCH`):
  - macOS prefers exact architecture over universal over arch-neutral (`.dmg` or `.pkg`).
  - Windows prefers `.msi` > `.exe` > `.zip`, ranking exact architecture ahead of arch-neutral bundles.

### 2. Streaming Download, Constant-Time SHA-256, and Closing the TOCTOU Window
- Before writing a byte to `<os.UserCacheDir()>/rotarycam/updates/<version>/`, the updater asserts `assetName == filepath.Base(assetName)` and rejects path separators, `..` traversal, and unexpected file extensions.
- A mutex-guarded singleflight downloader prevents duplicate concurrent downloads from corrupting partial files, enforces a `512 MiB` max payload ceiling, and streams into `<asset>.part`.
- Live progress is exposed over `GET /api/update/status` with atomic state transitions (`idle` -> `downloading` -> `verifying` -> `ready` | `failed`), bytes transferred, and sanitized status metadata.
- The streaming SHA-256 digest is checked in constant time (`crypto/subtle.ConstantTimeCompare`) against `SHA256SUMS.txt`:
  - Exact match: atomic rename from `.part` to the final staged installer path.
  - Any mismatch or missing checksum: delete `.part`, record `update:sha256_mismatch` in `DiagnosticsStore`, and hard-block installation.
- Immediately before OS handoff (`POST /api/update/install`), the updater re-hashes the staged file on disk to close the time-of-check-to-time-of-use (TOCTOU) window against local tampering or disk corruption.

### 3. Pinned OS Code Signatures and Pre-Update Database Rollback Safety
- Immediately before launching an OS installer, RotaryCAM snapshots `shop_config.db` to `shop_config.db.pre-update-vX.Y.Z.bak` so material libraries, rate cards, cut charts, and operator preferences survive any aborted upgrade.
- **macOS handoff:**
  - `.dmg` images mount read-only (`hdiutil attach -readonly -nobrowse`) and must pass `codesign --verify --deep --strict`, `spctl --assess -t exec`, and a pinned Apple `TeamIdentifier` check before surfacing the installer.
  - `.pkg` installers must pass `pkgutil --check-signature` with the same pinned `TeamIdentifier` prior to `open <pkg>`.
- **Windows handoff:**
  - `.msi` and `.exe` installers are verified via PowerShell `Get-AuthenticodeSignature`, passing the file path and expected certificate thumbprint strictly through environment variables (zero string interpolation to eliminate command injection).
  - Verification asserts `Status == Valid`, a pinned `SignerCertificate.Thumbprint`, and a valid `TimeStamperCertificate`.
  - Portable `.zip` bundles (which cannot carry Authenticode signatures directly) rely on the re-verified `SHA256SUMS.txt` digest.

### 4. Solving the Windows File-Lock Race and Clean Worker Shutdown
- On Windows, an in-place upgrade fails if `pipe-web.exe` or child Rust geometry and CAM worker processes still hold open file handles.
- `POST /api/update/install` launches a detached wait-for-PID helper that waits for the current `pipe-web.exe` PID to exit before invoking `msiexec /i <msi>`, `explorer.exe /select,<zip>`, or `<exe>`.
- `Server.RequestShutdown()` cancels the root context so the system tray (`tray_darwin.go` / `tray_windows.go`), HTTP server, and Rust child workers flush state and release all locks cleanly before the installer takes over.

### 5. Air-Gapped Degradation, Operator Control, and Read-Only MCP Parity
- Offline or firewall-blocked shop PCs hit a fast `3-5s` timeout, fall back to `CHANGELOG.md` for version notices when reachable (disabling 1-click download whenever no verified SHA-256 asset exists), and record a non-error degraded state instead of spamming modal popups or red diagnostic badges.
- SQLite `app_update_state` (single-row state machine in `shop_config.db`) persists `channel`, `auto_check_enabled`, `dismissed_version`, `snooze_until_utc`, `last_checked_utc`, and `last_error`:
  - **Dismiss** suppresses the passive top-bar update pill for any version `<= dismissed_version` and clears automatically as soon as a newer semver ships.
  - **Remind Later** stores an RFC3339 `snooze_until_utc` timestamp (default `24h`, configurable via `⋮` User Preferences alongside `UpdateChannel` and `AutoCheckUpdates`).
- Active export guards warn before **Install & Restart**, Showcase builds reject update mutations with `403`, and the read-only MCP tool `check_for_updates` (`ReadOnlyHint: true`) lets fleet scripts inspect version, asset, digest, and snooze state without ever triggering downloads or restarts.

### 6. Failure-Mode Testing and Zero Silent Errors
- Every HTTP failure, JSON parse error, SHA-256 mismatch, signature rejection, and installer launch error routes into `DiagnosticsStore` (`recordDiagError`) and `window.RotaryErrors` with structured scope tags.
- Unit and behavioral Playwright E2E tests exercise a local mock release manifest server end to end: valid download -> `ready`, corrupted digest -> hard block + `.part` deletion + visible operator alert, TOCTOU tampering -> pre-install block, and SQLite persistence of Dismiss and Remind Later across full page reloads.

## Key Shop-Floor Takeaways
- Never let a background updater restart a CAM workstation mid-nest: keep **Install & Restart** strictly operator-initiated with **Dismiss** and **Remind Later** persisted across restarts.
- Treat air-gapped and flaky shop Wi-Fi as first-class states by failing fast into a quiet degraded mode rather than throwing red error alerts on every launch.
- Combine transport-level allowlisting, dual-pass SHA-256 verification, pinned OS code-signing checks, and pre-update SQLite snapshots so every 1-click update is both tamper-evident and recoverable.
- Use the read-only `check_for_updates` MCP tool to audit shop-floor fleet versions and available patches without disturbing live cutting sessions.
