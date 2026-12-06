---
trigger: glob
globs: "hardware-thc.html, version.js, scripts/version.py, scripts/build_docs.py, .github/workflows/deploy-pages.yml"
description: "Sync smart-thc CLI version from the local plasma-z-axis repository when building pipe-landing."
---

# `smart-thc` Version Sync on `pipe-landing` Build

- Whenever `pipe-landing` is built or stamped locally (`python3 scripts/version.py --write-js version.js`), `scripts/version.py` looks up the latest `smart-thc` version checked into the local sibling repository (`../plasma-z-axis/tools/smart-thc/VERSION`) and writes `window.SMART_THC_VERSION` into `version.js` so `hardware-thc.html` always links to the matching release archives (`https://rotarycam.app/releases/smart-thc/<VERSION>/smart-thc-<OS>-<VERSION>.zip`).
- In GitHub Actions (`.github/workflows/deploy-pages.yml`), pass `SMART_THC_VERSION` via the `workflow_dispatch` input `smart_thc_version` (dispatched automatically by `plasma-thc`'s `smart-thc-release.yml`) or fall back to `version.js`.
