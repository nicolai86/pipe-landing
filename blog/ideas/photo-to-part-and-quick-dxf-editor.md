# Offline Photo-to-Part Reverse Engineering and Quick DXF Hole Editing for Plasma and Fiber Laser

**Status:** Implemented (v1.8 #1)
**Audience:** Welder-fabricators, CNC table operators, and CAM engineers
**Process scope:** Strictly Plasma and Fiber Laser (100% offline/local-first; zero cloud APIs, waterjet, oxy-fuel, or milling)

## Hook / Angle

A customer walks into the shop with a rusted gusset, broken flange, or worn-out mounting bracket and asks for six duplicates by afternoon. Measuring every radius with calipers and redrawing it in CAD eats 45 minutes before the torch even fires, and naive smartphone "photo-to-DXF" apps silently ruin thick-plate parts through perspective foreshortening, jagged eroded outlines, and elliptical bolt holes. RotaryCAM v1.8 solves walk-up reverse engineering and last-minute hole edits directly on the shop floor using local sub-pixel vision, grazing-rim de-parallax geometry, and plasma-aware hole guardrails.

## Outline

### 1. Raw Un-Eroded `phi_phys` Extraction, Rust Rescue, and Two-Pass Sub-Rectification
- Extract closed outer and interior contours directly from the raw un-eroded signed-distance/probability field `phi_phys` with simplification tolerance:
  $$\varepsilon = \min(0.12\text{ mm},\; 0.35\,\Delta x_{\text{px}})$$
  Never route part silhouettes through eroded remnant islands or coarse `0.5 mm` scrap polygons that chew away bolt-hole roundness and tight corner fillets.
- Run `infer_photo_part_polarity` across both light-on-dark and dark-on-light backgrounds with bidirectional CIELab rust and mill-scale chroma rescue (`a*`/`b*` Mahalanobis band).
- Fail closed with `LowContrastBackgroundUseLightMat` whenever foreground-background contrast drops below threshold, instead of emitting hallucinated edges that waste plate.
- Use two-pass tight-ROI sub-rectification:
  1. Pass 1 detects ArUco fiducial markers and computes a coarse homography to bound the part ROI.
  2. Pass 2 warps strictly the tight part ROI at up to `6.0 px/mm` (capped at `4096 px` native and `2048 px` WASM).
- Reject sub-Nyquist sensor speckle while preserving real bolt holes using a physical void floor:
  $$A_{\text{void,min}} = \max\!\left(9\,\Delta x_{\text{px}}^2,\; \frac{\pi}{4}(1.5\text{ mm})^2\right)$$

### 2. Camera Pose Provenance Gate and Fail-Closed Caliper Override
- Show the exact geometry failure on thick plate (`t > 3.0 mm`): from a camera held `600 mm` above the mat, the top face of a `12 mm` plate sits 2% closer to the lens than the mat plane underneath, inflating a `200 mm` flange by `4 mm` if uncorrected.
- Enforce a mandatory provenance gate for `t > 3.0 mm` requiring at least one verified source:
  1. Calibrated `CameraIntrinsicProfile` (principal point, focal length, lens distortion),
  2. Local EXIF focal length plus sensor pitch, or
  3. `FiducialZPlane::OnPlateTop` (fiducial target resting flush on the top face of the plate).
- When none of the three exist on plate thicker than `3.0 mm`, block trace commit until the operator supplies a measured caliper reference scale strictly bounded to `[0.85, 1.15]`. This covers realistic uncalibrated lens error while immediately rejecting fat-finger `10x` or mm-vs-inch typos.

### 3. Grazing-Rim De-Parallax and Transverse-Arc Circle Recovery
- Execute piecewise silhouette de-parallax (`deparallax_silhouette_ring`) around camera nadir $C_{xy}$ before any circle or biarc fitting.
- Assign each boundary vertex $p_i$ (radial vector $r_i = p_i - C_{xy}$, outward normal $n_{\text{out},i}$) a smooth occlusion weight $w_i = \operatorname{smoothstep}(\hat{r}_i \cdot n_{\text{out},i})$, shifting only camera-facing top-rim segments inward by:
  $$\Delta r_i = w_i \cdot t \cdot \frac{\|r_i\|}{H_{\text{cam}}}$$
  Rear-facing mat-plane contact edges remain anchored in place.
- Recover accurate thick-plate bolt holes under sidewall occlusion: whenever $t \tan\theta \ge 0.45\,D_{\text{app}}$, full-ring fitting turns elliptical because the camera sees the top rim on one side and the bottom rim on the other.
- Automatically switch to a transverse-arc Taubin circle fit (`fit_circle_taubin_2d`) using only the two un-occluded arcs perpendicular to $\hat{r}_{\text{center}}$ ($|\hat{r}_{\text{center}} \cdot n_i| \le 0.35$).
- Snap rectified rings within `0.25 mm` RMS to exact True-Hole circles and fit smooth non-circular profiles with `solve_goessner_biarc` in deterministic, WASM-safe `rotary-geom-core`.

### 4. Quick In-CAM DXF Hole Editor with Plasma and Press-Brake Guardrails
- Let operators click-to-resize circular bolt holes or drop 2 to 4 symmetric mounting holes directly on the CAM canvas without a CAD round-trip.
- Enforce the pierceability floor $D \ge k + 0.5\text{ mm}$ (kerf $k$) on every resized or newly added hole, blocking sub-kerf edits with structured diagnostics before G-code generation.
- Provide one-click `CenterSpot` dimple conversion whenever a plasma hole violates $D < \max(1.2\,t,\; 2.5\,k)$, emitting a center-mark pierce or etch dimple while preserving nominal hole center and diameter metadata for downstream drill/tap callouts.
- Render live `BendCorridor` pull-zone overlays (`[-0.5*BA - 2t, +0.5*BA + 2t]`) during drag and resize so operators immediately see if a hole edit enters a press-brake distortion zone.

### 5. Deterministic TNP Identity, Runtime IR Invariants, and Verification
- Preserve Topological Naming Protocol (TNP) references during in-place hole resizes and assign deterministic `fnv1a_128` IDs to newly added holes and slots so lead-ins, kerf rules, and nested references remain stable.
- Trigger `invalidate_pack_layout()` on every committed edit, refresh bend-guard warnings, and record frozen Parametric Timeline ops (`#92` `ApplyPhotoToPartVectorization`, `#93` `ApplyQuickDxfHoleEdit`) for deterministic Undo/Redo and offline replay.
- Audit every photo trace and hole edit via WASM-safe runtime IR invariants (`INV_V18_PHOTO_CALIPER_SCALE_OUT_OF_RANGE`, `INV_V18_QUICK_HOLE_EDGE_CLEARANCE`, `INV_V18_QUICK_HOLE_BEND_HAZ_VIOLATION`) and sweep thick-plate synthetic renders (`t = 1..25 mm`) in fuzz oracle `w93_photo_to_part_and_hole_editor.py`.
- Expose shop-floor defaults behind `⋮` User Preferences (`proto` tags `386..=394`, including `default_photo_trace_target_px_per_mm = 6.0`, `default_photo_trace_contour_eps_mm = 0.12`, and `default_dxf_editor_plasma_spot_ratio_t = 1.2`) with full `rotarycam-mcp` parity (`trace_photo_to_part`, `apply_photo_caliper_scale`, `edit_dxf_hole_feature`, `convert_hole_to_center_spot`).

## Key Shop-Floor Takeaways
- Place the calibration target flush on top of thick plate (`FiducialZPlane::OnPlateTop`) whenever possible, or keep a digital caliper handy to verify scale within `[0.85, 1.15]` on plates thicker than `3.0 mm`.
- Photograph rusted or mill-scale brackets on a clean, high-contrast light mat so bidirectional CIELab rust rescue locks onto the true silhouette on the first shot.
- Convert undersized plasma bolt holes (`D < max(1.2*t, 2.5*k)`) to `CenterSpot` dimples in one click instead of fighting excessive taper and dross on small holes.
- Watch the live `BendCorridor` overlay when nudging mounting holes on bent brackets so bolt circles stay clear of V-die pull zones.
