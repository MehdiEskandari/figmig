from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from figma9 import find_decoder_node_binary

from .manifest_compatibility import (
    analyze_manifest_compatibility,
    pending_manifest_compatibility,
    unavailable_manifest_compatibility,
)
from .pipeline import ConversionResult, convert_fig_to_manifest


CORPUS_SCHEMA_VERSION = 1
MAX_CORPUS_FILE_BYTES = 750 * 1024 * 1024
RECORD_ID_LENGTH = 32
PROCESSING_STATES = frozenset({"queued", "processing", "ready", "failed"})
UNSUPPORTED_INVENTORY_STATES = frozenset({"unsupported", "risky", "metadata-only"})


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def safe_source_name(value: str) -> str:
    name = re.sub(r"[\x00-\x1f\x7f]+", "-", Path(str(value or "")).name).strip()
    if not name:
        return "upload.fig"
    return name[:240]


def _node_list(payload: dict[str, Any]) -> list[dict[str, Any]]:
    nodes = payload.get("nodes")
    if isinstance(nodes, list):
        return [node for node in nodes if isinstance(node, dict)]
    if isinstance(nodes, dict):
        return [node for node in nodes.values() if isinstance(node, dict)]
    return []


def _status_counts(inventory: dict[str, Any]) -> dict[str, int]:
    raw = inventory.get("totals", {}).get("statusCounts", {})
    return {
        str(key): max(0, int(value or 0))
        for key, value in raw.items()
        if isinstance(key, str)
    }


def coverage_features(inventory: dict[str, Any]) -> dict[str, Any]:
    counts = _status_counts(inventory)
    rows = inventory.get("features") if isinstance(inventory.get("features"), list) else []

    def names_for(statuses: set[str] | frozenset[str]) -> list[str]:
        return [
            str(row.get("key"))
            for row in rows
            if isinstance(row, dict)
            and str(row.get("status") or "") in statuses
            and str(row.get("key") or "")
        ]

    supported = counts.get("supported", 0)
    partial = counts.get("partial", 0)
    unsupported = sum(counts.get(status, 0) for status in UNSUPPORTED_INVENTORY_STATES)
    unknown = counts.get("unknown", 0)
    return {
        "supported": supported,
        "partial": partial,
        "unsupported": unsupported,
        "unknown": unknown,
        "total": supported + partial + unsupported + unknown,
        "supportedNames": names_for({"supported"}),
        "partialNames": names_for({"partial"}),
        "unsupportedNames": names_for(UNSUPPORTED_INVENTORY_STATES),
        "unknownNames": names_for({"unknown"}),
        "inventoryStatusCounts": counts,
        "inventoryFeatureCount": max(0, int(inventory.get("totals", {}).get("featureCount") or 0)),
    }


def build_ready_record(
    record: dict[str, Any],
    result: ConversionResult,
    inventory: dict[str, Any],
    *,
    public_base_url: str,
    finished_at: str,
) -> dict[str, Any]:
    manifest = result.manifest
    nodes = _node_list(manifest)
    page_count = len(manifest.get("pages") or [])
    frame_count = sum(1 for node in nodes if str(node.get("type") or "").upper() == "FRAME")
    job_id = str(record["jobId"])
    manifest_url = f"{public_base_url.rstrip('/')}/jobs/{job_id}/manifest.json"
    viewer_url = (
        f"{public_base_url.rstrip('/')}/design/"
        f"?manifest=%2Fjobs%2F{job_id}%2Fmanifest.json"
    )
    inventory_url = f"{public_base_url.rstrip('/')}/api/admin/parity-corpus/{record['id']}/inventory"

    ready = dict(record)
    ready.update(
        {
            "name": str(manifest.get("sourceFile") or record.get("name") or "Untitled.fig"),
            "pages": page_count,
            "frames": frame_count,
            "features": coverage_features(inventory),
            "visual": {
                "status": "unverified",
                "diffSeverity": "unknown",
                "comparedFrames": 0,
                "summary": "Manifest support inventory is ready; visual parity evidence has not been imported.",
            },
            "evidence": {
                "state": "manifest_inventory_ready",
                "updatedAt": finished_at,
                "label": "Manifest inventory ready",
                "source": "local converter + manifest render inventory",
                "artifacts": [
                    {"label": "Converted manifest", "path": manifest_url, "kind": "manifest"},
                    {"label": "Feature inventory", "path": inventory_url, "kind": "inventory"},
                ],
            },
            "sourceUrl": viewer_url,
            "manifestUrl": manifest_url,
            "viewerUrl": viewer_url,
            "inventoryUrl": inventory_url,
            "inventoryVersion": inventory.get("version"),
            "updatedAt": finished_at,
            "finishedAt": finished_at,
            "status": "ready",
            "error": "",
        }
    )
    return ready


