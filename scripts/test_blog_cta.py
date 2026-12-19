"""Unit tests for scripts/blog_cta.py. Run: python3 -m unittest discover -s scripts -p 'test_*.py'"""

import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import blog_builder  # noqa: E402
import blog_cta  # noqa: E402

try:
    import jinja2  # noqa: F401

    HAVE_JINJA = True
except ImportError:  # build_docs.py re-execs into a Jinja-capable interpreter; plain unittest may lack it
    HAVE_JINJA = False

CALLOUT = '<aside class="blog-inline-cta">X</aside>'


class IntroPricingBannerTest(unittest.TestCase):
    def test_shown_before_deadline(self):
        text = blog_cta.intro_pricing_banner(date(2026, 12, 20))
        self.assertEqual("Launch pricing until Jan 4: $199 Maker / $399 Pro (then $249 / $499).", text)

    def test_ends_today_on_deadline(self):
        text = blog_cta.intro_pricing_banner(date(2027, 1, 4))
        self.assertEqual("Launch pricing ends today: $199 Maker / $399 Pro (then $249 / $499).", text)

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


class CtaOverrideTest(unittest.TestCase):
    OVERRIDES = {
        "cta_kicker": "4-AXIS PGU IN ROTARYCAM v1.0",
        "cta_title": "Test your toughest square-tube cope",
        "cta_text": "Drop in a STEP weldment and post G-code offline.",
    }

    def test_overrides_replace_copy_but_variant_keeps_button(self):
        cta = blog_cta.cta_for_tags(["rotary"], self.OVERRIDES)
        self.assertEqual(cta["kicker"], "4-AXIS PGU IN ROTARYCAM v1.0")
        self.assertEqual(cta["title"], "Test your toughest square-tube cope")
        self.assertEqual(cta["text"], "Drop in a STEP weldment and post G-code offline.")
        self.assertEqual(cta["key"], "rotary")
        self.assertEqual(cta["button"], blog_cta.VARIANTS["rotary"]["button"])
        self.assertEqual(cta["href"], blog_cta.VARIANTS["rotary"]["href"])

    def test_thc_override_keeps_thc_button(self):
        cta = blog_cta.cta_for_tags(["thc"], self.OVERRIDES)
        self.assertEqual(cta["key"], "thc")
        self.assertEqual(cta["href"], blog_cta.THC_PATH)

    def test_missing_fields_fall_back_and_warn(self):
        cta = blog_cta.cta_for_tags(["nesting"], {})
        for slot in ("kicker", "title", "text"):
            self.assertEqual(cta[slot], blog_cta.VARIANTS["flat"][slot])
        self.assertEqual(len(blog_cta.cta_warnings({})), 3)

    def test_list_or_blank_values_are_ignored_and_warned(self):
        bad = {"cta_kicker": ["A", "B"], "cta_title": "  ", "cta_text": "ok"}
        cta = blog_cta.cta_for_tags(["nesting"], bad)
        self.assertEqual(cta["kicker"], blog_cta.VARIANTS["flat"]["kicker"])
        self.assertEqual(cta["title"], blog_cta.VARIANTS["flat"]["title"])
        self.assertEqual(cta["text"], "ok")
        self.assertEqual(len(blog_cta.cta_warnings(bad)), 2)

    def test_length_limits_warn(self):
        long = {"cta_kicker": "K" * 41, "cta_title": "T" * 70, "cta_text": "B" * 151}
        problems = blog_cta.cta_warnings(long)
        self.assertEqual(len(problems), 2)
        self.assertTrue(any("cta_kicker" in p for p in problems))
        self.assertTrue(any("cta_text" in p for p in problems))

    def test_default_kickers_are_uppercase(self):
        for variant in blog_cta.VARIANTS.values():
            self.assertEqual(variant["kicker"], variant["kicker"].upper())


class FrontmatterCtaParsingTest(unittest.TestCase):
    def parse(self, fm_lines: str) -> dict:
        meta, _ = blog_builder.parse_frontmatter(f"---\n{fm_lines}\n---\nbody", Path("x.md"))
        return meta

    def test_colons_dollars_and_quotes(self):
        meta = self.parse(
            'cta_kicker: "PRICING: $199 / $399"\n'
            "cta_title: Cut 1/2 in plate: no CAD cleanup\n"
            "cta_text: 'Today''s nest, \"quoted\" and $5: fine'\n"
            'cta_extra: "Say \\"hi\\" to C:\\\\shop"'
        )
        self.assertEqual(meta["cta_kicker"], "PRICING: $199 / $399")
        self.assertEqual(meta["cta_title"], "Cut 1/2 in plate: no CAD cleanup")
        self.assertEqual(meta["cta_text"], "Today's nest, \"quoted\" and $5: fine")
        self.assertEqual(meta["cta_extra"], 'Say "hi" to C:\\shop')


class PostCtaCopyTest(unittest.TestCase):
    def test_every_post_has_complete_cta_copy_within_limits(self):
        root = Path(__file__).resolve().parent.parent
        posts = blog_builder.load_blog_posts(root, "https://rotarycam.app")
        for post in posts:
            with self.subTest(post=post["slug"]):
                self.assertEqual(blog_cta.cta_warnings(post["cta_overrides"]), [])
        self.assertEqual(blog_builder.warn_blog_ctas(posts), 0)

    def test_missing_copy_only_warns(self):
        import contextlib
        import io

        fake = [{"source_path": Path("2099-01-01-x.md"), "cta_overrides": {"cta_title": "T" * 80}}]
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            count = blog_builder.warn_blog_ctas(fake)
        self.assertEqual(count, 3)
        self.assertIn("[WARNING] Blog CTA 2099-01-01-x.md", err.getvalue())


@unittest.skipUnless(HAVE_JINJA, "jinja2 not installed in this interpreter")
class InlineCtaTemplateTest(unittest.TestCase):
    def render(self, tags: list[str], as_of: date) -> str:
        from jinja2 import Environment, FileSystemLoader

        root = Path(__file__).resolve().parent.parent
        env = Environment(loader=FileSystemLoader(str(root / "templates")), autoescape=True)
        cta = blog_cta.cta_for_tags(tags, CtaOverrideTest.OVERRIDES)
        return env.get_template("blog/cta_inline.html.j2").render(
            cta=cta, pricing_banner=blog_cta.intro_pricing_banner(as_of), root_prefix="../../"
        )

    def test_override_copy_and_price_on_trial_cta(self):
        html_out = self.render(["rotary"], date(2026, 12, 20))
        self.assertIn("4-AXIS PGU IN ROTARYCAM v1.0", html_out)
        self.assertIn("Launch pricing until Jan 4: $199 Maker / $399 Pro (then $249 / $499).", html_out)
        self.assertIn("download/thanks.html", html_out)

    def test_price_hidden_on_thc_even_with_overrides(self):
        html_out = self.render(["thc"], date(2026, 12, 20))
        self.assertIn("4-AXIS PGU IN ROTARYCAM v1.0", html_out)
        self.assertNotIn("$199", html_out)
        self.assertIn("plasma-thc.html", html_out)

    def test_price_hidden_after_deadline(self):
        self.assertNotIn("$199", self.render(["rotary"], date(2027, 1, 5)))


if __name__ == "__main__":
    unittest.main()
