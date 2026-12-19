"""
RotaryCAM Static Blog Builder (`scripts/blog_builder.py`)
=========================================================
Stdlib-only Markdown + YAML frontmatter parser and generator for `/blog/`.
Called by `scripts/build_docs.py` to build:
  - `blog/index.html`
  - `blog/<slug>/index.html`
  - `blog/feed.xml` (RSS 2.0)
And to verify frontmatter, RSS XML validity, and sitemap coverage.
"""

from __future__ import annotations

import html
import math
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import date, datetime, timezone
from email.utils import format_datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blog_cta  # noqa: E402

REQUIRED_FRONTMATTER = ("title", "date", "slug", "description", "tags", "author")
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PUBLISH_TIMEZONE = "America/Denver"


def _current_publish_date() -> date:
    """Return today's date in the blog publish timezone (fallback to UTC).

    Set `ROTARYCAM_BLOG_AS_OF=YYYY-MM-DD` to preview a build as of another day.
    """
    override = os.environ.get("ROTARYCAM_BLOG_AS_OF", "").strip()
    if override:
        return datetime.strptime(override, "%Y-%m-%d").date()
    try:
        return datetime.now(ZoneInfo(PUBLISH_TIMEZONE)).date()
    except ZoneInfoNotFoundError:
        return datetime.now(timezone.utc).date()


