---
trigger: glob
globs: "templates/docs/pages/*.html.j2"
description: "Journeyman-to-journeyman fabrication tone and <details class=\"doc-fold\"> progressive disclosure rules for RotaryCAM tutorials."
---

# Tutorial Copywriting & Collapsible Fold Rules

When writing or editing any tutorial in `templates/docs/pages/*.html.j2`, follow `.agents/skills/fabricator-tutorial-copywriting/SKILL.md`:

1. **Journeyman-to-journeyman tone:** Direct, imperative, peer-to-peer shop language. Lead every step with an action verb, exact control/value, and observable result. Keep step `<h2>` titles to 4-7 words. Zero corporate fluff, zero CAD/software engineering jargon, and zero em-dashes (`—` / `&mdash;`).
2. **Keep the happy path & safety visible:** Never collapse `DANGER` / `WARNING` / `CAUTION` callouts, the 1-2 sentence goal, core numbered steps (2-4 crisp bullets), or annotated screenshots.
3. **Collapse excessive depth into `<details class="doc-fold">`:** Move reference tables, viewport color legends, "Why this happens" physics/metallurgy prose, troubleshooting edge cases, and tier/controller notes into native `<details class="doc-fold"><summary>...</summary><div class="doc-fold-body">...</div></details>`.
4. **Accessible native `<details>` rules:** Never place heading tags (`<h2>`, `<h3>`) inside `<summary>`, keep folds non-exclusive (no shared `name` attribute), and prefix `<summary>` labels with `Reference:`, `Why this matters:`, `Troubleshooting:`, or `Optional:`.
5. **Verify:** Run `python3 scripts/build_docs.py --verify` after every tutorial edit.
