from __future__ import annotations

import io
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote


PORTABLE_SNAPSHOT_FORMAT = "figmig-portable-v1"
PORTABLE_SNAPSHOT_EXTENSION = ".figmig"
MAX_PORTABLE_MANIFEST_BYTES = 64 * 1024 * 1024
MAX_PORTABLE_ASSET_BYTES = 1024 * 1024 * 1024
MAX_PORTABLE_FILES = 10_000
MAX_PORTABLE_FORMAT_BYTES = 4096


class PortableSnapshotError(ValueError):
    pass


def public_asset_url(public_job_base: str, relative_path: str) -> str:
    base = public_job_base.rstrip("/")
    parts = [quote(part) for part in relative_path.split("/") if part]
    return f"{base}/{'/'.join(parts)}" if parts else base


def validate_portable_manifest(manifest: Any) -> dict[str, Any]:
    if not isinstance(manifest, dict):
        raise PortableSnapshotError("Portable snapshot manifest must be a JSON object.")
    pages = manifest.get("pages")
    nodes = manifest.get("nodes")
    if not isinstance(pages, list) or not isinstance(nodes, list):
        raise PortableSnapshotError("Portable snapshot manifest requires pages and nodes arrays.")
    if len(pages) > 100_000 or len(nodes) > 2_000_000:
        raise PortableSnapshotError("Portable snapshot manifest exceeds the supported document size.")

    page_ids: set[str] = set()
    for page in pages:
        page_id = page.get("id") if isinstance(page, dict) else None
        if not isinstance(page_id, str) or not page_id:
            raise PortableSnapshotError("Every portable snapshot page requires a non-empty id.")
        if page_id in page_ids:
            raise PortableSnapshotError(f"Portable snapshot contains duplicate page id {page_id!r}.")
        page_ids.add(page_id)

    node_ids: set[str] = set()
    for node in nodes:
        node_id = node.get("id") if isinstance(node, dict) else None
        if not isinstance(node_id, str) or not node_id:
            raise PortableSnapshotError("Every portable snapshot node requires a non-empty id.")
        if node_id in node_ids:
            raise PortableSnapshotError(f"Portable snapshot contains duplicate node id {node_id!r}.")
        node_ids.add(node_id)
    return manifest


def _map_json_strings(value: Any, transform: Callable[[str], str]) -> Any:
    if isinstance(value, dict):
        return {key: _map_json_strings(item, transform) for key, item in value.items()}
    if isinstance(value, list):
        return [_map_json_strings(item, transform) for item in value]
    if isinstance(value, str):
        return transform(value)
    return value


def _portable_asset_string(value: str, source_job_id: str) -> str:
    job_asset_path = f"/jobs/{source_job_id}/assets/"
    absolute_pattern = re.compile(
        rf"https?://[^\s\"')]+{re.escape(job_asset_path)}",
        flags=re.IGNORECASE,
    )
    result = absolute_pattern.sub("assets/", value)
    result = result.replace(job_asset_path, "assets/")
    return result


def _hosted_asset_string(value: str, public_job_base: str) -> str:
    asset_base = public_asset_url(public_job_base, "assets") + "/"
    if value.startswith("assets/"):
        return asset_base + value[len("assets/") :]
    # CSS font declarations and similar manifest strings can contain relative
    # asset URLs inside url(...). Only replace the bounded portable prefix.
    return re.sub(
        r"(?P<prefix>url\(\s*[\"']?)assets/",
        lambda match: f"{match.group('prefix')}{asset_base}",
        value,
        flags=re.IGNORECASE,
    )


def portable_manifest_copy(manifest: dict[str, Any], source_job_id: str) -> dict[str, Any]:
    validate_portable_manifest(manifest)
    try:
        clone = json.loads(json.dumps(manifest, ensure_ascii=False))
    except (TypeError, ValueError) as exc:
        raise PortableSnapshotError("Portable snapshot manifest must contain JSON values only.") from exc
    clone = _map_json_strings(clone, lambda value: _portable_asset_string(value, source_job_id))
    # `assetsBaseUrl` normally ends at `/assets` rather than `/assets/`, so it
    # is intentionally outside the bounded per-asset URL rewrite above. Keep
    # the portable manifest self-contained instead of leaking its source job.
    if "assetsBaseUrl" in clone:
        clone["assetsBaseUrl"] = "assets"
    clone["figmigPortableSnapshot"] = {
        "format": PORTABLE_SNAPSHOT_FORMAT,
        "assetBase": "assets/",
    }
    return validate_portable_manifest(clone)


