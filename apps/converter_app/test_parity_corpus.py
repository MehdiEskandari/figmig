from __future__ import annotations

import json
import socket
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from apps.converter_app import server as server_module
from apps.converter_app import parity_corpus as parity_corpus_module
from apps.converter_app.parity_corpus import ParityCorpusService
from apps.converter_app.pipeline import ConversionResult


def fake_converter(
    source_path: Path,
    job_dir: Path,
    public_base_url: str,
    *,
    detect_fonts: bool,
    recover_public_images: bool,
) -> ConversionResult:
    del public_base_url, detect_fonts, recover_public_images
    manifest = {
        "sourceFile": source_path.name,
        "pages": [
            {"id": "0:1", "name": "Cover"},
            {"id": "0:2", "name": "Components"},
        ],
        "nodes": [
            {"id": "0:1", "type": "CANVAS"},
            {"id": "1:1", "type": "FRAME"},
            {"id": "1:2", "type": "FRAME"},
            {"id": "1:3", "type": "TEXT"},
        ],
    }
    job_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = job_dir / "manifest.json"
    summary_path = job_dir / "summary.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    summary_path.write_text(json.dumps(manifest), encoding="utf-8")
    return ConversionResult(
        job_dir=job_dir,
        manifest_path=manifest_path,
        summary_path=summary_path,
        manifest=manifest,
    )


def fake_inventory(_result: ConversionResult, output_dir: Path) -> dict:
    inventory = {
        "version": 1,
        "totals": {
            "featureCount": 5,
            "statusCounts": {
                "supported": 12,
                "partial": 5,
                "risky": 3,
                "metadata-only": 2,
                "unknown": 1,
            },
        },
        "features": [
            {"key": "paint:SOLID", "status": "supported"},
            {"key": "type:TEXT", "status": "partial"},
            {"key": "imageMode:CROP", "status": "risky"},
            {"key": "prototype:interaction", "status": "metadata-only"},
            {"key": "type:FUTURE_NODE", "status": "unknown"},
        ],
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "render-feature-inventory.json").write_text(
        json.dumps(inventory),
        encoding="utf-8",
    )
    return inventory


def wait_for_status(service: ParityCorpusService, record_id: str, status: str) -> dict:
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        record = next(item for item in service.list_records() if item["id"] == record_id)
        if record["status"] == status:
            return record
        time.sleep(0.02)
    raise AssertionError(f"Corpus record {record_id} did not reach {status}.")


class ParityCorpusServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="figmig-parity-corpus-")
        root = Path(self.temporary.name)
        self.service = ParityCorpusService(
            corpus_root=root / "corpus",
            jobs_root=root / "jobs",
            app_root=Path(__file__).resolve().parents[2],
            public_base_url="http://127.0.0.1:8123",
            converter=fake_converter,
            inventory_runner=fake_inventory,
            max_workers=1,
        )

    def tearDown(self) -> None:
        self.service.close()
        self.temporary.cleanup()

    def test_import_builds_real_manifest_inventory_record_and_deduplicates_by_content(self) -> None:
        queued, created = self.service.add_file("Corpus sample.fig", b"fixture fig bytes")
        self.assertTrue(created)
        self.assertEqual(queued["status"], "queued")

        ready = wait_for_status(self.service, queued["id"], "ready")
        self.assertEqual(ready["pages"], 2)
        self.assertEqual(ready["frames"], 2)
        self.assertEqual(ready["features"]["supported"], 12)
        self.assertEqual(ready["features"]["partial"], 5)
        self.assertEqual(ready["features"]["unsupported"], 5)
        self.assertEqual(ready["features"]["unknown"], 1)
        self.assertEqual(
            ready["features"]["unsupportedNames"],
            ["imageMode:CROP", "prototype:interaction"],
        )
        self.assertEqual(ready["evidence"]["state"], "manifest_inventory_ready")
        self.assertEqual(ready["visual"]["status"], "unverified")

        duplicate, duplicate_created = self.service.add_file("Renamed.fig", b"fixture fig bytes")
        self.assertFalse(duplicate_created)
        self.assertEqual(duplicate["id"], ready["id"])
        self.assertEqual(len(self.service.list_records()), 1)

    def test_rejects_non_fig_and_empty_uploads(self) -> None:
        with self.assertRaisesRegex(ValueError, r"require a \.fig"):
            self.service.add_file("notes.txt", b"text")
        with self.assertRaisesRegex(ValueError, "empty"):
            self.service.add_file("empty.fig", b"")

    def test_enforces_750_mib_per_file_limit(self) -> None:
        self.assertEqual(
            parity_corpus_module.MAX_CORPUS_FILE_BYTES,
            750 * 1024 * 1024,
        )
        with mock.patch.object(parity_corpus_module, "MAX_CORPUS_FILE_BYTES", 4):
            with self.assertRaisesRegex(ValueError, "750 MiB corpus limit"):
                self.service.add_file("too-large.fig", b"12345")

    def test_dataset_reports_manifest_compatibility_without_mutating_the_job(self) -> None:
        queued, _created = self.service.add_file("Legacy variables.fig", b"legacy fixture")
        ready = wait_for_status(self.service, queued["id"], "ready")
        manifest_path = self.service.jobs_root / ready["jobId"] / "manifest.json"
        original = json.loads(manifest_path.read_text(encoding="utf-8"))

        initial = self.service.dataset()["files"][0]["conversionCompatibility"]
        self.assertEqual(initial["status"], "unversioned")
        self.assertEqual(
            json.loads(manifest_path.read_text(encoding="utf-8")),
            original,
        )

        legacy = dict(original)
        legacy["variables"] = [
            {
                "id": "variable",
                "values": [
                    {
                        "modeId": "mode",
                        "value": {"type": "ALIAS", "resolvedType": "COLOR"},
                    }
                ],
            }
        ]
        manifest_path.write_text(json.dumps(legacy), encoding="utf-8")

        retained = self.service.dataset()["files"][0]["conversionCompatibility"]
        self.assertEqual(retained["status"], "reconversion_recommended")
        self.assertEqual(retained["issues"][0]["count"], 1)
        self.assertEqual(retained["recommendedAction"], "reconvert_to_new_job")

        source_path, _source_name = self.service.source_file(ready["id"])
        source_path.unlink()
        blocked = self.service.dataset()["files"][0]["conversionCompatibility"]
        self.assertEqual(blocked["status"], "blocked")
        self.assertEqual(blocked["recommendedAction"], "supply_original_source")


class ParityCorpusServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="figmig-parity-api-")
        root = Path(self.temporary.name)
        self.service = ParityCorpusService(
            corpus_root=root / "corpus",
            jobs_root=root / "jobs",
            app_root=Path(__file__).resolve().parents[2],
            public_base_url="http://127.0.0.1",
            converter=fake_converter,
            inventory_runner=fake_inventory,
            max_workers=1,
        )

        probe = socket.socket()
        probe.bind(("127.0.0.1", 0))
        _host, port = probe.getsockname()
        probe.close()

        def validate(token: str, _api_base_url: str, *, cookie_header: str = "") -> None:
            del cookie_header
            if token != "valid-admin-session":
                raise server_module.AdminSessionError(
                    server_module.HTTPStatus.UNAUTHORIZED,
                    "Admin session required.",
                )

        self.server = server_module.ConverterHTTPServer(
            ("127.0.0.1", port),
            server_module.ConverterRequestHandler,
            parity_corpus=self.service,
            admin_session_validator=validate,
        )
        self.service.public_base_url = self.server.public_base_url
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{port}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.temporary.cleanup()

    def request(self, path: str, *, data: bytes | None = None, headers: dict | None = None, method: str = "GET"):
        return urllib.request.urlopen(
            urllib.request.Request(
                f"{self.base_url}{path}",
                data=data,
                headers=headers or {},
                method=method,
            ),
            timeout=5,
        )

    def test_corpus_endpoints_require_admin_session_and_report_duplicates(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.request("/api/admin/parity-corpus")
        self.assertEqual(context.exception.code, 401)

        boundary = "----figmig-corpus-test"
        multipart = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="Batch sample.fig"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n"
        ).encode("utf-8") + b"corpus content" + f"\r\n--{boundary}--\r\n".encode("utf-8")
        headers = {
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            server_module.ADMIN_SESSION_HEADER: "valid-admin-session",
        }
        with self.request(
            "/api/admin/parity-corpus",
            data=multipart,
            headers=headers,
            method="POST",
        ) as response:
            self.assertEqual(response.status, 202)
            created = json.loads(response.read())
        ready = wait_for_status(self.service, created["record"]["id"], "ready")

        with self.request("/api/admin/parity-corpus", headers=headers) as response:
            dataset = json.loads(response.read())
        self.assertEqual(dataset["displayMode"], "imported")
        self.assertEqual(dataset["files"][0]["id"], ready["id"])
        self.assertEqual(dataset["files"][0]["status"], "ready")
        self.assertTrue(dataset["files"][0]["sourceRetained"])
        self.assertEqual(
            dataset["files"][0]["conversionCompatibility"]["status"],
            "unversioned",
        )

        with self.assertRaises(urllib.error.HTTPError) as context:
            self.request(f"/api/admin/parity-corpus/{ready['id']}/source")
        self.assertEqual(context.exception.code, 401)

        with self.request(
            f"/api/admin/parity-corpus/{ready['id']}/source",
            headers=headers,
        ) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers.get_content_type(), "application/octet-stream")
            self.assertIn("Batch sample.fig", response.headers.get("Content-Disposition", ""))
            self.assertEqual(response.read(), b"corpus content")

        with self.assertRaises(urllib.error.HTTPError) as context:
            self.request(f"/jobs/{ready['jobId']}/source/Batch%20sample.fig")
        self.assertEqual(context.exception.code, 404)

        retained_path, _retained_name = self.service.source_file(ready["id"])
        retained_path.unlink()
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.request(
                f"/api/admin/parity-corpus/{ready['id']}/source",
                headers=headers,
            )
        self.assertEqual(context.exception.code, 410)
        with self.request("/api/admin/parity-corpus", headers=headers) as response:
            missing_source_dataset = json.loads(response.read())
        self.assertFalse(missing_source_dataset["files"][0]["sourceRetained"])

        with self.request(
            "/api/admin/parity-corpus",
            data=multipart,
            headers=headers,
            method="POST",
        ) as response:
            self.assertEqual(response.status, 200)
            duplicate = json.loads(response.read())
        self.assertTrue(duplicate["duplicate"])
        self.assertEqual(duplicate["record"]["id"], ready["id"])

        with self.request(
            f"/api/admin/parity-corpus/{ready['id']}/inventory",
            headers=headers,
        ) as response:
            inventory = json.loads(response.read())
        self.assertEqual(inventory["totals"]["featureCount"], 5)


if __name__ == "__main__":
    unittest.main()
