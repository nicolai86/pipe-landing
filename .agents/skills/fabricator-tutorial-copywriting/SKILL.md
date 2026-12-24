---
name: fabricator-tutorial-copywriting
description: >-
  Write and streamline RotaryCAM operator tutorials in a peer-to-peer
  journeyman-to-journeyman fabrication tone, moving reference tables, deep
  physics, edge cases, and tier notes into native <details class="doc-fold">
  collapsible folds while keeping the shop-floor happy path and safety warnings
  permanently visible.
---

# Fabricator Tutorial Copywriting & Progressive Disclosure

Use this skill whenever writing, editing, or streamlining tutorials under `templates/docs/pages/*.html.j2`.

## 1. The Journeyman-to-Journeyman Tone

Write like an experienced lead fabricator or CNC plasma technician walking another skilled operator through a setup beside the table—think Hypertherm cut-chart manual or AWS procedure sheet, never SaaS onboarding or an academic paper.

### Core Tone Rules
1. **Direct & Imperative:** Lead every step and bullet with a concrete action verb, the exact UI control, and the observable result (*"Click **Save**. The badge turns green **Saved ✓** and 5 slots appear in the 3D view."*).
2. **Peer-to-Peer Respect:** Assume the reader knows how to weld, measure, and run a torch, but does not know RotaryCAM's buttons or quirks. Never lecture on basic shop concepts in the main flow, and never use software/CAD jargon (`B-Rep`, `topology`, `pipeline`, `canonical`, `entity`, `deterministic`, `telemetry`).
3. **Short, Scannable Step Headers:** Keep step `<h2>` titles to **4-7 words** (e.g., `Set Units & Drop 2D Files`). Move file extension lists, mode caveats, and parentheticals out of headings.
4. **Explicit If/Then Conditions:** State machine or file conditions explicitly (*"If the part imports 25.4x too small, click **x25.4**."*).
5. **User-First, Zero Hype, Zero Em-Dashes:** Follow all 5 RotaryCAM Golden Rules. Never use em-dashes (`—`, `&mdash;`, `&#8212;`). Use periods, colons, commas, or parentheses instead.

---

## 2. Progressive Disclosure: Surface vs. Collapsible Folds

Tutorials mix **How-To** actions with **Reference**, **Explanation**, and **Troubleshooting**. Keep the **Shop-Floor Happy Path** permanently visible and move secondary depth into native `<details class="doc-fold">` folds so an operator can finish a job in seconds without scrolling through walls of text.

### Always Visible (Never Collapse)
- **Goal / Outcome:** 1-2 crisp sentences in `.doc-intro-card` stating what the operator will produce.
- **Safety & Machine-Crash Warnings:** `DANGER`, `WARNING`, or `CAUTION` callouts (e.g., ASTM A385 galvanizing explosion risk, plate-thickness nozzle crash gate, THC disable warnings) must **never** be hidden in a fold.
- **Numbered Imperative Steps:** 2-4 short bullets per step showing the exact click/input sequence.
- **Annotated Screenshot + Observable Confirmation:** What the operator should see to verify the step succeeded.

### Move Into `<details class="doc-fold">` Collapsible Folds
- **Reference Tables:** Viewport color legends, controller dialect matrices, G-code block breakdowns, parameter spec tables.
- **"Why This Happens" Background:** Metallurgy, plasma physics, G93 vs. G94 math, kerf-taper theory, ASTM A385 background prose.
- **Edge Cases & Troubleshooting:** Scale mismatches, ERW weld-seam notes, multi-part SVG splitting details, non-default file quirks.
- **Optional Fine-Tuning & Tier/Controller Notes:** Per-slot lead-in tweaks, Maker vs. Pro Shop UI placement differences, controller-specific exceptions.

---

## 3. Standard Collapsible Fold Markup (`.doc-fold`)

Always use native HTML `<details class="doc-fold">` and `<summary>` (never custom JS accordions):
- Native `<details>` stays **100% searchable with Ctrl+F / Cmd+F** (browser auto-expands on match), **SEO-indexed**, and **deep-linkable** via `#id`.
- **Never put headings (`<h2>`, `<h3>`) inside `<summary>`** (breaks screen-reader heading navigation).
- **Keep folds independent (non-exclusive):** Do not add a shared `name="..."` attribute so an operator can keep two reference tables open side by side.
- **Use concrete, scannable `<summary>` labels** prefixed by category:
  - `Reference: ...` (tables, legends, G-code specs)
  - `Why this matters: ...` (physics, metallurgy, shop rationale)
  - `Troubleshooting: ...` (edge cases, fixes)
  - `Optional: ...` or `Tier & Controller Notes: ...`

```html
<details class="doc-fold">
  <summary>Reference: 3D Viewport Color Legend (9 markers)</summary>
  <div class="doc-fold-body">
    <!-- Table, bullets, or explanation -->
  </div>
</details>
```

For folds that should be open by default only when strictly required (rare), add `open`. By default, all reference, explanation, and troubleshooting folds start **collapsed**.

---

## 4. Verification Checklist Before Finishing Any Tutorial Edit

1. **Zero em-dashes:** Run `rg '—|&mdash;|&#8212;|&#x2014;'` on modified templates (must return 0 matches).
2. **Build & link check:** Run `python3 scripts/build_docs.py --verify`.
3. **Safety audit:** Confirm every `danger` / `warning` callout remains visible outside any `<details>` fold.
4. **Word economy:** Verify visible (unfolded) step prose is concise (~30-45% shorter when refactoring dense legacy tutorials) with zero lost technical specs.
