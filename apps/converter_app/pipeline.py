from __future__ import annotations

import json
import re
import shutil
import sys
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from figma9 import (  # noqa: E402
    build_font_face_css,
    build_font_stacks,
    collect_font_usage,
    data_url,
    detect_installed_font_families,
    guess_extension,
    guess_mime_type,
    page_distance,
    pick_preview_page,
    prepare_embedded_fonts,
    preview_bounds_for_page,
    find_decoder_node_binary,
    run_decoder,
    sniff_fig_format,
)

from .manifest_compatibility import build_conversion_provenance


HELPER = ROOT / "parse_canvas.cjs"
_INSTALLED_FONT_CACHE: list[str] | None = None
_BROWSER_MANIFEST_INDEX_NAME = "manifest.browser.json"
_BROWSER_MANIFEST_SHARDS_DIR = "manifest-nodes"
_BROWSER_MANIFEST_INITIAL_NODES_PER_SHARD = 4096
_BROWSER_MANIFEST_MAX_SHARD_BYTES = 16 * 1024 * 1024
_BROWSER_MANIFEST_MAX_SOURCE_BYTES = 1024 * 1024 * 1024
MAX_FIG_BUNDLE_BYTES = 1024 * 1024 * 1024
MAX_FIG_BUNDLE_MEMBER_BYTES = 256 * 1024 * 1024
MAX_FIG_BUNDLE_METADATA_BYTES = 8 * 1024 * 1024
MAX_FIG_BUNDLE_FILES = 10_000


class FigArchiveError(ValueError):
    """A native .fig ZIP is unsafe to expand or has invalid bundle metadata."""


def validate_fig_bundle_archive(archive: zipfile.ZipFile) -> None:
    """Bound expanded work before the first archive member is read.

    HTTP upload limits apply to compressed bytes. A very small upload can
    otherwise allocate gigabytes in archive.read() before the decoder starts.
    Raw fig-kiwi and legacy inputs do not pass through this ZIP-only guard.
    """
    members = archive.infolist()
    if len(members) > MAX_FIG_BUNDLE_FILES:
        raise FigArchiveError("The .fig archive contains too many entries (limit: 10,000).")
    total_bytes = 0
    required = {"canvas.fig", "meta.json", "thumbnail.png"}
    seen_required: set[str] = set()
    for member in members:
        if member.filename in required:
            if member.filename in seen_required:
                raise FigArchiveError("The .fig archive contains duplicate required entries.")
            seen_required.add(member.filename)
        member_limit = MAX_FIG_BUNDLE_METADATA_BYTES if member.filename == "meta.json" else MAX_FIG_BUNDLE_MEMBER_BYTES
        if member.file_size > member_limit:
            raise FigArchiveError("A .fig archive entry exceeds the expanded-size safety limit.")
        total_bytes += member.file_size
        if total_bytes > MAX_FIG_BUNDLE_BYTES:
            raise FigArchiveError("The .fig archive exceeds the 1 GiB expanded-size safety limit.")
        if member.flag_bits & 0x1:
            raise FigArchiveError("Encrypted .fig archives are not supported.")
    if seen_required != required:
        raise FigArchiveError("The .fig archive is missing one of canvas.fig, meta.json, or thumbnail.png.")


def read_fig_bundle_member(archive: zipfile.ZipFile, name: str) -> bytes:
    member = archive.getinfo(name)
    limit = MAX_FIG_BUNDLE_METADATA_BYTES if name == "meta.json" else MAX_FIG_BUNDLE_MEMBER_BYTES
    if member.file_size > limit:
        raise FigArchiveError("A .fig archive entry exceeds the expanded-size safety limit.")
    # Give the decompressor an explicit read budget even when a hostile ZIP's
    # declared size does not match its compressed stream. read() with no size
    # would ask ZipExtFile to expand much larger chunks before checking CRC.
    with archive.open(member) as stream:
        content = stream.read(member.file_size + 1)
    if len(content) > limit:
        raise FigArchiveError("A .fig archive entry exceeds the expanded-size safety limit.")
    return content


@dataclass
class ConversionResult:
    job_dir: Path
    manifest_path: Path
    summary_path: Path
    manifest: dict[str, Any]


