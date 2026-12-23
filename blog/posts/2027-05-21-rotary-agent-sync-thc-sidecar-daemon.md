---
title: "Hardening rotary-agent: Zero-Drop SYNC & THC Telemetry Without Resetting Your Table"
date: 2027-05-21
slug: rotary-agent-sync-thc-sidecar-daemon
description: "How RotaryCAM v1.5 hardens the rotary-agent sidecar with anti-reset serial discovery, a 64 MiB logical-byte SQLite WAL ring buffer, constant-time Bearer auth, and sleep/wake recovery."
tags: [v1.5, thc, rotary, plasma-physics, post-processors]
author: "Raphael Randschau"
image: /blog/assets/rotary-agent-sync-thc-sidecar-daemon-og.png
cta_kicker: "COMING IN V1.5"
cta_title: "Keep every SYNC & THC cut record offline"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts before v1.5 ships the hardened rotary-agent SYNC/THC sidecar."
---

*This post is part of our **Road to v1.5** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.5.*

Most CNC telemetry demos work great on an office desk with a single USB cable and rock-solid Ethernet. Put that same telemetry script on a real plasma cutting floor, and it breaks before Friday afternoon in four expensive ways:

1. **The mid-cut controller reset:** A naive serial auto-scanner opens every USB COM port on the table PC to look for a Hypertherm Powermax SYNC RS485 dongle. Opening a port with default `DTR` or `RTS` asserted toggles the reset line on an attached `grblHAL` or Arduino-based CNC board. The gantry halts dead halfway through a 12 mm structural gusset or a 6 mm wall rotary pipe cope, scrapping the workpiece and ruining the nozzle.
2. **The silent LAN drop:** Shop Wi-Fi blips when a welding bay fires up or the office CAM workstation reboots for an OS update. If your sidecar buffers cut snapshots and 50 Hz THC arc-voltage telemetry in memory, hours of cartridge wear and Z-tracking history evaporate without warning.
3. **The runaway disk spool:** A cutting bay runs disconnected for a week while the network switch is replaced. An unbounded SQLite WAL file grows until the shop PC's small SSD hits 100% full, crashing the sidecar or the controller software right in the middle of a shift.
4. **The sleep-wake stall:** The operator's workstation sleeps overnight. When it wakes at 6:00 AM, retry timers sit stuck on stale backoff windows or hammer the server all at once, leaving the morning's first three nests unlogged.

In RotaryCAM v1.5, we hardened `rotary-agent` into a zero-CGo, pure-Go sidecar daemon built specifically for dirty shop networks and unattended production shifts. Every cut event, Hypertherm SYNC cartridge snapshot, and decimated 50 Hz THC bucket stays intact across outages, reboots, and workstation sleep, without ever risking a live CNC controller.

![Three-panel engineering diagram showing anti-reset VID/PID-gated serial and 500 ms Modbus TCP discovery, a 64 MiB logical-byte-capped SQLite WAL ring buffer with 256-slot RAM fallback, and constant-time Bearer-authenticated ordered batch replay with sleep/wake recovery.](../assets/rotary-agent-sync-thc-sidecar-daemon-overview.png "Anti-reset hardware discovery, logical-byte WAL spooling, and idempotent replay in rotary-agent for RotaryCAM v1.5 (click to zoom)")

## 1. Zero-CGo Discovery With Anti-Reset Serial Safety

Cross-compiling CGo USB libraries across macOS, Linux, and Windows table PCs is fragile, and blindly opening every serial port is outright dangerous around CNC electronics. `rotary-agent` uses pure-Go, OS-tagged discovery (`serial_darwin.go`, `serial_linux.go`, `serial_windows.go`) that separates safe RS485 gateways from live motion controllers before a single byte goes on the wire:

| OS | Device Enumeration Path | Safety Rule |
|---|---|---|
| macOS | `/dev/cu.*` only | Never opens blocking `/dev/tty.*` call-in devices; matches bridge identifiers from device paths |
| Linux | `/dev/serial/by-id/*` | Stable USB-to-RS485 paths with `sysfs` `idVendor`/`idProduct` lookup |
| Windows | `\\.\COMn` | Parses `VID_`/`PID_` registry tags when present; `DTR` deassertion enforced before probe |

