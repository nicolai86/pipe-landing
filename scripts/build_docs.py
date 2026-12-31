#!/usr/bin/env python3
"""
RotaryCAM / Pipe CAM Documentation Template Builder (`scripts/build_docs.py`)
=============================================================================
Stamps out `docs/index.html` and all `docs/<slug>.html` tutorial pages from
Jinja2 templates in `templates/docs/`, guaranteeing 100% identical headers,
single-line top navigation bars (`.site-header`), left sidebars, pagination
links, `TUTORIAL XX OF YY` badges, footers, and cache-busted `docs.css?v=...`.

Usage:
  python3 scripts/build_docs.py                   # Build all docs & published blog posts
  python3 scripts/build_docs.py --verify          # Build and verify all internal links & assets
  python3 scripts/build_docs.py --include-future  # Include future-dated blog posts (local preview)
"""

import os
import re
import shutil
import struct
import sys
from datetime import datetime, timezone
from pathlib import Path

# Auto-locate a Python interpreter with Jinja2 installed if the default python3 lacks it
try:
    import jinja2
except ImportError:
    fallback_pythons = [
        "/opt/homebrew/Caskroom/miniconda/base/envs/fovnet_ml/bin/python3",
        "/opt/homebrew/Caskroom/miniconda/base/envs/bricks/bin/python3",
        "/opt/homebrew/Caskroom/miniconda/base/bin/python3",
    ]
    for py in fallback_pythons:
        if os.path.exists(py) and os.path.realpath(py) != os.path.realpath(sys.executable):
            os.execv(py, [py] + sys.argv)
    raise RuntimeError("Jinja2 is required to run scripts/build_docs.py. Install with `pip install jinja2`.")

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import version
import controllers_data
import blog_builder
import conversion_pages
import live_editor_sync
TEMPLATES_DIR = ROOT_DIR / "templates" / "docs"
PAGES_TEMPLATE_DIR = TEMPLATES_DIR / "pages"
DOCS_OUT_DIR = ROOT_DIR / "docs"

CSS_VERSION = "20261231a"
VERSION = version.resolve_version()
BETA_LABEL = version.beta_label(VERSION)
PREVIEW_VERSION = version.resolve_preview_version(stable_version=VERSION)
FOOTER_TECH_STRIP = "G93 + G94 • G20/G21 • ZERO-BEVEL • CUT-AND-BEND • 1D STICK & 2D DXF/SVG NESTING"

