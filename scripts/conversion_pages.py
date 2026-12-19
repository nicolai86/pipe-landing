"""
Countable conversion pages (`scripts/conversion_pages.py`)
==========================================================
Renders `download/thanks.html` and `purchase/thanks.html` so downloads and
purchases show up as their own page paths in Cloudflare Web Analytics (which
cannot see query strings). Both pages are noindex and stay out of sitemap.xml.
"""

from __future__ import annotations

from pathlib import Path

PAGES = (
    {
        "out": "download/thanks.html",
        "template": "conversion/download_thanks.html.j2",
        "slug": "download-thanks",
        "meta_title": "Downloading RotaryCAM | Free Trial",
        "meta_description": "Your RotaryCAM free trial download is starting. Install steps for Windows, macOS, and Linux.",
    },
    {
        "out": "purchase/thanks.html",
        "template": "conversion/purchase_thanks.html.j2",
        "slug": "purchase-thanks",
        "meta_title": "Payment Received | RotaryCAM",
        "meta_description": "Payment received. Preparing your RotaryCAM license.",
    },
)


def conversion_page_paths(root_dir: Path) -> list[Path]:
    return [root_dir / p["out"] for p in PAGES]


def build_conversion_pages(env, root_dir: Path, common_ctx: dict, site_base: str, og_image: str, og_alt: str) -> None:
    first_tutorial = common_ctx["tutorials"][0]
    for spec in PAGES:
        page = {k: spec[k] for k in ("slug", "meta_title", "meta_description")}
        page["has_lightbox"] = False
        rendered = env.get_template(spec["template"]).render(
            **common_ctx,
            page=page,
            first_tutorial=first_tutorial,
            docs_prefix="../docs/",
            root_prefix="../",
            blog_prefix="../blog/",
            canonical_url=f"{site_base}/{spec['out']}",
            og_type="website",
            og_image=og_image,
            og_image_alt=og_alt,
        )
        out_path = root_dir / spec["out"]
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered, encoding="utf-8")
        print(f"[build] Rendered {spec['out']} (noindex, not in sitemap)")
