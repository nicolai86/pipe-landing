"""
Topic-matched blog CTAs (`scripts/blog_cta.py`)
===============================================
Picks a call-to-action variant for each blog post from its frontmatter tags,
decides whether the intro-pricing line is shown for a given build date, and
inserts the inline callout right after the post intro at the top level of the
rendered body HTML.
"""

from __future__ import annotations

import re
from datetime import date

INTRO_PRICING_ENDS = date(2027, 1, 4)

DOWNLOAD_PATH = "download/thanks.html"
THC_PATH = "plasma-thc.html"

# Checked in order; the first variant with a matching tag wins.
VARIANT_TAGS: tuple[tuple[str, frozenset[str]], ...] = (
    ("thc", frozenset({"thc", "ohmic", "step-interposing"})),
    (
        "flat",
        frozenset(
            {
                "flat-sheet", "flat-sheet-nesting", "nesting", "dxf", "svg", "sheet-indexing",
                "g68", "daisy-chain", "micro-bridge", "remnants", "kerf", "bolt-holes",
            }
        ),
    ),
    (
        "rotary",
        frozenset(
            {
                "rotary", "rotary-nesting", "tube-cutting", "tube-origami", "hss", "ibeam",
                "structural-steel", "open-section", "step", "b-rep", "welding-jigs", "3d-cad",
            }
        ),
    ),
)

VARIANTS: dict[str, dict[str, str]] = {
    "thc": {
        "kicker": "Hardware THC",
        "title": "Hold torch height on warped plate",
        "text": "10 kHz step/dir height control that plugs in next to the controller you already run.",
        "button": "See the 10 kHz Plasma THC",
        "href": THC_PATH,
    },
    "rotary": {
        "kicker": "Tube, pipe, and STEP",
        "title": "Cut parts straight from your STEP file",
        "text": "Load a STEP tube weldment or sheet-metal part, check every cut in the simulator, post rotary or flat G-code. Runs offline.",
        "button": "Download the Free Trial",
        "href": DOWNLOAD_PATH,
    },
    "flat": {
        "kicker": "Plate and nesting",
        "title": "Nest your DXF parts on plate",
        "text": "Drop in DXF or SVG, true-shape nest on your sheet, post G-code for your controller. Runs offline.",
        "button": "Download the Free Trial",
        "href": DOWNLOAD_PATH,
    },
    "default": {
        "kicker": "RotaryCAM",
        "title": "Try it on your own table",
        "text": "STEP, DXF, or SVG in. Simulated G-code out for 19 controllers. Runs offline.",
        "button": "Download the Free Trial",
        "href": DOWNLOAD_PATH,
    },
}


def variant_for_tags(tags: list[str]) -> str:
    """Return the CTA variant key for a post's tags."""
    tag_set = {t.strip().lower() for t in tags}
    for key, wanted in VARIANT_TAGS:
        if tag_set & wanted:
            return key
    return "default"


def cta_for_tags(tags: list[str]) -> dict[str, str]:
    key = variant_for_tags(tags)
    return {"key": key, **VARIANTS[key]}


def intro_pricing_banner(as_of: date) -> str | None:
    """Return the intro-pricing line for a build date, or None once it has ended."""
    if as_of > INTRO_PRICING_ENDS:
        return None
    prices = "$199 Maker / $399 Pro"
    later = "Then $249 / $499."
    if as_of == INTRO_PRICING_ENDS:
        return f"RotaryCAM intro pricing ends today: {prices}. {later}"
    return f"RotaryCAM intro pricing: {prices} until Jan 4. {later}"


_TAG_RE = re.compile(r"<(/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(/?)>")
_VOID = frozenset({"area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"})


def insert_after_intro(body_html: str, callout_html: str) -> str:
    """Insert `callout_html` at the top level after the post intro.

    Placement: immediately before the first top-level `<h2`; otherwise right after
    the second top-level `</p>`. Nested elements (details, pre, lists, tables,
    figures, blockquotes) never receive the callout. Returns the body unchanged
    when neither anchor exists.
    """
    depth = 0
    closed_paragraphs = 0
    after_second_p: int | None = None
    pos = 0
    while (m := _TAG_RE.search(body_html, pos)) is not None:
        pos = m.end()
        closing, name, self_closing = m.group(1) == "/", m.group(2).lower(), m.group(3) == "/"
        if not closing and name in ("script", "style"):
            end = body_html.find(f"</{name}", pos)
            pos = len(body_html) if end < 0 else end
            depth += 1
            continue
        if closing:
            depth = max(0, depth - 1)
            if depth == 0 and name == "p":
                closed_paragraphs += 1
                if closed_paragraphs == 2:
                    after_second_p = m.end()
            continue
        if depth == 0 and name == "h2":
            cut = m.start()
            return body_html[:cut] + callout_html + "\n\n" + body_html[cut:]
        if name not in _VOID and not self_closing:
            depth += 1
    if after_second_p is not None:
        return body_html[:after_second_p] + "\n\n" + callout_html + body_html[after_second_p:]
    return body_html
