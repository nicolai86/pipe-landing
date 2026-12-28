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
TEMPLATES_DIR = ROOT_DIR / "templates" / "docs"
PAGES_TEMPLATE_DIR = TEMPLATES_DIR / "pages"
DOCS_OUT_DIR = ROOT_DIR / "docs"

CSS_VERSION = "20261228b"
VERSION = version.resolve_version()
BETA_LABEL = version.beta_label(VERSION)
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

# Fixed documentation categories (per-category ordering; NEVER use one global 01..NN order
# and NEVER rename existing tutorial URL slugs for SEO stability).
TUTORIAL_CATEGORIES = [
    {
        "id": "setup",
        "cat_num": 1,
        "short": "SETUP",
        "title": "Machine Setup & G-Code",
        "desc": "Kinematics, cut charts, feedrate math, controller wiring, and custom Lua posts.",
    },
    {
        "id": "flat-sheet",
        "cat_num": 2,
        "short": "FLAT SHEET",
        "title": "Flat Sheet Cutting",
        "desc": "DXF/SVG nesting, pro plate primitives, oversized sheet indexing, and canvas tweaking.",
    },
    {
        "id": "rotary",
        "cat_num": 3,
        "short": "ROTARY",
        "title": "Rotary & 3D Tube Cutting",
        "desc": "3D STEP assemblies, AI autodetection, tube frames, stick nesting, bending, wrapping, and Smart CAM.",
    },
    {
        "id": "business",
        "cat_num": 4,
        "short": "SHOP",
        "title": "Shop Management & Automation",
        "desc": "Quoting, CSV BOMs, batch export, job search and metadata, offline MCP, and diagnostics.",
    },
]