def parse_frontmatter(text: str, source_path: Path) -> tuple[dict, str]:
    """Parse simple YAML frontmatter delimited by `---` lines."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError(f"{source_path.name}: missing opening '---' frontmatter fence")

    end_idx = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        raise ValueError(f"{source_path.name}: missing closing '---' frontmatter fence")

    meta: dict = {}
    current_list_key: str | None = None
    for raw_line in lines[1:end_idx]:
        line = raw_line.rstrip()
        if not line.strip() or line.strip().startswith("#"):
            continue

        if current_list_key and re.match(r"^\s*-\s+", line):
            item = re.sub(r"^\s*-\s+", "", line).strip()
            meta[current_list_key].append(_unquote(item))
            continue

        current_list_key = None
        if ":" not in line:
            raise ValueError(f"{source_path.name}: invalid frontmatter line: {line!r}")

        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()

        if val == "":
            meta[key] = []
            current_list_key = key
        elif val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            if not inner:
                meta[key] = []
            else:
                meta[key] = [_unquote(part.strip()) for part in inner.split(",") if part.strip()]
        else:
            meta[key] = _unquote(val)

    body = "\n".join(lines[end_idx + 1 :]).strip()
    return meta, body


def _unquote(val: str) -> str:
    """Strip one pair of matching outer quotes, YAML-style.

    Double-quoted values honour backslash-escaped quotes and backslashes;
    single-quoted values honour `''` for a literal apostrophe. Unquoted values (which may contain
    colons, `$`, and inner quotes) are returned as-is.
    """
    if len(val) >= 2 and val[0] == val[-1] == '"':
        return re.sub(r'\\(["\\])', r"\1", val[1:-1])
    if len(val) >= 2 and val[0] == val[-1] == "'":
        return val[1:-1].replace("''", "'")
    return val


def _format_inline(text: str) -> str:
    """Convert inline Markdown (code, links, bold, italic) to HTML."""
    # Protect inline code spans first
    code_tokens: list[str] = []

    def _stash_code(match: re.Match) -> str:
        idx = len(code_tokens)
        code_tokens.append(f'<code class="mono">{html.escape(match.group(1))}</code>')
        return f"\x00CODE{idx}\x00"

    text = re.sub(r"`([^`]+)`", _stash_code, text)
    text = html.escape(text, quote=False)

    # Markdown links [label](url)
    def _link_repl(match: re.Match) -> str:
        label = match.group(1)
        url = html.escape(match.group(2), quote=True)
        if url.startswith(("http://", "https://")):
            return f'<a href="{url}" target="_blank" rel="noopener noreferrer">{label}</a>'
        return f'<a href="{url}">{label}</a>'

    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", _link_repl, text)
    # Bold then italic
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", text)

    for idx, token in enumerate(code_tokens):
        text = text.replace(f"\x00CODE{idx}\x00", token)
    return text


def _slugify_heading(text: str) -> str:
    clean = re.sub(r"`([^`]+)`", r"\1", text)
    clean = re.sub(r"[^a-zA-Z0-9\s-]", "", clean).strip().lower()
    return re.sub(r"[\s-]+", "-", clean)


_RUST_KEYWORDS = frozenset(
    {
        "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else",
        "enum", "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop",
        "match", "mod", "move", "mut", "pub", "ref", "return", "self", "Self",
        "static", "struct", "super", "trait", "true", "type", "unsafe", "use",
        "where", "while",
    }
)
_RUST_PRIMITIVES = frozenset(
    {
        "bool", "char", "str", "i8", "i16", "i32", "i64", "i128", "isize",
        "u8", "u16", "u32", "u64", "u128", "usize", "f32", "f64",
        "Option", "Some", "None", "Result", "Ok", "Err", "Vec", "Arc", "Box",
        "BTreeMap", "BTreeSet", "Copy", "Clone", "Debug", "PartialEq", "Eq",
    }
)
_RUST_TOKEN_RE = re.compile(
    r"(?P<comment>//[^\n]*)"
    r"|(?P<attr>#!\[[^\]]*\]|#\[[^\]]*\])"
    r"|(?P<string>\"(?:\\.|[^\"\\])*\")"
    r"|(?P<number>\b\d+(?:_\d+)*(?:\.\d+(?:_\d+)*)?(?:[eE][+-]?\d+)?(?:_(?:f32|f64|u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize))?\b)"
    r"|(?P<lifetime>'[a-zA-Z_][a-zA-Z0-9_]*\b)"
    r"|(?P<ident>\b[A-Za-z_][A-Za-z0-9_]*\b)"
)


def _highlight_rust(code: str) -> str:
    """Zero-dependency build-time Rust syntax highlighter returning safe HTML spans."""
    parts: list[str] = []
    pos = 0
    for m in _RUST_TOKEN_RE.finditer(code):
        if m.start() > pos:
            parts.append(html.escape(code[pos : m.start()]))
        kind = m.lastgroup
        tok = m.group(0)
        esc = html.escape(tok)
        if kind == "comment":
            parts.append(f'<span class="tok-cm">{esc}</span>')
        elif kind == "attr":
            parts.append(f'<span class="tok-attr">{esc}</span>')
        elif kind == "string":
            parts.append(f'<span class="tok-str">{esc}</span>')
        elif kind == "number":
            parts.append(f'<span class="tok-num">{esc}</span>')
        elif kind == "lifetime":
            parts.append(f'<span class="tok-lt">{esc}</span>')
        elif kind == "ident":
            if tok in _RUST_KEYWORDS:
                parts.append(f'<span class="tok-kw">{esc}</span>')
            elif tok in _RUST_PRIMITIVES or (tok[0].isupper() and any(c.islower() for c in tok)):
                parts.append(f'<span class="tok-ty">{esc}</span>')
            elif tok.isupper() and len(tok) > 1:
                parts.append(f'<span class="tok-const">{esc}</span>')
            else:
                parts.append(esc)
        else:
            parts.append(esc)
        pos = m.end()
    if pos < len(code):
        parts.append(html.escape(code[pos:]))
    return "".join(parts)


def _render_code_block(code_lines: list[str], lang: str) -> str:
    raw = "\n".join(code_lines)
    lang_norm = lang.strip().lower()
    lang_attr = f' class="language-{html.escape(lang, quote=True)}"' if lang else ""
    if lang_norm in ("rust", "rs"):
        inner = _highlight_rust(raw)
    else:
        inner = html.escape(raw)
    return f"<pre><code{lang_attr}>{inner}</code></pre>"


def render_markdown(md_text: str) -> str:
    """Render a clean subset of Markdown to semantic HTML."""
    lines = md_text.splitlines()
    out: list[str] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Fenced code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            code_lines: list[str] = []
            i += 1
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1  # consume closing fence
            out.append(_render_code_block(code_lines, lang))
            continue

        # Collapsible <details> block containing Markdown body
        if stripped == "<details>" or stripped.startswith("<details "):
            summary_html = "Details"
            inner_lines: list[str] = []
            i += 1
            while i < n and lines[i].strip() != "</details>":
                cur_s = lines[i].strip()
                sum_m = re.match(r"^<summary>(.+)</summary>$", cur_s)
                if sum_m and not inner_lines:
                    summary_html = _format_inline(sum_m.group(1).strip())
                else:
                    inner_lines.append(lines[i])
                i += 1
            if i < n and lines[i].strip() == "</details>":
                i += 1
            inner_html = render_markdown("\n".join(inner_lines))
            out.append(
                f'<details class="blog-details">\n'
                f'  <summary>{summary_html}</summary>\n'
                f'  <div class="blog-details-body">\n{inner_html}\n  </div>\n'
                f"</details>"
            )
            continue

        # Raw HTML block passthrough (e.g., interactive <div> widgets, <script>, explicit <ol>/<ul>/<pre>)
        raw_tag_m = re.match(r"^<(div|ol|ul|section|script|style)(?=[\s>/])", stripped, re.IGNORECASE)
        if raw_tag_m:
            tag = raw_tag_m.group(1).lower()
            open_re = re.compile(rf"<{tag}(?=[\s>])", re.IGNORECASE)
            close_re = re.compile(rf"</{tag}\s*>", re.IGNORECASE)
            raw_lines: list[str] = []
            depth = 0
            while i < n:
                cur_line = lines[i]
                raw_lines.append(cur_line)
                depth += len(open_re.findall(cur_line))
                depth -= len(close_re.findall(cur_line))
                i += 1
                if depth <= 0:
                    break
            out.append("\n".join(raw_lines))
            continue

        # Markdown pipe table (header row + | --- | separator row + body rows)
        if (
            stripped.startswith("|")
            and i + 1 < n
            and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip())
            and "-" in lines[i + 1]
        ):
            def _split_row(row_str: str) -> list[str]:
                inner = row_str.strip().strip("|")
                return [cell.strip() for cell in inner.split("|")]

            headers = _split_row(stripped)
            i += 2  # skip header and separator
            body_rows: list[list[str]] = []
            while i < n and lines[i].strip().startswith("|"):
                body_rows.append(_split_row(lines[i]))
                i += 1
            def _format_table_cell(cell_text: str, is_last_col: bool) -> str:
                if is_last_col:
                    badge_m = re.match(r"^`([A-Z0-9][A-Z0-9 /\-]+)`(\s+.*)$", cell_text)
                    if badge_m:
                        badge_txt = html.escape(badge_m.group(1))
                        rest_html = _format_inline(badge_m.group(2).lstrip())
                        return f'<code class="mono badge">{badge_txt}</code> {rest_html}'
                return _format_inline(cell_text)

            thead = "".join(f"<th>{_format_inline(h)}</th>" for h in headers)
            tbody_lines = []
            for row in body_rows:
                last_idx = len(row) - 1
                cells = "".join(
                    f"<td>{_format_table_cell(c, idx == last_idx)}</td>"
                    for idx, c in enumerate(row)
                )
                tbody_lines.append(f"      <tr>{cells}</tr>")
            out.append(
                '<div class="blog-table-wrap">\n'
                '  <table class="blog-table">\n'
                f"    <thead><tr>{thead}</tr></thead>\n"
                "    <tbody>\n"
                + "\n".join(tbody_lines)
                + "\n    </tbody>\n"
                "  </table>\n"
                "</div>"
            )
            continue

        # Standalone Markdown image / figure: ![alt](src) or ![alt](src "caption")
        img_match = re.match(
            r'^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$',
            stripped,
        )
        if img_match:
            alt_txt = html.escape(img_match.group(1), quote=True)
            src_url = html.escape(img_match.group(2), quote=True)
            caption = img_match.group(3)
            fig_html = (
                f'<figure class="blog-figure">\n'
                f'  <a class="blog-figure-link" href="{src_url}" target="_blank" rel="noopener noreferrer" title="Click to open full-size image">\n'
                f'    <img src="{src_url}" alt="{alt_txt}" loading="lazy" />\n'
                f'  </a>'
            )
            if caption:
                fig_html += f"\n  <figcaption>{_format_inline(caption)}</figcaption>"
            fig_html += "\n</figure>"
            out.append(fig_html)
            i += 1
            continue

        # Horizontal rule
        if re.match(r"^([-*_])\1{2,}$", stripped):
            out.append("<hr />")
            i += 1
            continue

        # Heading (h2..h4; h1 is rendered by the template header)
        h_match = re.match(r"^(#{1,4})\s+(.+)$", stripped)
        if h_match:
            level = max(2, min(4, len(h_match.group(1))))
            heading_text = h_match.group(2).strip()
            hid = _slugify_heading(heading_text)
            out.append(f'<h{level} id="{hid}">{_format_inline(heading_text)}</h{level}>')
            i += 1
            continue

        # Blockquote
        if stripped.startswith(">"):
            quote_lines: list[str] = []
            while i < n and lines[i].strip().startswith(">"):
                quote_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            out.append(f"<blockquote><p>{_format_inline(' '.join(quote_lines))}</p></blockquote>")
            continue

        # Unordered list (supports indented nested sub-lists inside <li>)
        if re.match(r"^[-*]\s+", stripped):
            base_indent = len(line) - len(line.lstrip(" "))
            items: list[str] = []
            while i < n:
                cur = lines[i]
                cur_s = cur.strip()
                cur_indent = len(cur) - len(cur.lstrip(" "))
                if not cur_s or cur_indent < base_indent or not re.match(r"^[-*]\s+", cur_s):
                    break
                if cur_indent > base_indent:
                    break
                item_text = re.sub(r"^[-*]\s+", "", cur_s)
                i += 1
                child_lines: list[str] = []
                while i < n:
                    nxt = lines[i]
                    nxt_s = nxt.strip()
                    if not nxt_s:
                        break
                    nxt_indent = len(nxt) - len(nxt.lstrip(" "))
                    if nxt_indent > base_indent:
                        dedent_by = min(nxt_indent, base_indent + 2)
                        child_lines.append(nxt[dedent_by:])
                        i += 1
                        continue
                    break
                if child_lines:
                    nested_html = render_markdown("\n".join(child_lines))
                    items.append(f"  <li>{_format_inline(item_text)}\n{nested_html}\n  </li>")
                else:
                    items.append(f"  <li>{_format_inline(item_text)}</li>")
            out.append("<ul>\n" + "\n".join(items) + "\n</ul>")
            continue

        # Ordered list (supports blank lines + indented continuation blocks inside <li>,
        # and preserves start="N" when a separate list resumes later)
        ol_m = re.match(r"^(\d+)\.\s+", stripped)
        if ol_m:
            start_num = int(ol_m.group(1))
            items = []
            while i < n:
                cur_s = lines[i].strip()
                item_m = re.match(r"^\d+\.\s+", cur_s)
                if not item_m:
                    break
                first_line = cur_s[item_m.end():]
                i += 1
                cont_lines: list[str] = []
                while i < n:
                    nxt = lines[i]
                    nxt_s = nxt.strip()
                    if not nxt_s:
                        # Look ahead past blank lines to see if indented continuation follows
                        j = i
                        while j < n and not lines[j].strip():
                            j += 1
                        if j < n and (lines[j].startswith("  ") or lines[j].startswith("\t")):
                            cont_lines.append("")
                            i += 1
                            continue
                        if j < n and re.match(r"^\d+\.\s+", lines[j].strip()):
                            i = j
                        break
                    if nxt.startswith("  ") or nxt.startswith("\t"):
                        # Dedent by up to 3 spaces (or 1 tab)
                        if nxt.startswith("\t"):
                            cont_lines.append(nxt[1:])
                        else:
                            lead = len(nxt) - len(nxt.lstrip(" "))
                            cont_lines.append(nxt[min(lead, 3):])
                        i += 1
                        continue
                    break
                if cont_lines:
                    nested_html = render_markdown("\n".join(cont_lines))
                    items.append(f"  <li>\n    <p>{_format_inline(first_line)}</p>\n{nested_html}\n  </li>")
                else:
                    items.append(f"  <li>{_format_inline(first_line)}</li>")
            start_attr = f' start="{start_num}"' if start_num != 1 else ""
            out.append(f"<ol{start_attr}>\n" + "\n".join(items) + "\n</ol>")
            continue

        # Paragraph (accumulate consecutive plain lines)
        para_lines: list[str] = []
        while i < n:
            cur = lines[i].strip()
            if (
                not cur
                or cur.startswith("```")
                or cur.startswith("#")
                or cur.startswith(">")
                or cur == "<details>"
                or cur.startswith("<details ")
                or cur == "</details>"
                or cur.startswith("|")
                or re.match(r'^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$', cur)
                or re.match(r"^[-*]\s+", cur)
                or re.match(r"^\d+\.\s+", cur)
                or re.match(r"^([-*_])\1{2,}$", cur)
            ):
                break
            para_lines.append(cur)
            i += 1
        out.append(f"<p>{_format_inline(' '.join(para_lines))}</p>")

    return "\n\n".join(out)


def load_blog_posts(root_dir: Path, site_base: str) -> list[dict]:
    """Load, validate, and sort all Markdown posts in `blog/posts/*.md`."""
    posts_dir = root_dir / "blog" / "posts"
    if not posts_dir.is_dir():
        return []

    posts: list[dict] = []
    seen_slugs: set[str] = set()

    for md_path in sorted(posts_dir.glob("*.md")):
        raw = md_path.read_text(encoding="utf-8")
        meta, body_md = parse_frontmatter(raw, md_path)

        for field in REQUIRED_FRONTMATTER:
            val = meta.get(field)
            if not val:
                raise ValueError(f"{md_path.name}: missing required frontmatter field '{field}'")

        slug = str(meta["slug"]).strip()
        if not SLUG_RE.match(slug):
            raise ValueError(f"{md_path.name}: invalid slug '{slug}' (use lowercase letters, digits, hyphens)")
        if slug in seen_slugs:
            raise ValueError(f"{md_path.name}: duplicate blog slug '{slug}'")
        seen_slugs.add(slug)

        date_str = str(meta["date"]).strip()
        if not DATE_RE.match(date_str):
            raise ValueError(f"{md_path.name}: date '{date_str}' must be YYYY-MM-DD")
        dt = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)

        tags = meta["tags"]
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",") if t.strip()]
        if not isinstance(tags, list) or not tags:
            raise ValueError(f"{md_path.name}: 'tags' must be a non-empty list")

        body_html = render_markdown(body_md)
        visible_html = re.sub(r"<details\b.*?</details>", " ", body_html, flags=re.S)
        visible_html = re.sub(r"<pre\b.*?</pre>", " ", visible_html, flags=re.S)
        plain_text = html.unescape(re.sub(r"<[^>]+>", " ", visible_html))
        word_count = len(re.findall(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*", plain_text))
        read_minutes = max(1, round(word_count / 220))

        raw_image = str(meta.get("image", "")).strip()
        if raw_image:
            if raw_image.startswith(("http://", "https://")):
                post_og_image = raw_image
            else:
                post_og_image = f"{site_base}/{raw_image.lstrip('/')}"
        else:
            post_og_image = ""

        posts.append(
            {
                "source_path": md_path,
                "title": str(meta["title"]).strip(),
                "date": date_str,
                "date_obj": dt.date(),
                "date_display": dt.strftime("%B %d, %Y").replace(" 0", " "),
                "date_rfc2822": format_datetime(dt),
                "slug": slug,
                "description": str(meta["description"]).strip(),
                "tags": [str(t).strip() for t in tags],
                "author": str(meta["author"]).strip(),
                "og_image": post_og_image,
                "word_count": word_count,
                "read_minutes": read_minutes,
                "body_html": body_html,
                "cta_overrides": blog_cta.cta_overrides(meta),
                "url": f"{site_base}/blog/{slug}/",
                "output_path": root_dir / "blog" / slug / "index.html",
            }
        )

    posts.sort(key=lambda p: (p["date"], p["slug"]), reverse=True)
    return posts


def generate_rss_feed(posts: list[dict], root_dir: Path, site_base: str) -> Path:
    """Write a valid RSS 2.0 feed to `blog/feed.xml`."""
    build_dt = (
        posts[0]["date_rfc2822"]
        if posts
        else format_datetime(datetime.now(timezone.utc))
    )
    items_xml: list[str] = []
    for p in posts:
        cats = "\n".join(f"      <category>{html.escape(tag)}</category>" for tag in p["tags"])
        items_xml.append(
            "\n".join(
                [
                    "    <item>",
                    f"      <title>{html.escape(p['title'])}</title>",
                    f"      <link>{html.escape(p['url'])}</link>",
                    f"      <guid isPermaLink=\"true\">{html.escape(p['url'])}</guid>",
                    f"      <pubDate>{p['date_rfc2822']}</pubDate>",
                    f"      <description>{html.escape(p['description'])}</description>",
                    cats,
                    "    </item>",
                ]
            )
        )

    feed_xml = "\n".join(
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
            "  <channel>",
            "    <title>RotaryCAM Engineering &amp; Shop-Floor Blog</title>",
            f"    <link>{site_base}/blog/</link>",
            f'    <atom:link href="{site_base}/blog/feed.xml" rel="self" type="application/rss+xml" />',
            "    <description>4-axis rotary plasma kinematics, Hypertherm SYNC and Hardware THC design, CAD-to-G-code engineering notes, and shop-floor fabrication workflows.</description>",
            "    <language>en-us</language>",
            f"    <lastBuildDate>{build_dt}</lastBuildDate>",
            *items_xml,
            "  </channel>",
            "</rss>",
            "",
        ]
    )
    feed_path = root_dir / "blog" / "feed.xml"
    feed_path.parent.mkdir(parents=True, exist_ok=True)
    feed_path.write_text(feed_xml, encoding="utf-8")
    return feed_path


def build_blog(
    env,
    root_dir: Path,
    common_ctx: dict,
    site_base: str,
    default_og_image: str,
    default_og_alt: str,
    include_future: bool = False,
    as_of: date | None = None,
) -> list[dict]:
    """Build `/blog/index.html`, `/blog/<slug>/index.html`, and `/blog/feed.xml`.

    By default, posts with a frontmatter `date` after today (in `PUBLISH_TIMEZONE`)
    are validated but omitted from the rendered HTML, RSS feed, and sitemap, and any
    stale rendered HTML for those slugs is removed. Pass `include_future=True` to
    preview scheduled posts locally.
    """
    all_posts = load_blog_posts(root_dir, site_base)
    cutoff = as_of or _current_publish_date()
    if include_future:
        posts = all_posts
        scheduled_posts: list[dict] = []
    else:
        posts = [p for p in all_posts if p["date_obj"] <= cutoff]
        scheduled_posts = [p for p in all_posts if p["date_obj"] > cutoff]

    for post in scheduled_posts:
        out_path: Path = post["output_path"]
        if out_path.exists():
            out_path.unlink()
            try:
                out_path.parent.rmdir()
            except OSError:
                pass
        print(
            f"[build] Skipping scheduled future post: blog/{post['slug']}/ "
            f"(publishes {post['date']}, today is {cutoff}; pass --include-future to preview)"
        )

    blog_dir = root_dir / "blog"
    blog_dir.mkdir(parents=True, exist_ok=True)

    # Collect top-10 tags by descending frequency, then alphabetically
    tag_counts = Counter(tag for p in posts for tag in p["tags"])
    all_tags = [
        tag
        for tag, _ in sorted(tag_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:10]
    ]

    # 1. Render blog/index.html
    index_tmpl = env.get_template("blog/index.html.j2")
    index_page = {
        "slug": "blog-index",
        "is_blog": True,
        "meta_title": "RotaryCAM Blog | 4-Axis Plasma CAM & Shop-Floor Engineering",
        "meta_description": "Engineering notes and shop-floor guides on 4-axis rotary plasma kinematics, Hypertherm SYNC, 10 kHz Hardware THC, and CAD-to-G-code workflows.",
        "has_lightbox": False,
    }
    index_html = index_tmpl.render(
        **common_ctx,
        page=index_page,
        posts=posts,
        all_tags=all_tags,
        docs_prefix="../docs/",
        root_prefix="../",
        blog_prefix="./",
        canonical_url=f"{site_base}/blog/",
        og_type="website",
        og_image=default_og_image,
        og_image_alt=default_og_alt,
        site_base=site_base,
    )
    (blog_dir / "index.html").write_text(index_html, encoding="utf-8")
    print(f"[build] Rendered blog/index.html ({len(posts)} post(s))")

    # 2. Render each blog/<slug>/index.html
    post_tmpl = env.get_template("blog/post.html.j2")
    inline_cta_tmpl = env.get_template("blog/cta_inline.html.j2")
    pricing_banner = blog_cta.intro_pricing_banner(cutoff)
    for idx, post in enumerate(posts):
        cta = blog_cta.cta_for_tags(post["tags"], post["cta_overrides"])
        callout_html = inline_cta_tmpl.render(cta=cta, pricing_banner=pricing_banner, root_prefix="../../")
        post_body_html = blog_cta.insert_after_intro(post["body_html"], callout_html.strip())
        newer_post = posts[idx - 1] if idx > 0 else None
        older_post = posts[idx + 1] if idx + 1 < len(posts) else None
        post_page = {
            "slug": f"blog-{post['slug']}",
            "is_blog": True,
            "meta_title": f"{post['title']} | RotaryCAM Blog",
            "meta_description": post["description"],
            "has_lightbox": False,
        }
        rendered = post_tmpl.render(
            **common_ctx,
            page=post_page,
            post=post,
            post_body_html=post_body_html,
            cta=cta,
            newer_post=newer_post,
            older_post=older_post,
            docs_prefix="../../docs/",
            root_prefix="../../",
            blog_prefix="../",
            canonical_url=post["url"],
            og_type="article",
            og_image=post["og_image"] or default_og_image,
            og_image_width=1200,
            og_image_height=630,
            og_image_alt=post["title"],
            site_base=site_base,
        )
        post["output_path"].parent.mkdir(parents=True, exist_ok=True)
        post["output_path"].write_text(rendered, encoding="utf-8")
        print(f"[build] Rendered blog/{post['slug']}/index.html")

    # 3. Render blog/feed.xml
    generate_rss_feed(posts, root_dir, site_base)
    print(f"[build] Generated blog/feed.xml ({len(posts)} item(s))")
    return posts


def blog_html_paths(root_dir: Path, posts: list[dict]) -> list[Path]:
    return [root_dir / "blog" / "index.html"] + [p["output_path"] for p in posts]


def warn_blog_ctas(all_posts: list[dict]) -> int:
    """Print a WARNING for every post (published or scheduled) with missing or oversized `cta_*` copy.

    Never fails the build: the daily deploy runs `--verify`, and a hard failure here
    would block scheduled posts from publishing. Returns the warning count.
    """
    count = 0
    for post in all_posts:
        for problem in blog_cta.cta_warnings(post["cta_overrides"]):
            print(f"[WARNING] Blog CTA {post['source_path'].name}: {problem}", file=sys.stderr)
            count += 1
    return count


def verify_blog(root_dir: Path, posts: list[dict], site_base: str) -> None:
    """Verify blog outputs, RSS 2.0 XML validity, and sitemap.xml coverage."""
    errors: list[str] = []

    if not posts:
        errors.append("No Markdown posts found in blog/posts/*.md")

    blog_index = root_dir / "blog" / "index.html"
    if not blog_index.is_file():
        errors.append("Missing generated blog/index.html")

    feed_path = root_dir / "blog" / "feed.xml"
    if not feed_path.is_file():
        errors.append("Missing generated blog/feed.xml")
    else:
        try:
            feed_root = ET.fromstring(feed_path.read_text(encoding="utf-8"))
            if feed_root.tag != "rss" or feed_root.attrib.get("version") != "2.0":
                errors.append("blog/feed.xml is not RSS 2.0")
            feed_links = {
                el.text.strip()
                for el in feed_root.findall("./channel/item/link")
                if el.text
            }
            for p in posts:
                if p["url"] not in feed_links:
                    errors.append(f"blog/feed.xml is missing post URL: {p['url']}")
        except ET.ParseError as exc:
            errors.append(f"blog/feed.xml is invalid XML: {exc}")

    sitemap_path = root_dir / "sitemap.xml"
    if not sitemap_path.is_file():
        errors.append("Missing sitemap.xml")
    else:
        sitemap_text = sitemap_path.read_text(encoding="utf-8")
        expected_urls = [f"{site_base}/blog/"] + [p["url"] for p in posts]
        for url in expected_urls:
            if f"<loc>{url}</loc>" not in sitemap_text:
                errors.append(f"sitemap.xml is missing blog URL: {url}")

    for p in posts:
        if not p["output_path"].is_file():
            errors.append(f"Missing generated post HTML: {p['output_path'].relative_to(root_dir)}")

    warn_blog_ctas(load_blog_posts(root_dir, site_base))

    if errors:
        for err in errors:
            print(f"[ERROR] Blog verification: {err}", file=sys.stderr)
        sys.exit(1)

    print(f"[verify] Verified blog ({len(posts)} post(s), RSS 2.0 feed.xml, and sitemap.xml entries)!")
