---
title: "Teaching RotaryCAM to Recognize 3D Steel Stock Without Trusting AI Blindly"
date: 2026-12-18
slug: fovnet-3d-stock-profile-recognition
description: "How RotaryCAM pairs FOV-Net field-of-view ray casting, a 6,819-part multi-CAD dataset, and deterministic physical vetoes to classify 3D STEP stock profiles and cut features 100% offline."
tags: [engineering, 3d-cad, machine-learning, fovnet, rust, plasma]
author: "Raphael Randschau"
image: /blog/assets/fovnet-pipeline-og.png
cta_kicker: "STOCK AUTO-DETECTION IN ROTARYCAM v1.0"
cta_title: "Drop in your 40-part frame and check what it calls each solid"
cta_text: "Load a multi-body STEP assembly, review every pipe, HSS, channel, and plate call in 3D, and override any part in one click."
---

Drop a 40-part 3D STEP chassis or structural frame into most plasma CAM packages, and your morning disappears into clicking through parts one by one. You have to tell the software which solid is `2"x2"` rectangular HSS, which one is `3"` Schedule 40 pipe, which one is `4"` C-channel, which one is a `1/2"` gusset plate, and which parts are just Grade 8 bolts and bushings that should never touch a plasma table.

Traditional rule-based CAD analyzers try to automate this with hardcoded checks: "four flat outer walls plus four inner walls equals square tube." That works fine on raw mill sticks. The moment a fabricator puts a deep 45-degree miter on one end, a fishmouth saddle on the other, and three lightening slots down the middle, barely 20% of the original outer walls survive. Rigid rules throw up their hands.

