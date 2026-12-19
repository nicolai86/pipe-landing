---
title: "Boring, Hard, and Worth It: Implementing a Parametric CAM Timeline in Rust"
date: 2026-12-28
slug: implementing-a-parametric-cam-timeline-in-rust
description: "How we built a deterministic, event-sourced parametric CAM timeline in Rust with zero-copy Arc checkpoints, fail-closed bijective TNP rebinding, and 0.1 µm FNV-1a replay verification."
tags: [rust, architecture, cam, cad, tnp, determinism, event-sourcing]
author: "Raphael Randschau"
image: /blog/assets/parametric-timeline-rust-og.png
cta_kicker: "PARAMETRIC TIMELINE IN ROTARYCAM v1.0"
cta_title: "Change an early setting without losing your later edits"
cta_text: "Load a job, tweak lead-ins and nests, then roll back, suppress, or undo any step while your G-code stays in sync."
---

Most CAM blog posts are about flashy geometry: 4-axis rotary tube kinematics, AI feature recognition, or 10 kHz plasma hardware. This one is about the **boring** infrastructure underneath that quietly makes a CAM app feel rock-solid instead of fragile: **a parametric history timeline**.

Every fabricator knows the pain of non-parametric CAM. You import a `2 in x 2 in (50 x 50 mm)` structural frame, tweak three bolt-hole lead-ins, set your chuck dead zone, pack four sticks of `20 ft (6096 mm)` mill stock, and then realize you forgot to change the sheet K-factor or want to compare two stick lengths. In legacy plasma CAM, changing an early setting either wipes out your downstream overrides or leaves stale state silently baked into the G-code.

In RotaryCAM, every import, SmartCAM rule, cut-path tweak, and nesting update lands in a Fusion-style bottom timeline bar where you can **suppress a single edit**, **drag the blue End-of-Part rollback marker**, or hit **`Cmd/Ctrl+Z`** without losing your active tab, 3D camera angle, or selected feature (see [Tutorial 1.7: Parametric Timeline](../../docs/parametric-timeline.html)). Building that cleanly in Rust turned out to be a surprisingly fun tour through event sourcing, zero-copy memory accounting, the Topological Naming Problem (TNP), and IEEE-754 floating-point determinism.