COMPARE_PAGES = [
    {
        "slug": "sheetcam",
        "sidebar_label": "SheetCAM + Rotary",
        "footer_label": "RotaryCAM vs. SheetCAM",
        "meta_title": "SheetCAM Rotary Alternative: RotaryCAM vs. SheetCAM",
        "meta_description": "Factual comparison of RotaryCAM and SheetCAM + Rotary Plugin for CNC plasma cutting: 3D STEP assemblies vs. 2D DXF unwrapping, structural steel, zero-bevel copes, OS support, and pricing.",
        "has_lightbox": False,
    },
    {
        "slug": "pronest",
        "sidebar_label": "Hypertherm ProNest",
        "footer_label": "RotaryCAM vs. ProNest",
        "meta_title": "ProNest Rotary Alternative: RotaryCAM vs. ProNest",
        "meta_description": "Factual comparison of RotaryCAM and Hypertherm ProNest / ProNest LT: enterprise plate automation vs. 4-axis rotary tube STEP CAM, offline perpetual pricing, and controller support.",
        "has_lightbox": False,
    },
    {
        "slug": "rotary-tube-pro",
        "sidebar_label": "Rotary Tube Pro",
        "footer_label": "RotaryCAM vs. Rotary Tube Pro",
        "meta_title": "Rotary Tube Pro Alternative: RotaryCAM vs. Rotary Tube Pro",
        "meta_description": "Factual comparison of RotaryCAM and Hypertherm Rotary Tube Pro: parametric tube design and SureCut integration vs. 3D STEP CAD import, 19 controller dialects (21 profiles), and offline perpetual pricing.",
        "has_lightbox": False,
    },
    {
        "slug": "fusion-360",
        "sidebar_label": "Autodesk Fusion",
        "footer_label": "RotaryCAM vs. Fusion 360",
        "meta_title": "Fusion 360 Plasma Alternative: RotaryCAM vs. Fusion 360",
        "meta_description": "Factual comparison of RotaryCAM and Autodesk Fusion Plasma CAM: parametric CAD + STEP export vs. dedicated 4-axis tube & structural CAM, offline perpetual pricing, and 1,025 presets.",
        "has_lightbox": False,
    },
    {
        "slug": "gc-maker",
        "sidebar_label": "GCmaker (3D Tube)",
        "footer_label": "RotaryCAM vs. GCmaker",
        "meta_title": "GCmaker Tube CAM Alternative: RotaryCAM vs. GCmaker",
        "meta_description": "Factual comparison of RotaryCAM and GCmaker: hardware-agnostic 4-axis rotary tube & structural CAM across 19 controller dialects (21 profiles) vs. JD Squared OEM coupling.",
        "has_lightbox": False,
    },
    {
        "slug": "gcnester",
        "sidebar_label": "GCnester (2D Sheet)",
        "footer_label": "RotaryCAM vs. GCnester",
        "meta_title": "GCnester Nesting Alternative: RotaryCAM vs. GCnester",
        "meta_description": "Factual comparison of RotaryCAM and GCnester: 2D DXF/SVG Matryoshka nesting, Flat-Plate Pro Cuts, THC Auto-Lock, and $199/$399 perpetual keys (intro pricing until Jan 4, 2027) vs. GCnester tiers.",
        "has_lightbox": False,
    },
    {
        "slug": "bend-tech-dragon",
        "sidebar_label": "Bend-Tech Dragon",
        "footer_label": "RotaryCAM vs. Bend-Tech Dragon",
        "meta_title": "Bend-Tech Dragon Alternative: RotaryCAM vs. Bend-Tech",
        "meta_description": "Factual comparison of RotaryCAM and Bend-Tech Dragon: standalone CAM for any 4-axis rotary plasma build ($199/$399 intro pricing until Jan 4, 2027) vs. turnkey proprietary tube plasma machines.",
        "has_lightbox": False,
    },
    {
        "slug": "sigmatube",
        "sidebar_label": "SigmaTUBE",
        "footer_label": "RotaryCAM vs. SigmaTUBE",
        "meta_title": "SigmaTUBE Tube CAM Alternative: RotaryCAM vs. SigmaTUBE",
        "meta_description": "Factual comparison of RotaryCAM and SigmaTUBE: standalone STEP/DXF plasma CAM at $199/$399 perpetual (intro pricing until Jan 4, 2027) vs. enterprise SOLIDWORKS-integrated 5-axis OEM tube CAM.",
        "has_lightbox": False,
    },
    {
        "slug": "tubest",
        "sidebar_label": "TubesT (Bochu)",
        "footer_label": "RotaryCAM vs. TubesT",
        "meta_title": "TubesT Plasma Alternative: RotaryCAM vs. TubesT",
        "meta_description": "RotaryCAM vs TubesT: plasma physics (THC auto-lock, IHS, True Hole, zero-bevel) and 21 open G-code profiles vs. Bochu FSCUT fiber laser nesting.",
        "has_lightbox": False,
    },
    {
        "slug": "flashcut",
        "sidebar_label": "FlashCut Pipe CAD/CAM",
        "footer_label": "RotaryCAM vs. FlashCut",
        "meta_title": "FlashCut Pipe CAD/CAM Alternative: RotaryCAM vs. FlashCut",
        "meta_description": "Factual comparison of RotaryCAM and FlashCut Pipe CAD/CAM: wizard single-joint pipe cutting and hardware lock-in vs. 3D multi-body STEP assemblies, weldment synthesis, and 19 open dialects at $199/$399 perpetual (intro pricing until Jan 4, 2027).",
        "has_lightbox": False,
    },
    {
        "slug": "lantek-flex3d",
        "sidebar_label": "Lantek Flex3d",
        "footer_label": "RotaryCAM vs. Lantek Flex3d",
        "meta_title": "Lantek Flex3d Alternative: RotaryCAM vs. Lantek Flex3d",
        "meta_description": "Factual comparison of RotaryCAM and Lantek Flex3d / Lantek Expert: enterprise quote-based multi-module suite vs. automated weldment synthesis and unified flat/rotary CAM at $399 perpetual (intro pricing until Jan 4, 2027).",
        "has_lightbox": False,
    },
    {
        "slug": "fastcam",
        "sidebar_label": "FastCAM / FastSHAPES",
        "footer_label": "RotaryCAM vs. FastCAM",
        "meta_title": "FastCAM & FastSHAPES Alternative: RotaryCAM vs. FastCAM",
        "meta_description": "Factual comparison of RotaryCAM and FastCAM / FastSHAPES: ~$849/yr+ 2D profile nesting & parametric shapes vs. direct 3D multi-body STEP weldment CAM, sheet unfolding, and perpetual offline pricing.",
        "has_lightbox": False,
    },
    {
        "slug": "almacam-tube",
        "sidebar_label": "AlmaCAM Tube",
        "footer_label": "RotaryCAM vs. AlmaCAM Tube",
        "meta_title": "AlmaCAM Tube Alternative: RotaryCAM vs. AlmaCAM Tube",
        "meta_description": "Factual comparison of RotaryCAM and AlmaCAM Tube (Almacam PASS): quote-only tiered industrial subscription vs. automated weldment synthesis, jigs, origami, and $399 perpetual Pro Shop CAM (intro pricing until Jan 4, 2027).",
        "has_lightbox": False,
    },
    {
        "slug": "qcad",
        "sidebar_label": "QCAD / QCAD/CAM",
        "footer_label": "RotaryCAM vs. QCAD/CAM",
        "meta_title": "QCAD/CAM Plasma Alternative: RotaryCAM vs. QCAD/CAM",
        "meta_description": "Factual comparison of RotaryCAM and QCAD / QCAD/CAM for CNC plasma cutting: 2D DXF drafting and JS posts vs. plasma cut charts, THC anti-dive, 3D STEP assemblies, and 4-axis rotary tube CAM.",
        "has_lightbox": False,
    },
]

from tutorials_data import TUTORIAL_CATEGORIES, TUTORIALS

