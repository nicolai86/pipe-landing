"""Unit tests for scripts/blog_cta.py. Run: python3 -m unittest discover -s scripts -p 'test_*.py'"""

import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import blog_builder  # noqa: E402
import blog_cta  # noqa: E402

CALLOUT = '<aside class="blog-inline-cta">X</aside>'


class IntroPricingBannerTest(unittest.TestCase):
    def test_shown_before_deadline(self):
        text = blog_cta.intro_pricing_banner(date(2026, 12, 20))
        self.assertIn("$199 Maker / $399 Pro until Jan 4", text)
        self.assertIn("$249 / $499", text)

    def test_ends_today_on_deadline(self):
        text = blog_cta.intro_pricing_banner(date(2027, 1, 4))
        self.assertIn("ends today", text)

    def test_hidden_after_deadline(self):
        self.assertIsNone(blog_cta.intro_pricing_banner(date(2027, 1, 5)))


class VariantRoutingTest(unittest.TestCase):
    def test_routes(self):
        self.assertEqual(blog_cta.variant_for_tags(["hardware", "thc"]), "thc")
        self.assertEqual(blog_cta.variant_for_tags(["hss", "tube-cutting"]), "rotary")
        self.assertEqual(blog_cta.variant_for_tags(["nesting", "sheet-metal"]), "flat")
        self.assertEqual(blog_cta.variant_for_tags(["engineering", "safety"]), "default")

    def test_every_post_has_a_variant(self):
        root = Path(__file__).resolve().parent.parent
        posts = blog_builder.load_blog_posts(root, "https://rotarycam.app")
        self.assertTrue(posts)
        for post in posts:
            self.assertIn(blog_cta.variant_for_tags(post["tags"]), blog_cta.VARIANTS)


class InsertAfterIntroTest(unittest.TestCase):
    def test_before_first_top_level_h2(self):
        body = "<p>a</p>\n\n<p>b</p>\n\n<p>c</p>\n\n<h2 id=\"x\">X</h2>\n\n<p>d</p>"
        out = blog_cta.insert_after_intro(body, CALLOUT)
        self.assertLess(out.index(CALLOUT), out.index("<h2"))
        self.assertGreater(out.index(CALLOUT), out.index("<p>c</p>"))

    def test_ignores_h2_nested_in_details(self):
        body = (
            "<p>a</p>\n\n<details class=\"blog-details\"><summary>s</summary>"
            "<div><h2>inner</h2><p>i1</p><p>i2</p></div></details>\n\n<h2>top</h2>"
        )
        out = blog_cta.insert_after_intro(body, CALLOUT)
        self.assertEqual(out.count(CALLOUT), 1)
        self.assertGreater(out.index(CALLOUT), out.index("</details>"))
        self.assertLess(out.index(CALLOUT), out.index("<h2>top</h2>"))

    def test_fallback_after_second_top_level_paragraph(self):
        body = (
            "<p>a</p>\n\n<blockquote><p>q1</p><p>q2</p></blockquote>\n\n"
            "<ul><li><p>l</p></li></ul>\n\n<pre><code>&lt;h2&gt;</code></pre>\n\n<p>b</p>\n\n<p>c</p>"
        )
        out = blog_cta.insert_after_intro(body, CALLOUT)
        self.assertEqual(out.index(CALLOUT), out.index("<p>b</p>") + len("<p>b</p>\n\n"))

    def test_skips_script_bodies(self):
        body = "<p>a</p><script>if (a < b) { x = '</p><h2>'; }</script><p>b</p><h2>t</h2>"
        out = blog_cta.insert_after_intro(body, CALLOUT)
        self.assertLess(out.index(CALLOUT), out.index("<h2>t</h2>"))
        self.assertGreater(out.index(CALLOUT), out.index("</script>"))

    def test_unchanged_without_anchor(self):
        body = "<p>only</p><figure><p>x</p></figure>"
        self.assertEqual(blog_cta.insert_after_intro(body, CALLOUT), body)


if __name__ == "__main__":
    unittest.main()
