from __future__ import annotations

import io
import json
import socket
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import uuid
import warnings
import zipfile
from pathlib import Path
from unittest import mock

from apps.converter_app import server as server_module
from apps.converter_app.portable_snapshot import (
    PORTABLE_SNAPSHOT_FORMAT,
    PortableSnapshotError,
    build_portable_snapshot,
    hosted_manifest_copy,
    import_portable_snapshot,
    portable_manifest_copy,
)


def fixture_manifest(asset_url: str) -> dict:
    assets_base_url = asset_url.rsplit("/", 2)[0]
    return {
        "schemaVersion": 1,
        "manifestVersion": 1,
        "sourceFile": "Fixture.fig",
        "pages": [{"id": "0:1", "name": "Page 1", "topLevelIds": ["1:1"]}],
        "nodes": [
            {"id": "0:1", "type": "CANVAS", "name": "Page 1"},
            {
                "id": "1:1",
                "pageId": "0:1",
                "parentId": "0:1",
                "type": "RECTANGLE",
                "name": "Edited image",
                "fills": [{"type": "IMAGE", "imageRef": "asset", "imageUrl": asset_url}],
            },
        ],
        "imageMap": {"asset": asset_url},
        "assetsBaseUrl": assets_base_url,
        "fontFaceCss": f'@font-face{{src:url("{asset_url.replace("images/pixel.png", "fonts/test.woff2")}")}}',
        "figmigEditorState": {
            "version": 4,
            "updatedAt": 123,
            "comments": [{"id": "comment-1", "pageId": "0:1"}],
            "localObjects": [],
            "rulerGuides": [],
        },
    }


def fixture_video_manifest(video_url: str, poster_url: str) -> dict:
    manifest = fixture_manifest(poster_url)
    manifest["sourceFile"] = "Video Fixture.fig"
    manifest["nodes"][1]["name"] = "Edited video"
    manifest["nodes"][1]["fills"] = [
        {
            "type": "VIDEO",
            "videoRef": "video-asset",
            "videoUrl": video_url,
            "assetRef": "video-asset",
            "assetUrl": video_url,
            "posterRef": "poster-asset",
            "posterUrl": poster_url,
            "imageRef": "poster-asset",
            "imageUrl": poster_url,
            "duration": 1.25,
        },
    ]
    manifest["imageMap"] = {
        "video-asset": video_url,
        "poster-asset": poster_url,
    }
    return manifest