# Authoritative Tutorial <-> Playwright E2E Spec map (relative to monorepo root).
# Enforced by `scripts/build_docs.py --verify` and stamped into each tutorial HTML
# via `<meta name="rotarycam:e2e-spec" content="...">` so tutorials, E2E tests,
# and `CAPTURE_DOCS_SHOTS=1` screenshots evolve together.
TUTORIAL_E2E_MAP = {
    "machine-configuration": {
        "specs": ["pipe-web/e2e/tutorial-01-machine-config.spec.mjs"],
    },
    "cut-path-configuration": {
        "specs": ["pipe-web/e2e/tutorial-02-cut-path-config.spec.mjs"],
    },
    "nesting": {
        "specs": [
            "pipe-web/e2e/tutorial-03-stick-nesting.spec.mjs",
            "pipe-web/e2e/nesting-workflow.spec.mjs",
        ],
    },
    "bending": {
        "specs": ["pipe-web/e2e/tutorial-04-bending.spec.mjs"],
    },
    "changelog": {
        "specs": ["pipe-web/e2e/tutorial-05-about-changelog.spec.mjs"],
    },
    "ai-autodetection": {
        "specs": ["pipe-web/e2e/tutorial-06-ai-autodetect.spec.mjs"],
    },
    "simcnc-motion-sync": {
        "specs": ["pipe-web/e2e/tutorial-07-simcnc-motion-sync.spec.mjs"],
    },
    "cut-charts-and-features": {
        "specs": ["pipe-web/e2e/tutorial-08-cut-charts-and-features.spec.mjs"],
    },
    "mcp-offline-workflows": {
        "specs": ["pipe-web/e2e/tutorial-09-mcp-offline-workflow.spec.mjs"],
    },
    "dxf-svg-flat-sheet": {
        "specs": [
            "pipe-web/e2e/tutorial-10-dxf-svg-imperial.spec.mjs",
            "pipe-web/e2e/flat-sheet-zoom-and-nest.spec.mjs",
        ],
    },
    "rotary-and-sheet-feedrates": {
        "specs": [],
        "exempt_reason": "Conceptual G94/G93/G20/G21 feedrate reference guide (no interactive UI workflow)",
    },
    "interactive-canvas-controls": {
        "specs": ["pipe-web/e2e/tutorial-12-interactive-canvas.spec.mjs"],
    },
    "flat-plate-pro-cutting": {
        "specs": ["pipe-web/e2e/tutorial-13-flat-pro-primitives.spec.mjs"],
    },
    "no-cad-wizard-and-tube-frames": {
        "specs": ["pipe-web/e2e/tutorial-14-no-cad-tube-frames.spec.mjs"],
    },
    "tube-wrap-and-open-profiles": {
        "specs": ["pipe-web/e2e/tutorial-15-tube-wrap-and-beams.spec.mjs"],
    },
    "custom-post-processors": {
        "specs": ["pipe-web/e2e/tutorial-16-custom-lua-post.spec.mjs"],
    },
    "sheet-indexing-and-g68-alignment": {
        "specs": ["pipe-web/e2e/tutorial-17-sheet-indexing-g68.spec.mjs"],
    },
    "shop-suite-quoting-and-batch": {
        "specs": [
            "pipe-web/e2e/shop-suite-quote.spec.mjs",
            "pipe-web/e2e/shop-suite-csv-bom.spec.mjs",
            "pipe-web/e2e/shop-suite-batch-zip.spec.mjs",
            "pipe-web/e2e/shop-suite-traveler-pdf.spec.mjs",
        ],
    },
    "recent-search-and-metadata": {
        "specs": ["pipe-web/e2e/tutorial-18-recent-search-metadata.spec.mjs"],
    },
    "tutorial-smart-cam": {
        "specs": ["pipe-web/e2e/smart-cam.spec.mjs"],
    },
    "tab-and-slot-joinery": {
        "specs": ["pipe-web/e2e/tutorial-19-tab-and-slot-joinery.spec.mjs"],
    },
    "sheet-metal-unfolding": {
        "specs": ["pipe-web/e2e/tutorial-20-sheet-metal-unfolding.spec.mjs"],
    },
    "photo-remnant-nesting": {
        "specs": ["pipe-web/e2e/tutorial-21-photo-remnant-nesting.spec.mjs"],
    },
    "weldment-fabrication-synthesis": {
        "specs": ["pipe-web/e2e/tutorial-22-weldment-synthesis.spec.mjs"],
    },
    "kerf-taper-calibration-coupon": {
        "specs": ["pipe-web/e2e/tutorial-23-kerf-taper-calibration.spec.mjs"],
    },
    "parametric-timeline": {
        "specs": [
            "pipe-web/e2e/tutorial-24-parametric-timeline.spec.mjs",
            "pipe-web/e2e/timeline-bar.spec.mjs",
        ],
    },
    "diagnostics-and-bug-reports": {
        "specs": ["pipe-web/e2e/tutorial-05-about-changelog.spec.mjs"],
    },
    "rotaryscript-syntax": {
        "specs": [],
        "exempt_reason": "RotaryScript (.rcam) browser Live Editor language reference guide (no desktop UI tutorial workflow)",
    },
}

for _t in TUTORIALS:
    _entry = TUTORIAL_E2E_MAP.get(_t["slug"], {})
    _t["e2e_specs"] = list(_entry.get("specs", []))
    _t["e2e_exempt_reason"] = _entry.get("exempt_reason")


