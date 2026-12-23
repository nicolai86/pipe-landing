# Rotary-Agent: Resilient SYNC and THC Sidecar Telemetry Without Shop-Floor Data Loss

Status: Blog idea / outline (`v1.5 #4`)
Audience: Metal fabricators, plasma table operators, and systems engineers building reliable shop-floor tooling

## Hook
In a real welding shop, the PC running your Hypertherm Powermax SYNC or THC gateway loses Wi-Fi, reboots mid-shift, or goes to sleep between jobs. If your telemetry pipeline holds cut events in memory or blindly probes every USB serial port, you either drop cut history silently or accidentally reset an attached grblHAL CNC controller. Here is how `rotary-agent` keeps every cut event intact across outages without a single line of CGo or a single secret on the wire.

## Outline

### 1. Why Shop-Floor Sidecars Fail in Practice
- Dropped LAN links between the cutting table and the office CAM workstation.
- Accidental MCU resets when naive serial scanners toggle DTR/RTS on Arduino, STM32, RP2040, or ESP32 CNC boards.
- Disk exhaustion when an unbounded SQLite WAL file grows unchecked after a week-long outage.
- Lost reconnects after workstation sleep when retry timers stall or hammer the server simultaneously.

### 2. Zero-CGo Discovery With Anti-Reset Safety
- Pure-Go USB VID/PID allowlist (FTDI, Silicon Labs CP210x, WCH CH340/CH341, Prolific PL2303) with mandatory `DeassertDTR` and `DeassertRTS`.
- Explicit rejection diagnostics for grblHAL and microcontroller VIDs so operators know why a port was skipped.
- Bounded 500 ms Ethernet Modbus TCP (`:502`) probing for networked Hypertherm SYNC gateways.
- Secret-free RFC 6762 mDNS announcements under `_rotary-agent._tcp.local.` validated to reject token or password fields in TXT records.

### 3. Logical-Byte-Capped SQLite WAL Ring Buffer
- Why `SUM(payload_bytes)` beats `os.Stat` for enforcing disk caps under SQLite WAL.
- `PRAGMA auto_vacuum = INCREMENTAL`, `journal_size_limit = 16777216`, bounded oldest-row eviction, `PRAGMA incremental_vacuum(128)`, and `PRAGMA wal_checkpoint(TRUNCATE)`.
- Graceful 256-slot emergency RAM ring buffer when the disk returns `SQLITE_FULL`, surfaced honestly in status diagnostics.

### 4. Bearer Auth, Idempotent Replay, and Sleep/Wake Recovery
- First-run CSPRNG 32-byte hex token stored at `<DataDir>/rotary_agent.token` with strict `0600` permissions and constant-time comparison.
- Strict `seq ASC` batch uploads (`<= 64` events) where local rows are deleted only after the server confirms `committed_seq`.
- Server-side SQLite `INSERT OR IGNORE` keyed by `dedup_key` so retries and replays never duplicate cut records.
- Monotonic vs wall-clock sleep/wake detection (`|delta_wall - delta_mono| > 5 s`) that resets decorrelated jitter backoff and drains immediately after resume.

### 5. Compact Operator Status Pill and MCP Parity
- The top-header `#header-rotary-agent-pill` shows `Connected`, `Spooling (N)`, or `Offline` at a glance with a click popover for firmware, cartridge status, spool depth, dropped events, `Flush Spool`, and `Rescan`.
- All six defaults (`default_rotary_agent_*`) expose right-hand `⋮` user preference menus and full MCP parity (`get_rotary_agent_status`, `flush_rotary_agent_spool`, `discover_rotary_agent_devices`).

## CTA
Link to RotaryCAM Hypertherm SYNC and `rotary-agent` deployment documentation.
