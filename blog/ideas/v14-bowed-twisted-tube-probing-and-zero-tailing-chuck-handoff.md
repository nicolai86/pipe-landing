# Blog Idea: Cutting Bowed, Twisted Tube Dead-Square and Ending 200 mm Tail Scrap with Zero-Tailing Chuck Handoff

- **Status:** Draft Outline (`v1.4` #3)
- **Slug:** `v14-bowed-twisted-tube-probing-and-zero-tailing-chuck-handoff`
- **Target Audience:** Tube and pipe fabricators, structural steel shops, and OEMs running 2-chuck, 3-chuck, or 4-chuck rotary plasma and fiber laser cutters.
- **Core Theme:** Mill-run 20 to 24 ft sticks are never truly straight, and legacy 2-chuck machines throw away 150 to 250 mm of expensive tubing on every stick. Probe once, warp the entire 4-axis toolpath mathematically, and hand off from push to pull without dropping a part or wasting a drop end.

---

## Working Titles (Zero Em-Dashes)

1. **Straight Cuts on Crooked Steel: C2 Bow-and-Twist Probing and Zero-Tailing Chuck Handoff**
2. **Stop Scrapping 8 Inches per Stick: 3- and 4-Chuck Push-to-Pull Handoff in RotaryCAM**
3. **Why Naive Y/Z Offsets Fail on 24 ft Pipe (and How Normalized Quadratic Warp Fixes It)**

---

## Opening Hook

Pull a fresh 24 ft bundle of HSS or schedule 40 pipe off the rack and drop it in the rotary chuck. By the time the head travels 15 feet down the stick, gravity sag and mill bow put the centerline 4 to 8 mm off nominal, and rolling twist rotates square corners by a degree or two. Cope joints open up on one side, bolt holes miss their mates, and your welder spends 20 minutes filling gaps with MIG wire.

At the same time, standard 2-chuck rotary tables strand 120 to 250 mm of steel inside the jaws on every single stick. Multiply that across a 40-stick frame order and you just threw an entire bar into the scrap bin.

`v1.4` #3 solves both problems inside the same deterministic kinematics and sequencing pipeline.

---

## Section Outline

### 1. Unified C2 Quadratic-Bow + Linear-Twist Stick Model
- Why naive axial polynomials blow up numerically on 6,000 to 7,300 mm sticks, and how normalized axial coordinates $u(X) = (X - X_{\text{ref}}) / L_{\text{span}} \in [0, 1]$ keep the 3x3 least-squares fit rock-solid ($\kappa < 25$).
- One probe station contract (`X`, `dY`, `dZ`, `dA`) supports both plasma ohmic touch-offs and 4- or 5-point capacitive tube-laser centering:
  - 1 station: constant centerline offset.
  - 2 stations: linear skew and twist.
  - 3 to 5 stations: weighted ordinary least squares quadratic bow plus linear twist.
- Hard safety clamps prevent bad probe data from crashing the torch: `|dY|, |dZ| <= 25.0 mm`, `|dA| <= 15.0 deg`, slope `<= 0.05 rad`.

### 2. Exact Forward/Inverse Kinematics and Anti-Strip Guards
- Applied in canonical rotary coordinates before axis remapping and motor inversion, with a closed-form inverse accurate to `< 1e-12 mm` (no iterative drift).
- Sagittal subdivision breaks up long axial runs automatically so curved bow never turns into faceted chords.
- `VelocityProfiler` feeds the exact warped `(dY', dZ', dA')` deltas into `G93` inverse-time feedrates so true surface speed stays constant along bowed pipe.
- Three compiler traps caught early:
  - Disabling concentric `Y`/`Z` stripping whenever bow is non-zero.
  - Suppressing planar `G17`/`G18` arc hints under quadratic bow so controllers never fight a curved axis.
  - Writing `TUBE_WARP=...` into `ROTARYCAM SIM:` so the backplot and fuzz oracle (`w69`) verify fidelity against the un-warped CAD geometry.

### 3. Push-to-Pull Zero-Tailing State Machine (3- and 4-Chuck)
- Legacy `TwoChuckStandard` stops well short of the rear jaws (120 to 250 mm scrap).
- `ThreeChuckZeroTailing` (0 to 15 mm scrap) and `FourChuckHeavy` (0 to 40 mm scrap) split each stick into three deterministic phases:
  1. **Phase 1 (Push):** Cut every push-reachable feature while holding the final tail attached.
  2. **Atomic `ChuckHandoff`:** Retract to safe Z with torch/beam OFF and `G94` active, engage front chuck `C_F` with A-encoder sync, release rear chuck `C_R`, open center steady if needed, and pull-index.
  3. **Phase 2 (Pull):** Flip the CoG sever order relative to the active front chuck `C_F` and finish the last tail parts cleanly.
- New Lua hook #15 (`on_chuck_handoff(ctx)`) lets OEMs emit native PLC handshakes (`M64`/`M65` + encoder sync) while giving all 19 plasma and 7 laser posts a safe deterministic fallback (`M0` or `M64`/`M65` + dwell).

### 4. Shop-Floor Controls, 3D Overlays, Preferences, and Safety Verification
- Quick popover inside the Pack bar and `#rotary-production-details` with 2 to 5 probe stations, European comma-decimal parsing (`2,5`, `-1,5`, `1,25`), and live Max Bow, Total Twist, RMS, and Tail-Scrap pills (`180 mm -> 10 mm`).
- Standalone 3D overlays show probe station rings, displacement arrows, an exaggerated bowed centerline, and the translucent chuck handoff collar without bloating core simulator code.
- Eight persistent `⋮` shop preferences (proto tags `197..=204`) save default warp mode, sensor kind, station count, bow/twist warning thresholds, chuck architecture, minimum tail scrap, and handoff IO mode across sessions.
- Automatic runtime IR invariants (`invariants_v14_probing.rs`) plus fuzz oracle `w69` continuously guard against NaN/Inf, out-of-bounds warps, silent concentric stripping, `G93` feedrate spikes, torch-ON handoffs, and unclamped stock drops.

---

## Proof Points & Assets to Capture for the Final Post

- Side-by-side 3D simulator capture showing nominal straight pipe vs. exaggerated bowed/twisted centerline overlay with probe station rings.
- Before/after `.nc` diff showing `Y`, `Z`, and `A` warp compensation baked into G-code with `TUBE_WARP=` header.
- 3-chuck zero-tailing stick layout diagram showing `Phase 1 Push -> ChuckHandoff -> Phase 2 Pull` and tail scrap dropping from `180 mm` to `10 mm`.
- Screenshot of the `#rotary-production-details` popover with comma-decimal inputs and `⋮` preference defaults menu.
- Verification callout referencing `w69_tube_probing_and_handoff.py` and the Playwright behavioral E2E spec (`pipe-web/e2e/bowed-twisted-tube-probing.spec.mjs`).

---

## Call to Action

Link to the tube probing and 3-/4-chuck handoff setup guide and invite Pro Shop / OEM users to test warp fitting with a 3-station dry run before committing to production zero-tailing runs.