def hosted_manifest_copy(manifest: dict[str, Any], public_job_base: str) -> dict[str, Any]:
    validate_portable_manifest(manifest)
    hosted = _map_json_strings(manifest, lambda value: _hosted_asset_string(value, public_job_base))
    if "assetsBaseUrl" in hosted:
        hosted["assetsBaseUrl"] = public_asset_url(public_job_base, "assets")
    metadata = hosted.get("figmigPortableSnapshot")
    hosted["figmigPortableSnapshot"] = {
        **(metadata if isinstance(metadata, dict) else {}),
        "format": PORTABLE_SNAPSHOT_FORMAT,
        "assetBase": public_asset_url(public_job_base, "assets"),
    }
    return validate_portable_manifest(hosted)


def is_portable_snapshot(data: bytes) -> bool:
    if not data.startswith(b"PK"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return "format.json" in archive.namelist() and "manifest.json" in archive.namelist()
    except zipfile.BadZipFile:
        return False


def _safe_asset_members(archive: zipfile.ZipFile) -> list[zipfile.ZipInfo]:
    members: list[zipfile.ZipInfo] = []
    seen_names: set[str] = set()
    total_bytes = 0
    for info in archive.infolist():
        name = info.filename.replace("\\", "/")
        if name in {"format.json", "manifest.json"} or name.endswith("/"):
            continue
        path = Path(name)
        if (
            not name.startswith("assets/")
            or path.is_absolute()
            or ".." in path.parts
            or len(path.parts) < 2
        ):
            raise PortableSnapshotError(f"Portable snapshot contains unsupported entry {name!r}.")
        # Path aliases such as `assets/./image.png` and `assets//image.png`
        # extract to the same file. Compare the destination identity before
        # any files are written so one entry cannot overwrite another.
        canonical_name = path.as_posix()
        if canonical_name in seen_names:
            raise PortableSnapshotError(f"Portable snapshot contains duplicate entry {name!r}.")
        seen_names.add(canonical_name)
        if info.flag_bits & 0x1:
            raise PortableSnapshotError("Portable snapshot assets cannot be encrypted.")
        # Unix file type bits in external_attr identify symlinks. Portable
        # bundles contain regular files only so extraction cannot escape.
        unix_mode = (info.external_attr >> 16) & 0o170000
        if unix_mode == 0o120000:
            raise PortableSnapshotError("Portable snapshot assets cannot be symbolic links.")
        total_bytes += max(int(info.file_size), 0)
        if total_bytes > MAX_PORTABLE_ASSET_BYTES:
            raise PortableSnapshotError("Portable snapshot assets exceed the 1 GiB safety limit.")
        members.append(info)
        if len(members) > MAX_PORTABLE_FILES:
            raise PortableSnapshotError("Portable snapshot contains too many asset files.")
    return members


def build_portable_snapshot(
    manifest: dict[str, Any],
    source_job_dir: Path,
    source_job_id: str,
    destination: Path,
    *,
    supplemental_assets: dict[str, bytes] | None = None,
) -> Path:
    portable_manifest = portable_manifest_copy(manifest, source_job_id)
    manifest_bytes = json.dumps(portable_manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(manifest_bytes) > MAX_PORTABLE_MANIFEST_BYTES:
        raise PortableSnapshotError("Portable snapshot manifest exceeds the 64 MiB safety limit.")

    assets_root = (source_job_dir / "assets").resolve()
    asset_files: list[Path] = []
    asset_relative_paths: set[str] = set()
    total_bytes = 0
    if assets_root.is_dir():
        for candidate in sorted(assets_root.rglob("*")):
            if candidate.is_symlink():
                raise PortableSnapshotError("Job assets cannot contain symbolic links.")
            if not candidate.is_file():
                continue
            resolved = candidate.resolve()
            try:
                resolved.relative_to(assets_root)
            except ValueError as exc:
                raise PortableSnapshotError("Job asset escaped the assets directory.") from exc
            total_bytes += resolved.stat().st_size
            if total_bytes > MAX_PORTABLE_ASSET_BYTES:
                raise PortableSnapshotError("Job assets exceed the 1 GiB safety limit.")
            asset_files.append(resolved)
            asset_relative_paths.add(resolved.relative_to(assets_root).as_posix())
            if len(asset_files) > MAX_PORTABLE_FILES:
                raise PortableSnapshotError("Job contains too many asset files.")

    normalized_supplemental_assets: dict[str, bytes] = {}
    for raw_path, raw_payload in (supplemental_assets or {}).items():
        relative_path = str(raw_path or "").replace("\\", "/").lstrip("/")
        path = Path(relative_path)
        if (
            not relative_path
            or path.is_absolute()
            or ".." in path.parts
            or relative_path.endswith("/")
        ):
            raise PortableSnapshotError(f"Portable supplemental asset path {raw_path!r} is invalid.")
        relative_path = path.as_posix()
        if relative_path in asset_relative_paths or relative_path in normalized_supplemental_assets:
            raise PortableSnapshotError(f"Portable supplemental asset {relative_path!r} collides with another asset.")
        if not isinstance(raw_payload, bytes) or not raw_payload:
            raise PortableSnapshotError(f"Portable supplemental asset {relative_path!r} is empty.")
        total_bytes += len(raw_payload)
        if total_bytes > MAX_PORTABLE_ASSET_BYTES:
            raise PortableSnapshotError("Job assets exceed the 1 GiB safety limit.")
        normalized_supplemental_assets[relative_path] = raw_payload
        if len(asset_files) + len(normalized_supplemental_assets) > MAX_PORTABLE_FILES:
            raise PortableSnapshotError("Job contains too many asset files.")

    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(prefix=".figmig-portable-", suffix=".tmp", dir=destination.parent)
    os.close(fd)
    temporary_path = Path(temporary_name)
    try:
        with zipfile.ZipFile(temporary_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            archive.writestr(
                "format.json",
                json.dumps({"format": PORTABLE_SNAPSHOT_FORMAT, "version": 1}, separators=(",", ":")),
            )
            archive.writestr("manifest.json", manifest_bytes)
            for asset_path in asset_files:
                relative = asset_path.relative_to(assets_root).as_posix()
                archive.write(asset_path, f"assets/{relative}")
            for relative, payload in sorted(normalized_supplemental_assets.items()):
                archive.writestr(f"assets/{relative}", payload)
        temporary_path.replace(destination)
    finally:
        temporary_path.unlink(missing_ok=True)
    return destination


def import_portable_snapshot(data: bytes, destination_job_dir: Path, public_job_base: str) -> dict[str, Any]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise PortableSnapshotError("Expected a valid .figmig portable snapshot.") from exc

    with archive:
        format_entries = [info for info in archive.infolist() if info.filename == "format.json"]
        manifest_entries = [info for info in archive.infolist() if info.filename == "manifest.json"]
        if len(format_entries) != 1 or len(manifest_entries) != 1:
            raise PortableSnapshotError("Portable snapshot requires one format.json and one manifest.json.")
        format_info = format_entries[0]
        manifest_info = manifest_entries[0]
        if format_info.flag_bits & 0x1 or manifest_info.flag_bits & 0x1:
            raise PortableSnapshotError("Portable snapshot metadata cannot be encrypted.")
        if format_info.file_size > MAX_PORTABLE_FORMAT_BYTES:
            raise PortableSnapshotError("Portable snapshot format metadata exceeds the safety limit.")
        if manifest_info.file_size > MAX_PORTABLE_MANIFEST_BYTES:
            raise PortableSnapshotError("Portable snapshot manifest exceeds the 64 MiB safety limit.")
        try:
            format_payload = json.loads(archive.read("format.json").decode("utf-8"))
            manifest_bytes = archive.read("manifest.json")
        except (KeyError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise PortableSnapshotError("Portable snapshot is missing valid format or manifest metadata.") from exc
        if not isinstance(format_payload, dict):
            raise PortableSnapshotError("Portable snapshot format metadata must be a JSON object.")
        if format_payload.get("format") != PORTABLE_SNAPSHOT_FORMAT:
            raise PortableSnapshotError("Portable snapshot format is not supported.")
        try:
            portable_manifest = json.loads(manifest_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise PortableSnapshotError("Portable snapshot manifest is not valid JSON.") from exc
        validate_portable_manifest(portable_manifest)
        members = _safe_asset_members(archive)

        assets_root = (destination_job_dir / "assets").resolve()
        assets_root.mkdir(parents=True, exist_ok=True)
        for info in members:
            relative = Path(info.filename.replace("\\", "/")).relative_to("assets")
            target = (assets_root / relative).resolve()
            try:
                target.relative_to(assets_root)
            except ValueError as exc:
                raise PortableSnapshotError("Portable snapshot asset escaped the destination.") from exc
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("wb") as output:
                while chunk := source.read(1024 * 1024):
                    output.write(chunk)

    hosted_manifest = hosted_manifest_copy(portable_manifest, public_job_base)
    destination_job_dir.mkdir(parents=True, exist_ok=True)
    (destination_job_dir / "manifest.json").write_text(
        json.dumps(hosted_manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (destination_job_dir / "summary.json").write_text(
        json.dumps(
            {
                "format": PORTABLE_SNAPSHOT_FORMAT,
                "stats": hosted_manifest.get("stats") or {},
                "pageCount": len(hosted_manifest.get("pages") or []),
                "nodeCount": len(hosted_manifest.get("nodes") or []),
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    return hosted_manifest
