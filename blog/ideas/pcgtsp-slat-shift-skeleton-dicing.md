# Blog Post Ideas: Joint PCGTSP Cut-Sequencing, Post-Nest Slat Shift & Automated Skeleton Dicing (`v1.1` #5)

Target audience: **CNC plasma fabricators, shop owners, and CAM/geometry engineers.**  
Tone: Concrete physics, exact equations, real failure modes on heavy steel plate, and zero source-code dumps.

---

## Post 1 (Shop-Floor / Fabricator Angle): "Stop Welding Parts to Your Slats: The Math of Shifting a Finished Nest by 12 Millimeters"

### Hook
Most nesting software stops the moment parts fit tightly on a 4×8 sheet. Then you hit Cycle Start, and half your small bolt holes pierce dead-center on top of a 1/8" steel slat bar — blowing molten slag straight back into your shield cap and welding thin parts to the bed.

### Core Technical Beats
1. **Why naive local search fails on slat grids:** Counting pierces-on-slat as a function of shift $\Delta$ is a discontinuous step function. Continuous optimizers (Nelder-Mead, Powell) stall on flat plateaus.
2. **Exact 1D $O(M \log M)$ critical-interval sweep:** For axis-aligned slats, every pierce and cut segment enters and exits a slat band at exact shift values. Sweeping those sorted events finds the mathematically global optimum in microseconds — no grid search, no missed valleys.
3. **Zero-DOF pierce weighting:** Why shifting the whole sheet to save a pierce on a large 12" bracket is wasteful (the lead-in optimizer can slide that pierce 8 mm along the perimeter for free!), whereas a 1/2" bolt hole ($D \le 2.5t$) has zero degrees of freedom and *must* drive the sheet shift.
4. **The Plate-Skew trap (`PreserveController` vs `BakedXY`):** When a crooked plate is rotated via 2-point probing, table slats rotate in sheet-local space ($\theta_{\text{eff}} = \theta_{\text{slat}} - \theta_{\text{skew}}$, projecting $\mathbf{p}_1$ onto the *machine-frame* slat normal) — and why shifting a sheet doesn't double-shift $\phi_{\text{eff}}$ when passing slat bands downstream to the lead-in optimizer.

---

## Post 2 (CAM & Algorithms Angle): "Joint Pierce-Entry + Cut-Sequence Optimization (PCGTSP) Under a 250 ms WASM Budget"

### Hook
Traditional plasma CAM runs cut-sequencing and lead-in placement as two blind, disconnected passes. First it orders contours by nearest centroid; then it picks a fixed lead-in per contour. The result: extra rapid travel, heat-warped thin sheet, and lead-ins that step right back onto the slat bars you just shifted away from.

### Core Technical Beats
1. **Why 2-opt blows up physical-time thermal Simulated Annealing:** Under conductive cooling $\exp(-(t_j - t_i)/\tau_{\text{cool}})$ (`MildSteel` 1.6 s/mm, `StainlessSteel` 4.0 s/mm, `Aluminum` 0.5 s/mm), reversing a subsegment in 2-opt flips every internal timestamp delta. Restricting neighborhoods to **1-relocate and Or-opt (block length 1–3)** keeps internal deltas invariant, while periodic exact resyncs every 32 accepted moves eliminate LUT floating-point drift (`|E_inc - E_full| <= 1e-5` across 200+ moves).
2. **Exact $O(L \cdot K_{\max}^2)$ Viterbi DP + Protected `q_fixed = 0` Reservation:** Once the thermal order is fixed, Viterbi DP picks the optimal pierce entry per contour (CW exterior, CCW interior for $D > 2.5t$, reversal on open paths *only* for `Center`-kerf cuts). Pre-reserving every default `q_fixed = 0` footprint in a spatial clearance index guarantees a mathematical non-regression invariant: $J(q^{\text{final}}) \le J(q_{\text{fixed}}) + 10^{-9}$.
3. **Bit-identical `x86_64` and `wasm32` determinism:** Zero wall-clock fields in telemetry, fixed `SplitMix64` RNG, and quantized FNV-1a telemetry hashes so browser previews and server G-code match to the last bit.

---

## Post 3 (Plasma Physics & Topology Angle): "Automated Skeleton Dicing Without Losing Electrical Ground (or Gouging Your Parts)"

### Hook
Cutting a 1/2" steel sheet full of brackets leaves a 250-pound jagged skeleton that takes two people and a prybar to haul off the table. Auto-chopping the skeleton into manageable pieces sounds trivial — until chop #1 severs the work-clamp ground return and chop #2 fails pilot-arc transfer mid-sheet, or a heavy-plate bottom arc lag leaves a triangular fin pinning the skeleton together.

### Core Technical Beats
1. **Why primal-graph bridge detection fails on multi-hole skeletons:** A sheet with $N$ parts has Betti number $b_1 = N$ — almost every web sits on a cycle, so individual chops rarely look like graph bridges until the *last* cut detaches a peninsula.
2. **Planar Cell-Dual BFS Spanning-Tree Grounding:** Partition the eroded scrap web by *all* selected chops simultaneously into final diced cells $\{C_1, \dots, C_R\}$, mark conductive necks narrower than $2 r_{\text{erode}}$ as non-conductive (so 200–400 A ground currents can't vaporize foil bridges), and root a 0-1 BFS spanning tree at the `work_clamp_edge`:
   - **Non-tree edges (cycle-opening chops)** execute first — never detaching anything.
   - **Tree edges (severing chops)** execute in strict **post-order (leaf-to-root / distal-to-proximal)** — guaranteeing the parent stays grounded AND directly handing you the exact detached polygon $C_{\text{child}}$ to register as a tipped-scrap rapid hazard with zero extra boolean math.
3. **Rule S2 Single-Kerf Feasibility & Heavy-Plate `50%` Feedrate Ramp:** Across a single kerf channel, void penetration $p$ and finished-part wall clearance $g$ satisfy $p + g = w_{\text{kerf}}$. Against a finished part wall on thin/HD plasma ($w_{\text{kerf}} \le 1.0\text{ mm}$), you cannot over-travel by $0.25t$ without gouging the part — so we cap penetration at the leading kerf edge and split terminal heavy-plate ($t \ge 16\text{ mm}$) chops **twice**: ATHC lock at $L - d_{\text{lock}}$ (`100% F_cut`), then `50% F_cut` over the final `4 mm` to clear bottom lag, with explicit modal `F_cut` restoration verified across all 19 controller dialects.
4. **Heavy-plate $M \times N$ serpentine bevel guard:** Why alternating row directions on shared common lines flips plasma swirl bevel hands across adjacent parts, and why we automatically switch to unidirectional skip-row comb strokes above `12 mm` plate while applying asymmetric `[s - 2.5k, s + max(4.5k, 8.0 mm)]` ATHC lock windows across T-junction prior kerfs.
