---
title: "Why Every Plasma Table Needs a Read-Only Operator Mode (Not Just a Smaller Screen)"
date: 2027-03-29
slug: operator-mode-read-only-table-view
description: "How RotaryCAM v1.3 locks shop-floor table PCs and LAN tablets into a fail-closed, PIN-protected read-only view with HTTP 403 enforcement, interlock-safe Cut #N recovery, and blocked pricing and admin routes."
tags: [v1.3, shop-floor, plasma-cutting, rotary, nesting]
author: "Raphael Randschau"
image: /blog/assets/operator-mode-read-only-table-view-og.png
cta_kicker: "COMING IN V1.3"
cta_title: "Lock Down Your Plasma Table PC Without Slowing Cuts"
cta_text: "Try RotaryCAM offline on your own STEP and DXF parts, with shop-floor travelers, mid-cut recovery, and read-only Operator Mode."
---

*This post is part of our **Road to v1.3** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.3.*

Walk into almost any fabrication shop and look beside the plasma or fiber laser table. You will usually find a dusty 1280x720 touch monitor or a ruggedized tablet mounted to the gantry cart. The operator at that screen has a short, practical job list: pull the active `.nc` program, verify the active part summary and stock before loading a 4x8 ft plate of 1/2-inch (12 mm) A36 steel, print a Shop Traveler, or recover at Cut #14 after a blown 85A nozzle.

Leaving a full CAM interface open on that terminal is an invitation for expensive mistakes. A gloved thumb brushes the kerf width from 1.8 mm to 2.8 mm and ruins every bolt hole on the sheet. Someone taps "Re-Nest" after two plates are already clamped to the water table. An operator in a hurry tries to force a mid-cut recovery past a rotary chuck-jaw clearance block on a 6-inch Schedule 40 pipe. Or a customer walking the floor glances at the monitor and sees your 42% shop markup sitting in the quoting sidebar.

Shrinking the CAM layout for a tablet screen does not solve any of those problems. In RotaryCAM v1.3, **Operator Mode** is a dedicated, PIN-locked read-only table view enforced by fail-closed server-side HTTP `403` middleware rather than cosmetic CSS hiding.

