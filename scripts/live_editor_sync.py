"""
Live Editor Asset Sync & Parity Verification (`scripts/live_editor_sync.py`)
============================================================================
Syncs:
  1. All 19 built-in plasma `.lua` post-processor files from `../pipe-web/assets/post_processors/`
     into `pipe-landing/live-editor/assets/post_processors/` (pruning any stale non-plasma posts)
  2. The unmodified production desktop 4-axis CNC simulator assets from `../pipe-web/static/`
     into `pipe-landing/live-editor/sim/` (+ a 1-line OrbitControls ES shim)
and verifies byte-for-byte parity.
"""

import shutil
import sys
from pathlib import Path

# All 19 built-in plasma Lua post-processor files synced to live-editor/assets/post_processors/
LIVE_EDITOR_LUA_POSTS = [
    "candcnc_commandcnc.lua",
    "centroid_acorn.lua",
    "edingcnc.lua",
    "flashcut.lua",
    "generic_g94.lua",
    "grblhal.lua",
    "hypertherm_eia.lua",
    "langmuir_firecontrol.lua",
    "linuxcnc_qtplasmac.lua",
    "mach3.lua",
    "mach4_ess.lua",
    "masso_g3.lua",
    "myplasm_cnc.lua",
    "planetcnc.lua",
    "shopsabre_wincnc.lua",
    "simcnc.lua",
    "starfire_fangling.lua",
    "torchmate_vmd.lua",
    "uccnc.lua",
]

# Unmodified production desktop 4-axis CNC simulator assets: (src_rel under pipe-web/static/, dest_rel under live-editor/sim/)
LIVE_EDITOR_SIM_ASSETS = [
    ("simulator.js", "simulator.js"),
    ("sim-laser-head.js", "sim-laser-head.js"),
    ("sim-renderer-bridge.js", "sim-renderer-bridge.js"),
    ("sim-ui-helpers.js", "sim-ui-helpers.js"),
    ("keepout-collisions.js", "keepout-collisions.js"),
    ("rotary-cam-wasm.js", "rotary-cam-wasm.js"),
    ("vendor/rotary_cam.wasm", "rotary_cam.wasm"),
]

ORBIT_CONTROLS_SHIM_REL = Path("vendor") / "OrbitControls.js"
ORBIT_CONTROLS_SHIM_CONTENT = "export * from '../../vendor/OrbitControls.js';\n"


def sync_live_editor_lua_posts(root_dir: Path):
    src_dir = root_dir.parent / "pipe-web" / "assets" / "post_processors"
    dest_dir = root_dir / "live-editor" / "assets" / "post_processors"
    if not src_dir.is_dir():
        return
    dest_dir.mkdir(parents=True, exist_ok=True)
    expected = set(LIVE_EDITOR_LUA_POSTS)
    for stale in list(dest_dir.iterdir()):
        if stale.suffix == ".lua" and stale.name not in expected:
            stale.unlink()
    for filename in LIVE_EDITOR_LUA_POSTS:
        src_path = src_dir / filename
        if not src_path.is_file():
            print(f"[ERROR] Missing source Lua post for live-editor: {src_path}", file=sys.stderr)
            sys.exit(1)
        shutil.copyfile(src_path, dest_dir / filename)
    print(f"[build] Synced {len(LIVE_EDITOR_LUA_POSTS)} built-in .lua posts to live-editor/assets/post_processors/")


def verify_live_editor_lua_posts(root_dir: Path):
    src_dir = root_dir.parent / "pipe-web" / "assets" / "post_processors"
    dest_dir = root_dir / "live-editor" / "assets" / "post_processors"
    has_src = src_dir.is_dir()
    errors = []

    for filename in LIVE_EDITOR_LUA_POSTS:
        dest_path = dest_dir / filename
        if not dest_path.is_file():
            errors.append(
                f"Missing synced live-editor Lua post at {dest_path.relative_to(root_dir)}. "
                "Run `python3 scripts/build_docs.py` from pipe-landing/ to copy from ../pipe-web/assets/post_processors/."
            )
            continue
        if has_src:
            src_path = src_dir / filename
            if not src_path.is_file():
                errors.append(f"Missing canonical source Lua post: {src_path}")
                continue
            if dest_path.read_bytes() != src_path.read_bytes():
                errors.append(
                    f"Drifted live-editor Lua post: {dest_path.relative_to(root_dir)} differs from {src_path}. "
                    "Run `python3 scripts/build_docs.py` from pipe-landing/ to resync."
                )

    if errors:
        for err in errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        sys.exit(1)

    parity_note = (
        " (byte-for-byte parity with ../pipe-web/assets/post_processors/)"
        if has_src
        else " (standalone repo; skipped pipe-web byte comparison)"
    )
    print(
        f"[verify] Verified {len(LIVE_EDITOR_LUA_POSTS)} live-editor .lua posts "
        f"in live-editor/assets/post_processors/{parity_note}!"
    )