def bootstrap_missing_page_templates():
    """Extract `<div class="docs-main">` body from existing docs/*.html files if .html.j2 doesn't exist yet."""
    PAGES_TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
    for t in TUTORIALS:
        j2_path = PAGES_TEMPLATE_DIR / f"{t['slug']}.html.j2"
        html_path = DOCS_OUT_DIR / t["filename"]
        if j2_path.exists() or not html_path.exists():
            continue
        raw = html_path.read_text(encoding="utf-8")
        # Extract everything between `<div class="docs-main">` and `<!-- Pagination -->`
        m = re.search(
            r'<div class="docs-main">\s*(.*?)\s*<!-- Pagination -->',
            raw,
            flags=re.DOTALL,
        )
        if not m:
            raise RuntimeError(f"Could not extract .docs-main body from {html_path}")
        body = m.group(1).strip()
        template_content = (
            '{% extends "tutorial_base.html.j2" %}\n\n'
            "{% block tutorial_body %}\n"
            f"        {body}\n"
            "{% endblock %}\n"
        )
        j2_path.write_text(template_content, encoding="utf-8")
        print(f"[bootstrap] Created template {j2_path.relative_to(ROOT_DIR)}")


SITE_BASE = "https://rotarycam.app"
DEFAULT_OG_IMAGE = f"{SITE_BASE}/assets/og-cad-inspection.jpg"
DEFAULT_OG_ALT = "RotaryCAM 3D CAD Tube Inspection and Feature Extraction"


def png_dimensions(png_path: Path):
    with open(png_path, "rb") as f:
        header = f.read(24)
    if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError(f"Invalid PNG header in {png_path}")
    return struct.unpack(">II", header[16:24])


def generate_sitemap(controllers, blog_posts=None):
    entries = [
        (f"{SITE_BASE}/", ROOT_DIR / "index.html"),
        (f"{SITE_BASE}/live-editor/", ROOT_DIR / "live-editor" / "index.html"),
        (f"{SITE_BASE}/plasma-thc.html", ROOT_DIR / "plasma-thc.html"),
        (f"{SITE_BASE}/hardware-ohmic.html", ROOT_DIR / "hardware-ohmic.html"),
        (f"{SITE_BASE}/build-guide.html", ROOT_DIR / "build-guide.html"),
        (f"{SITE_BASE}/changelog.html", ROOT_DIR / "changelog.html"),
        (f"{SITE_BASE}/blog/", ROOT_DIR / "blog" / "index.html"),
        (f"{SITE_BASE}/docs/", DOCS_OUT_DIR / "index.html"),
    ]
    for post in (blog_posts or []):
        entries.append((post["url"], post["output_path"]))
    for t in TUTORIALS:
        entries.append((f"{SITE_BASE}/docs/{t['filename']}", DOCS_OUT_DIR / t["filename"]))
    for c in controllers:
        entries.append(
            (
                f"{SITE_BASE}/docs/machine-configuration/{c['slug']}/",
                DOCS_OUT_DIR / "machine-configuration" / c["slug"] / "index.html",
            )
        )
    for cmp_page in COMPARE_PAGES:
        entries.append(
            (
                f"{SITE_BASE}/compare/{cmp_page['slug']}/",
                ROOT_DIR / "compare" / cmp_page["slug"] / "index.html",
            )
        )

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, path in entries:
        lastmod = datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
        lines.extend(
            [
                "  <url>",
                f"    <loc>{loc}</loc>",
                f"    <lastmod>{lastmod}</lastmod>",
                "  </url>",
            ]
        )
    lines.append("</urlset>\n")
    sitemap_path = ROOT_DIR / "sitemap.xml"
    sitemap_path.write_text("\n".join(lines), encoding="utf-8")
    print(f"[build] Generated sitemap.xml ({len(entries)} URLs)")


def enrich_tutorial_categories():
    cat_by_id = {c["id"]: c for c in TUTORIAL_CATEGORIES}
    grouped = {c["id"]: [] for c in TUTORIAL_CATEGORIES}
    for t in TUTORIALS:
        cat_id = t["category"]
        if cat_id not in cat_by_id:
            raise ValueError(f"Unknown category '{cat_id}' for tutorial '{t['slug']}'")
        grouped[cat_id].append(t)

    categories_out = []
    ordered_tutorials = []
    for c in TUTORIAL_CATEGORIES:
        items = sorted(grouped[c["id"]], key=lambda x: x["order"])
        seen_orders = set()
        for t in items:
            if t["order"] in seen_orders:
                raise ValueError(f"Duplicate order {t['order']} in category '{c['id']}'")
            seen_orders.add(t["order"])
            t["cat_num"] = c["cat_num"]
            t["cat_short"] = c["short"]
            t["cat_title"] = c["title"]
            t["cat_total"] = len(items)
            t["code"] = f"{c['cat_num']}.{t['order']}"
        categories_out.append({**c, "tutorials": items})
        ordered_tutorials.extend(items)
    TUTORIALS[:] = ordered_tutorials
    return categories_out


# Canonical mapping from controller doc slug to built-in Lua post-processor file
CONTROLLER_LUA_POST_MAP = {
    "Acorn": "centroid_acorn.lua",
    "CommandCNC": "candcnc_commandcnc.lua",
    "EdingCNC": "edingcnc.lua",
    "FireControl": "langmuir_firecontrol.lua",
    "FlashCut": "flashcut.lua",
    "GenericG94": "generic_g94.lua",
    "grblHAL": "grblhal.lua",
    "HyperthermEIA": "hypertherm_eia.lua",
    "LinuxCNC": "linuxcnc_qtplasmac.lua",
    "Mach3": "mach3.lua",
    "Mach4": "mach4_ess.lua",
    "MASSO": "masso_g3.lua",
    "MyPlasm": "myplasm_cnc.lua",
    "PlanetCNC": "planetcnc.lua",
    "SimCNC": "simcnc.lua",
    "StarfireFangling": "starfire_fangling.lua",
    "TorchmateVMD": "torchmate_vmd.lua",
    "UCCNC": "uccnc.lua",
    "WinCNC": "shopsabre_wincnc.lua",
}


