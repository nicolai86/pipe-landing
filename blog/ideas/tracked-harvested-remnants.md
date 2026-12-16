# Blog Post Ideas: Closed-Loop Tracked Remnants (`tracked-harvested-remnants`)

Target audience: CNC plasma fabricators, shop owners drowning in mystery offcuts, and CAM engineers interested in closed-loop nesting, plasma sequencing, and zero-dependency print-to-scan shop workflows.

---

## Post 1: "The $4,000 Drop Rack Problem: Why Every Plasma Shop Re-Buys Steel It Already Owns"
- **Angle (Shop-Floor / Business):** Most fab shops have a vertical drop rack packed with 1/4", 3/8", and 1/2" drops that operators walk right past because nobody knows the exact grade, thickness, or whether a part will fit without dragging a tape measure out.
- **Technical Hook:** Closing the loop directly at the plasma table: when RotaryCAM plans a guillotine crop cut, it automatically computes the exact surviving remnant polygon(s), scribes a deterministic corner-tucked tag (`REM-XXXXXX-S1A` + `MS 6.35MM 938X1219` + a 12 mm corner datum L-tick), prints a **18x18 mm vector QR putaway card** on the Shop Traveler PDF, and registers the exact concave drop in a persistent local SQLite Drop Rack.
- **Payoff:** Scan the QR on the traveler (or pick from the Drop Rack) next week -> RotaryCAM opens `/?remnant_id=REM-...`, translates the drop cleanly to `(0, 0)` table stops, preserves any pre-cut interior voids, and nests your next rush job directly onto the offcut.

---

## Post 2: "Splice-at-Head: Why Scribing a Remnant After the Guillotine Cut Ruins the Drop"
- **Angle (Plasma Physics & CAM Sequencing):** Naively appending remnant ID scribing to the end of a sheet program causes three subtle shop-floor disasters:
  1. **Grounded Sheet Loss:** Once the guillotine sever cut finishes, the drop can shift 1-3 mm on the slats or lose reliable work-clamp ground return if it's sitting on slag-coated slats.
  2. **Duplicate Tool Swaps:** On EasyScribe / pneumatic scribe setups, scribing parts at the start and remnants at the end forces a second `M0` tool-change pause per sheet.
  3. **Plate Skew Parity:** If the operator probed a skewed plate (`G68` or `BakedXY`), the remnant stencil and corner datum L-tick must pass through the exact same coordinate frame as the parts.
- **How We Solved It:** Synthesizing `ScribeOrigin::RemnantTag` strokes immediately after guillotine planning and **splicing them at the head of `piece_groups[0]`** (grouped with existing `Mark` features before `PlasmaMark`), strictly BEFORE all through-cuts, guillotine severs, and tip-up avoidance. One `M0` swap, 100% grounded intact plate, and automatic `G68`/`BakedXY` parity — even on 1-part sheets.

---

## Post 3: "Permanent Voids vs. Transient Clamps: The Geometry Bug That Breaks Remnant Reuse"
- **Angle (Computational Geometry for CAM):** A sheet in Pack Mode has two completely different kinds of keep-out zones:
  - **Permanent `PreCutVoid`s** (holes or pockets already burned out of the steel — they travel with the drop forever).
  - **Transient `FixtureClampKeepOut`s** (magnetic squares or hold-down clamps sitting on today's sheet — they vanish the moment you lift the drop onto the rack).
- **The Trap:** If your CAM kernel lumps both into a single "keepouts" list, you either subtract clamps out of the remnant steel forever (throwing away good corner area) or forget to avoid clamps when placing the remnant stencil (crashing the torch shield into a clamp!).
- **The Clean Model:** Boolean-subtract `PreCutVoid`s into the drop's `voids_mm`, keep `clamp_keepouts_mm` in a separate column (inflated by the torch shield radius during stencil placement and hatched amber/red `CLAMP` on the Traveler PDF, but stripped on `ApplyRemnantToPack`), and translate `(minX, minY) -> (0, 0)` on reload so the drop aligns cleanly against physical table stops.

---

## Post 4: "Zero-Dependency Vector QR Codes in Pure Go PDFs (ISO/IEC 18004 in 550 Lines)"
- **Angle (Systems Engineering):** Why we wrote a 550-line pure-Go ISO/IEC 18004 Version 1-4 (Byte mode, Level M) QR encoder with GF(256) Reed-Solomon error correction and 8-mask penalty scoring instead of embedding raster PNGs into Shop Traveler PDFs.
- **Why It Matters on the Shop Floor:** Vector filled rectangles scale crisply on cheap thermal label printers and dusty shop laser printers at 18x18 mm with a strict 4-module quiet zone, add < 2 KB to the PDF, require zero external image libraries or CGO, and encode a local-first `/?remnant_id=<tag_code>` deep-link that works completely offline on the shop floor.

---

## Post 5: "Closing the Quoting Loop (#53): Crediting Reusable Drops in Real-Time Job Quotes"
- **Angle (Fabrication Economics):** Traditional sheet-metal quoting charges the customer for the entire 4x8 sheet (losing bids) or guesses a flat scrap percentage (losing margin). By feeding exact harvested guillotine drop areas straight into the BOM aggregator (`ReusableRemnantWeightKg`), estimators can credit only verified, rack-worthy drops (`>= 150x150 mm`) while automatically charging for true skeleton waste.
