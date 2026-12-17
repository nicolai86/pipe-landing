# Blog Post Idea: Native DSTV (`.nc1`) Structural Steel Import Without STEP Round-Trips

## Target Audience
Structural steel fabricators, detailers using Tekla Structures, SDS2, or Advance Steel, and small-to-midsize shops running 4-axis beamline or rotary plasma cutters on W-beams, C-channels, angles, and rectangular HSS.

## Core Hook
Structural detailers already output `.nc1` (DSTV) files for every beam, channel, and angle in a building, yet most desktop plasma CAM tools force shops to re-export bloated 3D STEP assemblies just to cut a coped W12x26 beam. RotaryCAM `v1.2` reads `.nc1` directly in pure Rust and generates both the 3D verification mesh and 4-axis Beamline Emulation G-code in milliseconds.

## Key Technical & Shop-Floor Highlights
- **Pure-Rust DSTV Parser & 5-Profile Beamline Mapping:** Parses `ST` headers and `AK`/`IK`/`BO`/`SI` face blocks across `I` (W-beams), `U` (C-channels), `L` (angles), `M` (HSS tubes), and `R` (round pipe) with right-handed `det = +1` coordinate transforms, automatic I-beam flange-shadow clipping, and `d <= 0` pop-mark guards.
- **Zero-OCCT Instant 3D Meshing:** Builds clean `RCM1` 3D meshes directly from DSTV profiles and contours so multi-file steel batches preview instantly in the browser without waiting on heavy CAD kernel tessellation.
- **Quantity & Scribe Fidelity:** Automatically seeds stick nesting quantities from the DSTV `ST` header, preserves `SI` piece-mark scribes with mirror-lock protection on flat nests, and carries piece IDs straight into the BOM and Shop Traveler PDF.
- **One-Click Sample Verification:** Fabricators can test the pipeline immediately using the bundled `W12x26 Coped Beam` Quick Fixture right on the home screen.

## Suggested Title Angles
1. *Stop Converting Tekla `.nc1` Files to STEP Just to Cut a Coped Beam*
2. *From Tekla & SDS2 `.nc1` Straight to 4-Axis Plasma Beamline G-Code*
3. *How We Built a Pure-Rust DSTV (`.nc1`) Parser and Instant 3D Mesher for Structural Steel Shops*
