# Blog Post Ideas: Rack-Aware Stock Substitution ("Cut What's On My Rack", `v1.2` #3)

> **Target Audiences:** Custom weldment shops, CNC tube/plasma operators, mechanical engineers working across metric/imperial supply chains, and CAD/CAM engineers.
> **Core Engineering Narrative:** Swapping customer-modeled metric or out-of-stock tube profiles (`50x50x3.0 mm` HSS, `48.3x3.2 mm` EN pipe) directly onto standard local shop rack inventory (`2x2x0.120 in`, linear tube drops) with exact `libm` geodesic re-unwrapping, live plasma `d/t` physics & cut-chart rematching, and assembly fit-up warnings, without reopening SolidWorks or Fusion 360.

---

## Post 1 (Fabricator & Shop-Floor Focus): "The Customer Sent 50x50x3 mm Metric Tube. Your Rack Has 2x2x0.120 in. Stop Rebuilding Assemblies in CAD."

### Hook
Every North American fab shop hits this weekly: an overseas or metric-modeled STEP weldment lands in the inbox full of `50x50x3.0 mm` HSS or `48.3x3.2 mm` pipe. You are not ordering a special mill run when you have 14 sticks of `2x2x0.120 in` A500 sitting on Rack B-3. Editing nominal tube sizes in conventional CAM leaves stale miter corners, wrong saddle copes, broken `d/t` hole callouts, and hidden assembly interference.

### Key Points
- **Persistent Shop Tube & Bar Rack:** Track full mill sticks and linear drops right inside RotaryCAM's Drop Rack (`Tube & Bar Rack` tab) with quantities, bay locations, material, and optional `$/m` costing. Multi-session reservations keep two jobs from double-booking the last stick on the rack.
- **One-click live preview before touching the cut:** Click **Swap Stock (Rack)** on any tube or structural profile. RotaryCAM ranks your matching rack inventory by cross-section and wall delta, previews every re-unwrapped miter/cope/hole, rematches the plasma cut chart, and warns about any `MiterPartnerMismatch` (offering 1-click **"All N Matching CAD Parts"** group swap), saddle branch overhang, or through-pass interference.
- **Shop-floor traceability:** Every substituted part prints an explicit `STOCK SUBSTITUTION` callout on the BOM and Shop Traveler PDF (`CAD 50x50x3.0 mm -> Rack 2x2x0.120 in [Tag: STK-2X2-120 | Loc: Rack B-3]`), feeds rack unit cost into the Quote Calculator, and stays 100% reversible on the Parametric Timeline.

### Visual / Demo Assets
- Screenshot of the **Swap Stock (Rack)** modal showing ranked rack matches, Cut Chart & `d/t` physics diff, and color-coded fit-up warnings.
- 3D viewport showing the translucent substituted-stock envelope ghost overlaid on the original CAD mesh.
- Shop Traveler PDF snippet with the `STOCK SUBSTITUTION` callout.

---

## Post 2 (CAM / Geometry Engineer Deep Dive): "Exact Geodesic Re-Unwrapping of Miters, Cylindrical Saddles & Open Sections Without Re-Running a B-Rep Kernel"

### Hook
Why does re-unwrapping a 45-degree miter or an oblique cylindrical fishmouth onto a slightly larger HSS tube or I-beam break naive perimeter scaling? Because scaling angle `A` stretches bolt holes into ovals, distorts corner-fillet tangencies, shifts miter tips into negative `X`, and fails catastrophically on open sections (`AngleIron`, `Channel`, `IBeam`).

### Key Points
- **Zero-drift `PreSubstitutionFeatureBaseline` anchoring:** Capturing the exact pre-substitution `(raw_path, inner_raw_path, sub_paths, original_saddle_header_od)` snapshot on the first swap means repeated swaps (`A -> B -> C`) and `Revert` always re-unwrap from the original baseline (preserving prior `ScalePart` or `ApplyTubeOverlay` ops with zero cumulative chord drift).
- **Exact `libm` planar miter & quadratic saddle solvers:** Fitting 3D miter planes via OLS (`solve_3x3`) and re-evaluating onto `HssGeodesicProfile` with 8 corner-tangency knots + depth-6 adaptive bisection (`<= 0.01 mm` RMS), plus closed-form quadratic cylindrical saddle re-intersection with coupled assembly header OD and discriminant clamping (`D < 0 -> 0.0`, zero `NaN`, exact perpendicular overhang mm).
- **True-size hole preservation & open-profile wall containment:** Anchoring flat-face and corner-fillet holes by millimeter surface arc-length (`10.00 +/- 0.01 mm` stays `10.00 mm`, never scaled by `OD_new/OD_old`) and verifying open-profile leg/flange/web containment via `ProfileCrossSectionGeometry::is_point_on_physical_open_profile_wall`.
- **Axial extrema normalization & bit-identical legacy hashes:** Normalizing sever extrema `[min_x, max_x] -> [0, new_length]` only when sever ends move (so hole-only bars preserve their true length) and hashing `"SUB1"` conditionally in `compute_timeline_state_hash` so non-substituted sessions keep 100% bit-identical hashes.