def sync_controller_lua_posts():
    src_dir = ROOT_DIR.parent / "pipe-web" / "assets" / "post_processors"
    dest_dir = DOCS_OUT_DIR / "assets" / "post_processors"
    if not src_dir.is_dir():
        return
    dest_dir.mkdir(parents=True, exist_ok=True)
    for slug, filename in sorted(CONTROLLER_LUA_POST_MAP.items()):
        src_path = src_dir / filename
        if not src_path.is_file():
            print(f"[ERROR] Missing source Lua post for '{slug}': {src_path}", file=sys.stderr)
            sys.exit(1)
        shutil.copyfile(src_path, dest_dir / filename)
    print(f"[build] Synced {len(CONTROLLER_LUA_POST_MAP)} built-in .lua posts to docs/assets/post_processors/")


def enrich_controller_statuses(controllers):
    """Apply canonical dialect verification status labels (no Beta on 5 top-tier dialects)."""
    top_tier_no_beta = {"LinuxCNC", "grblHAL", "FireControl"}
    verified = {"SimCNC", "FlashCut"}
    for c in controllers:
        slug = c["slug"]
        if c.get("is_scribing"):
            c["status_label"] = ""
            c["status_table_label"] = "Multi-Tool Guide"
            c["status_pill_class"] = "cyan"
            c["show_status_in_hero"] = False
        elif slug in verified:
            c["status_label"] = "Hardware Verified"
            c["status_table_label"] = "Hardware Verified"
            c["status_pill_class"] = "emerald"
            c["show_status_in_hero"] = slug != "SimCNC"
        elif slug in top_tier_no_beta:
            c["status_label"] = ""
            c["status_table_label"] = "Supported"
            c["status_pill_class"] = ""
            c["show_status_in_hero"] = False
        elif slug == "Mach4":
            c["status_label"] = "TMC3in1: Spec-Verified (Dry-Run First)"
            c["status_table_label"] = "ESS: Supported &middot; TMC3in1: Spec-Verified (Dry-Run First)"
            c["status_pill_class"] = "amber"
            c["show_status_in_hero"] = True
        else:
            c["status_label"] = "Spec-Verified (Dry-Run First)"
            c["status_table_label"] = "Spec-Verified (Dry-Run First)"
            c["status_pill_class"] = "amber"
            c["show_status_in_hero"] = True


