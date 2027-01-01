from __future__ import annotations

import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path


FONT_FILE_FORMATS = {
    ".otf": "opentype",
    ".ttf": "truetype",
    ".woff": "woff",
    ".woff2": "woff2",
}


def guess_extension(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return ".gif"
    if data.startswith(b"%PDF"):
        return ".pdf"
    prefix = data[:256].lstrip()
    if prefix.startswith(b"<svg") or prefix.startswith(b"<?xml"):
        return ".svg"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return ".mp4"
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return ".webm"
    return ".bin"


def guess_mime_type(data: bytes) -> str:
    return {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".gif": "image/gif",
        ".pdf": "application/pdf",
        ".svg": "image/svg+xml",
        ".mp4": "video/mp4",
        ".webm": "video/webm",
    }.get(guess_extension(data), "application/octet-stream")


def data_url(data: bytes, mime_type: str) -> str:
    encoded = base64.b64encode(data).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def pick_default_fig() -> Path:
    matches = sorted(Path.cwd().glob("*.fig"))
    if not matches:
        raise FileNotFoundError("No .fig file found in the current directory.")
    return matches[0]


def page_distance(page: dict, preview_bounds: dict) -> float:
    bounds = page.get("bounds") or {}
    if not bounds:
        return float("inf")
    return abs(bounds.get("w", 0) - preview_bounds.get("width", 0)) + abs(
        bounds.get("h", 0) - preview_bounds.get("height", 0)
    )


def page_area(page: dict) -> float:
    bounds = page.get("bounds") or {}
    return max(bounds.get("w", 0), 0) * max(bounds.get("h", 0), 0)


def pick_preview_page(pages: list[dict]) -> dict | None:
    if not pages:
        return None
    return max(pages, key=lambda page: (page.get("nodeCount", 0), page_area(page), page.get("name", "")))


def preview_bounds_for_page(page: dict | None) -> dict:
    bounds = (page or {}).get("bounds") or {}
    return {
        "x": bounds.get("x", 0),
        "y": bounds.get("y", 0),
        "width": bounds.get("w", 1),
        "height": bounds.get("h", 1),
    }


def sniff_fig_format(fig_path: Path) -> str:
    if zipfile.is_zipfile(fig_path):
        return "zip_bundle"

    try:
        header = fig_path.read_bytes()[:16]
    except OSError:
        return "unknown"

    if header.startswith(b"fig-kiwi_"):
        return "legacy_canvas"
    if header.startswith(b"fig-kiwi"):
        return "raw_fig_archive"
    return "unknown"


def run_decoder(
    node_binary: str,
    helper: Path,
    source_path: Path,
    summary_path: Path,
    images_dir: Path,
    preview_path: Path,
) -> dict:
    command = [
        node_binary,
        str(helper),
        str(source_path),
        str(summary_path),
        str(images_dir),
        "assets/images",
        str(preview_path),
    ]
    try:
        subprocess.run(command, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        details = "\n".join(
            part.strip()
            for part in (
                f"Decoder failed with {node_binary} (exit {exc.returncode}).",
                exc.stderr,
                exc.stdout,
            )
            if part and part.strip()
        )
        raise RuntimeError(details) from exc
    return json.loads(summary_path.read_text())


def node_supports_zstd(node_binary: str) -> bool:
    try:
        result = subprocess.run(
            [
                node_binary,
                "-e",
                "process.exit(typeof require('node:zlib').zstdDecompressSync === 'function' ? 0 : 1)",
            ],
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode == 0


def find_decoder_node_binary() -> str | None:
    seen: set[str] = set()
    candidates: list[str] = []
    env_node = os.environ.get("FIGMA_DECODER_NODE")
    if env_node:
        candidates.append(env_node)
    path_node = shutil.which("node")
    if path_node:
        candidates.append(path_node)

    candidate_paths = [
        Path.home() / ".nvm" / "versions" / "node",
        Path("/opt/homebrew/bin"),
        Path("/usr/local/bin"),
    ]
    for root in candidate_paths:
        if root.name == "node" and root.is_dir():
            candidates.extend(str(path / "bin" / "node") for path in sorted(root.glob("v*/")))
        else:
            candidates.append(str(root / "node"))

    for candidate in candidates:
        resolved = shutil.which(candidate) if os.path.basename(candidate) == candidate else candidate
        if not resolved or resolved in seen:
            continue
        seen.add(resolved)
        if Path(resolved).exists() and node_supports_zstd(resolved):
            return resolved

    for candidate in candidates:
        resolved = shutil.which(candidate) if os.path.basename(candidate) == candidate else candidate
        if resolved and Path(resolved).exists():
            return resolved
    return None


def detect_installed_font_families() -> list[str]:
    if sys.platform != "darwin":
        return []

    try:
        result = subprocess.run(
            ["system_profiler", "SPFontsDataType", "-detailLevel", "mini"],
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
    except (OSError, subprocess.SubprocessError):
        return []

    families = set()
    for raw_line in result.stdout.splitlines():
        line = raw_line.strip()
        if line.startswith("Family: "):
            family = line.split("Family: ", 1)[1].strip()
            if family:
                families.add(family)
    return sorted(families, key=str.casefold)


def primary_font_family_name(family: str | None) -> str | None:
    if not family:
        return None
    primary = str(family).split(",", 1)[0].strip().strip("\"'")
    return primary or None


def normalize_font_name(value: str | None) -> str:
    if not value:
        return ""
    return "".join(ch for ch in str(value).casefold() if ch.isalnum())


def collect_font_usage(summary: dict) -> dict[str, set[str]]:
    usage: dict[str, set[str]] = {}
    for node in summary.get("nodes", []):
        if node.get("type") != "TEXT":
            continue
        family = primary_font_family_name(node.get("fontFamily"))
        if not family:
            continue
        style = str(node.get("fontStyle") or "Regular").strip() or "Regular"
        usage.setdefault(family, set()).add(style)
    return usage


def local_font_search_dirs() -> list[Path]:
    candidates = [
        Path(__file__).resolve().parent / "apps" / "fonts",
        Path.home() / "Library" / "Fonts",
        Path("/Library/Fonts"),
        # macOS ships exact SF Mono faces with Terminal without registering
        # that application-private family for browser CSS. Include its bounded
        # font directory so imported text can use the same face while editing.
        Path("/System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts"),
    ]
    return [path for path in candidates if path.exists()]


def iter_local_font_files() -> list[Path]:
    files: list[Path] = []
    seen: set[Path] = set()
    for base in local_font_search_dirs():
        for path in base.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in FONT_FILE_FORMATS:
                continue
            resolved = path.resolve()
            if resolved in seen:
                continue
            seen.add(resolved)
            files.append(resolved)
    return files


def infer_font_weight_from_path(path: Path) -> int:
    name = re.sub(r"[^a-z0-9]+", " ", path.stem.casefold())
    for token, weight in [
        ("extralight", 200),
        ("ultralight", 200),
        ("thin", 100),
        ("light", 300),
        ("semibold", 600),
        ("demibold", 600),
        ("medium", 500),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("black", 900),
        ("heavy", 900),
        ("bold", 700),
        ("regular", 400),
        ("book", 400),
    ]:
        if token in name:
            return weight
    numeric_weight = re.search(r"(?:^|\D)([1-9]00)(?:\D|$)", path.stem)
    if numeric_weight:
        return int(numeric_weight.group(1))
    return 400


def infer_font_style_from_path(path: Path) -> str:
    name = path.stem.casefold()
    return "italic" if "italic" in name or "oblique" in name else "normal"


def safe_asset_stem(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", value).strip("-._")
    return cleaned or "font"


def prepare_embedded_fonts(font_usage: dict[str, set[str]], fonts_dir: Path) -> tuple[list[dict], list[str]]:
    if not font_usage:
        return [], []

    family_keys = {family: normalize_font_name(family) for family in font_usage}
    matched: dict[str, list[Path]] = {family: [] for family in font_usage}

    candidate_paths: list[Path] = []
    seen_candidate_paths: set[Path] = set()
    # A conversion job can be regenerated after a local font is uninstalled or
    # made unavailable to the converter. Keep exact font files that this same
    # job already produced eligible for its next manifest; never search another
    # job's assets, which would cross document/account ownership boundaries.
    existing_job_fonts = [
        path
        for path in fonts_dir.rglob("*")
        if path.is_file() and path.suffix.lower() in FONT_FILE_FORMATS
    ] if fonts_dir.exists() else []
    for path in [*existing_job_fonts, *iter_local_font_files()]:
        resolved = path.resolve()
        if resolved in seen_candidate_paths:
            continue
        seen_candidate_paths.add(resolved)
        candidate_paths.append(resolved)

    for path in candidate_paths:
        normalized_stem = normalize_font_name(path.stem)
        for family, family_key in family_keys.items():
            if family_key and family_key in normalized_stem:
                matched[family].append(path)

    assets: list[dict] = []
    embedded_families: set[str] = set()
    seen_faces: set[tuple[str, int, str]] = set()

    for family, paths in matched.items():
        for path in sorted(
            paths,
            key=lambda item: (
                infer_font_weight_from_path(item),
                infer_font_style_from_path(item),
                item.name.casefold(),
            ),
        ):
            weight = infer_font_weight_from_path(path)
            style = infer_font_style_from_path(path)
            face_key = (family, weight, style)
            if face_key in seen_faces:
                continue

            ext = path.suffix.lower()
            target_name = f"{safe_asset_stem(family)}-{weight}{'-italic' if style == 'italic' else ''}{ext}"
            target_path = fonts_dir / target_name
            if path != target_path.resolve():
                # Publish font bytes, not macOS application-bundle flags.
                # copy2 attempts to copy protected system flags from Terminal
                # fonts and fails even after successfully writing their bytes.
                pending_path = target_path.with_suffix(target_path.suffix + ".pending")
                shutil.copyfile(path, pending_path)
                pending_path.replace(target_path)

            assets.append(
                {
                    "family": family,
                    "format": FONT_FILE_FORMATS[ext],
                    "style": style,
                    "url": f"assets/fonts/{target_name}",
                    "weight": weight,
                }
            )
            embedded_families.add(family)
            seen_faces.add(face_key)

    return assets, sorted(embedded_families, key=str.casefold)


def css_string(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"')


def build_font_face_css(font_assets: list[dict]) -> str:
    if not font_assets:
        return ""
    return "\n".join(
        f'    @font-face {{ font-family: "{css_string(asset["family"])}"; src: url("{css_string(asset["url"])}") format("{asset["format"]}"); font-weight: {asset["weight"]}; font-style: {asset["style"]}; font-display: swap; }}'
        for asset in font_assets
    )


def font_stack_for_family(family: str) -> list[str]:
    primary = primary_font_family_name(family)
    if not primary:
        return ["Helvetica Neue", "Arial", "sans-serif"]

    normalized = normalize_font_name(primary)
    if normalized == "roboto":
        choices = [primary, "Helvetica Neue", "Arial", "sans-serif"]
    elif normalized in {"sfprotext", "sfuitext"}:
        # SF Symbols can be stored as supplementary private-use characters in
        # an SF Pro Text node. Some browser-visible Text faces omit those
        # glyphs while the paired Display face contains them, so preserve that
        # compatible fallback before generic Helvetica/Arial faces.
        display_family = "SF Pro Display" if normalized == "sfprotext" else "SF UI Display"
        choices = [primary, display_family, "Helvetica Neue", "Arial", "sans-serif"]
    elif normalized == "sfmono":
        choices = [primary, "Menlo", "Monaco", "monospace"]
    elif "vazir" in normalized:
        choices = [primary, "Tahoma", "Arial", "sans-serif"]
    else:
        choices = [primary, "Helvetica Neue", "Arial", "sans-serif"]

    deduped: list[str] = []
    seen: set[str] = set()
    for choice in choices:
        key = choice.casefold()
        if key in seen:
            continue
        seen.add(key)
        deduped.append(choice)
    return deduped


def build_font_stacks(font_usage: dict[str, set[str]]) -> dict[str, list[str]]:
    return {
        family: font_stack_for_family(family)
        for family in sorted(font_usage, key=str.casefold)
        if primary_font_family_name(family)
    }


def build_html(viewer_data: dict, font_face_css: str = "") -> str:
    payload = json.dumps(viewer_data, separators=(",", ":"), ensure_ascii=True).replace("</", "<\\/")
    template = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>__TITLE__ - Figma Viewer</title>
  <style>
    :root {{
      --bg: #0c1219;
      --bg-soft: #111a24;
      --panel: #101922;
      --panel-border: rgba(255, 255, 255, 0.08);
      --panel-soft: rgba(255, 255, 255, 0.04);
      --ink: #e6eef5;
      --muted: #8da2b6;
      --accent: #37d39a;
      --accent-soft: rgba(55, 211, 154, 0.18);
      --selected: #ff9f68;
      --selected-soft: rgba(255, 159, 104, 0.22);
      --canvas: #eef5f8;
      --shadow: 0 22px 60px rgba(0, 0, 0, 0.35);
      --sans: "Avenir Next", "Segoe UI", sans-serif;
      --mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
    }}
__FONT_FACE_CSS__
    * {{ box-sizing: border-box; }}
    html, body {{ height: 100%; }}
    body {{
      margin: 0;
      overflow: hidden;
      font-family: var(--sans);
      color: var(--ink);
      background:
        radial-gradient(circle at top left, rgba(55, 211, 154, 0.16), transparent 26%),
        radial-gradient(circle at bottom right, rgba(112, 144, 255, 0.16), transparent 30%),
        linear-gradient(180deg, #091017 0%, #0f1821 100%);
    }}
    .app {{
      height: 100vh;
      display: grid;
      grid-template-columns: 300px minmax(0, 1fr) 336px;
    }}
    .sidebar {{
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      padding-top: 10px;
      background: linear-gradient(180deg, #2e2e2e 0%, #282828 100%);
      border-right: 1px solid rgba(255, 255, 255, 0.08);
      box-shadow: inset -1px 0 0 rgba(0, 0, 0, 0.28);
    }}
    .sidebar-head {{
      display: none;
    }}
    .eyebrow,
    .file-title,
    .sidebar-meta,
    .chip {{
      display: none;
    }}
    .section-head {{
      padding: 10px 14px 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }}
    .section-head h2 {{
      margin: 0;
      font-size: 14px;
      line-height: 1.2;
      font-weight: 600;
      color: #efefef;
      letter-spacing: 0;
    }}
    .section-head-copy {{
      min-width: 0;
      display: grid;
      gap: 2px;
    }}
    .section-icon-button {{
      position: relative;
      width: 20px;
      height: 20px;
      display: inline-grid;
      place-items: center;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #cfcfcf;
      font: inherit;
      font-size: 18px;
      line-height: 1;
      padding: 0;
    }}
    .section-icon-button--ghost {{
      pointer-events: none;
      color: #d9d9d9;
      opacity: 0.9;
    }}
    .section-icon-button--utilities {{
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }}
    .section-icon-button--utilities span {{
      position: absolute;
      left: 4px;
      height: 1.5px;
      border-radius: 999px;
      background: currentColor;
      transform-origin: left center;
      transition: transform 120ms ease, opacity 120ms ease, width 120ms ease;
    }}
    .section-icon-button--utilities span:nth-child(1) {{
      top: 5px;
      width: 11px;
    }}
    .section-icon-button--utilities span:nth-child(2) {{
      top: 9px;
      width: 8px;
    }}
    .section-icon-button--utilities span:nth-child(3) {{
      top: 13px;
      width: 11px;
    }}
    .section-icon-button--utilities:hover,
    .section-icon-button--utilities.is-active {{
      background: rgba(255, 255, 255, 0.08);
      color: #f2f2f2;
    }}
    .section-icon-button--utilities.is-active span:nth-child(1) {{
      width: 10px;
      transform: translateY(4px) rotate(45deg);
    }}
    .section-icon-button--utilities.is-active span:nth-child(2) {{
      opacity: 0;
      transform: scaleX(0.2);
    }}
    .section-icon-button--utilities.is-active span:nth-child(3) {{
      width: 10px;
      transform: translateY(-4px) rotate(-45deg);
    }}
    .page-tabs {{
      padding: 0 12px 14px;
      display: grid;
      gap: 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      max-height: 148px;
      overflow: auto;
      overscroll-behavior: contain;
    }}
    .page-button {{
      width: 100%;
      appearance: none;
      border: 1px solid transparent;
      background: #3a3a3a;
      color: #ededed;
      border-radius: 6px;
      padding: 7px 10px;
      text-align: left;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
    }}
    .page-button:hover {{
      background: #424242;
    }}
    .page-button.is-active {{
      border-color: rgba(255, 255, 255, 0.05);
      background: #404040;
      color: #fafafa;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03);
    }}
    .page-button strong {{
      display: block;
      margin: 0;
      font-size: 13px;
      line-height: 1.2;
      font-weight: 560;
      letter-spacing: 0.01em;
    }}
    .page-button span {{
      display: none;
    }}
    .layers-head {{
      padding-top: 12px;
      padding-bottom: 8px;
    }}
    .layers-count {{
      display: none;
      font-size: 11px;
      color: #9d9d9d;
      line-height: 1.2;
    }}
    .sidebar-utilities {{
      max-height: 0;
      overflow: hidden;
      opacity: 0;
      pointer-events: none;
      border-bottom: 1px solid transparent;
      transition: max-height 180ms ease, opacity 120ms ease, border-color 120ms ease;
    }}
    .sidebar-utilities.is-open {{
      max-height: 220px;
      opacity: 1;
      pointer-events: auto;
      border-bottom-color: rgba(255, 255, 255, 0.06);
    }}
    .layer-tools {{
      padding: 0 12px 8px;
      display: grid;
      gap: 8px;
    }}
    .tool-row {{
      display: flex;
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }}
    .search-input {{
      width: 100%;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: #212121;
      color: #f0f0f0;
      border-radius: 6px;
      padding: 8px 10px;
      font: inherit;
      font-size: 12px;
    }}
    .search-input::placeholder {{
      color: #8f8f8f;
    }}
    .tool-button {{
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: #343434;
      color: #d7d7d7;
      border-radius: 6px;
      padding: 6px 8px;
      font: inherit;
      font-size: 11px;
      line-height: 1.1;
      cursor: pointer;
      white-space: nowrap;
    }}
    .tool-button:hover {{
      background: #3d3d3d;
    }}
    .tool-button.is-active {{
      border-color: rgba(133, 153, 210, 0.44);
      background: rgba(110, 126, 181, 0.34);
      color: #f7f8fc;
    }}
    .sidebar-switcher {{
      padding: 0 12px 10px;
      display: flex;
      gap: 6px;
    }}
    .sidebar-switch {{
      flex: 1;
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
      color: #c7c7c7;
      border-radius: 6px;
      padding: 6px 8px;
      font: inherit;
      font-size: 11px;
      line-height: 1.1;
      cursor: pointer;
    }}
    .sidebar-switch:hover {{
      background: rgba(255, 255, 255, 0.08);
    }}
    .sidebar-switch.is-active {{
      background: rgba(110, 126, 181, 0.32);
      border-color: rgba(133, 153, 210, 0.4);
      color: #f5f7ff;
    }}
    .sidebar-panel {{
      flex: 1;
      overflow: auto;
      padding: 4px 0 16px;
      min-height: 0;
      overscroll-behavior: contain;
      scroll-padding-block: 24px;
    }}
    .page-tabs,
    .sidebar-panel {{
      scrollbar-width: thin;
      scrollbar-color: rgba(255, 255, 255, 0.14) transparent;
    }}
    .page-tabs::-webkit-scrollbar,
    .sidebar-panel::-webkit-scrollbar {{
      width: 7px;
      height: 7px;
    }}
    .page-tabs::-webkit-scrollbar-thumb,
    .sidebar-panel::-webkit-scrollbar-thumb {{
      background: rgba(255, 255, 255, 0.12);
      border-radius: 999px;
    }}
    .page-tabs::-webkit-scrollbar-track,
    .sidebar-panel::-webkit-scrollbar-track {{
      background: transparent;
    }}
    .layer-item {{
      display: block;
    }}
    .layer-row {{
      width: calc(100% - 12px);
      margin: 0 6px 2px;
      display: grid;
      grid-template-columns: 10px 13px minmax(0, 1fr);
      align-items: center;
      gap: 8px;
      min-height: 28px;
      padding: 5px 10px;
      padding-left: calc(10px + var(--depth, 0) * 18px);
      border-radius: 6px;
      cursor: pointer;
      user-select: none;
      color: #d4d4d4;
      transition: background 120ms ease, color 120ms ease;
    }}
    .layer-row:hover {{
      background: rgba(255, 255, 255, 0.06);
    }}
    .layer-row.is-selected {{
      background: linear-gradient(180deg, rgba(112, 125, 169, 0.98), rgba(98, 111, 151, 0.98));
      color: #f7f8fc;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.09),
        inset 0 0 0 1px rgba(255, 255, 255, 0.04);
    }}
    .layer-row.is-ancestor {{
      background: transparent;
    }}
    .layer-row[data-depth="0"] .layer-name {{
      font-weight: 600;
      color: #f0f0f0;
    }}
    .layer-row[data-depth="0"] {{
      margin-top: 1px;
      margin-bottom: 3px;
    }}
    .layer-toggle {{
      width: 10px;
      height: 10px;
      display: inline-grid;
      place-items: center;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: #8b8b8b;
      cursor: pointer;
      padding: 0;
      font-size: 8px;
      line-height: 1;
      opacity: 0;
      pointer-events: none;
      transition: opacity 120ms ease, background 120ms ease;
    }}
    .layer-row:hover .layer-toggle,
    .layer-row.is-selected .layer-toggle {{
      opacity: 0.75;
      pointer-events: auto;
    }}
    .layer-row.is-selected .layer-toggle {{
      color: rgba(255, 255, 255, 0.9);
    }}
    .layer-toggle:hover {{
      background: rgba(255, 255, 255, 0.08);
    }}
    .layer-spacer {{
      width: 10px;
      height: 10px;
    }}
    .layer-icon {{
      position: relative;
      width: 13px;
      height: 13px;
      display: inline-block;
      color: #9d9d9d;
      flex: none;
    }}
    .layer-row.is-selected .layer-icon {{
      color: #eef2ff;
    }}
    .layer-icon::before,
    .layer-icon::after {{
      content: "";
      position: absolute;
      box-sizing: border-box;
    }}
    .layer-icon--frame::before {{
      left: 1px;
      top: 1px;
      width: 3px;
      height: 11px;
      border: 1.3px solid currentColor;
      border-radius: 2px;
    }}
    .layer-icon--frame::after {{
      right: 1px;
      top: 1px;
      width: 3px;
      height: 11px;
      border: 1.3px solid currentColor;
      border-radius: 2px;
      opacity: 0.95;
    }}
    .layer-icon--group::before {{
      inset: 1px;
      border: 1.2px dashed currentColor;
      border-radius: 2px;
      opacity: 0.82;
    }}
    .layer-icon--text::before {{
      content: "T";
      inset: 0;
      font-size: 13px;
      line-height: 13px;
      text-align: center;
      font-family: Georgia, serif;
      font-style: normal;
      color: currentColor;
    }}
    .layer-icon--component-set::before {{
      inset: 1px;
      background:
        linear-gradient(currentColor 0 0) 2px 0 / 1.5px 100% no-repeat,
        linear-gradient(currentColor 0 0) 8px 0 / 1.5px 100% no-repeat,
        linear-gradient(currentColor 0 0) 0 2px / 100% 1.5px no-repeat,
        linear-gradient(currentColor 0 0) 0 8px / 100% 1.5px no-repeat;
      opacity: 0.92;
    }}
    .layer-icon--section::before {{
      inset: 1px;
      background:
        linear-gradient(currentColor 0 0) 2px 0 / 1.3px 100% no-repeat,
        linear-gradient(currentColor 0 0) 8px 0 / 1.3px 100% no-repeat,
        linear-gradient(currentColor 0 0) 0 2px / 100% 1.3px no-repeat,
        linear-gradient(currentColor 0 0) 0 8px / 100% 1.3px no-repeat;
      opacity: 0.92;
    }}
    .layer-icon--component::before,
    .layer-icon--instance::before {{
      left: 2px;
      top: 2px;
      width: 9px;
      height: 9px;
      border: 1.3px solid currentColor;
      transform: rotate(45deg);
      border-radius: 2px;
    }}
    .layer-icon--instance::after {{
      left: 4.5px;
      top: 4.5px;
      width: 4px;
      height: 4px;
      background: currentColor;
      border-radius: 1px;
      transform: rotate(45deg);
    }}
    .layer-icon--shape::before {{
      left: 2px;
      top: 2px;
      width: 9px;
      height: 9px;
      border: 1.3px solid currentColor;
      border-radius: 3px;
    }}
    .layer-icon--image::before {{
      inset: 1px;
      border: 1.3px solid currentColor;
      border-radius: 3px;
    }}
    .layer-icon--image::after {{
      left: 3px;
      top: 6px;
      width: 7px;
      height: 4px;
      border-left: 1.3px solid currentColor;
      border-bottom: 1.3px solid currentColor;
      transform: skewX(-28deg) rotate(-6deg);
    }}
    .layer-main {{
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 6px;
    }}
    .layer-name {{
      min-width: 0;
      font-size: 13px;
      color: inherit;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-weight: 440;
    }}
    .layer-snippet,
    .layer-type {{
      display: none;
    }}
    .component-section {{
      padding: 6px 10px 4px;
      font-size: 10px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #7e7e7e;
    }}
    .font-card {{
      margin: 0 8px 8px;
      padding: 10px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.03);
      display: grid;
      gap: 6px;
      cursor: pointer;
      transition: border-color 120ms ease, background 120ms ease, transform 120ms ease;
    }}
    .font-card:hover {{
      border-color: rgba(10, 132, 255, 0.22);
      background: rgba(255, 255, 255, 0.05);
    }}
    .font-card.is-selected {{
      border-color: rgba(10, 132, 255, 0.32);
      background: rgba(10, 132, 255, 0.12);
    }}
    .font-card.is-missing {{
      border-color: rgba(255, 159, 104, 0.35);
      background: rgba(255, 159, 104, 0.08);
    }}
    .font-row {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }}
    .font-name {{
      font-size: 13px;
      font-weight: 600;
      color: #f2f2f2;
    }}
    .font-status {{
      padding: 3px 7px;
      border-radius: 999px;
      font-size: 10px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #d1dae3;
      background: rgba(255, 255, 255, 0.04);
    }}
    .font-status.is-missing {{
      color: #ffd7bf;
      border-color: rgba(255, 159, 104, 0.35);
      background: rgba(255, 159, 104, 0.14);
    }}
    .font-status.is-installed {{
      color: #cdeedb;
      border-color: rgba(55, 211, 154, 0.28);
      background: rgba(55, 211, 154, 0.12);
    }}
    .font-meta-row {{
      font-size: 11px;
      color: #9aa8b6;
      line-height: 1.35;
    }}
    .font-preview {{
      font-size: 14px;
      color: #f3f7fb;
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .empty {{ color: var(--muted); font-size: 12px; padding: 8px 10px; }}
    .workspace {{
      min-width: 0;
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(circle at top, rgba(255,255,255,0.08), transparent 30%),
        linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0));
    }}
    .inspector {{
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      grid-column: 3;
      background: linear-gradient(180deg, #2e2e2e 0%, #282828 100%);
      border-left: 1px solid rgba(255, 255, 255, 0.08);
      box-shadow: inset 1px 0 0 rgba(0, 0, 0, 0.28);
    }}
    .inspector-head {{
      padding: 12px 14px 14px;
      display: grid;
      gap: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }}
    .inspector-tabs {{
      display: flex;
      gap: 8px;
    }}
    .inspector-tab {{
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
      color: #bfc3cb;
      border-radius: 6px;
      padding: 6px 10px;
      font: inherit;
      font-size: 11px;
      line-height: 1.1;
    }}
    .inspector-tab.is-active {{
      background: rgba(110, 126, 181, 0.32);
      border-color: rgba(133, 153, 210, 0.4);
      color: #f5f7ff;
    }}
    .inspector-tab[disabled] {{
      opacity: 0.72;
    }}
    .inspector-kicker {{
      font-size: 10px;
      line-height: 1.2;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #8e9097;
    }}
    .inspector-page-row {{
      margin-top: 4px;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }}
    .inspector-page-copy {{
      min-width: 0;
      display: grid;
      gap: 4px;
    }}
    .inspector-page-title {{
      font-size: 14px;
      font-weight: 600;
      color: #f1f2f5;
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .inspector-page-meta,
    .inspector-note {{
      font-size: 11px;
      color: #9aa0a7;
      line-height: 1.35;
    }}
    .zoom-controls {{
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      flex-wrap: wrap;
      flex: none;
    }}
    .zoom-value {{
      min-width: 52px;
      text-align: center;
      font-family: var(--mono);
      font-size: 12px;
      color: var(--muted);
    }}
    .inspector-scroll {{
      flex: 1;
      overflow: auto;
      min-height: 0;
      scrollbar-width: thin;
      scrollbar-color: rgba(255, 255, 255, 0.14) transparent;
    }}
    .inspector-scroll::-webkit-scrollbar {{
      width: 7px;
      height: 7px;
    }}
    .inspector-scroll::-webkit-scrollbar-thumb {{
      background: rgba(255, 255, 255, 0.12);
      border-radius: 999px;
    }}
    .inspector-scroll::-webkit-scrollbar-track {{
      background: transparent;
    }}
    .inspector-selection {{
      padding: 14px;
      display: grid;
      gap: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }}
    .inspector-selection-row {{
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }}
    .inspector-selection-icon {{
      width: 14px;
      height: 14px;
      color: #d9dde7;
      flex: none;
    }}
    .inspector-selection-copy {{
      min-width: 0;
      display: grid;
      gap: 3px;
    }}
    .inspector-selection-name {{
      font-size: 13px;
      font-weight: 600;
      color: #f1f2f5;
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .inspector-selection-meta {{
      font-size: 11px;
      color: #979ca5;
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .inspector-body {{
      display: grid;
    }}
    .inspector-section {{
      padding: 14px;
      display: grid;
      gap: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }}
    .inspector-section h3 {{
      margin: 0;
      font-size: 10px;
      line-height: 1.2;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #8e9097;
      font-weight: 600;
    }}
    .inspector-grid {{
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }}
    .inspector-grid--triple {{
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }}
    .inspector-field {{
      min-width: 0;
      display: grid;
      gap: 5px;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
    }}
    .inspector-field span {{
      font-size: 10px;
      line-height: 1.1;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #8e9097;
    }}
    .inspector-field strong {{
      font-size: 12px;
      line-height: 1.2;
      color: #f2f4f8;
      font-family: var(--mono);
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .inspector-stack {{
      display: grid;
      gap: 10px;
    }}
    .inspector-item {{
      display: grid;
      gap: 4px;
    }}
    .inspector-row {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      min-width: 0;
    }}
    .inspector-row-label {{
      font-size: 12px;
      color: #d3d7de;
      min-width: 0;
    }}
    .inspector-row-value {{
      font-size: 12px;
      color: #f4f6fb;
      text-align: right;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .inspector-row-note {{
      font-size: 10px;
      color: #8f95a3;
      line-height: 1.35;
    }}
    .inspector-color-value {{
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 8px;
    }}
    .inspector-swatch {{
      width: 12px;
      height: 12px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: #ffffff;
      box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
      flex: none;
    }}
    .inspector-badges {{
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }}
    .inspector-badge {{
      display: inline-flex;
      align-items: center;
      padding: 3px 7px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
      font-size: 10px;
      line-height: 1.2;
      color: #cfd3db;
    }}
    .inspector-text-preview {{
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
      font-size: 12px;
      line-height: 1.45;
      color: #eef1f6;
      white-space: normal;
      word-break: break-word;
    }}
    .inspector-empty {{
      padding: 16px 12px;
      font-size: 12px;
      line-height: 1.45;
      color: #9aa0a7;
    }}
    .viewport {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      cursor: grab;
      touch-action: none;
    }}
    .viewport.is-dragging {{ cursor: grabbing; }}
    .scene-stage {{
      position: absolute;
      inset: 0;
      background:
        linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px),
        linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px);
      background-size: 24px 24px;
    }}
    .scene-root {{
      position: absolute;
      left: 0;
      top: 0;
      transform-origin: top left;
      will-change: transform;
    }}
    .scene-board {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      border-radius: 24px;
      background: var(--canvas);
      box-shadow: 0 18px 60px rgba(15, 23, 42, 0.2);
    }}
    .scene-preview {{
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: fill;
      object-position: left top;
      pointer-events: none;
      user-select: none;
      opacity: 0.98;
      image-rendering: auto;
    }}
    .scene-board.is-focus-fit .scene-preview {{
      opacity: 0.72;
    }}
    .scene-board.is-full-paint .scene-preview {{
      opacity: 0.38;
    }}
    .preview-crop {{
      position: absolute;
      overflow: hidden;
      pointer-events: none;
      background: var(--canvas);
    }}
    .painted-layer-root {{
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }}
    .painted-box-node {{
      position: absolute;
      pointer-events: none;
      overflow: hidden;
      transform-origin: top left;
    }}
    .vector-overlay-root {{
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }}
    .text-overlay-root {{
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }}
    .vector-overlay-node {{
      --vector-tone: 1;
      --node-opacity: 1;
      position: absolute;
      overflow: visible;
      pointer-events: none;
      opacity: calc(var(--vector-tone) * var(--node-opacity));
      transform-origin: center center;
    }}
    .scene-board.has-preview-guide .vector-overlay-node {{
      --vector-tone: 0.74;
    }}
    .scene-board.has-preview-guide .vector-overlay-node.is-context {{
      --vector-tone: 0.52;
    }}
    .scene-board.has-preview-guide .vector-overlay-node.is-hovered {{
      --vector-tone: 0.88;
    }}
    .vector-overlay-node.is-selected {{
      --vector-tone: 1;
    }}
    .vector-overlay-node path {{
      shape-rendering: geometricPrecision;
    }}
    .text-overlay-node {{
      --text-tone: 1;
      --node-opacity: 1;
      position: absolute;
      display: flex;
      overflow: hidden;
      pointer-events: none;
      opacity: calc(var(--text-tone) * var(--node-opacity));
      transform-origin: top left;
    }}
    .scene-board.has-preview-guide .text-overlay-node {{
      --text-tone: 0.78;
    }}
    .scene-board.has-preview-guide .text-overlay-node.is-context {{
      --text-tone: 0.56;
    }}
    .scene-board.has-preview-guide .text-overlay-node.is-hovered {{
      --text-tone: 0.9;
    }}
    .text-overlay-node.is-selected {{
      --text-tone: 1;
    }}
    .text-overlay-content {{
      width: 100%;
      min-width: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      text-wrap: pretty;
    }}
    .node-box {{
      position: absolute;
      cursor: pointer;
      border: 1px solid transparent;
      background: transparent;
      border-radius: 10px;
      overflow: visible;
    }}
    .node-box.is-context {{
      border-color: rgba(55, 211, 154, 0.8);
    }}
    .node-box.is-hovered {{
      border-color: rgba(255, 255, 255, 0.84);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14);
    }}
    .node-box.is-selected {{
      border: 2px solid var(--selected);
      box-shadow: 0 0 0 2px rgba(255, 159, 104, 0.16);
    }}
    .node-label {{
      position: absolute;
      left: 6px;
      top: 6px;
      max-width: calc(100% - 12px);
      padding: 4px 6px;
      border-radius: 8px;
      background: rgba(10, 16, 22, 0.78);
      color: var(--ink);
      font-size: 10px;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0;
      pointer-events: none;
      transition: opacity 120ms ease;
    }}
    .node-box:hover .node-label,
    .node-box.is-hovered .node-label,
    .node-box.is-selected .node-label,
    .node-box.is-context .node-label {{
      opacity: 1;
    }}
    .selection-outline {{
      position: absolute;
      border: 2px solid var(--selected);
      box-shadow: 0 0 0 2px rgba(255, 159, 104, 0.16);
      border-radius: 10px;
      pointer-events: none;
    }}
    .scene-board.hide-inspector .node-box,
    .scene-board.hide-inspector .selection-outline {{
      display: none;
    }}
    @media (max-width: 1200px) {{
      .app {{ grid-template-columns: 300px minmax(0, 1fr); }}
      .inspector {{ display: none; }}
    }}
    @media (max-width: 760px) {{
      .app {{ grid-template-columns: 280px minmax(0, 1fr); }}
    }}
  </style>
</head>
<body>
  <div class="app">
    <aside class="sidebar">
      <div class="sidebar-head">
        <div class="eyebrow">Decoded fig-kiwi canvas</div>
        <h1 class="file-title" id="file-title"></h1>
        <div class="sidebar-meta" id="sidebar-meta"></div>
      </div>
      <div class="section-head">
        <h2>Pages</h2>
        <span class="section-icon-button section-icon-button--ghost" aria-hidden="true">+</span>
      </div>
      <div class="page-tabs" id="page-tabs"></div>
      <div class="section-head layers-head">
        <div class="section-head-copy">
          <h2 id="sidebar-section-title">Layers</h2>
          <div class="layers-count" id="sidebar-section-count"></div>
        </div>
        <button class="section-icon-button section-icon-button--utilities" id="sidebar-utilities-toggle" type="button" data-action="toggle-sidebar-utilities" aria-label="Toggle layer tools">
          <span></span>
          <span></span>
          <span></span>
        </button>
      </div>
      <div class="sidebar-utilities" id="sidebar-utilities">
        <div class="layer-tools">
          <input id="search-input" class="search-input" type="search" placeholder="Filter layers by name, type, text, or GUID">
          <div class="tool-row">
            <button class="tool-button" data-action="collapse-all">Collapse</button>
            <button class="tool-button" data-action="expand-selection">Expand selection</button>
            <button class="tool-button" data-action="fit-canvas">Fit canvas</button>
            <button class="tool-button" data-action="download-frame">Download frame</button>
            <button class="tool-button" id="overlay-mode-toggle" data-action="toggle-overlay-mode">Sharp: focus</button>
            <button class="tool-button" id="preview-toggle" data-action="toggle-preview">Preview off</button>
          </div>
        </div>
        <div class="sidebar-switcher" id="sidebar-switcher">
          <button class="sidebar-switch" data-sidebar-tab="layers">Layers</button>
          <button class="sidebar-switch" data-sidebar-tab="components">Components</button>
          <button class="sidebar-switch" data-sidebar-tab="fonts">Fonts</button>
        </div>
      </div>
      <div class="sidebar-panel" id="sidebar-panel"></div>
    </aside>
    <main class="workspace">
      <div class="viewport" id="viewport">
        <div class="scene-stage" id="scene-stage"></div>
      </div>
    </main>
    <aside class="inspector">
      <div class="inspector-head">
        <div class="inspector-tabs">
          <button class="inspector-tab">Design</button>
          <button class="inspector-tab is-active">Inspect</button>
          <button class="inspector-tab" disabled>Export</button>
        </div>
        <div>
          <div class="inspector-kicker">Page</div>
          <div class="inspector-page-row">
            <div class="inspector-page-copy">
              <div class="inspector-page-title" id="page-title"></div>
              <div class="inspector-page-meta" id="page-meta"></div>
            </div>
          </div>
        </div>
        <div class="zoom-controls">
          <button class="tool-button" data-zoom="out">-</button>
          <span class="zoom-value" id="zoom-value"></span>
          <button class="tool-button" data-zoom="in">+</button>
          <button class="tool-button" data-zoom="fit">Fit</button>
        </div>
      </div>
      <div class="inspector-scroll">
        <div class="inspector-selection">
          <div class="inspector-kicker">Selection</div>
          <div class="inspector-selection-row">
            <span class="layer-icon inspector-selection-icon" id="inspector-selection-icon" aria-hidden="true"></span>
            <div class="inspector-selection-copy">
              <div class="inspector-selection-name" id="inspector-selection-name"></div>
              <div class="inspector-selection-meta" id="inspector-selection-meta"></div>
            </div>
          </div>
          <div class="inspector-note" id="font-meta"></div>
        </div>
        <div class="inspector-body" id="inspector-body"></div>
      </div>
    </aside>
  </div>
  <script>
    window.VIEWER_DATA = __PAYLOAD__;
  </script>
  <script>
    const data = window.VIEWER_DATA;
    const nodes = data.nodes || [];
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const pageById = new Map((data.pages || []).map((page) => [page.id, page]));
    const childrenById = new Map();
    const pageNodeIds = new Map();
    const depthCache = new Map();
    const orderPathCache = new Map();
    const overridePathCache = new Map();
    const instanceDataCache = new Map();
    const componentPropDefById = new Map();
    const componentPropCanonicalCache = new Map();
    const symbolDefaultComponentPropsCache = new Map();
    const symbolVariantTextCache = new Map();
    const componentBrowserEntries = [];
    const componentBrowserInfoById = new Map();
    const fontCatalog = [];
    const fontAvailabilityCache = new Map();
    const GENERIC_FONT_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'cursive', 'fantasy']);
    const fontFamilyStacks = data.fontStacks || {};
    const embeddedFontFamilyNames = Array.isArray(data.embeddedFontFamilies) ? data.embeddedFontFamilies : [];
    const installedFontFamilyNames = Array.isArray(data.installedFontFamilies) ? data.installedFontFamilies : [];
    const normalizedEmbeddedFontFamilies = new Set(embeddedFontFamilyNames.map((family) => normalizeFontFamilyName(family)).filter(Boolean));
    const normalizedInstalledFontFamilies = new Set(installedFontFamilyNames.map((family) => normalizeFontFamilyName(family)).filter(Boolean));
    const FULL_PAGE_PAINT_NODE_LIMIT = 1200;
    const INSTANCE_EXPANSION_DEPTH_LIMIT = 5;
    const INSTANCE_EXPANSION_NODE_LIMIT = 2800;

    for (const node of nodes) {
      const parentId = node.parentId || '__root__';
      if (!childrenById.has(parentId)) {
        childrenById.set(parentId, []);
      }
      childrenById.get(parentId).push(node.id);
      if (node.pageId) {
        if (!pageNodeIds.has(node.pageId)) {
          pageNodeIds.set(node.pageId, []);
        }
        pageNodeIds.get(node.pageId).push(node.id);
      }
      for (const def of node.componentPropDefs || []) {
        if (def?.id) {
          componentPropDefById.set(def.id, def);
        }
      }
    }

    for (const ids of childrenById.values()) {
      ids.sort((left, right) => {
        const a = nodeById.get(left);
        const b = nodeById.get(right);
        return compareNodeTreeOrder(a, b);
      });
    }

    const state = {
      pageId: data.pages?.[0]?.id || null,
      selectedId: (() => {
        const firstPage = data.pages?.[0] || null;
        const firstRootId = firstPage?.topLevelIds?.[0] || firstPage?.id || nodes[0]?.id || null;
        const firstChildId = firstRootId ? (childrenById.get(firstRootId) || [])[0] : null;
        return firstChildId || firstRootId;
      })(),
      expanded: new Set(),
      componentExpanded: new Set(),
      query: '',
      sidebarUtilitiesOpen: false,
      showPreview: false,
      hoveredId: null,
      overlayMode: 'frame',
      sidebarTab: 'layers',
      pendingCenterNodeId: null,
      pendingScrollNodeId: null,
      visibleTreeIds: [],
      viewport: {
        pageId: null,
        fitTargetKey: null,
        scale: 1,
        fitScale: 1,
        panX: 0,
        panY: 0,
      },
      dragging: null,
    };

    const el = {
      fileTitle: document.getElementById('file-title'),
      sidebarMeta: document.getElementById('sidebar-meta'),
      pageTabs: document.getElementById('page-tabs'),
      sidebarSwitcher: document.getElementById('sidebar-switcher'),
      sidebarUtilities: document.getElementById('sidebar-utilities'),
      sidebarUtilitiesToggle: document.getElementById('sidebar-utilities-toggle'),
      searchInput: document.getElementById('search-input'),
      sidebarSectionTitle: document.getElementById('sidebar-section-title'),
      sidebarSectionCount: document.getElementById('sidebar-section-count'),
      sidebarPanel: document.getElementById('sidebar-panel'),
      pageTitle: document.getElementById('page-title'),
      pageMeta: document.getElementById('page-meta'),
      zoomValue: document.getElementById('zoom-value'),
      inspectorSelectionIcon: document.getElementById('inspector-selection-icon'),
      inspectorSelectionName: document.getElementById('inspector-selection-name'),
      inspectorSelectionMeta: document.getElementById('inspector-selection-meta'),
      inspectorBody: document.getElementById('inspector-body'),
      fontMeta: document.getElementById('font-meta'),
      viewport: document.getElementById('viewport'),
      sceneStage: document.getElementById('scene-stage'),
      overlayModeToggle: document.getElementById('overlay-mode-toggle'),
      previewToggle: document.getElementById('preview-toggle'),
    };

    function fmt(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : '-';
    }

    function shortType(value) {
      return value ? value.replace(/_/g, ' ') : 'UNKNOWN';
    }

    function symbolChildIds(nodeId) {
      return (childrenById.get(nodeId) || []).filter((childId) => nodeById.get(childId)?.type === 'SYMBOL');
    }

    function isComponentSetNode(node) {
      return !!(
        node &&
        node.type === 'FRAME' &&
        (node.componentPropDefs || []).length &&
        symbolChildIds(node.id).length
      );
    }

    function isVariantNode(node) {
      return !!(
        node &&
        node.type === 'SYMBOL' &&
        isComponentSetNode(node.parentId ? nodeById.get(node.parentId) : null)
      );
    }

    function isShapeNode(node) {
      return !!node && ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE', 'RECTANGLE', 'ROUNDED_RECTANGLE'].includes(node.type);
    }

    function nodeKind(node) {
      if (!node) {
        return 'LAYER';
      }
      if (isComponentSetNode(node)) {
        return 'COMPONENT SET';
      }
      if (isVariantNode(node)) {
        return 'VARIANT';
      }
      if (node.type === 'SYMBOL') {
        return 'COMPONENT';
      }
      if (node.type === 'INSTANCE') {
        return 'INSTANCE';
      }
      if (node.type === 'TEXT') {
        return 'TEXT';
      }
      if (node.type === 'GROUP') {
        return 'GROUP';
      }
      if (node.type === 'FRAME') {
        return 'FRAME';
      }
      if (isShapeNode(node)) {
        return 'SHAPE';
      }
      return shortType(node.type);
    }

    function layerGlyph(node) {
      const glyphs = {
        'COMPONENT SET': 'CS',
        VARIANT: 'VR',
        COMPONENT: 'CP',
        INSTANCE: 'IN',
        FRAME: 'FR',
        GROUP: 'GR',
        TEXT: 'TX',
        SHAPE: 'SH',
        IMAGE: 'IM',
      };
      return glyphs[nodeKind(node)] || 'LY';
    }

    function layerIconClass(node) {
      const iconMap = {
        'COMPONENT SET': 'layer-icon--component-set',
        VARIANT: 'layer-icon--component',
        COMPONENT: 'layer-icon--component',
        INSTANCE: 'layer-icon--instance',
        FRAME: 'layer-icon--frame',
        GROUP: 'layer-icon--group',
        TEXT: 'layer-icon--text',
        SHAPE: 'layer-icon--shape',
        IMAGE: 'layer-icon--image',
      };
      const kind = nodeKind(node);
      if ((kind === 'FRAME' || kind === 'SHAPE') && Array.isArray(childrenById.get(node?.id)) && childrenById.get(node.id).length) {
        return 'layer-icon--section';
      }
      return iconMap[kind] || 'layer-icon--shape';
    }

    function escapeHtml(value) {
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function currentPage() {
      return pageById.get(state.pageId) || data.pages?.[0] || null;
    }

    function selectedNode() {
      return nodeById.get(state.selectedId) || null;
    }

    function hoveredNode() {
      return nodeById.get(state.hoveredId) || null;
    }

    function nodeArea(node) {
      return Math.max((node.width || 0) * (node.height || 0), 0);
    }

    function nodeDepth(nodeId) {
      if (depthCache.has(nodeId)) {
        return depthCache.get(nodeId);
      }
      const node = nodeById.get(nodeId);
      if (!node || !node.parentId || node.parentId === node.pageId) {
        depthCache.set(nodeId, 0);
        return 0;
      }
      const value = nodeDepth(node.parentId) + 1;
      depthCache.set(nodeId, value);
      return value;
    }

    function comparePositionValue(left, right) {
      if (left && right && left !== right) {
        return left < right ? -1 : 1;
      }
      if (left && !right) {
        return -1;
      }
      if (!left && right) {
        return 1;
      }
      return 0;
    }

    function nodeOrderPath(nodeId) {
      if (orderPathCache.has(nodeId)) {
        return orderPathCache.get(nodeId);
      }
      const node = nodeById.get(nodeId);
      if (!node) {
        return [];
      }
      const prefix = node.parentId && node.parentId !== node.pageId
        ? nodeOrderPath(node.parentId)
        : [];
      const segment = node.parentPosition || `idx:${String(node.index ?? 0).padStart(8, '0')}`;
      const path = prefix.concat(segment);
      orderPathCache.set(nodeId, path);
      return path;
    }

    function orderPathForNode(node) {
      if (!node) {
        return [];
      }
      if (Array.isArray(node.virtualOrderPath)) {
        return node.virtualOrderPath;
      }
      return nodeOrderPath(node.id);
    }

    function guidPathKey(path) {
      return Array.isArray(path) && path.length ? path.join('/') : '';
    }

    function hasComponentPropValue(value) {
      return !!(
        value &&
        (
          typeof value.boolValue === 'boolean' ||
          typeof value.symbolId === 'string' ||
          typeof value.text === 'string' ||
          typeof value.numberValue === 'number'
        )
      );
    }

    function componentPropValueText(value) {
      return typeof value?.text === 'string' ? value.text : null;
    }

    function componentPropValueBoolean(value) {
      return typeof value?.boolValue === 'boolean' ? value.boolValue : null;
    }

    function componentPropValueSymbolId(value) {
      return typeof value?.symbolId === 'string' ? value.symbolId : null;
    }

    function componentPropComparableValue(value) {
      if (typeof value?.text === 'string' && value.text.length) {
        return value.text;
      }
      if (typeof value?.boolValue === 'boolean') {
        return value.boolValue ? 'True' : 'False';
      }
      if (typeof value?.numberValue === 'number' && Number.isFinite(value.numberValue)) {
        return String(value.numberValue);
      }
      return null;
    }

    function canonicalComponentPropId(defId) {
      if (!defId) {
        return '';
      }
      if (componentPropCanonicalCache.has(defId)) {
        return componentPropCanonicalCache.get(defId);
      }
      const seen = [];
      let cursor = defId;
      while (cursor) {
        seen.push(cursor);
        const def = componentPropDefById.get(cursor);
        if (!def?.parentPropDefId || seen.includes(def.parentPropDefId)) {
          break;
        }
        cursor = def.parentPropDefId;
      }
      const canonical = cursor || defId;
      for (const id of seen) {
        componentPropCanonicalCache.set(id, canonical);
      }
      return canonical;
    }

    function mergeComponentPropEntries(baseState, entries, valueKey = 'value', idKey = 'defId') {
      const next = new Map(baseState || []);
      for (const entry of entries || []) {
        const rawId = entry?.[idKey];
        const canonicalId = canonicalComponentPropId(rawId);
        const value = entry?.[valueKey] || null;
        if (!canonicalId || !hasComponentPropValue(value)) {
          continue;
        }
        next.set(canonicalId, value);
      }
      return next;
    }

    function defaultComponentPropsForSymbolId(symbolId) {
      if (!symbolId) {
        return new Map();
      }
      if (symbolDefaultComponentPropsCache.has(symbolId)) {
        return symbolDefaultComponentPropsCache.get(symbolId);
      }
      const symbol = nodeById.get(symbolId);
      let state = new Map();
      if (symbol) {
        const parent = symbol.parentId ? nodeById.get(symbol.parentId) : null;
        if (parent?.componentPropDefs?.length) {
          state = mergeComponentPropEntries(state, parent.componentPropDefs, 'defaultValue', 'id');
        }
        if (symbol.componentPropDefs?.length) {
          state = mergeComponentPropEntries(state, symbol.componentPropDefs, 'defaultValue', 'id');
        }
        for (const prop of symbol.variantProps || []) {
          const canonicalId = canonicalComponentPropId(prop?.defId);
          if (!canonicalId || typeof prop?.value !== 'string') {
            continue;
          }
          state.set(canonicalId, {
            type: 'STRING',
            boolValue: null,
            symbolId: null,
            text: prop.value,
            numberValue: null,
          });
        }
      }
      symbolDefaultComponentPropsCache.set(symbolId, state);
      return state;
    }

    function componentPropStateForInstanceNode(node, inheritedState = null) {
      let state = node?.symbolId
        ? new Map(defaultComponentPropsForSymbolId(node.symbolId))
        : new Map();
      for (const [key, value] of inheritedState || []) {
        state.set(key, value);
      }
      return mergeComponentPropEntries(state, node?.componentPropAssignments || []);
    }

    function componentVariantLabel(node) {
      const variantSource = node?.type === 'SYMBOL'
        ? node
        : node?.symbolId
          ? nodeById.get(node.symbolId)
          : null;
      const parts = (variantSource?.variantProps || []).map((prop) => {
        const canonicalId = canonicalComponentPropId(prop?.defId);
        const propDef = componentPropDefById.get(canonicalId) || componentPropDefById.get(prop?.defId);
        if (!canonicalId || typeof prop?.value !== 'string') {
          return null;
        }
        return `${propDef?.name || canonicalId}=${prop.value}`;
      }).filter(Boolean);
      return parts.join(', ');
    }

    function symbolVariantTextMap(symbolId) {
      if (!symbolId) {
        return new Map();
      }
      if (symbolVariantTextCache.has(symbolId)) {
        return symbolVariantTextCache.get(symbolId);
      }
      const symbol = nodeById.get(symbolId);
      const next = new Map();
      for (const prop of symbol?.variantProps || []) {
        const canonicalId = canonicalComponentPropId(prop?.defId);
        if (canonicalId && typeof prop?.value === 'string') {
          next.set(canonicalId, prop.value);
        }
      }
      symbolVariantTextCache.set(symbolId, next);
      return next;
    }

    function resolveVariantSymbolId(symbolId, componentProps) {
      const baseSymbol = nodeById.get(symbolId);
      const setNode = baseSymbol?.parentId ? nodeById.get(baseSymbol.parentId) : null;
      if (!baseSymbol || !isComponentSetNode(setNode)) {
        return symbolId;
      }
      const siblingIds = symbolChildIds(setNode.id);
      if (siblingIds.length < 2) {
        return symbolId;
      }

      const targetValues = new Map();
      for (const [propId, value] of componentProps || []) {
        const comparableValue = componentPropComparableValue(value);
        if (typeof comparableValue === 'string' && comparableValue.length) {
          targetValues.set(propId, comparableValue);
        }
      }
      const baseValues = symbolVariantTextMap(symbolId);
      let bestId = symbolId;
      let bestScore = Number.NEGATIVE_INFINITY;

      for (const candidateId of siblingIds) {
        const candidateValues = symbolVariantTextMap(candidateId);
        let score = candidateId === symbolId ? 2 : 0;
        let mismatch = false;
        let matched = 0;
        for (const [propId, candidateValue] of candidateValues.entries()) {
          const targetValue = targetValues.get(propId);
          if (typeof targetValue === 'string' && targetValue.length) {
            if (candidateValue === targetValue) {
              score += 12;
              matched += 1;
            } else {
              mismatch = true;
              score -= 40;
            }
          } else if (candidateValue === baseValues.get(propId)) {
            score += 1;
          }
        }
        if (mismatch && matched === 0) {
          continue;
        }
        if (score > bestScore) {
          bestScore = score;
          bestId = candidateId;
        }
      }
      return bestId;
    }

    function buildComponentBrowserEntries() {
      componentBrowserEntries.length = 0;
      componentBrowserInfoById.clear();

      const componentSetIds = nodes
        .filter((node) => isComponentSetNode(node))
        .map((node) => node.id)
        .sort((left, right) => compareNodeTreeOrder(nodeById.get(left), nodeById.get(right)));

      for (const setId of componentSetIds) {
        const setNode = nodeById.get(setId);
        const variantIds = symbolChildIds(setId).sort((left, right) => compareNodeTreeOrder(nodeById.get(left), nodeById.get(right)));
        const propNames = (setNode.componentPropDefs || []).map((prop) => prop?.name).filter(Boolean);
        const pageName = pageById.get(setNode.pageId)?.name || 'Unpaged';
        const info = {
          id: setId,
          kind: 'set',
          nodeId: setId,
          name: setNode.name,
          pageId: setNode.pageId,
          pageName,
          variantIds,
          propNames,
          searchText: [
            setNode.name,
            pageName,
            propNames.join(' '),
            ...variantIds.map((variantId) => {
              const variantNode = nodeById.get(variantId);
              return `${variantNode?.name || ''} ${componentVariantLabel(variantNode)}`;
            }),
          ].join(' ').toLowerCase(),
        };
        componentBrowserEntries.push(info);
        componentBrowserInfoById.set(setId, info);
        for (const variantId of variantIds) {
          componentBrowserInfoById.set(variantId, {
            id: variantId,
            kind: 'variant',
            nodeId: variantId,
            parentSetId: setId,
            pageId: setNode.pageId,
          });
        }
      }

      const standaloneIds = nodes
        .filter((node) => node.type === 'SYMBOL' && !isComponentSetNode(node.parentId ? nodeById.get(node.parentId) : null))
        .map((node) => node.id)
        .sort((left, right) => compareNodeTreeOrder(nodeById.get(left), nodeById.get(right)));

      for (const symbolId of standaloneIds) {
        const symbol = nodeById.get(symbolId);
        const pageName = pageById.get(symbol.pageId)?.name || 'Unpaged';
        const info = {
          id: symbolId,
          kind: 'standalone',
          nodeId: symbolId,
          name: symbol.name,
          pageId: symbol.pageId,
          pageName,
          variantIds: [],
          propNames: [],
          searchText: [symbol.name, pageName, componentVariantLabel(symbol)].join(' ').toLowerCase(),
        };
        componentBrowserEntries.push(info);
        componentBrowserInfoById.set(symbolId, info);
      }
    }

    function buildFontCatalog() {
      const families = new Map();
      for (const node of nodes) {
        if (node.type !== 'TEXT' || !node.fontFamily) {
          continue;
        }
        if (!families.has(node.fontFamily)) {
          families.set(node.fontFamily, {
            family: node.fontFamily,
            styles: new Set(),
            count: 0,
            sampleNodeIds: [],
          });
        }
        const entry = families.get(node.fontFamily);
        entry.count += 1;
        if (node.fontStyle) {
          entry.styles.add(node.fontStyle);
        }
        if (entry.sampleNodeIds.length < 8) {
          entry.sampleNodeIds.push(node.id);
        }
      }
      fontCatalog.splice(0, fontCatalog.length, ...Array.from(families.values())
        .sort((left, right) => (right.count - left.count) || left.family.localeCompare(right.family)));
    }

    function primaryFontFamily(family) {
      return String(family || '')
        .split(',')[0]
        .trim()
        .replace(/^['"]|['"]$/g, '');
    }

    function normalizeFontFamilyName(family) {
      return primaryFontFamily(family)
        .toLowerCase()
        .replace(/[\u2018\u2019\u201c\u201d]/g, '')
        .replace(/\\s+/g, ' ')
        .trim();
    }

    function cssFontFamilyToken(token) {
      const value = String(token || '').trim();
      if (!value) {
        return '';
      }
      if (GENERIC_FONT_FAMILIES.has(value.toLowerCase())) {
        return value;
      }
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        return value;
      }
      return /[^a-zA-Z0-9_-]/.test(value)
        ? JSON.stringify(value)
        : value;
    }

    function fontFamilyCssValue(family) {
      const primary = primaryFontFamily(family);
      if (!primary) {
        return 'inherit';
      }
      const stack = Array.isArray(fontFamilyStacks[primary]) && fontFamilyStacks[primary].length
        ? fontFamilyStacks[primary]
        : [primary, 'Helvetica Neue', 'Arial', 'sans-serif'];
      const deduped = [];
      const seen = new Set();
      for (const token of stack) {
        const key = String(token || '').trim().toLowerCase();
        if (!key || seen.has(key)) {
          continue;
        }
        seen.add(key);
        deduped.push(cssFontFamilyToken(token));
      }
      return deduped.length ? deduped.join(', ') : 'inherit';
    }

    function hasFallbackFontStack(family) {
      const primary = primaryFontFamily(family);
      const stack = primary ? fontFamilyStacks[primary] : null;
      return Array.isArray(stack) && stack.length > 1;
    }

    function systemFontAliasMatch(primary) {
      const normalized = normalizeFontFamilyName(primary);
      if (!normalized) {
        return false;
      }
      if (normalizedInstalledFontFamilies.has(normalized)) {
        return true;
      }
      if (normalized.startsWith('sf pro') || normalized.startsWith('sf ui')) {
        for (const installed of normalizedInstalledFontFamilies) {
          if (installed.startsWith('.sf') || installed.startsWith('sf ')) {
            return true;
          }
        }
      }
      return false;
    }

    function fontAvailability(family) {
      const primary = primaryFontFamily(family);
      if (!primary) {
        return { installed: null, label: 'Unknown', source: 'none' };
      }
      if (fontAvailabilityCache.has(primary)) {
        return fontAvailabilityCache.get(primary);
      }
      if (GENERIC_FONT_FAMILIES.has(primary.toLowerCase())) {
        const generic = { installed: true, label: 'Generic', source: 'generic' };
        fontAvailabilityCache.set(primary, generic);
        return generic;
      }
      if (normalizedEmbeddedFontFamilies.has(normalizeFontFamilyName(primary))) {
        const bundled = { installed: true, label: 'Bundled', source: 'embedded' };
        fontAvailabilityCache.set(primary, bundled);
        return bundled;
      }

      const hasSystemFontCatalog = normalizedInstalledFontFamilies.size > 0;
      const systemInstalled = systemFontAliasMatch(primary);
      let installed = systemInstalled ? true : null;
      let source = systemInstalled ? 'system' : 'browser';
      try {
        const canvas = fontAvailability.canvas || document.createElement('canvas');
        fontAvailability.canvas = canvas;
        const context = canvas.getContext('2d');
        const sample = 'mmmmmmmmmwwwww11111@@##';
        const fallbacks = ['monospace', 'sans-serif', 'serif'];
        const baseWidths = new Map();
        for (const fallback of fallbacks) {
          context.font = `72px ${fallback}`;
          baseWidths.set(fallback, context.measureText(sample).width);
        }
        installed = false;
        for (const fallback of fallbacks) {
          context.font = `72px "${primary}", ${fallback}`;
          if (Math.abs(context.measureText(sample).width - baseWidths.get(fallback)) > 0.1) {
            installed = true;
            break;
          }
        }
        const fontApiResult = typeof document.fonts?.check === 'function'
          ? document.fonts.check(`16px "${primary}"`)
          : null;
        if (fontApiResult === true) {
          installed = true;
          if (!systemInstalled) {
            source = 'browser';
          }
        } else if (fontApiResult === false && installed === null) {
          installed = false;
        }
      } catch (error) {
        if (!systemInstalled) {
          installed = null;
        }
      }

      const result = {
        installed,
        label: systemInstalled
          ? 'Installed'
          : installed === true
            ? (hasSystemFontCatalog ? 'Likely installed' : 'Installed')
            : installed === false
              ? 'Missing'
              : 'Unknown',
        source,
      };
      fontAvailabilityCache.set(primary, result);
      return result;
    }

    function selectedTextNode() {
      if (selectedNode()?.type === 'TEXT') {
        return selectedNode();
      }
      if (hoveredNode()?.type === 'TEXT') {
        return hoveredNode();
      }
      return null;
    }

    function overridePathForMasterNode(nodeId, masterRootId, includeRoot = true) {
      const cacheKey = `${masterRootId}:${includeRoot ? 1 : 0}:${nodeId}`;
      if (overridePathCache.has(cacheKey)) {
        return overridePathCache.get(cacheKey);
      }
      const path = [];
      let cursor = nodeById.get(nodeId);
      while (cursor) {
        const isRoot = cursor.id === masterRootId;
        if (cursor.overrideKey && (
          cursor.id === nodeId ||
          cursor.type === 'INSTANCE' ||
          (isRoot && includeRoot && nodeId === masterRootId)
        )) {
          path.unshift(cursor.overrideKey);
        }
        if (isRoot) {
          break;
        }
        cursor = cursor.parentId ? nodeById.get(cursor.parentId) : null;
      }
      overridePathCache.set(cacheKey, path);
      return path;
    }

    function compareNodeTreeOrder(left, right) {
      if (!left || !right) {
        return 0;
      }
      const leftPath = orderPathForNode(left);
      const rightPath = orderPathForNode(right);
      const length = Math.min(leftPath.length, rightPath.length);
      for (let index = 0; index < length; index += 1) {
        const value = comparePositionValue(leftPath[index], rightPath[index]);
        if (value) {
          return value;
        }
      }
      return (
        (leftPath.length - rightPath.length) ||
        ((left.index ?? 0) - (right.index ?? 0)) ||
        ((left.y ?? 0) - (right.y ?? 0)) ||
        ((left.x ?? 0) - (right.x ?? 0))
      );
    }

    function pageBounds(page) {
      if (data.preview?.pageId === page?.id && data.preview?.bounds) {
        return {
          x: data.preview.bounds.x || 0,
          y: data.preview.bounds.y || 0,
          w: data.preview.bounds.width || 1,
          h: data.preview.bounds.height || 1,
        };
      }
      if (page?.bounds) {
        return {
          x: page.bounds.x || 0,
          y: page.bounds.y || 0,
          w: page.bounds.w || 1,
          h: page.bounds.h || 1,
        };
      }
      return { x: 0, y: 0, w: 1440, h: 900 };
    }

    function sceneOffsetX(value, bounds) {
      return roundMetric((value || 0) - (bounds?.x || 0));
    }

    function sceneOffsetY(value, bounds) {
      return roundMetric((value || 0) - (bounds?.y || 0));
    }

    function rectInSceneSpace(rect, bounds) {
      if (!rect) {
        return null;
      }
      return {
        ...rect,
        x: sceneOffsetX(rect.x || 0, bounds),
        y: sceneOffsetY(rect.y || 0, bounds),
      };
    }

    function fitBoundsInSceneSpace(rect, bounds) {
      if (!rect) {
        return null;
      }
      return {
        x: sceneOffsetX(rect.x || 0, bounds),
        y: sceneOffsetY(rect.y || 0, bounds),
        w: Math.max(rect.w || rect.width || 1, 1),
        h: Math.max(rect.h || rect.height || 1, 1),
      };
    }

    function seedExpanded(pageId) {
      if (!pageId) {
        return;
      }
      state.expanded.add(pageId);
      const page = pageById.get(pageId);
      for (const nodeId of page?.topLevelIds || []) {
        state.expanded.add(nodeId);
      }
    }

    function selectionTrail(nodeId) {
      const trail = new Set();
      let cursor = nodeById.get(nodeId);
      while (cursor) {
        trail.add(cursor.id);
        if (!cursor.parentId) {
          break;
        }
        cursor = nodeById.get(cursor.parentId);
      }
      return trail;
    }

    function expandSelectionTrail(nodeId) {
      for (const id of selectionTrail(nodeId)) {
        state.expanded.add(id);
      }
    }

    function topLevelRootId(nodeId, pageId) {
      if (!nodeId) {
        return null;
      }
      let cursor = nodeById.get(nodeId);
      let fallback = cursor?.id || null;
      while (cursor && cursor.parentId && cursor.parentId !== pageId) {
        fallback = cursor.id;
        cursor = nodeById.get(cursor.parentId);
      }
      return cursor?.id || fallback;
    }

    buildComponentBrowserEntries();
    buildFontCatalog();
    for (const entry of componentBrowserEntries) {
      if (entry.kind === 'set' && entry.variantIds.length <= 6) {
        state.componentExpanded.add(entry.id);
      }
    }

    seedExpanded(state.pageId);
    expandSelectionTrail(state.selectedId);
    state.pendingScrollNodeId = state.selectedId;

    function filterNode(node, query) {
      if (!query) {
        return true;
      }
      const haystack = [
        node.name,
        node.type,
        nodeKind(node),
        node.id,
        node.text,
        componentVariantLabel(node),
        node.fontFamily,
        node.fontStyle,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    }

    function buildMatchCache(page) {
      const cache = new Map();
      const query = state.query.trim().toLowerCase();
      const visit = (nodeId) => {
        if (cache.has(nodeId)) {
          return cache.get(nodeId);
        }
        const node = nodeById.get(nodeId);
        if (!node) {
          cache.set(nodeId, false);
          return false;
        }
        const selfMatch = filterNode(node, query);
        const childMatch = (childrenById.get(nodeId) || []).some(visit);
        const result = !query || selfMatch || childMatch;
        cache.set(nodeId, result);
        return result;
      };
      for (const rootId of childrenById.get(page.id) || []) {
        visit(rootId);
      }
      return cache;
    }

    function renderSidebar() {
      el.fileTitle.textContent = data.meta?.file_name || data.sourceFile;
      const meta = [
        `${fmt(data.stats.pageCount)} pages`,
        `${fmt(data.stats.nodeCount)} nodes`,
        `${fmt(Object.keys(data.imageMap || {}).length)} images`,
      ];
      el.sidebarMeta.innerHTML = meta.map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join('');
      el.sidebarUtilities.classList.toggle('is-open', state.sidebarUtilitiesOpen);
      el.sidebarUtilitiesToggle.classList.toggle('is-active', state.sidebarUtilitiesOpen);
      el.sidebarUtilitiesToggle.setAttribute('aria-expanded', state.sidebarUtilitiesOpen ? 'true' : 'false');
      el.pageTabs.innerHTML = (data.pages || []).map((page) => `
        <button class="page-button ${state.pageId === page.id ? 'is-active' : ''}" data-page-id="${escapeHtml(page.id)}">
          <strong>${escapeHtml(page.name)}</strong>
          <span>${fmt(page.nodeCount)} nodes | ${fmt(page.topLevelIds.length)} roots</span>
        </button>
      `).join('');
      el.sidebarSwitcher.innerHTML = ['layers', 'components', 'fonts'].map((tab) => `
        <button class="sidebar-switch ${state.sidebarTab === tab ? 'is-active' : ''}" data-sidebar-tab="${tab}">${tab[0].toUpperCase()}${tab.slice(1)}</button>
      `).join('');
      el.searchInput.placeholder = state.sidebarTab === 'components'
        ? 'Search components, variants, and properties'
        : state.sidebarTab === 'fonts'
          ? 'Search font families or styles'
          : 'Filter layers by name, kind, font, text, or GUID';
      el.overlayModeToggle.classList.toggle('is-active', state.overlayMode === 'frame');
      el.overlayModeToggle.textContent = state.overlayMode === 'frame' ? 'Sharp: frame' : 'Sharp: focus';
      el.previewToggle.classList.toggle('is-active', !state.showPreview);
      el.previewToggle.textContent = state.showPreview ? 'Preview guide' : 'Paint only';
    }

    function layerSnippet(node) {
      if (node.text) {
        return node.text.slice(0, 28);
      }
      if (node.type === 'TEXT' && node.fontFamily) {
        return `${primaryFontFamily(node.fontFamily)} ${node.fontStyle || ''}`.trim();
      }
      return componentVariantLabel(node) || '';
    }

    function formatMetric(value) {
      return typeof value === 'number' && Number.isFinite(value)
        ? `${roundMetric(value)}`
        : '–';
    }

    function formatPercent(value) {
      return typeof value === 'number' && Number.isFinite(value)
        ? `${Math.round(value * 100)}%`
        : '–';
    }

    function formatDegrees(value) {
      return typeof value === 'number' && Number.isFinite(value)
        ? `${roundMetric(value)}°`
        : '0°';
    }

    function formatColorToken(value) {
      if (!value) {
        return 'Mixed';
      }
      return String(value)
        .replace(/^rgba?\\(/i, '')
        .replace(/\\)$/g, '')
        .replace(/\\s+/g, ' ');
    }

    function fieldMarkup(label, value) {
      return `
        <div class="inspector-field">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
        </div>
      `;
    }

    function rowMarkup(label, value, note = '') {
      return `
        <div class="inspector-item">
          <div class="inspector-row">
            <div class="inspector-row-label">${escapeHtml(label)}</div>
            <div class="inspector-row-value">${escapeHtml(value)}</div>
          </div>
          ${note ? `<div class="inspector-row-note">${escapeHtml(note)}</div>` : ''}
        </div>
      `;
    }

    function colorRowMarkup(label, color, value, note = '') {
      return `
        <div class="inspector-item">
          <div class="inspector-row">
            <div class="inspector-row-label">${escapeHtml(label)}</div>
            <div class="inspector-row-value inspector-color-value">
              <span class="inspector-swatch" style="background:${escapeHtml(color || 'transparent')}"></span>
              <span>${escapeHtml(value)}</span>
            </div>
          </div>
          ${note ? `<div class="inspector-row-note">${escapeHtml(note)}</div>` : ''}
        </div>
      `;
    }

    function normalizePaintList(paints) {
      return (paints || []).filter((paint) => paint && paint.visible !== false);
    }

    function paintKindLabel(paint) {
      if (!paint) {
        return 'Paint';
      }
      if (paint.type === 'SOLID') {
        return 'Solid';
      }
      if (paint.type === 'GRADIENT_LINEAR') {
        return 'Linear gradient';
      }
      if (paint.type === 'GRADIENT_RADIAL') {
        return 'Radial gradient';
      }
      if (paint.type === 'IMAGE') {
        return 'Image';
      }
      return shortType(paint.type);
    }

    function effectKindLabel(effect) {
      if (!effect) {
        return 'Effect';
      }
      return shortType(effect.type);
    }

    function inspectorSectionMarkup(title, content) {
      if (!content) {
        return '';
      }
      return `
        <section class="inspector-section">
          <h3>${escapeHtml(title)}</h3>
          ${content}
        </section>
      `;
    }

    function renderInspector() {
      const page = currentPage();
      const selected = selectedNode();
      const hovered = hoveredNode();
      const bounds = page ? pageBounds(page) : null;
      const selectionTarget = selected || hovered || null;
      const selectionVariant = componentVariantLabel(selectionTarget);
      const selectionChildren = selectionTarget ? (childrenById.get(selectionTarget.id) || []).length : 0;
      const visibleRect = selectionTarget && selectionTarget.pageId === page?.id
        ? rectInSceneSpace(visibleRectForNode(selectionTarget), bounds)
        : null;

      if (!selectionTarget) {
        el.inspectorSelectionIcon.className = 'layer-icon inspector-selection-icon layer-icon--shape';
        el.inspectorSelectionName.textContent = 'No selection';
        el.inspectorSelectionMeta.textContent = 'Select a layer in the canvas or layer list.';
        el.fontMeta.textContent = 'Font details appear when a text layer is selected.';
        el.inspectorBody.innerHTML = '<div class="inspector-empty">Selection details, geometry, fills, strokes, effects, and typography appear here.</div>';
        return;
      }

      el.inspectorSelectionIcon.className = `layer-icon inspector-selection-icon ${layerIconClass(selectionTarget)}`;
      el.inspectorSelectionName.textContent = selectionTarget.name || 'Untitled layer';
      el.inspectorSelectionMeta.textContent = [
        nodeKind(selectionTarget),
        selectionVariant || '',
        selectionChildren ? `${selectionChildren} child${selectionChildren === 1 ? '' : 'ren'}` : '',
      ].filter(Boolean).join(' · ');

      const geometry = inspectorSectionMarkup('Layout', `
        <div class="inspector-grid">
          ${fieldMarkup('X', formatMetric(selectionTarget.x))}
          ${fieldMarkup('Y', formatMetric(selectionTarget.y))}
          ${fieldMarkup('W', formatMetric(selectionTarget.width))}
          ${fieldMarkup('H', formatMetric(selectionTarget.height))}
        </div>
        <div class="inspector-grid inspector-grid--triple">
          ${fieldMarkup('Opacity', formatPercent(selectionTarget.opacity ?? 1))}
          ${fieldMarkup('Rotation', formatDegrees(selectionTarget.rotation || 0))}
          ${fieldMarkup('Radius', typeof selectionTarget.cornerRadius === 'number' && Number.isFinite(selectionTarget.cornerRadius) ? formatMetric(selectionTarget.cornerRadius) : (() => {
            const radii = selectionTarget.cornerRadii || {};
            const values = [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].filter((value) => typeof value === 'number' && Number.isFinite(value));
            return values.length ? formatMetric(values[0]) : '–';
          })())}
        </div>
        ${visibleRect ? `<div class="inspector-note">Canvas bounds ${escapeHtml(`${formatMetric(visibleRect.x)}, ${formatMetric(visibleRect.y)} · ${formatMetric(visibleRect.width)} × ${formatMetric(visibleRect.height)}`)}</div>` : ''}
      `);

      const fills = normalizePaintList(selectionTarget.fills || []);
      const fillsSection = inspectorSectionMarkup('Fill', fills.length
        ? `<div class="inspector-stack">${fills.map((paint, index) => {
            const color = paintDisplayColor(paint, 'rgba(255, 255, 255, 1)');
            const noteParts = [];
            if (typeof paint.opacity === 'number' && paint.opacity < 1) {
              noteParts.push(`Opacity ${Math.round(paint.opacity * 100)}%`);
            }
            if (paint.blendMode && paint.blendMode !== 'NORMAL') {
              noteParts.push(shortType(paint.blendMode));
            }
            if (paint.type === 'IMAGE') {
              noteParts.push(paint.imageScaleMode || 'FILL');
            }
            return colorRowMarkup(
              fills.length > 1 ? `${paintKindLabel(paint)} ${index + 1}` : paintKindLabel(paint),
              color,
              formatColorToken(color),
              noteParts.join(' · ')
            );
          }).join('')}</div>`
        : '<div class="inspector-note">No visible fill on this layer.</div>');

      const strokes = normalizePaintList(selectionTarget.strokes || []);
      const strokesSection = inspectorSectionMarkup('Stroke', strokes.length || selectionTarget.strokeWeight
        ? `<div class="inspector-stack">
            ${rowMarkup('Weight', `${formatMetric(selectionTarget.strokeWeight || 0)} px`, selectionTarget.strokeAlign ? `Align ${selectionTarget.strokeAlign.toLowerCase()}` : '')}
            ${strokes.map((paint, index) => {
              const color = paintDisplayColor(paint, 'rgba(255, 255, 255, 1)');
              return colorRowMarkup(
                strokes.length > 1 ? `${paintKindLabel(paint)} ${index + 1}` : paintKindLabel(paint),
                color,
                formatColorToken(color),
                paint.blendMode && paint.blendMode !== 'NORMAL' ? shortType(paint.blendMode) : ''
              );
            }).join('')}
          </div>`
        : '<div class="inspector-note">No stroke applied.</div>');

      const effects = (selectionTarget.effects || []).filter(Boolean);
      const effectsSection = inspectorSectionMarkup('Effects', effects.length
        ? `<div class="inspector-stack">${effects.map((effect, index) => {
            const effectLabel = effects.length > 1 ? `${effectKindLabel(effect)} ${index + 1}` : effectKindLabel(effect);
            const noteParts = [];
            if (effect.offset && (effect.offset.x || effect.offset.y)) {
              noteParts.push(`Offset ${formatMetric(effect.offset.x || 0)}, ${formatMetric(effect.offset.y || 0)}`);
            }
            if (typeof effect.radius === 'number') {
              noteParts.push(`Blur ${formatMetric(effect.radius)}`);
            }
            if (typeof effect.spread === 'number' && effect.spread !== 0) {
              noteParts.push(`Spread ${formatMetric(effect.spread)}`);
            }
            if (effect.showShadowBehindNode === false) {
              noteParts.push('Inner');
            }
            return colorRowMarkup(
              effectLabel,
              effect.color || 'rgba(255,255,255,0.25)',
              formatColorToken(effect.color || 'rgba(255,255,255,0.25)'),
              noteParts.join(' · ')
            );
          }).join('')}</div>`
        : '<div class="inspector-note">No effects on this layer.</div>');

      const typography = selectionTarget.type === 'TEXT' || selectionTarget.fontFamily
        ? inspectorSectionMarkup('Text', `
            <div class="inspector-grid inspector-grid--triple">
              ${fieldMarkup('Font', primaryFontFamily(selectionTarget.fontFamily) || 'System')}
              ${fieldMarkup('Style', selectionTarget.fontStyle || 'Regular')}
              ${fieldMarkup('Size', typeof selectionTarget.fontSize === 'number' ? `${formatMetric(selectionTarget.fontSize)} px` : '–')}
            </div>
            <div class="inspector-grid inspector-grid--triple">
              ${fieldMarkup('Line', typeof selectionTarget.lineHeight === 'number' ? `${formatMetric(selectionTarget.lineHeight)} ${selectionTarget.lineHeightUnit === 'PERCENT' ? '%' : 'px'}` : 'Auto')}
              ${fieldMarkup('Space', typeof selectionTarget.letterSpacing === 'number' ? `${formatMetric(selectionTarget.letterSpacing)} ${selectionTarget.letterSpacingUnit === 'PERCENT' ? '%' : 'px'}` : '0')}
              ${fieldMarkup('Align', selectionTarget.textAlignHorizontal || selectionTarget.textAlignVertical || 'Auto')}
            </div>
            ${selectionTarget.text ? `<div class="inspector-text-preview" style="font-family:${escapeHtml(fontFamilyCssValue(selectionTarget.fontFamily || 'Inter'))};font-size:${escapeHtml(typeof selectionTarget.fontSize === 'number' ? `${Math.max(selectionTarget.fontSize, 12)}px` : '14px')};">${escapeHtml(selectionTarget.text)}</div>` : '<div class="inspector-note">No text preview available.</div>'}
          `)
        : '';

      const metaBadges = [
        selectionTarget.visible === false ? 'Hidden' : '',
        selectionTarget.locked ? 'Locked' : '',
        selectionTarget.mask ? 'Mask' : '',
        selectionTarget.clipsContent ? 'Clip content' : '',
        selectionVariant ? `Variant ${selectionVariant}` : '',
      ].filter(Boolean);
      const metaSection = inspectorSectionMarkup('Layer', `
        <div class="inspector-stack">
          ${rowMarkup('Type', nodeKind(selectionTarget), selectionTarget.id)}
          ${selectionTarget.parentId ? rowMarkup('Parent', nodeById.get(selectionTarget.parentId)?.name || selectionTarget.parentId) : ''}
          ${metaBadges.length ? `<div class="inspector-badges">${metaBadges.map((label) => `<span class="inspector-badge">${escapeHtml(label)}</span>`).join('')}</div>` : '<div class="inspector-note">Visible, unlocked layer.</div>'}
        </div>
      `);

      el.fontMeta.textContent = selectionTarget.type === 'TEXT' || selectionTarget.fontFamily
        ? `${primaryFontFamily(selectionTarget.fontFamily) || 'System'}${selectionTarget.fontStyle ? ` · ${selectionTarget.fontStyle}` : ''}${typeof selectionTarget.fontSize === 'number' ? ` · ${formatMetric(selectionTarget.fontSize)} px` : ''}`
        : hovered && hovered.id !== selectionTarget.id
          ? `Hovering ${hovered.name}${componentVariantLabel(hovered) ? ` · ${componentVariantLabel(hovered)}` : ''}`
          : 'Select a text layer to inspect typography.';

      el.inspectorBody.innerHTML = `${metaSection}${geometry}${fillsSection}${strokesSection}${effectsSection}${typography}`;
    }

    function renderTreeNode(nodeId, depth, matchCache, selectedTrailIds) {
      const node = nodeById.get(nodeId);
      if (!node || !matchCache.get(nodeId)) {
        return '';
      }
      const childIds = childrenById.get(nodeId) || [];
      const expanded = state.query ? childIds.some((childId) => matchCache.get(childId)) : state.expanded.has(nodeId);
      const childMarkup = expanded ? childIds.map((childId) => renderTreeNode(childId, depth + 1, matchCache, selectedTrailIds)).join('') : '';
      const classes = [
        'layer-row',
        state.selectedId === node.id ? 'is-selected' : '',
        selectedTrailIds.has(node.id) && state.selectedId !== node.id ? 'is-ancestor' : '',
      ].filter(Boolean).join(' ');
      return `
        <div class="layer-item">
          <div class="${classes}" style="--depth:${depth}" data-depth="${depth}" data-node-id="${escapeHtml(node.id)}">
            ${childIds.length
              ? `<button class="layer-toggle" data-toggle-id="${escapeHtml(node.id)}">${expanded ? '&#9662;' : '&#9656;'}</button>`
              : '<span class="layer-spacer"></span>'}
            <span class="layer-icon ${escapeHtml(layerIconClass(node))}" aria-hidden="true"></span>
            <div class="layer-main">
              <div class="layer-name">${escapeHtml(node.name)}</div>
              ${layerSnippet(node)
                ? `<div class="layer-snippet">${escapeHtml(layerSnippet(node))}</div>`
                : ''}
            </div>
            <div class="layer-type">${escapeHtml(nodeKind(node))}</div>
          </div>
          ${childMarkup}
        </div>
      `;
    }

    function flushPendingSidebarScroll() {
      if (!state.pendingScrollNodeId) {
        return;
      }
      const targetRow = el.sidebarPanel.querySelector(`.layer-row[data-node-id="${CSS.escape(state.pendingScrollNodeId)}"]`);
      if (targetRow) {
        targetRow.scrollIntoView({ block: 'center', inline: 'nearest' });
        state.pendingScrollNodeId = null;
      }
    }

    function renderComponents() {
      const query = state.query.trim().toLowerCase();
      const selectedTrailIds = selectionTrail(state.selectedId);
      const sections = [
        {
          label: 'Component Sets',
          entries: componentBrowserEntries.filter((entry) => entry.kind === 'set'),
        },
        {
          label: 'Standalone',
          entries: componentBrowserEntries.filter((entry) => entry.kind === 'standalone'),
        },
      ];
      const parts = [];
      let visibleCount = 0;

      for (const section of sections) {
        const sectionRows = [];
        for (const entry of section.entries) {
          if (query && !entry.searchText.includes(query)) {
            continue;
          }
          visibleCount += 1;
          const node = nodeById.get(entry.nodeId);
          const variants = entry.variantIds || [];
          const expanded = entry.kind === 'set' && (query ? true : state.componentExpanded.has(entry.id));
          const infoSnippet = entry.kind === 'set'
            ? `${entry.pageName} · ${variants.length} variants${entry.propNames.length ? ` · ${entry.propNames.join(', ')}` : ''}`
            : `${entry.pageName}${componentVariantLabel(node) ? ` · ${componentVariantLabel(node)}` : ''}`;
          sectionRows.push(`
            <div class="layer-item">
              <div class="layer-row ${state.selectedId === entry.nodeId ? 'is-selected' : ''}${selectedTrailIds.has(entry.nodeId) && state.selectedId !== entry.nodeId ? ' is-ancestor' : ''}" style="--depth:0" data-depth="0" data-node-id="${escapeHtml(entry.nodeId)}">
                ${entry.kind === 'set'
                  ? `<button class="layer-toggle" data-component-toggle-id="${escapeHtml(entry.id)}">${expanded ? '&#9662;' : '&#9656;'}</button>`
                  : '<span class="layer-spacer"></span>'}
                <span class="layer-icon ${escapeHtml(entry.kind === 'set' ? 'layer-icon--component-set' : 'layer-icon--component')}" aria-hidden="true"></span>
                <div class="layer-main">
                  <div class="layer-name">${escapeHtml(entry.name)}</div>
                  <div class="layer-snippet">${escapeHtml(infoSnippet)}</div>
                </div>
                <div class="layer-type">${escapeHtml(entry.kind === 'set' ? 'COMPONENT SET' : 'COMPONENT')}</div>
              </div>
              ${entry.kind === 'set' && expanded
                ? variants.map((variantId) => {
                    const variant = nodeById.get(variantId);
                    return `
                      <div class="layer-row ${state.selectedId === variantId ? 'is-selected' : ''}${selectedTrailIds.has(variantId) && state.selectedId !== variantId ? ' is-ancestor' : ''}" style="--depth:1" data-depth="1" data-node-id="${escapeHtml(variantId)}">
                        <span class="layer-spacer"></span>
                        <span class="layer-icon ${escapeHtml(layerIconClass(variant))}" aria-hidden="true"></span>
                        <div class="layer-main">
                          <div class="layer-name">${escapeHtml(variant?.name || variantId)}</div>
                          ${componentVariantLabel(variant) ? `<div class="layer-snippet">${escapeHtml(componentVariantLabel(variant))}</div>` : ''}
                        </div>
                        <div class="layer-type">VARIANT</div>
                      </div>
                    `;
                  }).join('')
                : ''}
            </div>
          `);
        }
        if (sectionRows.length) {
          parts.push(`<div class="component-section">${escapeHtml(section.label)}</div>${sectionRows.join('')}`);
        }
      }

      el.sidebarSectionTitle.textContent = 'Components';
      el.sidebarSectionCount.textContent = `${fmt(visibleCount)} visible`;
      el.sidebarPanel.innerHTML = parts.length
        ? parts.join('')
        : '<div class="empty">No components match this search.</div>';
      state.visibleTreeIds = Array.from(el.sidebarPanel.querySelectorAll('.layer-row[data-node-id]')).map((row) => row.dataset.nodeId);
      flushPendingSidebarScroll();
    }

    function renderFonts() {
      const query = state.query.trim().toLowerCase();
      const visibleFonts = fontCatalog.filter((entry) => {
        const styles = Array.from(entry.styles).join(' ');
        return !query || `${entry.family} ${styles}`.toLowerCase().includes(query);
      });
      const selectedText = selectedTextNode();
      const selectedPrimary = selectedText?.fontFamily ? primaryFontFamily(selectedText.fontFamily) : null;
      el.sidebarSectionTitle.textContent = 'Fonts';
      el.sidebarSectionCount.textContent = `${fmt(visibleFonts.length)} families`;
      el.sidebarPanel.innerHTML = visibleFonts.length
        ? visibleFonts.map((entry) => {
          const availability = fontAvailability(entry.family);
          const primary = primaryFontFamily(entry.family);
          const styles = Array.from(entry.styles).sort().join(', ') || 'Regular';
          const sampleNodeId = entry.sampleNodeIds[0] || '';
          return `
              <div class="font-card ${availability.installed === false ? 'is-missing' : ''}${selectedPrimary === primary ? ' is-selected' : ''}" data-font-sample-node-id="${escapeHtml(sampleNodeId)}">
                <div class="font-row">
                  <div class="font-name">${escapeHtml(primary)}</div>
                  <span class="font-status ${availability.installed === true ? 'is-installed' : availability.installed === false ? 'is-missing' : ''}">${escapeHtml(availability.label)}</span>
                </div>
                <div class="font-meta-row">${fmt(entry.count)} text layers · ${escapeHtml(styles)}</div>
                <div class="font-meta-row">${selectedPrimary === primary ? 'Selected text uses this font.' : availability.installed === false ? `Install ${primary} to match Figma text exactly.` : availability.label === 'Likely installed' ? 'Browser resolves this name, but macOS exposes it through a different family alias.' : 'Font is available on this machine.'}</div>
                <div class="font-preview" style="font-family:${escapeHtml(fontFamilyCssValue(entry.family))};">Sphinx of black quartz, judge my vow 123</div>
              </div>
            `;
          }).join('')
        : '<div class="empty">No fonts match this search.</div>';
      state.visibleTreeIds = visibleFonts.map((entry) => entry.sampleNodeIds[0]).filter(Boolean);
    }

    function renderLayers() {
      const page = currentPage();
      if (!page) {
        el.sidebarSectionTitle.textContent = 'Layers';
        el.sidebarSectionCount.textContent = '0 visible';
        el.sidebarPanel.innerHTML = '<div class="empty">No page selected.</div>';
        state.visibleTreeIds = [];
        return;
      }
      const matchCache = buildMatchCache(page);
      const selectedTrailIds = selectionTrail(state.selectedId);
      const roots = childrenById.get(page.id) || [];
      const visibleCount = (pageNodeIds.get(page.id) || []).filter((id) => matchCache.get(id)).length;
      el.sidebarSectionTitle.textContent = 'Layers';
      el.sidebarSectionCount.textContent = `${fmt(visibleCount)} visible`;
      el.sidebarPanel.innerHTML = roots.length
        ? roots.map((nodeId) => renderTreeNode(nodeId, 0, matchCache, selectedTrailIds)).join('')
        : '<div class="empty">No layers on this page.</div>';
      state.visibleTreeIds = Array.from(el.sidebarPanel.querySelectorAll('.layer-row[data-node-id]')).map((row) => row.dataset.nodeId);
      flushPendingSidebarScroll();
    }

    function renderSidebarPanel() {
      if (state.sidebarTab === 'components') {
        renderComponents();
        return;
      }
      if (state.sidebarTab === 'fonts') {
        renderFonts();
        return;
      }
      renderLayers();
    }

    function radiusCss(node) {
      if (node.type === 'ELLIPSE') {
        return '9999px';
      }
      const radii = node.cornerRadii || {};
      if ([radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].some((value) => typeof value === 'number' && value > 0)) {
        return `${radii.topLeft || 0}px ${radii.topRight || 0}px ${radii.bottomRight || 0}px ${radii.bottomLeft || 0}px`;
      }
      if (typeof node.cornerRadius === 'number' && node.cornerRadius > 0) {
        return `${node.cornerRadius}px`;
      }
      return node.type === 'ROUNDED_RECTANGLE' ? '16px' : '10px';
    }

    function hasVectorData(node) {
      return !!((node?.vectorPaths || []).length || (node?.strokeVectorPaths || []).length);
    }

    function sanitizeSvgId(value) {
      return String(value || 'node').replace(/[^a-zA-Z0-9_-]/g, '_');
    }

    function visibleRenderablePaints(paints) {
      return (paints || []).filter((paint) => {
        if (!paint || paint.visible === false) {
          return false;
        }
        if (paint.type === 'SOLID') {
          return typeof paint.color === 'string';
        }
        if ((paint.type === 'GRADIENT_LINEAR' || paint.type === 'GRADIENT_RADIAL') && Array.isArray(paint.stops) && paint.stops.length) {
          return true;
        }
        if (paint.type === 'IMAGE') {
          const imageRef = paint.imageRef || paint.imageHash;
          return !!(imageRef && data.imageMap?.[imageRef]);
        }
        return false;
      });
    }

    function visibleSolidPaint(paints) {
      return (paints || []).find((paint) =>
        paint &&
        paint.visible !== false &&
        paint.type === 'SOLID' &&
        typeof paint.color === 'string'
      ) || null;
    }

    function svgFillRule(rule) {
      return rule === 'ODD' ? 'evenodd' : 'nonzero';
    }

    function fallbackVectorColor(node, emphasis = false) {
      if (node.type === 'TEXT') {
        return emphasis ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.72)';
      }
      return emphasis ? 'rgba(255, 159, 104, 0.92)' : 'rgba(55, 211, 154, 0.72)';
    }

    function paintDisplayColor(paint, fallbackColor) {
      if (!paint) {
        return fallbackColor;
      }
      if (paint.type === 'SOLID' && paint.color) {
        return paint.color;
      }
      if ((paint.type === 'GRADIENT_LINEAR' || paint.type === 'GRADIENT_RADIAL') && Array.isArray(paint.stops) && paint.stops.length) {
        return paint.stops[0]?.color || fallbackColor;
      }
      return fallbackColor;
    }

    function lineHeightCss(node) {
      if (typeof node.lineHeight !== 'number' || !Number.isFinite(node.lineHeight) || node.lineHeight <= 0) {
        const fallbackFontSize = Math.max(node.fontSize || 14, 1);
        return `${Math.round(fallbackFontSize * 1.4)}px`;
      }
      if (node.lineHeightUnit === 'PERCENT') {
        const fontSize = Math.max(node.fontSize || 14, 1);
        return `${roundMetric((node.lineHeight / 100) * fontSize)}px`;
      }
      return `${Math.max(node.lineHeight, 1)}px`;
    }

    function letterSpacingCss(node) {
      if (typeof node.letterSpacing !== 'number' || !Number.isFinite(node.letterSpacing)) {
        return '0px';
      }
      if (node.letterSpacingUnit === 'PERCENT') {
        const fontSize = Math.max(node.fontSize || 14, 1);
        return `${roundMetric((node.letterSpacing / 100) * fontSize)}px`;
      }
      return `${node.letterSpacing}px`;
    }

    function cssGradientStops(stops) {
      return (stops || []).map((stop) => `${stop.color || 'rgba(255, 255, 255, 1)'} ${Math.max(0, Math.min((stop.position ?? 0) * 100, 100))}%`).join(', ');
    }

    function cssLinearGradient(paint) {
      const attrs = linearGradientAttrs(paint);
      const angle = 90 - (Math.atan2(attrs.y2 - attrs.y1, attrs.x2 - attrs.x1) * 180 / Math.PI);
      return `linear-gradient(${angle}deg, ${cssGradientStops(paint.stops)})`;
    }

    function cssRadialGradient(paint) {
      const attrs = radialGradientAttrs(paint);
      const x = Math.max(0, Math.min(attrs.cx * 100, 100));
      const y = Math.max(0, Math.min(attrs.cy * 100, 100));
      return `radial-gradient(circle at ${x}% ${y}%, ${cssGradientStops(paint.stops)})`;
    }

    function backgroundLayerFromPaint(paint) {
      if (!paint) {
        return null;
      }
      if (paint.type === 'SOLID' && paint.color) {
        return {
          image: `linear-gradient(${paint.color}, ${paint.color})`,
          position: '0 0',
          size: '100% 100%',
          repeat: 'no-repeat',
        };
      }
      if (paint.type === 'GRADIENT_LINEAR' && Array.isArray(paint.stops) && paint.stops.length) {
        return {
          image: cssLinearGradient(paint),
          position: '0 0',
          size: '100% 100%',
          repeat: 'no-repeat',
        };
      }
      if (paint.type === 'GRADIENT_RADIAL' && Array.isArray(paint.stops) && paint.stops.length) {
        return {
          image: cssRadialGradient(paint),
          position: '0 0',
          size: '100% 100%',
          repeat: 'no-repeat',
        };
      }
      const imageRef = paint.imageRef || paint.imageHash;
      if (paint.type === 'IMAGE' && imageRef && data.imageMap?.[imageRef]) {
        const scaleMode = paint.imageScaleMode || 'FILL';
        let position = 'center center';
        let size = 'cover';
        let repeat = 'no-repeat';
        if (scaleMode === 'STRETCH') {
          const scaleX = Math.max(((paint.transform?.m00 ?? 1) || 1) * 100, 0.01);
          const scaleY = Math.max(((paint.transform?.m11 ?? 1) || 1) * 100, 0.01);
          const offsetX = roundMetric((paint.transform?.m02 || 0) * 100);
          const offsetY = roundMetric((paint.transform?.m12 || 0) * 100);
          position = `${offsetX}% ${offsetY}%`;
          size = `${scaleX}% ${scaleY}%`;
        } else if (scaleMode === 'FIT') {
          size = 'contain';
        } else if (scaleMode === 'TILE') {
          const tileScale = Math.max(paint.scale || 1, 0.05);
          const tileWidth = Math.max((paint.originalImageWidth || 1) * tileScale, 1);
          const tileHeight = Math.max((paint.originalImageHeight || 1) * tileScale, 1);
          size = `${roundMetric(tileWidth)}px ${roundMetric(tileHeight)}px`;
          position = '0 0';
          repeat = 'repeat';
        }
        return {
          image: `url(${JSON.stringify(data.imageMap[imageRef])})`,
          position,
          size,
          repeat,
        };
      }
      return null;
    }

    function cssBoxShadow(node) {
      const shadows = [];
      for (const effect of node.effects || []) {
        if (!effect || effect.visible === false || !effect.color) {
          continue;
        }
        if (effect.type !== 'DROP_SHADOW' && effect.type !== 'INNER_SHADOW') {
          continue;
        }
        const inset = effect.type === 'INNER_SHADOW' ? ' inset' : '';
        const x = effect.offset?.x || 0;
        const y = effect.offset?.y || 0;
        const blur = effect.radius || 0;
        const spread = effect.spread || 0;
        shadows.push(`${inset} ${x}px ${y}px ${blur}px ${spread}px ${effect.color}`.trim());
      }
      return shadows.join(', ');
    }

    function backdropBlurCss(node) {
      const blur = (node.effects || []).find((effect) =>
        effect &&
        effect.visible !== false &&
        effect.type === 'BACKGROUND_BLUR' &&
        typeof effect.radius === 'number'
      );
      if (!blur || !blur.radius) {
        return '';
      }
      return `backdrop-filter:blur(${blur.radius}px);-webkit-backdrop-filter:blur(${blur.radius}px);`;
    }

    function boxStrokeCss(node) {
      const strokePaint = visibleSolidPaint(node.strokes || []);
      if (!strokePaint || !node.strokeWeight) {
        return '';
      }
      const width = Math.max(node.strokeWeight || 1, 1);
      if (node.strokeAlign === 'OUTSIDE') {
        return `box-shadow:0 0 0 ${width}px ${strokePaint.color};`;
      }
      return `box-shadow:inset 0 0 0 ${width}px ${strokePaint.color};`;
    }

    function boxRenderableNode(node) {
      if (!node || node.type === 'TEXT') {
        return false;
      }
      if (node.virtualSymbolRoot && node.instanceBoxPaintVisible === false) {
        return false;
      }
      if (['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE'].includes(node.type)) {
        return false;
      }
      const hasPaints = visibleRenderablePaints(node.fills || []).length > 0;
      const hasStroke = !!visibleSolidPaint(node.strokes || []);
      const hasEffects = (node.effects || []).some((effect) => effect?.visible !== false && (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW' || effect.type === 'BACKGROUND_BLUR'));
      return hasPaints || hasStroke || hasEffects;
    }

    function hasBooleanOperationAncestor(node) {
      let cursor = node?.parentId ? nodeById.get(node.parentId) : null;
      while (cursor) {
        if (cursor.type === 'BOOLEAN_OPERATION') {
          return true;
        }
        cursor = cursor.parentId ? nodeById.get(cursor.parentId) : null;
      }
      return false;
    }

    function fontWeightValue(fontStyle) {
      const normalized = String(fontStyle || '').toLowerCase();
      if (normalized.includes('thin')) return 100;
      if (normalized.includes('extra light') || normalized.includes('ultra light')) return 200;
      if (normalized.includes('light')) return 300;
      if (normalized.includes('medium')) return 500;
      if (normalized.includes('semi bold') || normalized.includes('semibold') || normalized.includes('demi')) return 600;
      if (normalized.includes('extra bold') || normalized.includes('ultra bold') || normalized.includes('heavy')) return 800;
      if (normalized.includes('black')) return 900;
      if (normalized.includes('bold')) return 700;
      return 400;
    }

    function textFontStyle(fontStyle) {
      const normalized = String(fontStyle || '').toLowerCase();
      return normalized.includes('italic') || normalized.includes('oblique') ? 'italic' : 'normal';
    }

    function textHorizontalAlign(node) {
      if (node.textAlignHorizontal === 'CENTER') {
        return 'center';
      }
      if (node.textAlignHorizontal === 'RIGHT') {
        return 'right';
      }
      return 'left';
    }

    function textVerticalAlign(node) {
      if (node.textAlignVertical === 'CENTER') {
        return 'center';
      }
      if (node.textAlignVertical === 'BOTTOM') {
        return 'flex-end';
      }
      return 'flex-start';
    }

    function activeMaskNode(node) {
      let cursor = node;
      while (cursor?.parentId) {
        const siblingIds = childrenById.get(cursor.parentId) || [];
        let lastMask = null;
        for (const siblingId of siblingIds) {
          if (siblingId === cursor.id) {
            break;
          }
          const sibling = nodeById.get(siblingId);
          if (sibling?.mask && sibling.visible !== false && sibling.frameMaskDisabled !== true) {
            lastMask = sibling;
          }
        }
        if (lastMask) {
          return lastMask;
        }
        cursor = nodeById.get(cursor.parentId);
      }
      return null;
    }

    function nodeClipsChildren(node) {
      return !!(node && node.clipsContent === true && node.width && node.height);
    }

    function clipRectFromNode(node) {
      if (!node || !node.width || !node.height) {
        return null;
      }
      return {
        x: roundMetric(node.x || 0),
        y: roundMetric(node.y || 0),
        width: roundMetric(Math.max(node.width || 0, 0.01)),
        height: roundMetric(Math.max(node.height || 0, 0.01)),
      };
    }

    function cloneClipRects(rects) {
      return Array.isArray(rects)
        ? rects.map((rect) => ({ ...rect }))
        : [];
    }

    function intersectRects(left, right) {
      if (!left || !right) {
        return null;
      }
      const x = Math.max(left.x || 0, right.x || 0);
      const y = Math.max(left.y || 0, right.y || 0);
      const rightEdge = Math.min((left.x || 0) + (left.width || 0), (right.x || 0) + (right.width || 0));
      const bottomEdge = Math.min((left.y || 0) + (left.height || 0), (right.y || 0) + (right.height || 0));
      if (!(rightEdge > x) || !(bottomEdge > y)) {
        return null;
      }
      return {
        x: roundMetric(x),
        y: roundMetric(y),
        width: roundMetric(Math.max(rightEdge - x, 0.01)),
        height: roundMetric(Math.max(bottomEdge - y, 0.01)),
      };
    }

    function actualAncestorClipRects(node) {
      const rects = [];
      let cursor = node?.parentId ? nodeById.get(node.parentId) : null;
      while (cursor) {
        const clipRect = nodeClipsChildren(cursor) ? clipRectFromNode(cursor) : null;
        if (clipRect) {
          rects.push(clipRect);
        }
        cursor = cursor.parentId ? nodeById.get(cursor.parentId) : null;
      }
      return rects;
    }

    function clipInsetsFromRects(node, rects) {
      if (!node || !rects?.length) {
        return null;
      }
      const nodeX = node.x || 0;
      const nodeY = node.y || 0;
      const nodeRight = nodeX + Math.max(node.width || 0, 0);
      const nodeBottom = nodeY + Math.max(node.height || 0, 0);
      let top = 0;
      let left = 0;
      let right = 0;
      let bottom = 0;

      for (const rect of rects) {
        if (!rect) {
          continue;
        }
        top = Math.max(top, (rect.y || 0) - nodeY);
        left = Math.max(left, (rect.x || 0) - nodeX);
        right = Math.max(right, nodeRight - ((rect.x || 0) + (rect.width || 0)));
        bottom = Math.max(bottom, nodeBottom - ((rect.y || 0) + (rect.height || 0)));
      }

      top = roundMetric(Math.max(top, 0));
      left = roundMetric(Math.max(left, 0));
      right = roundMetric(Math.max(right, 0));
      bottom = roundMetric(Math.max(bottom, 0));

      if (top <= 0 && left <= 0 && right <= 0 && bottom <= 0) {
        return null;
      }

      return { top, right, bottom, left };
    }

    function mergeClipInsets(...sources) {
      const usable = sources.filter(Boolean);
      if (!usable.length) {
        return null;
      }
      return usable.reduce((merged, source) => ({
        top: Math.max(merged.top, source.top || 0),
        right: Math.max(merged.right, source.right || 0),
        bottom: Math.max(merged.bottom, source.bottom || 0),
        left: Math.max(merged.left, source.left || 0),
      }), { top: 0, right: 0, bottom: 0, left: 0 });
    }

    function maskClipRect(node) {
      if (node?.originInstanceId) {
        return null;
      }
      const maskNode = activeMaskNode(node);
      return maskNode ? clipRectFromNode(maskNode) : null;
    }

    function maskClipInsets(node) {
      const rect = maskClipRect(node);
      return rect ? clipInsetsFromRects(node, [rect]) : null;
    }

    function frameClipInsets(node) {
      const rects = Array.isArray(node?.clipRects)
        ? node.clipRects
        : actualAncestorClipRects(node);
      return clipInsetsFromRects(node, rects);
    }

    function effectiveClipRects(node) {
      const rects = Array.isArray(node?.clipRects)
        ? cloneClipRects(node.clipRects)
        : actualAncestorClipRects(node);
      const maskRect = maskClipRect(node);
      if (maskRect) {
        rects.push(maskRect);
      }
      return rects;
    }

    function visibleRectForNode(node) {
      let visibleRect = clipRectFromNode(node);
      if (!visibleRect) {
        return null;
      }
      for (const clipRect of effectiveClipRects(node)) {
        visibleRect = intersectRects(visibleRect, clipRect);
        if (!visibleRect) {
          return null;
        }
      }
      return visibleRect;
    }

    function clipInsetStyle(node) {
      const insets = mergeClipInsets(frameClipInsets(node), maskClipInsets(node));
      if (!insets) {
        return '';
      }
      return `clip-path:inset(${insets.top}px ${insets.right}px ${insets.bottom}px ${insets.left}px);`;
    }

    function invertPaintMatrix(matrix) {
      const source = matrix || { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
      const determinant = (source.m00 ?? 1) * (source.m11 ?? 1) - (source.m01 ?? 0) * (source.m10 ?? 0);
      if (!Number.isFinite(determinant) || Math.abs(determinant) < 0.000001) {
        return null;
      }
      const inverseDeterminant = 1 / determinant;
      const m00 = (source.m11 ?? 1) * inverseDeterminant;
      const m01 = -(source.m01 ?? 0) * inverseDeterminant;
      const m10 = -(source.m10 ?? 0) * inverseDeterminant;
      const m11 = (source.m00 ?? 1) * inverseDeterminant;
      return {
        m00,
        m01,
        m02: -((m00 * (source.m02 ?? 0)) + (m01 * (source.m12 ?? 0))),
        m10,
        m11,
        m12: -((m10 * (source.m02 ?? 0)) + (m11 * (source.m12 ?? 0))),
      };
    }

    function transformPaintPoint(matrix, x, y) {
      const source = matrix || { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
      return {
        x: (source.m00 ?? 1) * x + (source.m01 ?? 0) * y + (source.m02 ?? 0),
        y: (source.m10 ?? 0) * x + (source.m11 ?? 1) * y + (source.m12 ?? 0),
      };
    }

    function gradientStopsMarkup(stops) {
      return (stops || []).map((stop) => {
        const offset = Math.max(0, Math.min((stop.position ?? 0) * 100, 100));
        return `<stop offset="${offset}%" stop-color="${escapeHtml(stop.color || 'rgba(255, 255, 255, 1)')}"></stop>`;
      }).join('');
    }

    function linearGradientAttrs(paint) {
      const inverse = invertPaintMatrix(paint?.transform);
      if (!inverse) {
        return { x1: 0, y1: 0.5, x2: 1, y2: 0.5 };
      }
      const start = transformPaintPoint(inverse, 0, 0.5);
      const end = transformPaintPoint(inverse, 1, 0.5);
      return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    }

    function radialGradientAttrs(paint) {
      const inverse = invertPaintMatrix(paint?.transform);
      if (!inverse) {
        return { cx: 0.5, cy: 0.5, r: 0.5, transform: '' };
      }
      const center = transformPaintPoint(inverse, 0.5, 0.5);
      const radiusX = transformPaintPoint(inverse, 1, 0.5);
      const radiusY = transformPaintPoint(inverse, 0.5, 1);
      const rx = Math.max(Math.hypot(radiusX.x - center.x, radiusX.y - center.y), 0.0001);
      const ry = Math.max(Math.hypot(radiusY.x - center.x, radiusY.y - center.y), 0.0001);
      const angle = Math.atan2(radiusX.y - center.y, radiusX.x - center.x) * 180 / Math.PI;
      let radius = rx;
      let scaleX = 1;
      let scaleY = ry / rx;
      if (ry > rx) {
        radius = ry;
        scaleX = rx / ry;
        scaleY = 1;
      }
      const transform = `translate(${center.x} ${center.y}) rotate(${angle}) scale(${scaleX} ${scaleY}) translate(${-center.x} ${-center.y})`;
      return { cx: center.x, cy: center.y, r: radius, transform };
    }

    function buildPaintStyle(node, paint, scopeId, fallbackColor) {
      if (!paint) {
        return { defsMarkup: '', fillValue: fallbackColor };
      }
      if (paint.type === 'SOLID') {
        return { defsMarkup: '', fillValue: paint.color || fallbackColor };
      }
      if (paint.type === 'GRADIENT_LINEAR') {
        const gradientId = `${scopeId}-gradient`;
        const attrs = linearGradientAttrs(paint);
        return {
          defsMarkup: `
            <linearGradient id="${gradientId}" gradientUnits="objectBoundingBox" x1="${attrs.x1}" y1="${attrs.y1}" x2="${attrs.x2}" y2="${attrs.y2}">
              ${gradientStopsMarkup(paint.stops)}
            </linearGradient>
          `,
          fillValue: `url(#${gradientId})`,
        };
      }
      if (paint.type === 'GRADIENT_RADIAL') {
        const gradientId = `${scopeId}-gradient`;
        const attrs = radialGradientAttrs(paint);
        const transform = attrs.transform ? ` gradientTransform="${attrs.transform}"` : '';
        return {
          defsMarkup: `
            <radialGradient id="${gradientId}" gradientUnits="objectBoundingBox" cx="${attrs.cx}" cy="${attrs.cy}" r="${attrs.r}"${transform}>
              ${gradientStopsMarkup(paint.stops)}
            </radialGradient>
          `,
          fillValue: `url(#${gradientId})`,
        };
      }
      return { defsMarkup: '', fillValue: fallbackColor };
    }

    function imagePreserveAspectRatio(scaleMode) {
      if (scaleMode === 'FIT') {
        return 'xMidYMid meet';
      }
      if (scaleMode === 'STRETCH') {
        return 'none';
      }
      return 'xMidYMid slice';
    }

    function buildImagePaintMarkup(node, paths, paint, scopeId) {
      const href = data.imageMap?.[paint.imageRef || paint.imageHash];
      if (!href) {
        return { defsMarkup: '', bodyMarkup: '' };
      }

      const localWidth = Math.max(node.vectorViewWidth || node.width || paint.originalImageWidth || 1, 1);
      const localHeight = Math.max(node.vectorViewHeight || node.height || paint.originalImageHeight || 1, 1);

      if (paint.imageScaleMode === 'TILE') {
        const tileScale = Math.max(paint.scale || 1, 0.05);
        const tileWidth = Math.max((paint.originalImageWidth || localWidth || 1) * tileScale, 1);
        const tileHeight = Math.max((paint.originalImageHeight || localHeight || 1) * tileScale, 1);
        const patternId = `${scopeId}-pattern`;
        return {
          defsMarkup: `
            <pattern id="${patternId}" patternUnits="userSpaceOnUse" width="${tileWidth}" height="${tileHeight}">
              <image href="${escapeHtml(href)}" x="0" y="0" width="${tileWidth}" height="${tileHeight}" preserveAspectRatio="none"></image>
            </pattern>
          `,
          bodyMarkup: paths.map((path) => `<path d="${escapeHtml(path.svgPath)}" fill="url(#${patternId})" fill-rule="${svgFillRule(path.windingRule)}"></path>`).join(''),
        };
      }

      const clipId = `${scopeId}-clip`;
      const opacity = typeof paint.opacity === 'number' ? Math.max(Math.min(paint.opacity, 1), 0) : 1;
      const clipPaths = paths.map((path) => `<path d="${escapeHtml(path.svgPath)}" fill-rule="${svgFillRule(path.windingRule)}"></path>`).join('');
      return {
        defsMarkup: `<clipPath id="${clipId}" clipPathUnits="userSpaceOnUse">${clipPaths}</clipPath>`,
        bodyMarkup: `
          <image
            href="${escapeHtml(href)}"
            x="0"
            y="0"
            width="${localWidth}"
            height="${localHeight}"
            preserveAspectRatio="${imagePreserveAspectRatio(paint.imageScaleMode)}"
            clip-path="url(#${clipId})"
            opacity="${opacity}"
          ></image>
        `,
      };
    }

    function renderPaintedPaths(node, paths, paints, scopeId, fallbackColor, allowFallback = false) {
      const renderablePaths = (paths || []).filter((path) => path?.svgPath);
      if (!renderablePaths.length) {
        return { defsMarkup: '', bodyMarkup: '' };
      }

      const paintLayers = visibleRenderablePaints(paints);
      if (!paintLayers.length) {
        if (!allowFallback) {
          return { defsMarkup: '', bodyMarkup: '' };
        }
        return {
          defsMarkup: '',
          bodyMarkup: renderablePaths.map((path) => `<path d="${escapeHtml(path.svgPath)}" fill="${escapeHtml(fallbackColor)}" fill-rule="${svgFillRule(path.windingRule)}"></path>`).join(''),
        };
      }
      const defsParts = [];
      const bodyParts = [];
      paintLayers.forEach((paint, index) => {
        const layerScopeId = `${scopeId}-layer-${index}`;
        if (paint.type === 'IMAGE') {
          const imageLayer = buildImagePaintMarkup(node, renderablePaths, paint, layerScopeId);
          if (imageLayer.defsMarkup) {
            defsParts.push(imageLayer.defsMarkup);
          }
          if (imageLayer.bodyMarkup) {
            bodyParts.push(imageLayer.bodyMarkup);
          }
          return;
        }

        const style = buildPaintStyle(node, paint, layerScopeId, fallbackColor);
        if (style.defsMarkup) {
          defsParts.push(style.defsMarkup);
        }
        bodyParts.push(renderablePaths.map((path) => `<path d="${escapeHtml(path.svgPath)}" fill="${escapeHtml(style.fillValue)}" fill-rule="${svgFillRule(path.windingRule)}"></path>`).join(''));
      });

      return {
        defsMarkup: defsParts.join(''),
        bodyMarkup: bodyParts.join(''),
      };
    }

    function collectPreviewNodes(page, bounds) {
      const ids = pageNodeIds.get(page.id) || [];
      const selected = selectedNode();
      const hovered = hoveredNode();
      const selectedTrailIds = selectionTrail(selected?.id);
      const hoveredTrailIds = selectionTrail(hovered?.id);
      const pageArea = Math.max(bounds.w * bounds.h, 1);
      let threshold = 0;
      if (ids.length > 5000) {
        threshold = pageArea * 0.004;
      } else if (ids.length > 2500) {
        threshold = pageArea * 0.0012;
      }

      const list = ids
        .map((id) => nodeById.get(id))
        .filter((node) => node && node.visible !== false && node.width && node.height)
        .filter((node) =>
          node.parentId === page.id ||
          selectedTrailIds.has(node.id) ||
          hoveredTrailIds.has(node.id) ||
          nodeDepth(node.id) <= 1 ||
          nodeArea(node) >= threshold
        )
        .sort((left, right) => nodeArea(right) - nodeArea(left))
        .slice(0, 1800)
        .sort((left, right) => compareNodeTreeOrder(left, right));

      return { list, selectedTrailIds, hoveredTrailIds };
    }

    function collectFocusNodeIds(nodeId, pageId, focusIds) {
      const focus = nodeById.get(nodeId);
      if (!focus || focus.pageId !== pageId) {
        return;
      }

      for (const id of selectionTrail(nodeId)) {
        focusIds.add(id);
      }

      const queue = [nodeId];
      const seen = new Set(queue);
      let inspected = 0;

      // Walk focused subtrees so hovered/selected frames can reveal their detail.
      while (queue.length && inspected < 3200 && focusIds.size < 1800) {
        const nodeId = queue.shift();
        inspected += 1;
        const node = nodeById.get(nodeId);
        if (!node || node.visible === false) {
          continue;
        }
        focusIds.add(nodeId);
        for (const childId of childrenById.get(nodeId) || []) {
          if (seen.has(childId)) {
            continue;
          }
          seen.add(childId);
          queue.push(childId);
        }
      }
    }

    function overlayRootNode(page) {
      const selected = selectedNode();
      const hovered = hoveredNode();
      const focusId = selected?.pageId === page.id
        ? selected.id
        : hovered?.pageId === page.id
          ? hovered.id
          : page.topLevelIds?.[0] || null;
      if (!focusId) {
        return null;
      }
      if (state.overlayMode === 'frame') {
        const rootId = topLevelRootId(focusId, page.id);
        return nodeById.get(rootId) || null;
      }
      return nodeById.get(focusId) || null;
    }

    function fullPagePaintEnabled(page) {
      return state.overlayMode === 'focus' && (page?.nodeCount || 0) > 0 && (page?.nodeCount || 0) <= FULL_PAGE_PAINT_NODE_LIMIT;
    }

    function fitTarget(page, pageBoundsValue) {
      if (fullPagePaintEnabled(page)) {
        return {
          key: `page:${page.id}:painted`,
          bounds: fitBoundsInSceneSpace(pageBoundsValue, pageBoundsValue),
        };
      }
      const overlayRoot = overlayRootNode(page);
      if (state.overlayMode === 'frame') {
        if (!overlayRoot || !overlayRoot.width || !overlayRoot.height) {
          return {
            key: `page:${page.id}`,
            bounds: fitBoundsInSceneSpace(pageBoundsValue, pageBoundsValue),
          };
        }
        return {
          key: `frame:${page.id}:${overlayRoot.id}`,
          bounds: fitBoundsInSceneSpace({
            x: overlayRoot.x || 0,
            y: overlayRoot.y || 0,
            w: Math.max(overlayRoot.width || 1, 1),
            h: Math.max(overlayRoot.height || 1, 1),
          }, pageBoundsValue),
        };
      }
      if (!overlayRoot || !overlayRoot.width || !overlayRoot.height) {
        return {
          key: `page:${page.id}`,
          bounds: fitBoundsInSceneSpace(pageBoundsValue, pageBoundsValue),
        };
      }
      return {
        key: `focus:${page.id}:${overlayRoot.id}`,
        bounds: fitBoundsInSceneSpace({
          x: overlayRoot.x || 0,
          y: overlayRoot.y || 0,
          w: Math.max(overlayRoot.width || 1, 1),
          h: Math.max(overlayRoot.height || 1, 1),
        }, pageBoundsValue),
      };
    }

    function focusRootNode(node, page) {
      if (!node || node.pageId !== page.id) {
        return null;
      }
      const rootId = topLevelRootId(node.id, page.id);
      return nodeById.get(rootId) || node;
    }

    function collectFocusedNodes(page) {
      if (fullPagePaintEnabled(page)) {
        return (pageNodeIds.get(page.id) || [])
          .map((id) => nodeById.get(id))
          .filter((node) => node && node.pageId === page.id && node.visible !== false && node.width && node.height)
          .sort((left, right) => compareNodeTreeOrder(left, right));
      }
      const focusIds = new Set();
      const selected = selectedNode();
      const hovered = hoveredNode();
      if (state.overlayMode === 'frame') {
        const root = overlayRootNode(page);
        if (root?.pageId === page.id) {
          collectFocusNodeIds(root.id, page.id, focusIds);
        }
      } else {
        const selectedRoot = focusRootNode(selected, page);
        if (selectedRoot) {
          collectFocusNodeIds(selectedRoot.id, page.id, focusIds);
        } else if (selected?.pageId === page.id) {
          collectFocusNodeIds(selected.id, page.id, focusIds);
        }

        const hoveredRoot = focusRootNode(hovered, page);
        if (hoveredRoot && hoveredRoot.id !== selectedRoot?.id) {
          collectFocusNodeIds(hoveredRoot.id, page.id, focusIds);
        } else if (hovered?.pageId === page.id && hovered.id !== selected?.id) {
          collectFocusNodeIds(hovered.id, page.id, focusIds);
        }
      }
      return Array.from(focusIds)
        .map((id) => nodeById.get(id))
        .filter((node) => node && node.pageId === page.id && node.visible !== false);
    }

    function scaledMetric(value, scale) {
      return typeof value === 'number' && Number.isFinite(value)
        ? Math.round(value * scale * 100) / 100
        : value;
    }

    function roundMetric(value) {
      return typeof value === 'number' && Number.isFinite(value)
        ? Math.round(value * 100) / 100
        : value;
    }

    function deriveInstanceTransform(targetNode, masterRoot) {
      const rootWidth = Math.max(masterRoot?.width || 1, 1);
      const rootHeight = Math.max(masterRoot?.height || 1, 1);
      const scaleX = Math.max((targetNode?.width || rootWidth) / rootWidth, 0.001);
      const scaleY = Math.max((targetNode?.height || rootHeight) / rootHeight, 0.001);
      return {
        scaleX,
        scaleY,
        offsetX: (targetNode?.x || 0) - (masterRoot?.x || 0) * scaleX,
        offsetY: (targetNode?.y || 0) - (masterRoot?.y || 0) * scaleY,
      };
    }

    function instanceDataForNode(node) {
      if (!node) {
        return { overrideByPath: new Map(), derivedByPath: new Map() };
      }
      if (instanceDataCache.has(node.id)) {
        return instanceDataCache.get(node.id);
      }
      const state = {
        overrideByPath: new Map(),
        derivedByPath: new Map(),
      };
      for (const entry of node.instanceOverrides || []) {
        if (entry?.pathKey) {
          state.overrideByPath.set(entry.pathKey, entry);
        }
      }
      for (const entry of node.instanceDerived || []) {
        if (entry?.pathKey) {
          state.derivedByPath.set(entry.pathKey, entry);
        }
      }
      instanceDataCache.set(node.id, state);
      return state;
    }

    function matrixRotation(matrix) {
      if (!matrix) {
        return 0;
      }
      return Math.atan2(matrix.m10 || 0, matrix.m00 || 1) * 180 / Math.PI;
    }

    function cloneNodeForInstance(source, targetNode, transform, orderPath, overridePath, isSymbolRoot, targetHasBoxPaint) {
      const scale = (transform.scaleX + transform.scaleY) / 2;
      const cloneId = `virtual:${targetNode.id}:${source.id}`;
      return {
        ...source,
        id: cloneId,
        pageId: targetNode.pageId,
        x: Math.round((((source.x || 0) * transform.scaleX) + transform.offsetX) * 100) / 100,
        y: Math.round((((source.y || 0) * transform.scaleY) + transform.offsetY) * 100) / 100,
        width: Math.round(Math.max((source.width || 0) * transform.scaleX, 0.01) * 100) / 100,
        height: Math.round(Math.max((source.height || 0) * transform.scaleY, 0.01) * 100) / 100,
        rotation: Math.round((((source.rotation || 0) + (targetNode.rotation || 0)) * 100)) / 100,
        strokeWeight: scaledMetric(source.strokeWeight, scale),
        cornerRadius: scaledMetric(source.cornerRadius, scale),
        cornerRadii: {
          topLeft: scaledMetric(source.cornerRadii?.topLeft, scale),
          topRight: scaledMetric(source.cornerRadii?.topRight, scale),
          bottomRight: scaledMetric(source.cornerRadii?.bottomRight, scale),
          bottomLeft: scaledMetric(source.cornerRadii?.bottomLeft, scale),
        },
        fontSize: scaledMetric(source.fontSize, scale),
        lineHeight: scaledMetric(source.lineHeight, scale),
        letterSpacing: scaledMetric(source.letterSpacing, scale),
        effects: (source.effects || []).map((effect) => effect ? {
          ...effect,
          radius: scaledMetric(effect.radius, scale),
          spread: scaledMetric(effect.spread, scale),
          offset: effect.offset ? {
            x: scaledMetric(effect.offset.x, transform.scaleX),
            y: scaledMetric(effect.offset.y, transform.scaleY),
          } : effect.offset,
        } : effect),
        vectorViewWidth: Math.max(source.width || 1, 1),
        vectorViewHeight: Math.max(source.height || 1, 1),
        sourceNodeId: source.id,
        originInstanceId: targetNode.originInstanceId || targetNode.id,
        virtualOrderPath: orderPath,
        overridePath,
        virtualSymbolRoot: !!isSymbolRoot,
        instanceBoxPaintVisible: targetHasBoxPaint,
        frameMaskDisabled: isSymbolRoot
          ? (targetNode.frameMaskDisabled ?? source.frameMaskDisabled ?? null)
          : (source.frameMaskDisabled ?? null),
        clipsContent: isSymbolRoot
          ? (targetNode.clipsContent ?? source.clipsContent ?? null)
          : (source.clipsContent ?? null),
      };
    }

    function applyComponentPropRefs(clone, source, componentProps) {
      if (!clone || !source?.componentPropRefs?.length || !componentProps?.size) {
        return clone;
      }
      for (const ref of source.componentPropRefs || []) {
        const canonicalId = canonicalComponentPropId(ref?.defId);
        if (!canonicalId || !componentProps.has(canonicalId)) {
          continue;
        }
        const value = componentProps.get(canonicalId);
        if (!value) {
          continue;
        }
        if (ref.field === 'VISIBLE') {
          const nextVisible = componentPropValueBoolean(value);
          if (typeof nextVisible === 'boolean') {
            clone.visible = nextVisible;
          }
        } else if (ref.field === 'OVERRIDDEN_SYMBOL_ID') {
          const nextSymbolId = componentPropValueSymbolId(value);
          if (nextSymbolId) {
            clone.symbolId = nextSymbolId;
          }
        } else if (ref.field === 'TEXT_DATA') {
          const nextText = componentPropValueText(value);
          if (typeof nextText === 'string') {
            clone.text = nextText;
          }
        }
      }
      return clone;
    }

    function resolveInstanceVariant(clone, componentProps) {
      if (clone?.type === 'INSTANCE' && clone.symbolId) {
        clone.symbolId = resolveVariantSymbolId(clone.symbolId, componentProps);
      }
      return clone;
    }

    function applyInstanceEntries(clone, source, targetNode, transform, overrideEntry, derivedEntry, parentSource = null, parentClone = null, useLocalLayout = false) {
      if (!clone) {
        return null;
      }
      if (clone.visible === false || overrideEntry?.visible === false) {
        return null;
      }

      const placement = derivedEntry?.transform ? derivedEntry : overrideEntry?.transform ? overrideEntry : null;
      const widthValue = derivedEntry?.width ?? derivedEntry?.textLayoutWidth ?? overrideEntry?.width;
      const heightValue = derivedEntry?.height ?? derivedEntry?.textLayoutHeight ?? overrideEntry?.height;
      const parentBaseX = parentClone?.x ?? targetNode.x ?? 0;
      const parentBaseY = parentClone?.y ?? targetNode.y ?? 0;
      const parentBaseRotation = parentClone?.rotation ?? targetNode.rotation ?? 0;

      if (placement?.transform) {
        // fig-kiwi stores derived transforms relative to the immediate parent node.
        clone.x = roundMetric(parentBaseX + (placement.transform.m02 || 0));
        clone.y = roundMetric(parentBaseY + (placement.transform.m12 || 0));
        clone.rotation = roundMetric(parentBaseRotation + matrixRotation(placement.transform));
      } else if (useLocalLayout && parentSource && parentClone) {
        clone.x = roundMetric((parentClone.x || 0) + ((source.x || 0) - (parentSource.x || 0)));
        clone.y = roundMetric((parentClone.y || 0) + ((source.y || 0) - (parentSource.y || 0)));
        clone.rotation = roundMetric((parentClone.rotation || 0) + ((source.rotation || 0) - (parentSource.rotation || 0)));
      }

      if (typeof widthValue === 'number') {
        clone.width = roundMetric(Math.max(widthValue, 0.01));
      } else if (useLocalLayout && typeof source?.width === 'number') {
        clone.width = roundMetric(Math.max(source.width, 0.01));
      }
      if (typeof heightValue === 'number') {
        clone.height = roundMetric(Math.max(heightValue, 0.01));
      } else if (useLocalLayout && typeof source?.height === 'number') {
        clone.height = roundMetric(Math.max(source.height, 0.01));
      }

      if (derivedEntry?.vectorPaths?.length) {
        clone.vectorPaths = derivedEntry.vectorPaths;
        clone.vectorViewWidth = Math.max(derivedEntry.width || source.width || 1, 1);
        clone.vectorViewHeight = Math.max(derivedEntry.height || source.height || 1, 1);
      }
      if (derivedEntry?.strokeVectorPaths?.length) {
        clone.strokeVectorPaths = derivedEntry.strokeVectorPaths;
        clone.vectorViewWidth = Math.max(derivedEntry.width || source.width || 1, 1);
        clone.vectorViewHeight = Math.max(derivedEntry.height || source.height || 1, 1);
      }

      if (overrideEntry?.fills) {
        clone.fills = overrideEntry.fills;
      }
      if (overrideEntry?.strokes) {
        clone.strokes = overrideEntry.strokes;
      }

      if (overrideEntry?.effects || derivedEntry?.effects?.length) {
        clone.effects = overrideEntry?.effects || derivedEntry?.effects || [];
      }

      const strokeWeight = derivedEntry?.strokeWeight ?? overrideEntry?.strokeWeight;
      if (typeof strokeWeight === 'number') {
        clone.strokeWeight = roundMetric(strokeWeight);
      }

      if (typeof overrideEntry?.cornerRadius === 'number') {
        clone.cornerRadius = roundMetric(overrideEntry.cornerRadius);
      }
      if (overrideEntry?.cornerRadii) {
        clone.cornerRadii = {
          topLeft: roundMetric(overrideEntry.cornerRadii.topLeft),
          topRight: roundMetric(overrideEntry.cornerRadii.topRight),
          bottomRight: roundMetric(overrideEntry.cornerRadii.bottomRight),
          bottomLeft: roundMetric(overrideEntry.cornerRadii.bottomLeft),
        };
      }

      if (typeof overrideEntry?.opacity === 'number') {
        clone.opacity = Math.max(Math.min(overrideEntry.opacity, 1), 0);
      }

      if (typeof overrideEntry?.text === 'string') {
        clone.text = overrideEntry.text;
      }
      if (overrideEntry?.fontFamily) {
        clone.fontFamily = overrideEntry.fontFamily;
      }
      if (overrideEntry?.fontStyle) {
        clone.fontStyle = overrideEntry.fontStyle;
      }
      if (typeof overrideEntry?.fontSize === 'number') {
        clone.fontSize = roundMetric(overrideEntry.fontSize);
      }
      if (typeof overrideEntry?.lineHeight === 'number') {
        clone.lineHeight = roundMetric(overrideEntry.lineHeight);
      }
      if (typeof overrideEntry?.letterSpacing === 'number') {
        clone.letterSpacing = roundMetric(overrideEntry.letterSpacing);
      }
      if (overrideEntry?.textAlignHorizontal) {
        clone.textAlignHorizontal = overrideEntry.textAlignHorizontal;
      }
      if (overrideEntry?.textAlignVertical) {
        clone.textAlignVertical = overrideEntry.textAlignVertical;
      }
      if (overrideEntry?.overriddenSymbolId) {
        clone.symbolId = overrideEntry.overriddenSymbolId;
      }

      return clone;
    }

    function materializeSymbolTree(targetNode, symbolId, instanceData, depth, stack, budget, baseOverridePath = [], includeRoot = true, inheritedComponentProps = null) {
      const masterRoot = nodeById.get(symbolId);
      if (!targetNode || !symbolId || !masterRoot || !targetNode.width || !targetNode.height || stack.has(symbolId)) {
        return [targetNode].filter(Boolean);
      }

      const rootComponentProps = componentPropStateForInstanceNode(targetNode, inheritedComponentProps);
      const transform = deriveInstanceTransform(targetNode, masterRoot);
      const targetPath = orderPathForNode(targetNode);
      const masterRootPath = orderPathForNode(masterRoot);
      const nextStack = new Set(stack);
      nextStack.add(symbolId);
      const materialized = [];
      const targetHasBoxPaint = boxRenderableNode(targetNode);
      const rootClipRects = cloneClipRects(Array.isArray(targetNode.clipRects) ? targetNode.clipRects : actualAncestorClipRects(targetNode));
      const targetClipRect = nodeClipsChildren(targetNode) ? clipRectFromNode(targetNode) : null;
      if (targetClipRect) {
        rootClipRects.push(targetClipRect);
      }

      function walk(source, componentProps, parentSource = null, parentClone = null, localLayoutActive = false, inheritedClipRects = rootClipRects) {
        if (!source || source.visible === false || budget.remaining <= 0) {
          return;
        }

        const sourcePath = orderPathForNode(source);
        const relativePath = source.id === masterRoot.id ? [] : sourcePath.slice(masterRootPath.length);
        const relativeOverridePath = overridePathForMasterNode(source.id, masterRoot.id, includeRoot);
        const fullOverridePath = baseOverridePath.concat(relativeOverridePath);
        const pathKey = guidPathKey(fullOverridePath);
        const overrideEntry = instanceData.overrideByPath.get(pathKey) || null;
        const derivedEntry = instanceData.derivedByPath.get(pathKey) || null;
        const baseClone = applyComponentPropRefs(
          cloneNodeForInstance(source, targetNode, transform, targetPath.concat(relativePath), fullOverridePath, source.id === masterRoot.id, targetHasBoxPaint),
          source,
          componentProps
        );
        const sourceNeedsLocalLayout = !!(
          derivedEntry?.transform ||
          overrideEntry?.transform ||
          typeof derivedEntry?.width === 'number' ||
          typeof derivedEntry?.height === 'number' ||
          typeof derivedEntry?.textLayoutWidth === 'number' ||
          typeof derivedEntry?.textLayoutHeight === 'number' ||
          typeof overrideEntry?.width === 'number' ||
          typeof overrideEntry?.height === 'number'
        );
        const useLocalLayout = localLayoutActive || sourceNeedsLocalLayout;
        const clone = resolveInstanceVariant(applyInstanceEntries(
          baseClone,
          source,
          targetNode,
          transform,
          overrideEntry,
          derivedEntry,
          parentSource,
          parentClone,
          localLayoutActive
        ), componentProps);
        if (!clone) {
          return;
        }
        clone.clipRects = cloneClipRects(inheritedClipRects);

        if (
          source.id !== masterRoot.id &&
          source.type === 'INSTANCE' &&
          clone.symbolId &&
          depth < INSTANCE_EXPANSION_DEPTH_LIMIT &&
          !nextStack.has(clone.symbolId)
        ) {
          for (const nested of materializeSymbolTree(clone, clone.symbolId, instanceData, depth + 1, nextStack, budget, fullOverridePath, false, componentProps)) {
            if (nested) {
              materialized.push(nested);
            }
          }
          return;
        }

        materialized.push(clone);
        budget.remaining -= 1;
        const nextClipRects = cloneClipRects(inheritedClipRects);
        const ownClipRect = nodeClipsChildren(clone) ? clipRectFromNode(clone) : null;
        if (ownClipRect) {
          nextClipRects.push(ownClipRect);
        }

        for (const childId of childrenById.get(source.id) || []) {
          walk(nodeById.get(childId), componentProps, source, clone, useLocalLayout, nextClipRects);
        }
      }

      walk(masterRoot, rootComponentProps);
      return materialized.length ? materialized : [targetNode];
    }

    function collectOverlayRenderableNodes(page) {
      const focusedNodes = collectFocusedNodes(page)
        .filter((node) => node && node.width && node.height)
        .sort((left, right) => compareNodeTreeOrder(left, right));
      const seen = new Set();
      const budget = { remaining: INSTANCE_EXPANSION_NODE_LIMIT };
      const renderable = [];

      for (const node of focusedNodes) {
        const instanceData = instanceDataForNode(node);
        const expanded = node.type === 'INSTANCE' && node.symbolId
          ? materializeSymbolTree(node, node.symbolId, instanceData, 0, new Set(), budget)
          : [node];
        for (const candidate of expanded) {
          if (!candidate || seen.has(candidate.id)) {
            continue;
          }
          seen.add(candidate.id);
          renderable.push(candidate);
        }
      }

      return renderable.sort((left, right) => compareNodeTreeOrder(left, right));
    }

    function collectVectorOverlayNodes(overlayNodes) {
      return overlayNodes
        .filter((node) => node.width && node.height && hasVectorData(node) && !node.mask && !hasBooleanOperationAncestor(node))
        .sort((left, right) => compareNodeTreeOrder(left, right))
        .slice(0, 1600);
    }

    function collectPaintedBoxNodes(overlayNodes) {
      return overlayNodes
        .filter((node) => node.width && node.height && boxRenderableNode(node) && !node.mask && !hasBooleanOperationAncestor(node))
        .sort((left, right) => compareNodeTreeOrder(left, right))
        .slice(0, 2200);
    }

    function collectTextOverlayNodes(overlayNodes) {
      return overlayNodes
        .filter((node) =>
          node.width &&
          node.height &&
          node.type === 'TEXT' &&
          typeof node.text === 'string' &&
          node.text.trim()
        )
        .sort((left, right) => compareNodeTreeOrder(left, right))
        .slice(0, 1800);
    }

    function renderPaintedBoxNode(node, sceneBounds) {
      const visibleRect = visibleRectForNode(node);
      if (!visibleRect) {
        return '';
      }
      const vectorOwnedShape = hasVectorData(node);
      const visiblePaints = vectorOwnedShape
        ? []
        : visibleRenderablePaints(node.fills || []);
      const layers = visiblePaints.map(backgroundLayerFromPaint).filter(Boolean);
      const shadowParts = [];
      const effectShadow = cssBoxShadow(node);
      if (effectShadow) {
        shadowParts.push(effectShadow);
      }
      const strokePaint = vectorOwnedShape ? null : visibleSolidPaint(node.strokes || []);
      if (strokePaint && node.strokeWeight) {
        const width = Math.max(node.strokeWeight || 1, 1);
        if (node.strokeAlign === 'OUTSIDE') {
          shadowParts.push(`0 0 0 ${width}px ${strokePaint.color}`);
        } else {
          shadowParts.push(`inset 0 0 0 ${width}px ${strokePaint.color}`);
        }
      }

      if (!layers.length && !shadowParts.length) {
        return '';
      }

      const rotation = Math.abs(node.rotation || 0) > 0.01
        ? `transform:rotate(${node.rotation}deg);`
        : '';
      const opacity = Math.max(Math.min(node.opacity ?? 1, 1), 0.08);
      const clipStyle = clipInsetStyle(node);
      const backdropBlur = backdropBlurCss(node);
      const backgroundImage = layers.map((layer) => layer.image).join(', ');
      const backgroundPosition = layers.map((layer) => layer.position).join(', ');
      const backgroundSize = layers.map((layer) => layer.size).join(', ');
      const backgroundRepeat = layers.map((layer) => layer.repeat).join(', ');

      return `
        <div
          class="painted-box-node"
          style="left:${sceneOffsetX(node.x || 0, sceneBounds)}px;top:${sceneOffsetY(node.y || 0, sceneBounds)}px;width:${Math.max(node.width, 1)}px;height:${Math.max(node.height, 1)}px;border-radius:${radiusCss(node)};opacity:${opacity};${rotation}${clipStyle}${backdropBlur}${backgroundImage ? `background-image:${backgroundImage};background-position:${backgroundPosition};background-size:${backgroundSize};background-repeat:${backgroundRepeat};` : ''}${shadowParts.length ? `box-shadow:${shadowParts.join(', ')};` : ''}"
        ></div>
      `;
    }

    function renderVectorOverlayNode(node, selectedTrailIds, hoveredTrailIds, sceneBounds) {
      const visibleRect = visibleRectForNode(node);
      if (!visibleRect) {
        return '';
      }
      const idBase = sanitizeSvgId(`${state.pageId}-${node.id}`);
      const emphasis = state.selectedId === node.id || state.hoveredId === node.id;
      const fillBundle = renderPaintedPaths(node, node.vectorPaths || [], node.fills || [], `${idBase}-fill`, fallbackVectorColor(node, emphasis), false);
      const strokeBundle = renderPaintedPaths(node, node.strokeVectorPaths || [], node.strokes || [], `${idBase}-stroke`, fallbackVectorColor(node, emphasis), false);
      const maskNode = !node.originInstanceId ? activeMaskNode(node) : null;
      let maskMarkup = '';
      let maskDefsMarkup = '';
      let maskId = '';
      if (maskNode?.vectorPaths?.length && maskNode.visible !== false) {
        maskId = `${idBase}-mask`;
        const maskFillBundle = renderPaintedPaths(maskNode, maskNode.vectorPaths || [], maskNode.fills || [], `${maskId}-fill`, 'rgba(0, 0, 0, 1)', false);
        const maskStrokeBundle = renderPaintedPaths(maskNode, maskNode.strokeVectorPaths || [], maskNode.strokes || [], `${maskId}-stroke`, 'rgba(0, 0, 0, 1)', false);
        maskDefsMarkup = `${maskFillBundle.defsMarkup}${maskStrokeBundle.defsMarkup}`;
        const maskBody = `${maskFillBundle.bodyMarkup}${maskStrokeBundle.bodyMarkup}`;
        if (maskBody) {
          const maskDx = roundMetric((maskNode.x || 0) - (node.x || 0));
          const maskDy = roundMetric((maskNode.y || 0) - (node.y || 0));
          maskMarkup = `
            <mask id="${maskId}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="${Math.max(node.vectorViewWidth || node.width, 1)}" height="${Math.max(node.vectorViewHeight || node.height, 1)}" style="mask-type:alpha">
              <g transform="translate(${maskDx} ${maskDy})" opacity="${Math.max(Math.min(maskNode.opacity ?? 1, 1), 0)}">
                ${maskBody}
              </g>
            </mask>
          `;
        }
      }
      const defsMarkup = [fillBundle.defsMarkup, strokeBundle.defsMarkup, maskDefsMarkup, maskMarkup].filter(Boolean).join('');
      const bodyMarkup = `${fillBundle.bodyMarkup}${strokeBundle.bodyMarkup}`;

      if (!bodyMarkup) {
        return '';
      }

      const classes = ['vector-overlay-node'];
      if (state.selectedId === node.id) {
        classes.push('is-selected');
      } else if (state.hoveredId === node.id) {
        classes.push('is-hovered');
      } else if (
        (node.originInstanceId && (state.selectedId === node.originInstanceId || state.hoveredId === node.originInstanceId)) ||
        selectedTrailIds.has(node.id) ||
        hoveredTrailIds.has(node.id) ||
        node.parentId === state.selectedId ||
        node.parentId === state.hoveredId
      ) {
        classes.push('is-context');
      }

      const width = Math.max(node.width, 1);
      const height = Math.max(node.height, 1);
      const viewWidth = Math.max(node.vectorViewWidth || node.width, 1);
      const viewHeight = Math.max(node.vectorViewHeight || node.height, 1);
      const rotation = Math.abs(node.rotation || 0) > 0.01
        ? `transform:rotate(${node.rotation}deg);`
        : '';
      const opacity = Math.max(Math.min(node.opacity ?? 1, 1), 0.08);
      const clipStyle = clipInsetStyle(node);

      return `
        <svg
          class="${classes.join(' ')}"
          style="left:${sceneOffsetX(node.x || 0, sceneBounds)}px;top:${sceneOffsetY(node.y || 0, sceneBounds)}px;width:${width}px;height:${height}px;--node-opacity:${opacity};${rotation}${clipStyle}"
          viewBox="0 0 ${viewWidth} ${viewHeight}"
          preserveAspectRatio="none"
        >
          ${defsMarkup ? `<defs>${defsMarkup}</defs>` : ''}
          <g${maskId ? ` mask="url(#${maskId})"` : ''}>${bodyMarkup}</g>
        </svg>
      `;
    }

    function renderTextOverlayNode(node, selectedTrailIds, hoveredTrailIds, sceneBounds) {
      const visibleRect = visibleRectForNode(node);
      if (!visibleRect) {
        return '';
      }
      const classes = ['text-overlay-node'];
      if (state.selectedId === node.id) {
        classes.push('is-selected');
      } else if (state.hoveredId === node.id) {
        classes.push('is-hovered');
      } else if (
        (node.originInstanceId && (state.selectedId === node.originInstanceId || state.hoveredId === node.originInstanceId)) ||
        selectedTrailIds.has(node.id) ||
        hoveredTrailIds.has(node.id) ||
        node.parentId === state.selectedId ||
        node.parentId === state.hoveredId
      ) {
        classes.push('is-context');
      }

      const rotation = Math.abs(node.rotation || 0) > 0.01
        ? `transform:rotate(${node.rotation}deg);`
        : '';
      const opacity = Math.max(Math.min(node.opacity ?? 1, 1), 0.08);
      const fillPaint = visibleSolidPaint(node.fills || []) || visibleRenderablePaints(node.fills || [])[0] || null;
      const color = paintDisplayColor(fillPaint, fallbackVectorColor(node, state.selectedId === node.id || state.hoveredId === node.id));
      const horizontalAlign = textHorizontalAlign(node);
      const verticalAlign = textVerticalAlign(node);
      const fontFamily = fontFamilyCssValue(node.fontFamily);
      const fontSize = Math.max(node.fontSize || 14, 1);
      const lineHeight = lineHeightCss(node);
      const letterSpacing = letterSpacingCss(node);
      const fontWeight = fontWeightValue(node.fontStyle);
      const fontStyle = textFontStyle(node.fontStyle);
      const clipStyle = clipInsetStyle(node);
      const justifyContent = horizontalAlign === 'center'
        ? 'center'
        : horizontalAlign === 'right'
          ? 'flex-end'
          : 'flex-start';

      return `
        <div
          class="${classes.join(' ')}"
          style="left:${sceneOffsetX(node.x || 0, sceneBounds)}px;top:${sceneOffsetY(node.y || 0, sceneBounds)}px;width:${Math.max(node.width, 1)}px;height:${Math.max(node.height, 1)}px;align-items:${verticalAlign};justify-content:${justifyContent};--node-opacity:${opacity};${rotation}${clipStyle}"
        >
          <div
            class="text-overlay-content"
            style="color:${escapeHtml(color)};font-family:${escapeHtml(fontFamily)};font-size:${fontSize}px;line-height:${lineHeight};letter-spacing:${letterSpacing};font-weight:${fontWeight};font-style:${fontStyle};text-align:${horizontalAlign};"
          >${escapeHtml(node.text || '')}</div>
        </div>
      `;
    }

    function downloadCurrentFrame() {
      const page = currentPage();
      if (!page) {
        return;
      }
      const root = overlayRootNode(page) || selectedNode() || null;
      const bounds = pageBounds(page);
      const target = root && root.width && root.height
        ? {
            x: sceneOffsetX(root.x || 0, bounds),
            y: sceneOffsetY(root.y || 0, bounds),
            width: Math.max(root.width || 1, 1),
            height: Math.max(root.height || 1, 1),
            name: root.name || page.name || 'frame',
          }
        : {
            x: 0,
            y: 0,
            width: Math.max(bounds.w || 1, 1),
            height: Math.max(bounds.h || 1, 1),
            name: page.name || 'page',
          };
      const sceneRoot = document.getElementById('scene-root');
      if (!sceneRoot) {
        return;
      }
      const svgMarkup = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${target.width}" height="${target.height}" viewBox="0 0 ${target.width} ${target.height}">
          <foreignObject x="0" y="0" width="${target.width}" height="${target.height}">
            <div xmlns="http://www.w3.org/1999/xhtml" style="width:${target.width}px;height:${target.height}px;overflow:hidden;background:#eef5f8;">
              <div style="width:${bounds.w}px;height:${bounds.h}px;transform:translate(${-target.x}px, ${-target.y}px);transform-origin:top left;">
                ${sceneRoot.innerHTML}
              </div>
            </div>
          </foreignObject>
        </svg>
      `;
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${String(target.name || 'frame').replace(/[^a-zA-Z0-9._-]/g, '_')}.svg`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function fitViewport(force = false) {
      const page = currentPage();
      if (!page) {
        return;
      }
      const pageBoundsValue = pageBounds(page);
      const target = fitTarget(page, pageBoundsValue);
      const bounds = target.bounds;
      const stageRect = el.sceneStage.getBoundingClientRect();
      const paddingX = 20;
      const paddingTop = 12;
      const paddingBottom = 20;
      const fitScale = Math.max(
        Math.min(
          (stageRect.width - paddingX * 2) / bounds.w,
          (stageRect.height - paddingTop - paddingBottom) / bounds.h,
        ),
        0.05,
      );
      const shouldReset = force || state.viewport.pageId !== page.id || state.viewport.fitTargetKey !== target.key;
      state.viewport.fitScale = fitScale;
      state.viewport.pageId = page.id;
      state.viewport.fitTargetKey = target.key;
      if (shouldReset) {
        state.viewport.scale = fitScale;
        state.viewport.panX = (stageRect.width - bounds.w * fitScale) / 2 - (bounds.x || 0) * fitScale;
        state.viewport.panY = paddingTop - (bounds.y || 0) * fitScale;
      }
    }

    function updateSceneTransform() {
      const root = document.getElementById('scene-root');
      if (!root) {
        return;
      }
      root.style.transform = `translate(${state.viewport.panX}px, ${state.viewport.panY}px) scale(${state.viewport.scale})`;
      el.zoomValue.textContent = `${Math.round((state.viewport.scale / Math.max(state.viewport.fitScale, 0.001)) * 100)}%`;
    }

    function zoomAt(clientX, clientY, factor) {
      const rect = el.sceneStage.getBoundingClientRect();
      const minScale = Math.max(state.viewport.fitScale * 0.4, 0.02);
      const maxScale = Math.max(state.viewport.fitScale * 12, 1.5);
      const nextScale = Math.min(Math.max(state.viewport.scale * factor, minScale), maxScale);
      const stageX = clientX - rect.left;
      const stageY = clientY - rect.top;
      const worldX = (stageX - state.viewport.panX) / state.viewport.scale;
      const worldY = (stageY - state.viewport.panY) / state.viewport.scale;
      state.viewport.scale = nextScale;
      state.viewport.panX = stageX - worldX * nextScale;
      state.viewport.panY = stageY - worldY * nextScale;
      updateSceneTransform();
    }

    function centerNodeInViewport(node) {
      if (!node) {
        return;
      }
      const page = currentPage();
      const sceneBounds = page ? pageBounds(page) : { x: 0, y: 0 };
      const visibleRect = rectInSceneSpace(visibleRectForNode(node) || clipRectFromNode(node), sceneBounds);
      if (!visibleRect) {
        return;
      }
      const rect = el.sceneStage.getBoundingClientRect();
      const centerX = (visibleRect.x || 0) + Math.max(visibleRect.width || 1, 1) / 2;
      const centerY = (visibleRect.y || 0) + Math.max(visibleRect.height || 1, 1) / 2;
      state.viewport.panX = rect.width / 2 - centerX * state.viewport.scale;
      state.viewport.panY = rect.height / 2 - centerY * state.viewport.scale;
      updateSceneTransform();
    }

    function setHoveredNode(nextNodeId) {
      const next = nextNodeId && nodeById.has(nextNodeId) ? nextNodeId : null;
      if (state.hoveredId === next) {
        return;
      }
      state.hoveredId = next;
      renderCanvas(false);
    }

    function buildPreviewMarkup(page, bounds, overlayRoot) {
      if (!state.showPreview || data.preview?.pageId !== page.id || !data.preview?.thumbnailDataUrl) {
        return '';
      }
      if (state.overlayMode === 'frame' && overlayRoot) {
        const cropLeft = Math.max((overlayRoot.x || 0) - (bounds.x || 0), 0);
        const cropTop = Math.max((overlayRoot.y || 0) - (bounds.y || 0), 0);
        return `
          <div class="preview-crop" style="left:${sceneOffsetX(overlayRoot.x || 0, bounds)}px;top:${sceneOffsetY(overlayRoot.y || 0, bounds)}px;width:${Math.max(overlayRoot.width || 1, 1)}px;height:${Math.max(overlayRoot.height || 1, 1)}px;border-radius:${radiusCss(overlayRoot)}">
            <img
              class="scene-preview"
              src="${data.preview.thumbnailDataUrl}"
              alt="Preview"
              style="inset:auto;left:${-cropLeft}px;top:${-cropTop}px;width:${bounds.w}px;height:${bounds.h}px;object-fit:fill"
            >
          </div>
        `;
      }
      return `<img class="scene-preview" src="${data.preview.thumbnailDataUrl}" alt="Preview">`;
    }

    function renderCanvas(forceFit = false) {
      const page = currentPage();
      const selected = selectedNode();
      const hovered = hoveredNode();
      const overlayRoot = page ? overlayRootNode(page) : null;
      const fullPagePaint = page ? fullPagePaintEnabled(page) : false;
      if (!page) {
        el.pageTitle.textContent = 'No page selected';
        el.pageMeta.textContent = '';
        el.inspectorSelectionName.textContent = 'No selection';
        el.inspectorSelectionMeta.textContent = 'No page selected';
        el.fontMeta.textContent = '';
        el.inspectorBody.innerHTML = '<div class="inspector-empty">No page selected.</div>';
        el.sceneStage.innerHTML = '';
        return;
      }

      const bounds = pageBounds(page);
      fitViewport(forceFit);
      const overlayNodes = collectOverlayRenderableNodes(page);
      const paintedBoxNodes = collectPaintedBoxNodes(overlayNodes);
      const { list, selectedTrailIds, hoveredTrailIds } = collectPreviewNodes(page, bounds);
      const vectorOverlayNodes = collectVectorOverlayNodes(overlayNodes);
      const textOverlayNodes = collectTextOverlayNodes(overlayNodes);
      const previewImg = buildPreviewMarkup(page, bounds, overlayRoot);
      const paintedLayer = paintedBoxNodes.length
        ? `<div class="painted-layer-root">${paintedBoxNodes.map((node) => renderPaintedBoxNode(node, bounds)).join('')}</div>`
        : '';
      const vectorOverlays = vectorOverlayNodes.length
        ? `<div class="vector-overlay-root">${vectorOverlayNodes.map((node) => renderVectorOverlayNode(node, selectedTrailIds, hoveredTrailIds, bounds)).join('')}</div>`
        : '';
      const textOverlays = textOverlayNodes.length
        ? `<div class="text-overlay-root">${textOverlayNodes.map((node) => renderTextOverlayNode(node, selectedTrailIds, hoveredTrailIds, bounds)).join('')}</div>`
        : '';

      const renderNodes = list.map((node) => {
        const visibleRect = rectInSceneSpace(visibleRectForNode(node), bounds);
        if (!visibleRect) {
          return '';
        }
        const classes = ['node-box'];
        if (state.selectedId === node.id) classes.push('is-selected');
        else if (state.hoveredId === node.id) classes.push('is-hovered');
        else if (selectedTrailIds.has(node.id) || hoveredTrailIds.has(node.id)) classes.push('is-context');
        return `<button class="${classes.join(' ')}" data-node-id="${escapeHtml(node.id)}" style="left:${visibleRect.x}px;top:${visibleRect.y}px;width:${Math.max(visibleRect.width, 1)}px;height:${Math.max(visibleRect.height, 1)}px;border-radius:${radiusCss(node)}" title="${escapeHtml(node.name)}"><span class="node-label">${escapeHtml(node.name)} · ${escapeHtml(shortType(node.type))}</span></button>`;
      }).join('');

      const selectedVisibleRect = selected?.pageId === page.id ? rectInSceneSpace(visibleRectForNode(selected), bounds) : null;
      const selectedOutline = selected && selected.pageId === page.id && selectedVisibleRect
        ? `<div class="selection-outline" style="left:${selectedVisibleRect.x}px;top:${selectedVisibleRect.y}px;width:${Math.max(selectedVisibleRect.width, 1)}px;height:${Math.max(selectedVisibleRect.height, 1)}px;border-radius:${radiusCss(selected)}"></div>`
        : '';
      const selectedVariant = componentVariantLabel(selected);
      const hoveredVariant = componentVariantLabel(hovered);
      const focusText = selectedTextNode();
      const focusFontPrimary = focusText?.fontFamily ? primaryFontFamily(focusText.fontFamily) : null;
      const focusFontAvailability = focusText?.fontFamily ? fontAvailability(focusText.fontFamily) : null;
      const missingFonts = fontCatalog
        .filter((entry) => fontAvailability(entry.family).installed === false)
        .map((entry) => primaryFontFamily(entry.family));
      const fallbackFonts = fontCatalog
        .filter((entry) => fontAvailability(entry.family).installed === false && hasFallbackFontStack(entry.family))
        .map((entry) => primaryFontFamily(entry.family));

      el.pageTitle.textContent = page.name;
      el.pageMeta.textContent = `${fmt(page.nodeCount)} nodes · ${fmt(bounds.w)} x ${fmt(bounds.h)} page space${state.showPreview ? ' · preview guide on' : ''}${state.overlayMode === 'frame' && overlayRoot ? ` · sharp frame ${overlayRoot.name}` : ''}${fullPagePaint ? ' · full-page paint' : ''}`;

      el.sceneStage.innerHTML = `
        <div class="scene-root" id="scene-root" style="width:${bounds.w}px;height:${bounds.h}px;">
          <div class="scene-board hide-inspector${fullPagePaint ? ' is-full-paint' : ''}${state.overlayMode === 'focus' && !fullPagePaint ? ' is-focus-fit' : ''}${state.showPreview ? ' has-preview-guide' : ''}">
            ${previewImg}
            ${paintedLayer}
            ${vectorOverlays}
            ${textOverlays}
            ${renderNodes}
            ${selectedOutline}
          </div>
        </div>
      `;
      updateSceneTransform();
      const frameFitTargetId = state.overlayMode === 'frame' ? overlayRoot?.id : null;
      if (
        !fullPagePaint &&
        state.pendingCenterNodeId &&
        selected &&
        selected.id === state.pendingCenterNodeId &&
        selected.pageId === page.id &&
        selected.id !== frameFitTargetId
      ) {
        centerNodeInViewport(selected);
        state.pendingCenterNodeId = null;
      } else if (fullPagePaint) {
        state.pendingCenterNodeId = null;
      }
      renderInspector();
    }

    function render(forceFit = false) {
      renderSidebar();
      renderSidebarPanel();
      renderCanvas(forceFit);
    }

    el.pageTabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-page-id]');
      if (!button) {
        return;
      }
      state.pageId = button.dataset.pageId;
      state.hoveredId = null;
      seedExpanded(state.pageId);
      const page = currentPage();
      if (page?.topLevelIds?.[0]) {
        state.selectedId = page.topLevelIds[0];
        state.pendingScrollNodeId = state.selectedId;
        state.pendingCenterNodeId = state.selectedId;
      }
      expandSelectionTrail(state.selectedId);
      render(true);
    });

    el.searchInput.addEventListener('input', (event) => {
      state.query = (event.target.value || '').trim().toLowerCase();
      renderSidebarPanel();
    });

    function navigateSelection(nextNodeId) {
      if (!nextNodeId || !nodeById.has(nextNodeId)) {
        return;
      }
      const nextNode = nodeById.get(nextNodeId);
      if (nextNode?.pageId && nextNode.pageId !== state.pageId) {
        state.pageId = nextNode.pageId;
        seedExpanded(state.pageId);
      }
      state.hoveredId = null;
      state.selectedId = nextNodeId;
      state.pendingScrollNodeId = nextNodeId;
      state.pendingCenterNodeId = nextNodeId;
      expandSelectionTrail(nextNodeId);
      renderSidebarPanel();
      renderCanvas(false);
    }

    document.addEventListener('click', (event) => {
      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        const action = actionButton.dataset.action;
        if (action === 'collapse-all') {
          if (state.sidebarTab === 'components') {
            state.componentExpanded = new Set();
          } else if (state.sidebarTab === 'layers') {
            state.expanded = new Set();
            seedExpanded(state.pageId);
            if (state.selectedId) {
              expandSelectionTrail(state.selectedId);
            }
          }
          renderSidebarPanel();
        } else if (action === 'expand-selection' && state.selectedId) {
          if (state.sidebarTab === 'components') {
            const selectedNodeValue = selectedNode();
            const componentSet = isComponentSetNode(selectedNodeValue)
              ? selectedNodeValue
              : selectedNodeValue?.parentId
                ? nodeById.get(selectedNodeValue.parentId)
                : null;
            if (isComponentSetNode(componentSet)) {
              state.componentExpanded.add(componentSet.id);
            }
          } else if (state.sidebarTab === 'layers') {
            expandSelectionTrail(state.selectedId);
            const selected = selectedNode();
            for (const childId of childrenById.get(selected.id) || []) {
              state.expanded.add(childId);
            }
          }
          renderSidebarPanel();
        } else if (action === 'fit-canvas') {
          renderCanvas(true);
        } else if (action === 'download-frame') {
          downloadCurrentFrame();
        } else if (action === 'toggle-overlay-mode') {
          state.overlayMode = state.overlayMode === 'frame' ? 'focus' : 'frame';
          state.pendingCenterNodeId = state.selectedId;
          renderSidebar();
          renderCanvas(false);
        } else if (action === 'toggle-preview') {
          state.showPreview = !state.showPreview;
          renderSidebar();
          renderCanvas(false);
        } else if (action === 'toggle-sidebar-utilities') {
          state.sidebarUtilitiesOpen = !state.sidebarUtilitiesOpen;
          renderSidebar();
        }
      }

      const zoomButton = event.target.closest('[data-zoom]');
      if (zoomButton) {
        const rect = el.sceneStage.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        if (zoomButton.dataset.zoom === 'in') {
          zoomAt(centerX, centerY, 1.15);
        } else if (zoomButton.dataset.zoom === 'out') {
          zoomAt(centerX, centerY, 0.87);
        } else {
          renderCanvas(true);
        }
      }
    });

    el.sidebarSwitcher.addEventListener('click', (event) => {
      const button = event.target.closest('[data-sidebar-tab]');
      if (!button) {
        return;
      }
      state.sidebarTab = button.dataset.sidebarTab;
      renderSidebar();
      renderSidebarPanel();
    });

    el.sidebarPanel.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-toggle-id]');
      if (toggle) {
        event.stopPropagation();
        const nodeId = toggle.dataset.toggleId;
        if (state.expanded.has(nodeId)) {
          state.expanded.delete(nodeId);
        } else {
          state.expanded.add(nodeId);
        }
        renderSidebarPanel();
        return;
      }
      const componentToggle = event.target.closest('[data-component-toggle-id]');
      if (componentToggle) {
        event.stopPropagation();
        const componentId = componentToggle.dataset.componentToggleId;
        if (state.componentExpanded.has(componentId)) {
          state.componentExpanded.delete(componentId);
        } else {
          state.componentExpanded.add(componentId);
        }
        renderSidebarPanel();
        return;
      }
      const fontCard = event.target.closest('[data-font-sample-node-id]');
      if (fontCard?.dataset.fontSampleNodeId) {
        navigateSelection(fontCard.dataset.fontSampleNodeId);
        return;
      }
      const row = event.target.closest('[data-node-id]');
      if (row) {
        navigateSelection(row.dataset.nodeId);
      }
    });

    el.sceneStage.addEventListener('click', (event) => {
      const node = event.target.closest('[data-node-id]');
      if (!node) {
        return;
      }
      navigateSelection(node.dataset.nodeId);
    });

    el.sidebarPanel.addEventListener('pointerover', (event) => {
      const row = event.target.closest('.layer-row[data-node-id]');
      if (row) {
        setHoveredNode(row.dataset.nodeId);
      }
    });
    el.sidebarPanel.addEventListener('pointerleave', () => setHoveredNode(null));
    el.sceneStage.addEventListener('pointerover', (event) => {
      const node = event.target.closest('.node-box[data-node-id]');
      if (node) {
        setHoveredNode(node.dataset.nodeId);
      }
    });
    el.sceneStage.addEventListener('pointerleave', () => setHoveredNode(null));


    document.addEventListener('keydown', (event) => {
      const target = event.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const currentId = state.selectedId;
      const visible = state.visibleTreeIds || [];
      const index = visible.indexOf(currentId);
      if (event.key === 'ArrowDown' && index !== -1 && index < visible.length - 1) {
        event.preventDefault();
        navigateSelection(visible[index + 1]);
      } else if (event.key === 'ArrowUp' && index > 0) {
        event.preventDefault();
        navigateSelection(visible[index - 1]);
      } else if (event.key === 'ArrowRight' && currentId) {
        if (state.sidebarTab === 'components') {
          const info = componentBrowserInfoById.get(currentId);
          if (info?.kind === 'set' && info.variantIds.length && !state.componentExpanded.has(info.id)) {
            event.preventDefault();
            state.componentExpanded.add(info.id);
            renderSidebarPanel();
          } else if (info?.kind === 'set' && info.variantIds.length) {
            event.preventDefault();
            navigateSelection(info.variantIds[0]);
          }
        } else {
          const childIds = childrenById.get(currentId) || [];
          if (childIds.length && !state.expanded.has(currentId)) {
            event.preventDefault();
            state.expanded.add(currentId);
            renderSidebarPanel();
          } else if (childIds.length) {
            event.preventDefault();
            navigateSelection(childIds[0]);
          }
        }
      } else if (event.key === 'ArrowLeft' && currentId) {
        if (state.sidebarTab === 'components') {
          const currentNodeValue = nodeById.get(currentId);
          const parentSet = isComponentSetNode(currentNodeValue)
            ? currentNodeValue
            : currentNodeValue?.parentId
              ? nodeById.get(currentNodeValue.parentId)
              : null;
          if (isComponentSetNode(currentNodeValue) && state.componentExpanded.has(currentId)) {
            event.preventDefault();
            state.componentExpanded.delete(currentId);
            renderSidebarPanel();
          } else if (isComponentSetNode(parentSet) && currentNodeValue?.id !== parentSet.id) {
            event.preventDefault();
            navigateSelection(parentSet.id);
          }
        } else {
          const childIds = childrenById.get(currentId) || [];
          const currentNodeValue = nodeById.get(currentId);
          if (childIds.length && state.expanded.has(currentId)) {
            event.preventDefault();
            state.expanded.delete(currentId);
            renderSidebarPanel();
          } else if (currentNodeValue?.parentId && currentNodeValue.parentId !== state.pageId) {
            event.preventDefault();
            navigateSelection(currentNodeValue.parentId);
          }
        }
      } else if (event.key === 'Home' && visible.length) {
        event.preventDefault();
        navigateSelection(visible[0]);
      } else if (event.key === 'End' && visible.length) {
        event.preventDefault();
        navigateSelection(visible[visible.length - 1]);
      }
    });

    el.viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.08 : 0.92);
    }, { passive: false });

    el.viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('.node-box')) {
        return;
      }
      state.dragging = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        panX: state.viewport.panX,
        panY: state.viewport.panY,
      };
      el.viewport.classList.add('is-dragging');
      el.viewport.setPointerCapture(event.pointerId);
    });

    el.viewport.addEventListener('pointermove', (event) => {
      if (!state.dragging || state.dragging.pointerId !== event.pointerId) {
        return;
      }
      state.viewport.panX = state.dragging.panX + (event.clientX - state.dragging.x);
      state.viewport.panY = state.dragging.panY + (event.clientY - state.dragging.y);
      updateSceneTransform();
    });

    function endDrag(event) {
      if (!state.dragging || (event && state.dragging.pointerId !== event.pointerId)) {
        return;
      }
      state.dragging = null;
      el.viewport.classList.remove('is-dragging');
    }

    el.viewport.addEventListener('pointerup', endDrag);
    el.viewport.addEventListener('pointercancel', endDrag);
    el.viewport.addEventListener('dblclick', () => renderCanvas(true));
    window.addEventListener('resize', () => renderCanvas(true));

    render(true);
  </script>
</body>
</html>
"""
    template = template.replace("{{", "{").replace("}}", "}")
    return (
        template
        .replace("__TITLE__", viewer_data["sourceFile"])
        .replace("__FONT_FACE_CSS__", font_face_css)
        .replace("__PAYLOAD__", payload)
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate a local HTML viewer for a .fig file.")
    parser.add_argument("fig_file", nargs="?", help="Path to the .fig file. Defaults to the first .fig in the current directory.")
    parser.add_argument("-o", "--out", help="Output directory. Defaults to <fig-name>-viewer.")
    args = parser.parse_args()

    fig_path = Path(args.fig_file) if args.fig_file else pick_default_fig()
    if not fig_path.exists():
        print(f"File not found: {fig_path}", file=sys.stderr)
        return 1

    node_binary = shutil.which("node")
    if not node_binary:
        print("Node.js is required to decode the fig-kiwi message.", file=sys.stderr)
        return 1

    helper = Path(__file__).with_name("parse_canvas.cjs")
    if not helper.exists():
        print(f"Missing helper script: {helper}", file=sys.stderr)
        return 1

    out_dir = Path(args.out) if args.out else Path(f"{fig_path.stem}-viewer")
    assets_dir = out_dir / "assets"
    fonts_dir = assets_dir / "fonts"
    images_dir = assets_dir / "images"
    summary_path = out_dir / "summary.json"
    preview_path = assets_dir / "thumbnail.bin"
    out_dir.mkdir(parents=True, exist_ok=True)
    fonts_dir.mkdir(parents=True, exist_ok=True)
    images_dir.mkdir(parents=True, exist_ok=True)

    fig_format = sniff_fig_format(fig_path)
    if fig_format == "unknown":
        print("Unsupported .fig file format. Expected a zipped Figma export or a fig-kiwi archive.", file=sys.stderr)
        return 1

    meta: dict = {}
    image_map: dict[str, str] = {}
    thumbnail: bytes | None = None
    decoder_input = fig_path

    if fig_format == "zip_bundle":
        with zipfile.ZipFile(fig_path, "r") as archive:
            names = archive.namelist()
            if "canvas.fig" not in names or "meta.json" not in names or "thumbnail.png" not in names:
                print("The .fig archive is missing one of canvas.fig, meta.json, or thumbnail.png.", file=sys.stderr)
                return 1

            canvas_path = out_dir / "canvas.fig"
            canvas_bytes = archive.read("canvas.fig")
            canvas_path.write_bytes(canvas_bytes)
            decoder_input = canvas_path
            meta = json.loads(archive.read("meta.json"))
            thumbnail = archive.read("thumbnail.png")

            for name in names:
                if not name.startswith("images/") or name.endswith("/"):
                    continue
                image_hash = name.split("/")[-1]
                image_bytes = archive.read(name)
                ext = guess_extension(image_bytes)
                target_name = f"{image_hash}{ext}"
                target_path = images_dir / target_name
                target_path.write_bytes(image_bytes)
                image_map[image_hash] = f"assets/images/{target_name}"

    summary = run_decoder(node_binary, helper, decoder_input, summary_path, images_dir, preview_path)

    if fig_format != "zip_bundle":
        image_map = summary.get("extractedImageMap", {}) or {}
        if preview_path.exists():
            thumbnail = preview_path.read_bytes()

    render_coordinates = meta.get("client_meta", {}).get("render_coordinates", {})
    preview_page = None
    if summary.get("pages"):
        if render_coordinates:
            preview_page = min(summary["pages"], key=lambda page: page_distance(page, render_coordinates))
        else:
            preview_page = pick_preview_page(summary["pages"])

    preview_bounds = render_coordinates if render_coordinates else preview_bounds_for_page(preview_page)
    font_usage = collect_font_usage(summary)
    font_assets, embedded_font_families = prepare_embedded_fonts(font_usage, fonts_dir)
    font_face_css = build_font_face_css(font_assets)

    viewer_data = summary
    viewer_data["sourceFile"] = fig_path.name
    viewer_data["embeddedFontFamilies"] = embedded_font_families
    viewer_data["fontStacks"] = build_font_stacks(font_usage)
    viewer_data["meta"] = meta
    viewer_data["imageMap"] = image_map
    viewer_data["installedFontFamilies"] = detect_installed_font_families()
    viewer_data["preview"] = {
        "pageId": preview_page.get("id") if preview_page else None,
        "bounds": preview_bounds,
        "thumbnailDataUrl": data_url(thumbnail, guess_mime_type(thumbnail)) if thumbnail else None,
    }

    html_path = out_dir / "index.html"
    html_path.write_text(build_html(viewer_data, font_face_css=font_face_css), encoding="utf-8")

    print(f"Viewer written to {html_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