class ParityCorpusService:
    def __init__(
        self,
        *,
        corpus_root: Path,
        jobs_root: Path,
        app_root: Path,
        public_base_url: str,
        converter: Callable[..., ConversionResult] = convert_fig_to_manifest,
        inventory_runner: Callable[[ConversionResult, Path], dict[str, Any]] | None = None,
        max_workers: int = 2,
    ) -> None:
        self.corpus_root = Path(corpus_root)
        self.records_root = self.corpus_root / "records"
        self.jobs_root = Path(jobs_root)
        self.app_root = Path(app_root)
        self.public_base_url = public_base_url.rstrip("/")
        self.converter = converter
        self.inventory_runner = inventory_runner or self._run_inventory
        self._lock = threading.RLock()
        self._active_ids: set[str] = set()
        self._compatibility_cache: dict[
            str,
            tuple[tuple[int, int, bool], dict[str, Any]],
        ] = {}
        self._executor = ThreadPoolExecutor(
            max_workers=max(1, min(int(max_workers), 4)),
            thread_name_prefix="parity-corpus",
        )
        self.jobs_root.mkdir(parents=True, exist_ok=True)
        self._resume_pending()

    def close(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=False)

    def _record_path(self, record_id: str) -> Path:
        if len(record_id) != RECORD_ID_LENGTH or any(character not in "0123456789abcdef" for character in record_id):
            raise KeyError("Corpus record not found.")
        return self.records_root / f"{record_id}.json"

    def _write_record(self, record: dict[str, Any]) -> None:
        self.records_root.mkdir(parents=True, exist_ok=True)
        record_path = self._record_path(str(record["id"]))
        temporary = record_path.with_suffix(f".{uuid.uuid4().hex}.tmp")
        temporary.write_text(
            json.dumps(record, ensure_ascii=True, indent=2, sort_keys=True),
            encoding="utf-8",
        )
        os.replace(temporary, record_path)

    def _read_record(self, record_id: str) -> dict[str, Any]:
        path = self._record_path(record_id)
        if not path.is_file():
            raise KeyError("Corpus record not found.")
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Corpus record is invalid.")
        return payload

    def list_records(self) -> list[dict[str, Any]]:
        records: list[dict[str, Any]] = []
        with self._lock:
            for path in self.records_root.glob("*.json"):
                try:
                    record = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if isinstance(record, dict) and record.get("status") in PROCESSING_STATES:
                    records.append(record)
        return sorted(
            records,
            key=lambda record: (
                str(record.get("createdAt") or ""),
                str(record.get("id") or ""),
            ),
            reverse=True,
        )

    def dataset(self) -> dict[str, Any]:
        records = self.list_records()
        public_records = []
        for record in records:
            public_record = dict(record)
            source_retained = self._source_path(record).is_file()
            public_record["sourceRetained"] = source_retained
            public_record["conversionCompatibility"] = self._conversion_compatibility(
                record,
                source_retained=source_retained,
            )
            public_records.append(public_record)
        return {
            "schemaVersion": CORPUS_SCHEMA_VERSION,
            "generatedAt": utc_now(),
            "displayMode": "imported" if records else "empty",
            "corpus": {
                "id": "local-parity-corpus",
                "name": "Local Figma parity corpus",
                "description": "Owner-managed .fig files analyzed from decoded manifests.",
                "source": "local converter corpus",
            },
            "files": public_records,
        }

    def _conversion_compatibility(
        self,
        record: dict[str, Any],
        *,
        source_retained: bool,
    ) -> dict[str, Any]:
        if record.get("status") != "ready":
            return pending_manifest_compatibility()

        job_id = str(record.get("jobId") or "")
        manifest_path = self.jobs_root / job_id / "manifest.json"
        try:
            stat = manifest_path.stat()
        except OSError as exc:
            return unavailable_manifest_compatibility(str(exc))

        signature = (stat.st_mtime_ns, stat.st_size, source_retained)
        cached = self._compatibility_cache.get(job_id)
        if cached and cached[0] == signature:
            return cached[1]

        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            compatibility = unavailable_manifest_compatibility(str(exc))
        else:
            compatibility = (
                analyze_manifest_compatibility(
                    manifest,
                    source_retained=source_retained,
                )
                if isinstance(manifest, dict)
                else unavailable_manifest_compatibility("Manifest root is not an object.")
            )
        self._compatibility_cache[job_id] = (signature, compatibility)
        return compatibility

    def add_file(self, filename: str, data: bytes) -> tuple[dict[str, Any], bool]:
        source_name = safe_source_name(filename)
        if Path(source_name).suffix.lower() != ".fig":
            raise ValueError("Parity corpus imports require a .fig file.")
        if not data:
            raise ValueError("Uploaded .fig file was empty.")
        if len(data) > MAX_CORPUS_FILE_BYTES:
            raise ValueError("Uploaded .fig file exceeds the 750 MiB corpus limit.")

        digest = hashlib.sha256(data).hexdigest()
        with self._lock:
            duplicate = next(
                (record for record in self.list_records() if record.get("sha256") == digest),
                None,
            )
            if duplicate:
                return duplicate, False

            record_id = uuid.uuid4().hex
            job_id = uuid.uuid4().hex
            job_dir = self.jobs_root / job_id
            source_dir = job_dir / "source"
            source_dir.mkdir(parents=True, exist_ok=False)
            source_path = source_dir / source_name
            source_path.write_bytes(data)
            now = utc_now()
            record = {
                "schemaVersion": CORPUS_SCHEMA_VERSION,
                "id": record_id,
                "jobId": job_id,
                "name": source_name,
                "sourceFile": source_name,
                "sourceLabel": "Local .fig corpus",
                "sha256": digest,
                "sizeBytes": len(data),
                "sourceRetained": True,
                "status": "queued",
                "error": "",
                "createdAt": now,
                "updatedAt": now,
                "queuedAt": now,
                "startedAt": "",
                "finishedAt": "",
                "pages": 0,
                "frames": 0,
                "features": {
                    "supported": 0,
                    "partial": 0,
                    "unsupported": 0,
                    "unknown": 0,
                    "total": 0,
                },
                "visual": {
                    "status": "unverified",
                    "diffSeverity": "unknown",
                    "comparedFrames": 0,
                },
                "evidence": {
                    "state": "queued",
                    "updatedAt": now,
                    "label": "Queued for manifest analysis",
                    "source": "local converter corpus",
                    "artifacts": [],
                },
            }
            try:
                self._write_record(record)
            except Exception:
                shutil.rmtree(job_dir, ignore_errors=True)
                raise
            self._schedule(record_id)
            return record, True

    def retry(self, record_id: str) -> dict[str, Any]:
        with self._lock:
            record = self._read_record(record_id)
            if record.get("status") != "failed":
                raise ValueError("Only failed corpus records can be retried.")
            source_path = self._source_path(record)
            if not source_path.is_file():
                raise ValueError("The original .fig file is no longer available for retry.")
            now = utc_now()
            record.update(
                {
                    "status": "queued",
                    "error": "",
                    "queuedAt": now,
                    "startedAt": "",
                    "finishedAt": "",
                    "updatedAt": now,
                    "evidence": {
                        "state": "queued",
                        "updatedAt": now,
                        "label": "Queued for manifest analysis",
                        "source": "local converter corpus",
                        "artifacts": [],
                    },
                }
            )
            self._write_record(record)
            self._schedule(record_id)
            return record

    def inventory(self, record_id: str) -> dict[str, Any]:
        record = self._read_record(record_id)
        if record.get("status") != "ready":
            raise ValueError("Feature inventory is not ready.")
        inventory_path = self.jobs_root / str(record["jobId"]) / "inventory" / "render-feature-inventory.json"
        if not inventory_path.is_file():
            raise FileNotFoundError("Feature inventory is missing.")
        payload = json.loads(inventory_path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Feature inventory is invalid.")
        return payload

    def source_file(self, record_id: str) -> tuple[Path, str]:
        record = self._read_record(record_id)
        source_path = self._source_path(record)
        if not source_path.is_file():
            raise FileNotFoundError("Original .fig source is no longer retained.")
        return source_path, safe_source_name(str(record.get("sourceFile") or source_path.name))

    def _source_path(self, record: dict[str, Any]) -> Path:
        return self.jobs_root / str(record["jobId"]) / "source" / safe_source_name(str(record["sourceFile"]))

    def _resume_pending(self) -> None:
        for record in self.list_records():
            if record.get("status") not in {"queued", "processing"}:
                continue
            record["status"] = "queued"
            record["updatedAt"] = utc_now()
            record["evidence"] = {
                "state": "queued",
                "updatedAt": record["updatedAt"],
                "label": "Queued for manifest analysis",
                "source": "local converter corpus",
                "artifacts": [],
            }
            self._write_record(record)
            self._schedule(str(record["id"]))

    def _schedule(self, record_id: str) -> None:
        if record_id in self._active_ids:
            return
        self._active_ids.add(record_id)
        future = self._executor.submit(self._process_record, record_id)

        def complete(_future) -> None:
            with self._lock:
                self._active_ids.discard(record_id)

        future.add_done_callback(complete)

    def _process_record(self, record_id: str) -> None:
        with self._lock:
            record = self._read_record(record_id)
            now = utc_now()
            record.update(
                {
                    "status": "processing",
                    "startedAt": now,
                    "updatedAt": now,
                    "error": "",
                    "evidence": {
                        "state": "processing",
                        "updatedAt": now,
                        "label": "Building manifest inventory",
                        "source": "local converter corpus",
                        "artifacts": [],
                    },
                }
            )
            self._write_record(record)

        job_dir = self.jobs_root / str(record["jobId"])
        source_path = self._source_path(record)
        try:
            result = self.converter(
                source_path,
                job_dir,
                f"{self.public_base_url}/jobs/{record['jobId']}",
                detect_fonts=False,
                recover_public_images=False,
            )
            inventory = self.inventory_runner(result, job_dir / "inventory")
            finished_at = utc_now()
            ready = build_ready_record(
                record,
                result,
                inventory,
                public_base_url=self.public_base_url,
                finished_at=finished_at,
            )
            with self._lock:
                self._write_record(ready)
        except Exception as exc:
            traceback_text = "".join(traceback.format_exception(exc))
            job_dir.mkdir(parents=True, exist_ok=True)
            (job_dir / "corpus-error.txt").write_text(traceback_text, encoding="utf-8")
            failed_at = utc_now()
            with self._lock:
                try:
                    failed = self._read_record(record_id)
                except Exception:
                    failed = record
                failed.update(
                    {
                        "status": "failed",
                        "error": str(exc)[:1000] or "Manifest analysis failed.",
                        "updatedAt": failed_at,
                        "finishedAt": failed_at,
                        "evidence": {
                            "state": "failed",
                            "updatedAt": failed_at,
                            "label": "Manifest analysis failed",
                            "source": "local converter corpus",
                            "artifacts": [],
                        },
                    }
                )
                self._write_record(failed)

    def _run_inventory(self, result: ConversionResult, output_dir: Path) -> dict[str, Any]:
        node_binary = find_decoder_node_binary()
        if not node_binary:
            raise RuntimeError("Node.js is required to build the manifest feature inventory.")
        script = self.app_root / "scripts" / "manifest_render_inventory.js"
        if not script.is_file():
            raise FileNotFoundError(f"Missing manifest inventory script: {script}")
        output_dir.mkdir(parents=True, exist_ok=True)
        command = [
            node_binary,
            str(script),
            "--manifest",
            str(result.manifest_path),
            "--summary",
            str(result.summary_path),
            "--out",
            str(output_dir),
            "--json-only",
        ]
        completed = subprocess.run(
            command,
            cwd=self.app_root,
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if completed.returncode != 0:
            detail = completed.stderr.strip() or completed.stdout.strip()
            raise RuntimeError(f"Manifest inventory failed: {detail or completed.returncode}")
        inventory_path = output_dir / "render-feature-inventory.json"
        if not inventory_path.is_file():
            raise RuntimeError("Manifest inventory did not produce its JSON report.")
        payload = json.loads(inventory_path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise RuntimeError("Manifest inventory report is invalid.")
        return payload