![Three-panel architecture diagram of RotaryCAM's parametric CAM timeline in Rust: event-sourced log with 2-slot zero-copy Arc checkpoints, fail-closed bijective TNP feature rebinding, and 0.1 micron canonical FNV-1a replay determinism gate.](../assets/parametric-timeline-rust-overview.png "Parametric CAM timeline architecture in Rust (click to zoom). Left: immutable SHA-256 origin, zero-copy Arc C0 baseline, monotonic op log with End-of-Part rollback cursor, boundary checkpoint, and 50-deep undo ring. Center: fail-closed bijective TNP rebinding with geometric anchors and Lowe's NNDR uniqueness ratio. Right: 0.1 µm canonical float quantization and FNV-1a state hashing enforcing bit-exact Replay-Before-GCode parity.")

## 1. Event-Sourced History (And Why IDs Never Go Backwards)

The naive way to build Undo/Redo in a CAD/CAM app is to clone the entire session struct on every button click. That works until someone loads a 40-part STEP weldment with high-resolution 3D display meshes and drags a stock-length slider 20 times in a row.

Instead, RotaryCAM stores a compact, WASM-safe **event-sourced operation log** (with zero OS or filesystem dependencies so the exact same IR and state hasher compile cleanly to `wasm32-unknown-unknown` for browser previews alongside the offline desktop engine):

- **Immutable Origin (`BaseModelOrigin`):** Every session starts from a content-addressed SHA-256 origin (a STEP assembly, an ordered DXF/SVG bundle, or a parametric recipe).
- **Ordered Operation Vector (`nodes: Vec<TimelineNode>`):** Every mutation (setting a chuck dead zone, overriding a lead-in, applying tube-wrap artwork, or packing a nest) appends a typed operation node with its actor provenance (`SystemIngest`, `AutoPolicy`, `UserAction`, `McpTool`), domain, target scope, `suppressed` boolean, and optional `coalesce_key`. When you drag a slider, consecutive edits with matching `coalesce_key` mutate the tail node in-place, keeping its original `op_id` intact while still bumping `timeline.revision` so `1 RPC = 1 Undo` and optimistic concurrency hold without churning `next_op_id` or spamming 30 identical pills.
- **Blue End-of-Part Rollback Marker (`cursor_op_id: Option<u64>`):** Rolling back the timeline does not delete anything. It moves a pointer; replay simply evaluates `nodes[0..=cursor_idx]` in vector order and skips any node with `suppressed == true`.

Three small invariants here saved us from whole classes of subtle UI and persistence bugs:

1. **Monotonic IDs that never regress across Undo/Redo:** Our bounded 50-deep `VecDeque` undo/redo ring stores lightweight `SessionTimeline` snapshots (with **1 RPC = 1 Undo entry**, even for multi-op batch commands). When you hit Undo or Redo, `revision` still increments (`prev_rev + 1`), and `next_op_id` and `next_group_id` take `max(prev, restored)` so an operation ID is **never reused**. Paired with [optimistic concurrency control](https://en.wikipedia.org/wiki/Optimistic_concurrency_control) (`expected_revision`), a stale UI click can never silently overwrite a newer edit.
2. **Garbage-collection pinning across suppressed nodes:** A helper walks `origin` AND every node in `nodes` (both active **and** suppressed) to collect all referenced SHA-256 blob digests. That guarantees background blob cleanup never deletes an uploaded remnant photo or tube-wrap SVG that you temporarily suppressed and want to turn back on two weeks later.
3. **Automatic contiguous group splitting:** Initial setup and SmartCAM steps fold into collapsible pills (`Model Setup`, `SmartCAM`). If you drag the blue End-of-Part marker into the middle of a group and insert a new edit, the engine automatically splits the group into contiguous left and right groups so vector order and UI pills can never desync.

![RotaryCAM workspace showing the compact bottom parametric timeline bar with suppressed operation #6 dimmed while the active Part & Cut Paths tab, ENDCUT feature selection, and 3D camera stay locked in place.](../../docs/assets/parametric-timeline-3-suppress.png "Live Parametric Timeline bar in RotaryCAM (click to zoom). Suppressing operation #6 updates the toolpath and G-code immediately while keeping your active tab, selected feature row, and 3D camera angle untouched.")

## 2. Zero-Copy 2-Slot Checkpointing (Without Triple-Counting RAM)

Replaying an event log from scratch on every edit would be painfully slow if you had to re-parse the STEP B-Rep kernel every time someone toggled a lead-in. At the same time, snapshotting full 3D meshes after every single operation would blow through gigabytes of RAM.

We settled on an **evictable 2-slot checkpoint cache**:

- **Slot 1 (`C0` Post-Topology Baseline):** Captured once immediately after CAD/2D ingest finishes. Crucially, it wraps every solid's 3D display mesh (`Arc<[[f32; 3]]>`, `Arc<[u32]>`) and assembly graph in Rust `Arc` pointers for **zero mesh duplication**. During ingest, we capture a clean pre-setup baseline so you can even suppress auto-matched cut presets or machine profiles without leaking pre-applied settings out of `C0`.
- **Slot 2 (Boundary Checkpoint):** A single immediately evictable slot placed right before the most recent layout-rebuilding boundary (such as a stock nest or pack-scoped SmartCAM override), keyed by `(op_index, state_hash)`. Downstream tweaks resume from Slot 2 without re-running STEP parsing or upstream nesting (our full 11-scenario replay verification suite finishes in ~`10 ms` total in `--release` and ~`30 ms` even in unoptimized debug builds).

One fun Rust detail: on a 40-part weldment averaging `100,000` display vertices (`1.2 MiB`) and `100,000` triangle indices (`400 KiB`) per solid (`~64 MiB` total display mesh data), naively cloning meshes across the live session, `C0`, and the Boundary Checkpoint would triple RAM usage to `~192 MiB`. Because all three share `Arc<[[f32; 3]]>` and `Arc<[u32]>` pointers directly, checkpointing adds only lightweight metadata instead of duplicating geometry. When computing memory pressure for cache eviction, however, naively summing the heap size of all three structures would still **triple-count** those shared buffers. Because `Arc::as_ptr` on a dynamically sized slice returns a fat pointer (`*const [T]`), our byte estimator strips the length metadata (`Arc::as_ptr(mesh) as *const () as usize`) and tracks visited allocations in a `seen_ptrs: BTreeSet<usize>` so every shared zero-copy buffer is counted exactly once.

## 3. Solving the Topological Naming Problem (Fail-Closed & Bijective)

Ask any CAD developer what keeps them awake at night, and they will say the **Topological Naming Problem (TNP)** (Kripac, 1997; Marcheix & Pierra, 2002). Here is how it bites a fabrication shop:

You override the lead-in on Bolt Hole `#12` of an unfolded bracket. Then you roll back and change the sheet's K-factor or scale the part by `1.10x`. When the geometry rebuilds, the feature indices shift. A naive CAM engine either silently drops your override, or worse, **silently applies your hole override onto the wrong bolt hole**.

Our Rust resolver prevents silent misbinding using **Fail-Closed Bijective Rebinding**:

- **Space-aware geometric anchors:** Every `FeatureRef` records both its `(solid_id, feature_id)` and a rich `FeatureGeometricAnchor`. On rotary tubes, the anchor stores normalized axial fraction, distance from the nearest tube end (invariant to length changes at the far end), angle, wall face index, B-Rep source face ID, and perimeter. On flat/unfolded sheet metal, it stores normalized `(u, v)` coordinates, distance from the nearest bend (resilient to K-factor shifts), unfolded flange region ID, B-Rep source face ID, bounding dimensions, and area.
- **Bijective target claiming:** During replay, a per-solid [bijection](https://en.wikipedia.org/wiki/Bijection) map (`rebound_to` + `claimed_targets`) tracks which rebuilt feature has already been claimed, while accumulating `[sx, sy, sz]` scale factors from upstream scale operations. Two distinct original features can **never** collide onto the same rebuilt target, while multiple ops targeting the same original feature resolve consistently.
- **Lowe's NNDR uniqueness margin & fail-closed rejection:** When exact ID lookup misses, candidates are scored against the scaled anchor (adding a topological mismatch penalty if B-Rep face, wall, or flange IDs disagree). A fallback candidate is accepted **only** if it clears both a hard normalized score ceiling (`0.35`) AND **Lowe's Nearest-Neighbor Distance Ratio (NNDR)** margin (`best_score < 0.5 * second_best_score`, with a `1e-6` tie floor; Lowe, 2004). If two symmetric bolt holes tie, the resolver refuses to guess: it **fails closed** with an explicit `MissingFeature` warning so you never cut a bad part silently.

## 4. Sub-Micron Canonical Float Hashing & the Replay-Before-GCode Invariant

How do you *prove* that live in-place editing produces the exact same machine state as closing the app, reopening the session from disk, and replaying the timeline from `C0`?

You hash the entire materialized session state and compare them. Except hashing floating-point geometry in Rust (or any language) is a minefield of [IEEE 754](https://en.wikipedia.org/wiki/IEEE_754) traps: `-0.0` and `+0.0` have different bit patterns, `NaN` carries arbitrary payload bits, sub-micron ULP rounding differs across CPU optimization levels, and Rust's default `HashMap` randomizes iteration order via `RandomState`.

Our canonical state hasher eliminates every source of nondeterminism:

- **CNC-resolution quantization (`1e-4 mm` / `1e-4 deg`):** Every millimeter and degree value is quantized to `0.1 µm` (`round(v * 10_000.0) as i64`), erasing sub-micron IEEE-754 ULP noise while staying 100x finer than plasma kerf tolerances.
- **Explicit zero & non-finite sentinels:** `-0.0` normalizes to `0`, and `NaN`, `-Inf`, and `+Inf` map to fixed `i64` sentinel constants (`i64::MIN`, `i64::MIN + 1`, `i64::MAX`), with finite values clamped cleanly away from those three sentinels:
  ```rust
  pub const CANONICAL_QUANTIZATION_SCALE: f64 = 10_000.0; // 0.1 um / 1e-4 deg
  pub const CANONICAL_NAN_SENTINEL: i64 = i64::MIN;
  pub const CANONICAL_NEG_INF_SENTINEL: i64 = i64::MIN + 1;
  pub const CANONICAL_POS_INF_SENTINEL: i64 = i64::MAX;
  #[inline]
  #[must_use]
  fn canonical_f64_quantized(v: f64) -> i64 {
      if v.is_nan() {
          return CANONICAL_NAN_SENTINEL;
      }
      if v.is_infinite() {
          return if v.is_sign_positive() {
              CANONICAL_POS_INF_SENTINEL
          } else {
              CANONICAL_NEG_INF_SENTINEL
          };
      }
      // Rust's `as i64` maps both -0.0 and +0.0 to 0 and saturates on overflow.
      ((v * CANONICAL_QUANTIZATION_SCALE).round() as i64).clamp(
          CANONICAL_NEG_INF_SENTINEL + 1,
          CANONICAL_POS_INF_SENTINEL - 1,
      )
  }
  ```
- **Deterministic 64-bit [FNV-1a](https://en.wikipedia.org/wiki/Fowler%E2%80%93Noll%E2%80%93Vo_hash_function) over `BTreeMap`-sorted JSON:** Every nested object key is sorted lexicographically before hashing, guaranteeing identical hashes across macOS ARM64, Windows x64, Linux, and WebAssembly browser builds.

Right before G-code compiles, the engine enforces the **Replay-Before-GCode Invariant**: `materialized_revision == timeline.revision`. If any code path ever forgets to materialize a timeline mutation, G-code export refuses to run instead of emitting stale toolpaths. And in our automated verification mode (`ROTARY_VERIFY_REPLAY=1`), every G-code compile runs a full cold replay from `C0` and asserts **`replayed_state_hash == live_state_hash`** bit-for-bit.

<details class="blog-details">
<summary>Under the hood: canonical float quantization, TNP scoring, and clean-room architecture</summary>

RotaryCAM's parametric timeline, bijective TNP resolver, two-slot checkpoint cache, and canonical FNV-1a state hasher are independent, clean-room Rust implementations written from scratch based on the published computer-aided design and hashing principles cited below:

<ol>
<li><strong>Canonical float-to-integer quantization:</strong> For any finite value <code>v</code>, quantize via <code>((v * 10_000.0).round() as i64).clamp(i64::MIN + 2, i64::MAX - 1)</code> (Rust's saturating <code>as i64</code> maps both <code>-0.0</code> and <code>+0.0</code> to <code>0</code> and prevents overflow into the three reserved sentinels: <code>NaN -&gt; i64::MIN</code>, <code>-Inf -&gt; i64::MIN + 1</code>, <code>+Inf -&gt; i64::MAX</code>). JSON integers within the pre-scaled <code>f64</code> mantissa range (<code>|i| &lt;= floor(2^53 / 10_000) = 900_719_925_474</code>, so <code>i * 10_000.0</code> loses zero ULP precision) quantize identically to floats so <code>0</code>, <code>0.0</code>, and <code>-0.0</code> always produce the exact same FNV-1a digest. We currently serialize through <code>BTreeMap</code>-sorted JSON into 64-bit FNV-1a for zero-dependency cross-platform debuggability; if large-nest hashing ever becomes a hot path, the same canonicalizer can stream directly via a custom zero-allocation <code>serde::Serializer</code> into fixed-seed <code>SipHash-1-3</code> or <code>XXH3_64</code>.</li>
<li><strong>Bijective TNP uniqueness check &amp; future bipartite matching:</strong> Given sorted candidate scores <code>s_1 &lt;= s_2</code> over unclaimed features on the target solid, rebinding succeeds if and only if <code>s_1 &lt;= 0.35</code> and (when <code>&gt;= 2</code> candidates exist) <code>s_1 &lt; 0.5 * max(s_2, 1e-6)</code>. Adding a <code>+0.25</code> penalty on B-Rep face, tube-wall, or sheet-flange ID disagreement ensures topological identity breaks geometric ties whenever available. Evaluating over unclaimed targets is fast and deterministic in vector order; as a future refinement for simultaneous delete-and-shift edits, computing intrinsic NNDR across all candidates followed by order-independent global bipartite assignment (such as the <a href="https://en.wikipedia.org/wiki/Hungarian_algorithm" target="_blank" rel="noopener noreferrer">Hungarian algorithm</a>) removes order sensitivity entirely.</li>
<li><strong>Schema upcasting:</strong> Every persisted timeline carries <code>schema_version</code> and passes through a pure upcaster on load so older saved shop jobs always replay cleanly in newer RotaryCAM releases without breaking historical timelines.</li>
</ol>

</details>

## Why "Boring" Infrastructure Pays Off on the Shop Floor

None of this makes a flashy 5-second demo clip. What it buys you is **trust**: you can reopen a customer weldment six months later, inspect every single SmartCAM rule and manual tweak in order, suppress an override to compare two cut paths side-by-side, and know that the G-code hitting your plasma table is bit-for-bit identical to a clean replay from the original STEP file.

## References

1. **Kripac, J. (1997).** *A mechanism for persistently naming topological entities in history-based parametric solid models.* Computer-Aided Design, 29(2), 113-122. [DOI: 10.1016/S0010-4485(96)00040-1](https://doi.org/10.1016/S0010-4485%2896%2900040-1)
2. **Marcheix, D., & Pierra, G. (2002).** *A survey of the persistent naming problem.* Proceedings of the Seventh ACM Symposium on Solid Modeling and Applications (SMA 2002), pp. 13-22. [DOI: 10.1145/566282.566288](https://doi.org/10.1145/566282.566288)
3. **Lowe, D. G. (2004).** *Distinctive Image Features from Scale-Invariant Keypoints.* International Journal of Computer Vision, 60(2), 91-110. [DOI: 10.1023/B:VISI.0000029664.99615.94](https://doi.org/10.1023/B:VISI.0000029664.99615.94)
4. **Fowler, G., Noll, L. C., & Vo, K.-P. (1991).** *Fowler-Noll-Vo (FNV-1a) Non-Cryptographic Hash Function.* [IETF Draft / Reference](https://datatracker.ietf.org/doc/html/draft-eastlake-fnv)
