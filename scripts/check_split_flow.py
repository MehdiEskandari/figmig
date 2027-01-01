#!/usr/bin/env python3
from __future__ import annotations

import shutil
import sys
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from apps.converter_app.pipeline import (
    collect_image_refs,
    convert_fig_to_manifest,
    extract_zip_media_assets,
    jpeg_dimensions,
    jpeg_is_incomplete,
    repair_incomplete_image_assets,
)
from apps.converter_app.manifest_compatibility import analyze_manifest_compatibility
from apps.converter_app.server import normalize_public_base_url, parse_single_byte_range
from figma9 import font_stack_for_family, guess_extension, guess_mime_type


FIXTURES = (
    ROOT / "DUXFLIX.fig",
    ROOT / "airbnb.fig",
)


def check_zip_video_asset_extraction() -> None:
    image_hash = "a" * 40
    mp4_hash = "b" * 40
    webm_hash = "c" * 40
    poster = b"\x89PNG\r\n\x1a\n" + b"poster"
    mp4_video = b"\x00\x00\x00\x18ftypmp42" + b"video"
    webm_video = b"\x1a\x45\xdf\xa3" + b"webm-video"
    if (
        guess_extension(mp4_video) != ".mp4"
        or guess_mime_type(mp4_video) != "video/mp4"
    ):
        raise AssertionError("ISO-BMFF video sniffing drifted")
    if (
        guess_extension(webm_video) != ".webm"
        or guess_mime_type(webm_video) != "video/webm"
    ):
        raise AssertionError("WebM video sniffing drifted")

    with tempfile.TemporaryDirectory(prefix="figma-viewer-video-assets-") as tmp_dir:
        root = Path(tmp_dir)
        archive_path = root / "media.fig"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr(f"images/{image_hash}", poster)
            archive.writestr(f"videos/{mp4_hash}", mp4_video)
            archive.writestr(f"videos/{webm_hash}", webm_video)
        images_dir = root / "assets" / "images"
        videos_dir = root / "assets" / "videos"
        with zipfile.ZipFile(archive_path, "r") as archive:
            media_map = extract_zip_media_assets(archive, images_dir, videos_dir)

        expected = {
            image_hash: f"assets/images/{image_hash}.png",
            mp4_hash: f"assets/videos/{mp4_hash}.mp4",
            webm_hash: f"assets/videos/{webm_hash}.webm",
        }
        if media_map != expected:
            raise AssertionError(f"zip media map drifted: {media_map}")
        if (images_dir / f"{image_hash}.png").read_bytes() != poster:
            raise AssertionError("poster image bytes were not preserved")
        if (videos_dir / f"{mp4_hash}.mp4").read_bytes() != mp4_video:
            raise AssertionError("MP4 video bytes were not preserved")
        if (videos_dir / f"{webm_hash}.webm").read_bytes() != webm_video:
            raise AssertionError("WebM video bytes were not preserved")


def check_nested_image_ref_collection() -> None:
    summary = {
        "nodes": [
            {
                "fills": [{"type": "IMAGE", "imageRef": "direct-fill"}],
                "instanceOverrides": [
                    {
                        "fills": [{"type": "IMAGE", "imageHash": "override-fill"}],
                        "strokes": [{"type": "SOLID", "imageRef": "not-an-image"}],
                    }
                ],
                "instanceDerived": [
                    {"strokes": [{"type": "IMAGE", "imageRef": "derived-stroke"}]}
                ],
            }
        ]
    }
    actual = collect_image_refs(summary)
    expected = {"direct-fill", "override-fill", "derived-stroke"}
    if actual != expected:
        raise AssertionError(f"nested image refs were not collected: {actual}")


def minimal_jpeg(width: int, height: int) -> bytes:
    return (
        b"\xff\xd8"
        b"\xff\xc0\x00\x11\x08"
        + height.to_bytes(2, "big")
        + width.to_bytes(2, "big")
        + b"\x03\x01\x11\x00\x02\x11\x00\x03\x11\x00"
        + b"\xff\xd9"
    )


def check_incomplete_unsplash_recovery() -> None:
    image_ref = "image-hash"
    width = 2731
    height = 4096
    complete = minimal_jpeg(width, height)
    incomplete = complete[:-2]
    if not jpeg_is_incomplete(incomplete):
        raise AssertionError("truncated JPEG should be detected before browser decode")
    if jpeg_dimensions(incomplete) != (width, height):
        raise AssertionError("JPEG dimensions should survive a missing EOI marker")

    summary = {
        "nodes": [
            {
                "fills": [
                    {
                        "type": "IMAGE",
                        "imageRef": image_ref,
                        "imageName": "brooke-lark-oaz0raysASk-unsplash",
                        "originalImageWidth": width,
                        "originalImageHeight": height,
                    }
                ]
            }
        ]
    }
    with tempfile.TemporaryDirectory(prefix="figma-viewer-image-recovery-") as tmp_dir:
        job_dir = Path(tmp_dir)
        images_dir = job_dir / "assets" / "images"
        images_dir.mkdir(parents=True)
        target_path = images_dir / f"{image_ref}.jpg"
        target_path.write_bytes(incomplete)
        fetch_calls: list[tuple[str, float]] = []

        def fetcher(url: str, timeout: float) -> bytes:
            fetch_calls.append((url, timeout))
            return complete

        repairs = repair_incomplete_image_assets(
            summary,
            {image_ref: f"assets/images/{image_ref}.jpg"},
            job_dir,
            images_dir,
            fetcher=fetcher,
        )
        if len(repairs) != 1 or target_path.read_bytes() != complete:
            raise AssertionError(f"truncated public image was not repaired: {repairs}")
        if (
            len(fetch_calls) != 1
            or "oaz0raysASk" not in fetch_calls[0][0]
            or "w=2731" not in fetch_calls[0][0]
            or "h=4096" not in fetch_calls[0][0]
            or "q=100" not in fetch_calls[0][0]
            or "fit=scale" not in fetch_calls[0][0]
        ):
            raise AssertionError(f"recovery did not use the stable Unsplash id: {fetch_calls}")


