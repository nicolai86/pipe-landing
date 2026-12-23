---
title: "Closed-Loop SmartCAM: Turning Live THC and Consumable Telemetry Into Safer Cuts"
date: 2027-06-11
slug: closed-loop-rotary-agent-smartcam
description: "RotaryCAM v1.6 feeds live THC tip-up clusters, corner-dive flags, and arc-voltage wear drift from rotary-agent back into bounded, human-reviewed SmartCAM adjustments with full Timeline undo."
tags: [v1.6, thc, plasma-physics, fiber-laser, nesting]
author: "Raphael Randschau"
image: /blog/assets/closed-loop-rotary-agent-smartcam-og.png
cta_kicker: "COMING IN V1.6"
cta_title: "Stop Repeating the Same Nozzle Crashes and Drift"
cta_text: "Test RotaryCAM offline on your own STEP and DXF parts, and see how bounded SmartCAM policies keep every nest clean."
---

*This post is part of our **Road to v1.6** series, a behind-the-scenes look at the engineering heading into RotaryCAM v1.6.*

Walk onto any busy plasma or fiber laser shop floor and you will see the same broken loop repeat every shift. You nest a sheet of 12 mm (1/2") A36 mild steel brackets, post the G-code, and send it to the table. On cut #14, a narrow interior slug tips up 9 mm off the slats. The torch rapids over it, clips the slug, and cracks a $40 ceramic nozzle or knocks the breakaway head off square. The operator hits feed hold, pries the slug out, re-zeros the torch, and finishes the sheet.

Three hours later on sheet four, a quieter problem shows up. Electrode hafnium has eroded across 180 pierces, steady-state arc voltage has crept from 128 V to 134 V, and the wider plasma column is cutting 16 mm bolt holes 0.35 mm oversize. The operator tweaks kerf offset at the controller, and nobody updates the CAM file. Next Tuesday, the same nest hits the same slug on cut #14.

Traditional CNC CAM is strictly open-loop: it assumes every sheet sits flat and every consumable is brand new. In RotaryCAM v1.6 (Pro Shop, paired with the `rotary-agent` THC and Hypertherm SYNC sidecar), live table telemetry flows back into deterministic, bounded SmartCAM recommendations with cut-number evidence, explicit `Before -> After` human review, and one-click Parametric Timeline undo.

![Three-panel engineering diagram showing closed-loop telemetry aggregation with 50 mm tip-up grid clustering, bounded SmartCAM adjustments for tip-up clearance, wear drift, and corner dive, and the human-reviewable diff with Parametric Timeline undo.](../assets/closed-loop-rotary-agent-smartcam-overview.png "Closed-loop telemetry to bounded SmartCAM recommendations (click to zoom)")

## 1. Deterministic Telemetry Summaries and Provenance Fingerprints

Raw high-frequency THC voltage and Z-axis encoder streams are too noisy to feed straight into a CAM planner. A single brief arc-voltage spike over a worn slat should not rewrite a proven production nest.

`rotary-agent` records decimated torch-height profiles, tip-up spike flags, and corner-dive flags per cut alongside arc-voltage wear readings. Before SmartCAM evaluates that data, a deterministic summarization pass condenses it into three structured signals:

1. **Sanitize and sort:** Non-finite sensor glitches (`NaN` or infinity) are coerced to `0.0` rather than dropping cut records, and all cuts are sorted into a canonical order so identical runs always produce identical summaries.
2. **Group each failure mode by its physical scope:**
   - **Tip-up zones (50.0 mm sheet grid):** Tip-up events are quantized onto 50.0 mm XY cells (capped at 256 zones per summary), tracking hit count plus peak and average Z-spike height in each troubled slat area.
   - **Arc-voltage wear drift (session/cartridge aggregate):** Rather than clustering on a sheet grid, wear drift is rolled up per session or cartridge, comparing observed steady-state arc voltage against the nominal baseline (default `128.0 V`) along with voltage drift and estimated wear percentage.
   - **Corner-dive groups (per part and feature):** Corner-dive events carry no sheet XY coordinates; they are grouped strictly by part and feature, tracking dive count and maximum dive depth alongside a fixed `90.0°` reference corner angle.
3. **Attach traceability:** Every summary carries a compact 16-character hexadecimal fingerprint (the first 64 bits of a SHA-256 hash), while each individual tip-up zone, corner-dive group, wear summary, and proposed adjustment lists the exact triggering cut numbers (such as cuts `#14`, `#18`, and `#21`).

```text
[Table: rotary-agent]
  Per-cut THC height/dive events + arc-voltage wear readings
        |
        v  (coerce non-finite values to 0.0, sort, 50.0 mm tip-up grid)
[Telemetry Summary + 16-hex-char SHA-256 fingerprint]
        |
        v  (read-only proposal: zero silent mutation)
[Operator Review Card -> Before -> After Diff]
        |
        v  (explicit operator approval + Timeline entry)
[Updated Job Settings -> Retract Z, Tabs, Kerf + Recorded Policy State]
```

Nothing is a black box: every proposed adjustment traces directly to the cut numbers and voltage readings that triggered it.

## 2. Three Bounded Physical Adjustments

Closed-loop automation on a cutting table fails if it is allowed to drift without physical limits. Every recommendation in v1.6 is governed by strict bounds derived from real plasma and fiber laser cutting physics.

| Telemetry Signal | Trigger Threshold | SmartCAM Recommendation | Hard Safety Bound |
| :--- | :--- | :--- | :--- |
| **Tip-Up Zone** | 2 or more tip-ups in a 50 mm cell | Raise plasma safe retract height (base 15.0 mm) or fiber-laser frog-leap hazard clearance; add per-feature retention tabs (up to 6) | Clamped to `machine max Z - 5.0 mm`; never tabs protected weld or mating faces |
| **Arc-Voltage Wear Drift** | Voltage drift `>= 4.0 V` and `< 12.0 V` (with estimated wear `< 85%`) | Bounded kerf widening (applied to job kerf) plus a proposed feedrate derating scale (recorded in closed-loop policy state) | Max kerf `+25%` and `<= +0.40 mm`; min feed scale `>= 0.80`; switches to a consumable replacement warning at `>= 85%` wear or `>= 12.0 V` drift |
| **Corner-Dive / Z-Tracking** | 2 or more corner dives on a part/feature | Propose expanded automatic torch height control (ATHC) corner-lock distance (base 4.0 mm, recorded in closed-loop policy state) | Bounded expansion of `+2.0` to `+6.0 mm` |

When you approve a recommendation today, RotaryCAM directly updates the active job's safe retract height (or fiber-laser frog-leap clearance), kerf width, and per-feature retention tab overrides so those changes flow straight into compiled G-code. The proposed feedrate derating scale and ATHC corner-lock distance are saved on the session's closed-loop policy state for review, diagnostics, and undo tracking, and are not yet wired into compiled G-code `F` feedrates or ATHC lock-window output.

> **Turn table feedback into fewer scrapped sheets and zero repeat nozzle crashes.**  
> Closed-loop telemetry recommendations arrive in v1.6, and you can already test RotaryCAM's offline SmartCAM planner, kerf physics, and Parametric Timeline on your own parts today.  
> [Download the Free Trial](../../download/thanks.html)

### Worked Example: Tip-Up Clearance and Protected Edges

Suppose cuts `#14`, `#18`, and `#21` in one slat zone trigger three tip-up spikes with a peak height of `8.5 mm`. SmartCAM computes the retract Z escalation as:

$$\Delta z = \max\bigl(5.0,\; \min(15.0,\; z_{\text{spike,max}} + 3.0)\bigr)\text{ mm}$$

That adds `+11.5 mm` of clearance (raising a 15.0 mm base retract to `26.5 mm`), strictly clamped at least `5.0 mm` below the machine's upper Z limit so the head never hits the soft stop. At the same time, SmartCAM elevates per-feature retention tab overrides (up to 6 tabs) while honoring protected weld-prep and mating-face spans: it requires at least `5%` free contour length to place tabs and caps counts conservatively below `35%` free span, keeping bevels and fit-up faces clean.

### Worked Example: Holding Tolerance Without Masking a Dead Electrode

As hafnium erodes, the plasma column widens. If steady-state arc voltage climbs from `128.0 V` to `134.5 V` (`+6.5 V` drift at `62%` wear), SmartCAM proposes bounded kerf widening (at most the shop's configured cap or `25%`, and never over `+0.40 mm`) paired with a feedrate derating recommendation (hard floor `0.80` scale) to keep mid-life bolt holes in tolerance without heavy dross.

Once estimated wear reaches `85%` or voltage drift reaches `+12.0 V` (even if estimated wear is still below `85%`), SmartCAM stops proposing wear adjustments and raises a consumable replacement warning instead. No CAM offset can rescue a spent electrode, and the planner refuses to disguise hardware failure as a parameter tweak.

## 3. Clear Precedence Rules and Zero Silent Mutation

Operators hate software that silently rewrites carefully tuned jobs behind their backs. RotaryCAM enforces a five-level precedence hierarchy, ordered from lowest to highest priority:

1. **Built-in safe defaults:** Baseline machine and process values when nothing else is configured.
2. **Adaptive SmartCAM recommendations:** Closed-loop telemetry adjustments execute strictly at this level.
3. **Saved shop preferences:** Shop-wide defaults configured in your User Preferences menu.
4. **Explicit job-level locks:** Settings explicitly locked for the current job (for example, a fixed kerf width for a certified customer WPS).
5. **Per-feature manual overrides:** Hand-tuned overrides on individual contours (such as manually placed micro-joints or a custom lead-in on a tight gusset).

An adaptive recommendation can never silently overwrite a job-level lock or a per-feature manual override. Generating a proposal is strictly read-only and computes exact `Before -> After` numeric deltas with zero side effects. Nothing changes in your job until you inspect the compact, non-blocking review card and click **Apply Selected Priors**.

Approving the card writes a compact Parametric Timeline entry storing the summary fingerprint, the applied adjustments, and the telemetry cut count, while returning a transient rollback snapshot for the immediate confirmation. Clicking **Timeline Undo** replays the session from its baseline to restore the exact pre-adaptation retract height, retention tabs, kerf width, and recorded closed-loop policy state.

## 4. Automated Safety Audits and Verification

During both proposal generation and approval, five automated safety checks audit every recommendation against the bounds and precedence rules above:

- **Wear and replacement guard:** Flags excessive kerf widening, overly aggressive feedrate derating, or any attempt to compensate for a spent consumable instead of issuing a replacement warning.
- **Operator lock guard:** Flags any unapproved attempt to overwrite a job-level lock or per-feature manual override.
- **Protected-edge guard:** Flags retention tab placement on protected weld-prep or mating faces.
- **Upper Z soft-limit guard:** Flags any retract escalation that encroaches within `5.0 mm` of the machine's upper Z limit.
- **Traceability guard:** Flags any recommendation missing a non-empty summary fingerprint, triggering cut numbers, or a plain-language reason.

These checks run inside the propose and apply steps (not during G-code posting) and record any violation as a diagnostic warning in the About diagnostics log rather than silently hiding anomalies. Alongside continuous automated tests of the safety rules, browser end-to-end tests feed sample cut telemetry directly through the review panel, click Apply, and verify that the Parametric Timeline advances and that Undo and Redo cleanly restore the job settings.

## 5. Shop-Wide Preferences and Shift-Change Automation

A precision 3 mm stainless fiber laser shop wants tighter kerf limits than a structural shop burning 20 mm A36 plate. You can tune every closed-loop threshold per shop in the right-hand `⋮` User Preferences menu, including the master enable switch, minimum tip-up count, minimum arc-voltage wear drift, maximum kerf adjustment percentage, minimum feedrate scale, and the human-review requirement. Saving changes there updates your defaults for future sessions (active-session proposals continue using the session's configured thresholds rather than ad-hoc inline overrides).

The same read, propose, and approve workflow is also available over RotaryCAM's Model Context Protocol (MCP) automation server, letting shift-change checks pull telemetry summaries and queue human-reviewed adjustment cards before the next sheet hits the slats.

## Try RotaryCAM on Your Own Parts

Test RotaryCAM offline on your own STEP and DXF files. Load a real job, inspect the generated toolpaths and Parametric Timeline, and see how deterministic SmartCAM policies behave before you cut a single inch of steel.

[Download the Free Trial](../../download/thanks.html)