class PortableSnapshotUnitTests(unittest.TestCase):
    def test_asset_urls_round_trip_between_job_and_portable_space(self) -> None:
        source_id = "a" * 32
        source_base = f"http://127.0.0.1:8123/jobs/{source_id}"
        manifest = fixture_manifest(f"{source_base}/assets/images/pixel.png")
        portable = portable_manifest_copy(manifest, source_id)
        self.assertEqual(portable["imageMap"]["asset"], "assets/images/pixel.png")
        self.assertEqual(portable["assetsBaseUrl"], "assets")
        self.assertNotIn(source_id, json.dumps(portable))
        self.assertIn('url("assets/fonts/test.woff2")', portable["fontFaceCss"])

        next_base = "http://127.0.0.1:9000/jobs/" + ("b" * 32)
        hosted = hosted_manifest_copy(portable, next_base)
        self.assertEqual(hosted["imageMap"]["asset"], f"{next_base}/assets/images/pixel.png")
        self.assertEqual(hosted["assetsBaseUrl"], f"{next_base}/assets")
        self.assertIn(f'url("{next_base}/assets/fonts/test.woff2")', hosted["fontFaceCss"])
        self.assertEqual(hosted["figmigEditorState"]["comments"][0]["id"], "comment-1")

    def test_bundle_import_preserves_assets_and_editor_state(self) -> None:
        with tempfile.TemporaryDirectory(prefix="figmig-portable-unit-") as temporary:
            root = Path(temporary)
            source_id = "a" * 32
            source_dir = root / source_id
            (source_dir / "assets" / "images").mkdir(parents=True)
            (source_dir / "assets" / "fonts").mkdir(parents=True)
            (source_dir / "assets" / "images" / "pixel.png").write_bytes(b"png")
            (source_dir / "assets" / "fonts" / "test.woff2").write_bytes(b"font")
            source_base = f"http://127.0.0.1:8123/jobs/{source_id}"
            manifest = fixture_manifest(f"{source_base}/assets/images/pixel.png")
            bundle = build_portable_snapshot(manifest, source_dir, source_id, root / "copy.figmig")

            destination_id = "b" * 32
            destination_dir = root / destination_id
            destination_base = f"http://127.0.0.1:9000/jobs/{destination_id}"
            imported = import_portable_snapshot(bundle.read_bytes(), destination_dir, destination_base)
            self.assertEqual(imported["imageMap"]["asset"], f"{destination_base}/assets/images/pixel.png")
            self.assertEqual(imported["figmigEditorState"]["comments"][0]["id"], "comment-1")
            self.assertEqual((destination_dir / "assets" / "images" / "pixel.png").read_bytes(), b"png")
            self.assertEqual((destination_dir / "assets" / "fonts" / "test.woff2").read_bytes(), b"font")

    def test_supplemental_video_and_poster_round_trip_as_portable_assets(self) -> None:
        with tempfile.TemporaryDirectory(prefix="figmig-portable-video-unit-") as temporary:
            root = Path(temporary)
            source_id = "a" * 32
            source_dir = root / source_id
            source_dir.mkdir(parents=True)
            video_path = "portable-media/video-proof.mp4"
            poster_path = "portable-media/video-proof.png"
            manifest = fixture_video_manifest(f"assets/{video_path}", f"assets/{poster_path}")
            bundle = build_portable_snapshot(
                manifest,
                source_dir,
                source_id,
                root / "video-copy.figmig",
                supplemental_assets={
                    video_path: b"video-bytes",
                    poster_path: b"poster-bytes",
                },
            )

            destination_id = "b" * 32
            destination_dir = root / destination_id
            destination_base = f"http://127.0.0.1:9000/jobs/{destination_id}"
            imported = import_portable_snapshot(bundle.read_bytes(), destination_dir, destination_base)
            paint = imported["nodes"][1]["fills"][0]
            self.assertEqual(paint["videoUrl"], f"{destination_base}/assets/{video_path}")
            self.assertEqual(paint["posterUrl"], f"{destination_base}/assets/{poster_path}")
            self.assertEqual((destination_dir / "assets" / video_path).read_bytes(), b"video-bytes")
            self.assertEqual((destination_dir / "assets" / poster_path).read_bytes(), b"poster-bytes")

    def test_bundle_import_rejects_traversal(self) -> None:
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            archive.writestr("format.json", json.dumps({"format": PORTABLE_SNAPSHOT_FORMAT}))
            archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/pixel.png")))
            archive.writestr("assets/../../escape.txt", "no")
        with tempfile.TemporaryDirectory(prefix="figmig-portable-traversal-") as temporary:
            with self.assertRaises(PortableSnapshotError):
                import_portable_snapshot(
                    stream.getvalue(),
                    Path(temporary) / "job",
                    "http://127.0.0.1:8123/jobs/" + ("c" * 32),
                )

    def test_bundle_import_rejects_duplicate_metadata(self) -> None:
        stream = io.BytesIO()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(stream, "w") as archive:
                archive.writestr("format.json", json.dumps({"format": PORTABLE_SNAPSHOT_FORMAT}))
                archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/pixel.png")))
                archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/other.png")))
        with tempfile.TemporaryDirectory(prefix="figmig-portable-duplicate-") as temporary:
            with self.assertRaisesRegex(PortableSnapshotError, "requires one format.json"):
                import_portable_snapshot(
                    stream.getvalue(),
                    Path(temporary) / "job",
                    "http://127.0.0.1:8123/jobs/" + ("d" * 32),
                )

    def test_bundle_import_rejects_non_object_format_metadata(self) -> None:
        for metadata in (None, [], "figmig-portable-v1", 1, True):
            with self.subTest(metadata=metadata):
                stream = io.BytesIO()
                with zipfile.ZipFile(stream, "w") as archive:
                    archive.writestr("format.json", json.dumps(metadata))
                    archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/pixel.png")))
                with tempfile.TemporaryDirectory(prefix="figmig-portable-format-") as temporary:
                    destination = Path(temporary) / "job"
                    with self.assertRaisesRegex(PortableSnapshotError, "format metadata must be a JSON object"):
                        import_portable_snapshot(
                            stream.getvalue(), destination, "http://127.0.0.1:8123/jobs/destination",
                        )
                    self.assertFalse(destination.exists())

    def test_bundle_import_rejects_asset_path_aliases_before_extraction(self) -> None:
        for alias in ("assets/./pixel.png", "assets//pixel.png", "assets\\pixel.png"):
            with self.subTest(alias=alias):
                stream = io.BytesIO()
                with zipfile.ZipFile(stream, "w") as archive:
                    archive.writestr("format.json", json.dumps({"format": PORTABLE_SNAPSHOT_FORMAT}))
                    archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/pixel.png")))
                    archive.writestr("assets/pixel.png", b"original")
                    archive.writestr(alias, b"replacement")
                with tempfile.TemporaryDirectory(prefix="figmig-portable-path-alias-") as temporary:
                    destination = Path(temporary) / "job"
                    with self.assertRaisesRegex(PortableSnapshotError, "duplicate entry"):
                        import_portable_snapshot(
                            stream.getvalue(), destination, "http://127.0.0.1:8123/jobs/destination",
                        )
                    self.assertFalse(destination.exists())

    def test_save_rejects_supplemental_asset_path_aliases(self) -> None:
        for alias in ("images/./pixel.png", "images//pixel.png"):
            with self.subTest(alias=alias), tempfile.TemporaryDirectory(prefix="figmig-portable-save-alias-") as temporary:
                root = Path(temporary)
                source = root / "source"
                (source / "assets" / "images").mkdir(parents=True)
                original = source / "assets" / "images" / "pixel.png"
                original.write_bytes(b"original")
                destination = root / "copy.figmig"
                destination.write_bytes(b"previous-download")
                with self.assertRaisesRegex(PortableSnapshotError, "collides with another asset"):
                    build_portable_snapshot(
                        fixture_manifest("assets/images/pixel.png"), source, "source", destination,
                        supplemental_assets={alias: b"replacement"},
                    )
                self.assertEqual(original.read_bytes(), b"original")
                self.assertEqual(destination.read_bytes(), b"previous-download")


class PortableSnapshotServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="figmig-portable-server-")
        self.jobs_root = Path(self.temporary.name) / "jobs"
        self.jobs_root.mkdir(parents=True)
        self.original_jobs_root = server_module.JOBS_ROOT
        server_module.JOBS_ROOT = self.jobs_root

        probe = socket.socket()
        probe.bind(("127.0.0.1", 0))
        _host, port = probe.getsockname()
        probe.close()
        self.server = server_module.ConverterHTTPServer(
            ("127.0.0.1", port),
            server_module.ConverterRequestHandler,
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{port}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        server_module.JOBS_ROOT = self.original_jobs_root
        self.temporary.cleanup()

    def test_save_endpoint_downloads_and_convert_reimports_portable_copy(self) -> None:
        source_id = uuid.uuid4().hex
        source_dir = self.jobs_root / source_id
        (source_dir / "assets" / "images").mkdir(parents=True)
        (source_dir / "assets" / "fonts").mkdir(parents=True)
        (source_dir / "assets" / "images" / "pixel.png").write_bytes(b"png")
        (source_dir / "assets" / "fonts" / "test.woff2").write_bytes(b"font")
        source_base = f"{self.base_url}/jobs/{source_id}"
        manifest = fixture_manifest(f"{source_base}/assets/images/pixel.png")
        (source_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

        request = urllib.request.Request(
            f"{self.base_url}/api/jobs/{source_id}/save-local-copy",
            data=json.dumps({"fileName": "Edited Fixture.fig", "manifest": manifest}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers.get_content_type(), "application/vnd.figmig.portable+zip")
            self.assertIn("Edited Fixture.figmig", response.headers.get("Content-Disposition", ""))
            bundle = response.read()

        with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
            self.assertEqual(json.loads(archive.read("format.json"))["format"], PORTABLE_SNAPSHOT_FORMAT)
            portable_manifest = json.loads(archive.read("manifest.json"))
            self.assertEqual(portable_manifest["imageMap"]["asset"], "assets/images/pixel.png")
            self.assertEqual(archive.read("assets/images/pixel.png"), b"png")

        boundary = "----figmig-portable-test"
        multipart = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="Edited Fixture.figmig"\r\n'
            "Content-Type: application/vnd.figmig.portable+zip\r\n\r\n"
        ).encode("utf-8") + bundle + f"\r\n--{boundary}--\r\n".encode("utf-8")
        upload = urllib.request.Request(
            f"{self.base_url}/api/convert",
            data=multipart,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with urllib.request.urlopen(upload, timeout=10) as response:
            self.assertEqual(response.status, 201)
            created = json.loads(response.read())
        with urllib.request.urlopen(created["manifestUrl"], timeout=10) as response:
            imported = json.loads(response.read())
        self.assertNotIn(source_id, imported["imageMap"]["asset"])
        self.assertIn(created["jobId"], imported["imageMap"]["asset"])
        self.assertEqual(imported["figmigEditorState"]["comments"][0]["id"], "comment-1")

    def test_save_endpoint_packages_multipart_video_assets(self) -> None:
        source_id = uuid.uuid4().hex
        source_dir = self.jobs_root / source_id
        source_dir.mkdir(parents=True)
        source_manifest = fixture_manifest(f"{self.base_url}/jobs/{source_id}/assets/images/pixel.png")
        (source_dir / "manifest.json").write_text(json.dumps(source_manifest), encoding="utf-8")

        video_path = "portable-media/video-proof.mp4"
        poster_path = "portable-media/video-proof.png"
        manifest = fixture_video_manifest(f"assets/{video_path}", f"assets/{poster_path}")
        asset_map = [
            {"field": "portableAsset0", "path": video_path},
            {"field": "portableAsset1", "path": poster_path},
        ]
        boundary = "----figmig-portable-video-save"
        fields = [
            ("manifest", "manifest.json", "application/json", json.dumps(manifest).encode("utf-8")),
            ("fileName", None, "text/plain; charset=utf-8", b"Video Fixture.fig"),
            ("assetMap", "asset-map.json", "application/json", json.dumps(asset_map).encode("utf-8")),
            ("portableAsset0", "video-proof.mp4", "video/mp4", b"video-bytes"),
            ("portableAsset1", "video-proof.png", "image/png", b"poster-bytes"),
        ]
        body = bytearray()
        for name, filename, content_type, payload in fields:
            body.extend(f"--{boundary}\r\n".encode("utf-8"))
            disposition = f'Content-Disposition: form-data; name="{name}"'
            if filename:
                disposition += f'; filename="{filename}"'
            body.extend(f"{disposition}\r\nContent-Type: {content_type}\r\n\r\n".encode("utf-8"))
            body.extend(payload)
            body.extend(b"\r\n")
        body.extend(f"--{boundary}--\r\n".encode("utf-8"))

        request = urllib.request.Request(
            f"{self.base_url}/api/jobs/{source_id}/save-local-copy",
            data=bytes(body),
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 200)
            bundle = response.read()
        with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
            portable = json.loads(archive.read("manifest.json"))
            self.assertEqual(portable["nodes"][1]["fills"][0]["videoUrl"], f"assets/{video_path}")
            self.assertEqual(portable["nodes"][1]["fills"][0]["posterUrl"], f"assets/{poster_path}")
            self.assertEqual(archive.read(f"assets/{video_path}"), b"video-bytes")
            self.assertEqual(archive.read(f"assets/{poster_path}"), b"poster-bytes")

    def test_save_endpoint_fails_closed_for_missing_job_and_invalid_manifest(self) -> None:
        missing_request = urllib.request.Request(
            f"{self.base_url}/api/jobs/{uuid.uuid4().hex}/save-local-copy",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as missing_error:
            urllib.request.urlopen(missing_request, timeout=10)
        self.assertEqual(missing_error.exception.code, 404)
        self.assertEqual(json.loads(missing_error.exception.read())["error"], "Job not found")

        source_id = uuid.uuid4().hex
        source_dir = self.jobs_root / source_id
        source_dir.mkdir(parents=True)
        (source_dir / "manifest.json").write_text("{}", encoding="utf-8")
        invalid_request = urllib.request.Request(
            f"{self.base_url}/api/jobs/{source_id}/save-local-copy",
            data=json.dumps({"manifest": {"pages": []}}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as invalid_error:
            urllib.request.urlopen(invalid_request, timeout=10)
        self.assertEqual(invalid_error.exception.code, 400)
        self.assertIn("requires pages and nodes arrays", json.loads(invalid_error.exception.read())["error"])

    def test_portable_import_removes_partial_job_after_unexpected_failure(self) -> None:
        boundary = "----figmig-portable-failure-test"
        multipart = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="Broken.figmig"\r\n'
            "Content-Type: application/vnd.figmig.portable+zip\r\n\r\n"
            "not-a-zip\r\n"
            f"--{boundary}--\r\n"
        ).encode("utf-8")
        upload = urllib.request.Request(
            f"{self.base_url}/api/convert",
            data=multipart,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with (
            mock.patch.object(server_module, "import_portable_snapshot", side_effect=OSError("disk failed")),
            mock.patch.object(server_module.traceback, "print_exc"),
        ):
            with self.assertRaises(urllib.error.HTTPError) as import_error:
                urllib.request.urlopen(upload, timeout=10)
        self.assertEqual(import_error.exception.code, 500)
        self.assertEqual(list(self.jobs_root.iterdir()), [])

    def test_convert_rejects_malformed_portable_metadata_and_asset_aliases(self) -> None:
        cases = (
            ([], (), "format metadata must be a JSON object"),
            (
                {"format": PORTABLE_SNAPSHOT_FORMAT},
                (("assets/pixel.png", b"original"), ("assets/./pixel.png", b"replacement")),
                "duplicate entry",
            ),
        )
        for metadata, assets, expected_error in cases:
            with self.subTest(expected_error=expected_error):
                stream = io.BytesIO()
                with zipfile.ZipFile(stream, "w") as archive:
                    archive.writestr("format.json", json.dumps(metadata))
                    archive.writestr("manifest.json", json.dumps(fixture_manifest("assets/pixel.png")))
                    for path, payload in assets:
                        archive.writestr(path, payload)
                boundary = "----figmig-portable-invalid-test"
                multipart = (
                    f"--{boundary}\r\n"
                    'Content-Disposition: form-data; name="file"; filename="Invalid.figmig"\r\n'
                    "Content-Type: application/vnd.figmig.portable+zip\r\n\r\n"
                ).encode("utf-8") + stream.getvalue() + f"\r\n--{boundary}--\r\n".encode("utf-8")
                upload = urllib.request.Request(
                    f"{self.base_url}/api/convert",
                    data=multipart,
                    headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
                    method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as import_error:
                    urllib.request.urlopen(upload, timeout=10)
                self.assertEqual(import_error.exception.code, 400)
                self.assertIn(expected_error, json.loads(import_error.exception.read())["error"])
                self.assertEqual(list(self.jobs_root.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