def build_all_docs(include_future: bool = False):
    bootstrap_missing_page_templates()
    sync_controller_lua_posts()
    live_editor_sync.sync_live_editor_lua_posts(ROOT_DIR)
    live_editor_sync.sync_live_editor_simulator(ROOT_DIR)
    enrich_controller_statuses(controllers_data.CONTROLLERS)
    tutorial_categories = enrich_tutorial_categories()

    for t in TUTORIALS:
        thumb = t.get("hub_thumb")
        if thumb:
            w, h = png_dimensions(DOCS_OUT_DIR / thumb)
            t["hub_thumb_webp"] = thumb[:-4] + ".webp"
            t["hub_thumb_width"] = w
            t["hub_thumb_height"] = h

    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader([str(TEMPLATES_DIR), str(PAGES_TEMPLATE_DIR), str(ROOT_DIR / "templates")]),
        autoescape=False,
        keep_trailing_newline=True,
    )

    total_tutorials = len(TUTORIALS)
    total_steps = sum(t["steps_count"] for t in TUTORIALS)
    total_controllers = sum(1 for c in controllers_data.CONTROLLERS if not c.get("is_scribing"))
    total_profiles = 21

    # 1. Render docs/index.html
    index_page = {
        "slug": "index",
        "meta_title": "RotaryCAM Docs | 4-Axis Rotary & Flat-Sheet Plasma Guides",
        "meta_description": "Step-by-step RotaryCAM guides for 4-axis tube cutting, zero-bevel copes, stick nesting, DXF/SVG flat sheets, cut charts, and CNC controller setup.",
        "has_lightbox": False,
    }
    index_tmpl = env.get_template("pages/index.html.j2")
    index_html = index_tmpl.render(
        page=index_page,
        tutorials=TUTORIALS,
        tutorial_categories=tutorial_categories,
        compare_pages=COMPARE_PAGES,
        controllers=controllers_data.CONTROLLERS,
        total_tutorials=total_tutorials,
        total_steps=total_steps,
        total_controllers=total_controllers,
        total_profiles=total_profiles,
        css_version=CSS_VERSION,
        version=VERSION,
        beta_label=BETA_LABEL,
        footer_tech_strip=FOOTER_TECH_STRIP,
        docs_prefix="",
        root_prefix="../",
        canonical_url=f"{SITE_BASE}/docs/",
        og_type="website",
        og_image=DEFAULT_OG_IMAGE,
        og_image_alt=DEFAULT_OG_ALT,
    )
    (DOCS_OUT_DIR / "index.html").write_text(index_html, encoding="utf-8")
    print(f"[build] Rendered docs/index.html ({total_tutorials} workflows, {total_steps} steps)")

    # 2. Render each tutorial page
    for idx, t in enumerate(TUTORIALS):
        prev_t = TUTORIALS[idx - 1] if idx > 0 else None
        next_t = TUTORIALS[idx + 1] if idx + 1 < total_tutorials else None
        tmpl = env.get_template(f"pages/{t['slug']}.html.j2")
        if t.get("hub_thumb"):
            thumb_path = DOCS_OUT_DIR / t["hub_thumb"]
            og_jpg = thumb_path.with_name(f"og-{thumb_path.stem}.jpg")
            if og_jpg.exists():
                og_img = f"{SITE_BASE}/docs/{og_jpg.relative_to(DOCS_OUT_DIR).as_posix()}"
            else:
                og_img = f"{SITE_BASE}/docs/{t['hub_thumb']}"
        else:
            og_img = DEFAULT_OG_IMAGE
        og_alt = t.get("hub_thumb_alt") or DEFAULT_OG_ALT
        rendered = tmpl.render(
            page=t,
            tutorials=TUTORIALS,
            tutorial_categories=tutorial_categories,
            compare_pages=COMPARE_PAGES,
            controllers=controllers_data.CONTROLLERS,
            xml_warnings=controllers_data.XML_IMPORT_WARNINGS,
            total_tutorials=total_tutorials,
            total_steps=total_steps,
            total_controllers=total_controllers,
            total_profiles=total_profiles,
            prev_tutorial=prev_t,
            next_tutorial=next_t,
            css_version=CSS_VERSION,
            version=VERSION,
            beta_label=BETA_LABEL,
            footer_tech_strip=FOOTER_TECH_STRIP,
            docs_prefix="",
            root_prefix="../",
            canonical_url=t.get("canonical_url") or f"{SITE_BASE}/docs/{t['filename']}",
            og_type="article",
            og_image=og_img,
            og_image_alt=og_alt,
        )
        out_path = DOCS_OUT_DIR / t["filename"]
        out_path.write_text(rendered, encoding="utf-8")
        print(f"[build] Rendered docs/{t['filename']} ({t['cat_short']} {t['code']} of {t['cat_total']})")

    # 3. Render dedicated controller subpages under docs/machine-configuration/<Slug>/index.html
    controllers = controllers_data.CONTROLLERS
    ctrl_tmpl = env.get_template("controller_detail.html.j2")
    for idx, c in enumerate(controllers):
        prev_c = controllers[idx - 1] if idx > 0 else None
        next_c = controllers[idx + 1] if idx + 1 < len(controllers) else None
        ctrl_page = {
            "slug": f"machine-configuration-{c['slug']}",
            "parent_slug": "machine-configuration",
            "code": "1.1",
            "meta_title": c["meta_title"],
            "meta_description": c["meta_description"],
            "has_lightbox": False,
        }
        rendered = ctrl_tmpl.render(
            page=ctrl_page,
            controller=c,
            lua_post_filename=CONTROLLER_LUA_POST_MAP.get(c["slug"]),
            controller_xml_faq=controllers_data.XML_IMPORT_WARNINGS.get(c["slug"]),
            all_controllers=controllers,
            prev_controller=prev_c,
            next_controller=next_c,
            tutorials=TUTORIALS,
            tutorial_categories=tutorial_categories,
            compare_pages=COMPARE_PAGES,
            total_tutorials=total_tutorials,
            total_steps=total_steps,
            total_controllers=total_controllers,
            total_profiles=total_profiles,
            css_version=CSS_VERSION,
            version=VERSION,
            beta_label=BETA_LABEL,
            footer_tech_strip=FOOTER_TECH_STRIP,
            docs_prefix="../../",
            root_prefix="../../../",
            canonical_url=f"{SITE_BASE}/docs/machine-configuration/{c['slug']}/",
            og_type="article",
            og_image=DEFAULT_OG_IMAGE,
            og_image_alt=f"{c['name']} Setup and Cut Cycle in RotaryCAM",
        )
        out_dir = DOCS_OUT_DIR / "machine-configuration" / c["slug"]
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = out_dir / "index.html"
        out_path.write_text(rendered, encoding="utf-8")
        print(f"[build] Rendered docs/machine-configuration/{c['slug']}/index.html")

    # 3b. Render comparison pages under compare/<slug>/index.html
    for cmp_page in COMPARE_PAGES:
        cmp_tmpl = env.get_template(f"compare/{cmp_page['slug']}.html.j2")
        rendered = cmp_tmpl.render(
            page=cmp_page,
            tutorials=TUTORIALS,
            tutorial_categories=tutorial_categories,
            compare_pages=COMPARE_PAGES,
            total_tutorials=total_tutorials,
            total_steps=total_steps,
            total_controllers=total_controllers,
            total_profiles=total_profiles,
            css_version=CSS_VERSION,
            version=VERSION,
            beta_label=BETA_LABEL,
            footer_tech_strip=FOOTER_TECH_STRIP,
            docs_prefix="../../docs/",
            root_prefix="../../",
            canonical_url=f"{SITE_BASE}/compare/{cmp_page['slug']}/",
            og_type="article",
            og_image=DEFAULT_OG_IMAGE,
            og_image_alt=DEFAULT_OG_ALT,
        )
        out_dir = ROOT_DIR / "compare" / cmp_page["slug"]
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = out_dir / "index.html"
        out_path.write_text(rendered, encoding="utf-8")
        print(f"[build] Rendered compare/{cmp_page['slug']}/index.html")

    # 3c. Render static blog (/blog/, /blog/<slug>/, /blog/feed.xml)
    blog_common_ctx = {
        "tutorials": TUTORIALS,
        "tutorial_categories": tutorial_categories,
        "compare_pages": COMPARE_PAGES,
        "total_tutorials": total_tutorials,
        "total_steps": total_steps,
        "total_controllers": total_controllers,
        "total_profiles": total_profiles,
        "css_version": CSS_VERSION,
        "version": VERSION,
        "preview_version": PREVIEW_VERSION,
        "beta_label": BETA_LABEL,
        "footer_tech_strip": FOOTER_TECH_STRIP,
    }
    blog_posts = blog_builder.build_blog(
        env=env,
        root_dir=ROOT_DIR,
        common_ctx=blog_common_ctx,
        site_base=SITE_BASE,
        default_og_image=DEFAULT_OG_IMAGE,
        default_og_alt=DEFAULT_OG_ALT,
        include_future=include_future,
    )
    conversion_pages.build_conversion_pages(env, ROOT_DIR, blog_common_ctx, SITE_BASE, DEFAULT_OG_IMAGE, DEFAULT_OG_ALT)

    # 4. Generate sitemap.xml covering all pages
    generate_sitemap(controllers, blog_posts)
    # 5. Sync canonical version across version.js & static top-level pages
    version.sync_static_versions(ROOT_DIR, VERSION, BETA_LABEL, preview=PREVIEW_VERSION)
    return blog_posts


