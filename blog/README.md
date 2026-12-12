# RotaryCAM Blog (`rotarycam.app/blog/`)

Static Markdown-driven engineering and shop-floor blog, built by `scripts/build_docs.py` (via `scripts/blog_builder.py`).

## How to Publish a New Post (2 Steps)

### Step 1: Add a Markdown file in `blog/posts/`

Create `blog/posts/YYYY-MM-DD-your-slug.md` with the required YAML frontmatter:

```markdown
---
title: "Your Post Title"
date: 2026-12-15
slug: your-post-slug
description: "One or two crisp sentences for the blog index, meta description, and RSS feed."
tags: [rotary-plasma, engineering]
author: Raphael Randschau
---

Your Markdown body starts here (`##` headings, lists, code blocks, links, blockquotes).
```

Required frontmatter fields: `title`, `date` (`YYYY-MM-DD`), `slug` (lowercase letters, digits, hyphens), `description`, `tags` (non-empty list), `author`.

Copywriting check: never use em-dashes (`--verify` fails if any em-dash appears in Markdown, HTML, CSS, or RSS).

### Step 2: Build and verify

```bash
cd pipe-landing
python3 scripts/build_docs.py --verify
```

This generates:
- `blog/index.html` (blog index + JSON-LD `Blog` schema)
- `blog/<slug>/index.html` (article page + JSON-LD `BlogPosting` & `BreadcrumbList`)
- `blog/feed.xml` (valid RSS 2.0 feed)
- `sitemap.xml` (automatically includes `/blog/` and every post URL)

And verifies all internal links, frontmatter fields, zero em-dashes, RSS XML validity, and sitemap coverage.