def check_sf_symbol_font_fallback() -> None:
    stack = font_stack_for_family("SF Pro Text")
    if stack[:2] != ["SF Pro Text", "SF Pro Display"]:
        raise AssertionError(f"SF Symbol-compatible fallback order drifted: {stack}")


def check_converter_public_base_url() -> None:
    actual = normalize_public_base_url(" https://figmig.example:8443/ ")
    if actual != "https://figmig.example:8443":
        raise AssertionError(f"converter public base URL normalized incorrectly: {actual}")

    invalid_values = (
        "127.0.0.1:8123",
        "ftp://figmig.example",
        "https://user:password@figmig.example",
        "https://figmig.example/subpath",
        "https://figmig.example?debug=1",
    )
    for invalid_value in invalid_values:
        try:
            normalize_public_base_url(invalid_value)
        except ValueError:
            continue
        raise AssertionError(f"unsafe public base URL was accepted: {invalid_value}")


def check_http_byte_range_parser() -> None:
    assert parse_single_byte_range(None, 100) is None
    assert parse_single_byte_range("bytes=10-19", 100) == (10, 19)
    assert parse_single_byte_range("bytes=90-", 100) == (90, 99)
    assert parse_single_byte_range("bytes=-10", 100) == (90, 99)
    assert parse_single_byte_range("bytes=90-200", 100) == (90, 99)
    for invalid in ("bytes=", "bytes=20-10", "bytes=100-", "bytes=0-1,4-5"):
        try:
            parse_single_byte_range(invalid, 100)
        except ValueError:
            continue
        raise AssertionError(f"invalid HTTP byte range was accepted: {invalid}")


def check_fixture(fig_path: Path) -> None:
    if not fig_path.exists():
        raise FileNotFoundError(f"Missing fixture: {fig_path}")

    with tempfile.TemporaryDirectory(prefix="figma-viewer-split-") as tmp_dir:
        job_dir = Path(tmp_dir) / fig_path.stem
        result = convert_fig_to_manifest(
            fig_path,
            job_dir,
            f"http://127.0.0.1:8123/jobs/{fig_path.stem}",
            detect_fonts=False,
            recover_public_images=False,
        )

        manifest = result.manifest
        if manifest.get("schemaVersion") != 1:
            raise AssertionError(f"{fig_path.name}: canonical schemaVersion should be 1")
        if manifest.get("manifestVersion") != manifest.get("schemaVersion"):
            raise AssertionError(
                f"{fig_path.name}: manifestVersion compatibility alias drifted"
            )
        conversion = manifest.get("conversion") or {}
        if conversion.get("contractVersion") != 1:
            raise AssertionError(f"{fig_path.name}: conversion contract version is missing")
        if not str(conversion.get("converterVersion") or "").startswith("sha256:"):
            raise AssertionError(f"{fig_path.name}: converter provenance is missing")
        if not str(conversion.get("parserVersion") or "").startswith("sha256:"):
            raise AssertionError(f"{fig_path.name}: parser provenance is missing")
        if "variable-alias-asset-ref-v1" not in (conversion.get("capabilities") or []):
            raise AssertionError(f"{fig_path.name}: alias capability provenance is missing")
        compatibility = analyze_manifest_compatibility(
            manifest,
            source_retained=True,
        )
        if compatibility.get("status") != "current":
            raise AssertionError(
                f"{fig_path.name}: fresh manifest compatibility should be current: "
                f"{compatibility}"
            )
        if manifest.get("sourceFile") != fig_path.name:
            raise AssertionError(f"{fig_path.name}: wrong sourceFile in manifest")
        if (manifest.get("stats", {}).get("nodeCount") or 0) <= 0:
            raise AssertionError(f"{fig_path.name}: nodeCount should be positive")
        if (manifest.get("stats", {}).get("pageCount") or 0) <= 0:
            raise AssertionError(f"{fig_path.name}: pageCount should be positive")
        if not result.manifest_path.exists():
            raise AssertionError(f"{fig_path.name}: manifest.json was not written")
        if not result.summary_path.exists():
            raise AssertionError(f"{fig_path.name}: summary.json was not written")

        image_map = manifest.get("imageMap") or {}
        if image_map:
            first_image = next(iter(image_map.values()))
            if not str(first_image).startswith(f"http://127.0.0.1:8123/jobs/{fig_path.stem}/assets/images/"):
                raise AssertionError(f"{fig_path.name}: imageMap should contain public asset URLs")

        preview = manifest.get("preview") or {}
        if "thumbnailDataUrl" not in preview:
            raise AssertionError(f"{fig_path.name}: preview.thumbnailDataUrl missing")

        print(
            f"{fig_path.name}: ok "
            f"(pages={manifest['stats'].get('pageCount')}, "
            f"nodes={manifest['stats'].get('nodeCount')}, "
            f"images={len(image_map)})"
        )


def main() -> int:
    if not shutil.which("node"):
        print("Node.js is required to run split-flow checks.", file=sys.stderr)
        return 1

    check_nested_image_ref_collection()
    check_zip_video_asset_extraction()
    check_incomplete_unsplash_recovery()
    check_sf_symbol_font_fallback()
    check_converter_public_base_url()
    check_http_byte_range_parser()

    for fixture in FIXTURES:
        if "--available" in sys.argv and not fixture.exists():
            print(f"SKIP {fixture.name} (optional local design)")
            continue
        check_fixture(fixture)

    print("Split-flow manifest checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