On the other hand, dropping a raw neural network onto a shop floor is just as dangerous. As Volkswagen AG and Universität Osnabrück demonstrated in their [2026 real-world CAD segmentation benchmark](https://arxiv.org/abs/2610.13466), learning-based CAD models trained on clean synthetic parts suffer sharply under real-world domain shift. Hand an unguarded classifier a `50 mm (2")` heavy plasma plate with bolt holes and a rectangular access window, and it can happily output **94% confidence: Rectangular HSS Tube**. On a rotary plasma table, a silent misclassification like that does not just waste steel. It sends a 2-inch flat plate to the 4th-axis rotary workflow.

[RotaryCAM](../../) solves both sides of this problem with a two-part offline architecture: **FOV-Net** (a compact, rotation-invariant 3D CAD neural network compiled to pure Rust) paired with **Calibrated Physical Arbitration**, a deterministic [boundary representation (B-Rep)](https://en.wikipedia.org/wiki/Boundary_representation) guardrail that never lets a neural network override physical geometry.

![Three-panel overview showing FOV-Net dual-hemisphere ray casting per B-Rep face, the 6-layer pure-Rust Graph Attention Network, and Calibrated Physical Arbitration with deterministic Physical Veto on a 50 mm heavy plasma plate.](../assets/fovnet-pipeline-overview.png "End-to-end 3D stock recognition in RotaryCAM (click to zoom). Panel 1: every B-Rep face probes its neighborhood with 72 outer and 72 inner hemisphere rays plus a 16x16 local UV grid. Panel 2: a 1.00M-parameter pure-Rust Graph Attention Network predicts both stock profile and 13 cut features offline. Panel 3: deterministic physical vetoes and calibrated log-odds fusion catch domain-shift traps before toolpaths are ever generated.")

## How FOV-Net "Sees" a 3D STEP Part

Most 3D machine learning models convert CAD files into triangle meshes or voxel point clouds, throwing away exact cylinders, planes, and fillets before the network even runs. Building on the field-of-view ray-casting concepts introduced in the CVPR 2026 [FoV-Net](https://arxiv.org/abs/2602.24084) paper and hybrid B-Rep graph methods like PP-Brep (CVPR 2026), we built an independent pure-Rust implementation that operates directly on the native B-Rep faces and shared edges inside your `.step` file.

For every face on a solid, RotaryCAM extracts three complementary geometric views (Panel 1 above):

1. **Outer and Inner Field-of-View Ray Casting:** Standing at the center of each face, the engine casts 72 rays (`6` elevation rings by `12` azimuth angles) into the **outer hemisphere** above the face and 72 rays into the **inner hemisphere** inside the solid using exact B-Rep [ray casting](https://en.wikipedia.org/wiki/Ray_casting). Outer rays immediately see neighboring channel flanges, birdsmouth notches, and slots. Inner rays shoot straight across the steel wall and hollow bore, measuring wall thickness and distinguishing a hollow tube from a solid bar.
2. **Local 16x16 UV Surface Patch:** Each face is sampled on a `16x16` grid expressed in its own local reference frame (surface positions, outward normals, and trim mask), plus 13 compact face attributes including surface type and normalized face area. Because everything is measured relative to the face itself, the representation is naturally invariant to how the part is rotated in 3D space.
3. **Face-Adjacency Graph Attention:** Each face's ray grids and UV patches are encoded by lightweight [convolutional neural networks (CNNs)](https://en.wikipedia.org/wiki/Convolutional_neural_network) and passed across 6 edge-conditioned [Graph Attention](https://en.wikipedia.org/wiki/Graph_neural_network) (EGAT) layers, passing information across shared seams so the model sees how `90°` outer corners and concave inner fillets wrap around a closed tube.

From that single graph pass, two output heads fire simultaneously:

- **Head 1 (Stock Profile):** Classifies the solid into one of **6 structural profiles**: Square/Rectangular HSS Tube, Round Pipe/Tube, C-Channel, I-Beam, Angle Iron, or Flat Plate.
- **Head 2 (13 Cut Features):** Multi-label detection of straight ends, start/end miters, round pipe saddles (fishmouths), square tube saddles, round through-holes, longitudinal slots, birdsmouth notches, weep/drain holes, tab-and-slot fit-up cutouts, and engraved text.

### What Head 2's 13 Cut Features Actually Automate in Your G-Code

Detecting the base mill profile only tells CAM which machine axis to load. Identifying the cut features on that solid drives how the plasma torch cuts it:

- **Engraved text and part marks** route automatically to a low-amp plasma marking or pneumatic scribe operation instead of piercing clean through the tube wall.
- **Weep holes and small bolt holes** trigger hole-specific lead-ins, synchronous feedrate slowdowns, and THC voltage-lock rules so fastener holes stay round instead of cutting tapered ovals.
- **Round saddles (fishmouths) and miters** on 4-axis zero-bevel plasma trigger inner-wall interference compensation so the coped tube seats tightly against the mating member on the welding table without 15 minutes of angle-grinder fitting.
- **Tab-and-slot cutouts and birdsmouth notches** preserve crisp internal fit-up geometry and keep corner overburn from blowing out self-fixturing weldment joints.

### Zero Python, Zero Cloud, 3.8 MB in Pure Rust

Shop computers next to a plasma table should never need a Python environment, a 2 GB GPU runtime, or an internet connection. We implemented RotaryCAM's B-Rep feature extractor and fused CNN + EGAT inference engine from scratch in pure Rust using cache-friendly batched matrix multiplication (`im2col + SGEMM`).

The entire trained model is **1,001,025 parameters** stored in a `3.8 MB` binary weight file, verified against our internal training pipeline within **`< 1e-5`** across every golden test part. On multi-body weldment assemblies, RotaryCAM also fingerprints and deduplicates cloned solids before running inference, so if a 37-part truck rack has 7 identical `1.5"x1.5"` tubes or 12 identical bolts, it runs the network once per unique geometry and classifies the whole assembly locally on a shop CPU in a fraction of a second.

![RotaryCAM assembly import and stock nesting view showing a 37-part truck headache rack STEP assembly automatically grouped into 1.5 inch rectangular HSS tubes with AI profile detection in the G-code header and a live arbitration diagnostic flagging Solid 10.](../../docs/assets/ai-cad-8-autodetect.png "Real 37-part STEP weldment imported into RotaryCAM (click to zoom). RotaryCAM auto-groups 7 matching 38.1 x 38.1 x 3.2 mm (1.5 x 1.5 x 1/8 in) rectangular tubes into 1D stick nesting, stamps (PROFILE DETECTION: AI) into the G-code header, and flags out-of-distribution Solid 10 in the diagnostics sidebar instead of guessing silently.")

## Handling Dirty CAD: Sharp Corners, Missing Fillets, and Nominal Pipe Confusion

Real customer STEP files from **SolidWorks Weldments**, **Autodesk Inventor Frame Generator**, **Tekla Structures**, **Advance Steel**, **Fusion 360**, and **Bend-Tech** rarely look like textbook AISC drawings. Drafters routinely:

- Extrude `2"x2"x1/4"` rectangular HSS with **dead-sharp `90°` corners (`R = 0`)** instead of true ASTM A500 `2t` corner radii.
- Model C-channels, I-beams, and angle iron with **parallel sharp-root flanges** and zero inner fillets.
- Mix up **nominal pipe size vs. actual OD** (for example, drawing `3"` pipe at `3.000"` OD instead of `3.500"` Schedule 40 OD) or add cosmetic weld-prep chamfers to tube ends.

A pure rule engine that expects textbook inner fillets breaks immediately on sharp-cornered extrusions. In our training set, we specifically included **1,000 imperfect-profile multi-CAD parts** covering dead-sharp `R = 0` HSS tubes, sharp-root angle iron, parallel-flange channels, and sharp-root I-beams with flange copes. Downstream, RotaryCAM validates the recognized profile against consistent single-unit commercial cross-section bounds (within `±3%`) so real mill stock snaps cleanly into your stick-nesting library, while non-standard hardware or custom weldments surface a clear warning with a one-click manual override.

## Inside Our 6,819-Part Multi-CAD Training Dataset

Another common reason CAD AI models fail in production is **single-kernel bias**. If you train exclusively on STEP files exported from one CAD package, the network accidentally memorizes that exporter's face ordering, UV parameter directions, or cylinder seam azimuths. Drop in a STEP file exported from a different CAD kernel, and accuracy drops off a cliff.

To break single-kernel bias, we built a **6,819-part multi-CAD structural fabrication dataset** spanning 6 distinct generators, commercial AISC imperial and metric cross-sections, and deliberately ugly shop-floor edge cases.

![Three-panel chart showing the 6,819-part FOV-Net training dataset: 6 stock profile classes, 6 multi-CAD kernel sources, and top multi-label shop-floor cut features.](../assets/fovnet-dataset-breakdown.png "Breakdown of the 6,819-part fabrication dataset (click to zoom). Parts are split 80/20 by base part ID so rotated or augmented variants never leak between training and validation sets.")

| Dataset Dimension | Exact Breakdown | Why It Matters on the Shop Floor |
| --- | --- | --- |
| **Stock Profiles (6,819 total)** | HSS Rect (`1,918`), C-Channel (`1,283`), I-Beam (`1,109`), Round Pipe (`1,058`), Angle Iron (`1,041`), Flat Plate (`410`) | Weighted during training so less-frequent gusset plates and small thin-wall HSS are not drowned out by heavy structural sections. |
| **Multi-CAD Generators (6 sources)** | Parametric OCCT (`2,800`), Autodesk Fusion 360 (`1,915`), Imperfect-Profile Sharp-Root Multi-CAD (`1,000`), Edge-Case Gap-Fill (`1,000`), Zoo KCL (`54`), Small HSS `1/2"` to `1"` (`50`) | Forces the network to learn true 3D steel geometry across different STEP exporters, fillet styles, and cylinder seam placements instead of one CAD kernel's quirks. |
| **Top Cut Features (multi-label)** | Straight Ends (`4,494` / `4,340`), Round Through-Holes (`2,490`), Longitudinal Slots (`1,998`), Miters (`1,895` / `1,697`), Weep Holes (`516`), Birdsmouths (`481`), Round Saddles (`475`), Tab-and-Slot (`458` / `103`), Square Saddles (`265`) | Real fab parts combine multiple cuts at once; training both heads together teaches the backbone how a mitered or saddled tube still relates to its base mill profile. |
| **Compound-Angle & Tolerance Augmentation** | Arbitrary 3D rotations, flipped face UV orientations, random cylinder seam angles, and `±5%` scale jitter | Tested across arbitrary 3D compound angles, flipped face normals, and `±5%` mill-tolerance jitter so a compound-mitered roll-cage tube tilted at `37°` classifies identically to one drawn flat on the X-axis. |

We enforce a strict **grouped stratified 80/20 split** by base part ID. Rotated or feature-shuffled variants derived from the same master CAD part never straddle the train and validation sets, so validation metrics measure genuine generalization to unseen parts.

## Why AI Alone Is Not Enough: Calibrated Arbitration & Physical Veto

Even with 6,819 multi-CAD parts, no neural network will ever see every custom bracket, thick weldment plate, turned bushing, or molded plastic lens that shows up inside a customer's `.step` assembly.

When FOV-Net meets something outside its training distribution, RotaryCAM never blindly trusts a neural network's raw confidence score. Instead, the prediction passes through **Calibrated Physical Arbitration** (Panel 3 in the first figure):

| Shop-Floor Trap | What a Raw Neural Network Might Guess | What RotaryCAM's Physical Veto & Arbitration Does |
| --- | --- | --- |
| **Heavy Plasma Plate (`50 mm / 2"`) with Bolt Holes & Access Window** | `HSS Rect` (sees a 4-wall rectangular cutout) or `Round Pipe` (sees cylindrical holes) | Detects two antiparallel planar skins up to `75 mm (3")` thick with prismatic walls. Vetoes `HSS Rect` because the window axis is parallel to the plate normal, and vetoes `Round Pipe` because bolt holes are inward bores with no outward cylinder wall. **Result: Flat Plate.** |
| **Solid Turned Shaft or Grade 8 Bolt** | `Round Pipe` (dominant cylindrical surface) | Detects a convex coaxial cylinder with no hollow inner bore. Vetoes `Round Pipe` immediately so fasteners never enter the rotary cut list. **Result: Unknown (skipped / flagged).** |
| **Commercial Size Mismatch (e.g. Mixed Imperial/Metric Angle Iron)** | `Angle Iron` or `C-Channel` | Checks cross-section dimensions against consistent single-unit commercial bounds (never mixing an imperial leg with a metric leg) and minimum aspect ratios. **Result: Vetoed if non-structural.** |
| **Molded Housing / Tail-Light Lens / Cast Bracket** | Confident hallucination on the nearest structural class | Non-prismatic drafted or toroidal walls fail the two-skin plate check, while high **Out-of-Distribution (OOD) distance** drives the ML weight toward zero. **Result: Unknown + structured warning.** |

If a neural network's top guess is vetoed by B-Rep physics, RotaryCAM **discounts the ML reliability weight** by the surviving unvetoed probability mass. That way, an impossible ML guess can never drag a clean deterministic geometric match down into `Unknown`. And whenever an override or low-margin decision occurs, RotaryCAM logs a clear diagnostic warning instead of silently guessing, while keeping one-click manual profile selection available whenever you want to force a custom stock type.

<details>
<summary>Under the hood: training symmetries, temperature scaling, OOD distance, and conditioned log-odds fusion</summary>

During training, we apply inverse-square-root class weighting with Focal Loss alongside exact physical invariances: uniform random 3D [SO(3)](https://en.wikipedia.org/wiki/3D_rotation_group) rotations, discrete local-frame azimuth rolls (`0°/90°/180°/270°`), and [D4 dihedral](https://en.wikipedia.org/wiki/Dihedral_group) UV-grid flips.

At inference time, every calibrated `FOVW v2` weight bundle embeds a 3,076-float calibration block learned on the held-out validation split and executed deterministically in pure Rust using `libm` (so native desktop and browser WebAssembly runs agree bit-for-bit):

<ol>
  <li><strong>Post-Hoc Temperature Scaling (<a href="https://arxiv.org/abs/1706.04599">Guo et al., 2017</a>):</strong> Raw profile logits <code>z</code> are scaled by a learned positive temperature <code>T</code> before <a href="https://en.wikipedia.org/wiki/Softmax_function">softmax</a>, <code>p = softmax(z / T)</code>, reducing overconfident logits on borderline CAD geometries.</li>
  <li><strong>Face-Count-Invariant OOD Distance:</strong> Instead of raw sum-pooled graph features (whose norm grows with face count), we L2-normalize the 256-dimensional mean-pooled graph embedding <code>u = mean_pool / (||mean_pool||_2 + 1e-6)</code> and compute the minimum regularized diagonal <a href="https://en.wikipedia.org/wiki/Mahalanobis_distance">Mahalanobis distance</a> <code>D_ood</code> across all 6 per-class validation centroids <code>(mu_k, inv_var_k)</code>:
<pre><code>D_ood = min_k sqrt( (1 / 256) * sum_d (u_d - mu_{k,d})^2 * inv_var_{k,d} )</code></pre>
Using mean pooling plus L2 normalization keeps <code>D_ood</code> stable whether a tube has 14 faces or 140 faces.</li>
  <li><strong>Reliability Weighting <code>w_ml</code>:</strong> We combine normalized <a href="https://en.wikipedia.org/wiki/Entropy_(information_theory)">Shannon entropy</a> <code>H_norm = H(p) / ln(6)</code>, top-2 probability margin <code>m = p_(1) - p_(2)</code>, and a Gaussian OOD decay beyond knee <code>d_0</code>:
<pre><code>ood_factor = exp( -max(0, D_ood - d_0)^2 / (2 * sigma_ood^2) )
w_ml       = clamp( (1 - H_norm) * clamp(m / 0.25, 0, 1) * ood_factor, 0, 1 )</code></pre>
  </li>
  <li><strong>Physical Veto Conditioning &amp; <a href="https://en.wikipedia.org/wiki/Logit">Log-Odds</a> Fusion:</strong> Let <code>V</code> be the set of physically unvetoed classes and <code>p_valid = sum_{k in V} p_k</code>. We renormalize the ML posterior over valid classes, <code>P_cond(k) = p_k / p_valid</code>, discount the ML weight to <code>w_eff = w_ml * p_valid</code>, and fuse with normalized geometric evidence <code>E_geo(k)</code>:
<pre><code>score(k) = exp( w_eff * ln(P_cond(k)) + (1 - w_eff) * ln(E_geo(k)) )   for k in V
score(k) = 0                                                          for k not in V</code></pre>
If no class survives veto, or if the winning normalized posterior falls below the dominance threshold, RotaryCAM cleanly returns <code>Unknown</code> with a structured diagnostic instead of guessing.</li>
</ol>

</details>

## What This Means at the Plasma Table

When you drop a multi-body STEP assembly into RotaryCAM today, you get the best of both worlds:

- **Heavily coped, mitered, and sharp-cornered tubes** that defeat rigid rule engines are recognized accurately by FOV-Net's ray-cast field of view and face-adjacency graph, with Head 2 driving hole slowdowns, scribe routing, and zero-bevel saddle compensation.
- **Heavy plasma plates (up to `75 mm / 3"`), bolt holes, rectangular cutouts, and solid fasteners** are protected by hard B-Rep physical vetoes so domain shift never routes a part to the wrong machine axis.
- **Everything runs 100% offline in pure Rust**, with `3.8 MB` weights, cloned-solid deduplication, and transparent warnings whenever a part falls outside supported mill stock.

## References

1. Ballegeer, M., & Benoit, D. F. (2026). *FoV-Net: Rotation-Invariant CAD B-rep Learning via Field-of-View Ray Casting*. arXiv:2602.24084 (CVPR 2026). [https://arxiv.org/abs/2602.24084](https://arxiv.org/abs/2602.24084)
2. Schütte, K., Heinert, E., & Rottmann, M. (2026). *A Real-World CAD Segmentation Benchmark: Comparing Rule-Based and Learning-Based Approaches through Hole Detection*. arXiv:2610.13466. [https://arxiv.org/abs/2610.13466](https://arxiv.org/abs/2610.13466)
3. Hao, J., Liu, C., Guo, H., Wang, R., Gan, H., & Shi, Y. (2026). *PP-Brep: Few-Shot B-rep Classification with Hybrid Graph Representation*. IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR 2026).
4. Guo, C., Pleiss, G., Sun, Y., & Weinberger, K. Q. (2017). *On Calibration of Modern Neural Networks*. Proceedings of the 34th International Conference on Machine Learning (ICML 2017), arXiv:1706.04599. [https://arxiv.org/abs/1706.04599](https://arxiv.org/abs/1706.04599)