def sync_live_editor_simulator(root_dir: Path):
    src_dir = root_dir.parent / "pipe-web" / "static"
    dest_dir = root_dir / "live-editor" / "sim"
    if not src_dir.is_dir():
        return
    dest_dir.mkdir(parents=True, exist_ok=True)
    for src_rel, dest_rel in LIVE_EDITOR_SIM_ASSETS:
        src_path = src_dir / src_rel
        if not src_path.is_file():
            print(f"[ERROR] Missing source simulator asset for live-editor: {src_path}", file=sys.stderr)
            sys.exit(1)
        dest_path = dest_dir / dest_rel
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_path, dest_path)

    shim_path = dest_dir / ORBIT_CONTROLS_SHIM_REL
    shim_path.parent.mkdir(parents=True, exist_ok=True)
    shim_path.write_text(ORBIT_CONTROLS_SHIM_CONTENT, encoding="utf-8")
    print(
        f"[build] Synced {len(LIVE_EDITOR_SIM_ASSETS)} desktop simulator assets + "
        "OrbitControls shim to live-editor/sim/"
    )


def verify_live_editor_simulator(root_dir: Path):
    src_dir = root_dir.parent / "pipe-web" / "static"
    dest_dir = root_dir / "live-editor" / "sim"
    has_src = src_dir.is_dir()
    errors = []

    for src_rel, dest_rel in LIVE_EDITOR_SIM_ASSETS:
        dest_path = dest_dir / dest_rel
        if not dest_path.is_file():
            errors.append(
                f"Missing synced live-editor simulator asset at {dest_path.relative_to(root_dir)}. "
                "Run `python3 scripts/live_editor_sync.py` from pipe-landing/ to copy from ../pipe-web/static/."
            )
            continue
        if has_src:
            src_path = src_dir / src_rel
            if not src_path.is_file():
                errors.append(f"Missing canonical source simulator asset: {src_path}")
                continue
            if dest_path.read_bytes() != src_path.read_bytes():
                errors.append(
                    f"Drifted live-editor simulator asset: {dest_path.relative_to(root_dir)} differs from {src_path}. "
                    "Run `python3 scripts/live_editor_sync.py` from pipe-landing/ to resync."
                )

    shim_path = dest_dir / ORBIT_CONTROLS_SHIM_REL
    if not shim_path.is_file():
        errors.append(
            f"Missing live-editor OrbitControls shim at {shim_path.relative_to(root_dir)}. "
            "Run `python3 scripts/live_editor_sync.py` from pipe-landing/."
        )
    elif shim_path.read_text(encoding="utf-8") != ORBIT_CONTROLS_SHIM_CONTENT:
        errors.append(
            f"Drifted live-editor OrbitControls shim at {shim_path.relative_to(root_dir)}. "
            "Run `python3 scripts/live_editor_sync.py` from pipe-landing/."
        )

    if errors:
        for err in errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        sys.exit(1)

    parity_note = (
        " (byte-for-byte parity with ../pipe-web/static/)"
        if has_src
        else " (standalone repo; skipped pipe-web byte comparison)"
    )
    print(
        f"[verify] Verified {len(LIVE_EDITOR_SIM_ASSETS)} live-editor simulator assets + "
        f"OrbitControls shim in live-editor/sim/{parity_note}!"
    )


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    sync_live_editor_lua_posts(root)
    sync_live_editor_simulator(root)
    if "--verify" in sys.argv:
        verify_live_editor_lua_posts(root)
        verify_live_editor_simulator(root)
