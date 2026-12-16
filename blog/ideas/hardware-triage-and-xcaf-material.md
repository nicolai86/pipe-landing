# Blog Post Ideas — Zero-Cleanup Assembly Hardware Triage & XCAF Multi-Material STEP Routing (`v1.1` #3)

> **Audience:** CNC plasma & laser fabricators, estimators, and CAD/CAM kernel engineers (OpenCASCADE / STEP AP214/AP242).  
> **Tone:** Candid, first-principles shop-floor & CAD-kernel engineering (open technical storytelling without open-sourcing code).

---

## Idea 1: "The 1,000 kg/m³ Water Trap: Why Reading Materials Out of STEP Files Is Harder Than It Looks"
- **Hook:** Customers export a 40-part steel weldment from SolidWorks with 304 stainless chutes, 6061-T6 aluminum covers, and UHMW wear pads. You turn on OpenCASCADE's material reader—and suddenly half the steel weldment gets quarantined as plastic!
- **Technical Deep-Dive Angles:**
  - **`SetPropsMode` vs. `SetMatMode`:** Why `STEPCAFControl_Reader::SetPropsMode(true)` only reads geometric validation properties (volume/centroid), whereas reading actual `XCAFDoc_MaterialTool` entries requires `SetMatMode(true)` + hierarchical `TDF_Label` traversal (`sub-shape -> instance -> prototype -> parent assembly`).
  - **The SolidWorks `1.0 g/cm³` Placeholder Trap:** Whenever a designer forgets to assign a material in SolidWorks, it exports `1.0 g/cm³` (`1000 kg/m³` — water!), which sits right between UHMW (`940`) and Nylon (`1150`). Treating `995–1005 kg/m³` with empty/generic names as `Unassigned` prevents steel weldments from being misclassified as plastic hardware.
  - **Imperial `0.284 lb/in³` & FEA `7.85e-6 kg/mm³` Unit Traps:** Why unitless density heuristics must be bounded strictly to `0.5 <= d <= 25.0` (g/cm³) and why density alone can never separate bendable `5052-H32` (`2680`) from crack-prone `6061-T6` (`2700`), requiring `MaterialConfidence::DensityFamilyOnly` yellow grade-confirmation warnings in the press-brake guard.
- **Takeaway for CAD/CAM Engineers:** Real-world STEP files are messy—defensive unit parsing and explicit confidence tiers beat naive density thresholds every time.

---

## Idea 2: "Stop Deleting Bolts Before Uploading STEP Assemblies: Evidence-Based Hardware Quarantine"
- **Hook:** Every fabrication shop has the same annoying ritual: open the customer's STEP weldment in SolidWorks, manually suppress 60 hex bolts, 4 casters, and 2 weld-on bungs, re-export a "clean" STEP, and hope you didn't delete a real gusset.
- **Technical Deep-Dive Angles:**
  - **Keep Hardware in the Assembly Graph (Don't Filter at Ingestion):** Why keeping `ReferenceHardware` inside the assembly graph lets RotaryCAM automatically scribe alignment witness marks (`HW1: WELD_BUNG_1IN`) onto the mating steel tube while disqualifying hardware-incident joints from Tab-and-Slot and Tube Origami.
  - **Two Plasma Scribing Traps We Caught:** (1) Why suppressing `ThroughPass` bolt shanks isn't enough—the underside of hex bolt heads and flat washers creates planar `WallToWall` contacts that would scribe `"HW1: HEX_BOLT"` around every bolt hole unless `HardwareKind::Fastener` is suppressed; (2) Why concentric weld-on bungs seated over laser-cut holes must suppress `ScribeTarget::Center` pecks so the torch never fires into empty air or slats, emitting perimeter alignment ticks only.
  - **Protecting Short Pipe Collars & Custom Gussets:** Splitting `Definite` vs `SuspectedOOD` quarantine, honoring fabrication nouns (`HINGE_GUSSET`, `CASTER_MOUNT_PLATE`), and providing a two-step promote recovery (hollow-cylinder rotary fit -> planar flat-plate projection) with 1-click single or bulk cluster promotion (`Promote All in HW1 (12×)`).
- **Takeaway for Fabricators:** Drop the full customer assembly straight in—bolts turn into ghosted 3D context and deduplicated BOM hardware rows with persistent `HW#` traveler tags, while mild steel, stainless, and aluminum auto-route to separate cut charts and nests.

---

## Idea 3: "Why B-Rep GNNs Confuse Left-Hand & Right-Hand Weld Hinges (and How to Cluster Hardware Safely)"
- **Hook:** You have 12 identical `M12x1.75` bolts, 4 `M12x1.25` fine-thread bolts, and a mirrored pair of left-hand / right-hand weld-on hinges. A pure neural embedding (`cosine > 0.985`) merges all of them into one wrong purchase line.
- **Technical Deep-Dive Angles:**
  - **Reflection Invariance & Unmodeled Threads:** Why $SE(3)$-invariant B-Rep GNN embeddings (`mean_pool_embedding[256]`) plus OBB/volume are blind to mirror reflections ($O(3)$) and cosmetic thread pitch—so normalized XCAF product names and signed chirality (`TopLoc_Location` `det < 0` + signed 3rd central moment) must act as hard cluster split keys *ahead* of B-Rep/FOVNet similarity.
  - **Stopping 80 Modeled-Thread Bolts From Freezing WebGL:** Complexity-gated coarse OCCT tessellation (`> 250` faces with helical/toroidal threads) paired with `THREE.InstancedMesh` rendering and `instanceId -> solid_id` picking keeps 3D assembly view at 60 FPS without degrading triangles on promoted cuttable parts.
  - **Non-Clobbering Hardware BOMs:** Using deterministic `ClusterSignature` keys + dirty-field preservation (`UnitPrice`, `VendorSKU`, `Notes`, `Dismissed` tombstones) so estimator pricing survives promote/demote edits and CAD reloads.
- **Takeaway for CAM Systems Engineers:** Deterministic geometric invariants + persistent cluster signatures turn "AI-assisted triage" into rock-solid shop-floor quoting and travelers.