Every serial discovery pass enforces two hard interlocks before any port is cleared for opening:

- **Strict USB bridge allowlist and DTR interlock:** Only known USB-to-RS485 bridge chipsets (FTDI, Silicon Labs CP210x, WCH CH340/CH341, and Prolific PL2303) are eligible for probing. Linux reads `idVendor` and `idProduct` directly from `sysfs`, while macOS and Windows match bridge identifiers from device paths and registry names (parsing `VID_`/`PID_` tags where Windows exposes them). Before a port passes validation, the safety checker strictly enforces `DTR` deassertion (`DeassertDTR`) so a live motion controller never sees a reset pulse.
- **Explicit MCU rejection diagnostics:** If a port reports a microcontroller identifier belonging to `grblHAL`, Arduino, STM32, RP2040, or ESP32 hardware, `rotary-agent` skips it without opening the line and logs a clear diagnostic reason so operators know why the port was left untouched.

For networked Hypertherm SYNC Ethernet gateways, `rotary-agent` runs a 500 ms TCP connect/close reachability check on Modbus TCP port `:502` so an unreachable subnet never stalls startup (live Modbus RTU/TCP register polling builds on top of this discovery layer next). On the local LAN, the daemon advertises itself via RFC 6762 mDNS under `_rotary-agent._tcp.local.` with hostname, port, protocol version, and capability flags. The mDNS publisher actively validates TXT records and rejects any field containing tokens or passwords, keeping secrets strictly off multicast traffic.

## 2. Logical-Byte-Capped SQLite WAL Ring Buffer

When the RotaryCAM server is unreachable, `rotary-agent` spools every cut record and THC telemetry bucket to a local pure-Go SQLite database (`modernc.org/sqlite`) configured for crash safety and bounded footprint:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA auto_vacuum = INCREMENTAL;
PRAGMA journal_size_limit = 16777216; -- 16 MiB WAL cap
```

A common mistake in embedded spools is enforcing a disk quota with `os.Stat` on the `.db` and `.wal` files. Under SQLite WAL mode, deleting rows frees internal pages without immediately shrinking the file size on disk. If you check `os.Stat` after eviction, the file still looks oversized, triggering a runaway eviction loop that wipes out valid cut data.

Instead, `rotary-agent` enforces its 64 MiB default ring-buffer cap strictly on **logical payload bytes**:

```text
SELECT COALESCE(SUM(payload_bytes), 0) FROM spool_events
```

To put 64 MiB in shop-floor terms: a typical cut-level SYNC cartridge snapshot plus decimated 50 Hz THC summary runs roughly 2 to 4 KiB of JSON. That gives you **16,000 to 32,000 full cut events** buffered locally, enough to bridge weeks of continuous multi-shift cutting while the office server is offline.

When an insert would cross the 64 MiB ceiling, the spool runs a clean, bounded cycle:

1. Evict the oldest rows in bounded batches.
2. Increment an explicit `dropped_events_total` counter (never silent loss).
3. Reclaim pages via `PRAGMA incremental_vacuum(128)` and run periodic `PRAGMA wal_checkpoint(TRUNCATE)` after drain batches to keep the WAL file trimmed.

What if another app on the shop PC fills the disk completely and SQLite returns `SQLITE_FULL`? The sidecar does not panic or crash. It degrades gracefully into an in-memory **256-slot bounded ring buffer** and flags `sqlite_full_fallback_active`. Once a batch reaches the RotaryCAM server, any storage fallback or dropped-event fault is recorded in RotaryCAM's server diagnostic log (`go-proxy.log`) and surfaced directly in the top-bar status pill popover (**Spool Storage: RAM fallback active** and **Dropped Events**) so the shop knows storage needs attention before real telemetry is lost.

> **Stop losing cut history every time shop Wi-Fi blinks.** RotaryCAM runs 100% locally on your shop workstations with zero cloud lock-in and built-in offline reliability. Test our current CAM engine on your real STEP and DXF parts today before v1.5 ships. [Download the Free Trial](../../download/thanks.html)

## 3. Bearer Auth, Idempotent Replay, and Sleep/Wake Recovery

Even on a private shop LAN, an unauthenticated ingest endpoint is a liability: any misconfigured tool or rogue script on the subnet could inject bogus cut records or corrupt cartridge wear counters.

On first startup, the RotaryCAM server generates a 32-byte CSPRNG hex token and writes it to `<DataDir>/rotary_agent.token` with strict `0600` file permissions. The token is never printed to logs and never broadcast over mDNS. Every request to `POST /api/rotary-agent/ingest-batch` strictly requires `Authorization: Bearer <token>`, verified with `crypto/subtle.ConstantTimeCompare`, and missing or mismatched tokens get an immediate `401 Unauthorized`. Browser-facing management routes (status, spool flush, discovery, and handoff controls) accept same-origin requests from the RotaryCAM UI and are gated by Operator Mode when the station is locked.

Once authenticated, draining the local spool follows a strict zero-drop handshake capped at `<= 64` rows per batch:

```text
rotary-agent (SQLite WAL)                     RotaryCAM Server
-------------------------                     ----------------
1. Read <= 64 rows (seq ASC)
2. POST /api/rotary-agent/ingest-batch -----> 3. INSERT OR IGNORE (dedup_key)
                                              4. Commit & return committed_seq
