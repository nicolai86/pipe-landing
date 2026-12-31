#!/usr/bin/env python3
"""Resolve the RotaryCAM version from the main repo's git tags (pipe-macos).

The landing repo (`pipe-landing`) is published separately and does not carry its
own release tags. The product version is the latest `vMAJOR.MINOR.PATCH` tag on
the main `pipe-macos` repo, read here via `git ls-remote`. Override with the
`ROTARYCAM_VERSION` env var for offline/deterministic builds.

Usage:
  python3 scripts/version.py --print                 # -> "0.2.4 v0.2.4-BETA"
  python3 scripts/version.py --write-js version.js   # -> writes window.ROTARYCAM_VERSION*
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

MAIN_REMOTE = "https://github.com/nicolai86/pipe-macos.git"
ROOT = Path(__file__).resolve().parent.parent
LOCAL_SMART_THC_VERSION_FILE = ROOT.parent / "plasma-z-axis" / "tools" / "smart-thc" / "VERSION"
TAG_RE = re.compile(r"^refs/tags/v(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?$")
PRE_TAG_RE = re.compile(r"^refs/tags/v(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[0-9A-Za-z.-]+)$")
SMART_THC_RE = re.compile(r"^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")
FALLBACK = "0.0.0-dev"
PREVIEW_FALLBACK = "1.1.0-rc1"
SMART_THC_FALLBACK = "v0.5.0"


def resolve_version(remote=MAIN_REMOTE):
    env = os.environ.get("ROTARYCAM_VERSION", "").strip()
    if env:
        v = env.lstrip("v")
        if re.fullmatch(r"\d+\.\d+", v):
            v += ".0"
        return v

    try:
        out = subprocess.check_output(
            ["git", "ls-remote", "--refs", "--tags", remote, "refs/tags/v*"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
        candidates = []
        for line in out.splitlines():
            fields = line.split()
            if len(fields) != 2:
                continue
            m = TAG_RE.match(fields[1].replace("^{}", ""))
            if m:
                maj, min_, pat = int(m.group(1)), int(m.group(2)), int(m.group(3) or "0")
                hotfix = int(m.group(4)) if m.group(4) is not None else 0
                has_hotfix = m.group(4) is not None
                candidates.append(((maj, min_, pat, hotfix), f"{maj}.{min_}.{pat}.{hotfix}" if has_hotfix else f"{maj}.{min_}.{pat}"))
        if candidates:
            return max(candidates, key=lambda item: item[0])[1]
    except Exception:
        pass

    vjs = ROOT / "version.js"
    if vjs.exists():
        try:
            m = re.search(r'ROTARYCAM_VERSION\s*=\s*"([^"]+)"', vjs.read_text(encoding="utf-8"))
            if m and m.group(1) != FALLBACK:
                return m.group(1)
        except Exception:
            pass

    return FALLBACK


def _core_version_tuple(raw):
    m = re.match(r"^v?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?", str(raw or "").strip())
    if not m:
        return (0, 0, 0, 0)
    return (int(m.group(1)), int(m.group(2)), int(m.group(3) or "0"), int(m.group(4) or "0"))


def _pre_sort_key(suffix):
    parts = re.split(r"(\d+)", str(suffix or "").lstrip("-"))
    return tuple((0, int(p)) if p.isdigit() else (1, p.lower()) for p in parts if p)


def resolve_preview_version(remote=MAIN_REMOTE, stable_version=None):
    """Resolve the active Track 1.1 release candidate / preview version."""
    env = os.environ.get("ROTARYCAM_PREVIEW_VERSION", "").strip()
    if env:
        return env.lstrip("v")

    stable_core = _core_version_tuple(stable_version or resolve_version(remote=remote))
    try:
        out = subprocess.check_output(
            ["git", "ls-remote", "--refs", "--tags", remote, "refs/tags/v*"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
        candidates = []
        for line in out.splitlines():
            fields = line.split()
            if len(fields) != 2:
                continue
            m = PRE_TAG_RE.match(fields[1].replace("^{}", ""))
            if not m:
                continue
            maj, min_, pat = int(m.group(1)), int(m.group(2)), int(m.group(3) or "0")
            hotfix = int(m.group(4)) if m.group(4) is not None else 0
            has_hotfix = m.group(4) is not None
            suffix = m.group(5)
            core = (maj, min_, pat, hotfix)
            if core > stable_core:
                ver_str = f"{maj}.{min_}.{pat}.{hotfix}{suffix}" if has_hotfix else f"{maj}.{min_}.{pat}{suffix}"
                candidates.append((core, _pre_sort_key(suffix), ver_str))
        if candidates:
            return max(candidates, key=lambda item: (item[0], item[1]))[2]
    except Exception:
        pass

    vjs = ROOT / "version.js"
    if vjs.exists():
        try:
            m = re.search(r'ROTARYCAM_TRACK_11_VERSION\s*=\s*"([^"]+)"', vjs.read_text(encoding="utf-8"))
            if m and m.group(1):
                return m.group(1).lstrip("v")
        except Exception:
            pass

    return PREVIEW_FALLBACK


def beta_label(version):
    v = str(version).lstrip("v")
    low = v.lower()
    if v.startswith("0.") or any(tok in low for tok in ("rc", "beta", "alpha", "dev")):
        return f"v{v}-BETA"
    return f"v{v}"


def _normalize_smart_thc_version(raw):
    v = raw.strip()
    if not v or not SMART_THC_RE.fullmatch(v):
        return None
    return v if v.startswith("v") else f"v{v}"


def resolve_smart_thc_version():
    env = os.environ.get("SMART_THC_VERSION", "").strip()
    if env:
        norm = _normalize_smart_thc_version(env)
        if norm:
            return norm

    try:
        if LOCAL_SMART_THC_VERSION_FILE.is_file():
            norm = _normalize_smart_thc_version(LOCAL_SMART_THC_VERSION_FILE.read_text(encoding="utf-8"))
            if norm:
                return norm
    except Exception:
        pass

    vjs = ROOT / "version.js"
    if vjs.exists():
        try:
            m = re.search(r'SMART_THC_VERSION\s*=\s*"([^"]+)"', vjs.read_text(encoding="utf-8"))
            if m:
                norm = _normalize_smart_thc_version(m.group(1))
                if norm:
                    return norm
        except Exception:
            pass

    return SMART_THC_FALLBACK


def write_js(path, v=None, st=None, preview=None):
    v = v or resolve_version()
    st = st or resolve_smart_thc_version()
    preview = preview or resolve_preview_version(stable_version=v)
    tracks = {
        "1.0": {
            "id": "1.0",
            "label": "Track 1.0 (Stable)",
            "shortLabel": "Track 1.0",
            "version": v,
            "tag": f"v{v}",
            "windowsExt": ".zip",
            "prerelease": False,
        },
        "1.1": {
            "id": "1.1",
            "label": "Track 1.1 (RC1)",
            "shortLabel": "Track 1.1 RC1",
            "version": preview,
            "tag": f"v{preview}",
            "windowsExt": ".exe",
            "prerelease": True,
        },
    }
    tracks_json = json.dumps(tracks, indent=2)
    content = (
        "// Auto-generated by scripts/version.py. Do not edit by hand.\n"
        f"window.ROTARYCAM_VERSION = \"{v}\";\n"
        f"window.ROTARYCAM_VERSION_BETA = \"{beta_label(v)}\";\n"
        f"window.ROTARYCAM_TRACK_10_VERSION = \"{v}\";\n"
        f"window.ROTARYCAM_TRACK_11_VERSION = \"{preview}\";\n"
        f"window.ROTARYCAM_TRACKS = {tracks_json};\n"
        f"window.SMART_THC_VERSION = \"{st}\";\n"
    )
    Path(path).write_text(content, encoding="utf-8")
    print(f"[stamp] Wrote {path}: {beta_label(v)} | track-1.1 v{preview} | smart-thc {st}")


_SEMVER_RE = r"\d+\.\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?"
_STATIC_VERSION_RULES = {
    "index.html": [
        (re.compile(rf'("softwareVersion"\s*:\s*")({_SEMVER_RE})(")'), lambda m, v, lbl: f"{m.group(1)}{v}{m.group(3)}"),
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Download )v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf'(>)V{_SEMVER_RE}( IS LIVE</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl.upper()}{m.group(2)}"),
        (re.compile(rf'v{_SEMVER_RE}( is live\b)'), lambda m, v, lbl: f"{lbl}{m.group(1)}"),
        (re.compile(rf'(RotaryCAM )v{_SEMVER_RE}(: 3D Tube)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(id="disclaimer-version">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf"(window\.ROTARYCAM_VERSION\s*\|\|\s*')({_SEMVER_RE})(')"), lambda m, v, lbl: f"{m.group(1)}{v}{m.group(3)}"),
        (re.compile(rf"(:\s*')v{_SEMVER_RE}(';\s*$)", re.MULTILINE), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "404.html": [
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Download )v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf"(:\s*')v{_SEMVER_RE}(';)"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "build-guide.html": [
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Download (?:RotaryCAM )?)v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf"(window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*')v{_SEMVER_RE}(')"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "changelog.html": [
        (re.compile(rf'(Download RotaryCAM )v{_SEMVER_RE}( offline\b)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(<a href="#downloads" class="nav-cta">[\s\S]*?Download )v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf'(<span class="mono">)V{_SEMVER_RE}( RELEASE</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl.upper()}{m.group(2)}"),
        (re.compile(rf'(<h1>)v{_SEMVER_RE}( Releases &amp; <span>Engineering Changelog</span></h1>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'((?:Direct )?Downloads \()v{_SEMVER_RE}(\))'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(<a href="#)v{_SEMVER_RE}(" class="jump-pill">)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Release History \()v{_SEMVER_RE}(\))'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(<!-- )v{_SEMVER_RE}( Release & License Card -->)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(<strong>)v{_SEMVER_RE}( is live\.</strong>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf"(window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*')v{_SEMVER_RE}(')"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "hardware-ohmic.html": [
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Download )v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf"(window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*')v{_SEMVER_RE}(')"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "plasma-thc.html": [
        (re.compile(rf'(<span class="brand-tag">)v{_SEMVER_RE}(</span>)'), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
        (re.compile(rf'(Download )v{_SEMVER_RE}'), lambda m, v, lbl: f"{m.group(1)}{lbl}"),
        (re.compile(rf"(window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*')v{_SEMVER_RE}(')"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
    "webmcp.js": [
        (re.compile(rf"(launchPricingNote:\s*')v{_SEMVER_RE}( is live\.)"), lambda m, v, lbl: f"{m.group(1)}{lbl}{m.group(2)}"),
    ],
}


def sync_static_versions(root_dir=ROOT, v=None, lbl=None, preview=None):
    """Stamp canonical product version into version.js and static top-level pages."""
    root = Path(root_dir)
    v = v or resolve_version()
    lbl = lbl or beta_label(v)
    preview = preview or resolve_preview_version(stable_version=v)
    write_js(root / "version.js", v=v, preview=preview)
    updated = []
    for rel, rules in _STATIC_VERSION_RULES.items():
        path = root / rel
        if not path.is_file():
            continue
        orig = path.read_text(encoding="utf-8")
        text = orig
        for rx, repl in rules:
            text = rx.sub(lambda m, r=repl: r(m, v, lbl), text)
        if text != orig:
            path.write_text(text, encoding="utf-8")
            updated.append(rel)
    if updated:
        print(f"[stamp] Synced {lbl} across {len(updated)} static page(s): {', '.join(updated)}")
    return updated


def verify_version_consistency(root_dir=ROOT, v=None, lbl=None, preview=None):
    """Fail if any static or rendered page displays a stale RotaryCAM version."""
    root = Path(root_dir)
    v = v or resolve_version()
    lbl = lbl or beta_label(v)
    preview = preview or resolve_preview_version(stable_version=v)
    errors = []

    # 1. Check version.js
    vjs = (root / "version.js").read_text(encoding="utf-8")
    if (
        f'window.ROTARYCAM_VERSION = "{v}";' not in vjs
        or f'window.ROTARYCAM_VERSION_BETA = "{lbl}";' not in vjs
        or f'window.ROTARYCAM_TRACK_10_VERSION = "{v}";' not in vjs
        or f'window.ROTARYCAM_TRACK_11_VERSION = "{preview}";' not in vjs
    ):
        errors.append(f"version.js does not match canonical {v} / {lbl} / track-1.1 {preview}")

    # 2. Check every top-level static page & rendered page brand-tag + nav-cta
    check_files = [
        root / name for name in ("index.html", "404.html", "build-guide.html", "changelog.html", "hardware-ohmic.html", "plasma-thc.html")
        if (root / name).is_file()
    ]
    check_files += sorted((root / "docs").glob("*.html"))
    check_files += sorted((root / "compare").glob("*/index.html"))
    if (root / "blog" / "index.html").is_file():
        check_files.append(root / "blog" / "index.html")
    for conv in ("download/thanks.html", "purchase/thanks.html"):
        if (root / conv).is_file():
            check_files.append(root / conv)

    brand_rx = re.compile(r'<span class="brand-tag">(v\d+\.\d+[^<]*)</span>')
    dl_rx = re.compile(rf'class="nav-cta"[^>]*>[\s\S]*?Download (v{_SEMVER_RE})')
    sw_rx = re.compile(r'"softwareVersion"\s*:\s*"([^"]+)"')
    for f in check_files:
        txt = f.read_text(encoding="utf-8")
        rel = f.relative_to(root)
        for m in brand_rx.finditer(txt):
            if m.group(1).strip() != lbl:
                errors.append(f"{rel}: brand-tag is '{m.group(1).strip()}', expected '{lbl}'")
        for m in dl_rx.finditer(txt):
            if m.group(1).strip() != lbl:
                errors.append(f"{rel}: nav-cta Download is '{m.group(1).strip()}', expected '{lbl}'")
        for m in sw_rx.finditer(txt):
            if m.group(1).strip() != v:
                errors.append(f"{rel}: softwareVersion is '{m.group(1).strip()}', expected '{v}'")

    # 3. Check page-specific hero, meta, download headings, and JS fallbacks
    lbl_up = lbl.upper()
    specific_checks = [
        ("changelog.html", rf'Download RotaryCAM (v{_SEMVER_RE}) offline\b', lbl, "meta/og/twitter/JSON-LD description", 4),
        ("changelog.html", rf'<span class="mono">(V{_SEMVER_RE}) RELEASE</span>', lbl_up, "hero release badge", 1),
        ("changelog.html", rf'<h1>(v{_SEMVER_RE}) Releases &amp; <span>Engineering Changelog</span></h1>', lbl, "hero h1", 1),
        ("changelog.html", rf'Downloads \((v{_SEMVER_RE})\)', lbl, "jump-bar Downloads label", 1),
        ("changelog.html", rf'Direct Downloads \((v{_SEMVER_RE})\)', lbl, "Direct Downloads h2", 1),
        ("changelog.html", rf'<a href="#(v{_SEMVER_RE})" class="jump-pill">', lbl, "Release History jump-pill anchor", 1),
        ("changelog.html", rf'Release History \((v{_SEMVER_RE})\)', lbl, "Release History jump-pill label", 1),
        ("changelog.html", rf'<strong>(v{_SEMVER_RE}) is live\.</strong>', lbl, "downloads intro live label", 1),
        ("changelog.html", rf"window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*'(v{_SEMVER_RE})'", lbl, "JS beta fallback", 1),
        ("index.html", rf'>(V{_SEMVER_RE}) IS LIVE</span>', lbl_up, "pricing badge", 1),
        ("index.html", rf'(v{_SEMVER_RE}) is live\b', lbl, "live banner", 2),
        ("index.html", rf'RotaryCAM (v{_SEMVER_RE}): 3D Tube', lbl, "hero caption", 1),
        ("index.html", rf'id="disclaimer-version">(v{_SEMVER_RE})</span>', lbl, "disclaimer-version", 1),
        ("index.html", rf":\s*'(v{_SEMVER_RE})';\s*$", lbl, "JS version fallback", 1),
        ("404.html", rf":\s*'(v{_SEMVER_RE})';", lbl, "JS version fallback", 1),
        ("build-guide.html", rf'Download RotaryCAM (v{_SEMVER_RE})', lbl, "Download RotaryCAM CTA", 1),
        ("build-guide.html", rf"window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*'(v{_SEMVER_RE})'", lbl, "JS beta fallback", 1),
        ("hardware-ohmic.html", rf"window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*'(v{_SEMVER_RE})'", lbl, "JS beta fallback", 1),
        ("plasma-thc.html", rf"window\.ROTARYCAM_VERSION_BETA\s*\|\|\s*'(v{_SEMVER_RE})'", lbl, "JS beta fallback", 1),
        ("webmcp.js", rf"launchPricingNote:\s*'(v{_SEMVER_RE}) is live\.", lbl, "launchPricingNote", 1),
    ]
    for rel, pat, expected, desc, min_count in specific_checks:
        p = root / rel
        if not p.is_file():
            continue
        txt = p.read_text(encoding="utf-8")
        matches = list(re.finditer(pat, txt, re.MULTILINE))
        if len(matches) < min_count:
            errors.append(f"{rel}: expected at least {min_count} match(es) for {desc}, found {len(matches)}")
        for m in matches:
            found = m.group(1).strip()
            if found != expected:
                errors.append(f"{rel}: {desc} is '{found}', expected '{expected}'")

    # Note: changelog.html historical timeline entries after #downloads are intentionally not checked.

    if errors:
        for e in errors:
            print(f"[ERROR] Version drift: {e}", file=sys.stderr)
        sys.exit(1)
    print(f"[verify] Version consistency verified: {lbl} ({v}) across {len(check_files)} pages + version.js + webmcp.js!")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--write-js", metavar="PATH", default=str(ROOT / "version.js"))
    ap.add_argument("--sync-static", action="store_true")
    ap.add_argument("--print", action="store_true")
    args = ap.parse_args()

    if args.print:
        v = resolve_version()
        st = resolve_smart_thc_version()
        print(f"{v} {beta_label(v)} {st}")
    elif args.sync_static:
        sync_static_versions()
    else:
        write_js(args.write_js)
    return 0


if __name__ == "__main__":
    sys.exit(main())