# Central single-source-of-truth registry of all documentation tutorials
TUTORIALS = [
    {
        "category": "setup",
        "order": 1,
        "slug": "machine-configuration",
        "filename": "machine-configuration.html",
        "nav_short": "Machine",
        "sidebar_label": "Machine Configuration",
        "footer_label": "Machine Configuration",
        "breadcrumb_title": "Basic Machine Configuration",
        "meta_title": "Basic Machine Configuration | RotaryCAM Docs",
        "meta_description": "Set up 4-axis plasma kinematics, X/Y/Z/A velocity limits, G94/G93 dialects, synchronous THC locking, and zero-bevel defaults across 19 controllers.",
        "hero_title_html": 'Basic <span class="text-gradient-amber">Machine Configuration</span>',
        "hero_subtitle_html": 'How to configure your 4-axis rotary plasma kinematics, controller G-code dialect (<code class="mono">G94</code> vs. <code class="mono">G93</code> inverse-time), synchronous Torch Height Control (THC) locking, default cut compensation profiles, and drop-in post-processors for all 19 supported controllers (21 built-in profiles).',
        "steps_count": 7,
        "steps_label": "7 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Persistence:</strong> Multi-Profile Saved Across Restarts"},
            {"style": "", "html": "<strong>Applies To:</strong> 19 Dialects (21 Profiles) • LinuxCNC • CommandCNC • FireControl • Torchmate VMD • MyPlasm • Hypertherm EIA • Starfire/Fangling • Mach4 • MASSO • Mach3 • Acorn • grblHAL • UCCNC • FlashCut • EdingCNC • PlanetCNC • WinCNC • SimCNC • Generic RS-274"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Open Machine Profiles Modal"},
            {"id": "step-2", "badge": "02", "label": "Axis Kinematics &amp; Physical Limits"},
            {"id": "step-3", "badge": "03", "label": "Controller Dialect &amp; Post-Processor"},
            {"id": "step-4", "badge": "04", "label": "THC Lock/Unlock &amp; Hardware"},
            {"id": "step-5", "badge": "05", "label": "Zero-Bevel Defaults &amp; Saving"},
            {"id": "step-6", "badge": "06", "label": "Supported CNC Controllers Setup"},
            {"id": "import-warnings-faq", "badge": "07", "label": "XML Import Warnings FAQ"},
        ],
        "pagination_title": "Basic Machine Configuration",
        "pagination_desc": "Configure axis limits, G94/G93 dialects & synchronous THC locks",
        "hub_thumb": "assets/machine-config-2-limits.png",
        "hub_thumb_alt": "RotaryCAM Machine Profiles & Kinematics Modal",
        "hub_title": "Basic Machine Configuration",
        "hub_desc": "Configure your 4-axis CNC plasma kinematics, controller dialect (G94 vs. G93 inverse-time), synchronous Torch Height Control (THC) locking, default zero-bevel &amp; corner-loop parameters, and drop-in controller post-processors.",
        "hub_topics": [
            "Velocity, acceleration, jerk &amp; Safe Z clearance limits",
            "Rotary axis orientation (Along X vs. Y) &amp; 4 chuck travel modes",
            "Flat sheet orientation (0° vs. 90° CCW) &amp; 6 work zero origins",
            "19 Controller Dialects (21 Profiles): QTPlasmaC, CommandCNC, FireControl, Torchmate VMD, MyPlasm, Hypertherm EIA, Starfire/Fangling, Mach4, MASSO, Mach3, Acorn, grblHAL, UCCNC, FlashCut, EdingCNC, PlanetCNC, WinCNC, SimCNC &amp; Generic RS-274",
            "Synchronous M62/M63 THC locking &amp; 60% small-hole bolt speed",
            "Hardware motor polarity (Invert X/Y/A) &amp; air-scribe setup",
        ],
        "hub_cta_right": "8 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "setup",
        "order": 2,
        "slug": "cut-charts-and-features",
        "filename": "cut-charts-and-features.html",
        "nav_short": "Cut Charts",
        "sidebar_label": "Cut Charts & Feature Toggles",
        "footer_label": "Cut Charts & Feature Toggles",
        "breadcrumb_title": "Plasma Cut Charts & Feature Toggling",
        "meta_title": "Plasma Cut Charts & Feature Toggles | RotaryCAM Docs",
        "meta_description": "Browse 1,025 plasma cut presets for Hypertherm SYNC, Duramax, and air plasma, import or export CSV charts, auto-match wall thickness, and omit holes.",
        "hero_title_html": 'Plasma Cut Charts, Torch Settings &amp; <span class="text-gradient-amber">Feature Toggling</span>',
        "hero_subtitle_html": 'How to utilize RotaryCAM&rsquo;s 1,025 built-in cut presets across 3 plasma torch families (Hypertherm SYNC 3.2&nbsp;mm, Hypertherm Duramax 1.5&nbsp;mm, and Generic Air Plasma 1.5&nbsp;mm), import and export shop cut charts via unit-aware CSV, match cut parameters automatically to detected STEP wall thickness, create and edit custom shop presets, and selectively toggle holes, slots, or cutouts without touching CAD.',
        "steps_count": 7,
        "steps_label": "7 Steps • Visual Guide",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Cut Charts:</strong> 1,025 Factory Presets Across 3 Torch Families + CSV Import/Export"},
            {"style": "", "html": "<strong>Interactive CAD:</strong> Omit Holes &amp; Slots Without CAD Redraw"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Open Cut Charts Manager"},
            {"id": "step-2", "badge": "02", "label": "Browse &amp; Filter 3 Factory Torch Families"},
            {"id": "step-3", "badge": "03", "label": "Edit Parameters &amp; Add Custom Presets"},
            {"id": "step-4", "badge": "04", "label": "Import &amp; Export Cut Charts via CSV"},
            {"id": "step-5", "badge": "05", "label": "Inspect Automatic Wall-Thickness Matching"},
            {"id": "step-6", "badge": "06", "label": "Toggle Contours in Single Part Inspection"},
            {"id": "step-7", "badge": "07", "label": "Verify Omitted Toolpaths &amp; Live G-Code"},
        ],
        "pagination_title": "Plasma Cut Charts & Feature Toggles",
        "pagination_desc": "1,025 presets across 3 torch families, CSV import/export, wall-thickness auto-matching & selective hole omission",
        "hub_thumb": "assets/cut-charts-2-modal.png",
        "hub_thumb_alt": "RotaryCAM Hypertherm Cut Charts Manager and Parameter Editor",
        "hub_title": "Plasma Cut Charts &amp; Feature Toggles",
        "hub_desc": "Browse 1,025 factory cut charts across Hypertherm SYNC, Hypertherm Duramax, and Generic Air Plasma, import/export tuned shop spreadsheets via unit-aware CSV, match feedrates and voltages automatically to your tube's wall thickness, tweak cut parameters on the fly, and omit secondary holes or slots with a single click.",
        "hub_topics": [
            "1,025 built-in presets across 3 torch families (Hypertherm SYNC, Duramax, Generic Air Plasma)",
            "Unit-aware CSV import and export with smart header detection and non-destructive upsert",
            "Automatic STEP wall-thickness matching with manual override and standoff pairing",
            "Selective feature toggling (holes/slots/notches) with live G-code updates",
        ],
        "hub_cta_right": "7-Step Visual Guide",
        "has_lightbox": True,
    },
    {
        "category": "setup",
        "order": 3,
        "slug": "rotary-and-sheet-feedrates",
        "filename": "rotary-and-sheet-feedrates.html",
        "nav_short": "Feedrates",
        "sidebar_label": "G94, G93 & G20/G21 Feeds",
        "footer_label": "Rotary & Sheet Feedrates",
        "breadcrumb_title": "Understanding G94, G93 Inverse-Time & G20/G21 Feedrates",
        "meta_title": "G94, G93 Inverse-Time & G20/G21 Feeds | RotaryCAM Docs",
        "meta_description": "Learn why flat-sheet G94 F drops 25.4x in inches while rotary G93 F stays constant, plus SimCNC 4D vector scaling and G-code checks before cutting.",
        "hero_title_html": 'Understanding <span class="text-gradient-amber">G94, G93 Inverse-Time &amp; G20/G21 Feedrates</span>',
        "hero_subtitle_html": 'Why flat-sheet <code class="mono">F</code> numbers drop by <code class="mono">25.4&times;</code> when switching from <code class="mono">mm</code> to <code class="mono">inches</code>, why rotary <code class="mono">G93</code> <code class="mono">F</code> numbers stay 100% identical, how SimCNC 4D trajectory spoofing works, and how to verify G-code before striking an arc.',
        "steps_count": 5,
        "steps_label": "5 Sections",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Kinematics Modes:</strong> G94 Distance/Min • G93 Inverse-Time (1/Min) • SimCNC 4D Vector"},
            {"style": "", "html": "<strong>Units &amp; Controllers:</strong> Native G20 (in / IPM) &amp; G21 (mm / mm/min) • All 19 Supported Controllers"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Why Torch Surface Speed Controls Cut Quality"},
            {"id": "step-2", "badge": "02", "label": "G94 Units-Per-Minute (Plate &amp; 3-Axis Y-Wrap)"},
            {"id": "step-3", "badge": "03", "label": "G93 Inverse-Time (Why G20 &amp; G21 F Are Identical)"},
            {"id": "step-4", "badge": "04", "label": "SimCNC 4D Vector Spoofed G94"},
            {"id": "step-5", "badge": "05", "label": "Shop-Floor Cheat Sheet Across All Controllers"},
        ],
        "pagination_title": "Understanding G94, G93 & G20/G21 Feedrates",
        "pagination_desc": "Master G94 distance/min, G93 inverse-time math, SimCNC 4D vector scaling, and Imperial/Metric units",
        "hub_thumb": "assets/dxf-svg-5-imperial-sim.png",
        "hub_thumb_alt": "RotaryCAM 3D Torch Simulation with Imperial G20 and Metric G21 Feedrates",
        "hub_title": "Understanding G94, G93 &amp; G20/G21 Feedrates",
        "hub_desc": "Understand what your CNC controller is doing with feedrates: why flat-sheet F drops 25.4&times; in inches (G20) while 4-axis rotary G93 F stays identical, how SimCNC calculates 4D XYZ+A vector velocity, and how to verify G-code before striking an arc.",
        "hub_topics": [
            "Surface torch travel speed vs. kerf width, dross &amp; bevel angle",
            "G94 distance-per-minute on flat plate &amp; 3-axis Y-wrapped round pipe",
            "G93 inverse-time math: why `speed &divide; distance` cancels the 25.4 unit factor",
            "SimCNC 4D trajectory spoofing: 4D vector scaling vs. pure-A deg/min spins",
            "Shop-floor controller matrix for all 19 supported CNC plasma posts",
        ],
        "hub_cta_right": "Math & G-Code Reference",
        "has_lightbox": False,
    },
    {
        "category": "setup",
        "order": 4,
        "slug": "simcnc-motion-sync",
        "filename": "simcnc-motion-sync.html",
        "nav_short": "SimCNC",
        "sidebar_label": "SimCNC Motion-Sync & 3D Ramp",
        "footer_label": "SimCNC Motion-Sync & Ramp",
        "breadcrumb_title": "SimCNC Motion-Synchronized Torch & 3D Ramp Lead-Ins",
        "meta_title": "SimCNC Motion-Sync Torch & 3D Ramps | RotaryCAM Docs",
        "meta_description": "Wire SimCNC M62/M63 P0/P1 trajectory-sync outputs, direct Arc OK polling, and m3.py/m5.py macros for 3D ramp lead-ins and zero-overburn torch-out.",
        "hero_title_html": 'SimCNC Motion-Synchronized <span class="text-gradient-amber">Torch On/Off &amp; 3D Ramp Lead-Ins</span>',
        "hero_subtitle_html": 'How to configure CSLab SimCNC (<code class="mono">config.xml</code>, <code class="mono">___CONF.py</code>, <code class="mono">m3.py</code>, <code class="mono">m5.py</code>) and the <strong>RotaryCAM Post-Processor</strong> for sub-millisecond <code class="mono">M62/M63</code> trajectory-synchronized torch switching, direct CSMIO/IP-M <code class="mono">Arc OK</code> polling, <strong>Zero-Overburn Early Torch-Out</strong>, and <strong>3D Ramp Lead-Ins</strong>.',
        "steps_count": 12,
        "steps_label": "12 Steps • Technical Guide",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Required For:</strong> 3D Ramp Lead-Ins &amp; Zero-Overburn Early Extinguish"},
            {"style": "", "html": "<strong>Hardware:</strong> CSLab CSMIO/IP-M + SimCNC (<code class=\"mono\">ExtTrajSyncOut0/1</code>)"},
        ],
        "toc": [
            {"id": "part-1", "badge": "PT I", "label": "Motion-Synchronized Torch On/Off"},
            {"id": "step-1", "badge": "01", "label": "Unassign Spindle &amp; Software THC"},
            {"id": "step-2", "badge": "02", "label": "Assign Outputs to ExternalTrajCtrl"},
            {"id": "step-3", "badge": "03", "label": "Create Helpers in ___CONF.py"},
            {"id": "step-4", "badge": "04", "label": "Update m3.py for Sync Ignition"},
            {"id": "step-5", "badge": "05", "label": "Update m5.py for Dual-Path Stop"},
            {"id": "step-6", "badge": "06", "label": "Emit M62/M63 in RotaryCAM Post"},
            {"id": "part-2", "badge": "PT II", "label": "3D Ramp Lead-Ins in m3.py"},
            {"id": "step-7", "badge": "07", "label": "Define #1113 &amp; #1110 Parameters"},
            {"id": "step-8", "badge": "08", "label": "Anchor Program Z to Pierce Height"},
            {"id": "step-9", "badge": "09", "label": "Read Ramp Flag &amp; Wall Thickness"},
            {"id": "step-10", "badge": "10", "label": "Two-Tier Pierce Dwell Logic"},
            {"id": "step-11", "badge": "11", "label": "Skip Stationary Plunge &amp; Reset #1113"},
            {"id": "step-12", "badge": "12", "label": "Emit 3D Ramp G-Code to Z#3"},
        ],
        "pagination_title": "SimCNC Motion-Synchronized Torch & 3D Ramp",
        "pagination_desc": "Configure ExtTrajSyncOut M62/M63, direct Arc OK & 3D ramp lead-ins in SimCNC",
        "hub_thumb": None,
        "hub_custom_thumb_html": """<div class="docs-hub-code-preview">
              <div>
                <div class="code-line-muted"># ___CONF.py + m3.py + m5.py + RotaryCAM Post</div>
                <div class="code-line-amber">ExtTrajSyncOut0 (P0) → Out 4 (Hardware THC Lock)</div>
                <div class="code-line-cyan">ExtTrajSyncOut1 (P1) → Out 0 (Torch Fire Relay)</div>
              </div>
              <div>
                <div class="code-line-emerald">#1113=1  #1110=0.25  M03  M63 P0</div>
                <div>G01 X1.2500 Y0.8000 Z#3 F120.0  (3D Ramp)</div>
                <div class="code-line-amber">M63 P0  M63 P1  G1 ... (0-Overburn Torch-Out)</div>
              </div>
            </div>""",
        "hub_title": "SimCNC Motion-Sync Torch &amp; 3D Ramp Lead-Ins",
        "hub_desc": "Configure SimCNC's `ExternalTrajCtrl` (`M62/M63 P0/P1`), direct CSMIO/IP-M `Arc OK` polling, and `___CONF.py` / `m3.py` / `m5.py` macros. These are required for RotaryCAM's 3D Ramp Lead-In and Zero-Overburn Early Extinguish features.",
        "hub_topics": [
            "Reassigning Torch Fire (`P1`) &amp; THC Lock (`P0`) to `ExtTrajSyncOut`",
            "Solving SimCNC's stationary `M62/M63` constraint via `<1.5 ms` Z micro-wiggle",
            "On-the-fly `M63 P1` Zero-Overburn arc extinguish without motion stalls",
            "Parameter `#1113` / `#1110` / `Z#3` handshake for 3D Ramp Lead-Ins",
        ],
        "hub_cta_right": "12-Step Technical Reference",
        "has_lightbox": False,
    },
    {
        "category": "setup",
        "order": 5,
        "slug": "custom-post-processors",
        "filename": "custom-post-processors.html",
        "nav_short": "Custom Lua Posts",
        "sidebar_label": "Custom Post-Processors (Lua)",
        "footer_label": "Custom Post-Processors (Lua)",
        "breadcrumb_title": "How to Write a Custom Post-Processor (Lua)",
        "meta_title": "Custom Lua Post-Processors (api_version = 2) | RotaryCAM Docs",
        "meta_description": "Write sandboxed Lua 5.4 custom post-processors for 2D flat sheet and 4-axis rotary plasma cutting on the 12-hook api_version = 2 contract with SheetCam .scpost import.",
        "hero_title_html": 'How to Write a <span class="text-gradient-amber">Custom Post-Processor (Lua)</span>',
        "hero_subtitle_html": 'Build your own sandboxed Lua 5.4 post-processor on the 12-hook <code class="mono">api_version = 2</code> contract that drives all 19 RotaryCAM controllers, or import a SheetCam <code class="mono">.scpost</code> file automatically.',
        "steps_count": 6,
        "steps_label": "6 Steps • Lua 5.4 Guide",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Runtime:</strong> Sandboxed Lua 5.4 (<code class="mono">api_version = 2</code> &bull; 12 Hooks) &bull; 4 MB / 2M Ops'},
            {"style": "", "html": '<strong>Tiers:</strong> Maker (<code class="mono">$199</code>) &amp; Pro Shop (<code class="mono">$399</code>) &bull; Flat + 4-Axis Rotary'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Anatomy of a .lua Post (<code class=\"mono\">post</code> Table)"},
            {"id": "step-2", "badge": "02", "label": "12 Lifecycle Hooks, Fallbacks &amp; <code class=\"mono\">ctx</code> API"},
            {"id": "step-3", "badge": "03", "label": "Worked <code class=\"mono\">api_version = 2</code> Example"},
            {"id": "step-4", "badge": "04", "label": "Method A: Machines UI &amp; .scpost Import"},
            {"id": "step-5", "badge": "05", "label": "Method B: Local HTTP API (<code class=\"mono\">curl</code>)"},
            {"id": "step-6", "badge": "06", "label": "Pre-Save Safety Checks &amp; Linter"},
        ],
        "pagination_title": "How to Write a Custom Post-Processor (Lua)",
        "pagination_desc": "Write, validate, and assign sandboxed Lua 5.4 posts via Machines UI or local HTTP API",
        "hub_thumb": None,
        "hub_custom_thumb_html": """<div class="docs-hub-code-preview">
              <div>
                <div class="code-line-muted">-- Sandboxed Lua 5.4 (api_version = 2)</div>
                <div class="code-line-amber">post = { api_version = 2, rotary_feed_mode = "inverse_time_g93" }</div>
                <div class="code-line-cyan">function on_pierce(ctx) ... return { initial_thc_locked = true } end</div>
              </div>
              <div>
                <div class="code-line-emerald">function on_thc(ctx) if ctx.phase == "lock" then ctx.emit("M63 P0") end end</div>
                <div>POST /api/post-processors/validate (Flat + Rotary + Pack)</div>
                <div class="code-line-amber">→ GCodeGrammarLinter PASS → Save &amp; Assign</div>
              </div>
            </div>""",
        "hub_title": "Custom Post-Processors (Lua 5.4)",
        "hub_desc": "Write sandboxed Lua 5.4 post-processors on RotaryCAM's 12-hook `api_version = 2` contract for both 2D flat sheet and 4-axis rotary tube jobs, import SheetCam `.scpost` files automatically, and catch torch or G93 hazards before cutting.",
        "hub_topics": [
            'Sandboxed Lua 5.4 (<code class="mono">4 MB</code> RAM, <code class="mono">2M</code> ops, zero I/O) + SheetCam <code class="mono">.scpost</code> auto-import',
            'Full 12-hook <code class="mono">api_version = 2</code>, <code class="mono">ctx.phase</code> fallback, and <code class="mono">rc</code> helper reference',
            'Complete <code class="mono">api_version = 2</code> post with <code class="mono">ref_distance</code> probe skipping, <code class="mono">M62/M63</code> THC &amp; G93',
            'Machines UI live preview + local HTTP API (<code class="mono">/api/post-processors</code>) &amp; grammar linter',
        ],
        "hub_cta_right": "6-Step Lua Reference",
        "has_lightbox": False,
    },
    {
        "category": "setup",
        "order": 6,
        "slug": "kerf-taper-calibration-coupon",
        "filename": "kerf-taper-calibration-coupon.html",
        "nav_short": "Kerf & Taper",
        "sidebar_label": "Kerf & Taper Calibration",
        "footer_label": "Kerf & Taper Calibration",
        "breadcrumb_title": "Slide-Fit Kerf & Taper Calibration Coupon",
        "meta_title": "Slide-Fit Kerf & Taper Calibration Coupon | RotaryCAM Docs",
        "meta_description": "Dial in real plasma kerf, bottom kerf, bevel taper, SmartCAM fit-up, and Tab & Slot clearances from a 3-minute two-piece scrap coupon.",
        "hero_title_html": 'Slide-Fit <span class="text-gradient-amber">Kerf &amp; Taper</span> Calibration Coupon',
        "hero_subtitle_html": 'Cut one <code class="mono">236 &times; 100 mm</code> two-piece coupon from scrap, slide <code class="mono">Piece B</code> into the 8 graduated comb slots right-side-up and flipped <code class="mono">180&deg;</code>, and let RotaryCAM solve your real effective kerf, bottom kerf, bevel taper, SmartCAM fit-up, and Tab &amp; Slot slip clearances automatically.',
        "steps_count": 5,
        "steps_label": "5 Steps",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Scrap Size:</strong> <code class="mono">236 &times; 100 mm</code> &bull; 8 Slots (<code class="mono">0.30 mm</code> Step)'},
            {"style": "", "html": '<strong>Auto Sync:</strong> Cut Charts &bull; SmartCAM Physics &bull; Auto Tab &amp; Slot'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Choose Preset &amp; Inspect Coupon"},
            {"id": "step-2", "badge": "02", "label": "Nest &amp; Cut on Scrap in CAM"},
            {"id": "step-3", "badge": "03", "label": "Slide-Fit &amp; 180&deg; Flip Solve"},
            {"id": "step-4", "badge": "04", "label": "Verify Calibrated Cut Chart"},
            {"id": "smartcam-joinery-sync", "badge": "05", "label": "SmartCAM, Joinery &amp; Troubleshooting"},
        ],
        "pagination_title": "Slide-Fit Kerf & Taper Calibration Coupon",
        "pagination_desc": "Dial in real plasma kerf, bevel taper, SmartCAM fit-up, and Tab & Slot clearances from one scrap coupon",
        "hub_thumb": "assets/calibration-coupon-1-step1-layout.png",
        "hub_thumb_alt": "RotaryCAM Slide-Fit Kerf and Taper Calibration Coupon modal showing 8 graduated comb slots, 100 mm check, D10/D20 bolt holes, and Piece B key",
        "hub_title": "Slide-Fit Kerf &amp; Taper Calibration Coupon",
        "hub_desc": 'Cut one <code class="mono">236 &times; 100 mm</code> two-piece scrap coupon, slide-fit <code class="mono">Piece B</code> same-side-up and flipped <code class="mono">180&deg;</code>, and automatically update your Cut Chart kerf, SmartCAM bevel taper, and Tab &amp; Slot slip clearances.',
        "hub_topics": [
            '8 graduated comb slots (<code class="mono">0.30 mm</code> steps) + <code class="mono">100 mm</code> OD &amp; <code class="mono">&Oslash;10 / &Oslash;20 mm</code> holes',
            'Same-Side-Up vs. Flipped <code class="mono">180&deg;</code> test solves kerf, bottom kerf &amp; bevel taper',
            'Optional half-steps (<code class="mono">1.5..7.5</code>), caliper cross-check &amp; preset copy option',
            'Persists <code class="mono">Calibrated</code> badge and feeds SmartCAM &amp; Auto Tab &amp; Slot',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "setup",
        "order": 7,
        "slug": "parametric-timeline",
        "filename": "parametric-timeline.html",
        "nav_short": "Timeline",
        "sidebar_label": "Parametric CAM Timeline",
        "footer_label": "Parametric CAM Timeline",
        "breadcrumb_title": "Parametric CAM Timeline & Non-Destructive History",
        "meta_title": "Parametric CAM Timeline & History | RotaryCAM Docs",
        "meta_description": "Navigate the compact bottom timeline bar, open node action popovers, suppress operations without losing your camera view, time-travel in 3D simulation, and undo or redo edits.",
        "hero_title_html": 'Parametric <span class="text-gradient-amber">CAM Timeline</span>',
        "hero_subtitle_html": 'Track every cut-path, SmartCAM, and nesting edit along one compact bottom timeline bar. Suppress operations, roll back the blue End-of-Part marker inside live 3D Simulation, and undo or redo with <code class="mono">Cmd/Ctrl+Z</code> while keeping your active view and camera angle intact.',
        "steps_count": 4,
        "steps_label": "4 Steps",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Controls:</strong> Edit &bull; Roll Back &bull; Suppress &bull; Delete &bull; <code class="mono">Cmd/Ctrl+Z</code>'},
            {"style": "", "html": '<strong>Applies To:</strong> All Tiers (STEP, DXF &amp; SVG Sessions)'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Read the Bottom Timeline Bar"},
            {"id": "step-2", "badge": "02", "label": "Open Node Action Popovers"},
            {"id": "step-3", "badge": "03", "label": "Suppress Without Losing View"},
            {"id": "step-4", "badge": "04", "label": "Time-Travel in 3D Sim &amp; Tips"},
        ],
        "pagination_title": "Parametric CAM Timeline",
        "pagination_desc": "Suppress operations, roll back in live 3D simulation, and undo or redo edits without losing your place",
        "hub_thumb": "assets/parametric-timeline-1-bar.png",
        "hub_thumb_alt": "RotaryCAM compact bottom parametric CAM timeline bar showing Model Setup and SmartCAM groups beside the blue End-of-Part marker",
        "hub_title": "Parametric CAM Timeline",
        "hub_desc": 'Review every cut-path, SmartCAM, and nesting step in a compact bottom timeline bar. Suppress operations, roll back the End-of-Part marker inside live 3D Simulation, and undo or redo with <code class="mono">Cmd/Ctrl+Z</code> without losing your view.',
        "hub_topics": [
            'Collapsed <code class="mono">Model Setup</code> &amp; <code class="mono">SmartCAM</code> groups + <code class="mono">Compact</code> toggle',
            'Node popover actions: <strong>Edit</strong> deep-link, <strong>Roll back here</strong>, <strong>Suppress</strong> &amp; <strong>Delete</strong>',
            'Focus-preserving suppress &amp; rollback across 3D Simulation and Stock Nesting',
            'Full <code class="mono">Cmd/Ctrl+Z</code> / <code class="mono">Cmd/Ctrl+Shift+Z</code> undo/redo saved per session',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 1,
        "slug": "dxf-svg-flat-sheet",
        "filename": "dxf-svg-flat-sheet.html",
        "nav_short": "DXF / SVG",
        "sidebar_label": "DXF/SVG & Imperial Units",
        "footer_label": "DXF/SVG Flat-Sheet CAM",
        "breadcrumb_title": "Multi-File DXF & SVG Flat-Sheet CAM, 2-Point Scaling & Imperial G20 G-Code",
        "meta_title": "DXF/SVG Flat-Sheet CAM & G20 Units | RotaryCAM Docs",
        "meta_description": "Drop multi-file DXF, SVG, or ZIP kits, set sheet thickness, fix scale with 2-point snapping, nest parts inside cutouts, and export G20 or G21 G-code.",
        "hero_title_html": 'Multi-File DXF &amp; SVG <span class="text-gradient-amber">Flat-Sheet CAM &amp; Imperial Units</span>',
        "hero_subtitle_html": 'How to drop multiple <code class="mono">.dxf</code>, <code class="mono">.svg</code>, or <code class="mono">.zip</code> bracket drawings onto your plasma table (or launch the built-in <code class="mono">Flat Sheet DXF Kit</code>), confirm sheet thickness to unlock cut charts, fix unknown drawing scale with magnetic 2-point snapping, nest kits onto sheets with recursive cutout nesting &amp; 2D common-line cutting, and export native <code class="mono">G20</code> (Imperial) or <code class="mono">G21</code> (Metric) G-code.',
        "steps_count": 5,
        "steps_label": "5 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>File Formats:</strong> .DXF (R12–2018) • .SVG • .ZIP Archives • .STEP 3D"},
            {"style": "", "html": "<strong>Units &amp; Controllers:</strong> Native Imperial (in / G20) &amp; Metric (mm / G21) • FireControl, WinCNC, Mach4, LinuxCNC"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Set Units &amp; Drop Multi-File DXF/SVG"},
            {"id": "step-2", "badge": "02", "label": "Confirm Sheet Thickness Gate"},
            {"id": "step-3", "badge": "03", "label": "Magnetic 2-Point Scale Part"},
            {"id": "step-4", "badge": "04", "label": "Nest Kit on 48&times;96 in Sheet"},
            {"id": "step-5", "badge": "05", "label": "Imperial 3D Sim &amp; G20 Export"},
        ],
        "pagination_title": "Multi-File DXF & SVG Flat-Sheet CAM",
        "pagination_desc": "Import multi-file 2D drawings, 2-point reference scale, nest plates & export G20/G21 G-code",
        "hub_thumb": "assets/dxf-svg-4-sheet-nesting.png",
        "hub_thumb_alt": "RotaryCAM 2D Sheet Nesting of 30 Parts on a 96x48 in Sheet with Imperial G20 G-Code",
        "hub_title": "Multi-File DXF/SVG Flat-Sheet CAM &amp; Imperial Units",
        "hub_desc": "Drop multiple `.dxf`, `.svg`, or `.zip` files at once (or launch the built-in `Flat Sheet DXF Kit`), set sheet thickness to unlock cut charts, fix drawing scale with magnetic 2-point snapping, nest kits onto sheets with recursive cutout nesting &amp; 2D common-line cutting, and export native `G20` Imperial or `G21` Metric G-code.",
        "hub_topics": [
            "Multi-file `.dxf`, `.svg`, and `.zip` dropzone with 1-click built-in `Flat Sheet DXF Kit`",
            "Sheet Thickness gate with `16ga`–`1/2\"` Imperial &amp; `1.5`–`12 mm` Metric presets",
            "Magnetic 2-Point Reference Scaling with snap points &amp; `&times;25.4` / `&divide;25.4` flip",
            "2D XY Sheet Nesting with recursive part-in-cutout packing &amp; 2D common-line cutting",
            "Native `G20` 4-decimal inch or `G21` metric G-code for FireControl &amp; WinCNC",
        ],
        "hub_cta_right": "8 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 2,
        "slug": "flat-plate-pro-cutting",
        "filename": "flat-plate-pro-cutting.html",
        "nav_short": "Flat Pro CAM",
        "sidebar_label": "Flat Pro Primitives",
        "footer_label": "Flat Pro Primitives",
        "breadcrumb_title": "Flat-Plate Pro Cutting Primitives & Torch Crash Protection",
        "meta_title": "Flat-Plate Pro Cutting & THC Lock | RotaryCAM Docs",
        "meta_description": "Prevent torch dives with Spatial Void THC Auto-Lock, offset open slits Left/Right/Center, pierce thick plate from the edge, crop remnants, and chain.",
        "hero_title_html": 'Flat-Plate Pro Cutting Primitives &amp; <span class="text-gradient-amber">Torch Crash Protection</span>',
        "hero_subtitle_html": 'Lock THC automatically before crossing cut voids, set Left/Right/Center kerf on open slits, run Edge-Start pierces on thick plate, crop square remnants, and link parts with Daisy-Chain or Micro-Bridge cutting.',
        "steps_count": 4,
        "steps_label": "4 Steps",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Protection:</strong> Spatial Void THC Auto-Lock (<code class="mono">v0.8-A</code>) &bull; Flat &amp; Rotary'},
            {"style": "", "html": '<strong>Tiers:</strong> Open-Path Kerf &amp; Edge-Start (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>) &bull; Crop &amp; Chain (<code class="mono">Pro Shop</code>)'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Kerf-Crossing Spatial THC Auto-Lock"},
            {"id": "step-2", "badge": "02", "label": "Open-Path Kerf &amp; Edge-Start"},
            {"id": "step-3", "badge": "03", "label": "Guillotine Crop Cuts &amp; Remnants"},
            {"id": "step-4", "badge": "04", "label": "Daisy-Chain &amp; Micro-Bridge"},
        ],
        "pagination_title": "Flat-Plate Pro Cutting Primitives & Torch Crash Protection",
        "pagination_desc": "Kerf-Crossing THC Lock, open-path kerf, thick-plate Edge-Start, guillotine crops, and Chain/Bridge cutting",
        "hub_thumb": "assets/v08-flat-pro-pack.png",
        "hub_thumb_alt": "RotaryCAM Flat-Sheet Pack Mode with Guillotine Crop Cut, Usable Remnant, and Chain/Bridge Cutting",
        "hub_title": "Flat-Plate Pro Cutting Primitives &amp; Torch Crash Protection",
        "hub_desc": "Stop torch dives across cut voids, offset open DXF/SVG slits Left/Right/Center, pierce thick plate off the edge, crop clean sheet remnants, and link parts with Daisy-Chain or Micro-Bridge passes.",
        "hub_topics": [
            'Kerf-Crossing Spatial Void THC Auto-Lock within <code class="mono">0.5 &times; kerf + 4.0 mm</code> (<code class="mono">Maker</code> &amp; <code class="mono">Pro</code>)',
            'Open-Path <code class="mono">Center / Left / Right</code> kerf &amp; <code class="mono">Edge-Start (Thick Plate)</code> lead-in',
            'Guillotine Crop Cuts (<code class="mono">Best Single</code>, <code class="mono">L-Cut</code>, <code class="mono">X</code>, <code class="mono">Y</code>) &amp; <code class="mono">Usable Remnant</code>',
            'Serpentine <code class="mono">Daisy-Chain</code> &amp; <code class="mono">Micro-Bridge</code> cutting (<code class="mono">Pro Shop</code>)',
        ],
        "hub_cta_right": "3 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 3,
        "slug": "sheet-indexing-and-g68-alignment",
        "filename": "sheet-indexing-and-g68-alignment.html",
        "nav_short": "Sheet Indexing",
        "sidebar_label": "Sheet Indexing & G68 Align",
        "footer_label": "Sheet Indexing & G68 Align",
        "breadcrumb_title": "Sheet Indexing & 2-Point G68 Alignment",
        "meta_title": "Sheet Indexing & 2-Point G68 Alignment | RotaryCAM Docs",
        "meta_description": "Cut oversized DXF and SVG parts on compact 2'x2' or 4'x4' plasma tables using tiled Sheet Indexing, scrap-margin marks, and 2-point G68 alignment.",
        "hero_title_html": 'Sheet Indexing &amp; <span class="text-gradient-amber">2-Point G68 Alignment</span>',
        "hero_subtitle_html": 'How to cut oversized <code class="mono">.dxf</code> and <code class="mono">.svg</code> parts on compact <code class="mono">2\'&times;2\'</code> or <code class="mono">4\'&times;4\'</code> plasma tables. Split jobs along X, Y, or a 2D grid, spot registration marks strictly in scrap, and slide heavy plate using 2-point <code class="mono">G68</code> coordinate rotation (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>).',
        "steps_count": 5,
        "steps_label": "5 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Split Modes:</strong> Auto &bull; Along X &bull; Along Y &bull; Grid (X+Y)"},
            {"style": "", "html": '<strong>Controllers &amp; Tiers:</strong> SimCNC, Mach3/Mach4, LinuxCNC/QTPlasmaC, Acorn &bull; <code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Split Axis, Margin &amp; Marks"},
            {"id": "step-2", "badge": "02", "label": "Built-In Shop Safeguards"},
            {"id": "step-3", "badge": "03", "label": "7-Step 2-Point G68 Workflow"},
            {"id": "step-4", "badge": "04", "label": "Controller Quick Reference"},
            {"id": "step-5", "badge": "05", "label": "Shop Tips for Tight Seams"},
        ],
        "pagination_title": "Sheet Indexing & 2-Point G68 Alignment",
        "pagination_desc": "Split oversized DXF/SVG parts across tiles and align plate slides with 2-point G68 rotation",
        "hub_thumb": "assets/sheet-indexing-2-tiled-layout.png",
        "hub_thumb_alt": "RotaryCAM Sheet Indexing splitting an oversized 3x6ft Canada Flag into indexed tiles",
        "hub_title": "Sheet Indexing &amp; 2-Point G68 Alignment",
        "hub_desc": "Cut oversized <code class=\"mono\">.dxf</code> and <code class=\"mono\">.svg</code> parts on compact <code class=\"mono\">2'&times;2'</code> or <code class=\"mono\">4'&times;4'</code> tables. Split jobs in <code class=\"mono\">2. Stock Nesting</code>, spot marks only in outer scrap, and align plate slides with 2-point <code class=\"mono\">G68</code> rotation.",
        "hub_topics": [
            'Inline Sheet Indexing banner in <code class="mono">2. Stock Nesting</code> (<code class="mono">Auto</code>, <code class="mono">X</code>, <code class="mono">Y</code>, <code class="mono">Grid</code>)',
            'Scrap-only <code class="mono">Plasma Dimples</code> / <code class="mono">Pin Holes</code> &amp; single-shot seam marks',
            '<code class="mono">G69</code>/<code class="mono">G92</code> omitted to preserve <code class="mono">G54</code>&ndash;<code class="mono">G59</code> &amp; <code class="mono">G68</code> + bundled <code class="mono">HOWTO.md</code>',
            '7-step <code class="mono">G68</code> workflow for SimCNC, Mach3/Mach4, LinuxCNC &amp; Acorn (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>)',
        ],
        "hub_cta_right": "3 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 4,
        "slug": "interactive-canvas-controls",
        "filename": "interactive-canvas-controls.html",
        "nav_short": "Canvas Controls",
        "sidebar_label": "Interactive Canvas Controls",
        "footer_label": "Interactive Canvas Controls",
        "breadcrumb_title": "Interactive Canvas Controls & Nest Tweaking",
        "meta_title": "Interactive Canvas & Nest Controls | RotaryCAM Docs",
        "meta_description": "Drag pierce points into scrap on 3D and 2D contours, place custom micro-joint holding tabs, rotate 2D sheet parts, and flip or roll 1D stick tubes.",
        "hero_title_html": 'Interactive Canvas Controls &amp; <span class="text-gradient-amber">Nest Tweaking</span>',
        "hero_subtitle_html": 'Click or drag on the canvas to move pierces into scrap, place holding tabs along tight contours, nudge 2D sheet parts with live collision halos, and flip or roll 1D rotary tubes along the stick.',
        "steps_count": 4,
        "steps_label": "4 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Workspaces:</strong> 3D &amp; 2D Part Canvas &bull; 2D Sheet Nest &bull; 1D Stick Strip"},
            {"style": "", "html": '<strong>Tiers:</strong> Move Pierce (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>) &bull; Edit Tabs &amp; Unlimited Nest (<code class="mono">Pro Shop</code>)'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Interactive Move Pierce"},
            {"id": "step-2", "badge": "02", "label": "Custom Micro-Joint Holding Tabs"},
            {"id": "step-3", "badge": "03", "label": "2D Sheet Drag, 15&deg; Rotate &amp; Halos"},
            {"id": "step-4", "badge": "04", "label": "1D Stick Reorder, Flip &amp; &Delta;A Roll"},
        ],
        "pagination_title": "Interactive Canvas Controls & Nest Tweaking",
        "pagination_desc": "Move pierces on canvas, place holding tabs, drag/rotate 2D nests, and tweak 1D stick strips",
        "hub_thumb": "assets/v08-move-pierce.png",
        "hub_thumb_alt": "RotaryCAM Interactive Move Pierce on 3D and 2D Contours",
        "hub_title": "Interactive Canvas Controls &amp; Nest Tweaking",
        "hub_desc": "Move pierce points onto scrap, place custom micro-joint holding tabs, drag and rotate 2D sheet parts with collision halos, and reorder, flip, or roll nested tubes on 1D sticks.",
        "hub_topics": [
            'Interactive Move Pierce on 3D viewport &amp; 2D contour map (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>)',
            'Custom micro-joint holding tabs via Edit Tabs (<code class="mono">Pro Shop</code>)',
            '2D sheet drag (<code class="mono">&Delta;X, &Delta;Y</code>), <code class="mono">15&deg;</code> rotate, flip X/Y &amp; collision halos',
            '1D rotary stick reorder, <code class="mono">180&deg;</code> flip, <code class="mono">&Delta;A</code> roll &amp; gap tuning',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 5,
        "slug": "sheet-metal-unfolding",
        "filename": "sheet-metal-unfolding.html",
        "nav_short": "Sheet Unfold",
        "sidebar_label": "Sheet Metal Unfolding (Pro)",
        "footer_label": "Sheet Metal Unfolding",
        "breadcrumb_title": "Automatic Flat Steel Unfolding (Pro Shop)",
        "meta_title": "Automatic Flat Steel Unfolding & Bend Tables | RotaryCAM Docs",
        "meta_description": "Auto-unfold bent 3D STEP brackets into flat blanks with Fixed K-Factor or DIN 6935 Auto, plasma-safe bend-line scribes, Press-Brake Bend Tables, and mixed-sheet nesting.",
        "hero_title_html": 'Automatic Flat Steel <span class="text-gradient-amber">Unfolding</span> (<code class="mono">Pro Shop</code>)',
        "hero_subtitle_html": 'Auto-unfold bent 3D <code class="mono">.step</code> brackets and assemblies into flat blanks with <code class="mono">Fixed K-Factor</code> or <code class="mono">DIN 6935 Auto</code> bend math, plasma-safe bend-line scribes, live Press-Brake Bend Tables, and mixed-sheet nesting alongside flat plates and washers.',
        "steps_count": 4,
        "steps_label": "4 Steps",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Fixture Used:</strong> Log Dog (Bent Sheet) &bull; 2 Bent Brackets + 9 Washers'},
            {"style": "", "html": '<strong>Licensing:</strong> Free Preview (All Tiers) &bull; Edit, Nest &amp; Export (<code class="mono">Pro Shop</code>)'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Load Bent 3D .step Assembly"},
            {"id": "step-2", "badge": "02", "label": "Tune K-Factor, Scribes &amp; Bend Table"},
            {"id": "step-3", "badge": "03", "label": "Nest Blanks with Matching Flat Parts"},
            {"id": "step-4", "badge": "04", "label": "Simulate &amp; Export Flat G-Code"},
        ],
        "pagination_title": "Automatic Flat Steel Unfolding (Pro Shop)",
        "pagination_desc": "Auto-unfold bent 3D STEP parts with K-factor/DIN 6935 math, bend-line scribes, and sheet nesting",
        "hub_thumb": "assets/unfold-1-auto-blank.png",
        "hub_thumb_alt": "RotaryCAM Automatic Flat Steel Unfolding of Log Dog bent bracket with 4 bend lines and Press-Brake Bend Table",
        "hub_title": "Automatic Flat Steel Unfolding (<code class=\"mono\">Pro Shop</code>)",
        "hub_desc": "Drop bent 3D <code class=\"mono\">.step</code> brackets and weldments onto the table, unfold them automatically with <code class=\"mono\">Fixed K-Factor</code> or <code class=\"mono\">DIN 6935 Auto</code>, scribe plasma-safe bend lines, and nest flat blanks alongside matching-gauge plates and washers.",
        "hub_topics": [
            'Auto-unfolds bent 3D sheet metal while leaving tubes, beams, and flat washers intact',
            '<code class="mono">Fixed K-Factor</code> presets (Mild, 304 SS, 5052/6061 Al) &amp; <code class="mono">DIN 6935 Auto</code>',
            'Plasma-safe <code class="mono">Edge Ticks</code>, <code class="mono">Full Inset</code> &amp; <code class="mono">Dashed</code> bend scribes + <code class="mono">Up/Down</code> flip',
            'Press-Brake Bend Table (<code class="mono">Angle</code>, <code class="mono">R_in</code>, <code class="mono">K</code>, <code class="mono">BA</code>, <code class="mono">BD</code>) &amp; mixed-sheet nesting',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "flat-sheet",
        "order": 6,
        "slug": "photo-remnant-nesting",
        "filename": "photo-remnant-nesting.html",
        "nav_short": "Photo Remnant",
        "sidebar_label": "Photo-to-Remnant Nesting (Pro)",
        "footer_label": "Photo-to-Remnant Nesting",
        "breadcrumb_title": "Photo-to-Remnant Vision & Keep-Out Editing (Pro Shop)",
        "meta_title": "Photo-to-Remnant Nesting & Keep-Outs | RotaryCAM Docs",
        "meta_description": "Snap a photo of any irregular steel drop, extract usable plate and pre-cut voids per sheet, drag or pull keep-out vertex points, and verify in 3D cut simulation.",
        "hero_title_html": 'Photo-to-Remnant <span class="text-gradient-amber">Vision &amp; Keep-Outs</span> (<code class="mono">Pro Shop</code>)',
        "hero_subtitle_html": 'Turn irregular plate drops and skeletons into cut-ready sheets. Snap a photo on the slats, align the 4 corners, nest parts per sheet around pre-cut holes and clamps, pull individual keep-out points, and verify red keep-out zones in live 3D simulation (<code class="mono">Pro Shop</code>).',
        "steps_count": 4,
        "steps_label": "4 Steps",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Feature:</strong> 4-Corner Photo Extraction &bull; Per-Sheet Layouts &bull; 3D Sim Overlays'},
            {"style": "", "html": '<strong>Licensing:</strong> Requires <code class="mono">Pro Shop</code>'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Photograph Drop &amp; Extract Steel"},
            {"id": "step-2", "badge": "02", "label": "Apply Per-Sheet to Sheet 1"},
            {"id": "step-3", "badge": "03", "label": "Drag, Scale &amp; Pull Keep-Out Points"},
            {"id": "step-4", "badge": "04", "label": "Verify Red Zones in 3D Sim"},
        ],
        "pagination_title": "Photo-to-Remnant Vision & Keep-Out Editing (Pro Shop)",
        "pagination_desc": "Extract irregular plate drops from photos, edit keep-out points per sheet, and verify in 3D simulation",
        "hub_thumb": "assets/remnant-02-sheet1-nested.png",
        "hub_thumb_alt": "RotaryCAM Photo-to-Remnant Nesting on Sheet 1 with emerald drop outline and red hatched keep-out void",
        "hub_title": "Photo-to-Remnant Vision &amp; Keep-Outs (<code class=\"mono\">Pro Shop</code>)",
        "hub_desc": "Snap a photo of any irregular plate drop on your slats, align the 4 corners, apply usable steel and red keep-out zones per sheet without touching overflow sheets, drag or pull individual keep-out points, and verify every pierce in 3D simulation.",
        "hub_topics": [
            '4-corner perspective alignment, auto contrast threshold &amp; edge/void safety margins',
            'Per-sheet remnant boundaries &amp; keep-out zones without altering overflow sheets',
            'Drag, corner-scale, add/remove &amp; pull individual keep-out vertex points (<code class="mono">+ Keep-Out</code>)',
            'Matching emerald perimeter &amp; red hatched keep-out overlays in <code class="mono">3. 3D Cut Simulation</code>',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 1,
        "slug": "cut-path-configuration",
        "filename": "cut-path-configuration.html",
        "nav_short": "Cut Paths",
        "sidebar_label": "UI & Cut Path Config",
        "footer_label": "Cut Path Configuration",
        "breadcrumb_title": "UI Layout & STEP Cut Path Configuration",
        "meta_title": "UI Layout & STEP Cut Path Config | RotaryCAM Docs",
        "meta_description": "Inspect multi-body STEP assemblies, tune per-contour lead-ins and 80% zero-bevel saddle copes, add weld bevels or tabs, and preview in 3D simulation.",
        "hero_title_html": 'UI Layout &amp; <span class="text-gradient-amber">STEP Cut Path Configuration</span>',
        "hero_subtitle_html": 'Learn how to load a multi-body STEP file, switch between solids in the 3D assembly overview, inspect and customize individual cut contours (<code class="mono">STARTCUT</code>, <code class="mono">ENDCUT</code>, <code class="mono">CUTOUT</code>), apply Zero-Bevel Dual-Curve saddle compensation, and verify the 4-axis toolpath in 3D simulation.',
        "steps_count": 8,
        "steps_label": "8 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Fixture Used:</strong> 1.6in Round Fishmouth"},
            {"style": "", "html": "<strong>Key Feature:</strong> Per-Contour Lead-In / Zero-Bevel &amp; 3D Simulation"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Load Saddle Joint CAD Fixture"},
            {"id": "step-2", "badge": "02", "label": "Entire Model Overview &amp; Solid Selector"},
            {"id": "step-3", "badge": "03", "label": "3D Part Preview &amp; Cut Contours"},
            {"id": "step-4", "badge": "04", "label": "Select the Saddle ENDCUT Contour"},
            {"id": "step-5", "badge": "05", "label": "Open Per-Contour ⚙ Config Drawer"},
            {"id": "step-6", "badge": "06", "label": "Apply 80% Zero-Bevel &amp; Save"},
            {"id": "step-7", "badge": "07", "label": "Start 4-Axis 3D Cut Simulation"},
            {"id": "step-8", "badge": "08", "label": "Verify Completed Saddle Toolpath"},
        ],
        "pagination_title": "UI Layout & STEP Cut Path Configuration",
        "pagination_desc": "Inspect 3D parts, configure per-contour Zero-Bevel & run 3D simulation",
        "hub_thumb": "assets/cut-path-6-zero-bevel.png",
        "hub_thumb_alt": "RotaryCAM Per-Contour Cut Path & Zero-Bevel Configuration",
        "hub_title": "UI Layout &amp; STEP Cut Path Configuration",
        "hub_desc": "Tour the 3D CAD assembly inspector, switch between individual tube solids, apply Zero-Bevel on pipe saddles &amp; rectangular HSS miters, dial in 4-axis eccentric pipe weld bevels and kerf-compensated tabs, and verify in 3D simulation.",
        "hub_topics": [
            "Entire Model Overview &amp; Active CAD Solid switching",
            "Zero-Bevel pipe saddles &amp; heel-pullback rectangular HSS miters",
            "4-axis eccentric pipe V-groove weld bevels &amp; kerf-true micro-tabs",
            "Full 4-axis (XYZA) 3D toolpath simulation &amp; live DRO",
        ],
        "hub_cta_right": "8 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 2,
        "slug": "ai-autodetection",
        "filename": "ai-autodetection.html",
        "nav_short": "AI CAD",
        "sidebar_label": "Fusion 360 & AI Autodetect",
        "footer_label": "Fusion 360 & AI Autodetect",
        "breadcrumb_title": "Fusion 360 & Automatic Profile Detection",
        "meta_title": "Fusion 360 Structural Member & Auto Detect | RotaryCAM Docs",
        "meta_description": "Model tube frames in Fusion 360 with the Structural Member plugin, combine bend bodies, export STEP assemblies, and auto-detect profiles in RotaryCAM.",
        "hero_title_html": 'Fusion 360 &amp; <span class="text-gradient-amber">Automatic Profile Detection</span>',
        "hero_subtitle_html": 'How to model tube and pipe structures in <strong>Autodesk Fusion 360</strong> using the <strong>Structural Member (<code class="mono">SM</code>)</strong> plugin so RotaryCAM automatically detects every tube profile, wall thickness, and bend centerline straight from standard STEP B-Rep solids.',
        "steps_count": 8,
        "steps_label": "8 Steps • 11 Screenshots",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Recommended CAD Workflow:</strong> Standard STEP B-Rep (Shown in Fusion 360 SM)"},
            {"style": "", "html": "<strong>Geometry Detection:</strong> Automatic CAD Tube Recognition &amp; Sizing"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Start New Design in Fusion 360"},
            {"id": "step-2", "badge": "02", "label": "Create a 2D Centerline Sketch"},
            {"id": "step-3", "badge": "03", "label": "Draw Centerline Path &amp; Finish Sketch"},
            {"id": "step-4", "badge": "04", "label": "Generate Tubes with Structural Member"},
            {"id": "step-5", "badge": "05", "label": "Combine Bodies (Required for Cut &amp; Bend)"},
            {"id": "step-6", "badge": "06", "label": "Export Full Assembly as STEP (.step)"},
            {"id": "step-7", "badge": "07", "label": "Drop STEP File into RotaryCAM"},
            {"id": "step-8", "badge": "08", "label": "Verify Automatic Profile Detection"},
        ],
        "pagination_title": "Fusion 360 & Automatic Profile Detection",
        "pagination_desc": "Model clean hollow STEP solids so RotaryCAM auto-detects tube profiles out of the box",
        "hub_thumb": "assets/ai-cad-8-autodetect.png",
        "hub_thumb_alt": "RotaryCAM Fusion 360 Structural Member & Automatic Tube Detection",
        "hub_title": "Fusion 360 &amp; Automatic Profile Detection",
        "hub_desc": "Works with standard STEP B-Rep solids from any CAD system. This guide walks through Autodesk Fusion 360 Structural Member (SM) as a fast workflow to build clean hollow tubes, combine bend bodies, export STEP, and auto-detect every size and wall thickness.",
        "hub_topics": [
            "Automatic B-Rep detection from any STEP CAD (Fusion 360 SM workflow shown)",
            "Drawing 2D centerline sketches &amp; applying ANSI/AISC HSS/Pipe profiles",
            "Using `Modify → Combine` (`Join`) for Cut-and-Bend support",
            "Full-assembly STEP export &amp; zero-click automatic profile detection",
        ],
        "hub_cta_right": "11 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 3,
        "slug": "no-cad-wizard-and-tube-frames",
        "filename": "no-cad-wizard-and-tube-frames.html",
        "nav_short": "No-CAD & Frames",
        "sidebar_label": "No-CAD & 3D Tube Frames",
        "footer_label": "No-CAD & 3D Tube Frames",
        "breadcrumb_title": "No-CAD Part Design & 3D Tube Frame Designer",
        "meta_title": "No-CAD Part Design & 3D Tube Frames | RotaryCAM Docs",
        "meta_description": "Design 50 flat-sheet shapes and multi-plane 3D tube frames inside RotaryCAM with length, spacing, angle, and parallel constraints, rotated sheets, and STEP export.",
        "hero_title_html": 'No-CAD Part Design &amp; <span class="text-gradient-amber">3D Tube Frame Designer</span>',
        "hero_subtitle_html": 'Build flat brackets from the 50-shape 2D fabricator library or sketch complete 3D tube frames with US Imperial A500 and Metric EN 10219 HSS profiles, automatic saddle and box copes, rotated 2D sketch sheets, 3D Bay Extrude, and true 3D assembled STEP export.',
        "steps_count": 7,
        "steps_label": "7 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>2D Flat Library:</strong> 50 Shapes Across 7 Shop Categories + Sheet Gauge"},
            {"style": "", "html": "<strong>3D Tube Frames:</strong> Rotated 2D Sheets, &ang;/&parallel; Constraints, 3D Bay Extrude &amp; STEP Export"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Open Create Part (No-CAD)"},
            {"id": "step-2", "badge": "02", "label": "50-Shape 2D Fabricator Library"},
            {"id": "step-3", "badge": "03", "label": "3D Tube Frame &amp; HSS Profiles"},
            {"id": "step-4", "badge": "04", "label": "Snap Branches &amp; Flip Joint Priority"},
            {"id": "step-5", "badge": "05", "label": "Length, Spacing, Angle &amp; Parallel"},
            {"id": "step-6", "badge": "06", "label": "+ Add Sketch &amp; 3D Bay Extrude"},
            {"id": "step-7", "badge": "07", "label": "True 3D STEP &amp; Pack Mode"},
        ],
        "pagination_title": "No-CAD Part Design & 3D Tube Frame Designer",
        "pagination_desc": "Build 50-shape 2D brackets and multi-plane 3D tube frames straight inside RotaryCAM",
        "hub_thumb": None,
        "hub_custom_thumb_html": """<div class="docs-hub-code-preview">
              <div>
                <div class="code-line-muted"># Create Part (No-CAD) + 3D Tube Frame Designer</div>
                <div class="code-line-amber">50-Shape 2D Library: Plates, Flanges, Tabs, Gussets, Hinges, Gears</div>
                <div class="code-line-cyan">+ Add Sketch (90 deg / 45 deg) + 3D Bay Extrude</div>
              </div>
              <div>
                <div class="code-line-emerald">HSS-O / Square / Rect: Auto Saddle &amp; Box Copes</div>
                <div>Constraints: Length, Spacing, Angle (&ang;), Parallel (&parallel;)</div>
                <div class="code-line-amber">→ Open Frame in RotaryCAM (True 3D STEP + Pack Mode)</div>
              </div>
            </div>""",
        "hub_title": "No-CAD Part Design &amp; 3D Tube Frame Designer",
        "hub_desc": "Skip external CAD for shop brackets and weldments. Cut 50 flat-sheet shapes with live dimensioned previews or sketch 3D tube frames on rotated 2D sheets with automatic copes, miters, angle and parallel constraints, 3D Bay Extrude, and true 3D assembled STEP export.",
        "hub_topics": [
            '50-shape 2D library: Plates, Flanges, Chassis Tabs, Gussets, Hinges, Screens, Gears &amp; Wrenches',
            'US Imperial A500 &amp; Metric EN 10219 HSS-O, Square &amp; Rect profiles',
            'Unsplit rail snapping (<code class="mono">saddle_cope</code> / <code class="mono">box_cope</code>) &amp; click-to-flip Miter/Cope badges',
            'Multi-sketch rotated 2D sheets (<code class="mono">+ Add Sketch</code>), <code class="mono">&ang;</code>/<code class="mono">&parallel;</code> constraints &amp; 3D Bay Extrude',
        ],
        "hub_cta_right": "7-Step Practical Guide",
        "has_lightbox": False,
    },
    {
        "category": "rotary",
        "order": 4,
        "slug": "nesting",
        "filename": "nesting.html",
        "nav_short": "Nesting",
        "sidebar_label": "Multi-Part Stick Nesting",
        "footer_label": "Multi-Part Nesting",
        "breadcrumb_title": "Multi-Part Stick Nesting",
        "meta_title": "Multi-Part Tube Stick Nesting | RotaryCAM Docs",
        "meta_description": "Load multi-body STEP weldments, filter parts by tube profile, interlock miters and copes across 6000 mm sticks at 99.8% yield, and export .nc files.",
        "hero_title_html": 'Multi-Part <span class="text-gradient-amber">Stick Nesting</span>',
        "hero_subtitle_html": 'How to load a complex multi-body STEP weldment, group tubes by cross-section profile, automatically pack 17 parts across multiple <code class="mono">6000 mm</code> raw stock sticks at <code class="mono">99.8%</code> material utilization, and export per-stick G-code programs.',
        "steps_count": 6,
        "steps_label": "6 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Fixture Used:</strong> Headache Rack [COMPLEX] (37 Parts)"},
            {"style": "", "html": '<strong>Output:</strong> Multi-Stick 1D Bin Packing (<code class="mono">pack_stick_1.nc</code>, <code class="mono">pack_stick_2.nc</code>)'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Load 37-Part Headache Rack Fixture"},
            {"id": "step-2", "badge": "02", "label": "Open the Stock Nesting Tab"},
            {"id": "step-3", "badge": "03", "label": "Open the Cutting Profile Selector"},
            {"id": "step-4", "badge": "04", "label": "Select 25.4×25.4 mm HSS Profile (17 Parts)"},
            {"id": "step-5", "badge": "05", "label": "Review Multi-Stick Layout &amp; Compile G-Code"},
            {"id": "step-6", "badge": "06", "label": "Simulate &amp; Download Per-Stick .nc Files"},
        ],
        "pagination_title": "Multi-Part Stick Nesting",
        "pagination_desc": "Load a 37-part assembly, filter by cross-section & pack across multiple sticks",
        "hub_thumb": "assets/nesting-5-compile.png",
        "hub_thumb_alt": "RotaryCAM Multi-Part Pack Nesting Across Multiple Sticks",
        "hub_title": "Multi-Part Stick Nesting",
        "hub_desc": "Load a complex 37-part Headache Rack assembly, filter parts by detected cross-section profile, interlock miters &amp; copes with 180° flips + A-axis rolls and optional common-line sever cuts across two 6000 mm sticks at 99.8% efficiency, and export per-stick G-code.",
        "hub_topics": [
            "Automatic cross-section profile detection &amp; filtering",
            "Interlocking miter &amp; cope nesting (180° flip + A-axis roll)",
            "Optional single-cut common-line severing (50% fewer cutoff pierces)",
            "Per-stick `.nc` download &amp; 3D multi-stick simulation",
        ],
        "hub_cta_right": "6 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 5,
        "slug": "bending",
        "filename": "bending.html",
        "nav_short": "Bending",
        "sidebar_label": "Bending HSS & HSS-O",
        "footer_label": "Bending HSS & HSS-O",
        "breadcrumb_title": "Bending HSS & HSS-O Sticks",
        "meta_title": "Bending HSS & Round Pipe Sticks | RotaryCAM Docs",
        "meta_description": "Unfold 3D bent square HSS and round pipe STEP models into straight sticks with custom kerf relief cuts and spine widths, then preview and export G-code.",
        "hero_title_html": 'Bending <span class="text-gradient-amber">HSS &amp; HSS-O Sticks</span>',
        "hero_subtitle_html": 'How to load a 3D bent tube STEP model, automatically unfold its centerline into a straight stick with kerf-bending relief cuts, customize the number of relief cuts (<code class="mono">3 → 5</code>) and the uncut spine bridge width (<code class="mono">Edge Left: 30 mm</code>), preview the unfolded straight stick in 3D simulation, and download shop-ready G-code.',
        "steps_count": 8,
        "steps_label": "8 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Fixture Used:</strong> HSS Bending (Cut &amp; Bend, 3 Bends)"},
            {"style": "", "html": "<strong>Profiles Supported:</strong> Square/Rectangular HSS &amp; Round Tube (HSS-O)"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Select HSS Bending Fixture"},
            {"id": "step-2", "badge": "02", "label": "Select Bend #1 &amp; Click 'Cuts (3)'"},
            {"id": "step-3", "badge": "03", "label": "Inspect Expanded Relief Cuts"},
            {"id": "step-4", "badge": "04", "label": "Set Cuts to 5 &amp; Edge Left to 30 mm"},
            {"id": "step-5", "badge": "05", "label": "Preview Cut Simulation &amp; Download"},
            {"id": "step-6", "badge": "06", "label": "Mandrel Bender Mode"},
            {"id": "step-7", "badge": "07", "label": "Bender Die Library"},
            {"id": "step-8", "badge": "08", "label": "Printable LRA Setup Card"},
        ],
        "pagination_title": "Bending HSS & HSS-O Sticks",
        "pagination_desc": "Unfold 3D bent tubes into straight-stick kerf relief cut patterns",
        "hub_thumb": "assets/bending-4-configure-bend.png",
        "hub_thumb_alt": "RotaryCAM HSS & HSS-O Cut-and-Bend Unfolding",
        "hub_title": "Bending HSS &amp; HSS-O Sticks",
        "hub_desc": "Load a 3D bent tube STEP fixture, automatically unfold its 3 bends into a straight stick with kerf-bending relief slots, customize cut counts (`3 → 5`) and spine bridge width (`Edge Left: 30 mm`), preview in 3D, and download G-code.",
        "hub_topics": [
            "Automatic 3D bent-tube spine detection &amp; unfolding",
            "Collapsible per-bend relief cut inspection (`▸ Cuts (3)`)",
            "Custom relief cut count (`5`) &amp; living-hinge spine (`Edge Left: 30 mm`)",
            "3D straight-stick Cut Preview &amp; one-click `.nc` export",
        ],
        "hub_cta_right": "8 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 6,
        "slug": "tube-wrap-and-open-profiles",
        "filename": "tube-wrap-and-open-profiles.html",
        "nav_short": "Wrap & Beams",
        "sidebar_label": "Tube Wrap & Open Beams",
        "footer_label": "Tube Wrap & Open Beams",
        "breadcrumb_title": "2D Tube Wrapping, TEXT Scribing & Open-Profile Beamline Cutting",
        "meta_title": "2D DXF/SVG Tube Wrap & Open-Profile Beams | RotaryCAM Docs",
        "meta_description": "Wrap 2D DXF/SVG art and single-stroke Hershey DXF TEXT onto round pipe or HSS, and cut I-Beam, C-Channel, and Angle Iron on a 4-axis plasma table.",
        "hero_title_html": '2D DXF/SVG Tube Wrapping &amp; <span class="text-gradient-amber">Open-Profile Beamline Cutting</span>',
        "hero_subtitle_html": 'Wrap <code class="mono">.dxf</code> or <code class="mono">.svg</code> graphics and single-stroke <code class="mono">DXF TEXT</code> onto round pipe or HSS (<code class="mono">Maker</code> &amp; <code class="mono">Pro Shop</code>), or cut structural I-Beam, C-Channel, and Angle Iron on a 4-axis plasma table without a $150k beamline machine (<code class="mono">Pro Shop</code>).',
        "steps_count": 5,
        "steps_label": "5 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Part A (Maker &amp; Pro):</strong> DXF/SVG Tube Wrap + Single-Stroke TEXT Scribe"},
            {"style": "", "html": "<strong>Part B (Pro Shop):</strong> I-Beam, C-Channel &amp; Angle Iron 4-Axis Beamline"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Wrap DXF / SVG onto Pipe or HSS"},
            {"id": "step-2", "badge": "02", "label": "Single-Stroke TEXT &amp; 0&deg;/360&deg; Unwrap"},
            {"id": "step-3", "badge": "03", "label": "Open-Profile Beamline Pipeline"},
            {"id": "step-4", "badge": "04", "label": "I-Beam Flanges, Web &amp; 45&deg; Clearance"},
            {"id": "step-5", "badge": "05", "label": "C-Channel &amp; Angle Corner Pivots"},
        ],
        "pagination_title": "2D DXF/SVG Tube Wrapping & Open-Profile Beamline Cutting",
        "pagination_desc": "Wrap 2D DXF/SVG art and TEXT scribes on tubes, or cut I-Beam, C-Channel, and Angle Iron",
        "hub_thumb": "assets/tube-wrap-1-panel.png",
        "hub_thumb_alt": "RotaryCAM Wrap DXF/SVG onto Tube Panel with 3D Wrapped Preview",
        "hub_title": "2D Tube Wrapping &amp; Open-Profile Beamline Cutting",
        "hub_desc": "Wrap 2D DXF/SVG logos, slots, and single-stroke Hershey DXF TEXT onto round pipe or HSS with continuous 0&deg;/360&deg; seam unwrapping, or run dedicated 4-axis beamline cuts on I-Beam, C-Channel, and Angle Iron.",
        "hub_topics": [
            'Exact (1:1) or Circumference Stretch DXF/SVG wrap with Axial X, Clock A (0&deg;&ndash;360&deg;) &amp; Rotate 90&deg;',
            'Single-stroke Hershey <code class="mono">DXF TEXT</code> / <code class="mono">MTEXT</code> scribing across <code class="mono">0&deg;/360&deg;</code> seams',
            'I-Beam outside flanges, tangential tip lead-ins &amp; <code class="mono">45&deg;</code> web knee-clearance (<code class="mono">Pro Shop</code>)',
            'C-Channel &amp; Angle Iron corner pivots, coplanar seam merging &amp; edge-start severs (<code class="mono">Pro Shop</code>)',
        ],
        "hub_cta_right": "3 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 7,
        "slug": "tutorial-smart-cam",
        "filename": "tutorial-smart-cam.html",
        "nav_short": "Smart CAM",
        "sidebar_label": "Fabrication-Aware Smart CAM",
        "footer_label": "Fabrication-Aware Smart CAM",
        "breadcrumb_title": "Fabrication-Aware Smart CAM (Pro Shop)",
        "meta_title": "Fabrication-Aware Smart CAM (Pro Shop) | RotaryCAM Docs",
        "meta_description": "Compare raw CAD against shop-adjusted cut paths in Preview mode, dial in caliper wall, ERW seam, and cosmetic show faces, revert individual cuts in 1 click, and run Smart CAM across multi-stick nested packs.",
        "hero_title_html": 'Fabrication-Aware <span class="text-gradient-amber">Smart CAM</span> (<code class="mono">Pro Shop</code>)',
        "hero_subtitle_html": 'Dial in weld fit-up recesses, caliper wall thickness, ERW weld seam clearance, and cosmetic show faces with zero silent magic. Compare adjusted cuts against raw CAD in 3D, revert any cut in one click, and carry Smart CAM straight into multi-stick Pack Mode.',
        "steps_count": 4,
        "steps_label": "4 Steps • Pro Shop",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Tier:</strong> Pro Shop Only &bull; Off / Preview / Auto"},
            {"style": "", "html": "<strong>Controls:</strong> 3D Smart CAM Diff &bull; Material &amp; Shop Inputs &bull; 1-Click Revert &bull; Pack Mode"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Preview Mode &amp; 3D Smart CAM Diff"},
            {"id": "step-2", "badge": "02", "label": "Material &amp; Shop Inputs + 1-Click Revert"},
            {"id": "step-3", "badge": "03", "label": "Multi-Stick Pack Mode &amp; Common-Line"},
            {"id": "step-4", "badge": "04", "label": "Set Shop Default in Preferences"},
        ],
        "pagination_title": "Fabrication-Aware Smart CAM (Pro Shop)",
        "pagination_desc": "Preview 3D raw-vs-adjusted cut diffs, tune shop inputs, revert per cut, and run across nested sticks",
        "hub_thumb": "assets/smart-cam-preview-overlay.png",
        "hub_thumb_alt": "RotaryCAM Fabrication-Aware Smart CAM in Preview mode with 3D Smart CAM Diff and Safety & Fitup Warnings",
        "hub_title": "Fabrication-Aware Smart CAM (Pro Shop)",
        "hub_desc": 'Compare raw CAD against adjusted cut paths in <code class="mono">Preview</code> mode, dial in caliper wall, ERW seam, and cosmetic show faces, revert any cut in one click, and carry adjustments across nested sticks.',
        "hub_topics": [
            '<code class="mono">Off</code> / <code class="mono">Preview</code> / <code class="mono">Auto</code> modes + shop default in <strong>Preferences</strong>',
            '<strong>Show Smart CAM Diff</strong> 3D overlay + live <strong>Safety &amp; Fitup Warnings</strong>',
            '<strong>Material &amp; Shop Inputs</strong> + flap-disc heel notes &amp; 1-click <strong>Revert to Raw CAD</strong>',
            'Multi-stick <strong>Pack Mode</strong> parity with <code class="mono">180&deg;</code> flips &amp; common-line arbitration',
        ],
        "hub_cta_right": "3 Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 8,
        "slug": "tab-and-slot-joinery",
        "filename": "tab-and-slot-joinery.html",
        "nav_short": "Tab & Slot",
        "sidebar_label": "Auto Tab & Slot Joinery",
        "footer_label": "Auto Tab & Slot Joinery",
        "breadcrumb_title": "Auto Tab & Slot Weldment Joinery (Pro Shop)",
        "meta_title": "Auto Tab & Slot Weldment Joinery (Pro Shop) | RotaryCAM Docs",
        "meta_description": "Add self-fixturing 45-degree chamfered tabs, kerf-cleared receiving slots with T-Bone or Dog-Bone corner reliefs, and Auto Poka-Yoke offsets to multi-part STEP weldments.",
        "hero_title_html": 'Auto <span class="text-gradient-amber">Tab &amp; Slot</span> Weldment Joinery (<code class="mono">Pro Shop</code>)',
        "hero_subtitle_html": 'Skip layout jigs and tape-measure clamping. Turn any multi-part <code class="mono">.step</code> weldment into self-fixturing tabs and kerf-cleared receiving slots with T-Bone or Dog-Bone corner reliefs, Auto Poka-Yoke anti-reversal offsets, and zero-click Smart CAM Auto.',
        "steps_count": 5,
        "steps_label": "5 Steps • Pro Shop",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Tier:</strong> Pro Shop Only &bull; Standalone Slot Corner Relief in Maker &amp; Pro"},
            {"style": "", "html": "<strong>Features:</strong> Auto Tab &amp; Slot &bull; Auto Poka-Yoke &bull; T-Bone / Dog-Bone Corner Relief &bull; Smart CAM Auto"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Find Seams &amp; Assembly Overview"},
            {"id": "step-2", "badge": "02", "label": "Inspect the Tabbed End Cut"},
            {"id": "step-3", "badge": "03", "label": "Receiving Slot &amp; Corner Relief"},
            {"id": "step-4", "badge": "04", "label": "Auto Poka-Yoke &amp; Smart CAM Auto"},
            {"id": "step-5", "badge": "05", "label": "3D Cut Sim, G-Code &amp; Revert"},
        ],
        "pagination_title": "Auto Tab & Slot Weldment Joinery (Pro Shop)",
        "pagination_desc": "Self-fixturing tabs, corner-relieved slots, Auto Poka-Yoke offsets, and zero-click Smart CAM Auto",
        "hub_thumb": "assets/tab-slot-3-receiver-slot-zoom.png",
        "hub_thumb_alt": "Zoomed 3D receiving slot on tube P16 with four T-Bone corner relief lobes, tangent lead-in, and lead-out",
        "hub_title": "Auto Tab &amp; Slot Weldment Joinery (Pro Shop)",
        "hub_desc": 'Turn multi-part <code class="mono">.step</code> weldments into self-fixturing 45&deg;-chamfered tabs and kerf-cleared receiving slots with T-Bone or Dog-Bone corner reliefs, Auto Poka-Yoke anti-reversal offsets, and zero-click Smart CAM Auto.',
        "hub_topics": [
            'Part-filtered seams + movable, pop-out <strong>All Assembly Tabs &amp; Slots</strong> window',
            '45&deg;-chamfered end tabs protected from common-line sever flattening',
            'Receiving slots with <strong>T-Bone / Dog-Bone</strong> relief, THC lock &amp; 60% speed cap',
            '<strong>Auto Poka-Yoke</strong> (+8.0 mm offset) + zero-click <strong>Smart CAM Auto</strong> &amp; 1-click revert',
        ],
        "hub_cta_right": "4 Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "rotary",
        "order": 9,
        "slug": "weldment-fabrication-synthesis",
        "filename": "weldment-fabrication-synthesis.html",
        "nav_short": "Fab Synthesis",
        "sidebar_label": "Weldment Fab Synthesis & Fit-Up",
        "footer_label": "Weldment Fab Synthesis & Fit-Up",
        "breadcrumb_title": "Weldment Fabrication Synthesis & Shop Fit-Up Packet",
        "meta_title": "Weldment Fabrication Synthesis & Shop Fit-Up Packet | RotaryCAM Docs",
        "meta_description": "Flag ASTM A385 galvanizing traps, add AISC snipes, captive caps, Auto Tube Origami, over-length splices, weld shrinkage growth, and flat-pack welding jigs.",
        "hero_title_html": 'Weldment <span class="text-gradient-amber">Fab Synthesis</span> &amp; Shop Fit-Up Packet',
        "hero_subtitle_html": 'Flag ASTM A385 galvanizing explosion traps, add zero-extra-pierce vent V-notches, AISC mill-fillet snipes, weld scallops, captive joinery, <strong>Auto Tube Origami</strong> fold notches, <strong>Over-Length Splices</strong>, <strong>Weld Shrinkage</strong> pre-growth, and one-click <strong>Flat-Pack Welding Jigs</strong>, then hand your welder an animated <strong>Shop Fit-Up Tablet View</strong> and printable <strong>Build Sheet PDF</strong>.',
        "steps_count": 10,
        "steps_label": "10 Steps • Pro Shop",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Tier:</strong> Warnings Free on All Tiers &bull; Auto Synthesis, Origami, Splices, Shrinkage &amp; Jigs in Pro Shop"},
            {"style": "", "html": "<strong>Outputs:</strong> ASTM A385 Vents &bull; Tube Origami &bull; Splices &bull; Shrinkage &bull; Flat-Pack Jigs &bull; Tablet &amp; PDF"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Finish Mode &amp; ASTM A385 Vents"},
            {"id": "step-2", "badge": "02", "label": "Complete Color-Coding Guide"},
            {"id": "step-3", "badge": "03", "label": "View All, Snipes, Scallops &amp; Caps"},
            {"id": "step-4", "badge": "04", "label": "Pro Shop Smart CAM Defaults"},
            {"id": "step-5", "badge": "05", "label": "Shop Fit-Up Tablet View"},
            {"id": "step-6", "badge": "06", "label": "Printable Build Sheet PDF"},
            {"id": "step-7", "badge": "07", "label": "Auto Tube Origami (Fold-and-Weld)"},
            {"id": "step-8", "badge": "08", "label": "Flat-Pack Welding Jigs &amp; Nesting"},
            {"id": "step-9", "badge": "09", "label": "Over-Length Bar Splices"},
            {"id": "step-10", "badge": "10", "label": "Weld Shrinkage Compensation"},
        ],
        "pagination_title": "Weldment Fabrication Synthesis & Shop Fit-Up Packet",
        "pagination_desc": "ASTM A385 vents, AISC snipes, captive joinery, Auto Tube Origami, over-length splices, weld shrinkage growth, flat-pack jigs, Fit-Up Tablet, and Build Sheet PDF",
        "hub_thumb": "assets/fab-synthesis-4-fitup-tablet.png",
        "hub_thumb_alt": "RotaryCAM Shop Fit-Up Tablet View showing 3D assembly step motion, 37 build steps, scribe witness-mark lookup, balanced tack checklist, and MIG filler summary",
        "hub_title": "Weldment Fab Synthesis &amp; Shop Fit-Up Packet",
        "hub_desc": 'Catch ASTM A385 galvanizing traps, add zero-pierce vents, AISC snipes, captive joinery, <strong>Auto Tube Origami</strong> fold notches, <strong>Over-Length Splices</strong>, <strong>Weld Shrinkage</strong> pre-growth, and <strong>Flat-Pack Welding Jigs</strong>, plus a <strong>Shop Fit-Up Tablet View</strong> and <strong>Build Sheet PDF</strong>.',
        "hub_topics": [
            'Part-scoped <strong>ASTM A385</strong> galvanizing checks, 0-pierce Corner V-Notches &amp; 14-color shop legend',
            '<strong>AISC</strong> mill-fillet snipes, 4-axis vs. 5-axis scallops &amp; hands-free captive end-caps',
            '<strong>Auto Tube Origami</strong> 3-wall fold notches with Manual Per-Joint Fold Picker &amp; droop-safe cut order',
            '<strong>Over-Length Splices</strong> (60&deg; stepped scarf + ERW flash-safe sleeves) &amp; <strong>Weld Shrinkage</strong> pre-growth',
            'One-click <strong>Flat-Pack Egg-Crate Welding Jigs</strong> (dual-pose cold/hot cradles) &amp; <strong>Build Sheet PDF</strong>',
        ],
        "hub_cta_right": "8 Screenshots + Sample PDF",
        "has_lightbox": True,
    },
    {
        "category": "business",
        "order": 1,
        "slug": "shop-suite-quoting-and-batch",
        "filename": "shop-suite-quoting-and-batch.html",
        "nav_short": "Shop Suite",
        "sidebar_label": "Shop Suite: Quote & Batch",
        "footer_label": "Shop Suite: Quote & Batch",
        "breadcrumb_title": "Shop Suite: Quoting, CSV BOM, Batch .zip & Shop Traveler",
        "meta_title": "Shop Suite: Quoting, CSV BOM, Batch .zip & Shop Traveler | RotaryCAM Docs",
        "meta_description": "Turn active CAD assemblies into customer PDF quotes, reconcile CSV BOMs with non-CAD hardware, batch-export whole-BOM .zip packets, and print Shop Travelers with SHA-256 hashes.",
        "hero_title_html": 'Shop Suite: <span class="text-gradient-amber">Quoting, CSV BOM, Batch .zip &amp; Shop Traveler</span>',
        "hero_subtitle_html": 'Quote jobs from real cut length and pierce counts, reconcile <code class="mono">CSV BOM</code> quantities and buyout hardware into Pack Mode, batch-compile every tube and plate profile into one <code class="mono">.zip</code>, and hand the table a <code class="mono">Shop Traveler PDF</code> stamped with matching <code class="mono">SHA-256</code> hashes.',
        "steps_count": 5,
        "steps_label": "5 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Shop Outputs:</strong> Customer Quote PDF &bull; Batch .zip &bull; Shop Traveler PDF"},
            {"style": "", "html": '<strong>Verification:</strong> <code class="mono">00_MANIFEST.json</code> &amp; per-<code class="mono">.nc</code> <code class="mono">SHA-256</code> Hashes'},
            {"style": "", "html": '<strong>Licensing:</strong> <code class="mono">Pro Shop</code> Only'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Job Cost &amp; Customer Quote PDF"},
            {"id": "step-2", "badge": "02", "label": "CSV BOM Import &amp; Reconciliation"},
            {"id": "step-3", "badge": "03", "label": "Whole-BOM Batch .zip Export"},
            {"id": "step-4", "badge": "04", "label": "Shop Traveler PDF &amp; SHA-256"},
            {"id": "step-5", "badge": "05", "label": "Shop Floor Handoff Checklist"},
        ],
        "pagination_title": "Shop Suite: Quoting, CSV BOM, Batch .zip & Shop Traveler",
        "pagination_desc": "Build customer PDF quotes, reconcile CSV BOMs, batch-export .zip packets, and print Shop Travelers",
        "hub_thumb": "assets/shop-suite-1-quote-modal.png",
        "hub_thumb_alt": "RotaryCAM Job Cost and Customer Quote modal with live rate cards and PDF downloads",
        "hub_title": "Shop Suite: Quoting, CSV BOM, Batch .zip &amp; Shop Traveler (<code class=\"mono\">Pro Shop</code>)",
        "hub_desc": "Requires Pro Shop. Quote multi-profile weldments from live cut stats, import <code class=\"mono\">CSV BOM</code> part counts and non-CAD hardware, batch-compile every tube and plate profile into one <code class=\"mono\">.zip</code>, and print <code class=\"mono\">SHA-256</code> verified Shop Travelers.",
        "hub_topics": [
            'Live shop rate cards, PO reference, markup % &amp; customer PDF quotes',
            '<code class="mono">CSV BOM</code> import, CAD solid matching, Pack Mode sync &amp; non-CAD buyouts',
            'One-pass whole-BOM <code class="mono">Batch Export (.zip)</code> with per-profile <code class="mono">.nc</code> &amp; <code class="mono">00_MANIFEST.json</code>',
            'Standalone or embedded <code class="mono">00_SHOP_TRAVELER.pdf</code> with <code class="mono">SHA-256</code> cut verification',
        ],
        "hub_cta_right": "4 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "business",
        "order": 2,
        "slug": "recent-search-and-metadata",
        "filename": "recent-search-and-metadata.html",
        "nav_short": "Search & Metadata",
        "sidebar_label": "Recent Search & Metadata",
        "footer_label": "Recent Search & Metadata",
        "breadcrumb_title": "Recent Models Search & Job Metadata",
        "meta_title": "Recent Models Search & Job Metadata | RotaryCAM Docs",
        "meta_description": "Tag STEP, DXF, and SVG jobs with Customer ID, Invoice ID, and custom metadata fields, then search Recent Models by text, metadata key, or date.",
        "hero_title_html": 'Recent Models Search &amp; <span class="text-gradient-amber">Job Metadata</span>',
        "hero_subtitle_html": 'Tag any <code class="mono">STEP</code>, <code class="mono">DXF</code>, or <code class="mono">SVG</code> job with customer, invoice, and custom shop fields below <strong>Plasma Cut</strong>, then filter <strong>Recent Models</strong> on the home screen by free text, <code class="mono">metadata-key = value</code>, or <code class="mono">created_on = YYYY-MM-DD</code>.',
        "steps_count": 3,
        "steps_label": "3 Steps",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Applies To:</strong> All Tiers (STEP, DXF &amp; SVG Sessions)"},
            {"style": "", "html": '<strong>Queries:</strong> Free Text &bull; <code class="mono">key = value</code> &bull; <code class="mono">created_on = YYYY-MM-DD</code>'},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Tag Jobs in Metadata Sidebar"},
            {"id": "step-2", "badge": "02", "label": "Search Recent Models"},
            {"id": "step-3", "badge": "03", "label": "Automatic Past-Job Indexing"},
        ],
        "pagination_title": "Recent Models Search & Job Metadata",
        "pagination_desc": "Tag jobs with customer, invoice, and custom fields and search Recent Models by key or date",
        "hub_thumb": "assets/recent-search-2-partial-results.png",
        "hub_thumb_alt": "RotaryCAM Recent Models filtered by customer-id = ACME-42 showing matching job metadata badges",
        "hub_title": "Recent Models Search &amp; Job Metadata",
        "hub_desc": 'Tag any STEP, DXF, or SVG job in the <strong>Metadata</strong> sidebar below <strong>Plasma Cut</strong>, then filter <strong>Recent Models</strong> by text, <code class="mono">metadata-key = value</code>, or <code class="mono">created_on = YYYY-MM-DD</code>.',
        "hub_topics": [
            'Built-in <code class="mono">Customer ID</code>, <code class="mono">Customer Name</code> &amp; <code class="mono">Invoice ID</code> fields',
            'Custom shop tags via <code class="mono">+ Add</code> (e.g. <code class="mono">po-number</code>, <code class="mono">material-lot</code>)',
            'Instant search by text, <code class="mono">key = value</code> &amp; <code class="mono">created_on = YYYY-MM-DD</code> + <code class="mono">?</code> help',
            'Automatic first-launch indexing of existing processed jobs',
        ],
        "hub_cta_right": "2 Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "business",
        "order": 3,
        "slug": "mcp-offline-workflows",
        "filename": "mcp-offline-workflows.html",
        "nav_short": "MCP & AI",
        "sidebar_label": "Offline MCP & AI Automation",
        "footer_label": "Offline MCP & AI Automation",
        "breadcrumb_title": "Offline Model Context Protocol (MCP) & AI Automation",
        "meta_title": "Offline MCP Server & AI Automation | RotaryCAM Docs",
        "meta_description": "Connect Claude Desktop, Cursor, or LM Studio to 55 offline rotarycam-mcp tools for Smart CAM, 1D/2D nesting, parametric CAD, Lua posts, and PDF quoting.",
        "hero_title_html": 'Offline Model Context Protocol (MCP) &amp; <span class="text-gradient-amber">AI Automation</span>',
        "hero_subtitle_html": 'Connect local AI assistants (Claude Desktop, Cursor, VS Code, LM Studio) to all 55 offline <code class="mono">rotarycam-mcp</code> tools: compute drive math, import XML configs, review Smart CAM overrides (with live browser WebMCP parity), configure 1D/2D nesting and Sheet Indexing, build parametric parts and mandrel bend cards, edit Lua 5.4 posts and cut charts, and export Quote/Shop Traveler PDFs and whole-BOM <code class="mono">.zip</code> packets.',
        "steps_count": 11,
        "steps_label": "11 Steps • Integration Guide",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>55 Offline Tools:</strong> 3 Prompts &bull; 3 References &bull; Zero Cloud"},
            {"style": "", "html": "<strong>Supported Clients:</strong> Claude Desktop, Cursor, VS Code, LM Studio, Browser WebMCP"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Locate Binary &amp; Activate License"},
            {"id": "step-2", "badge": "02", "label": "Configure Claude Desktop"},
            {"id": "step-3", "badge": "03", "label": "Configure Cursor &amp; VS Code"},
            {"id": "step-4", "badge": "04", "label": "Air-Gapped Setup with Open LLMs"},
            {"id": "step-5", "badge": "05", "label": "Drive Math &amp; Saved Machines"},
            {"id": "step-6", "badge": "06", "label": "Inspect &amp; Edit CAD Jobs"},
            {"id": "step-7", "badge": "07", "label": "Smart CAM Review &amp; WebMCP"},
            {"id": "step-8", "badge": "08", "label": "1D/2D Nesting, Indexing &amp; G-Code"},
            {"id": "step-9", "badge": "09", "label": "Parametric Parts, Overlays &amp; Bends"},
            {"id": "step-10", "badge": "10", "label": "Lua Posts, XML &amp; Cut Charts"},
            {"id": "step-11", "badge": "11", "label": "BOMs, Quotes &amp; Shop Packets"},
        ],
        "pagination_title": "Offline MCP & AI Automation",
        "pagination_desc": "Run 55 offline CAM, Smart CAM, nesting, Lua post, and quoting tools from your local AI assistant",
        "hub_thumb": None,
        "hub_custom_thumb_html": """<div class="docs-hub-code-preview">
              <div>
                <div class="code-line-muted"># rotarycam-mcp (55 offline tools)</div>
                <div class="code-line-amber">→ analyze_step("rollcage.step")</div>
                <div class="code-line-cyan">→ get_smart_cam_plan(mode="pack")</div>
              </div>
              <div>
                <div class="code-line-emerald">→ configure_pack(sheet_index_enabled=true)</div>
                <div>→ generate_gcode(mode="pack")</div>
                <div class="code-line-amber">→ export_batch_zip("job-402.zip")</div>
              </div>
            </div>""",
        "hub_title": "Offline MCP &amp; AI Automation",
        "hub_desc": "Connect Claude Desktop, Cursor, or LM Studio to all 55 offline `rotarycam-mcp` tools. Review Smart CAM overrides (with live browser WebMCP status), run 1D/2D nesting and Sheet Indexing, build parametric parts and mandrel LRA cards, edit Lua 5.4 posts, and export Quote/Shop Traveler PDFs.",
        "hub_topics": [
            "55 offline stdio tools for macOS, Linux, and Windows",
            "Smart CAM review, raw-CAD revert, and browser WebMCP parity",
            "1D/2D nesting, Sheet Indexing, parametric parts &amp; mandrel bender dies",
            "Lua 5.4 posts, CSV cut charts, BOM quotes, Traveler PDFs &amp; `.zip` packets",
        ],
        "hub_cta_right": "11-Step Technical Reference",
        "has_lightbox": False,
    },
    {
        "category": "business",
        "order": 4,
        "slug": "changelog",
        "filename": "changelog.html",
        "canonical_url": "https://rotarycam.app/changelog.html",
        "nav_short": "Changelog",
        "sidebar_label": "Build Info & Changelog",
        "footer_label": "Build Info & Changelog",
        "breadcrumb_title": "Build Information & Changelog",
        "meta_title": "Build Info, File Paths & Changelog | RotaryCAM Docs",
        "meta_description": "Check your RotaryCAM version and Git commit hash, locate saved machine profiles and cut charts on macOS, Windows, and Linux, and copy diagnostics.",
        "hero_title_html": 'Build Information &amp; <span class="text-gradient-amber">Changelog</span>',
        "hero_subtitle_html": 'How to verify your running RotaryCAM version, Git commit hash, UTC build timestamp, platform architecture, and release changelog directly inside the application, and copy one-click diagnostics when reporting shop-floor feedback.',
        "steps_count": 3,
        "steps_label": "3 Steps • Diagnostics & Storage",
        "meta_pills": [
            {"style": "cyan", "html": "<strong>Location:</strong> Top-Right Header Bar (<code class=\"mono\">ⓘ About</code>)"},
            {"style": "", "html": "<strong>Includes:</strong> System File Locations (macOS / Windows / Linux) &amp; Diagnostics"},
        ],
        "toc": [
            {"id": "step-1", "badge": "01", "label": "Click 'ⓘ About' in Top-Right Header"},
            {"id": "step-2", "badge": "02", "label": "Inspect Build Metadata &amp; Changelog"},
            {"id": "storage-locations", "badge": "03", "label": "System File &amp; Data Locations"},
            {"id": "release-transcript", "badge": "LOG", "label": "Recent Release Highlights"},
        ],
        "pagination_title": "Build Information & Changelog",
        "pagination_desc": "Access version metadata, find local machine profiles & cut charts, and review release highlights",
        "hub_thumb": "assets/changelog-2-modal.png",
        "hub_thumb_alt": "RotaryCAM About Modal with Build Information & Changelog",
        "hub_title": "Build Information &amp; Changelog",
        "hub_desc": "Open the built-in `ⓘ About` modal from the top-right header bar to verify your installed version, Git commit hash, and license status, locate saved machine profiles, cut charts and offline licenses on disk (macOS, Windows, Linux), browse release highlights, and copy system diagnostics.",
        "hub_topics": [
            "Top-right `ⓘ About` quick access from any workspace tab",
            "Version, Git commit hash, platform &amp; license status table",
            "Local file locations: machine profiles, cut charts &amp; offline licenses",
            "One-click `📦 Download Diagnostics (.zip)` for support tickets",
        ],
        "hub_cta_right": "2 Annotated Screenshots",
        "has_lightbox": True,
    },
    {
        "category": "business",
        "order": 5,
        "slug": "diagnostics-and-bug-reports",
        "filename": "diagnostics-and-bug-reports.html",
        "nav_short": "Diagnostics",
        "sidebar_label": "Diagnostics & Bug Reports",
        "footer_label": "Diagnostics & Bug Reports",
        "breadcrumb_title": "Diagnostics & Bug Reports (Debug Archive & IR Trace)",
        "meta_title": "Diagnostics & Bug Reports (Debug Archive & IR Trace) | RotaryCAM Docs",
        "meta_description": "When and how to export rotarycam-diagnostics.zip from About or rotarycam-ir-trace-*.json from G-Code Preview for fast shop-floor support.",
        "hero_title_html": 'Diagnostics &amp; <span class="text-gradient-amber">Bug Reports</span>',
        "hero_subtitle_html": 'Export <code class="mono">rotarycam-diagnostics.zip</code> from <code class="mono">ⓘ About</code> for crashes or UI errors, or <code class="mono">rotarycam-ir-trace-*.json</code> from G-Code Preview for cut-path, kerf, pierce, or G-code bugs. Both save strictly locally.',
        "steps_count": 4,
        "steps_label": "4 Steps • Support Guide",
        "meta_pills": [
            {"style": "cyan", "html": '<strong>Exports:</strong> <code class="mono">rotarycam-diagnostics.zip</code> &bull; <code class="mono">rotarycam-ir-trace-*.json</code>'},
            {"style": "", "html": "<strong>Privacy:</strong> Saved Locally on Disk &bull; Zero Auto-Uploads"},
        ],
        "toc": [
            {"id": "when-to-send", "badge": "01", "label": "Debug Archive vs. IR Trace"},
            {"id": "debug-archive", "badge": "02", "label": "Option 1: Send Debug Archive"},
            {"id": "ir-trace", "badge": "03", "label": "Option 2: Export IR Trace"},
            {"id": "how-to-send", "badge": "04", "label": "How to Send Your Report"},
        ],
        "pagination_title": "Diagnostics & Bug Reports",
        "pagination_desc": "Export Debug Archives (.zip) and IR Traces (.json) locally for fast cut-path and app troubleshooting",
        "hub_thumb": None,
        "hub_custom_thumb_html": """<div class="docs-hub-code-preview">
              <div>
                <div class="code-line-muted"># 1. App crashes, UI glitches, safety badges</div>
                <div class="code-line-amber">ⓘ About &rarr; 📦 Send Debug Archive</div>
                <div class="code-line-cyan">&rarr; rotarycam-diagnostics.zip</div>
              </div>
              <div>
                <div class="code-line-muted"># 2. Cut-path, kerf, lead-in, G-code bugs</div>
                <div class="code-line-emerald">G-Code Preview &rarr; 🔬 IR Trace</div>
                <div class="code-line-cyan">&rarr; rotarycam-ir-trace-*.json</div>
              </div>
            </div>""",
        "hub_title": "Diagnostics &amp; Bug Reports",
        "hub_desc": "Know when to export <code class=\"mono\">rotarycam-diagnostics.zip</code> from <code class=\"mono\">ⓘ About</code> vs. <code class=\"mono\">rotarycam-ir-trace-*.json</code> from G-Code Preview so support can reproduce your exact issue locally.",
        "hub_topics": [
            "Quick decision table: Debug Archive vs. IR Trace",
            "<code class=\"mono\">ⓘ About</code> &rarr; <code class=\"mono\">📦 Send Debug Archive</code> (logs, timings, safety alerts)",
            "G-Code Preview &rarr; <code class=\"mono\">🔬 IR Trace</code> (geometry, cut chart, toolpaths)",
            "100% local exports with zero automatic uploads",
        ],
        "hub_cta_right": "4-Step Support Guide",
        "has_lightbox": False,
    },
]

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
    version.sync_static_versions(ROOT_DIR, VERSION, BETA_LABEL)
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
    extra = [ROOT_DIR / "assets" / "theme.css", DOCS_OUT_DIR / "docs.css", ROOT_DIR / "blog" / "blog.css", ROOT_DIR / "blog" / "feed.xml", ROOT_DIR / "assets" / "conversion.css", ROOT_DIR / "assets" / "email-capture.css"]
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
        version.verify_version_consistency(ROOT_DIR, VERSION, BETA_LABEL)
        blog_builder.verify_blog(ROOT_DIR, built_blog_posts, SITE_BASE)