5. DELETE WHERE seq <= committed_seq   <-----
```

Because the server deduplicates every event with SQLite `INSERT OR IGNORE` keyed by `dedup_key`, a dropped TCP ACK right after step 4 is completely harmless. The agent retries the same batch on reconnect, the server ignores the already-stored rows, returns the same `committed_seq`, and the agent safely clears its local queue with zero duplicates and zero gaps.

To prevent thundering herds after a router reboot, reconnect retries use **decorrelated jitter exponential backoff** (`base = 500 ms`, `cap = 30 s`). Better yet, `rotary-agent` compares wall-clock elapsed time against the OS monotonic clock on every tick. Whenever `|delta_wall - delta_mono| > 5 s`, the daemon knows the workstation just woke from sleep, resets its backoff timer immediately, re-validates the serial or Modbus transport, and flushes queued cuts right away.

## 4. Zero-Bloat Operator Status Pill and MCP Parity

Operators running a busy plasma table do not want another modal window blocking their nest. RotaryCAM v1.5 surfaces sidecar health in a compact status pill right inside the existing top status bar, showing one of three clear states at a glance:

- **Connected:** Live transport active and spool empty.
- **Spooling (N):** Server or link interrupted, `N` cut events safely queued on disk.
- **Offline:** Sidecar unreachable or not running.

Clicking the pill opens a compact popover with controller firmware, Hypertherm SYNC cartridge status, current spool depth, **Spool Storage** status (flagging **RAM fallback active** if disk space runs out), **Dropped Events**, and two direct actions: **Flush Spool** and **Rescan** (which currently operate on the built-in in-process loopback simulator while remote control of standalone `rotary-agent` daemons is wired up next).

In RotaryCAM's settings, all six sidecar controls (mDNS discovery, serial auto-probing, max spool size, batch size, reconnect backoff cap, and status pill visibility) carry the right-hand `⋮` user preference menu so shops can save their studio defaults across sessions. Today, the UI reads status pill visibility live from those saved preferences, while the standalone `rotary-agent` daemon configures its runtime limits via CLI flags (with upload batches hard-capped at `<= 64` rows per request). For automated shop setups and AI-assisted workflows, `rotarycam-mcp` exposes first-class parity through `get_rotary_agent_status`, `flush_rotary_agent_spool`, and `discover_rotary_agent_devices`.

## Try RotaryCAM Offline on Your Own Parts

Whether you cut 10 mm mild steel plate or cope structural pipe on a rotary axis, dependable shop-floor tooling starts with software that respects your hardware and works without an internet connection. Download the free trial today, load your own STEP or DXF files offline, and see how RotaryCAM generates clean, simulation-verified G-code before v1.5 brings the hardened `rotary-agent` sidecar to your cutting bay. [Download the Free Trial](../../download/thanks.html)