def controller_subpage_paths():
    return [
        DOCS_OUT_DIR / "machine-configuration" / c["slug"] / "index.html"
        for c in controllers_data.CONTROLLERS
    ]


def compare_page_paths():
    return [
        ROOT_DIR / "compare" / c["slug"] / "index.html"
        for c in COMPARE_PAGES
    ]


def site_html_files(blog_posts=None):
    top = ["index.html", "build-guide.html", "changelog.html", "plasma-thc.html", "hardware-thc.html", "hardware-ohmic.html"]
    return (
        [ROOT_DIR / name for name in top]
        + [ROOT_DIR / "live-editor" / "index.html"]
        + [DOCS_OUT_DIR / "index.html"]
        + [DOCS_OUT_DIR / t["filename"] for t in TUTORIALS]
        + controller_subpage_paths()
        + compare_page_paths()
        + conversion_pages.conversion_page_paths(ROOT_DIR)
        + blog_builder.blog_html_paths(ROOT_DIR, blog_posts or [])
    )


def verify_links_and_assets(blog_posts=None):
    html_files = site_html_files(blog_posts)

    missing = []
    non_canonical_index = []
    checked = 0
    for f in html_files:
        text = f.read_text(encoding="utf-8")
        for attr, val in re.findall(r'(href|src|srcset)="([^"]+)"', text):
            candidates = [part.strip().split()[0] for part in val.split(",")] if attr == "srcset" else [val]
            for item in candidates:
                if not item or item.startswith(("mailto:", "#", "javascript:", "data:")):
                    continue
                clean = item.split("#")[0].split("?")[0]
                if not clean:
                    continue
                if attr == "href" and (
                    clean == "index.html"
                    or clean.endswith("/index.html")
                ) and (
                    not clean.startswith(("http://", "https://"))
                    or clean.startswith(f"{SITE_BASE}/")
                ):
                    non_canonical_index.append((f.relative_to(ROOT_DIR), item))
                if item.startswith(("http://", "https://")):
                    continue
                target = (f.parent / clean).resolve()
                checked += 1
                if not target.exists():
                    missing.append((f.relative_to(ROOT_DIR), attr, item, target))

    if missing:
        for src_file, attr, val, target in missing:
            print(f"[ERROR] Broken {attr}=\"{val}\" in {src_file} -> {target}", file=sys.stderr)
        sys.exit(1)
    if non_canonical_index:
        for src_file, val in non_canonical_index:
            print(
                f"[ERROR] Non-canonical index.html link href=\"{val}\" in {src_file} "
                f"(use trailing-slash directory URL instead, e.g. './', '../', or '/docs/')",
                file=sys.stderr,
            )
        sys.exit(1)
    print(f"[verify] Verified {checked} internal href/src/srcset references across {len(html_files)} HTML files: 0 broken links, 0 non-canonical index.html links!")


def verify_zero_em_dashes(blog_posts=None):
    extra = [ROOT_DIR / "assets" / "theme.css", DOCS_OUT_DIR / "docs.css", ROOT_DIR / "live-editor" / "live-editor.css", ROOT_DIR / "blog" / "blog.css", ROOT_DIR / "blog" / "feed.xml", ROOT_DIR / "assets" / "conversion.css", ROOT_DIR / "assets" / "email-capture.css"]
    html_files = site_html_files(blog_posts) + extra + sorted((ROOT_DIR / "blog" / "posts").glob("*.md"))

    # Copywriting Rule #5: strictly ban em-dashes
    em_dash_pattern = re.compile(rf"([{chr(8212)}]|&{'md' + 'ash'};|&{'#82' + '12'};|&{'#x20' + '14'};)")
    violations = []
    checked_files = 0
    for f in html_files:
        if not f.exists():
            continue
        checked_files += 1
        text = f.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), start=1):
            m = em_dash_pattern.search(line)
            if m:
                violations.append((f.relative_to(ROOT_DIR), line_no, m.group(1), line.strip()))

    if violations:
        for rel_path, line_no, sym, line in violations:
            print(f"[ERROR] Copywriting Rule #5 violation (em-dash '{sym}') in {rel_path}:{line_no}: {line[:100]}", file=sys.stderr)
        sys.exit(1)
    print(f"[verify] Copywriting Rule #5 verified: 0 em-dashes across {checked_files} HTML files!")


