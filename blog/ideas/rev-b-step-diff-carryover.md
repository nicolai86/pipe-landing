# Blog Post Ideas: B-Rep STEP Revision Diff & Surgical CAM Carry-Over (`v1.2` #2)

> **Target Audiences:** Custom weldment shops, CNC plasma/laser programmers, CAD/CAM software engineers, and job shops dealing with frequent engineering change orders (ECOs).
> **Core Engineering Narrative:** Eliminating "Rev-B rework": matching 3D B-Rep solids and cut features across CAD revisions even when face IDs renumber and assemblies rotate, carrying over every operator pierce/tab/scribe/bend override surgically, and cutting only the changed parts on the table.

---

## Post 1 (Fabricator & Shop-Floor Focus): "Rev-B Changed Two Holes. Why Did Your CAM Software Make You Re-Program All 18 Parts?"

### Hook
Every weldment shop knows the dread of an email titled "Updated STEP attached (Rev-B)." The engineer moved two bolt holes on a gusset plate and shortened one upright by 12 mm. In conventional CAM, re-importing the assembly wipes every custom pierce point, every micro-joint, every scribe label, and every bend-relief override across all 18 parts. Worse, the operator has to guess which parts actually changed so they do not burn half a sheet of plate re-cutting unchanged brackets.

### Key Points
- **What "Rev-B Safe Re-Import" actually does:** Drop the Rev-B `.step` directly into your existing session. RotaryCAM diffs the 3D geometry against Rev-A and classifies every solid as `Unchanged`, `Modified`, `Added`, or `Deleted` before touching your job.
- **Surgical CAM carry-over:** Every pierce override, micro-joint/tab, scribe callout, kerf-side override, protected edge, hardware-triage decision, and tube bend override carries over automatically onto unchanged features, while genuinely modified or newly added features get flagged for quick review.
- **3D Delta Highlighting & "Cut Delta Parts Only":** Toggle delta highlighting in the 3D Assembly view to see unchanged parts ghosted and modified/added parts lit up in amber/emerald. Then hit **Cut Delta Parts Only** in Batch Export or Shop Traveler PDF to generate a lean Rev-B delta packet without disturbing your full-assembly archive.
- **One-click Undo/Redo on the Parametric Timeline:** Because Rev-B re-import is a first-class Timeline operation (`ReimportStepRevision`), you can step back to Rev-A at any moment without losing a single byte of your original session.

### Visual / Demo Assets
- Before/after screenshot of the Rev-B Diff preview modal showing solid match confidence, feature delta counts, and carry-over checkboxes.
- 3D Assembly view with "Highlight Delta" active (unchanged solids ghosted, modified gusset in amber, added stiffener in emerald).
- Side-by-side Shop Traveler PDF header comparing full-assembly vs. "Delta Cut Packet - Rev-B Changes Only".

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Matching B-Rep Solids Across CAD Revisions When Every STEP Face ID Changes"

### Hook
Export the same SolidWorks or Fusion 360 assembly twice after editing one fillet, and almost every STEP entity ID (`#412`, `#891`) shifts. Naive name-matching breaks when engineers rename bodies or mirror subassemblies, and raw bounding-box matching fails the moment an assembly is exported in a different coordinate frame.

### Key Points
- **Pose-invariant coarse retrieval:** Combining normalized physical stock signatures (profile class, wall thickness, length, volume, surface area, inertia eigenvalues) with `SO3brep` pose-invariant embeddings to score Rev-A vs. Rev-B solid pairs modulo arbitrary 3D rigid motion.
- **Exact rigid registration with Horn's closed-form quaternion method (`horn_so3_rotation`):** Solving the 4x4 Davenport/Horn symmetric matrix in pure `libm` Rust via Jacobi eigendecomposition (WASM-clean, zero BLAS/LAPACK dependency) to recover the exact `SO(3)` rotation and translation between Rev-A and Rev-B solids.
- **2D stock-frame feature correspondence & coordinate re-projection:** Mapping flat-plate `(x, y)` and rotary `(x, theta)` feature frames (`StockFrameTransform`) so manual pierce points and protected-edge spans on a rotated or shifted Modified plate re-project cleanly onto the Rev-B contour within `0.20 mm` instead of silently drifting into the good part.
- **Content-addressed blob pinning & cold-restart replay:** Why Rev-B re-import pins both `rev_b_file_sha256` and `markings_sha256` in the session's timeline blob-GC root set, ensuring cold restarts, timeline compaction, and Undo/Redo replay deterministically without ever garbage-collecting historical revision STEP blobs.

### Visual / Demo Assets
- Diagram of the 3-stage matcher: stock + `SO3brep` descriptor gating -> Horn quaternion `SO(3)` alignment -> stock-frame 2D feature matching + manual pierce re-projection.
- Unit test trace showing a 90-degree rotated, translated Modified flat plate preserving an unchanged bolt hole's manual pierce point while flagging a resized slot as `Modified`.
