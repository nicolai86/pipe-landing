# Blog Idea: Unattended Watch-Folder "Shop Recipes", Geometric BOM Gates, and Tamper-Evident MTR Traceability

> **Target Release:** RotaryCAM `v1.4` (#4)  
> **Audience:** Custom fab shop owners, lead CAM programmers, and CWB/AWS/ASME welding inspectors  
> **Tone:** Practical, shop-floor direct, zero buzzwords, zero em-dashes  

## Core Hook

Most fab shops lose hours repeating the exact same setup clicks every time an engineer drops a fresh STEP or DXF into the network share: map layers, pick the cut chart, check the BOM spreadsheet, pull drops from the rack, export G-code, and chase down which Mill Test Report (MTR) PDF belongs to which heat lot. Worse, a silent material fallback (cutting Copper with Mild Steel plasma settings) or a bad bare-decimal BOM thickness (`0.120` read as mm instead of inches) can scrap a plate before anyone notices.

RotaryCAM `v1.4` closes that loop with three tightly coupled pieces: NAS/SMB-safe headless watch-folder recipes, a fail-closed geometric BOM feasibility gate, and Ed25519-signed MTR traceability archives with IDTA AAS v3.2 digital-thread sidecars.

## Proposed Structure

### 1. Why File Watchers Break on Real Shop-Floor NAS Shares
- Explain why OS kernel watchers (`fsnotify` / `inotify`) miss or double-fire partial saves over SMB, CIFS, and NFS mounts.
- Show how pure-Go `os.ReadDir` + `os.Stat` polling waits until a file is non-empty, unchanged across at least two consecutive ticks spanning `debounce_ms`, and readable for SHA-256 hashing without OS lock errors.
- Temp and browser lock files (`.*`, `~$*`, `*.tmp`, `*.part`, `*.crdownload`) are ignored automatically, while matching `<stem>.bom.csv` and `<stem>.mtr.json` sidecars ride along into the same job.
- Crash-safe SQLite leases (60s lease, 15s renewal, startup stale-lease recovery) and idempotent `(recipe_id, source_sha256)` deduplication prevent duplicate runs after a power flicker.

### 2. The Yellow-Warning Review Gate
- Operators save any repeatable sequence of DXF heal, Smart CAM, remnant-first nesting, and export steps as a declarative `ShopRecipe`.
- Clean jobs export atomically via `.tmp` + `os.Rename`.
- Any yellow warning, feasibility blocker, or IR invariant error pauses the job in `paused_review` with zero exported G-code files until a human inspects it in Studio and explicitly hits Resume.

### 3. Fail-Closed Geometric BOM Matching (No More Silent Fallbacks)
- Real shop CSVs mix gauges and standards: BWG for mechanical DOM tubing, GSG for galvanized sheet, ASME B36.10M/B36.19M NPS (`1/8"` to `12"`), and AISC rolled shapes (`C6x8.2`, `W8x18`) whose trailing number is pounds per foot, not wall thickness.
- Walk through concrete catches:
  - Bare decimals like `0.120` get flagged `ambiguous` and routed to `skip` (never misclassified as non-CAD hardware).
  - Outer-dimension deltas over 5% trigger a hard veto.
  - Relative-dominant thickness tolerances (`max(0.15 mm, 10% of nominal)`) match ASTM mill bounds.
  - Many-to-one solid collisions are caught before quantities get overwritten.
- Explain the shared process-aware material normalizer: `4130`, `AR400`, and `G90` map cleanly to Mild Steel on plasma, while `Copper` and `Brass` are explicitly rejected on plasma instead of silently falling back to Mild Steel charts. On fiber and CO2 laser, Copper, Brass, and Galvanized stay distinct.

### 4. End-to-End Heat-ID Inheritance and Signed MTR Dossiers
- Every uploaded Mill Test Report PDF lands in a content-addressed vault (`<DataDir>/mtr_blobs/<sha256>.pdf`) validated by `%PDF-` header and capped at 25 MiB, with barcode-wedge lookup stripping spaces and hyphens.
- Per-sheet `sheet_index -> reserved_remnant_id` lineage fixes the old single-parent assumption so multi-sheet nests and 1D tube racks both inherit the exact heat lot, mill cert ref, and MTR document ID across generations (capped at depth 16 with cycle guards).
- Under `schema_version: "1.1"`, archives are built in three acyclic stages:
  1. Compile G-code, embed original MTR PDFs verbatim under `02_MTR_CERTIFICATES/`, render the pure-Go `00_MTR_TRACEABILITY_DOSSIER.pdf` (`CWB W47.1`, `AWS D1.1`, or `ASME Sec. IX`) with vector QR and DataMatrix ECC200 barcodes, and emit `01_AAS_ENVIRONMENT.json` (IDTA v3.2).
  2. Hash every G-code and auxiliary file into `00_MANIFEST.json`.
  3. Sign `sha256(00_MANIFEST.json)` with a local Ed25519 key (`0600` perms) into `00_MANIFEST.json.sig`.
- Finish with the offline verifier rejecting even a single flipped byte in any G-code file, MTR PDF, AAS sidecar, or manifest.

## Concrete Visuals to Capture Later
- Diagram of the 3-stage acyclic signed archive pipeline (`Stage 1 -> Stage 2 -> Stage 3`).
- Screenshot of a `ShopRecipe` watch queue pausing a Copper-on-plasma drop at `paused_review`.
- Close-up crop of `00_MTR_TRACEABILITY_DOSSIER.pdf` showing the `CWB W47.1` / `AWS D1.1` header, vector QR, DataMatrix ECC200, and lineage table.

## SEO / Discovery Keywords
- CNC plasma watch folder automation
- BOM CSV BWG GSG ASME pipe matching
- mill test report MTR traceability software fabrication
- CWB W47.1 AWS D1.1 ASME Sec IX cut list documentation
- Ed25519 signed G-code archive AAS v3.2