def write_browser_manifest_transport(
    manifest: dict[str, Any],
    job_dir: Path,
    public_base_url: str,
    *,
    max_shard_bytes: int = _BROWSER_MANIFEST_MAX_SHARD_BYTES,
    initial_nodes_per_shard: int = _BROWSER_MANIFEST_INITIAL_NODES_PER_SHARD,
) -> Path:
    """Write a browser-safe manifest index plus bounded node-array shards.

    Chromium cannot turn a JSON response larger than its maximum JavaScript
    string length into `Response.json()`. Keep the canonical manifest intact
    for API validation and exports, while giving the viewer an equivalent
    transport whose individual JSON responses stay comfortably below that
    engine boundary.
    """
    if max_shard_bytes <= 2:
        raise ValueError("max_shard_bytes must leave room for a JSON array")
    if initial_nodes_per_shard <= 0:
        raise ValueError("initial_nodes_per_shard must be positive")

    nodes = manifest.get("nodes")
    if not isinstance(nodes, list):
        raise ValueError("manifest nodes must be an array")

    shards_dir = job_dir / _BROWSER_MANIFEST_SHARDS_DIR
    shards_dir.mkdir(parents=True, exist_ok=True)
    shard_urls: list[str] = []

    def write_range(start: int, end: int) -> None:
        encoded = json.dumps(
            nodes[start:end],
            ensure_ascii=True,
            separators=(",", ":"),
        )
        encoded_bytes = encoded.encode("utf-8")
        if len(encoded_bytes) > max_shard_bytes:
            if end - start <= 1:
                raise ValueError(
                    f"manifest node {start} exceeds browser shard limit "
                    f"of {max_shard_bytes} bytes"
                )
            midpoint = start + ((end - start) // 2)
            write_range(start, midpoint)
            write_range(midpoint, end)
            return

        shard_name = f"{len(shard_urls):05d}.json"
        (shards_dir / shard_name).write_bytes(encoded_bytes)
        shard_urls.append(
            public_url(
                public_base_url,
                f"{_BROWSER_MANIFEST_SHARDS_DIR}/{shard_name}",
            )
        )

    for start in range(0, len(nodes), initial_nodes_per_shard):
        write_range(start, min(start + initial_nodes_per_shard, len(nodes)))

    browser_payload = dict(manifest)
    browser_payload.pop("nodes", None)
    index = {
        "transport": "figmig-browser-manifest-v1",
        "nodeCount": len(nodes),
        "nodeShards": shard_urls,
        "manifest": browser_payload,
    }
    index_path = job_dir / _BROWSER_MANIFEST_INDEX_NAME
    pending_index_path = job_dir / f"{_BROWSER_MANIFEST_INDEX_NAME}.pending"
    pending_index_path.write_text(
        json.dumps(index, ensure_ascii=True, separators=(",", ":")),
        encoding="utf-8",
    )
    pending_index_path.replace(index_path)
    return index_path


def ensure_browser_manifest_transport(
    job_dir: Path,
    public_base_url: str,
    *,
    max_source_bytes: int = _BROWSER_MANIFEST_MAX_SOURCE_BYTES,
) -> Path:
    """Backfill browser-safe transport for a persisted pre-transport job."""
    index_path = job_dir / _BROWSER_MANIFEST_INDEX_NAME
    if index_path.is_file():
        return index_path

    manifest_path = job_dir / "manifest.json"
    manifest_size = manifest_path.stat().st_size
    if manifest_size > max_source_bytes:
        raise ValueError(
            f"canonical manifest exceeds browser transport source limit "
            f"of {max_source_bytes} bytes"
        )

    with manifest_path.open("r", encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    if not isinstance(manifest, dict):
        raise ValueError("canonical manifest must be an object")
    return write_browser_manifest_transport(manifest, job_dir, public_base_url)


def public_url(base_url: str, relative_path: str) -> str:
    cleaned_base = base_url.rstrip("/")
    parts = [quote(part) for part in relative_path.split("/") if part]
    if not parts:
        return cleaned_base
    return f"{cleaned_base}/{'/'.join(parts)}"


def absolutize_font_assets(font_assets: list[dict[str, Any]], base_url: str) -> list[dict[str, Any]]:
    resolved_assets: list[dict[str, Any]] = []
    for asset in font_assets:
        resolved = dict(asset)
        resolved["url"] = public_url(base_url, str(asset["url"]))
        resolved_assets.append(resolved)
    return resolved_assets


def absolutize_image_map(image_map: dict[str, str], base_url: str) -> dict[str, str]:
    return {
        image_ref: public_url(base_url, asset_path)
        for image_ref, asset_path in image_map.items()
    }


def extract_zip_media_assets(
    archive: zipfile.ZipFile,
    images_dir: Path,
    videos_dir: Path,
) -> dict[str, str]:
    """Extract Figma's hash-addressed image and video bundle assets.

    `imageMap` is the viewer's historical unified media lookup, so video hashes
    intentionally join image hashes in the returned map. Each archive member is
    reduced to its basename before writing, keeping extraction inside the
    dedicated asset directories.
    """
    media_map: dict[str, str] = {}
    for name in archive.namelist():
        if name.endswith("/"):
            continue
        asset_kind = ""
        target_dir: Path | None = None
        if name.startswith("images/"):
            asset_kind = "images"
            target_dir = images_dir
        elif name.startswith("videos/"):
            asset_kind = "videos"
            target_dir = videos_dir
        if not asset_kind or target_dir is None:
            continue

        asset_hash = Path(name).name
        if not asset_hash or not re.fullmatch(r"[A-Za-z0-9._-]+", asset_hash):
            continue
        asset_bytes = read_fig_bundle_member(archive, name)
        ext = guess_extension(asset_bytes)
        target_name = f"{asset_hash}{ext}"
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / target_name).write_bytes(asset_bytes)
        media_map[asset_hash] = f"assets/{asset_kind}/{target_name}"
    return media_map


def collect_image_refs(summary: dict[str, Any]) -> set[str]:
    refs: set[str] = set()
    pending: list[Any] = list(summary.get("nodes", []) or [])
    while pending:
        value = pending.pop()
        if isinstance(value, list):
            pending.extend(value)
            continue
        if not isinstance(value, dict):
            continue
        if value.get("type") == "IMAGE":
            for ref_key in ("imageRef", "imageHash"):
                ref = value.get(ref_key)
                if isinstance(ref, str) and ref:
                    refs.add(ref)
        pending.extend(value.values())
    return refs


def collect_image_metadata(summary: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Collect the public metadata needed to validate or recover image assets."""
    metadata: dict[str, dict[str, Any]] = {}
    pending: list[Any] = list(summary.get("nodes", []) or [])
    while pending:
        value = pending.pop()
        if isinstance(value, list):
            pending.extend(value)
            continue
        if not isinstance(value, dict):
            continue
        if value.get("type") == "IMAGE":
            refs = {
                ref
                for ref_key in ("imageRef", "imageHash")
                if isinstance((ref := value.get(ref_key)), str) and ref
            }
            for image_ref in refs:
                current = metadata.setdefault(image_ref, {})
                for key in ("imageName", "originalImageWidth", "originalImageHeight"):
                    if key not in current and value.get(key) is not None:
                        current[key] = value[key]
        pending.extend(value.values())
    return metadata


def jpeg_dimensions(data: bytes) -> tuple[int, int] | None:
    """Read JPEG dimensions without adding a heavyweight image dependency."""
    if len(data) < 4 or not data.startswith(b"\xff\xd8"):
        return None
    start_of_frame_markers = {
        0xC0,
        0xC1,
        0xC2,
        0xC3,
        0xC5,
        0xC6,
        0xC7,
        0xC9,
        0xCA,
        0xCB,
        0xCD,
        0xCE,
        0xCF,
    }
    offset = 2
    while offset + 1 < len(data):
        if data[offset] != 0xFF:
            offset += 1
            continue
        while offset < len(data) and data[offset] == 0xFF:
            offset += 1
        if offset >= len(data):
            break
        marker = data[offset]
        offset += 1
        if marker in (0xD8, 0xD9):
            continue
        if marker == 0xDA or offset + 2 > len(data):
            break
        segment_length = int.from_bytes(data[offset : offset + 2], "big")
        if segment_length < 2 or offset + segment_length > len(data):
            break
        if marker in start_of_frame_markers and segment_length >= 7:
            height = int.from_bytes(data[offset + 3 : offset + 5], "big")
            width = int.from_bytes(data[offset + 5 : offset + 7], "big")
            return (width, height) if width > 0 and height > 0 else None
        offset += segment_length
    return None


def jpeg_is_incomplete(data: bytes) -> bool:
    if not data.startswith(b"\xff\xd8\xff"):
        return False
    return not data.rstrip(b"\x00\t\n\r ").endswith(b"\xff\xd9")


def unsplash_photo_id(image_name: Any) -> str | None:
    match = re.search(
        r"(?:^|[-_])([A-Za-z0-9_-]{11})-unsplash(?:\.[A-Za-z0-9]+)?$",
        str(image_name or "").strip(),
    )
    return match.group(1) if match else None


def _download_external_image(url: str, timeout: float) -> bytes:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "figmig-local-viewer/1.0"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        data = response.read((32 * 1024 * 1024) + 1)
    if len(data) > 32 * 1024 * 1024:
        raise ValueError("recovered image exceeds the 32 MiB safety limit")
    return data


def repair_incomplete_image_assets(
    summary: dict[str, Any],
    image_map: dict[str, str],
    job_dir: Path,
    images_dir: Path,
    *,
    fetcher: Any = None,
    timeout: float = 12.0,
) -> list[dict[str, Any]]:
    """Recover provably truncated public-source images without touching valid assets.

    Figma local copies can contain a JPEG cut off at an exact byte ceiling. Browsers
    still decode that file, filling the missing scanlines with a flat gray tail, so a
    normal load-error fallback never runs. If the decoded paint names an Unsplash
    source, its stable photo id gives us a bounded, deterministic recovery path.
    """
    metadata_by_ref = collect_image_metadata(summary)
    resolved_images_dir = images_dir.resolve()
    download = fetcher or _download_external_image
    repairs: list[dict[str, Any]] = []

    for image_ref, metadata in metadata_by_ref.items():
        asset_path = image_map.get(image_ref)
        if not asset_path:
            continue
        target_path = (job_dir / asset_path).resolve()
        try:
            target_path.relative_to(resolved_images_dir)
        except ValueError:
            continue
        if not target_path.is_file():
            continue

        original_bytes = target_path.read_bytes()
        if not jpeg_is_incomplete(original_bytes):
            continue
        photo_id = unsplash_photo_id(metadata.get("imageName"))
        if not photo_id:
            continue

        decoded_dimensions = jpeg_dimensions(original_bytes)
        expected_width = int(metadata.get("originalImageWidth") or (decoded_dimensions or (0, 0))[0])
        expected_height = int(metadata.get("originalImageHeight") or (decoded_dimensions or (0, 0))[1])
        if expected_width <= 0 or expected_height <= 0:
            continue
        query = urllib.parse.urlencode(
            {
                "force": "true",
                "w": expected_width,
                "h": expected_height,
                "q": 100,
                "fit": "scale",
            }
        )
        recovery_url = f"https://unsplash.com/photos/{urllib.parse.quote(photo_id, safe='')}/download?{query}"

        try:
            recovered_bytes = download(recovery_url, timeout)
            recovered_dimensions = jpeg_dimensions(recovered_bytes)
            if jpeg_is_incomplete(recovered_bytes) or recovered_dimensions is None:
                raise ValueError("recovery response is not a complete JPEG")
            if recovered_dimensions != (expected_width, expected_height):
                raise ValueError(
                    "recovery dimensions "
                    f"{recovered_dimensions[0]}x{recovered_dimensions[1]} do not match "
                    f"{expected_width}x{expected_height}"
                )
        except Exception as error:  # Network recovery is best-effort by design.
            print(
                f"Warning: could not recover truncated public image {image_ref}: {error}",
                file=sys.stderr,
            )
            continue

        target_path.write_bytes(recovered_bytes)
        repairs.append(
            {
                "imageRef": image_ref,
                "provider": "unsplash",
                "sourceId": photo_id,
                "width": recovered_dimensions[0],
                "height": recovered_dimensions[1],
                "originalBytes": len(original_bytes),
                "recoveredBytes": len(recovered_bytes),
            }
        )

    return repairs


def hydrate_missing_image_assets(
    image_refs: set[str],
    image_map: dict[str, str],
    job_dir: Path,
    images_dir: Path,
) -> dict[str, str]:
    missing_refs = sorted(ref for ref in image_refs if ref not in image_map)
    if not missing_refs:
        return image_map

    resolved = dict(image_map)
    still_missing: list[str] = []
    for image_ref in missing_refs:
        matches = sorted(images_dir.glob(f"{image_ref}.*"))
        if matches:
            resolved[image_ref] = f"assets/images/{matches[0].name}"
        else:
            still_missing.append(image_ref)

    if not still_missing:
        return resolved

    jobs_root = job_dir.parent
    source_dirs = [
        path
        for path in jobs_root.glob("*/assets/images")
        if path.is_dir() and path.resolve() != images_dir.resolve()
    ]
    if not source_dirs:
        return resolved

    images_dir.mkdir(parents=True, exist_ok=True)
    for image_ref in still_missing:
        for source_dir in source_dirs:
            matches = sorted(source_dir.glob(f"{image_ref}.*"))
            if not matches:
                continue
            source_path = matches[0]
            target_path = images_dir / source_path.name
            if not target_path.exists():
                shutil.copyfile(source_path, target_path)
            resolved[image_ref] = f"assets/images/{target_path.name}"
            break
    return resolved


def build_import_integrity_report(
    image_refs: set[str],
    image_map: dict[str, str],
    job_dir: Path,
) -> dict[str, Any]:
    """Describe missing source images without making the viewer rediscover them via 404s.

    A Figma archive can legally decode while omitting files referenced by IMAGE
    paints. The legacy viewer guessed ``assets/images/<ref>.png`` for every
    unmapped ref, which turned a known source-integrity problem into repeated
    network errors with no user-visible explanation. Keep the report compact,
    deterministic, and free of host filesystem paths so it is safe to persist
    in the public manifest.
    """

    resolved_job_dir = job_dir.resolve()
    missing_assets: list[dict[str, str]] = []
    resolved_count = 0

    for image_ref in sorted(image_refs):
        asset_path = str(image_map.get(image_ref) or "").strip()
        if not asset_path:
            missing_assets.append(
                {
                    "assetType": "image",
                    "assetRef": image_ref,
                    "reason": "source_missing",
                }
            )
            continue

        try:
            target_path = (resolved_job_dir / asset_path).resolve()
            target_path.relative_to(resolved_job_dir)
        except (OSError, ValueError):
            target_path = None

        if target_path is None or not target_path.is_file():
            missing_assets.append(
                {
                    "assetType": "image",
                    "assetRef": image_ref,
                    "reason": "converter_output_missing",
                }
            )
            continue
        resolved_count += 1

    return {
        "status": "degraded" if missing_assets else "complete",
        "referencedImageCount": len(image_refs),
        "resolvedImageCount": resolved_count,
        "missingAssets": missing_assets,
    }


def convert_fig_to_manifest(
    fig_path: Path,
    job_dir: Path,
    public_base_url: str,
    *,
    detect_fonts: bool = True,
    recover_public_images: bool = True,
) -> ConversionResult:
    if not fig_path.exists():
        raise FileNotFoundError(f"File not found: {fig_path}")

    node_binary = find_decoder_node_binary()
    if not node_binary:
        raise RuntimeError("Node.js is required to decode the fig-kiwi message.")
    if not HELPER.exists():
        raise FileNotFoundError(f"Missing decoder helper: {HELPER}")

    assets_dir = job_dir / "assets"
    fonts_dir = assets_dir / "fonts"
    images_dir = assets_dir / "images"
    videos_dir = assets_dir / "videos"
    input_dir = job_dir / "input"
    summary_path = job_dir / "summary.json"
    manifest_path = job_dir / "manifest.json"
    preview_path = assets_dir / "thumbnail.bin"

    job_dir.mkdir(parents=True, exist_ok=True)
    assets_dir.mkdir(parents=True, exist_ok=True)
    fonts_dir.mkdir(parents=True, exist_ok=True)
    images_dir.mkdir(parents=True, exist_ok=True)
    videos_dir.mkdir(parents=True, exist_ok=True)
    input_dir.mkdir(parents=True, exist_ok=True)

    fig_format = sniff_fig_format(fig_path)
    if fig_format == "unknown":
        raise RuntimeError(
            "Unsupported .fig file format. Expected a zipped Figma export or a fig-kiwi archive."
        )

    meta: dict[str, Any] = {}
    image_map: dict[str, str] = {}
    thumbnail: bytes | None = None
    decoder_input = fig_path

    if fig_format == "zip_bundle":
        with zipfile.ZipFile(fig_path, "r") as archive:
            validate_fig_bundle_archive(archive)

            canvas_path = input_dir / "canvas.fig"
            canvas_path.write_bytes(read_fig_bundle_member(archive, "canvas.fig"))
            decoder_input = canvas_path
            try:
                meta = json.loads(read_fig_bundle_member(archive, "meta.json"))
            except (UnicodeError, ValueError) as exc:
                raise FigArchiveError("The .fig archive metadata is not valid JSON.") from exc
            if not isinstance(meta, dict):
                raise FigArchiveError("The .fig archive metadata must be a JSON object.")
            thumbnail = read_fig_bundle_member(archive, "thumbnail.png")

            image_map.update(extract_zip_media_assets(archive, images_dir, videos_dir))

    summary = run_decoder(node_binary, HELPER, decoder_input, summary_path, images_dir, preview_path)

    if fig_format != "zip_bundle":
        image_map = summary.get("extractedImageMap", {}) or {}
        if preview_path.exists():
            thumbnail = preview_path.read_bytes()

    image_refs = collect_image_refs(summary)
    image_map = hydrate_missing_image_assets(image_refs, image_map, job_dir, images_dir)
    recovered_image_assets = repair_incomplete_image_assets(summary, image_map, job_dir, images_dir) \
        if recover_public_images else []
    import_integrity = build_import_integrity_report(image_refs, image_map, job_dir)

    render_coordinates = meta.get("client_meta", {}).get("render_coordinates", {})
    preview_page = None
    if summary.get("pages"):
        if render_coordinates:
            preview_page = min(summary["pages"], key=lambda page: page_distance(page, render_coordinates))
        else:
            preview_page = pick_preview_page(summary["pages"])

    preview_bounds = render_coordinates if render_coordinates else preview_bounds_for_page(preview_page)
    font_usage = collect_font_usage(summary)
    raw_font_assets, embedded_font_families = prepare_embedded_fonts(font_usage, fonts_dir)
    font_assets = absolutize_font_assets(raw_font_assets, public_base_url)

    thumbnail_public_url: str | None = None
    if thumbnail:
        ext = guess_extension(thumbnail) or ".png"
        thumb_path = assets_dir / f"thumbnail{ext}"
        thumb_path.write_bytes(thumbnail)
        thumbnail_public_url = public_url(public_base_url, f"assets/thumbnail{ext}")

    manifest = dict(summary)
    manifest["sourceFile"] = fig_path.name
    manifest["meta"] = meta
    manifest["imageMap"] = absolutize_image_map(image_map, public_base_url)
    manifest["importIntegrity"] = import_integrity
    manifest["embeddedFontFamilies"] = embedded_font_families
    manifest["fontStacks"] = build_font_stacks(font_usage)
    manifest["fontFaceCss"] = build_font_face_css(font_assets)
    manifest["installedFontFamilies"] = installed_font_families(detect_fonts)
    manifest["preview"] = {
        "pageId": preview_page.get("id") if preview_page else None,
        "bounds": preview_bounds,
        "thumbnailDataUrl": data_url(thumbnail, guess_mime_type(thumbnail)) if thumbnail else None,
        "thumbnailUrl": thumbnail_public_url,
    }
    if thumbnail_public_url:
        manifest["thumbnailUrl"] = thumbnail_public_url
    if recovered_image_assets:
        manifest["recoveredImageAssets"] = recovered_image_assets
    # `schemaVersion` is the canonical cross-service contract consumed by the
    # Rust import/export stack. Keep `manifestVersion` as a compatibility alias
    # for viewer builds and persisted jobs created before the backend contract
    # was formalized.
    manifest["schemaVersion"] = 1
    manifest["manifestVersion"] = 1
    manifest["conversion"] = build_conversion_provenance(
        converter_path=Path(__file__).resolve(),
        parser_path=HELPER,
    )
    manifest["assetsBaseUrl"] = public_url(public_base_url, "assets")

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=True), encoding="utf-8")
    write_browser_manifest_transport(manifest, job_dir, public_base_url)
    return ConversionResult(
        job_dir=job_dir,
        manifest_path=manifest_path,
        summary_path=summary_path,
        manifest=manifest,
    )


def installed_font_families(detect_fonts: bool) -> list[str]:
    global _INSTALLED_FONT_CACHE

    if not detect_fonts:
        return []
    if _INSTALLED_FONT_CACHE is None:
        _INSTALLED_FONT_CACHE = detect_installed_font_families()
    return list(_INSTALLED_FONT_CACHE)
