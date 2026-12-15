---
trigger: glob
globs: "blog/posts/*.md, blog/**/*.md, templates/blog/**"
description: "Editorial and citation rules when writing or editing RotaryCAM blog posts."
---

# RotaryCAM Blog Post Editorial & Citation Rules

Whenever creating or modifying a blog post under `blog/posts/` (or blog figures/templates):

1. **Never cite internal source file names or private code paths.** RotaryCAM's source code is not public, so internal file paths (such as `rotary-geom-core/src/area_spline_discretizer.rs`, fixture filenames like `artwork.svg`, or internal array/subpath indices) are meaningless to readers. Keep them out of both the Markdown prose and any rendered figure footers or callouts.
2. **Link to Wikipedia for well-known algorithms and mathematical methods.** Whenever a post names a standard algorithm or mathematical technique (e.g., de Casteljau's algorithm, Bezier curves, NURBS, biarc fitting, Gauss-Legendre quadrature, Newton-Raphson, Visvalingam-Whyatt), link directly to its corresponding Wikipedia article so readers can explore the background.
3. **Cite research papers that motivated the implementation.** If a feature or algorithm was implemented because of a research paper referenced in the source code (for example, `arXiv:2607.24828` or a textbook algorithm like Piegl & Tiller), cite that paper in a **References** section at the bottom of the post (and link inline where relevant).
