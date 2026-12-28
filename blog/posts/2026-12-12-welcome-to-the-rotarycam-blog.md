---
title: "Welcome to the RotaryCAM Blog: Shop-Floor Plasma & CAM Engineering"
date: 2026-12-12
slug: welcome-to-the-rotarycam-blog
description: "What I publish here: 4-axis rotary plasma kinematics, Hypertherm SYNC and 10 kHz Hardware THC engineering, CAD-to-G-code notes, and real shop-floor cutting workflows."
tags: [engineering, rotary-plasma, hardware-thc, shop-floor]
author: Raphael Randschau
cta_kicker: "ROTARYCAM v1.0: TUBE, BEAM & PLATE"
cta_title: "Load your next shop job and simulate every cut"
cta_text: "Drop in a STEP, DXF, or SVG file, check every cut in the 3D simulator, and post G-code for 19 controllers offline."
---

Most CNC plasma software blogs are filled with press releases. This one is for fabricators, machine builders, and CAM engineers who care about what happens when the arc transfers on real steel.

Every feature in [RotaryCAM](../../) started on a live 4-axis rotary and flat-sheet plasma table. I am launching this blog to document the math, firmware, and shop-floor lessons behind the software so you can get cleaner copes, tighter nests, and fewer ruined sticks on your own machine.

Building a competitive product? Steal my ideas and make them better, and let's advance the CNC plasma cutting world together.

## What You Will Find Here

### 1. 4-Axis Rotary Plasma Kinematics

Cutting round pipe is straightforward until you load 3x3 square HSS or rectangular tube into the chuck. As the A-axis rotates over a corner, the surface distance from the centerline changes continuously, and the torch must track Z height and surface speed at the same time. I will break it down:

- `G93` inverse-time feedrates vs. 4D Euclidean feedrate spoofing for controllers like SimCNC.
- How zero-bevel tube copes keep torch-to-work angle tight so weldment joints drop together with zero grinding.
- Holding steady torch surface speed around tight HSS corner radii without blowing out kerf width.

### 2. Hypertherm SYNC & 10 kHz Hardware THC

Good G-code is only half the cut. If your torch dives over a kerf crossing or your consumables are cooked halfway through a 24-foot stick, the parts end up in the scrap bin. I will share schematics, test logs, and firmware notes from our [10 kHz Hardware THC](../../plasma-thc.html) and upcoming RS-485 Smart-THC background agent:

- Isolated voltage sampling at 10 kHz on STM32G431 and synchronous `M62`/`M63` THC anti-dive locking.
- Reading live Hypertherm Powermax SYNC cartridge IDs, pierce counts, and wear telemetry before striking an arc.
- Feeding real cut-height and arc-voltage traces back into CAM so you can see exactly where a cut drifted.

### 3. CAD-to-G-Code Engineering Notes

Going straight from a multi-body 3D STEP weldment to verified G-code takes a lot of quiet geometry work under the hood. I will write up how I handle B-Rep face classification, automatic tab-and-slot joinery, sheet-metal K-factor unfolding, and post-processor quirks across all 19 supported CNC controller dialects.

### 4. Shop-Floor Fabrication Workflows

Software specs do not pay the shop rent; finished frames do. Expect practical guides on kerf and taper calibration coupons, remnant drop nesting from overhead photos, and fixture-free assembly tricks you can run on your next job.

## Where to Start Today

If you are setting up a table or evaluating RotaryCAM for your shop:

- Open the browser [RotaryCAM Live Editor](../../live-editor/) to write tube and structural steel code, inspect 3D copes, and compile live G-code across 19 plasma controller dialects with zero install.
- Browse the step-by-step [Documentation Hub](../../docs/) for controller setup, cut charts, and rotary/flat-sheet workflows.
- Inspect the open specs on the [10 kHz Hardware THC](../../plasma-thc.html) page.
- Check the [Public Roadmap](../../changelog.html#roadmap) to see what is coming next, or subscribe to the [RSS feed](../feed.xml) to catch new engineering posts as they drop.

<div class="blog-inline-cta" role="region" aria-label="Try a 4130 chromoly Baja shock-tower tripod in the RotaryCAM Live Editor">
  <div class="blog-inline-cta-copy">
    <span class="blog-inline-cta-kicker">LIVE EDITOR IN YOUR BROWSER</span>
    <strong class="blog-inline-cta-title">Inspect a 4130 chromoly Baja shock-tower tripod and live SimCNC G-code</strong>
    <span class="blog-inline-cta-text">Edit tube diameters, compound-angle saddle copes, or any of 19 plasma controller dialects in browser WASM and watch the 3D model and G-code update in milliseconds.</span>
  </div>
  <div class="blog-inline-cta-footer">
    <a href="../../live-editor/#v1=pZFLT9xAEITv8ytKygUkdrGXRxIkR4IDp0hEiLvVHveuh52HNTPOwr9P28HsrhCXRLL8qJ6qdn_9BXf0TLhdUHQ4R-qC3i5y2HFEjqYP7Q3K5fXq6qVYFt-vjMdleVFAdzG4YF-hg-vD4NsF-Y1l-ey5hbZDyhzV4E1OMF450p3xjGSc9lr1MWhOCb2l5EiqctiQnaLrOVrpbtBbWF5nbJmlS64uJKuP_NvwDinHIdfrXauU5YyGEtepJ48Kq2s5N4rTHHUHjOJKROVDy_hZ4KQ4w3id_lUeRXlPOKrc3j_hpJTGZygvx_tceHr4NRcm_a3XqVKOXSP4pryGIpCHhoXi1xFiuSoEItYy5PgfOUjv2fE-0uw45H7gkNY3CuiCEG8NVeW5zIaXqvwmD21lg1XR8uY4Nnbp09jHOfbYQoL-M8vI5c2jnoPxedr9foRlyhQzFj8OOGyoryREcH20yO_9i4V9K9sVy57d3iIsmCJ5zbWTlVXN-N7VkQSa_Zgn4_5P3h8" class="blog-cta-primary blog-inline-cta-btn">Open Shock-Tower Tripod in Live Editor</a>
  </div>
</div>