![Three-panel engineering diagram showing how RotaryCAM Operator Mode enforces fail-closed HTTP 403 middleware on the server, verifies PBKDF2-hashed shop PINs with persistent brute-force lockout, and serves a gloved-hand read-only table view with blocked pricing and admin routes and interlock-safe Cut #N recovery.](../assets/operator-mode-read-only-table-view-overview.png "Operator Mode architecture: fail-closed HTTP 403 guard, PBKDF2 PIN lockout, and read-only shop-floor table view (click to zoom)")

## 1. Fail-Closed Server-Side Enforcement (Why CSS Hiding Fails)

Hiding sliders in CSS is theater. Even if you strip every input box from a tablet template, the underlying REST and HTMX mutation endpoints remain wide open. A stray keyboard shortcut (`Ctrl+Z` triggering Timeline undo), a stale desktop tab left open in the background, or an accidental touch gesture can still rewrite a live job's feedrates, lead-ins, or nesting layout.

RotaryCAM wraps the HTTP router in `withOperatorModeGuard` inside `httpAccessLogMiddleware`. Every rejected request is access-logged and recorded via `recordDiagError` for a clear shop audit trail. Write access is denied by default whenever Operator Mode is locked or the peer is non-loopback:

```text
HTTP Request -> Parse peer IP from r.RemoteAddr (unmap IPv6; ignore proxy headers)
  |-- Valid rc_operator_unlock cookie (or unlocked local loopback)? -> Full CAM
  +-- Locked (fail-closed)
        |-- On strict read-only / floor-action allowlist? -> Serve response
        +-- Anything else -> HTTP 403 {"error":"operator_mode_locked"} + audit log
```

Because the guard uses a default-deny allowlist instead of a fragile denylist, new CAM endpoints added in future releases can never punch a hole in the lock.

| Request Class | Representative Routes | Locked Behavior |
|---|---|---|
| Read-only UI & geometry | `GET /operator`, `GET /operator/{id}`, `/process/{id}/mesh.bin`, `/process/{id}/cad`, `/process/{id}/pack*`, `/api/operator/status` | Allowed |
| Read-only exports & recovery | `GET /operator/{id}/gcode/download`, `GET /process/{id}/gcode/recovery`, `/bom/traveler.pdf`, `/template-1to1.pdf` | Allowed (interlock overrides stripped) |
| Controlled floor actions | `POST /api/operator/unlock`, `POST /api/operator/lock`, `PUT /api/traveler/{session_id}/status` | Allowed (`Cut -> Tacked -> Welded`) |
| CAM & Timeline mutations | `PUT /process/{id}/settings`, `POST /process/{id}/gcode`, `/timeline/undo`, `/timeline/redo`, `/timeline/revert` | **HTTP 403** (`operator_mode_locked`) |
| Admin & config `GET` routes | `/api/shop-config`, `/api/preferences`, `/api/diagnostics` | **HTTP 403** whenever locked |
| Shop-rate & quote routes | `GET /api/shop-rates*`, `POST /process/{id}/quote*` | **HTTP 403** (`GET /api/shop-rates*` allowed only when cost fields are enabled) |

Notice how G-code downloads work: rather than allowlisting `POST /process/{id}/gcode` (which can mutate job options), Operator Mode exposes `GET /operator/{id}/gcode/download`. It calls `GenerateGCodeWithOptions` strictly read-only with zero writes to persisted session settings, so pulling the active `.nc` file at the table never alters the job.

## 2. PIN Cryptography, Unlock Sessions, and Persistent Lockout

A shop PIN needs to be quick to tap on a touchscreen without weak hashing or external dependencies:

- **PBKDF2-HMAC-SHA256 storage:** Shop PINs (4 to 32 printable characters) are stored in SQLite (`operator_mode_config`) using Go stdlib `crypto/pbkdf2` with HMAC-SHA256, `310,000` iterations (OWASP 2023+ baseline), a 16-byte random salt, and a 32-byte derived key, verified in constant time via `crypto/subtle.ConstantTimeCompare`. Plaintext PINs and raw tokens are never stored or logged.
- **Hashed unlock sessions:** Unlocking issues a 32-byte random token in an `HttpOnly; SameSite=Lax; Path=/` cookie (`rc_operator_unlock`). Only its SHA-256 hash lives in `operator_unlock_sessions`, bounded by a 12-hour absolute TTL and a server-enforced `last_seen_at` idle auto-lock (`default_operator_mode_idle_lock_minutes`) mirrored in the browser timer.
- **Persistent brute-force lockout:** Failure counters survive restarts in `operator_lockout_state`. Five consecutive failures per IP trigger exponential backoff from 30 s to 900 s (15 min); 20 shop-global failures across all IPs trigger backoff from 60 s to 600 s (10 min). Locked-out requests receive HTTP `429` with `Retry-After` and a diagnostic warning.
- **Local-only PIN recovery:** There is zero remote reset endpoint. Local workstation owners can restart the server with `ROTARYCAM_RESET_OPERATOR_PIN=1` to clear the stored PIN on startup.

> **Keep good steel off the scrap bin.** One accidental kerf nudge or mid-shift re-nest on a 1/2-inch plate costs more in steel and consumables than a full week of shop time. RotaryCAM locks table PCs and LAN tablets to read-only execution while keeping your CAM workstation fast and offline. [Download the Free Trial](../../download/thanks.html)

## 3. Interlock-Safe Mid-Cut Recovery and Pricing Access Controls

Blown nozzles and water-table trips happen in the middle of real production runs. If an operator has to walk back to the programming desk just to restart at Cut #14 on a 40-part sheet or stick #3 of a rotary nest, they will find a way around your lock.

Operator Mode pairs directly with **Resume From Cut #N** (`GET /process/{id}/gcode/recovery`, passing `pack_mode=true&stick_index=K` for multi-sheet and multi-stick jobs). The operator enters the failed cut number (and selects the stick or sheet index on nested runs), downloads a clean recovery `.nc` file with a dialect-safe preamble, and gets back to cutting without ever touching CAM settings.

Crucially, the middleware hardens recovery while locked by stripping or rejecting safety-interlock query overrides (`override_chuck_jaw_block`, `override_steady_rest_pause`, `override_cartridge_mismatch_block`). A floor recovery can never silently bypass rotary chuck-jaw clearance, steady-rest drop pauses, or cartridge mismatch checks; overriding an interlock requires an engineer to unlock with the shop PIN and inspect the geometry first.

Commercial pricing and admin endpoints get the same server-side protection. The dedicated Operator Mode view never renders quoting or pricing panels at all. On the API side, admin `GET` routes (`/api/shop-config`, `/api/preferences`, `/api/diagnostics`) and quote `POST` routes (`/process/{id}/quote`, `/process/{id}/quote.pdf`) return HTTP `403` whenever locked, while `GET /api/shop-rates*` is also blocked with HTTP `403` unless `default_operator_mode_show_cost_fields` is explicitly enabled. Operators see material, thickness, contour counts, and stock details, while shop financials stay off shared monitors.

## 4. Gloved-Hand Ergonomics on Table PCs and LAN Tablets

A table monitor is viewed from arm's length through safety glasses, often with welding gloves on. The dedicated `/operator` job picker and `/operator/{process_id}` table view are tuned for `1280x720` shop monitors and `1024x768` mounted tablets with `>= 48px` touch targets and high-contrast dark-shop legibility.

- **Clean header:** Active part name, material and thickness badge, stock summary, a `READ-ONLY · OPERATOR MODE` pill, and a focused unlock modal with a numeric PIN input field.
- **Distraction-free job summary:** A clean read-only summary card displays the part name, profile, contour count, and sheet or stick count alongside a read-only notice. There are zero CAM sliders, zero nesting drag handles, and zero delete buttons in the DOM.
- **Focused 5-action rail:**
  1. `Download G-Code` (read-only active sheet or stick `.nc`)
  2. `Print Shop Traveler` (`traveler.pdf`)
  3. `Print 1:1 Template` (full-scale `template-1to1.pdf` wrap/check print)
  4. `Resume From Cut #N` (interlock-safe contour recovery)
  5. `Open Weld Traveler` (LAN 3D Weld Traveler, where welders update `Cut -> Tacked -> Welded` status while the terminal stays locked)

## 5. Shop Defaults, Timeline Hygiene, and Verification

Operator Mode persists four shop-level default keys in RotaryCAM's SQLite preferences store, alongside PIN and policy controls in the Operator Mode preferences modal:

- `default_operator_mode_enabled` (default `false`): lock even the local terminal when the workstation doubles as the table PC.
- `default_operator_mode_auto_lock_lan` (default `true`): every LAN tablet or weld-station browser starts read-only automatically while the CAM engineer's local workstation stays fast.
- `default_operator_mode_idle_lock_minutes` (default `0`): set a short timeout (such as 5 or 10 minutes) on shared table PCs so an unlocked engineering session re-locks automatically after adjustments.
- `default_operator_mode_show_cost_fields` (default `false`): keep `GET /api/shop-rates*` blocked on floor displays without blocking traveler or 1:1 template printing.

Locking and unlocking are security state, not CAM geometry edits: they never pollute the parametric undo history, while every mutating Timeline endpoint returns HTTP `403` under lock. On the automation side, `rotarycam-mcp` exposes `get_operator_mode_status` and `set_operator_mode_config` so scripts can inspect lock state and update Operator Mode policy settings; plaintext PINs are never accepted or exposed through MCP. Automated end-to-end browser tests verify zero CAM inputs in the locked view, live HTTP `403` lock enforcement (including rejecting interlock-override probes on Cut #N recovery), HTTP `401` on wrong PINs, and valid `.nc` downloads while locked, while Go unit tests cover persistent HTTP `429` brute-force lockout and backoff.

## Try RotaryCAM on Your Own Parts

Test RotaryCAM offline on your own STEP and DXF files. Load a real nest, test Cut #N recovery and read-only downloads, and see how a read-only table terminal fits your shop floor. [Download the Free Trial](../../download/thanks.html)