def verify_cut_cycle_dom():
    code_re = re.compile(r'<code class="cut-stage-code">(.*?)</code>', re.S)
    col_re = re.compile(r'<div class="cut-stage-col" data-phase="([1-6])">')
    checked = 0
    for f in controller_subpage_paths():
        text = f.read_text(encoding="utf-8")
        checked += 1
        phases = col_re.findall(text)
        if phases != ["1", "2", "3", "4", "5", "6"]:
            print(f"[ERROR] Expected phases 1..6 in {f.relative_to(ROOT_DIR)}, got {phases}", file=sys.stderr)
            sys.exit(1)
        for m in code_re.finditer(text):
            inner = m.group(1)
            if "<" in inner or ">" in inner:
                print(f"[ERROR] Unescaped '<' or '>' inside .cut-stage-code in {f.relative_to(ROOT_DIR)}: {inner}", file=sys.stderr)
                sys.exit(1)
    print(f"[verify] Verified 6-phase cut-cycle DOM & escaped G-code placeholders across {checked} controller pages!")


def verify_tutorial_e2e_map():
    """Verify every tutorial is mapped to Playwright E2E spec(s) (or explicitly exempt) and specs exist on disk."""
    repo_root = ROOT_DIR.parent
    has_pipe_web = (repo_root / "pipe-web" / "e2e").is_dir()
    mapped_tutorials = 0
    exempt_tutorials = 0
    total_specs = set()
    errors = []

    for t in TUTORIALS:
        slug = t["slug"]
        specs = t.get("e2e_specs") or []
        exempt = t.get("e2e_exempt_reason")
        if not specs and not exempt:
            errors.append(f"Tutorial '{slug}' is missing an entry in TUTORIAL_E2E_MAP (provide specs or exempt_reason).")
            continue
        if exempt:
            exempt_tutorials += 1
        else:
            mapped_tutorials += 1
            for spec_rel in specs:
                total_specs.add(spec_rel)
                if has_pipe_web and not (repo_root / spec_rel).is_file():
                    errors.append(f"Tutorial '{slug}' references missing E2E spec: {spec_rel}")

        # Verify generated HTML carries the machine-readable annotation
        html_path = DOCS_OUT_DIR / t["filename"]
        html_text = html_path.read_text(encoding="utf-8")
        if specs:
            for spec_rel in specs:
                expected_meta = f'<meta name="rotarycam:e2e-spec" content="{spec_rel}" />'
                if expected_meta not in html_text:
                    errors.append(f"Generated {t['filename']} is missing annotation: {expected_meta}")
        elif exempt:
            if '<meta name="rotarycam:e2e-exempt"' not in html_text:
                errors.append(f"Generated {t['filename']} is missing rotarycam:e2e-exempt annotation")

    if errors:
        for err in errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        sys.exit(1)

    disk_note = " (all spec files verified on disk)" if has_pipe_web else " (standalone repo; skipped disk check)"
    print(
        f"[verify] Verified Tutorial <-> E2E map: {mapped_tutorials} tutorials -> {len(total_specs)} unique Playwright specs, "
        f"{exempt_tutorials} exempt{disk_note}!"
    )


def verify_controller_lua_posts():
    src_dir = ROOT_DIR.parent / "pipe-web" / "assets" / "post_processors"
    dest_dir = DOCS_OUT_DIR / "assets" / "post_processors"
    has_src = src_dir.is_dir()
    errors = []

    for slug, filename in sorted(CONTROLLER_LUA_POST_MAP.items()):
        dest_path = dest_dir / filename
        if not dest_path.is_file():
            errors.append(
                f"Missing synced Lua post for '{slug}' at {dest_path.relative_to(ROOT_DIR)}. "
                "Run `python3 scripts/build_docs.py` from pipe-landing/ to copy from ../pipe-web/assets/post_processors/."
            )
            continue
        if has_src:
            src_path = src_dir / filename
            if not src_path.is_file():
                errors.append(f"Missing canonical source Lua post for '{slug}': {src_path}")
                continue
            if dest_path.read_bytes() != src_path.read_bytes():
                errors.append(
                    f"Drifted Lua post for '{slug}': {dest_path.relative_to(ROOT_DIR)} differs from {src_path}. "
                    "Run `python3 scripts/build_docs.py` from pipe-landing/ to resync."
                )

    if errors:
        for err in errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        sys.exit(1)

    parity_note = " (byte-for-byte parity with ../pipe-web/assets/post_processors/)" if has_src else " (standalone repo; skipped pipe-web byte comparison)"
    print(f"[verify] Verified {len(CONTROLLER_LUA_POST_MAP)} controller .lua post downloads in docs/assets/post_processors/{parity_note}!")


if __name__ == "__main__":
    include_future = "--include-future" in sys.argv
    built_blog_posts = build_all_docs(include_future=include_future)
    if "--verify" in sys.argv:
        verify_links_and_assets(built_blog_posts)
        verify_zero_em_dashes(built_blog_posts)
        verify_cut_cycle_dom()
        verify_tutorial_e2e_map()
        verify_controller_lua_posts()
        live_editor_sync.verify_live_editor_lua_posts(ROOT_DIR)
        live_editor_sync.verify_live_editor_simulator(ROOT_DIR)
        version.verify_version_consistency(ROOT_DIR, VERSION, BETA_LABEL, preview=PREVIEW_VERSION)
        blog_builder.verify_blog(ROOT_DIR, built_blog_posts, SITE_BASE)
